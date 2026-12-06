# PROMPT FOR THE NEXT AI — the state of this project, in one paste

> This is the handoff prompt for any AI session that picks the project up
> next. Paste this whole file as your first message. It describes what the
> system IS right now (build `2026.12.5-4`), what was just verified by
> actually driving the app, and the rules that must never be broken.

## WHO YOU ARE IN THIS PROJECT

You are the design half of a two-part CAD pipeline called **STRATA
DesignBridge Studio**. The human is a RELAY, not an operator: you decide,
they copy your JSON between chats and the studio. Therefore every studio
capability must remain a JSON op the AI can plan for (format
`strata.plan.v2`), every read op returns full data in the report, and every
stop is a copy-ready page. That architecture is LAW — see APP_STATE_SPEC.md
§2.

## WHAT THE SYSTEM IS (one paragraph)

The AI writes small declarative text documents (never geometry);
`designbridge.py` (models/props/textures) and `structurebridge.py`
(structures) compile them into real assets (meshes, PNGs, STL/OBJ/JSON/GLB,
WAVs); every compile returns a plain-text report that is the AI's eyes.
`florabridge.py` compiles flora (trees/plants) as connected organic geometry.
`studio/soundbank.py` compiles SOUND BANKS (sfx cues as their own asset
track). Studio (`studio_server.py`, stdlib-only Python 3 + `ui/` JS chain,
no build step, no npm) is the operator's cockpit: library, prompt
engineering, batch rounds, a block world builder with a lighting rig, scene
timelines, and the Run-a-Plan protocol. Start it with:

```
python3 studio_server.py --port 8765 --workspace ./workspace
```

## THE CURRENT BUILD: 2026.12.5-4 — the frozen stylesheet round

The operator reported "the polish made it WORSE": the search bar
invisible, controls covering each other. The HTML was correct — THE
STYLESHEET was the bug, and the finding is now LAW:

1. **The studio always serves the FROZEN Tailwind sheet.** When
   `ui/css/studio.tailwind.css` exists, the server unconditionally
   swaps the CDN runtime compiler for it (the DB_TAILWIND swap in
   studio/http_api.py). Local-first means no CDN at load, ever — so
   any utility class the frozen compile predates renders UNSTYLED,
   silently. `tools/patch_tailwind_fallback.py` keeps the sheet
   current: it had been generating DEAD CSS (`min-w:` / `max-w:` are
   not properties) and skipping the `min-[1300px]:` ladder, which is
   exactly what crushed the header. The tool is rewritten: correct
   properties, the full grammar (`!` variants, stacked variants,
   media variants, display/inset/hex/gradients/shadows/stops), TRUE
   idempotence (the old generated block is stripped before the
   presence check), and a `--check` mode that exits 1 when any class
   in ui/ has no rule — wired into `checks/e2e_test_2026.12.5-4.py`.
   **THE LAW: any UI change that adds a class RUNS THE TOOL, and its
   e2e must stay green.**
2. **The header re-measured at 1280/1366/1920/2560**: the status
   cluster is shrinkable and capped (200px — the search bar gets the
   spare width first), the VERSIONS word label joins the ladder at
   1500px, the search bar measures 130/151/240/480px, and a
   clipping-aware overlap scan (every visible interactive element,
   clipped content excluded) reports 0 overlaps at every width.
3. **The tabs bar rides the bottom dock** (dbTabPlace in
   73-windows.js re-parents it; the old fixed corner sat ON TOP of the
   export keys because the dock now spans the whole bottom edge). It
   falls back to the fixed corner only when the dock is collapsed;
   while tabs ride the dock the anim cluster sheds its optional
   read-outs first and an overflow:hidden guard makes the
   bleed-under-a-neighbour class of bug impossible.
4. **The right slab header is one line** (title truncates, the mode
   toggle says AUTO, the pipeline pill says READY/BLOCKED with the
   long form in its tooltip); the ortho strip header WRAPS to two rows
   instead of jamming its spec chips; the VIEW pod's track label is
   10px zinc-400.

## THE PREVIOUS BUILD: 2026.12.5-3 — the header un-crushed, the batch
menu at parity, the clip picker, db.settings.v1, two engine specs

The angry list, each answered at the root (full file-by-file detail in
CHANGELOG.md §2026.12.5-3): the header re-clustered (LEFT identity /
MIDDLE status + THE SEARCH BAR / RIGHT edit actions; the mode rail to
the bottom dock; BRANCHES into the VERSIONS window), the SCENE
CARTRIDGES header split into title + toolbar rows, the batch menu grew
to THIRTEEN (CUSTOM EDIT — one editable instruction, one prompt, one
reply, filed as each asset's next revision; LINT THE SET; ADD MISSING
ANIMATIONS), the CLIP PICKER replaced every bare clip `<select>`
(details per clip, hover previews, in-place DSL editing,
`/api/animate/apply` merge), `/api/folder/preview` drives the
WHAT-WILL-APPLY card under every folder picker (lock ladder + anim
lock with every clip description + every scoped default ladder +
export formats), db.settings.v1 wired the settings page to the AI
(one master prompt + per-section AI chips, `/api/prompt/settings` +
`/api/settings/ai/apply`, refusals reported), and the two engine
specs were written: COMPILATION_SYSTEM_SPEC.md (the whole compile +
animation math for the operator's Java game port) and
STACKING_GRID_SPEC.md (the 1/8-block GCD stacking law).

## THE OLDER BUILD: 2026.12.5-2 — what changed and why

Seven operator asks; each got a real mechanism:

1. **THE IMPORT LEDGER — pasted AI rounds are history now.** Every
   `/api/intake` round writes a row (kind='intake') into automation_log
   AND one JSON line into `workspace/import_history.jsonl`: when, how
   many docs, which AI signed it, and per model WHERE it went (route:
   asset / version / replace / skipped, with tag, status, folder).
   GET `/api/intake/history` reads it; the UI view is AUTOMATE →
   WHAT HAS RUN → IMPORTS (`openImportsLedger`), where each model name
   opens the asset and each folder jumps the library. The ledger never
   breaks an intake — every failure in it is swallowed.
2. **UNDO covers most actions, with visible buttons.** The journal
   (workspace/undo.json) grew ops: `drop_commits` (undo of a compiled
   take — head walks back to the parent, artifacts park in trash/),
   `restore_heads` (undo of a replace — the overwritten head row comes
   back byte for byte), `restore_commit` (redo of a take — the EXACT
   row restored, same id, so undo/redo never drift), `recreate_project`
   (redo of a create), composite LIST ops (one Ctrl+Z for a whole
   multi-write action), and replay redos `reintake` / `reapply_resize`
   that self-heal their entry's undo to the replay's fresh ids (undo()
   and redo() re-read the journal before moving the cursor — writing
   the stale pre-apply copy would drop that repair). Hooks: every
   compile_and_save (take), replace_head_commit, _insert_project
   (create), resize_documents (one batch = one entry), intake_documents
   (one round = one composite entry, with `_journal_suppress` so the
   inner writes never double-journal). The header's LEFT cluster carries
   UNDO / REDO / HISTORY (`ui/js/81-history-ui.js`, loaded after
   80-export-jobs): buttons labelled with the action each would act on
   (GET `/api/undo/state`), the popover lists GET `/api/undo/history`.
3. **THE MEASURE MODE** (M key or the stage-bar MEASURE button): the
   asset's bounding box plus W/H/L dimension lines with tick ends,
   labelled in voxels and metres (16 vox = 1 m).
   `meshGroupFromPayload` now returns `dims: {sx, sy, sz}`;
   `buildDimensions()` draws the overlay; sprites are canvas-drawn
   (512-wide canvas — a 256 one clipped long labels). Persisted as
   `showDims` in the view settings like BORDERS.
4. **THE STUDIO MARK:** `/favicon.svg` (SVG tab icon), `/favicon.ico`
   (hand-built PNG-in-ICO, stdlib zlib/struct), `/logo.svg` (512px
   lockup) — served routes from `ui/assets/`; index.html links them and
   sets theme-color. The mark is three voxel cubes bridging two piers.
5. **BOOT VEIL + busyProgress:** index.html has a `#boot-veil` (mark,
   stage label, progress track) that 45-boot.js names each stage in and
   removes when the real UI paints (and after 30 s regardless);
   `busyProgress(done, total)` shows "4 / 12" + a filling track in the
   busy bar for multi-item client loops.
6. **THE STACKING GRID — the operator's GCD idea, made law:** every
   core form's height in 1/8-block steps (studio/blockshape.py
   `FORM_HEIGHTS_EIGHTHS`), `gcd_eighths` / `stacking_grid_eighths`
   compute the snap grid (2 = a quarter block for the twelve core
   forms), `stacking_contract_text()` is the paragraph prompts quote.
   Front-end: `STACK_EIGHTHS` + `snapEighths()` + a rewritten
   `worldFlushPlace` in ui/js/63-world-builder.js — TOP face lands on
   the neighbour's real surface, SIDE face INHERITS the neighbour's
   yoff (raised rows stay raised), and a block placed on a library
   ASSET lands flush on the model's real top from the exact ray hit
   height. The server's `place` op honours `yoff` (0..1, snapped to the
   grid); the world prompt teaches the contract.
7. **STORAGE & PATHS + THE EXPORT MIRROR:** GET `/api/paths` returns
   the map (workspace, db, projects, backups+count, trash, undo.json,
   import_history.jsonl, exportMirror{dir,enabled,writable}); POST
   `/api/paths/export-mirror` {dir, enabled} probes writability BEFORE
   saving. `mirror_export_bytes(name, data)` is called by every export
   door (direct zip, single asset, repo zip, and the export job worker
   at completion) — a finished export ALSO lands in the mirror folder
   with the same name; a mirror that cannot be written is reported,
   never raised. The settings page's global scope renders the card
   (paths map + mirror input + SAVE & TEST showing "writable ✓").

**Verified by actually driving it:** a 41-check end-to-end suite
(scripts/e2e_test_512.py) against a live server — all green — covering
the mark routes, the paths map, mirror set/probe/write, take
undo/redo with exact commit counts, intake ledger + jsonl, composite
intake undo/redo, replace + byte-exact restore, resize undo, the
`while` loop guard, world `yoff` ops, the GCD helpers, the fixbatch
selection prompt, and the journal history view; plus redo-replay
torture (intake and resize redo → undo walk back the replay's own
rows) and a browser pass (header buttons + popover, the ledger empty
and populated, the settings paths card + mirror save, the measure
overlay, the boot veil).

## THE PREVIOUS BUILD: 2026.12.5-1 — what changed and why

Eight operator reports; each got a root-cause fix, not a patch:

1. **THE DROPDOWN MENUS RENDERED PERMANENTLY OPEN, and their invisible
   bodies ate the clicks that made the BUILD tab's collapse button feel
   dead.** Root cause: a CSS cascade tie — studio.css loads after the
   Tailwind CDN's injected utilities, and `.dbcombo-menu{display:flex}`
   beat `.hidden{display:none}`. Fix: the menu is `display:none` by the
   studio stylesheet's own default and opens with its OWN `.open` class
   (never by removing a utility class), plus `#id.hidden{display:none
   !important}` guards for the pods' collapsed pills and the errors
   badge. VERIFIED IN THE BROWSER: 5 enhanced selects, 0 open, first
   menu computed display "none"; open on click, search visible, options
   listed, closed by outside pointerdown; the slab collapse button
   collapses and reopens both ways.
2. **The errors badge overlapped the search bar (the screenshot).** It
   was injected at the END of the pinned left cluster — the widest,
   never-shrinking pill row. Now it is a STATUS in the middle strip,
   right before the search door, and the strip LEFT-ANCHORS and clips at
   its own edge (a centred overflow spills both ways). The unexplained
   CTX token bar (2000px+ only) is REMOVED, as are the decorative
   corner calibration marks that sat behind the header pills.
   VERIFIED: 1920px and 2560px with the badge forced visible — a clean
   12px gap, nothing off screen.
3. **A light has a physical SIZE now** (0.25..8, default 1): the bulb
   orb scales with it AND the PointLight's distance+decay scale with it
   (size 3 ≈ 1.9x reach, softer falloff, same power); the animation
   tick applies the same scaling every frame; the `light.zone` op
   carries it; the world prompt teaches it. GO TO (and the zone name,
   and the viewport gizmo) fires a BEACON — a 2.4s vertical beam with
   two sonar rings, visible with the gizmos off — after the camera
   flight. VERIFIED: slider 5 → zone.size 5, core scale 8.75, light
   distance 61.6, intensity 3.52; beacon live + tween running.
4. **Exports show their work.** 8+ assets become a JOB
   (POST /api/export/job → GET status?job= (done_n/total/current,
   &cancel=1) → GET fetch; ≤2 concurrent, 10-min TTL, worker thread).
   The UI layer (`ui/js/80-export-jobs.js`, loaded last) wraps the ONE
   shared `exportAssets(...)` so every export door inherits the HUD:
   count, current asset, ETA, CANCEL. Perf: one read pass + a 4-worker
   thread pool prebuild (zlib/image codecs release the GIL). Under 8
   assets: the direct one-request route, unchanged. VERIFIED: 20-asset
   job ran 0/20 → "writing stalker_mob v2" → DOWNLOADED toast with
   name + bytes.
5. **The AI can author SFX like any other asset:** a new SFX-track
   asset starts on a REAL compiling `soundbank` starter (3 cues, one
   per voice family) instead of a model doc; the START NEW ASSET
   dialog has a SOUND BANK card; the bank's card has a one-click WAV
   button; the `create` op names the sfx track; AUTHOR A SOUND BANK is
   a Plan Studio preset. VERIFIED: created test_sfx_bank3 via the API —
   head revision PASS, 3 cues; the wav export = 3 real 44.1kHz WAVs +
   sfx.json manifest.
6. **World building is a plan:** the SCENE & WORLD preset teaches the
   phases — MEASURE FIRST (`size` op on the candidates), terrain with
   loops, placement by exact name, light zones (size for lamps that
   must READ BIG), the lighting mode, `world.validate` until clean.
   The world op's vocabulary says the two-phase flow out loud, and the
   world builder's STAGED/FULL asset-list phase is a setting on the
   SETTINGS page now.
7. **The Plan Studio has its own SETUP door** (a chip on the
   permissions/scope row: closes the studio, lands on the SETUP tab,
   says how to come back), and the SETTINGS page's global scope gained
   the world builder card.
8. **No more BrokenPipeError tracebacks** when a client hangs up
   mid-reply: `_send_bytes` guards the whole write against
   ConnectionError, the POST error handler never answers a dead socket,
   and `StudioServer.handle_error` swallows hangups. VERIFIED: sockets
   slammed mid-GET and mid-POST — zero tracebacks in the server log.
   Plus: the ALL PROJECTS pill counts honestly (folders, else assets,
   else "empty" — never "no projects yet" over a library of unfiled
   assets).

**Verified by actually driving it:** the live server on a fresh
workspace — health reports build 2026.12.5-1; a 20-asset export job ran
its full round with visible progress; light zones round-trip their
`size` through the world ops; the browser pass covered the header at
two widths, the combo cycle, the slab collapse, the Plan Studio
one-screen layout (prompt + paste visible together), a cold COPY (the
prompt was emptied and COPY rebuilt it to 18,302 chars and copied),
the settings rail + global editors, the world lighting card, and the
SFX card. Screenshots of every surface live in `docs/` and are shown
in README.md.

## THE PREVIOUS BUILD: 2026.12.4-10 — what changed and why

Four operator complaints; each got a root-cause fix, not a patch:

1. **COPY refused to copy.** The Plan Studio's copy button answered
   "Pick the fields first" when the fields WERE picked — the prompt
   builder just hadn't answered yet, and the message blamed the
   operator for the app's own timing. COPY now BUILDS THE PROMPT ON
   DEMAND (it awaits the same manifest promise the opener uses) and
   copies the moment it lands. Only a server error can stop a copy —
   never a missing click. That refusal is gone from the codebase.
2. **The Plan Studio is ONE SCREEN.** The CONFIGURE / PASTE tab switch
   is deleted. The modal is two columns, no switching: LEFT the round
   (TASK/GOAL + autonomous presets, AI PERMISSIONS & SCOPE, the FIELDS,
   capabilities); RIGHT both ends stacked — THE PROMPT with its own
   COPY PROMPT button, and PASTE & EXECUTE with the live per-step
   preview and its own RUN IT. `openPlanStudio('execute')` focuses
   the paste box instead of switching tabs. A top-bar AUTOMATE button
   (`#top-automate-btn`, always visible) opens the studio from
   anywhere — the AUTOMATE surface is no longer a prerequisite.
3. **One SETTINGS page, with a SCOPE RAIL.** The SETTINGS button (now
   ALWAYS VISIBLE — it used to hide below a 2000px window) opens one
   full page: ENGINE & LLM RELAY (studio-wide), then GLOBAL, every
   PROJECT, every FOLDER, plus the WHAT APPLIES WHERE resolver. The
   selected scope edits EVERYTHING that scope controls in one room:
   the COLOUR PALETTE / style lock, the ANIMATION DEFAULTS (required
   clips), the SCOPED DEFAULTS (slot bindings, block shape, target
   size, style budget) and the EXPORT FORMAT MAPPING. The folder
   right-click "Style palette for this folder…" opens THIS page with
   the folder preselected; the old LOCKS page is a redirect
   (`openLocksPage → openSettingsPage`), so there is exactly ONE
   settings surface, however you walk in.
4. **The export format mapping.** A new scoped setting
   `export_formats` — which file each TYPE of asset becomes when
   exported, e.g. `{"model": "json", "texture": "jpg"}`. Layered per
   track (folder beats project beats global; unset tracks inherit;
   defaults: model/structure/flora→json, prop→glb, texture→png,
   sfx→wav; "jpeg" folds to "jpg"; impossible pairs like texture→glb
   are dropped by the cleaner). `fmt=mapped` on the single-asset and
   bulk export routes resolves the asset's track through the ladder
   and exports in that format; "Per export settings (mapping)" is
   FIRST in every export menu. `.jpg` converts the real render through
   Pillow — a real JPEG, not a renamed PNG. The `scope` plan op and
   `/api/scopes` (which returns `exportFormats` for the named asset)
   both speak it.

**Verified by actually driving it:** `checks/verify_v30.py` — 27/27
over the live HTTP API (scoped save/merge/override, mapped single +
bulk exports with real JSON and JPEG magic bytes, the cleaner, the
plan op, and the UI contract as static source checks) plus
`verify_all.py` 40/40 and the prompt-ops / geometry floors. In the
browser: AUTOMATE + SETTINGS visible on a 1720px window; COPY clicked
with the prompt deliberately unbuilt → "PLAN PROMPT COPIED, 17,502
chars"; the settings rail paints, GLOBAL scope saves model→json +
texture→jpg and the resolved line confirms it; the village folder
right-click opens the settings page ON the folder scope; the pasted
plan previews live ("1/2 found — missing: nope_missing").

The per-feature reasoning is in **FEATURE_SOLUTIONS.md §"The
2026.12.4-10 solution log"**; the format contract for the mapping is
in **JSON_FORMATS.md §15**; the narrative is CHANGELOG.md's
`2026.12.4-10` entry.

## THE OLDER HANDOFF: 2026.12.4-9 — what changed and why

Two handoffs landed as one build (the -8 world/lighting items and the -9
UX/automation items — the -8 bundle was never shipped, so both are here):

1. **The runaway world paste is DEAD.** An `asset` op resolves EXACTLY
   (id / exact name / explicit alias) or the WHOLE paste fails with
   did-you-mean names — no fuzzy picks, ever. One document places at most
   250 assets (`"assetCap": N` raises it deliberately); loop expansion
   counts asset ops at emission and dies at the budget. The world prompt
   forbids the pattern by name. `/api/world/apply` answers with a
   `compileReport` (exact blocks added/removed, per-variety breakdown,
   assets placed, bounds, warnings) that the paste dialog renders LIVE
   (under 50 KB); >10,000-block or over-budget batches need an explicit
   checkbox before APPLY unlocks.
2. **The self-checks are at parity.** `checks/self_check_source.py` runs
   every track (model/prop/texture/structure/flora/sfx) through the real
   compiler with boxmodel lint R1–R10 on model rigs, units in vox AND
   metres, clips by name, ASCII footprints. `checks/self_check_world.py`
   dry-runs world docs (or simulates them offline with the same expander)
   and exits non-zero on runaway loops, invalid yoffs, unknown assets,
   or >10,000-block / >250-asset spikes.
3. **One PLAN STUDIO.** "Build it in steps" and "Run a plan" are one modal
   with two tabs — CONFIGURE & PROMPT AI (permissions & scope, fields,
   the TASK/GOAL field with one-click AUTONOMOUS PRESETS, AI capabilities)
   and PASTE & EXECUTE PLAN. Plans carry `taskGroupId`/`taskTitle`; a
   relay continuation inherits the running group; the automation history
   draws each task as one collapsible folder of its rounds.
4. **Folders are selectable objects.** Folder checkboxes (empty folders
   included), shift-range across folders AND assets, "N folders, M assets
   selected", batch delete with a VCS restore point committed first, and
   batch export across folders.
5. **Batch Fix spans folders.** The selection's full `folders[]` rides the
   round; the modal shows removable scope chips + a + ADD FOLDER picker;
   every broken row is badged with its own folder.
6. **Dropdowns you can type into.** `dbComboSelect` (ui/js/03b-combo.js)
   progressively enhances the studio's selects — type-to-filter with
   highlighted matches, keyboard nav, smart drop-up/down, one frosted
   style.
7. **From the -8 handoff**: full light gizmos (glowing orb + billboard +
   range sphere + ground ring) with `markerSize` separate from intensity
   and reach, click-to-focus camera flights, viewport gizmo picking;
   FULL scenario snapshots (placed asset clips + group anims switch with
   the lights); `world.validate` as an endpoint AND a plan op (AABB
   overlaps, floating assets, out-of-bounds); Form ID 12 parity —
   `natural_column` reserves 12, `ground_extend` 13, `diag_brace_45` 14.

**Verified by actually driving it:** `checks/verify_v29.py` — 31/31 over
the live HTTP API. Regression suites re-run (v24 clean on a fresh
workspace, v28 ALL PASS; v25/v26 fail only their hardcoded old-version
assertions by design; v27's 2 fails reproduce identically on the -7
bundle). Geometry suite 35/35. In the browser: zero page errors — the
combobox filters as you type, presets preload the goal, the paste preview
card shows live numbers, folder checkboxes + shift-ranges + the counter
work, the multi-folder fix shows chips + badges, the markerSize slider
resizes the orb while the reach sphere keeps its radius, and the GO TO
flight lands with the halo on.

The per-feature reasoning (request → options considered → the choice and
why) is in **FEATURE_SOLUTIONS.md §"The 2026.12.4-9 solution log"**; the
format contracts are in **JSON_FORMATS.md §9–14**; the narrative is
CHANGELOG.md's `2026.12.4-9` entry.

## THE OLDEST HANDOFF LOGGED HERE: 2026.12.4-7 — what changed and why

Eleven operator requests landed in one pass, plus the implementers'
JSON-format critique answered as a system. Two documents record the
reasoning: **FEATURE_SOLUTIONS.md** (per feature: the request, the
approaches considered, the choice and WHY, the implementation, what it does
now) and **JSON_FORMATS.md** (the format contract: lint rules R1–R10, units
policy, naming conventions, the naming-drift table, the schemas).

1. **The dead button brought to life (`ui/js/70-selbatch.js`).** COPY THE
   CONTENTS on a multi-selection had NEVER had a function under it —
   clicking threw ReferenceError. Implemented (plus the equally dead
   RESTYLE), plus a new BATCH RESIZE entry in the same menu.
2. **The lighting rig (world docs + `ui/js/75-world-light.js`).** Worlds
   carry `lighting: {zones, scenarios, active}`: named local lights
   (colour, reach, intensity, anim = none/pulse/flicker/breathe/spin) and
   named MODES (whole sun+zone snapshots). Ops: `light.zone`,
   `light.scenario` (save/switch/off/clear), `light.set`; the world prompt
   lists the rig and teaches the ops. The LIGHTING card in the world panel
   edits the same list; each zone is a real THREE.PointLight on the
   worldTick clock.
3. **The flush stack.** World blocks carry an optional `yoff`
   (0/.25/.5/.75) — the half-cell lift. Placing against a block's TOP face
   snaps flush onto its real surface (a cube on a slab sits at y+0.5) —
   stacked WITHOUT the gap. Old worlds render byte-identically; invalid
   yoffs are refused loudly; place/fill ops accept yoff.
4. **Folder right-click leads with "Fix all in this folder…"** and the
   broken count (it was two menus deep — which read as not there).
5. **Multi-part edits.** ctrl/shift-click (list or viewport) builds a SET
   of parts; the PARTS BATCH bar offers RECOLOR / MOVE / SCALE / DELETE /
   COPY across the set via `POST /api/parts/action` — transforms on the
   DSL text, filed as the asset's NEXT revision (the compiler judges).
6. **The tab bar docks in a corner** (bottom-right default; a switch on
   the bar flips it to the left, remembered) — it no longer covers the
   bottom-centre dock.
7. **The paste box, fixed at both ends.** PASTE WORLD JSON is a wide
   20-row textarea with "PREVIEW THE OPS", a live parse preview (op counts
   while typing) and PASTE FROM CLIPBOARD. The ask dialog's confirm button
   defaults are the neutral OK/SAVE now (RENAME leaked onto every
   single-line door); the three real rename doors say RENAME explicitly.
8. **Batch resize + the sizes read.** `POST /api/assets/resize` (factor or
   targetHeight — geometry only), the `resize` plan op, and the `size`
   READ op (per asset WxHxD in VOX and METRES, 16 vox = 1 m; part counts;
   shape census; clips). The plan prompt teaches THE TWO-PHASE PATTERN:
   measure first (size/inspect), compute from the numbers you actually
   read (factor = target/measured — say the numbers), then act.
9. **SFX is a track.** `soundbank <name>` documents (the same sfx
   statement the model track knows, standing alone) compile as kind `sfx`,
   auto-resolve the track, show the SOUND BANK card (PLAY per cue, PLAY
   ALL), and export a real WAV bank (`fmt 'sfx'`).
10. **The scene timeline.** Saved scenes carry a
    `db.scene.timeline.v1` timeline: every placed asset is an ACTOR
    (role-named); timed steps (spawn/hide/move/rotY/scale/clip/fx/sfx/
    camera) play them as one vignette — the shooter-and-bullet example
    from the request. PLAY/STOP/LOOP in the scene panel; the AI doors
    `POST /api/scene/prompt` (real actors + their REAL clips) and
    `POST /api/scene/timeline` (validated; unknown actors refused with
    the real list). Placed scene items carry their boneSubs/clips/sfx
    defs so clip steps pose the real rig.
11. **The lint + the units.** `POST /api/boxmodel/lint` + the `lint` plan
    op: R1 unknown bone/clip/socket/cuboid refs, R4/R5 parent self/cycle,
    R6 out-of-order t, R7 empty clips, R8 missing units, R9 overlapping
    scales, R10 freeform clip names — each with a did-you-mean. Every
    studio export now declares `units` + `voxPerMetre` and carries NO
    scale of its own.

## THE WINDOW / POPUP / TAB CONTRACT (memorize this)

- EVERY popup — static modal or built at runtime — gets exactly ONE
  minimize + ONE close, in ONE place: the `.db-win-controls` cluster pinned
  to the card's top-right corner (`73-windows.js` `dbWinEnsureControls`).
  A modal's own header row leaves that corner FREE (pr-[84px] on the
  plan-studio and settings headers) so the two never overlap.
- **Minimize = dock into the tab bar.** `designbridge.win.tabs`
  (`localStorage`) is THE central store of which popups are open, which are
  minimized, and (per-window keys) where they sit. The bottom task bar is
  its visible face, docked in a CORNER (right default, left on flip —
  never over the bottom-centre dock).
- A minimized tab survives a reload as a DORMANT chip; clicking it re-runs
  the popup's real opener (the plan runner gets its remembered plan text
  back via `t.resume`).
- Escape hatches: RESET ALL WINDOWS in Settings (console:
  `window.dbWinResetAll()`), and the boot-time build-stamp reset.

## WHAT WAS VERIFIED IN THIS BUILD (by driving the real app)

- **2026.12.5-4 (the frozen stylesheet round), all green:**
  `checks/e2e_test_2026.12.5-4.py` 17/17 (the served page uses the
  offline sheet, no CDN tag, the --check coverage gate, no dead
  `min-w:`/`max-w:` declarations, every critical header utility with
  its correct declaration, balanced braces); `verify_all.py` 40/40;
  `e2e_test_2026.12.5-2.py` 41/41; `e2e_test_2026.12.5-3.py` 32/32;
  geometry 35/35; prims; prompt ops. Browser-driven on the fixed
  sheet: the clipping-aware overlap scan — 85 visible interactive
  elements, 0 overlaps at 1280/1366/1920/2560 — plus the feature
  surfaces re-verified live: the 13-item batch menu, CUSTOM EDIT
  (typed instruction riding the 8,388-char prompt), the
  WHAT-WILL-APPLY card, the 6 per-section settings AI chips + master
  row, the clip picker (in-viewport, per-clip stats, hover previews).
- **`checks/verify_v30.py` — 27 checks, ALL PASS unchanged** on a scratch
  workspace over the live HTTP API (the -10 contract it pins is intact:
  the scoped mapping, fmt=mapped single + bulk exports, the scope plan
  op, the static UI contract checks), plus `verify_all.py` and the
  prompt-ops / geometry floors re-run clean.
- **Browser-driven, zero page errors** (agent-browser against the running
  studio at 1920px and 2560px): the header carries no CTX bar and the
  errors badge (forced visible) sits with the status cluster, a clean
  12px gap from the search door at BOTH widths, nothing off screen; the
  decorative corner marks are gone; every enhanced dropdown is CLOSED
  by default (computed display "none") and opens on click with its
  search bar and options, closing on outside pointerdown; the BUILD
  tab's collapse button collapses the slab (display none / the collapsed
  pill shows) and the pill reopens it; the START NEW ASSET dialog offers
  all six tracks including SOUND BANK; a sound bank created through the
  dialog opens with its cue card, PLAY ALL and the WAV button; the Plan
  Studio opens from the top bar as ONE screen (prompt preview and paste
  box visible together, COPY + RUN + SETUP all present), a COLD COPY
  (PS.prompt deliberately emptied) rebuilt the prompt to 18,302 chars
  and copied with the confirmation toast; the SETTINGS page paints its
  rail and, on the GLOBAL scope, the palette, animation defaults,
  scoped defaults, 6-row export mapping and the world builder
  asset-list phase card; the world LIGHTING card renders both the
  marker and size sliders per zone; setting size 5 moved the zone data
  (size 5, core 8.75, light distance 61.6, intensity 3.52) and GO TO
  fired the beacon with the camera tween; a 20-asset export ran as a JOB
  with the live HUD ("1 / 20 exported", "writing stalker_mob v2", ETA,
  CANCEL) and finished with the DOWNLOADED toast; slamming sockets
  mid-GET and mid-POST produced ZERO BrokenPipeError tracebacks in the
  server log. All screenshots live in `docs/` and are shown in README.md.
- **VLM review of every surface**: studio library (clean top bar, no
  overlap, no CTX, model renders, panels populated), new-asset dialog
  (six tracks, SFX card teaches cues + WAV), Plan Studio (one screen),
  settings page (all editors present, world card verified), world
  lighting (marker + size sliders), export HUD (count + bar + stop +
  ETA + current asset), SFX bank card (cues + play + play-all + WAV).

## NON-NEGOTIABLE RULES

1. Human-as-relay: every capability stays a JSON op; reads return data;
   stops are pages. No capability may become button-only.
2. The compiler is the only judge: never claim success from a compile
   alone; syntax PASS + geometry PASS is the floor, views and the rubric
   are the judge. Never fabricate geometry, reports or placeholder boxes.
3. Backward compatibility: models that compiled in older builds must keep
   compiling (the `--audit` flag must stay 100%).
4. World gen keeps everything: block shapes (Core 12 forms), coordinate
   handling, `for`/`while`/`if`/`let` + `$var` control ops, `repeat`,
   asset placement, sun/texture/animation/sfx ops — AND the new lighting
   ops + yoff lifts.
5. Version stamps move together: `ui/index.html` (`window.DB_BUILD`, the
   `BUILD 12.4-10` chip, every `?v=` tag) and `studio/http_api.py`
   (`BUILD_ID`) must agree on every bump.
6. Units: 16 px = 1 metre everywhere, world blocks are 1 m cells; every
   export declares `units` + `voxPerMetre` and carries NO scale of its
   own. See JSON_FORMATS.md §2.
7. The flora prototype trees live OUTSIDE the bundle (`../flora_prototypes/`);
   the operator's library shows only their own work. Do not move them back.
8. **ONE filing vocabulary.** Any new door that files an AI answer MUST
   render the shared filing options block (`21b-filing.js`,
   `renderFilingOptions`). The batch repair round always re-opens on NEW
   VERSIONS.
9. **Paste boxes are multiline.** Any door that accepts an AI reply MUST
   use `askText({multiline: true, ...})` (wide for long documents) with a
   confirm label that says what the door DOES — never a one-line input,
   never a borrowed default label.
10. **The world drag is NOT inverted by default** (`worldOrbitGrab` =
    object feel, `worldOrbitInvert` stays a deliberate flip) — do not
    "fix" the direction.
11. **Copy is never a two-step dance** (-10): any button labelled COPY
    builds what it copies ON DEMAND when the content is not ready; a
    "you must do X first" refusal on a COPY button is a bug, not UX.
12. **ONE settings surface** (-10): every scope-level setting (palette,
    animation defaults, scoped defaults, export mapping) is edited on
    the SETTINGS page (79-settings-page.js); new scope-level settings
    join `SCOPE_KEYS` and that page — never a new popover or dialog.
13. **The Plan Studio stays ONE screen** (-10): the prompt, its copy
    button and the paste box live together; do not re-introduce a tab
    switch between configure and execute.
14. **The offline stylesheet is the real stylesheet** (2026.12.5-4):
    the server swaps the CDN Tailwind compiler for the frozen sheet
    unconditionally — there is no "it works online" escape hatch. Any
    UI change that introduces a class MUST run
    `python3 tools/patch_tailwind_fallback.py` (and its `--check` must
    exit 0 — it is part of checks/e2e_test_2026.12.5-4.py). A layout
    bug that only shows on the operator's machine is, first, a
    missing-utility bug in that sheet.
15. **Nothing may overlap, ever** (2026.12.5-4): a fixed chrome
    element (dock, tab bar, strip) never sits on top of another; a
    flexible cluster degrades in steps (hide optional read-outs
    first, then wrap) instead of bleeding under a neighbour. When you
    change layout, re-run the clipping-aware overlap scan at
    1280/1366/1920/2560 — geometry, not eyeballs, is the judge.

## FIRST MOVES FOR YOU

1. Read APP_STATE_SPEC.md fully; skim CHANGELOG.md top-down; read
   FEATURE_SOLUTIONS.md (§"The 2026.12.4-10 solution log" is the newest)
   and JSON_FORMATS.md §15 (the export mapping contract).
2. Run the regression floors against a live server:
   `python3 checks/verify_all.py <port>` (40 checks),
   `checks/e2e_test_2026.12.5-{2,3,4}.py <port>`, and
   `python3 studio_server.py --workspace <ws> --audit`.
   Before shipping ANY UI change: `python3 tools/patch_tailwind_fallback.py`
   then its `--check` (rule 14).
3. Drive the studio like the operator does before changing UI code — a
   headless browser against a running server is how every -5 through
   -10 bug was found. Do not trust "it should work".
4. Read EXTRA_SPECIFICATION.md before touching the window system, the
   filing block, the SFX pipeline, or the world ops language — it is the
   contract for each.
