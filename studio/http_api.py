"""HTTP routing and static file serving

Split from the original single-file studio_server.py; the code is unchanged,
only reorganised. See studio/README_STUDIO.md for the module map.
"""

import argparse
import base64
import datetime
import gzip
import time as _time_mod
import hashlib
import io
import json
import os
import re
import secrets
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

from studio.blockshape import blockshape_report
from studio.compile_bridge import HAS_DESIGNBRIDGE, compile_source
from studio.extract import extract_json, extract_json_block, extract_zone_lines, merge_zones
from studio.guides import BRIEF_GUIDE, LIGHTING_GUIDE, STYLE_SPEC_PROMPT, SYSTEM_CONTEXT
from studio.prompts import (blockplan_prompt, build_batch_prompt,
                          build_engineered_prompt,
                          folders_block, jsonpick_prompt, style_spec_to_lock,
                          zones_prompt)
from studio.prompts_batch import blockshapes_prompt, slotmap_prompt_batch
from studio.roles import role_prompt, roles_list
from studio.runbook import plan_prompt_manifest, plan_runbook, runbook_prompt
from studio.selfcheck import eyes_sheet_png, run_selfcheck, selfcheck_report_text
from studio.perf import PerfRecorder
from studio.sessionloop import session_context_prompt
from studio.settings_ai import (settings_ai_apply, settings_ai_json,
                                apply_provider_patch, mcp_info,
                                providers_view, test_provider)
from studio.storage import StudioStorage



# The bundle root: the directory that holds studio_server.py,
# designbridge.py and the ui/ folder. http_api.py lives one level
# down inside studio/, so its own parent is the root.
SCRIPT_DIR = Path(__file__).resolve().parent.parent

# One identity for the whole bundle. Bumped on every delivery; the UI
# shows it in the header (#build-stamp) and /api/health reports it, so
# "which build is running?" always has a one-glance answer. Keep it in
# sync with the stamp in ui/index.html when you bump it.
BUILD_ID = "2026.12.25-10"


def _derive_task_group_id(title: str = "") -> str:
    """(2026.12.23-6) A readable, PER-CALL-UNIQUE taskGroupId for a plan or
    session that arrived without one.

    The old derivation, slug(title)-YYYY-MM-DD, collided the moment two
    projects started on the same day - two DIFFERENT tasks then reopened
    the same session row and their rounds merged into one timeline (the
    "all JSON plans combine into ONE session" bug). The suffix makes a
    collision need the same title, the same day AND the same 16-bit
    draw; the day keeps it readable and sortable in the session list.
    """
    base = re.sub(r"[^a-z0-9]+", "-",
                  str(title or "").lower()).strip("-")[:40]
    base = base or "task"
    return (f"{base}-{datetime.date.today().isoformat()}"
            f"-{secrets.token_hex(2)}")



# Studio HTML filenames to try, in order. The first two are the layouts this
# repository has shipped with; the last two are legacy names.
UI_CANDIDATES = (
    # The split UI: layout in ui/index.html, styles in ui/css/, app code in
    # the ordered ui/js/*.js chain. The older single-file layouts still work
    # so an operator's custom build keeps loading.
    "ui/index.html",
    "index.html",
    "static/index.html",
    "designbridge_studio-v2.html",
    "designbridge_studio.html",
)



def resolve_ui_path(value=None, required=True):
    """Locate the Studio HTML file.

    Relative paths are checked against the current directory first and then
    against the directory holding studio_server.py, so the server starts the
    same way from the repository root, from elsewhere, or from an IDE. When no
    path is given, the usual filenames are searched in both places.
    """
    roots = list(dict.fromkeys((Path.cwd().resolve(), SCRIPT_DIR)))

    if value:
        candidate = Path(value).expanduser()
        search = [candidate] if candidate.is_absolute() else [root / candidate for root in roots]
        for path in search:
            if path.is_file():
                return path.resolve()
        if required:
            looked = "\n  ".join(str(p) for p in search)
            raise FileNotFoundError(f"Studio HTML file not found. Looked at:\n  {looked}\nPass --ui <path> to point at it.")
        return search[0]

    for name in UI_CANDIDATES:
        for root in roots:
            path = root / name
            if path.is_file():
                return path.resolve()
    if required:
        looked = "\n  ".join(str(root / name) for name in UI_CANDIDATES for root in roots)
        raise FileNotFoundError(
            "Studio HTML file not found next to studio_server.py.\nLooked at:\n  "
            + looked
            + "\nPass --ui <path> to point at it."
        )
    return SCRIPT_DIR / UI_CANDIDATES[0]


# ---------------------------------------------------------------------- query
# The read side of the API, as GET. Everything the studio knows can be
# asked for without changing anything: the asset list, the folder
# arrangement, one asset's slots, the locks, the textures, the scenes.
# Designed for AI agents and curl alike - a GET is a question, a POST is
# an action, and the two never meet on one route.
def query_state(storage: StudioStorage, params: dict) -> dict:
    """Answer a state query from real storage. params is the parsed query
    string (values may be lists, as urllib.parse.parse_qs produces) or a
    plain dict: what, name, folder, track, q (a JSON query for agents),
    limit, offset, search.

    PAGINATION. A library with thousands of assets used to arrive as one
    unbounded reply: the UI read all of it, the prompts pasted all of it,
    and a clipboard copy of it failed. The assets answer is a page now:
    limit (default 100, max 500), offset, search (a substring of the name),
    and the reply carries total + next so a caller can walk the whole
    library in bounded pieces - or ask for the one page it needs."""
    def one(key, default=""):
        v = params.get(key)
        if isinstance(v, list):
            return str(v[0]) if v else default
        return str(v if v is not None else default)

    def _int(key, default, lo, hi):
        try:
            return max(lo, min(hi, int(one(key, str(default)))))
        except Exception:
            return default

    what = one("what", "assets").strip().lower()
    name = one("name").strip()
    folder = one("folder").strip().rstrip("/")
    track = one("track").strip().lower()
    after = one("after").strip()      # 2026-12-01 or full ISO stamp
    before = one("before").strip()
    day = one("day").strip()          # one specific date
    order = one("order", "").strip().lower()   # newest | oldest
    search = one("search", one("q_name", "")).strip()   # substring of the name
    limit = _int("limit", 100, 1, 500)
    offset = _int("offset", 0, 0, 10_000_000)
    # (2026.12.16-7) THE TEMPORAL OPERATORS. "select and export everything
    # I built in the past 3 days" needs more than after/before spelled
    # out: modified_within_days / created_within_days compute the cutoff,
    # date_from / date_to are after/before's clearer names, depth makes
    # folder mean "this folder and N levels under it", kind accepts a
    # list, and sort_by=updated_at_desc orders by the freshest touch.
    import datetime as _dt
    date_from = one("date_from").strip() or one("dateFrom").strip()
    date_to = one("date_to").strip() or one("dateTo").strip()
    if date_from and not after:
        after = date_from
    if date_to and not before:
        before = date_to
    def _days_cutoff(v):
        try:
            n = int(v)
        except (TypeError, ValueError):
            return ""
        return (_dt.date.today() - _dt.timedelta(days=n)).isoformat()
    mwd = one("modified_within_days") or one("modifiedWithinDays")
    cwd = one("created_within_days") or one("createdWithinDays")
    if mwd:
        after = _days_cutoff(mwd) or after
    if cwd:
        day_from = _days_cutoff(cwd)
        # created_within_days filters on the CREATED stamp; the asset row
        # filter below reads it through _created_ok.
        after = day_from or after
    depth = one("depth")
    try:
        depth = max(0, min(99, int(depth))) if str(depth).strip() else 99
    except (TypeError, ValueError):
        depth = 99
    kind_q = one("kind") or one("kinds")
    kinds = [k.strip().lower() for k in str(kind_q or "").split(",") if k.strip()]
    if track and track != "any" and not kinds:
        kinds = [track]
    sort_by = one("sort_by") or one("sortBy") or ""
    if not order and sort_by:
        order = "newest" if "desc" in sort_by else ("oldest" if "asc" in sort_by else order)

    # An agent may send the whole question as one JSON blob:
    #   /api/query?q={"what":"assets","folder":"mobs","limit":50}
    raw_q = one("q").strip()
    if raw_q.startswith("{"):
        try:
            blob = json.loads(raw_q)
            if isinstance(blob, dict):
                what = str(blob.get("what") or what).lower()
                name = str(blob.get("name") or name)
                folder = str(blob.get("folder") or folder).rstrip("/")
                track = str(blob.get("track") or track).lower()
                after = str(blob.get("after") or after)
                before = str(blob.get("before") or before)
                day = str(blob.get("day") or day)
                order = str(blob.get("order") or order).lower()
                search = str(blob.get("search") or search).strip()
                limit = max(1, min(500, int(blob.get("limit") or limit)))
                offset = max(0, int(blob.get("offset") or 0))
                # (2026.12.16-7) the temporal operators ride the JSON blob
                # too - the AI's one-blob questions work both verbs.
                if blob.get("date_from") and not after:
                    after = str(blob.get("date_from"))
                if blob.get("date_to") and not before:
                    before = str(blob.get("date_to"))
                mwd = blob.get("modified_within_days") or blob.get("modifiedWithinDays")
                if mwd:
                    after = _days_cutoff(mwd) or after
                if blob.get("depth") is not None:
                    try:
                        depth = max(0, min(99, int(blob.get("depth"))))
                    except (TypeError, ValueError):
                        depth = 99
                kb = blob.get("kind") or blob.get("kinds")
                if kb:
                    kinds = [str(k).strip().lower() for k in
                             (kb if isinstance(kb, (list, tuple)) else str(kb).split(","))
                             if str(k).strip()]
                sb = blob.get("sort_by") or blob.get("sortBy")
                if sb and not order:
                    order = "newest" if "desc" in str(sb) else ("oldest" if "asc" in str(sb) else order)
        except Exception:
            pass

    def _date_ok(stamp):
        """Does a created/updated stamp pass the date filters?"""
        if not stamp:
            return not (after or before or day)
        d = str(stamp)[:10]
        if day and d != day:
            return False
        if after and d < after[:10]:
            return False
        if before and d > before[:10]:
            return False
        return True

    boot = storage.get_bootstrap_state()
    projects = boot.get("projects") or {}

    def _asset_row(pid, p):
        head = (p.get("commits") or [{}])[-1] if isinstance(p.get("commits"), list) else {}
        return {
            "id": pid, "name": p.get("name") or pid,
            "folder": p.get("folder") or "", "track": p.get("track") or "auto",
            "head": p.get("headCommitId") or "",
            # (2026.12.23-7) the bootstrap key is updatedAt - "updated"
            # never existed, so the assets reply always carried an empty
            # date column. Read the real stamp, keep the old name as a
            # fallback for any payload that ever carried it.
            "updated": p.get("updatedAt") or p.get("updated") or "",
            "created": p.get("createdAt") or "",
        }

    out = {"ok": True, "what": what, "build": BUILD_ID}

    if what in ("assets", "list", "items"):
        rows = []
        for pid, p in projects.items():
            r = _asset_row(pid, p)
            if folder:
                in_f = (r["folder"] == folder
                        or r["folder"].startswith(folder + "/"))
                if not in_f:
                    continue
                # (2026.12.16-7) depth=N: only N levels UNDER the folder
                # (0 = the folder itself, no subfolders).
                if r["folder"] != folder and depth < 99:
                    rest = r["folder"][len(folder) + 1:] if r["folder"].startswith(folder + "/") else ""
                    if rest.count("/") + 1 > depth:
                        continue
            # (2026.12.16-7) AUTO always passes a kind filter: an AUTO
            # asset's real track lives in its document, not its row, and
            # excluding it here would hide most of a batch-filed library
            # from "kind": ["model", "vfx"] questions.
            if kinds and r["track"].lower() not in kinds and r["track"].lower() != "auto":
                continue
            if name and name.lower() not in r["name"].lower():
                continue
            if search and search.lower() not in r["name"].lower():
                continue
            # Date selection: created stamps answer "what did I make
            # that day"; updated stamps answer "what is fresh right now".
            stamp = r["created"] if (day or cwd) else (r["updated"] or r["created"])
            if not _date_ok(stamp):
                continue
            rows.append(r)
        if order in ("newest", "oldest"):
            # (2026.12.16-7) sort_by=updated_at_desc orders by the FRESH
            # touch; the default newest/oldest stays on creation order.
            key = (lambda r: (r.get("updated") or r.get("created") or "")
                   if sort_by else (lambda r: (r.get("created") or "")))
            rows.sort(key=key, reverse=(order == "newest"))
        else:
            rows.sort(key=lambda r: (r["folder"], r["name"].lower()))
        total = len(rows)
        page = rows[offset:offset + limit]
        out["assets"] = page
        out["total"] = total
        out["count"] = len(page)
        out["limit"] = limit
        out["offset"] = offset
        out["returned"] = f"{offset + 1}-{offset + len(page)} of {total}"
        if offset + len(page) < total:
            out["next"] = f"/api/query?what=assets&limit={limit}&offset={offset + len(page)}"
            for extra_k, extra_v in (("folder", folder), ("search", search),
                                     ("track", track), ("after", after),
                                     ("before", before), ("order", order)):
                if extra_v:
                    out["next"] += f"&{extra_k}={extra_v}"
        else:
            out["next"] = None
        out["filters"] = {k: v for k, v in (("after", after), ("before", before),
                                             ("day", day), ("order", order),
                                             ("search", search),
                                             ("depth", depth if folder else None),
                                             ("kinds", ",".join(kinds) if kinds else None),
                                             ("sort_by", sort_by or None)) if v}

    elif what in ("catalog", "summary"):
        # The library at a glance: counts, not names. This is the compact
        # form that rides prompts - a model that needs the names asks for
        # the page it wants instead of being handed thousands of lines.
        by_track, by_folder, newest = {}, {}, ""
        for pid, p in projects.items():
            r = _asset_row(pid, p)
            by_track[r["track"]] = by_track.get(r["track"], 0) + 1
            fp = r["folder"] or "(unfiled)"
            by_folder[fp] = by_folder.get(fp, 0) + 1
            newest = max(newest, r["updated"] or r["created"] or "")
        out["total"] = len(projects)
        out["tracks"] = by_track
        out["folders"] = [
            {"path": k, "count": v}
            for k, v in sorted(by_folder.items(), key=lambda kv: (-kv[1], kv[0]))
        ]
        out["newest"] = newest
        out["howto"] = (
            "Page the names with /api/query?what=assets&limit=100&offset=0"
            " (folder=, search=, track=, order=newest all narrow it);"
            " MCP tool list_assets takes the same arguments."
        )

    elif what in ("tree", "folders", "arrangement", "placement"):
        # The folder arrangement: every folder with the assets inside it,
        # so an agent can see where things live before it moves anything.
        tree = {}
        for pid, p in projects.items():
            f = p.get("folder") or ""
            tree.setdefault(f, []).append(_asset_row(pid, p))
        for f in (storage.list_folders() or []):
            path = f.get("path") if isinstance(f, dict) else str(f)
            tree.setdefault(path, [])
        out["folders"] = sorted(tree.keys())
        out["tree"] = {k: sorted(v, key=lambda r: r["name"].lower())
                       for k, v in sorted(tree.items())}

    elif what in ("asset", "one", "detail"):
        if not name:
            return {"ok": False, "error": 'Pass ?name=<asset name> (or its id)'}
        hit = None
        for pid, p in projects.items():
            if (p.get("name") or "").lower() == name.lower() or pid == name:
                hit = (pid, p)
                break
        if not hit:
            for pid, p in projects.items():
                if name.lower() in (p.get("name") or "").lower():
                    hit = (pid, p)
                    break
        if not hit:
            return {"ok": False, "error": f"No asset matching {name!r}",
                    "exists": False}
        pid, p = hit
        out["asset"] = _asset_row(pid, p)
        out["exists"] = True
        try:
            out["slots"] = storage.asset_slots(pid)
        except Exception:
            out["slots"] = {"ok": False}
        try:
            out["animLock"] = storage.resolved_anim_lock(pid)
        except Exception:
            pass
        try:
            out["provenance"] = storage.get_meta(pid, "provenance") or []
        except Exception:
            out["provenance"] = []

    elif what in ("textures",):
        rows = storage.usable_textures()
        if name:
            rows = [t for t in rows if name.lower() in t.get("name", "").lower()]
        out["textures"] = rows

    elif what in ("locks", "style", "locks"):
        out["styleLocks"] = storage.list_locks()
        out["animLocks"] = [s for s in storage.list_scope_settings()
                            if s.get("key") == "anim_lock"]
        out["scopes"] = storage.list_scope_settings()

    elif what in ("scenes", "scene", "placements"):
        out["scenes"] = storage.list_scenes()

    elif what in ("worlds", "world"):
        out["worlds"] = storage.list_worlds()
        if name:
            try:
                out["world"] = storage.load_world({"name": name}).get("world")
            except Exception as exc:
                out["world"] = None
                out["error"] = str(exc)

    elif what in ("stats", "statistics"):
        from studio.stats import studio_stats
        out["stats"] = studio_stats(storage)

    elif what in ("sources", "provenance"):
        out.update(storage.sources_overview())

    elif what in ("automation", "history", "automation-history"):
        try:
            limit = int(one("limit", "60"))
        except Exception:
            limit = 60
        out.update(storage.list_automation(limit=limit))

    else:
        return {"ok": False,
                "error": f"Unknown what={what!r}. Use: assets, tree, asset,"
                         " textures, locks, scenes, worlds, sources, automation,"
                         " stats, catalog."}
    return out



def _perf_of(storage) -> "PerfRecorder":
    """The workspace's flight recorder, one per storage instance."""
    rec = getattr(storage, "_perf_recorder", None)
    if rec is None:
        rec = storage._perf_recorder = PerfRecorder(storage.root)
    return rec


def make_handler(storage: StudioStorage, html_path: Path):

    # ===================================================================
    # EXPORT JOBS (2026.12.5-1) — a download that shows its work.
    # A 300-asset zip takes real seconds to build, and until now the
    # only honest thing the UI could show was "ZIPPING…" over a busy
    # bar. The job registry below builds the SAME zip on a worker thread
    # while the operator watches a count that moves — done/total, the
    # current asset, bytes as they land — and can cancel. Small exports
    # (< 8 assets) keep the direct one-request route: the job machinery
    # would be slower than the work it measures.
    # ===================================================================
    import threading
    import time as _time

    class ExportCancelled(Exception):
        """Raised inside the build by the progress callback on cancel."""

    _export_jobs = {}
    _export_lock = threading.Lock()
    _EXPORT_TTL = 600          # a finished job's bytes live 10 minutes

    # (2026.12.21-5) THE LIVE RUN JOBS - one per apply that asked for
    # live:true. The runner polls /api/runbook/live and paints the step
    # rows as each finishes; the full apply result waits on the job until
    # the final poll absorbs it.
    _RUNBOOK_JOBS = {}
    _runbook_lock = threading.Lock()

    def _prune_export_jobs():
        now = _time.time()
        with _export_lock:
            for jid in [k for k, j in _export_jobs.items()
                        if j["done"] and now - j["finished_at"] > _EXPORT_TTL]:
                del _export_jobs[jid]

    def _start_export_job(ids, fmt, scope, cids, name):
        _prune_export_jobs()
        with _export_lock:
            running = sum(1 for j in _export_jobs.values()
                          if not j["done"] and not j["failed"])
            if running >= 2:
                raise ValueError("an export is already running - let it finish "
                                 "or cancel it before starting another")
            jid = "xj" + uuid.uuid4().hex[:8]
            job = {"done": False, "failed": False, "error": "",
                   "total": 0, "done_n": 0, "current": "",
                   "bytes": None, "fname": "", "cancel": False,
                   "finished_at": 0.0, "started_at": _time.time()}
            _export_jobs[jid] = job

        def _progress(done_n, total, label):
            job["done_n"], job["total"], job["current"] = done_n, total, label
            if job["cancel"]:
                raise ExportCancelled("cancelled by the operator")

        def _run():
            try:
                data, ctype, fname = storage.build_bulk_zip(
                    ids, fmt, scope, cids, name, progress=_progress)
                # THE MIRROR (2026.12.5-2): when an export folder is set,
                # every finished zip also lands on disk there - the download
                # and the archive are the same bytes.
                try:
                    job["mirror"] = storage.mirror_export_bytes(fname, data)
                except Exception:
                    pass
                with _export_lock:
                    job["bytes"], job["fname"] = data, fname
                    job["done"] = True
                    job["finished_at"] = _time.time()
            except ExportCancelled as exc:
                with _export_lock:
                    job["failed"] = True
                    job["error"] = str(exc)
                    job["done"] = True
                    job["finished_at"] = _time.time()
            except Exception as exc:
                with _export_lock:
                    job["failed"] = True
                    job["error"] = str(exc)
                    job["done"] = True
                    job["finished_at"] = _time.time()

        threading.Thread(target=_run, name=f"export-{jid}", daemon=True).start()
        return jid

    # ===================================================================
    # INTAKE JOBS (2026.12.6-1) — an import that shows its work.
    # "batch importing models and stuff... it renders them one by one, it
    #  should show what the progress is - which model are we at right now?"
    # A 12-document paste compiles for real seconds with the busy bar
    # saying nothing but "COMPILING…". The same job shape as the exports:
    # a worker thread runs storage.intake_documents with a progress
    # callback, the status route reports done_n / total / the current
    # document's name, and the finished job carries the same boot payload
    # the direct route returns (intake rows, needsDecision included - the
    # duplicate-name dialog works exactly as before). Direct intakes
    # keep the one-request route; only real batches go through the job.
    # ===================================================================
    _intake_jobs = {}
    _intake_lock = threading.Lock()
    _INTAKE_TTL = 600

    def _prune_intake_jobs():
        now = _time.time()
        with _intake_lock:
            for jid in [k for k, j in _intake_jobs.items()
                        if j["done"] and now - j["finished_at"] > _INTAKE_TTL]:
                del _intake_jobs[jid]

    def _start_intake_job(payload):
        _prune_intake_jobs()
        with _intake_lock:
            running = sum(1 for j in _intake_jobs.values()
                          if not j["done"] and not j["failed"])
            if running >= 2:
                raise ValueError("an intake is already running - let it "
                                 "finish before pasting another")
            jid = "ij" + uuid.uuid4().hex[:8]
            job = {"done": False, "failed": False, "error": "",
                   "total": 0, "done_n": 0, "current": "",
                   "result": None, "finished_at": 0.0,
                   "started_at": _time.time()}
            _intake_jobs[jid] = job

        def _progress(done_n, total, label):
            job["done_n"], job["total"], job["current"] = done_n, total, label

        def _run():
            try:
                result = storage.intake_documents(payload, progress=_progress)
                with _intake_lock:
                    job["result"] = result
                    job["done"] = True
                    job["finished_at"] = _time.time()
            except Exception as exc:
                with _intake_lock:
                    job["failed"] = True
                    job["error"] = str(exc)
                    job["done"] = True
                    job["finished_at"] = _time.time()

        threading.Thread(target=_run, name=f"intake-{jid}", daemon=True).start()
        return jid


    class StudioHandler(BaseHTTPRequestHandler):
        # Content types that are worth gzipping. Mesh payloads, bootstrap
        # JSON and the UI files are all text; on a localhost link the win is
        # not bandwidth but parse-and-copy time on big libraries, where the
        # uncompressed bootstrap ran past a megabyte.
        _COMPRESSIBLE = ("application/json", "text/", "application/javascript",
                         "image/svg+xml")

        # (2026.12.5-1) A client that hangs up mid-reply (a closed tab, an
        # aborted fetch, a page refresh) is not a server error, but every
        # write to a dead socket raises - and the POST error handler then
        # tried to ANSWER the failure by writing again, doubling the
        # BrokenPipeError traceback spam on the console. The whole write,
        # headers and body, is one quiet guard: mark the connection closed
        # and return; there is nobody left to tell. ConnectionError covers
        # BrokenPipeError, ConnectionResetError and ConnectionAbortedError.
        def _send_bytes(self, body: bytes, ctype: str, code: int = 200, extra_headers: dict = None):
            head_only = getattr(self, "_head_only", False)
            try:
                # ETag: same bytes, same tag. Static files and mesh payloads are
                # stable, so a reload revalidates with If-None-Match and gets a
                # 304 instead of the whole body again.
                etag = '"' + hashlib.sha1(body).hexdigest()[:20] + '"'
                if (code == 200 and extra_headers and extra_headers.get("ETag-able", True)
                        and self.headers.get("If-None-Match") == etag):
                    self.send_response(304)
                    self.send_header("ETag", etag)
                    self.send_header("Access-Control-Allow-Origin", "*")
                    self.end_headers()
                    return
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("ETag", etag)
                if extra_headers:
                    for k, v in extra_headers.items():
                        if k != "ETag-able":
                            self.send_header(k, v)
                # Gzip anything textual over 1 KB when the client accepts it.
                payload = body
                if (len(body) > 1024 and code not in (204, 304)
                        and any(ctype.startswith(t) or ctype == t for t in self._COMPRESSIBLE)
                        and "gzip" in (self.headers.get("Accept-Encoding") or "")):
                    try:
                        zipped = gzip.compress(body, compresslevel=6)
                        if len(zipped) < len(body):
                            payload = zipped
                            self.send_header("Content-Encoding", "gzip")
                            self.send_header("Vary", "Accept-Encoding")
                    except Exception:
                        payload = body
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                if not head_only and payload:
                    self.wfile.write(payload)
            except ConnectionError:
                self.close_connection = True
            except OSError as exc:
                # errno 32 (EPIPE), 104 (ECONNRESET), 103 (ECONNABORTED) and
                # friends arrive as plain OSError on some stacks; a write to
                # a dead socket is never worth a traceback either.
                if getattr(exc, "errno", None) in (32, 103, 104, 110):
                    self.close_connection = True
                else:
                    raise
            finally:
                # (2026.12.21-1) THE PERFORMANCE HOOK. One sample per
                # /api/ response: the handler's wall milliseconds and the
                # payload bytes, keyed by the API op - the numbers the
                # perf recorder aggregates (mean/p50/p95 per op) when a
                # recording is on. Costs a dict lookup when off.
                try:
                    if getattr(self, "_perf_t0", None) is not None:
                        path_ = urlparse(self.path).path
                        if path_.startswith("/api/"):
                            _perf_of(storage).record(
                                path_, (_time_mod.perf_counter() - self._perf_t0) * 1000.0,
                                nbytes=len(payload) if isinstance(payload, bytes) else 0,
                                status=code)
                except Exception:
                    pass

        def _send_json(self, obj: dict, code: int = 200, extra_headers: dict = None):
            self._send_bytes(json.dumps(obj).encode("utf-8"), "application/json; charset=utf-8",
                             code, extra_headers)

        def _read_json(self) -> dict:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0:
                return {}
            raw = self.rfile.read(length).decode("utf-8", errors="replace")
            return json.loads(raw or "{}")

        def _send_ui_file(self, f: Path):
            """Serve one static Studio UI file (css/js) with a sane MIME type."""
            ctype = {
                ".css": "text/css; charset=utf-8",
                ".js": "application/javascript; charset=utf-8",
                ".html": "text/html; charset=utf-8",
                ".png": "image/png",
                ".svg": "image/svg+xml",
                ".woff2": "font/woff2",
            }.get(f.suffix.lower(), "application/octet-stream")
            return self._send_bytes(f.read_bytes(), ctype, 200,
                                    {"Cache-Control": "no-cache"})

        def do_OPTIONS(self):
            self._send_bytes(b"", "text/plain", 204)

        def do_HEAD(self):
            # Some tooling (and the fetch API's HEAD use) probes with HEAD;
            # answer with the same headers and no body.
            self._head_only = True
            try:
                self.do_GET()
            finally:
                self._head_only = False

        def do_GET(self):
            self._perf_t0 = _time_mod.perf_counter()
            parsed = urlparse(self.path)
            path = parsed.path

            try:

                if path in ("/", "/index.html", "./index.html"):
                    target = html_path
                    if not target.is_file():
                        target = resolve_ui_path(required=False)
                    if not target.is_file():
                        message = (
                            "Studio HTML file not found next to studio_server.py. Looked for:\n  "
                            + "\n  ".join(UI_CANDIDATES)
                            + "\nPass --ui <path> to point at it."
                        )
                        return self._send_bytes(message.encode("utf-8"), "text/plain; charset=utf-8", 404)
                    html = target.read_text(encoding="utf-8")
                    # The single biggest load-time win: when a precompiled
                    # Tailwind sheet ships beside the UI (ui/css/
                    # studio.tailwind.css), swap the ~400 KB runtime CDN
                    # compiler for it. The runtime JIT re-scanned every class
                    # on every load; the compiled sheet is static bytes. The
                    # inline tailwind.config block must go with it - with no
                    # `tailwind` global it would throw and take down every
                    # later script tag.
                    css_candidates = [
                        (root / "ui" / "css" / "studio.tailwind.css")
                        for root in (target.parent.parent, Path.cwd(), SCRIPT_DIR)
                    ]
                    if any(p.is_file() for p in css_candidates):
                        html = re.sub(
                            r'<script src="https://cdn\.tailwindcss\.com[^"]*"></script>'
                            r'<!--DB_TAILWIND-->',
                            '<link rel="stylesheet" href="ui/css/studio.tailwind.css">',
                            html, count=1)
                        html = re.sub(
                            r'<script id="tailwind-config">[\s\S]*?</script>',
                            '<!-- tailwind config is baked into ui/css/studio.tailwind.css -->',
                            html, count=1)
                    # Point the two library tags at vendor/ when the operator
                    # has put copies there, so the Studio needs no internet.
                    for marker, local in (("<!--DB_TAILWIND-->", "tailwind.js"),
                                          ("<!--DB_THREE-->", "three.min.js")):
                        if marker not in html:
                            continue
                        if not any((root / "vendor" / local).is_file()
                                   for root in (Path.cwd(), SCRIPT_DIR, target.parent)):
                            continue
                        html = re.sub(
                            r'<script src="https://[^"]+"></script>(?=' + re.escape(marker) + ')',
                            f'<script src="/vendor/{local}"></script>',
                            html, count=1)
                    return self._send_bytes(
                        html.encode("utf-8"),
                        "text/html; charset=utf-8",
                        200,
                        {"Cache-Control": "no-store"},
                    )

                if path == "/api/health":
                    return self._send_json({
                        "ok": True,
                        "engine": "DESIGNBRIDGE_CORE" if HAS_DESIGNBRIDGE else "SQLITE_DISK_ENGINE",
                        "build": BUILD_ID,
                        "dbPath": str(storage.db_path),
                    })


                if path == "/api/runbook/ops":
                    # (2026.12.21-5) THE CATEGORISED ACTION CATALOGUE -
                    # "the features like download, editing stuff, creating
                    # new stuff... should be visually shown, clearly
                    # categorized." Every plan op, grouped by what it IS,
                    # straight from the one registry the prompts teach
                    # from, so the AUTOMATE panel and the AI can never
                    # disagree about what exists.
                    from studio.runbook import RUNBOOK_OPS
                    from studio.styles import BUDGET_REV, SCALE_REV
                    cats = [
                        ("BUILD", ("create", "folder", "compile")),
                        ("CHANGE", ("animate", "sequence", "slotmap",
                                    "texture_intent", "resize", "rename",
                                    "move", "move_folder", "copy", "track",
                                    "blockshape", "customize", "scope",
                                    "anim_lock", "style_lock", "settings",
                                    "scene", "world")),
                        ("READ & CHECK", ("find", "query", "inspect",
                                          "validate", "errors", "lint",
                                          "selfcheck", "coverage", "audit",
                                          "snapshot", "size", "context",
                                          "world.validate", "revisions",
                                          "report", "validate_plan")),
                        ("EXPORT & DOWNLOAD", ("export",)),
                        ("STAGE & FLOW", ("stage", "note", "open",
                                          "ask_human", "relay", "prompt",
                                          "role", "restyle", "fixbatch")),
                        ("MAINTAIN", ("cleanup", "delete")),
                    ]
                    known = set()
                    groups = []
                    for label, ops in cats:
                        rows = []
                        for o in ops:
                            if o not in RUNBOOK_OPS or o in known:
                                continue
                            known.add(o)
                            rows.append({"op": o,
                                         "fields": RUNBOOK_OPS[o].get("fields", ""),
                                         "does": RUNBOOK_OPS[o].get("does", "")})
                        groups.append({"name": label, "ops": rows})
                    # anything the registry grows later still shows
                    extra = [{"op": o,
                              "fields": RUNBOOK_OPS[o].get("fields", ""),
                              "does": RUNBOOK_OPS[o].get("does", "")}
                             for o in sorted(RUNBOOK_OPS) if o not in known]
                    if extra:
                        groups.append({"name": "OTHER", "ops": extra})
                    return self._send_json({
                        "ok": True, "budgetRevision": BUDGET_REV,
                        "scaleRevision": SCALE_REV,
                        "build": BUILD_ID, "categories": groups,
                    })


                if path == "/api/bootstrap":
                    return self._send_json(storage.get_bootstrap_state())

                # (2026.12.20-7) THE PERSISTENT UI STATE, read side: the
                # tabs/layout database the client merges at boot.
                if path == "/api/ui/state":
                    return self._send_json(storage.ui_state_get())

                if path == "/api/query":
                    # The read side, as a GET: assets, the folder tree, one
                    # asset, textures, locks, scenes, worlds, sources, the
                    # automation history, stats. A question, never an action.
                    from urllib.parse import parse_qs as _pq
                    return self._send_json(query_state(storage, _pq(parsed.query)))

                if path == "/api/identity":
                    # The identity card: one asset or one folder, with the
                    # whole inheritance ladder of locks and defaults.
                    from urllib.parse import parse_qs as _pq
                    from studio.identity import identity_card
                    try:
                        return self._send_json(identity_card(storage, _pq(parsed.query)))
                    except Exception as exc:
                        return self._send_json({"ok": False, "error": str(exc)}, 400)

                if path == "/api/blockshape/assets":
                    # The light list of one-block shape assets (own flag on),
                    # for the texture display-shape picker. No geometry is
                    # compiled here - the flag says the operator already
                    # declared it a block shape.
                    boot = storage.get_bootstrap_state()
                    shapes = []
                    for pid, p in (boot.get("projects") or {}).items():
                        if (p.get("track") or "") not in ("model", "auto"):
                            continue
                        try:
                            own = storage.get_meta(pid, "block_shape") or {}
                        except Exception:
                            own = {}
                        if "on" in own and own.get("on"):
                            shapes.append({"id": pid, "name": p.get("name") or pid,
                                           "folder": p.get("folder") or ""})
                    shapes.sort(key=lambda s: s["name"].lower())
                    return self._send_json({"ok": True, "shapes": shapes,
                                            "count": len(shapes)})

                if path == "/api/perf":
                    # (2026.12.21-1) THE PERFORMANCE RECORDER's read side:
                    # is a recording on, what sessions exist, and (with
                    # ?file=) one session's full numbers - mean/p50/p95 per
                    # op, the slowest calls, the machine fingerprints.
                    from urllib.parse import parse_qs as _pq
                    rec = _perf_of(storage)
                    q = _pq(parsed.query)
                    out = {"ok": True, "build": BUILD_ID,
                           "status": rec.status(),
                           "sessions": rec.list_sessions()}
                    fname = (q.get("file") or [""])[0]
                    if fname:
                        out["session"] = rec.load_session(fname)
                    return self._send_json(out)

                if path == "/api/stats":
                    from studio.stats import studio_stats
                    return self._send_json({"ok": True, "build": BUILD_ID,
                                            "stats": studio_stats(storage)})

                if path == "/api/automation/history":
                    from urllib.parse import parse_qs as _pq
                    q = _pq(parsed.query)
                    try:
                        limit = int((q.get("limit") or ["60"])[0])
                    except Exception:
                        limit = 60
                    return self._send_json(storage.list_automation(limit=limit))

                if path == "/api/intake/history":
                    # THE IMPORT LEDGER (2026.12.5-2): every pasted AI round,
                    # newest first, with WHERE each model went - new asset,
                    # new version, replaced head or skipped - and which AI
                    # signed it. Backed by automation_log AND the plain
                    # workspace/import_history.jsonl file.
                    from urllib.parse import parse_qs as _pq
                    q = _pq(parsed.query)
                    try:
                        limit = int((q.get("limit") or ["80"])[0])
                    except Exception:
                        limit = 80
                    return self._send_json(storage.list_intakes(limit=limit))

                if path == "/api/paths":
                    # THE STORAGE MAP (2026.12.5-2): where everything lives
                    # and which folders are the operator's to re-point.
                    return self._send_json(storage.paths_overview())

                if path in ("/favicon.svg", "/logo.svg", "/favicon.ico",
                            "/apple-touch-icon.png"):
                    # THE STUDIO MARK (2026.12.5-2, rebuilt 2026.12.6-3): a
                    # real logo, in the browser tab, not just the page header.
                    # The 2026.12.6-3 rebuild ships a true multi-size .ico
                    # (16/32/48) and a real PNG apple-touch-icon — the two
                    # things that kept the tab icon from showing on some
                    # machines.
                    fname = ("favicon.svg" if path == "/favicon.svg" else
                             "logo.svg" if path == "/logo.svg" else
                             "apple-touch-icon.png" if path == "/apple-touch-icon.png"
                             else "favicon.ico")
                    for root in (html_path.parent.parent, Path.cwd(), SCRIPT_DIR):
                        f = root / "ui" / "assets" / fname
                        if f.is_file():
                            ctype = ("image/svg+xml" if fname.endswith(".svg")
                                     else "image/png" if fname.endswith(".png")
                                     else "image/x-icon")
                            return self._send_bytes(f.read_bytes(), ctype, 200,
                                                    {"Cache-Control": "max-age=86400"})
                    return self._send_bytes(b"", "image/svg+xml", 404)

                if path == "/api/sources":
                    return self._send_json(storage.sources_overview())

                if path == "/api/vcs/status":
                    return self._send_json(storage.vcs_status())
                if path == "/api/vcs/log":
                    try:
                        limit = int((parsed.query or "").split("limit=")[-1].split("&")[0] or 100)
                    except Exception:
                        limit = 100
                    return self._send_json(storage.vcs_log(limit=limit))

                if path == "/api/errors":
                    # The failing head revisions, counted at every scope:
                    # what the header badge shows, what the errors panel
                    # drills into, and what a repair round is built from.
                    return self._send_json(storage.error_overview())

                if path == "/api/texgroups":
                    # Saved texture groups (the palette-grouped texture UI).
                    return self._send_json({"ok": True,
                                            "groups": storage.list_texgroups()})

                if path == "/api/shape/controls":
                    # (2026.12.16-7) The resolved shape budget for one
                    # folder + the ladder that produced it, for the header's
                    # quality strip: which CX level is in force, and which
                    # scope is governing it.
                    from urllib.parse import parse_qs as _pq
                    qs = _pq(parsed.query)
                    folder = (qs.get("folder") or [""])[0].strip().strip("/")
                    chain = storage.defaults_chain_for_folder(folder).get("shape_controls") or {}
                    return self._send_json({
                        "ok": True,
                        "shape": storage.shape_controls_for_folder(folder),
                        "ladder": chain.get("ladder") or [],
                        "winner": chain.get("winnerLabel") or "studio default",
                    })

                if path == "/api/changelog":
                    # The version history, from the bundle's CHANGELOG.md.
                    # The same stamp as the UI header and /api/health, so
                    # "what changed?" has one canonical answer.
                    try:
                        md = (SCRIPT_DIR / "CHANGELOG.md").read_text(encoding="utf-8")
                    except Exception:
                        md = "# Changelog\n\n(CHANGELOG.md was not found next to the server.)"
                    return self._send_json({"ok": True, "build": BUILD_ID,
                                            "changelog": md,
                                            "length": len(md)})

                if path.startswith("/api/asset/"):
                    # The lazy twin of the slim bootstrap: one asset with its
                    # whole revision and chat history, fetched when the deep
                    # views open (revision rail, DAG map, chat panel).
                    aid = unquote(path.rsplit("/", 1)[-1])
                    proj = storage.get_full_project(aid)
                    if not proj:
                        return self._send_json({"ok": False, "error": f"No asset {aid!r}"}, 404)
                    return self._send_json({"ok": True, "project": proj})

                if path == "/api/settings":
                    return self._send_json({"ok": True, "settings": storage.get_settings()})

                # (2026.12.17-2) The providers page's read doors - the
                # same answers the POST routes give, for plain GETs.
                if path == "/api/settings/providers":
                    return self._send_json(providers_view(storage))
                if path == "/api/mcp/info":
                    return self._send_json(mcp_info())

                # (2026.12.23-7) WHY-FIRST: the operator asked for "a
                # prompt that I CAN USE TO TELL MY AI SET IT UP. AND
                # STUFF LIKE THAT." THE ONE SETUP PROMPT: the whole
                # connect story (MCP config, HTTP doors, the tool
                # catalogue, how to verify the build, the honesty rules)
                # as one text an operator pastes into a fresh AI chat.
                # Built by studio/mcp.py's build_setup_prompt from the
                # live tool registry and this file's BUILD_ID - never
                # hand-written, so it cannot name a tool or a build that
                # does not exist. The UI's AI PROVIDERS page copies it
                # from here; AI_SETUP_PROMPT.md carries the same text.
                if path == "/api/setup_prompt":
                    from studio.mcp import build_setup_prompt
                    host = (self.headers.get("Host") or "").strip()
                    if not re.fullmatch(r"[A-Za-z0-9.\-]+:\d{1,5}", host):
                        host = "127.0.0.1:8765"
                    prompt = build_setup_prompt(f"http://{host}")
                    return self._send_json({"ok": True, "build": BUILD_ID,
                                            "prompt": prompt,
                                            "chars": len(prompt)})

                if path == "/api/undo/state":
                    # What the header's undo/redo buttons read: whether each
                    # is live and WHICH action it would act on.
                    return self._send_json({"ok": True, "undo": storage.undo_state()})

                if path == "/api/undo/history":
                    # The journal itself, newest first: what the header's
                    # HISTORY popover lists (everything undoable).
                    return self._send_json(storage.journal_entries(40))

                if path == "/api/style-prompt":
                    # The style-spec round. GET ?brief= is the whole-spec
                    # prompt (unchanged). POST {brief, section, current}
                    # builds a SECTION-scoped round: the schema, the art
                    # direction and the section's current values only -
                    # the paste-into-the-card door's prompt half.
                    if body.get("section"):
                        from studio.guides import style_section_prompt
                        r = style_section_prompt(str(body.get("section")),
                                                 str(body.get("brief") or ""),
                                                 body.get("current"))
                        if not r:
                            return self._send_json(
                                {"ok": False,
                                 "error": "unknown section - use palette, "
                                          "budget, prose or omit for all"}, 400)
                        return self._send_json(
                            {"ok": True, "prompt": r["prompt"],
                             "length": len(r["prompt"]),
                             "section": body.get("section")})
                    brief = (urlparse(self.path).query or "")
                    from urllib.parse import parse_qs
                    b = (parse_qs(brief).get("brief", [""])[0] or
                         "(none given - ask the operator what look they want, "
                         "or propose a sensible default and say so in notes)")
                    txt = STYLE_SPEC_PROMPT.format(brief=b)
                    return self._send_json({"ok": True, "prompt": txt, "length": len(txt)})

                if path == "/api/lightguide":
                    return self._send_json({"ok": True, "prompt": LIGHTING_GUIDE,
                                             "length": len(LIGHTING_GUIDE)})

                if path == "/api/briefguide":
                    return self._send_json({"ok": True, "prompt": BRIEF_GUIDE,
                                             "length": len(BRIEF_GUIDE)})

                if path == "/api/context":
                    return self._send_json({"ok": True, "context": SYSTEM_CONTEXT,
                                             "length": len(SYSTEM_CONTEXT)})

                # The briefings, GET like every other prompt: the feature
                # brief (what every build type can do) and the tools brief
                # (every JSON the studio accepts).
                if path == "/api/featurebrief":
                    from studio.prompts import feature_brief
                    txt = feature_brief(storage)
                    return self._send_json({"ok": True, "prompt": txt,
                                             "length": len(txt)})
                if path == "/api/toolsprompt":
                    from studio.prompts import tools_prompt
                    txt = tools_prompt(storage)
                    return self._send_json({"ok": True, "prompt": txt,
                                             "length": len(txt)})

                # (2026.12.16-3) THE MANUAL PACKER - the one-way side of the
                # prompt system. Every other prompt on the shelf expects an
                # answer pasted back into a door; the packer combines the
                # reference manuals the operator ticks into ONE prompt for
                # an AI that already has the context, and nothing is
                # expected back. GET lists the registry (with honest sizes);
                # the build itself is POST because it assembles.
                if path == "/api/manuals":
                    from studio.prompt_manuals import manuals_list
                    return self._send_json(manuals_list())

                # (2026.12.23-8) THE PROMPT LIBRARY - WHY-FIRST, the
                # operator's words: "i should be able to see all of the
                # prompts. so like one button on the prompts page allow me
                # to see like just a library of prompts. not to be copied
                # just for me to check them." GET lists EVERY prompt the
                # studio can produce (manuals, per-asset grammars,
                # round-trips, the setup story) with honest sizes and no
                # heavy text; the full text comes from the POST view door
                # next to /api/manuals/build below. Read-only by contract:
                # the copy doors stay where they are.
                if path == "/api/prompts/library":
                    from studio.prompt_library import library_list
                    out = library_list(storage)
                    out["build"] = BUILD_ID
                    return self._send_json(out)

                if path.startswith("/ui/"):
                    # The Studio UI now lives as real files under ui/ (index.html
                    # + css/ + js/). Served straight from disk next to the
                    # server, with the same marker swap as the entry page so a
                    # vendored three.js/tailwind works offline here too.
                    rel = unquote(path[len("/ui/"):])
                    rel = os.path.normpath(rel)
                    if not rel.startswith(("..", "/")) and re.fullmatch(r"[A-Za-z0-9_./-]+", rel):
                        for root in (html_path.parent.parent, Path.cwd(), SCRIPT_DIR):
                            f = root / "ui" / rel
                            if f.is_file():
                                return self._send_ui_file(f)
                    return self._send_bytes(b"not found", "text/plain; charset=utf-8", 404)

                if path.startswith("/vendor/"):
                    # Optional offline libraries. If the operator has dropped
                    # three.min.js / tailwind.js into vendor/ they are served
                    # from here; otherwise an empty 200 keeps the console clean
                    # and index.html falls through to its CDN <script>.
                    name = os.path.basename(unquote(path))
                    if name and re.fullmatch(r"[A-Za-z0-9._-]+", name):
                        for root in (Path.cwd(), SCRIPT_DIR, html_path.parent):
                            f = root / "vendor" / name
                            if f.is_file():
                                ctype = "application/javascript" if name.endswith(".js") else "text/css"
                                return self._send_bytes(f.read_bytes(), ctype, 200,
                                                        {"Cache-Control": "max-age=86400"})
                    return self._send_bytes(
                        b"/* no vendored copy present - falling back to the CDN */",
                        "application/javascript", 200)

                if path.startswith("/api/mesh/"):
                    parts = [unquote(x) for x in path.split("/") if x]
                    if len(parts) == 4:
                        _, _, pid, cid = parts
                        # The geometry of a revision is immutable, but the
                        # slot bindings riding on the same URL are not - a
                        # mapping can be applied long after the commit. So
                        # the mesh is revalidated every time (ETag + 304 when
                        # truly unchanged) instead of cached blind.
                        return self._send_json(storage.mesh_json(pid, cid), 200,
                                                {"Cache-Control": "no-cache"})
                    return self._send_json({"ok": False, "error": "Invalid mesh route"}, 400)

                if path.startswith("/api/preview/"):
                    parts = [unquote(x) for x in path.split("/") if x]
                    # (2026.12.15-4) /api/preview/<pid>/<cid> stays the whole
                    # tile; /api/preview/<pid>/<cid>/<face> serves ONE face
                    # tile of a faces texture (up | side | down).
                    if len(parts) == 4:
                        _, _, pid, cid = parts
                        raw = storage.preview_png(pid, cid)
                        if raw:
                            return self._send_bytes(raw, "image/png", 200, {"Cache-Control": "no-store"})
                    elif len(parts) == 5:
                        _, _, pid, cid, face = parts
                        raw = storage.preview_png(pid, cid, face=face.lower())
                        if raw:
                            return self._send_bytes(raw, "image/png", 200, {"Cache-Control": "no-store"})
                    return self._send_bytes(b"", "image/png", 404)

                if path.startswith("/api/imported/"):
                    tid = unquote(path.rsplit("/", 1)[-1])
                    which = ""
                    # (2026.12.16-7) the PBR pair rides the same route:
                    # <id>.png (albedo), <id>_material.png, <id>_emissive.png
                    for suffix, kind in (("_material.png", "material"),
                                         ("_emissive.png", "emissive")):
                        if tid.endswith(suffix):
                            tid, which = tid[:-len(suffix)], kind
                            break
                    if tid.endswith(".png"):
                        tid = tid[:-4]
                    raw = storage.imported_png(tid, which)
                    if raw:
                        return self._send_bytes(raw, "image/png", 200,
                                                {"Cache-Control": "no-store"})
                    return self._send_bytes(b"", "image/png", 404)

                if path.startswith("/api/eyes/"):
                    # (2026.12.21-1) THE AI EYES, as pixels: the turnaround
                    # an AI (or the operator) can actually LOOK at. ?a= picks
                    # angles from iso/front/side/back/top (default 4); ?w=
                    # sizes a tile (default 380). Server-rasterized with the
                    # same software renderer the thumbnails use.
                    parts = [unquote(x) for x in path.split("/") if x]
                    if len(parts) == 4:
                        _, _, pid, cid = parts
                        from urllib.parse import parse_qs as _pq
                        q = _pq(parsed.query)
                        angles = None
                        if q.get("a"):
                            angles = [a.strip() for a in
                                      (q["a"][0] if isinstance(q["a"], list)
                                       else q["a"]).split(",") if a.strip()]
                        try:
                            w = int((q.get("w") or [380])[0])
                        except (TypeError, ValueError):
                            w = 380
                        w = max(160, min(720, w))
                        raw = eyes_sheet_png(storage, pid, cid, angles=angles, w=w)
                        if raw:
                            return self._send_bytes(raw, "image/png", 200,
                                                    {"Cache-Control": "no-store"})
                    return self._send_bytes(b"", "image/png", 404)

                if path.startswith("/api/thumb/"):
                    parts = [unquote(x) for x in path.split("/") if x]
                    if len(parts) == 4:
                        _, _, pid, cid = parts
                        # Lazy: renders on first ask (once), cached on disk
                        # after, so the tree's faces cost nothing on reload.
                        raw = storage.thumbnail_bytes(pid, cid)
                        if raw:
                            return self._send_bytes(raw, "image/png", 200,
                                                    {"Cache-Control": "max-age=86400"})
                    return self._send_bytes(b"", "image/png", 404)

                if path == "/api/export/bulk.zip":
                    from urllib.parse import parse_qs as _pq
                    q = _pq(parsed.query)
                    ids = [x for x in (q.get("ids", [""])[0] or "").split(",") if x]
                    fmt = (q.get("fmt", ["obj"])[0] or "obj")
                    scope = (q.get("versions", ["head"])[0] or "head")
                    cids = [x for x in (q.get("commits", [""])[0] or "").split(",") if x]
                    if not ids:
                        return self._send_json({"ok": False, "error": "No assets selected"}, 400)
                    data, ctype, fname = storage.build_bulk_zip(
                        ids, fmt, scope, cids, (q.get("name", [""])[0] or "").strip())
                    storage.mirror_export_bytes(fname, data)
                    return self._send_bytes(data, ctype, 200,
                                            {"Content-Disposition": f'attachment; filename="{fname}"'})

                # ---- EXPORT JOBS, the watch half (GET): status + fetch.
                # The START half lives in do_POST (it reads a JSON body).
                if path == "/api/export/job/status":
                    from urllib.parse import parse_qs as _pq
                    q = _pq(parsed.query)
                    jid = (q.get("job", [""])[0] or "")
                    job = _export_jobs.get(jid)
                    if not job:
                        return self._send_json({"ok": False,
                                                "error": "no such export job (it may have expired after 10 minutes)"}, 404)
                    if (q.get("cancel", [""])[0] or "").lower() in ("1", "true", "yes") \
                            and not job["done"]:
                        job["cancel"] = True
                    out = {"ok": True, "done": job["done"], "failed": job["failed"],
                           "error": job["error"], "done_n": job["done_n"],
                           "total": job["total"], "current": job["current"],
                           "cancelAsked": job["cancel"], "job": jid}
                    if job["done"] and job["bytes"] is not None:
                        out["bytes"] = len(job["bytes"])
                        out["name"] = job["fname"]
                    return self._send_json(out)

                if path == "/api/export/job/fetch":
                    from urllib.parse import parse_qs as _pq
                    q = _pq(parsed.query)
                    job = _export_jobs.get(q.get("job", [""])[0] or "")
                    if not job or not job["done"] or job["bytes"] is None:
                        return self._send_json({"ok": False,
                                                "error": "that export is not ready"}, 404)
                    data, fname = job["bytes"], job["fname"]
                    return self._send_bytes(data, "application/zip", 200,
                                            {"Content-Disposition": f'attachment; filename="{fname}"'})

                # ---- INTAKE JOBS, the watch half (GET) (2026.12.6-1).
                # Same shape as the export watch: done_n / total / which
                # document is compiling right now, and the full result
                # payload once the round lands (needsDecision included).
                if path == "/api/intake/job/status":
                    from urllib.parse import parse_qs as _pq
                    q = _pq(parsed.query)
                    jid = (q.get("job", [""])[0] or "")
                    job = _intake_jobs.get(jid)
                    if not job:
                        return self._send_json({"ok": False,
                                                "error": "no such intake job (it may have expired after 10 minutes)"}, 404)
                    out = {"ok": True, "done": job["done"], "failed": job["failed"],
                           "error": job["error"], "done_n": job["done_n"],
                           "total": job["total"], "current": job["current"],
                           "job": jid}
                    if job["done"] and not job["failed"]:
                        out["result"] = job["result"]
                    return self._send_json(out)

                if path.startswith("/api/export/"):
                    parts = [unquote(x) for x in path.split("/") if x]
                    # /api/export/<project_id>/repo.zip
                    if len(parts) == 4 and parts[3] == "repo.zip":
                        data, ctype, fname = storage.build_repo_zip(parts[2])
                        storage.mirror_export_bytes(fname, data)
                        return self._send_bytes(data, ctype, 200, {"Content-Disposition": f'attachment; filename="{fname}"'})
                    # /api/export/<project_id>/<commit_id>/<fmt>
                    if len(parts) == 5:
                        _, _, pid, cid, fmt = parts
                        data, ctype, fname = storage.build_export_bytes(pid, cid, fmt)
                        storage.mirror_export_bytes(fname, data)
                        return self._send_bytes(data, ctype, 200, {"Content-Disposition": f'attachment; filename="{fname}"'})
                    return self._send_json({"ok": False, "error": "Invalid export route"}, 400)

                return self._send_json({"ok": False, "error": f"Unknown route {path}"}, 404)
            except Exception as exc:
                return self._send_json({"ok": False, "error": str(exc)}, 500)

        def do_PUT(self):
            parsed = urlparse(self.path)
            try:
                if parsed.path == "/api/settings":
                    patch = self._read_json()
                    saved = storage.update_settings(patch)
                    return self._send_json({"ok": True, "settings": saved})
                return self._send_json({"ok": False, "error": "Not found"}, 404)
            except Exception as exc:
                return self._send_json({"ok": False, "error": str(exc)}, 500)

        def do_PATCH(self):
            parsed = urlparse(self.path)
            parts = [unquote(x) for x in parsed.path.split("/") if x]
            try:
                if len(parts) == 3 and parts[0] == "api" and parts[1] == "projects":
                    body = self._read_json()
                    return self._send_json(storage.rename_project(
                        parts[2], body.get("name", ""), body.get("folder")))
                return self._send_json({"ok": False, "error": "Not found"}, 404)
            except Exception as exc:
                return self._send_json({"ok": False, "error": str(exc)}, 400)

        def do_DELETE(self):
            parsed = urlparse(self.path)
            parts = [unquote(x) for x in parsed.path.split("/") if x]
            try:
                if len(parts) == 3 and parts[0] == "api" and parts[1] == "projects":
                    return self._send_json(storage.delete_project(parts[2]))
                return self._send_json({"ok": False, "error": "Not found"}, 404)
            except Exception as exc:
                return self._send_json({"ok": False, "error": str(exc)}, 400)

        def do_POST(self):
            self._perf_t0 = _time_mod.perf_counter()
            parsed = urlparse(self.path)
            path = parsed.path
            parts = [unquote(x) for x in path.split("/") if x]
            try:
                body = self._read_json()

                if path == "/api/export/recent":
                    # (2026.12.21-5) the newest files in the export folder -
                    # the EXPORTS & DOWNLOADS card's recent list.
                    return self._send_json(storage.recent_exports(
                        int(body.get("limit") or 12)))

                if path == "/api/export/layout":
                    # (2026.12.21-5) FEATURE 1 - the direct layout door:
                    # write a selection as the folder structure the caller
                    # chose, with the manifest. The plan step and this door
                    # share storage.export_layout_files, so both resolve
                    # the head the same way.
                    ids = [x for x in (body.get("ids") or []) if x]
                    if not ids:
                        return self._send_json({"ok": False,
                                                "error": "no assets selected"}, 400)
                    fmts = body.get("formats") or ["glb"]
                    if isinstance(fmts, str):
                        fmts = [f.strip() for f in fmts.split(",") if f.strip()]
                    # the launcher's 'json' chip is the export menu's Engine
                    # JSON - the layout door accepts both spellings
                    fmts = ["dsl" if f == "json" and f != "dsl" else f
                            for f in fmts]
                    try:
                        res = storage.export_layout_files(
                            ids, fmts,
                            scope=str(body.get("scope") or "head").lower(),
                            layout=str(body.get("layout") or ""),
                            root=str(body.get("root") or "exports"),
                            manifest=(body.get("manifest")
                                      if body.get("manifest") is not None
                                      else "manifest.json"),
                            collision=str(body.get("collision") or "suffix"))
                    except ValueError as exc:
                        return self._send_json({"ok": False,
                                                "error": str(exc)}, 400)
                    return self._send_json(res)

                # ---- EXPORT JOBS: the START half (2026.12.5-1).
                # A big selection builds on a worker thread and reports
                # its own progress; see the registry above make_handler.
                # The UI only uses this for 8+ assets - smaller exports
                # stay on the one-request bulk.zip route.
                if path == "/api/export/job":
                    ids = [x for x in (body.get("ids") or []) if x]
                    if not ids:
                        return self._send_json({"ok": False,
                                                "error": "No assets selected"}, 400)
                    jid = _start_export_job(
                        ids, (body.get("fmt") or "obj").lower(),
                        (body.get("versions") or "head").lower(),
                        [x for x in (body.get("commits") or []) if x],
                        str(body.get("name") or "").strip())
                    return self._send_json({"ok": True, "job": jid,
                                            "assets": len(ids)})

                # ---- AUTOMATION HISTORY ---------------------------------
                # What has been done and how much of it: every executed
                # plan page, newest first. POST {"action":"clear"} wipes it.
                if path == "/api/automation/history":
                    # (2026.12.21-5) action 'get' reads ONE entry in full
                    # (every step row, uncut by the list cap) - the VIEW
                    # STEPS door in the AUTOMATE panel and the sidebar's
                    # older rounds read it. The list stays the default.
                    act = str(body.get("action") or "").strip()
                    if act == "clear":
                        return self._send_json(storage.clear_automation())
                    if act == "get":
                        res = storage.get_automation(body.get("id"))
                        return self._send_json(
                            res, 200 if res.get("ok") else 404)
                    return self._send_json(storage.list_automation(
                        limit=int(body.get("limit") or 60)))

                # ---- BACKUPS ------------------------------------------
                # The database is the index, the projects/ tree is the
                # truth. These routes keep both safe: list what snapshots
                # exist, take one now, put one back. The SETUP card and
                # curl both land here.
                if path == "/api/backups":
                    # {"action":"create"} snapshots now; anything else
                    # (or nothing) lists. One route, one verb.
                    if str(body.get("action") or "").strip() == "create":
                        return self._send_json(storage.backup_workspace(
                            str(body.get("reason") or "manual")))
                    return self._send_json(storage.list_backups())
                if path == "/api/backups/restore":
                    name = str(body.get("name") or "").strip()
                    if not name:
                        return self._send_json(
                            {"ok": False, "error": "Which backup? POST {\"name\": ...}"},
                            400)
                    return self._send_json(storage.restore_backup(name))
                if path == "/api/rebuild":
                    # Re-scan projects/ for manifests the database does not
                    # know and import them. The boot already does this; the
                    # route exists for after a manual copy into the tree.
                    n = storage.sync_disk_projects(verbose=False)
                    return self._send_json({"ok": True, "reimported": n})

                if path == "/api/query":
                    # The read side, as a POST: the SAME questions as the
                    # GET, asked as one JSON body, for an agent whose tool
                    # calls can only POST. A question, never an action -
                    # both verbs share query_state and neither writes.
                    return self._send_json(query_state(storage, body or {}))

                if path == "/api/identity":
                    from studio.identity import identity_card
                    try:
                        return self._send_json(identity_card(storage, body or {}))
                    except Exception as exc:
                        return self._send_json({"ok": False, "error": str(exc)}, 400)

                if path == "/api/commits/label":
                    return self._send_json(storage.set_commit_label(body))

                if path == "/api/commits/promote":
                    return self._send_json(storage.promote_commits(body))

                if path == "/api/commits/delete":
                    return self._send_json(storage.delete_commits(body))

                if path == "/api/selfcheck/prompt":
                    return self._send_json(storage.selfcheck_brief(body))

                if path == "/api/folders/create":
                    return self._send_json(storage.create_folder(body))

                if path == "/api/folders/delete":
                    return self._send_json(storage.delete_folder(body))

                if path == "/api/rename/prompt":
                    return self._send_json(storage.rename_brief(body))

                if path == "/api/rename/apply":
                    return self._send_json(storage.apply_rename(body))

                if path == "/api/projects/action":
                    return self._send_json(storage.bulk_project_action(body))

                if path == "/api/intake":
                    return self._send_json(storage.intake_documents(body))

                # ---- INTAKE JOBS, the start half (2026.12.6-1). The UI
                # picks this route when the paste carries a real batch
                # (3+ documents) so the round can be watched document by
                # document; one or two documents stay on the direct route
                # above, where the job machinery would cost more than the
                # compile it measures.
                if path == "/api/intake/job":
                    jid = _start_intake_job(body)
                    return self._send_json({"ok": True, "job": jid})

                if path == "/api/projects/bulk":
                    return self._send_json(storage.create_projects_bulk(body))

                if path == "/api/projects/track":
                    return self._send_json(storage.set_project_track(body))

                if path == "/api/blocks":
                    return self._send_json(storage.save_block(body))

                if path == "/api/blocks/delete":
                    return self._send_json(storage.delete_block(body))

                if path == "/api/projects":
                    return self._send_json(storage.create_project(body))
                if len(parts) == 4 and parts[0] == "api" and parts[1] == "projects" and parts[3] == "duplicate":
                    return self._send_json(storage.duplicate_project(parts[2]))
                if path == "/api/checkout":
                    return self._send_json(storage.checkout_commit(body["projectId"], body["commitId"]))
                if path == "/api/branches/fork":
                    return self._send_json(storage.fork_branch(body["projectId"], body["sourceCommitId"], body["branchName"]))
                if path == "/api/branches/merge":
                    return self._send_json(storage.merge_branch(body["projectId"], body["sourceCommitId"]))
                if path == "/api/locks":
                    return self._send_json({"ok": True, "locks": storage.list_locks(),
                                             "scopes": storage.scopes_for_asset(
                                                 (body.get("projectId") or "").strip()),
                                             "resolved": storage.resolved_lock(
                                                 (body.get("projectId") or "").strip(),
                                                 body.get("fallback") or "")})
                if path == "/api/roles":
                    return self._send_json({"ok": True, "roles": roles_list()})

                if path == "/api/role/prompt":
                    rid = (body.get("id") or "artist").strip()
                    txt = role_prompt(storage, rid, body)
                    if not txt:
                        return self._send_json(
                            {"ok": False, "error": f"No role {rid!r} - the roles are: "
                             + ", ".join(r["id"] for r in roles_list())}, 404)
                    return self._send_json({"ok": True, "id": rid, "prompt": txt,
                                            "length": len(txt)})

                if path == "/api/scenes":
                    return self._send_json({"ok": True, "scenes": storage.list_scenes()})
                if path == "/api/scenes/save":
                    return self._send_json(storage.save_scene(body))
                if path == "/api/scenes/delete":
                    return self._send_json(storage.delete_scene(body))
                # ---- THE SCENE TIMELINE: the AI's vignette door -------
                # The prompt teaches db.scene.timeline.v1 with the scene's
                # real actors and their real clips; the apply door
                # validates + saves a pasted timeline onto its scene.
                if path == "/api/scene/prompt":
                    from studio.scene_timeline import scene_timeline_prompt
                    sc = body.get("scene") or body.get("doc")
                    if not isinstance(sc, dict):
                        # a name: the stored scene, or the CURRENT scene
                        # the client carries in items+timeline
                        nm = str(body.get("name") or "").strip()
                        found = None
                        for s in storage.list_scenes():
                            if s.get("name") == nm:
                                found = s
                                break
                        if not found:
                            found = {"name": nm or "", "items":
                                     body.get("items") or [], "timeline": []}
                        sc = found
                    return self._send_json({"ok": True,
                                            "prompt": scene_timeline_prompt(storage, sc)})
                if path == "/api/scene/timeline":
                    import json as _json
                    from studio.scene_timeline import clean_timeline, TIMELINE_FORMAT
                    text = str(body.get("json") or body.get("text") or "")
                    sid = str(body.get("id") or "").strip()
                    if not text.strip():
                        return self._send_json(
                            {"ok": False,
                             "error": "the timeline needs json: the "
                                      "db.scene.timeline.v1 reply"}, 400)
                    try:
                        m = None
                        import re as _re
                        m = _re.search(r"\{[\s\S]*\}", text)
                        doc = _json.loads(m.group(0) if m else text)
                    except Exception as exc:
                        return self._send_json({"ok": False,
                                                "error": f"not JSON: {exc}"}, 400)
                    scene = next((s for s in storage.list_scenes()
                                  if s["id"] == sid), None)
                    if scene is None:
                        scene = next((s for s in storage.list_scenes()
                                      if s.get("name") == str(doc.get("scene") or "")), None)
                    if scene is None and str(doc.get("scene") or "").strip():
                        # a NEW scene may be named by the timeline alone:
                        # it lands with the client's carried items, else empty
                        scene = {"id": "", "name": str(doc["scene"]),
                                 "items": body.get("items") or [], "timeline": []}
                    if scene is None:
                        return self._send_json(
                            {"ok": False,
                             "error": "no scene named - open the scene, or "
                                      "name one in the reply's \"scene\""},
                            400)
                    roles = [str(it.get("role") or "").lower()
                             for it in (scene.get("items") or [])]
                    try:
                        tl = clean_timeline(doc.get("steps"), roles)
                    except ValueError as exc:
                        return self._send_json({"ok": False,
                                                "error": str(exc)}, 400)
                    save = storage.save_scene({
                        "id": scene["id"], "name": scene["name"],
                        "items": scene.get("items") or [],
                        "timeline": tl})
                    return self._send_json({"ok": True, "id": save["id"],
                                            "timeline": tl,
                                            "scenes": save["scenes"]})

                # ---- block worlds (the Minecraft-style scene builder) ----
                if path == "/api/world":
                    action = str(body.get("action") or "list").lower()
                    if action == "list":
                        return self._send_json({"ok": True,
                                                "worlds": storage.list_worlds()})
                    if action == "load":
                        return self._send_json(storage.load_world(body))
                    if action == "delete":
                        return self._send_json(storage.delete_world(body))
                    if action == "save":
                        return self._send_json(storage.save_world(body))
                    return self._send_json({"ok": False,
                                            "error": "action is list, load, save or delete"}, 400)
                if path == "/api/world/apply":
                    # PREVIEW (apply=false) and APPLY (apply=true) run the
                    # same validation, so the dialog and the plan runner can
                    # never disagree about what a fill does. Both answer
                    # with a compileReport: rawOps, expandedOps, blocks
                    # added/removed, per-variety breakdown, assets placed,
                    # bounds, warnings - the compiled preview card's numbers.
                    return self._send_json(storage.apply_world_ops(
                        body, apply=str(body.get("apply", "true")).lower() not in
                        ("false", "0", "no")))
                if path == "/api/world/validate":
                    # world.validate (2026.12.4-8): the READ-ONLY layout
                    # audit - AABBs for every placed asset and block group,
                    # overlaps, floating assets, out-of-bounds boxes. The
                    # AI self-verifies a World Mode layout; nothing changes.
                    return self._send_json(storage.validate_world(body))
                if path == "/api/world/prompt":
                    # The prompt rides the CURRENT world document: the
                    # canvas, the materials, what stands where, what moves.
                    # Without it the AI is asked to extend a place it
                    # cannot see. assetMode selects how the library is
                    # presented: staged (a compact catalog + one name page,
                    # the AI asks for the folder pages it needs) or full
                    # (every name, up to the cap).
                    # manifest=true answers "what's in the prompt" WITHOUT
                    # building it: every section with its real size - the
                    # world panel's WHAT'S IN THE PROMPT card.
                    from studio.prompts import world_prompt, world_prompt_manifest
                    w = body.get("world")
                    if not isinstance(w, dict):
                        # accept the doc under "doc" too (plan steps)
                        w = body.get("doc") if isinstance(body.get("doc"), dict) else {}
                    asset_mode = str(body.get("assetMode") or "staged").lower()
                    if asset_mode not in ("staged", "full"):
                        asset_mode = "staged"
                    try:
                        name_limit = int(body.get("nameLimit") or 60)
                    except (TypeError, ValueError):
                        name_limit = 60
                    name_limit = max(10, min(300, name_limit))
                    if str(body.get("manifest") or "").lower() in ("1", "true", "yes"):
                        return self._send_json(world_prompt_manifest(
                            storage, w, assetMode=asset_mode, nameLimit=name_limit))
                    sections = body.get("sections") if isinstance(body.get("sections"), dict) else None
                    txt = world_prompt(storage, w, assetMode=asset_mode,
                                       nameLimit=name_limit, sections=sections)
                    return self._send_json({
                        "ok": True, "prompt": txt, "length": len(txt)})
                if path == "/api/world/texprompt":
                    # The AI's texture door for the world: one JSON reply
                    # binds each world material to a library texture. The
                    # prompt teaches the shape and lists BOTH sides - the
                    # materials the world declares and the textures that
                    # exist - because an invented name on either side binds
                    # nothing.
                    from studio.prompts import world_tex_prompt
                    txt = world_tex_prompt(storage, body.get("world") or "")
                    return self._send_json({
                        "ok": True, "prompt": txt, "length": len(txt)})

                # ---- PROJECT VERSIONS (the studio's own git) ---------------
                if path == "/api/vcs/status":
                    return self._send_json(storage.vcs_status())
                if path == "/api/vcs/log":
                    return self._send_json(storage.vcs_log())
                if path == "/api/vcs/commit":
                    return self._send_json(storage.vcs_commit(body))
                if path == "/api/vcs/diff":
                    return self._send_json(storage.vcs_diff(body))
                if path == "/api/vcs/restore":
                    return self._send_json(storage.vcs_restore(body))

                # ---- the batch repair + restyle rounds -------------------
                if path == "/api/prompt/fixbatch":
                    from studio.prompts import fixbatch_prompt
                    # Multi-folder rounds (2026.12.4-9): "folders": [...]
                    # scans every named folder in one repair round. A bare
                    # "folder" still works - one folder, exactly as before.
                    folders = body.get("folders") if isinstance(body.get("folders"), list) \
                        else None
                    r = fixbatch_prompt(
                        storage,
                        folder=(body.get("folder") or "").strip(),
                        folders=[str(f) for f in folders if str(f).strip()] if folders else None,
                        # An explicit empty list is an empty scope, not the
                        # whole library - `or None` erased the difference.
                        project_ids=body.get("projectIds"),
                        include_source=str(body.get("includeSource", "true")).lower()
                        not in ("false", "0", "no"),
                        doctrine=str(body.get("doctrine", "true")).lower()
                        not in ("false", "0", "no"),
                        # (2026.12.23-9) unfiled=true scopes the round to the
                        # UNFILED assets only. The old lie: the error center's
                        # "(unfiled)" FIX FOLDER button passed folder="", which
                        # the scan reads as THE WHOLE LIBRARY - a round
                        # labeled "unfiled" silently repaired everything.
                        unfiled=bool(body.get("unfiled")))
                    r["folders"] = storage.list_folders()
                    return self._send_json(r)
                # ---- THE BOTANICAL MODE (2026.12.6-6) ----------------------
                # A species profile in, a connected-by-construction
                # structure document out; the family door compiles the
                # whole S/M/L/XL set and reports every variant's verdicts.
                if path == "/api/botany/preview":
                    from studio.botany import generate, SpecError
                    try:
                        r = generate(str(body.get("spec") or ""),
                                     str(body.get("variant") or "") or None)
                    except (SpecError, ValueError) as exc:
                        return self._send_json({"ok": False, "error": str(exc)}, 400)
                    return self._send_json(r)
                if path == "/api/botany/family":
                    from studio.botany import family, SpecError
                    variants = body.get("variants")
                    variants = [str(v).upper() for v in variants if str(v).upper() in
                                ("S", "M", "L", "XL")] if isinstance(variants, list) else None
                    try:
                        r = family(str(body.get("spec") or ""), variants)
                    except (SpecError, ValueError) as exc:
                        return self._send_json({"ok": False, "error": str(exc)}, 400)
                    # The family report is compact for the toast; the full
                    # DSL rides along so the UI can file any variant.
                    r["family"] = [{k: v for k, v in item.items()
                                    if k != "report"} for item in r["family"]]
                    return self._send_json(r)
                # ---- the CUSTOM EDIT round (2026.12.5-3) -------------------
                # "basically all of the features of what you can do on a
                # single model should have their batch version... where the
                # user can edit and give custom instruction on those." One
                # operator instruction, every selected asset, one reply,
                # filed as each asset's next revision.
                if path == "/api/prompt/editbatch":
                    from studio.prompts import editbatch_prompt
                    r = editbatch_prompt(
                        storage,
                        project_ids=body.get("projectIds"),
                        instruction=(body.get("instruction") or "").strip(),
                        include_source=str(body.get("includeSource", "true")).lower()
                        not in ("false", "0", "no"),
                        doctrine=str(body.get("doctrine", "true")).lower()
                        not in ("false", "0", "no"))
                    return self._send_json(r)
                # ---- THE FOLDER PREVIEW (2026.12.5-3) ----------------------
                # "whats going to be modified because of the style and every
                # config about that project folder location when creating a
                # model and selecting that folder as the destination?? does
                # it include everything in detail???" One call answers with
                # EVERYTHING the destination folder applies: the style lock
                # ladder + text, the animation lock, every scoped default
                # (slot bindings, block shape, target size, style budget)
                # as its own inheritance ladder, and the export format
                # mapping - exactly what a new asset filed there inherits.
                if path == "/api/folder/preview":
                    folder = (body.get("folder") or "").strip()
                    try:
                        lock_chain = storage.lock_chain_for_folder(folder)
                    except Exception:
                        lock_chain = {}
                    try:
                        defaults = storage.defaults_chain_for_folder(folder)
                    except Exception:
                        defaults = {}
                    try:
                        anim_lock = storage.anim_lock_for_folder(folder)
                    except Exception:
                        anim_lock = {"clips": []}
                    try:
                        export_formats = storage.export_formats_for_folder(folder)
                    except Exception:
                        export_formats = {}
                    return self._send_json({
                        "ok": True, "folder": folder,
                        "locks": lock_chain,
                        "animLock": anim_lock,
                        "defaults": defaults,
                        "exportFormats": export_formats,
                    })
                # ---- THE SETTINGS AI JSON (2026.12.5-3) --------------------
                # "why doesnt the setting have a full on connection with the
                # json ai input output setting for it? wheres the prompt for
                # the ai to configure those?... one prompt in json output
                # that can set everything... the json should be able to set
                # which setting goes to which path and stuff like that."
                # db.settings.v1: the whole settings tree as one document an
                # AI can read, propose and hand back; per-section copy/paste
                # is the same document narrowed to one card.
                if path == "/api/settings/ai":
                    return self._send_json(settings_ai_json(storage, body))
                if path == "/api/settings/ai/apply":
                    return self._send_json(settings_ai_apply(storage, body))
                # (2026.12.17-2) THE AI PROVIDERS & MCP PAGE'S DOORS.
                # GET /api/settings/providers paints the page: provider
                # profiles with the keys masked to their hint, the vault's
                # own health, and which provider is active. The key itself
                # NEVER crosses this door in either direction - writing
                # goes through POST with apiKey, reading only ever sees
                # hasKey + "s...EF56".
                if path == "/api/settings/providers":
                    return self._send_json(providers_view(storage))
                if path == "/api/settings/providers/save":
                    return self._send_json(apply_provider_patch(storage, body))
                if path == "/api/settings/providers/test":
                    return self._send_json(test_provider(storage, body))
                # The MCP half of the same page: the tools an agent gets
                # and the exact client configs that turn them on.
                if path == "/api/mcp/info":
                    return self._send_json(mcp_info())
                if path == "/api/prompt/settings":
                    from studio.settings_ai import settings_ai_prompt
                    return self._send_json(settings_ai_prompt(storage, body))
                if path == "/api/prompt/restyle":
                    from studio.prompts import restyle_prompt
                    lock = (body.get("styleLock") or "").strip()
                    folder = (body.get("folder") or "").strip()
                    if not lock:
                        # No explicit lock: the folder's own ladder is the
                        # contract, resolved exactly as an asset inside it
                        # would resolve it.
                        try:
                            lock = storage.lock_chain_for_folder(folder).get("text") or ""
                        except Exception:
                            lock = ""
                    r = restyle_prompt(
                        storage, folder=folder, style_lock=lock,
                        project_ids=body.get("projectIds"),
                        include_source=str(body.get("includeSource", "false")).lower()
                        not in ("false", "0", "no"),
                        doctrine=str(body.get("doctrine", "true")).lower()
                        not in ("false", "0", "no"))
                    r["styleLock"] = lock
                    r["folders"] = storage.list_folders()
                    return self._send_json(r)

                # ---- library cleanup: scan (read-only) and apply -------
                if path == "/api/texgroups/save":
                    return self._send_json(storage.save_texgroup(body))
                if path == "/api/texgroups/delete":
                    return self._send_json(storage.delete_texgroup(body))

                # ---- BATCH RESIZE: one factor across many assets -------
                # Both doors - the selection's BATCH PROCESSES and the plan
                # runner's resize step - end up here, so they can never
                # disagree about what a resize does.
                if path == "/api/assets/resize":
                    return self._send_json(storage.resize_documents(body))

                # ---- MULTI-PART EDITS: several parts, one command ------
                # recolor / move / scale / delete / copy, aimed at the
                # selected parts of one asset's current document.
                if path == "/api/parts/action":
                    return self._send_json(storage.parts_action(body))

                # ---- BOXMODEL LINT: the boot-time validator ------------
                # The game-side bones/sockets/cuboids/animations JSON,
                # checked for the silent failures (unknown bone refs,
                # parent cycles, out-of-order keys, missing units).
                if path == "/api/boxmodel/lint":
                    from studio.boxmodel_lint import lint_boxmodel
                    text = str(body.get("json") or body.get("text") or "")
                    if not text.strip():
                        return self._send_json(
                            {"ok": False,
                             "error": "lint needs json: the boxmodel "
                                      "document to lint"}, 400)
                    return self._send_json(lint_boxmodel(text))

                if path == "/api/cleanup":
                    action = str(body.get("action") or "scan").lower()
                    if action == "scan":
                        return self._send_json(storage.scan_cleanup(body))
                    if action == "apply":
                        return self._send_json(storage.apply_cleanup(body))
                    return self._send_json({"ok": False,
                                            "error": "action is scan or apply"}, 400)

                # ---- statistics: the studio, counted -------------------
                if path == "/api/stats":
                    from studio.stats import studio_stats
                    return self._send_json({"ok": True,
                                            "stats": studio_stats(storage)})

                if path == "/api/scopes":
                    # Scoped configuration: every project/folder level default
                    # in one list, plus - when an asset is named - exactly what
                    # resolves onto it and from where. exportFormats is the
                    # per-track export mapping as THIS asset exports it (the
                    # same ladder merged per track), for the settings page and
                    # the 'per export settings' download.
                    aid = (body.get("projectId") or
                           (urlparse(self.path).query or "").replace("asset=", "")).strip()
                    out = {"ok": True, "settings": storage.list_scope_settings()}
                    if aid:
                        out["resolved"] = storage.resolved_settings(aid)
                        out["bindings"] = storage.resolved_slot_bindings(aid)
                        out["exportFormats"] = storage.resolved_export_formats(aid)
                    return self._send_json(out)
                if path == "/api/scopes/set":
                    return self._send_json(storage.set_scope_setting(
                        body.get("scope") or "", body.get("key") or "",
                        body.get("value")))
                # BATCH CUSTOMIZE (2026.12.6-2): one AI-authored JSON for
                # every configuration surface - animation requirements,
                # art direction, palettes, texture bindings, blockshape,
                # target size, export formats, track, folder, rename -
                # applied to a FOLDER scope or to individually SELECTED
                # models. Prompt - preview - apply, all three doors here.
                if path == "/api/context":
                    # (2026.12.6-4) THE CONTEXT DOOR - the studio assembles
                    # its own strata.context.v1 package from the live
                    # library for the task at hand. Read-only, the same
                    # builder the {"op":"context"} plan step uses; the
                    # AI LOOP screen's COPY CONTEXT button lands here.
                    from studio.context import (build_context_package,
                                                audit_plan)
                    if body.get("audit"):
                        return self._send_json({
                            "ok": True, "build": BUILD_ID,
                            "auditPlan": audit_plan()})
                    pkg = build_context_package(storage, body)
                    return self._send_json({"ok": True,
                                            "build": BUILD_ID,
                                            "context": pkg})
                if path == "/api/customize/prompt":
                    from studio.customize import build_customize_prompt
                    return self._send_json(
                        build_customize_prompt(storage, body))
                if path == "/api/customize/preview":
                    from studio.customize import preview_customize
                    return self._send_json(preview_customize(storage, body))
                if path == "/api/customize/apply":
                    from studio.customize import apply_customize
                    out = apply_customize(storage, body)
                    return self._send_json(out)
                if path == "/api/scope/audit":
                    # (2026.12.16-7) THE SCOPE & BATCH AUDIT - the four
                    # fulfillment categories for one folder + depth, read
                    # only: slotmaps, animations, vfx & sfx, style budget.
                    return self._send_json(storage.scope_batch_audit({
                        "folder": body.get("folder") or "",
                        "depth": body.get("depth", 0),
                    }))

                if path == "/api/scope/compile":
                    # (2026.12.16-7) COMPILE SCOPE - every asset under the
                    # folder (to depth) re-verified in dependency order.
                    return self._send_json(storage.compile_folder_scope({
                        "folder": body.get("folder") or "",
                        "depth": body.get("depth", 0),
                    }))

                if path == "/api/scopes/clear":
                    return self._send_json(storage.clear_scope_setting(
                        body.get("scope") or "", body.get("key") or ""))
                if path == "/api/locks/set":
                    return self._send_json(storage.set_lock(
                        body.get("scope") or "", body.get("body") or ""))

                if path == "/api/workspaces":
                    return self._send_json({"ok": True, "workspaces": storage.list_workspaces()})
                if path == "/api/workspaces/save":
                    return self._send_json(storage.save_workspace(body))
                if path == "/api/workspaces/delete":
                    return self._send_json(storage.delete_workspace(body))
                if path == "/api/workspaces/history":
                    return self._send_json(storage.workspace_history(
                        (body.get("id") or "").strip(), int(body.get("limit") or 120)))

                if path == "/api/zones/prompt":
                    pid = (body.get("projectId") or "").strip()
                    st = storage.get_bootstrap_state()
                    pr = st["projects"].get(pid) or {}
                    cm = storage._commit_row(pid, pr.get("headCommitId") or "")
                    res = compile_source((cm["dsl"] if cm else "") or "")
                    if not res.ok or res.kind != "structure":
                        raise ValueError("Zones are for a structure that compiles.")
                    d = res.doc
                    ys = sorted({y for (_x, y, _z) in d.cells})
                    return self._send_json({"ok": True, "prompt": zones_prompt(
                        d.name, d.size, [dict(z) for z in (getattr(d, "zones", None) or [])], ys)})

                if path == "/api/zones/apply":
                    pid = (body.get("projectId") or "").strip()
                    st = storage.get_bootstrap_state()
                    pr = st["projects"].get(pid) or {}
                    cm = storage._commit_row(pid, pr.get("headCommitId") or "")
                    lines = extract_zone_lines(body.get("text") or "")
                    if not lines:
                        raise ValueError('No zone lines in that text. Each starts with '
                                         'zone "name" (x,y,z) (x,y,z).')
                    merged = merge_zones((cm["dsl"] if cm else "") or "", lines)
                    out = dict(body)
                    out["rawAiResponse"] = merged
                    out["note"] = f"Zones: {len(lines)} declared"
                    return self._send_json(storage.compile_and_save(out))

                if path == "/api/palette/project":
                    return self._send_json(storage.project_palette(
                        (body.get("workspaceId") or "").strip()))

                if path == "/api/blockshape/check":
                    pid = (body.get("projectId") or "").strip()
                    st = storage.get_bootstrap_state()
                    pr = st["projects"].get(pid) or {}
                    cm = storage._commit_row(pid, pr.get("headCommitId") or "")
                    return self._send_json({"ok": True, "report": blockshape_report(
                        (cm["dsl"] if cm else "") or "")})

                if path == "/api/blockshape/mode":
                    pid = (body.get("projectId") or "").strip()
                    if "on" in body:
                        storage.set_meta(pid, "block_shape", {"on": bool(body.get("on"))})
                    # What applies: the asset's own switch when it has one,
                    # else the scoped default (folder -> project -> studio).
                    own = storage.get_meta(pid, "block_shape") or {}
                    has_own = "on" in own
                    return self._send_json({
                        "ok": True,
                        "on": bool(own.get("on")) if has_own else storage.resolved_blockshape(pid),
                        "own": bool(own.get("on")) if has_own else None,
                        "scope": None if has_own else storage.resolved_settings(pid).get("blockshape", {}),
                    })

                if path == "/api/blockplan/prompt":
                    pid = (body.get("projectId") or "").strip()
                    return self._send_json({"ok": True, "prompt": blockplan_prompt(
                        body.get("instruction") or "",
                        storage.list_textures(),
                        storage.effective_lock("", (body.get("styleLock") or "")),
                        (body.get("style") or {}).get("forms") or [])})

                if path == "/api/blockplan/apply":
                    return self._send_json(storage.apply_blockplan(body))

                if path == "/api/blockplan":
                    return self._send_json({"ok": True, "plan": storage.block_plan(
                        (body.get("projectId") or "").strip())})

                if path == "/api/texture/intent":
                    pid = (body.get("projectId") or "").strip()
                    if "target" in body:
                        tgt = str(body.get("target") or "block").lower()
                        if tgt not in storage.TEXTURE_TARGETS:
                            raise ValueError(f"target must be one of {', '.join(storage.TEXTURE_TARGETS)}")
                        # (2026.12.17-2) captured + reversible: the previous
                        # intent rides the undo op.
                        prev = storage.get_meta(pid, "texture_intent")
                        storage.set_meta(pid, "texture_intent", {
                            "target": tgt,
                            "wrap": str(body.get("wrap") or "around"),
                            "note": str(body.get("note") or ""),
                        })
                        storage.record_action(
                            "texture.intent", f"texture intent -> {tgt}",
                            undo={"op": "set_project_meta", "projectId": pid,
                                  "key": "texture_intent", **({"value": prev} if prev else {})},
                            redo={"op": "set_project_meta", "projectId": pid,
                                  "key": "texture_intent",
                                  "value": {"target": tgt,
                                            "wrap": str(body.get("wrap") or "around"),
                                            "note": str(body.get("note") or "")}},
                            project_ids=[pid],
                            meta={"asset": pid, "from": prev, "to": tgt})
                    return self._send_json({"ok": True, "intent": storage.texture_intent(pid)})

                if path == "/api/slots":
                    return self._send_json(storage.asset_slots(
                        (body.get("projectId") or "").strip()))

                if path == "/api/slotmap/prompt":
                    # Every door asks in the SAME multi-asset shape, whether
                    # the scope is one asset, a selection, or (by explicit
                    # choice) the whole workspace: one format taught once,
                    # one door to paste the answer back into. A single asset
                    # is just a batch of one, and the reply still names its
                    # asset so it can be pasted anywhere.
                    #
                    # (2026.12.16-1) THE OPERATOR'S TWO TOGGLES: the prompt
                    # lists the SELECTED FOLDER's textures by default
                    # (scope, from the texture library's folder picker),
                    # and the models' colour lists can be dropped for a
                    # smaller round - the AI is taught the inspect op
                    # instead, so it still answers by real hex.
                    #
                    # (2026.12.18-4) THE ASK COVERS WHAT IS SELECTED. An
                    # ask with explicit ids covers those ids; an ask with
                    # only an open asset covers THAT asset and nothing
                    # else - the old "the others are listed for context"
                    # page taught the AI to bind all sixty assets from a
                    # single model's mapping round. The whole library
                    # rides an ask ONLY when the caller says so
                    # (wholeWorkspace), which the UI puts behind an
                    # explicit gated confirm. listOnly returns the asset
                    # list for pickers without building any prompt.
                    ids = [str(x) for x in (body.get("projectIds") or []) if str(x).strip()]
                    open_pid = (body.get("projectId") or "").strip()
                    whole = bool(body.get("wholeWorkspace"))
                    if bool(body.get("listOnly")):
                        tg = storage.slotmap_targets(ids or None,
                                                     (body.get("workspaceId") or "").strip(),
                                                     limit=0 if ids else 60)
                        if not tg:
                            return self._send_json({"ok": False, "error":
                                "No models or props with colour slots to map. A "
                                "building binds its textures in its own source."}, 400)
                        return self._send_json({"ok": True, "count": len(tg),
                            "assets": [{"id": t["id"], "name": t["name"],
                                        "kind": t["kind"],
                                        "slots": len(t["slots"])} for t in tg]})
                    if not ids and not whole:
                        # No explicit set: the ask is the open asset alone -
                        # or, with nothing open that can carry a mapping, it
                        # is nobody's business to guess. The UI doors always
                        # send one or the other.
                        if open_pid:
                            ids = [open_pid]
                        else:
                            return self._send_json({"ok": False, "error":
                                "Say what the ask covers: open a model or prop, "
                                "select the assets, or tick the batch. An ask "
                                "never covers the whole library unless that is "
                                "explicitly chosen."}, 400)
                    # A whole-workspace mapping prompt lists a PAGE of
                    # targets (60, name-sorted), not the entire library:
                    # the batch prompt teaches find + the query side for
                    # any asset beyond it, and the compile cost of a
                    # thousand-model library never rides one prompt.
                    tg = storage.slotmap_targets(ids or None,
                                                 (body.get("workspaceId") or "").strip(),
                                                 limit=0 if ids else 60)
                    if not tg:
                        return self._send_json({"ok": False, "error":
                            "No models or props with colour slots to map. A "
                            "building binds its textures in its own source."}, 400)
                    if open_pid:
                        for t in tg:
                            if t["id"] == open_pid:
                                t["open"] = True
                        # (2026.12.18-4) The open asset is no longer
                        # APPENDED to a selection it is not part of: an
                        # asset riding along "for context" is exactly how
                        # a single-model round grew to sixty bindings. It
                        # is only marked when it is genuinely in the
                        # round (the ids the door sent, or the whole-
                        # library ask where everything is in).
                    if ids:
                        idset = {i for i in ids}
                        for t in tg:
                            if t["id"] in idset:
                                t["selected"] = True
                    if ids:
                        names = ", ".join(t["name"] for t in tg if t.get("selected")) or "(none)"
                        if len(ids) == 1:
                            # (2026.12.18-4) The individual mapping round:
                            # one asset, said plainly, so the reply cannot
                            # wander onto the rest of the library.
                            ask = (f"only this asset: {names} - no other "
                                   "asset is in this round, and a reply "
                                   "that names another one is wrong")
                        else:
                            ask = f"these {len(ids)} selected asset(s): {names}"
                    elif open_pid and any(t.get("open") for t in tg):
                        # (2026.12.18-4) The whole-library ask, explicitly
                        # chosen: the open asset is named so the operator's
                        # working target is marked, and the sentence says
                        # plainly that everything listed is in this round.
                        nm = next(t["name"] for t in tg if t.get("open"))
                        ask = (f"every model and prop listed below - the whole "
                               f"library round the operator chose (the open "
                               f"asset is {nm})")
                    else:
                        ask = "every model and prop listed below"
                    scope = (body.get("scope") or "").strip().strip("/")
                    inc_tex = body.get("includeTextures")
                    inc_col = body.get("includeColours")
                    return self._send_json({"ok": True, "count": len(tg),
                        "assets": [{"id": t["id"], "name": t["name"],
                                    "kind": t["kind"],
                                    "slots": len(t["slots"])} for t in tg],
                        "scope": scope,
                        "includeTextures": inc_tex is not False,
                        "includeColours": inc_col is not False,
                        "prompt": slotmap_prompt_batch(
                            tg, storage.usable_textures("", scope),
                            ask=ask,
                            include_textures=inc_tex is not False,
                            include_colours=inc_col is not False,
                            scope=scope)})

                if path == "/api/slotmap/preview":
                    # Same parser and validator as apply, with nothing written.
                    # The paste dialog can then show exactly which asset each
                    # colour is going to before the operator commits.
                    return self._send_json(storage.plan_slotmap_batch(
                        body, body.get("text") or "", apply=False))

                if path == "/api/slotmap/unmapped":
                    # (2026.12.16-1) THE UPDATE-THE-UNMAPPED ROUND, detection
                    # half: which assets still have colours no texture is
                    # bound to, what the library suggests for each (the
                    # binding the rest of the design already agrees on), and
                    # which textures nothing wears yet. Read-only.
                    # (2026.12.20-9) `folder` scopes the read to the folder
                    # and everything under it (the settings page's UPDATE
                    # CHILDREN button). Empty = the whole workspace.
                    return self._send_json(storage.slotmap_unmapped(
                        (body.get("workspaceId") or "").strip(),
                        limit=int(body.get("limit") or 400),
                        folder=(body.get("folder") or "").strip()))

                if path == "/api/slotmap/automap":
                    # The write half: bind the unmapped colours that carry a
                    # suggestion, through the same plan/apply machinery the
                    # paste door uses (apply=false is the preview the
                    # confirm dialog shows before anything is written).
                    # (2026.12.20-9) `folder` scopes the update the same way.
                    try:
                        res = storage.slotmap_automap(
                            (body.get("workspaceId") or "").strip(),
                            apply=bool(body.get("apply")),
                            limit=int(body.get("limit") or 400),
                            folder=(body.get("folder") or "").strip())
                    except (TypeError, ValueError):
                        res = {"ok": False, "error": "bad limit"}
                    return self._send_json(res, 200 if res.get("ok") else 400)

                if path == "/api/slotmap/apply":
                    # One door for both shapes: a single-asset mapping and a
                    # batch covering many are the same job at two sizes, and
                    # refusing the wrong one helps nobody.
                    res = storage.apply_slotmap_batch(body, body.get("text") or "")
                    if not res.get("ok"):
                        return self._send_json(res, 400)
                    pid = (body.get("projectId") or "").strip()
                    if pid:
                        try:
                            out = storage.asset_slots(pid)
                        except Exception:
                            out = {"ok": True}
                        out.update({k: v for k, v in res.items() if k != "ok"})
                        mine = next((a for a in res["assets"] if a["id"] == pid), None)
                        out["applied"] = (mine or {}).get("bound", {})
                        out["clearedHexes"] = (mine or {}).get("cleared", [])
                        return self._send_json(out)
                    return self._send_json(res)

                if path == "/api/jsonpick/prompt":
                    # Which assets to export, as one JSON block. Built here so
                    # the prompt text lives with every other prompt on the
                    # server and the UI holds none of it. The catalog
                    # contract (counts + first page + the query card) keeps
                    # the prompt the same size at any library size.
                    txt = jsonpick_prompt(storage)
                    return self._send_json({"ok": True, "prompt": txt, "length": len(txt)})

                if path == "/api/manuals/build":
                    # (2026.12.16-3) The Manual Packer's assembler: the ticked
                    # manuals + an optional operator note -> ONE prompt.
                    # One-way by contract: no door anywhere accepts a reply
                    # to it.
                    # (2026.12.21-3) NEUTRAL BY DEFAULT, CUSTOMIZABLE ON
                    # REQUEST: refer (names of the operator's assets to
                    # name in the prompt) and folder (a folder-scope
                    # context block) are opt-in blocks; without them the
                    # prompt is the same context-free reference it always
                    # was.
                    from studio.prompt_manuals import build_manual_prompt
                    try:
                        res = build_manual_prompt(
                            body.get("ids") or [],
                            str(body.get("note") or ""),
                            refer=body.get("refer") or [],
                            folder=str(body.get("folder") or ""),
                            storage=storage)
                    except ValueError as exc:
                        return self._send_json({"ok": False, "error": str(exc)}, 400)
                    return self._send_json(res)

                # (2026.12.23-8) THE PROMPT LIBRARY, view door - ONE full
                # prompt text, read-only. WHY-FIRST: "i should be able to
                # see all of the prompts ... not to be copied just for me
                # to check them." projectId is resolved the same way the
                # /api/prompt door resolves it (the bootstrap's project
                # row), so per-asset prompts bake against the real open
                # asset; without one, the library's honest placeholder
                # render is served and flagged. Every builder failure
                # answers ok:false - never a 500, never a blank pane.
                if path == "/api/prompts/library/view":
                    from studio.prompt_library import library_view
                    vpid = str(body.get("projectId") or "").strip()
                    vproj = None
                    if vpid:
                        vboot = storage.get_bootstrap_state()
                        vproj = ((vboot.get("projects") or {}).get(vpid)) or None
                    vhost = (self.headers.get("Host") or "").strip()
                    if not re.fullmatch(r"[A-Za-z0-9.\-]+:\d{1,5}", vhost):
                        vhost = "127.0.0.1:8765"
                    vres = library_view(str(body.get("id") or ""),
                                        project=vproj, storage=storage,
                                        base_url=f"http://{vhost}")
                    return self._send_json(vres,
                                           200 if vres.get("ok") else 400)

                if path == "/api/runbook/prompt":
                    # The one prompt that turns an AI loose on the whole
                    # studio: a numbered plan of operations, pasted back once.
                    #
                    # `manifest` answers "which fields can go in this prompt,
                    # and what does each cost" - the first step of the
                    # AUTOMATE stepper, BEFORE any AI is asked to plan
                    # anything. A payload with sections/preset/folder/project/
                    # task/nameLimit assembles ONLY the asked-for parts, so a
                    # slim round gets a slim prompt that always copies - and
                    # builds fast, because the sections left out are never
                    # built at all (the colour walk is the slow one).
                    # No payload = the whole prompt, exactly as before.
                    if body.get("manifest"):
                        return self._send_json(plan_prompt_manifest(storage, body))
                    prompt = runbook_prompt(storage, body)
                    # built ONCE: this handler used to call runbook_prompt
                    # twice - once for the text and once for the length -
                    # so every plan-prompt copy paid for the whole build
                    # two times over.
                    return self._send_json({"ok": True,
                                            "prompt": prompt,
                                            "length": len(prompt)})

                if path == "/api/runbook/preview":
                    # Dry-run the whole sequence: every step validated against
                    # real state, nothing written. from/to slice the plan the
                    # same way an apply can, so the runner previews exactly
                    # the page it is about to run.
                    return self._send_json(plan_runbook(
                        storage, body, body.get("text") or "", apply=False,
                        from_step=body.get("from"), to_step=body.get("to")))

                if path == "/api/runbook/apply":
                    # from/to execute a slice of the plan - the plan runner's
                    # page-at-a-time drive. ask_human steps are never executed
                    # here; they come back flagged for the runner to stop on.
                    #
                    # (2026.12.21-5) BUG 2 - THE LIVE RUN. `live: true` runs
                    # the same apply on a worker thread and streams each
                    # finished step row (state/target/ms stamped by the
                    # runner) into a job the sidebar polls, so the ledger
                    # paints WHILE the server works instead of only when
                    # the page finishes. The synchronous path is unchanged
                    # for every other caller.
                    #
                    # (2026.12.23-6) SESSION SEPARATION, apply side: a plan
                    # that carries NO taskGroupId gets one MINTED here and
                    # returned in the response, so the client can adopt it
                    # for a NEW session instead of silently inheriting the
                    # previous plan's group. A taskGroupId that IS present
                    # passes through untouched (and the plan text's own id,
                    # when it declares one, still wins inside plan_runbook).
                    _minted_group = ""
                    if not str(body.get("taskGroupId") or "").strip():
                        _minted_group = _derive_task_group_id(
                            str(body.get("taskTitle") or ""))
                        body["taskGroupId"] = _minted_group
                    if body.get("live"):
                        # plan_runbook is already module-imported; do NOT
                        # re-import it here - an inner import would make the
                        # name local to this whole handler and the
                        # synchronous branch below would die with
                        # UnboundLocalError (caught by v34 within minutes)
                        jid = "rb" + uuid.uuid4().hex[:8]
                        job = {"rows": [], "done": False, "failed": False,
                               "error": "", "result": None, "t0": _time_mod.time()}
                        with _runbook_lock:
                            # a bounded registry: an abandoned poll never
                            # leaks jobs - finished ones older than half an
                            # hour go
                            for k in [k for k, v in _RUNBOOK_JOBS.items()
                                      if v["done"]
                                      and _time_mod.time() - v["t0"] > 1800]:
                                del _RUNBOOK_JOBS[k]
                            _RUNBOOK_JOBS[jid] = job

                        def _push(r):
                            job["rows"].append(r)

                        def _run():
                            try:
                                res = plan_runbook(
                                    storage, body, body.get("text") or "",
                                    apply=True,
                                    from_step=body.get("from"),
                                    to_step=body.get("to"),
                                    progress=_push)
                                job["result"] = res
                                if not res.get("ok"):
                                    job["error"] = str(res.get("error") or "")
                            except Exception as exc:
                                job["failed"] = True
                                job["error"] = f"{type(exc).__name__}: {exc}"
                            finally:
                                job["done"] = True

                        threading.Thread(target=_run, name=f"run-{jid}",
                                         daemon=True).start()
                        try:
                            total = len((extract_json_block(
                                body.get("text") or "", "strata.runbook")
                                or {}).get("steps") or [])
                        except Exception:
                            total = 0
                        return self._send_json({
                            "ok": True, "job": jid,
                            "total": total,
                            "from": body.get("from") or 1,
                            "to": body.get("to") or (total + 1),
                            **({"taskGroupId": _minted_group}
                               if _minted_group else {}),
                        })
                    res = plan_runbook(storage, body, body.get("text") or "", apply=True,
                                       from_step=body.get("from"), to_step=body.get("to"))
                    if not res.get("ok"):
                        return self._send_json(res, 400)
                    return self._send_json(res)

                if path == "/api/runbook/live":
                    # (2026.12.21-5) the live run's poll door. The runner
                    # calls this every ~800ms while a page runs; each answer
                    # carries the step rows finished so far and, once done,
                    # the full apply result (exactly what the synchronous
                    # apply would have returned).
                    jid = str(body.get("job") or "").strip()
                    job = _RUNBOOK_JOBS.get(jid)
                    if not job:
                        return self._send_json(
                            {"ok": False, "error": f"no live run {jid!r}"}, 404)
                    ran = sum(1 for r in job["rows"] if r.get("ok") is True)
                    bad = sum(1 for r in job["rows"] if r.get("ok") is False)
                    out = {
                        "ok": True,
                        "running": not job["done"],
                        "failed": bool(job["failed"]),
                        "error": job["error"],
                        "ran": ran, "failedCount": bad,
                        "rows": job["rows"],
                        "ms": int((_time_mod.time() - job["t0"]) * 1000),
                        "result": job["result"] if job["done"] else None,
                    }
                    if job["done"] and not job.get("polled_done"):
                        job["polled_done"] = True
                    return self._send_json(out)

                if path == "/api/sessions":
                    # CONTINUOUS AUTOMATION SESSIONS (2026.12.15-1).
                    # One action-based door for the whole session layer:
                    # the multi-round container around the plan runner.
                    # Sessions, rounds, events and the session-aware copy
                    # package live server-side; the UI only orchestrates.
                    # Nothing here executes plans - that stays with
                    # /api/runbook/preview and /apply (the one executor).
                    action = str(body.get("action") or "").strip()
                    sid = str(body.get("sessionId")
                              or body.get("taskGroupId") or "").strip()
                    if action == "list":
                        return self._send_json(storage.sessions_list(
                            include_archived=bool(body.get("archived"))))
                    if action == "get":
                        if not sid:
                            return self._send_json(
                                {"ok": False, "error": "sessionId required"}, 400)
                        res = storage.session_get(sid)
                        return self._send_json(res, 200 if res.get("ok") else 404)
                    if action == "create":
                        # A session id may be omitted when the operator
                        # starts from the UI: derive a readable
                        # taskGroupId. (2026.12.23-6) UNIQUE PER CALL: the
                        # old slug(title)-YYYY-MM-DD collided the same
                        # day, so two DIFFERENT projects reopened the
                        # SAME session row and merged their rounds -
                        # separate plans are separate projects. The title
                        # may arrive as `title` or `taskTitle`.
                        title = str(body.get("title")
                                    or body.get("taskTitle") or "").strip()
                        if not sid:
                            sid = _derive_task_group_id(title)
                        return self._send_json(storage.session_create(
                            sid, title or str(body.get("taskTitle") or "")))
                    if action == "round_start":
                        return self._send_json(storage.session_round_start(
                            sid, str(body.get("planText") or ""),
                            str(body.get("planSummary") or "")))
                    if action == "round_report":
                        # (2026.12.21-5) BUG 3's recovery door: one round's
                        # report by number, reconstructed from the ledger
                        # when the stored payload was lost. The plan op
                        # {"op":"report","round":N} and the runner's
                        # RECOVERED chip read this.
                        n = body.get("round")
                        if n is not None and str(n).strip() != "":
                            try:
                                n = int(n)
                            except (TypeError, ValueError):
                                return self._send_json(
                                    {"ok": False,
                                     "error": "round must be a number"}, 400)
                        else:
                            n = None
                        res = storage.session_round_report(sid, n)
                        return self._send_json(
                            res, 200 if res.get("ok") else 404)
                    if action == "round_finish":
                        return self._send_json(storage.session_round_finish(
                            sid, int(body.get("number") or 0),
                            report=body.get("report"),
                            counts=body.get("counts"),
                            answers=body.get("answers"),
                            plan_summary=str(body.get("planSummary") or ""),
                            status=str(body.get("status") or "complete"),
                            directive=str(body.get("directive") or "continue")))
                    if action == "status":
                        # waiting_for_human / waiting_for_relay / running /
                        # open - the runner's live stops; completion and
                        # archive have their own explicit doors.
                        return self._send_json(storage.session_set_status(
                            sid, str(body.get("status") or ""),
                            str(body.get("detail") or "")))
                    if action == "rename":
                        return self._send_json(storage.session_rename(
                            sid, str(body.get("taskTitle") or "")))
                    if action == "summary":
                        return self._send_json(storage.session_summary(
                            sid, str(body.get("summary") or "")))
                    if action == "archive":
                        return self._send_json(storage.session_archive(sid, True))
                    if action == "unarchive":
                        return self._send_json(storage.session_archive(sid, False))
                    if action == "complete":
                        return self._send_json(storage.session_complete(
                            sid, str(body.get("by") or "operator")))
                    if action == "reopen":
                        return self._send_json(storage.session_reopen(sid))
                    if action == "context":
                        # the structured package (identity + rounds + the
                        # complete latest report)
                        return self._send_json(storage.session_context(sid))
                    if action == "context_prompt":
                        # the copy-back TEXT for the AI: the package plus
                        # the continuation, phased-delivery and completion
                        # contracts. Built server-side like every prompt.
                        # (2026.12.23-9) full=true restores the COMPLETE
                        # verbatim round report; the default is the DIGEST
                        # (every step + state + detail, read data as
                        # counts) - the operator's efficiency rule.
                        res = session_context_prompt(
                            storage, sid, BUILD_ID,
                            full=bool(body.get("full")))
                        return self._send_json(res,
                                               200 if res.get("ok") else 404)
                    if action == "auto_continue":
                        # (2026.12.23-6) THE SYSTEM PROMPTS THE AI ITSELF.
                        # The handoff prompt the context door builds is sent
                        # straight to the configured provider - the relay
                        # without the operator's copy-paste. RELAY ONLY:
                        # the reply comes back as text for the operator to
                        # review; it is NEVER applied as a plan here, and
                        # no session state changes.
                        if not sid:
                            return self._send_json(
                                {"ok": False, "error": "sessionId required"}, 400)
                        res = session_context_prompt(storage, sid, BUILD_ID)
                        if not res.get("ok"):
                            return self._send_json(res, 404)
                        settings = {}
                        try:
                            settings = storage.get_settings() or {}
                        except Exception:
                            settings = {}
                        provider = str(settings.get("llmProvider")
                                       or "").strip() or "ollama"
                        endpoint = str(settings.get("llmEndpoint") or "").strip()
                        if not settings.get("llmEnabled") or not endpoint:
                            # the same precondition the UI's RUN AI button
                            # checks, said as a human sentence
                            return self._send_json({
                                "ok": False, "sessionId": sid,
                                "error": "no AI provider configured - add one "
                                         "in Settings > AI Providers, or copy "
                                         "the handoff prompt instead"})
                        current = 0
                        try:
                            current = int(((storage.session_get(sid)
                                            .get("session") or {})
                                           .get("currentRound")) or 0)
                        except Exception:
                            current = 0
                        try:
                            got = storage.run_direct_llm(res.get("prompt") or "")
                        except Exception as exc:
                            return self._send_json({
                                "ok": False, "sessionId": sid,
                                "error": f"the AI provider call failed: {exc}"})
                        return self._send_json({
                            "ok": True, "sessionId": sid,
                            "round": current + 1,
                            "prompt": res.get("prompt") or "",
                            "text": (got or {}).get("rawAiResponse") or "",
                            "provider": provider})
                    return self._send_json(
                        {"ok": False,
                         "error": "unknown action - use list/get/create/"
                                  "round_start/round_finish/status/rename/"
                                  "summary/archive/unarchive/complete/reopen/"
                                  "context/context_prompt/auto_continue"}, 400)

                if path == "/api/blockshapes/prompt":
                    cands = storage.blockshape_candidates(
                        (body.get("workspaceId") or "").strip())
                    return self._send_json({"ok": True, "count": len(cands),
                                            "candidates": cands,
                                            "prompt": blockshapes_prompt(cands)})

                if path == "/api/blockshapes/apply":
                    got = extract_json_block(body.get("text") or "", "strata.blockshapes")
                    rows = got.get("shapes") if isinstance(got, dict) else None
                    if not isinstance(rows, list) or not rows:
                        return self._send_json({"ok": False, "error":
                            'No "shapes" array in that text. Paste the whole reply, '
                            'including the {"shapes": [...]} block.'}, 400)
                    return self._send_json(storage.apply_blockshapes(rows))

                if path == "/api/slots/bind":
                    # (2026.12.17-2) the write + capture live in the storage
                    # door now - the route, MCP and plans share one path.
                    return self._send_json(storage.bind_slot(
                        (body.get("projectId") or "").strip(),
                        str(body.get("hex") or "").upper(),
                        body.get("texture") or ""))

                if path == "/api/textures/imported":
                    return self._send_json({"ok": True,
                                            "textures": storage.list_imported_textures()})

                if path == "/api/textures/import":
                    # The PNG arrives base64 so it rides the same JSON POST
                    # path as everything else - no multipart parser needed.
                    # (2026.12.16-7) THE AI'S OWN DOOR: folder=, material=/
                    # emissive= (base64 PNGs, optional) - the same call an
                    # import_texture MCP tool makes, so an AI image
                    # generator registers straight into the library.
                    def _b64_png(key):
                        b64 = body.get(key) or ""
                        if not b64:
                            return None
                        if "," in b64[:64] and b64.lstrip().startswith("data:"):
                            b64 = b64.split(",", 1)[1]
                        try:
                            return base64.b64decode(b64, validate=False)
                        except Exception:
                            return None
                    b64 = body.get("png") or ""
                    if "," in b64[:64] and b64.lstrip().startswith("data:"):
                        b64 = b64.split(",", 1)[1]
                    try:
                        raw = base64.b64decode(b64, validate=False)
                    except Exception:
                        return self._send_json({"ok": False,
                                                "error": "Could not decode that file."}, 400)
                    return self._send_json(storage.import_texture(
                        body.get("name") or "", raw,
                        (body.get("target") or "any").strip(),
                        body.get("note") or "",
                        body.get("folder") or "",
                        _b64_png("material"),
                        _b64_png("emissive")))

                if path == "/api/textures/imported/delete":
                    return self._send_json(storage.delete_imported_texture(
                        (body.get("id") or "").strip()))

                if path == "/api/textures/usable":
                    # (2026.12.16-6) The scope may be a LIST of folders -
                    # pass it through untouched (str or list, the storage
                    # layer accepts both).
                    return self._send_json({"ok": True,
                        "textures": storage.usable_textures(
                            (body.get("target") or "").strip(),
                            body.get("scope") if isinstance(body.get("scope"), list)
                            else (body.get("scope") or "").strip(),
                            bool(body.get("strict"))),
                        "scopes": storage.texture_scopes()})

                if path == "/api/palettes":
                    return self._send_json({"ok": True, "palettes": storage.list_palettes(
                        (body.get("projectId") or "").strip())})
                if path == "/api/palettes/save":
                    return self._send_json(storage.save_palette(body))
                if path == "/api/palettes/activate":
                    return self._send_json(storage.activate_palette(body))
                if path == "/api/palettes/delete":
                    return self._send_json(storage.delete_palette(body))

                if path == "/api/animate/prompt":
                    return self._send_json(storage.animation_brief(
                        (body.get("projectId") or "").strip(), body.get("clips") or ""))

                if path == "/api/animate/apply":
                    return self._send_json(storage.apply_animation(body))

                # ---- batch animate: one prompt, one paste, many rigs -------
                if path == "/api/animate/prompt-batch":
                    return self._send_json(storage.animation_brief_batch(body))

                if path == "/api/animate/apply-batch":
                    return self._send_json(storage.apply_animation_batch(body))

                if path == "/api/animate/coverage":
                    return self._send_json(storage.anim_coverage(body))

                # ---- the animation lock (scoped, like the style lock) ------
                if path == "/api/anim-lock":
                    # The lock as it applies to one asset, one folder, or the
                    # whole studio, plus every scope that carries one.
                    # The clients send `scope` ("dir:mobs"), the older door
                    # sent `folder` ("mobs"); honour both - a folder lock
                    # that reads back empty is how "where is the animation
                    # setup for this folder" became a mystery in the first
                    # place.
                    folder = (body.get("folder") or "").strip()
                    scope = (body.get("scope") or "").strip()
                    if scope.startswith("dir:"):
                        folder = scope[4:]
                    project_id = (body.get("projectId") or "").strip()
                    if project_id:
                        lock = storage.resolved_anim_lock(project_id)
                    else:
                        lock = storage.anim_lock_for_folder(folder)
                    locks = [s for s in storage.list_scope_settings()
                             if s.get("key") == "anim_lock"]
                    return self._send_json({"ok": True, "lock": lock,
                                            "scopes": locks,
                                            "folders": storage.list_folders()})

                if path == "/api/anim-lock/set":
                    scope = (body.get("scope") or "").strip()
                    if scope in ("global", "*"):
                        scope = ""
                    lock = {"clips": body.get("clips") or [],
                            "notes": body.get("notes") or ""}
                    r = storage.set_scope_setting(scope, "anim_lock", lock)
                    r["lock"] = storage.anim_lock_for_folder(
                        scope[4:] if scope.startswith("dir:") else "")
                    return self._send_json(r)

                if path == "/api/anim-lock/clear":
                    return self._send_json(storage.clear_scope_setting(
                        (body.get("scope") or "").strip(), "anim_lock"))

                # ---- animation combos (2026.12.18-5): sequences as a -----
                #      per-asset preset, single and batch, with the SAME
                #      ask-scope rule the mapping ask obeys.
                if path == "/api/animcombo/get":
                    return self._send_json(storage.anim_combos_get(body))
                if path == "/api/animcombo/apply":
                    return self._send_json(storage.anim_combos_apply(body))
                if path == "/api/animcombo/prompt":
                    return self._send_json(storage.anim_combos_prompt(body))

                # ---- the batch model prompt: grammar once ------------------
                if path == "/api/prompt/batch":
                    body["_folders"] = storage.list_folders()
                    folder = (body.get("folder") or "").strip()
                    body["animLock"] = storage.anim_lock_for_folder(folder)
                    # The style lock for the DESTINATION FOLDER, resolved the
                    # same way an asset inside it would resolve it. The client
                    # used to pass the ACTIVE ASSET's lock here, so a batch
                    # filed into another folder was styled by the wrong art
                    # direction. An explicit styleLock still wins (the client
                    # may have let the operator override it in the popup).
                    if not (body.get("styleLock") or "").strip():
                        try:
                            chain = storage.lock_chain_for_folder(folder)
                            body["styleLock"] = chain.get("text") or ""
                            body["styleLockFrom"] = [
                                {"label": c["label"]} for c in chain.get("chain", []) if c.get("set")
                            ]
                        except Exception:
                            pass
                    # The style BUDGET had the same bug as the lock: the
                    # sidebar's budget (the open asset's) rode a batch filed
                    # into a folder with its own config. When the client says
                    # the folder owns the art direction (the default, unless
                    # the operator bent the budget in the popup), the
                    # folder's scoped budget wins - and the response says
                    # which level set it, so the popup can confirm it.
                    if body.get("styleFromFolder", False):
                        try:
                            chain = storage.style_chain_for_folder(folder)
                            if chain.get("value"):
                                body["style"] = chain["value"]
                            body["styleFrom"] = {
                                "value": chain.get("value"),
                                "winner": chain.get("winner"),
                                "winnerLabel": chain.get("winnerLabel") or "",
                                "ladder": [
                                    {"scope": r.get("scope"), "label": r.get("label"),
                                     "set": bool(r.get("set"))}
                                    for r in chain.get("ladder", [])
                                ],
                            }
                        except Exception:
                            pass
                    batch_r = build_batch_prompt(body)
                    # build_batch_prompt returns its own dict; the style
                    # confirmation metadata rides alongside it so the popup
                    # can say which level's budget the prompt carries.
                    if body.get("styleFrom") is not None:
                        batch_r["styleFrom"] = body["styleFrom"]
                    return self._send_json(batch_r)

                if path == "/api/prompt/many":
                    # Every prompt for a set of assets, compiled in ONE round
                    # trip. The client used to fire one /api/prompt per asset
                    # and glue the parts: N round trips, N clipboard-sized
                    # payloads, and a big selection took ages. The server
                    # already had everything each call needed.
                    ids = [str(x) for x in (body.get("projectIds") or [])]
                    ids = [x for x in ids if x][:200]
                    if not ids:
                        return self._send_json(
                            {"ok": False, "error": "Pass projectIds: [...]"}, 400)
                    boot = storage.get_bootstrap_state()
                    projects = boot.get("projects") or {}
                    shared = {k: v for k, v in body.items()
                              if k not in ("projectIds", "projectId")}
                    parts, meta = [], []
                    for pid in ids:
                        p = projects.get(pid)
                        if not p:
                            continue
                        payload = dict(shared)
                        payload.update({
                            "projectId": pid,
                            "kind": (p.get("track") or "model"),
                            "instruction": p.get("brief") or "",
                            "name": p.get("name") or pid,
                            "tag": "", "branch": "",
                            "dsl": "", "report": "",
                        })
                        payload["_folders"] = storage.list_folders()
                        payload["_openFolder"] = p.get("folder") or ""
                        if "textures" not in payload:
                            payload["textures"] = storage.list_textures()
                        # (2026.12.23-6) target_size rides the batch prompt
                        # too - same resolution as /api/prompt
                        try:
                            payload["_targetSize"] = storage.resolved_target_size(pid)
                        except Exception:
                            pass
                        try:
                            alock = storage.resolved_anim_lock(pid)
                        except Exception:
                            alock = {"clips": []}
                        if alock.get("clips"):
                            payload["_animLock"] = alock
                            payload["wantClips"] = True
                        try:
                            # NOTE: build_engineered_prompt is imported at
                            # module top. A local `from studio.prompts
                            # import ...` here once shadowed it for the
                            # WHOLE method, so /api/prompt raised
                            # UnboundLocalError on every call until the
                            # many-route happened to run first.
                            r = build_engineered_prompt(payload)
                        except Exception as exc:
                            meta.append({"id": pid, "name": p.get("name") or pid,
                                         "error": str(exc)})
                            continue
                        parts.append("=" * 70 + "\n"
                                     + f"ASSET: {p.get('name') or pid}   "
                                       f"[{p.get('track') or 'auto'}]\n"
                                     + "=" * 70 + "\n\n" + (r.get("prompt") or ""))
                        meta.append({"id": pid, "name": p.get("name") or pid,
                                     "chars": len(r.get("prompt") or "")})
                    text = "\n\n\n".join(parts)
                    return self._send_json({"ok": True, "prompt": text,
                                            "length": len(text), "built": len(parts),
                                            "items": meta})

                # ---- clipboard + undo --------------------------------------
                if path == "/api/undo":
                    return self._send_json(storage.undo())
                if path == "/api/redo":
                    return self._send_json(storage.redo())

                # (2026.12.20-7) THE PERSISTENT UI STATE - the server-side
                # store for the tab/session layout, so the tabs the operator
                # had open SURVIVE a reload AND a version change (the old
                # localStorage store was wiped by every build stamp). The
                # workspace file is the database; GET returns what was PUT,
                # merged, nothing invented.
                if path == "/api/ui/state":
                    return self._send_json(storage.ui_state_get())
                if path == "/api/ui/state/save":
                    return self._send_json(storage.ui_state_save(body))

                if path == "/api/actions":
                    # (2026.12.17-2) THE ACTION LEDGER - every mutation the
                    # studio performed, documented, with its reversibility.
                    # Filters: kind, search, projectId, date_from/date_to,
                    # undone, limit/offset. A question, never an action.
                    return self._send_json(storage.actions_list(body or {}))

                if path == "/api/actions/undo-to":
                    # Roll the whole stack back to a chosen ledger row.
                    aid = str((body or {}).get("id") or "").strip()
                    if not aid:
                        return self._send_json(
                            {"ok": False, "error": "id required - which action to go back to?"}, 400)
                    res = storage.undo_to(aid)
                    boot = storage.get_bootstrap_state()
                    res["projects"] = boot.get("projects")
                    res["folders"] = boot.get("folders")
                    return self._send_json(res,
                                           200 if res.get("ok") else 400)
                if path == "/api/undo/state":
                    return self._send_json({"ok": True,
                                            **storage.undo_state()})
                if path == "/api/paths/export-mirror":
                    # (2026.12.5-2) Point the export mirror at a folder; the
                    # reply proves the folder writable before it is trusted.
                    return self._send_json(storage.set_export_mirror(body))
                if path == "/api/assets/copy":
                    return self._send_json(storage.copy_assets(body))
                if path == "/api/assets/move":
                    return self._send_json(storage.move_assets(
                        body.get("ids") or [], body.get("folder") or ""))
                if path == "/api/folders/move":
                    return self._send_json(storage.move_folder(
                        body.get("from") or "", body.get("to") or ""))

                if path == "/api/compile":
                    # (2026.12.20-7) THE MULTI-DOCUMENT GUARD. This is the
                    # SINGLE-ASSET workbench door; it extracts ONE document
                    # (strip_sentinels takes the first candidate it can
                    # find). A reply holding several documents used to be
                    # compiled AS ONE - the second bank's statements
                    # became syntax errors inside the first bank's source,
                    # and the operator saw "multiple things compiled into
                    # one thing". The guard counts the documents the
                    # audited splitter finds and refuses the paste with
                    # the exact list, pointing at the INTAKE door that
                    # files each one as its own asset.
                    from studio.dsl import split_typed_blocks as _stb
                    try:
                        _blocks, _diag = _stb(str(body.get("rawAiResponse") or ""))
                    except Exception:
                        _blocks = []
                    _docs = [b for b in _blocks
                             if not b.get("reject") and b.get("type") != "slotmap"]
                    if len(_docs) > 1:
                        _names = ", ".join(b.get("id") or "(unnamed)"
                                           for b in _docs[:12])
                        _rej = [b for b in _blocks if b.get("reject")]
                        _rej_note = (f"  Plus {len(_rej)} rejected header(s) "
                                     f"({', '.join(b.get('id') or '?' for b in _rej[:6])}) - "
                                     "see the intake receipt for the exact error."
                                     if _rej else "")
                        return self._send_json({
                            "ok": False,
                            "error": (f"that reply holds {len(_docs)} documents "
                                      f"({_names}) - the workbench compiles ONE asset. "
                                      "File the reply through INTAKE (the big PASTE "
                                      "door) and each document becomes its own asset; "
                                      "then re-open the one you want here."
                                      + _rej_note),
                            "documents": [_b.get("id") for _b in _docs],
                        }, 400)
                    return self._send_json(storage.compile_and_save(body))
                if path == "/api/lint":
                    # (2026.12.15-4) THE LIVE COMPILER. Runs the REAL
                    # compiler on a draft, in memory, and returns its
                    # diagnostics with line numbers - the only judge, so the
                    # editor's live view can never disagree with a commit.
                    # Pure: nothing is saved, no revision is created.
                    # (2026.12.20-7) BOTH CHANNELS, BOTH SHAPES: the old
                    # reader only knew `doc.diags` (the model/prop/texture
                    # shape), so a BANK draft linted as clean while its
                    # compile failed - the live view and the commit
                    # disagreed. The bank docs carry errors/system_errors
                    # lists, and split_doc_diags speaks every shape.
                    from studio.compile_bridge import compile_source
                    from studio.errors import split_doc_diags as _split_diags
                    src = str(body.get("source") or "")
                    try:
                        res = compile_source(src)
                    except Exception as exc:
                        return self._send_json({"ok": True, "kind": "",
                                                 "status": "FAIL", "compiles": False,
                                                 "bounds": "",
                                                 "errors": [{"severity": "error",
                                                              "line": 0,
                                                              "message": str(exc)[:200],
                                                              "fix": "", "code": "LINT"}],
                                                 "warnings": []})
                    errs, warns = [], []
                    doc = getattr(res, "doc", None)
                    if doc is not None:
                        try:
                            sys_rows, syn_rows, sys_warns, aut_warns = _split_diags(doc)
                        except Exception:
                            sys_rows, syn_rows, sys_warns, aut_warns = [], [], [], []
                        for d in sys_rows:
                            errs.append({"severity": "error", "line": int(d[1] or 0),
                                         "message": str(d[2])[:400],
                                         "fix": str(d[3])[:400], "code": str(d[4])})
                        for d in syn_rows:
                            errs.append({"severity": "error", "line": int(d[1] or 0),
                                         "message": str(d[2])[:400],
                                         "fix": str(d[3])[:400], "code": str(d[4])})
                        for d in sys_warns:
                            warns.append({"severity": "warning", "line": int(d[1] or 0),
                                          "message": str(d[2])[:400],
                                          "fix": str(d[3])[:400], "code": str(d[4])})
                        for d in aut_warns:
                            warns.append({"severity": "warning", "line": int(d[1] or 0),
                                          "message": str(d[2])[:400],
                                          "fix": str(d[3])[:400], "code": str(d[4])})
                    else:
                        for d in (getattr(res, "syntax_errors", None) or []):
                            errs.append({"severity": "error", "line": int(d[1] or 0),
                                         "message": str(d[2])[:400],
                                         "fix": str(d[3])[:400], "code": str(d[4])})
                    if not errs and not res.ok:
                        # A kind whose diagnostics are not on the doc at all:
                        # read them off the report text so the lint surface
                        # still names the real problems.
                        import re as _re
                        for m in _re.finditer(r"\[ERROR\]\s+line\s+(\d+):\s*(.+)",
                                              res.report or ""):
                            errs.append({"severity": "error", "line": int(m.group(1)),
                                         "message": m.group(2)[:400],
                                         "fix": "", "code": "REPORT"})
                    return self._send_json({"ok": True, "kind": res.kind,
                                             "status": "PASS" if res.ok else "FAIL",
                                             "compiles": bool(res.ok),
                                             "bounds": getattr(res, "bounds", "") or "",
                                             "errors": errs, "warnings": warns})
                if path == "/api/selfcheck/run":
                    # (2026.12.21-1) THE AI EYES AS AN API DOOR: the review
                    # an AI runs on its own work - asset(s), a folder, or a
                    # raw source that is not saved anywhere yet. Read-only.
                    try:
                        report = run_selfcheck(storage, body)
                    except Exception as exc:
                        return self._send_json(
                            {"ok": False,
                             "error": f"the self-check could not run: {exc}"}, 400)
                    report["reportText"] = selfcheck_report_text(report)[:30000]
                    return self._send_json(report)

                if path == "/api/perf":
                    # (2026.12.21-1) the recorder's controls: start (a
                    # windowed capture in seconds, or unlimited), stop
                    # (persists + answers with the aggregate), status.
                    rec = _perf_of(storage)
                    action = str(body.get("action") or "").strip().lower()
                    if action == "start":
                        seconds = body.get("seconds")
                        if seconds is not None:
                            try:
                                seconds = int(seconds)
                            except (TypeError, ValueError):
                                seconds = None
                        r = rec.start(seconds=seconds,
                                      label=str(body.get("label") or ""))
                        return self._send_json(r, 200 if r.get("ok") else 400)
                    if action == "stop":
                        r = rec.stop()
                        return self._send_json(r, 200 if r.get("ok") else 400)
                    if action == "clear":
                        storage.root.joinpath("perf").mkdir(parents=True,
                                                            exist_ok=True)
                        for f in storage.root.joinpath("perf").glob("perf_*.json"):
                            try:
                                f.unlink()
                            except Exception:
                                pass
                        return self._send_json({"ok": True,
                                                "status": rec.status()})
                    return self._send_json({"ok": True, "status": rec.status()})

                if path == "/api/perf/client":
                    # (2026.12.21-1) the BROWSER's half of a recording:
                    # machine fingerprint (UA, cores, deviceMemory, GPU),
                    # stage-open timings, API call timings, fps samples.
                    rec = _perf_of(storage)
                    return self._send_json(rec.attach_client(body))

                if path == "/api/llm/run":
                    return self._send_json(storage.run_direct_llm(body.get("prompt", "")))
                if path == "/api/prompt":
                    # A building binds its materials to textures that exist.
                    # The model cannot know their names unless it is told, so
                    # the workspace's own texture assets ride along.
                    if "textures" not in body:
                        body["textures"] = storage.list_textures()
                    # (2026.12.16-5) THE BANK VOCABULARY RIDES ALONG TOO.
                    # A model's events may fire fx=/sfx= that live in bank
                    # assets - the AI can only pick real names if it is told
                    # them; and a bank's example=<model> can only name a real
                    # model if it sees the workspace's model list.
                    try:
                        _libs = storage.library_bank_defs()
                        body["_bankFx"] = {n: v["bank"] for n, v in _libs.get("fx", {}).items()}
                        body["_bankSfx"] = {n: v["bank"] for n, v in _libs.get("sfx", {}).items()}
                        body["_modelNames"] = [m["name"] for m in _libs.get("models", [])]
                    except Exception:
                        pass
                    # The prompt states the real folder tree and where this
                    # asset lives, so replies can file things somewhere that
                    # exists instead of inventing paths.
                    body["_folders"] = storage.list_folders()
                    pid = (body.get("projectId") or "").strip()
                    body["_openFolder"] = ""
                    if pid:
                        boot = storage.get_bootstrap_state()
                        body["_openFolder"] = ((boot.get("projects") or {}).get(pid) or {}).get("folder") or ""
                        # A folder animation lock means the model is expected
                        # to arrive WITH its clips: force the clips section on
                        # and let the prompt state the required set + each
                        # description. The compile report judges the answer
                        # against the same lock - one round, finished asset.
                        # (2026.12.16-7) THE FOLDER'S POLICIES + SHAPE
                        # BUDGET ride the prompt: a bank in a scope with a
                        # vfx/sfx policy is told the required triggers, the
                        # palette and the ceilings it must satisfy, and every
                        # model is told the complexity default in force (5 of
                        # 5 unless the folder clamps it).
                        try:
                            body["_vfxPolicy"] = storage.vfx_policy_for_folder(body["_openFolder"])
                            body["_sfxPolicy"] = storage.sfx_policy_for_folder(body["_openFolder"])
                            body["_shapeControls"] = storage.shape_controls_for_folder(body["_openFolder"])
                        except Exception:
                            pass
                        # (2026.12.23-6) TARGET_SIZE REACHES THE PROMPT: the
                        # resolved scope setting for THIS asset rides the
                        # payload; prompts.py turns it into the operator
                        # scale-target contract line.
                        try:
                            body["_targetSize"] = storage.resolved_target_size(pid)
                        except Exception:
                            pass
                        try:
                            alock = storage.resolved_anim_lock(pid)
                        except Exception:
                            alock = {"clips": []}
                        if alock.get("clips"):
                            body["_animLock"] = alock
                            body["wantClips"] = True
                            names = [c["name"] for c in alock["clips"]]
                            asked = [c for c in (
                                body.get("clips") if isinstance(body.get("clips"), list)
                                else [s.strip() for s in re.split(r"[,\n]", body.get("clips") or "") if s.strip()]
                            ) if c and c not in names]
                            body["clips"] = names + asked
                    return self._send_json(build_engineered_prompt(body))
                if path == "/api/style-prompt":
                    # (2026.12.15-1) POST: the section-scoped round the
                    # inline wells use - {section, brief, current} teaches
                    # ONE section's schema with its current values; no
                    # section = the whole-spec prompt as JSON POST.
                    if body.get("section"):
                        from studio.guides import style_section_prompt
                        r = style_section_prompt(str(body.get("section")),
                                                 str(body.get("brief") or ""),
                                                 body.get("current"))
                        if not r:
                            return self._send_json(
                                {"ok": False,
                                 "error": "unknown section - use palette, "
                                          "budget, prose or omit for all"}, 400)
                        return self._send_json(
                            {"ok": True, "prompt": r["prompt"],
                             "length": len(r["prompt"]),
                             "section": body.get("section")})
                    txt = STYLE_SPEC_PROMPT.format(
                        brief=str(body.get("brief") or "")
                        or "(none given - ask the operator what look they "
                           "want, or propose a sensible default and say so "
                           "in notes)")
                    return self._send_json({"ok": True, "prompt": txt,
                                            "length": len(txt)})

                if path == "/api/style-parse":
                    spec, err = extract_json(body.get("text", ""))
                    if spec is None:
                        return self._send_json(
                            {"ok": False,
                             "error": f"Could not read a JSON style spec: {err}"}, 400)
                    return self._send_json(style_spec_to_lock(spec))
                return self._send_json({"ok": False, "error": f"Unknown POST route {path}"}, 404)
            except ConnectionError:
                # The client is already gone; _send_bytes ate the write
                # failure, and there is no point building an error reply
                # for an audience that left. Do not let this reach
                # socketserver's handle_error - that is the traceback spam.
                self.close_connection = True
            except Exception as exc:
                try:
                    return self._send_json({"ok": False, "error": str(exc)}, 400)
                except (ConnectionError, OSError):
                    self.close_connection = True

        def log_message(self, fmt, *args):
            pass

    return StudioHandler
