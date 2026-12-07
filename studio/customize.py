"""BATCH CUSTOMIZE - one AI-authored JSON for every configuration surface.

"I NEED SO THAT the prompt for the ai to generate the json... not only is
able to be applied to the folder and shit, and not exclusive to the
animation but also like the art style color pallets and much more, but
also to the model that they selected. so full customization batch on
those."

The studio had a dozen customization doors, one per surface: the folder's
animation lock lived behind the LOCKS page, its texture bindings behind
the slotmap JSON, its export formats behind the settings page, the track
behind right-click. Each door taught its own protocol, so asking an AI to
"set up this folder for me" meant pasting five different prompts and
hoping they agreed.

This module is ONE door. The AI authors a single strata.customize.v1
object; it previews against the real library (what will change, on what,
from where) and applies through the SAME storage methods the individual
doors use - no parallel write path to drift out of truth:

  {
    "format": "strata.customize.v1",
    "target": { "folder": "STRATA/mobs" }        # a scope...
                 ...or { "assets": ["guard_drone"] }   # or models
    "customize": {
      "style":      { "lock": "ashen foundry...",
                      "palette": ["#3a3f45", "#b45309"],
                      "complexity": 3, "detail": "medium",
                      "symmetry": "none", "proportions": "mixed" },
      "animation":  { "clips": [ {"name": "idle", "desc": "..."} ] },
      "textures":   { "#8A7A5A": "planks_worn" },
      "blockshape": { "on": true },
      "target_size": "32",
      "export_formats": { "model": "json" },
      "track": "model",            # assets only
      "folder": "STRATA/mobs",    # assets only: move them
      "rename": { "find": "foe", "replace": "guard" }
    },
    "why": "one line the preview shows the operator"
  }
"""

from __future__ import annotations

import json
import re

# The sections of "customize" and whether they may target a scope
# (folder / studio) or individual assets. The preview refuses a section on
# the wrong target with the reason, rather than silently dropping it.
SCOPE_SECTIONS = ("style", "animation", "textures", "blockshape",
                  "target_size", "export_formats", "modelGeometry")
ASSET_SECTIONS = ("track", "folder", "rename", "textures", "blockshape",
                  "target_size", "animation")

STYLE_BUDGET_KEYS = ("complexity", "detail", "symmetry", "proportions")
_HEX_RE = re.compile(r"^#?[0-9a-fA-F]{6}$")


# ---------------------------------------------------------------- helpers

def _norm_hex(h: str) -> str:
    s = str(h or "").strip()
    return ("#" + s.lstrip("#")).upper() if _HEX_RE.match(s) else ""


def _resolve_assets(storage, names) -> tuple:
    """names -> (projects, missing). Accepts ids or display names."""
    by_id = storage.get_bootstrap_state().get("projects") or {}
    by_name = {p.get("name", "").lower(): p for p in by_id.values()}
    out, missing = [], []
    for raw in names or []:
        key = str(raw).strip()
        p = by_id.get(key) or by_name.get(key.lower())
        (out.append(p) if p else missing.append(key))
    return out, missing


def _slots_of(storage, pid) -> list:
    """The asset's real colour slots, so textures preview against them."""
    try:
        p = (storage.get_bootstrap_state().get("projects") or {}).get(pid) or {}
        commit = storage._commit_row(pid, p.get("headCommitId"))
        from studio.compile_bridge import compile_source
        doc = compile_source(commit["dsl"]).doc
    except Exception:
        return []
    out = []
    if doc is not None:
        for box in getattr(doc, "boxes", []) or []:
            c = _norm_hex(getattr(box, "color", "") or "")
            if c and c not in out:
                out.append(c)
        for pr in getattr(doc, "prims", []) or []:
            c = _norm_hex(getattr(pr, "color", "") or "")
            if c and c not in out:
                out.append(c)
        for h in (getattr(doc, "colors", None) or {}):
            c = _norm_hex(h)
            if c and c not in out:
                out.append(c)
    return out


# ---------------------------------------------------------------- prompt

def build_customize_prompt(storage, payload: dict) -> dict:
    """The prompt that asks an AI for a strata.customize.v1 object.

    It carries the REAL current state - the target's assets, their tracks,
    their colour slots, the texture library, the folder tree, and every
    scoped setting with its current value and provenance - so the answer
    is a diff against the world as it is, not a guess at it.
    """
    folder = str(payload.get("folder") or "").strip().strip("/")
    assets = [str(a) for a in (payload.get("assets") or [])]
    task = str(payload.get("task") or "").strip()

    projects = storage.get_bootstrap_state().get("projects") or {}
    picked, missing = _resolve_assets(storage, assets)
    if missing:
        raise ValueError("Unknown asset(s): " + ", ".join(missing))

    textures = sorted({t.get("name") for t in storage.list_textures()
                       if t.get("name")})
    folders = storage.list_folders()

    P = []
    P.append("You are configuring DESIGNBRIDGE STUDIO. You answer with ONE")
    P.append("JSON object - nothing else - and the studio validates it")
    P.append("against the real library, shows the operator a preview of")
    P.append("every change, and only then applies it. Never invent names.")
    P.append("")
    if task:
        P.append("THE TASK")
        P.append("  " + task.strip())
        P.append("")
    P.append("THE JSON - strata.customize.v1")
    P.append("  {")
    P.append('   "format": "strata.customize.v1",')
    if folder or not picked:
        P.append('   "target": { "folder": '
                 + json.dumps(folder or "") + ' },   # "" = the whole studio')
        P.append("        # everything NEW filed into the folder inherits")
        P.append("        # these defaults, and so does every asset in it.")
    if picked:
        P.append('   "target": { "assets": ['
                 + ", ".join(json.dumps(p["name"]) for p in picked) + "] },")
        P.append("        # these exact models, by name.")
    P.append('   "customize": { ...only the sections you want to change... },')
    P.append('   "why": "one line the operator reads in the preview"')
    P.append("  }")
    P.append("")
    P.append("THE SECTIONS (omit any you do not change)")
    P.append('  style       { "lock": "art direction text...",')
    P.append('                 "palette": ["#rrggbb", ...],')
    P.append('                 "complexity": 1-5, "detail": "low|medium|high",')
    P.append('                 "symmetry": "none|mirror|radial",')
    P.append('                 "proportions": "chunky|even|mixed|slender" }')
    P.append("              The lock text is stated on EVERY later prompt;")
    P.append("              the palette is offered as named colours. FOLDER")
    P.append("              TARGET ONLY - art direction is shared, apply it")
    P.append("              to the folder the models live in.")
    P.append('  animation   { "clips": [ {"name": "idle", "desc": "what the')
    P.append('                 clip shows, in motion terms"} ] }')
    P.append("              The clips every model must ARRIVE WITH; the clip")
    P.append("              descriptions are the spec each is built against.")
    P.append("              FOLDER target sets the lock; ASSETS target sets")
    P.append("              each selected model's own requirement.")
    P.append('  textures    { "#RRGGBB": "texture_name" }')
    P.append("              Binds a colour slot to a texture. FOLDER target")
    P.append("              is the default every asset inherits; ASSETS")
    P.append("              target is each model's own binding.")
    P.append('  blockshape  { "on": true }   - author the model as a one-')
    P.append("              block silhouette")
    P.append('  modelGeometry "boxes" | "any"   - the STRATA box-only rule')
    P.append("              (strata.geometry.v1) for this scope. boxes is")
    P.append("              the default; any is the explicit opening for a")
    P.append("              genuinely non-STRATA scope (shaped primitives")
    P.append("              compile again). FOLDER/STUDIO target only.")
    P.append('  target_size "32"             - the preferred voxel budget')
    P.append('  export_formats { "model": "json", "texture": "png" }')
    P.append("              Which file each KIND of asset becomes.")
    P.append("              kinds: model, prop, texture, structure, flora,")
    P.append("              sfx, vfx; formats: json, glb, obj, stl, png,")
    P.append("              jpg, wav, zip, dsl, report.")
    P.append("  track       " + json.dumps("model") + "   ASSETS ONLY -")
    P.append("              model, prop, texture, structure, flora, sfx, vfx")
    P.append("              or auto.")
    P.append('  folder      "STRATA/mobs"   ASSETS ONLY - move them there.')
    P.append('  rename      { "find": "foe", "replace": "guard" }  ASSETS')
    P.append("              ONLY - a find/replace on the asset name.")
    P.append("  RULES: unknown keys are refused in the preview, not dropped")
    P.append("  silently. A texture must exist by its real name. A colour is")
    P.append("  #RRGGBB. Nothing else rides in the object.")
    P.append("")
    if picked:
        P.append("THE ASSETS YOU ARE CONFIGURING")
        for p in picked:
            slots = _slots_of(storage, p["id"])
            P.append(f'  {p["name"]}  [{p.get("track")}]'
                     + (f'  in {p.get("folder")}/' if p.get("folder") else ""))
            if slots:
                P.append("     colours: " + " ".join(slots))
    elif folder:
        here = [p for p in projects.values()
                if (p.get("folder") or "") == folder]
        P.append("THE FOLDER YOU ARE CONFIGURING")
        P.append(f"  {folder}/" if folder else "  (the whole studio)")
        P.append(f"  assets directly inside: {len(here)}")
        for p in here[:6]:
            slots = _slots_of(storage, p["id"])
            if slots:
                P.append(f'     {p["name"]} colours: ' + " ".join(slots))
    P.append("")
    P.append("THE TEXTURES THAT EXIST (bind only these)")
    P.append("  " + (", ".join(textures[:60])
             + (" ..." if len(textures) > 60 else "") if textures
                else "(none imported yet)"))
    P.append("")
    P.append("THE FOLDERS THAT EXIST (move only into these, or name a new one)")
    P.append("  " + (", ".join(folders[:40]) if folders else "(none yet)"))
    P.append("")
    # the current scoped state, so the answer is a real diff
    P.append("WHAT IS ALREADY IN FORCE at this target")
    scope = ("dir:" + folder) if folder else ""
    try:
        cur = storage.resolved_settings(
            (picked[0]["id"] if picked else "")) if picked else None
    except Exception:
        cur = None
    if cur:
        for key in ("style", "anim_lock", "slot_bindings", "blockshape",
                    "target_size", "export_formats", "model_geometry"):
            v = (cur.get(key) or {}).get("value")
            if v not in (None, "", {}, []):
                src = (cur.get(key) or {}).get("fromLabel") or "?"
                P.append(f"  {key}: {json.dumps(v)[:160]}   (from {src})")
    try:
        locks = {l["scope"]: l for l in storage.list_locks()}
        if scope and scope in locks:
            P.append("  style lock: " + locks[scope]["body"][:160].replace("\n", " "))
        elif "" in locks:
            P.append("  style lock (studio): "
                     + locks[""]["body"][:160].replace("\n", " "))
    except Exception:
        pass
    P.append("")
    P.append("OUTPUT: ONE fenced JSON block, the object above, no prose.")

    text = "\n".join(P)
    return {"ok": True, "format": "strata.customize.v1", "prompt": text,
            "length": len(text)}


# ---------------------------------------------------------------- preview

def _clean_budget(style: dict) -> dict:
    out = {}
    for k in STYLE_BUDGET_KEYS:
        if k in (style or {}):
            out[k] = style[k]
    return out


def preview_customize(storage, payload: dict) -> dict:
    """Validate a customize object against the real library and say what
    it would change - per section, per target, with the from-where the
    value is replacing. Nothing is written."""
    obj = payload if isinstance(payload, dict) else {}
    if str(obj.get("format") or "") != "strata.customize.v1":
        raise ValueError('the object needs "format": "strata.customize.v1"')
    target = obj.get("target") or {}
    cust = obj.get("customize") or {}
    if not isinstance(cust, dict) or not cust:
        raise ValueError('"customize" is empty - nothing to apply')

    texts = sorted({t.get("name") for t in storage.list_textures()
                    if t.get("name")})
    changes, refusals = [], []

    def refuse(section, why):
        refusals.append({"section": section, "why": why})

    folder = str(target.get("folder") or "").strip().strip("/")
    names = [str(a) for a in (target.get("assets") or [])]
    picked, missing = _resolve_assets(storage, names)
    for m in missing:
        refuse("target.assets", f"no asset named {m!r} exists")

    known = set(SCOPE_SECTIONS) | set(ASSET_SECTIONS)
    for k in cust:
        if k not in known:
            refuse(k, f"not a customize section; known: "
                     + ", ".join(sorted(known)))

    def plan(section, what, scope_label=None):
        changes.append({"section": section, "what": what,
                        "on": scope_label or ""})

    if folder or (not picked):
        scope = ("dir:" + folder) if folder else ""
        label = (folder + "/") if folder else "the studio (global)"
        for k in cust:
            if k not in SCOPE_SECTIONS:
                if k in ("track", "folder", "rename"):
                    refuse(k, f"{k} acts on individual assets - target assets")
                continue
        if "style" in cust:
            s = cust["style"] or {}
            if not isinstance(s, dict):
                refuse("style", "must be an object")
            else:
                bits = []
                if str(s.get("lock") or "").strip():
                    bits.append("lock text (stated on every prompt)")
                bad_pal = [c for c in (s.get("palette") or [])
                           if not _norm_hex(c)]
                if bad_pal:
                    refuse("style.palette", "not colours: " + ", ".join(bad_pal))
                elif s.get("palette"):
                    bits.append("palette " + " ".join(_norm_hex(c) for c in s["palette"]))
                bud = _clean_budget(s)
                if bud:
                    bits.append("budget " + json.dumps(bud))
                if bits:
                    plan("style", "; ".join(bits), label)
                elif not refusals:
                    refuse("style", "nothing usable - lock, palette or budget")
        if "animation" in cust:
            a = cust["animation"] or {}
            clips = a.get("clips") or []
            bad = [c for c in clips
                   if not (isinstance(c, dict) and str(c.get("name") or "").strip())]
            if bad:
                refuse("animation", "every clip needs a name")
            elif not clips:
                refuse("animation", "clips is empty")
            else:
                plan("animation",
                     f"{len(clips)} required clip(s): "
                     + ", ".join(str(c["name"]) for c in clips), label)
        if "textures" in cust:
            t = cust["textures"] or {}
            unknown = [v for v in t.values()
                       if str(v) not in texts]
            badhex = [k for k in t if not _norm_hex(k)]
            if badhex:
                refuse("textures", "keys must be #RRGGBB: " + ", ".join(badhex))
            elif unknown:
                refuse("textures",
                       "no texture named " + ", ".join(unknown[:4])
                       + " - the prompt lists the real ones")
            elif t:
                plan("textures",
                     "; ".join(f"{_norm_hex(k)} -> {v}" for k, v in t.items()),
                     label + " (default every asset inherits)")
        if "blockshape" in cust:
            plan("blockshape",
                 "block-shape mode " + str((cust["blockshape"] or {}).get("on")),
                 label)
        if "modelGeometry" in cust:
            mg = str(cust["modelGeometry"] or "").strip().lower()
            if mg not in ("boxes", "any"):
                refuse("modelGeometry",
                       "must be \"boxes\" or \"any\" - not " + json.dumps(mg))
            else:
                plan("modelGeometry",
                     "model geometry policy " + mg
                     + (" (the STRATA box-only rule)"
                        if mg == "boxes" else
                        " (a non-STRATA scope: shaped primitives compile)"),
                     label)
        if "target_size" in cust:
            plan("target_size", str(cust["target_size"]), label)
        if "export_formats" in cust:
            ef = cust["export_formats"] or {}
            from studio.storage.scopes import EXPORT_TRACK_FORMATS
            bad = {k: v for k, v in ef.items()
                   if k not in EXPORT_TRACK_FORMATS
                   or str(v) not in EXPORT_TRACK_FORMATS.get(k, ())}
            if bad:
                refuse("export_formats",
                       "unsupported mapping: " + json.dumps(bad)[:120])
            elif ef:
                plan("export_formats", json.dumps(ef), label)

    for p in picked:
        pid, pname = p["id"], p["name"]
        rows = []
        if "track" in cust:
            tk = str(cust["track"] or "").strip().lower()
            from studio.dsl import TRACK_KINDS
            if tk not in TRACK_KINDS and tk != "auto":
                refuse("track", f"{tk!r} is not a track")
            else:
                rows.append(f"track {p.get('track')} -> {tk}")
        if "folder" in cust:
            dst = str(cust["folder"] or "").strip().strip("/")
            rows.append(f"move {p.get('folder') or '(unfiled)'} -> {dst or '(unfiled)'}")
        if "rename" in cust:
            r = cust["rename"] or {}
            if not (isinstance(r, dict) and r.get("find")):
                refuse("rename", 'needs {"find": "...", "replace": "..."}')
            else:
                new = pname.replace(str(r["find"]), str(r.get("replace") or ""))
                if new and new != pname:
                    rows.append(f"rename {pname} -> {new}")
                else:
                    rows.append(f"rename: pattern matches nothing in {pname}")
        if "textures" in cust:
            t = cust["textures"] or {}
            unknown = [v for v in t.values() if str(v) not in texts]
            if unknown:
                refuse("textures", "no texture named " + ", ".join(unknown[:4]))
            else:
                rows.append("own bindings " + json.dumps(t))
        if "blockshape" in cust:
            rows.append("block-shape mode "
                        + str((cust["blockshape"] or {}).get("on")))
        if "target_size" in cust:
            rows.append(f"target size {cust['target_size']}")
        if "animation" in cust:
            clips = (cust["animation"] or {}).get("clips") or []
            if clips:
                rows.append(f"own animation requirement: "
                            + ", ".join(str(c.get("name")) for c in clips
                                        if isinstance(c, dict)))
            else:
                refuse("animation", "clips is empty")
        for row in rows:
            changes.append({"section": row.split(" ", 1)[0], "what": row,
                           "on": pname})
        # sections that are scope-only, named on an asset target
        for k in ("style", "export_formats"):
            if k in cust:
                refuse(k, f"{k} is a folder/studio setting - target the "
                         f"folder {p.get('folder') or '/'} these models live in")

    if not changes and not refusals:
        raise ValueError("Nothing applicable: name a target and at least "
                         "one section")
    if not changes:
        # everything was refused: hand back the refusals as a structured
        # preview rather than an error, so the operator sees WHY each
        # section cannot land instead of a single blanket complaint
        return {"ok": True, "changes": [], "refusals": refusals,
                "why": str(obj.get("why") or "")[:160],
                "nothingApplies": True}
    return {"ok": True, "changes": changes, "refusals": refusals,
            "why": str(obj.get("why") or "")[:160]}


# ---------------------------------------------------------------- apply

def apply_customize(storage, payload: dict) -> dict:
    """Apply a validated customize object through the SAME doors the
    individual settings use, so there is exactly one write path per
    surface. The preview runs first and refuses before any write."""
    pre = preview_customize(storage, payload)
    if not pre["ok"] or pre.get("nothingApplies") or not pre["changes"]:
        raise ValueError("nothing to apply - every section was refused: "
                         + "; ".join(f"{r['section']}: {r['why']}"
                                     for r in pre["refusals"][:3]))
    obj = payload
    target = obj.get("target") or {}
    cust = obj.get("customize") or {}
    applied = []

    folder = str(target.get("folder") or "").strip().strip("/")
    names = [str(a) for a in (target.get("assets") or [])]
    picked, _m = _resolve_assets(storage, names)

    if folder or (not picked):
        scope = ("dir:" + folder) if folder else ""
        if "style" in cust:
            s = cust["style"] or {}
            lock = str(s.get("lock") or "").strip()
            pal = [_norm_hex(c) for c in (s.get("palette") or [])
                   if _norm_hex(c)]
            if lock:
                body = lock
                if pal:
                    body += "\nPalette: " + " ".join(pal)
                storage.set_lock(scope, body)
                applied.append("style lock -> " + (folder or "global"))
            bud = _clean_budget(s)
            if bud:
                storage.set_scope_setting(scope, "style", bud)
                applied.append("style budget -> " + (folder or "global"))
        if "animation" in cust:
            clips = (cust["animation"] or {}).get("clips") or []
            if clips:
                storage.set_scope_setting(scope, "anim_lock",
                                          {"clips": clips})
                applied.append(f"animation lock ({len(clips)} clips) -> "
                               + (folder or "global"))
        if "textures" in cust:
            t = {_norm_hex(k): str(v) for k, v in (cust["textures"] or {}).items()
                 if _norm_hex(k)}
            if t:
                storage.set_scope_setting(scope, "slot_bindings", t)
                applied.append("slot bindings -> " + (folder or "global"))
        if "blockshape" in cust:
            storage.set_scope_setting(scope, "blockshape",
                                      {"on": bool((cust["blockshape"] or {}).get("on"))})
            applied.append("blockshape -> " + (folder or "global"))
        if "target_size" in cust:
            storage.set_scope_setting(scope, "target_size",
                                       str(cust["target_size"] or ""))
            applied.append("target size -> " + (folder or "global"))
        if "export_formats" in cust:
            storage.set_scope_setting(scope, "export_formats",
                                       cust["export_formats"] or {})
            applied.append("export formats -> " + (folder or "global"))

    for p in picked:
        pid = p["id"]
        if "track" in cust:
            storage.set_project_track({"projectId": pid, "track": cust["track"]})
            applied.append(f"track -> {cust['track']} ({p['name']})")
        if "folder" in cust:
            storage.move_assets([pid], str(cust["folder"] or "").strip("/"))
            applied.append(f"moved {p['name']}")
        if "rename" in cust:
            r = cust["rename"] or {}
            new = p["name"].replace(str(r.get("find") or ""), str(r.get("replace") or ""))
            if new and new != p["name"]:
                storage.rename_project(pid, new)
                applied.append(f"renamed {p['name']} -> {new}")
        if "textures" in cust:
            t = {_norm_hex(k): str(v) for k, v in (cust["textures"] or {}).items()
                 if _norm_hex(k)}
            if t:
                storage.set_meta(pid, "slot_bindings", t)
                applied.append(f"own bindings ({p['name']})")
        if "blockshape" in cust:
            storage.set_meta(pid, "block_shape",
                             {"on": bool((cust["blockshape"] or {}).get("on"))})
            applied.append(f"block-shape ({p['name']})")
        if "target_size" in cust:
            storage.set_meta(pid, "target_size", str(cust["target_size"] or ""))
            applied.append(f"target size ({p['name']})")
        if "animation" in cust:
            clips = (cust["animation"] or {}).get("clips") or []
            if clips:
                storage.set_meta(pid, "anim_lock", {"clips": clips})
                applied.append(f"own animation requirement ({p['name']}: "
                               f"{len(clips)} clips)")

    return {"ok": True, "applied": applied,
            "changes": len(pre["changes"]),
            "refusals": pre["refusals"]}
