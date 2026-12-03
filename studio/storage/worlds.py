"""Block worlds: the Minecraft-style scene builder's storage.

A world is a volume of placed blocks - one of the twelve forms, a
material name, an orientation - plus placed library assets and the sun
settings, saved as one JSON document. The AI's door is the SAME document
with an ops list instead of a blocks map (db.world.ops.v1), applied by
apply_world_ops so a paste, a plan step and a hand edit can never
disagree about what a fill does.

The document grew three layers, each optional and each normalized so an
older world loads unchanged:
  tex    per-block textures - a block remembers what it was placed with,
         so changing the brush never repaints the past.
  groups named box regions of the canvas + anims - the wind in the
         trees, the bob of a lantern, the exploded view of a wall.
  events the transient layer - sfx, vfx, projectiles. Applied ops can
         cue them; they play in the viewport and are NOT part of the
         saved document (a sound is a moment, not a block).

The table is created with IF NOT EXISTS on first use; no existing table
is ever altered, and nothing here reads or writes the user's assets.
"""

import datetime
import json
import re
import uuid


def _now() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")


# The Core 12, locked with the engine (structurebridge.py FORMS). Kept here
# as data so the storage layer can validate without importing the compiler
# (the studio must run with the compilers absent).
WORLD_FORMS = {
    "cube": 1, "slab_half": 6, "plate_quarter": 6, "stair": 12, "slope_45": 12,
    "slope_corner": 24, "chamfer_edge": 12, "column": 3, "girder": 3,
    "corbel_arch": 12, "channel_trough": 12, "trim_edge": 12,
}

DEFAULT_MATERIALS = {
    "grass":  "#5FA052", "dirt": "#7A5A3A", "stone": "#8A8F98", "sand": "#D9C98A",
    "wood":   "#9A7248", "planks": "#B08A56", "brick": "#A0524A", "metal": "#9AA6B2",
    "glass":  "#BFE3E8", "snow": "#E8EEF2", "water": "#4A7EC0", "lamp": "#FFD9A0",
    "slate":  "#4A5058", "moss": "#5A7A4A",
}

MAX_WORLD_CELLS = 64000        # a hard ceiling so one bad fill cannot OOM a tab
MAX_WORLD_XYX = (320, 160, 320)   # the canvas ceiling, per axis
MAX_ASSETS = 160

# What a block-group animation may be. The recipe is fixed; the AI tunes
# the numbers. 'wind'  sways about the group's base like a tree in a
# breeze; 'bob'   floats up and down, lanterns and drones; 'spin' turns
# about the vertical axis, turbines and signs; 'pulse' breathes a scale,
# hearts and power cores; 'explode' pushes every block away from the
# group's centre - the exploded view, or the blast, by degree.
WORLD_ANIM_KINDS = {
    "wind":    {"amp": 0.12, "speed": 1.2, "phase": 0.0},
    "bob":     {"amp": 0.35, "speed": 1.6, "phase": 0.0},
    "spin":    {"amp": 1.0, "speed": 0.8, "phase": 0.0},
    "pulse":   {"amp": 0.08, "speed": 2.0, "phase": 0.0},
    "explode": {"amp": 1.0, "speed": 0.6, "phase": 0.0},
}

# The transient event cues an ops document may fire. They are returned to
# the client (which plays them once) and never saved into the world.
WORLD_EVENT_KINDS = ("sfx", "vfx", "projectile", "camera")


def _clean_hex(v, fallback="#8A8F98"):
    s = str(v or "").strip()
    if re.fullmatch(r"#[0-9a-fA-F]{6}", s):
        return s
    if re.fullmatch(r"[0-9a-fA-F]{6}", s):
        return "#" + s
    return fallback


def _clean_key(x, y, z):
    return f"{int(x)},{int(y)},{int(z)}"


class WorldMixin:
    """Mixed into StudioStorage (see studio/storage/__init__.py)."""

    def _ensure_worlds_table(self):
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS worlds (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    world_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """)

    # ------------------------------------------------------------------
    # Documents
    # ------------------------------------------------------------------
    def _blank_world(self, name="untitled world", size=None):
        return {
            "format": "db.world.v1",
            "name": name,
            "size": [int(v) for v in (size or (48, 24, 48))][:3],
            "sun": {"az": 45, "el": 55, "sky": 1.0, "exposure": 1.15},
            "materials": dict(DEFAULT_MATERIALS),
            "tex": {},
            "blocks": {},
            "assets": [],
            "groups": {},
            "anims": {},
        }

    def _normalize_world(self, w):
        """One shape for every world that leaves this class, whatever wrote
        it: hand edit, AI paste, or an older version of the format."""
        base = self._blank_world()
        if not isinstance(w, dict):
            return base
        out = dict(base)
        out["name"] = str(w.get("name") or "untitled world")[:80]
        sz = w.get("size")
        if isinstance(sz, list) and len(sz) == 3:
            out["size"] = [max(8, min(MAX_WORLD_XYX[0], int(sz[0]))),
                           max(8, min(MAX_WORLD_XYX[1], int(sz[1]))),
                           max(8, min(MAX_WORLD_XYX[2], int(sz[2])))]
        sun = w.get("sun") if isinstance(w.get("sun"), dict) else {}
        try:
            out["sun"] = {
                "az": max(0, min(359, float(sun.get("az", 45)))),
                "el": max(-10, min(90, float(sun.get("el", 55)))),
                "sky": max(0.1, min(4, float(sun.get("sky", 1.0)))),
                "exposure": max(0.2, min(3, float(sun.get("exposure", 1.15)))),
            }
        except (TypeError, ValueError):
            pass
        mats = dict(DEFAULT_MATERIALS)
        if isinstance(w.get("materials"), dict):
            for k, v in w["materials"].items():
                name = str(k).strip().lower().replace(" ", "_")[:24]
                if not name:
                    continue
                if isinstance(v, dict):
                    mats[name] = _clean_hex(v.get("color"))
                else:
                    mats[name] = _clean_hex(v)
        out["materials"] = mats
        blocks = {}
        if isinstance(w.get("blocks"), dict):
            for key, cell in list(w["blocks"].items())[:MAX_WORLD_CELLS]:
                try:
                    x, y, z = [int(float(p)) for p in str(key).split(",")]
                except (ValueError, TypeError):
                    continue
                if not (isinstance(cell, dict)):
                    continue
                form = str(cell.get("form") or "cube").lower()
                if form not in WORLD_FORMS:
                    continue
                mat = str(cell.get("mat") or "stone").lower()
                if mat not in mats:
                    mats[mat] = _clean_hex(None)
                try:
                    ori = max(0, min(WORLD_FORMS[form] - 1, int(cell.get("ori") or 0)))
                except (TypeError, ValueError):
                    ori = 0
                entry = {"form": form, "mat": mat, "ori": ori}
                # Per-block texture: what the brush carried when the block
                # was placed. Changing the brush never repaints the past -
                # only an explicit paint does.
                btex = str(cell.get("tex") or "").strip()[:48]
                if btex:
                    entry["tex"] = btex
                blocks[_clean_key(x, y, z)] = entry
        out["blocks"] = blocks
        assets = []
        if isinstance(w.get("assets"), list):
            for a in w["assets"][:MAX_ASSETS]:
                if not isinstance(a, dict):
                    continue
                at = a.get("at") if isinstance(a.get("at"), list) and len(a.get("at")) == 3 else [0, 0, 0]
                try:
                    entry = {
                        "asset": str(a.get("asset") or a.get("name") or ""),
                        "at": [round(float(at[0]), 2), round(float(at[1]), 2), round(float(at[2]), 2)],
                        "rotY": round(float(a.get("rotY") or 0), 1),
                        "scale": max(0.05, round(float(a.get("scale") or 1), 3)),
                    }
                    # The clip a placed asset plays in the world, and how
                    # fast. An asset with no clips simply stands.
                    anim = str(a.get("anim") or "").strip()[:48]
                    if anim:
                        entry["anim"] = anim
                    try:
                        spd = round(float(a.get("animSpeed") or 1), 2)
                        if spd and 0.1 <= spd <= 4:
                            entry["animSpeed"] = spd
                    except (TypeError, ValueError):
                        pass
                    assets.append(entry)
                except (TypeError, ValueError):
                    continue
        out["assets"] = assets
        # Texture binds: {material name -> texture name}. A material with a
        # bind is drawn with that library texture instead of its flat
        # colour. Kept as-is when the names are sane; anything else drops.
        tex = {}
        if isinstance(w.get("tex"), dict):
            for k, v in w["tex"].items():
                mname = str(k).strip().lower().replace(" ", "_")[:24]
                tname = str(v or "").strip()[:48]
                if mname and tname:
                    tex[mname] = tname
        out["tex"] = tex
        # Block groups: named box regions of the canvas. A group is what an
        # animation moves - the tree's canopy, the lantern, one wall.
        groups = {}
        sx, sy, sz = out["size"]
        if isinstance(w.get("groups"), dict):
            for k, v in w["groups"].items():
                nm = str(k).strip().lower().replace(" ", "_")[:32]
                if not nm or not isinstance(v, dict):
                    continue
                box = v.get("box") if isinstance(v.get("box"), list) and len(v.get("box")) == 6 else None
                if not box:
                    continue
                try:
                    box = [int(float(p)) for p in box]
                except (TypeError, ValueError):
                    continue
                box = [max(0, min(sx - 1, box[0])), max(0, min(sy - 1, box[1])), max(0, min(sz - 1, box[2])),
                       max(0, min(sx - 1, box[3])), max(0, min(sy - 1, box[4])), max(0, min(sz - 1, box[5]))]
                box[3] = max(box[0], box[3]); box[4] = max(box[1], box[4]); box[5] = max(box[2], box[5])
                groups[nm] = {"box": box}
        out["groups"] = groups
        # Group animations: {group name -> {kind, amp, speed, phase}}.
        anims = {}
        if isinstance(w.get("anims"), dict):
            for k, v in w["anims"].items():
                nm = str(k).strip().lower().replace(" ", "_")[:32]
                if not nm or nm not in groups or not isinstance(v, dict):
                    continue
                kind = str(v.get("kind") or "").strip().lower()
                if kind not in WORLD_ANIM_KINDS:
                    continue
                a = {"kind": kind}
                for p, dflt in WORLD_ANIM_KINDS[kind].items():
                    try:
                        a[p] = round(max(0.0, float(v.get(p, dflt))), 3)
                    except (TypeError, ValueError):
                        a[p] = dflt
                anims[nm] = a
        out["anims"] = anims
        return out

    # ------------------------------------------------------------------
    # CRUD
    # ------------------------------------------------------------------
    def list_worlds(self) -> list:
        self._ensure_worlds_table()
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, name, world_json, updated_at FROM worlds"
                " ORDER BY updated_at DESC").fetchall()
        out = []
        for r in rows:
            try:
                w = json.loads(r["world_json"] or "{}")
            except Exception:
                w = {}
            out.append({"id": r["id"], "name": r["name"], "at": r["updated_at"],
                        "blocks": len(w.get("blocks") or {}),
                        "assets": len(w.get("assets") or []),
                        "groups": len(w.get("groups") or {})})
        return out

    def save_world(self, payload: dict) -> dict:
        self._ensure_worlds_table()
        wid = (payload.get("id") or "").strip() or "wd_" + uuid.uuid4().hex[:8]
        name = (payload.get("name") or "").strip() or "untitled world"
        world = self._normalize_world(payload.get("world") or payload)
        world["name"] = name
        with self._connect() as conn:
            row = conn.execute("SELECT created_at FROM worlds WHERE id=?", (wid,)).fetchone()
            conn.execute(
                "INSERT INTO worlds (id, name, world_json, created_at, updated_at)"
                " VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET"
                " name=excluded.name, world_json=excluded.world_json,"
                " updated_at=excluded.updated_at",
                (wid, name, json.dumps(world),
                 (row["created_at"] if row else _now()) or _now(), _now()))
        return {"ok": True, "id": wid, "world": world, "worlds": self.list_worlds()}

    def load_world(self, payload: dict) -> dict:
        self._ensure_worlds_table()
        which = (payload.get("id") or payload.get("name") or "").strip()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM worlds WHERE id=? OR name=? ORDER BY updated_at DESC",
                (which, which)).fetchone()
        if not row:
            raise ValueError(f"No world called {which!r}. list_worlds has the names.")
        try:
            world = self._normalize_world(json.loads(row["world_json"] or "{}"))
        except Exception:
            world = self._blank_world(row["name"])
        return {"ok": True, "id": row["id"], "world": world}

    def delete_world(self, payload: dict) -> dict:
        self._ensure_worlds_table()
        with self._connect() as conn:
            conn.execute("DELETE FROM worlds WHERE id=?",
                         ((payload.get("id") or "").strip(),))
        return {"ok": True, "worlds": self.list_worlds()}

    # ------------------------------------------------------------------
    # The AI's door: ops applied to a world document
    # ------------------------------------------------------------------
    def apply_world_ops(self, payload: dict, apply: bool = True) -> dict:
        """Validate and (optionally) apply a db.world.ops.v1 document.

        The same routine serves the paste dialog's PREVIEW and its APPLY,
        and the plan runner's world step, so all three agree exactly.
        """
        doc = payload if payload.get("format") == "db.world.ops.v1" else None
        if doc is None:
            # Tolerate a bare ops list wrapped by a caller.
            if isinstance(payload.get("ops"), list) and payload.get("world"):
                doc = payload
        if doc is None:
            raise ValueError('World ops need {"format": "db.world.ops.v1", ...}')
        name = str(doc.get("world") or "").strip() or "untitled world"

        # Load or start the target world.
        existing = None
        try:
            existing = self.load_world({"name": name})
        except ValueError:
            pass
        world = self._normalize_world(
            (existing or {}).get("world") or self._blank_world(name))
        world["name"] = name
        wid = (existing or {}).get("id") or ""

        report = []
        changes = 0

        def _cell_from(step):
            b = step.get("block") or {}
            form = str(b.get("form") or step.get("form") or "cube").lower()
            if form not in WORLD_FORMS:
                raise ValueError(f"form '{form}' is not one of the Core 12: "
                                 + ", ".join(sorted(WORLD_FORMS)))
            mat = str(b.get("mat") or step.get("mat") or "stone").lower()
            if mat not in world["materials"]:
                # A new material name is not an error: it is a colour the AI
                # forgot to declare. Default it, and say so in the report.
                world["materials"][mat] = _clean_hex(b.get("color") or step.get("color"))
                report.append(f"material '{mat}' was not declared - added with a default colour")
            try:
                ori = int(b.get("ori", step.get("ori", 0)) or 0)
            except (TypeError, ValueError):
                ori = 0
            ori = max(0, min(WORLD_FORMS[form] - 1, ori))
            cell = {"form": form, "mat": mat, "ori": ori}
            # The block carries the texture it was PLACED with. A later
            # brush change never rewrites history.
            t = str(b.get("tex") or step.get("tex") or "").strip()[:48]
            if t:
                cell["tex"] = t
            return cell

        def _xyz(v, what="at"):
            if not (isinstance(v, list) and len(v) == 3):
                raise ValueError(f"{what} needs [x, y, z]")
            return [int(float(p)) for p in v]

        def _range(step):
            a = _xyz(step.get("from") or step.get("at"), "from")
            b = _xyz(step.get("to") or step.get("at"), "to")
            lo = [min(a[i], b[i]) for i in range(3)]
            hi = [max(a[i], b[i]) for i in range(3)]
            return lo, hi

        sx, sy, sz = world["size"]

        def _inside(p):
            return 0 <= p[0] < sx and 0 <= p[1] < sy and 0 <= p[2] < sz

        if isinstance(doc.get("size"), list) and len(doc["size"]) == 3:
            ns = [int(float(v)) for v in doc["size"]]
            world["size"] = [max(8, min(MAX_WORLD_XYX[0], ns[0])),
                             max(8, min(MAX_WORLD_XYX[1], ns[1])),
                             max(8, min(MAX_WORLD_XYX[2], ns[2]))]
            sx, sy, sz = world["size"]
            report.append(f"canvas set to {sx} x {sy} x {sz}")
        if isinstance(doc.get("sun"), dict):
            world["sun"].update({
                k: v for k, v in doc["sun"].items()
                if k in ("az", "el", "sky", "exposure")})
            report.append("sun settings updated")
        if isinstance(doc.get("materials"), dict):
            for k, v in doc["materials"].items():
                nm = str(k).strip().lower().replace(" ", "_")[:24]
                if nm:
                    world["materials"][nm] = _clean_hex(v if not isinstance(v, dict) else v.get("color"))
                    changes += 1
            report.append("materials declared")

        known_ids = set(self._project_index().keys())
        by_name = {str(p.get("name") or "").lower(): i
                   for i, p in (self._project_index() or {}).items()}
        placed = {(a["asset"], tuple(a["at"])): a for a in world["assets"]}
        # The transient cues this document fires (sfx/vfx/projectile/
        # camera). They ride the response, never the saved world.
        events = []

        for step in (doc.get("ops") or []):
            if not isinstance(step, dict):
                continue
            op = str(step.get("op") or "").strip().lower()
            try:
                if op in ("place", "set"):
                    p = _xyz(step.get("at"))
                    if not _inside(p):
                        raise ValueError(f"{p} is outside the {sx}x{sy}x{sz} canvas")
                    world["blocks"][_clean_key(*p)] = _cell_from(step)
                    changes += 1
                elif op in ("erase", "remove", "break"):
                    if step.get("from") or (step.get("at") and step.get("to")):
                        lo, hi = _range(step)
                        n = 0
                        for x in range(lo[0], hi[0] + 1):
                            for y in range(lo[1], hi[1] + 1):
                                for z in range(lo[2], hi[2] + 1):
                                    if world["blocks"].pop(_clean_key(x, y, z), None):
                                        n += 1
                        changes += n
                        report.append(f"erase {lo}..{hi}: {n} block(s)")
                    else:
                        p = _xyz(step.get("at"))
                        if world["blocks"].pop(_clean_key(*p), None):
                            changes += 1
                elif op == "paint":
                    # Paint is the EXPLICIT retroactive change: it rewrites
                    # the material and/or the texture of blocks that are
                    # already there. tex=null strips the texture back to
                    # the flat colour.
                    mat = str(step.get("mat") or "").lower()
                    if mat and mat not in world["materials"]:
                        world["materials"][mat] = _clean_hex(step.get("color"))
                    tex = str(step.get("tex") or "").strip()[:48]
                    strip = step.get("tex") is None and ("tex" in step)
                    targets = []
                    if step.get("from") or (step.get("at") and step.get("to")):
                        lo, hi = _range(step)
                        for x in range(lo[0], hi[0] + 1):
                            for y in range(lo[1], hi[1] + 1):
                                for z in range(lo[2], hi[2] + 1):
                                    targets.append(_clean_key(x, y, z))
                    elif step.get("group"):
                        g = world["groups"].get(str(step.get("group")).lower())
                        if not g:
                            raise ValueError(f"no group called {step.get('group')!r}")
                        bx = g["box"]
                        for x in range(bx[0], bx[3] + 1):
                            for y in range(bx[1], bx[4] + 1):
                                for z in range(bx[2], bx[5] + 1):
                                    targets.append(_clean_key(x, y, z))
                    else:
                        targets.append(_clean_key(*_xyz(step.get("at"))))
                    n = 0
                    for key in targets:
                        c = world["blocks"].get(key)
                        if not c:
                            continue
                        if mat:
                            c["mat"] = mat
                        if tex:
                            c["tex"] = tex
                        elif strip:
                            c.pop("tex", None)
                        n += 1
                    changes += n
                    report.append(f"paint: {n} block(s)"
                                  + (f" -> {mat}" if mat else "")
                                  + (f" + tex {tex}" if tex else ""))
                elif op == "fill":
                    lo, hi = _range(step)
                    if not (_inside(lo) and _inside(hi)):
                        raise ValueError(f"fill {lo}..{hi} runs outside the canvas")
                    vol = (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1)
                    if vol > MAX_WORLD_CELLS:
                        raise ValueError(f"fill of {vol} cells is over the "
                                         f"{MAX_WORLD_CELLS}-block ceiling; split it")
                    cell = _cell_from(step)
                    for x in range(lo[0], hi[0] + 1):
                        for y in range(lo[1], hi[1] + 1):
                            for z in range(lo[2], hi[2] + 1):
                                world["blocks"][_clean_key(x, y, z)] = dict(cell)
                    changes += vol
                    report.append(f"fill {lo}..{hi}: {vol} block(s)")
                elif op == "clear":
                    n = len(world["blocks"])
                    world["blocks"] = {}
                    changes += n
                    report.append(f"cleared {n} block(s)")
                elif op == "asset":
                    nm = str(step.get("name") or step.get("asset") or "").strip()
                    pid = step.get("id") if step.get("id") in known_ids else by_name.get(nm.lower())
                    if not pid:
                        raise ValueError(f"no asset called {nm!r} - use a name from the library")
                    at = _xyz(step.get("at") or [0, 0, 0])
                    entry = {"asset": pid,
                             "at": [float(at[0]), float(at[1]), float(at[2])],
                             "rotY": round(float(step.get("rotY") or 0), 1),
                             "scale": max(0.05, round(float(step.get("scale") or 1), 3))}
                    # anim: the clip the placed asset plays ("idle",
                    # "attack"...). animSpeed scales it.
                    anim = str(step.get("anim") or "").strip()[:48]
                    if anim:
                        entry["anim"] = anim
                    try:
                        spd = round(float(step.get("animSpeed") or 1), 2)
                        if 0.1 <= spd <= 4:
                            entry["animSpeed"] = spd
                    except (TypeError, ValueError):
                        pass
                    key = (pid, tuple(entry["at"]))
                    if key in placed:
                        placed[key].update(entry)
                    else:
                        placed[key] = entry
                    changes += 1
                    report.append(f"asset {nm} at {entry['at']}"
                                  + (f" playing {anim}" if anim else ""))
                elif op == "unasset":
                    nm = str(step.get("name") or step.get("asset") or "").strip()
                    pid = step.get("id") if step.get("id") in known_ids else by_name.get(nm.lower())
                    before = len(placed)
                    placed = {k: v for k, v in placed.items()
                              if k[0] != pid and str(v.get("asset")) != nm}
                    if len(placed) == before:
                        raise ValueError(f"no placed asset called {nm!r}")
                    changes += before - len(placed)
                elif op == "sun":
                    # The light rig as an op: mid-build lighting changes a
                    # scene the way a fill changes terrain. Same fields as
                    # the top-level sun object.
                    for k in ("az", "el", "sky", "exposure"):
                        if k in step:
                            try:
                                world["sun"][k] = float(step[k])
                            except (TypeError, ValueError):
                                raise ValueError(f"sun {k}={step[k]!r} is not a number")
                    changes += 1
                    report.append(f"sun -> az {world['sun']['az']}, el {world['sun']['el']},"
                                  f" sky {world['sun']['sky']}, exposure {world['sun']['exposure']}")
                elif op == "texture":
                    # The EXPLICIT material-wide bind: every block of that
                    # material (existing and future) wears the texture.
                    # This is the only retroactive texture change there is.
                    mat = str(step.get("mat") or "").lower()
                    if not mat:
                        raise ValueError("texture op needs mat=<material>")
                    t = str(step.get("tex") or step.get("name") or "").strip()[:48]
                    if not t:
                        world["tex"].pop(mat, None)
                        n = sum(1 for c in world["blocks"].values() if c.get("mat") == mat)
                        for c in world["blocks"].values():
                            if c.get("mat") == mat:
                                c.pop("tex", None)
                        report.append(f"texture off {mat} ({n} block(s) back to flat colour)")
                    else:
                        world["tex"][mat] = t
                        n = 0
                        for c in world["blocks"].values():
                            if c.get("mat") == mat:
                                c["tex"] = t
                                n += 1
                        report.append(f"texture {mat} wears {t} ({n} existing block(s) repainted)")
                    changes += 1
                elif op in ("group", "tag"):
                    nm = str(step.get("name") or "").strip().lower().replace(" ", "_")[:32]
                    if not nm:
                        raise ValueError("group needs a name")
                    lo, hi = _range(step)
                    if not (_inside(lo) and _inside(hi)):
                        raise ValueError(f"group {nm} {lo}..{hi} runs outside the canvas")
                    world["groups"][nm] = {"box": lo + hi}
                    changes += 1
                    report.append(f"group {nm} = {lo}..{hi}")
                elif op in ("ungroup", "untag"):
                    nm = str(step.get("name") or "").strip().lower()
                    if nm not in world["groups"]:
                        raise ValueError(f"no group called {nm!r}")
                    del world["groups"][nm]
                    world["anims"].pop(nm, None)
                    changes += 1
                    report.append(f"group {nm} removed")
                elif op in ("anim", "animate"):
                    # Give a group its motion (or take it off with
                    # kind=none). The recipe per kind is fixed; the numbers
                    # are the AI's to tune.
                    nm = str(step.get("group") or step.get("name") or "").strip().lower()
                    if nm not in world["groups"]:
                        raise ValueError(f"no group called {nm!r} - declare it with a group op first")
                    kind = str(step.get("kind") or "none").strip().lower()
                    if kind in ("none", "off", "stop"):
                        world["anims"].pop(nm, None)
                        report.append(f"anim off {nm}")
                        changes += 1
                        continue
                    if kind not in WORLD_ANIM_KINDS:
                        raise ValueError("kind is one of " + ", ".join(WORLD_ANIM_KINDS))
                    a = {"kind": kind}
                    for p, dflt in WORLD_ANIM_KINDS[kind].items():
                        try:
                            a[p] = round(max(0.0, float(step.get(p, dflt))), 3)
                        except (TypeError, ValueError):
                            a[p] = dflt
                    world["anims"][nm] = a
                    changes += 1
                    report.append(f"anim {nm}: {kind} amp {a['amp']} speed {a['speed']}")
                elif op in WORLD_EVENT_KINDS:
                    # The transient layer: cues the viewport plays once.
                    # Validated, echoed back in out["events"], never saved.
                    ev = {"type": op,
                          "name": str(step.get("name") or step.get("sfx")
                                      or step.get("fx") or "")[:48],
                          "at": _xyz(step.get("at") or [0, 0, 0])}
                    if step.get("dir"):
                        try:
                            ev["dir"] = [round(float(p), 3)
                                         for p in (step["dir"] if isinstance(step["dir"], list)
                                                   else [0, 0, 1])[:3]]
                        except (TypeError, ValueError):
                            ev["dir"] = [0, 0, 1]
                    for k in ("speed", "scale", "strength", "life", "to", "from"):
                        if k in step:
                            ev[k] = step[k]
                    events.append(ev)
                    report.append(f"{op} cue '{ev['name']}' at {ev['at']}")
                else:
                    raise ValueError(f"unknown world op '{op}' - place, erase, fill,"
                                     " paint, clear, asset, unasset, sun, texture,"
                                     " group, ungroup, anim, sfx, vfx, projectile,"
                                     " camera")
            except (TypeError, ValueError) as exc:
                report.append(f"SKIPPED {op or '?'}: {exc}")
        world["assets"] = list(placed.values())[:MAX_ASSETS]
        if len(world["blocks"]) > MAX_WORLD_CELLS:
            report.append(f"world clipped to {MAX_WORLD_CELLS} blocks")
        out = {"ok": True, "id": wid, "name": name, "world": world,
               "changes": changes, "report": report,
               "events": events,
               "worlds": self.list_worlds()}
        if apply:
            saved = self.save_world({"id": wid, "name": name, "world": world})
            out["id"] = saved["id"]
            out["worlds"] = saved["worlds"]
        return out
