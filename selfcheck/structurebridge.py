#!/usr/bin/env python3
"""structurebridge - buildings out of textured blocks.

The fourth track. A structure is a volume of cells; each cell carries one of
the Core 12 forms, an orientation, a material, and an optional cladding skin.
It compiles to the engine's 64-bit sparse cell record, so what this writes is
exactly what STRATA reads.

designbridge.py is imported, never edited: it supplies the PNG writer and the
software renderer, and it compiles the textures that materials bind to.

    python3 structurebridge.py check  ruin.sb
    python3 structurebridge.py build  ruin.sb --out ./out

The grammar composes volumes rather than listing cells, because a 24x12x24
building is 7,000 cells and nobody - model or human - writes that by hand.
"""
import argparse
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
for cand in (HERE, os.path.join(HERE, "selfcheck"), os.path.dirname(HERE)):
    if os.path.isfile(os.path.join(cand, "designbridge.py")):
        sys.path.insert(0, cand)
        break
try:
    import designbridge as db
except ImportError:
    db = None

# ---------------------------------------------------------------- Core 12
# Locked with the engine on 2026-11-27. Both sides read these numbers, so the
# FormLUT and this compiler cannot drift. Face bits: 0=+X 1=-X 2=+Y 3=-Y 4=+Z 5=-Z.
PX, NX, PY, NY, PZ, NZ = 1, 2, 4, 8, 16, 32
ALL_FACES = PX | NX | PY | NY | PZ | NZ

FACE_NAMES = {"+x": PX, "-x": NX, "+y": PY, "-y": NY, "+z": PZ, "-z": NZ}
FACE_NORMAL = {PX: (1, 0, 0), NX: (-1, 0, 0), PY: (0, 1, 0),
               NY: (0, -1, 0), PZ: (0, 0, 1), NZ: (0, 0, -1)}


def _box(x0, y0, z0, x1, y1, z1):
    """A convex piece as half-spaces: (nx,ny,nz,d) meaning n.p <= d."""
    return [(-1, 0, 0, -x0), (1, 0, 0, x1),
            (0, -1, 0, -y0), (0, 1, 0, y1),
            (0, 0, -1, -z0), (0, 0, 1, z1)]


def _clip(piece, plane):
    return piece + [plane]


FORMS = [
    # name,            ori, pieces,                                            support,    fluid,    seal,              claddable,        mass
    ("cube",             1, [_box(0, 0, 0, 1, 1, 1)],                          "STD",      "SOLID",  ALL_FACES,         ALL_FACES,        1.00),
    ("slab_half",        6, [_box(0, 0, 0, 1, .5, 1)],                         "STD",      "SOLID",  NY,                NY,               0.50),
    ("plate_quarter",    6, [_box(0, 0, 0, 1, .25, 1)],                        "NON_LOAD", "SOLID",  NY,                NY,               0.25),
    ("stair",           12, [_box(0, 0, 0, 1, .5, 1), _box(0, .5, .5, 1, 1, 1)], "STD",    "SOLID",  NY | PZ,           NY | PZ,          0.75),
    ("slope_45",        12, [_clip(_box(0, 0, 0, 1, 1, 1), (0, 1, -1, 0))],     "STD",     "SOLID",  NY | PZ,           NY | PZ,          0.50),
    ("slope_corner",    24, [_clip(_clip(_box(0, 0, 0, 1, 1, 1), (-1, 1, 0, 0)), (0, 1, -1, 0))],
                                                                                "STD",     "SOLID",  NY,                NY,               0.33),
    ("chamfer_edge",    12, [_clip(_box(0, 0, 0, 1, 1, 1), (0, 1, -1, .75))],   "STD",     "SOLID",  NY | PZ,           NY | PZ,          0.97),
    ("column",           3, [_box(.125, 0, .125, .875, 1, .875)],              "COLUMN",   "SOLID",  0,                 0,                0.56),
    ("girder",           3, [_box(.3125, 0, .3125, .6875, 1, .6875)],          "SPAN",     "PASS",   0,                 0,                0.14),
    ("corbel_arch",     12, [_box(0, .75, 0, 1, 1, 1), _box(0, 0, .75, 1, .75, 1),
                             _box(0, .5, .5, 1, .75, .75)],                     "BRACKET", "PASS",   PY | PZ,           PY | PZ,          0.50),
    ("channel_trough",  12, [_box(0, 0, 0, 1, .25, 1), _box(0, .25, 0, .25, 1, 1),
                             _box(.75, .25, 0, 1, 1, 1)],                       "STD",     "FLOW_Z", NY | PX | NX,      NY | PX | NX,     0.63),
    ("trim_edge",       12, [_box(0, 0, .75, 1, .25, 1)],                      "NON_LOAD", "PASS",   0,                 0,                0.06),
    # Form ID 12 is RESERVED for STRATA v8.0's NATURAL_COLUMN (2026.12.4-8):
    # the engine's bf.ShapeMesher owns FormLUT row 12, and DesignBridge
    # must never collide with it. GROUND_EXTEND and DIAG_BRACE_45 - which
    # used to sit at 12 and 13 - moved to 13 and 14, so engine indices
    # 0-11 are the Core 12, 12 is the engine's natural column, and 13/14
    # are the DesignBridge additions. The engine's FormLUT needs rows 13
    # and 14 with these same piece definitions (see CHANGELOG).
    ("natural_column",    1, [_box(.155, 0, .155, .845, .30, .845),
                             _box(.22, .30, .22, .78, .62, .78),
                             _box(.29, .62, .29, .71, .88, .71),
                             _box(.38, .88, .38, .62, 1, .62)],       "COLUMN",   "SOLID",  NY,                NY,               0.52),
    ("ground_extend",    1, [_box(0, 0, 0, 1, .3, 1),
                             _box(.08, .3, .08, .92, .65, .92),
                             _box(.16, .65, .16, .84, 1, .84)],             "STD",      "SOLID",  NY,                NY,               0.78),
    ("diag_brace_45",   12, [_clip(_clip(_box(0, 0, 0, 1, 1, 1), (0, -1, -1, .5)),
                                     (0, 1, 1, 1.5))],                      "BRACKET",  "SOLID",  NY | PZ,           NY | PZ,          0.35),
]
FORM_ID = {f[0]: i for i, f in enumerate(FORMS)}

# The engine-parity table (2026.12.4-8): which FormLUT index each form
# lands on. NATURAL_COLUMN is ID 12 because STRATA v8.0 owns that row
# with its own geometry; the two DesignBridge additions follow at 13/14.
CORE_FORM_COUNT = 12          # IDs 0-11: the locked Core 12
ENGINE_NATURAL_COLUMN_ID = 12 # ID 12: STRATA v8.0's NATURAL_COLUMN

# (2026.12.19-3) THE FRACTIONAL TOP. natural_column (Form 12) carries a
# fractional TOP SURFACE: bits 6..9 of the ori VALUE hold H in 1..15, and
# the column's piece stack is scaled so its top surface lands at H/16 of
# the cell (H absent/0 = the ordinary full-height column). This is the
# second of the two fractional systems - Block Shape Mode authors whole
# non-cube BLOCKS inside a one-block envelope on the 1/8 m grid; this one
# fractions the TOP of a placed natural_column cell in 1/16 steps, which
# is how a crown surface stops being one flat plane and a snapped trunk
# top stops being a flat cut. The 64-bit packed record keeps its frozen
# layout: the ori field stays 5 bits (the low bits of the value), and H
# is packed into the free nibble at bits 55..58 (above light, 51..54),
# so every cell of every existing document packs byte-identically.
NATURAL_COLUMN_ID = ENGINE_NATURAL_COLUMN_ID


def nc_top_frac(form_id, ori):
    """H (1..15) if this cell is a natural_column with a fractional top
    (bits 6..9 of the ori value), else 0. Top surface lands at H/16."""
    if form_id == NATURAL_COLUMN_ID and ori >= 64:
        return (ori >> 6) & 0xF
    return 0


# ---------------------------------------------------------------- rotations
def _rotations():
    """The 24 proper rotations of a cube, as integer 3x3 matrices.

    Index 0 is the identity, which is why a plain cube has one valid
    orientation and everything else is a permutation of the axes.
    """
    def mul(a, b):
        return tuple(tuple(sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3))
                     for i in range(3))
    I = ((1, 0, 0), (0, 1, 0), (0, 0, 1))
    rx = ((1, 0, 0), (0, 0, -1), (0, 1, 0))
    ry = ((0, 0, 1), (0, 1, 0), (-1, 0, 0))
    seen, out = set(), []
    stack = [I]
    while stack:
        m = stack.pop()
        if m in seen:
            continue
        seen.add(m)
        out.append(m)
        stack.append(mul(rx, m))
        stack.append(mul(ry, m))
    # A stable order so an orientation index means the same thing every run.
    out.sort()
    out.remove(I)
    return [I] + out


ROT = _rotations()


def rot_point(m, p):
    """Rotate a point of the unit cell about its centre."""
    c = [p[i] - 0.5 for i in range(3)]
    r = [sum(m[i][j] * c[j] for j in range(3)) for i in range(3)]
    return tuple(r[i] + 0.5 for i in range(3))


def rot_point_inv(m, p):
    """The inverse of rot_point: a rotated point back into piece space.

    The rotation matrices are proper (orthonormal, det=1), so the inverse
    is the transpose. Needed by the geometric contact test, which takes a
    point on a cell's shared face and asks whether the piece AS RENDERED
    (post-rotation) occupies it."""
    c = [p[i] - 0.5 for i in range(3)]
    r = [sum(m[j][i] * c[j] for j in range(3)) for i in range(3)]
    return tuple(r[i] + 0.5 for i in range(3))


# ---------------------------------------------------------------- semantic ori
# (R8) ROT's order is frozen - `out.sort()` stays, because a numeric ori
# is a byte on the wire and legacy documents must keep their meaning
# byte-for-byte. What authors never had is NAMES for the matrices they
# actually mean. SEMANTIC_ROT is written out in full on purpose: every
# entry is a matrix you can check by hand against the compass axes the
# grid itself uses (+X east, +Z north, +Y up), and semantic_ori()
# composes them and returns the composed matrix's INDEX IN ROT, so the
# packed cell record never changes shape.
#
# The trap the old stairs map fell into: ROT[1] is diag(-1,-1,1), a 180
# degree roll about Z - a VERTICAL FLIP. It is not "east". The stair map
# {north:0, east:1, south:2, west:3} handed facing=east that matrix and
# the stair rendered upside-down (its own derived name for ori 1 is
# "solid-high:north"). Facing is a yaw about +Y, and the yaw that faces
# east is ROT[15] - which for the stair form renders identically to the
# in-range ori 6 ("solid-low:east").
SEMANTIC_ROT = {
    # yaw about +Y (up): where a form's high side faces. north is +Z.
    "identity":   ((1, 0, 0), (0, 1, 0), (0, 0, 1)),
    "yaw_north":  ((1, 0, 0), (0, 1, 0), (0, 0, 1)),      # no turn
    "yaw_east":   ((0, 0, 1), (0, 1, 0), (-1, 0, 0)),     # +90 about Y
    "yaw_south":  ((-1, 0, 0), (0, 1, 0), (0, 0, -1)),    # 180 about Y
    "yaw_west":   ((0, 0, -1), (0, 1, 0), (1, 0, 0)),     # -90 about Y
    # lying axes (beams): where +Y (up) is carried to
    "axis_y":     ((1, 0, 0), (0, 1, 0), (0, 0, 1)),      # stays upright
    "axis_x":     ((0, 1, 0), (-1, 0, 0), (0, 0, 1)),     # roll 90 about Z
    "axis_z":     ((1, 0, 0), (0, 0, -1), (0, 1, 0)),     # roll 90 about X
    # flips: 180 degrees about the named world axis. flip_z is the
    # upside-down that KEEPS a north-facing form facing north - it is
    # ROT[1], the very matrix the old stairs map mistook for "east".
    "flip_x":     ((1, 0, 0), (0, -1, 0), (0, 0, -1)),
    "flip_y":     ((-1, 0, 0), (0, 1, 0), (0, 0, -1)),    # same as yaw_south
    "flip_z":     ((-1, 0, 0), (0, -1, 0), (0, 0, 1)),
}
_ROT_INDEX = {m: i for i, m in enumerate(ROT)}
_FACING_YAW = {"north": "yaw_north", "east": "yaw_east",
               "south": "yaw_south", "west": "yaw_west"}
_CANON_CACHE = {}


def _matmul(a, b):
    """a.b for the integer 3x3 tuples ROT is built from."""
    return tuple(tuple(sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3))
                 for i in range(3))


def _canonical_ori(form_id, rot_idx):
    """The form's own orientation index for the shape ROT[rot_idx] renders.

    A form's orientation count (FORMS[f][1]) is smaller than 24 whenever
    the shape has symmetry - the stair has a half-turn symmetry, the
    square column a quarter-turn - and its valid indices are
    0..count-1, each indexing ROT directly. A semantic composition can
    land anywhere in the 24; this walks back to the lowest in-range
    index whose RENDERED shape is identical (face_grids samples the real
    geometry, the same proof ORI_SEMANTICS uses). Returns None when the
    form cannot express that shape at all - a square column cannot lie
    along X within its 3 locked orientations, and saying so beats a
    silent clamp."""
    key = (form_id, rot_idx)
    if key in _CANON_CACHE:
        return _CANON_CACHE[key]
    nori = FORMS[form_id][1]
    hit = rot_idx if 0 <= rot_idx < nori else None
    if hit is None:
        want = face_grids(form_id, rot_idx)
        for ori in range(nori):
            if face_grids(form_id, ori) == want:
                hit = ori
                break
    _CANON_CACHE[key] = hit
    return hit


def semantic_ori(form_name, facing=None, axis=None, flip=False,
                 doc=None, line=0):
    """Resolve facing=/axis=/flip= into an orientation index.

    Composes the named matrices from SEMANTIC_ROT - axis first (the beam
    lies down), then flip (upside-down, about the world Z axis), then
    facing (the yaw that turns it to the compass) - looks the product up
    in ROT, and canonicalises into the form's own valid orientation
    range, so the value returned renders exactly the geometry asked for
    while the packed record keeps its frozen layout. Numeric ori= never
    passes through here and keeps its byte-for-byte meaning.

    Returns 0 (with a diagnostic) when the request names something the
    form cannot express.
    """
    fname = form_name if form_name in FORM_ID else "cube"
    # Composition: axis, then flip, then facing - each new semantic
    # multiplies from the LEFT, so in point order the beam lies down
    # first, is inverted second, and is turned to the compass LAST (the
    # yaw must rotate the already-flipped shape, or an upside-down
    # east stair would come out facing west).
    m = SEMANTIC_ROT["identity"]
    if axis is not None:
        key = "axis_" + str(axis).strip().lower()
        if key not in SEMANTIC_ROT:
            if doc is not None:
                doc.err(line, f"axis={axis} is not x, y or z",
                        "axis=x lays a beam east-west, axis=z north-south, "
                        "axis=y is upright")
            return 0
        m = _matmul(SEMANTIC_ROT[key], m)
    if flip:
        m = _matmul(SEMANTIC_ROT["flip_z"], m)
    if facing is not None:
        f = str(facing).strip().lower()
        if f not in _FACING_YAW:
            if doc is not None:
                doc.err(line, f"facing={facing} is not a compass direction",
                        "facing=north|east|south|west - the direction the "
                        "form's high side points")
            return 0
        m = _matmul(SEMANTIC_ROT[_FACING_YAW[f]], m)
    idx = _ROT_INDEX.get(m, 0)
    canon = _canonical_ori(FORM_ID[fname], idx)
    if canon is None:
        nori = FORMS[FORM_ID[fname]][1]
        if doc is not None:
            doc.err(line,
                    f"{fname} cannot be oriented that way within its "
                    f"{nori} locked orientation(s)",
                    "the Core 12 orientation counts are locked with the "
                    "engine; try another form, or a numeric ori= that "
                    f"exists (0..{nori - 1})")
        return 0
    return canon


def _resolve_ori(form_name, kw, doc, ln):
    """ori= exactly as before, or the semantic facing=/axis=/flip= beside it.

    The semantic keys are the author-facing way to say what the geometry
    means without memorising wire indices; a numeric ori= keeps its
    frozen meaning untouched. When both are given the semantic wins - it
    is the more specific intent - and the clash is reported so nothing
    changes silently."""
    if not any(k in kw for k in ("facing", "axis", "flip")):
        return ori_index(form_name, kw.get("ori", 0), doc, ln)
    if str(kw.get("ori", "0")).strip() not in ("", "0") and doc is not None:
        doc.warn(ln, "ori= was ignored because facing=/axis=/flip= is also set",
                 "give either the numeric ori= or the semantic keys, not both")
    return semantic_ori(
        form_name,
        facing=kw.get("facing"), axis=kw.get("axis"),
        flip=str(kw.get("flip", "")).strip().lower() in ("1", "true", "yes"),
        doc=doc, line=ln)


# ---------------------------------------------------------------- shape contact
# Cell-adjacency is NOT contact. A slab_half stacked under a slab_half leaves
# a real half-cell gap between the two; a girder running beside a column
# shares a wall of the grid but none of its geometry. The engine treats
# neighbours as joined, so a "connected" tree could still be floating parts
# with air between them. This section samples the ACTUAL shape.
FACE_SAMPLES = 5          # 5x5 samples across each shared square face
_FACE_FRACS = [(i + 0.5) / FACE_SAMPLES for i in range(FACE_SAMPLES)]
# Sample inset: contacts narrower than one sample band (~20% of a face) are
# treated as edge/corner kisses - not a robust structural connection.
_FACE_GRID_CACHE = {}
_face_grid_cache = _FACE_GRID_CACHE   # face_grids reads this
_vol_com_cache = {}


def _point_in_pieces(pieces, p, m=None, eps=1e-9):
    """Is point p (unit-cell local) inside any half-space piece, honouring
    the cell's orientation? A clipped piece (slope, chamfer) is exact: the
    clip plane is just another half-space."""
    if m is not None:
        p = rot_point_inv(m, p)
    for piece in pieces:
        ok = True
        for n in piece:
            if n[0] * p[0] + n[1] * p[1] + n[2] * p[2] > n[3] + eps:
                ok = False
                break
        if ok:
            return True
    return False


def face_grids(form_id, ori):
    """For one form+orientation: a 5x5 occupancy sample per face.

    Returns {face_bit: grid} where grid[f1][f2] says whether that sample
    point on the face square is inside the rotated geometry. Cached per
    (form, ori) - the 24-rotation table is finite, so this costs a few
    hundred evaluations once and then it is a lookup."""
    key = (form_id, ori)
    hit = _face_grid_cache.get(key)
    if hit is not None:
        return hit
    pieces = FORMS[form_id][2]
    # bits 6..9 of a natural_column ori are the fractional top, never a
    # rotation; only the low bits index ROT (unchanged for every legacy
    # value, which is all ori < 24).
    rot_idx = (ori & 0x3F) if ori else 0
    frac = nc_top_frac(form_id, ori)
    m = ROT[rot_idx % len(ROT)] if rot_idx else None
    grids = {}
    # +X: face square y-z at local x=1 ; -X: at x=0 ; same pattern per axis.
    face_planes = {
        PX: (0, 1.0), NX: (0, 0.0),
        PY: (1, 1.0), NY: (1, 0.0),
        PZ: (2, 1.0), NZ: (2, 0.0),
    }
    for bit, (axis, coord) in face_planes.items():
        grid = []
        for f1 in _FACE_FRACS:
            row = []
            for f2 in _FACE_FRACS:
                p = [0.0, 0.0, 0.0]
                p[axis] = coord
                # the two tangent axes fill in order (y,z) / (x,z) / (x,y)
                others = [a for a in (0, 1, 2) if a != axis]
                p[others[0]], p[others[1]] = f1, f2
                inside = _point_in_pieces(pieces, tuple(p), m)
                if inside and frac:
                    # the fractional top caps the column at H/16 of the
                    # cell - a sample above that is air, honestly so
                    inside = p[1] <= frac / 16.0
                row.append(inside)
            grid.append(row)
        grids[bit] = grid
    _face_grid_cache[key] = grids
    return grids


def cells_touch(doc, a, b):
    """Do two face-neighbour cells share REAL geometric surface?

    Compares the sampled occupancy grids on the shared face: contact needs
    at least one sample inside both shapes. An edge or a corner (zero-area
    contact) never samples, which is exactly the rule the brief asks for -
    a mere edge or corner touch is not a robust connection."""
    ca = doc.cells.get(a)
    cb = doc.cells.get(b)
    if ca is None or cb is None:
        return False
    d = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
    if abs(d[0]) + abs(d[1]) + abs(d[2]) != 1:
        return False                      # only face neighbours can touch
    if d == (1, 0, 0):
        fa, fb = PX, NX
    elif d == (-1, 0, 0):
        fa, fb = NX, PX
    elif d == (0, 1, 0):
        fa, fb = PY, NY
    elif d == (0, -1, 0):
        fa, fb = NY, PY
    elif d == (0, 0, 1):
        fa, fb = PZ, NZ
    else:
        fa, fb = NZ, PZ
    ga = face_grids(ca.form, ca.ori)[fa]
    gb = face_grids(cb.form, cb.ori)[fb]
    for r in range(FACE_SAMPLES):
        ra, rb = ga[r], gb[r]
        for c in range(FACE_SAMPLES):
            if ra[c] and rb[c]:
                return True
    return False


# ---------------------------------------------------------------- semantic oris
# The rotation table is generated then sorted lexicographically, so integer
# ori values are NOT intuitive directions (slab_half ori=1 is the top-half
# flip; ori=4 is NOT, though any sane reading would expect it). Rather than
# reorder the table - which would silently break every engine FormLUT built
# on these numbers - each form's orientations are given VERIFIED semantic
# names, derived at import time from the same geometry the renderer draws.
# Compass axes: +X = east, -X = west, +Y = up, -Y = down, +Z = north,
# -Z = south. Every name below is asserted against the face grids, so a
# change in FORMS or ROT that breaks a mapping fails loudly here.
_AXIS_DOT = {"east": PX, "west": NX, "up": PY,
             "down": NY, "north": PZ, "south": NZ}   # name -> face bit


def _ori_probe(form_id, ori):
    """Fingerprint one orientation: per-face occupancy + VOLUME centre of
    mass. The mass centre comes from a 6x6x6 voxel sampling of the actual
    pieces (post-rotation), which is what separates an upright stair from
    an upside-down one - both touch the top and bottom faces, but their
    mass sits at opposite ends."""
    grids = face_grids(form_id, ori)
    occ = {name: any(any(row) for row in grids[bit])
           for name, bit in _AXIS_DOT.items()}
    vol_cache_key = (form_id, ori)
    hit = _vol_com_cache.get(vol_cache_key)
    if hit is not None:
        return occ, hit
    pieces = FORMS[form_id][2]
    m = ROT[ori % len(ROT)] if ori else None
    num = [0.0, 0.0, 0.0]
    den = 0
    n = 6
    for i in range(n):
        px = (i + 0.5) / n
        for j in range(n):
            py = (j + 0.5) / n
            for k in range(n):
                pz = (k + 0.5) / n
                p = (px, py, pz)
                if m is not None:
                    p = rot_point_inv(m, p)
                for piece in pieces:
                    ok = True
                    for pl in piece:
                        if pl[0] * p[0] + pl[1] * p[1] + pl[2] * p[2] > pl[3] + 1e-9:
                            ok = False
                            break
                    if ok:
                        num[0] += px; num[1] += py; num[2] += pz
                        den += 1
                        break
    com = tuple(num[t] / den for t in range(3)) if den else (0.5, 0.5, 0.5)
    _vol_com_cache[vol_cache_key] = com
    return occ, com


def _ori_names_for(form_name, pieces, nori):
    """Derive verified semantic descriptions for one form's orientations."""
    fid = FORM_ID[form_name]
    out = []
    for ori in range(nori):
        occ, com = _ori_probe(fid, ori)
        tags = []
        if com[1] > 0.62:
            tags.append("mass down")
        elif com[1] < 0.38:
            tags.append("mass up")
        for name, occupied in occ.items():
            if occupied:
                tags.append("solid " + name)
        out.append((ori, ", ".join(tags) or "symmetric"))
    return out


# The verified semantic table. Names chosen for what a BUILDER does with the
# piece; the `solid <face>` descriptions are the proof each index really
# points that way. Generated by probing the rendered geometry, not by hand.
def _build_ori_table():
    table = {}
    for name, nori, pieces, *_rest in FORMS:
        table[name] = {ori: desc for ori, desc in _ori_names_for(name, pieces, nori)}
    return table


ORI_SEMANTICS = _build_ori_table()


# The short, author-facing names. A form only gets a name where its own
# geometry has a real directional asymmetry; the mapping is verified by
# _ori_probe against the same pieces the renderer draws.
def _short_ori_names():
    short = {}

    def face_set(form, ori):
        occ, _ = _ori_probe(FORM_ID[form], ori)
        return {k for k, v in occ.items() if v}

    # slabs and plates: the solid half is at the bottom (default) or the top
    for nm in ("slab_half", "plate_quarter", "ground_extend"):
        short[nm] = {0: "base"} if nm == "ground_extend" else {}
        if nm == "ground_extend":
            continue
        for ori in range(FORMS[FORM_ID[nm]][1]):
            fs = face_set(nm, ori)
            if "up" in fs and "down" not in fs:
                short[nm][ori] = "top"
            elif "down" in fs and "up" not in fs:
                short[nm][ori] = "bottom"
            elif fs >= {"up", "down"}:
                short[nm][ori] = "full"
    # vertical beams: column and girder default upright; the other two oris
    # lay the beam along X (east-west) or Z (north-south)
    for nm in ("column", "girder"):
        short[nm] = {0: "upright"}
        f = FORM_ID[nm]
        for ori in range(1, FORMS[f][1]):
            occ, com = _ori_probe(f, ori)
            # an upright beam touches up+down faces only; a lying beam does not
            if occ["up"] and occ["down"] and not occ["east"] and not occ["west"] \
                    and not occ["north"] and not occ["south"]:
                short[nm][ori] = "upright"
            elif occ["east"] and occ["west"]:
                short[nm][ori] = "along_x"
            elif occ["north"] and occ["south"]:
                short[nm][ori] = "along_z"
            else:
                short[nm][ori] = f"ori={ori}"
    # stairs, slopes, arches, troughs, trims: 12/24 orientations made of a
    # vertical variant (which half carries the solid) plus a horizontal
    # facing (which side the high edge sits on). Named from the voxel mass
    # of the top half vs bottom half, and the compass quadrants of the
    # heavy half - so "solid-low:north" reads as: mass at the bottom, high
    # edge facing north. The mapping is derived, not hand-written.
    for nm in ("stair", "slope_45", "chamfer_edge", "corbel_arch",
               "channel_trough", "trim_edge", "slope_corner", "diag_brace_45"):
        f = FORM_ID[nm]
        pieces = FORMS[f][2]
        short[nm] = {}
        for ori in range(FORMS[f][1]):
            m = ROT[ori % len(ROT)] if ori else None
            top = {"ne": 0, "nw": 0, "se": 0, "sw": 0}
            bot = {"ne": 0, "nw": 0, "se": 0, "sw": 0}
            n = 6
            for i in range(n):
                for j in range(n):
                    for k in range(n):
                        px, py, pz = ((i + .5) / n, (j + .5) / n, (k + .5) / n)
                        p = (px, py, pz)
                        if m is not None:
                            p = rot_point_inv(m, p)
                        inside = False
                        for piece in pieces:
                            ok = True
                            for pl in piece:
                                if pl[0] * p[0] + pl[1] * p[1] + pl[2] * p[2] > pl[3] + 1e-9:
                                    ok = False
                                    break
                            if ok:
                                inside = True
                                break
                        if not inside:
                            continue
                        q = ("n" if pz >= 0.5 else "s") + ("e" if px >= 0.5 else "w")
                        (top if py >= 0.5 else bot)[q] += 1
            tot_top, tot_bot = sum(top.values()), sum(bot.values())
            if tot_top > tot_bot * 1.25:
                vert = "solid-high"
            elif tot_bot > tot_top * 1.25:
                vert = "solid-low"
            else:
                vert = "solid-mid"
            # Horizontal facing: the asymmetry may live in either half (an
            # upright stair's bottom slab is uniform, its top back-half is
            # not), so score both halves' north/south and east/west balance
            # and take the stronger imbalance.
            best_ratio, labels = 1.0, []
            for src in (top, bot):
                n_tot, s_tot = src["ne"] + src["nw"], src["se"] + src["sw"]
                e_tot, w_tot = src["ne"] + src["se"], src["nw"] + src["sw"]
                for pair, hi, lo in (((n_tot, s_tot), "north", "south"),
                                     ((e_tot, w_tot), "east", "west")):
                    a, b = max(pair), min(pair)
                    if a > 0 and (b == 0 or a / max(1, b) >= 1.6):
                        ratio = a / max(1, b)
                        lab = hi if pair[0] >= pair[1] else lo
                        if ratio > best_ratio:
                            best_ratio = ratio
                            labels = [lab]
                        elif ratio == best_ratio and lab not in labels:
                            labels.append(lab)
            if not labels and nm != "channel_trough":
                # Fallback for the diagonal cuts (chamfer, corner slopes):
                # the top face loses samples on the side that was cut away.
                grids = face_grids(f, ori)
                tf = grids[PY]              # rows over x, cols over z
                cols_n = sum(1 for r in tf for c_i, c in enumerate(r)
                             if c and c_i >= FACE_SAMPLES / 2)
                cols_s = sum(1 for r in tf for c_i, c in enumerate(r)
                             if c and c_i < FACE_SAMPLES / 2)
                rows_e = sum(1 for r_i, r in enumerate(tf) for c in r
                             if c and r_i >= FACE_SAMPLES / 2)
                rows_w = sum(1 for r_i, r in enumerate(tf) for c in r
                             if c and r_i < FACE_SAMPLES / 2)
                pairs = ((cols_n, cols_s, "north", "south"),
                         (rows_e, rows_w, "east", "west"))
                mx = max(max(p[0], p[1]) for p in pairs) or 1
                cut = [lo_side for a, b, hi_side, lo_side in pairs
                       if a < b and a < mx * 0.8]
                labels = ["cut:" + c for c in cut[:1]]
            if nm == "channel_trough" and not labels:
                # A trough's walls are a symmetric pair, so mass balance is
                # even either way; the real question is which axis the OPEN
                # channel runs along. Probe the mid-height void.
                n2 = 8

                def blocked(p):
                    if m is not None:
                        p = rot_point_inv(m, p)
                    for piece in pieces:
                        if all(pl[0] * p[0] + pl[1] * p[1] + pl[2] * p[2]
                               <= pl[3] + 1e-9 for pl in piece):
                            return True
                    return False

                runs = {"x": 0, "z": 0}
                for axis in ("x", "z"):
                    for i in range(n2):
                        for j in range(n2):
                            p = ((i + .5) / n2, 0.55, (j + .5) / n2) if axis == "x" \
                                else ((j + .5) / n2, 0.55, (i + .5) / n2)
                            if blocked(p):
                                runs[axis] += 1
                labels = ["channel:x" if runs["x"] < runs["z"] else "channel:z"]
            short[nm][ori] = vert + ":" + ("-".join(labels) if labels else "even")
    return short


ORI_SHORT = _short_ori_names()
# Reverse lookup: several indices can share a name (geometrically identical
# rotations - a centred square column about its own axis). Resolve to the
# LOWEST index so the default/identity orientation is what a name returns.
_ORI_LOOKUP = {form: {name: min(o for o, n2 in table.items() if n2 == name)
                      for name in {n2 for n2 in table.values()}}
               for form, table in ORI_SHORT.items()}


def ori_index(form_name, value, doc=None, line=0):
    """Accept a semantic name ('top', 'along_x', 'solid-low:north', ...) or
    an integer; return the verified integer index the engine expects.

    natural_column's fractional TOP is part of the value: bits 6..9 hold
    H in 1..15 (top surface at H/16 of the cell), low bits stay a valid
    orientation index (natural_column has exactly one: 0)."""
    nori = FORMS[FORM_ID[form_name]][1]
    table = _ORI_LOOKUP.get(form_name, {})

    def _nc_frac_value(v):
        """v as a natural_column ori with fractional top, else None."""
        if form_name == "natural_column" and v >= 64:
            h, low = (v >> 6) & 0xF, v & 0x3F
            if 1 <= h <= 15 and low < nori:
                return v
        return None

    if isinstance(value, int):
        # integers are range-checked too: a silent clamp hid the bug where
        # a slab was given ori=9 (out of 6) and simply rendered wrong.
        hit = _nc_frac_value(value)
        if hit is not None:
            return hit
        if 0 <= value < nori:
            return value
        if doc is not None:
            doc.err(line, f"ori={value} is out of range: {form_name} has "
                          f"{nori} orientation(s)",
                    f"valid: 0..{nori - 1} or a name like " +
                    ", ".join(sorted({str(v) for v in set(table.values())})[:6]))
        return 0
    s = str(value).strip().lower()
    if not s:
        return 0
    if s in table:
        return table[s]
    if s.isdigit():
        v = int(s)
        hit = _nc_frac_value(v)
        if hit is not None:
            return hit
        if v < nori:
            return v
        if doc is not None:
            doc.err(line, f"ori={v} is out of range: {form_name} has {nori} orientation(s)",
                    f"valid: 0..{nori - 1} or a name like " +
                    ", ".join(sorted({str(v) for v in set(table.values())})[:6]))
        return 0
    if doc is not None:
        doc.err(line, f"unknown orientation '{s}' for {form_name}",
                "known names: " + ", ".join(f"{k}={v}" for k, v in
                                            sorted(table.items(), key=lambda kv: kv[1])))
    return 0


def rot_faces(m, mask):
    """Carry a face mask through a rotation."""
    out = 0
    for bit, n in FACE_NORMAL.items():
        if not (mask & bit):
            continue
        r = tuple(sum(m[i][j] * n[j] for j in range(3)) for i in range(3))
        for b2, n2 in FACE_NORMAL.items():
            if all(abs(r[k] - n2[k]) < 1e-6 for k in range(3)):
                out |= b2
                break
    return out


# ---------------------------------------------------------------- geometry
def piece_tris(planes):
    """Triangles of a convex piece given as half-spaces n.p <= d.

    General enough to cover every Core 12 form from its own definition rather
    than hand-written meshes, which is what keeps the renderer honest about
    slopes and chamfers instead of drawing them as cubes.
    """
    pts = []
    n = len(planes)
    for i in range(n):
        for j in range(i + 1, n):
            for k in range(j + 1, n):
                a, b, c = planes[i], planes[j], planes[k]
                m = [list(a[:3]), list(b[:3]), list(c[:3])]
                rhs = [a[3], b[3], c[3]]
                det = (m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
                       - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
                       + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]))
                if abs(det) < 1e-9:
                    continue
                inv = []
                for r in range(3):
                    row = []
                    for cc in range(3):
                        sub = [[m[rr][ccc] for ccc in range(3) if ccc != r]
                               for rr in range(3) if rr != cc]
                        minor = sub[0][0] * sub[1][1] - sub[0][1] * sub[1][0]
                        row.append(((-1) ** (r + cc)) * minor / det)
                    inv.append(row)
                p = tuple(sum(inv[r][cc] * rhs[cc] for cc in range(3)) for r in range(3))
                if all(sum(pl[t] * p[t] for t in range(3)) <= pl[3] + 1e-6 for pl in planes):
                    if not any(all(abs(p[t] - q[t]) < 1e-6 for t in range(3)) for q in pts):
                        pts.append(p)
    tris = []
    for pl in planes:
        nvec = pl[:3]
        on = [p for p in pts if abs(sum(nvec[t] * p[t] for t in range(3)) - pl[3]) < 1e-6]
        if len(on) < 3:
            continue
        cx = tuple(sum(p[t] for p in on) / len(on) for t in range(3))
        # Build a 2D basis in the face plane so the ring can be ordered.
        ref = on[0]
        u = tuple(ref[t] - cx[t] for t in range(3))
        ul = math.sqrt(sum(c * c for c in u)) or 1.0
        u = tuple(c / ul for c in u)
        v = (nvec[1] * u[2] - nvec[2] * u[1],
             nvec[2] * u[0] - nvec[0] * u[2],
             nvec[0] * u[1] - nvec[1] * u[0])
        vl = math.sqrt(sum(c * c for c in v)) or 1.0
        v = tuple(c / vl for c in v)
        def ang(p):
            d = tuple(p[t] - cx[t] for t in range(3))
            return math.atan2(sum(d[t] * v[t] for t in range(3)),
                              sum(d[t] * u[t] for t in range(3)))
        ring = sorted(on, key=ang)
        for i in range(1, len(ring) - 1):
            tris.append((ring[0], ring[i], ring[i + 1]))
    return tris


_TRI_CACHE = {}


def form_tris(form_id, ori):
    key = (form_id, ori)
    if key in _TRI_CACHE:
        return _TRI_CACHE[key]
    rot_idx = (ori & 0x3F) if ori else 0
    frac = nc_top_frac(form_id, ori)
    m = ROT[rot_idx % len(ROT)]
    out = []
    for piece in FORMS[form_id][2]:
        for t in piece_tris(piece):
            pts = [rot_point(m, p) for p in t]
            if frac:
                # the fractional top: the planted stack is scaled so its
                # top surface sits at H/16 of the cell (base stays at 0)
                pts = [(p[0], p[1] * frac / 16.0, p[2]) for p in pts]
            out.append(tuple(pts))
    _TRI_CACHE[key] = out
    return out


# ---------------------------------------------------------------- document
class Cell:
    __slots__ = ("mat", "form", "ori", "clad", "cladmask", "crack", "light")

    def __init__(self, mat, form, ori=0, clad=0, cladmask=0, crack=0, light=0):
        self.mat, self.form, self.ori = mat, form, ori
        self.clad, self.cladmask, self.crack = clad, cladmask, crack
        self.light = light          # 0-15, emitted by this cell's material

    def packed(self):
        """The engine's 64-bit sparse cell record.

        Bits 0-50 are the locked Core 12 layout and are not touched. Light
        goes in 51-54, which were free: 4 bits for the same 0-15 scale the
        propagation uses, so the engine can read a cell's own emission
        without a side table.
        """
        return ((self.mat & 0xFFFF)
                | ((self.form & 0x3F) << 16)
                | ((self.ori & 0x1F) << 22)
                | ((self.clad & 0xFFFF) << 27)
                | ((self.cladmask & 0x3F) << 43)
                | ((self.crack & 0x3) << 49)
                | ((self.light & 0xF) << 51)
                # (2026.12.19-3) natural_column's fractional top: bits 6..9
                # of the ori value, packed into the free nibble at 55..58.
                # Zero for every cell of every legacy document, so the
                # record of anything authored before this round is
                # byte-identical.
                | (((self.ori >> 6) & 0xF) << 55))


class Doc:
    def __init__(self):
        self.name = "structure"
        self.size = (16, 8, 16)
        self.seed = 1
        self.materials = {}          # alias -> {"id", "texture", "color"}
        self.cells = {}              # (x,y,z) -> Cell
        self.diags = []
        # (2026.12.6-6) CELL PROVENANCE - the source line that first wrote
        # each cell, so the connectivity report can name the line a floating
        # component came from ("Line 24" was the audit's own ask), and a
        # rewrite of an occupied cell can name BOTH lines.
        self.cell_lines = {}         # (x,y,z) -> first source line
        self.overlaps = []           # {at, first_line, new_line, first, new}
        # The world-generation placement contract: how many cells the anchor
        # extends into the terrain below y=0. Documented, validated and
        # echoed in the report, so no author has to invent an attribute the
        # game spec demanded ("GROUND_EXTEND: 3") but the grammar never had.
        self.ground_extend = 0
        # (2026.12.15-1) ENVIRONMENT - the physics contract. `waterline=N`
        # declares the water surface at y=N (cells below it are submerged;
        # Archimedes buoyancy runs when set). `current=(dx,dz) strength=S`
        # declares a prevailing current in that direction with force S
        # (0-3, beaufort-ish) - the drag and tipping analysis runs when set.
        # Both optional; a structure without them is analysed in air only.
        self.waterline = None          # None or int >= 0
        self.current = None            # None or ((dx, dz), strength)
        # Placements that fell outside the declared volume. Recorded, not
        # discarded: the report names every one so nothing disappears
        # silently (a tree losing its crown used to compile clean).
        self.oob = []                # {at:[x,y,z], form, line}
        self.last_room = None
        # Named parts of the building - a floor, a room, a wing - so the
        # viewer can show one at a time instead of only slicing by height.
        # A building is not one object; without this there is no way to say
        # "the second floor" or to hide the shell and look inside.
        self.zones = []              # {name, lo, hi, kind, level}
        # Free-form author notes - what this building IS, its lore, the
        # intent a reader (or an AI) needs before the geometry makes
        # sense. Same statement the prop grammar has had all along; a
        # building could not carry one until now.
        self.notes = []

    def err(self, line, msg, fix=""):
        self.diags.append(("error", line, msg, fix))

    def warn(self, line, msg, fix=""):
        self.diags.append(("warn", line, msg, fix))

    @property
    def errors(self):
        return [d for d in self.diags if d[0] == "error"]


def _rand(seed, *xs):
    h = seed * 374761393
    for x in xs:
        h = (h ^ int(x) * 668265263) * 1274126177 & 0xFFFFFFFF
        h ^= h >> 15
    return (h & 0xFFFFFF) / 0xFFFFFF


def _strip_comment(raw: str) -> str:
    """Remove a trailing comment without eating a hex colour.

    `#` is both the comment character and the hex prefix, so `color=#6E7378`
    was being read as `color=` and every material came out colourless. A `#`
    counts as a comment only at the start of a line or after whitespace;
    attached to a value, it is part of the value.
    """
    out = []
    for i, ch in enumerate(raw):
        if ch == "#" and (i == 0 or raw[i - 1].isspace()):
            break
        out.append(ch)
    return "".join(out).strip()


def _tup(s):
    s = s.strip().strip("()[]")
    try:
        return tuple(int(round(float(p))) for p in s.split(",") if p.strip() != "")
    except ValueError:
        return None


# ---------------------------------------------------------------- parser
def parse(text):
    doc = Doc()
    next_mat = 1
    for ln, raw in enumerate(text.splitlines(), 1):
        line = _strip_comment(raw)
        if not line:
            continue
        toks, kw, tups = [], {}, []
        buf, depth = "", 0
        for ch in line:
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
            if ch == " " and depth == 0:
                if buf:
                    toks.append(buf)
                buf = ""
            else:
                buf += ch
        if buf:
            toks.append(buf)
        head = toks[0].lower()
        for t in toks[1:]:
            if t.startswith("("):
                tups.append(t)
            elif "=" in t:
                k, v = t.split("=", 1)
                kw[k.strip().lower()] = v.strip()
            else:
                tups.append(t) if t.startswith("(") else toks.append(t)
        words = [t for t in toks[1:] if "=" not in t and not t.startswith("(")]

        def mat_id(alias, required=True):
            nonlocal doc
            a = (alias or "").strip()
            if a in doc.materials:
                return doc.materials[a]["id"]
            if required and a:
                doc.err(ln, f"unknown material '{a}'",
                        "declare it first:  material " + a + " <texture_name> color=#3A3F45")
            return 0

        def form_id(name, default="cube"):
            f = (name or default).strip().lower()
            if f not in FORM_ID:
                doc.err(ln, f"unknown form '{f}'",
                        "one of: " + ", ".join(FORM_ID))
                return 0
            return FORM_ID[f]

        # (2026.12.21-2) A NUMBER THAT IS NOT A NUMBER IS A DOCUMENT ERROR,
        # never a studio crash. The reference docs carry template headers
        # (`seed=N`) and an operator can paste one at any time; the raw
        # int()/float() calls used to raise straight out of parse() and the
        # compile reported "the compiler crashed - report it with the source",
        # which was a mislabel: the document is wrong, the studio is fine.
        # Every numeric keyword on the statement lines now reads through
        # this closure - bad values say the line, the fix and the default
        # that was used, and the document keeps compiling so every OTHER
        # statement still reports.
        def num(key, default, cast=int):
            raw = kw.get(key, default)
            try:
                return cast(str(raw).strip())
            except (TypeError, ValueError):
                doc.err(ln, f"{key}={raw!r} is not a number",
                        f"{key}={default}"
                        + ("" if cast is int else ""))
                return default

        def put(x, y, z, mat, form, ori=0, clad=0, cladmask=0, crack=0):
            sx, sy, sz = doc.size
            if not (0 <= x < sx and 0 <= y < sy and 0 <= z < sz):
                # Out-of-bounds placements are REPORTED, never silently
                # dropped. A cell that vanished without a word used to make
                # trees and towers lose their tops with no diagnostic at all;
                # the report now names every discarded coordinate so the
                # author can raise the size or move the part.
                doc.oob.append({"at": [int(x), int(y), int(z)],
                                "form": FORMS[form][0] if isinstance(form, int)
                                        and 0 <= form < len(FORMS) else str(form),
                                "line": ln})
                return False
            key = (x, y, z)
            if key in doc.cells:
                old = doc.cells[key]
                # A rewrite with DIFFERENT content is a conflict worth a
                # diagnostic: the later write wins (unchanged behaviour), but
                # the author now hears about the fight instead of losing the
                # first placement silently. An identical rewrite is free.
                if (old.mat, old.form, old.ori) != (mat, form, ori):
                    doc.overlaps.append({
                        "at": [int(x), int(y), int(z)],
                        "first_line": doc.cell_lines.get(key, 0),
                        "new_line": ln,
                        "first": f"{FORMS[old.form][0]}/mat{old.mat}" if 0 <= old.form < len(FORMS) else "?",
                        "new": f"{FORMS[form][0]}/mat{mat}" if 0 <= form < len(FORMS) else "?",
                    })
            else:
                doc.cell_lines[key] = ln
            doc.cells[key] = Cell(mat, form, ori, clad, cladmask, crack)
            return True

        if head == "structure":
            doc.name = (words[0].strip("\"'") if words else "structure")
            if "size" in kw:
                t = _tup(kw["size"])
                if t and len(t) == 3:
                    doc.size = t
                else:
                    doc.err(ln, "size needs three numbers", "size=(24,12,24)")
            doc.seed = num("seed", 1)
            # ground_extend=N - the placement contract the tree specs kept
            # demanding. Validated here so an invented value is caught at
            # parse time, echoed in the report so the world-gen side can
            # read it without re-parsing the source.
            if "ground_extend" in kw:
                try:
                    ge = int(float(kw["ground_extend"]))
                except ValueError:
                    ge = -1
                if 0 <= ge <= 8:
                    doc.ground_extend = ge
                else:
                    doc.err(ln, f"ground_extend={kw['ground_extend']} is outside 0-8",
                            "ground_extend=3 means the anchor reaches 3 cells "
                            "into the terrain below y=0")
            # (2026.12.15-1) waterline=N - the water surface at y=N. The
            # buoyancy analysis (Archimedes: the buoyant force equals the
            # weight of the displaced water) runs against every cell below
            # it. Validated, echoed in the report, consumed by physics.
            if "waterline" in kw:
                try:
                    wl = int(float(kw["waterline"]))
                except ValueError:
                    wl = -1
                if 0 <= wl <= 4096:
                    doc.waterline = wl
                else:
                    doc.err(ln, f"waterline={kw['waterline']} is not a height",
                            "waterline=3 means the water surface sits at y=3;"
                            " cells below it are submerged")
            # current=(dx,dz) strength=S - a prevailing current. The drag
            # analysis (the standard drag equation, F = 0.5*rho*Cd*A*v^2)
            # runs against the projected face when set.
            if "current" in kw:
                ct = _tup(kw["current"])
                if not ct or len(ct) != 2 or (ct[0] == 0 and ct[1] == 0):
                    doc.err(ln, "current needs a direction and a strength",
                            "current=(1,0) strength=1.2 - a tide sweeping "
                            "towards +x")
                else:
                    if "current_strength" in kw and "strength" not in kw:
                        kw["strength"] = kw["current_strength"]
                    st = num("strength", 1, cast=float)
                    if 0 < st <= 3:
                        doc.current = ((ct[0], ct[1]), st)
                    else:
                        doc.err(ln, f"current strength {st} is outside 0-3",
                                "strength=1.0 is a real current; 3.0 is a "
                                "raging torrent")
            continue

        if head == "note":
            # note "the keep predates the wall; the gap is deliberate"
            # One line each; several notes are several lines. The report
            # prints them under YOUR NOTES and the payload carries them.
            rest = raw.strip()[len("note"):].strip()
            if rest.count('"') == 1:
                doc.err(ln, "this note has an unclosed quote",
                        'a note is one line: note "..." - break long text '
                        'into several note lines', "QUOTE")
            txt = rest.strip().strip('"\'').strip()
            if txt:
                doc.notes.append(txt)
            else:
                doc.warn(ln, "empty note", 'note "what this part is for"', "EMPTY")
            continue

        if head == "zone":
            # zone "ground floor" (0,0,0) (24,4,24) kind=interior level=0
            lo = _tup(tups[0]) if len(tups) > 0 else None
            hi = _tup(tups[1]) if len(tups) > 1 else None
            if not lo or not hi or len(lo) != 3 or len(hi) != 3:
                doc.err(ln, "zone needs a name and two corners",
                        'zone "ground floor" (0,0,0) (24,4,24) kind=interior level=0')
                continue
            # The name may contain spaces, so take it from the raw line:
            # everything between `zone` and the first bracket.
            head_txt = raw.split("(", 1)[0]
            zname = head_txt.strip()[len("zone"):].strip().strip('"\'')
            if not zname:
                zname = f"zone {len(doc.zones) + 1}"
            kind = (kw.get("kind", "interior") or "interior").lower()
            if kind not in ("interior", "exterior", "shell", "roof"):
                doc.warn(ln, f"kind={kind} is not one of interior, exterior, shell, roof",
                         "kind=interior")
                kind = "interior"
            try:
                lvl = num("level", 0, cast=float)
            except ValueError:
                lvl = 0
            doc.zones.append({
                "name": zname,
                "lo": [min(a, b) for a, b in zip(lo, hi)],
                "hi": [max(a, b) for a, b in zip(lo, hi)],
                "kind": kind, "level": lvl,
            })
            continue

        if head == "material":
            if len(words) < 1:
                doc.err(ln, "material needs an alias",
                        "material wall soot_iron_plate color=#3A3F45")
                continue
            alias = words[0]
            texture = words[1] if len(words) > 1 else ""
            try:
                lvl = num("light", 0, cast=float)
            except ValueError:
                doc.err(ln, "light must be a whole number 0-15",
                        "material lamp glowstone color=#FFD9A0 light=14")
                lvl = 0
            if lvl < 0 or lvl > 15:
                doc.err(ln, f"light={lvl} is outside 0-15",
                        "0 emits nothing, 15 is the brightest block in the game")
                lvl = max(0, min(15, lvl))
            doc.materials[alias] = {
                "id": next_mat, "texture": texture,
                "color": kw.get("color", "#9AA0A8"),
                "light": lvl,
            }
            # (2026.12.15-1) PHYSICS OVERRIDES - density (relative to
            # water = 1.0) and strength (the mass one cell of it can carry
            # before crushing). Both optional: the defaults come from the
            # texture's keyword table (see MAT_PHYSICS), so a plain
            # `material hull dark_wood color=#3A2F26` already gets wood
            # numbers. Declared values always win.
            for key, lo, hi in (("density", 0.05, 20.0), ("strength", 0.5, 64.0)):
                if key in kw:
                    try:
                        val = float(kw[key])
                    except ValueError:
                        val = -1.0
                    if lo <= val <= hi:
                        doc.materials[alias][key] = val
                    else:
                        doc.err(ln, f"{key}={kw[key]} is outside {lo}-{hi}",
                                f"{key}=1.2" if key == "density"
                                else f"{key}=12")
            next_mat += 1
            continue

        if head == "place":
            t = _tup(tups[0]) if tups else None
            if not t or len(t) != 3:
                doc.err(ln, "place needs a cell", "place (4,1,4) form=column material=pillar")
                continue
            mask = 0
            for f in (kw.get("cladmask", "") or "").split(","):
                mask |= FACE_NAMES.get(f.strip().lower(), 0)
            _fname = (kw.get("form") or "cube").strip().lower()
            put(t[0], t[1], t[2], mat_id(kw.get("material")),
                form_id(kw.get("form")),
                _resolve_ori(_fname if _fname in FORM_ID else "cube",
                             kw, doc, ln),
                mat_id(kw.get("clad"), False) if kw.get("clad") else 0, mask,
                num("damage", 0))
            continue

        if head == "fill":
            if len(tups) < 2:
                doc.err(ln, "fill needs two corners", "fill (0,0,0) (24,1,24) material=floor")
                continue
            a, b = _tup(tups[0]), _tup(tups[1])
            if not a or not b or len(a) != 3 or len(b) != 3:
                doc.err(ln, "fill corners need three numbers each", "fill (0,0,0) (24,1,24)")
                continue
            m, f = mat_id(kw.get("material")), form_id(kw.get("form"))
            o = _resolve_ori(FORMS[f][0], kw, doc, ln)
            hollow = kw.get("hollow", "").lower() in ("1", "true", "yes")
            lo = [min(a[i], b[i]) for i in range(3)]
            hi = [max(a[i], b[i]) for i in range(3)]
            for x in range(lo[0], hi[0] + 1):
                for y in range(lo[1], hi[1] + 1):
                    for z in range(lo[2], hi[2] + 1):
                        if hollow and not (x in (lo[0], hi[0]) or y in (lo[1], hi[1])
                                           or z in (lo[2], hi[2])):
                            continue
                        put(x, y, z, m, f, o)
            continue

        if head == "room":
            if len(tups) < 2:
                doc.err(ln, "room needs two corners",
                        "room (0,0,0) (12,6,10) walls=wall floor=floor")
                continue
            a, b = _tup(tups[0]), _tup(tups[1])
            if not a or not b:
                doc.err(ln, "room corners need three numbers each", "room (0,0,0) (12,6,10)")
                continue
            lo = [min(a[i], b[i]) for i in range(3)]
            hi = [max(a[i], b[i]) for i in range(3)]
            wall = mat_id(kw.get("walls")) if kw.get("walls") else 0
            flr = mat_id(kw.get("floor")) if kw.get("floor") else 0
            ceil = mat_id(kw.get("ceiling")) if kw.get("ceiling") not in (None, "none") else 0
            wf = form_id(kw.get("wallform", "cube"))
            ff = form_id(kw.get("floorform", "cube"))
            for x in range(lo[0], hi[0] + 1):
                for y in range(lo[1], hi[1] + 1):
                    for z in range(lo[2], hi[2] + 1):
                        onx = x in (lo[0], hi[0])
                        onz = z in (lo[2], hi[2])
                        if y == lo[1] and flr:
                            put(x, y, z, flr, ff)
                        elif y == hi[1] and ceil:
                            put(x, y, z, ceil, ff)
                        elif (onx or onz) and wall:
                            put(x, y, z, wall, wf)
            doc.last_room = (tuple(lo), tuple(hi))
            continue

        if head in ("door", "window"):
            if not doc.last_room:
                doc.err(ln, f"{head} must follow a room", "put a room line above it")
                continue
            lo, hi = doc.last_room
            side = (words[0].lower() if words else "south")
            at = _tup(kw.get("at", "(0,0)")) or (0, 0)
            w = num("width", 2)
            h = num("height", 3 if head == "door" else 2)
            # A door leaves the floor slab standing: it starts one cell ABOVE
            # the room's floor, so an opening is a threshold and not a hole.
            # (It used to carve from the floor line itself, punching through
            # the slab into whatever was under the building.)
            base = lo[1] + (1 if head == "door" else 1 + at[1])
            every = num("every", 0)
            spans = []
            if side in ("north", "south"):
                z = lo[2] if side == "north" else hi[2]
                xs = range(lo[0] + 1, hi[0], max(1, every)) if every else [lo[0] + at[0]]
                for x0 in xs:
                    # Never let a repeated window run into the corner pier:
                    # the last w cells of the wall (and the first, handled by
                    # the range start) hold the structure up.
                    if x0 + w - 1 >= hi[0]:
                        continue
                    spans.append([(x0 + i, z) for i in range(w)])
            else:
                x = hi[0] if side == "east" else lo[0]
                zs = range(lo[2] + 1, hi[2], max(1, every)) if every else [lo[2] + at[0]]
                for z0 in zs:
                    if z0 + w - 1 >= hi[2]:
                        continue
                    spans.append([(x, z0 + i) for i in range(w)])
            for span in spans:
                for (cx, cz) in span:
                    for y in range(base, base + h):
                        doc.cells.pop((cx, y, cz), None)
            continue

        if head == "colonnade":
            a = _tup(tups[0]) if tups else None
            b = _tup(kw.get("to", "")) if kw.get("to") else None
            if not a or not b:
                doc.err(ln, "colonnade needs a start and to=",
                        "colonnade (4,1,4) to=(20,1,4) material=pillar every=4")
                continue
            m, f = mat_id(kw.get("material")), form_id(kw.get("form", "column"))
            every = max(1, num("every", 4))
            height = num("height", 1)
            steps = max(abs(b[0] - a[0]), abs(b[2] - a[2]))
            n = steps // every
            for i in range(n + 1):
                t = (i * every) / steps if steps else 0
                x = int(round(a[0] + (b[0] - a[0]) * t))
                z = int(round(a[2] + (b[2] - a[2]) * t))
                for dy in range(height):
                    put(x, a[1] + dy, z, m, f, num("ori", 0))
            continue

        if head == "stairs":
            a = _tup(tups[0]) if tups else None
            b = _tup(kw.get("to", "")) if kw.get("to") else None
            if not a or not b:
                doc.err(ln, "stairs needs a start and to=",
                        "stairs (4,1,20) to=(10,7,20) material=wall facing=east")
                continue
            m = mat_id(kw.get("material"))
            f = form_id(kw.get("form", "stair"))
            facing = kw.get("facing", "east").lower()
            # (R8) facing= resolves through SEMANTIC_ROT, never a hand
            # written index map. The old {north:0,east:1,south:2,west:3}
            # handed facing=east ROT[1] - diag(-1,-1,1), a 180deg Z roll -
            # so the stair rendered upside-down (and south/west pointed
            # the wrong way too). The resolver composes the named yaw and
            # canonicalises into the form's own range: for the stair form
            # north/east/south/west resolve to 0/6/4/11, all upright
            # ("solid-low"), and flip=true gives the inverted stair.
            ori = semantic_ori(
                FORMS[f][0], facing=facing,
                flip=str(kw.get("flip", "")).strip().lower()
                in ("1", "true", "yes"),
                doc=doc, line=ln)
            rise = abs(b[1] - a[1]) or 1
            run = max(abs(b[0] - a[0]), abs(b[2] - a[2])) or 1
            steps = max(rise, run)
            for i in range(steps + 1):
                t = i / steps
                x = int(round(a[0] + (b[0] - a[0]) * t))
                y = int(round(a[1] + (b[1] - a[1]) * t))
                z = int(round(a[2] + (b[2] - a[2]) * t))
                put(x, y, z, m, f, ori)
            continue

        if head == "collapse":
            what = (words[0].lower() if words else "all")
            amount = num("amount", 0.3, cast=float)
            seed = num("seed", doc.seed)
            sx, sy, sz = doc.size
            doomed = []
            for (x, y, z), c in doc.cells.items():
                if what == "roof" and y < sy - max(1, sy // 3):
                    continue
                if what == "walls" and y >= sy - max(1, sy // 3):
                    continue
                # Higher cells go first, which is what actually happens.
                bias = 0.5 + 0.5 * (y / max(1, sy - 1))
                if _rand(seed, x, y, z) < amount * bias:
                    doomed.append((x, y, z))
            for k in doomed:
                doc.cells.pop(k, None)
            continue

        if head == "rubble":
            amount = num("amount", 0.3, cast=float)
            seed = num("seed", doc.seed + 1)
            m = mat_id(kw.get("material")) if kw.get("material") else 0
            floor_y = num("y", 0)
            sx, sy, sz = doc.size
            for x in range(sx):
                for z in range(sz):
                    if (x, floor_y, z) in doc.cells:
                        continue
                    r = _rand(seed, x, z)
                    if r < amount:
                        form = FORM_ID["plate_quarter"] if r < amount * 0.6 else FORM_ID["slab_half"]
                        put(x, floor_y, z, m or 1, form, 0, crack=3)
            continue

        if head == "damage":
            amount = num("amount", 0.5, cast=float)
            seed = num("seed", doc.seed + 2)
            for (x, y, z), c in doc.cells.items():
                if _rand(seed, x, y, z) < amount:
                    c.crack = min(3, c.crack + 1 + int(_rand(seed + 7, x, y, z) * 3))
            continue

        if head == "clear":
            # The inverse of fill: carve a box of cells away. Interior
            # doorways between abutting rooms, stairwells, double-height
            # mezzanines, recessed niches, skylights - all of these used to
            # need door/window tricks on the last room.
            if not tups:
                doc.err(ln, "clear needs a from box and a to box",
                        "clear (4,1,4) (10,6,10)")
                continue
            a = _tup(tups[0])
            b = _tup(kw.get("to", "")) if kw.get("to") else (_tup(tups[1]) if len(tups) > 1 else None)
            if not a or not b:
                doc.err(ln, "clear needs both corners",
                        "clear (4,1,4) to=(10,6,10)")
                continue
            clo = [min(a[i], b[i]) for i in range(3)]
            chi = [max(a[i], b[i]) for i in range(3)]
            n = 0
            for x in range(clo[0], chi[0] + 1):
                for y in range(clo[1], chi[1] + 1):
                    for z in range(clo[2], chi[2] + 1):
                        if doc.cells.pop((x, y, z), None) is not None:
                            n += 1
            doc.cleared = getattr(doc, "cleared", 0) + n
            continue

        doc.err(ln, f"unknown statement '{head}'",
                "one of: structure, material, place, fill, room, door, window, "
                "colonnade, stairs, clear, collapse, rubble, damage")
    return doc


# ---------------------------------------------------------------- validation
# ---------------------------------------------------------------------------
# LIGHT
#
# One cell is one STRATA block is one metre, and light runs on the voxel
# scale the game already uses: 0-15, losing one level per block travelled.
# So a level 14 lamp reaches 14 blocks into open air, and "is there enough
# light here" is a question with a numeric answer rather than a look.
#
# Occlusion is not a new table: a form already declares its fluid mode and
# its mass in the Core 12 contract, and those say how much of a cell is
# actually filled. A column or a thin plate lets light past; a cube does not.
# ---------------------------------------------------------------------------
LIGHT_MAX = 15
DARK_THRESHOLD = 7          # at or below this, a standable cell reads as dark


def _blocks_light(cell):
    """True when a filled cell stops light rather than letting it through."""
    if cell is None:
        return False
    spec = FORMS[cell.form] if 0 <= cell.form < len(FORMS) else None
    if spec is None:
        return True
    if spec[4] == "PASS":           # grates, bars, anything declared open
        return False
    return spec[7] >= 0.5           # mass: a half-filled cell or more is opaque


def propagate_light(doc):
    """Flood light out from every emitting cell.

    Returns {(x, y, z): level} covering emitters and the air around them.
    Air cells are not in doc.cells - the grid is sparse - so the result is
    the only place an empty cell's light level exists.
    """
    mat_light = {m["id"]: int(m.get("light", 0) or 0) for m in doc.materials.values()}
    sx, sy, sz = doc.size
    grid, queue = {}, []

    for (x, y, z), cell in doc.cells.items():
        lvl = mat_light.get(cell.mat, 0)
        cell.light = lvl                       # the cell's own emission
        if lvl > 0:
            grid[(x, y, z)] = lvl
            queue.append((x, y, z, lvl))

    # Breadth-first, brightest first, so a cell is never revisited downward.
    queue.sort(key=lambda q: -q[3])
    head = 0
    while head < len(queue):
        x, y, z, lvl = queue[head]
        head += 1
        if lvl <= 1 or grid.get((x, y, z), 0) > lvl:
            continue
        for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, 1, 0),
                           (0, -1, 0), (0, 0, 1), (0, 0, -1)):
            nx, ny, nz = x + dx, y + dy, z + dz
            if not (0 <= nx < sx and 0 <= ny < sy and 0 <= nz < sz):
                continue
            nxt = lvl - 1
            if nxt <= grid.get((nx, ny, nz), 0):
                continue
            if _blocks_light(doc.cells.get((nx, ny, nz))):
                continue               # lights the face, not the far side
            grid[(nx, ny, nz)] = nxt
            queue.append((nx, ny, nz, nxt))
    return grid


def propagate_sky(doc, grid=None):
    """The sun's own channel, Minecraft-style.

    Block light (propagate_light) starts at emitters and dies in the dark;
    the sun starts at level LIGHT_MAX above every cell with open sky and
    seeps sideways under eaves and into doorways, losing one level per
    step. Without it, LIT mode paints every exterior wall black however
    bright the display sun is - the vertex colours said level 0, and no
    renderer argues with a vertex colour that says black.

    Two passes, same as the engine's model:
      1. columns: scan each (x, z) from the top; every air cell above the
         first light-blocking cell gets full sky;
      2. flood: BFS out from those cells, -1 per step, through anything
         that does not block light, never raising a cell above what a
         shorter path already gave it.
    """
    sx, sy, sz = doc.size
    sky, queue = {}, []
    for x in range(sx):
        for z in range(sz):
            for y in range(sy - 1, -1, -1):
                if _blocks_light(doc.cells.get((x, y, z))):
                    break
                sky[(x, y, z)] = LIGHT_MAX
                queue.append((x, y, z, LIGHT_MAX))
    queue.sort(key=lambda q: -q[3])
    head = 0
    while head < len(queue):
        x, y, z, lvl = queue[head]
        head += 1
        if lvl <= 1 or sky.get((x, y, z), 0) > lvl:
            continue
        for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, 1, 0),
                           (0, -1, 0), (0, 0, 1), (0, 0, -1)):
            nx, ny, nz = x + dx, y + dy, z + dz
            if not (0 <= nx < sx and 0 <= ny < sy and 0 <= nz < sz):
                continue
            nxt = lvl - 1
            if nxt <= sky.get((nx, ny, nz), 0):
                continue
            if _blocks_light(doc.cells.get((nx, ny, nz))):
                continue
            sky[(nx, ny, nz)] = nxt
            queue.append((nx, ny, nz, nxt))
    return sky


def light_survey(doc, grid=None, sky=None):
    """Where a player could stand, and whether they could see.

    A standable cell is empty, has something solid under it and headroom
    above - the places that actually matter for whether a build is lit.
    The sun counts: a yard with no torches is not dark at noon, so the
    level a standable cell sees is the brighter of block light and sky.
    """
    if grid is None:
        grid = propagate_light(doc)
    if sky is None:
        sky = propagate_sky(doc, grid)
    sx, sy, sz = doc.size
    emitters = [(p, c.light) for p, c in doc.cells.items() if c.light > 0]
    standable, dark, darkest, skylit = 0, 0, LIGHT_MAX, 0
    for (x, y, z), cell in list(doc.cells.items()):
        above, head = (x, y + 1, z), (x, y + 2, z)
        if y + 1 >= sy or above in doc.cells or not _blocks_light(cell):
            continue
        if head in doc.cells and _blocks_light(doc.cells.get(head)):
            continue
        standable += 1
        lvl = max(grid.get(above, 0), sky.get(above, 0))
        if sky.get(above, 0) >= LIGHT_MAX:
            skylit += 1
        if lvl <= DARK_THRESHOLD:
            dark += 1
            darkest = min(darkest, lvl)
    return {
        "emitters": len(emitters),
        "brightest": max([l for _, l in emitters], default=0),
        "lit_cells": len(grid),
        "standable": standable,
        "dark_standable": dark,
        "sky_lit": skylit,
        "darkest": 0 if dark == 0 else darkest,
        "threshold": DARK_THRESHOLD,
    }


def geometry_verdict(doc):
    """The geometry verdict the READY gate needs, separate from syntax.

    Returns (verdict, reasons): verdict is "ok" | "warn" | "fail".
      fail - floating geometry (no real surface path to the ground) or
             out-of-bounds placements: the object cannot exist as drawn.
      warn - shapes that neighbour without touching (seams the renderer
             will show even though the engine joins the cells).
    Syntax validity is doc.errors; this function never mixes the two."""
    reasons = []
    verdict = "ok"
    checks = validate(doc)
    for sev, msg, _fix in checks:
        if sev != "error" and sev != "warn":
            continue
        low = msg.lower()
        # (2026.12.6-6) The census renamed the floating error ("floating
        # component N... no face-connected path to the ground"), so the
        # filter matches the connectivity idea, not one frozen sentence.
        geometry_related = ("outside" in low or "surface contact" in low
                            or "not their geometry" in low or "empty" in low
                            or "floating component" in low
                            or "connected to ground" in low
                            or "face-connected" in low)
        if not geometry_related:
            continue
        if sev == "error":
            verdict = "fail"
            reasons.append(msg)
        elif verdict == "ok":
            verdict = "warn"
            reasons.append(msg)
    return verdict, reasons


# ------------------------------------------------------------------ checks
# (2026.12.6-6) The topology census helpers: components over the
# geometry-aware neighbour graph, and the nearest grounded cell for a
# floating one, so a diagnostic can say WHERE to reconnect instead of
# only THAT something floats.
def _components(doc, geo_neighbours):
    """Every face-connected (real surface contact) component of the build."""
    seen = set()
    comps = []
    for start in doc.cells:
        if start in seen:
            continue
        comp = {start}
        stack = [start]
        seen.add(start)
        while stack:
            for n in geo_neighbours(stack.pop()):
                if n not in seen:
                    seen.add(n)
                    comp.add(n)
                    stack.append(n)
        comps.append(comp)
    return comps


def _nearest_grounded(cell, grounded):
    """The grounded cell closest to `cell` by Manhattan distance."""
    best, bd = None, None
    for g in grounded:
        d = (abs(g[0] - cell[0]) + abs(g[1] - cell[1]) + abs(g[2] - cell[2]))
        if bd is None or d < bd:
            best, bd = g, d
    return best


# (2026.12.6-6) GAMEPLAY-AWARE CHECKS - the audit's P1: a tree is not just
# decoration, and "can a player swim through the root cage" deserves a
# measured answer, not a design opinion. All numbers are computed from the
# cell grid; the caller prints them under a GAMEPLAY heading.
def gameplay_checks(doc):
    """(passage_count, passage_example, largest_clear_w, largest_clear_d)
    A passage is a free 1x2 column at ground level that sits BESIDE a
    filled cell - an opening into or through the structure, not the empty
    air around it. The largest clear rectangle at y=0..1 estimates what
    creature can pass (a leviathan needs more than a diver).
    """
    sx, sy, sz = doc.size
    if not doc.cells:
        return 0, None, 0, 0
    filled0 = {(x, z) for (x, y, z) in doc.cells if y <= 1}
    passages, example = 0, None
    for x in range(sx):
        for z in range(sz):
            if (x, z) in filled0:
                continue
            beside = any((x + dx, z + dz) in filled0
                         for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)))
            if beside:
                passages += 1
                if example is None:
                    example = (x, z)
    # Largest all-free rectangle in the y=0..1 footprint (max rectangle in
    # a binary matrix, heights method - honest and cheap at structure sizes).
    free = [[0] * sz for _ in range(sx)]
    for x in range(sx):
        for z in range(sz):
            free[x][z] = 0 if (x, z) in filled0 else 1
    best_w = best_d = 0
    heights = [0] * sz
    for x in range(sx):
        for z in range(sz):
            heights[z] = heights[z] + 1 if free[x][z] else 0
        stack = []
        for z in range(sz + 1):
            h = heights[z] if z < sz else 0
            start = z
            while stack and stack[-1][1] >= h:
                sz0, sh = stack.pop()
                area = sh * (z - sz0)
                if area > best_w * best_d:
                    best_w, best_d = (z - sz0), sh
                start = sz0
            stack.append((start, h))
    return passages, example, best_w, best_d


# (2026.12.6-6) LOD ESTIMATES - the authoring half of the P2 profiler
# request. The engine decides the real cost; these are honest per-level
# estimates from the cell grid so an author can see the shape of the cost
# curve before anything runs.
def lod_estimates(doc):
    cells = len(doc.cells)
    if not cells:
        return None
    columns = len({(x, z) for (x, _y, z) in doc.cells})
    footprint = 0
    xs = [x for (x, _y, z) in doc.cells]
    zs = [z for (x, _y, z) in doc.cells]
    if xs and zs:
        footprint = (max(xs) - min(xs) + 1) * (max(zs) - min(zs) + 1)
    return {
        "lod0_cells": cells,
        "lod1_columns": columns,
        "lod2_footprint": footprint,
    }


# =====================================================================
# (2026.12.15-1) THE PHYSICS LAYER - static structural analysis on the
# cell grid, so "will it stand" stops being a vibe.
#
# The model is deliberately the one the voxel-game world converged on
# (Medieval Engineers and Teardown both run per-voxel integrity:
# stress propagates from cell to cell, and a cell that carries more
# than its material can hold fails - see PHYSICS_REFERENCE.md):
#   * every cell has MASS = its form's volume fraction x its
#     material's density;
#   * a structure TIPS when the centre-of-mass projection leaves the
#     support polygon (the classical rigid-body rule - the same
#     "support polygon" every physics textbook and every tipping
#     sandbox uses);
#   * a cell is CRUSHED when the mass stacked above it exceeds its
#     material's strength (the per-voxel stress check);
#   * a CANTILEVER is a horizontal run with nothing under it; the
#     reach is capped per support class (real deck codes cap an
#     overhang at a quarter of the back-span - the same idea, tuned
#     to block sizes);
#   * buoyancy is Archimedes: the buoyant force equals the weight of
#     the displaced water, volume = submerged volume fractions;
#   * current drag is the standard drag equation,
#     F = 1/2 . rho . Cd . A . v^2, tipped against the restoring
#     moment W . (lever arm) - exactly how a tide-swept mangrove
#     should be checked before anyone renders it.
# It is an authoring model, honest and cheap; the engine's runtime
# solver remains the truth for what actually explodes in-game.
# =====================================================================

# Texture keyword -> (density relative to water = 1.0, strength = the
# mass one cell of it carries before crushing). Looked up by substring
# on the texture name; a declared density=/strength= always wins.
MAT_PHYSICS = {
    "iron": (7.8, 32), "steel": (7.8, 36), "brass": (8.4, 30),
    "copper": (8.9, 28), "gold": (19.3, 20),
    "stone": (2.6, 24), "granite": (2.7, 26), "basalt": (2.9, 26),
    "marble": (2.7, 22), "cobble": (2.4, 20), "concrete": (2.4, 22),
    "slate": (2.7, 20), "obsidian": (2.6, 28), "flint": (2.6, 24),
    "brick": (1.9, 18), "clay": (1.8, 14), "chitin": (1.2, 12),
    "tile": (2.0, 16),
    "wood": (0.62, 12), "plank": (0.60, 11), "timber": (0.62, 12),
    "oak": (0.65, 13), "pine": (0.50, 10), "driftwood": (0.55, 9),
    "bamboo": (0.40, 10), "bark": (0.6, 10),
    "glass": (0.30, 4), "ice": (0.92, 6), "crystal": (0.45, 8),
    "kelp": (0.12, 2), "leaf": (0.10, 2), "moss": (0.15, 2),
    "vine": (0.08, 1.5), "grass": (0.10, 1.5), "flower": (0.06, 1),
    "glow": (0.35, 5), "lamp": (0.40, 6), "lantern": (0.40, 6),
    "torch": (0.30, 4), "cloth": (0.20, 2), "canvas": (0.25, 3),
    "thatch": (0.30, 4), "bone": (1.0, 8), "shell": (1.4, 10),
}
DEFAULT_MAT_PHYSICS = (1.2, 10)

WATER_DENSITY = 1.0     # cell of water weighs 1.0 mass unit
DRAG_COEFF = 1.2        # a bluff body in the standard drag equation

# How far a horizontal run may reach with nothing under it, by the
# form's support class (FORMS column 4). Girder-class beams span
# furthest; brackets exist to hold something up; plates and trim hold
# nothing up at all.
CANTILEVER_LIMIT = {"STD": 2, "SPAN": 4, "BRACKET": 1,
                    "COLUMN": 1, "NON_LOAD": 1}


def _mat_props(doc):
    """mat id -> (density, strength), overrides > texture keywords."""
    out = {}
    for alias, m in doc.materials.items():
        tex = (m.get("texture") or "").lower()
        dens, stren = DEFAULT_MAT_PHYSICS
        for key, (d, s) in MAT_PHYSICS.items():
            if key in tex:
                dens, stren = d, s
                break
        if "density" in m:
            dens = float(m["density"])
        if "strength" in m:
            stren = float(m["strength"])
        out[m["id"]] = (dens, stren)
    out.setdefault(0, DEFAULT_MAT_PHYSICS)   # unmaterialised cells
    return out


def _cell_mass(doc, props):
    """(x,y,z) -> mass. The FORMS mass column is the volume fraction;
    a natural_column's fractional top scales it by H/16."""
    out = {}
    for (x, y, z), c in doc.cells.items():
        vol = FORMS[c.form][-1] if 0 <= c.form < len(FORMS) else 1.0
        frac = nc_top_frac(c.form, c.ori)
        if frac:
            vol *= frac / 16.0
        out[(x, y, z)] = vol * props.get(c.mat, DEFAULT_MAT_PHYSICS)[0]
    return out


def _convex_hull(points):
    """Monotone chain hull of 2-D points - the support polygon."""
    pts = sorted(set(points))
    if len(pts) < 3:
        return pts
    def cross(o, a, b):
        return ((a[0] - o[0]) * (b[1] - o[1])
                - (a[1] - o[1]) * (b[0] - o[0]))
    lower = []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    upper = []
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def _point_poly_margin(px, pz, hull):
    """Distance from a point to a convex polygon's boundary.
    Positive inside, negative outside (nearest edge, sign by winding).
    """
    if len(hull) < 2:
        return 0.0
    if len(hull) == 2:
        (x1, z1), (x2, z2) = hull
        dx, dz = x2 - x1, z2 - z1
        L = max(1e-9, (dx * dx + dz * dz) ** 0.5)
        t = max(0.0, min(1.0, ((px - x1) * dx + (pz - z1) * dz) / (L * L)))
        ex, ez = x1 + t * dx, z1 + t * dz
        d = ((px - ex) ** 2 + (pz - ez) ** 2) ** 0.5
        inside = -1e-12 < t < 1.0 + 1e-12
        return d if inside else -d
    inside = True
    best = None
    n = len(hull)
    for i in range(n):
        x1, z1 = hull[i]
        x2, z2 = hull[(i + 1) % n]
        # winding: CCW polygons keep the point on the left
        cross = ((x2 - x1) * (pz - z1) - (z2 - z1) * (px - x1))
        if cross < 0:
            inside = False
        # distance to the segment
        dx, dz = x2 - x1, z2 - z1
        L2 = max(1e-12, dx * dx + dz * dz)
        t = max(0.0, min(1.0, ((px - x1) * dx + (pz - z1) * dz) / L2))
        ex, ez = x1 + t * dx, z1 + t * dz
        d = ((px - ex) ** 2 + (pz - ez) ** 2) ** 0.5
        if best is None or d < best:
            best = d
    return best if inside else -best


def _cantilevers(doc):
    """Horizontal runs of cells with nothing under them.
    Returns a list of {cells, reach, limit, form, at} - one per cluster
    that has at least one anchored neighbour (a cluster with none is a
    floating component; the topology check owns that report)."""
    unsupported = set()
    for (x, y, z) in doc.cells:
        if y > 0 and (x, y - 1, z) not in doc.cells:
            unsupported.add((x, y, z))
    clusters = []
    seen = set()
    for start in unsupported:
        if start in seen:
            continue
        comp, stack = set(), [start]
        seen.add(start)
        while stack:
            x, y, z = stack.pop()
            comp.add((x, y, z))
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (x + dx, y, z + dz)
                if n in unsupported and n not in seen:
                    seen.add(n)
                    stack.append(n)
        clusters.append(comp)
    out = []
    for comp in clusters:
        # anchors: the SUPPORTED NEIGHBOUR CELLS of the cluster (the
        # things holding it up). Reach is measured from the support
        # itself, not from the first cluster cell - a beam hanging one
        # cell off its column reaches 1, not 0.
        anchors = set()
        for (x, y, z) in comp:
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (x + dx, y, z + dz)
                if n in doc.cells and n not in comp:
                    if n[1] == 0 or (n[0], n[1] - 1, n[2]) in doc.cells:
                        anchors.add(n)
        if not anchors:
            continue   # floating: the topology check reports it
        reach, at, limit = 0, min(comp), 0
        for (x, y, z) in comp:
            d = min(abs(x - a[0]) + abs(z - a[2]) for a in anchors)
            if d > reach:
                reach, at = d, (x, y, z)
        for (x, y, z) in comp:
            f = doc.cells[(x, y, z)].form
            cls = FORMS[f][3] if 0 <= f < len(FORMS) else "STD"
            limit = max(limit, CANTILEVER_LIMIT.get(cls, 1))
        out.append({"cells": len(comp), "reach": reach, "limit": limit,
                    "at": at})
    return out


def _ray_hull_exit(px, pz, ux, uz, hull):
    """How far a ray from (px, pz) along (ux, uz) travels before leaving
    the convex hull - the restoring lever in the direction of the push.
    Segment/ray intersection, nearest hit wins; a point inside a closed
    hull always exits once."""
    best = None
    n = len(hull)
    for i in range(n):
        x1, z1 = hull[i]
        x2, z2 = hull[(i + 1) % n]
        ex, ez = x2 - x1, z2 - z1
        den = ux * ez - uz * ex
        if abs(den) < 1e-12:
            continue
        # solve px + t*ux = x1 + s*ex ; pz + t*uz = z1 + s*ez
        t = ((x1 - px) * ez - (z1 - pz) * ex) / den
        s = ((x1 - px) * uz - (z1 - pz) * ux) / den
        if t >= -1e-9 and -1e-9 <= s <= 1 + 1e-9:
            if best is None or t < best:
                best = t
    return max(0.0, best if best is not None else 0.0)


def physics_analysis(doc):
    """The whole static analysis, as numbers. Every check the report
    prints and validate() enforces comes from HERE, so the report and
    the verdicts can never disagree."""
    props = _mat_props(doc)
    masses = _cell_mass(doc, props)
    total = sum(masses.values())
    out = {"materials": [], "total_mass": total, "cells": len(doc.cells)}
    # per-material census
    for alias, m in sorted(doc.materials.items(), key=lambda kv: kv[1]["id"]):
        cells = [c for c in doc.cells.values() if c.mat == m["id"]]
        mass = sum(masses[k] for k, c in doc.cells.items() if c.mat == m["id"])
        d, s = props.get(m["id"], DEFAULT_MAT_PHYSICS)
        out["materials"].append({
            "alias": alias, "texture": m.get("texture") or "",
            "density": d, "strength": s, "cells": len(cells), "mass": mass,
            "declared": ("density" in m or "strength" in m),
        })
    if not doc.cells or total <= 0:
        return out
    # ---- centre of mass ------------------------------------------
    cx = sum(masses[k] * (k[0] + .5) for k in doc.cells) / total
    cy = sum(masses[k] * (k[1] + .5) for k in doc.cells) / total
    cz = sum(masses[k] * (k[2] + .5) for k in doc.cells) / total
    out["com"] = (round(cx, 2), round(cy, 2), round(cz, 2))
    # ---- support polygon + tipping -------------------------------
    ground = [(x, z) for (x, y, z) in doc.cells if y == 0]
    if ground:
        corners = []
        for x, z in ground:
            corners += [(x, z), (x + 1, z), (x, z + 1), (x + 1, z + 1)]
        hull = _convex_hull(corners)
        margin = _point_poly_margin(cx, cz, hull)
        # stability ratio: lever arm over centre-of-mass height (the
        # classic tipping metric - push-angle = atan(margin / height))
        import math
        ratio = margin / max(0.5, cy)
        out["footprint"] = {
            "ground_cells": len(ground),
            "hull_vertices": len(hull),
            "hull": [tuple(p) for p in hull],
            "margin": round(margin, 2),
            "inside": margin >= 0,
            "stability": round(ratio, 2),
            "tip_angle": round(math.degrees(math.atan(max(0.0, margin)
                                                      / max(0.5, cy))), 1),
        }
    else:
        out["footprint"] = None
    # ---- cantilevers ---------------------------------------------
    out["cantilevers"] = sorted(_cantilevers(doc),
                                key=lambda c: -(c["reach"] - c["limit"]))
    # ---- column crush --------------------------------------------
    # walk every (x,z) column top-down; the load on a cell is the mass
    # stacked above it. The worst utilisation names the cell.
    cols = {}
    for (x, y, z) in doc.cells:
        cols.setdefault((x, z), []).append(y)
    worst = None
    for (x, z), ys in cols.items():
        load = 0.0
        for y in sorted(ys, reverse=True):
            c = doc.cells[(x, y, z)]
            stren = props.get(c.mat, DEFAULT_MAT_PHYSICS)[1]
            util = load / max(0.1, stren)
            if worst is None or util > worst["util"]:
                worst = {"at": (x, y, z), "util": round(util, 2),
                         "load": round(load, 2), "strength": stren}
            load += masses[(x, y, z)]
    out["crush"] = worst
    # ---- buoyancy (Archimedes) -----------------------------------
    if doc.waterline is not None:
        wl = doc.waterline
        sub = [(k, c) for k, c in doc.cells.items() if k[1] < wl]
        vol = sum(FORMS[c.form][-1] if 0 <= c.form < len(FORMS) else 1.0
                  for _, c in sub)
        buoy = WATER_DENSITY * vol
        out["buoyancy"] = {
            "waterline": wl,
            "submerged_cells": len(sub),
            "displaced": round(vol, 2),
            "buoyant": round(buoy, 2),
            "weight": round(total, 2),
            "ratio": round(buoy / max(1e-6, total), 2),
            "anchored": doc.ground_extend > 0,
        }
    # ---- current drag --------------------------------------------
    if doc.current:
        (dx, dz), v = doc.current
        L = max(1e-9, (dx * dx + dz * dz) ** 0.5)
        ux, uz = dx / L, dz / L
        # Projected face area towards the current, POROSITY-AWARE: a
        # (y,z) line blocked only by a plate_quarter shell (a quarter
        # solid) is not a wall - each line's exposed solidity is the
        # volume fraction of its most solid cell (kelp canopies read
        # ~0.25-0.5 per line, a cube wall reads 1.0). Diagonal currents
        # blend the two axis projections by direction. First-order
        # estimate, labelled as such in the report.
        lines_x, lines_z = {}, {}
        for (x, y, z), c in doc.cells.items():
            vol = FORMS[c.form][-1] if 0 <= c.form < len(FORMS) else 1.0
            if vol > lines_x.get((y, z), 0.0):
                lines_x[(y, z)] = vol
            if vol > lines_z.get((x, y), 0.0):
                lines_z[(x, y)] = vol
        area = (sum(lines_x.values()) * abs(ux)
                + sum(lines_z.values()) * abs(uz))
        force = 0.5 * WATER_DENSITY * DRAG_COEFF * area * v * v
        # the current pushes on the windward face; its centroid height
        # is the moment arm
        if ux:
            xt = max(k[0] for k in doc.cells) if ux > 0 else min(k[0] for k in doc.cells)
            face = [k for k in doc.cells if k[0] == xt]
        else:
            zt = max(k[2] for k in doc.cells) if uz > 0 else min(k[2] for k in doc.cells)
            face = [k for k in doc.cells if k[2] == zt]
        h = (sum(k[1] + .5 for k in face) / max(1, len(face)))
        drag_m = force * h
        fp = out.get("footprint") or {}
        # The restoring lever is measured ALONG THE CURRENT: the distance
        # from the centre-of-mass projection to the footprint edge in the
        # direction the current pushes (a downstream anchor root buys
        # exactly this lever). Min-margin was too pessimistic for any
        # footing that is wide against the flow.
        lever = 0.0
        hull = fp.get("hull") if isinstance(fp.get("hull"), list) else None
        if hull and fp.get("inside"):
            lever = _ray_hull_exit(cx, cz, ux, uz, hull)
        elif fp.get("inside"):
            lever = max(0.0, fp.get("margin", 0.0))
        rest_m = total * lever
        out["drag"] = {
            "direction": (dx, dz), "strength": v,
            "area": round(area, 2), "force": round(force, 2),
            "arm": round(h, 2),
            "lever": round(lever, 2),
            "drag_moment": round(drag_m, 2),
            "restoring_moment": round(rest_m, 2),
            "safety": round(rest_m / max(1e-6, drag_m), 1),
        }
    return out


def physics_issues(doc, an=None):
    """validate()'s physics verdicts, from the same analysis the report
    prints. Errors are things that make the build fall over as authored;
    warnings are the ones that make it fragile."""
    an = an or physics_analysis(doc)
    out = []
    fp = an.get("footprint")
    if fp is not None:
        if not fp["inside"]:
            out.append(("error",
                        "the centre of mass projects OUTSIDE the support "
                        f"polygon (margin {fp['margin']} cells) - the "
                        "structure tips over as built",
                        "shift mass over the footprint: widen the base, "
                        "lighten the overhang, or add ground cells under "
                        "the heavy side"))
        elif fp["stability"] < 0.15:
            out.append(("warn",
                        f"stability ratio {fp['stability']} is slender "
                        f"(tip angle {fp['tip_angle']} deg) - top-heavy for "
                        "its footprint",
                        "lower the centre of mass or widen the base; "
                        "tall-and-narrow needs buttress roots or a heavier "
                        "base material"))
    for c in (an.get("cantilevers") or []):
        if c["reach"] > c["limit"]:
            out.append(("warn",
                        f"a {c['cells']}-cell cantilever reaches {c['reach']} "
                        f"cell(s) from support at {c['at']} - past the "
                        f"{c['limit']}-cell limit for its forms",
                        "put a column or a bracket under the far end, or "
                        "restate the run as girders (form=girder spans 4)"))
    cr = an.get("crush")
    if cr and cr["util"] > 1.0:
        out.append(("error",
                    f"the column at {cr['at']} carries {cr['load']} mass "
                    f"units on a strength-{cr['strength']} material "
                    f"({cr['util']}x over) - it crushes",
                    "use a stronger material there (strength=N on the "
                    "material line), lighten what sits above, or split "
                    "the load across more columns"))
    elif cr and cr["util"] > 0.8:
        out.append(("warn",
                    f"the column at {cr['at']} is at {cr['util']}x of its "
                    "material's strength - near the crush line",
                    "a stronger base material or less stacked mass buys "
                    "headroom"))
    bu = an.get("buoyancy")
    if bu:
        if bu["ratio"] > 1.15 and not bu["anchored"]:
            out.append(("warn",
                        f"specific gravity {bu['ratio']:.2f} - lighter than "
                        "the water it displaces, and ground_extend=0: it "
                        "floats free of the seabed",
                        "declare ground_extend=N to anchor into the "
                        "terrain, or heavier materials"))
        elif bu["ratio"] > 1.15:
            out.append(("warn",
                        f"specific gravity {bu['ratio']:.2f} - it wants to "
                        f"float, held only by ground_extend="
                        f"{doc.ground_extend}",
                        "keep the anchor declared, or add mass so it "
                        "sits"))
    dr = an.get("drag")
    if dr:
        if dr["safety"] < 1.0:
            out.append(("error",
                        f"current drag moment {dr['drag_moment']} beats the "
                        f"restoring moment {dr['restoring_moment']} "
                        f"(safety {dr['safety']}x) - the current tips it "
                        "over",
                        "streamline the windward face, drop the exposed "
                        "height, widen the footing against the current, or "
                        "declare a weaker current"))
        elif dr["safety"] < 1.5:
            out.append(("warn",
                        f"current safety factor {dr['safety']}x is thin for "
                        "a tide-swept build",
                        "more footing on the upstream side or less sail "
                        "area up top"))
    return out


def validate(doc, allowed_forms=None):
    """Everything that can be checked without running the game."""
    out = []
    # A project may restrict itself to a subset of the twelve. Enforced here
    # rather than only asked for in the prompt, because a rule that is only
    # requested is a rule that is sometimes ignored.
    allowed = [f for f in (allowed_forms or []) if f in FORM_ID]
    if allowed and len(allowed) < len(FORMS):
        ok = {FORM_ID[f] for f in allowed}
        stray = {}
        for (x, y, z), c in doc.cells.items():
            if c.form not in ok:
                stray.setdefault(FORMS[c.form][0], []).append((x, y, z))
        if stray:
            for nm, where in sorted(stray.items(), key=lambda kv: -len(kv[1])):
                out.append(("error",
                            f"{len(where)} cell(s) use '{nm}', which this project does not allow "
                            f"(first at {where[0]})",
                            "allowed forms: " + ", ".join(allowed)))
    sx, sy, sz = doc.size
    # Out-of-bounds placements are an ERROR the author can act on: the
    # discarded coordinates are in doc.oob, first offenders named.
    if doc.oob:
        ex = doc.oob[0]["at"]
        out.append(("error",
                    f"{len(doc.oob)} placement(s) fell OUTSIDE the {sx}x{sy}x{sz} volume "
                    f"and were discarded, e.g. ({ex[0]},{ex[1]},{ex[2]}) "
                    f"{doc.oob[0]['form']} at line {doc.oob[0]['line']}",
                    "raise structure size=... or move the part inside the volume"))
    if not doc.cells:
        out.append(("error", "the structure is empty - nothing was placed", ""))
        return out

    bad_ori = []
    bad_clad = []
    for (x, y, z), c in doc.cells.items():
        name, nori, _p, _s, _f, _seal, claddable, _m = (
            FORMS[c.form][0], FORMS[c.form][1], FORMS[c.form][2], FORMS[c.form][3],
            FORMS[c.form][4], FORMS[c.form][5], FORMS[c.form][6], FORMS[c.form][7])
        if c.ori >= nori:
            # natural_column's fractional top lives in bits 6..9 of the
            # same value - legal only when the low bits are a real
            # orientation (parse-time ori_index already enforced it)
            if not (c.form == NATURAL_COLUMN_ID and (c.ori & 0x3F) < nori
                    and 1 <= ((c.ori >> 6) & 0xF) <= 15):
                bad_ori.append((x, y, z, name, c.ori, nori))
        if c.cladmask:
            allowed = rot_faces(ROT[(c.ori & 0x3F) % len(ROT)], claddable)
            if c.cladmask & ~allowed:
                bad_clad.append((x, y, z, name))
    if bad_ori:
        x, y, z, nm, o, n = bad_ori[0]
        out.append(("error",
                    f"{len(bad_ori)} cell(s) use an orientation the form does not have, "
                    f"e.g. ({x},{y},{z}) {nm} ori={o} but {nm} has {n}",
                    f"use ori=0..{n - 1} on a {nm}"))
    if bad_clad:
        x, y, z, nm = bad_clad[0]
        out.append(("error",
                    f"{len(bad_clad)} cell(s) clad a face the form cannot clad, "
                    f"e.g. ({x},{y},{z}) on a {nm}",
                    "cladding is only legal on faces that are full squares on that form"))

    # Standing-up check, GEOMETRY-AWARE. The old BFS treated any face
    # neighbour as joined, so slab_halves stacked with a half-cell air gap
    # or a girder running beside a column all passed while carrying real
    # gaps. Contact now needs actual shared surface between the two shapes
    # (cells_touch), and neighbouring-but-untouched pairs are reported.
    def geo_neighbours(k):
        x, y, z = k
        for d in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
            n = (x + d[0], y + d[1], z + d[2])
            if n in doc.cells and cells_touch(doc, k, n):
                yield n
    ground = {k for k in doc.cells if k[1] == 0}
    seen = set(ground)
    stack = list(ground)
    while stack:
        for n in geo_neighbours(stack.pop()):
            if n not in seen:
                seen.add(n)
                stack.append(n)
    floating = set(doc.cells) - seen
    # (2026.12.6-6) COMPONENT CENSUS - the audit asked for the report in
    # exactly this shape: components detected / connected to ground /
    # floating, and per floating component the line, the cell, the problem
    # and the suggested correction, so the compiler becomes an engineering
    # feedback system rather than a pass/fail stamp.
    comps = _components(doc, geo_neighbours)
    grounded_comps = [c for c in comps if any(k[1] == 0 for k in c)]
    float_comps = [c for c in comps if not any(k[1] == 0 for k in c)]
    if float_comps:
        for ci, comp in enumerate(sorted(float_comps, key=len, reverse=True), 1):
            ex = min(comp, key=lambda k: (k[1], k[0], k[2]))
            line = doc.cell_lines.get(ex, 0)
            near = _nearest_grounded(ex, seen)
            msg = (f"floating component {ci} of {len(float_comps)}: {len(comp)} cell(s) with no "
                   f"face-connected path to the ground, e.g. ({ex[0]},{ex[1]},{ex[2]})"
                   + (f" from line {line}" if line else ""))
            if near:
                nx, ny, nz = near
                fix = (f"connect to an adjacent occupied cell - nearest grounded "
                       f"cell is ({nx},{ny},{nz}); fill the gap between it and "
                       f"({ex[0]},{ex[1]},{ex[2]}) with a touching form (cube, column)")
            else:
                fix = "nothing is grounded yet - start the structure at y=0"
            out.append(("error", msg, fix))
        out.append(("error",
                    f"STRUCTURE CONNECTIVITY: {len(comps)} component(s) detected, "
                    f"{len(grounded_comps)} connected to ground, {len(float_comps)} floating",
                    "every component needs a continuous face-connected path to y=0"))
    else:
        out.append(("ok", f"every one of the {len(doc.cells)} cells reaches the ground "
                          "by real geometric contact"
                          + (f" ({len(comps)} grounded component(s))" if len(comps) > 1 else ""),
                          ""))
    # Neighbours that share a grid wall but NO geometry: the accidental-gap
    # detector. Reported per pair kind so the author can see the pattern.
    # Counted per unordered pair (each pair is visited from both sides).
    kiss = {}
    for k in doc.cells:
        x, y, z = k
        for d in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
            n = (x + d[0], y + d[1], z + d[2])
            if n not in doc.cells or n not in seen:
                continue                  # absent or already reported floating
            if k > n and not cells_touch(doc, k, n):
                pair = (FORMS[doc.cells[k].form][0], FORMS[doc.cells[n].form][0])
                key = tuple(sorted(pair))
                kiss[key] = kiss.get(key, 0) + 1
    for (p1, p2), n in sorted(kiss.items(), key=lambda kv: -kv[1]):
        out.append(("warn",
                    f"{n} neighbour pair(s) of {p1}/{p2} share a grid wall but not their "
                    "geometry - the shapes do not touch",
                    "engine physics joins neighbours, but renderers show a seam; use a "
                    "form that fills the contact or accept it deliberately"))

    used = {c.mat for c in doc.cells.values()}
    declared = {m["id"] for m in doc.materials.values()}
    unused = [a for a, m in doc.materials.items() if m["id"] not in used]
    if unused:
        out.append(("warn", "declared but never used: " + ", ".join(unused), ""))
    if 0 in used:
        out.append(("error", "some cells have no material",
                    "give every place/fill/room a material="))
    # (2026.12.15-1) THE PHYSICS VERDICTS - tipping, cantilever, crush,
    # buoyancy, current drag. From the same physics_analysis() the report
    # prints, so the checks and the numbers can never disagree.
    out.extend(physics_issues(doc))
    return out


# ---------------------------------------------------------------- output
def colored_tris(doc):
    """World triangles with a colour per material, for the preview render."""
    bycol = {m["id"]: m.get("color", "#9AA0A8") for m in doc.materials.values()}
    out = []
    for (x, y, z), c in doc.cells.items():
        rgba = db.parse_color(bycol.get(c.mat, "#9AA0A8")) if db else (154, 160, 168, 255)
        if c.crack:
            # Damage reads as a slight darkening, not a blackout: STRATA's
            # palette is already dark, and three stages at 18% each turned the
            # whole ruin into a silhouette.
            k = 1.0 - 0.06 * c.crack
            rgba = (int(rgba[0] * k), int(rgba[1] * k), int(rgba[2] * k), rgba[3])
        # Preview-only exposure lift. The real palette is soot and iron, which
        # is correct in the game and unreadable in a 250px thumbnail, so the
        # preview is brightened toward mid-grey. Materials stay distinguishable
        # from each other, which is what the picture is for.
        rgba = (min(255, int(rgba[0] * 0.72) + 68),
                min(255, int(rgba[1] * 0.72) + 70),
                min(255, int(rgba[2] * 0.72) + 74), rgba[3])
        for t in form_tris(c.form, c.ori):
            out.append((tuple((p[0] + x, p[1] + y, p[2] + z) for p in t), rgba))
    return out


FORM_GLYPH = {0: "#", 1: "_", 2: ".", 3: "S", 4: "/", 5: "v", 6: "c",
              7: "I", 8: "H", 9: "A", 10: "U", 11: "-",
              # (2026.12.19-3) forms 12..14 had NO glyph, so report() and
              # ascii_plan() KeyError'd on any document using them - a
              # latent crash since natural_column shipped (2026.12.4-8).
              12: "N", 13: "G", 14: "X"}


def ascii_plan(doc, y):
    """One floor, read from above. Buildings survive this projection in a way
    creatures do not - a plan is how architecture has always been drawn."""
    sx, sy, sz = doc.size
    rows = []
    for z in range(sz):
        row = ""
        for x in range(sx):
            c = doc.cells.get((x, y, z))
            row += FORM_GLYPH.get(c.form, "?") if c else " "
        rows.append(f"  |{row}|")
    return "\n".join(rows)


def report(doc, allowed_forms=None):
    sx, sy, sz = doc.size
    issues = validate(doc, allowed_forms)
    errs = [i for i in issues if i[0] == "error"] + [d for d in doc.diags if d[0] == "error"]
    L = ["=" * 62,
         f"STRUCTURE '{doc.name}'   {len(doc.cells)} cells in {sx}x{sy}x{sz}",
         f"STATUS: {'FAIL' if errs else 'PASS'}   {len(errs)} error(s)",
         "=" * 62, ""]
    if doc.diags:
        L.append("PARSE")
        for sev, ln, msg, fix in doc.diags:
            L.append(f"  [{sev.upper()}] line {ln}: {msg}")
            if fix:
                L.append(f"          FIX: {fix}")
        L.append("")
    # Light, in the report, because "is this lit" is a question with a number
    # for an answer and the AI cannot see the render.
    sur = light_survey(doc)
    L.append("LIGHT")
    if not sur["emitters"]:
        L.append("  no emitting material - every standable cell is at level 0")
        L.append(f"  add one, e.g.  material lamp glowstone color=#FFD9A0 light=14")
    else:
        L.append(f"  {sur['emitters']} emitter(s), brightest level {sur['brightest']}")
        L.append(f"  {sur['lit_cells']} cell(s) receive light")
        if sur["standable"]:
            pct = 100.0 * sur["dark_standable"] / sur["standable"]
            L.append(f"  {sur['dark_standable']} of {sur['standable']} standable cells "
                     f"at or below level {sur['threshold']} ({pct:.0f}% dark)")
            if sur["dark_standable"]:
                L.append(f"  darkest standable cell is level {sur['darkest']}")
    L.append("")
    if doc.zones:
        L.append("ZONES")
        for z in doc.zones:
            n = sum(1 for (x, y, z2) in doc.cells
                    if z["lo"][0] <= x <= z["hi"][0]
                    and z["lo"][1] <= y <= z["hi"][1]
                    and z["lo"][2] <= z2 <= z["hi"][2])
            L.append(f"  level {z['level']}  {z['kind']:<8} {z['name']}  "
                     f"({n} cell(s))")
        L.append("")
    else:
        L.append("ZONES")
        L.append("  none declared - the viewer can only slice this by height.")
        L.append('  Add e.g.  zone "ground floor" (0,0,0) (24,4,24) kind=interior level=0')
        L.append("")
    if doc.notes:
        L.append("YOUR NOTES")
        for n in doc.notes:
            L.append(f"  - {n}")
        L.append("")
    # (2026.12.6-6) THE PLACEMENT CONTRACT - ground_extend is echoed so the
    # world-generation side reads it from the report without re-parsing the
    # source, and the author sees the contract they signed.
    L.append("PLACEMENT")
    if doc.ground_extend:
        L.append(f"  ground_extend={doc.ground_extend} - the anchor reaches "
                 f"{doc.ground_extend} cell(s) into the terrain below y=0")
    else:
        L.append("  ground_extend=0 - sits on the terrain surface (declare "
                 "ground_extend=N on the structure line to anchor deeper)")
    L.append("")
    # (2026.12.6-6) CONFLICTING CELL ASSIGNMENTS - the audit's "no
    # conflicting assignments to the same cell". The later write wins; the
    # report now says so instead of losing the first placement silently.
    if doc.overlaps:
        L.append("CELL CONFLICTS (later write wins)")
        for ov in doc.overlaps[:12]:
            at = ov["at"]
            L.append(f"  ({at[0]},{at[1]},{at[2]}) written as {ov['first']} "
                     f"on line {ov['first_line']}, then as {ov['new']} on line {ov['new_line']}")
        if len(doc.overlaps) > 12:
            L.append(f"  ... and {len(doc.overlaps) - 12} more")
        L.append("")
    # (2026.12.6-6) GAMEPLAY - measured, not assumed: passages a player can
    # swim through, and the largest clear rectangle at ground level, so
    # "can a leviathan pass" has a number next to it.
    gp = gameplay_checks(doc)
    L.append("GAMEPLAY (measured at ground level, y=0..1)")
    if gp[1] is None and gp[0] == 0:
        L.append("  no free passage beside the structure at ground level")
    else:
        ex = gp[1]
        L.append(f"  {gp[0]} free 1x2 passage column(s) beside filled cells "
                 f"(e.g. ({ex[0]},*,{ex[1]}))")
        L.append(f"  largest clear rectangle at ground level: {gp[2]}x{gp[3]} "
                 f"cells - a creature needing more than that cannot pass")
    L.append("")
    # (2026.12.15-1) PHYSICS - the static analysis, as measured numbers:
    # mass, centre of mass, the support polygon, cantilevers, column
    # loads, buoyancy and current drag. The model is the voxel-game
    # standard (per-cell stress + rigid-body tipping); the reference with
    # the research grounding is PHYSICS_REFERENCE.md.
    pa = physics_analysis(doc)
    L.append("PHYSICS (static analysis - the authoring model, not the engine's solver)")
    if pa.get("materials"):
        for mrow in pa["materials"]:
            srcnote = "declared" if mrow["declared"] else "from texture"
            L.append(f"  {mrow['alias']:10s} {mrow['texture'] or '?':20s}"
                     f" density {mrow['density']:.2f}  strength {mrow['strength']:g}"
                     f"  ({mrow['cells']} cell(s), {mrow['mass']:.1f} mass, {srcnote})")
        L.append(f"  total mass {pa['total_mass']:.1f} over {pa['cells']} cell(s)"
                 f" ({pa['total_mass'] / max(1, pa['cells']):.2f} avg)")
    if pa.get("com"):
        cx, cy, cz = pa["com"]
        L.append(f"  centre of mass ({cx}, {cy}, {cz})")
        fp = pa.get("footprint")
        if fp:
            if fp["inside"]:
                L.append(f"  support polygon: {fp['ground_cells']} ground cell(s),"
                         f" {fp['hull_vertices']}-vertex hull")
                L.append(f"  tipping margin {fp['margin']} cell(s) - stability ratio"
                         f" {fp['stability']} (tips at ~{fp['tip_angle']} deg)")
            else:
                L.append(f"  centre of mass projects OUTSIDE the support polygon"
                         f" (margin {fp['margin']}) - it tips as built")
    for cv in (pa.get("cantilevers") or [])[:4]:
        state = "OK" if cv["reach"] <= cv["limit"] else "OVER"
        L.append(f"  cantilever: {cv['cells']} cell(s) reaching {cv['reach']}"
                 f" from support at {tuple(cv['at'])} - limit {cv['limit']} [{state}]")
    cr = pa.get("crush")
    if cr:
        L.append(f"  worst column load: {cr['load']:.1f} on strength"
                 f" {cr['strength']:g} at {tuple(cr['at'])} ({cr['util']:.2f} used)")
    bu = pa.get("buoyancy")
    if bu:
        L.append(f"  buoyancy (waterline={bu['waterline']}): displaces"
                 f" {bu['displaced']:.1f} water vs {bu['weight']:.1f} weight"
                 f" - specific gravity {bu['ratio']:.2f}")
        if bu["ratio"] > 1.15:
            L.append(f"    it wants to float"
                     + ("; anchored by ground_extend" if bu["anchored"]
                        else "; NOT anchored - it tears free of the seabed"))
    dr = pa.get("drag")
    if dr:
        L.append(f"  current drag (direction {tuple(dr['direction'])}"
                 f" strength {dr['strength']}): face {dr['area']:.0f} cell(s),"
                 f" force {dr['force']:.1f} at height {dr['arm']:.1f}")
        L.append(f"    drag moment {dr['drag_moment']:.1f} vs restoring"
                 f" {dr['restoring_moment']:.1f} - safety {dr['safety']}x"
                 + ("" if dr["safety"] >= 1.5 else "  (thin - see the checks)"))
    L.append("")
    # (2026.12.6-6) LOD ESTIMATES - the authoring half of the runtime
    # profiler: honest estimates per level, the engine decides the real cost.
    lod = lod_estimates(doc)
    if lod:
        L.append("LOD ESTIMATES (authoring-side, not the engine's numbers)")
        L.append(f"  LOD 0  full detail:      {lod['lod0_cells']} cells")
        L.append(f"  LOD 1  merged clusters:  {lod['lod1_columns']} vertical columns")
        L.append(f"  LOD 2  silhouette:       {lod['lod2_footprint']} footprint cells")
    L.append("")
    L.append("CHECKS")
    for sev, msg, fix in issues:
        L.append(f"  [{sev.upper():5s}] {msg}")
        if fix:
            L.append(f"          -> {fix}")
    L.append("")
    counts = {}
    for c in doc.cells.values():
        counts[FORMS[c.form][0]] = counts.get(FORMS[c.form][0], 0) + 1
    L.append("FORMS USED")
    for nm, n in sorted(counts.items(), key=lambda kv: -kv[1]):
        L.append(f"  {FORM_GLYPH[FORM_ID[nm]]}  {nm:16s} {n}")
    # (2026.12.19-3) the fractional-top census: every natural_column cell
    # whose bits 6..9 carry H, with the H values used - so a crown surface
    # at 2-3 heights and a snapped top are countable in the report itself.
    tops = {}
    for c in doc.cells.values():
        h = nc_top_frac(c.form, c.ori)
        if h:
            tops[h] = tops.get(h, 0) + 1
    if tops:
        L.append("NATURAL TOPS (natural_column bits 6..9, top at H/16)")
        L.append("  " + "  ".join(f"H={h}:{n} cells" for h, n in sorted(tops.items()))
                 + f"  (total {sum(tops.values())} cells)")
    mass = 0.0
    for c in doc.cells.values():
        vol = FORMS[c.form][-1] if 0 <= c.form < len(FORMS) else 1.0
        frac = nc_top_frac(c.form, c.ori)
        if frac:
            vol *= frac / 16.0
        mass += vol
    L.append("")
    L.append(f"MASS  {mass:.1f} cell-equivalents "
             f"({mass / max(1, len(doc.cells)):.2f} average per cell)")
    L.append("")
    L.append("FLOOR PLANS  (top-down, one per level that has anything)")
    for y in range(sy):
        if not any(k[1] == y for k in doc.cells):
            continue
        L.append(f"  y={y}")
        L.append(ascii_plan(doc, y))
    return "\n".join(L)


def export_json(doc, path):
    sx, sy, sz = doc.size
    out = {
        "name": doc.name,
        "format": "strata.structure.v1",
        # (R7, 2026.12.17-5) THE UNITS LINE - additive metadata, the same
        # contract the model track's exports already carry
        # (`units`/`voxPerMetre`). A structure's own unit is the CELL:
        # `size` and every cell's `at` are cell counts, and one cell is
        # one STRATA block is one metre - so cellsPerMetre is 1 and a
        # 7-cell tree is 7 m, never 7/16 = 0.438. voxPerMetre states the
        # SAME metre in the model track's voxels (16 vox = 1 m = 1 block)
        # for consumers that mix tracks; it does NOT rescale cells. The
        # cell records in `cells[].packed` are frozen and unchanged.
        "units": "cells",
        "cellsPerMetre": 1,
        "voxPerMetre": 16,
        "size": [sx, sy, sz],
        "seed": doc.seed,
        "forms": [{"id": i, "name": f[0], "orientations": f[1], "support": f[3],
                   "fluid": f[4], "seal": f[5], "claddable": f[6], "mass": f[-1]}
                  for i, f in enumerate(FORMS)],
        "materials": [{"id": m["id"], "alias": a, "texture": m["texture"],
                       "color": m["color"]} for a, m in doc.materials.items()],
        "cells": [{"at": [x, y, z], "packed": c.packed()}
                  for (x, y, z), c in sorted(doc.cells.items())],
    }
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=1)
    return path


def preview_png(doc, path, w=460, h=380, yaw=35.0, pitch=24.0):
    if db is None:
        return None
    tris = colored_tris(doc)
    if not tris:
        return None
    db.render_mesh_png(tris, w, h, yaw=yaw, pitch=pitch).save_png(path)
    return path


def contact_sheet(doc, path, w=250):
    """Four angles. A building hides its mistakes from a single camera even
    more thoroughly than a creature does."""
    if db is None:
        return None
    tris = colored_tris(doc)
    if not tris:
        return None
    sheet = db.Image(w * 2, w * 2, (18, 19, 23, 255))
    for i, (yaw, pitch) in enumerate([(0, 8), (35, 24), (-75, 18), (20, 72)]):
        img = db.render_mesh_png(tris, w, w, bg=(26, 28, 34, 255), yaw=yaw, pitch=pitch)
        ox, oy = (i % 2) * w, (i // 2) * w
        for y in range(w):
            for x in range(w):
                sheet.put(ox + x, oy + y, img.get(x, y), blend=False)
    sheet.save_png(path)
    return path


def compile_text(text):
    return parse(text)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="structurebridge",
                                 description="Compile a STRATA structure document.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check", help="compile and print the report")
    c.add_argument("file")
    c.add_argument("--sheet", default="", help="also write a four-angle contact sheet")
    b = sub.add_parser("build", help="compile and export")
    b.add_argument("file")
    b.add_argument("--out", default="./out")
    a = ap.parse_args(argv)

    doc = parse(open(a.file, encoding="utf-8").read())
    print(report(doc))
    if a.cmd == "check":
        if getattr(a, "sheet", ""):
            made = contact_sheet(doc, a.sheet)
            print(f"\nContact sheet: {made}" if made else "\n(no contact sheet)")
        return 1 if doc.errors else 0

    os.makedirs(a.out, exist_ok=True)
    slug = doc.name
    made = [export_json(doc, os.path.join(a.out, slug + ".structure.json"))]
    p = preview_png(doc, os.path.join(a.out, slug + "_preview.png"))
    if p:
        made.append(p)
    s = contact_sheet(doc, os.path.join(a.out, slug + "_sheet.png"))
    if s:
        made.append(s)
    print("\nEXPORTED")
    for m in made:
        print(f"  {m}  ({os.path.getsize(m)} bytes)")
    return 1 if doc.errors else 0


if __name__ == "__main__":
    sys.exit(main())
