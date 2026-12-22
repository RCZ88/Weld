#!/usr/bin/env python3
"""dbcheck - let a model see its own work before anyone else does.

(2026.12.21-1) REBUILT FROM THE LIVE STUDIO. This folder was frozen on
2026.11.30 while the studio shipped forty-nine verifier rounds; the old
dbcheck knew 15 plan ops where the studio runs 45, three scope keys where
there are twelve, no flora, no banks, and no AI-EYES self-check. Every
compiler line here is now a byte-identical copy of the live tree (see
SYNC-STAMP.json + tools/build_selfcheck_bundle.py --check on the studio
side), and this script teaches exactly what the studio of THIS build
teaches.

`designbridge.py check` compiles a document and prints errors, a bone
tree and ASCII silhouettes. This adds everything past that:

  NUMBERS   box count per bone against the cap, total against the budget,
            orphan bones, floating boxes, palette membership, bounding
            box against a target size, duplicate animation keys.
  BANKS     vfxbank/soundbank documents compile through the same v2
            parser the studio uses; the telemetry (peak particles, max
            radius, dBFS) and every compile error print here.
  FLORA     a flora document builds, validates and previews through
            florabridge.py - the same build-then-validate order the
            studio fixed in 2026.12.21-1.
  EYES      strata.selfcheck.v1 - the studio's own AI-EYES review (the
            same JSON /api/selfcheck/run returns): named PASS/WARN/FAIL
            tests with evidence, measured bounds in voxels AND metres,
            and the SEEING report (render metrics + the ASCII
            footprint). --json prints it for a tool-calling reader.
  PLAN      a strata.plan.v2 checked against THIS build's real op
            registry (ops_registry.json, generated from the studio's
            own studio/runbook.py) - 45 ops, 12 scope keys, every
            embedded source compiled for real.

    python3 dbcheck.py doc.db
    python3 dbcheck.py doc.db --complexity 4 --size 144x152x192
    python3 dbcheck.py doc.db --palette "#3A3F45,#22252A" --sheet look.png
    python3 dbcheck.py doc.db --selfcheck --json      # THE AI EYES
    python3 dbcheck.py plan.json --runbook            # the 45-op plan check

Exit code is 0 when nothing failed, 1 when something did, so a loop can
stop on its own.
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
for cand in (HERE, os.path.dirname(HERE)):
    if os.path.isfile(os.path.join(cand, "designbridge.py")):
        sys.path.insert(0, cand)
        break
try:
    import structurebridge as sb
except ImportError:
    sb = None
try:
    import florabridge as fb
except ImportError:
    fb = None
try:
    import designbridge as db
except ImportError:
    sys.exit("dbcheck: designbridge.py must sit next to this script "
             "(or one folder up). Copy both into the same place and retry.")

# The op registry of THIS build, generated from the live studio/runbook.py
# by tools/build_selfcheck_bundle.py - the plan vocabulary below can never
# be older than the studio that receives the plan.
def _load_ops_registry():
    p = os.path.join(HERE, "ops_registry.json")
    try:
        with open(p, encoding="utf-8") as fh:
            reg = json.load(fh)
        if isinstance(reg.get("ops"), dict) and reg["ops"]:
            return reg
    except (OSError, ValueError):
        pass
    # the frozen fallback: never wrong about the ops that predate the
    # registry, so the plan check still runs (louder about its age).
    return {"format": "strata.plan.v2",
            "legacyFormat": "strata.runbook.v1",
            "ops": {k: {} for k in (
                "stage", "ask_human", "relay", "prompt", "role", "restyle",
                "fixbatch", "note", "open", "scope", "customize", "folder",
                "create", "compile", "slotmap", "texture_intent", "animate",
                "move_folder", "anim_lock", "rename", "move", "copy",
                "export", "track", "blockshape", "context", "find", "size",
                "lint", "resize", "query", "inspect", "validate", "snapshot",
                "errors", "selfcheck", "coverage", "audit", "style_lock",
                "settings", "scene", "world", "world.validate", "cleanup",
                "delete")},
            "generatedBy": "FALLBACK - ops_registry.json missing or unreadable"}

# Boxes allowed per bone, and the base total, at each complexity level.
# These mirror the Studio's own budget so a document that passes here
# passes there. The total is max(base, per_bone * bones) - a 15-bone boss
# legitimately needs more boxes than a 4-bone prop at the same detail.
BUDGET = {1: (8, 2), 2: (20, 4), 3: (48, 7), 4: (120, 12), 5: (320, 20)}

# The twelve real scope keys (studio/storage/scopes.py SCOPE_KEYS, 2026.12.21-1
# - the old check knew three; the studio refused the other nine as unknown).
SCOPE_KEYS = ("slot_bindings", "blockshape", "target_size", "anim_lock",
              "style", "model_geometry", "texture_scope", "export_formats",
              "shape_controls", "required_animations", "vfx_policy",
              "sfx_policy")

REAL_TRACKS = ("model", "prop", "texture", "structure", "flora", "sfx",
               "vfx", "auto")


class Report:
    def __init__(self):
        self.rows = []          # (state, what, detail, fix)

    def fail(self, what, detail, fix=""):
        self.rows.append(("FAIL", what, detail, fix))

    def warn(self, what, detail, fix=""):
        self.rows.append(("WARN", what, detail, fix))

    def ok(self, what, detail=""):
        self.rows.append(("PASS", what, detail, ""))

    @property
    def fails(self):
        return sum(1 for r in self.rows if r[0] == "FAIL")

    @property
    def warns(self):
        return sum(1 for r in self.rows if r[0] == "WARN")

    def show(self):
        for state, what, detail, fix in self.rows:
            mark = {"PASS": "  ok  ", "WARN": " WARN ", "FAIL": "*FAIL"}[state]
            print(f" {mark} {what}: {detail}")
            if fix:
                print(f"         fix: {fix}")


def _hex_of(color):
    """designbridge keeps colours as RGBA tuples; the palette is written in hex."""
    return "#%02X%02X%02X" % tuple(int(c) for c in color[:3])


def _dist(a, b):
    return sum((a[i] - b[i]) ** 2 for i in range(3)) ** 0.5


def _diag_sev_msg(d):
    """A diagnostic in EITHER shape - the modern Diag object or the older
    (sev, msg) / (sev, line, msg[, fix]) tuple - as (sev, msg)."""
    if isinstance(d, (tuple, list)):
        sev = str(d[0]) if d else ""
        msg = str(d[2]) if (len(d) >= 3 and isinstance(d[2], str)) else \
              (str(d[1]) if len(d) >= 2 else "")
        return sev, msg
    return str(getattr(d, "sev", "")), str(getattr(d, "msg", "") or d)


def _compile_errors(doc):
    return [d for d in (getattr(doc, "diags", []) or [])
            if _diag_sev_msg(d)[0] == "error"]


def check_model(doc, rep, complexity, palette, target, tol):
    boxes = [(bone.name, bx) for bone in
             (doc.bones[n] for n in doc.order) for bx in bone.boxes]
    nbones = len(doc.order)
    if not boxes:
        rep.fail("geometry", "the document declares no boxes")
        return

    # ---- budget -----------------------------------------------------------
    base, per = BUDGET[complexity]
    total_cap = max(base, per * nbones)
    if len(boxes) > total_cap:
        rep.fail("total boxes", f"{len(boxes)} boxes, complexity {complexity} allows {total_cap}",
                 f"remove {len(boxes) - total_cap}, merge neighbours, or raise complexity")
    else:
        rep.ok("total boxes", f"{len(boxes)} of {total_cap} allowed")

    per_bone = {}
    for nm, _ in boxes:
        per_bone[nm] = per_bone.get(nm, 0) + 1
    over = [(nm, n) for nm, n in per_bone.items() if n > per]
    if over:
        for nm, n in sorted(over, key=lambda x: -x[1]):
            rep.fail(f"bone '{nm}'", f"{n} boxes, the cap is {per} per bone",
                     f"simplify to {per}, or split '{nm}' into parts that genuinely articulate")
    else:
        rep.ok("boxes per bone", f"largest is {max(per_bone.values())} of {per} allowed")

    # ---- the skeleton actually connects -----------------------------------
    orphans = [b.name for b in doc.bones.values()
               if b.parent and b.parent not in doc.bones]
    if orphans:
        rep.fail("orphan bones", ", ".join(orphans),
                 "every parent= must name a bone declared earlier")
    rooted = [n for n in doc.order if not doc.bones[n].parent]
    stranded = rooted[1:]
    if stranded:
        rep.fail("unparented bones", ", ".join(stranded),
                 f"give each a parent= so it follows the body; '{rooted[0]}' is the root")
    else:
        rep.ok("skeleton", f"root '{rooted[0] if rooted else '?'}', {nbones} bone(s)")

    # ---- the thing stands on the ground -----------------------------------
    lo_y = min(bx.lo[1] for _, bx in boxes)
    if lo_y < -1e-6:
        rep.fail("below ground", f"lowest box sits at y={lo_y:g}",
                 "shift the model up so the lowest face is exactly y=0")
    elif lo_y > 0.5:
        rep.warn("floating", f"lowest box starts at y={lo_y:g}, not 0",
                 "drop the model so it touches the ground plane")
    else:
        rep.ok("ground contact", f"lowest face at y={lo_y:g}")

    # ---- every part is attached to something ------------------------------
    loose = []
    for nm, bx in boxes:
        touches = False
        for nm2, bx2 in boxes:
            if bx is bx2:
                continue
            if all(bx.lo[i] <= bx2.hi[i] + tol and bx2.lo[i] <= bx.hi[i] + tol
                   for i in range(3)):
                touches = True
                break
        if not touches and bx.lo[1] > tol:
            loose.append((nm, bx))
    if loose:
        for nm, bx in loose[:6]:
            rep.warn(f"floating box in '{nm}'", f"line {bx.line}, nothing within {tol:g}",
                     "move it to touch a neighbour, or accept it if it is meant to hover")
    else:
        rep.ok("connectivity", "every box touches another or the ground")

    # ---- size against the brief -------------------------------------------
    size = tuple(round(max(bx.hi[i] for _, bx in boxes) - min(bx.lo[i] for _, bx in boxes), 2)
                 for i in range(3))
    if target:
        off = [abs(size[i] - target[i]) / max(1.0, target[i]) for i in range(3)]
        worst = max(off)
        msg = f"{size[0]:g}x{size[1]:g}x{size[2]:g}, brief asked {target[0]:g}x{target[1]:g}x{target[2]:g}"
        if worst > 0.15:
            rep.fail("size", msg, "scale the model so each extent is within 15% of the brief")
        else:
            rep.ok("size", msg)
    else:
        rep.ok("size", f"{size[0]:g}x{size[1]:g}x{size[2]:g} (no target given)")

    # ---- palette ----------------------------------------------------------
    if palette:
        used = {}
        for nm, bx in boxes:
            used.setdefault(_hex_of(bx.color), []).append((nm, bx.line))
        allowed = {p.upper(): db.parse_color(p) for p in palette}
        strays = []
        for hx, where in used.items():
            rgb = db.parse_color(hx)
            if hx.upper() in allowed:
                continue
            near, d = min(((p, _dist(rgb, c)) for p, c in allowed.items()), key=lambda x: x[1])
            strays.append((hx, near, d, where))
        if strays:
            for hx, near, d, where in sorted(strays, key=lambda x: -x[2])[:8]:
                rep.fail(f"colour {hx}", f"not in the palette (line {where[0][1]}, bone '{where[0][0]}')",
                         f"nearest allowed is {near}")
        else:
            rep.ok("palette", f"{len(used)} colour(s), all allowed")

    # ---- animation --------------------------------------------------------
    for name, anim in getattr(doc, "anims", {}).items():
        seen, dupes = set(), []
        for k in anim.keys:
            sig = (k.bone, round(float(k.t), 4))
            if sig in seen:
                dupes.append(f"{k.bone}@{k.t}")
            seen.add(sig)
        moved = {k.bone for k in anim.keys}
        if dupes:
            rep.fail(f"animation '{name}'", "two keys for one bone at one time: " + ", ".join(dupes[:4]),
                     "merge them into a single key carrying both rot= and pos=")
        else:
            rep.ok(f"animation '{name}'", f"{len(anim.keys)} key(s) over {len(moved)} bone(s)")
        detached = [n for n in doc.order
                    if not doc.bones[n].parent and n not in moved and moved]
        if len(detached) > 1:
            rep.warn(f"animation '{name}'",
                     f"these bones are parented to nothing and never move: {', '.join(detached[1:][:5])}",
                     "parent them to a bone that does move, or key them too")


def check_texture(doc, rep, complexity, palette):
    layers = getattr(doc, "layers", None) or getattr(doc, "ops", None) or []
    cap = {1: 3, 2: 4, 3: 6, 4: 9, 5: 14}[complexity]
    n = len(layers)
    if n > cap:
        rep.fail("layers", f"{n} layers, complexity {complexity} allows {cap}",
                 "merge layers or raise complexity")
    else:
        rep.ok("layers", f"{n} of {cap} allowed")
    if palette:
        rep.warn("palette", "pixel-level palette checking is not implemented yet",
                 "compare the exported PNG against the palette by eye for now")


def contact_sheet(kind, doc, path, w=230):
    """Four angles in one image. A single camera hides facing errors."""
    try:
        if kind == "model":
            tris = db.colored_tris(doc)
        elif kind == "flora" and fb is not None:
            tris = [((a, b, c), col) for (a, b, c, col) in (fb.build(doc) or [])]
        elif kind == "prop":
            tris = [(t, (150, 160, 175, 255)) for p in doc.parts if p.mesh for t in p.mesh.tris]
        else:
            return None
        if not tris:
            return None
        sheet = db.Image(w * 2, w * 2, (18, 19, 23, 255))
        for i, (_name, yaw, pitch) in enumerate(ANGLES):
            img = db.render_mesh_png(tris, w, w, bg=(26, 28, 34, 255), yaw=yaw, pitch=pitch)
            ox, oy = (i % 2) * w, (i // 2) * w
            for y in range(w):
                for x in range(w):
                    sheet.put(ox + x, oy + y, img.get(x, y), blend=False)
        sheet.save_png(path)
        return path
    except Exception as exc:
        print(f"  (no contact sheet: {exc})")
        return None


ANGLES = [("front", 0.0, 8.0), ("side", 90.0, 8.0),
          ("three-quarter", 35.0, 22.0), ("back", 180.0, 8.0)]


# ------------------------------------------------------------------ the plan
def check_runbook(text, rep, complexity, palette):
    """Validate a strata.plan.v2 plan offline, before it is pasted.

    The op list comes from ops_registry.json - the studio's OWN registry
    for THIS build, not a hand-copied subset that drifts. The Studio
    validates the plan again on arrival against the real library; this
    catches what a model can catch on its own machine first: broken
    JSON, unknown ops, steps out of order, sources that do not compile,
    colours bound that the asset does not have, animation keys naming
    bones that do not exist, scope keys that are not real.
    """
    reg = _load_ops_registry()
    RUNBOOK_OPS = tuple(sorted(reg["ops"]))
    try:
        body = json.loads(text)
    except ValueError as exc:
        rep.fail("json", f"the file is not valid JSON: {exc}")
        return
    fmt = str(body.get("format") or "").strip()
    if fmt and fmt not in (reg.get("format"), reg.get("legacyFormat")):
        rep.fail("format", f"format {fmt!r} is not {reg.get('format')}",
                 f'write "format": "{reg.get("format")}"')
    if not isinstance(body, dict) or not isinstance(body.get("steps"), list) \
            or not body["steps"]:
        rep.fail("shape", '{"format": "%s", "steps": [...]}'
                 % reg.get("format", "strata.plan.v2"),
                 "one object, one steps array, one op per step")
        return

    known = {}       # asset name -> {"kind":..., "colors": set, "bones": set}
    folders = set()

    for i, step in enumerate(body["steps"], 1):
        where = f"step {i}"
        if not isinstance(step, dict):
            rep.fail(where, "not a JSON object")
            continue
        op = str(step.get("op") or "").strip()
        if op not in RUNBOOK_OPS:
            rep.fail(f"{where} ({op or 'no op'})",
                     f"unknown op - this build's {len(RUNBOOK_OPS)} ops: "
                     + ", ".join(RUNBOOK_OPS))
            continue
        where = f"step {i} ({op})"

        if op in ("stage", "note"):
            txt = str(step.get("name") if op == "stage" else step.get("text") or "").strip()
            if not txt:
                rep.fail(where, f"{'a stage' if op == 'stage' else 'a note'} needs "
                         + ("name" if op == "stage" else "text"))
            else:
                rep.ok(where, txt[:80])
            continue

        if op in ("ask_human", "relay"):
            msg = str(step.get("message") or step.get("prompt") or step.get("title") or "").strip()
            if not msg:
                rep.fail(where, f'a {op} step needs "message"/"prompt"')
                continue
            if op == "relay":
                rep.ok(where, "the external-AI turn - copy, send, paste back")
                continue
            expect = str(step.get("expect") or "confirm").lower()
            if expect not in ("confirm", "checklist", "choice", "text"):
                rep.fail(where, f"expect {expect!r} must be confirm, checklist, choice or text")
                continue
            if expect == "checklist" and not isinstance(step.get("checklist"), list):
                rep.fail(where, 'expect:"checklist" needs "checklist": ["...", "..."]')
                continue
            if expect == "choice" and not isinstance(step.get("choices"), list):
                rep.fail(where, 'expect:"choice" needs "choices": ["a", "b"]')
                continue
            rep.ok(where, f"stop for the operator ({expect})")
            continue

        if op == "open":
            names = step.get("assets") or []
            if isinstance(names, str):
                names = [names]
            if not names:
                rep.fail(where, 'an open step needs "assets"')
            else:
                missing = [n for n in names if n not in known]
                for n in missing:
                    rep.warn(where, f"{n!r} is not created in this plan",
                             "the Studio checks it against the real library")
                rep.ok(where, "puts " + ", ".join(map(str, names)) + " on the stage")
            continue

        if op == "scope":
            key = str(step.get("key") or "").strip()
            level = str(step.get("level") or "").lower()
            if key not in SCOPE_KEYS:
                rep.fail(where, f"key {key!r} is not one of the 12 real scope keys",
                         "scope keys: " + ", ".join(SCOPE_KEYS))
            elif level not in ("global", "project", "folder"):
                rep.fail(where, f"level {level!r} must be global, project or folder")
            else:
                rep.ok(where, f"{key} default at {level} level")
            continue

        if op == "folder":
            path = str(step.get("path") or "").strip().strip("/")
            if not path:
                rep.fail(where, "no path")
            elif path.count("/") >= 5:
                rep.fail(where, f"{path} is more than 5 levels deep")
            else:
                folders.add(path)
                rep.ok(where, f"folder {path}")

        elif op == "create":
            name = str(step.get("name") or "").strip()
            track = str(step.get("track") or "auto").lower()
            folder = str(step.get("folder") or "").strip().strip("/")
            if not name:
                rep.fail(where, "no name")
            elif name in known:
                rep.fail(where, f"{name} is created twice in this plan")
            elif track not in REAL_TRACKS:
                rep.fail(where, f"track {track!r} is not one of: " + "/".join(REAL_TRACKS))
            else:
                if folder and folder not in folders:
                    rep.warn(where, f"folder {folder!r} has no earlier folder step",
                             "the Studio refuses to file into a folder that does not exist; add one first")
                known[name] = {"kind": "" if track == "auto" else track,
                               "colors": set(), "bones": set()}
                rep.ok(where, f"create {track} {name}")

        elif op == "compile":
            asset = str(step.get("asset") or "").strip()
            source = str(step.get("source") or step.get("text") or "")
            if not asset:
                rep.fail(where, "no asset")
                continue
            if asset not in known:
                rep.warn(where, f"{asset!r} is not created in this plan",
                         "fine if it already exists in the library; the Studio checks that")
            if not source.strip():
                rep.fail(where, "no source")
                continue
            if re.search(r"^[ \t]*structure\b", source, re.M):
                if sb is None:
                    rep.warn(where, "structure source, but structurebridge.py is not here to compile it")
                    continue
                try:
                    doc = sb.parse(source)
                except Exception as exc:
                    rep.fail(where, f"{asset}'s structure source does not parse: {exc}")
                    continue
                errs = len(doc.errors) + len([c for c in sb.validate(doc) if c[0] == "error"])
                if errs:
                    rep.fail(where, f"the structure document has {errs} error(s)",
                             "compile it: python3 structurebridge.py check <file>")
                else:
                    rep.ok(where, f"{asset}: structure compiles")
                    known[asset] = {"kind": "structure", "colors": set(), "bones": set()}
                continue
            if fb is not None and re.search(r"^[ \t]*flora\b", source, re.M):
                try:
                    fdoc = fb.parse(source)
                    ftris = fb.build(fdoc)          # the studio's 2026.12.21-1
                    issues, _c = fb.validate(fdoc)  # build-then-validate order
                except Exception as exc:
                    rep.fail(where, f"{asset}'s flora source does not parse: {exc}")
                    continue
                bad = len(fdoc.errors) + len([x for x in issues if x[0] == "error"])
                if bad:
                    first = fdoc.errors[0][2] if fdoc.errors else (
                        next(x[1] for x in issues if x[0] == "error"))
                    rep.fail(where, f"{bad} flora error(s) in {asset}: {first}",
                             "fix the flora document first")
                else:
                    rep.ok(where, f"{asset}: flora compiles ({len(ftris)} triangles)")
                    known[asset] = {"kind": "flora", "colors": set(), "bones": set()}
                continue
            if re.search(r"^[ \t]*(vfxbank|soundbank|sfx)\b", source, re.M):
                # the banks: compile through the bundled studio v2 parser
                try:
                    from studio.vfx2 import has_v2_statements, parse_bank_v2
                except ImportError:
                    rep.warn(where, "bank source, but the bundled studio modules are not here")
                    continue
                track = "sfx" if re.search(r"^[ \t]*(soundbank|sfx)\b", source, re.M) else "vfx"
                try:
                    if has_v2_statements(source):
                        bdoc = parse_bank_v2(source, track)
                    else:
                        rep.warn(where, "only v1 statements - the Studio parses those too")
                        continue
                except Exception as exc:
                    rep.fail(where, f"{asset}'s bank source does not parse: {exc}")
                    continue
                errs = list(getattr(bdoc, "errors", []) or [])
                if errs:
                    rep.fail(where, f"{len(errs)} error(s) in {asset}'s bank: {errs[0][2]}",
                             str(errs[0][3] if len(errs[0]) > 3 else ""))
                else:
                    rows = len(getattr(bdoc, "effects", {}) or {}) + len(getattr(bdoc, "cues", {}) or {})
                    rep.ok(where, f"{asset}: {track} bank compiles ({rows} row(s))")
                    known[asset] = {"kind": track, "colors": set(), "bones": set()}
                continue
            try:
                kind, doc = db.compile_any(source)
            except Exception as exc:
                rep.fail(where, f"{asset}'s source does not parse: {exc}",
                         "write the source to a file and run dbcheck on it directly")
                continue
            errors = _compile_errors(doc)
            if errors:
                first = _diag_sev_msg(errors[0])[1]
                rep.fail(where, f"{len(errors)} error(s) in {asset}'s source: {first}",
                         "write the source to a file and run dbcheck on it directly")
                continue
            colors = set()
            bones = set()
            if kind == "model":
                for b in doc.bones.values():
                    bones.add(b.name)
                    for bx in b.boxes:
                        if bx.color:
                            colors.add(_hex_of(bx.color))
            if palette:
                off = sorted(c for c in colors if c.upper() not in
                             {p.upper() for p in palette})
                if off:
                    rep.fail(where, f"{asset} uses colours outside the locked palette: "
                             + ", ".join(off), "use the palette the brief locked, or say why in a note")
            prev = known.setdefault(asset, {"kind": kind, "colors": set(), "bones": set()})
            prev.update({"kind": kind, "colors": colors, "bones": bones})
            rep.ok(where, f"{asset}: {kind} compiles"
                   + (f", {len(colors)} colour(s)" if colors else ""))

        elif op == "slotmap":
            pairs = []
            if isinstance(step.get("map"), dict):
                pairs = [(a, b) for a, b in step["map"].items()]
            else:
                names = step.get("assets") or []
                if isinstance(names, str):
                    names = [names]
                pairs = [(a, step.get("bind")) for a in names]
            if not pairs:
                rep.fail(where, 'needs "assets" + "bind", or "map"')
                continue
            for asset, bind in pairs:
                if not isinstance(bind, dict) or not bind:
                    rep.fail(where, f"{asset}: no bind object")
                    continue
                info = known.get(str(asset).strip())
                for hx, tex in bind.items():
                    h = str(hx).upper().lstrip("#")
                    h = "#" + h
                    if tex in (None, "", False):
                        continue
                    if info is not None and info["colors"] and h not in info["colors"]:
                        rep.fail(where + f" {asset}",
                                 f"{h} is not a colour {asset} uses"
                                 + (" (from this plan's compile)" if info else ""),
                                 "bind only colours the document actually declares")
                    elif info is None:
                        rep.warn(where + f" {asset}",
                                 f"cannot verify {h} - {asset} is not in this plan; the Studio checks it")
            rep.ok(where, f"{len(pairs)} asset(s) to bind")

        elif op == "animate":
            asset = str(step.get("asset") or "").strip()
            clips = str(step.get("clips") or step.get("text") or "")
            blocks = re.findall(r'(?m)^\s*animation\s+"?([^"\s(]+)', clips)
            if not blocks:
                rep.fail(where, 'no animation blocks in "clips"',
                         'each clip starts with animation "name"')
                continue
            info = known.get(asset)
            named = set(re.findall(r"(?m)^\s*key\s+(\S+)", clips))
            if info is not None and info["bones"] and named - info["bones"]:
                rep.fail(where, "keys name bones that do not exist: "
                         + ", ".join(sorted(named - info["bones"])),
                         "every key names a bone the compiled document declares")
            else:
                rep.ok(where, f"{len(blocks)} clip(s): " + ", ".join(blocks))

        elif op == "rename":
            mapping = step.get("map")
            if not isinstance(mapping, dict) or not mapping:
                rep.fail(where, 'needs "map": {"old": "new"}')
            else:
                rep.ok(where, f"{len(mapping)} rename(s)")

        elif op == "move":
            names = step.get("assets") or []
            if isinstance(names, str):
                names = [names]
            folder = str(step.get("folder") or "").strip().strip("/")
            if not names:
                rep.fail(where, "no assets")
            elif folder and folder not in folders:
                rep.warn(where, f"folder {folder!r} has no earlier folder step",
                         "add a folder step before the move")
            else:
                rep.ok(where, f"move {len(names)} asset(s) to {folder or '(root)'}")

        elif op == "texture_intent":
            target = str(step.get("target") or "").lower()
            if target not in ("block", "model", "prop", "any"):
                rep.fail(where, f"target {target!r} must be block, model, prop or any")
            else:
                rep.ok(where, f"texture for {target}")

        elif op == "track":
            track = str(step.get("track") or "").lower()
            if track not in REAL_TRACKS:
                rep.fail(where, f"track {track!r} is not a real track",
                         "tracks: " + "/".join(REAL_TRACKS))
            else:
                rep.ok(where, f"track {track}")

        elif op == "blockshape":
            rep.ok(where, "the Studio measures this against the one-block envelope")

        elif op == "export":
            fmts = step.get("formats") or ["zip"]
            if isinstance(fmts, str):
                fmts = [f.strip() for f in fmts.split(",") if f.strip()]
            bad = [f for f in fmts if f not in
                   ("glb", "obj", "stl", "ply", "dae", "usdz", "dsl",
                    "report", "zip", "all", "boxmodel")]
            if bad:
                rep.fail(where, "unknown format(s): " + ", ".join(bad),
                         "glb, obj, stl, ply, dae, usdz, dsl, report, zip")
            else:
                rep.ok(where, f"export as {', '.join(fmts)}")

        elif op in ("selfcheck", "coverage", "audit", "context", "find",
                    "size", "lint", "resize", "query", "inspect", "validate",
                    "snapshot", "errors"):
            rep.ok(where, "a read - runs identically in the studio's preview and apply")

    rep.ok("runbook", f"{len(body['steps'])} step(s) checked against the "
          f"{len(RUNBOOK_OPS)}-op registry of this build")


# ------------------------------------------------------------------ the eyes
def run_selfcheck_json(text, want_json):
    """THE AI EYES, standalone: the studio's own strata.selfcheck.v1 over
    this document, through the byte-identical bundled modules. A model
    with tools reads --json; the text render below is what the relay
    pastes back."""
    try:
        from studio.selfcheck import run_selfcheck, selfcheck_report_text
    except ImportError as exc:
        print(f"dbcheck: the bundled studio modules are not importable ({exc})")
        return 1
    payload = {"source": text, "eyes": True}
    report = run_selfcheck(None, payload)
    if want_json:
        print(json.dumps(report, indent=2)[:12000])
    else:
        print(selfcheck_report_text(report, width=78))
    return 0 if report.get("verdict") in ("PASS", "WARN") else 1


def main(argv=None):
    ap = argparse.ArgumentParser(
        prog="dbcheck",
        description="Compile a design document and report everything that is wrong with it.")
    ap.add_argument("file", nargs="?", default="", help="the design document to check")
    ap.add_argument("--runbook", action="store_true",
                    help="the FILE is a strata.plan.v2 JSON plan: validate every step offline "
                         "against THIS build's op registry (45 ops, 12 scope keys)")
    ap.add_argument("--selfcheck", action="store_true",
                    help="run THE AI EYES instead: the studio's strata.selfcheck.v1 review "
                         "(named tests with evidence, measured numbers, the SEEING report)")
    ap.add_argument("--json", action="store_true",
                    help="with --selfcheck: print the strata.selfcheck.v1 JSON itself")
    ap.add_argument("--complexity", type=int, default=3, choices=[1, 2, 3, 4, 5],
                    help="the complexity level the brief asked for (default 3)")
    ap.add_argument("--palette", default="",
                    help="comma-separated hex colours the design is allowed to use")
    ap.add_argument("--size", default="",
                    help="target bounding box from the brief, e.g. 144x152x192")
    ap.add_argument("--sheet", default="",
                    help="write a four-angle contact sheet PNG here")
    ap.add_argument("--tolerance", type=float, default=0.5,
                    help="how close two boxes must be to count as touching (default 0.5)")
    ap.add_argument("--quiet", action="store_true",
                    help="skip designbridge's own report and views")
    a = ap.parse_args(argv)

    if not a.file:
        sys.exit("dbcheck: a document (or a plan JSON with --runbook) is required")
    try:
        text = open(a.file, encoding="utf-8").read()
    except OSError as exc:
        sys.exit(f"dbcheck: cannot read {a.file}: {exc}")

    if a.runbook:
        rep = Report()
        check_runbook(text, rep, a.complexity,
                      [p.strip() for p in a.palette.split(",") if p.strip()])
        rep.show()
        print()
        if rep.fails:
            print("NOT READY. Fix the failures above, then run dbcheck again.")
            return 1
        print("READY. Nothing failed. Paste the plan into the studio's PLAN door.")
        return 0

    if a.selfcheck:
        return run_selfcheck_json(text, a.json)

    # A structure document is compiled by structurebridge, which keeps its own
    # report and its own checks; the rest of this script is about the other tracks.
    if re.search(r"^[ \t]*structure\b", text, re.M):
        if sb is None:
            sys.exit("dbcheck: this is a structure document, but structurebridge.py "
                     "is not next to this script.")
        doc = sb.parse(text)
        print(sb.report(doc))
        if a.sheet:
            made = sb.contact_sheet(doc, a.sheet)
            if made:
                print(f"\n  Contact sheet: {made}")
                print("  Four angles. Check the massing, and that what collapsed still stands up.")
        bad = len(doc.errors) + len([c for c in sb.validate(doc) if c[0] == "error"])
        print()
        if bad:
            print("NOT READY. Fix the errors above, then run dbcheck again.")
            return 1
        print("READY. Nothing failed. Send this document.")
        return 0

    # FLORA (2026.12.21-1): its own compiler, its own report - checked in
    # the studio's build-then-validate order so what passes here passes there.
    if re.search(r"^[ \t]*flora\b", text, re.M):
        if fb is None:
            sys.exit("dbcheck: this is a flora document, but florabridge.py "
                     "is not next to this script.")
        fdoc = fb.parse(text)
        ftris = fb.build(fdoc)               # build FIRST: it populates the
        print(fb.report(fdoc))               # geometry validate reads
        if a.sheet:
            made = contact_sheet("flora", fdoc, a.sheet)
            if made:
                print(f"\n  Contact sheet: {made}")
                print("  Four angles. Check the silhouette reads from all of them.")
        issues, _comps = fb.validate(fdoc)
        bad = len(fdoc.errors) + len([x for x in issues if x[0] == "error"])
        print()
        if bad:
            print("NOT READY. Fix the errors above, then run dbcheck again.")
            return 1
        print("READY. Nothing failed. Send this document.")
        return 0

    # THE BANKS: a vfxbank/soundbank document compiles through the bundled
    # v2 parser; --selfcheck adds the AI-EYES telemetry review.
    if re.search(r"^[ \t]*(vfxbank|soundbank)\b", text, re.M):
        return run_selfcheck_json(text, a.json)

    kind, doc = db.compile_any(text)
    if not a.quiet:
        print(db.report_any(kind, doc))

    rep = Report()
    errors = _compile_errors(doc)
    if errors:
        rep.fail("compile", f"{len(errors)} error(s) above",
                 "fix those first - nothing below is trustworthy until it compiles")

    palette = [p.strip() for p in a.palette.split(",") if p.strip()]
    target = None
    if a.size:
        try:
            target = tuple(float(x) for x in a.size.lower().replace("*", "x").split("x"))
            if len(target) != 3:
                raise ValueError
        except ValueError:
            sys.exit("dbcheck: --size wants three numbers, e.g. 144x152x192")

    if kind == "model" and not errors:
        check_model(doc, rep, a.complexity, palette, target, a.tolerance)
    elif kind == "texture" and not errors:
        check_texture(doc, rep, a.complexity, palette)
    elif kind == "prop" and not errors:
        rep.ok("prop", "designbridge's own watertightness check above is the authority here")

    rep.show()

    if a.sheet and not errors:
        made = contact_sheet(kind, doc, a.sheet)
        if made:
            print(f"\n  Contact sheet: {made}")
            print("  Four angles. If you can see images, open it and check the silhouette,")
            print("  the proportions, and that every part faces the way you intended.")

    print()
    if rep.fails or errors:
        print("NOT READY. Fix the failures above, then run dbcheck again.")
        return 1
    print("READY. Nothing failed. Send this document.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
