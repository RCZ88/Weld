"""Viewport payloads: meshes, slots, structure lights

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

from studio.compile_bridge import CompileResult, db_core, fb_core, sb_core



def _slot_payload(storage, project_id, kind):
    """Bound textures for the viewport, as hex -> {name, url}.

    There are no UVs in the exported geometry and no texture binding in the
    model or prop grammar, so this is the only route from "this colour is
    oxidized copper" to a textured surface on screen. The client generates
    planar UVs from world position, which is exact for axis-aligned voxel
    faces and good enough for a swept solid.

    (2026.12.16-7) A binding may be a rich object - {tex, projection,
    scale, metallic, roughness, emissive} - and the projection/scale ride
    the payload so the viewport can honour them (triplanar on long beams
    instead of one stretched projection). Plain-name bindings, which is
    every binding authored before this round, read exactly as before.
    """
    try:
        from studio.storage.scopes import slot_binding_obj
        binds = storage.resolved_slot_bindings(project_id)
        if not binds:
            return {}
        by_name = {t["name"]: t for t in storage.list_textures()}
        out, drops = {}, []
        for hx, v in binds.items():
            obj = slot_binding_obj(v)
            name = obj.get("tex") or ""
            if not name:
                continue
            t = by_name.get(name)
            if not t:
                # (2026.12.16-6) A binding whose texture no longer exists
                # used to vanish silently - the operator bound a name, the
                # mesh payload said nothing, and "why isn't it applying"
                # had no answer. The drop is now REPORTED so the slots
                # card and the error center can say it out loud.
                drops.append({"hex": str(hx).upper(), "name": name,
                              "reason": "no texture with this name exists "
                                        "(renamed or deleted?)"})
                continue
            entry = {
                "name": name,
                "url": t.get("url") or f"/api/preview/{t['id']}/{t['head']}",
                # One tile per block: a model measures in voxels (16 to the
                # block), a structure measures in cells (one to the block).
                "tile": 16.0 if kind in ("model", "prop") else 1.0,
            }
            # (2026.12.16-7) the projection/PBR overrides, when present.
            for k in ("projection", "scale", "metallic", "roughness", "emissive"):
                if obj.get(k) is not None:
                    entry[k] = obj[k]
            # (2026.12.16-6) A faces texture binds PER FACE: the viewport
            # paints up/side/down triangles with their own tile. A texture
            # without faces is exactly the whole-mesh tile it always was.
            if t.get("faces") and t.get("faceUrls"):
                entry["faces"] = {f: t["faceUrls"][f] for f in t["faces"]}
            out[hx.upper()] = entry
        payload = {"slotTextures": out}
        if drops:
            payload["slotDrops"] = drops
        return payload
    except Exception:
        return {}



def _light_payload(doc):
    """Emitters and the propagated grid, for the viewport's LIT mode.

    The grid is the game's own light model, not the renderer's: point lights
    give the look, these levels give the truth, and LIT mode shows both so
    what you see matches what the engine will compute.
    """
    try:
        import structurebridge as sb_core
        grid = sb_core.propagate_light(doc)
        sky = sb_core.propagate_sky(doc, grid)
        survey = sb_core.light_survey(doc, grid, sky)
    except Exception:
        return {"light": None}
    by_mat = {}
    for m in doc.materials.values():
        by_mat[m["id"]] = {"light": int(m.get("light", 0) or 0),
                           "color": m.get("color", "#9AA0A8")}
    emitters = []
    for (x, y, z), cell in doc.cells.items():
        lvl = int(getattr(cell, "light", 0) or 0)
        if lvl > 0:
            emitters.append({"pos": [x, y, z], "level": lvl,
                             "color": by_mat.get(cell.mat, {}).get("color", "#FFD9A0")})
    emitters.sort(key=lambda e: -e["level"])
    # A sparse level-per-cell list; the client reads it into a lookup.
    cells = [[x, y, z, lvl] for (x, y, z), lvl in grid.items() if lvl > 0]
    # The sun's channel, sparse too. A wide open site is mostly sky-15, so
    # the list is capped and says so: a truncated sky still lights every
    # face that has any, it just loses the under-eave shading detail.
    sky_cells = [[x, y, z, lvl] for (x, y, z), lvl in sky.items()
                 if lvl > 0 and lvl > grid.get((x, y, z), 0)]
    sky_truncated = False
    if len(sky_cells) > 24000:
        sky_cells.sort(key=lambda c: -c[3])
        sky_cells = sky_cells[:24000]
        sky_truncated = True
    return {"light": {"max": sb_core.LIGHT_MAX, "threshold": sb_core.DARK_THRESHOLD,
                      "size": list(doc.size),
                      "emitters": emitters[:64], "emitterCount": len(emitters),
                      "cells": cells, "sky": sky_cells,
                      "skyTruncated": sky_truncated, "survey": survey}}



def mesh_payload(result: CompileResult) -> dict:
    """Real triangles for the viewport, straight from the compiled document.

    Returns flat float arrays so the browser can drop them into a
    THREE.BufferGeometry with no parsing and no loader dependency.
    """
    # Build the triangle soup grouped by the thing the operator actually
    # thinks in: a bone for a model, a part for a prop. The groups let the UI
    # list the components, highlight one, and scope an edit to it by name.
    groups = []   # {name, kind, start, count, color, box}
    tris = []
    extra = {}    # track-specific additions, e.g. a model's animation clips

    def _rgba_of(spec, fallback=(210, 214, 222, 255)):
        if not spec:
            return fallback
        try:
            return db_core.parse_color(spec) or fallback
        except Exception:
            return fallback

    # A structure's components are its materials: highlighting "wall" and
    # watching every wall cell light up is the question an operator actually
    # asks of a building.
    if result.kind == "structure" and sb_core is not None:
        doc = result.doc
        # The author's notes ride the payload like the prop grammar's
        # always have - "what this building is" is data, not decoration.
        if getattr(doc, "notes", None):
            extra["notes"] = [str(n)[:300] for n in doc.notes[:24]]
        bymat = {}
        for (x, y, z), c in doc.cells.items():
            bymat.setdefault(c.mat, []).append((x, y, z, c))
        alias = {m["id"]: a for a, m in doc.materials.items()}
        colour = {m["id"]: m.get("color", "#9AA0A8") for m in doc.materials.values()}
        # `material wall soot_iron_plate color=#3A3F45` names a texture, and
        # the payload used to drop it - so the viewport could only ever show
        # the colour, and a building with every texture declared still
        # rendered as flat paint with no way to tell.
        texname = {m["id"]: (m.get("texture") or "") for m in doc.materials.values()}
        litlvl = {m["id"]: int(m.get("light", 0) or 0) for m in doc.materials.values()}
        colors = []
        for mid, cells in sorted(bymat.items()):
            lo, hi, n0 = [1e9] * 3, [-1e9] * 3, len(tris)
            for (x, y, z, c) in cells:
                for t in sb_core.form_tris(c.form, c.ori):
                    for p in t:
                        wp = (p[0] + x, p[1] + y, p[2] + z)
                        tris.extend(wp)
                        for i in range(3):
                            lo[i] = min(lo[i], wp[i])
                            hi[i] = max(hi[i], wp[i])
            nvert = (len(tris) - n0) // 3
            rgba = _rgba_of(colour.get(mid, "#9AA0A8"))
            colors.extend([rgba[0] / 255.0, rgba[1] / 255.0, rgba[2] / 255.0] * nvert)
            # start and count are in TRIANGLES: the viewport slices the flat
            # arrays with start*9 and count*9. Counting vertices here made
            # every slice three times too long, the colour attribute was
            # dropped as too short, and the whole building rendered white.
            groups.append({
                "name": alias.get(mid, f"material_{mid}"), "kind": "material",
                "start": n0 // 9, "count": nvert // 3,
                "color": colour.get(mid, "#9AA0A8"), "box": [lo, hi],
                "texture": texname.get(mid, ""),
                "light": litlvl.get(mid, 0),
                "cells": len(cells),
            })
        mn = [min(tris[i::3]) for i in range(3)] if tris else [0, 0, 0]
        mx = [max(tris[i::3]) for i in range(3)] if tris else [0, 0, 0]
        # Which blocks this building actually uses, so the UI can show it
        # beside the allow-list instead of making someone read the report.
        counts = {}
        for c in doc.cells.values():
            nm = sb_core.FORMS[c.form][0]
            counts[nm] = counts.get(nm, 0) + 1
        return {"ok": True, "kind": "structure", "up": "Y",
                # (R7 / 2026.12.18-1) The payload declares its own unit: a
                # structure's positions are CELLS, and a cell IS a metre -
                # the model/flora footer below says "px", a prop says its
                # own doc units, and this branch used to return without a
                # unit at all, which is why the stage's MEASURE divided
                # cells by 16 like pixels.
                "units": "cells",
                "positions": tris, "colors": colors, "groups": groups,
                "min": mn, "max": mx, "formCounts": counts,
                "cellCount": len(doc.cells),
                "zones": [dict(z) for z in (getattr(doc, "zones", None) or [])],
                **_light_payload(doc)}

    # (2026.12.6-6) THE FLORA TRACK FINALLY RENDERS. The compiler has had
    # florabridge all along (trunks, roots, branches, canopy lobes as real
    # triangle meshes) but the mesh payload never carried it, so a flora
    # document compiled, reported... and showed nothing on the stage. One
    # group per plant, vertex colours from the compiler's own shading; the
    # units are pixels (16 px = 1 m), which the stage scales like the prop
    # track's millimetres.
    if result.kind == "flora" and fb_core is not None:
        doc = result.doc
        ftris = fb_core.build(doc) or []
        if getattr(doc, "notes", None):
            extra["notes"] = [str(n)[:300] for n in doc.notes[:24]]
        # Same (triangle, rgba) shape every other track feeds the shared
        # flattening below - flora geometry is pixel-space (16 px = 1 m),
        # which the stage scales through `scale`.
        for (p1, p2, p3, rgba) in ftris:
            tris.append(((p1, p2, p3), rgba))
        groups.append({
            "name": getattr(doc, "name", "plant"), "kind": "plant",
            "start": 0, "count": len(ftris),
            "parts": len(getattr(doc, "parts", []) or []),
        })
        sx, sy, sz = getattr(doc, "size", (0, 0, 0))
        extra["size"] = (f"{sx}x{sy}x{sz}px = "
                         f"{sx / 16:.2f}x{sy / 16:.2f}x{sz / 16:.2f} m")
        extra["scale"] = 1 / 16.0

    if result.kind == "model":
        doc = result.doc
        bones = doc.bones.values() if isinstance(doc.bones, dict) else (doc.bones or [])
        for bone in bones:
            start = len(tris)
            for bx in getattr(bone, "boxes", []) or []:
                rgba = _rgba_of(getattr(bx, "color", None))
                try:
                    for t in db_core.box_tris(bx):
                        tris.append((t, rgba))
                except Exception:
                    pass
            # Shaped primitives (cyl, sphere, hexagon, ...): world-space
            # triangles with a colour, generated by the compiler - the
            # viewport gets them on the same flat arrays as the boxes.
            for ptris, prgba in (getattr(bone, "prim_tris", None) or []):
                rgba = _rgba_of(prgba)
                for t in ptris:
                    tris.append((t, rgba))
            if len(tris) > start:
                groups.append({
                    "name": getattr(bone, "name", f"bone{len(groups)}"),
                    "kind": "bone",
                    "start": start,
                    "count": len(tris) - start,
                    "boxes": len(getattr(bone, "boxes", []) or []),
                    "prims": len(getattr(bone, "prim_tris", []) or []),
                    "parent": getattr(bone, "parent", None) or None,
                    "pivot": list(getattr(bone, "pivot", ()) or ()),
                })
        if not tris:
            # Fall back to the flat soup if the per-bone walk found nothing.
            tris = db_core.colored_tris(doc) or []
            groups = []

        # The clips themselves. The compiler has had real keyframe animation
        # all along - it exports proper glTF channels - but the viewport was
        # never sent them, so the scrubber scrubbed a number that drove
        # nothing. Per-bone groups above already carry parent and pivot, which
        # is everything needed to pose them here.
        # Motion & vfx ride along on the same shape: scale/ease on the keys,
        # events per clip, and the fx definitions resolved with their kind's
        # defaults so the client can render a bare `fx x spark` and still
        # look right.
        def _event_json(ev):
            row = {"t": float(getattr(ev, "t", 0.0) or 0.0),
                   "type": getattr(ev, "type", "") or "",
                   "name": getattr(ev, "name", "") or ""}
            if getattr(ev, "bone", None):
                row["bone"] = ev.bone
            if getattr(ev, "socket", None):
                row["socket"] = ev.socket
            params = getattr(ev, "params", None) or {}
            if params:
                row["params"] = {k: (list(v) if isinstance(v, (tuple, list)) else v)
                                 for k, v in params.items()}
            return row

        clips = {}
        for aname, anim in (getattr(doc, "anims", None) or {}).items():
            keys = []
            for k in anim.keys:
                row = {
                    "t": float(getattr(k, "t", 0.0) or 0.0),
                    "bone": getattr(k, "bone", "") or "",
                    "rot": [float(x) for x in (getattr(k, "rot", None) or ())],
                    "pos": [float(x) for x in (getattr(k, "pos", None) or ())],
                }
                if getattr(k, "scale", None):
                    row["scale"] = [float(x) for x in (k.scale or ())][:3]
                if getattr(k, "ease", None):
                    row["ease"] = k.ease
                # Visual tracks: tint and visibility ride the same keys.
                if getattr(k, "color", None):
                    row["color"] = k.color
                if getattr(k, "visible", None) is not None:
                    row["visible"] = bool(k.visible)
                keys.append(row)
            keys.sort(key=lambda d: d["t"])
            events = sorted((getattr(anim, "events", None) or []),
                            key=lambda e: float(getattr(e, "t", 0.0) or 0.0))
            clip = {
                "loop": bool(getattr(anim, "loop", False)),
                "duration": max([d["t"] for d in keys] +
                                [float(getattr(e, "t", 0.0) or 0.0) for e in events] +
                                # A pure-spin clip has almost no keys; give it
                                # a real second so the scrubber can scrub it.
                                ([1.0] if getattr(anim, "spins", None) else []),
                                default=0.0),
                "keys": keys,
                "events": [_event_json(e) for e in events],
            }
            # Procedural tracks the player applies on top of the keys.
            if getattr(anim, "shakes", None):
                clip["shake"] = [{"bone": s.bone, "amp": s.amp, "freq": s.freq}
                                 for s in anim.shakes]
            if getattr(anim, "spins", None):
                clip["spin"] = [{"bone": s.bone, "axis": s.axis, "rate": s.rate}
                                 for s in anim.spins]
            if getattr(anim, "fps", None):
                clip["fps"] = anim.fps
            clips[aname] = clip
        extra["animations"] = clips
        # Sockets: tip points the player resolves to world positions, so fx
        # and hit markers land at the fist / muzzle instead of the pivot.
        sockets = getattr(doc, "sockets", None) or {}
        if sockets:
            extra["sockets"] = {n: {"bone": s.bone,
                                    "offset": [float(x) for x in (s.offset or (0, 0, 0))][:3]}
                                 for n, s in sockets.items()}
        fx_defs = getattr(doc, "fx", None) or {}
        if fx_defs:
            try:
                extra["fx"] = {n: db_core.fx_resolved(f)
                               for n, f in fx_defs.items()}
            except Exception:
                extra["fx"] = {}
        # Custom sound cues, resolved with their voice's defaults - what the
        # viewport synthesises from (WebAudio, no files) and what an engine
        # renders from. sfx= on an event resolves against these first.
        sfx_defs = getattr(doc, "sfx", None) or {}
        if sfx_defs:
            try:
                extra["sfx"] = {n: db_core.sfx_resolved(s)
                                for n, s in sfx_defs.items()}
            except Exception:
                extra["sfx"] = {}

    elif result.kind == "prop":
        for part in getattr(result.doc, "parts", []) or []:
            start = len(tris)
            rgba = _rgba_of(getattr(part, "color", None))
            for t in part.mesh.tris:
                tris.append((t, rgba))
            # A prop part is identified in the assembly by its solid's name,
            # which is what the operator writes in an edit.
            groups.append({
                "name": getattr(part, "solid", None) or f"part{len(groups)}",
                "kind": "part",
                "start": start,
                "count": len(tris) - start,
                "solid": getattr(part, "solid", None) or None,
                "at": list(getattr(part, "at", ()) or ()),
            })

    positions, colors = [], []
    for tri, rgba in tris:
        r, g, b = (rgba[0] / 255.0, rgba[1] / 255.0, rgba[2] / 255.0)
        for vx, vy, vz in tri:
            positions.extend((round(vx, 4), round(vy, 4), round(vz, 4)))
            colors.extend((round(r, 4), round(g, 4), round(b, 4)))

    def _extent(off, cnt):
        if not cnt:
            return None
        a, b = off * 9, (off + cnt) * 9
        seg = positions[a:b]
        if not seg:
            return None
        xs, ys, zs = seg[0::3], seg[1::3], seg[2::3]
        return [[min(xs), min(ys), min(zs)], [max(xs), max(ys), max(zs)]]

    for g in groups:
        g["box"] = _extent(g["start"], g["count"])

    lo = hi = None
    if positions:
        xs, ys, zs = positions[0::3], positions[1::3], positions[2::3]
        lo = [min(xs), min(ys), min(zs)]
        hi = [max(xs), max(ys), max(zs)]

    # Which axis points up in this document's own coordinates. designbridge
    # revolves props about Z, so a prop is Z-up while a voxel model is Y-up.
    # The viewer needs this or props lie on their side and the floor grid
    # slices straight through them.
    return {
        "ok": True,
        "kind": result.kind,
        "triangles": len(tris),
        "positions": positions,
        "colors": colors,
        "groups": groups,
        **extra,
        "up": "z" if result.kind == "prop" else "y",
        "units": (getattr(result.doc, "units", "") or "") if result.kind == "prop" else "px",
        "min": lo,
        "max": hi,
    }
