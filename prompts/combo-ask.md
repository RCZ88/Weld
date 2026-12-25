<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# THE SEQUENCES ASK (PER-RIG COMBO ASK)

- **id**: `combo-ask`  ·  **group**: MOTION & LOOK  ·  **kind**: per-asset
- **source**: `studio.storage.meta anim_combos_prompt`
- **size**: 1,440 chars · **state**: live-baked
- Baked against the open rig's real clips, effects and cues.
- Baked against the sample workspace's seeded demo asset - in the app this bakes against YOUR open asset.

---

ANIMATION COMBOS - sequence the clips these rigs ALREADY have.

A combo is a NAMED, ORDERED LIST OF STEPS over a rig's existing clips:
- each STEP names a clip that rig really has, its own speed (ANY value
  0.25-2, e.g. 0.55 for a heavy wind-up or 1.25 for a fast jab), an
  optional delay (seconds it WAITS before it starts - the beat between
  steps), an optional hold (seconds to pause at the step's end), an
  optional vfx (this rig's effect names, or any evocative name -
  dust_puff, spark_burst) and an optional sfx cue fired when the
  step starts.
- combos play step after step: jump -> fall -> land, windup -> strike ->
  recover, and so on. loop=true makes the whole sequence repeat.
- give several combos per rig where they make sense (combat, movement,
  emotes); the operator plays each by name.

Reply with ONE JSON object, format strata.animcombo.v1, like:
  {
    "format": "strata.animcombo.v1",
    "combos": [
      {
        "name": "jump_land",
        "label": "Jump - Fall - Land",
        "loop": false,
        "steps": [
          { "clip": "jump",  "speed": 1.0, "vfx": "dust_puff", "sfx": "jump" },
          { "clip": "fall",  "speed": 0.8, "sfx": "wind" },
          { "clip": "land",  "speed": 1.2, "delay": 0.15, "hold": 0.15,
            "vfx": "dust_puff", "sfx": "slam" },
          { "clip": "windup", "speed": 0.55, "sfx": "creak" }
        ]
      }
    ]
  }
@asset stalker_mob
  clips: lunge (0.5s)
