"""StudioStorage: exports, zips, mesh json, LLM relay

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

from studio.blockshape import shape_json
from studio.compile_bridge import compile_source, db_core, export_artifacts
from studio.dsl import detect_kind_from_source
from studio.payload import _slot_payload, mesh_payload


def _audiovisual_manifest(result, out: dict, libs: dict) -> list:
    """(2026.12.16-7) A model's complete audiovisual footprint, as one list.

    Every fx and sfx the model can fire: inline definitions and external
    bank references, each with the clip, the timestamp and the socket or
    bone that triggers it - so the model cards, the library rows and the
    source annotations all read from the same manifest instead of each
    re-deriving its own half of the story.
    """
    doc = getattr(result, "doc", None)
    own_fx = set(getattr(doc, "fx", None) or {})
    own_sfx = set(getattr(doc, "sfx", None) or {})
    fx_src = out.get("fxSources") or {}
    sfx_src = out.get("sfxSources") or {}
    rows = []
    fired = set()

    def _source(name, own, srcs):
        if name in own:
            return "inline"
        if name in srcs:
            return "bank"
        return "engine"

    for clip_name, clip in (out.get("animations") or {}).items():
        for ev in (clip.get("events") or []):
            params = ev.get("params") or {}
            base = {"clip": clip_name, "t": round(float(ev.get("t") or 0), 3),
                    "socket": ev.get("socket") or "", "bone": ev.get("bone") or "",
                    "event": ev.get("type") or ev.get("name") or ""}
            fx = params.get("fx") or (ev.get("name") if ev.get("type") == "fx" else "")
            if fx:
                fired.add(str(fx))
                rows.append(dict(base, name=str(fx), kind="fx",
                                 source=_source(str(fx), own_fx, fx_src)))
            sfx = params.get("sfx") or (ev.get("name") if ev.get("type") == "sfx" else "")
            if sfx:
                fired.add(str(sfx))
                rows.append(dict(base, name=str(sfx), kind="sfx",
                                 source=_source(str(sfx), own_sfx, sfx_src)))
    # Definitions no event fires (yet) are still the model's own footprint.
    for n in sorted(own_fx - fired):
        rows.append({"name": n, "kind": "fx", "source": "inline",
                     "clip": "", "t": None, "socket": "", "bone": "", "event": ""})
    for n in sorted(own_sfx - fired):
        rows.append({"name": n, "kind": "sfx", "source": "inline",
                     "clip": "", "t": None, "socket": "", "bone": "", "event": ""})
    rows.sort(key=lambda r: (r["kind"], str(r.get("clip") or ""),
                             r.get("t") if r.get("t") is not None else 0,
                             r["name"]))
    return rows


class ExportMixin:
    """Exports, zips, mesh json, LLM relay."""




    # ------------------------------------------------------------------
    # THE STORAGE MAP + THE EXPORT MIRROR (2026.12.5-2)
    # "configure where the models are saved and where the data is saved
    # and where's the default path for the system to export to."
    # The workspace keeps doing what it always did; what is new is the
    # honest map of it (paths_overview) and ONE re-pointable folder:
    # every finished export can ALSO be written to a folder the
    # operator chooses, so game-engine imports do not start in the
    # browser's downloads pile.
    # ------------------------------------------------------------------
    def mirror_export_bytes(self, name: str, data: bytes) -> dict:
        """Write one finished export to the configured mirror folder.

        No mirror configured (or the toggle off) is a quiet no-op - the
        download works exactly as before. A mirror that cannot be written
        is reported, never raised: an export must not fail because a USB
        stick was unplugged."""
        try:
            st = self.get_settings()
            mirror = str(st.get("exportMirrorDir") or "").strip()
            enabled = str(st.get("exportMirror") or "1").lower() \
                not in ("0", "false", "no", "off")
            if not mirror or not enabled or not data:
                return {"ok": False, "skipped": True}
            p = Path(mirror).expanduser()
            if not p.is_absolute():
                p = (self.root / p).resolve()
            p.mkdir(parents=True, exist_ok=True)
            safe = "".join(ch if (ch.isalnum() or ch in "-_.() ")
                           else "_" for ch in (name or "export.zip"))
            out = p / safe
            out.write_bytes(data)
            return {"ok": True, "path": str(out), "bytes": len(data)}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def set_export_mirror(self, payload: dict) -> dict:
        """Point the mirror at a folder - and prove it writable NOW, so the
        settings page can say 'this works' instead of hoping."""
        raw = str(payload.get("dir") or "").strip()
        enabled = payload.get("enabled")
        patch = {}
        if enabled is not None:
            patch["exportMirror"] = bool(enabled)
        if raw:
            p = Path(raw).expanduser()
            if not p.is_absolute():
                p = (self.root / p).resolve()
            try:
                p.mkdir(parents=True, exist_ok=True)
                probe = p / ".designbridge-write-test"
                probe.write_text("ok", encoding="utf-8")
                probe.unlink(missing_ok=True)
            except Exception as exc:
                return {"ok": False, "error": f"that folder is not writable: {exc}"}
            patch["exportMirrorDir"] = str(p)
        if not patch:
            return {"ok": False, "error": "nothing to set"}
        self.update_settings(patch)
        return {"ok": True, "paths": self.paths_overview()}

    def paths_overview(self) -> dict:
        """Where everything lives - the settings page's STORAGE & PATHS
        section and any AI that needs to say 'your export went to ...'."""
        st = self.get_settings()
        mirror_raw = str(st.get("exportMirrorDir") or "").strip()
        mirror_resolved = ""
        mirror_writable = False
        if mirror_raw:
            p = Path(mirror_raw).expanduser()
            if not p.is_absolute():
                p = (self.root / p).resolve()
            mirror_resolved = str(p)
            try:
                p.mkdir(parents=True, exist_ok=True)
                probe = p / ".designbridge-write-test"
                probe.write_text("ok", encoding="utf-8")
                probe.unlink(missing_ok=True)
                mirror_writable = True
            except Exception:
                pass
        backups = self.root / "backups"
        n_backups = 0
        try:
            n_backups = sum(1 for f in backups.glob("*.zip"))
        except Exception:
            pass
        return {
            "ok": True,
            "workspace": str(self.root),
            "db": str(self.db_path),
            "projects": str(self.projects_dir),
            "backups": str(backups),
            "backupCount": n_backups,
            "trash": str(self.root / "trash"),
            "undoJournal": str(self.root / "undo.json"),
            "importHistory": str(self.root / "import_history.jsonl"),
            "exportMirror": {
                "dir": mirror_resolved or mirror_raw,
                "raw": mirror_raw,
                "enabled": str(st.get("exportMirror") or "1").lower()
                not in ("0", "false", "no", "off"),
                "writable": mirror_writable,
            },
        }



    def zip_name(self, project_ids: list, fmt: str, scope: str = "head",
                 override: str = "") -> str:
        """A download whose name says what is inside it.

        `designbridge_selection_glb.zip` told you nothing and the browser
        turned the second one into `...(1).zip`. The name now carries where
        the assets came from, how many, which revisions and when, so a
        downloads folder stays legible and two exports never collide.
        """
        def slug(t):
            out = "".join(ch if (ch.isalnum() or ch in "-_") else "-" for ch in str(t))
            while "--" in out:
                out = out.replace("--", "-")
            return out.strip("-_")[:48]

        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        if override:
            return f"{slug(override)}_{stamp}.zip"

        allp = self.get_bootstrap_state()["projects"]
        rows = [allp[p] for p in project_ids if p in allp]
        folders = {(r.get("folder") or "") for r in rows}
        where = slug(folders.pop().replace("/", "-")) if len(folders) == 1 else ""

        if len(rows) == 1:
            what = slug(rows[0].get("name") or project_ids[0])
        else:
            what = f"{len(rows) or len(project_ids)}-assets"

        bits = [b for b in (where, what, scope, fmt, stamp) if b]
        return "_".join(bits) + ".zip"



    def build_bulk_zip(self, project_ids: list, fmt: str, scope: str = "head",
                       commit_ids: list = None, name: str = "",
                       progress=None) -> tuple:
        """One zip holding whichever revisions of the selection were asked for.

        Exporting eleven assets one click at a time is not a workflow, so the
        selection exports as a set. `scope` decides how much of each asset's
        history comes along, because both answers are right at different times:
        the latest revision is what goes into the game, and the whole history is
        what you hand to someone else or keep as a backup.

          head      the current head of each asset (the default)
          all       every revision of each asset, each in its own folder
          picked    only the revisions named in commit_ids

        An asset whose revision does not compile is skipped and named in
        MANIFEST.txt rather than silently dropped.

        (2026.12.5-1) BUILT FOR HUNDREDS, not eleven: the selection is read
        in ONE pass (one connection, one query shape) into a flat job
        list, the per-revision bytes are prebuilt by a small thread pool
        (rendering a PNG and compressing a zip both release the GIL, so
        real parallelism, not just overlap), and the archive is written
        in order afterwards. `progress(done, total, label)` is called
        after every revision, so the export can SHOW what it is doing -
        "EXPORTED 47 / 312 - watch_tower" - instead of a spinner that
        says only that something, somewhere, is loading. `progress` may
        raise ExportCancelled to stop the build (the CANCEL button).
        """
        import io
        import zipfile
        from concurrent.futures import ThreadPoolExecutor

        fmt = (fmt or "obj").lower()
        scope = (scope or "head").lower()
        if scope not in ("head", "all", "picked"):
            scope = "head"
        picked = {str(x) for x in (commit_ids or [])}

        # ---- ONE READ PASS: everything the archive will hold, decided up
        # front, so the progress denominator is honest from 0% (total =
        # revisions that WILL be attempted, skips included).
        jobs = []          # (pid, commit_row, want_fmt)
        skipped = []
        with self._connect() as conn:
            for pid in project_ids:
                try:
                    p = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
                    if not p:
                        skipped.append(f"{pid} - no such asset")
                        continue
                    if scope == "all":
                        rows = conn.execute(
                            "SELECT * FROM commits WHERE project_id=? ORDER BY seq", (pid,)).fetchall()
                    elif scope == "picked":
                        rows = [r for r in conn.execute(
                            "SELECT * FROM commits WHERE project_id=? ORDER BY seq", (pid,)).fetchall()
                            if r["id"] in picked]
                    else:
                        rows = [r for r in [conn.execute(
                            "SELECT * FROM commits WHERE id=?", (p["head_commit_id"],)).fetchone()] if r]
                    if not rows:
                        skipped.append(f"{pid} - no revisions matched the version scope")
                        continue
                    for c in rows:
                        if c["status"] != "PASS":
                            skipped.append(f"{pid} {c['tag']} - does not compile")
                            continue
                        # A mixed selection has no single right format: a texture
                        # has no .obj and a model has no .png. NATIVE gives every
                        # asset the format its own kind actually exports, so one
                        # click works on a folder holding all three tracks.
                        # MAPPED (2026.12.4-10) asks the SETTINGS instead: the
                        # per-track export format mapping, resolved through the
                        # same scope ladder as everything else, so "models leave
                        # as .json and textures as .jpg" is set once - globally,
                        # per project or per folder - and every export obeys.
                        want = fmt
                        if fmt in ("native", "auto"):
                            k = detect_kind_from_source(c["dsl"] or "")
                            want = "png" if k == "texture" else "obj"
                        elif fmt in ("mapped", "settings"):
                            k = detect_kind_from_source(c["dsl"] or "") or "model"
                            want = self.resolved_export_formats(pid).get(k) or "json"
                        jobs.append((pid, c, want))
                except Exception as exc:
                    skipped.append(f"{pid} - {exc}")

        # ---- THE PREBUILD: per-revision bytes in parallel. 4 workers is
        # the sweet spot on a laptop: the GIL is released inside zlib and
        # the image codecs, and SQLite reads are WAL. Small selections
        # (the everyday handful) skip the pool - a thread per asset is
        # overhead, not speed.
        def _build(job):
            pid, c, want = job
            data, _ctype, fname = self.build_export_bytes(pid, c["id"], want)
            return data, fname

        built = {}
        if len(jobs) > 8:
            with ThreadPoolExecutor(max_workers=min(4, len(jobs))) as pool:
                futures = {pool.submit(_build, j): j for j in jobs}
                done_n = 0
                for fut in futures:
                    j = futures[fut]
                    try:
                        built[(j[0], j[1]["id"])] = fut.result()
                    except Exception as exc:
                        skipped.append(f"{j[0]} {j[1]['tag']} - {exc}")
                    done_n += 1
                    if progress:
                        progress(done_n, len(jobs), f"{j[0]} {j[1]['tag']}")
        else:
            for i, j in enumerate(jobs):
                try:
                    built[(j[0], j[1]["id"])] = _build(j)
                except Exception as exc:
                    skipped.append(f"{j[0]} {j[1]['tag']} - {exc}")
                if progress:
                    progress(i + 1, len(jobs), f"{j[0]} {j[1]['tag']}")

        # ---- THE ARCHIVE, written in the order the selection asked for.
        buf = io.BytesIO()
        written = []
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            seen_pids = []
            for pid, c, _want in jobs:
                if (pid, c["id"]) not in built:
                    continue                    # already named in skipped
                data, fname = built[(pid, c["id"])]
                rows_for_pid = sum(1 for q in jobs if q[0] == pid)
                inner = f"{pid}/{c['tag']}/{fname}" if rows_for_pid > 1 else f"{pid}/{fname}"
                zf.writestr(inner, data)
                written.append(f"{pid} - {fname} ({c['tag']})")
                if pid not in seen_pids:
                    # The texture bindings travel with the geometry.
                    side = self.materials_sidecar(pid)
                    if side:
                        zf.writestr(f"{pid}/materials.json", side)
                    seen_pids.append(pid)
            manifest = ["DESIGNBRIDGE STUDIO - BULK EXPORT",
                        f"format: {fmt}   versions: {scope}",
                        f"written: {len(written)}   skipped: {len(skipped)}",
                        ""]
            manifest += ["EXPORTED"] + [f"  {w}" for w in written] if written else ["EXPORTED", "  (none)"]
            if skipped:
                manifest += ["", "SKIPPED"] + [f"  {s}" for s in skipped]
            zf.writestr("MANIFEST.txt", "\n".join(manifest) + "\n")
        return (buf.getvalue(), "application/zip",
                self.zip_name(project_ids, fmt, scope, name))



    def get_thumbnail_bytes(self, project_id: str, commit_id: str) -> bytes | None:
        return f.read_bytes() if (f := self.projects_dir / project_id / "commits" / commit_id / "thumb.png").exists() else None

    _thumb_locks: dict = {}

    def thumbnail_bytes(self, project_id: str, commit_id: str) -> bytes | None:
        """thumb.png if it exists; otherwise render it once and keep it.

        The viewport thumbnail used to be rendered eagerly on every compile,
        which cost ~400 ms per revision even when nobody ever looked at the
        tree card. Now it is made the first time a card actually asks for it
        - the tree fires one request per visible asset and the threading
        server renders them in parallel - and every later ask is a file read.
        """
        got = self.get_thumbnail_bytes(project_id, commit_id)
        if got is not None:
            return got
        key = (project_id, commit_id)
        lock = self._thumb_locks.setdefault(key, __import__("threading").Lock())
        with lock:
            got = self.get_thumbnail_bytes(project_id, commit_id)
            if got is not None:          # another thread won the race
                return got
            try:
                commit = self._commit_row(project_id, commit_id)
                # (2026.12.18-2) THE LIBRARY RIDES THE THUMBNAIL COMPILE
                # TOO. A model whose events fire fx=/sfx= from a BANK
                # asset compiled fine on the stage (mesh_json passes the
                # bank vocabulary) but failed HERE - compile_source with
                # no library rejects "event references unknown fx" - so
                # the very models that use the cross-asset reuse were the
                # ones whose tree cards had no face (and the console
                # logged the 404). Same flattened map mesh_json builds.
                try:
                    _libs = self.library_bank_defs()
                except Exception:
                    _libs = {"fx": {}, "sfx": {}, "models": []}
                _flat = {"fx": {n: v["def"] for n, v in (_libs.get("fx") or {}).items()},
                         "sfx": {n: v["def"] for n, v in (_libs.get("sfx") or {}).items()}}
                result = compile_source(commit["dsl"] or "", library=_flat,
                                         report=False)
                # (2026.12.21-2) THE THUMBNAIL IS EVIDENCE, NOT A REWARD.
                # The old door returned None for ANY failing revision, so
                # a model whose only sin was one unresolved reference -
                # or a flora with one floating part - had NO face in the
                # tree, which read as "it compiled but doesn't load".
                # preview_any renders whatever the document actually
                # built and returns None when there is genuinely nothing
                # to draw - that honesty stays, the blanket refusal goes.
                cdir = self.projects_dir / project_id / "commits" / commit_id
                cdir.mkdir(parents=True, exist_ok=True)
                tmp = cdir / "thumb.render.png"
                out = cdir / "thumb.png"
                db_core.preview_any(result.kind, result.doc, str(tmp))
                if tmp.exists():
                    tmp.replace(out)
                    return out.read_bytes()
            except Exception:
                return None
            finally:
                self._thumb_locks.pop(key, None)
        return None



    MIME = {
        "glb": "model/gltf-binary",
        "obj": "text/plain; charset=utf-8",
        "stl": "model/stl",
        # (2026.12.21-1) the new common formats' real media types
        "ply": "application/octet-stream",
        "dae": "model/vnd.collada+xml",
        "usdz": "model/vnd.usdz+zip",
        "tga": "image/x-tga",
        "bmp": "image/bmp",
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "json": "application/json",
        "cues": "application/json",
        "svg": "image/svg+xml",
        "db": "text/plain; charset=utf-8",
    }



    def _commit_row(self, project_id: str, commit_id: str) -> dict:
        with self._connect() as conn:
            c = conn.execute(
                "SELECT * FROM commits WHERE project_id=? AND id=?", (project_id, commit_id)
            ).fetchone()
        if not c:
            raise ValueError("Commit not found")
        return dict(c)



    def real_exports(self, project_id: str, commit: dict) -> dict:
        """Build this revision's real exports and return {suffix: (name, bytes)}.

        Compiled fresh from the stored source every time, so the download can
        never drift from what the report says. Which formats exist depends on
        the kind: a texture has no .glb, a prop has no .boxmodel.json.

        (2026.12.21-5) BUG 1's honest skip: when the revision does not
        compile, the error names THE REVISION (its tag) and its real error
        list - never the generic "This revision does not compile" that hid
        an exporter stuck on a dead v1 for seven rounds.
        """
        result = compile_source(commit["dsl"], report=False)
        if not result.ok:
            from studio.util import parse_report_errors
            errs = [e.get("message") or "" for e in
                    parse_report_errors(commit.get("report") or "", limit=4)]
            head_note = ""
            try:
                boot = self.get_bootstrap_state()
                p = (boot.get("projects") or {}).get(project_id) or {}
                if p.get("headCommitId") and p["headCommitId"] != commit.get("id"):
                    try:
                        hc = self._commit_row(project_id, p["headCommitId"])
                        head_note = (f" - this is NOT the head (the head is "
                                    f"{hc.get('tag')}, {hc.get('status')})")
                    except Exception:
                        pass
            except Exception:
                pass
            try:
                nm = (self.get_bootstrap_state()["projects"]
                      .get(project_id) or {}).get("name") or project_id
            except Exception:
                nm = project_id
            raise ValueError(
                f"revision {commit.get('tag') or '?'} of "
                f"{nm} does not compile"
                f" ({result.errors or '?'} error(s)){head_note}"
                + (": " + " | ".join(e for e in errs if e)
                   if errs else " - open the REPORT tab for the full list")
            )
        slug = self._slug_for(project_id, commit)
        cdir = self.projects_dir / project_id / "commits" / commit["id"] / "exports"
        if cdir.exists():
            shutil.rmtree(cdir, ignore_errors=True)
        export_artifacts(result, cdir, slug)
        out = {}
        for p in sorted(cdir.iterdir()):
            if not p.is_file():
                continue
            blob = p.read_bytes()
            # GLB note (round 4): export_glb now writes child bone
            # translations parent-relative (pivot - parent_pivot) at the
            # single producer, so the CLI, this on-disk cache and every
            # download door emit the same composition-correct bytes without
            # any door-side rewrite. The old patch (fix_glb_child_pivots)
            # assumed absolute translations and would double-correct today's
            # bytes; it is kept in compile_bridge.py as a rollback asset and
            # is intentionally no longer called here.
            out[p.name] = blob
        return out


    # ------------------------------------------------------------------
    # (2026.12.21-5) BUG 1 + FEATURE 1 - THE EXPORT RESOLVER AND THE
    # LAYOUT ENGINE
    #
    # Seven rounds of logs prove it: `export vanguard_base_rig scope=head`
    # kept writing `vanguard_base_rig_v1_report.txt` while the head was
    # v11, then v14, then v15 - because the runner took `commits[0]` of a
    # list ordered OLDEST-FIRST, which on a single-revision asset is
    # accidentally the head and on this asset was a dead v1. Every
    # revision decision goes through resolve_export_commits now: the
    # head POINTER for scope=head, every revision for scope=all, the
    # named ids for picked. One function, both callers (the plan step and
    # the export door), so a preview can never promise what an apply
    # refuses.
    # ------------------------------------------------------------------
    def resolve_export_commits(self, project_ids, scope: str = "head",
                               commit_ids=None) -> list:
        """[(pid, project_row, [commit_row, ...]), ...] for an export.

        scope: head (the default) resolves the project's head_commit_id -
        the same pointer selfcheck reads; all returns every revision
        oldest-first; picked returns the commits named in commit_ids.
        Assets with no revisions at all come back with an empty list so
        the caller can say 'no revisions', not 'does not compile'.
        """
        scope = (scope or "head").lower()
        if scope not in ("head", "all", "picked"):
            scope = "head"
        picked = {str(x) for x in (commit_ids or [])}
        out = []
        with self._connect() as conn:
            for pid in project_ids:
                p = conn.execute("SELECT * FROM projects WHERE id=?",
                                 (pid,)).fetchone()
                if not p:
                    continue
                pd = dict(p)
                if scope == "all":
                    rows = conn.execute(
                        "SELECT * FROM commits WHERE project_id=?"
                        " ORDER BY seq ASC", (pid,)).fetchall()
                elif scope == "picked" and picked:
                    rows = conn.execute(
                        "SELECT * FROM commits WHERE project_id=?"
                        " ORDER BY seq ASC", (pid,)).fetchall()
                    rows = [r for r in rows if r["id"] in picked]
                else:
                    # THE HEAD POINTER - never `commits[0]` (BUG 1).
                    rows = [r for r in [conn.execute(
                        "SELECT * FROM commits WHERE id=?",
                        (pd.get("head_commit_id") or "",)).fetchone()] if r]
                out.append((pid, pd, [dict(c) for c in rows]))
        return out


    _LAYOUT_TOKENS = ("track", "folder", "asset", "id", "rev", "ext",
                      "kind", "date", "seed")

    def _layout_relpath(self, layout: str, ctx: dict) -> str:
        """Render one {token} layout into a relative path.

        Unknown tokens are a hard error naming the token; '..' or an
        absolute-looking segment is refused. Tokens are case-sensitive
        ({Rev} is a typo and is reported, never silently literal)."""
        if not isinstance(layout, str) or not layout.strip():
            raise ValueError('a "layout" must be a non-empty path template')
        rel = layout.strip().strip("/")
        out = []
        i = 0
        pat = re.compile(r"\{([a-zA-Z_]+)\}")
        for m in pat.finditer(rel):
            tok = m.group(1)
            if tok not in self._LAYOUT_TOKENS:
                raise ValueError(
                    f'unknown layout token "{{{tok}}}" in {layout!r} - the '
                    "tokens are: " + ", ".join("{" + t + "}"
                                               for t in self._LAYOUT_TOKENS))
        out = pat.sub(lambda m: str(ctx.get(m.group(1), "")), rel)
        # empty-folder safety: 'a//b' or a leading empty folder must not
        # create hidden path segments
        segs = [s for s in out.split("/") if s != ""]
        for s in segs:
            if s in ("..", ".") or ":" in s or s.startswith("\\"):
                raise ValueError(
                    f'the resolved export path {out!r} is refused - the '
                    "segment " + repr(s) + " would escape the export root")
        if not segs:
            raise ValueError(f"the layout {layout!r} resolved to an empty path")
        return "/".join(segs)

    @staticmethod
    def _bounds_vox_metres(bounds) -> dict:
        """'19x42x11 px' -> {'vox': {...}, 'metres': {...}} best effort."""
        import re as _re
        m = _re.match(r"\s*([0-9.]+)x([0-9.]+)x([0-9.]+)\s*(cells|px|mm|m)?",
                      str(bounds or ""))
        if not m:
            return {}
        nums = [float(m.group(i)) for i in (1, 2, 3)]
        unit = (m.group(4) or "px").lower()
        f = {"cells": 1.0, "px": 1.0 / 16.0, "mm": 0.001, "m": 1.0}.get(unit)
        out = {"vox": dict(zip(("w", "h", "d"), nums)), "unit": unit}
        if f is not None:
            out["metres"] = {k: round(v * f, 3)
                             for k, v in zip(("w", "h", "d"), nums)}
        return out

    def export_layout_files(self, project_ids, fmts, scope: str = "head",
                            layout: str = "", root: str = "",
                            manifest: str = "manifest.json",
                            collision: str = "suffix") -> dict:
        """FEATURE 1 - write the export as the folder structure the
        operator chose, plus the manifest the engine imports from.

        layout:  '{track}/{folder}/{asset}/{asset}_v{rev}.{ext}' - any of
                 the _LAYOUT_TOKENS; empty = today's flat names.
        root:    where the tree lands - relative to the workspace when not
                 absolute, default 'exports/' (the mirror still wins for
                 the plain steps; this door writes where it is told).
        manifest: the manifest file's name inside the root; '' disables.
        collision: suffix (default: name_2.ext) | overwrite | fail.

        Returns {ok, root, manifestPath, manifest, files, skipped} - the
        plan step's row and the EXPORTS panel both render from this.
        """
        if collision not in ("suffix", "overwrite", "fail"):
            raise ValueError('collision must be "suffix", "overwrite" or "fail"')
        fmts = [str(f).strip().lower() for f in (fmts or []) if str(f).strip()]
        if not fmts:
            fmts = ["zip"]
        # the root: absolute as-is, else under the workspace
        r = Path(str(root or "") or "exports").expanduser()
        if not r.is_absolute():
            r = (self.root / r).resolve()
        r.mkdir(parents=True, exist_ok=True)
        resolved = self.resolve_export_commits(project_ids, scope=scope)
        want_ext = {"glb": ".glb", "obj": ".obj", "stl": ".stl", "ply": ".ply",
                    "dae": ".dae", "usdz": ".usdz", "dsl": ".dsl",
                    "json": ".json", "report": "_report.txt",
                    "boxmodel": ".boxmodel.json", "all": None}
        wrote, skipped, entries = [], [], []
        stamp_date = datetime.datetime.now().strftime("%Y%m%d")
        for pid, proj, commits in resolved:
            name = proj.get("name") or pid
            for c in commits:
                if c.get("status") != "PASS":
                    skipped.append({"asset": name, "rev": c.get("tag") or "?",
                                    "msg": (f"revision {c.get('tag') or '?'} of "
                                            f"{name} does not compile "
                                            f"({c.get('errors') or 0} "
                                            "error(s))")})
                    continue
                try:
                    got = self.real_exports(pid, c)
                except Exception as exc:
                    skipped.append({"asset": name, "rev": c.get("tag") or "?",
                                    "msg": str(exc)})
                    continue
                files_for_entry = []
                for fmt in fmts:
                    if fmt == "zip":
                        data, _ct, nm = self.build_bulk_zip(
                            [pid], "zip", scope if scope != "picked" else "head")
                        rel = (layout and self._layout_relpath(layout, {
                            "track": (proj.get("track") or "auto"),
                            "folder": (proj.get("folder") or "unfiled")
                                .split("/", 1)[-1] or "unfiled",
                            "asset": name, "id": pid,
                            "rev": c.get("tag") or "v?",
                            "ext": "zip",
                            "kind": c.get("kind") or proj.get("track") or "auto",
                            "date": stamp_date,
                            "seed": __import__("hashlib").sha256(
                                (pid + str(c.get("id"))).encode()).hexdigest()[:6],
                        })) or f"{name}_{c.get('tag') or 'head'}.zip"
                        target = r / rel
                        target.parent.mkdir(parents=True, exist_ok=True)
                        target, note = self._collision_path(target, collision,
                                                            fmt)
                        if target is None:
                            skipped.append({"asset": name,
                                            "rev": c.get("tag") or "?",
                                            "msg": note})
                            continue
                        target.write_bytes(data)
                        wrote.append({"path": str(target.relative_to(r)),
                                      "bytes": len(data), "asset": name,
                                      "rev": c.get("tag") or "",
                                      "format": "zip"})
                        files_for_entry.append(wrote[-1])
                        continue
                    want = want_ext.get(fmt, "")
                    for fname, blob in (got or {}).items():
                        if want and not fname.endswith(want):
                            continue
                        if not layout:
                            rel = f"{name}_{c.get('tag') or 'head'}_{fname}"
                        else:
                            ext = ("." + fname.rsplit(".", 1)[-1]
                                   if "." in fname else "")
                            rel = self._layout_relpath(layout, {
                                "track": (proj.get("track") or "auto"),
                                "folder": ((proj.get("folder") or "unfiled")
                                           .split("/", 1)[-1] or "unfiled"),
                                "asset": name, "id": pid,
                                "rev": (c.get("tag") or "v?").lstrip("v") or "?",
                                "ext": ext.lstrip("."),
                                "kind": proj.get("track") or "auto",
                                "date": stamp_date,
                                "seed": __import__("hashlib").sha256(
                                    (pid + str(c.get("id"))).encode()
                                ).hexdigest()[:6],
                            })
                        target = r / rel
                        target.parent.mkdir(parents=True, exist_ok=True)
                        target, note = self._collision_path(target, collision,
                                                            fmt)
                        if target is None:
                            skipped.append({"asset": name,
                                            "rev": c.get("tag") or "?",
                                            "msg": note})
                            continue
                        target.write_bytes(blob)
                        wrote.append({"path": str(target.relative_to(r)),
                                      "bytes": len(blob), "asset": name,
                                      "rev": c.get("tag") or "",
                                      "format": fmt})
                        files_for_entry.append(wrote[-1])
                entries.append({
                    "name": name, "id": pid,
                    "track": proj.get("track") or "auto",
                    "folder": proj.get("folder") or "",
                    "revision": c.get("tag") or "",
                    "commitId": c.get("id") or "",
                    "verdict": c.get("status") or "",
                    "bounds": self._bounds_vox_metres(c.get("bounds")),
                    "colourBindings": self.resolved_slot_bindings(pid),
                    "files": files_for_entry,
                })
        out = {"ok": True, "root": str(r), "files": wrote, "skipped": skipped,
               "entries": entries, "manifestPath": None, "manifest": None}
        if manifest:
            mobj = {
                "format": "strata.export.manifest.v1",
                "generatedAt": datetime.datetime.now().isoformat(timespec="seconds"),
                "root": str(r),
                "scope": scope,
                "assets": entries,
                "totals": {"assets": len(entries), "files": len(wrote),
                           "skipped": len(skipped)},
            }
            mpath = r / (manifest if str(manifest).strip() else "manifest.json")
            mpath.write_text(json.dumps(mobj, indent=2, ensure_ascii=False),
                             encoding="utf-8")
            out["manifestPath"] = str(mpath)
            out["manifest"] = mobj
        return out

    def _collision_path(self, target: Path, policy: str, fmt: str):
        """Resolve a target that may already exist. Returns (path, note):
        path is None when the policy refuses the write."""
        if not target.exists():
            return target, ""
        if policy == "overwrite":
            return target, ""
        if policy == "fail":
            return None, (f"{target.name} already exists in the export root "
                          "and collision is 'fail' - nothing was overwritten")
        stem, dot, ext = target.name.rpartition(".")
        if not dot:
            stem, ext = target.name, ""
        for n in range(2, 10000):
            cand = target.parent / (f"{stem}_{n}" + (f".{ext}" if ext else ""))
            if not cand.exists():
                return cand, ""
        return None, "too many collisions (10000) - refused"

    def recent_exports(self, limit: int = 12) -> dict:
        """(2026.12.21-5) The newest files in the export folder - the
        EXPORTS & DOWNLOADS card in the AUTOMATE panel reads this so a
        finished export is one glance away, not a folder hunt."""
        try:
            st = self.get_settings()
            d = Path(str(st.get("exportMirrorDir") or "") or "").expanduser() \
                if st.get("exportMirrorDir") else (self.root / "exports")
            if not d.is_absolute():
                d = (self.root / d).resolve()
            if not d.exists():
                return {"ok": True, "files": [], "dir": str(d)}
            rows = []
            for f in sorted(d.rglob("*"), key=lambda p: p.stat().st_mtime,
                            reverse=True):
                if not f.is_file():
                    continue
                rows.append({"path": str(f.relative_to(d)), "bytes": f.stat().st_size,
                             "at": datetime.datetime.fromtimestamp(
                                 f.stat().st_mtime).isoformat(timespec="seconds")})
                if len(rows) >= max(1, min(int(limit or 12), 100)):
                    break
            return {"ok": True, "files": rows, "dir": str(d)}
        except Exception as exc:
            return {"ok": False, "files": [], "error": str(exc)}



    def build_sfx_zip(self, project_id: str, commit_id: str) -> tuple[bytes, str]:
        """The authored sound bank, GENERATED: every `sfx` cue of the
        revision rendered to a real WAV file, plus a manifest with the
        resolved definitions. The renderer mirrors the viewport synth
        (studio/sfxgen.py), so what previewed in the browser is, sample
        for sample, what the engine downloads.

        (2026.12.16-7) Compound groups render too - each layer as its own
        WAV plus a manifest entry with the millisecond offsets - and the
        manifest carries the showcase directive when the bank declares
        one."""
        from studio.sfxgen import safe_cue_name, sfx_wav_bytes, sfx_wav_duration
        from studio.soundbank import group_payload as sfx_group_payload

        commit = self._commit_row(project_id, commit_id)
        result = compile_source(commit["dsl"], report=False)
        if getattr(result, "errors", None):
            raise ValueError("This revision does not compile, so it has no bank.")
        if result.kind != "sfx":
            raise ValueError(f"This is a {result.kind} asset, not a sound bank - "
                             "the WAV bank export is for soundbank assets.")
        # compile_source wraps the real document: the sfx dict lives on the
        # inner model doc (.doc), keyed by cue name.
        defs = (getattr(result, "doc", None) and getattr(result.doc, "sfx", None)) or {}
        groups = sfx_group_payload(getattr(result, "doc", None) or type("D", (), {})()) \
            if hasattr(result.doc, "groups") else {}
        if not defs and not groups:
            raise ValueError(
                "This revision has no sound yet - no `sfx` statements to "
                "generate from. Add one first, e.g. "
                "`sfx slam boom dur=0.5 noise=0.6`.")
        base = self._slug_for(project_id, commit)
        buf = io.BytesIO()
        manifest = {}
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for name in sorted(defs):
                resolved = db_core.sfx_resolved(defs[name])
                wav = sfx_wav_bytes(resolved, name)
                fname = safe_cue_name(name) + ".wav"
                zf.writestr(f"{base}_sfx/{fname}", wav)
                manifest[name] = {
                    "file": fname,
                    "voice": resolved.get("voice"),
                    "dur_rendered": sfx_wav_duration(resolved),
                    "def": resolved,
                }
            # (2026.12.16-7) groups: one WAV per layer + the choreography.
            for gname, g in sorted(groups.items()):
                for i, layer in enumerate(g["layers"]):
                    fname = f"{safe_cue_name(gname)}__{safe_cue_name(layer.get('voice') or i)}{i}.wav"
                    zf.writestr(f"{base}_sfx/{fname}",
                                sfx_wav_bytes(layer, f"{gname}_{i}"))
                manifest[gname] = {
                    "group": True,
                    "layers": [{"name": l.get("voice"),
                                "delay": l.get("delay"),
                                "def": l}
                               for l in g["layers"]],
                    "dur_rendered": g.get("seconds"),
                }
            head = {"units": "seconds", "sampleRate": 44100,
                    "bank": base, "cues": manifest}
            sc = getattr(result.doc, "showcase", None) or {}
            if sc:
                head["showcase"] = sc
            elif getattr(result.doc, "example", ""):
                head["showcase"] = {"model": result.doc.example}
            zf.writestr(f"{base}_sfx/sfx.json", json.dumps(head, indent=2))
        return buf.getvalue(), f"{base}_sfx_bank.zip"

    def build_vfx_zip(self, project_id: str, commit_id: str) -> tuple[bytes, str]:
        """The authored VFX bank, GENERATED: every `fx` effect of the
        revision resolved through the same defaults the viewport renders
        from (designbridge.fx_resolved), shipped as engine-readable JSON -
        one file per effect plus a vfx.json manifest. An engine loads the
        definitions and renders them with its own particle system; the
        numbers are the same ones the studio previews from, so what the
        operator saw is what the engine builds.

        (2026.12.16-7) Compound groups ship as their own manifest entries
        (layers with millisecond offsets), and the manifest carries the
        showcase directive when the bank declares one."""
        from studio.vfxbank import safe_fx_name, group_payload as vfx_group_payload

        commit = self._commit_row(project_id, commit_id)
        result = compile_source(commit["dsl"], report=False)
        if getattr(result, "errors", None):
            raise ValueError("This revision does not compile, so it has no bank.")
        if result.kind != "vfx":
            raise ValueError(f"This is a {result.kind} asset, not a vfx bank - "
                             "the JSON bank export is for vfxbank assets.")
        defs = (getattr(result, "doc", None) and getattr(result.doc, "fx", None)) or {}
        groups = vfx_group_payload(getattr(result, "doc", None) or type("D", (), {})()) \
            if hasattr(result.doc, "groups") else {}
        if not defs and not groups:
            raise ValueError(
                "This revision has no effects yet - no `fx` statements to "
                "generate from. Add one first, e.g. "
                "`fx slam_shock ring count=30 color=#7dd3fc`.")
        base = self._slug_for(project_id, commit)
        buf = io.BytesIO()
        manifest = {}
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for name in sorted(defs):
                resolved = db_core.fx_resolved(defs[name])
                fname = safe_fx_name(name) + ".json"
                zf.writestr(f"{base}_vfx/{fname}", json.dumps(
                    {"name": name, "kind": resolved.get("kind"),
                     "def": resolved}, indent=2))
                manifest[name] = {
                    "file": fname,
                    "kind": resolved.get("kind"),
                    "seconds": round(float(resolved.get("life") or 0.4), 3),
                    "def": resolved,
                }
            # (2026.12.16-7) groups: one manifest entry, layers with offsets.
            for gname, g in sorted(groups.items()):
                manifest[gname] = {
                    "group": True,
                    "layers": [{"name": l.get("kind"), "delay": l.get("delay"),
                                "def": l} for l in g["layers"]],
                    "seconds": g.get("seconds"),
                }
            head = {"units": "seconds", "space": "stage-units (16 = one metre)",
                    "bank": base, "effects": manifest}
            sc = getattr(result.doc, "showcase", None) or {}
            if sc:
                head["showcase"] = sc
            elif getattr(result.doc, "example", ""):
                head["showcase"] = {"model": result.doc.example}
            zf.writestr(f"{base}_vfx/vfx.json", json.dumps(head, indent=2))
        return buf.getvalue(), f"{base}_vfx_bank.zip"

    def build_export_bytes(self, project_id: str, commit_id: str, fmt: str) -> tuple[bytes, str, str]:
        commit = self._commit_row(project_id, commit_id)
        fmt = (fmt or "").lower()
        base = self._slug_for(project_id, commit)

        # THE SETTINGS-DRIVEN EXPORT (2026.12.4-10): "which type of asset
        # becomes which file" is a scoped setting now - resolved for THIS
        # asset through the same ladder as everything else (folder beats
        # project beats studio), then exported in that format. An alias for
        # the bulk zip's fmt=mapped, so both doors behave identically.
        if fmt in ("mapped", "settings"):
            kind = detect_kind_from_source(commit["dsl"] or "") or "model"
            fmt = self.resolved_export_formats(project_id).get(kind) or "json"

        if fmt == "dsl":
            return commit["dsl"].encode("utf-8"), "text/plain; charset=utf-8", f"{base}.db"
        if fmt == "report":
            return commit["report"].encode("utf-8"), "text/plain; charset=utf-8", f"{base}_report.txt"

        # SFX GENERATION: fmt "sfx" (or its alias "wav") renders the sound
        # bank - every authored cue as a real .wav - instead of geometry.
        # Early, and additive: no existing export path changes at all.
        if fmt in ("sfx", "wav"):
            data, fname = self.build_sfx_zip(project_id, commit_id)
            return data, "application/zip", fname

        # VFX GENERATION (2026.12.6-2): fmt "vfx" (or its alias "fx") ships
        # the visual effects bank - every authored effect resolved and
        # exported as engine-readable JSON, one file per effect plus the
        # vfx.json manifest. Same additive shape as the sound bank door.
        if fmt in ("vfx", "fx"):
            data, fname = self.build_vfx_zip(project_id, commit_id)
            return data, "application/zip", fname

        # JPG: the export mapping can point a texture (or any rendered
        # kind) at .jpg. The PNG render already exists - this converts it,
        # so "the texture exports as JPG" is a real file and not a renamed
        # PNG. Pillow is optional: without it the error says exactly what
        # to install, and PNG keeps working everywhere.
        if fmt in ("jpg", "jpeg"):
            png = self.preview_png(project_id, commit_id)
            if not png:
                raise ValueError(
                    "This revision has no rendered image to convert yet - "
                    "open it once so a preview exists, then export again."
                )
            try:
                from PIL import Image
            except ImportError:
                raise ValueError(
                    "JPG export needs Pillow (pip install Pillow). "
                    "PNG works without it."
                )
            img = Image.open(io.BytesIO(png)).convert("RGB")
            out = io.BytesIO()
            img.save(out, "JPEG", quality=92)
            return out.getvalue(), "image/jpeg", f"{base}.jpg"

        files = self.real_exports(project_id, commit)

        if fmt == "zip":
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
                zf.writestr(f"{base}/source.db", commit["dsl"])
                zf.writestr(f"{base}/report.txt", commit["report"])
                zf.writestr(f"{base}/commit.json", json.dumps(commit, indent=2))
                side = self.materials_sidecar(project_id)
                if side:
                    zf.writestr(f"{base}/materials.json", side)
                if (self.get_meta(project_id, "block_shape") or {}).get("on"):
                    zf.writestr(f"{base}/shape.json", shape_json(
                        self._project_index().get(project_id, {}).get("name", project_id),
                        commit.get("dsl") or "",
                        self.resolved_slot_bindings(project_id)))
                for name, blob in files.items():
                    zf.writestr(f"{base}/{name}", blob)
                thumb = self.get_thumbnail_bytes(project_id, commit_id)
                if thumb:
                    zf.writestr(f"{base}/viewport.png", thumb)
            return buf.getvalue(), "application/zip", f"{base}_bundle.zip"

        # Pick the file whose extension the caller asked for. "json" prefers the
        # engine-native export (boxmodel/recipe) over the preview metadata;
        # "cues" is the event cue sheet the audio/gameplay side wires up.
        wanted = [n for n in files if n.lower().endswith("." + fmt)]
        if fmt == "json":
            wanted.sort(key=lambda n: ("boxmodel" not in n and "recipe" not in n, n))
        if fmt == "cues":
            wanted = [n for n in files if n.endswith("_cues.json")]
            if not wanted:
                raise ValueError(
                    "This revision has no events, so there is no cue sheet. "
                    "Add event lines to its clips first (hit, sfx, fx, camera...)."
                )
        if not wanted:
            have = ", ".join(sorted(files)) or "none"
            raise ValueError(
                f"This {compile_source(commit['dsl']).kind} revision has no .{fmt} export. "
                f"Available: {have}"
            )
        name = wanted[0]
        return files[name], self.MIME.get(fmt, "application/octet-stream"), name



    def _example_payload(self, example: str, libs: dict) -> dict:
        """(2026.12.16-5) example=<model> resolved against the workspace.

        The bank's document names the model it wants to be displayed on;
        this says whether that asset exists and, when it does, exactly
        which project/commit the stage should load.
        """
        ex = (example or "").strip()
        if not ex:
            return {}
        for m in (libs.get("models") or []):
            if (m.get("name") or "").lower() == ex.lower():
                return {"example": ex, "exampleProjectId": m.get("projectId"),
                        "exampleCommitId": m.get("commitId")}
        return {"example": ex, "exampleMissing": True,
                "exampleHint": (f"no asset named '{ex}' exists - the stage "
                                "shows the bank's own display instead")}

    def _showcase_payload(self, doc, libs: dict) -> dict:
        """(2026.12.16-7) The showcase directive, resolved.

        `showcase <model> [bone=] [socket=] [anim=] [loop=]` names the rig
        the bank plays on; this resolves the model against the workspace
        (which project/commit the stage loads) and validates the
        socket/bone/anim against that model's own payload when it can -
        so 'gate_keeper_sentinel socket=ram_tip' says either 'loads on
        gate_keeper_sentinel at ram_tip' or 'that model has no socket
        ram_tip', instead of failing silently at render time. Falls back
        to the (2026.12.16-5) example= payload when no showcase exists.
        """
        sc = dict(getattr(doc, "showcase", None) or {})
        if not sc:
            return self._example_payload(getattr(doc, "example", ""), libs)
        out = dict(sc)
        out.update(self._example_payload(sc.get("model") or "", libs))
        # socket/bone/anim fit checks need the example's mesh payload -
        # only when the model resolved. Fitted checks are best-effort: a
        # payload fetch failure never blocks the bank's own payload.
        if out.get("exampleProjectId") and out.get("exampleCommitId"):
            try:
                ex = self.mesh_json(out["exampleProjectId"], out["exampleCommitId"])
                if ex.get("ok"):
                    if sc.get("socket") and sc["socket"] not in (ex.get("sockets") or {}):
                        out["showcaseSocketMissing"] = True
                        bones = sorted({g["name"] for g in (ex.get("groups") or [])
                                        if g.get("kind") == "bone"})
                        out["showcaseSocketHint"] = (
                            f"{sc['model']} has no socket '{sc['socket']}' - "
                            + (f"sockets: {', '.join(list(ex['sockets'])[:8])}"
                               if ex.get("sockets") else
                               (f"bones: {', '.join(bones[:8])}" if bones else
                                "that model declares no sockets or bones")))
                    if sc.get("bone"):
                        bones = {g["name"] for g in (ex.get("groups") or [])
                                 if g.get("kind") == "bone"}
                        if bones and sc["bone"] not in bones:
                            out["showcaseBoneMissing"] = True
                            out["showcaseBoneHint"] = (
                                f"{sc['model']} has no bone '{sc['bone']}' - "
                                f"bones: {', '.join(sorted(bones)[:8])}")
                    if sc.get("anim") and sc["anim"] not in (ex.get("animations") or {}):
                        out["showcaseAnimMissing"] = True
                        an = list((ex.get("animations") or {}).keys())
                        out["showcaseAnimHint"] = (
                            f"{sc['model']} has no clip '{sc['anim']}' - "
                            + (f"clips: {', '.join(an[:8])}" if an
                               else "that model has no clips"))
            except Exception:
                pass
        return out

    def mesh_json(self, project_id: str, commit_id: str) -> dict:
        """Real triangles for the viewport, or an honest reason there are none.

        (2026.12.21-1) THE MESH CACHE. A revision is immutable, but the
        payload is not: it merges the library's bank defs, the resolved
        slot bindings and the showcase's example model - so it is cached
        keyed on (project, commit, library generation). Every mutation
        bumps the generation (record_action/journal/undo/redo), so a hit
        is always the same answer a fresh compile would give, and the
        recompile happens exactly once per revision per library state.
        The measured win on a mid-size prop: the first open pays ~120 ms
        (report build was half of it, now skipped on this path); every
        open after that, and every hover, is a dict lookup.
        """
        # (2026.12.21-1) same mid-composite-write honesty as the bank
        # memo: a mesh built while an intake/batch writer is mid-flight
        # could merge banks that do not exist yet - fresh compute then.
        mid_write = bool(getattr(self, "_journal_suppress", False))
        gen = self.library_generation()
        key = (project_id, commit_id, gen)
        with self._cache_lock:
            hit = None if mid_write else self._mesh_json_cache.get(key)
        if hit is not None:
            return hit
        out = self._mesh_json_compute(project_id, commit_id)
        if not mid_write:
            with self._cache_lock:
                if len(self._mesh_json_cache) > 64:    # bounded: a workspace
                    self._mesh_json_cache.clear()      # visits a few heads often
                self._mesh_json_cache[key] = out
        return out

    def _mesh_json_compute(self, project_id: str, commit_id: str) -> dict:
        commit = self._commit_row(project_id, commit_id)
        if not (commit["dsl"] or "").strip():
            return {"ok": False, "error": "This revision has no source yet.", "kind": "none"}
        try:
            # (2026.12.16-5) The workspace's bank vocabulary rides on the
            # compile: an event may name an fx/sfx that lives in a bank
            # ASSET, and the merged defs below let the viewport fire it.
            try:
                _libs = self.library_bank_defs()
            except Exception:
                _libs = {"fx": {}, "sfx": {}, "models": []}
            _flat = {"fx": {n: v["def"] for n, v in (_libs.get("fx") or {}).items()},
                     "sfx": {n: v["def"] for n, v in (_libs.get("sfx") or {}).items()}}
            # (2026.12.21-1) report=False: this path never reads the
            # human-readable report (it is already STORED on the commit),
            # and building it was half the open-a-model bill.
            result = compile_source(commit["dsl"], library=_flat, report=False)
        except Exception as exc:
            return {"ok": False, "error": str(exc), "kind": "none"}
        if not result.ok:
            # (2026.12.20-7) A FAILING BANK STILL SHOWS ITS VFX. The old
            # door returned ok:False for ANY compile error, so the 98-error
            # bank rendered NOTHING on the stage - the operator asked
            # "where is the proper fucking VFX" while the effects existed
            # and only a few statements were broken. For bank tracks, when
            # the document PARSED into effects/cues at all, the payload
            # rides WITH the compile errors named (the viewport renders
            # every effect that exists and the error center shows the
            # rows). Geometry tracks keep the honest hard refusal.
            if getattr(result, "kind", "") in ("vfx", "sfx"):
                doc = getattr(result, "doc", None)
                n_rows = len(getattr(doc, "effects", {}) or {}) \
                    + len(getattr(doc, "fx", {}) or {}) \
                    + len(getattr(doc, "cues", {}) or {}) \
                    + len(getattr(doc, "sfx", {}) or {})
                if n_rows:
                    partial = self._bank_partial_payload(result, _libs, project_id)
                    if partial:
                        return partial
            # (2026.12.21-2) A FAILING GEOMETRY ASSET STILL SHOWS ITS
            # SHAPES. "a lot of models compile without error but don't
            # load... it just has the error box lines... show error if
            # something isn't right and not just display empty thing" -
            # the hard refusal sent every failing model, flora and
            # structure to the bare wireframe box with no message on the
            # stage, even when the document had built real triangles and
            # only a reference or a verdict row was wrong. Banks got the
            # partial door in 2026.12.20-7; geometry gets the SAME door
            # now: the triangles ride WITH the compile errors named
            # (ok:true + partial:true), the stage renders what exists and
            # the badge + the error center say exactly what is wrong.
            # Zero triangles keeps the honest refusal - there is nothing
            # to show but the reason.
            if result.kind in ("model", "prop", "structure", "flora"):
                try:
                    geo = mesh_payload(result)
                except Exception:
                    geo = None
                if geo and geo.get("positions"):
                    out = dict(geo)
                    out["partial"] = True
                    out["errorCount"] = int(result.errors or 0)
                    # (2026.12.21-2) geometry-verdict fails (a floating part,
                    # a disconnected wing) carry their reasons in
                    # verdicts.geometry_reasons, not in the syntax channel -
                    # a partial payload with ZERO rows would read as
                    # "rendered, nothing wrong", the silent box again. The
                    # reasons ride as GEOMETRY rows beside the syntax ones.
                    rows = self._result_error_rows(result)
                    for reason in (getattr(result, "verdicts", {})
                                   .get("geometry_reasons") or [])[:8]:
                        rows.append({"severity": "error", "channel": "geometry",
                                     "line": 0, "code": "GEOMETRY",
                                     "message": str(reason)[:400], "fix": ""})
                    out["compileErrors"] = rows
                    out.update(_slot_payload(self, project_id, result.kind))
                    if result.kind == "structure":
                        self._resolve_structure_textures(out)
                    return out
            # A FAIL with zero syntax errors is a GEOMETRY fail (a floating
            # flora part, a disconnected structure): saying "0 compile
            # errors" would read as a contradiction instead of the verdict.
            # (2026.12.21-2) THE REFUSAL NAMES THE ACTUAL REASONS - "1
            # compile error(s) - nothing to display" made the operator
            # re-read a report to learn what the one error WAS; the first
            # three real rows ride the refusal now, so the stage chip can
            # say them without opening anything.
            named = self._result_error_rows(result, limit=3)
            if named:
                why = ("nothing was built - " + "; ".join(
                    f"{r.get('message', '')}"
                    + (f" (line {r['line']})" if r.get("line") else "")
                    for r in named))
            elif result.errors:
                why = f"{result.errors} compile error(s) - nothing to display."
            else:
                geo = [str(g) for g in
                       (getattr(result, "verdicts", {})
                        .get("geometry_reasons") or [])[:3]]
                why = (("geometry verdict FAIL - " + "; ".join(geo))
                       if geo else
                       "geometry verdict "
                       f"{getattr(result, 'verdicts', {}).get('geometry', 'FAIL')}"
                       " - the shapes do not connect; the report says where.")
            return {
                "ok": False,
                "kind": result.kind,
                "error": why,
            }
        if result.kind == "texture":
            return {"ok": True, "kind": "texture", "triangles": 0,
                    "size": getattr(result.doc, "size", 0),
                    "preview": f"/api/preview/{project_id}/{commit_id}"}
        if result.kind == "sfx":
            # A bank is heard, not seen: the cues ride the mesh payload and
            # the viewport door plays them (same synth the WAV export uses).
            # (2026.12.19-6) THE V2 CUES RIDE TOO: a pure-v2 soundbank
            # (cue/layer/osc/env/filter/lfo/mod) parses into doc.cues,
            # which this payload never exposed - the browser saw an EMPTY
            # cue list and the bank read as silent. Both generations are
            # listed now: gen 'v2' rows carry the full spec (the client
            # synthesises it), 'v1' rows carry the resolved def.
            from designbridge import sfx_resolved
            from studio.sfxgen import sfx_wav_duration
            from studio.soundbank import group_payload as sfx_group_payload
            from studio.vfx2 import cue_json, cue_seconds
            cues = []
            for nm, c in (getattr(result.doc, "cues", None) or {}).items():
                sj = cue_json(c)
                if sj:
                    cues.append({"name": nm, "gen": "v2", "voice": "v2",
                                 "def": None, "spec": sj,
                                 "seconds": cue_seconds(c)})
            for nm, d in (getattr(result.doc, "sfx", None) or {}).items():
                r = sfx_resolved(d)
                cues.append({"name": nm, "gen": "v1", "voice": r.get("voice"),
                             "def": r, "spec": None,
                             "seconds": sfx_wav_duration(r)})
            cues.sort(key=lambda c: c["name"])
            out = {"ok": True, "kind": "sfx", "triangles": 0,
                   "cues": cues,
                   "notes": list(getattr(result.doc, "notes", []) or []),
                   "bank": getattr(result.doc, "name", "") or ""}
            # (2026.12.16-7) compound groups + the showcase directive.
            groups = sfx_group_payload(result.doc)
            if groups:
                out["groups"] = groups
            out.update(self._showcase_payload(result.doc, _libs))
            return out
        if result.kind == "vfx":
            # A VFX bank is SEEN, not heard: the effects ride the mesh
            # payload and the viewport door renders them - on the card as a
            # looping mini preview, on the stage with one click (84-vfx-
            # bank-card.js, same VFX.spawnFx the events fire through).
            # (2026.12.19-6) THE V2 EFFECTS RIDE TOO - the fix for "why is
            # it still showing that stupid circle pyramid": a pure-v2 bank
            # (effect/emit/spawn/age/field/render/light/at/on) parses into
            # doc.effects, which this payload never exposed, so the browser
            # got an EMPTY list and the stage fell back to its decorative
            # sculpture. Both generations are listed now: gen 'v2' rows
            # carry the full serialized spec (113-fx2-engine.js renders
            # every statement), 'v1' rows carry the resolved def exactly
            # as before.
            from designbridge import fx_resolved
            from studio.vfxbank import group_payload as vfx_group_payload
            from studio.vfx2 import spec_json, effect_seconds
            effects = []
            for nm, sp in (getattr(result.doc, "effects", None) or {}).items():
                sj = spec_json(sp)
                if sj:
                    effects.append({"name": nm, "gen": "v2",
                                    "shape": (sp.get("render") or {}).get("kind")
                                             or "billboard",
                                    "def": None, "spec": sj,
                                    "seconds": effect_seconds(sp)})
            for nm, d in (getattr(result.doc, "fx", None) or {}).items():
                r = fx_resolved(d)
                effects.append({"name": nm, "gen": "v1", "shape": r.get("kind"),
                                "def": r, "spec": None,
                                "seconds": round(float(r.get("life") or 0.4), 3)})
            effects.sort(key=lambda e: e["name"])
            out = {"ok": True, "kind": "vfx", "triangles": 0,
                   "schema": "strata.vfx.payload/2",
                   "effects": effects,
                   "notes": list(getattr(result.doc, "notes", []) or []),
                   "bank": getattr(result.doc, "name", "") or ""}
            # (2026.12.16-7) compound groups + the showcase directive.
            groups = vfx_group_payload(result.doc)
            if groups:
                out["groups"] = groups
            out.update(self._showcase_payload(result.doc, _libs))
            out["missing"] = self._bank_missing_warnings(result)
            return out
        out = mesh_payload(result)
        # (2026.12.16-5) THE BANK MERGE. A model's events may name effects
        # that live in bank assets; the compile already accepted them, and
        # here the viewport gets their real numbers. The asset's OWN
        # definitions always win over a bank's when names collide.
        if result.kind in ("model", "prop") and (_flat.get("fx") or _flat.get("sfx")):
            own_fx = dict(out.get("fx") or {})
            own_sfx = dict(out.get("sfx") or {})
            merged_fx = dict(_flat.get("fx") or {})
            merged_fx.update(own_fx)
            merged_sfx = dict(_flat.get("sfx") or {})
            merged_sfx.update(own_sfx)
            if merged_fx:
                out["fx"] = merged_fx
                # provenance: which names came from which bank - the source
                # annotations and the cards can say "from bank 'foundry_fx'"
                src = {n: v.get("bank") for n, v in (_libs.get("fx") or {}).items()
                       if n not in own_fx}
                if src:
                    out["fxSources"] = src
            if merged_sfx:
                out["sfx"] = merged_sfx
                src = {n: v.get("bank") for n, v in (_libs.get("sfx") or {}).items()
                       if n not in own_sfx}
                if src:
                    out["sfxSources"] = src
        # (2026.12.19-6) THE V2 BANK MERGE. A model's events may fire a v2
        # bank effect or cue by name (fx=maul_ground_impact where that
        # effect lives in a v2 vfxbank): the specs ride the payload as
        # fx2/sfx2 and the client renders the REAL recipe (113-fx2-engine).
        if result.kind in ("model", "prop") and \
                ((_libs.get("fx2") or {}) or (_libs.get("sfx2") or {})):
            try:
                out["fx2"] = {n: v["spec"] for n, v in (_libs.get("fx2") or {}).items()
                              if v.get("spec")}
            except Exception:
                pass
            try:
                out["sfx2"] = {n: v["spec"] for n, v in (_libs.get("sfx2") or {}).items()
                               if v.get("spec")}
            except Exception:
                pass
        out.update(_slot_payload(self, project_id, result.kind))
        # (2026.12.16-7) THE AUDIOVISUAL MANIFEST. "Every model displays
        # its complete audiovisual footprint" - every fx and sfx the model
        # can fire, inline AND external (bank) ones, each with the clip and
        # timestamp (and socket/bone) that triggers it, so the model cards,
        # the library rows and the source annotations all say the same
        # thing from one list.
        if result.kind in ("model", "prop"):
            try:
                out["audiovisual"] = _audiovisual_manifest(result, out, _libs)
            except Exception:
                pass
        # A structure declares its textures in the document itself, so resolve
        # each one to a real asset: the UI must be able to say "this material
        # names a texture that does not exist" rather than quietly painting it.
        # (2026.12.21-2) ONE resolver, both doors: the PASS path and the
        # partial path call the same helper, so a partially-compiled
        # building shows the same texState truth as a passing one.
        if result.kind == "structure":
            self._resolve_structure_textures(out)
        return out

    def _resolve_structure_textures(self, out: dict) -> dict:
        """texState per structure group: none / missing / ok (+url, tile).

        Shared by the passing mesh payload and the partial one, so there
        is exactly one copy of the truth about which declared texture
        resolves and which does not."""
        try:
            known = {t["name"]: t for t in self.list_textures()}
            for g in out.get("groups", []):
                nm = g.get("texture") or ""
                if not nm:
                    g["texState"] = "none"
                    continue
                t = known.get(nm)
                if not t:
                    g["texState"] = "missing"
                    continue
                g["texState"] = "ok"
                g["texUrl"] = t.get("url") or f"/api/preview/{t['id']}/{t['head']}"
                g["texAsset"] = t["id"]
                g["texTarget"] = t.get("target") or "block"
                g["texSource"] = t.get("source") or "authored"
        except Exception:
            pass
        return out


    # ------------------------------------------------------------------
    # (2026.12.20-7) THE NAMED MISSING-DEPENDENCY WARNINGS + the partial
    # bank payload. The operator's list of what a bank references that the
    # batch did not ship: showcase models/sockets/anims, field attractor
    # sockets, flipbook sheets. Every one is NAMED here - the client renders
    # safe fallbacks and pushes these rows into the error center, so the
    # preview never crashes and never silently pretends the dependency
    # existed.
    # ------------------------------------------------------------------
    _BUILTIN_SHEETS = ("steam_puff_4x4", "smoke_column_4x4")

    def _bank_missing_warnings(self, result) -> list:
        """[{kind, name, effect, fix}] for everything a bank references
        that the workspace does not have. Sheets name the procedural
        fallback; sockets name the showcase host they were looked up on."""
        rows = []
        try:
            doc = getattr(result, "doc", None)
            if doc is None:
                return rows
            tex_names = set()
            try:
                tex_names = {t.get("name") for t in self.list_textures()}
            except Exception:
                pass
            warned = set()
            for nm, sp in (getattr(doc, "effects", None) or {}).items():
                sheet = (sp.get("render") or {}).get("sheet") or ""
                if sheet and sheet not in tex_names:
                    key = ("sheet", sheet)
                    if key not in warned:
                        warned.add(key)
                        builtin = sheet in self._BUILTIN_SHEETS
                        rows.append({
                            "kind": ("flipbook sheet (procedural builtin)"
                                     if builtin else "flipbook sheet"),
                            "name": sheet, "effect": nm,
                            "fix": ("the preview plays the BUILT-IN procedural "
                                    "flipbook for '" + str(sheet) + "' - real "
                                    "authored frames will look better. Author the "
                                    "sheet as a texture asset named '" + str(sheet) + "'"
                                    if builtin else
                                    "the preview falls back to the procedural "
                                    "smoke flipbook; author the sheet as a texture "
                                    "asset named '" + str(sheet) + "' for the real frames")})
                at = ((sp.get("field") or {}).get("attract") or {}).get("at") or ""
                if at and re.match(r"^[a-z][a-z0-9_]*$", str(at)):
                    key = ("socket", at)
                    if key not in warned:
                        warned.add(key)
                        rows.append({
                            "kind": "field socket", "name": at, "effect": nm,
                            "fix": "the attractor pins to the effect origin when "
                                   "the showcase host has no socket '" + str(at) + "'"})
                for a in (sp.get("at_fires") or []):
                    at2 = a.get("at") or ""
                    if at2 and re.match(r"^[a-z][a-z0-9_]*$", str(at2)):
                        key = ("socket", at2)
                        if key not in warned:
                            warned.add(key)
                            rows.append({
                                "kind": "fire socket", "name": at2, "effect": nm,
                                "fix": "the child effect fires at the parent origin "
                                       "when socket '" + str(at2) + "' is missing"})
            for row in rows:
                row["severity"] = "warning"
        except Exception:
            pass
        return rows

    def _bank_partial_payload(self, result, _libs, project_id: str) -> dict:
        """The bank payload for a document that PARSED but did not compile.

        ok:true so the viewport runs; `compileErrors` carries the first
        twelve {line, code, message, fix} rows (the error center shows the
        full set from the commit's params.diagnostics), `partial: true`
        tells the client to badge the stage. Nothing is fabricated: every
        row is a real parsed effect/cue from the same doc that failed.
        """
        try:
            if getattr(result, "kind", "") == "sfx":
                from designbridge import sfx_resolved
                from studio.sfxgen import sfx_wav_duration
                from studio.soundbank import group_payload as sfx_group_payload
                from studio.vfx2 import cue_json, cue_seconds
                cues = []
                for nm, c in (getattr(result.doc, "cues", None) or {}).items():
                    sj = cue_json(c)
                    if sj:
                        cues.append({"name": nm, "gen": "v2", "voice": "v2",
                                     "def": None, "spec": sj,
                                     "seconds": cue_seconds(c)})
                for nm, d in (getattr(result.doc, "sfx", None) or {}).items():
                    r = sfx_resolved(d)
                    cues.append({"name": nm, "gen": "v1", "voice": r.get("voice"),
                                 "def": r, "spec": None,
                                 "seconds": sfx_wav_duration(r)})
                if not cues:
                    return {}
                cues.sort(key=lambda c: c["name"])
                out = {"ok": True, "kind": "sfx", "triangles": 0,
                       "schema": "strata.sfx.payload/2", "partial": True,
                       "cues": cues,
                       "notes": list(getattr(result.doc, "notes", []) or []),
                       "bank": getattr(result.doc, "name", "") or ""}
                groups = sfx_group_payload(result.doc)
                if groups:
                    out["groups"] = groups
                out.update(self._showcase_payload(result.doc, _libs))
                out["compileErrors"] = self._result_error_rows(result)
                out["missing"] = []
                return out
            from designbridge import fx_resolved
            from studio.vfxbank import group_payload as vfx_group_payload
            from studio.vfx2 import spec_json, effect_seconds
            effects = []
            for nm, sp in (getattr(result.doc, "effects", None) or {}).items():
                sj = spec_json(sp)
                if sj:
                    effects.append({"name": nm, "gen": "v2",
                                    "shape": (sp.get("render") or {}).get("kind")
                                             or "billboard",
                                    "def": None, "spec": sj,
                                    "seconds": effect_seconds(sp)})
            for nm, d in (getattr(result.doc, "fx", None) or {}).items():
                r = fx_resolved(d)
                effects.append({"name": nm, "gen": "v1", "shape": r.get("kind"),
                                "def": r, "spec": None,
                                "seconds": round(float(r.get("life") or 0.4), 3)})
            if not effects:
                return {}
            effects.sort(key=lambda e: e["name"])
            out = {"ok": True, "kind": "vfx", "triangles": 0,
                   "schema": "strata.vfx.payload/2", "partial": True,
                   "effects": effects,
                   "notes": list(getattr(result.doc, "notes", []) or []),
                   "bank": getattr(result.doc, "name", "") or ""}
            groups = vfx_group_payload(result.doc)
            if groups:
                out["groups"] = groups
            out.update(self._showcase_payload(result.doc, _libs))
            out["compileErrors"] = self._result_error_rows(result)
            out["missing"] = self._bank_missing_warnings(result)
            return out
        except Exception:
            return {}

    @staticmethod
    def _result_error_rows(result, limit: int = 12) -> list:
        rows = []
        for chan, src in (("syntax", getattr(result, "syntax_errors", None) or []),
                          ("system", getattr(result, "system_errors", None) or [])):
            for d in src:
                if isinstance(d, (list, tuple)) and len(d) >= 5:
                    rows.append({"severity": "error", "channel": chan,
                                 "line": int(d[1] or 0), "code": str(d[4]),
                                 "message": str(d[2])[:300], "fix": str(d[3])[:300]})
                if len(rows) >= limit:
                    return rows
        return rows



    def preview_png(self, project_id: str, commit_id: str, face: str = "") -> bytes | None:
        """designbridge's own rendered preview for this revision, cached.

        The render used to run again on every request, so a texture's tree
        card re-rasterised its preview each time the list redrew. The file is
        deterministic for a given revision, so it is rendered once and read
        thereafter.

        (2026.12.15-4) face=up|side|down serves ONE face tile of a faces
        texture, cached as preview_<face>.png; a faceless texture, or a
        face the document does not declare, returns None (404 upstream)."""
        commit = self._commit_row(project_id, commit_id)
        try:
            face = (face or "").strip().lower()
            cdir = self.projects_dir / project_id / "commits" / commit["id"] / "preview"
            fname = f"preview_{face}.png" if face else "preview.png"
            f = cdir / fname
            if f.exists():
                return f.read_bytes()
            result = compile_source(commit["dsl"], report=False)
            if face:
                declared = getattr(getattr(result, "doc", None), "faces", None) or {}
                if face not in declared:
                    return None
                img = db_core.paint_face(result.doc, face)
                cdir.mkdir(parents=True, exist_ok=True)
                img.scale_nn(12).save_png(str(f))
            else:
                # (2026.12.21-2) same evidence-not-reward door as
                # thumbnail_bytes: a failing revision still shows what
                # its document actually built (preview_any returns None
                # when there is nothing to draw), so the texture HUD and
                # the texture picker never go faceless for an error the
                # report can name.
                cdir.mkdir(parents=True, exist_ok=True)
                db_core.preview_any(result.kind, result.doc, str(f))
            return f.read_bytes() if f.exists() else None
        except Exception:
            return None



    def build_repo_zip(self, project_id: str) -> tuple[bytes, str, str]:
        boot = self.get_bootstrap_state()
        proj = boot["projects"].get(project_id)
        if not proj:
            raise ValueError("Project not found")
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(f"{project_id}/manifest.json", json.dumps(proj, indent=2))
            # (2026.12.23-7) THE SEQUENCES RIDE THE HANDOFF. The operator's
            # words: the sequential animations have to be "SAVED PROPERLY"
            # and be "PART OF THE MODEL THING" - and a repo.zip, the way
            # one workspace hands an asset to another, shipped the
            # manifest, the chat and every revision while DROPPING the
            # asset's meta: the anim_combos sequences, the block plan,
            # every per-asset key, so the asset arrived unable to do what
            # it was made to do. The bootstrap above is the SLIM one
            # (counts only - bloat law, and the zip's manifest.json stays
            # exactly the shape the UI consumes), so the rows are fetched
            # directly through _project_meta, the single-asset twin of
            # the bootstrap's own grouped read. The file is written even
            # when the asset has no meta: {} is the honest receipt
            # ("none"), where a missing file only says "this build never
            # looked".
            zf.writestr(f"{project_id}/asset_meta.json",
                        json.dumps(self._project_meta(project_id), indent=2))
            zf.writestr(f"{project_id}/chat_history.json", json.dumps(proj.get("chatHistory", []), indent=2))
            for cm in proj["commits"]:
                cbase = f"{project_id}/commits/{cm['tag']}_{cm['id']}"
                zf.writestr(f"{cbase}/source.db", cm["dsl"])
                zf.writestr(f"{cbase}/report.txt", cm["report"])
                # Real exports per revision. A revision that never compiled
                # contributes a note instead of a fabricated mesh.
                try:
                    for name, blob in self.real_exports(project_id, cm).items():
                        zf.writestr(f"{cbase}/{name}", blob)
                except Exception as exc:
                    zf.writestr(f"{cbase}/NO_EXPORT.txt", f"{exc}\n")
                thumb = self.get_thumbnail_bytes(project_id, cm["id"])
                if thumb:
                    zf.writestr(f"{cbase}/viewport.png", thumb)
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        safe = "".join(ch if (ch.isalnum() or ch in "-_") else "-"
                       for ch in str(proj.get("name") or project_id))
        return (buf.getvalue(), "application/zip",
                f"{safe.strip('-')}_full-repo_{stamp}.zip")



    # ------------------------------------------------------------------
    # OPTIONAL DIRECT LLM RELAY (OpenAI-Compatible / Ollama / Gemini)
    # ------------------------------------------------------------------
    def run_direct_llm(self, prompt_text: str) -> dict:
        settings = self.get_settings()
        provider = (settings.get("llmProvider") or "ollama").lower()
        endpoint = (settings.get("llmEndpoint") or "").strip()
        model = (settings.get("llmModel") or "").strip()
        # (2026.12.17-2) THE KEY COMES FROM THE VAULT. The plaintext
        # llmApiKey setting is scrubbed on first vault open (migrated
        # into the encrypted store), so the vault is the one place the
        # relay looks; the legacy field stays only as a fallback for a
        # workspace restored from a very old backup.
        api_key = ""
        try:
            from studio.vault import open_vault
            api_key = open_vault(self).get(f"llm:{provider}") or ""
        except Exception:
            pass
        if not api_key:
            api_key = (settings.get("llmApiKey") or "").strip()

        if not endpoint:
            raise ValueError("LLM endpoint URL is not configured in Studio Settings.")

        headers = {"Content-Type": "application/json"}
        if provider == "gemini":
            url = endpoint
            if "{model}" in url:
                url = url.replace("{model}", model or "gemini-2.5-flash")
            if api_key and "key=" not in url:
                sep = "&" if "?" in url else "?"
                url = f"{url}{sep}key={api_key}"
            body = json.dumps({"contents": [{"parts": [{"text": prompt_text}]}]}).encode("utf-8")
        else:
            url = endpoint
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"
            body = json.dumps({
                "model": model or "gpt-4o-mini",
                "messages": [
                    {"role": "system", "content": "You are a precision CAD DSL generator. Return valid <<<DESIGN ...>>> blocks."},
                    {"role": "user", "content": prompt_text},
                ],
                "temperature": 0.35,
            }).encode("utf-8")

        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")[:400]
            raise ValueError(f"LLM HTTP {exc.code}: {err_body}")
        except Exception as exc:
            raise ValueError(f"LLM connection failed: {exc}")

        if provider == "gemini":
            try:
                text = data["candidates"][0]["content"]["parts"][0]["text"]
            except Exception:
                text = json.dumps(data)
        else:
            try:
                text = data["choices"][0]["message"]["content"]
            except Exception:
                text = data.get("response") or json.dumps(data)

        return {"ok": True, "rawAiResponse": text}
