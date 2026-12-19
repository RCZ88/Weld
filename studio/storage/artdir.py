"""StudioStorage: palettes and scoped style locks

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

from studio.blockshape import blockshape_report, structure_form_name
from studio.compile_bridge import compile_source
from studio.palette import named_palette
from studio.util import now_iso


class ArtDirMixin:
    """Palettes and scoped style locks."""




    def project_palette(self, workspace_id: str = "", cap: int = 60) -> dict:
        """One place that answers "what is this world built out of".

        Blocks, block shapes and textures were each only visible from inside
        whichever asset happened to be open, so there was no way to see the
        vocabulary of a project as a whole.
        """
        boot = self.get_bootstrap_state()
        root = ""
        if workspace_id:
            w = next((x for x in self.list_workspaces() if x["id"] == workspace_id), None)
            root = w["root"] if w else ""

        def inside(folder):
            f = folder or ""
            return (not root) or f == root or f.startswith(root + "/")

        forms, materials, shapes, looked = {}, {}, [], 0
        for pid, p in boot["projects"].items():
            if not inside(p.get("folder")):
                continue
            track = p.get("track") or ""
            if track == "structure" and looked < cap:
                looked += 1
                cm = self._commit_row(pid, p.get("headCommitId") or "")
                res = compile_source((cm["dsl"] if cm else "") or "")
                if res.ok and res.kind == "structure":
                    doc = res.doc
                    for c in doc.cells.values():
                        fname = (structure_form_name(c.form) or f"form_{c.form}")
                        e = forms.setdefault(fname, {"form": fname, "cells": 0, "assets": []})
                        e["cells"] += 1
                        if p["name"] not in e["assets"]:
                            e["assets"].append(p["name"])
                    for alias, m in (doc.materials or {}).items():
                        k = f"{alias}|{m.get('texture') or ''}"
                        e = materials.setdefault(k, {
                            "alias": alias, "texture": m.get("texture") or "",
                            "color": m.get("color") or "", "light": int(m.get("light", 0) or 0),
                            "assets": []})
                        if p["name"] not in e["assets"]:
                            e["assets"].append(p["name"])
            if (self.get_meta(pid, "block_shape") or {}).get("on"):
                cm = self._commit_row(pid, p.get("headCommitId") or "")
                rep = blockshape_report((cm["dsl"] if cm else "") or "")
                shapes.append({"id": pid, "name": p["name"], "boxes": rep.get("boxes", 0),
                               "valid": rep.get("ok", False),
                               "violations": len(rep.get("violations", []))})

        known = {t["name"] for t in self.list_textures()}
        textures = []
        for t in self.list_textures():
            if not inside(t.get("folder")):
                continue
            used = [m["alias"] for m in materials.values() if m["texture"] == t["name"]]
            textures.append({"name": t["name"], "id": t["id"], "head": t.get("head", ""),
                             # Imported textures have no commit to preview, so
                             # they carry their own URL; the sheet must use it
                             # rather than build one from id and head.
                             "url": t.get("url", ""), "source": t.get("source", "authored"),
                             "folder": t.get("folder", ""),
                             "colors": t.get("colors", []),
                             "target": t.get("target")
                             or self.texture_intent(t["id"]).get("target", "block"),
                             "usedBy": used})
        missing = sorted({m["texture"] for m in materials.values()
                          if m["texture"] and m["texture"] not in known})

        # The colour -> texture mapping of every model and prop in scope,
        # so "which model wears which texture" is answered from one sheet
        # instead of opening each asset. Bindings resolve the same way the
        # viewport does: asset own, then folder, project, studio.
        # An AUTO track is resolved by what its head revision actually
        # compiles to (asset_slots reports the compiled kind), because
        # "auto" alone says nothing about colour slots.
        mappings = []
        for pid, p in boot["projects"].items():
            if not inside(p.get("folder")):
                continue
            track = p.get("track") or ""
            if track in ("texture", "structure"):
                continue
            try:
                slot_info = self.asset_slots(pid)
            except Exception:
                continue
            slots = slot_info.get("slots") or []
            if not slots:
                continue
            if slot_info.get("kind") not in ("model", "prop"):
                continue
            binds = self.resolved_slot_bindings(pid)
            # (2026.12.16-7) bindings may be rich objects; the mapping
            # plan names the TEXTURE.
            from studio.storage.scopes import slot_binding_name as _sbn
            rows = [{"hex": s.get("hex"), "count": s.get("count", 0),
                     "name": s.get("name") or "",
                     "texture": _sbn(binds.get(str(s.get("hex") or "").upper(), ""))}
                    for s in slots]
            mappings.append({"id": pid, "name": p["name"],
                             "kind": slot_info.get("kind") or "model",
                             "folder": p.get("folder") or "",
                             "slots": rows})

        return {
            "ok": True, "root": root,
            "forms": sorted(forms.values(), key=lambda d: -d["cells"]),
            "materials": sorted(materials.values(), key=lambda d: d["alias"]),
            "textures": sorted(textures, key=lambda d: d["name"]),
            "shapes": sorted(shapes, key=lambda d: d["name"]),
            "missingTextures": missing,
            "mappings": sorted(mappings, key=lambda d: d["name"]),
        }



    def list_palettes(self, project_id: str = "") -> list:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM palettes WHERE project_id=? ORDER BY created_at",
                (project_id or "",)).fetchall()
        return [{"id": r["id"], "projectId": r["project_id"], "name": r["name"],
                 "body": r["body"], "inherit": bool(r["inherit"]),
                 "active": bool(r["active"]),
                 "colors": [{"name": n, "hex": h} for n, h in named_palette(r["body"])]}
                for r in rows]



    def save_palette(self, payload: dict) -> dict:
        pid = (payload.get("projectId") or "").strip()
        name = (payload.get("name") or "").strip()
        if not name:
            raise ValueError("A variant needs a name.")
        vid = (payload.get("id") or "").strip() or f"pal_{uuid.uuid4().hex[:8]}"
        body = payload.get("body") or ""
        inherit = 1 if payload.get("inherit", True) else 0
        prev_row = self.capture_row("palettes", "id", vid)   # (2026.12.17-1)
        with self._connect() as conn:
            exists = conn.execute("SELECT id FROM palettes WHERE id=?", (vid,)).fetchone()
            if exists:
                conn.execute("UPDATE palettes SET name=?, body=?, inherit=? WHERE id=?",
                             (name, body, inherit, vid))
            else:
                conn.execute(
                    "INSERT INTO palettes (id, project_id, name, body, inherit, active, created_at)"
                    " VALUES (?,?,?,?,?,?,?)",
                    (vid, pid, name, body, inherit, 0, now_iso()))
        self.record_action(
            "palette", f"palette '{name}' saved" + (" + activated" if payload.get("activate") else ""),
            undo=self.restore_row_op("palettes", prev_row)
                if prev_row else self.delete_row_op("palettes", "id", vid),
            redo={"op": "restore_row", "table": "palettes",
                  "row": {"id": vid, "project_id": pid, "name": name,
                          "body": body, "inherit": inherit, "active": 0,
                          "created_at": now_iso()}},
            project_ids=[pid] if pid else None,
            meta={"palette": name, "id": vid, "replaced": bool(prev_row)})
        if payload.get("activate"):
            self.activate_palette({"projectId": pid, "id": vid})
        return {"ok": True, "id": vid, "palettes": self.list_palettes(pid)}



    def activate_palette(self, payload: dict) -> dict:
        pid = (payload.get("projectId") or "").strip()
        vid = (payload.get("id") or "").strip()
        # (2026.12.17-1) reversible: the previous active flags ride the op.
        with self._connect() as conn:
            prev = {r["id"]: r["active"] for r in conn.execute(
                "SELECT id, active FROM palettes WHERE project_id=?", (pid,)).fetchall()}
        with self._connect() as conn:
            conn.execute("UPDATE palettes SET active=0 WHERE project_id=?", (pid,))
            if vid:
                conn.execute("UPDATE palettes SET active=1 WHERE id=? AND project_id=?", (vid, pid))
        self.record_action(
            "palette", f"palette '{vid or '(none)'}' activated",
            undo={"op": "restore_rows", "table": "palettes", "rows": [
                {"id": k, "active": v} for k, v in prev.items()]},
            redo={"op": "noop"},
            project_ids=[pid] if pid else None,
            meta={"palette": vid, "before": prev})
        return {"ok": True, "palettes": self.list_palettes(pid)}



    def delete_palette(self, payload: dict) -> dict:
        vid = (payload.get("id") or "").strip()
        pid = (payload.get("projectId") or "").strip()
        prev_row = self.capture_row("palettes", "id", vid)   # (2026.12.17-1)
        with self._connect() as conn:
            conn.execute("DELETE FROM palettes WHERE id=?", (vid,))
        self.record_action(
            "palette", f"palette '{(prev_row.get('name') or vid)}' deleted",
            undo=self.restore_row_op("palettes", prev_row) if prev_row else None,
            redo=self.delete_row_op("palettes", "id", vid),
            project_ids=[pid] if pid else None,
            meta={"palette": vid})
        return {"ok": True, "palettes": self.list_palettes(pid)}



    # ---- scoped style locks ---------------------------------------------

    SCOPE_ALL = ""



    def list_locks(self) -> list:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM style_locks ORDER BY scope").fetchall()
        return [{"scope": r["scope"], "body": r["body"], "at": r["updated_at"]}
                for r in rows if (r["body"] or "").strip()]



    def set_lock(self, scope: str, body: str) -> dict:
        scope = (scope or "").strip()
        # (2026.12.17-1) captured + reversible: the previous lock body (or
        # its absence) rides the undo op.
        prev_row = self.capture_row("style_locks", "scope", scope)
        with self._connect() as conn:
            if (body or "").strip():
                conn.execute(
                    "INSERT INTO style_locks (scope, body, updated_at) VALUES (?,?,?)"
                    " ON CONFLICT(scope) DO UPDATE SET body=excluded.body,"
                    " updated_at=excluded.updated_at",
                    (scope, body, now_iso()))
            else:
                conn.execute("DELETE FROM style_locks WHERE scope=?", (scope,))
        self.record_action(
            "scope", f"style lock on {scope or 'studio'} " +
            ("cleared" if not (body or "").strip() else f"set ({len(body)} chars)"),
            undo=self.restore_row_op("style_locks", prev_row)
                if prev_row else self.delete_row_op("style_locks", "scope", scope),
            redo={"op": "restore_row", "table": "style_locks",
                  "row": {"scope": scope, "body": body, "updated_at": now_iso()}}
            if (body or "").strip() else
            self.delete_row_op("style_locks", "scope", scope),
            meta={"scope": scope, "chars": len(body or ""),
                  "before": (prev_row or {}).get("body", "")[:120]})
        return {"ok": True, "locks": self.list_locks()}



    def folder_of_project(self, project_id: str) -> str:
        """One project's folder, as a single-row read.

        scope resolution used to hydrate the WHOLE bootstrap to learn one
        asset's folder - and it runs per asset in the slot walks, so a
        40-asset prompt paid 40 full-library reads. One indexed row is
        the honest cost of the question.
        """
        try:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT folder FROM projects WHERE id=?",
                    (project_id,)).fetchone()
            return ((row["folder"] if row else "") or "").strip("/")
        except Exception:
            return ""

    def scopes_for_asset(self, project_id: str) -> list:
        """Which lock scopes cover this asset, general to specific."""
        return self.scopes_for_folder(self.folder_of_project(project_id))



    def scopes_for_folder(self, folder: str) -> list:
        """Which scopes cover a FOLDER itself: global, the project whose
        root holds it, then every ancestor folder down to it. General to
        specific, innermost last - the same ladder an asset inside the
        folder would see, minus the asset's own settings."""
        folder = (folder or "").strip().strip("/")
        out = [self.SCOPE_ALL]
        for w in self.list_workspaces():
            root = (w["root"] or "").strip("/")
            if root and (folder == root or folder.startswith(root + "/")):
                out.append(f"prj:{w['id']}")
        if folder:
            segs = [s for s in folder.split("/") if s.strip()]
            for i in range(len(segs)):
                out.append("dir:" + "/".join(segs[:i + 1]))
        return out



    def lock_chain_for_folder(self, folder: str, fallback: str = "") -> dict:
        """The whole style-lock ladder for a folder, with who sets what.

        This is the answer to "which folder am I actually styling?": every
        level that covers the folder, whether it carries a lock, and the
        layered text an asset inside it would receive. The innermost level
        with a body is the one the UI marks as winning for its own scope.

        (2026.12.20-7) INNERMOST PALETTE WINS. The joined text used to
        concatenate every level verbatim, so a Weapons folder's own
        palette was OVERLAID on the project-root armour palette and the
        prompt carried two competing palettes. The layering keeps every
        level's RULES but keeps the palette only from the innermost level
        that declares one.
        """
        from studio.palette import layer_lock_texts
        stored = {l["scope"]: l["body"] for l in self.list_locks()}
        if self.SCOPE_ALL not in stored and (fallback or "").strip():
            stored[self.SCOPE_ALL] = fallback
        chain = []
        for sc in self.scopes_for_folder(folder):
            body = (stored.get(sc) or "").strip()
            chain.append({"scope": sc, "label": self.lock_label(sc),
                          "set": bool(body), "body": body})
        return {"chain": chain,
                "text": layer_lock_texts([c["body"] for c in chain if c["set"]]),
                "innermost": next((c["scope"] for c in reversed(chain) if c["set"]), None)}



    def lock_label(self, scope: str) -> str:
        if not scope:
            return "every project"
        if scope.startswith("prj:"):
            w = next((x for x in self.list_workspaces() if x["id"] == scope[4:]), None)
            return f"project {w['name']}" if w else "a project that no longer exists"
        if scope.startswith("dir:"):
            return f"folder {scope[4:]}"
        return scope



    def resolved_lock(self, project_id: str, fallback: str = "") -> dict:
        """Every lock that covers this asset, layered general to specific.

        The lock used to be one global string, so a workspace holding two
        art directions could only have one of them. Scoped, the house style
        stays at the top and a project or a folder adds to it - which is the
        same inheritance the region palettes already use.

        (2026.12.20-7) INNERMOST PALETTE WINS here too: the palette rides
        only from the most specific scope that declares one.
        """
        from studio.palette import layer_lock_texts
        stored = {l["scope"]: l["body"] for l in self.list_locks()}
        if self.SCOPE_ALL not in stored and (fallback or "").strip():
            stored[self.SCOPE_ALL] = fallback      # the old global setting
        used = []
        bodies = []
        for sc in self.scopes_for_asset(project_id):
            body = (stored.get(sc) or "").strip()
            if not body:
                continue
            used.append({"scope": sc, "label": self.lock_label(sc)})
            bodies.append(body if sc == self.SCOPE_ALL
                           else f"# {self.lock_label(sc).upper()}\n{body}")
        return {"text": layer_lock_texts(bodies), "applied": used}



    def effective_lock(self, project_id: str, base_lock: str) -> str:
        """The project lock with the active variant layered on top."""
        for v in self.list_palettes(project_id):
            if v["active"]:
                if v["inherit"] and (base_lock or "").strip():
                    return (base_lock.rstrip() + "\n\n"
                            + f"REGION / VARIANT: {v['name']}\n" + (v["body"] or ""))
                return f"REGION / VARIANT: {v['name']}\n" + (v["body"] or "")
        return base_lock or ""
