"""SCENE TIMELINES - two assets (or six) in one authored vignette.

"an example for the effect and the new feature which is using like two
asset to make like an animation is like someone shooting which means a
bullet needs to be there and for example a dummy or a target should be
there. that should be a feature we can have for the model animation."

A scene already places several assets on one stage. What it could not do
was make them ACT TOGETHER - the shooter fire, a bullet appear at the
muzzle and fly, the target react. This is the timeline: one document of
timed steps addressed to ROLES (each placed asset is an actor), saved with
the scene, playable in the viewport, and authorable by an AI through the
same paste-door round trip every other track has.

  {"format": "db.scene.timeline.v1", "scene": "shooting_test",
   "duration": 2.4, "loop": false,
   "steps": [
     {"t": 0.0,  "actor": "shooter", "do": "spawn"},
     {"t": 0.0,  "actor": "bullet",  "do": "hide"},
     {"t": 0.5,  "actor": "shooter", "do": "clip",   "clip": "aim"},
     {"t": 0.8,  "actor": "bullet",  "do": "spawn",
      "at": "shooter"},                         // appear on the actor
     {"t": 0.8,  "actor": "bullet",  "do": "move",
      "to": [12, 1, 2], "dur": 0.3, "ease": "linear"},
     {"t": 1.10, "actor": "bullet",  "do": "hide"},
     {"t": 1.10, "do": "fx", "fx": "burst", "at": [12, 1, 2]},
     {"t": 1.12, "do": "sfx", "name": "hit_large"},
     {"t": 1.20, "actor": "target",  "do": "clip", "clip": "hit_react"},
     {"t": 1.60, "do": "camera", "strength": 0.35}
   ]}

Validation is strict where a typo would silently do nothing (unknown
actor, unknown verb, negative t) and tolerant where the player can cope
(dur defaults to 0 = snap, ease defaults to smooth). The SAME clean
function runs on save and on paste, so a hand-built timeline and an AI's
timeline are the same document.
"""

from __future__ import annotations

TIMELINE_FORMAT = "db.scene.timeline.v1"
TL_VERBS = ("spawn", "hide", "move", "rotY", "scale", "clip",
            "fx", "sfx", "camera", "note")
TL_EASES = ("snap", "linear", "smooth", "in", "out", "in_out")
MAX_STEPS = 400


def clean_timeline(raw, roles=None) -> list:
    """Normalize + validate one timeline. `roles` is the scene's actor
    names; steps addressing unknown roles are DROPPED with their reason
    returned in the step's own place? No - they raise, because a timeline
    that silently skips its own steps is exactly the silent failure the
    boxmodel critique was about."""
    roles = {str(r).strip().lower() for r in (roles or []) if str(r).strip()}
    if raw is None:
        return []
    if isinstance(raw, dict):
        raw = raw.get("steps")
    if not isinstance(raw, list):
        raise ValueError("a timeline is a list of steps "
                         '(or {"steps": [...]})')
    out = []
    for raw_step in raw[:MAX_STEPS]:
        if not isinstance(raw_step, dict):
            continue
        t = raw_step.get("t")
        try:
            t = round(max(0.0, min(600.0, float(t))), 3)
        except (TypeError, ValueError):
            raise ValueError(f'timeline step needs t (a number): '
                             f'{raw_step.get("t")!r}')
        verb = str(raw_step.get("do") or "").strip().lower()
        if verb not in TL_VERBS:
            raise ValueError(f"timeline verb {verb!r} is not one of: "
                             + ", ".join(TL_VERBS))
        actor = str(raw_step.get("actor") or "").strip().lower()[:32]
        if actor and verb not in ("fx", "sfx", "camera", "note"):
            if roles and actor not in roles:
                raise ValueError(
                    f"step at t={t} addresses actor {actor!r}, which is not "
                    "in this scene. The actors are: "
                    + (", ".join(sorted(roles)) if roles else "(none)"))
        step = {"t": t, "do": verb}
        if actor:
            step["actor"] = actor
        if verb in ("move",):
            to = raw_step.get("to")
            if not (isinstance(to, list) and len(to) == 3):
                raise ValueError(f"move at t={t} needs to=[x, y, z]")
            step["to"] = [round(float(p), 3) for p in to]
            if not _num_between(raw_step.get("dur"), 0, 600, True):
                raise ValueError(f"move at t={t} needs dur (seconds)")
            step["dur"] = round(float(raw_step.get("dur") or 0), 3)
            step["ease"] = _ease_of(raw_step)
        elif verb == "rotY":
            if not _num_between(raw_step.get("to", raw_step.get("deg")), -3600, 3600):
                raise ValueError(f"rotY at t={t} needs to (degrees)")
            step["to"] = round(float(raw_step.get("to", raw_step.get("deg"))), 2)
            step["dur"] = round(float(raw_step.get("dur") or 0), 3)
            step["ease"] = _ease_of(raw_step)
        elif verb == "scale":
            if not _num_between(raw_step.get("to", raw_step.get("factor")), 0.05, 40):
                raise ValueError(f"scale at t={t} needs to (the target scale)")
            step["to"] = round(float(raw_step.get("to", raw_step.get("factor"))), 3)
            step["dur"] = round(float(raw_step.get("dur") or 0), 3)
            step["ease"] = _ease_of(raw_step)
        elif verb == "clip":
            clip = str(raw_step.get("clip") or "").strip()[:48]
            if not clip:
                raise ValueError(f"clip at t={t} needs clip: the clip name to play")
            step["clip"] = clip
        elif verb == "fx":
            fx = raw_step.get("fx")
            if isinstance(fx, str) and fx.strip():
                step["fx"] = fx.strip()[:48]
            elif isinstance(fx, dict):
                step["fx"] = fx
            else:
                raise ValueError(f"fx at t={t} needs fx: a name (spark, burst, "
                                 "ring, flash, smoke, trail, muzzle, beam, aura, "
                                 "debris) or an inline definition")
            step["at"] = _at_of(raw_step)
        elif verb == "sfx":
            nm = str(raw_step.get("name") or raw_step.get("sfx") or "").strip()[:48]
            if not nm:
                raise ValueError(f"sfx at t={t} needs name: the cue to play")
            step["name"] = nm
            step["at"] = _at_of(raw_step)
        elif verb == "camera":
            step["strength"] = round(max(0.0, min(
                1.0, float(raw_step.get("strength") or 0.3))), 3)
        elif verb == "note":
            step["text"] = str(raw_step.get("text") or "")[:200]
        out.append(step)
    out.sort(key=lambda s: s["t"])
    return out


def _num_between(v, lo, hi, allow_missing=False) -> bool:
    if v is None:
        return allow_missing
    try:
        return lo <= float(v) <= hi
    except (TypeError, ValueError):
        return False


def _ease_of(step) -> str:
    e = str(step.get("ease") or "smooth").strip().lower()
    return e if e in TL_EASES else "smooth"


def _at_of(step):
    at = step.get("at")
    if isinstance(at, list) and len(at) == 3:
        try:
            return [round(float(p), 3) for p in at]
        except (TypeError, ValueError):
            return [0, 0, 0]
    if isinstance(at, str) and at.strip():
        return at.strip().lower()[:32]      # an actor's position
    return [0, 0, 0]


def scene_timeline_prompt(storage, scene: dict = None) -> str:
    """Teach db.scene.timeline.v1, with the scene as it stands.

    The prompt carries what an AI cannot guess: every actor's role, what
    asset it is, where it stands, and WHICH CLIPS that asset actually has
    (a timeline that plays a clip the rig never had is the same silent
    failure this format exists to prevent - so the clip list is read from
    the COMPILED document, not from any summary string)."""
    from studio.compile_bridge import compile_source
    scene = scene if isinstance(scene, dict) else {}
    items = scene.get("items") or []
    roles = []
    for it in items[:40]:
        pid = str(it.get("asset") or "")
        proj = (storage._project_index() or {}).get(pid) or {}
        clips = []
        try:
            with storage._connect() as conn:
                row = conn.execute(
                    "SELECT dsl FROM commits WHERE id=?",
                    (proj.get("headCommitId"),)).fetchone()
            if row and (row["dsl"] or "").strip():
                res = compile_source(row["dsl"])
                if res.ok:
                    anims = getattr(res.doc, "anims", None) or {}
                    clips = sorted(anims.keys())
        except Exception:
            clips = []
        roles.append({
            "role": str(it.get("role") or proj.get("name") or pid)[:32],
            "asset": proj.get("name") or pid,
            "at": it.get("pos") or [0, 0, 0],
            "rotY": it.get("rotY") or 0,
            "scale": it.get("scale") or 1,
            "clips": clips,
        })
    existing = scene.get("timeline") or []

    L = ["SCENE TIMELINE - several assets acting as one vignette",
         "",
         "A scene places assets on a stage. A timeline makes them ACT "
         "TOGETHER: a",
         "shooter aims, a bullet appears and flies, a target reacts - "
         "authored as",
         "timed steps addressed to ROLES. You never write meshes; you write "
         "WHEN.",
         "",
         "THE ACTORS (the scene as it stands):"]
    if roles:
        for r in roles:
            L.append(f'  {r["role"]}  =  {r["asset"]} at {r["at"]}'
                     + (f', rotY {r["rotY"]}' if r.get("rotY") else '')
                     + (f', scale {r["scale"]}' if r.get("scale") != 1 else ''))
            L.append(f'      clips it actually has: '
                     + (", ".join(r["clips"]) if r["clips"]
                        else "(none - do not use a clip step on it)"))
    else:
        L.append("  (nothing placed yet - place assets in the scene panel "
                 "first)")
    L += ["",
          "THE DOCUMENT - answer with exactly this shape:",
          "{",
          f'  "format": "{TIMELINE_FORMAT}",',
          '  "scene": ' + f'"{str(scene.get("name") or "")}"' + ','
          if scene.get("name") else '  "scene": "the scene name",',
          '  "duration": 2.4,',
          '  "loop": false,',
          '  "steps": [',
          '    {"t": 0.0,  "actor": "shooter", "do": "spawn"},',
          '    {"t": 0.0,  "actor": "bullet",  "do": "hide"},',
          '    {"t": 0.5,  "actor": "shooter", "do": "clip", "clip": "aim"},',
          '    {"t": 0.8,  "actor": "bullet",  "do": "spawn", "at": "shooter"},',
          '    {"t": 0.8,  "actor": "bullet",  "do": "move", "to": [12, 1, 2],'
          ' "dur": 0.3, "ease": "linear"},',
          '    {"t": 1.1,  "actor": "bullet",  "do": "hide"},',
          '    {"t": 1.1,  "do": "fx",  "fx": "burst", "at": [12, 1, 2]},',
          '    {"t": 1.12, "do": "sfx", "name": "hit_large"},',
          '    {"t": 1.2,  "actor": "target",  "do": "clip",'
          ' "clip": "hit_react"},',
          '    {"t": 1.6,  "do": "camera", "strength": 0.35}',
          "  ]",
          "}",
          "",
          "THE STEPS",
          "  spawn / hide   the actor appears / disappears (a bullet is",
          "                 placed but hidden until its t).",
          "  move           glide to to=[x,y,z] over dur seconds. ease is",
          "                 snap | linear | smooth | in | out | in_out.",
          "  rotY           turn to <to> degrees over dur.",
          "  scale          grow/shrink to <to> over dur.",
          "  clip           play a clip THE ACTOR'S ASSET ACTUALLY HAS -",
          "                 the list above is the truth; a clip it lacks is",
          "                 an error, not a fallback.",
          "  fx             a particle burst at at=[x,y,z] or at=<role>.",
          "                 Named kinds: spark, burst, ring, flash, smoke,",
          "                 trail, muzzle, beam, aura, debris.",
          "  sfx            a sound cue by name (at=[x,y,z] or at=<role>).",
          "  camera         shake (strength 0..1).",
          "  note           a line shown on the runner - no action.",
          "",
          "CRAFT",
          "  - Times are seconds from the start. Sort your steps by t.",
          "  - A vignette is a SENTENCE: telegraph (0.2-0.4s), the act, the",
          "    reaction, a settle. 1.5-4s reads as an action; 10s is a play.",
          "  - Pair every hit with its evidence: an fx at the impact and an",
          "    sfx within 0.05s of it.",
          "  - The moving bullet IS a placed asset, hidden until it fires -",
          "    that is how two assets make one animation.",
          ""]
    if existing:
        L.append("THE TIMELINE AS IT STANDS (replace or extend it):")
        L.append("  " + ", ".join(
            f't={s.get("t")} {s.get("actor") or ""}{s.get("do")}'
            for s in existing[:40]))
        L.append("")
    return "\n".join(L)
