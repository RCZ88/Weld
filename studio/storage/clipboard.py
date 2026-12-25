"""StudioStorage: clipboard + undo/redo journal

Ctrl+Z for the library. The journal is a JSON file in the WORKSPACE, never a
table in studio.db: the operator's database is not restructured by a
keyboard shortcut, and the undo history can be deleted (or backed up) as a
file without touching a single row of real data.

What is journaled (and therefore undoable):
  delete asset      - the rows are captured and the artifacts move to
                      workspace/trash/<id>/, so undo reinserts the asset
                      exactly as it stood, revisions and all
  rename asset      - name and folder go back
  move asset(s)     - folders go back
  rename/move folder- every asset under it goes back
  copy / paste      - the copies are removed again (they were new)

Redo re-applies the same operation. The journal keeps 50 entries; the trash
keeps 40 assets; nothing is ever deleted to make room except the journal and
the trash themselves.
"""

import json
import shutil
import uuid
from pathlib import Path

from studio.util import now_iso

JOURNAL_MAX = 50
TRASH_MAX = 40


class ClipboardMixin:
    """Undo/redo + clipboard operations for assets and folders."""

    # ------------------------------------------------------------------
    # the journal
    # ------------------------------------------------------------------
    @property
    def _journal_path(self) -> Path:
        return self.root / "undo.json"

    @property
    def _trash_dir(self) -> Path:
        return self.root / "trash"

    def _journal_read(self) -> dict:
        try:
            data = json.loads(self._journal_path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("entries"), list):
                return data
        except Exception:
            pass
        return {"entries": [], "cursor": 0}

    def _journal_write(self, data: dict) -> None:
        try:
            self._journal_path.write_text(
                json.dumps(data, indent=1), encoding="utf-8")
        except Exception:
            pass

    def journal(self, kind: str, label: str, undo: dict, redo: dict) -> None:
        """Record one operation. undo/redo are plain-JSON op descriptions the
        _apply_op executor knows how to run - a single op dict or a LIST of
        them (one Ctrl+Z for a whole multi-write action).

        Suppressed while a composite writer (an intake round, a redo) is mid-
        flight, so only the ONE entry the operator thinks in lands - never
        one per document.

        (2026.12.17-1) LEDGER-AWARE: every journaled action also lands in
        the ACTION LEDGER, so the one list stays complete for callers that
        went through journal() before record_action() existed. Callers that
        pass `meta`/`project_ids` should prefer record_action() - it files
        the journal AND writes the richer ledger row in one step.
        """
        if getattr(self, "_journal_suppress", False):
            return
        # (2026.12.21-1) every journaled mutation bumps the library
        # generation, so the mesh/bank caches keyed on it empty exactly
        # when something real changed. This is the journal door: the
        # clipboard/compile/intake/projects writers that call journal()
        # directly are all mutations that can change what a cached mesh
        # payload would have said.
        try:
            self.bump_library_generation()
        except Exception:
            pass
        data = self._journal_read()
        # A new action forgets the redo branch, the way every undo stack works.
        cursor = max(0, min(int(data.get("cursor") or 0), len(data["entries"])))
        data["entries"] = data["entries"][:cursor]
        entry = {
            "id": uuid.uuid4().hex[:8],
            "kind": kind, "label": label,
            "undo": undo, "redo": redo, "at": now_iso(),
        }
        data["entries"].append(entry)
        data["entries"] = data["entries"][-JOURNAL_MAX:]
        data["cursor"] = len(data["entries"])
        self._journal_write(data)
        # The ledger row (best-effort: a ledger failure must never cost
        # the operator their undo). When record_action() staged its meta
        # (the ONE-door path), the row carries it - one entry, one row,
        # never two. Bare journal() callers get the plain row.
        try:
            self._ensure_action_log()
            rm = getattr(self, "_record_meta", None) or {}
            with self._connect() as conn:
                conn.execute(
                    "INSERT OR REPLACE INTO action_log (id, at, kind, label, detail,"
                    " project_ids, meta, reversible, reversible_note, undone, journal_id)"
                    " VALUES (?,?,?,?,?,?,?,?,?,0,?)",
                    ("act_" + entry["id"], entry["at"], str(kind)[:48],
                     str(label)[:200],
                     __import__("studio.storage.actions", fromlist=["ACTION_KINDS"])
                     .ACTION_KINDS.get(kind, "")[:200],
                     json.dumps([str(x) for x in (rm.get("project_ids") or [])][:50]),
                     json.dumps(rm.get("meta") or {})[:20000],
                     1, str(rm.get("reversible_note") or "")[:300],
                     entry["id"]))
                # a re-journaled entry (undo rewrote it) keeps ONE row
                conn.execute(
                    "DELETE FROM action_log WHERE journal_id=? AND id<>?",
                    (entry["id"], "act_" + entry["id"]))
                conn.commit()
        except Exception:
            pass

    def _capture_head_row(self, project_id: str) -> dict:
        """The head revision's content row, JSON-safe - what a REPLACE or a
        TAKE is about to overwrite, so undo can put the exact bytes back."""
        with self._connect() as conn:
            proj = conn.execute("SELECT head_commit_id FROM projects WHERE id=?",
                                (project_id,)).fetchone()
            if not proj:
                return {}
            c = conn.execute("SELECT * FROM commits WHERE project_id=? AND id=?",
                             (project_id, proj["head_commit_id"])).fetchone()
        if not c:
            return {}
        return {k: c[k] for k in c.keys()}

    def undo_state(self) -> dict:
        data = self._journal_read()
        cursor = int(data.get("cursor") or 0)
        entries = data["entries"]
        return {
            "canUndo": cursor > 0,
            "canRedo": cursor < len(entries),
            "undoLabel": entries[cursor - 1]["label"] if cursor > 0 else "",
            "redoLabel": entries[cursor]["label"] if cursor < len(entries) else "",
            "depth": cursor,
        }

    def journal_entries(self, limit: int = 40) -> dict:
        """The journal itself, newest first - what the header's HISTORY
        popover lists: everything the studio did that can be undone."""
        data = self._journal_read()
        cursor = int(data.get("cursor") or 0)
        entries = data["entries"]
        out = []
        for i, e in enumerate(entries):
            out.append({
                "id": e.get("id"), "kind": e.get("kind"),
                "label": e.get("label"), "at": e.get("at"),
                # applied = live in the workspace (undo walks back through
                # these); undone = already rolled back (redo re-applies).
                "state": "applied" if i < cursor else "undone",
                "isNext": i == cursor - 1,
            })
        out.reverse()
        return {"ok": True, "entries": out[:max(1, min(int(limit or 40), 200))],
                "canUndo": cursor > 0, "canRedo": cursor < len(entries),
                "undoLabel": entries[cursor - 1]["label"] if cursor > 0 else "",
                "redoLabel": entries[cursor]["label"] if cursor < len(entries) else "",
                "depth": cursor,
                "file": self._journal_path.name}

    def undo(self) -> dict:
        data = self._journal_read()
        cursor = int(data.get("cursor") or 0)
        if cursor <= 0:
            return {"ok": False, "error": "Nothing to undo."}
        entry = data["entries"][cursor - 1]
        try:
            # Applying an op must never journal: a redo that re-runs an
            # intake would otherwise file a second entry for the same paste.
            self._journal_suppress = True
            self._journal_active_entry = entry
            note = self._apply_op(entry["undo"], undoing=True)
            # (2026.12.17-1) the ledger row follows its journal entry
            self.mark_ledger_undone(entry.get("id"), True)
            # (2026.12.21-1) undo re-applies real state under suppress,
            # so journal() did not bump - the caches must still empty.
            self.bump_library_generation()
        except Exception as exc:
            return {"ok": False, "error": f"Undo failed: {exc}"}
        finally:
            self._journal_suppress = False
            self._journal_active_entry = None
        # Re-read before moving the cursor: a replay-style redo (reintake,
        # reapply_resize) may have REWRITTEN its entry's undo mid-flight to
        # reference the fresh ids it just minted - writing the stale copy
        # read before the apply would silently drop that repair.
        data = self._journal_read()
        data["cursor"] = cursor - 1
        self._journal_write(data)
        boot = self.get_bootstrap_state()
        return {"ok": True, "label": entry["label"], "note": note,
                "undoState": self.undo_state(),
                "projects": boot.get("projects"), "folders": boot.get("folders"),
                "batches": boot.get("batches"), "workspaces": boot.get("workspaces")}

    def redo(self) -> dict:
        data = self._journal_read()
        cursor = int(data.get("cursor") or 0)
        entries = data["entries"]
        if cursor >= len(entries):
            return {"ok": False, "error": "Nothing to redo."}
        entry = entries[cursor]
        try:
            self._journal_suppress = True
            self._journal_active_entry = entry
            note = self._apply_op(entry["redo"], undoing=False)
            # (2026.12.17-1) the ledger row follows its journal entry
            self.mark_ledger_undone(entry.get("id"), False)
            # (2026.12.21-1) same as undo: the replay suppressed journal()
            self.bump_library_generation()
        except Exception as exc:
            return {"ok": False, "error": f"Redo failed: {exc}"}
        finally:
            self._journal_suppress = False
            self._journal_active_entry = None
        data = self._journal_read()
        data["cursor"] = cursor + 1
        self._journal_write(data)
        boot = self.get_bootstrap_state()
        return {"ok": True, "label": entry["label"], "note": note,
                "undoState": self.undo_state(),
                "projects": boot.get("projects"), "folders": boot.get("folders"),
                "batches": boot.get("batches"), "workspaces": boot.get("workspaces")}

    # ------------------------------------------------------------------
    # the op executor - one place that knows how to run every op, in both
    # directions, so undo and redo can never drift apart
    # ------------------------------------------------------------------
    def _apply_op(self, op, undoing: bool) -> str:
        # A composite op: a LIST of ops run in order - one journal entry,
        # several writes, undone and redone as the one action they were.
        if isinstance(op, list):
            notes = []
            for one in op:
                n = self._apply_op(one, undoing=undoing)
                if n:
                    notes.append(n)
            return "; ".join(notes) if notes else ""
        what = str((op or {}).get("op") or "")
        if what == "restore_project":
            return self._restore_project(op.get("data") or {}, op.get("wasActive") or False)
        if what == "restore_projects":
            n = 0
            for d in op.get("list") or []:
                try:
                    self._restore_project(d, True)
                    n += 1
                except Exception:
                    pass
            return f"{n} asset(s) restored"
        if what == "delete_project":
            return self._hard_delete_project(str(op.get("id") or ""), journal=False)
        if what == "delete_projects":
            n = 0
            for pid in op.get("ids") or []:
                self._hard_delete_project(str(pid), journal=False)
                n += 1
            return f"{n} cop{'y' if n == 1 else 'ies'} removed"
        if what == "rename_project":
            self.rename_project(str(op.get("id") or ""),
                                str(op.get("name") or ""),
                                op.get("folder"), journal=False)
            return "name and folder back"
        if what == "move_assets":
            back = 0
            for pid, folder in (op.get("map") or {}).items():
                with self._connect() as conn:
                    conn.execute("UPDATE projects SET folder=?, updated_at=? WHERE id=?",
                                 (str(folder), now_iso(), pid))
                back += 1
            return f"{back} asset(s) back in place"
        if what == "move_folder":
            self.move_folder(str(op.get("to") or ""), str(op.get("from") or ""),
                             journal=False)
            return "folder back where it was"
        if what == "duplicate_project":
            out = self.duplicate_project(str(op.get("id") or ""),
                                         folder=op.get("folder"), journal=False)
            return "copy made again"
        if what == "copy_assets":
            out = self.copy_assets({"ids": op.get("ids") or [],
                                    "folder": op.get("folder") or ""}, journal=False)
            return f"{len(out.get('pastedIds') or [])} cop{'y' if len(out.get('pastedIds') or []) == 1 else 'ies'} made again"
        if what == "noop":
            return ""
        # ---- (2026.12.17-1) THE GENERIC STATE OPS: settings, scoped
        # defaults, per-asset meta and whole table rows. These make the
        # studio's "changing a setting" doors reversible the same way the
        # asset-structure doors already were.
        if what == "set_project_meta":
            # {projectId, key, value?} - restores the key's previous value,
            # or deletes it when it did not exist (value omitted).
            pid = str(op.get("projectId") or "")
            key = str(op.get("key") or "")
            val = op.get("value")
            if val is None:
                with self._connect() as conn:
                    conn.execute("DELETE FROM asset_meta WHERE project_id=? AND key=?",
                                 (pid, key))
                    conn.commit()
                return f"{key} cleared"
            self.set_meta(pid, key, val)
            return f"{key} back"
        if what == "set_scope_setting":
            # {scope, key, value?} - restores a scoped setting's previous
            # value, or clears it when it did not exist.
            scope = str(op.get("scope") or "")
            key = str(op.get("key") or "")
            val = op.get("value")
            if val is None:
                self.clear_scope_setting(scope, key)
                return f"{key} cleared on {scope or 'studio'}"
            self.set_scope_setting(scope, key, val)
            return f"{key} back on {scope or 'studio'}"
        if what == "set_settings":
            # {values: {k: v}} - restores a batch of studio settings.
            if isinstance(op.get("values"), dict) and op["values"]:
                self.update_settings(op["values"])
            return "settings back"
        if what == "set_track":
            # {projectId, track} - undo of a track change.
            from studio.dsl import TRACK_ICONS as _ICONS
            with self._connect() as conn:
                conn.execute(
                    "UPDATE projects SET track=?, icon=?, updated_at=? WHERE id=?",
                    (str(op.get("track") or "auto"),
                     _ICONS.get(str(op.get("track") or "auto"), "view_in_ar"),
                     now_iso(), str(op.get("projectId") or "")))
                conn.commit()
            return "track back"
        if what == "set_head":
            # {projectId, commitId} - undo of checkout/promote.
            with self._connect() as conn:
                conn.execute("UPDATE projects SET head_commit_id=?, updated_at=? WHERE id=?",
                             (str(op.get("commitId") or ""), now_iso(),
                              str(op.get("projectId") or "")))
                conn.commit()
            return "head back"
        if what == "restore_row":
            # {table, row} - puts a table row back exactly as it was (BLOB
            # columns arrive base64-wrapped). Restoring an absent row
            # inserts it; tables are limited to RESTORABLE_TABLES.
            table = str(op.get("table") or "")
            from studio.storage.actions import RESTORABLE_TABLES
            if table not in RESTORABLE_TABLES:
                return f"{table} is not restorable"
            row = op.get("row") or {}
            if not row:
                return ""
            cols = list(row.keys())
            vals = [self._row_restore_value(row[c]) for c in cols]
            ph = ",".join("?" * len(cols))
            with self._connect() as conn:
                conn.execute(
                    f"INSERT OR REPLACE INTO {table} ({','.join(cols)}) VALUES ({ph})",
                    vals)
                conn.commit()
            return f"{table} row restored"
        if what == "restore_commits":
            # {rows: [commit rows]} - puts deleted revision rows back.
            with self._connect() as conn:
                for row in op.get("rows") or []:
                    cols = list(row.keys())
                    if "id" not in cols:
                        continue
                    conn.execute(
                        f"INSERT OR REPLACE INTO commits ({','.join(cols)})"
                        f" VALUES ({','.join('?' * len(cols))})",
                        [self._row_restore_value(row[c]) for c in cols])
                conn.commit()
            return f"{len(op.get('rows') or [])} revision(s) restored"
        if what == "delete_folder_rows":
            # {paths: [...]} - remove exactly the folder rows named.
            with self._connect() as conn:
                for pth in op.get("paths") or []:
                    conn.execute("DELETE FROM folders WHERE path=?", (pth,))
                conn.commit()
            return f"{len(op.get('paths') or [])} folder row(s) removed"
        if what == "restore_folder_rows":
            # {rows: [{path, created_at}]} - put folder rows back.
            with self._connect() as conn:
                for row in op.get("rows") or []:
                    conn.execute(
                        "INSERT OR IGNORE INTO folders (path, created_at) VALUES (?,?)",
                        (row.get("path"), row.get("created_at") or now_iso()))
                conn.commit()
            return f"{len(op.get('rows') or [])} folder row(s) restored"
        if what == "restore_rows":
            # {table, rows: [{...partial with key col}]} - partial updates
            # that set only the named columns (palette active flags etc).
            table = str(op.get("table") or "")
            from studio.storage.actions import RESTORABLE_TABLES
            if table not in RESTORABLE_TABLES:
                return f"{table} is not restorable"
            with self._connect() as conn:
                for row in (op.get("rows") or []):
                    if "id" not in row:
                        continue
                    sets = ", ".join(f"{k}=?" for k in row if k != "id")
                    if not sets:
                        continue
                    conn.execute(
                        f"UPDATE {table} SET {sets} WHERE id=?",
                        [self._row_restore_value(row[k]) for k in row if k != "id"]
                        + [row["id"]])
                conn.commit()
            return f"{table} rows restored"
        if what == "delete_row":
            # {table, keyCol, keyVal} - removes a row (undo of a row-restore
            # for creations; also the undo of save-when-absent).
            table = str(op.get("table") or "")
            from studio.storage.actions import RESTORABLE_TABLES
            if table not in RESTORABLE_TABLES:
                return f"{table} is not restorable"
            with self._connect() as conn:
                conn.execute(f"DELETE FROM {table} WHERE {op.get('keyCol') or 'id'}=?",
                             (op.get("keyVal"),))
                conn.commit()
            return f"{table} row removed"
        # ---- the mutation hooks (2026.12.5-2): takes, replaces, creates,
        # resizes and whole pasted rounds are undoable too. "the history
        # system should be like for most of the actions."
        if what == "drop_commits":
            # Undo of a new take (or of the versions a paste filed): remove
            # the commit rows that were added, walk the head pointer back to
            # each commit's parent, park the artifacts in the trash.
            n = 0
            for d in op.get("list") or []:
                try:
                    self._drop_commit(str(d.get("projectId") or ""),
                                      str(d.get("commitId") or ""))
                    n += 1
                except Exception:
                    pass
            return f"{n} revision(s) rolled back"
        if what == "restore_heads":
            # Undo of a replace: the overwritten head revision's exact row
            # goes back, artifact files included.
            n = 0
            for d in op.get("list") or []:
                try:
                    self._restore_head_row(str(d.get("projectId") or ""),
                                           d.get("row") or {})
                    n += 1
                except Exception:
                    pass
            return f"{n} replaced revision(s) restored"
        if what == "recreate_project":
            # Redo of a create: the asset is inserted again from the stored
            # payload (a NEW id if the slug is taken, like any create).
            self._insert_project(op.get("payload") or {})
            return "asset created again"
        if what == "restore_commit":
            # Redo of a dropped take: the EXACT revision row goes back (same
            # id, same bytes), the head pointer walks forward onto it. The
            # inverse of _drop_commit, so undo/redo can never drift.
            return self._restore_commit_row(str(op.get("projectId") or ""),
                                            op.get("row") or {})
        if what == "reintake":
            # Redo of a pasted round: the same payload runs through the same
            # door. The replay mints NEW asset ids, so the entry's undo is
            # rewritten to reference what THIS replay actually wrote - the
            # next Ctrl+Z walks back the real rows, not stale ones.
            payload = dict(op.get("payload") or {})
            payload["redoReplay"] = True
            boot = self.intake_documents(payload)
            self._rewrite_active_undo(self.intake_undo_ops(boot.get("intake") or []))
            return "the paste filed again"
        if what == "reapply_take":
            # Legacy redo of a new take, kept for journals written by older
            # builds. Compiles again (a fresh id); the entry's undo follows.
            boot = self.compile_and_save(
                {**(op.get("payload") or {}),
                 # replaying a paste that already ran - not authoring
                 "geometryGate": False})
            return "revision re-applied"
        if what == "replace_head_again":
            self.replace_head_commit(
                {**(op.get("payload") or {}),
                 # replaying a replace that already ran - not authoring
                 "geometryGate": False})
            return "head replaced again"
        if what == "reapply_resize":
            boot = self.resize_documents(op.get("body") or {})
            # Same self-heal as reintake: the replay minted new revisions,
            # so the entry's undo drops what the replay actually created.
            made = [{"projectId": r.get("id"), "commitId": r.get("commitId")}
                    for r in (boot.get("resize") or [])
                    if r.get("ok") and r.get("commitId")]
            if made:
                self._rewrite_active_undo({"op": "drop_commits", "list": made})
            return "resize applied again"
        raise ValueError(f"unknown journal op {what!r}")

    # ------------------------------------------------------------------
    # take/replace rollback helpers (2026.12.5-2)
    # ------------------------------------------------------------------
    def intake_undo_ops(self, results) -> list:
        """The composite undo for ONE pasted round, built from its results:
        remove the assets it created, drop the commits it added, restore the
        heads it replaced. Shared by intake_documents (which journals it)
        and by the reintake redo (which rewrites the entry's undo with the
        replay's fresh ids)."""
        ops = []
        created = [r["projectId"] for r in (results or [])
                   if r.get("route") == "asset" and r.get("projectId")]
        if created:
            ops.append({"op": "delete_projects", "ids": created})
        dropped = [{"projectId": r["projectId"], "commitId": r.get("commitId", "")}
                   for r in (results or [])
                   if r.get("route") == "version" and r.get("projectId")
                   and r.get("commitId")]
        if dropped:
            ops.append({"op": "drop_commits", "list": dropped})
        restored = [{"projectId": r["projectId"], "row": r.get("prevHead") or {}}
                    for r in (results or [])
                    if r.get("route") == "replace" and r.get("projectId")
                    and r.get("prevHead")]
        if restored:
            ops.append({"op": "restore_heads", "list": restored})
        return ops

    def _rewrite_active_undo(self, undo_op) -> None:
        """After a replay-style redo, point the entry's undo at the rows the
        replay actually wrote, so undo-after-redo cannot miss."""
        if not undo_op:
            return
        entry = getattr(self, "_journal_active_entry", None)
        if not entry:
            return
        data = self._journal_read()
        for e in data["entries"]:
            if e.get("id") == entry.get("id"):
                e["undo"] = undo_op
                break
        self._journal_write(data)

    def _restore_commit_row(self, project_id: str, row: dict) -> str:
        """Put one dropped revision back, byte for byte, and walk the head
        onto it - the exact inverse of _drop_commit."""
        if not project_id or not row or not row.get("id"):
            return ""
        with self._connect() as conn:
            conn.execute(
                """INSERT OR REPLACE INTO commits (id, project_id, seq, tag, branch,
                   parent_id, merge_parent_id, time, status, note, bounds, struct,
                   anim, errors, params_json, report, dsl, thumbnail, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (row["id"], project_id, row.get("seq") or 1,
                 row.get("tag") or "", row.get("branch") or "main",
                 row.get("parent_id"), row.get("merge_parent_id"),
                 row.get("time") or "", row.get("status") or "",
                 row.get("note") or "", row.get("bounds") or "",
                 row.get("struct") or "", row.get("anim") or "",
                 row.get("errors") or 0, row.get("params_json") or "{}",
                 row.get("report") or "", row.get("dsl") or "",
                 row.get("thumbnail") or "", row.get("created_at") or ""))
            conn.execute(
                "UPDATE projects SET head_commit_id=?, updated_at=? WHERE id=?",
                (row["id"], now_iso(), project_id))
            conn.execute(
                "UPDATE branches SET head_commit_id=? WHERE project_id=? AND name=?",
                (row["id"], project_id, row.get("branch") or "main"))
        # Artifacts come back from the trash if they were parked there; the
        # rows alone always restore the source (it lives in the database).
        cdir = self.projects_dir / project_id / "commits" / row["id"]
        if not cdir.exists():
            trashed = self._trash_dir / f"{project_id}_commit_{row['id']}"
            if trashed.exists():
                shutil.move(str(trashed), str(cdir))
        else:
            self._write_commit_artifacts(project_id, {
                "id": row["id"], "tag": row.get("tag") or "",
                "branch": row.get("branch") or "main",
                "time": row.get("time") or "", "status": row.get("status") or "",
                "note": row.get("note") or "", "bounds": row.get("bounds") or "",
                "struct": row.get("struct") or "", "anim": row.get("anim") or "",
                "errors": row.get("errors") or 0, "params": {},
                "report": row.get("report") or "", "dsl": row.get("dsl") or "",
                "thumbnail": row.get("thumbnail") or "",
            })
        self._write_project_manifest(project_id)
        return "revision restored"

    def _drop_commit(self, project_id: str, commit_id: str) -> None:
        """Remove ONE revision, walk the head back to its parent."""
        if not project_id or not commit_id:
            return
        with self._connect() as conn:
            c = conn.execute("SELECT * FROM commits WHERE project_id=? AND id=?",
                             (project_id, commit_id)).fetchone()
            if not c:
                return                      # already gone - nothing to drop
            nxt = conn.execute(
                "SELECT id, parent_id FROM commits WHERE project_id=? AND seq<? ORDER BY seq DESC LIMIT 1",
                (project_id, c["seq"])).fetchone()
            conn.execute("DELETE FROM commits WHERE project_id=? AND id=?",
                         (project_id, commit_id))
            head = nxt["id"] if nxt else None
            conn.execute(
                "UPDATE projects SET head_commit_id=?, updated_at=? WHERE id=?",
                (head, now_iso(), project_id))
            conn.execute(
                "UPDATE branches SET head_commit_id=? WHERE project_id=? AND head_commit_id=?",
                (head, project_id, commit_id))
        # The artifacts move aside (the trash keeps them) so a
        # rebuild-from-disk never resurrects a rolled-back revision.
        cdir = self.projects_dir / project_id / "commits" / commit_id
        if cdir.exists():
            self._trash_dir.mkdir(parents=True, exist_ok=True)
            dst = self._trash_dir / f"{project_id}_commit_{commit_id}"
            if dst.exists():
                shutil.rmtree(dst, ignore_errors=True)
            shutil.move(str(cdir), str(dst))
        self._write_project_manifest(project_id)

    def _restore_head_row(self, project_id: str, row: dict) -> None:
        """Put one overwritten head revision's row back, byte for byte."""
        if not project_id or not row or not row.get("id"):
            return
        with self._connect() as conn:
            conn.execute(
                """UPDATE commits SET time=?, status=?, note=?, bounds=?, struct=?,
                       anim=?, errors=?, report=?, dsl=?, created_at=?
                   WHERE id=? AND project_id=?""",
                (row.get("time") or "", row.get("status") or "",
                 row.get("note") or "", row.get("bounds") or "",
                 row.get("struct") or "", row.get("anim") or "",
                 row.get("errors") or 0, row.get("report") or "",
                 row.get("dsl") or "", row.get("created_at") or "",
                 row["id"], project_id))
            conn.execute("UPDATE projects SET updated_at=? WHERE id=?",
                         (now_iso(), project_id))
        self._write_commit_artifacts(project_id, {
            "id": row["id"], "tag": row.get("tag") or "",
            "branch": row.get("branch") or "main",
            "time": row.get("time") or "", "status": row.get("status") or "",
            "note": row.get("note") or "", "bounds": row.get("bounds") or "",
            "struct": row.get("struct") or "", "anim": row.get("anim") or "",
            "errors": row.get("errors") or 0, "params": {},
            "report": row.get("report") or "", "dsl": row.get("dsl") or "",
            "thumbnail": row.get("thumbnail") or "",
        })
        self._write_project_manifest(project_id)

    # ------------------------------------------------------------------
    # delete -> trash, and restore
    # ------------------------------------------------------------------
    def _capture_project(self, project_id: str) -> dict:
        """Every row of one asset, JSON-safe, ready to be reinserted."""
        with self._connect() as conn:
            proj = conn.execute("SELECT * FROM projects WHERE id=?",
                                (project_id,)).fetchone()
            if not proj:
                raise ValueError("Project not found")
            branches = conn.execute(
                "SELECT * FROM branches WHERE project_id=?", (project_id,)).fetchall()
            commits = conn.execute(
                "SELECT * FROM commits WHERE project_id=? ORDER BY seq",
                (project_id,)).fetchall()
            chats = conn.execute(
                "SELECT * FROM chat_history WHERE project_id=? ORDER BY id",
                (project_id,)).fetchall()
            metas = conn.execute(
                "SELECT * FROM asset_meta WHERE project_id=?",
                (project_id,)).fetchall()
        def rows(rs):
            return [{k: r[k] for k in r.keys()} for r in rs]
        return {"project": rows([proj])[0], "branches": rows(branches),
                "commits": rows(commits), "chats": rows(chats), "meta": rows(metas)}

    def _hard_delete_project(self, project_id: str, journal: bool = True) -> str:
        """Delete for real (used by delete itself and by undo-of-a-paste).

        journal=False on the paths the journal itself drives, so undoing a
        paste does not write a new journal entry that would undo the undo.
        """
        with self._connect() as conn:
            cnt = conn.execute("SELECT COUNT(*) AS cnt FROM projects").fetchone()["cnt"]
            if cnt <= 1:
                raise ValueError("Cannot delete the last remaining project")
            conn.execute("DELETE FROM projects WHERE id=?", (project_id,))
            next_p = conn.execute(
                "SELECT id FROM projects ORDER BY updated_at DESC LIMIT 1").fetchone()
        pdir = self.projects_dir / project_id
        if pdir.exists():
            self._trash_dir.mkdir(parents=True, exist_ok=True)
            # (2026.12.23-7) A DELETE OF THE SAME ID TWICE MUST NOT 400
            # AND MUST NOT ORPHAN. Creating an asset with the same name
            # again reuses the same slug id; deleting it a second time
            # met a trash/<id> that already existed, shutil.move 400'd
            # AFTER the DB row was already gone - and the left-behind
            # folder was silently re-imported on the next boot, a ghost
            # the operator could not delete again. The trash target
            # suffixes itself until it is free; every tombstone stays.
            target = self._trash_dir / project_id
            n = 1
            while target.exists():
                target = self._trash_dir / f"{project_id}_{n}"
                n += 1
            shutil.move(str(pdir), str(target))
            self._prune_trash()
        if next_p:
            try:
                self.update_settings({"activeProjectId": next_p["id"]})
            except Exception:
                pass
        return "deleted"

    def delete_project_journaled(self, project_id: str) -> dict:
        """The delete the UI calls: capture, delete, journal - undoable."""
        data = self._capture_project(project_id)
        active = ""
        try:
            active = (self.get_bootstrap_state().get("projects") or {}) \
                .get(project_id, {}).get("id", "")
        except Exception:
            pass
        name = data["project"]["name"]
        self._hard_delete_project(project_id, journal=False)
        self.journal("delete", f"delete {name}",
                     {"op": "restore_project", "data": data, "wasActive": True},
                     {"op": "delete_project", "id": project_id})
        boot = self.get_bootstrap_state()
        return boot

    def delete_projects_journaled(self, ids: list) -> dict:
        """Delete several assets as ONE undoable step.

        A selection delete is one action in the operator's hand, so it is one
        Ctrl+Z: every asset's rows are captured, every asset is removed, and
        one journal entry restores them all together.
        """
        ids = [str(x).strip() for x in ids if str(x).strip()]
        if not ids:
            raise ValueError("Nothing selected.")
        captured, names = [], []
        for pid in ids:
            try:
                data = self._capture_project(pid)
            except ValueError:
                continue                      # already gone; not an error
            captured.append(data)
            names.append(data["project"]["name"])
        if not captured:
            raise ValueError("Nothing selected.")
        for d in captured:
            self._hard_delete_project(d["project"]["id"], journal=False)
        self.journal("delete", "delete " + ", ".join(names),
                     {"op": "restore_projects", "list": captured},
                     {"op": "delete_projects",
                      "ids": [d["project"]["id"] for d in captured]})
        return self.get_bootstrap_state()

    def _restore_project(self, data: dict, was_active: bool) -> str:
        proj = data.get("project") or {}
        if not proj:
            raise ValueError("the journal entry carries no asset rows")
        pid = proj["id"]
        with self._connect() as conn:
            conn.execute("DELETE FROM projects WHERE id=?", (pid,))
            conn.execute(
                """INSERT INTO projects (id, name, track, icon, active_branch,
                                         head_commit_id, created_at, updated_at, folder)
                   VALUES (?,?,?,?,?,?,?,?,?)""",
                (pid, proj["name"], proj["track"], proj["icon"],
                 proj["active_branch"], proj["head_commit_id"],
                 proj["created_at"], proj["updated_at"], proj.get("folder") or ""))
            for b in data.get("branches") or []:
                conn.execute(
                    "INSERT OR REPLACE INTO branches (project_id, name, color,"
                    " head_commit_id, created_at) VALUES (?,?,?,?,?)",
                    (pid, b["name"], b["color"], b["head_commit_id"], b["created_at"]))
            for c in data.get("commits") or []:
                conn.execute(
                    """INSERT OR REPLACE INTO commits (id, project_id, seq, tag, branch,
                       parent_id, merge_parent_id, time, status, note, bounds, struct,
                       anim, errors, params_json, report, dsl, thumbnail, created_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (c["id"], pid, c["seq"], c["tag"], c["branch"], c["parent_id"],
                     c["merge_parent_id"], c["time"], c["status"], c["note"],
                     c["bounds"], c["struct"], c["anim"], c["errors"],
                     c["params_json"], c["report"], c["dsl"], c["thumbnail"],
                     c["created_at"]))
            for h in data.get("chats") or []:
                conn.execute(
                    """INSERT INTO chat_history (project_id, branch, commit_id, mode,
                       user_prompt, engineered_prompt, raw_ai_response, extracted_dsl,
                       created_at) VALUES (?,?,?,?,?,?,?,?,?)""",
                    (pid, h["branch"], h["commit_id"], h["mode"], h["user_prompt"],
                     h["engineered_prompt"], h["raw_ai_response"], h["extracted_dsl"],
                     h["created_at"]))
            for m in data.get("meta") or []:
                conn.execute(
                    "INSERT OR REPLACE INTO asset_meta (project_id, key, value_json,"
                    " updated_at) VALUES (?,?,?,?)",
                    (pid, m["key"], m["value_json"], m["updated_at"]))
        # Artifacts come back from the trash; if the trash copy is gone the
        # rows alone still restore the asset (source lives in the DB).
        trashed = self._trash_dir / pid
        if trashed.exists():
            shutil.move(str(trashed), str(self.projects_dir / pid))
        if was_active:
            try:
                self.update_settings({"activeProjectId": pid})
            except Exception:
                pass
        return f"'{proj['name']}' restored with {len(data.get('commits') or [])} revision(s)"

    def _prune_trash(self) -> None:
        try:
            items = sorted(self._trash_dir.iterdir(), key=lambda p: p.stat().st_mtime,
                           reverse=True)
            for old in items[TRASH_MAX:]:
                shutil.rmtree(old, ignore_errors=True)
        except Exception:
            pass

    # ------------------------------------------------------------------
    # copy / paste
    # ------------------------------------------------------------------
    def move_assets(self, ids: list, folder: str) -> dict:
        """Move several assets into one folder - the paste of a cut.

        One journal entry carries every old folder, so one Ctrl+Z puts the
        whole cut back where it came from.
        """
        ids = [str(x).strip() for x in (ids or []) if str(x).strip()]
        folder = (folder or "").strip()
        if not ids:
            raise ValueError("Nothing to move - select asset(s) first.")
        from studio.dsl import normalize_folder
        dst = normalize_folder(folder)
        was = {}
        ts = now_iso()
        with self._connect() as conn:
            for pid in ids:
                row = conn.execute("SELECT folder FROM projects WHERE id=?",
                                   (pid,)).fetchone()
                if not row:
                    continue
                was[pid] = row["folder"] or ""
                conn.execute("UPDATE projects SET folder=?, updated_at=? WHERE id=?",
                             (dst, ts, pid))
        if dst:
            try:
                self._remember_folder(dst)
            except Exception:
                pass
        if was:
            self.journal("move", f"move {len(was)} asset(s) to {dst or '(root)'}",
                         {"op": "move_assets", "map": was},
                         {"op": "move_assets", "ids": list(was), "folder": dst})
        boot = self.get_bootstrap_state(full_ids=list(was))
        boot["movedCount"] = len(was)
        boot["movedIds"] = list(was)
        return boot

    def copy_assets(self, payload: dict, journal: bool = True) -> dict:
        """Duplicate asset(s) into a folder - the paste of a copy.

        Undo removes the copies; redo makes them again. The originals are
        never touched. journal=False is for the journal itself.
        """
        ids = [str(x).strip() for x in (payload.get("ids") or []) if str(x).strip()]
        folder = (payload.get("folder") or "").strip()
        if not ids:
            raise ValueError("Nothing to copy - select asset(s) or a folder first.")
        made, names = [], []
        for pid in ids:
            boot = self.duplicate_project(pid, folder=folder or None, journal=False)
            new_id = str(boot.get("newId") or "")
            if new_id:
                made.append(new_id)
                names.append(((boot.get("projects") or {}).get(new_id) or {}).get("name") or new_id)
        if not made:
            raise ValueError("The copy did not produce a new asset.")
        if journal:
            self.journal("copy", "copy " + ", ".join(names),
                         {"op": "delete_projects", "ids": made},
                         {"op": "copy_assets", "ids": ids, "folder": folder})
        boot = self.get_bootstrap_state(full_ids=made)
        boot["pastedIds"] = made
        return boot

    # ------------------------------------------------------------------
    # folders: rename / move, with undo
    # ------------------------------------------------------------------
    def move_folder(self, frm: str, to: str, journal: bool = True) -> dict:
        """Move or rename a folder: every asset under it moves with it.

        `to` may be a sub-path - assets keep their relative position. The
        old folder rows are forgotten and the new ones remembered, so an
        empty folder still exists after its assets arrive.
        """
        from studio.dsl import normalize_folder
        frm = normalize_folder(frm)
        to = normalize_folder(to)
        if not frm:
            raise ValueError("A folder needs a path to move from.")
        if not to:
            raise ValueError("A folder needs a path to move to.")
        if to == frm or to.startswith(frm + "/"):
            raise ValueError("A folder cannot move inside itself.")
        moved = {}
        with self._connect() as conn:
            rows = conn.execute("SELECT id, folder FROM projects").fetchall()
            for r in rows:
                f = r["folder"] or ""
                if f == frm or f.startswith(frm + "/"):
                    nf = (to + f[len(frm):]) if f != frm else to
                    conn.execute("UPDATE projects SET folder=?, updated_at=? WHERE id=?",
                                 (nf, now_iso(), r["id"]))
                    moved[r["id"]] = f
            # Folder rows: forget the old path and its children, remember the
            # new ones.
            for path in [p["path"] for p in conn.execute(
                    "SELECT path FROM folders").fetchall()]:
                if path == frm or path.startswith(frm + "/"):
                    conn.execute("DELETE FROM folders WHERE path=?", (path,))
                    conn.execute(
                        "INSERT OR IGNORE INTO folders (path, created_at) VALUES (?,?)",
                        (to + path[len(frm):] if path != frm else to, now_iso()))
        for p in (to, to.split("/")[0]):
            try:
                self._remember_folder(p)
            except Exception:
                pass
        if journal and moved:
            self.journal("move_folder", f"folder {frm} -> {to}",
                         {"op": "move_folder", "from": frm, "to": to},
                         {"op": "move_folder", "from": to, "to": frm})
        boot = self.get_bootstrap_state()
        boot["movedCount"] = len(moved)
        return boot
