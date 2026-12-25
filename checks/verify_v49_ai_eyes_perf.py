#!/usr/bin/env python3
"""THE AI EYES + AUTOMATION PARITY + SPEED + PERF ROUND (2026.12.21-1).

"make sure that an AI has ALL THE ACCESS... INTO 'SEEING' and most
importantly UNDERSTANDING what they have built... without doing it
blindly... run certain different tests to measure the success" - and the
same for the API and the MCP system; the automation carrying every user
capability; 1-2 QOL additions; and a record-performance mode.

Offline suite (no server): drives the storage layer and the compilers
directly against a scratch copy of the QA workspace. Verifies:

  A. THE AI EYES - run_selfcheck on an asset, a draft source, a folder:
     shape (verdict/tests/measures/seeing), the named tests with the
     studio's own rules, the SEEING report (footprint, render metrics,
     pngUrl), the turnaround PNG bytes, and the report text.
  B. THE PLAN OPS - selfcheck/coverage/audit as reads that run identically
     in preview and apply, fixbatch as a flow stop that builds the
     consolidated repair prompt (0-failing honest message included),
     export as a write that produces real files; the scope fence on
     export; the prompt teaching the five new ops + the temporal query
     operators + the real scope keys + the slotmap v2 rich values.
  C. THE SPEED WORK - compile_source(report=False) skips the report but
     keeps the facts; the mesh cache serves the second call at dict-lookup
     cost and empties on every mutation door; library_bank_defs memoizes.
  D. THE PERF RECORDER - windowed start/expire persists WITH its summary,
     per-op mean/p50/p95 aggregation, the client half joins the session.
  E. THE CLIENT - node --check on every touched file, the mirrors
     (PLAN_READ_OPS, stopOps, the cheatsheet), the new doors in
     index.html, MCP tools registered, BUILD stamped 2026.12.21-1.
"""

import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PASS, FAIL = [], []


def check(label, cond, extra=""):
    print(("PASS  " if cond else "FAIL  ") + label + (f"   {extra}" if extra and not cond else ""))
    (PASS if cond else FAIL).append(label)


def section(name):
    print(f"\n== {name} ==")


# ------------------------------------------------------------ the workspace
# A FRESH, SEEDED WORKSPACE - the same one every offline suite uses
# (studio/seeds.py plants stalker_mob / coffee_mug / rusted_iron and the
# probe assets on an empty dir), so this suite runs from any checkout
# with no fixture file.
WS = Path("/tmp/verify49_ws")
shutil.rmtree(WS, ignore_errors=True)
WS.mkdir(parents=True)

from studio.storage import StudioStorage          # noqa: E402
from studio.selfcheck import (                     # noqa: E402
    run_selfcheck, eyes_sheet_png, selfcheck_report_text, SELF_CHECK_FORMAT)
from studio.compile_bridge import compile_source  # noqa: E402
from studio.runbook import (                      # noqa: E402
    RUNBOOK_OPS, plan_runbook, runbook_prompt)
from studio.perf import PerfRecorder              # noqa: E402

st = StudioStorage(WS)
boot = st.get_bootstrap_state()
BY_NAME = {p.get("name"): k for k, p in (boot.get("projects") or {}).items()}

if "stalker_mob" in BY_NAME:
    _pid = BY_NAME["stalker_mob"]
    _cid = boot["projects"][_pid]["headCommitId"]
    MODEL_SRC = (st._commit_row(_pid, _cid).get("dsl") or "")
else:
    MODEL_SRC = ""

section("A. THE AI EYES - run_selfcheck")

rep = run_selfcheck(st, {"asset": "stalker_mob"})
check("asset check answers the v1 format", rep.get("format") == SELF_CHECK_FORMAT)
check("verdict is PASS/WARN/FAIL, never blank", rep.get("verdict") in ("PASS", "WARN", "FAIL"),
      str(rep.get("verdict")))
t = (rep.get("targets") or [{}])[0]
names = {x.get("name") for x in (t.get("tests") or [])}
check("the model tests are the studio's own rules",
      {"compiles", "geometry-policy", "boxmodel-lint", "has-geometry"} <= names,
      str(sorted(names)))
check("measures carry bounds AND metres", "m (16 vox = 1 m)" in (t.get("measures") or {}).get("units", ""),
      (t.get("measures") or {}).get("units", ""))
see = t.get("seeing") or {}
check("SEEING: top-down footprint rides", bool(see.get("footprint")))
render = see.get("render") or {}
check("SEEING: render metrics measured off the raster",
      isinstance(render.get("coveragePct"), (int, float))
      and isinstance(render.get("palette"), list) and render["palette"]
      and isinstance(render.get("mirrorSymmetry"), (int, float)))
check("SEEING: pngUrl points at the eyes door",
      str(render.get("pngUrl", "")).startswith("/api/eyes/"))
check("gridsymmetry from the geometry itself", isinstance(see.get("gridSymmetry"), (int, float)))

png = eyes_sheet_png(st, t.get("projectId"), t.get("commitId"))
check("the turnaround PNG renders", bool(png) and png[:8] == b"\x89PNG\r\n\x1a\n",
      f"{len(png) if png else 0}B")

good = MODEL_SRC or "model probe\n  bone body\n    box from=(-2,0,-1) to=(2,8,1) color=#4A5568\n"
rep_src = run_selfcheck(st, {"source": good, "name": "draft"})
check("a draft source dry-runs without saving",
      rep_src["verdict"] in ("PASS", "WARN")
      and (rep_src["targets"][0].get("projectId") is None))
rep_bad = run_selfcheck(st, {"source": "model probe\n  bone body\n    nox from=(0,0,0)\n"})
check("a broken draft FAILs with the compiler's word",
      rep_bad["verdict"] == "FAIL"
      and any(x.get("name") == "compiles" and x.get("state") == "FAIL"
              for x in rep_bad["targets"][0].get("tests") or []))

rep_folder = run_selfcheck(st, {"folder": "", "limit": 3})
check("a folder sweep checks many, worst-first, capped",
      rep_folder["checked"] == 3 and isinstance(rep_folder.get("notes"), list))

txt = selfcheck_report_text(rep)
check("the report text renders for the relay", "SELF-CHECK" in txt and "footprint" in txt.lower())

section("B. THE PLAN OPS - the automation parity")

for name, flags in (("selfcheck", {"read": True}), ("coverage", {"read": True}),
                    ("audit", {"read": True}), ("fixbatch", {"flow": True}),
                    ("export", {})):
    spec = RUNBOOK_OPS.get(name) or {}
    ok = all(spec.get(k) == v for k, v in flags.items()) and bool(spec.get("does"))
    check(f"registry: {name} declared with the right flags", ok, str(spec)[:80])

plan = {"format": "strata.plan.v2",
        "steps": [{"op": "selfcheck", "asset": "stalker_mob"},
                  {"op": "coverage"},
                  {"op": "audit", "folder": ""},
                  {"op": "export", "assets": ["stalker_mob"], "formats": ["report"]}]}
prev = plan_runbook(st, plan, json.dumps(plan), apply=False)
appl = plan_runbook(st, plan, json.dumps(plan), apply=True)
prev_rows = {r.get("op"): r for r in prev["steps"]}
appl_rows = {r.get("op"): r for r in appl["steps"]}
check("selfcheck: a READ - identical in preview and apply",
      prev_rows["selfcheck"].get("ok") and appl_rows["selfcheck"].get("ok")
      and (prev_rows["selfcheck"].get("data") or {}).get("checked")
      == (appl_rows["selfcheck"].get("data") or {}).get("checked"))
check("selfcheck row carries the report + the text",
      bool(appl_rows["selfcheck"].get("data")) and bool(appl_rows["selfcheck"].get("message")))
check("coverage answers the rig checklist", appl_rows["coverage"].get("ok")
      and isinstance((appl_rows["coverage"].get("data") or {}).get("assets"), list))
check("audit answers the four categories", appl_rows["audit"].get("ok")
      and "animations" in (appl_rows["audit"].get("data") or {}))
check("export wrote the real files", appl_rows["export"].get("ok")
      and any((WS / "exports").glob("*.txt")))

# fixbatch on a clean library is honest; with a failing revision it builds
# the consolidated prompt
fx0 = plan_runbook(st, {"format": "strata.plan.v2",
                        "steps": [{"op": "fixbatch"}]},
                     json.dumps({"format": "strata.plan.v2", "steps": [{"op": "fixbatch"}]}),
                     apply=False)
r0 = fx0["steps"][0]
check("fixbatch stop: clean library says so without a prompt",
      r0.get("ok") and not r0.get("needsHuman"))
probe = st._insert_project({"name": "sc_probe", "track": "model", "folder": "",
                            "brief": "verify49 probe"})
try:
    st.compile_and_save({"projectId": probe, "rawAiResponse": "model probe\n  nope",
                         "userPrompt": "probe", "mode": "edit", "note": "probe"})
except Exception:
    pass
fx1 = plan_runbook(st, {"format": "strata.plan.v2",
                        "steps": [{"op": "fixbatch"}]},
                     json.dumps({"format": "strata.plan.v2", "steps": [{"op": "fixbatch"}]}),
                     apply=False)
r1 = fx1["steps"][0]
check("fixbatch stop: a failing library gets the consolidated repair prompt",
      r1.get("ok") and r1.get("needsHuman") and r1.get("relay")
      and len(r1.get("message") or "") > 200, str(r1.get("detail"))[:80])
check("fixbatch stop never executes", plan_runbook(st, {"format": "strata.plan.v2",
      "steps": [{"op": "fixbatch"}]},
      json.dumps({"format": "strata.plan.v2", "steps": [{"op": "fixbatch"}]}),
      apply=True)["steps"][0].get("needsHuman") is True)

# scope fence: export naming an asset OUTSIDE the session folder is refused
fence = plan_runbook(st, {"format": "strata.plan.v2", "scopeFolder": "nowhere_at_all",
                          "steps": [{"op": "export", "assets": ["stalker_mob"]}]},
                     json.dumps({"format": "strata.plan.v2", "scopeFolder": "nowhere_at_all",
                                 "steps": [{"op": "export", "assets": ["stalker_mob"]}]}),
                     apply=False)
check("export respects the session fence",
      "REFUSED (scope)" in str(fence["steps"][0].get("detail", "")),
      str(fence["steps"][0].get("detail"))[:80])

prompt = runbook_prompt(st, {"goal": "probe"})
for probe_txt in ("selfcheck", "coverage", "fixbatch", '"export"', "updated_at_desc",
                  "vfx_policy", "strata.slotmap.v2", "THE AI EYES"):
    check(f"the plan prompt teaches {probe_txt!r}", probe_txt in prompt)

section("C. THE SPEED WORK - caches that never serve stale")

res_full = compile_source(good)
res_fast = compile_source(good, report=False)
check("report=False skips the report build",
      not (res_fast.report or "").strip() and bool((res_full.report or "").strip()))
check("report=False keeps the facts",
      res_fast.kind == res_full.kind and res_fast.status == res_full.status
      and res_fast.bounds == res_full.bounds and res_fast.errors == res_full.errors)

pid = BY_NAME.get("stalker_mob") or BY_NAME.get("coffee_mug")
if pid:
    cid = boot["projects"][pid]["headCommitId"]
    t0 = time.perf_counter(); st.mesh_json(pid, cid); cold = (time.perf_counter() - t0) * 1000
    t0 = time.perf_counter(); st.mesh_json(pid, cid); warm = (time.perf_counter() - t0) * 1000
    check("mesh cache: the second open is a lookup, not a compile",
          warm < 2.0 and warm < cold / 4.0, f"cold {cold:.1f} ms, warm {warm:.2f} ms")
    gen0 = st.library_generation()
    st.record_action("test", "verify49 bump")
    check("every mutation bumps the library generation",
          st.library_generation() > gen0 and len(st._mesh_json_cache) == 0)
    t0 = time.perf_counter(); st.mesh_json(pid, cid); recold = (time.perf_counter() - t0) * 1000
    check("the bump really recompiles", recold > warm * 10, f"{recold:.1f} ms")

a = st.library_bank_defs()
t0 = time.perf_counter(); b = st.library_bank_defs(); memo_ms = (time.perf_counter() - t0) * 1000
check("library_bank_defs memoizes without changing the answer",
      memo_ms < 1.0
      and [m["name"] for m in a["models"]] == [m["name"] for m in b["models"]]
      and a["fx"].keys() == b["fx"].keys(),
      f"{memo_ms:.3f} ms")

# undo/redo also bump (the replay path journals under suppression)
st.compile_and_save({"projectId": pid, "rawAiResponse": good,
                     "userPrompt": "probe", "mode": "edit", "note": "verify49 rev"})
gen1 = st.library_generation()
st.undo()
check("undo re-applies real state and bumps the generation",
      st.library_generation() > gen1)
st.redo()
check("redo too", st.library_generation() > gen1 + 1)

section("D. THE PERF RECORDER")

rec = PerfRecorder(WS)
r = rec.start(seconds=5, label="verify49")
check("windowed start", r.get("ok") and r["status"]["mode"] == "window"
      and r["status"]["expiresInSeconds"] >= 4)
rec.record("/api/mesh/x/c", 12.0, nbytes=1400)
rec.record("/api/mesh/x/c", 40.0, nbytes=1400)
rec.record("/api/compile", 90.0, status=400)
joined = rec.attach_client({"fingerprint": {"ua": "probe"}, "stage": [{"op": "rebuildStage", "ms": 30}],
                            "api": [{"op": "/api/mesh", "ms": 12}], "fps": [59, 60]})
check("the browser half joins the running session", joined.get("joined"))
r = rec.stop()
s = r.get("session") or {}
sums = s.get("summary") or {}
ops = {o["op"]: o for o in (sums.get("ops") or [])}
check("stop persists + aggregates per op",
      r.get("ok") and bool(r.get("savedTo")) and sums.get("totals", {}).get("requests") == 3
      and ops["/api/mesh/x/c"]["calls"] == 2 and ops["/api/mesh/x/c"]["p50Ms"] == 40.0
      and ops["/api/mesh/x/c"]["meanMs"] == 26.0
      and ops["/api/mesh/x/c"]["maxMs"] == 40.0
      and ops["/api/mesh/x/c"]["bytes"] == 2800)
check("the client half is summarized with its fingerprint",
      (sums.get("client") or {}).get("fpsMean") == 59.5
      and sums["client"]["fingerprint"]["ua"] == "probe")
kept = (json.loads((Path(r["savedTo"])).read_text(encoding="utf-8")) or {})
check("the session file on disk answers the same numbers",
      kept.get("summary", {}).get("totals", {}).get("requests") == 3)
# the expired-window path persists WITH its summary
rec2 = PerfRecorder(WS)
rec2.start(seconds=5, label="expire probe")
rec2.record("/api/query", 5.0)
rec2._state["expires_at"] = time.time() - 1      # force the window shut
rec2._expire()
sess = next((s for s in (rec2.list_sessions() or [])
             if s.get("label") == "expire probe"), {})
check("a window that elapsed alone still answers 'where did it go'",
      rec2.status()["active"] is False and sess.get("requests") == 1,
      str(sess)[:80])
# (2026.12.21-1) the row is picked BY LABEL: two sessions written in the
# same clock tick can sort either way by mtime, and under a full battery
# load they did - taking [0] made this check flap. The label is unique
# to this probe, so the row is deterministic.

section("E. THE CLIENT - mirrors, doors, MCP")

TOUCHED = ["ui/js/45-boot.js", "ui/js/39-textures-slots.js", "ui/js/05-stage-core.js",
           "ui/js/17-wiring.js", "ui/js/46-runbook.js", "ui/js/48-plan-runner.js",
           "ui/js/115-selfcheck.js", "ui/js/116-perf-rec.js", "ui/js/117-recents.js",
           "ui/js/40-texture-library.js", "ui/js/44-slotmap-doors.js",
           "ui/js/54-batch-mapping.js", "ui/js/85-customize.js"]
for f in TOUCHED:
    run = subprocess.run(["node", "--check", str(ROOT / f)], capture_output=True, text=True)
    check(f"node --check {f}", run.returncode == 0, run.stderr[:120])

pr = (ROOT / "ui/js/48-plan-runner.js").read_text(encoding="utf-8")
check("PLAN_READ_OPS mirrors the new reads",
      all(x in pr for x in ("selfcheck", "coverage", "audit")))
check("fixbatch rides the stop pages",
      "'fixbatch'" in pr and "COPY THE BATCH REPAIR ROUND" in pr)
ch = (ROOT / "ui/js/46-runbook.js").read_text(encoding="utf-8")
check("the cheatsheet teaches the new ops",
      "selfcheck / coverage / audit" in ch and "FIXBATCH" in ch)
idx = (ROOT / "ui/index.html").read_text(encoding="utf-8")
check("index.html carries the new doors",
      all(x in idx for x in ("dock-selfcheck-btn", "hw-perf-btn", "recents-shelf",
                             "115-selfcheck.js", "116-perf-rec.js", "117-recents.js")))
# (2026.12.21-3) the stamp parity check follows the current build.
# (2026.12.23-7) it READS the build now instead of pinning a literal -
# the pin went stale every round and failed an otherwise-unchanged
# check. The law is PARITY (server == UI == newest CHANGELOG round).
from studio.http_api import BUILD_ID  # noqa: E402
check(f"BUILD stamped {BUILD_ID} everywhere",
      f"window.DB_BUILD = '{BUILD_ID}'" in idx
      and (ROOT / "studio/http_api.py").read_text(encoding="utf-8").count(f'BUILD_ID = "{BUILD_ID}"') == 1)
import studio.mcp as mcp_mod                                    # noqa: E402
names = {t["name"] for t in mcp_mod.TOOLS}
check("MCP speaks the new tools", {"selfcheck", "eyes", "coverage"} <= names,
      str(sorted(names))[:90])
sc_js = (ROOT / "ui/js/115-selfcheck.js").read_text(encoding="utf-8")
check("the card speaks the three doors",
      "CHECK MY WORK" in sc_js and "COPY REPORT FOR THE AI" in sc_js)
perf_js = (ROOT / "ui/js/116-perf-rec.js").read_text(encoding="utf-8")
check("the recorder offers windowed AND unlimited",
      "30s" in perf_js and "5 MIN" in perf_js and "UNLIMITED" in perf_js)
rec_js = (ROOT / "ui/js/117-recents.js").read_text(encoding="utf-8")
check("the shelf stamps the last visit",
      "db.lastVisit.v1" in rec_js and "changed since you left" in rec_js)
wiring = (ROOT / "ui/js/17-wiring.js").read_text(encoding="utf-8")
check("the honest shortcuts are wired",
      wiring.count("e.key.toLowerCase() === 's'") == 1 and "openControls" in wiring
      and "hw-toggle" in wiring)
doc = (ROOT / "docs/UX_QOL_REVIEW.md").read_text(encoding="utf-8")
check("the UI/UX review is delivered in the bundle",
      "THE UI/UX REVIEW" in doc and "ranked backlog" in doc)

print()
print(f"{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:", FAIL)
    sys.exit(1)
print("VERIFY_V49 ALL GREEN")
