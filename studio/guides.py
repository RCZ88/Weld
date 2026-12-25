"""Long prompt text constants (pure text, no logic)

Split from the original single-file studio_server.py; the code is unchanged,
only reorganised. See studio/README_STUDIO.md for the module map.
"""

import argparse
import base64
import datetime
import io
import json
import os
import re
import shutil
import sqlite3
import struct
import sys
import urllib.error
import urllib.request
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from studio.styles import CANONICAL_ANCHORS, KIND_SIZES, SCALE_REV


def _scale_section() -> str:
    """(2026.12.23-6) THE SCALE, quoting the canonical table's own numbers
    (studio/styles.py: CANONICAL_ANCHORS / KIND_SIZES) - no duplicated
    digits here, so the guide the AI reads, the prompts it is given and
    the scale check that judges it can never disagree."""
    blk = CANONICAL_ANCHORS["block_vox"]
    w, h, d = CANONICAL_ANCHORS["humanoid_vox"]
    dw, dh, dd = CANONICAL_ANCHORS["door_vox"]
    lo, hi = KIND_SIZES["humanoid"]["range"]
    return "\n".join([
        "THE SCALE - get this right or everything is the wrong size",
        f"  {blk} voxels = 1 metre = 1 block. One structure cell is one block",
        "  is one metre. These numbers come from the ONE canonical scale",
        f"  table (scale reference revision {SCALE_REV}) the studio's scale",
        "  check enforces after every compile:",
        f"    humanoid standing     {w} x {h} x {d} voxels",
        f"    one block              {blk} x {blk} x {blk}",
        f"    a two-block door        {dw} x {dh} x {dd}",
        f"  So a {h}-unit-tall humanoid is {h / blk:.1f} m tall, not {h} blocks; the",
        f"  humanoid envelope is {lo}-{hi} m. A 2.2 m boss is about",
        f"  {int(round(2.2 * blk))} units. A 1/8 m step is {blk // 8} units.",
    ])


SYSTEM_CONTEXT = ("""ABOUT THIS SYSTEM - read this before anything else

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
"""
    + "\n" + _scale_section() + "\n\n"
    + """WHAT THE STUDIO CAN DO FOR YOU - take the initiative and ask for these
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
""")



# ======================================================================
# STYLE SPEC GENERATOR
# ----------------------------------------------------------------------
# A round trip: ask a model to turn a loose description of an art
# direction into a structured spec, then ingest that spec. The known keys
# drive the Shape Controls; everything else - extra rules, notes, keys the
# schema never anticipated - is folded into the style lock text rather
# than discarded, so nothing the model thought worth saying is lost.
# ======================================================================

STYLE_SPEC_PROMPT = """Turn the art direction below into a style specification for a
game-asset pipeline.

THE ART DIRECTION
  {brief}

Answer with ONE fenced JSON block and nothing else:

```json
{{
  "name": "short name for this style, e.g. STRATA industrial mobs",
  "palette": {{
    "base":   "#rrggbb",
    "shadow": "#rrggbb",
    "accent": "#rrggbb",
    "<any other role you need>": "#rrggbb"
  }},
  "complexity": 3,
  "symmetry": "none | mirror-x | mirror-z | radial",
  "proportions": "cubic | mixed | elongated",
  "detail": {{
    "level": "low | medium | high",
    "notes": "what detail means here in words - what gets detailed and what stays plain"
  }},
  "surface": "how surfaces are treated: flat blocks, panel seams, rivets, wear...",
  "silhouette": "what the outline has to do to be recognisable at a distance",
  "materials": "what the thing reads as made of",
  "forbid": ["things this style never does"],
  "rules": [
    "One hard rule per line. Be concrete and checkable by eye.",
    "Name real numbers where they matter, e.g. 'mobs 16 units wide max'.",
    "Say what is forbidden as well as what is required."
  ],
  "notes": "Anything that matters but does not fit a field above."
}}
```

WHAT THE FIELDS MEAN
  complexity   1-5. A budget on how many parts an asset may use.
               1 is a bold silhouette, 3 is a normal game asset, 5 is a boss.
  symmetry     Whether assets must mirror, and about which axis.
  proportions  cubic keeps every box chunky (max 2:1 long-to-short);
               mixed allows slabs and elongated forms up to 4:1;
               elongated removes the cap entirely.
  detail       Both a level and a sentence. The level sets the budget;
               the sentence is restated to the model every round, so it is
               where "detailed" actually gets defined for this project.
  surface      Surface treatment. A palette says what colour a thing is;
               this says what it looks made of and how worked it is.
  silhouette   What the outline must achieve. The one rule that survives
               being viewed from across the map.
  forbid       Hard bans. These are the most useful lines in a style lock,
               because drift shows up as things creeping back in.
  rules        The part that does the real work. These are restated to the
               generating model on every single asset, so write them as
               standing law, not as a description of one asset.
  palette      Hex colours with a role name each. Roles are free-form; use
               whatever the art direction actually needs.

RULES FOR YOUR ANSWER
  Valid JSON only - double quotes, no trailing commas, no comments.
  Add extra top-level keys if the art direction needs them; they will be
  kept as notes rather than dropped, so do not force detail into a field
  where it does not belong.
  Do not invent an art direction that was not asked for. If the brief is
  thin, keep the spec small and say what you assumed in "notes".
"""



STYLE_KNOWN_KEYS = {"name", "palette", "complexity", "symmetry", "proportions",
                    "detail", "rules", "notes",
                    # A style is more than a palette. These carry the part a
                    # colour list cannot: how dense the forms read, how the
                    # surface is treated, what the silhouette must do, and what
                    # is banned outright. Each becomes a locked rule line.
                    "surface", "silhouette", "forbid", "materials"}



# Behaviour that is not in the grammar reference and that models have
# repeatedly guessed wrong. Measured against the compiler, not inferred.
# Kept short on purpose: this is the shortlist of things that actually bite,
# not a second manual.
STRUCTURE_GRAMMAR = """THE STRUCTURE GRAMMAR - write volumes, never cells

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
"""


# (2026.12.15-1) SECTION-SCOPED STYLE PROMPTS - the paste should not be
# for all of it. Each style-settings card owns one section of the spec;
# its AI door teaches ONLY that section's schema, carries the section's
# CURRENT values, and asks for just those fields back. The client merges
# the answer into the spec it already holds and re-derives the lock, so
# a palette round can never clobber the rules or the budget.
STYLE_SPEC_SECTIONS = {
    "palette": {
        "fields": "palette",
        "shape": '{ "palette": { "base": "#rrggbb", "shadow": "#rrggbb", '
                 '"<any other role>": "#rrggbb" } }',
        "what": 'palette - hex colours with a role name each. Roles are '
                'free-form; include ONLY the roles this art direction '
                'changes (missing roles keep their current colours).',
    },
    "budget": {
        "fields": "complexity, symmetry, proportions, detail.level",
        "shape": '{ "complexity": 3, "symmetry": "none | mirror-x | '
                 'mirror-z | radial", "proportions": "cubic | mixed | '
                 'elongated", "detail": { "level": "low | medium | high" } }',
        "what": 'the shape budget - complexity 1-5 (1 bold silhouette, '
                '3 normal, 5 boss), the symmetry axis, the proportion '
                'cap, and the detail level. Include only the fields the '
                'art direction changes.',
    },
    "prose": {
        "fields": "name, surface, silhouette, materials, forbid, rules, notes",
        "shape": '{ "name": "...", "surface": "...", "silhouette": "...", '
                 '"materials": "...", "forbid": ["..."], "rules": ["..."], '
                 '"notes": "..." }',
        'what': None,   # filled below - the long one
    },
}

_STYLE_SECTION_HEADER = """Turn the art direction below into the {label} part
of a style specification for a game-asset pipeline. THIS ROUND IS ONLY THE
{label} - do not answer with the whole spec, do not invent other fields.

THE ART DIRECTION
  {brief}

WHAT THIS SECTION CARRIES RIGHT NOW (change only what the direction needs)
  {current}
"""


def style_section_prompt(section: str, brief: str, current) -> dict:
    """One section's AI round as text, or None if the section is unknown.
    `current` is whatever the client says the section carries now (JSON
    or text) - shown so the AI edits rather than reinvents."""
    meta = STYLE_SPEC_SECTIONS.get(str(section or "").strip().lower())
    if not meta:
        return None
    cur = (json.dumps(current, indent=1) if isinstance(current, (dict, list))
           else str(current or "(nothing set yet)"))
    L = [_STYLE_SECTION_HEADER.format(
        label=section.upper(), brief=brief or "(none given - ask the "
        "operator what this section should be, or propose a sensible "
        "default and say so in notes)", current=cur)]
    if section == "prose":
        L.append("THIS SECTION'S FIELDS - the words half of the style:")
        L.append("  name        short name for this style")
        L.append("  surface     how surfaces are treated: flat blocks, "
                 "panel seams, rivets, wear...")
        L.append("  silhouette  what the outline must achieve at a distance")
        L.append("  materials   what the thing reads as made of")
        L.append("  forbid      hard bans - the most useful lines in a "
                 "style lock, because drift shows up here first")
        L.append("  rules       standing law, restated on every asset - "
                 "concrete, checkable, real numbers where they matter")
        L.append("  notes       anything that matters but fits no field")
        L.append("  Include only the fields the art direction changes; "
                 "missing fields keep their current text.")
    else:
        L.append("THIS SECTION'S FIELD: " + meta["what"])
    L.append("")
    L.append("Answer with ONE fenced JSON block and nothing else, exactly "
             "this shape (partial is fine - only what you are changing):")
    L.append("")
    L.append("```json")
    L.append(meta["shape"])
    L.append("```")
    L.append("")
    L.append("Valid JSON only - double quotes, no trailing commas, no "
             "comments.")
    return {"ok": True, "prompt": "\n".join(L)}


# (2026.12.6-6) THE FLORA GRAMMAR - the flora track compiled all along
# (florabridge.py: trunks, roots, branches, canopy lobes as real triangle
# meshes) but the prompt builder had no grammar for it, so a flora prompt
# taught the wrong track. Condensed from FLORA_SYNTAX_REFERENCE.md; the
# reference itself stays the source of truth.
FLORA_GRAMMAR = """THE FLORA GRAMMAR - organic vegetation, not grid cells

  flora <name> size=(W,H,D) seed=<n>
      One per document, first line. Units are PIXELS: 16 px = 1 m.
      +Y is up, ground is y=0, origin at the base centre.

  material <alias> <texture_name> color="#RRGGBB"
      Declare every material before use; parts reference them by alias.
      QUOTE the hex - color="#3E7C4F", never color=#3E7C4F.

  trunk <id>
    path (x,y,z) (x,y,z) ...     2+ control points, in order
    radius R taper F             end radius = R * F
    lobes N                      cross-section lobes (organic silhouette)
    wobble F                     centre drift, bark-like
    bend smooth|straight         catmull vs first-to-last line (middle points
                                 are DISCARDED by straight)
    steps N segments N           station density (the gap-check lever), ring count
    material=<alias>

  root <id> count=N
    on=<part id> at=F            fraction up the host's axis
    reach R drop D embed E       spread, stilt dip, terrain sink
    style buttress|stilt|flare   flare paths are shorter than stilt paths
    radius R thickening F        F>0 widens along the path

  branch <id>
    on=<part id> at=F direction=(dx,dy,dz) length L
    radius R taper F curve C     C lifts the tip upward
    sub N                        N forks along this branch

  canopy <id>
    on=<part id> at2=F offset=(dx,dy,dz)
    lobe r=(rx,ry,rz) at=(dx,dy,dz) density=F noise=F
    ...                          one lobe line each; 3+ for an asymmetric crown

  THE ANCHOR SPELLING: canopy uses at2=, EVERY other part uses at=.
  The wrong spelling is ignored (and warns). A canopy's FIRST lobe should
  sit at=(0,0,0) so its centre is exactly on the host anchor - that is the
  guaranteed connection.

  moss <id>    on=<part> at=F coverage=0..1 r=<host bark radius there>
  vine <id>    on=<part> at=F length<=20 sway=<host surface radius> r=0.35
  shelf <id>   on=<part> at=F r=<host radius / 0.8> stack=N
  needles <id> on=<part> at=F every=N r=R
  frond <id>   on=<part> at=F count=N length<=12
      All five also take material=<alias> on their HEADER line only.

  float <id> reason="why this separation is intentional"
    at=(x,y,z)                   absolute position (or offset= from centre)
    lobe r=(...) at=(0,0,0) density=F

  note "author intent - printed in the report"

XL SCALE (the caps that actually bite): branch length <~ 20*radius*taper+13;
root reach shrinks with anchor height (anchor stilts low, or use flare);
vines only work on thin limbs (sway <= ~4); fronds <= 12; raise trunk steps
with path length. On a fat trunk (radius > ~5) moss/shelf/vine rings stop
connecting - grow bark features as a canopy whose first lobe is a small
toucher at=(0,0,0) followed by the feature lobes (the growth-canopy
pattern, guaranteed by a shared point).

CONNECTIVITY IS SAMPLED GEOMETRY: two parts connect when their surfaces
come within 1.4 px. A branch tip buried in foliage is a real overlap; a
4 px gap is a junction miss the report names with the distance. Every
component must reach y<=0.6 or be DECLARED as a float with a reason.

TREES ARE FLORA AT ANY SIZE. Never route a tree to the structure track
because it is big; and never write box/bone statements here - this is a
different grammar from the model track, and the two do not mix.
"""

# (2026.12.6-6) THE BOTANY SPEC - the high-level authoring layer for the
# STRUCTURE track's nature pipeline (the audit's P1). One species profile
# in, one CONNECTED-BY-CONSTRUCTION structure document out: the generator
# places every cell face-adjacent to an existing one, so the topology
# validator passes by design. The spec is also the AI's authoring surface:
# a prompt door asks a text model to write THIS, not raw cell fills.
BOTANY_GRAMMAR = """THE BOTANY SPEC - a species profile, compiled to a structure

  species <name> variant=S|M|L|XL seed=<n>
      One per document, first line. The variant picks the size class;
      scaling is NOT proportional - XL grows more roots, +1 branch level
      and a different canopy architecture than M, not M doubled.

  palette  <alias> <texture_name> color=#RRGGBB [light=0..15]
      Declared once per species; every variant inherits the palette.

  trunk    height=<cells> base=<cells> top=<cells> lean=(dx,dz) flare=<0..1>
      base/top are radii in cells; flare widens the foot (root flare).

  roots    count=<n> style=stilt|buttress|flare spread=<cells> depth=<cells>
      Stilts raise the tree (water depth); buttresses widen it.

  branches whorls=<n> levels=<n> length=<cells> taper=<0..1> lift=<0..1>
      whorls are rings around the trunk; levels are forks per branch.

  canopy   clusters=<n> radius=<cells> droop=<cells> density=<0..1>
      Volumetric hanging foliage masses, distinct per cluster - never one
      flat platform. density sets the shell thickness (slab/plate forms).

  environment current=(dx,dz) strength=<0..1> water_depth=<cells>
            substrate=rock|mud|sand light=0..15
      Deterministic GROWTH DEFORMATION, applied once at generation time -
      never runtime animation. current bends branches and drags the
      canopy; water_depth raises stilt roots; substrate picks the root
      style when the profile does not; light sets foliage emission.

  ground_extend=<n>
      The placement contract, passed through to the structure header.

WHAT THE COMPILER DOES WITH IT: the studio expands the spec into a
structure document (column trunks with taper, stilt/buttress root paths
of face-connected cells, branch arms of girders/slopes that TOUCH their
parent, distinct foliage shells of slab_half/plate_quarter) and compiles
it with the real structure compiler, so the tree is native block geometry
with a real connectivity report - never a silent change of representation.
"""



GOTCHAS = {
    "texture": (
        "KNOWN BEHAVIOUR - measured, not guessed\n"
        "  These layers DO tile seamlessly: fill, brick, checker, stripes, scatter,\n"
        "  gradient, dither. brick staggers its rows by half a brick by default.\n"
        "  These DO NOT tile: noise, veins (both use unwrapped lattice noise), and\n"
        "  bevel, outline, border (they draw on the edges of the tile itself).\n"
        "  A muddy repeating texture is almost always a noise layer seaming at every\n"
        "  edge. For variation that tiles, use scatter, dither, or brick jitter=.\n"
        "  Use bevel or outline only on a tile meant to read as one panel - a plate,\n"
        "  a sign, a hatch - never on ground or wall.\n"
        "  veins amount= is a THRESHOLD, not a density: 0.12 is the default, 0.25 is\n"
        "  already a wash, 0.5 floods the whole tile one colour.\n"
        "  SPATIAL CONTROL (2026.12.15-4): band y=a..b puts a stripe EXACTLY over\n"
        "  rows a..b inclusive - edge=jagged amp=N displaces its far edge by\n"
        "  +/-N pixels per column, deterministic (the grass-side lip). spot at=(x,y)\n"
        "  r=R paints a disc at exact coordinates; rect x= y= w= h= an exact\n"
        "  rectangle; px at=(x,y) one pixel; ramp stops=(0:#.., 0.5:#.., 1:#..) a\n"
        "  multi-stop gradient dir=v|h|d. only=<region> confines noise/scatter/\n"
        "  veins/dither to top:R, bottom:R, left:C, right:C, y=a..b or x=a..b.\n"
        "  A bad range or a bad only= is an ERROR naming its line - never a\n"
        "  silently widened region.\n"
        "  FACES (2026.12.15-4): `face up` / `face side` / `face down` split the\n"
        "  document into per-face tiles (a grass block is up=grass, side=dirt\n"
        "  with a jagged grass lip, down=plain dirt). A face does NOT inherit the\n"
        "  base stack. Only one face's stack is painted per tile; the exports are\n"
        "  <name>_up.png, <name>_side.png, <name>_down.png and the studio binds\n"
        "  them per face in the viewport."
    ),
    "model": (
        "KNOWN BEHAVIOUR - measured, not guessed\n"
        "  Coordinates are voxels; 16 voxels = 1 metre = 1 block. Fractions are legal.\n"
        "  +X is the model's left seen from the front, Y is up, -Z is its facing.\n"
        "  The ground is y=0 and the model should touch it exactly.\n"
        "  Bone pivots are ABSOLUTE, not relative to the parent. Keep the root bone's\n"
        "  pivot at (0,0,0): a child under a non-zero parent pivot comes out displaced\n"
        "  in the .glb export (the engine .boxmodel.json is fine either way).\n"
        "  Two keys for one bone at one time are NOT merged - write a single key\n"
        "  carrying both rot= and pos=. Keys interpolate linearly, with no easing.\n"
        "  A bone with no keys still follows its parent, which is why limbs must be\n"
        "  parented: an unparented leg stays standing when the body kneels."
    ),
    "prop": (
        "KNOWN BEHAVIOUR - measured, not guessed\n"
        "  A part accepts at=, rot=, rotate=, scale= and mirror= - rotation and\n"
        "  mirroring are available on this track, unlike the voxel model track.\n"
        "  Fractional values are legal everywhere a number is."
    ),
    "structure": (
        "KNOWN BEHAVIOUR - measured, not guessed\n"
        "  Write volumes, never cells. A 24x12x24 building is 7000 cells; ten\n"
        "  statements describe it. room, fill, colonnade and stairs are the tools.\n"
        "  door and window carve out of the room declared immediately above them.\n"
        "  collapse and rubble turn an intact building into a ruin, and they are\n"
        "  deterministic: the same seed gives the same ruin every time.\n"
        "  Cells not connected to the ground are reported - a collapse amount much\n"
        "  over 0.5 leaves islands that would fall the moment it spawned.\n"
        "  CONNECTIVITY IS FACE CONTACT, NOT GRID ADJACENCY: a slope_45 beside a\n"
        "  column may share a grid wall yet not touch, a girder only touches\n"
        "  vertically, and slab_half on slab_half leaves a half-cell air gap.\n"
        "  The report names every floating component with its line and the\n"
        "  nearest grounded cell - read it before adding decoration.\n"
        "  Declare every material before use, with a color= for the preview and the\n"
        "  name of the texture asset it binds to in the game."
    ),
    "flora": (
        "KNOWN BEHAVIOUR - measured, not guessed\n"
        "  Every tree and plant is flora at any size - size never routes a tree\n"
        "  to the structure track. Units are pixels: 16 px = 1 m, +Y is up,\n"
        "  ground is y=0, origin at the base centre.\n"
        "  Parts attach by NAME: on=<part id> at=<fraction along its axis>. A\n"
        "  branch whose start misses its host is a junction-miss error with the\n"
        "  distance - bury the branch tip in the trunk or the canopy, do not\n"
        "  leave a 4 px gap.\n"
        "  Foliage is canopy LOBES (noise-displaced ellipsoids), never scattered\n"
        "  cubes; negative space comes from where the lobes sit.\n"
        "  Roots may go below y=0 only through embed= - that is terrain\n"
        "  embedding, not a bounds violation.\n"
        "  A part that floats without reaching y<=0.6 is an error unless it is\n"
        "  declared:  float <id> reason=\"why this separation is intentional\"."
    ),
}



CORE_12 = ["cube", "slab_half", "plate_quarter", "stair", "slope_45",
           "slope_corner", "chamfer_edge", "column", "girder", "corbel_arch",
           "channel_trough", "trim_edge"]



# What each of the twelve actually is, straight out of the form table rather
# than from memory: orientations, support rule, whether light and fluid pass,
# and how much of a cell it fills.
_FORM_NOTE = {
    "cube": "the default solid block",
    "slab_half": "half height - floors, ledges, table tops",
    "plate_quarter": "quarter height - thin panels, catwalks, trim",
    "stair": "a step - the only form that climbs",
    "slope_45": "a 45 degree ramp - roofs, buttresses",
    "slope_corner": "the corner piece that turns a slope",
    "chamfer_edge": "a cut corner - softens a hard edge",
    "column": "a central post - load bearing, light passes around it",
    "girder": "a horizontal beam - spans a gap",
    "corbel_arch": "a stepped bracket - arches, overhangs",
    "channel_trough": "an open channel - gutters, pipes, fluid runs",
    "trim_edge": "decorative edging - never load bearing",
}



# ---------------------------------------------------------------------------
# HOW TO WRITE A BRIEF
# Handed to the AI once, so the descriptions it writes land cleanly in the
# Studio. A brief is not geometry and never becomes geometry: it is the
# request line of a later prompt. Everything in here is behaviour the Studio
# actually parses - the `Animations:` line, the `name: description` form, the
# palette names - so it is kept in step with the app, not aspirational.
# ---------------------------------------------------------------------------
BRIEF_GUIDE = """HOW TO WRITE ASSET BRIEFS FOR THIS PIPELINE

WHAT A BRIEF IS
  A brief is one paragraph of plain English describing ONE asset. It is not
  the design document and it is not geometry. It becomes the request line of
  a prompt that the Studio builds later, with the grammar, the palette, the
  shape budget and the output contract attached automatically.

  So in a brief you never write: grammar, `box`, `bone`, coordinates,
  vertices, code, JSON, or file formats. You write intent.

THE SHAPE OF ONE BRIEF
  <snake_case_name>: <one paragraph>. Animations: <clip>, <clip>, <clip>.

  Example:
    slag_hound: compact barrel-chested quadruped furnace hound, about 1.1m
    tall, heavy soot-basalt plating over a darker underbelly. Wide bull neck
    with overlapping angled collar plates, two dorsal louver vents leaking
    recessed heat glow, hinged vertical-barred jaw facing +Z that opens on a
    glowing inner throat, piston-braced legs with brass hydraulic rods and
    broad clamped iron paws. Animations: idle, run, bite_charge, hit, death.

  The leading `name:` sets the asset name. Without it the asset is named
  after the first document that compiles. Use snake_case: it becomes a
  filename and an id.

WHAT TO PUT IN, IN ROUGHLY THIS ORDER
  1. SILHOUETTE FIRST. The overall read at a glance - "compact barrel-chested
     quadruped", "tall gaunt asymmetric biped". This matters more than detail:
     an asset is recognised by its outline before anything else.
  2. SCALE. Give one real number - "about 2.2m tall", "roughly 11 blocks
     wide". One is enough; the rest is inferred from it.
  3. MASSES AND HOW THEY JOIN. Name the parts and say where they attach:
     "reverse-joint hind legs", "left arm hangs longer as a segmented whip".
     For anything that will animate, say which joint a part turns about -
     that becomes its pivot, and a wrong pivot makes a limb swing through
     the body.
  4. MATERIALS BY PALETTE NAME. Use the names from the active region palette
     (`shadow`, `oxidized_copper`, `emissive_thermal`). Do not invent colour
     names and do not write hex in a brief - the palette table is attached to
     the prompt automatically and the names are resolved there.
  5. THE ONE READABLE DETAIL. One feature that makes it identifiable: a
     recessed optic slit, a rear radiator drum behind grate bars, a cracked
     ceramic shoulder. One, not six.
  6. FACING. Say which way is forward (`+Z` is forward in this pipeline) when
     the asset has a front.
  7. ANIMATIONS, LAST, ON ITS OWN SENTENCE. Write exactly:
         Animations: idle, run, lunge_attack, hit, death.
     The Studio reads that line and pre-fills the clip list, so the names
     must be snake_case and comma-separated. Leave the line out entirely for
     anything that does not move.

WHAT TO LEAVE OUT
  - Lore, mood and backstory. "Haunted by the old war" compiles to nothing.
    Describe what is VISIBLE.
  - Counts you do not mean literally. "Dozens of pipes" becomes a shape
    budget violation; say "three ribbed bands" if that is what you want.
  - Hex colours, coordinates, and any syntax. Those belong to the document,
    not the brief.
  - Two assets in one brief. One brief, one asset. A turret and its base are
    one asset; a turret and a wall are two.

GAMEPLAY-READABLE DESIGN
  If the asset is a threat, say what the player is meant to read. A weak point
  belongs in the brief - "exposed radiator drum strapped across the upper back
  behind grate bars, glowing hot, so the flank is the punish target" - because
  it changes the geometry. Silhouette distinctions between two enemies in the
  same region are worth stating explicitly.

BUDGET AWARENESS
  Each asset is built under a shape budget set by its complexity level, and
  the budget is enforced by the compiler. At the default (3) a model gets
  about 48 boxes total and 7 per bone, and animation is capped at 5 clips of
  5 keys. Write a brief that fits that: "offset carapace plates" is buildable,
  "individually modelled scales" is not.

SEVERAL AT ONCE
  Write one brief per line, no blank lines between, no bullets or dashes:

    moss_stalker: low predatory quadruped... Animations: idle, run, hit.
    gloom_lurker: tall gaunt biped... Animations: idle, walk, slash_attack.
    camp_sentry_turret: grounded three-legged tripod... Animations: idle_scan.

  That block goes straight into CREATE with "A DESCRIPTION" and "BATCH"
  selected, and becomes one asset per line.

IF YOU ALREADY HAVE THE DOCUMENTS
  Briefs are only needed when the design document does not exist yet. If you
  have already written the documents, hand those over instead and say so -
  they go into CREATE with "THE OUTPUT ALREADY" selected, and are compiled on
  arrival with no prompt round trip.
"""



# ---------------------------------------------------------------------------
# LIGHTING
# The units are the ones the rest of the pipeline measures in, so a brief can
# say "lit for 6 metres" and mean something the compiler can check.
# ---------------------------------------------------------------------------
LIGHTING_GUIDE = """LIGHTING IN THIS PIPELINE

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
"""



# ---------------------------------------------------------------------------
# DESIGN DOCTRINE - the craft layer, optional but on by default.
#
# Both doctrines came in as an operator's design-guide document ("GUIDE
# DESIGN") and were processed into this shape: one track each (architecture
# for `structure`, industrial design for `prop`), no cross-track rules, no
# budget metrics from another track, and every rule phrased against grammar
# the compiler actually accepts. They slot in AFTER the grammar and BEFORE
# the style lock, so the model reads: system -> grammar -> how to design
# WELL with it -> your art direction -> the brief.
# ---------------------------------------------------------------------------

ARCHITECTURE_DOCTRINE = """ARCHITECTURAL DOCTRINE - how to build professional structures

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
"""



INDUSTRIAL_DOCTRINE = """INDUSTRIAL DESIGN DOCTRINE - how to build professional props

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
"""
