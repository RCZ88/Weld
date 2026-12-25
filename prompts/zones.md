<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# INTERIOR ZONES (PER-STRUCTURE ASK)

- **id**: `zones`  ·  **group**: ROUND-TRIPS  ·  **kind**: per-asset
- **source**: `studio.prompts.zones_prompt`
- **size**: 1,651 chars · **state**: PLACEHOLDER
- (shown with a placeholder — open an asset and reopen the library for the live-baked version) Zones are for structures that compile.
- PLACEHOLDER copy: the in-app library bakes this against the open asset - open one and view it there.

---

Add interior ZONES to the structure "(placeholder structure)". Do not change the building.

Return ONLY `zone` lines. No materials, no rooms, no boxes, no place.
Anything else you send will be ignored.

SYNTAX
  zone "<name>" (x1,y1,z1) (x2,y2,z2) kind=interior|exterior|shell|roof level=N

WHAT A ZONE IS FOR
  It names a part of the building so it can be looked at on its own:
  a floor, a room, a stairwell, the outer shell. The viewer shows one
  zone at a time and fades the rest, which is how you see inside.

RULES
  kind=interior  a space people occupy. These are what you look into.
  kind=shell     the outer walls and roof as one piece. Give exactly one,
                 covering the whole footprint, so the viewer can hide it.
  kind=roof      the top, if it is worth hiding separately from the shell.
  kind=exterior  a balcony, a platform, a yard - outside but part of the build.
  level=N        storey number from the ground up, 0 for the ground floor.
                 Two zones on the same storey share a level.
  Zones may overlap; the shell overlaps everything by design.
  Name them as a person would: "ground floor", "furnace room",
  "upper gallery", "stair shaft". Not "zone_1".

THE BUILDING YOU ARE ANNOTATING is 2000 x 128 x 2000 (x by height by z).
Occupied heights: none
Use the heights to find the floors: a run of solid cells with empty
space above it is a storey.

WORKED EXAMPLE
zone "ground floor" (0,0,0) (19,5,19) kind=interior level=0
zone "furnace room" (12,0,2) (19,5,9) kind=interior level=0
zone "upper gallery" (0,6,0) (19,10,19) kind=interior level=1
zone "outer shell" (0,0,0) (19,11,19) kind=shell level=0
