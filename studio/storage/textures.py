"""StudioStorage: textures, colour slots, slotmaps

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

from studio.blockshape import BLOCK_ENVELOPE, blockshape_report
from studio.compile_bridge import compile_source
from studio.dsl import TRACK_ICONS, TRACK_KINDS, detect_kind_from_source
from studio.extract import _looks_like_slotmap, extract_json_block
from studio.palette import named_palette, palette_of
from studio.prompts_batch import apply_slotmap, _norm_hex
from studio.storage.scopes import slot_binding_name, slot_binding_obj, slot_binding_plain
from studio.util import now_iso, png_dims, png_decode_rgba

# (2026.12.15-4) The face list a texture document declares, in canonical
# order - the same aliases the compiler accepts.
_FACE_ALIAS_MAP = {"up": "up", "top": "up", "down": "down", "bottom": "down",
                   "side": "side", "lateral": "side", "north": "side",
                   "south": "side", "east": "side", "west": "side"}


def _faces_of(dsl: str) -> list:
    """Canonical faces (up/side/down) declared by `face ...` sections."""
    found = set()
    for ln in (dsl or "").splitlines():
        t = ln.strip().split()
        if len(t) >= 2 and t[0].lower() == "face":
            canon = _FACE_ALIAS_MAP.get(t[1].lower())
            if canon:
                found.add(canon)
    return [f for f in ("up", "side", "down") if f in found]


def _derive_material_png(data: bytes) -> bytes:
    """(2026.12.16-7) A material map from an imported PNG's own luminance.

    Authored DSL textures emit <name>_material.png (RG = tangent-space
    normal, B = metallic, A = roughness); imported PNGs arrived with NO
    PBR channels. Deriving them: luminance is treated as a height field,
    the normal comes from its gradient (a 3-tap central difference per
    axis, 2x-strength), roughness falls as luma RISES (bright paint reads
    as the polished surface, dark recesses as the rough ones), metallic
    stays 0 - a derivation guessing metal would lie more than it helps.
    Returns PNG bytes the same shape the DSL exporter writes.
    """
    got = png_decode_rgba(data)
    if not got:
        return b""
    w, h, px = got

    def luma(x, y):
        i = (y % h) * w + (x % w)
        r, g, b = px[i * 4], px[i * 4 + 1], px[i * 4 + 2]
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0

    import zlib, struct as _s
    raw = bytearray()
    strength = 2.0
    for y in range(h):
        raw.append(0)
        for x in range(w):
            dx = (luma(x + 1, y) - luma(x - 1, y)) * strength
            dy = (luma(x, y + 1) - luma(x, y - 1)) * strength
            # tangent-space normal = normalize(-dx, -dy, 1), packed to 0..255
            ln = (dx * dx + dy * dy + 1.0) ** 0.5
            nx = int(round((-dx / ln * 0.5 + 0.5) * 255))
            ny = int(round((-dy / ln * 0.5 + 0.5) * 255))
            l = luma(x, y)
            rough = int(round(max(0.05, min(1.0, 1.0 - l * 0.75)) * 255))
            raw += bytes((max(0, min(255, nx)), max(0, min(255, ny)),
                          0, rough))

    def chunk(tag, blob):
        return (_s.pack(">I", len(blob)) + tag + blob
                + _s.pack(">I", zlib.crc32(tag + blob) & 0xffffffff))

    ihdr = _s.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


class TextureMixin:
    """Textures, colour slots, slotmaps, block shapes."""




    def list_textures(self) -> list:
        """Texture assets a structure's materials can bind to.

        Only the ones whose head revision compiles: offering a broken texture
        as a binding target wastes a round when the building references it.
        (2026.12.15-4) A texture whose document declares face sections
        carries its face list, so binding doors can offer per-face tiles.
        """
        out = []
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM projects ORDER BY name").fetchall()
            for p in rows:
                c = conn.execute(
                    "SELECT dsl, status FROM commits WHERE id=?", (p["head_commit_id"],)
                ).fetchone()
                if not c or c["status"] != "PASS":
                    continue
                # What the document says it is beats what the project is
                # filed as: a model sitting under track=texture is a model,
                # and offering it as a binding target would be a lie.
                kind = detect_kind_from_source(c["dsl"] or "") or p["track"]
                if kind != "texture":
                    continue
                hexes = palette_of(c["dsl"] or "")
                entry = {"name": p["name"],
                            "folder": (p["folder"] if "folder" in p.keys() else "") or "",
                            # id and head let a caller read this texture's
                            # intent and fetch its PNG for the viewport.
                            "id": p["id"],
                            "head": p["head_commit_id"],
                            "colors": hexes[:4],
                            "source": "authored",
                            "target": self.texture_intent(p["id"]).get("target", "block"),
                            "url": f"/api/preview/{p['id']}/{p['head_commit_id']}"}
                faces = _faces_of(c["dsl"] or "")
                if faces:
                    # (2026.12.15-4) per-face tile URLs, canonical order.
                    entry["faces"] = faces
                    entry["faceUrls"] = {f: f"/api/preview/{p['id']}/{p['head_commit_id']}/{f}"
                                         for f in faces}
                out.append(entry)
        for it in self.list_imported_textures():
            out.append({"name": it["name"],
                        "folder": it.get("folder") or "", "id": it["id"],
                        "head": "", "colors": [], "source": "imported",
                        "target": it.get("target") or "any",
                        "w": it["w"], "h": it["h"],
                        # (2026.12.16-7) PBR pair availability, so binding
                        # doors can badge a texture as carrying its own
                        # material/emissive maps instead of auto-derived ones.
                        "material": "given" if it.get("hasMaterial") else
                                    ("derived" if it.get("derivedMaterial") else "none"),
                        "emissive": bool(it.get("hasEmissive")),
                        "materialUrl": f"/api/imported/{it['id']}_material.png",
                        "emissiveUrl": f"/api/imported/{it['id']}_emissive.png",
                        "url": f"/api/imported/{it['id']}.png"})
        out.sort(key=lambda t: t["name"].lower())
        return out



    def retarget_texture(self, old_name: str, new_name: str) -> list:
        """Follow a renamed texture into every building that binds to it.

        A structure's materials name textures by the asset name they live
        under, so renaming a texture breaks every building that referenced it
        - silently, because the document still compiles. The reference is
        rewritten and committed as its own revision, which is auditable and
        reversible, rather than edited in place behind the operator's back.
        """
        if not old_name or not new_name or old_name == new_name:
            return []
        pat = re.compile(r"^(\s*material\s+\S+\s+)" + re.escape(old_name) + r"\b",
                         re.M)
        touched = []
        with self._connect() as conn:
            rows = conn.execute("SELECT id, name, head_commit_id FROM projects").fetchall()
            heads = {r["id"]: conn.execute(
                "SELECT id, dsl FROM commits WHERE id=?", (r["head_commit_id"],)).fetchone()
                for r in rows}
        for r in rows:
            c = heads.get(r["id"])
            if not c or not c["dsl"]:
                continue
            if detect_kind_from_source(c["dsl"]) != "structure":
                continue
            if not pat.search(c["dsl"]):
                continue
            fixed = pat.sub(lambda m: m.group(1) + new_name, c["dsl"])
            try:
                self.compile_and_save({
                    "projectId": r["id"], "rawAiResponse": fixed, "mode": "edit",
                    "note": f"Texture {old_name} renamed to {new_name}",
                    "userPrompt": f"Reference update: {old_name} -> {new_name}",
                })
                touched.append(r["name"])
            except Exception:
                pass
        return touched



    def bind_slot(self, project_id: str, hex_color: str, texture) -> dict:
        """(2026.12.17-1) THE ONE-BINDING DOOR - captured + reversible.

        Used to live inline in the /api/slots/bind route, which meant no
        other caller (MCP, plans, tests) could bind without re-implementing
        the capture. Now the route, set_binding MCP tool and any future
        door share this.
        """
        from studio.storage.scopes import slot_binding_plain
        binds = self.get_meta(project_id, "slot_bindings") or {}
        prev = dict(binds)
        hx = str(hex_color or "").upper()
        if texture:
            binds[hx] = slot_binding_plain(texture)
        else:
            binds.pop(hx, None)
        self.set_meta(project_id, "slot_bindings", binds)
        self.record_action(
            "binding", f"{hx} -> {texture if texture else '(flat)'}",
            undo={"op": "set_project_meta", "projectId": project_id,
                  "key": "slot_bindings", "value": prev},
            redo={"op": "set_project_meta", "projectId": project_id,
                  "key": "slot_bindings", "value": binds},
            project_ids=[project_id],
            meta={"hex": hx, "to": texture, "before": prev.get(hx)})
        return self.asset_slots(project_id)

    def set_project_track(self, payload: dict) -> dict:
        """Change an asset's track after the fact, AUTO included.

        A project is not a commitment to one kind of asset for life: a prop
        that turns out to need bones becomes a model without being rebuilt,
        and AUTO lets one project hold all three.
        """
        pid = (payload.get("projectId") or payload.get("project_id") or "").strip()
        track = (payload.get("track") or "").lower()
        if track not in TRACK_KINDS and track != "auto":
            raise ValueError(f"Unknown track {track!r}")
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, track FROM projects WHERE id=?", (pid,)).fetchone()
            if not row:
                raise ValueError(f"No such asset {pid!r}")
            prev = row["track"]
            conn.execute(
                "UPDATE projects SET track=?, icon=?, updated_at=? WHERE id=?",
                (track, TRACK_ICONS.get(track, "view_in_ar"), now_iso(), pid),
            )
        # (2026.12.17-1) captured + reversible: the previous track rides
        # the undo op (a dedicated op - the projects table is not row-
        # restorable on purpose).
        from studio.dsl import TRACK_ICONS as _ICONS
        self.record_action(
            "asset.track", f"track -> {track} on {pid}",
            undo={"op": "set_track", "projectId": pid, "track": prev},
            redo={"op": "set_track", "projectId": pid, "track": track},
            project_ids=[pid], meta={"from": prev, "to": track})
        return self.get_bootstrap_state(full_ids=[pid])



    def materials_sidecar(self, project_id: str) -> str:
        """The slot bindings, as a file that ships beside the geometry.

        The binding cannot live in the document - the model and prop
        grammars have no texture syntax - and it cannot live in the GLB,
        which carries no UVs. So it travels as its own small file and the
        engine applies it.
        """
        # Scoped bindings (folder / project defaults) layer under the
        # asset's own, so an engine consuming the sidecar sees the same
        # textured result the viewport does.
        binds = self.resolved_slot_bindings(project_id)
        if not binds:
            return ""
        by_name = {t["name"]: t for t in self.list_textures()}
        slots = []
        for hx, v in sorted(binds.items()):
            # (2026.12.16-7) a binding may carry projection/PBR overrides
            # alongside its name - the sidecar ships the whole object so
            # the engine applies the same projection the viewport does.
            obj = slot_binding_obj(v)
            name = obj.get("tex") or ""
            t = by_name.get(name) or {}
            row = {
                "color": hx,
                "texture": name,
                "textureAsset": t.get("id", ""),
                "target": (self.texture_intent(t["id"]) if t.get("id") else {}).get("target", ""),
            }
            for k in ("projection", "scale", "metallic", "roughness", "emissive"):
                if obj.get(k) is not None:
                    row[k] = obj[k]
            slots.append(row)
        proj = self.get_bootstrap_state()["projects"].get(project_id) or {}
        return json.dumps({
            "format": "strata.materials.v1",
            "asset": proj.get("name", project_id),
            "note": "Bind by vertex colour: every face of this colour uses that texture. "
                    "One tile per block (16 voxels on a model, one cell on a structure).",
            "tileVoxels": 16,
            "slots": slots,
        }, indent=2)



    # ---- per-project art-style variants ---------------------------------
    #
    # One project holds several regions, and each has its own palette off the
    # same locked art style - Overgrown Shelf is not Ashen Foundry Basin.
    # A variant is a named style text; the active one is appended to the
    # project-wide lock, so a region overrides without restating everything.

    # ---- per-asset metadata ---------------------------------------------
    #
    # Two things live here, and they are the same shape: what a texture is
    # FOR, and which texture fills a model or prop's material slots. Neither
    # can go in the document, because the model and prop grammars have no
    # texture binding and designbridge.py is not ours to change.

    TEXTURE_TARGETS = ("block", "prop", "model")



    def texture_intent(self, project_id: str) -> dict:
        """What a texture is for, and therefore how it must be built.

        A block face has to tile in both axes; a wrap round a revolved prop
        only has to tile around it; a panel on one box face of a model need
        not tile at all. That changes which layers are even legal, so it is
        not a label - it is a constraint.
        """
        got = self.get_meta(project_id, "texture_intent") or {}
        return {"target": got.get("target", "block"),
                "wrap": got.get("wrap", "around"),
                "note": got.get("note", "")}



    # ---------------------------------------------------------------
    # IMPORTED TEXTURES
    #
    # Every other texture in the studio is authored in the texture DSL,
    # which is right for block faces you want to stay consistent - but it
    # is the wrong tool when the artist already has the PNG. These are
    # stored as bytes and surfaced through list_textures() alongside the
    # authored ones, so they reach a model's material slots and a
    # building's `material` line through the paths that already exist.
    # No grammar change, because the binding never lived in the document.
    # ---------------------------------------------------------------
    def import_texture(self, name: str, data: bytes, target: str = "any",
                       note: str = "", folder: str = "",
                       material_png: bytes = None, emissive_png: bytes = None) -> dict:
        """(2026.12.16-7) The AI's own door into the texture library.

        import_texture(name, folder, image_base64, target="model"|"block",
        material_png?, emissive_png?) - an AI image generator (or the
        operator's own file) registers straight into the library without
        a manual drop. When the PBR pair is omitted the material map is
        AUTO-DERVED from the image's own luminance - height normals from
        the luma gradient, roughness from the luma - so every imported
        PNG ships a material map the engine can read, and an explicit
        _material.png / _emissive.png always wins over the derivation.
        """
        name = (name or "").strip().strip('"\'')
        if not name:
            return {"ok": False, "error": "A texture needs a name to be bound by."}
        if not re.fullmatch(r"[A-Za-z0-9_\-]{1,48}", name):
            return {"ok": False, "error":
                    "Use letters, digits, _ or - only: the name is typed into "
                    "`material <alias> " + name + "` and must survive that."}
        dims = png_dims(data)
        if not dims:
            return {"ok": False, "error": "That is not a PNG. Export as PNG and retry."}
        w, h = dims
        if w > 1024 or h > 1024:
            return {"ok": False, "error": f"{w}x{h} is too large; 1024 is the cap."}
        folder = (folder or "").strip().strip("/")
        derived = b""
        if material_png is None:
            derived = _derive_material_png(data)
        mat = (material_png if material_png is not None else derived) or b""
        if mat and not png_dims(mat):
            return {"ok": False, "error": "The material map is not a PNG."}
        if emissive_png and not png_dims(emissive_png):
            return {"ok": False, "error": "The emissive map is not a PNG."}
        self._ensure_imported_texture_cols()
        # (2026.12.17-1) the PREVIOUS row is captured BEFORE the write - a
        # capture after the INSERT saw the new row and "undo" restored it
        # to itself.
        with self._connect() as conn:
            _prev_lookup = conn.execute(
                "SELECT id FROM imported_textures WHERE lower(name)=?",
                (name.lower(),)).fetchone()
        prev_row = (self.capture_row("imported_textures", "id", _prev_lookup["id"])
                    if _prev_lookup else {})
        with self._connect() as conn:
            clash = conn.execute(
                "SELECT 1 FROM projects WHERE lower(name)=? LIMIT 1", (name.lower(),)
            ).fetchone()
            if clash:
                return {"ok": False, "error":
                        f"'{name}' is already an asset name - a binding would be ambiguous."}
            row = conn.execute(
                "SELECT id FROM imported_textures WHERE lower(name)=?", (name.lower(),)
            ).fetchone()
            now = now_iso()
            if row:
                # Re-importing the same name replaces the bytes, so a fixed
                # export lands everywhere it is already bound.
                conn.execute(
                    "UPDATE imported_textures SET png=?,w=?,h=?,target=?,note=?,folder=?,"
                    "material=?,emissive=?,created_at=? WHERE id=?",
                    (sqlite3.Binary(data), w, h, target, note, folder,
                     sqlite3.Binary(mat) if mat else None,
                     sqlite3.Binary(emissive_png) if emissive_png else None,
                     now, row["id"]))
                tid = row["id"]
                replaced = True
            else:
                tid = "itex_" + uuid.uuid4().hex[:10]
                conn.execute(
                    "INSERT INTO imported_textures (id,name,png,w,h,target,note,folder,"
                    "material,emissive,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (tid, name, sqlite3.Binary(data), w, h, target, note, folder,
                     sqlite3.Binary(mat) if mat else None,
                     sqlite3.Binary(emissive_png) if emissive_png else None, now))
                replaced = False
            conn.commit()
        tiles = (w == h and w in (16, 32, 64, 128, 256))
        # (2026.12.17-1) reversible: the PREVIOUS bytes ride the undo (a
        # re-import), and the NEW bytes ride the redo (a first import) -
        # both base64-wrapped in the op. PNGs over 512 KB are too heavy to
        # carry in the journal, so they are recorded but marked not
        # reversible with the reason (re-import to restore).
        import base64 as _b64
        _heavy = len(data) > 512 * 1024
        redo_row = None
        if not _heavy:
            redo_row = {"id": tid, "name": name, "w": w, "h": h,
                        "target": target, "note": note, "folder": folder,
                        "created_at": now_iso(),
                        "png": {"__b64__": _b64.b64encode(data).decode()},
                        **({"material": {"__b64__": _b64.b64encode(mat).decode()}}
                           if mat else {}),
                        **({"emissive": {"__b64__": _b64.b64encode(emissive_png).decode()}}
                           if emissive_png else {})}
        self.record_action(
            "texture.import",
            f"imported texture '{name}' ({w}x{h}, {target})" +
            (" - replaced the previous PNG" if replaced else ""),
            undo=self.restore_row_op("imported_textures", prev_row)
                if prev_row else self.delete_row_op("imported_textures", "id", tid),
            redo={"op": "restore_row", "table": "imported_textures",
                  "row": redo_row} if redo_row else {"op": "noop"},
            reversible_note=("PNG over 512 KB - too heavy to journal; "
                             "re-import to restore") if _heavy else "",
            meta={"texture": name, "id": tid, "w": w, "h": h,
                  "replaced": replaced, "target": target, "folder": folder,
                  "bytes": len(data)})
        return {"ok": True, "id": tid, "name": name, "w": w, "h": h,
                "replaced": replaced, "target": target, "folder": folder,
                "materialMap": "given" if material_png is not None
                               else ("derived" if derived else "none"),
                "emissiveMap": bool(emissive_png),
                "warning": "" if tiles else
                (f"{w}x{h} is not a square power of two, so it will not tile "
                 "cleanly on a block face. Fine for a model panel.")}

    def _ensure_imported_texture_cols(self):
        """(2026.12.16-7) folder + material/emissive columns, migrated in
        place on first use so existing workspaces gain them without a
        rebuild."""
        with self._connect() as conn:
            have = {r["name"] for r in conn.execute(
                "PRAGMA table_info(imported_textures)").fetchall()}
            for col, decl in (("folder", "TEXT NOT NULL DEFAULT ''"),
                              ("material", "BLOB"), ("emissive", "BLOB")):
                if col not in have:
                    conn.execute(
                        f"ALTER TABLE imported_textures ADD COLUMN {col} {decl}")
            conn.commit()



    def list_imported_textures(self) -> list:
        self._ensure_imported_texture_cols()
        with self._connect() as conn:
            try:
                rows = conn.execute(
                    "SELECT id,name,w,h,target,note,folder,created_at,"
                    "material IS NOT NULL AS hasMaterial,"
                    "emissive IS NOT NULL AS hasEmissive "
                    "FROM imported_textures ORDER BY name").fetchall()
            except Exception:
                return []
        return [dict(r) for r in rows]



    def imported_png(self, tid: str, which: str = "") -> bytes | None:
        """The imported PNG - '' the albedo, 'material'/'emissive' its PBR
        pair (2026.12.16-7)."""
        col = {"": "png", "material": "material", "emissive": "emissive"}.get(which)
        if not col:
            return None
        self._ensure_imported_texture_cols()
        with self._connect() as conn:
            try:
                row = conn.execute(
                    f"SELECT {col} AS b FROM imported_textures WHERE id=?", (tid,)).fetchone()
            except Exception:
                return None
        return bytes(row["b"]) if row and row["b"] else None



    def delete_imported_texture(self, tid: str) -> dict:
        prev_row = self.capture_row("imported_textures", "id", tid)  # (2026.12.17-1)
        with self._connect() as conn:
            row = conn.execute(
                "SELECT name FROM imported_textures WHERE id=?", (tid,)).fetchone()
            if not row:
                return {"ok": False, "error": "No such imported texture."}
            conn.execute("DELETE FROM imported_textures WHERE id=?", (tid,))
            conn.commit()
        self.record_action(
            "texture.delete", f"imported texture '{row['name']}' removed",
            undo=self.restore_row_op("imported_textures", prev_row),
            redo=self.delete_row_op("imported_textures", "id", tid),
            meta={"texture": row["name"], "id": tid})
        # Anything still bound to it will now report `missing`, which is the
        # honest answer rather than a silently untextured surface.
        return {"ok": True, "name": row["name"]}



    def slotmap_targets(self, project_ids=None, workspace_id: str = "",
                        limit: int = 0, folder: str = "") -> list:
        """The assets a colour mapping can be written to, with their slots.

        Models and props only: a structure binds its textures in its own
        source, so it has no slot to write and including it would invite an
        answer that cannot be applied.

        `limit` bounds the walk: the prompt doors ask for a page (sorted by
        name, so the page is stable), because a library of thousands cannot
        be listed in one prompt and should not be COMPILED for one either.
        The apply path passes no limit - it needs to find the named rows.
        With the persistent slot cache the first pass is the only expensive
        one, ever.

        (2026.12.20-9) `folder` narrows the walk to the folder AND
        EVERYTHING UNDER IT - the scope the settings page's UPDATE CHILDREN
        button asks for. Empty = the whole workspace, unchanged.
        """
        projects = self._project_index()
        root = ""
        if workspace_id:
            for w in self.list_workspaces():
                if w["id"] == workspace_id:
                    root = w.get("root") or ""
                    break
        want_folder = str(folder or "").strip().strip("/")
        wanted = [str(x) for x in (project_ids or []) if str(x).strip()]
        # Sorted by NAME before the walk, not after: with a limit the page
        # has to be the first N alphabetically or it is a random sample.
        ordered = sorted(projects.items(),
                         key=lambda kv: (kv[1].get("name") or kv[0]).lower())
        out = []
        for pid, p in ordered:
            if wanted and pid not in wanted:
                continue
            if not wanted:
                pfolder = p.get("folder") or ""
                if root and not (pfolder == root or pfolder.startswith(root.rstrip("/") + "/")):
                    continue
                # (2026.12.20-9) the folder-scoped walk: the folder and
                # everything under it, nothing else.
                if want_folder and not (pfolder == want_folder
                                        or pfolder.startswith(want_folder + "/")):
                    continue
            try:
                info = self.asset_slots(pid, p.get("headCommitId") or "")
            except Exception:
                continue
            if info.get("kind") not in ("model", "prop"):
                continue
            if not (info.get("slots") or []):
                continue
            out.append({"id": pid, "name": p.get("name") or pid,
                        "kind": info.get("kind"),
                        "slots": info.get("slots") or [],
                        "bindings": info.get("bindings") or {}})
            if limit and len(out) >= limit:
                break
        return out



    def slotmap_unmapped(self, workspace_id: str = "", limit: int = 400,
                          folder: str = "") -> dict:
        """Which assets still have colours no texture is bound to.

        (2026.12.16-1) THE UPDATE-THE-UNMAPPED ROUND. A model copied into a
        folder arrives with every colour flat; the folder's default bindings
        cover some hexes, siblings' own bindings cover others, and the rest
        is genuinely new. This walk reports, per asset, the colours that
        have NO binding (own meta or any scope default), and for each a
        SUGGESTION: the texture the rest of the library binds that same
        colour to, most votes first. The suggestion is what makes an
        automatic update honest - it follows the mapping the design already
        established instead of guessing.

        Also reports the textures nothing references (the "just imported
        and nothing wears it yet" list), because a new texture and an
        unmapped colour are the same round seen from both ends.
        """
        targets = self.slotmap_targets(None, workspace_id, limit=limit,
                                      folder=folder)
        # The vote table: every binding the studio carries, per colour.
        # Scope defaults vote once per scope; an asset's own bindings vote
        # once per asset. A colour most of the library agrees on is the
        # design; the top vote is the suggestion.
        votes = {}

        def vote(hx, tex):
            if not hx or not tex:
                return
            votes.setdefault(hx, {})
            votes[hx][tex] = votes[hx].get(tex, 0) + 1

        try:
            scope_rows = self._scope_rows() if hasattr(self, "_scope_rows") else {}
        except Exception:
            scope_rows = {}
        for _sc, keys in (scope_rows or {}).items():
            for hx, tex in ((keys or {}).get("slot_bindings") or {}).items():
                # (2026.12.16-7) bindings may be rich objects - the vote
                # counts by TEXTURE NAME, not by the whole object.
                vote(_norm_hex(hx), slot_binding_name(tex))
        for t in targets:
            for hx, tex in (t.get("bindings") or {}).items():
                vote(_norm_hex(hx), slot_binding_name(tex))

        def suggestion_for(hx):
            top, best = "", 0
            for tex, n in (votes.get(hx) or {}).items():
                if n > best or (n == best and tex < top):
                    top, best = tex, n
            return (top, best) if top else ("", 0)

        assets, unmapped_colours, suggestable = [], 0, 0
        for t in targets:
            try:
                resolved = self.resolved_slot_bindings(t["id"])
            except Exception:
                resolved = {}
            un = []
            for sl in t.get("slots") or []:
                hx = str(sl.get("hex", "")).upper()
                if not hx or hx in resolved:
                    continue
                sug, votes_n = suggestion_for(hx)
                if sug:
                    suggestable += 1
                un.append({"hex": hx, "name": sl.get("name") or "",
                           "count": sl.get("count", 0),
                           "suggest": sug, "votes": votes_n})
            if not un:
                continue
            unmapped_colours += len(un)
            assets.append({"id": t["id"], "name": t["name"],
                           "kind": t.get("kind") or "",
                           "unmapped": un,
                           "mapped": len(resolved)})
        # Textures nothing wears yet: not named by any binding anywhere.
        referenced = set()
        for hx, tally in votes.items():
            referenced.update(tally.keys())
        unused = [t["name"] for t in self.usable_textures()
                  if t["name"] not in referenced]
        return {"ok": True, "assets": assets,
                "totals": {"assets": len(assets),
                           "unmappedColours": unmapped_colours,
                           "suggestable": suggestable,
                           "scanned": len(targets)},
                "unusedTextures": unused[:60]}

    def slotmap_automap(self, workspace_id: str = "", apply: bool = False,
                        limit: int = 400, folder: str = "") -> dict:
        """Bind the unmapped colours the library already has an answer for.

        Builds the same strata.slotmap.v2 document the AI round would
        answer with - one asset per row, only the colours that carry a
        suggestion - and runs it through the SAME plan/apply machinery the
        paste door uses, so validation, preview and the write cannot drift
        apart. A colour with no suggestion stays flat and is reported, not
        guessed at.

        (2026.12.20-9) `folder` scopes the update to the folder and every
        child folder under it - the settings page's UPDATE CHILDREN button
        is this door, scoped. Empty = the whole workspace, unchanged.
        """
        report = self.slotmap_unmapped(workspace_id, limit=limit,
                                       folder=folder)
        if not report.get("ok"):
            return report
        rows = []
        for a in report["assets"]:
            bind = {u["hex"]: u["suggest"] for u in a["unmapped"] if u.get("suggest")}
            if bind:
                rows.append({"asset": a["name"], "bind": bind})
        if not rows:
            return {"ok": True, "dryRun": not apply, "assets": [],
                    "notes": ["Nothing to update: every colour either has a "
                              "binding or no suggestion the library agrees on."],
                    "textured": 0, "cleared": 0, "skipped": 0, "warnings": 0,
                    "report": report}
        text = json.dumps({"format": "strata.slotmap.v2", "assets": rows}, indent=1)
        res = self.plan_slotmap_batch({"batch": True}, text, apply=apply)
        if isinstance(res, dict):
            res["report"] = report
        return res

    def _slotmap_named_ids(self, got: dict, payload: dict) -> list:
        """The project ids a slotmap reply could possibly be about.

        Every shape the parser accepts puts the asset's NAME somewhere
        predictable; this collects them all, resolves names to ids against
        the project index (a lookup, no compile), and always includes the
        open asset so the nameless single-asset shape stays valid.
        """
        names = []

        def add(x):
            if isinstance(x, str) and x.strip():
                names.append(x.strip())

        rows = got.get("assets")
        if isinstance(rows, dict):
            for key, val in rows.items():
                add(key)
                if isinstance(val, dict):
                    add(val.get("asset") or val.get("name") or "")
        elif isinstance(rows, list):
            for r in rows:
                if isinstance(r, dict):
                    add(r.get("asset") or r.get("name") or "")
        add(got.get("asset") or got.get("name") or "")
        for key, val in got.items():
            if isinstance(val, dict):
                add(key)

        projects = self._project_index()
        by_name = {(p.get("name") or "").lower(): k for k, p in projects.items()}
        out = []
        for n in names:
            nid = by_name.get(n.lower())
            if nid:
                out.append(nid)
            elif n in projects:
                out.append(n)
        pid = (payload.get("projectId") or "").strip()
        if pid:
            out.append(pid)
        return list(dict.fromkeys(x for x in out if x))

    @staticmethod
    def _slotmap_rows(got: dict, targets: list) -> list:
        """Normalise every reply shape we accept into [{asset, bind}].

        The documented shape is `{"assets": [{"asset", "bind"}]}`. Models
        also send `{"assets": {"name": {"#hex": "texture"}}}` and a bare
        `{"asset_name": {"#hex": "texture"}}`, and an operator may paste any
        of them. Refusing a shape that carries the same information helps
        nobody, so all of them become the same list here.
        """
        rows = got.get("assets")
        out = []
        if isinstance(rows, dict):
            for key, val in rows.items():
                if not isinstance(val, dict):
                    continue
                inner = val.get("bind")
                if isinstance(inner, dict):
                    out.append({"asset": val.get("asset") or val.get("name") or key,
                                "bind": inner})
                else:
                    out.append({"asset": key, "bind": val})
        elif isinstance(rows, list):
            out = [r for r in rows if isinstance(r, dict)]
        elif isinstance(got.get("bind"), dict):
            out = [{"asset": got.get("asset") or got.get("name") or "",
                    "bind": got.get("bind")}]
        else:
            known = {str(t.get("name", "")).lower() for t in targets}
            matched = [(key, val) for key, val in got.items()
                       if isinstance(val, dict) and str(key).lower() in known]
            # If nothing matches, keep the dict-valued entries anyway: they
            # are almost certainly misspelled asset names, and the preview
            # can say which one instead of failing with a generic shape error.
            for key, val in (matched or [(k, v) for k, v in got.items()
                                         if isinstance(v, dict)]):
                inner = val.get("bind")
                out.append({"asset": key,
                            "bind": inner if isinstance(inner, dict) else val})
        norm = []
        for row in out:
            binds = row.get("bind")
            if not isinstance(binds, dict):
                for alt in ("bindings", "mapping", "slots"):
                    if isinstance(row.get(alt), dict):
                        binds = row.get(alt)
                        break
            norm.append({
                "asset": str(row.get("asset") or row.get("name")
                             or row.get("id") or "").strip(),
                "bind": binds if isinstance(binds, dict) else None,
            })
        return norm



    def plan_slotmap_batch(self, payload: dict, text: str, apply: bool = False) -> dict:
        """Parse one JSON reply and plan every asset's bindings.

        With apply=False nothing is written; the same per-asset plan is
        returned for the paste dialog to show before the operator commits.
        The parse, validation and preview therefore cannot drift apart.
        """
        got = extract_json_block(text or "", "strata.slotmap",
                                 accept=_looks_like_slotmap)
        if not got:
            return {"ok": False, "error":
                    "No JSON object in that text. Paste the whole reply, including "
                    'the {"bind": ...} or {"assets": [...]} block.'}
        # Measure ONLY what the reply names. The whole-library scan that
        # used to run here walked (and cold-compiled) every model in the
        # studio to validate a reply about three of them - at a few
        # hundred assets the paste door read as a hang. A reply cannot
        # bind an asset it never named, so the named set is the only set
        # that needs its slots.
        targets = self.slotmap_targets(self._slotmap_named_ids(got, payload) or None)
        by_name = {t["name"].lower(): t for t in targets}
        by_id = {t["id"]: t for t in targets}
        rows = self._slotmap_rows(got, targets)
        if not rows:
            # (2026.12.20-8) NAME WHAT WAS FOUND. "neither bind nor
            # assets" was true but useless - the operator could not tell
            # a wrong paste from a studio fault. The error now lists the
            # top-level keys and their value types so the fix is obvious.
            found = ", ".join(f'"{k}": {type(v).__name__}'
                              for k, v in list(got.items())[:8]) or "(empty object)"
            return {"ok": False, "error":
                    'That JSON has neither "bind" nor "assets" rows. It carries '
                    f'{found}. Expected {{"assets": [{{"asset": "name", '
                    '"bind": {"#RRGGBB": "texture"}}]}} - or a bare '
                    '{"asset_name": {"#RRGGBB": "texture"}} map.'}
        # Scope mode: instead of writing bindings on each asset, set them as
        # the default for a folder (dir:<path>), a project (prj:<id>) or the
        # whole studio (""), and every model and prop under it inherits them.
        # An asset that binds a colour itself still wins for that colour.
        # "global" and "*" are accepted spellings of the whole-studio scope,
        # because an empty string already means "no scope - write per asset".
        scope = str(payload.get("scope") or "").strip()
        if scope in ("global", "*"):
            scope = ""
        if scope or payload.get("scope") in ("global", "*"):
            return self._plan_scoped_slotmap(scope, rows, payload, apply)

        textures = self.usable_textures()
        every = {x["name"]: ((x.get("intent") or {}).get("target") or "block")
                 for x in textures}
        open_pid = (payload.get("projectId") or "").strip()
        planned, notes = [], []
        skipped = warnings = 0
        for row in rows:
            nm = row["asset"]
            t = by_name.get(nm.lower()) or by_id.get(nm)
            # A single-asset reply may omit the name; the open asset is then
            # the only sensible target, exactly as the v1 prompt describes.
            if not t and not nm and open_pid:
                t = by_id.get(open_pid)
            if not t:
                reason = ("not a model or prop with colour slots here"
                          if nm else "does not say which asset it is for")
                planned.append({
                    "id": "", "name": nm or "(unnamed asset)", "kind": "",
                    "unknown": True, "bound": {}, "cleared": [], "entries": [],
                    "notes": [], "reason": reason,
                })
                notes.append(f"{nm or '(unnamed)'}: {reason}.")
                skipped += 1
                continue
            binds = row["bind"]
            if not isinstance(binds, dict):
                planned.append({
                    "id": t["id"], "name": t["name"], "kind": t.get("kind") or "",
                    "unknown": True, "bound": {}, "cleared": [], "entries": [],
                    "notes": [], "reason": 'no "bind" object',
                })
                notes.append(f'{t["name"]}: no "bind" object - skipped.')
                skipped += 1
                continue
            plan = apply_slotmap({"bind": binds}, t["slots"], textures, every, t["kind"])
            if not plan.get("ok"):
                planned.append({
                    "id": t["id"], "name": t["name"], "kind": t.get("kind") or "",
                    "unknown": True, "bound": {}, "cleared": [], "entries": [],
                    "notes": [], "reason": plan.get("error") or "invalid mapping",
                })
                notes.append(f'{t["name"]}: {plan.get("error")}')
                skipped += 1
                continue
            cur = self.get_meta(t["id"], "slot_bindings") or {}
            if apply:
                # (2026.12.17-1) reversible: the asset's whole previous
                # binding map rides the undo op - one Ctrl+Z per asset in
                # the batch, applied as one journal entry.
                prev_binds = dict(cur)
                for hx, tex in plan["bind"].items():
                    cur[hx] = tex
                for hx in plan["clear"]:
                    cur.pop(hx, None)
                self.set_meta(t["id"], "slot_bindings", cur)
                self.record_action(
                    "binding.batch", f"slotmap on {t['name']} ({len(plan['bind'])} bound, {len(plan['clear'])} cleared)",
                    undo={"op": "set_project_meta", "projectId": t["id"],
                          "key": "slot_bindings", "value": prev_binds},
                    redo={"op": "set_project_meta", "projectId": t["id"],
                          "key": "slot_bindings", "value": cur},
                    project_ids=[t["id"]],
                    meta={"asset": t["name"], "bound": plan["bind"],
                          "cleared": plan["clear"], "before": prev_binds})
            entries = plan.get("entries") or []
            skipped += sum(1 for e in entries if e.get("state") == "skipped")
            warnings += sum(1 for e in entries
                            if e.get("state") == "bound" and e.get("reason"))
            planned.append({
                "id": t["id"], "name": t["name"], "kind": t.get("kind") or "",
                "bound": plan["bind"], "cleared": plan["clear"],
                "entries": entries,
                "notes": plan.get("notes") or [],
                "bindings": cur,
            })
            notes.extend(f'{t["name"]}: {m}' for m in plan.get("notes") or [])
        return {
            "ok": True,
            "dryRun": not apply,
            "assets": planned,
            "notes": notes,
            "textured": sum(len(a.get("bound") or {}) for a in planned),
            "cleared": sum(len(a.get("cleared") or []) for a in planned),
            "skipped": skipped,
            "warnings": warnings,
        }



    def _plan_scoped_slotmap(self, scope: str, rows: list, payload: dict, apply: bool) -> dict:
        """Plan (and optionally write) a folder/project level binding set.

        A scoped binding says "in this part of the library, this colour means
        this texture". It is validated against the union of the colour slots
        actually present under the scope - a colour no asset there carries is
        a problem, not a default - and against the textures that exist. The
        write lands in scope_settings, never in asset meta, so an asset that
        binds the colour itself keeps its own choice.
        """
        label = self.lock_label(scope)
        # Which assets live under this scope, and the union of their slots.
        boot = self.get_bootstrap_state()
        assets = []
        for pid, p in boot["projects"].items():
            folder = p.get("folder") or ""
            in_scope = True
            if scope.startswith("dir:"):
                root = scope[4:].rstrip("/")
                in_scope = folder == root or folder.startswith(root + "/")
            elif scope.startswith("prj:"):
                w = next((x for x in self.list_workspaces() if x["id"] == scope[4:]), None)
                in_scope = bool(w) and (folder == w["root"] or folder.startswith(w["root"].rstrip("/") + "/"))
            if not in_scope:
                continue
            kind = (p.get("track") or "").lower()
            if kind in ("texture", "structure"):
                continue
            assets.append({"id": pid, "name": p.get("name") or pid, "kind": kind})
        if not assets:
            return {"ok": False, "error":
                    f"Nothing lives under {label}, so a scoped binding there would "
                    "apply to nothing. Check the folder path."}

        # Merge every row's bind into one dict; a colour named twice with
        # different textures is a conflict the operator should hear about.
        merged, conflicts, named = {}, [], set()
        for row in rows:
            binds = row.get("bind")
            if not isinstance(binds, dict):
                continue
            for raw_hx, tex in binds.items():
                hx = _norm_hex(raw_hx)
                if not hx:
                    continue
                if tex in (None, "", False):
                    merged.pop(hx, None)
                    continue
                name = str(tex).strip()
                if hx in merged and merged[hx] != name:
                    conflicts.append(f"{hx} is bound to both {merged[hx]} and {name}")
                merged[hx] = name
                named.add(row.get("asset") or "")
        if not merged and not conflicts:
            return {"ok": False, "error":
                    "That reply has no bindings in it. A scoped mapping is "
                    '{"bind": {"#RRGGBB": "texture"}}.'}

        # Validate: the texture must exist; the colour must occur somewhere
        # under the scope (or be explicitly aimed at a named asset there).
        textures = self.usable_textures()
        known = {x["name"] for x in textures}
        # The union walk is LAZY and CAPPED. A reply names a handful of
        # colours; the assets the reply itself names are checked first
        # (they are the intent), then the rest in name order - and the
        # walk stops the moment every named colour has been seen. A cold
        # scan of a thousand-asset scope to disprove one colour is not a
        # price a paste door should pay, so the disproof stops at 300
        # and says so.
        union_slots = set()
        wanted = set(merged)
        named_lc = {str(n).lower() for n in named if n}
        named_assets = [a for a in assets if (a.get("name") or "").lower() in named_lc]
        named_ids = {a["id"] for a in named_assets}
        rest = [a for a in assets if a["id"] not in named_ids]
        walked = 0
        for a in named_assets + rest:
            if not wanted:
                break
            walked += 1
            if walked > 300:
                break
            hexes = self._hexes_of(a["id"])
            union_slots |= hexes
            wanted -= hexes
        problems = list(conflicts)
        for hx, name in merged.items():
            if name not in known:
                problems.append(f"there is no texture called {name!r}")
            if hx not in union_slots:
                if walked > 300:
                    problems.append(
                        f"the colour {hx} was not found in the first 300 assets "
                        f"under {label} - aim it at a named asset if you are sure "
                        "it exists")
                else:
                    problems.append(f"no model or prop under {label} uses the colour {hx}")
        if problems and not apply:
            return {"ok": True, "dryRun": True, "scope": scope, "scopeLabel": label,
                    "bind": merged, "assets": assets, "problems": problems,
                    "notes": [], "textured": 0, "cleared": 0,
                    "skipped": len(problems), "warnings": 0}
        if apply and problems:
            return {"ok": False, "error":
                    "Nothing was written. " + "; ".join(problems[:4])}

        if apply:
            self.set_scope_setting(scope, "slot_bindings", merged)
        return {
            "ok": True, "dryRun": not apply, "scope": scope, "scopeLabel": label,
            "bind": merged, "assets": assets, "problems": [],
            "notes": ([f"{len(assets)} asset(s) under {label} inherit these bindings"]
                      if apply else []),
            "textured": len(merged), "cleared": 0,
            "skipped": 0, "warnings": len(conflicts),
        }

    def apply_slotmap_batch(self, payload: dict, text: str) -> dict:
        """Apply one JSON reply that may cover many assets.

        Both shapes are accepted: the single-asset {"bind": ...} that the
        per-asset prompt asks for, and the {"assets":[{"asset","bind"}]} of
        the batch prompt. An operator pasting the wrong one into the other
        door is not an error worth refusing.
        """
        return self.plan_slotmap_batch(payload, text, apply=True)



    def blockshape_candidates(self, workspace_id: str = "") -> list:
        """Every model or prop that could be a block shape, with its size.

        Measured from the compiled geometry rather than guessed from the
        name, because the whole question is whether the thing fits inside
        one block and a name is no evidence of that.
        """
        boot = self.get_bootstrap_state()
        root = ""
        if workspace_id:
            for w in self.list_workspaces():
                if w["id"] == workspace_id:
                    root = w.get("root") or ""
                    break
        out, skipped = [], []
        for pid, p in boot["projects"].items():
            folder = p.get("folder") or ""
            if root and not (folder == root or folder.startswith(root.rstrip("/") + "/")):
                continue
            cm = self._commit_row(pid, p.get("headCommitId") or "")
            dsl = (cm["dsl"] if cm else "") or ""
            if not dsl.strip():
                continue
            # Block shape mode is a model switch: a prop is a swept solid
            # and a structure is a volume of cells, so neither can be the
            # shape of one block however small it is.
            kind = detect_kind_from_source(dsl) or p.get("track") or ""
            if kind != "model":
                continue
            rep = blockshape_report(dsl)
            spans = rep.get("spans") or []
            if not spans:
                # A model with no boxes has no shape to judge.
                skipped.append(p.get("name") or pid)
                continue
            los = [min(sp[0][i] for sp in spans) for i in range(3)]
            his = [max(sp[1][i] for sp in spans) for i in range(3)]
            size = [his[i] - los[i] for i in range(3)]
            # Two different facts, and conflating them made almost every
            # asset read as "too big". Whether the SHAPE fits one block is
            # about its extent. Whether it is already authored inside the
            # 0..16 envelope is about where it was placed - a model built
            # centred on the origin fails that and is fixed with an offset,
            # so it is a correction, not a disqualification.
            fits = all(size[i] <= BLOCK_ENVELOPE + 1e-6 for i in range(3))
            in_env = all(-1e-6 <= los[i] and his[i] <= BLOCK_ENVELOPE + 1e-6
                         for i in range(3))
            out.append({
                "id": pid, "name": p.get("name") or pid, "kind": kind,
                "folder": folder,
                "size": [round(float(x), 2) for x in size],
                "at": [round(float(x), 2) for x in los],
                "fits": bool(fits),
                "inEnvelope": bool(in_env),
                "boxes": rep.get("boxes", 0),
                "valid": bool(rep.get("ok")),
                "on": bool((self.get_meta(pid, "block_shape") or {}).get("on")),
            })
        out.sort(key=lambda d: d["name"].lower())
        self._blockshape_skipped = skipped
        return out



    def apply_blockshapes(self, shapes: list) -> dict:
        """Turn block shape mode on or off per asset, from an AI's JSON."""
        cands = {c["name"].lower(): c for c in self.blockshape_candidates()}
        changed, kept, notes = [], [], []
        for row in (shapes or []):
            if not isinstance(row, dict):
                continue
            nm = str(row.get("asset") or row.get("name") or "").strip()
            want = bool(row.get("blockShape", row.get("block_shape")))
            c = cands.get(nm.lower())
            if not c:
                notes.append(f"{nm or '(unnamed)'}: not a model or prop here - skipped.")
                continue
            if want and not c["fits"]:
                # Too big to ever be one block: the validator would reject it
                # anyway, and refusing here says why rather than leaving the
                # operator to find a red panel later.
                sz = c["size"]
                notes.append(f'{c["name"]}: {sz[0]}x{sz[1]}x{sz[2]} voxels is bigger '
                             "than one block, so block shape mode stays off.")
                continue
            if want and not c.get("inEnvelope"):
                notes.append(f'{c["name"]}: fits one block but is authored at '
                             f'{c["at"]} - offset it into 0..{BLOCK_ENVELOPE} and the '
                             "validator will pass.")
            if want == c["on"]:
                kept.append({"name": c["name"], "on": c["on"]})
                continue
            # (2026.12.17-1) captured + reversible per asset.
            prev_flag = self.get_meta(c["id"], "block_shape") or {}
            self.set_meta(c["id"], "block_shape", {"on": want})
            self.record_action(
                "blockshape", f"block shape {'on' if want else 'off'} on {c['name']}",
                undo={"op": "set_project_meta", "projectId": c["id"],
                      "key": "block_shape", **({"value": prev_flag} if prev_flag else {})},
                redo={"op": "set_project_meta", "projectId": c["id"],
                      "key": "block_shape", "value": {"on": want}},
                project_ids=[c["id"]],
                meta={"asset": c["name"], "to": want, "from": c["on"]})
            changed.append({"name": c["name"], "on": want,
                            "reason": str(row.get("reason") or "")[:90]})
        return {"ok": True, "changed": changed, "unchanged": kept, "notes": notes}



    def _slot_cache_get(self, project_id: str, commit_id: str):
        """The persisted slot answer for one revision, or None.

        Slots are a pure function of the revision's source text, so a
        compile only ever needs to happen ONCE per (project, commit) -
        across restarts too. Before this table, a cold server walking the
        slot doors (batch mapping, the plan prompt) recompiled every
        model in the library, which at a few hundred assets read as a
        hang. The table is keyed on the commit, so a new revision simply
        writes a new row and an old one is never wrong.
        """
        try:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT payload FROM slot_cache WHERE project_id=? AND commit_id=?",
                    (project_id, commit_id)).fetchone()
            if not row:
                return None
            import json as _json
            return _json.loads(row["payload"])
        except Exception:
            return None

    def _hexes_of(self, project_id: str) -> set:
        """Just the colour hexes of an asset's head revision.

        The bulk validation walks (a scoped mapping asking "does any asset
        under this scope carry this colour?") do not need palettes, meta
        or scope resolution - they need the hexes. This is the cache read
        and nothing else, so a 300-asset disproof is 300 indexed rows
        rather than 300 full asset_slots calls.
        """
        try:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT head_commit_id FROM projects WHERE id=?",
                    (project_id,)).fetchone()
            head = (row["head_commit_id"] if row else "") or ""
            if not head:
                return set()
            hit = self._slot_cache_get(project_id, head)
            if hit is None:
                hit = self._slots_of_revision(project_id, head)
                self._slot_cache_put(project_id, head, hit)
            return {str(sl.get("hex") or "").upper()
                    for sl in (hit.get("slots") or [])}
        except Exception:
            return set()

    def _slot_cache_put(self, project_id: str, commit_id: str, hit: dict) -> None:
        try:
            import json as _json
            with self._connect() as conn:
                conn.execute(
                    "CREATE TABLE IF NOT EXISTS slot_cache ("
                    " project_id TEXT NOT NULL, commit_id TEXT NOT NULL,"
                    " payload TEXT NOT NULL, updated_at TEXT,"
                    " PRIMARY KEY (project_id, commit_id))")
                conn.execute(
                    "INSERT INTO slot_cache (project_id, commit_id, payload, updated_at)"
                    " VALUES (?,?,?,?) ON CONFLICT(project_id, commit_id)"
                    " DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at",
                    (project_id, commit_id, _json.dumps(hit), now_iso()))
        except Exception:
            pass        # a cache that cannot write must never break the read

    def _slots_of_revision(self, project_id: str, head: str) -> dict:
        """Compile one revision and read its colour slots. The uncached
        path - callers go through asset_slots, which caches first."""
        commit = self._commit_row(project_id, head)
        dsl = (commit["dsl"] or "").strip()
        if not dsl:
            return {"kind": "", "slots": [], "error": ""}
        # (2026.12.16-7) The workspace's bank vocabulary rides this compile
        # too - a model whose events reference cues that live in bank assets
        # compiled fine through every authoring door, then read as "does not
        # compile, so it has no slots" HERE because this one path forgot the
        # library. One contract, every compile door.
        try:
            _libs = self._library_compile_map()
        except Exception:
            _libs = None
        result = compile_source(dsl, library=_libs, report=False)
        if not result.ok:
            return {"kind": result.kind or "", "slots": [],
                    "error": "This revision does not compile, so it has no slots yet."}
        doc, kind = result.doc, result.kind
        counts = {}

        def bump(col, where):
            if not col:
                return
            hx = col if isinstance(col, str) else None
            if hx is None:
                try:
                    hx = "#%02X%02X%02X" % tuple(int(c) for c in col[:3])
                except Exception:
                    return
            hx = hx.upper()
            if not hx.startswith("#"):
                hx = "#" + hx
            e = counts.setdefault(hx, {"hex": hx, "count": 0, "where": []})
            e["count"] += 1
            if where and where not in e["where"]:
                e["where"].append(where)

        if kind == "model":
            for name, bone in (doc.bones or {}).items():
                for bx in (getattr(bone, "boxes", None) or []):
                    bump(getattr(bx, "colorspec", None) or getattr(bx, "color", None), name)
        elif kind == "prop":
            for sol in (getattr(doc, "solids", None) or {}).values() if isinstance(
                    getattr(doc, "solids", None), dict) else (getattr(doc, "solids", None) or []):
                bump(getattr(sol, "colorspec", None) or getattr(sol, "color", None),
                     getattr(sol, "name", ""))
        elif kind == "structure":
            for alias, m in (getattr(doc, "materials", None) or {}).items():
                bump(m.get("color"), alias)
        return {"kind": kind,
                "slots": sorted(counts.values(), key=lambda d: -d["count"]),
                "error": ""}

    def asset_slots(self, project_id: str, head: str = "") -> dict:
        """The material slots of a model or prop, keyed on colour.

        A box or a swept solid already carries `color=#hex`, and the region
        palette already names those colours - so the colour IS the slot. A
        model has many boxes but few distinct colours, which is why binding
        per colour answers "which part of the model" without needing a new
        grammar or a slot per box.

        The answer is cached twice: in memory for the session, and in the
        slot_cache table for good. The compile is the expensive part and
        its result never changes for the same source text.
        """
        if not head:
            boot = self.get_bootstrap_state()
            proj = boot["projects"].get(project_id)
            if not proj:
                raise ValueError("Project not found")
            head = proj.get("headCommitId") or ""
        cache = getattr(self, "_asset_slots_cache", None)
        if cache is None:
            cache = self._asset_slots_cache = {}
        key = (project_id, head)
        hit = cache.get(key)
        if hit is None:
            hit = self._slot_cache_get(project_id, head)
            if hit is None:
                hit = self._slots_of_revision(project_id, head)
                self._slot_cache_put(project_id, head, hit)
            if len(cache) > 256:
                cache.clear()
            cache[key] = hit
        # Palette names are cheap and follow the style lock, so they are
        # applied fresh rather than baked into the cached geometry counts.
        names = {c["hex"]: c["name"] for c in
                 [{"hex": h, "name": n} for n, h in named_palette(
                     self.effective_lock("", self.get_settings().get("styleLock", "")))]}
        slots = [dict(sl) for sl in hit["slots"]]
        for sl in slots:
            sl["name"] = names.get(sl["hex"], "")
        own = self.get_meta(project_id, "slot_bindings") or {}
        effective = self.resolved_slot_bindings(project_id)
        # (2026.12.16-6) WHERE each binding came from. The slots card used
        # to show only the asset's OWN bindings, so a folder or studio
        # default - the one actually applying - read as "flat colour" and
        # the whole mapping looked broken. The scope ladder is walked per
        # colour, most specific win, and the label says which scope that is.
        sources = {}
        try:
            own_upper = {str(k).upper() for k in own}
            rows = {}
            with self._connect() as conn:
                for r in conn.execute(
                        "SELECT scope, value FROM scope_settings WHERE key=?",
                        ("slot_bindings",)).fetchall():
                    try:
                        v = json.loads(r["value"] or "{}")
                    except Exception:
                        continue
                    if isinstance(v, dict) and v:
                        rows[r["scope"] or ""] = {str(k).upper() for k in v}
            ladder = list(self.scopes_for_asset(project_id))   # general -> specific
            for hx in effective:
                h = str(hx).upper()
                if h in own_upper:
                    sources[h] = "this asset"
                    continue
                winner = ""
                for sc in ladder:                # LAST match in the ladder wins
                    if h in (rows.get(sc) or set()):
                        winner = sc
                if not winner:
                    sources[h] = "studio default"
                else:
                    sources[h] = self.lock_label(winner) if winner else "studio default"
        except Exception:
            sources = {}
        out = {"ok": True, "kind": hit["kind"], "slots": slots,
               "bindings": own,
               "effectiveBindings": effective,
               "bindingSources": sources,
               "scope": self.resolved_settings(project_id).get("slot_bindings", {})}
        if hit.get("error"):
            out["error"] = hit["error"]
        return out



    def usable_textures(self, target: str = "", scope="",
                        strict: bool = False) -> list:
        """Every texture that could be bound, marked with whether it fits.

        The target used to be a hard filter, and the default target is
        "block" - so in a workspace where nobody had ever set THIS TEXTURE
        IS FOR, mapping a model was offered nothing at all and looked
        broken. "block" is a guess the studio made, not a declaration the
        operator made, so it cannot be grounds for hiding the texture.

        Every texture is returned with `fits` saying whether its declared
        target matches what is asking. The caller shows the mismatched ones
        differently rather than pretending they do not exist; pass
        strict=True where only fitting ones are wanted.

        `scope` limits the search by folder: "" or "all" is everything, a
        path is that folder and everything under it. (2026.12.16-6) It may
        also be a LIST of paths - a texture is offered when its folder sits
        under ANY of them, so a batch that spans several folders sees every
        relevant catalogue at once.
        """
        if isinstance(scope, (list, tuple)):
            wants = []
            for one in scope:
                w = str(one or "").strip().strip("/")
                if w and w.lower() not in ("", "all", "*") and w not in wants:
                    wants.append(w)
        else:
            w = str(scope or "").strip().strip("/")
            wants = [] if w.lower() in ("", "all", "*") else [w]
        out = []
        for t in self.list_textures():
            pid = t.get("id") or t.get("projectId") or ""
            own = t.get("target") or ""
            if t.get("source") == "imported":
                # An imported PNG was not authored against a target, so it is
                # offered everywhere unless the importer narrowed it.
                intent = {"target": own or "any", "wrap": "around", "note": t.get("note", "")}
            else:
                intent = self.texture_intent(pid) if pid else {"target": "block"}
            have = intent.get("target") or "block"
            fits = (not target) or have == target or have == "any"
            if strict and not fits:
                continue
            folder = t.get("folder") or ""
            if wants and not any(folder == w or folder.startswith(w + "/")
                                 for w in wants):
                # An imported texture has no folder, so it belongs to every
                # scope: it was added to the workspace, not filed in it.
                if t.get("source") != "imported":
                    continue
            row = dict(t)
            row["intent"] = intent
            row["fits"] = bool(fits)
            out.append(row)
        return out



    def texture_scopes(self) -> list:
        """Every folder a texture lives in - INCLUDING its ancestors.

        (2026.12.17-3) The picker used to list only the EXACT folder each
        texture sits in, so a texture in STRATA/Armor/S2/Textures offered
        that leaf but not STRATA/Armor or STRATA - "some of the folders
        are shown and some not". The rule the operator asked for is the
        plain one: a folder that has a texture in it (or anywhere under
        it) is an option. So every texture contributes its whole folder
        path, one entry per segment, each carrying:

          direct - textures sitting exactly in that folder
          count  - textures at OR under it (what picking it offers)

        Imported textures have no folder and belong to every scope, so
        they are not counted in any folder's numbers.
        """
        tally = {}
        for t in self.list_textures():
            if t.get("source") == "imported":
                continue
            folder = (t.get("folder") or "").strip().strip("/")
            if not folder:
                continue
            segs = folder.split("/")
            for i in range(1, len(segs) + 1):
                path = "/".join(segs[:i])
                row = tally.setdefault(path, {"direct": 0, "count": 0})
                if i == len(segs):
                    row["direct"] += 1
                row["count"] += 1
        # Root-first (ancestors before their children), then alphabetical
        # within a depth: STRATA reads above STRATA/Armor reads above
        # STRATA/Armor/S2, and the picker reads like the tree it is.
        out = [{"path": k, "count": v["count"], "direct": v["direct"]}
               for k, v in tally.items()]
        out.sort(key=lambda d: (d["path"].count("/"), d["path"].lower()))
        return out
