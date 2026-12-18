"""PROJECT VERSIONS - the studio's own git, for the whole project.

The studio already versions ASSETS (revisions, branches) - but the OPERATOR
works at the scale of the LIBRARY: "what changed since yesterday?", "commit
this milestone", "roll the whole project back to before the mob pass".
This is that layer: a content-addressed commit of the WHOLE project state
(every asset: name, folder, track, head source, head tag, head status; the
folders; the settings), with:

  status()  - the working changes vs the last commit: added / removed /
              changed assets, each with enough detail to review it;
  commit()  - freeze the current state as a new commit with a message and
              an author (the AI signature or the operator);
  log()     - every commit: time, author, message, and the stats of what it
              changed;
  restore() - put the library back to a commit's snapshot.

The commits are JSON files under <workspace>/vcs/, newest first in log().
Nothing here rewrites the users' asset revisions: restore REFILES the head
revision as a new commit of the asset (via the storage's own compile path)
where possible, so the per-asset history keeps telling the truth.
"""

import datetime
import hashlib
import json
from pathlib import Path


def _now() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")


class VCSMixin:
    """Mixed into StudioStorage (see studio/storage/__init__.py)."""

    # ------------------------------------------------------------------
    # Where the commits live
    # ------------------------------------------------------------------
    @property
    def _vcs_dir(self) -> Path:
        d = self.root / "vcs"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def _vcs_head_path(self) -> Path:
        return self._vcs_dir / "HEAD"

    def _vcs_read_head(self) -> dict:
        try:
            return json.loads(self._vcs_head_path().read_text() or "{}")
        except Exception:
            return {}

    def _vcs_write_head(self, cid: str):
        self._vcs_head_path().write_text(json.dumps({"head": cid}))

    def _vcs_snapshot(self) -> dict:
        """The whole project state as one comparable document."""
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT p.id, p.name, p.track, p.folder, p.head_commit_id,"
                "       c.tag, c.status, c.errors, c.dsl, c.created_at"
                " FROM projects p LEFT JOIN commits c ON c.id = p.head_commit_id"
                " ORDER BY p.name COLLATE NOCASE").fetchall()
        assets = {}
        for r in rows:
            src = r["dsl"] or ""
            assets[r["name"]] = {
                "id": r["id"], "track": r["track"] or "auto",
                "folder": r["folder"] or "",
                "head": r["tag"] or "", "status": r["status"] or "",
                "updated": r["created_at"] or "",
                "hash": hashlib.sha1(
                    (src + "|" + (r["track"] or "") + "|" + (r["folder"] or "")
                     + "|" + (r["tag"] or "")).encode("utf-8", "replace")
                ).hexdigest()[:16],
                "source": src,
            }
        try:
            folders = sorted(f.get("path") if isinstance(f, dict) else str(f)
                             for f in (self.list_folders() or []))
        except Exception:
            folders = []
        return {
            "assets": assets,
            "folders": folders,
            "assetCount": len(assets),
        }

    # ------------------------------------------------------------------
    # status: the working changes vs the last commit
    # ------------------------------------------------------------------
    def vcs_status(self) -> dict:
        head = self._vcs_read_head().get("head") or ""
        snap = self._vcs_snapshot()
        base = self._vcs_commit_by_id(head) if head else None
        base_assets = ((base or {}).get("snapshot") or {}).get("assets") or {}
        cur = snap["assets"]

        added, removed, changed = [], [], []
        for name in sorted(cur):
            if name not in base_assets:
                added.append(self._vcs_change_row(name, cur[name], None))
            elif cur[name]["hash"] != base_assets[name]["hash"]:
                changed.append(self._vcs_change_row(name, cur[name], base_assets[name]))
        for name in sorted(base_assets):
            if name not in cur:
                removed.append(self._vcs_change_row(name, base_assets[name], None))

        log = self.vcs_log(limit=5).get("commits") or []
        return {
            "ok": True,
            "head": head,
            "headAt": (base or {}).get("at") or "",
            "headMessage": (base or {}).get("message") or "(no commits yet)",
            "clean": not (added or removed or changed),
            "counts": {"added": len(added), "removed": len(removed),
                       "changed": len(changed)},
            "added": added, "removed": removed, "changed": changed,
            "assetCount": snap["assetCount"],
            "folders": snap["folders"],
            "recent": log,
        }

    @staticmethod
    def _vcs_change_row(name, cur, base):
        row = {"name": name, "folder": cur.get("folder") or "",
               "track": cur.get("track") or "auto", "head": cur.get("head") or "",
               "status": cur.get("status") or "", "updated": cur.get("updated") or ""}
        if base:
            row["wasFolder"] = base["folder"]
            row["wasTrack"] = base["track"]
            row["wasHead"] = base["head"]
            row["wasStatus"] = base["status"]
            moved = base["folder"] != cur["folder"]
            refiled = base["track"] != cur["track"]
            src = base["source"] != cur["source"]
            row["kinds"] = ([name for name, on in
                             (("moved", moved), ("re-track", refiled),
                              ("source", src), ("status", base["status"] != cur["status"]))
                             if on]) or ["metadata"]
        return row

    # ------------------------------------------------------------------
    # commit / log / restore
    # ------------------------------------------------------------------
    def _vcs_commit_by_id(self, cid: str) -> dict:
        if not cid or not cid.replace("-", "").isalnum():
            return {}
        try:
            return json.loads((self._vcs_dir / f"{cid}.json").read_text())
        except Exception:
            return {}

    def vcs_commit(self, payload: dict) -> dict:
        """Freeze the current project state as one commit."""
        message = str(payload.get("message") or "").strip()
        if not message:
            return {"ok": False, "error": 'a commit needs "message" - what milestone is this?'}
        sig = payload.get("signature") if isinstance(payload.get("signature"), dict) else {}
        author = str(sig.get("by") or payload.get("author") or "operator").strip()[:80]
        chat = str(sig.get("chat") or "").strip()[:400]

        prev = self._vcs_read_head().get("head") or ""
        base = self._vcs_commit_by_id(prev) if prev else None
        snap = self._vcs_snapshot()
        status = self.vcs_status()

        # The id carries the snapshot's own hash plus a nonce, so two commits
        # in the same second - even of an identical state - are still two
        # commits.
        import uuid as _uuid
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        digest = hashlib.sha256(json.dumps(snap, sort_keys=True,
                                            default=str).encode()).hexdigest()[:6]
        cid = f"{stamp}-{digest}-{_uuid.uuid4().hex[:4]}"
        body = {k: v for k, v in snap.items() if k != "assets"}
        body["assets"] = snap["assets"]          # the sources ride the commit
        doc = {
            "id": cid, "parent": prev, "at": _now(),
            "author": author, "chat": chat, "message": message[:500],
            "counts": status["counts"],
            "changed": status["added"] + status["changed"] + status["removed"],
            "snapshot": body,
        }
        (self._vcs_dir / f"{cid}.json").write_text(json.dumps(doc))
        self._vcs_write_head(cid)
        # (2026.12.17-1) captured: a version commit is a point-in-time, not
        # a state change to undo - but it belongs in the ledger with the
        # rest of the story.
        try:
            self.record_action(
                "vcs", f"version committed: {message[:80]}",
                meta={"id": cid, "parent": prev, "changed": status["counts"],
                      "message": message[:200]},
                reversible_note="versions are restored through the VERSIONS window (vcs/restore), not Ctrl+Z")
        except Exception:
            pass
        # The commit is also a line in the automation history, so the
        # "what happened when" story has one timeline.
        try:
            self.log_automation(
                kind="commit", summary=f"PROJECT VERSION {cid}: {message[:200]}",
                steps=[], counts={"committed": snap["assetCount"]},
                signature={"by": author, "chat": chat, "note": message[:300]},
                ok=True)
        except Exception:
            pass
        return {"ok": True, "id": cid, "counts": status["counts"],
                "parent": prev, "assets": snap["assetCount"]}

    def vcs_log(self, limit: int = 100) -> dict:
        try:
            limit = max(1, min(int(limit or 100), 500))
        except (TypeError, ValueError):
            limit = 100
        commits = []
        for p in sorted(self._vcs_dir.glob("2*.json"), reverse=True)[:limit]:
            try:
                c = json.loads(p.read_text())
                commits.append({
                    "id": c.get("id"), "at": c.get("at"),
                    "author": c.get("author") or "operator",
                    "chat": c.get("chat") or "",
                    "message": c.get("message") or "",
                    "counts": c.get("counts") or {},
                    "assets": (c.get("snapshot") or {}).get("assetCount") or 0,
                    "parent": c.get("parent") or "",
                })
            except Exception:
                continue
        head = self._vcs_read_head().get("head") or ""
        return {"ok": True, "commits": commits, "head": head}

    def vcs_diff(self, payload: dict) -> dict:
        """What changed between a commit and its parent (or vs now).

        (2026.12.6-3) THE LINE-LEVEL TRUTH, not just the file list. The
        snapshot already carries every asset's full source, so the diff
        is computed per changed asset as a unified line diff - the same
        shape git shows: for each changed asset, the +N/-M line counts
        and the first lines that appeared or vanished (capped, so a
        whole-library rewrite never floods the UI). "The commit should
        show the line changes difference" - now it does, for the
        structure and every other kind of asset: the commit freezes the
        whole project, so the diff reads like code review.
        """
        cid = str(payload.get("id") or payload.get("commit") or "").strip()
        c = self._vcs_commit_by_id(cid)
        if not c:
            return {"ok": False, "error": f"no commit called {cid!r}"}
        parent = c.get("parent") or ""
        base = self._vcs_commit_by_id(parent)["snapshot"]["assets"] if parent else {}
        cur = c.get("snapshot", {}).get("assets", {})
        added = sorted(n for n in cur if n not in base)
        removed = sorted(n for n in base if n not in cur)
        changed = sorted(n for n in cur
                         if n in base and cur[n]["hash"] != base[n]["hash"])

        def line_diff(was: str, now: str, cap: int = 60):
            """A small unified line diff: {plus: [..], minus: [..]}."""
            import difflib
            was_lines = (was or "").splitlines()
            now_lines = (now or "").splitlines()
            sm = difflib.SequenceMatcher(a=was_lines, b=now_lines, autojunk=False)
            plus, minus = [], []
            for tag, i1, i2, j1, j2 in sm.get_opcodes():
                if tag == "equal":
                    continue
                if tag in ("delete", "replace"):
                    for ln in was_lines[i1:i2]:
                        if len(minus) < cap:
                            minus.append(ln)
                if tag in ("insert", "replace"):
                    for ln in now_lines[j1:j2]:
                        if len(plus) < cap:
                            plus.append(ln)
            return {"plus": plus, "minus": minus,
                    "plusCount": len(plus), "minusCount": len(minus)}

        changed_rows = []
        for n in changed:
            row = {"name": n, "was": base[n], "now": cur[n]}
            src = line_diff((base[n] or {}).get("source", ""),
                            (cur[n] or {}).get("source", ""))
            row["diff"] = {"plus": src["plus"], "minus": src["minus"],
                           "plusCount": len(src["plus"]), "minusCount": len(src["minus"])}
            changed_rows.append(row)

        def asset_row(name, a):
            out = dict(a)
            src = line_diff("", a.get("source", ""))
            out["diff"] = {"plus": src["plus"], "minus": [],
                           "plusCount": len(src["plus"]), "minusCount": 0}
            return out

        return {"ok": True, "id": cid, "message": c.get("message"),
                "at": c.get("at"), "author": c.get("author"),
                "counts": {"added": len(added), "removed": len(removed),
                           "changed": len(changed)},
                "added": [asset_row(n, cur[n]) for n in added],
                "removed": [base[n] for n in removed],
                "changed": changed_rows}

    def vcs_restore(self, payload: dict) -> dict:
        """Roll the LIBRARY back to a commit's snapshot.

        Destructive, so the caller confirms in the UI first. The mechanism
        is the studio's own doors - a missing asset is recreated empty and
        its head source compiled as a fresh revision; an asset that moved
        comes back to its folder; nothing is deleted that a commit earlier
        than the target cannot bring back. The asset-level revision history
        is never rewritten: the restore itself is just more revisions.
        """
        cid = str(payload.get("id") or payload.get("commit") or "").strip()
        c = self._vcs_commit_by_id(cid)
        if not c:
            return {"ok": False, "error": f"no commit called {cid!r}"}
        snap = (c.get("snapshot") or {}).get("assets") or {}
        report, made, moved, compiled, kept = [], 0, 0, 0, 0

        with self._connect() as conn:
            rows = conn.execute("SELECT id, name, folder FROM projects").fetchall()
        by_name = {r["name"]: dict(r) for r in rows}

        for name, want in snap.items():
            have = by_name.get(name)
            if not have:
                pid = self._insert_project({"name": name,
                                            "track": want.get("track") or "auto",
                                            "folder": want.get("folder") or "",
                                            "brief": f"restored by {cid}"})
                made += 1
                report.append(f"recreated {name}")
            else:
                pid = have["id"]
                if (have.get("folder") or "") != (want.get("folder") or ""):
                    self.bulk_project_action({"ids": [pid], "action": "move",
                                              "folder": want.get("folder") or ""})
                    moved += 1
                    report.append(f"refiled {name} -> {want.get('folder') or '(root)'}/")
                else:
                    kept += 1
            src = want.get("source") or ""
            if src:
                try:
                    with self._connect() as conn:
                        head = conn.execute(
                            "SELECT dsl FROM commits c JOIN projects p"
                            " ON c.id = p.head_commit_id WHERE p.id = ?",
                            (pid,)).fetchone()
                    if not head or (head["dsl"] or "") != src:
                        out = self.compile_and_save({
                            "projectId": pid, "rawAiResponse": src,
                            "userPrompt": f"project version restore {cid}",
                            "mode": "edit", "note": f"restored by {cid}",
                            # restoring an OLD revision's own source - not
                            # authoring, the geometry gate stays open
                            "geometryGate": False})
                        compiled += 1
                except Exception:
                    report.append(f"{name}: could not recompile its restored source")
        self._vcs_write_head(cid)
        return {"ok": True, "id": cid, "restored": {"recreated": made,
                                                    "refiled": moved,
                                                    "recompiled": compiled,
                                                    "alreadyThere": kept},
                "report": report[:60]}
