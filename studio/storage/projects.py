"""StudioStorage: assets, folders, branches, workspaces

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
from studio.dsl import TRACK_ICONS, TRACK_KINDS, detect_kind_from_source, document_name, guess_kind_from_text, normalize_folder
from studio.seeds import STARTER_SOURCES
from studio.util import now_hhmm, now_iso, safe_slug


class ProjectMixin:
    """Assets, folders, branches, workspaces."""




    def list_folders(self) -> list:
        with self._connect() as conn:
            try:
                rows = conn.execute("SELECT path FROM folders ORDER BY path").fetchall()
            except Exception:
                return []
        return [r["path"] for r in rows]



    def create_folder(self, payload: dict) -> dict:
        """Make a folder that exists before anything is in it.

        Folders used to be nothing but the path string each asset carried, so
        an empty one could not exist and there was no way to make a sub-folder
        before you had something to put in it. They are rows now; the tree
        still merges them with the paths assets imply.
        """
        path = normalize_folder(payload.get("path"))
        if not path:
            raise ValueError("A folder needs a name.")
        depth = len(path.split("/"))
        if depth > self.MAX_FOLDER_DEPTH:
            raise ValueError(
                f"{depth} levels deep - the limit is {self.MAX_FOLDER_DEPTH}. "
                "Past that a tree is harder to read than a flat list.")
        made = []
        with self._connect() as conn:
            # Every parent on the way down exists too, so a path typed in one
            # go does not leave gaps in the tree.
            segs = path.split("/")
            for i in range(len(segs)):
                p = "/".join(segs[:i + 1])
                cur = conn.execute("SELECT 1 FROM folders WHERE path=?", (p,)).fetchone()
                if not cur:
                    made.append(p)
                conn.execute(
                    "INSERT OR IGNORE INTO folders (path, created_at) VALUES (?, ?)",
                    (p, now_iso()))
        # (2026.12.17-1) captured + reversible: the exact folder rows this
        # call CREATED ride the undo (pre-existing ones are left alone).
        if made:
            import datetime as _dt
            self.record_action(
                "folder", f"folder '{path}' created" +
                (f" (+{len(made) - 1} parent(s))" if len(made) > 1 else ""),
                undo={"op": "delete_folder_rows", "paths": made},
                redo={"op": "restore_folder_rows",
                      "rows": [{"path": pth, "created_at": now_iso()} for pth in made]},
                meta={"path": path, "created": made})
        return self.get_bootstrap_state()



    def delete_folder(self, payload: dict) -> dict:
        """Forget a folder row. Assets filed under it are not touched - they
        keep their path, so the folder simply goes back to being derived."""
        path = normalize_folder(payload.get("path"))
        # (2026.12.17-1) captured + reversible: the deleted rows ride the
        # undo op (folders are not in RESTORABLE_TABLES on purpose - they
        # have their own op so parents/children restore together).
        import datetime as _dt
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM folders WHERE path=? OR path LIKE ?",
                (path, path + "/%")).fetchall()
            gone = [dict(r) for r in rows]
            conn.execute("DELETE FROM folders WHERE path=? OR path LIKE ?",
                         (path, path + "/%"))
        self.record_action(
            "folder", f"folder '{path}' deleted" +
            (f" (+{len(gone) - 1} subfolder(s))" if len(gone) > 1 else ""),
            undo={"op": "restore_folder_rows", "rows": gone} if gone else None,
            redo={"op": "delete_folder_rows", "paths": [g["path"] for g in gone]},
            meta={"path": path, "deleted": [g["path"] for g in gone]})
        return self.get_bootstrap_state()



    def list_blocks(self) -> list:
        with self._connect() as conn:
            try:
                rows = conn.execute(
                    "SELECT * FROM blocks ORDER BY created_at DESC"
                ).fetchall()
            except Exception:
                return []
        return [
            {
                "id": r["id"],
                "name": r["name"],
                "kind": r["kind"],
                "source": r["source"],
                "note": r["note"],
                "origin": r["origin"],
                "createdAt": r["created_at"],
            }
            for r in rows
        ]



    def save_block(self, payload: dict) -> dict:
        source = (payload.get("source") or "").strip()
        if not source:
            raise ValueError("A block needs source to reuse. Nothing was selected.")
        name = (payload.get("name") or "").strip() or f"block_{uuid.uuid4().hex[:4]}"
        kind = (payload.get("kind") or "").lower()
        if kind not in TRACK_KINDS:
            kind = detect_kind_from_source(source) or ""
        bid = "b" + uuid.uuid4().hex[:8]
        with self._connect() as conn:
            conn.execute(
                """INSERT INTO blocks (id, name, kind, source, note, origin, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (bid, name, kind, source, (payload.get("note") or "").strip(),
                 (payload.get("origin") or "").strip(), now_iso()),
            )
        self.record_action(                                   # (2026.12.17-1)
            "blockshape", f"block '{name}' saved to the library",
            undo=self.delete_row_op("blocks", "id", bid),
            redo={"op": "restore_row", "table": "blocks",
                  "row": {"id": bid, "name": name, "kind": kind, "source": source,
                          "note": (payload.get("note") or "").strip(),
                          "origin": (payload.get("origin") or "").strip(),
                          "created_at": now_iso()}},
            meta={"block": name, "id": bid})
        return self.get_bootstrap_state()



    def delete_block(self, payload: dict) -> dict:
        bid = (payload.get("id") or "").strip()
        prev_row = self.capture_row("blocks", "id", bid)     # (2026.12.17-1)
        with self._connect() as conn:
            conn.execute("DELETE FROM blocks WHERE id=?", (bid,))
        self.record_action(
            "blockshape", f"block '{(prev_row.get('name') or bid)}' removed",
            undo=self.restore_row_op("blocks", prev_row) if prev_row else None,
            redo=self.delete_row_op("blocks", "id", bid),
            meta={"block": bid})
        return self.get_bootstrap_state()



    # ------------------------------------------------------------------
    # REVISIONS AS FIRST-CLASS THINGS: promote, delete, export by version
    # ------------------------------------------------------------------
    def promote_commits(self, payload: dict) -> dict:
        """Lift revisions out of an asset and make each one its own asset.

        Making a new version is two clicks and making a new asset is a modal,
        so operators do the sane thing and explore separate designs as versions
        of whatever happened to be open. That is good practice, not a mistake -
        it just needs an exit. Each promoted revision keeps its document exactly
        and becomes v1 of a new asset; the original is left untouched, because a
        promotion is a copy, not a move.
        """
        pid = (payload.get("projectId") or "").strip()
        cids = [str(x) for x in (payload.get("commitIds") or []) if str(x).strip()]
        folder = payload.get("folder")
        track = (payload.get("track") or "").lower()
        if not cids:
            raise ValueError("No revisions selected.")

        with self._connect() as conn:
            proj = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
            if not proj:
                raise ValueError("Project not found")
            rows = conn.execute(
                f"SELECT * FROM commits WHERE project_id=? AND id IN ({','.join('?' * len(cids))}) ORDER BY seq",
                [pid] + cids).fetchall()
        if not rows:
            raise ValueError("Those revisions are not in this asset.")

        if folder is None:
            folder = (proj["folder"] if "folder" in proj.keys() else "") or ""
        if track not in TRACK_KINDS and track != "auto":
            track = proj["track"]

        # A promotion must not steal the operator's place: _insert_project
        # makes each new asset active, so the asset they were working in is
        # restored once the batch is done.
        was_active = (self.get_settings() or {}).get("activeProjectId") or pid
        results = []
        for r in rows:
            try:
                # A promoted revision usually carries the parent's own name in
                # its document, and `guard_drone_7f2a` tells nobody anything -
                # so a name that would collide becomes `guard_drone_v4`, which
                # says exactly where it came from.
                declared = document_name(r["dsl"] or "")
                name = declared if declared and declared != proj["name"] else f"{proj['name']}_{r['tag']}"
                new_pid = self._insert_project({
                    "name": name,
                    "track": track,
                    "brief": f"Promoted from {proj['name']} {r['tag']}",
                    "folder": folder,
                    "source": r["dsl"] or "",
                    "note": f"Promoted from {proj['name']} {r['tag']} - {(r['note'] or '')[:48]}",
                })
                results.append({"from": r["tag"], "to": new_pid, "ok": True, "error": ""})
            except Exception as exc:
                results.append({"from": r["tag"], "to": "", "ok": False, "error": str(exc)})

        # (2026.12.17-1) captured: promoted assets are reversible through
        # their own create journal entries; the ledger row documents the
        # promotion as the one action it was.
        self.record_action(
            "asset.promote",
            f"promoted {len([r for r in results if r.get('to')])} revision(s) to assets",
            project_ids=[r["to"] for r in results if r.get("to")],
            meta={"promoted": results},
            reversible_note="each promoted asset's create is its own undo step")
        self.update_settings({"activeProjectId": was_active})
        boot = self.get_bootstrap_state(
            full_ids=[r["to"] for r in results if r.get("to")])
        boot["promoted"] = results
        return boot



    def delete_commits(self, payload: dict) -> dict:
        """Remove revisions, keeping the history connected.

        A revision is not a leaf: deleting one in the middle would orphan
        everything after it, so its children are re-parented onto its parent
        and any branch or project head pointing at it falls back to the newest
        revision left on that branch. An asset always keeps at least one.
        """
        pid = (payload.get("projectId") or "").strip()
        cids = [str(x) for x in (payload.get("commitIds") or []) if str(x).strip()]
        if not cids:
            raise ValueError("No revisions selected.")
        # (2026.12.17-1) capture the rows BEFORE the delete so the whole
        # deletion is one reversible action.
        _prev_rows = []
        try:
            with self._connect() as conn:
                for cid in cids:
                    r = conn.execute(
                        "SELECT * FROM commits WHERE project_id=? AND id=?",
                        (pid, cid)).fetchone()
                    if r:
                        _prev_rows.append({k: r[k] for k in r.keys()})
        except Exception:
            _prev_rows = []
        results = []
        with self._connect() as conn:
            proj = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
            if not proj:
                raise ValueError("Project not found")
            total = conn.execute(
                "SELECT COUNT(*) AS n FROM commits WHERE project_id=?", (pid,)).fetchone()["n"]
            if len(cids) >= total:
                raise ValueError(
                    f"That would delete every revision of {proj['name']} ({total}). "
                    "An asset has to keep one."
                )
            for cid in cids:
                row = conn.execute(
                    "SELECT * FROM commits WHERE project_id=? AND id=?", (pid, cid)).fetchone()
                if not row:
                    results.append({"tag": cid, "ok": False, "error": "not in this asset"})
                    continue
                conn.execute(
                    "UPDATE commits SET parent_id=? WHERE project_id=? AND parent_id=?",
                    (row["parent_id"], pid, cid))
                conn.execute(
                    "UPDATE commits SET merge_parent_id=? WHERE project_id=? AND merge_parent_id=?",
                    (row["parent_id"], pid, cid))
                conn.execute("DELETE FROM commits WHERE project_id=? AND id=?", (pid, cid))
                conn.execute("DELETE FROM chat_history WHERE project_id=? AND commit_id=?", (pid, cid))
                fallback = conn.execute(
                    "SELECT id FROM commits WHERE project_id=? AND branch=? ORDER BY seq DESC LIMIT 1",
                    (pid, row["branch"])).fetchone()
                if not fallback:
                    fallback = conn.execute(
                        "SELECT id FROM commits WHERE project_id=? ORDER BY seq DESC LIMIT 1",
                        (pid,)).fetchone()
                    conn.execute("DELETE FROM branches WHERE project_id=? AND name=?", (pid, row["branch"]))
                else:
                    conn.execute(
                        "UPDATE branches SET head_commit_id=? WHERE project_id=? AND name=? AND head_commit_id=?",
                        (fallback["id"], pid, row["branch"], cid))
                if proj["head_commit_id"] == cid and fallback:
                    nb = conn.execute("SELECT branch FROM commits WHERE id=?", (fallback["id"],)).fetchone()
                    conn.execute(
                        "UPDATE projects SET head_commit_id=?, active_branch=?, updated_at=? WHERE id=?",
                        (fallback["id"], nb["branch"] if nb else "main", now_iso(), pid))
                results.append({"tag": row["tag"], "ok": True, "error": ""})
                try:
                    shutil.rmtree(self.projects_dir / pid / "commits" / cid, ignore_errors=True)
                except Exception:
                    pass
        try:
            self._write_project_manifest(pid)
        except Exception:
            pass
        # (2026.12.17-1) captured + reversible: the deleted revision rows
        # ride the undo op; the head fallback is part of the same action.
        self.record_action(
            "asset.commit_delete",
            f"deleted {len(_prev_rows)} revision(s) of {pid}",
            undo={"op": "restore_commits", "rows": _prev_rows},
            redo={"op": "drop_commits",
                  "list": [{"projectId": pid, "commitId": c} for c in cids]},
            project_ids=[pid],
            meta={"deleted": cids, "tags": [r.get("tag") for r in _prev_rows]})
        boot = self.get_bootstrap_state(full_ids=[pid])
        boot["deleted"] = results
        return boot



    def _insert_project(self, payload: dict) -> str:
        # The name is optional. designbridge documents carry their own name
        # (model "stalker"), so an unnamed asset gets a placeholder now and
        # adopts the real name from the document on first successful compile.
        raw_name = (payload.get("name") or "").strip()
        # (2026.12.17-5) The default track is AUTO, not model. A caller
        # that filed a document without naming its track used to get
        # "model" stamped on it - so a structure-shaped tree (or a
        # texture, a flora) sat on the model track, mislabelled in every
        # filter and read. AUTO is the honest default: the track is read
        # off the document's own first line, exactly as the intake, the
        # vcs restore and the AUTO card already do. The starter document
        # still needs a concrete grammar, so seed_kind falls back to the
        # brief-text guess as before.
        track = (payload.get("track") or "auto").lower()
        if track not in TRACK_KINDS and track != "auto":
            track = "auto"
        # An AUTO asset still needs a concrete grammar for its starter
        # document; the brief decides which, and the asset stays AUTO.
        seed_kind = track if track in TRACK_KINDS else (
            guess_kind_from_text(payload.get("brief") or raw_name) or "model")
        auto_named = not raw_name
        if auto_named:
            raw_name = f"untitled_{seed_kind}_{uuid.uuid4().hex[:4]}"
        pid = safe_slug(raw_name)
        folder = normalize_folder(payload.get("folder"))
        self._remember_folder(folder)
        brief = (payload.get("brief") or f"Create a clean {seed_kind} asset named {pid}").strip()
        icon = TRACK_ICONS.get(track, "view_in_ar")
        cid = "c" + uuid.uuid4().hex[:6]
        ts = now_iso()

        with self._connect() as conn:
            # The id has to be free in branches too, not just in projects. A
            # branch row left behind by a half-deleted asset made every later
            # attempt at that name fail with a raw UNIQUE constraint message
            # from SQLite, which tells the operator nothing and cannot be
            # cleared from the UI.
            exists = conn.execute(
                "SELECT 1 FROM projects WHERE id=? "
                "UNION ALL SELECT 1 FROM branches WHERE project_id=? LIMIT 1",
                (pid, pid)).fetchone()
            if exists:
                pid = f"{pid}_{uuid.uuid4().hex[:4]}"

            conn.execute(
                """INSERT INTO projects (id, name, track, icon, active_branch, head_commit_id, created_at, updated_at, folder)
                   VALUES (?, ?, ?, ?, 'main', ?, ?, ?, ?)""",
                (pid, pid, track, icon, cid, ts, ts, folder),
            )
            conn.execute(
                "INSERT INTO branches (project_id, name, color, head_commit_id, created_at) VALUES (?, 'main', '#d4d4d8', ?, ?)",
                (pid, cid, ts),
            )
            # A new project opens on a real, compiling starter document rather
            # than a stub, so the viewport has something to show and the
            # operator can see valid grammar before the first AI round.
            # A document handed in by the caller - a parsed AI output, say -
            # becomes v1 itself, so an intake does not leave a starter stub
            # sitting in front of the real first revision.
            given = (payload.get("source") or "").strip()
            starter = given + "\n" if given else \
                STARTER_SOURCES.get(seed_kind, STARTER_SOURCES["model"]).replace("__NAME__", pid)
            try:
                # (2026.12.16-7) The workspace's bank vocabulary rides this
                # compile too: a NEW asset from an intake may reference fx=/sfx=
                # cues that live in bank assets filed in the same paste (the
                # dependency-ordered batch puts the banks in first), and the
                # edit route already accepted them - a new asset failing on
                # the same document was the two doors disagreeing.
                try:
                    _lib = self._library_compile_map()
                except Exception:
                    _lib = None
                res = compile_source(starter, library=_lib)
                status, report = res.status, res.report
                errors, bounds, struct, anim = res.errors, res.bounds, res.struct, res.anim
            except Exception as exc:
                status, errors = "FAIL", 1
                bounds, struct, anim = "-", "-", "static"
                report = f"STATUS: FAIL\n\nERRORS\n  [ERROR] input: {exc}\n"

            # (2026.12.16-7) the audiovisual counts ride the first commit
            # too, so a card badges the same on day one.
            try:
                from studio.storage.compile import _av_counts
                _av = _av_counts(res)
            except Exception:
                _av = {}
            # (2026.12.20-7) THE STRUCTURED DIAGNOSTICS ride the FIRST commit
            # too - an intake-created asset has its {line, code, message,
            # fix} rows from birth, and a FAIL with an empty list while
            # error_count>0 is impossible on any door.
            try:
                from studio.storage.compile import _commit_diagnostics
                _diag = _commit_diagnostics(res, status, errors, report)
            except Exception:
                _diag = {"system": [], "syntax": []}
            init_commit = {
                "id": cid, "tag": "v1", "branch": "main", "parentId": None, "mergeParentId": None,
                "time": now_hhmm(), "status": status,
                "note": (payload.get("note") or f"Intake - {brief[:72]}") if given
                        else f"Starter {track} - brief: {brief[:80]}",
                "bounds": bounds, "struct": struct, "anim": anim, "errors": errors,
                "params": {**_av, "diagnostics": _diag},
                "report": report,
                "dsl": starter,
                "thumbnail": "",
            }
            conn.execute(
                """INSERT INTO commits (id, project_id, seq, tag, branch, parent_id, merge_parent_id,
                                        time, status, note, bounds, struct, anim, errors, params_json, report, dsl, thumbnail, created_at)
                   VALUES (?, ?, 1, ?, 'main', NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)""",
                (
                    cid, pid, init_commit["tag"], init_commit["time"], status,
                    init_commit["note"], bounds, struct, anim, errors,
                    # (2026.12.16-7) the audiovisual counts ride the first
                    # commit - the insert used to hardcode '{}' here.
                    json.dumps(init_commit.get("params") or {}),
                    report, starter, ts,
                ),
            )
            conn.execute(
                """INSERT INTO chat_history (project_id, branch, commit_id, mode, user_prompt, engineered_prompt, raw_ai_response, extracted_dsl, created_at)
                   VALUES (?, 'main', ?, 'new_take', ?, ?, '', ?, ?)""",
                (pid, cid, brief, f"[NEW DESIGN BRIEF] {brief}", init_commit["dsl"], ts),
            )
            self._write_commit_artifacts(pid, init_commit)

        self.update_settings({"activeProjectId": pid, "activeMode": "new_take"})
        self._write_project_manifest(pid)
        # ONE create, ONE undo step (2026.12.5-2): Ctrl+Z removes the asset
        # just created (the rows are captured first, so nothing is lost);
        # Ctrl+Y creates it again from the stored payload. Suppressed
        # callers - an intake round, a redo replay - file their own
        # composite entry instead.
        if not getattr(self, "_journal_suppress", False):
            try:
                self.journal(
                    "create", f"create {pid}",
                    {"op": "delete_project", "id": pid},
                    {"op": "recreate_project", "payload": {
                        "name": payload.get("name") or "", "track": track,
                        "folder": folder, "brief": brief,
                        "source": (payload.get("source") or ""),
                        "note": payload.get("note") or "",
                    }})
            except Exception:
                pass
        return pid



    def create_project(self, payload: dict) -> dict:
        pid = self._insert_project(payload)
        return self.get_bootstrap_state(full_ids=[pid])



    def rename_project(self, project_id: str, new_name: str, folder=None,
                       journal: bool = True) -> dict:
        ts = now_iso()
        remember = ""
        was_name, was_texture, was_folder = "", False, ""
        try:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT name, folder, head_commit_id FROM projects WHERE id=?", (project_id,)).fetchone()
                if row:
                    was_name = row["name"]
                    was_folder = row["folder"] or ""
                    hc = conn.execute("SELECT dsl FROM commits WHERE id=?",
                                      (row["head_commit_id"],)).fetchone()
                    was_texture = bool(hc) and detect_kind_from_source(hc["dsl"] or "") == "texture"
        except Exception:
            pass
        with self._connect() as conn:
            if not conn.execute("SELECT 1 FROM projects WHERE id=?", (project_id,)).fetchone():
                raise ValueError("Project not found")
            if new_name:
                conn.execute("UPDATE projects SET name=?, updated_at=? WHERE id=?",
                             (safe_slug(new_name), ts, project_id))
            if folder is not None:
                conn.execute("UPDATE projects SET folder=?, updated_at=? WHERE id=?",
                             (normalize_folder(folder), ts, project_id))
                remember = normalize_folder(folder)
        if folder is not None and remember:
            self._remember_folder(remember)
        self._write_project_manifest(project_id)
        # A rename is one keystroke to do and one Ctrl+Z to undo: the entry
        # carries the old name AND the old folder, so a combined
        # rename-and-move goes back in one step too.
        if journal and was_name:
            new_is = safe_slug(new_name) if new_name else was_name
            if new_is != was_name or (folder is not None and folder != was_folder):
                self.journal("rename", f"rename {was_name} -> {new_is}",
                             {"op": "rename_project", "id": project_id,
                              "name": was_name, "folder": was_folder},
                             {"op": "rename_project", "id": project_id,
                              "name": new_is, "folder": folder})
        # A renamed texture is followed into every building that binds to it,
        # so a rename cannot leave a dangling reference that still compiles.
        retargeted = []
        if was_texture and new_name and safe_slug(new_name) != was_name:
            retargeted = self.retarget_texture(was_name, safe_slug(new_name))
        boot = self.get_bootstrap_state(full_ids=[project_id])
        if retargeted:
            boot["retargeted"] = retargeted
        return boot



    def duplicate_project(self, project_id: str, folder=None, journal: bool = True) -> dict:
        """Copy an asset with its whole revision history.

        folder= files the copy somewhere specific (the paste target);
        journal=False is for the clipboard ops that manage their own undo.
        """
        ts = now_iso()
        with self._connect() as conn:
            p = conn.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
            if not p:
                raise ValueError("Project not found")
            new_pid = f"{project_id}_copy_{uuid.uuid4().hex[:4]}"
            commits = conn.execute("SELECT * FROM commits WHERE project_id=? ORDER BY seq ASC", (project_id,)).fetchall()
            branches = conn.execute("SELECT * FROM branches WHERE project_id=?", (project_id,)).fetchall()
            chats = conn.execute("SELECT * FROM chat_history WHERE project_id=? ORDER BY id ASC", (project_id,)).fetchall()

            id_map = {c["id"]: "c" + uuid.uuid4().hex[:6] for c in commits}
            new_head = id_map.get(p["head_commit_id"], p["head_commit_id"])
            # A paste says where the copy lands; a plain duplicate stays
            # beside its original.
            new_folder = normalize_folder(folder) if folder is not None else (p["folder"] or "")
            conn.execute(
                """INSERT INTO projects (id, name, track, icon, active_branch, head_commit_id, created_at, updated_at, folder)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (new_pid, f"{p['name']}_copy", p["track"], p["icon"], p["active_branch"], new_head, ts, ts, new_folder),
            )
            for b in branches:
                conn.execute(
                    "INSERT INTO branches (project_id, name, color, head_commit_id, created_at) VALUES (?, ?, ?, ?, ?)",
                    (new_pid, b["name"], b["color"], id_map.get(b["head_commit_id"], new_head), ts),
                )
            for c in commits:
                new_cid = id_map[c["id"]]
                conn.execute(
                    """INSERT INTO commits (id, project_id, seq, tag, branch, parent_id, merge_parent_id,
                                            time, status, note, bounds, struct, anim, errors, params_json, report, dsl, thumbnail, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)""",
                    (
                        new_cid, new_pid, c["seq"], c["tag"], c["branch"],
                        id_map.get(c["parent_id"]), id_map.get(c["merge_parent_id"]),
                        c["time"], c["status"], c["note"], c["bounds"], c["struct"], c["anim"],
                        c["errors"], c["params_json"], c["report"], c["dsl"], ts,
                    ),
                )
                self._write_commit_artifacts(new_pid, {
                    "id": new_cid, "tag": c["tag"], "branch": c["branch"], "params": json.loads(c["params_json"] or "{}"),
                    "report": c["report"], "dsl": c["dsl"],
                })
            for h in chats:
                conn.execute(
                    """INSERT INTO chat_history (project_id, branch, commit_id, mode, user_prompt, engineered_prompt, raw_ai_response, extracted_dsl, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        new_pid, h["branch"], id_map.get(h["commit_id"]), h["mode"],
                        h["user_prompt"], h["engineered_prompt"], h["raw_ai_response"], h["extracted_dsl"], ts,
                    ),
                )
            # (2026.12.23-7) THE COPY KEEPS ITS MOVES. A duplicated rig
            # arrived without its asset_meta - its animation SEQUENCES
            # (anim_combos), its block plan, every key - even though the
            # manifest/repo.zip side of round -7 makes that metadata
            # first-class "part of the model thing". The paste of a copy
            # must be the whole asset, or the operator duplicates a rig
            # and silently loses every sequence they tuned.
            metas = conn.execute(
                "SELECT * FROM asset_meta WHERE project_id=?", (project_id,)).fetchall()
            for m in metas:
                conn.execute(
                    "INSERT INTO asset_meta (project_id, key, value_json, updated_at)"
                    " VALUES (?,?,?,?)",
                    (new_pid, m["key"], m["value_json"], ts))

        self.update_settings({"activeProjectId": new_pid})
        if new_folder:
            try:
                self._remember_folder(new_folder)
            except Exception:
                pass
        self._write_project_manifest(new_pid)
        # Undo removes the copy; redo makes it again. The copy is brand new
        # data, so removing it again on undo destroys nothing the operator
        # made by hand.
        if journal:
            self.journal("copy", f"copy {p['name']}",
                         {"op": "delete_projects", "ids": [new_pid]},
                         {"op": "duplicate_project", "id": project_id,
                          "folder": folder})
        boot = self.get_bootstrap_state(full_ids=[new_pid])
        # The new id, said plainly, so a caller never has to guess which of
        # the projects in the boot is the copy.
        boot["newId"] = new_pid
        return boot



    def delete_project(self, project_id: str) -> dict:
        """Delete an asset - captured first, so Ctrl+Z brings it back.

        The rows are snapshotted into the undo journal (a file, never a DB
        table) and the artifacts move to workspace/trash/ instead of being
        destroyed. The one hard limit stays: the last remaining asset cannot
        be deleted at all.
        """
        with self._connect() as conn:
            cnt = conn.execute("SELECT COUNT(*) AS cnt FROM projects").fetchone()["cnt"]
            if cnt <= 1:
                raise ValueError("Cannot delete the last remaining project")
        return self.delete_project_journaled(project_id)



    def checkout_commit(self, project_id: str, commit_id: str) -> dict:
        ts = now_iso()
        with self._connect() as conn:
            c = conn.execute("SELECT * FROM commits WHERE project_id=? AND id=?", (project_id, commit_id)).fetchone()
            if not c:
                raise ValueError("Commit not found")
            prev = conn.execute("SELECT head_commit_id, active_branch FROM projects"
                                " WHERE id=?", (project_id,)).fetchone()
            prev = dict(prev) if prev else {}
            conn.execute(
                "UPDATE projects SET active_branch=?, head_commit_id=?, updated_at=? WHERE id=?",
                (c["branch"], c["id"], ts, project_id),
            )
        # (2026.12.17-1) captured + reversible: the head pointer goes back.
        self.record_action(
            "asset.checkout",
            f"checked out {c['tag']} of {project_id}",
            undo={"op": "set_head", "projectId": project_id,
                  "commitId": (prev or {}).get("head_commit_id") or ""},
            redo={"op": "set_head", "projectId": project_id, "commitId": commit_id},
            project_ids=[project_id],
            meta={"project": project_id, "to": commit_id,
                  "from": (prev or {}).get("head_commit_id")})
        self.update_settings({"activeProjectId": project_id})
        self._write_project_manifest(project_id)
        return self.get_bootstrap_state(full_ids=[project_id])



    def fork_branch(self, project_id: str, source_commit_id: str, branch_name: str) -> dict:
        clean_branch = re.sub(r"\s+", "-", (branch_name or "").strip().lower())
        if not clean_branch:
            raise ValueError("Branch name required")
        palette = ["#10b981", "#38bdf8", "#f59e0b", "#e879f9", "#fb7185"]
        ts = now_iso()

        with self._connect() as conn:
            if conn.execute("SELECT 1 FROM branches WHERE project_id=? AND name=?", (project_id, clean_branch)).fetchone():
                raise ValueError(f"Branch '{clean_branch}' already exists")
            src = conn.execute("SELECT * FROM commits WHERE project_id=? AND id=?", (project_id, source_commit_id)).fetchone()
            if not src:
                raise ValueError("Source commit not found")
            b_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM branches WHERE project_id=?", (project_id,)).fetchone()["cnt"]
            seq = conn.execute("SELECT COALESCE(MAX(seq),0)+1 AS s FROM commits WHERE project_id=?", (project_id,)).fetchone()["s"]
            color = palette[b_cnt % len(palette)]
            new_id = "c" + uuid.uuid4().hex[:6]
            new_tag = f"{src['tag']}-{clean_branch.split('/')[-1][:4]}1"

            commit_obj = {
                "id": new_id, "tag": new_tag, "branch": clean_branch,
                "parentId": src["id"], "mergeParentId": None,
                "time": now_hhmm(), "status": src["status"],
                "note": f"Branched '{clean_branch}' from {src['tag']}",
                "bounds": src["bounds"], "struct": src["struct"], "anim": src["anim"],
                "errors": src["errors"], "params": json.loads(src["params_json"] or "{}"),
                "report": src["report"], "dsl": src["dsl"], "thumbnail": src["thumbnail"] or "",
            }
            conn.execute(
                """INSERT INTO commits (id, project_id, seq, tag, branch, parent_id, merge_parent_id,
                                        time, status, note, bounds, struct, anim, errors, params_json, report, dsl, thumbnail, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    new_id, project_id, seq, new_tag, clean_branch, src["id"],
                    commit_obj["time"], commit_obj["status"], commit_obj["note"],
                    commit_obj["bounds"], commit_obj["struct"], commit_obj["anim"],
                    commit_obj["errors"], json.dumps(commit_obj["params"]), commit_obj["report"],
                    commit_obj["dsl"], commit_obj["thumbnail"], ts,
                ),
            )
            conn.execute(
                "INSERT INTO branches (project_id, name, color, head_commit_id, created_at) VALUES (?, ?, ?, ?, ?)",
                (project_id, clean_branch, color, new_id, ts),
            )
            conn.execute(
                "UPDATE projects SET active_branch=?, head_commit_id=?, updated_at=? WHERE id=?",
                (clean_branch, new_id, ts, project_id),
            )
            self._write_commit_artifacts(project_id, commit_obj)

        self._write_project_manifest(project_id)
        return self.get_bootstrap_state(full_ids=[project_id])



    def merge_branch(self, project_id: str, source_commit_id: str) -> dict:
        ts = now_iso()
        with self._connect() as conn:
            src = conn.execute("SELECT * FROM commits WHERE project_id=? AND id=?", (project_id, source_commit_id)).fetchone()
            main_br = conn.execute("SELECT * FROM branches WHERE project_id=? AND name='main'", (project_id,)).fetchone()
            if not src or not main_br:
                raise ValueError("Source commit or main branch missing")
            if src["branch"] == "main":
                raise ValueError("Commit is already on main")

            main_count = conn.execute(
                "SELECT COUNT(*) AS cnt FROM commits WHERE project_id=? AND branch='main'", (project_id,)
            ).fetchone()["cnt"]
            seq = conn.execute("SELECT COALESCE(MAX(seq),0)+1 AS s FROM commits WHERE project_id=?", (project_id,)).fetchone()["s"]
            new_id = "m" + uuid.uuid4().hex[:6]
            new_tag = f"v{main_count + 1}"

            merged = {
                "id": new_id, "tag": new_tag, "branch": "main",
                "parentId": main_br["head_commit_id"], "mergeParentId": src["id"],
                "time": now_hhmm(), "status": src["status"],
                "note": f"Merged {src['branch']} ({src['tag']}) into main",
                "bounds": src["bounds"], "struct": src["struct"], "anim": src["anim"],
                "errors": src["errors"], "params": json.loads(src["params_json"] or "{}"),
                "report": src["report"], "dsl": src["dsl"], "thumbnail": src["thumbnail"] or "",
            }
            conn.execute(
                """INSERT INTO commits (id, project_id, seq, tag, branch, parent_id, merge_parent_id,
                                        time, status, note, bounds, struct, anim, errors, params_json, report, dsl, thumbnail, created_at)
                   VALUES (?, ?, ?, ?, 'main', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    new_id, project_id, seq, new_tag, merged["parentId"], merged["mergeParentId"],
                    merged["time"], merged["status"], merged["note"], merged["bounds"],
                    merged["struct"], merged["anim"], merged["errors"],
                    json.dumps(merged["params"]), merged["report"], merged["dsl"], merged["thumbnail"], ts,
                ),
            )
            conn.execute("UPDATE branches SET head_commit_id=? WHERE project_id=? AND name='main'", (new_id, project_id))
            conn.execute("UPDATE projects SET active_branch='main', head_commit_id=?, updated_at=? WHERE id=?", (new_id, ts, project_id))
            self._write_commit_artifacts(project_id, merged)

        self._write_project_manifest(project_id)
        return self.get_bootstrap_state(full_ids=[project_id])



    # ---- projects (workspaces) ------------------------------------------

    def list_workspaces(self) -> list:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM workspaces ORDER BY name").fetchall()
            assets = conn.execute("SELECT id, folder FROM projects").fetchall()
        out = []
        for r in rows:
            root = r["root"] or ""
            n = sum(1 for a in assets
                    if (a["folder"] or "") == root or (a["folder"] or "").startswith(root + "/"))
            out.append({"id": r["id"], "name": r["name"], "root": root,
                        "note": r["note"], "assets": n})
        return out



    def save_workspace(self, payload: dict) -> dict:
        name = (payload.get("name") or "").strip()
        root = normalize_folder(payload.get("root") or "")
        if not name:
            raise ValueError("A project needs a name.")
        if not root:
            raise ValueError("A project is a top-level folder, so it needs a root folder.")
        wid = (payload.get("id") or "").strip() or f"prj_{uuid.uuid4().hex[:8]}"
        with self._connect() as conn:
            replaced = bool(conn.execute("SELECT id FROM workspaces WHERE id=?",
                                          (wid,)).fetchone())
            if replaced:
                conn.execute("UPDATE workspaces SET name=?, root=?, note=? WHERE id=?",
                             (name, root, payload.get("note") or "", wid))
            else:
                conn.execute("INSERT INTO workspaces (id, name, root, note, created_at)"
                             " VALUES (?,?,?,?,?)",
                             (wid, name, root, payload.get("note") or "", now_iso()))
        self._remember_folder(root)      # the root exists even while empty
        # (2026.12.17-1) captured + reversible.
        prev_row = self.capture_row("workspaces", "id", wid)
        self.record_action(
            "workspace", f"workspace '{name}' saved" + (" (updated)" if replaced else ""),
            undo=self.restore_row_op("workspaces", prev_row)
                if prev_row else self.delete_row_op("workspaces", "id", wid),
            redo={"op": "restore_row", "table": "workspaces",
                  "row": {"id": wid, "name": name, "root": root,
                          "note": payload.get("note") or "", "created_at": now_iso()}},
            meta={"workspace": name, "root": root, "replaced": replaced})
        return {"ok": True, "id": wid, "workspaces": self.list_workspaces()}



    def delete_workspace(self, payload: dict) -> dict:
        """Forget the project. The folders and assets under it are untouched."""
        wid = (payload.get("id") or "").strip()
        prev_row = self.capture_row("workspaces", "id", wid)  # (2026.12.17-1)
        with self._connect() as conn:
            conn.execute("DELETE FROM workspaces WHERE id=?", (wid,))
        self.record_action(
            "workspace", f"workspace '{(prev_row.get('name') or wid)}' deleted",
            undo=self.restore_row_op("workspaces", prev_row) if prev_row else None,
            redo=self.delete_row_op("workspaces", "id", wid),
            meta={"workspace": wid})
        return {"ok": True, "workspaces": self.list_workspaces()}



    def workspace_history(self, workspace_id: str, limit: int = 120) -> dict:
        """What has happened to the whole project, not to one asset.

        Every revision so far was only visible from inside the asset that
        owned it, so there was no way to see what the project gained this
        week. This is that feed: one line per revision across every asset
        under the project root, newest first.
        """
        wss = {w["id"]: w for w in self.list_workspaces()}
        ws = wss.get(workspace_id)
        if not ws:
            raise ValueError("Project not found")
        root = ws["root"]
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT c.id, c.project_id, c.tag, c.status, c.errors, c.note,"
                "       c.created_at, c.seq, p.name AS asset, p.folder AS folder,"
                "       p.track AS track"
                "  FROM commits c JOIN projects p ON p.id = c.project_id"
                " ORDER BY c.created_at DESC").fetchall()
        feed, seen_first = [], {}
        for r in rows:
            fol = r["folder"] or ""
            if not (fol == root or fol.startswith(root + "/")):
                continue
            feed.append({
                "commitId": r["id"], "assetId": r["project_id"], "asset": r["asset"],
                "folder": fol, "track": r["track"], "tag": r["tag"],
                "status": r["status"], "errors": r["errors"], "note": r["note"] or "",
                "at": r["created_at"], "seq": r["seq"],
                "kind": "added" if r["seq"] == 1 else "revised",
            })
        for e in feed:
            seen_first.setdefault(e["assetId"], 0)
            seen_first[e["assetId"]] += 1
        return {"ok": True, "project": ws, "events": feed[:limit],
                "total": len(feed), "assets": len(seen_first)}
