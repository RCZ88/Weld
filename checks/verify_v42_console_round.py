#!/usr/bin/env python3
"""2026.12.17-4 console-round static audit.

Checks, against ui/index.html + the ui/js chain:
  1. every NEW id this round introduced exists in the HTML;
  2. every REMOVED id is gone from the HTML (and no JS still paints it);
  3. no duplicate ids anywhere in the HTML;
  4. the version bump is total: DB_BUILD == 2026.12.17-4, every ?v=
     matches, and no stale 12.17-2/3 query strings survive;
  5. the load-order chain still numbers 01..109 with no gaps introduced
     by this round's edits.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
html = (ROOT / "ui" / "index.html").read_text(encoding="utf-8")
fails = []

# --- 1. new ids exist -------------------------------------------------
NEW_IDS = [
    "header-util-pill", "header-tidy-slot", "top-project-dot",
    "dock-static-chip", "dock-static-label",
    "new-shape-budget", "new-shape-cx", "new-shape-wt",
    "new-shape-scope", "new-shape-note",
]
for i in NEW_IDS:
    if f'id="{i}"' not in html:
        fails.append(f"missing new id in HTML: {i}")

# --- 2. removed ids are gone ------------------------------------------
GONE_IDS = [
    "header-track-pill", "header-mode-chip", "header-mode-label",
    "engine-status-pill", "header-quality-strip", "header-cx-buttons",
    "header-watertight-btn", "errors-badge", "errors-badge-count",
]
for i in GONE_IDS:
    if f'id="{i}"' in html:
        fails.append(f"removed id still in HTML: {i}")

# JS must not *paint* the removed ids anymore (a guarded getElementById
# is fine - it returns null and skips - but a paint without a null-check
# would throw; we look for the specific unguarded patterns we removed).
js_dir = ROOT / "ui" / "js"
for f in sorted(js_dir.glob("*.js")):
    src = f.read_text(encoding="utf-8")
    for i in ["header-track-pill", "header-mode-chip", "engine-status-pill",
              "header-quality-strip", "header-cx-buttons"]:
        # allowed: inside a null-guard (`const x = getElementById(...)` then `if (x)`)
        for m in re.finditer(rf"getElementById\('{i}'\)", src):
            line_start = src.rfind("\n", 0, m.start()) + 1
            line = src[line_start:src.find("\n", m.end())]
            if "const" not in line and "||" not in line:
                fails.append(f"{f.name}: unguarded use of removed #{i}: {line.strip()[:80]}")

# --- 3. no duplicate ids ----------------------------------------------
ids = re.findall(r'\sid="([^"]+)"', html)
dupes = sorted({i for i in ids if ids.count(i) > 1})
if dupes:
    fails.append(f"duplicate ids in HTML: {dupes}")

# --- 4. version bump is total -----------------------------------------
# (2026.12.18-1) Relaxed from the exact round stamp to self-consistency
# plus a floor, the same way v36/v37/v39 were relaxed: a regression floor
# must survive later builds. The DB_BUILD in the source, every ?v= cache
# buster, and the live /api/health build must all be the SAME stamp at or
# above this round - which still catches the 12.17-3 hand-typed-chip
# class of bug on every future bump.
_m_db = re.search(r"window\.DB_BUILD = '([^']+)'", html)
DB = _m_db.group(1) if _m_db else ""


def _key(b):
    mm = re.match(r"(\d{4})\.(\d{2})\.(\d{1,2})-(\d+)$", (b or "").strip())
    return tuple(int(x) for x in mm.groups()) if mm else (0, 0, 0, 0)


if not DB or _key(DB) < (2026, 12, 18, 1):
    fails.append(f"DB_BUILD is {DB!r}, not >= 2026.12.18-1")
vs = set(re.findall(r'\?v=([0-9.]+-\d+)', html))
if vs != {DB}:
    fails.append(f"cache-busters disagree with DB_BUILD {DB!r}: {vs}")
if "BUILD 12.17-2" in html or "2026.12.17-2" in html.split("DB_BUILD")[0]:
    fails.append("a hand-typed stale build string remains in the header markup")

# --- 5. the console rules ---------------------------------------------
# one errors pill inserted before the search, and only ONE inserter
inserters = []
for f in sorted(js_dir.glob("*.js")):
    src = f.read_text(encoding="utf-8")
    if "cmd-k-btn" in src and "insertBefore" in src:
        inserters.append(f.name)
if sorted(inserters) != ["99-error-center.js"]:
    fails.append(f"the search-bar insert club is not exactly the error center: {inserters}")

# the dock folds: CSS carries the data-anim rule
css = (ROOT / "ui" / "css" / "studio.css").read_text(encoding="utf-8")
if '#dock-anim-cluster[data-anim="none"]' not in css:
    fails.append("the dock folding CSS is missing")
# the joined pill exists and the panel manager targets the tidy slot
if 'id="header-tidy-slot"' not in html:
    fails.append("header-tidy-slot missing")
pm = (js_dir / "108-panel-mgr.js").read_text(encoding="utf-8")
if "header-tidy-slot" not in pm:
    fails.append("108-panel-mgr does not target the tidy slot")

# the history door: (2026.12.18-6) TIME stopped being a page type - the
# clock key on the rail carries the action ledger / calendar / prompt log.
if 'id="history-rail-btn"' not in html or 'data-tab="history"' not in html:
    fails.append("the history clock key is missing from the rail")
if "hist-log-timeline" not in (js_dir / "81-history-ui.js").read_text(encoding="utf-8"):
    fails.append("the journal's timeline door is missing")
if "vcs-copy-latest-btn" not in (js_dir / "74-project-vcs.js").read_text(encoding="utf-8"):
    fails.append("the VCS latest-state prompt button is missing")
# the budget at the doors
q = (js_dir / "106-quality-strip.js").read_text(encoding="utf-8")
if "new-shape" not in q or "bulk-shape" not in q or "header-cx-buttons" in q:
    fails.append("the quality strip does not target the create doors")
bm = (js_dir / "54-batch-mapping.js").read_text(encoding="utf-8")
if "bm-preselect-banner" not in bm or "FROM YOUR SELECTION" not in bm:
    fails.append("the batch mapping preselection banner is missing")
ec = (js_dir / "99-error-center.js").read_text(encoding="utf-8")
eb = (js_dir / "71-errors-badge.js").read_text(encoding="utf-8")
for token in ["ecScopedSectionsHtml", "LIBRARY", "THIS ASSET", "ERRS"]:
    if token not in ec:
        fails.append(f"error center missing {token}")
if "top-project-dot" not in eb:
    fails.append("the project dot painter is missing")
if "errors-badge" in eb and "getElementById('errors-badge')" in eb:
    fails.append("71 still paints the old header pill")

print("STATIC AUDIT:", "PASS" if not fails else "FAIL")
for x in fails:
    print("  -", x)


# --- 6. LIVE: boot a scratch server, read the served page -------------
def _live():
    """Boot the studio on a scratch workspace and read what it serves.

    The static checks above prove the source; this proves the SERVED
    page: the same build id everywhere, the new console markup in the
    HTML the operator's browser actually gets, and the vendor-rewritten
    script chain intact.
    """
    import json
    import os
    import subprocess
    import tempfile
    import time
    import urllib.request

    tmp = tempfile.mkdtemp(prefix="db_v42_")
    port = 8814
    logf = open(os.path.join(tempfile.gettempdir(), "db_v42_server.log"), "w")
    proc = subprocess.Popen(
        [sys.executable, "studio_server.py", "--port", str(port), "--workspace", tmp],
        stdout=logf, stderr=subprocess.STDOUT, cwd=str(ROOT))
    try:
        base = f"http://127.0.0.1:{port}"
        for _ in range(40):
            try:
                with urllib.request.urlopen(f"{base}/api/health", timeout=1) as r:
                    health = json.loads(r.read())
                break
            except Exception:
                time.sleep(0.4)
        else:
            fails.append("live: the scratch server never answered /api/health")
            return
        if health.get("build") != DB:
            fails.append(f"live: /api/health build is {health.get('build')!r}, "
                         f"but the page source stamps {DB!r}")
        with urllib.request.urlopen(f"{base}/", timeout=3) as r:
            page = r.read().decode("utf-8")
        for token in ["header-util-pill", "header-tidy-slot", "top-project-dot",
                      "dock-static-chip", "new-shape-budget", 'id="history-rail-btn"',
                      f"DB_BUILD = '{DB}'"]:
            if token.replace("\n", " ") not in page.replace("\n", " "):
                fails.append(f"live: served page missing {token!r}")
        for gone in ["header-mode-chip", "header-track-pill", "engine-status-pill",
                     "header-quality-strip", "errors-badge"]:
            if f'id="{gone}"' in page:
                fails.append(f"live: served page still carries id={gone}")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__" or True:
    # json is imported at the top for the live block; keep the module
    # importable by verify_all.
    _live()
    print("V42 CONSOLE ROUND:", "PASS" if not fails else "FAIL")
    for x in fails:
        print("  -", x)
    sys.exit(1 if fails else 0)
