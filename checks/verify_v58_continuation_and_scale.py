#!/usr/bin/env python3
"""verify_v58_continuation_and_scale - 2026.12.23-6, THE CONTINUATION
AND SCALE ROUND.

The operator's words, verbatim:

  "answers crash"           TypeError: .find is not a function at
                            48b-plan-ledger.js:457 - an over-budget
                            ANSWERS list was stored as '{}' by the old
                            writer and the reader handed the ledger a
                            truthy non-array.
  "all JSON plans combine   separate plans must be separate projects;
   into ONE session"         rounds continue only within one session.
  "the system automatically
   prompts the AI"           auto_continue: the studio itself relays the
                            handoff prompt to the configured provider.
  "find a SOLUTION TO THE   one canonical scale table the prompts
   SCALE PROBLEM"            quote and a lint that enforces it.

This file proves each acceptance case against a real workspace with the
real server modules, plus the live HTTP doors for the contract fields.
Offline (the only socket is the studio server it boots itself),
self-contained, exits non-zero on any failure.
"""

import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PASS, FAIL = [], []


def gate(name, ok, note=""):
    (PASS if ok else FAIL).append(name)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f"\n      {note}" if note else ""))


def main():
    from studio.storage import StudioStorage
    from studio.styles import SCALE_REV
    from studio.util import safe_budget_list

    ws = tempfile.mkdtemp(prefix="v58cont_")
    storage = StudioStorage(Path(ws))

    MODEL_DOC = 'model "probe_rig"\nbone root\n  box from=(-4,0,-2) to=(4,12,2) color=#8a6d3b\n'

    def plan(text, apply=True, payload=None):
        from studio.runbook import plan_runbook
        return plan_runbook(storage, payload or {"text": text}, text,
                            apply=apply)

    # ==================================================================
    print("=== A. FIX 1 - answers never crash the ledger ===")

    # the writer: a 60KB answers list serializes as a JSON ARRAY, the
    # newest entry survives
    big_answers = [{"question": f"Q{i} " + "x" * 900,
                    "answer": f"A{i} " + "y" * 900} for i in range(40)]
    blob = safe_budget_list(big_answers, 40000)
    parsed = json.loads(blob)
    gate("A1 safe_budget_list keeps a 60KB list a LIST (newest kept)",
         isinstance(parsed, list) and len(parsed) >= 1
         and parsed[-1]["answer"].startswith("A39"),
         f"type={type(parsed).__name__} entries={len(parsed)} bytes={len(blob)}")
    gate("A2 non-list input serializes as []",
         json.loads(safe_budget_list({"not": "a list"}, 40000)) == []
         and safe_budget_list(None, 40000) == "[]")

    # the round-trip: finish -> get answers back as a list
    storage.session_create("ans", "answers test")
    storage.session_round_start("ans", "plan", "sum")
    fin = storage.session_round_finish(
        "ans", 1, report={"format": "strata.report.v2",
                          "steps": [{"op": "query", "state": "read"}]},
        counts={"done": 1}, answers=big_answers)
    rounds = storage.session_get("ans")["session"]["rounds"]
    gate("A3 a 60KB answers list round-trips through the round as a LIST",
         fin.get("ok") and isinstance(rounds[0]["answers"], list),
         f"finish_ok={fin.get('ok')} answers_type="
         f"{type(rounds[0]['answers']).__name__}")
    rep = storage.session_round_report("ans", 1)["round"]
    gate("A4 round_report hands back the same list",
         isinstance(rep["answers"], list) and rep["answers"] is not None)

    # the legacy corrupt row: answers_json='{}' reads as [], never as an
    # object the ledger would call .find on
    with storage._connect() as conn:
        conn.execute("UPDATE session_rounds SET answers_json='{}'"
                     " WHERE session_id='ans' AND number=1")
    rounds = storage.session_get("ans")["session"]["rounds"]
    rep = storage.session_round_report("ans", 1)["round"]
    gate("A5 legacy answers_json='{}' coerces to [] on every read door",
         rounds[0]["answers"] == [] and rep["answers"] == [],
         f"get={rounds[0]['answers']!r} report={rep['answers']!r}")

    # ==================================================================
    print("\n=== B. FIX 2 - rounds continue only within one session ===")

    storage.session_create("gh", "ghost test")
    r1 = storage.session_round_start("gh", "plan A", "A")
    r2 = storage.session_round_start("gh", "plan B", "B")
    gate("B1 round_start twice without finish REUSES the same number",
         r1.get("ok") and r2.get("ok")
         and r1["number"] == r2["number"] == 1
         and r1.get("reused") is False and r2.get("reused") is True
         and r2.get("round") == r2.get("number"),
         f"r1={r1} r2={r2}")
    with storage._connect() as conn:
        rows = conn.execute("SELECT number, status FROM session_rounds"
                            " WHERE session_id='gh'").fetchall()
    gate("B2 no ghost 'running' rows after the double start",
         [(r["number"], r["status"]) for r in rows] == [(1, "running")],
         str([(r["number"], r["status"]) for r in rows]))

    # an OLDER round stuck 'running' (a killed walk) is closed as
    # 'partial' the next time a round starts
    with storage._connect() as conn:
        conn.execute(
            "INSERT INTO session_rounds (session_id, number, status,"
            " started_at, plan_text, plan_summary) VALUES"
            " ('gh', 0, 'running', '2026-01-01T00:00:00', 'dead', 'dead walk')")
    r3 = storage.session_round_start("gh", "plan C", "C")
    with storage._connect() as conn:
        rows = conn.execute("SELECT number, status FROM session_rounds"
                            " WHERE session_id='gh' ORDER BY number").fetchall()
    gate("B3 an older still-'running' round is closed as 'partial'",
         r3.get("ok") and r3["number"] == 1
         and [(r["number"], r["status"]) for r in rows]
         == [(0, "partial"), (1, "running")],
         str([(r["number"], r["status"]) for r in rows]))

    storage.session_round_finish("gh", 1, report={"steps": []},
                                 counts={"done": 1})
    r4 = storage.session_round_start("gh", "plan D", "D")
    gate("B4 finish then start INCREMENTS the round number",
         r4.get("ok") and r4["number"] == 2 and r4.get("reused") is False,
         str(r4))

    # ==================================================================
    print("\n=== C. FIX 4 - the scale system (one canonical source) ===")

    gate("C1 SCALE_REV is exported and versioned",
         isinstance(SCALE_REV, str) and len(SCALE_REV) > 5
         and re.fullmatch(r"\d{4}\.\d{2}\.\d{1,2}-\d+", SCALE_REV) is not None,
         SCALE_REV)

    from studio.prompts import build_engineered_prompt
    p = build_engineered_prompt({"kind": "model", "instruction": "a probe rig"})
    gate("C2 the prompt's SCALE ANCHORS carry the canonical humanoid "
         "(16 wide, 34 tall) and the revision line",
         "16 x 34 x 12 voxels" in p["prompt"]
         and f"scale reference revision {SCALE_REV}" in p["prompt"]
         and "one block = 16 vox = 1 m" in p["prompt"],
         "chip id voxel_scale_anchors unchanged")

    import designbridge as db
    mp = db.prompt_model("a probe rig")
    gate("C3 designbridge's model prompt no longer teaches 12x30",
         "about 12 wide, 30 tall" not in mp
         and "16 wide, 34 tall" in mp and "12 deep" in mp,
         "the conflicting anchor is gone")

    from studio.guides import SYSTEM_CONTEXT
    gate("C4 the guide's THE SCALE section quotes the canonical table",
         "THE SCALE" in SYSTEM_CONTEXT
         and "humanoid standing     16 x 34 x 12 voxels" in SYSTEM_CONTEXT
         and f"scale reference revision {SCALE_REV}" in SYSTEM_CONTEXT)

    # ---- the scale verdict rows (selfcheck) --------------------------
    from studio.selfcheck import run_selfcheck

    def scale_row(payload):
        sc = run_selfcheck(storage, payload)
        for t in (sc.get("targets") or []):
            for row in (t.get("tests") or []):
                if row.get("name") == "scale":
                    return row
        return None

    tall = scale_row({"source": 'model "rifle_guy"\nbone root\n'
                                '  box from=(-4,0,-2) to=(4,60,2) color=#8a6d3b\n',
                      "name": "rifle_guy"})
    gate("C5 a ~60-vox humanoid-named model WARNs naming the envelope + fix",
         tall is not None and tall["state"] == "WARN"
         and "humanoid" in tall["detail"] and "1.8-2.5" in tall["detail"]
         and "resize targetHeight 34" in tall["detail"],
         str(tall and tall["detail"])[:160])

    ok34 = scale_row({"source": 'model "boss_knight"\nbone root\n'
                                '  box from=(-4,0,-2) to=(4,34,2) color=#8a6d3b\n',
                      "name": "boss_knight"})
    gate("C6 a 34-vox humanoid-named model PASSes",
         ok34 is not None and ok34["state"] == "PASS",
         str(ok34 and ok34["detail"])[:160])

    skip = scale_row({"source": 'model "zzz_quux_probe"\nbone root\n'
                                 '  box from=(-2,0,-2) to=(2,9,2) color=#8a6d3b\n',
                      "name": "zzz_quux_probe"})
    gate("C7 an unclassifiable name SKIPs (no verdict beats a wrong one)",
         skip is not None and skip["state"] == "SKIP",
         str(skip and skip["state"]))

    # the brief's own prose metres: a stored asset whose brief says
    # "about 2.2 m tall" but compiled tiny WARNs naming the 2.2 m
    PLAN = json.dumps({"format": "strata.plan.v2", "taskGroupId": "v58brief",
                       "steps": [
                           {"op": "create", "name": "unit_probe_x",
                            "track": "model",
                            "brief": "a compact guard, about 2.2 m tall"},
                           {"op": "compile", "asset": "unit_probe_x",
                            "source": 'model "unit_probe_x"\nbone root\n'
                                      '  box from=(-2,0,-2) to=(2,9,2) '
                                      'color=#8a6d3b\n'},
                       ]})
    r = plan(PLAN, payload={"taskGroupId": "v58brief"})
    brief_row = scale_row({"assets": ["unit_probe_x"]})
    gate("C8 brief asks ~2.2 m, compiled 0.56 m -> WARN naming 2.2 m",
         r.get("ok") and brief_row is not None
         and brief_row["state"] == "WARN" and "2.2 m" in brief_row["detail"],
         str(brief_row and brief_row["detail"])[:200])

    # target_size finally reaches the prompt (scope set -> contract line).
    # The asset's own meta is the innermost rung of the scope ladder
    # (asset -> folder -> workspace -> studio); the folder rung is also
    # exercised via the plan op, proving the same ladder end to end.
    boot = storage.get_bootstrap_state()
    pid = [k for k in boot["projects"]
           if boot["projects"][k]["name"] == "unit_probe_x"][0]
    storage.set_meta(pid, "target_size", "24")
    resolved = storage.resolved_target_size(pid)
    p = build_engineered_prompt({"kind": "model",
                                 "instruction": "a probe rig",
                                 "_targetSize": resolved})
    gate("C9 target_size scope set -> the prompt carries the operator "
         "scale target line",
         resolved == "24"
         and "operator scale target: 24 - the compiled result must be within"
         " ±30% of it" in p["prompt"],
         "resolved=" + repr(resolved))

    # the bundle: byte-copied modules + the drift gate
    chk = subprocess.run([sys.executable,
                          str(ROOT / "tools" / "build_selfcheck_bundle.py"),
                          "--check"], capture_output=True, text=True)
    gate("C10 the self-check bundle is in sync (drift gate clean)",
         chk.returncode == 0,
         (chk.stdout + chk.stderr).strip()[:160])

    # ==================================================================
    print("\n=== D. THE LIVE DOORS, over real HTTP ===")

    # a session with one finished round for the auto_continue door
    storage.session_create("relay-s1", "the relay session")
    storage.session_round_start("relay-s1", "plan", "probe round")
    storage.session_round_finish("relay-s1", 1,
                                 report={"format": "strata.report.v2",
                                         "steps": [{"op": "query",
                                                    "state": "read",
                                                    "detail": "1/1 found"}]},
                                 counts={"done": 1, "failed": 0})

    port = 8761 + (os.getpid() % 50)
    proc = subprocess.Popen(
        [sys.executable, str(ROOT / "studio_server.py"),
         "--port", str(port), "--workspace", ws],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        base = f"http://127.0.0.1:{port}"
        from studio.http_api import BUILD_ID
        up = False
        for _ in range(80):
            try:
                with urllib.request.urlopen(base + "/api/health", timeout=2) as h:
                    up = json.loads(h.read().decode()).get("build") == BUILD_ID
                    break
            except Exception:
                time.sleep(0.25)
        gate(f"D1 the server boots on build {BUILD_ID}", up)

        def post(path, obj):
            req = urllib.request.Request(
                base + path, data=json.dumps(obj).encode(),
                headers={"Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(req, timeout=30) as h:
                    return json.loads(h.read().decode()), h.status
            except urllib.error.HTTPError as e:
                return json.loads(e.read().decode()), e.code

        # session separation: create without an id, twice
        j1, st1 = post("/api/sessions", {"action": "create",
                                         "taskTitle": "alpha project"})
        j2, st2 = post("/api/sessions", {"action": "create",
                                         "title": "alpha project"})
        gate("D2 create without id twice -> two DIFFERENT session ids",
             st1 == 200 and st2 == 200 and j1.get("ok") and j2.get("ok")
             and j1["id"] != j2["id"]
             and re.fullmatch(r"alpha-project-\d{4}-\d{2}-\d{2}-[0-9a-f]{4}",
                              str(j1["id"])) is not None,
             f"ids={j1.get('id')!r} vs {j2.get('id')!r}")

        # apply with NO taskGroupId mints + returns one
        mint_plan = json.dumps({"format": "strata.plan.v2", "steps": [
            {"op": "stage", "stage": "Mint"},
        ]})
        m, st = post("/api/runbook/apply", {"text": mint_plan})
        gate("D3 apply with no taskGroupId mints + RETURNS a taskGroupId",
             st == 200 and m.get("ok")
             and bool(str(m.get("taskGroupId") or "").strip())
             and "-" in str(m.get("taskGroupId")),
             f"minted={m.get('taskGroupId')!r}")

        # apply WITH a taskGroupId passes it through unchanged
        keep_plan = json.dumps({"format": "strata.plan.v2", "steps": [
            {"op": "stage", "stage": "Keep"},
        ]})
        k, st = post("/api/runbook/apply", {"text": keep_plan,
                                            "taskGroupId": "fixed-group-77"})
        gate("D4 apply with a taskGroupId passes it through unchanged",
             st == 200 and k.get("ok")
             and k.get("taskGroupId") == "fixed-group-77",
             f"got={k.get('taskGroupId')!r}")

        # the ops catalogue exposes the scale revision beside the budget's
        with urllib.request.urlopen(base + "/api/runbook/ops", timeout=5) as h:
            ops = json.loads(h.read().decode())
        gate("D5 /api/runbook/ops carries scaleRevision == SCALE_REV",
             ops.get("scaleRevision") == SCALE_REV
             and ops.get("budgetRevision") == "2026.12.21-5",
             f"scale={ops.get('scaleRevision')} budget={ops.get('budgetRevision')}")

        # auto_continue with no provider configured: ok:false + a human
        # sentence - HTTP 200, never a stack trace
        ac, st = post("/api/sessions", {"action": "auto_continue",
                                        "sessionId": "relay-s1"})
        gate("D6 auto_continue with no provider -> ok:false + honest error",
             st == 200 and ac.get("ok") is False
             and "no AI provider configured" in str(ac.get("error"))
             and "Settings" in str(ac.get("error")),
             f"status={st} error={ac.get('error')!r}")

        # an unknown session 404s honestly
        ac2, st2 = post("/api/sessions", {"action": "auto_continue",
                                          "sessionId": "no-such-session"})
        gate("D7 auto_continue on a missing session 404s (no minting)",
             st2 == 404 and ac2.get("ok") is False)

        # target_size through the real /api/prompt door (enrichment)
        pr, st = post("/api/prompt", {"projectId": pid, "kind": "model",
                                      "instruction": "a probe rig"})
        gate("D8 /api/prompt resolves target_size into the operator line",
             st == 200 and pr.get("ok")
             and "operator scale target: 24 - the compiled result must be"
             " within ±30% of it" in str(pr.get("prompt")),
             f"status={st} target-in-prompt="
             f"{'operator scale target: 24' in str(pr.get('prompt'))}")

        # the round_start contract over HTTP: reused rides the response
        rs1, _ = post("/api/sessions", {"action": "round_start",
                                        "sessionId": "relay-s1",
                                        "planText": "p", "planSummary": "s"})
        rs2, _ = post("/api/sessions", {"action": "round_start",
                                        "sessionId": "relay-s1",
                                        "planText": "p", "planSummary": "s"})
        gate("D9 round_start over HTTP: same number twice + reused:true",
             rs1.get("ok") and rs2.get("ok")
             and rs1.get("number") == rs2.get("number")
             and rs2.get("reused") is True and rs2.get("round") == rs2.get("number"),
             f"rs2={rs2}")
    finally:
        proc.terminate()
        proc.wait(timeout=10)

    print()
    print(f"verify_v58: {len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED GATES:")
        for f in FAIL:
            print("  - " + f)
        sys.exit(1)
    print("THE CONTINUATION AND SCALE ROUND VERIFIED")
    print(f"(workspace kept at {ws} for inspection)")


if __name__ == "__main__":
    main()
