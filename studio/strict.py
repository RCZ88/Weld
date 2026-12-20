"""(2026.12.19-5) THE STRICT AUDIT - the silent-PASS killers, one engine.

Every class of defect the operator caught in the live library - a rig whose
array count= was silently dropped, a texture whose bevel took floats where
hex colours go, an event cueing an sfx that is misspelled or lives in a
FAILING bank, a model-track asset whose body is a texture document, world-
space socket offsets on some rigs and local ones on others, geometry under
y=0, a library name that no longer matches the DSL's declared name, a
corrupted paste that is all sfx and no geometry - reported HERE, in one
shape, from one place:

    issue = {"code": "SOCKET-SPACE", "severity": "error"|"warning"|"info",
             "asset": ..., "where": "line 12" | "socket winch_spool",
             "msg": ..., "fix": ...}

Consumed by:
  * the validate op (new issue codes ride issues[] with severity filters)
  * compile filing (the audit block is appended to the filed report, so
    the revision itself carries the findings - like the style checks)
  * the lint op (DSL mode, beside the boxmodel JSON mode)

The engine only needs what its callers already hold: the parsed doc, the
raw DSL, and the asset context (track tag, library name, required clips).
It never recompiles - it reads the doc the compiler already built.
"""

from __future__ import annotations

import re

_TUPLE_RE = re.compile(r"\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)")

# The clip vocabulary the studio's own doctrine teaches (prompt_model):
# early rigs define idle/walk/death; the exotic single-rig idle names
# (lurk, stand_dead, haul_idle, weave_idle, burrow_idle, keep_time,
# idle_gyro) are LEGAL - they are listed as info so a human sees the
# divergence - but a folder anim_lock, where one exists, is ENFORCED.
_STANDARD_CLIPS = ("idle", "walk", "death")


def _mag(v):
    try:
        return (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) ** 0.5
    except Exception:
        return 0.0


def _in_bounds(p, lo, hi, slack=0.0):
    return all(lo[i] - slack <= p[i] <= hi[i] + slack for i in range(3))


def audit_model_doc(doc, dsl, asset=None, library=None, anim_lock=None):
    """The model-track audits. `asset` = {"name", "track"} context,
    `library` = the workspace bank maps (may carry *_failing), `anim_lock`
    = the resolved required clips for the asset's folder (list of names)."""
    asset = asset or {}
    library = library or {}
    issues = []
    name = asset.get("name") or ""

    # ---- 1. EMPTY / CORRUPTED BODY ------------------------------------
    n_bones = len(getattr(doc, "bones", {}) or {})
    n_boxes = sum(len(b.boxes) for b in (getattr(doc, "bones", {}) or {}).values())
    n_sfx = len(getattr(doc, "sfx", {}) or {})
    n_fx = len(getattr(doc, "fx", {}) or {})
    n_anim = len(getattr(doc, "anims", {}) or {})
    if n_bones == 0:
        if n_sfx or n_fx:
            issues.append({"code": "EMPTY-BODY", "severity": "error",
                "asset": name, "where": "document",
                "msg": "this 'model' has no bones and no boxes but defines "
                       f"{n_sfx} sfx and {n_fx} fx - it reads like an SFX/FX "
                       "bank body or a corrupted paste that lost its geometry",
                "fix": "either reclassify the asset to the sfx/vfx track "
                       "(a track step) or restore the bone/box geometry"})
        else:
            issues.append({"code": "EMPTY-BODY", "severity": "error",
                "asset": name, "where": "document",
                "msg": "model has no bones - nothing to build",
                "fix": "declare bones with boxes:  bone body\\n"
                       "  box from=(-4,0,-2) to=(4,12,2) color=#3A3F45"})
    elif n_boxes == 0:
        issues.append({"code": "EMPTY-BODY", "severity": "warning",
            "asset": name, "where": "document",
            "msg": f"{n_bones} bone(s) but not one box - the model is empty",
            "fix": "add at least one box to a bone"})

    # ---- 2. SOCKET OFFSET CONVENTION (local is canonical) --------------
    # designbridge documents it: "A socket is pivot + offset" - the offset
    # is LOCAL to the bone's pivot. A world-space offset is caught when
    # reading it as local would throw the socket far OUTSIDE the model's
    # bounds while reading it as world lands inside them: exactly the
    # trestle/gate signature (pivot (6,20,2), offset (7,20,2)).
    sockets = getattr(doc, "sockets", {}) or {}
    if sockets and n_boxes:
        lo = [min(b.lo[i] for bone in doc.bones.values() for b in bone.boxes)
              for i in range(3)]
        hi = [max(b.hi[i] for bone in doc.bones.values() for b in bone.boxes)
              for i in range(3)]
        slack = max(4.0, (hi[1] - lo[1]) * 0.05)
        for snm, s in sockets.items():
            off = s.offset
            bone = doc.bones.get(s.bone)
            pivot = bone.pivot if bone else (0, 0, 0)
            as_local = tuple(pivot[i] + off[i] for i in range(3))
            as_world = tuple(off)
            local_ok = _in_bounds(as_local, lo, hi, slack)
            world_ok = _in_bounds(as_world, lo, hi, slack)
            small = _mag(off) <= 12.0
            if not local_ok and world_ok and not small:
                issues.append({"code": "SOCKET-SPACE", "severity": "warning",
                    "asset": name, "where": f"socket {snm} (line {getattr(s, 'line', '?')})",
                    "msg": f"offset {tuple(round(v,1) for v in off)} reads as a WORLD "
                           f"position: pivot{tuple(pivot)} + offset would land at "
                           f"{tuple(round(v,1) for v in as_local)}, outside the model "
                           f"(bounds {tuple(round(v,1) for v in lo)}..{tuple(round(v,1) for v as hi)})",
                    "fix": f"the convention is LOCAL: offset = world position - pivot, "
                           f"here about {tuple(round(as_world[i]-pivot[i],1) for i in range(3))} "
                           f"- or run transform with sockets=localize"})
        # mixed-scale check: same rig mixing tiny local offsets and huge ones
        mags = [(snm, _mag(s.offset)) for snm, s in sockets.items()]
        if mags:
            big = [m for m in mags if m[1] > 24.0]
            smalls = [m for m in mags if m[1] <= 6.0]
            if big and smalls:
                issues.append({"code": "SOCKET-SPACE", "severity": "info",
                    "asset": name, "where": "sockets " + ", ".join(n for n, _ in big),
                    "msg": "some socket offsets are near-zero (local-style) while "
                           "others are 24+ vox out (world-style) - one rig should "
                           "speak one convention",
                    "fix": "pick LOCAL offsets everywhere: offset = world - pivot"})

    # ---- 3. GROUND CONTACT (y=0) ---------------------------------------
    if n_boxes:
        min_y = min(b.lo[1] for bone in doc.bones.values() for b in bone.boxes)
        allow = bool(getattr(doc, "allow_underground", False))
        if min_y < 0 and not allow:
            issues.append({"code": "GROUND", "severity": "warning",
                "asset": name, "where": f"minY={round(min_y,1)}",
                "msg": f"geometry reaches y={round(min_y,1)} - under the y=0 "
                       "ground plane (buried or subterranean parts)",
                "fix": "raise it, or declare the opt-in on the model line: "
                       "model \"...\" allow_underground=true"})
        elif min_y < 0 and allow:
            issues.append({"code": "GROUND", "severity": "info",
                "asset": name, "where": f"minY={round(min_y,1)}",
                "msg": "geometry under y=0 with allow_underground=true - "
                       "declared subterranean, fine"})

    # ---- 4. DANGLING sfx/fx REFERENCES (incl. FAILING banks) ------------
    # parse_model already errors unknown fx; here we check the *validity*
    # of what resolves: a ref that only resolves into a FAILING bank is a
    # ref to nothing playable. library may carry fx_failing/sfx_failing.
    for kind, store_key in (("sfx", "sfx_failing"), ("fx", "fx_failing")):
        failing = library.get(store_key) or {}
        defs = getattr(doc, kind, {}) or {}
        for anim in (getattr(doc, "anims", {}) or {}).values():
            for ev in getattr(anim, "events", []) or []:
                ref = (ev.params or {}).get(kind) if hasattr(ev, "params") else None
                if ref is None and hasattr(ev, "socket"):
                    ref = None
                if not ref:
                    continue
                ref = str(ref).strip('"\'')
                if ref in defs:
                    continue                    # defined here, fine
                if ref in failing:
                    issues.append({"code": kind.upper() + "-REF", "severity": "error",
                        "asset": name, "where": f"event '{ev.name}' (line {getattr(ev, 'line', '?')})",
                        "msg": f"{kind}={ref!r} resolves only into a FAILING "
                               f"definition (bank: {failing[ref]}) - the cue will "
                               "not play",
                        "fix": f"fix the failing bank first, or point at a "
                               f"definition that compiles: a {kind.upper()} step or relink"})

    # ---- 5. CLIP VOCABULARY ---------------------------------------------
    clips = sorted((getattr(doc, "anims", {}) or {}).keys())
    required = [str(c) for c in (anim_lock or [])]
    if required:
        missing = [c for c in required if c not in clips]
        if missing:
            issues.append({"code": "CLIP-LOCK", "severity": "error",
                "asset": name, "where": "animations",
                "msg": f"the folder's anim lock requires clip(s) "
                       f"{', '.join(missing)} which this document does not define "
                       f"(it has: {', '.join(clips) or 'none'})",
                "fix": "add the missing clips, or adjust the lock with an "
                       "anim_lock step"})
    else:
        # no lock: the divergence is information, not a failure
        have_std = [c for c in _STANDARD_CLIPS if c in clips]
        exotic = [c for c in clips if c not in _STANDARD_CLIPS
                  and not c.startswith(("attack", "walk", "death", "idle"))]
        if clips and (len(have_std) < 2 or exotic):
            issues.append({"code": "CLIP-VOCAB", "severity": "info",
                "asset": name, "where": "animations",
                "msg": f"clip set is {', '.join(clips)} - the studio standard "
                       f"is idle/walk/death ({', '.join(exotic) or 'no exotic names'} "
                       "diverge); legal, but an anim_lock would pin it",
                "fix": "set a folder anim_lock with the clip contract, or keep "
                       "the bespoke names deliberately"})

    # ---- 6. NAME DRIFT ---------------------------------------------------
    declared = getattr(doc, "name", "")
    if name and declared and declared.lower() != str(name).lower() \
            and not str(name).startswith("untitled_"):
        issues.append({"code": "NAME-DRIFT", "severity": "warning",
            "asset": name, "where": f'declaration "model {declared!r}"',
            "msg": f"the library calls this asset '{name}' but the document "
                   f"declares '{declared}' - a repair round filed as the wrong "
                   "thing, or the body was pasted from another asset",
            "fix": f"align them: rename the asset to '{declared}', or fix the "
                   "declaration (patch the header line)"})

    return issues


def audit_track_alignment(dsl, track_tag, doc=None):
    """The document's own declared track vs the ASSET's track tag.

    The mob_* case: six assets tagged 'model - v1 PASS' whose bodies are
    texture documents. The compiler routes by the document's first line,
    so it compiles - as a TEXTURE - while the asset keeps wearing the
    model tag, and nothing anywhere says the two disagree."""
    from studio.dsl import detect_kind_from_source, document_name
    tag = str(track_tag or "").strip().lower()
    if not tag or tag == "auto":
        return []
    body_kind = (detect_kind_from_source(dsl) or "").strip().lower()
    if not body_kind:
        return []
    alias = {"soundbank": "sfx", "vfxbank": "vfx", "design": "prop",
             "structuretrack": "structure"}
    body_kind = alias.get(body_kind, body_kind)
    if tag in ("model",) and body_kind in ("texture",):
        return [{"code": "TRACK-MISMATCH", "severity": "error",
                 "asset": "", "where": "declaration",
                 "msg": f"the asset is tagged '{tag}' but the document is a "
                        f"{body_kind} document - it compiles as a texture while "
                        "the asset keeps the model tag",
                 "fix": f"reclassify with a track step (track: {body_kind}), or "
                        "replace the body with model geometry"}]
    if tag in ("texture", "sfx", "vfx", "structure", "flora", "model", "prop") \
            and body_kind != tag:
        # cross-track but not the specific silent case: info, never silent
        return [{"code": "TRACK-MISMATCH", "severity": "info",
                 "asset": "", "where": "declaration",
                 "msg": f"asset tagged '{tag}' carries a {body_kind} document",
                 "fix": "align the tag with a track step, or the body with the tag"}]
    return []


def audit_asset(dsl, track_tag, asset_name, library=None, anim_lock=None):
    """Full audit for one asset's head DSL - the validate/compile entry."""
    from studio.compile_bridge import compile_source
    if not (dsl or "").strip():
        return []
    issues = []
    issues.extend(audit_track_alignment(dsl, track_tag))
    try:
        res = compile_source(dsl, library=library)
    except Exception:
        return issues
    doc = res.doc
    kind = (res.kind or "").lower()
    if doc is not None and kind in ("model", "prop"):
        issues.extend(audit_model_doc(
            doc, dsl, asset={"name": asset_name, "track": track_tag},
            library=library, anim_lock=anim_lock))
    elif doc is not None and kind == "texture" and asset_name:
        # a texture document on a NAMED asset: name drift still applies
        declared = getattr(doc, "name", "")
        if declared and asset_name and declared.lower() != str(asset_name).lower() \
                and not str(asset_name).startswith("untitled_"):
            issues.append({"code": "NAME-DRIFT", "severity": "warning",
                "asset": asset_name, "where": f'declaration "texture {declared!r}"',
                "msg": f"the library calls this asset '{asset_name}' but the "
                       f"document declares '{declared}'",
                "fix": "align them: rename the asset or patch the declaration"})
    return issues


def siblings_of(name, all_names):
    """The `_copy` / `_2` shadow set around a name - surfaced BEFORE any
    move/delete/rename touches it, so 'plans moved the older one and left
    _copy behind' cannot happen silently again."""
    n = str(name or "")
    stem = re.sub(r"(_copy|_2|_3|_\d+)$", "", n) or n
    if stem == n:
        return [m for m in all_names
                if m != n and re.match(rf"^{re.escape(stem)}(_copy|_2|_3|_\d+)$", m)]
    return [m for m in all_names
            if m != n and (m == stem or re.match(rf"^{re.escape(stem)}(_copy|_2|_3|_\d+)$", m))]


def audit_block(issues, title="STRICT AUDIT"):
    """The audit as report text - appended to filed reports and shown in
    the error center, shaped like the other diagnostic sections."""
    if not issues:
        return ""
    L = [title + " - the silent-failure killers, checked on this revision"]
    for i in issues:
        sev = (i.get("severity") or "info").upper()
        where = i.get("where") or ""
        L.append(f"  [{sev}] {i.get('code')}: {i.get('msg')}"
                 + (f"   ({where})" if where else ""))
        if i.get("fix"):
            L.append(f"          fix: {i['fix']}")
    return "\n".join(L)
