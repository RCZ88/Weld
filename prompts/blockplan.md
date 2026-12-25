<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# PLAN THE BLOCKS (STRUCTURE BLOCK PLAN ASK)

- **id**: `blockplan`  ·  **group**: ROUND-TRIPS  ·  **kind**: round-trip
- **source**: `studio.prompts.blockplan_prompt`
- **size**: 3,562 chars · **state**: live-baked
- The block-plan ask for a structure. Baked with your library's real textures and the studio's resolved style lock; the instruction slot is a placeholder - the PLAN THE BLOCKS door bakes the operator's instruction at call time.

---

PLAN THE BLOCKS FIRST - do not write the building yet.

You are about to build a structure. Before any geometry, decide what you
need to build it WITH and answer with one json block and nothing else.

WHAT IS BEING BUILT
  (placeholder instruction — the PLAN THE BLOCKS door bakes the operator's instruction here at call time)

THE TWELVE FORMS - every block shape the engine has
  cube             1 orientations   STD       fills 1.0   blocks light   - the default solid block
  slab_half        6 orientations   STD       fills 0.5   blocks light   - half height - floors, ledges, table tops
  plate_quarter    6 orientations   NON_LOAD  fills 0.25  blocks light   - quarter height - thin panels, catwalks, trim
  stair           12 orientations   STD       fills 0.75  blocks light   - a step - the only form that climbs
  slope_45        12 orientations   STD       fills 0.5   blocks light   - a 45 degree ramp - roofs, buttresses
  slope_corner    24 orientations   STD       fills 0.33  blocks light   - the corner piece that turns a slope
  chamfer_edge    12 orientations   STD       fills 0.97  blocks light   - a cut corner - softens a hard edge
  column           3 orientations   COLUMN    fills 0.56  blocks light   - a central post - load bearing, light passes around it
  girder           3 orientations   SPAN      fills 0.14  light passes   - a horizontal beam - spans a gap
  corbel_arch     12 orientations   BRACKET   fills 0.5   light passes   - a stepped bracket - arches, overhangs
  channel_trough  12 orientations   STD       fills 0.63  blocks light   - an open channel - gutters, pipes, fluid runs
  trim_edge       12 orientations   NON_LOAD  fills 0.06  light passes   - decorative edging - never load bearing
  natural_column   1 orientations   COLUMN    fills 0.52  blocks light
  ground_extend    1 orientations   STD       fills 0.78  blocks light
  diag_brace_45   12 orientations   BRACKET   fills 0.35  blocks light

  Pick the fewest that do the job. A build that only needs cube, slab_half
  and stair is easier to read and cheaper to place than one using all
  twelve. Only `stair` climbs; only `column`, `girder` and `corbel_arch`
  carry a span; `trim_edge` never bears load.

TEXTURES AVAILABLE - bind materials to these names and no others
  rusted_iron  #52525B #9A3412 #B45309 #27272A

  material <alias> <one of the names above> color=#RRGGBB
  The color is for the preview only; the texture is what the game shows.

ANSWER IN THIS SHAPE
{
  "forms": ["cube", "slab_half", "stair", "column"],
  "materials": [
    {"alias": "wall",  "texture": "soot_iron_plate", "color": "#3A3F45"},
    {"alias": "floor", "texture": "foundry_grate",   "color": "#22252A"},
    {"alias": "lamp",  "texture": "glowstone",        "color": "#FFD9A0", "light": 14}
  ]
}

RULES
  forms     only names from the twelve above, spelled exactly.
  alias     a short lowercase name you will use in the building, e.g. `wall`.
  texture   a name from TEXTURES AVAILABLE, or a new name you want created.
            Say in a sentence after the json which ones do not exist yet.
  color     hex, from the palette above when there is one.
  light     0-15, only on a material that glows. Leave it out otherwise.
            One level per block of reach: 14 lights 14 blocks of open air.
  Four to eight materials is usually right. One per distinct surface, not
  one per part: all the plating is one material.

I will hold you to this list. The build prompt will state it back and a
document using anything outside it is rejected, not corrected.
