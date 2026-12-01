"""HTTP routing and static file serving

Split from the original single-file studio_server.py; the code is unchanged,
only reorganised. See studio/README_STUDIO.md for the module map.
"""

import argparse
import base64
import datetime
import gzip
import hashlib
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
from studio.runbook import plan_runbook, runbook_prompt
from studio.storage import StudioStorage



# The bundle root: the directory that holds studio_server.py,
# designbridge.py and the ui/ folder. http_api.py lives one level
# down inside studio/, so its own parent is the root.
SCRIPT_DIR = Path(__file__).resolve().parent.parent

# One identity for the whole bundle. Bumped on every delivery; the UI
# shows it in the header (#build-stamp) and /api/health reports it, so
# "which build is running?" always has a one-glance answer. Keep it in
# sync with the stamp in ui/index.html when you bump it.
BUILD_ID = "2026.12.2-1"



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
    plain dict: what, name, folder, track, q (a JSON query for agents)."""
    def one(key, default=""):
        v = params.get(key)
        if isinstance(v, list):
            return str(v[0]) if v else default
        return str(v if v is not None else default)

    what = one("what", "assets").strip().lower()
    name = one("name").strip()
    folder = one("folder").strip().rstrip("/")
    track = one("track").strip().lower()
    after = one("after").strip()      # 2026-12-01 or full ISO stamp
    before = one("before").strip()
    day = one("day").strip()          # one specific date
    order = one("order", "").strip().lower()   # newest | oldest

    # An agent may send the whole question as one JSON blob:
    #   /api/query?q={"what":"assets","folder":"mobs"}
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
            "head": p.get("headCommitId") or "", "updated": p.get("updated") or "",
            "created": p.get("createdAt") or "",
        }

    out = {"ok": True, "what": what, "build": BUILD_ID}

    if what in ("assets", "list", "items"):
        rows = []
        for pid, p in projects.items():
            r = _asset_row(pid, p)
            if folder and not (r["folder"] == folder or r["folder"].startswith(folder + "/")):
                continue
            if track and track != "any" and r["track"].lower() != track:
                continue
            if name and name.lower() not in r["name"].lower():
                continue
            # Date selection: created stamps answer "what did I make
            # that day"; updated stamps answer "what is fresh right now".
            stamp = r["created"] if day else (r["updated"] or r["created"])
            if not _date_ok(stamp):
                continue
            rows.append(r)
        if order in ("newest", "oldest"):
            key = lambda r: (r.get("created") or "")
            rows.sort(key=key, reverse=(order == "newest"))
        else:
            rows.sort(key=lambda r: (r["folder"], r["name"].lower()))
        out["assets"] = rows
        out["count"] = len(rows)
        out["filters"] = {k: v for k, v in (("after", after), ("before", before),
                                             ("day", day), ("order", order)) if v}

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
                         " stats."}
    return out



def make_handler(storage: StudioStorage, html_path: Path):
    class StudioHandler(BaseHTTPRequestHandler):
        # Content types that are worth gzipping. Mesh payloads, bootstrap
        # JSON and the UI files are all text; on a localhost link the win is
        # not bandwidth but parse-and-copy time on big libraries, where the
        # uncompressed bootstrap ran past a megabyte.
        _COMPRESSIBLE = ("application/json", "text/", "application/javascript",
                         "image/svg+xml")

        def _send_bytes(self, body: bytes, ctype: str, code: int = 200, extra_headers: dict = None):
            head_only = getattr(self, "_head_only", False)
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


                if path == "/api/bootstrap":
                    return self._send_json(storage.get_bootstrap_state())

                if path == "/api/query":
                    # The read side, as a GET: assets, the folder tree, one
                    # asset, textures, locks, scenes, worlds, sources, the
                    # automation history, stats. A question, never an action.
                    from urllib.parse import parse_qs as _pq
                    return self._send_json(query_state(storage, _pq(parsed.query)))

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

                if path == "/api/sources":
                    return self._send_json(storage.sources_overview())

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

                if path == "/api/style-prompt":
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
                    if len(parts) == 4:
                        _, _, pid, cid = parts
                        raw = storage.preview_png(pid, cid)
                        if raw:
                            return self._send_bytes(raw, "image/png", 200, {"Cache-Control": "no-store"})
                    return self._send_bytes(b"", "image/png", 404)

                if path.startswith("/api/imported/"):
                    tid = unquote(path.rsplit("/", 1)[-1])
                    if tid.endswith(".png"):
                        tid = tid[:-4]
                    raw = storage.imported_png(tid)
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
                    return self._send_bytes(data, ctype, 200,
                                            {"Content-Disposition": f'attachment; filename="{fname}"'})

                if path.startswith("/api/export/"):
                    parts = [unquote(x) for x in path.split("/") if x]
                    # /api/export/<project_id>/repo.zip
                    if len(parts) == 4 and parts[3] == "repo.zip":
                        data, ctype, fname = storage.build_repo_zip(parts[2])
                        return self._send_bytes(data, ctype, 200, {"Content-Disposition": f'attachment; filename="{fname}"'})
                    # /api/export/<project_id>/<commit_id>/<fmt>
                    if len(parts) == 5:
                        _, _, pid, cid, fmt = parts
                        data, ctype, fname = storage.build_export_bytes(pid, cid, fmt)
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
            parsed = urlparse(self.path)
            path = parsed.path
            parts = [unquote(x) for x in path.split("/") if x]
            try:
                body = self._read_json()

                # ---- AUTOMATION HISTORY ---------------------------------
                # What has been done and how much of it: every executed
                # plan page, newest first. POST {"action":"clear"} wipes it.
                if path == "/api/automation/history":
                    if str(body.get("action") or "").strip() == "clear":
                        return self._send_json(storage.clear_automation())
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
                    # never disagree about what a fill does.
                    return self._send_json(storage.apply_world_ops(
                        body, apply=str(body.get("apply", "true")).lower() not in
                        ("false", "0", "no")))
                if path == "/api/world/prompt":
                    from studio.prompts import world_prompt
                    return self._send_json({
                        "ok": True, "prompt": world_prompt(storage),
                        "length": len(world_prompt(storage))})

                # ---- library cleanup: scan (read-only) and apply -------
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
                    # resolves onto it and from where.
                    aid = (body.get("projectId") or
                           (urlparse(self.path).query or "").replace("asset=", "")).strip()
                    out = {"ok": True, "settings": storage.list_scope_settings()}
                    if aid:
                        out["resolved"] = storage.resolved_settings(aid)
                        out["bindings"] = storage.resolved_slot_bindings(aid)
                    return self._send_json(out)
                if path == "/api/scopes/set":
                    return self._send_json(storage.set_scope_setting(
                        body.get("scope") or "", body.get("key") or "",
                        body.get("value")))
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
                        storage.set_meta(pid, "texture_intent", {
                            "target": tgt,
                            "wrap": str(body.get("wrap") or "around"),
                            "note": str(body.get("note") or ""),
                        })
                    return self._send_json({"ok": True, "intent": storage.texture_intent(pid)})

                if path == "/api/slots":
                    return self._send_json(storage.asset_slots(
                        (body.get("projectId") or "").strip()))

                if path == "/api/slotmap/prompt":
                    # Every door asks in the SAME multi-asset shape, whether
                    # the scope is one asset, a selection, or the whole
                    # workspace: one format taught once, one door to paste
                    # the answer back into. A single asset is just a batch
                    # of one, and the reply still names its asset so it can
                    # be pasted anywhere.
                    ids = [str(x) for x in (body.get("projectIds") or []) if str(x).strip()]
                    open_pid = (body.get("projectId") or "").strip()
                    tg = storage.slotmap_targets(ids or None,
                                                 (body.get("workspaceId") or "").strip())
                    if not tg:
                        return self._send_json({"ok": False, "error":
                            "No models or props with colour slots to map. A "
                            "building binds its textures in its own source."}, 400)
                    if open_pid:
                        for t in tg:
                            if t["id"] == open_pid:
                                t["open"] = True
                        # The open asset is listed even when a selection
                        # narrowed the scope, so the ask line stays true.
                        if ids and not any(t.get("open") for t in tg):
                            extra = storage.slotmap_targets([open_pid])
                            for t in extra:
                                t["open"] = True
                            tg = sorted(tg + extra, key=lambda d: d["name"].lower())
                    if ids:
                        idset = {i for i in ids}
                        for t in tg:
                            if t["id"] in idset:
                                t["selected"] = True
                    if ids:
                        names = ", ".join(t["name"] for t in tg if t.get("selected")) or "(none)"
                        ask = f"these {len(ids)} selected asset(s): {names}"
                    elif open_pid and any(t.get("open") for t in tg):
                        nm = next(t["name"] for t in tg if t.get("open"))
                        if len(tg) > 1:
                            ask = (f"the open asset {nm}. The others are listed for context - "
                                   "bind them only if the plan clearly calls for it, and say so")
                        else:
                            ask = f"the open asset {nm}"
                    else:
                        ask = "every asset listed below"
                    return self._send_json({"ok": True, "count": len(tg),
                        "assets": [{"id": t["id"], "name": t["name"],
                                    "kind": t["kind"],
                                    "slots": len(t["slots"])} for t in tg],
                        "prompt": slotmap_prompt_batch(
                            tg, storage.usable_textures("", body.get("scope") or ""),
                            ask=ask)})

                if path == "/api/slotmap/preview":
                    # Same parser and validator as apply, with nothing written.
                    # The paste dialog can then show exactly which asset each
                    # colour is going to before the operator commits.
                    return self._send_json(storage.plan_slotmap_batch(
                        body, body.get("text") or "", apply=False))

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
                    # server and the UI holds none of it.
                    boot = storage.get_bootstrap_state()
                    rows = [{"name": p.get("name") or pid, "id": pid,
                             "folder": p.get("folder") or "",
                             "kind": (p.get("track") or "").lower()}
                            for pid, p in (boot.get("projects") or {}).items()]
                    txt = jsonpick_prompt(rows)
                    return self._send_json({"ok": True, "prompt": txt, "length": len(txt)})

                if path == "/api/runbook/prompt":
                    # The one prompt that turns an AI loose on the whole
                    # studio: a numbered plan of operations, pasted back once.
                    return self._send_json({"ok": True,
                        "prompt": runbook_prompt(storage, body),
                        "length": len(runbook_prompt(storage, body))})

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
                    res = plan_runbook(storage, body, body.get("text") or "", apply=True,
                                       from_step=body.get("from"), to_step=body.get("to"))
                    if not res.get("ok"):
                        return self._send_json(res, 400)
                    return self._send_json(res)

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
                    pid = (body.get("projectId") or "").strip()
                    binds = storage.get_meta(pid, "slot_bindings") or {}
                    hx = str(body.get("hex") or "").upper()
                    tex = str(body.get("texture") or "")
                    if tex:
                        binds[hx] = tex
                    else:
                        binds.pop(hx, None)
                    storage.set_meta(pid, "slot_bindings", binds)
                    return self._send_json(storage.asset_slots(pid))

                if path == "/api/textures/imported":
                    return self._send_json({"ok": True,
                                            "textures": storage.list_imported_textures()})

                if path == "/api/textures/import":
                    # The PNG arrives base64 so it rides the same JSON POST
                    # path as everything else - no multipart parser needed.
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
                        body.get("note") or ""))

                if path == "/api/textures/imported/delete":
                    return self._send_json(storage.delete_imported_texture(
                        (body.get("id") or "").strip()))

                if path == "/api/textures/usable":
                    return self._send_json({"ok": True,
                        "textures": storage.usable_textures(
                            (body.get("target") or "").strip(),
                            (body.get("scope") or "").strip(),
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
                    folder = (body.get("folder") or "").strip()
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

                # ---- the batch model prompt: grammar once ------------------
                if path == "/api/prompt/batch":
                    body["_folders"] = storage.list_folders()
                    folder = (body.get("folder") or "").strip()
                    body["animLock"] = storage.anim_lock_for_folder(folder)
                    return self._send_json(build_batch_prompt(body))

                # ---- clipboard + undo --------------------------------------
                if path == "/api/undo":
                    return self._send_json(storage.undo())
                if path == "/api/redo":
                    return self._send_json(storage.redo())
                if path == "/api/undo/state":
                    return self._send_json({"ok": True,
                                            **storage.undo_state()})
                if path == "/api/assets/copy":
                    return self._send_json(storage.copy_assets(body))
                if path == "/api/assets/move":
                    return self._send_json(storage.move_assets(
                        body.get("ids") or [], body.get("folder") or ""))
                if path == "/api/folders/move":
                    return self._send_json(storage.move_folder(
                        body.get("from") or "", body.get("to") or ""))

                if path == "/api/compile":
                    return self._send_json(storage.compile_and_save(body))
                if path == "/api/llm/run":
                    return self._send_json(storage.run_direct_llm(body.get("prompt", "")))
                if path == "/api/prompt":
                    # A building binds its materials to textures that exist.
                    # The model cannot know their names unless it is told, so
                    # the workspace's own texture assets ride along.
                    if "textures" not in body:
                        body["textures"] = storage.list_textures()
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
                if path == "/api/style-parse":
                    spec, err = extract_json(body.get("text", ""))
                    if spec is None:
                        return self._send_json(
                            {"ok": False,
                             "error": f"Could not read a JSON style spec: {err}"}, 400)
                    return self._send_json(style_spec_to_lock(spec))
                return self._send_json({"ok": False, "error": f"Unknown POST route {path}"}, 404)
            except Exception as exc:
                return self._send_json({"ok": False, "error": str(exc)}, 400)

        def log_message(self, fmt, *args):
            pass

    return StudioHandler
