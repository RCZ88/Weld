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

(2026.12.16-5) THE DECLARATION IS LENIENT NOW, exactly like the sound
bank's: `fx <name>` on the first line declares the bank (one bare word
is a declaration, two are a name and a kind), and a bank with no
declaration line at all is NAMED AFTER ITS FIRST EFFECT with a warning
instead of dying as "no vfxbank declaration". Plus the display model:

  vfxbank foundry_fx example=press

`example=<model name>` says which existing model asset these effects
are shown ON - the stage loads that model and fires the bank's effects
against it, so "the press pack" detonates on THE PRESS. The example
must exist as an asset in the workspace; the payload says when it does
not, and the AI is told the workspace's model names so it can pick a
real one.

(2026.12.16-7) THE SHOWCASE DIRECTIVE - example= grew up. A bank can
declare, on its own line, not just WHICH model carries it but WHERE on
the model (bone or socket), WHICH clip demonstrates it, and whether the
demonstration loops:

  vfxbank arc_overlord_fx
    showcase gate_keeper_sentinel socket=ram_tip anim=ram_thrust loop=true
    fx trail_arc_slash trail color=#1CE8FF color2=#FFFFFF size=2.2 count=10

The compiler validates what it can (the model must exist as an asset;
the socket/bone/anim are resolved against that model by the payload),
and the compiled manifest carries "showcase": {model, bone, socket,
anim, loop} so both the AI and the Studio viewport know which rig the
bank belongs on. `example=` still works and is exactly
`showcase <model>` in short form.

(2026.12.16-7) COMPOUND GROUPS. One fx = one recipe, so a heavy impact
was three separate triggers. A GROUP stacks layers with millisecond
offsets and fires as ONE cue:

  group impact_arc_overload
    layer flash  color=#FFFFFF size=7.0 life=0.10 delay=0.00
    layer bolt   color=#1CE8FF segments=7 jitter=2.4 count=4 life=0.18 delay=0.01
    layer spark  color=#FFFFFF count=28 speed=80 spread=60 life=0.30 delay=0.02

Every layer is a full fx recipe (including the bolt/ribbon kinds and
the ramp/size_curve/drag over-lifetime curves); the group is the cue an
event names with fx=impact_arc_overload. Two new primitives ride the
same round: `bolt` (jagged branching lightning) and `ribbon` (a tapered
continuous slash wave).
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
        self.example = ""      # (2026.12.16-5) example=<model> off the declaration
        self.showcase = {}     # (2026.12.16-7) {model, bone, socket, anim, loop}
        self.groups = {}       # (2026.12.16-7) name -> [FXDef layers] (compound cues)
        # (2026.12.19-4) THE ERROR-CLASS SPLIT: the studio's own handling
        # failures ride here, separately from the document's grammar
        # errors (self.errors). Empty means the studio handled this bank
        # cleanly - it says nothing about the grammar.
        self.system_errors = []
        self.system_warnings = []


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


# (2026.12.16-7) THE SHOWCASE DIRECTIVE'S PARAMS. `showcase <model>
# [bone=] [socket=] [anim=] [loop=true|false]` - the model is the first
# bare word (quoted tolerated), the rest are key=value.
def _parse_showcase(rest: str) -> dict:
    out = {}
    t = (rest or "").strip()
    if t.startswith('"') and t[1:].find('"') != -1:
        model = t[1:t[1:].find('"') + 1].strip()
        tail = t[t[1:].find('"') + 2:]
    elif t.startswith("'") and t[1:].find("'") != -1:
        model = t[1:t[1:].find("'") + 1].strip()
        tail = t[t[1:].find("'") + 2:]
    else:
        parts = t.split()
        model = parts[0] if parts else ""
        tail = t[len(model):] if model else ""
    if model:
        out["model"] = model
    for m in re.finditer(r"\b(bone|socket|anim)\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s]+)",
                         tail or ""):
        out[m.group(1)] = m.group(2).strip("\"'").strip()
    lm = re.search(r"\bloop\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s]+)", tail or "")
    if lm:
        out["loop"] = lm.group(1).strip("\"'").strip().lower() in ("true", "yes", "1", "on")
    return out


# (2026.12.16-7) ONE PARAM PARSER for fx statements and group layers -
# the model track's full vocabulary (colour/dir/count/fade) plus the new
# bolt/ribbon shaping and over-lifetime curves, with the same clamps.
def _parse_fx_params(kw: dict, doc, ln, what: str):
    """Validate one fx/layer param set. Returns (params, ok)."""
    from designbridge import (FX_PARAMS, FX_NUM_CLAMPS, parse_fx_stops,
                              parse_color, hex_of)
    params = {}
    for k, v in kw.items():
        if k in ("color", "color2"):
            c = v.strip()
            if not _COLOR_RE.match(c):
                _err(doc, ln, f"{what} {k}={v} is not a colour",
                     "color=#ffd34d", "COLOR")
                return params, False
            params[k] = "#" + c.lstrip("#").lower()
        elif k == "dir":
            t = _tuple(v)
            if not t:
                _err(doc, ln, f"{what} dir={v} is not a direction",
                     "dir=(0,1,0)", "NUM")
                return params, False
            params["dir"] = t
        elif k == "count":
            try:
                params[k] = max(1, min(64, int(float(v))))
            except ValueError:
                _err(doc, ln, f"{what} count={v} is not a number",
                     "count=16", "NUM")
                return params, False
        elif k in ("fade", "hitstop_freeze"):
            params[k] = str(v).lower() in ("true", "yes", "1", "on")
        elif k in ("ramp", "size_curve"):
            stops, err = parse_fx_stops(v, color=(k == "ramp"))
            if err:
                _err(doc, ln, f"{what} {k}={v}: {err}",
                     "ramp=(0:#FFFFFF, 0.5:#1CE8FF, 1:#1E3A8A)"
                     if k == "ramp" else "size_curve=(0:0.4, 0.15:1.3, 1:0.0)",
                     "NUM")
                return params, False
            params[k] = stops
        elif k == "texture":
            t = str(v).strip().strip("\"'")
            if not re.fullmatch(r"[A-Za-z0-9_\-]{1,48}", t):
                _err(doc, ln, f"{what} texture={v} is not a texture name",
                     "texture=arc_slash_png", "NAME")
                return params, False
            params[k] = t
        elif k in FX_NUM_CLAMPS:
            lo, hi = FX_NUM_CLAMPS[k]
            try:
                params[k] = max(lo, min(hi, float(v)))
            except ValueError:
                _err(doc, ln, f"{what} {k}={v} is not a number",
                     f"{k}=2.5", "NUM")
                return params, False
        else:
            _warn(doc, ln, f"{what} ignores unknown param '{k}'",
                  "known: " + ", ".join(FX_PARAMS), "PARAM")
    return params, True


def parse_vfxbank(body: str) -> VfxDoc:
    """Parse a vfxbank document. The declaration line names the bank;
    every other line is an fx statement, a note, or a comment. The
    statement grammar is byte-for-byte the model track's fx statement.

    (2026.12.16-5) Lenient declarations: `fx <name>` (one bare word after
    the keyword, on the first real line) declares the bank, and a bank
    with no declaration at all is named after its first effect with a
    warning - the same contract the sound bank got this round.
    """
    from designbridge import FX_KINDS, FXDef

    doc = VfxDoc("")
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
            # (2026.12.16-7) showcase <model> [bone=] [socket=] [anim=]
            # [loop=] - the grown-up example=. The model must exist as an
            # asset; the payload resolves socket/bone/anim against it and
            # says when one does not fit.
            sc = _parse_showcase(rest)
            if not sc.get("model"):
                _err(doc, ln, "showcase needs a model name",
                     'showcase gate_keeper_sentinel socket=ram_tip anim=ram_thrust',
                     "NAME")
                continue
            if sc.get("bone") and sc.get("socket"):
                _warn(doc, ln, "showcase names both bone= and socket= - "
                      "the socket wins (it carries its own bone)",
                      "keep the one you mean", "AMBIG")
            doc.showcase = sc
            doc.example = sc["model"]
            continue
        if head == "group":
            # (2026.12.16-7) a compound cue: layers with millisecond
            # offsets, fired as one. Opens the group; layer lines under it
            # land inside; any fx/note/showcase closes it.
            gname = rest.strip().strip('"').strip("'").split()[0] if rest.strip() else ""
            if not gname:
                _err(doc, ln, "group needs a name",
                     "group impact_arc_overload", "NAME")
                continue
            if gname in doc.groups or gname in doc.fx:
                _err(doc, ln, f"group '{gname}' already defined",
                     "use a different name", "DUP")
                continue
            doc.groups[gname] = []
            open_group = gname
            continue
        if head == "layer" and open_group:
            from designbridge import FX_KINDS as _FK
            words = [w for w in rest.split() if "=" not in w]
            # (2026.12.16-7) Two spellings, exactly like the fx statement:
            #   layer <kind> [params]        - the layer is named by its kind
            #   layer <name> <kind> [params] - an explicit name when two
            #                                 layers share a kind
            if not words:
                _err(doc, ln, "layer needs a kind",
                     "layer bolt color=#1CE8FF segments=7 delay=0.01", "NAME")
                continue
            if len(words) == 1:
                if words[0].lower() not in _FK:
                    _err(doc, ln, f"unknown layer kind '{words[0]}'",
                         "kinds: " + ", ".join(_FK), "KIND")
                    continue
                lname, lkind = words[0], words[0].lower()
            else:
                lname, lkind = words[0], words[1].lower()
                if lkind not in _FK:
                    _err(doc, ln, f"unknown layer kind '{lkind}'",
                         "kinds: " + ", ".join(_FK), "KIND")
                    continue
            params, ok = _parse_fx_params(_kwargs(rest), doc, ln,
                                          f"layer '{lname}'")
            if not ok:
                continue
            doc.groups[open_group].append(FXDef(lname, lkind, params, ln))
            continue
        if head in ("vfxbank", "vfx", "fx", "note", "example"):
            open_group = ""    # any bank-level statement closes the group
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
                    ex = _bank_example(rest)
                    if ex:
                        doc.example = ex
                else:
                    _warn(doc, ln, f"second vfxbank declaration '{nm}' ignored",
                          "one bank per document", "DUP")
                continue
            # ---- the fx statement: same shape as the model track's ----
            # (2026.12.16-5) `fx <bankname>` as a DECLARATION: one bare
            # word on the first real line names the bank; two words are
            # an effect name and kind.
            words = rest.split()
            bare = [w for w in words if "=" not in w]
            if is_first_real and len(bare) == 1 and bare[0] == words[0]:
                if not declared:
                    doc.name = words[0].strip("\"'")
                    declared = True
                    ex = _bank_example(rest)
                    if ex:
                        doc.example = ex
                    continue
            kw = dict(_kwargs(rest))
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
            if fname in doc.fx or fname in doc.groups:
                _err(doc, ln, f"fx '{fname}' already defined",
                     "use a different name", "DUP")
                continue
            # (2026.12.16-7) the shared param parser - the model track's
            # full vocabulary plus bolt/ribbon shaping and the
            # over-lifetime curves, in both the bank and its layers.
            params, ok = _parse_fx_params(kw, doc, ln, f"fx '{fname}'")
            if not ok:
                continue
            doc.fx[fname] = FXDef(fname, fkind, params, ln)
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
                # (2026.12.16-7) example= is showcase's short form: a bare
                # model with no attachment - keep the richer directive if
                # one already said more.
                if not doc.showcase:
                    doc.showcase = {"model": ex}
            else:
                _warn(doc, ln, "example needs a model name",
                      'example press', "NAME")
        else:
            _err(doc, ln, f"'{head}' is not a vfxbank statement",
                 "a bank is fx <name> <kind> [params] lines (or note \"...\", "
                 "showcase <model> [socket=] [anim=], group + layer)",
                 "GRAMMAR")
    # (2026.12.16-7) GROUP SANITY. A group nobody filled is dead weight;
    # a layer name colliding with an fx name makes fx= ambiguous.
    for gname, layers in list(doc.groups.items()):
        if not layers:
            _warn(doc, 0, f"group '{gname}' has no layers",
                  "add layer lines under it:  layer flash life=0.1 delay=0", "EMPTY")
            del doc.groups[gname]
            continue
        for layer in layers:
            if layer.name in doc.fx:
                _warn(doc, layer.line, f"layer '{layer.name}' shares its name "
                      f"with an fx - fx={gname} fires the GROUP, the fx keeps "
                      "its own name", "rename one of them", "DUP")
    if not declared:
        # (2026.12.16-5) No declaration line: the bank still IS one - every
        # effect under it parsed fine - so it is NAMED AFTER ITS FIRST
        # EFFECT and warned, not killed with an error.
        if doc.fx:
            doc.name = next(iter(doc.fx))
            _warn(doc, 0, f"no vfxbank declaration - named '{doc.name}' "
                  "after its first effect",
                  "add a first line:  vfxbank " + (doc.name or "bank"), "NAME")
        elif doc.groups:
            doc.name = next(iter(doc.groups))
            _warn(doc, 0, f"no vfxbank declaration - named '{doc.name}' "
                  "after its first group",
                  "add a first line:  vfxbank " + (doc.name or "bank"), "NAME")
        else:
            _err(doc, 0, "no vfxbank declaration",
                 "the first line must be:  vfxbank <name>", "NAME")
    if declared and not doc.fx and not doc.groups:
        _warn(doc, 0, "the bank has no effects",
              "add fx lines:  fx slam_shock ring count=30", "EMPTY")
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
    the AI's own document answers 'what did I actually build'.

    (2026.12.16-7) The report also carries the showcase directive and the
    compound groups, plus - per effect - the compile telemetry: peak
    particle count, brightest frame and an ASCII filmstrip of the effect's
    life, so an AI that cannot SEE the stage can still judge whether
    speed=75 overshoots or size=9 whites out the frame."""
    from designbridge import fx_resolved
    from studio.telemetry import fx_telemetry
    L = ["# VFX BANK REPORT"]
    L.append(f"name: {doc.name or '(unnamed)'}")
    L.append(f"effects: {len(doc.fx)}" + (f" · groups: {len(doc.groups)}" if doc.groups else ""))
    sc = doc.showcase or {}
    if sc.get("model"):
        bits = [f"showcase {sc['model']}"]
        if sc.get("socket"):
            bits.append(f"socket={sc['socket']}")
        if sc.get("bone"):
            bits.append(f"bone={sc['bone']}")
        if sc.get("anim"):
            bits.append(f"anim={sc['anim']}")
        if sc.get("loop"):
            bits.append("loop=true")
        L.append(" · ".join(bits) + "  (the stage fires these effects on this asset)")
    elif getattr(doc, "example", ""):
        L.append(f"example model: {doc.example} (the stage fires these "
                 "effects on this asset)")
    for nm, d in doc.fx.items():
        r = fx_resolved(d)
        bits = [f"{k}={r[k]}" for k in ("count", "speed", "life", "size", "color")
                if k in r]
        L.append(f'  {nm}: {r.get("kind")} · ' + " ".join(bits))
        try:
            L.append("    " + fx_telemetry(r).replace("\n", "\n    "))
        except Exception:
            pass
    for gname, layers in doc.groups.items():
        L.append(f"  {gname}: GROUP · {len(layers)} layer(s)")
        for layer in layers:
            r = fx_resolved(layer)
            L.append(f'    +{float(r.get("delay") or 0):.2f}s {layer.name}: '
                     f'{r.get("kind")} · life={r.get("life")} count={r.get("count")}')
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
    # (2026.12.19-4) the studio's own channel, printed separately and
    # labelled as such - never mixed into the grammar rows above.
    if getattr(doc, "system_errors", None):
        L.append(f"SYSTEM ERRORS - the studio's handling: {len(doc.system_errors)}")
        for e in doc.system_errors:
            L.append(f"  [SYSTEM] line {e[1]}: {e[2]}")
    if getattr(doc, "system_warnings", None):
        L.append("SYSTEM NOTES:")
        for w in doc.system_warnings:
            L.append(f"  [SYSTEM-NOTE] line {w[1]}: {w[2]}")
    return "\n".join(L)


def bank_seconds(doc: VfxDoc) -> float:
    """Total played length (sum of the effects' lives), for the bounds
    column - the same idea as the sound bank's seconds of audio.
    (2026.12.16-7) Groups count their LONGEST layer stack, not the sum -
    layers play in parallel with offsets."""
    from designbridge import fx_resolved
    try:
        total = sum(float(fx_resolved(d).get("life") or 0.4)
                    for d in doc.fx.values())
        for layers in doc.groups.values():
            total += max((float(fx_resolved(l).get("life") or 0.4)
                          + float(fx_resolved(l).get("delay") or 0))
                         for l in layers)
        return round(total, 2)
    except Exception:
        return 0.0


def group_payload(doc: VfxDoc) -> dict:
    """(2026.12.16-7) The groups as engine-ready payloads: each a name and
    its layers resolved (with delay), so a consumer fires one cue and the
    millisecond offsets do the choreography."""
    from designbridge import fx_resolved
    out = {}
    for gname, layers in doc.groups.items():
        out[gname] = {
            "layers": [fx_resolved(l) for l in layers],
            "seconds": round(max((float(fx_resolved(l).get("life") or 0.4)
                                  + float(fx_resolved(l).get("delay") or 0))
                                 for l in layers), 3),
        }
    return out
