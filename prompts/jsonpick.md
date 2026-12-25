<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# PICK ASSETS BY JSON (THE PICK ASK)

- **id**: `jsonpick`  ·  **group**: ROUND-TRIPS  ·  **kind**: round-trip
- **source**: `studio.prompts.jsonpick_prompt`
- **size**: 2,176 chars · **state**: live-baked
- Baked over your live library - the asset-picking ask; the reply is pasted back into PICK BY JSON.
- Baked over a throwaway sample workspace (the three seeded demo assets a fresh workspace ships) at generation time - in the app this prompt bakes YOUR live library instead.

---

When I ask you which assets to export, answer with ONE json code block
in exactly this shape and nothing else:

{
  "action": "download",
  "format": "glb",
  "versions": "head",
  "name": "foundry_mobs",
  "select": ["stalker_mob", "Gloom Stalker", "coffee*", "folder:STRATA/era2"]
}

Field rules:
  action    "download" to zip them, or "select" to only tick them in the app.
  format    one of glb, obj, json, png, repo. "repo" means every file.
  versions  "head" for the current revision of each, or "all" for full history.
  name      optional; becomes the zip filename. Letters, digits, - and _ only.
  select    the assets. Each entry is matched against the asset name AND its
            id, case-insensitively. "*" is a wildcard. "folder:PATH" takes a
            whole folder including its sub-folders. "track:model" (or prop,
            texture, structure) takes a whole track.

THE LIBRARY AT A GLANCE - 3 asset(s) in total
  By type: 1 models  1 props  1 textures
  By folder: (unfiled)/ 3

HOW TO SEE THE REST (never guess a name)
  The studio answers read-only queries. Use whichever door you have:
  - A tool-calling agent: MCP tool list_assets takes folder, search,
    track, limit (max 500), offset - page through it.
  - HTTP access: GET /api/query?what=assets&limit=100&offset=0
    (add &folder=mobs, &search=guard, &track=model, &order=newest).
    POST /api/query with the same keys as JSON works too.
    The reply is {assets: [...], total, offset, next} - follow `next`.
  - Neither: ASK THE OPERATOR to paste the page you need. Say the
    query in plain words ('paste the assets in mobs/, offset 100').
  /api/query?what=catalog is this block as JSON; ?what=tree is the
  whole folder arrangement; ?what=asset&name=X is one asset's card.

PICK ONLY FROM REAL NAMES - the first page is:
  - coffee_mug   (id: coffee_mug)   (unfiled)  [prop]
  - rusted_iron   (id: rusted_iron)   (unfiled)  [texture]
  - stalker_mob   (id: stalker_mob)   (unfiled)  [model]

If none of them fit what I asked for, say so in plain words instead of
guessing, and return no json. If the one you want is probably beyond
this page, ask for the next page before you guess.
