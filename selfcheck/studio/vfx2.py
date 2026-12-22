"""VFX/SFX v2 - strata.vfx.v2 / strata.sfx.v2 (2026.12.19-4).

The redesign the operator specced, verbatim in its intent: the v1 bank
is a recipe book with excellent telemetry but no time axis, no ranges,
no forces, no causality, no renderer control and no budgets. v2 adds
exactly those six, in the vocabulary professional FX animators already
think in (Niagara modules, VFX Graph contexts, Wwise/FMOD routing),
without throwing away the v1 decisions that were right - named effects
as a cross-asset contract, compile-time telemetry, showcase-on-the-rig.

WHAT PARSES HERE (v2 statements only; v1 statements in the same bank
still parse through the v1 parsers, unchanged - additive, never a
rewrite, so a shipped v1 bank compiles byte-identically):

  vfxbank / soundbank documents may now carry:
    track <id> [scalar|color|vec] [defaultEase=<ease>]   + key t= v= [ease=]
    effect <id> [loop] [dur=s] [seed=n] [budget=n] [lod0/1/2=m] [cull=m]
              [opacity=0..1] [thickness=n]     (header defaults for every emit)
      emit <shape> rate=<n/s> over=<t0>..<t1> [curve=<track>]
      emit <shape> count=<n> at=<t>          burst=<n>@<t> [n@t ...]
      spawn speed=.. dir=cone=<deg>|sphere|+Z|-Z|(x,y,z) size=.. life=..
            spin=.. mass=.. alpha0=.. seedJitter=..     (a..b ranges everywhere)
            opacity=0.85  thickness=2.5                 (2026.12.21-1: the
                  plain-words controls - opacity = how solid every particle
                  draws (alpha0's alias, 1 = solid), thickness = how meaty
                  (a size multiplier; ribbons/beams/bolts read it as width))
      age size=<curve> alpha=<curve> color=<ramp> spin=<curve> drag=<curve>
           gravityScale=<curve> emissive=<curve> width=<curve>
      field gravity=(x,y,z) drag=.. wind=(x,y,z)
            turbulence strength=.. scale=.. speed=.. [curl=true]
            vortex axis=(x,y,z) strength=.. radius=..
            attract at=<socket> strength=.. falloff=inv2|lin|exp
            collide surface=ground bounce=.. friction=.. [kill=true]
            buoyancy=..
      render kind=billboard|oriented|velocity|mesh|ribbon|beam|bolt|flipbook
             |light|decal|distortion|fog    blend=add|alpha|premul
             soft=.. fresnel=.. hdr=.. uvscroll=(u,v) flipbook=<c,r,fps>
             tess=.. widthOverLength=<curve> noise=(a,s,speed)
             orient=billboard|velocity|axis=(x,y,z)|spin   sheet=<png>
      light color=<#|track:> intensity=<v|track:> radius=<v|track:>
            flicker=<hz,amp> [shadows=false]
      at <t> fire <effect> [at=<socket|bone|(x,y,z)] [scale=v] [seed=n]
      on birth|death|collide fire <effect> [inherit=vel|color|size]
    cue <id> [dur=s] [loop] [gain=v] [pitch=ratio|st] [variance=p,g,d]
        [bus=master|combat|ambient|ui|water] [duck=<amt,dur>]
        [reverb=<0..1>] [distance=<min,max,curve>] [occlude=true]
        [doppler=<0..1>] [priority=<0..1>] [maxVoices=<n>] [seed=n]
      layer <lid> at=<s> [gain] [pitch] [pan=<-1..1|track:>]
        osc wave=sine|square|saw|triangle|noise:white|pink|brown
            freq=<hz> [freq2=<hz>] [sweep=exp|lin] [detune=<c>] [unison=<2..8>]
        env a=<s> h=<s> d=<s> s=<0..1> r=<s>   [aCurve|hCurve|dCurve|rCurve=<ease>]
        filter type=low|high|band|notch cutoff=<hz|track:> q=<v|track:>
        lfo <lid2> wave=.. rate=<hz> depth=<v> phase=<deg> target=freq|gain|cutoff|pan|pitch
        sample=<wav> [start=<s>] [rate=<v>] [loop=true]
      mod <src> -> <dst> amount=<v|track:> [curve=<curve>]
      at <t> <action>   # stop | pitchbend=<st> | sweep=<hz> | duckOther=<amt,dur> | fire=<cue>

THE TWO HARD GATES the operator put above everything else:
  FLIPBOOK first among renderers (one quad for real fire/smoke) and
  COMPILE-TIME PEAK-PARTICLE PREDICTION (the kit-buffer lesson: the
  524,288-float kit buffer was 57.8x oversubscribed and broke silently;
  the compiler, not the runtime, is the only gate that can refuse).
Over budget is an ERROR here. Same seed must reproduce the same
filmstrip and the same predicted peak - determinism is measured, not
promised.
"""

from __future__ import annotations

import math
import re

from studio import fx2_eval as EV
from studio.errors import row as _row, SYSTEM, SYNTAX

_V2_HEADS = ("effect", "cue", "track")
_V2_SUB_VFX = ("emit", "spawn", "age", "field", "render", "light", "at", "on")
_V2_SUB_SFX = ("layer", "mod", "env", "filter", "osc", "sample", "at")

RENDER_KINDS = ("billboard", "oriented", "velocity", "mesh", "ribbon", "beam",
                "bolt", "flipbook", "light", "decal", "distortion", "fog")
SHAPES = ("point", "sphere", "box", "cone", "ring", "surface", "mesh")
BUSES = ("master", "combat", "ambient", "ui", "water")
LFO_WAVES = ("sine", "tri", "triangle", "square", "saw")
NOISE_COLOURS = ("white", "pink", "brown")

_KV_RE = re.compile(r"([a-zA-Z_][a-zA-Z_0-9]*)\s*=\s*(\"[^\"]*\"|'[^']*'|\([^\)]*\)|[^\s]+)")


# (2026.12.20-7) THE PARENTHESIS-AWARE LEXER. The old _KV_RE had one fatal
# flaw: its value alternatives only matched a parenthesized group when the
# value STARTED with '(' - so `size=curve=(0:0.4@back_out, 0.35:1.25@smooth,
# 1:0.0@ease_in)` matched only up to the FIRST SPACE inside the parens
# (`curve=(0:0.4@back_out,`), and every curve/ramp with internal spaces died
# as "bad stop". That single regex produced 97 of the real bank's 98
# errors (63 CURVE + 34 RAMP). The lexer walks the line with paren depth,
# so a value keeps its internal spaces; chained equals ride whole
# (`dir=cone=55` is the key `dir` with the value `cone=55`), quotes are
# honoured, and the token ORDER is preserved (a `field` line carries
# several clauses whose duplicate `strength=` keys must stay distinct).
_BRACKET_OPEN = "(["
_BRACKET_CLOSE = ")]"


def _lex_params(rest: str) -> list:
    """One statement tail -> a flat, ORDERED token stream.

    Tokens: ("kv", key, value) and ("bare", word). Order is exactly as
    written, so a multi-clause `field` line can be walked clause by clause;
    kv duplicates are PRESERVED (never overwritten). Values may carry
    internal spaces inside balanced parens (`curve=(0:1, 0.5:2@smooth)`),
    chained equals ride whole (`dir=cone=55`), quotes are honoured.
    """
    s = rest or ""
    n = len(s)
    i = 0
    toks = []
    while i < n:
        c = s[i]
        if c.isspace():
            i += 1
            continue
        if c in _BRACKET_OPEN:
            depth, j = 1, i + 1
            while j < n and depth:
                if s[j] in _BRACKET_OPEN:
                    depth += 1
                elif s[j] in _BRACKET_CLOSE:
                    depth -= 1
                j += 1
            toks.append(("bare", s[i:j], ""))
            i = j
            continue
        if c in ('"', "'"):
            j = s.find(c, i + 1)
            j = n if j == -1 else j
            toks.append(("bare", s[i + 1:j].strip(), ""))
            i = j + 1
            continue
        # a word: runs to the next TOP-LEVEL whitespace, so parens with
        # internal spaces stay inside the word (paren depth tracked)
        depth, j = 0, i
        while j < n:
            ch = s[j]
            if ch in _BRACKET_OPEN:
                depth += 1
            elif ch in _BRACKET_CLOSE and depth:
                depth -= 1
            elif ch.isspace() and depth == 0:
                break
            j += 1
        word = s[i:j]
        i = j
        if not word:
            continue
        if "=" in word:
            key, _, val = word.partition("=")
            if key:
                toks.append(("kv", key, val))
            else:                     # a stray '=x' rides as a bare
                toks.append(("bare", word, ""))
        else:
            toks.append(("bare", word, ""))
    return toks


class Params:
    """The ordered param view of one statement tail."""

    __slots__ = ("toks",)

    def __init__(self, rest):
        self.toks = _lex_params(rest)

    @property
    def kvs(self):
        return [(t[1], t[2]) for t in self.toks if t[0] == "kv"]

    @property
    def bares(self):
        return [t[1] for t in self.toks if t[0] == "bare"]

    def get(self, key, default=None):
        for t in self.toks:
            if t[0] == "kv" and t[1] == key:
                return t[2]
        return default

    def has(self, key):
        return any(t[0] == "kv" and t[1] == key for t in self.toks)

    def keys(self):
        return [t[1] for t in self.toks if t[0] == "kv"]

    def bare(self, idx, default=None):
        b = self.bares
        return b[idx] if idx < len(b) else default


def _kwargs(rest: str) -> dict:
    """The ordered params as a plain dict - callers that only read UNIQUE
    keys. A duplicate key keeps the FIRST occurrence here (the multi-clause
    `field` line reads its clauses through the flat token stream, never
    through this)."""
    out = {}
    for t in _lex_params(rest):
        if t[0] == "kv":
            out.setdefault(t[1], t[2])
    return out


def _tok(v):
    return str(v or "").strip().strip("\"'")


def _num(v, default=None):
    try:
        return float(v)
    except Exception:
        return default


def _num_or_none(v):
    try:
        return float(v)
    except Exception:
        return None


def _num_pair(v):
    """'40..80' or 'a..b' as a tuple; a scalar stays a scalar."""
    t = _tok(v)
    if ".." in t:
        parts = t.split("..", 1)
        a, b = _num_or_none(parts[0]), _num_or_none(parts[1])
        if a is not None and b is not None:
            return (a, b) if a != b else a
    n = _num_or_none(t)
    if n is not None:
        return n
    return None


def _vec3(v, default=(0.0, 0.0, 0.0)):
    nums = re.findall(r"-?\d+(?:\.\d+)?", str(v or ""))
    if len(nums) >= 3:
        return tuple(float(x) for x in nums[:3])
    return default


def _is_vec(v):
    nums = re.findall(r"-?\d+(?:\.\d+)?", str(v or ""))
    return len(nums) >= 3


def _truthy(v):
    return _tok(v).lower() in ("true", "yes", "1", "on")


def _split_top_commas(s):
    """Split on ',' ONLY at bracket depth 0 - (2026.12.20-10) THE
    COMMA-AWARE CURVE SPLIT. `@bez(0.16,1.0,0.3,1.0)` is ONE ease token
    whose own commas live inside its brackets; the old bare split(",")
    tore it into `bez(0.16` and reported "unknown ease 'bez(0.16'" - the
    evaluator has solved bez(x1,y1,x2,y2) since the start, and the parser
    was the only thing refusing it. Vec-valued stops `(x,y,z)` ride the
    same rail."""
    out, depth, cur = [], 0, []
    for ch in s:
        if ch in _BRACKET_OPEN:
            depth += 1
        elif ch in _BRACKET_CLOSE and depth:
            depth -= 1
        if ch == "," and depth == 0:
            out.append("".join(cur))
            cur = []
        else:
            cur.append(ch)
    if cur or out:
        out.append("".join(cur))
    return out


# (2026.12.20-10) THE CANONICAL EASE SET - ONE STRING, EVERY ERROR, every
# manual. The old errors printed EASE_NAMES[:8] + "...", which truncated
# away `smooth`/`step` and made the list and the fix-hint below it look
# like two different grammars (the operator's audit: known: shows
# back_in... while fix: says @out_back). Both spellings ARE canonical -
# the long and short aliases below - and every error now says so.
_EASE_HELP = ("linear smooth step bounce ease_in ease_out ease_in_out "
              "back_in back_out elastic_in elastic_out in_out_back "
              "(short aliases in out in_out in_back out_back in_elastic "
              "out_elastic) and bez(x1,y1,x2,y2)")


def parse_curve(text, color=False):
    """curve=(0:1.0@out_back, 0.35:1.4@smooth, 1:0.0@in)  /  ramps of hexes.
    Returns (keys, error). Keys are [(t, value, ease)] - baked into a
    Track by the caller. Unknown eases are ERRORS here, naming the line:
    no silent linear fallback in v2. Eases may carry brackets and spaces -
    bez(x1,y1,x2,y2) is supported (fx2_eval.bez) and stays ONE token."""
    t = _tok(text)
    t = re.sub(r"^curve=|^ramp=", "", t)
    if t.startswith("(") and t.endswith(")"):
        t = t[1:-1]
    stops, bad_ease, bad_val = [], None, None
    for part in _split_top_commas(t):
        part = part.strip()
        if not part:
            continue
        # the ease tail may itself hold brackets and spaces: @bez(0.16, 1.0, 0.3, 1.0)
        m = re.match(r"^([0-9.]+)\s*:\s*([^@]+?)\s*(?:@\s*(.+?))?\s*$", part)
        if not m:
            bad_val = bad_val or part
            continue
        pos = _num_or_none(m.group(1))
        val_raw = m.group(2).strip()
        ease = m.group(3)
        if color:
            if not re.match(r"^#?[0-9a-fA-F]{6}$", val_raw):
                bad_val = bad_val or val_raw
                continue
            val = "#" + val_raw.lstrip("#").lower()
        else:
            val = _num_or_none(val_raw)
            if val is None and not _is_vec(val_raw):
                bad_val = bad_val or val_raw
                continue
            if val is None:
                val = _vec3(val_raw)
        if pos is None:
            bad_val = bad_val or part
            continue
        if ease and EV.ease_fn(ease) is None:
            bad_ease = bad_ease or ease
            continue
        stops.append((pos, val, ease or ""))
    if bad_ease:
        return None, f"unknown ease '{bad_ease}' - known: {_EASE_HELP}"
    if bad_val or not stops:
        return None, (f"bad stop '{bad_val}'" if bad_val else "no stops")
    if len(stops) < 2:
        return None, "a curve needs at least 2 stops"
    stops.sort(key=lambda s: s[0])
    if stops[0][0] > 0.0 or stops[-1][0] < 1.0:
        return None, "stops must span 0..1 (normalized particle age)"
    return stops, None


def _parse_shape(head, rest, doc, ln):
    """emit's first token: point | sphere=<r> | box=<w,h,d> | cone=<deg,depth>
    | ring=<r> | surface=<bone|socket> | mesh=<bone|socket>."""
    shape = head.lower()
    if shape in SHAPES:
        return {"shape": shape}
    return None


class BankDocV2:
    """The v2 bank: the v1 surface (name/fx/sfx/showcase/groups/notes...) so
    every existing consumer reads it unchanged, plus the v2 surface
    (effects/cues/tracks) and the analysis the compile report carries."""

    def __init__(self, name=""):
        self.name = name
        self.fx = {}
        self.sfx = {}
        self.notes = []
        self.errors = []
        self.warnings = []
        self.lines = []
        self.example = ""
        self.showcase = {}
        self.groups = {}
        self.effects = {}          # v2 effect specs (id -> dict)
        self.cues = {}             # v2 cue specs (id -> dict)
        self.tracks = {}           # id -> Track
        self.system_errors = []
        self.system_warnings = []
        self.analysis = {"vfx": {}, "sfx": {}}


def has_v2_statements(body: str) -> bool:
    """Does this bank carry v2 statements? Routing only - never a judgement."""
    for raw in (body or "").splitlines():
        line = raw.strip()
        if not line or line.startswith(("#", "//")):
            continue
        head = line.split()[0].lower()
        if head in _V2_HEADS:
            return True
        if head == "vfxbank":
            m = re.match(r"^vfxbank\s+\S+\s+.*\bformat=v2\b", line, re.I)
            if m:
                return True
    return False


def _err(doc, ln, msg, fix, code):
    doc.errors.append([SYNTAX, ln, msg, fix, code])


def _warn(doc, ln, msg, fix, code):
    doc.warnings.append(["warn", ln, msg, fix, code])


# ======================================================================
# THE V2 VFX PASS - effect blocks
# ======================================================================

def _lift_v1_fx(fdef):
    """A v1 FXDef as a v2 effect spec, for ONE analysis path over both
    generations (§6 migration mapping: count= -> emit point count= at=0;
    ramp=/size_curve= -> age color=/size=; the rest carries its meaning)."""
    from designbridge import fx_resolved
    r = fx_resolved(fdef)
    life = r.get("life", 0.4) or 0.4
    eff = {
        "name": fdef.name, "v1": True, "kind": r.get("kind"),
        "dur": life, "seed": 0, "budget": None, "cull": None,
        "emits": [{
            "shape": "point", "over": (0.0, 0.0), "rate": 0,
            "bursts": [(0.0, int(r.get("count", 1) or 1))],
            "life": float(life), "speed": r.get("speed", 0) or 0,
        }],
        "age": {},
        "field": {},
        "render": {"kind": "billboard"},
        "light": None,
        "at_fires": [], "on_fires": [],
    }
    if r.get("ramp"):
        eff["age"]["color"] = r["ramp"]
    if r.get("size_curve"):
        eff["age"]["size"] = r["size_curve"]
    f = {}
    g = r.get("gravity")
    if g:
        f["gravity"] = (0.0, -float(g), 0.0)
    if r.get("drag"):
        f["drag"] = float(r["drag"])
    if r.get("up"):
        f["buoyancy"] = float(r["up"]) * 0.3
    if f:
        eff["field"] = f
    return eff


def _lift_v1_group(gname, layers):
    """A v1 compound group as a v2 effect: each layer is a burst at its
    delay - the §6 mapping for group delay= -> scheduled fire."""
    emits = []
    for l in layers:
        from designbridge import fx_resolved
        r = fx_resolved(l)
        emits.append({
            "shape": "point", "over": (0.0, 0.0), "rate": 0,
            "bursts": [(float(r.get("delay", 0.0) or 0.0), int(r.get("count", 1) or 1))],
            "life": float(r.get("life", 0.3) or 0.3), "speed": r.get("speed", 0) or 0,
        })
    total = max((e["bursts"][0][0] + e["life"] for e in emits), default=0.5)
    return {"name": gname, "v1": True, "kind": "group", "dur": total,
            "seed": 0, "budget": None, "cull": None,
            "emits": emits, "age": {}, "field": {},
            "render": {"kind": "billboard"}, "light": None,
            "at_fires": [], "on_fires": []}


def _parse_effect_block(doc, lines, start_idx):
    """One `effect <id> [flags]` block: sub-statements until the next
    top-level statement. Returns (spec, next_idx)."""
    header = lines[start_idx]
    ln = start_idx + 1
    m = re.match(r"^effect\s+([A-Za-z0-9_\-]+)\s*(.*)$", header.strip())
    if not m:
        _err(doc, ln, "effect needs an id", "effect maul_ground_impact dur=1.1", "NAME")
        return None, start_idx + 1
    eid = m.group(1)
    if eid in doc.effects or eid in doc.fx:
        _err(doc, ln, f"effect '{eid}' already defined", "use a different name", "DUP")
        return None, start_idx + 1
    kw = _kwargs(m.group(2))
    spec = {"name": eid, "v1": False, "dur": _num(kw.get("dur"), 1.0),
            "seed": int(_num(kw.get("seed"), 0) or 0),
            "budget": int(_num(kw.get("budget"), 0) or 0) or None,
            "cull": _num(kw.get("cull"), 0) or None,
            "loop": _truthy(kw.get("loop", "false")),
            "lod": [_num(kw.get("lod0"), 1.0) or 1.0,
                    _num(kw.get("lod1"), 0.6) or 0.6,
                    _num(kw.get("lod2"), 0.3) or 0.3],
            "emits": [], "age": {}, "field": {}, "render": {},
            "light": None, "at_fires": [], "on_fires": []}
    # (2026.12.21-1) OPACITY + THICKNESS, THE PLAIN-WORDS CONTROLS. The
    # operator's ask, verbatim: "the ai can play with the opacity and
    # shit and like the thickness and other aspects of a visual
    # effect". opacity= (0..1, a..b ranges allowed) is how SOLID every
    # particle draws - the plain-words name of alpha0; thickness= (>0)
    # is how MEATY they are - a size multiplier on billboards and the
    # line width knob on ribbons/beams/bolts. Set on the effect header
    # they are the default for every emit whose spawn does not name its
    # own, so ONE number de-ghosts a whole bank.
    eff_defaults = {}
    _pair = lambda v: (v, v) if not isinstance(v, (list, tuple)) else (v[0], v[1])
    for k, lo, hi in (("opacity", 0.0, 1.0), ("thickness", 0.05, 8.0)):
        if k in kw:
            v = _num_pair(kw[k])
            if v is None:
                _err(doc, ln, f"effect {k}={kw[k]} is not a number or a..b range",
                     f"effect {eid} {k}=0.85", "NUM")
            else:
                v = _pair(v)
                v = (max(lo, min(hi, v[0])), max(lo, min(hi, v[1])))
                eff_defaults[k] = v
    if eff_defaults:
        spec["defaults"] = eff_defaults
    for k in kw:
        if k in ("dur", "seed", "budget", "cull", "loop", "lod0", "lod1", "lod2",
                 "opacity", "thickness"):
            continue
        _warn(doc, ln, f"effect '{eid}' ignores unknown flag '{k}'",
              "known: loop dur seed budget cull lod0 lod1 lod2 opacity thickness", "PARAM")
    i = start_idx + 1
    n = len(lines)
    cur_track = None
    while i < n:
        raw = lines[i].strip()
        ln = i + 1
        if not raw or raw.startswith(("#", "//")):
            i += 1
            continue
        head = _head_of(raw)
        rest = raw[len(head):].strip() if head else raw
        if head in _V2_HEADS or head in ("vfxbank", "vfx", "fx", "soundbank", "sfx",
                                         "showcase", "note", "group", "layer", "example"):
            break
        low = head
        cur = spec.get("_cur_stmt") or ""
        if cur == "age" and low in _AGE_CONT:
            _parse_age(doc, spec, raw, ln)
        elif cur == "field" and low in _FIELD_CONT:
            # the whole line rides along: `collide surface=ground ...` names
            # its own kind as the first bare word
            _parse_field(doc, spec, raw, ln)
        elif cur == "spawn" and low in _SPAWN_CONT:
            _parse_spawn(doc, spec, raw, ln)
        elif cur == "light" and low in _LIGHT_CONT:
            _parse_light(doc, spec, raw, ln)
        elif cur == "render" and low in _RENDER_CONT:
            _parse_render(doc, spec, raw, ln)
        elif head == "track":
            cur_track = _open_track(doc, rest, ln)
        elif head == "key" and cur_track is not None:
            _add_track_key(doc, cur_track, rest, ln)
        elif head == "emit":
            spec["_cur_stmt"] = ""
            _parse_emit(doc, spec, rest, ln)
        elif head == "spawn":
            spec["_cur_stmt"] = "spawn"
            _parse_spawn(doc, spec, rest, ln)
        elif head == "age":
            spec["_cur_stmt"] = "age"
            _parse_age(doc, spec, rest, ln)
        elif head == "field":
            spec["_cur_stmt"] = "field"
            _parse_field(doc, spec, rest, ln)
        elif head == "render":
            spec["_cur_stmt"] = "render"
            _parse_render(doc, spec, rest, ln)
        elif head == "light":
            spec["_cur_stmt"] = "light"
            _parse_light(doc, spec, rest, ln)
        elif head == "at":
            spec["_cur_stmt"] = ""
            _parse_at(doc, spec, rest, ln)
        elif head == "on":
            spec["_cur_stmt"] = ""
            _parse_on(doc, spec, rest, ln)
        else:
            spec["_cur_stmt"] = ""
            _err(doc, ln, f"'{head}' is not an effect statement",
                  "emit spawn age field render light at on", "GRAMMAR")
        i += 1
    # (2026.12.21-1) THE HEADER DEFAULTS LAND LAST: an explicit spawn
    # opacity=/thickness= (or alpha0=/size=) wins, the effect header
    # fills the rest - the same precedence every other default in this
    # grammar uses. The spawn block is spec-level (every emit of the
    # effect reads the same one), so that is where the default lands.
    _d = spec.get("defaults") or {}
    if _d:
        sp = spec.setdefault("spawn", {})
        if "opacity" in _d and "alpha0" not in sp and "opacity" not in sp:
            sp["alpha0"] = _d["opacity"]
        if "thickness" in _d and "thickness" not in sp:
            sp["thickness"] = _d["thickness"]
    doc.effects[eid] = spec
    return spec, i


def _parse_emit(doc, spec, rest, ln):
    P = Params(rest)
    kw = dict(P.kvs)
    # The shape may be a bare word ("point") or a kv pair whose key IS the
    # shape with its parameter ("ring=<0.2>", "cone=55,1.2", "box=<w,h,d>",
    # "sphere=<r>", "surface=socket_name") - the worked examples use both.
    shape_txt = (P.bare(0) or "").lower()
    shape_val = ""
    if shape_txt in SHAPES:
        pass
    elif P.kvs and P.kvs[0][0].lower() in SHAPES:
        shape_txt = P.kvs[0][0].lower()
        shape_val = _tok(P.kvs[0][1])
        kw.pop(shape_txt, None)
    if shape_txt not in SHAPES:
        _err(doc, ln, f"unknown emit shape '{shape_txt or '(missing)'}'",
             "shapes: " + ", ".join(SHAPES), "SHAPE")
        shape_txt = "point"
    shape = {"shape": shape_txt}
    if shape_txt in ("sphere", "ring") and (shape_val or shape_txt in kw):
        shape[shape_txt] = _num(shape_val or kw.get(shape_txt), 0.5) or 0.5
    if shape_txt == "box" and (shape_val or kw.get("box")):
        shape["box"] = _vec3(shape_val or kw.get("box"))
    if shape_txt == "cone" and (shape_val or kw.get("cone")):
        nums = re.findall(r"-?\d+(?:\.\d+)?", shape_val or kw.get("cone", ""))
        shape["cone"] = (float(nums[0]) if nums else 55.0,
                         float(nums[1]) if len(nums) > 1 else 1.2)
    if shape_txt in ("surface", "mesh") and (shape_val or kw.get("on")):
        shape["on"] = _tok(shape_val or kw.get("on"))
    em = {"shape": shape, "over": (0.0, 0.0), "rate": 0, "rate_track": None,
          "bursts": [], "life": None, "speed": None,
          "field": None}      # normalized from spec.spawn/spec.field later
    if "rate" in kw:
        em["rate"] = _num(kw["rate"], 0) or 0
    if "over" in kw:
        nums = re.findall(r"-?\d+(?:\.\d+)?", kw["over"])
        if len(nums) >= 2:
            em["over"] = (float(nums[0]), float(nums[1]))
    if "curve" in kw:
        tname = _tok(kw["curve"])
        # (2026.12.20-10) `curve=track:<id>` and `curve=<id>` name the SAME
        # declared track - the light fields speak track:, and emit's
        # curve= now strips the prefix instead of looking up a track
        # literally named "track:<id>".
        if tname.startswith("track:"):
            tname = tname.split(":", 1)[1].strip()
        if tname.startswith("(") or re.match(r"^[0-9.]+\s*:", tname):
            # (2026.12.20-10) AN INLINE CURVE ON EMIT IS REFUSED, WITH ITS
            # REAL LINE. The old path treated the whole literal as a track
            # NAME, deferred it to end-of-parse and reported line 0 with
            # the nonsense fix "declare it: track (0:1.0@smooth,...)".
            # emit's curve= modulates the rate over the emission window -
            # a REAL-SECONDS envelope, which is exactly what a declared
            # track (key t=<seconds>) is; the inline curve=(...) literal
            # is the normalized 0..1 PARTICLE-AGE domain of age=. Named
            # track only, and the error says so on the source line.
            _err(doc, ln, f"emit curve={str(kw['curve'])[:44]}: inline "
                 "curve=(...) is not valid on emit - emit curve= takes a "
                 "NAMED track",
                 "declare the envelope and reference it: track <id> scalar, "
                 "key t=<s> v=<n> lines, then emit <shape> rate=<n/s> "
                 "over=<t0>..<t1> curve=<id> (inline curve=(...) literals "
                 "are for age= size=/alpha=/...)", "TRACK")
        elif tname:
            em["rate_track_name"] = tname      # deferred to end-of-parse
            em["rate_track_ln"] = ln           # the real line, for the report
    if "count" in kw:
        cnt = int(_num(kw["count"], 0) or 0)
        at = _num(kw.get("at", 0), 0) or 0
        em["bursts"].append((at, cnt))
    if "burst" in kw:
        for bm in re.finditer(r"(\d+)\s*@\s*([\d.]+)", kw["burst"]):
            em["bursts"].append((float(bm.group(2)), int(bm.group(1))))
    if "life" in kw:
        em["life"] = _num_pair(kw["life"])
    if "speed" in kw:
        em["speed"] = _num_pair(kw["speed"])
    if not em["bursts"] and not em["rate"] and not em.get("rate_track"):
        _err(doc, ln, "emit has no emission (rate=, count= or burst=)",
             "emit cone=55,1.2 rate=180 over=0.02..0.16", "EMIT")
    spec.setdefault("emits", []).append(em)


def _parse_spawn(doc, spec, rest, ln):
    kw = _kwargs(rest)
    sp = spec.setdefault("spawn", {})
    for k in ("speed", "size", "life", "spin", "mass", "rot0", "alpha0", "seedJitter"):
        if k in kw:
            v = _num_pair(kw[k])
            if v is None:
                _err(doc, ln, f"spawn {k}={kw[k]} is not a number or a..b range",
                     f"{k}=18..64", "NUM")
                continue
            sp[k] = v
    # (2026.12.21-1) THE PLAIN-WORDS CONTROLS. opacity= is the
    # plain-words name of how SOLID a particle draws (alpha0's alias:
    # 1 = solid, 0.2 = a ghost); thickness= is how MEATY it is - a
    # multiplier on spawn size (and the ribbon/beam/bolt width the
    # render kind can also take). Ranges a..b work like every spawn
    # number. An explicit alpha0=/size= beside them still wins.
    if "opacity" in kw:
        v = _num_pair(kw["opacity"])
        if v is None:
            _err(doc, ln, f"spawn opacity={kw['opacity']} is not a number or a..b range",
                 "opacity=0.85 or opacity=0.6..1", "NUM")
        else:
            v = (v, v) if not isinstance(v, (list, tuple)) else (v[0], v[1])
            v = (max(0.0, min(1.0, v[0])), max(0.0, min(1.0, v[1])))
            sp["opacity"] = v
            if "alpha0" not in sp:
                sp["alpha0"] = v
    if "thickness" in kw:
        v = _num_pair(kw["thickness"])
        if v is None:
            _err(doc, ln, f"spawn thickness={kw['thickness']} is not a number or a..b range",
                 "thickness=2.5 or thickness=1.5..3", "NUM")
        else:
            v = (v, v) if not isinstance(v, (list, tuple)) else (v[0], v[1])
            v = (max(0.05, min(8.0, v[0])), max(0.05, min(8.0, v[1])))
            sp["thickness"] = v
    if "dir" in kw:
        d = _tok(kw["dir"])
        # (2026.12.20-7) `dir=cone=N` stays VALID - the chained-equals value
        # `cone=55` is one token through the lexer, and this is the grammar
        # every worked example already speaks.
        if d.startswith("cone=") or d.startswith("cone:"):
            nums = re.findall(r"-?\d+(?:\.\d+)?", d)
            sp["dir"] = ("cone", float(nums[0]) if nums else 45.0)
        elif d == "sphere":
            sp["dir"] = ("sphere",)
        elif d in ("+Z", "-Z", "+Y", "-Y"):
            sp["dir"] = ("axis", d)
        elif _is_vec(d):
            sp["dir"] = ("vec", _vec3(d))
        else:
            _err(doc, ln, f"spawn dir={kw['dir']} is not a direction",
                 "dir=cone=62 | sphere | +Z | (0,1,0)", "DIR")


def _parse_age(doc, spec, rest, ln):
    kw = _kwargs(rest)
    age = spec.setdefault("age", {})
    for k in ("size", "alpha", "spin", "drag", "gravityScale", "emissive", "width"):
        if k in kw:
            stops, err = parse_curve(kw[k], color=False)
            if err:
                _err(doc, ln, f"age {k}={kw[k][:40]}: {err}",
                     f"{k}=curve=(0:1.0@out_back, 0.35:1.4@smooth, 1:0.0@in)", "CURVE")
                continue
            age[k] = stops
    if "color" in kw:
        stops, err = parse_curve(kw["color"], color=True)
        if err:
            _err(doc, ln, f"age color={kw['color'][:40]}: {err}",
                 "color=ramp=(0:#FFE0A8, 0.15:#FF6A1A, 1:#3A3F45)", "RAMP")
        else:
            age["color"] = stops


def _parse_field(doc, spec, rest, ln):
    """One `field` line, possibly SEVERAL clauses.

    (2026.12.20-7) The real bank writes multi-clause field lines:
      field vortex axis=(1,0,0) strength=6.0 radius=0.6 attract at=spool_socket strength=5.0 falloff=inv2
    The old single-kind parser read them through a dict, so the LAST
    `strength=` (5.0) overwrote the vortex's own (6.0) and the entire
    attract clause vanished. This walker reads the line IN ORDER: each
    clause head (gravity/drag/wind/turbulence/vortex/attract/collide/
    buoyancy) starts a fresh clause with its OWN keys - vortex.strength
    6.0 and attract.strength 5.0 stay distinct. A duplicate key INSIDE
    one clause is a loud error (the author wrote it twice and one is
    wrong), never a silent overwrite.
    """
    toks = _lex_params(rest)
    f = spec.setdefault("field", {})
    heads = ("gravity", "drag", "wind", "turbulence", "vortex", "attract",
             "collide", "buoyancy")
    clauses = []          # [(head, {key: value})] in written order
    cur = None            # the clause the next kv belongs to

    def _open(head, own_value=None):
        nonlocal cur
        cur = (head, {})
        clauses.append(cur)
        if own_value is not None:
            cur[1][head] = own_value

    for t in toks:
        if t[0] == "bare":
            h = str(t[1]).lower().split("=", 1)[0].strip('"\'')
            if h in heads:
                _open(h)
        else:
            k, v = t[1], t[2]
            kl = k.lower()
            if kl in heads:
                _open(kl, v)          # `gravity=(0,-9,0)` heads its own clause
                continue
            if cur is None:
                _err(doc, ln, f"field parameter '{k}=' before any force clause",
                     "the line must name its force first: "
                     "field gravity=(0,-9.8,0) drag=0.6 ...", "FIELD")
                return
            if k in cur[1]:
                _err(doc, ln, f"field {cur[0]}: duplicate '{k}=' in one clause "
                     "- which one is right?",
                     "write each parameter once per clause", "DUP")
                continue
            cur[1][k] = v
    if not clauses:
        _err(doc, ln, "field line names no force clause",
             "field gravity=(0,-9.8,0) drag=0.6 collide surface=ground", "FIELD")
        return
    for head, ckw in clauses:
        kw = {k: _tok(v) for k, v in ckw.items()}
        if head in ("gravity", "wind"):
            f[head] = _vec3(ckw.get(head, ""))
        elif head == "drag":
            f["drag"] = _num(ckw.get("drag"), 0.5) or 0.5
        elif head == "turbulence":
            f["turbulence"] = {"strength": _num(kw.get("strength"), 0) or 0,
                               "scale": _num(kw.get("scale"), 2) or 2,
                               "speed": _num(kw.get("speed"), 1) or 1,
                               "curl": _truthy(kw.get("curl", "false"))}
        elif head == "vortex":
            f["vortex"] = {"axis": _vec3(kw.get("axis", "(0,1,0)")),
                           "strength": _num(kw.get("strength"), 0) or 0,
                           "radius": _num(kw.get("radius"), 3) or 3}
        elif head == "attract":
            f["attract"] = {"at": _tok(kw.get("at", "")),
                            "strength": _num(kw.get("strength"), 0) or 0,
                            "falloff": _tok(kw.get("falloff", "inv2"))}
        elif head == "collide":
            f["collide"] = {"surface": _tok(kw.get("surface", "ground")),
                            "bounce": _num(kw.get("bounce"), 0.35) or 0.35,
                            "friction": _num(kw.get("friction"), 0.6) or 0.6,
                            "kill": _truthy(kw.get("kill", "false"))}
        elif head == "buoyancy":
            f["buoyancy"] = _num(ckw.get("buoyancy"), 0) or 0


def _parse_render(doc, spec, rest, ln):
    kw = _kwargs(rest)
    r = spec.setdefault("render", {})
    if "kind" in kw:
        k = _tok(kw["kind"]).lower()
        if k not in RENDER_KINDS:
            # (2026.12.20-10) THE CHAINED-EQUALS DIAGNOSIS. `kind=mesh=slag_chunk`
            # rides whole through the lexer (the value IS `mesh=slag_chunk`),
            # and the old error printed only the kinds list - which the author
            # HAD matched; what they missed is that the mesh id is a SEPARATE
            # key. The error now says the chaining is refused AND the real
            # syntax, so `kind=mesh mesh=<id>` is the only way it reads.
            base = k.split("=", 1)[0]
            if "=" in k and base in RENDER_KINDS:
                _err(doc, ln, f"unknown render kind '{k}' - kind= does not "
                     f"chain '='; the mesh id is its own key",
                     f"write `render kind={base} mesh=<id>` (e.g. render "
                     "kind=mesh mesh=slag_chunk) - never kind=mesh=<id>", "KIND")
            else:
                _err(doc, ln, f"unknown render kind '{k}'",
                     "kinds: " + ", ".join(RENDER_KINDS)
                     + " - a mesh render names its id in a separate key: "
                       "render kind=mesh mesh=<id>", "KIND")
        else:
            r["kind"] = k
    for k in ("soft", "fresnel", "hdr", "tess"):
        if k in kw:
            r[k] = _num(kw[k], 0) or 0
    # (2026.12.21-1) thickness= on the render line is the ribbon/beam/
    # bolt WIDTH in metres (the grammar's plain-words knob); on sprite
    # kinds the spawn-line thickness (a size multiplier) is the one that
    # matters. widthOverLength still shapes it over the trail's length.
    if "thickness" in kw:
        v = _num(kw["thickness"], 0) or 0
        if v > 0:
            r["thickness"] = v
    if "blend" in kw:
        b = _tok(kw["blend"]).lower()
        if b not in ("add", "alpha", "premul"):
            _err(doc, ln, f"render blend={kw['blend']} is not a blend mode",
                 "blend=add|alpha|premul", "BLEND")
        else:
            r["blend"] = b
    if "flipbook" in kw:
        nums = re.findall(r"\d+(?:\.\d+)?", kw["flipbook"])
        if len(nums) >= 3:
            r["flipbook"] = (int(float(nums[0])), int(float(nums[1])), float(nums[2]))
        else:
            _err(doc, ln, f"render flipbook={kw['flipbook']} needs cols,rows,fps",
                 "flipbook=4,4,24", "FLIPBOOK")
    if "uvscroll" in kw:
        r["uvscroll"] = _vec3(kw["uvscroll"], (0.0, 0.0, 0.0))[:2] or (0.0, 0.0)
    if "noise" in kw:
        nums = re.findall(r"-?\d+(?:\.\d+)?", kw["noise"])
        r["noise"] = tuple(float(x) for x in nums[:3]) or (1.0, 1.0, 1.0)
    if "orient" in kw:
        o = _tok(kw["orient"]).lower()
        if o.startswith("axis"):
            r["orient"] = ("axis", _vec3(kw.get("axis", "(0,1,0)")))
        elif o in ("billboard", "velocity", "spin"):
            r["orient"] = o
        else:
            _err(doc, ln, f"render orient={kw['orient']} is not an orientation",
                 "orient=billboard|velocity|spin|axis=(x,y,z)", "ORIENT")
    if "sheet" in kw:
        r["sheet"] = _tok(kw["sheet"])
    if "widthOverLength" in kw:
        stops, err = parse_curve(kw["widthOverLength"], color=False)
        if err:
            _err(doc, ln, f"render widthOverLength: {err}",
                 "widthOverLength=curve=(0:1, 1:0.1)", "CURVE")
        else:
            r["widthOverLength"] = stops
    if "mesh" in kw:
        r["mesh"] = _tok(kw["mesh"])
    # (2026.12.20-10) A MESH RENDER WITH NO MESH ID has nothing to draw;
    # the parser said nothing. Named now - the same warning the missing
    # mesh= key produced silently before.
    if r.get("kind") == "mesh" and not r.get("mesh"):
        _warn(doc, ln, "render kind=mesh but no mesh=<id> - a mesh render "
              "has nothing to draw without one",
              "render kind=mesh mesh=<id> (the id of the mesh the effect "
              "renders), on this line or a wrapped render line", "KIND")


def _parse_light(doc, spec, rest, ln):
    kw = _kwargs(rest)
    # (2026.12.20-10) MERGE, NOT REPLACE: a wrapped `light ...` line once
    # wiped every key the line above it had set. The light dict accumulates.
    li = dict(spec.get("light") or {})
    spec["_light_ln"] = ln        # the real line, for deferred resolution
    if "color" in kw:
        c = _tok(kw["color"])
        if c.startswith("track:"):
            # (2026.12.20-10) light color= JOINS intensity/radius ON THE
            # TRACK RAIL. The grammar summary has promised
            # "color=#hex|track:<id>" since the first v2 manual, and the
            # authoring AIs write it; the deferred resolution (end of
            # parse) checks the track exists and that it is a COLOUR
            # track, naming this line.
            li["color_track_name"] = c.split(":", 1)[1].strip()
        elif not re.match(r"^#?[0-9a-fA-F]{6}$", c):
            _err(doc, ln, f"light color={kw['color']} is not a colour",
                 "light color=#FF9A4D  or  light color=track:<id> (a declared "
                 "colour track: track <id> color, key t=<s> v=#hex)", "COLOR")
        else:
            li["color"] = "#" + c.lstrip("#").lower()
    for k in ("intensity", "radius"):
        if k in kw:
            v = _tok(kw[k])
            if v.startswith("track:"):
                tname = v.split(":", 1)[1]
                # deferred: the worked examples declare tracks AFTER the
                # effects that reference them; resolution happens once the
                # whole document has been walked.
                li[k + "_track_name"] = tname
            else:
                li[k] = _num(v, 0) or 0
    if "flicker" in kw:
        nums = re.findall(r"-?\d+(?:\.\d+)?", kw["flicker"])
        li["flicker"] = (float(nums[0]) if nums else 24.0,
                         float(nums[1]) if len(nums) > 1 else 0.35)
    if "shadows" in kw:
        li["shadows"] = _truthy(kw["shadows"])
    spec["light"] = li or None


def _parse_at(doc, spec, rest, ln):
    kw = _kwargs(rest)
    words = [w for w in rest.split() if "=" not in w]
    # `at <t> fire <effect> [at= scale= seed=]` - the time is POSITIONAL
    # in the worked examples; t= as a kv is honoured too.
    t = _num(kw.get("t"), None)
    fire_idx = next((i for i, w in enumerate(words) if w.lower() == "fire"), None)
    if fire_idx is None:
        _err(doc, ln, "at <t> expects fire <effect>",
             "at 0.05 fire maul_shock_ring at=socket scale=1.0", "AT")
        return
    if t is None and fire_idx > 0:
        t = _num(words[0], 0) or 0
    target = _tok(kw.get("fx") or kw.get("effect") or "")
    if not target and len(words) > fire_idx + 1:
        target = words[fire_idx + 1]
    if not target:
        _err(doc, ln, "at fire needs an effect id", "at 0.1 fire maul_dust_column", "AT")
        return
    spec["at_fires"].append({"t": t or 0, "fx": target,
                             "at": _tok(kw.get("at", "")),
                             "scale": _num(kw.get("scale"), 1) or 1,
                             "seed": int(_num(kw.get("seed"), 0) or 0),
                             "ln": ln})


def _parse_on(doc, spec, rest, ln):
    kw = _kwargs(rest)
    words = [w for w in rest.split() if "=" not in w]
    when = (words[0].lower() if words else "")
    if when not in ("birth", "death", "collide"):
        _err(doc, ln, f"on {when or '(missing)'} is not a trigger",
             "on birth|death|collide fire <effect>", "ON")
        return
    if len(words) < 2 or words[1].lower() != "fire":
        _err(doc, ln, "on <when> expects fire <effect>",
             "on death fire ember_rest seed=78", "ON")
        return
    target = _tok(kw.get("fx") or kw.get("effect") or "")
    if not target and len(words) > 2:
        target = words[2]
    spec["on_fires"].append({"when": when, "fx": target,
                             "inherit": _tok(kw.get("inherit", "")),
                             "seed": int(_num(kw.get("seed"), 0) or 0),
                             "ln": ln})


# ======================================================================
# THE V2 SFX PASS - cue blocks
# ======================================================================

def _apply_cue_flags(doc, cue, kw, ln, from_header=True):
    """Apply cue-level flags from a header (or its wrapped continuation
    lines - the operator's worked example wraps `bus=... duck=...` onto
    their own line, which owns no statement head of its own)."""
    cid = cue.get("name", "cue")
    if "dur" in kw:
        cue["dur"] = _num(kw["dur"], cue.get("dur", 0.5)) or 0.5
    if "loop" in kw:
        cue["loop"] = _truthy(kw["loop"])
    if "gain" in kw:
        cue["gain"] = _num(kw["gain"], cue.get("gain", 1.0)) or 1.0
    if "pitch" in kw:
        cue["pitch"] = _num(kw["pitch"], 1.0) or 1.0
    if "seed" in kw:
        cue["seed"] = int(_num(kw["seed"], 0) or 0)
    if "maxVoices" in kw:
        cue["maxVoices"] = int(_num(kw["maxVoices"], 4) or 4)
    if "priority" in kw:
        cue["priority"] = _num(kw["priority"], 0.5) or 0.5
    if "bus" in kw:
        cue["bus"] = _tok(kw["bus"])
        if cue["bus"] and cue["bus"] not in BUSES:
            _err(doc, ln, f"cue bus={cue['bus']} is not a bus",
                 "buses: " + ", ".join(BUSES), "BUS")
    if "variance" in kw:
        nums = re.findall(r"-?\d+(?:\.\d+)?", kw["variance"])
        cue["variance"] = tuple(float(x) for x in nums[:3]) or (0.0, 0.0, 0.0)
    if "duck" in kw:
        nums = re.findall(r"-?\d+(?:\.\d+)?", kw["duck"])
        cue["duck"] = tuple(float(x) for x in nums[:2]) or (0.3, 0.4)
    if "reverb" in kw:
        cue["reverb"] = _num(kw["reverb"], 0.0) or 0.0
    if "distance" in kw:
        nums = re.findall(r"-?\d+(?:\.\d+)?", kw["distance"])
        cue["distance"] = tuple(float(x) for x in nums[:3]) or (2.0, 48.0, 1.0)
    if "occlude" in kw:
        cue["occlude"] = _truthy(kw["occlude"])
    if "doppler" in kw:
        cue["doppler"] = _num(kw["doppler"], 0.0) or 0.0
    for k in kw:
        if k not in ("dur", "loop", "gain", "pitch", "seed", "maxVoices",
                     "priority", "bus", "variance", "duck", "reverb",
                     "distance", "occlude", "doppler"):
            _warn(doc, ln, f"cue '{cid}' ignores unknown flag '{k}'",
                  "known: dur loop gain pitch seed variance bus duck reverb "
                  "distance occlude doppler priority maxVoices", "PARAM")


def _parse_cue_block(doc, lines, start_idx):
    header = lines[start_idx]
    ln = start_idx + 1
    m = re.match(r"^cue\s+([A-Za-z0-9_\-]+)\s*(.*)$", header.strip())
    if not m:
        _err(doc, ln, "cue needs an id", "cue maul_impact dur=0.85", "NAME")
        return None, start_idx + 1
    cid = m.group(1)
    if cid in doc.cues or cid in doc.sfx:
        _err(doc, ln, f"cue '{cid}' already defined", "use a different name", "DUP")
        return None, start_idx + 1
    cue = {"name": cid, "v1": False, "dur": 0.5, "loop": False,
           "gain": 1.0, "pitch": 1.0, "seed": 0, "maxVoices": 4,
           "priority": 0.5, "bus": "",
           "layers": [], "at_actions": [], "mods": []}
    _apply_cue_flags(doc, cue, _kwargs(m.group(2)), ln, from_header=True)
    i = start_idx + 1
    n = len(lines)
    cur_layer = None
    cur_track = None
    cont_heads = ("bus", "duck", "reverb", "distance", "occlude", "doppler",
                  "priority", "maxvoices", "variance", "gain", "pitch", "seed",
                  "loop", "dur")
    while i < n:
        raw = lines[i].strip()
        ln = i + 1
        if not raw or raw.startswith(("#", "//")):
            i += 1
            continue
        head = _head_of(raw)
        rest = raw[len(head):].strip() if head else raw
        if head in _V2_HEADS and head != "track" or \
                head in ("vfxbank", "vfx", "fx", "soundbank", "sfx",
                         "showcase", "note", "group", "example"):
            break
        if head == "track":
            cur_layer = None
            cur_track = _open_track(doc, rest, ln)
        elif head == "key" and cur_track is not None:
            _add_track_key(doc, cur_track, rest, ln)
        elif head == "layer":
            cur_track = None
            cur_layer = _open_layer(doc, cue, rest, ln)
        elif head in ("osc", "env", "filter", "lfo", "sample"):
            if cur_layer is None:
                _err(doc, ln, f"'{head}' outside a layer",
                     "layer body at=0  ->  osc wave=... env a=... filter ...", "LAYER")
            else:
                _fill_layer(doc, cur_layer, head, rest, ln)
        elif head == "mod":
            _parse_mod(doc, cue, rest, ln)
        elif head == "at":
            _parse_cue_at(doc, cue, rest, ln)
        elif head in cont_heads:
            # a cue header wrapped onto its own line - same flags, same rules
            _apply_cue_flags(doc, cue, _kwargs(raw), ln, from_header=False)
        else:
            _err(doc, ln, f"'{head}' is not a cue statement",
                 "layer mod at (plus osc/env/filter/lfo/sample inside a layer)", "GRAMMAR")
        i += 1
    if not cue["layers"]:
        _warn(doc, start_idx + 1, f"cue '{cid}' has no layers",
              "a cue is a small mix - layer it", "EMPTY")
    if not cue["bus"]:
        _warn(doc, start_idx + 1, f"cue '{cid}' has no bus - a cue with no bus is "
              "a cue nobody can mix", "bus=combat", "BUS")
    nm = cid.split("_")[0]
    if "variance" not in cue and nm in ("hit", "swing", "step", "ui"):
        _warn(doc, start_idx + 1, f"cue '{cid}' repeats with no variance= - "
              "identical repeats are the tell", "variance=0.05,0.015,0.04", "VARY")
    doc.cues[cid] = cue
    return cue, i


def _open_layer(doc, cue, rest, ln):
    kw = _kwargs(rest)
    words = [w for w in rest.split() if "=" not in w]
    lid = words[0] if words else f"layer{len(cue['layers']) + 1}"
    layer = {"name": lid, "at": _num(kw.get("at"), 0.0) or 0.0,
             "gain": _num(kw.get("gain"), 1.0) or 1.0,
             "pitch": _num(kw.get("pitch"), 1.0) or 1.0, "src": "osc"}
    if "pan" in kw:
        p = _tok(kw["pan"])
        if p.startswith("track:"):
            layer["pan_track"] = p.split(":", 1)[1]
        else:
            layer["pan"] = max(-1.0, min(1.0, _num(p, 0.0) or 0.0))
    if "dur" in kw:
        layer["dur"] = _num(kw["dur"], 0.3) or 0.3
    cue["layers"].append(layer)
    return layer


def _fill_layer(doc, layer, head, rest, ln):
    kw = _kwargs(rest)
    if head == "osc":
        layer["src"] = "osc"
        w = _tok(kw.get("wave", "sine")).lower()
        if w.startswith("noise"):
            colour = "pink" if "pink" in w else ("brown" if "brown" in w else "white")
            layer["wave"] = f"noise:{colour}"
        elif w in ("sine", "square", "saw", "triangle", "tri"):
            layer["wave"] = "triangle" if w == "tri" else w
        else:
            _err(doc, ln, f"osc wave={kw.get('wave')} is not a wave",
                 "wave=sine|square|saw|triangle|noise:white|noise:pink|noise:brown", "WAVE")
            layer["wave"] = "sine"
        for k in ("freq", "freq2"):
            if k in kw:
                v = _tok(kw[k])
                if v.startswith("track:"):
                    layer[k + "_track"] = v.split(":", 1)[1]
                else:
                    layer[k] = max(20.0, min(12000.0, _num(v, 440) or 440))
        if "sweep" in kw:
            s = _tok(kw["sweep"]).lower()
            layer["sweep"] = s if s in ("exp", "lin") else "exp"
        for k in ("detune", "unison", "spread"):
            if k in kw:
                layer[k] = _num(kw[k], 0) or 0
        if "gain" in kw:
            layer["gain"] = _num(kw["gain"], 1.0) or 1.0
    elif head == "env":
        env = layer.setdefault("env", {})
        for k in ("a", "h", "d", "s", "r"):
            if k in kw:
                env[k] = max(0.0, _num(kw[k], 0.0) or 0.0)
        for k, key in (("aCurve", "aCurve"), ("hCurve", "hCurve"),
                       ("dCurve", "dCurve"), ("rCurve", "rCurve")):
            if k in kw:
                e = _tok(kw[k])
                if EV.ease_fn(e) is None:
                    _err(doc, ln, f"env {k}={e}: unknown ease",
                         f"known: {_EASE_HELP}", "EASE")
                else:
                    env[key] = e
        # the worked example writes the layer's gain on the env line
        # ("... r=0.04 gain=0.5") - an env-level trim, applied when the
        # layer itself never declared one.
        if "gain" in kw and "gain" not in layer:
            layer["gain"] = _num(kw["gain"], 1.0) or 1.0
        # an env implies the layer's sounding duration when none was given
        a, h = env.get("a", 0.0), env.get("h", 0.0)
        d, r = env.get("d", 0.0), env.get("r", 0.0)
        s_lvl = env.get("s", 0.0)
        if "dur" not in layer:
            layer["dur"] = a + h + d + (0.25 if s_lvl > 0 else 0.0) + r
    elif head == "filter":
        flt = layer.setdefault("filter", {})
        t = _tok(kw.get("type", "low")).lower()
        flt["type"] = {"low": "lp", "high": "hp", "band": "bp",
                       "notch": "notch"}.get(t, "lp")
        for k in ("cutoff", "q"):
            if k in kw:
                v = _tok(kw[k])
                if v.startswith("track:"):
                    flt[k + "_track"] = v.split(":", 1)[1]
                else:
                    flt[k] = _num(v, 0) or 0
        for k in ("env_amount", "env_time"):
            if k in kw:
                flt[k] = _num(kw[k], 0) or 0
    elif head == "lfo":
        words = [w for w in rest.split() if "=" not in w]
        lid2 = words[1] if len(words) > 1 else "lfo1"
        lfo = layer.setdefault("lfo", {})
        lfo["name"] = lid2
        lfo["wave"] = {"tri": "tri", "triangle": "tri"}.get(
            _tok(kw.get("wave", "sine")).lower(), "sine")
        for k in ("rate", "depth", "phase"):
            if k in kw:
                lfo[k] = _num(kw[k], 0) or 0
        tgt = _tok(kw.get("target", "")).lower()
        if tgt in ("freq", "gain", "cutoff", "pan", "pitch"):
            lfo["target"] = tgt
        elif tgt:
            _err(doc, ln, f"lfo target={tgt} is not a target",
                 "target=freq|gain|cutoff|pan|pitch", "LFO")
    elif head == "sample":
        layer["src"] = "sample"
        layer["sample"] = _tok(kw.get("sample", kw.get("wav", "")))
        layer["start"] = _num(kw.get("start"), 0.0) or 0.0
        layer["rate"] = _num(kw.get("rate"), 1.0) or 1.0
        layer["loop"] = _truthy(kw.get("loop", "false"))


def _parse_mod(doc, cue, rest, ln):
    m = re.match(r"^(\S+)\s*->\s*(\S+)\s+(.*)$", rest or "")
    if not m:
        _err(doc, ln, "mod needs src -> dst amount=...",
             "mod env_body -> cutoff amount=0.6", "MOD")
        return
    src, dst, tail = m.group(1), m.group(2), m.group(3)
    kw = _kwargs(tail)
    if dst not in ("freq", "gain", "cutoff", "pan", "pitch"):
        _err(doc, ln, f"mod dst '{dst}' is not a target",
             "dst: freq|gain|cutoff|pan|pitch", "MOD")
        return
    cue["mods"].append({"src": src, "dst": dst,
                        "amount": _num(kw.get("amount"), 0) or 0})


def _parse_cue_at(doc, cue, rest, ln):
    kw = _kwargs(rest)
    words = [w for w in rest.split() if "=" not in w]
    t = _num(kw.get("t"), None)
    if t is None and words:
        t = _num(words[0], 0.0) or 0.0
    action = None
    for cand in ("stop", "pitchbend", "sweep", "duckOther", "fire"):
        if cand in kw or (words and words[0] == cand):
            action = cand
            break
    if action is None:
        _err(doc, ln, "at <t> expects an action",
             "at 0.0 duckOther=0.3,0.35 | at 1.2 stop | at 0.4 fire=<cue>", "AT")
        return
    cue["at_actions"].append({"t": t or 0.0, "action": action,
                              "value": _tok(kw.get(action, ""))})


# ======================================================================
# THE TOP-LEVEL PASS - v1 coexistence, then v2
# ======================================================================

_V1_HEADS = ("vfxbank", "vfx", "fx", "soundbank", "sfx", "showcase",
             "group", "note", "example")

# What may appear INSIDE each v2 block. The cue accepts inline track
# declarations and wrapped header lines (the operator's worked example
# does both); the effect accepts inline tracks too.
_CUE_SUB = ("layer", "osc", "env", "filter", "lfo", "sample", "mod", "at",
            "track", "key",
            "bus", "duck", "reverb", "distance", "occlude", "doppler",
            "priority", "maxvoices", "variance", "gain", "pitch", "seed",
            "loop", "dur")
_EFFECT_SUB = ("emit", "spawn", "age", "field", "render", "light", "at", "on",
               "track", "key")
# Statements the worked examples WRAP onto extra lines: an `age` line
# continues with alpha=/color=/drag=, a `field` with turbulence=/collide=,
# a `spawn` with spin=/mass=/alpha0=. The split keeps them in the block;
# the parser re-merges them into the statement that opened them.
_AGE_CONT = ("size", "alpha", "color", "spin", "drag", "gravityscale",
             "emissive", "width")
_FIELD_CONT = ("gravity", "drag", "wind", "turbulence", "vortex", "attract",
               "collide", "buoyancy")
_SPAWN_CONT = ("speed", "dir", "size", "life", "spin", "mass", "rot0",
               "alpha0", "seedjitter")
_LIGHT_CONT = ("color", "intensity", "radius", "flicker", "shadows")
_RENDER_CONT = ("blend", "soft", "fresnel", "hdr", "uvscroll", "flipbook",
                "tess", "widthoverlength", "noise", "orient", "sheet",
                "mesh", "kind")
_EFFECT_ALL = set(_EFFECT_SUB) | set(_AGE_CONT) | set(_FIELD_CONT) | \
    set(_SPAWN_CONT) | set(_LIGHT_CONT) | set(_RENDER_CONT)
_BANK_BREAK = ("vfxbank", "vfx", "fx", "soundbank", "sfx", "showcase",
               "note", "group", "example", "effect", "cue")


def _head_of(s):
    """The statement head: the first word, with any =value tail stripped
    ("bus=combat" opens with the head "bus"; so does a bare "bus" line)."""
    w = s.split()
    if not w:
        return ""
    return w[0].lower().split("=")[0].strip('",')


def _split_v1_v2(body):
    """(v1_lines, v2_lines) with just enough block context to be exact.

    Context matters twice: a `layer` line is a cue's layer inside a cue
    block and a v1 group's layer inside a group; and a cue header may
    wrap onto continuation lines (bus=... duck=...) that own no head of
    their own. The splitter tracks the open block, the parsers do the
    real grammar work.

    (2026.12.20-10) LINES STAY ABSOLUTE. Both halves now carry the
    ORIGINAL document's line count: the other generation's statements
    ride as BLANK lines, so a half's index i IS the author's line i+1 -
    every compile error names the line the author actually wrote, not
    the re-indexed position inside its half (an emit on line 12 of the
    bank was reported as "line 8" whenever a v1 header sat above the
    effect block; the deferred track errors said "line 0" on top of
    that). Blanks and comments are nothing to either half's parser, so
    no legal line moves and no report changes shape - only the numbers
    become true. The v1 half's own errors inherit the same honesty.
    """
    v1, v2 = [], []
    lines = (body or "").splitlines()
    mode = None          # None | "cue" | "effect" | "group"

    def _to_v1(raw):
        v1.append(raw)
        v2.append("")

    def _to_v2(raw):
        v2.append(raw)
        v1.append("")

    for raw in lines:
        s = raw.strip()
        if not s or s.startswith(("#", "//")):
            (_to_v2 if mode in ("cue", "effect") else _to_v1)(raw)
            continue
        head = _head_of(s)
        # an effect/cue statement ALWAYS opens a v2 block: it also closes
        # an open v1 group, exactly like fx/sfx/note do in the v1 parser
        if head in ("effect", "cue"):
            mode = head
            _to_v2(raw)
            continue
        if head == "track":
            # top-level or inline: both v2; a track block owns its keys
            _to_v2(raw)
            mode = "track"
            continue
        if mode == "track" and head == "key":
            _to_v2(raw)
            continue
        if mode == "cue" and (head in _CUE_SUB or head == ""):
            _to_v2(raw)
            continue
        if mode == "effect" and (head in _EFFECT_ALL or head == ""):
            _to_v2(raw)
            continue
        if mode == "group" and (head == "layer" or head == ""):
            _to_v1(raw)
            continue
        # a bank-level statement closes any open v2 block
        mode = None
        if head in _V1_HEADS:
            _to_v1(raw)
            if head == "group":
                mode = "group"
        elif head in ("key",) and _track_pending(lines, raw):
            _to_v2(raw)
        else:
            v1.append("# [v2 round] unrecognized: " + s)
            v2.append("")
    return v1, v2


def _track_pending(lines, raw):
    return False


def _baked_track(doc, name):
    """The baked EV.Track a `curve=<track>` / `track:<id>` reference wants.
    Tracks are dicts until the end-of-parse bake; the bake also happens
    eagerly per key, so a forward reference is still an error (declared
    above the effect, like the worked examples)."""
    t = doc.tracks.get(name)
    if t is None:
        return None
    if isinstance(t, EV.Track):
        return t
    baked = t.get("baked") if isinstance(t, dict) else None
    if baked is None and t.get("keys"):
        ks = sorted(t["keys"])
        baked = EV.Track([(k[0], k[1], k[2]) for k in ks], name=name)
        t["baked"] = baked
    return baked


def _link_fires(doc: BankDocV2) -> None:
    """THE SECOND PASS - the two-pass linker the operator specced.

    Pass one (the parsers) may read an `at <t> fire <fx>` line BEFORE the
    target is declared anywhere in the bank - cross-weapon chains resolve
    regardless of declaration order because NOTHING resolves during the
    parse. THIS pass runs once the whole bank is read and checks every
    scheduled/reaction fire against the bank's complete name set (v2
    effects, v1 fx, v1 groups).

    (2026.12.20-7, revised) A target missing from THIS document is a
    NAMED WARNING, not an error: cross-BANK fires are a real feature (the
    client resolves every fired name against the whole workspace's bank
    registry, and model payloads merge fx2 maps), so a bank may legally
    fire an effect another bank owns. The warning still names the line,
    the effect and the fix, so a typo is never silent - it just cannot
    break a legal cross-bank reference.
    """
    known = set(doc.effects) | set(doc.fx) | set(doc.groups)
    for spec in doc.effects.values():
        for a in spec.get("at_fires", []):
            if a.get("fx") and a["fx"] not in known:
                _warn(doc, a.get("ln") or 0,
                       f"effect '{spec['name']}' fires '{a['fx']}' at t={a.get('t')} - "
                       "no effect in THIS bank has that name (fires from "
                       "other banks in the workspace still resolve)",
                       "if it is a typo, fix the name; if it lives in another "
                       "bank, ship that bank too", "FIRE-TARGET")
        for o in spec.get("on_fires", []):
            if o.get("fx") and o["fx"] not in known:
                _warn(doc, o.get("ln") or 0,
                       f"effect '{spec['name']}' fires '{o['fx']}' on {o.get('when')} - "
                       "no effect in THIS bank has that name (fires from "
                       "other banks in the workspace still resolve)",
                       "if it is a typo, fix the name; if it lives in another "
                       "bank, ship that bank too", "FIRE-TARGET")
    for cue in doc.cues.values():
        for a in cue.get("at_actions", []):
            if a.get("action") == "fire" and a.get("value") \
                    and a["value"] not in set(doc.cues) | set(doc.sfx):
                _warn(doc, 0,
                      f"cue '{cue['name']}' fires '{a['value']}' at t={a.get('t')} - "
                      "no cue in THIS bank has that name",
                      "if it is a typo, fix the name; if it lives in another "
                      "bank, ship that bank too", "FIRE-TARGET")


def parse_bank_v2(body: str, track: str) -> BankDocV2:
    """One bank, both generations. The v1 statements parse through the v1
    parsers untouched (a shipped v1 bank compiles byte-identically); the
    v2 statements parse here. One doc, one report, one set of channels."""
    from studio.vfxbank import parse_vfxbank
    from studio.soundbank import parse_soundbank
    doc = BankDocV2()
    v1_lines, v2_lines = _split_v1_v2(body)
    v1_body = "\n".join(v1_lines)
    v1doc = parse_vfxbank(v1_body) if track == "vfx" else parse_soundbank(v1_body)
    doc.name = v1doc.name
    if track == "vfx":
        doc.fx = v1doc.fx
        doc.groups = v1doc.groups
    else:
        doc.sfx = v1doc.sfx
        doc.groups = getattr(v1doc, "groups", {}) or {}
        doc.fx = getattr(v1doc, "fx", {}) or {}
    doc.notes = v1doc.notes
    doc.showcase = getattr(v1doc, "showcase", {}) or {}
    doc.example = getattr(v1doc, "example", "") or ""
    if track == "sfx":
        doc.fx = getattr(v1doc, "fx", {}) or {}
    doc.errors.extend(v1doc.errors)
    doc.warnings.extend(v1doc.warnings)

    lines = v2_lines
    i = 0
    n = len(lines)
    cur_track = None
    while i < n:
        raw = (lines[i] or "").strip()
        ln = i + 1
        if not raw or raw.startswith(("#", "//")):
            if raw.startswith("# [v2 round]"):
                _err(doc, ln, raw.replace("# [v2 round] unrecognized: ", "")
                     + " - not a statement any track knows",
                     "check the grammar: the compile names the line", "GRAMMAR")
            i += 1
            continue
        head = raw.split()[0].lower()
        rest = raw[len(head):].strip()
        if head == "track":
            cur_track = _open_track(doc, rest, ln)
        elif head == "key" and cur_track is not None:
            _add_track_key(doc, cur_track, rest, ln)
        elif head == "effect":
            cur_track = None
            _spec, ni = _parse_effect_block(doc, lines, i)
            i = ni if ni is not None and ni > i else i + 1
            continue
        elif head == "cue":
            cur_track = None
            _cue, ni = _parse_cue_block(doc, lines, i)
            i = ni if ni is not None and ni > i else i + 1
            continue
        i += 1
    # the v1 half of a v2 bank is usually just the declaration + showcase;
    # its "no effects"/"no cues" emptiness warning describes the v1 half
    # only, so it is dropped now that the v2 half has declared its content.
    if doc.effects or doc.cues:
        doc.warnings = [w for w in doc.warnings
                        if not any(d in str(w[2]) for d in ("no effects", "no cues"))]
    # resolve deferred track references now that every track exists.
    # (2026.12.20-10) TWO FIXES RIDE THIS BLOCK: the parsers now STASH THE
    # SOURCE LINE beside each pending reference, so a missing track
    # reports its real line instead of "line 0"; and light color= joins
    # intensity/radius on the track rail, with a colour-track check - a
    # scalar track on a colour field is a loud warning, not mud.
    for spec in doc.effects.values():
        li = spec.get("light") or {}
        lln = spec.pop("_light_ln", 0) or 0
        for key in ("intensity", "radius", "color"):
            nm = li.pop(key + "_track_name", None) if isinstance(li, dict) else None
            if not nm:
                continue
            trk = _baked_track(doc, nm)
            trec = doc.tracks.get(nm)
            tkind = trec.get("kind") if isinstance(trec, dict) else None
            if trk is None:
                _err(doc, lln, f"light {key}=track:{nm}: no such track",
                     "declare it above the effect: track " + str(nm)
                     + (" color" if key == "color" else " scalar")
                     + ", then key t=<s> v=" + ("#hex" if key == "color"
                                                else "<value>") + " lines", "TRACK")
            elif key == "color" and tkind not in ("color", None):
                _warn(doc, lln, f"light color=track:{nm}: '{nm}' is a {tkind} "
                      "track - a colour ramp wants kind=color",
                      "re-declare it: track " + str(nm) + " color, key t=<s> "
                      "v=#hex - or pass the literal: light color=#FF9A4D", "TRACK")
                li[key + "_track"] = trk
            else:
                li[key + "_track"] = trk
        for em in spec.get("emits", []):
            nm = em.pop("rate_track_name", None)
            if nm:
                trk = _baked_track(doc, nm)
                if trk is None:
                    _err(doc, em.pop("rate_track_ln", 0) or 0,
                         f"emit curve={nm}: no such track",
                         "declare it above the effect: track " + str(nm)
                         + " scalar, then key t=<s> v=<rate> lines (emit "
                         "curve= takes a NAMED track only - never an "
                         "inline curve=(...))", "TRACK")
                else:
                    em.pop("rate_track_ln", None)
                    em["rate_track"] = trk
    # THE SECOND PASS: every scheduled/reaction fire resolves against the
    # COMPLETE name set, regardless of declaration order.
    _link_fires(doc)
    # bake every declared track so late references resolve
    for tid, t in list(doc.tracks.items()):
        if isinstance(t, dict) and t.get("keys"):
            ks = sorted(t["keys"])
            t["baked"] = EV.Track([(k[0], k[1], k[2]) for k in ks], name=tid)
    return doc


def _block_end(lines, start):
    """The index just past a v2 block: sub-statements until the next
    top-level head (any of the v1/v2 openers)."""
    i = start + 1
    n = len(lines)
    while i < n:
        s = (lines[i] or "").strip()
        if not s or s.startswith(("#", "//")):
            i += 1
            continue
        head = s.split()[0].lower()
        if head in _V2_HEADS or head in _V1_HEADS:
            return i
        i += 1
    return n


def _open_track(doc, rest, ln):
    kw = _kwargs(rest)
    words = [w for w in rest.split() if "=" not in w]
    tid = words[0] if words else ""
    if not tid:
        _err(doc, ln, "track needs an id", "track maul_rate scalar defaultEase=smooth", "NAME")
        return None
    if tid in doc.tracks:
        _err(doc, ln, f"track '{tid}' already defined", "use a different id", "DUP")
        return None
    kind = _tok(kw.get("kind", "") or (words[1] if len(words) > 1 else "scalar") or "scalar").lower()
    if kind not in ("scalar", "color", "vec"):
        _warn(doc, ln, f"track '{tid}' kind '{kind}' treated as scalar",
              "kind=scalar|color|vec", "TRACK")
    de = _tok(kw.get("defaultEase", "")) or "smooth"
    if EV.ease_fn(de) is None:
        _err(doc, ln, f"track defaultEase={de}: unknown ease",
             f"known: {_EASE_HELP}", "EASE")
    t = {"id": tid, "kind": kind, "defaultEase": de, "keys": []}
    doc.tracks[tid] = t
    return t


def _add_track_key(doc, track, rest, ln):
    kw = _kwargs(rest)
    t = _num(kw.get("t"), None)
    if t is None:
        _err(doc, ln, "track key needs t=<seconds>", "key t=0.05 v=240", "KEY")
        return
    v_raw = _tok(kw.get("v", ""))
    per_key_ease = ""
    if "@" in v_raw and not track["kind"] == "color":
        v_raw, per_key_ease = (v_raw.split("@", 1) + [""])[:2]
        v_raw = v_raw.strip()
    if track["kind"] == "color":
        if not re.match(r"^#?[0-9a-fA-F]{6}$", v_raw):
            _err(doc, ln, f"track key v={v_raw} is not a colour", "v=#FF9A4D", "COLOR")
            return
        val = "#" + v_raw.lstrip("#").lower()
    elif track["kind"] == "vec":
        val = _vec3(v_raw)
    else:
        val = _num(v_raw, None)
        if val is None:
            _err(doc, ln, f"track key v={v_raw} is not a number", "v=240", "NUM")
            return
    ease = _tok(kw.get("ease", "")) or (per_key_ease or "") or track["defaultEase"]
    if EV.ease_fn(ease) is None:
        _err(doc, ln, f"key ease={ease}: unknown ease",
             f"known: {_EASE_HELP}", "EASE")
        return
    track["keys"].append((t, val, ease))
    # bake eagerly per key: an emit/light below the track can reference it
    ks = sorted(track["keys"])
    track["baked"] = EV.Track([(k[0], k[1], k[2]) for k in ks], name=track["id"])


# ======================================================================
# ANALYSIS - the compile-time gates the operator ranked above everything
# ======================================================================

def _norm_effect(spec):
    """One pass before any analysis: an emit that did not declare its own
    life/speed inherits the effect's spawn statement, and every emit
    carries the effect's fields. The worked examples put life/speed on the
    SPAWN line and fields after the emits - the spec model has to catch up
    before the predictor or the filmstrip reads it."""
    if spec.get("_normed"):
        return spec
    sp = spec.get("spawn", {}) or {}
    life = sp.get("life") if "spawn" in spec else None
    speed = sp.get("speed") if "spawn" in spec else None
    field = spec.get("field", {}) or {}
    for em in spec.get("emits", []):
        if em.get("life") is None:
            em["life"] = life if life is not None else 0.4
        if em.get("speed") is None:
            em["speed"] = speed if speed is not None else 0
        if em.get("field") is None:
            em["field"] = field
    spec["_normed"] = True
    spec.pop("_cur_stmt", None)
    return spec


def analyze_bank(doc: BankDocV2) -> dict:
    """Fill doc.analysis and, where a gate is breached, raise SYNTAX-CLASS
    compile errors on the doc (the document declares a budget it blows -
    that is an authoring failure; a compiler crash would be a system one).

    Gates, in the operator's priority order:
      1. predictedPeak vs budget= - ERROR when a budget is declared and
         exceeded; WARNING when no budget is declared (auto = ceil(peak
         x 1.25), the first-conversion contract from the migration rules).
      2. Three-beat envelope - "reads light" warnings with the numbers.
      3. Determinism - same seed twice: identical filmstrip + identical
         peak. FAIL is a SYSTEM error (our evaluator, not the document).
      4. reach vs cull - warning.
      5. Voices vs maxVoices - ERROR when over.
    """
    by_name = {**{n: _norm_effect(_spec_of(doc, n)) for n in doc.effects},
               **{n: _lift_v1_fx(f) for n, f in doc.fx.items()},
               **{n: _lift_v1_group(n, ls) for n, ls in doc.groups.items()}}
    for name, eff in by_name.items():
        peak = EV.predicted_peak(eff, by_name)
        budget = eff.get("budget") or None
        if budget is None:
            auto = max(math.ceil(peak * 1.25), 24)
            _warn(doc, 0, f"effect '{name}': no budget= declared - the "
                    f"compiler assumed {auto} (predicted peak {peak})",
                    f"budget={auto} on the effect line, then keep the peak under it",
                    "BUDGET")
            budget = auto
        over = peak > budget
        if over:
            _err(doc, 0, f"effect '{name}' is OVER BUDGET: predicted peak "
                    f"{peak} > budget {budget} - reduce count, shorten life, "
                    "or switch the smoke to a flipbook",
                    "never raise the budget to make the error go away; a "
                    "scheduled at-fire child counts at half weight, so "
                    "dropping one child fire also lowers the peak", "BUDGET")
        quads = EV.predicted_quads(eff)
        lights = EV.predicted_lights(eff)
        flags, env = EV.reads_light_flags(eff)
        for kindmsg, why in flags:
            _warn(doc, 0, f"effect '{name}': {kindmsg} - {why}",
                  "heavy = long windup gap, slow debris, tail >= 0.6 s", "BEAT")
        seed = eff.get("seed") or 0
        det = None
        film = None
        if seed:
            s1 = EV.simulate_filmstrip(eff, seed)
            s2 = EV.simulate_filmstrip(eff, seed)
            h1, h2 = EV.filmstrip_hash(s1), EV.filmstrip_hash(s2)
            det = "PASS" if h1 == h2 else "FAIL"
            film = s1
            if det == "FAIL":
                doc.system_errors.append([
                    "system", 0,
                    f"determinism FAIL on effect '{name}': same seed {seed} "
                    "produced two different filmstrips - the evaluator is "
                    "not deterministic (a studio bug, not the document's)",
                    "report it with the effect source", "DETERMINISM"])
        reach = EV.reach_of(eff, seed or 1)
        cull = eff.get("cull")
        reach_row = None
        if cull and reach > float(cull):
            _warn(doc, 0, f"effect '{name}': predicted reach {reach:.1f} m "
                    f"exceeds cull={cull} - it pops out of existence mid-air",
                    "raise cull= or shorten life/speed", "REACH")
        doc.analysis["vfx"][name] = {
            "predictedPeak": peak, "budget": budget, "overBudget": over,
            "predictedQuads": quads, "predictedLights": lights,
            "attackMs": env[0], "sustainMs": env[1], "decayMs": env[2],
            "readsLight": [f[0] for f in flags], "determinism": det,
            "seed": seed, "reachM": round(reach, 2), "cullM": cull,
            "filmstrip": film,
        }
    for name, cue in _all_cues(doc).items():
        voices = EV.predicted_voices(cue)
        if voices["over"]:
            _err(doc, 0, f"cue '{name}' is OVER VOICES: predicted "
                    f"{voices['peak']} simultaneous > maxVoices {voices['cap']}",
                    "raise maxVoices= or thin the layer offsets", "VOICES")
        tel = EV.audio_telemetry(cue, seed=cue.get("seed") or 1)
        doc.analysis["sfx"][name] = {
            "predictedVoices": voices, "loudness": tel.get("loudness"),
            "peakDb": tel.get("peakDb"), "centroid": tel.get("centroid"),
            "clipping": tel.get("clipping"), "layerOffsets": tel.get("layerOffsets"),
            "bus": cue.get("bus") or "", "variance": cue.get("variance"),
        }
    return doc.analysis


def _spec_of(doc, name):
    return doc.effects.get(name) or {"name": name, "emits": []}


def _all_cues(doc):
    out = dict(doc.cues)
    for n, s in doc.sfx.items():
        if n not in out:
            out[n] = _lift_v1_cue(s)
    return out


def _lift_v1_cue(sdef):
    """A v1 SFXDef as a v2 cue spec (one layer from the voice defaults),
    so the audio analysis covers both generations with one path."""
    from designbridge import sfx_resolved
    r = sfx_resolved(sdef)
    dur = float(r.get("dur", 0.3) or 0.3)
    cue = {"name": sdef.name, "v1": True, "dur": dur,
           "gain": float(r.get("gain", 0.6) or 0.6),
           "bus": "", "maxVoices": 4, "seed": 0,
           "layers": [{
               "name": sdef.voice, "at": 0.0, "src": "osc",
               "wave": r.get("wave", "sine"),
               "freq": float(r.get("freq", 440) or 440),
               "freq2": float(r.get("freq2") or r.get("freq", 440) or 440),
               "sweep": r.get("sweep", "exp"),
               "gain": 1.0,
               "env": {"a": float(r.get("attack", 0.004) or 0.004),
                       "h": 0.0, "d": float(r.get("decay", 0.15) or 0.15),
                       "s": 0.0, "r": 0.05},
               "dur": dur}],
           "at_actions": [], "mods": []}
    if r.get("noise"):
        cue["layers"].append({
            "name": "noise", "at": 0.0, "src": "osc", "wave": "noise:white",
            "freq": 800, "gain": float(r["noise"]) * 0.5,
            "env": {"a": 0.002, "h": 0.0, "d": dur * 0.6, "s": 0.0, "r": 0.05},
            "dur": dur})
    return cue


# ======================================================================
# THE REPORT - every number the authoring AI needs to fix its own work
# ======================================================================

def v2_report(doc: BankDocV2) -> str:
    """The bank's whole measured story, in ONE text the transport survives.

    (2026.12.20-7) Three fixes the operator's audit forced:
      1. THE STATUS LINE. The old report opened with `format:` and never
         said PASS or FAIL - the revision row said FAIL (98 errors) while
         the report's per-effect lines all read healthy, so the two ends
         of the pipeline disagreed about the same compile. The report now
         states the verdict FIRST, derived from the same diagnostic rows
         the status comes from, and carries the error sections at the
         end - report and status cannot disagree because they are the
         same numbers.
      2. THE FILMSTRIP IS COMPACT. Each frame is ONE line (the 8 grid
         rows joined with '|'), so a 34-effect bank prints all 34 effects
         in ~12 KB instead of 35 KB - the old strip blew past every
         transport cap and the paste cut off mid-line at effect #31,
         dropping the last three effects of the bank.
      3. `example=` is printed beside `showcase:` - the header attribute
         the lifter reads was invisible in the report.
    """
    from studio import errors as _errmod
    sys_rows, syn_rows, sys_warns, aut_warns = _errmod.split_doc_diags(doc)
    status = "PASS"
    if syn_rows or sys_rows:
        status = "FAIL"
    elif sys_warns:
        status = "PASS (with studio handling notes)"
    L = ["# V2 BANK REPORT",
         f"name: {doc.name or '(unnamed)'}",
         f"status: {status}"
         + (f"  ({len(syn_rows)} syntax error(s)"
            + (f", {len(sys_rows)} system error(s)" if sys_rows else "")
            + ")" if (syn_rows or sys_rows) else ""),
         f"format: strata.{'vfx' if doc.fx or doc.effects else 'sfx'}.v2 "
         "(v1 statements lifted, unchanged)"]
    if doc.example:
        L.append(f"example: {doc.example}")
    if doc.showcase:
        L.append(f"showcase: {doc.showcase}")
    for n in doc.fx:
        L.append(f"  fx {n}: (v1, lifted for analysis)")
    for n in doc.sfx:
        L.append(f"  sfx {n}: (v1, lifted for analysis)")
    for n in doc.groups:
        L.append(f"  group {n}: {len(doc.groups[n])} layer(s)")
    for tid, t in doc.tracks.items():
        if isinstance(t, dict):
            L.append(f"  track {tid}: {len(t.get('keys', []))} key(s)")
    for name, a in doc.analysis["vfx"].items():
        L.append(f"  effect {name}:")
        L.append(f"    predictedPeak {a['predictedPeak']} / budget {a['budget']}"
                 + ("  OVER" if a["overBudget"] else ""))
        L.append(f"    quads {a['predictedQuads']}  lights {a['predictedLights']}")
        L.append(f"    attack {a['attackMs']} ms  sustain {a['sustainMs']} ms  "
                 f"tail {a['decayMs']} ms"
                 + ("  READS LIGHT" if a["readsLight"] else ""))
        if a["determinism"]:
            L.append(f"    seed {a['seed']} -> determinism {a['determinism']}")
        if a["filmstrip"]:
            # ONE LINE PER FRAME: t, live count, reach in METRES, and the
            # 8 grid rows joined by '|' - the whole strip in 5 lines.
            for fr in a["filmstrip"]:
                L.append(f"      t={fr['t']:<6} live={fr['live']:<4} "
                         f"reach={fr['reach']} m  "
                         + "|".join(fr["grid"]))
    for name, a in doc.analysis["sfx"].items():
        L.append(f"  cue {name}:")
        pv = a.get("predictedVoices") or {}
        L.append(f"    voices {pv.get('peak')}/{pv.get('cap')}"
                 + ("  OVER" if pv.get("over") else ""))
        L.append(f"    loudness {a.get('loudness')} LUFS-ish  peak {a.get('peakDb')} dBFS"
                 f"  centroid {a.get('centroid')} Hz  clipping {a.get('clipping')}")
    for n in doc.notes:
        L.append(f'note: "{n}"')
    L.append(f"effects: {len(doc.effects)} v2 + {len(doc.fx)} v1 lifted")
    L.append(f"cues: {len(doc.cues)} v2 + {len(doc.sfx)} v1 lifted")
    text = "\n".join(L)
    # THE DIAGNOSTIC SECTIONS - the same rows the status line counted.
    # A FAIL report that shows no errors is impossible now by construction.
    sect = _errmod.sections_text(doc).rstrip()
    if sect:
        text = text.rstrip() + "\n\n" + sect
    return text


def bank_seconds_v2(doc: BankDocV2) -> float:
    total = 0.0
    for e in doc.effects.values():
        total += float(e.get("dur") or 0.5)
    for f in doc.fx.values():
        from designbridge import fx_resolved
        total += float(fx_resolved(f).get("life") or 0.4)
    for c in doc.cues.values():
        total += float(c.get("dur") or 0.5)
    for s in doc.sfx.values():
        from designbridge import sfx_resolved
        total += float(sfx_resolved(s).get("dur") or 0.3)
    return round(total, 2)


# ======================================================================
# (2026.12.19-6) THE CLIENT SERIALIZATION - the v2 specs as JSON.
#
# The v2 round built the grammar, the evaluator and the reports, but the
# specs never LEFT the server: mesh_json exposed only the v1-lifted
# doc.fx/doc.sfx, so a pure-v2 bank arrived at the browser as an EMPTY
# effect list and the stage fell back to its decorative sculpture - "why
# is it still showing that stupid circle pyramid". These helpers turn a
# parsed spec/cue into JSON-safe dicts (tuples to lists, tracks baked to
# key lists, internal keys stripped) so the viewport can render exactly
# what the compiler measured.
# ======================================================================

def _pair_json(v):
    """A number-or-range as [a, b]; None stays None."""
    if v is None:
        return None
    if isinstance(v, (tuple, list)):
        return [float(v[0]), float(v[1])]
    return [float(v), float(v)]


def _curve_json(stops):
    """[(t, v[, ease]), ...] -> [[t, v, ease], ...] (v is a value or '#hex')."""
    out = []
    for s in (stops or []):
        try:
            out.append([float(s[0]), s[1], (s[2] if len(s) > 2 else "")])
        except Exception:
            continue
    return out


def _track_json(trk):
    """A track as JSON-safe keys. Both shapes arrive here: the raw dict
    (keys + ease names, pre-bake) and the evaluator's baked EV.Track
    (t/v arrays + ease CALLABLES - the names are gone, so the client
    gets linear segments, which the preview renders honestly enough)."""
    if not trk:
        return None
    t = getattr(trk, "t", None)
    if t is not None:                       # a baked EV.Track object
        v = getattr(trk, "v", None) or []
        return {"id": getattr(trk, "name", "") or "",
                "kind": "scalar", "defaultEase": "",
                "keys": [[float(t[i]), (list(v[i]) if isinstance(v[i], tuple) else v[i]), ""]
                         for i in range(len(t))]}
    if isinstance(trk, dict):
        keys = sorted(trk.get("keys") or [])
        return {"id": trk.get("id"), "kind": trk.get("kind"),
                "defaultEase": trk.get("defaultEase"),
                "keys": [[float(k[0]), k[1], (k[2] if len(k) > 2 else "")]
                         for k in keys]}
    return None


def _shape_json(shape):
    if isinstance(shape, str):
        return {"shape": shape}
    if isinstance(shape, dict):
        return {k: (list(v) if isinstance(v, tuple) else v)
                for k, v in shape.items()}
    return {"shape": "point"}


def spec_json(spec):
    """One v2 effect spec as a JSON-safe dict - the whole recipe the
    client renders from: emits (shape/rate window/bursts/spawn ranges),
    age curves, fields, render kind, light, scheduled and reaction fires.
    Returns None for anything that is not a spec."""
    if not isinstance(spec, dict) or not spec.get("name"):
        return None
    emits = []
    for em in (spec.get("emits") or []):
        e = {"shape": _shape_json(em.get("shape")),
             "rate": float(em.get("rate") or 0),
             "over": [float(x) for x in (em.get("over") or (0.0, 0.0))],
             "bursts": [[float(t), int(n)] for t, n in (em.get("bursts") or [])],
             "life": _pair_json(em.get("life")),
             "speed": _pair_json(em.get("speed"))}
        rt = em.get("rate_track")
        e["curve"] = _track_json(rt)
        emits.append(e)
    spawn = {}
    for k, v in (spec.get("spawn") or {}).items():
        if isinstance(v, tuple):
            spawn[k] = list(v)
        else:
            spawn[k] = list(v) if isinstance(v, (tuple, list)) else v
    age = {k: _curve_json(v) for k, v in (spec.get("age") or {}).items()}
    field = {}
    for k, v in (spec.get("field") or {}).items():
        if isinstance(v, tuple):
            field[k] = list(v)
        elif isinstance(v, dict):
            field[k] = {kk: (list(vv) if isinstance(vv, tuple) else vv)
                        for kk, vv in v.items()}
        else:
            field[k] = v
    render = {}
    for k, v in (spec.get("render") or {}).items():
        if k == "widthOverLength":
            render[k] = _curve_json(v)
        elif isinstance(v, tuple):
            render[k] = list(v)
        else:
            render[k] = v
    light = None
    li = spec.get("light")
    if isinstance(li, dict):
        light = {}
        for k, v in li.items():
            if k.endswith("_track"):
                tj = _track_json(v)
                if tj:
                    light[k] = tj
            elif isinstance(v, tuple):
                light[k] = list(v)
            else:
                light[k] = v
    out = {"name": spec.get("name"), "v1": bool(spec.get("v1")),
           "kind": spec.get("kind"),
           "dur": float(spec.get("dur") or 1.0),
           "loop": bool(spec.get("loop")),
           "seed": int(spec.get("seed") or 0),
           "budget": spec.get("budget"), "cull": spec.get("cull"),
           "emits": emits, "spawn": spawn, "age": age, "field": field,
           "render": render, "light": light,
           "at_fires": [dict(a) for a in (spec.get("at_fires") or [])],
           "on_fires": [dict(o) for o in (spec.get("on_fires") or [])]}
    return out


def cue_json(cue):
    """One v2 cue spec as a JSON-safe dict - layers (osc/noise, env,
    filter, lfo, pan), mods, at-actions, variance, bus, ducking."""
    if not isinstance(cue, dict) or not cue.get("name"):
        return None
    layers = []
    for l in (cue.get("layers") or []):
        row = {}
        for k, v in l.items():
            if k.startswith("_"):
                continue          # runtime artifacts of the evaluator
            if isinstance(v, tuple):
                row[k] = list(v)
            elif isinstance(v, dict):
                row[k] = {kk: (list(vv) if isinstance(vv, tuple) else vv)
                          for kk, vv in v.items()}
            else:
                row[k] = v
        layers.append(row)
    out = {"name": cue.get("name"), "v1": bool(cue.get("v1")),
           "dur": float(cue.get("dur") or 0.5),
           "loop": bool(cue.get("loop")),
           "gain": float(cue.get("gain") or 1.0),
           "pitch": float(cue.get("pitch") or 1.0),
           "seed": int(cue.get("seed") or 0),
           "maxVoices": int(cue.get("maxVoices") or 4),
           "priority": float(cue.get("priority") or 0.5),
           "bus": cue.get("bus") or "",
           "duck": cue.get("duck") or "",
           "variance": cue.get("variance") or None,
           "layers": layers,
           "mods": [dict(m) for m in (cue.get("mods") or [])],
           "at_actions": [dict(a) for a in (cue.get("at_actions") or [])]}
    return out


def effect_seconds(spec):
    """How long the effect visibly runs: dur plus the longest tail the
    emits imply, so the showcase and the cards schedule honestly."""
    dur = float(spec.get("dur") or 1.0)
    tail = 0.0
    for em in (spec.get("emits") or []):
        life = em.get("life")
        if life is None:
            continue
        if isinstance(life, (tuple, list)):
            tail = max(tail, float(life[1]))
        else:
            tail = max(tail, float(life))
    return round(min(dur + tail, 12.0), 3)


def cue_seconds(cue):
    """How long a v2 cue sounds: the latest layer end (at + dur + its
    release) and any scheduled at-action, so the transport and the
    showcase schedule honestly. Loops report one pass. Mirrors the
    evaluator's own mix length (at + dur + tail)."""
    end = 0.0
    for l in (cue.get("layers") or []):
        try:
            rel = float(((l.get("env") or {}).get("r")) or 0.0)
            end = max(end, float(l.get("at") or 0.0)
                      + float(l.get("dur") or 0.3) + rel)
        except Exception:
            continue
    for a in (cue.get("at_actions") or []):
        try:
            end = max(end, float(a.get("t") or 0.0))
        except Exception:
            continue
    return round(min(max(end, 0.05), 15.0), 3)
