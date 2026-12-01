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
}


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
        return out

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

    def resolved_anim_lock(self, project_id: str) -> dict:
        """The animation lock that covers one asset, most specific wins.

        Returns {"clips": [{name, desc}], "notes": str, "from": scope,
        "fromLabel": str} or {"clips": []} when nothing is locked.
        """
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
        try:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM scenes ORDER BY updated_at DESC").fetchall()
            return [{"id": r["id"], "name": r["name"],
                     "items": json.loads(r["items_json"] or "[]"),
                     "at": r["updated_at"]} for r in rows]
        except Exception:
            return []

    def save_scene(self, payload: dict) -> dict:
        import uuid as _uuid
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
            clean.append({
                "asset": pid,
                "commit": str(it.get("commit") or ""),
                "pos": [round(float(pos[0]), 2), round(float(pos[1]), 2), round(float(pos[2]), 2)],
                "rotY": round(float(it.get("rotY") or 0), 1),
                "scale": max(0.05, round(float(it.get("scale") or 1), 3)),
            })
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO scenes (id, name, items_json, updated_at) VALUES (?,?,?,?)"
                " ON CONFLICT(id) DO UPDATE SET name=excluded.name,"
                " items_json=excluded.items_json, updated_at=excluded.updated_at",
                (sid, name, json.dumps(clean), now_iso()))
        return {"ok": True, "id": sid, "scenes": self.list_scenes()}

    def delete_scene(self, payload: dict) -> dict:
        with self._connect() as conn:
            conn.execute("DELETE FROM scenes WHERE id=?", ((payload.get("id") or "").strip(),))
        return {"ok": True, "scenes": self.list_scenes()}
