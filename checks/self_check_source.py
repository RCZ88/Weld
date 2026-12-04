#!/usr/bin/env python3
"""SELF-CHECK FOR DESIGN DOCUMENTS - the AI's own verifier, runnable by the
human relay.

Every design document an AI writes (a model, a prop, a texture, a structure)
can be dry-run through this script before it is compiled into the studio.
Nothing is written to the library: each document goes through the REAL
compiler (the same studio.compile_bridge the server uses) and the report
says, per document:

  - PASS or FAIL, with every error and warning the compiler raised;
  - the detected track (model / prop / texture / structure);
  - bounds, part/bone/layer counts, animation clips - the geometry facts;
  - the DISTINCT COLOUR SLOTS the document produces, so the next step can
    slotmap real hexes instead of invented ones;
  - a TOP-DOWN ASCII FOOTPRINT of what the build would look like, so the
    AI can "see" its own shape without a viewport.

It accepts every shape an AI reply comes in:

  python checks/self_check_source.py reply.txt          # raw documents
  python checks/self_check_source.py reply.json         # a plan / sources file
  cat reply.txt | python checks/self_check_source.py -  # from a pipe
  python checks/self_check_source.py reply.json --json  # machine output

  - one raw document (or several separated by lines of ``` fences);
  - {"format": "db.source.check.v1", "sources": [{"name", "track"?, "source"}]};
  - a strata.plan.v2 / runbook: every "compile" step's source is checked;
  - {"source": "..."} - a single document.

Exit code: 0 = every document compiles clean; 1 = at least one FAIL or the
input could not be read. The AI should fix and re-check.

The plan prompt teaches this script: an AI that just wrote design documents
says "run checks/self_check_source.py on my reply and paste the report back".
"""

import argparse
import io
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

FOOTPRINT_COLS = 96
FOOTPRINT_MAX_ROWS = 44
MAX_DIAG_LINES = 12

FENCE_RE = re.compile(r"```[a-zA-Z0-9]*\s*\n(.*?)```", re.S)


def _load_input(arg: str):
    """Read the input and return a list of (name, track_hint, source).

    Accepts: a raw document, a fenced block or many in one file, the
    db.source.check.v1 shape, a plan/runbook (compile steps), or a single
    {"source": ...} object.
    """
    if arg == "-":
        raw = sys.stdin.read()
    elif arg.lstrip().startswith("{"):
        raw = arg
    else:
        try:
            p = Path(arg)
            raw = p.read_text(encoding="utf-8") if p.is_file() else arg
        except (OSError, ValueError):
            raw = arg                       # a raw document, not a path

    txt = raw.strip()
    # 1) try JSON first (a plan, a sources file, or a single object)
    if txt.startswith("{") or txt.startswith("["):
        candidate = txt
        if not candidate.lstrip().startswith(("{", "[")) or candidate.count("{") != candidate.count("}"):
            start, end = txt.find("{"), txt.rfind("}")
            if start >= 0 and end > start:
                candidate = txt[start:end + 1]
        try:
            doc = json.loads(candidate)
            return _from_json(doc)
        except Exception:
            pass
    # 2) fenced blocks: each fence is one document
    fences = FENCE_RE.findall(txt)
    if fences:
        return [(f"fenced doc {i + 1}", "", f.strip())
                for i, f in enumerate(fences) if f.strip()]
    # 3) the whole file is one document
    if txt:
        return [("document", "", txt)]
    raise ValueError("nothing to check - the input is empty")


def _from_json(doc):
    out = []
    if isinstance(doc, dict):
        fmt = str(doc.get("format") or "")
        srcs = doc.get("sources")
        if isinstance(srcs, list) and srcs:
            for i, s in enumerate(srcs):
                if isinstance(s, dict) and str(s.get("source") or "").strip():
                    out.append((str(s.get("name") or f"source {i + 1}"),
                                str(s.get("track") or s.get("kind") or ""),
                                str(s["source"])))
            if out:
                return out
        steps = doc.get("steps")
        if isinstance(steps, list):
            n = 0
            for s in steps:
                if isinstance(s, dict) and str(s.get("op") or "").lower() == "compile":
                    n += 1
                    body = str(s.get("source") or "").strip()
                    if body:
                        out.append((str(s.get("asset") or f"compile step {n}"),
                                    str(s.get("track") or ""), body))
            if out:
                return out
        if isinstance(doc.get("ops"), list):          # a world doc: nothing here
            raise ValueError("this is a WORLD ops document - run "
                             "checks/self_check_world.py on it instead")
        if str(doc.get("source") or "").strip():
            return [(str(doc.get("name") or "document"),
                     str(doc.get("track") or doc.get("kind") or ""),
                     str(doc["source"]))]
        raise ValueError("no design document found in the json - expected "
                         'sources[], a plan with compile steps, or {"source": ...}')
    raise ValueError("the json was not an object")


def _diags(doc) -> list:
    """(severity, text) lines from either diagnostic shape."""
    lines = []
    for d in (getattr(doc, "diags", []) or []):
        if isinstance(d, tuple):
            sev, msg = str(d[0]), d[2] if len(d) > 2 else (d[1] if len(d) > 1 else d)
        else:
            sev, msg = str(getattr(d, "sev", "")), getattr(d, "msg", "") or str(d)
        lines.append((sev.lower(), str(msg)))
    for e in (getattr(doc, "errors", []) or []):
        lines.append(("error", str(e)))
    seen, out = set(), []
    for sev, msg in lines:
        k = (sev, msg)
        if k not in seen:
            seen.add(k)
            out.append((sev, msg))
    return out


def _hexes(color) -> str:
    """A colour spec as a readable hex (or the raw spec if not a colour)."""
    if color is None:
        return ""
    if isinstance(color, str):
        c = color.strip()
        return c.upper() if c.startswith("#") else c
    if isinstance(color, (list, tuple)) and len(color) >= 3:
        try:
            return "#%02X%02X%02X" % tuple(int(round(float(c) * 255 if float(c) <= 1 else float(c)))
                                           for c in color[:3])
        except Exception:
            return ""
    return str(color)


def _slots(doc, kind) -> list:
    """Distinct colour specs of a compiled document, most used first."""
    counts = {}

    def bump(c):
        hx = _hexes(c)
        if not hx or hx.startswith("<") or hx in ("none", "-"):
            return
        e = counts.setdefault(hx, {"hex": hx, "count": 0})
        e["count"] += 1

    if kind == "model":
        bones = getattr(doc, "bones", None)
        bones = bones.values() if isinstance(bones, dict) else (bones or [])
        for b in bones:
            for bx in (getattr(b, "boxes", None) or []):
                bump(getattr(bx, "colorspec", None) or getattr(bx, "color", None))
    elif kind == "prop":
        solids = getattr(doc, "solids", None) or getattr(doc, "parts", None) or []
        solids = solids.values() if isinstance(solids, dict) else solids
        for s in solids:
            bump(getattr(s, "colorspec", None) or getattr(s, "color", None))
    elif kind == "flora":
        try:
            import florabridge as fb
            issues, _c = fb.validate(doc)
            seen = set()
            for sev, msg, _f in issues:
                if sev == "error" and msg not in seen:
                    out.append("GEOM " + msg[:60])
                    seen.add(msg)
        except Exception as e:
            out.append(f"flora check failed: {e}")
    elif kind == "structure":
        mats = getattr(doc, "materials", None) or {}
        for alias, m in mats.items():
            hx = _hexes((m or {}).get("color"))
            if hx:
                counts.setdefault(hx, {"hex": hx, "count": 0,
                                       "where": [str(alias)]})
    rows = sorted(counts.values(), key=lambda e: -e["count"])
    for r in rows:
        r.setdefault("where", [])
    return rows


def _footprint(doc, kind) -> str:
    """Top-down ASCII: the TOP box/cell per x-z column, its colour initial."""
    top = {}
    chars = {}
    pool = "ODGSRBTKCMLPAWNVUEIYHFXQZJ23456789ABCDEFGHJKLMNPQRSTUVWXYZ"

    def assign(hx):
        if hx in chars:
            return chars[hx]
        base = hx.lstrip("#")[:1].upper()
        used = set(chars.values())
        ch = base if (base in pool and base not in used) else next(
            (c for c in pool if c not in used), "?")
        chars[hx] = ch
        return ch

    if kind == "model":
        bones = getattr(doc, "bones", None)
        bones = bones.values() if isinstance(bones, dict) else (bones or [])
        pts = []
        for b in bones:
            for bx in (getattr(b, "boxes", None) or []):
                lo, hi = getattr(bx, "lo", None), getattr(bx, "hi", None)
                if not lo or not hi or len(lo) != 3 or len(hi) != 3:
                    continue
                pts.append((lo, hi, _hexes(getattr(bx, "colorspec", None)
                                           or getattr(bx, "color", None))))
        if not pts:
            return ""
        for lo, hi, hx in pts:
            for x in range(int(lo[0]), int(hi[0])):
                for z in range(int(lo[2]), int(hi[2])):
                    if (x, z) not in top or hi[1] > top[(x, z)][0]:
                        top[(x, z)] = (hi[1], hx or "#")
        unit = 1
    elif kind == "flora":
        try:
            import florabridge as fb
            issues, _c = fb.validate(doc)
            seen = set()
            for sev, msg, _f in issues:
                if sev == "error" and msg not in seen:
                    out.append("GEOM " + msg[:60])
                    seen.add(msg)
        except Exception as e:
            out.append(f"flora check failed: {e}")
    elif kind == "flora":
        try:
            import florabridge as fb
            tris = fb.build(doc)
            lines = fb.ascii_side(doc, tris, width, 18)
            out.extend(lines)
        except Exception as e:
            out.append(f"(flora footprint failed: {e})")
    elif kind == "structure":
        cells = getattr(doc, "cells", None) or {}
        mats = getattr(doc, "materials", None) or {}
        id2hx = {}
        for alias, m in (mats or {}).items():
            id2hx[(m or {}).get("id")] = _hexes((m or {}).get("color")) or str(alias)
        for (x, y, z), c in cells.items():
            hx = id2hx.get(c.mat, "?")
            if (x, z) not in top or y > top[(x, z)][0]:
                top[(x, z)] = (y, hx)
        unit = 1
    else:
        return ""
    if not top:
        return ""
    xs = [p[0] for p in top]
    zs = [p[1] for p in top]
    span_x = max(xs) - min(xs) + 1
    span_z = max(zs) - min(zs) + 1
    step = max(1, -(-span_x // FOOTPRINT_COLS))
    row_step = max(step, -(-span_z // FOOTPRINT_MAX_ROWS))
    lines = []
    z0 = min(zs)
    while z0 <= max(zs):
        row = []
        x0 = min(xs)
        while x0 <= max(xs):
            best = None
            for dx in range(row_step):
                for dz in range(row_step):
                    hit = top.get((x0 + dx, z0 + dz))
                    if hit and (best is None or hit[0] > best[0]):
                        best = hit
            row.append(chars.get(best[1], assign(best[1])) if best else ".")
            x0 += row_step
        lines.append("".join(row))
        z0 += row_step
    out = "\n".join(lines[:FOOTPRINT_MAX_ROWS])
    legend = ", ".join(f"{ch}={hx}" for hx, ch in chars.items())
    if legend:
        out += f"\n  legend: {legend}"
    out += (f"\n  (each character = {row_step} x {row_step} units, top surface"
            f" shown; footprint {span_x} x {span_z} units)")
    return out


def main() -> int:
    ap = argparse.ArgumentParser(
        description="Dry-run design documents through the real compiler; nothing is saved.")
    ap.add_argument("doc", help="path to the reply/document file, '-' for stdin, or a raw string")
    ap.add_argument("--json", action="store_true", help="print the raw report json")
    args = ap.parse_args()

    try:
        docs = _load_input(args.doc)
    except Exception as exc:
        print(f"SELF-CHECK FAILED: {exc}")
        return 1
    if not docs:
        print("SELF-CHECK FAILED: no design document found in the input.")
        return 1

    try:
        from studio.compile_bridge import compile_source
    except Exception as exc:
        print(f"SELF-CHECK FAILED: the compiler could not be loaded: {exc}")
        return 1

    results = []
    for name, track_hint, src in docs:
        row = {"name": name, "chars": len(src)}
        try:
            res = compile_source(src)
            row.update({
                "kind": res.kind, "status": res.status,
                "errors": res.errors, "warnings": res.warnings,
                "bounds": res.bounds, "struct": res.struct, "anim": res.anim,
                "diags": [{"sev": s, "msg": m[:200]}
                          for s, m in _diags(res.doc)[:MAX_DIAG_LINES]],
                "slots": _slots(res.doc, res.kind)[:14],
            })
            fp = _footprint(res.doc, res.kind)
            if fp:
                row["footprint"] = fp
        except Exception as exc:
            row.update({"kind": track_hint or "?", "status": "FAIL",
                        "errors": 1, "warnings": 0,
                        "diags": [{"sev": "error", "msg": f"{type(exc).__name__}: {exc}"}],
                        "slots": []})
        results.append(row)

    failed = sum(1 for r in results if r["status"] != "PASS")
    passed = len(results) - failed

    if args.json:
        print(json.dumps({"ok": failed == 0, "checked": len(results),
                          "passed": passed, "failed": failed,
                          "results": results}, indent=2))
        return 0 if failed == 0 else 1

    W = 78
    print("=" * W)
    print("SOURCE SELF-CHECK - dry run through the real compiler, nothing was saved")
    print("=" * W)
    print(f"  documents : {len(results)}  ({passed} pass, {failed} fail)")
    print("-" * W)
    for r in results:
        mark = "PASS" if r["status"] == "PASS" else "FAIL"
        tone = "" if r["status"] == "PASS" else "  <-- FIX THIS ONE"
        print(f"[{mark}] {r['name']}  ({r.get('kind', '?')}, {r['chars']} chars){tone}")
        print(f"       bounds {r.get('bounds', '-')} · {r.get('struct', '-')} · {r.get('anim', '-')}"
              f" · {r.get('errors', 0)} error(s), {r.get('warnings', 0)} warning(s)")
        slots = r.get("slots") or []
        if slots:
            line = ", ".join(f"{s['hex']}" + (f" x{s['count']}" if s["count"] > 1 else "")
                             for s in slots[:10])
            print(f"       colour slots: {line}"
                  + (f" (+{len(slots) - 10} more)" if len(slots) > 10 else ""))
        for d in (r.get("diags") or [])[:MAX_DIAG_LINES]:
            print(f"       {d['sev'].upper():5} {d['msg']}")
        if len(r.get("diags") or []) > MAX_DIAG_LINES:
            print(f"       ... and {len(r['diags']) - MAX_DIAG_LINES} more diagnostics")
        fp = r.get("footprint")
        if fp:
            print("       TOP-DOWN FOOTPRINT")
            print(io.StringIO(fp).read())
        print("-" * W)
    print("SELF-CHECK " + ("CLEAN - every document compiles. Hand them over."
                           if failed == 0 else
                           f"FOUND {failed} problem(s) - fix them and run this check again."))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
