"""THE AI EYES - strata.selfcheck.v1 (2026.12.21-1)

"make sure that an AI has ALL THE ACCESS... INTO 'SEEING' and most
importantly UNDERSTANDING what they have built... so that they can do
it without doing it blindly. Like, be able to review their own design
and see if everything works properly, and run certain different tests
to measure the success."

Until this round the studio's self-checks were CLI scripts the OPERATOR
had to run and paste back ("the AI's own verifier, runnable by the human
relay"), the SEEING was ASCII-only, and no door - HTTP, plan op, or MCP -
let the AI ask for any of it itself. This module is the check the AI can
now run, in-process, on demand, over:

  - one asset (name or id), a list of assets, a whole folder, or
    raw source documents that are not saved anywhere yet;
  - every answer carries, per target:

      measures  the real numbers: bounds in voxels AND metres, part and
                triangle counts, distinct colour slots, clips by name;
      tests[]   named PASS/WARN/FAIL/SKIP rows with the evidence in the
                detail - compiles, the geometry policy, boxmodel lint
                R1-R10, size-vs-scope, slots bound, required clips,
                fx/sfx wiring, bank policy - the studio's own rules,
                not new ones invented here;
      seeing    the eyes: a rendered turnaround (PNG bytes on
                /api/eyes/<pid>/<cid>), render metrics measured off the
                actual raster (coverage, palette histogram, mirror
                symmetry), the top-down ASCII footprint, and - for
                banks - the kinematic telemetry (peak particles, max
                radius, dBFS, envelope).

The same JSON is served three ways: POST /api/selfcheck/run, the plan
op {"op":"selfcheck"} (a READ op - it runs identically in preview and
apply), and the MCP tool selfcheck. An AI with eyes opens the PNG; an
AI without them reads the metrics and the footprint. Nobody works
blind.

The shared document helpers (diagnostics, colour slots, clips, lint
replay, footprints, units) live HERE now - checks/self_check_source.py
imports them back so the CLI and this module are one truth, not two
copies that drift.
"""

from __future__ import annotations

import io
import re
import tempfile
import os

VOX_PER_METRE = 16          # 16 voxels = 1 metre = 1 block, everywhere
FOOTPRINT_COLS = 96
FOOTPRINT_MAX_ROWS = 44
MAX_DIAG_LINES = 12
MAX_LINT_LINES = 10

# (2026.12.23-6) THE SCALE TABLES - one source with the prompts, in
# studio/styles.py beside the budget tables. styles.py is part of the
# byte-copied self-check bundle closure (tools/build_selfcheck_bundle.py
# lists it since 2026.12.23-6); the import stays defensive so a future
# closure miss SKIPs the scale row honestly instead of crashing.
try:
    from studio.styles import (KIND_SIZES, KIND_PATTERNS, CANONICAL_ANCHORS,
                               SCALE_REV, bounds_metres, extract_brief_metres,
                               match_scale_kind)
except Exception:
    KIND_SIZES = KIND_PATTERNS = CANONICAL_ANCHORS = None
    SCALE_REV = ""
    bounds_metres = extract_brief_metres = match_scale_kind = None

FENCE_RE = re.compile(r"```[a-zA-Z0-9]*\s*\n(.*?)```", re.S)
SELF_CHECK_FORMAT = "strata.selfcheck.v1"

# The turnaround angles. yaw/pitch are the software renderer's own
# parameters (designbridge.render_mesh_png), so every angle is the same
# render the viewport thumbnails use - not a new renderer to trust.
ANGLE_VIEWS = {
    "iso": (35.0, 22.0),
    "front": (0.0, 6.0),
    "side": (90.0, 6.0),
    "back": (180.0, 6.0),
    "top": (0.0, 78.0),
}
DEFAULT_ANGLES = ("iso", "front", "side", "top")
_SHEET_BG = (28, 30, 36, 255)


# ---------------------------------------------------------------- helpers
# (moved verbatim from checks/self_check_source.py - that script imports
# these back; the CLI's printed report is unchanged)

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
    elif kind == "structure":
        mats = getattr(doc, "materials", None) or {}
        for alias, m in mats.items():
            hx = _hexes((m or {}).get("color"))
            if hx:
                counts.setdefault(hx, {"hex": hx, "count": 0,
                                       "where": [str(alias)]})
    elif kind == "flora":
        mats = getattr(doc, "materials", None) or {}
        if isinstance(mats, dict):
            for m in mats.values():
                hx = _hexes((m or {}).get("color") if isinstance(m, dict) else m)
                if hx:
                    e = counts.setdefault(hx, {"hex": hx, "count": 0})
                    e["count"] += 1
    elif kind == "sfx":
        sfx = getattr(doc, "sfx", None) or {}
        if isinstance(sfx, dict):
            for cue in sfx.values():
                v = (cue.params or {}) if hasattr(cue, "params") else {}
                hx = _hexes(v.get("color")) if isinstance(v, dict) else ""
                if hx:
                    counts.setdefault(hx, {"hex": hx, "count": 0})["count"] += 1
    rows = sorted(counts.values(), key=lambda e: -e["count"])
    for r in rows:
        r.setdefault("where", [])
    return rows


def _clips(doc, kind) -> list:
    """The document's animation clips, as readable strings."""
    out = []
    if kind == "model":
        anims = getattr(doc, "anims", None) or {}
        if isinstance(anims, dict):
            # doc.anims is {clip_name: Anim}; the Anim OBJECT carries the
            # clip's .keys (Keyframe rows), .events, .loop, .dur. Reading the
            # dict value as the key LIST itself yields an empty clip every
            # time, which is how a rig with hundreds of keys read as
            # "idle (0 key(s), 0.00s)" and sent the author re-animating
            # clips that were never missing.
            for nm, anim in anims.items():
                keys = list(getattr(anim, "keys", None) or [])
                bones = sorted({str(getattr(k, "bone", "")) for k in keys
                                 if getattr(k, "bone", None)})
                tmax = 0.0
                for k in keys:
                    try:
                        tmax = max(tmax, float(getattr(k, "t", 0) or 0))
                    except (TypeError, ValueError):
                        pass
                if not keys:
                    # a keyless clip may still declare its length: dur=2 with
                    # loop=true is real grammar, and 0.00s was a lie for it
                    try:
                        tmax = float(getattr(anim, "dur", None) or 0)
                    except (TypeError, ValueError):
                        tmax = 0.0
                nev = len(getattr(anim, "events", None) or [])
                out.append(f"{nm} ({len(keys)} key(s), {tmax:.2f}s"
                           + (f", {nev} event(s)" if nev else "")
                           + (", loop" if getattr(anim, "loop", None) else "")
                           + (f", bones: {', '.join(bones[:6])}" if bones else "") + ")")
        sfx = getattr(doc, "sfx", None) or {}
        if isinstance(sfx, dict) and sfx:
            out.append(f"sfx cues on the rig: {', '.join(sorted(sfx))}")
    elif kind == "sfx":
        bank = getattr(doc, "sfx", None) or {}
        if isinstance(bank, dict):
            for nm, cue in bank.items():
                v = (cue.voice or "?") if hasattr(cue, "voice") else "?"
                p = (cue.params or {}) if hasattr(cue, "params") else {}
                extra = ", ".join(f"{k}={p[k]}" for k in
                                  ("freq", "freq2", "noise", "tune", "gain") if k in p)
                out.append(f"{nm} ({v}"
                           + (f", dur={p['dur']}s" if "dur" in p else "")
                           + (f", {extra}" if extra else "") + ")")
    return out


def _lint_rig(doc, kind) -> list:
    """Run the boxmodel_lint rules R1-R10 over a compiled MODEL rig."""
    if kind != "model":
        return []
    try:
        from studio.boxmodel_lint import lint_boxmodel
    except Exception:
        return []
    bones = getattr(doc, "bones", None)
    bones = bones.values() if isinstance(bones, dict) else (bones or [])
    bm_bones = []
    for b in bones:
        bm_bones.append({
            "name": getattr(b, "name", ""),
            "parent": getattr(b, "parent", "") or "",
            "pivot": list(getattr(b, "pivot", (0, 0, 0)) or (0, 0, 0)),
            "cuboids": [{"bone": getattr(b, "name", "")}
                        for _ in (getattr(b, "boxes", None) or [])],
        })
    sockets = []
    for snm, s in (getattr(doc, "sockets", None) or {}).items():
        sockets.append({"name": snm, "bone": getattr(s, "bone", "")})
    animations = {}
    for nm, anim in (getattr(doc, "anims", None) or {}).items():
        # the same fix as _clips: the dict value is the Anim OBJECT, so the
        # keyframes come from anim.keys. And the lint reads a clip as
        # {"keys": [...]} - a bare key list is silently skipped by its
        # R1/R6/R7 rules - so hand it the shape it actually consumes.
        clip = []
        for k in (getattr(anim, "keys", None) or []):
            clip.append({"bone": getattr(k, "bone", ""), "t": getattr(k, "t", 0)})
        animations[nm] = {"keys": clip}
    payload = {"units": "vox", "bones": bm_bones,
               "sockets": sockets, "animations": animations}
    try:
        rep = lint_boxmodel(payload)
    except Exception as exc:
        return [{"rule": "?", "level": "warn", "where": "lint",
                 "msg": f"the lint could not run on this rig: {exc}"}]
    return rep.get("issues") or []


def _footprint(doc, kind) -> str:
    """Top-down ASCII: the TOP box/cell per x-z column, its colour initial.
    Flora gets a side silhouette; props get their measured bbox summary."""
    if kind == "flora":
        try:
            import florabridge as fb
            tris = fb.build(doc)
            lines = fb.ascii_side(doc, tris, FOOTPRINT_COLS, 20)
            sx, sy, sz = doc.size
            return "\n".join(lines) + \
                f"\n  (side silhouette; {sx}x{sy}x{sz}px = " \
                f"{sx / VOX_PER_METRE:.2f}x{sy / VOX_PER_METRE:.2f}x{sz / VOX_PER_METRE:.2f} m, 16 px = 1 m)"
        except Exception as e:
            return f"(flora silhouette failed: {e})"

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
    elif kind == "prop":
        try:
            import designbridge as db_core
            st = db_core.stats(doc)
            bb = st.get("bbox") or []
            if len(bb) == 3:
                return (f"(prop bbox {bb[0]:.1f} x {bb[2]:.1f} mm footprint, "
                        f"{bb[1]:.1f} mm tall · {st.get('parts', '?')} part(s), "
                        f"{st.get('triangles', '?')} triangle(s), "
                        f"{'watertight' if st.get('watertight') else 'open shell'})")
        except Exception:
            pass
        return ""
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
            f" shown; footprint {span_x} x {span_z} units"
            + (f" = {span_x / VOX_PER_METRE:.2f} x {span_z / VOX_PER_METRE:.2f} m (16 vox = 1 m)"
               if kind in ("model", "flora") else
               f" = {span_x} x {span_z} m (1 cell = 1 m)"
               if kind == "structure" else "")
            + ")")
    return out


def _units_line(res, kind) -> str:
    """The bounds in document units AND in metres (16 vox = 1 m)."""
    b = str(getattr(res, "bounds", "") or "")
    m = re.match(r"\s*([0-9.]+)\s*x\s*([0-9.]+)\s*x\s*([0-9.]+)\s*(px|cells|s)?", b)
    if not m:
        return b or "-"
    w, h, d, unit = float(m.group(1)), float(m.group(2)), float(m.group(3)), m.group(4) or ""
    if unit == "s" or kind == "sfx":
        return b
    if re.search(r"\d\s*m\b", b):
        return b
    if unit == "cells" or kind == "structure":
        return (f"{b} · {w:.1f}x{h:.1f}x{d:.1f} m (1 cell = 1 m)")
    if unit == "px" or kind in ("model", "flora", "texture"):
        return (f"{b} · {w / VOX_PER_METRE:.2f}x{h / VOX_PER_METRE:.2f}"
                f"x{d / VOX_PER_METRE:.2f} m (16 vox = 1 m)")
    return b


# ------------------------------------------------------------- the render
def _angle_pairs(kind, doc):
    """(tri, rgba) pairs for the software renderer, per kind. None when
    the kind has no triangle form (textures, banks) - those preview their
    own way."""
    try:
        import designbridge as db_core
        if kind == "model":
            return db_core.colored_tris(doc)
        if kind == "prop":
            return [(t, (150, 160, 175, 255))
                    for p in getattr(doc, "parts", []) if getattr(p, "mesh", None)
                    for t in p.mesh.tris]
        if kind == "flora":
            import florabridge as fb
            tris = fb.build(doc)
            if not tris:
                return None
            return fb._pairs(fb._shift(tris, fb._mesh_centre(tris)))
        if kind == "structure":
            import structurebridge as sb_core
            return sb_core.colored_tris(doc)
    except Exception:
        return None
    return None


class _Sheet:
    """A rendered turnaround sheet + the angles it holds. designbridge's
    Image is a __slots__ class, so the metadata rides beside it, not on it."""
    __slots__ = ("img", "angles")

    def __init__(self, img, angles):
        self.img, self.angles = img, angles


def render_sheet(kind, doc, angles=DEFAULT_ANGLES, w: int = 380):
    """The turnaround: N angles side by side in one Image, or None when
    the kind does not render from triangles (textures/banks use their
    own preview)."""
    import designbridge as db_core
    pairs = _angle_pairs(kind, doc)
    if not pairs:
        return None
    names = [a for a in angles if a in ANGLE_VIEWS] or list(DEFAULT_ANGLES)
    tiles = []
    for a in names:
        yaw, pitch = ANGLE_VIEWS[a]
        try:
            tiles.append(db_core.render_mesh_png(pairs, w, w, bg=_SHEET_BG,
                                                 yaw=yaw, pitch=pitch))
        except Exception:
            return None
    sheet = db_core.Image(w * len(tiles), w, _SHEET_BG)
    for i, img in enumerate(tiles):
        for y in range(w):
            for x in range(w):
                sheet.put(i * w + x, y, img.get(x, y), blend=False)
    return _Sheet(sheet, names)       # the raster + which angles it holds


def sheet_metrics(sheet, w: int = None):
    """Measure a rendered sheet tile-set: coverage, palette, mirror
    symmetry. Computed on the FIRST tile (the iso view) - the numbers an
    AI without eyes reads to judge 'what would this look like?'."""
    img = sheet.img if isinstance(sheet, _Sheet) else sheet
    if img is None:
        return {}
    W = img.w
    tile_w = W // len(getattr(sheet, "angles", ["iso"]) or ["iso"])
    bg = _SHEET_BG[:3]
    total = tile_w * img.h
    non_bg = 0
    buckets = {}
    mask = []
    for y in range(img.h):
        row = []
        for x in range(tile_w):
            r, g, b, a = img.get(x, y)
            if a < 24 or (abs(int(r) - bg[0]) <= 6 and abs(int(g) - bg[1]) <= 6
                          and abs(int(b) - bg[2]) <= 6):
                row.append(0)
            else:
                row.append(1)
                non_bg += 1
                key = (int(r) // 32 * 32, int(g) // 32 * 32, int(b) // 32 * 32)
                slot = buckets.get(key)
                if slot is None:
                    buckets[key] = [1, (r, g, b)]
                else:
                    slot[0] += 1
        mask.append(row)
    out = {"coveragePct": round(100.0 * non_bg / max(1, total), 1),
           "silhouette": {"w": tile_w, "h": img.h, "px": non_bg}}
    if buckets:
        # each bucket reports its MODAL actual colour - the bucket bounds
        # are only the grouping key, never the displayed hex
        top = sorted(buckets.values(), key=lambda b: -b[0])[:6]
        out["palette"] = [{"hex": "#%02X%02X%02X" % c,
                           "share": round(n / max(1, non_bg), 3)}
                          for n, c in top]
    # mirror symmetry of the silhouette: |left XOR mirror(right)| over
    # the union - 1.0 is a perfect x-mirror, 0.0 no overlap.
    if mask and tile_w > 1:
        half = tile_w // 2
        inter = union = 0
        for row in mask:
            for x in range(half):
                l = row[x]
                r = row[tile_w - 1 - x]
                if l or r:
                    union += 1
                    if l and r:
                        inter += 1
        out["mirrorSymmetry"] = round(inter / union, 3) if union else None
    return out


def _grid_symmetry(doc, kind) -> float | None:
    """Structural x-mirror score from the occupied x-z cells (models from
    their boxes, structures from their cells). Independent of any
    render: the geometry's own answer to 'is it symmetric?'."""
    pts = set()
    if kind == "model":
        bones = getattr(doc, "bones", None)
        bones = bones.values() if isinstance(bones, dict) else (bones or [])
        for b in bones:
            for bx in (getattr(b, "boxes", None) or []):
                lo, hi = getattr(bx, "lo", None), getattr(bx, "hi", None)
                if not lo or not hi:
                    continue
                for x in range(int(lo[0]), int(hi[0])):
                    for z in range(int(lo[2]), int(hi[2])):
                        pts.add((x, z))
    elif kind == "structure":
        for (x, _y, z) in (getattr(doc, "cells", None) or {}):
            pts.add((x, z))
    if len(pts) < 4:
        return None
    xs = [p[0] for p in pts]
    x0, x1 = min(xs), max(xs)
    mirrored = {(x0 + x1 - x, z) for (x, z) in pts}
    inter = len(pts & mirrored)
    union = len(pts | mirrored)
    return round(inter / union, 3) if union else None


def _bank_seeing(kind, doc):
    """The banks' eyes are their telemetry: motion numbers an AI can
    judge without a viewport (the same mirrors the bank reports carry).
    v1 rows get the kinematic telemetry string; v2 rows read the
    compile's own analysis (predictedPeak/budget/quads/lights) that
    analyze_bank already stamped on the doc."""
    out = {}
    rows = []
    try:
        if kind == "vfx":
            from studio.telemetry import fx_telemetry
            from designbridge import fx_resolved
            for nm, d in list((getattr(doc, "fx", None) or {}).items())[:12]:
                try:
                    rows.append({"name": nm, "gen": "v1",
                                 "telemetry": fx_telemetry(fx_resolved(d))})
                except Exception:
                    continue
            analysis = getattr(doc, "analysis", None) or {}
            eff_rows = analysis.get("effects") if isinstance(analysis, dict) else None
            if eff_rows is None and isinstance(analysis, dict):
                eff_rows = analysis.get("rows")
            if isinstance(eff_rows, dict):
                for nm, a in list(eff_rows.items())[:12]:
                    if isinstance(a, dict):
                        rows.append({"name": nm, "gen": "v2", **{
                            k: a.get(k) for k in
                            ("predictedPeak", "budget", "overBudget",
                             "predictedQuads", "predictedLights") if k in a}})
            elif isinstance(eff_rows, list):
                for a in eff_rows[:12]:
                    if isinstance(a, dict) and a.get("name"):
                        rows.append({"name": a["name"], "gen": "v2", **{
                            k: a.get(k) for k in
                            ("predictedPeak", "budget", "overBudget",
                             "predictedQuads", "predictedLights") if k in a}})
        elif kind == "sfx":
            from studio.telemetry import sfx_telemetry
            for nm, c in list((getattr(doc, "sfx", None) or {}).items())[:12]:
                try:
                    rows.append({"name": nm, "gen": "v1",
                                 "telemetry": sfx_telemetry(c, nm)})
                except Exception:
                    continue
            # v2 cues: the audio analysis analyze_bank stamped lives on
            # the cue rows themselves
            for nm, c in list((getattr(doc, "cues", None) or {}).items())[:12]:
                a = getattr(c, "analysis", None)
                if isinstance(a, dict) and a:
                    rows.append({"name": nm, "gen": "v2", **a})
    except Exception:
        pass
    if rows:
        out["telemetry"] = rows
    return out


# ------------------------------------------------------------------ tests
def _t(name, state, detail):
    return {"name": name, "state": state, "detail": detail}


def _scale_test(name, kind, bounds, brief=""):
    """(2026.12.23-6) The `scale` verdict: the compiled size against the
    kind envelope the canonical table names, AND the brief's own prose
    metres. WARN/SKIP only - scale is never a hard error; the fix rides
    the detail as text (the suggested resize op).
    """
    if KIND_SIZES is None or match_scale_kind is None or bounds_metres is None:
        return _t("scale", "SKIP",
                  "the scale tables are unavailable in this build "
                  "(studio/styles.py did not import)")
    if kind not in ("model", "prop", "structure", "flora"):
        return None
    met = bounds_metres(bounds, kind)
    if not met:
        return _t("scale", "SKIP",
                  f"no measurable bounds to judge scale ({bounds or 'none'})")
    h = float(met.get("h") or 0)
    measure = h if h > 0 else max(float(met.get("w") or 0),
                                   float(met.get("d") or 0), h)
    word = "tall" if h > 0 else "across"
    parts, state = [], "SKIP"

    # a. the kind envelope the asset's NAME suggests
    k, env, _matched = match_scale_kind(name, kind)
    if k and env:
        lo, hi = env["range"]
        if lo <= measure <= hi:
            state = "PASS"
            parts.append(f"{measure:.2f} m {word} - inside the {k} "
                         f"envelope ({lo:.1f}-{hi:.1f} m)")
        else:
            state = "WARN"
            fix = env.get("resize_hint") or ("resize into "
                                             f"{lo:.1f}-{hi:.1f} m, or restate units")
            parts.append(f"{measure:.2f} m {word} - '{name}' looks like "
                         f"{k} (expect {lo:.1f}-{hi:.1f} m). Fix: {fix}")

    # b. the brief's own prose metres ("about 2.2 m tall") - the most
    #    authorial statement of intent there is, so it outranks a guess
    asks = extract_brief_metres(brief) if (brief and extract_brief_metres) else []
    ask = next((a for a in asks if a.get("context") in ("tall", "size")), None)
    if ask:
        want = float(ask.get("value") or 0)
        if want > 0:
            if abs(measure - want) / want > 0.40:
                state = "WARN"
                parts.append(f"brief asked ~{want:g} m {ask.get('context')} "
                             f"({ask.get('text')}); compiled at "
                             f"{measure:.2f} m - wrong scale. Fix: resize "
                             "the document to match the brief, or restate "
                             "the units")
            elif state != "WARN":
                state = "PASS"
                parts.append(f"matches the brief's ~{want:g} m "
                             f"({ask.get('text')})")

    if not parts:
        return _t("scale", "SKIP",
                  f"no scale envelope for '{name}' on the {kind} track - "
                  "name it like what it is (humanoid, tree, door...) or "
                  "state the metres in the brief")
    return _t("scale", state, " · ".join(parts))


def _bank_counts(kind, doc) -> int:
    return (len(getattr(doc, "effects", None) or {})
            + len(getattr(doc, "fx", None) or {})
            + len(getattr(doc, "cues", None) or {})
            + len(getattr(doc, "sfx", None) or {}))


def _geometry_count(kind, doc) -> str:
    if kind == "model":
        bones = getattr(doc, "bones", None)
        bones = bones.values() if isinstance(bones, dict) else (bones or [])
        nbox = sum(len(getattr(b, "boxes", []) or []) for b in bones)
        return f"{len(list(bones))} bone(s), {nbox} box(es)"
    if kind == "prop":
        try:
            import designbridge as db_core
            st = db_core.stats(doc)
            return (f"{st.get('parts', 0)} part(s), {st.get('triangles', 0)} triangle(s)"
                    + (", watertight" if st.get("watertight") else ", open shell"))
        except Exception:
            return ""
    if kind == "structure":
        return f"{len(getattr(doc, 'cells', None) or {})} cell(s)"
    if kind == "flora":
        return f"{len(getattr(doc, 'parts', None) or [])} part(s)"
    if kind == "texture":
        return f"{len(getattr(doc, 'layers', None) or [])} layer(s)"
    return ""


def _tests_for(storage, result, kind, doc, pid=None, dsl="", folder="",
               name="", brief=""):
    """The studio's own rules, named and evidenced - no new policy is
    invented here; every test mirrors a check the studio already runs
    (compile doors, the scope audit, the anim coverage, the bank
    policies, the geometry policy)."""
    tests = []
    # 1. compiles
    ok = result.status == "PASS" and not result.errors
    tests.append(_t("compiles", "PASS" if ok else "FAIL",
                    "0 compile errors" if ok else
                    f"{result.errors} error(s), {result.warnings} warning(s) - "
                    "the diagnostics ride this row"))
    # 2. geometry policy (models only)
    if kind == "model" and dsl:
        try:
            from designbridge import strata_geometry_lint
            viol = strata_geometry_lint(dsl) or []
            tests.append(_t("geometry-policy",
                            "PASS" if not viol else "FAIL",
                            "strata.geometry.v1 satisfied - boxes only"
                            if not viol else
                            f"{len(viol)} non-box primitive(s) - the model door "
                            "REFUSES this document (stepped box profiles instead)"))
        except Exception:
            pass
    # 3. boxmodel lint (models only)
    if kind == "model":
        lint = _lint_rig(doc, kind)
        n_err = sum(1 for i in lint if i.get("level") == "error")
        state = "PASS" if not n_err else "FAIL"
        if lint and n_err:
            state = "FAIL"
        elif lint:
            state = "WARN"
        tests.append(_t("boxmodel-lint", state,
                        f"R1-R10 clean" if not lint else
                        f"{n_err} error(s), {len(lint) - n_err} warning(s)"))
        if lint:
            tests[-1]["issues"] = lint[:MAX_LINT_LINES]
    # 4. has-geometry / has-rows
    if kind in ("model", "prop", "structure", "flora"):
        g = _geometry_count(kind, doc)
        first_num = re.search(r"(\d+)", g or "")
        has = bool(first_num) and int(first_num.group(1)) > 0
        tests.append(_t("has-geometry", "PASS" if has else "FAIL",
                        g or "nothing to draw - the revision compiled to no geometry"))
    elif kind in ("sfx", "vfx"):
        n = _bank_counts(kind, doc)
        tests.append(_t("bank-has-rows", "PASS" if n else "FAIL",
                        f"{n} effect/cue row(s)" if n else
                        "the bank parsed but defines nothing"))
    elif kind == "texture":
        n = len(getattr(doc, "layers", None) or [])
        tests.append(_t("texture-has-layers", "PASS" if n else "FAIL",
                        f"{n} layer(s)"))
    # 5. size vs the scope's preference (stored assets only)
    if pid and kind in ("model", "prop", "structure", "flora"):
        try:
            pref = (storage.resolved_target_size(pid) or "").strip()
        except Exception:
            pref = ""
        m = re.match(r"\s*([0-9.]+)\s*x\s*([0-9.]+)", str(result.bounds or ""))
        if pref and m:
            try:
                pref_v = float(re.match(r"\s*([0-9.]+)", pref).group(1))
                height = float(m.group(2))
                if height > pref_v * 2:
                    state = "WARN"
                    detail = (f"{result.bounds} tall vs the scope's {pref} "
                              "preference - over twice the budget")
                elif height < pref_v * 0.25 and height > 0:
                    state = "WARN"
                    detail = (f"{result.bounds} vs the scope's {pref} "
                              "preference - far under the budget")
                else:
                    state, detail = "PASS", f"{result.bounds} fits the scope's {pref} preference"
                tests.append(_t("size-vs-scope", state, detail))
            except (ValueError, AttributeError):
                pass
        else:
            tests.append(_t("size-vs-scope", "SKIP",
                            "no target_size preference set on this scope"))
    # 6. slots bound (stored geometry assets)
    if pid and kind in ("model", "prop", "structure"):
        try:
            slots = (storage.asset_slots(pid) or {}).get("slots") or []
            binds = storage.resolved_slot_bindings(pid) or {}
            hexes = [s.get("hex") for s in slots if s.get("hex")]
            unbound = [h for h in hexes if not binds.get(str(h).upper())]
            if not hexes:
                tests.append(_t("slots-bound", "SKIP", "no colour slots to bind"))
            elif unbound:
                tests.append(_t("slots-bound", "WARN",
                               f"{len(unbound)} of {len(hexes)} colour(s) unbound - they "
                               "render flat: " + ", ".join(unbound[:8])))
            else:
                tests.append(_t("slots-bound", "PASS",
                                f"all {len(hexes)} colour(s) bound to textures"))
        except Exception:
            pass
    # 7. required clips (stored models/props)
    if pid and kind in ("model", "prop"):
        try:
            cov = (storage.anim_coverage({"projectId": pid}) or {}).get("assets") or []
            row = next((r for r in cov if r.get("id") == pid), None)
            if row and row.get("required"):
                missing = row.get("missing") or []
                tests.append(_t("required-clips",
                                "PASS" if not missing else "FAIL",
                                f"{len(row['required'])} required clip(s) "
                                f"({row.get('lockedFrom') or 'locked'}); "
                                + ("all present" if not missing
                                   else "missing: " + ", ".join(missing[:8]))))
            else:
                tests.append(_t("required-clips", "SKIP",
                                "no required-animation lock on this scope"))
        except Exception:
            pass
    # 8. fx/sfx wiring (models/props with events)
    if pid and kind in ("model", "prop") and dsl:
        refs = sorted(set(re.findall(r"\b(?:fx|sfx)=([A-Za-z0-9_\-]+)", dsl)))
        if refs:
            try:
                libs = storage.library_bank_defs()
                known_fx = set((libs.get("fx") or {})) | set(getattr(doc, "fx", None) or {})
                known_sfx = set((libs.get("sfx") or {})) | set(getattr(doc, "sfx", None) or {})
                missing = [r for r in refs if r not in known_fx and r not in known_sfx]
                banks_fx = {n for n in (libs.get("fx") or {}) if n in refs}
                banks_sfx = {n for n in (libs.get("sfx") or {}) if n in refs}
                detail = (f"{len(refs)} event reference(s): "
                          + ", ".join(refs[:8])
                          + (f" -> from banks: {', '.join(sorted(banks_fx | banks_sfx))}"
                             if (banks_fx or banks_sfx) else "")
                          + (f"; the viewport fires them"))
                tests.append(_t("fx-sfx-wiring",
                                "PASS" if not missing else "FAIL",
                                detail if not missing else
                                f"no bank in the workspace defines: "
                                + ", ".join(missing[:6])))
            except Exception:
                pass
    # 9. bank policy (stored banks: the scope audit's own rows)
    if pid and kind in ("sfx", "vfx") and folder is not None:
        try:
            audit = storage.scope_batch_audit({"folder": folder or "", "depth": 0})
            rows = ((audit.get("vfxSfx") or {}).get("vfx" if kind == "vfx" else "sfx") or [])
            mine = next((r for r in rows if r.get("id") == pid), None)
            if mine:
                probs = mine.get("problems") or []
                tests.append(_t("bank-policy", "PASS" if not probs else "FAIL",
                                "matches the folder's vfx/sfx policy" if not probs
                                else "; ".join(probs[:4])))
            else:
                tests.append(_t("bank-policy", "SKIP",
                                "no vfx/sfx policy row for this asset"))
        except Exception:
            pass
    # 10. scale (2026.12.23-6) - the compiled size vs the kind envelope
    #     in the canonical table, plus the brief's own prose metres.
    #     WARN/SKIP only - never a hard error.
    srow = _scale_test(name or "", kind, result.bounds, brief)
    if srow:
        tests.append(srow)
    return tests


# ------------------------------------------------------------------ rows
def _verdict_of(tests, warnings) -> str:
    states = {t["state"] for t in tests}
    if "FAIL" in states:
        return "FAIL"
    if "WARN" in states or (warnings or 0) > 0:
        return "WARN"
    return "PASS"


def _check_one(storage, name, pid, cid, dsl, eyes, folder="", kind_hint="",
               brief=""):
    """One target's full review: compile, measures, tests, seeing."""
    from studio.compile_bridge import compile_source
    # (2026.12.23-6) the stored asset's own brief rides the scale test -
    # "about 2.2 m tall" in the brief is the author's own size contract.
    # The brief is the first new_take row of the asset's chat history
    # (the boot rows are slim and do not carry it).
    brief = str(brief or "")
    if pid and storage is not None and not brief:
        try:
            chat = (storage.get_full_project(pid) or {}).get("chatHistory") or []
            first = next((c for c in reversed(chat)
                          if (c.get("mode") == "new_take") and c.get("userPrompt")),
                         None)
            brief = str((first or {}).get("userPrompt") or "")
        except Exception:
            brief = ""
    row = {"target": name, "projectId": pid, "commitId": cid,
           "folder": folder or "", "kind": kind_hint or ""}
    try:
        _libs = None
        if pid and storage is not None:
            try:
                libs = storage.library_bank_defs()
                _libs = {"fx": {n: v["def"] for n, v in (libs.get("fx") or {}).items()},
                         "sfx": {n: v["def"] for n, v in (libs.get("sfx") or {}).items()}}
            except Exception:
                _libs = None
        result = compile_source(dsl, library=_libs)
    except Exception as exc:
        row.update({"verdict": "FAIL", "error": f"{type(exc).__name__}: {exc}",
                    "tests": [_t("compiles", "FAIL", f"the compile crashed: {exc}")],
                    "measures": {}, "seeing": {}})
        return row
    kind = result.kind or kind_hint
    doc = getattr(result, "doc", None)
    row["kind"] = kind
    row["measures"] = {
        "bounds": result.bounds, "units": _units_line(result, kind),
        "structure": _geometry_count(kind, doc) if doc else "",
        "anim": result.anim, "errors": result.errors, "warnings": result.warnings,
    }
    if doc is not None:
        row["measures"]["clips"] = _clips(doc, kind)[:20]
        row["measures"]["slots"] = _slots(doc, kind)[:14]
    row["diags"] = [{"sev": s, "msg": m[:200]}
                    for s, m in (_diags(doc) if doc is not None else [])[:MAX_DIAG_LINES]]
    if result.errors and not row["diags"]:
        row["diags"] = [{"sev": "error", "msg": "compile failed (no diagnostics captured)"}]
    row["tests"] = _tests_for(storage, result, kind, doc if doc is not None else None,
                              pid=pid, dsl=dsl, folder=folder or "",
                              name=name, brief=brief)
    row["verdict"] = _verdict_of(row["tests"], result.warnings)

    # ---- THE EYES -------------------------------------------------
    seeing = {}
    if eyes:
        if doc is not None:
            fp = _footprint(doc, kind)
            if fp:
                seeing["footprint"] = fp
            gs = _grid_symmetry(doc, kind)
            if gs is not None:
                seeing["gridSymmetry"] = gs
            if kind in ("model", "prop", "flora", "structure"):
                sheet = render_sheet(kind, doc)
                if sheet is not None:
                    seeing["render"] = {
                        "angles": sheet.angles,
                        **sheet_metrics(sheet),
                    }
                    if pid and cid:
                        seeing["render"]["pngUrl"] = (
                            f"/api/eyes/{pid}/{cid}?a="
                            + ",".join(sheet.angles))
            if kind == "texture":
                seeing["render"] = {"note": "the texture's own PNG is its view",
                                   "pngUrl": f"/api/preview/{pid}/{cid}" if pid else None}
            if kind in ("sfx", "vfx"):
                seeing.update(_bank_seeing(kind, doc))
        seeing["howToSee"] = ("open pngUrl for the turnaround image; "
                              "render.metrics + footprint are the same judgement "
                              "as numbers for readers without vision")
    row["seeing"] = seeing
    return row


def _resolve_targets(storage, payload) -> tuple[list, list]:
    """(targets, notes): each target {name, projectId, commitId, dsl,
    folder} - resolved from asset/assets/folder/source/sources."""
    targets, notes = [], []
    if isinstance(payload.get("assets"), list) and payload["assets"]:
        rows = []
        for nm in [str(x).strip() for x in payload["assets"] if str(x).strip()][:24]:
            t = _resolve_one(storage, nm)
            if t:
                rows.append(t)
            else:
                notes.append(f"no asset named {nm!r}")
        return rows, notes
    if str(payload.get("asset") or "").strip():
        t = _resolve_one(storage, str(payload["asset"]).strip())
        if t:
            targets.append(t)
        else:
            notes.append(f"no asset named {str(payload['asset']).strip()!r}")
        return targets, notes
    src = str(payload.get("source") or "").strip()
    if src:
        targets.append({"name": str(payload.get("name") or "draft document"),
                        "projectId": None, "commitId": None, "dsl": src,
                        "folder": "", "track": str(payload.get("track") or "")})
        return targets, notes
    if isinstance(payload.get("sources"), list):
        for i, s in enumerate(payload.get("sources")):
            body = str((s or {}).get("source") if isinstance(s, dict) else s or "").strip()
            if not body:
                continue
            if isinstance(s, dict):
                nm = str(s.get("name") or f"source {i + 1}")
                track = str(s.get("track") or s.get("kind") or "")
            else:
                nm, track = f"source {i + 1}", ""
            targets.append({"name": nm, "projectId": None, "commitId": None,
                            "dsl": body, "folder": "", "track": track})
        return targets, notes
    # a plan: check every compile step's source
    if isinstance(payload.get("steps"), list):
        for i, s in enumerate(payload.get("steps")):
            if isinstance(s, dict) and str(s.get("op") or "").lower() == "compile":
                body = str(s.get("source") or "").strip()
                if body:
                    t = None
                    nm = str(s.get("asset") or f"compile step {i + 1}")
                    if storage is not None:
                        t = _resolve_one(storage, nm)
                    targets.append(t or {"name": nm, "projectId": None,
                                         "commitId": None, "dsl": body,
                                         "folder": "", "track": ""})
        if targets:
            return targets, notes
    # a PRESENT folder key means the sweep even when it is "" (the whole
    # library); an ABSENT one means the caller wanted a single thing.
    folder = str(payload.get("folder") or "").strip().strip("/")
    if payload.get("folder") is not None:
        if storage is None:
            raise ValueError("folder self-checks need the storage layer")
        boot = storage.get_bootstrap_state()
        want = folder + "/"
        rows = []
        for pid, p in (boot.get("projects") or {}).items():
            f = (p.get("folder") or "")
            if f == folder or f.startswith(want):
                rows.append((pid, p))
        try:
            limit = max(1, int(payload.get("limit") or 24))
        except (TypeError, ValueError):
            limit = 24
        # worst-first: failing heads first, then newest (updatedAt is an
        # ISO string on the slim rows - parse, never negate text)
        def _ts(p):
            try:
                import datetime as _dt
                return _dt.datetime.fromisoformat(str(p.get("updatedAt") or "")).timestamp()
            except Exception:
                return 0.0
        def rank(kv):
            head = (kv[1].get("commits") or [{}])[0]
            return (0 if (head.get("status") or "") != "PASS" else 1,
                    -_ts(kv[1]))
        rows.sort(key=rank)
        for pid, p in rows[:limit]:
            head = (p.get("commits") or [{}])[0]
            commit = storage._commit_row(pid, p.get("headCommitId") or "")
            targets.append({"name": p.get("name") or pid, "projectId": pid,
                            "commitId": p.get("headCommitId"),
                            "dsl": commit.get("dsl") or "",
                            "folder": p.get("folder") or ""})
        if not rows:
            notes.append(f"folder {folder!r} holds no assets")
        elif len(rows) > limit:
            notes.append(f"{len(rows) - limit} more asset(s) in {folder!r} not checked "
                         f"(limit {limit}) - raise 'limit' or check by name")
        return targets, notes
    raise ValueError(
        "nothing to check - pass 'asset', 'assets', 'folder', 'source' or a plan "
        "with compile steps")


def _resolve_one(storage, name) -> dict | None:
    boot = storage.get_bootstrap_state()
    pid = None
    for k, p in (boot.get("projects") or {}).items():
        if k == name or (p.get("name") or "") == name:
            pid = k
            break
    if not pid:
        low = name.lower()
        for k, p in (boot.get("projects") or {}).items():
            if (p.get("name") or "").lower() == low:
                pid = k
                break
    if not pid:
        return None
    p = boot["projects"][pid]
    cid = p.get("headCommitId") or ""
    commit = storage._commit_row(pid, cid) if cid else {}
    rev = str(name).strip()
    # a tag/revision pin: "name@c2" or the asset's named revision
    if "@" in rev:
        nm, tag = rev.rsplit("@", 1)
        for k, p2 in (boot.get("projects") or {}).items():
            if (p2.get("name") or "") == nm or k == nm:
                for c in (p2.get("commits") or []):
                    if (c.get("tag") or c.get("id") or "").startswith(tag):
                        commit = storage._commit_row(k, c.get("id"))
                        return {"name": f"{nm}@{c.get('tag') or c.get('id')}",
                                "projectId": k, "commitId": c.get("id"),
                                "dsl": commit.get("dsl") or "",
                                "folder": p2.get("folder") or ""}
    return {"name": p.get("name") or pid, "projectId": pid, "commitId": cid,
            "dsl": (commit or {}).get("dsl") or "", "folder": p.get("folder") or ""}


def run_selfcheck(storage, payload: dict) -> dict:
    """strata.selfcheck.v1 - the review an AI runs on its own work."""
    payload = payload or {}
    targets, notes = _resolve_targets(storage, payload)
    eyes = payload.get("eyes")
    if eyes is None:
        # eyes on by default for a bounded review; folder sweeps default
        # to measures+tests and the footprint still rides (cheap ASCII).
        eyes = not str(payload.get("folder") or "").strip()
    eyes = bool(eyes)
    rows = []
    for t in targets[: max(1, int(payload.get("limit") or 24))]:
        if not (t.get("dsl") or "").strip():
            rows.append({"target": t["name"], "projectId": t.get("projectId"),
                         "commitId": t.get("commitId"), "kind": "",
                         "verdict": "FAIL", "folder": t.get("folder") or "",
                         "error": "this revision has no source yet",
                         "tests": [_t("compiles", "FAIL",
                                      "the revision is empty - nothing to compile")],
                         "measures": {}, "seeing": {}})
            continue
        rows.append(_check_one(storage, t["name"], t.get("projectId"),
                               t.get("commitId"), t["dsl"], eyes,
                               folder=t.get("folder") or "",
                               kind_hint=t.get("track") or "",
                               brief=str(payload.get("brief") or "")))
    verdicts = [r.get("verdict") for r in rows]
    failed = sum(1 for v in verdicts if v == "FAIL")
    warned = sum(1 for v in verdicts if v == "WARN")
    passed = sum(1 for v in verdicts if v == "PASS")
    worst = "FAIL" if failed else ("WARN" if warned else "PASS")
    out = {"ok": failed == 0, "format": SELF_CHECK_FORMAT,
           "verdict": worst,
           "checked": len(rows), "passed": passed, "warned": warned,
           "failed": failed, "eyes": eyes,
           "targets": rows, "notes": notes,
           "howToFix": ("read tests[].detail per target; the fix prompt op "
                        "('prompt' with mode:fix, or the batch 'fixbatch' stop) "
                        "builds the repair round from these rows")}
    return out


def selfcheck_report_text(report: dict, width: int = 78) -> str:
    """The same report as the green-board-style text the relay pastes."""
    lines = ["=" * width,
             f"SELF-CHECK {report.get('verdict', '?')} - "
             f"{report.get('checked', 0)} target(s): "
             f"{report.get('passed', 0)} pass, {report.get('warned', 0)} warn, "
             f"{report.get('failed', 0)} fail",
             "=" * width]
    for r in (report.get("targets") or []):
        mark = {"PASS": "PASS", "WARN": "WARN", "FAIL": "FAIL"}.get(r.get("verdict"), "?")
        lines.append(f"[{mark}] {r.get('target')}  ({r.get('kind') or '?'})")
        m = r.get("measures") or {}
        if m.get("units"):
            lines.append(f"       bounds {m['units']}")
        if m.get("structure"):
            lines.append(f"       {m['structure']} · {m.get('anim') or 'static'}")
        for t in (r.get("tests") or []):
            lines.append(f"       {t['state']:>4} {t['name']}: {t['detail']}")
        d = r.get("diags") or []
        for x in d[:6]:
            lines.append(f"       {x['sev'].upper():5} {x['msg']}")
        if len(d) > 6:
            lines.append(f"       ... and {len(d) - 6} more diagnostics")
        see = r.get("seeing") or {}
        if see.get("footprint"):
            lines.append("       TOP-DOWN FOOTPRINT (what it looks like, from above)")
            for ln in see["footprint"].splitlines():
                lines.append("         " + ln)
        lines.append("-" * width)
    for n in (report.get("notes") or []):
        lines.append(f"NOTE {n}")
    return "\n".join(lines)


def eyes_sheet_png(storage, project_id: str, commit_id: str,
                   angles=None, w: int = 380):
    """The turnaround PNG for one stored revision (GET /api/eyes/...)."""
    from studio.compile_bridge import compile_source
    commit = storage._commit_row(project_id, commit_id)
    dsl = (commit.get("dsl") or "").strip()
    if not dsl:
        return None
    try:
        libs = storage.library_bank_defs()
        _flat = {"fx": {n: v["def"] for n, v in (libs.get("fx") or {}).items()},
                 "sfx": {n: v["def"] for n, v in (libs.get("sfx") or {}).items()}}
    except Exception:
        _flat = None
    result = compile_source(dsl, library=_flat, report=False)
    if not result.ok:
        return None
    kind, doc = result.kind, result.doc
    if kind in ("model", "prop", "flora", "structure"):
        sheet = render_sheet(kind, doc, angles=angles or DEFAULT_ANGLES, w=w)
        return sheet.img.to_png_bytes() if sheet else None
    # texture / banks: the studio's own single-view preview
    try:
        import designbridge as db_core
        with tempfile.TemporaryDirectory() as tmp:
            f = os.path.join(tmp, "eyes.png")
            import structurebridge as sb_core  # noqa: F401 - structures handled above
            if db_core.preview_any(kind, doc, f):
                with open(f, "rb") as fh:
                    return fh.read()
    except Exception:
        return None
    return None
