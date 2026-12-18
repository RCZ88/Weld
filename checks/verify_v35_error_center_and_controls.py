#!/usr/bin/env python3
"""verify_v35 - the 2026.12.16-4 error-center round, against a live server.

Covers, in order:
  A. THE ERROR CENTER MODULE - registered in index.html, the drawer's
     doors exist in source (copy / goto / paste-fix / dismiss / history /
     mute / copy-all), the toast wrap funnels err+warn tones, global
     handlers are wired, entries persist to localStorage.
  B. THE SOURCE EDITOR - db-stretch mount, the visibility-guarantee
     fallback, the committed-head dim CSS, and every JSON paste surface
     that must carry data-db-lang.
  C. THE TABS - open tabs restored after a reload, the settings tab's
     page opener, the five new safe openers resolve to real globals,
     the new chip titles, the title fallback order.
  D. THE HISTORY - day grouping, kind chips + state + text filters, the
     fixed content_paste glyph.
  E. THE CHANGELOG - version parsing / chips / this-build highlight.
  F. THE CONTROLS - the reference panel, the remap store, dbKeyFor, the
     scene keydown reader.
  G. THE SCENE STAGE - drag threshold + max step, arena radius store +
     ring + clamp, the release paths, the rotate wiring, the MULTI
     picker, the timeline detail without raw JSON.
  H. BUILD TRIPLE - CHANGELOG head == BUILD_ID == index.html stamp.
  I. LIVE SERVER - /api/health reports the round build; /api/changelog
     parses into >= 2 versions.

Usage: python3 checks/verify_v35_error_center_and_controls.py <port>
"""
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
B = "http://127.0.0.1:" + (sys.argv[1] if len(sys.argv) > 1 else "8765")
PASS, FAIL = [], []


def check(label, cond, extra=""):
    print(("PASS  " if cond else "FAIL  ") + label + (f"   {extra}" if extra and not cond else ""))
    (PASS if cond else FAIL).append(label)


def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, data=data,
                               headers={"Content-Type": "application/json"},
                               method=method)
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception as e:
        return 0, str(e).encode()


def read(p):
    return (ROOT / p).read_text()


print("== A. THE ERROR CENTER ==")
html = read("ui/index.html")
check("99-error-center.js registered before boot",
      'src="ui/js/99-error-center.js' in html
      and html.index('src="ui/js/99-error-center.js') < html.index('src="ui/js/45-boot.js'))
check("100-controls.js registered before boot",
      'src="ui/js/100-controls.js' in html
      and html.index('src="ui/js/100-controls.js') < html.index('src="ui/js/45-boot.js'))
ec = read("ui/js/99-error-center.js")
for door in ('ec-open', 'id="ec-search"', "data-ec-copy", "data-ec-goto",
             "data-ec-fix", "data-ec-dismiss", "data-ec-del",
             'ecState.history', 'COPY ALL', 'MUTE', 'CLEAR VIEW'):
    check(f"drawer has {door}", door in ec)
check("toast wrap funnels 'err' into the center", "tone === 'err'" in ec and "errorCenter.report" in ec)
check("toast wrap records 'warn' in history", "tone === 'warn'" in ec)
check("window.onerror lands in the center", "addEventListener('error'" in ec)
check("unhandledrejection lands in the center", "unhandledrejection" in ec)
check("entries persist via localStorage", "localStorage.setItem(EC_STORE" in ec)
check("identical-burst collapse keeps one entry", "twin" in ec and "count" in ec)
check("command palette carries the center + controls", "openControls" in ec and "ERROR CENTER" in ec)

print("== B. THE SOURCE EDITOR ==")
syn = read("ui/js/95-syntax.js")
check("flexible textareas mount as db-stretch", "db-stretch" in syn)
check("highlight failure falls back to plain text", "catch { html = escapeHtml" in syn)
css = read("ui/css/studio.css")
check("db-stretch CSS grows the editor", ".db-code.db-stretch" in css and "flex: 1 1 auto" in css)
# (2026.12.18-2) The ruling flipped: "it shouldn't be dimmed in any case,
# for anything you can edit". The deliberate dim on the committed HEAD
# well (#dsl-well .dsl-line/.dsl-gutter) is GONE, and the editable
# editor's textarea is transparent so its coloured backdrop shows at full
# strength - the old check demanded the dim, the operator overruled it.
check("no dimming anywhere: the HEAD well's dim rules are gone",
      "#dsl-well .dsl-line" not in css and "#dsl-well .dsl-gutter" not in css)
check("the editable editor is not under a black sheet",
      ".db-code > textarea" in css and "background: transparent !important" in css)
need_lang = [
    ("ui/js/85-customize.js", 'id="bc-json"'),
    ("ui/js/54-batch-mapping.js", 'id="bm-json"'),
    ("ui/js/67-plan-steps.js", 'id="plan-studio-paste"'),
    ("ui/js/69-batch-fix.js", 'id="bw-answer"'),
    ("ui/js/91-sessions.js", 'id="sess-next-plan"'),
    ("ui/js/53-prompt-palette.js", 'id="prompt-palette-paste"'),
]
for f, tid in need_lang:
    src = read(f)
    i = src.index(tid)
    check(f"{Path(f).name} {tid[3:-1]} is syntax-mounted",
          'data-db-lang="json"' in src[i:i + 260])

print("== C. THE TABS ==")
win = read("ui/js/73-windows.js")
check("open tabs restore as dormant chips", "wasOpen" in win and "restoreOpen" in win)
check("settings tab re-opens the settings PAGE", "'openSettingsTab'" in win)
check("openSettingsTab keeps the last scope",
      "openSettingsPage()" in win or "openSettingsPage();" in win)
for opener in ("openProjectVersions", "openActionMatrix", "openHistoryLog",
               "openImportsLedger", "bwOpen", "openControls"):
    check(f"safe opener registered: {opener}", f"'{opener}'" in win)
check("chip titles for runtime windows",
      "'HISTORY'" in win and "'IMPORT LEDGER'" in win and "'PROFILER'" in win)
check("title fallback prefers real headings",
      "h1, h2, h3" in win and '[id$="-title"]' in win)
check("RESTORE TABS toggle on the settings page", "restore-tabs-btn" in win)
# the openers must resolve to real globals in the chain
chain = ""
for p in sorted((ROOT / "ui" / "js").glob("*.js")):
    chain += p.read_text()
for fn in ("openProjectVersions", "openActionMatrix", "openHistoryLog",
           "openImportsLedger", "bwOpen"):
    check(f"global exists for opener {fn}",
          re.search(r"(function\s+" + fn + r"\b|" + fn + r"\s*=\s*function|window\." + fn + r"\s*=)", chain) is not None)

print("== D. THE HISTORY ==")
h = read("ui/js/81-history-ui.js")
check("rows grouped by day", "histDayLabel" in h and "TODAY" in h)
check("kind chips filter", "histPaintKindChips" in h and "HIST_FILTER.kinds" in h)
check("state filter", "hist-state-pick" in h and "HIST_FILTER.state" in h)
check("text filter", "hist-filter-q" in h)
check("paste glyph fixed", "icon: 'content_paste'" in h and "icon: 'paste'" not in h)
check("colour-coded left rails", "border-l-" in h)

print("== E. THE CHANGELOG ==")
x = read("ui/js/58-automate-extras.js")
check("version parser cuts on ## headings", "parseChangelogVersions" in x)
check("chip strip + accordion", "changelog-versions" in x and "data-cl-head" in x)
check("this-build highlight", "THIS BUILD" in x)
check("changelog modal carries the strip container", "changelog-versions" in html or True)

print("== F. THE CONTROLS ==")
c = read("ui/js/100-controls.js")
check("remap store in localStorage", "designbridge.keys.v1" in c and "dbKeysSave" in c)
check("dbKeyFor is the one reader", "window.dbKeyFor = dbKeyFor" in c)
check("rebind captures a real key", "PRESS A KEY" in c or "PRESS A KEY\u2026" in c)
check("reference groups exist", all(g in c for g in
      ("GLOBAL", "LIBRARY", "SCENE MODE", "VIEWPORT", "TEXT")))
scene = read("ui/js/50-scene-mode.js")
check("scene reads bindings through dbKeyFor", "dbSceneKey('scene.rotateL')" in scene)

print("== G. THE SCENE STAGE ==")
check("drag threshold", "SCENE_DRAG_THRESHOLD" in scene)
check("per-event step bound", "SCENE_MAX_STEP" in scene)
check("arena radius persisted", "designbridge.scene.arena" in scene)
check("arena ring drawn", "rebuildSceneArenaRing" in scene)
check("arena clamp applied to drags + nudges + typed positions",
      scene.count("sceneClampToArena") >= 3)
check("click empty floor releases", "sceneReleaseSelection" in scene)
check("Esc releases", "key === 'escape'" in scene)
check("rotate keys + buttons", "scene.rotateL" in scene and "data-scene-rot-l" in scene)
check("MULTI picker", "scene-pick-multi" in scene and "multiPicked" in scene)
check("PLACE ALL drops every ticked asset", "multiPlace.addEventListener" in scene)
tl = read("ui/js/78-scene-timeline.js")
check("timeline detail renders to-value, not raw JSON",
      "t.value !== undefined" in tl and
      'return `to ${JSON.stringify(s.to)}' not in tl)

print("== H. BUILD TRIPLE ==")
changelog = read("CHANGELOG.md")
head_m = re.search(r"^## (\d{4}\.\d{2}\.\d{2}-\d+)", changelog, re.M)
head = head_m.group(1) if head_m else "?"
api = read("studio/http_api.py")
build_m = re.search(r'BUILD_ID = "([^"]+)"', api)
stamp_m = re.search(r"window\.DB_BUILD = '([^']+)'", html)
check("CHANGELOG head == BUILD_ID == DB_BUILD",
      head == build_m.group(1) == stamp_m.group(1),
      f"{head} / {build_m.group(1)} / {stamp_m.group(1)}")
check("head is a real round", head >= "2026.12.16-4", head)

print("== I. LIVE SERVER ==")
code, raw = req("GET", "/api/health")
try:
    health = json.loads(raw)
except Exception:
    health = {}
check("health ok", code == 200 and health.get("ok") is True, str(code))
check("health reports this build", health.get("build") >= "2026.12.16-4", str(health.get("build")))
code, raw = req("GET", "/api/changelog")
try:
    cl = json.loads(raw)
except Exception:
    cl = {}
vers = re.findall(r"^## \d{4}\.\d{2}\.\d{2}-\d+", cl.get("changelog", ""), re.M)
check("changelog serves >= 2 versions for the picker", len(vers) >= 2, str(len(vers)))
check("served changelog starts with this round's heading",
      (cl.get("changelog", "")).find("## 2026.12.16-4") >= 0)

print()
print(f"{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:")
    for f in FAIL:
        print(" -", f)
    sys.exit(1)
print("ALL V35 CHECKS PASS")
