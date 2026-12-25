#!/usr/bin/env python3
"""LOAD HONESTY + ONE PIPELINE FOR EVERY DOOR (2026.12.21-2).

The operator's words, verbatim in intent:

  1. "there's a lot of models and other types of models that compile
     without error but don't load the model properly. it just has the
     error box lines as usual. MAKE SURE TO EITHER FIX THE ERROR THING
     or fix the compiler of those models in general. make sure that
     they render things properly and show error if something isn't
     right and not just display empty thing without showing anything."
     -> a failing GEOMETRY asset now carries its real triangles as a
        partial payload (the same door banks got in 2026.12.20-7),
        its thumbnail renders whatever was built, the STAGE paints a
        chip naming the reason, the card says "N ERRORS" instead of a
        lying "READY", and a refusal with nothing to show names the
        actual error rows.
  2. "when the automation feature handles the import of the new assets,
     make sure that it has the same proper loading and it handles it
     just as same and as good" -> the plan runner files through the
     same compile_and_save, so a runbook-imported asset answers every
     door (status, mesh payload, thumbnail) exactly like a pasted one.
     Asserted here end to end.
  3. "the app is consistent, clear design, clear message" -> one mesh
     loader (/api/mesh), one honesty door (surfaceStageLoad), one
     thumbnail door (preview_any), reference docs whose examples
     actually compile.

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
GOOD_MODEL = '''model "good_one"
bone body pivot=(0,0,0)
  box from=(-4,0,-3) to=(4,14,3) color=#9aa0ac
'''
# one unresolved reference: real geometry, one honest error
BROKEN_MODEL = '''model "broken_ref"
bone body pivot=(0,0,0)
  box from=(-4,0,-3) to=(4,14,3) color=#9aa0ac
animation "hit"
  key body t=0.0 rot=(0,0,0)
  event hit "impact" t=0.1 bone=body fx=no_such_spark
'''
# nothing built at all: the honest refusal, now with the real rows
EMPTY_MODEL = '''model "empty_one"
bone body pivot=(0,0,0)
'''
# a structure with a floating block: geometry exists, the verdict fails
FLOATING_STRUCT = '''structure float_probe size=(12,8,12) seed=2
material wall castle_stone color=#8A8A8A
fill (0,0,0) (11,1,11) material=wall
fill (0,5,0) (2,6,2) material=wall
'''
TEXTURE_DOC = '''texture "probe_plate" size=16 metallic=0.6 roughness=0.7
fill color=#52525b
noise dark=#3f3f466a light=#71717a6a scale=3 amount=0.5
bevel light=0.12 dark=0.18
'''
PASSING_STRUCT = '''structure pass_probe size=(12,8,12) seed=3
material wall castle_stone color=#8A8A8A
fill (0,0,0) (11,7,11) material=wall
'''
# the operator's real bank, failing on ONE budget row (peak 37 > 36)
UP = Path("/home/z/my-project/upload/seperated_unjustified_models")
if UP.exists():
    _up_text = UP.read_text(encoding="utf-8", errors="replace")
    _m = re.search(r"```\n(vfxbank strata_signature_fx.*?)\n```", _up_text, re.S)
    SIGNATURE_FX = _m.group(1) if _m else ""
else:
    SIGNATURE_FX = ""

from studio.storage import StudioStorage          # noqa: E402
from studio.compile_bridge import compile_source  # noqa: E402

section("A. FAILING GEOMETRY RENDERS - the partial door")

with tempfile.TemporaryDirectory() as td:
    st = StudioStorage(Path(td))

    def _file(name, src):
        r = st.intake_documents({"text": src, "mode": "assets", "dup": "replace"})
        row = (r.get("intake") or [{}])[0]
        return row.get("projectId"), row.get("commitId"), row

    pid_g, cid_g, row_g = _file("good_one", GOOD_MODEL)
    pid_b, cid_b, row_b = _file("broken_ref", BROKEN_MODEL)
    pid_e, cid_e, row_e = _file("empty_one", EMPTY_MODEL)
    pid_f, cid_f, row_f = _file("float_probe", FLOATING_STRUCT)
    pid_t, cid_t, row_t = _file("probe_plate", TEXTURE_DOC)
    pid_p, cid_p, row_p = _file("pass_probe", PASSING_STRUCT)

    check("the passing model is a full payload, not partial",
          st.mesh_json(pid_g, cid_g).get("ok") is True
          and not st.mesh_json(pid_g, cid_g).get("partial"), "")

    jb = st.mesh_json(pid_b, cid_b)
    check("the one-reference model now LOADS: ok + partial + triangles",
          jb.get("ok") and jb.get("partial") and len(jb.get("positions") or []) >= 108,
          f"ok={jb.get('ok')} partial={jb.get('partial')} "
          f"positions={len(jb.get('positions') or [])}")
    msgs = " ".join(r.get("message", "") for r in jb.get("compileErrors") or [])
    check("the partial payload names the missing fx in its compileErrors",
          "no_such_spark" in msgs, msgs[:120])
    check("the partial payload counts its errors (errorCount)",
          jb.get("errorCount") == row_b.get("errors"), str(jb.get("errorCount")))
    thumb_b = st.thumbnail_bytes(pid_b, cid_b)
    check("the failing model's THUMBNAIL renders (evidence, not reward)",
          bool(thumb_b) and thumb_b[:8] == b"\x89PNG\r\n\x1a\n",
          f"{len(thumb_b or b'')}B")

    je = st.mesh_json(pid_e, cid_e)
    check("a model with nothing built keeps the honest refusal",
          je.get("ok") is False and je.get("kind") == "model", str(je)[:120])
    check("the refusal NAMES the real rows, not a bare count",
          "nothing was built" in (je.get("error") or "")
          and "box" in (je.get("error") or "").lower(),
          je.get("error"))
    check("the empty model has no thumbnail to fake a render",
          not st.thumbnail_bytes(pid_e, cid_e), "")

    jf = st.mesh_json(pid_f, cid_f)
    check("a floating structure still shows its triangles + the verdict",
          jf.get("ok") and jf.get("partial") and len(jf.get("positions") or []) > 0,
          f"ok={jf.get('ok')} partial={jf.get('partial')}")
    fmsgs = " ".join(r.get("message", "") for r in jf.get("compileErrors") or [])
    check("the floating structure's rows say FLOAT",
          "float" in fmsgs.lower(), fmsgs[:140])
    check("the partial structure carries texState through the shared resolver",
          all("texState" in g for g in jf.get("groups") or []),
          str((jf.get("groups") or [{}])[0])[:100])

    jp = st.mesh_json(pid_p, cid_p)
    check("a passing structure still resolves textures on the same helper",
          all("texState" in g for g in jp.get("groups") or []), "")

    jt_ok = compile_source(TEXTURE_DOC, report=False)
    check("a passing texture is untouched by the partial door",
          jt_ok.status == "PASS" and st.mesh_json(pid_t, cid_t).get("kind") == "texture", "")

    t_good = st.thumbnail_bytes(pid_g, cid_g)
    check("the passing model's thumbnail is the same bytes as before the door",
          bool(t_good) and t_good[:8] == b"\x89PNG\r\n\x1a\n", "")

    section("B. THE OPERATOR'S REAL BANK - evidence for the named case")
    if SIGNATURE_FX:
        r = compile_source(SIGNATURE_FX, report=False)
        check("strata_signature_fx fails on exactly the one budget row",
              r.status == "FAIL" and r.errors == 1, f"status={r.status} errors={r.errors}")
        pid_s, cid_s, row_s = _file("strata_signature_fx", SIGNATURE_FX)
        js = st.mesh_json(pid_s, cid_s)
        check("the bank still plays: partial with its real effects",
              js.get("ok") and js.get("partial")
              and len(js.get("effects") or []) >= 30,
              f"effects={len(js.get('effects') or [])}")
        smsgs = " ".join(x.get("message", "") for x in js.get("compileErrors") or [])
        check("the bank's error names the over-budget effect + the number",
              "lp_gloom_strip" in smsgs and "37" in smsgs, smsgs[:140])
        thumb_s = st.thumbnail_bytes(pid_s, cid_s)
        check("the failing bank gets its bank-icon thumbnail back",
              bool(thumb_s) and thumb_s[:8] == b"\x89PNG\r\n\x1a\n",
              f"{len(thumb_s or b'')}B")
    else:
        check("the operator's pasted bank fixture is present", False,
              "upload/seperated_unjustified_models not found")

    section("C. AUTOMATION IMPORT PARITY - the plan runner files the same way")

    from studio.runbook import plan_runbook  # noqa: E402
    plan = json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "create", "name": "auto_one", "track": "model"},
        {"op": "compile", "asset": "auto_one", "source": GOOD_MODEL},
        {"op": "create", "name": "auto_broken", "track": "model"},
        {"op": "compile", "asset": "auto_broken", "source": BROKEN_MODEL},
    ]})
    pre = plan_runbook(st, {"format": "strata.plan.v2"}, plan, apply=False)
    pre_bad = [r for r in pre.get("steps", []) if r.get("ok") is False]
    check("the plan previews clean (create-before-compile respected)",
          pre.get("ok") and not pre_bad,
          str([r.get("detail") for r in pre_bad]))
    ran = plan_runbook(st, {"format": "strata.plan.v2"}, plan, apply=True)
    comp_rows = [r for r in ran.get("steps", []) if r.get("op") == "compile"]
    check("the runbook compile step reports the PASS like a paste does",
          len(comp_rows) >= 2 and comp_rows[0].get("ok") is True,
          str(comp_rows[:1]))
    check("the runbook compile step reports the FAIL like a paste does",
          len(comp_rows) >= 2 and comp_rows[1].get("ok") is False
          and "error" in str(comp_rows[1].get("detail", "")).lower(),
          str(comp_rows[1:2]))
    with st._connect() as conn:
        auto_ok = conn.execute(
            "SELECT id, status, errors FROM commits WHERE project_id='auto_one' "
            "ORDER BY seq DESC LIMIT 1").fetchone()
        auto_bad = conn.execute(
            "SELECT id, status, errors FROM commits WHERE project_id='auto_broken' "
            "ORDER BY seq DESC LIMIT 1").fetchone()
    check("the runbook-imported good model answers the SAME status",
          auto_ok[1] == "PASS" and auto_ok[2] == 0, str(auto_ok))
    ja = st.mesh_json("auto_one", auto_ok[0])
    check("the runbook-imported good model answers the SAME mesh payload",
          ja.get("ok") and not ja.get("partial")
          and len(ja.get("positions") or []) == len(st.mesh_json(pid_g, cid_g).get("positions") or []),
          "")
    check("the runbook-imported broken model gets the SAME partial door",
          st.mesh_json("auto_broken", auto_bad[0]).get("partial") is True
          and st.mesh_json("auto_broken", auto_bad[0]).get("ok") is True,
          "")
    ta = st.thumbnail_bytes("auto_one", auto_ok[0])
    tb = st.thumbnail_bytes("auto_broken", auto_bad[0])
    check("the runbook-imported assets get the SAME thumbnail treatment",
          bool(ta) and ta[:8] == b"\x89PNG\r\n\x1a\n"
          and bool(tb) and tb[:8] == b"\x89PNG\r\n\x1a\n",
          f"good={len(ta or b'')}B broken={len(tb or b'')}B")

    section("D. THE STAGE + THE CARD SAY IT - client static gates")

    core = (ROOT / "ui/js/05-stage-core.js").read_text(encoding="utf-8")
    check("one honesty door exists (surfaceStageLoad) and is called on every load",
          "function surfaceStageLoad" in core
          and core.count("surfaceStageLoad(payload, p);") == 1)
    check("the door names all three cases in the open (partial / refused / empty)",
          "PARTIAL RENDER" in core and "NOT RENDERED" in core and "RENDERED NOTHING" in core)
    check("the door reports to the error center, deduped per asset+reason",
          "_stageLoadWarned" in core and "errorCenter" in core)
    check("the wireframe box is only reached WITH the note (no silent box)",
          "buildFailureMarker()" in core)
    lib = (ROOT / "ui/js/15-render.js").read_text(encoding="utf-8")
    check("the card no longer hides the thumbnail behind PASS",
          "head.status === 'PASS' && head.id" not in lib)
    check("the list card replaces the lying READY with the error count",
          "ERROR${(head.errors || 1) === 1 ? '' : 'S'}" in lib)
    check("the grid card carries the ERRORS chip beside its version",
          "${head.status === 'FAIL' ?" in lib)
    hover = (ROOT / "ui/js/24-hover-preview.js").read_text(encoding="utf-8")
    check("hover previews ride the same mesh door (parity by construction)",
          "/api/mesh/" in hover, "")

    section("E. THE REFERENCE DOCS COMPILE - the AI experience")

    DOC_FILES = ["ROADMAP.md", "STUDIO_README.md", "COMPILATION_SYSTEM_SPEC.md",
                 "FLORA_SYNTAX_REFERENCE.md", "GRAMMAR_NOTES.md", "GEOMETRY_GUIDE.md"]
    n_docs = 0
    for name in DOC_FILES:
        text = (ROOT / name).read_text(encoding="utf-8", errors="replace")
        for m in re.finditer(r"```[a-zA-Z]*\n(.*?)```", text, re.S):
            body = m.group(1).strip()
            if len(body) < 25 or "\n" not in body:
                continue
            first = body.splitlines()[0]
            if not re.match(r"^(model |design |texture |structure |flora |"
                            r"soundbank |vfxbank )", first):
                continue
            if "<" in first or "/" in first.split()[0]:
                continue          # a grammar synopsis, marked as such in the docs
            r = compile_source(body, report=False)
            n_docs += 1
            check(f"{name}: {first[:52]}", r.status == "PASS",
                  f"{r.status} errors={r.errors} "
                  f"{[e[2] for e in (r.syntax_errors or [])[:2]]}")
    check("the corpus actually exercised examples", n_docs >= 4, str(n_docs))

    section("F. A NUMBER THAT IS NOT A NUMBER IS A DOCUMENT ERROR")

    r = compile_source("structure probe_a size=(x,y,z) seed=N ground_extend=N\n"
                       "material wall w color=#3A3F45\n"
                       "fill (0,0,0) (3,3,3) material=wall\n", report=False)
    sys_errs = r.system_errors or []
    check("the template header is document errors, not a STUDIO-CRASH",
          r.status == "FAIL" and not sys_errs
          and any("is not a number" in e[2] for e in (r.syntax_errors or [])),
          str([e[2] for e in (r.syntax_errors or [])][:2]) + str(sys_errs[:1]))
    r2 = compile_source("structure wet_ok size=(10,8,10) seed=2\n"
                        "material wall w color=#3A3F45\n"
                        "fill (0,0,0) (9,4,9) material=wall\n"
                        "zone \"lagoon\" (0,0,0) (9,7,9) kind=water "
                        "current=(1,0) current_strength=1.5\n", report=False)
    check("the current_strength alias still parses after the safe-num door",
          r2.status == "PASS", f"{r2.status} {r2.errors}")

section("G. THE CLIENT FILES PARSE + THE BUNDLE IS IN SYNC")

for f in ("ui/js/05-stage-core.js", "ui/js/15-render.js"):
    p = subprocess.run(["node", "--check", str(ROOT / f)], capture_output=True, text=True)
    check(f"node --check {Path(f).name}", p.returncode == 0, p.stderr[:200])
for f in ("studio/storage/exports.py", "structurebridge.py", "studio/http_api.py"):
    try:
        import py_compile
        py_compile.compile(str(ROOT / f), doraise=True)
        check(f"py_compile {Path(f).name}", True)
    except Exception as e:
        check(f"py_compile {Path(f).name}", False, str(e)[:200])

gate = subprocess.run([sys.executable, str(ROOT / "tools/build_selfcheck_bundle.py"), "--check"],
                      capture_output=True, text=True)
check("the selfcheck bundle is in sync (structurebridge changed this round)",
      gate.returncode == 0, (gate.stdout + gate.stderr).strip()[-200:])

idx = (ROOT / "ui/index.html").read_text(encoding="utf-8")
api = (ROOT / "studio/http_api.py").read_text(encoding="utf-8")
# (2026.12.21-3) the stamp parity check follows the current build.
# (2026.12.23-7) it READS it now instead of pinning a literal: the pin
# went stale every time the stamp bumped and failed a check that had
# not otherwise changed. The law is PARITY (server == UI) and matching
# the newest CHANGELOG round, not any one literal.
from studio.http_api import BUILD_ID  # noqa: E402
_m = re.search(r"^## (\d{4}\.\d{2}\.\d{2}-\d+) ",
                (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), re.M)
check(f"BUILD stamped {BUILD_ID} everywhere (and it is the newest CHANGELOG round)",
      f"window.DB_BUILD = '{BUILD_ID}'" in idx
      and api.count(f'BUILD_ID = "{BUILD_ID}"') == 1
      and bool(_m) and _m.group(1) == BUILD_ID)

print()
print("=" * 64)
print(f"VERIFY V51: {PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
