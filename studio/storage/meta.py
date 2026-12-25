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
        # (2026.12.23-7) SAVED PROPERLY, THE MOMENT IT IS SAVED. The disk
        # manifest.json is the on-disk TRUTH a lost studio.db rebuilds
        # from - before this line, a saved animation SEQUENCE lived only
        # in the database until the NEXT asset mutation happened to
        # rewrite the manifest, so a crash in that window (or a copy of
        # the projects/ tree) lost the operator's sequences. The rule the
        # round fixed for meta now holds at the write itself: every meta
        # mutation ends with the manifest current, exactly like compile,
        # rename and intake do.
        self._write_project_manifest(project_id)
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

        # (2026.12.17-1) captured + reversible: the previous plan rides the op.
        _prev_plan = self.get_meta(project_id, "block_plan") or {}
        self.set_meta(project_id, "block_plan", {"forms": forms, "materials": mats})
        self.record_action(
            "blockplan", f"block plan applied to {project_id}",
            undo={"op": "set_project_meta", "projectId": project_id,
                  "key": "block_plan", **({"value": _prev_plan} if _prev_plan else {})},
            redo={"op": "set_project_meta", "projectId": project_id,
                  "key": "block_plan", "value": {"forms": forms, "materials": mats}},
            project_ids=[project_id],
            meta={"forms": forms, "materials": mats, "before": _prev_plan})
        # The form allow-list lives in the project style, which the client
        # owns, so the forms go back for it to apply - one source of truth.
        return {"ok": True, "forms": forms, "materials": mats,
                "missingTextures": missing, "rejectedForms": bad_forms}



    def block_plan(self, project_id: str) -> dict:
        return self.get_meta(project_id, "block_plan") or {"forms": [], "materials": []}



    # ---- the animation teaching text, shared by single and batch ---------
    #
    # Everything the guide asked the prompt to settle, settled: the key
    # budget is PER BONE, the ease rule is stated and the example obeys it,
    # the facing/sign convention is explicit, event params are documented,
    # and the timing tables are the ones playtests argue with.

    ANIM_SYNTAX = [
        "SYNTAX",
        '  animation "<name>" [loop=true|false] [dur=<s>] [mirror=true] [close=true] [fps=12]',
        "    key <bone> t=<seconds> rot=(rx,ry,rz)     # degrees, XYZ, about the pivot",
        "    key <bone> t=<seconds> pos=(dx,dy,dz)     # offset in pixels",
        "    key <bone> t=<seconds> scale=(sx,sy,sz)   # multiplier, 1 = rest",
        "    key <bone> t=<seconds> color=#rrggbb      # tint flash (charge glow, hit-white)",
        "    key <bone> t=<seconds> visible=false      # pop a part in/out (shields)",
        "    key <bone> t=<seconds> ... ease=<curve>   # curve INTO the next key",
        "    shake <bone> amp=1.2 freq=8               # procedural tremor, no keys",
        "    spin <bone> axis=y rate=360               # constant deg/s, loop-safe",
        '    event <type> "<name>" t=<seconds> [bone=|socket=] [params]',
        "  socket <name> bone=<bone> offset=(x,y,z)    # a tip point: fist, muzzle",
        "  fx <name> <kind> [color=] [count=] [size=] [life=] [speed=]",
        "",
        "EASES  linear smooth in out in_out in_back out_back in_out_back out_elastic in_elastic step bounce",
        "  The ease on a key shapes THE SEGMENT IT STARTS (the move to the NEXT",
        "  key). Put in_back on the rest key to curve the wind-up; put out_back",
        "  on the wind-up key to snap the strike with free overshoot; step holds",
        "  then snaps (animating on twos).",
        "",
        "ORIENTATION - the model faces -Z; the camera sees its front.",
        "  +X rotation swings a limb hanging at rest FORWARD (toward -Z).",
        "  -X swings it backward. Toes, face and weapon tips point -Z.",
        "",
        "KEY BUDGET - up to 8 keys PER BONE PER CLIP. 3-5 is plenty for a limb;",
        "  secondary bones (turbines, shields) want 3. Keys are per bone, not per",
        "  clip, so a walk with arms, legs and body fits easily. Clips under 10s.",
        "",
        "DURATION CALIBRATION - when the operator asks to make an animation or a",
        "  timeline SHORTER, scale its duration to about HALF (0.5x); LONGER means",
        "  about DOUBLE (2x). Never collapse a clip to near-zero: every beat still",
        "  needs its frames (a hit wind-up keeps >= 0.2s, a full attack keeps",
        "  >= 0.4s). Rescale the key t= values proportionally so the motion reads",
        "  the same, just faster.",
        "",
        "EVENTS - the combat layer. A marker that fires the moment it names:",
        '  hit        damage goes active        event hit "impact" t=0.36 socket=fist_r \\',
        "             dur=0.1 radius=2.5 dmg=12 knock=8 hitstop=0.06",
        "             (dur = active time; hitstop freezes the attacker a beat -",
        "              the biggest feel booster there is. Extra params pass through.)",
        '  telegraph  the wind-up tell          event telegraph "windup" t=0.05 bone=arm_r',
        '  window     cancel / invuln window    event window "cancel" t=0.55',
        '  fx         spawn an effect           event fx "sparks" t=0.36 socket=fist_r fx=hit_spark',
        '  sfx        sound cue                 event sfx "whoosh" t=0.2 sfx="sfx_swing_heavy"',
        '  camera     camera shake              event camera "shake_s" t=0.36 strength=0.4',
        '  footstep   foot lands                event footstep "step" t=0.25 bone=leg_l',
        "             (name the LEG - leg_l / leg_r. There are no foot bones.)",
        '  projectile spawn a shot              event projectile "fire" t=0.4 socket=muzzle dir=(0,0,-1)',
        '  message    free-form note            event message "aim" t=0.1 text="locks on"',
        "",
        "SOCKETS: hits and fx spawn at the bone pivot by default - a shoulder,",
        "  which looks wrong. Declare socket fist_r bone=arm_r offset=(0,-12,0)",
        "  once, then fire at socket=fist_r so the spark lands at the fist.",
        "  A one-off nudge: offset=(x,y,z) directly on the event.",
        "",
        "FX KINDS  spark burst ring flash smoke trail muzzle beam projectile aura debris",
        "  Each kind has sane defaults; colour/size/count tune it. An fx line",
        "  redefines an existing fx of the same name. Fire one with an event.",
        "  Layer three small effects on every big hit, not one big one: a flash",
        "  (0.05-0.08s), a spark/burst (0.2s, 8-14 particles), a ground ring or",
        "  debris (0.4-0.5s). Pick ONE telegraph colour and ONE hit colour and",
        "  keep the code consistent across every enemy.",
        "",
        "TIMING (seconds - tune in playtest, these are the rules of thumb)",
        "  Small fast enemy   windup 0.30-0.45  strike 0.08  recover 0.4",
        "  Pack enemy         windup 0.25-0.40  strike 0.08  recover 0.3",
        "  Heavy              windup 0.60-0.90  strike 0.10  recover 0.8-1.2",
        "  Boss big attack    windup 0.80-1.20  strike 0.10-0.15  recover 0.7-1.0",
        "  A telegraph under ~0.35s reads unfair unless the enemy is small and fast.",
        "  Long recovery after a big attack is what makes a fight fair and fun.",
        "  Player: light attack startup 0.08-0.13; dodge total 0.4-0.5 with the",
        "  invuln window in the middle (mark it with a window event).",
        "",
        "WALK CYCLES WITHOUT FOOT SLIDE (rigid legs, no IK)",
        "  The planted foot only stays planted if swing matches move speed:",
        "    speed ~ 4 * L * sin(a) / T      L = hip height (leg pivot y),",
        "                                    a = swing angle, T = cycle time",
        "  Example: L=21px, a=25deg, T=1.2s -> ~1.85 m/s. Match it or it slides.",
        "  3-5 key walk: contact A, passing, contact B (t=T/2), passing, home.",
        "  Arms opposite legs; head counter-rotates a few degrees; a body bob",
        "  (lowest at contact) hides the rigid-foot lift. footstep on leg_l/leg_r.",
        "",
        "CLIP SET - a fight feels stiff with only idle/walk/attack. Each enemy",
        "  also wants: hit_react (light flinch), stagger (heavy, opens the",
        "  weakpoint), death, spawn/emerge, and a telegraph_only feint for",
        "  bosses. Give each enemy a motion personality in the poses: the",
        "  stalker low and twitchy, the warden slow and heavy.",
    ]

    ANIM_EXAMPLE = [
        "WORKED EXAMPLE - an overhead slam, combat-complete. The ease sits on",
        "the key that STARTS the segment it curves: in_back on t=0 curves the",
        "rise to the wind-up; out_back on t=0.25 snaps the strike and",
        "overshoots past it for free; the t=0.42 hold is a cheap hit-stop.",
        'fx slam_dust ring color=#d8c9a3 size=3 count=22 life=0.5',
        'animation "slam" loop=false',
        "  key arm_r t=0 rot=(0,0,0) ease=in_back",
        "  key arm_r t=0.25 rot=(150,0,0) ease=out_back",
        "  key arm_r t=0.36 rot=(30,0,0)",
        "  key arm_r t=0.42 rot=(30,0,0)",
        "  key arm_r t=0.9 rot=(0,0,0) ease=in_out",
        '  event telegraph "windup" t=0.05 bone=arm_r',
        '  event hit "impact" t=0.36 socket=fist_r dur=0.1 radius=2.5 dmg=12 knock=8 hitstop=0.06',
        '  event fx "dust" t=0.36 socket=fist_r fx=slam_dust',
        '  event camera "shake" t=0.36 strength=0.5',
        '  event sfx "boom" t=0.36 sfx="sfx_slam_heavy"',
        "The arm swings UP to +150 (the tell), then DOWN through the front to",
        "+30 (the strike lands), then recovers. Wind-up and strike poses are",
        "very different silhouettes - blocky rigs live or die on that.",
    ]

    def _anim_rig_rows(self, doc) -> list:
        rows = []
        for name in (getattr(doc, "order", None) or list(doc.bones.keys())):
            b = doc.bones.get(name)
            if not b:
                continue
            pv = getattr(b, "pivot", (0, 0, 0)) or (0, 0, 0)
            par = getattr(b, "parent", None)
            rows.append(f"  {name:<16} pivot=({pv[0]:g},{pv[1]:g},{pv[2]:g})"
                        + (f"  parent={par}" if par else "  (root)"))
        return rows

    def _compiled_head_model(self, project_id: str, boot: dict):
        """The compiled model doc of an asset's head revision, or None."""
        proj = (boot.get("projects") or {}).get(project_id)
        if not proj:
            return None
        commit = self._commit_row(project_id, proj["headCommitId"])
        dsl = (commit["dsl"] or "").strip()
        if not dsl:
            return None
        result = compile_source(dsl)
        if not result.ok or result.kind != "model":
            return None
        return result.doc

    def anim_lock_prompt_block(self, project_id: str, wanted: list = None) -> tuple:
        """The folder/project animation lock as prompt lines + the wanted list.

        The lock is the standing requirement - which clips every model in
        this folder carries, each with its description - so a round can be
        asked for the whole required set without anyone retyping it. The
        operator's explicit list wins per clip; the lock fills the rest.
        """
        lock = self.resolved_anim_lock(project_id)
        lines, names = [], []
        if lock.get("clips"):
            sc = lock.get("fromLabel") or "folder"
            lines.append("")
            lines.append(f"REQUIRED ANIMATION LOCK ({sc}) - every model in this scope "
                         "carries these clips:")
            for c in lock["clips"]:
                nm = c["name"]
                names.append(nm)
                if c.get("desc"):
                    lines.append(f"  {nm} - {c['desc']}")
                else:
                    lines.append(f"  {nm}")
            if lock.get("notes"):
                lines.append("  NOTES: " + lock["notes"])
        if wanted:
            for w in wanted:
                if w and w not in names:
                    names.append(w)
        return lines, names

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
        rows = self._anim_rig_rows(doc)
        existing = sorted((getattr(doc, "anims", None) or {}).keys())
        existing_fx = sorted((getattr(doc, "fx", None) or {}).keys())
        wanted = [c.strip() for c in re.split(r"[,\n]", clips or "") if c.strip()]
        lock_lines, locked_names = self.anim_lock_prompt_block(project_id, wanted)
        wanted = locked_names or ["idle", "walk", "attack", "hit", "death"]

        P = [
            f'Write keyframe animation for an existing rig named "{doc.name}".',
            "",
            "Return ONLY `animation` blocks (plus optional `fx` and `socket` lines).",
            "Do NOT repeat the model, the bones or the boxes - the geometry is",
            "already approved and will be reused exactly as it is. Anything else",
            "you send for it will be ignored.",
            "",
            "THE RIG YOU ARE ANIMATING - these bone names are the only legal targets:",
            *rows,
            "",
            "A bone rotates about its own pivot and carries its children with it.",
        ]
        P += [""] + self.ANIM_SYNTAX
        P += lock_lines
        if existing_fx:
            P.append("")
            P.append("FX ALREADY DEFINED on this asset (reuse before defining new): "
                     + ", ".join(existing_fx))
        if existing:
            P.append("")
            P.append("This rig already has: " + ", ".join(existing)
                     + ". Re-sending one of those names replaces it; any you leave out are kept.")
        P.append("")
        P.append("CLIPS WANTED: " + ", ".join(wanted))
        P.append("")
        P += self.ANIM_EXAMPLE
        return {"ok": True, "prompt": "\n".join(P),
                "bones": [r.strip().split()[0] for r in rows], "existing": existing,
                "existingFx": existing_fx,
                "lock": {"clips": (self.resolved_anim_lock(project_id) or {}).get("clips") or [],
                         "from": (self.resolved_anim_lock(project_id) or {}).get("fromLabel") or ""}}

    # ---- batch animate: one prompt, one paste, many rigs ------------------

    @staticmethod
    def split_animation_by_asset(text: str) -> list:
        """Split a pasted answer into per-asset chunks.

        The batch prompt asks for a line `@asset <name>` before each asset's
        clips. Everything before the first marker belongs to no asset (or,
        when there are no markers at all, to the single asset the caller
        had in mind). Markers are matched tolerantly: @asset, ## asset,
        ASSET:, === name === all work, because models improvise headers.
        """
        body = text or ""
        fence = re.search(r"```[A-Za-z]*\s*(.*?)```", body, re.S)
        if fence:
            body = fence.group(1)
        body = body.replace("<<<DESIGN", "").replace(">>>", "")
        marker = re.compile(
            r"^\s*(?:@asset|@@|asset)\s*[:\s]\s*[\"']?([A-Za-z0-9_\- ]{1,48})[\"']?\s*$"
            r"|^\s*##\s*[\"']?([A-Za-z0-9_\- ]{1,48})[\"']?\s*$"
            r"|^\s*={2,}\s*([A-Za-z0-9_\- ]{1,48})\s*={2,}\s*$",
            re.I | re.M)
        cuts = [(m.start(), (m.group(1) or m.group(2) or m.group(3) or "").strip())
                for m in marker.finditer(body)]
        if not cuts:
            return [(None, body)]
        out = []
        head = body[:cuts[0][0]]
        if head.strip():
            out.append((None, head.strip()))
        for i, (pos, name) in enumerate(cuts):
            end = cuts[i + 1][0] if i + 1 < len(cuts) else len(body)
            chunk = body[pos:end]
            # Drop the marker line itself from the chunk.
            chunk = chunk[chunk.find("\n") + 1:] if "\n" in chunk else ""
            if chunk.strip():
                out.append((name, chunk.strip()))
        return out

    def animation_brief_batch(self, payload: dict) -> dict:
        """ONE prompt that animates several rigs, stated once.

        The batch prompt teaches the grammar once, lists each rig compactly,
        and asks for a `@asset <name>` separator so the paste can be split
        again. This is what a folder of mobs needs: one round trip, not one
        per enemy.

        (2026.12.5-3) missingOnly=True is the ADD-MISSING-ANIMATIONS
        round: each rig's CLIPS WANTED becomes exactly the required clips
        it does NOT have yet (judged against its folder's animation lock),
        rigs that already carry the whole set are left out entirely, and
        the prompt says so - so "I added a new required clip to the
        folder, now catch everyone up" is one round, not a re-animate of
        everything.
        """
        missing_only = bool(payload.get("missingOnly"))
        boot = self.get_bootstrap_state()
        ids = [str(x).strip() for x in (payload.get("assets") or [])
               if str(x).strip() and (boot.get("projects") or {}).get(str(x).strip())]
        # A folder scope with no explicit ids: the whole folder, so a
        # "catch up everyone" round can be started from the folder itself.
        scope = (payload.get("scope") or "").strip()
        if not ids and scope.startswith("dir:"):
            path = scope[4:]
            ids = [pid for pid, p in (boot.get("projects") or {}).items()
                   if (p.get("folder") or "") == path
                   or (p.get("folder") or "").startswith(path + "/")]
        if not ids:
            raise ValueError("Pick at least one model to animate.")
        if len(ids) > 16:
            raise ValueError("16 rigs is the batch limit - split the round.")
        rigs, lock_names, complete = [], [], []
        for pid in ids:
            proj = boot["projects"][pid]
            doc = self._compiled_head_model(pid, boot)
            if doc is None:
                if missing_only:
                    continue          # nothing compiled: nothing to judge
                raise ValueError(f"'{proj['name']}' has no compiling model revision yet.")
            rows = self._anim_rig_rows(doc)
            existing = sorted((getattr(doc, "anims", None) or {}).keys())
            existing_fx = sorted((getattr(doc, "fx", None) or {}).keys())
            lock_lines, wanted = self.anim_lock_prompt_block(pid)
            if not wanted:
                if missing_only:
                    continue          # no lock: nothing required, nothing missing
                wanted = ["idle", "walk", "attack", "hit", "death"]
            if missing_only:
                miss = [c for c in wanted if c not in existing]
                if not miss:
                    complete.append(proj["name"])
                    continue
                wanted = miss
            rigs.append({"id": pid, "name": proj["name"], "rows": rows,
                         "existing": existing, "existingFx": existing_fx,
                         "lockLines": lock_lines, "wanted": wanted})
            lock_names += wanted
        if missing_only and not rigs:
            return {"ok": True, "prompt": "", "assets": [], "complete": complete,
                    "missingOnly": True,
                    "count": 0}

        P = [
            f"Write keyframe animation for {len(rigs)} existing rig(s), in one answer.",
            "",
            "Return ONLY `animation` blocks (plus optional `fx` and `socket` lines),",
            "grouped per asset. Before each group, write a line exactly like",
            '    @asset <asset name>',
            "so the studio can file each group under the right rig. Do NOT repeat",
            "any model, bone or box - the geometry is approved and will be reused.",
            "",
        ]
        if missing_only:
            P += [
                "This is a CATCH-UP round: every rig below is missing required clips",
                "from its folder's animation lock. Write ONLY the missing clips named",
                "per rig - the clips each rig already has stay untouched (the studio",
                "merges the answer into each document, so re-sending an existing clip",
                "name would REPLACE it - only send what is asked for).",
                "",
            ]
        P += self.ANIM_SYNTAX
        P.append("")
        P.append("THE RIGS - these bone names are the only legal targets:")
        for r in rigs:
            P.append("")
            P.append(f'@asset {r["name"]}')
            P.extend(r["rows"])
            if r["lockLines"]:
                P.extend(r["lockLines"])
            P.append("  CLIPS WANTED: " + ", ".join(r["wanted"]))
            if r["existing"]:
                P.append("  already has (do NOT resend): " + ", ".join(r["existing"]))
            if r["existingFx"]:
                P.append("  fx already defined (reuse first): " + ", ".join(r["existingFx"]))
        P.append("")
        P.append("HOW TO ANSWER")
        P.append("  @asset <name>")
        P.append('  animation "clip" ...')
        P.append("  ...its keys and events...")
        P.append("  @asset <next name>")
        P.append("  ...")
        P.append("  Every clip of every rig, one answer, nothing else.")
        P.append("")
        P += self.ANIM_EXAMPLE
        return {"ok": True, "prompt": "\n".join(P),
                "assets": [{"id": r["id"], "name": r["name"], "clips": r["wanted"]}
                           for r in rigs],
                "complete": complete, "missingOnly": missing_only,
                "count": len(rigs)}

    def apply_animation_batch(self, payload: dict) -> dict:
        """Merge a multi-asset animation answer into each named rig.

        Chunks are matched to assets by name (fuzzy: case/space/underscore
        insensitive), then by order for the ones left over. A chunk naming no
        known asset is reported, never guessed onto a rig silently.
        """
        boot = self.get_bootstrap_state()
        text = payload.get("text") or ""
        parts = self.split_animation_by_asset(text)
        ids = [str(x).strip() for x in (payload.get("assets") or [])
               if str(x).strip() and (boot.get("projects") or {}).get(str(x).strip())]
        if not ids:
            raise ValueError("Pick at least one model to animate.")
        by_key = {}
        for pid in ids:
            p = boot["projects"][pid]
            by_key[re.sub(r"[^a-z0-9]", "", p["name"].lower())] = pid
            by_key[re.sub(r"[^a-z0-9]", "", pid.lower())] = pid

        rows, touched = [], []
        for name, chunk in parts:
            pid = by_key.get(re.sub(r"[^a-z0-9]", "", (name or "").lower())) if name else None
            if pid is None and name is None:
                # A single-asset answer pasted into the batch door belongs to
                # the first selected rig; several unmarked chunks cannot be
                # filed and are reported instead of guessed.
                if len(parts) == 1:
                    pid = ids[0]
                else:
                    rows.append({"name": "(no name)", "projectId": "",
                                 "status": "FAIL", "error": "no @asset marker - "
                                 "the studio cannot tell which rig this belongs to"})
                    continue
            if pid is None:
                rows.append({"name": name, "projectId": "", "status": "FAIL",
                             "error": f"no asset called {name!r} in this batch"})
                continue
            try:
                out = self.apply_animation({
                    "projectId": pid, "text": chunk,
                    "note": (payload.get("note") or "Batch animation")})
                proj = (out.get("projects") or {}).get(pid) or {}
                commits = proj.get("commits") or []
                head = commits[-1] if commits else {}
                rows.append({"name": boot["projects"][pid]["name"], "projectId": pid,
                             "status": head.get("status", "?"),
                             "tag": head.get("tag", ""), "error": ""})
                touched.append(pid)
            except Exception as exc:
                rows.append({"name": boot["projects"][pid]["name"], "projectId": pid,
                             "status": "FAIL", "tag": "", "error": str(exc)})
        boot = self.get_bootstrap_state(full_ids=sorted(set(touched)) or None)
        boot["intake"] = rows
        return boot

    def anim_coverage(self, payload: dict) -> dict:
        """Which required clips each asset has, and which are missing.

        The lock is only a lock if something reports against it. This is the
        checklist a folder of mobs is judged by: every required clip, per
        asset, present or missing, straight off the head revisions.
        """
        boot = self.get_bootstrap_state()
        scope = (payload.get("scope") or "").strip()
        ids = [str(x).strip() for x in (payload.get("assets") or []) if str(x).strip()]
        if not ids and scope.startswith("dir:"):
            path = scope[4:]
            ids = [pid for pid, p in (boot.get("projects") or {}).items()
                   if (p.get("folder") or "") == path
                   or (p.get("folder") or "").startswith(path + "/")]
        if not ids:
            pid = (payload.get("projectId") or "").strip()
            if pid and pid in (boot.get("projects") or {}):
                ids = [pid]
        out = []
        for pid in ids:
            p = boot["projects"][pid]
            lock = self.resolved_anim_lock(pid)
            doc = self._compiled_head_model(pid, boot)
            have = sorted((getattr(doc, "anims", None) or {}).keys()) if doc else []
            req = [c["name"] for c in lock.get("clips") or []]
            missing = [c for c in req if c not in have]
            out.append({
                "id": pid, "name": p["name"],
                "required": req, "have": have, "missing": missing,
                "lockedFrom": lock.get("fromLabel") or "",
                "complete": bool(req) and not missing,
                "compiles": doc is not None,
            })
        return {"ok": True, "assets": out}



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
        # the ANIMATE round merges clips into the HEAD's own geometry -
        # not an authoring door, the gate stays open
        out["geometryGate"] = False
        return self.compile_and_save(out)

    # ==================================================================
    # ANIMATION COMBOS (2026.12.18-5) - sequences as a per-asset preset.
    #
    # "add the feature of having the AI be able to make multiple
    #  animations go in a sequence - jumping, falling, landing - the AI
    #  customizes which animation in which time and the speed and every
    #  single detail, the visual effects and sound effects... a preset,
    #  and each character should be able to have those... and a batch
    #  where we can select multiple of them."
    #
    # A combo is named, ordered steps over the clips the asset ALREADY
    # has; each step carries its own speed, an optional hold at the end,
    # an optional VFX name and an optional SFX cue, all fired at the
    # step's start. Combos ride asset_meta (key `anim_combos`) - the DSL
    # and the compilers are untouched, so zero exported bytes change.
    #
    # THE SCOPE RULE IS THE 18-4 RULE: an ask with explicit ids covers
    # those ids; with only an open asset it covers that asset; the whole
    # library rides ONLY behind an explicit wholeWorkspace flag. listOnly
    # serves pickers without building a prompt.
    # ==================================================================
    COMBO_EXAMPLE = """\
  {
    "format": "strata.animcombo.v1",
    "combos": [
      {
        "name": "jump_land",
        "label": "Jump - Fall - Land",
        "loop": false,
        "steps": [
          { "clip": "jump",  "speed": 1.0, "vfx": "dust_puff", "sfx": "jump" },
          { "clip": "fall",  "speed": 0.8, "sfx": "wind" },
          { "clip": "land",  "speed": 1.2, "delay": 0.15, "hold": 0.15,
            "vfx": "dust_puff", "sfx": "slam" },
          { "clip": "windup", "speed": 0.55, "sfx": "creak" }
        ]
      }
    ]
  }"""

    def _combo_clips_of(self, project_id: str, boot: dict):
        """The asset's real clip inventory, or None when it has no
        compiling model revision. fx/sfx ride along so the ask and the
        editor can offer the asset's OWN effect and cue names."""
        doc = self._compiled_head_model(project_id, boot)
        if doc is None:
            return None
        anims = getattr(doc, "anims", None) or {}
        clips = []
        for nm in sorted(anims.keys()):
            a = anims[nm] or {}
            dur = None
            try:
                ks = getattr(a, "keys", None) or (a.get("keys") if isinstance(a, dict) else None) or []
                ts = [k.t for k in ks if getattr(k, "t", None) is not None]
                dur = round(max(ts), 3) if ts else None
            except Exception:
                dur = None
            clips.append({"name": nm, "duration": dur,
                          "loop": bool(getattr(a, "loop", False)
                                       if not isinstance(a, dict) else a.get("loop"))})
        return {"clips": clips,
                "fx": sorted((getattr(doc, "fx", None) or {}).keys()),
                "sfx": sorted((getattr(doc, "sfx", None) or {}).keys())}

    def anim_combos_get(self, payload: dict) -> dict:
        project_id = (payload.get("projectId") or "").strip()
        boot = self.get_bootstrap_state()
        proj = (boot.get("projects") or {}).get(project_id)
        if not proj:
            return {"ok": False, "error": "Project not found."}
        inv = self._combo_clips_of(project_id, boot)
        return {"ok": True, "projectId": project_id, "name": proj["name"],
                "combos": self.get_meta(project_id, "anim_combos", []) or [],
                "clips": (inv or {}).get("clips", []),
                "fx": (inv or {}).get("fx", []),
                "sfx": (inv or {}).get("sfx", []),
                "compiles": inv is not None}

    def _combo_norm(self, raw: dict, idx: int) -> dict:
        """One validated combo, or ValueError with the reason."""
        if not isinstance(raw, dict):
            raise ValueError(f"combo #{idx + 1} is not an object")
        name = re.sub(r"[^a-z0-9_\-]+", "_", str(raw.get("name") or "").strip().lower()).strip("_-")
        if not name:
            raise ValueError(f"combo #{idx + 1} has no name")
        steps = raw.get("steps") or []
        if not isinstance(steps, list) or not (1 <= len(steps) <= 32):
            raise ValueError(f"'{name}': a combo needs 1-32 steps (got {len(steps)})")
        clean = []
        for si, st in enumerate(steps):
            if not isinstance(st, dict):
                raise ValueError(f"'{name}' step {si + 1}: not an object")
            clip = str(st.get("clip") or "").strip()
            if not clip:
                raise ValueError(f"'{name}' step {si + 1}: no clip named")
            try:
                speed = float(st.get("speed", 1) or 1)
            except Exception:
                speed = 1.0
            speed = max(0.25, min(2.0, speed))
            try:
                hold = max(0.0, min(3.0, float(st.get("hold", 0) or 0)))
            except Exception:
                hold = 0.0
            # (2026.12.21-3) WAIT - "the customization of like WHEN": the
            # seconds a step WAITS before it starts (0 = it starts the
            # beat the previous step ends). "wait" is accepted as an alias.
            try:
                delay = max(0.0, min(3.0,
                                     float(st.get("delay", st.get("wait", 0)) or 0)))
            except Exception:
                delay = 0.0
            clean.append({"clip": clip, "speed": round(speed, 3),
                          "hold": round(hold, 3), "delay": round(delay, 3),
                          "vfx": str(st.get("vfx") or "").strip(),
                          "sfx": str(st.get("sfx") or "").strip()})
        return {"name": name,
                "label": str(raw.get("label") or "").strip()[:80],
                "loop": bool(raw.get("loop")),
                "steps": clean}

    def _combo_validate_for(self, combos: list, inv: dict) -> tuple:
        """Validate a combo list against ONE asset's clip inventory.
        Returns (ok_combos, skipped[]) - a combo whose steps this asset
        cannot fully play is SKIPPED for this asset, named with the
        missing clips, while every combo it CAN play still applies. That
        is the batch promise: "they have their own" means each rig gets
        the subset of the set its animation list actually supports."""
        have = {c["name"] for c in inv["clips"]}
        fx = set(inv.get("fx") or [])
        out, skipped = [], []
        for c in combos:
            missing = [s["clip"] for s in c["steps"] if s["clip"] not in have]
            if missing:
                skipped.append(f"'{c['name']}': missing clip(s) {', '.join(missing)}"
                               + (f" (has: {', '.join(sorted(have))})" if have else " (no clips yet)"))
                continue
            warns = []
            for s in c["steps"]:
                if s["vfx"] and s["vfx"] not in fx:
                    warns.append(f"vfx '{s['vfx']}' is not one of this asset's effects (fires via the pattern bank)")
            c2 = dict(c)
            if warns:
                c2["_warnings"] = warns
            out.append(c2)
        return out, skipped

    def anim_combos_apply(self, payload: dict) -> dict:
        """Validate + store combos, one asset or a batch.

        payload shapes:
          {projectId, text|combos, replace?}            - one asset
          {assetIds:[...], combos|text, replace?}       - the SAME combos to every ticked asset
                                                          ("they have the same list of animations")
          {assets:[{asset: name-or-id, combos|text}]}   - per-asset combos from a batch AI reply
        dryRun=True validates and reports WITHOUT writing. Every asset is
        judged against ITS OWN compiled clips: an asset missing a step's
        clip is a FAIL row with the missing names - never a silent skip.
        """
        boot = self.get_bootstrap_state()
        dry = bool(payload.get("dryRun"))
        rows, touched = [], []

        def _combos_from(x):
            if isinstance(x, list):
                return x
            text = str(x or "")
            fence = re.search(r"```[A-Za-z]*\s*(.*?)```", text, re.S)
            body = (fence.group(1) if fence else text).strip()
            start = body.find("{")
            end = body.rfind("}")
            if start == -1 or end <= start:
                raise ValueError("No JSON object in that text.")
            doc = json.loads(body[start:end + 1])
            if str(doc.get("format") or "") != "strata.animcombo.v1":
                raise ValueError('The reply must say "format": "strata.animcombo.v1".')
            return doc.get("combos") or []

        def _norm_all(raw_list):
            return [self._combo_norm(r, i) for i, r in enumerate(raw_list or [])]

        # ---- collect (asset, combos) jobs --------------------------------
        jobs = []                                   # [{pid, combos, label}]
        single_id = (payload.get("projectId") or "").strip()
        if single_id:
            proj = (boot.get("projects") or {}).get(single_id)
            if not proj:
                return {"ok": False, "error": "Project not found."}
            jobs.append({"pid": single_id, "name": proj["name"],
                         "combos": _norm_all(payload.get("combos")
                                             if payload.get("combos") is not None
                                             else _combos_from(payload.get("text")))})
        else:
            same = payload.get("assetIds") or []
            if same:
                raw = _norm_all(payload.get("combos")
                                if payload.get("combos") is not None
                                else _combos_from(payload.get("text")))
                for pid in same:
                    proj = (boot.get("projects") or {}).get(str(pid).strip())
                    if not proj:
                        rows.append({"name": str(pid), "projectId": "", "status": "FAIL",
                                     "error": "no such asset"}); continue
                    jobs.append({"pid": str(pid).strip(), "name": proj["name"],
                                 "combos": [dict(c) for c in raw]})
            else:
                for a in (payload.get("assets") or []):
                    ref = str((a or {}).get("asset") or "").strip()
                    proj = next(((boot["projects"][k], k) for k, v
                                 in boot["projects"].items()
                                 if k == ref or v["name"].lower() == ref.lower()
                                 or re.sub(r"[^a-z0-9]", "", v["name"].lower())
                                 == re.sub(r"[^a-z0-9]", "", ref.lower())), (None, None))
                    if not proj[0]:
                        rows.append({"name": ref, "projectId": "", "status": "FAIL",
                                     "error": f"no asset called {ref!r} in this round"})
                        continue
                    jobs.append({"pid": proj[1], "name": proj[0]["name"],
                                 "combos": _norm_all(a.get("combos")
                                                     if a.get("combos") is not None
                                                     else _combos_from(a.get("text")))})
        if not jobs and not rows:
            raise ValueError("Say what the round covers: an asset, ticked assets, or @asset blocks.")

        replace = bool(payload.get("replace"))
        for job in jobs:
            inv = self._combo_clips_of(job["pid"], boot)
            if inv is None:
                rows.append({"name": job["name"], "projectId": job["pid"], "status": "FAIL",
                             "error": "has no compiling model revision yet"})
                continue
            ok, skipped = self._combo_validate_for(job["combos"], inv)
            wiping = bool(replace) and not job["combos"]     # an explicit wipe
            row = {"name": job["name"], "projectId": job["pid"],
                   "skipped": skipped, "error": ""}
            if not ok and not wiping:
                row["status"] = "FAIL"
                row["error"] = "; ".join(skipped) or "no valid combos in the set"
                rows.append(row)
                continue
            if dry:
                row.update({"status": "OK", "combos": [c["name"] for c in ok],
                            "steps": sum(len(c["steps"]) for c in ok),
                            "warnings": sum(len(c.get("_warnings") or []) for c in ok)})
                rows.append(row)
                continue
            cur = self.get_meta(job["pid"], "anim_combos", []) or []
            byname = {} if replace else {c.get("name"): c for c in cur
                                         if isinstance(c, dict) and c.get("name")}
            for c in ok:
                byname[c["name"]] = c
            merged = sorted(byname.values(), key=lambda c: c["name"])
            self.set_meta(job["pid"], "anim_combos", merged)
            row.update({"status": "OK", "combos": [c["name"] for c in ok],
                        "total": len(merged),
                        "steps": sum(len(c["steps"]) for c in ok),
                        "warnings": sum(len(c.get("_warnings") or []) for c in ok)})
            rows.append(row)
            touched.append(job["pid"])
        return {"ok": all(r["status"] == "OK" for r in rows) if rows else False,
                "dryRun": dry, "rows": rows, "touched": touched}

    def anim_combos_prompt(self, payload: dict) -> dict:
        """The ask that teaches the combo grammar over an asset's REAL clips.

        Same scope rule as the mapping ask: explicit ids, the open asset,
        or an explicit wholeWorkspace. listOnly returns the picker list.
        Batch (several ids) lists each rig's clips under @asset markers so
        one reply can carry per-asset combos."""
        if bool(payload.get("listOnly")):
            boot = self.get_bootstrap_state()
            assets = []
            for pid, p in sorted((boot.get("projects") or {}).items(),
                                 key=lambda kv: (kv[1].get("name") or "").lower()):
                if (p.get("track") or "auto").lower() in ("sfx", "vfx", "texture", "flora"):
                    continue
                inv = self._combo_clips_of(pid, boot)
                if inv and inv["clips"]:
                    assets.append({"id": pid, "name": p["name"],
                                   "clips": len(inv["clips"])})
            if not assets:
                return {"ok": False, "error":
                        "No models with clips to sequence yet. Animate a rig first."}
            return {"ok": True, "count": len(assets), "assets": assets}

        ids = [str(x).strip() for x in (payload.get("projectIds")
                                        or payload.get("assets") or []) if str(x).strip()]
        open_pid = (payload.get("projectId") or "").strip()
        whole = bool(payload.get("wholeWorkspace"))
        boot = self.get_bootstrap_state()
        if not ids and not whole:
            if open_pid and open_pid in (boot.get("projects") or {}):
                ids = [open_pid]
            else:
                return {"ok": False, "error":
                        "Say what the ask covers: open a rig, select the rigs, or tick the "
                        "batch. A combo ask never covers the whole library unless that is "
                        "explicitly chosen."}
        if whole and not ids:
            ids = [pid for pid, p in (boot.get("projects") or {}).items()
                   if (p.get("track") or "auto").lower() not in ("sfx", "vfx", "texture", "flora")]
            ids = [pid for pid in ids if self._combo_clips_of(pid, boot)]
            ids.sort()
        if not ids:
            return {"ok": False, "error": "No rigs with clips to sequence."}
        ids = ids[:16]

        P = []
        P.append("ANIMATION COMBOS - sequence the clips these rigs ALREADY have.")
        P.append("")
        P.append("A combo is a NAMED, ORDERED LIST OF STEPS over a rig's existing clips:")
        P.append("- each STEP names a clip that rig really has, its own speed (ANY value")
        P.append("  0.25-2, e.g. 0.55 for a heavy wind-up or 1.25 for a fast jab), an")
        P.append("  optional delay (seconds it WAITS before it starts - the beat between")
        P.append("  steps), an optional hold (seconds to pause at the step's end), an")
        P.append("  optional vfx (this rig's effect names, or any evocative name -")
        P.append("  dust_puff, spark_burst) and an optional sfx cue fired when the")
        P.append("  step starts.")
        P.append("- combos play step after step: jump -> fall -> land, windup -> strike ->")
        P.append("  recover, and so on. loop=true makes the whole sequence repeat.")
        P.append("- give several combos per rig where they make sense (combat, movement,")
        P.append("  emotes); the operator plays each by name.")
        P.append("")
        P.append("Reply with ONE JSON object, format strata.animcombo.v1, like:")
        P.append(self.COMBO_EXAMPLE)
        for pid in ids:
            proj = boot["projects"][pid]
            inv = self._combo_clips_of(pid, boot)
            if inv is None:
                P.append(f"@asset {proj['name']}")
                P.append("  (no compiling model revision yet - skip this rig)")
                continue
            P.append(f"@asset {proj['name']}")
            if not inv["clips"]:
                P.append("  (no clips yet - skip this rig)")
                continue
            P.append("  clips: " + ", ".join(
                f"{c['name']}"
                + (f" ({c['duration']}s)" if c.get("duration") else "")
                for c in inv["clips"]))
            if inv["fx"]:
                P.append("  effects: " + ", ".join(inv["fx"]))
            if inv["sfx"]:
                P.append("  cues: " + ", ".join(inv["sfx"]))
        if len(ids) > 1:
            P.append("")
            P.append("One combo block per rig, each under its own @asset <name> line,")
            P.append("so the studio can file each rig's combos onto that rig alone.")
        return {"ok": True, "prompt": "\n".join(P), "count": len(ids),
                "assets": [{"id": pid, "name": boot["projects"][pid]["name"]} for pid in ids]}
