#!/usr/bin/env python3
"""(2026.12.19-2) The shared-ledger round check.

Standalone, no server, no third-party deps. Verifies that the SHARED LEDGER
(strata/ledger/) exists, is structurally honest, and validates through its
own checker. What the ledger records is checked against what the tree and
/home/z/my-project/download/ actually hold:

  1. ledger/checker.py runs and exits 0 (its output is echoed);
  2. ledger.json structure: >= 3 rounds, unique stamps, non-empty claims,
     the required keys on every round;
  3. the two ledger rounds this round cares about are recorded honestly:
     2026.12.18-6 as claimed-never-shipped with E/K missing, and
     2026.12.19-2 through its closeout;
  4. the three standing contracts exist by name;
  5. evidence/evidence_index.json parses and points at the same dirs the
     ledger references, without copying any evidence file.
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # the bundle root
LEDGER = ROOT / "ledger"

# (2026.12.20-8) HOME is the ledger's DECLARED root when it carries a
# download/ (the sandbox path); else the tree's parent, so the suite also
# runs wherever the bundle is unzipped.
HOME = ROOT.parent
try:
    _declared = json.loads((LEDGER / "ledger.json").read_text(encoding="utf-8")).get("root")
    if _declared and (Path(_declared) / "download").is_dir():
        HOME = Path(_declared)
except Exception:
    pass

fails = []


def check(label, cond, extra=""):
    print(("PASS  " if cond else "FAIL  ") + label + (f"   {extra}" if extra and not cond else ""))
    if not cond:
        fails.append(label)


# --- 1. the ledger's own checker -------------------------------------------
r = subprocess.run([sys.executable, str(LEDGER / "checker.py")],
                   capture_output=True, text=True)
print(r.stdout.rstrip())
if r.stderr.strip():
    print(r.stderr.rstrip())
check("ledger/checker.py exits 0", r.returncode == 0, f"exit {r.returncode}")

# --- 2. structure -----------------------------------------------------------
try:
    data = json.loads((LEDGER / "ledger.json").read_text(encoding="utf-8"))
    rounds = data.get("rounds") or []
except Exception as exc:
    rounds = []
    check("ledger.json parses", False, str(exc))

REQUIRED = ("stamp", "claimed", "status", "audit", "note", "evidence")
check(f"ledger.json carries >= 3 rounds ({len(rounds)} found)", len(rounds) >= 3)
stamps = [r.get("stamp") for r in rounds]
check("round stamps are unique and non-empty",
      all(stamps) and len(set(stamps)) == len(stamps))
check("every round has the required keys",
      all(all(k in r for k in REQUIRED) for r in rounds), str(REQUIRED))
check("every round's claims are a non-empty list",
      all(isinstance(r.get("claimed"), list) and r.get("claimed") for r in rounds))

# --- 3. the two rounds this ledger exists for ------------------------------
by_stamp = {r.get("stamp"): r for r in rounds}
r186 = by_stamp.get("2026.12.18-6")
check("2026.12.18-6 is recorded as claimed-never-shipped",
      bool(r186) and r186.get("status") == "claimed-never-shipped")
if r186:
    audit = r186.get("audit") or {}
    check("2026.12.18-6's audit says E and K were missing",
          audit.get("E") == "missing" and audit.get("K") == "missing",
          f"E={audit.get('E')!r} K={audit.get('K')!r}")
r192 = by_stamp.get("2026.12.19-2")
# (2026.12.19-2 closeout) the round SHIPPED: status moved in-progress ->
# shipped-zipped once the zip existed, and the audit records the six debts
# (G I A D E K) as fixed. Both end-states are legal mid-round; at rest the
# ledger must say shipped-zipped AND the zip-always checker must agree.
check("2026.12.19-2 is recorded (in-progress or shipped-zipped)",
      bool(r192) and r192.get("status") in ("in-progress", "shipped-zipped"))
if r192:
    audit = r192.get("audit") or {}
    fixed = lambda v: isinstance(v, str) and ("implemented" in v or "fixed" in v)
    check("2026.12.19-2's audit marks E and K done",
          fixed(audit.get("E")) and fixed(audit.get("K")),
          f"E={audit.get('E')!r} K={audit.get('K')!r}")

# --- 4. the standing contracts ---------------------------------------------
for name in ("zip-always.md", "track-routing.md", "byte-compat.md"):
    f = LEDGER / "contracts" / name
    check(f"contracts/{name} exists and is non-empty",
          f.is_file() and bool(f.read_text(encoding="utf-8").strip()))
msgs = sorted((LEDGER / "messages").glob("*.md"))
check("messages/ carries the 2026-12-19 block-form correction, non-empty",
      any("2026-12-19" in m.name and m.read_text(encoding="utf-8").strip()
          for m in msgs))

# --- 5. the evidence index (indexed, never copied) --------------------------
idx_path = LEDGER / "evidence" / "evidence_index.json"
try:
    idx = json.loads(idx_path.read_text(encoding="utf-8"))
    ev = idx.get("evidence") or {}
except Exception as exc:
    ev = {}
    check("evidence_index.json parses", False, str(exc))
check("evidence_index.json covers every round's evidence dir",
      all((r.get("evidence") or "") in (v.get("dir") for v in ev.values())
          for r in rounds),
      "a ledger evidence path is missing from the index")
check("the index copies no evidence files (no file lives under ledger/evidence/)",
      not [p for p in (LEDGER / "evidence").rglob("*") if p.is_file() and p.suffix != ".json"])
for stamp, r in by_stamp.items():
    d = r.get("evidence") or ""
    entry = next((v for v in ev.values() if v.get("dir") == d), None)
    if entry and entry.get("exists"):
        check(f"indexed evidence for {stamp} exists on disk ({d})",
              (HOME / d).exists())

print()
print("V43 SHARED LEDGER:", "PASS" if not fails else "FAIL")
for x in fails:
    print("  -", x)
sys.exit(1 if fails else 0)
