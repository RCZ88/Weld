#!/usr/bin/env python3
"""Live test of the new prompt/role/restyle/errors plan ops against a
scratch storage - preview AND apply - plus the registry/prompt checks."""
import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

WORK = Path(tempfile.mkdtemp(prefix="db_ops_test_"))


def rows_by_op(rows, op):
    return [r for r in rows if r.get("op") == op]


def main() -> int:
    from studio.storage import StudioStorage
    from studio.runbook import plan_runbook, RUNBOOK_OPS

    st = StudioStorage(WORK)

    # seed: one folder, one compiling asset so restyle has scope
    plan_seed = {
        "format": "strata.plan.v2",
        "steps": [
            {"op": "folder", "path": "village"},
            {"op": "create", "name": "hut", "track": "model", "folder": "village",
             "brief": "a small hut"},
            {"op": "compile", "asset": "hut",
             "source": ('model "hut"\nbone body pivot=(0,0,0)\n'
                        "  box from=(-6,0,-5) to=(6,12,5) color=#8A7A5A\n"
                        "bone roof parent=body pivot=(0,12,0)\n"
                        "  box from=(-8,12,-7) to=(8,18,7) color=#5f4a3a\n")},
        ],
    }
    r = plan_runbook(st, {}, json.dumps(plan_seed), apply=True)
    assert r["ok"], r
    assert r["counts"]["failed"] == 0, r["counts"]

    # ---- the new ops, in one plan ------------------------------------
    plan_new = {
        "format": "strata.plan.v2",
        "steps": [
            {"op": "stage", "name": "prompt rounds"},
            {"op": "prompt", "asset": "hut", "mode": "new_take",
             "instruction": "a taller hut with a stone base"},
            {"op": "role", "role": "coder"},
            {"op": "restyle", "folder": "village",
             "direction": "weathered autumn"},
            {"op": "errors"},
            {"op": "prompt", "asset": "ghost_asset"},          # FAIL: no brief
            {"op": "role", "role": "nope"},                    # FAIL: unknown
        ],
    }
    pv = plan_runbook(st, {}, json.dumps(plan_new), apply=False)
    assert pv["ok"], pv
    rows = pv["steps"]
    p, ro, rs, er = rows[1], rows[2], rows[3], rows[4]
    bad_p, bad_r = rows[5], rows[6]
    for op in ("prompt", "role", "restyle", "errors"):
        assert rows_by_op(rows, op), f"missing row for {op}"
    assert p["ok"], p["detail"]
    assert p.get("relay") and p.get("needsHuman"), p
    assert len(p.get("message") or "") > 400, "engineered prompt too short"
    assert "hut" in p["message"]
    assert ro["ok"], ro["detail"]
    assert ro.get("relay"), ro
    assert len(ro.get("message") or "") > 200, "role briefing too short"
    assert rs["ok"], rs["detail"]
    assert "RESTYLE" in (rs.get("message") or "").upper(), "not a restyle prompt"
    assert er["ok"], er["detail"]
    assert er["data"]["total"] == 0 and er["data"]["assets"] == []
    assert bad_p["op"] == "prompt" and not bad_p["ok"], bad_p
    assert bad_r["op"] == "role" and not bad_r["ok"], bad_r

    # flow-op counting convention: the stage (1) and the errors read (1)
    # count as done; the prompt stops never count - and a MALFORMED stop
    # (missing asset, unknown role) is reported in its row, not as a problem,
    # exactly like ask_human and relay.
    assert pv["counts"]["willDo"] == 2, pv["counts"]
    assert pv["counts"]["problems"] == 0, pv["counts"]
    assert sum(1 for r in rows if not r["ok"]) == 2, \
        "the two malformed stops must still carry ok=False rows"

    # ---- apply: identical rows, nothing breaks ------------------------
    ap = plan_runbook(st, {}, json.dumps(plan_new), apply=True)
    assert ap["ok"], ap
    arows = ap["steps"]
    assert arows[1]["ok"] and len(arows[1]["message"]) > 400
    assert arows[2]["ok"] and arows[3]["ok"] and arows[4]["ok"]
    # the library is untouched by prompt rounds
    hut = [x for x in (st.get_bootstrap_state().get("projects") or {}).values()
           if x.get("name") == "hut"]
    assert len(hut) == 1 and len(hut[0].get("commits") or []) == 1, \
        "prompt rounds must not add revisions"

    # ---- the plan prompt teaches the new ops --------------------------
    from studio.runbook import runbook_prompt
    txt = runbook_prompt(st, {})
    for word in ("'op':'prompt'", "'op':'role'", "'op':'restyle'",
                 "'op':'errors'", "self_check_source"):
        assert word in txt, f"plan prompt does not teach {word}"

    # ---- registry ------------------------------------------------------
    for op in ("prompt", "role", "restyle"):
        assert RUNBOOK_OPS[op].get("flow"), op
    assert RUNBOOK_OPS["errors"].get("read"), "errors must be a read op"

    # ---- errors op sees a failing asset --------------------------------
    st.create_project({"name": "broken", "track": "model"})
    st.compile_and_save({"projectId": "broken",          # safe_slug of the name
                         "rawAiResponse": 'model "broken"\nbone body pivot=(0,0,0)\n'
                                          "  box from=(-6,0) to=(6,12,5)\n"})
    r2 = plan_runbook(st, {}, json.dumps({"format": "strata.plan.v2",
                                          "steps": [{"op": "errors"}]}))
    er2 = r2["steps"][0]
    assert er2["ok"] and er2["data"]["total"] >= 1, er2
    assert any(a["name"] == "broken" for a in er2["data"]["assets"]), er2

    print("ALL OPS TESTS PASSED")
    shutil.rmtree(WORK, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
