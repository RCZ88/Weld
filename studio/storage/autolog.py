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


def _now() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")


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

    # ------------------------------------------------------------------
    # Writing
    # ------------------------------------------------------------------
    def log_automation(self, kind: str, summary: str = "", steps=None,
                       counts=None, signature=None, ok: bool = True,
                       plan_text: str = "") -> dict:
        """One executed automation: a plan page, a whole runbook, a batch
        mapping - anything the machine did on the operator's behalf.

        plan_text carries the plan itself when there is one, so the history
        can REOPEN an automation in the runner long after the runner closed.
        """
        self._ensure_autolog_table()
        steps = steps if isinstance(steps, list) else []
        counts = counts if isinstance(counts, dict) else {}
        signature = signature if isinstance(signature, dict) else {}
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO automation_log (at, kind, summary, steps_json,"
                " counts_json, signature_json, ok, plan_text) VALUES (?,?,?,?,?,?,?,?)",
                (_now(), str(kind or "plan")[:40], str(summary or "")[:500],
                 json.dumps(steps)[:120000], json.dumps(counts)[:4000],
                 json.dumps(signature)[:4000], 1 if ok else 0,
                 str(plan_text or "")[:200000]))
        return {"ok": True}

    def clear_automation(self) -> dict:
        self._ensure_autolog_table()
        with self._connect() as conn:
            conn.execute("DELETE FROM automation_log")
        return {"ok": True, "cleared": True}

    # ------------------------------------------------------------------
    # Reading
    # ------------------------------------------------------------------
    def list_automation(self, limit: int = 120) -> dict:
        """The history, newest first, with the progress numbers per entry."""
        self._ensure_autolog_table()
        limit = max(1, min(int(limit or 120), 500))
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, at, kind, summary, steps_json, counts_json,"
                " signature_json, ok, plan_text FROM automation_log"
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
