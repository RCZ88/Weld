<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# LIGHTING & UNITS

- **id**: `lighting`  ·  **group**: FOUNDATIONS  ·  **kind**: manual
- **source**: `studio.guides LIGHTING_GUIDE`
- **size**: 4,276 chars · **state**: static reference
- One-way reference manual - the same text the Manual Packer combines. Round-trip prompts are templates baked with your live library at call time; reference manuals are static.

---

LIGHTING IN THIS PIPELINE

THE UNITS - these are the real ones, not an analogy
  1 structure cell  =  1 STRATA block  =  1 metre  =  16 voxels
  Model and prop coordinates are in voxels, so a 32-tall model is 2 m tall.
  Light is measured per block, so a structure's light numbers and a model's
  size numbers are on the same scale: 16 to 1.

THE LIGHT SCALE
  Light level runs 0 to 15, whole numbers only, and loses exactly ONE level
  per block it travels. There is no inverse-square falloff and no colour
  bleed: the level is a count of blocks remaining.

  There are TWO channels, like the engine's own model: block light from
  emitters, and DAYLIGHT from the sky. A cell's level is the brighter of
  the two. Daylight is 15 over every cell with open sky above it and seeps
  sideways at one level per block, so an overhang or a doorway still gets
  light part-way in. A build lit only by daylight is NOT dark at noon - say
  so instead of filling every room with lamps. Places that need lamps:
  basements, interiors behind two or more corners, anything at night.

      material lamp glowstone color=#FFD9A0 light=14

  That lamp is level 14 at its own cell, 13 one block away, 12 two blocks
  away, and reaches 0 fourteen blocks out. So `light=N` means "lights N
  blocks of open air". Pick the number from the distance you want covered:

      light=15   floods a 15 m radius. A forge mouth, a rift, a reactor.
      light=14   the standard bright lamp. A room up to ~28 m across.
      light=10   a wall sconce. Comfortable for a 20 m hall.
      light=7    a dim ember. Exactly at the dark threshold - see below.
      light=4    barely visible glow. Decorative, not useful.
      light=0    emits nothing. This is the default for every material.

WHAT BLOCKS LIGHT
  Light is stopped by a cell whose form fills half the cell or more - a cube,
  a slab, a chamfered block. It passes through a form declared open (grates
  and bars) and through thin forms like a quarter plate, losing the usual one
  level per block. It does not bend around corners: light that leaves a room
  through a doorway continues down the corridor, one level per block, and a
  room with no opening and no lamp inside it is pitch black however bright
  the room next door is.

  So lighting an interior means putting an emitter INSIDE it. A window does
  not let your own lamps in.

THE DARK THRESHOLD
  A standable cell - empty, with something solid under it and headroom above
  - at or below level 7 counts as dark. The compiler reports this directly:

      40 of 121 standable cells at or below level 7 (33% dark)
      darkest standable cell is level 4

  Read that line. It is the one measurement that says whether a build is
  actually lit. If a brief asks for a lit interior, aim for 0 dark standable
  cells; if it asks for a half-ruined hall where something could lurk, some
  dark cells are the point - say so rather than lighting it by accident.

HOW TO LIGHT A BUILD
  1. Count the span first. A hall 20 blocks across needs an emitter within
     10 blocks of its far corners, so one level-14 lamp in the middle covers
     it and two level-10 sconces on opposite walls also do.
  2. Put emitters where they would really be: sconces on walls at head height
     (y of the floor plus 2 or 3), furnace mouths at floor level, ceiling
     fixtures under the roof slab.
  3. An emitter is a normal cell with an emitting material, so it still needs
     to obey support rules and still occupies its cell.
  4. Light the stairs and the doorways. They are where dark cells hide.
  5. Then read the LIGHT block in the report and fix what it says. Adding one
     lamp and recompiling is cheap.

COLOUR
  `color=` on the material is the block's own colour and also the colour of
  the light it casts. A warm lamp is `#FFD9A0`, a furnace `#FF6A1A`, a gloom
  crystal `#4A1C6B`. Keep these inside the region palette like any other
  colour; an emitter is not an excuse for a new hue.

WHAT YOU DO NOT WRITE
  No light probes, no lightmaps, no shadow settings, no intensity in lumens
  or watts, no falloff curves, no ambient or exposure values. The only
  lighting control is `light=0..15` on a material. The renderer and the
  engine derive everything else from the propagated levels.
