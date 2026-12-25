"""StudioStorage: database, settings, bootstrap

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

from studio.compile_bridge import HAS_DESIGNBRIDGE, compile_source
from studio.config import DEFAULT_SETTINGS
from studio.seeds import SEED_PROJECTS
from studio.util import now_iso


class StorageBase:
    """Database, settings, seeding, bootstrap state."""




    def __init__(self, workspace_dir: Path):
        self.root = workspace_dir.resolve()
        self.projects_dir = self.root / "projects"
        self.db_path = self.root / "studio.db"
        self.settings_json_path = self.root / "settings.json"

        self.root.mkdir(parents=True, exist_ok=True)
        self.projects_dir.mkdir(parents=True, exist_ok=True)
        self._init_db()
        self._seed_if_empty()
        # The projects/ tree is the truth; the database is the index. Any
        # manifest on disk the database does not know (a restored backup, a
        # bundle that shipped files, a half-lost db) comes back here, before
        # anything else runs. Never deletes, never overwrites.
        try:
            recovered = self.sync_disk_projects()
            if recovered:
                print(f"Recovered {recovered} asset(s) from disk into the database.")
        except Exception as exc:  # a bad manifest must never stop the boot
            print(f"Disk recovery skipped: {exc}")
        # Compiling every model to count its colours is the expensive part of
        # a slotmap preview, and a preview runs while the operator is pasting.
        # Keyed on the head revision so a new commit invalidates it by itself.
        self._asset_slots_cache = {}

        # (2026.12.21-1) THE LIBRARY GENERATION - the one counter the
        # 2026.12.21-1 caches key on. A revision is immutable, so a cached
        # mesh payload for (project, commit) is right until the LIBRARY
        # around it changes: a new bank the model references, a binding, a
        # scope default, a texture import. Every mutation journals through
        # record_action() - the ONE door, by the action-ledger contract -
        # and record_action bumps this counter, so every cache keyed on it
        # empties exactly when something real changed and never before.
        # Reads never bump it; a stale-bump would only cost a recompile.
        import threading as _threading
        self._library_gen = 0
        self._cache_lock = _threading.Lock()
        self._mesh_json_cache = {}      # (project_id, commit_id, gen) -> payload dict

    def bump_library_generation(self):
        """Declare 'the library changed' - invalidates the mesh/bank caches.

        record_action() calls this on every mutation. Call it from any
        future mutation door that deliberately does not journal (there
        are none today; the purge-backups door does not touch geometry).
        """
        with self._cache_lock:
            self._library_gen += 1
            self._mesh_json_cache.clear()

    def library_generation(self) -> int:
        with self._cache_lock:
            return self._library_gen



    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn



    def _init_db(self):
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS projects (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    track TEXT NOT NULL,
                    icon TEXT NOT NULL,
                    active_branch TEXT NOT NULL,
                    head_commit_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS branches (
                    project_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    color TEXT NOT NULL,
                    head_commit_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (project_id, name),
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS commits (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    tag TEXT NOT NULL,
                    branch TEXT NOT NULL,
                    parent_id TEXT,
                    merge_parent_id TEXT,
                    time TEXT NOT NULL,
                    status TEXT NOT NULL,
                    note TEXT NOT NULL,
                    bounds TEXT NOT NULL,
                    struct TEXT NOT NULL,
                    anim TEXT NOT NULL,
                    errors INTEGER NOT NULL DEFAULT 0,
                    params_json TEXT NOT NULL,
                    report TEXT NOT NULL,
                    dsl TEXT NOT NULL,
                    thumbnail TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS chat_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id TEXT NOT NULL,
                    branch TEXT NOT NULL,
                    commit_id TEXT,
                    mode TEXT NOT NULL,
                    user_prompt TEXT NOT NULL,
                    engineered_prompt TEXT NOT NULL,
                    raw_ai_response TEXT NOT NULL,
                    extracted_dsl TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS ui_settings (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS folders (
                    path TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL
                );
                -- A PROJECT is a top-level folder treated as a repository:
                -- every asset under its root belongs to it. The `projects`
                -- table above is assets (it predates this and is not worth
                -- renaming), so the container is `workspaces` internally and
                -- "project" everywhere a person reads it.
                -- A style lock has a SCOPE: '' is the whole workspace,
                -- prj:<id> one project, dir:<path> one folder and everything
                -- under it. They layer general to specific, so a region can
                -- override the house style without restating it.
                CREATE TABLE IF NOT EXISTS style_locks (
                    scope TEXT PRIMARY KEY,
                    body TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS scenes (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    items_json TEXT NOT NULL DEFAULT '[]',
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS slot_cache (
                    project_id TEXT NOT NULL,
                    commit_id TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    updated_at TEXT,
                    PRIMARY KEY (project_id, commit_id)
                );
                CREATE TABLE IF NOT EXISTS scope_settings (
                    scope TEXT NOT NULL,
                    key TEXT NOT NULL,
                    value TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (scope, key)
                );
                CREATE TABLE IF NOT EXISTS workspaces (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    root TEXT NOT NULL,
                    note TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS asset_meta (
                    project_id TEXT NOT NULL,
                    key TEXT NOT NULL,
                    value_json TEXT NOT NULL DEFAULT '{}',
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (project_id, key)
                );
                CREATE TABLE IF NOT EXISTS imported_textures (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    png BLOB NOT NULL,
                    w INTEGER NOT NULL DEFAULT 0,
                    h INTEGER NOT NULL DEFAULT 0,
                    target TEXT NOT NULL DEFAULT 'any',
                    note TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS palettes (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL DEFAULT '',
                    name TEXT NOT NULL,
                    body TEXT NOT NULL DEFAULT '',
                    inherit INTEGER NOT NULL DEFAULT 1,
                    active INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS blocks (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    source TEXT NOT NULL,
                    note TEXT NOT NULL DEFAULT '',
                    origin TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                """
            )
            # Migrate v1 DBs seamlessly if thumbnail column doesn't exist
            cols = [r["name"] for r in conn.execute("PRAGMA table_info(commits)").fetchall()]
            if "thumbnail" not in cols:
                conn.execute("ALTER TABLE commits ADD COLUMN thumbnail TEXT NOT NULL DEFAULT ''")
            # Folders arrived later; add the column to existing workspaces
            # rather than asking anyone to start over.
            pcols = [r["name"] for r in conn.execute("PRAGMA table_info(projects)").fetchall()]
            if "folder" not in pcols:
                conn.execute("ALTER TABLE projects ADD COLUMN folder TEXT NOT NULL DEFAULT ''")



    def _seed_if_empty(self, force=False, only=None):
        with self._connect() as conn:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM projects").fetchone()
            if row["cnt"] > 0 and not force:
                self._ensure_default_settings(conn)
                return

            ts = now_iso()
            for pid, p in SEED_PROJECTS.items():
                if only is not None and pid not in only:
                    continue
                conn.execute(
                    """INSERT INTO projects (id, name, track, icon, active_branch, head_commit_id, created_at, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                    (p["id"], p["name"], p["track"], p["icon"], p["activeBranch"], p["headCommitId"], ts, ts),
                )
                for bname, b in p["branches"].items():
                    conn.execute(
                        """INSERT INTO branches (project_id, name, color, head_commit_id, created_at)
                           VALUES (?, ?, ?, ?, ?)""",
                        (pid, b["name"], b["color"], b["head"], ts),
                    )
                for idx, cm in enumerate(p["commits"], start=1):
                    # Compile each seed for real on first boot, so its status,
                    # report, bounds and structure are measured rather than
                    # asserted. If a seed ever stops compiling, the operator
                    # sees the real diagnostics instead of a stale "PASS".
                    try:
                        res = compile_source(cm["dsl"])
                        status, report = res.status, res.report
                        errors, bounds, struct, anim = res.errors, res.bounds, res.struct, res.anim
                    except Exception as exc:
                        status, errors = "FAIL", 1
                        bounds, struct, anim = "-", "-", "static"
                        report = f"STATUS: FAIL\n\nERRORS\n  [ERROR] input: {exc}\n"
                    full = dict(cm, status=status, report=report, errors=errors,
                                bounds=bounds, struct=struct, anim=anim)
                    conn.execute(
                        """INSERT INTO commits (id, project_id, seq, tag, branch, parent_id, merge_parent_id,
                                                time, status, note, bounds, struct, anim, errors, params_json, report, dsl, thumbnail, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, '', ?)""",
                        (
                            cm["id"], pid, idx, cm["tag"], cm["branch"], cm.get("parentId"), cm.get("mergeParentId"),
                            cm["time"], status, cm["note"], bounds, struct, anim, errors, report, cm["dsl"], ts,
                        ),
                    )
                    self._write_commit_artifacts(pid, full)

                for msg in p.get("seedChat", []):
                    conn.execute(
                        """INSERT INTO chat_history (project_id, branch, commit_id, mode, user_prompt, engineered_prompt, raw_ai_response, extracted_dsl, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            pid, msg["branch"], msg["commitId"], msg["mode"],
                            msg["userPrompt"], msg.get("engineeredPrompt", ""), msg["rawAiResponse"],
                            self.extract_dsl(msg["rawAiResponse"]), ts,
                        ),
                    )

            self._ensure_default_settings(conn)

        for pid in SEED_PROJECTS:
            self._write_project_manifest(pid)



    # ------------------------------------------------------------------
    # REPAIR / MIGRATION
    # ------------------------------------------------------------------
    def audit(self) -> dict:
        """Recompile every stored revision and report which ones are lying.

        A workspace created by an earlier build keeps whatever that build
        wrote, because seeding is skipped on a non-empty database. Earlier
        builds stamped a hardcoded "PASS: Compiled cleanly" on revisions whose
        source the real compiler rejects outright. This finds them without
        changing anything.
        """
        bad, ok = [], 0
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, project_id, tag, status, dsl FROM commits ORDER BY project_id, seq"
            ).fetchall()
        for r in rows:
            try:
                res = compile_source(r["dsl"])
                truth, errs = res.status, res.errors
            except Exception as exc:
                truth, errs = "FAIL", 1
                res = None
            if truth != r["status"] or (truth == "FAIL" and r["status"] == "PASS"):
                bad.append({"project": r["project_id"], "commit": r["id"], "tag": r["tag"],
                            "stored": r["status"], "actual": truth, "errors": errs})
            else:
                ok += 1
        return {"total": len(rows), "agree": ok, "mismatched": bad}



    def repair(self, verbose=True) -> dict:
        """Rewrite every revision's verdict to what the compiler actually says.

        Only the derived columns change - status, errors, report, bounds,
        struct, anim. The source text, the notes, the branch graph and the
        prompt history are never touched, so no work is lost. A revision that
        genuinely does not compile is marked FAIL with its real diagnostics,
        which is the honest state: it was always broken, it was just labelled
        PASS.
        """
        fixed, failed, intact = 0, 0, 0
        with self._connect() as conn:
            rows = conn.execute("SELECT id, project_id, tag, status, dsl FROM commits").fetchall()
            for r in rows:
                try:
                    res = compile_source(r["dsl"])
                    status, report = res.status, res.report
                    errors, bounds, struct, anim = res.errors, res.bounds, res.struct, res.anim
                except Exception as exc:
                    status, errors = "FAIL", 1
                    bounds, struct, anim = "-", "-", "static"
                    report = ("STATUS: FAIL   1 error(s)\n\nERRORS\n"
                              f"  [ERROR] input: {exc}\n"
                              "          FIX: this revision predates the current grammar. Open the\n"
                              "               SOURCE tab, or use FIX ERR mode to have it rewritten.\n")
                changed = (status != r["status"])
                conn.execute(
                    """UPDATE commits SET status=?, errors=?, report=?, bounds=?, struct=?, anim=?
                       WHERE id=?""",
                    (status, errors, report, bounds, struct, anim, r["id"]),
                )
                if status == "FAIL":
                    failed += 1
                    if verbose and changed:
                        print(f"  {r['project_id']}/{r['tag']}: PASS -> FAIL (was mislabelled)")
                elif changed:
                    fixed += 1
                else:
                    intact += 1
        return {"checked": len(rows), "now_failing": failed, "corrected": fixed, "unchanged": intact}



    def replace_examples(self, verbose=True) -> dict:
        """Swap only the built-in demo assets for current, compiling ones.

        Matches on the seed ids alone, so anything the operator made is left
        completely alone. Their revisions are deleted and rebuilt because they
        are demo content, not work.
        """
        replaced, skipped = [], []
        seed_ids = set(SEED_PROJECTS.keys())
        with self._connect() as conn:
            present = {r["id"] for r in conn.execute("SELECT id FROM projects").fetchall()}
            for pid in seed_ids:
                if pid not in present:
                    continue
                # Only replace if it still looks like untouched demo content:
                # a seed asset nobody has added revisions to beyond the seeds.
                n = conn.execute("SELECT COUNT(*) c FROM commits WHERE project_id=?", (pid,)).fetchone()["c"]
                expected = len(SEED_PROJECTS[pid]["commits"])
                if n > expected:
                    skipped.append(f"{pid} (has {n} revisions, you've worked on it)")
                    continue
                conn.execute("DELETE FROM projects WHERE id=?", (pid,))
                replaced.append(pid)
        if replaced:
            pdir_root = self.projects_dir
            for pid in replaced:
                shutil.rmtree(pdir_root / pid, ignore_errors=True)
            self._seed_if_empty(force=True, only=set(replaced))
        if verbose:
            for p in replaced:
                print(f"  replaced demo asset: {p}")
            for s in skipped:
                print(f"  kept: {s}")
        return {"replaced": replaced, "skipped": skipped}



    def _ensure_default_settings(self, conn: sqlite3.Connection):
        ts = now_iso()
        for k, v in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO ui_settings (key, value_json, updated_at) VALUES (?, ?, ?)",
                (k, json.dumps(v), ts),
            )
        self._flush_settings_json(conn)



    def _flush_settings_json(self, conn: sqlite3.Connection):
        rows = conn.execute("SELECT key, value_json FROM ui_settings").fetchall()
        merged = dict(DEFAULT_SETTINGS)
        for r in rows:
            try:
                merged[r["key"]] = json.loads(r["value_json"])
            except Exception:
                pass
        # Redact API key from plain-text settings.json mirror if desired, keep in SQLite
        disk_copy = dict(merged)
        if disk_copy.get("llmApiKey"):
            disk_copy["llmApiKey"] = "***STORED_IN_SQLITE***"
        self.settings_json_path.write_text(json.dumps(disk_copy, indent=2), encoding="utf-8")



    # ------------------------------------------------------------------
    # SETTINGS & LAYOUT PERSISTENCE
    # ------------------------------------------------------------------
    def get_settings(self) -> dict:
        with self._connect() as conn:
            rows = conn.execute("SELECT key, value_json FROM ui_settings").fetchall()
            out = dict(DEFAULT_SETTINGS)
            for r in rows:
                try:
                    out[r["key"]] = json.loads(r["value_json"])
                except Exception:
                    pass
            return out



    # (2026.12.17-1) Pure view-state keys ride the settings save but are
    # not worth a ledger row each (which tab is open, which asset...). The
    # rest are real settings changes and are captured + reversible.
    VIEW_STATE_KEYS = {
        "activeProjectId", "activeRightTab", "activeMode", "activeClip",
        "dockCollapsed", "libView", "leftPodCollapsed", "rightSlabCollapsed",
        "sortDir", "sortBy", "libraryAnim", "selectMode", "searchText",
        "verSelection", "activeWorkspaceId", "autoFork", "dockTab",
    }

    def update_settings(self, patch: dict) -> dict:
        ts = now_iso()
        # (2026.12.17-1) capture the previous values of the REAL keys.
        prev = {}
        try:
            with self._connect() as conn:
                for k in patch:
                    r = conn.execute(
                        "SELECT value_json FROM ui_settings WHERE key=?",
                        (str(k),)).fetchone()
                    if r:
                        try:
                            prev[str(k)] = json.loads(r["value_json"])
                        except Exception:
                            prev[str(k)] = r["value_json"]
        except Exception:
            prev = {}
        with self._connect() as conn:
            for k, v in patch.items():
                conn.execute(
                    """INSERT INTO ui_settings (key, value_json, updated_at)
                       VALUES (?, ?, ?)
                       ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at""",
                    (str(k), json.dumps(v), ts),
                )
            self._flush_settings_json(conn)
        real = {k: v for k, v in patch.items()
                if str(k) not in self.VIEW_STATE_KEYS}
        if real:
            try:
                self.record_action(
                    "setting",
                    "settings changed: " + ", ".join(sorted(real)[:6]) +
                    (" ..." if len(real) > 6 else ""),
                    undo={"op": "set_settings",
                          "values": {k: prev.get(k) for k in real
                                     if k in prev}},
                    redo={"op": "set_settings", "values": real},
                    meta={"keys": sorted(real), "from": prev, "to": real})
            except Exception:
                pass
        return self.get_settings()



    # ------------------------------------------------------------------
    # BOOTSTRAP / FULL WORKSPACE HYDRATION
    # ------------------------------------------------------------------
    def get_bootstrap_state(self, full_ids=None) -> dict:
        """The whole studio in one payload - SLIM by default.

        The full form carried every commit of every asset (source, report,
        params, thumbnail) plus its last 150 chat lines, so the payload grew
        with the library: a 60-asset workspace shipped a megabyte before the
        first click, and every mutation shipped it again. The slim form
        carries each asset's head commit, its branch map and a commitCount;
        the revision rail, the DAG map and the chat history arrive on demand
        from /api/asset/<id>. `full_ids` names assets whose complete history
        should ride along anyway - the one a mutation just touched, or the
        manifest being written to disk.
        """
        if isinstance(full_ids, str):
            full_ids = [full_ids]
        full = {str(x) for x in (full_ids or []) if str(x)}
        settings = self.get_settings()
        projects = {}
        with self._connect() as conn:
            # (2026.12.23-7) THE SEQUENCES ARE PART OF THE MODEL THING.
            # The operator's words: the sequential animations have to be
            # "SAVED PROPERLY" and be "PART OF THE MODEL THING" - and they
            # were not. The combos ride asset_meta (key anim_combos), but
            # the bootstrap payload never said so: an asset stated its
            # commits and its chat, and the sequences it owned were
            # invisible until a door asked for them by name - so the
            # manifest written from this payload, the repo zip and a
            # database rebuilt from disk all shipped without them, and a
            # lost studio.db took the operator's sequences with it. Now
            # every project states its meta, in two rungs:
            #   metaCounts - BOTH forms, cheap: which keys exist and how
            #     much they hold. A list value counts its items, so
            #     {"anim_combos": 2} means the rig owns two sequences;
            #     any other shape counts 1 (the row exists).
            #   meta - FULL form only: the parsed values themselves, so
            #     the manifest (written from the full form) carries them
            #     to disk. Slim stays slim: counts, never values.
            # One grouped read over a small table serves both rungs.
            meta_counts = {}        # pid -> {key: count}
            meta_values = {}         # pid -> {key: parsed} - full pids only
            for m in conn.execute(
                    "SELECT project_id, key, value_json FROM asset_meta").fetchall():
                mpid, mkey = m["project_id"], m["key"]
                try:
                    mval = json.loads(m["value_json"])
                except Exception:
                    mval = None       # corrupt row: count it, never ship it
                meta_counts.setdefault(mpid, {})[mkey] = (
                    len(mval) if isinstance(mval, list) else 1)
                if mpid in full and mval is not None:
                    meta_values.setdefault(mpid, {})[mkey] = mval
            p_rows = conn.execute("SELECT * FROM projects ORDER BY created_at ASC").fetchall()
            for p in p_rows:
                pid = p["id"]
                b_rows = conn.execute("SELECT * FROM branches WHERE project_id=? ORDER BY created_at ASC", (pid,)).fetchall()
                branches = {
                    b["name"]: {"name": b["name"], "color": b["color"], "head": b["head_commit_id"]}
                    for b in b_rows
                }
                if pid in full:
                    c_rows = conn.execute(
                        "SELECT * FROM commits WHERE project_id=? ORDER BY seq ASC", (pid,)).fetchall()
                else:
                    # Just the head of the active branch - enough for the
                    # tree card, the grid, the viewport and the report panel.
                    c_rows = conn.execute(
                        "SELECT * FROM commits WHERE project_id=? AND id=?",
                        (pid, p["head_commit_id"] or "")).fetchall()
                    if not c_rows:
                        c_rows = conn.execute(
                            "SELECT * FROM commits WHERE project_id=? "
                            "ORDER BY seq DESC LIMIT 1", (pid,)).fetchall()
                commits = []
                for c in c_rows:
                    commits.append({
                        "id": c["id"],
                        "tag": c["tag"],
                        "branch": c["branch"],
                        "parentId": c["parent_id"],
                        "mergeParentId": c["merge_parent_id"],
                        "time": c["time"],
                        # The full stamp: 'time' is HH:MM, the rail wants
                        # to say WHICH day a revision landed.
                        "createdAt": c["created_at"] or "",
                        "status": c["status"],
                        "note": c["note"],
                        "bounds": c["bounds"],
                        "struct": c["struct"],
                        "anim": c["anim"],
                        "errors": c["errors"],
                        "params": json.loads(c["params_json"] or "{}"),
                        "report": c["report"],
                        "dsl": c["dsl"],
                        "thumbnail": c["thumbnail"] or "",
                    })
                if pid in full:
                    chat_history = self._chat_rows(conn, pid)
                    commit_count = len(commits)
                else:
                    chat_history = []
                    try:
                        commit_count = conn.execute(
                            "SELECT COUNT(*) AS n FROM commits WHERE project_id=?",
                            (pid,)).fetchone()["n"]
                    except Exception:
                        commit_count = len(commits)
                projects[pid] = {
                    "id": pid,
                    "name": p["name"],
                    "track": p["track"],
                    "icon": p["icon"],
                    "folder": (p["folder"] if "folder" in p.keys() else "") or "",
                    "activeBranch": p["active_branch"],
                    "headCommitId": p["head_commit_id"],
                    "branches": branches,
                    "commits": commits,
                    "commitCount": commit_count,
                    "chatHistory": chat_history,
                    # Slim markers let the UI merge a fresh slim payload into
                    # already-loaded full data without throwing it away, and
                    # know when to fetch /api/asset/<id>.
                    "slim": pid not in full,
                    # Sorting by name is the wrong only option: the asset you
                    # made ten minutes ago is found by time, not spelling.
                    "createdAt": p["created_at"] if "created_at" in p.keys() else "",
                    "updatedAt": p["updated_at"] if "updated_at" in p.keys() else "",
                    # (2026.12.23-7) the meta ride, rung 1: every project,
                    # both forms, states which meta keys it holds (the
                    # anim_combos count is the sequence badge the cards
                    # wanted). See the grouped read above for the law.
                    "metaCounts": meta_counts.get(pid, {}),
                }
                if pid in full:
                    # (2026.12.23-7) the meta ride, rung 2: the values
                    # themselves, FULL form only - the manifest is written
                    # from this form, and the disk mirror must carry the
                    # sequences or a db rebuild loses them. Slim never
                    # carries values (bloat law).
                    projects[pid]["meta"] = meta_values.get(pid, {})

        return {
            "ok": True,
            "engine": "DESIGNBRIDGE_CORE" if HAS_DESIGNBRIDGE else "SQLITE_DISK_ENGINE",
            "dbPath": str(self.db_path),
            "workspaceDir": str(self.root),
            "settings": settings,
            "projects": projects,
            "blocks": self.list_blocks(),
            # Folders a person made that hold nothing yet. Derived folders -
            # the ones implied by an asset's path - are still derived; these
            # are only the ones that would otherwise vanish for being empty.
            "folders": self.list_folders(),
            "workspaces": self.list_workspaces(),
            "batches": self.list_batches(),
        }

    @staticmethod
    def _chat_rows(conn, pid: str, limit: int = 150) -> list:
        h_rows = conn.execute(
            "SELECT * FROM chat_history WHERE project_id=? ORDER BY id DESC LIMIT ?",
            (pid, limit)).fetchall()
        return [
            {
                "id": h["id"],
                "branch": h["branch"],
                "commitId": h["commit_id"],
                "mode": h["mode"],
                "userPrompt": h["user_prompt"],
                "engineeredPrompt": h["engineered_prompt"],
                "rawAiResponse": h["raw_ai_response"],
                "extractedDsl": h["extracted_dsl"],
                "createdAt": h["created_at"],
            }
            for h in h_rows
        ]

    def get_full_project(self, project_id: str) -> dict:
        """One asset with its whole revision and chat history.

        The lazy twin of the slim bootstrap: the tree, the grid and the
        viewport run on head commits, and the deep views - the revision
        rail, the branch DAG, the chat history - fetch this when they are
        actually opened.
        """
        if not project_id:
            return {}
        boot = self.get_bootstrap_state(full_ids=[project_id])
        return boot["projects"].get(project_id) or {}



    def _project_meta(self, project_id: str) -> dict:
        """(2026.12.23-7) One asset's asset_meta rows as {key: parsed value}.

        The operator's words: the sequential animations must be "SAVED
        PROPERLY" and be "PART OF THE MODEL THING" - and the handoff zip
        dropped them, because the bootstrap it read from was the slim one
        (counts only, bloat law). This is the single-project twin of the
        grouped read get_bootstrap_state does: the same table, the same
        lenient parse, so what a single-asset export (the repo zip's
        asset_meta.json) ships is exactly what the bootstrap states.
        """
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT key, value_json FROM asset_meta WHERE project_id=?",
                (project_id,)).fetchall()
        out = {}
        for r in rows:
            try:
                out[r["key"]] = json.loads(r["value_json"])
            except Exception:
                continue          # corrupt row: never shipped, never fatal
        return out



    MAX_FOLDER_DEPTH = 5



    def _project_index(self) -> dict:
        """The cheap project list: names, folders and heads, no commits.

        `get_bootstrap_state()` loads every commit and chat line for every
        project, which is right for the UI and far too much for asking "which
        models have colours". A batch preview asks that on every paste.
        """
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, name, track, folder, head_commit_id "
                "FROM projects ORDER BY created_at ASC").fetchall()
        return {r["id"]: {
            "id": r["id"], "name": r["name"], "track": r["track"],
            "folder": (r["folder"] or ""), "headCommitId": r["head_commit_id"],
        } for r in rows}
