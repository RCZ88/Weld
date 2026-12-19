#!/usr/bin/env python3
"""(2026.12.19-2) THE SHARED LEDGER's own checker.

Standalone, python3, no third-party deps. Validates strata/ledger/ledger.json
against the tree it describes. Exits 0 on pass, 1 on fail, prints one line
per check plus the summary line:

    SHARED LEDGER: N checks, M warnings, K failures

Checks:
  1. ledger.json parses and has >= 3 rounds with the required keys
     (stamp, claimed, status, audit, note, evidence).
  2. Every contracts/*.md and messages/*.md file is non-empty.
  3. Every evidence path referenced in ledger.json that is relative
     resolves under /home/z/my-project/ and exists. A referenced dir that
     is absent is a WARNING (old rounds may predate the ledger); a path
     that resolves OUTSIDE /home/z/my-project is a FAILURE.
  4. Every round with status "shipped-zipped" has a matching
     strata_designbridge_<stamp>.zip in /home/z/my-project/download/
     (the zip-always contract, contracts/zip-always.md).
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # strata/
HOME = ROOT.parent                                      # /home/z/my-project
LEDGER_DIR = ROOT / "ledger"
LEDGER = LEDGER_DIR / "ledger.json"
DOWNLOAD = HOME / "download"

REQUIRED_KEYS = ("stamp", "claimed", "status", "audit", "note", "evidence")


def main() -> int:
    checks = warnings = failures = 0

    def line(ok, txt):
        nonlocal checks, warnings, failures
        checks += 1
        if ok is True:
            tag = "PASS"
        elif ok is None:
            tag = "WARN"
            warnings += 1
        else:
            tag = "FAIL"
            failures += 1
        print(f"[{checks}] {tag}  {txt}")

    # --- 1. ledger.json parses, >= 3 rounds, required keys -------------
    rounds = []
    try:
        data = json.loads(LEDGER.read_text(encoding="utf-8"))
        rounds = data.get("rounds") or []
        bad_keys = [r.get("stamp", "?") for r in rounds
                    if not all(k in r for k in REQUIRED_KEYS)]
        if len(rounds) >= 3 and not bad_keys:
            line(True, f"ledger.json parses with {len(rounds)} rounds, "
                        f"all carrying {', '.join(REQUIRED_KEYS)}")
        else:
            why = f"only {len(rounds)} round(s)" if len(rounds) < 3 else \
                f"rounds missing keys: {bad_keys}"
            line(False, f"ledger.json rounds incomplete ({why})")
    except Exception as exc:
        line(False, f"ledger.json does not parse: {exc}")

    # --- 2. contracts + messages non-empty ------------------------------
    md = sorted(list((LEDGER_DIR / "contracts").glob("*.md"))
                + list((LEDGER_DIR / "messages").glob("*.md")))
    if md:
        empty = [f.name for f in md if not f.read_text(encoding="utf-8").strip()]
        if empty:
            line(False, f"{len(md)} contract/message files, but EMPTY: {empty}")
        else:
            line(True, f"{len(md)} contract/message files, all non-empty "
                        f"({', '.join(f.name for f in md)})")
    else:
        line(False, "no contracts/*.md or messages/*.md found")

    # --- 3. evidence paths resolve under /home/z/my-project -------------
    refs, outside, absent = 0, [], []
    for r in rounds:
        ev = r.get("evidence") or ""
        if not ev:
            continue
        refs += 1
        p = Path(ev)
        resolved = p if p.is_absolute() else (HOME / p)
        try:
            resolved = resolved.resolve()
        except OSError:
            pass
        if not str(resolved).startswith(str(HOME.resolve())):
            outside.append(f"{r.get('stamp')}: {ev}")
        elif not resolved.exists():
            absent.append(f"{r.get('stamp')}: {ev}")
    if outside:
        line(False, f"{refs} evidence path(s) referenced; OUTSIDE /home/z/my-project: {outside} "
                    f"(absent but in-bounds: {len(absent)})")
    elif absent:
        line(None, f"{refs} evidence path(s) referenced, all under /home/z/my-project; "
                   f"ABSENT (predate/pending the ledger, warned not failed): {absent}")
    else:
        line(True, f"{refs} evidence path(s) referenced, all under /home/z/my-project and present")

    # --- 4. zip-always: shipped-zipped rounds have their zip ------------
    shipped = [r for r in rounds if r.get("status") == "shipped-zipped"]
    missing_zips = []
    for r in shipped:
        want = DOWNLOAD / f"strata_designbridge_{r.get('stamp')}.zip"
        if not want.is_file():
            missing_zips.append(f"{r.get('stamp')} -> {want.name}")
    if shipped and not missing_zips:
        line(True, f"zip-always holds: {len(shipped)} shipped-zipped round(s), "
                   f"every strata_designbridge_<stamp>.zip is in download/")
    elif shipped:
        line(False, f"zip-always BROKEN: {missing_zips}")
    else:
        line(False, "no rounds with status 'shipped-zipped' found")

    print(f"SHARED LEDGER: {checks} checks, {warnings} warnings, {failures} failures")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
