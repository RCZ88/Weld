"""Library cleanup: one button for the blank stuff.

Every "new asset" starts empty, and half of them stay that way - created
to test something, never compiled, never given a mesh. Folders made for a
set that never arrived hold nothing forever. This mixin finds that
furniture, lists it for the operator to eyeball, and removes exactly what
was listed - journaled, so one Ctrl+Z brings a whole cleanup back.

Nothing runs on its own: scan_cleanup changes nothing, and apply_cleanup
only ever touches the ids the scan returned for the categories asked for.
"""

import json


class CleanupMixin:
    """Mixed into StudioStorage (see studio/storage/__init__.py)."""

    def scan_cleanup(self, payload: dict = None) -> dict:
        """What a cleanup WOULD remove. Read-only, always."""
        payload = payload or {}
        what = payload.get("what") or ["blank", "emptyFolders"]
        if isinstance(what, str):
            what = [what]
        want_blank = "blank" in what
        want_failed = "failed" in what
        want_folders = "emptyFolders" in what

        blank, failed = [], []
        with self._connect() as conn:
            p_rows = conn.execute(
                "SELECT id, name, track, folder, created_at, updated_at,"
                " head_commit_id FROM projects ORDER BY created_at ASC").fetchall()
            for p in p_rows:
                rows = conn.execute(
                    "SELECT status, note, dsl, created_at FROM commits"
                    " WHERE project_id=? ORDER BY seq ASC", (p["id"],)).fetchall()
                # Blank means the studio's own furniture, never the user's
                # work: no commits at all, or exactly one and it is the
                # seeded starter document ("Starter model - brief: ...").
                # A starter the user pasted over has 2+ commits and is safe;
                # a starter still alone is the default blank the operator
                # sees every time they create an asset and never use it.
                if len(rows) == 0:
                    blank.append({"id": p["id"], "name": p["name"],
                                  "track": p["track"] or "auto",
                                  "folder": p["folder"] or "",
                                  "why": "never compiled - created and left blank"})
                    continue
                if len(rows) == 1 and str(rows[0]["note"] or "").startswith("Starter "):
                    blank.append({"id": p["id"], "name": p["name"],
                                  "track": p["track"] or "auto",
                                  "folder": p["folder"] or "",
                                  "why": "still the default starter - nothing real was ever pasted"})
                    continue
                if want_failed:
                    # Every revision failed: it tried, but nothing ever
                    # worked, and its only content is error reports.
                    ok = sum(1 for r in rows if r["status"] == "PASS")
                    if ok == 0:
                        failed.append({
                            "id": p["id"], "name": p["name"],
                            "track": p["track"] or "auto",
                            "folder": p["folder"] or "",
                            "why": f"{len(rows)} revision(s), all failed"
                                   + (f", last tried {(rows[-1]['created_at'] or '')[:10]}" if rows else "")})

        # Empty folders: a folder row (or a derived path) holding no assets
        # and no sub-folder assets. Derived folders vanish by themselves;
        # explicit folder rows linger, which is the annoyance this fixes.
        explicit, used = set(), set()
        with self._connect() as conn:
            for r in conn.execute("SELECT path FROM folders").fetchall():
                explicit.add((r["path"] or "").strip("/"))
            for r in conn.execute("SELECT folder FROM projects").fetchall():
                f = (r["folder"] or "").strip("/")
                while f:
                    used.add(f)
                    f = f.rsplit("/", 1)[0] if "/" in f else ""
        empty_folders = sorted(p for p in explicit if p and p not in used)

        return {"ok": True,
                "blankAssets": blank if want_blank else [],
                "failedAssets": failed if want_failed else [],
                "emptyFolders": [{"path": p} for p in empty_folders]
                if want_folders else []}

    def apply_cleanup(self, payload: dict = None) -> dict:
        """Remove exactly what the scan showed, in the categories asked for.

        Deletes are journaled as ONE undo step; folder rows are only
        forgotten (assets are never moved or touched by a folder delete).
        """
        scan = self.scan_cleanup(payload)
        what = payload.get("what") if isinstance(payload, dict) else None
        if what is None:
            what = ["blank", "emptyFolders"]

        removed_assets = 0
        # Re-scan at apply time: a compile that landed between the scan and
        # the click (a plan step, a batch paste) must never be destroyed.
        fresh = self.scan_cleanup(payload)
        still_blank = {a["id"] for a in fresh.get("blankAssets") or []}
        still_failed = {a["id"] for a in fresh.get("failedAssets") or []}
        ids = [i for i in ([a["id"] for a in scan.get("blankAssets") or []]
                           + [a["id"] for a in scan.get("failedAssets") or []])
               if i in still_blank or i in still_failed]
        kept = sorted(set([a["id"] for a in scan.get("blankAssets") or []]
                          + [a["id"] for a in scan.get("failedAssets") or []]) - set(ids))
        if ids:
            self.delete_projects_journaled(ids)
            removed_assets = len(ids)

        removed_folders = 0
        for f in scan.get("emptyFolders") or []:
            self.delete_folder({"path": f["path"]})
            removed_folders += 1

        return {"ok": True, "removedAssets": removed_assets,
                "removedFolders": removed_folders,
                "kept": kept,
                "bootstrap": self.get_bootstrap_state()}
