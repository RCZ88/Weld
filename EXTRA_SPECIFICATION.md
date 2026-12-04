# EXTRA SPECIFICATION — the window/tab system, the filing block, SFX pipeline, world control-ops language, the -7 feature contracts, and guarantees

> The additional program specification for build `2026.12.4-6`. Where
> APP_STATE_SPEC.md says WHAT the system is, this file says the CONTRACTS
> behind five areas the operator specifically demanded: the popup window
> system, the filing block (where an AI answer lands), the sound (SFX)
> generation pipeline, the world generation language, and the
> compatibility guarantees. Read the section that covers
> the code you are about to touch.

---

## 1. THE POPUP WINDOW SYSTEM (ui/js/73-windows.js, ui/css/studio.css)

### 1.1 The fixed control pair (the "each and every single one" rule)

Every popup — static modal in `ui/index.html` or an overlay built at
runtime by any module — carries exactly ONE minimize and ONE close button,
in exactly ONE place:

- The pair is the `.db-win-controls` cluster: a single DOM node with two
  buttons (`.db-win-min`, `.db-win-close`), CSS-pinned
  `position:absolute; top:8px; right:8px; z-index:8` inside the CARD.
- It is parented to the CARD itself, never to a header row — header rows
  are rebuilt by render functions, can be footers, and can be vertical
  rails (the plan runner's left rail once put a cluster at the popup's
  bottom-left corner: the historical "double minimize, which is stupid").
- It is MOVED when a header is re-resolved, never re-created
  (`dbWinEnsureControls` re-uses the node), so a second cluster cannot
  appear. The windowizer also deletes any legacy `.db-win-fold` buttons
  before wiring.
- The popup's own native X, when one exists, is retired visually
  (`.db-win-native-close { display:none !important }`) and CLICKED by the
  fixed close (`dbWinCloseCard` → `dbWinPickClose` → native.click()), so
  the popup's real close handler still runs. Fallback chain: native X →
  CANCEL/CLOSE/DISMISS/BACK/DONE/NO button → hide the backdrop.

### 1.2 The three wiring paths (how "every popup" is actually guaranteed)

1. `dbWinWirePopups` — the static registry (`DB_POPUPS`), each with a
   MutationObserver so a card rebuilt by its own render function is
   re-wired and gets its cluster put back (self-healing).
2. `dbWinAutoWireStatic` — every `div.fixed.inset-0` that already exists
   at boot, whether or not it is in the registry. This is what caught
   animate, texture library, palette sheet, project history, block plan
   and the folder picker.
3. The body-level MutationObserver — overlays created later (batch
   workshop, selection batch, errors panel, identity card, plan runner,
   stats/cleanup built with id-only styling, any new
   `div.fixed.inset-0` backdrop).

### 1.3 The tab store — the single record of window state

`localStorage['designbridge.win.tabs']` holds one record per popup:

```json
{ "key": "settings-modal", "title": "SETTINGS", "modal": "settings-modal",
  "open": true, "minimized": false, "dormant": false, "volatile": false,
  "ts": 1796388900539, "resume": null }
```

- `open` — the popup's backdrop is showing (it appears as a taskbar chip).
- `minimized` — docked in the tab bar (chip highlighted, restore on click).
- `dormant` — restored from a PREVIOUS SESSION: its opener has not run
  yet, so there is no live card. Restoring re-runs the opener
  (`DB_TAB_OPENERS` maps modal id → zero-arg global open function; the
  plan runner carries `resume.text`, its whole plan).
- `volatile` (`mem:` keys) — a popup with no stable identity; its tab
  lives in memory only and never persists.
- Per-window positions stay in their own keys
  (`designbridge.win.<modal-id>` = `{x, y}`), snap-to-grid on release,
  clamped inside the viewport, never under the frosted top bar
  (`DB_HUD_FLOOR`).

Boot order matters and is fixed: build-stamp reset → legacy key cleanup →
`dbTabNormalizeBoot` (minimized tabs become dormant chips; tabs that were
merely open are closed — restoring a wall of modals would be worse than
the bar) → wire HUD panels → wire popups → auto-wire static backdrops →
unfold anything folded → `dbTabPrune` (keeps any tab that has a safe
opener OR a live modal; deletes only true orphans).

### 1.4 Minimize semantics

`dbTabMinimize`: `open:true, minimized:true`, capture `resume` payload,
hide the backdrop, re-render the bar, toast. The popup is NOT folded —
folding left a floating header over a dark backdrop nobody could find
again; minimize docks the whole window into the bar and the chip is the
way back.

### 1.5 The task bar (`#db-taskbar`)

Bottom-centre, `z-index:400`, glass pill. One chip per
`open || minimized` tab, sorted oldest-first. A chip is TWO real buttons:
`.db-task-open` (restore/focus, `data-tab-key`) and `.db-task-close`
(`data-tab-close`, closes properly through `dbWinCloseCard`). While the
bar is visible, every modal gets `padding-bottom:62px`
(`body.db-tabs-visible`) so chips never sit on a footer button.

### 1.6 Escape hatches (no remembered state can trap the operator)

- RESET ALL WINDOWS (Settings; console `window.dbWinResetAll()`): wipes
  every `designbridge.win.*` key, unfolds everything, re-renders.
- Boot-time legacy cleanup: `dyn*`, `::*`, `*::fold` keys are deleted;
  any card carrying `data-win-folded` is unfolded.
- BUILD-STAMP RESET (new in this build): index.html injects
  `window.DB_BUILD`; if the stored stamp differs from the running build —
  including no stamp at all, which is every pre-2026.12.4-5 browser —
  every window key is dropped once and the studio boots clean. Same-build
  reloads keep state.

### 1.7 Cache busting

Every local `<script src>` and the studio stylesheet in `ui/index.html`
carry `?v=<build>`. Bump the stamp in ALL places at once:
`ui/index.html` (`window.DB_BUILD`, the `?v=` tags, the `BUILD 12.4-N`
chip and its tooltip) and `studio/http_api.py` (`BUILD_ID`, reported by
`/api/health`, `/api/bootstrap`, `/api/changelog`).

### 1.8 Drag behaviour (popups and HUD panels)

- Drag by the header row (a grip pill appears on header-less capsules);
  the fixed controls cluster is excluded from the drag handle
  (`input, textarea, select, .db-win-controls` keep their own gesture).
- Pointer-chase with a smoothing spring (accelerate toward the pointer,
  decelerate as the gap closes); release snaps onto the invisible 16 px
  grid with an ease-out glide; clamped inside the viewport.
- A real drag eats the click that follows it, so dragging a header never
  also triggers its buttons.

---

## 1b. THE FILING OPTIONS BLOCK (ui/js/21b-filing.js)

The operator's rule: "NO MATTER WHERE THAT INPUT IS, IT SHOULD HAVE ALL
THE COMPLETE THINGS LIKE THE FOLDER LOCATION, NEW VERSION OR COMPLETELY
NEW COPY AND STUFF LIKE THAT."

### 1b.1 The one vocabulary

`FO_PLACEMENTS` is the single source of truth for the landing choices:

| placement | label | meaning | folder field |
|---|---|---|---|
| `version` | NEW VERSIONS | each document becomes the next revision of the asset whose name it carries; unmatched names become new assets | LOCKED — "versions stay in each asset's own folder" |
| `replace` | REPLACE HEADS | the named asset's head revision is overwritten in place (same tag, new source) | LOCKED |
| `copy` | NEW COPIES | every document becomes a separate model (`<name>_copy`) | open — copies land here |
| `ask` | DECIDE PER NAME | collisions stop and ask: replace / version / copy / skip, per name or ALL | open — feeds new assets and copies |
| `new` | ALL NEW ASSETS | every document is its own new asset, matched or not | open |

The payload mapping is one field: the block's placement becomes the
intake `dup` policy (`version` / `replace` / `copy` / `ask`), which the
server (`studio/storage/intake.py`) has honoured since the duplicate-
decision gate existed. No new server surface was added.

### 1b.2 The API

- `renderFilingOptions(host, cfg)` — renders the block. cfg: `id`
  (persistence identity), `kind` (`fix` / `restyle` / `paste`, drives the
  file-button wording), `placements` (ordered subset),
  `defaultPlacement`, `remember` (default true), `folder`,
  `folderLabel`, `showFolder`, `showTrack`, `onChange`.
- `readFilingOptions(host)` — returns `{ placement, folder, newFolder,
  track, folderLocked }`; a picked "new folder" resolves to its typed
  name.
- `presetFilingOptions(host, path)` — points the block at a folder
  (context menu "intake here").
- `foFileButtonLabel(kind, placement)` — the ONE place the file-button
  wording lives. `fix` + `version` = **"FILE AS THE FIXED VERSIONS"**.

### 1b.3 The door contract

1. INTAKE — AUTO mode offers ask (default, remembered) / version / copy /
   replace; the ALL VERSIONS and ALL NEW routing modes lock the block to
   one chip instead of hiding it. Detect and explain lines are generated
   from the placement.
2. CREATE — placement only (its own folder/track fields stay), block
   outside the three stages so it is visible at the paste step; both
   paste paths send `dup: bulkDupPlacement()`; default ask, remembered.
3. **BATCH WORKSHOP (fix/restyle) — default NEW VERSIONS, remembered
   NEVER (`remember: false`): the round re-opens on NEW VERSIONS every
   time.** The file button and the note line follow the toggle live.
   For a selection round the folder field defaults to the most common
   folder among the ticked assets.
4. Any NEW door that files an AI answer renders this block. A second
   hand-rolled placement select, folder field, or wording for
   version/copy/replace is a bug, not a shortcut.

### 1b.4 Verification

`checks/verify_filing_options.py [port]` — 25 API checks, re-runnable
(unique names per run): version advances the head with no new asset,
replace keeps the tag, copy makes exactly one `<name>_copy` in the
chosen folder, ask writes nothing, unknown names land in the round
folder, per-name decisions override.

---

## 2. THE STAGE / WORLD CAMERA FEEL (the "not inverted" rule)

- STAGE (`05-stage-core.js`): left-drag orbits, right/middle-drag (or
  shift) pans, wheel zooms at the target; pitch clamped just short of the
  poles; up is always +Y. Orbit and pan match the three.js OrbitControls
  convention (grab-the-build: the world follows the hand).
- WORLD BUILDER (`63-world-builder.js`): the same hand as the stage, by
  default. `worldOrbitFeel()` reads `state.settings.worldOrbitGrab`
  (`'object'` = stage feel, the DEFAULT; `'ground'` = terrain-follows-the-
  hand) and `worldOrbitInvert` (a deliberate flip). A one-time migration
  un-inverts stale `'ground'` settings from older builds. Both are
  switchable from the world panel and persisted.
- Tool presses: a press that STAYS still is a click (applies on release);
  a press that DRAGS becomes an orbit mid-gesture and the placement never
  happens; right/middle/shift = pan; right-click that stays still still
  erases; the NAV tool orbits and never touches blocks. FILL drags a
  live rectangle (press → release) with one undo.
- Placed assets: drag on the ground to move them (raycast to the floor
  plane, position follows the hit minus the grab offset — direction can-
  not invert, it is not a delta transform); the panel offers exact
  numbers.

---

## 3. WORLD GENERATION — the ops language (studio/storage/worlds.py)

### 3.1 Document shape

`POST /api/world/apply` with a `db.world.ops.v1` document (or a bare ops
list) — `apply:false` is the PREVIEW, `apply:true` writes. The same code
serves the world panel's paste dialog (PREVIEW/APPLY) and the plan
runner's world step, so all three agree exactly.

```json
{ "format": "db.world.ops.v1", "world": "camp",
  "size": [48, 24, 48], "sun": {"az": 90, "el": 40},
  "materials": {"grass": "#5FA052"},
  "ops": [ ...the ops, control ops may nest... ] }
```

### 3.2 The ops

Blocks: `place`/`set` (`at:[x,y,z]`, `mat`, `form`, `ori`, `tex`),
`erase`/`remove`/`break` (single or `from`/`to` range), `fill`
(`from`/`to`, honoured by the 160 000-cell ceiling — split bigger fills),
`paint`, `clear`. Assets: `asset` (place a library asset by id or name),
`unasset`. Look: `sun` (az/el/sky/exposure), `texture` (material →
texture). Motion: `anim` (asset + clip), `sfx` (world cue), `vfx`,
`projectile`, `camera`. Groups: `group`/`ungroup`. Notes: `note`.

### 3.3 The control ops (all verified live in this build)

- `let` — `{"op":"let","var":"tower_x","value":"$tower_x + 8"}` (numbers
  or expression strings; a var without `$` is normalized).
- `for` — `{"op":"for","var":"i","from":0,"to":3,"step":1,"body":[...]}`;
  descending ranges work (`step:-1`); the body nests; a combined
  160 000-op expansion ceiling guards runaway ranges.
- `repeat` — `{"op":"repeat","times":4,"body":[...]}`.
- `while` — `{"op":"while","cond":"$i < 4","body":[...]}`; a 10 000-pass
  guard catches stuck loops with a message that names the fix (the body
  MUST change a variable the condition reads).
- `if` — `{"op":"if","cond":"$i % 2 == 0","body":[...],"else":[...]}`.
- Expressions: `+ - * / %`, comparisons `== != < <= > >=`, `and or not`,
  parentheses, numbers, `$vars`, and the literals `true` / `false`
  (NEW in this build — previously `"cond":"false"` answered "condition
  is empty").
- `$var` substitution runs through every field of every op in the body
  (arrays included), so `"at": ["$tower_x+1", 11, 1]` works.
- Bodies are JSON `"body"` arrays. There are NO `end`/`else`/`do` ops —
  a document containing one is rejected with that explanation.

### 3.4 The block vocabulary (the Core 12, locked with the engine)

`cube, slab_half, plate_quarter, stair, slope_45, slope_corner,
chamfer_edge, column, girder, corbel_arch, channel_trough, trim_edge` —
each with its legal orientation count (e.g. cube 1, column 3, stair 12).
Worlds are stored as JSON documents (`db.world.v1`) in the `worlds`
table; canvas ceiling 2048×512×2048, default 2000×128×2000 (room for a
90-block boss, a 48×21 building, and plains between them).

### 3.5 The prompt side

`POST /api/world/prompt` rides the CURRENT world document (canvas,
materials, what stands where, what moves, the light) + the placeable
library + the full op vocabulary, so the AI extends a place it can see.
Asset names come in two sizes: `staged` (catalog + one name page; the AI
asks for the folder it needs) or `full` (every name, up to the cap).
`{"manifest":true}` lists sections with sizes; `sections:[...]`
assembles only the asked-for parts.

---

## 4. THE SFX PIPELINE (studio/sfxgen.py, designbridge.py, exports)

### 4.1 Authoring (DSL, model track)

```
sfx slam boom dur=0.5 noise=0.6
```

`sfx <name> <voice> [params]`. Voices (compiler-owned recipes, the AI
tunes numbers): `thump, slash, boom, chime, whoosh, laser, roar, blip`.
Params: `wave, freq, freq2, dur, gain, attack, decay, noise, sweep, tune`.
Events reference cues by name (`event hit t=0.35 bone=arm_r
sfx=slam`), and `sfx_resolved` fills the voice's defaults.

### 4.2 Preview (the viewport)

`ui/js/52-vfx.js` synthesises cues live with WebAudio — no audio files,
no licensing, no loading — so timing is exact during animation playback.

### 4.3 Generation (numbers → WAV, deterministic)

`studio/sfxgen.py` `sfx_wav_bytes(resolved, cue_name)`: 44.1 kHz mono
16-bit PCM, the same oscillator shapes, the same freq→freq2 sweep, the
same attack/decay envelope, the same tune harmonic, the same bandpassed
noise layer as the viewport synth — sample-for-sample what previewed.
The noise layer draws from an RNG seeded by the cue NAME, so the same
cue renders byte-identical every time (an export must be reproducible).
Pure stdlib (`wave`, `math`, `random`).

### 4.4 Export doors

- API: `/api/export/<project_id>/<commit_id>/sfx` (alias `wav`) → a zip:
  `<asset>_sfx/<cue>.wav` per cue + `<asset>_sfx/sfx.json` manifest
  (file, voice, rendered duration, resolved def). A revision with no
  `sfx` statements explains itself instead of exporting emptiness.
- UI: right-click an asset → "Sound bank (.wav zip)".
- The cues sheet export `fmt 'cues'` (the event cue sheet) still exists
  separately for the audio/gameplay side.

---

## 5. UNITS, COORDINATES, AND BACKWARD COMPATIBILITY

### 5.1 Units (16 px = 1 metre, everywhere)

Textures, bounding boxes, shape envelopes (`studio/blockshape.py`) and
flora sizes all speak px and metres with 16 px = 1 m. Flora documents
declare their size in both (`32x48x32px = 2.00x3.00x2.00 m`). World
blocks are 1 m cells. The geometry regression suite pins this
(`checks/test_geometry.py`, 35 tests).

### 5.2 Model-track primitives beyond boxes

`cyl` (with `r2=` taper and `hole=`), `sphere`, `dome`, `cone`,
`pyramid`, `wedge`, `hexagon`, `prism n=`, `ngon` — each with `spin=`,
`tilt=` and `array count= dx= dy= dz=` (boxes too). All reach the views,
the preview PNG, the viewport, GLB and OBJ unchanged. Regression:
`checks/test_model_prims.py`.

### 5.3 Backward compatibility guarantees

- Every revision that ever compiled keeps compiling: the honest audit
  (`python3 studio_server.py --workspace <ws> --audit`) recompiles every
  stored revision and compares verdicts; it must stay at 100% agreement.
  (Current workspace: 19/19 agree, 0 disagree.)
- The world ops language only grows: existing documents, including ones
  written before control ops, apply unchanged.
- Export formats are additive (`sfx`/`wav` was added next to `dsl`,
  `report`, `zip`, `json`, `cues`, `mesh` formats — no existing path
  changed).
- The window system's persistence keys are versioned by the build stamp:
  a browser upgrading builds drops old remembered state ONCE and boots
  clean, so no new window feature can inherit an old system's state.

### 5.4 The flora routing rule

Flora assets compile through `florabridge.py` (organic, connected
geometry with junction rules), never through the model track's block
grammar, and the two AI-generated prototype trees live OUTSIDE the bundle
in `../flora_prototypes/` — the operator's library shows only their own
work. See TECHNICAL_AUDIT_FLORA.md for why the old routing failed,
FLORA_PLAYBOOK.md for the workflow, and FLORA_SYNTAX_REFERENCE.md for the
grammar.

---

## 6. VERIFICATION LEDGER (what "it works" meant before this shipped)

- 28 popups opened and cycled in a real headless browser against a real
  server and a real workspace: one cluster, one minimize, one close,
  minimize docks a chip, chip restores (dormant ones re-run their real
  opener), fixed close closes, nothing left open.
- Stale `-4` browser state planted (stale tabs + offscreen position +
  `dyn` fold key), reload → stamp reset, keys gone, bar clean.
- Plan runner: open → minimize → reload → dormant chip → click → returns
  with its plan text and pages → close.
- World control ops: `for`/`let`/`if`/`while` + `$vars` → 4 towers at
  x=8/16/24/32, glass only on even passes, `while false` never ran —
  706 blocks exactly as written.
- SFX: `/api/export/v27_sfx_bank_6218/c5899e7/sfx` → zip with
  `slam.wav` (26 460 frames = 0.600 s at 44.1 kHz) + `sfx.json`.
- Compiler audit on the real workspace: 19/19 agree.
- World drag: default `object` (matches the stage), migration un-inverts
  stale `ground` settings, `INVERT` remains a deliberate flip.
- -7: `checks/verify_v28.py` — 47 assertions across world lighting (zones,
  scenario save/switch/refusal, the prompt), yoff (rides/refused/old-world
  byte-compat), resize (factor/target/refusal), the size read (vox+metres),
  the lint op (rotor_wheel did-you-mean, key order, units), the resize
  plan op, the sfx track (compile/track/cues/WAV export), parts actions
  (recolor/move/scale/copy/delete), and the scene timeline (roles, prompt,
  apply/refusal/persistence). Plus the browser drive: paste box, lighting
  card + a real PointLight, corner-docked taskbar, folder fix-all,
  selection copy, multi-part bar, the sound bank card — zero console
  errors. Floors re-run: verify_all 40, test_geometry 35, filing options,
  prompt ops, model prims — all pass.

## 7. THE -7 FEATURE CONTRACTS (2026.12.4-7)

### 7a. The lighting rig (world docs + ui/js/75-world-light.js)
- A world's `lighting` = `{zones: [...], scenarios: {...}, active: ""}` —
  ALWAYS normalized through `_normalize_world` (at/radius/intensity/anim/
  speed clamped; one zone per name; `active` must name a defined scenario).
- Zones are `{name, at:[x,y,z], radius, color, intensity, anim, speed}` with
  `anim` one of none|pulse|flicker|breathe|spin, capped at 64.
- Ops: `light.zone` (upsert by name; `off:true` removes; re-placing moves),
  `light.scenario` (`save:true` snapshots the CURRENT sun+zones; a bare
  name switches the whole rig; `off` deletes; `clear` deactivates),
  `light.set` (the sun fields, named for lighting rounds). A wholesale
  `lighting` section may ride an ops doc (zones set, scenarios merged,
  active applied).
- The world prompt lists the rig as it stands (zones + scenarios + active)
  and teaches the ops — an AI cannot plan a dusk_raid against a world it
  cannot see the lights of.
- The panel card edits the SAME list; nothing is UI-only state.

### 7b. The half-cell lift (world cells + ui/js/63-world-builder.js)
- A block cell MAY carry `yoff` ∈ {0.25, 0.5, 0.75}; absence = 0. The
  renderer lifts the form by it. An op `yoff` outside the set is REFUSED
  with the allowed values (a silent 0.3 would render a hairline seam).
- Placement: a top-face hit snaps flush onto that block's real surface
  (form height + yoff; a fractional top lands in the same cell at the
  fraction, a top above 1 lands in the next cell). Side faces and full
  blocks keep the integer grid. The GHOST shows the flush landing.
- Backward compatibility: a world without yoff round-trips byte-identical
  (verified).

### 7c. Multi-part edits (studio/storage/parts.py + ui/js/76-parts-batch.js)
- A "part" is what the components panel lists: a bone (model), a solid
  (prop), a material (structure). `POST /api/parts/action` takes
  `{projectId, parts, action, ...}` with action ∈ recolor|move|scale|
  delete|copy.
- Transforms run on the DSL TEXT (the section = the top-level part line
  plus everything indented under it); anything unparseable passes through
  verbatim; the compiler judges the result and it lands as the asset's
  NEXT REVISION (a bad edit is a visible FAILING revision).
- recolor replaces every `#RRGGBB` in the section; move offsets
  from/to/pivot/at/offset/pos; scale multiplies those tuples about the
  section's own centre AND the primitive scalars (r/h/r2/hole/w/d);
  structures: recolor works on the `material` line, spacing scalars
  (every/height) scale too; copy returns the sections' text (no revision).

### 7d. Batch resize (studio/storage/resize.py)
- `{ids, factor}` or `{ids, targetHeight}` — factor multiplies every
  geometry number (tuples + primitive scalars + structure spacing);
  targetHeight fits each asset to a height by MEASURING FIRST (the
  compiled bounds). Colours, times, angles, counts untouched.
- 0.05 ≤ factor ≤ 20 (resize, not teleport). Same storage path for the
  selection door, the plan op `resize`, and any future door.

### 7e. The SFX track (studio/soundbank.py)
- `soundbank <name>` documents: sfx statements (same grammar as the model
  track's), note lines, comments. Compiles as kind `sfx`; the track
  auto-resolves from the declaration; the SOUND BANK card is its display
  (PLAY per cue, PLAY ALL); `fmt 'sfx'` exports the WAV bank (the same
  synth the preview uses). One bank per document, 3-10 cues per bank
  (taught), voices are the shared SFX_VOICES.

### 7f. The scene timeline (studio/scene_timeline.py + ui/js/78-scene-timeline.js)
- A saved scene carries `timeline` steps sorted by t; every placed asset
  is an ACTOR addressed by `role` (auto-named from the asset name, deduped;
  roles ride the save payload).
- Step verbs: spawn/hide/move(to,dur,ease)/rotY/scale/clip/fx/sfx/camera/
  note. `clean_timeline` REFUSES an unknown actor with the real list and
  refuses malformed steps (move without to, bad numbers) — a timeline that
  silently skips its own steps is the failure this exists to prevent.
- The prompt (`/api/scene/prompt`) must list the scene's real actors AND
  each asset's REAL clips (read from the compiled document, never guessed).
- The player interpolates tweens with the taught eases, plays the actor's
  own clips against its own rig, spawns fx from the shared bank, and cues
  sfx through the viewport synth.

### 7g. The lint + units (studio/boxmodel_lint.py, JSON_FORMATS.md)
- R1-R10 as specified in JSON_FORMATS.md §1; unknown-reference errors
  carry a did-you-mean (prefix matches are suggestions outright).
- Every studio export declares `units` (+ `voxPerMetre: 16` for geometry)
  and carries NO scale of its own; the one displayScale lives wherever a
  machine is registered, never in a model file.
