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
     resolves under the ledger's declared root (default /home/z/my-project/)
     and exists. A referenced dir that is absent is a WARNING (old rounds
     may predate the ledger, or the sandbox recycled them); a path that
     resolves OUTSIDE the root is a FAILURE.
  4. Every round with status "shipped-zipped" has a matching
     strata_designbridge_<stamp>.zip in download/ (the zip-always
     contract, contracts/zip-always.md). A round whose zip was delivered
     and later recycled by the sandbox is WARNED, not failed, as long as
     the ledger entry itself says so (field "zip_pruned") - the ledger's
     job is to say so, not to pretend. The LATEST shipped round gets no
     such escape hatch: its zip must be in download/, in hand, now.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # the bundle root
LEDGER_DIR = ROOT / "ledger"
LEDGER = LEDGER_DIR / "ledger.json"


def _home() -> Path:
    """(2026.12.20-8) Where download/ lives: the ledger DECLARES its root
    (the sandbox path, e.g. /home/z/my-project) - honor it when present;
    fall back to the tree's parent so the checker also runs wherever the
    bundle is unzipped."""
    try:
        declared = json.loads(LEDGER.read_text(encoding="utf-8")).get("root")
    except Exception:
        declared = None
    for cand in (declared, str(ROOT.parent)):
        if cand and (Path(cand) / "download").is_dir():
            return Path(cand)
    return ROOT.parent


HOME = _home()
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

    # --- 3. evidence paths resolve under the declared root ----------------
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
        line(False, f"{refs} evidence path(s) referenced; OUTSIDE {HOME}: {outside} "
                    f"(absent but in-bounds: {len(absent)})")
    elif absent:
        line(None, f"{refs} evidence path(s) referenced, all under {HOME}; "
                   f"ABSENT (predate/pending the ledger or recycled by the "
                   f"sandbox, warned not failed): {absent}")
    else:
        line(True, f"{refs} evidence path(s) referenced, all under {HOME} and present")

    # --- 4. zip-always: shipped-zipped rounds have their zip ------------
    shipped = [r for r in rounds if r.get("status") == "shipped-zipped"]
    present, pruned, broken = [], [], []
    for r in shipped:
        want = DOWNLOAD / f"strata_designbridge_{r.get('stamp')}.zip"
        if want.is_file():
            present.append(r.get("stamp"))
        elif r.get("zip_pruned"):
            pruned.append(r.get("stamp"))
        else:
            broken.append(f"{r.get('stamp')} -> {want.name}")
    if not shipped:
        line(False, "no rounds with status 'shipped-zipped' found")
    elif broken:
        line(False, f"zip-always BROKEN: {broken} (present: {present}; "
                    f"recorded pruned: {pruned})")
    elif not present or shipped[-1].get("stamp") != present[-1]:
        # the latest shipped round never hides behind a prune note
        line(False, f"zip-always BROKEN: the latest shipped round "
                    f"{shipped[-1].get('stamp')} has no zip in {DOWNLOAD}")
    elif pruned:
        line(None, f"zip-always holds: {len(present)} shipped-zipped zip(s) "
                   f"in download/ ({', '.join(present)}); "
                   f"{len(pruned)} DELIVERED-THEN-PRUNED, recorded in the "
                   f"ledger (zip_pruned): {', '.join(pruned)}")
    else:
        line(True, f"zip-always holds: {len(shipped)} shipped-zipped round(s), "
                   f"every strata_designbridge_<stamp>.zip is in download/")

    print(f"SHARED LEDGER: {checks} checks, {warnings} warnings, {failures} failures")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
