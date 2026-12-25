#!/usr/bin/env python3
"""THE COPYABLE ERRORS + THE NEUTRAL PACKER + THE STAGE-AND-STEP RECORD
(2026.12.21-3).

The operator's words, verbatim in intent:

  1. "the errors on the compile source section of the page is not shown
     on the report and im unable to copy those errors - make sure im
     able to copy it and paste the fix JSON or something. basically be
     able to copy ALL THE ERRORS." -> every compile-error surface
     hands the same strata.fixpack.v1: the rows, the real source lines,
     the FIX hints, and a machine-readable JSON block. The live-lint
     panel gains a COPY ERRORS button; the REPORT tab shows the live
     draft's errors AND a COPY AS A FIX PACKAGE for the committed head;
     the intake receipt lists failed docs' real rows with COPY ERRORS
     per document and COPY ALL FAILURES for the batch; the scope
     compile names each failure and copies them all.
  2. "make sure the prompt selection is all NEUTRAL, but there's the
     option to customize the prompt selection - the additional
     instruction, what to refer to, and the context prompt of a
     selected folder scope." -> the packer's base is neutral
     (context-free manuals only, asserted); refer + folder + note ride
     as opt-in blocks with real library data; saved selections keep
     the whole customized state under a name.
  3. "im able to switch and see between steps and stages... show the
     title of that stage and the date and the details" and "when the
     AI tells us to check things it should SHOW IT DIRECTLY... a
     report of what each step of a stage is + the final report" ->
     every executed step carries ts + changes (the assets it wrote,
     with head/clips/sequences), every ask may carry show names, and
     the runner draws stages with dates, change cards, and a final
     change report. The server half is asserted here end to end; the
     client half is gated statically + by node.

Offline suite: storage + compilers against a scratch seeded workspace,
static gates on every touched client file, node --check on each.
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PASS, FAIL = 0, 0


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ok   {name}")
    else:
        FAIL += 1
        print(f"*FAIL {name}  {detail}")


def section(name):
    print(f"\n== {name} ==")


# ------------------------------------------------------------- the documents
BAD_MODEL = '''model "bad_one"
bone body pivot=(0,0,0)
  box "body" on=body at=(0,1,0) size=(999,2,2) mat=red
  clip "idle" on=body loop=true
    key 0.0 pose=(0,0,0)
'''
GOOD_MODEL = '''model "seq_rig"
bone body pivot=(0,0,0)
  box from=(-2,0,-2) to=(2,6,2) color=#9aa0ac
animation "idle" loop=true
  key body t=0.0 rot=(0,0,0)
animation "attack" loop=false
  key body t=0.0 rot=(0,0,0)
  key body t=0.2 rot=(30,0,0)
'''
GOOD_MODEL_2 = '''model "other_rig"
bone body pivot=(0,0,0)
  box from=(-3,0,-3) to=(3,8,3) color=#8a9aac
animation "idle" loop=true
  key body t=0.0 rot=(0,0,0)
'''
FOLDER_MODEL = '''model "folder_rig"
bone body pivot=(0,0,0)
  box from=(-1,0,-1) to=(1,4,1) color=#ac9a8a
'''

from studio.storage import StudioStorage          # noqa: E402
from studio.compile_bridge import compile_source  # noqa: E402
from studio.util import parse_report_errors       # noqa: E402

section("A. parse_report_errors - rows out of the report's own text")

SAMPLE = """STATUS: FAIL   5 error(s), 0 warning(s)

ERRORS
  [ERROR] line 3: box needs from= and to= corners
          FIX: box from=(-4,0,-2) to=(4,12,2) color=#8a5a3a
  [ERROR] line 4: unknown statement 'clip'
          FIX: statements: model, bone, box, animation
  [WARN] line 9: colour slot 'red' is not bound
          FIX: bind it in the slotmap
SIZE 8 x 8 x 8
"""
rows = parse_report_errors(SAMPLE)
check("three rows parsed", len(rows) == 3, str(len(rows)))
check("row 1 keeps line, message and FIX",
      rows and rows[0]["line"] == 3 and "from= and to=" in rows[0]["message"]
      and "box from=" in rows[0]["fix"], str(rows[:1]))
check("WARN rows carry sev WARN", rows and rows[2]["sev"] == "WARN", str(rows[2]))
check("garbage reports parse to nothing",
      parse_report_errors("nothing here\njust prose") == [], "")
check("None parses to nothing", parse_report_errors(None) == [], "")

r_bad = compile_source(BAD_MODEL)
rows_bad = parse_report_errors(r_bad.report)
check("the REAL compiler's report parses to its error count",
      r_bad.status == "FAIL" and len(rows_bad) == r_bad.errors,
      f"status={r_bad.status} errors={r_bad.errors} rows={len(rows_bad)}")
check("every real row has a FIX hint",
      all(x.get("fix") for x in rows_bad), str(rows_bad[:2]))
check("every real row has a line number",
      all(x.get("line") for x in rows_bad), str([x.get("line") for x in rows_bad]))

section("B. the fix-package format (118-fixpack.js, node-evaluated)")

NODE_HARNESS = r"""
globalThis.window = {};
globalThis.escapeHtml = s => String(s);
const src = require('fs').readFileSync(process.argv[2], 'utf8');
eval(src);
const pkg = window.dbFixPackageText({
  name: 'bad_one', kind: 'model', status: 'FAIL',
  source: 'model "bad_one"\nbone body pivot=(0,0,0)\n  box "body" on=body at=(0,1,0) size=(999,2,2) mat=red\n  clip "idle" on=body loop=true\n    key 0.0 pose=(0,0,0)\n',
  errors: [{ line: 3, message: 'box needs from= and to= corners',
             fix: 'box from=(-4,0,-2) to=(4,12,2) color=#8a5a3a' }],
  warnings: [],
});
const out = JSON.stringify({ pkg, rows: window.dbFixRowsFromReport(process.argv[3] || '') });
console.log(out);
"""
with tempfile.TemporaryDirectory() as td:
    harness = Path(td) / "harness.js"
    harness.write_text(NODE_HARNESS)
    probe = subprocess.run(
        ["node", str(harness), str(ROOT / "ui/js/118-fixpack.js"), r_bad.report],
        capture_output=True, text=True)
    ok_run = probe.returncode == 0
    out = {}
    if ok_run:
        try:
            out = json.loads(probe.stdout)
        except Exception:
            ok_run = False
    check("the fixpack module evaluates under node", ok_run,
          probe.stderr[-200:] if not ok_run else "")
    if ok_run:
        pkg = out["pkg"]
        check("the package names the format",
              "strata.fixpack.v1" in pkg and "DESIGNBRIDGE FIX PACKAGE" in pkg,
              pkg[:80])
        check("the package carries the row, the REAL source line and the FIX",
              "[E3]" in pkg and 'box "body" on=body at=(0,1,0)' in pkg
              and "FIX: box from=" in pkg, pkg[:400])
        mjson = re.search(r"\{[\s\S]*\"format\"[\s\S]*\}", pkg)
        check("the package ends with a parseable JSON block",
              bool(mjson) and json.loads(mjson.group(0))["format"] == "strata.fixpack.v1",
              "")
        check("the client parser matches the server parser row for row",
              len(out["rows"]) == len(rows_bad),
              f"client={len(out['rows'])} server={len(rows_bad)}")

section("C. the intake receipt carries the real rows")

with tempfile.TemporaryDirectory() as td:
    st = StudioStorage(Path(td))
    r = st.intake_documents({"text": BAD_MODEL + "\n" + GOOD_MODEL,
                              "mode": "assets", "dup": "replace"})
    rows_in = r.get("intake") or []
    bad_row = next((x for x in rows_in if x.get("name") == "bad_one"), {})
    good_row = next((x for x in rows_in if x.get("name") == "seq_rig"), {})
    check("the failing doc's row carries structured errorRows",
          (bad_row.get("errorRows") or []) and bad_row["errorRows"][0]["line"]
          and bad_row["errorRows"][0]["message"], str(bad_row)[:200])
    check("the errorRows match the commit's own report",
          len([x for x in (bad_row.get("errorRows") or []) if x["sev"] == "ERROR"])
          == bad_row.get("errors"),
          f"rows={len(bad_row.get('errorRows') or [])} errors={bad_row.get('errors')}")
    check("a passing doc's errorRows stay empty",
          good_row.get("errorRows") == [] and good_row.get("status") == "PASS",
          str(good_row)[:160])

    section("D. the scope compile names its failures")
    st.intake_documents({"text": BAD_MODEL, "mode": "assets", "dup": "replace",
                         "folder": "probe/scope"})
    sc = st.compile_folder_scope({"folder": "probe/scope", "depth": 0})
    fails = [x for x in sc.get("results") or [] if x.get("after") == "FAIL"]
    check("the failing scope row carries errorRows",
          fails and (fails[0].get("errorRows") or [])
          and fails[0]["errorRows"][0].get("message"), str(fails[:1])[:200])

    section("E. the packer: neutral by default, customizable on request")
    from studio.prompt_manuals import build_manual_prompt
    base = build_manual_prompt(["briefing"], "")
    check("the base prompt is neutral: no referents, no folder context",
          "WHAT TO REFER TO" not in base["prompt"]
          and "FOLDER CONTEXT" not in base["prompt"], "")
    check("the base prompt is exactly one section",
          len(base["sections"]) == 1, str(base["sections"]))
    st.intake_documents({"text": GOOD_MODEL_2, "mode": "assets", "dup": "replace",
                         "folder": "probe/other"})
    ref = build_manual_prompt(
        ["briefing"], "",
        refer=["seq_rig", "no_such_asset"], folder="probe/scope", storage=st)
    check("the refer block lists the real asset with its head",
          "WHAT TO REFER TO" in ref["prompt"] and "seq_rig" in ref["prompt"]
          and "v1" in ref["prompt"], ref["prompt"][-500:])
    check("a referent that matches nothing is named, not dropped",
          "NOT FOUND" in ref["prompt"] and "no_such_asset" in ref["prompt"], "")
    check("the folder block lists the scope's real assets",
          "FOLDER CONTEXT" in ref["prompt"] and 'the scope "probe/scope"' in ref["prompt"]
          and "bad_one" in ref["prompt"], ref["prompt"][-700:])
    check("the customized prompt reports its sections honestly",
          {s["id"] for s in ref["sections"]} >= {"briefing", "refer",
                                                "folder:probe/scope"},
          str([s["id"] for s in ref["sections"]]))
    noted = build_manual_prompt(["briefing"], "keep parts under 40",
                                refer=["seq_rig"], storage=st)
    check("the note rides AFTER the referents, verbatim",
          noted["prompt"].index("WHAT TO REFER TO") < noted["prompt"].index("YOUR NOTE")
          and "keep parts under 40" in noted["prompt"], "")
    no_storage = build_manual_prompt(["briefing"], "", refer=["x"], folder="y")
    check("refer/folder without storage degrade to nothing silently",
          "WHAT TO REFER TO" not in no_storage["prompt"]
          and "FOLDER CONTEXT" not in no_storage["prompt"], "")

    from studio.runbook import plan_runbook  # noqa: E402

    section("F. the plan rows: ts, changes, show - the stage-and-step record")

    COMBO_TEXT = json.dumps({
        "format": "strata.animcombo.v1",
        "combos": [{"name": "burst", "label": "the burst display",
                    "loop": False,
                    "steps": [{"clip": "idle", "speed": 1},
                              {"clip": "attack", "speed": 0.55, "hold": 0.1}]}],
    })
    PLAN = json.dumps({
        "format": "strata.plan.v2",
        "steps": [
            {"op": "stage", "name": "the build stage",
             "note": "compile the rig, then give it a display preset"},
            {"op": "folder", "path": "probe/round"},
            {"op": "compile", "asset": "other_rig", "source": GOOD_MODEL_2},
            {"op": "sequence", "assets": ["seq_rig"], "text": COMBO_TEXT},
            {"op": "ask_human", "message": "does the burst read?",
             "show": ["seq_rig", "probe/other"], "expect": "confirm"},
        ],
    })
    prev = plan_runbook(st, {}, PLAN, apply=False)
    prows = prev.get("steps") or []
    ask_row = next((x for x in prows if x.get("op") == "ask_human"), {})
    check("preview: the ask carries its show names",
          ask_row.get("show") == ["seq_rig", "probe/other"], str(ask_row)[:160])
    seq_row = next((x for x in prows if x.get("op") == "sequence"), {})
    check("preview: the sequence step validates over the rig's real clips",
          seq_row.get("ok") and "1 rig(s) get 1 sequence(s)" in seq_row.get("detail", ""),
          str(seq_row)[:200])
    stage_row = next((x for x in prows if x.get("op") == "stage"), {})
    check("preview: the stage row keeps its title and note",
          "the build stage" in stage_row.get("detail", ""), str(stage_row)[:120])

    # seed the rig the sequence step will chain (compile door, real clips)
    st.intake_documents({"text": GOOD_MODEL, "mode": "assets", "dup": "replace"})
    app = plan_runbook(st, {}, PLAN, apply=True)
    arows = app.get("steps") or []
    check("apply: every executed row is timestamped",
          all(x.get("ts") for x in arows if x.get("op") in ("folder", "compile", "sequence")),
          str([(x.get("op"), bool(x.get("ts"))) for x in arows]))
    comp_row = next((x for x in arows if x.get("op") == "compile"), {})
    check("apply: the compile row carries its change list",
          (comp_row.get("changes") or [])
          and comp_row["changes"][0]["name"] == "other_rig",
          str(comp_row)[:200])
    seqA = next((x for x in arows if x.get("op") == "sequence"), {})
    check("apply: the sequence row names the preset it set",
          seqA.get("ok") and "burst" in seqA.get("detail", ""), str(seqA)[:200])
    combos_after = st.get_meta(
        (comp_row.get("changes") or [{}])[0].get("id", ""), "anim_combos", [])
    check("apply: the sequence landed on the OTHER rig's meta (assetIds path)",
          not combos_after, "")
    seq_rig_pid = next((p for p in st.get_bootstrap_state()["projects"].values()
                        if p["name"] == "seq_rig"), {})
    seq_saved = st.get_meta(seq_rig_pid.get("id", ""), "anim_combos", [])
    check("apply: seq_rig carries the burst sequence with its speed/hold",
          seq_saved and seq_saved[0]["name"] == "burst"
          and seq_saved[0]["steps"][1]["speed"] == 0.55
          and seq_saved[0]["steps"][1].get("hold") == 0.1, str(seq_saved)[:200])
    ch_of_seq = seqA.get("changes") or []
    check("apply: the sequence row's change card carries the clips + sequences",
          ch_of_seq and ch_of_seq[0]["name"] == "seq_rig"
          and "burst" in (ch_of_seq[0].get("sequences") or []), str(ch_of_seq)[:200])

    section("G. the missing-clip refusal is a row, never a silent skip")
    BAD_COMBO = json.dumps({
        "format": "strata.animcombo.v1",
        "combos": [{"name": "nope", "steps": [{"clip": "not_a_clip"}]}],
    })
    PLAN2 = json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "sequence", "assets": ["seq_rig"], "text": BAD_COMBO},
    ]})
    app2 = plan_runbook(st, {}, PLAN2, apply=True)
    row2 = (app2.get("steps") or [{}])[0]
    check("a sequence naming a clip the rig lacks is refused WITH the name",
          row2.get("ok") is False and "not_a_clip" in row2.get("detail", ""),
          str(row2)[:200])

section("H. the client gates - static + node")

JS_FILES = ["15-render.js", "25-intake.js", "35-animate.js", "48-plan-runner.js",
            "89-anim-rack.js", "91-sessions.js", "97-livelint.js",
            "98-prompt-panel.js", "104-scope-batch.js", "111-anim-combos.js",
            "118-fixpack.js"]
all_js = True
for f in JS_FILES:
    pr = subprocess.run(["node", "--check", str(ROOT / "ui/js" / f)],
                        capture_output=True, text=True)
    if pr.returncode != 0:
        all_js = False
        print(f"    node --check failed on {f}: {pr.stderr[:200]}")
check(f"node --check on all {len(JS_FILES)} touched client files", all_js, "")

idx = (ROOT / "ui/index.html").read_text()
check("the fixpack module is in the load chain",
      'ui/js/118-fixpack.js?v=' in idx, "")
check("the live-lint panel has its copy door (db-lint-copy in 97)",
      "db-lint-copy" in (ROOT / "ui/js/97-livelint.js").read_text(), "")
check("the REPORT tab paints the live draft + the fix package",
      "paintCompilerReport" in (ROOT / "ui/js/15-render.js").read_text()
      and "COPY AS A FIX PACKAGE" in (ROOT / "ui/js/15-render.js").read_text(), "")
check("the intake receipt has both copy doors",
      "COPY ALL FAILURES" in (ROOT / "ui/js/25-intake.js").read_text()
      and "intake-copy-err" in (ROOT / "ui/js/25-intake.js").read_text(), "")
check("the scope compile has its COPY FAILURES door",
      "sb-copy-failures" in (ROOT / "ui/js/104-scope-batch.js").read_text(), "")
check("the packer modal carries the customize controls",
      all(k in idx for k in ("manual-packer-refer-in", "manual-packer-folder",
                             "manual-packer-presets", "manual-packer-clear-all",
                             "NEUTRAL BY DEFAULT")), "")
runner = (ROOT / "ui/js/48-plan-runner.js").read_text()
check("the runner draws stages with dates and the final change report",
      all(k in runner for k in ("STAGE — ", "planStampTime", "planFinalReportHtml",
                                "planChangeCards", "BUILT SO FAR",
                                "data-plan-step-head")), "")
anim = (ROOT / "ui/js/35-animate.js").read_text()
check("the ANIMATE modal carries the sequences panel",
      all(k in anim for k in ("an-seq-rows", "__seqRowsPaint", "an-seq-ask",
                              "an-seq-paste")), "")
rack = (ROOT / "ui/js/89-anim-rack.js").read_text()
check("the track line paints the sequence plan while a combo runs",
      "rack-combo-seg" in rack and "paintRackCombo" in rack, "")
css = (ROOT / "ui/css/studio.css").read_text()
check("the sequence segments + the selectable lint rows are styled",
      ".rack-combo-seg" in css and "user-select: text" in css, "")
check("the dock FX group is one pill in the HTML",
      'id="vfx-fx-btn"' in idx
      # (2026.12.25-10) the FX pill's fold moved 1200 -> 1366 (the dock
      # floor+fold contract): lesser readouts yield BEFORE the timeline.
      and idx.index('min-[1366px]:flex items-center gap-1 px-1.5 py-1 rounded-full')
      < idx.index('id="vfx-fx-btn"'), "")

section("I. the BUILD stamp - one answer everywhere")
from studio.http_api import BUILD_ID  # noqa: E402
# (2026.12.23-7) the stamp gate READS the current build instead of
# pinning a literal: the pin went stale every time the stamp bumped and
# failed a check that had not otherwise changed. The law is PARITY and
# matching the newest CHANGELOG round.
_m = re.search(r"^## (\d{4}\.\d{2}\.\d{2}-\d+) ",
                (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), re.M)
check(f"the server stamp is the newest CHANGELOG round ({BUILD_ID})",
      bool(_m) and BUILD_ID == _m.group(1),
      f"server {BUILD_ID} vs CHANGELOG {_m.group(1) if _m else '-'}")
check("the UI stamp matches the server",
      f"window.DB_BUILD = '{BUILD_ID}'" in idx, "")

print(f"\n{'=' * 64}\nverify_v52: {PASS} passed, {FAIL} failed\n{'=' * 64}")
sys.exit(1 if FAIL else 0)
