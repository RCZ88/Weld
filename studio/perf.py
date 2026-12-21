"""THE PERFORMANCE RECORDER (2026.12.21-1)

"recording the speed of the render and stuff, like processing, exporting,
copying and stuff, we should measure that as part of the performance...
so like we can toggle a record performance mode where it will capture
like an amount of time or something, or like leave it on to test it
behind the scenes without time limit set by the users, so like we can
see the speed and the difference between machines maybe."

Until this round the studio measured ART (fx_telemetry, sfx_telemetry)
but never ITSELF: no request ever reported how long it took, an export
was a progress bar with no numbers, and "is this machine faster?" had
no answer. The profiler measured the BROWSER (heap, freezes, lag) and
kept it all in JS memory.

THE RECORDER is a bounded, toggleable flight recorder on the server:

  * start(seconds=None) - a windowed capture (stop after N seconds) or
    an unlimited background capture; both are capped in SAMPLES, never
    in what they catch: every HTTP response (the API op, its
    milliseconds, its bytes, its status) is one sample;
  * every session is stamped with the MACHINE it ran on (python,
    platform, cpu count) so two machines' sessions can be compared -
    and the client-side capture adds its own fingerprint (UA, cores,
    deviceMemory, GPU renderer) with the browser's own numbers: stage
    rebuilds, API calls, fps samples;
  * stop() persists the session under workspace/perf/<stamp>.json and
    answers with the aggregate: per-op mean / p50 / p95 / max, total
    bytes, the slowest single calls - the numbers that say WHERE the
    time actually went;
  * the recorder never times itself into the sample, and a recording
    that is off costs one dict lookup per request.

The UI doors: the PROFILER modal's RECORD section (window 30s / 60s /
5 min, or UNLIMITED), the command palette, and /api/perf for anything
that can curl.
"""

from __future__ import annotations

import datetime
import json
import platform
import statistics
import sys
import time
from pathlib import Path

MAX_SAMPLES = 20000          # a bounded flight recorder, not a leak
MAX_SESSIONS_KEPT = 40


def _now_iso() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")


def _machine_info() -> dict:
    return {
        "python": f"{sys.version_info.major}.{sys.version_info.minor}."
                  f"{sys.version_info.micro}",
        "platform": platform.platform()[:120],
        "cpus": None or __import__("os").cpu_count(),
        "machine": platform.machine() or "",
        "capturedAt": _now_iso(),
    }


class PerfRecorder:
    """One process-wide recorder. Thread-safe by simple law: record() only
    appends to a list (GIL-atomic) and stop()/start() swap the whole
    state; a sample lost to a swap is acceptable in a flight recorder."""

    def __init__(self, root: Path):
        self.root = Path(root)
        self._dir = self.root / "perf"
        self._state = {"active": False}

    # ------------------------------------------------------------- state
    @property
    def active(self) -> bool:
        st = self._state
        if not st.get("active"):
            return False
        exp = st.get("expires_at")
        if exp is not None and time.time() >= exp:
            self._expire()
            return False
        return True

    def _expire(self):
        session = self._state.get("session") or {}
        session["stoppedAt"] = _now_iso()
        session["stopReason"] = "window elapsed"
        session["summary"] = self.summarize(session)   # a window that
        try:                                          # elapsed on its own
            self._persist(session, reason="window elapsed")  # still answers
        except Exception:                              # 'where did it go'
            pass
        self._state = {"active": False}

    def start(self, seconds=None, label="") -> dict:
        if self.active:
            return {"ok": False,
                    "error": "a recording is already running - stop it first",
                    "status": self.status()}
        session = {
            "label": str(label or "")[:80],
            "startedAt": _now_iso(),
            "startedEpoch": time.time(),
            "mode": "window" if seconds else "unlimited",
            "seconds": seconds,
            "machine": _machine_info(),
            "server": [],
            "client": None,
        }
        try:
            seconds = max(5, int(seconds)) if seconds else None
        except (TypeError, ValueError):
            seconds = None
        self._state = {
            "active": True,
            "session": session,
            "expires_at": (time.time() + seconds) if seconds else None,
            "t0": time.perf_counter(),
        }
        return {"ok": True, "status": self.status()}

    def stop(self) -> dict:
        if not self.active and not self._state.get("session"):
            return {"ok": False, "error": "no recording is running"}
        session = self._state.get("session") or {}
        session["stoppedAt"] = _now_iso()
        session["wallSeconds"] = round(time.perf_counter()
                                       - (self._state.get("t0") or time.perf_counter()), 3)
        summary = self.summarize(session)
        session["summary"] = summary
        try:
            path = self._persist(session, reason="stopped")
        except Exception as exc:
            return {"ok": True, "session": session, "persistError": str(exc)}
        self._state = {"active": False}
        return {"ok": True, "session": session, "savedTo": str(path)}

    def record(self, op: str, ms: float, nbytes: int = 0, status: int = 200,
               phase: str = "server", meta: dict = None):
        """One sample. Called from the response path; must never raise."""
        try:
            if not self.active:
                return
            samples = self._state["session"].setdefault("server" if phase == "server" else "client_samples", [])
            if len(samples) >= MAX_SAMPLES:
                return
            row = {"t": round(time.time(), 3), "op": str(op)[:120],
                   "ms": round(float(ms), 2)}
            if nbytes:
                row["bytes"] = int(nbytes)
            if status and status != 200:
                row["status"] = int(status)
            if meta:
                row["meta"] = {str(k): str(v)[:80] for k, v in list(meta.items())[:6]}
            samples.append(row)
        except Exception:
            pass

    def attach_client(self, payload: dict) -> dict:
        """The browser's own capture (fingerprint + stage/api/fps samples)
        joined to the session if one is running, else stored as its own
        client-only session."""
        client = {
            "fingerprint": (payload or {}).get("fingerprint") or {},
            "stage": (payload or {}).get("stage") or [],
            "api": (payload or {}).get("api") or [],
            "fps": (payload or {}).get("fps") or [],
            "sentAt": _now_iso(),
        }
        if self.active and self._state.get("session"):
            self._state["session"]["client"] = client
            return {"ok": True, "joined": "the running session"}
        session = {
            "label": str((payload or {}).get("label") or "client capture")[:80],
            "startedAt": _now_iso(),
            "mode": "client",
            "machine": _machine_info(),
            "server": [],
            "client": client,
        }
        session["summary"] = self.summarize(session)
        try:
            path = self._persist(session, reason="client capture")
            return {"ok": True, "savedTo": str(path)}
        except Exception as exc:
            return {"ok": True, "session": session, "persistError": str(exc)}

    # ------------------------------------------------------------- reads
    def status(self) -> dict:
        st = self._state
        out = {"active": bool(st.get("active"))}
        if st.get("active"):
            out.update({
                "mode": (st.get("session") or {}).get("mode"),
                "label": (st.get("session") or {}).get("label"),
                "startedAt": (st.get("session") or {}).get("startedAt"),
                "samples": len((st.get("session") or {}).get("server") or []),
                "expiresInSeconds": (round(st["expires_at"] - time.time())
                                    if st.get("expires_at") else None),
            })
        out["sessionsKept"] = len(self.list_sessions())
        return out

    def list_sessions(self) -> list:
        try:
            files = sorted(self._dir.glob("perf_*.json"),
                           key=lambda p: p.stat().st_mtime, reverse=True)
        except Exception:
            return []
        out = []
        for p in files[:MAX_SESSIONS_KEPT]:
            try:
                d = json.loads(p.read_text(encoding="utf-8"))
                totals = d.get("summary", {}).get("totals", {})
                out.append({"file": p.name, "label": d.get("label"),
                            "startedAt": d.get("startedAt"),
                            "mode": d.get("mode"),
                            "wallSeconds": d.get("wallSeconds"),
                            # flat, so every reader (the panel, an AI, curl)
                            # sees the numbers at the top level
                            "requests": totals.get("requests"),
                            "totalMs": totals.get("totalMs"),
                            "bytes": totals.get("bytes")})
            except Exception:
                continue
        return out

    def load_session(self, fname: str) -> dict:
        f = self._dir / Path(str(fname)).name
        if not f.is_file():
            return {"ok": False, "error": f"no session file {fname!r}"}
        try:
            return {"ok": True, "session": json.loads(f.read_text(encoding="utf-8"))}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def summarize(self, session: dict) -> dict:
        """The aggregate that answers 'where did the time go?'"""
        rows = session.get("server") or []
        by_op = {}
        for r in rows:
            by_op.setdefault(r.get("op") or "?", []).append(r)
        ops = []
        for op, items in sorted(by_op.items(), key=lambda kv: -sum(x["ms"] for x in kv[1])):
            ms = sorted(x["ms"] for x in items)
            total = sum(ms)
            ops.append({
                "op": op, "calls": len(items),
                "totalMs": round(total, 1),
                "meanMs": round(total / len(items), 1),
                "p50Ms": round(ms[len(ms) // 2], 1),
                "p95Ms": round(ms[min(len(ms) - 1, int(len(ms) * 0.95))], 1),
                "maxMs": round(ms[-1], 1),
                "bytes": sum(int(x.get("bytes") or 0) for x in items),
            })
        slowest = sorted(rows, key=lambda r: -r["ms"])[:12]
        client = session.get("client") or {}
        fps = [f for f in (client.get("fps") or []) if isinstance(f, (int, float))]
        out = {
            "totals": {
                "requests": len(rows),
                "totalMs": round(sum(r["ms"] for r in rows), 1),
                "bytes": sum(int(r.get("bytes") or 0) for r in rows),
            },
            "ops": ops[:60],
            "slowest": [{"op": r.get("op"), "ms": r.get("ms"),
                         "at": r.get("t")} for r in slowest],
        }
        if client:
            stage = [s for s in (client.get("stage") or []) if isinstance(s, dict)]
            api = [s for s in (client.get("api") or []) if isinstance(s, dict)]
            out["client"] = {
                "fingerprint": client.get("fingerprint") or {},
                "stageOpens": len(stage),
                "stageMeanMs": (round(sum(s.get("ms", 0) for s in stage) / len(stage), 1)
                                if stage else None),
                "apiCalls": len(api),
                "apiMeanMs": (round(sum(s.get("ms", 0) for s in api) / len(api), 1)
                              if api else None),
                "fpsMean": (round(statistics.fmean(fps), 1) if fps else None),
                "fpsMin": (min(fps) if fps else None),
            }
        return out

    # ---------------------------------------------------------- storage
    def _persist(self, session: dict, reason: str = "") -> Path:
        self._dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        path = self._dir / f"perf_{stamp}.json"
        n = 1
        while path.exists() and n < 5:
            path = self._dir / f"perf_{stamp}-{n}.json"
            n += 1
        session.setdefault("stopReason", reason)
        path.write_text(json.dumps(session, indent=1), encoding="utf-8")
        # rotate: keep the newest N, drop the oldest
        files = sorted(self._dir.glob("perf_*.json"),
                       key=lambda p: p.stat().st_mtime, reverse=True)
        for old in files[MAX_SESSIONS_KEPT:]:
            try:
                old.unlink()
            except Exception:
                pass
        return path
