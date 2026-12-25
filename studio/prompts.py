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
from studio.guides import ARCHITECTURE_DOCTRINE, BOTANY_GRAMMAR, CORE_12, FLORA_GRAMMAR, GOTCHAS, INDUSTRIAL_DOCTRINE, STRUCTURE_GRAMMAR, STYLE_KNOWN_KEYS, SYSTEM_CONTEXT, _FORM_NOTE
from studio.palette import nearest_in_palette, palette_of, palette_table
from studio.styles import (DETAIL_NOTE, clips_block, normalize_style, scale_anchors_text,
                          size_budget_note, slot_block, style_constraints_text,
                          texture_target_block)


# ---------------------------------------------------------------------
# The catalog contract
#
# Prompts used to paste the whole asset list: the first 60-80 names, then
# "... and 233 other assets" (or worse, silence). Three failure modes
# followed: the model invented names it was never shown, the prompt outgrew
# a clipboard at a few hundred assets, and a thousand-asset library made
# every copy a second of jank. The contract now is:
#
#   1. THE CATALOG rides the prompt - counts by track and folder, not
#      names. It is the same size at 40 assets and at 40,000.
#   2. A FIRST PAGE of names is included so a model can act immediately.
#   3. THE QUERY CARD teaches the model (or its operator) how to page the
#      rest on demand: the GET/POST read side, the MCP tool, or asking
#      the operator to paste the next page.
#
# Nothing is truncated silently any more: the prompt says exactly how much
# of the library is in front of the model and how to see any other part.
# ---------------------------------------------------------------------
def catalog_summary(storage) -> dict:
    """Counts by track and folder - the compact form that rides prompts."""
    boot = storage.get_bootstrap_state()
    projects = boot.get("projects") or {}
    by_track, by_folder = {}, {}
    for p in projects.values():
        tr = (p.get("track") or "auto")
        by_track[tr] = by_track.get(tr, 0) + 1
        f = (p.get("folder") or "").strip("/")
        by_folder[f or "(unfiled)"] = by_folder.get(f or "(unfiled)", 0) + 1
    return {"total": len(projects), "tracks": by_track, "folders": by_folder}


def catalog_block(storage, shown: int = 0, what: str = "assets") -> str:
    """The catalog + the query card, as prompt text.

    `shown` is how many names the caller already printed inline, so the
    block can say precisely what fraction of the library is in front of
    the model and how to reach the rest.
    """
    s = catalog_summary(storage)
    tracks = "  ".join(f"{v} {k}s" if k != "auto" else f"{v} untracked"
                       for k, v in sorted(s["tracks"].items())) or "(empty)"
    folders = sorted(s["folders"].items(), key=lambda kv: (-kv[1], kv[0]))
    folder_line = "  ".join(f"{k}/ {v}" for k, v in folders[:14])
    if len(folders) > 14:
        folder_line += f"  (+{len(folders) - 14} more folders)"
    L = [
        f"THE LIBRARY AT A GLANCE - {s['total']} asset(s) in total",
        f"  By type: {tracks}",
        f"  By folder: {folder_line or '(no folders yet)'}",
    ]
    if shown and s["total"] > shown:
        L.append(f"  The {what} listed below are the first {shown} of {s['total']}.")
    L += [
        "",
        "HOW TO SEE THE REST (never guess a name)",
        "  The studio answers read-only queries. Use whichever door you have:",
        "  - A tool-calling agent: MCP tool list_assets takes folder, search,",
        "    track, limit (max 500), offset - page through it.",
        "  - HTTP access: GET /api/query?what=assets&limit=100&offset=0",
        "    (add &folder=mobs, &search=guard, &track=model, &order=newest).",
        "    POST /api/query with the same keys as JSON works too.",
        "    The reply is {assets: [...], total, offset, next} - follow `next`.",
        "  - Neither: ASK THE OPERATOR to paste the page you need. Say the",
        "    query in plain words ('paste the assets in mobs/, offset 100').",
        "  /api/query?what=catalog is this block as JSON; ?what=tree is the",
        "  whole folder arrangement; ?what=asset&name=X is one asset's card.",
    ]
    return "\n".join(L)


def query_names_page(storage, folder: str = "", track: str = "",
                     limit: int = 60, placeable_only: bool = False) -> list:
    """One page of real asset rows for a prompt: name, track, folder.

    The same _asset_row shape /api/query returns, so what a model reads in
    a prompt and what it gets from a query never disagree. The internal
    ceiling is 2000 - the world prompt's full mode asks for far more than
    the old 500, and a cap the caller never asked for is a silent
    truncation: names past it simply vanished from the prompt.
    """
    boot = storage.get_bootstrap_state()
    out = []
    for pid, p in (boot.get("projects") or {}).items():
        if placeable_only and (p.get("track") or "") in ("texture",):
            continue
        f = (p.get("folder") or "").strip("/")
        if folder and not (f == folder.strip("/") or f.startswith(folder.strip("/") + "/")):
            continue
        tr = p.get("track") or "auto"
        if track and track != "any" and tr.lower() != track.lower():
            continue
        out.append({"id": pid, "name": p.get("name") or pid,
                    "folder": f, "track": tr})
    out.sort(key=lambda r: (r["folder"], r["name"].lower()))
    return out[:max(1, min(2000, limit))]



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



def doctrine_block(kind: str) -> str:
    """The craft layer for one track: how to design WELL, not just legally.

    The doctrine is OPTIONAL (the operator can switch it off in the prompt
    includes row, like BRIEF and SPEC) but ON by default: a model that
    only knows the grammar ships watertight beige boxes. One doctrine per
    track - architecture for structure, industrial design for prop - and
    never rules from another track's world.
    """
    if kind == "structure":
        return ARCHITECTURE_DOCTRINE.rstrip()
    if kind == "prop":
        return INDUSTRIAL_DOCTRINE.rstrip()
    return ""


def style_lock_text(lock: str, style: dict = None, kind: str = "model") -> str:
    """The standing art direction, marked as binding across every round.

    This is repeated in full on every prompt rather than stated once at the
    start of a chat. Style drift is silent - no compiler error catches "the
    palette is wrong" or "this mob does not match the other forty" - so the
    one instruction that cannot be checked afterwards is the one that has to
    be restated every time. It also keeps each prompt self-contained, so a
    round can be pasted into a brand-new chat and still come back on-style.

    (2026.12.20-7) THE LOCK IS SCOPED BY ASSET KIND. The palette sections
    that do not bind THIS kind drop out (an armour palette is not forced on
    an emissive VFX bank), with one line saying why they are absent - so
    the model never mistakes a scoped-out palette for a forgotten one.
    """
    from studio.palette import lock_body_for_kind
    scoped, pal_note = lock_body_for_kind(lock or "", kind or "model")
    body = scoped.strip()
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
    if pal_note:
        lines += ["", pal_note]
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



def textures_block(textures: list, scope: str = "") -> str:
    """The texture assets a structure may bind its materials to.

    A building names textures by the asset name they live under, so a model
    writing `material wall soot_iron_plate` is making a claim about the
    workspace. Listing what is actually there turns that from a guess into a
    choice - and a material bound to a name that does not exist is a broken
    building nobody notices until it spawns.

    (2026.12.15-3) `scope` names the folder the list was narrowed to: the
    operator sets which folder's textures may be named at all, and the AI
    is TOLD the list is closed to that folder - so it neither invents a
    name from outside nor wonders where the rest went.
    """
    if not textures:
        return ("TEXTURES AVAILABLE - none yet\n"
                "  This workspace has no compiling texture assets, so invent material\n"
                "  names that describe the surface you want and give each a color=.\n"
                "  The textures can be made afterwards under the names you chose.")
    narrowed = (f" - from {scope} and below, the sourcing scope the operator set"
                if scope else "")
    lines = ["TEXTURES AVAILABLE - bind materials to these names and no others"
             + narrowed]
    for t in textures[:40]:
        where = f"  [{t['folder']}]" if t.get("folder") else ""
        cols = ("  " + " ".join(t.get("colors") or [])) if t.get("colors") else ""
        lines.append(f"  {t['name']}{where}{cols}")
    if len(textures) > 40:
        lines.append(f"  ... and {len(textures) - 40} more")
        lines.append("  (the rest are one query away: /api/query?what=textures")
        lines.append("   with search= / limit= / offset= - or a plan")
        lines.append('   query op: {"op":"query","what":"textures","limit":100})')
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

    # (2026.12.15-4) FEATURE CHIPS. `features` is an optional list naming
    # the modules this prompt may carry. ABSENT = today's behaviour (every
    # module its conditions allow); PRESENT = only the named modules ride.
    # The track grammar is NEVER optional - one grammar per track, never
    # mixed - so it is not a chip.
    _feats_raw = payload.get("features")
    if isinstance(_feats_raw, str):
        _feats_raw = re.split(r"[\s,]+", _feats_raw)
    feats = [str(f).strip().lower() for f in _feats_raw
             if str(f).strip()] if isinstance(_feats_raw, (list, tuple)) else None

    def chip(name):
        return True if feats is None else (name in feats)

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
        "\n"
        "  SELF-CHECK (if you can run Python, or the operator can): dry-run every\n"
        "  document through the real compiler before it is applied -\n"
        "      python checks/self_check_source.py <your-file>\n"
        "  - and read the report: PASS/FAIL per document, the compiler's\n"
        "  diagnostics, the colour slots it produces, and an ASCII top-down\n"
        "  footprint of the shape. Fix every FAIL and re-run until CLEAN; only\n"
        "  then hand the documents over. A report pasted back to you is your\n"
        "  feedback loop - treat a FAIL as your own compile log.\n"
    )
    if HAS_DESIGNBRIDGE and db_core is not None:
        if kind == "flora":
            # (2026.12.6-6) FLORA GETS ITS OWN BASE, never designbridge's
            # generic prompt: that one carries the CAD grammar, which is
            # exactly the cross-track contamination the operator's audit
            # flagged. The flora grammar block below is the real teacher;
            # this base is only the role and the reasoning ladder.
            try:
                thinking = getattr(db_core, "THINKING", "") or ""
            except Exception:
                thinking = ""
            base = ("You are designing a real plant. You cannot see, and you will not\n"
                    "write mesh, vertex lists or scattered cubes. You will write a short\n"
                    "declarative flora document, and a compiler will build it, measure it\n"
                    "and describe it back to you in words so you can correct it.\n\n"
                    "THE BRIEF\n  " + brief.strip() + "\n")
            if thinking:
                base += "\n" + thinking + "\n"
            contract = getattr(db_core, "_OUTPUT_CONTRACT", "") or ""
        else:
            try:
                base = db_core.prompt_for(kind, brief, runnable=runnable)
                contract = getattr(db_core, "_OUTPUT_CONTRACT", "") or ""
            except Exception as exc:
                base = f"Design a game {kind}.\n\nTHE BRIEF\n  {brief}\n\n[prompt compiler unavailable: {exc}]"
    else:
        base = f"Design a game {kind}.\n\nTHE BRIEF\n  {brief}"

    where = " ".join(part for part in (name, f"({tag})" if tag else "", f"on {branch}" if branch else "") if part)
    extra = []

    # (2026.12.16-7) THE FOLDER'S OWN POLICIES. A bank in a scoped folder
    # is told the vfx/sfx policy it must satisfy (required trigger
    # prefixes, the palette, particle/gain ceilings, the default showcase
    # model); every model is told the shape budget in force - complexity
    # 5 of 5 unless the folder clamps it. The audit in SCOPE & BATCH
    # judges against the same ladder, so the prompt and the verdict can
    # never disagree.
    _shape = payload.get("_shapeControls") or {}
    if _shape:
        extra.append(
            "SHAPE & QUALITY BUDGET (" + (_shape.get("_from") or "folder scope") + ")\n"
            f"  Default complexity is {_shape.get('default_complexity', 5)} of 5"
            f" (up to {_shape.get('max_parts', 96)} parts,"
            f" {'watertight required' if _shape.get('require_watertight', True) else 'watertight off'}).\n"
            "  Complexity 5 budget: full multi-joint articulation, sub-assemblies,"
            " sockets, crisp surface detailing - readable trim without 1-voxel clutter.")
    if kind == "vfx":
        _vp = payload.get("_vfxPolicy") or {}
        if _vp:
            L = ["VFX POLICY (" + (_vp.get("_from") or "folder scope") + ") - REQUIRED"]
            if _vp.get("description"):
                L.append("  " + _vp["description"])
            if _vp.get("required_triggers"):
                L.append("  The bank must cover these trigger prefixes: "
                         + ", ".join(_vp["required_triggers"]))
            if _vp.get("palette_allow"):
                L.append("  Colours stay on the scope palette: "
                         + ", ".join(_vp["palette_allow"]))
            if _vp.get("max_particles_per_fx"):
                L.append(f"  Max {_vp['max_particles_per_fx']} particles per effect.")
            if _vp.get("default_showcase_model"):
                L.append("  Name the showcase model: "
                         + _vp["default_showcase_model"]
                         + " (a real asset in this workspace).")
            extra.append("\n".join(L))
    if kind == "sfx":
        _sp = payload.get("_sfxPolicy") or {}
        if _sp:
            L = ["SFX POLICY (" + (_sp.get("_from") or "folder scope") + ") - REQUIRED"]
            if _sp.get("description"):
                L.append("  " + _sp["description"])
            if _sp.get("required_cues"):
                L.append("  The bank must cover these cue prefixes: "
                         + ", ".join(_sp["required_cues"]))
            if _sp.get("regular_gain_range"):
                rng = _sp["regular_gain_range"]
                L.append(f"  Regular cues keep gain in {rng[0]:.2f}..{rng[1]:.2f};"
                         f"{' booms may reach ' + format(_sp['boom_max_gain'], '.2f') if _sp.get('boom_max_gain') is not None else ''}")
            if _sp.get("impact_max_dur"):
                L.append(f"  Impact cues stay under {_sp['impact_max_dur']:.2f}s.")
            # (2026.12.18-2) the SFX showcase host, mirroring the VFX line:
            # where the AI is asked to demonstrate its bank. Optional - a
            # bank without one plays standalone.
            if _sp.get("default_showcase_model"):
                L.append("  Name the showcase model: "
                         + _sp["default_showcase_model"]
                         + " (a real asset in this workspace)")
            extra.append("\n".join(L))

    prec = precedence_block(instruction or "", style_lock, dsl)
    if prec:
        extra.append(prec)
    if kind == "structure":
        # designbridge knows three tracks; the structure grammar is ours, so
        # the prompt has to carry it or the model is guessing at the syntax.
        extra.append(STRUCTURE_GRAMMAR)
        extra.append("NEW FORMS (2026.12.4-2): ground_extend (a base flare for "
                     "trunks and posts, ori=base) and diag_brace_45 (a 45 "
                     "degree strut, ori names its facing). Semantic ori names "
                     "work everywhere: slab_half ori=top, girder ori=along_z.")

        fb = forms_block((payload.get("style") or {}).get("forms"))
        if fb:
            extra.append(fb)
        # (2026.12.15-4) the texture catalogue is part of the lut module -
        # a features list without it means a round that must not name textures.
        if chip("lut_12_style_lock"):
            extra.append(textures_block(payload.get("textures") or [],
                                           str(payload.get("textureScope") or "")))
    if kind == "flora":
        # (2026.12.6-6) The flora grammar travels with every flora prompt -
        # without it the model was taught the CAD grammar for a tree.
        extra.append(FLORA_GRAMMAR)
        if chip("lut_12_style_lock"):
            extra.append(textures_block(payload.get("textures") or [],
                                           str(payload.get("textureScope") or "")))
    # (2026.12.16-5) THE WORKSPACE'S OWN EFFECTS AND SOUNDS. A model's
    # events may fire fx=/sfx= that live in BANK ASSETS - "this animation
    # of attack is using this sort of visual effects" only works when the
    # AI knows which effects exist. The same block teaches a bank prompt
    # the model names, so example=<model> names an asset that exists.
    _bank_fx = payload.get("_bankFx") or {}
    _bank_sfx = payload.get("_bankSfx") or {}
    _models = payload.get("_modelNames") or []
    if kind in ("model", "prop") and (_bank_fx or _bank_sfx):
        _lines = ["THE WORKSPACE'S OWN EFFECTS & SOUNDS - reuse before you invent"]
        if _bank_fx:
            _lines.append("  fx= (visual effects, from bank assets - fire by name in events):")
            by_bank = {}
            for nm, bank in _bank_fx.items():
                by_bank.setdefault(bank, []).append(nm)
            for bank, names in sorted(by_bank.items()):
                _lines.append(f"    bank '{bank}': " + ", ".join(sorted(names)))
        if _bank_sfx:
            _lines.append("  sfx= (sound cues, from bank assets - cue by name in events):")
            by_bank = {}
            for nm, bank in _bank_sfx.items():
                by_bank.setdefault(bank, []).append(nm)
            for bank, names in sorted(by_bank.items()):
                _lines.append(f"    bank '{bank}': " + ", ".join(sorted(names)))
        _lines.append("  An event may fire any of these by name even though this document")
        _lines.append("  does not define them - the studio resolves the name against the")
        _lines.append("  workspace's banks. Prefer an existing one over re-inventing it.")
        extra.append("\n".join(_lines))
    if kind in ("sfx", "vfx") and _models:
        extra.append(
            "THE WORKSPACE'S MODEL ASSETS - the display model\n"
            "  example=<model name> on the declaration line says which EXISTING model\n"
            "  this bank is shown on (the stage loads that model and plays the bank\n"
            "  against it). Pick a real name from this list:\n    "
            + ", ".join(_models[:40])
            + ("\n  ... and " + str(len(_models) - 40) + " more" if len(_models) > 40 else "")
        )
    if kind == "structure" and payload.get("botany"):
        # (2026.12.6-6) THE BOTANICAL ROUND: the model authors the SPEC
        # (a species profile), not raw cell fills - the studio expands it
        # into a connected-by-construction structure afterwards.
        extra.append(BOTANY_GRAMMAR)
        extra.append(
            "THIS ROUND - BOTANY SPEC\n"
            "  Write or adjust the species profile only, in the botany spec grammar\n"
            "  above. Do NOT write structure statements (fill/place/room) and do not\n"
            "  mix grammars - the studio generates the structure document from the\n"
            "  spec, compiles it with the real compiler, and reports the real\n"
            "  connectivity verdicts."
        )
    if GOTCHAS.get(kind):
        extra.append(GOTCHAS[kind])

    # The design doctrine: the craft layer, after the grammar and before the
    # art direction. Optional (like BRIEF and SPEC) but ON by default - the
    # operator asked for it to ship with every prompt until they say otherwise.
    doctrine = ""
    if payload.get("doctrine", True) is not False:
        doctrine = doctrine_block(kind)
        if doctrine:
            extra.append(doctrine)

    if auto_track:
        src = "the current source" if detect_kind_from_source(dsl) else "the brief"
        extra.append(
            f"TRACK - AUTO, resolved to {kind.upper()} from {src}\n"
            f"  This asset is not pinned to one track. The grammar above is the {kind} grammar\n"
            f"  because that is what {src} declares. Write a {kind} document and nothing else;\n"
            "  do not mix two grammars in one document."
        )
    else:
        # (2026.12.6-6) THE MISMATCH NOTE - a pinned track that disagrees
        # with the document is the silent killer: the structure compiled and
        # rendered while every prompt kept carrying the model grammar. The
        # pin is obeyed (the operator may be right and the detection wrong),
        # but the conflict is now said out loud, to the operator's AI too.
        detected = detect_kind_from_source(dsl)
        if detected and detected != kind:
            extra.append(
                f"TRACK - PINNED {kind.upper()}, BUT THE SOURCE DECLARES {detected.upper()}\n"
                f"  This asset is pinned to the {kind} track, so THIS prompt carries the {kind}\n"
                f"  grammar - yet the current document declares itself a {detected}. The operator\n"
                "  chose to proceed anyway (the detection may be wrong, not them). Obey the\n"
                f" {kind} grammar above; if the brief clearly belongs to the other track, say so\n"
                "  in your plan rather than silently writing the wrong grammar."
            )

    # Standing art direction leads the round context: it governs everything
    # that follows, including a NEW TAKE that otherwise inherits nothing.
    lock_block = style_lock_text(style_lock, payload.get("style"), kind)
    if lock_block and chip("lut_12_style_lock"):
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

    # (2026.12.23-6) THE SCALE ANCHORS MODULE - the proportion references a
    # blind author has no feel for, now DERIVED from the one canonical
    # table (styles.CANONICAL_ANCHORS / styles.KIND_SIZES) so no prompt can
    # teach a different humanoid than the scale lint enforces. Default ON
    # (feats unset); chip-gated when the caller sent a features list. The
    # chip id stays 'voxel_scale_anchors'.
    if chip("voxel_scale_anchors") and kind in ("model", "prop", "structure", "flora"):
        extra.append(scale_anchors_text(kind))

    # (2026.12.23-6) TARGET_SIZE FINALLY REACHES THE PROMPT. The scope
    # setting (storage.resolved_target_size) resolves per asset and
    # rides the payload as _targetSize (http_api's /api/prompt resolves
    # it); this line turns it into a contract the compile is measured
    # against - the selfcheck's size-vs-scope row judges the same value.
    _ts = str(payload.get("_targetSize") or payload.get("targetSize")
              or "").strip()
    if _ts and kind in ("model", "prop", "structure", "flora"):
        extra.append(f"operator scale target: {_ts} - the compiled result "
                     "must be within ±30% of it")

    # A model or prop's colour slots, and which already carry a texture.
    if kind in ("model", "prop") and payload.get("slots") \
            and chip("lut_12_style_lock"):
        extra.append(slot_block(payload.get("slots") or [],
                                payload.get("slotBindings") or {}, kind))

    # Clips alongside the geometry. Only the model track has bones to move.
    # (2026.12.15-4) The anim module is chip-gated: an explicit features list
    # without anim_clips_events means a geometry-only round, even when the
    # caller's wantClips was left over from an earlier round.
    if (payload.get("wantClips") or chip("anim_clips_events")) \
            and chip("anim_clips_events") and kind == "model":
        lvl = int(payload.get("complexity") or (payload.get("style") or {}).get("complexity") or 5)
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
        # (2026.12.6-4) THE GEOMETRY POLICY, CENTRAL. This block once taught
        # "a barrel is a cyl, never stepped boxes" - the 2026.12.6-2
        # consistency fix that made every door offer shaped primitives.
        # The operator's newer, explicit requirement overrides it: EVERY
        # STRATA MODEL IS BOXES ONLY (strata.geometry.v1). One rule, one
        # lint (designbridge.strata_geometry_lint), every door - the
        # engineered prompt, the model prompt, the batch/AUTO/restyle/fix
        # prompts and the compile preflight all refuse the same lines.
        from designbridge import (STRATA_GEOMETRY_RULE as _R,
                                  STRATA_GEOMETRY_SINCE as _S)
        extra.append(
            "WHAT THIS GRAMMAR HAS - and what the geometry policy forbids\n"
            "  Boxes are the whole geometry vocabulary: box from=(x,y,z)\n"
            "  to=(x,y,z) color=#rrggbb, several per bone, and\n"
            "  [array count=<n> dx= dy= dz=] stamping (ribs, spikes, teeth\n"
            "  in one line). Sockets name tip points (socket fist_r\n"
            "  bone=arm_r offset=(x,y,z)); fx and sfx statements carry the\n"
            "  model's own effects.\n"
            f"  THE POLICY ({_R}, since {_S}): this studio's models are BOXES\n"
            "  ONLY. cyl, tube, sphere, dome, cone, pyramid, wedge, hexagon,\n"
            "  ngon and prism are REFUSED at the door - do not write them.\n"
            "  Round and tapered masses are STEPPED BOX PROFILES: a barrel is\n"
            "  3 nested boxes shrinking in width, a dome is a 2-3 step cap, a\n"
            "  slope is 2-3 shelves, a bent limb is two offset boxes. 2-4 steps\n"
            "  read as round at Minecraft scale.\n"
            "  What genuinely does not exist: rotated boxes (rot= on a box is\n"
            "  parsed and silently discarded - rotate the BONE), material\n"
            "  ids, and emissive or glow channels (read glow as a bright\n"
            "  saturated colour). Any attribute this grammar does not list is\n"
            "  parsed and then silently discarded, and you will not be told.\n"
            "  If the brief asks for something this grammar cannot express, say\n"
            "  so plainly in your plan line rather than inventing syntax for it."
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
        ("Design doctrine", "DOCTRINE", bool(doctrine), False,
         "the craft layer - how to design well, not just legally"),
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


def _batch_grammar_base(kind: str, brief_line: str, runnable: bool = False) -> str:
    """The base grammar block for one track in a batch round.

    (2026.12.19) FLORA GETS ITS OWN BASE here, exactly as the single-asset
    door ruled (2026.12.6-6): db_core.prompt_for("flora") falls through to
    designbridge's GENERIC prompt - the CAD grammar, extrude/revolve/loft
    in millimetres - which is the cross-track contamination the operator's
    audit flagged once already. The FLORA_GRAMMAR block appended after the
    base is the real teacher; this base is the role and the reasoning
    ladder. THE BRIEF line rides at the END so every builder's own
    "cut at THE BRIEF" keeps the ladder and drops only the brief.
    """
    if kind == "flora":
        try:
            thinking = getattr(db_core, "THINKING", "") or ""
        except Exception:
            thinking = ""
        base = ("You are designing a real plant. You cannot see, and you will not\n"
                "write mesh, vertex lists or scattered cubes. You will write a short\n"
                "declarative flora document, and a compiler will build it, measure it\n"
                "and describe it back to you in words so you can correct it.\n")
        if thinking:
            base += "\n" + thinking + "\n"
        base += "\nTHE BRIEF\n  " + brief_line + "\n"
        return base
    try:
        return db_core.prompt_for(kind, brief_line, runnable=runnable)
    except Exception:
        return f"[{kind} grammar unavailable]"


def _cut_brief(base: str) -> str:
    """(2026.12.20-9) Remove THE BRIEF block - the heading and its lines,
    through to the first BLANK line - and nothing else.

    The operator's report: "im doing the visual effect, i have already
    selected that type, so IT SHOULD INCLUDE THE VOCAB FOR IT." The old
    batch cut ran from THE BRIEF to the next PURE-CAPS heading, and the
    vfx/sfx manuals carry lowercase in their section titles ("THE DOCUMENT
    - v1 statements and v2 blocks coexist in one bank"), so the cut ran
    on through THE DOCUMENT, CURVES AND RAMPS, THE KINDS and CRAFT RULES
    to OUTPUT CONTRACT - deleting 6,525 characters of the vfx statement
    vocabulary and 2,927 of the sfx one. The repair/edit builders were
    worse: they truncated AT THE BRIEF and kept only the role paragraph.
    Every manual's brief block ends with a blank line, so THIS cut stops
    there and leaves the grammar whole.
    """
    return re.sub(r"(?ms)^THE BRIEF\n.*?(?=\n\n)", "", base, count=1)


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
            base = _batch_grammar_base(kind, "(the briefs are listed below)",
                                       runnable=bool(payload.get("runnable", False)))
        except Exception:
            return f"[{kind} grammar unavailable]"
        # Cut the brief block ONLY (2026.12.20-9: the old pure-caps-heading
        # regex ate the whole vfx/sfx vocabulary - see _cut_brief).
        base = _cut_brief(base)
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
        if payload.get("fullDsl", True) is False:
            # SPEC switched off: the grammar is already in this chat. Say so
            # in one line rather than pasting it again - a batch prompt in a
            # long conversation was half repeated grammar.
            P.append("(omitted - the " + kind + " grammar is earlier in this chat.")
            P.append(" Write " + kind + " documents in exactly that grammar;")
            P.append(" if you are unsure of any statement, ask before inventing.)")
        else:
            P.append(grammar_for(kind))
        if kind == "structure":
            P.append(STRUCTURE_GRAMMAR)
        if kind == "flora":
            # (2026.12.19) The flora grammar travels with every flora prompt
            # (the single-asset door has carried it since 2026.12.6-6):
            # without it the batch taught the CAD grammar for a tree.
            P.append(FLORA_GRAMMAR)
        if GOTCHAS.get(kind):
            P.append(GOTCHAS[kind])
        # The craft layer rides the batch too - the same doctrine the single
        # prompt carries, ON by default, once per distinct track.
        if payload.get("doctrine", True) is not False:
            d = doctrine_block(kind)
            if d:
                P.append("")
                P.append(d)
        # (2026.12.20-7) THE STYLE LOCK AND SHAPE BUDGET ARE PER KIND. The
        # old batch computed one budget from kinds[0] and stamped it on
        # every asset - a [model, vfx] batch taught the model's box budget
        # to the bank and vice versa. The lock is kind-scoped too (an
        # armour palette binds the models, not the emissive bank).
        kb = style_lock_text(style_lock, style, kind)
        if kb:
            P.append("")
            P.append(kb)
        kc = style_constraints_text(kind, style, 0, f"the {kind} assets in this batch")
        if kc:
            P.append("")
            P.append(kc)
        kn = size_budget_note(kind, style, f"the {kind} assets in this batch")
        if kn:
            P.append(kn.rstrip())

    folder = str(payload.get("folder") or "").strip()
    if folder:
        P.append("")
        P.append(f"DESTINATION FOLDER: {folder}/ - new assets are filed there.")

    # ---- the animation lock, once, FOR THE MODEL ITEMS ------------------
    # (2026.12.20-7) The clips block teaches `fx <name> <kind>` INSIDE a
    # model document; it is MODEL vocabulary, so it rides under the model
    # context only - never beside a bank grammar, where the model read
    # two fx syntaxes in one prompt and merged them.
    anim_lock = payload.get("animLock") or {}
    lock_clips = anim_lock.get("clips") or []
    want_clips = bool(payload.get("wantClips")) or bool(lock_clips)
    if want_clips and "model" in kinds:
        lvl = int((style or {}).get("complexity") or 5)
        P.append("")
        P.append("FOR THE MODEL ASSETS ONLY (the bank/texture/structure assets")
        P.append("have nothing to do with this section - never use its")
        P.append("statements in their documents):")
        P.append("")
        P.append(clips_block([c["name"] for c in lock_clips], lvl))
        if lock_clips:
            sc = anim_lock.get("fromLabel") or "folder"
            P.append("REQUIRED ANIMATION LOCK (" + sc + ") - every MODEL in this")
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
    # (2026.12.20-7) removed the kinds[0] whole-batch budget - each kind's
    # budget now rides under its own grammar section above.
    folders = payload.get("_folders")
    if folders is not None:
        P.append("")
        P.append(folders_block(folders, folder))

    P.append("")
    P.append(
        "OUTPUT CONTRACT - the batch version, follow exactly\n"
        "  1. One fenced code block per asset, in the order of THE BRIEFS, each\n"
        "     starting with its first keyword line (model \"name\" / design \"name\" /\n"
        "     texture \"name\" / structure \"name\" / flora \"name\" /\n"
        "     soundbank \"name\" / vfxbank \"name\").\n"
        "  2. Before each fence, one line:  ## <asset name>\n"
        "  3. At most one short plan line per asset, above its fence. Nothing else\n"
        "     between the fences. No patch, no fragment - complete documents only.\n"
        "  4. If an asset had to depart from its brief, one 'deviations:' line after\n"
        "     its fence. Nothing else after the last fence.\n"
        "\n"
        "LANGUAGE FENCE - one grammar per fence, never two\n"
        "  The FIRST KEYWORD of each fence decides which grammar that document\n"
        "  speaks, and it speaks ONLY that grammar, all the way down. A model\n"
        "  fence gets model statements; a vfxbank fence gets bank statements.\n"
        "  Never mix, never borrow a statement from another section, never\n"
        "  answer one asset in another asset's language - a document that\n"
        "  mixes two grammars FAILS the compile, and the repair round will\n"
        "  quote every wrong line back at you."
    )
    text = "\n".join(P)
    return {"ok": True, "prompt": text, "length": len(text),
            "items": [{"name": it["name"], "kind": it["kind"]} for it in items],
            "kinds": kinds,
            "lines": text.count("\n") + 1}


# ---------------------------------------------------------------------
# BATCH REPAIR + BATCH RESTYLE - the whole-folder round trips.
#
# The single-asset FIX mode fixed one asset at a time; a folder with eight
# broken models meant eight copy-paste rounds. Both builders below treat
# the FOLDER as the unit: scan it, show the operator what is wrong (or
# what is being restyled), compile everything the AI needs into ONE
# prompt, and take one pasted answer that the intake files as new
# revisions of the existing assets (dup=version).
# ---------------------------------------------------------------------

def _error_lines(report: str, cap: int = 10) -> list:
    """The diagnostic lines out of a compiler report, capped and de-noised.

    (2026.12.20-7) THE REPAIR EXPORT STOPPED DROPPING ERRORS. The old
    filter matched only the legacy `[ERROR]`/`FIX:` shapes, so a v2 bank
    report - whose diagnostics print as `[SYNTAX] line N: ...` with an
    indented `fix:` - matched NOTHING and every FAIL revision exported as
    `(the revision is marked FAIL but carries no error lines)`. Both
    shapes are recognized now, and the cap is on LINES not errors, high
    enough to carry a whole 98-error round (the point of a repair prompt
    is the exact {line, code, message, fix} of every one of them).
    """
    out = []
    for line in (report or "").splitlines():
        s = line.rstrip()
        if ("[ERROR]" in s or "[SYNTAX]" in s or "[SYSTEM]" in s
                or "[SYSTEM-NOTE]" in s
                or s.lstrip().startswith("FIX:")
                or s.lstrip().startswith("fix:")):
            out.append(s)
        if len(out) >= cap * 2:
            break
    return out[:cap] or ["(the revision is marked FAIL but carries no error lines)"]


def _folder_projects(storage, folder: str) -> list:
    """Every project in a folder (and below), with its head commit row."""
    folder = (folder or "").strip().strip("/")
    boot = storage.get_bootstrap_state()
    out = []
    for pid, p in (boot.get("projects") or {}).items():
        f = (p.get("folder") or "").strip("/")
        if folder and not (f == folder or f.startswith(folder + "/")):
            continue
        commits = p.get("commits") or []
        head = next((c for c in commits if c.get("id") == p.get("headCommitId")), None) \
            or (commits[-1] if commits else None)
        out.append({"id": pid, "name": p.get("name") or pid,
                    "folder": f, "track": p.get("track") or "auto",
                    "brief": p.get("brief") or "",
                    "head": head or {}})
    out.sort(key=lambda r: r["name"].lower())
    return out


def _multi_folder_projects(storage, folder: str, folders: list = None) -> list:
    """Projects under ONE folder, or under SEVERAL at once (2026.12.4-9:
    the multi-folder batch fix). `folders` wins when given; a duplicate
    asset under two overlapping scopes appears once."""
    if not folders:
        return _folder_projects(storage, folder)
    seen, rows = set(), []
    for f in folders:
        for r in _folder_projects(storage, str(f)):
            if r["id"] not in seen:
                seen.add(r["id"])
                rows.append(r)
    rows.sort(key=lambda r: r["name"].lower())
    return rows


def _resolve_locks_per_asset(storage, rows: list) -> list:
    """(2026.12.19) The standing art direction resolved PER ASSET.

    The batch builders used to resolve ONE lock chain for the whole round
    (the first scope folder's, or the most common folder's) and stamp it
    "applies to every asset in this project" - so an armour-folder lock
    bled onto a nature flora in a multi-folder round. Each row gets its
    own folder's lock text under `_lock`; the returned list is every
    lockFrom label the round actually used (the old single-chain labels,
    unioned).
    """
    labels = []
    for r in rows:
        try:
            chain = storage.lock_chain_for_folder(r.get("folder") or "")
            r["_lock"] = chain.get("text") or ""
            for c in chain.get("chain", []):
                if c.get("set") and c["label"] not in labels:
                    labels.append(c["label"])
        except Exception:
            r["_lock"] = ""
    return labels


def _lock_runs(rows: list) -> list:
    """(2026.12.19) Consecutive runs of identical standing art direction:
    [(lock_text, [rows])]. Assets under the same lock share one block; a
    change of lock starts a new one, so a lock never reaches across the
    assets it does not cover.

    (2026.12.20-7) THE RUN KEY IS (lock, KIND): the lock is scoped per
    asset kind now, so a vfx bank and a model under the same folder lock
    get their own rendered block - the armour palette that binds the
    model is filtered out of the bank's block, not smeared over both.
    """
    runs, cur_key, cur_rows = [], None, []
    for r in rows:
        key = (r.get("_lock") or "", r.get("kind") or "model")
        if cur_rows and key == cur_key:
            cur_rows.append(r)
        else:
            if cur_rows:
                runs.append((cur_key[0], cur_rows))
            cur_key, cur_rows = key, [r]
    if cur_rows:
        runs.append((cur_key[0], cur_rows))
    return runs


def fixbatch_scan(storage, folder: str = "", project_ids: list = None,
                 folders: list = None, unfiled: bool = False) -> list:
    """Every asset in a folder - or in SEVERAL folders at once - whose
    head FAILS.

    Returns rows the UI shows before any prompt is built - the operator
    sees WHAT is broken and HOW MANY before committing to a round. Each
    row carries its own folder, so a multi-folder round stays legible.

    (2026.12.23-9) unfiled=True scopes the scan to assets with NO folder -
    the honest form of the error center's "(unfiled)" FIX FOLDER door,
    which used to pass folder="" and silently scan the WHOLE library.

    (2026.12.20-7) Each row carries STRUCTURED diagnostics first - the
    exact {line, code, message, fix} rows persisted on the commit at
    compile time - falling back to the report text only when a commit
    predates them. `error_count > 0` with an empty list is impossible.
    """
    rows = _multi_folder_projects(storage, folder, folders)
    if unfiled:
        rows = [r for r in rows if not (r.get("folder") or "").strip("/")]
    if project_ids is not None:
        want = {str(x) for x in project_ids}
        rows = [r for r in rows if r["id"] in want or r["name"] in want]
    broken = []
    for r in rows:
        head = r["head"]
        if not head:
            continue
        if (head.get("status") or "PASS") == "PASS" and not head.get("errors"):
            continue
        params = head.get("params") or {}
        diag = params.get("diagnostics") or {}
        struct_lines = []
        for chan in ("system", "syntax"):
            for d in (diag.get(chan) or []):
                struct_lines.append(
                    f"line {d.get('line', 0)}: [{d.get('code', '')}] "
                    f"{d.get('message', '')}"
                    + (f"  |  fix: {d.get('fix', '')}" if d.get("fix") else ""))
        error_rows = struct_lines or _error_lines(head.get("report") or "", cap=240)
        broken.append({
            "id": r["id"], "name": r["name"],
            "kind": detect_kind_from_source(head.get("dsl") or "")
                    or (r["track"] if r["track"] in TRACK_KINDS else "model"),
            "folder": r.get("folder") or "",
            "tag": head.get("tag") or "", "errors": head.get("errors") or 1,
            "lines": error_rows,
            "source": head.get("dsl") or "",
        })
    return broken


def fixbatch_prompt(storage, folder: str = "", project_ids: list = None,
                    include_source: bool = True, doctrine: bool = True,
                    folders: list = None, unfiled: bool = False) -> dict:
    """ONE repair prompt for every broken asset in a folder - or in
    SEVERAL folders at once (2026.12.4-9: the multi-folder batch fix
    round; each asset carries its own folder so the reply stays
    legible and the provenance is unambiguous).

    The grammar is stated once per distinct track (the same economy as the
    batch-create prompt); each broken asset appears with its error lines
    and - unless the operator said the sources are already in the chat -
    its full current document. The answer is one fenced block per asset,
    which the studio files as new revisions of the SAME assets.
    """
    broken = fixbatch_scan(storage, folder, project_ids, folders=folders,
                           unfiled=unfiled)
    if not broken:
        return {"ok": True, "prompt": "", "broken": [], "count": 0,
                "unfiled": bool(unfiled),
                "folders": folders or ([folder] if folder else [])}
    # The intake caps one paste at 24 documents; a bigger repair set is
    # split into rounds, worst (most errors) first.
    broken.sort(key=lambda r: -int(r["errors"] or 0))
    over = []
    if len(broken) > 24:
        over = broken[24:]
        broken = broken[:24]

    kinds = []
    for b in broken:
        k = b["kind"] if b["kind"] in TRACK_KINDS else "model"
        b["kind"] = k
        if k not in kinds:
            kinds.append(k)

    scope_labels = [str(f).strip().strip("/") for f in (folders or []) if str(f).strip()]
    if not scope_labels and (folder or "").strip():
        scope_labels = [(folder or "").strip().strip("/")]
    folder_label = ", ".join(f"{s}/" for s in scope_labels)
    P = [f"A BATCH REPAIR ROUND - {len(broken)} BROKEN ASSET(S) in "
         + (folder_label or "the library")]
    P.append(
        "Every asset below failed to compile. Repair them ALL in ONE reply: the\n"
        "grammar for each kind appears once, then each broken asset with the\n"
        "compiler's own error lines. Fix what the lines name, keep everything\n"
        "that already works, and answer with one fenced block per asset - the\n"
        "complete document, never a patch. The studio files each block as the\n"
        "asset's next revision, so a missing fence is an asset left broken.")
    P.append("")
    P.append("HOW TO REPAIR")
    P.append("  - Read the error lines first. Each names a line number, a cause and a")
    P.append("    FIX; do exactly that, nothing more.")
    P.append("  - Repair means repair: same intent, same palette, same proportions.")
    P.append("    Do not redesign, restyle or rename anything.")
    P.append("  - Keep the document's first keyword (model/design/texture/structure/")
    P.append("    flora/soundbank/vfxbank) and its name exactly as given - the name is")
    P.append("    how the reply is filed.")
    P.append("  - If an error looks like a wrong track (a model keyword on a texture),")
    P.append("    say so under 'deviations:' after that asset's fence and still send")
    P.append("    your best document for it.")

    for kind in kinds:
        base = _batch_grammar_base(kind, "(the broken assets are listed below)")
        # (2026.12.20-9) Cut the brief block only. The old truncate-at-
        # THE BRIEF kept the vfx/sfx ROLE paragraph and threw away the
        # entire statement vocabulary - a bank repair round answered in
        # invented syntax. See _cut_brief.
        base = _cut_brief(base)
        i = base.find("OUTPUT CONTRACT")
        if i >= 0:
            base = base[:i]
        base = re.sub(r"(?m)^([ \t]*)<<<[ \t]*DESIGN[ \t]*$", r"\1```", base)
        base = re.sub(r"(?m)^([ \t]*)>>>[ \t]*$", r"\1```", base)
        P.append("")
        P.append("=" * 70)
        P.append(f"THE {kind.upper()} GRAMMAR - applies to every {kind} below")
        P.append(base.rstrip())
        if kind == "structure":
            P.append(STRUCTURE_GRAMMAR)
        if kind == "flora":
            # (2026.12.19) The flora grammar travels with every flora prompt
            # (the single-asset door has carried it since 2026.12.6-6):
            # without it the batch taught the CAD grammar for a tree.
            P.append(FLORA_GRAMMAR)
        if GOTCHAS.get(kind):
            P.append(GOTCHAS[kind])
        if doctrine:
            d = doctrine_block(kind)
            if d:
                P.append("")
                P.append(d)

    # (2026.12.19) THE LOCK IS RESOLVED PER ASSET, so a repair cannot
    # silently restyle and a lock cannot leak: the old code resolved ONE
    # chain from the FIRST scope folder and stamped it "applies to every
    # asset in this project", which bled an armour-folder lock onto
    # STRATA/Nature flora. Each asset carries its own folder's direction
    # now - printed under the asset, one block per run of identical locks;
    # a round where every asset resolves the SAME text keeps the old
    # single round-level block (which is what a one-folder round always
    # was).
    lock_from = _resolve_locks_per_asset(storage, broken)
    _round_lock = (broken[0].get("_lock") or "") if broken else ""
    _locks_all_same = all((b.get("_lock") or "") == _round_lock for b in broken)
    if _locks_all_same and _round_lock:
        P.append("")
        P.append(style_lock_text(_round_lock, {}, kinds[0]))

    P.append("")
    P.append("THE BROKEN ASSETS - one per number, in answer order")
    n = 0
    for _lock_text, _group in _lock_runs(broken):
        if _lock_text and not _locks_all_same:
            P.append("")
            P.append(style_lock_text(_lock_text, {}, _group[0]["kind"]))
            if len(_group) > 1:
                P.append(f"(this standing art direction applies to the next {len(_group)} assets)")
        for b in _group:
            n += 1
            P.append(f"{n}. {b['name']}  [{b['kind']}]"
                     + (f"  in {b.get('folder') or 'unfiled'}/" if len(scope_labels) > 1
                        or (b.get("folder") and scope_labels != [b["folder"]]) else "")
                     + f"  ({b['tag']}, {b['errors']} error(s))")
            for ln in b["lines"]:
                P.append("   " + ln.strip())
            if include_source and b["source"]:
                P.append("   CURRENT SOURCE (repair this document):")
                for ln in b["source"].splitlines():
                    P.append("     " + ln)
            elif not include_source:
                P.append("   (the source is already in this chat - resend the whole document anyway)")
    if over:
        P.append("")
        P.append(f"{len(over)} more broken asset(s) are waiting for the next round:")
        P.append("  " + ", ".join(b["name"] for b in over[:20])
                 + (" ..." if len(over) > 20 else ""))

    P.append("")
    P.append(
        "OUTPUT CONTRACT - the repair version, follow exactly\n"
        "  1. One fenced code block per asset, in the order above, each starting\n"
        "     with its first keyword line (model/design/texture/structure/flora/\n"
        "     soundbank/vfxbank) and the SAME name.\n"
        "  2. Before each fence, one line:  ## <asset name>\n"
        "  3. At most one short line per asset saying what was wrong. Nothing\n"
        "     else between fences. Complete documents only - never a patch.\n"
        "  4. An asset you cannot repair: still send its best document, with a\n"
        "     'deviations:' line after its fence saying what blocked you."
    )
    text = "\n".join(P)
    return {"ok": True, "prompt": text, "length": len(text),
            # Every row carries its own folder (2026.12.4-9) so a
            # multi-folder repair round is unambiguous in the UI.
            "broken": [{**{k: b.get(k) for k in ("id", "name", "kind", "tag", "errors")},
                        "folder": b.get("folder") or ""}
                       for b in broken],
            "waiting": [b["name"] for b in over],
            "count": len(broken), "kinds": kinds,
            "lockFrom": lock_from,
            "includeSource": bool(include_source)}


def editbatch_prompt(storage, project_ids: list = None, instruction: str = "",
                     include_source: bool = True, doctrine: bool = True) -> dict:
    """(2026.12.5-3) ONE custom-edit prompt for a SELECTION of assets.

    "basically all of the features of what you can do on a single model
    should have their batch version... or change something... where the
    user can edit and give custom instruction on those." The batch fix
    round repairs what the COMPILER says is broken; this round applies
    whatever edit the OPERATOR says - one instruction, every selected
    asset, one reply, filed as each asset's next revision.

    Same shape as the repair round (grammar once per track, full sources,
    one fenced block per asset, same names) so the intake and the filing
    block work unchanged.
    """
    instruction = (instruction or "").strip()
    if not instruction:
        raise ValueError("Write the edit first - what should change in every selected asset?")
    rows = _multi_folder_projects(storage, "", folders=None)
    want = {str(x) for x in (project_ids or [])}
    if not want:
        raise ValueError("Tick some assets first.")
    if want:
        rows = [r for r in rows if r["id"] in want or r["name"] in want]
    if not rows:
        raise ValueError("None of the ticked assets are in the library anymore.")
    # Only assets with a real head document can be edited; the rest are
    # reported so the scan card can say so.
    items, skipped = [], []
    for r in rows:
        head = r["head"]
        if head and (head.get("dsl") or "").strip():
            items.append(r)
        else:
            skipped.append(r["name"])
    if not items:
        raise ValueError("None of the selected assets have a compiled document to edit yet.")
    over = []
    if len(items) > 24:
        over = items[24:]
        items = items[:24]

    kinds = []
    for it in items:
        # _folder_projects rows speak "track"; the grammar vocabulary is
        # the kind the fixbatch round already speaks. (2026.12.19) The kind
        # is read off the DOCUMENT first, like the repair round: an AUTO
        # asset's track stamp is "auto" (not a kind), and the old fallback
        # made every AUTO asset a "model" - so a flora edit prompt taught
        # the box/bone model grammar.
        k = detect_kind_from_source((it["head"].get("dsl") or "")) \
            or (it.get("track") if it.get("track") in TRACK_KINDS else "model")
        it["kind"] = k
        if k not in kinds:
            kinds.append(k)

    P = [f"A BATCH EDIT ROUND - {len(items)} ASSET(S), ONE INSTRUCTION"]
    P.append(
        "Every asset below gets the SAME edit, written by the operator. Apply\n"
        "it to all of them in ONE reply: the grammar for each kind appears\n"
        "once, then each asset with its full current document. Answer with one\n"
        "fenced block per asset - the complete edited document, never a patch.\n"
        "The studio files each block as the asset's next revision, so a missing\n"
        "fence is an asset left unedited.")
    P.append("")
    P.append("THE INSTRUCTION - apply this to every asset below, exactly:")
    for ln in instruction.splitlines():
        P.append("  " + ln)
    P.append("")
    P.append("HOW TO EDIT")
    P.append("  - The instruction is the only change. Everything it does not name")
    P.append("    stays exactly as it is - same palette, same proportions, same names.")
    P.append("  - Keep each document's first keyword (model/design/texture/structure/")
    P.append("    flora/soundbank/vfxbank) and its name exactly as given - the name is how")
    P.append("    the reply is filed.")
    P.append("  - If the instruction is impossible for one asset (a texture edit on a")
    P.append("    model, say so), still send its best document with a 'deviations:' line")
    P.append("    after its fence naming what blocked you.")

    for kind in kinds:
        base = _batch_grammar_base(kind, "(the assets to edit are listed below)")
        # (2026.12.20-9) Cut the brief block only - the vocabulary rides
        # the batch edit round too (see _cut_brief).
        base = _cut_brief(base)
        i = base.find("OUTPUT CONTRACT")
        if i >= 0:
            base = base[:i]
        base = re.sub(r"(?m)^([ \t]*)<<<[ \t]*DESIGN[ \t]*$", r"\1```", base)
        base = re.sub(r"(?m)^([ \t]*)>>>[ \t]*$", r"\1```", base)
        P.append("")
        P.append("=" * 70)
        P.append(f"THE {kind.upper()} GRAMMAR - applies to every {kind} below")
        P.append(base.rstrip())
        if kind == "structure":
            P.append(STRUCTURE_GRAMMAR)
        if kind == "flora":
            # (2026.12.19) The flora grammar travels with every flora prompt
            # (the single-asset door has carried it since 2026.12.6-6):
            # without it the batch taught the CAD grammar for a tree.
            P.append(FLORA_GRAMMAR)
        if GOTCHAS.get(kind):
            P.append(GOTCHAS[kind])
        if doctrine:
            d = doctrine_block(kind)
            if d:
                P.append("")
                P.append(d)

    # (2026.12.19) THE LOCK IS RESOLVED PER ASSET, like the repair round:
    # the old code took the MOST COMMON folder's lock and stamped it on
    # every asset in the round, so a lock from one folder bled onto assets
    # it does not cover. Each asset carries its own folder's direction,
    # printed under the asset; a round where every asset resolves the
    # SAME text keeps the old single round-level block.
    _resolve_locks_per_asset(storage, items)
    _round_lock = (items[0].get("_lock") or "") if items else ""
    _locks_all_same = all((it.get("_lock") or "") == _round_lock for it in items)
    if _locks_all_same and _round_lock:
        P.append("")
        P.append(style_lock_text(_round_lock, {}, kinds[0]))

    P.append("")
    P.append("THE ASSETS - one per number, in answer order")
    n = 0
    for _lock_text, _group in _lock_runs(items):
        if _lock_text and not _locks_all_same:
            P.append("")
            P.append(style_lock_text(_lock_text, {}, _group[0]["kind"]))
            if len(_group) > 1:
                P.append(f"(this standing art direction applies to the next {len(_group)} assets)")
        for it in _group:
            n += 1
            P.append(f"{n}. {it['name']}  [{it['kind']}]"
                     + (f"  in {it.get('folder')}/" if it.get("folder") else "")
                     + f"  ({(it['head'].get('tag') or '')})")
            if include_source and (it["head"].get("dsl") or "").strip():
                P.append("   CURRENT SOURCE (apply the instruction to this document):")
                for ln in (it["head"].get("dsl") or "").splitlines():
                    P.append("     " + ln)
            else:
                P.append("   (the source is already in this chat - resend the whole document anyway)")
    if over:
        P.append("")
        P.append(f"{len(over)} more asset(s) are waiting for the next round:")
        P.append("  " + ", ".join(it["name"] for it in over[:20])
                 + (" ..." if len(over) > 20 else ""))

    P.append("")
    P.append(
        "OUTPUT CONTRACT - the edit version, follow exactly\n"
        "  1. One fenced code block per asset, in the order above, each starting\n"
        "     with its first keyword line (model/design/texture/structure/flora/\n"
        "     soundbank/vfxbank) and the SAME name.\n"
        "  2. Before each fence, one line:  ## <asset name>\n"
        "  3. At most one short line per asset saying what you changed. Nothing\n"
        "     else between fences. Complete documents only - never a patch.\n"
        "  4. An asset the instruction does not fit: still send its best\n"
        "     document, with a 'deviations:' line after its fence."
    )
    text = "\n".join(P)
    return {"ok": True, "prompt": text, "length": len(text),
            "items": [{"id": it["id"], "name": it["name"], "kind": it["kind"],
                       "folder": it.get("folder") or "",
                       "tag": it["head"].get("tag") or ""}
                      for it in items],
            "skipped": skipped,
            "waiting": [it["name"] for it in over],
            "count": len(items), "kinds": kinds,
            "instruction": instruction,
            "includeSource": bool(include_source)}


def restyle_prompt(storage, folder: str = "", style_lock: str = "",
                   include_source: bool = False, doctrine: bool = True,
                   limit: int = 24, project_ids: list = None) -> dict:
    """ONE restyle prompt for every asset in a folder - or a selection.

    Batch-apply a style: the folder's (or a passed) style lock becomes the
    contract, every asset in scope is listed with its brief and -
    optionally - its current source for reference, and the answer is one
    redesigned document per asset, filed as new revisions. `project_ids`
    narrows the scope to an explicit selection (the SELECTION BATCH door);
    the lock still comes from the folder the first of them lives in when
    none is passed.
    """
    rows = _folder_projects(storage, folder)
    if project_ids is not None:
        # An explicit selection beats the folder scope: the operator ticked
        # exactly these. A selection can span folders, so it is taken from
        # the WHOLE library, not from inside one folder - and an EMPTY
        # selection is an empty scope, never the whole library by accident.
        want = {str(x) for x in project_ids}
        rows = [r for r in _folder_projects(storage, "")
                if r["id"] in want or r["name"] in want]
    if not rows:
        return {"ok": False, "error": "That scope holds no assets yet.", "prompt": ""}
    chosen, waiting = rows[:limit], rows[limit:]

    kinds = []
    for r in chosen:
        # (2026.12.19) The kind is read off the DOCUMENT, like the repair
        # and edit rounds: an AUTO asset's track stamp is "auto" (not a
        # kind), and the old fallback made every AUTO asset a "model" - so
        # a flora restyle prompt taught the box/bone model grammar.
        k = detect_kind_from_source((r["head"].get("dsl") or "")) \
            or (r["track"] if r["track"] in TRACK_KINDS else "model")
        r["kind"] = k
        if k not in kinds:
            kinds.append(k)

    folder_label = (folder or "").strip().strip("/")
    P = [f"A BATCH RESTYLE ROUND - {len(chosen)} ASSET(S) in {folder_label or 'the library'}"]
    P.append(
        "Every asset below is being restyled under one art direction. Keep each\n"
        "asset's identity - what it IS stays what it is - and re-express it under\n"
        "the style lock below. Answer with one fenced block per asset; the studio\n"
        "files each as the asset's next revision.")
    for kind in kinds:
        base = _batch_grammar_base(kind, "(the assets are listed below)")
        # (2026.12.20-9) Cut the brief block only - the vocabulary rides
        # the restyle round too (see _cut_brief; the fourth and last
        # truncate-at-THE BRIEF site).
        base = _cut_brief(base)
        i = base.find("OUTPUT CONTRACT")
        if i >= 0:
            base = base[:i]
        base = re.sub(r"(?m)^([ \t]*)<<<[ \t]*DESIGN[ \t]*$", r"\1```", base)
        base = re.sub(r"(?m)^([ \t]*)>>>[ \t]*$", r"\1```", base)
        P.append("")
        P.append("=" * 70)
        P.append(f"THE {kind.upper()} GRAMMAR - applies to every {kind} below")
        P.append(base.rstrip())
        if kind == "structure":
            P.append(STRUCTURE_GRAMMAR)
        if kind == "flora":
            # (2026.12.19) The flora grammar travels with every flora prompt
            # (the single-asset door has carried it since 2026.12.6-6):
            # without it the batch taught the CAD grammar for a tree.
            P.append(FLORA_GRAMMAR)
        if GOTCHAS.get(kind):
            P.append(GOTCHAS[kind])
        if doctrine:
            d = doctrine_block(kind)
            if d:
                P.append("")
                P.append(d)

    lock_block = style_lock_text(style_lock, {}, kinds[0] if kinds else "model")
    if lock_block:
        P.append("")
        P.append(lock_block)
    P.append("")
    P.append("WHAT 'RESTYLE' MEANS HERE")
    P.append("  - The lock above is the contract: palette, materials, wear, silhouette.")
    P.append("  - Silhouette and proportions may shift to obey it; the asset's purpose")
    P.append("    and name must not. A barrel is still a barrel.")
    P.append("  - Keep every asset's own functional parts - handles, lids, eyes, wheels.")
    P.append("  - A texture asset restyles as palette + layer character, not as a new motif.")

    P.append("")
    P.append("THE ASSETS - one per number, in answer order")
    for n, r in enumerate(chosen, 1):
        P.append(f"{n}. {r['name']}  [{r['kind']}]")
        if r["brief"]:
            P.append("   " + r["brief"].replace("\n", " ")[:200])
        if include_source and (r["head"].get("dsl") or ""):
            P.append("   CURRENT SOURCE (restyle this document):")
            for ln in (r["head"].get("dsl") or "").splitlines():
                P.append("     " + ln)
    if waiting:
        P.append("")
        P.append(f"{len(waiting)} more asset(s) follow in the next round - not in this one.")

    P.append("")
    P.append(
        "OUTPUT CONTRACT - the restyle version, follow exactly\n"
        "  1. One fenced code block per asset, in the order above, each starting\n"
        "     with its first keyword line (model/design/texture/structure/flora/\n"
        "     soundbank/vfxbank) and the SAME name.\n"
        "  2. Before each fence, one line:  ## <asset name>\n"
        "  3. At most one short line per asset on what the new style changed.\n"
        "  4. Complete documents only - never a patch, never a fragment."
    )
    text = "\n".join(P)
    return {"ok": True, "prompt": text, "length": len(text),
            "items": [{"id": r["id"], "name": r["name"], "kind": r["kind"]}
                      for r in chosen],
            "waiting": len(waiting), "count": len(chosen), "kinds": kinds}


def jsonpick_prompt(storage_or_projects, projects: list = None) -> str:
    """Which assets to export, answered as one JSON block.

    The real names are the payload: a model that cannot see the library
    invents names, and an invented name selects nothing. The full list no
    longer rides the prompt - the catalog contract says how much is shown
    and how to page the rest, so a 2,000-asset library and a 20-asset one
    cost the same prompt and the same clipboard.
    """
    storage = None
    if hasattr(storage_or_projects, "get_bootstrap_state"):
        storage = storage_or_projects
    elif projects is None and isinstance(storage_or_projects, list):
        projects = storage_or_projects

    if storage is not None:
        rows = query_names_page(storage, limit=60)
    else:
        rows = (projects or [])[:60]

    names = []
    for p in rows:
        where = (p.get("folder") or "") + "/" if p.get("folder") else "(unfiled)"
        names.append(f'  - {p.get("name") or p.get("id")}   (id: {p.get("id")})   '
                     f'{where}  [{p.get("kind") or p.get("track") or "auto"}]')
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
    ]
    if storage is not None:
        L.append(catalog_block(storage, shown=len(names)))
        L.append("")
        L.append("PICK ONLY FROM REAL NAMES - the first page is:")
    else:
        L.append("Do not invent names. Pick only from this list:")
    L.append("\n".join(names) if names else "  (no assets yet)")
    L += [
        "",
        "If none of them fit what I asked for, say so in plain words instead of",
        "guessing, and return no json. If the one you want is probably beyond",
        "this page, ask for the next page before you guess.",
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
        L.append(f"  ... and {len(folders) - 30} more. The whole arrangement is")
        L.append("  one query away: /api/query?what=tree (or MCP list_assets)")
        L.append("  with a folder= filter - ask before you invent a path.")
    if open_folder:
        L.append(f"  The asset this prompt is about lives in: {open_folder}/")
    return "\n".join(L)


# ---------------------------------------------------------------------
# The world prompt: the Minecraft-style scene builder, as one JSON doc
# ---------------------------------------------------------------------
# How many light zones the world prompt lists before "and more" -
# a 64-zone rig would swamp the paste.
MAX_LIGHT_ZONES_PROMPT = 24

# (2026.12.16-1) THE COMPLETE VIEW. The world prompt used to carry only
# per-material counts, so an AI asked to EXTEND a place could not see the
# place: it invented a parallel world next to the real one. The operator
# can now send the actual map - layer by layer, run-length encoded - and
# the AI answers against the world as it stands. The cap keeps one
# runaway terrain from swamping the paste; past it the prompt says what
# was cut, and the split-files copy carries the whole thing.
WORLD_VIEW_CHAR_CAP = 16000


def world_view_section(world: dict) -> list:
    """The world's actual block map, as text an AI can read back.

    Layer by layer (y=0 up), each layer a set of z rows, each row the
    runs of identical blocks along x: ``x0-5 stone``, ``x6 cube.slab_half``.
    The bounding box is stated first so coordinates read against it, and
    the whole section is capped - past the cap the remaining layers are
    named, not shown, and the AI is told to ask in bands.
    """
    blocks = world.get("blocks")
    if not isinstance(blocks, dict) or not blocks:
        return []
    # key format on the wire: "x,y,z" -> {form, mat, ori, ...}
    layers = {}
    minx = maxx = minz = maxz = None
    for key, cell in blocks.items():
        try:
            parts = str(key).split(",")
            if len(parts) != 3:
                continue
            x, y, z = int(parts[0]), int(parts[1]), int(parts[2])
        except (ValueError, TypeError):
            continue
        if not isinstance(cell, dict):
            continue
        layers.setdefault(y, {})[(x, z)] = cell
        if minx is None or x < minx:
            minx = x
        if maxx is None or x > maxx:
            maxx = x
        if minz is None or z < minz:
            minz = z
        if maxz is None or z > maxz:
            maxz = z
    if not layers:
        return []
    L = ["THE COMPLETE VIEW - the world's actual block map, layer by layer.",
         "  Read coordinates against this box before you place anything:",
         f"  blocks occupy x {minx}..{maxx}, z {minz}..{maxz} (y is the layer",
         "  number). Each row lists the runs of identical blocks along x.",
         "  A run is `x<a>-<b> material` (or `x<n> material` for one cell);",
         "  a form other than the cube is named after the material, like",
         "  `x4-9 stone stair`. This is the world as it stands - extend it,",
         "  do not rebuild it: ops that re-place what is already shown are",
         "  wasted budget."]
    used = 0
    cut = 0
    for y in sorted(layers):
        rows = layers[y]
        zs = sorted({zz for (_x, zz) in rows})
        head = f"  y={y}  ({len(zs)} row(s))"
        if used > WORLD_VIEW_CHAR_CAP:
            cut += 1
            continue
        L.append(head)
        used += len(head)
        for z in zs:
            runs = []
            xs = sorted(x for (x, zz) in rows if zz == z)
            i = 0
            while i < len(xs):
                x0 = prev = xs[i]
                cell = rows[(x0, z)]
                i += 1
                while i < len(xs) and xs[i] == prev + 1 \
                        and _same_block(rows.get((xs[i], z)), cell):
                    prev = xs[i]
                    i += 1
                form = str(cell.get("form") or "cube")
                mat = str(cell.get("mat") or "stone")
                name = mat if form == "cube" else f"{mat} {form}"
                runs.append(f"x{x0} {name}" if x0 == prev else f"x{x0}-{prev} {name}")
            line = f"    z={z}: " + " | ".join(runs)
            if used + len(line) > WORLD_VIEW_CHAR_CAP:
                cut += 1
                continue
            L.append(line)
            used += len(line)
    if cut:
        L.append(f"  ... {cut} more row(s)/layer(s) not shown - the view is")
        L.append("  capped so the paste stays sane. Ask for the rest in")
        L.append("  bands ('show me y=3 z=20..40') or read the world JSON;")
        L.append("  never guess what a capped row held.")
    return L


def _same_block(a, b) -> bool:
    """Two cells are 'the same run' when material, form and ori agree."""
    if not isinstance(a, dict) or not isinstance(b, dict):
        return False
    return (a.get("mat") or "stone") == (b.get("mat") or "stone") \
        and (a.get("form") or "cube") == (b.get("form") or "cube") \
        and (a.get("ori") or 0) == (b.get("ori") or 0)


def world_vocab_block(size=(2000, 128, 2000)) -> list:
    """The db.world.ops.v1 vocabulary: the whole op language - blocks,
    assets, lighting, groups, control ops, forms, materials, rules,
    budget - as prompt lines.

    (2026.12.16-3) Split out of world_prompt so the Manual Packer can
    ship the world grammar as a standalone reference section. The
    round-trip prompt passes the world's real canvas size; a reference
    copy carries the default. The text is otherwise identical, so there
    is still exactly one copy of the vocabulary.
    """
    L = [
    "WORLD BUILDER - the studio's scene language, answered as ONE json block.",
    "",
    "A world is a big canvas of blocks (the Core 12 forms) with placed",
    "library assets on top, saved by name. You never write the block map",
    "itself - you write OPERATIONS, and the studio applies them to the",
    "named world and saves the result. Applying IS saving: the world on",
    "disk is the world after your ops.",
    "",
    "Answer with exactly this shape and nothing else:",
    "",
    "{",
    '  "format": "db.world.ops.v1",',
    '  "world": "riverside camp",        // the world to build in (made if new)',
    f'  "size": [{size[0]}, {size[1]}, {size[2]}],  // optional: resize the canvas, up to 2048x512x2048',
    '  "sun": {"az": 45, "el": 55, "sky": 1.0, "exposure": 1.15},   // optional',
    '  "materials": {"mossy_wall": "#5A7A4A"},   // optional: name -> hex colour',
    '  "ops": [',
    '    {"op": "let",   "var": "$h",  "value": 4},                     // CONTROL: set a variable',
    '    {"op": "for",   "var": "$i",  "from": 0, "to": 7, "body": [           // CONTROL: a loop',
    '      {"op": "place", "at": ["$i", 1, "$h"], "block": {"form": "cube", "mat": "planks"}}',
    '    ]},',
    '    {"op": "fill",  "from": [0,0,0],  "to": [63,0,63],  "block": {"form": "cube", "mat": "grass", "tex": "moss_lawn"}},',
    '    {"op": "place", "at": [10,1,10],  "block": {"form": "stair", "mat": "stone", "ori": 3}},',
    '    {"op": "erase", "at": [11,1,10]},',
    '    {"op": "erase", "from": [4,1,4], "to": [8,3,8]},',
    '    {"op": "paint", "at": [10,1,11], "mat": "planks", "tex": "oak_planks"},',
    '    {"op": "texture", "mat": "grass", "tex": "moss_lawn"},   // material-wide, repaints every grass block',
    '    {"op": "asset", "name": "watchtower", "at": [20,1,20], "rotY": 90, "scale": 1, "anim": "idle", "animSpeed": 1},',
    '    {"op": "unasset", "name": "watchtower"},',
    '    {"op": "sun", "az": 300, "el": 20, "sky": 0.6, "exposure": 1.3},   // sunset, mid-build',
    '    {"op": "light.set", "az": 300, "el": 20, "sky": 0.6},   // the sun, under its lighting name',
    '    {"op": "light.zone", "name": "forge_lamp", "at": [20,4,20], "radius": 10, "color": "#FFB56B", "intensity": 1.6, "anim": "flicker", "speed": 1.4},',
    '    {"op": "light.zone", "name": "arena", "at": [32,6,32], "radius": 18, "color": "#9AD0FF", "intensity": 1.1, "anim": "pulse", "speed": 0.8, "size": 2.5},   // a BIG lamp: more visible, reaches farther, falls off softer',
    '    {"op": "light.zone", "name": "forge_lamp", "off": true},   // remove a zone',
    '    {"op": "light.scenario", "name": "dusk_raid", "save": true},   // snapshot the current sun+zones under a name',
    '    {"op": "light.scenario", "name": "dusk_raid"},   // switch to it - sun AND zones, like a game mode',
    '    {"op": "light.scenario", "name": "dusk_raid", "off": true},   // delete the definition',
    '    {"op": "group", "name": "canopy", "from": [18,6,18], "to": [22,9,22]},',
    '    {"op": "anim", "group": "canopy", "kind": "wind", "amp": 0.15, "speed": 1.2},',
    '    {"op": "anim", "group": "canopy", "kind": "none"},   // stop it again',
    '    {"op": "sfx",  "name": "boom",   "at": [20,1,20]},',
    '    {"op": "vfx",  "name": "burst",  "at": [20,1,20], "scale": 2},',
    '    {"op": "projectile", "name": "arrow", "from": [0,2,0], "to": [20,1,20], "speed": 90},',
    '    {"op": "camera", "strength": 0.4},',
    '    {"op": "clear"}',
    "  ]",
    "}",
    "",
    "OPS",
    "  place    one block at [x,y,z]. block = form + mat + optional ori",
    "           + optional tex (the texture it is PLACED with) + optional",
    "           yoff - the FLUSH-STACK LIFT, snapped to the stacking",
    "           grid: the GCD of the forms' heights (0.25 of a block",
    "           here), so quarters 0 / 0.25 / 0.5 / 0.75. A cube with",
    "           yoff=0.5 sits flush on a slab below it; a slab on a",
    "           plate at yoff=0.25. When placing BESIDE a raised block",
    "           (same cell row), give the neighbour's yoff too, so the",
    "           row stays flush instead of dropping to the floor.",
    "  fill     every cell in the from..to box (inclusive); block as above.",
    "  erase    one cell (at) or a box (from..to).",
    "  paint    repaint blocks that already exist - at, a box, or",
    "           group=<name>. mat and/or tex; tex=null strips to flat colour.",
    "           This is the only retroactive change; a placed block keeps",
    "           what it was placed with until you paint it.",
    "  texture  bind a texture to a MATERIAL - every block of that material,",
    "           existing and future, wears it. tex omitted/empty unbinds.",
    "  clear    wipe every block (assets stay).",
    "  asset    place a library asset at [x,y,z], rotY degrees, scale,",
    "           anim = a clip that asset has (it plays in the world),",
    "           animSpeed to pace it. Re-placing at the same spot moves it.",
    "           THE NAME IS CHECKED EXACTLY: an id, the exact asset",
    "           name, or a user alias - never a fuzzy match, never a",
    "           wildcard, NEVER a random library asset. A name that",
    "           misses fails the WHOLE paste with did-you-mean",
    "           suggestions, so ask for a folder's name page instead of",
    "           guessing. One paste places at most 250 assets (raise",
    "           deliberately with \"assetCap\": N in the document header)",
    "           - a loop that stamps asset ops dies at the budget line.",
    "  unasset  remove a placed asset by name (exact, same rule).",
    "  sun      the light rig, mid-build: az (0..359 around), el (height",
    "           0..90), sky (day strength 0.1..4), exposure (display gain",
    "           0.2..3). Any subset; the rest keep their values.",
    "  light.set      the same sun fields as 'sun', named for lighting rounds.",
    "  light.zone     a LOCAL light, placed and named like an asset:",
    "           at [x,y,z], radius (reach, 1..64), color, intensity",
    "           (0..4), anim = none | pulse | flicker | breathe | spin,",
    "           speed (0.1..8), markerSize (0.5..10, default 1.75 - how",
    "           BIG the zone's 3D marker reads in the viewport, separate",
    "           from brightness and reach), size (0.25..8, default 1 - the",
    "           lamp's PHYSICAL size: a size-2 lamp is twice the bulb and",
    "           its light reaches farther and falls off softer, at the",
    "           same power - this is how a light is made BIG and VISIBLE).",
    "           off=true removes it by name.",
    "           Re-placing a name moves it. These are the lights the",
    "           operator can also place by hand in the LIGHTING card -",
    "           same list, both sides.",
    "  light.scenario  a named MODE combining sun + every zone + what",
    "           everything was PLAYING (placed asset clips, group anims):",
    "           save=true snapshots the CURRENT full rig under the name;",
    "           a bare name switches to it (sun AND zones AND anims change",
    "           together); off=true deletes it; clear=true deactivates.",
    "           Scenarios are how a world carries dawn / storm /",
    "           molten_night as one switch. (world.scenario is an alias.)",
    "  group    name a box region of the canvas (from..to). Groups are what",
    "           animate - a tree's canopy, a lantern, one wall segment.",
    "  anim     give a group motion, or stop it (kind=none):",
    "             wind    sway about the base - trees, banners, kelp",
    "             bob     float up and down - lanterns, drones, buoys",
    "             spin    turn about the vertical axis - turbines, signs",
    "             pulse   breathe a scale - cores, hearts, power plants",
    "             explode push every block away from the group centre -",
    "                     the exploded diagram view, or the blast, by degree",
    "           amp/speed/phase tune it (amp 0..2, speed 0..4).",
    "  sfx      play a sound cue (named like the studio's sfx bank) - once,",
    "           a moment, not saved.",
    "  vfx      spawn a particle effect (spark, burst, ring, flash, smoke,",
    "           trail, muzzle, beam, aura, debris) - once, not saved.",
    "  projectile  a shot from one point toward another (or dir + speed) -",
    "           once, not saved.",
    "  camera   shake the camera (strength 0..1) - once, not saved.",
    "",
    "CONTROL OPS - write it once, stamp it many times. A wall of 40",
    "  identical rows is one loop, not 40 pasted ops. Variables start with",
    "  $; arithmetic (+ - * / % and parentheses) works anywhere a number",
    "  does - in at/from/to and inside nested blocks:",
    "  The expression language knows numbers, $variables, + - * / % ( ),",
    "  comparisons, and/or/not, and these functions ONLY: round floor ceil",
    "  abs min max sqrt sin cos tan. Trig is in DEGREES (0..360 - the",
    "  sun's convention, and 0..359 loop steps), so a round tower is",
    '  "10+round(cos($a)*5)" with $a stepping 0..359. Any other text in an',
    "  expression (Math.round, ^, other functions) FAILS THE WHOLE PASTE",
    "  with the offending characters named - nothing is skipped silently.",
    "  Coordinates round to the NEAREST cell (10.6 -> 11). A let may set",
    "  plain text (a material name) as well as a number.",
    '  let      {"op":"let","var":"$h","value":4} - set a variable (a number,',
    '           "$other+1", or plain text like "brick").',
    '  for      {"op":"for","var":"$i","from":0,"to":7,"step":1,"body":[...]}',
    "           - runs body with $i = from, from+step, ... to (inclusive).",
    "           step omitted is 1; negative counts down. Loops nest.",
    '  while    {"op":"while","cond":"$i < 10","body":[...]} - while a',
    "           condition holds. The body MUST change a variable the",
    "           condition reads, or the loop never ends (capped at 10000",
    "           passes, then it fails with that reason).",
    '  if       {"op":"if","cond":"$i % 2 == 0","then":[...],"else":[...]} -',
    "           pick a branch. else is optional.",
    '  repeat   {"op":"repeat","times":4,"body":[...]} - a loop with no',
    "           counter.",
    "  Conditions: ==  !=  <  <=  >  >=  and  or  not. Values are numbers,",
    '  $variables, arithmetic on them ("$i*2+1"), and the functions',
    "  above (min($a,$b), round($x/2)).",
    "",
    "FORMS (the Core 12) - cube, slab_half, plate_quarter, stair, slope_45,",
    "  slope_corner, chamfer_edge, column, girder, corbel_arch,",
    "  channel_trough, trim_edge. ori rotates the form (0..11 or 0..23",
    "  depending on the form; 0 is upright, 1-3 are the 90-degree turns).",
    "",
    "MATERIALS are names bound to colours. Built in: grass, dirt, stone,",
    "  sand, wood, planks, brick, metal, glass, snow, water, lamp, slate,",
    "  moss. Declare your own in the document's \"materials\" - a custom",
    "  name used WITHOUT being declared renders the DEFAULT GREY, and the",
    "  compiled preview card flags every undeclared name with its block",
    "  count BEFORE anything is applied. Declare it or pass \"color\" on the",
    "  op; never let a colour you meant be defaulted.",
    "  Textures: a block may carry tex=<texture name> when placed, and the",
    "  texture op binds one to a whole material. Ask for the texture round",
    "  (db.world.tex.v1) if you want to see what exists; ops keep using",
    "  material NAMES either way.",
    "",
    "RULES",
    "  - 1 unit = 1 block = 1 metre. y=0 is the ground. Build UP.",
    "  - Stay inside the canvas: 0..size-1 on every axis. The canvas can",
    "    be resized with the size field (up to 2048 x 512 x 2048; a fresh",
    "    canvas is 2000 x 128 x 2000) - say the new size once at the top",
    "    when a build does not fit. Big canvas ≠ fill it all: the world",
    "    carries at most 160000 blocks, so fill only where something",
    "    stands, or lay ground in strips.",
    "  - A fill is capped at 160000 cells; split bigger terrain into",
    "    strips (from..to bands, one band per op or per loop pass).",
    "  - Stacked walls: fill the outline box with cube, then erase the",
    "    interior - two ops instead of thousands of places.",
    "  - Terrain reads better with 2-3 materials mixed by column parity.",
    "",
    "BUDGET AND STOP - the guardrails. A reply that never ends is a",
    "  reply that never runs:",
    "  - Keep a reply under ~400 real ops (loops count as the ops they",
    "    expand to). A build that needs more: build the FOUNDATION in this",
    "    reply, say 'reply DONE - say continue for the next stage', and",
    "    stop. The world is saved after every apply, so stages compose.",
    "  - NEVER write the same shape twice by hand - that is what for and",
    "    repeat exist for. If you feel yourself repeating a line, you are",
    "    already past the point where a loop is the answer.",
    "  - A while loop MUST change a variable its condition reads (a let",
    "    inside the body). If it cannot, use for with a fixed range.",
    "  - NEVER loop over all assets or invent unrequested asset",
    "    placements. Place ONLY the assets the operator named or you",
    "    proposed in your plan - a for loop that stamps asset ops over",
    "    the catalog is exactly what the 250-asset budget exists to kill.",
    "  - Output the json ONCE. No reprises, no second copy, no 'here it",
    "    is again'. After the closing brace, stop.",
    "",
    "SELF-CHECK - verify before you ship. The studio ships a checker:",
    "  python checks/self_check_world.py <your-json-file>",
    "  It dry-runs your document against the real studio (nothing is",
    "  written): every op is validated, loops are expanded and counted,",
    "  unknown assets and out-of-bounds cells are listed, the exact",
    "  block varieties and asset counts are reported, and a top-down",
    "  footprint of what the world would look like is printed. The",
    "  studio's own paste door shows the same numbers (a compiled",
    "  preview card) before anything is applied, and a batch over",
    "  10000 blocks needs an explicit confirmation. The human runs the",
    "  runs it on your file and pastes the report back; fix what it",
    "  flags, then hand the ops over. Use it whenever the build is large,",
    "  uses loops, or the operator asks for the self-check.",

    ]
    return L


def world_prompt(storage, world: dict = None, assetMode: str = "staged",
                 nameLimit: int = 60, sections: dict = None) -> str:
    """Teach db.world.ops.v1 - with the world as it stands, all of it.

    Three things a world-building AI must be able to see, none of which
    could be guessed: the CURRENT state of the named world (canvas,
    materials, what stands where, what moves, the light), the placeable
    assets of the library, and the whole op vocabulary: blocks, assets,
    animations, groups, lighting, textures, transient cues, and now the
    CONTROL OPS (for / while / if / let + $variables, with the math
    functions round floor ceil abs min max sqrt sin cos tan - degrees -
    so a round tower is one loop, never a spiral of misplaced blocks).

    THE ASSET LIST HAS TWO SIZES, and the operator picks:
      staged (the default) - the catalog first: folders with counts and
        one compact page of real names. The AI states which folders it
        needs, the operator hands over that folder's name page (the world
        panel has a door that copies one), and THEN it builds. A prompt
        that stays small at a library of any size.
      full - every placeable name, up to the cap. One paste, no stages,
        at the cost of a long prompt on a big library.

    sections (an id -> bool map) assembles only the asked-for parts - the
    same mechanism the plan prompt has, so a round that only needs the
    vocabulary can skip the library, and a round that only needs names can
    skip the lecture.
    """
    world = world if isinstance(world, dict) else {}
    staged = (str(assetMode or "staged").lower() != "full")
    name_limit = max(10, min(300, int(nameLimit or 60)))
    page = query_names_page(storage, limit=2000 if not staged else name_limit,
                            placeable_only=True)
    by_folder = {}
    for r in page:
        by_folder.setdefault(r.get("folder") or "(unfiled)", []).append(r)

    if staged:
        # The catalog: every folder with its count, then ONE page of names
        # (most-used folders first) so the first answer already has real
        # names to work with when the library is small.
        all_rows = query_names_page(storage, limit=2000, placeable_only=True)
        cat = {}
        for r in all_rows:
            cat.setdefault(r.get("folder") or "(unfiled)", []).append(r)
        cat_bits = []
        for f in sorted(cat):
            rows = cat[f]
            tracks = {}
            for r in rows:
                tracks[r.get("track") or "auto"] = tracks.get(r.get("track") or "auto", 0) + 1
            track_bit = ", ".join(f"{k} x{v}" for k, v in sorted(tracks.items()))
            cat_bits.append(f"  {f}/  ({len(rows)}: {track_bit})")
        catalog_block = "\n".join(cat_bits) if cat_bits else \
            "  (no placeable assets yet - build with blocks only)"
        # The name page: a slice across the folders, alphabetically stable.
        page_bits = []
        for i in range(0, min(len(page), name_limit), 4):
            page_bits.append("  " + ", ".join(
                f'{r["name"]} [{r.get("track") or "auto"}]'
                for r in page[i:i + 4]))
        names_block = "\n".join(page_bits) if page_bits else \
            "  (none)"
        total_placeable = len(all_rows)
    else:
        folder_bits = []
        for f in sorted(by_folder):
            rows = by_folder[f]
            folder_bits.append(f"  {f}/  ({len(rows)})")
            # Compact lines: up to 4 names per line keeps a 200-asset library
            # readable instead of 200 lines of noise.
            for i in range(0, len(rows), 4):
                folder_bits.append("    " + ", ".join(
                    f'{r["name"]} [{r.get("track") or "auto"}]'
                    for r in rows[i:i + 4]))
        catalog_block = ""
        names_block = "\n".join(folder_bits) if folder_bits else \
            "  (no placeable assets yet - build with blocks only)"
        total_placeable = len(page)

    # ---- the world as it stands --------------------------------------
    state = []
    name = str(world.get("name") or "").strip()
    size = world.get("size") or [2000, 128, 2000]
    state.append(f"  name: {name or '(a new world)'}")
    state.append(f"  canvas: {size[0]} x {size[1]} x {size[2]} (raise it with a size field, up to 2048 x 512 x 2048; a fresh canvas defaults to 2000 x 128 x 2000)")
    blocks = world.get("blocks") or {}
    mats = world.get("materials") or {}
    tex = world.get("tex") or {}
    # The client sends per-material counts instead of the whole block map
    # (a 60,000-block world would be megabytes of paste for no value).
    counts = {}
    if isinstance(world.get("materialCounts"), dict):
        counts = {str(k): int(v) for k, v in world["materialCounts"].items()
                  if isinstance(v, (int, float))}
    else:
        for cell in blocks.values():
            if isinstance(cell, dict):
                m = cell.get("mat") or "stone"
                counts[m] = counts.get(m, 0) + 1
    state.append(f"  blocks placed: {sum(counts.values()) if counts else len(blocks)}")
    if mats:
        state.append("  materials:")
        for m in sorted(mats, key=lambda k: -counts.get(k, 0))[:40]:
            worn = f", {counts[m]} block(s)" if counts.get(m) else ""
            tx = f", wears {tex[m]}" if tex.get(m) else ""
            state.append(f'    {m} = {mats[m]}{worn}{tx}')
    sun = world.get("sun") or {}
    if sun:
        state.append("  sun: az {az}, el {el}, sky {sky}, exposure {exposure}".format(**{
            "az": sun.get("az", 45), "el": sun.get("el", 55),
            "sky": sun.get("sky", 1.0), "exposure": sun.get("exposure", 1.15)}))
    # THE LIGHTING RIG AS IT STANDS: zones and scenarios are part of the
    # world the AI is being asked to extend - it cannot plan a dusk_raid
    # against a world it cannot see the lights of.
    lit = world.get("lighting") or {}
    zones = lit.get("zones") or []
    if zones:
        state.append(f"  light zones ({len(zones)}):")
        for z in zones[:MAX_LIGHT_ZONES_PROMPT]:
            state.append("    {name} at {at} radius {radius} color {color} "
                         "intensity {intensity}".format(**z)
                         + (f' anim {z["anim"]} speed {z["speed"]}'
                            if z.get("anim") and z["anim"] != "none" else ""))
    scen = lit.get("scenarios") or {}
    if scen:
        active = lit.get("active") or ""
        state.append("  lighting scenarios ({}active: {}):".format(
            "" if active else "none ", active or "-"))
        for nm, sc in list(scen.items())[:24]:
            sn = sc.get("sun") or {}
            state.append(f"    {nm}: sun az {sn.get('az')} el {sn.get('el')} "
                         f"sky {sn.get('sky')} · {len(sc.get('zones') or [])} zone(s)")
    placed = world.get("assets") or []
    if placed:
        state.append(f"  assets standing ({len(placed)}):")
        for a in placed[:60]:
            an = str(a.get("asset") or a.get("name") or "?")
            pos = a.get("at") or [0, 0, 0]
            anim = f', playing "{a.get("anim")}"' if a.get("anim") else ""
            state.append(f"    {an} at {pos}{anim}")
    groups = world.get("groups") or {}
    anims = world.get("anims") or {}
    if groups:
        state.append("  groups (animatable regions):")
        for g, spec in list(groups.items())[:40]:
            a = anims.get(g) or {}
            motion = f' - {a.get("kind")} amp {a.get("amp")} speed {a.get("speed")}' if a else ""
            state.append(f"    {g}: box {spec.get('box')}{motion}")

    L = world_vocab_block(size)
    sec_state = ["THE WORLD AS IT STANDS" + (f" - {name}" if name else "")] + state
    # (2026.12.16-1) THE COMPLETE VIEW: when the client sends the actual
    # block map (worldView=complete), the prompt carries it - layer by
    # layer, run-length encoded, capped - instead of only material counts.
    sec_view = world_view_section(world)
    if staged:
        sec_library = [
            "THE LIBRARY, IN STAGES - a catalog first, names on request.",
            f"The library holds {total_placeable} placeable asset(s). This prompt carries",
            "the FOLDER CATALOG (what lives where) and ONE PAGE of real names. That",
            "keeps the prompt small at a library of any size - and it means you",
            "SELECT BEFORE YOU PLACE, in stages:",
            "  STAGE 1 (now):    read the catalog; if the names you need are on the",
            "                    name page below, you can place them already.",
            "  STAGE 2 (ask):    if the folder you need is NOT on the page, say so",
            "                    in plain words - 'paste the names in <folder>/' -",
            "                    and STOP. The operator's world panel has a",
            "                    FOLDER NAME PAGES door that answers exactly that.",
            "  STAGE 3 (build):  place only names you have actually seen. A name",
            "                    you have not seen REJECTS the whole paste with a",
            "                    did-you-mean list - the studio resolves asset",
            "                    names EXACTLY (no fuzzy fallback, no random pick)",
            "                    and one paste carries at most 250 placements.",
            "  (If you can run queries yourself: GET /api/query?what=assets",
            "   &folder=<f>&limit=150 gives the same page without asking.)",
            "",
            "FOLDER CATALOG - every folder with what it holds:",
            catalog_block,
            "",
            f"NAME PAGE 1 (the first {min(len(page), name_limit)} of {total_placeable}, alphabetical):",
            names_block,
        ]
    else:
        sec_library = [
            "ASSETS YOU CAN PLACE - every placeable asset in the library,",
            "grouped by folder. Real names only; a name not in this list",
            "REJECTS the paste (the studio resolves asset names EXACTLY and",
            "answers with a did-you-mean list).",
            "",
            names_block,
        ]
        if total_placeable >= 2000:
            sec_library.append("  ... the first 2000 of more; ask the operator for /api/query")
            sec_library.append("      with a folder filter when you need the rest.")
    sec_style = [
        "STYLE: follow the style lock and palette the operator gave you.",
        "LIGHT: sun az is degrees around, el is height (0..90), sky is day",
        "  strength (0.1..4), exposure is the display gain (0.2..3). The sun",
        "  op changes it mid-build; the top-level sun object sets it once.",
        "MOTION: placed assets play the clip you name in their anim field;",
        "  block structures move through groups + the anim op.",
        "SAVING: automatic. Applying your ops IS the save - say what you",
        "  built in one short line after the json if the operator asked.",
        "",
        "If the request cannot be honoured, say so in plain words and return",
        "no json.",
    ]
    # The sections, in order. `sections` (id -> bool) drops the ones the
    # round does not need - the same door the plan prompt has. The view
    # rides between state and library: the world first, what can stand in
    # it second.
    parts = {"vocab": L, "state": sec_state, "view": sec_view,
             "library": sec_library, "style": sec_style}
    if isinstance(sections, dict):
        keep = {k: v for k, v in parts.items()
                if str(sections.get(k, sections.get(k.replace("library", "assets"), True))).lower()
                not in ("false", "0", "no", "off", "")}
    else:
        keep = parts
    out = []
    for k in ("vocab", "state", "view", "library", "style"):
        block = keep.get(k)
        if block:
            if out:
                out.append("")
            out += block
    return "\n".join(out)


def world_prompt_manifest(storage, world: dict = None, assetMode: str = "staged",
                          nameLimit: int = 60) -> dict:
    """What's in the world prompt, with each part's real cost.

    The world panel's WHAT'S IN THE PROMPT card: every section, what it
    carries, and its size at the CURRENT library size - before anything is
    copied - so the operator knows what their AI will (and will not) see.
    """
    try:
        txt = world_prompt(storage, world, assetMode=assetMode,
                           nameLimit=nameLimit)
    except Exception:
        txt = ""
    # Measure each section by building with it dropped, then subtracting.
    sizes = {}
    for sid in ("vocab", "state", "view", "library", "style"):
        try:
            without = world_prompt(storage, world, assetMode=assetMode,
                                   nameLimit=nameLimit,
                                   sections={sid: False})
        except Exception:
            without = ""
        sizes[sid] = max(0, len(txt) - len(without))
    rows = [
        {"id": "vocab", "label": "The vocabulary",
         "what": "the contract, every op incl. the CONTROL OPS (for/while/if/let), the Core 12 forms, materials, the rules"},
        {"id": "state", "label": "The world as it stands",
         "what": "canvas size, materials with counts and textures, sun, what stands where and playing what, groups + motion"},
        {"id": "view", "label": "The complete view (the block map)",
         "what": "the world's ACTUAL map, layer by layer, run-length encoded - only in COMPLETE view mode; in COMPACT mode the counts above are all the AI sees"},
        {"id": "library", "label": "The asset list",
         "what": ("the folder catalog + one name page (STAGED) - the AI asks for the folders it needs"
                  if str(assetMode) != "full" else "every placeable name, up to the cap") },
        {"id": "style", "label": "Style / light / motion / saving",
         "what": "the closing contract: style lock, light rig, motion vocabulary, that applying is saving"},
    ]
    for r in rows:
        r["chars"] = sizes.get(r["id"]) or 0
    return {"ok": True, "sections": rows, "length": len(txt),
            "assetMode": assetMode, "nameLimit": nameLimit,
            "viewMode": ("complete" if (sizes.get("view") or 0) > 0
                          else "compact")}


def world_tex_prompt(storage, world: dict = None) -> str:
    """The AI's texture door for the world builder: db.world.tex.v1.

    A world's materials are flat colours until one is bound to a texture
    from the library. This prompt asks the AI to choose those bindings:
    it lists the materials the world actually uses (with how many blocks
    wear each) and every texture that exists, and the answer is ONE json
    object mapping material -> texture name (or null to keep a colour).
    """
    world = world if isinstance(world, dict) else {}
    materials = world.get("materials") or {}
    counts = {}
    for cell in (world.get("blocks") or {}).values():
        m = (cell.get("mat") if isinstance(cell, dict) else None) or "stone"
        counts[m] = counts.get(m, 0) + 1
    textures = []
    try:
        textures = storage.usable_textures("block") or []
    except Exception:
        textures = []
    # Materials that actually carry blocks come first, most used first; a
    # declared-but-unused material still rides along (it may be painted on
    # after), capped so a 40-material world stays readable.
    mats = sorted(materials.keys(), key=lambda m: -counts.get(m, 0))[:40]

    L = [
        "Map textures onto the world's materials. Do not change the world.",
        "",
        "Return ONLY one JSON object, in a ```json fence. No ops, no blocks,",
        "no explanation outside the JSON.",
        "",
        "SHAPE",
        "  {",
        '    "format": "db.world.tex.v1",',
        f'    "world": {json.dumps(world.get("name") or "")},',
        '    "bind": {',
        '      "grass": "moss_lawn",',
        '      "wall": "castle_brick",',
        '      "lamp": null',
        "    }",
        "  }",
        "",
        "A material mapped to a texture name is drawn with it on every block",
        "that wears it. A material mapped to null stays a flat colour. Leave",
        "a material out and it keeps what it has.",
        "",
        "WHAT A MATERIAL IS",
        "  The world binds material NAMES to colours; its blocks reference the",
        "  name. You are saying what each material IS MADE OF - one line paints",
        "  every block, wall and roof cell that uses it.",
        "",
        "THE MATERIALS IN THIS WORLD" + (f" - {world.get('name')}" if world.get("name") else ""),
    ]
    if mats:
        for m in mats:
            used = counts.get(m, 0)
            hx = materials.get(m) or ""
            L.append(f"  {m}" + (f"  ({hx})" if hx else "")
                     + (f"  - {used} block(s)" if used else "  - declared, not used yet"))
    else:
        L.append("  (the world declares no materials of its own - the built-in")
        L.append("   set is: grass, dirt, stone, sand, wood, planks, brick,")
        L.append("   metal, glass, snow, water, lamp, slate, moss)")
    L += ["",
          "TEXTURES YOU MAY NAME",
          "  Use these names exactly. A name that is not here is dropped and",
          "  the material stays a flat colour."]
    if textures:
        for t in textures[:80]:
            tgt = (t.get("intent") or {}).get("target") or t.get("target") or "block"
            dim = f'{t.get("w")}x{t.get("h")}' if t.get("w") else ""
            L.append(f'  {t["name"]}' + (f'  ({tgt}{", " + dim if dim else ""})' if tgt else ""))
        if len(textures) > 80:
            L.append(f'  ... and {len(textures) - 80} more.')
            L.append('  (the rest are one query away: /api/query?what=textures')
            L.append('   with search= / limit= / offset=, or a plan query op:',)
            L.append('   {"op":"query","what":"textures","limit":100})')
    else:
        L.append("  none - the library has no textures yet. Say so in a note")
        L.append("  after the JSON instead of inventing names.")
    L += ["",
          "RULES",
          "  - Ground materials (grass, dirt, sand, snow) want textures that tile",
          "    in BOTH axes. Structural ones (stone, brick, planks) too.",
          "  - Emissive materials (lamp) and water are often better left as flat",
          "    colour - say null rather than tiling a busy texture over a glow.",
          "  - Prefer textures declared for blocks; one declared for another",
          "    surface still works, it just may not tile cleanly.",
          "  - If nothing suits a material, map it to null and name what you",
          "    would want in a one-line note AFTER the JSON fence.",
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
        "Five build types share one studio. Everything below is real, today:",
        "",
        "THE FIVE TYPES",
        "  texture    a 32x32 (or 64x64) tile atlas; layers, noise, bricks,",
        "             gradients, bevels; exports PNG + recipe.json.",
        "  model      blocky 3D: coloured boxes on named bones with pivots,",
        "             keyframe animation, hit/window/telegraph events, fx,",
        "             sockets; exports GLB + OBJ + box-model JSON.",
        "  prop       smooth parametric 3D: 2D profiles swept by extrude /",
        "             revolve / loft, holes in profiles so parts are watertight;",
        "             exports GLB + OBJ + STEP-ready meshes.",
        "  structure  a building: a volume of cells, each one of the Core 14",
        "             forms with a material and cladding; seeded ruin",
        "             generators (collapse / rubble / damage); light levels",
        "             0-15 with emitters AND daylight; interior zones; ASCII",
        "             floor plans; exports the engine's 64-bit cell records.",
        "  flora      ORGANIC VEGETATION - trunks, roots (buttress/stilt/flare,",
        "             terrain embedding), branches at junctions, canopy lobes,",
        "             moss/vines/shelves/needles/fronds, declared floats;",
        "             geometry-aware checks (connected components, ground path,",
        "             junction distances); 16 px = 1 m; exports STL/OBJ/JSON",
        "             plus six rendered views. EVERY tree or plant is flora at",
        "             any size - size never routes a tree to structure.",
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
