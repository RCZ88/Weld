"""StudioStorage: scoped configuration - project and folder level defaults.

Style locks already layer global -> project -> folder (artdir.py). This
module generalises the same idea to the settings that used to exist only
per asset, so an operator can say "every model in village/ binds #8A7A5A to
planks_worn and is authored as a block shape" once, at the folder, instead
of once per asset.

Scopes use the same vocabulary as locks:

    ""              every project (the studio default)
    "prj:<id>"      one project (a top-level workspace folder)
    "dir:<path>"    one folder and everything under it

Keys stored today:

    slot_bindings   {"#RRGGBB": "texture_name"} - merged with the asset's
                    own bindings, the asset winning per colour
    blockshape      {"on": true|false} - default block-shape mode for models
    target_size     "24" - the preferred voxel budget for new work

Asset-level values (asset meta) always override a scoped default; a folder
overrides its project; a project overrides the global default. Resolution
walks the same scopes_for_asset() chain the locks use, so the two systems
can never disagree about what covers an asset.
"""

import json
import uuid

from studio.util import now_iso

from studio.scene_timeline import clean_timeline

SCOPE_KEYS = {
    "slot_bindings": {
        "kind": "object",
        "what": "colour -> texture bindings every model and prop in scope inherits",
    },
    "blockshape": {
        "kind": "object",
        "what": "default one-block-shape mode for models in scope",
    },
    "target_size": {
        "kind": "string",
        "what": "preferred voxel budget for new assets in scope",
    },
    # The animation lock: which clips every model/prop in scope must carry,
    # with a description of each. Stored like the other scoped settings and
    # layered the same way (folder beats project beats studio), so
    # "everything in mobs/ needs idle, walk, hit_react, stagger, death" is
    # said once at the folder instead of once per asset.
    "anim_lock": {
        "kind": "object",
        "what": "required animation clips (name + description each) for models in scope",
    },
    # The style BUDGET (complexity / detail / symmetry / proportions),
    # scoped. The style LOCK is art direction text; this is the shape
    # budget the shape controls set per asset. Scoped, a folder says
    # "everything here is cx 2, chunky" once, and a batch filed into it
    # follows the FOLDER's budget instead of whatever asset happened to
    # be open when the popup was filled - which was the wrong-style bug.
    "style": {
        "kind": "object",
        "what": "shape budget (complexity, detail, symmetry, proportions) for new assets in scope",
    },
    # THE MODEL GEOMETRY POLICY SCOPE (2026.12.6-4): "boxes" (the
    # STRATA default - rule strata.geometry.v1) or "any" (a genuinely
    # non-STRATA workflow where shaped primitives are allowed). Scoped so
    # one folder of non-STRATA models can opt out without opening the
    # whole studio, and layered exactly like the other locks.
    "model_geometry": {
        "kind": "string",
        "what": "model geometry policy in scope: boxes (STRATA default, rule strata.geometry.v1) or any (non-STRATA workflow)",
    },
    # THE TEXTURE SOURCING SCOPE (2026.12.15-3): "the ability to select a
    # scope in which which texture to select out of, from like which folder
    # to select the texture from, because the AI is going to go blindly
    # with all the textures in different locations." Which folder's
    # textures ride the prompts and the binding pickers for assets in
    # this scope - '' (or "all") is the whole workspace, a path is that
    # folder and everything under it. Imported PNGs belong to every
    # scope (they were added to the workspace, not filed in it), the
    # same rule usable_textures() already applies.
    "texture_scope": {
        "kind": "string",
        "what": "which folder's textures ride the prompts and binding pickers for assets in scope ('' = the whole workspace)",
    },
    # THE EXPORT FORMAT MAPPING (2026.12.4-10): which file each KIND of
    # asset becomes when exported - "the model leaves as .json and the
    # texture as .jpg". Scoped like everything else, so one folder can
    # ship .jpg textures while the rest of the studio ships .png, and a
    # resolution walks the same ladder the locks use.
    "export_formats": {
        "kind": "object",
        "what": "per-track export format mapping (model/prop/texture/structure/flora/sfx/vfx -> format)",
    },
}

# The six real tracks and the formats each can honestly produce. The
# defaults mirror each track's natural interchange: box-built models have
# an engine .json (boxmodel), profile-built props are meshes (.glb),
# textures render (.png), sfx banks generate (.wav). A scope that sets
# nothing behaves exactly as the studio did before the mapping existed.
EXPORT_TRACK_DEFAULTS = {
    "model": "json", "prop": "glb", "texture": "png",
    "structure": "json", "flora": "json", "sfx": "wav", "vfx": "json",
}
EXPORT_TRACK_FORMATS = {
    "model": ("json", "glb", "obj", "stl", "dsl", "zip", "png", "jpg", "report"),
    "prop": ("json", "glb", "obj", "stl", "dsl", "zip", "png", "jpg", "report"),
    "structure": ("json", "glb", "obj", "stl", "dsl", "zip", "png", "report"),
    "flora": ("json", "glb", "obj", "stl", "dsl", "zip", "png", "report"),
    "texture": ("png", "jpg", "dsl", "zip", "report"),
    "sfx": ("wav", "zip", "dsl", "report"),
    "vfx": ("json", "zip", "dsl", "report"),
}


def _clean_model_geometry(value):
    """"boxes" | "any", nothing else. Everything a caller might paste -
    True, "box", "strict", a partial JSON - folds to the STRATA default
    ("boxes"), because the policy is the strict side and only an explicit
    "any" opens it."""
    v = str(value or "").strip().lower()
    return "any" if v == "any" else "boxes"


def _clean_export_formats(value):
    """Normalise a scoped export mapping: only the six real tracks, only
    formats that track can actually export ("jpeg" folds to "jpg").
    Anything else a caller might paste - a runbook step, a partial JSON,
    a typo - is dropped rather than saved, so the export path can never
    be wedged by a mapping nobody can export."""
    if not isinstance(value, dict):
        return {}
    out = {}
    for track, allowed in EXPORT_TRACK_FORMATS.items():
        fmt = str(value.get(track) or "").strip().lower()
        if fmt == "jpeg":
            fmt = "jpg"
        if fmt and fmt in allowed:
            out[track] = fmt
    return out


def _clean_style_scope(value):
    """Normalise a scoped style budget to the four known keys.

    Anything a caller might paste - a full style dict from the sidebar,
    a runbook step, a partial JSON - is reduced to the keys the shape
    controls actually read, with sane types, so a saved budget never
    breaks the prompt builder.
    """
    if not isinstance(value, dict):
        return None
    out = {}
    try:
        cx = int(value.get("complexity", 3))
        if 1 <= cx <= 5:
            out["complexity"] = cx
    except (TypeError, ValueError):
        pass
    for k, allowed in (("detail", ("low", "medium", "high")),
                       ("symmetry", ("none", "x", "y", "xy")),
                       ("proportions", ("stubby", "even", "mixed", "lanky"))):
        v = str(value.get(k) or "").strip().lower()
        if v in allowed:
            out[k] = v
    return out or None


def _clean_anim_lock(value):
    """Normalise an animation lock: {clips: [{name, desc}], notes}.

    Accepts the loose shapes a pasted JSON or a runbook step might carry -
    a bare list of names, a list of dicts, name -> description pairs - so
    saving one never fails on shape.
    """
    if value is None:
        return {}
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except Exception:
            value = [c.strip() for c in value.split(",") if c.strip()]
    clips = []
    if isinstance(value, dict):
        raw = value.get("clips")
        notes = str(value.get("notes") or "").strip()
    elif isinstance(value, list):
        raw, notes = value, ""
    else:
        return {}
    if isinstance(raw, dict):
        raw = [{"name": k, "desc": v} for k, v in raw.items()]
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, str):
                name, desc = item.strip(), ""
            elif isinstance(item, dict):
                name = str(item.get("name") or item.get("clip") or "").strip()
                desc = str(item.get("desc") or item.get("description")
                           or item.get("note") or "").strip()
            else:
                continue
            if not name:
                continue
            clips.append({"name": name, "desc": desc})
    # Dedupe by name, keep order.
    seen, out = set(), []
    for c in clips:
        if c["name"].lower() in seen:
            continue
        seen.add(c["name"].lower())
        out.append(c)
    out = out[:24]
    if not out and not notes:
        return {}
    lock = {"clips": out}
    if notes:
        lock["notes"] = notes[:2000]
    return lock


class ScopeMixin:
    """Scoped configuration, layered like the style locks."""

    def _ensure_scope_table(self):
        with self._connect() as conn:
            conn.execute(
                "CREATE TABLE IF NOT EXISTS scope_settings ("
                " scope TEXT NOT NULL,"
                " key TEXT NOT NULL,"
                " value TEXT NOT NULL,"
                " updated_at TEXT,"
                " PRIMARY KEY (scope, key))")

    def list_scope_settings(self) -> list:
        try:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT * FROM scope_settings ORDER BY scope, key").fetchall()
            return [{"scope": r["scope"], "key": r["key"],
                     "value": _parse_value(r["value"]), "at": r["updated_at"]}
                    for r in rows]
        except Exception:
            return []

    def set_scope_setting(self, scope: str, key: str, value) -> dict:
        scope = (scope or "").strip()
        # "global" / "*" name the whole-studio scope, whose canonical id is
        # the empty string (the same id the style locks use).
        if scope in ("global", "*"):
            scope = ""
        if key not in SCOPE_KEYS:
            raise ValueError(f"{key!r} is not a scoped setting; the valid ones are: "
                             + ", ".join(sorted(SCOPE_KEYS)))
        if key == "slot_bindings":
            if not isinstance(value, dict):
                raise ValueError("slot_bindings must be an object of {\"#hex\": \"texture\"}")
            value = {str(k).upper(): str(v) for k, v in value.items() if str(v).strip()}
        elif key == "blockshape":
            value = {"on": bool((value or {}).get("on", True))}
        elif key == "anim_lock":
            value = _clean_anim_lock(value)
        elif key == "export_formats":
            value = _clean_export_formats(value)
            if not value:
                # An empty mapping clears the scope's setting: the tracks
                # fall back to the broader scopes / the built-in defaults.
                with self._connect() as conn:
                    conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                                 (scope, key))
                return {"ok": True, "settings": self.list_scope_settings()}
        elif key == "style":
            value = _clean_style_scope(value)
            if value is None:
                # An empty or unusable budget clears the scope's setting
                # rather than saving a broken one.
                with self._connect() as conn:
                    conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                                 (scope, key))
                return {"ok": True, "settings": self.list_scope_settings()}
        elif key == "model_geometry":
            # "boxes" | "any" only; the strict side is the default so an
            # unusable value never opens a non-STRATA scope by accident.
            value = _clean_model_geometry(value)
        elif key == "texture_scope":
            # "" / "all" / "*" name the whole workspace; anything else must
            # be a real folder path (or a parent of one) - a scope pointing
            # at a folder that does not exist would silently offer NOTHING,
            # and silent approximation is a bug (rule 19). Refuse it loudly.
            v = str(value or "").strip().strip("/")
            if v.lower() in ("", "all", "*"):
                v = ""
            else:
                known = set(self.list_folders())
                try:
                    known |= {t.get("folder") or "" for t in self.list_textures()}
                except Exception:
                    pass
                known.discard("")
                ok = v in known or any(
                    f == v or f.startswith(v + "/") for f in known)
                if not ok:
                    raise ValueError(
                        f"texture_scope {v!r} is not a folder in this workspace "
                        "(or a parent of one). Use one of: "
                        + ", ".join(sorted(known)[:24])
                        + (" ..." if len(known) > 24 else "")
                        + " - or '' for the whole workspace.")
            value = v
        else:
            value = str(value or "").strip()
        with self._connect() as conn:
            if value or value is False or value == {}:
                conn.execute(
                    "INSERT INTO scope_settings (scope, key, value, updated_at)"
                    " VALUES (?,?,?,?) ON CONFLICT(scope, key) DO UPDATE SET"
                    " value=excluded.value, updated_at=excluded.updated_at",
                    (scope, key, json.dumps(value), now_iso()))
            else:
                conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                             (scope, key))
        return {"ok": True, "settings": self.list_scope_settings()}

    def clear_scope_setting(self, scope: str, key: str) -> dict:
        with self._connect() as conn:
            conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                         ((scope or "").strip(), key))
        return {"ok": True, "settings": self.list_scope_settings()}

    # ---- resolution -----------------------------------------------------

    def _scope_rows(self) -> dict:
        """{scope: {key: value}} from the table."""
        out = {}
        for row in self.list_scope_settings():
            out.setdefault(row["scope"], {})[row["key"]] = row["value"]
        return out

    def resolved_settings(self, project_id: str) -> dict:
        """Every scoped key as it applies to one asset, with provenance.

        The value an asset actually sees is the most specific one set on the
        chain that covers it; the response says which scope that was, so the
        UI can show 'inherited from folder village/' instead of a bare value.
        """
        rows = self._scope_rows()
        chain = self.scopes_for_asset(project_id)     # general -> specific
        out = {}
        for key in SCOPE_KEYS:
            hit = None
            for sc in chain:
                v = rows.get(sc, {}).get(key)
                if v is not None and v != {} and v != "":
                    hit = (sc, v)
            if hit:
                out[key] = {"value": hit[1], "from": hit[0],
                            "fromLabel": self.lock_label(hit[0])}
            else:
                out[key] = {"value": None, "from": None, "fromLabel": ""}
        # The animation requirement can also be set on ONE asset (the
        # customize JSON's assets target); it is the innermost scope of
        # all, so show it as what this asset actually sees.
        if project_id:
            own = self.get_meta(project_id, "anim_lock") or {}
            if isinstance(own, dict) and own.get("clips"):
                out["anim_lock"] = {"value": own, "from": "asset",
                                    "fromLabel": "this asset"}
        return out

    def defaults_chain_for_folder(self, folder: str) -> dict:
        """The whole inheritance ladder, per key, for a FOLDER.

        The identity card of a folder shows not just "what applies" but HOW:
        for every scoped key, the line of levels from the studio down to
        this folder, which of them set the key, and which one wins (the
        innermost). This is the "how inner folders override outer ones"
        answer, as data.
        """
        rows = self._scope_rows()
        chain = self.scopes_for_folder(folder or "")
        out = {}
        for key in SCOPE_KEYS:
            ladder, winner = [], None
            for sc in chain:
                v = rows.get(sc, {}).get(key)
                has = v is not None and v != {} and v != ""
                ladder.append({"scope": sc, "label": self.lock_label(sc),
                               "set": has, "value": v if has else None})
                if has:
                    winner = sc
            out[key] = {"ladder": ladder,
                        "winner": winner,
                        "winnerLabel": self.lock_label(winner) if winner else "",
                        "value": next((r["value"] for r in ladder if r["scope"] == winner), None)
                        if winner else None}
        return out

    def style_chain_for_folder(self, folder: str) -> dict:
        """The style BUDGET ladder for a folder: which level sets a budget,
        which one wins, and the resolved budget itself (or None).

        The batch popup asks this for the DESTINATION folder, so the shape
        budget a batch follows is the folder's own - not the budget of
        whatever asset happened to be open. That was the "wrong style
        applied to my batch" bug: the lock was already folder-resolved but
        the budget silently followed the sidebar.
        """
        try:
            chain = self.defaults_chain_for_folder(folder).get("style") or {}
        except Exception:
            chain = {}
        return chain

    def resolved_style_for_folder(self, folder: str) -> dict:
        """The style budget a NEW asset filed into this folder would get.

        Returns {} when no level sets one - the caller falls back to its
        own default, never to another asset's budget.
        """
        v = self.style_chain_for_folder(folder).get("value")
        return dict(v) if isinstance(v, dict) and v else {}

    def resolved_export_formats(self, project_id: str) -> dict:
        """The export mapping one ASSET actually exports with, per track.

        Layered like everything else: the innermost scope that sets a
        track's format wins FOR THAT TRACK, so a folder can say "textures
        leave here as .jpg" without restating what models become.
        Tracks nothing sets keep the studio's own defaults.
        """
        rows = self._scope_rows()
        merged = dict(EXPORT_TRACK_DEFAULTS)
        for sc in self.scopes_for_asset(project_id):      # general -> specific
            v = rows.get(sc, {}).get("export_formats")
            if isinstance(v, dict):
                for track, fmt in v.items():
                    if track in EXPORT_TRACK_DEFAULTS and fmt:
                        merged[track] = fmt
        return merged

    def export_formats_for_folder(self, folder: str) -> dict:
        """The same merge for a FOLDER - the mapping a bulk export of a
        folder's contents resolves, before any single asset is named."""
        rows = self._scope_rows()
        merged = dict(EXPORT_TRACK_DEFAULTS)
        for sc in self.scopes_for_folder(folder or ""):
            v = rows.get(sc, {}).get("export_formats")
            if isinstance(v, dict):
                for track, fmt in v.items():
                    if track in EXPORT_TRACK_DEFAULTS and fmt:
                        merged[track] = fmt
        return merged

    def resolved_slot_bindings(self, project_id: str) -> dict:
        """Scoped bindings merged under the asset's own, per colour.

        The asset's own meta is the last word for a colour it names itself;
        colours it says nothing about fall through to the folder, then the
        project, then the studio default.
        """
        merged = {}
        rows = self._scope_rows()
        for sc in self.scopes_for_asset(project_id):
            for hx, name in (rows.get(sc, {}).get("slot_bindings") or {}).items():
                merged[str(hx).upper()] = name
        own = self.get_meta(project_id, "slot_bindings") or {}
        for hx, name in own.items():
            merged[str(hx).upper()] = name
        return merged

    def resolved_blockshape(self, project_id: str) -> bool:
        own = self.get_meta(project_id, "block_shape") or {}
        if "on" in own:
            return bool(own.get("on"))
        rows = self._scope_rows()
        for sc in reversed(self.scopes_for_asset(project_id)):
            v = rows.get(sc, {}).get("blockshape")
            if isinstance(v, dict) and "on" in v:
                return bool(v.get("on"))
        return False

    def resolved_target_size(self, project_id: str) -> str:
        own = (self.get_meta(project_id, "target_size") or "").strip() if \
            isinstance(self.get_meta(project_id, "target_size"), str) else ""
        if own:
            return own
        rows = self._scope_rows()
        for sc in reversed(self.scopes_for_asset(project_id)):
            v = rows.get(sc, {}).get("target_size")
            if isinstance(v, str) and v.strip():
                return v.strip()
        return ""

    def resolved_model_geometry(self, project_id: str) -> dict:
        """{mode: boxes|any, fromLabel: where the answer came from}.

        The box-only policy is the studio default; only an explicit
        "any" at some scope opens it, so the default answer for an
        unknown asset is the strict one. Walks the same chain every
        other scoped setting walks - the asset's own meta is the
        innermost scope, then the folder ladder, then the studio."""
        rows = self._scope_rows()
        for sc in reversed(self.scopes_for_asset(project_id)):
            v = rows.get(sc, {}).get("model_geometry")
            if isinstance(v, str) and v.strip():
                return {"mode": _clean_model_geometry(v),
                        "fromLabel": self.lock_label(sc)}
        return {"mode": "boxes", "fromLabel": "studio default"}

    def model_geometry_for_folder(self, folder: str) -> dict:
        """The same resolution for a FOLDER - the policy a brand-new
        asset filed there will compile under, before it exists."""
        rows = self._scope_rows()
        for sc in reversed(self.scopes_for_folder(folder or "")):
            v = rows.get(sc, {}).get("model_geometry")
            if isinstance(v, str) and v.strip():
                return {"mode": _clean_model_geometry(v),
                        "fromLabel": self.lock_label(sc)}
        return {"mode": "boxes", "fromLabel": "studio default"}

    def resolved_anim_lock(self, project_id: str) -> dict:
        """The animation lock that covers one asset, most specific wins.

        Returns {"clips": [{name, desc}], "notes": str, "from": scope,
        "fromLabel": str} or {"clips": []} when nothing is locked.

        (2026.12.6-2) THE ASSET'S OWN REQUIREMENT WINS. The customize JSON
        can set an animation requirement on individual selected models,
        not just folders; that per-asset lock lives in asset_meta and is
        the innermost scope of all - "these three rigs need idle, walk
        and hit_react, the folder's longer set is not for them".
        """
        own = self.get_meta(project_id, "anim_lock") or {}
        if isinstance(own, dict) and own.get("clips"):
            return {"clips": own["clips"],
                    "notes": own.get("notes") or "",
                    "from": "asset", "fromLabel": "this asset"}
        rows = self._scope_rows()
        chain = self.scopes_for_asset(project_id)      # general -> specific
        for sc in reversed(chain):
            v = rows.get(sc, {}).get("anim_lock")
            if isinstance(v, dict) and v.get("clips"):
                return {"clips": v["clips"],
                        "notes": v.get("notes") or "",
                        "from": sc,
                        "fromLabel": self.lock_label(sc)}
        return {"clips": [], "notes": "", "from": None, "fromLabel": ""}

    def anim_lock_for_folder(self, folder: str) -> dict:
        """The animation lock that covers a FOLDER (for assets not yet made).

        Walks the same chain the per-asset resolution would: the studio-wide
        lock, then each directory from the root down to the folder itself.
        The most specific one wins, so a sub-folder can demand a longer clip
        set than its parent without restating the shared clips.
        """
        rows = self._scope_rows()
        folder = (folder or "").strip().strip("/")
        chain = [""]
        acc = []
        for seg in [s for s in folder.split("/") if s.strip()]:
            acc.append(seg)
            chain.append("dir:" + "/".join(acc))
        for sc in reversed(chain):
            v = rows.get(sc, {}).get("anim_lock")
            if isinstance(v, dict) and v.get("clips"):
                return {"clips": v["clips"],
                        "notes": v.get("notes") or "",
                        "from": sc,
                        "fromLabel": self.lock_label(sc)}
        return {"clips": [], "notes": "", "from": None, "fromLabel": ""}


def _parse_value(raw):
    try:
        return json.loads(raw)
    except Exception:
        return raw


class SceneMixin:
    """Saved scenes: several assets placed on one stage.

    A scene is a list of placements - which asset, which revision (the head
    by default), where it stands, how it is turned and scaled. The geometry
    itself is always compiled from the live source, so a scene never freezes
    an asset: improve the model and every scene that holds it improves too.
    """

    def list_scenes(self) -> list:
        self._ensure_scene_cols()
        try:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM scenes ORDER BY updated_at DESC").fetchall()
            return [{"id": r["id"], "name": r["name"],
                     "items": json.loads(r["items_json"] or "[]"),
                     "timeline": json.loads(self._scene_timeline_of(r)),
                     "at": r["updated_at"]} for r in rows]
        except Exception:
            return []

    def _ensure_scene_cols(self):
        """The timeline columns arrived after the first scenes did; add
        them in place so an old library keeps every scene it saved."""
        if getattr(self, "_scene_cols_ok", False):
            return
        try:
            with self._connect() as conn:
                cols = {r[1] for r in conn.execute("PRAGMA table_info(scenes)")}
                if "timeline_json" not in cols:
                    conn.execute("ALTER TABLE scenes ADD COLUMN timeline_json TEXT DEFAULT '[]'")
        except Exception:
            pass
        self._scene_cols_ok = True

    @staticmethod
    def _scene_timeline_of(row) -> str:
        try:
            return row["timeline_json"] or "[]"
        except (IndexError, KeyError):
            return "[]"

    def save_scene(self, payload: dict) -> dict:
        import uuid as _uuid
        self._ensure_scene_cols()
        sid = (payload.get("id") or "").strip() or "sc_" + _uuid.uuid4().hex[:8]
        name = (payload.get("name") or "").strip() or "untitled scene"
        items = payload.get("items")
        if not isinstance(items, list):
            raise ValueError("A scene needs items: a list of placements.")
        clean = []
        for it in items[:80]:
            if not isinstance(it, dict):
                continue
            pid = str(it.get("asset") or "").strip()
            if not pid or pid not in self._project_index():
                continue
            pos = it.get("pos") if isinstance(it.get("pos"), list) and len(it.get("pos")) == 3 else [0, 0, 0]
            entry = {
                "asset": pid,
                "commit": str(it.get("commit") or ""),
                "pos": [round(float(pos[0]), 2), round(float(pos[1]), 2), round(float(pos[2]), 2)],
                "rotY": round(float(it.get("rotY") or 0), 1),
                "scale": max(0.05, round(float(it.get("scale") or 1), 3)),
            }
            # THE ROLE: the actor name the timeline addresses. Auto-named
            # from the asset when absent, so a timeline can always name it.
            role = str(it.get("role") or "").strip().lower().replace(" ", "_")[:32]
            entry["role"] = role
            clean.append(entry)
        timeline = clean_timeline(payload.get("timeline"),
                                   [e["role"] for e in clean])
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO scenes (id, name, items_json, timeline_json, updated_at) VALUES (?,?,?,?,?)"
                " ON CONFLICT(id) DO UPDATE SET name=excluded.name,"
                " items_json=excluded.items_json,"
                " timeline_json=excluded.timeline_json, updated_at=excluded.updated_at",
                (sid, name, json.dumps(clean), json.dumps(timeline), now_iso()))
        return {"ok": True, "id": sid, "timeline": timeline,
                "scenes": self.list_scenes()}

    def delete_scene(self, payload: dict) -> dict:
        with self._connect() as conn:
            conn.execute("DELETE FROM scenes WHERE id=?", ((payload.get("id") or "").strip(),))
        return {"ok": True, "scenes": self.list_scenes()}
