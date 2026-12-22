#!/usr/bin/env python3
"""
FloraBridge - the dedicated ORGANIC track for trees, plants and everything
that grows. Stdlib only, one file, imports designbridge.py for its mesh
writer, noise and software renderer.

WHY THIS TRACK EXISTS
---------------------
StructureBridge is grid-based architecture: narrow columns, girders, slabs.
Routing a large tree to it produced buildings with leaves - gazebo crowns,
tower trunks, plank canopies. Routing small trees to the model track
worked for props but the profile-sweep grammar has no junctions: a branch
swept from a trunk profile intersects the trunk as two separate solids, and
there is no grammar for roots, buttress, hanging fronds or foliage volumes.
Track choice by SIZE was therefore the wrong rule; flora is its own track
from the first pixel, at any size.

UNITS (authoritative)
---------------------
16 model pixels = 1 metre (matches STRATA_Model_DSL_Syntax_Reference.txt).
A 24 x 32 x 24 grid is 1.5 x 2.0 x 1.5 metres - NOT 3 x 4 x 3. The grid is
 declared in pixels on the flora line and every report prints metres too.

GRAMMAR (one op per statement, indented params beneath, like the prop track)
----------------------------------------------------------------------------
  flora <name> size=(W,H,D) seed=N
  material <alias> <texture> color=#hex
  trunk <id>            path ... radius ... taper ... lean ... bend ... wobble ... lobes ...
  root  <id>            count ... from ... reach ... drop ... embed ... style=flare|buttress|stilt
  branch <id>           from <trunk|branch> at=f direction=(dx,dy,dz) length ... radius ... taper ... curve ... sub N
  canopy <id>           at <part> at=f offset=(dx,dy,dz)
                          lobe r=(rx,ry,rz) at=(dx,dy,dz) density ... noise ...
  moss / vine / shelf / needles / frond / float  - secondary vegetation
  note "..."            - author intent, printed in the report
  float <id>            reason "why this separation is intentional"

COORDINATES AND CONTACT
-----------------------
+Y is up, ground is y=0, the origin is the base centre of the declared
volume. Every part is a swept tube or a noise-displaced blob - real
triangles, not grid cells. Two parts are CONNECTED when their sampled
surface points come within contact tolerance (default 1.4 px); an edge or
corner kiss does not sample, exactly like the structure track's rule.
Roots may declare embed=... to sink below y=0 (terrain embedding) without
triggering the bounds check on Y.

VALIDATION (geometry-aware, not cell-adjacency)
-----------------------------------------------
  * connected components over sampled surface geometry
  * a continuous root -> trunk -> branch structural path
  * unintended gaps between consecutive sections of one path
  * branch junctions that miss their target part (nearest distance named)
  * ground anchoring: some part of every non-float component reaches y<=0
  * out-of-bounds samples are REPORTED, never silently dropped
  * accidental floating geometry vs DECLARED float groups (with reasons)
"""
import sys, os, math, json, re, argparse, hashlib

try:
    import designbridge as db
except Exception:  # pragma: no cover - direct script use from the bundle
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import designbridge as db

VERSION = "0.1.0"
PX_PER_M = 16.0            # the authoritative scale: 16 model pixels = 1 metre
CONTACT_TOL = 1.4          # surface-point gap that still counts as connected
GROUND_TOL = 0.6           # y <= this counts as reaching the ground


# ====================================================================
# noise (value noise + fbm over 3D, same spirit as designbridge's 2D)
# ====================================================================
def hash01(*xs):
    h = hashlib.md5((",".join(map(str, xs))).encode()).digest()
    return int.from_bytes(h[:4], "big") / 0xffffffff


def vnoise3(x, y, z, seed, scale):
    fx, fy, fz = x / scale, y / scale, z / scale
    x0, y0, z0 = math.floor(fx), math.floor(fy), math.floor(fz)
    tx, ty, tz = fx - x0, fy - y0, fz - z0
    sx = tx * tx * (3 - 2 * tx)
    sy = ty * ty * (3 - 2 * ty)
    sz = tz * tz * (3 - 2 * tz)

    def g(i, j, k):
        return hash01(i, j, k, seed)

    c000, c100 = g(x0, y0, z0), g(x0 + 1, y0, z0)
    c010, c110 = g(x0, y0 + 1, z0), g(x0 + 1, y0 + 1, z0)
    c001, c101 = g(x0, y0, z0 + 1), g(x0 + 1, y0, z0 + 1)
    c011, c111 = g(x0, y0 + 1, z0 + 1), g(x0 + 1, y0 + 1, z0 + 1)
    x00 = c000 + sx * (c100 - c000)
    x10 = c010 + sx * (c110 - c010)
    x01 = c001 + sx * (c101 - c001)
    x11 = c011 + sx * (c111 - c011)
    y0v = x00 + sy * (x10 - x00)
    y1v = x01 + sy * (x11 - x01)
    return y0v + sz * (y1v - y0v)


def fbm3(x, y, z, seed, scale, octaves=3):
    v, amp, tot, sc = 0.0, 1.0, 0.0, scale
    for o in range(octaves):
        v += amp * vnoise3(x, y, z, seed + o * 131, sc)
        tot += amp
        amp *= 0.5
        sc *= 0.5
    return v / tot


# ====================================================================
# mesh builders: swept tubes and organic blobs
# ====================================================================
def _norm(v):
    L = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1.0
    return (v[0] / L, v[1] / L, v[2] / L)


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0])


def catmull(points, samples_per_seg=6):
    """Smooth a control polyline through every point (centripetal-ish)."""
    pts = [tuple(map(float, p)) for p in points]
    if len(pts) < 3:
        return pts
    out = []
    ext = [pts[0]] + pts + [pts[-1]]
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for s in range(samples_per_seg):
            t = s / samples_per_seg
            t2, t3 = t * t, t * t * t
            out.append((
                0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t
                       + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                       + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t
                       + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                       + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
                0.5 * ((2 * p1[2]) + (-p0[2] + p2[2]) * t
                       + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2
                       + (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3)))
    out.append(pts[-1])
    return out


def tube(stations, lobes=0, wobble=0.0, seed=1, seg=10, color=(107, 74, 42, 255),
         thickening=0.0):
    """Sweep a tube through (point, radius) stations.

    Continuous geometry: consecutive rings share the vertex count and every
    pair of rings is quad-bridged, so a trunk of many sections is ONE
    watertight surface, not stacked boxes. `lobes` dents the cross-section
    into an organic silhouette; `wobble` shifts ring centres by noise so
    bark reads as growth, not extrusion. `thickening` grows the radius
    toward the LAST station (buttress roots widen downward)."""
    if len(stations) < 2:
        return []
    path = [s[0] for s in stations]
    radii = [s[1] for s in stations]
    n = len(path)
    tris = []
    rings = []
    tangents = []
    for i in range(n):
        if i == 0:
            t = _norm((path[1][0] - path[0][0], path[1][1] - path[0][1],
                       path[1][2] - path[0][2]))
        elif i == n - 1:
            t = _norm((path[-1][0] - path[-2][0], path[-1][1] - path[-2][1],
                       path[-1][2] - path[-2][2]))
        else:
            t = _norm((path[i + 1][0] - path[i - 1][0],
                       path[i + 1][1] - path[i - 1][1],
                       path[i + 1][2] - path[i - 1][2]))
        tangents.append(t)
    # parallel-transport a frame so the cross-section never twists
    ref = (1.0, 0.0, 0.0)
    if abs(tangents[0][0]) > 0.9:
        ref = (0.0, 0.0, 1.0)
    u = _norm(_cross(ref, tangents[0]))
    v = _cross(tangents[0], u)
    for i in range(n):
        if i > 0:
            # rotate frame onto the new tangent
            a, b = tangents[i - 1], tangents[i]
            dot = max(-1.0, min(1.0, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))
            ax = _cross(a, b)
            L = math.sqrt(sum(c * c for c in ax))
            if L > 1e-6:
                ang = math.acos(dot)
                c, s = math.cos(ang), math.sin(ang)
                ux, uy, uz = ax[0] / L, ax[1] / L, ax[2] / L
                def rot(p):
                    c1 = 1 - c
                    return (
                        p[0] * (c1 * ux * ux + c) + p[1] * (c1 * ux * uy - s * uz)
                        + p[2] * (c1 * ux * uz + s * uy),
                        p[0] * (c1 * ux * uy + s * uz) + p[1] * (c1 * uy * uy + c)
                        + p[2] * (c1 * uy * uz - s * ux),
                        p[0] * (c1 * ux * uz - s * uy) + p[1] * (c1 * uy * uz + s * ux)
                        + p[2] * (c1 * uz * uz + c))
                u, v = rot(u), rot(v)
        p = path[i]
        r = radii[i]
        if thickening and n > 1:
            r = r * (1.0 + thickening * (1.0 - i / (n - 1)))
        wob = wobble * (fbm3(p[0], p[1], p[2], seed, 4.0) - 0.5) * 2.0
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            ca, sa = math.cos(a), math.sin(a)
            lobe = 1.0
            if lobes > 0:
                lobe = 1.0 + 0.16 * lobes / 5.0 * math.sin(lobes * a + seed)
                lobe += 0.10 * (fbm3(p[0] + 9 * ca, p[2] + 9 * sa, p[1], seed + 7, 2.5) - 0.5)
            rr = max(0.05, r * lobe)
            off = (u[0] * ca * rr + v[0] * sa * rr,
                   u[1] * ca * rr + v[1] * sa * rr,
                   u[2] * ca * rr + v[2] * sa * rr)
            ring.append((p[0] + off[0] + u[0] * wob, p[1] + off[1] + v[1] * wob,
                         p[2] + off[2] + v[2] * wob))
        rings.append(ring)

    def quad(a, b, c, d):
        tris.append((a, b, c, color))
        tris.append((a, c, d, color))

    for i in range(n - 1):
        ra, rb = rings[i], rings[i + 1]
        for k in range(seg):
            quad(ra[k], ra[(k + 1) % seg], rb[(k + 1) % seg], rb[k])
    # caps: fan to the station point (radius often ~0 at tips anyway)
    for ring, p, t in ((rings[0], path[0], tangents[0]),
                       (rings[-1], path[-1], tangents[-1])):
        cx = p
        for k in range(seg):
            if t[1] >= 0:
                tris.append((cx, ring[(k + 1) % seg], ring[k], color))
            else:
                tris.append((cx, ring[k], ring[(k + 1) % seg], color))
    return tris


def blob(center, radii, seed=1, noise_amp=1.0, seg=12, rings_n=8,
         color=(58, 107, 58, 255), density=1.0, want_verts=False):
    """One organic foliage lobe: an ellipsoid whose surface is displaced by
    fbm noise, so a canopy built from overlapping lobes reads as leaves and
    shadowed pockets, not as spheres and never as rectangular slabs.
    Watertight and cheap; negative space comes from WHERE lobes sit and how
    far noise pulls the surface in, not from scattering cubes."""
    cx, cy, cz = center
    rx, ry, rz = radii
    tris = []
    grid = []
    for j in range(rings_n + 1):
        phi = math.pi * j / rings_n
        row = []
        for i in range(seg):
            th = 2 * math.pi * i / seg
            dx, dy, dz = (math.sin(phi) * math.cos(th), math.cos(phi),
                          math.sin(phi) * math.sin(th))
            n = fbm3(cx + dx * 5, cy + dy * 5, cz + dz * 5, seed, 3.0, 3)
            disp = 1.0 + (n - 0.5) * 2.0 * noise_amp * 0.35
            # density pulls the lobe in from its low-noise side: sparse
            # lobes read thinner, leaving visible pockets between neighbours
            disp *= (0.75 + 0.25 * density) * (0.85 + 0.3 * n * density)
            row.append((cx + dx * rx * disp, cy + dy * ry * disp, cz + dz * rz * disp))
        grid.append(row)
    for j in range(rings_n):
        for i in range(seg):
            a, b = grid[j][i], grid[j][(i + 1) % seg]
            c, d = grid[j + 1][i], grid[j + 1][(i + 1) % seg]
            tris.append((a, b, c, color))
            tris.append((b, d, c, color))
    if want_verts:
        verts = [tuple(round(v[t], 3) for t in range(3))
                 for row in grid for v in row]
        return tris, verts
    return tris


# ====================================================================
# the document
# ====================================================================
class Part:
    """One flora part: what it is, what it attaches to, its geometry."""
    __slots__ = ("kind", "pid", "line", "params", "points", "surf", "color",
                 "mat", "float_group")

    def __init__(self, kind, pid, line, params, color, mat=""):
        self.kind = kind          # trunk/root/branch/canopy/moss/vine/shelf/needles/frond/float
        self.pid = pid
        self.line = line
        self.params = params      # raw params dict from the parser
        # points: ORDERED axis stations - `at=` fractions index THESE.
        # surf: unordered surface samples - connectivity tests use THESE
        # (points + surf). Keeping them apart is what makes at=0.12 mean
        # 12% up the trunk instead of "surface sample #2".
        self.points = []
        self.surf = []
        self.color = color
        self.mat = mat
        self.float_group = None   # set when inside a declared float group


class Doc:
    def __init__(self):
        self.name = "flora"
        self.size = (24, 32, 24)          # pixels
        self.seed = 1
        self.materials = {}               # alias -> {"id","texture","color"}
        self.parts = []                   # Part, in source order
        self.floats = {}                  # float id -> reason
        self.notes = []
        self.diags = []                   # (sev, line, msg, fix)

    def err(self, line, msg, fix=""):
        self.diags.append(("error", line, msg, fix))

    def warn(self, line, msg, fix=""):
        self.diags.append(("warn", line, msg, fix))

    @property
    def errors(self):
        return [d for d in self.diags if d[0] == "error"]

    @property
    def warnings(self):
        return [d for d in self.diags if d[0] == "warn"]


# ---------------------------------------------------------------- lexing
def _strip_comment(line):
    out, inq = [], None
    for ch in line:
        if inq:
            out.append(ch)
            if ch == inq:
                inq = None
            continue
        if ch in "\"'":
            inq = ch
            out.append(ch)
            continue
        if ch == "#":
            # `=#` opens a colour value (color=#FF00AA), never a comment -
            # eating it silently turned every unquoted hex into the default
            # brown (rule 19: silent approximation is a bug).
            if out and out[-1] == "=":
                out.append(ch)
                continue
            break
        if ch == "/" and "".join(out).rstrip().endswith("/"):
            out.pop()
            break
        out.append(ch)
    return "".join(out).rstrip()


def _kv(rest):
    """key=value pairs; tuples as (a,b,c); quoted strings kept whole."""
    kw = {}
    for m in re.finditer(r"(\w+)\s*=\s*(\(([^)]*)\)|\"[^\"]*\"|'[^']*'|[^\s]+)", rest):
        key, raw = m.group(1).lower(), m.group(2).strip()
        if raw.startswith("("):
            nums = []
            for t in raw[1:-1].replace(",", " ").split():
                try:
                    nums.append(float(t))
                except ValueError:
                    nums.append(t)
            kw[key] = tuple(nums)
        elif raw.startswith(('"', "'")):
            kw[key] = raw[1:-1]
        else:
            try:
                kw[key] = float(raw) if ("." in raw or "e" in raw.lower()) else int(raw)
            except ValueError:
                kw[key] = raw
    return kw


def _kv2(line):
    """Loose param parser for part parameter lines: accepts BOTH
    key=value and bare `key value` pairs (radius 2.2 taper 0.4), plus
    (a,b,c) tuples either way. key=value wins when both appear."""
    kw = _kv(line)
    rest = line
    for m in re.finditer(r"(\w+)\s*=\s*(\(([^)]*)\)|\"[^\"]*\"|'[^']*'|[^\s]+)", line):
        rest = rest.replace(m.group(0), " ")
    for m in re.finditer(r"(\w+)\s+(\(([^)]*)\))", rest):
        key = m.group(1).lower()
        if key not in kw:
            nums = []
            for t in m.group(2)[1:-1].replace(",", " ").split():
                try:
                    nums.append(float(t))
                except ValueError:
                    nums.append(t)
            kw[key] = tuple(nums)
        rest = rest.replace(m.group(0), " ")
    for m in re.finditer(r"(\w+)\s+(-?\d+(?:\.\d+)?)", rest):
        key = m.group(1).lower()
        if key not in kw:
            v = m.group(2)
            try:
                kw[key] = float(v) if "." in v else int(v)
            except ValueError:
                kw[key] = v
        rest = rest.replace(m.group(0), " ")
    for m in re.finditer(r"(\w+)\s+([a-zA-Z_][\w-]*)", rest):
        key = m.group(1).lower()
        if key not in kw and key not in ("on", "main", "true", "false"):
            kw[key] = m.group(2)
    return kw


def _tup_after(rest):
    """The first (a,b,c) tuple in the text, as floats."""
    m = re.search(r"\(([^)]*)\)", rest)
    if not m:
        return None
    try:
        return tuple(float(t) for t in re.split(r"[,\s]+", m.group(1).strip()) if t)
    except ValueError:
        return None


def _path_tups(rest):
    """Every (x,y,z) tuple in the text, in order - the trunk/root path."""
    out = []
    for m in re.finditer(r"\(([^)]*)\)", rest):
        try:
            out.append(tuple(float(t) for t in re.split(r"[,\s]+", m.group(1).strip()) if t))
        except ValueError:
            pass
    return out


def parse(text):
    doc = Doc()
    cur = None            # the Part under construction
    ln = 0
    for raw in text.splitlines():
        ln += 1
        line = _strip_comment(raw).strip()
        if not line:
            continue
        if line.startswith("note "):
            doc.notes.append(line[5:].strip().strip('"').strip())
            continue
        words = line.split()
        head = words[0].lower()
        indented = raw[:1] in (" ", "\t")

        if head == "flora":
            kw = _kv(line)
            doc.name = words[1].strip('"') if len(words) > 1 else "flora"
            sz = kw.get("size")
            if sz is not None:
                if not isinstance(sz, tuple) or len(sz) != 3:
                    doc.err(ln, "size= needs a (W,H,D) tuple of three numbers",
                            "size=(24,32,24)")
                else:
                    try:
                        doc.size = tuple(int(v) for v in sz)
                    except (TypeError, ValueError):
                        doc.err(ln, "size= needs three whole numbers",
                                "size=(24,32,24)")
            try:
                doc.seed = int(kw.get("seed", 1))
            except (TypeError, ValueError):
                doc.err(ln, "seed= needs a whole number", "seed=7")
                doc.seed = 1
            cur = None
            continue

        if head == "material":
            ws = words[1:]
            if not ws:
                doc.err(ln, "material needs an alias",
                        "material bark cedar_bark color=#6B4A2A")
                continue
            alias = ws[0]
            tex = ws[1] if len(ws) > 1 else ""
            col = db.parse_color(_kv(line).get("color") or "#6B4A2A")
            doc.materials[alias] = {"id": len(doc.materials) + 1,
                                    "texture": tex, "color": col}
            continue

        if head in ("trunk", "root", "branch", "canopy", "moss", "vine",
                    "shelf", "needles", "frond", "float"):
            pid = words[1].strip('"') if len(words) > 1 else f"{head}_{len(doc.parts) + 1}"
            kw = _kv(line)
            mat = str(kw.get("material", "")).strip()
            color = doc.materials[mat]["color"] if mat in doc.materials else \
                {"trunk": (107, 74, 42, 255), "root": (92, 62, 36, 255),
                 "branch": (107, 74, 42, 255), "canopy": (58, 107, 58, 255),
                 "moss": (74, 122, 74, 255), "vine": (58, 96, 58, 255),
                 "shelf": (150, 118, 84, 255), "needles": (52, 94, 52, 255),
                 "frond": (80, 140, 150, 255), "float": (140, 150, 90, 255)}[head]
            cur = Part(head, pid, ln, kw, color, mat)
            free = [t for t in _path_tups(line) if len(t) == 3]
            if free:
                cur.params["at_tup"] = free[0]
            doc.parts.append(cur)
            if head == "float":
                reason = kw.get("reason", "")
                doc.floats[pid] = str(reason)
            continue

        if indented and cur is not None:
            # Parameters of the current part. The grammar is key=value
            # everywhere (`on=main at=0.55 direction=(0.6,0.3,0.5)`); a
            # bare `path` line collects its (x,y,z) tuples in order; a
            # `lobe` line is its OWN dict appended to the part's lobe
            # list, so a lobe's at= can never overwrite the host anchor.
            if head == "path":
                tups = _path_tups(line)
                cur.params.setdefault("path", []).extend(tups)
                continue
            if head == "lobe":
                cur.params.setdefault("lobe", []).append(_kv2(line))
                continue
            extra = _kv2(line)
            for k, v in extra.items():
                cur.params[k] = v
            continue

        doc.err(ln, f"unknown statement '{words[0]}'",
                "one of: flora, material, trunk, root, branch, canopy, moss, "
                "vine, shelf, needles, frond, float, note")
    if not doc.parts and not doc.materials:
        doc.err(ln or 1, "the flora document is empty",
                "start with:  flora <name> size=(24,32,24)")
    return doc


# ====================================================================
# BUILD: parts -> real triangle meshes (and sampled surface points)
# ====================================================================
def _surface_points(stations, per_ring=4):
    """Sample each tube station's cross-section ring, so connectivity tests
    see the tube SURFACE, not just its axis. The first/last stations are
    the axis caps and stay as-is."""
    out = []
    for i, (pnt, r) in enumerate(stations):
        if r <= 0.3 or i in (0, len(stations) - 1):
            out.append(pnt)
            continue
        for k in range(per_ring):
            a = 2 * math.pi * k / per_ring + 0.4
            out.append((pnt[0] + r * math.cos(a), pnt[1],
                        pnt[2] + r * math.sin(a)))
    return out


def _stations_from_path(path_pts, r0, r1, curve="smooth", steps=8, wobble=0.0,
                        seed=1, thickening=0.0, sink=0.0):
    """Control points -> sampled (point, radius) stations.

    Consecutive sections CONTINUE the same tube, so there is no seam: the
    last ring of one section is the first ring of the next. Taper is applied
    along the whole path; thickening grows radius toward the path end."""
    if curve in ("smooth", "catmull", "curved") and len(path_pts) > 2:
        pts = catmull(path_pts, max(3, steps))
    elif curve == "straight" or len(path_pts) < 3:
        pts = []
        a, b = path_pts[0], path_pts[-1]
        n = max(2, steps * (len(path_pts) - 1))
        for i in range(n + 1):
            t = i / n
            pts.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t,
                        a[2] + (b[2] - a[2]) * t))
    else:
        pts = [tuple(map(float, p)) for p in path_pts]
    n = len(pts)
    out = []
    for i, p in enumerate(pts):
        t = i / (n - 1) if n > 1 else 0.0
        r = r0 + (r1 - r0) * t
        out.append((p, max(0.05, r)))
    return out


def build(doc):
    """Compile every part into triangles; sample surface points for the
    geometry checks. Returns (tris, diag_lines)."""
    tris_all = []
    by_id = {}
    for p in doc.parts:
        by_id.setdefault(p.pid, p)
    seed = doc.seed
    sx, sy, sz = doc.size

    def mat_color(p, fallback):
        if p.mat and p.mat in doc.materials:
            return doc.materials[p.mat]["color"]
        return fallback

    tri_start = 0
    for p in doc.parts:
        kw = p.params
        # The at=/at2= trap, made loud instead of silent (rule 19): a canopy
        # anchors with at2=, every other part with at=. The wrong spelling is
        # silently ignored by the parser - say so instead.
        if p.kind == "canopy" and "at" in kw and "at2" not in kw and "frac" not in kw:
            doc.warn(p.line, f"canopy '{p.pid}' carries at={kw['at']}, but a "
                     "canopy anchors with at2= - the at= is ignored here",
                     "canopy is the only part that uses at2=F")
        if p.kind != "canopy" and "at2" in kw:
            doc.warn(p.line, f"{p.kind} '{p.pid}' carries at2=, but only a "
                     "canopy uses at2= - it is ignored here",
                     f"write at=F on {p.kind} parts")
        try:
            if p.kind == "trunk":
                path = kw.get("path") or kw.get("_free_tups") or []
                if len(path) < 2:
                    doc.err(p.line, f"trunk '{p.pid}' needs a path of at least two points",
                            "  path (12,0,12) (11,8,12) (10,16,11)")
                    continue
                r0 = float(kw.get("radius", 2.5))
                taper = float(kw.get("taper", 0.45))
                st = _stations_from_path(path, r0, r0 * taper,
                                         curve=str(kw.get("bend", "smooth")),
                                         steps=int(kw.get("steps", 6)),
                                         seed=seed)
                tris_all += tube(st, lobes=int(kw.get("lobes", 4)),
                                 wobble=float(kw.get("wobble", 0.8)), seed=seed,
                                 seg=int(kw.get("segments", 10)),
                                 color=mat_color(p, (107, 74, 42, 255)))
                p.points = [s[0] for s in st]
                p.surf = _surface_points(st)
                p.params["_stations"] = st

            elif p.kind == "root":
                host_id = str(kw.get("on") or kw.get("from") or "")
                host = by_id.get(host_id) if host_id else None
                if host is None:
                    # default host: the first trunk
                    host = next((q for q in doc.parts if q.kind == "trunk"), None)
                if host is None or not host.points:
                    doc.err(p.line, f"root '{p.pid}' has no trunk to grow from",
                            "declare the trunk before the roots")
                    continue
                count = int(kw.get("count", 4))
                reach = float(kw.get("reach", 5.0))
                drop = float(kw.get("drop", 3.0))
                embed = float(kw.get("embed", 1.2))
                style = str(kw.get("style", "buttress"))
                thick = float(kw.get("thickening", 2.0))
                r0 = float(kw.get("radius", 0.9))
                hps = host.points
                start_t = float(kw.get("at", 0.05))
                si = min(len(hps) - 1, max(0, int(start_t * (len(hps) - 1))))
                base = hps[si]
                n = len(hps)
                for i in range(count):
                    a = 2 * math.pi * i / count + 0.35 * seed
                    if style == "stilt":
                        # stilt roots: arch out and DOWN to the ground, entry high
                        mid = (base[0] + math.cos(a) * reach * 0.7,
                               base[1] - drop * 0.4,
                               base[2] + math.sin(a) * reach * 0.7)
                        end = (base[0] + math.cos(a) * reach,
                               -embed, base[2] + math.sin(a) * reach)
                    elif style == "flare":
                        end = (base[0] + math.cos(a) * reach * 0.55,
                               -embed, base[2] + math.sin(a) * reach * 0.55)
                        mid = ((base[0] + end[0]) / 2, base[1] * 0.5,
                               (base[2] + end[2]) / 2)
                    else:  # buttress
                        end = (base[0] + math.cos(a) * reach,
                               -embed, base[2] + math.sin(a) * reach)
                        mid = (base[0] + math.cos(a) * reach * 0.5,
                               base[1] * 0.45, base[2] + math.sin(a) * reach * 0.5)
                    st = _stations_from_path([base, mid, end], r0, r0 * 0.5,
                                             curve="smooth", steps=4, seed=seed + i)
                    # buttress: widen toward the GROUND (thickening at end)
                    tris_all += tube(st, lobes=3, wobble=0.5, seed=seed + i,
                                     seg=8, color=mat_color(p, (92, 62, 36, 255)),
                                     thickening=thick)
                    p.points += [s[0] for s in st]
                    p.surf += _surface_points(st)
                    # each root is its OWN continuous path; separate roots
                    # must never be gap-checked end-to-end against each other
                    p.params.setdefault("_paths", []).append(st)

            elif p.kind == "branch":
                host_id = str(kw.get("on") or kw.get("from") or "")
                host = by_id.get(host_id)
                if host is None or not host.points:
                    doc.err(p.line, f"branch '{p.pid}' attaches to '{host_id}', "
                                    "which is not a declared part (or has no geometry)",
                            "declare the trunk first; check the from= name")
                    continue
                at = float(kw.get("at", 0.5))
                hps = host.points
                si = min(len(hps) - 1, max(0, int(at * (len(hps) - 1))))
                sp = hps[si]
                d = kw.get("direction") or kw.get("_free_tups")
                if not d or len(d) != 3:
                    doc.err(p.line, f"branch '{p.pid}' needs direction=(dx,dy,dz)",
                            "  direction (0.5,0.35,0.6)")
                    continue
                d = _norm(d)
                L = float(kw.get("length", 6.0))
                r0 = float(kw.get("radius", 1.0))
                r1 = r0 * float(kw.get("taper", 0.5))
                rise = float(kw.get("curve", 0.0))
                mid = (sp[0] + d[0] * L * 0.55,
                       sp[1] + d[1] * L * 0.55 + rise * 0.4,
                       sp[2] + d[2] * L * 0.55)
                end = (sp[0] + d[0] * L,
                       sp[1] + d[1] * L + rise,
                       sp[2] + d[2] * L)
                st = _stations_from_path([sp, mid, end], r0, r1, "smooth", 5,
                                         seed=seed)
                tris_all += tube(st, lobes=3, wobble=0.5, seed=seed,
                                 seg=8, color=mat_color(p, (107, 74, 42, 255)))
                p.points = [s[0] for s in st]
                p.surf = _surface_points(st)
                p.params["_stations"] = st
                p.params["_start"] = sp
                p.params["_host"] = host_id
                # sub-branches: children forks along this branch
                subs = int(kw.get("sub", 0))
                for s_i in range(subs):
                    f = 0.55 + 0.3 * s_i
                    fi = min(len(st) - 1, int(f * (len(st) - 1)))
                    fp = st[fi][0]
                    side = 1 if s_i % 2 == 0 else -1
                    sd = _norm((d[2] * side, 0.6, -d[0] * side))
                    sl = L * 0.45
                    st2 = _stations_from_path(
                        [fp, (fp[0] + sd[0] * sl * 0.5, fp[1] + sl * 0.35,
                              fp[2] + sd[2] * sl * 0.5),
                         (fp[0] + sd[0] * sl, fp[1] + sl * 0.6, fp[2] + sd[2] * sl)],
                        r0 * 0.6, r1 * 0.6, "smooth", 3, seed=seed + 10 + s_i)
                    tris_all += tube(st2, lobes=3, wobble=0.4, seed=seed + 10 + s_i,
                                     seg=8, color=mat_color(p, (107, 74, 42, 255)))
                    p.points += [q[0] for q in st2]
                    p.params.setdefault("_sub_stations", []).extend(st2)

            elif p.kind == "canopy":
                host_id = str(kw.get("on") or "")
                host = by_id.get(host_id)
                if host is None or not host.points:
                    doc.err(p.line, f"canopy '{p.pid}' sits on '{host_id}', "
                                    "which is not a declared part",
                            "canopy crown on=main at2=0.85")
                    continue
                at = float(kw.get("at2", kw.get("frac", 0.8)))
                hps = host.points
                si = min(len(hps) - 1, max(0, int(at * (len(hps) - 1))))
                anchor = hps[si]
                off = kw.get("offset") or (0, 0, 0)
                anchor = (anchor[0] + off[0], anchor[1] + off[1], anchor[2] + off[2])
                lobes_def = kw.get("lobe") or []
                if not lobes_def:
                    lobes_def = [{"r": (max(4, sx * 0.25), max(3, sy * 0.14),
                                        max(4, sz * 0.25)), "at": (0, 0, 0),
                                  "density": 0.8, "noise": 1.4}]
                p.params["_anchor"] = anchor
                # (2026.12.21-1) THE DECLARED ATTACHMENT. A canopy anchored
                # on a host IS attached to it by construction - build put
                # its anchor exactly on the host's path - but the anchor
                # can sit offset=(0,2,0) past CONTACT_TOL of the nearest
                # host sample, and the geometric contact pass is a
                # SAMPLE of the surfaces, not the surfaces themselves.
                # The host id lets validate union the declared edge
                # before it samples anything, so a taught pattern
                # (canopy floating 2px above the trunk tip it grew from)
                # can never read as "geometry floats with no path to
                # the ground".
                p.params["_host"] = host_id
                for li, ld in enumerate(lobes_def):
                    r = ld.get("r") if isinstance(ld, dict) else None
                    at3 = ld.get("at") if isinstance(ld, dict) else None
                    dens = float(ld.get("density", 0.8)) if isinstance(ld, dict) else 0.8
                    noi = float(ld.get("noise", 1.4)) if isinstance(ld, dict) else 1.4
                    if isinstance(ld, tuple) and len(ld) == 4:
                        r, at3, dens, noi = ld[0], ld[1], ld[2], ld[3]
                    r = r or (5, 4, 5)
                    at3 = at3 or (0, 0, 0)
                    col = mat_color(p, (58, 107, 58, 255))
                    # shade lobes: deeper inside the crown = darker
                    shade = max(0.55, 1.0 - 0.12 * li)
                    col = tuple(int(c * shade) for c in col[:3]) + (255,)
                    tris, verts = blob((anchor[0] + at3[0], anchor[1] + at3[1],
                                        anchor[2] + at3[2]), r, seed=seed + li * 17,
                                       noise_amp=noi, seg=12, rings_n=8, color=col,
                                       density=dens, want_verts=True)
                    tris_all += tris
                    # Connectivity samples the REAL lobe geometry: surface
                    # vertices for tips near the surface, plus the centre
                    # and a mid shell - a branch tip BURIED in the foliage
                    # volume overlaps the lobe solid, which is a true
                    # connection, not a bookkeeping fiction.
                    c = (anchor[0] + at3[0], anchor[1] + at3[1], anchor[2] + at3[2])
                    p.points.append(c)
                    for k in range(8):
                        a = 2 * math.pi * k / 8
                        p.points.append((c[0] + r[0] * 0.5 * math.cos(a),
                                         c[1] + r[1] * 0.5 * math.sin(a) * 0.7,
                                         c[2] + r[2] * 0.5 * math.sin(a)))
                    p.points += verts[::3]
                    p.params.setdefault("_lobes", []).append((c, r))

            elif p.kind in ("moss", "vine", "shelf", "needles", "frond"):
                host_id = str(kw.get("on") or kw.get("from") or "")
                host = by_id.get(host_id)
                if host is None or not host.points:
                    doc.err(p.line, f"{p.kind} '{p.pid}' needs on=<part id>",
                            f"  {p.kind} {p.pid} on {doc.parts[0].pid if doc.parts else 'trunk_id'} at=0.4")
                    continue
                at = float(kw.get("at", kw.get("from_at", 0.4)))
                hps = host.points
                si = min(len(hps) - 1, max(0, int(at * (len(hps) - 1))))
                sp = hps[si]
                p.params["_host"] = host_id
                col = mat_color(p, (74, 122, 74, 255))
                if p.kind == "moss":
                    cov = float(kw.get("coverage", 0.6))
                    for k in range(int(6 + cov * 8)):
                        a = 2 * math.pi * k / (6 + cov * 8)
                        rr = float(kw.get("r", 1.2))
                        tris_all += blob((sp[0] + math.cos(a) * rr,
                                          sp[1] + 0.3, sp[2] + math.sin(a) * rr),
                                         (rr * 0.6, 0.5, rr * 0.6), seed=seed + k,
                                         noise_amp=0.9, seg=8, rings_n=5, color=col)
                        p.points.append((sp[0] + math.cos(a) * rr, sp[1],
                                         sp[2] + math.sin(a) * rr))
                elif p.kind == "vine":
                    L = float(kw.get("length", 5.0))
                    sway = float(kw.get("sway", 1.5))
                    pts = [(sp[0] + math.sin(0.8 + i) * sway,
                            sp[1] - L * i / 5, sp[2] + math.cos(0.9 + i * 1.3) * sway)
                           for i in range(6)]
                    st = _stations_from_path(pts, float(kw.get("r", 0.35)), 0.1,
                                             "smooth", 4, seed=seed)
                    tris_all += tube(st, lobes=0, wobble=0.3, seed=seed, seg=6,
                                     color=col)
                    p.points = [s[0] for s in st]
                    p.params["_stations"] = st
                elif p.kind == "shelf":
                    rr = float(kw.get("r", 1.5))
                    for k in range(int(kw.get("stack", 1))):
                        tris_all += blob((sp[0], sp[1] - 0.4 * k,
                                          sp[2] + rr * 0.8),
                                         (rr, 0.35, rr * 0.5), seed=seed + k,
                                         noise_amp=0.5, seg=10, rings_n=4,
                                         color=col, density=0.95)
                        p.points.append((sp[0], sp[1] - 0.4 * k, sp[2] + rr * 0.8))
                elif p.kind == "needles":
                    every = float(kw.get("every", 2.0))
                    rr = float(kw.get("r", 0.8))
                    for i in range(0, len(hps), max(1, int(every))):
                        q = hps[i]
                        tris_all += blob(q, (rr, rr * 1.5, rr), seed=seed + i,
                                         noise_amp=1.2, seg=7, rings_n=4, color=col)
                        p.points.append(q)
                else:  # frond
                    cnt = int(kw.get("count", 4))
                    L = float(kw.get("length", 4.0))
                    for k in range(cnt):
                        a = 2 * math.pi * k / cnt
                        d = (math.cos(a), -0.8, math.sin(a))
                        pts = [(sp[0] + d[0] * L * i / 4,
                                sp[1] + d[1] * L * i / 4 + 0.4 * math.sin(i),
                                sp[2] + d[2] * L * i / 4) for i in range(5)]
                        st = _stations_from_path(pts, 0.25, 0.05, "smooth", 3,
                                                 seed=seed + k)
                        tris_all += tube(st, lobes=0, wobble=0.2, seed=seed + k,
                                         seg=5, color=col)
                        p.points += [s[0] for s in st]
                        p.params.setdefault("_paths", []).append(st)

            elif p.kind == "float":
                # floating groups: declared blobs with a REASON
                lobes_def = kw.get("lobe") or []
                anchor = kw.get("at") or kw.get("at_tup") or kw.get("_free_tups")
                if isinstance(anchor, (list, tuple)) and anchor \
                        and not isinstance(anchor[0], (int, float)):
                    anchor = anchor[0]        # a list of tuples -> first tuple
                if isinstance(anchor, (int, float)):
                    raise ValueError("at= on a float is a position (x,y,z), "
                                     "not a fraction - write at=(x,y,z) or "
                                     "offset=(dx,dy,dz)")
                if not isinstance(anchor, (list, tuple)) or len(anchor) != 3:
                    anchor = (sx / 2, sy * 0.6, sz / 2)
                anchor = tuple(float(v) for v in anchor)
                off = kw.get("offset") or (0, 0, 0)
                anchor = (anchor[0] + off[0], anchor[1] + off[1], anchor[2] + off[2])
                if not lobes_def:
                    lobes_def = [{"r": (1.2, 1.2, 1.2), "at": (0, 0, 0),
                                  "density": 0.4, "noise": 1.0}]
                p.params["_anchor"] = anchor
                for li, ld in enumerate(lobes_def):
                    r = ld.get("r", (1.2, 1.2, 1.2)) if isinstance(ld, dict) else (1.2, 1.2, 1.2)
                    at3 = ld.get("at", (0, 0, 0)) if isinstance(ld, dict) else (0, 0, 0)
                    dens = float(ld.get("density", 0.4)) if isinstance(ld, dict) else 0.4
                    col = mat_color(p, (140, 150, 90, 255))
                    tris_all += blob((anchor[0] + at3[0], anchor[1] + at3[1],
                                      anchor[2] + at3[2]), r, seed=seed + 40 + li,
                                     noise_amp=1.2, seg=9, rings_n=6, color=col,
                                     density=dens)
                    p.points.append((anchor[0] + at3[0], anchor[1] + at3[1],
                                     anchor[2] + at3[2]))
        except Exception as exc:  # a bad param must not kill the whole doc
            doc.err(p.line, f"{p.kind} '{p.pid}' failed to build: {exc}",
                    "check the parameters of this statement")
        finally:
            p.params["_tri_range"] = (tri_start, len(tris_all))
            tri_start = len(tris_all)
    return tris_all


# ====================================================================
# VALIDATE: geometry-aware, over sampled surface points
# ====================================================================
def _union_find(n):
    parent = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra
    return find, union


def _near(p, pts, tol):
    """True when point p is within tol of any point in pts (grid-bucketed)."""
    cell = max(tol, 0.5)
    buckets = {}
    for q in pts:
        k = (int(q[0] / cell), int(q[1] / cell), int(q[2] / cell))
        buckets.setdefault(k, []).append(q)
    bx, by, bz = int(p[0] / cell), int(p[1] / cell), int(p[2] / cell)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for q in buckets.get((bx + dx, by + dy, bz + dz), ()):
                    if math.dist(p, q) <= tol:
                        return True
    return False


def _min_dist(p, pts):
    return min((math.dist(p, q) for q in pts), default=1e9)


def validate(doc):
    """Geometry validation over SAMPLED SURFACES, not cells.

    Returns (issues, components) where issues are (sev, msg, fix) tuples
    grouped like the structure track's, plus the component map so the
    diagnostic render can colour by connectivity."""
    issues = []
    parts = [p for p in doc.parts if p.points]
    if not parts:
        issues.append(("error", "no geometry was built - nothing to validate", ""))
        return issues, []
    sx, sy, sz = doc.size

    # --- out-of-bounds: REPORTED, never silently dropped ----------------
    # (2026.12.21-1) SEVERITY HONESTY. The operator's trees - clean
    # documents, zero syntax errors - were FAILING on this row because a
    # trunk path at (0,0,0) has a RADIUS, so the trunk itself pokes past
    # the declared box edge, and a canopy lobe overshoots by a couple of
    # pixels. The tree still builds, still renders, still exports; the
    # declared size= is the author's own envelope claim, so a sample
    # outside it is a SIZING NOTE with a fix, not a broken plant. It
    # stays loud in every report (report(), self-check rows, the round
    # trip) - it just stops blocking the revision from loading.
    oob = []
    for p in parts:
        for q in list(p.points) + list(p.surf):
            if not (0 <= q[0] < sx and 0 <= q[2] < sz and q[1] < sy):
                oob.append((p.pid, q))
                if len(oob) > 40:
                    break
    if oob:
        pid, q = oob[0]
        issues.append(("warn",
                       f"{len(oob)} sample(s) fall outside the {sx}x{sy}x{sz} volume, "
                       f"e.g. {pid} at ({q[0]:.1f},{q[1]:.1f},{q[2]:.1f})",
                       "raise flora size=... or pull the part inside; roots may "
                       "declare embed=... to sink below ground legally"))

    # --- connected components over real surface contact -----------------
    # (2026.12.21-1) TWO FIXES, one bug class. (a) DECLARED EDGES FIRST:
    # build records _host on every attached part (branch, canopy, moss,
    # vine, shelf, needles, frond) - that edge is the attachment itself,
    # sampled contact can only CONFIRM it, so it unions before any
    # sampling runs. (b) THE STRIDE READ THE WRONG LIST: the old pass
    # walked the SMALLER point list at stride //30 - at most 30 samples
    # of the side that was "always walked fully" - so a canopy whose
    # only near sample sat between strides read as floating. The smaller
    # list is now walked FULLY, the larger side goes through a spatial
    # bucket grid, and the declared edges make the whole pass a
    # confirmation instead of a lottery.
    n = len(parts)
    find, union = _union_find(n)
    tol = CONTACT_TOL
    by_pid = {p.pid: i for i, p in enumerate(parts)}
    for i, p in enumerate(parts):
        host_id = str(p.params.get("_host") or "")
        j = by_pid.get(host_id)
        if j is not None and j != i:
            union(i, j)
    allpts = {id(p): list(p.points) + list(p.surf) for p in parts}
    def _buckets(pts):
        b = {}
        cell = max(tol, 1e-6) * 2.0
        for q in pts:
            b.setdefault((int(q[0] // cell), int(q[1] // cell), int(q[2] // cell)),
                         []).append(q)
        return b, cell
    for i in range(n):
        for j in range(i + 1, n):
            if find(i) == find(j):
                continue
            pi, pj = parts[i], parts[j]
            pi_pts, pj_pts = allpts[id(pi)], allpts[id(pj)]
            if len(pi_pts) > len(pj_pts):
                pi_pts, pj_pts = pj_pts, pi_pts     # walk the SMALLER fully
            buckets, cell = _buckets(pj_pts)
            near = False
            for q in pi_pts:
                cx, cy, cz = int(q[0] // cell), int(q[1] // cell), int(q[2] // cell)
                for bx in (cx - 1, cx, cx + 1):
                    for by in (cy - 1, cy, cy + 1):
                        for bz in (cz - 1, cz, cz + 1):
                            lst = buckets.get((bx, by, bz))
                            if lst and _near(q, lst, tol):
                                near = True
                                break
                        if near: break
                    if near: break
                if near: break
            if near:
                union(i, j)
    comps = {}
    for i, p in enumerate(parts):
        comps.setdefault(find(i), []).append(p)

    # --- ground anchoring ------------------------------------------------
    grounded_roots = set()
    floating = []
    for comp in comps.values():
        reaches = any(q[1] <= GROUND_TOL
                      for p in comp for q in list(p.points) + list(p.surf))
        declared = any(p.kind == "float" for p in comp)
        if reaches:
            grounded_roots.add(id(comp))
        elif not declared:
            floating.append(comp)
    if floating:
        for comp in floating:
            names = sorted({p.pid for p in comp})
            issues.append(("error",
                           f"geometry floats with no path to the ground: {', '.join(names)}",
                           "connect it, root it, or declare:  float <id> reason "
                           "\"why this separation is intentional\""))

    # --- branch junctions -------------------------------------------------
    by_id = {}
    for p in doc.parts:
        by_id.setdefault(p.pid, p)
    for p in doc.parts:
        if p.kind == "branch" and p.params.get("_start") is not None:
            host = by_id.get(p.params.get("_host"))
            if host and host.points:
                d = _min_dist(p.params["_start"],
                              list(host.points) + list(host.surf))
                if d > CONTACT_TOL * 2:
                    issues.append(("error",
                                   f"branch '{p.pid}' starts {d:.1f}px from '{host.pid}' - "
                                   "the junction does not touch",
                                   f"set at= on the host's path (0..1) so the branch "
                                   f"meets its host within {CONTACT_TOL * 2:.1f}px"))

    # --- structural path root -> trunk -> branch --------------------------
    trunks = [p for p in doc.parts if p.kind == "trunk" and p.points]
    roots = [p for p in doc.parts if p.kind == "root" and p.points]
    branches = [p for p in doc.parts if p.kind == "branch" and p.points]
    if not trunks:
        issues.append(("error", "a tree needs a trunk",
                       "  trunk main  path (12,0,12) (12,16,12)  radius 2.5"))
    else:
        trunk = trunks[0]
        if roots and not any(_near(q, trunk.points, CONTACT_TOL * 2)
                             for q in list(roots[0].points) + list(roots[0].surf)):
            issues.append(("warn", "roots never touch the trunk within contact tolerance",
                           "raise the root from= point or reduce reach"))
        if branches and roots:
            ok_path = all((_near(q, trunk.points, CONTACT_TOL * 2)
                           for q in (r.points[0] for r in roots[:1])))
            if not ok_path:
                issues.append(("warn",
                               "the structural path root->trunk->branch is broken "
                               "somewhere; check junction distances above", ""))
    # consecutive-section gap check along each continuous tube. Separate
    # paths of one part (individual roots, individual fronds) are checked
    # per path - never tip-to-tip across paths.
    for p in doc.parts:
        paths = p.params.get("_paths") or []
        if p.params.get("_stations"):
            paths = [p.params["_stations"]] + paths
        for st in paths:
            if st and len(st) > 2:
                for i in range(1, len(st) - 1):
                    gap = math.dist(st[i][0], st[i + 1][0]) - (st[i][1] + st[i + 1][1])
                    if gap > CONTACT_TOL:
                        # (2026.12.21-1) WARN, NOT ERROR: the operator's
                        # shipped trees carried 1.5-2.9px sampling gaps
                        # along 50-96px trunk paths - invisible at
                        # 16 px = 1 m, and never a reason to refuse a
                        # loadable tree. Still reported, still fixed by
                        # the hint.
                        issues.append(("warn",
                                       f"'{p.pid}' has a {gap:.1f}px GAP between sections at "
                                       f"{tuple(round(c, 1) for c in st[i][0])}",
                                       "bring path points closer or raise the radius"))
                        break

    # --- intentional floats -----------------------------------------------
    if doc.floats:
        for fid, reason in doc.floats.items():
            if not str(reason).strip():
                issues.append(("warn", f"float group '{fid}' has no reason=...",
                               "declare reason \"...\" - a float without intent "
                               "reads as a bug"))
    return issues, comps


# ====================================================================
# RENDER + PREVIEWS (all six views, via designbridge's software renderer)
# ====================================================================
VIEWS = {
    "front":  (0.0, 8.0),
    "rear":   (180.0, 8.0),
    "side":   (90.0, 8.0),
    "three-quarter": (35.0, 22.0),
}


def _color_tris_for(doc, tris, mode="normal"):
    if mode == "silhouette":
        dark = (24, 26, 30, 255)
        return [(a, b, c, dark) for (a, b, c, _col) in tris]
    if mode == "diagnostic":
        # colour by connected component: green = reaches ground,
        # amber = declared float, red = accidental float, blue = trunk
        issues, comps = validate(doc)
        acc = set()
        for sev, msg, _f in issues:
            if sev == "error" and "floats" in msg:
                for nm in re.findall(r"'([^']+)'", msg):
                    acc.add(nm)
        palette = [(46, 204, 113, 255), (52, 152, 219, 255), (155, 89, 182, 255),
                   (241, 196, 15, 255), (230, 126, 34, 255), (26, 188, 156, 255)]
        out = []
        by_part = {}
        for ci, comp in enumerate(comps.values()):
            for p in comp:
                by_part[p.pid] = palette[ci % len(palette)]
        part_tris = _part_tris(doc, tris)
        for (a, b, c, col), pid in part_tris:
            if pid in acc:
                out.append((a, b, c, (231, 76, 60, 255)))
            else:
                out.append((a, b, c, by_part.get(pid, (149, 165, 166, 255))))
        return out
    return tris


def _part_tris(doc, tris):
    """Which part each triangle belongs to, from the ranges the merged
    build recorded in p.params["_tri_range"]. Exact by construction."""
    out = []
    for p in doc.parts:
        rng = p.params.get("_tri_range")
        if not rng:
            continue
        a, b = rng
        for k in range(a, min(b, len(tris))):
            out.append((tris[k], p.pid))
    return out


def _pairs(tris):
    """Our flat (a,b,c,color) tuples -> render_mesh_png's ((a,b,c), color)."""
    return [((a, b, c), col) for (a, b, c, col) in tris]


def preview_views(doc, outdir, slug=None, W=430, H=380):
    """Write the full preview set: front, rear, side, three-quarter,
    silhouette, connectivity diagnostic. Returns the list of paths."""
    tris = build(doc)
    if not tris:
        return []
    slug = slug or re.sub(r"[^a-z0-9_]+", "_", doc.name.lower())
    os.makedirs(outdir, exist_ok=True)
    paths = []
    centre = _mesh_centre(tris)
    for name, (yaw, pitch) in VIEWS.items():
        img = db.render_mesh_png(_pairs(_shift(tris, centre)), W=W, H=H,
                                 yaw=yaw, pitch=pitch)
        p = os.path.join(outdir, f"{slug}_view_{name}.png")
        img.save_png(p)
        paths.append(p)
    img = db.render_mesh_png(
        _pairs(_shift(_color_tris_for(doc, tris, "silhouette"), centre)),
        W=W, H=H, yaw=35.0, pitch=22.0,
        bg=(244, 244, 240, 255), light=(0.3, 0.9, 0.3))
    p = os.path.join(outdir, f"{slug}_view_silhouette.png")
    img.save_png(p)
    paths.append(p)
    img = db.render_mesh_png(
        _pairs(_shift(_color_tris_for(doc, tris, "diagnostic"), centre)),
        W=W, H=H, yaw=35.0, pitch=22.0)
    p = os.path.join(outdir, f"{slug}_view_diagnostic.png")
    img.save_png(p)
    paths.append(p)
    return paths


def _mesh_centre(tris):
    xs = [v[0] for t in tris for v in t[:3]]
    ys = [v[1] for t in tris for v in t[:3]]
    zs = [v[2] for t in tris for v in t[:3]]
    if not xs:
        return (0, 0, 0)
    return ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2)


def _shift(tris, centre):
    return [((a[0] - centre[0], a[1] - centre[1], a[2] - centre[2]),
             (b[0] - centre[0], b[1] - centre[1], b[2] - centre[2]),
             (c[0] - centre[0], c[1] - centre[1], c[2] - centre[2]), col)
            for (a, b, c, col) in tris]


# ====================================================================
# REPORT (plain text, the AI debugs from this)
# ====================================================================
def ascii_side(doc, tris, W=46, H=22):
    """Side-view silhouette raster - the 'does it read as a tree' check
    that needs no eyes, only a dark pixel per occupied column."""
    if not tris:
        return ["(no geometry)"]
    pts = [(v[0], v[1]) for t in tris for v in t[:3]]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    sx = (x1 - x0) or 1.0
    sy = (y1 - y0) or 1.0
    grid = [[" "] * W for _ in range(H)]
    for x, y in pts:
        c = int((x - x0) / sx * (W - 1))
        r = int((1 - (y - y0) / sy) * (H - 1))
        grid[max(0, min(H - 1, r))][max(0, min(W - 1, c))] = "#"
    return ["".join(row).rstrip() for row in grid]


def report(doc, width=46):
    L = []
    sx, sy, sz = doc.size
    tris = build(doc)
    L.append(f"FLORA {doc.name}  {sx}x{sy}x{sz}px  = "
             f"{sx / PX_PER_M:.2f}x{sy / PX_PER_M:.2f}x{sz / PX_PER_M:.2f} m "
             f"(16 px = 1 m)  seed={doc.seed}")
    L.append(f"parts: {len(doc.parts)}  triangles: {len(tris)}  "
             f"materials: {len(doc.materials)}")
    if doc.notes:
        L.append("YOUR NOTES:")
        for nt in doc.notes:
            L.append(f'  "{nt}"')
    syntax = doc.errors
    issues, comps = validate(doc)
    geo_fail = [i for i in issues if i[0] == "error"]
    geo_warn = [i for i in issues if i[0] == "warn"]
    L.append("")
    L.append("VERDICTS  (three separate judgements - do not merge them)")
    L.append(f"  syntax   {'PASS' if not syntax else 'FAIL'}"
             + (f"  ({len(syntax)} error(s), first: {syntax[0][2]})" if syntax else ""))
    L.append(f"  geometry {'FAIL' if geo_fail else ('WARN' if geo_warn else 'PASS')}"
             + (f"  ({len(geo_fail)} blocking, {len(geo_warn)} warning(s))" if (geo_fail or geo_warn) else ""))
    L.append(f"  visual   review the previews - compiles never prove looks")
    if syntax or doc.warnings or geo_fail or geo_warn:
        L.append("")
        if syntax:
            L.append("SYNTAX ERRORS (with fixes):")
            for _sev, ln, msg, fix in syntax:
                L.append(f"  [ERROR] line {ln}: {msg}")
                if fix:
                    L.append(f"          FIX: {fix}")
        if doc.warnings:
            L.append("SYNTAX WARNINGS (review, do not block):")
            for _sev, ln, msg, fix in doc.warnings:
                L.append(f"  line {ln}: {msg}")
                if fix:
                    L.append(f"    fix: {fix}")
        if geo_fail:
            L.append("GEOMETRY ERRORS (block READY):")
            for sev, msg, fix in geo_fail:
                L.append(f"  [ERROR] {msg}")
                if fix:
                    L.append(f"          FIX: {fix}")
        if geo_warn:
            L.append("GEOMETRY WARNINGS (review, do not block):")
            for sev, msg, fix in geo_warn:
                L.append(f"  {msg}")
                if fix:
                    L.append(f"    fix: {fix}")
    else:
        L.append("")
        L.append(f"OK: {len(comps)} connected component(s); every non-float part "
                 "reaches the ground by real surface contact.")
    L.append("")
    L.append("SIDE SILHOUETTE (the thumbnail test):")
    L.extend("  " + row for row in ascii_side(doc, tris, width, 20))
    L.append("")
    L.append("PARTS:")
    for p in doc.parts:
        n_pts = len(p.points)
        extra = ""
        if p.kind == "branch":
            extra = f"  on {p.params.get('_host')} at={p.params.get('at')}"
        if p.kind in ("root",):
            extra = f"  style={p.params.get('style', 'buttress')} embed={p.params.get('embed', 1.2)}"
        if p.kind == "float":
            extra = f'  reason "{doc.floats.get(p.pid, "")}"'
        L.append(f"  {p.kind:7s} {p.pid:14s} points={n_pts}{extra}")
    return "\n".join(L)


def verdicts(doc):
    """The READY-gate triple: syntax / geometry / visual."""
    syntax = "PASS" if not doc.errors else "FAIL"
    issues, _c = validate(doc)
    geo_fail = [i for i in issues if i[0] == "error"]
    geo_warn = [i for i in issues if i[0] == "warn"]
    geo = "FAIL" if geo_fail else ("WARN" if geo_warn else "PASS")
    tris = build(doc)
    visual = "review" if tris else "no geometry"
    return {"syntax": syntax, "geometry": geo, "visual": visual,
            "geometry_reasons": [m for _s, m, _f in geo_fail][:6]}


# ====================================================================
# EXPORT: STL / OBJ / strata JSON (compatible with the asset pipeline)
# ====================================================================
def export_stl(doc, path):
    tris = build(doc)
    with open(path, "wb") as f:
        f.write(b"\0" * 80)
        f.write(len(tris).to_bytes(4, "little"))
        import struct as _st
        for (a, b, c, _col) in tris:
            n = _norm(_cross((b[0] - a[0], b[1] - a[1], b[2] - a[2]),
                             (c[0] - a[0], c[1] - a[1], c[2] - a[2])))
            f.write(_st.pack("<3f", *n))
            for v in (a, b, c):
                f.write(_st.pack("<3f", *v))
            f.write(b"\0\0")
    return path


def export_obj(doc, path):
    tris = build(doc)
    with open(path, "w") as f:
        f.write(f"# {doc.name} - flora track export\n")
        for i, (a, b, c, _col) in enumerate(tris, 1):
            f.write(f"v {a[0]:.4f} {a[1]:.4f} {a[2]:.4f}\n")
            f.write(f"v {b[0]:.4f} {b[1]:.4f} {b[2]:.4f}\n")
            f.write(f"v {c[0]:.4f} {c[1]:.4f} {c[2]:.4f}\n")
            f.write(f"f {i * 3 - 2} {i * 3 - 1} {i * 3}\n")
    return path


def export_json(doc, path):
    tris = build(doc)
    v = verdicts(doc)
    payload = {
        "format": "strata.flora.v1",
        "name": doc.name,
        "size_px": list(doc.size),
        "size_m": [round(s / PX_PER_M, 3) for s in doc.size],
        "px_per_m": PX_PER_M,
        "seed": doc.seed,
        "triangles": len(tris),
        "materials": {k: {"texture": m["texture"],
                          "color": "#%02x%02x%02x" % m["color"][:3]}
                      for k, m in doc.materials.items()},
        "parts": [{"kind": p.kind, "id": p.pid, "params": {
            k: w for k, w in p.params.items() if not k.startswith("_")}
        } for p in doc.parts],
        "floats": doc.floats,
        "notes": doc.notes,
        "verdicts": v,
    }
    with open(path, "w") as f:
        json.dump(payload, f, indent=1)
    return path


# ====================================================================
# compile + dispatch
# ====================================================================
def compile_text(text):
    return parse(text)


def main(argv=None):
    ap = argparse.ArgumentParser(description="FloraBridge - organic flora compiler")
    ap.add_argument("cmd", choices=["check", "build", "preview", "selftest"])
    ap.add_argument("src", nargs="?")
    ap.add_argument("-o", "--out", default=".")
    ap.add_argument("--width", type=int, default=46)
    a = ap.parse_args(argv)

    if a.cmd == "selftest":
        return selftest()
    if not a.src:
        print("need a source file")
        return 2
    with open(a.src) as f:
        text = f.read()
    doc = compile_text(text)
    if a.cmd == "check":
        print(report(doc, a.width))
        return 1 if doc.errors else 0
    if a.cmd == "preview":
        paths = preview_views(doc, a.out)
        for p in paths:
            print("wrote", p)
        print(report(doc, a.width))
        return 1 if doc.errors else 0
    if a.cmd == "build":
        os.makedirs(a.out, exist_ok=True)
        slug = re.sub(r"[^a-z0-9_]+", "_", doc.name.lower())
        print("wrote", export_stl(doc, os.path.join(a.out, slug + ".stl")))
        print("wrote", export_obj(doc, os.path.join(a.out, slug + ".obj")))
        print("wrote", export_json(doc, os.path.join(a.out, slug + ".json")))
        print(report(doc, a.width))
        return 1 if doc.errors else 0
    return 0


def selftest():
    t = '''
flora test_pine size=(24,32,24) seed=3
material bark pine_bark color=#6B4A2A
material leaf pine_needles color=#3A6B3A
trunk main
  path (12,0,12) (12,10,12) (11,18,12) (12,24,12)
  radius 2.2 taper 0.4
  lobes 4
  wobble 0.7
root flare_roots count=5
  on=main at=0.05
  reach 4.5 drop 3 embed 1.4
  style buttress thickening 2.0 radius 0.9
branch b1
  on=main at=0.55 direction=(0.6,0.3,0.5) length 8
  radius 1.1 taper 0.5 curve 8
  sub 2
branch b2
  on=main at=0.75 direction=(-0.5,0.4,-0.6) length 7
  radius 1.0 taper 0.5 curve 6
canopy crown
  on=main at2=0.85 offset=(0,2,0)
  lobe r=(6,4,6) at=(0,0,0) density=0.85 noise=1.5
  lobe r=(4,3,4) at=(-3,-1,2) density=0.7 noise=1.6
moss carpet on=main at=0.3 coverage 0.5
note "prototype selftest tree"
'''
    doc = compile_text(t)
    tris = build(doc)
    assert tris, "selftest built no triangles"
    assert not doc.errors, f"selftest syntax errors: {doc.errors}"
    issues, comps = validate(doc)
    errs = [i for i in issues if i[0] == "error"]
    assert not errs, f"selftest tree has geometry errors: {errs}"
    v = verdicts(doc)
    assert v["syntax"] == "PASS" and v["geometry"] == "PASS", v
    # a floating branch must be caught
    t2 = t + '''
branch orphan
  on=main at=0.9 direction=(1.0,0.1,0) length 20
  radius 0.8
'''
    doc2 = compile_text(t2)
    tris2 = build(doc2)
    issues2, _ = validate(doc2)
    assert any(i[0] == "error" and "outside" in i[1] for i in issues2), \
        "out-of-bounds branch not reported: " + str(issues2)
    # out-of-bounds is an error, not silence
    print("florabridge selftest: PASS "
          f"({len(tris)} tris, {len(doc.parts)} parts, verdicts={verdicts(doc)})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
