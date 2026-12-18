"""Block worlds: the Minecraft-style scene builder's storage.

A world is a volume of placed blocks - one of the twelve forms, a
material name, an orientation - plus placed library assets and the sun
settings, saved as one JSON document. The AI's door is the SAME document
with an ops list instead of a blocks map (db.world.ops.v1), applied by
apply_world_ops so a paste, a plan step and a hand edit can never
disagree about what a fill does.

The document grew three layers, each optional and each normalized so an
older world loads unchanged:
  tex    per-block textures - a block remembers what it was placed with,
         so changing the brush never repaints the past.
  groups named box regions of the canvas + anims - the wind in the
         trees, the bob of a lantern, the exploded view of a wall.
  events the transient layer - sfx, vfx, projectiles. Applied ops can
         cue them; they play in the viewport and are NOT part of the
         saved document (a sound is a moment, not a block).

The table is created with IF NOT EXISTS on first use; no existing table
is ever altered, and nothing here reads or writes the user's assets.
"""

import datetime
import difflib
import json
import re
import uuid


def _now() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")


# ---- the little expression language for CONTROL OPS (for/while/if/let) ----
# $variables with + - * / % and parentheses, comparisons == != < <= > >=,
# and/or/not, and the small math set the ops need: round floor ceil abs min
# max sqrt, with sin/cos/tan in DEGREES (the studio's angle convention is
# the sun's az - degrees around - and AI loops are written 0..359).
#
# 2026.12.6-5, THE SILENT-MIS-EVALUATION FIX. The tokenizer used to be a
# re.findall over a whitelist, which QUIETLY DROPPED every character it
# did not know - so an AI writing the natural ring expression
# "10+round(cos($a)*5)" had 'round', 'cos' and 'sin' stripped and got
# 10+$a*5 instead: blocks scattered at 150-block intervals across the
# whole 2000-cell canvas, nothing like the JSON said. The old code's own
# rule ("invalid values are refused loudly, never silently clamped")
# applies to tokens too: the language now RECOGNISES the common math
# functions, and any text it still does not know fails the whole paste
# with the offending characters named and the grammar restated.

import math as _math
import operator as _op

_EXPR_BIN = {
    "+": _op.add, "-": _op.sub, "*": _op.mul, "/": _op.truediv, "%": _op.mod,
}


def _half_up(x):
    """Round to nearest, halves UP, everywhere: 2.5 -> 3. Python's round()
    is banker's (2.5 -> 2) and a loop that says 2.5 must never land on 2.
    The 1e-9 slack absorbs float noise (sin(30 deg) is 0.49999999996 in
    binary floats; its exact 0.5 must still round up)."""
    return _math.floor(float(x) + 0.5 + 1e-9)


# The function set, deliberately tiny and side-effect free. Trig is in
# DEGREES (documented in the world prompt): a loop writes 0..359 and an
# AI should never need radians to draw a circle of blocks.
_EXPR_FUNCS = {
    "round": lambda a: float(_half_up(a[0])),
    "floor": lambda a: float(_math.floor(a[0])),
    "ceil": lambda a: float(_math.ceil(a[0])),
    "abs": lambda a: float(abs(a[0])),
    "sqrt": lambda a: float(_math.sqrt(a[0])),
    "min": lambda a: min(a),
    "max": lambda a: max(a),
    "sin": lambda a: _math.sin(_math.radians(a[0])),
    "cos": lambda a: _math.cos(_math.radians(a[0])),
    "tan": lambda a: _math.tan(_math.radians(a[0])),
}
_EXPR_FUNC_ARITY = {"min": (1, 99), "max": (1, 99)}
for _f in ("round", "floor", "ceil", "abs", "sqrt", "sin", "cos", "tan"):
    _EXPR_FUNC_ARITY[_f] = (1, 1)

# One master pattern covering EVERY legal token. Anything the string
# carries that this cannot consume is an error naming the residue - a
# paste never mis-evaluates silently again.
_EXPR_TOKEN_RE = re.compile(
    r"(?P<ws>\s+)"
    r"|(?P<num>\d+\.?\d*|\.\d+)"
    r"|(?P<var>\$\w+)"
    r"|(?P<word>round|floor|ceil|abs|min|max|sqrt|sin|cos|tan"
    r"|true|false|and|or|not)"
    r"|(?P<op>==|!=|<=|>=|[-+*/%()<>])"
    r"|(?P<brk>[\[\],])")


def _tok(expr):
    """Tokenize an expression. Every character must be consumed by a known
    token - unknown text (an invented function, 'Math.', a typo) raises
    with the residue named instead of being silently dropped."""
    s = str(expr) if expr is not None else ""
    out = []
    i, n = 0, len(s)
    while i < n:
        m = _EXPR_TOKEN_RE.match(s, i)
        if not m:
            residue = s[i:].strip()[:28]
            raise ValueError(
                f"could not read {residue!r} - the expression language "
                "knows numbers, $variables, + - * / % ( ) [ ] , comparisons, "
                "and/or/not, and the functions round floor ceil abs min max "
                "sqrt sin cos tan (angles in DEGREES). Nothing else, and "
                "nothing is ever skipped silently - fix the expression")
        i = m.end()
        if m.lastgroup != "ws":
            out.append(m.group())
    return out


def _atom(tokens, vars_):
    if not tokens:
        raise ValueError("empty expression")
    t = tokens.pop(0)
    if t == "(":
        v = _or_expr(tokens, vars_)
        if not tokens or tokens.pop(0) != ")":
            raise ValueError("missing )")
        return v
    if t == "not":
        return not _truthy(_atom(tokens, vars_))
    if t == "-":
        return -_atom(tokens, vars_)
    if t == "true":
        return True
    if t == "false":
        return False
    if t in _EXPR_FUNCS:
        # name(args): one or more comma-separated expressions. The arity
        # is checked here so 'min($a,$b)' works and 'round($a,$b)' says
        # exactly what is wrong instead of quietly using the first.
        if not tokens or tokens.pop(0) != "(":
            raise ValueError(f"{t}( needs its argument list")
        args = [_or_expr(tokens, vars_)]
        while tokens and tokens[0] == ",":
            tokens.pop(0)
            args.append(_or_expr(tokens, vars_))
        if not tokens or tokens.pop(0) != ")":
            raise ValueError(f"{t}( ... is missing its closing )")
        lo, hi = _EXPR_FUNC_ARITY.get(t, (1, 1))
        if not (lo <= len(args) <= hi):
            raise ValueError(f"{t} takes {'one argument' if lo == hi == 1 else f'{lo}-{hi} arguments'},"
                             f" got {len(args)}")
        for a in args:
            if isinstance(a, bool) or not isinstance(a, (int, float)):
                raise ValueError(f"{t} needs numbers - {a!r} is not one")
        try:
            return _EXPR_FUNCS[t](args)
        except (ValueError, OverflowError) as exc:
            raise ValueError(f"{t}({', '.join(str(a) for a in args)}) is not a value: {exc}")
    if t.startswith("$"):
        if t not in vars_:
            raise ValueError(f"{t} was never set - add a let step first")
        return vars_[t]
    try:
        return float(t) if "." in t else int(t)
    except ValueError:
        raise ValueError(f"cannot read {t!r} as a value")


def _term(tokens, vars_):
    v = _atom(tokens, vars_)
    while tokens and tokens[0] in ("*", "/", "%"):
        o = tokens.pop(0)
        b = _atom(tokens, vars_)
        if o in ("/", "%") and isinstance(v, (int, float)) and b == 0:
            raise ValueError(f"division by zero ({v} {o} {b}) - guard the "
                             "divisor, e.g. max(1, $n) or an if step")
        v = _EXPR_BIN[o](v, b)
    return v


def _sum_expr(tokens, vars_):
    v = _term(tokens, vars_)
    while tokens and tokens[0] in ("+", "-"):
        o = tokens.pop(0)
        v = _EXPR_BIN[o](v, _term(tokens, vars_))
    return v


def _cmp_expr(tokens, vars_):
    v = _sum_expr(tokens, vars_)
    while tokens and tokens[0] in ("==", "!=", "<", "<=", ">", ">="):
        o = tokens.pop(0)
        b = _sum_expr(tokens, vars_)
        v = {"==": v == b, "!=": v != b, "<": v < b,
            "<=": v <= b, ">": v > b, ">=": v >= b}[o]
    return v


def _and_expr(tokens, vars_):
    v = _cmp_expr(tokens, vars_)
    if tokens and tokens[0] == "and":
        v = _truthy(v)
        while tokens and tokens[0] == "and":
            tokens.pop(0)
            b = _truthy(_cmp_expr(tokens, vars_))
            v = v and b
    return v


def _or_expr(tokens, vars_):
    v = _and_expr(tokens, vars_)
    if tokens and tokens[0] == "or":
        v = _truthy(v)
        while tokens and tokens[0] == "or":
            tokens.pop(0)
            b = _truthy(_and_expr(tokens, vars_))
            v = v or b
    return v


def _truthy(v):
    """What counts as true: the usual JSON-y rules."""
    if isinstance(v, str):
        return v.strip() not in ("", "false", "0", "no")
    return bool(v)


def _eval_expr(expr, vars_, what="value"):
    """Evaluate one expression against the variables.

    A plain number (JSON int/float) passes straight through - most fields
    are numbers, not strings, and 0 is a real value not a falsy one.
    """
    if isinstance(expr, (int, float)) and not isinstance(expr, bool):
        return expr
    tokens = _tok(expr)
    if not tokens:
        raise ValueError(f"{what} is empty")
    v = _or_expr(tokens, vars_)
    if tokens:
        raise ValueError(f"{what}: could not read past {' '.join(tokens[:4])!r}")
    return v


def _eval_cond(expr, vars_):
    """A condition string -> bool."""
    return _truthy(_eval_expr(expr, vars_, "condition"))


# The Core 12, locked with the engine (structurebridge.py FORMS). Kept here
# as data so the storage layer can validate without importing the compiler
# (the studio must run with the compilers absent).
WORLD_FORMS = {
    "cube": 1, "slab_half": 6, "plate_quarter": 6, "stair": 12, "slope_45": 12,
    "slope_corner": 24, "chamfer_edge": 12, "column": 3, "girder": 3,
    "corbel_arch": 12, "channel_trough": 12, "trim_edge": 12,
}

DEFAULT_MATERIALS = {
    "grass":  "#5FA052", "dirt": "#7A5A3A", "stone": "#8A8F98", "sand": "#D9C98A",
    "wood":   "#9A7248", "planks": "#B08A56", "brick": "#A0524A", "metal": "#9AA6B2",
    "glass":  "#BFE3E8", "snow": "#E8EEF2", "water": "#4A7EC0", "lamp": "#FFD9A0",
    "slate":  "#4A5058", "moss": "#5A7A4A",
}

MAX_WORLD_CELLS = 160000        # a hard ceiling so one bad fill cannot OOM a tab
                               # (~6 MB of world JSON - big, loadable, savable).
                               # Ground over a 2000-block canvas: fill it in
                               # strips, or only where builds stand.
MAX_WORLD_XYX = (2048, 512, 2048)   # the canvas ceiling, per axis
DEFAULT_WORLD_SIZE = (2000, 128, 2000)   # a fresh canvas: room for a 90-block
                                         # boss, a 48x21 building, and plains
                                         # between them
MAX_ASSETS = 160
# Light zones / scenarios: a lighting rig the AI can author wholesale, so
# the ceiling keeps one paste from turning the world into a strobe rig.
MAX_LIGHT_ZONES = 64

# THE ASSET BUDGET (2026.12.4-9). The runaway-asset round: a pasted world
# JSON placed its requested items and then spiralled - loops over the
# catalog, invented names, hundreds of unrequested assets - because
# nothing counted placements. Now one ops document may place at most this
# many assets (the doc may RAISE it explicitly with "assetCap": N - a
# conscious decision, never an accident), and loop expansion counts
# asset ops as it emits them, so a malformed for/while dies at the budget
# line instead of flooding the scene.
MAX_ASSET_PLACEMENTS = 250

# The caution line the compiled preview warns at (and self_check_world
# exits non-zero over): a batch of blocks this big takes a visible moment
# to mesh in Three.js, so it only runs after an explicit confirmation.
WORLD_BLOCK_CAUTION = 10000

# What a block-group animation may be. The recipe is fixed; the AI tunes
# the numbers. 'wind'  sways about the group's base like a tree in a
# breeze; 'bob'   floats up and down, lanterns and drones; 'spin' turns
# about the vertical axis, turbines and signs; 'pulse' breathes a scale,
# hearts and power cores; 'explode' pushes every block away from the
# group's centre - the exploded view, or the blast, by degree.
WORLD_ANIM_KINDS = {
    "wind":    {"amp": 0.12, "speed": 1.2, "phase": 0.0},
    "bob":     {"amp": 0.35, "speed": 1.6, "phase": 0.0},
    "spin":    {"amp": 1.0, "speed": 0.8, "phase": 0.0},
    "pulse":   {"amp": 0.08, "speed": 2.0, "phase": 0.0},
    "explode": {"amp": 1.0, "speed": 0.6, "phase": 0.0},
}

# The transient event cues an ops document may fire. They are returned to
# the client (which plays them once) and never saved into the world.
WORLD_EVENT_KINDS = ("sfx", "vfx", "projectile", "camera")

# Light zones: local light sources the operator AND the AI can place -
# "the sun is one lamp; a scene needs more than one lamp." A zone is a
# named point light with its own colour, reach and animation, and the
# lighting scenarios are named combinations of sun + zones the AI can
# switch like a game mode ("dusk_raid", "molten_night").
WORLD_ZONE_ANIMS = ("none", "pulse", "flicker", "breathe", "spin")


class WorldAssetError(ValueError):
    """A fatal world-ops problem: an unresolvable or over-budget asset.

    Every other op error is tolerated (the op is SKIPPED, the report says
    so) - a paint that misses should not sink a build. An asset problem is
    different: the 2026.12.4-9 round traced the runaway-asset flood to a
    resolver that would rather place SOMETHING than stop, so an asset op
    that cannot name exactly what it means now fails the WHOLE paste,
    with the fix in the message. Nothing is written when this fires.
    """


def _clean_zone(raw) -> dict | None:
    """One normalized light zone, or None. at/radius/intensity clamped so
    a paste cannot put a light outside the canvas or blind the display."""
    if not isinstance(raw, dict):
        return None
    nm = str(raw.get("name") or "").strip().lower().replace(" ", "_")[:32]
    if not nm:
        return None
    at = raw.get("at")
    if not (isinstance(at, list) and len(at) == 3):
        return None
    try:
        at = [round(float(p), 2) for p in at]
    except (TypeError, ValueError):
        return None
    try:
        radius = max(1.0, min(64.0, float(raw.get("radius") or 8)))
    except (TypeError, ValueError):
        radius = 8.0
    try:
        intensity = max(0.0, min(4.0, float(raw.get("intensity") if raw.get("intensity") is not None else 1.2)))
    except (TypeError, ValueError):
        intensity = 1.2
    anim = str(raw.get("anim") or "none").strip().lower()
    if anim not in WORLD_ZONE_ANIMS:
        anim = "none"
    try:
        speed = max(0.1, min(8.0, float(raw.get("speed") or 1.0)))
    except (TypeError, ValueError):
        speed = 1.0
    # markerSize: how WIDE the zone's 3D gizmo reads in the viewport -
    # the operator's handle on the light, deliberately SEPARATE from
    # intensity (brightness) and radius (reach). Small zones were
    # invisible from any distance; the default is a clearly visible 1.75.
    try:
        marker = max(0.5, min(10.0, float(raw.get("markerSize")
                                             if raw.get("markerSize") is not None else 1.75)))
    except (TypeError, ValueError):
        marker = 1.75
    # size (2026.12.5-1): the PHYSICAL size of the lamp - what was
    # missing. "THE LIGHT SHOULD BE ABLE TO BE MADE BIGGER, WHICH SHOULD
    # ALSO AFFECT HOW IT ILLUMINATES THE THING": a size-2 lamp is twice
    # the bulb, visibly, AND its light reaches farther and falls off
    # softer, at the same power. markerSize stays the operator's handle
    # on the marker; size is the lamp itself.
    try:
        zsize = max(0.25, min(8.0, float(raw.get("size")
                                           if raw.get("size") is not None else 1.0)))
    except (TypeError, ValueError):
        zsize = 1.0
    zone = {"name": nm, "at": at, "radius": round(radius, 2),
            "color": _clean_hex(raw.get("color") or "#FFD9A0"),
            "intensity": round(intensity, 2), "anim": anim,
            "speed": round(speed, 2),
            "markerSize": round(marker, 2),
            "size": round(zsize, 2)}
    return zone


def _clean_hex(v, fallback="#8A8F98"):
    s = str(v or "").strip()
    if re.fullmatch(r"#[0-9a-fA-F]{6}", s):
        return s
    if re.fullmatch(r"[0-9a-fA-F]{6}", s):
        return "#" + s
    return fallback


def _clean_key(x, y, z):
    return f"{int(x)},{int(y)},{int(z)}"


class WorldMixin:
    """Mixed into StudioStorage (see studio/storage/__init__.py)."""

    def _ensure_worlds_table(self):
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS worlds (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    world_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """)

    # ------------------------------------------------------------------
    # Documents
    # ------------------------------------------------------------------
    def _blank_world(self, name="untitled world", size=None):
        return {
            "format": "db.world.v1",
            "name": name,
            "size": [int(v) for v in (size or DEFAULT_WORLD_SIZE)][:3],
            "sun": {"az": 45, "el": 55, "sky": 1.0, "exposure": 1.15},
            "lighting": {"zones": [], "scenarios": {}, "active": ""},
            "materials": dict(DEFAULT_MATERIALS),
            "tex": {},
            "blocks": {},
            "assets": [],
            "groups": {},
            "anims": {},
        }

    def _normalize_world(self, w):
        """One shape for every world that leaves this class, whatever wrote
        it: hand edit, AI paste, or an older version of the format."""
        base = self._blank_world()
        if not isinstance(w, dict):
            return base
        out = dict(base)
        out["name"] = str(w.get("name") or "untitled world")[:80]
        sz = w.get("size")
        if isinstance(sz, list) and len(sz) == 3:
            out["size"] = [max(8, min(MAX_WORLD_XYX[0], int(sz[0]))),
                           max(8, min(MAX_WORLD_XYX[1], int(sz[1]))),
                           max(8, min(MAX_WORLD_XYX[2], int(sz[2])))]
        sun = w.get("sun") if isinstance(w.get("sun"), dict) else {}
        try:
            out["sun"] = {
                "az": max(0, min(359, float(sun.get("az", 45)))),
                "el": max(-10, min(90, float(sun.get("el", 55)))),
                "sky": max(0.1, min(4, float(sun.get("sky", 1.0)))),
                "exposure": max(0.2, min(3, float(sun.get("exposure", 1.15)))),
            }
        except (TypeError, ValueError):
            pass
        mats = dict(DEFAULT_MATERIALS)
        if isinstance(w.get("materials"), dict):
            for k, v in w["materials"].items():
                name = str(k).strip().lower().replace(" ", "_")[:24]
                if not name:
                    continue
                if isinstance(v, dict):
                    mats[name] = _clean_hex(v.get("color"))
                else:
                    mats[name] = _clean_hex(v)
        out["materials"] = mats
        blocks = {}
        if isinstance(w.get("blocks"), dict):
            for key, cell in list(w["blocks"].items())[:MAX_WORLD_CELLS]:
                try:
                    x, y, z = [int(float(p)) for p in str(key).split(",")]
                except (ValueError, TypeError):
                    continue
                if not (isinstance(cell, dict)):
                    continue
                form = str(cell.get("form") or "cube").lower()
                if form not in WORLD_FORMS:
                    continue
                mat = str(cell.get("mat") or "stone").lower()
                if mat not in mats:
                    mats[mat] = _clean_hex(None)
                try:
                    ori = max(0, min(WORLD_FORMS[form] - 1, int(cell.get("ori") or 0)))
                except (TypeError, ValueError):
                    ori = 0
                entry = {"form": form, "mat": mat, "ori": ori}
                # THE HALF-CELL LIFT: a slab or a quarter plate can carry
                # something flush on its top. yoff is the block's own lift
                # within its cell (0 / 0.25 / 0.5 / 0.75), so a cube with
                # yoff=0.5 sits exactly on a slab below it - stacked
                # without the gap. Absent on every old world, which stays
                # byte-identical.
                yoff = cell.get("yoff")
                if yoff not in (None, 0, "0"):
                    try:
                        yv = float(yoff)
                        if yv in (0.25, 0.5, 0.75):
                            entry["yoff"] = yv
                    except (TypeError, ValueError):
                        pass
                # Per-block texture: what the brush carried when the block
                # was placed. Changing the brush never repaints the past -
                # only an explicit paint does.
                btex = str(cell.get("tex") or "").strip()[:48]
                if btex:
                    entry["tex"] = btex
                blocks[_clean_key(x, y, z)] = entry
        out["blocks"] = blocks
        assets = []
        if isinstance(w.get("assets"), list):
            for a in w["assets"][:MAX_ASSETS]:
                if not isinstance(a, dict):
                    continue
                at = a.get("at") if isinstance(a.get("at"), list) and len(a.get("at")) == 3 else [0, 0, 0]
                try:
                    entry = {
                        "asset": str(a.get("asset") or a.get("name") or ""),
                        "at": [round(float(at[0]), 2), round(float(at[1]), 2), round(float(at[2]), 2)],
                        "rotY": round(float(a.get("rotY") or 0), 1),
                        "scale": max(0.05, round(float(a.get("scale") or 1), 3)),
                    }
                    # The clip a placed asset plays in the world, and how
                    # fast. An asset with no clips simply stands.
                    anim = str(a.get("anim") or "").strip()[:48]
                    if anim:
                        entry["anim"] = anim
                    try:
                        spd = round(float(a.get("animSpeed") or 1), 2)
                        if spd and 0.1 <= spd <= 4:
                            entry["animSpeed"] = spd
                    except (TypeError, ValueError):
                        pass
                    assets.append(entry)
                except (TypeError, ValueError):
                    continue
        out["assets"] = assets
        # Texture binds: {material name -> texture name}. A material with a
        # bind is drawn with that library texture instead of its flat
        # colour. Kept as-is when the names are sane; anything else drops.
        tex = {}
        if isinstance(w.get("tex"), dict):
            for k, v in w["tex"].items():
                mname = str(k).strip().lower().replace(" ", "_")[:24]
                tname = str(v or "").strip()[:48]
                if mname and tname:
                    tex[mname] = tname
        out["tex"] = tex
        # Block groups: named box regions of the canvas. A group is what an
        # animation moves - the tree's canopy, the lantern, one wall.
        groups = {}
        sx, sy, sz = out["size"]
        if isinstance(w.get("groups"), dict):
            for k, v in w["groups"].items():
                nm = str(k).strip().lower().replace(" ", "_")[:32]
                if not nm or not isinstance(v, dict):
                    continue
                box = v.get("box") if isinstance(v.get("box"), list) and len(v.get("box")) == 6 else None
                if not box:
                    continue
                try:
                    box = [int(float(p)) for p in box]
                except (TypeError, ValueError):
                    continue
                box = [max(0, min(sx - 1, box[0])), max(0, min(sy - 1, box[1])), max(0, min(sz - 1, box[2])),
                       max(0, min(sx - 1, box[3])), max(0, min(sy - 1, box[4])), max(0, min(sz - 1, box[5]))]
                box[3] = max(box[0], box[3]); box[4] = max(box[1], box[4]); box[5] = max(box[2], box[5])
                groups[nm] = {"box": box}
        out["groups"] = groups
        # Group animations: {group name -> {kind, amp, speed, phase}}.
        anims = {}
        if isinstance(w.get("anims"), dict):
            for k, v in w["anims"].items():
                nm = str(k).strip().lower().replace(" ", "_")[:32]
                if not nm or nm not in groups or not isinstance(v, dict):
                    continue
                kind = str(v.get("kind") or "").strip().lower()
                if kind not in WORLD_ANIM_KINDS:
                    continue
                a = {"kind": kind}
                for p, dflt in WORLD_ANIM_KINDS[kind].items():
                    try:
                        a[p] = round(max(0.0, float(v.get(p, dflt))), 3)
                    except (TypeError, ValueError):
                        a[p] = dflt
                anims[nm] = a
        out["anims"] = anims
        # LIGHTING: zones (local lights) + scenarios (named sun+zone
        # combinations the operator and the AI can switch like a mode).
        lit = w.get("lighting") if isinstance(w.get("lighting"), dict) else {}
        zones = []
        seen_z = set()
        if isinstance(lit.get("zones"), list):
            for raw in lit["zones"][:MAX_LIGHT_ZONES]:
                z = _clean_zone(raw)
                if z and z["name"] not in seen_z:
                    seen_z.add(z["name"])
                    zones.append(z)
        scenarios = {}
        if isinstance(lit.get("scenarios"), dict):
            for k, v in lit["scenarios"].items():
                nm = str(k).strip().lower().replace(" ", "_")[:32]
                if not nm or not isinstance(v, dict):
                    continue
                sc = {"sun": dict(out["sun"])}
                sn = v.get("sun") if isinstance(v.get("sun"), dict) else {}
                if sn:
                    try:
                        sc["sun"] = {
                            "az": max(0, min(359, float(sn.get("az", out["sun"]["az"])))),
                            "el": max(-10, min(90, float(sn.get("el", out["sun"]["el"])))),
                            "sky": max(0.1, min(4, float(sn.get("sky", out["sun"]["sky"])))),
                            "exposure": max(0.2, min(3, float(sn.get("exposure", out["sun"]["exposure"])))),
                        }
                    except (TypeError, ValueError):
                        pass
                szs = []
                if isinstance(v.get("zones"), list):
                    for raw in v["zones"][:MAX_LIGHT_ZONES]:
                        z = _clean_zone(raw)
                        if z:
                            szs.append(z)
                sc["zones"] = szs
                # FULL SNAPSHOTS (2026.12.4-8): a scenario remembers what
                # everything was PLAYING too - the clip each placed asset
                # runs, the motion each block group has - so switching a
                # mode moves the whole rig (sun + zones + anims), not just
                # the lights. Older scenarios simply carry none.
                aa = {}
                if isinstance(v.get("assetAnims"), dict):
                    for ak, av in v["assetAnims"].items():
                        if not isinstance(av, dict):
                            continue
                        anim = str(av.get("anim") or "").strip()[:48]
                        if not anim:
                            continue
                        ent = {"anim": anim}
                        try:
                            spd = round(float(av.get("animSpeed") or 1), 2)
                            if 0.1 <= spd <= 4:
                                ent["animSpeed"] = spd
                        except (TypeError, ValueError):
                            pass
                        aa[str(ak).strip()[:80]] = ent
                sc["assetAnims"] = aa
                ga = {}
                if isinstance(v.get("groupAnims"), dict):
                    for gk, gv in v["groupAnims"].items():
                        gnm = str(gk).strip().lower().replace(" ", "_")[:32]
                        if not gnm or not isinstance(gv, dict):
                            continue
                        kind = str(gv.get("kind") or "").strip().lower()
                        if kind not in WORLD_ANIM_KINDS:
                            continue
                        a = {"kind": kind}
                        for p, dflt in WORLD_ANIM_KINDS[kind].items():
                            try:
                                a[p] = round(max(0.0, float(gv.get(p, dflt))), 3)
                            except (TypeError, ValueError):
                                a[p] = dflt
                        ga[gnm] = a
                sc["groupAnims"] = ga
                scenarios[nm] = sc
        active = str(lit.get("active") or "").strip().lower()[:32]
        if active not in scenarios:
            active = ""
        out["lighting"] = {"zones": zones, "scenarios": scenarios,
                           "active": active}
        return out

    # ------------------------------------------------------------------
    # CRUD
    # ------------------------------------------------------------------
    def list_worlds(self) -> list:
        self._ensure_worlds_table()
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, name, world_json, updated_at FROM worlds"
                " ORDER BY updated_at DESC").fetchall()
        out = []
        for r in rows:
            try:
                w = json.loads(r["world_json"] or "{}")
            except Exception:
                w = {}
            out.append({"id": r["id"], "name": r["name"], "at": r["updated_at"],
                        "blocks": len(w.get("blocks") or {}),
                        "assets": len(w.get("assets") or []),
                        "groups": len(w.get("groups") or {})})
        return out

    def save_world(self, payload: dict) -> dict:
        self._ensure_worlds_table()
        wid = (payload.get("id") or "").strip() or "wd_" + uuid.uuid4().hex[:8]
        name = (payload.get("name") or "").strip() or "untitled world"
        world = self._normalize_world(payload.get("world") or payload)
        world["name"] = name
        # (2026.12.17-1) captured + reversible: the world's PREVIOUS whole
        # json rides the undo op, so a world-ops paste can be taken back.
        prev_row = self.capture_row("worlds", "id", wid)
        with self._connect() as conn:
            row = conn.execute("SELECT created_at FROM worlds WHERE id=?", (wid,)).fetchone()
            conn.execute(
                "INSERT INTO worlds (id, name, world_json, created_at, updated_at)"
                " VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET"
                " name=excluded.name, world_json=excluded.world_json,"
                " updated_at=excluded.updated_at",
                (wid, name, json.dumps(world),
                 (row["created_at"] if row else _now()) or _now(), _now()))
        self.record_action(
            "world", f"world '{name}' saved ({len(world.get('blocks') or {})} block(s))",
            undo=self.restore_row_op("worlds", prev_row)
                if prev_row else self.delete_row_op("worlds", "id", wid),
            redo={"op": "restore_row", "table": "worlds",
                  "row": {"id": wid, "name": name, "world_json": json.dumps(world),
                          "created_at": (row["created_at"] if row else _now()) or _now(),
                          "updated_at": _now()}},
            meta={"world": name, "id": wid, "blocks": len(world.get("blocks") or {})})
        return {"ok": True, "id": wid, "world": world, "worlds": self.list_worlds()}

    def load_world(self, payload: dict) -> dict:
        self._ensure_worlds_table()
        which = (payload.get("id") or payload.get("name") or "").strip()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM worlds WHERE id=? OR name=? ORDER BY updated_at DESC",
                (which, which)).fetchone()
        if not row:
            raise ValueError(f"No world called {which!r}. list_worlds has the names.")
        try:
            world = self._normalize_world(json.loads(row["world_json"] or "{}"))
        except Exception:
            world = self._blank_world(row["name"])
        return {"ok": True, "id": row["id"], "world": world}

    def delete_world(self, payload: dict) -> dict:
        self._ensure_worlds_table()
        with self._connect() as conn:
            conn.execute("DELETE FROM worlds WHERE id=?",
                         ((payload.get("id") or "").strip(),))
        return {"ok": True, "worlds": self.list_worlds()}

    # ------------------------------------------------------------------
    # The AI's door: ops applied to a world document
    # ------------------------------------------------------------------
    def apply_world_ops(self, payload: dict, apply: bool = True) -> dict:
        """Validate and (optionally) apply a db.world.ops.v1 document.

        The same routine serves the paste dialog's PREVIEW and its APPLY,
        and the plan runner's world step, so all three agree exactly.
        """
        doc = payload if payload.get("format") == "db.world.ops.v1" else None
        if doc is None:
            # Tolerate a bare ops list wrapped by a caller.
            if isinstance(payload.get("ops"), list) and payload.get("world"):
                doc = payload
        if doc is None:
            raise ValueError('World ops need {"format": "db.world.ops.v1", ...}')
        name = str(doc.get("world") or "").strip() or "untitled world"

        # Load or start the target world.
        existing = None
        try:
            existing = self.load_world({"name": name})
        except ValueError:
            pass
        world = self._normalize_world(
            (existing or {}).get("world") or self._blank_world(name))
        world["name"] = name
        wid = (existing or {}).get("id") or ""

        report = []
        changes = 0
        # 2026.12.6-5: undeclared materials, tracked so the COMPILED
        # PREVIEW can say it - a block whose material the paste never
        # declared renders the default grey, and the operator saw "a bunch
        # of glass-looking blocks that are not from my JSON" with nothing
        # naming the cause. Now the preview card lists every undeclared
        # name with its block count and the fix, before anything applies.
        cr_undeclared = {}
        _defaulted_mats = set()

        def _cell_from(step):
            b = step.get("block") or {}
            form = str(b.get("form") or step.get("form") or "cube").lower()
            if form not in WORLD_FORMS:
                raise ValueError(f"form '{form}' is not one of the Core 12: "
                                 + ", ".join(sorted(WORLD_FORMS)))
            mat = str(b.get("mat") or step.get("mat") or "stone").lower()
            if mat not in _known_mats:
                # First sight of this material in the paste. Known means:
                # the built-in palette, something the world already
                # carried, or something THIS paste declares or colours.
                # Unknown + no colour = the DEFAULT GREY the operator
                # never asked for: it is counted EVERY time it places a
                # block, so the preview card's total is the true one.
                color = str(b.get("color") or step.get("color") or "").strip()
                if color:
                    world["materials"][mat] = _clean_hex(color)
                    _known_mats.add(mat)
                else:
                    world["materials"][mat] = _clean_hex(None)
                    _known_mats.add(mat)
                    _defaulted_mats.add(mat)
                    report.append(f"material '{mat}' was not declared - added "
                                  "with a default colour")
                    cr_undeclared[mat] = {"count": 1,
                                          "color": world["materials"][mat]}
            elif mat in _defaulted_mats:
                cr_undeclared[mat]["count"] += 1
            try:
                ori = int(b.get("ori", step.get("ori", 0)) or 0)
            except (TypeError, ValueError):
                ori = 0
            ori = max(0, min(WORLD_FORMS[form] - 1, ori))
            cell = {"form": form, "mat": mat, "ori": ori}
            # The half-cell lift rides the op: place a cube with
            # yoff=0.5 and it sits flush on a slab below - stacked
            # without the gap. Invalid lifts are refused loudly,
            # because a silent 0.3 would render a hairline seam.
            yoff = b.get("yoff", step.get("yoff"))
            if yoff not in (None, ""):
                try:
                    yv = float(yoff)
                except (TypeError, ValueError):
                    raise ValueError(f"yoff={yoff!r} is not a number")
                if yv not in (0.25, 0.5, 0.75) and yv != 0:
                    raise ValueError("yoff must be one of 0, 0.25, 0.5, 0.75 "
                                     "(quarter-cell steps)")
                if yv:
                    cell["yoff"] = yv
            # The block carries the texture it was PLACED with. A later
            # brush change never rewrites history.
            t = str(b.get("tex") or step.get("tex") or "").strip()[:48]
            if t:
                cell["tex"] = t
            return cell

        def _xyz(v, what="at"):
            if not (isinstance(v, list) and len(v) == 3):
                raise ValueError(f"{what} needs [x, y, z]")
            # Round to the NEAREST cell (half up), never truncate: a
            # computed "10.9" is block 11, not 10. Truncation was a second
            # silent approximation - the preview said one thing, the world
            # quietly carried another (2026.12.6-5).
            return [int(_half_up(p)) for p in v]

        def _range(step):
            a = _xyz(step.get("from") or step.get("at"), "from")
            b = _xyz(step.get("to") or step.get("at"), "to")
            lo = [min(a[i], b[i]) for i in range(3)]
            hi = [max(a[i], b[i]) for i in range(3)]
            return lo, hi

        sx, sy, sz = world["size"]

        def _inside(p):
            return 0 <= p[0] < sx and 0 <= p[1] < sy and 0 <= p[2] < sz

        if isinstance(doc.get("size"), list) and len(doc["size"]) == 3:
            ns = [int(float(v)) for v in doc["size"]]
            world["size"] = [max(8, min(MAX_WORLD_XYX[0], ns[0])),
                             max(8, min(MAX_WORLD_XYX[1], ns[1])),
                             max(8, min(MAX_WORLD_XYX[2], ns[2]))]
            sx, sy, sz = world["size"]
            report.append(f"canvas set to {sx} x {sy} x {sz}")
        if isinstance(doc.get("sun"), dict):
            world["sun"].update({
                k: v for k, v in doc["sun"].items()
                if k in ("az", "el", "sky", "exposure")})
            report.append("sun settings updated")
        # A whole lighting section may ride the document: zones, named
        # scenarios, and which scenario is live. The op forms edit one
        # zone at a time; this is the wholesale form, for a paste that
        # brings a whole lighting rig at once.
        if isinstance(doc.get("lighting"), dict):
            lit_in = doc["lighting"]
            if isinstance(lit_in.get("zones"), list):
                world["lighting"]["zones"] = [
                    z for z in (_clean_zone(r) for r in lit_in["zones"][:MAX_LIGHT_ZONES])
                    if z][:MAX_LIGHT_ZONES]
                changes += 1
                report.append(f"{len(world['lighting']['zones'])} light zone(s) set")
            if isinstance(lit_in.get("scenarios"), dict):
                keep = world["lighting"]["scenarios"]
                for k, v in lit_in["scenarios"].items():
                    nm = str(k).strip().lower().replace(" ", "_")[:32]
                    if not nm or not isinstance(v, dict):
                        continue
                    sn = v.get("sun") if isinstance(v.get("sun"), dict) else {}
                    merged_sun = dict(world["sun"])
                    for fld in ("az", "el", "sky", "exposure"):
                        if sn.get(fld) is not None:
                            try:
                                merged_sun[fld] = float(sn[fld])
                            except (TypeError, ValueError):
                                pass
                    szs = [z for z in (_clean_zone(r) for r in
                                       (v.get("zones") or [])[:MAX_LIGHT_ZONES]) if z]
                    keep[nm] = {"sun": merged_sun, "zones": szs}
                    # Full snapshot fields ride a wholesale lighting paste
                    # too (a whole rig in one document can carry its anims).
                    for extra in ("assetAnims", "groupAnims"):
                        if isinstance(v.get(extra), dict):
                            keep[nm][extra] = v[extra]
                changes += 1
                report.append(f"{len(lit_in['scenarios'])} lighting scenario definition(s) merged")
            act = str(lit_in.get("active") or "").strip().lower()[:32]
            if act and act in world["lighting"]["scenarios"]:
                sc = world["lighting"]["scenarios"][act]
                world["sun"].update(sc.get("sun") or {})
                world["lighting"]["zones"] = (sc.get("zones") or [])[:MAX_LIGHT_ZONES]
                world["lighting"]["active"] = act
                self._apply_scenario_anims(world, sc)
                changes += 1
                report.append(f"lighting scenario '{act}' is live")
        if isinstance(doc.get("materials"), dict):
            for k, v in doc["materials"].items():
                nm = str(k).strip().lower().replace(" ", "_")[:24]
                if nm:
                    world["materials"][nm] = _clean_hex(v if not isinstance(v, dict) else v.get("color"))
                    changes += 1
            report.append("materials declared")

        # ------------------------------------------------------------------
        # STRICT ASSET RESOLUTION (2026.12.4-9). The runaway-asset round:
        # a pasted world JSON placed its requested items, then spiralled -
        # a resolver that would rather place SOMETHING than stop. An asset
        # op now resolves an EXACT id, an EXACT name (case-insensitive), or
        # an explicit user alias - never a fuzzy pick, never a wildcard,
        # never a random library asset. A miss fails the whole paste with
        # the closest real names, so the AI fixes the names instead of the
        # operator discovering a scene full of strangers.
        # ------------------------------------------------------------------
        _idx = self._project_index()
        known_ids = set(_idx.keys())
        by_name_lists = {}
        for i, p in (_idx or {}).items():
            nm_l = str(p.get("name") or "").strip().lower()
            if nm_l:
                by_name_lists.setdefault(nm_l, []).append(i)
        all_names = sorted(by_name_lists)
        # Explicit user aliases live on the project meta ("aliases").
        alias_map = {}
        try:
            for i in known_ids:
                for a in (self.get_meta(i, "aliases") or []):
                    a = str(a or "").strip().lower()
                    if a:
                        alias_map.setdefault(a, i)
        except Exception:
            pass

        def _resolve_asset(nm, pid_hint):
            """Exact id / exact name / explicit alias - or a fatal error
            with the did-you-mean names in the message."""
            if pid_hint and str(pid_hint) in known_ids:
                return str(pid_hint)
            nm = str(nm or "").strip()
            if not nm:
                raise WorldAssetError(
                    "an asset op needs a name - the EXACT library name "
                    "(no fuzzy match, no wildcard, no random pick)")
            hits = by_name_lists.get(nm.lower()) or []
            if len(hits) == 1:
                return hits[0]
            if len(hits) > 1:
                cands = ", ".join(sorted(
                    f"{(self._project_index().get(h) or {}).get('name', h)}"
                    f" ({(self._project_index().get(h) or {}).get('folder') or 'unfiled'})"
                    for h in hits))
                raise WorldAssetError(
                    f"asset name {nm!r} is ambiguous - it matches "
                    f"{len(hits)} assets: {cands}. Use the id or a name "
                    "that means exactly one asset")
            if nm.lower() in alias_map:
                return alias_map[nm.lower()]
            close = difflib.get_close_matches(nm.lower(), all_names, n=3, cutoff=0.5)
            raise WorldAssetError(
                f"no asset called {nm!r} - asset names resolve EXACTLY. "
                + (f"Did you mean: {', '.join(close)}?" if close
                   else "Ask for the folder's name page and use a real name"))

        # The per-paste asset budget. The doc may RAISE it explicitly
        # ("assetCap": N, a conscious decision); it can never exceed the
        # world's MAX_ASSETS ceiling.
        try:
            asset_cap = int(doc.get("assetCap") or MAX_ASSET_PLACEMENTS)
        except (TypeError, ValueError):
            asset_cap = MAX_ASSET_PLACEMENTS
        asset_cap = max(1, min(asset_cap, 4 * MAX_ASSETS))
        assets_placed_now = 0
        asset_counts = {}

        placed = {(a["asset"], tuple(a["at"])): a for a in world["assets"]}
        # The transient cues this document fires (sfx/vfx/projectile/
        # camera). They ride the response, never the saved world.
        events = []

        # ---- CONTROL OPS: set / for / while / if / repeat ----------------
        # A wall of 40 identical rows used to be 40 pasted ops. The control
        # layer expands loops and conditionals into flat ops BEFORE anything
        # runs, with arithmetic on $variables in every numeric field, so a
        # build is written once and stamped many times. Expansion is capped
        # so a runaway loop cannot eat the studio.
        MAX_EXPANSION = 20000

        # ---- THE ASSET BUDGET IN EXPANSION (2026.12.4-9) ---------------
        # A malformed loop that stamps asset ops floods the scene with
        # unrequested placements - the exact runaway the operator caught.
        # Expansion now counts every asset op it EMITS; the budget dies
        # loudly at the cap, before a single placement runs.
        asset_budget = {"left": asset_cap}

        # Which materials this paste already KNOWS the colour of: the
        # built-ins, everything the saved world carried, and everything the
        # document's "materials" section declared (merged above). An op
        # naming anything else without a colour of its own is the DEFAULT
        # GREY case _cell_from counts for the preview card.
        _known_mats = set(world["materials"])

        def _body_spawns_assets(body):
            """Does this loop body place assets? A while whose body never
            changes its condition is a stuck loop; when that body ALSO
            places assets, the pass cap is the asset budget, not 10000."""
            def walk(node):
                if isinstance(node, dict):
                    if str(node.get("op") or "").strip().lower() in ("asset", "unasset"):
                        return True
                    return any(walk(v) for v in node.values())
                if isinstance(node, list):
                    return any(walk(x) for x in node)
                return False
            return walk(body)

        def _num(expr, what="value"):
            """Evaluate a number or a $variable expression."""
            v = _eval_expr(expr, vars_, str(what))
            try:
                # Half-up, like _xyz: 2.5 -> 3, one rounding rule for the
                # whole language (Python's round() is banker's - 2.5 -> 2
                # - and a loop that says 2.5 should never land on 2).
                return int(_half_up(v))
            except (TypeError, ValueError):
                raise ValueError(f"{what} must be a number, got {expr!r}")

        def _substitute(node):
            """Replace $vars / $var arithmetic inside strings, lists, dicts."""
            if isinstance(node, str):
                if "$" in node:
                    parts = re.split(r"(\$\w+)", node)
                    if len(parts) > 1:
                        try:
                            # a pure arithmetic expression like "$i*2+1"
                            return _num(node)
                        except ValueError:
                            return "".join(
                                str(_eval_expr(p, vars_, "field")) if p.startswith("$") else p
                                for p in parts)
                return node
            if isinstance(node, list):
                return [_substitute(x) for x in node]
            if isinstance(node, dict):
                return {k: _substitute(v) for k, v in node.items()}
            return node

        def _expand(ops, depth=0):
            if depth > 8:
                raise ValueError("control ops nested deeper than 8 levels")
            out = []
            for step in ops:
                if not isinstance(step, dict):
                    out.append(step)
                    continue
                cop = str(step.get("op") or "").strip().lower()
                if cop in ("elseif", "elif", "else", "end", "do", "then"):
                    raise ValueError(
                        f"world control op {cop!r} is not a JSON op; the control "
                        "ops are for/while/if/repeat/let with a 'body' array")
                if cop == "let":
                    name = str(step.get("var") or step.get("name") or "").strip()
                    if not name:
                        raise ValueError("let needs 'var': '$name'")
                    if not name.startswith("$"):
                        name = "$" + name
                    # A let may set TEXT, not just a number (documented
                    # since the language was written, but a plain word
                    # always failed as "value is empty" - 2026.12.6-5 makes
                    # it real). A word that looks like an expression
                    # ($vars, digits, operators) is still EVALUATED; only
                    # a plain text value is stored as text.
                    val = step.get("value")
                    if isinstance(val, str) and not re.search(r"[\$\d+\-*/%()=<>\[\],]", val) \
                            and val.strip():
                        vars_[name] = val.strip()
                    else:
                        vars_[name] = _eval_expr(val, vars_, name)
                    out.append({"op": "note", "text": f"set {name}"})
                elif cop == "for":
                    var = str(step.get("var") or "$i").strip()
                    if not var.startswith("$"):
                        var = "$" + var
                    # 'from'/'start'/'step'/'by': explicit values must
                    # survive None-checks (an or-chain turned a deliberate
                    # step 0 into the default 1 and killed the guard -
                    # 2026.12.6-5).
                    _from = step.get("from") if step.get("from") is not None else step.get("start")
                    a = _num(_from if _from is not None else 0, "from")
                    b = step.get("to") if step.get("to") is not None else step.get("end")
                    b = _num(b if b is not None else a, "to")
                    stepv = step.get("step") if step.get("step") is not None else step.get("by")
                    stepv = _num(stepv if stepv is not None else 1, "step")
                    if stepv == 0:
                        raise ValueError("for with step 0 never ends")
                    body = step.get("body") or step.get("ops") or step.get("do") or []
                    n = 0
                    i = a
                    while (stepv > 0 and i <= b) or (stepv < 0 and i >= b):
                        if len(out) + n > MAX_EXPANSION:
                            raise ValueError(
                                f"for expands past the {MAX_EXPANSION}-op ceiling;"
                                " lower the range or split the loop")
                        vars_[var] = i
                        out.extend(_expand(body, depth + 1))
                        i += stepv
                        n += 1
                        if n > MAX_EXPANSION:
                            raise ValueError("for body never finished - step 0?")
                elif cop == "repeat":
                    body = step.get("body") or step.get("ops") or step.get("do") or []
                    times_v = step.get("times") if step.get("times") is not None else step.get("count")
                    times = _num(times_v if times_v is not None else 1, "times")
                    for _ in range(max(0, min(times, MAX_EXPANSION))):
                        out.extend(_expand(body, depth + 1))
                elif cop == "while":
                    cond = str(step.get("cond") or step.get("while") or "").strip()
                    body = step.get("body") or step.get("ops") or step.get("do") or []
                    spawns = _body_spawns_assets(body)
                    guard = 0
                    while _truthy(_eval_cond(cond, vars_)):
                        guard += 1
                        # A while that places assets runs on the ASSET
                        # budget, not the generic 10000-pass one - a stuck
                        # loop that spawns assets dies at the cap, loudly.
                        if spawns and asset_budget["left"] <= 0:
                            raise WorldAssetError(
                                f"a while loop expands past the {asset_cap}-asset "
                                "budget for one paste. Place assets in batches, "
                                "or raise \"assetCap\" deliberately in the "
                                "document header")
                        if guard > 10000 or len(out) > MAX_EXPANSION:
                            raise ValueError(
                                "while ran past 10000 passes - the loop is stuck. "
                                "The body MUST change a variable the condition "
                                "reads (add a let op inside the body), or replace "
                                "the while with a for loop with a fixed range")
                        out.extend(_expand(body, depth + 1))
                elif cop == "if":
                    cond = str(step.get("cond") or step.get("if") or "").strip()
                    body = step.get("then") or step.get("body") or []
                    other = step.get("else") or []
                    if _truthy(_eval_cond(cond, vars_)):
                        out.extend(_expand(body, depth + 1))
                    else:
                        out.extend(_expand(other, depth + 1))
                else:
                    step = _substitute(step)
                    # The asset budget, enforced at emission: every asset
                    # op a loop would stamp is counted BEFORE anything
                    # runs, so the flood dies here.
                    if isinstance(step, dict) \
                            and str(step.get("op") or "").strip().lower() == "asset":
                        if asset_budget["left"] <= 0:
                            raise WorldAssetError(
                                f"loop expansion emits more than {asset_cap} "
                                "asset ops - the per-paste budget. Place assets "
                                "in smaller batches, or set \"assetCap\" in the "
                                "document header deliberately")
                        asset_budget["left"] -= 1
                    out.append(step)
            return out

        raw_ops = doc.get("ops") or []
        has_control = any(isinstance(s, dict) and str(s.get("op") or "").strip().lower()
                          in ("let", "for", "repeat", "while", "if") for s in raw_ops)
        vars_ = {}
        ops = _expand(raw_ops) if has_control else raw_ops
        if has_control:
            report.append(f"control ops expanded: {len(raw_ops)} written -> "
                          f"{len(ops)} real op(s)"
                          + (f" · variables: {', '.join(sorted(vars_))}" if vars_ else ""))

        # ---- THE COMPILE REPORT (2026.12.4-8) --------------------------
        # Exact numbers for the preview card: what the ops would write,
        # erase, place and how far it reaches - counted as they execute,
        # so the preview and the apply can never disagree.
        cr_types = {}          # (form, mat) -> cells written
        cr_min = [None, None, None]
        cr_max = [None, None, None]
        blocks_added = 0
        blocks_removed = 0

        def _cr_touch(p):
            for i in range(3):
                if cr_min[i] is None or p[i] < cr_min[i]:
                    cr_min[i] = p[i]
                if cr_max[i] is None or p[i] > cr_max[i]:
                    cr_max[i] = p[i]

        def _cr_write(p, cell):
            nonlocal blocks_added
            blocks_added += 1
            _cr_touch(p)
            cr_types[(cell["form"], cell["mat"])] = \
                cr_types.get((cell["form"], cell["mat"]), 0) + 1

        def _cr_erase(p):
            nonlocal blocks_removed
            blocks_removed += 1
            _cr_touch(p)

        for step in ops:
            if not isinstance(step, dict):
                continue
            op = str(step.get("op") or "").strip().lower()
            if op == "note":        # let() emits these; inert
                continue
            try:
                if op in ("place", "set"):
                    p = _xyz(step.get("at"))
                    if not _inside(p):
                        raise ValueError(f"{p} is outside the {sx}x{sy}x{sz} canvas")
                    cell = _cell_from(step)
                    world["blocks"][_clean_key(*p)] = cell
                    _cr_write(p, cell)
                    changes += 1
                elif op in ("erase", "remove", "break"):
                    if step.get("from") or (step.get("at") and step.get("to")):
                        lo, hi = _range(step)
                        n = 0
                        for x in range(lo[0], hi[0] + 1):
                            for y in range(lo[1], hi[1] + 1):
                                for z in range(lo[2], hi[2] + 1):
                                    if world["blocks"].pop(_clean_key(x, y, z), None):
                                        n += 1
                                        _cr_erase((x, y, z))
                        changes += n
                        report.append(f"erase {lo}..{hi}: {n} block(s)")
                    else:
                        p = _xyz(step.get("at"))
                        if world["blocks"].pop(_clean_key(*p), None):
                            changes += 1
                            _cr_erase(p)
                elif op == "paint":
                    # Paint is the EXPLICIT retroactive change: it rewrites
                    # the material and/or the texture of blocks that are
                    # already there. tex=null strips the texture back to
                    # the flat colour.
                    mat = str(step.get("mat") or "").lower()
                    if mat and mat not in world["materials"]:
                        world["materials"][mat] = _clean_hex(step.get("color"))
                    tex = str(step.get("tex") or "").strip()[:48]
                    strip = step.get("tex") is None and ("tex" in step)
                    targets = []
                    if step.get("from") or (step.get("at") and step.get("to")):
                        lo, hi = _range(step)
                        for x in range(lo[0], hi[0] + 1):
                            for y in range(lo[1], hi[1] + 1):
                                for z in range(lo[2], hi[2] + 1):
                                    targets.append(_clean_key(x, y, z))
                    elif step.get("group"):
                        g = world["groups"].get(str(step.get("group")).lower())
                        if not g:
                            raise ValueError(f"no group called {step.get('group')!r}")
                        bx = g["box"]
                        for x in range(bx[0], bx[3] + 1):
                            for y in range(bx[1], bx[4] + 1):
                                for z in range(bx[2], bx[5] + 1):
                                    targets.append(_clean_key(x, y, z))
                    else:
                        targets.append(_clean_key(*_xyz(step.get("at"))))
                    n = 0
                    for key in targets:
                        c = world["blocks"].get(key)
                        if not c:
                            continue
                        if mat:
                            c["mat"] = mat
                        if tex:
                            c["tex"] = tex
                        elif strip:
                            c.pop("tex", None)
                        n += 1
                    changes += n
                    report.append(f"paint: {n} block(s)"
                                  + (f" -> {mat}" if mat else "")
                                  + (f" + tex {tex}" if tex else ""))
                elif op == "fill":
                    lo, hi = _range(step)
                    if not (_inside(lo) and _inside(hi)):
                        raise ValueError(f"fill {lo}..{hi} runs outside the canvas")
                    vol = (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1)
                    if vol > MAX_WORLD_CELLS:
                        raise ValueError(f"fill of {vol} cells is over the "
                                         f"{MAX_WORLD_CELLS}-block ceiling; split it "
                                         "into strips (from..to bands) or fill only "
                                         "where builds stand")
                    cell = _cell_from(step)
                    for x in range(lo[0], hi[0] + 1):
                        for y in range(lo[1], hi[1] + 1):
                            for z in range(lo[2], hi[2] + 1):
                                world["blocks"][_clean_key(x, y, z)] = dict(cell)
                                _cr_write((x, y, z), cell)
                    changes += vol
                    report.append(f"fill {lo}..{hi}: {vol} block(s)")
                elif op == "clear":
                    for key in list(world["blocks"].keys()):
                        try:
                            x, y, z = [int(float(p)) for p in key.split(",")]
                            _cr_erase((x, y, z))
                        except (TypeError, ValueError):
                            pass
                    n = len(world["blocks"])
                    world["blocks"] = {}
                    changes += n
                    report.append(f"cleared {n} block(s)")
                elif op == "asset":
                    # STRICT (2026.12.4-9): an exact id, an exact name or an
                    # explicit alias - or the paste fails with the fix in
                    # the message. No fuzzy fallback, no wildcard, never a
                    # random library asset, and the per-paste budget counts
                    # every placement so a loop cannot flood the scene.
                    nm = str(step.get("name") or step.get("asset") or "").strip()
                    pid = _resolve_asset(nm, step.get("id"))
                    assets_placed_now += 1
                    asset_counts[nm or pid] = asset_counts.get(nm or pid, 0) + 1
                    if assets_placed_now > asset_cap:
                        raise WorldAssetError(
                            f"this paste would place {assets_placed_now} "
                            f"asset(s) - over the {asset_cap}-asset budget. "
                            "Place them in batches, or set \"assetCap\" in "
                            "the document header deliberately")
                    at = _xyz(step.get("at") or [0, 0, 0])
                    entry = {"asset": pid,
                             "at": [float(at[0]), float(at[1]), float(at[2])],
                             "rotY": round(float(step.get("rotY") or 0), 1),
                             "scale": max(0.05, round(float(step.get("scale") or 1), 3))}
                    # anim: the clip the placed asset plays ("idle",
                    # "attack"...). animSpeed scales it.
                    anim = str(step.get("anim") or "").strip()[:48]
                    if anim:
                        entry["anim"] = anim
                    try:
                        spd = round(float(step.get("animSpeed") or 1), 2)
                        if 0.1 <= spd <= 4:
                            entry["animSpeed"] = spd
                    except (TypeError, ValueError):
                        pass
                    key = (pid, tuple(entry["at"]))
                    if key in placed:
                        placed[key].update(entry)
                    else:
                        placed[key] = entry
                    changes += 1
                    report.append(f"asset {nm} at {entry['at']}"
                                  + (f" playing {anim}" if anim else ""))
                elif op == "unasset":
                    nm = str(step.get("name") or step.get("asset") or "").strip()
                    pid = _resolve_asset(nm, step.get("id"))
                    before = len(placed)
                    placed = {k: v for k, v in placed.items()
                              if k[0] != pid and str(v.get("asset")) != nm}
                    if len(placed) == before:
                        raise ValueError(f"no placed asset called {nm!r}")
                    changes += before - len(placed)
                elif op == "sun":
                    # The light rig as an op: mid-build lighting changes a
                    # scene the way a fill changes terrain. Same fields as
                    # the top-level sun object.
                    for k in ("az", "el", "sky", "exposure"):
                        if k in step:
                            try:
                                world["sun"][k] = float(step[k])
                            except (TypeError, ValueError):
                                raise ValueError(f"sun {k}={step[k]!r} is not a number")
                    changes += 1
                    report.append(f"sun -> az {world['sun']['az']}, el {world['sun']['el']},"
                                  f" sky {world['sun']['sky']}, exposure {world['sun']['exposure']}")
                elif op == "light.set":
                    # The sun under its lighting name. Same fields as 'sun',
                    # kept as its own op so a lighting round reads as one.
                    for k in ("az", "el", "sky", "exposure"):
                        if k in step:
                            try:
                                world["sun"][k] = float(step[k])
                            except (TypeError, ValueError):
                                raise ValueError(f"light.set {k}={step[k]!r} is not a number")
                    changes += 1
                    report.append(f"light.set -> az {world['sun']['az']}, el {world['sun']['el']},"
                                  f" sky {world['sun']['sky']}, exposure {world['sun']['exposure']}")
                elif op in ("light.zone", "zone.light"):
                    # A LOCAL light: named, placed, coloured, with its own
                    # reach and animation. 'off' removes it. This is the
                    # light zone the operator AND the AI both control.
                    nm = str(step.get("name") or "").strip().lower().replace(" ", "_")[:32]
                    if not nm:
                        raise ValueError("light.zone needs a name")
                    zones = world["lighting"]["zones"]
                    off = str(step.get("off") or "").lower() in ("true", "1", "yes") \
                        or step.get("off") is True
                    if off:
                        before = len(zones)
                        world["lighting"]["zones"] = [z for z in zones if z["name"] != nm]
                        if len(world["lighting"]["zones"]) == before:
                            raise ValueError(f"no light zone called {nm!r} to remove")
                        changes += 1
                        report.append(f"light zone {nm} removed")
                    else:
                        at = step.get("at")
                        if not (isinstance(at, list) and len(at) == 3):
                            raise ValueError("light.zone needs at=[x, y, z]")
                        z = _clean_zone({"name": nm, "at": at,
                                         "radius": step.get("radius", 8),
                                         "color": step.get("color"),
                                         "intensity": step.get("intensity", 1.2),
                                         "anim": step.get("anim", "none"),
                                         "speed": step.get("speed", 1.0),
                                         "markerSize": step.get("markerSize"),
                                         "size": step.get("size")})
                        if not z:
                            raise ValueError("light.zone could not be parsed - "
                                             "name and at=[x,y,z] are required")
                        existed = [i for i, old in enumerate(zones) if old["name"] == nm]
                        if existed:
                            zones[existed[0]] = z
                        elif len(zones) >= MAX_LIGHT_ZONES:
                            raise ValueError(f"the world already carries "
                                             f"{MAX_LIGHT_ZONES} light zones")
                        else:
                            zones.append(z)
                        changes += 1
                        report.append(f"light zone {nm} at {z['at']} r={z['radius']}"
                                      + (f" {z['anim']}" if z["anim"] != "none" else ""))
                elif op in ("light.scenario", "world.scenario", "scenario"):
                    # Named combinations of sun + zones (+ what everything
                    # was playing, since 2026.12.4-8), switched like a game
                    # mode. save=true snapshots the CURRENT rig under the
                    # name; a bare name switches to it; off=true deletes
                    # the definition; clear=true deactivates.
                    nm = str(step.get("name") or "").strip().lower().replace(" ", "_")[:32]
                    if not nm:
                        raise ValueError("light.scenario needs a name")
                    scen = world["lighting"]["scenarios"]
                    off = str(step.get("off") or "").lower() in ("true", "1", "yes") \
                        or step.get("off") is True
                    if off:
                        if nm not in scen:
                            raise ValueError(f"no lighting scenario called {nm!r}")
                        del scen[nm]
                        if world["lighting"]["active"] == nm:
                            world["lighting"]["active"] = ""
                        changes += 1
                        report.append(f"lighting scenario {nm} removed")
                    elif step.get("clear"):
                        world["lighting"]["active"] = ""
                        changes += 1
                        report.append("lighting scenario cleared - zones stay as they are")
                    elif str(step.get("save") or "").lower() in ("true", "1", "yes") \
                            or step.get("save") is True:
                        # the LIVE placements, not the stale saved list
                        scen[nm] = self._snapshot_scenario(world, placed.values())
                        changes += 1
                        report.append(f"lighting scenario {nm} saved"
                                      + f" ({len(scen[nm]['zones'])} zone(s),"
                                      + f" {len(scen[nm].get('assetAnims') or {})} asset clip(s),"
                                      + f" {len(scen[nm].get('groupAnims') or {})} group anim(s))")
                    else:
                        if nm not in scen:
                            raise ValueError(f"no lighting scenario called {nm!r} - "
                                             "save one first (save=true). Defined: "
                                             + (", ".join(sorted(scen)) or "none yet"))
                        sc = scen[nm]
                        world["sun"].update(sc.get("sun") or {})
                        world["lighting"]["zones"] = [dict(z) for z in (sc.get("zones") or [])]
                        world["lighting"]["active"] = nm
                        self._apply_scenario_anims(world, sc, placed)
                        changes += 1
                        report.append(f"lighting scenario {nm} is live"
                                      + f" ({len(world['lighting']['zones'])} zone(s))")
                elif op == "texture":
                    # The EXPLICIT material-wide bind: every block of that
                    # material (existing and future) wears the texture.
                    # This is the only retroactive texture change there is.
                    mat = str(step.get("mat") or "").lower()
                    if not mat:
                        raise ValueError("texture op needs mat=<material>")
                    t = str(step.get("tex") or step.get("name") or "").strip()[:48]
                    if not t:
                        world["tex"].pop(mat, None)
                        n = sum(1 for c in world["blocks"].values() if c.get("mat") == mat)
                        for c in world["blocks"].values():
                            if c.get("mat") == mat:
                                c.pop("tex", None)
                        report.append(f"texture off {mat} ({n} block(s) back to flat colour)")
                    else:
                        world["tex"][mat] = t
                        n = 0
                        for c in world["blocks"].values():
                            if c.get("mat") == mat:
                                c["tex"] = t
                                n += 1
                        report.append(f"texture {mat} wears {t} ({n} existing block(s) repainted)")
                    changes += 1
                elif op in ("group", "tag"):
                    nm = str(step.get("name") or "").strip().lower().replace(" ", "_")[:32]
                    if not nm:
                        raise ValueError("group needs a name")
                    lo, hi = _range(step)
                    if not (_inside(lo) and _inside(hi)):
                        raise ValueError(f"group {nm} {lo}..{hi} runs outside the canvas")
                    world["groups"][nm] = {"box": lo + hi}
                    changes += 1
                    report.append(f"group {nm} = {lo}..{hi}")
                elif op in ("ungroup", "untag"):
                    nm = str(step.get("name") or "").strip().lower()
                    if nm not in world["groups"]:
                        raise ValueError(f"no group called {nm!r}")
                    del world["groups"][nm]
                    world["anims"].pop(nm, None)
                    changes += 1
                    report.append(f"group {nm} removed")
                elif op in ("anim", "animate"):
                    # Give a group its motion (or take it off with
                    # kind=none). The recipe per kind is fixed; the numbers
                    # are the AI's to tune.
                    nm = str(step.get("group") or step.get("name") or "").strip().lower()
                    if nm not in world["groups"]:
                        raise ValueError(f"no group called {nm!r} - declare it with a group op first")
                    kind = str(step.get("kind") or "none").strip().lower()
                    if kind in ("none", "off", "stop"):
                        world["anims"].pop(nm, None)
                        report.append(f"anim off {nm}")
                        changes += 1
                        continue
                    if kind not in WORLD_ANIM_KINDS:
                        raise ValueError("kind is one of " + ", ".join(WORLD_ANIM_KINDS))
                    a = {"kind": kind}
                    for p, dflt in WORLD_ANIM_KINDS[kind].items():
                        try:
                            a[p] = round(max(0.0, float(step.get(p, dflt))), 3)
                        except (TypeError, ValueError):
                            a[p] = dflt
                    world["anims"][nm] = a
                    changes += 1
                    report.append(f"anim {nm}: {kind} amp {a['amp']} speed {a['speed']}")
                elif op in WORLD_EVENT_KINDS:
                    # The transient layer: cues the viewport plays once.
                    # Validated, echoed back in out["events"], never saved.
                    ev = {"type": op,
                          "name": str(step.get("name") or step.get("sfx")
                                      or step.get("fx") or "")[:48],
                          "at": _xyz(step.get("at") or [0, 0, 0])}
                    if step.get("dir"):
                        try:
                            ev["dir"] = [round(float(p), 3)
                                         for p in (step["dir"] if isinstance(step["dir"], list)
                                                   else [0, 0, 1])[:3]]
                        except (TypeError, ValueError):
                            ev["dir"] = [0, 0, 1]
                    for k in ("speed", "scale", "strength", "life", "to", "from"):
                        if k in step:
                            ev[k] = step[k]
                    events.append(ev)
                    report.append(f"{op} cue '{ev['name']}' at {ev['at']}")
                else:
                    raise ValueError(f"unknown world op '{op}' - place, erase, fill,"
                                     " paint, clear, asset, unasset, sun, texture,"
                                     " group, ungroup, anim, light.set, light.zone,"
                                     " light.scenario, sfx, vfx, projectile,"
                                     " camera")
            except WorldAssetError:
                # FATAL (2026.12.4-9): an asset op that cannot name exactly
                # what it means fails the WHOLE paste - nothing is written.
                # Tolerating it is what let a runaway loop scatter a
                # half-resolved catalog across the world.
                raise
            except (TypeError, ValueError) as exc:
                report.append(f"SKIPPED {op or '?'}: {exc}")
        world["assets"] = list(placed.values())[:MAX_ASSETS]
        if len(world["blocks"]) > MAX_WORLD_CELLS:
            report.append(f"world clipped to {MAX_WORLD_CELLS} blocks")

        # ---- THE COMPILED PREVIEW CARD's NUMBERS (2026.12.4-8) ----------
        breakdown = [{"block": mat, "form": form, "count": c}
                    for (form, mat), c in
                    sorted(cr_types.items(), key=lambda kv: -kv[1])]
        shown = breakdown[:40]
        cr_warnings = []
        if blocks_added > WORLD_BLOCK_CAUTION:
            cr_warnings.append(
                f"{blocks_added} blocks would be written - over the "
                f"{WORLD_BLOCK_CAUTION}-block caution line. Meshing a batch "
                "this big can stall the viewport; confirm deliberately")
        if cr_undeclared:
            # The blocks will still place, but they will all wear the same
            # default grey the operator did not ask for - name that before
            # the apply, with the fix in the message.
            worst = max(cr_undeclared.items(), key=lambda kv: kv[1]["count"])
            cr_warnings.append(
                "undeclared material(s): " + ", ".join(
                    f"{m} x{u['count']} (renders default {u['color']})"
                    for m, u in sorted(cr_undeclared.items(),
                                       key=lambda kv: -kv[1]["count"])) +
                f" - declare them in the document's \"materials\" (or pass "
                f"\"color\" on the op) or {worst[1]['count']} block(s) will "
                "not look like the JSON meant them to")
        if assets_placed_now > MAX_ASSET_PLACEMENTS * 0.8 and assets_placed_now <= asset_cap:
            cr_warnings.append(
                f"{assets_placed_now} asset placement(s) - near the "
                f"{asset_cap}-asset per-paste budget")
        if has_control and len(ops) > 0.75 * MAX_EXPANSION:
            cr_warnings.append(
                f"loops expanded {len(raw_ops)} written ops into {len(ops)} - "
                "nearing the expansion ceiling; split the build into stages")
        if cr_min[0] is None:
            cr_bounds = None
        else:
            cr_bounds = {"min": [cr_min[0], cr_min[1], cr_min[2]],
                         "max": [cr_max[0], cr_max[1], cr_max[2]],
                         "size": [cr_max[0] - cr_min[0] + 1,
                                  cr_max[1] - cr_min[1] + 1,
                                  cr_max[2] - cr_min[2] + 1]}
        compile_report = {
            "rawOps": len(raw_ops or []),
            "expandedOps": len(ops or []),
            "blocksAdded": blocks_added,
            "blocksRemoved": blocks_removed,
            "netBlockDelta": blocks_added - blocks_removed,
            "uniqueBlockTypes": len(cr_types),
            "blockBreakdown": shown + (
                [{"block": f"(+{len(breakdown) - 40} more varieties)",
                  "form": "...", "count": sum(b["count"] for b in breakdown[40:])}]
                if len(breakdown) > 40 else []),
            "undeclaredMaterials": [
                {"mat": m, "count": u["count"], "color": u["color"]}
                for m, u in sorted(cr_undeclared.items(),
                                   key=lambda kv: -kv[1]["count"])],
            "assetsPlaced": assets_placed_now,
            "assetCap": asset_cap,
            "assetBreakdown": [{"asset": a, "count": c} for a, c in
                                sorted(asset_counts.items(), key=lambda kv: -kv[1])][:40],
            "worldBlocksAfter": len(world["blocks"]),
            "bounds": cr_bounds,
            "warnings": cr_warnings,
        }
        if compile_report["blocksAdded"] or compile_report["assetsPlaced"]:
            report.append(
                f"compiled: {blocks_added} block(s) written, "
                f"{blocks_removed} removed, {len(cr_types)} variety(ies), "
                f"{assets_placed_now} asset(s) placed")

        out = {"ok": True, "id": wid, "name": name, "world": world,
               "changes": changes, "report": report,
               "events": events,
               "compileReport": compile_report,
               "worlds": self.list_worlds()}
        if apply:
            saved = self.save_world({"id": wid, "name": name, "world": world})
            out["id"] = saved["id"]
            out["worlds"] = saved["worlds"]
        return out

    # ------------------------------------------------------------------
    # FULL SCENARIO SNAPSHOTS (2026.12.4-8)
    # ------------------------------------------------------------------
    def _snapshot_scenario(self, world: dict, assets=None) -> dict:
        """A scenario's full memory: the sun, every zone, AND what everything
        was playing - the clip each placed asset runs, the motion each block
        group has. Switching back restores the whole rig, not just lights.

        `assets` is the LIVE placement state while an ops document is
        mid-apply (world["assets"] is only written at the end); a caller
        outside an apply passes nothing and the saved state is read.
        """
        live = assets if assets is not None else (world.get("assets") or [])
        asset_anims = {}
        for a in live:
            anim = str(a.get("anim") or "").strip()
            if not anim:
                continue
            key = f"{a.get('asset')}@{a.get('at')}"
            ent = {"anim": anim[:48]}
            spd = a.get("animSpeed")
            if spd:
                ent["animSpeed"] = spd
            asset_anims[key] = ent
        return {
            "sun": {**world["sun"]},
            "zones": [dict(z) for z in world["lighting"]["zones"]],
            "assetAnims": asset_anims,
            "groupAnims": {k: dict(v) for k, v in (world.get("anims") or {}).items()},
        }

    def _apply_scenario_anims(self, world: dict, sc: dict, placed=None) -> None:
        """Put a scenario's remembered motion back: each placed asset plays
        its remembered clip, each group its remembered kind. A snapshot made
        before the fields existed simply carries none. `placed` is the live
        placement dict during an apply; without it the saved list is used.
        """
        aa = sc.get("assetAnims") or {}
        if isinstance(aa, dict) and aa:
            live = (placed.values() if placed is not None
                    else (world.get("assets") or []))
            for a in live:
                key = f"{a.get('asset')}@{a.get('at')}"
                ent = aa.get(key)
                if not isinstance(ent, dict):
                    continue
                anim = str(ent.get("anim") or "").strip()[:48]
                if anim:
                    a["anim"] = anim
                elif "anim" in a:
                    del a["anim"]
                spd = ent.get("animSpeed")
                if spd and 0.1 <= float(spd or 0) <= 4:
                    a["animSpeed"] = spd
                elif "animSpeed" in a:
                    del a["animSpeed"]
        ga = sc.get("groupAnims") or {}
        if isinstance(ga, dict):
            world["anims"] = {k: dict(v) for k, v in ga.items()
                              if isinstance(v, dict) and v.get("kind")}

    # ------------------------------------------------------------------
    # world.validate - the read-only layout audit (2026.12.4-8)
    # ------------------------------------------------------------------
    def validate_world(self, payload: dict) -> dict:
        """World-space AABBs for every placed asset and block group, then
        the audit an AI can self-verify a World Mode layout with:

          - overlaps      two AABBs intersect (asset x asset, asset x group,
                          group x group) - a tower grown through a tree;
          - floating      an asset standing at y>0 with nothing under its
                          footprint (no block, no other asset) - a hanging
                          prop nobody will ever see the seam of;
          - outOfBounds   an AABB outside the canvas.

        Read-only: nothing is loaded, moved or saved.
        """
        name = str((payload or {}).get("world") or (payload or {}).get("name")
                   or "").strip()
        if not name:
            raise ValueError("world.validate needs the world name")
        try:
            existing = self.load_world({"name": name})
        except ValueError as exc:
            raise ValueError(f"no world called {name!r} - validate an "
                             "existing world") from exc
        world = self._normalize_world((existing or {}).get("world")
                                      or self._blank_world(name))
        sx, sy, sz = world["size"]
        blocks = world["blocks"]

        # Every asset's head bounds ("WxHxD px" -> vox, 1 vox = 1 block).
        heads = {}
        try:
            boot = self.get_bootstrap_state() or {}
            for pid, p in (boot.get("projects") or {}).items():
                head = next((c for c in (p.get("commits") or [])
                             if c.get("id") == p.get("headCommitId")), None)
                if head:
                    heads[pid] = head
        except Exception:
            heads = {}
        idx = self._project_index()

        def _dims(pid):
            h = heads.get(pid) or {}
            m = re.match(r"\s*([0-9.]+)\s*x\s*([0-9.]+)\s*x\s*([0-9.]+)",
                         str(h.get("bounds") or ""))
            if not m:
                return None
            try:
                return [max(1.0, float(m.group(i + 1))) for i in range(3)]
            except (TypeError, ValueError):
                return None

        def _aabb_asset(a):
            """The axis-aligned box a placed asset occupies in world space:
            its corner at `at`, its size scaled, its footprint spun by rotY
            (height is untouched by a yaw)."""
            dims = _dims(str(a.get("asset")))
            if not dims:
                return None
            s = float(a.get("scale") or 1)
            w, h, d = dims[0] * s, dims[1] * s, dims[2] * s
            x, y, z = [float(p) for p in a.get("at") or [0, 0, 0]]
            import math
            ry = math.radians(float(a.get("rotY") or 0))
            cw, cd = abs(w * math.cos(ry)) + abs(d * math.sin(ry)), \
                abs(w * math.sin(ry)) + abs(d * math.cos(ry))
            return [x, y, z, x + cw, y + h, z + cd]

        boxes = []          # {who, kind, box}
        for a in (world.get("assets") or []):
            b = _aabb_asset(a)
            if not b:
                continue
            boxes.append({"who": f"asset {idx.get(a.get('asset'), {}).get('name', a.get('asset'))}"
                          f" at {a.get('at')}", "kind": "asset", "box": b,
                          "name": str(idx.get(a.get("asset"), {})
                                      .get("name", a.get("asset"))),
                          "at": list(a.get("at") or [0, 0, 0])})
        for gnm, g in (world.get("groups") or {}).items():
            boxes.append({"who": f"group {gnm}", "kind": "group", "box": list(g["box"]),
                         "name": gnm, "at": list(g["box"][:3])})

        issues = []

        def _hit(b1, b2):
            return not (b1[3] < b2[0] or b2[3] < b1[0]
                        or b1[4] < b2[1] or b2[4] < b1[1]
                        or b1[5] < b2[2] or b2[5] < b1[2])

        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                if _hit(boxes[i]["box"], boxes[j]["box"]):
                    a, b = boxes[i], boxes[j]
                    issues.append({
                        "kind": "overlap", "severity": "warn",
                        "who": f"{a['who']} x {b['who']}",
                        "detail": f"{a['who']} intersects {b['who']} - "
                                  "one of them needs moving"})

        for b in boxes:
            if b["kind"] != "asset":
                continue
            x0, y0, z0, x1, y1, z1 = b["box"]
            if x0 < 0 or z0 < 0 or x1 > sx or z1 > sz or y1 > sy:
                issues.append({
                    "kind": "outOfBounds", "severity": "error",
                    "who": b["who"],
                    "detail": f"runs outside the {sx}x{sy}x{sz} canvas "
                              f"(reaches [{x1:.0f}, {y1:.0f}, {z1:.0f}])"})
            if y0 > 0.5:
                # Floating: nothing under the footprint - no block at the
                # base ring, no other asset box beneath it.
                supported = False
                for xi in range(max(0, int(x0)), min(sx, int(x1) + 1), 2):
                    for zi in range(max(0, int(z0)), min(sz, int(z1) + 1), 2):
                        if blocks.get(_clean_key(xi, int(y0) - 1, zi)):
                            supported = True
                            break
                    if supported:
                        break
                if not supported:
                    for other in boxes:
                        if other is b or other["kind"] != "asset":
                            continue
                        ob = other["box"]
                        if ob[4] <= y0 + 0.01 and _hit([b["box"][0], -1e9, b["box"][2],
                                                        b["box"][3], 1e9, b["box"][5]],
                                                       ob):
                            supported = True
                            break
                if not supported:
                    issues.append({
                        "kind": "floating", "severity": "warn",
                        "who": b["who"],
                        "detail": f"stands at y={b['at'][1]} with nothing "
                                  "under its footprint - a floating prop"})

        # Light zones out of bounds (2026.12.6-5): a zone may be PLACED
        # outside the canvas on purpose (a lamp beyond the border still
        # lights the edge), but an invalid persisted position must be
        # NAMED, not silently rendered nowhere - the live 'untitled
        # world' carried lamp1 at z=-126 under a documented 0..size-1
        # range and nothing ever said so. The diagnostic carries the
        # exact repair op; nothing is moved or deleted by validation.
        for z in (world.get("lighting") or {}).get("zones") or []:
            zx, zy, zz = z.get("at") or [0, 0, 0]
            if not (0 <= float(zx) <= sx and 0 <= float(zy) <= sy
                    and 0 <= float(zz) <= sz):
                zname = str(z.get("name") or "")
                repair = ('{"op":"light.zone","name":"' + zname
                          + '","at":[in-bounds]} (re-place it inside the '
                          'canvas) or off=true (remove it)')
                issues.append({
                    "kind": "zoneOutOfBounds", "severity": "warn",
                    "who": f"light zone {zname} at {z.get('at')}",
                    "detail": f"light zone {zname} sits at "
                              f"{z.get('at')} - outside the {sx}x{sy}x{sz} "
                              "canvas. It still lights the border from out "
                              "there; if that is not intended, repair with "
                              + repair})

        counts = {}
        for i in issues:
            counts[i["kind"]] = counts.get(i["kind"], 0) + 1
        return {
            "ok": True, "world": name,
            "boxes": [{"who": b["who"], "kind": b["kind"],
                       "min": b["box"][:3], "max": b["box"][3:6]}
                      for b in boxes],
            "issues": issues,
            "counts": counts,
            "summary": (f"{len(boxes)} box(es) audited - "
                       + (", ".join(f"{v} {k}" for k, v in counts.items())
                          if counts else "no overlaps, nothing floating, all in bounds")),
        }
