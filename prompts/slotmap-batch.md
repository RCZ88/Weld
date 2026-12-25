<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# BATCH MAPPING (COLOUR -> TEXTURE ASK)

- **id**: `slotmap-batch`  ·  **group**: ROUND-TRIPS  ·  **kind**: round-trip
- **source**: `studio.prompts_batch.slotmap_prompt_batch`
- **size**: 3,303 chars · **state**: live-baked
- Baked over your live models, colour slots and textures - the batch mapping ask; the reply is pasted back into BATCH MAPPING.
- Baked over a throwaway sample workspace (the three seeded demo assets a fresh workspace ships) at generation time - in the app this prompt bakes YOUR live library instead.

---

Map textures onto 1 asset. Do not change it.

Return ONLY one JSON object, in a ```json fence. No source, no
explanation outside the JSON. Anything else is ignored.

SHAPE - ONE OBJECT PER ASSET, EACH WITH ITS OWN bind
  {
    "format": "strata.slotmap.v2",
    "assets": [
      {"asset": "<asset name A>", "bind": {"#RRGGBB": "texture_name", "#RRGGBB": null}},
      {"asset": "<asset name B>", "bind": {"#RRGGBB": "texture_name"}}
    ]
  }

HOW TO FORMAT A MULTI-ASSET REPLY
  - One entry per asset inside the "assets" array.
  - Every entry has its own "bind" object. A bind holds only the
    colours that asset actually has - never a colour from another
    asset.
  - The "asset" value must match the name below exactly, including
    case. An asset that is not listed cannot be applied.
  - Never merge two assets into one entry, and never put every
    asset's colours into one shared bind.
  - An asset you have nothing to change for may be left out; the
    others are still applied.
  - The same colour can appear on several assets. Bind it once in
    each asset's own bind, not once globally.

WORKED EXAMPLE - built from the first assets listed below
  {
    "format": "strata.slotmap.v2",
    "assets": [
      {"asset": "stalker_mob", "bind": {"#1E222B": "rusted_iron", "#101217": null}}
    ]
  }

WRONG - do not send this
  {"assets": [{"asset": "one_asset", "bind": {"#COLOUR_FROM_ANOTHER": "x"}}]}
  A colour is only valid inside the asset that actually uses it.

A colour mapped to a texture name is painted with it. A colour
mapped to null stays a flat colour. A colour left out keeps what
it has.

WHY THE KEY IS A COLOUR
  Every box and solid carries color=#hex, so the colour IS the
  material slot: bind one and every part made of that stuff is
  textured at once. You are saying what each material IS.

BE CONSISTENT ACROSS THE BATCH
  A colour that appears on more than one asset is the same material
  in the same world. Bind it to the same texture everywhere unless
  you can say why it differs. Shared colours are marked SHARED.

THE ASSETS AND THEIR COLOURS
  Each asset below owns the colours indented under it. Do not
  move a colour from one asset's block into another's.
  stalker_mob  (model, 4 colour(s))
    #1E222B  unnamed  x4  on: torso, head  [flat colour]
    #101217  unnamed  x2  on: left_leg, right_leg  [flat colour]
    #2D323F  unnamed  x1  on: torso  [flat colour]
    #EF4444  unnamed  x1  on: head  [flat colour]

TEXTURES YOU MAY NAME
  Exactly these names. One that is not here is dropped and the
  colour stays flat.
  rusted_iron  (for block, authored)

RULES
  Prefer a texture declared for the surface you are putting it on,
    or one declared for any. One declared for another surface is
    allowed - it just was not drawn to tile there, so reach for it
    only when nothing better fits.
  A flat accent - a lens, an indicator, a painted stripe - is better
    left as colour. A tiled image on a 2-voxel detail reads as noise,
    so say null rather than reaching for something.
  Cover every asset the operator asked about. An asset that is only
    listed for context may be left out; leaving one out changes
    nothing for it.
  The reply is one object however many assets it covers, so it can
    always be pasted into the same door.
