<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# THE WORLD BUILDER ASK (SCENE JSON)

- **id**: `world-build`  ·  **group**: ROUND-TRIPS  ·  **kind**: round-trip
- **source**: `studio.prompts.world_prompt`
- **size**: 15,201 chars · **state**: live-baked
- Baked over your live library and worlds - the staged form (the catalog first, the folder's name page on request); the reply is pasted back in WORLD mode.
- Baked over a throwaway sample workspace (the three seeded demo assets a fresh workspace ships) at generation time - in the app this prompt bakes YOUR live library instead.

---

WORLD BUILDER - the studio's scene language, answered as ONE json block.

A world is a big canvas of blocks (the Core 12 forms) with placed
library assets on top, saved by name. You never write the block map
itself - you write OPERATIONS, and the studio applies them to the
named world and saves the result. Applying IS saving: the world on
disk is the world after your ops.

Answer with exactly this shape and nothing else:

{
  "format": "db.world.ops.v1",
  "world": "riverside camp",        // the world to build in (made if new)
  "size": [2000, 128, 2000],  // optional: resize the canvas, up to 2048x512x2048
  "sun": {"az": 45, "el": 55, "sky": 1.0, "exposure": 1.15},   // optional
  "materials": {"mossy_wall": "#5A7A4A"},   // optional: name -> hex colour
  "ops": [
    {"op": "let",   "var": "$h",  "value": 4},                     // CONTROL: set a variable
    {"op": "for",   "var": "$i",  "from": 0, "to": 7, "body": [           // CONTROL: a loop
      {"op": "place", "at": ["$i", 1, "$h"], "block": {"form": "cube", "mat": "planks"}}
    ]},
    {"op": "fill",  "from": [0,0,0],  "to": [63,0,63],  "block": {"form": "cube", "mat": "grass", "tex": "moss_lawn"}},
    {"op": "place", "at": [10,1,10],  "block": {"form": "stair", "mat": "stone", "ori": 3}},
    {"op": "erase", "at": [11,1,10]},
    {"op": "erase", "from": [4,1,4], "to": [8,3,8]},
    {"op": "paint", "at": [10,1,11], "mat": "planks", "tex": "oak_planks"},
    {"op": "texture", "mat": "grass", "tex": "moss_lawn"},   // material-wide, repaints every grass block
    {"op": "asset", "name": "watchtower", "at": [20,1,20], "rotY": 90, "scale": 1, "anim": "idle", "animSpeed": 1},
    {"op": "unasset", "name": "watchtower"},
    {"op": "sun", "az": 300, "el": 20, "sky": 0.6, "exposure": 1.3},   // sunset, mid-build
    {"op": "light.set", "az": 300, "el": 20, "sky": 0.6},   // the sun, under its lighting name
    {"op": "light.zone", "name": "forge_lamp", "at": [20,4,20], "radius": 10, "color": "#FFB56B", "intensity": 1.6, "anim": "flicker", "speed": 1.4},
    {"op": "light.zone", "name": "arena", "at": [32,6,32], "radius": 18, "color": "#9AD0FF", "intensity": 1.1, "anim": "pulse", "speed": 0.8, "size": 2.5},   // a BIG lamp: more visible, reaches farther, falls off softer
    {"op": "light.zone", "name": "forge_lamp", "off": true},   // remove a zone
    {"op": "light.scenario", "name": "dusk_raid", "save": true},   // snapshot the current sun+zones under a name
    {"op": "light.scenario", "name": "dusk_raid"},   // switch to it - sun AND zones, like a game mode
    {"op": "light.scenario", "name": "dusk_raid", "off": true},   // delete the definition
    {"op": "group", "name": "canopy", "from": [18,6,18], "to": [22,9,22]},
    {"op": "anim", "group": "canopy", "kind": "wind", "amp": 0.15, "speed": 1.2},
    {"op": "anim", "group": "canopy", "kind": "none"},   // stop it again
    {"op": "sfx",  "name": "boom",   "at": [20,1,20]},
    {"op": "vfx",  "name": "burst",  "at": [20,1,20], "scale": 2},
    {"op": "projectile", "name": "arrow", "from": [0,2,0], "to": [20,1,20], "speed": 90},
    {"op": "camera", "strength": 0.4},
    {"op": "clear"}
  ]
}

OPS
  place    one block at [x,y,z]. block = form + mat + optional ori
           + optional tex (the texture it is PLACED with) + optional
           yoff - the FLUSH-STACK LIFT, snapped to the stacking
           grid: the GCD of the forms' heights (0.25 of a block
           here), so quarters 0 / 0.25 / 0.5 / 0.75. A cube with
           yoff=0.5 sits flush on a slab below it; a slab on a
           plate at yoff=0.25. When placing BESIDE a raised block
           (same cell row), give the neighbour's yoff too, so the
           row stays flush instead of dropping to the floor.
  fill     every cell in the from..to box (inclusive); block as above.
  erase    one cell (at) or a box (from..to).
  paint    repaint blocks that already exist - at, a box, or
           group=<name>. mat and/or tex; tex=null strips to flat colour.
           This is the only retroactive change; a placed block keeps
           what it was placed with until you paint it.
  texture  bind a texture to a MATERIAL - every block of that material,
           existing and future, wears it. tex omitted/empty unbinds.
  clear    wipe every block (assets stay).
  asset    place a library asset at [x,y,z], rotY degrees, scale,
           anim = a clip that asset has (it plays in the world),
           animSpeed to pace it. Re-placing at the same spot moves it.
           THE NAME IS CHECKED EXACTLY: an id, the exact asset
           name, or a user alias - never a fuzzy match, never a
           wildcard, NEVER a random library asset. A name that
           misses fails the WHOLE paste with did-you-mean
           suggestions, so ask for a folder's name page instead of
           guessing. One paste places at most 250 assets (raise
           deliberately with "assetCap": N in the document header)
           - a loop that stamps asset ops dies at the budget line.
  unasset  remove a placed asset by name (exact, same rule).
  sun      the light rig, mid-build: az (0..359 around), el (height
           0..90), sky (day strength 0.1..4), exposure (display gain
           0.2..3). Any subset; the rest keep their values.
  light.set      the same sun fields as 'sun', named for lighting rounds.
  light.zone     a LOCAL light, placed and named like an asset:
           at [x,y,z], radius (reach, 1..64), color, intensity
           (0..4), anim = none | pulse | flicker | breathe | spin,
           speed (0.1..8), markerSize (0.5..10, default 1.75 - how
           BIG the zone's 3D marker reads in the viewport, separate
           from brightness and reach), size (0.25..8, default 1 - the
           lamp's PHYSICAL size: a size-2 lamp is twice the bulb and
           its light reaches farther and falls off softer, at the
           same power - this is how a light is made BIG and VISIBLE).
           off=true removes it by name.
           Re-placing a name moves it. These are the lights the
           operator can also place by hand in the LIGHTING card -
           same list, both sides.
  light.scenario  a named MODE combining sun + every zone + what
           everything was PLAYING (placed asset clips, group anims):
           save=true snapshots the CURRENT full rig under the name;
           a bare name switches to it (sun AND zones AND anims change
           together); off=true deletes it; clear=true deactivates.
           Scenarios are how a world carries dawn / storm /
           molten_night as one switch. (world.scenario is an alias.)
  group    name a box region of the canvas (from..to). Groups are what
           animate - a tree's canopy, a lantern, one wall segment.
  anim     give a group motion, or stop it (kind=none):
             wind    sway about the base - trees, banners, kelp
             bob     float up and down - lanterns, drones, buoys
             spin    turn about the vertical axis - turbines, signs
             pulse   breathe a scale - cores, hearts, power plants
             explode push every block away from the group centre -
                     the exploded diagram view, or the blast, by degree
           amp/speed/phase tune it (amp 0..2, speed 0..4).
  sfx      play a sound cue (named like the studio's sfx bank) - once,
           a moment, not saved.
  vfx      spawn a particle effect (spark, burst, ring, flash, smoke,
           trail, muzzle, beam, aura, debris) - once, not saved.
  projectile  a shot from one point toward another (or dir + speed) -
           once, not saved.
  camera   shake the camera (strength 0..1) - once, not saved.

CONTROL OPS - write it once, stamp it many times. A wall of 40
  identical rows is one loop, not 40 pasted ops. Variables start with
  $; arithmetic (+ - * / % and parentheses) works anywhere a number
  does - in at/from/to and inside nested blocks:
  The expression language knows numbers, $variables, + - * / % ( ),
  comparisons, and/or/not, and these functions ONLY: round floor ceil
  abs min max sqrt sin cos tan. Trig is in DEGREES (0..360 - the
  sun's convention, and 0..359 loop steps), so a round tower is
  "10+round(cos($a)*5)" with $a stepping 0..359. Any other text in an
  expression (Math.round, ^, other functions) FAILS THE WHOLE PASTE
  with the offending characters named - nothing is skipped silently.
  Coordinates round to the NEAREST cell (10.6 -> 11). A let may set
  plain text (a material name) as well as a number.
  let      {"op":"let","var":"$h","value":4} - set a variable (a number,
           "$other+1", or plain text like "brick").
  for      {"op":"for","var":"$i","from":0,"to":7,"step":1,"body":[...]}
           - runs body with $i = from, from+step, ... to (inclusive).
           step omitted is 1; negative counts down. Loops nest.
  while    {"op":"while","cond":"$i < 10","body":[...]} - while a
           condition holds. The body MUST change a variable the
           condition reads, or the loop never ends (capped at 10000
           passes, then it fails with that reason).
  if       {"op":"if","cond":"$i % 2 == 0","then":[...],"else":[...]} -
           pick a branch. else is optional.
  repeat   {"op":"repeat","times":4,"body":[...]} - a loop with no
           counter.
  Conditions: ==  !=  <  <=  >  >=  and  or  not. Values are numbers,
  $variables, arithmetic on them ("$i*2+1"), and the functions
  above (min($a,$b), round($x/2)).

FORMS (the Core 12) - cube, slab_half, plate_quarter, stair, slope_45,
  slope_corner, chamfer_edge, column, girder, corbel_arch,
  channel_trough, trim_edge. ori rotates the form (0..11 or 0..23
  depending on the form; 0 is upright, 1-3 are the 90-degree turns).

MATERIALS are names bound to colours. Built in: grass, dirt, stone,
  sand, wood, planks, brick, metal, glass, snow, water, lamp, slate,
  moss. Declare your own in the document's "materials" - a custom
  name used WITHOUT being declared renders the DEFAULT GREY, and the
  compiled preview card flags every undeclared name with its block
  count BEFORE anything is applied. Declare it or pass "color" on the
  op; never let a colour you meant be defaulted.
  Textures: a block may carry tex=<texture name> when placed, and the
  texture op binds one to a whole material. Ask for the texture round
  (db.world.tex.v1) if you want to see what exists; ops keep using
  material NAMES either way.

RULES
  - 1 unit = 1 block = 1 metre. y=0 is the ground. Build UP.
  - Stay inside the canvas: 0..size-1 on every axis. The canvas can
    be resized with the size field (up to 2048 x 512 x 2048; a fresh
    canvas is 2000 x 128 x 2000) - say the new size once at the top
    when a build does not fit. Big canvas ≠ fill it all: the world
    carries at most 160000 blocks, so fill only where something
    stands, or lay ground in strips.
  - A fill is capped at 160000 cells; split bigger terrain into
    strips (from..to bands, one band per op or per loop pass).
  - Stacked walls: fill the outline box with cube, then erase the
    interior - two ops instead of thousands of places.
  - Terrain reads better with 2-3 materials mixed by column parity.

BUDGET AND STOP - the guardrails. A reply that never ends is a
  reply that never runs:
  - Keep a reply under ~400 real ops (loops count as the ops they
    expand to). A build that needs more: build the FOUNDATION in this
    reply, say 'reply DONE - say continue for the next stage', and
    stop. The world is saved after every apply, so stages compose.
  - NEVER write the same shape twice by hand - that is what for and
    repeat exist for. If you feel yourself repeating a line, you are
    already past the point where a loop is the answer.
  - A while loop MUST change a variable its condition reads (a let
    inside the body). If it cannot, use for with a fixed range.
  - NEVER loop over all assets or invent unrequested asset
    placements. Place ONLY the assets the operator named or you
    proposed in your plan - a for loop that stamps asset ops over
    the catalog is exactly what the 250-asset budget exists to kill.
  - Output the json ONCE. No reprises, no second copy, no 'here it
    is again'. After the closing brace, stop.

SELF-CHECK - verify before you ship. The studio ships a checker:
  python checks/self_check_world.py <your-json-file>
  It dry-runs your document against the real studio (nothing is
  written): every op is validated, loops are expanded and counted,
  unknown assets and out-of-bounds cells are listed, the exact
  block varieties and asset counts are reported, and a top-down
  footprint of what the world would look like is printed. The
  studio's own paste door shows the same numbers (a compiled
  preview card) before anything is applied, and a batch over
  10000 blocks needs an explicit confirmation. The human runs the
  runs it on your file and pastes the report back; fix what it
  flags, then hand the ops over. Use it whenever the build is large,
  uses loops, or the operator asks for the self-check.

THE WORLD AS IT STANDS
  name: (a new world)
  canvas: 2000 x 128 x 2000 (raise it with a size field, up to 2048 x 512 x 2048; a fresh canvas defaults to 2000 x 128 x 2000)
  blocks placed: 0

THE LIBRARY, IN STAGES - a catalog first, names on request.
The library holds 2 placeable asset(s). This prompt carries
the FOLDER CATALOG (what lives where) and ONE PAGE of real names. That
keeps the prompt small at a library of any size - and it means you
SELECT BEFORE YOU PLACE, in stages:
  STAGE 1 (now):    read the catalog; if the names you need are on the
                    name page below, you can place them already.
  STAGE 2 (ask):    if the folder you need is NOT on the page, say so
                    in plain words - 'paste the names in <folder>/' -
                    and STOP. The operator's world panel has a
                    FOLDER NAME PAGES door that answers exactly that.
  STAGE 3 (build):  place only names you have actually seen. A name
                    you have not seen REJECTS the whole paste with a
                    did-you-mean list - the studio resolves asset
                    names EXACTLY (no fuzzy fallback, no random pick)
                    and one paste carries at most 250 placements.
  (If you can run queries yourself: GET /api/query?what=assets
   &folder=<f>&limit=150 gives the same page without asking.)

FOLDER CATALOG - every folder with what it holds:
  (unfiled)/  (2: model x1, prop x1)

NAME PAGE 1 (the first 2 of 2, alphabetical):
  coffee_mug [prop], stalker_mob [model]

STYLE: follow the style lock and palette the operator gave you.
LIGHT: sun az is degrees around, el is height (0..90), sky is day
  strength (0.1..4), exposure is the display gain (0.2..3). The sun
  op changes it mid-build; the top-level sun object sets it once.
MOTION: placed assets play the clip you name in their anim field;
  block structures move through groups + the anim op.
SAVING: automatic. Applying your ops IS the save - say what you
  built in one short line after the json if the operator asked.

If the request cannot be honoured, say so in plain words and return
no json.
