<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# RESTYLE (BATCH STYLE APPLY)

- **id**: `restyle-batch`  ·  **group**: ROUND-TRIPS  ·  **kind**: round-trip
- **source**: `studio.prompts.restyle_prompt`
- **size**: 32,822 chars · **state**: live-baked
- Baked over your live library and the resolved style lock - the restyle ask (sources not embedded in this read-only view; the RESTYLE door embeds them).
- Baked over a throwaway sample workspace (the three seeded demo assets a fresh workspace ships) at generation time - in the app this prompt bakes YOUR live library instead.

---

A BATCH RESTYLE ROUND - 3 ASSET(S) in the library
Every asset below is being restyled under one art direction. Keep each
asset's identity - what it IS stays what it is - and re-express it under
the style lock below. Answer with one fenced block per asset; the studio
files each as the asset's next revision.

======================================================================
THE PROP GRAMMAR - applies to every prop below
You are designing a real three-dimensional object. You cannot see, and you will not
write any mesh, vertex list or coordinate soup. You will write a short declarative
design document, and a compiler will build it, measure it, and describe it back to
you in words and ASCII silhouettes so you can correct it.



HOW TO THINK ABOUT A SHAPE YOU CANNOT SEE

You have no eyes, so do not try to imagine a picture. Work down this ladder
instead. Each rung is a question with a short written answer, and the answers
produce the design almost mechanically.

  1. FUNCTION. What must this object do, hold, resist or fit? Name the one
     surface that does the real work - the rim you drink from, the face that
     bolts to the wall, the bore the shaft passes through. Everything else is
     in service of it.

  2. GENERATING VIEW. Of the three views, which single 2D outline defines the
     object? Say it out loud: "seen from the front, its cross-section is ...".
     If you cannot finish that sentence, you do not understand the shape yet
     and you must break it into smaller parts that you can.

  3. CONSTRUCTION STRATEGY. Match the answer above to one operation:
       the same cross-section all the way along  -> extrude
       spun around one axis                      -> revolve
       one shape blending into another           -> loft
       genuinely separate pieces                 -> several solids in assembly
     Decide this before you write any number.

  4. DIMENSION ANCHORS. Write the three overall dimensions in millimetres,
     anchored to something real from the reference list. Then derive the inner
     dimensions from the outer ones by subtracting a wall token, never by
     guessing both independently - that is how walls end up 0.3mm or 11mm.

  5. TOLERANCE AND WALL. Any two parts that must mate need a clearance token
     between them ($clear.slip for a lid, $clear.press for a pin). Any
     material that must survive needs at least $wall.std. Use the tokens; they
     encode what actually prints.

  6. VERIFY, DO NOT TRUST. Compile the design and read the report. You are
     reading three things: did it close into a solid, are the measurements the
     ones you intended, and do the three silhouettes match the sentence you
     wrote at rung 2.

READING THE ASCII VIEWS
  Three orthographic views. Each character is one ray fired through the solid,
  and the shade is how much MATERIAL that ray passed through - not how far
  away the surface is. '.' none, ':' thin, '#' middling, '@' the most.
  That one detail is what lets you see inside: a hollow part shows a bright
  rim of wall around a dim middle, because the ray through the middle crosses
  only two thin walls while the ray through the rim travels along them.

  FRONT is the elevation: check height against width, and the outline.
  SIDE shows depth: a part that looks identical in FRONT and SIDE is
       rotationally symmetric - right for a mug, wrong for a bracket.
  TOP is the footprint: check symmetry, and where the holes sit.

  Read them in this order:
    - How many separate masses do you count? It should equal your part count.
    - Is the widest point where you intended it?
    - Is the part hollow where it should be hollow? Look for the bright rim
      and dim centre. A uniformly bright mass means your cavity never got
      made - the most common silent failure there is.
    - Is anything floating, with nothing beneath it?
    - Compare the printed extents under each view against the three
      dimensions you committed to. Numbers beat impressions.

  The views cannot tell you about surface finish, colour or beauty. They can
  tell you whether you built the object you described. That is what they are
  for.

THE LANGUAGE (complete - there is nothing else)

Every design is a plain-text document. One statement per line. Two-space
indent puts a shape inside the profile above it. '#' starts a comment.

  design "<name>" units=mm          first line, once

  profile <name>                    a 2D shape, the source of all 3D
    <shape>                           exactly one outer shape
    hole <shape>                      zero or more holes inside it

  solid <name> from=<profile> extrude h=<mm> [taper=<deg>] [twist=<deg>]
  solid <name> from=<profile> revolve [angle=<deg>] [segments=<n>]
  solid <name> loft from=<profA> to=<profB> h=<mm>

  assembly                          optional; omit it and every solid sits at 0
    part <solid> [at=(x,y,z)] [rot=(rx,ry,rz)] [scale=<n>] [mirror=x|y|z]

  note "<text>"                     record a decision you made on purpose

SHAPES usable as an outer shape or as a hole
  circle  r=<mm>           or d=<mm>
  ellipse rx=<mm> ry=<mm>
  rect    w=<mm> h=<mm>    [r=<corner radius>]
  slot    w=<mm> h=<mm>              fully rounded ends
  ngon    n=<sides> r=<mm>
  poly    (x,y) (x,y) (x,y) ...      closed outline, counter-clockwise
  path    (x,y) (x,y) ...            OPEN polyline, only for revolve
  all shapes also take  at=(x,y)  rot=<deg>  segments=<n>

VALUES
  numbers are millimetres          40        40mm      2.5
  design tokens                   $wall.std    $m3.hole    $clear.slip
  arithmetic                      40-$wall.std*2        (0,0) (40-2.4,0)

THE THREE OPERATIONS, AND WHEN EACH ONE IS RIGHT
  extrude   the shape is constant along one straight direction.
            brackets, plates, enclosures, keycaps, gears, signs, boxes.
            taper gives draft angle; twist gives a spiral column.
  revolve   the object has one axis of rotational symmetry.
            mugs, vases, bottles, bowls, knobs, wheels, lampshades, lenses.
            angle<360 leaves a wedge, useful for cutaway views.
  loft      the cross-section changes from one shape to another.
            adapters, funnels, tapered handles, round-to-square transitions.

HOLLOW OBJECTS - the single most important technique
  There is no 3D boolean subtract. You get hollow parts by putting the void
  into the 2D profile, which is more reliable and always watertight.

  For extrude: give the profile a hole.
      profile tube
        circle r=20
        hole circle r=20-$wall.std      # a 2.4mm-walled tube
      solid body from=tube extrude h=60

  For revolve: walk the pen around the whole cross-section. A revolve always
  spins about the vertical axis Z; in its profile x is the RADIUS and y is the
  HEIGHT, and x=0 is the spin axis. To lay the result on its side, rotate the
  part in the assembly: part body rot=(0,90,0).
  Go up the outside, across the rim, down the inside, then back to the axis:
      profile mug_section
        path (0,0) (40,0) (40,95) (40-$wall.std,95) (40-$wall.std,$wall.std*2) (0,$wall.std*2)
      solid body from=mug_section revolve segments=72
  That is a mug: 80mm across, 95mm tall, 2.4mm wall, 4.8mm floor.

ASSEMBLY IS PLACEMENT, NOT FUSION
  Parts are positioned next to each other, never merged. Two parts that
  occupy the same space are reported as an error of intent, not fused into
  one shape. So: everything that must be ONE piece of material must come
  from ONE profile. Use the assembly for things that really are separate
  pieces - a lid and a box, a handle pinned to a body, a repeated boss.

DESIGN TOKENS - named values that encode real manufacturing limits.
Prefer a token to a number you invented.
  $wall.thin=1.2  $wall.std=2.4  $wall.thick=3.2  $wall.structural=4.8
  $clear.press=0.05  $clear.slip=0.2  $clear.loose=0.4  $clear.sloppy=0.8
  $fillet.sm=1.0  $fillet.md=3.0  $fillet.lg=6.0  $fillet.xl=12.0
  $m3.hole=3.4  $m3.tap=2.5  $m3.head=6.0  $m3.nut=5.5
  $m4.hole=4.5  $m4.tap=3.3  $m4.head=8.0  $m4.nut=7.0
  $m5.hole=5.5  $m5.tap=4.2  $m5.head=10.0  $m5.nut=8.0
  $grip.finger=22.0  $grip.hand=45.0  $grip.thumb=20.0
  $layer=0.2
  $nozzle=0.4
  $overhang.max_deg=45.0

DIMENSION ANCHORS - use these so your sizes are believable
  Hand: palm width 85, comfortable grip diameter 30-45, finger thickness 18.
  Mug: 80 dia x 95 tall, handle opening 35 x 55, wall 3 when printed.
  Phone 160 x 75 x 8.  Credit card 85.6 x 54.  AA cell 14.5 dia x 50.5.
  Pen 9 dia x 140.  Water bottle 70 dia x 250.  Mouse 115 x 62 x 38.
  USB-C cutout 9.0 x 3.2.  M3 screw: 3.4 hole, 6.0 head.  Wall plate 70 x 115.
  Chair seat 450 high, 400 deep.  Desk 730 high.  Door handle 1000 high.
  Print bed 220 x 220 x 250 - anything larger must be split.

  State the overall size in millimetres BEFORE writing any line of the design.
  An object that comes back 9mm tall when you wanted 95 is the most common
  failure of all, and the MEASUREMENTS block will catch it.

THE SIX FAILURES THAT ACTUALLY HAPPEN, AND WHAT CAUSES THEM
  "part is not a closed solid"      a poly whose points double back and cross,
                                    or an extrude pointed at an open path.
                                    Simplify the outline, keep it convex if
                                    you can, run the points once around.
  "wall ... too thin to print"      you chose the inner and outer size
                                    independently. Derive one from the other:
                                    hole circle r=20-$wall.std
  "parts interpenetrate"            you expected assembly to fuse or subtract.
                                    It does neither. Move the part, or rebuild
                                    the shape as one profile with holes.
  "whole design is only 9mm"        you thought in centimetres or in no unit
                                    at all. Everything is millimetres.
  TOP view is a solid disc          your revolve path never came back down the
                                    inside, so you made a plug, not a vessel.
  "floats above z=0"                an at=(x,y,z) with a z you did not intend,
                                    usually copied from another part.

WORKED EXAMPLE -- a mug, built the right way
```
design "Coffee Mug" units=mm
note "80 dia x 95 tall, 2.4 wall: anchored to a real mug"
profile body_section
  path (0,0) (40,0) (40,95) (37.6,95) (37.6,4.8) (0,4.8)
profile handle_ring
  slot w=18 h=58
  hole slot w=18-$wall.std*2 h=58-$wall.std*2
solid body from=body_section revolve segments=72
solid handle from=handle_ring extrude h=10
assembly
  part body at=(0,0,0)
  part handle at=(44,0,50) rot=(90,0,0)
```
The body is one revolve, so the cavity is real geometry and the part is
watertight. The handle is a separate piece, because it is a separate
piece. The numbers come from the anchor list, and the wall comes from a token.
KNOWN BEHAVIOUR - measured, not guessed
  A part accepts at=, rot=, rotate=, scale= and mirror= - rotation and
  mirroring are available on this track, unlike the voxel model track.
  Fractional values are legal everywhere a number is.

INDUSTRIAL DESIGN DOCTRINE - how to build professional props

Amateur props are naked primitives: sharp boxes, dead-flat barrels. Real
manufactured objects show ergonomics, edge transitions, thickness
hierarchy and assembly logic. This is how to get there without booleans.

1. FORM HIERARCHY (70/20/10 + an area of rest)
  - Primary form (70%): the macro silhouette, anchored to real-world
    millimetres. It must read in all three ASCII views at a glance.
  - Secondary forms (20%): collars, spouts, cages, handles, flanges, lids,
    viewports, hoods, weighted bases - the functional character.
  - Tertiary details (10%): chamfers, panel seams, grip grooves, cooling
    slots, $m3.hole/$m4.hole fastener holes, ribs, cap bosses.
  - AREA OF REST: keep 40-50% of primary surfaces clean. Concentrate the
    details at functional junctions - rims, grips, mounts, vents - so the
    eye has somewhere to land.

2. THE NO-NAKED-PRIMITIVE LAW
  No razor-sharp 90 degree edges, no featureless barrels.
  - Every revolve path is a set of deliberate stations: (1) foot/toe-kick
    - a 1.5-3mm recessed shadow gap or bottom chamfer; (2) main body with
    a slight taper, belly or waist - a 2-4mm radius shift turns a tube
    into a vessel; (3) articulation - raised bead rings 1.5-2.5mm proud,
    or grip grooves 1.5mm deep where a hand holds it; (4) shoulder/neck -
    a 45 degree chamfer or stepped collar; (5) a rolled or chamfered rim
    of 3+ points, never a knife edge; (6) an inner cavity mirroring the
    outer contour inward by $wall.std or $wall.thin, so the wall stays
    uniform and TOP view shows a bright rim around a dim interior.
  - Every extrude rounds its exterior corners (rect r=$fillet.md, or slot
    / ngon) unless it mates flush at a butt joint; taper=2..6 for cast or
    moulded housings; add hole circle/slot/rect cutouts for vents,
    windows and screw clearance.

3. BEVELS AND SEAMS WITHOUT BOOLEANS - tiered stacking and 3-stage lofts
  - Bevelled housing: loft (w-4,d-4) to (w,d) over h=2, extrude the core
    (w,d) for h=H-4, loft back in over h=2; stack at z=0, 2, H-2. Zero
    interpenetration, a real chamfered housing.
  - Recessed panel seam: a 1-2mm necked-in gasket ring (width or radius
    reduced 1.5-2mm) between body and cap reads as a precision seam.
  - Smooth transitions: loft an ngon n=8 grip into a circle collar, or a
    rounded rect base into a tapered nozzle.

4. ZERO-INTERPENETRATION ASSEMBLY MATH
  Parts never share volume. Compute every placement from cumulative
  dimensions: vertical stack z_next = z_prev + h_prev (contact) or
  + $clear.slip (removable); concentric fit R outer, R - $clear.slip inner
  (removable) or R - $clear.press (pressed); radial hardware on a bolt
  circle with R_bolt - strut_r >= inner_body_r + 1.0; every base part
  starts at z=0 and every supported part's bottom Z equals its support's
  exact top Z.

5. ERGONOMICS AND VISUAL STABILITY
  Anchor grips and controls to hands: $grip.hand=45, $grip.finger=22, at
  least 28mm inside clearance for gloved fingers. Base width >= 60% of the
  widest upper section so the prop looks bottom-weighted. Give at least
  two "how it works" tells: a fastener ring, vent slots, a carry bail,
  knurling, a pressure collar, mounting ears.

6. READ YOUR OWN VIEWS BEFORE SENDING
  FRONT vs SIDE: unless radially symmetric they must differ meaningfully.
  CAVITY: every hollow vessel shows a bright rim (@/#) around a dimmer
  interior (: .) in TOP view. PROPORTION: width:depth:height against the
  real object - never accidentally 10x too small.

======================================================================
THE TEXTURE GRAMMAR - applies to every texture below
You are painting a small game TEXTURE - a tile like a Minecraft block face.
You cannot see, so you will not write pixels. You name a stack of layers and
a compiler paints them, then reports the palette and pattern back to you, and
saves a real PNG the user can look at.



HOW TO THINK ABOUT A TEXTURE
  1. MATERIAL. Name the real material (mossy stone, oak planks, rusted iron).
  2. BASE COLOUR. One fill colour it mostly reads as.
  3. VARIATION. What breaks up the flat fill? noise for grain, brick/planks for
     courses, scatter for specks (moss, rust), veins for ore.
  4. DEPTH. bevel or an outline to fake edges and read at 16px.
  5. MATERIAL MAP. metallic (0 = non-metal, 1 = metal) and roughness (0 = mirror,
     1 = matte) go on the texture line; the compiler derives the normal map.
  Keep the palette tight - 6 to 16 colours reads as clean pixel-art.
  WHY TEXTURES TURN OUT GRAINY - and the rule that prevents it: noise and
  veins are unwrapped lattice noise, which on a 16x16 tile reads as muddy
  pixel static and shows a grid seam at the tile edges. So: NEVER use noise
  or veins on mechanical, armour or mob plating. Build clean pixel art from
  fill + ramp + staggered brick/rect seams + crisp spot rivets + hand-placed
  px specular highlights and rust flecks - and when an organic surface
  (chitin, bark, concrete, moss) genuinely needs noise, say wrap=true so it
  tiles without the seam.

THE LANGUAGE (one statement per line, '#' starts a comment)
  texture "<name>" size=16 [metallic=0..1] [roughness=0..1]
  then any number of layers, painted in order:
    fill     color=#rrggbb
    noise    dark=#rrggbbaa light=#rrggbbaa scale=<px> amount=0..1 [seed=N]
             [only=<region>]   # grain confined to a region - see SPATIAL CONTROL
    gradient from=#.. to=#.. dir=v|h
    ramp     stops=(0:#111418, 0.5:#3A3F45, 1:#C9D4DE) dir=v|h|d
             # a real multi-stop ramp - three or more colours in one pass
    brick    color=#.. mortar=#.. w=<px> h=<px> line=1 [jitter=0..1]
    planks   color=#.. mortar=#.. h=<px> line=1
    checker  a=#.. b=#.. size=<px>
    stripes  a=#.. b=#.. size=<px> dir=v|h
    scatter  color=#.. amount=0..1 size=1 [seed=N] [only=<region>]
    veins    color=#.. scale=<px> amount=0..1 [seed=N] [only=<region>]
    dither   color=#rrggbbaa amount=0..1 [only=<region>]
    bevel    light=#rrggbbaa dark=#rrggbbaa [width=1]    # fake raised edge
    outline  color=#.. [width=1]
  SPATIAL CONTROL (2026.12.15-4) - put every boundary exactly where you
  mean it, instead of hoping noise lands there:
    band y=A..B color=#.. [edge=crisp|jagged|soft] [amp=1] [seed=N]
             # a horizontal stripe over rows A..B inclusive; x=A..B is
             vertical. jagged displaces the FAR edge by +/-amp pixels per
             column (deterministic); soft mixes one 50/50 row at the edge.
             THE grass-side move: dirt below, a jagged grass lip on top.
    spot at=(x,y) r=<px> color=#.. [edge=crisp|soft]  # a disc at exact
             coordinates - knots, rivets, ore clusters, eyes
    rect x=A y=B w=W h=H color=#..  # an exact rectangle - plates, screens
    px at=(x,y) color=#..           # one single pixel - the last 1% detail
    only=<region> on noise/scatter/veins/dither, where a region is
             top:R  bottom:R  left:C  right:C  y=a..b  x=a..b (pixels,
             inclusive). scatter under only=y=5..15 never touches the top.
  SEAMLESS TILING (2026.12.16-6) - organic surfaces that must tile:
    noise ... wrap=true    # toroidal lattice: pixel 15 meets pixel 0 with
    veins ... wrap=true    # NO seam - moss, bark, chitin, concrete tile
                           # edge-to-edge. Without wrap, keep noise away
                           from the tile edges or the grid seams show.
  PER-LAYER PBR (2026.12.16-6) - matte iron with polished brass rivets and
  glowing filaments in ONE tile. The header metallic=/roughness= are the
  tile-wide defaults; rect, spot, band, px and grid may override them per
  pixel, and emissive= paints a glow mask exported as <name>_emissive.png:
    rect x=2 y=2 w=3 h=3 color=#B89B5E metallic=1.0 roughness=0.25
    spot at=(10,10) r=2 color=#1CE8FF emissive=0.9
    band y=13..15 color=#3A3F45 roughness=0.9
  THE ASCII GRID (2026.12.16-6) - paint every single pixel deterministically
  in 17 lines. The legend names each symbol's colour; the grid block is
  then one line per row, one character per pixel. A space leaves the pixel
  as it was (grids compose over the layers below):
    legend .=#292F34 r=#B89B5E c=#1CE8FF
    grid
    ................
    ..rrrr....cc....
    (16 rows of 16 characters, exactly)
  FACES (2026.12.15-4) - one texture, different tile per side of the block:
    face up      # everything after this line paints the UP tile
    face side    # the four lateral faces share ONE tile
    face down
    face all     # back to the base stack (rarely needed)
    A face does NOT inherit the base stack - write each face complete.
    A grass block: face up = grass top; face side = dirt with a jagged
    grass band at the top edge; face down = plain dirt. Exports one PNG
    + material per face (<name>_up.png, <name>_side.png, <name>_down.png).
  Colours are #rgb, #rrggbb, #rrggbbaa, or names (moss is not a name - use a hex).
  An 8-digit hex ends in an alpha byte: #4a7a3a80 is half-transparent.
  A bad range, a bad only=, a bad stop list - each is an ERROR naming the
  line, never a silently widened region.

WORKED EXAMPLE 1 - mossy cobblestone (single tile)
```
texture "mossy_cobble" size=16 roughness=0.9
fill color=#6b6b6b
noise dark=#55555570 light=#88888870 scale=3 amount=0.6
brick color=#6b6b6b mortar=#3f3f3f w=8 h=5 line=1 jitter=0.18
scatter color=#4a7a3a amount=0.22 seed=3 only=top:8
bevel light=#9a9a9a50 dark=#40404060
```
Stone base, noisy grain, cobble courses, moss ONLY on the upper half, a bevel.

WORKED EXAMPLE 2 - a grass block, different on every face
```
texture "grass_block" size=16 roughness=0.95
face up
fill color=#5FA83B
noise dark=#4C8A2F light=#72C24E scale=5 amount=0.4
face side
fill color=#7A5A3A
noise dark=#6B4E32 light=#8A6B47 scale=6 amount=0.3
band y=0..2 color=#5FA83B edge=jagged amp=1 seed=2
scatter color=#4E7D32 amount=0.10 only=top:4
face down
fill color=#7A5A3A
noise dark=#6B4E32 light=#8A6B47 scale=6 amount=0.3
spot at=(8,8) r=1.5 color=#5C4530 edge=soft
```
UP: living grass. SIDE: dirt with a jagged grass lip hanging over the top
edge and a few grass pixels caught just below it. DOWN: plain dirt with one
soft pebble. Three tiles, one document, no guessing where anything lands.
KNOWN BEHAVIOUR - measured, not guessed
  These layers DO tile seamlessly: fill, brick, checker, stripes, scatter,
  gradient, dither. brick staggers its rows by half a brick by default.
  These DO NOT tile: noise, veins (both use unwrapped lattice noise), and
  bevel, outline, border (they draw on the edges of the tile itself).
  A muddy repeating texture is almost always a noise layer seaming at every
  edge. For variation that tiles, use scatter, dither, or brick jitter=.
  Use bevel or outline only on a tile meant to read as one panel - a plate,
  a sign, a hatch - never on ground or wall.
  veins amount= is a THRESHOLD, not a density: 0.12 is the default, 0.25 is
  already a wash, 0.5 floods the whole tile one colour.
  SPATIAL CONTROL (2026.12.15-4): band y=a..b puts a stripe EXACTLY over
  rows a..b inclusive - edge=jagged amp=N displaces its far edge by
  +/-N pixels per column, deterministic (the grass-side lip). spot at=(x,y)
  r=R paints a disc at exact coordinates; rect x= y= w= h= an exact
  rectangle; px at=(x,y) one pixel; ramp stops=(0:#.., 0.5:#.., 1:#..) a
  multi-stop gradient dir=v|h|d. only=<region> confines noise/scatter/
  veins/dither to top:R, bottom:R, left:C, right:C, y=a..b or x=a..b.
  A bad range or a bad only= is an ERROR naming its line - never a
  silently widened region.
  FACES (2026.12.15-4): `face up` / `face side` / `face down` split the
  document into per-face tiles (a grass block is up=grass, side=dirt
  with a jagged grass lip, down=plain dirt). A face does NOT inherit the
  base stack. Only one face's stack is painted per tile; the exports are
  <name>_up.png, <name>_side.png, <name>_down.png and the studio binds
  them per face in the viewport.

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

WHAT 'RESTYLE' MEANS HERE
  - The lock above is the contract: palette, materials, wear, silhouette.
  - Silhouette and proportions may shift to obey it; the asset's purpose
    and name must not. A barrel is still a barrel.
  - Keep every asset's own functional parts - handles, lids, eyes, wheels.
  - A texture asset restyles as palette + layer character, not as a new motif.

THE ASSETS - one per number, in answer order
1. coffee_mug  [prop]
2. rusted_iron  [texture]
3. stalker_mob  [model]

OUTPUT CONTRACT - the restyle version, follow exactly
  1. One fenced code block per asset, in the order above, each starting
     with its first keyword line (model/design/texture/structure/flora/
     soundbank/vfxbank) and the SAME name.
  2. Before each fence, one line:  ## <asset name>
  3. At most one short line per asset on what the new style changed.
  4. Complete documents only - never a patch, never a fragment.
