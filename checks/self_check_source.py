#!/usr/bin/env python3
"""SELF-CHECK FOR DESIGN DOCUMENTS - the AI's own verifier, runnable by the
human relay.

Every design document an AI writes can be dry-run through this script before
it is compiled into the studio. Nothing is written to the library: each
document goes through the REAL compiler (the same studio.compile_bridge
the server uses) and the report says, per document:

  - PASS or FAIL, with every error and warning the compiler raised;
  - the detected track (model / prop / texture / structure / flora / sfx);
  - bounds in the document's own units AND in metres (16 vox = 1 m on the
    voxel tracks, 1 block = 1 m in the world);
  - part/bone/layer counts, animation CLIPS by name (2026.12.4-9);
  - the DISTINCT COLOUR SLOTS the document produces, so the next step can
    slotmap real hexes instead of invented ones;
  - the boxmodel lint rules R1-R10 (2026.12.4-9): bone/parent references,
    clip key discipline, units and scale-stacking - the same rules
    studio/boxmodel_lint.py runs on engine .boxmodel.json files, applied
    to the compiled rig;
  - a TOP-DOWN ASCII FOOTPRINT of what the build would look like (a side
    silhouette for flora), so the AI can "see" its own shape without a
    viewport;
  - for SFX banks: every cue with its voice, parameters and duration, and
    the whole bank's runtime.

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

# (2026.12.21-1) the document helpers - diagnostics, colour slots, clips,
# the boxmodel-lint replay, the ASCII footprints, the units line - moved to
# studio/selfcheck.py so THE AI EYES (the /api/selfcheck/run door, the plan
# op, the MCP tool) and this CLI are ONE truth, not two copies that drift.
# The functions below are the same code, imported back.
from studio.selfcheck import (  # noqa: E402  (needs the sys.path above)
    FOOTPRINT_COLS, FOOTPRINT_MAX_ROWS, MAX_DIAG_LINES, MAX_LINT_LINES,
    VOX_PER_METRE, _diags, _hexes, _slots, _clips, _lint_rig, _footprint,
    _units_line,
)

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


# _diags/_hexes/_slots/_clips/_lint_rig/_footprint/_units_line
# are imported from studio/selfcheck.py (see the import above) - moved
# 2026.12.21-1, byte-identical, so the CLI report cannot drift from the
# door the AI drives itself.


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
        # (2026.12.6-4) THE GEOMETRY POLICY, in the self-check too: a model
        # document with shaped primitives will be REFUSED by the paste door,
        # so the AI's own verifier fails it BEFORE the round is wasted.
        try:
            from designbridge import strata_geometry_lint
            from studio.dsl import detect_kind_from_source
            if detect_kind_from_source(src) == "model":
                viol = strata_geometry_lint(src)
                if viol:
                    row["geometryPolicy"] = {
                        "rule": "strata.geometry.v1",
                        "violations": viol[:20],
                        "count": len(viol),
                    }
        except Exception:
            pass
        try:
            res = compile_source(src)
            row.update({
                "kind": res.kind, "status": res.status,
                "errors": res.errors, "warnings": res.warnings,
                "bounds": res.bounds, "struct": res.struct, "anim": res.anim,
                "units": _units_line(res, res.kind),
                "diags": [{"sev": s, "msg": m[:200]}
                          for s, m in _diags(res.doc)[:MAX_DIAG_LINES]],
                "clips": _clips(res.doc, res.kind)[:20],
                "slots": _slots(res.doc, res.kind)[:14],
            })
            lint = _lint_rig(res.doc, res.kind)
            if lint:
                row["lint"] = [{"rule": i.get("rule"), "level": i.get("level"),
                                "where": i.get("where"), "msg": i.get("msg")}
                               for i in lint[:MAX_LINT_LINES]]
                row["lintErrors"] = sum(1 for i in lint if i.get("level") == "error")
            fp = _footprint(res.doc, res.kind)
            if fp:
                row["footprint"] = fp
        except Exception as exc:
            row.update({"kind": track_hint or "?", "status": "FAIL",
                        "errors": 1, "warnings": 0,
                        "diags": [{"sev": "error", "msg": f"{type(exc).__name__}: {exc}"}],
                        "slots": [], "clips": []})
        results.append(row)

    failed = sum(1 for r in results
                 if r["status"] != "PASS" or r.get("geometryPolicy"))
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
        print(f"       bounds {r.get('units', '-')}")
        print(f"       {r.get('struct', '-')} · {r.get('anim', '-')}"
              f" · {r.get('errors', 0)} error(s), {r.get('warnings', 0)} warning(s)")
        clips = r.get("clips") or []
        if clips:
            line = ", ".join(clips[:8])
            print(f"       clips: {line}" + (f" (+{len(clips) - 8} more)" if len(clips) > 8 else ""))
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
        gp = r.get("geometryPolicy")
        if gp:
            print(f"       POLICY {gp['rule']}: {gp['count']} non-box primitive(s) -"
                  " the model door REFUSES this document")
            for v in gp["violations"][:6]:
                print(f"         line {v['no']}: {v['text'][:60]}")
            print("         round masses are STEPPED BOX PROFILES (2-4 boxes of")
            print("         decreasing size) - rewrite and re-check")
        lint = r.get("lint") or []
        if lint:
            print(f"       boxmodel lint R1-R10: "
                  f"{r.get('lintErrors', 0)} error(s), "
                  f"{len(lint) - r.get('lintErrors', 0)} warning(s)")
            for i in lint[:MAX_LINT_LINES]:
                print(f"       {i['rule']:>4} {i['level'].upper():5} "
                      f"[{i.get('where', '?')}] {i['msg']}")
        fp = r.get("footprint")
        if fp:
            print("       TOP-DOWN FOOTPRINT" if r.get("kind") != "flora"
                  else "       SIDE SILHOUETTE")
            print(io.StringIO(fp).read())
        print("-" * W)
    print("SELF-CHECK " + ("CLEAN - every document compiles. Hand them over."
                           if failed == 0 else
                           f"FOUND {failed} problem(s) - fix them and run this check again."))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
