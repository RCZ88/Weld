"""The master asset-build prompt and its sections

Split from the original single-file studio_server.py; the code is unchanged,
only reorganised. See studio/README_STUDIO.md for the module map.
"""

import argparse
import base64
import datetime
import io
import json
import os
import re
import shutil
import sqlite3
import struct
import sys
import urllib.error
import urllib.request
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from studio.blockshape import blockshape_block
from studio.compile_bridge import HAS_DESIGNBRIDGE, db_core
from studio.dsl import TRACK_KINDS, detect_kind_from_source, resolve_kind
from studio.guides import CORE_12, GOTCHAS, STRUCTURE_GRAMMAR, STYLE_KNOWN_KEYS, SYSTEM_CONTEXT, _FORM_NOTE
from studio.palette import nearest_in_palette, palette_of, palette_table
from studio.styles import DETAIL_NOTE, clips_block, normalize_style, size_budget_note, slot_block, style_constraints_text, texture_target_block



def zones_prompt(name: str, size, zones: list, levels: list) -> str:
    """Ask for the interior to be named, on a building that already exists.

    A building is not one object, but until a document says where its floors
    and rooms are there is nothing to look inside: the viewer can only slice
    it by height and guess. These are annotations only - no geometry changes
    - so an older structure can gain an interior without being rebuilt.
    """
    L = [f'Add interior ZONES to the structure "{name}". Do not change the building.',
         "",
         "Return ONLY `zone` lines. No materials, no rooms, no boxes, no place.",
         "Anything else you send will be ignored.",
         "",
         "SYNTAX",
         '  zone "<name>" (x1,y1,z1) (x2,y2,z2) kind=interior|exterior|shell|roof level=N',
         "",
         "WHAT A ZONE IS FOR",
         "  It names a part of the building so it can be looked at on its own:",
         "  a floor, a room, a stairwell, the outer shell. The viewer shows one",
         "  zone at a time and fades the rest, which is how you see inside.",
         "",
         "RULES",
         "  kind=interior  a space people occupy. These are what you look into.",
         "  kind=shell     the outer walls and roof as one piece. Give exactly one,",
         "                 covering the whole footprint, so the viewer can hide it.",
         "  kind=roof      the top, if it is worth hiding separately from the shell.",
         "  kind=exterior  a balcony, a platform, a yard - outside but part of the build.",
         "  level=N        storey number from the ground up, 0 for the ground floor.",
         "                 Two zones on the same storey share a level.",
         "  Zones may overlap; the shell overlaps everything by design.",
         "  Name them as a person would: \"ground floor\", \"furnace room\",",
         "  \"upper gallery\", \"stair shaft\". Not \"zone_1\".",
         "",
         f"THE BUILDING YOU ARE ANNOTATING is {size[0]} x {size[1]} x {size[2]}"
         " (x by height by z).",
         "Occupied heights: " + (", ".join(f"y={y}" for y in levels[:24]) if levels else "none"),
         "Use the heights to find the floors: a run of solid cells with empty",
         "space above it is a storey.",
         ]
    if zones:
        L += ["", "It already declares: "
              + ", ".join(f'{z["name"]} (level {z["level"]}, {z["kind"]})' for z in zones),
              "Re-sending a name replaces it; any you leave out are kept."]
    L += ["", "WORKED EXAMPLE",
          'zone "ground floor" (0,0,0) (19,5,19) kind=interior level=0',
          'zone "furnace room" (12,0,2) (19,5,9) kind=interior level=0',
          'zone "upper gallery" (0,6,0) (19,10,19) kind=interior level=1',
          'zone "outer shell" (0,0,0) (19,11,19) kind=shell level=0']
    return "\n".join(L)



def lock_dims_line(style: dict, kind: str = "model") -> str:
    """The Shape Control values written as one readable clause.

    Scoped by track, because proportions and symmetry are box controls: on a
    texture they are not merely irrelevant, they actively mislead - a locked
    'symmetry none' reads as an instruction not to make a symmetrical tile.
    """
    t = normalize_style(style)
    bits = [f"complexity {t['complexity']} of 5", f"{t['detail']} detail"]
    if kind in ("model", "prop"):
        bits += [f"{t['proportions']} proportions", f"symmetry {t['symmetry']}"]
    return ", ".join(bits)



def style_lock_text(lock: str, style: dict = None, kind: str = "model") -> str:
    """The standing art direction, marked as binding across every round.

    This is repeated in full on every prompt rather than stated once at the
    start of a chat. Style drift is silent - no compiler error catches "the
    palette is wrong" or "this mob does not match the other forty" - so the
    one instruction that cannot be checked afterwards is the one that has to
    be restated every time. It also keeps each prompt self-contained, so a
    round can be pasted into a brand-new chat and still come back on-style.
    """
    body = (lock or "").strip()
    if not body:
        return ""
    lines = [
        "STANDING ART DIRECTION - applies to every asset in this project",
        "  These rules are locked. They are not part of this round's request and",
        "  they do not expire: obey them on this asset and on every future one,",
        "  even when the request below says nothing about them. If a rule here",
        "  conflicts with the request below, follow this section and say so in",
        "  your plan line.",
        "",
    ]
    lines += ["  " + l.rstrip() for l in body.splitlines()]
    # A brief that writes `oxidized_copper` (#4E7D70) is naming a palette
    # entry. The grammar only accepts hex, so without the mapping stated the
    # model carries it in prose and drifts a shade at a time.
    table = palette_table(body)
    if table:
        lines.append("")
        lines += ["  " + l for l in table.splitlines()]
    # The palette and the written rules are only half of a style. The form
    # rules - how dense, how chunky, how symmetrical - are set by the Shape
    # Controls and spelled out under SHAPE BUDGET below. Without this line a
    # model reads those as this round's brief rather than as standing law,
    # and quietly drifts denser or chunkier the moment the brief is silent.
    if style:
        lines += [
            "",
            ("  ALSO LOCKED - the layer budget under SHAPE BUDGET is part of this lock:"
             if kind == "texture" else
             "  ALSO LOCKED - the form rules under SHAPE BUDGET are part of this lock:"),
            "    " + lock_dims_line(style, kind) + ".",
            "  Those are not this round's preference. They hold for every asset in",
            "  the project, and the budget there is a hard ceiling, not a target.",
        ]
    return "\n".join(lines)



def style_spec_to_lock(spec: dict) -> dict:
    """Turn a parsed spec into lock text plus Shape Control values.

    Unknown keys are not errors. They are rendered into the lock text under
    their own heading, because a model that volunteered a field the schema
    did not ask for usually had a reason.
    """
    warn = []
    lines = []
    raw_spec = spec

    name = str(spec.get("name") or "").strip()

    pal = spec.get("palette")
    if isinstance(pal, dict) and pal:
        bits = []
        for role, val in pal.items():
            v = str(val).strip()
            if not re.fullmatch(r"#[0-9a-fA-F]{3,8}", v):
                warn.append(f"palette.{role} is not a hex colour ({v!r}) - kept as written")
            bits.append(f"{role} {v}")
        lines.append("Palette: " + ", ".join(bits) + ". Use these and no others.")
    elif pal is not None:
        warn.append("palette was not an object - ignored")

    # detail/surface/silhouette/materials are the "and also the detail" half
    # of a style lock. Each may be a string, a list of lines, or an object
    # with prose attached; all three shapes become locked lines.
    def _prose(key, lead):
        v = spec.get(key)
        if v is None:
            return
        if isinstance(v, dict):
            bits = [f"{k} {vv}" for k, vv in v.items()]
            txt = ", ".join(bits)
        elif isinstance(v, (list, tuple)):
            txt = "; ".join(str(x).strip() for x in v if str(x).strip())
        else:
            txt = str(v).strip()
        if txt:
            lines.append(f"{lead}: {txt}")

    det = spec.get("detail")
    if isinstance(det, dict):
        # the enum feeds the slider, the prose feeds the lock
        lvl = str(det.get("level") or det.get("value") or "").strip().lower()
        if lvl in DETAIL_NOTE:
            spec = dict(spec); spec["detail"] = lvl
        note = str(det.get("notes") or det.get("note") or "").strip()
        if note:
            lines.append("Detail: " + note)
        if lvl and lvl not in DETAIL_NOTE:
            warn.append(f"detail.level {lvl!r} is not low/medium/high - prose kept, slider unchanged")
    elif isinstance(det, str) and det.strip().lower() not in DETAIL_NOTE and det.strip():
        # free prose in the detail field: keep it as a rule rather than drop it
        lines.append("Detail: " + det.strip())

    _prose("surface", "Surface")
    _prose("silhouette", "Silhouette")
    _prose("materials", "Materials")
    forb = spec.get("forbid")
    if forb is not None:
        if isinstance(forb, (list, tuple)):
            for f in forb:
                t = str(f).strip()
                if t:
                    lines.append("Never: " + t)
        else:
            lines.append("Never: " + str(forb).strip())

    rules = spec.get("rules")
    if isinstance(rules, str):
        rules = [rules]
    if isinstance(rules, list):
        for r in rules:
            t = str(r).strip()
            if t:
                lines.append(t)
    elif rules is not None:
        warn.append("rules was not a list - ignored")

    notes = str(spec.get("notes") or "").strip()
    if notes:
        lines.append("")
        lines.append("Notes: " + notes)

    # Anything the schema did not anticipate, preserved verbatim.
    extras = {k: v for k, v in spec.items() if k not in STYLE_KNOWN_KEYS}
    if extras:
        lines.append("")
        lines.append("Additional direction:")
        for k, v in extras.items():
            if isinstance(v, (dict, list)):
                lines.append(f"  {k}: " + json.dumps(v, separators=(", ", ": ")))
            else:
                lines.append(f"  {k}: {v}")

    style = {}
    if "complexity" in spec:
        try:
            style["complexity"] = max(1, min(5, int(spec["complexity"])))
        except Exception:
            warn.append(f"complexity {spec['complexity']!r} is not 1-5 - left unchanged")
    for key, allowed in (("symmetry", ("none", "mirror-x", "mirror-z", "radial")),
                         ("proportions", ("cubic", "mixed", "elongated")),
                         ("detail", ("low", "medium", "high"))):
        if key in spec:
            v = str(spec[key]).strip().lower()
            if v in allowed:
                style[key] = v
            else:
                warn.append(f"{key} {spec[key]!r} is not one of {'/'.join(allowed)} - left unchanged")

    return {
        "ok": True,
        "name": name,
        "lock": "\n".join(lines).strip(),
        "style": style,
        # The parsed spec, so the client can render the palette and the prose
        # visually instead of asking anyone to read the JSON. detail is
        # normalised to {level, notes} here because the lock-building pass
        # flattens it to its enum.
        "spec": _display_spec(raw_spec),
        "extras": sorted(extras.keys()),
        "warnings": warn,
    }



def _display_spec(spec: dict) -> dict:
    out = dict(spec)
    det = spec.get("detail")
    if isinstance(det, dict):
        lvl = str(det.get("level") or det.get("value") or "").strip().lower()
        out["detail"] = {
            "level": lvl if lvl in DETAIL_NOTE else "",
            "notes": str(det.get("notes") or det.get("note") or "").strip(),
        }
    return out



def textures_block(textures: list) -> str:
    """The texture assets a structure may bind its materials to.

    A building names textures by the asset name they live under, so a model
    writing `material wall soot_iron_plate` is making a claim about the
    workspace. Listing what is actually there turns that from a guess into a
    choice - and a material bound to a name that does not exist is a broken
    building nobody notices until it spawns.
    """
    if not textures:
        return ("TEXTURES AVAILABLE - none yet\n"
                "  This workspace has no compiling texture assets, so invent material\n"
                "  names that describe the surface you want and give each a color=.\n"
                "  The textures can be made afterwards under the names you chose.")
    lines = ["TEXTURES AVAILABLE - bind materials to these names and no others"]
    for t in textures[:40]:
        where = f"  [{t['folder']}]" if t.get("folder") else ""
        cols = ("  " + " ".join(t.get("colors") or [])) if t.get("colors") else ""
        lines.append(f"  {t['name']}{where}{cols}")
    if len(textures) > 40:
        lines.append(f"  ... and {len(textures) - 40} more")
    lines.append("")
    lines.append("  material <alias> <one of the names above> color=#RRGGBB")
    lines.append("  The color is for the preview only; the texture is what the game shows.")
    return "\n".join(lines)



def forms_block(allowed: list) -> str:
    """The subset of the Core 12 this project permits."""
    allowed = [f for f in (allowed or []) if f in CORE_12]
    if not allowed or len(allowed) == len(CORE_12):
        return ""
    banned = [f for f in CORE_12 if f not in allowed]
    return ("FORMS ALLOWED - this project uses a subset of the twelve\n"
            "  Use only:  " + ", ".join(allowed) + "\n"
            "  Never use: " + ", ".join(banned) + "\n"
            "  A document using a form outside the list is rejected, not corrected.")



def forms_catalogue() -> str:
    """Every form with the facts that decide whether you want it."""
    try:
        import structurebridge as sb_core
        rows = []
        for spec in sb_core.FORMS:
            name, oris, _half, support, fluid, _seal, _clad, mass = spec[:8]
            rows.append((name, int(oris), support, fluid, float(mass)))
    except Exception:
        return "\n".join(f"  {f}" for f in CORE_12)
    w = max(len(r[0]) for r in rows)
    out = []
    for name, oris, support, fluid, mass in rows:
        note = _FORM_NOTE.get(name, "")
        out.append(f"  {name.ljust(w)}  {oris:2} orientations   {support:<9} "
                   f"fills {mass:<4}  {'light passes' if fluid == 'PASS' else 'blocks light'}"
                   + (f"   - {note}" if note else ""))
    return "\n".join(out)



def agreed_plan_block(plan: dict, known: set) -> str:
    """Say the plan back, so the build is held to what it asked for."""
    mats = (plan or {}).get("materials") or []
    forms = (plan or {}).get("forms") or []
    if not mats and not forms:
        return ""
    L = ["THE BLOCK PLAN YOU AGREED - build with exactly this"]
    if forms:
        L.append("  forms: " + ", ".join(forms))
    for m in mats:
        tex = m.get("texture") or ""
        mark = "" if (not tex or tex in known) else "   <- NOT IN THE WORKSPACE YET"
        lit = f" light={m['light']}" if m.get("light") else ""
        L.append(f"  material {m['alias']} {tex} color={m.get('color', '')}{lit}{mark}")
    L.append("  Declare these material lines verbatim at the top of the document.")
    L.append("  Do not rename an alias, add a material or use a form outside the list.")
    return "\n".join(L)



def blockplan_prompt(brief: str, textures: list, lock_text: str, allowed: list) -> str:
    """Ask the model what it wants to build WITH, before it builds.

    The app used to decide the block list and simply hand it over, so a
    model had no say in what it was given and no reason to think about it.
    Asked first, it commits to a palette of forms and materials - and that
    answer becomes the constraint the build prompt states back, which is
    what stops it inventing a material or naming a texture that is not
    there.
    """
    P = ["PLAN THE BLOCKS FIRST - do not write the building yet.",
         "",
         "You are about to build a structure. Before any geometry, decide what you",
         "need to build it WITH and answer with one json block and nothing else.",
         ""]
    if brief.strip():
        P += ["WHAT IS BEING BUILT", "  " + brief.strip(), ""]
    P += ["THE TWELVE FORMS - every block shape the engine has",
          forms_catalogue(),
          "",
          "  Pick the fewest that do the job. A build that only needs cube, slab_half",
          "  and stair is easier to read and cheaper to place than one using all",
          "  twelve. Only `stair` climbs; only `column`, `girder` and `corbel_arch`",
          "  carry a span; `trim_edge` never bears load.",
          ""]
    P.append(textures_block(textures))
    P.append("")
    pal = palette_table(lock_text)
    if pal:
        P += [pal, ""]
    P += ["ANSWER IN THIS SHAPE",
          "{",
          '  "forms": ["cube", "slab_half", "stair", "column"],',
          '  "materials": [',
          '    {"alias": "wall",  "texture": "soot_iron_plate", "color": "#3A3F45"},',
          '    {"alias": "floor", "texture": "foundry_grate",   "color": "#22252A"},',
          '    {"alias": "lamp",  "texture": "glowstone",        "color": "#FFD9A0", "light": 14}',
          "  ]",
          "}",
          "",
          "RULES",
          "  forms     only names from the twelve above, spelled exactly.",
          "  alias     a short lowercase name you will use in the building, e.g. `wall`.",
          "  texture   a name from TEXTURES AVAILABLE, or a new name you want created.",
          "            Say in a sentence after the json which ones do not exist yet.",
          "  color     hex, from the palette above when there is one.",
          "  light     0-15, only on a material that glows. Leave it out otherwise.",
          "            One level per block of reach: 14 lights 14 blocks of open air.",
          "  Four to eight materials is usually right. One per distinct surface, not",
          "  one per part: all the plating is one material.",
          "",
          "I will hold you to this list. The build prompt will state it back and a",
          "document using anything outside it is rejected, not corrected."]
    if allowed and len(allowed) < len(CORE_12):
        P += ["", "This project is currently limited to: " + ", ".join(allowed),
              "Say so if you need a form outside that."]
    return "\n".join(P)



def precedence_block(brief: str, lock_text: str, dsl: str = "") -> str:
    """Say once which rule wins, and pre-compute the substitutions.

    Both model reviews independently reported the same problem: the brief
    names colours the lock forbids, and the model has to decide what to do
    about it, then confess. That is a judgment call it should never have been
    handed. The order is stated plainly, and every offending colour arrives
    already mapped to the nearest legal one, so the substitution is a lookup
    rather than a decision.
    """
    palette = palette_of(lock_text)
    if not palette:
        return ""
    lines = [
        "PRECEDENCE - which rule wins when two disagree",
        "  1. The STYLE LOCK beats everything. It is the project, not a suggestion.",
        "  2. THE BRIEF beats the examples and your own taste.",
        "  3. Where the brief names a colour the lock does not allow, use the nearest",
        "     locked colour. The substitutions are worked out for you below - do not",
        "     improvise a different one, and do not use the brief's hex.",
    ]
    strays = []
    for h in palette_of(brief) + palette_of(dsl):
        if h in palette:
            continue
        near, d = nearest_in_palette(h, palette)
        if near and not any(x[0] == h for x in strays):
            strays.append((h, near, d))
    if strays:
        lines.append("")
        lines.append("  COLOUR SUBSTITUTIONS - the brief asked for these; use the right column")
        for h, near, d in strays:
            how = "very close" if d < 24 else ("close" if d < 64 else "the nearest there is")
            lines.append(f"    {h}  ->  {near}   ({how})")
    else:
        lines.append("")
        lines.append("  Every colour mentioned this round is already in the palette.")
    return "\n".join(lines)



def reuse_blocks_text(blocks: list, kind: str) -> str:
    """The REUSABLE BLOCKS section: parts already built, ready to be reused.

    Reuse is cheaper than redesign and keeps a project visually consistent, so
    the blocks go in as source the model may copy verbatim rather than as prose
    describing them.
    """
    usable = [b for b in (blocks or []) if (b.get("source") or "").strip()
              and (not b.get("kind") or b.get("kind") == kind)]
    if not usable:
        return ""
    out = ["REUSABLE BLOCKS - already built, verified, and yours to copy",
           "  Paste a block's lines into the document when the brief calls for that part,",
           "  then adjust its `at` position and sizes to fit. Do not redesign a part that is",
           "  already here, and keep its proportions unless the instruction says otherwise."]
    for b in usable[:8]:
        name = (b.get("name") or "block").strip()
        note = (b.get("note") or "").strip()
        src = (b.get("source") or "").strip()
        out.append(f"\n  BLOCK {name}" + (f" - {note}" if note else ""))
        for line in src.splitlines():
            out.append("    " + line)
    return "\n".join(out)



def build_engineered_prompt(payload):
    """Build the full engineered prompt with the real compiler in designbridge.py.

    Studio v2 used to assemble a short header in JavaScript, which skipped the
    role, reasoning ladder, complete grammar, anchors, failure catalogue, worked
    example, output contract, and self-check. This routes the workbench through
    the same prompt compiler as `designbridge.py prompt`, then adds the round
    context (current source, compiler report, edit/fix/new-take instruction).
    """
    raw_track = (payload.get("kind") or payload.get("track") or "model").lower()
    kind = raw_track if raw_track in TRACK_KINDS else ""

    mode = (payload.get("mode") or "edit").lower()
    if mode not in ("edit", "new_take", "fix"):
        mode = "edit"

    instruction = (payload.get("instruction") or "").strip()
    dsl = (payload.get("dsl") or "").strip()
    report = (payload.get("report") or "").strip()
    name = (payload.get("name") or "").strip()
    tag = (payload.get("tag") or "").strip()
    branch = (payload.get("branch") or "").strip()
    include_report = bool(payload.get("includeReport", True))
    full_dsl = bool(payload.get("fullDsl", False))
    want_context = payload.get("context", True) is not False
    style_lock = payload.get("styleLock", "") if payload.get("styleLockOn", True) is not False else ""
    # A region variant overrides the project lock without restating it.
    if payload.get("variantLock"):
        base = style_lock.rstrip()
        style_lock = (base + "\n\n" + payload["variantLock"]) if base else payload["variantLock"]
    runnable = bool(payload.get("runnable", False))
    reuse = payload.get("blocks") or []

    # AUTO: the track is read off the document that exists, and only guessed
    # from the brief when there is no document yet. One project can therefore
    # hold a model, a prop and a texture without the operator switching a
    # setting before every round.
    auto_track = not kind
    if auto_track:
        kind, _ = resolve_kind("auto", dsl, instruction or name)

    if mode == "fix":
        brief = "Repair this design: " + (instruction or "make it compile cleanly without changing its intent.")
    elif mode == "new_take":
        brief = instruction or "Create a fresh design for this project."
    else:
        brief = instruction or "Refine the current design while keeping what already works."

    contract = ""
    marker = "OUTPUT CONTRACT"
    # designbridge's own contract asks for <<<DESIGN ... >>>. Models mangle
    # those brackets - stripping them, or emitting an empty "<<>>" - so the
    # contract is rewritten here to ask for a plain fenced block instead.
    # designbridge itself is left untouched; only the prompt text is adjusted,
    # and the extractor accepts either form on the way back in.
    NEW_CONTRACT = (
        "OUTPUT CONTRACT - follow exactly\n"
        "  1. First, in at most four short lines, state your plan: what the asset is,\n"
        "     its palette or parts, and its overall size.\n"
        "  2. Then the whole source in ONE fenced code block and nothing else:\n"
        "        ```\n"
        "        <the complete document, starting with its first keyword>\n"
        "        ```\n"
        "  3. If you had to depart from the brief - a colour substituted, a part\n"
        "     dropped to stay inside the budget - add one line after the fence:\n"
        "        deviations: <what you changed, and why, in one sentence each>\n"
        "     Say nothing there if you changed nothing. This line does not count\n"
        "     against the four-line plan.\n"
        "  4. Nothing else after the fence. Send the WHOLE source every round -\n"
        "     never a patch, never a fragment, never a diff.\n"
        "  Do not wrap the source in angle brackets or any other marker. The fence\n"
        "  alone is the delimiter.\n"
        "\n"
        "  SEVERAL ASSETS IN ONE REPLY are welcome. Give each its own fenced block,\n"
        "  one complete document per block. They are split apart and filed\n"
        "  separately, so three fences means three assets - or three takes on one,\n"
        "  if they share a name. Do not put two documents inside one fence.\n"
    )
    if HAS_DESIGNBRIDGE and db_core is not None:
        try:
            base = db_core.prompt_for(kind, brief, runnable=runnable)
            contract = getattr(db_core, "_OUTPUT_CONTRACT", "") or ""
        except Exception as exc:
            base = f"Design a game {kind}.\n\nTHE BRIEF\n  {brief}\n\n[prompt compiler unavailable: {exc}]"
    else:
        base = f"Design a game {kind}.\n\nTHE BRIEF\n  {brief}"

    where = " ".join(part for part in (name, f"({tag})" if tag else "", f"on {branch}" if branch else "") if part)
    extra = []

    prec = precedence_block(instruction or "", style_lock, dsl)
    if prec:
        extra.append(prec)
    if kind == "structure":
        # designbridge knows three tracks; the structure grammar is ours, so
        # the prompt has to carry it or the model is guessing at the syntax.
        extra.append(STRUCTURE_GRAMMAR)
        fb = forms_block((payload.get("style") or {}).get("forms"))
        if fb:
            extra.append(fb)
        extra.append(textures_block(payload.get("textures") or []))
    if GOTCHAS.get(kind):
        extra.append(GOTCHAS[kind])

    if auto_track:
        src = "the current source" if detect_kind_from_source(dsl) else "the brief"
        extra.append(
            f"TRACK - AUTO, resolved to {kind.upper()} from {src}\n"
            f"  This asset is not pinned to one track. The grammar above is the {kind} grammar\n"
            f"  because that is what {src} declares. Write a {kind} document and nothing else;\n"
            "  do not mix two grammars in one document."
        )

    # Standing art direction leads the round context: it governs everything
    # that follows, including a NEW TAKE that otherwise inherits nothing.
    lock_block = style_lock_text(style_lock, payload.get("style"), kind)
    if lock_block:
        extra.append(lock_block)

    # The plan the model agreed to, stated back as the constraint it is.
    if kind == "structure" and payload.get("blockPlan"):
        known = {t["name"] for t in (payload.get("textures") or [])}
        blk = agreed_plan_block(payload.get("blockPlan"), known)
        if blk:
            extra.append(blk)

    # Authoring a block, not a character: a different contract entirely.
    if kind == "model" and payload.get("blockShape"):
        extra.append(blockshape_block(True))

    # What this texture is for decides what a correct texture even is.
    if kind == "texture" and payload.get("textureIntent"):
        extra.append(texture_target_block(payload.get("textureIntent")))

    # A model or prop's colour slots, and which already carry a texture.
    if kind in ("model", "prop") and payload.get("slots"):
        extra.append(slot_block(payload.get("slots") or [],
                                payload.get("slotBindings") or {}, kind))

    # Clips alongside the geometry. Only the model track has bones to move.
    if payload.get("wantClips") and kind == "model":
        lvl = int(payload.get("complexity") or (payload.get("style") or {}).get("complexity") or 3)
        extra.append(clips_block(payload.get("clips") or [], lvl))
        # The folder's animation lock turns "some clips" into a contract:
        # every required clip by name, each with the description the folder
        # set for it, in the same document as the geometry. That is the
        # seamless pipeline - the asset arrives finished, and the compile
        # report judges it against the same lock.
        alock = payload.get("_animLock") or {}
        if alock.get("clips"):
            L = ["ANIMATION LOCK (" + (alock.get("fromLabel") or "folder") + ") - REQUIRED"]
            L.append("  Every model in this scope ships with these clips. Write each one")
            L.append("  in THIS document, after the bones, obeying its line:")
            for c in alock["clips"]:
                L.append("    " + c["name"] + (" - " + c["desc"] if c.get("desc") else ""))
            if alock.get("notes"):
                L.append("  NOTES: " + alock["notes"])
            L.append("  The studio checks this list after compiling: a missing clip is")
            L.append("  reported on the revision. Model AND clips in one answer.")
            extra.append("\n".join(L))

    if mode == "new_take":
        extra.append(
            "THIS ROUND - NEW TAKE" + (f" - {where}" if where else "") + "\n"
            "  Write a brand-new document from scratch; do not inherit the previous geometry.\n"
            "  Follow the brief above exactly. Send the whole document between the sentinels."
        )
    else:
        if dsl:
            extra.append("CURRENT DESIGN SOURCE" + (f" - {where}" if where else "") + "\n" + dsl)
        if include_report and report:
            extra.append(
                "CURRENT COMPILER REPORT\n"
                + report
                + "\n  Treat every ERROR as a blocking defect and every WARNING as a decision to judge."
            )
        if mode == "fix":
            extra.append(
                "THIS ROUND - FIX\n"
                "  Repair every error first, then judge the warnings. Change one thing per round,\n"
                "  keep what already works, and resend the whole document - never a patch."
            )
        else:
            extra.append(
                "THIS ROUND - EDIT\n"
                "  Apply the instruction to the CURRENT DESIGN SOURCE. Keep the parts that already\n"
                "  work, change one thing per round, and resend the whole document - never a patch."
            )

    # The shape budget goes in as hard limits, and is re-measured after the
    # compile, so it binds rather than merely suggesting.
    reuse_block = reuse_blocks_text(reuse, kind)
    if reuse_block:
        extra.append(reuse_block)

    # The real folder tree, so a reply that suggests where new assets belong
    # names a path that actually exists instead of one it invented.
    folders = payload.get("_folders")
    if folders is not None:
        extra.append(folders_block(folders, payload.get("_openFolder") or ""))

    bones_now = len(re.findall(r"(?m)^\s*bone\s+\S", dsl or ""))
    extra.append(style_constraints_text(kind, payload.get("style"), bones_now, brief))
    size_note = size_budget_note(kind, payload.get("style"), brief)
    if size_note:
        extra.append(size_note.rstrip())
    if kind == "model":
        extra.append(
            "WHAT THIS GRAMMAR CANNOT DO - do not attempt these\n"
            "  There are no rotated boxes, no wedges, cylinders or slopes, no material\n"
            "  ids, no emissive or glow channel, and no sockets. A box has exactly three\n"
            "  attributes: from, to and color. Any other attribute is parsed and then\n"
            "  silently discarded, so writing rot= or material_id= does nothing at all\n"
            "  and you will not be told.\n"
            "  Work within that: build slopes as stepped boxes, read glow as a bright\n"
            "  saturated colour, and mark an attachment point as an empty bone. If the\n"
            "  brief asks for something this grammar cannot express, say so plainly in\n"
            "  your plan line rather than inventing syntax for it."
        )

    if full_dsl:
        extra.append(
            "REMINDER\n"
            "  Use only the grammar above. Every profile must be used, every inner dimension\n"
            "  must derive from a token, and the three extents must match the size you intend."
        )

    addition = "\n\n".join(extra)
    # Insert the round context just before the output contract so the contract
    # stays the last thing the model reads, but preserve everything after it
    # (texture/model prompts add a "WHAT HAPPENS NEXT" or runnable section).
    # The system briefing goes first: a model that understands what the
    # pipeline does with its text writes better documents than one dropped
    # straight into a grammar reference.
    if want_context:
        base = SYSTEM_CONTEXT.rstrip() + "\n\n" + ("=" * 70) + "\n\n" + base.lstrip()

    if addition and marker in base:
        head, tail = base.split(marker, 1)
        text = head.rstrip() + "\n\n" + addition + "\n\n" + marker + tail
    elif addition:
        text = base.rstrip() + "\n\n" + addition
    else:
        text = base

    # Swap designbridge's sentinel contract for the fenced-block one. The
    # original runs from "OUTPUT CONTRACT" to the next blank-line-separated
    # heading, so replace exactly that span and keep whatever follows.
    # The worked example inside designbridge's prompt also wraps its source in
    # the sentinels. Convert those to fences too, so every example the model
    # reads demonstrates the format it is being asked to produce.
    text = re.sub(r"(?m)^([ \t]*)<<<[ \t]*DESIGN[ \t]*$", r"\1```", text)
    text = re.sub(r"(?m)^([ \t]*)>>>[ \t]*$", r"\1```", text)

    if marker in text:
        head, rest = text.split(marker, 1)
        after = ""
        m = re.search(r"\n\n(?=[A-Z][A-Z0-9 _/&-]{3,}\n)", rest)
        if m:
            after = rest[m.start():]
        text = head + NEW_CONTRACT.rstrip() + after
    else:
        text = text.rstrip() + "\n\n" + NEW_CONTRACT.rstrip()

    # A manifest of what actually ended up in the prompt, so the UI can show
    # the operator the whole thing is present before they copy it. Measured
    # against the finished text rather than asserted, so a section that
    # silently failed to assemble shows as missing instead of claiming to be
    # there.
    # A manifest of what actually ended up in the prompt, so the operator can
    # see the whole thing is present before copying. Measured against the
    # finished text rather than asserted, so a section that silently failed to
    # assemble shows as absent instead of claiming to be there.
    #
    # "required" means this prompt is incomplete without it. The rest are
    # track-specific: the prop grammar carries far more guidance than the
    # texture one, so their absence is normal and must not read as an error.
    probes = [
        ("System briefing", "ABOUT THIS SYSTEM", want_context, True,
         "what the pipeline is, why it writes a document, what files come out"),
        ("Role & how to think", "HOW TO THINK ABOUT", True, False,
         "the reasoning ladder for this kind of asset"),
        ("Grammar", "THE LANGUAGE", True, False,
         "every statement the compiler accepts"),
        ("Worked example", "WORKED EXAMPLE", True, False,
         "one complete document that compiles"),
        ("Reading the views", "READING THE", False, False,
         "how to interpret the ASCII silhouettes"),
        ("Values & tokens", "VALUES", False, False,
         "named constants like $wall.std"),
        ("Operations", "THE THREE OPERATIONS", False, False,
         "revolve / extrude / loft and when each is right"),
        ("Assembly rules", "ASSEMBLY IS PLACEMENT", False, False,
         "why parts are placed, never fused"),
        ("Known failures", "FAILURES THAT ACTUALLY HAPPEN", False, False,
         "the mistakes this track invites, and their causes"),
        ("Standing art direction", "STANDING ART DIRECTION", bool(lock_block), True,
         "your style lock, repeated every round"),
        ("Shape budget", "SHAPE BUDGET", True, False,
         "complexity, proportions, symmetry - checked after compile"),
        ("Your request", "THE BRIEF", True, False,
         "what you asked for this round"),
        ("Current source", "CURRENT DESIGN SOURCE", bool(dsl and mode != "new_take"), True,
         "the document being edited"),
        ("Compiler report", "CURRENT COMPILER REPORT", bool(include_report and report and mode != "new_take"), True,
         "last round's errors and measurements"),
        ("This round's job", "THIS ROUND", True, False,
         "edit / new take / fix instruction"),
        ("Output contract", "OUTPUT CONTRACT", True, False,
         "how to format the reply"),
        ("What happens next", "WHAT HAPPENS NEXT", False, False,
         "the loop the model is about to enter"),
    ]
    found, order = {}, []
    for label, needle, req, toggleable, why in probes:
        at = text.find(needle)
        found[label] = at
        if at >= 0:
            order.append((at, label, why, req))
    order.sort()
    sections = []
    for i, (at, label, why, req) in enumerate(order):
        end = order[i + 1][0] if i + 1 < len(order) else len(text)
        sections.append({"name": label, "chars": end - at, "why": why, "required": req})
    missing = [l for l, n, req, t, _ in probes if req and found[l] < 0]
    # Absent for two different reasons, and conflating them misleads: a
    # section this track simply does not have, versus one the operator
    # switched off or left empty.
    switched_off = [l for l, n, req, t, _ in probes if t and not req and found[l] < 0]
    optional_absent = [l for l, n, req, t, _ in probes if not t and not req and found[l] < 0]

    return {"ok": True, "kind": kind, "mode": mode, "prompt": text, "length": len(text),
            "sections": sections, "missing": missing,
            "notApplicable": optional_absent,
            "switchedOff": switched_off,
            "complete": not missing,
            # What is locked, so the UI can say so plainly. A model that keeps
            # returning the same design is usually obeying a lock the operator
            # has forgotten is on; this is the data that warning needs.
            "lock": {
                "active": bool(lock_block),
                "chars": len(style_lock),
                "lines": len([l for l in style_lock.splitlines() if l.strip()]),
                "dims": lock_dims_line(payload.get("style"), kind),
                "body": style_lock,
            },
            "lines": text.count("\n") + 1}


def build_batch_prompt(payload):
    """ONE prompt for several assets - the grammar is taught once.

    The old batch flow asked for a full prompt per item and pasted them end
    to end: N copies of the system briefing, the grammar, the failure
    catalogue and the style lock, and a reply that read six "OUTPUT
    CONTRACT" sections. This builds the batch properly: one system briefing,
    one grammar per DISTINCT track (a mixed batch still needs each grammar,
    but only once), one style lock, then the briefs as a numbered list, and
    one output contract that asks for one fenced block per asset.

    Items: [{"name": "...", "kind": "model", "instruction": "..."}].
    Optional payload keys: style, styleLock, styleLockOn, folder,
    animLock ({clips:[{name,desc}],notes}) - the folder's animation lock,
    wantClips (bool).
    """
    items = [it for it in (payload.get("items") or []) if isinstance(it, dict)]
    items = [{**it,
              "name": str(it.get("name") or "").strip(),
              "kind": str(it.get("kind") or it.get("track") or "model").lower(),
              "instruction": str(it.get("instruction") or it.get("brief") or "").strip()}
             for it in items]
    items = [it for it in items if it["name"] or it["instruction"]]
    if not items:
        raise ValueError("A batch prompt needs at least one item: name + description.")
    if len(items) > 40:
        raise ValueError("40 items is the batch limit - split the round.")
    for it in items:
        if it["kind"] not in TRACK_KINDS:
            it["kind"] = "model"

    style = payload.get("style") or {}
    style_lock = payload.get("styleLock", "") if payload.get("styleLockOn", True) is not False else ""

    # ---- one grammar block per distinct track ---------------------------
    def grammar_for(kind):
        """The track's teaching text with THE BRIEF and the contract cut out,
        so the briefs can be listed together later and the batch contract
        replaces the single-asset one."""
        try:
            base = db_core.prompt_for(kind, "(the briefs are listed below)",
                                      runnable=bool(payload.get("runnable", False)))
        except Exception:
            return f"[{kind} grammar unavailable]"
        # Cut "THE BRIEF" section (heading to the next all-caps heading).
        m = re.search(r"(?m)^THE BRIEF\n.*?(?=\n\n[A-Z][A-Z0-9 _/&-]{3,}\n)", base, re.S)
        if m:
            base = base[:m.start()] + base[m.end():]
        # Everything from OUTPUT CONTRACT on is replaced by the batch one.
        i = base.find("OUTPUT CONTRACT")
        if i >= 0:
            base = base[:i]
        # The examples still carry the <<<DESIGN >>> sentinels; show fences,
        # the same conversion the single prompt does.
        base = re.sub(r"(?m)^([ \t]*)<<<[ \t]*DESIGN[ \t]*$", r"\1```", base)
        base = re.sub(r"(?m)^([ \t]*)>>>[ \t]*$", r"\1```", base)
        return base.rstrip()

    kinds = []
    for it in items:
        if it["kind"] not in kinds:
            kinds.append(it["kind"])

    P = []
    if payload.get("context", True) is not False:
        P.append(SYSTEM_CONTEXT.rstrip())
        P.append("=" * 70)
    P.append(f"A BATCH OF {len(items)} ASSET(S) - {', '.join(kinds)}")
    P.append(
        "Every asset in this batch is designed in ONE reply. The grammar for each\n"
        "kind appears once; the briefs are listed after it. Answer with one fenced\n"
        "block per asset, in the order listed, each block one complete document\n"
        "whose first line names the asset. Do not merge two assets into one\n"
        "document, and do not leave one out - a missing fence is a missing asset.")

    for kind in kinds:
        P.append("")
        P.append("=" * 70)
        P.append(f"THE {kind.upper()} GRAMMAR - applies to every {kind} below")
        P.append(grammar_for(kind))
        if kind == "structure":
            P.append(STRUCTURE_GRAMMAR)
        if GOTCHAS.get(kind):
            P.append(GOTCHAS[kind])

    # ---- one style lock, one shape budget -------------------------------
    lock_block = style_lock_text(style_lock, style, kinds[0])
    if lock_block:
        P.append("")
        P.append(lock_block)
    folder = str(payload.get("folder") or "").strip()
    if folder:
        P.append("")
        P.append(f"DESTINATION FOLDER: {folder}/ - new assets are filed there.")

    # ---- the animation lock, once, for model items ----------------------
    anim_lock = payload.get("animLock") or {}
    lock_clips = anim_lock.get("clips") or []
    want_clips = bool(payload.get("wantClips")) or bool(lock_clips)
    if want_clips and "model" in kinds:
        lvl = int((style or {}).get("complexity") or 3)
        P.append("")
        P.append(clips_block([c["name"] for c in lock_clips], lvl))
        if lock_clips:
            sc = anim_lock.get("fromLabel") or "folder"
            P.append("REQUIRED ANIMATION LOCK (" + sc + ") - every model in this")
            P.append("batch carries these clips, each doing what its line says:")
            for c in lock_clips:
                P.append(f"  {c['name']}" + (f" - {c['desc']}" if c.get("desc") else ""))
            if anim_lock.get("notes"):
                P.append("  NOTES: " + anim_lock["notes"])
            P.append("Model AND clips in the same document, one fence per asset - that is")
            P.append("the whole point of a batch: the asset arrives finished.")

    # ---- the briefs ------------------------------------------------------
    P.append("")
    P.append("THE BRIEFS - one asset per number, in answer order")
    for i, it in enumerate(items, 1):
        label = it["name"] or f"(name it yourself, asset {i})"
        P.append(f"{i}. {label}  [{it['kind']}]")
        if it["instruction"]:
            P.append("   " + it["instruction"].replace("\n", "\n   "))

    # ---- budgets and folders --------------------------------------------
    P.append("")
    P.append(style_constraints_text(kinds[0], style, 0, "a batch of assets"))
    size_note = size_budget_note(kinds[0], style, "a batch of assets")
    if size_note:
        P.append(size_note.rstrip())
    folders = payload.get("_folders")
    if folders is not None:
        P.append(folders_block(folders, folder))

    P.append("")
    P.append(
        "OUTPUT CONTRACT - the batch version, follow exactly\n"
        "  1. One fenced code block per asset, in the order of THE BRIEFS, each\n"
        "     starting with its first keyword line (model \"name\" / design \"name\" /\n"
        "     texture \"name\" / structure \"name\").\n"
        "  2. Before each fence, one line:  ## <asset name>\n"
        "  3. At most one short plan line per asset, above its fence. Nothing else\n"
        "     between the fences. No patch, no fragment - complete documents only.\n"
        "  4. If an asset had to depart from its brief, one 'deviations:' line after\n"
        "     its fence. Nothing else after the last fence."
    )
    text = "\n".join(P)
    return {"ok": True, "prompt": text, "length": len(text),
            "items": [{"name": it["name"], "kind": it["kind"]} for it in items],
            "kinds": kinds,
            "lines": text.count("\n") + 1}


def jsonpick_prompt(projects: list) -> str:
    """Which assets to export, answered as one JSON block.

    The list of real names (with ids, folders and tracks) is the payload: a
    model that cannot see the library invents names, and an invented name
    selects nothing.
    """
    names = []
    for p in projects[:60]:
        where = (p.get("folder") or "") + "/" if p.get("folder") else "(unfiled)"
        names.append(f'  - {p.get("name") or p.get("id")}   (id: {p.get("id")})   '
                     f'{where}  [{p.get("kind") or "auto"}]')
    L = [
        "When I ask you which assets to export, answer with ONE json code block",
        "in exactly this shape and nothing else:",
        "",
        "{",
        '  "action": "download",',
        '  "format": "glb",',
        '  "versions": "head",',
        '  "name": "foundry_mobs",',
        '  "select": ["stalker_mob", "Gloom Stalker", "coffee*", "folder:STRATA/era2"]',
        "}",
        "",
        "Field rules:",
        '  action    "download" to zip them, or "select" to only tick them in the app.',
        '  format    one of glb, obj, json, png, repo. "repo" means every file.',
        '  versions  "head" for the current revision of each, or "all" for full history.',
        "  name      optional; becomes the zip filename. Letters, digits, - and _ only.",
        '  select    the assets. Each entry is matched against the asset name AND its',
        '            id, case-insensitively. "*" is a wildcard. "folder:PATH" takes a',
        '            whole folder including its sub-folders. "track:model" (or prop,',
        "            texture, structure) takes a whole track.",
        "",
        "Do not invent names. Pick only from this list:",
        "\n".join(names) if names else "  (no assets yet)",
    ]
    if len(projects) > 60:
        L.append(f"  ... and {len(projects) - 60} more")
    L += [
        "",
        "If none of them fit what I asked for, say so in plain words instead of",
        "guessing, and return no json.",
    ]
    return "\n".join(L)


def folders_block(folders: list, open_folder: str = "") -> str:
    """The folder tree, so a reply can file new assets where they belong.

    Folders used to be invisible to the model: it invented paths, and the
    operator refiled everything by hand afterwards. Listing the tree - and
    the folder the current asset lives in - means an intake or runbook can
    name a real destination.
    """
    if not folders:
        return ("FOLDERS\n"
                "  The library has no folders yet. New assets land unfiled at the\n"
                "  root unless the operator makes one; say a sensible path (a/b) in\n"
                "  a note if a set belongs together and it can be made on arrival.")
    L = ["FOLDERS - real paths in this library",
         "  A new asset can be filed into any of these (or a new sub-path of",
         "  one). Name the folder exactly as shown, e.g. village/watch."]
    for f in folders[:30]:
        L.append(f"  {f}/")
    if len(folders) > 30:
        L.append(f"  ... and {len(folders) - 30} more")
    if open_folder:
        L.append(f"  The asset this prompt is about lives in: {open_folder}/")
    return "\n".join(L)


# ---------------------------------------------------------------------
# The world prompt: the Minecraft-style scene builder, as one JSON doc
# ---------------------------------------------------------------------
def world_prompt(storage) -> str:
    """Teach db.world.ops.v1: blocks, forms, materials, assets, the sun.

    The list of real asset names is part of the prompt because a model
    that cannot see the library invents names, and an invented name
    places nothing.
    """
    idx = storage._project_index()
    placeable = [p for p in idx.values()
                 if (p.get("track") or "") not in ("texture",)]
    names = [f"  - {p['name']}   [{p.get('track') or 'auto'}]"
             for p in sorted(placeable, key=lambda p: p["name"])[:60]]
    L = [
        "WORLD BUILDER - the studio's scene language, answered as ONE json block.",
        "",
        "A world is a big canvas of blocks (the Core 12 forms) with placed",
        "assets on top, saved by name. You never write the block map itself -",
        "you write OPERATIONS, and the studio applies them to the named world.",
        "",
        "Answer with exactly this shape and nothing else:",
        "",
        "{",
        '  "format": "db.world.ops.v1",',
        '  "world": "riverside camp",        // the world to build in (made if new)',
        '  "size": [64, 32, 64],            // optional: the canvas, once, up to 192x96x192',
        '  "sun": {"az": 45, "el": 55, "sky": 1.0, "exposure": 1.15},   // optional',
        '  "materials": {"mossy_wall": "#5A7A4A"},   // optional: name -> hex colour',
        '  "ops": [',
        '    {"op": "fill",  "from": [0,0,0],  "to": [63,0,63],  "block": {"form": "cube", "mat": "grass"}},',
        '    {"op": "place", "at": [10,1,10],  "block": {"form": "stair", "mat": "stone", "ori": 3}},',
        '    {"op": "erase", "at": [11,1,10]},',
        '    {"op": "erase", "from": [4,1,4], "to": [8,3,8]},',
        '    {"op": "paint", "at": [10,1,11], "mat": "planks"},',
        '    {"op": "asset", "name": "watchtower", "at": [20,1,20], "rotY": 90, "scale": 1},',
        '    {"op": "unasset", "name": "watchtower"},',
        '    {"op": "clear"}',
        "  ]",
        "}",
        "",
        "OPS",
        "  place   one block at [x,y,z]. block = form + mat + optional ori.",
        "  fill    every cell in the from..to box (inclusive).",
        "  erase   one cell (at) or a box (from..to).",
        "  paint   recolour an existing cell (at) or box, keeping the form.",
        "  clear   wipe every block (assets stay).",
        "  asset   place a library asset at [x,y,z], rotY degrees, scale.",
        "  unasset remove a placed asset by name.",
        "",
        "FORMS (the Core 12) - cube, slab_half, plate_quarter, stair, slope_45,",
        "  slope_corner, chamfer_edge, column, girder, corbel_arch,",
        "  channel_trough, trim_edge. ori rotates the form (0..11 or 0..23",
        "  depending on the form; 0 is upright, 1-3 are the 90-degree turns).",
        "",
        "MATERIALS are names bound to colours. Built in: grass, dirt, stone,",
        "  sand, wood, planks, brick, metal, glass, snow, water, lamp, slate,",
        "  moss. Declare your own in materials; a name used but not declared",
        "  gets a default colour and the report says so.",
        "",
        "RULES",
        "  - 1 unit = 1 block = 1 metre. y=0 is the ground. Build UP.",
        "  - Stay inside the canvas: 0..size-1 on every axis.",
        "  - A fill is capped at 16000 cells; split bigger terrain into strips.",
        "  - Stacked walls: fill the outline box with cube, then erase the",
        "    interior - two ops instead of thousands of places.",
        "  - Terrain reads better with 2-3 materials mixed by column parity.",
        "",
        "ASSETS YOU CAN PLACE (real names only):",
    ]
    L += names if names else ["  (no placeable assets yet - build with blocks only)"]
    L += [
        "",
        "STYLE: follow the style lock and palette the operator gave you.",
        "LIGHT: sun az is degrees around, el is height (0..90), sky is day",
        "  strength (0.1..4), exposure is the display gain (0.2..3).",
        "",
        "If the request cannot be honoured, say so in plain words and return",
        "no json.",
    ]
    return "\n".join(L)


# ---------------------------------------------------------------------
# The feature briefing: what every build type can do, as one prompt
# ---------------------------------------------------------------------
def feature_brief(storage) -> str:
    """Brief an AI on the whole studio: the four tracks, what each can do,
    and every door - the prompt version of the FEATURE MATRIX screen."""
    L = [
        "DESIGNBRIDGE STUDIO - THE FEATURE BRIEFING",
        "",
        "Four build types share one studio. Everything below is real, today:",
        "",
        "THE FOUR TYPES",
        "  texture    a 32x32 (or 64x64) tile atlas; layers, noise, bricks,",
        "             gradients, bevels; exports PNG + recipe.json.",
        "  model      blocky 3D: coloured boxes on named bones with pivots,",
        "             keyframe animation, hit/window/telegraph events, fx,",
        "             sockets; exports GLB + OBJ + box-model JSON.",
        "  prop       smooth parametric 3D: 2D profiles swept by extrude /",
        "             revolve / loft, holes in profiles so parts are watertight;",
        "             exports GLB + OBJ + STEP-ready meshes.",
        "  structure  a building: a volume of cells, each one of the Core 12",
        "             forms with a material and cladding; seeded ruin",
        "             generators (collapse / rubble / damage); light levels",
        "             0-15 with emitters AND daylight; interior zones; ASCII",
        "             floor plans; exports the engine's 64-bit cell records.",
        "",
        "WHAT EVERY TYPE CAN DO (studio-wide)",
        "  - compile on paste, with a report: errors with line numbers and a",
        "    FIX hint, warnings, size, and (for buildings) a floor plan.",
        "  - versions and branches: every compile is a revision; fork, merge,",
        "    restore any point.",
        "  - style locks by scope (studio / project / folder): locked colours",
        "    and rules ride every prompt; animation locks name required clips.",
        "  - material slots -> textures from the library (batch mapping by",
        "    JSON for models and props; structures bind in their own source).",
        "  - bulk everywhere: batch create, batch prompt, batch animate,",
        "    batch mapping, batch rename, clipboard (ctrl+z/c/x/v) for files,",
        "    models and folders.",
        "  - scene mode: place many assets on one stage; save arrangements.",
        "  - WORLD BUILDER: block-by-block scene construction on a big canvas",
        "    (the Core 12 forms + placed assets + sun) driven by one JSON.",
        "  - the read side: GET /api/query?what=assets|tree|asset|textures|",
        "    locks|scenes|sources|automation - ask without changing anything.",
        "  - plans: a whole multi-step round trip as one JSON (see the plan",
        "    prompt), walked page by page with ask_human stops, logged with a",
        "    history and per-asset signatures.",
        "",
        "WHAT ONLY SOME TYPES DO",
        "  animation + events + fx sockets   model (and props with bones)",
        "  one-block block shapes            model",
        "  interior zones, light survey,     structure",
        "    cladding, seeded ruins",
        "  watertight by construction        prop",
        "  texture intent (block face /      texture",
        "    prop surface / model panel)",
        "",
        "THE DOORS AN OPERATOR WILL ASK YOU ABOUT",
        "  the asset prompt, the batch prompt, the plan prompt, animate this",
        "  revision, batch mapping, pick by JSON, bulk rename, interior zones,",
        "  plan the blocks, world builder, the feature matrix, self-check.",
        "  All of them live in the PROMPTS list in the app.",
        "",
        "SIZES: 1 cell = 1 block = 1 metre = 16 voxels. Light is 0-15.",
        "",
        "When you do not know which type fits, ask for the silhouette and the",
        "scale; the answer is usually: a character or mob -> model, a machine",
        "or container -> prop, a building -> structure, a surface -> texture.",
    ]
    return "\n".join(L)


# ---------------------------------------------------------------------
# The tools prompt: every JSON the studio accepts, in one document
# ---------------------------------------------------------------------
def tools_prompt(storage) -> str:
    """Every AI-facing JSON surface in one list - the 'everything is
    JSONable' contract. A local model with tool calls reads this and can
    drive the whole studio without a human clicking anything."""
    L = [
        "DESIGNBRIDGE STUDIO - EVERY JSON YOU CAN SEND",
        "",
        "One studio, one rule: if a human can do it with a click, you can do",
        "it with JSON. These are the formats, where each lands, and what it",
        "changes. Every paste is validated first (a preview that changes",
        "nothing) and applied on the operator's click.",
        "",
        "1. THE PLAN (the big one) - format strata.plan.v2",
        "   Paste door: RUN A PLAN. Ops: folder, create, compile, slotmap,",
        "   texture_intent, animate, move_folder, anim_lock, rename, move,",
        "   track, blockshape, find (read-only), open, stage, note, scope,",
        "   ask_human, style_lock, settings, world, cleanup, delete.",
        "   A signature rides the whole plan:",
        '   {"signature": {"by": "model name", "chat": "link", "note": "..."}}',
        "   and is stamped onto every asset the plan touches.",
        "",
        "2. WORLD OPERATIONS - format db.world.ops.v1",
        "   Paste door: WORLD mode -> PASTE JSON. place / fill / erase /",
        "   paint / clear / asset / unasset, plus size, sun and materials.",
        "   This is the scene builder: Minecraft-style blocks on a big canvas.",
        "",
        "3. SLOT MAPPING - format strata.slotmap.v2",
        "   Paste door: BATCH MAPPING. Which colour slot wears which texture,",
        "   for one asset or a whole set.",
        "",
        "4. ASSET PICKING - the download/select JSON",
        "   Paste door: PICK BY JSON. select: [names, wildcards, folder:PATH,",
        "   track:KIND] -> a zip or a selection.",
        "",
        "5. BULK RENAME - {\"map\": {\"old name\": \"new name\", ...}}",
        "   Paste door: BULK RENAME.",
        "",
        "6. THE READ SIDE (GET, no paste needed)",
        "   /api/query?what=assets|tree|asset&name=X|textures|locks|scenes|",
        "   worlds|sources|automation  - ask anything; nothing changes.",
        "   Date filters: &after=2026-12-01&before=2026-12-02&order=newest.",
        "",
        "7. SETTINGS AND LOCKS, as plan steps",
        '   {"op": "settings", "set": {"styleLock": "...", "targetSize": "2m",',
        '     "lightCfg": {"sunPower": 1.5, "exposure": 1.2}}}',
        '   {"op": "style_lock", "level": "folder", "path": "village",',
        '     "text": "muted stone, one warm accent..."}',
        '   {"op": "anim_lock", "level": "folder", "path": "mobs",',
        '     "clips": [{"name": "idle", "why": "slow sway"}, ...]}',
        "",
        "8. CLEANUP, as a plan step",
        '   {"op": "cleanup", "what": ["blank", "emptyFolders"]}',
        "   blank = assets that never compiled a mesh; emptyFolders = folders",
        "   holding nothing. Both are previewed before anything is deleted.",
        "",
        "The compile loop stays text: a document between <<<DESIGN and >>>,",
        "whole source every round, never a patch. Everything else is JSON.",
    ]
    return "\n".join(L)
