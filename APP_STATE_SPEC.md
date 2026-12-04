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

Build stamp: `2026.12.4-7` (UI footer shows `BUILD 12.4-7`; `/api/health`
and `/api/changelog` agree). Every script URL carries `?v=2026.12.4-7`, and
a browser whose stored stamp differs from the running build drops all
remembered window state once at boot. If a bundle and its stamp disagree,
the page is stale — hard-refresh.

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
