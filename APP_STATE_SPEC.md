# APP STATE SPEC — what this system is, for any AI that lands here

A standalone specification of the whole DesignBridge Studio system: what
exists, how the parts connect, what the human's role is, and where every
capability lives. Read top to bottom; each section stands on its own.

## 1. The one-paragraph picture

DesignBridge is a text-only CAD pipeline for language models: the AI writes
small declarative documents (never geometry), compilers turn those documents
into real assets (meshes, PNGs, STL/OBJ/JSON), and every compile returns a
plain-text report that is the AI's eyes. Studio is the operator's cockpit
around those compilers: a library, prompt engineering, batch rounds, a
world builder, and an automation protocol that lets a remote AI drive the
library through JSON plans while the human just carries messages.

## 2. The human is a RELAY, not an operator

The architecture assumes the planning AI and the studio are in different
chats. The human copies the AI's JSON plan into Run-a-Plan, runs it, copies
the generated report back out. Therefore:

- **every capability is a JSON op** the AI can plan for — including the
  prompt features (`prompt`, `role`, `restyle`, `errors` ops build the same
  prompts the buttons do);
- **every read op returns full data in the report** (`query`, `inspect`,
  `validate`, `errors`) — the AI never needs to guess library state;
- stops (`ask_human`, `relay`, prompt ops) are pages the human copies from
  and pastes into; the report carries what came back.

### v14 additions (2026.12.4-3)

- **Window system, per-popup state.** Every popup (static modal or built at
  runtime) carries its OWN fold state under its own key. One popup folding
  can never fold another. Header detection is top-zone-only and re-verified
  when a popup shows; a fold button always exists on the row it folds;
  closing a folded popup closes it without wiping its fold. Settings gains
  RESET ALL WINDOWS (console: `window.dbWinResetAll()`).
- **Model-track geometric primitives.** `cyl` (r2/hole), `sphere`, `dome`,
  `cone`, `pyramid`, `wedge`, `hexagon`, `prism n=`, `ngon` — each with
  `spin=`, `tilt=` and `array count= dx= dy= dz=` (boxes too). They reach
  the views, the preview PNG, the viewport, GLB and OBJ with no per-consumer
  code. Regression suite: `checks/test_model_prims.py`.
- **Bundle contents.** The AI-generated flora prototype trees live OUTSIDE
  the studio bundle in `../flora_prototypes/` so the operator's library
  shows only their own work.

### v15 additions (2026.12.4-6)

- **The stale-browser fix.** Every `<script src>`/stylesheet URL carries
  `?v=<build>` (a new build can never inherit an old script from the HTTP
  cache), `window.DB_BUILD` is injected by index.html, and a boot whose
  stored stamp differs from the running build (including NO stamp — every
  older build) drops every remembered window state ONCE. This is the fix for
  "it's still closed and I can't expand it" on browsers that were still
  running the old build from cache with the old remembered state.
- **Dormant tabs restore correctly.** A dormant tab (popup built on demand —
  the plan runner after a reload) has no live card, so its re-opener runs
  FIRST, then the card it created is resolved; `dbTabPrune` no longer
  deletes a minimized tab whose modal simply isn't in the DOM at boot.
  Minimize -> reload -> click THE PLAN chip -> the runner returns with its
  plan text and pages.
- **`true`/`false` literals in world control ops.** The expression
  tokenizer now knows the boolean literals (a `while: "cond=false"` used
  to answer "condition is empty").
- **SFX generation, verified end to end.** `sfx` statements author cues
  (`sfx slam boom dur=0.5 noise=0.6`), the viewport previews them with
  WebAudio, and the export `fmt 'sfx'` renders every cue to a real WAV plus
  a `sfx.json` manifest (deterministic, seeded by cue name):
  `/api/export/<asset>/<commit>/sfx` or the right-click SOUND BANK (.wav zip)
  door. The renderer mirrors the viewport synth sample-for-sample.
- **28 popups browser-verified.** Every popup in the studio was opened in a
  real (headless) browser and cycled: exactly ONE minimize + ONE close in
  the top-right controls cluster, minimize docks a taskbar chip, the chip
  restores (dormant ones re-run their real opener), the fixed close closes.

### v16 additions (2026.12.4-6)

- **The filing options block** (`ui/js/21b-filing.js`). ONE shared module
  rendered by every door that files an AI answer — INTAKE, CREATE, the
  BATCH WORKSHOP fix/restyle rounds (the errors panel's FIX EVERYTHING,
  the workshop card, folder right-click, selection batch). It always
  carries the complete landing: the placement toggle (NEW VERSIONS /
  REPLACE HEADS / NEW COPIES / DECIDE PER NAME), the folder location
  (live list + new-folder input; locked with an explanation for
  versions/replaces), the track for new assets, and a one-line contract
  of exactly what will happen. The placement maps 1:1 onto the intake
  `dup` policy the server already honours. Contract details:
  EXTRA_SPECIFICATION.md §1b.
- **Batch repair says what it does.** The batch fix/restyle file button
  follows the toggle ("FILE AS THE FIXED VERSIONS" / "FILE AS NEW
  COPIES" / "REPLACE THEIR HEADS" / "FILE — DECIDE PER NAME"), and the
  round ALWAYS re-opens on NEW VERSIONS — the operator's explicit
  default for the all-the-errors menu. Selection rounds default the
  folder field to the most common folder among the ticked assets.
- **Intake explain text is generated from the placement**, so the old
  hand-written "file it as a new copy" sentence can no longer contradict
  what a round actually does. The live detect line names the landing
  ("1 document · 1 match an existing asset · landing: NEW VERSIONS").

### v17 additions (2026.12.4-7)

- **The lighting rig is data, driven from both sides.** World documents
  carry `lighting: {zones, scenarios, active}`: named LOCAL lights (colour,
  reach, intensity, animation pulse/flicker/breathe/spin) and named MODES
  (whole sun+zone combinations switched in one click). The operator edits
  them in the LIGHTING card; the AI edits them with the `light.zone` /
  `light.scenario` / `light.set` world ops; the world prompt lists the rig
  as it stands.
- **The half-cell lift.** World blocks carry an optional `yoff` (0/.25/.5/.75);
  placing against a block's TOP face snaps flush onto its real surface, so
  slabs/plates stack with no gap. Old worlds render byte-identically.
- **SFX is a track.** `soundbank <name>` documents (sfx statements standing
  alone) compile as kind `sfx`, auto-resolve the track, show the SOUND BANK
  card (PLAY per cue, PLAY ALL), and export a real WAV bank (`fmt 'sfx'`).
- **Scenes carry timelines.** Every placed asset is an ACTOR (role-named);
  `db.scene.timeline.v1` steps (spawn/hide/move/rotY/scale/clip/fx/sfx/camera)
  play them as one vignette. The AI doors: `POST /api/scene/prompt` (real
  actors + their REAL clips) and `/api/scene/timeline` (validated).
- **Multi-part edits.** ctrl/shift-click selects a SET of parts; the PARTS
  BATCH bar recolors/moves/scales/deletes/copies the whole set, filed as the
  asset's next revision via `/api/parts/action` (a transform on the DSL
  text — the numbers the next AI round sees are the numbers that changed).
- **Batch resize + the sizes read.** `/api/assets/resize` (factor or
  targetHeight), the `resize` plan op, and the `size` READ op (WxHxD in vox
  AND metres, parts, shape census, clips). The plan prompt teaches the
  TWO-PHASE PATTERN: measure, then act on the numbers you actually read.
- **The lint.** `POST /api/boxmodel/lint` + the `lint` plan op: unknown
  bone/clip/socket/cuboid references, parent cycles, out-of-order keys,
  missing units, overlapping scales — each with a did-you-mean. The full
  format contract (schemas, units policy, naming conventions, the
  naming-drift table) is `JSON_FORMATS.md`; per-feature solution logic
  (problem → approaches → choice + why → implementation) is
  `FEATURE_SOLUTIONS.md`.
- **The tab bar docks in a corner** (bottom-right default, flip to left,
  remembered) — it no longer covers the bottom-centre dock. The folder
  right-click leads with "Fix all in this folder…" and the broken count.
  PASTE WORLD JSON is a wide 20-row textarea with "PREVIEW THE OPS" and a
  live parse preview; the ask dialog's neutral OK/SAVE default replaced the
  RENAME leak.

## 3. The compilers (all in the bundle root)

| file | track | input → output |
|---|---|---|
| `designbridge.py` | prop (profile sweeps), model (rigged boxes), texture (procedural tiles) | DSL → watertight meshes / tile PNGs + material maps; STL/OBJ/GLB/SVG; ASCII views |
| `structurebridge.py` | structure (grid architecture) | cell documents → Core 14 forms, geometry-aware contact validation, contact sheets |
| `florabridge.py` | flora (organic vegetation) | trunk/root/branch/canopy/secondary docs → tubes + foliage blobs; 6 preview views; STL/OBJ/strata JSON |
| `studio/soundbank.py` | sfx (sound banks) | `soundbank` documents → named cues with resolved synthesis params; WAV bank export; SOUND BANK stage card |
| `studio/storage/worlds.py` | world blocks | db.world.v1 documents + **db.world.ops.v1 with for/while/if/let loops and guardrails** (20 000-op expansion ceiling, 10 000-step loop guard) + **the lighting rig ops (light.zone / light.scenario / light.set) + yoff half-cell lifts** |
| `studio/scene_timeline.py` | scene timelines | db.scene.timeline.v1 steps (validated against the scene's real actors and clips) → saved scene timelines, the scene prompt, the player |
| `studio/boxmodel_lint.py` | lint | boxmodel JSON → R1–R10 issues with did-you-means (unknown refs, parent cycles, key order, units, scale discipline) |

Routing: the first token of a document names its track
(`model/prop/texture/design/structure/flora/soundbank`). AUTO assets guess from the
brief. A tree is flora at ANY size — size never picks the track.

## 4. Units and coordinate systems

- **16 model pixels = 1 metre** (authoritative, matches the engine reference):
  a 24×32×24 flora grid is 1.5×2.0×1.5 m.
- Flora: +Y up, ground y=0, origin at base centre; roots may `embed` below y=0.
- Structure: integer cells, +Y up, ground y=0; orientation indices are the
  engine FormLUT's (never reorder; use semantic names instead).
- World blocks: 1 block = 1 m; canvas default 2000×128×2000, ceiling
  2048×512×2048.

## 5. Validation doctrine — three separate verdicts

Every compile reports `syntax` / `geometry` / `visual` separately
(`CompileResult.verdicts`; flora reports print all three):

- **syntax** — the document parsed; wrong statements name themselves with fixes.
- **geometry** — REAL shape contact (not cell adjacency): grounded
  components, junction distances, gaps, out-of-bounds (never silently
  dropped), declared-vs-accidental floats. A geometry FAIL blocks READY.
- **visual** — the six rendered views and the flora rubric; never a compile
  verdict.

Structure specifics: 5×5 contact sampling per face per form+orientation;
`slab_half` stacking gaps, girder horizontal non-contact and floating
geometry are detected and named. Semantic orientation names
(`ori=top`, `ori=along_z`, `ori=solid-low:north`) resolve to verified engine
indices derived from the rendered geometry.

## 6. Self-checks before a round costs anything

- `checks/self_check_source.py <reply>` — dry-runs ANY reply shape (fenced
  blocks, sources JSON, plan steps, pipe) through the REAL compiler, prints
  per-document PASS/FAIL, diagnostics, colour slots and an ASCII footprint
  (flora included).
- `checks/self_check_world.py` — the same discipline for world-ops JSON.
- `checks/test_geometry.py` — the 35-test regression suite (adjacency,
  connectivity, orientation mapping, ground embedding, flora junctions and
  floats, unit math).
- `checks/verify_prompt_ops.py`, `verify_v2x.py` — protocol regressions.

## 7. The studio (ui/ + studio/)

- Library: projects as slash-path folders; revisions as a git-style history
  **per asset**; **project-level versions** in the top bar (`VERSIONS` —
  commit the whole library, review the log, restore).
- Run-a-Plan: request box big enough to paste a whole plan, one page per
  step, every stop page copy-ready, per-op full outputs, honest `done /
  failed / read / not run` states. History: the last 20 opened plans, each
  row **clickable to resume where it stopped**.
- Provenance: every intake round carries **which AI + which chat** it came
  from (`intake-ai-chat`), stored with the revisions, so assets trace back
  to their source conversation.
- DSL cleaning: pasted intake text is stripped to the DSL the compiler
  understands (`clean_dsl_text`); chatter lines are counted and reported,
  never compiled.
- World builder: block canvas, NAV tool never places, GROUND/OBJECT drag
  feel + INVERT flip persisted, staged asset list (folder catalog + one name
  page) so a 1000-asset library still prompts small, click-an-asset in world
  mode adds it to the palette, "WHAT'S IN IT" manifest before every copy.
- UI conduct: no infinite decorative glow (pulses are state-driven; a folded
  hardware card is visually still); folders are objects (Ctrl+click selects
  everything inside, structure kept); button labels say what lands on the
  clipboard, not what they are.

## 8. Version stamps

Build stamp: `2026.12.6-1` (UI header shows `BUILD 12.6-1`; `/api/health`
and `/api/changelog` agree). Every script URL carries `?v=2026.12.6-1`, and
a browser whose stored stamp differs from the running build drops all
remembered window state once at boot. If a bundle and its stamp disagree,
the page is stale — hard-refresh.

## 8zzz. The 2026.12.6-1 feature map (what landed in 2026.12.6-1)

- **The corner tabs bar, home again** (`73-windows.js`, `studio.css`):
  the minimized-tab bar is a fixed corner window (never re-parented
  into the dock). Dock OPEN -> it rides above the dock's right end, and
  the side panel on that side carries bottom padding while tabs are
  docked (the overlapped band is empty padding; measured 0 covered
  dock buttons). Dock COLLAPSED -> the true corner. A plain mouse
  wheel scrolls the chips (wheel -> scrollLeft). z-40: open modals
  cover the bar; it can never sit on a dialog's CLOSE button.
- **The deduplicated header**: no AUTOMATE door, no header PROMPTS key
  (the slab PROMPTS tab owns it; a sky PASTE ANY REPLY chip on its role
  row opens the paste recognizer; Ctrl+P stays), no 2D_ORTHO key (the
  ortho strip's own pill; keyboard O). A clean compile is the green dot
  alone; only errors speak. Double-click the asset name for an inline
  rename (PATCH /api/projects/<id>; renderAll yields to the editor).
- **THE PROFILER** (`83-profiler.js`, new): heap sparkline (1 Hz, 2 min),
  event-loop lag median/worst, freeze log (long tasks > 50ms), render
  quality dial (pixel-ratio cap), idle badge. **The idle throttle**
  (`09-stage-bar.js`): a still stage renders ~10fps, honestly labelled
  `FPS · idle`. `preserveDrawingBuffer` off. The hardware card's zeros
  were the `const HW` never reaching `window` — fixed; the card
  DETACHES into a floating window, scrolls internally (340px cap /
  148px floor) instead of clipping, auto-folds on short windows until
  the user chooses.
- **Intake jobs** (`intake.py` progress callback, `/api/intake/job` +
  `/api/intake/job/status`, `25-intake.js`): 3+ document pastes run on
  a worker thread and the busy bar counts `4 / 12 · <name>`; export job
  HUD from 3 assets. The dock's clip chip opens the clip picker
  (details, hover previews, pencil edit).
- **The frozen sheet**: the fallback tool learned `cursor-text` +
  `outline-none`, regenerated (114 utilities); this build's new
  utilities are also plain CSS in studio.css.

## 8zz. The -4 feature map (what landed in 2026.12.5-4)

- **The frozen stylesheet round.** The offline Tailwind sheet
  (`ui/css/studio.tailwind.css`) IS the stylesheet — the server swaps
  the CDN compiler for it unconditionally. `tools/patch_tailwind_fallback.py`
  was rewritten (correct property names, full utility grammar, `!` +
  stacked + media variants, true idempotence, `--check` gate); 112
  utilities regenerated; the dead `min-w:`/`max-w:` declarations are
  gone and `checks/e2e_test_2026.12.5-4.py` (17 checks) locks the
  contract. ANY UI change that adds a class must re-run the tool.
- **The header flex chain finished**: the status cluster shrinkable and
  capped at 200px (the search bar gets the spare width first), the
  VERSIONS word label at 1500px+, measured 0 overlapping controls at
  1280/1366/1920/2560.
- **The tabs bar rides the bottom dock** (dbTabPlace in
  `ui/js/73-windows.js`; the fixed corner is only the collapsed-dock
  fallback). While tabs ride the dock, the anim cluster sheds its
  optional read-outs first; `overflow:hidden` guards the bleed.
- **The right slab header is one line** (truncating title, AUTO label,
  READY/BLOCKED pill); the ortho strip header wraps to two rows.

## 8z. The -2 feature map (what landed in 2026.12.5-2)

- **The import ledger** (`studio/storage/autolog.py`, `intake.py`,
  `http_api.py`, `ui/js/58-automate-extras.js`, `51-automate-panel.js`):
  every pasted intake round writes a `kind='intake'` row AND one JSON
  line to `workspace/import_history.jsonl` — when, how many docs, which
  AI signed it, and per model WHERE it went (asset / version / replace
  / skipped, tag, status). `GET /api/intake/history` reads it; the UI
  door is AUTOMATE → WHAT HAS RUN → IMPORTS. The ledger never breaks an
  intake (all its failures are swallowed).
- **The undo journal grew ops** (`studio/storage/clipboard.py` +
  hooks in `compile.py`, `projects.py`, `resize.py`, `intake.py`):
  composite LIST ops, `drop_commits`, `restore_heads`,
  `restore_commit` (byte-exact redo of a take), `recreate_project`,
  `reintake` / `reapply_resize` (replay redos that rewrite their
  entry's undo to the replay's fresh ids — undo()/redo() re-read the
  journal before moving the cursor), plus `_journal_suppress` so a
  composite writer files ONE entry. Creates, AI takes, replaces, batch
  resizes and whole pasted rounds are one-Ctrl+Z undoable now.
- **The header's UNDO / REDO / HISTORY** (`ui/js/81-history-ui.js`,
  loaded after 80-export-jobs): buttons in the LEFT cluster (pinned,
  never clipped) labelled via `GET /api/undo/state`; the popover lists
  `GET /api/undo/history` with applied/undone rows marked apart.
- **The measure mode** (`ui/js/05-stage-core.js`, stage-bar MEASURE
  button + the M key): bounding box + W/H/L dimension lines labelled in
  voxels and metres; `meshGroupFromPayload` returns `dims`; persisted
  as `showDims`.
- **The studio mark** (`ui/assets/favicon.svg` / `favicon.ico` /
  `logo.svg`, routes `/favicon.svg` `/favicon.ico` `/logo.svg`):
  a real browser-tab logo, served offline by the studio server.
- **The boot veil + busyProgress** (`ui/index.html`, `45-boot.js`,
  `03-ui-kit.js`): named boot stages with a progress track, removed
  when the real UI paints (30 s cap); `busyProgress(done, total)` shows
  counts in the busy bar.
- **The stacking grid** (`studio/blockshape.py`, `ui/js/63-world-builder.js`,
  `studio/prompts.py`): GCD of core form heights in 1/8-block steps = the
  flush-stacking snap grid (a quarter block); top-face, side-face
  (neighbour yoff inheritance) and asset-top flush lands; world `place`
  ops honour `yoff`; the world prompt teaches the contract.
- **Storage & paths + the export mirror** (`studio/storage/exports.py`,
  `http_api.py`, `ui/js/79-settings-page.js`): `GET /api/paths` map +
  `POST /api/paths/export-mirror` (writability probed before saving);
  every export door mirrors finished bytes to the folder; the settings
  page's global scope renders the card.

## 8a. The -1 feature map (what landed in 2026.12.5-1)

- **The combo dropdowns actually close** (`ui/css/studio.css`,
  `ui/js/03b-combo.js`): `.dbcombo-menu` is `display: none` by the studio
  stylesheet's own default, shown by its own `.open` class — NEVER by
  removing Tailwind's `.hidden` (a cascade tie the studio stylesheet
  wins, which is why every enhanced dropdown rendered its search menu
  permanently open, covering the page and eating the clicks that made
  the BUILD tab's collapse button feel dead). Defensive
  `#id.hidden{display:none!important}` guards cover the pods' collapsed
  pills and the errors badge too.
- **The errors badge lives in the status strip** (`ui/js/71-errors-badge.js`,
  `ui/index.html`): inserted before the search door in the MIDDLE cluster,
  not at the end of the pinned left cluster (the widest never-shrinking
  pill row — the badge painted over the search bar on full windows). The
  middle strip left-anchors and clips at its own right edge; verified in
  the browser at 1920 and 2560px with the badge forced visible (12px gap,
  NEW_ASSET never off screen). The unexplained CTX token bar is REMOVED.
- **Light zones have a physical `size`** (`ui/js/75-world-light.js`,
  `studio/storage/worlds.py`, `studio/prompts.py`): 0.25..8, default 1.
  The core orb and billboard scale with it AND the PointLight's distance
  and decay scale with it (a size-3 lamp reaches ~1.9x farther, softer)
  at the same power; the animation tick applies the same scaling so it
  survives every frame; the `light.zone` op carries it and the world
  prompt teaches it. Old zones default to 1 — unchanged.
- **The light beacon** (`ui/js/75-world-light.js`): clicking a zone's
  name, GO TO, or its viewport gizmo fires a 2.4s vertical beam + two
  sonar rings at the lamp (visible with gizmos off) — "where is this
  light?" answers itself after the camera flight.
- **Export jobs** (`studio/http_api.py`, `studio/storage/exports.py`,
  `ui/js/80-export-jobs.js`): 8+ assets export as a JOB — `POST
  /api/export/job` (worker thread, ≤2 concurrent), `GET
  /api/export/job/status?job=` (done_n/total/current + `&cancel=1`),
  `GET /api/export/job/fetch?job=` (the bytes, 10-min TTL). The UI wraps
  the one shared `exportAssets(...)` (80 loads last, so every export door
  inherits it): the HUD shows the count, the current asset, an ETA and a
  working CANCEL. Perf: one read pass (one connection), 4-worker
  ThreadPoolExecutor prebuild (zlib + image codecs release the GIL).
  Under 8 assets: the direct one-request bulk.zip route, unchanged.
- **AI-authored SFX, end to end** (`studio/seeds.py`, `ui/index.html`,
  `ui/js/77-sfx-track.js`, `studio/runbook.py`, `ui/js/67-plan-steps.js`):
  a new sfx-track asset starts on a REAL compiling soundbank starter;
  the START NEW ASSET dialog has a SOUND BANK card; the bank card has a
  one-click WAV button; `create` op vocabulary names sfx; AUTHOR A SOUND
  BANK is a Plan Studio preset.
- **World building as a plan** (`ui/js/67-plan-steps.js`,
  `studio/runbook.py`, `ui/js/79-settings-page.js`): the SCENE & WORLD
  preset teaches the phases — MEASURE FIRST (`size` op), terrain, exact
  placement, light zones, the lighting mode, `world.validate` until
  clean; the world op's vocabulary says it; the world builder's
  STAGED/FULL asset-list phase is a setting on the SETTINGS page's
  global scope.
- **The Plan Studio's SETUP door** (`ui/js/67-plan-steps.js`): a SETUP…
  chip on the permissions/scope row closes the studio, lands on the
  SETUP tab, and says how to come back.
- **No BrokenPipeError tracebacks** (`studio/http_api.py`,
  `studio_server.py`): `_send_bytes` guards the whole write against
  `ConnectionError`; the POST error handler never answers a dead socket;
  `StudioServer.handle_error` swallows hangups. Verified by slamming
  sockets mid-request: zero tracebacks.
- **The ALL PROJECTS pill counts honestly** (`ui/js/42-workspaces.js`):
  folders, else assets, else "empty" — never "no projects yet" over a
  library full of unfiled assets.

## 8b. The -10 feature map (what landed in 2026.12.4-10)

- **The Plan Studio is ONE SCREEN** (`ui/js/67-plan-steps.js`,
  `ui/css/studio.css`): no tabs. LEFT the round (TASK/GOAL + autonomous
  presets, AI PERMISSIONS & SCOPE, the FIELDS, AI capabilities); RIGHT
  the round trip's two ends stacked — THE PROMPT with its own COPY
  PROMPT button, and PASTE & EXECUTE with the live per-step preview and
  RUN IT. Copy builds the prompt ON DEMAND (the shared manifest
  promise) — a COPY button that demands prerequisites is now a spec
  violation. `openPlanStudio('execute')` focuses the paste box. The
  top bar carries an always-visible AUTOMATE button
  (`#top-automate-btn`).
- **ONE SETTINGS page with a SCOPE RAIL** (`ui/js/79-settings-page.js`,
  `ui/index.html`): the SETTINGS button (always visible — it used to
  hide below 2000px) opens one page — ENGINE & LLM RELAY, GLOBAL, every
  PROJECT, every FOLDER, the WHAT APPLIES WHERE resolver. Per scope:
  the colour palette / style lock, the animation defaults (required
  clips), the scoped defaults (slot bindings, block shape, target size,
  style budget) and the EXPORT FORMAT MAPPING. The folder right-click
  opens it with the scope preselected; the LOCKS page
  (`59-style-locks-page.js`) is a redirect; the scope settings apply to
  the range you pick, a more specific scope layering on top.
- **The export format mapping** (`studio/storage/scopes.py`,
  `exports.py`): the scoped setting `export_formats`
  (`{track: format}`, six tracks, per-track allowlist, "jpeg"→"jpg",
  impossible pairs dropped, empty mapping clears). Defaults:
  model/structure/flora→json, prop→glb, texture→png, sfx→wav.
  `fmt=mapped` on `/api/export/<pid>/<cid>/<fmt>` and the bulk zip
  resolves per asset through the ladder; "Per export settings (mapping)"
  leads every export menu; `.jpg` converts the real render through
  Pillow. The `scope` plan op and `/api/scopes` (returning
  `exportFormats`) both speak it. Contract: JSON_FORMATS.md §15.
- **The verifier**: `checks/verify_v30.py` — 27 checks over the live
  API + the UI contract as static source checks.

## 8c. The -9 feature map (what landed in 2026.12.4-9)

- **World paste discipline** (`studio/storage/worlds.py`, `studio/prompts.py`):
  asset ops resolve EXACTLY (id / exact name / explicit alias) or the whole
  paste fails with did-you-mean names; one document places at most 250
  assets (`assetCap` raises it deliberately); loop expansion counts asset
  ops at emission. `/api/world/apply` answers with a `compileReport`
  (rawOps, expandedOps, blocks added/removed/net, varieties + breakdown,
  assets placed, bounds, warnings) and the paste dialog renders it live;
  batches over 10,000 blocks or the budget need an explicit checkbox.
- **Self-checks at parity** (`checks/self_check_source.py`,
  `checks/self_check_world.py`): every track (model/prop/texture/structure/
  flora/sfx) through the real compiler, boxmodel lint R1–R10 on model
  rigs, bounds in units AND metres, clips by name, ASCII footprints;
  world checking with an offline simulator and non-zero exits on runaway
  loops / bad yoffs / unknown assets / block & asset spikes.
- **One Plan Studio** (`ui/js/67-plan-steps.js`, `46-runbook.js`,
  `48-plan-runner.js`): two tabs — CONFIGURE & PROMPT AI (permissions &
  scope, fields, goal + autonomous presets, AI capabilities) and PASTE &
  EXECUTE PLAN. Plans may carry `taskGroupId`/`taskTitle`; relay
  continuations inherit the running group; the history draws task
  folders.
- **Folders that select** (`ui/js/15-render.js`, `21-selection.js`,
  `30-selbar.js`, `27-ctx-menu.js`): folder checkboxes, shift-range across
  folders AND assets, ctrl+click = folder + contents (empty folders
  included), "N folders, M assets selected", batch delete with a VCS
  restore point, batch export across folders.
- **Multi-folder batch fix** (`ui/js/69-batch-fix.js`,
  `studio/prompts.py`): `folders[]` scopes a repair round; removable
  scope chips + + ADD FOLDER; per-row folder badges.
- **The searchable dropdown** (`ui/js/03b-combo.js`): `dbComboSelect`
  progressively enhances `.ds-select` (and `[data-combo]`) selects with
  type-to-filter, keyboard nav, smart drop-up/down, one frosted style.
- **From the -8 handoff, landed here**: full light gizmos with
  `markerSize` + click-to-focus + viewport picking; full lighting scenario
  snapshots (asset clips + group anims); `world.validate` (endpoint +
  plan op; overlaps, floating, out-of-bounds AABBs); Form ID 12 parity
  (`natural_column` at 12, `ground_extend` 13, `diag_brace_45` 14).
- **The verifier**: `checks/verify_v29.py` — 31 checks over the live API.

## 9. Where the flora workflow lives

- `florabridge.py` — the compiler
- `FLORA_SYNTAX_REFERENCE.md` — grammar + connectivity rules
- `FLORA_PLAYBOOK.md` — the botanical design workflow, ten-point plan,
  rubric, prompt template
- `TECHNICAL_AUDIT_FLORA.md` — why the old routing failed and what changed
- `QA_REPORT.md` — the prototype evidence
- `(moved) flora_prototypes/` — the two accepted prototypes (`tree_sluice_cedar_m`,
  `tree_abyssal_mangrove_m`) with previews and exports

## 10. What an AI should do first

1. Read §3 and §5; run `python3 checks/test_geometry.py`.
2. For a flora task: read FLORA_PLAYBOOK.md, write the ten-point plan, then
   the source, then `python3 checks/self_check_source.py <reply>`.
3. For an automation task: emit `strata.plan.v2` JSON — every studio
   capability is an op; reads return data; stops carry pages.
4. Never claim success from a compile alone: syntax PASS + geometry PASS is
   the floor, the rubric and previews are the judge.

> NOTE (v14): the flora prototype trees were moved OUT of this bundle at the
> operator's request - they are AI-generated review artefacts, not studio
> content. They now live beside the bundle in `flora_prototypes/`.
