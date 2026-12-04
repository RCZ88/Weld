"""THE SFX TRACK - a sound bank as a first-class asset.

"why is the sfx not something the ai can create custom? like it should be
JUST LIKE ANY OF THE OTHER LIKE THE MODEL AND STRUCTURE AND EVERYTHING."

The `sfx` statement already lived inside model documents - a rig could
carry its own cues. But there was no way to author a SOUND as the asset
itself: no track, no grammar door, no playback of its own, no export of
its own. This module is that track:

  soundbank foundry_bank
    sfx press_slam   thump  dur=0.4 gain=0.9
    sfx steam_hiss   whoosh dur=0.8 noise=1.0
    sfx alarm_chime  chime  freq=880 tune=2.0
    note "the press bank - every cue tuned to the foundry ambience"

A soundbank document is nothing but sfx statements (plus notes and
comments). It parses with the SAME voice vocabulary and the SAME
parameter ranges the model track's sfx statements use, so an AI that
learned one knows the other, and the WAV export
(studio/storage/exports.py build_sfx_zip) renders it with the same
synth the viewport previews from (studio/sfxgen.py) - what the operator
heard is, sample for sample, what the engine downloads.
"""

from __future__ import annotations

import re

_HEAD_RE = re.compile(r"^([a-z_][a-z_0-9]*)\b\s*(.*)$", re.IGNORECASE)
_NUM_KEYS = ("freq", "freq2", "dur", "gain", "attack", "decay", "noise", "tune")
_WAVES = ("sine", "square", "saw", "triangle", "noise")


class SoundbankDoc:
    """The parsed bank: name + cues, wearing the SFXDef shape the rest of
    the studio already reads (doc.sfx[name] with .voice and .params)."""

    def __init__(self, name: str):
        self.name = name
        self.sfx = {}
        self.notes = []
        self.errors = []
        self.warnings = []
        self.lines = []


def _err(doc, ln, msg, fix, code):
    doc.errors.append(["error", ln, msg, fix, code])


def _warn(doc, ln, msg, fix, code):
    doc.warnings.append(["warn", ln, msg, fix, code])


def parse_soundbank(body: str) -> SoundbankDoc:
    """Parse a soundbank document. The declaration line names the bank;
    every other line is an sfx statement, a note, or a comment."""
    doc = SoundbankDoc("")
    declared = False
    for ln, raw in enumerate((body or "").splitlines(), 1):
        line = raw.strip()
        doc.lines.append(raw)
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        m = _HEAD_RE.match(line)
        head = (m.group(1).lower() if m else "")
        rest = (m.group(2) if m else "")
        if head in ("soundbank", "sfx"):
            if head == "soundbank":
                nm = rest.strip().strip('"').strip("'").split()[0] if rest.strip() else ""
                if not nm:
                    _err(doc, ln, "soundbank needs a name",
                         'soundbank foundry_bank', "NAME")
                    continue
                if not declared:
                    doc.name = nm
                    declared = True
                else:
                    _warn(doc, ln, f"second soundbank declaration '{nm}' ignored",
                          "one bank per document", "DUP")
                continue
            # ---- the sfx statement: same shape as the model track's ----
            words = rest.split()
            if len(words) < 2:
                _err(doc, ln, "sfx needs a name and a voice",
                     'sfx slam boom dur=0.5', "NAME")
                continue
            sname, svoice = words[0], words[1].lower()
            from designbridge import SFX_VOICES
            if svoice not in SFX_VOICES:
                _err(doc, ln, f"unknown sfx voice '{svoice}'",
                     "voices: " + ", ".join(SFX_VOICES), "VOICE")
                continue
            if sname in doc.sfx:
                _err(doc, ln, f"sfx '{sname}' already defined",
                     "use a different name", "DUP")
                continue
            params = {}
            bad = False
            for k, v in _kwargs(rest).items():
                if k == "wave":
                    w = v.strip().lower()
                    if w not in _WAVES:
                        _err(doc, ln, f"sfx wave={v} is not a wave",
                              "wave=sine|square|saw|triangle|noise", "WAVE")
                        bad = True
                    else:
                        params["wave"] = w
                elif k == "sweep":
                    s = v.strip().lower()
                    params["sweep"] = s if s in ("exp", "lin") else "exp"
                elif k in _NUM_KEYS:
                    try:
                        f = float(v)
                    except ValueError:
                        _err(doc, ln, f"sfx {k}={v} is not a number",
                             f"{k}=0.5", "NUM")
                        bad = True
                    else:
                        if k in ("freq", "freq2"):
                            f = max(20, min(12000, f))
                        elif k in ("gain", "noise"):
                            f = max(0, min(1, f))
                        elif k == "dur":
                            f = max(0.01, min(4.0, f))
                        elif k == "attack":
                            f = max(0.001, min(1.0, f))
                        elif k == "decay":
                            f = max(0.01, min(2.0, f))
                        elif k == "tune":
                            f = max(1.0, min(8.0, f))
                        params[k] = f
            if bad:
                continue
            from designbridge import SFXDef
            doc.sfx[sname] = SFXDef(sname, svoice, params, ln)
        elif head == "note":
            doc.notes.append(rest.strip().strip('"'))
        else:
            _err(doc, ln, f"'{head}' is not a soundbank statement",
                 "a bank is sfx <name> <voice> [params] lines (or note \"...\")",
                 "GRAMMAR")
    if not declared:
        _err(doc, 0, "no soundbank declaration",
              'the first line must be:  soundbank <name>', "NAME")
    if declared and not doc.sfx:
        _warn(doc, 0, "the bank has no cues",
              "add sfx lines:  sfx slam boom dur=0.5", "EMPTY")
    return doc


def _kwargs(rest: str) -> dict:
    """key=value pairs off one line (quoted values tolerated)."""
    out = {}
    for m in re.finditer(r"([a-zA-Z_][a-zA-Z_0-9]*)\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s]+)",
                         rest):
        out[m.group(1)] = m.group(2).strip("\"'")
    return out


def soundbank_report(doc: SoundbankDoc) -> str:
    """The report the compile result carries - every cue, resolved, so the
    AI's own document answers 'what did I actually build'."""
    from designbridge import sfx_resolved
    L = ["# SOUND BANK REPORT"]
    L.append(f"name: {doc.name or '(unnamed)'}")
    L.append(f"cues: {len(doc.sfx)}")
    for nm, d in doc.sfx.items():
        r = sfx_resolved(d)
        bits = [f"{k}={r[k]}" for k in ("wave", "freq", "freq2", "dur", "gain")
                if k in r]
        L.append(f'  {nm}: {r.get("voice")} · ' + " ".join(bits))
    for n in doc.notes:
        L.append(f'note: "{n}"')
    if doc.errors:
        L.append(f"ERRORS: {len(doc.errors)}")
        for e in doc.errors:
            L.append(f"  [ERROR] line {e[1]}: {e[2]}")
    if doc.warnings:
        L.append(f"WARNINGS: {len(doc.warnings)}")
        for w in doc.warnings:
            L.append(f"  [WARN] line {w[1]}: {w[2]}")
    return "\n".join(L)


def bank_seconds(doc: SoundbankDoc) -> float:
    """Total rendered length, for the bounds column."""
    from designbridge import sfx_resolved
    from studio.sfxgen import sfx_wav_duration
    try:
        return round(sum(sfx_wav_duration(sfx_resolved(d))
                         for d in doc.sfx.values()), 2)
    except Exception:
        return 0.0
