<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# THE FEATURE BRIEFING

- **id**: `features`  ·  **group**: FOUNDATIONS  ·  **kind**: manual
- **source**: `studio.prompts.feature_brief`
- **size**: 3,539 chars · **state**: static reference
- One-way reference manual - the same text the Manual Packer combines. Round-trip prompts are templates baked with your live library at call time; reference manuals are static.

---

DESIGNBRIDGE STUDIO - THE FEATURE BRIEFING

Five build types share one studio. Everything below is real, today:

THE FIVE TYPES
  texture    a 32x32 (or 64x64) tile atlas; layers, noise, bricks,
             gradients, bevels; exports PNG + recipe.json.
  model      blocky 3D: coloured boxes on named bones with pivots,
             keyframe animation, hit/window/telegraph events, fx,
             sockets; exports GLB + OBJ + box-model JSON.
  prop       smooth parametric 3D: 2D profiles swept by extrude /
             revolve / loft, holes in profiles so parts are watertight;
             exports GLB + OBJ + STEP-ready meshes.
  structure  a building: a volume of cells, each one of the Core 14
             forms with a material and cladding; seeded ruin
             generators (collapse / rubble / damage); light levels
             0-15 with emitters AND daylight; interior zones; ASCII
             floor plans; exports the engine's 64-bit cell records.
  flora      ORGANIC VEGETATION - trunks, roots (buttress/stilt/flare,
             terrain embedding), branches at junctions, canopy lobes,
             moss/vines/shelves/needles/fronds, declared floats;
             geometry-aware checks (connected components, ground path,
             junction distances); 16 px = 1 m; exports STL/OBJ/JSON
             plus six rendered views. EVERY tree or plant is flora at
             any size - size never routes a tree to structure.

WHAT EVERY TYPE CAN DO (studio-wide)
  - compile on paste, with a report: errors with line numbers and a
    FIX hint, warnings, size, and (for buildings) a floor plan.
  - versions and branches: every compile is a revision; fork, merge,
    restore any point.
  - style locks by scope (studio / project / folder): locked colours
    and rules ride every prompt; animation locks name required clips.
  - material slots -> textures from the library (batch mapping by
    JSON for models and props; structures bind in their own source).
  - bulk everywhere: batch create, batch prompt, batch animate,
    batch mapping, batch rename, clipboard (ctrl+z/c/x/v) for files,
    models and folders.
  - scene mode: place many assets on one stage; save arrangements.
  - WORLD BUILDER: block-by-block scene construction on a big canvas
    (the Core 12 forms + placed assets + sun) driven by one JSON.
  - the read side: GET /api/query?what=assets|tree|asset|textures|
    locks|scenes|sources|automation - ask without changing anything.
  - plans: a whole multi-step round trip as one JSON (see the plan
    prompt), walked page by page with ask_human stops, logged with a
    history and per-asset signatures.

WHAT ONLY SOME TYPES DO
  animation + events + fx sockets   model (and props with bones)
  one-block block shapes            model
  interior zones, light survey,     structure
    cladding, seeded ruins
  watertight by construction        prop
  texture intent (block face /      texture
    prop surface / model panel)

THE DOORS AN OPERATOR WILL ASK YOU ABOUT
  the asset prompt, the batch prompt, the plan prompt, animate this
  revision, batch mapping, pick by JSON, bulk rename, interior zones,
  plan the blocks, world builder, the feature matrix, self-check.
  All of them live in the PROMPTS list in the app.

SIZES: 1 cell = 1 block = 1 metre = 16 voxels. Light is 0-15.

When you do not know which type fits, ask for the silhouette and the
scale; the answer is usually: a character or mob -> model, a machine
or container -> prop, a building -> structure, a surface -> texture.
