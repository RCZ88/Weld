"""Automation history + provenance.

Every plan the runner executes leaves a line here: what ran, how much of
it, when, and - when the AI signed its work - who wrote it. The operator
asked for two things this answers: "what has been done, and how much of
it?" after an automation session, and "which asset came from which AI /
which chat?" when a library has grown from several sources.

The table is created with IF NOT EXISTS on first use; no existing table
is ever altered, and nothing here reads or writes the user's assets.
"""

import datetime
import json
import sqlite3

from studio.util import safe_budget_json


def _now() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")


def _j(value, fallback):
    """Parse stored JSON without ever raising on a corrupt row."""
    try:
        return json.loads(value) if value else fallback
    except Exception:
        return fallback


class AutoLogMixin:
    """Mixed into StudioStorage (see studio/storage/__init__.py)."""

    def _ensure_autolog_table(self):
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS automation_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    at TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    summary TEXT NOT NULL DEFAULT '',
                    steps_json TEXT NOT NULL DEFAULT '[]',
                    counts_json TEXT NOT NULL DEFAULT '{}',
                    signature_json TEXT NOT NULL DEFAULT '{}',
                    ok INTEGER NOT NULL DEFAULT 1
                );
                """)
            # The plan's own text, so a closed (but unfinished) plan can be
            # REOPENED from the history. Added by ALTER on older databases:
            # no existing table is ever rebuilt.
            cols = {r[1] for r in conn.execute(
                "PRAGMA table_info(automation_log)").fetchall()}
            if "plan_text" not in cols:
                conn.execute("ALTER TABLE automation_log ADD COLUMN plan_text TEXT NOT NULL DEFAULT ''")
            # TASK GROUPS (2026.12.4-9): a relay loop is many rounds -
            # Plan 1 -> Report -> Plan 2 -> Export - and they used to land
            # as disconnected entries. A group id + title tie every round
            # of one goal together; the history draws them as one folder.
            if "task_group_id" not in cols:
                conn.execute("ALTER TABLE automation_log ADD COLUMN task_group_id TEXT NOT NULL DEFAULT ''")
            if "task_title" not in cols:
                conn.execute("ALTER TABLE automation_log ADD COLUMN task_title TEXT NOT NULL DEFAULT ''")

    # ------------------------------------------------------------------
    # Writing
    # ------------------------------------------------------------------
    def log_automation(self, kind: str, summary: str = "", steps=None,
                       counts=None, signature=None, ok: bool = True,
                       plan_text: str = "",
                       task_group_id: str = "", task_title: str = "") -> dict:
        """One executed automation: a plan page, a whole runbook, a batch
        mapping - anything the machine did on the operator's behalf.

        plan_text carries the plan itself when there is one, so the history
        can REOPEN an automation in the runner long after the runner closed.
        task_group_id / task_title tie the rounds of ONE relay loop together
        (Plan -> Report -> Plan 2 -> ...), so the history reads as threads,
        not confetti.

        (2026.12.21-5) BUG 3: steps used to be stored as
        `json.dumps(steps)[:120000]` - a big round (a query with 783
        error rows riding step data) sliced the JSON mid-escape, the
        parse on read failed, and a round that RAN answered "(no report
        recorded)". The payload is now trimmed to budget by
        util.safe_budget_json - read-op data first, details second - and
        what lands in the column ALWAYS parses. Returns ok:False (and
        says why) when the row could not be persisted, so the caller can
        fail the round loudly instead of recording silence.
        """
        self._ensure_autolog_table()
        steps = steps if isinstance(steps, list) else []
        counts = counts if isinstance(counts, dict) else {}
        signature = signature if isinstance(signature, dict) else {}
        steps_json = safe_budget_json(steps, 120000)
        try:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO automation_log (at, kind, summary, steps_json,"
                    " counts_json, signature_json, ok, plan_text,"
                    " task_group_id, task_title) VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (_now(), str(kind or "plan")[:40], str(summary or "")[:500],
                     steps_json,
                     json.dumps(counts, ensure_ascii=False)[:4000],
                     json.dumps(signature, ensure_ascii=False)[:4000],
                     1 if ok else 0,
                     str(plan_text or "")[:200000],
                     str(task_group_id or "")[:64], str(task_title or "")[:200]))
        except Exception as exc:
            return {"ok": False, "error": f"the automation ledger write failed: {exc}"}
        return {"ok": True, "steps": len(steps)}

    def clear_automation(self) -> dict:
        self._ensure_autolog_table()
        with self._connect() as conn:
            conn.execute("DELETE FROM automation_log")
        return {"ok": True, "cleared": True}

    # ------------------------------------------------------------------
    # THE IMPORT LEDGER (2026.12.5-2) - "I want a history file like the
    # IMPORTS, any AI output the user pasted, so I can see the latest
    # batch import and WHERE the models went."
    #
    # Every pasted round writes TWO records of the same event:
    #   1. a row in automation_log (kind='intake') - what the HISTORY
    #      view reads, with the per-asset filing results so each model's
    #      destination is one click away;
    #   2. one JSON line in workspace/import_history.jsonl - a PLAIN FILE
    #      a text editor, a grep or a backup script can read without the
    #      database, surviving even a workspace move.
    # History must never break an intake, so every failure here is
    # swallowed: the paste files first, the ledger catches up.
    # ------------------------------------------------------------------
    @property
    def _import_log_path(self) -> "Path":
        return self.root / "import_history.jsonl"

    def log_intake(self, results, folder: str = "", mode: str = "auto",
                   dup: str = "ask", signature=None, label: str = "",
                   cleaned_lines: int = 0, batch_id: str = "",
                   doc_count: int = 0) -> dict:
        """One pasted intake round: when, how many documents, which AI
        signed it, and - the part the operator asked for - WHERE every
        model went: new asset, new version, replaced head, or skipped,
        each with its folder and compile status."""
        try:
            rows = [r for r in (results or []) if isinstance(r, dict)]
            made = [r for r in rows if r.get("projectId")]
            counts = {
                "documents": doc_count or len(rows),
                "filed": len(made),
                "newAssets": sum(1 for r in rows if r.get("route") == "asset"),
                "newVersions": sum(1 for r in rows if r.get("route") == "version"),
                "replaced": sum(1 for r in rows if r.get("route") == "replace"),
                "skipped": sum(1 for r in rows if r.get("route") == "skipped"),
                "failed": sum(1 for r in rows if r.get("status") == "FAIL"
                              and r.get("route") != "skipped"),
                "cleanedLines": cleaned_lines,
            }
            sig = signature if isinstance(signature, dict) else {}
            summary = (f"{counts['documents']} doc(s) -> {folder or '(root)'}"
                       + (f" [{label}]" if label else ""))
            # 1. the database row (the history view reads this)
            self.log_automation("intake", summary, steps=rows, counts=counts,
                                signature=sig,
                                ok=counts["failed"] == 0)
            # 2. the plain file (workspace/import_history.jsonl)
            entry = {"at": _now(), "kind": "intake", "summary": summary,
                     "folder": folder, "mode": mode, "dup": dup,
                     "batchId": batch_id, "label": label,
                     "signature": {k: sig.get(k) for k in ("by", "chat", "model")
                                   if sig.get(k)},
                     "counts": counts,
                     "results": [{"name": r.get("name"), "projectId": r.get("projectId"),
                                  "route": r.get("route"), "tag": r.get("tag"),
                                  "status": r.get("status"),
                                  "error": r.get("error") or ""} for r in rows]}
            try:
                with open(self._import_log_path, "a", encoding="utf-8") as fh:
                    fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
            except Exception:
                pass
            return {"ok": True}
        except Exception:
            return {"ok": False}

    def list_intakes(self, limit: int = 80) -> dict:
        """Every pasted intake round, newest first, destinations included."""
        self._ensure_autolog_table()
        limit = max(1, min(int(limit or 80), 400))
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, at, summary, steps_json, counts_json, signature_json, ok"
                " FROM automation_log WHERE kind='intake'"
                " ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        out = []
        for r in rows:
            try:
                steps = json.loads(r["steps_json"] or "[]")
            except Exception:
                steps = []
            try:
                counts = json.loads(r["counts_json"] or "{}")
            except Exception:
                counts = {}
            try:
                sig = json.loads(r["signature_json"] or "{}")
            except Exception:
                sig = {}
            # The destination folder: intake rows carry it in the summary;
            # per-asset rows carry the asset id, so the UI can open each
            # model straight from the ledger.
            out.append({
                "id": r["id"], "at": r["at"], "summary": r["summary"],
                "ok": bool(r["ok"]), "counts": counts, "signature": sig,
                "results": steps,
                "logFile": self._import_log_path.name,
            })
        file_rows = 0
        try:
            with open(self._import_log_path, "r", encoding="utf-8") as fh:
                file_rows = sum(1 for line in fh if line.strip())
        except Exception:
            pass
        return {"ok": True, "intakes": out, "fileRows": file_rows,
                "logFile": self._import_log_path.name}

    # ------------------------------------------------------------------
    # Reading
    # ------------------------------------------------------------------
    def get_automation(self, entry_id) -> dict:
        """(2026.12.21-5) ONE history entry in full - every step row the
        entry recorded, uncut by the list view's 80-row cap, with its
        counts, signature, plan text and task group. The VIEW STEPS door
        in the AUTOMATE panel and the ledger sidebar read this; a lost
        round report is reconstructed from rows this table already had."""
        self._ensure_autolog_table()
        try:
            eid = int(entry_id)
        except (TypeError, ValueError):
            return {"ok": False, "error": "id must be the history entry number"}
        with self._connect() as conn:
            r = conn.execute(
                "SELECT id, at, kind, summary, steps_json, counts_json,"
                " signature_json, ok, plan_text, task_group_id, task_title"
                " FROM automation_log WHERE id=?", (eid,)).fetchone()
        if not r:
            return {"ok": False, "error": f"no automation entry {eid}"}
        entry = {
            "id": r["id"], "at": r["at"], "kind": r["kind"],
            "summary": r["summary"], "ok": bool(r["ok"]),
            "steps": _j(r["steps_json"], []),
            "counts": _j(r["counts_json"], {}),
            "signature": _j(r["signature_json"], {}),
            "planText": r["plan_text"] or "",
            "taskGroupId": r["task_group_id"] or "",
            "taskTitle": r["task_title"] or "",
        }
        done = sum(1 for s in entry["steps"] if isinstance(s, dict) and s.get("ok"))
        entry["stepCount"] = len(entry["steps"])
        entry["stepDone"] = done
        return {"ok": True, "entry": entry}

    def list_automation(self, limit: int = 120) -> dict:
        """The history, newest first, with the progress numbers per entry."""
        self._ensure_autolog_table()
        limit = max(1, min(int(limit or 120), 500))
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, at, kind, summary, steps_json, counts_json,"
                " signature_json, ok, plan_text, task_group_id, task_title"
                " FROM automation_log"
                " ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        out = []
        for r in rows:
            try:
                steps = json.loads(r["steps_json"] or "[]")
            except Exception:
                steps = []
            try:
                counts = json.loads(r["counts_json"] or "{}")
            except Exception:
                counts = {}
            try:
                sig = json.loads(r["signature_json"] or "{}")
            except Exception:
                sig = {}
            done = sum(1 for s in steps if s.get("ok"))
            out.append({
                "id": r["id"], "at": r["at"], "kind": r["kind"],
                "summary": r["summary"], "ok": bool(r["ok"]),
                "signature": sig,
                "steps": steps[:80],
                "stepCount": len(steps), "stepDone": done,
                "progress": (round(100 * done / len(steps), 1)
                             if steps else (100.0 if r["ok"] else 0.0)),
                "counts": counts,
                "planText": r["plan_text"] or "",
                "taskGroupId": r["task_group_id"] or "",
                "taskTitle": r["task_title"] or "",
            })
        # The overall picture: how many automations, how much of them ran.
        total_done = sum(e["stepDone"] for e in out)
        total_steps = sum(e["stepCount"] for e in out)
        return {
            "ok": True,
            "entries": out,
            "totals": {
                "automations": len(out),
                "steps": total_steps,
                "stepsDone": total_done,
                "progress": (round(100 * total_done / total_steps, 1)
                             if total_steps else 100.0),
            },
        }

    # ------------------------------------------------------------------
    # Provenance: which asset came from which source
    # ------------------------------------------------------------------
    def record_provenance(self, project_ids, signature: dict, summary: str = "") -> dict:
        """Stamp the assets a plan touched. The signature is whatever the
        AI's plan carried ({"by", "chat", "note", ...}); unknown fields are
        kept as-is so a source can say anything about itself."""
        if not isinstance(signature, dict) or not signature:
            return {"ok": False, "error": "no signature"}
        by = str(signature.get("by") or signature.get("model") or "an AI").strip()[:80]
        for pid in (project_ids or []):
            pid = str(pid).strip()
            if not pid:
                continue
            try:
                rows = self.get_meta(pid, "provenance") or []
            except Exception:
                rows = []
            if not isinstance(rows, list):
                rows = []
            rows.append({
                "at": _now(),
                "by": by,
                "chat": str(signature.get("chat") or signature.get("link") or "")[:400],
                "note": str(signature.get("note") or summary or "")[:300],
                "sig": {k: v for k, v in signature.items()
                        if k not in ("by", "chat", "link", "note") and v is not None},
            })
            rows = rows[-12:]
            try:
                self.set_meta(pid, "provenance", rows)
            except Exception:
                pass
        return {"ok": True, "stamped": len(project_ids or [])}

    def sources_overview(self) -> dict:
        """Every asset's provenance in one list, grouped by source."""
        rows = []
        try:
            boot = self.get_bootstrap_state()
            projects = boot.get("projects") or {}
        except Exception:
            projects = {}
        for pid, p in projects.items():
            try:
                prov = self.get_meta(pid, "provenance") or []
            except Exception:
                prov = []
            if not prov:
                continue
            last = prov[-1] if isinstance(prov[-1], dict) else {}
            rows.append({
                "id": pid, "name": p.get("name") or pid,
                "folder": p.get("folder") or "",
                "track": p.get("track") or "",
                "sources": prov,
                "lastBy": last.get("by") or "",
                "lastChat": last.get("chat") or "",
                "lastAt": last.get("at") or "",
            })
        by_source = {}
        for r in rows:
            key = r["lastBy"] or "(unsigned)"
            by_source.setdefault(key, []).append(r["name"])
        return {"ok": True, "assets": rows,
                "sources": [{"by": k, "assets": v, "count": len(v)}
                            for k, v in sorted(by_source.items())]}
