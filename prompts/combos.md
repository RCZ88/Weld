<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# SEQUENCES (ANIMATION COMBOS) — THE MANUAL

- **id**: `combos`  ·  **group**: MOTION & LOOK  ·  **kind**: manual
- **source**: `studio.prompt_manuals MANUALS['combos']`
- **size**: 5,676 chars · **state**: static reference
- One-way reference manual - the same text the Manual Packer combines. Round-trip prompts are templates baked with your live library at call time; reference manuals are static.

---

SEQUENCES (ANIMATION COMBOS) - chained clips as one named preset

A SEQUENCE (the studio also calls it a COMBO) is a NAMED, ORDERED LIST
OF STEPS over the clips an asset ALREADY has: jump -> fall -> land as
one playable preset, no new keys authored. Each step names a clip that
rig really has, plays it at its own speed, can wait a beat before it
starts, can freeze a beat at its end, and can fire a VFX and an SFX
when it starts - through the same door a clip's events use, so the
particles, the audio and the log chips behave exactly alike. A
sequence never edits the clips themselves. It rides the asset as
METADATA: the model document and the exported bytes are untouched, the
presets show in the ANIMATE panel's sequences list and on the asset's
SETUP card (PLAY / EDIT / DELETE per combo, plus the NEW COMBO
editor), play from the stage bar's sequences chip, and can be authored
by a plan step {"op": "sequence", "assets": [...], "combos": <list> or
"text": <a strata.animcombo.v1 reply>, "replace": <bool>}.

THE JSON - format strata.animcombo.v1. One object; give a rig as many
combos as it deserves (combat, movement, emotes), the operator plays
each by name:
  {
    "format": "strata.animcombo.v1",
    "combos": [
      {
        "name": "jump_land",
        "label": "Jump - Fall - Land",
        "loop": false,
        "steps": [
          { "clip": "jump", "speed": 1.0, "vfx": "dust_puff", "sfx": "jump" },
          { "clip": "fall", "speed": 0.8, "sfx": "wind" },
          { "clip": "land", "speed": 1.2, "delay": 0.15, "hold": 0.15,
            "vfx": "dust_puff", "sfx": "slam" }
        ]
      },
      {
        "name": "heavy_strike",
        "label": "Wind-up - Strike - Recover",
        "loop": false,
        "steps": [
          { "clip": "windup", "speed": 0.55, "sfx": "creak" },
          { "clip": "strike", "speed": 1.25, "hold": 0.1,
            "vfx": "hit_spark", "sfx": "slam" },
          { "clip": "recover", "speed": 0.9, "delay": 0.2 }
        ]
      }
    ]
  }

THE FIELDS (the apply validator enforces every one of these)
  format   must be exactly "strata.animcombo.v1".
  combos   the list. A combo needs 1-32 steps, no more, no fewer.
  name     required. Lowercased, anything outside [a-z0-9_-] becomes
           "_", edges are stripped - "Jump Land!" saves as jump_land.
           Two combos of the same name in one reply: the later wins.
  label    optional human name for cards and chips, kept to 80 chars.
  loop     true replays the whole chain from the first step when it
           ends.
  steps    the ordered list. Per step:
    clip   REQUIRED - a clip the rig really has (the judging rule
           below decides what happens when it does not).
    speed  playback multiplier, ANY value 0.25-2 (0.55 for a heavy
           wind-up, 1.25 for a fast jab; the editor's chips offer
           0.25/0.5/0.75/1/1.25/1.5/2). Missing or unreadable = 1;
           outside the range clamps to the nearest end. A
           whole-sequence speed slider (0.25x-2x) rides on top while
           it plays.
    delay  optional seconds the step WAITS before it starts, 0-3
           ("wait" is accepted as an alias). 0 = it starts the beat
           the previous step ends; while it waits, the pose holds
           where the previous step ended.
    hold   optional seconds frozen at the step's END, 0-3.
    vfx    optional effect name, fired when the step starts,
           anchored on the model the same way a clip event is. Not
           one of this asset's own effects? It still fires (via the
           pattern bank) and the apply reports a note.
    sfx    optional sound cue, fired when the step starts.

THE JUDGING RULE (one rig or a batch - never a silent skip)
  Every asset is judged against ITS OWN compiled clips:
  - a combo whose steps name a clip that rig does not have is SKIPPED
    for that rig and reported with the missing names (and the clips
    the rig does have); every combo the rig CAN play still applies.
    When none of the set survives, that asset is a FAIL row and
    nothing is written for it.
  - an asset with no compiling model revision is a FAIL row.
  - the batch apply sends the SAME set to every ticked rig; the batch
    ask covers up to 16 rigs and lists each rig's real clips - with
    durations, its effect names and its cue names - under its own
    "@asset <name>" line, so one reply can carry per-rig combos.
  - inside a plan, a {"op": "sequence"} step is judged the same way:
    a rig that cannot fully play a sequence is refused with the
    missing names, and the step fails.

REPLACE OR MERGE
  By default a reply MERGES by name: a combo with the same name as an
  existing one overwrites it, all others stay, and the stored set is
  kept sorted by name. "replace": true in the apply payload swaps the
  asset's whole combo set for the new list - and an empty list with
  replace is an explicit wipe. The paste doors preview first (dryRun):
  validated, reported, written only on the operator's click.

HOW AN AI ANSWERS A COPY-THE-ASK PROMPT
  The ask (COPY THE ASK - the ANIMATE panel's sequences section or the
  SETUP card) teaches this grammar over the rig's REAL clip list.
  Reply with ONE JSON object, format strata.animcombo.v1 - fenced or
  bare, the paste door takes the object between the first { and the
  last }. Use ONLY clip names the ask listed for that rig, and prefer
  its listed effect and cue names: an invented clip name gets that
  combo skipped and reported, never silently dropped. For a batch ask,
  write one combo block per rig, each under its own "@asset <name>"
  line, so the studio can file each rig's combos onto that rig alone.
