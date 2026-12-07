"""THE VFX TRACK - a visual effects bank as a first-class asset.

"i think i describe the wrong thing, it should be VFX for SFX. it should
be visual not sound effect... just split the ui options into two so like
select them. the important part is the visuals."

The `fx` statement already lived inside model documents - a rig could
carry its own particle recipes, and the viewport rendered them when an
event fired. But there was no way to author VISUAL EFFECTS as the asset
itself: no track, no grammar door, no preview of its own, no export of
its own. This module is that track, the visual sibling of the sound bank:

  vfxbank foundry_fx
    fx slam_shock   ring    count=30 speed=40 color=#7dd3fc color2=#e0f2fe
    fx press_spark  spark   count=24 speed=70 spread=25 gravity=60 color=#ffd34d
    fx steam_vent   smoke   count=12 up=10 life=1.1 color=#cfd8dc
    note "the press pack - every burst tuned to the foundry"

A vfxbank document is nothing but fx statements (plus notes and
comments). It parses with the SAME kind vocabulary and the SAME
parameter ranges the model track's fx statements use (designbridge.py
FX_KINDS / FX_DEFAULTS / fx_resolved), so an AI that learned one knows
the other. The viewport previews every effect live - on the card as a
looping mini render and on the stage with one click - and the export
(fmt 'vfx', studio/storage/exports.py build_vfx_zip) ships the resolved
definitions as engine-readable JSON with a manifest.
"""

from __future__ import annotations

import re

_HEAD_RE = re.compile(r"^([a-z_][a-z_0-9]*)\b\s*(.*)$", re.IGNORECASE)
_NUM_KEYS = ("size", "life", "speed", "spread", "gravity", "up", "width", "radius")
_COLOR_RE = re.compile(r"^#?[0-9a-fA-F]{6}$")
_SAFENAME = re.compile(r"[^A-Za-z0-9_.-]+")


def safe_fx_name(name: str) -> str:
    """An effect name that is safe as a file name, empty never."""
    s = _SAFENAME.sub("_", str(name or "").strip()).strip("._-")
    return s[:48] or "effect"


class VfxDoc:
    """The parsed bank: name + effects, wearing the FXDef shape the rest
    of the studio already reads (doc.fx[name] with .kind and .params) -
    exactly the SFXDef contract the sound bank wears."""

    def __init__(self, name: str):
        self.name = name
        self.fx = {}
        self.notes = []
        self.errors = []
        self.warnings = []
        self.lines = []


def _err(doc, ln, msg, fix, code):
    doc.errors.append(["error", ln, msg, fix, code])


def _warn(doc, ln, msg, fix, code):
    doc.warnings.append(["warn", ln, msg, fix, code])


def parse_vfxbank(body: str) -> VfxDoc:
    """Parse a vfxbank document. The declaration line names the bank;
    every other line is an fx statement, a note, or a comment. The
    statement grammar is byte-for-byte the model track's fx statement."""
    from designbridge import FX_KINDS, FXDef

    doc = VfxDoc("")
    declared = False
    for ln, raw in enumerate((body or "").splitlines(), 1):
        line = raw.strip()
        doc.lines.append(raw)
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        m = _HEAD_RE.match(line)
        head = (m.group(1).lower() if m else "")
        rest = (m.group(2) if m else "")
        if head in ("vfxbank", "vfx", "fx"):
            if head in ("vfxbank", "vfx"):
                nm = rest.strip().strip('"').strip("'").split()[0] if rest.strip() else ""
                if not nm:
                    _err(doc, ln, "vfxbank needs a name",
                         "vfxbank foundry_fx", "NAME")
                    continue
                if not declared:
                    doc.name = nm
                    declared = True
                else:
                    _warn(doc, ln, f"second vfxbank declaration '{nm}' ignored",
                          "one bank per document", "DUP")
                continue
            # ---- the fx statement: same shape as the model track's ----
            kw = dict(_kwargs(rest))
            words = rest.split()
            words = [w for w in words if "=" not in w]
            if len(words) < 2:
                _err(doc, ln, "fx needs a name and a kind",
                     "fx slam_shock ring count=30", "NAME")
                continue
            fname, fkind = words[0], words[1].lower()
            if fkind not in FX_KINDS:
                _err(doc, ln, f"unknown fx kind '{fkind}'",
                     "kinds: " + ", ".join(FX_KINDS), "KIND")
                continue
            if fname in doc.fx:
                _err(doc, ln, f"fx '{fname}' already defined",
                     "use a different name", "DUP")
                continue
            params = {}
            bad = False
            for k, v in kw.items():
                if k in ("color", "color2"):
                    c = v.strip()
                    if not _COLOR_RE.match(c):
                        _err(doc, ln, f"fx {k}={v} is not a colour",
                             "color=#ffd34d", "COLOR")
                        bad = True
                        continue
                    params[k] = "#" + c.lstrip("#").lower()
                elif k == "dir":
                    t = _tuple(v)
                    if not t:
                        _err(doc, ln, f"fx dir={v} is not a direction",
                             "dir=(0,1,0)", "NUM")
                        bad = True
                        continue
                    params["dir"] = t
                elif k == "count":
                    try:
                        params[k] = max(1, min(64, int(float(v))))
                    except ValueError:
                        _err(doc, ln, f"fx count={v} is not a number",
                             "count=16", "NUM")
                        bad = True
                elif k == "fade":
                    params[k] = str(v).lower() in ("true", "yes", "1", "on")
                elif k in _NUM_KEYS:
                    try:
                        f = float(v)
                    except ValueError:
                        _err(doc, ln, f"fx {k}={v} is not a number",
                             f"{k}=2.5", "NUM")
                        bad = True
                    else:
                        if k == "life":
                            f = max(0.02, min(6.0, f))
                        elif k == "spread":
                            f = max(0.0, min(90.0, f))
                        elif k == "count":
                            pass
                        params[k] = f
                else:
                    from designbridge import FX_PARAMS
                    _warn(doc, ln, f"fx '{fname}' ignores unknown param '{k}'",
                          "known: " + ", ".join(FX_PARAMS), "PARAM")
            if bad:
                continue
            doc.fx[fname] = FXDef(fname, fkind, params, ln)
        elif head == "note":
            doc.notes.append(rest.strip().strip('"'))
        else:
            _err(doc, ln, f"'{head}' is not a vfxbank statement",
                 "a bank is fx <name> <kind> [params] lines (or note \"...\")",
                 "GRAMMAR")
    if not declared:
        _err(doc, 0, "no vfxbank declaration",
             "the first line must be:  vfxbank <name>", "NAME")
    if declared and not doc.fx:
        _warn(doc, 0, "the bank has no effects",
              "add fx lines:  fx slam_shock ring count=30", "EMPTY")
    return doc


def _kwargs(rest: str) -> dict:
    """key=value pairs off one line (quoted values tolerated)."""
    out = {}
    for m in re.finditer(r"([a-zA-Z_][a-zA-Z_0-9]*)\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s]+)",
                         rest):
        out[m.group(1)] = m.group(2).strip("\"'")
    return out


def _tuple(v: str):
    """A (x, y, z) tuple off one value, tolerant of brackets and spaces."""
    nums = re.findall(r"-?\d+(?:\.\d+)?", str(v or ""))
    if len(nums) < 3:
        return None
    try:
        return tuple(float(n) for n in nums[:3])
    except ValueError:
        return None


def vfxbank_report(doc: VfxDoc) -> str:
    """The report the compile result carries - every effect, resolved, so
    the AI's own document answers 'what did I actually build'."""
    from designbridge import fx_resolved
    L = ["# VFX BANK REPORT"]
    L.append(f"name: {doc.name or '(unnamed)'}")
    L.append(f"effects: {len(doc.fx)}")
    for nm, d in doc.fx.items():
        r = fx_resolved(d)
        bits = [f"{k}={r[k]}" for k in ("count", "speed", "life", "size", "color")
                if k in r]
        L.append(f'  {nm}: {r.get("kind")} · ' + " ".join(bits))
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


def bank_seconds(doc: VfxDoc) -> float:
    """Total played length (sum of the effects' lives), for the bounds
    column - the same idea as the sound bank's seconds of audio."""
    from designbridge import fx_resolved
    try:
        return round(sum(float(fx_resolved(d).get("life") or 0.4)
                         for d in doc.fx.values()), 2)
    except Exception:
        return 0.0
