"""BATCH RESIZE - one factor across many documents, filed as revisions.

"a feature to resize certain stuff so that is a smaller thing, so batch
resizings." The operator ticks twelve assets, says 0.75, and every one of
them comes back 25% smaller - as each asset's NEXT REVISION, so the
history shows what happened and the previous size is one checkout away.

The transform works on the DSL TEXT, not on a parsed tree, on purpose:
the text is what the next AI round will be handed, so the numbers the
operator and the AI reason about are the numbers that actually change.
Only GEOMETRY changes:

  - every from=(...) to=(...) pivot=(...) at=(...) offset=(...) pos=(...)
    tuple is scaled component by component (models, props, structures);
  - on primitive lines (cyl, tube, dome, sphere, cone, pyramid, wedge,
    hexagon, ngon, prism) the size scalars r, h, r2, hole, w, d scale too;
  - on structure lines, bare positional tuples like room (0,0,0) (15,5,15)
    and size=(16,8,16) scale, and the spacing scalars every= / height=.

Colours, times (t=), angles (rot=, spin=, tilt=), counts (n=, count=,
every clip and event field) are left exactly as they were. The compiler
then judges the result: a scaled document that no longer compiles is
filed as a FAILING revision and said so - never silently dropped.
"""

from __future__ import annotations

import math
import re

# The tuple keys that carry positions/dimensions in every track's DSL.
_TUPLE_KEYS = ("from", "to", "pivot", "at", "offset", "pos", "size")
# Primitive statements whose scalars are lengths (not angles or counts).
_PRIM_HEADS = {"cyl", "tube", "dome", "sphere", "cone", "pyramid",
               "wedge", "hexagon", "ngon", "prism"}
_PRIM_SCALARS = {"r", "h", "r2", "hole", "w", "d"}
# Structure spacing scalars: distances in blocks, so a uniform resize
# must carry them or a colonnade's posts drift out of alignment.
_STRUCT_HEADS = {"colonnade", "stairs", "fence", "wall", "room", "fill",
                 "zone", "place", "door", "window", "collapse", "rubble",
                 "damage", "clear", "arch", "beam"}
_STRUCT_SCALARS = {"every", "height", "width", "depth", "rise", "run"}

_TUPLE_RE = re.compile(
    r"(?P<key>" + "|".join(_TUPLE_KEYS) + r")\s*=\s*\(\s*"
    r"(?P<nums>[-+0-9.eE,\s]+?)\s*\)")
_NUM_RE = re.compile(r"^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$")
_PRIM_LINE_RE = re.compile(r"^\s*(?P<head>[a-z_]+)\b")
_KEYVAL_RE = re.compile(r"\b(?P<key>[a-zA-Z_][a-zA-Z_0-9]*)\s*=\s*"
                        r"(?P<val>[-+]?\d+\.?\d*|\.\d+)")
_BARE_TUPLE_RE = re.compile(r"(?<![\w=.])\(\s*(?P<nums>[-+0-9.eE,\s]+?)\s*\)")


def _round(v: float) -> float:
    """Half-up to 2 decimals, and to int when it is one (from=(0,0,0) stays
    readable; from=(1.333333,..) does not)."""
    r = round(v + 1e-9, 2)
    if r == int(r):
        return int(r)
    return r


def _scale_nums(nums: str, f: float) -> str:
    parts = [p.strip() for p in nums.split(",")]
    out = []
    for p in parts:
        if not _NUM_RE.match(p):
            out.append(p)          # not a plain number - leave verbatim
            continue
        out.append(str(_round(float(p) * f)))
    return ",".join(out)


def rescale_source(dsl: str, factor: float) -> str:
    """One document's DSL, every geometry number multiplied by factor."""
    if not dsl:
        return dsl
    f = float(factor)
    if not (0.05 <= f <= 20.0):
        raise ValueError(f"resize factor {f} is outside 0.05..20")
    out_lines = []
    for line in dsl.splitlines():
        head_m = _PRIM_LINE_RE.match(line)
        head = (head_m.group("head") if head_m else "").lower()
        comment = ""
        body = line
        # keep trailing comments verbatim (they are prose, not geometry)
        h = line.find("#")
        if h >= 0 and not line.lstrip().startswith("#"):
            body, comment = line[:h], line[h:]

        def tup(m: "re.Match") -> str:
            return f"{m.group('key')}=({_scale_nums(m.group('nums'), f)})"

        body = _TUPLE_RE.sub(tup, body)

        if head in _PRIM_HEADS:
            scalars = _PRIM_SCALARS
        elif head in _STRUCT_HEADS or head.startswith("structure"):
            scalars = _STRUCT_SCALARS
        else:
            scalars = set()

        if scalars:
            def kv(m: "re.Match") -> str:
                if m.group("key") in scalars:
                    return f"{m.group('key')}={_round(float(m.group('val')) * f)}"
                return m.group(0)
            body = _KEYVAL_RE.sub(kv, body)

        if head in _STRUCT_HEADS or head.startswith("structure"):
            # bare positional tuples: room (0,0,0) (15,5,15) / stairs (4,1,20)
            def bare(m: "re.Match") -> str:
                nums = m.group("nums")
                parts = [p.strip() for p in nums.split(",")]
                if len(parts) in (2, 3) and all(_NUM_RE.match(p) for p in parts):
                    return "(" + _scale_nums(nums, f) + ")"
                return m.group(0)
            body = _BARE_TUPLE_RE.sub(bare, body)

        out_lines.append(body + comment)
    return "\n".join(out_lines)


def _doc_height(dsl: str) -> float | None:
    """The compiled document's Y extent, for target= resizing. The stored
    bounds read "WxHxD px" - the middle number is the height."""
    from studio.compile_bridge import compile_source
    res = compile_source(dsl)
    if not res.ok:
        return None
    m = re.match(r"\s*([0-9.]+)\s*x\s*([0-9.]+)\s*x\s*([0-9.]+)",
                 str(getattr(res, "bounds", "") or ""))
    if not m:
        return None
    try:
        return float(m.group(2))
    except (TypeError, ValueError):
        return None


class ResizeMixin:
    """storage.resize_documents({ids, factor | targetHeight, note?})"""

    def resize_documents(self, body: dict) -> dict:
        ids = body.get("ids") or []
        if isinstance(ids, str):
            ids = [ids]
        ids = [str(i).strip() for i in ids if str(i).strip()][:200]
        if not ids:
            raise ValueError("resize needs ids (the assets to scale)")
        factor = body.get("factor")
        target = body.get("targetHeight") or body.get("target")
        note = (body.get("note") or "").strip()
        if factor is None and target is None:
            raise ValueError('resize needs "factor" (e.g. 1.25) or '
                             '"targetHeight" (voxels, e.g. 32)')
        results = []
        touched = []
        # ONE resize batch, ONE undo step (2026.12.5-2): the takes below are
        # suppressed (they would each journal); the composite entry at the
        # end rolls the WHOLE batch back with one Ctrl+Z.
        new_commits = []
        self._journal_suppress = True
        for pid in ids:
            proj = (self._project_index() or {}).get(pid)
            if not proj:
                results.append({"id": pid, "name": pid, "ok": False,
                                "error": "no such asset"})
                continue
            head = (proj.get("headCommitId") and None)
            # the head revision's dsl + tag
            try:
                with self._connect() as conn:
                    row = conn.execute(
                        "SELECT id, dsl, tag FROM commits WHERE project_id=? "
                        "ORDER BY seq DESC LIMIT 1", (pid,)).fetchone()
                if not row or not (row["dsl"] or "").strip():
                    results.append({"id": pid, "name": proj.get("name"),
                                    "ok": False,
                                    "error": "no revision to scale"})
                    continue
                dsl, tag = row["dsl"], row["tag"]
                f = float(factor) if factor is not None else None
                if f is None:
                    h = _doc_height(dsl)
                    if not h:
                        results.append({"id": pid, "name": proj.get("name"),
                                        "ok": False,
                                        "error": "does not compile, so its "
                                                 "height cannot be measured"})
                        continue
                    if h <= 0:
                        results.append({"id": pid, "name": proj.get("name"),
                                        "ok": False,
                                        "error": "height is 0"})
                        continue
                    f = float(target) / h
                if not (0.05 <= f <= 20.0):
                    results.append({"id": pid, "name": proj.get("name"),
                                    "ok": False,
                                    "error": f"factor {round(f, 3)} is outside "
                                             "0.05..20"})
                    continue
                scaled = rescale_source(dsl, f)
                boot_one = self.compile_and_save({
                    "projectId": pid,
                    "rawAiResponse": scaled,
                    "userPrompt": note or "batch resize",
                    "mode": "edit",
                    "note": note or f"resized x{round(f, 3)} (batch resize)",
                    # re-files EXISTING geometry scaled - not an authoring
                    # door, so the strata geometry gate stays open
                    "geometryGate": False,
                })
                # compile_and_save answers with the full bootstrap; the new
                # head is the last commit of this asset's row.
                proj = (boot_one.get("projects") or {}).get(pid) or {}
                commits = proj.get("commits") or []
                head = commits[-1] if commits else {}
                okc = head.get("status") == "PASS"
                results.append({"id": pid, "name": proj.get("name"),
                                "ok": okc, "tag": head.get("tag"),
                                "commitId": head.get("id") or "",
                                "factor": round(f, 3),
                                "error": None if okc else
                                f"{head.get('errors')} error(s) after scaling - "
                                "filed as a failing revision"})
                touched.append(pid)
                if head and head.get("id"):
                    new_commits.append({"projectId": pid, "commitId": head["id"]})
            except Exception as exc:
                results.append({"id": pid, "name": (proj or {}).get("name"),
                                "ok": False, "error": str(exc)})
        self._journal_suppress = False
        if new_commits:
            try:
                names = ", ".join((r.get("name") or r["id"]) for r in results[:4])
                self.journal("resize",
                             f"resize {len(touched)} asset(s): {names}"
                             + (f", +{len(touched) - 4} more" if len(touched) > 4 else ""),
                             {"op": "drop_commits", "list": new_commits},
                             {"op": "reapply_resize", "body": dict(body)})
            except Exception:
                pass
        boot = self.get_bootstrap_state(full_ids=touched) \
            if hasattr(self, "get_bootstrap_state") else {}
        boot["resize"] = results
        boot["ok"] = all(r.get("ok") for r in results) if results else False
        return boot
