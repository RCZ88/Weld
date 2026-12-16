"""Batch JSON round-trip prompts (slotmap, block shapes)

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


def slotmap_prompt(name: str, kind: str, slots: list, textures: list,
                   bindings: dict) -> str:
    """Ask for colour -> texture on a model or prop, as JSON.

    A structure says `material wall stone_block` in its own source, so the
    building's mapping is part of the document. A model has no texture
    binding in its grammar at all - the colour is the slot and the binding
    lives beside the asset - so there is no line to write and the answer
    comes back as JSON instead. Same round trip, different carrier.
    """
    L = [f'Map textures onto the {kind} "{name}". Do not change the {kind}.',
         "",
         "Return ONLY one JSON object, in a ```json fence. No source, no",
         "explanation outside the JSON. Anything else is ignored.",
         "",
         "SHAPE",
         "  {",
         '    "format": "strata.slotmap.v1",',
         f'    "asset": {json.dumps(name)},',
         '    "bind": {',
         '      "#9AA0AC": "rust_plate",',
         '      "#C8CCD4": null',
         "    }",
         "  }",
         "",
         'Name the asset exactly as above. The "asset" line is what lets this',
         "reply be pasted anywhere - it does not have to be the open asset.",
         "",
         "A colour mapped to a texture name is painted with it. A colour",
         "mapped to null stays a flat colour. Leave a colour out and its",
         "current state is kept.",
         "",
         "WHY THE KEY IS A COLOUR",
         f"  Every box and solid in this {kind} already carries color=#hex, and",
         "  the colour is therefore the material slot: bind one and every part",
         "  made of that stuff is textured at once. You are not picking which",
         "  box - you are saying what each material IS.",
         "",
         f"THE COLOURS IN THIS {kind.upper()}"]
    if slots:
        for sl in slots:
            hx = sl.get("hex", "")
            where = ", ".join((sl.get("where") or [])[:3])
            now = bindings.get(hx) or bindings.get(hx.upper()) or ""
            L.append(f'  {hx}  {sl.get("name") or "unnamed"}  '
                     f'x{sl.get("count", 0)}'
                     + (f'  on: {where}' if where else "")
                     + (f'  [currently {now}]' if now else "  [flat colour]"))
    else:
        L.append("  none - this revision has no coloured parts.")
    L += ["", "TEXTURES YOU MAY NAME",
          "  Use these names exactly. Do not invent one: a name that is not",
          "  here is dropped, and the colour stays flat."]
    if textures:
        for t in textures:
            tgt = (t.get("intent") or {}).get("target") or t.get("target") or "block"
            dim = f'{t["w"]}x{t["h"]}' if t.get("w") else ""
            src = "operator's own PNG" if t.get("source") == "imported" else "authored"
            warn = "" if t.get("fits", True) else "  - declared for " + tgt + \
                   f", so it may not tile cleanly on a {kind}"
            L.append(f'  {t["name"]}  (for {tgt}{", " + dim if dim else ""}, {src}){warn}')
    else:
        L.append("  none are usable here yet.")
    L += ["",
          "RULES",
          f"  Prefer a texture declared for {kind} or for any surface. One",
          "    declared for another surface still works and is not refused,",
          "    but it was not drawn to tile here - use it only if nothing",
          "    better fits, and say so in a note after the JSON.",
          "  Metal, stone, timber and rubber want a texture. A flat accent -",
          "    a lens, an indicator, a painted stripe - is usually better left",
          "    as colour, because a tiled image on a 2-voxel detail reads as",
          "    noise. Say null for those rather than reaching for something.",
          "  If nothing in the list suits a colour, map it to null and name the",
          "    texture you would want in a one-line note AFTER the JSON fence.",
          ]
    return "\n".join(L)



def _norm_hex(raw) -> str:
    """A colour key as the workspace stores it: #RRGGBB, upper case.

    Models answer with `#9aa0ac`, `9AA0AC` or `#9AA0AC`; all three name the
    same slot, so normalising here is what keeps a pasted mapping from
    silently missing every colour.
    """
    hx = str(raw or "").strip().upper()
    if hx and not hx.startswith("#"):
        hx = "#" + hx
    return hx



def apply_slotmap(payload, slots: list, textures: list, all_names=None,
                  kind: str = "") -> dict:
    """Validate a slotmap reply against what the asset and workspace have.

    Returns the changes to make AND one `entries` row per colour the reply
    named. The entries are what the paste dialog previews before anything is
    written, so a mapping that names the wrong asset or colour is visible
    rather than merely reported after the fact.
    """
    body = payload if isinstance(payload, dict) else {}
    binds = body.get("bind")
    if not isinstance(binds, dict):
        return {"ok": False, "error":
                'No "bind" object in that JSON. Expected {"bind": {"#RRGGBB": "texture"}}.'}
    slot_by_hex = {str(sl.get("hex", "")).upper(): sl for sl in slots}
    have = set(slot_by_hex)
    usable = {}
    for t in textures:
        usable[t["name"]] = (t.get("intent") or {}).get("target") or t.get("target") or "block"
    set_to, cleared, notes, entries = {}, [], [], []
    for raw_hx, raw_tex in binds.items():
        hx = _norm_hex(raw_hx)
        sl = slot_by_hex.get(hx) or {}
        row = {
            "hex": hx,
            "name": sl.get("name") or "",
            "count": sl.get("count", 0),
            "where": (sl.get("where") or [])[:3],
            "texture": "",
            "state": "skipped",
            "reason": "",
        }
        if hx not in have:
            row["texture"] = "" if raw_tex in (None, "", False) else str(raw_tex).strip()
            row["reason"] = "not a colour in this asset"
            entries.append(row)
            notes.append(f"{hx} is not a colour in this asset - skipped.")
            continue
        if raw_tex in (None, "", False):
            row["state"] = "flat"
            cleared.append(hx)
            entries.append(row)
            continue
        # (2026.12.16-7) THE VALUE MAY BE AN OBJECT - tex plus projection/
        # scale/metallic/roughness/emissive (strata.slotmap.v2 per-slot UV
        # projection controls). The name is what validates; the whole
        # object is what gets stored.
        from studio.storage.scopes import slot_binding_obj, slot_binding_name
        tex = slot_binding_name(raw_tex)
        row["texture"] = tex
        bind_val = raw_tex if isinstance(raw_tex, (dict, str)) else tex
        if tex not in usable:
            row["reason"] = f"there is no texture called '{tex}'"
            entries.append(row)
            notes.append(f"{hx}: there is no texture called '{tex}' - left as colour.")
            continue
        # It binds either way, but a texture authored for another surface was
        # not drawn to tile here and the operator should hear so once.
        declared = (all_names or {}).get(tex) or usable.get(tex) or ""
        if kind and declared and declared not in (kind, "any"):
            row["reason"] = f"declared for {declared}, not {kind}"
            notes.append(f"{hx}: '{tex}' is declared for {declared}, not {kind} - bound "
                         "anyway, but it may not tile cleanly.")
        row["state"] = "bound"
        # (2026.12.16-7) the rich object rides through when there is one;
        # a plain string stays a plain string.
        from studio.storage.scopes import slot_binding_plain
        set_to[hx] = slot_binding_plain(bind_val)
        if isinstance(bind_val, dict):
            row["projection"] = slot_binding_obj(bind_val).get("projection", "")
        entries.append(row)
    return {"ok": True, "bind": set_to, "clear": cleared, "notes": notes,
            "entries": entries}



def _slotmap_batch_example(assets: list, textures: list) -> str:
    """A worked multi-asset reply built from the real assets being asked about.

    A generic example is easy to read as one shared bind. Using the first two
    real names and their real colours makes "each asset owns its own bind"
    concrete, and the reply can be checked line by line against the list.
    """
    tex = textures[0]["name"] if textures else None
    picks = []
    for a in assets:
        slots = a.get("slots") or []
        if not slots:
            continue
        binds = {str(slots[0].get("hex", "")).upper(): tex}
        if len(slots) > 1:
            binds[str(slots[1].get("hex", "")).upper()] = None
        picks.append((a.get("name") or "", binds))
        if len(picks) == 2:
            break
    if not picks:
        return ""
    lines = ["  {",
             '    "format": "strata.slotmap.v2",',
             '    "assets": [']
    for i, (name, binds) in enumerate(picks):
        inner = ", ".join(f"{json.dumps(hx)}: {json.dumps(v)}"
                          for hx, v in binds.items())
        comma = "," if i < len(picks) - 1 else ""
        lines.append(f'      {{"asset": {json.dumps(name)}, "bind": {{{inner}}}}}{comma}')
    lines += ["    ]", "  }"]
    return "\n".join(lines)



def slotmap_prompt_batch(assets: list, textures: list, ask: str = "",
                         include_textures: bool = True,
                         include_colours: bool = True,
                         scope: str = "") -> str:
    """One prompt covering several assets' colour bindings.

    Asking per asset meant one round trip per mob, and the answers drifted:
    the same grey became rust on one and bare metal on the next, because
    nothing in the conversation held them side by side. Listed together the
    shared colours are visible, so a batch can be made consistent on
    purpose rather than by luck.

    include_textures / include_colours are the operator's two toggles:
    the texture list and the per-asset colour lists are the big parts of
    the prompt, and a round that already carries them (or does not need
    them) can drop either half. Textures default ON - the AI cannot name
    what it never saw. `scope` names the folder the texture list was
    drawn from, so the prompt can say WHICH folder it speaks for.
    """
    n = len(assets)
    L = [f"Map textures onto {n} asset{'s' if n != 1 else ''}. "
         f"Do not change {'them' if n != 1 else 'it'}."]
    if ask:
        L += ["", "WHAT THE OPERATOR ASKED FOR", "  " + ask]
    L += ["",
         "Return ONLY one JSON object, in a ```json fence. No source, no",
         "explanation outside the JSON. Anything else is ignored.",
         "",
         "SHAPE - ONE OBJECT PER ASSET, EACH WITH ITS OWN bind",
         "  {",
         '    "format": "strata.slotmap.v2",',
         '    "assets": [',
         '      {"asset": "<asset name A>", "bind": {"#RRGGBB": "texture_name", "#RRGGBB": null}},',
         '      {"asset": "<asset name B>", "bind": {"#RRGGBB": "texture_name"}}',
         "    ]",
         "  }",
         "",
         "HOW TO FORMAT A MULTI-ASSET REPLY",
         '  - One entry per asset inside the "assets" array.',
         '  - Every entry has its own "bind" object. A bind holds only the',
         "    colours that asset actually has - never a colour from another",
         "    asset.",
         '  - The "asset" value must match the name below exactly, including',
         "    case. An asset that is not listed cannot be applied.",
         "  - Never merge two assets into one entry, and never put every",
         "    asset's colours into one shared bind.",
         "  - An asset you have nothing to change for may be left out; the",
         "    others are still applied.",
         "  - The same colour can appear on several assets. Bind it once in",
         "    each asset's own bind, not once globally.",
         ]
    example = _slotmap_batch_example(assets, textures)
    if example:
        L += ["", "WORKED EXAMPLE - built from the first assets listed below", example]
    L += ["",
          "WRONG - do not send this",
          '  {"assets": [{"asset": "one_asset", "bind": {"#COLOUR_FROM_ANOTHER": "x"}}]}',
          "  A colour is only valid inside the asset that actually uses it.",
          "",
          "A colour mapped to a texture name is painted with it. A colour",
          "mapped to null stays a flat colour. A colour left out keeps what",
          "it has.",
          "",
          "WHY THE KEY IS A COLOUR",
          "  Every box and solid carries color=#hex, so the colour IS the",
          "  material slot: bind one and every part made of that stuff is",
          "  textured at once. You are saying what each material IS.",
          "",
          "BE CONSISTENT ACROSS THE BATCH",
          "  A colour that appears on more than one asset is the same material",
          "  in the same world. Bind it to the same texture everywhere unless",
          "  you can say why it differs. Shared colours are marked SHARED.",
          "",
          ]
    # A library of hundreds would make this prompt enormous and the tail of
    # it would be ignored anyway. Twenty real assets with a note about the
    # rest keeps the prompt honest without pretending the others do not
    # exist.
    shown = assets[:20]
    unseen = assets[20:]
    seen = {}
    for a in shown:
        for sl in a.get("slots") or []:
            hx = str(sl.get("hex", "")).upper()
            seen[hx] = seen.get(hx, 0) + 1
    if include_colours:
        L.append("THE ASSETS AND THEIR COLOURS")
        L.append("  Each asset below owns the colours indented under it. Do not")
        L.append("  move a colour from one asset's block into another's.")
    else:
        # The colours were left out on purpose (the operator's toggle): the
        # round is about WHICH TEXTURES EXIST, or the colours are already
        # in the chat. The AI is told how to get them rather than being
        # left to invent hex codes.
        L.append("THE ASSETS (their colours were left out of this prompt)")
        L.append("  The reply still binds colours BY HEX, so the colour list")
        L.append("  must come from somewhere real. Either it is already in")
        L.append("  this chat, or read it: the plan inspect op returns each")
        L.append("  asset's colour slots -")
        L.append('  {"op":"inspect","assets":["<name>"]}  ->  slots: ["#1E222B", ...]')
        L.append("  Never invent a hex code; one that is not the asset's is")
        L.append("  dropped and that colour stays flat.")
    for a in shown:
        slots = a.get("slots") or []
        marker = "  (open)" if a.get("open") else ("  (selected)" if a.get("selected") else "")
        L.append(f'  {a["name"]}  ({a.get("kind", "model")}, {len(slots)} colour(s)){marker}')
        if not include_colours:
            continue
        if not slots:
            L.append("    no coloured parts in this revision")
        for sl in slots:
            hx = str(sl.get("hex", "")).upper()
            now = (a.get("bindings") or {}).get(hx) or ""
            where = ", ".join((sl.get("where") or [])[:2])
            L.append(f'    {hx}  {sl.get("name") or "unnamed"}  x{sl.get("count", 0)}'
                     + (f'  on: {where}' if where else "")
                     + ("  SHARED" if seen.get(hx, 0) > 1 else "")
                     + (f'  [currently {now}]' if now else "  [flat colour]"))
    if unseen:
        L.append(f'  ... and {len(unseen)} more not listed. Never invent an asset name:')
        L.append('  if the plan needs one of them, the plan query op reads them:')
        L.append('  {"op":"query","what":"assets","folder":"...","limit":100}')
        L.append('  or the operator will ask again.')
    if include_textures:
        scope_bit = ""
        if scope:
            scope_bit = (f" — from the selected folder {scope}/ and everything"
                         " under it")
        L += ["", "TEXTURES YOU MAY NAME" + scope_bit,
              "  Exactly these names. One that is not here is dropped and the",
              "  colour stays flat."]
        if textures:
            for t in textures:
                tgt = (t.get("intent") or {}).get("target") or t.get("target") or "block"
                dim = f'{t["w"]}x{t["h"]}' if t.get("w") else ""
                src = "operator's own PNG" if t.get("source") == "imported" else "authored"
                L.append(f'  {t["name"]}  (for {tgt}{", " + dim if dim else ""}, {src})')
        else:
            L.append("  none are usable here yet.")
    else:
        # The texture list was left out on purpose (the operator's toggle):
        # the AI must NOT guess names - it is told to ask for the list.
        L += ["", "TEXTURES - THE LIST WAS LEFT OUT OF THIS PROMPT",
              "  No texture names are carried here. NEVER invent one: a name",
              "  that does not exist is dropped and the colour stays flat.",
              "  Ask the operator to paste the texture list (their texture",
              "  library's ASK THE AI carries it), or bind colours to null and",
              "  name the textures you would want in a note after the JSON."]
    L += ["",
          "RULES",
          "  Prefer a texture declared for the surface you are putting it on,",
          "    or one declared for any. One declared for another surface is",
          "    allowed - it just was not drawn to tile there, so reach for it",
          "    only when nothing better fits.",
          "  A flat accent - a lens, an indicator, a painted stripe - is better",
          "    left as colour. A tiled image on a 2-voxel detail reads as noise,",
          "    so say null rather than reaching for something.",
          "  Cover every asset the operator asked about. An asset that is only",
          "    listed for context may be left out; leaving one out changes",
          "    nothing for it.",
          "  The reply is one object however many assets it covers, so it can",
          "    always be pasted into the same door.",
          ]
    return "\n".join(L)



def blockshapes_prompt(cands: list) -> str:
    """Ask which existing assets should be promoted to block shapes.

    Block shape mode is a per-asset switch that says "this model is the
    shape of one placeable block" and turns on the one-block envelope
    validator. Deciding which of thirty assets those are is exactly the
    judgement an operator does not want to make by hand, and it is
    answerable from each asset's measured size.
    """
    L = ['Decide which of these assets are BLOCK SHAPES.',
         "",
         "Return ONLY one JSON object, in a ```json fence.",
         "",
         "SHAPE",
         "  {",
         '    "format": "strata.blockshapes.v1",',
         '    "shapes": [',
         '      {"asset": "iron_stair", "blockShape": true,  "reason": "one block, a step"},',
         '      {"asset": "guard_drone", "blockShape": false, "reason": "a creature, not a block"}',
         "    ]",
         "  }",
         "",
         "WHAT A BLOCK SHAPE IS",
         "  A model that occupies ONE block and is placed in the world like a",
         "  block: a stair, a slab, a rail, a pipe segment, a fence post, a",
         "  ladder rung. Not a thing that stands in the world - a creature, a",
         "  prop, a machine, a vehicle - and not a building.",
         "",
         "THE TEST, IN THIS ORDER",
         "  1. Is it no bigger than one block? One block is 16 voxels on every",
         "     axis, so its extent must be 16 or less in x, y and z. Anything",
         "     larger is not a block shape, whatever it looks like.",
         "  2. Would a player place MANY of them, as terrain or structure,",
         "     rather than one of them as an object?",
         "  3. Is it the same every time it is placed? A block shape has no",
         "     variants and no pose.",
         "  Fail any one and it is false.",
         "",
         "THE ASSETS, WITH THEIR MEASURED SIZE IN VOXELS",
         "  16 voxels = 1 metre = 1 block. Trust these numbers over the name.",
         ]
    if not cands:
        L.append("  none - there are no models or props to judge.")
    for c in cands:
        sz = c.get("size") or [0, 0, 0]
        fits = "within one block" if c.get("fits") else "BIGGER than one block"
        flag = "already on" if c.get("on") else "off"
        off = "" if c.get("inEnvelope") else f', authored at {c.get("at")} - needs offsetting'
        L.append(f'  {c["name"]}  ({sz[0]}x{sz[1]}x{sz[2]} voxels, {fits}{off}, '
                 f'currently {flag})')
    L += ["",
          "SIZE IS NOT PLACEMENT",
          "  'needs offsetting' means the shape is small enough but was built",
          "  somewhere other than the 0..16 corner. That is a fix, not a",
          "  disqualification: judge it on the size and say true if it is a",
          "  block shape. The operator moves it.",
          "",
          "RULES",
          "  Judge every asset listed; leave none out.",
          "  An asset BIGGER than one block MUST be false, even if its name",
          "    says stair or slab - say so in the reason.",
          "  Near-duplicate names (foo, foo_3a66, foo_9191) are revisions of",
          "    one thing; judge them the same way unless the sizes differ.",
          "  Keep each reason under twelve words.",
          ]
    return "\n".join(L)
