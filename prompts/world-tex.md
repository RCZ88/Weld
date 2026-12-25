<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# THE WORLD TEXTURE PASS

- **id**: `world-tex`  ·  **group**: ROUND-TRIPS  ·  **kind**: round-trip
- **source**: `studio.prompts.world_tex_prompt`
- **size**: 1,583 chars · **state**: live-baked
- Baked over your live library and worlds - the world texture pass; the reply is pasted back in WORLD mode.
- Baked over a throwaway sample workspace (the three seeded demo assets a fresh workspace ships) at generation time - in the app this prompt bakes YOUR live library instead.

---

Map textures onto the world's materials. Do not change the world.

Return ONLY one JSON object, in a ```json fence. No ops, no blocks,
no explanation outside the JSON.

SHAPE
  {
    "format": "db.world.tex.v1",
    "world": "",
    "bind": {
      "grass": "moss_lawn",
      "wall": "castle_brick",
      "lamp": null
    }
  }

A material mapped to a texture name is drawn with it on every block
that wears it. A material mapped to null stays a flat colour. Leave
a material out and it keeps what it has.

WHAT A MATERIAL IS
  The world binds material NAMES to colours; its blocks reference the
  name. You are saying what each material IS MADE OF - one line paints
  every block, wall and roof cell that uses it.

THE MATERIALS IN THIS WORLD
  (the world declares no materials of its own - the built-in
   set is: grass, dirt, stone, sand, wood, planks, brick,
   metal, glass, snow, water, lamp, slate, moss)

TEXTURES YOU MAY NAME
  Use these names exactly. A name that is not here is dropped and
  the material stays a flat colour.
  rusted_iron  (block)

RULES
  - Ground materials (grass, dirt, sand, snow) want textures that tile
    in BOTH axes. Structural ones (stone, brick, planks) too.
  - Emissive materials (lamp) and water are often better left as flat
    colour - say null rather than tiling a busy texture over a glow.
  - Prefer textures declared for blocks; one declared for another
    surface still works, it just may not tile cleanly.
  - If nothing suits a material, map it to null and name what you
    would want in a one-line note AFTER the JSON fence.
