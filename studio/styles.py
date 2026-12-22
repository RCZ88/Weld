"""Style locks, budgets and constraint text

Split from the original single-file studio_server.py; the code is unchanged,
only reorganised. See studio/README_STUDIO.md for the module map.
"""

import argparse
import base64
import datetime
import io
import json
import os
import re
import shutil
import sqlite3
import struct
import sys
import urllib.error
import urllib.request
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse


# ======================================================================
# SHAPE STYLE CONTROLS
# ----------------------------------------------------------------------
# A declared budget on how elaborate an asset may be, and how varied its
# forms are allowed to get. These are not hints: the numbers go into the
# prompt as hard limits, and check_style() re-measures the compiled
# document afterwards and reports anything that broke them. designbridge
# is untouched - the enforcement lives here, in Studio's own lint layer,
# and is reported separately from the compiler's own diagnostics.
# ======================================================================

STYLE_DEFAULTS = {
    # (2026.12.16-7) 5 OF 5 BY DEFAULT - "Default complexity is 5 of 5
    # unless overridden by the active folder's scope." A folder (or the
    # header's quality strip) clamps it per scope; the studio-wide default
    # is the full budget.
    "complexity": 5,        # 1..5  overall budget
    "symmetry": "none",     # none | mirror-x | mirror-z | radial
    "proportions": "mixed",  # cubic | mixed | elongated
    "detail": "medium",     # low | medium | high  (guidance only)
    "enforce": True,        # report violations after compile
}



# Budgets per complexity step, per track.
# (total, per-bone). The model ceiling was far too low for a boss: a 15-bone
# boss at complexity 5 could use 14 boxes on one bone but only 80 overall, so
# the per-bone figure was unreachable and the total was the real cap. Totals
# now scale with the bone count (see model_budget), and the ceiling is high
# enough for a genuine boss.
#
# (2026.12.21-5) THE BUDGET REVISION STAMP. The operator caught the budget
# itself drifting between prompts - "48 boxes / 7 per bone in one, 320 /
# 20 in another, with no version marker" - and a document had no way to
# know which rule it was authored under. The tables are now versioned:
# every budget line a prompt carries says `shape budget revision <id>`,
# the ops catalogue and the context package expose the same id, and a
# future change to these numbers MUST bump it.
BUDGET_REV = "2026.12.21-5"
BUDGET = {
    "model":   {1: (8, 2),  2: (20, 4), 3: (48, 7), 4: (120, 12), 5: (320, 20)},
    "prop":    {1: (1, 1),  2: (2, 1),  3: (3, 2),  4: (5, 3),  5: (8, 4)},
    "texture": {1: (3, 0),  2: (4, 0),  3: (6, 0),  4: (9, 0),  5: (14, 0)},
    # A structure is budgeted in statements, not cells: the whole point of the
    # grammar is that ten lines make a building, so the limit that matters is
    # how many volumes it takes to describe, not how many cells come out.
    "structure": {1: (6, 2), 2: (12, 3), 3: (24, 5), 4: (40, 8), 5: (72, 12)},
    # (2026.12.6-6) Flora in parts: a tree is one trunk, a few roots, a
    # handful of branches and canopies - the count that matters is parts,
    # never polygons (the swept surfaces cost nothing to describe).
    "flora": {1: (4, 2), 2: (8, 3), 3: (16, 5), 4: (28, 8), 5: (48, 12)},
}


# Clips and keys per clip, by complexity. Asking for a key per frame is the
# commonest animation mistake: interpolation is linear and free, so poses are
# what is wanted, not frames.
CLIP_BUDGET = {1: (2, 3), 2: (3, 4), 3: (5, 5), 4: (6, 6), 5: (8, 8)}



# Measured in GRAMMAR_NOTES.md: these layers do not wrap across the tile edge,
# so they are bugs on a block face and perfectly good on a panel that never
# repeats. The target decides which list applies.
NON_TILING_LAYERS = ("noise", "veins", "bevel", "outline", "border")



def texture_target_block(intent: dict) -> str:
    """What this texture is for, and therefore what correct means.

    Not every texture is a block. A cube face has to tile in both axes; a
    wrap round a revolved prop only has to tile around it; a panel on one
    box face of a model need not tile at all. Authoring all three as if
    they were cubes is why decals and labels came back unusable.
    """
    target = (intent or {}).get("target", "block")
    wrap = (intent or {}).get("wrap", "around")
    L = ["WHAT THIS TEXTURE IS FOR"]
    if target == "block":
        L += [
            "  A BLOCK face - a cube in a structure, repeated edge to edge in every",
            "  direction. It must tile seamlessly in BOTH axes.",
            "",
            "  So: " + ", ".join(NON_TILING_LAYERS) + " do NOT wrap across the tile",
            "  edge. Keep them away from the outer 2 pixels, or leave them out. `brick`",
            "  staggers and wraps correctly, so it is safe anywhere.",
            "  Do not draw a border, a frame or a single centred motif: you will see",
            "  the seam repeat as a grid the moment two blocks sit side by side.",
        ]
    elif target == "prop":
        L += [
            "  A PROP surface - wrapped round a solid that was revolved or extruded.",
            f"  It repeats {'around the axis only' if wrap == 'around' else 'along the sweep only'}.",
            "",
            "  So it must tile in ONE axis and is free in the other: horizontal bands,",
            "  rivet lines and wear that runs round the body all work. A vertical",
            "  gradient, a rim at the top or a different base is fine and will not",
            "  seam, because that edge is never repeated.",
        ]
    else:
        L += [
            "  A MODEL panel - painted on one box face of a rigged model. It does not",
            "  repeat, so it does not have to tile at all.",
            "",
            "  This is the one target where " + ", ".join(NON_TILING_LAYERS),
            "  are all legal and useful: a border reads as a panel edge, an outline as",
            "  a stencil, a single centred motif as an insignia. Compose it as one",
            "  picture rather than as a repeating field.",
        ]
    note = (intent or {}).get("note", "").strip()
    if note:
        L += ["", "  " + note]
    return "\n".join(L)



def slot_block(slots: list, bindings: dict, kind: str) -> str:
    """The asset's material slots, so the AI knows which colours are textured.

    A box or a solid already carries `color=#hex` and the palette already
    names those colours, so the colour IS the slot - which is how "which
    part of the model" gets an answer without a slot per box.
    """
    if not slots:
        return ""
    L = ["MATERIAL SLOTS - this asset's colours, and the textures on them",
         "  Keep using these colours. A colour with a texture bound to it is",
         "  painted with that texture in the engine; the colour stays as its tint."]
    for sl in slots[:12]:
        hx = sl.get("hex", "")
        nm = sl.get("name") or ""
        tex = bindings.get(hx, "")
        where = ", ".join(sl.get("where", [])[:3])
        line = f"  {hx}"
        if nm:
            line += f"  {nm}"
        line += f"   x{sl.get('count', 0)}"
        if where:
            line += f"   on {where}"
        line += f"   -> {tex if tex else 'no texture (flat colour)'}"
        L.append(line)
    if kind == "model":
        L.append("  Reuse a colour for every part made of the same stuff - one slot for all")
        L.append("  the plating beats a different shade per box, and it is what gets textured.")
    return "\n".join(L)



def clips_block(wanted: list, lvl: int = 3) -> str:
    """Ask for animation alongside the geometry, in the same answer."""
    max_clips, max_keys = CLIP_BUDGET.get(lvl, CLIP_BUDGET[3])
    names = [w for w in (wanted or []) if w][:max_clips]
    L = ["ANIMATION - required this round",
         f"  Write {'the clips below' if names else 'the clips the brief asks for'}"
         f" as well as the geometry, at most {max_keys} keys each.",
         "",
         '  animation "<name>" [loop=true|false]',
         "    key <bone> t=<seconds> rot=(rx,ry,rz)     # degrees, XYZ, about the pivot",
         "    key <bone> t=<seconds> pos=(dx,dy,dz)     # offset in pixels",
         "    key <bone> t=<seconds> scale=(sx,sy,sz)   # multiplier, 1 = rest",
         "    key <bone> t=<seconds> ... ease=<curve>   # linear smooth in out in_out",
         "                                            # in_back out_back bounce",
         '    event <type> "<name>" t=<seconds> [bone=] # fires a gameplay moment',
         "  fx <name> <kind> color=#rrggbb count=16     # particle effect to fire",
         "",
         "  - Put the animation blocks after every bone, at the end of the document.",
         "  - t starts at 0 and increases. Every clip needs a key at t=0.",
         "  - A looping clip ends in the pose it started, or it visibly jumps.",
         "  - One bone per key line.",
         "  - Interpolation between keys is free: write poses, not frames.",
         "  - ease= shapes the segment INTO the next key: in_back gives free",
         "    anticipation, out is the snap of a strike.",
         "  - Events mark combat moments: hit (damage active), telegraph (the",
         "    wind-up tell), fx= (spawn an effect), sfx= (sound cue), camera",
         "    (shake). An attack is anticipation -> strike (event hit) -> recover.",
         "  - Give a bone a pivot at the joint it turns about, or it will rotate",
         "    about the origin and swing through the body."]
    if names:
        L.append("")
        L.append("  CLIPS WANTED: " + ", ".join(names))
    return "\n".join(L)



# Largest allowed long:short ratio on a single box.
ASPECT_CAP = {"cubic": 2.0, "mixed": 4.0, "elongated": 0.0}  # 0 = uncapped



DETAIL_NOTE = {
    "low": "Read as a silhouette from ten blocks away. Big forms only, no trim.",
    "medium": "Clear silhouette plus a few reading details. No fine filigree.",
    "high": "Dense surface detail is welcome, as long as the budget above allows it.",
}



# A tile has no silhouette, so the same three levels are said in the terms
# that track actually has: how busy the surface is at 16x16.
DETAIL_NOTE_TEXTURE = {
    "low": "Flat and quiet. A base tone plus one variation; no fine speckle.",
    "medium": "Readable surface at 16x16 - grain or wear, nothing per-pixel.",
    "high": "Dense surface detail is welcome, as long as the layer budget allows it.",
}



def normalize_style(raw) -> dict:
    s = dict(STYLE_DEFAULTS)
    if isinstance(raw, dict):
        for k in s:
            if k in raw and raw[k] is not None:
                s[k] = raw[k]
    try:
        s["complexity"] = max(1, min(5, int(s["complexity"])))
    except Exception:
        s["complexity"] = 5
    if s["symmetry"] not in ("none", "mirror-x", "mirror-z", "radial"):
        # Same story as proportions: the shape controls say x/y/xy, the
        # budget text says mirror-x/mirror-z/radial. Translate, don't drop.
        SYM_WORDS = {"x": "mirror-x", "y": "mirror-z", "xy": "radial",
                     "mirror-x": "mirror-x", "mirror-z": "mirror-z", "radial": "radial"}
        s["symmetry"] = SYM_WORDS.get(s["symmetry"], "none")
    # The shape controls say stubby/even/mixed/lanky; the budget text says
    # cubic/mixed/elongated. Both vocabularies name the same three caps, so
    # translate instead of silently normalising an unknown word to "mixed" -
    # a folder that locked "stubby" was losing its whole point here.
    PROP_WORDS = {"stubby": "cubic", "even": "mixed", "mixed": "mixed",
                  "lanky": "elongated", "cubic": "cubic", "elongated": "elongated"}
    s["proportions"] = PROP_WORDS.get(s["proportions"], "mixed")
    if s["detail"] not in DETAIL_NOTE:
        s["detail"] = "medium"
    s["enforce"] = bool(s["enforce"])
    return s



def model_budget(style: dict, bones: int = 0) -> tuple:
    """Box budget for a model, scaled by how many bones it actually has.

    A flat total punishes articulation: a 15-bone boss needs more boxes than a
    4-bone prop at the same level of detail per part. The per-bone figure is
    the real control; the total is a ceiling derived from it.
    """
    lvl = normalize_style(style)["complexity"]
    base_total, per = BUDGET["model"][lvl]
    if bones > 0:
        derived = per * bones
        return max(base_total, derived), per
    return base_total, per



def size_budget_note(kind: str, style: dict, brief: str) -> str:
    """If the brief names a voxel size, say what that implies for the budget.

    A target like 144x152x192 is a volume the boxes have to cover. Stating the
    relationship stops the model from either pebble-dashing the shape with
    tiny boxes or trying to fill it with four.
    """
    if kind != "model" or not brief:
        return ""
    m = re.search(r"(\d{2,4})\s*[x\u00d7]\s*(\d{2,4})\s*[x\u00d7]\s*(\d{2,4})", brief)
    if not m:
        return ""
    dx, dy, dz = (int(g) for g in m.groups())
    lvl = normalize_style(style)["complexity"]
    total, per = BUDGET["model"][lvl]
    longest = max(dx, dy, dz)
    return (
        f"  SIZE TARGET: the brief says {dx}x{dy}x{dz} voxels. That is the envelope the\n"
        f"  boxes must fill, not a box count. With about {total} boxes to spend, each one\n"
        f"  averages roughly {max(1, longest // max(4, int(total ** (1/3)) * 2))} voxels on its longest side - so build with large\n"
        "  masses and add detail only where it reads. If you cannot cover the envelope\n"
        "  within the budget, say so in your plan line and cover it with fewer, bigger\n"
        "  boxes rather than silently going over.\n"
    )



def style_constraints_text(kind: str, style: dict, bones: int = 0, brief: str = "") -> str:
    """The style, written as limits a model can actually obey."""
    s = normalize_style(style)
    lvl = s["complexity"]
    if kind == "model":
        total, per = model_budget(style, bones)
    else:
        total, per = BUDGET.get(kind, BUDGET["model"])[lvl]
    out = [f"SHAPE BUDGET - complexity {lvl} of 5. These are limits, not suggestions.",
           f"  (shape budget revision {BUDGET_REV} - keep this id when you "
           "quote the rule a document was authored under.)"]

    if kind == "model":
        out.append(f"  At most {per} boxes per bone. Across the whole model, at most {total}.")
        if bones:
            out.append(f"  (Counted against the {bones} bone(s) the current design has. Adding bones")
            out.append("  raises the total, so articulate first and detail second.)")
        out.append("  Spend them on masses that read, not on filler.")
    elif kind == "prop":
        out.append(f"  Use at most {total} solids and at most {per} profiles beyond the first.")
    elif kind == "flora":
        out.append(f"  Use at most {total} parts (trunk(s), roots, branches, canopies and accents")
        out.append(f"  together), and at most {per} canopy lobes per canopy - more lobes is how")
        out.append("  an asymmetric crown is built, not more parts.")
    elif kind == "structure":
        out.append(f"  Describe the building in at most {total} statements (rooms, fills, stairs);")
        out.append(f"  at most {per} of them may be free-form place runs of individual cells.")
    else:
        out.append(f"  Use at most {total} layers.")

    cap = ASPECT_CAP[s["proportions"]]
    if kind in ("model", "prop"):
        if s["proportions"] == "cubic":
            out.append("  PROPORTIONS: cubic. Keep every box roughly chunky - its longest side")
            out.append(f"  may be at most {cap:g}x its shortest. No thin plates, no long rods.")
        elif s["proportions"] == "mixed":
            out.append("  PROPORTIONS: mixed. Boxes may be elongated or slab-like up to")
            out.append(f"  {cap:g}x long-to-short. Vary them; do not make everything a cube.")
        else:
            out.append("  PROPORTIONS: elongated. Any aspect ratio is allowed - thin plates,")
            out.append("  long rods and wide slabs are all encouraged where they read well.")

    if s["symmetry"] != "none" and kind in ("model", "prop"):
        if s["symmetry"] == "mirror-x":
            out.append("  SYMMETRY: mirror across X. Every shape placed left of centre must have")
            out.append("  a matching shape the same distance right of centre. Centred shapes must")
            out.append("  straddle x=0 evenly.")
        elif s["symmetry"] == "mirror-z":
            out.append("  SYMMETRY: mirror across Z, front to back, by the same rule.")
        else:
            out.append("  SYMMETRY: radial. Repeat the motif evenly around the vertical axis.")

    notes = DETAIL_NOTE_TEXTURE if kind == "texture" else DETAIL_NOTE
    out.append(f"  DETAIL: {s['detail']}. {notes[s['detail']]}")
    return "\n".join(out)



def _boxes_of(result) -> list:
    """Every box as (bone_name, (x0,y0,z0), (x1,y1,z1))."""
    out = []
    doc = result.doc
    if result.kind == "model":
        bones = doc.bones.values() if isinstance(doc.bones, dict) else (doc.bones or [])
        for bone in bones:
            nm = getattr(bone, "name", "?")
            for bx in getattr(bone, "boxes", []) or []:
                a = tuple(getattr(bx, "lo", ()) or ())
                b = tuple(getattr(bx, "hi", ()) or ())
                if len(a) == 3 and len(b) == 3:
                    lo = tuple(min(a[i], b[i]) for i in range(3))
                    hi = tuple(max(a[i], b[i]) for i in range(3))
                    out.append((nm, lo, hi))
    return out



# Keys designbridge's box statement actually honours. Anything else is
# parsed and then dropped on the floor with no diagnostic, which is how a
# model can write rot=(0,45,0) or material_id=iron, be told nothing, and
# ship an axis-aligned untextured box believing it worked.
BOX_KEYS_HONOURED = {"from", "to", "color"}


BONE_KEYS_HONOURED = {"parent", "pivot"}


SILENT_KEY_HINT = {
    "rot": "designbridge has no rotated boxes. Build the shape from axis-aligned "
           "boxes, or rotate the whole bone with an animation key.",
    "rotation": "same as rot - not supported on a box.",
    "material_id": "materials are not part of the model grammar. Colour the box with "
                   "color=#rrggbb, and bind a texture at the Studio level.",
    "material": "see material_id.",
    "emissive": "there is no emissive channel. A bright saturated colour is the only "
                "way to read as glowing, and it is only a visual approximation.",
    "emissive_channel": "see emissive.",
    "glow": "see emissive.",
    "socket": "sockets are not a statement. An empty bone at the socket position is "
              "the closest thing, and it carries no semantics for the engine.",
    "size": "boxes are defined by two corners: use from= and to=.",
    "origin": "boxes are defined by two corners: use from= and to=.",
    "uv": "UVs are not expressible here.",
    "texture": "a box cannot name a texture in this grammar.",
}



def check_unknown_keys(dsl: str) -> list:
    """Flag attributes the compiler will silently discard.

    This is a Studio-side lint because designbridge does not warn: it parses
    the key, finds no handler, and moves on. Silence is the dangerous part -
    the author has no way to learn their instruction did nothing.
    """
    issues = []
    seen = set()
    for n, raw in enumerate(dsl.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        head = line.split()[0].lower()
        if head == "box":
            honoured, what = BOX_KEYS_HONOURED, "box"
        elif head == "bone":
            honoured, what = BONE_KEYS_HONOURED, "bone"
        else:
            continue
        for key in re.findall(r"(?:^|\s)([A-Za-z_][\w.]*)\s*=", line):
            k = key.lower()
            if k in honoured or k in seen:
                continue
            seen.add(k)
            hint = SILENT_KEY_HINT.get(k, f"the {what} statement has no '{key}' attribute.")
            issues.append((
                "WARN",
                f"line {n}: '{key}=' on a {what} is accepted by the parser and then "
                f"DISCARDED - it has no effect",
                hint,
            ))
    return issues



def check_style(result, style: dict) -> list:
    """Re-measure the compiled document against the declared style.

    Returns a list of (severity, message, fix) for anything that broke the
    budget. This is what makes the controls binding rather than decorative:
    the model is told the limits, and then the limits are actually checked.
    """
    s = normalize_style(style)
    if not s["enforce"]:
        return []
    kind = result.kind
    lvl = s["complexity"]
    issues = []

    if kind == "model":
        boxes = _boxes_of(result)
        nbones = len({nm for nm, _, _ in boxes}) or 0
        total_cap, per_cap = model_budget(style, nbones)
    else:
        total_cap, per_cap = BUDGET.get(kind, BUDGET["model"])[lvl]

    if kind == "model":
        if len(boxes) > total_cap:
            issues.append(("WARN",
                f"complexity {lvl} allows {total_cap} boxes, this model has {len(boxes)}",
                f"merge or remove {len(boxes) - total_cap} box(es), or raise complexity"))
        per_bone = {}
        for nm, _, _ in boxes:
            per_bone[nm] = per_bone.get(nm, 0) + 1
        for nm, n in sorted(per_bone.items()):
            if n > per_cap:
                issues.append(("WARN",
                    f"bone '{nm}' has {n} boxes, complexity {lvl} allows {per_cap} per bone",
                    f"simplify '{nm}' to {per_cap} box(es) or raise complexity"))

        cap = ASPECT_CAP[s["proportions"]]
        if cap:
            for nm, lo, hi in boxes:
                d = sorted(max(1e-6, hi[i] - lo[i]) for i in range(3))
                ratio = d[2] / d[0]
                if ratio > cap + 1e-6:
                    issues.append(("WARN",
                        f"box in '{nm}' is {ratio:.1f}x long-to-short, '{s['proportions']}' allows {cap:g}x",
                        "even out that box's proportions, or set proportions to elongated"))
                    break   # one is enough; the model gets the point

        if s["symmetry"] in ("mirror-x", "mirror-z"):
            ax = 0 if s["symmetry"] == "mirror-x" else 2
            def key(lo, hi):
                return tuple(round(v, 2) for v in (lo + hi))
            have = {}
            for nm, lo, hi in boxes:
                have[key(lo, hi)] = have.get(key(lo, hi), 0) + 1
            unmatched = 0
            for nm, lo, hi in boxes:
                mlo = list(lo); mhi = list(hi)
                mlo[ax], mhi[ax] = -hi[ax], -lo[ax]
                if have.get(key(tuple(mlo), tuple(mhi)), 0) == 0:
                    unmatched += 1
            if unmatched:
                issues.append(("WARN",
                    f"{unmatched} box(es) have no {s['symmetry']} counterpart",
                    f"mirror them across {'X' if ax == 0 else 'Z'}, or set symmetry to none"))

    elif kind == "prop":
        n = len(getattr(result.doc, "parts", []) or [])
        if n > total_cap:
            issues.append(("WARN",
                f"complexity {lvl} allows {total_cap} part(s), this design has {n}",
                f"combine parts, or raise complexity"))

    else:  # texture
        n = len(getattr(result.doc, "layers", []) or [])
        if n > total_cap:
            issues.append(("WARN",
                f"complexity {lvl} allows {total_cap} layers, this texture has {n}",
                "merge layers, or raise complexity"))

    return issues



def style_report_block(issues: list, style: dict) -> str:
    """Render the style findings to append to the compiler's own report."""
    s = normalize_style(style)
    head = (f"STUDIO STYLE CHECK - complexity {s['complexity']}/5, "
            f"{s['proportions']} proportions, symmetry {s['symmetry']}, {s['detail']} detail")
    if not s["enforce"]:
        return f"\n{head}\n  (enforcement off - not checked)\n"
    if not issues:
        return f"\n{head}\n  PASS: within budget.\n"
    lines = [f"\n{head}", f"  {len(issues)} style issue(s) - these are budget warnings, not compiler errors:"]
    for sev, msg, fix in issues:
        lines.append(f"  [{sev}] {msg}")
        lines.append(f"         FIX: {fix}")
    return "\n".join(lines) + "\n"
