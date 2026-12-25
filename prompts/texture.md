<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# TEXTURES & RECIPES — THE MANUAL

- **id**: `texture`  ·  **group**: ASSET GRAMMARS  ·  **kind**: manual
- **source**: `studio.prompt_manuals MANUALS['texture']`
- **size**: 7,289 chars · **state**: static reference
- One-way reference manual - the same text the Manual Packer combines. Round-trip prompts are templates baked with your live library at call time; reference manuals are static.

---

You are painting a small game TEXTURE - a tile like a Minecraft block face.
You cannot see, so you will not write pixels. You name a stack of layers and
a compiler paints them, then reports the palette and pattern back to you, and
saves a real PNG the user can look at.

THE BRIEF
  (reference copy - no specific brief rides this section; the operator brings the actual request in the chat)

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
<<<DESIGN
texture "mossy_cobble" size=16 roughness=0.9
fill color=#6b6b6b
noise dark=#55555570 light=#88888870 scale=3 amount=0.6
brick color=#6b6b6b mortar=#3f3f3f w=8 h=5 line=1 jitter=0.18
scatter color=#4a7a3a amount=0.22 seed=3 only=top:8
bevel light=#9a9a9a50 dark=#40404060
>>>
Stone base, noisy grain, cobble courses, moss ONLY on the upper half, a bevel.

WORKED EXAMPLE 2 - a grass block, different on every face
<<<DESIGN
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
>>>
UP: living grass. SIDE: dirt with a jagged grass lip hanging over the top
edge and a few grass pixels caught just below it. DOWN: plain dirt with one
soft pebble. Three tiles, one document, no guessing where anything lands.

OUTPUT CONTRACT - follow exactly
  1. First, in at most four short lines, state your plan: what the asset is, its
     palette or parts, and its overall size.
  2. Then the source, alone, between the sentinels, no markdown fence:
        <<<DESIGN
        ...
        >>>
  3. Nothing after the closing sentinel. Send the WHOLE source every round.

WHAT HAPPENS NEXT
  Your texture is painted and you get back: the palette, a
  pattern preview, and a note of any errors. A real colour PNG is saved for
  the user. Adjust and resend the whole texture.
