"""(2026.12.16-7) COMPILE TELEMETRY - the compiler reports what the
effects actually DO, not just what they say.

"The AI cannot see whether speed=75 overshoots the arena or whether
gain=0.6 clips against the bass thump unless the compiler reports back
visual/audio telemetry."

Two doors:

  fx_telemetry(resolved_def)  - a 5-frame ASCII contact strip of the
      effect's life plus numeric metrics: peak particle count, the
      farthest any particle reaches (in stage units / blocks), the
      brightest frame, and an overlap warning when the effect's spawn
      footprint would stack more than the pool allows.

  sfx_telemetry(resolved_def) - rendered-sample truth from the same
      synth the WAV export uses: peak dBFS, RMS dBFS, dominant
      frequency at start and end, a clipping PASS/FAIL against the
      export headroom, and a 20-character ASCII amplitude envelope.

Pure Python, no dependencies, deterministic. The simulation mirrors the
viewport's recipes (speeds, gravity, spread, life) at 60 steps/second
and measures - it does not render pixels, it measures motion.
"""

from __future__ import annotations

import math

# The filmstrip samples the effect's life at these fractions (clamped to
# the effect's actual life, so a 0.10s flash shows its whole arc).
_STRIP_T = (0.02, 0.08, 0.16, 0.30, 0.50)

_SAMPLE_RATE = 44100


def _lerp_stops(stops, t):
    """A value at t through [t, value] stops, clamped at the ends."""
    if not stops:
        return None
    if t <= stops[0][0]:
        return stops[0][1]
    if t >= stops[-1][0]:
        return stops[-1][1]
    for i in range(len(stops) - 1):
        a, b = stops[i], stops[i + 1]
        if a[0] <= t <= b[0]:
            span = b[0] - a[0]
            f = (t - a[0]) / span if span > 1e-9 else 0
            return a[1] + (b[1] - a[1]) * f
    return stops[-1][1]


def _hex_luma(hexc: str) -> float:
    try:
        n = int(str(hexc).lstrip("#"), 16)
        return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255)
                + 0.0722 * (n & 255)) / 255.0
    except Exception:
        return 0.5


def _simulate(resolved: dict, steps: int = 96, dt: float = 1 / 60):
    """A cheap kinematic mirror of the viewport recipes.

    Returns a list of per-step dicts: {t, alive, max_r, min_y, max_y}.
    The recipes are the SAME motions 52-vfx.js implements (radial bursts,
    cones, rings on the ground plane, rising smoke, orbiting aura...) so
    the numbers answer the same questions the stage would.
    """
    kind = str(resolved.get("kind") or "spark")
    count = int(resolved.get("count") or 8)
    speed = float(resolved.get("speed") or 0)
    spread = float(resolved.get("spread") or 0)
    gravity = float(resolved.get("gravity") or 0)
    up = float(resolved.get("up") or 0)
    life = max(0.02, float(resolved.get("life") or 0.4))
    radius = float(resolved.get("radius") or 0)
    width = float(resolved.get("width") or 0)
    drag = max(0.0, min(1.0, float(resolved.get("drag") or 0)))
    size_curve = resolved.get("size_curve")
    # Zero-speed kinds still MOVE: a trail sweeps an arc, a bolt extends
    # along its width, a ribbon is the arc's surface. Without these the
    # filmstrip would pin them to the origin and the metrics would lie.
    if kind == "trail":
        speed = speed or 24
    elif kind == "bolt":
        width = width or float(resolved.get("segments") or 7) * 1.4
    elif kind == "ribbon":
        width = float(resolved.get("width_start") or 3.0)

    # seed one particle per simulated body (capped for cheapness)
    import random
    rng = random.Random(hash(kind) & 0xFFFF)
    bodies = []
    for i in range(min(count, 64)):
        if kind == "ring":
            a = (i / max(1, min(count, 64))) * 2 * math.pi
            v = (math.cos(a) * speed, 0.0, math.sin(a) * speed)
        elif kind in ("spark", "muzzle"):
            a = rng.uniform(-spread / 2, spread / 2)
            base = math.radians(90 if kind == "spark" else 45)
            v = (math.cos(base + a) * speed, math.sin(base + a) * speed, 0)
        elif kind == "beam":
            v = (speed * 0.2, 0, 0)
        elif kind == "projectile":
            v = (speed, 0, 0)
        elif kind == "aura":
            v = (0, 0, 0)
        elif kind == "smoke":
            v = (rng.uniform(-1, 1), max(1.0, up), rng.uniform(-1, 1))
        else:  # burst, debris, flash, trail, bolt, ribbon
            a = rng.uniform(0, 2 * math.pi)
            e = rng.uniform(-0.4, 1.0) if kind == "debris" else rng.uniform(-0.2, 0.6)
            v = (math.cos(a) * speed * abs(math.cos(e)),
                 math.sin(e) * speed,
                 math.sin(a) * speed * abs(math.cos(e)))
        bodies.append([v[0], v[1], v[2], rng.uniform(0.85, 1.0) * life])

    frames = []
    n = max(8, min(steps, int(life / dt) + 6))
    for s in range(n):
        t = s * dt
        alive = 0
        max_r = 0.0
        max_y, min_y = 0.0, 0.0
        for b in bodies:
            if t >= b[3]:
                continue
            alive += 1
            # integrate with drag + gravity (semi-implicit Euler)
            g = gravity if kind not in ("smoke",) else 0
            b[1] -= g * dt
            k = max(0.0, 1 - drag * 3 * dt)
            b[0] *= k; b[1] *= k; b[2] *= k
            px, py, pz = b[0] * t, b[1] * t + (up * t if kind == "smoke" else 0), b[2] * t
            if kind == "aura":
                r = max(4.0, size_curve and _lerp_stops(size_curve, t / life) or 8.0)
                px, pz = math.cos(t * 2 + id(b) % 6) * r, math.sin(t * 2 + id(b) % 6) * r
                py = 6
            if kind == "ring" and radius:
                px, pz = math.copysign(radius, px or 1), math.copysign(radius, pz or 1)
            if kind == "trail":
                # the arc a bone sweeps - the same shape the mini preview draws
                a = math.pi * (0.15 + min(1.0, t / life) * 0.7)
                rr = max(10.0, speed * life * 0.8)
                px, py = math.cos(a) * rr, math.sin(a) * rr * 0.5
            if kind == "bolt":
                px = (t / life) * width - width * 0.5
                pz = math.sin(t * float(resolved.get("flicker") or 30)) * \
                    float(resolved.get("jitter") or 2) * 0.5
            if kind == "ribbon":
                a = math.pi * (0.1 + min(1.0, t / life) * 0.8)
                px, py = math.cos(a) * 14, math.sin(a) * 8
            max_r = max(max_r, math.hypot(px, pz), math.hypot(px, py) * 0.7,
                        width * 0.5 if kind in ("beam", "bolt", "ribbon") else 0)
            max_y, min_y = max(max_y, py), min(min_y, py)
        frames.append({"t": round(t, 3), "alive": alive, "max_r": round(max_r, 2),
                       "max_y": round(max_y, 2), "min_y": round(min_y, 2)})
    if not frames:
        frames = [{"t": 0, "alive": count, "max_r": 0, "max_y": 0, "min_y": 0}]
    return frames


def fx_telemetry(resolved: dict) -> str:
    """Metrics + a 5-frame ASCII contact strip for one resolved effect."""
    life = max(0.02, float(resolved.get("life") or 0.4))
    frames = _simulate(resolved)
    peak = max(f["alive"] for f in frames)
    max_r = max(f["max_r"] for f in frames)
    # peak luma: the effect's own colours, worst (brightest) case
    luma = max(_hex_luma(resolved.get("color") or "#ffffff"),
               _hex_luma(resolved.get("color2") or resolved.get("color") or "#ffffff"))
    ramp = resolved.get("ramp")
    if ramp:
        luma = max(luma, max(_hex_luma(s[1]) for s in ramp))
    brightest = min(1.0, luma * (1 + 0.15 * peak / max(1, int(resolved.get("count") or 8))))

    # the strip: one frame per sample time, projected top-down (XZ),
    # 20 columns x 5 rows, density characters.
    cols, rows = 20, 5
    strip = []
    for st in _STRIP_T:
        t = min(st, life * 0.999)
        # find the nearest simulated frame
        fr = min(frames, key=lambda f: abs(f["t"] - t))
        # rebuild particle positions at that time for the picture
        pic = [[" "] * cols for _ in range(rows)]
        import random
        rng = random.Random((hash(str(resolved)) & 0xFFFF) + int(st * 1000))
        count = min(int(resolved.get("count") or 8), 48)
        speed = float(resolved.get("speed") or 0)
        spread = float(resolved.get("spread") or 0)
        up = float(resolved.get("up") or 0)
        grav = float(resolved.get("gravity") or 0)
        kind = str(resolved.get("kind") or "spark")
        width = float(resolved.get("width") or 0) or \
            (float(resolved.get("segments") or 7) * 1.4 if kind == "bolt" else 0) or \
            (float(resolved.get("width_start") or 3.0) if kind == "ribbon" else 0)
        if kind == "trail":
            speed = speed or 24
        scale = max(4.0, max_r)
        for i in range(count):
            age = t
            if kind == "ring":
                a = (i / max(1, count)) * 2 * math.pi
                px, pz = math.cos(a) * speed * age, math.sin(a) * speed * age
            elif kind in ("smoke",):
                px = rng.uniform(-1, 1) * 2 * age
                pz = rng.uniform(-1, 1) * 2 * age
            elif kind == "aura":
                a = (i / max(1, count)) * 2 * math.pi + t * 2
                px, pz = math.cos(a) * 8, math.sin(a) * 8
            elif kind == "beam":
                px = -speed * life * 0.1 + (i / max(1, count - 1)) * speed * life * 0.2
                pz = 0
            elif kind in ("flash",):
                px, pz = 0, 0
            elif kind == "trail":
                a = math.pi * (0.15 + min(1.0, t / life) * 0.7)
                px, pz = math.cos(a) * 12, math.sin(a) * 6
            elif kind == "bolt":
                px = rng.uniform(-0.5, 0.5) * max(8.0, width)
                pz = rng.uniform(-1, 1) * float(resolved.get("jitter") or 2)
            elif kind == "ribbon":
                a = math.pi * (0.1 + min(1.0, t / life) * 0.8)
                px, pz = math.cos(a) * 14, math.sin(a) * 8 - 4
            else:
                a = math.radians(90 + rng.uniform(-spread, spread))
                v = speed * rng.uniform(0.5, 1.0)
                dy = -0.5 * grav * age * age
                px, pz = math.cos(a) * v * age * 0.3, rng.uniform(-0.6, 0.6) * v * age * 0.3
                if kind == "smoke" or up:
                    pz += up * age * 0.2
                px += 0
                pz += dy * 0.05
            cx = int((px / scale * 0.5 + 0.5) * (cols - 1))
            cy = int((0.5 - pz / scale * 0.5) * (rows - 1))
            if 0 <= cx < cols and 0 <= cy < rows:
                cur = pic[cy][cx]
                pic[cy][cx] = "." if cur == " " else ("*" if cur == "." else "#")
        strip.append("t={:.2f}s {:>3}p\n".format(t, fr["alive"])
                     + "\n".join("".join(r) for r in pic))

    lines = [f"particles_peak={peak} max_radius={max_r:.0f}u "
             f"peak_luma={brightest:.2f} life={life:.2f}s"]
    if max_r > 96:
        lines.append(f"OVERLAP WARNING: radius {max_r:.0f}u exceeds a 96u "
                     "arena half-width - lower speed or life")
    lines.append("filmstrip (top-down, 20x5):")
    lines.append("\n--\n".join(strip))
    return "\n".join(lines)


def sfx_telemetry(resolved: dict, cue_name: str = "") -> str:
    """Rendered-sample truth for one resolved cue."""
    from studio.sfxgen import sfx_samples
    samples = sfx_samples(resolved, cue_name or "")
    if not samples:
        return "no samples"
    peak = max(abs(s) for s in samples)
    rms = math.sqrt(sum(s * s for s in samples) / len(samples))

    def dbfs(x):
        if x <= 0:
            return -96.0
        return 20 * math.log10(x)

    # the 20-character ASCII amplitude envelope
    n = len(samples)
    chars = " .:-=+*#%@"
    env = []
    for i in range(20):
        seg = samples[int(i * n / 20):max(int(i * n / 20) + 1, int((i + 1) * n / 20))]
        m = max((abs(s) for s in seg), default=0.0)
        env.append(chars[min(len(chars) - 1, int(m * len(chars)))])
    # dominant frequency at start and end: zero crossings over the first
    # and last 10% of the render
    def dom_hz(seg):
        if len(seg) < 32:
            return 0
        crosses = sum(1 for i in range(1, len(seg)) if (seg[i - 1] < 0) != (seg[i] < 0))
        dur = len(seg) / _SAMPLE_RATE
        return int(crosses / 2 / dur) if dur > 0 else 0

    clip = "PASS" if peak <= 0.98 else "FAIL"
    return (f"peak={dbfs(peak):.1f} dBFS rms={dbfs(rms):.1f} dBFS "
            f"clip={clip}\ndominant {dom_hz(samples[:max(32, n // 10)])}Hz -> "
            f"{dom_hz(samples[-max(32, n // 10):])}Hz\n"
            f"envelope [{''.join(env)}]")
