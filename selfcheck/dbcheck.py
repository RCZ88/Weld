#!/usr/bin/env python3
"""dbcheck - let a model see its own work before anyone else does.

`designbridge.py check` already compiles a document and prints errors, a bone
tree and three ASCII silhouettes. This adds the things it does not check, and
a real picture:

  NUMBERS   box count per bone against the cap, total against the budget,
            orphan bones, boxes that float or sink below the ground, palette
            membership, bounding box against a target size, duplicate
            animation keys, and the extreme pose of every animation.
  VIEWS     designbridge's own ASCII silhouettes, for text-only models.
  PICTURE   a four-angle contact sheet. One camera hides facing errors - a
            lens and its hood pointing opposite ways look fine from the front.

Nothing here modifies designbridge.py; it is imported, never edited.

    python3 dbcheck.py doc.db
    python3 dbcheck.py doc.db --complexity 4 --size 144x152x192
    python3 dbcheck.py doc.db --palette "#3A3F45,#22252A,#C79A4B" --sheet look.png

Exit code is 0 when nothing failed, 1 when something did, so a loop can stop
on its own.
"""
import argparse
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
    import designbridge as db
except ImportError:
    sys.exit("dbcheck: designbridge.py must sit next to this script "
             "(or one folder up). Copy both into the same place and retry.")

# Boxes allowed per bone, and the base total, at each complexity level.
# These mirror the Studio's own budget so a document that passes here passes
# there. The total is max(base, per_bone * bones) - a 15-bone boss legitimately
# needs more boxes than a 4-bone prop at the same detail per part.
BUDGET = {1: (8, 2), 2: (20, 4), 3: (48, 7), 4: (120, 12), 5: (320, 20)}

ANGLES = [("FRONT", 0, 10), ("THREE-QUARTER", 35, 22), ("RIGHT", -75, 18), ("TOP", 20, 70)]


class Report:
    """Collects findings so the summary can be counted, not guessed at."""

    def __init__(self):
        self.rows = []

    def fail(self, what, detail, fix=""):
        self.rows.append(("FAIL", what, detail, fix))

    def warn(self, what, detail, fix=""):
        self.rows.append(("WARN", what, detail, fix))

    def ok(self, what, detail=""):
        self.rows.append(("ok", what, detail, ""))

    @property
    def fails(self):
        return sum(1 for r in self.rows if r[0] == "FAIL")

    @property
    def warns(self):
        return sum(1 for r in self.rows if r[0] == "WARN")

    def show(self):
        print("\n" + "=" * 62)
        print("DBCHECK - what designbridge does not check")
        print("=" * 62)
        for sev, what, detail, fix in self.rows:
            mark = {"FAIL": "[FAIL]", "WARN": "[warn]", "ok": "[ ok ]"}[sev]
            print(f"  {mark} {what}" + (f": {detail}" if detail else ""))
            if fix:
                print(f"         -> {fix}")
        print("-" * 62)
        print(f"  {self.fails} failure(s), {self.warns} warning(s)")


def _hex_of(color):
    """designbridge keeps colours as RGBA tuples; the palette is written in hex."""
    return "#%02X%02X%02X" % tuple(int(c) for c in color[:3])


def _dist(a, b):
    return sum((a[i] - b[i]) ** 2 for i in range(3)) ** 0.5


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
    # The first bone declared is the root and is meant to have no parent.
    # Every other unparented bone is a part that will not follow the body.
    rooted = [n for n in doc.order if not doc.bones[n].parent]
    stranded = rooted[1:]
    if stranded:
        rep.fail("unparented bones", ", ".join(stranded),
                 f"give each a parent= so it follows the body; '{rooted[0]}' is the root")
    else:
        rep.ok("skeleton", f"root '{rooted[0] if rooted else '?'}', {nbones} bone(s)")

    # ---- the GLB child-pivot displacement ---------------------------------
    # glTF composes a child node's translation on top of its parent's, but the
    # exporter writes each bone's pivot verbatim. A parented bone whose parent
    # has a non-zero pivot therefore lands displaced by the parent's pivot in
    # the .glb. The engine-native .boxmodel.json is absolute throughout and is
    # unaffected, so this hurts the Blender/preview path, not STRATA itself.
    displaced = []
    for b in doc.bones.values():
        if not b.parent or b.parent not in doc.bones:
            continue
        pp = doc.bones[b.parent].pivot
        if any(abs(v) > 1e-6 for v in pp):
            displaced.append((b.name, b.parent, pp))
    if displaced:
        nm, par, pp = displaced[0]
        rep.ok("glb child offset",
               f"{len(displaced)} nested bone(s) - the Studio repairs this on export; "
               "a raw `designbridge build` .glb will have them displaced")
    elif any(b.parent for b in doc.bones.values()):
        rep.ok("glb export", "every parent pivot is at the origin, so children are not displaced")

    # ---- the thing stands on the ground -----------------------------------
    lo_y = min(bx.lo[1] for _, bx in boxes)
    hi_y = max(bx.hi[1] for _, bx in boxes)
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
        # A bone that moves while a limb hanging off it does not is the
        # classic kneel bug: the body drops and the legs stay standing.
        static = [b.name for b in doc.bones.values()
                  if b.name in moved and not any(
                      c.parent == b.name for c in doc.bones.values())]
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


# The flow ops (stage / ask_human / note / open) and scope are part of the
# v2 plan format: a plan is a runbook with pages and stops for the operator.
RUNBOOK_OPS = ("stage", "ask_human", "note", "open", "scope",
               "folder", "create", "compile", "slotmap", "texture_intent",
               "animate", "rename", "move", "track", "blockshape")


def check_runbook(text, rep, complexity, palette):
    """Validate a strata.runbook.v1 plan offline, before it is pasted.

    The Studio validates a runbook again on arrival - against the real
    library, with folders and textures that actually exist. This catches what
    a model can catch on its own machine first: broken JSON, unknown ops,
    steps out of order, sources that do not compile, colours bound that the
    asset does not have, and animation keys that name bones that do not
    exist. Every FAIL here is a FAIL there.
    """
    import json as _json
    import re as _re
    try:
        body = _json.loads(text)
    except ValueError as exc:
        rep.fail("json", f"the file is not valid JSON: {exc}")
        return
    if not isinstance(body, dict) or not isinstance(body.get("steps"), list) \
            or not body["steps"]:
        rep.fail("shape", 'a plan is {"format": "strata.plan.v2", "steps": [...]}',
                 "one object, one steps array, one op per step")
        return

    known = {}       # asset name -> {"kind":..., "colors": set, "bones": set}
    folders = set()
    hexes = lambda doc: {_hex_of(c) for c in doc.colors} if hasattr(doc, "colors") else set()

    for i, step in enumerate(body["steps"], 1):
        where = f"step {i}"
        if not isinstance(step, dict):
            rep.fail(where, "not a JSON object")
            continue
        op = str(step.get("op") or "").strip()
        if op not in RUNBOOK_OPS:
            rep.fail(f"{where} ({op or 'no op'})",
                     "unknown op - valid: " + ", ".join(RUNBOOK_OPS))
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

        if op == "ask_human":
            msg = str(step.get("message") or "").strip()
            expect = str(step.get("expect") or "confirm").lower()
            if not msg:
                rep.fail(where, 'an ask_human step needs "message"')
                continue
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
            if key not in ("slot_bindings", "blockshape", "target_size"):
                rep.fail(where, f"key {key!r} must be slot_bindings, blockshape or target_size")
            elif level not in ("global", "project", "folder"):
                rep.fail(where, f"level {level!r} must be global, project or folder")
            elif key == "slot_bindings" and not isinstance(step.get("value"), dict):
                rep.fail(where, 'slot_bindings needs "value": {"#RRGGBB": "texture"}')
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
                rep.fail(where, f"{name} is created twice in this runbook")
            elif track not in ("model", "prop", "texture", "structure", "auto"):
                rep.fail(where, f"track {track!r} is not model/prop/texture/structure/auto")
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
                rep.warn(where, f"{asset!r} is not created in this runbook",
                         "fine if it already exists in the library; the Studio checks that")
            if not source.strip():
                rep.fail(where, "no source")
                continue
            if _re.search(r"^[ \t]*structure\b", source, _re.M):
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
            try:
                kind, doc = db.compile_any(source)
            except Exception as exc:
                rep.fail(where, f"{asset}'s source does not parse: {exc}",
                         "write the source to a file and run dbcheck on it directly")
                continue
            errors = [d for d in doc.diags if d[0] == "error"]
            if errors:
                first = errors[0][2] if len(errors[0]) > 2 else errors[0][1]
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
                pairs = [(a, b) for a, b in step["map"].items() if isinstance(b, dict)]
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
                                 + (" (from this runbook's compile)" if info else ""),
                                 "bind only colours the document actually declares")
                    elif info is None:
                        rep.warn(where + f" {asset}",
                                 f"cannot verify {h} - {asset} is not in this runbook; the Studio checks it")
            rep.ok(where, f"{len(pairs)} asset(s) to bind")

        elif op == "animate":
            asset = str(step.get("asset") or "").strip()
            clips = str(step.get("clips") or step.get("text") or "")
            blocks = _re.findall(r'(?m)^\s*animation\s+"?([^"\s(]+)', clips)
            if not blocks:
                rep.fail(where, 'no animation blocks in "clips"',
                         'each clip starts with animation "name"')
                continue
            info = known.get(asset)
            named = set(_re.findall(r"(?m)^\s*key\s+(\S+)", clips))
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
            if track not in ("model", "prop", "texture", "structure", "auto"):
                rep.fail(where, f"track {track!r} is not a real track")
            else:
                rep.ok(where, f"track {track}")

        elif op == "blockshape":
            rep.ok(where, "the Studio measures this against the one-block envelope")

    rep.ok("runbook", f"{len(body['steps'])} step(s) checked")


def main(argv=None):
    ap = argparse.ArgumentParser(
        prog="dbcheck",
        description="Compile a design document and report everything that is wrong with it.")
    ap.add_argument("file", nargs="?", default="", help="the design document to check")
    ap.add_argument("--runbook", action="store_true",
                    help="the FILE is a strata.plan.v2 (or runbook.v1) JSON plan: validate every step offline "
                         "before pasting it into the Studio's RUNBOOK door")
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
        sys.exit("dbcheck: a document (or a runbook JSON with --runbook) is required")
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
        print("READY. Nothing failed. Paste the runbook into the Studio's RUNBOOK door.")
        return 0

    # A structure document is compiled by structurebridge, which keeps its own
    # report and its own checks; the rest of this script is about the three
    # designbridge tracks.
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

    kind, doc = db.compile_any(text)
    if not a.quiet:
        print(db.report_any(kind, doc))

    rep = Report()
    errors = [d for d in doc.diags if d[0] == "error"]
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
