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

(2026.12.16-5) THE DECLARATION IS LENIENT NOW. The vfx track always
accepted two spellings (`vfxbank x` and `vfx x`), but `sfx foundry_bank`
- the exact mirror - errored twice ("sfx needs a name and a voice" +
"no soundbank declaration"), and a bank with no declaration line at
all errored even when every cue under it was perfect. Both shapes are
legal now: `sfx <name>` on the first line declares the bank (when the
line is not itself a cue - one bare word is a declaration, two are a
name and a voice), and a bank with no declaration at all is NAMED
AFTER ITS FIRST CUE with a warning, not killed with an error. Plus:

  soundbank foundry_bank example=press

`example=<model name>` says which existing model asset this bank is
heard against - the stage loads that model and pulses it while the
cues play, so "the press bank" shows on THE PRESS. The example must
exist as an asset in the workspace; the payload says when it does not.

(2026.12.16-7) THE SHOWCASE DIRECTIVE AND COMPOUND GROUPS, the same
contract the vfx track got:

  soundbank hit_arc_bank
    showcase gate_keeper_sentinel anim=ram_thrust loop=true
    group hit_arc_heavy
      layer thump  wave=triangle freq=140 freq2=28 dur=0.18 gain=0.75 delay=0.00
      layer slash  wave=saw freq=2600 freq2=220 dur=0.14 gain=0.55 noise=0.75 delay=0.00
      layer laser  wave=square freq=4400 freq2=180 dur=0.16 gain=0.60 noise=0.65 tune=6 delay=0.02

`showcase <model> [bone=] [socket=] [anim=] [loop=]` names the rig the
bank is heard against; a GROUP stacks cue layers with millisecond
offsets and plays as ONE cue (the heavy impact's thump-slash-laser
choreography, not three separate buttons). Every layer is a full sfx
recipe with the same voices and params as a standalone cue.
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
        # (2026.12.19-4) the studio's own handling channel, split from the
        # document's grammar errors. See studio/errors.py.
        self.system_errors = []
        self.system_warnings = []
        self.example = ""      # (2026.12.16-5) example=<model> off the declaration
        self.showcase = {}     # (2026.12.16-7) {model, bone, socket, anim, loop}
        self.groups = {}       # (2026.12.16-7) name -> [SFXDef layers] (compound cues)


def _err(doc, ln, msg, fix, code):
    doc.errors.append(["error", ln, msg, fix, code])


def _warn(doc, ln, msg, fix, code):
    doc.warnings.append(["warn", ln, msg, fix, code])


def _bank_example(rest: str) -> str:
    """example=<model> off a declaration line (quoted or bare)."""
    m = re.search(r"\bexample\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s]+)", rest or "")
    if not m:
        return ""
    return m.group(1).strip("\"'").strip()


# (2026.12.16-7) THE SHOWCASE DIRECTIVE - the same parser the vfx track
# uses (`showcase <model> [bone=] [socket=] [anim=] [loop=]`).
def _parse_showcase(rest: str) -> dict:
    from studio.vfxbank import _parse_showcase as _ps
    return _ps(rest)


# (2026.12.16-7) ONE PARAM PARSER for sfx cues and group layers - the
# model track's full vocabulary with the same clamps, plus delay=.
def _parse_sfx_params(kw: dict, doc, ln, what: str):
    params = {}
    bad = False
    for k, v in kw.items():
        if k == "wave":
            w = v.strip().lower()
            if w not in _WAVES:
                _err(doc, ln, f"{what} wave={v} is not a wave",
                      "wave=sine|square|saw|triangle|noise", "WAVE")
                bad = True
            else:
                params["wave"] = w
        elif k == "sweep":
            s = v.strip().lower()
            params["sweep"] = s if s in ("exp", "lin") else "exp"
        elif k in _NUM_KEYS + ("delay",):
            try:
                f = float(v)
            except ValueError:
                _err(doc, ln, f"{what} {k}={v} is not a number",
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
                elif k == "delay":
                    f = max(0, min(2.0, f))
                params[k] = f
    return params, not bad


def parse_soundbank(body: str) -> SoundbankDoc:
    """Parse a soundbank document. The declaration line names the bank;
    every other line is an sfx statement, a note, or a comment.

    (2026.12.16-5) Lenient declarations: `sfx <bankname>` (one bare word
    after the keyword) declares the bank exactly like `soundbank <name>`
    does - the vfx track always accepted its two spellings, and the sfx
    track erroring on its own mirror was a bug the AIs hit constantly.
    A bank with NO declaration line at all is named after its first cue
    and warned, not killed: "the syntax of the sound effects, instead of
    belonging to the model, shouldn't give the error".
    """
    doc = SoundbankDoc("")
    declared = False
    first_real_line = True
    open_group = ""      # (2026.12.16-7) the group currently taking layers
    for ln, raw in enumerate((body or "").splitlines(), 1):
        line = raw.strip()
        doc.lines.append(raw)
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        m = _HEAD_RE.match(line)
        head = (m.group(1).lower() if m else "")
        rest = (m.group(2) if m else "")
        is_first_real = first_real_line
        first_real_line = False
        if head == "showcase":
            sc = _parse_showcase(rest)
            if not sc.get("model"):
                _err(doc, ln, "showcase needs a model name",
                     'showcase gate_keeper_sentinel anim=ram_thrust', "NAME")
                continue
            doc.showcase = sc
            doc.example = sc["model"]
            continue
        if head == "group":
            gname = rest.strip().strip('"').strip("'").split()[0] if rest.strip() else ""
            if not gname:
                _err(doc, ln, "group needs a name",
                     "group hit_arc_heavy", "NAME")
                continue
            if gname in doc.groups or gname in doc.sfx:
                _err(doc, ln, f"group '{gname}' already defined",
                     "use a different name", "DUP")
                continue
            doc.groups[gname] = []
            open_group = gname
            continue
        if head == "layer" and open_group:
            from designbridge import SFX_VOICES
            words = [w for w in rest.split() if "=" not in w]
            # (2026.12.16-7) Two spellings, exactly like the cue statement:
            #   layer <voice> [params]        - named by its voice
            #   layer <name> <voice> [params] - an explicit name
            if not words:
                _err(doc, ln, "layer needs a voice",
                     "layer thump wave=triangle dur=0.18 delay=0", "NAME")
                continue
            if len(words) == 1:
                if words[0].lower() not in SFX_VOICES:
                    _err(doc, ln, f"unknown layer voice '{words[0]}'",
                         "voices: " + ", ".join(SFX_VOICES), "VOICE")
                    continue
                lname, lvoice = words[0], words[0].lower()
            else:
                lname, lvoice = words[0], words[1].lower()
                if lvoice not in SFX_VOICES:
                    _err(doc, ln, f"unknown layer voice '{lvoice}'",
                         "voices: " + ", ".join(SFX_VOICES), "VOICE")
                    continue
            params, ok = _parse_sfx_params(_kwargs(rest), doc, ln,
                                           f"layer '{lname}'")
            if not ok:
                continue
            from designbridge import SFXDef
            doc.groups[open_group].append(SFXDef(lname, lvoice, params, ln))
            continue
        if head in ("soundbank", "sfx", "note", "example"):
            open_group = ""    # any bank-level statement closes the group
        if head == "soundbank":
            nm = rest.strip().strip('"').strip("'").split()[0] if rest.strip() else ""
            if not nm:
                _err(doc, ln, "soundbank needs a name",
                     'soundbank foundry_bank', "NAME")
                continue
            if not declared:
                doc.name = nm
                declared = True
                ex = _bank_example(rest)
                if ex:
                    doc.example = ex
            else:
                _warn(doc, ln, f"second soundbank declaration '{nm}' ignored",
                      "one bank per document", "DUP")
            continue
        if head == "sfx":
            # ---- the sfx statement: same shape as the model track's ----
            words = rest.split()
            bare = [w for w in words if "=" not in w]
            # (2026.12.16-5) `sfx <bankname>` as a DECLARATION: one bare
            # word (no voice, no params) on the first real line names the
            # bank, mirroring `vfx <name>`. Two or more words are a cue.
            if is_first_real and len(bare) == 1 and bare[0] == words[0]:
                if not declared:
                    doc.name = words[0].strip('"\'')
                    declared = True
                    ex = _bank_example(rest)
                    if ex:
                        doc.example = ex
                    continue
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
            if sname in doc.sfx or sname in doc.groups:
                _err(doc, ln, f"sfx '{sname}' already defined",
                     "use a different name", "DUP")
                continue
            # (2026.12.16-7) the shared param parser - same vocabulary as
            # the model track, plus delay= so a standalone cue can be a
            # one-layer group when the engine stacks it.
            params, ok = _parse_sfx_params(_kwargs(rest), doc, ln, f"sfx '{sname}'")
            if not ok:
                continue
            from designbridge import SFXDef
            doc.sfx[sname] = SFXDef(sname, svoice, params, ln)
        elif head == "note":
            doc.notes.append(rest.strip().strip('"'))
        elif head == "example":
            # example press  /  example "press" - the display model, as
            # its own statement instead of a param on the declaration.
            t = rest.strip()
            if t.startswith(('"', "'")) and t[1:].find(t[0]) != -1:
                ex = t[1:t[1:].find(t[0]) + 1].strip()   # a quoted name keeps its spaces
            else:
                ex = t.split()[0] if t else ""
            if ex:
                doc.example = ex
                # (2026.12.16-7) example= is showcase's short form.
                if not doc.showcase:
                    doc.showcase = {"model": ex}
            else:
                _warn(doc, ln, "example needs a model name",
                      'example press', "NAME")
        else:
            _err(doc, ln, f"'{head}' is not a soundbank statement",
                 "a bank is sfx <name> <voice> [params] lines (or note \"...\", "
                 "showcase <model> [anim=], group + layer)",
                 "GRAMMAR")
    # (2026.12.16-7) GROUP SANITY, the same contract as the vfx track.
    for gname, layers in list(doc.groups.items()):
        if not layers:
            _warn(doc, 0, f"group '{gname}' has no layers",
                  "add layer lines under it:  layer thump dur=0.18 delay=0", "EMPTY")
            del doc.groups[gname]
            continue
        for layer in layers:
            if layer.name in doc.sfx:
                _warn(doc, layer.line, f"layer '{layer.name}' shares its name "
                      f"with a cue - sfx={gname} plays the GROUP, the cue keeps "
                      "its own name", "rename one of them", "DUP")
    if not declared:
        # (2026.12.16-5) No declaration line: the bank still IS one - every
        # cue under it parsed fine - so it is NAMED AFTER ITS FIRST CUE and
        # warned, not killed with an error. "sfx slam boom ..." pasted bare
        # is a bank the operator can hear half a second later.
        if doc.sfx:
            doc.name = next(iter(doc.sfx))
            _warn(doc, 0, f"no soundbank declaration - named '{doc.name}' "
                  "after its first cue",
                  'add a first line:  soundbank ' + (doc.name or "bank"), "NAME")
        elif doc.groups:
            doc.name = next(iter(doc.groups))
            _warn(doc, 0, f"no soundbank declaration - named '{doc.name}' "
                  "after its first group",
                  'add a first line:  soundbank ' + (doc.name or "bank"), "NAME")
        else:
            _err(doc, 0, "no soundbank declaration",
                  'the first line must be:  soundbank <name>', "NAME")
    if declared and not doc.sfx and not doc.groups:
        _warn(doc, 0, "the bank has no cues",
              "add sfx lines:  sfx slam boom dur=0.5", "EMPTY")
    # (2026.12.16-7) example= is showcase's short form wherever it was
    # written - declaration, statement or param.
    if not doc.showcase and doc.example:
        doc.showcase = {"model": doc.example}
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
    AI's own document answers 'what did I actually build'.

    (2026.12.16-7) The report also carries the showcase directive, the
    compound groups, and per-cue telemetry from the same synth the WAV
    export renders from: peak/RMS dBFS, clipping PASS/FAIL and an ASCII
    amplitude envelope, so an AI that cannot HEAR the studio can still
    judge whether gain=0.6 clips against the bass thump."""
    from designbridge import sfx_resolved
    from studio.telemetry import sfx_telemetry
    L = ["# SOUND BANK REPORT"]
    L.append(f"name: {doc.name or '(unnamed)'}")
    L.append(f"cues: {len(doc.sfx)}" + (f" · groups: {len(doc.groups)}" if doc.groups else ""))
    sc = doc.showcase or {}
    if sc.get("model"):
        bits = [f"showcase {sc['model']}"]
        for k in ("socket", "bone", "anim"):
            if sc.get(k):
                bits.append(f"{k}={sc[k]}")
        if sc.get("loop"):
            bits.append("loop=true")
        L.append(" · ".join(bits) + "  (the stage shows this asset while the bank plays)")
    elif getattr(doc, "example", ""):
        L.append(f"example model: {doc.example} (the stage shows this asset "
                 "while the bank plays)")
    for nm, d in doc.sfx.items():
        r = sfx_resolved(d)
        bits = [f"{k}={r[k]}" for k in ("wave", "freq", "freq2", "dur", "gain")
                if k in r]
        L.append(f'  {nm}: {r.get("voice")} · ' + " ".join(bits))
        try:
            L.append("    " + sfx_telemetry(r, nm).replace("\n", "\n    "))
        except Exception:
            pass
    for gname, layers in doc.groups.items():
        L.append(f"  {gname}: GROUP · {len(layers)} layer(s)")
        for layer in layers:
            r = sfx_resolved(layer)
            L.append(f'    +{float(r.get("delay") or 0):.2f}s {layer.name}: '
                     f'{r.get("voice")} · dur={r.get("dur")} gain={r.get("gain")}')
    for n in doc.notes:
        L.append(f'note: "{n}"')
    if doc.errors:
        L.append(f"SYNTAX ERRORS - the document's grammar: {len(doc.errors)}")
        for e in doc.errors:
            L.append(f"  [SYNTAX] line {e[1]}: {e[2]}")
    if doc.warnings:
        L.append(f"AUTHOR NOTES: {len(doc.warnings)}")
        for w in doc.warnings:
            L.append(f"  [NOTE] line {w[1]}: {w[2]}")
    if getattr(doc, "system_errors", None):
        L.append(f"SYSTEM ERRORS - the studio's handling: {len(doc.system_errors)}")
        for e in doc.system_errors:
            L.append(f"  [SYSTEM] line {e[1]}: {e[2]}")
    if getattr(doc, "system_warnings", None):
        L.append("SYSTEM NOTES:")
        for w in doc.system_warnings:
            L.append(f"  [SYSTEM-NOTE] line {w[1]}: {w[2]}")
    return "\n".join(L)


def group_payload(doc: SoundbankDoc) -> dict:
    """(2026.12.16-7) The groups as engine-ready payloads: each a name and
    its layers resolved (with delay), so one cue plays the choreography."""
    from designbridge import sfx_resolved
    from studio.sfxgen import sfx_wav_duration
    out = {}
    for gname, layers in doc.groups.items():
        out[gname] = {
            "layers": [sfx_resolved(l) for l in layers],
            "seconds": round(max(sfx_wav_duration(sfx_resolved(l))
                                 + float(sfx_resolved(l).get("delay") or 0)
                                 for l in layers), 3),
        }
    return out


def bank_seconds(doc: SoundbankDoc) -> float:
    """Total rendered length, for the bounds column.
    (2026.12.16-7) Groups count their LONGEST layer stack, not the sum."""
    from designbridge import sfx_resolved
    from studio.sfxgen import sfx_wav_duration
    try:
        total = sum(sfx_wav_duration(sfx_resolved(d))
                    for d in doc.sfx.values())
        for layers in doc.groups.values():
            total += max(sfx_wav_duration(sfx_resolved(l))
                         + float(sfx_resolved(l).get("delay") or 0)
                         for l in layers)
        return round(total, 2)
    except Exception:
        return 0.0
