<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# BLOCK SHAPES (THE CANDIDATES ASK)

- **id**: `blockshapes`  ·  **group**: ROUND-TRIPS  ·  **kind**: round-trip
- **source**: `studio.prompts_batch.blockshapes_prompt`
- **size**: 1,902 chars · **state**: live-baked
- Baked over your live structures' block-shape candidates - the reply is pasted back into the block-shape door.
- Baked over a throwaway sample workspace (the three seeded demo assets a fresh workspace ships) at generation time - in the app this prompt bakes YOUR live library instead.

---

Decide which of these assets are BLOCK SHAPES.

Return ONLY one JSON object, in a ```json fence.

SHAPE
  {
    "format": "strata.blockshapes.v1",
    "shapes": [
      {"asset": "iron_stair", "blockShape": true,  "reason": "one block, a step"},
      {"asset": "guard_drone", "blockShape": false, "reason": "a creature, not a block"}
    ]
  }

WHAT A BLOCK SHAPE IS
  A model that occupies ONE block and is placed in the world like a
  block: a stair, a slab, a rail, a pipe segment, a fence post, a
  ladder rung. Not a thing that stands in the world - a creature, a
  prop, a machine, a vehicle - and not a building.

THE TEST, IN THIS ORDER
  1. Is it no bigger than one block? One block is 16 voxels on every
     axis, so its extent must be 16 or less in x, y and z. Anything
     larger is not a block shape, whatever it looks like.
  2. Would a player place MANY of them, as terrain or structure,
     rather than one of them as an object?
  3. Is it the same every time it is placed? A block shape has no
     variants and no pose.
  Fail any one and it is false.

THE ASSETS, WITH THEIR MEASURED SIZE IN VOXELS
  16 voxels = 1 metre = 1 block. Trust these numbers over the name.
  stalker_mob  (12.0x32.0x8.5 voxels, BIGGER than one block, authored at [-6.0, 0.0, -4.5] - needs offsetting, currently off)

SIZE IS NOT PLACEMENT
  'needs offsetting' means the shape is small enough but was built
  somewhere other than the 0..16 corner. That is a fix, not a
  disqualification: judge it on the size and say true if it is a
  block shape. The operator moves it.

RULES
  Judge every asset listed; leave none out.
  An asset BIGGER than one block MUST be false, even if its name
    says stair or slab - say so in the reason.
  Near-duplicate names (foo, foo_3a66, foo_9191) are revisions of
    one thing; judge them the same way unless the sizes differ.
  Keep each reason under twelve words.
