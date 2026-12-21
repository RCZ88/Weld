"""StudioStorage: THE ACTION LEDGER (2026.12.17-1)

"ALL OF THE ACTION, whether it's texture mapping to world building to
adding new models, to editing models, to changing a setting, ALL SHOULD
BE CAPTURED PROPERLY and SHOULD BE DOCUMENTED and SHOULD BE ABLE TO BE
REVERSIBLE."

Until this round the studio had three partial memories: the undo
journal (only asset-structure actions - copy/move/delete/rename/intake/
revisions), the automation log (plans and intakes), and per-asset chat
history (prompts). A slot binding, a scope setting, a world op, a scene,
a palette, a texture import, a checkout - none of them were journaled
(so Ctrl+Z did nothing) and none appeared in one documented list.

THE ACTION LEDGER is the one memory now:

  * every mutation lands in `action_log` - kind, label, when, the
    projects it touched, a meta blob (what changed, from what, to what),
    whether it is reversible and whether it is currently undone;
  * `record_action()` is the ONE door: it files the journal entry (with
    undo/redo ops) when the action is reversible and writes the ledger
    row always, so the two can never drift;
  * the existing `journal()` is ledger-aware, so every previously
    journaled action (intakes, takes, moves...) appears in the ledger
    too - one list, complete, from now on;
  * `actions_list()` answers every filter question: kind, date range,
    project, reversible, undone, free text;
  * `undo()`/`redo()` mark the ledger rows, so "what did I undo" is a
    query, not a guess.

Reversibility is honest per action: an action that restores state carries
undo ops; a few genuinely destructive doors (purge backups, drop a whole
workspace) are recorded but marked reversible=0 with the reason.
"""

from __future__ import annotations

import base64
import json
import uuid

from studio.util import now_iso

# Every kind the ledger knows, with a human sentence for each - the
# "documented" half of the contract. New kinds MUST be added here so the
# list can never fall behind the code.
ACTION_KINDS = {
    # the legacy journal kinds (they arrive via journal(), which is
    # ledger-aware since this round)
    "create": "a new asset was created",
    "take": "a new revision was compiled onto an asset",
    "replace": "an asset's head revision was replaced in place",
    "copy": "assets were duplicated",
    "delete": "assets were deleted",
    "move": "assets were moved between folders",
    "move_folder": "a folder was moved",
    "rename": "an asset was renamed",
    "resize": "assets were batch-resized",
    "asset.create": "a new asset was created",
    "asset.edit": "a new revision was compiled onto an asset",
    "asset.replace": "an asset's head revision was replaced in place",
    "asset.copy": "assets were duplicated",
    "asset.delete": "assets were deleted",
    "asset.move": "assets were moved between folders",
    "asset.rename": "an asset was renamed",
    "asset.resize": "assets were batch-resized",
    "asset.track": "an asset's track was changed",
    "asset.checkout": "an older revision was checked out as head",
    "asset.label": "a revision was labelled",
    "asset.promote": "a revision was promoted to head",
    "asset.commit_delete": "revisions were deleted",
    "intake": "documents were pasted and filed",
    "animate": "animation clips were merged onto an asset",
    "customize": "BATCH CUSTOMIZE rewrote documents",
    "blockplan": "the block plan was applied to structures",
    "binding": "a colour was bound to a texture",
    "binding.batch": "a slotmap was applied to assets",
    "binding.scope": "a scope's default bindings changed",
    "scope": "a scoped setting changed",
    "setting": "a studio setting changed",
    "folder": "a folder was created or deleted",
    "folder.move": "a folder was moved",
    "palette": "a palette was saved or activated",
    "texgroup": "a texture group was saved",
    "texture.import": "a PNG was imported into the library",
    "texture.delete": "an imported texture was removed",
    "texture.intent": "a texture's intent changed",
    "blockshape": "block-shape mode was set",
    "world": "world ops were applied to the canvas",
    "scene": "a scene was saved or deleted",
    "workspace": "a workspace was saved or deleted",
    "plan": "an automation plan was applied",
    "vcs": "a project version was committed",
    "cleanup": "the cleanup tool removed data",
    "restore": "data was restored from a backup",
}

# Row-restore safety: only these tables may be written by the generic
# restore_row/delete_row ops. Everything else goes through a dedicated op.
RESTORABLE_TABLES = {
    "scenes", "palettes", "imported_textures", "blocks", "workspaces",
    "texgroups", "scope_settings", "asset_meta", "worlds", "style_locks",
}


class ActionLedgerMixin:
    """The one memory: every mutation, documented, reversible where state
    can be restored."""

    def _ensure_action_log(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """CREATE TABLE IF NOT EXISTS action_log (
                    id TEXT PRIMARY KEY,
                    at TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    label TEXT NOT NULL,
                    detail TEXT NOT NULL DEFAULT '',
                    project_ids TEXT NOT NULL DEFAULT '[]',
                    meta TEXT NOT NULL DEFAULT '{}',
                    reversible INTEGER NOT NULL DEFAULT 0,
                    reversible_note TEXT NOT NULL DEFAULT '',
                    undone INTEGER NOT NULL DEFAULT 0,
                    journal_id TEXT NOT NULL DEFAULT ''
                )""")
            try:
                conn.execute("CREATE INDEX IF NOT EXISTS action_log_at ON action_log(at)")
                conn.execute("CREATE INDEX IF NOT EXISTS action_log_kind ON action_log(kind)")
            except Exception:
                pass
            conn.commit()

    # ------------------------------------------------------------------
    # THE ONE DOOR
    # ------------------------------------------------------------------
    def record_action(self, kind: str, label: str, *, undo=None, redo=None,
                      project_ids=None, meta: dict = None,
                      reversible_note: str = "") -> str:
        """Record one mutation. Always writes ONE ledger row; when `undo`
        (and usually `redo`) ops are given, the row is written BY journal()
        (which files the entry and the row together - no double insert),
        carrying this call's meta. Returns the ledger row id.

        A replay (undo/redo re-applying an action, or a composite writer
        mid-flight) records NOTHING: the original action's row already
        tells that part of the story, and a second row would be fiction.

        `meta` is the documentation blob: {"from": ..., "to": ...,
        "scope": ..., ...} - whatever makes the row answer "what exactly
        changed" without opening the DB by hand.
        """
        self._ensure_action_log()
        # A replay: the action already has its row.
        if getattr(self, "_journal_suppress", False):
            return ""
        # (2026.12.21-1) THE LIBRARY GENERATION. Every mutation doors
        # through here (the ONE-door contract) or through journal(); this
        # bump empties the mesh/bank caches exactly when the library
        # changed. The undo path below bumps again inside journal() -
        # a double bump is harmless, a missed one would serve stale.
        try:
            self.bump_library_generation()
        except Exception:
            pass
        if undo:
            # journal() writes BOTH the entry and the rich ledger row
            # (it reads _record_meta), so one call = one entry = one row.
            self._record_meta = {"project_ids": project_ids, "meta": meta,
                                 "reversible_note": reversible_note}
            try:
                self.journal(kind, label, undo, redo or {"op": "noop"})
                data = self._journal_read()
                jid = data["entries"][-1].get("id") if data.get("entries") else ""
                return ("act_" + jid) if jid else ""
            finally:
                self._record_meta = None
        # A non-reversible action: one honest row, no journal entry.
        aid = "act_" + uuid.uuid4().hex[:10]
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO action_log (id, at, kind, label, detail, project_ids,"
                " meta, reversible, reversible_note, undone, journal_id)"
                " VALUES (?,?,?,?,?,?,?,?,?,0,'')",
                (aid, now_iso(), str(kind or "unknown")[:48],
                 str(label or "")[:200],
                 ACTION_KINDS.get(kind, "")[:200],
                 json.dumps([str(x) for x in (project_ids or [])][:50]),
                 json.dumps(meta or {})[:20000],
                 0, str(reversible_note or "")[:300]))
            conn.commit()
        return aid

    def mark_ledger_undone(self, journal_id: str, undone: bool) -> None:
        """Sync one ledger row with its journal entry's state."""
        if not journal_id:
            return
        try:
            with self._connect() as conn:
                conn.execute("UPDATE action_log SET undone=? WHERE journal_id=?",
                             (1 if undone else 0, journal_id))
                conn.commit()
        except Exception:
            pass

    # ------------------------------------------------------------------
    # THE READ SIDE
    # ------------------------------------------------------------------
    def actions_list(self, payload: dict = None) -> dict:
        """Every action, filtered. Answers 'what happened on Tuesday',
        'every binding change on this asset', 'what have I undone'."""
        self._ensure_action_log()
        p = payload or {}
        kind = str(p.get("kind") or "").strip()
        search = str(p.get("search") or "").strip().lower()
        project = str(p.get("projectId") or "").strip()
        try:
            limit = max(1, min(500, int(p.get("limit") or 120)))
        except (TypeError, ValueError):
            limit = 120
        try:
            offset = max(0, int(p.get("offset") or 0))
        except (TypeError, ValueError):
            limit = limit
            offset = 0
        date_from = str(p.get("date_from") or p.get("from") or "").strip()[:10]
        date_to = str(p.get("date_to") or p.get("to") or "").strip()[:10]
        undone = p.get("undone")
        q = "SELECT * FROM action_log"
        where, args = [], []
        if kind:
            where.append("kind=?")
            args.append(kind)
        if date_from:
            where.append("substr(at,1,10)>=?")
            args.append(date_from)
        if date_to:
            where.append("substr(at,1,10)<=?")
            args.append(date_to)
        if undone is True or str(undone).lower() == "true":
            where.append("undone=1")
        elif undone is False or str(undone).lower() == "false":
            where.append("undone=0")
        if where:
            q += " WHERE " + " AND ".join(where)
        q += " ORDER BY at DESC, rowid DESC LIMIT ? OFFSET ?"
        args += [limit + offset + 200, 0]
        rows = []
        with self._connect() as conn:
            for r in conn.execute(q, args).fetchall():
                row = dict(r)
                try:
                    row["projectIds"] = json.loads(row.pop("project_ids") or "[]")
                except Exception:
                    row["projectIds"] = []
                try:
                    row["meta"] = json.loads(row.pop("meta") or "{}")
                except Exception:
                    row["meta"] = {}
                if project and project not in row["projectIds"]:
                    continue
                if search and search not in (
                        row["label"] + " " + row["kind"] + " "
                        + json.dumps(row["meta"])).lower():
                    continue
                rows.append(row)
        total = len(rows)
        page = rows[offset:offset + limit]
        kinds = {}
        with self._connect() as conn:
            try:
                for r in conn.execute(
                        "SELECT kind, COUNT(*) AS n FROM action_log GROUP BY kind"
                        " ORDER BY n DESC").fetchall():
                    kinds[r["kind"]] = r["n"]
            except Exception:
                pass
        return {"ok": True, "actions": page, "total": total,
                "count": len(page), "kinds": kinds,
                "kindDocs": {k: ACTION_KINDS.get(k, "") for k in kinds}}

    # ------------------------------------------------------------------
    # THE GENERIC UNDO OPS the executor gained this round
    # (restore_row/delete_row/set_head live here; set_project_meta and
    #  set_scope_setting and set_settings are in clipboard.py's executor
    #  alongside the originals)
    # ------------------------------------------------------------------
    @staticmethod
    def _row_json_safe(row: dict) -> dict:
        """A DB row with BLOB columns base64-encoded, so it can ride the
        JSON journal."""
        out = {}
        for k, v in (row or {}).items():
            if isinstance(v, bytes):
                out[k] = {"__b64__": base64.b64encode(v).decode()}
            else:
                out[k] = v
        return out

    @staticmethod
    def _row_restore_value(v):
        if isinstance(v, dict) and "__b64__" in v:
            import sqlite3
            return sqlite3.Binary(base64.b64decode(v["__b64__"]))
        return v

    def capture_row(self, table: str, key_col: str, key_val) -> dict:
        """One row (or {} when absent) as an op-ready snapshot."""
        if table not in RESTORABLE_TABLES:
            raise ValueError(f"table {table!r} is not restorable")
        with self._connect() as conn:
            r = conn.execute(
                f"SELECT * FROM {table} WHERE {key_col}=?", (key_val,)).fetchone()
        return self._row_json_safe(dict(r)) if r else {}

    def restore_row_op(self, table: str, row: dict) -> dict:
        return {"op": "restore_row", "table": table, "row": row}

    def delete_row_op(self, table: str, key_col: str, key_val) -> dict:
        return {"op": "delete_row", "table": table,
                "keyCol": key_col, "keyVal": key_val}

    # ------------------------------------------------------------------
    # UNDO-TO: roll the whole stack back to a chosen action
    # ------------------------------------------------------------------
    def undo_to(self, ledger_id: str) -> dict:
        """Undo every journaled action from the newest down to (and
        including) the named ledger row - the 'take me back to here'
        button on the ledger panel. Non-journaled rows in between stop
        the walk with an honest message instead of skipping silently."""
        self._ensure_action_log()
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM action_log WHERE id=?",
                               (ledger_id,)).fetchone()
        if not row:
            return {"ok": False, "error": f"No action {ledger_id!r} in the ledger."}
        if not row["journal_id"]:
            return {"ok": False,
                    "error": f"'{row['label']}' was not reversible, so the stack"
                             " cannot walk back through it."}
        # walk the journal from the cursor down to this entry
        data = self._journal_read()
        cursor = int(data.get("cursor") or 0)
        entries = data["entries"]
        target = None
        for i, e in enumerate(entries[:cursor]):
            if e.get("id") == row["journal_id"]:
                target = i
                break
        if target is None:
            return {"ok": False,
                    "error": "That action is older than the current undo stack"
                             " (the stack keeps the most recent 80)."}
        steps = cursor - target          # how many undos to apply
        notes = []
        for _ in range(steps):
            res = self.undo()
            if not res.get("ok"):
                return {"ok": False,
                        "error": f"Stopped after {len(notes)} undo(s): "
                                 f"{res.get('error')}",
                        "notes": notes}
            notes.append(res.get("label") or "")
        return {"ok": True, "undone": steps, "labels": notes,
                "undoState": self.undo_state()}
