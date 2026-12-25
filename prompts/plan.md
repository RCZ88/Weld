<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# THE PLAN PROMPT (STRATA.PLAN.V2)

- **id**: `plan`  ·  **group**: AUTOMATION & TOOLS  ·  **kind**: round-trip
- **source**: `studio.runbook.runbook_prompt`
- **size**: 36,050 chars · **state**: live-baked
- Baked over your live library right now - the same build the RUNBOOK door copies; the reply is pasted back as a plan.
- Baked over a throwaway sample workspace (the three seeded demo assets a fresh workspace ships) at generation time - in the app this prompt bakes YOUR live library instead.

---

Run a whole plan on this studio in ONE reply.

Instead of one prompt per asset and one copy/paste per answer, answer
this once with a PLAN: a JSON list of operations the studio executes
in order. The loop is a RELAY: the operator only copies between you
and the studio. Your machine steps (make, compile, bind) run on their
own; after every batch the studio emits a REPORT you get back with
each step's full outcome and data. Your ask_human steps STOP only for
destructive approvals and creative forks; your relay steps hand the
operator a prompt to send to an AI outside this loop. You get the
real state below - assets, folders, colours, textures, projects -
so every step can name things that exist.

Return ONLY one JSON object, in a ```json fence. No prose outside the
fence.

SHAPE
  {
    "format": "strata.plan.v2",
    "steps": [
      {"op": "stage", "name": "watchtower", "note": "one building, then look at it"},
      {"op": "folder",  "path": "village/watch"},
      {"op": "create",  "name": "watchtower", "track": "structure", "folder": "village/watch"},
      {"op": "compile", "asset": "watchtower",
                      "source": "structure watchtower\nmaterial wall stone_block ...",
                      "note": "round 1"},
      {"op": "open",    "assets": ["watchtower"]},
      {"op": "snapshot", "assets": ["watchtower"]},
      {"op": "ask_human", "title": "Approve the tower",
        "message": "The first build is on stage with its turnaround snapshot. Keep it?",
        "expect": "confirm"},
      {"op": "slotmap", "assets": ["watchtower"], "bind": {"#8A7A5A": "planks_worn"}}
    ]
  }

THE FLOW OPS - turning a batch into a plan

  stage       {'op':'stage','name':'the keep'} - starts a page in the
              runner. Group the steps of one idea on one page.
  ask_human   RESERVED for destructive approvals and creative forks:
               deleting things, overwriting work, a judgement only the
               operator can make. NEVER a checklist the studio can answer
               itself - the read ops and the report answer those. When
               you do need one: {'op':'ask_human','title':'Delete the old',
               'message':'the tower_v1 was replaced - delete it?',
               'expect':'choice','choices':['yes, delete it','no, keep it']}
               expect is one of confirm / checklist / choice / text.
  relay       THE EXTERNAL AI TURN. When this plan needs something only
               an AI OUTSIDE this loop can produce - a fresh design, a
               texture set, an opinion - carry the prompt for it:
               {'op':'relay','title':'Ask your AI for the banner designs',
                'prompt':'<the full prompt the operator copies and sends>',
                'placeholder':'paste your AI's reply here'}.
               The runner shows the prompt with a COPY button and a box
               for the reply; the pasted reply rides the report back to
               you, and your NEXT plan can compile it. A plan that needs
               generated material without a relay step is a plan that
               guessed.
               The studio can BUILD the prompt for you - the three ops
               below carry the studio's own engineered prompts, so you
               never have to restate the library state inside a relay.
  prompt      {'op':'prompt','asset':'watchtower','mode':'new_take',
               'instruction':'a taller, older watchtower'} - the studio
               builds its engineered single-asset prompt (real folders,
               real texture names, style lock, animation lock) and stops
               so the operator copies it. Up to 6 assets in one step.
               Use it for one-asset rounds; the pasted documents come
               back in the report and your next plan compiles them.
  role        {'op':'role','role':'coder'} - a role briefing (artist,
               coder, texture, worldbuilder, automation) as the first
               message of a fresh chat. Use it when the round needs a
               NEW chat with a specific reader.
  restyle     {'op':'restyle','folder':'village','direction':'weathered
               autumn'} - ONE batch-restyle prompt for a folder (or
               'assets':[...]) under its resolved style lock; the reply
               is one redesigned document per asset, each filed as the
               asset's next revision when pasted.
  fixbatch    {'op':'fixbatch','folder':'mobs'} (or 'assets':[...], or
               nothing = every failing asset) - the studio builds the
               consolidated BATCH REPAIR prompt: the per-kind grammar,
               every error line with its fix hint, the sources. The
               same round the BATCH FIX workshop builds, as one plan
               stop - the reply is one fixed document per broken asset,
               each filed as the asset's next revision when pasted.
               This is THE repair stop: read 'errors' first, then
               fixbatch.
  note        {'op':'note','text':'round 2 widens the arms'} - context
              shown on the page. No action.
  open        {'op':'open','assets':['watchtower']} - puts assets on
              the studio stage so the operator can look at them. Use
              before an ask_human that asks them to look.

  A good plan alternates: machine work, then a stop that looks at it.
  Never ask a human to do something the studio can do in a step, and
  never let many machine steps pile up with nothing shown in between.
  But never STOP the loop for information either - the read ops below
  return it straight into the report.

THE READ OPS - read the studio, change nothing, get everything

  These run in previews too, and their FULL data rides the report you
  get back - never a count with the names dropped. Use them instead
  of guessing, and instead of ask_human stops that only wanted to know
  these answers in the first place.

  context   {'op':'context','goal':'reorganise the mobs folder',
            'folder':'mobs'} - THE CONTEXT PACKAGE: the studio
            assembles its own strata.context.v1 answer from the LIVE
            library - build/protocol, the geometry policy, the asset
            classification table, the scope's matching assets, folders,
            textures, every resolved lock and setting with its
            provenance. stage 'entry' is the identity layer, 'task'
            (default) adds the scope's live state, 'asset' adds the
            named assets' exact sources, bounds, clips and slots.
            Begin a fresh session with it, and end every plan with
            the reads the NEXT decision needs.
  find      {'op':'find','assets':['mob_a','boss']} - tests whether each
            named asset EXISTS; the report says where each lives, its
            track, and names the missing ones.
  find      {'op':'find','folder':'mobs','name':'guard'} - what lives in
            a folder. 'detail':true adds each asset's colour slots.
  query     {'op':'query','what':'assets','folder':'mobs','limit':100,
            'offset':0,'search':'guard','track':'model','order':'newest'}
            - the paged library read. The report carries the FULL rows
            plus total/offset/next; a loop that needs all 1000 names
            pages through with offset until next is null. what is
            assets / tree (folder arrangement with assets inside) /
            catalog (counts by track and folder) / unfiled / textures.
            TIME AWARE: order is newest|oldest on creation, but
            'sort_by':'updated_at_desc' orders by the FRESH touch
            (the mtime the cards show), and the temporal filters
            'modified_within_days':3, 'created_within_days':7,
            'date_from'/'date_to' (YYYY-MM-DD), 'day':'YYYY-MM-DD'
            and 'kind':'model' narrow it. 'Select and export
            everything I built in the past 3 days' is one query:
            {'op':'query','what':'assets','sort_by':'updated_at_desc',
            'modified_within_days':3} - pair it with the export op.
  inspect   {'op':'inspect','assets':['guard_drone'],'source':true} -
            reads asset DEFINITIONS: the head revision's full source
            code, track, folder, colour slots, animation clips, bounds,
            compile errors. Find a bug, check a rig, quote a slot - without
            the operator opening anything. 'source':false skips the code.
  validate  {'op':'validate','folder':'village'} (or 'assets':[...], or
            nothing = the whole studio) - automated diagnostics: compile
            status, failing assets, unbound colour slots, heads with no
            geometry or no clips. The report carries issues[] - write the
            repair plan from it instead of asking for a QA checklist.
  snapshot  {'op':'snapshot','assets':['watchtower']} - asks the operator's
            viewport for a 4-angle turnaround image (one contact sheet);
            the report also carries each asset's bounds and clips. The
            operator pastes the image back with the JSON.
  errors    {'op':'errors'} (or 'limit':100) - every failing head revision,
            per folder and per asset, exactly what the red badge counts.
            Write the repair plan from its rows - never a QA ask_human.
  selfcheck {'op':'selfcheck','asset':'guard_drone'} (or 'assets':[...],
            'folder':'mobs', or 'source':'<a document not saved yet>')
            - THE AI EYES: the studio reviews what was built, with
            tests and measurements instead of a feeling. Each target
            answers with a verdict, named tests with evidence
            (compiles, the geometry policy, boxmodel lint R1-R10,
            size-vs-scope, colour slots bound, required clips, fx/sfx
            wiring, bank policy), the measures (bounds in voxels AND
            metres, parts, slots, clips), and the SEEING report:
            render coverage, palette histogram, mirror symmetry, a
            top-down ASCII footprint, a pngUrl a vision-capable reader
            opens for the 4-angle turnaround, and bank telemetry (peak
            particles, max radius, dBFS) for fx/sfx assets. Nothing
            changes; it runs in previews too. Run it after every
            authoring phase and read what failed - or run it on
            'source' BEFORE compiling a draft.
  coverage  {'op':'coverage'} (or 'assets':[...], 'folder':'mobs') - the
            required-animation checklist: which rigs have every clip
            their lock demands and which are missing what. The matrix
            a fill-up-the-animations round is written from: read it,
            then {'op':'animate'} for each missing set.
  audit     {'op':'audit','folder':'village'} - the scope audit's four
            fulfillment categories as data: slot bindings, required
            animations, vfx+sfx policy (required triggers, particle
            caps, gain ranges, showcase expectations), style budget.
            What the audit page shows, in the report.
  size      {'op':'size','assets':['watchtower','guard_drone']} - the SIZES
            read: each asset's width x height x depth in VOXELS and in
            METRES (16 vox = 1 m), its part counts, the shapes its
            document is built from, its clips. Step one of any resize
            or fit round: MEASURE first, then compute.
  lint      {'op':'lint','json':'<a boxmodel JSON>'} - lints the game-side
            bones/sockets/cuboids/animations shape: unknown bone
            references in clip keys (the evaluatePose-null bug),
            missing or cycling parents, out-of-order key times, missing
            units declaration, overlapping scale sources - each with a
            did-you-mean. Read-only.
  world.validate {'op':'world.validate','world':'riverside camp'} -
            the World Mode layout audit: world-space AABBs for every
            placed asset and block group, then overlaps, floating
            assets and out-of-bounds boxes, machine-readable in
            issues[]. Build a world with world steps, audit it with
            world.validate, fix what it names. Read-only.

  THE TWO-PHASE PATTERN - measure, then act. A round that changes
  sizes or fits things together is TWO phases, never one guess:
    phase 1  {'op':'size','assets':[...]} (or inspect) - the real
              numbers land in your report: vox, metres, parts, clips.
    phase 2  compute from the data you actually got (the factor is
              target / measured - say the numbers in the note), then
              {'op':'resize','assets':[...],'factor':0.75} or the compile
              that uses the measured bounds. Never hardcode a size you
              did not read: read it, quote it, then scale it.

  THE SAFE PLANNING PATTERN - how a plan earns its apply
    1. READ FIRST. Every library task begins with read steps - query
       for the tree/catalog, find/inspect for the named assets, size
       before any fit, errors/validate before any repair. Ask for a
       context package when the session starts; end the plan with
       the reads the NEXT decision needs, so the following plan
       starts from data instead of questions.
    2. ONE KIND OF CHANGE PER PLAN. A reorganisation is a MOVE-ONLY
       proposal first: query the full tree, inspect the candidates,
       then move/rename steps with the exact per-asset mapping -
       never classification + rename + delete + compile mixed into
       one broad operation. Small batches, with a look between them.
    3. NEVER DELETE ON SPEC. cleanup and delete need an ask_human
       with the inventory listed first; legacy folders stay until
       references and history are understood.
    4. TASK CONTINUITY - SESSIONS. Plans do not run alone: the studio
       keeps every round of one effort in ONE SESSION (keyed by the
       taskGroupId), and the operator pastes your next plan into the
       same session. So: every plan of one effort carries the SAME
       taskGroupId + taskTitle, and the session field says where the
       TASK (not the plan) stands:
         "session": {"status": "continue", "summary": "..."}
       - status continue (or the field absent): the session stays
         open and you will be asked for the next round.
       - status complete: ONLY when the whole effort is finished.
         A plan running out of steps is NEVER completion by itself.
       The report you get back is session-aware: it carries the
       earlier rounds' summaries plus the full latest report.
    5. PHASED DELIVERY. One plan = ONE coherent phase (about 30
       machine steps or fewer). A giant plan - hundreds of steps, a
       15,000-line everything-at-once dump - is a bug, not a
       virtue: split the work into rounds, let each report carry
       the state, and keep going until the task is done. Read-only
       rounds (query/inspect/validate) are good rounds.
    6. THE ANSWER IS THE REPORT. If a read would answer it, do not
       ask_human it; if a report needs a name, quote it from the
       read data - never infer what you did not read.

  WHICH TRACK - the classification that picks the grammar
    mobs, elites, bosses, wildlife, NPCs        -> model  (boxmodel rig)
    machines, weapons, armor, sub-rigs          -> model  (boxmodel rig)
    3D game/camp props                         -> model  (boxmodel rig)
    an actual 2D block-face image               -> texture (PNG)
    large worldgen/geological/anomaly stamps    -> structure (blocks)
    connected plant/tree geometry              -> flora
    A brief's label is not its representation: if the brief calls it a
    'prop' but the runtime thing is a rigged entity, it is a MODEL -
    report the mismatch in the plan, never silently compile the
    wrong type. STRATA models are BOXES ONLY (rule strata.geometry.v1):
    cyl/sphere/dome/cone/pyramid/wedge/hexagon/ngon/prism are refused
    by every authoring door - curves are stepped box profiles.

THE LIBRARY OPS - what the machine can do alone
  scope           fields: level (global/project/folder), path?, key, value
                  set a scoped default: slot_bindings, blockshape, target_size, style, anim_lock, export_formats (the per-track export mapping), model_geometry (boxes = the STRATA box-only rule, any = a non-STRATA scope where shaped primitives compile)
  customize       fields: target (folder or assets), customize (the sections), why?
                  full customization batch in one step: the strata.customize.v1 JSON - animation requirements, art style + palette, texture bindings, blockshape, target size, export formats on a folder scope; the per-model animation requirement, track, folder, rename on the assets you name. Previewed section by section, refused parts named
  folder          fields: path
                  make a folder (parents included) so later steps can file into it
  create          fields: name, track, folder?, brief?
                  make a new, empty asset of that track (model / prop / texture / structure / flora / sfx - a sound bank - vfx - a visual effects bank - or auto)
  compile         fields: asset, source, note?
                  compile a full design document as the next revision of that asset
  slotmap         fields: assets + bind, or map
                  bind colour slots to textures on one asset or many
  texture_intent  fields: asset, target
                  say what a texture is FOR (block / model / prop / any) - it changes how it must tile
  animate         fields: asset (or assets), clips
                  merge animation clips (with events and fx) into the asset's current revision - geometry untouched. Several assets in one step: put @asset <name> lines between the clip groups
  sequence        fields: assets (or asset), combos (or text: a strata.animcombo.v1 reply), replace?
                  give rigs named animation SEQUENCES - the display presets that chain clips the rig already has (jump -> fall -> land). Each step names a clip, its own speed (any value 0.25-2, e.g. 0.55), an optional wait before it, a hold at its end, and the vfx/sfx that fire when it starts; loop=true repeats the whole chain. The rig is judged against its OWN clips - a sequence it cannot fully play is refused with the missing names. The presets show on the asset's SEQUENCES chip and in its SETUP card
  move_folder     fields: from, to
                  rename or move a folder - every asset under it moves with it, keeping its sub-path
  anim_lock       fields: level (global/project/folder), path?, clips
                  set the required-animation lock for a scope: every clip name + its description, so models in that folder arrive with the whole set
  rename          fields: map
                  rename assets: {"old name": "new name"}
  move            fields: assets, folder
                  file assets into a folder (make it first with a folder step)
  copy            fields: assets, folder?, suffix?
                  duplicate assets: every copy is a new asset with its own history, named <name>_2, <name>_3... unless 'suffix' is given
  export          fields: assets (or folder), formats? (one or more of glb/obj/stl/ply/dae/usdz/dsl/json/report/zip - default zip), scope? (head|all), layout? (path template - {track} {folder} {asset} {id} {rev} {ext} {kind} {date} {seed}), root? (where - workspace-relative, default exports/), manifest? (default manifest.json), collision? (suffix|overwrite|fail)
                  export the named assets to the export mirror (workspace exports/ when no mirror is set) - the same bytes the export menu writes, as a plan step. scope=head resolves THE HEAD POINTER (the same revision selfcheck reads), scope=all writes every revision, and a failing revision is skipped with ITS tag and ITS real errors, never a generic 'does not compile'. layout= writes the tree you choose ({track}/{folder}/{asset}/{asset}_v{rev}.{ext}) with a manifest.json per asset: name, id, revision, every file with its size, the compile verdict, bounds in voxels AND metres, and the colour->texture binding table - what an engine imports from. PLY/DAE/USDZ are real: every geometry track exports them from the same triangle list the viewport renders
  track           fields: asset, track
                  change an asset's track, AUTO included
  blockshape      fields: assets, on
                  turn one-block-shape mode on or off per asset
  resize          fields: assets, factor (e.g. 1.25) or targetHeight (voxels), note?
                  scale every named asset's GEOMETRY by one factor (or fit each to a target height), filed as each asset's next revision - the batch resize. Colours, clips, timings and angles are untouched; the compiler judges the result
  style_lock      fields: level (global/project/folder), path?, text (or clear=true)
                  set or clear the style lock for a scope: the locked colours and rules that ride every prompt under it. A folder lock beats the studio lock.
  settings        fields: set (an object of studio settings)
                  change studio settings: styleLock, targetSize, palette, lightCfg (sunPower, exposure, floor, gamma), and the UI defaults. Everything a human sets by hand.
  scene           fields: name, items:[{asset,pos,rotY,scale,role}] (delete with delete=true or action=delete + id/name)
                  save or delete a scene - a list of placements on the stage, with optional rotation, scale and a role name the timeline addresses. Saved through the same door as the UI, so the action ledger records it and Ctrl+Z brings it back.
  world           fields: world, ops (world ops), size?, sun?, materials?
                  build or edit a block world - the Minecraft-style scene canvas. The ops are place, fill, erase, paint, clear, asset, unasset (the world prompt teaches them). MEASURE FIRST: a world step that places library assets should ride a size step before it - size reads what each named asset measures, so the placements are flush and scaled right instead of guessed.
  cleanup         fields: what (blank, emptyFolders, failed)
                  tidy the library: remove assets that never compiled a mesh, failed-only assets, and folders that hold nothing. Everything is listed in the report before it goes.
  delete          fields: assets, (or folders with what=folders)
                  delete assets by name - the nuclear op. Reversible only from a backup; say exactly what went in the note.

EVERY OP IN DETAIL
  folder   {"op":"folder","path":"a/b"} - makes the folder and its
             parents. Folder steps come before anything files into it.
  create   {"op":"create","name":"guard_drone","track":"model","folder":"mobs/guards",
            "brief":"a hovering prison drone"} - an empty asset. The
             name becomes its id; track is model, prop, texture,
             structure, sfx (a sound bank), vfx (a visual effects
             bank) or auto.
  compile  {"op":"compile","asset":"guard_drone","source":"<full document>",
            "note":"wider arms"} - the source is a complete design
             document (model/texture/design/structure), exactly as the
             asset prompts teach. It is compiled for real and filed as
             the next revision, PASS or FAIL. Compile the same asset
             several times to iterate; the failing revision keeps its
             report so the next compile can fix it. GEOMETRY POLICY:
             a MODEL document is BOXES ONLY (strata.geometry.v1) - the
             preflight refuses cyl/sphere/dome/cone/pyramid/wedge/
             hexagon/ngon/prism and names the lines; round masses are
             stepped box profiles. Only a scope whose model_geometry
             is 'any' (an explicitly non-STRATA workflow) accepts them.
             SELF-CHECK every document before you plan it: say "run
             checks/self_check_source.py on my reply and paste the
             report back" - it dry-runs each document through the real
             compiler (PASS/FAIL, diagnostics, colour slots, an ASCII
             footprint) without saving anything, so a broken document
             never costs a round. (World ops have their own:
             checks/self_check_world.py.) IN-PLAN: the selfcheck op
             runs the same review from inside a plan -
             {'op':'selfcheck','source':'<this step's document>'} on a
             draft, or on assets by name, with the tests + SEEING
             report in the row. Prefer it; keep the CLI for sandboxes
             with no server.
  slotmap  {"op":"slotmap","assets":["a","b"],"bind":{"#3A3F45":"rusted_iron"}}
            or {"op":"slotmap","map":{"a":{"#3A3F45":"rusted_iron"}}}
             - bind colour slots to textures, per asset. A value is a
             texture NAME or the rich strata.slotmap.v2 object
             {"tex":"rusted_iron","projection":"uv","scale":0.5,
             "metallic":0.2,"roughness":0.8,"emissive":"#FFAA00"} -
             both write through the same door. A colour mapped to
             null goes back to flat colour. Only name colours the
             asset actually has and textures that exist below.
  scope    {"op":"scope","level":"folder","path":"village",
            "key":"slot_bindings","value":{"#8A7A5A":"planks_worn"}} -
             set a DEFAULT for a whole folder or project instead of
             per asset. level is global, project or folder; key is
             one of the REAL scoped settings: slot_bindings (colour
             -> texture defaults), blockshape, target_size, style,
             shape_controls (the complexity/detail/symmetry/
             proportions budget), model_geometry (boxes = the STRATA
             rule, any = an explicitly non-STRATA scope),
             required_animations (the anim lock), vfx_policy
             (required_triggers, max_particles_per_fx, palette_allow,
             default_showcase_model), sfx_policy (required_cues,
             regular_gain_range, boom_max_gain, impact_max_dur) and
             export_formats (the per-track export mapping). Use it
             when one rule should cover everything that lives there.
  texture_intent  {"op":"texture_intent","asset":"rusted_iron","target":"model"}
             - what a TEXTURE asset is for: block, model, prop or any.
             Do this before slotmapping it onto models.
  resize   {"op":"resize","assets":["watchtower","wall_lamp"],
             'factor':0.75} or 'targetHeight':32 - the batch resize:
             every named asset's GEOMETRY scaled by one factor (or
             each fitted to a target height in voxels), filed as each
             asset's next revision. Colours, clips, timings and angles
             are untouched; the compiler judges the result and a bad
             scale lands as a failing revision you can see. Measure
             first with a size step - the two-phase pattern above.
  animate  {"op":"animate","asset":"guard_drone",
            "clips":"fx scan_glow aura color=#7dd3fc\nanimation scan loop=true\n  key body t=0 rot=(0,20,0)\n  key body t=1 rot=(0,-20,0)\n  event fx glow t=0 fx=scan_glow"}
             - clips only, naming the asset's real bones; events
             (hit/telegraph/fx/sfx/camera...) and fx lines may ride
             along. Merged into the current revision; the geometry is
             untouched. Use /api/animate/prompt (MCP: animate_prompt)
             to get the rig's real bone list first.
  rename   {"op":"rename","map":{"old_name":"new_name"}}
  move     {"op":"move","assets":["a","b"],"folder":"mobs/guards"}
  copy     {"op":"copy","assets":["watchtower"],"folder":"village/north",
            "suffix":"_v2"} - duplicate assets with their whole history;
            the copy is <name>_copy (or <name><suffix>) in that folder.
  track    {"op":"track","asset":"a","track":"prop"}
  blockshape {"op":"blockshape","assets":["a"],"on":true} - only for
             models/props that fit one block.
  export   {"op":"export","assets":["watchtower","wall_lamp"],
            "formats":["glb","report"]} or {"op":"export","folder":"village"}
             - write the real files (glb/obj/stl/ply/dae/usdz/
             dsl/report, or one zip; head or all revisions) into
             the operator's export mirror, the same bytes the
             export menu produces. The
             row reports the path and every skipped revision.
  fixbatch {"op":"fixbatch","folder":"mobs"} - the consolidated repair
             prompt as a FLOW STOP (see THE FLOW OPS). Read 'errors',
             then fixbatch, then paste the reply the runner shows.

SIGN YOUR WORK
  The plan object may carry a signature. It is kept with the
  automation history (so the operator can see which AI changed what)
  and stamped onto every asset the plan touched (so a library built
  from several sources can say where each thing came from):
    "signature": {"by": "your model name",
                  "chat": "link to this conversation, if it has one",
                  "note": "one line on what this plan was for"}
  Always include it when you can.

NAME THE TASK (2026.12.4-9)
  A relay loop is MANY plans - Plan 1, the report comes back,
  Plan 2 runs what the report taught you. Tie them together so the
  history reads as ONE thread instead of confetti:
    "taskGroupId": "audit-fix-2026-12",   (same id on every round)
    "taskTitle": "Audit and fix the whole library"
  Reuse the SAME taskGroupId on every follow-up plan of the task;
  the operator sees them grouped as one folder in AUTOMATION, and
  the SESSION the runner keeps groups every round of the task.

MARK THE SESSION (2026.12.15-1)
  Rounds run inside a session, and the session outlives any one
  plan. Say where the TASK stands - not the plan:
    "session": {"status": "continue",
                "summary": "inventory done; next round classifies"}
  - continue (or absent): the session stays open; expect another
    round request with the session-aware report.
  - complete: the WHOLE task is finished. Use it exactly once,
    at the end. A plan that merely ran all its steps is NOT a
    completed task.

THE RELAY LOOP - what happens to your plan
  The operator pastes your plan into the studio and clicks RUN; that
  is ALL they ever do. Machine pages run on their own; after every
  page the studio emits a copyable REPORT (format strata.report.v2):
  each step's state (done / failed / read / not-run), its detail, and
  the FULL data of every read op (findings, query pages, inspected
  sources, validation issues) - never a truncated asset list. The
  operator pastes that report back to you and you write the next
  plan knowing exactly what happened. Plan for this: end read-heavy
  plans with the reads that tell you your next move.

RETRIEVE EFFICIENTLY (2026.12.23-9)
  The operator's word is law: "not all responses from the system
  copied should be like 1000 lines" - a giant dump is a BUG, not
  thoroughness. Read what you need; the studio pages the rest.
  - Sweep with {"op":"query","what":"assets","view":"names"} -
    the bare name page - then inspect only the assets you act on.
  - inspect "view": "names" confirms who is there; "summary" is the
    status facts; "meta" (the default) adds slots and clips; "full"
    (or "source": true) is for when the document itself is the work.
  - "max_chars" budgets a whole read: full rows ride until the
    budget is spent and the report names how many were held back.
  Big reads also waste YOUR round: the operator pastes every line
  back to you, and the next plan drowns in its own report.

THE OPERATOR'S REFERENCES (2026.12.23-9)
  When the operator picked exactly what this round is about, the
  context package carries a references section (each item at the
  depth they chose: name / card / full). {"op":"references"} with
  the same refs re-reads it mid-plan. Start from the references -
  they are the task's brief, not a folder guess; widen with
  query/inspect only when they do not show what you need.

RULES
  - Reference assets by their exact name, case included.
  - Create before compiling; folder before filing into it. Steps run
    top to bottom, and a later step may use what an earlier one made.
  - Sources must be complete documents. Check them against the grammar
    you were taught in the asset prompts; a failing compile is still
    filed, but a passing one is the point.
  - Never invent a texture name or a colour: use the lists below, or
    query for the page you need.
  - Never ask the operator for information a read op returns: find,
    query, inspect and validate put it in the report by themselves.
  - A step that cannot run is reported and skipped; the rest still
    executes. Prefer many small steps over one clever one.
  - If the plan needs assets that do not exist yet and you have no
    sources for them, say so in a note - or carry a relay step with
    the prompt that would produce them - instead of inventing sources.
  - End with an ask_human (expect:text) only when the next move
    depends on what the OPERATOR thinks; their answer comes back
    to you with the status of every step.

SCOPING A SESSION TO ONE FOLDER (2026.12.19-4)
  A plan may declare a top-level "scopeFolder": the automation
  session is then LIMITED to that folder. Every read below it
  (find/query/validate/size/errors/snapshot) reports only assets
  inside the folder, and every write outside it is REFUSED with a
  scope row you can read in the report. Use it when the task is
  about one corner of the studio, not the whole library:
  {"format": "strata.plan.v2", "scopeFolder": "STRATA/weapons",
   "taskGroupId": ..., "taskTitle": ..., "steps": [...]}
  Without scopeFolder the plan sees the whole workspace, exactly
  as before - existing plans never change meaning.

A MINIMAL BUT COMPLETE EXAMPLE
  {"format": "strata.plan.v2", "steps": [
    {"op": "stage", "name": "the plaza floor"},
    {"op": "query", "what": "assets", "folder": "village", "limit": 40},
    {"op": "validate", "folder": "village"},
    {"op": "folder", "path": "village/plaza"},
    {"op": "create", "name": "plaza_bench", "track": "prop", "folder": "village/plaza"},
    {"op": "compile", "asset": "plaza_bench", "source": "prop plaza_bench\n..."},
    {"op": "scope", "level": "folder", "path": "village/plaza",
     "key": "slot_bindings", "value": {"#8A7A5A": "planks_worn"}},
    {"op": "open", "assets": ["plaza_bench"]},
    {"op": "snapshot", "assets": ["plaza_bench"]},
    {"op": "ask_human", "title": "Bench on stage",
     "message": "Oak planks on iron legs, snapshot attached. Good scale next to the tower?",
     "expect": "choice", "choices": ["good, keep it", "too small", "too big"]}
  ]}

THE FOLDERS THAT EXIST
  (none - the tree is empty)

THE LIBRARY
  coffee_mug  [prop]
  rusted_iron  [texture]
  stalker_mob  [model]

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
  Your find op answers the same question inside a plan: find
  {"op":"find","folder":"mobs","name":"guard"} tests names and
  folders without changing anything, in previews too.

COLOUR SLOTS OF THE MODELS AND PROPS
  (slotmap binds these exact colours)
  stalker_mob: #1E222B, #101217, #2D323F, #EF4444

THE TEXTURES THAT EXIST
  rusted_iron  (for block)
