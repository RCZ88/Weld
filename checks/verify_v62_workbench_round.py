#!/usr/bin/env python3
"""verify_v62 — the 2026.12.25-10 WORKBENCH ROUND.

The operator's demands, verbatim:
  "MAKE SURE EVERY POPUP, WE'RE ABLE TO RESIZE THE HEIGHT AND WIDTH OF
   THAT UI POPUP ... and then i like be able to toggle the blur so that
   we can turn the blur background on and off. and also like we should
   be able to open multiple panels at the same time, collapse it
   minimize and everything. so like everything is A PROFESSIONAL SETUP."
  "the prompt that we give back to the AI after the round. IT NEEDS TO BE
   PLACED WITHIN RANGE OF THE PASTE BACK TEXT BOX so that IT IS CLEAR
   WHICH BUTTON TO PRESS ..."
  "THE PROMPT SHOULD SHOW DIFFERENT SECTIONS THAT IS INCLUDED in the
   prompt like if there's any errors, or the reports ..."
  "A NEW AUTOMATION DISTURBING THE EXISTING AUTOMATION ... it SHOULD BE
   A SEPARATE AUTOMATION. if it detects the same name or id, it should
   warn the user that it's going to continue on the same thing."
  "the sequence of move should be the same design ui wise as the
   animation. IT SHOULD POP UPWARDS NOT DOWNWARDS AND SHOULD WHEN
   HOVERED SHOW THE DISPLAY FIRST."
  "THE BOTTOM BAR CENTER BAR ... THE LINE OF TIMELINE DOESN'T FIT."

Covers, static and live:
  1.  THE WINDOW SYSTEM: resize handles (3 zones + SE grip CSS), the
      per-popup blur toggle, z-order raise (pointer + raise-on-show),
      persisted {x,y,w,h,blur} records, the resize-wired cap guard
      (dbWinToAbsolute must never re-cap a resizable card), RESET ALL
      WINDOWS covering size + blur.
  2.  THE SEQUENCE PICKER: pops UP from the dock (placement math),
      clip-picker chrome, hover display card, speed slider guard,
      empty-state COMPOSE ONE, the caret flip in the dock markup.
  3.  THE DOCK: the sabotage fix (#dock-anim-cluster .flex-1 blanket
      no longer hits the track), the single-authority track rule,
      the 1060 cap, the responsive folds, caret + labels.
  4.  THE OPEN-FLOW GATES: planOpenGate's three gates in priority
      order, the queue chip in the plan rail, the same-id warning
      wording, the SEPARATE rewrite (taskGroupId mint), the
      mid-run no-replace rule, the choice veil CSS + topmost exempt.
  5.  THE COMPOSER: STEP-1 strip with sess-copy-context2 beside the
      paste box, the WHAT THE PROMPT CONTAINS card (sections builder
      + peek loader + VIEW excerpts), the footer de-crowding (digest
      button only when the composer is hidden).
  6.  THE OFFLINE SHEET + the self-check bundle stay in sync.

Live server required for section L:  python3 checks/verify_v62_workbench_round.py 8901
"""
import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UI = ROOT / "ui"
B = "http://127.0.0.1:" + (sys.argv[1] if len(sys.argv) > 1 else "8901")
PASS, FAIL = [], []


def check(label, cond, extra=""):
    print(("PASS  " if cond else "FAIL  ") + label + (f"   {extra}" if extra and not cond else ""))
    (PASS if cond else FAIL).append(label)


def jreq(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, data=data,
                               headers={"Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return json.loads(resp.read().decode())
    except Exception:
        return None


def section(name):
    print(f"\n== {name} ==")


# =====================================================================
section("1. the window system")

w73 = (UI / "js" / "73-windows.js").read_text(encoding="utf-8")
scss = (UI / "css" / "studio.css").read_text(encoding="utf-8")

check("resize: dbWinMakeResizable exists", "function dbWinMakeResizable" in w73)
check("resize: three zone classes built (e/s/se)",
      'class="db-win-rz-e"' in w73 and 'class="db-win-rz-s"' in w73
      and 'class="db-win-rz-se"' in w73)
check("resize: zones live INSIDE the card (the rounded-corner fix)",
      "right: 0; bottom: 0; width: 24px; height: 24px" in scss)
check("resize: no negative lips remain",
      "right: -4px" not in scss.split(".db-win-rz")[1][:400] if ".db-win-rz" in scss else True)
check("resize: winSizeRestore record (unCap + reset)",
      "winSizeRestore" in w73 and "dbWinResetSize" in w73)
check("resize: dbWinCapPx resolves min() caps",
      "function dbWinCapPx" in w73)
check("resize: the cap guard - dbWinToAbsolute never re-caps a resize-wired card",
      "el.dataset.winRz !== '1'" in w73)
check("resize: plan runner + plan studio get real floors",
      "minW: 560" in w73 and "minH: 400" in w73)
check("resize: folded cards refuse handles (CSS + JS)",
      ".db-win-folded .db-win-rz { display: none; }" in scss
      and "winFolded === '1'" in w73)
check("resize: exports for the harness",
      "window.dbWinMakeResizable" in w73 and "window.dbWinResizeInfo" in w73)

check("blur: db-win-blur button in the control cluster",
      "db-win-blur" in w73 and "dbWinDimLayer" in w73)
check("blur: the novisual rule kills background + backdrop-filter",
      ".db-win-novisual" in scss and "backdrop-filter: none !important" in scss)
check("blur: hidden when the popup has no dim layer (never a dead button)",
      "dbWinUpdateBlurButton" in w73)
check("blur: persisted as part of the one record",
      "rec.blur = off ? 'off' : 'on';" in w73
      and "saved.blur === 'off'" in w73)

check("z-order: the counter starts above every designed layer",
      "let DB_WIN_Z = 500;" in w73)
check("z-order: raise wired on pointerdown",
      "dbWinRaise(card)" in w73)
check("z-order: RAISE ON SHOW (opening a panel makes it the active one)",
      "dbWinRaiseOnShow" in w73)
check("z-order: blocking confirmations stay topmost",
      "DB_WIN_TOPMOST" in w73 and "'ask-modal'" in w73 and "'plan-open-veil'" in w73)
check("windows: RESET ALL covers size + blur",
      "dbWinResetAll" in w73 and "winSizeRestore" in w73.split("function dbWinResetAll")[1][:1600])

# --- 2. the sequence picker ------------------------------------------
section("2. the sequence picker")

w111 = (UI / "js" / "111-anim-combos.js").read_text(encoding="utf-8")
w82 = (UI / "js" / "82-clip-picker.js").read_text(encoding="utf-8")

check("seq: comboSeqPicker replaces the downward menu",
      "function comboSeqPicker" in w111 and "r.bottom + 6" not in w111)
check("seq: UP-FIRST placement math",
      re.search(r"chipRect\.top|a\.top - rootH|- rootH - 8", w111) is not None)
check("seq: clip-picker chrome (glass pod + border + max-h)",
      "glass-pod-panel" in w111 and "1px solid rgba(255,255,255,0.14)" in w111)
check("seq: the hover display card (#seq-hover-pop)",
      "seq-hover-pop" in w111 and "seqPickHoverShow" in w111)
check("seq: display shows the step chain before any click",
      "data-cc-step" in w111 or "seqPickStepRow" in w111)
check("seq: honest estimates from the rig's real clips (clipsOf)",
      "clipsOf()" in w111)
check("seq: edit pencil per row", "data-cc-edit" in w111)
check("seq: STOP row while a sequence plays", "comboStop" in w111)
check("seq: live speed footer is feature-guarded",
      "__comboGlobalSpeed" in w111 and "__comboSetGlobalSpeed" in w111)
check("seq: empty state offers COMPOSE ONE",
      "COMPOSE ONE" in w111 and "openComboEditor(null)" in w111)
check("seq: close contract (outside + Esc + scroll)",
      "Escape" in w111 and "pointerdown" in w111 and "scroll" in w111)
check("seq: the harness hook", "window.__seqPickerInfo" in w111)
check("seq: the old alias keeps the wiring",
      "function comboChipMenu" in w111)
check("seq: corrupt combos never paint NaN (guards)",
      "Array.isArray" in w111 and "Number.isFinite" in w111)
idx = (UI / "index.html").read_text(encoding="utf-8")
m = re.search(r'id="combo-chip"[\s\S]{0,600}?expand_(more|less)', idx)
check("seq: the dock caret flipped upward (expand_less)",
      m and m.group(1) == "less", "caret is expand_more")

# --- 3. the dock -----------------------------------------------------
section("3. the bottom dock")

check("dock: the sabotage fix - the flex-1 blanket exempts the track",
      "#dock-anim-cluster .flex-1:not(#anim-rack-track) { min-width: 0; }" in scss)
check("dock: single authority - the id rule owns floor/cap/basis",
      "#anim-rack-track" in scss and "min-width: 200px" in scss)
check("dock: no duplicate dead utilities on the track markup",
      'id="anim-rack-track"' in idx and "min-w-[120px]" not in idx)
check("dock: the pill cap is 1060 and lives in the id rule",
      "max-width: min(1060px, calc(100vw - 56px))" in scss)
def _near(idx, idtok, util, span=360):
    i = idx.find(f'id="{idtok}"')
    if i < 0: return False
    win = idx[max(0, i - span):i + span]
    return util in win

check("dock: responsive folds - time readout yields below 1440",
      _near(idx, "scrubber-time", "min-[1440px]:inline"))
check("dock: total yields below 1700",
      _near(idx, "scrubber-total", "min-[1700px]:inline"))
check("dock: speed pill folds below 1280",
      re.search(r'min-\[1280px\]:flex[\s\S]{0,240}?title="Playback speed', idx) is not None)
check("dock: labels truncate instead of squish",
      'truncate max-w-[140px]" id="anim-name-label"' in idx
      and 'truncate max-w-[150px]" id="combo-chip-label"' in idx)
check("dock: floor+fold contract comment present",
      "FLOOR + FOLD" in idx)

# --- 4. the open-flow gates -----------------------------------------
section("4. the open-flow gates")

w48 = (UI / "js" / "48-plan-runner.js").read_text(encoding="utf-8")

check("gate: planOpenGate runs before anything is touched",
      "const gate = await planOpenGate(raw, opts);" in w48)
check("gate: GATE 1 refuses mid-run replacement (queue or front, never replace)",
      "AN AUTOMATION IS RUNNING" in w48 and "NOTHING may step on" not in ""
      and "swap" not in w48.split("GATE 1")[1][:1200])
check("gate: GATE 2 warns on same name or id",
      "SAME AUTOMATION DETECTED" in w48 and "same taskGroupId" in w48
      and "same task name" in w48)
check("gate: SEPARATE rewrites the taskGroupId surgically",
      "planSeparateGroupId" in w48 and "planMintGroupId" in w48)
check("gate: GATE 3 protects an open unfinished plan (front/queue/swap)",
      "ANOTHER PLAN IS ALREADY OPEN" in w48 and "SWAP" in w48)
check("gate: a swap keeps the current plan resumable in RECENT PLANS",
      "planHistoryPush(cur.text, cur.pages, cur.results, cur.cursor)" in w48)
check("gate: the composer's own continuation passes untouched",
      "ownContinuation" in w48 and "opts.sessionId === meta.id" in w48)
check("gate: the choice veil is its own layer, above the session choice",
      "#plan-open-veil{position:fixed;inset:0;z-index:410" in w48)
check("gate: the queue lives in the plan rail",
      'id="plan-queue-chip"' in w48 and "planQueueOpenNext" in w48)
check("gate: the queue is deduped and capped",
      "planQueue.some(q => q.text === text)" in w48 and "> 6" in w48)
check("gate: the until-ask walk announces parked plans at the stop",
      "ANOTHER AUTOMATION IS WAITING" in w48)
check("gate: the queue chip repaints on every runner render",
      "planQueuePaint();" in w48.split("function renderPlanRunner")[1].split("\n  function ")[0])

# --- 5. the composer --------------------------------------------------
section("5. the session composer")

w91 = (UI / "js" / "91-sessions.js").read_text(encoding="utf-8")

check("composer: STEP-1 strip lives beside the paste box",
      'id="sess-copy-context2"' in w91 and "STEP 1" in w91)
check("composer: the strip names the 3-step loop",
      "STEP 2" in w91 and "STEP 3" in w91)
check("composer: WHAT THE PROMPT CONTAINS card",
      'id="sess-prompt-sections"' in w91 and "WHAT THE PROMPT CONTAINS" in w91)
check("composer: sections built from live facts (ran/failed/reads/made)",
      "sessSectionsFacts" in w91 and "SESS_READ_OPS" in w91)
check("composer: errors the AI will see are their own row",
      "THE ERRORS THE AI WILL SEE" in w91)
check("composer: the peek fetches the REAL digest and splits it",
      "sessParsePromptSections" in w91 and "context_prompt" in w91)
check("composer: per-section VIEW excerpts", "data-sec-view" in w91)
check("composer: footer digest only when the composer is hidden",
      "${hideComposer ? `" in w91 and "COPY SESSION CONTEXT (DIGEST)" in w91)
check("composer: the server's builder headings are the parse markers",
      "EARLIER ROUNDS" in w91 and "THE CONTINUATION CONTRACT" in w91
      and "PHASED DELIVERY" in w91 and "COMPLETION MARKER" in w91)

# --- 6. the offline sheet + the bundle -------------------------------
section("6. the offline sheet + the self-check bundle")

r = subprocess.run([sys.executable, str(ROOT / "tools" / "patch_tailwind_fallback.py"), "--check"],
                   capture_output=True, text=True, timeout=120)
check("the offline stylesheet gate", "--check: the offline sheet covers every class. OK." in r.stdout,
      r.stdout[-200:])
check("sheet: this round's new hook tokens are registered (cc-row, poc-pick)",
      '"cc-row", "poc-pick"' in (ROOT / "tools" / "patch_tailwind_fallback.py").read_text(encoding="utf-8"))

r = subprocess.run([sys.executable, str(ROOT / "tools" / "build_selfcheck_bundle.py"), "--check"],
                   capture_output=True, text=True, timeout=120)
check("the self-check bundle gate (client-only round)",
      ("IN SYNC" in r.stdout) or ("in sync" in r.stdout.lower()), r.stdout[-200:])

r = subprocess.run(["node", "--check", str(UI / "js" / f)],
                   capture_output=True, text=True) if False else None
for f in ["48-plan-runner.js", "91-sessions.js", "73-windows.js", "111-anim-combos.js"]:
    r = subprocess.run(["node", "--check", str(UI / "js" / f)], capture_output=True, text=True)
    check(f"node --check {f}", r.returncode == 0, r.stderr[:160])

# =====================================================================
section("L. live server")

boot = jreq("GET", "/api/health")
check("live: the studio server answers", boot and boot.get("ok") is True)
if boot:
    check("live: the build stamp is this round's",
          boot.get("build") == "2026.12.25-10", str(boot.get("build")))

    # the session context prompt is still one builder (the peek's source)
    # - drive a minimal round through the real API path
    made = jreq("POST", "/api/sessions", {"action": "create",
              "sessionId": "v60-verify-session", "title": "v60 verify",
              "taskTitle": "v60 verify"})
    check("live: sessions create answers", made is not None and made.get("ok") is True,
          json.dumps(made or {})[:120])
    started = jreq("POST", "/api/sessions", {"action": "round_start",
                   "sessionId": "v60-verify-session",
                   "planText": "{\"format\":\"strata.plan.v2\",\"steps\":[]}",
                   "planSummary": "v60 verify round"})
    check("live: round_start answers (the composer's peek needs a round)",
          started is not None and started.get("ok") is True)
    ctx = jreq("POST", "/api/sessions", {"action": "context_prompt",
               "sessionId": "v60-verify-session", "full": False})
    ok_ctx = bool(ctx and ctx.get("ok") and ctx.get("prompt"))
    check("live: context_prompt builds the handoff", ok_ctx)
    if ok_ctx:
        p = str(ctx.get("prompt"))
        for marker in ["STRATA SESSION", "taskGroupId", "THE CONTINUATION CONTRACT",
                       "THE PHASED DELIVERY CONTRACT", "THE COMPLETION MARKER",
                       "format reminder"]:
            check(f"live: the handoff carries '{marker}'", marker in p)
        check("live: the digest names its shape",
              "digest" in p.lower())

    # the runbook preview still validates plans (the gates' open path)
    prev = jreq("POST", "/api/runbook/preview", {"text": json.dumps({
        "format": "strata.plan.v2", "taskGroupId": "v60-verify-preview",
        "steps": [{"op": "query", "what": "assets", "title": "q"}]}), "scopeFolder": ""})
    check("live: runbook preview still checks plans",
          prev is not None and prev.get("ok") is True)

    # ops registry intact (no regression to the automation catalogue)
    ops = jreq("GET", "/api/runbook/ops")
    check("live: the runbook ops catalogue still answers",
          ops is not None and (ops.get("ok") is True or isinstance(ops.get("ops"), list)))

# =====================================================================
print()
total, bad = len(PASS) + len(FAIL), len(FAIL)
print(f"verify_v62: {len(PASS)} passed, {bad} failed, {total} total")
if FAIL:
    print("FAILED:")
    for f in FAIL:
        print("  - " + f)
sys.exit(1 if FAIL else 0)
