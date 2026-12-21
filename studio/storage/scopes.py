"""StudioStorage: scoped configuration - project and folder level defaults.

Style locks already layer global -> project -> folder (artdir.py). This
module generalises the same idea to the settings that used to exist only
per asset, so an operator can say "every model in village/ binds #8A7A5A to
planks_worn and is authored as a block shape" once, at the folder, instead
of once per asset.

Scopes use the same vocabulary as locks:

    ""              every project (the studio default)
    "prj:<id>"      one project (a top-level workspace folder)
    "dir:<path>"    one folder and everything under it

Keys stored today:

    slot_bindings   {"#RRGGBB": "texture_name"} - merged with the asset's
                    own bindings, the asset winning per colour
    blockshape      {"on": true|false} - default block-shape mode for models
    target_size     "24" - the preferred voxel budget for new work

Asset-level values (asset meta) always override a scoped default; a folder
overrides its project; a project overrides the global default. Resolution
walks the same scopes_for_asset() chain the locks use, so the two systems
can never disagree about what covers an asset.
"""

import json
import re
import uuid

from studio.util import now_iso

from studio.scene_timeline import clean_timeline

SCOPE_KEYS = {
    "slot_bindings": {
        "kind": "object",
        "what": "colour -> texture bindings every model and prop in scope inherits",
    },
    "blockshape": {
        "kind": "object",
        "what": "default one-block-shape mode for models in scope",
    },
    "target_size": {
        "kind": "string",
        "what": "preferred voxel budget for new assets in scope",
    },
    # The animation lock: which clips every model/prop in scope must carry,
    # with a description of each. Stored like the other scoped settings and
    # layered the same way (folder beats project beats studio), so
    # "everything in mobs/ needs idle, walk, hit_react, stagger, death" is
    # said once at the folder instead of once per asset.
    "anim_lock": {
        "kind": "object",
        "what": "required animation clips (name + description each) for models in scope",
    },
    # The style BUDGET (complexity / detail / symmetry / proportions),
    # scoped. The style LOCK is art direction text; this is the shape
    # budget the shape controls set per asset. Scoped, a folder says
    # "everything here is cx 2, chunky" once, and a batch filed into it
    # follows the FOLDER's budget instead of whatever asset happened to
    # be open when the popup was filled - which was the wrong-style bug.
    "style": {
        "kind": "object",
        "what": "shape budget (complexity, detail, symmetry, proportions) for new assets in scope",
    },
    # THE MODEL GEOMETRY POLICY SCOPE (2026.12.6-4): "boxes" (the
    # STRATA default - rule strata.geometry.v1) or "any" (a genuinely
    # non-STRATA workflow where shaped primitives are allowed). Scoped so
    # one folder of non-STRATA models can opt out without opening the
    # whole studio, and layered exactly like the other locks.
    "model_geometry": {
        "kind": "string",
        "what": "model geometry policy in scope: boxes (STRATA default, rule strata.geometry.v1) or any (non-STRATA workflow)",
    },
    # THE TEXTURE SOURCING SCOPE (2026.12.15-3): "the ability to select a
    # scope in which which texture to select out of, from like which folder
    # to select the texture from, because the AI is going to go blindly
    # with all the textures in different locations." Which folder's
    # textures ride the prompts and the binding pickers for assets in
    # this scope - '' (or "all") is the whole workspace, a path is that
    # folder and everything under it. Imported PNGs belong to every
    # scope (they were added to the workspace, not filed in it), the
    # same rule usable_textures() already applies.
    "texture_scope": {
        "kind": "string",
        "what": "which folder's textures ride the prompts and binding pickers for assets in scope ('' = the whole workspace)",
    },
    # THE EXPORT FORMAT MAPPING (2026.12.4-10): which file each KIND of
    # asset becomes when exported - "the model leaves as .json and the
    # texture as .jpg". Scoped like everything else, so one folder can
    # ship .jpg textures while the rest of the studio ships .png, and a
    # resolution walks the same ladder the locks use.
    "export_formats": {
        "kind": "object",
        "what": "per-track export format mapping (model/prop/texture/structure/flora/sfx/vfx -> format)",
    },
    # (2026.12.16-7) THE SHAPE BUDGET, SCOPED AND DEEP-MERGED. The style
    # lock says what things should look like; this says the NUMBERS the
    # shape controls and the compile judge: default complexity (5 of 5
    # unless the folder clamps it), the part ceiling, watertightness.
    "shape_controls": {
        "kind": "object",
        "what": "shape budget for scope: default_complexity (default 5), max_complexity, max_parts, require_watertight, voxel_scale",
    },
    # (2026.12.16-7) THE REQUIRED-ANIMATION ALIAS: the anim_lock's clearer
    # name in the scope JSON - "required_animations" is what the folder
    # settings modal and the scope docs call it.
    "required_animations": {
        "kind": "object",
        "what": "required animation clips (name + description each) for models in scope (alias of anim_lock)",
    },
    # (2026.12.16-7) THE VFX POLICY: what effects in this part of the tree
    # must satisfy - required trigger prefixes (impact_*, step_*), the
    # palette effects may use, the particle ceiling, the default showcase
    # model for the folder.
    "vfx_policy": {
        "kind": "object",
        "what": "vfx rules for scope: description, required_triggers, palette_allow, max_particles_per_fx, default_showcase_model",
    },
    # (2026.12.16-7) THE SFX POLICY: the same contract for sound - required
    # cue prefixes, gain headroom, the impact duration ceiling.
    "sfx_policy": {
        "kind": "object",
        "what": "sfx rules for scope: description, required_cues, regular_gain_range, boom_max_gain, impact_max_dur",
    },
}

# The six real tracks and the formats each can honestly produce. The
# defaults mirror each track's natural interchange: box-built models have
# an engine .json (boxmodel), profile-built props are meshes (.glb),
# textures render (.png), sfx banks generate (.wav). A scope that sets
# nothing behaves exactly as the studio did before the mapping existed.
EXPORT_TRACK_DEFAULTS = {
    "model": "json", "prop": "glb", "texture": "png",
    "structure": "json", "flora": "json", "sfx": "wav", "vfx": "json",
}
EXPORT_TRACK_FORMATS = {
    # (2026.12.21-1) THE NEW COMMON FORMATS: ply/dae/usdz on every
    # geometry track (real files, generic writers on the same triangle
    # list the viewport renders), tga/bmp on the texture track. One list
    # here is the truth the settings page, the export menu and the plan
    # export op all speak.
    "model": ("json", "glb", "obj", "stl", "ply", "dae", "usdz", "dsl", "zip", "png", "jpg", "report"),
    "prop": ("json", "glb", "obj", "stl", "ply", "dae", "usdz", "dsl", "zip", "png", "jpg", "report"),
    "structure": ("json", "glb", "obj", "stl", "ply", "dae", "usdz", "dsl", "zip", "png", "report"),
    "flora": ("json", "glb", "obj", "stl", "ply", "dae", "usdz", "dsl", "zip", "png", "report"),
    "texture": ("png", "jpg", "tga", "bmp", "dsl", "zip", "report"),
    "sfx": ("wav", "zip", "dsl", "report"),
    "vfx": ("json", "zip", "dsl", "report"),
}


def _clean_model_geometry(value):
    """"boxes" | "any", nothing else. Everything a caller might paste -
    True, "box", "strict", a partial JSON - folds to the STRATA default
    ("boxes"), because the policy is the strict side and only an explicit
    "any" opens it."""
    v = str(value or "").strip().lower()
    return "any" if v == "any" else "boxes"


# (2026.12.16-7) PER-SLOT OBJECT BINDINGS. A binding value used to be a
# bare texture name; strata.slotmap.v2 and every binding door now accept
# an object that also says HOW the texture is projected onto the slot:
#
#   "#292F34": {"tex": "arc_blade_steel", "projection": "triplanar",
#               "scale": 1.0, "metallic": 0.8, "roughness": 0.35,
#               "emissive": 0.0}
#
# A plain string still works (it is {"tex": string}). These helpers are
# the ONE normalisation every reader goes through, so a half-remembered
# shape ("texture" instead of "tex", "plane" instead of "planar") folds
# to the canonical form instead of wedging the payload.
_SLOT_PROJECTIONS = ("triplanar", "box", "uv", "planar")
_SLOT_NUMS = {"scale": (0.05, 16.0), "metallic": (0.0, 1.0),
              "roughness": (0.0, 1.0), "emissive": (0.0, 4.0)}


def slot_binding_obj(v):
    """One binding value as the canonical object {tex, projection?, ...}."""
    if isinstance(v, dict):
        tex = str(v.get("tex") or v.get("texture") or v.get("name") or "").strip()
        out = {"tex": tex}
        p = str(v.get("projection") or "").strip().lower()
        if p in _SLOT_PROJECTIONS:
            out["projection"] = p
        for k, (lo, hi) in _SLOT_NUMS.items():
            if v.get(k) is None:
                continue
            try:
                out[k] = round(max(lo, min(hi, float(v.get(k)))), 4)
            except (TypeError, ValueError):
                pass
        return out
    return {"tex": str(v or "").strip()}


def slot_binding_name(v):
    """Just the texture name out of either binding shape."""
    return slot_binding_obj(v).get("tex") or ""


def slot_binding_plain(v):
    """Store form: the bare name when there is nothing more to say (the
    exact bytes every pre-object consumer wrote), the object when the
    slot carries projection/PBR overrides."""
    obj = slot_binding_obj(v)
    extras = {k: val for k, val in obj.items() if k != "tex"}
    return obj["tex"] if (not extras and isinstance(v, (str, int))) else obj


# (2026.12.16-7) THE SHAPE BUDGET'S OWN DEFAULTS - "Default complexity is
# 5 of 5 unless overridden by the active folder's scope". A folder that
# sets nothing inherits these; a folder that sets one field keeps the
# rest (deep merge per key, closest scope wins).
SHAPE_CONTROLS_DEFAULTS = {
    "default_complexity": 5, "max_complexity": 5, "max_parts": 96,
    "require_watertight": True, "voxel_scale": 16,
}


def _clean_shape_controls(value):
    """Normalise a scoped shape budget: only the known keys, only sane
    numbers. Nothing a caller might paste survives as a broken budget."""
    if not isinstance(value, dict):
        return None
    out = {}
    for k in ("default_complexity", "max_complexity"):
        if value.get(k) is not None:
            try:
                out[k] = max(1, min(5, int(value[k])))
            except (TypeError, ValueError):
                pass
    if value.get("max_parts") is not None:
        try:
            out["max_parts"] = max(1, min(4096, int(value["max_parts"])))
        except (TypeError, ValueError):
            pass
    if value.get("require_watertight") is not None:
        out["require_watertight"] = bool(value["require_watertight"])
    if value.get("voxel_scale") is not None:
        try:
            out["voxel_scale"] = max(1, min(64, int(value["voxel_scale"])))
        except (TypeError, ValueError):
            pass
    if value.get("description"):
        out["description"] = str(value["description"])[:600]
    return out or None


def _clean_hex_palette(v):
    """A list of #rrggbb strings, uppercased, deduped."""
    out = []
    for item in (v if isinstance(v, (list, tuple)) else [v]):
        m = re.match(r"^#?([0-9a-fA-F]{6})$", str(item or "").strip())
        if m and "#" + m.group(1).upper() not in out:
            out.append("#" + m.group(1).upper())
    return out


def _clean_vfx_policy(value):
    if not isinstance(value, dict):
        return None
    out = {}
    if value.get("description"):
        out["description"] = str(value["description"])[:900]
    if value.get("required_triggers") is not None:
        trig = [str(t).strip() for t in
                (value["required_triggers"] if isinstance(value["required_triggers"], (list, tuple))
                 else [value["required_triggers"]]) if str(t).strip()]
        out["required_triggers"] = trig
    if value.get("palette_allow") is not None:
        out["palette_allow"] = _clean_hex_palette(value["palette_allow"])
    if value.get("max_particles_per_fx") is not None:
        try:
            out["max_particles_per_fx"] = max(1, min(4096,
                int(value["max_particles_per_fx"])))
        except (TypeError, ValueError):
            pass
    if value.get("default_showcase_model"):
        out["default_showcase_model"] = str(value["default_showcase_model"])[:80]
    return out or None


def _clean_sfx_policy(value):
    if not isinstance(value, dict):
        return None
    out = {}
    if value.get("description"):
        out["description"] = str(value["description"])[:900]
    if value.get("required_cues") is not None:
        cues = [str(t).strip() for t in
                (value["required_cues"] if isinstance(value["required_cues"], (list, tuple))
                 else [value["required_cues"]]) if str(t).strip()]
        out["required_cues"] = cues
    if value.get("regular_gain_range") is not None:
        rng = value["regular_gain_range"]
        if isinstance(rng, (list, tuple)) and len(rng) == 2:
            try:
                out["regular_gain_range"] = [max(0.0, min(1.0, float(rng[0]))),
                                             max(0.0, min(1.0, float(rng[1])))]
            except (TypeError, ValueError):
                pass
    if value.get("boom_max_gain") is not None:
        try:
            out["boom_max_gain"] = max(0.0, min(1.0, float(value["boom_max_gain"])))
        except (TypeError, ValueError):
            pass
    if value.get("impact_max_dur") is not None:
        try:
            out["impact_max_dur"] = max(0.01, min(4.0, float(value["impact_max_dur"])))
        except (TypeError, ValueError):
            pass
    # (2026.12.18-2) the SFX showcase host, mirroring vfx_policy's field:
    # the default model every new bank in the scope is heard against.
    # Optional by design - a bank without a host plays standalone.
    if value.get("default_showcase_model"):
        out["default_showcase_model"] = str(value["default_showcase_model"])[:80]
    return out or None


def _clean_export_formats(value):
    """Normalise a scoped export mapping: only the six real tracks, only
    formats that track can actually export ("jpeg" folds to "jpg").
    Anything else a caller might paste - a runbook step, a partial JSON,
    a typo - is dropped rather than saved, so the export path can never
    be wedged by a mapping nobody can export."""
    if not isinstance(value, dict):
        return {}
    out = {}
    for track, allowed in EXPORT_TRACK_FORMATS.items():
        fmt = str(value.get(track) or "").strip().lower()
        if fmt == "jpeg":
            fmt = "jpg"
        if fmt and fmt in allowed:
            out[track] = fmt
    return out


def _clean_style_scope(value):
    """Normalise a scoped style budget to the four known keys.

    Anything a caller might paste - a full style dict from the sidebar,
    a runbook step, a partial JSON - is reduced to the keys the shape
    controls actually read, with sane types, so a saved budget never
    breaks the prompt builder.
    """
    if not isinstance(value, dict):
        return None
    out = {}
    try:
        cx = int(value.get("complexity", 3))
        if 1 <= cx <= 5:
            out["complexity"] = cx
    except (TypeError, ValueError):
        pass
    for k, allowed in (("detail", ("low", "medium", "high")),
                       ("symmetry", ("none", "x", "y", "xy")),
                       ("proportions", ("stubby", "even", "mixed", "lanky"))):
        v = str(value.get(k) or "").strip().lower()
        if v in allowed:
            out[k] = v
    return out or None


def _clean_anim_lock(value):
    """Normalise an animation lock: {clips: [{name, desc}], notes}.

    Accepts the loose shapes a pasted JSON or a runbook step might carry -
    a bare list of names, a list of dicts, name -> description pairs - so
    saving one never fails on shape.
    """
    if value is None:
        return {}
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except Exception:
            value = [c.strip() for c in value.split(",") if c.strip()]
    clips = []
    if isinstance(value, dict):
        raw = value.get("clips")
        notes = str(value.get("notes") or "").strip()
    elif isinstance(value, list):
        raw, notes = value, ""
    else:
        return {}
    if isinstance(raw, dict):
        raw = [{"name": k, "desc": v} for k, v in raw.items()]
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, str):
                name, desc = item.strip(), ""
            elif isinstance(item, dict):
                name = str(item.get("name") or item.get("clip") or "").strip()
                desc = str(item.get("desc") or item.get("description")
                           or item.get("note") or "").strip()
            else:
                continue
            if not name:
                continue
            clips.append({"name": name, "desc": desc})
    # Dedupe by name, keep order.
    seen, out = set(), []
    for c in clips:
        if c["name"].lower() in seen:
            continue
        seen.add(c["name"].lower())
        out.append(c)
    out = out[:24]
    if not out and not notes:
        return {}
    lock = {"clips": out}
    if notes:
        lock["notes"] = notes[:2000]
    return lock


class ScopeMixin:
    """Scoped configuration, layered like the style locks."""

    def _ensure_scope_table(self):
        with self._connect() as conn:
            conn.execute(
                "CREATE TABLE IF NOT EXISTS scope_settings ("
                " scope TEXT NOT NULL,"
                " key TEXT NOT NULL,"
                " value TEXT NOT NULL,"
                " updated_at TEXT,"
                " PRIMARY KEY (scope, key))")

    def list_scope_settings(self) -> list:
        try:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT * FROM scope_settings ORDER BY scope, key").fetchall()
            return [{"scope": r["scope"], "key": r["key"],
                     "value": _parse_value(r["value"]), "at": r["updated_at"]}
                    for r in rows]
        except Exception:
            return []

    def set_scope_setting(self, scope: str, key: str, value) -> dict:
        scope = (scope or "").strip()
        # "global" / "*" name the whole-studio scope, whose canonical id is
        # the empty string (the same id the style locks use).
        if scope in ("global", "*"):
            scope = ""
        if key not in SCOPE_KEYS:
            raise ValueError(f"{key!r} is not a scoped setting; the valid ones are: "
                             + ", ".join(sorted(SCOPE_KEYS)))
        if key == "slot_bindings":
            if not isinstance(value, dict):
                raise ValueError("slot_bindings must be an object of {\"#hex\": \"texture\"}")
            # (2026.12.16-7) values may be plain names OR rich objects
            # ({tex, projection, scale, metallic, roughness, emissive}) -
            # normalised to the canonical store form, tex-less dropped.
            value = {str(k).upper(): slot_binding_plain(v)
                     for k, v in value.items()
                     if slot_binding_name(v)}
        elif key == "blockshape":
            value = {"on": bool((value or {}).get("on", True))}
        elif key == "anim_lock":
            value = _clean_anim_lock(value)
        elif key == "export_formats":
            value = _clean_export_formats(value)
            if not value:
                # An empty mapping clears the scope's setting: the tracks
                # fall back to the broader scopes / the built-in defaults.
                with self._connect() as conn:
                    conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                                 (scope, key))
                return {"ok": True, "settings": self.list_scope_settings()}
        elif key == "style":
            value = _clean_style_scope(value)
            if value is None:
                # An empty or unusable budget clears the scope's setting
                # rather than saving a broken one.
                with self._connect() as conn:
                    conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                                 (scope, key))
                return {"ok": True, "settings": self.list_scope_settings()}
        elif key == "model_geometry":
            # "boxes" | "any" only; the strict side is the default so an
            # unusable value never opens a non-STRATA scope by accident.
            value = _clean_model_geometry(value)
        elif key == "shape_controls":
            # (2026.12.16-7) the scoped shape budget, deep-merged per key
            # up the ladder. An empty/unusable value clears the scope's
            # setting so the broader scope shows through.
            value = _clean_shape_controls(value)
            if value is None:
                with self._connect() as conn:
                    conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                                 (scope, key))
                return {"ok": True, "settings": self.list_scope_settings()}
        elif key == "vfx_policy":
            value = _clean_vfx_policy(value)
            if value is None:
                with self._connect() as conn:
                    conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                                 (scope, key))
                return {"ok": True, "settings": self.list_scope_settings()}
        elif key == "sfx_policy":
            value = _clean_sfx_policy(value)
            if value is None:
                with self._connect() as conn:
                    conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                                 (scope, key))
                return {"ok": True, "settings": self.list_scope_settings()}
        elif key == "required_animations":
            # the anim_lock's clear alias: same storage, same ladder.
            value = _clean_anim_lock(value)
        elif key == "texture_scope":
            # "" / "all" / "*" name the whole workspace; anything else must
            # be a real folder path (or a parent of one) - a scope pointing
            # at a folder that does not exist would silently offer NOTHING,
            # and silent approximation is a bug (rule 19). Refuse it loudly.
            # (2026.12.16-6) THE SCOPE MAY BE A LIST: one folder's textures
            # were never enough when a batch spans STRATA/Textures AND
            # STRATA/Armor/S2/Textures - a list pulls from all of them at
            # once. A bare string is still accepted (it becomes [string]),
            # so every existing setting reads exactly as before.
            raw_list = value if isinstance(value, list) else [value]
            cleaned = []
            for item in raw_list:
                v = str(item or "").strip().strip("/")
                if v.lower() in ("", "all", "*"):
                    continue                     # the whole workspace - no entry
                known = set(self.list_folders())
                try:
                    known |= {t.get("folder") or "" for t in self.list_textures()}
                except Exception:
                    pass
                known.discard("")
                ok = v in known or any(
                    f == v or f.startswith(v + "/") for f in known)
                if not ok:
                    raise ValueError(
                        f"texture_scope entry {v!r} is not a folder in this "
                        "workspace (or a parent of one). Use one of: "
                        + ", ".join(sorted(known)[:24])
                        + (" ..." if len(known) > 24 else "")
                        + " - or '' for the whole workspace.")
                if v not in cleaned:
                    cleaned.append(v)
            value = cleaned
        else:
            value = str(value or "").strip()
        # (2026.12.17-1) THE ACTION LEDGER: every scoped-setting change is
        # captured, documented and reversible - the previous value (or its
        # absence) rides the undo op, so Ctrl+Z puts the scope ladder back.
        try:
            with self._connect() as conn:
                prev_row = conn.execute(
                    "SELECT value FROM scope_settings WHERE scope=? AND key=?",
                    (scope, key)).fetchone()
            prev = json.loads(prev_row["value"]) if prev_row else None
        except Exception:
            prev = None
        with self._connect() as conn:
            if value or value is False or value == {}:
                conn.execute(
                    "INSERT INTO scope_settings (scope, key, value, updated_at)"
                    " VALUES (?,?,?,?) ON CONFLICT(scope, key) DO UPDATE SET"
                    " value=excluded.value, updated_at=excluded.updated_at",
                    (scope, key, json.dumps(value), now_iso()))
            else:
                conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                             (scope, key))
        self.record_action(
            "binding.scope" if key == "slot_bindings" else "scope",
            f"scope {scope or 'studio'}: {key}" +
            (" cleared" if not (value or value is False or value == {}) else " set"),
            undo={"op": "set_scope_setting", "scope": scope, "key": key,
                  **({"value": prev} if prev is not None else {})},
            redo={"op": "set_scope_setting", "scope": scope, "key": key,
                  "value": value if (value or value is False or value == {}) else ""},
            meta={"scope": scope, "key": key, "from": prev, "to": value})
        return {"ok": True, "settings": self.list_scope_settings()}

    def clear_scope_setting(self, scope: str, key: str) -> dict:
        scope = (scope or "").strip()
        # (2026.12.17-1) reversible: the cleared value rides the undo op.
        try:
            with self._connect() as conn:
                prev_row = conn.execute(
                    "SELECT value FROM scope_settings WHERE scope=? AND key=?",
                    (scope, key)).fetchone()
            prev = json.loads(prev_row["value"]) if prev_row else None
        except Exception:
            prev = None
        with self._connect() as conn:
            conn.execute("DELETE FROM scope_settings WHERE scope=? AND key=?",
                         (scope, key))
        if prev is not None:
            self.record_action(
                "scope", f"scope {scope or 'studio'}: {key} cleared",
                undo={"op": "set_scope_setting", "scope": scope, "key": key,
                      "value": prev},
                redo={"op": "set_scope_setting", "scope": scope, "key": key,
                      "value": ""},
                meta={"scope": scope, "key": key, "from": prev, "to": None})
        return {"ok": True, "settings": self.list_scope_settings()}

    # ---- resolution -----------------------------------------------------

    def _scope_rows(self) -> dict:
        """{scope: {key: value}} from the table."""
        out = {}
        for row in self.list_scope_settings():
            out.setdefault(row["scope"], {})[row["key"]] = row["value"]
        return out

    def resolved_settings(self, project_id: str) -> dict:
        """Every scoped key as it applies to one asset, with provenance.

        The value an asset actually sees is the most specific one set on the
        chain that covers it; the response says which scope that was, so the
        UI can show 'inherited from folder village/' instead of a bare value.
        """
        rows = self._scope_rows()
        chain = self.scopes_for_asset(project_id)     # general -> specific
        out = {}
        for key in SCOPE_KEYS:
            hit = None
            for sc in chain:
                v = rows.get(sc, {}).get(key)
                if v is not None and v != {} and v != "":
                    hit = (sc, v)
            if hit:
                out[key] = {"value": hit[1], "from": hit[0],
                            "fromLabel": self.lock_label(hit[0])}
            else:
                out[key] = {"value": None, "from": None, "fromLabel": ""}
        # The animation requirement can also be set on ONE asset (the
        # customize JSON's assets target); it is the innermost scope of
        # all, so show it as what this asset actually sees.
        if project_id:
            own = self.get_meta(project_id, "anim_lock") or {}
            if isinstance(own, dict) and own.get("clips"):
                out["anim_lock"] = {"value": own, "from": "asset",
                                    "fromLabel": "this asset"}
        return out

    def defaults_chain_for_folder(self, folder: str) -> dict:
        """The whole inheritance ladder, per key, for a FOLDER.

        The identity card of a folder shows not just "what applies" but HOW:
        for every scoped key, the line of levels from the studio down to
        this folder, which of them set the key, and which one wins (the
        innermost). This is the "how inner folders override outer ones"
        answer, as data.
        """
        rows = self._scope_rows()
        chain = self.scopes_for_folder(folder or "")
        out = {}
        for key in SCOPE_KEYS:
            ladder, winner = [], None
            for sc in chain:
                v = rows.get(sc, {}).get(key)
                has = v is not None and v != {} and v != ""
                ladder.append({"scope": sc, "label": self.lock_label(sc),
                               "set": has, "value": v if has else None})
                if has:
                    winner = sc
            out[key] = {"ladder": ladder,
                        "winner": winner,
                        "winnerLabel": self.lock_label(winner) if winner else "",
                        "value": next((r["value"] for r in ladder if r["scope"] == winner), None)
                        if winner else None}
        return out

    def style_chain_for_folder(self, folder: str) -> dict:
        """The style BUDGET ladder for a folder: which level sets a budget,
        which one wins, and the resolved budget itself (or None).

        The batch popup asks this for the DESTINATION folder, so the shape
        budget a batch follows is the folder's own - not the budget of
        whatever asset happened to be open. That was the "wrong style
        applied to my batch" bug: the lock was already folder-resolved but
        the budget silently followed the sidebar.
        """
        try:
            chain = self.defaults_chain_for_folder(folder).get("style") or {}
        except Exception:
            chain = {}
        return chain

    def resolved_style_for_folder(self, folder: str) -> dict:
        """The style budget a NEW asset filed into this folder would get.

        Returns {} when no level sets one - the caller falls back to its
        own default, never to another asset's budget.
        """
        v = self.style_chain_for_folder(folder).get("value")
        return dict(v) if isinstance(v, dict) and v else {}

    # (2026.12.16-7) THE CLOSEST-SCOPE DEEP MERGE for the new policy keys.
    # A setting defined on STRATA/MOBS/S0 overrides STRATA/MOBS for THE
    # KEYS IT NAMES; unspecified keys inherit cleanly - so a folder that
    # only clamps max_particles_per_fx keeps the palette its parent set.
    def _deep_merged_for_folder(self, folder: str, key: str) -> dict:
        rows = self._scope_rows()
        merged = {}
        for sc in self.scopes_for_folder(folder or ""):
            v = rows.get(sc, {}).get(key)
            if isinstance(v, dict):
                merged.update(v)
        return merged

    def shape_controls_for_folder(self, folder: str) -> dict:
        """The shape budget assets in this folder are judged by: the
        studio defaults (complexity 5, 96 parts, watertight) overridden
        per key by every scope up the folder's ladder."""
        out = dict(SHAPE_CONTROLS_DEFAULTS)
        out.update(self._deep_merged_for_folder(folder, "shape_controls"))
        return out

    def resolved_shape_controls(self, project_id: str) -> dict:
        try:
            folder = (self.get_bootstrap_state()["projects"]
                      .get(project_id, {}) or {}).get("folder") or ""
        except Exception:
            folder = ""
        return self.shape_controls_for_folder(folder)

    def vfx_policy_for_folder(self, folder: str) -> dict:
        return self._deep_merged_for_folder(folder, "vfx_policy")

    def sfx_policy_for_folder(self, folder: str) -> dict:
        return self._deep_merged_for_folder(folder, "sfx_policy")

    def resolved_export_formats(self, project_id: str) -> dict:
        """The export mapping one ASSET actually exports with, per track.

        Layered like everything else: the innermost scope that sets a
        track's format wins FOR THAT TRACK, so a folder can say "textures
        leave here as .jpg" without restating what models become.
        Tracks nothing sets keep the studio's own defaults.
        """
        rows = self._scope_rows()
        merged = dict(EXPORT_TRACK_DEFAULTS)
        for sc in self.scopes_for_asset(project_id):      # general -> specific
            v = rows.get(sc, {}).get("export_formats")
            if isinstance(v, dict):
                for track, fmt in v.items():
                    if track in EXPORT_TRACK_DEFAULTS and fmt:
                        merged[track] = fmt
        return merged

    def export_formats_for_folder(self, folder: str) -> dict:
        """The same merge for a FOLDER - the mapping a bulk export of a
        folder's contents resolves, before any single asset is named."""
        rows = self._scope_rows()
        merged = dict(EXPORT_TRACK_DEFAULTS)
        for sc in self.scopes_for_folder(folder or ""):
            v = rows.get(sc, {}).get("export_formats")
            if isinstance(v, dict):
                for track, fmt in v.items():
                    if track in EXPORT_TRACK_DEFAULTS and fmt:
                        merged[track] = fmt
        return merged

    def resolved_slot_bindings(self, project_id: str) -> dict:
        """Scoped bindings merged under the asset's own, per colour.

        The asset's own meta is the last word for a colour it names itself;
        colours it says nothing about fall through to the folder, then the
        project, then the studio default.
        """
        merged = {}
        rows = self._scope_rows()
        for sc in self.scopes_for_asset(project_id):
            for hx, name in (rows.get(sc, {}).get("slot_bindings") or {}).items():
                merged[str(hx).upper()] = name
        own = self.get_meta(project_id, "slot_bindings") or {}
        for hx, name in own.items():
            merged[str(hx).upper()] = name
        return merged

    def resolved_blockshape(self, project_id: str) -> bool:
        own = self.get_meta(project_id, "block_shape") or {}
        if "on" in own:
            return bool(own.get("on"))
        rows = self._scope_rows()
        for sc in reversed(self.scopes_for_asset(project_id)):
            v = rows.get(sc, {}).get("blockshape")
            if isinstance(v, dict) and "on" in v:
                return bool(v.get("on"))
        return False

    def resolved_target_size(self, project_id: str) -> str:
        own = (self.get_meta(project_id, "target_size") or "").strip() if \
            isinstance(self.get_meta(project_id, "target_size"), str) else ""
        if own:
            return own
        rows = self._scope_rows()
        for sc in reversed(self.scopes_for_asset(project_id)):
            v = rows.get(sc, {}).get("target_size")
            if isinstance(v, str) and v.strip():
                return v.strip()
        return ""

    def resolved_model_geometry(self, project_id: str) -> dict:
        """{mode: boxes|any, fromLabel: where the answer came from}.

        The box-only policy is the studio default; only an explicit
        "any" at some scope opens it, so the default answer for an
        unknown asset is the strict one. Walks the same chain every
        other scoped setting walks - the asset's own meta is the
        innermost scope, then the folder ladder, then the studio."""
        rows = self._scope_rows()
        for sc in reversed(self.scopes_for_asset(project_id)):
            v = rows.get(sc, {}).get("model_geometry")
            if isinstance(v, str) and v.strip():
                return {"mode": _clean_model_geometry(v),
                        "fromLabel": self.lock_label(sc)}
        return {"mode": "boxes", "fromLabel": "studio default"}

    def model_geometry_for_folder(self, folder: str) -> dict:
        """The same resolution for a FOLDER - the policy a brand-new
        asset filed there will compile under, before it exists."""
        rows = self._scope_rows()
        for sc in reversed(self.scopes_for_folder(folder or "")):
            v = rows.get(sc, {}).get("model_geometry")
            if isinstance(v, str) and v.strip():
                return {"mode": _clean_model_geometry(v),
                        "fromLabel": self.lock_label(sc)}
        return {"mode": "boxes", "fromLabel": "studio default"}

    def resolved_anim_lock(self, project_id: str) -> dict:
        """The animation lock that covers one asset, most specific wins.

        Returns {"clips": [{name, desc}], "notes": str, "from": scope,
        "fromLabel": str} or {"clips": []} when nothing is locked.

        (2026.12.6-2) THE ASSET'S OWN REQUIREMENT WINS. The customize JSON
        can set an animation requirement on individual selected models,
        not just folders; that per-asset lock lives in asset_meta and is
        the innermost scope of all - "these three rigs need idle, walk
        and hit_react, the folder's longer set is not for them".
        """
        own = self.get_meta(project_id, "anim_lock") or {}
        if isinstance(own, dict) and own.get("clips"):
            return {"clips": own["clips"],
                    "notes": own.get("notes") or "",
                    "from": "asset", "fromLabel": "this asset"}
        rows = self._scope_rows()
        chain = self.scopes_for_asset(project_id)      # general -> specific
        for sc in reversed(chain):
            v = rows.get(sc, {}).get("anim_lock")
            if isinstance(v, dict) and v.get("clips"):
                return {"clips": v["clips"],
                        "notes": v.get("notes") or "",
                        "from": sc,
                        "fromLabel": self.lock_label(sc)}
        return {"clips": [], "notes": "", "from": None, "fromLabel": ""}

    def anim_lock_for_folder(self, folder: str) -> dict:
        """The animation lock that covers a FOLDER (for assets not yet made).

        Walks the same chain the per-asset resolution would: the studio-wide
        lock, then each directory from the root down to the folder itself.
        The most specific one wins, so a sub-folder can demand a longer clip
        set than its parent without restating the shared clips.
        """
        rows = self._scope_rows()
        folder = (folder or "").strip().strip("/")
        chain = [""]
        acc = []
        for seg in [s for s in folder.split("/") if s.strip()]:
            acc.append(seg)
            chain.append("dir:" + "/".join(acc))
        for sc in reversed(chain):
            v = rows.get(sc, {}).get("anim_lock")
            if isinstance(v, dict) and v.get("clips"):
                return {"clips": v["clips"],
                        "notes": v.get("notes") or "",
                        "from": sc,
                        "fromLabel": self.lock_label(sc)}
        return {"clips": [], "notes": "", "from": None, "fromLabel": ""}


def _parse_value(raw):
    try:
        return json.loads(raw)
    except Exception:
        return raw


class SceneMixin:
    """Saved scenes: several assets placed on one stage.

    A scene is a list of placements - which asset, which revision (the head
    by default), where it stands, how it is turned and scaled. The geometry
    itself is always compiled from the live source, so a scene never freezes
    an asset: improve the model and every scene that holds it improves too.
    """

    def list_scenes(self) -> list:
        self._ensure_scene_cols()
        try:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM scenes ORDER BY updated_at DESC").fetchall()
            return [{"id": r["id"], "name": r["name"],
                     "items": json.loads(r["items_json"] or "[]"),
                     "timeline": json.loads(self._scene_timeline_of(r)),
                     "at": r["updated_at"]} for r in rows]
        except Exception:
            return []

    def _ensure_scene_cols(self):
        """The timeline columns arrived after the first scenes did; add
        them in place so an old library keeps every scene it saved."""
        if getattr(self, "_scene_cols_ok", False):
            return
        try:
            with self._connect() as conn:
                cols = {r[1] for r in conn.execute("PRAGMA table_info(scenes)")}
                if "timeline_json" not in cols:
                    conn.execute("ALTER TABLE scenes ADD COLUMN timeline_json TEXT DEFAULT '[]'")
        except Exception:
            pass
        self._scene_cols_ok = True

    @staticmethod
    def _scene_timeline_of(row) -> str:
        try:
            return row["timeline_json"] or "[]"
        except (IndexError, KeyError):
            return "[]"

    def save_scene(self, payload: dict) -> dict:
        import uuid as _uuid
        self._ensure_scene_cols()
        sid = (payload.get("id") or "").strip() or "sc_" + _uuid.uuid4().hex[:8]
        name = (payload.get("name") or "").strip() or "untitled scene"
        items = payload.get("items")
        if not isinstance(items, list):
            raise ValueError("A scene needs items: a list of placements.")
        clean = []
        for it in items[:80]:
            if not isinstance(it, dict):
                continue
            pid = str(it.get("asset") or "").strip()
            if not pid or pid not in self._project_index():
                continue
            pos = it.get("pos") if isinstance(it.get("pos"), list) and len(it.get("pos")) == 3 else [0, 0, 0]
            entry = {
                "asset": pid,
                "commit": str(it.get("commit") or ""),
                "pos": [round(float(pos[0]), 2), round(float(pos[1]), 2), round(float(pos[2]), 2)],
                "rotY": round(float(it.get("rotY") or 0), 1),
                "scale": max(0.05, round(float(it.get("scale") or 1), 3)),
            }
            # THE ROLE: the actor name the timeline addresses. Auto-named
            # from the asset when absent, so a timeline can always name it.
            role = str(it.get("role") or "").strip().lower().replace(" ", "_")[:32]
            entry["role"] = role
            clean.append(entry)
        timeline = clean_timeline(payload.get("timeline"),
                                   [e["role"] for e in clean])
        # (2026.12.17-1) reversible: the scene's previous row (or its
        # absence) rides the undo op.
        prev_row = self.capture_row("scenes", "id", sid)
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO scenes (id, name, items_json, timeline_json, updated_at) VALUES (?,?,?,?,?)"
                " ON CONFLICT(id) DO UPDATE SET name=excluded.name,"
                " items_json=excluded.items_json,"
                " timeline_json=excluded.timeline_json, updated_at=excluded.updated_at",
                (sid, name, json.dumps(clean), json.dumps(timeline), now_iso()))
        self.record_action(
            "scene", f"scene '{name}' saved ({len(clean)} placement(s))",
            undo=self.restore_row_op("scenes", prev_row)
                if prev_row else self.delete_row_op("scenes", "id", sid),
            redo={"op": "restore_row", "table": "scenes",
                  "row": {"id": sid, "name": name,
                          "items_json": json.dumps(clean),
                          "timeline_json": json.dumps(timeline),
                          "updated_at": now_iso()}},
            meta={"scene": sid, "name": name, "placements": len(clean)})
        return {"ok": True, "id": sid, "timeline": timeline,
                "scenes": self.list_scenes()}

    def delete_scene(self, payload: dict) -> dict:
        sid = (payload.get("id") or "").strip()
        prev_row = self.capture_row("scenes", "id", sid)   # (2026.12.17-1)
        with self._connect() as conn:
            conn.execute("DELETE FROM scenes WHERE id=?", (sid,))
        self.record_action(
            "scene", f"scene '{(prev_row.get('name') or sid)}' deleted",
            undo=self.restore_row_op("scenes", prev_row) if prev_row else None,
            redo=self.delete_row_op("scenes", "id", sid),
            reversible_note="" if prev_row else "scene not found - nothing to undo",
            meta={"scene": sid})
        return {"ok": True, "scenes": self.list_scenes()}
