"""THE STRATA GEOMETRY POLICY regressions (2026.12.6-4, strata.geometry.v1).

"Every STRATA model must be built exclusively from cuboid `box` geometry."

The rule is CENTRAL by design - one lint (designbridge.strata_geometry_lint),
one gate (storage.strata_geometry_gate), every door reads it. This suite
proves each piece of that claim by executing it:

  1. the lint: a box-only document is clean; every forbidden primitive is
     flagged; prose and fences around the document do not hide it;
  2. the authoring doors REFUSE a prim model document (the paste door,
     the plan compile step's preview AND apply) with the rule named;
  3. a box model compiles untouched - the policy costs nothing when kept;
  4. non-model tracks are NOT gated (a swept-solid prop document passes);
  5. the override: model_geometry = any on a scope opens it, and the
     resolver says where the answer came from;
  6. the re-filing doors stay open (resize on a legacy prim revision);
  7. every prompt door TEACHES the rule (model prompt, engineered prompt,
     role briefing, plan prompt) and none teaches prims for STRATA models;
  8. the self-check fails a prim model document before a round is wasted;
  9. the context package carries the policy + the classification table.

Run:  python3 checks/test_geometry_policy.py
Exit: 0 = all pass, 1 = failures.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

FAILS = []


def check(name, cond, detail=""):
    if cond:
        print(f"  PASS  {name}")
    else:
        FAILS.append(f"{name} {detail}")
        print(f"  FAIL  {name}  {detail}")


BOX_MODEL = '''model "gate_box"
bone body pivot=(0,0,0)
  box from=(-4,0,-2) to=(4,10,2) color=#3a4048
bone head pivot=(0,10,0) parent=body
  box from=(-3,10,-3) to=(3,16,3) color=#5f6f4a
'''

PRIM_MODEL = '''model "gate_prim"
bone body pivot=(0,0,0)
  box from=(-4,0,-2) to=(4,10,2) color=#3a4048
  cyl at=(0,12,0) r=4 h=6 color=#c0c0c0
'''

A_PROP = '''design "plain bushing"
units=mm
profile section
  path (0,0) (12,0) (12,6) (7,6) (7,12) (0,12)
solid bushing from=section revolve segments=48
assembly
  part bushing at=(0,0,0)
'''


def main():
    print("=" * 70)
    print("STRATA GEOMETRY POLICY - strata.geometry.v1 (boxes only)")
    print("=" * 70)

    import designbridge as db

    # ---- 1. the lint ---------------------------------------------------
    check("lint: box-only document is clean",
          db.strata_geometry_lint(BOX_MODEL) == [])
    forbidden = ("cyl", "tube", "sphere", "cone", "pyramid", "wedge",
                 "hexagon", "ngon", "prism", "dome")
    for shape in forbidden:
        src = f'model "x"\nbone b\n  box from=(0,0,0) to=(1,1,1) color=#fff\n  {shape} at=(0,2,0) r=2 h=3 color=#fff\n'
        hits = db.strata_geometry_lint(src)
        check(f"lint: {shape} is flagged",
              len(hits) == 1 and hits[0]["shape"] == shape
              and hits[0]["no"] == 4, str(hits))
    # prose and fences around the document do not hide it; comments do not
    # false-positive
    wrapped = ("Here is my model:\n```\n" + PRIM_MODEL + "```\nDone.")
    check("lint: prose + fences do not hide the prim",
          len(db.strata_geometry_lint(wrapped)) == 1)
    check("lint: a commented line is not a violation",
          db.strata_geometry_lint(
              "model \"x\"\nbone b\n  # cyl planned later\n"
              "  box from=(0,0,0) to=(1,1,1) color=#fff\n") == [])
    ref = db.strata_geometry_refusal(db.strata_geometry_lint(PRIM_MODEL))
    check("refusal names the rule, the line and the fix",
          "strata.geometry.v1" in ref and "cyl" in ref
          and "Line(s) 4" in ref and "stepped box profile" in ref)

    # ---- workspace for the door tests ----------------------------------
    from studio_server import StudioStorage
    from studio.runbook import plan_runbook

    ws = Path(tempfile.mkdtemp(prefix="geo_policy_"))
    try:
        st = StudioStorage(ws)
        pid = st._insert_project({"name": "gate_test", "track": "model",
                                  "folder": "lab", "brief": "gate suite"})

        # ---- 2. the doors refuse ---------------------------------------
        try:
            st.compile_and_save({"projectId": pid, "rawAiResponse": PRIM_MODEL,
                                 "mode": "edit", "userPrompt": "prim"})
            check("door: prim model refused", False, "no ValueError raised")
        except ValueError as exc:
            check("door: prim model refused, rule named",
                  "strata.geometry.v1" in str(exc) and "cyl" in str(exc))

        plan = {"format": "strata.plan.v2",
                "steps": [{"op": "compile", "asset": "gate_test",
                           "source": PRIM_MODEL}]}
        rep = plan_runbook(st, plan, json.dumps(plan), apply=False)
        check("plan preview: prim compile refused",
              rep["steps"][0]["ok"] is False
              and "strata.geometry.v1" in rep["steps"][0]["detail"])
        rep = plan_runbook(st, plan, json.dumps(plan), apply=True)
        check("plan apply: prim compile refused too",
              rep["steps"][0]["ok"] is False
              and "strata.geometry.v1" in rep["steps"][0]["detail"])

        # ---- 3. a box model compiles untouched ------------------------
        out = st.compile_and_save({"projectId": pid,
                                   "rawAiResponse": BOX_MODEL,
                                   "mode": "edit", "userPrompt": "box"})
        check("door: box model compiles fine",
              out.get("ok") and out.get("status") != "FAIL")

        # ---- 4. non-model tracks are not gated ------------------------
        ppid = st._insert_project({"name": "bushing_test", "track": "prop",
                                   "brief": "prop gate test"})
        out = st.compile_and_save({"projectId": ppid, "rawAiResponse": A_PROP,
                                   "mode": "edit", "userPrompt": "prop"})
        check("door: a prop document (revolve) is NOT gated",
              out.get("ok"), str(out.get("error"))[:80])

        # ---- 5. the override ------------------------------------------
        st.set_scope_setting("dir:lab", "model_geometry", "any")
        out = st.compile_and_save({"projectId": pid,
                                   "rawAiResponse": PRIM_MODEL,
                                   "mode": "edit", "userPrompt": "allowed"})
        pol = st.resolved_model_geometry(pid)
        check("override: model_geometry=any opens the door",
              out.get("ok"))
        check("override: resolver reports the open scope",
              pol["mode"] == "any" and "lab" in pol["fromLabel"], str(pol))
        plan = {"format": "strata.plan.v2",
                "steps": [{"op": "compile", "asset": "gate_test",
                           "source": PRIM_MODEL}]}
        rep = plan_runbook(st, plan, json.dumps(plan), apply=False)
        check("override: the plan preview agrees (no refusal)",
              rep["steps"][0]["ok"] is True, rep["steps"][0]["detail"][:80])
        st.set_scope_setting("dir:lab", "model_geometry", "boxes")
        pol = st.resolved_model_geometry(pid)
        check("override: back to boxes, the door refuses again",
              pol["mode"] == "boxes")

        # ---- 6. the re-filing doors stay open --------------------------
        st.set_scope_setting("dir:lab", "model_geometry", "any")
        st.compile_and_save({"projectId": pid, "rawAiResponse": PRIM_MODEL,
                             "mode": "edit", "userPrompt": "legacy revision"})
        st.set_scope_setting("dir:lab", "model_geometry", "boxes")
        rz = st.resize_documents({"ids": [pid], "factor": 1.5,
                                  "note": "legacy prim resize"})
        check("re-file: legacy prim revision still resizes",
              not any(e.get("ok") is False for e in rz.get("results", [])))

        # ---- 7. every prompt door teaches the rule ---------------------
        mp = db.prompt_model("a test guard mob")
        check("prompt: prompt_model teaches BOXES ONLY",
              "BOXES ONLY" in mp and "strata.geometry.v1" in mp)
        check("prompt: prompt_model no longer offers prims",
              "SHAPED PRIMITIVES" not in mp
              and "Mix boxes and prims freely" not in mp)
        from studio.prompts import build_engineered_prompt
        for kind, dsl in (("model", BOX_MODEL),):
            ep_out = build_engineered_prompt(
                {"track": kind, "name": "gate_test", "dsl": dsl,
                 "mode": "edit",
                 "instruction": "widen the arms"})
            ep = ep_out.get("prompt") or ""
            check("prompt: engineered prompt teaches the policy",
                  "strata.geometry.v1" in ep
                  and "BOXES" in ep)
            check("prompt: engineered prompt no longer teaches prims",
                  "a barrel is a cyl" not in ep)
        from studio.roles import role_prompt
        rb = role_prompt(st, "coder", {})
        check("prompt: role briefing states BOXES ONLY",
              "BOXES ONLY" in rb and "strata.geometry.v1" in rb)
        from studio.runbook import runbook_prompt
        rp = runbook_prompt(st, {})
        check("prompt: plan prompt carries the policy + classification",
              "strata.geometry.v1" in rp and "WHICH TRACK" in rp
              and "context" in rp and "SAFE PLANNING PATTERN" in rp)

        # ---- 8. the self-check fails a prim model before the round ----
        reply = ws / "reply.txt"
        reply.write_text("Here you go:\n```text\n" + PRIM_MODEL + "\n```\n")
        r = subprocess.run([sys.executable,
                            "checks/self_check_source.py", str(reply)],
                           capture_output=True, text=True,
                           cwd=os.path.dirname(os.path.dirname(
                               os.path.abspath(__file__))))
        check("self-check: prim model document FAILS with the policy line",
              r.returncode == 1 and "POLICY strata.geometry.v1" in r.stdout)
        reply2 = ws / "reply2.txt"
        reply2.write_text(BOX_MODEL)
        r = subprocess.run([sys.executable,
                            "checks/self_check_source.py", str(reply2)],
                           capture_output=True, text=True,
                           cwd=os.path.dirname(os.path.dirname(
                               os.path.abspath(__file__))))
        check("self-check: box model document passes clean",
              r.returncode == 0 and "POLICY" not in r.stdout)

        # ---- 9. the context package carries the policy -----------------
        from studio.context import build_context_package
        pkg = build_context_package(st, {"goal": "gate suite", "folder": "lab"})
        check("context: policy + classification ride the package",
              pkg["format"] == "strata.context.v1"
              and pkg["rules"]["geometryPolicy"]["rule"] == "strata.geometry.v1"
              and pkg["rules"]["geometryPolicy"]["mode"] == "boxes"
              and len(pkg["rules"]["classification"]) == 6)
    finally:
        shutil.rmtree(ws, ignore_errors=True)

    print("-" * 70)
    if FAILS:
        print(f"{len(FAILS)} FAILURE(S):")
        for f in FAILS:
            print("  - " + f)
        return 1
    print("ALL GEOMETRY-POLICY REGRESSIONS PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
