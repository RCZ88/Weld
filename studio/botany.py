"""studio/botany.py - the botanical structure authoring mode (2026.12.6-6).

The operator round's P1, largest geometry win: a HIGH-LEVEL species profile
in, a CONNECTED-BY-CONSTRUCTION structure document out.

Why this exists
---------------
Trees were being authored as raw cell fills, and every round rediscovered
the same truth the mangrove audit found: grid adjacency is not contact.
A column never touches a horizontal neighbour at all (its side faces are
inset), a girder only touches vertically, slab on slab leaves a half-cell
gap - so hand-written trees came back as nineteen floating components.

The generator only uses VERIFIED contacts (measured against
structurebridge.cells_touch before this file was written):

  cube    -> cube     : touches above AND beside (full faces)
  cube    -> slab_half: slab above a cube touches (slab bottom is full)
  cube    -> plate_quarter: same - the bottom face is a full square
  anything above a slab_half / plate_quarter : NEVER touches

So: every root, trunk, branch and hanging-foliage path is a chain of CUBES
placed one axis-step at a time (6-connected by construction), and
slab_half / plate_quarter appear ONLY as the top shell of a canopy cluster,
where nothing ever needs to stand on them.

The spec
--------
    species <name> variant=S|M|L|XL seed=<n>
    palette  <alias> <texture> color=#RRGGBB [light=0..15]
    trunk    height= base= top= lean=(dx,dz) flare=<0..1>
    roots    count=<n> style=stilt|buttress|flare spread=<cells> depth=<cells>
    branches whorls=<n> levels=<n> length=<cells> taper=<0..1> lift=<0..1>
    canopy   clusters=<n> radius=<cells> droop=<cells> density=<0..1>
    environment current=(dx,dz) strength=<0..1> water_depth=<cells>
              substrate=rock|mud|sand light=0..15
    ground_extend=<n>

The tree family generator compiles one profile into the S/M/L/XL set with
NON-LINEAR morphology: XL grows more roots, +1 branch level and a second
canopy layer - never "M x 2".
"""

from __future__ import annotations

import re

VARIANTS = ("S", "M", "L", "XL")

# Non-linear morphology per variant. The spec's own numbers are the M
# baseline; each variant transforms them by these rules. Multipliers that
# stay 1.0 are deliberate: XL is not a scaled M.
VARIANT_RULES = {
    "S":  {"height": 0.45, "spread": 0.55, "branch_len": 0.55,
           "roots": 2, "whorls": 1, "levels": 1, "clusters": 3,
           "canopy_r": 0.6, "shell_layers": 1, "droop": 0.5},
    "M":  {"height": 1.0, "spread": 1.0, "branch_len": 1.0,
           "roots": 3, "whorls": 2, "levels": 1, "clusters": 5,
           "canopy_r": 1.0, "shell_layers": 2, "droop": 1.0},
    "L":  {"height": 1.45, "spread": 1.25, "branch_len": 1.25,
           "roots": 4, "whorls": 3, "levels": 2, "clusters": 6,
           "canopy_r": 1.25, "shell_layers": 2, "droop": 1.25},
    "XL": {"height": 1.9, "spread": 1.5, "branch_len": 1.4,
           "roots": 6, "whorls": 3, "levels": 2, "clusters": 8,
           "canopy_r": 1.5, "shell_layers": 3, "droop": 1.5},
}

SUBSTRATE_ROOT_STYLE = {"rock": "buttress", "mud": "stilt", "sand": "flare"}

DEFAULT_PALETTE = [
    ("bark", "abyssal_chitin", "#2B383E", 0),
    ("bark_dark", "coolant_pipe", "#182026", 0),
    ("leaf_a", "abyssal_kelp", "#1CE8FF", 6),
    ("leaf_b", "abyssal_kelp", "#1ED4B8", 6),
]


class SpecError(ValueError):
    """A spec the generator refuses to guess about."""


def _num(v, default=None, lo=None, hi=None):
    try:
        n = float(v)
    except (TypeError, ValueError):
        if default is None:
            raise SpecError(f"'{v}' is not a number")
        n = float(default)
    if lo is not None:
        n = max(lo, n)
    if hi is not None:
        n = min(hi, n)
    return n


def _pair(v, default=(0, 0)):
    m = re.match(r"^\(?\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)?$", str(v or ""))
    if not m:
        return default
    return (float(m.group(1)), float(m.group(2)))


def parse_spec(text: str) -> dict:
    """The botanical spec, as a plain dict. Strict where guessing would
    silently produce a different tree than the one asked for."""
    spec = {
        "name": "tree", "variant": "M", "seed": 1,
        "palette": [], "trunk": {}, "roots": {}, "branches": {},
        "canopy": {}, "environment": {}, "ground_extend": 0,
    }
    for ln, raw in enumerate((text or "").splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        m = re.match(r"^(\w+)\s*(.*)$", line)
        if not m:
            raise SpecError(f"line {ln}: cannot read '{line[:60]}'")
        head, rest = m.group(1).lower(), m.group(2).strip()
        kw = {}
        words = []
        for tok in re.finditer(r"([A-Za-z_][\w]*)\s*=\s*(\"[^\"]*\"|\S+)|(\S+)", rest):
            if tok.group(1):
                kw[tok.group(1).lower()] = tok.group(2).strip('"')
            elif tok.group(3):
                words.append(tok.group(3))
        if head == "species":
            if words:
                spec["name"] = words[0].strip("\"'")
            v = (kw.get("variant") or "M").upper()
            if v not in VARIANTS:
                raise SpecError(f"line {ln}: variant={v} is not one of S/M/L/XL")
            spec["variant"] = v
            spec["seed"] = int(_num(kw.get("seed", 1), 1, 0, 10 ** 9))
        elif head == "palette":
            if len(words) < 1:
                raise SpecError(f"line {ln}: palette needs an alias")
            alias = words[0]
            texture = words[1] if len(words) > 1 else ""
            color = kw.get("color", "#9AA0A8")
            light = int(_num(kw.get("light", 0), 0, 0, 15))
            spec["palette"].append((alias, texture, color, light))
        elif head == "trunk":
            spec["trunk"] = kw
        elif head == "roots":
            spec["roots"] = kw
        elif head == "branches":
            spec["branches"] = kw
        elif head == "canopy":
            spec["canopy"] = kw
        elif head == "environment":
            spec["environment"] = kw
        elif head == "ground_extend":
            # The value may arrive as `ground_extend=3` (rest is "=3") or
            # `ground_extend 3` (rest is "3"); accept both spellings.
            val = rest.lstrip("=").strip() or kw.get("value") or 0
            spec["ground_extend"] = int(_num(val, 0, 0, 8))
        else:
            raise SpecError(f"line {ln}: unknown statement '{head}'")
    return spec


def _rng(seed):
    """Deterministic LCG - the same spec always grows the same tree."""
    state = (int(seed) * 2654435761 + 1) & 0xFFFFFFFF

    def nxt():
        nonlocal state
        state = (state * 1103515245 + 12345) & 0x7FFFFFFF
        return state / 0x7FFFFFFF
    return nxt


class _Tree:
    """The generated geometry. `cells` maps (x,y,z) -> (form, mat alias);
    every cell is placed 6-adjacent to an existing one, so the structure
    compiler's topology validator passes by construction."""

    def __init__(self, spec, variant):
        self.spec = spec
        self.variant = variant
        self.rng = _rng(spec["seed"] * 7919 + VARIANTS.index(variant) * 104729)
        rule = VARIANT_RULES[variant]

        t = spec["trunk"]
        self.trunk_h = max(3, int(round(_num(t.get("height", 8), 8, 3, 60) * rule["height"])))
        self.base_r = max(0, _num(t.get("base", 1.0), 1.0, 0, 3))
        self.top_r = max(0, _num(t.get("top", 0.4), 0.4, 0, 3) * (1 if variant in ("M", "S") else 1.3))
        self.lean = _pair(t.get("lean"), (0, 0))

        r = spec["roots"]
        env = spec["environment"]
        # Environment picks the root style when the profile does not.
        default_style = SUBSTRATE_ROOT_STYLE.get(
            (env.get("substrate") or "").lower(), "stilt")
        self.root_style = (r.get("style") or default_style).lower()
        if self.root_style not in ("stilt", "buttress", "flare"):
            raise SpecError(f"roots style={self.root_style} is not stilt/buttress/flare")
        self.root_n = int(_num(r.get("count", rule["roots"]), rule["roots"], 1, 8))
        self.spread = max(1, int(round(_num(r.get("spread", 3), 3, 1, 8) * rule["spread"])))
        self.water_depth = int(_num(env.get("water_depth", 0), 0, 0, 4))
        self.stilt_h = max(1, self.water_depth + 1) if self.root_style == "stilt" else 1

        b = spec["branches"]
        self.whorls = int(_num(b.get("whorls", rule["whorls"]), rule["whorls"], 1, 4))
        self.levels = int(_num(b.get("levels", rule["levels"]), rule["levels"], 1, 3))
        self.branch_len = max(1, int(round(_num(b.get("length", 3), 3, 1, 7) * rule["branch_len"])))
        self.taper = _num(b.get("taper", 0.5), 0.5, 0, 1)
        self.lift = _num(b.get("lift", 0.35), 0.35, 0, 1)

        c = spec["canopy"]
        self.clusters = int(_num(c.get("clusters", rule["clusters"]), rule["clusters"], 1, 10))
        self.canopy_r = max(1, int(round(_num(c.get("radius", 2), 2, 1, 5) * rule["canopy_r"])))
        self.droop = max(0, int(round(_num(c.get("droop", 1), 1, 0, 3) * rule["droop"])))
        self.density = _num(c.get("density", 0.6), 0.6, 0.2, 1.0)
        self.shell_layers = rule["shell_layers"]

        self.current = _pair(env.get("current"), (0, 0))
        cur_mag = (self.current[0] ** 2 + self.current[1] ** 2) ** 0.5 or 1.0
        self.current_dir = (self.current[0] / cur_mag, self.current[1] / cur_mag)
        self.current_strength = _num(env.get("strength", 0), 0, 0, 1)
        self.light = int(_num(env.get("light", 0), 0, 0, 15))

        # The volume, generous on purpose: an out-of-bounds cell is a hard
        # compile error, and a generated tree must never produce one.
        self.reach = self.spread + int(self.canopy_r * 2) + self.branch_len + 2
        self.sx = self.sz = max(7, self.reach * 2 + 3)
        self.trunk_x = self.sx // 2
        self.trunk_z = self.sz // 2
        self.sy = self.trunk_h + self.stilt_h + self.canopy_r * 2 + self.droop + 4

        self.cells = {}       # (x,y,z) -> (form, mat)
        self.parts = {}       # (x,y,z) -> part label (for the comments)

    # -- placement ------------------------------------------------------
    def put(self, x, y, z, form="cube", mat="bark", part=""):
        x, y, z = int(x), int(y), int(z)
        if not (0 <= x < self.sx and 0 <= y < self.sy and 0 <= z < self.sz):
            return False
        if (x, y, z) not in self.cells:
            self.cells[(x, y, z)] = (form, mat)
            if part:
                self.parts[(x, y, z)] = part
        return True

    def put_struct(self, x, y, z, mat="bark", part=""):
        """A LOAD-BEARING cell. Cubes are the only form that carries weight
        in every direction (a slab's top face is empty), so when a structural
        cell lands on a decorative shell the shell yields: the cube wins.
        An existing cube is kept as-is - the path runs through it."""
        x, y, z = int(x), int(y), int(z)
        if not (0 <= x < self.sx and 0 <= y < self.sy and 0 <= z < self.sz):
            return False
        cur = self.cells.get((x, y, z))
        if cur is None:
            self.cells[(x, y, z)] = ("cube", mat)
            if part:
                self.parts[(x, y, z)] = part
        elif cur[0] != "cube":
            self.cells[(x, y, z)] = ("cube", mat)
            if part:
                self.parts[(x, y, z)] = part
        return True

    def chain(self, path, mat, part):
        """Place a load-bearing path; each step is 6-adjacent to the
        previous. The generator builds paths axis-step by axis-step, and
        structural cells replace shells in the way, so this never silently
        breaks connectivity. Stops only at the volume's edge."""
        for (x, y, z) in path:
            if not self.put_struct(x, y, z, mat, part):
                return

    @staticmethod
    def _axis_path(a, b):
        """A 6-connected path between two cells, moving ONE axis per step -
        a diagonal step would be two moves in one and break adjacency."""
        x, y, z = a
        tx, ty, tz = b
        out = []
        # Interleave the axes so the path reads as a diagonal rather than
        # an L, while every step stays a single-axis move.
        while (x, y, z) != (tx, ty, tz):
            moved = False
            for axis, (cur, tgt) in enumerate(((y, ty), (x, tx), (z, tz))):
                if cur != tgt:
                    if axis == 0:
                        y += 1 if ty > y else -1
                    elif axis == 1:
                        x += 1 if tx > x else -1
                    else:
                        z += 1 if tz > z else -1
                    out.append((x, y, z))
                    moved = True
                    break
            if not moved:
                break
        return out

    # -- the tree's organs ----------------------------------------------
    def grow_roots(self):
        """Every root is a 6-connected cube walk from the root collar -
        the cell at (trunk_x, 0, trunk_z) - to its own anchor, so the
        whole root system is grounded through the trunk."""
        import math
        mat = "bark_dark"
        cx, cz = self.trunk_x, self.trunk_z
        top_y = self.stilt_h            # where the trunk proper begins
        # THE ROOT COLLAR: the one ground cell every style shares.
        self.put_struct(cx, 0, cz, mat, "root collar")

        def ring(i, n):
            return 2 * math.pi * i / max(1, n)

        if self.root_style == "stilt":
            for i in range(self.root_n):
                ang = ring(i, self.root_n) + 0.35
                # Current-dragged root angle: upstream roots grip shorter.
                drag = self.current_strength * 0.6
                ang += drag * (1 if i % 2 else -0.5)
                rx = cx + int(round(self.spread * math.cos(ang)))
                rz = cz + int(round(self.spread * math.sin(ang)))
                rx = max(1, min(self.sx - 2, rx))
                rz = max(1, min(self.sz - 2, rz))
                # The anchor: a 2-cell footing ON the ground.
                self.chain([(rx, 0, rz), (rx, 1, rz)], mat, f"stilt root {i + 1} anchor")
                # Rise to the trunk base, one axis at a time.
                path = self._axis_path((rx, 1, rz), (cx, top_y, cz))
                self.chain(path, mat, f"stilt root {i + 1}")
        elif self.root_style == "buttress":
            for i in range(self.root_n):
                ang = ring(i, self.root_n)
                tx = cx + int(round(self.spread * math.cos(ang)))
                tz = cz + int(round(self.spread * math.sin(ang)))
                tx = max(1, min(self.sx - 2, tx))
                tz = max(1, min(self.sz - 2, tz))
                # A ground walk from the collar out to the tip, then a
                # second storey back toward the trunk for the wide base.
                path = self._axis_path((cx, 0, cz), (tx, 0, tz))
                self.chain(path, mat, f"buttress root {i + 1}")
                for (x, y, z) in path[:max(1, len(path) // 2)]:
                    self.put_struct(x, 1, z, mat, f"buttress root {i + 1}")
        else:  # flare
            for i in range(self.root_n):
                ang = ring(i, self.root_n) + 0.4
                tx = cx + int(round(max(1, self.spread // 2 + 1) * math.cos(ang)))
                tz = cz + int(round(max(1, self.spread // 2 + 1) * math.sin(ang)))
                tx = max(1, min(self.sx - 2, tx))
                tz = max(1, min(self.sz - 2, tz))
                self.chain(self._axis_path((cx, 0, cz), (tx, 0, tz)),
                           mat, f"flare root {i + 1}")
        # (2026.12.15-1) ANCHOR ROOTS - reaction growth, the physics-era
        # addition. The physics layer proved that a leaning trunk or a
        # current-loaded canopy tips a small root plate: real trees grow
        # anchor roots on the lean side and downstream. One anchor chain
        # per direction, reach scaled by how hard the tree is pushed -
        # each is a 6-connected cube walk to a 2-cell footing, so the
        # topology contract (connected by construction) still holds.
        anchors = []
        lx, lz = self.lean
        lm = (lx * lx + lz * lz) ** 0.5
        if lm >= 0.75:
            reach = max(2, int(round(self.spread + lm * 2)))
            ax = max(1, min(self.sx - 2, cx + int(round(lx / lm * reach))))
            az = max(1, min(self.sz - 2, cz + int(round(lz / lm * reach))))
            anchors.append((ax, az, "lean anchor"))
        if self.current_strength > 0:
            reach = max(2, int(round(self.spread + self.current_strength * 3)))
            ax = max(1, min(self.sx - 2,
                            cx + int(round(self.current_dir[0] * reach))))
            az = max(1, min(self.sz - 2,
                            cz + int(round(self.current_dir[1] * reach))))
            anchors.append((ax, az, "current anchor"))
        for ax, az, label in anchors:
            if (ax, az) == (cx, cz):
                continue
            self.chain([(ax, 0, az), (ax, 1, az)], mat, f"{label} footing")
            self.chain(self._axis_path((ax, 1, az), (cx, top_y, cz)),
                       mat, label)

    def grow_trunk(self):
        """The trunk as a WALKED STAIRCASE: up one level, then the
        horizontal lean steps at that level, one axis at a time. A leaned
        trunk that moved its whole section per level stepped diagonally -
        two axes in one move - and split itself into floating pieces."""
        cx, cz = self.trunk_x, self.trunk_z
        y0 = self.stilt_h
        x, z = cx, cz
        for y in range(y0, y0 + self.trunk_h):
            frac = (y - y0) / max(1, self.trunk_h - 1)
            r = self.base_r + (self.top_r - self.base_r) * frac
            tx = cx + int(round(self.lean[0] * frac * 2))
            tz = cz + int(round(self.lean[1] * frac * 2))
            if y > y0:
                # Up first (the cell above the previous level's last cell),
                # then the lean walk at this height - every step one axis.
                self.put_struct(x, y, z, "bark", "trunk")
                while (x, z) != (tx, tz):
                    if x != tx:
                        x += 1 if tx > x else -1
                    else:
                        z += 1 if tz > z else -1
                    self.put_struct(x, y, z, "bark", "trunk")
            else:
                x, z = tx, tz
                self.put_struct(x, y, z, "bark", "trunk")
            # A thick section fills 2x2 at the current end; thin is 1x1.
            if r >= 1.5:
                for dx in (0, 1):
                    for dz in (0, 1):
                        self.put_struct(x + dx, y, z + dz, "bark", "trunk")
        # Root flare: widen the foot when asked.
        flare = _num(self.spec["trunk"].get("flare"), 0.4, 0, 1)
        if flare > 0.3:
            for dx in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    if dx or dz:
                        self.put_struct(cx + dx, y0, cz + dz, "bark_dark", "root flare")
        return y0 + self.trunk_h - 1        # the trunk's top y

    def _branch_dir(self, i, whorl):
        """Radial direction, bent by the current: downstream branches reach
        further, upstream ones stub shorter (growth deformation, applied
        once - never runtime animation)."""
        ang = 2 * 3.14159265 * (i + whorl * 0.5) / max(1, self.root_n)
        dx = __import__('math').cos(ang)
        dz = __import__('math').sin(ang)
        dx += self.current_dir[0] * self.current_strength * 1.6
        dz += self.current_dir[1] * self.current_strength * 1.6
        mag = (dx * dx + dz * dz) ** 0.5 or 1.0
        return dx / mag, dz / mag

    def grow_branches(self, top_y):
        """Returns the branch tips, each (x, y, z): canopy cluster anchors."""
        tips = []
        cx, cz = self.trunk_x, self.trunk_z
        y0 = self.stilt_h
        usable = max(2, top_y - y0 - 1)
        for w in range(self.whorls):
            wy = y0 + int(usable * (0.55 + 0.4 * w / max(1, self.whorls - 1 or 1)))
            # Branches start ON the trunk as it actually stands at wy,
            # lean included - the centre line would leave them floating.
            cx, cz = self._trunk_at(wy)
            for i in range(max(2, self.root_n)):
                dxn, dzn = self._branch_dir(i, w)
                # taper shortens the upper whorls.
                taper_k = (1.0 - self.taper * 0.5 * w / max(1, self.whorls - 1 or 1))
                length = max(1, int(round(self.branch_len * taper_k)))
                # One axis-step at a time, rising by lift along the way.
                x, y, z = cx, wy, cz
                steps_up = int(round(length * self.lift))
                for s in range(1, length + 1):
                    if x != cx + int(round(dxn * s)) and self.rng() < 0.75:
                        x += 1 if dxn > 0 else -1
                    elif z != cz + int(round(dzn * s)) and self.rng() < 0.75:
                        z += 1 if dzn > 0 else -1
                    elif steps_up and s % max(1, length // max(1, steps_up) or 1) == 0:
                        y += 1
                    else:
                        x += 1 if dxn > 0 else -1
                    self.put_struct(x, y, z, "bark", f"branch w{w + 1}b{i + 1}")
                # A second level forks upward-outward from the mid-point.
                if self.levels >= 2 and length >= 3:
                    fx, fy, fz = x, y, z
                    fdx, fdz = dxn * 0.7 - dzn * 0.5, dzn * 0.7 + dxn * 0.5
                    for s in range(1, max(2, length // 2) + 1):
                        if s % 2:
                            fx += 1 if fdx > 0 else -1
                        elif s % 3 == 0:
                            fy += 1
                        else:
                            fz += 1 if fdz > 0 else -1
                        self.put(fx, fy, fz, "cube", "bark", f"branch w{w + 1}b{i + 1} fork")
                    tips.append((fx, fy, fz))
                tips.append((x, y, z))
        return tips

    def _trunk_at(self, y):
        """The trunk's actual (x, z) at height y, lean included - branches
        must start ON the trunk, not on the un-leaned centre line."""
        y0 = self.stilt_h
        frac = max(0.0, min(1.0, (y - y0) / max(1, self.trunk_h - 1)))
        return (self.trunk_x + int(round(self.lean[0] * frac * 2)),
                self.trunk_z + int(round(self.lean[1] * frac * 2)))

    def grow_canopy(self, tips, top_y):
        """Distinct hanging foliage masses - the audit's complaint was a
        canopy that read as flat platforms. Each cluster is its own shell:
        a slab_half layer, then plate_quarter layers above (never below:
        nothing may stand on a slab), and a cube LEADER from the branch
        tip to the cluster heart, because a shell floating canopy_r cells
        above its tip is exactly the floating component the topology
        validator names."""
        if not tips:
            tips = [(self._trunk_at(top_y)[0], top_y, self._trunk_at(top_y)[1])]
        n = max(1, min(self.clusters, len(tips) * 2))
        mat_a, mat_b = "leaf_a", "leaf_b"
        for ci in range(n):
            tip = tips[int(ci * len(tips) / max(1, n))]
            mat = mat_a if ci % 2 == 0 else mat_b
            # The current drags every cluster downstream.
            drag = self.current_strength * self.canopy_r * 0.8
            cx = int(round(tip[0] + self.current_dir[0] * drag))
            cz = int(round(tip[2] + self.current_dir[1] * drag))
            cy = min(self.sy - 2, tip[1] + self.canopy_r)
            # THE LEADER: one 6-connected cube chain from the tip to the
            # heart (one axis per step, so contact never breaks).
            self.chain(self._axis_path((tip[0], tip[1], tip[2]), (cx, cy, cz)),
                       "bark", f"canopy {ci + 1} leader")
            self.put_struct(cx, cy, cz, "bark", f"canopy {ci + 1} heart")
            r = max(1, self.canopy_r - (1 if ci % 3 == 2 else 0))
            # THE CROWN STACK - measured contact, not hope: a slab's top
            # face is EMPTY, so nothing above a slab ever touches it. Every
            # shell layer therefore carries a CUBE at its centre, and the
            # layer above sits on that cube: heart cube -> slab shell ->
            # crown cube -> plate shell -> crown cube -> plate shell.
            layers = self.shell_layers if self.density > 0.45 else 1
            for L in range(layers):
                rr = max(1, r - L)
                yy = cy + 1 + L
                shell_mat = mat if L == 0 else (mat_b if (L + ci) % 2 else mat)
                form = "slab_half" if L == 0 else "plate_quarter"
                # The crown cube FIRST: put() never overwrites, so a shell
                # cell placed first would silently swallow the crown - the
                # exact bug that left the plate layer floating. The crown is
                # the only cell of this layer that carries weight upward.
                if L + 1 < layers:
                    self.put_struct(cx, yy, cz, "bark", f"canopy {ci + 1} crown")
                for dx in range(-rr, rr + 1):
                    for dz in range(-rr, rr + 1):
                        if dx * dx + dz * dz <= rr * rr + 1:
                            self.put(cx + dx, yy, cz + dz, form, shell_mat,
                                     f"canopy {ci + 1}")
            # Droop: hanging foliage growing DOWN from the heart - cube
            # chains only (a hanging slab column under a slab would float:
            # slab PY is empty, nothing above a slab ever touches it).
            if self.droop:
                for d in range(1, self.droop + 1):
                    if not self.put_struct(cx, cy - d, cz, mat, f"canopy {ci + 1} droop"):
                        break
                    if d < self.droop and self.rng() < 0.5:
                        self.put_struct(cx + (1 if self.rng() < 0.5 else -1), cy - d, cz,
                                        mat, f"canopy {ci + 1} droop")

    def worst_load(self):
        """The heaviest mass any cell must carry (everything above it in
        its column), measured with the same constants harden() uses - so
        the emitted document can DECLARE a wood strength its own structure
        actually needs, instead of hoping the texture's default is enough."""
        cols = {}
        for (x, y, z) in self.cells:
            cols.setdefault((x, z), []).append(y)
        worst = 0.0
        for (x, z), ys in cols.items():
            load = 0.0
            for y in sorted(ys, reverse=True):
                form, mat = self.cells[(x, y, z)]
                vol = self._FORM_VOL.get(form, 1.0)
                dens = (self._BARK_DENSITY if mat in ("bark", "bark_dark")
                        else self._LEAF_DENSITY)
                worst = max(worst, load)
                load += vol * dens
        return worst

    def grow(self):
        self.grow_roots()
        top_y = self.grow_trunk()
        tips = self.grow_branches(top_y)
        self.grow_canopy(tips, top_y)
        # (2026.12.15-1) REACTION WOOD - the physics layer proved a real
        # flaw: a cluster's bark leader can land directly above another
        # cluster's hanging kelp droop, and the kelp crushes. Trees grow
        # wood where the load flows; the generator now does the same.
        self.harden()
        return self

    # -- reaction wood (2026.12.15-1) ---------------------------------
    # Mass constants mirror structurebridge's physics tables at default
    # densities (chitin bark 1.2, kelp foliage 0.12, form volume
    # fractions from the FORMS table). Botany works at alias level, so
    # the numbers are inlined here, not imported - the physics check
    # remains the authority and will still catch any drift.
    _FORM_VOL = {"cube": 1.0, "slab_half": 0.5, "plate_quarter": 0.25,
                 "column": 0.56, "girder": 0.14}
    _BARK_DENSITY = 1.2
    _LEAF_DENSITY = 0.12
    _LEAF_STRENGTH = 0.5     # foliage holds its own kind, never structure

    def harden(self):
        """Where the load through a column exceeds what a soft foliage
        cell can carry, the tree grows bark through it. Runs after
        growth and converges in a couple of passes - bark is denser than
        leaf, so one conversion can push the cell below over the line
        too. Without this, a canopy leader landing on another cluster's
        droop crushes it (the physics report says so, by design)."""
        for _ in range(4):
            changed = False
            cols = {}
            for (x, y, z) in self.cells:
                cols.setdefault((x, z), []).append(y)
            for (x, z), ys in cols.items():
                load = 0.0
                for y in sorted(ys, reverse=True):
                    form, mat = self.cells[(x, y, z)]
                    vol = self._FORM_VOL.get(form, 1.0)
                    if mat in ("bark", "bark_dark"):
                        load += vol * self._BARK_DENSITY
                        continue
                    if load > self._LEAF_STRENGTH:
                        self.cells[(x, y, z)] = (form, "bark")
                        self.parts[(x, y, z)] = "reaction wood"
                        changed = True
                        load += vol * self._BARK_DENSITY
                    else:
                        load += vol * self._LEAF_DENSITY
            if not changed:
                break


def _emit_fills(cells, parts, sx, sy, sz):
    """Cells -> compact structure statements. Vertical cube runs become
    fills; slab/plate shells become per-y fills; leftovers become places."""
    stmts = []
    used = set()
    # 1. Vertical runs of cubes sharing (x, z): fill (x,y0,z) (x,y1,z).
    bycol = {}
    for (x, y, z), (form, mat) in cells.items():
        if form == "cube":
            bycol.setdefault((x, z, mat), []).append(y)
    for (x, z, mat), ys in sorted(bycol.items()):
        ys = sorted(set(ys))
        run = [ys[0]]
        for i in range(1, len(ys) + 1):
            if i < len(ys) and ys[i] == run[-1] + 1:
                run.append(ys[i])
                continue
            if len(run) >= 2:
                a, b = run[0], run[-1]
                stmts.append((min(run and [x, a, z] or [x, a, z]),
                              f"fill ({x},{a},{z}) ({x},{b},{z}) material={mat} form=cube"))
                for y in run:
                    used.add((x, y, z))
            run = [ys[i]] if i < len(ys) else []
    # 2. Per-y slab/plate rectangles: greedy row merge (runs along x).
    shel = {}
    for k, (form, mat) in cells.items():
        if form != "cube":
            shel.setdefault((k[1], form, mat), []).append(k)
    for (y, form, mat), pts in sorted(shel.items()):
        pts = sorted(p for p in pts if p not in used)
        while pts:
            x, _, z = pts[0]
            # grow along x at fixed z
            endx = x
            while (endx + 1, y, z) in pts:
                endx += 1
            # then grow the rectangle along z
            endz = z
            row = [xx for xx in range(x, endx + 1)]
            while all((xx, y, endz + 1) in pts for xx in row):
                endz += 1
            for xx in row:
                for zz in range(z, endz + 1):
                    used.add((xx, y, zz))
                    pts.remove((xx, y, zz))
            stmts.append((z,
                          f"fill ({x},{y},{z}) ({endx},{y},{endz}) material={mat} form={form}"))
    # 3. Everything else: place, in a stable order.
    for (x, y, z) in sorted(k for k in cells if k not in used):
        form, mat = cells[(x, y, z)]
        stmts.append((y * 10000 + x * 100 + z,
                      f"place ({x},{y},{z}) form={form} material={mat}"))
    return [s for _, s in sorted(stmts, key=lambda t: t[0])]


def generate(spec_text: str, variant: str | None = None) -> dict:
    """One species profile -> one structure document (connected by
    construction). Returns the doc plus the measured facts."""
    spec = parse_spec(spec_text)
    variant = (variant or spec.get("variant") or "M").upper()
    if variant not in VARIANTS:
        raise SpecError(f"variant={variant} is not one of S/M/L/XL")
    tree = _Tree(spec, variant).grow()

    # Palette: the species' own, or the default abyssal set.
    if not spec["palette"]:
        pals = DEFAULT_PALETTE
    else:
        pals = spec["palette"]
        have = {p[0] for p in pals}
        for dflt in DEFAULT_PALETTE:
            if dflt[0] not in have:
                pals = list(pals) + [dflt]
    light = spec.get("environment", {}).get("light")
    name = f"{spec['name']}_{variant.lower()}"
    env = spec.get("environment", {})
    # (2026.12.15-1) THE PHYSICS CONTRACT RIDES THE HEADER: waterline
    # (from the environment's water depth) and the prevailing current
    # are now real, parsed fields, so the generated tree is analysed
    # for buoyancy and drag like any hand-authored structure.
    header_bits = [f"ground_extend={spec.get('ground_extend', 0)}"]
    if env.get("water_depth"):
        try:
            header_bits.append(f"waterline={int(float(env['water_depth']))}")
        except (TypeError, ValueError):
            pass
    if env.get("current"):
        header_bits.append(f"current={env['current']}"
                           f" strength={env.get('strength', '0.5')}")
    # (2026.12.15-1) DECLARED STRENGTH: the wood declares itself strong
    # enough for what it carries (abyssal chitin is tough). Sized from
    # the measured worst column load with headroom, so the tree passes
    # the crush check by specification, not by luck.
    import math as _math
    need = max(10, min(64, int(_math.ceil(tree.worst_load() * 1.35))))
    L = []
    L.append(f"structure {name} size=({tree.sx},{tree.sy},{tree.sz}) "
             f"seed={spec['seed']} " + " ".join(header_bits))
    L.append("")
    L.append("# MATERIALS")
    for alias, texture, color, lv in pals:
        lit = f" light={lv if not light else int(float(light))}" if (lv or light) else ""
        strn = f" strength={need}" if alias in ("bark", "bark_dark") else ""
        L.append(f"material {alias} {texture} color={color}{lit}{strn}")
    L.append("")
    L.append("# Generated by the BOTANICAL MODE - every cell is face-connected by construction:")
    L.append("# cube chains for roots/trunk/branches (cubes touch on every face),")
    L.append("# slab_half + plate_quarter only as canopy shells, where nothing stands on them.")
    L.append(f"# variant {variant}: {VARIANT_RULES[variant]['roots']} roots, "
             f"{VARIANT_RULES[variant]['whorls']} whorl(s), "
             f"{VARIANT_RULES[variant]['levels']} level(s), "
             f"{VARIANT_RULES[variant]['clusters']} canopy cluster(s) - "
             f"non-linear morphology, never a scaled M.")
    L.append("")
    L.append("# ROOT SYSTEM")
    L.append("")
    L.append("# TRUNK")
    L.append("")
    L.append("# BRANCHES")
    L.append("")
    L.append("# CANOPY")
    L.append("")
    body = _emit_fills(tree.cells, tree.parts, tree.sx, tree.sy, tree.sz)
    # Insert the body between the section comments in a readable order:
    # the emit is already bottom-up (y-major), which reads roots -> canopy.
    out = L[:L.index("# ROOT SYSTEM") + 1] + body + L[L.index("# ROOT SYSTEM") + 1:]
    out.append("")
    out.append(f"zone \"{spec['name']} {variant} - generated botanical structure\" "
               f"(0,0,0) ({tree.sx - 1},{tree.sy - 1},{tree.sz - 1}) kind=exterior")
    dsl = "\n".join(out)
    return {
        "ok": True, "variant": variant, "name": name, "dsl": dsl,
        "size": [tree.sx, tree.sy, tree.sz], "cells": len(tree.cells),
    }


def family(spec_text: str, variants=VARIANTS) -> dict:
    """The tree family: one profile -> the S/M/L/XL set, each compiled for
    real and judged by the real topology validator - a family report, not
    a hope."""
    import structurebridge as sb
    spec = parse_spec(spec_text)
    variants = [v for v in (variants or VARIANTS)] or list(VARIANTS)
    out = []
    for v in variants:
        try:
            gen = generate(spec_text, v)
            doc = sb.parse(gen["dsl"])
            checks = sb.validate(doc)
            errs = [c for c in checks if c[0] == "error"]
            warns = [c for c in checks if c[0] == "warn"]
            out.append({
                "variant": v, "name": gen["name"], "dsl": gen["dsl"],
                "cells": gen["cells"], "size": gen["size"],
                "status": "PASS" if not errs and not doc.errors else "FAIL",
                "errors": len(errs) + len(doc.errors),
                "warnings": len(warns) + len([d for d in doc.diags if d[0] == "warn"]),
                "report": sb.report(doc),
            })
        except (SpecError, ValueError) as exc:
            out.append({"variant": v, "status": "FAIL", "errors": 1,
                        "error": str(exc), "dsl": "", "cells": 0})
    passed = sum(1 for o in out if o["status"] == "PASS")
    return {"ok": True, "family": out,
            "summary": f"{passed}/{len(out)} variants pass topology",
            "allPass": passed == len(out)}
