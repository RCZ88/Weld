"""Continuous automation SESSIONS (2026.12.15-1).

A session is a complete multi-round task - "reorganise the library",
"build the mangrove family" - and a ROUND is one AI-authored
strata.plan.v2 plan plus the strata.report.v2 report the studio made
from it. The runner used to treat the end of a plan as the end of the
interaction: a final screen, a copy button, nothing to paste the NEXT
plan into. The operator's relay loop (prompt -> plan -> run -> report
-> next plan) had no container, so every round landed as a disconnected
one-shot.

The tables here are that container. The stable identity is the plan's
own taskGroupId, so the existing automation history's grouping keeps
working: the history shows rounds, the session shows the thread.

Nothing in this file reads or writes the user's assets. A session only
ever records what a plan did and what the report said.
"""

import datetime
import json
import re
import sqlite3

from studio.util import safe_budget_json as _safe_json
from studio.util import safe_budget_list as _safe_list


# The states a session moves through. They are stored verbatim; the UI
# and the context builder map them to labels. 'round complete' is NOT a
# session state on purpose: finishing a round lands in waiting_for_ai.
SESSION_STATUSES = (
    "open",                # exists, can accept another round
    "running",             # a round is executing right now
    "waiting_for_human",   # a plan stopped at an ask_human step
    "waiting_for_relay",   # a plan stopped at a relay step
    "waiting_for_ai",      # round done; operator holds the report
    "completed",           # AI marked it complete / operator did
    "archived",            # hidden from the active list, kept in history
)

ROUND_STATUSES = (
    "running",             # executing now (the runner is walking it)
    "complete",            # every page ran or was answered
    "partial",             # superseded by a next plan mid-walk
    "failed",              # the round ended in a failure the operator accepted
)


def _now() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")


def _j(value, fallback):
    """Parse stored JSON without ever raising on a corrupt row."""
    try:
        return json.loads(value) if value else fallback
    except Exception:
        return fallback


def _jlist(value):
    """(2026.12.23-6) Parse stored JSON that must be a LIST - and coerce
    anything else to []. The old over-budget writer stored answers as
    '{}'; _j(read that back as a truthy non-array and the runner's
    ledger crashed on it (.find is not a function). A list column now
    can never hand the reader a non-list."""
    try:
        got = json.loads(value) if value else []
    except Exception:
        return []
    return got if isinstance(got, list) else []


# (2026.12.21-5) BUG 3 - THE REPORT THAT NEVER COMES BACK EMPTY.
#
# Evidence, 21 rounds of logs: rounds 0/2/9/11/15 answered the relay with
# "(no report recorded for this round)" while the same round's summary
# said "17 step(s) ran". The cause was `json.dumps(report)[:200000]`:
# a round carrying big read-op data (a 783-error query, an inspect with
# source) blew the budget, the slice cut the JSON mid-escape, the parse
# on read failed, and `_j` swallowed it into {}. The steps executed, the
# ledger recorded them, and the report was lost anyway - the most
# expensive defect in the tool, because the AI re-authors work that
# already landed.
#
# Three laws now hold:
#   1. what goes INTO the database is always valid JSON. `_safe_json`
#      trims the payload (per-step read data first, then detail strings)
#      until it fits, but never mid-escape;
#   2. NOTHING is lost: the FULL report also lands as a sidecar file,
#      workspace/session_reports/<session>/round_<n>.json, before the
#      row is written;
#   3. a report that is missing anyway is RECONSTRUCTED from the
#      per-page automation ledger (the rows plan_runbook writes as the
#      round runs, which survive even a kill mid-page) and marked
#      partial:true - so a re-fetch by round number answers with the
#      steps and their state, never with silence.

_REPORT_DB_BUDGET = 200000       # bytes of report_json (trimmed, valid)
_ANSWERS_DB_BUDGET = 40000       # bytes of answers_json (trimmed, valid)


def _safe_id(sid: str) -> str:
    """One session id, cleaned enough to be a folder name (never a path."""
    return re.sub(r"[^A-Za-z0-9._-]+", "_", str(sid or "s"))[:80] or "s"


class SessionsMixin:
    """Mixed into StudioStorage (see studio/storage/__init__.py)."""

    # ------------------------------------------------------------------
    # Schema: created with IF NOT EXISTS; older tables are only ever
    # extended with ALTER, exactly like automation_log before them.
    # ------------------------------------------------------------------
    def _ensure_sessions_tables(self):
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY,            -- the stable taskGroupId
                    title TEXT NOT NULL DEFAULT 'automation task',
                    status TEXT NOT NULL DEFAULT 'open',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    current_round INTEGER NOT NULL DEFAULT 0,
                    summary TEXT NOT NULL DEFAULT ''
                );
                CREATE TABLE IF NOT EXISTS session_rounds (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    number INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'running',
                    started_at TEXT NOT NULL,
                    completed_at TEXT NOT NULL DEFAULT '',
                    plan_text TEXT NOT NULL DEFAULT '',
                    plan_summary TEXT NOT NULL DEFAULT '',
                    report_json TEXT NOT NULL DEFAULT '{}',
                    counts_json TEXT NOT NULL DEFAULT '{}',
                    answers_json TEXT NOT NULL DEFAULT '[]',
                    session_directive TEXT NOT NULL DEFAULT 'continue'
                );
                CREATE TABLE IF NOT EXISTS session_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    at TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    detail TEXT NOT NULL DEFAULT ''
                );
                """)
            cols = {r[1] for r in conn.execute(
                "PRAGMA table_info(session_rounds)").fetchall()}
            if "plan_summary" not in cols:
                conn.execute("ALTER TABLE session_rounds"
                             " ADD COLUMN plan_summary TEXT NOT NULL DEFAULT ''")
            if "session_directive" not in cols:
                conn.execute("ALTER TABLE session_rounds"
                             " ADD COLUMN session_directive TEXT"
                             " NOT NULL DEFAULT 'continue'")
            # (2026.12.21-5) BUG 3/2: the round's wall time (ms) so the
            # ledger header can say how long the round took.
            if "wall_ms" not in cols:
                conn.execute("ALTER TABLE session_rounds"
                             " ADD COLUMN wall_ms INTEGER NOT NULL DEFAULT 0")

    def _session_event(self, conn, session_id, kind, detail=""):
        conn.execute(
            "INSERT INTO session_events (session_id, at, kind, detail)"
            " VALUES (?,?,?,?)",
            (str(session_id), _now(), str(kind)[:40], str(detail or "")[:500]))

    # ------------------------------------------------------------------
    # Reading
    # ------------------------------------------------------------------
    def sessions_list(self, include_archived=False) -> dict:
        """Every session, newest activity first, with its round count and
        last round outcome - enough for a navigator row without a second
        query per session."""
        self._ensure_sessions_tables()
        with self._connect() as conn:
            where = "" if include_archived else "WHERE s.status != 'archived'"
            rows = conn.execute(
                f"SELECT s.*, "
                f" (SELECT COUNT(*) FROM session_rounds r"
                f"   WHERE r.session_id = s.id) AS rounds,"
                f" (SELECT r.number FROM session_rounds r"
                f"   WHERE r.session_id = s.id ORDER BY r.number DESC LIMIT 1)"
                f"   AS last_round,"
                f" (SELECT r.status FROM session_rounds r"
                f"   WHERE r.session_id = s.id ORDER BY r.number DESC LIMIT 1)"
                f"   AS last_round_status,"
                f" (SELECT r.plan_summary FROM session_rounds r"
                f"   WHERE r.session_id = s.id ORDER BY r.number DESC LIMIT 1)"
                f"   AS last_summary"
                f" FROM sessions s {where}"
                f" ORDER BY s.updated_at DESC, s.rowid DESC").fetchall()
            out = []
            for r in rows:
                out.append({
                    "id": r["id"], "title": r["title"], "status": r["status"],
                    "createdAt": r["created_at"], "updatedAt": r["updated_at"],
                    "currentRound": r["current_round"],
                    "rounds": r["rounds"], "summary": r["summary"],
                    "lastRound": r["last_round"] or 0,
                    "lastRoundStatus": r["last_round_status"] or "",
                    "lastSummary": r["last_summary"] or "",
                })
            return {"ok": True, "sessions": out}

    def session_get(self, session_id: str) -> dict:
        """One session with every round's plan and report and the event
        log - the full timeline, nothing summarised away.

        (2026.12.21-5) BUG 3: a round whose stored report is empty,
        corrupt or trimmed away is RECOVERED before it is returned -
        from the sidecar file when it exists, else reconstructed from
        the automation ledger - and marked partial. The timeline never
        shows a round that 'ran 17 steps' with no report again.
        """
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()
        with self._connect() as conn:
            s = conn.execute(
                "SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
            if not s:
                return {"ok": False, "error": f"no session '{sid}'"}
            rounds = conn.execute(
                "SELECT * FROM session_rounds WHERE session_id = ?"
                " ORDER BY number ASC", (sid,)).fetchall()
            events = conn.execute(
                "SELECT at, kind, detail FROM session_events"
                " WHERE session_id = ? ORDER BY id ASC", (sid,)).fetchall()
            out_rounds = []
            for r in rounds:
                rep, partial, source = self._round_report_recovered(
                    conn, sid, dict(r))
                out_rounds.append({
                    "number": r["number"], "status": r["status"],
                    "startedAt": r["started_at"], "completedAt": r["completed_at"],
                    "wallMs": int(r["wall_ms"] or 0) if "wall_ms" in r.keys() else 0,
                    "planText": r["plan_text"],
                    "planSummary": r["plan_summary"],
                    "report": rep,
                    "partial": partial,
                    "reportSource": source,
                    "counts": _j(r["counts_json"], {}),
                    "answers": _jlist(r["answers_json"]),
                    "directive": r["session_directive"],
                })
            return {"ok": True, "session": {
                "id": s["id"], "title": s["title"], "status": s["status"],
                "createdAt": s["created_at"], "updatedAt": s["updated_at"],
                "currentRound": s["current_round"], "summary": s["summary"],
                "rounds": out_rounds,
                "events": [{"at": e["at"], "kind": e["kind"],
                            "detail": e["detail"]} for e in events],
            }}

    # ------------------------------------------------------------------
    # (2026.12.21-5) BUG 3 - THE ROUND REPORT, RECOVERED
    # ------------------------------------------------------------------
    def _round_report_recovered(self, conn, sid: str, r: dict):
        """(report, partial, source) for one round row - never ({}, ...) on
        a round whose counts show steps ran.

        Order of authority:
          1. the stored report_json when it parses to a non-empty object;
          2. the sidecar file (full fidelity, reportSource 'file');
          3. RECONSTRUCTION from the automation ledger rows the runner
             wrote per page while the round ran (they survive a kill
             mid-page), reportSource 'ledger', partial:true;
          4. an honest empty only when the round truly recorded nothing.
        """
        rep = _j(r.get("report_json"), {})
        if isinstance(rep, dict) and rep:
            return rep, bool(rep.get("partial")), "db"
        # 2. the sidecar
        try:
            f = (self.root / "session_reports" / _safe_id(sid)
                 / f"round_{int(r['number'])}.json")
            if f.exists():
                got = json.loads(f.read_text(encoding="utf-8"))
                if isinstance(got, dict) and got:
                    return got, False, "file"
        except Exception:
            pass
        # 3. reconstruction from the per-page ledger. NOT gated on the
        # counts: the acceptance case is a process KILLED mid-page, where
        # round_finish never ran and the counts column is empty too. The
        # ledger rows the runner wrote per page are themselves the
        # evidence that steps ran - if there are none, the round truly
        # recorded nothing and the honest empty stands.
        got = self._reconstruct_round_report(conn, sid, r)
        if got:
            return got, True, "ledger"
        return {}, False, "none"

    def _reconstruct_round_report(self, conn, sid: str, r: dict):
        """The ledger's truth about one round: every automation_log row of
        this task group whose timestamp falls inside the round's window,
        its steps concatenated in order. What comes back is a report that
        SAYS it is partial - the steps and their state are real, the
        read-op data is whatever the ledger kept."""
        started = str(r.get("started_at") or "")
        if not started:
            return None
        nxt = conn.execute(
            "SELECT started_at FROM session_rounds WHERE session_id=?"
            " AND number>? ORDER BY number ASC LIMIT 1",
            (sid, int(r["number"]))).fetchone()
        try:
            rows = conn.execute(
                "SELECT at, steps_json, counts_json FROM automation_log"
                " WHERE task_group_id=? AND at>=?"
                + (" AND at<?" if nxt and nxt["started_at"] else "")
                + " ORDER BY id ASC",
                ((sid, started, nxt["started_at"])
                 if nxt and nxt["started_at"] else (sid, started))).fetchall()
        except Exception:
            return None
        steps = []
        for row in rows:
            page = _j(row["steps_json"], [])
            if isinstance(page, list):
                steps.extend(s for s in page if isinstance(s, dict))
        if not steps:
            return None
        return {
            "format": "strata.report.v2",
            "partial": True,
            "round": int(r["number"]),
            "note": "the round's stored report was lost; these steps are "
                    "reconstructed from the automation ledger the runner "
                    "wrote as the round ran - states and details are real, "
                    "re-fetch any read data you need with a read op",
            "steps": steps,
        }

    def session_round_report(self, session_id: str, number=None) -> dict:
        """(2026.12.21-5) One round's report, re-fetchable by round number
        without re-running anything - the door the `{"op":"report"}` plan
        step and the runner's RECOVERED chip read. `number` empty = the
        latest round of the session."""
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()
        with self._connect() as conn:
            s = conn.execute("SELECT id FROM sessions WHERE id=?",
                             (sid,)).fetchone()
            if not s:
                return {"ok": False, "error": f"no session '{sid}'"}
            if number is None or str(number).strip() == "":
                row = conn.execute(
                    "SELECT * FROM session_rounds WHERE session_id=?"
                    " ORDER BY number DESC LIMIT 1", (sid,)).fetchone()
            else:
                row = conn.execute(
                    "SELECT * FROM session_rounds WHERE session_id=?"
                    " AND number=?", (sid, int(number))).fetchone()
            if not row:
                return {"ok": False,
                        "error": f"session '{sid}' has no round {number}"}
            r = dict(row)
            rep, partial, source = self._round_report_recovered(conn, sid, r)
            return {"ok": True, "round": {
                "number": r["number"], "status": r["status"],
                "startedAt": r["started_at"], "completedAt": r["completed_at"],
                "wallMs": int(r.get("wall_ms") or 0) if "wall_ms" in r.keys() else 0,
                "planSummary": r.get("plan_summary") or "",
                "counts": _j(r.get("counts_json"), {}),
                "answers": _jlist(r.get("answers_json")),
                "report": rep, "partial": partial, "reportSource": source,
            }}

    # ------------------------------------------------------------------
    # Writing
    # ------------------------------------------------------------------
    def session_create(self, session_id: str, title: str = "",
                       summary: str = "") -> dict:
        """A new session, or a no-op reopen if the id already exists (the
        runner may create before asking; a second create must not reset
        rounds)."""
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()[:64]
        if not sid:
            return {"ok": False, "error": "a session needs a taskGroupId"}
        now = _now()
        with self._connect() as conn:
            have = conn.execute("SELECT id FROM sessions WHERE id = ?",
                                (sid,)).fetchone()
            if have:
                return {"ok": True, "id": sid, "existed": True}
            conn.execute(
                "INSERT INTO sessions (id, title, status, created_at,"
                " updated_at, current_round, summary) VALUES (?,?,?,?,?,0,?)",
                (sid, str(title or "automation task")[:200], "open",
                 now, now, str(summary or "")[:500]))
            self._session_event(conn, sid, "session_created",
                                str(title or "")[:200])
        return {"ok": True, "id": sid, "existed": False}

    def session_round_start(self, session_id: str, plan_text: str,
                            plan_summary: str = "") -> dict:
        """Record that round N+1 began. The round number is assigned here
        and returned, so the runner can show 'Round 2' while it walks.

        (2026.12.23-6) REUSE, NOT GHOSTS. Two plans starting back-to-back
        used to open TWO 'running' rows and nothing ever closed the first
        - a killed page left a ghost round forever 'running', and the
        timeline showed rounds that never happened. Now: when the
        session's LATEST round is still 'running', that round is REUSED
        (same number back, `reused: true`, no insert) and every OTHER
        still-'running' row of the session is closed as 'partial' - the
        honest tombstone for a walk the runner abandoned mid-page."""
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()
        with self._connect() as conn:
            s = conn.execute("SELECT id FROM sessions WHERE id = ?",
                             (sid,)).fetchone()
            if not s:
                return {"ok": False, "error": f"no session '{sid}'"}
            latest = conn.execute(
                "SELECT number, status FROM session_rounds"
                " WHERE session_id = ? ORDER BY number DESC LIMIT 1",
                (sid,)).fetchone()
            if latest and (latest["status"] or "") == "running":
                # reuse the round the runner is already in
                n = int(latest["number"])
                ghosts = conn.execute(
                    "UPDATE session_rounds SET status = 'partial',"
                    " completed_at = ? WHERE session_id = ?"
                    " AND status = 'running' AND number != ?",
                    (_now(), sid, n))
                if ghosts.rowcount:
                    self._session_event(conn, sid, "round_ghost_closed",
                                        f"{ghosts.rowcount} older round(s)"
                                        " still marked running -> partial")
                conn.execute(
                    "UPDATE sessions SET status = 'running', current_round = ?,"
                    " updated_at = ? WHERE id = ?", (n, _now(), sid))
                self._session_event(conn, sid, "round_reused",
                                    f"round {n}: still running - reused")
                return {"ok": True, "round": n, "number": n,
                        "reused": True}
            row = conn.execute(
                "SELECT COALESCE(MAX(number), 0) + 1 AS n FROM session_rounds"
                " WHERE session_id = ?", (sid,)).fetchone()
            n = row["n"]
            conn.execute(
                "INSERT INTO session_rounds (session_id, number, status,"
                " started_at, plan_text, plan_summary)"
                " VALUES (?,?,?,?,?,?)",
                (sid, n, "running", _now(),
                 str(plan_text or "")[:200000],
                 str(plan_summary or "")[:500]))
            conn.execute(
                "UPDATE sessions SET status = 'running', current_round = ?,"
                " updated_at = ? WHERE id = ?", (n, _now(), sid))
            self._session_event(conn, sid, "round_started",
                                f"round {n}: {str(plan_summary or '')[:200]}")
            return {"ok": True, "round": n, "number": n, "reused": False}

    def session_round_finish(self, session_id: str, number: int,
                             report: dict = None, counts: dict = None,
                             answers=None, plan_summary: str = "",
                             status: str = "complete",
                             directive: str = "continue") -> dict:
        """Write the round's report. The plan and report of a round are
        immutable once written: a rerun is a NEW round, never an edit of
        the old one, so nothing in the history is ever lost.

        (2026.12.21-5) BUG 3: the payload is persisted so it can always
        come back. The FULL report is written to the sidecar file first
        (nothing trimmed), then a guaranteed-parseable trimmed copy goes
        into the row. A write that cannot be persisted raises - the
        caller fails the round loudly instead of recording an empty
        report the relay would later read as 'nothing happened'.
        """
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()
        n = int(number or 0)
        if status not in ROUND_STATUSES:
            status = "complete"
        report = report if isinstance(report, dict) else {}
        counts = counts if isinstance(counts, dict) else {}
        rep_json = _safe_json(report, _REPORT_DB_BUDGET)
        # (2026.12.23-6) answers are a LIST contract: the reader (.find on
        # the array, 48b-plan-ledger) crashed on the old writer's '{}'
        # fallback for an over-budget list. safe_budget_list always
        # serializes a JSON array.
        ans_json = _safe_list(answers if isinstance(answers, list) else [],
                              _ANSWERS_DB_BUDGET)
        # THE SIDECAR: the full report, untrimmed, as plain JSON a grep or
        # a backup script can read. Written BEFORE the row so a crash between
        # the two leaves the data recoverable, never half-recorded.
        sidecar = ""
        try:
            sdir = self.root / "session_reports" / _safe_id(sid)
            sdir.mkdir(parents=True, exist_ok=True)
            sidecar = str(sdir / f"round_{n}.json")
            with open(sidecar, "w", encoding="utf-8") as fh:
                json.dump(report, fh, ensure_ascii=False, indent=1)
        except Exception:
            # the DB copy is still written below; the file is redundancy,
            # so its failure is noted on the round's own event trail via
            # the normal path below (never a second connection here)
            sidecar = ""
        with self._connect() as conn:
            # the wall time: how long the round was open, from its own
            # started_at stamp to now
            wall_ms = 0
            try:
                row = conn.execute(
                    "SELECT started_at FROM session_rounds"
                    " WHERE session_id=? AND number=?", (sid, n)).fetchone()
                if row and row["started_at"]:
                    t0 = datetime.datetime.fromisoformat(row["started_at"])
                    wall_ms = max(0, int((datetime.datetime.now() - t0)
                                        .total_seconds() * 1000))
            except Exception:
                wall_ms = 0
            cur = conn.execute(
                "UPDATE session_rounds SET status = ?, completed_at = ?,"
                " report_json = ?, counts_json = ?, answers_json = ?,"
                " plan_summary = ?, session_directive = ?, wall_ms = ?"
                " WHERE session_id = ? AND number = ?",
                (status, _now(), rep_json,
                 json.dumps(counts)[:4000],
                 ans_json,
                 str(plan_summary or "")[:500],
                 str(directive or "continue")[:20], int(wall_ms), sid, n))
            if cur.rowcount == 0:
                # A round that was never started (e.g. an operator pasted a
                # finished plan from history): materialise it now so the
                # timeline and the store agree.
                conn.execute(
                    "INSERT INTO session_rounds (session_id, number, status,"
                    " started_at, completed_at, plan_text, plan_summary,"
                    " report_json, counts_json, answers_json,"
                    " session_directive, wall_ms)"
                    " VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                    (sid, n, status, _now(), _now(), "",
                     str(plan_summary or "")[:500],
                     rep_json,
                     json.dumps(counts)[:4000],
                     ans_json,
                     str(directive or "continue")[:20], int(wall_ms)))
            # The session's post-round state: waiting_for_ai unless the AI
            # signed completion, which the caller applies explicitly - a
            # plan merely finishing its steps is NOT evidence the task is
            # done (the rule this whole table exists to enforce).
            conn.execute(
                "UPDATE sessions SET current_round = ?, updated_at = ?,"
                " status = 'waiting_for_ai' WHERE id = ? AND status NOT IN"
                " ('completed', 'archived')", (n, _now(), sid))
            self._session_event(conn, sid, "round_report_saved",
                                f"round {n} {status}"
                                + (f", {len((answers or []))} answer(s)"
                                   if answers else "")
                                + (", sidecar kept" if sidecar
                                   else ", no sidecar"))
        if not rep_json or rep_json == "{}":
            # the round's report could not be serialized at all: say so NOW,
            # so the caller fails loudly instead of recording silence
            return {"ok": False,
                    "error": "the round's report could not be persisted - "
                             "nothing was written for the relay to read"}
        return {"ok": True, "wallMs": int(wall_ms),
                "sidecar": sidecar or None}

    def session_set_status(self, session_id: str, status: str,
                           detail: str = "") -> dict:
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()
        status = str(status or "").strip()
        if status not in SESSION_STATUSES:
            return {"ok": False,
                    "error": "status must be one of: "
                             + ", ".join(SESSION_STATUSES)}
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?",
                (status, _now(), sid))
            if cur.rowcount == 0:
                return {"ok": False, "error": f"no session '{sid}'"}
            self._session_event(conn, sid, f"session_{status}", detail)
        return {"ok": True}

    def session_rename(self, session_id: str, title: str) -> dict:
        """The display title changes; the id (taskGroupId) never does, so
        every follow-up plan still finds its thread."""
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?",
                (str(title or "").strip()[:200] or "automation task",
                 _now(), sid))
            if cur.rowcount == 0:
                return {"ok": False, "error": f"no session '{sid}'"}
            self._session_event(conn, sid, "session_renamed",
                                str(title or "")[:200])
        return {"ok": True}

    def session_summary(self, session_id: str, summary: str) -> dict:
        """Free-text 'where this thread stands' - what is done, what the
        AI should look at next. Rides the context package."""
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE sessions SET summary = ?, updated_at = ? WHERE id = ?",
                (str(summary or "")[:500], _now(), sid))
            if cur.rowcount == 0:
                return {"ok": False, "error": f"no session '{sid}'"}
        return {"ok": True}

    def session_archive(self, session_id: str, archived: bool = True) -> dict:
        return self.session_set_status(
            session_id, "archived" if archived else "open",
            "archived" if archived else "unarchived")

    def session_complete(self, session_id: str, by: str = "operator") -> dict:
        """Explicit completion - the ONLY path to 'completed' besides the
        AI's own session.status=complete directive. History is kept."""
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE sessions SET status = 'completed', updated_at = ?"
                " WHERE id = ?", (_now(), sid))
            if cur.rowcount == 0:
                return {"ok": False, "error": f"no session '{sid}'"}
            self._session_event(conn, sid, "session_completed",
                                f"by {by}")
        return {"ok": True}

    def session_reopen(self, session_id: str) -> dict:
        """A completed session can always come back. Reopening records a
        resumed event and returns to open; nothing is erased."""
        self._ensure_sessions_tables()
        sid = str(session_id or "").strip()
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE sessions SET status = 'open', updated_at = ?"
                " WHERE id = ?", (_now(), sid))
            if cur.rowcount == 0:
                return {"ok": False, "error": f"no session '{sid}'"}
            self._session_event(conn, sid, "session_reopened", "")
        return {"ok": True}

    def session_context(self, session_id: str) -> dict:
        """Everything the NEXT plan needs, assembled server-side:
        identity, round number, one-line summaries of earlier rounds, and
        the COMPLETE latest report - the data, not a paraphrase of it.
        Older reports stay in the UI; the copy says when it summarises."""
        got = self.session_get(session_id)
        if not got.get("ok"):
            return got
        s = got["session"]
        rounds = s["rounds"]
        done = [r for r in rounds if r["status"] != "running"]
        latest = done[-1] if done else None
        earlier = done[:-1]
        return {
            "ok": True,
            "session": {
                "taskGroupId": s["id"],
                "taskTitle": s["title"],
                "status": s["status"],
                "currentRound": s["currentRound"],
                "summary": s["summary"],
                "createdAt": s["createdAt"],
                "updatedAt": s["updatedAt"],
            },
            "rounds": {
                "earlier": [{
                    "number": r["number"], "status": r["status"],
                    "summary": r["planSummary"],
                    "directive": r["directive"],
                    "counts": r["counts"],
                } for r in earlier],
                "latest": {
                    "number": latest["number"] if latest else 0,
                    "report": (latest or {}).get("report") or {},
                    "counts": (latest or {}).get("counts") or {},
                    "answers": (latest or {}).get("answers") or [],
                    "summary": (latest or {}).get("planSummary") or "",
                },
            },
        }
