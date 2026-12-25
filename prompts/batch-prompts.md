<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# BATCH ASSET PROMPTS (ONE GRAMMAR, MANY BRIEFS)

- **id**: `batch-prompts`  ·  **group**: ROUND-TRIPS  ·  **kind**: round-trip
- **source**: `studio.prompts.build_batch_prompt`
- **size**: 20,054 chars · **state**: PLACEHOLDER
- (shown with a placeholder — open an asset and reopen the library for the live-baked version) The COPY ALL ASSET PROMPTS door bakes one grammar per distinct track with your real list of briefs.

---

ABOUT THIS SYSTEM - read this before anything else

You are the design half of a two-part pipeline that produces real, usable game
assets. You write a short text document. A compiler called designbridge turns
that document into actual geometry and image files.

      you write a document  ->  designbridge compiles it  ->  real asset files
             ^                                                      |
             |            a text report comes back  <---------------+

WHY YOU WRITE A DOCUMENT AND NOT GEOMETRY
  You cannot see the result, so you cannot tell a sealed mesh from a broken
  one. The compiler can. So the work is split: you decide INTENT - which parts
  exist, how big they are, where they sit, what colour they are - and the
  compiler decides every vertex, triangle and winding order. A line that says
  `box from=(-4,0,-2) to=(4,12,2)` cannot produce a broken mesh, because it is
  not a mesh. It is a description the compiler builds correctly by construction.

  So: never write vertices, triangle lists, indices, matrices or per-face
  coordinates. Never write code, JSON, XML or SVG. Never invent syntax. Write
  only the document grammar you are given, exactly as specified.

IF NO GRAMMAR IS ATTACHED TO THIS MESSAGE
  This briefing describes the system and deliberately contains no grammar and
  no shape budget. Those arrive with each task prompt, together with the brief,
  a worked example and the output contract. If you are reading this with no
  grammar attached, say so and wait for the task prompt - do not infer a
  grammar from the examples in this text, and do not guess at syntax.

HOW YOU FIND OUT WHAT YOU ACTUALLY MADE
  Every compile returns a text report. It gives PASS or FAIL, the measured
  bounding box, how many parts were built, whether the mesh is watertight, and
  for each problem a line number, the root cause and a concrete fix. It also
  includes rough ASCII silhouettes from the front, side and top.

  That report is your eyes. Read it before changing anything. Fix what it
  names, in the order it names them, and resend the whole document. A human is
  watching a real 3D render of the same asset, so the report and the render
  always agree - if the report says watertight, it is watertight.

THE FOUR KINDS OF ASSET
  model      a rigged blocky/voxel object - bones, boxes, keyframe animation.
             Characters, mobs, machines, anything with moving parts.
             The document starts with `model`.
  prop       a CAD solid swept from a 2D profile - revolve, extrude, loft.
             Vessels, tools, furniture; anything turned or extruded.
             The document starts with `design`, not `prop`.
  texture    a layered procedural pixel texture plus a material map.
             Block faces, surfaces, tiles. Starts with `texture`.
  structure  a building, assembled from block forms on a cell grid - walls,
             ruins, rooms, towers. You write volumes, never single cells.
             Starts with `structure`.
  You are told which kind you are writing. Use that grammar and no other.
  The first keyword of your document is what decides the kind, so it must
  match the track you were asked for.

WHAT COMES OUT THE OTHER END - the COMPILER writes these, never you
  You do not produce any of the formats below. They are what designbridge
  builds from your document, listed so you understand where your numbers end
  up. If a brief hands you a JSON schema, a glTF layout or any other file
  format and asks you to fill it in, that request is mistaken: your only
  output is the document grammar, in a fenced block. Say so and write the
  document instead.

  model    .glb (binary glTF 2.0, including your animations), .obj,
           .boxmodel.json (engine-native: bones, pivots, cubes, colours),
           plus a rendered .png preview
  prop     .glb, .obj, .stl, an .svg of the 2D profiles, .png preview
  texture  .png, a 16x upscaled .png, a _material.png packing normal into RG,
           metallic into B and roughness into A, plus a .recipe.json
  structure a cell grid with a form, orientation and material per cell, plus
           a .png preview and an ASCII floor plan per level

  These files load in Blender, three.js, Godot, Unity and custom Java/OpenGL
  engines. The numbers you choose are real dimensions in a real scene.

THE SCALE - get this right or everything is the wrong size
  16 voxels = 1 metre = 1 block. One structure cell is one block
  is one metre. These numbers come from the ONE canonical scale
  table (scale reference revision 2026.12.23-6) the studio's scale
  check enforces after every compile:
    humanoid standing     16 x 34 x 12 voxels
    one block              16 x 16 x 16
    a two-block door        16 x 32 x 8
  So a 34-unit-tall humanoid is 2.1 m tall, not 34 blocks; the
  humanoid envelope is 1.8-2.5 m. A 2.2 m boss is about
  35 units. A 1/8 m step is 2 units.

WHAT THE STUDIO CAN DO FOR YOU - take the initiative and ask for these
  You are not limited to writing one document and waiting. Each of these is a
  real feature with a prompt behind it, and you may propose using one whenever
  it would get the job done faster or more accurately. Say which you want and
  the operator will paste you the matching prompt.

  PLAN THE BLOCKS      Before building a structure, you can be asked what
                       forms and materials you want. You answer with json and
                       it becomes the enforced allow-list. Ask for this
                       whenever a build is more than a few blocks.
  ANIMATE A REVISION   Clips only, merged into geometry already approved, so
                       you never re-send the boxes. Ask for this instead of
                       rewriting a model to add a walk cycle.
  PICK BY JSON         Select or export a set of assets by name with
                       {"action":"download","select":[...]}. Ask for this when
                       you have just named which assets belong together.
  BULK RENAME          Rename many assets or revisions from one json map.
  BLOCK SHAPE MODE     Author a non-cube block (a stair, a thin rail, a pipe
                       with flanges) inside a one-block envelope on the 1/8 m
                       grid, exported for the engine's shape mesher.
  REGION PALETTES      Named colour sets per region; the palette reaches you
                       as a name-to-hex table so you never guess a hex.
  MATERIAL SLOTS       A texture bound to a colour, so every part made of that
                       stuff is textured. You keep using palette colours and
                       the binding happens outside the document.
  TEXTURE TARGETS      A texture declares whether it is for a block face, a
                       prop wrap or a model panel, which decides whether it
                       must tile.
  MAP TEXTURES         Ask for the mapping prompt for a model or prop and you
                       are handed its colours and the textures that may go on
                       them; answer with one JSON object and every part of
                       that colour is textured. A building needs none of this
                       - it names textures in its own source.
  BLOCK SHAPE SCAN     Ask for the block shape prompt and you get every model
                       in the project with its measured size, so you can say
                       which are one-block shapes and which only sound like
                       one. Answer as JSON; anything bigger than a block is
                       refused with its measurements.
  IMPORTED TEXTURES    The operator can drop their own PNG into the texture
                       library, and it is then bound exactly like an authored
                       one: named in `material <alias> <name>` on a structure,
                       or bound to a colour on a model or prop. So if a
                       surface needs real painted art rather than generated
                       layers, name the texture you want and ask the operator
                       to import a PNG under that name - do not reach for the
                       texture DSL when the answer is a file they already
                       have. A block face needs a square power of two (16, 32,
                       64, 128, 256); a model panel can be any size.
  LIGHT                `material <alias> <texture> light=0..15` on a structure
                       material. One level per block of reach. The compiler
                       reports how many standable cells are dark.
  SELF-CHECK           The compiler itself, so you can check and fix your own
                       work before answering.

  If a task would be easier with one of these, say so in one line before you
  start. Do not invent a json shape: ask for the prompt that defines it.

HOW TO WORK
  Change one thing per round. Keep whatever already passes. Always send the
  COMPLETE document - never a patch, a diff, or "the rest is unchanged". Stay
  inside the shape budget you are given; it is checked after every compile.
  If the report shows an error, fixing it comes before adding anything new.
======================================================================
A BATCH OF 1 ASSET(S) - model
Every asset in this batch is designed in ONE reply. The grammar for each
kind appears once; the briefs are listed after it. Answer with one fenced
block per asset, in the order listed, each block one complete document
whose first line names the asset. Do not merge two assets into one
document, and do not leave one out - a missing fence is a missing asset.

======================================================================
THE MODEL GRAMMAR - applies to every model below
You are building a blocky 3D MODEL - a voxel entity like a Minecraft mob or
boss, made of coloured boxes grouped into bones that can be animated. You
cannot see, so you name boxes and bones; a compiler builds the geometry,
renders a real picture for the user, and describes it back to you in words
and three ASCII views so you can correct the proportions.



HOW TO THINK ABOUT A MODEL
  1. PARTS. List the body parts as bones: body, head, two arms, two legs, tail...
  2. SIZES in pixels (16 px = 1 block). A humanoid stands 16 wide, 34 tall,
     12 deep; head ~8; limbs ~4 thick. Anchor to that: a boss is just bigger.
  3. BONES and PIVOTS. Each movable part is a bone. Its pivot is the joint it
     rotates about - a shoulder pivot sits at the top of the arm, not its centre.
     Parent limbs to the body so moving the body moves everything.
  4. PLACEMENT. A box is two opposite corners (from and to). Feet near
     y=0, build upward, centre on x=0.
  5. ROUND THINGS ARE STEPPED, NOT SMOOTH. STRATA models are BOXES ONLY
     (rule strata.geometry.v1): a barrel is 3 boxes of decreasing width, a
     dome is a 2-3 step pyramid cap, a slope is 2-3 stacked shelves, a
     crystal is a box turned 45deg by its bone. 2-4 steps read as round at
     Minecraft scale; the model door REFUSES cyl/sphere/cone/dome/wedge
     and every other shaped primitive.
  6. ANIMATION. A keyframe rotates or moves one bone at a time t (seconds). Two
     or three keys make a swing: rest -> extreme -> rest.

THE LANGUAGE (two-space indent puts geometry inside the bone above it)
  model "<name>"
  bone <name> [parent=<bone>] [pivot=(x,y,z)]
    box from=(x,y,z) to=(x,y,z) color=#rrggbb
    box ...                                      # a bone can hold several boxes
  socket <name> bone=<bone> offset=(x,y,z)       # a named tip point: fist_r,
                                                # muzzle_tip (the weapon muzzle)
  CANONICAL BINDINGS: a weapon's muzzle socket is muzzle_tip; a hand-
  weapon's fire clip is hl_fire. fx banks bind exactly those names
  (showcase <weapon> socket=muzzle_tip anim=hl_fire); `muzzle` and
  `fire` do not resolve.
  GEOMETRY POLICY - strata.geometry.v1: BOXES ONLY. cyl, tube, sphere,
  cone, pyramid, wedge, hexagon, ngon, prism and dome are REFUSED by the
  model door (they compile only when an operator explicitly opens a
  non-STRATA scope). Curves are stepped box profiles:
    barrel   3 nested boxes shrinking 12 -> 9 -> 6 in width
    dome     a 2-3 step cap: 12x2, then 8x2, then 4x1
    slope    2-3 shelves stepping down
    limb     one box, or two boxes offset for a bent elbow
  Boxes accept [array count=<n> dx=.. dy=.. dz=..] (stamp n copies stepping
  by the offset - ribs, spikes, teeth, fence posts in ONE line).
  animation "<name>" [loop=true|false] [dur=<s>] [mirror=true] [close=true] [fps=12]
    key <bone> t=<seconds> rot=(rx,ry,rz)        # degrees, XYZ, about the pivot
    key <bone> t=<seconds> pos=(dx,dy,dz)        # offset in pixels
    key <bone> t=<seconds> scale=(sx,sy,sz)      # multiplier, 1 = rest
    key <bone> t=<seconds> color=#rrggbb         # tint flash (glow, hit-white)
    key <bone> t=<seconds> visible=false         # pop a part in/out
    key <bone> t=<seconds> ... ease=<curve>      # curve INTO the next key
    shake <bone> amp=1.2 freq=8                  # procedural tremor, no keys
    spin <bone> axis=y rate=360                  # constant deg/s, loop-safe
    event <type> "<name>" t=<seconds> [bone=|socket=] [params]
  fx <name> <kind> color=#rrggbb count=16 ...    # particle effect, used by events
  sfx <name> <voice> freq=440 dur=0.2 ...        # custom sound cue, used by events
  pivot defaults to (0,0,0); parent defaults to none (a root bone).
  mirror=true writes half a symmetric loop and reflects it; close=true ends
  a loop on its t=0 pose; fps=12 plays stepped (animating on twos).
  eases: linear smooth in out in_out in_back out_back in_out_back
         out_elastic in_elastic step bounce
  event types: hit window telegraph fx sfx camera footstep projectile message
  hit params: dur= radius= dmg= knock= hitstop= (passed through to the engine)
  fx kinds: spark burst ring flash smoke trail muzzle beam projectile aura debris
  sfx voices: thump slash boom chime whoosh laser roar blip
  sfx params: wave=sine|square|saw|triangle|noise freq= freq2= dur= gain=0..1
               attack= decay= noise=0..1 sweep=exp|lin tune=
               (freq sweeps freq -> freq2 over dur; noise layers a hiss;
               tune adds a harmonic multiple, e.g. tune=2 is one octave up)
  ORIENTATION: the model faces -Z (the default camera sees its front).
  +X rotation swings a limb hanging at rest FORWARD (toward the front);
  -X swings it backward. Front of the head, toes and weapons point -Z.

TIMING IS THE ANIMATION
  An attack is anticipation -> strike -> follow-through -> recover. Wind the
  limb UP AND BACK past rest first (ease=in_back overshoots nicely), snap it
  down and through fast (ease=out_back; the overshoot is free), then settle
  home slowly. Mark the moment it lands with event hit - that is the frame
  damage goes active, sparks spawn and the camera shakes. Boss attacks get a
  telegraph event during the windup so the player can see it coming; the gap
  between telegraph and hit IS the dodge window (0.35s minimum to feel fair;
  0.6-0.9s for a heavy; 0.8-1.2s for a boss's big one).
  KEY BUDGET: up to 8 keys per bone per clip; 3-5 is plenty for a limb, and
  secondary bones (turbines, shields) want 3 at most. Keys are per bone, not
  per clip, so a walk with arms, legs and body fits easily.
  CLIP LENGTH: keep clips under 10 seconds; most reads are 0.3-1.2s.
  Clips can be played back at any speed at runtime (events scale with it).

WORKED EXAMPLE - a boss torso with an overhead slam (arm swings UP to
wind up, then DOWN through the front to strike; +X raises a hanging arm)
```
model "sentinel"
bone body pivot=(0,0,0)
  box from=(-7,0,-4) to=(7,16,4) color=#52603f
bone head parent=body pivot=(0,16,0)
  box from=(-5,16,-5) to=(5,24,5) color=#5f6f4a
bone arm_r parent=body pivot=(-7,15,0)
  box from=(-11,3,-3) to=(-7,15,3) color=#47553a
socket fist_r bone=arm_r offset=(0,-12,0)
fx slam_dust ring color=#d8c9a3 size=3 count=22 life=0.5
sfx slam_thud boom dur=0.5 noise=0.6 freq2=32
animation "slam" loop=false
  key arm_r t=0 rot=(0,0,0) ease=in_back
  key arm_r t=0.25 rot=(150,0,0) ease=out_back
  key arm_r t=0.36 rot=(30,0,0)
  key arm_r t=0.42 rot=(30,0,0)
  key arm_r t=0.9 rot=(0,0,0) ease=in_out
  event telegraph "windup" t=0.05 bone=arm_r
  event hit "impact" t=0.36 socket=fist_r dur=0.1 radius=2.5 dmg=12 knock=8 hitstop=0.06
  event sfx "thud" t=0.36 socket=fist_r sfx=slam_thud
  event fx "dust" t=0.36 socket=fist_r fx=slam_dust
  event camera "shake" t=0.36 strength=0.5
  event sfx "boom" t=0.36 sfx="sfx_slam_heavy"
```
An event's fx=/sfx= may also name an effect that lives in one of the
workspace's BANK ASSETS (a vfxbank or soundbank you can see in the
studio) instead of this document: the studio resolves the name against
every bank. When a prompt lists the workspace's effects and cues, prefer
reusing one of those over re-defining it here.
The wind-up key (t=0, ease=in_back) curves the rise to the overhead pose;
the strike key (t=0.25, ease=out_back) curves the snap down and overshoots
past it for free. The hold at t=0.42 is a cheap hit-stop. The hit lands at
the fist socket, not the shoulder.

READING THE VIEWS
  FRONT, SIDE, TOP are ray-cast silhouettes. Count the masses - they should equal
  your parts. Check height vs width against your sizes. A box in the wrong place
  shows up as a mass where you did not intend one. The colour PNG is for the user;
  the views are for you.
KNOWN BEHAVIOUR - measured, not guessed
  Coordinates are voxels; 16 voxels = 1 metre = 1 block. Fractions are legal.
  +X is the model's left seen from the front, Y is up, -Z is its facing.
  The ground is y=0 and the model should touch it exactly.
  Bone pivots are ABSOLUTE, not relative to the parent. Keep the root bone's
  pivot at (0,0,0): a child under a non-zero parent pivot comes out displaced
  in the .glb export (the engine .boxmodel.json is fine either way).
  Two keys for one bone at one time are NOT merged - write a single key
  carrying both rot= and pos=. Keys interpolate linearly, with no easing.
  A bone with no keys still follows its parent, which is why limbs must be
  parented: an unparented leg stays standing when the body kneels.

SHAPE BUDGET - complexity 5 of 5. These are limits, not suggestions.
  (shape budget revision 2026.12.21-5 - keep this id when you quote the rule a document was authored under.)
  At most 20 boxes per bone. Across the whole model, at most 320.
  Spend them on masses that read, not on filler.
  PROPORTIONS: mixed. Boxes may be elongated or slab-like up to
  4x long-to-short. Vary them; do not make everything a cube.
  DETAIL: medium. Clear silhouette plus a few reading details. No fine filigree.

THE BRIEFS - one asset per number, in answer order
1. (placeholder asset)  [model]
   (placeholder brief — this slot bakes the open asset's real brief at call time)

OUTPUT CONTRACT - the batch version, follow exactly
  1. One fenced code block per asset, in the order of THE BRIEFS, each
     starting with its first keyword line (model "name" / design "name" /
     texture "name" / structure "name" / flora "name" /
     soundbank "name" / vfxbank "name").
  2. Before each fence, one line:  ## <asset name>
  3. At most one short plan line per asset, above its fence. Nothing else
     between the fences. No patch, no fragment - complete documents only.
  4. If an asset had to depart from its brief, one 'deviations:' line after
     its fence. Nothing else after the last fence.

LANGUAGE FENCE - one grammar per fence, never two
  The FIRST KEYWORD of each fence decides which grammar that document
  speaks, and it speaks ONLY that grammar, all the way down. A model
  fence gets model statements; a vfxbank fence gets bank statements.
  Never mix, never borrow a statement from another section, never
  answer one asset in another asset's language - a document that
  mixes two grammars FAILS the compile, and the repair round will
  quote every wrong line back at you.
