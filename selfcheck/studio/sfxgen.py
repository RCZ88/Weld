"""SFX GENERATION - the sound bank as real files.

The studio has been able to AUTHOR sound since the sfx statement landed:
a model document says `sfx slam boom dur=0.5 noise=0.6`, the viewport
synthesises it live with WebAudio for timing, and the engine is expected
to wire "the real bank" from the cue sheet. But the bank never existed:
there was no way to turn an authored cue into an actual audio file.

This module is the generation half: numbers to WAV. It mirrors the
viewport's synth (ui/js/52-vfx.js, playSfxDef) - the same oscillator
shapes, the same freq->freq2 sweep, the same attack/decay envelope, the
same tune harmonic, the same bandpassed noise layer - so what the
operator heard in preview is, sample for sample, what the engine gets.

  from studio.sfxgen import sfx_wav_bytes
  wav = sfx_wav_bytes({"voice": "boom", "wave": "sine", "freq": 110,
                       "freq2": 30, "dur": 0.6, "gain": 0.9,
                       "attack": 0.004, "decay": 0.55, "noise": 0.55})

Deterministic by design: the noise layer draws from a seeded RNG (the
cue name), so the same cue renders byte-identical every time - an export
must be reproducible, or two downloads of "the same bank" are not the
same bank. Pure stdlib: `wave` for the container, `math` + `random` for
the samples, nothing to install, nothing to license.
"""

import io
import math
import random
import re
import struct
import wave

# 44.1 kHz mono 16-bit PCM - the same rate WebAudio renders at on every
# desktop the studio runs on, so durations match the preview by ear.
SFX_RATE = 44100
SFX_TAIL = 0.05          # the release tail the viewport adds (stop + 0.05)
_SAFENAME = re.compile(r"[^A-Za-z0-9_.-]+")


def safe_cue_name(name: str) -> str:
    """A cue name that is safe as a file name, empty never."""
    s = _SAFENAME.sub("_", str(name or "").strip()).strip("._-")
    return s[:48] or "cue"


def _osc(waveform: str, phase: float) -> float:
    """One sample of the classic oscillator shapes, phase in turns."""
    p = phase % 1.0
    if waveform == "square":
        return 1.0 if p < 0.5 else -1.0
    if waveform == "sawtooth":
        return 2.0 * p - 1.0
    if waveform == "triangle":
        return 4.0 * abs(p - 0.5) - 1.0
    return math.sin(2.0 * math.pi * p)          # sine


def _clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else hi if v > hi else v


def _bandpass(samples: list, centres: list, q: float = 1.1) -> list:
    """RBJ band-pass (constant skirt gain, peak = Q), centre sweeping per
    sample - the same filter type and Q the viewport's noise layer uses,
    updated at audio rate so the sweep survives the filter."""
    out = [0.0] * len(samples)
    # biquad state
    x1 = x2 = y1 = y2 = 0.0
    for i, (xn, f) in enumerate(zip(samples, centres)):
        f = _clamp(f, 20.0, 20000.0)
        w0 = 2.0 * math.pi * f / SFX_RATE
        alpha = math.sin(w0) / (2.0 * q)
        b0 = alpha
        b1 = 0.0
        b2 = -alpha
        a0 = 1.0 + alpha
        a1 = -2.0 * math.cos(w0)
        a2 = 1.0 - alpha
        if abs(a0) < 1e-12:
            out[i] = 0.0
            continue
        yn = (b0 / a0) * xn + (b1 / a0) * x1 + (b2 / a0) * x2 \
             - (a1 / a0) * y1 - (a2 / a0) * y2
        x2, x1 = x1, xn
        y2, y1 = y1, yn
        out[i] = _clamp(yn, -8.0, 8.0)
    return out


def sfx_samples(defn: dict, cue_name: str = "") -> list:
    """The cue rendered as float samples in [-1, 1] - the generation core.

    Mirrors ui/js/52-vfx.js playSfxDef exactly, one for one:
      dur, wave, freq->freq2 sweep (exp unless sweep=lin), gain*0.5,
      attack, decay (default dur*0.8), an exponential envelope that
      rises to peak over attack and falls to silence by max(dur, decay),
      a tune= harmonic riding the same envelope at 0.4 gain, and a
      bandpassed (Q=1.1) white-noise layer at noise*gain when noise>0.
    """
    d = defn or {}
    dur = _clamp(float(d.get("dur") or 0.2), 0.01, 4.0)
    waveform = d.get("wave") or "sine"
    if waveform not in ("sine", "square", "sawtooth", "triangle", "noise"):
        waveform = "sine"
    f0 = _clamp(float(d.get("freq") or 440), 20, 12000)
    f1 = _clamp(float(d.get("freq2") or f0), 20, 12000)
    gain = _clamp(float(d.get("gain") if d.get("gain") is not None else 0.5), 0, 1) * 0.5
    atk = _clamp(float(d.get("attack") or 0.004), 0.001, 1.0)
    dec = _clamp(float(d.get("decay") or dur * 0.8), 0.01, 2.0)
    noise = _clamp(float(d.get("noise") or 0.0), 0.0, 1.0)
    tune = float(d.get("tune") or 0.0)
    lin = str(d.get("sweep") or "") == "lin"

    hold = max(dur, dec)                  # the envelope's last event time
    total = max(1, int(SFX_RATE * (hold + SFX_TAIL)))
    n_osc = 0 if waveform == "noise" else 1
    samples = [0.0] * total

    def env(t: float) -> float:
        # exponentialRamp, the WebAudio shape: 0.0001 -> gain over atk,
        # then gain -> 0.0001 over (hold - atk). The tail after hold is
        # already at the floor; clamp it to true silence.
        if t <= 0:
            return 0.0
        if t < atk:
            return 0.0001 * (gain / 0.0001) ** (t / atk)
        if t >= hold:
            return 0.0
        span = max(hold - atk, 1e-6)
        return gain * (0.0001 / gain) ** ((t - atk) / span)

    if n_osc:
        phase = 0.0
        for i in range(total):
            t = i / SFX_RATE
            e = env(t)
            if e <= 0:
                continue
            # the swept frequency at time t (per sample, like setValueAtTime
            # + exponentialRampToValueAtTime chained over dur)
            if t >= dur or f1 == f0:
                f = f1
            elif lin:
                f = f0 + (f1 - f0) * (t / dur)
            else:
                f = f0 * (f1 / f0) ** (t / dur)
            phase += f / SFX_RATE
            s = _osc(waveform, phase) * e
            if tune > 0 and tune != 1:
                # the harmonic rides the same envelope at 0.4 gain
                s += _osc(waveform, phase * tune) * 0.4 * e
            samples[i] += s

    if noise > 0.01:
        # deterministic noise: the cue name seeds the RNG, so the same
        # cue name + defn renders the same bytes every time
        rng = random.Random("designbridge/sfx/" + (cue_name or "cue"))
        raw = [rng.uniform(-1, 1) for _ in range(total)]
        centres = []
        for i in range(total):
            t = i / SFX_RATE
            if f1 == f0 or t >= dur:
                centres.append(f1)
            elif lin:
                centres.append(f0 + (f1 - f0) * (t / dur))
            else:
                centres.append(f0 * (f1 / f0) ** (t / dur))
        filtered = _bandpass(raw, centres, 1.1)
        for i in range(total):
            samples[i] += filtered[i] * (noise * gain)

    return [_clamp(v, -1.0, 1.0) for v in samples]


def sfx_wav_bytes(defn: dict, cue_name: str = "") -> bytes:
    """One cue as a complete 16-bit mono WAV file, ready to download."""
    samples = sfx_samples(defn, cue_name)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SFX_RATE)
        frames = bytearray()
        for v in samples:
            frames += struct.pack("<h", int(round(_clamp(v, -1, 1) * 32767)))
        w.writeframes(bytes(frames))
    return buf.getvalue()


def sfx_wav_duration(defn: dict) -> float:
    """The rendered length in seconds (hold + tail), for the manifest."""
    d = defn or {}
    dur = _clamp(float(d.get("dur") or 0.2), 0.01, 4.0)
    dec = _clamp(float(d.get("decay") or dur * 0.8), 0.01, 2.0)
    return round(max(dur, dec) + SFX_TAIL, 3)
