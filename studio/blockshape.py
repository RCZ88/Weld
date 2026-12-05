"""One-block-shape envelope measurement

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

from studio.compile_bridge import compile_source



# A block shape is a model in a one-block envelope on the 1/8 m grid. 16
# voxels is a metre, so the envelope is 0..16 and the grid step is 2. That is
# the whole trick: no new compiler, no new grammar, just a constraint and an
# exporter the engine's shape mesher can read.
BLOCK_ENVELOPE = 16          # voxels across one block


BLOCK_GRID = 2               # 1/8 m, in voxels



# ---------------------------------------------------------------------------
# THE STACKING GRID (2026.12.5-2) - the operator's greatest-common-divisor
# idea, made law: "find the pixel or whatever the measurement of the thing
# is, find the greatest common divisor of the sizes, so that every
# combination of blocks and permutations can fit properly without any gaps."
#
# Every core world form is one cell wide and some fraction of a cell tall.
# Measured in 1/8-block steps the heights are whole numbers, and the GCD of
# those numbers is the finest grid on which ANY stack of ANY forms lands
# flush - no gap, no overlap, whatever the permutation. For the twelve core
# forms that GCD is 2 eighths (a quarter block): a cube (8) on a slab (4) on
# a plate (2) tops out at 14 eighths, and the next plate fits flush at 16.
# ---------------------------------------------------------------------------
FORM_HEIGHTS_EIGHTHS = {
    "cube": 8, "slab_half": 4, "plate_quarter": 2, "stair": 8, "slope_45": 8,
    "slope_corner": 8, "chamfer_edge": 8, "column": 8, "girder": 8,
    "corbel_arch": 8, "channel_trough": 8, "trim_edge": 2,
}


def gcd_eighths(values) -> int:
    """The GCD of sizes measured in 1/8-block steps (whole numbers).

    gcd(8, 4) = 4 -> half-block steps; gcd(8, 4, 2) = 2 -> quarter-block
    steps; an empty set falls back to 8 (whole blocks)."""
    from math import gcd as _gcd
    vals = []
    for v in values or []:
        try:
            n = int(round(float(v)))
        except Exception:
            continue
        if n > 0:
            vals.append(n)
    g = 0
    for n in vals:
        g = _gcd(g, n)
    return g or 8


def stacking_grid_eighths(forms=None) -> int:
    """The flush-stacking grid for a set of form names: the GCD of their
    heights in eighths. `forms=None` measures ALL core forms, which is the
    grid the world builder snaps to."""
    if forms:
        heights = [FORM_HEIGHTS_EIGHTHS.get(str(f).strip().lower(), 8)
                   for f in forms]
    else:
        heights = list(FORM_HEIGHTS_EIGHTHS.values())
    return gcd_eighths(heights)


def stacking_contract_text() -> str:
    """The paragraph prompts and docs quote: how mixed shapes stack flush."""
    g = stacking_grid_eighths()
    return (
        "FLUSH STACKING - the stacking grid is the greatest common divisor of "
        f"the shapes' heights: {g}/8 of a block here. Any shape may sit on any "
        "other shape and on any raised position that is a multiple of "
        f"{g}/8: a cube on a slab tops out at 8+4=12 eighths, a slab on a "
        "plate at 6, a plate on a plate on a plate at 6 - all flush. When "
        "placing beside (not on) a raised shape, use the SAME base height as "
        "the neighbour so the row stays flush instead of dropping to the "
        "floor. Block cells carry an optional yoff (a multiple of "
        f"{g}/8, 0 <= yoff < 1) that lifts the shape inside its cell; the "
        "world builder and the ops both honour it.")



def blockshape_block(faces_on: bool = True) -> str:
    """The contract for authoring a non-cube block rather than a character."""
    L = ["YOU ARE AUTHORING A BLOCK SHAPE, NOT A CHARACTER",
         f"  Everything must sit inside ONE block: 0 to {BLOCK_ENVELOPE} on x, y and z.",
         f"  Every coordinate must land on the 1/8 m grid, so a multiple of"
         f" {BLOCK_GRID}:",
         f"  0, {BLOCK_GRID}, {BLOCK_GRID*2}, ... {BLOCK_ENVELOPE}. Nothing between.",
         "",
         "  Think in eighths of a block, not in pixels:",
         "    a half slab      from=(0,0,0)  to=(16,8,16)",
         "    a quarter plate  from=(0,0,0)  to=(16,4,16)",
         "    a thin rail      from=(0,0,6)  to=(16,10,10)",
         "    a stair          two boxes: (0,0,0)-(16,8,16) and (0,8,0)-(16,16,8)",
         "",
         "  Use as few boxes as the shape needs. A stair is two. A pipe with a",
         "  flange is three. Twelve boxes for a block is a mistake.",
         "",
         "  ONE bone, named for the block, holding every box. Bones are for",
         "  things that move; a block does not. Do not write an animation.",
         "",
         "  The block is placed by the world, so build it in place: the origin",
         "  is the block's own corner, not the centre. A wall-mounted shape",
         "  still occupies the same envelope; orientation is the engine's job."]
    if faces_on:
        L += ["",
              "  TEXTURES AND SIZE. Each box is textured by its colour slot, and the",
              "  texture is laid on at a fixed density - one tile per block - rather",
              "  than stretched to fit the box. So a half-height slab shows the",
              "  bottom half of the tile and a thin rail shows a narrow strip of it,",
              "  which is what you want: the grain stays the same size whatever the",
              "  box. Never compensate for this in the geometry.",
              "",
              "  Give a face its own look by giving that box its own colour, then the",
              "  operator binds a texture to that colour. A recessed lens is its own",
              "  small box in its own colour, not a painted-on detail."]
    return "\n".join(L)



def structure_form_name(form_id):
    try:
        import structurebridge as sb_core
        return sb_core.FORMS[int(form_id)][0]
    except Exception:
        return ""



def blockshape_report(dsl: str) -> dict:
    """Check a block shape against the envelope and the 1/8 m grid."""
    res = compile_source(dsl)
    if not res.ok or res.kind != "model":
        return {"ok": False, "reason": "not a compiling model document",
                "violations": [], "boxes": 0}
    doc = res.doc
    bad, n, spans = [], 0, []
    for bname, bone in (doc.bones or {}).items():
        for bx in (getattr(bone, "boxes", None) or []):
            lo = getattr(bx, "lo", None) or getattr(bx, "frm", None)
            hi = getattr(bx, "hi", None) or getattr(bx, "to", None)
            if not lo or not hi:
                continue
            n += 1
            spans.append((tuple(lo), tuple(hi)))
            for axis, (a, b) in enumerate(zip(lo, hi)):
                ax = "xyz"[axis]
                for v, which in ((a, "from"), (b, "to")):
                    if v < 0 or v > BLOCK_ENVELOPE:
                        bad.append(f"{bname}: {which}.{ax}={v:g} is outside the "
                                   f"0..{BLOCK_ENVELOPE} block envelope")
                    elif abs(v / BLOCK_GRID - round(v / BLOCK_GRID)) > 1e-6:
                        bad.append(f"{bname}: {which}.{ax}={v:g} is off the 1/8 m grid "
                                   f"(use a multiple of {BLOCK_GRID})")
    bones = len(doc.bones or {})
    if bones > 1:
        bad.append(f"{bones} bones - a block shape uses one, since nothing moves")
    if getattr(doc, "anims", None):
        bad.append("this block has an animation; blocks do not move")
    return {"ok": not bad, "violations": bad[:24], "boxes": n, "bones": bones,
            "envelope": BLOCK_ENVELOPE, "grid": BLOCK_GRID, "spans": spans[:64]}



def shape_json(name: str, dsl: str, bindings: dict) -> str:
    """The block shape in the engine's own terms: worldBoxes on the 1/8 grid."""
    rep = blockshape_report(dsl)
    boxes = []
    for lo, hi in rep.get("spans", []):
        boxes.append({
            "from": [round(v / BLOCK_ENVELOPE, 5) for v in lo],
            "to": [round(v / BLOCK_ENVELOPE, 5) for v in hi],
            "fromEighths": [int(round(v / BLOCK_GRID)) for v in lo],
            "toEighths": [int(round(v / BLOCK_GRID)) for v in hi],
        })
    return json.dumps({
        "format": "strata.blockshape.v1",
        "name": name,
        "unit": "block",
        "grid": 8,
        "note": "from/to are fractions of one block; fromEighths/toEighths are "
                "1/8 m steps for the shape mesher and collision worldBoxes.",
        "valid": rep["ok"],
        "violations": rep["violations"],
        "boxes": boxes,
        "materials": [{"color": k, "texture": v} for k, v in sorted((bindings or {}).items())],
    }, indent=2)
