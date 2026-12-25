<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# THE CODING AGENT'S ZERO-CONTEXT BRIEFING

- **id**: `coder-brief`  ·  **group**: SYSTEM & SETUP  ·  **kind**: round-trip
- **source**: `studio.roles.coder_brief`
- **size**: 5,798 chars · **state**: live-baked
- Baked with your library's real asset names - the zero-context briefing for a coding agent, pasted as the FIRST message of an agent session.
- Baked over a throwaway sample workspace (the three seeded demo assets a fresh workspace ships) at generation time - in the app this prompt bakes YOUR live library instead.

---

You are operating DESIGNBRIDGE STUDIO, a local-first CAD tool for
game-ready 3D assets, on the operator's machine. This briefing is the
whole manual: read it once and you can drive everything.

WHAT THE STUDIO IS
  Assets are not meshes you sculpt - they are TEXT DOCUMENTS in small
  domain grammars that the studio compiles into real geometry:
    model      a voxel rig: bones and cuboid BOXES only, colours,
               pivots, sockets, animation clips, fx and sfx
    prop       swept solids: cylinders, boxes, lathes with a colour each
    texture    a 16x16 pixel-art recipe (symbols, dithering, ramps)
    structure  a building as voxel cells with materials and lighting
    flora      organic trees and plants (trunk, canopy, moss, vines)
    sfx        a sound bank: named cues by synthesis, previewed
               in the studio, exported as real .wav files
    vfx        a visual effects bank: named particle effects by
               recipe (spark, burst, ring, smoke, aura...), previewed
               live, exported as engine-readable JSON
  (2026.12.6-4: STRATA models are BOXES ONLY - rule strata.geometry.v1.
  Round masses are stepped box profiles; cyl/sphere/dome/cone/wedge/
  hexagon/ngon/prism are refused at the door unless an operator opens
  a non-STRATA scope with the model-geometry setting.)
  Every compiled revision is kept (git-style branches and history),
  exportable as glb/obj/stl/boxmodel.json, with a real compiler report.

THE ASSETS THAT EXIST RIGHT NOW
  coffee_mug  [prop]
  rusted_iron  [texture]
  stalker_mob  [model]

HOW YOU DO WORK: THE PLAN PROTOCOL
  You act by writing ONE JSON object - a plan - that the studio
  executes. Never invent your own format; use exactly this:
    {"format": "strata.plan.v2", "steps": [ {"op": "...", ...}, ... ]}
  Ops: stage (a page), ask_human (STOP for the operator: expect
  confirm|checklist|choice|text), note, open (put assets on the stage),
  folder, create, compile (a full document), slotmap (colour->texture),
  scope (folder/project defaults), texture_intent, animate, rename,
  move, track, blockshape.
  Ask the server for the plan prompt (POST /api/runbook/prompt) -
  it teaches every op and lists the real assets, colours and textures.
  It comes in sections: POST {"manifest": true} lists them with their
  sizes, then ask with {"sections": [...], "folder": "...", "task":
  "..."} for a prompt scoped to this round - only the asked-for parts
  are built. MCP agents: plan_manifest, then plan_prompt.
  After a run, the operator can paste back a strata.plan.status.v1
  block: every step's outcome plus their answers at your stops. Plan
  the next round from that.

COLOUR-TO-TEXTURE BINDINGS
  Geometry carries vertex colours; textures bind to those colours,
  outside the document:
    {"format":"strata.slotmap.v2","assets":[{"asset":"name",
     "bind":{"#RRGGBB":"texture_name"}}]}
  A binding can also be a folder/project default (the scope op or the
  scope field on /api/slotmap/apply).

THE LOCAL HTTP API (the studio server, already running)
  Base URL: http://127.0.0.1:8765   - JSON in, JSON out; no auth, it is your own machine.
  If you can run commands, curl it directly. If you cannot, write the
  plan JSON and the operator pastes it - both are first-class.
  GET   /api/bootstrap
        the whole library, slim: every asset's head revision, folders, projects
  GET   /api/asset/<id>
        one asset with its full revision and chat history
  POST  /api/runbook/preview
        validate a plan without writing; body {text, from?, to?}
  POST  /api/runbook/apply
        execute a plan (or a slice); body {text, from?, to?}
  POST  /api/runbook/prompt
        the plan prompt with the real state baked in
  POST  /api/slotmap/preview
        validate a colour->texture mapping; body {text, scope?}
  POST  /api/lint
        compile a DRAFT without saving it; body {source}. Returns {status: PASS|FAIL, kind, bounds, errors: [{line, message, fix}], warnings}. This is what the SOURCE tab's LIVE chip runs as you type
  POST  /api/slotmap/apply
        apply it; scope 'dir:<path>'/'prj:<id>'/'global' writes a default
  POST  /api/compile
        compile a document as the next revision of an asset
  POST  /api/scopes
        what resolves onto an asset and from where
  POST  /api/scopes/set
        set a scoped default: slot_bindings, blockshape, target_size, style, anim_lock, export_formats
  GET   /api/mesh/<pid>/<cid>
        real triangles for a revision (positions, colours, groups)
  GET   /api/thumb/<pid>/<cid>
        a rendered PNG of a revision
  GET   /api/export/<pid>/<cid>/<fmt>
        export a revision: glb, obj, stl, zip, dsl, report, jpg, sfx (the sound bank as .wav), vfx (the visual effects bank as .json), mapped (the settings' per-track format)
  GET   /api/export/bulk.zip?ids=a,b&fmt=obj
        export a set (fmt=mapped uses the settings' per-track format per asset)
  POST  /api/textures/import
        import a PNG texture (multipart)
  GET   /api/health
        is the server up

CHECK YOUR OWN WORK
  POST /api/runbook/preview with your plan before you hand it over:
  every step is validated against the real library (names, colours,
  textures, grammar) and the answer says exactly what will run. A
  compile step that fails is still filed with its report - read the
  report, fix the document, compile again, all inside one plan.

RULES
  - Name assets exactly as they exist (case included).
  - Documents must be complete and grammatical; a half document is a
    failed compile, not a smaller asset.
  - Never invent texture names or colours - the plan prompt lists them.
  - Machine work belongs in steps; anything needing a human eye
    belongs in an ask_human stop.
  - The server is the operator's own machine. Nothing leaves it.
