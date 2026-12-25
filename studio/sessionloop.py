"""The session relay protocol (2026.12.15-1).

This module owns the TEXT of the multi-round loop - the rules both sides
of the relay (the external AI and this studio) agree on, so neither has
to re-explain the workflow every round:

  * how a plan declares that the TASK (not the plan) is finished -
    the machine-readable `session` field;
  * what the studio copies back after a round - the session-aware
    context package: identity, earlier-round summaries, the COMPLETE
    latest report, and the continuation contract;
  * THE PHASED DELIVERY CONTRACT - big jobs are delivered as many small
    rounds, never one 15,000-line plan. The operator asked for this in
    so many words: "it needs to have it in phases - multiple back and
    forth, not everything at once".
"""

import json
import re

from studio.extract import extract_json_block

# Continuation copy is a prompt, and prompts live on the server - the UI
# holds none of the wording (the established pattern since the Plan
# Studio). These numbers are policy, not law: the AI is TOLD the budget,
# the studio never refuses an oversized plan.

PHASE_STEP_BUDGET = 30        # machine steps per plan before "phase it"
PHASE_STEP_WARN = 45          # the amber line the UI draws


def read_session_directive(plan_text: str) -> dict:
    """The plan's own declaration about the SESSION (not the plan).

    strata.plan.v2 gains one optional object:

        "session": {"status": "continue" | "complete", "summary": "..."}

    Absent means continue - existing plans keep working unchanged, and a
    plan that merely finishes its steps is NEVER read as "the task is
    done" (the bug this field exists to prevent). `complete` is the
    explicit, machine-readable "the whole task is finished" marker; the
    operator still gets a confirmation and can reopen.
    """
    out = {"status": "continue", "summary": ""}
    try:
        got = extract_json_block(plan_text, "strata.plan")
    except Exception:
        got = {}
    if not isinstance(got, dict):
        return out
    # Also accept the plan pasted bare (no format line) - the runner
    # validates the real shape separately; this read must never throw.
    if not got:
        try:
            got = json.loads(_first_object(plan_text))
        except Exception:
            got = {}
    sess = got.get("session")
    if isinstance(sess, dict):
        status = str(sess.get("status") or "").strip().lower()
        if status in ("continue", "complete"):
            out["status"] = status
        out["summary"] = str(sess.get("summary") or "").strip()[:500]
    return out


def _first_object(text: str) -> str:
    m = re.search(r"\{[\s\S]*\}", text or "")
    return m.group(0) if m else "{}"


# (2026.12.23-9) THE REPORT DIGEST. The operator's word: "not all responses
# from the system copied should be like 1000 lines." The session handoff
# used to embed the COMPLETE latest report verbatim - read-heavy rounds
# made the handoff enormous, and the AI re-read its own output every
# round. The digest keeps every step's identity, state and detail (the
# first lines), and compresses only the read DATA to counts; the complete
# payload stays one op away: {"op":"report","round":N}.

def _brief_value(v, cap=48):
    if isinstance(v, list):
        return f"{len(v)} row(s)"
    if isinstance(v, dict):
        return f"object with {len(v)} key(s)"
    s = str(v)
    return (s[:cap] + "…") if len(s) > cap else s


def _data_digest(d):
    """One read's data, as a count - never its whole payload."""
    if isinstance(d, list):
        return {"rows": len(d),
                "omitted": "the full rows ride the report op"}
    if isinstance(d, dict):
        keep = {}
        for k, v in list(d.items())[:10]:
            if isinstance(v, list):
                keep[k] = f"{len(v)} row(s)"
            elif isinstance(v, dict):
                keep[k] = f"{len(v)} key(s)"
            else:
                keep[k] = _brief_value(v)
        return keep
    return _brief_value(d)


def _step_digest(st):
    row = {}
    for k in ("n", "op", "title", "ok", "state", "status", "assets",
              "target", "elapsed"):
        v = st.get(k)
        if v not in (None, "", []):
            row[k] = v
    det = str(st.get("detail") or "").strip()
    if det:
        lines = [l for l in det.splitlines() if l.strip()][:2]
        row["detail"] = ("\n".join(lines)[:300]
                         + ("…" if len(det) > 300 else ""))
    d = st.get("data")
    if d is not None:
        row["dataDigest"] = _data_digest(d)
        row["dataOmitted"] = True
    return row


def digest_report(report: dict) -> dict:
    """The compact twin of a strata.report.v2 payload: every step kept,
    its read data compressed to counts, both pages[] and flat steps[]
    shapes honoured. Scalars ride as-is."""
    if not isinstance(report, dict):
        return report
    out = {}
    for k, v in report.items():
        if k in ("steps", "pages", "data"):
            continue
        if isinstance(v, (str, int, float, bool)) or v is None:
            out[k] = v
    steps = report.get("steps")
    if isinstance(steps, list):
        out["steps"] = [_step_digest(s) for s in steps if isinstance(s, dict)]
    pages = report.get("pages")
    if isinstance(pages, list):
        pg = []
        for p in pages:
            if not isinstance(p, dict):
                continue
            np = {k: v for k, v in p.items()
                  if k not in ("steps", "data")
                  and isinstance(v, (str, int, float, bool))}
            ps = p.get("steps")
            if isinstance(ps, list):
                np["steps"] = [_step_digest(s) for s in ps
                               if isinstance(s, dict)]
            pg.append(np)
        out["pages"] = pg
    out["digest"] = True
    out["digestNote"] = ("read-op data is compressed to counts - the "
                         "COMPLETE payload re-fetches with "
                         '{"op":"report","round":N} or the same read op')
    return out


def session_context_prompt(storage, session_id: str, build: str = "",
                           full: bool = False) -> dict:
    """The copy-back package for the AI, as text.

    Structure (in order):
      1. WHO / WHERE - session title, stable taskGroupId, round number,
         studio build. The taskGroupId is the thread's identity: the next
         plan MUST carry it (or omit it and inherit).
      2. WHAT HAPPENED - one line per earlier round, then the latest
         strata.report.v2: a DIGEST by default (every step, its state and
         detail, read data as counts - the operator's efficiency rule),
         or the complete verbatim payload when full=True;
      3. THE CONTINUATION CONTRACT - answer with one valid strata.plan.v2
         JSON; never re-do work the reports already show done; ask with
         read ops instead of asking the operator.
      4. THE PHASED DELIVERY CONTRACT - deliver big jobs as bounded
         rounds; what a good round size is; the session stays open until
         the task is done.
      5. THE COMPLETION MARKER - session.status=complete only when the
         whole task is finished; a finished plan is not a finished task.
    """
    got = storage.session_context(session_id)
    if not got.get("ok"):
        return got
    s = got["session"]
    r = got["rounds"]
    latest = r["latest"]
    n = latest["number"]
    L = []
    L.append("=" * 66)
    L.append(f"STRATA SESSION — '{s['taskTitle']}'")
    L.append(f"taskGroupId: {s['taskGroupId']}   (the thread's identity -"
             " keep it on every follow-up plan)")
    L.append(f"round {n} of this session complete · studio build {build}")
    if s.get("summary"):
        L.append(f"where this stands: {s['summary']}")
    L.append("=" * 66)
    L.append("")
    L.append("You are mid-task in a MULTI-ROUND automation session. The")
    L.append("report below is the result of the last round YOU wrote. Read")
    L.append("it, then answer with the next round. The operator pastes your")
    L.append("plan into the same session and returns the next report.")
    L.append("")
    # ---- what happened so far --------------------------------------
    if r["earlier"]:
        L.append("EARLIER ROUNDS (one line each; full reports stay in the")
        L.append("studio's session timeline if you need them re-sent)")
        for e in r["earlier"]:
            c = e.get("counts") or {}
            tag = (f"round {e['number']}: {e.get('summary') or '(no summary)'}"
                   f" — {c.get('done', 0)} step(s) ran"
                   + (f", {c.get('failed', 0)} failed" if c.get("failed") else ""))
            L.append(f"  · {tag}")
        L.append("")
    L.append(f"THE ROUND {n} REPORT "
             + ("(complete, verbatim)" if full
                else "(digest - every step, its state and detail; read data"
                     " compressed to counts)"))
    if latest.get("report") and isinstance(latest.get("report"), dict) \
            and latest["report"]:
        if latest["report"].get("partial"):
            L.append("(this round's stored report was lost - what follows is")
            L.append(" reconstructed from the automation ledger: the steps,")
            L.append(" their states and their details are real; re-fetch any")
            L.append(" read data with a query/inspect step)")
        L.append("```json")
        L.append(json.dumps(latest["report"] if full
                            else digest_report(latest["report"]), indent=1))
        L.append("```")
        if not full:
            L.append("(need a read's full rows? They are one op away:")
            L.append(f' {{"op":"report","round":{n}}} re-fetches the complete')
            L.append(" report, or re-run the same read op paged - do not ask")
            L.append(" the operator to paste what a read op returns)")
    else:
        # (2026.12.21-5) BUG 3: this branch is only reachable when the
        # round truly recorded NOTHING (no report, no ledger rows, no
        # counts). A round that ran steps answers above, recovered from
        # the sidecar or reconstructed from the ledger - the relay never
        # hears silence about work that landed. The recovery door is
        # named either way: {"op":"report","round":N} re-fetches it.
        c = latest.get("counts") or {}
        if c.get("done") or c.get("failed"):
            L.append(f'(round {n} recorded {c.get("done", 0)} step(s) but its')
            L.append(' report payload is missing - fetch it with a')
            L.append(f' {{"op":"report","round":{n}}} step; do not re-run')
            L.append(" the round's work on a guess)")
        else:
            L.append(f"(no report recorded for round {n} - it recorded no")
            L.append(f" steps; re-check with {{\"op\":\"report\",\"round\":{n}}})")
    if latest.get("answers"):
        L.append("")
        L.append("OPERATOR ANSWERS during the round (ask_human / relay):")
        for a in latest["answers"]:
            L.append(f"  · Q: {a.get('question')} -> A: {a.get('answer')}")
    # ---- the contracts ---------------------------------------------
    L.append("")
    L.append("THE CONTINUATION CONTRACT")
    L.append("  1. Answer with ONE valid strata.plan.v2 JSON object in a")
    L.append("     json fence - no prose outside the fence.")
    L.append("  2. Keep taskGroupId = " + s["taskGroupId"] +
             " and the same taskTitle.")
    L.append("  3. Decide from the REPORT DATA. Do not ask the operator for")
    L.append("     facts a read op already returned; use a query/inspect op")
    L.append("     instead of a question.")
    L.append("  4. Never redo work a report shows already done.")
    L.append("")
    L.append("THE PHASED DELIVERY CONTRACT (the operator's rule: phases,")
    L.append("not everything at once)")
    L.append(f"  · One plan = ONE coherent phase of the task, about"
             f" {PHASE_STEP_BUDGET} machine steps or fewer.")
    L.append("  · A giant plan (hundreds of steps, a 15,000-line asset dump)")
    L.append("    is a bug: split the work into rounds and let the reports")
    L.append("    carry the state between them.")
    L.append("  · A read-only round (query / inspect / validate) is a normal,")
    L.append("    useful round - use one when the next phase needs facts.")
    L.append("")
    L.append("THE COMPLETION MARKER")
    L.append('  · Add  "session": {"status": "complete", "summary": "..."}')
    L.append("     ONLY when the WHOLE task is finished - not when one plan")
    L.append("     runs out of steps. Without it, the session stays open and")
    L.append("     the operator will paste your next round.")
    L.append("")
    L.append("format reminder: "
             + json.dumps({
                 "format": "strata.plan.v2",
                 "taskGroupId": s["taskGroupId"],
                 "taskTitle": s["taskTitle"],
                 "session": {"status": "continue"},
                 "steps": ["..."],
             }))
    return {"ok": True, "prompt": "\n".join(L), "round": n,
            "taskGroupId": s["taskGroupId"]}
