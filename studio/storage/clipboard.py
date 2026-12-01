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
        _apply_op executor knows how to run."""
        data = self._journal_read()
        # A new action forgets the redo branch, the way every undo stack works.
        cursor = max(0, min(int(data.get("cursor") or 0), len(data["entries"])))
        data["entries"] = data["entries"][:cursor]
        data["entries"].append({
            "id": uuid.uuid4().hex[:8],
            "kind": kind, "label": label,
            "undo": undo, "redo": redo, "at": now_iso(),
        })
        data["entries"] = data["entries"][-JOURNAL_MAX:]
        data["cursor"] = len(data["entries"])
        self._journal_write(data)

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

    def undo(self) -> dict:
        data = self._journal_read()
        cursor = int(data.get("cursor") or 0)
        if cursor <= 0:
            return {"ok": False, "error": "Nothing to undo."}
        entry = data["entries"][cursor - 1]
        try:
            note = self._apply_op(entry["undo"], undoing=True)
        except Exception as exc:
            return {"ok": False, "error": f"Undo failed: {exc}"}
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
            note = self._apply_op(entry["redo"], undoing=False)
        except Exception as exc:
            return {"ok": False, "error": f"Redo failed: {exc}"}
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
    def _apply_op(self, op: dict, undoing: bool) -> str:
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
        raise ValueError(f"unknown journal op {what!r}")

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
            shutil.move(str(pdir), str(self._trash_dir / project_id))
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
