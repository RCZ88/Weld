<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# THE STRUCTURE ASK (PER-ASSET ROUND TRIP)

- **id**: `track-structure`  ·  **group**: ASSET GRAMMARS  ·  **kind**: per-asset
- **source**: `studio.guides STRUCTURE_GRAMMAR (via prompt_manuals)`
- **size**: 11,514 chars · **state**: static reference
- The structure track's per-asset grammar - the same guides text the workbench teaches; the workbench bake adds the role, the scale anchors and the output contract around it at call time.

---

THE STRUCTURE GRAMMAR - write volumes, never cells

  structure <name> size=(x,y,z) seed=<n> [ground_extend=<n>]
      [waterline=<n>] [current=(dx,dz) strength=<0-3>]
      One per document, first line. size is the bounding volume in cells.
      seed makes every collapse and rubble pass repeatable.
      ground_extend=N (0-8) is the world-generation placement contract:
      how many cells the anchor reaches into the terrain below y=0.
      The tree specs' GROUND_EXTEND: 3 is ground_extend=3 here - never
      invent an attribute the grammar does not name.
      waterline=N declares the water surface at y=N: cells below it are
      submerged and the Archimedes buoyancy analysis runs (the
      tide-swept mangroves want this).
      current=(dx,dz) strength=S declares a prevailing current (0-3);
      the drag analysis checks the structure against it. Both optional.

  material <alias> <texture_name> color=#RRGGBB
      [density=<0.05-20>] [strength=<0.5-64>]
      Bind a name you will use below to a texture asset in the workspace.
      color is for the preview only; the texture is what the game shows.
      Declare every material before you use it.
      density/strength are the PHYSICS overrides (relative to water=1.0,
      and the mass one cell carries before crushing). Optional: a
      texture whose name carries a known keyword (stone, wood, iron,
      brick, kelp, glass, ...) already gets that material's numbers.

  room (x0,y0,z0) (x1,y1,z1) walls=<alias> floor=<alias> [ceiling=<alias>|none]
       [wallform=<form>] [floorform=<form>]
      A hollow box: four walls, a floor, optionally a ceiling. This is the
      main tool - most buildings are two or three rooms.

  door   <north|south|east|west> at=(u,v) width=<n> height=<n>
  window <north|south|east|west> at=(u,v) width=<n> height=<n> [every=<n>]
      Carve an opening out of the room declared immediately above. every=
      repeats the opening along that wall, which is how you get a row of
      windows in one line.

  fill (x0,y0,z0) (x1,y1,z1) material=<alias> [form=<form>] [ori=<n>] [hollow=true]
        [facing=<compass>] [axis=<x|y|z>] [flip=true]
      A solid or hollow block of cells. Roofs, platforms, plinths, buttresses.
      The orientation keys mean the same as on place=.

  colonnade (x,y,z) to=(x,y,z) material=<alias> [form=column] [every=<n>] [height=<n>]
      Evenly spaced uprights between two points.

  stairs (x,y,z) to=(x,y,z) material=<alias> [facing=<north|east|south|west>]
        [flip=true]
      A run of stair cells climbing from one point to another. facing= is
      semantic: the high edge points that way and the stair stays UPRIGHT
      (facing=east is ori 6, never the vertical flip the old map handed
      out). flip=true inverts the run - a descending stair.

  place (x,y,z) form=<form> material=<alias> [ori=<n>] [clad=<alias>]
        [cladmask=+X,-Z] [damage=0..3]
        [facing=<compass>] [axis=<x|y|z>] [flip=true]
      One cell, when nothing else fits. facing=/axis=/flip= say what the
      orientation MEANS (which way the high side points, which way a beam
      lies, upside-down) instead of a wire index; a numeric ori= keeps its
      frozen meaning and the two never mix.

  collapse <roof|walls|all> amount=0..1 [seed=<n>]
  rubble   amount=0..1 [material=<alias>] [y=<n>]
  damage   amount=0..1
      What turns an intact building into a ruin. collapse removes cells,
      biased toward the top; rubble scatters broken plates on the floor;
      damage raises the crack stage on what is left. All deterministic.

  clear (x0,y0,z0) (x1,y1,z1)
      Carve a box of cells away: interior doorways between abutting rooms,
      stairwells, mezzanines, recessed niches, skylights. The inverse of
      fill - it removes whatever occupies the box, walls included.

  zone "<name>" (x0,y0,z0) (x1,y1,z1) [kind=interior|exterior|roof]
        [level=<n>]
      Declare a named volume - each floor, wing and roof gets one. The
      viewer can slice by zone, and the report counts what each holds.

  light=0..15   (on a material line)
      An emitting material: lamp glowstone color=#FFD9A0 light=14. The
      engine propagates the level outward, one less per block. Emissive
      materials belong in every lit interior.

THE TWELVE FORMS - every cell is one of these, rotated

  cube           a full block                       ori 0 only
  slab_half      half height                        ori 0-5
  plate_quarter  quarter height, carries no load    ori 0-5
  stair          a step                             ori 0-11
  slope_45       a 45-degree wedge                  ori 0-11
  slope_corner   a corner wedge                     ori 0-23
  chamfer_edge   a cube with one edge cut           ori 0-11
  column         a square pillar, strong vertically ori 0-2
  girder         a thin beam, spans horizontally    ori 0-2
  corbel_arch    an arch haunch, extends a span     ori 0-11
  channel_trough a carved water channel             ori 0-11
  trim_edge      a thin edge moulding               ori 0-11

  An orientation outside a form's range is rejected. Cladding is only legal
  on faces that are full squares on the host form.

WHAT MAKES A BUILDING READ

  Massing before detail. Get the volumes right, then add a colonnade.
  A ruin reads as a ruin because of what is missing, not what is added:
  collapse the roof before you scatter rubble.
  Keep collapse amount at or under 0.5 - beyond that, pieces float with
  nothing holding them up, and the report will say so.

THE PHYSICS REPORT - the report checks your build's statics

  Every structure is analysed, and the checks can FAIL the compile:
  * TIPPING: the centre of mass (per-cell mass = form volume x material
    density) must project inside the support polygon (the convex hull
    of the ground-level cells). Top-heavy + narrow base = error.
  * CRUSH: the mass stacked above any cell must not exceed that cell's
    material strength. Heavy stone on balsa columns = error.
  * CANTILEVER: a horizontal run with nothing under it may reach
    2 cells (STD forms), 4 as girders, 1 for brackets/plates. Further
    needs a column or corbel under it.
  * BUOYANCY (when waterline=N): displaces water equal to the submerged
    volume; if it is lighter than that AND ground_extend=0, it floats
    free - declare ground_extend to anchor it.
  * CURRENT DRAG (when current=...): drag force 0.5*rho*Cd*A*v^2 at the
    windward face's centroid vs the restoring moment weight*margin;
    safety under 1.0 = the current tips it over.
  Design for them: wide footings under tall crowns, strong materials at
  the base, girder platforms within their 4-cell span, anchored roots
  for anything in water. The report prints every number it used.


NEW FORMS: ground_extend (a base flare for trunks and posts, ori=base) and diag_brace_45 (a 45 degree strut, ori names its facing). Semantic ori names work everywhere: slab_half ori=top, girder ori=along_z.

ARCHITECTURAL DOCTRINE - how to build professional structures

Avoiding compiler errors produces a watertight box, not a building. Work
down this ladder in order before writing a single statement.

1. MASSING & SILHOUETTE (60/30/10)
  Never one box with windows punched in. Plan three mass tiers:
  - Primary mass (~60%): the main hall, nave or workshop bay.
  - Secondary mass (~30%): an annex, stairwell tower, loading porch or
    side wing - ALWAYS lower or taller than the primary and offset by at
    least 2 cells, so the footprint reads L, T or stepped.
  - Tertiary accents (~10%): roof monitor, exhaust stack, entry canopy,
    buttresses, gantry frame.
  Prefer ODD widths and depths (9, 11, 13, 15, 17) on primary volumes so
  doors, gables and trusses align on a true centreline.
  Never end a building with a plain flat slab roof: step the roofline with
  at least two of - a parapet rim (slab_half/plate_quarter cap), an
  overhanging eave, a raised clerestory monitor, a slope_45 pitch, a stack.

2. BASE - SHAFT - CROWN (every facade reads in three bands)
  - BASE (y 0-1): heavier, darker material; a 1-cell foundation band or a
    projecting slab_half water-table skirt grounds the building.
  - SHAFT (y 2 to H-2): never more than 4 uninterrupted flat cells of one
    material on an exterior wall. Break walls into bays every 3-5 cells
    with corner piers, pilasters (column or a contrasting cube), belt
    courses, lintels and sill ledges.
  - CROWN (y H-1 to H): a contrasting trim band, overhang, corbel_arch
    bracket row or parapet coping caps every wall top.

3. LAYER THE PASSES (the compiler overwrites in document order - use it)
  Pass 1 foundation and floor slabs -> Pass 2 shell room volumes ->
  Pass 3 door/window openings (the floor under a door stays intact; still
  give thresholds a contrasting material) -> Pass 4 skeleton: piers,
  lintels over openings, slab_half sills under windows -> Pass 5 roof,
  parapet, clerestory, canopies, stacks -> Pass 6 interior built-ins that
  prove the room's purpose -> Pass 7 lighting -> Pass 8 a zone statement
  per floor/wing -> Pass 9 ruins only: sculpt the missing sections first,
  then collapse <=0.35, damage 0.2-0.45, and rubble with y= the floor
  level plus 1 so debris lands ON the floor, not under it.

4. MATERIAL DISCIPLINE (4-6 roles, wide value separation)
  1 plinth/foundation - darkest anchor   2 primary wall infill - mid-light
  3 frame/roof - a distinct warm or cool contrast
  4 interior floor - distinct from walls so plans read
  5 mechanical/accent - under 10% of cells
  6 emissive fixtures - light=12..15
  Pick preview colours with wide luminance separation. Three greys within
  25 RGB units of each other blur into mud in the render.

5. PLAYABLE PROPORTIONS
  Player clearance is 2 blocks. Ceils: >=3 air cells (room height >=5, and
  >=7 for workshops and halls). Personnel doors 2x3; industrial bays 3x4
  or 4x4. Keep >=2-cell walkways and >=3 cells of headroom above stairs.

6. BUILT-INS FROM THE CORE 12 (prove what happens inside)
  - Workbench: a fill row of cube cabinets under a slab_half top.
  - Drainage: a channel_trough inlaid flush in the floor, running from
    machine to wall.
  - Entry canopy: two column posts on a plinth step carrying a projecting
    slab_half awning, a sconce beneath.
  - Forge/hearth: a 3x3 hearth base with an emissive grate recessed into a
    thickened chimney breast that rises 2-3 cells past the roofline.
  - Clerestory: a smaller room atop the roof with continuous window strips.
  - Work zones: hazard trim_edge strips flush in the floor around bays.

7. LIGHTING ARITHMETIC
  Light falls 1 level per block (Manhattan) and is blocked by cube,
  slab_half, column, stair and slope forms; plate_quarter, girder,
  corbel_arch and trim_edge pass it. Horizontal lit radius at standing
  height: R = light_level - 8 - dy, dy = lamp height above standing level.
  A light=15 lamp 3 cells above standing height lights radius 4 (space
  them every 7-8 cells); a light=12 sconce at dy=2 lights radius 2.
  Never bury an emitter in solid cells - leave a face open to the air.

8. BEFORE YOU SEND - self-check
  [ ] 2+ interlocking masses and 1+ roof/silhouette feature (no lone box)
  [ ] exterior walls broken at least every 4 cells
  [ ] every non-cube form uses a verified ori (0 is upright; for a
      horizontal girder use ori=2, which runs along Z)
  [ ] a zone per floor/wing; every interior standable cell inside a lamp's
      radius; materials separated in value
