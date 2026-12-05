#!/usr/bin/env python3
"""SELF-CHECK FOR WORLD OPS - the AI's own verifier, runnable by the human.

Every world document an AI writes can be dry-run through this script before
it is applied for real. Nothing is written: the document is validated against
the REAL studio (the same storage the server uses), and the report says:

  - every op, what it changes, and every op that was SKIPPED and why;
  - control ops (let / for / while / if / repeat) expanded and counted -
    a runaway loop is caught here instead of in the studio;
  - THE COMPILE REPORT (2026.12.4-8): raw ops vs expanded ops, exact blocks
    added / removed / net, unique block varieties, per-variety breakdown,
    placed asset count, and the affected bounding box;
  - unknown asset names, out-of-bounds cells, undeclared materials, invalid
    yoff lifts;
  - SPIKES (2026.12.4-9): a batch over 10,000 blocks or 250 assets is flagged
    and the exit code is non-zero - the studio asks for an explicit
    confirmation before applying one, so the check refuses to wave it
    through either (--allow-spike accepts a deliberate big batch);
  - a top-down FOOTPRINT of what the world would look like (an ASCII map,
    downsampled), so the AI can "see" its own build without a viewport.

OFFLINE MODE (2026.12.4-9): with --offline (or when no studio workspace can
be opened) the document is simulated by the same control-op expander the
studio uses, with asset names left unresolvable - counts, loops, yoffs and
bounds are still exact, and the report says which parts could not be
checked offline.

Usage (from the bundle root, the folder that holds studio_server.py):
    python checks/self_check_world.py world_ops.json
    python checks/self_check_world.py world_ops.json --world "riverside camp"
    cat reply.json | python checks/self_check_world.py -
    python checks/self_check_world.py world_ops.json --json     # machine output
    python checks/self_check_world.py world_ops.json --offline # no studio

Exit code: 0 = every op would run clean and nothing spikes; 1 = at least
one op would be skipped, the document is malformed, or a SPIKE was flagged.
The AI should fix and re-check.
"""

import argparse
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

FOOTPRINT_COLS = 100      # the ASCII map is at most this wide
FOOTPRINT_MAX_ROWS = 46

# The same caution lines the studio enforces on apply.
BLOCK_CAUTION = 10000
ASSET_BUDGET = 250

# The ops that write or remove blocks / place assets - everything else is
# read-only or a cue as far as the offline counters care.
BLOCK_WRITE_OPS = ("place", "set", "fill")
BLOCK_REMOVE_OPS = ("erase", "remove", "break", "clear")
CONTROL_OPS = ("let", "for", "repeat", "while", "if")


def _load_doc(arg: str) -> dict:
    """Read the ops document from a file path, '-' for stdin, or a raw JSON
    string that was passed directly."""
    if arg == "-":
        raw = sys.stdin.read()
    elif arg.lstrip().startswith("{"):
        raw = arg
    else:
        raw = Path(arg).read_text(encoding="utf-8")
    # The AI's reply is often prose around the json: take the outermost
    # braces, the same rule the studio's paste doors use.
    txt = raw.strip()
    if not txt.lstrip().startswith("{"):
        start = txt.find("{")
        end = txt.rfind("}")
        if start >= 0 and end > start:
            txt = txt[start:end + 1]
    doc = json.loads(txt)
    if isinstance(doc, dict) and isinstance(doc.get("ops"), list) and not doc.get("format"):
        doc["format"] = "db.world.ops.v1"
    return doc


def _boot_storage(workspace: Path):
    from studio.storage import StudioStorage
    return StudioStorage(workspace)


def _footprint(world: dict) -> str:
    """A top-down map: one character per cell column, the TOP block's
    material initial, '.' for empty. Downsampled to FOOTPRINT_COLS wide so
    a 2000-block canvas still fits a terminal."""
    blocks = world.get("blocks") or {}
    if not blocks:
        return "  (the world would be empty - no blocks)"
    min_x = min_y = None
    max_x = max_y = None
    for key in blocks:
        try:
            x, y, z = [int(p) for p in key.split(",")]
        except ValueError:
            continue
        min_x = x if min_x is None else min(min_x, x)
        max_x = x if max_x is None else max(max_x, x)
        min_y = z if min_y is None else min(min_y, z)
        max_y = z if max_y is None else max(max_y, z)
    span_x = max(1, max_x - min_x + 1)
    span_z = max(1, max_y - min_y + 1)
    step = max(1, -(-span_x // FOOTPRINT_COLS))          # ceil div: x step
    # a fixed row step so the whole z span fits FOOTPRINT_MAX_ROWS
    row_step = max(step, -(-span_z // FOOTPRINT_MAX_ROWS))
    top = {}
    for key, cell in blocks.items():
        try:
            x, y, z = [int(p) for p in key.split(",")]
        except ValueError:
            continue
        cur = top.get((x, z))
        if cur is None or y > cur[0]:
            top[(x, z)] = (y, cell)
    mats = world.get("materials") or {}
    # One DISTINCT character per material: a pool of letters + digits, so
    # grass and glass never share a glyph in the legend.
    pool = ("ODGSRBTKCMLPAWNVUEIYHFXQZJ23456789" "ABCDEFGHJKLMNPQRSTUVWXYZ")
    assigned = {}
    for m in sorted(mats):
        base = (m[0].upper() if m and m[0].isascii() and m[0].isalpha() else "X")
        if base not in assigned.values() and base in pool:
            assigned[m] = base
        else:
            for ch in pool:
                if ch not in assigned.values():
                    assigned[m] = ch
                    break
    lines = []
    z = min_y
    while z <= max_y:
        row = []
        x = min_x
        while x <= max_x:
            hit = top.get((x, z))
            if hit:
                m = (hit[1].get("mat") or "?")
                row.append(assigned.get(m, "?"))
            else:
                row.append(".")
            x += row_step
        lines.append("".join(row))
        z += row_step
    legend = ", ".join(f"{assigned[m]}={m}" for m in sorted(assigned)) or ""
    out = "\n".join(lines[:FOOTPRINT_MAX_ROWS])
    if legend:
        out += f"\n  legend: {legend}"
    out += f"\n  (each character = {row_step} x {row_step} blocks, top block shown; canvas {span_x} x {span_z} footprint)"
    return out


# ------------------------------------------------------------------ offline
# The OFFLINE simulator (2026.12.4-9): the same control-op expander the
# studio uses, with no library behind it. Counts are exact; asset names are
# NOT resolvable here - the report says so, and the studio-backed mode
# checks them for real.
def _simulate_offline(doc: dict) -> dict:
    import re as _re
    from studio.storage.worlds import _eval_expr, _eval_cond, _truthy

    MAX_EXPANSION = 20000      # the same ceiling the studio enforces

    ops_in = doc.get("ops") or []
    vars_ = {}
    warnings = []
    skipped = []
    n_assets = 0
    asset_cap = doc.get("assetCap") or ASSET_BUDGET
    try:
        asset_cap = max(1, min(int(asset_cap), 640))
    except (TypeError, ValueError):
        asset_cap = ASSET_BUDGET

    def _num(expr, what="value"):
        v = _eval_expr(expr, vars_, str(what))
        try:
            return int(round(float(v)))
        except (TypeError, ValueError):
            raise ValueError(f"{what} must be a number, got {expr!r}")

    def _substitute(node):
        if isinstance(node, str):
            if "$" in node:
                parts = _re.split(r"(\$\w+)", node)
                if len(parts) > 1:
                    try:
                        return _num(node)
                    except ValueError:
                        return "".join(
                            str(_eval_expr(p, vars_, "field")) if p.startswith("$") else p
                            for p in parts)
            return node
        if isinstance(node, list):
            return [_substitute(x) for x in node]
        if isinstance(node, dict):
            return {k: _substitute(v) for k, v in node.items()}
        return node

    def _xyz(v, what="at"):
        if not (isinstance(v, list) and len(v) == 3):
            raise ValueError(f"{what} needs [x, y, z]")
        try:
            return [int(float(p)) for p in v]
        except (TypeError, ValueError):
            raise ValueError(f"{what} needs [x, y, z]")

    out_ops = []

    def _expand(ops, depth=0):
        if depth > 8:
            raise ValueError("control ops nested deeper than 8 levels")
        for step in ops:
            if not isinstance(step, dict):
                continue
            cop = str(step.get("op") or "").strip().lower()
            if cop == "let":
                name = str(step.get("var") or step.get("name") or "").strip()
                if not name:
                    raise ValueError("let needs 'var'")
                if not name.startswith("$"):
                    name = "$" + name
                vars_[name] = _eval_expr(step.get("value"), vars_, name)
            elif cop == "for":
                var = str(step.get("var") or "$i").strip()
                if not var.startswith("$"):
                    var = "$" + var
                a = _num(step.get("from") or step.get("start") or 0, "from")
                b = step.get("to") if step.get("to") is not None else step.get("end")
                b = _num(b if b is not None else a, "to")
                stepv = _num(step.get("step") or step.get("by") or 1, "step")
                if stepv == 0:
                    raise ValueError("for with step 0 never ends")
                body = step.get("body") or step.get("ops") or step.get("do") or []
                n = 0
                i = a
                while (stepv > 0 and i <= b) or (stepv < 0 and i >= b):
                    if len(out_ops) + n > MAX_EXPANSION:
                        raise ValueError(
                            f"for expands past the {MAX_EXPANSION}-op ceiling - "
                            "a RUNAWAY LOOP; lower the range or split the build")
                    vars_[var] = i
                    _expand(body, depth + 1)
                    i += stepv
                    n += 1
            elif cop == "repeat":
                body = step.get("body") or step.get("ops") or step.get("do") or []
                times = _num(step.get("times") or step.get("count") or 1, "times")
                for _ in range(max(0, min(times, MAX_EXPANSION))):
                    _expand(body, depth + 1)
            elif cop == "while":
                cond = str(step.get("cond") or step.get("while") or "").strip()
                body = step.get("body") or step.get("ops") or step.get("do") or []
                guard = 0
                while _truthy(_eval_cond(cond, vars_)):
                    guard += 1
                    if guard > 10000 or len(out_ops) > MAX_EXPANSION:
                        raise ValueError(
                            "while ran past 10000 passes - a RUNAWAY LOOP. The "
                            "body MUST change a variable the condition reads")
                    _expand(body, depth + 1)
            elif cop == "if":
                cond = str(step.get("cond") or step.get("if") or "").strip()
                body = step.get("then") or step.get("body") or []
                other = step.get("else") or []
                if _truthy(_eval_cond(cond, vars_)):
                    _expand(body, depth + 1)
                else:
                    _expand(other, depth + 1)
            else:
                s = _substitute(step)
                out_ops.append(s)

    has_control = any(isinstance(s, dict)
                      and str(s.get("op") or "").strip().lower() in CONTROL_OPS
                      for s in ops_in)
    try:
        if has_control:
            _expand(ops_in)
        else:
            out_ops = [_substitute(s) if isinstance(s, dict) else s for s in ops_in]
    except ValueError as exc:
        return {"ok": False, "error": f"loop expansion failed: {exc}"}

    added = removed = 0
    types = {}
    lo = hi = None
    asset_names = []

    def touch(p):
        nonlocal lo, hi
        lo = list(p) if lo is None else [min(lo[i], p[i]) for i in range(3)]
        hi = list(p) if hi is None else [max(hi[i], p[i]) for i in range(3)]

    for step in out_ops:
        if not isinstance(step, dict):
            continue
        op = str(step.get("op") or "").strip().lower()
        try:
            if op in BLOCK_WRITE_OPS:
                b = step.get("block") or {}
                form = str(b.get("form") or step.get("form") or "cube").lower()
                mat = str(b.get("mat") or step.get("mat") or "stone").lower()
                key = (form, mat)
                yoff = b.get("yoff", step.get("yoff"))
                if yoff not in (None, "") and float(yoff) not in (0, 0.25, 0.5, 0.75):
                    skipped.append(f"SKIPPED {op}: yoff={yoff} is not one of "
                                   "0, 0.25, 0.5, 0.75 (quarter-cell steps)")
                    continue
                if op in ("place", "set"):
                    p = _xyz(step.get("at"))
                    touch(p)
                    added += 1
                    types[key] = types.get(key, 0) + 1
                else:       # fill
                    a = _xyz(step.get("from") or step.get("at"), "from")
                    c = _xyz(step.get("to") or step.get("at"), "to")
                    vol = (abs(c[0] - a[0]) + 1) * (abs(c[1] - a[1]) + 1) \
                        * (abs(c[2] - a[2]) + 1)
                    touch([min(a[i], c[i]) for i in range(3)])
                    touch([max(a[i], c[i]) for i in range(3)])
                    added += vol
                    types[key] = types.get(key, 0) + vol
            elif op in BLOCK_REMOVE_OPS:
                if op == "clear":
                    removed += 0     # unknown without the studio; noted below
                    warnings.append("clear: the offline simulator cannot know "
                                    "how many blocks stand - run against the "
                                    "studio for the exact number")
                elif step.get("from") or (step.get("at") and step.get("to")):
                    a = _xyz(step.get("from") or step.get("at"), "from")
                    c = _xyz(step.get("to") or step.get("at"), "to")
                    vol = (abs(c[0] - a[0]) + 1) * (abs(c[1] - a[1]) + 1) \
                        * (abs(c[2] - a[2]) + 1)
                    touch([min(a[i], c[i]) for i in range(3)])
                    touch([max(a[i], c[i]) for i in range(3)])
                    removed += vol      # the CEILING; only standing blocks count
                    warnings.append("erase: offline counts the BOX, not the "
                                    "blocks actually standing in it")
                else:
                    p = _xyz(step.get("at"))
                    touch(p)
                    removed += 1
            elif op == "asset":
                nm = str(step.get("name") or step.get("asset") or "").strip()
                n_assets += 1
                if nm:
                    asset_names.append(nm)
                if n_assets > asset_cap:
                    return {"ok": False, "error":
                            f"the document places {n_assets} assets - over the "
                            f"{asset_cap}-asset budget (an ASSET SPIKE)"}
                at = step.get("at") or [0, 0, 0]
                try:
                    touch([float(p) for p in at[:3]])
                except (TypeError, ValueError):
                    pass
            elif op == "unasset":
                pass
        except (TypeError, ValueError) as exc:
            skipped.append(f"SKIPPED {op or '?'}: {exc}")

    breakdown = [{"block": m, "form": f, "count": c}
                 for (f, m), c in sorted(types.items(), key=lambda kv: -kv[1])]
    return {
        "ok": True,
        "offline": True,
        "rawOps": len(ops_in),
        "expandedOps": len(out_ops),
        "blocksAdded": added,
        "blocksRemoved": removed,
        "netBlockDelta": added - removed,
        "uniqueBlockTypes": len(types),
        "blockBreakdown": breakdown[:40],
        "assetsPlaced": n_assets,
        "assetNames": sorted(set(asset_names))[:40],
        "bounds": ({"min": lo, "max": hi} if lo is not None else None),
        "warnings": warnings,
        "skipped": skipped,
    }


def _print_report(rep: dict) -> None:
    W = 78
    print("=" * W)
    print("WORLD OPS SELF-CHECK - dry run, nothing was written")
    print("=" * W)
    print(f"  world      : {rep.get('name')}")
    cr = rep.get("compileReport") or {}
    if cr:
        size = (rep.get("world") or {}).get("size") or [0, 0, 0]
        print(f"  canvas     : {size[0]} x {size[1]} x {size[2]}")
        print(f"  ops        : {cr.get('rawOps', 0)} written -> "
              f"{cr.get('expandedOps', 0)} expanded")
        print(f"  blocks     : {cr.get('blocksAdded', 0):,} added · "
              f"{cr.get('blocksRemoved', 0):,} removed · "
              f"{cr.get('netBlockDelta', 0):+,d} net")
        print(f"  varieties  : {cr.get('uniqueBlockTypes', 0)} distinct "
              "block/material form(s)")
        print(f"  assets     : {cr.get('assetsPlaced', 0)} placed "
              f"(budget {cr.get('assetCap', ASSET_BUDGET)})")
        bnd = cr.get("bounds")
        if bnd:
            sz = bnd.get("size") or [0, 0, 0]
            print(f"  bounds     : [{bnd['min'][0]}, {bnd['min'][1]}, {bnd['min'][2]}]"
                  f" .. [{bnd['max'][0]}, {bnd['max'][1]}, {bnd['max'][2]}]"
                  f"  ({sz[0]} x {sz[1]} x {sz[2]} blocks)")
        events = rep.get("events") or []
        if events:
            print(f"  events     : {len(events)} transient cue(s)")
    else:
        sim = rep.get("sim") or {}
        print(f"  mode       : OFFLINE SIMULATION (no studio workspace - asset "
              "names NOT checked)")
        print(f"  ops        : {sim.get('rawOps', 0)} written -> "
              f"{sim.get('expandedOps', 0)} expanded")
        print(f"  blocks     : {sim.get('blocksAdded', 0):,} added (ceiling) · "
              f"{sim.get('blocksRemoved', 0):,} removed (ceiling)")
        print(f"  varieties  : {sim.get('uniqueBlockTypes', 0)} distinct form(s)")
        print(f"  assets     : {sim.get('assetsPlaced', 0)} placed (names "
              "unchecked offline)")
        bnd = sim.get("bounds")
        if bnd:
            print(f"  bounds     : {bnd['min']} .. {bnd['max']}")
    report = rep.get("report") or []
    skipped = [r for r in report if r.startswith("SKIPPED")] + \
        (rep.get("sim") or {}).get("skipped", [])
    print("-" * W)
    if report:
        print("PER-OP REPORT")
        for line in report:
            print(f"  {line}")
    cr_warn = cr.get("warnings") or (rep.get("sim") or {}).get("warnings") or []
    for line in cr_warn:
        print(f"  NOTE {line}")
    if skipped:
        print("-" * W)
        print(f"PROBLEMS: {len(skipped)} op(s) would be SKIPPED - fix these, then re-check")
        for line in skipped:
            print(f"  ! {line}")
    print("-" * W)
    if cr.get("blockBreakdown"):
        print("BLOCK BREAKDOWN - what the build is made of")
        for row in cr.get("blockBreakdown", [])[:24]:
            print(f"  {int(row.get('count', 0) or 0):>8,}  "
                  f"{str(row.get('form', '?')):<14} {row.get('block', '?')}")
        rest = cr.get("blockBreakdown", [])[24:]
        if rest:
            print(f"  ... and {len(rest)} more variety(ies)")
    world = rep.get("world") or {}
    if world.get("blocks"):
        print("-" * W)
        print("TOP-DOWN FOOTPRINT (what the build would look like from above)")
        print(io.StringIO(_footprint(world)).read())
    print("=" * W)
    spikes = rep.get("spikes") or []
    if skipped or spikes:
        problems = []
        if skipped:
            problems.append(f"{len(skipped)} problem op(s)")
        problems += spikes
        print("SELF-CHECK FAILED: " + "; ".join(problems)
              + " - fix them and run this check again.")
    else:
        print("SELF-CHECK CLEAN - every op would run, nothing spikes. Hand the ops over.")
    print("=" * W)


def main() -> int:
    ap = argparse.ArgumentParser(
        description="Dry-run a db.world.ops.v1 document against the real "
                    "studio (or simulate it offline); nothing is written.")
    ap.add_argument("doc", help="path to the json file, '-' for stdin, or a raw json string")
    ap.add_argument("--workspace", default=str(ROOT / "workspace"),
                    help="studio workspace dir (default: <bundle>/workspace - the live library)")
    ap.add_argument("--world", default="", help="override the world name the ops target")
    ap.add_argument("--offline", action="store_true",
                    help="simulate without the studio (asset names are NOT checked)")
    ap.add_argument("--allow-spike", action="store_true",
                    help="accept a deliberate big batch (over 10,000 blocks or "
                         "250 assets) instead of failing the check on it")
    ap.add_argument("--json", action="store_true",
                    help="print the raw report json instead of the readable summary")
    args = ap.parse_args()

    try:
        doc = _load_doc(args.doc)
    except Exception as exc:
        print(f"SELF-CHECK FAILED: the document is not readable json: {exc}")
        return 1
    fmt = doc.get("format")
    if fmt != "db.world.ops.v1":
        print(f"SELF-CHECK FAILED: format is {fmt!r}, expected 'db.world.ops.v1'. "
              "Wrap the ops in the world document shape the world prompt teaches.")
        return 1
    if args.world:
        doc["world"] = args.world

    rep = None
    if not args.offline:
        storage = None
        try:
            storage = _boot_storage(Path(args.workspace))
        except Exception:
            storage = None      # no studio workspace -> offline simulation
        if storage is not None:
            try:
                rep = storage.apply_world_ops(doc, apply=False)   # DRY RUN - nothing saved
            except Exception as exc:
                # The real studio rejected the document outright - a fatal
                # asset error, a runaway loop, a malformed document. That is
                # the answer; report it, never mask it with a simulation.
                print("SELF-CHECK FAILED: the document was rejected before any op ran:")
                print(f"  {exc}")
                return 1
    if rep is None:
        try:
            sim = _simulate_offline(doc)
        except Exception as exc:
            print(f"SELF-CHECK FAILED: {exc}")
            return 1
        if not sim.get("ok"):
            print("SELF-CHECK FAILED: " + sim.get("error", "the document was rejected"))
            return 1
        rep = {"ok": True, "name": doc.get("world") or "untitled world",
               "sim": sim, "report": [], "world": {}}

    # ---- the spike audit: block and asset spikes fail the check -------
    cr = rep.get("compileReport") or (rep.get("sim") or {})
    spikes = []
    blocks_added = int(cr.get("blocksAdded") or 0)
    assets = int(cr.get("assetsPlaced") or 0)
    if blocks_added > BLOCK_CAUTION:
        spikes.append(f"BLOCK SPIKE: {blocks_added:,} blocks would be written "
                      f"(over the {BLOCK_CAUTION:,} caution line) - the studio "
                      "will demand an explicit confirmation before applying")
    if assets > ASSET_BUDGET:
        spikes.append(f"ASSET SPIKE: {assets} asset placements (over the "
                      f"{ASSET_BUDGET}-asset budget)")
    rep["spikes"] = spikes
    skipped = [r for r in (rep.get("report") or []) if r.startswith("SKIPPED")]

    if args.json:
        slim = {k: v for k, v in rep.items() if k in
                ("ok", "name", "changes", "report", "events", "compileReport",
                 "sim", "spikes")}
        slim["worldBlocks"] = len((rep.get("world") or {}).get("blocks") or {})
        print(json.dumps(slim, indent=2))
        return 0 if not skipped and not spikes else 1

    _print_report(rep)
    return 0 if not skipped and not spikes else 1


if __name__ == "__main__":
    sys.exit(main())
