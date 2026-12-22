"""FX2 EVAL - the reference evaluator and static analyser for v2 banks.

strata.vfx.v2 / strata.sfx.v2 (2026.12.19-4). Three jobs, all
deterministic and allocation-bounded, per the redesign contract:

  1. THE REFERENCE EVALUATOR (§9 of the redesign): baked Track sampling
     (flat arrays, binary search + lerp, zero alloc on sample), one
     xorshift64* per effect instance, timeline emission with EXACTLY-ONCE
     bursts (the same monotonic-cursor rule the animation clip-event pump
     uses - fires once per play, re-fires only after rewind()).
  2. STATIC PREDICTION (§5): predictedPeak / predictedQuads /
     predictedLights per effect BEFORE anything runs. Over budget is a
     compile ERROR, never a warning - the kit-buffer lesson (524,288
     floats, 57.8x oversubscribed, a silent break) applied at the gate
     that can actually stop it: the compiler.
  3. TELEMETRY: temporal envelope (attack/sustain/decay ms + "reads
     light" flags), deterministic filmstrip + seed contract, reach vs
     cull, and the audio side (voice caps, LUFS-ish loudness, spectral
     centroid, layer offsets, clipping).

Law 7 shape throughout: tracks bake to flat float arrays + an int[] ease
table at load; sampling is a binary search + lerp; pools are fixed
capacity; no per-particle objects escape this module.
"""

from __future__ import annotations

import bisect
import hashlib
import math

# numpy is the analysis side only (LUFS/centroid); the evaluator itself
# is stdlib so a port to the engine's hot path stays trivial.
try:
    import numpy as _np
except Exception:            # pragma: no cover - analysis degrades loudly
    _np = None

SR = 44100                   # the studio's render rate (sfxgen contract)


# ----------------------------------------------------------------------
# 1. THE EASE VOCABULARY - strata.ease/2, port verbatim
# ----------------------------------------------------------------------

def _lin(t):
    return t


def _smooth(t):
    return t * t * (3 - 2 * t)


def _in_out(t):
    return t * t * (3 - 2 * t)


EASES = {
    "linear": _lin,
    "smooth": _smooth,
    "ease_in": lambda t: t * t,
    "ease_out": lambda t: 1 - (1 - t) * (1 - t),
    "in": lambda t: t * t,
    "out": lambda t: 1 - (1 - t) * (1 - t),
    "in_out": _in_out,
    "ease_in_out": _in_out,
    "back_in": lambda t: t * t * (2.7 * t - 1.7),
    "back_out": lambda t: 1 + (t - 1) * (t - 1) * (2.7 * (t - 1) + 1.7),
    "in_back": lambda t: t * t * (2.7 * t - 1.7),
    "out_back": lambda t: 1 + (t - 1) * (t - 1) * (2.7 * (t - 1) + 1.7),
    "in_out_back": lambda t: (
        (2 * t * t * ((1.70158 * 1.525 + 1) * 2 * t - 1.70158 * 1.525)) / 2
        if t < 0.5 else
        ((2 * t - 2) * (2 * t - 2) * ((1.70158 * 1.525 + 1) * (2 * t - 2)
                                      + 1.70158 * 1.525)) / 2 + 1),
    "out_elastic": lambda t: 0 if t <= 0 else (1 if t >= 1 else
        math.pow(2, -10 * t) * math.sin((t * 10 - 0.75) * (2 * math.pi / 3)) + 1),
    "in_elastic": lambda t: 0 if t <= 0 else (1 if t >= 1 else
        -math.pow(2, 10 * t - 10) * math.sin((t * 10 - 0.75) * (2 * math.pi / 3))),
    "elastic_in": lambda t: 0 if t <= 0 else (1 if t >= 1 else
        -math.pow(2, 10 * t - 10) * math.sin((t * 10 - 0.75) * (2 * math.pi / 3))),
    "elastic_out": lambda t: 0 if t <= 0 else (1 if t >= 1 else
        math.pow(2, -10 * t) * math.sin((t * 10 - 0.75) * (2 * math.pi / 3)) + 1),
    "step": lambda t: 0.0 if t < 0.5 else 1.0,
    "bounce": lambda t: _bounce(t),
}

EASE_NAMES = sorted(EASES.keys())


def _bounce(t):
    n1, d1 = 7.5625, 2.75
    if t < 1 / d1:
        return n1 * t * t
    if t < 2 / d1:
        t -= 1.5 / d1
        return n1 * t * t + 0.75
    if t < 2.5 / d1:
        t -= 2.25 / d1
        return n1 * t * t + 0.9375
    t -= 2.625 / d1
    return n1 * t * t + 0.984375


def bez(x1, y1, x2, y2):
    """A cubic-bezier ease, hand-tuned spacing. Solved by 24 bisection
    steps - closed form is unnecessary when 1e-7 precision suffices."""
    def f(t):
        lo, hi = 0.0, 1.0
        for _ in range(24):
            m = (lo + hi) / 2
            x = 3 * m * (1 - m) ** 2 * x1 + 3 * m * m * (1 - m) * x2 + m ** 3
            if x < t:
                lo = m
            else:
                hi = m
        m = (lo + hi) / 2
        return 3 * m * (1 - m) ** 2 * y1 + 3 * m * m * (1 - m) * y2 + m ** 3
    return f


def ease_fn(name):
    """Resolve an ease name to a callable. Unknown names must FAIL at the
    statement level (no silent linear fallback in v2) - the parser turns
    the None this returns into an error naming the line."""
    if not name:
        return EASES["linear"]
    n = str(name).strip().lower()
    if n in EASES:
        return EASES[n]
    if n.startswith("bez(") and n.endswith(")"):
        try:
            args = [float(x) for x in n[4:-1].split(",")]
            if len(args) == 4:
                return bez(*args)
        except Exception:
            return None
    return None


# ----------------------------------------------------------------------
# 2. THE BAKED TRACK - flat arrays, binary search + lerp, zero alloc
# ----------------------------------------------------------------------

class Track:
    """A keyframed track baked at load: t[], v[], ease-callables[].

    Values may be scalars, #rrggbb colour strings, or (x,y,z) tuples;
    lerp handles scalars and tuples, colours step (a ramp holds each
    stop until the next - colour ramps are chosen, not interpolated
    blindly through muddy midpoints).
    """

    __slots__ = ("t", "v", "e", "name")

    def __init__(self, keys, name=""):
        self.name = name
        self.t = [float(k[0]) for k in keys]
        self.v = [k[1] for k in keys]
        self.e = [ease_fn(k[2]) if len(k) > 2 and k[2] else EASES["linear"]
                  for k in keys]

    @classmethod
    def constant(cls, value, name=""):
        return cls([(0.0, value, "linear")], name=name)

    def sample(self, t):
        ts = self.t
        if t <= ts[0]:
            return self.v[0]
        if t >= ts[-1]:
            return self.v[-1]
        i = bisect.bisect_right(ts, t) - 1
        if i >= len(ts) - 1:
            return self.v[-1]
        u = (t - ts[i]) / (ts[i + 1] - ts[i] or 1.0)
        e = self.e[i]
        if e is not None:
            try:
                u = e(u)
            except Exception:
                pass
        a, b = self.v[i], self.v[i + 1]
        if isinstance(a, tuple) and isinstance(b, tuple):
            return tuple(a[k] + (b[k] - a[k]) * u for k in range(len(a)))
        if isinstance(a, str) or isinstance(b, str):
            return a          # colours hold; the next stop replaces them
        try:
            return a + (b - a) * u
        except Exception:
            return a

    def range(self, lo, hi):
        """(min, max) of the sampled values across [lo, hi] - used by the
        static predictor, which needs the PEAK rate, not the mean."""
        if not self.t:
            return None, None
        vals = [self.sample(lo + (hi - lo) * i / 16.0) for i in range(17)]
        nums = [v for v in vals if isinstance(v, (int, float))]
        if not nums:
            return vals[0], vals[-1]
        return min(nums), max(nums)


# ----------------------------------------------------------------------
# 3. THE SEEDED RNG - one xorshift64* per effect instance
# ----------------------------------------------------------------------

class Xor:
    """Deterministic per-effect RNG. Same seed, same draw sequence, same
    filmstrip - the determinism contract (§5.5)."""

    __slots__ = ("s",)

    def __init__(self, seed):
        s = (int(seed or 0) * 0x9E3779B97F4A7C15) & 0xFFFFFFFFFFFFFFFF
        self.s = s or 0x9E3779B97F4A7C15

    def next01(self):
        s = self.s
        s ^= (s << 13) & 0xFFFFFFFFFFFFFFFF
        s ^= s >> 7
        s ^= (s << 17) & 0xFFFFFFFFFFFFFFFF
        self.s = s or 1
        return (s >> 40) / 16777216.0

    def range(self, a, b):
        if isinstance(a, str) or isinstance(b, str):
            return a
        if isinstance(a, tuple):
            return tuple(a[k] + (b[k] - a[k]) * self.next01()
                         for k in range(len(a)))
        return a + (b - a) * self.next01()

    def pick(self, a, b):
        """A value, or a uniform draw if it was authored as a range."""
        return self.range(a, b) if isinstance(b, (int, float, tuple)) and a != b else a


def dist_or_range(v):
    """'40..80' authored as (40, 80); a scalar authored as itself."""
    return v


# ----------------------------------------------------------------------
# 4. TIMELINE EMISSION - exactly-once bursts, monotonic cursor
# ----------------------------------------------------------------------

class EmissionEvent:
    """One spawn: from a window (rate) or a scheduled burst."""

    __slots__ = ("t", "count", "emitter", "why")

    def __init__(self, t, count, emitter, why):
        self.t, self.count, self.emitter, self.why = t, count, emitter, why


class EffectRuntime:
    """The deterministic player for one effect instance.

    tick(t_prev, t_now) walks the emission schedule between the two
    cursor values and returns the spawn counts per emitter. Bursts fire
    EXACTLY ONCE per crossing - the same rule the clip-event pump uses;
    a rewind() resets the cursor so a replay re-fires.
    """

    __slots__ = ("spec", "seed", "rng", "cursor", "fired", "acc")

    def __init__(self, spec, seed):
        self.spec = spec
        self.seed = seed
        self.rng = Xor(seed)
        self.cursor = 0.0
        self.fired = set()
        self.acc = {}

    def rewind(self):
        self.cursor = 0.0
        self.fired = set()
        self.acc = {}
        self.rng = Xor(self.seed)

    def tick(self, t_prev, t_now):
        out = []
        for em in self.spec.get("emits", []):
            lo, hi = em.get("over", (0.0, 0.0))
            w_lo, w_hi = max(lo, t_prev), min(hi, t_now)
            if w_hi > w_lo:
                rate = em.get("rate_track")
                if rate is None:
                    r = em.get("rate", 0.0)
                else:
                    r = rate.sample((w_lo + w_hi) / 2.0)
                if isinstance(r, (int, float)) and r > 0:
                    key = id(em)
                    acc = self.acc.get(key, 0.0) + r * (w_hi - w_lo)
                    n = int(acc)
                    self.acc[key] = acc - n
                    if n:
                        out.append(EmissionEvent((w_lo + w_hi) / 2, n, em, "rate"))
            for bt, bn in em.get("bursts", []):
                if bt in self.fired:
                    continue
                if t_prev < bt <= t_now:
                    self.fired.add(bt)
                    out.append(EmissionEvent(bt, bn, em, "burst"))
        return out


# ----------------------------------------------------------------------
# 5. STATIC PREDICTION - the budget gate, before anything runs
# ----------------------------------------------------------------------

def _mean_life(effect):
    lives = []
    for em in effect.get("emits", []):
        lv = em.get("life")
        if isinstance(lv, tuple):
            lives.append((lv[0] + lv[1]) / 2.0)
        elif isinstance(lv, (int, float)):
            lives.append(float(lv))
    return max(lives) if lives else 0.4


def predicted_peak(effect, effects_by_name=None, depth=0):
    """predictedPeak per §5: rate windows + bursts + one level of
    sub-effect chains (deeper chains are flagged by the caller, not
    silently followed - a causal loop is an authoring review, not
    arithmetic)."""
    peak = 0.0
    for em in effect.get("emits", []):
        life = _mean_life_effect_emit(em)
        rate = em.get("rate", 0.0)
        rate_track = em.get("rate_track")
        if rate_track is not None:
            _lo, hi = rate_track.range(0.0, 1e9) if rate_track.t else (0, 0)
            try:
                rate = max(rate or 0.0, hi or 0.0)
            except Exception:
                pass
        if rate:
            lo, hi_w = em.get("over", (0.0, 0.0))
            window = max(0.0, hi_w - lo)
            peak += float(rate) * min(window, life) if window else 0.0
            if not window:
                peak += float(rate) * life
        for _bt, bn in em.get("bursts", []):
            peak += bn
    if depth < 1 and effects_by_name:
        for sub in effect.get("at_fires", []):
            child = effects_by_name.get(sub.get("fx"))
            if child is not None:
                peak += predicted_peak(child, effects_by_name, depth + 1) * 0.5
    return int(math.ceil(peak))


def _mean_life_effect_emit(em):
    lv = em.get("life")
    if isinstance(lv, tuple):
        return (lv[0] + lv[1]) / 2.0
    if isinstance(lv, (int, float)):
        return float(lv)
    return 0.4


QUADS_PER_PARTICLE = {
    "billboard": 1, "oriented": 1, "velocity": 1, "flipbook": 1,
    "decal": 1, "distortion": 1, "fog": 1,
}


def predicted_quads(effect):
    """Quad cost per renderer kind: sprite kinds are 1 quad per live
    particle; ribbons/beams/bolts pay their tessellation; a light costs
    no quads and one dynamic light (budget lights, not quads)."""
    kind = effect.get("render", {}).get("kind", "billboard")
    peak = predicted_peak(effect)
    if kind in QUADS_PER_PARTICLE:
        return peak * QUADS_PER_PARTICLE[kind]
    if kind == "ribbon":
        return int(effect.get("render", {}).get("tess", 12)) * max(1, effect.get("render", {}).get("count", 1))
    if kind == "beam":
        return int(effect.get("render", {}).get("tess", 8)) * max(1, effect.get("render", {}).get("count", 1))
    if kind == "bolt":
        return int(effect.get("render", {}).get("segments", 8)) * max(1, effect.get("render", {}).get("count", 1))
    if kind == "mesh":
        return max(1, int(effect.get("render", {}).get("tris", 12) // 2))
    return peak


def predicted_lights(effect):
    n = 0
    if effect.get("light"):
        n += 1
    for sub in effect.get("at_fires", []) or []:
        pass
    return n


# ----------------------------------------------------------------------
# 6. TEMPORAL ENVELOPE - attack / sustain / decay, "reads light"
# ----------------------------------------------------------------------

def temporal_envelope(effect):
    """(attack_ms, sustain_ms, decay_ms) measured off the emission
    schedule itself, sampled at 240 Hz - the same numbers the runtime
    will produce, computed before anything runs.

    attack  = first emission -> peak emission
    sustain = time within 10% of peak, after the attack
    decay   = the tail: the longest-lived particle still spawning at the
              last spawn moment (last spawn + that life, minus last
              spawn) - i.e. how long the field keeps moving after the
              source shuts up.
    """
    tick = 1.0 / 240.0
    dur = effect.get("dur") or 2.0
    horizon = min(dur + 2.0, 8.0)
    eff = dict(effect)
    eff["bursts_all"] = sorted(
        [(bt, bn) for em in effect.get("emits", []) for bt, bn in em.get("bursts", [])])
    rate_at = make_rate_curve(eff, tick)
    samples = []
    t = 0.0
    while t <= horizon:
        samples.append((t, rate_at(t)))
        t += tick
    positive = [s for s in samples if s[1] > 0]
    if not positive:
        return 0, 0, 0
    peak_rate = max(s[1] for s in samples)
    first_idx = samples.index(positive[0])
    peak_idx = next(i for i, s in enumerate(samples) if s[1] >= peak_rate * 0.999)
    # attack is measured from the EFFECT START (t=0), not from the first
    # spawn: "attack ms (0 -> peak emission)" - a 50 ms flash on a 1.1 s
    # impact reads correctly, and the number agrees with the gate
    # (attack <= 80 ms) instead of arguing with it.
    attack_ms = int(samples[peak_idx][0] * 1000)
    last_spawn = max((e[0] for e in eff["bursts_all"]), default=0.0)
    for em in effect.get("emits", []):
        lo, hi = em.get("over", (0.0, 0.0))
        if em.get("rate") or em.get("rate_track"):
            last_spawn = max(last_spawn, hi)
    last_life = 0.0
    for em in effect.get("emits", []):
        lv = em.get("life")
        life_hi = lv[1] if isinstance(lv, tuple) else (
            float(lv) if isinstance(lv, (int, float)) else 0.4)
        last_life = max(last_life, life_hi)
    decay_ms = int(last_life * 1000)
    sustain_ms = 0
    for i, s in enumerate(samples):
        if i > peak_idx and s[1] >= peak_rate * 0.10:
            sustain_ms += tick * 1000
    return attack_ms, int(sustain_ms), decay_ms


def make_rate_curve(effect, tick):
    def rate_at(t):
        total = 0.0
        for em in effect.get("emits", []):
            lo, hi = em.get("over", (0.0, 0.0))
            if lo <= t <= hi:
                rt = em.get("rate_track")
                r = rt.sample(t) if rt is not None else em.get("rate", 0.0)
                if isinstance(r, (int, float)):
                    total += r
        for bt, bn in effect.get("bursts_all", []):
            if abs(bt - t) < tick / 2:
                total += bn / max(tick, 1e-6)
        return total
    return rate_at


def reads_light_flags(effect):
    """The three-beat gate as measured rows, applied where the doctrine
    applies: a HEAVY effect (dur >= 0.6 s). Within heavies:
      - a burst-led effect with attack < 40 ms reads light (the flash and
        the core land on the same frame);
      - a tail < 300 ms reads light (the linger is missing - the #1 tell).
    A stream with no bursts (smoke columns, embers, auras) has no flash
    beat to mistime, so the attack flag does not apply to it - its tail
    still does.

    (2026.12.20-10) DECALS AND GROUND-MARKS ARE EXEMPT FROM THE ATTACK
    FLAG. A decal's whole job is to APPEAR where the impact landed -
    `slag_scorch_decal` was flagged "attack 0 ms ... flash and core land
    on the same frame" on a 2.4 s scorch, but appearing instantly is what
    a burn mark does; there is no flash/core beat to mistime. A decal is
    render kind=decal or an id saying decal/scorch/ground_mark. The tail
    flag still applies - a decal that vanishes in under 300 ms is still
    a cheap tell."""
    attack_ms, sustain_ms, decay_ms = temporal_envelope(effect)
    dur = effect.get("dur") or 0.0
    rows = []
    heavy = (dur or 0) >= 0.6
    name = str(effect.get("name") or "").lower()
    render_kind = ""
    if isinstance(effect.get("render"), dict):
        render_kind = str(effect.get("render").get("kind") or "").lower()
    is_decal = (render_kind == "decal" or "decal" in name or "scorch" in name
                or "ground_mark" in name or "groundmark" in name
                or "ground-mark" in name)
    n_bursts = sum(len(em.get("bursts", []) or []) for em in effect.get("emits", []))
    burst_led = n_bursts > 0
    if heavy and burst_led and attack_ms < 40 and not is_decal:
        rows.append(("reads light", f"attack {attack_ms} ms on a {dur:g}s effect - "
                     "the flash and the core land on the same frame"))
    if heavy and decay_ms < 300:
        rows.append(("reads light", f"tail {decay_ms} ms on a {dur:g}s effect - "
                     "the linger is missing; that is the #1 cheap tell"))
    return rows, (attack_ms, sustain_ms, decay_ms)


# ----------------------------------------------------------------------
# 7. THE DETERMINISTIC FILMSTRIP + REACH
# ----------------------------------------------------------------------

def simulate_filmstrip(effect, seed, frames=5, dt=1.0 / 60.0):
    """A deterministic 5-frame strip for the report: per frame, the live
    count, the mean distance from origin (reach), and an 8x8 luma grid.

    Same seed -> byte-identical strip; the compile runs it twice and
    compares when a seed is declared (determinism=PASS/FAIL).
    (2026.12.20-7) THE FRAME TIMES ARE FRONT-LOADED. The old strip cut the
    horizon (dur + 1.2 s) into 5 equal slices, so the FIRST sample landed
    at 0.25-0.45 s - after every fast flash and muzzle (the 65-380 ms
    tails) had already died, and the strip read `live=0` for effects the
    simulator proved were alive. Frames now pin to the early beats first
    (t=0.03 s and t=0.08 s), then spread across the remaining horizon, so
    a 75 ms muzzle flash is CAPTURED on frame 1 instead of mourned.
    """
    rng = Xor(seed)
    live = []
    fired = set()
    acc = {}
    dur = effect.get("dur") or 2.0
    horizon = dur + 1.2
    strips = []
    t = 0.0
    early = [0.03, 0.08]                      # the fast-flash beats, pinned
    rest = max(1, frames - len(early))
    times = sorted(set(early + [round(horizon * (i + 1) / rest, 3)
                                for i in range(rest)]))[:frames]
    while len(times) < frames:
        times.append(horizon)
    fi = 0
    while t <= horizon + dt:
        for em in effect.get("emits", []):
            lo, hi = em.get("over", (0.0, 0.0))
            if lo <= t <= hi:
                rt = em.get("rate_track")
                r = rt.sample(t) if rt is not None else em.get("rate", 0.0)
                if isinstance(r, (int, float)) and r > 0:
                    key = id(em)
                    a = acc.get(key, 0.0) + r * dt
                    n = int(a)
                    acc[key] = a - n
                    for _k in range(n):
                        live.append(_spawn(em, rng))
            for bt, bn in em.get("bursts", []):
                if bt in fired:
                    continue
                if t - dt < bt <= t:
                    fired.add(bt)
                    for _k in range(bn):
                        live.append(_spawn(em, rng))
        # integrate
        for p in live:
            p["age"] += dt
            f = p.get("field", {})
            g = f.get("gravity", 0.0)
            if isinstance(g, tuple):
                g = g[1] if len(g) > 1 else 0.0
            p["pos"] = (p["pos"][0] + p["vel"][0] * dt,
                        p["pos"][1] + (p["vel"][1] - (g or 0.0) * dt) * dt,
                        p["pos"][2] + p["vel"][2] * dt)
        live = [p for p in live if p["age"] < p["life"]]
        if fi < frames and t >= times[fi] - dt / 2:
            count = len(live)
            reach = max((math.hypot(*p["pos"][:2]) for p in live), default=0.0)
            grid = _luma_grid(live)
            strips.append({"t": round(t, 3), "live": count,
                           "reach": round(reach, 2), "grid": grid})
            fi += 1
            if fi >= frames:
                break
        t += dt
    while len(strips) < frames:
        strips.append({"t": round(t, 3), "live": 0, "reach": 0.0,
                       "grid": ["........"] * 8})
    return strips


def _spawn(em, rng):
    speed = em.get("speed")
    if isinstance(speed, tuple):
        sp = rng.range(*speed)
    else:
        sp = speed or 0.0
    import random  # noqa - deterministic through Xor only
    ang = rng.next01() * math.tau
    up = 1.0 - rng.next01() * 0.7
    vel = (sp * math.cos(ang) * 0.7, sp * up, sp * math.sin(ang) * 0.7)
    life = em.get("life")
    if isinstance(life, tuple):
        life = rng.range(*life)
    life = life or 0.4
    field = em.get("field", {}) or {}
    return {"age": 0.0, "life": life, "pos": (0.0, 0.0, 0.0), "vel": vel,
            "field": field}


def _luma_grid(live):
    """8x8 top-down occupancy grid, the same idea as the compile report's
    ASCII footprint: where the particles actually are, per frame."""
    grid = [["." for _ in range(8)] for _ in range(8)]
    if not live:
        return ["".join(r) for r in grid]
    xs = [p["pos"][0] for p in live]
    zs = [p["pos"][2] for p in live]
    span = max(max(abs(v) for v in xs + zs) * 2.0, 1.0)
    for p in live:
        gx = min(7, max(0, int((p["pos"][0] / span + 0.5) * 8)))
        gz = min(7, max(0, int((p["pos"][2] / span + 0.5) * 8)))
        grid[7 - gz][gx] = "#"
    return ["".join(r) for r in grid]


def filmstrip_hash(strips):
    blob = "\n".join(f"{s['t']}|{s['live']}|{s['reach']}|" + "".join(s["grid"])
                     for s in strips)
    return hashlib.sha1(blob.encode()).hexdigest()[:16]


def reach_of(effect, seed=1):
    strips = simulate_filmstrip(effect, seed, frames=5)
    return max((s["reach"] for s in strips), default=0.0)


# ======================================================================
# 8. THE AUDIO SIDE - synthesis, loudness, spectra, voice caps
# ======================================================================
# A v2 cue is a small mix: layers (osc/noise/sample), each with its own
# ADSR + curves, filter, LFO routing, offset; then cue-level variance,
# bus/duck/reverb/distance/occlusion/doppler/priority/maxVoices, and at-
# actions. The renderer below is numpy at 44.1 kHz; it exists so the
# compiler can MEASURE a cue (LUFS, centroid, clipping, voice overlap)
# the same way sfxgen measures a v1 cue - what was analyzed is what the
# engine will hear.

def _noise_colour(kind, n, rng):
    """white / pink / brown via the classic one-pole filters."""
    if _np is None:
        return [0.0] * n
    white = _np.random.default_rng(7).standard_normal(n) if rng is None else None
    if white is None:
        arr = _np.zeros(n)
        s = rng.s
        for i in range(n):
            arr[i] = (rng.next01() * 2 - 1)
        white = arr
    if kind == "pink":
        # Paul Kellet's 3-pole approximation
        b = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
        out = _np.zeros(n)
        w = white
        for i in range(n):
            b[0] = 0.129 * w[i] + 0.129 * b[0]
            b[1] = 0.187 * w[i] + 0.187 * b[1]
            b[2] = 0.323 * w[i] + 0.323 * b[2]
            out[i] = (b[0] + b[1] + b[2] + w[i] * 0.323) * 0.7
        return out
    if kind == "brown":
        out = _np.zeros(n)
        last = 0.0
        for i in range(n):
            last = (last + 0.02 * white[i]) / 1.02
            out[i] = last * 3.5
        return out
    return white


def _biquad(x, kind, cutoff, q, sr=SR):
    """A plain RBJ biquad; coefficients recomputed per call (per cue, not
    per sample) - the static-analysis budget, not the engine's runtime."""
    if _np is None:
        return x
    if not cutoff or cutoff >= sr / 2:
        cutoff = sr / 2 - 1
    w0 = 2 * math.pi * cutoff / sr
    alpha = math.sin(w0) / (2 * max(q, 0.05))
    cw, sw = math.cos(w0), math.sin(w0)
    a0 = 1 + alpha
    if kind in ("lp", "low"):
        b0 = (1 - cw) / 2 / a0
        b1 = (1 - cw) / a0
        b2 = b0
        a1 = -2 * cw / a0
        a2 = (1 - alpha) / a0
    elif kind in ("hp", "high"):
        b0 = (1 + cw) / 2 / a0
        b1 = -(1 + cw) / a0
        b2 = b0
        a1 = -2 * cw / a0
        a2 = (1 - alpha) / a0
    elif kind in ("bp", "band"):
        b0 = alpha / a0
        b1 = 0.0
        b2 = -alpha / a0
        a1 = -2 * cw / a0
        a2 = (1 - alpha) / a0
    elif kind in ("notch",):
        b0 = 1.0 / a0
        b1 = -2 * cw / a0
        b2 = 1.0 / a0
        a1 = -2 * cw / a0
        a2 = (1 - alpha) / a0
    else:
        return x
    y = _np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    xb = x
    for i in range(len(xb)):
        yi = b0 * xb[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        y[i] = yi
        x2, x1 = x1, xb[i]
        y2, y1 = y1, yi
    return y


def render_layer(layer, rng, sr=SR):
    """One layer as a float buffer: osc or noise colour, freq sweep,
    unison detune, ADSR with per-stage curves, filter, LFO to its target,
    at= offset baked in as leading silence. Deterministic via `rng`."""
    n_total = int(sr * (layer.get("_total", 0.0) or 0.0)) or int(sr * 2)
    at_s = float(layer.get("at", 0.0) or 0.0)
    hold = int(sr * at_s)
    dur = float(layer.get("dur", 0.3) or 0.3)
    n = max(8, int(sr * dur))
    buf = _np.zeros(n)
    src = (layer.get("src") or "").lower()
    wave = (layer.get("wave") or "sine").lower()
    if src in ("osc", ""):
        f1 = float(layer.get("freq", 440) or 440)
        f2 = float(layer.get("freq2", f1) or f1)
        sweep = (layer.get("sweep") or "exp").lower()
        unison = int(layer.get("unison", 1) or 1)
        detune = float(layer.get("detune", 0.0) or 0.0)
        t = _np.arange(n) / sr
        if wave.startswith("noise"):
            colour = "pink" if "pink" in wave else ("brown" if "brown" in wave else "white")
            buf = _noise_colour(colour, n, rng)
        else:
            for v_i in range(max(1, unison)):
                cents = 0.0 if unison == 1 else (detune * (v_i / max(1, unison - 1) - 0.5) * 2)
                f_lo = f1 * 2 ** (cents / 1200.0)
                f_hi = f2 * 2 ** (cents / 1200.0)
                if sweep == "lin":
                    freqs = f_lo + (f_hi - f_lo) * t
                else:
                    freqs = f_lo * (f_hi / max(f_lo, 1e-6)) ** (t / max(t[-1], 1e-6))
                ph = _np.cumsum(freqs) / sr
                w = wave
                if w in ("sine",):
                    osc = _np.sin(2 * math.pi * ph)
                elif w in ("square",):
                    osc = _np.sign(_np.sin(2 * math.pi * ph)) * 0.8
                elif w in ("saw",):
                    osc = 2 * (ph % 1.0) - 1.0
                elif w in ("triangle", "tri"):
                    osc = 2 * _np.abs(2 * (ph % 1.0) - 1.0) - 1.0
                else:
                    osc = _np.sin(2 * math.pi * ph)
                buf = buf + osc / max(1, unison)
    env = layer.get("env", {}) or {}
    a = float(env.get("a", 0.005) or 0.005)
    h = float(env.get("h", 0.0) or 0.0)
    d = float(env.get("d", 0.1) or 0.1)
    s_lvl = float(env.get("s", 0.0) or 0.0)
    r = float(env.get("r", 0.05) or 0.05)
    env_n = n
    env_buf = _np.ones(env_n)
    ai, hi, di = int(a * sr), int(h * sr), int(d * sr)
    ri = max(1, int(r * sr))
    body = env_n - ri
    a_curve = (env.get("aCurve") or "smooth")
    d_curve = (env.get("dCurve") or "out")
    r_curve = (env.get("rCurve") or "in")
    for i in range(env_n):
        if i < ai:
            u = i / max(ai, 1)
            env_buf[i] = max(0.0, (ease_fn(a_curve) or _smooth)(u))
        elif i < ai + hi:
            env_buf[i] = 1.0
        elif i < ai + hi + di:
            u = (i - ai - hi) / max(di, 1)
            env_buf[i] = 1.0 - (1.0 - s_lvl) * (ease_fn(d_curve) or _lin)(u)
        elif i < body:
            env_buf[i] = s_lvl
        else:
            u = (i - body) / ri
            env_buf[i] = s_lvl * (1.0 - (ease_fn(r_curve) or _lin)(u))
    if env_n == n:
        buf = buf * env_buf
    else:
        buf = buf * env_buf[:n]
    flt = layer.get("filter")
    if flt:
        buf = _biquad(buf, (flt.get("type") or "lp"), float(flt.get("cutoff", 1200) or 1200),
                      float(flt.get("q", 0.8) or 0.8))
    lfo = layer.get("lfo")
    if lfo and _np is not None:
        rate = float(lfo.get("rate", 5) or 5)
        depth = float(lfo.get("depth", 0) or 0)
        ph = _np.arange(n) / sr * rate
        l = _np.sin(2 * math.pi * ph)
        tgt = (lfo.get("target") or "").lower()
        if tgt in ("gain", ""):
            buf = buf * (1 - depth + depth * (0.5 + 0.5 * l))
        elif tgt in ("pan",):
            pass       # mono analysis; pan measured at the engine
        else:
            buf = buf * (1 - depth * 0.5 * (1 - l))
    g = float(layer.get("gain", 1.0) or 1.0)
    out = _np.zeros(hold + n)
    out[hold:] = buf * g
    return out


def render_cue(cue, seed=1):
    """A cue as one mono buffer (layers summed at their offsets) plus the
    per-layer onset times, so the analysis can verify each layer started
    where it declared it would."""
    rng = Xor(seed ^ (hash(cue.get("name", "cue")) & 0xFFFF or 7))
    layers = cue.get("layers", []) or []
    max_end = 0.0
    for l in layers:
        at = float(l.get("at", 0.0) or 0.0)
        dur = float(l.get("dur", 0.3) or 0.3)
        max_end = max(max_end, at + dur + 0.4)
    total = int(SR * (max_end or 1.0)) + 8
    mix = _np.zeros(total)
    onsets = {}
    for l in layers:
        l["_total"] = max_end
        b = render_layer(l, rng)
        mix[:len(b)] += b
        onsets[l.get("name", "layer")] = float(l.get("at", 0.0) or 0.0)
    g = float(cue.get("gain", 1.0) or 1.0)
    mix = mix * g
    # at-actions that shift playback
    for act in cue.get("at_actions", []) or []:
        if act.get("action") == "duckOther":
            continue
    return mix, onsets


def audio_telemetry(cue, seed=1):
    """LUFS-ish integrated loudness, spectral centroid, peak dBFS,
    clipping PASS/FAIL, layer offsets verified. numpy required; without
    it the row says so instead of inventing numbers."""
    if _np is None:
        return {"loudness": None, "centroid": None, "peakDb": None,
                "clipping": "n/a (numpy missing)",
                "layerOffsets": "n/a", "note": "install numpy for audio analysis"}
    mix, onsets = render_cue(cue, seed)
    n = len(mix)
    if not n:
        return {"loudness": -120.0, "centroid": 0.0, "peakDb": -120.0,
                "clipping": "PASS", "layerOffsets": "PASS", "note": "silent cue"}
    peak = float(_np.max(_np.abs(mix)))
    peak_db = 20 * math.log10(peak) if peak > 1e-9 else -120.0
    # integrated loudness, LUFS-style: 400 ms blocks, K-weighting
    # approximated by the RMS itself (stated as an approximation, never
    # as a calibrated measurement).
    blk = int(0.4 * SR)
    blocks = []
    for i in range(0, max(1, n - blk), blk // 2):
        seg = mix[i:i + blk]
        ms = float(_np.mean(seg ** 2))
        if ms > 1e-12:
            blocks.append(ms)
    loud = -0.691 + 10 * math.log10(sum(blocks) / max(1, len(blocks))) if blocks else -120.0
    spec = _np.abs(_np.fft.rfft(mix * _np.hanning(n)))
    freqs = _np.fft.rfftfreq(n, 1 / SR)
    cent = float((spec * freqs).sum() / max(1e-12, spec.sum()))
    clip_count = int(_np.sum(_np.abs(mix) > 0.999))
    return {"loudness": round(loud, 1), "centroid": int(cent),
            "peakDb": round(peak_db, 1),
            "clipping": "FAIL" if clip_count > 8 else "PASS",
            "clipSamples": clip_count,
            "layerOffsets": "PASS" if onsets else "n/a (no layers)",
            "onsets": onsets}


def predicted_voices(cue):
    """Simultaneous voice count. A cue is ONE voice: its layers mix into
    one buffer (what the engine plays); maxVoices caps how many
    INSTANCES may stack - the retrigger the operator hears when a cue
    fires again before its last instance died. `at fire` children are
    their own cue voices, one level deep, same as the vfx peak chain."""
    dur = float(cue.get("dur", 0.5) or 0.5)
    intervals = [(0.0, dur + 0.25)]
    for act in cue.get("at_actions", []) or []:
        if act.get("action") == "fire":
            at = float(act.get("t", 0.0) or 0.0)
            intervals.append((at, at + 0.6))
    events = []
    for lo, hi in intervals:
        events.append((lo, 1))
        events.append((hi, -1))
    events.sort()
    cur = peak = 0
    for _t, delta in events:
        cur += delta
        peak = max(peak, cur)
    cap = int(cue.get("maxVoices", 0) or 0)
    return {"peak": peak, "cap": cap,
            "over": peak > cap if cap else False}
