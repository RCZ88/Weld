"""StudioStorage: per-asset meta, block plan, animation

Split from the original single-file studio_server.py; the code is unchanged,
only reorganised. See studio/README_STUDIO.md for the module map.
"""

import argparse
import base64
import datetime
import io
import json
import os
import re
import shutil
import sqlite3
import struct
import sys
import urllib.error
import urllib.request
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from studio.compile_bridge import compile_source
from studio.guides import CORE_12
from studio.util import now_iso


class MetaMixin:
    """Per-asset meta, block plan, animation."""




    # ---- animating a revision that already exists -----------------------
    #
    # Asking for geometry and animation in one answer means the model
    # re-emits every box to add a wave, which is expensive and routinely
    # corrupts a mesh that was already approved. These two let the clips
    # arrive on their own and be merged into the revision you already have.

    @staticmethod
    def _anim_block_name(line: str) -> str:
        rest = line.strip()[len("animation"):].strip()
        if rest.startswith('"') and '"' in rest[1:]:
            return rest[1:].split('"', 1)[0]
        return rest.split()[0].strip('"') if rest.split() else ""


    @staticmethod
    def _fx_line_name(line: str) -> str:
        """The name in `fx <name> <kind> ...`, or "" if the line is not one."""
        parts = line.strip().split()
        if not parts or parts[0].lower() != "fx" or len(parts) < 2:
            return ""
        return parts[1].strip('"\'')



    @classmethod
    def extract_animation_blocks(cls, text: str) -> list:
        """Every `animation` block in a reply, each as its own chunk.

        Tolerant on purpose: a model may wrap the answer in a fence, explain
        itself first, or hand back a whole document when only clips were
        asked for. Standalone `fx` definitions ride along as a final chunk,
        so a combat reply can bring its own effects without resending the
        geometry.
        """
        body = text or ""
        fence = re.search(r"```[A-Za-z]*\s*(.*?)```", body, re.S)
        if fence:
            body = fence.group(1)
        body = body.replace("<<<DESIGN", "").replace(">>>", "")
        blocks, cur, loose_fx = [], None, []
        for raw in body.splitlines():
            head = raw.strip().split()[0].lower() if raw.strip().split() else ""
            if head == "animation":
                if cur:
                    blocks.append("\n".join(cur).rstrip())
                cur = [raw.rstrip()]
                continue
            if head in ("model", "bone", "design", "texture", "structure"):
                if cur:
                    blocks.append("\n".join(cur).rstrip())
                cur = None
                continue
            if head == "fx" and cur is None:
                loose_fx.append(raw.rstrip())
                continue
            if cur is not None:
                cur.append(raw.rstrip())
        if cur:
            blocks.append("\n".join(cur).rstrip())
        if loose_fx:
            blocks.append("\n".join(loose_fx).rstrip())
        return [b for b in blocks if b.strip()]



    @classmethod
    def merge_animations(cls, dsl: str, blocks: list) -> str:
        """Put `blocks` into `dsl`, replacing any clip of the same name.

        A clip the new blocks do not mention is left alone, so animating a
        lunge does not silently drop the walk cycle. An `fx` the new blocks
        redefine replaces the old definition the same way, so a combat
        round can retune a spark without duplicating it.
        """
        incoming = set()
        incoming_fx = set()
        for b in blocks:
            for raw in b.splitlines():
                if not raw.strip():
                    continue
                head = raw.strip().split()[0].lower() if raw.strip().split() else ""
                if head == "animation":
                    incoming.add(cls._anim_block_name(raw))
                elif head == "fx":
                    nm = cls._fx_line_name(raw)
                    if nm:
                        incoming_fx.add(nm)
        kept, skipping = [], False
        for raw in (dsl or "").splitlines():
            head = raw.strip().split()[0].lower() if raw.strip().split() else ""
            if head == "animation":
                skipping = cls._anim_block_name(raw) in incoming
                if skipping:
                    continue
            elif head in ("model", "bone", "design", "texture", "structure"):
                skipping = False
            elif head == "fx" and cls._fx_line_name(raw) in incoming_fx:
                continue
            if not skipping:
                kept.append(raw.rstrip())
        while kept and not kept[-1].strip():
            kept.pop()
        return "\n".join(kept) + "\n\n" + "\n\n".join(b.strip() for b in blocks) + "\n"



    def get_meta(self, project_id: str, key: str, default=None):
        with self._connect() as conn:
            row = conn.execute(
                "SELECT value_json FROM asset_meta WHERE project_id=? AND key=?",
                (project_id, key)).fetchone()
        if not row:
            return default
        try:
            return json.loads(row["value_json"])
        except Exception:
            return default



    def set_meta(self, project_id: str, key: str, value) -> dict:
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO asset_meta (project_id, key, value_json, updated_at)"
                " VALUES (?,?,?,?) ON CONFLICT(project_id, key)"
                " DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at",
                (project_id, key, json.dumps(value), now_iso()))
        return {"ok": True, "value": value}



    def apply_blockplan(self, payload: dict) -> dict:
        """Take the model's answer and make it the actual constraint.

        Without this the plan is just a chat message. Stored, it narrows the
        form allow-list and gets stated back in the build prompt, which is
        what makes "use these blocks" true rather than hopeful.
        """
        project_id = (payload.get("projectId") or "").strip()
        text = payload.get("text") or ""
        body = text
        fence = re.search(r"```[A-Za-z]*\s*(.*?)```", body, re.S)
        if fence:
            body = fence.group(1)
        i, j = body.find("{"), body.rfind("}")
        if i < 0 or j <= i:
            raise ValueError("No json object in that text. It should start with { and "
                             'contain "forms" and "materials".')
        try:
            plan = json.loads(body[i:j + 1])
        except Exception as exc:
            raise ValueError(f"That json does not parse: {exc}")

        forms = [str(f).strip() for f in (plan.get("forms") or []) if str(f).strip()]
        bad_forms = [f for f in forms if f not in CORE_12]
        forms = [f for f in forms if f in CORE_12]

        mats, seen = [], set()
        for m in (plan.get("materials") or []):
            if not isinstance(m, dict):
                continue
            alias = str(m.get("alias") or "").strip()
            if not alias or alias in seen:
                continue
            seen.add(alias)
            try:
                lvl = int(m.get("light", 0) or 0)
            except Exception:
                lvl = 0
            mats.append({
                "alias": alias,
                "texture": str(m.get("texture") or "").strip(),
                "color": str(m.get("color") or "").strip() or "#9AA0A8",
                "light": max(0, min(15, lvl)),
            })
        if not forms and not mats:
            raise ValueError('That json has neither "forms" nor "materials".')

        known = {t["name"] for t in self.list_textures()}
        missing = sorted({m["texture"] for m in mats if m["texture"] and m["texture"] not in known})

        self.set_meta(project_id, "block_plan", {"forms": forms, "materials": mats})
        # The form allow-list lives in the project style, which the client
        # owns, so the forms go back for it to apply - one source of truth.
        return {"ok": True, "forms": forms, "materials": mats,
                "missingTextures": missing, "rejectedForms": bad_forms}



    def block_plan(self, project_id: str) -> dict:
        return self.get_meta(project_id, "block_plan") or {"forms": [], "materials": []}



    def animation_brief(self, project_id: str, clips: str = "") -> dict:
        """The prompt that asks for clips only, for the rig as it stands."""
        boot = self.get_bootstrap_state()
        proj = boot["projects"].get(project_id)
        if not proj:
            raise ValueError("Project not found")
        commit = self._commit_row(project_id, proj["headCommitId"])
        dsl = (commit["dsl"] or "").strip()
        if not dsl:
            raise ValueError("This revision has no source to animate yet.")
        result = compile_source(dsl)
        if not result.ok or result.kind != "model":
            raise ValueError(
                "Only the model track animates - a prop or a texture has no bones."
                if result.ok else "This revision does not compile, so there is no rig to animate."
            )
        doc = result.doc
        rows = []
        for name in (getattr(doc, "order", None) or list(doc.bones.keys())):
            b = doc.bones.get(name)
            if not b:
                continue
            pv = getattr(b, "pivot", (0, 0, 0)) or (0, 0, 0)
            par = getattr(b, "parent", None)
            rows.append(f"  {name:<16} pivot=({pv[0]:g},{pv[1]:g},{pv[2]:g})"
                        + (f"  parent={par}" if par else "  (root)"))
        existing = sorted((getattr(doc, "anims", None) or {}).keys())
        existing_fx = sorted((getattr(doc, "fx", None) or {}).keys())
        wanted = [c.strip() for c in re.split(r"[,\n]", clips or "") if c.strip()]
        if not wanted:
            wanted = ["idle", "walk", "attack", "hit", "death"]

        P = [
            f'Write keyframe animation for an existing rig named "{doc.name}".',
            "",
            "Return ONLY `animation` blocks (plus optional `fx` lines). Do NOT repeat the",
            "model, the bones or the boxes - the geometry is already approved and will be",
            "reused exactly as it is. Anything else you send for it will be ignored.",
            "",
            "THE RIG YOU ARE ANIMATING - these bone names are the only legal targets:",
            *rows,
            "",
            "A bone rotates about its own pivot and carries its children with it.",
            "",
            "SYNTAX",
            '  animation "<name>" [loop=true|false]',
            "    key <bone> t=<seconds> rot=(rx,ry,rz)     # degrees, XYZ, about the pivot",
            "    key <bone> t=<seconds> pos=(dx,dy,dz)     # offset in pixels",
            "    key <bone> t=<seconds> scale=(sx,sy,sz)   # multiplier, 1 = rest",
            "    key <bone> t=<seconds> ... ease=<curve>   # curve INTO the next key",
            "    event <type> \"<name>\" t=<seconds> [bone=] [params]",
            "  fx <name> <kind> [color=] [count=] [size=] [life=] [speed=]",
            "",
            "EASES  linear smooth in out in_out in_back out_back bounce",
            "  ease=in_back overshoots backwards first - free anticipation.",
            "  ease=out is fast-then-settle - the strike itself.",
            "",
            "EVENTS - the combat layer. A marker that fires the moment it names:",
            "  hit        damage goes active          event hit \"impact\" t=0.32 bone=arm_r",
            "  telegraph  the wind-up tell            event telegraph \"windup\" t=0.05 bone=arm_r",
            "  window     cancel / invuln window      event window \"cancel\" t=0.55",
            "  fx         spawn an effect             event fx \"sparks\" t=0.32 bone=arm_r fx=hit_spark",
            "  sfx        sound cue                   event sfx \"whoosh\" t=0.2 sfx=\"sfx_swing_heavy\"",
            "  camera     camera shake                event camera \"shake_s\" t=0.32 strength=0.4",
            "  footstep   foot lands                  event footstep \"step\" t=0.25 bone=foot_l",
            "  projectile spawn a shot                event projectile \"fire\" t=0.4 bone=muzzle dir=(0,0,-1)",
            "  message    free-form note              event message \"aim\" t=0.1 text=\"locks on\"",
            "",
            "FX KINDS  spark burst ring flash smoke trail muzzle beam projectile aura debris",
            "  Each kind has sane defaults; colour/size/count tune it. An fx line",
            "  redefines an existing fx of the same name. Fire one with an event.",
            "",
            "RULES",
            "  - t starts at 0 and increases. Give every clip a key at t=0.",
            "  - A looping clip must end in the same pose it started, or it will jump.",
            "  - One bone per key line. Several bones at the same t is several lines.",
            "  - 3 to 5 keys per clip. Interpolation between them is free,",
            "    so do not write a key per frame.",
            "  - Rotate rather than translate wherever a joint would really rotate.",
            "",
            "HOW A GOOD ATTACK READS (use this shape for attack/boss clips)",
            "  anticipation -> strike -> follow-through -> recover",
            "  - Wind the limb BACK past rest with ease=in_back (anticipation).",
            "  - Snap forward fast with ease=out; put event hit at the moment of",
            "    contact, plus the fx and the sfx on the same t.",
            "  - Boss attacks: telegraph during the windup, hit later - the gap",
            "    between them IS the dodge window the player gets.",
            "  - Recover home slowly. Heavy things recover slower than they strike.",
            "  - Hit reactions recoil AWAY from the impact; death can use scale",
            "    deflate or a bounce ease.",
            "",
            "CLIPS WANTED: " + ", ".join(wanted),
        ]
        if existing_fx:
            P.append("")
            P.append("FX ALREADY DEFINED on this asset (reuse before defining new): "
                     + ", ".join(existing_fx))
        if existing:
            P.append("")
            P.append("This rig already has: " + ", ".join(existing)
                     + ". Re-sending one of those names replaces it; any you leave out are kept.")
        P.append("")
        P.append("WORKED EXAMPLE - a boss slam, combat-complete")
        P.append('fx slam_dust ring color=#d8c9a3 size=3 count=22 life=0.5')
        P.append('animation "slam" loop=false')
        P.append("  key arm_r t=0 rot=(0,0,0)")
        P.append("  key arm_r t=0.25 rot=(-140,0,0) ease=in_back")
        P.append("  key arm_r t=0.35 rot=(-160,0,0) ease=out")
        P.append("  key arm_r t=0.75 rot=(0,0,0) ease=in_out")
        P.append("  event telegraph \"windup\" t=0.05 bone=arm_r")
        P.append('  event hit "impact" t=0.36 bone=arm_r')
        P.append('  event fx "dust" t=0.36 bone=arm_r fx=slam_dust')
        P.append('  event camera "shake" t=0.36 strength=0.5')
        P.append('  event sfx "boom" t=0.36 sfx="sfx_slam_heavy"')
        return {"ok": True, "prompt": "\n".join(P),
                "bones": [r.strip().split()[0] for r in rows], "existing": existing,
                "existingFx": existing_fx}



    def apply_animation(self, payload: dict) -> dict:
        """Merge pasted clips into the head revision and compile it."""
        project_id = (payload.get("projectId") or "").strip()
        boot = self.get_bootstrap_state()
        proj = boot["projects"].get(project_id)
        if not proj:
            raise ValueError("Project not found")
        commit = self._commit_row(project_id, proj["headCommitId"])
        head_dsl = (commit["dsl"] or "").strip()
        if not head_dsl:
            raise ValueError("This revision has no source to animate yet.")
        text = payload.get("text") or ""
        blocks = self.extract_animation_blocks(text)
        if not blocks:
            raise ValueError(
                'No animation blocks in that text. Each clip starts with '
                'animation "name" and its key lines follow it.'
            )
        merged = self.merge_animations(head_dsl, blocks)
        names = []
        for b in blocks:
            first = b.splitlines()[0] if b.splitlines() else ""
            head = first.strip().split()[0].lower() if first.strip().split() else ""
            nm = (self._anim_block_name(first) if head == "animation"
                  else self._fx_line_name(first) if head == "fx" else "")
            if nm:
                names.append(nm)
        out = dict(payload)
        out["rawAiResponse"] = merged
        out["note"] = (payload.get("note") or "").strip() or (
            "Animation: " + ", ".join(names))
        return self.compile_and_save(out)
