<!-- GENERATED FILE - studio/mcp.py build_setup_prompt(), build 2026.12.23-8 -->
<!-- This is THE ONE SETUP PROMPT: the text to paste into a fresh AI chat so
     it can set up and drive this studio (MCP + HTTP + the tool catalogue +
     the honesty rules). It is served live at GET /api/setup_prompt and
     copied by the Settings > AI Providers card. NEVER edit by hand:
     regenerate it after every build bump with:

         python3 -c "from studio.mcp import build_setup_prompt; \
             print(build_setup_prompt('http://127.0.0.1:8765'))" > AI_SETUP_PROMPT.md

     (the file must end with the prompt text itself, no trailing header) -->

SET UP DESIGNBRIDGE STUDIO - READ THIS FIRST

WHAT THIS IS
DesignBridge Studio is a local-first asset pipeline: a server on this
machine (http://127.0.0.1:8765) with a browser UI, that turns short text design
documents into game-ready 3D models, props, buildings, textures, VFX and
sound banks (glTF 2.0 / obj / stl exports), validated by a real compiler
whose text report an AI can read. Everything runs on 127.0.0.1 - no
cloud, no API key needed to drive it.


HOW TO CONNECT - MCP (the proper way)
The studio server must be running FIRST. Start it in the bundle folder:

    python3 studio_server.py
    (default port 8765; check it is up: http://127.0.0.1:8765/api/health)

Then register this bundle's MCP server with any MCP-capable client
(Claude Desktop, Claude Code, Cursor, Windsurf, Zed, ...). The exact
JSON config block (server name + command + args - no env vars needed):

{
  "mcpServers": {
    "designbridge-studio": {
      "command": "python3",
      "args": ["/home/z/my-project/glmDesignBridgeBundle/glmDesignBridgeBundle/mcp_server.py"]
    }
  }
}

Transport: stdio, newline-delimited JSON-RPC 2.0. Every tool call is
forwarded over HTTP to the studio server above; if the studio runs on
another port, add the argument
    "--studio", "http://127.0.0.1:8765"
to the args list.


HOW TO CONNECT - HTTP INSTEAD (if you can curl but not spawn processes)
Base URL: http://127.0.0.1:8765
The most useful doors (a GET is a question, a POST is an action):

  GET  http://127.0.0.1:8765/api/health
       Is the studio up, which engine, which build.
  GET  http://127.0.0.1:8765/api/bootstrap
       The whole studio state in one payload: every asset, folder,
       setting, workspace.
  GET  http://127.0.0.1:8765/api/query?what=assets&limit=100&offset=0
       Page the library (folder=, search=, track=, order=newest narrow
       it; what=catalog is the counts-by-track-and-folder summary).
  GET  http://127.0.0.1:8765/api/runbook/ops
       Every plan op with its fields, grouped by category.
  GET  http://127.0.0.1:8765/api/asset/<id>
       One asset in full: source, compiler report, colour slots,
       branches, revision history.
  POST http://127.0.0.1:8765/api/runbook/prompt
       The PLAN PROMPT: the strata.plan.v2 format with the live library
       baked in. Body {"task": "...", "sections": [...]} slims it;
       {"manifest": true} lists the sections and their sizes.
  POST http://127.0.0.1:8765/api/runbook/preview
       Dry-run a plan: every step checked against the real library,
       nothing written.
  POST http://127.0.0.1:8765/api/runbook/apply
       Execute a plan. ask_human steps are NOT executed - they come
       back as instructions for the operator.

The one mutation you will actually send (POST http://127.0.0.1:8765/api/runbook/apply,
Content-Type: application/json) - a plan that files a folder, creates a
model asset in it, and asks the operator to look:

{
  "text": "{\"format\": \"strata.plan.v2\", \"steps\": [{\"op\": \"folder\", \"path\": \"mobs\"}, {\"op\": \"create\", \"name\": \"my_mob\", \"track\": \"model\", \"folder\": \"mobs\"}, {\"op\": \"ask_human\", \"title\": \"Look at the stage\", \"message\": \"my_mob was created - check it looks right\", \"expect\": \"confirm\"}]}"
}


THE TOOL CATALOGUE (what you get over MCP)
26 tools, straight from the live registry:
  health - Is the DesignBridge Studio server up, and which engine is behind it.
  list_assets - Assets in the library, one page at a time: name, track (model/prop/texture/structure/auto), folder, revision count.
  catalog - The library at a glance: total assets, counts by track, counts by folder - the compact summary that says what exists before you page through names with list_assets.
  get_asset - One asset in full: head source document, compiler report, colour slots, texture bindings, branches and revision history.
  read_asset_source - The design document (DSL) of one revision - the thing a compile step rewrites.
  plan_prompt - The plan prompt with the live library baked in.
  plan_manifest - The plan prompt's sections with their sizes and what each carries - the menu plan_prompt assembles from.
  validate_plan - Dry-run a plan: every step checked against the real library, nothing written.
  apply_plan - Execute a plan (strata.plan.v2).
  slotmap - Bind colour slots to textures.
  scopes - What resolves onto an asset and from where: scoped texture bindings, block-shape default, target size - with provenance.
  list_textures - Every texture that can be bound, with what it is for (block/model/prop) and its size.
  export_asset - Export a revision as glb/obj/stl/zip/dsl/report.
  import_texture - Register a PNG into the texture library without a manual file drop - the AI image generator's own door.
  query_assets - The library read with the temporal operators: folder + depth, kind lists, search, and date filters (modified_within_days, created_within_days, date_from, date_to, sort_by=updated_at_desc).
  action_history - THE ACTION LEDGER - every mutation the studio performed, documented: bindings, scope settings, worlds, scenes, settings, folders, palettes, texture imports, revisions, intakes, plans.
  undo - Undo the most recent action (the same Ctrl+Z the studio has).
  redo - Redo the most recently undone action.
  set_binding - Bind one colour slot to a texture - on one asset (projectId) or as a scoped default (scope='dir:<folder>' / '' for the studio).
  selfcheck - THE AI EYES: the studio reviews what was built, with tests and measurements instead of a feeling.
  eyes - The rendered 4-angle turnaround PNG of one asset's head revision - the actual pixels, so a vision-capable agent can LOOK at what it built.
  coverage - The required-animation checklist: which rigs have every clip their lock demands and which are missing what - the matrix a fill-up-the-animations round is written from.
  studio_do - THE GENERIC DOOR: run any single plan op against the studio - create, compile, animate, customize, delete, copy, move, move_folder, rename, resize, restyle, role, scope, settings, slotmap, style_lock, anim_lock, blockshape, texture_intent, track, folder, world, cleanup, query.
  scene_save - Save a scene - a list of placements ({asset, commit?, pos:[x,y,z], rotY?, scale?, role?}).
  animate_prompt - The animation prompt for a model asset's current revision: its real bones, pivots, existing clips/fx, and the full motion syntax (rot/pos/scale keys, eases, combat events, fx kinds).
  animate_apply - Merge animation clips (plus events and fx lines) into a model asset's current revision - the geometry is untouched.

Where the full grammar lives:
  - POST http://127.0.0.1:8765/api/runbook/prompt (or the plan_prompt tool): the
    strata.plan.v2 plan format with the live library baked in - the one
    format that drives the whole studio.
  - GET http://127.0.0.1:8765/api/toolsprompt: EVERY JSON the studio accepts, and where
    each lands.
  - GET http://127.0.0.1:8765/api/manuals lists the reference manuals (the prompt
    packer's registry); POST http://127.0.0.1:8765/api/manuals/build packs the ticked
    ones into one prompt.


VERIFY THE CONNECTION (do this before anything else)
Call the health tool (MCP), or:
    GET http://127.0.0.1:8765/api/health
A GOOD ANSWER looks like:
    {"ok": true, "engine": "DESIGNBRIDGE_CORE", "build": "2026.12.23-8", ...}
ok must be true, and build must be exactly "2026.12.23-8" - if the build is
older, say so and stop: the studio was not restarted after the upgrade.
If nothing answers, the studio server is not running - say so and stop.
Then call list_assets (or GET http://127.0.0.1:8765/api/query?what=assets) to see the
REAL library before you plan anything.


HONESTY RULES (binding)
1. If the studio is not reachable, SAY SO and stop. Never invent
   library contents, asset names, folders, textures or reports.
2. Real asset names only - take them from list_assets /
   GET http://127.0.0.1:8765/api/query?what=assets. If you do not have the library
   page, ask for it (or call for it) instead of guessing.
3. Always validate_plan (or POST http://127.0.0.1:8765/api/runbook/preview) before
   apply_plan. Show what failed instead of editing silently.
4. ask_human steps are for the operator. Hand them over verbatim;
   never answer one yourself.
5. Everything stays on this machine - do not send studio data anywhere
   else.
