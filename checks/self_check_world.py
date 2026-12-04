#!/usr/bin/env python3
"""SELF-CHECK FOR WORLD OPS - the AI's own verifier, runnable by the human.

Every world document an AI writes can be dry-run through this script before
it is applied for real. Nothing is written: the document is validated against
the REAL studio (the same storage the server uses), and the report says:

  - every op, what it changes, and every op that was SKIPPED and why;
  - control ops (let / for / while / if / repeat) expanded and counted -
    a runaway loop is caught here instead of in the studio;
  - unknown asset names, out-of-bounds cells, undeclared materials;
  - totals: blocks, assets, groups, materials, canvas;
  - a top-down FOOTPRINT of what the world would look like (an ASCII map,
    downsampled), so the AI can "see" its own build without a viewport.

Usage (from the bundle root, the folder that holds studio_server.py):
    python checks/self_check_world.py world_ops.json
    python checks/self_check_world.py world_ops.json --world "riverside camp"
    cat reply.json | python checks/self_check_world.py -
    python checks/self_check_world.py world_ops.json --json     # machine output

Exit code: 0 = every op would run clean; 1 = at least one op would be
skipped or the document is malformed. The AI should fix and re-check.

The world prompt teaches this script: an AI that just built something big,
looped, or was asked to self-check says "run checks/self_check_world.py on
my file and paste the report back".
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
    top = {}
    for key, cell in blocks.items():
        try:
            x, y, z = [int(p) for p in key.split(",")]
        except ValueError:
            continue
        cur = top.get((x, z))
        if cur is None or y > cur[0]:
            top[(x, z)] = (y, cell)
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


def main() -> int:
    ap = argparse.ArgumentParser(description="Dry-run a db.world.ops.v1 document against the real studio; nothing is written.")
    ap.add_argument("doc", help="path to the json file, '-' for stdin, or a raw json string")
    ap.add_argument("--workspace", default=str(ROOT / "workspace"),
                    help="studio workspace dir (default: <bundle>/workspace - the live library)")
    ap.add_argument("--world", default="", help="override the world name the ops target")
    ap.add_argument("--json", action="store_true", help="print the raw report json instead of the readable summary")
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

    try:
        storage = _boot_storage(Path(args.workspace))
    except Exception as exc:
        print(f"SELF-CHECK FAILED: could not open the studio at {args.workspace}: {exc}")
        return 1

    try:
        rep = storage.apply_world_ops(doc, apply=False)   # DRY RUN - nothing saved
    except Exception as exc:
        print(f"SELF-CHECK FAILED: the document was rejected before any op ran:\n  {exc}")
        return 1

    if args.json:
        slim = {k: v for k, v in rep.items() if k in
                ("ok", "name", "changes", "report", "events")}
        slim["worldBlocks"] = len(rep.get("world", {}).get("blocks") or {})
        print(json.dumps(slim, indent=2))
        return 0 if not any(r.startswith("SKIPPED") for r in rep.get("report", [])) else 1

    world = rep.get("world") or {}
    report = rep.get("report") or []
    skipped = [r for r in report if r.startswith("SKIPPED")]
    blocks = world.get("blocks") or {}
    assets = world.get("assets") or []
    groups = world.get("groups") or {}
    anims = world.get("anims") or {}
    size = world.get("size") or [0, 0, 0]

    W = 78
    print("=" * W)
    print("WORLD OPS SELF-CHECK - dry run, nothing was written")
    print("=" * W)
    print(f"  world      : {rep.get('name')}")
    print(f"  canvas     : {size[0]} x {size[1]} x {size[2]}")
    print(f"  changes    : {rep.get('changes', 0)} op change(s) would apply")
    print(f"  result     : {len(blocks):,} block(s), {len(assets)} asset(s) standing, "
          f"{len(groups)} group(s) ({len(anims)} moving), {len(world.get('materials') or {})} material(s)")
    print(f"  events     : {len(rep.get('events') or [])} transient cue(s) (sfx/vfx/projectile/camera)")
    print("-" * W)
    print("PER-OP REPORT")
    for line in report:
        print(f"  {line}")
    if skipped:
        print("-" * W)
        print(f"PROBLEMS: {len(skipped)} op(s) would be SKIPPED - fix these, then re-check")
        for line in skipped:
            print(f"  ! {line}")
    print("-" * W)
    print("TOP-DOWN FOOTPRINT (what the build would look like from above)")
    print(io.StringIO(_footprint(world)).read())
    print("=" * W)
    print("SELF-CHECK " + ("CLEAN - every op would run. Hand the ops over."
                           if not skipped else
                           f"FOUND {len(skipped)} problem(s) - fix them and run this check again."))
    return 0 if not skipped else 1


if __name__ == "__main__":
    sys.exit(main())
