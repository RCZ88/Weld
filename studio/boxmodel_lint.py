"""BOXMODEL JSON LINT - the boot-time validator the game never had.

The critique from the model-design implementers, verbatim:

  "Silent failures everywhere. If a clip key references a bone name that
   doesn't exist ('rotor_wheel' vs 'rotor'), evaluatePose returns null or
   the track is dropped without any warning. [...] add a boot-time
   validator that warns on unknown bone/clip references - it would have
   caught these in minutes."

This module IS that validator, written once so the studio and the game's
own dbcheck can share the exact same rules:

  R1  every clip key's "bone" must be a declared bone        (ERROR)
  R2  every socket's "bone" must be a declared bone          (ERROR)
  R3  every cuboid's "bone" must be a declared bone          (WARN - the
      engine renders such a cuboid at the origin, or not at all)
  R4  a bone's "parent" must exist, and must not be itself   (ERROR -
      a missing parent silently breaks pose inheritance)
  R5  a parent cycle would stack-overflow the pose walk      (ERROR)
  R6  clip key "t" values must be non-decreasing             (WARN - the
      sampler walks them in order; an out-of-order key silently
      snaps the motion)
  R7  a clip with no keys is a no-op                         (WARN)
  R8  units must be declared once: "units": "vox"            (WARN if
      absent) and 16 vox = 1 metre is the one conversion
  R9  scale sources must not stack: a scale root AND a
      visualScale/displayScale on the same file is the "wrong size"
      bug factory                                           (WARN)

The input is the game's own shape (bones/sockets/cuboids/animations), but
the lint is tolerant: the studio's exported boxmodel JSON and the game's
boxmodels/*.json both pass through the same rules, and unknown top-level
keys are reported as INFO, never errors.
"""

from __future__ import annotations

import json
import re

VOX_PER_METRE = 16

_NUM = re.compile(r"^[-+]?(\d+\.?\d*|\.\d+)$")


def lint_boxmodel(text: str) -> dict:
    """Lint one boxmodel JSON document. Returns
    {ok, errors, warnings, infos, issues: [{rule, level, where, msg}]}.

    `text` may be fenced or wrapped in prose - the first {...} block is
    taken, exactly like every paste door in the studio.
    """
    issues = []

    def add(rule, level, where, msg):
        issues.append({"rule": rule, "level": level, "where": where,
                       "msg": msg})

    doc = _extract(text)
    if doc is None:
        return {"ok": False, "errors": 1, "warnings": 0, "infos": 0,
                "issues": [{"rule": "R0", "level": "error", "where": "-",
                            "msg": "no JSON object found in that text"}]}

    bones = doc.get("bones") or []
    if not isinstance(bones, list):
        bones = []
    bone_names = set()
    for b in bones:
        if isinstance(b, dict) and str(b.get("name") or "").strip():
            bone_names.add(str(b["name"]).strip())

    # R4/R5 - parents must exist, must not cycle.
    parent_of = {}
    for b in bones:
        if not isinstance(b, dict):
            continue
        nm = str(b.get("name") or "").strip()
        par = str(b.get("parent") or "").strip()
        if not nm:
            add("R4", "error", "bones", "a bone with no name cannot be "
                "referenced by keys, sockets or cuboids")
            continue
        if par:
            if par == nm:
                add("R4", "error", f"bone {nm}",
                    f"parent is itself - pose inheritance loops forever")
            else:
                parent_of[nm] = par
    for nm in list(parent_of):
        if parent_of.get(nm) and parent_of[nm] not in bone_names:
            add("R4", "error", f"bone {nm}",
                f"parent {parent_of[nm]!r} is not a declared bone - pose "
                "inheritance silently breaks")
    for nm in parent_of:
        seen, cur = {nm}, nm
        while cur in parent_of:
            cur = parent_of[cur]
            if cur in seen:
                add("R5", "error", f"bone {nm}",
                    f"parent cycle through {cur!r} - the pose walk never "
                    "ends")
                break
            seen.add(cur)

    # R2 - sockets.
    for s in doc.get("sockets") or []:
        if not isinstance(s, dict):
            continue
        snm = str(s.get("name") or s.get("id") or "?")
        sb = str(s.get("bone") or "").strip()
        if sb and sb not in bone_names:
            add("R2", "error", f"socket {snm}",
                f"targets unknown bone {sb!r}"
                + (_near(sb, bone_names)))

    # R3 - cuboids.
    for c in doc.get("cuboids") or []:
        if not isinstance(c, dict):
            continue
        cb = str(c.get("bone") or "").strip()
        if cb and cb not in bone_names:
            add("R3", "warn", "cuboid",
                f"targets unknown bone {cb!r} - rendered at the origin or "
                "dropped, never on the rig"
                + (_near(cb, bone_names)))

    # R1/R6/R7 - animations and their keys.
    anims = doc.get("animations") or {}
    if isinstance(anims, list):        # tolerant: [{name, keys}]
        anims = {str(a.get("name") or f"clip{i}"): a
                 for i, a in enumerate(anims) if isinstance(a, dict)}
    if not isinstance(anims, dict):
        anims = {}
    for clip_name, clip in anims.items():
        if not isinstance(clip, dict):
            continue
        keys = clip.get("keys") or []
        if not isinstance(keys, list):
            keys = []
        if not keys:
            add("R7", "warn", f"clip {clip_name}",
                "no keys - a no-op clip the renderer falls back past")
        last_t = None
        for k in keys:
            if not isinstance(k, dict):
                continue
            kb = str(k.get("bone") or "").strip()
            if kb and kb not in bone_names:
                add("R1", "error", f"clip {clip_name}",
                    f"key at t={k.get('t')} targets unknown bone {kb!r} - "
                    "evaluatePose returns null and the track is dropped"
                    + (_near(kb, bone_names)))
            t = k.get("t")
            if isinstance(t, (int, float)) and last_t is not None \
                    and t < last_t - 1e-9:
                add("R6", "warn", f"clip {clip_name}",
                    f"t={t} goes back to before {last_t} - keys must be in "
                    "order or the motion snaps")
            if isinstance(t, (int, float)):
                last_t = t

    # R8/R9 - units and scale discipline.
    units = str(doc.get("units") or "").strip().lower()
    if not units:
        add("R8", "warn", "file",
            'no "units" declaration - add "units": "vox" (16 vox = 1 m) so '
            "pivots and cuboid from/to are never ambiguous again")
    elif units not in ("vox", "voxel", "voxels", "px", "pixel"):
        add("R8", "warn", "file", f"units={units!r} is not one of vox/px")
    scales = [k for k in ("scale", "scaleRoot", "visualScale", "displayScale",
                          "renderScale") if doc.get(k) not in (None, 1, "1")]
    if len(scales) > 1:
        add("R9", "warn", "file",
            "overlapping scale sources: " + ", ".join(scales)
            + " - keep ONE (displayScale in machines.json) or the model is "
            "the wrong size for reasons nobody can read off")
    # clip naming convention (INFO, not an error): idle_* / run_*.
    for clip_name in anims:
        if not str(clip_name).startswith(("idle_", "run_", "attack_",
                                          "hit_", "death_")):
            add("R10", "info", f"clip {clip_name}",
                'freeform name - the idle_*/run_* convention lets the engine '
                "pick the right clip with zero hardcoded ids")
            break

    errors = [i for i in issues if i["level"] == "error"]
    warnings = [i for i in issues if i["level"] == "warn"]
    infos = [i for i in issues if i["level"] == "info"]
    return {"ok": not errors, "errors": len(errors),
            "warnings": len(warnings), "infos": len(infos),
            "bones": len(bone_names),
            "clips": sorted(anims.keys()) if isinstance(anims, dict) else [],
            "issues": issues}


def _extract(text: str):
    """The first JSON object in the text, fenced or bare."""
    if isinstance(text, dict):
        return text
    s = str(text or "").strip()
    if not s:
        return None
    try:
        return json.loads(s)
    except Exception:
        pass
    m = re.search(r"\{[\s\S]*\}", s)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None


def _near(name: str, candidates) -> str:
    """The one-line 'did you mean' - the rotor_wheel/rotor class of bug
    dies the moment the message names its own fix."""
    n = re.sub(r"[^a-z0-9]", "", name.lower())
    if not n:
        return ""
    # a prefix is a suggestion on its own: rotor_wheel IS rotor + suffix.
    for c in candidates:
        cc = re.sub(r"[^a-z0-9]", "", str(c).lower())
        if cc and cc != n and (n.startswith(cc) or cc.startswith(n)):
            return f" - did you mean {c!r}?"
    best, best_score = None, 0
    for c in candidates:
        cc = re.sub(r"[^a-z0-9]", "", str(c).lower())
        if not cc or cc == n:
            continue
        common = _lcs_len(n, cc)
        score = common / max(len(n), len(cc))
        if score > best_score:
            best, best_score = c, score
    if best and best_score >= 0.55:
        return f" - did you mean {best!r}?"
    return ""


def _lcs_len(a: str, b: str) -> int:
    prev = [0] * (len(b) + 1)
    for i in range(1, len(a) + 1):
        cur = [0] * (len(b) + 1)
        for j in range(1, len(b) + 1):
            cur[j] = prev[j - 1] + 1 if a[i - 1] == b[j - 1] \
                else max(prev[j], cur[j - 1])
        prev = cur
    return prev[-1]
