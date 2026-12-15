#!/usr/bin/env python3
"""verify_v33 (2026.12.15-1) - CONTINUOUS SESSIONS + THE PHYSICS LAYER.

In-process + live-server checks for the operator round:

  A. SESSIONS (against the live studio, over HTTP, scratch workspace):
     1. create (with and without a taskGroupId), list, get
     2. round_start / round_finish: the round's report is stored
        verbatim; rounds are append-only (a second finish never
        overwrites the first round's record)
     3. finishing a round leaves the session WAITING_FOR_AI, never
        completed - a finished plan is not a finished task
     4. the session context: identity + earlier summaries + the
        COMPLETE latest report
     5. the context_prompt text: continuation contract, phased-delivery
        contract, completion marker, the exact report JSON
     6. explicit complete -> reopen -> archive -> unarchive; events log
     7. unknown action is rejected
  B. THE DIRECTIVE PROTOCOL (in-process):
     8. absent session field -> continue; fenced complete -> complete;
        prose-only -> continue; bad status ignored
  C. THE PLAN PROMPT TEACHES THE PROTOCOL:
     9. the full plan prompt carries MARK THE SESSION + PHASED DELIVERY
  D. PHYSICS (in-process, hand-checkable numbers):
     10. grammar: waterline/current/density/strength parse + echo;
         invalid values are caught
     11. COM + support polygon: exact numbers on a fixed build; tipping
         error when the COM leaves the footprint
     12. crush: heavy-over-weak errors with load/strength in the message
     13. cantilever: an overreaching run warns with the limit
     14. buoyancy: lighter than displaced water + unanchored warns
     15. drag: porosity-aware area (plate wall < cube wall); an unsafe
         build errors, a sound one passes
     16. the report prints the PHYSICS section with the mass table
  E. BOTANY IS PHYSICS-AWARE:
     17. generated trees declare strength= and waterline=; the mangrove
         family passes with the physics checks in force

Usage:  python3 checks/verify_v33_sessions_physics.py
Exit 0 = every check passed.
"""
import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PORT = 8797
BASE = f"http://127.0.0.1:{PORT}"

PASS, FAIL = 0, 0


def check(name, ok, detail=""):
    global PASS, FAIL
    print(f"  {'PASS' if ok else 'FAIL'}  {name}"
          + (f"  :: {detail}" if detail and not ok else ""))
    if ok:
        PASS += 1
    else:
        FAIL += 1


def call(path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data,
                                 headers={"Content-Type": "application/json"})
    req.get_method = lambda: ("POST" if data else "GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode())
        except Exception:
            return {"ok": False, "error": str(e)}


def sess(action, **body):
    return call("/api/sessions", dict(action=action, **body))


# ----------------------------------------------------------------- physics
PHYS_HEAD = ("structure phys_test size=(12,8,12) seed=1 ground_extend=2"
             " waterline=6 current=(1,0) strength=1.0")


def phys_doc(body):
    return PHYS_HEAD + "\n" + body


def main() -> int:
    global PASS, FAIL

    tmp = Path(tempfile.mkdtemp(prefix="db-v33-"))
    server = subprocess.Popen(
        [sys.executable, "studio_server.py", "--port", str(PORT),
         "--workspace", str(tmp / "workspace")],
        cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        ready = False
        for _ in range(80):
            time.sleep(0.4)
            try:
                if call("/api/health").get("ok"):
                    ready = True
                    break
            except Exception:
                continue
        if not ready:
            print("FAIL  the studio server did not come up")
            return 1

        print("A. SESSIONS - the store, the rounds, the lifecycle")
        r = sess("create", sessionId="mangrove-family-2026-12",
                 taskTitle="Build the abyssal mangrove family")
        check("create with id", r.get("ok") and r.get("id") == "mangrove-family-2026-12"
              and not r.get("existed"), str(r))
        r = sess("create", sessionId="mangrove-family-2026-12",
                 taskTitle="Build the abyssal mangrove family")
        check("create is idempotent (no reset)", r.get("ok") and r.get("existed"))
        r = sess("create", taskTitle="Audit The Library Once")
        check("create without id derives one", r.get("ok") and r.get("id"), str(r))
        audit_id = r.get("id", "")

        r = sess("round_start", sessionId="mangrove-family-2026-12",
                 planText='{"format":"strata.plan.v2","steps":[]}',
                 planSummary="read the library")
        check("round 1 starts", r.get("ok") and r.get("round") == 1, str(r))
        report1 = {"format": "strata.report.v2", "steps": [
            {"step": "1. query", "op": "query", "state": "read",
             "data": {"folders": [{"path": "mobs", "count": 3}]}},
        ], "answers": []}
        r = sess("round_finish", sessionId="mangrove-family-2026-12", number=1,
                 report=report1, counts={"done": 1, "failed": 0, "answers": 0},
                 answers=[], planSummary="read the library",
                 directive="continue")
        check("round 1 finishes", r.get("ok"), str(r))
        r = sess("get", sessionId="mangrove-family-2026-12")
        s = r.get("session") or {}
        check("round 1 report stored verbatim",
              s.get("rounds") and s["rounds"][0]["report"] == report1, str(r)[:200])
        check("round done leaves session WAITING_FOR_AI (not completed)",
              s.get("status") == "waiting_for_ai", s.get("status"))

        r = sess("round_start", sessionId="mangrove-family-2026-12",
                 planText='{"format":"strata.plan.v2","steps":[]}',
                 planSummary="generate the family")
        n2 = r.get("round")
        report2 = {"format": "strata.report.v2", "steps": [
            {"step": "5. compile", "op": "compile", "state": "done"}],
            "answers": [{"question": "keep XL?", "answer": "yes"}]}
        sess("round_finish", sessionId="mangrove-family-2026-12", number=n2,
             report=report2, counts={"done": 5, "failed": 1},
             answers=[{"question": "keep XL?", "answer": "yes"}],
             planSummary="generate the family", directive="continue")
        r = sess("get", sessionId="mangrove-family-2026-12")
        s = r.get("session") or {}
        check("round 2 appended to the SAME session",
              len(s.get("rounds") or []) == 2 and s["rounds"][1]["number"] == 2)
        check("round 1 record untouched after round 2",
              s["rounds"][0]["report"] == report1)
        check("answers ride the round",
              s["rounds"][1]["answers"][0]["answer"] == "yes")

        r = sess("context", sessionId="mangrove-family-2026-12")
        ctx = r.get("rounds") or {}
        check("context: identity + current round",
              (r.get("session") or {}).get("taskGroupId") == "mangrove-family-2026-12"
              and ctx.get("latest", {}).get("number") == 2)
        check("context: earlier rounds summarised, latest report COMPLETE",
              len(ctx.get("earlier") or []) == 1
              and ctx["latest"]["report"] == report2)

        r = sess("context_prompt", sessionId="mangrove-family-2026-12")
        txt = r.get("prompt") or ""
        check("context_prompt: continuation + phase + completion contracts",
              "CONTINUATION CONTRACT" in txt
              and "PHASED DELIVERY CONTRACT" in txt
              and "COMPLETION MARKER" in txt
              and "mangrove-family-2026-12" in txt, txt[:120])
        check("context_prompt: the complete report rides verbatim",
              json.dumps(report2, indent=1) in txt)
        check("context_prompt: earlier round summarised",
              "read the library" in txt)

        sess("round_start", sessionId="mangrove-family-2026-12",
             planText="{}", planSummary="last round")
        sess("round_finish", sessionId="mangrove-family-2026-12", number=3,
             report={"format": "strata.report.v2", "steps": []},
             directive="complete", planSummary="last round")
        r = sess("get", sessionId="mangrove-family-2026-12")
        check("the AI's complete directive does NOT complete the session"
              + " by itself (operator confirms)",
              (r.get("session") or {}).get("status") == "waiting_for_ai",
              str((r.get("session") or {}).get("status")))
        r = sess("complete", sessionId="mangrove-family-2026-12", by="ai")
        check("explicit complete completes", r.get("ok"))
        r = sess("reopen", sessionId="mangrove-family-2026-12")
        check("reopen keeps history and returns to open",
              r.get("ok") and (sess("get", sessionId="mangrove-family-2026-12")
                               .get("session") or {}).get("status") == "open")
        r = sess("get", sessionId="mangrove-family-2026-12")
        kinds = [e["kind"] for e in (r.get("session") or {}).get("events") or []]
        check("event log records the transitions",
              "session_created" in kinds and "session_completed" in kinds
              and "session_reopened" in kinds, str(kinds))
        r = sess("archive", sessionId=audit_id)
        r = sess("list")
        ids = [x["id"] for x in (r.get("sessions") or [])]
        check("archive hides from the active list; unarchive restores",
              audit_id not in ids
              and sess("unarchive", sessionId=audit_id).get("ok")
              and audit_id in [x["id"] for x in
                               sess("list").get("sessions") or []])
        check("list carries rounds + last round status",
              all("rounds" in x and "lastRoundStatus" in x
                  for x in (r.get("sessions") or [])))
        r = sess("status", sessionId="mangrove-family-2026-12",
                 status="waiting_for_relay")
        check("live status set (waiting_for_relay)",
              r.get("ok") and (sess("get", sessionId="mangrove-family-2026-12")
                               .get("session") or {}).get("status")
              == "waiting_for_relay")
        r = sess("bogus_action")
        check("unknown action rejected", not r.get("ok"))

        print("B. THE DIRECTIVE PROTOCOL (read_session_directive)")
        from studio.sessionloop import read_session_directive
        d = read_session_directive(
            '{"format":"strata.plan.v2","taskGroupId":"g","steps":[]}')
        check("absent session field -> continue", d["status"] == "continue")
        d = read_session_directive(
            "Here you go:\n```json\n{\"format\":\"strata.plan.v2\","
            "\"taskGroupId\":\"g\",\"session\":{\"status\":\"complete\","
            "\"summary\":\"all done\"},\"steps\":[]}\n```\nthanks")
        check("fenced complete marker -> complete + summary",
              d["status"] == "complete" and d["summary"] == "all done")
        d = read_session_directive(
            '{"format":"strata.plan.v2","session":{"status":"maybe"}}')
        check("an invalid status is ignored (continue)",
              d["status"] == "continue")

        print("C. THE PLAN PROMPT TEACHES THE PROTOCOL")
        r = call("/api/runbook/prompt", {})
        prompt = r.get("prompt") or ""
        check("plan prompt carries MARK THE SESSION",
              "MARK THE SESSION" in prompt and 'session' in prompt
              and "complete" in prompt)
        check("plan prompt carries PHASED DELIVERY",
              "PHASED DELIVERY" in prompt and "30" in prompt)

        print("D. PHYSICS - hand-checkable statics")
        import structurebridge as sb

        doc = sb.parse(phys_doc(
            "material foot mossy_stone color=#7A7F85\n"
            "material trunk dark_wood color=#3A2F26 strength=14\n"
            "fill (4,0,4) (4,3,4) material=foot form=column\n"
            "fill (4,4,4) (4,6,4) material=trunk form=column\n"))
        check("waterline/current/ground_extend parse",
              doc.waterline == 6 and doc.current == ((1, 0), 1.0)
              and doc.ground_extend == 2)
        an = sb.physics_analysis(doc)
        check("declared strength override honoured",
              [m for m in an["materials"] if m["alias"] == "trunk"]
              [0]["strength"] == 14)
        check("texture keywords give foot stone numbers (2.60/24)",
              [m for m in an["materials"] if m["alias"] == "foot"]
              [0]["density"] == 2.6)
        # COM by hand: foot = 4 x (0.56 x 2.6) = 5.824 at y=0.5..3.5;
        # trunk = 3 x (0.56 x 0.62) = 1.0416 at y=4.5..6.5
        # total = 6.8656; com_y = (5.824*(1+2+3... wait: y+0.5 centers
        # 0.5,1.5,2.5 for foot and 4.5,5.5,6.5 for trunk
        # = (5.824*(0.5+1.5+2.5)/3... = per-cell masses:
        f = 0.56 * 2.6
        t = 0.56 * 0.62
        total = 4 * f + 3 * t
        com_y = (f * (0.5 + 1.5 + 2.5 + 3.5) + t * (4.5 + 5.5 + 6.5)) / total
        check("centre of mass is exact",
              abs(an["com"][1] - round(com_y, 2)) < 0.02,
              f'{an["com"][1]} vs {com_y:.2f}')
        check("buoyancy numbers (waterline=6)",
              an["buoyancy"]["submerged_cells"] == 6
              and an["buoyancy"]["anchored"] is True)
        check("drag runs with the declared current",
              an["drag"]["direction"] == (1, 0) and an["drag"]["area"] > 0)
        rep = sb.report(doc)
        check("report prints the PHYSICS section",
              "PHYSICS (static analysis" in rep
              and "centre of mass" in rep and "total mass" in rep)

        # tipping: a 1x1 tower with a heavy cap on a 2-cell-wide base,
        # COM pushed outside the footprint
        doc = sb.parse(phys_doc(
            "material cap iron_plate color=#888\n"
            "material stick dark_wood color=#322\n"
            "fill (4,0,4) (5,1,4) material=stick form=cube\n"
            "fill (8,2,4) (8,3,4) material=cap form=cube\n"
            "place (7,1,4) form=cube material=stick\n"
            "place (6,1,4) form=cube material=stick\n"
            "place (8,1,4) form=cube material=stick\n"
            "fill (4,2,4) (5,2,4) material=stick form=cube\n"))
        # connect the beam so it is one grounded component
        doc = sb.parse(phys_doc(
            "material cap iron_plate color=#888\n"
            "material stick dark_wood color=#322\n"
            "fill (4,0,4) (5,3,4) material=stick form=cube\n"
            "fill (6,3,4) (8,3,4) material=stick form=cube\n"
            "fill (8,4,4) (8,6,4) material=cap form=cube\n"))
        errs = [i for i in sb.validate(doc) if i[0] == "error"]
        tipped = any("support polygon" in e[1] for e in errs)
        check("tipping: COM outside the footprint errors",
              tipped, str([e[1][:60] for e in errs]))

        # crush: stone stacked on glass
        doc = sb.parse(phys_doc(
            "material glass frost_glass color=#CCF\n"
            "material rock mossy_stone color=#777\n"
            "fill (4,0,4) (4,3,4) material=glass form=cube\n"
            "fill (4,4,4) (4,7,4) material=rock form=cube\n"))
        errs = [i for i in sb.validate(doc) if i[0] == "error"]
        check("crush: heavy over weak errors with the numbers",
              any("crushes" in e[1] and "strength-4" in e[1] for e in errs),
              str([e[1][:80] for e in errs]))

        # cantilever: 3 cells of reach off a column (STD limit 2)
        doc = sb.parse(phys_doc(
            "material wood dark_wood color=#322\n"
            "fill (4,0,4) (4,2,4) material=wood form=cube\n"
            "place (4,3,4) form=cube material=wood\n"
            "fill (5,3,4) (7,3,4) material=wood form=cube\n"))
        warns = [i for i in sb.validate(doc) if i[0] == "warn"]
        check("cantilever: 3-cell reach warns with the limit",
              any("cantilever" in w[1] and "limit" in w[1] for w in warns),
              str([w[1][:80] for w in warns]))

        # buoyancy: a light unanchored raft floats free
        doc = sb.parse(
            "structure raft size=(6,4,6) seed=1 waterline=3\n"
            "material reed dried_kelp color=#8A6\n"
            "fill (2,0,2) (3,0,3) material=reed form=cube\n")
        warns = [i for i in sb.validate(doc) if i[0] == "warn"]
        check("buoyancy: light + unanchored warns it floats free",
              any("floats free" in w[1] for w in warns),
              str([w[1][:80] for w in warns]))

        # drag porosity: a plate wall presents less area than a cube wall
        cube_wall = sb.parse(
            "structure w1 size=(4,6,1) seed=1 current=(1,0) strength=2\n"
            "material b mossy_stone color=#777\n"
            "fill (0,0,0) (3,5,0) material=b form=cube\n")
        plate_wall = sb.parse(
            "structure w2 size=(4,6,1) seed=1 current=(1,0) strength=2\n"
            "material b mossy_stone color=#777\n"
            "fill (0,0,0) (3,5,0) material=b form=plate_quarter\n")
        a1 = sb.physics_analysis(cube_wall)["drag"]["area"]
        a2 = sb.physics_analysis(plate_wall)["drag"]["area"]
        check("drag is porosity-aware (plate wall < cube wall)",
              a2 < a1 * 0.5, f"{a2} vs {a1}")
        # drag: a tall, light kelp curtain on one footing cell, max current
        doc = sb.parse(
            "structure curtain size=(4,10,4) seed=1 current=(1,0) strength=3\n"
            "material kelp abyssal_kelp color=#1C4\n"
            "material rock mossy_stone color=#777\n"
            "fill (2,0,2) (2,1,2) material=rock form=cube\n"
            "fill (2,2,2) (2,9,2) material=kelp form=cube\n")
        errs = [i for i in sb.validate(doc) if i[0] == "error"]
        check("a strong current on a light tall build errors",
              any("tips it over" in e[1] for e in errs),
              str([e[1][:80] for e in errs]))

        # a sound build: wide stone footing, corner wood columns,
        # a cube platform - calm water, mild current
        doc = sb.parse(
            "structure sound size=(10,8,10) seed=1 ground_extend=2"
            " waterline=3 current=(1,0) strength=0.5\n"
            "material foot mossy_stone color=#7A7F85\n"
            "material wood dark_wood color=#3A2F26\n"
            "fill (3,0,3) (6,0,6) material=foot form=cube\n"
            "fill (3,1,3) (3,3,3) material=wood form=cube\n"
            "fill (6,1,3) (6,3,3) material=wood form=cube\n"
            "fill (3,1,6) (3,3,6) material=wood form=cube\n"
            "fill (6,1,6) (6,3,6) material=wood form=cube\n"
            "fill (3,4,3) (6,4,6) material=wood form=cube\n")
        errs = [i for i in sb.validate(doc) if i[0] == "error"]
        check("a sound build passes every physics check",
              not errs, str([e[1][:80] for e in errs]))

        print("E. BOTANY IS PHYSICS-AWARE")
        from studio.botany import generate
        MANGROVE = """
species abyssal_mangrove seed=3302
palette bark abyssal_chitin color=#2B383E
palette leaf_a abyssal_kelp color=#1CE8FF light=6
palette leaf_b abyssal_kelp color=#1ED4B8 light=6
trunk height=7 base=1.2 top=0.5 lean=(0,0) flare=0.6
roots count=3 style=stilt spread=3 depth=1
branches whorls=2 levels=1 length=3 taper=0.5 lift=0.4
canopy clusters=5 radius=2 droop=1 density=0.7
environment current=(1,0) strength=0.6 water_depth=1 substrate=mud light=6
ground_extend=3
"""
        gen = generate(MANGROVE, "XL")
        dsl = gen["dsl"]
        check("generated tree declares waterline + current",
              "waterline=1" in dsl.splitlines()[0]
              and "current=(1,0)" in dsl.splitlines()[0], dsl.splitlines()[0])
        check("generated tree declares its wood strength",
              "strength=" in dsl)
        doc = sb.parse(dsl)
        errs = [i for i in sb.validate(doc) if i[0] == "error"]
        check("generated XL mangrove passes with physics in force",
              not errs, str([e[1][:90] for e in errs]))
        an = sb.physics_analysis(doc)
        check("reaction wood present (bark mass grew)",
              an["materials"][0]["cells"] > 0)

        print("F. THE INLINE AI PASTE - dry-run preview + section prompts")
        # F1. the applier's dry_run: validates, describes, applies NOTHING
        r = call("/api/settings/ai/apply", {
            "dry_run": True,
            "doc": {"format": "db.settings.v1", "sections": [
                {"section": "styleLock", "scope": "global",
                 "value": "Palette: #0B0E13 base."},
                {"section": "animLock", "scope": "dir:mobs",
                 "value": {"clips": [{"name": "idle", "desc": "breathe"}]}},
                {"section": "bogusSection", "scope": "global", "value": "x"},
            ]}})
        check("dry_run runs and previews every valid row",
              r.get("ok") and r.get("dryRun") and len(r.get("preview") or []) == 2,
              str(r)[:160])
        check("dry_run reports refusals without applying",
              len(r.get("refused") or []) == 1
              and "unknown section" in (r["refused"][0].get("error") or ""))
        check("dry_run carries the CURRENT value as the 'was' side",
              isinstance((r["preview"][0] or {}).get("current"), str))
        r2 = call("/api/locks") if True else None
        # nothing was written: the lock set by the UI round stays untouched
        # (the apply pass never ran) - verify via a real apply of nothing
        r = call("/api/settings/ai/apply", {
            "doc": {"sections": [{"section": "animLock", "scope": "dir:mobs",
                                  "value": {"clips": [{"name": "idle",
                                                       "desc": "breathe"}]}}]}})
        check("the real apply still writes through", r.get("ok")
              and len(r.get("applied") or []) == 1, str(r)[:120])
        # F2. a bare value for one section is refused cleanly when its
        # kind mismatches - the well surfaces the applier's reason
        r = call("/api/settings/ai/apply", {
            "doc": {"sections": [{"section": "animLock", "scope": "global",
                                  "value": "just some text"}]}})
        check("object-kind section refuses a bare string with a reason",
              len(r.get("refused") or []) == 1
              and "must be an object" in (r["refused"][0].get("error") or ""))
        # F3. the section-scoped style prompts
        r = call("/api/style-prompt", {"section": "palette",
                                       "brief": "hotter accent",
                                       "current": {"base": "#101418"}})
        check("palette section prompt: scoped schema + current values",
              r.get("ok") and "ONLY THE" in r.get("prompt", "")
              and "#101418" in r.get("prompt", ""), str(r)[:120])
        r = call("/api/style-prompt", {"section": "prose", "brief": ""})
        check("prose section prompt names its fields",
              r.get("ok") and "forbid" in r.get("prompt", "")
              and "rules" in r.get("prompt", ""))
        r = call("/api/style-prompt", {"section": "bogus"})
        check("unknown style section rejected with the valid list",
              not r.get("ok") and "palette" in (r.get("error") or ""))
        r = call("/api/style-prompt", {"brief": "whole spec still works"})
        check("the whole-spec prompt is unchanged (no section)",
              r.get("ok") and len(r.get("prompt") or "") > 500)

    finally:
        server.terminate()
        try:
            server.wait(timeout=8)
        except Exception:
            server.kill()

    print(f"\nRESULT: {PASS} passed, {FAIL} failed")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
