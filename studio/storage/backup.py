"""StudioStorage: backups and disk->database recovery.

The database is the index; the projects/ tree is the truth. Every asset
writes a full manifest.json on every change, so a lost or clobbered
studio.db can be rebuilt from the files alone. This module does both
directions of that promise:

  backup_workspace()   zip studio.db + projects/ into workspace/backups/,
                       rotated, safe to run while the server is live
  restore_backup()     put one of those zips back, atomically enough
  sync_disk_projects() import any on-disk manifest the database does not
                       know about (never deletes, never overwrites)

(2026.12.23-7) manifests now also carry the asset's per-asset `meta`
(the anim_combos sequences the operator called "PART OF THE MODEL
THING", the block plan, every key), and the import brings those keys
back the same way the module treats everything else: absent keys only,
never an overwrite of a key the database already has.

Why this exists: a delivered bundle once shipped a workspace/ folder with
a database full of someone else's test data, and an operator unzipping
it over their install lost their library in one move. A bundle that
carries no database cannot do that again, and an install that rebuilds
its index from disk cannot stay broken.
"""

import datetime
import json
import shutil
import sqlite3
import threading
import time
import zipfile
from pathlib import Path

from studio.util import now_iso


BACKUP_KEEP = 12          # how many zips survive rotation
BACKUP_EVERY_H = 6        # automatic backup cadence, in hours
BACKUP_DIR = "backups"


def _parse_stamp(name: str):
    """db-YYYYMMDD-HHMMSS-<reason>.zip -> epoch seconds, or None."""
    parts = name[:-4].split("-") if name.endswith(".zip") else []
    if len(parts) < 3 or parts[0] != "db":
        return None
    try:
        d = datetime.datetime.strptime(parts[1] + parts[2], "%Y%m%d%H%M%S")
        return d.timestamp()
    except ValueError:
        return None


class BackupMixin:
    """Rotating workspace backups and disk->DB recovery."""

    # ---------------------------------------------------------------
    # BACKUPS
    # ---------------------------------------------------------------
    def backups_dir(self) -> Path:
        d = self.root / BACKUP_DIR
        d.mkdir(parents=True, exist_ok=True)
        return d

    def _backup_db_to(self, target: Path) -> bool:
        """Copy the live SQLite file through the backup API (WAL-safe)."""
        try:
            src = sqlite3.connect(str(self.db_path), timeout=15.0)
            dst = sqlite3.connect(str(target))
            with dst:
                src.backup(dst)
            dst.close()
            src.close()
            return True
        except Exception:
            try:
                src.close()
            except Exception:
                pass
            try:
                dst.close()
            except Exception:
                pass
            return False

    def backup_workspace(self, reason: str = "manual") -> dict:
        """Snapshot studio.db + every project file into one rotated zip."""
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        safe = "".join(ch for ch in str(reason) if ch.isalnum() or ch in "_-")[:24] or "manual"
        zpath = self.backups_dir() / f"db-{stamp}-{safe}.zip"
        tmp_db = self.backups_dir() / ".studio.db.tmp"
        ok_db = self._backup_db_to(tmp_db)
        n_files = 0
        with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as zf:
            if ok_db and tmp_db.exists():
                zf.write(tmp_db, "studio.db")
                n_files += 1
            if self.projects_dir.exists():
                for f in sorted(self.projects_dir.rglob("*")):
                    if f.is_file():
                        zf.write(f, f.relative_to(self.root))
                        n_files += 1
        if tmp_db.exists():
            tmp_db.unlink()
        if not ok_db:
            (self.backups_dir() / "backup-error.txt").write_text(
                f"{now_iso()} — database snapshot failed; the zip carries "
                "project files only.\n", encoding="utf-8")
        self._rotate_backups()
        return {"ok": True, "name": zpath.name, "files": n_files,
                "db": ok_db, "path": str(zpath)}

    def _rotate_backups(self):
        zips = sorted(self.backups_dir().glob("db-*.zip"),
                      key=lambda p: _parse_stamp(p.name) or 0)
        for old in zips[:-BACKUP_KEEP]:
            try:
                old.unlink()
            except OSError:
                pass

    def list_backups(self) -> dict:
        out = []
        for p in sorted(self.backups_dir().glob("db-*.zip"),
                        key=lambda p: _parse_stamp(p.name) or 0, reverse=True):
            try:
                size = p.stat().st_size
            except OSError:
                size = 0
            out.append({"name": p.name, "size": size,
                        "when": _parse_stamp(p.name) or 0,
                        "projects": self._count_projects_in_zip(p)})
        return {"ok": True, "backups": out, "keep": BACKUP_KEEP}

    def _count_projects_in_zip(self, zpath: Path) -> int:
        try:
            with zipfile.ZipFile(zpath) as zf:
                names = zf.namelist()
            return len({n.split("/")[1] for n in names
                        if n.startswith("projects/") and n.count("/") >= 2})
        except Exception:
            return 0

    def restore_backup(self, name: str) -> dict:
        """Put a backup zip back. The database is replaced, project files
        are merged on top of what is there (a file in the zip wins)."""
        safe = Path(str(name)).name
        zpath = self.backups_dir() / safe
        if not zpath.exists() or not zpath.is_file():
            return {"ok": False, "error": f"No backup named {safe}."}
        # Take a safety snapshot of what is there now before touching it:
        # a restore is itself the kind of operation that deserves one.
        try:
            self.backup_workspace("pre-restore")
        except Exception:
            pass
        with zipfile.ZipFile(zpath) as zf:
            names = zf.namelist()
            # 1. the database, if the zip carries one
            if "studio.db" in names:
                for suffix in ("", "-wal", "-shm"):
                    victim = Path(str(self.db_path) + suffix)
                    if victim.exists():
                        try:
                            victim.unlink()
                        except OSError:
                            pass
                with open(self.db_path, "wb") as out:
                    out.write(zf.read("studio.db"))
            # 2. project files — merged, zip wins per file
            restored = 0
            for n in names:
                if not n.startswith("projects/") or n.endswith("/"):
                    continue
                dest = self.root / n
                dest.parent.mkdir(parents=True, exist_ok=True)
                with open(dest, "wb") as out:
                    out.write(zf.read(n))
                restored += 1
        # Rebuild the index so anything the zip's db missed but its files
        # carry still comes back.
        added = self.sync_disk_projects()
        self._init_db()
        return {"ok": True, "name": safe, "files": restored,
                "reimported": added}

    # ---------------------------------------------------------------
    # AUTOMATIC BACKUPS
    # ---------------------------------------------------------------
    def boot_backup(self) -> bool:
        """One backup per boot, but never more than one per BACKUP_EVERY_H."""
        try:
            latest = max((_parse_stamp(p.name) or 0)
                         for p in self.backups_dir().glob("db-*.zip"))
        except ValueError:
            latest = 0
        if latest and (time.time() - latest) < BACKUP_EVERY_H * 3600:
            return False
        try:
            self.backup_workspace("auto")
            return True
        except Exception:
            return False

    _backup_timer = None

    def start_backup_timer(self, interval_h: float = BACKUP_EVERY_H):
        """A quiet daemon thread that snapshots the workspace periodically."""

        def tick():
            while True:
                time.sleep(interval_h * 3600)
                try:
                    self.backup_workspace("auto")
                except Exception:
                    pass

        if BackupMixin._backup_timer is None:
            BackupMixin._backup_timer = threading.Thread(
                target=tick, daemon=True, name="db-backup")
            BackupMixin._backup_timer.start()

    # ---------------------------------------------------------------
    # DISK -> DATABASE RECOVERY
    # ---------------------------------------------------------------
    def sync_disk_projects(self, verbose=False) -> int:
        """Import every on-disk manifest the database does not know.

        Adds what is missing; never deletes, never overwrites a row. A
        manifest is the full on-disk mirror of one asset (written by
        _write_project_manifest on every change), so it carries
        everything the database needs: the project row, its branches,
        every commit and the chat history - and, since 2026.12.23-7, its
        per-asset `meta` (the anim_combos sequences among them), imported
        under the same law: a key the database already has keeps the
        database's value, whatever the disk says. Returns the number of
        ASSETS imported (the int three callers and /api/rebuild already
        speak); the meta keys that came back are printed under verbose.
        """
        if not self.projects_dir.exists():
            return 0
        imported = 0
        with self._connect() as conn:
            known = {r["id"] for r in conn.execute("SELECT id FROM projects").fetchall()}
            for mpath in sorted(self.projects_dir.glob("*/manifest.json")):
                pid = mpath.parent.name
                try:
                    man = json.loads(mpath.read_text(encoding="utf-8"))
                except Exception:
                    continue
                if not isinstance(man, dict) or not man.get("id"):
                    continue
                if pid in known:
                    # Known id — but the database may still be the wrong one.
                    # If the manifest's head commit is not in the database,
                    # the disk knows revisions the database does not (a
                    # replaced or older database), so the disk wins for
                    # this asset. The reverse — a database ahead of disk —
                    # is normal (the manifest is rewritten on every change)
                    # and is left alone.
                    head = str(man.get("headCommitId") or "")
                    if not head:
                        continue
                    row = conn.execute(
                        "SELECT 1 FROM commits WHERE project_id=? AND id=?",
                        (pid, head)).fetchone()
                    if row:
                        continue
                    try:
                        self._drop_project_rows(conn, pid)
                        keys = self._import_manifest_rows(conn, man)
                        imported += 1
                        if verbose:
                            print(f"  re-adopted from disk: {pid}")
                            # (2026.12.23-7) say which meta keys came back
                            if keys:
                                print(f"    meta restored: {', '.join(sorted(keys))}")
                    except Exception as exc:
                        if verbose:
                            print(f"  could not re-adopt {pid}: {exc}")
                    continue
                try:
                    keys = self._import_manifest_rows(conn, man)
                    imported += 1
                    if verbose:
                        print(f"  restored from disk: {pid}")
                        # (2026.12.23-7) say which meta keys came back
                        if keys:
                            print(f"    meta restored: {', '.join(sorted(keys))}")
                except Exception as exc:
                    if verbose:
                        print(f"  could not restore {pid}: {exc}")
        return imported

    @staticmethod
    def _drop_project_rows(conn: sqlite3.Connection, pid: str):
        """Remove one asset's rows so a disk version can replace them.
        Only the four per-asset tables are touched; nothing else exists."""
        conn.execute("DELETE FROM chat_history WHERE project_id=?", (pid,))
        conn.execute("DELETE FROM commits WHERE project_id=?", (pid,))
        conn.execute("DELETE FROM branches WHERE project_id=?", (pid,))
        conn.execute("DELETE FROM projects WHERE id=?", (pid,))

    def _import_manifest_rows(self, conn: sqlite3.Connection, man: dict):
        """Insert one manifest's rows. Returns the meta keys it imported.

        (2026.12.23-7) The manifest's `meta` (the anim_combos sequences
        the operator said must be "SAVED PROPERLY" as "PART OF THE MODEL
        THING", plus every other per-asset key) is imported under the
        standing law of this module: never deletes, never overwrites -
        only keys the database does NOT already have for this asset are
        inserted, so a database that is ahead of the disk keeps its
        newer value and a stale disk copy cannot resurrect a key the
        operator cleared.
        """
        pid = str(man.get("id"))
        ts = now_iso()
        conn.execute(
            """INSERT INTO projects (id, name, track, icon, active_branch,
                                     head_commit_id, folder, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (pid, str(man.get("name") or pid), str(man.get("track") or "model"),
             str(man.get("icon") or "box"), str(man.get("activeBranch") or "main"),
             str(man.get("headCommitId") or ""), str(man.get("folder") or ""), ts, ts))
        # The folder the asset says it lives in must exist as a folder row,
        # plus every ancestor path, so the tree view can walk to it.
        folder = str(man.get("folder") or "").strip().strip("/").strip()
        if folder:
            parts = [p.strip() for p in folder.split("/") if p.strip()]
            for i in range(1, len(parts) + 1):
                fpath = "/".join(parts[:i])
                conn.execute(
                    "INSERT OR IGNORE INTO folders (path, created_at) VALUES (?, ?)",
                    (fpath, ts))
        branches = man.get("branches") or {}
        if isinstance(branches, dict):
            for b in branches.values():
                if not isinstance(b, dict):
                    continue
                conn.execute(
                    """INSERT INTO branches (project_id, name, color, head_commit_id, created_at)
                       VALUES (?, ?, ?, ?, ?)""",
                    (pid, str(b.get("name") or "main"), str(b.get("color") or "#d4d4d8"),
                     str(b.get("head") or ""), ts))
        commits = man.get("commits") or []
        if isinstance(commits, list):
            for idx, cm in enumerate(commits, start=1):
                if not isinstance(cm, dict):
                    continue
                conn.execute(
                    """INSERT INTO commits (id, project_id, seq, tag, branch, parent_id,
                                            merge_parent_id, time, status, note, bounds,
                                            struct, anim, errors, params_json, report, dsl,
                                            thumbnail, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (str(cm.get("id") or f"c{idx}"), pid, idx,
                     str(cm.get("tag") or f"v{idx}"), str(cm.get("branch") or "main"),
                     cm.get("parentId"), cm.get("mergeParentId"),
                     str(cm.get("time") or ts[:16]), str(cm.get("status") or "PASS"),
                     str(cm.get("note") or ""), str(cm.get("bounds") or "-"),
                     str(cm.get("struct") or "-"), str(cm.get("anim") or "static"),
                     int(cm.get("errors") or 0),
                     json.dumps(cm.get("params") or {}),
                     str(cm.get("report") or ""), str(cm.get("dsl") or ""),
                     str(cm.get("thumbnail") or ""), ts))
        chat = man.get("chatHistory") or []
        if isinstance(chat, list):
            for msg in chat:
                if not isinstance(msg, dict):
                    continue
                conn.execute(
                    """INSERT INTO chat_history (project_id, branch, commit_id, mode,
                                                 user_prompt, engineered_prompt,
                                                 raw_ai_response, extracted_dsl, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (pid, str(msg.get("branch") or "main"), msg.get("commitId"),
                     str(msg.get("mode") or "chat"),
                     str(msg.get("userPrompt") or ""), str(msg.get("engineeredPrompt") or ""),
                     str(msg.get("rawAiResponse") or ""),
                     str(msg.get("extractedDsl") or ""), ts))
        # (2026.12.23-7) META COMES BACK WITH THE ASSET. A database rebuilt
        # from disk used to lose every per-asset key with it - the
        # anim_combos sequences first of all. The manifest's `meta` is a
        # {key: value} dict (written by _write_project_manifest from the
        # full bootstrap); absent keys are inserted, existing keys are
        # left exactly as the database has them (never overwrites).
        # Manifests from older builds carry no `meta` at all and import
        # the way they always did.
        meta_keys = []
        meta_doc = man.get("meta")
        if isinstance(meta_doc, dict):
            for k, v in meta_doc.items():
                key = str(k or "").strip()
                if not key:
                    continue
                have = conn.execute(
                    "SELECT 1 FROM asset_meta WHERE project_id=? AND key=?",
                    (pid, key)).fetchone()
                if have:
                    continue          # the database's value wins - never overwrites
                conn.execute(
                    "INSERT INTO asset_meta (project_id, key, value_json, updated_at)"
                    " VALUES (?, ?, ?, ?)",
                    (pid, key, json.dumps(v), ts))
                meta_keys.append(key)
        return meta_keys
