# DesignBridge Studio — setup & what was fixed

> **v2.4 (build 2026.12.1-1), in one breath:** the automation is VISIBLE
> and the API is ASKABLE. Every executed plan page lands in an
> **automation history** (AUTOMATE panel → HISTORY, or
> `GET /api/automation/history`) with per-entry progress and a COPY FOR
> THE AI button; plans can **sign themselves** (`"signature": {"by": …,
> "chat": …}`) and every asset they touched carries that stamp — the
> **SOURCES** view answers "which asset came from which AI" with the chat
> link one click away. The **read side of the API** is now GET:
> `/api/query?what=assets|tree|asset|textures|locks|scenes|sources|automation`
> answers questions without changing anything, and the new **`find` plan
> op** does the same inside a plan. The plan runner got unstuck: RUN 1
> STEP, BACK/NEXT on every page, clickable rail, and failed pages show
> their error INSIDE the runner with COPY THE ERROR FOR YOUR AI. The
> RUN A PLAN dialog carries the prompt that writes the plan. The
> realistic LIGHT mode is no longer pitch black: a **BRIGHT** panel
> (exposure, sun power, LIT lift, LIT curve) adjusts the display without
> touching what the light model says. **Batch mapping finally closes**
> (an ID-selector `display:flex` was beating the `.hidden` class).
> **"New project from a folder" works again** and the scene picker is now
> a **thumbnail grid**. The prompt card carries a **BULK bar** — THIS
> ASSET / SELECTED / AI PICKS / FOLDER — so batch is a mode of the same
> prompt, not a separate place. The **project palette** shows the
> **mapping** (which model wears which texture) with clickable counts and
> ctrl/middle-click navigation. **All locks live on one page** (ALL LOCKS
> in SETUP): style locks, animation locks and scoped defaults, per scope,
> with a resolver. The build stamp in the header opens the **changelog**.
> As before: the bundle ships **no database** — this package upgrades the
> application only.

> **v2.3, in one breath:** your data cannot be lost the way it was — the
> bundle ships no database, the boot rebuilds the index from the
> `projects/` tree on disk, and rotating backups land in
> `workspace/backups/` automatically (a BACKUPS card in SETUP and
> `--backup-now` / `--list-backups` / `--restore-backup` on the CLI; see
> `RESTORE_YOUR_DATA.md`). The right sidebar gained a second surface,
> AUTOMATE, behind a CAD ⇄ AUTOMATE toggle in its header — same pod, same
> width, same aspect ratio, no floating layer, no collapse ghost. The
> PROMPTS tab is back where it always was, a Ctrl+P prompt palette lists
> every prompt and recognises any pasted AI reply (mapping / plan / zones
> / block shapes / rename / pick / design document — prose and fences
> included) and opens the door it belongs to, prefilled. The prompts tab
> and the new batch mapping builder each have a SINGLE ⇄ BATCH toggle,
> and in the batch builder EVERY asset can carry a different mapping —
> per-colour picks of its own, or a config from its folder, its project,
> or the studio. The left pod runs the full window height, the hardware
> buffer folds away, and the pods trim themselves to the aspect ratio
> they are given so nothing is ever off screen or underneath anything.

> **This build's reorganisation + features.** The Studio is no longer two
> monster files. The server is the `studio/` package (one module per concern —
> see `studio/README_STUDIO.md`), and the UI is `ui/index.html` plus an
> ordered `ui/js/*.js` chain and `ui/css/studio.css`. New in this build:
>
> - **The runbook** — one AI reply containing a numbered plan (folders, new
>   assets, compiles, colour→texture bindings, animations, renames) executed
>   by the Studio in order, validated step by step before anything is
>   written. `POST /api/runbook/prompt|preview|apply`, the RUNBOOK door in
>   PROMPTS, and `dbcheck.py plan.json --runbook` in the selfcheck bundle.
>   The plan prompt assembles from named sections — `{"manifest": true}`
>   lists them with their sizes, `{"sections": [...], "folder": "...",
>   "task": "..."}` builds only the asked-for parts — and the AUTOMATE
>   panel's BUILD THE PLAN PROMPT walks it: scope, fields, round, copy.
> - **Multi-asset texture mapping, always** — every "ASK AI TO MAP" prompt
>   now teaches the same multi-asset `strata.slotmap.v2` shape (the open
>   asset is marked, the ask is stated), and the paste door previews exactly
>   which colour goes to which texture on which asset before APPLY.
> - **Model-relative lighting** — the studio key/rim/bounce rig, the sun and
>   its gizmo, and the hover pane's light all re-anchor around each model's
>   own bounding size, so nothing is lit from inside itself.
> - **Library grid view** — LIST | GRID in the scene cartridges toolbar;
>   grid shows every asset as a preview card, and STILL | ANIM decides
>   whether hovering plays the asset's first animation clip.
> - **A prompts panel you can search** — live filter plus grouped sections
>   (set up once / per asset / batches), and every prompt now lives
>   server-side (jsonpick included).
> - **A roomier UI** — the smallest text lifted from 7.5px to a 9px floor,
>   wider default pods, taller asset pane.
> - **Folders in the prompt** — the master prompt now states the real folder
>   tree and where the current asset lives, so replies file things somewhere
>   that exists.

Two files changed: `index.html` and `studio_server.py`.
**`designbridge.py` is untouched** (verified byte-identical, `selftest` still green).

---


## What's new in 2026.12.18-2 — the sound-and-light round, finished

The full list is in `CHANGELOG.md`. The short version:

- **A bank runs by itself.** The bank transport's PLAY no longer refuses
  a hostless bank; the stage badges what it is showing ("plays
  standalone" / the showcase host); the BANK tab has a SOUND / VISUAL
  sub-page; the host picker leads with the showcase; the bank POLICIES
  (vfx/sfx) are settable on the settings page, by hand and by AI.
- **The model's vfx/sfx integration is PROVEN** (a 33-assertion browser
  proof): a clip's events fire inline fx, bank cross-asset fx and sfx,
  and a hit carrying both, with particles on stage and real WebAudio
  cues at their authored frequencies; replay, one-shot parking, the
  FX/SFX toggles and the event markers all verified. Two real bugs died
  on the way: the dock's playback rack no longer stays folded when a
  clip-carrying model's mesh lands (the transport was missing while the
  clip auto-played), and the tree-card thumbnail now compiles WITH the
  bank library, so models that fire bank fx/sfx get a face.
- **The MAPPING answers to its name.** The SETUP tab's per-asset card
  is **MAPPING — THIS ASSET** with three doors on it (CONFIGURE
  DEFAULTS, MAP A BATCH, COPY THE ASK); the Project defaults row says
  TEXTURE MAPPING / MAPPING; and both create doors (START NEW ASSET,
  CREATE) carry a TEXTURE MAPPING row beside the SHAPE BUDGET,
  resolving the folder's colour→texture ladder with CONFIGURE one click
  away.
- **The offline stylesheet is whole again** (the fallback generator
  learned bracket alphas, dashless colour names, negative margins, ring
  colours, full-token cursors and the bank-accent cross-products;
  `tools/patch_tailwind_fallback.py --check` exits 0 and the v40/v41
  fences pass).

---

## What's new in 2026.12.17-1 — the action ledger

The full list is in `CHANGELOG.md`; per-day commit messages in
`COMMIT_LOG.md`. The short version: every mutation now lands in THE
ACTION LEDGER (one table: kind, label, from→to, reversible, undone);
24 previously-silent doors (bindings, scope settings, worlds, scenes,
palettes, folders, texture imports, checkouts, settings...) are
reversible through 6 new generic undo ops; the TIME tab (HIST until
2026.12.17-4) opens with the
ledger panel (kind filters, search, UNDO BACK TO HERE); and MCP gained
`action_history`, `undo`, `redo`, `set_binding`, `scene_save` and
`studio_do` (any plan op, preview or apply). New doors:
`POST /api/actions`, `POST /api/actions/undo-to`.

---

## What's new in 2026.12.16-7 — the architecture round: the stage routes by what the asset IS, the folder becomes a scope, and time becomes a filter

The full list is in `CHANGELOG.md` and the per-day commit messages are
in `COMMIT_LOG.md`. The short version:

- **The viewport routes by asset kind.** A vfxbank gets a dark particle
  stage and a TRANSPORT BAR (play/pause/loop, 0.25x slow-mo, the
  showcase host picker, trigger-on-anim-event, the pinned STAGE stack);
  a soundbank keeps its waveform totem; the model console steps aside
  for both. The bank's `showcase <model> [socket=] [anim=] [loop=]`
  directive loads the real rig and the transport plays its clip.
- **The BANK tab.** Banks left BUILD's last 120 pixels for their own
  full-height, scrollable, filterable tab — cue cards with play/loop/
  +STAGE and live sliders, compound groups with their layer offsets.
- **One audio engine**, resumed on the session's first gesture, so the
  first cue is never lost; the scrubber fires the events it crosses.
- **The clip hover is a detached mini renderer** — the main viewport's
  clip, pose and camera are never hijacked.
- **The shape budget at the create doors** (re-homed 2026.12.17-4):
  CX 1-5 (default 5) + WT in the NEW ASSET modal and the CREATE
  door, synced to the folder each will file into — one click from
  writing the folder's own scope. SETUP and SCOPE & BATCH carry the
  full versions; the header strip is gone (the bar answers no
  configuration questions).
- **Mixed batches compile in dependency order** (textures -> banks ->
  geometry -> slotmap), split correctly from named/JSON/bare fences,
  and report a horizontal type ribbon + typeCounts instead of a wall.
- **SCOPE & BATCH**: folder + depth + four audits (slotmaps, required
  animations, vfx/sfx policy, style budget) + COMPILE SCOPE, against
  the new scoped keys (shape_controls, required_animations, vfx_policy,
  sfx_policy) deep-merged up the closest-scope ladder.
- **Temporal queries** on every query door (modified_within_days,
  created_within_days, date_from/to, depth, kinds, sort_by) + the HIST
  tab's activity calendar with SELECT RANGE / EXPORT ZIP / SEND TO
  SCOPE.
- **The combat grammar**: bolt + ribbon kinds, ramp/size_curve/drag/
  hitstop_freeze curves, group + layer with millisecond delays, and
  compile telemetry (fx filmstrips + ceilings; sfx dBFS + envelopes).
- **import_texture** (API + MCP) with auto-derived PBR maps, and rich
  slot bindings ({tex, projection, scale, metallic, roughness,
  emissive}) through every binding door.
- **The audiovisual footprint on the cards** (BONES / CLIPS / FX / SFX
  badges + the BUILD FX & SFX drawer) and the MCP query_assets tool.

New API doors this round: `GET /api/shape/controls`, `POST
/api/scope/audit`, `POST /api/scope/compile`; `import_texture` /
`query_assets` MCP tools; the query operators on `/api/query`.

---

## What's new in 2026.12.2-5 — the world grows up, the batch door moves to the selection

The full list is in `CHANGELOG.md`. The short version:

- World builder: the texture click is a BRUSH (the past is never
  repainted; SHIFT-click or the PAINT tool are the explicit doors); the
  ghost preview is the actual form; a glass border draws the canvas and
  the panel resizes it to 320x160x320; placed assets play their clips;
  GROUP (tool 6) + the panel give block structures wind / bob / spin /
  pulse / explode; the ops vocabulary gained `sun`, `texture`,
  `group`/`ungroup`/`anim` and the transient `sfx`/`vfx`/`projectile`/
  `camera` cues, which the apply returns as `events` for the viewport to
  play once.
- The world prompt carries the current world (canvas, materials, what
  stands where, what moves) and EVERY placeable asset grouped by folder
  — the 60-name page is gone. The client sends per-material counts, not
  the block map.
- SELECT BATCH PROCESSES: the selection bar's ⋯ menu opens a menu of
  every batch round aimed at exactly the ticked assets (`70-selbatch.js`;
  `/api/prompt/fixbatch` and `/api/prompt/restyle` accept `projectIds`).
- THE ERRORS BADGE (`71-errors-badge.js`): a header pill with the
  studio's failing heads; the panel counts per folder and per asset,
  each one a click from its fix round. `GET /api/errors`.
- Notes and provenance: `note` is now a STRUCTURE statement too; intake
  reads pasted answers for the AI's `## name` one-liners (they become
  revision notes), `deviations:` lines and `{"signature":{...}}` objects
  (stamped per asset); revision cards show the full date and the `Ⓐ`
  model chip (`createdAt` now rides the bootstrap).
- CUSTOM SFX: `sfx <name> <voice>` in the model grammar, eight voices,
  synthesised in the viewport with WebAudio (`VFX.playSfx`), fired by
  `sfx=` on events and by world cues; the payload carries the resolved
  defs.
- TEXTURE GROUPS (`72-texgroups.js`): saved named groups with filter
  chips in the library and the world grid; FROM LOCK seeds a group from
  a folder style lock's named palette by dominant-colour matching.
  `/api/texgroups` (list/save/delete).
- New checks: `checks/verify_v25.py` (41 assertions over all of the
  above). `verify_all.py` and `verify_v24.py` still green.

Files touched this round: `structurebridge.py`, `designbridge.py`,
`studio/prompts.py`, `studio/http_api.py`, `studio/payload.py`,
`studio/dsl.py`, `studio/storage/{worlds.py,library.py,intake.py,compile.py,base.py,__init__.py}`,
`ui/index.html`, `ui/js/{09-stage-bar,15-render,30-selbar,40-texture-library,52-vfx,63-world-builder,69-batch-fix}.js`,
and the new `ui/js/{70-selbatch,71-errors-badge,72-texgroups}.js`.
New tables (`texgroups`) are created with IF NOT EXISTS; nothing
existing is altered.

---

## What's new in v2.1 — plans, roles, scenes, MCP, and a much faster studio

- **THE PLAN (`strata.plan.v2`)** — one reply is a whole plan, walked page by
  page in the new **Plan Runner**: machine steps (folders, assets, compiles,
  bindings, scoped defaults) run on their own, and `ask_human` steps stop for
  the operator to look, tick a checklist, pick a choice or type an answer.
  Answers and step results go back to the AI as one `strata.plan.status.v1`
  block, so the next round plans from the truth. A plan survives a reload
  and resumes where it stopped. Plain `strata.runbook.v1` still works.
- **RUN LINKS** — any plan encodes into one clickable URL
  (`#run=...`, compressed in the browser). Works on any AI website that
  renders links: click, the runner opens with the plan loaded.
- **MCP SERVER** — `mcp_server.py` exposes the studio as MCP tools
  (list/read assets, validate and run plans, slotmap, scopes, export) for
  Claude Desktop, Claude Code, Cursor and any MCP client. See
  [MCP_SETUP.md](MCP_SETUP.md).
- **ROLE-BASED PROMPTS** — the prompt shelf reads for five different
  assistants: chat artist, automation planner, materials specialist, world
  builder, and a **zero-context coding agent** that gets the whole system
  (grammars, protocols, the local HTTP API) in one briefing.
- **SCENE MODE** — several assets on one stage: place from the library,
  drag on the floor, turn and scale by hand or number, save and reload
  scenes. The rail at the top switches BUILD · SCENE, and **AUTOMATE** (or
  the `A` key) opens the AI round trip on its own wide panel.
- **SCOPED DEFAULTS** — texture bindings, block-shape mode and target size
  can be set once at a folder or project level and every asset there
  inherits them (asset-level values still win). The mapping door and the
  plan `scope` op both write them.
- **MUCH FASTER** — the bootstrap ships head revisions only (a 60-asset
  library went from ~1.2 MB to a few KB gzipped; histories load on demand),
  Tailwind is precompiled (no CDN runtime JIT), three.js is vendored,
  responses are gzipped with ETag revalidation, thumbnails render lazily
  and cache, and server-side plan steps stopped re-exporting whole artifact
  sets per revision (a 60-asset plan: 21 s -> 1.7 s).
- **FIXED** — the `material.map.dispose is not a function` crash that froze
  the studio after switching away from a textured asset (slot-mapped meshes
  carry material *arrays*; disposal now handles them and never disposes the
  shared texture cache).

### v2.4 — the API reference for the new pieces

**The read side (GET — questions, never actions):**

```
GET /api/query?what=assets[&name=…&folder=…&track=…]   the asset list
GET /api/query?what=tree                               folder arrangement
GET /api/query?what=asset&name=mob_a                   one asset: slots,
                                                       bindings, locks,
                                                       provenance, exists
GET /api/query?what=textures|locks|scenes|sources|automation
GET /api/query?q={"what":"assets","folder":"mobs"}     the whole question
                                                       as one JSON blob
GET /api/automation/history?limit=60                   what has run
GET /api/sources                                       signatures per asset
GET /api/changelog                                     this file, served
```

**The `find` plan op** (read-only, works in preview AND apply):

```json
{"op": "find", "assets": ["mob_a", "boss"]}   → per-name existence test
{"op": "find", "folder": "mobs", "detail": true} → what lives there (+ slots)
```

**The signature** (top level of any plan):

```json
{"format": "strata.plan.v2",
 "signature": {"by": "your model", "chat": "link to this conversation",
                "note": "what this plan was for"},
 "steps": [ … ]}
```

Rides the automation history; stamped onto every asset the plan touched;
visible in SOURCES and `GET /api/query?what=asset&name=…`.

---

## Run it

```bash
cd designbridge_studio
python3 studio_server.py
```

Then open **http://127.0.0.1:8765**.

Options:

```bash
python3 studio_server.py --port 9000 --workspace ~/strata_assets
python3 studio_server.py --ui /path/to/index.html     # if you move the UI
```

Run from the bundle root — the layout is now:

```
glmDesignBridgeBundle/
├── designbridge.py     the compiler (untouched, single file on purpose)
├── structurebridge.py  the buildings compiler (also single file)
├── studio_server.py    thin entry point
├── studio/             the backend package (module map in studio/README_STUDIO.md)
├── ui/                 index.html + css/ + the ordered js/ chain
├── index.html          legacy single-file UI (still served if present first-come)
└── workspace/          created on first run — SQLite + every revision on disk
```

### Fully offline (optional)

The UI pulls Tailwind and three.js from a CDN. To cut that dependency, drop the
two files into a `vendor/` folder and they are used instead automatically:

```
vendor/tailwind.js      from https://cdn.tailwindcss.com
vendor/three.min.js     three.js r128
```

Nothing else needs changing. If three.js is missing entirely the Studio still
runs — you lose the live 3D viewport, but the compiler, the report, the 2D
blueprints and the exports all keep working.

---

## The three things that were actually broken

### 1. The prompt had collapsed to ~10 lines

`studio_server.py` already had a `/api/prompt` endpoint that routed through
`designbridge.prompt_for()` — the real prompt compiler, with the grammar, the
reasoning ladder, the failure catalogue and the output contract. **The UI never
called it.** It assembled its own short header in JavaScript instead.

That is why generated designs kept coming back in invented syntax: the model was
never shown the real language.

Now: `buildEngineeredPrompt()` calls the endpoint. Measured — **8,397 chars /
192 lines**, with the grammar block, the output contract and your instruction all
present. The local header survives only as a clearly-labelled offline fallback.

### 2. The real compiler was never running

```python
# before — the guard was backwards in effect
if "<<<DESIGN" not in dsl:
    kind, doc = db_core.compile_any(dsl)   # only for input WITHOUT sentinels
```

Every revision the UI produces *is* sentinel-wrapped, so this branch never fired.
Each commit fell through to a regex "compiler" that pattern-matched words like
`heavy|armor` and returned a hardcoded `"PASS: Compiled cleanly"` — a green tick
with nothing behind it. `bounds` and `struct` were copied from the parent commit,
so the diagnostics never changed.

`compile_any()` strips the sentinels itself (verified: 0 errors on wrapped
input), so the guard was never needed. Now every revision is really compiled and
the panel shows measured geometry:

| asset | bounds | struct |
|---|---|---|
| stalker_mob v2 | `12x32x8.5 px` | `6B / 8BX` |
| coffee_mug v1 | `93x80x95 mm` | `2P / 848T` |
| rusted_iron v1 | `16x16 px` | `6 layers` |

A broken design now fails honestly — real diagnostics, `PIPELINE BLOCKED`, and
exports refuse rather than handing you a meaningless file.

### 3. The viewport showed a fake robot

The 3D stage built a hardcoded humanoid out of regex-scraped numbers
(`torsoW`, `armLen`, `visorColor`), so it never showed your actual asset — and
`build_valid_glb()` / `build_obj_text()` / `build_stl_text()` each synthesised a
generic 8-vertex box, making every download meaningless.

Now there is a `/api/mesh/<asset>/<revision>` endpoint returning the real
triangles from `designbridge.colored_tris()`, and the viewport draws those. The
2D blueprints are real orthographic projections of the same triangles, not drawn
rectangles. Exports go through `designbridge.export_any()` — real `.glb`
(verified `glTF` magic), `.obj`, `.stl`, `.svg`, texture `.png`, and the
engine-native `.boxmodel.json` / `.recipe.json` for STRATA.

Also fixed: the three seeded assets shipped with **invented grammar**
(`<<<DESIGN model= box=(16,32,6)`, `cylinder outer r=44`, `layer base
noise=perlin(0.18)`) — none of which designbridge understands. They now use real
syntax and are compiled on first boot, so the starter projects teach the language
that actually exists.

---

## The design

`index.html` now matches `code.html`'s language exactly — checked element by
element, 0 of 37 signature items missing:

- flat frosted glass `rgba(18,20,26,0.72)`, `blur(28px) saturate(140%)`, double inset specular rim
- dual-frequency CAD workbench grid (50px major at 7%, 10px minor at 2%) on the body
- radial studio vignette, crosshair axes with coordinate labels, corner calibration marks
- **strict neutral palette**: white primary keys; emerald only for verified/watertight; amber and crimson only for warnings and errors. Saturated-accent count went **108 amber / 61 sky → 8 amber / 0 sky** (Stitch's own file has 6 amber)
- neutral `glass-card-active` — selection reads as elevation, not hue
- `remove` (—) hardware minimize buttons on every pod, tactile hover lift
- restored from the Stitch design and missing from the previous build: the
  HARDWARE BUFFER panel with its bus beam and VRAM segment meter, the
  OPERATOR INSTRUCTION bubble, the line-numbered syntax-highlighted DSL well,
  SCENE CARTRIDGES / RELAY REVISIONS decks, CAD SCALE and TOLERANCE callouts,
  and the `LOD // SUB_D` telemetry capsule

Everything the previous build added is kept: resizable spring-physics pods,
branch map DAG, command palette (⌘K), diff tab, prompt history, project
rename/duplicate/delete, settings with the LLM relay, and the export dock.

---

## Using it

1. Pick an asset in the left pod, or **NEW_ASSET**.
2. Type what you want in the bar at the bottom right, press **GEN**.
3. **COPY** the prompt into any AI — or configure the relay in Settings and press **RUN AI**.
4. Paste the reply into the Step 2 cassette, press **COMPILE & REGEN VOXEL**.
5. Pass → the viewport updates and the revision is saved. Fail → the REPORT tab
   has the real diagnostics; **FIX ERR** mode attaches them to the next prompt.
6. Export with the dock keys, or **ZIP** for the whole bundle.

Shortcuts: `⌘K` palette · `N` new · `B` branch map · `,` settings · `[` `]` pods ·
`W` wireframe · `R` spin · `Space` play · `1`–`4` camera.

---

---

## Round 2 fixes

**Your request is editable now.** It was captured once from the bottom bar,
cleared, then shown as read-only text — so there was no way back to it. The
`YOUR REQUEST` box is now a real textarea and the single source of truth: edit it
whenever you like, the prompt rebuilds behind you (450ms after you stop typing,
or `Ctrl/Cmd+Enter`, or `REBUILD PROMPT`). It's saved per asset, so switching
assets and back keeps your text. The bottom bar now **appends** a line instead of
replacing everything. `I` jumps to it.

**Invisible text fixed.** The Tailwind CDN injects its stylesheet *after* the
inline one, and its forms plugin sets `background-color:#fff` on every input at
the same specificity as a class — so it beat `.recessed-well` and you got white
text on a white field. All 14 fields now measure 244/255 contrast.

**Controls are predictable.** Drag was mutating the asset's own X and Y rotation,
which rolls the horizon and tilts everything diagonally with no way back to
level. It's a turntable now: the asset never moves, the camera orbits it. Pitch
clamps at ±85° so it can never flip, up is always +Y, and a vertical drag no
longer drifts the yaw. Left-drag orbits, right/middle/shift-drag pans, wheel
zooms at the target, `F` reframes. Camera presets snap to exact angles.

**The floor stopped cutting through the model.** designbridge revolves props
about **Z**, so a prop document is Z-up while a voxel model is Y-up — the viewer
assumed Y-up for everything, so props lay on their side with the grid slicing
through the middle. The mug's vertical span now reads 95mm (its real height)
instead of 80mm. Assets are seated on the floor, and the grid is a toggle (`G`).

**No more `<<< >>>`.** Models kept stripping the brackets or emitting an empty
`<<>>`. designbridge is untouched; the Studio rewrites its output contract to ask
for a plain fenced block, and rewrites the worked example to match. Extraction
accepts whatever actually arrives — tested against 10 mangling patterns including
your exact failure case:

| what the model sent | extracted? |
|---|---|
| fenced block (with or without a language tag) | yes |
| legacy `<<<DESIGN … >>>` | yes |
| **empty `<<>>`, source outside it** | yes |
| sentinel with no closing marker | yes |
| `BEGIN_DESIGN` / `END_DESIGN` | yes |
| bare source with prose above and below | yes |
| a fence nested inside sentinels | yes |

**Components are selectable.** `/api/mesh` returns per-bone/per-part groups, so
the `COMPONENTS` list shows the real structure with each part's dimensions. Click
one there or in the viewport and the rest dims, the scope chip appears, and the
prompt gains *"Change only the bone "left_arm". Leave every other bone exactly as
it is."* — so an edit stops rewriting the whole asset.

**Modes explain themselves.** Each of EDIT / NEW TAKE / FIX now shows what it
does plus a worked example for the current track, with a `USE` button to drop the
example straight into your request.

Also fixed along the way: a temporal-dead-zone crash (`showFloor` read before
initialisation) that broke the whole app on load, and a cascade where any 3D
fault made the Studio wrongly report "NO SERVER" and blank the asset list.

New shortcuts: `I` edit request · `F` reframe · `G` floor grid.

See `ROADMAP.md` for the plan on richer shapes and the variation dial.

---

## Round 3 — shape controls

You were right: the complexity dial was only planned, not built. It exists now,
as **SHAPE CONTROLS** at the top of the right-hand panel.

| Control | What it does | Enforced? |
|---|---|---|
| **Complexity 1–5** | A box/part/layer budget. 1 = 6 boxes, 2 per bone. 5 = 80 boxes, 14 per bone. | Yes — counted after compile |
| **Proportions** | `CUBIC` keeps every box within 2:1 long-to-short · `MIXED` allows 4:1 · `FREE` uncapped. This is the "how far from plain cubes" dial. | Yes — measured per box |
| **Symmetry** | none · mirror-X · mirror-Z · radial | Yes — mirrored counterparts checked |
| **Detail** | low / medium / high | No — guidance only, and the panel says so |
| **ENFORCE** | Turn the checking off and keep the prompt guidance | — |

These are not hints. The numbers go into the prompt as explicit limits, and after
each compile the Studio re-measures the result and reports anything over budget:

```
STUDIO STYLE CHECK - complexity 1/5, cubic proportions, symmetry mirror-x
  3 style issue(s) - these are budget warnings, not compiler errors:
  [WARN] bone 'b' has 3 boxes, complexity 1 allows 2 per bone
         FIX: simplify 'b' to 2 box(es) or raise complexity
  [WARN] box in 'b' is 14.0x long-to-short, 'cubic' allows 2x
         FIX: even out that box's proportions, or set proportions to elongated
  [WARN] 3 box(es) have no mirror-x counterpart
         FIX: mirror them across X, or set symmetry to none
```

Style issues are reported separately from the compiler's own diagnostics and
never flip a PASS to FAIL — they are your budget, not a geometry error.
designbridge is still untouched; the enforcement lives in the Studio.
Settings are saved per asset.

**Mode examples were there but invisible** — a 9px italic line in a cramped row.
Each mode now shows its name, what happens to your current design
(*kept and modified* / *discarded entirely* / *kept, errors repaired*), what you
get back, and a full example request with a **USE THIS** button.

---

## Round 4 — system briefing

The prompt used to drop the AI straight into a grammar reference with no idea
what the system was. There's now a `BRIEF` toggle (on by default, next to `RPT`
and `SPEC`) that puts a system briefing at the very top of every prompt:

- **what the pipeline is** — you write a document, designbridge compiles it into
  real geometry, a text report comes back
- **why it writes intent, not geometry** — it can't see, the compiler can, so a
  `box from=… to=…` line cannot produce a broken mesh because it isn't a mesh.
  Explicitly forbids vertices, triangle lists, matrices, code, JSON, SVG.
- **how it finds out what it made** — the report is its eyes: PASS/FAIL, measured
  bounds, watertightness, per-error line number + root cause + fix, ASCII views
- **the three kinds of asset** — model / prop / texture and what each is for
- **what comes out** — the actual file list per track (`.glb` with animations,
  `.boxmodel.json`, `.recipe.json`, `.stl`, `_material.png` and its channel
  packing) and that these load in Blender, three.js, Godot, Unity and custom
  Java/OpenGL engines, so the numbers it picks are real scene dimensions
- **how to work** — one change per round, keep what passes, always send the
  complete document, stay inside the shape budget

It costs about 3.3k characters. For a fresh chat, leave it on. For a long-running
chat, press **COPY SYSTEM BRIEFING ONLY**, paste it once, then untick `BRIEF` and
every later prompt is ~3.3k shorter. Also available as `CONTEXT_PROMPT.md` and
from `GET /api/context`.

---

## Round 5 — style lock

**STYLE LOCK** sits at the top of the right panel: standing art direction that
is sent with *every* prompt, for *every* asset.

```
Palette: #2d323f base, #1e222b shadow, #ef4444 accent only.
All mobs 16 wide max, flat-topped shoulders, no curves.
Eyes always emissive and 2px tall.
```

It lands in the prompt as its own section, ahead of the round's request:

```
STANDING ART DIRECTION - applies to every asset in this project
  These rules are locked. They are not part of this round's request and
  they do not expire: obey them on this asset and on every future one,
  even when the request below says nothing about them. If a rule here
  conflicts with the request below, follow this section and say so in
  your plan line.
```

Named **presets** let you keep one lock per asset family — "STRATA mobs",
"STRATA machines" — and switch between them. The lock is shared across all
assets (that's the point: cross-asset consistency), saved server-side, and
survives reloads. `ON` turns it off without losing the text.

### Why it repeats every round instead of being said once

Sending it once is cheaper, and for the system **briefing** that's a fine
trade — which is why `BRIEF` exists. But style is the opposite case:

- **Bad syntax fails loudly.** The compiler catches it, names the line, and
  `FIX ERR` feeds the error back. If the AI forgets the grammar, you find out
  immediately and the loop self-corrects.
- **Wrong style fails silently.** Nothing in the report says "the palette is
  wrong" or "this mob doesn't match the other forty". It compiles, it passes,
  it's watertight — and it's off-model. You only notice much later, by eye,
  across a pile of finished assets.

Repeat what fails silently; economise on what fails loudly.

Two further reasons it has to be per-round: attention to an instruction decays
over a long chat, so "said once, forty messages ago" is weak by the time it
matters; and every Studio prompt is deliberately self-contained, so a round can
be pasted into a brand-new chat and still come back on-style. A lock that lived
only in chat history would break that.

It costs ~200–600 characters against a ~7.6k prompt — under 5%, for the one
constraint nothing downstream can check.

---

## Your existing workspace is safe — but it needs one command

The archive contains **no database**. The `.db` files inside `examples/` are
designbridge *source* files, not SQLite. Your data lives in `workspace/`, which
is not in the archive, so extracting over your folder replaces the code and
leaves your assets untouched.

The reason your prebuilt assets throw syntax errors is different, and real:
seeding is skipped on a non-empty database (`_seed_if_empty`), so a workspace
created by an earlier build still holds that build's **fabricated grammar** —
sources like `<<<DESIGN model= box=(16,32,6)` that the real compiler rejects,
stamped with a hardcoded `PASS`.

Three commands, none of which delete your work:

```bash
# See what disagrees with the compiler. Changes nothing.
python3 studio_server.py --audit

# Rewrite every revision's verdict to the truth. Source, notes,
# branches and prompt history are all left alone.
python3 studio_server.py --repair

# Also swap the three built-in demo assets for current ones.
# Skips any demo asset you have added revisions to.
python3 studio_server.py --replace-examples --repair
```

These do their work and exit rather than starting a server. On a normal start,
the Studio now counts mismatched revisions and prints the exact command to fix
them, so this can't sit unnoticed again.

A revision that genuinely can't compile is marked FAIL with real diagnostics.
That's the honest state — it was always broken, it was just labelled PASS. Use
`FIX ERR` mode on it, or delete it.

---

## Round 6 — folders, optional names, AI-drafted style

**Examples moved to the type chooser.** I'd put them on the EDIT/NEW TAKE/FIX
switcher; you meant the NEW ASSET dialog, where you pick between the three
types. Each card now shows what the type is, what to use it for, a concrete
example brief, and which files come out:

| | Use it for | You get |
|---|---|---|
| **VOXEL MODEL** | Mobs, bosses, machines, anything that moves | `.glb` `.obj` `.boxmodel.json` |
| **CAD PROP** | Vessels, tools, furniture — turned or extruded | `.glb` `.obj` `.stl` `.svg` |
| **PBR TEXTURE** | Block faces, surfaces, tiles | `.png` `_material.png` `.recipe.json` |

**Folders.** Assets group under a folder, so one project (`STRATA / mobs`,
`STRATA / bosses`) can hold many assets of mixed types. The cartridge list is
grouped with a header per folder and an `Unfiled` group. Each card gets a
move-to-folder button, and the field autocompletes from folders you already
use. Added as a nullable column, so existing workspaces keep working.

**The name is optional now.** Leave it blank and the asset is `untitled_model_…`
until it first compiles — then it adopts the name out of the document the AI
wrote (`model "beetle_drone"` → `beetle_drone`), with a suffix if that name is
taken. Only ever applied while the name is still a placeholder, so it never
overwrites one you chose.

**Draft the style lock with an AI.** `DRAFT WITH AI` copies a prompt that turns
a loose description into a structured spec; `APPLY JSON` ingests the reply:

- **Known keys drive the controls** — `complexity`, `symmetry`, `proportions`,
  `detail` move the Shape Controls sliders directly.
- **`palette` and `rules`** become the lock text.
- **Anything else is kept, not dropped.** Keys the schema never anticipated
  (`forbidden`, `silhouette_priority`) are preserved verbatim under
  *"Additional direction"*, because a model that volunteered a field usually had
  a reason. Bad values warn rather than failing — `"detail": "banana"` leaves
  detail unchanged and tells you why.

Extraction is as tolerant as the DSL path: fenced block, bare object, or JSON
sitting in prose all work.

---

## Round 7 — prompt verifier, next-step card

**The loop no longer dead-ends.** After a compile the request text was
unchanged, so the next prompt was identical to the last one and nothing
happened until you went back and edited the textarea. A **what next** card now
appears under the compile button with the actual next move:

- pass → `NEW VERSION` (clears the request, sets EDIT, focuses the box),
  `ANOTHER TAKE` (keeps the brief, discards the geometry), `BRANCH FROM HERE`,
  `EXPORT IT`
- fail → `FIX THE ERRORS` (switches to FIX, attaches the diagnostics),
  `SEE THE REPORT`

**Prompt verifier.** A collapsible manifest above the prompt preview showing
every section that is actually present, measured against the finished text
rather than asserted — so a section that failed to assemble reads as missing
instead of claiming to be there:

```
verified  complete · 12 sections · 12,834 chars
  ✓ System briefing          4,156   what the pipeline is, what files come out
  ✓ Grammar                    510   every statement the compiler accepts
  ✓ Worked example             532   one complete document that compiles
  ✓ Shape budget               423   complexity, proportions, symmetry
  ✓ Current source           1,017   the document being edited
  ✓ Compiler report          4,141   last round's errors and measurements
  ✓ Output contract            545   how to format the reply
  ⊘ Off or empty: Standing art direction
    The model track has no: Values & tokens, Operations, Assembly rules
```

Absent sections are split three ways deliberately: **missing** (required and
genuinely gone — the header turns red), **off or empty** (you switched it off or
left it blank), and **not in this track** (the prop grammar carries far more
guidance than the texture one). Conflating those would make a normal prompt look
broken.

Composition — using a texture inside a model, and reuse generally — is designed
in full in `ROADMAP.md` rather than built: it needs a dependency table, staleness
handling and cycle rejection, and doing it badly would be worse than not having
it.

## Known limits

- The viewport is flat-shaded and does not play the keyframe animations yet — the
  scrubber moves but the bones do not. The animation data is in the `.glb`, so
  Blender or three.js will play it; the in-Studio preview does not.
- No 3D booleans, no fillets, no organic shapes — that is designbridge's
  prismatic/voxel domain, unchanged.
- `chamfer`/bevel control is not built — it needs a change inside designbridge.
- Detail low/medium/high is prompt guidance only; it cannot be measured.
- The LLM relay posts your API key from the server to the endpoint you configure.
  It is stored in the local SQLite file (and redacted in `settings.json`).

---

## Round 8 — the workbench, split into steps

The right-hand panel used to hold eleven stacked blocks in one scroll: shape
controls, style lock, mode switcher, mode explainer, request box, components,
prompt card, verifier, source well, diagnostics, cassette. Everything was
visible at once, which meant nothing was.

It is now two tabs:

**BUILD** — the round, as three numbered steps.

1. **Say what you want** — mode, the explainer for that mode, the request box.
2. **Hand it to your AI** — the prompt, the verifier, the copy button.
3. **Paste the reply back** — the cassette and COMPILE.

Component targeting moved behind a disclosure (*Aim at one part*), because it
is optional and was competing with the request box for attention. The source
well moved to SOURCE and the diagnostics strip to REPORT — the tabs that were
already about those things.

**SETUP** — the things you set once and forget: the style lock and the shape
controls. They ride along with every prompt, so they do not belong in the
middle of a round.

### A new version starts blank

`NEW VERSION` (top-right of BUILD, and on the what-next card after a compile)
now clears the canvas rather than leaving the last request in the box:

- the request, the paste box and the commit note are emptied
- the component scope is released
- the mode goes back to EDIT
- the panel scrolls to step 1 and the cursor lands in the request box
- the header says **"New version on top of v3 — blank canvas"**

The header is the part that was missing before. It tells you which revision you
are building on, and whether you have written anything yet, so a fresh round
looks different from a half-finished one.

### Empty, loading and error states

Every data-driven element now says what is going on instead of rendering blank:

| Element | Empty | Loading | Error |
|---|---|---|---|
| BUILD panel | "No asset open" + NEW ASSET | — | — |
| Components | "No parts to aim at yet — parts appear once a version compiles" | — | — |
| Prompt | "— TOK" | "BUILDING…" | "~N TOK · OFFLINE" |
| Verifier | "prompt not built yet" | — | "cannot verify — server unreachable", naming what the fallback is missing |

## Round 8b — the style lock says so

Two changes, both about the same problem: a lock is invisible, so a model
obeying one looks like a model that is stuck.

**The lock covers form, not just colour.** A palette is the easy half of a
style. The hard half is how dense the forms read, what the surface is made of,
what the silhouette has to do, and what the style never does. So:

- The standing art direction now ends with an **ALSO LOCKED** clause naming the
  Shape Control values in words — *complexity 4 of 5, high detail, cubic
  proportions, symmetry mirror-x* — and says they hold for every asset, not
  just this one. Without it a model reads those limits as this round's brief and
  drifts the moment the brief is silent.
- The style-spec generator now asks for `detail` as **both** a level and a
  sentence, plus `surface`, `silhouette`, `materials` and `forbid`. The level
  drives the slider; everything else becomes a locked rule line. `forbid`
  earns its place: drift shows up as banned things creeping back in.

**The lock is visible where you work.** An amber strip sits above the request
box whenever the lock is on. It lists the first rules, the rule count and the
form clause, and carries `EDIT` and `TURN OFF`. The inverse case gets a quieter
strip: *"style lock written but switched off"* — so an asset that drifts has a
visible cause too.

If your AI keeps returning the same design, that strip is the answer.

---

## Round 9 — one project, many kinds; and a library of parts

Four things were in the way of using the Studio on a real set of assets rather
than one asset at a time. All four are now built.

### The track is no longer a life sentence

A project used to be welded to the track it was created on. A prop that turned
out to need bones had to be abandoned and rebuilt as a new asset, and a folder
could not hold a model, a prop and a texture that belong to the same creature.

**SETUP → TRACK** now switches an open asset between MODEL, PROP, TEXTURE and
**AUTO**, at any time, and the new-asset modal offers AUTO as a fourth choice.

AUTO is the interesting one. The grammar names its own track on the first real
line of the document — `model stalker {`, `texture rust size=16`,
`design lamp units=mm` — so an AUTO asset never has to be told what it is: the
source already says. Each round reads the declaration off the head revision and
sends that grammar. Write a different kind of document and the next round
follows it. Nothing to switch, and the prompt says which way it resolved:

```
TRACK - AUTO, resolved to PROP from the current source
  This asset is not pinned to one track. The grammar above is the prop grammar
  because that is what the current source declares. Write a prop document and
  nothing else; do not mix two grammars in one document.
```

With no source yet — a brand-new AUTO asset — the brief decides instead, by
keyword, and the starter document is written in that grammar. The one trap worth
recording: `prop` documents declare themselves with **`design`**, not `prop`, so
the first keyword of a document maps to a track rather than being one.

### A reuse library, so a part is designed once

**SETUP → REUSE LIBRARY.** Click a part in the viewport, click
`SAVE "<part>"`, and its source is lifted out of the document — braces balanced,
indentation stripped — and kept. `WHOLE` saves the entire document as one block.

Saved blocks of the current track ride along with every prompt as a new section:

```
REUSABLE BLOCKS - already built, verified, and yours to copy
  Paste a block's lines into the document when the brief calls for that part,
  then adjust its `at` position and sizes to fit. Do not redesign a part that is
  already here, and keep its proportions unless the instruction says otherwise.
```

This is the cheap half of composition: reuse without an import graph. Blocks of
another track are kept but not sent, and the card says so (`3 in this prompt ·
1 other track`), because a bone hierarchy pasted into a texture is noise. The ON
switch stops sending them without deleting anything.

### A batch is a set of siblings

The `＋` button in the asset sidebar is now joined by a **batch** button. One
line per asset; `name: description` names it, a bare line is just a brief and the
asset adopts its name from the first document that compiles. Bullets and dashes
are stripped, so a pasted list works as pasted. Every asset in the batch lands
in the same folder on the same track — usually AUTO, which is what makes a mixed
batch possible:

```
crate_small: a banded wooden crate          -> prop
floor_grate: tileable rusted steel grate    -> texture
sentry_drone: hovering drone with bone arms -> model
```

Capped at 40 a batch, each on its own `main` branch, each with a compiling
starter document.

### A selection exports as a set

The **checklist** button turns the sidebar into a selection, with a bar that
exports every chosen asset into one zip. `NATIVE` is the format that matters: a
texture has no `.obj` and a model has no `.png`, so NATIVE gives every asset the
format its own kind exports, and one click works on a folder holding all three
tracks. Anything whose head revision does not compile is skipped and **named in
`MANIFEST.txt`** rather than silently dropped.

### An asset list that shows the assets

Each card now carries the face of its asset — the thumbnail from its last good
revision, or, for a texture, the generated PNG itself — instead of a track icon
repeated nine times. Hovering a card opens a **live preview pane**: the real
compiled geometry, in its own small renderer, turning slowly. A texture shows its
PNG; a revision that does not compile says so rather than showing an empty box.
The pane runs its own scene so the two viewports never fight over one scene
graph, and its mesh fetches are cached per revision.

| State | What the pane shows |
|---|---|
| Geometry present | the mesh, orbiting, with edges |
| Texture track | the generated PNG, fitted |
| Head does not compile | `DOES NOT COMPILE` |
| No WebGL | `NO WEBGL` — the pane degrades, the list still works |
| Mesh fetch failed | `PREVIEW UNAVAILABLE` |

### New endpoints

| Route | What it does |
|---|---|
| `POST /api/projects/track` | switch an asset's track, AUTO included |
| `POST /api/projects/bulk` | create a batch from a list of descriptions |
| `POST /api/blocks` | save a reuse block |
| `POST /api/blocks/delete` | forget one |
| `GET /api/export/bulk.zip?ids=&fmt=` | one zip for a selection; `fmt=native` per asset |

`designbridge.py` is untouched, as always. Every one of these lives in
`studio_server.py` and `index.html`.

---

## Round 10 — the selection finishes, and the answer comes back whole

Two things, both about the same problem: the Studio was built for one asset at
a time, and nobody works on one asset at a time.

### INTAKE — paste the whole answer

The prompt leaves in one copy. The answer comes back carrying six props, or
three takes on one mob, and until now each document had to be pasted
separately — the slowest part of the loop by a wide margin.

The **intake** button in the asset sidebar (and `MANY` beside the response
cassette, which carries whatever is already pasted there) takes the entire
reply, prose and all, splits it into the documents it holds, compiles every one
for real, and files each.

Splitting is tried three ways, in order: fenced blocks first, because that is
what the output contract asks for; then the legacy `<<<DESIGN>>>` sentinels;
then, failing both, every top-level `model` / `design` / `texture` line starts a
new document, so a bare run of documents still separates correctly.

Routing is the interesting part:

| Mode | What happens |
|---|---|
| `AUTO` | a document whose name matches an existing asset becomes its **next version**; anything else becomes a **new asset** |
| `ALL VERSIONS` | every document becomes a successive version of the open asset, in the order pasted — three takes on one thing, ready to diff |
| `ALL NEW` | every document becomes its own asset, even when the name already exists |

A document names itself on its first line, and that is the only name that
counts — which is what makes AUTO work without asking anything.

The modal counts before it commits (`3 documents · 1 known asset · 2 new`) and
the count follows the mode, so the plan is visible while it is still editable.
Afterwards every document gets a line in a receipt: what it was, where it went,
`v6 of guard_drone` or `new asset · v1`, and whether it compiled. **A document
that fails is still filed, with its diagnostics** — a failed revision is
information, not a thing to drop. Capped at 24 a paste.

### The selection does the other four things

A selection that could only be exported was half a feature: the reason to
select eleven assets is usually to move, retrack or delete all eleven.

`ALL` · `NONE` · **EXPORT** · **MOVE** · **TRACK** · **DELETE**

MOVE reuses the folder picker, which now says `2 selected assets` instead of one
name. TRACK is a dropdown that applies on change, AUTO included. DELETE names
what it is about to destroy and refuses to empty the workspace:

> That would delete every asset in the workspace (13). Leave at least one behind.

Every asset is handled independently, so one refusal does not abandon the rest,
and anything that failed is named in the toast rather than swallowed.

### New endpoints

| Route | What it does |
|---|---|
| `POST /api/intake` | split, compile and file many documents; returns a per-document receipt |
| `POST /api/projects/action` | one action — `delete`, `move`, `track` — over a selection |

`create_project` was split into `_insert_project` (returns the new id) and a thin
wrapper, so an intake can create an asset and keep working with it. It now also
accepts a `source`, which becomes v1 itself — an intake leaves no starter stub
sitting in front of the real first revision.

### Deliberately not built

**Animation playback.** The timeline, scrubber and duration readout are UI only;
nothing poses the geometry. The compiler does emit real keyframes and the `.glb`
export carries them, so animation works *outside* the Studio. Dropped at the
operator's request as unnecessary — recorded here so nobody mistakes the
scrubber for a player.

---

## Round 11 — bulk rename, and the prompt that writes the mapping

Forty assets called `untitled_model_9f2a` is what a fast intake leaves behind,
and naming them is exactly the work a language model is good at. But a model can
only do it if it is handed the real ids and an exact output shape — a mapping
keyed on invented ids renames nothing. So the feature is two halves.

### Half one: the prompt

`RENAME` in the selection bar opens a two-step modal. Step 1 builds a prompt that
carries the actual inventory and the JSON contract, and nothing else:

```
RENAME 3 ASSET(S)
  An asset's name is a filename: lower snake_case, no spaces, no punctuation
  beyond underscores. It is what every export is called, so it should read as
  what the thing is, not as a sentence about it.

THE INVENTORY - these are the real ids. Copy them exactly.
  coffee_mug    name=coffee_mug    track=prop     folder=-   head=v1 2P / 848T
  rusted_iron   name=rusted_iron   track=texture  folder=-   head=v1 6 layers
  stalker_mob   name=stalker_mob   track=model    folder=-   head=v2 6B / 8BX
```

…then the naming guidance (say what the thing is; keep a family sorting
together; don't restate the track — `drone_model` says the same thing twice),
then the contract. An optional one-line hint rides along, so
`foundry-era STRATA props, keep the crane family together` shapes the answer.
`COPY PROMPT` for the clipboard, `SEE IT` to read it first.

### Half two: a reader that takes what the model actually sends

Models wrap JSON in prose and fences and pick their own container key, so the
reader is deliberately tolerant. It pulls the first JSON object or array out of
the text and accepts any of:

```json
{"assets":[{"id":"untitled_model_9f2a","name":"slag_crane"}]}
[{"id":"wall_tile","name":"soot_concrete_tile","folder":"STRATA / foundry"}]
{"stalker_mob":"gloom_stalker"}
```

`folder` is optional and moves the asset at the same time. The modal counts
locally before anything is applied (`3 renames parsed`, or `no JSON in that
text`), and **every entry stands or fails on its own**, with a per-entry
receipt — a mapping of forty that reports one total is not something anyone can
check:

```
✓ guard_drone        → foundry_valve_cluster
✓ rusted_iron        → soot_wall_panel · STRATA / foundry
✗ definitely_not_real → not in the selection
```

An id outside the current selection is refused rather than quietly applied,
which is what makes it safe to paste a mapping that covers more than you meant.

### Versions can be renamed now too

The modal's second scope renames **revisions** of the open asset — the thing
asked for several rounds ago and never built. A version's note is what you read
in the history and the branch map, so the prompt says it must describe what
changed, not what the asset is:

```json
{"versions":[
  {"tag":"v3","note":"wider shoulders, gold visor"},
  {"tag":"v4","note":"thinner legs","newTag":"v4-slim"}
]}
```

`newTag` is optional and only worth using when a label reads better than `vN`.
Tags stay unique inside an asset — a clash is refused by name
(`'v1' is already used in this asset`) rather than silently shadowing an
existing revision. `meta.json` on disk is rewritten so the tag and note on the
filesystem follow the rename, and exports named after the tag pick up the new
one.

### New endpoints

| Route | What it does |
|---|---|
| `POST /api/rename/prompt` | the instructing prompt, with the live inventory for the scope |
| `POST /api/rename/apply` | parse a tolerant mapping and apply it, per-entry |

`rename_commit()` is new on the storage layer: retag or re-note one revision,
with uniqueness enforced and the on-disk metadata kept in step.

---

## Round 12 — revisions become first-class, and the right mouse button works

The operator said something that reframed the whole tool: *making a version is
quicker than making an asset, so I've been making new models as versions.*

That is not a misuse. It is the faster habit, and the honest response is not to
make asset creation faster — it is to give revisions every operation an asset
already had, plus an exit for the ones that turn out to be their own thing.

### Right-click, everywhere

One context-menu component, two action sets so far, submenus that open in place
with a back row (no hover timing to fight).

**On an asset:** Open · New version · Rename… · Move to folder… · Duplicate ·
Set track ▸ · Export ▸ (head / every revision / whole repo, each by format) ·
Add to selection · Delete.

**On a revision:** Check out · New version from here · Fork a branch… ·
**Make it its own asset** · Rename… · Export ▸ · Add to selection ·
Select every revision · Select the latest only · Delete.

When several revisions are selected, the actions say so — `Make it its own
asset (3)` — and apply to all of them. The per-card hover buttons stay for
anyone who likes them; they were just never enough room.

Two bugs worth recording, both found in the browser rather than reasoned about:
a capture-phase `scroll` listener closed the menu the instant it opened, because
panels scroll themselves on focus; and the click that opened the menu also
closed it, so the close handler now ignores anything within 250 ms of opening.

### Selecting revisions

`ctrl`/`cmd`-click picks one. `shift`-click takes the whole run between it and
the last one picked. A plain click still just checks the revision out — the
thing it has always done — and clears the selection.

Selected revisions get a ring and a tick, and a bar appears above the rail:

`ALL` · `LATEST` · `✕` — then `PROMOTE` · `RENAME` · `EXPORT` · `DEL`

`ALL` and `LATEST` are the version-selection setting asked for; anything else is
custom by ctrl- and shift-clicking.

### Promote — a version becomes its own asset

`PROMOTE`, the context-menu entry, or **dragging the revision out of the rail
and dropping it on the asset list** (a drop zone appears while dragging, and the
asset list accepts the same drop, because that is the gesture people try first).

Each promoted revision keeps its document byte for byte and becomes **v1 of a
new asset**. The original is left alone — a promotion is a copy, not a move —
and the new asset inherits the parent's folder and track. A revision whose
document declares the parent's own name becomes `guard_drone_v4` rather than
`guard_drone_7f2a`, because the latter tells nobody anything.

### Renaming revisions, and exporting by version

The rename modal's `VERSIONS` scope now narrows to the selection: with three
revisions ticked, the AI is asked to name three, not forty. The modal says which
it is working on (`3 revisions of guard_drone — the selected ones`).

Export gained a version scope everywhere it appears — a dropdown beside the
format in the selection bar, and the same three choices in both context menus:

| Scope | What lands in the zip |
|---|---|
| `LATEST` | each asset's head revision — what goes into the game |
| `ALL VERSIONS` | every revision, each in its own folder — a handoff or a backup |
| `PICKED VERSIONS` | only the ticked revisions |

Choosing `PICKED VERSIONS` with nothing ticked says so rather than exporting the
wrong thing.

### Deleting revisions

A revision is not a leaf, so deleting one in the middle would orphan everything
after it. Children are **re-parented onto the deleted revision's parent**, any
branch or project head pointing at it falls back to the newest revision left on
that branch, a branch that loses its last revision is removed, and an asset
always keeps at least one revision. The confirmation says all of this before you
agree to it.

### New endpoints

| Route | What it does |
|---|---|
| `POST /api/commits/promote` | each named revision becomes v1 of its own asset |
| `POST /api/commits/delete` | delete revisions, re-parenting the history |
| `GET /api/export/bulk.zip?…&versions=head\|all\|picked&commits=…` | the version scope |

One fix worth noting: `_insert_project` makes each new asset active, so a
promotion used to dump you in the last asset it created. Promote now restores
the asset you were working in, and an intake in `ALL VERSIONS` mode stays on its
target.

---

## Round 13 — a tree, a draggable seam, one selection bar, and labels that stay editable

Five complaints, all of them about placement rather than features. Recorded in
the operator's own terms because each one names a real design mistake.

### "The split shouldn't be static"

The asset list was pinned at 190px whatever the screen or the number of assets,
which is wrong in both directions: twelve assets had to be scrolled four at a
time, and someone working inside one asset wanted that space for its revisions.

The seam between them is now a drag handle. It clamps so the revision rail keeps
a usable minimum, double-click resets it, and where you left it is remembered
per workspace.

### "Project, then folders, then models, then versions"

The sidebar grouped by one flat folder string. It is now a real tree, built from
the slash-separated path each asset already carried — so `STRATA/ashen_basin/mobs`
nests three deep with no schema change and existing data just works.

```
▾ STRATA                      12
  ▾ ashen_basin                9
    ▾ mobs                     4
      ▸ gloom_stalker    model · 6B / 8BX
      ▾ valkor_plating   prop  · 2P / 848T
          ● v3  slimmer legs, amber visor      HEAD
          ● v2  arms past knees
          ● v1  initial blockout
```

Folders default open — nothing a person filed should vanish on them — and assets
default closed, because their revisions are a detail you ask for. Only the
exceptions are stored, so the state survives a reload without growing.

A version row in the tree checks out on click, takes `ctrl`/`shift` for the same
selection the rail uses, and right-clicks to the same menu. It is a second view
of one feature, never a parallel one.

Right-clicking a folder gives: select everything inside · export everything
inside ▸ · new asset / batch / intake **here** (the modal opens pointed at that
folder) · rename folder… · move contents to… · collapse.

Renaming a folder rewrites a path prefix across every asset under it, because a
folder is only the path its assets carry. That also means two spellings of one
path would be two half-empty folders, so paths are now normalised on write —
`STRATA / foundry` and `STRATA/foundry` converge.

### "Most of the actions are the same for the top and the bottom"

They were, and the two bars had started to drift. There is now **one selection
bar component rendered twice**, once per section:

```
⌗ 3 OF 12 REVISIONS        ALL  LATEST  ✕
[NATIVE▾] [SELECTED▾]  [   EXPORT   ]  [⋯]
```

Identical shape, identical code path, different target.

### "You can't control the export of the versions"

That was the real bug behind the complaint: the revision bar borrowed the asset
bar's dropdowns, so exporting revisions meant changing the asset export first.
**Each bar now owns its own format and version scope**, remembered separately.
The version bar defaults to `SELECTED`; the asset bar to `LATEST`.

### "The UI should be clean and not so crowded"

Two cuts, both structural rather than cosmetic:

**A third row of buttons became one `⋯`.** MOVE, TRACK, RENAME and DELETE stopped
competing with EXPORT for attention and moved behind an overflow menu — the same
list the right-click menu offers, so there is one place to change them.

**Five unlabelled icons became one labelled control.** New asset, new batch and
intake all answer one question — *add something* — so they live together behind
`＋ NEW ▾`. Selection and panel-collapse stay as separate icons because they act
on what is already there. Three controls, each with a reason.

### "Intake was in the wrong place"

The sharpest note of the five. Intake sat next to the response cassette, which
said it belonged to *that reply for that version*. It does not: it creates assets
and versions across the whole workspace. The button is gone from there and lives
in `＋ NEW ▾` with the other ways assets arrive. It still carries whatever is
already pasted in the cassette, so nothing is pasted twice — the capability was
right, the placement claimed a scope it did not have.

### "Where's the comment feature?"

A revision's note was writable only in the moment it was created — the one moment
you know least about it. What a revision turned out to be is usually clear later.

**Double-click any note to edit it in place.** Enter saves, Escape restores.
Also in the revision right-click menu as `Relabel…`, and in the version bar's `⋯`.
The note field on new commits stays where it was.

### New endpoints

| Route | What it does |
|---|---|
| `POST /api/commits/label` | relabel one revision by id, at any time |
| `POST /api/projects/action` with `action:"refolder"` | rename a folder path across its whole subtree |

`normalize_folder()` is new and applied at every write, so one path has one
spelling.

---

## Round 14 — find (⌘F / ctrl+F)

The browser's own find searches what happens to be painted. In a tree with
collapsed folders, and with only one asset's revisions on screen, that is almost
nothing — so ctrl+F is taken over and searches the workspace instead.

Five filters, cycled with `Tab` or clicked:

| Filter | What it looks at |
|---|---|
| `ALL` | everything below, ranked together |
| `MODELS` | asset names and ids |
| `VERSIONS` | revision tags **and their labels** |
| `FOLDERS` | folder paths, at every level |
| `SOURCE` | inside every revision's document |

The filter matters because one word means different things in different places:
`stalker` is a model when you are looking for a model and a line of source when
you are looking for the line that mentions it.

`↑↓` moves, `⏎` opens, `esc` closes, and any text selected when you hit ctrl+F
starts in the box. Hits are ranked by prefix match first, since the thing you
typed the start of is almost always the thing you meant. `SOURCE` returns **one
hit per revision, at its first matching line** — a document that says `bone` on
forty lines is one result, not forty.

Opening a hit lands you on the thing itself: a model opens, a revision opens its
asset and checks that revision out, and a folder has every folder on the way
down expanded so the match is actually visible. A revision hit also expands its
asset in the tree, so the two views agree about where you are.

The magnifier beside `＋ NEW` is the same search — placed next to the tree it
searches, rather than in the top bar where it would be one more unexplained
icon.

---

## Round 15 — Tier 1 of the model-review plan

Two model reviews said the same thing: *I worked blind.* Round 15 is the six
hygiene items that followed the self-check kit.

### Precedence, stated once, with the substitutions pre-computed

Both reviews reported the same problem independently: the brief names colours
the lock forbids, so the model has to decide what to do and then confess. Every
prompt now carries:

```
PRECEDENCE - which rule wins when two disagree
  1. The STYLE LOCK beats everything. It is the project, not a suggestion.
  2. THE BRIEF beats the examples and your own taste.
  3. Where the brief names a colour the lock does not allow, use the nearest
     locked colour. The substitutions are worked out for you below.

  COLOUR SUBSTITUTIONS - the brief asked for these; use the right column
    #C87A45  ->  #C79A4B   (close)
    #32E6FF  ->  #1CE8FF   (very close)
```

Every hex in the brief and in the current source is matched against the locked
palette and mapped to its nearest legal neighbour. The judgment call is gone.

### Standing rules scoped by track

`symmetry none` on a texture does not mean nothing — it reads as *do not make a
symmetrical tile*. The locked-dimensions clause now names only the controls
that apply to the track, the ALSO LOCKED sentence says "layer budget" on a
texture and "form rules" on a model, and the DETAIL note is written in each
track's own terms ("readable surface at 16x16" rather than "clear silhouette").

### Several assets in one reply

Intake has split multi-document pastes for two rounds; the contract still said
"ONE fenced block". It now says the truth: one document per fence, as many
fences as you like, three fences means three assets — or three takes on one if
they share a name.

### A `deviations:` line

A model can now declare a substitution without breaking the four-line plan
rule: one line after the fence, saying what changed and why.

### Known behaviour, measured rather than guessed

A per-track block of the things models kept getting wrong, every one checked
against the compiler or measured by compiling a test document. The full write-up
is `GRAMMAR_NOTES.md`; the headline is that **`noise`, `veins`, `bevel`,
`outline` and `border` do not tile**, which is why textures looked muddy and
had harsh borders, while `brick`, `checker`, `stripes`, `scatter`, `gradient`
and `dither` do. Measured: a `noise` tile's wrap-around step is 47 against an
interior maximum of 28; `bevel` is 281 against 144.

### Three reference models

`examples/reference/` — a humanoid with thigh→shin→foot so a kneel actually
bends, a quadruped with four kneed legs and an opposed-diagonal walk, and a
machine with a slewing turret and a luffing boom. All three pass `dbcheck` with
zero failures and zero warnings, and the folder's README states the five rules
they follow.

### A real export bug, found and fixed without touching designbridge

glTF composes a child node's transform on top of its parent's, but the exporter
writes each bone's pivot verbatim as the node translation — so **every nested
rig exported to `.glb` had its children displaced by the parent's pivot**. A
two-bone test put the arm at y=22 instead of y=12.

`.boxmodel.json` is absolute throughout and was always correct, so STRATA
itself was unaffected; the damage was to the Blender and preview path.

`fix_glb_child_pivots()` walks the node tree on the way out and rewrites each
child's translation as `translation - parent_translation`. Vertex data is
untouched, because the exporter already writes verts relative to their own
bone's pivot. Every `.glb` the Studio hands out is now correct, and
`designbridge.py` is still byte-identical.

---

## Round 16 — the STRUCTURE track

A fourth track: buildings made of textured blocks. `structurebridge.py` is a
separate compiler sitting beside designbridge and importing it for the PNG
writer and the software renderer. `designbridge.py` is untouched.

### The Core 12, as geometry rather than a table

Every form is defined by its half-spaces, and the mesher derives triangles from
that definition — so a `slope_45` is a real six-vertex wedge and a
`slope_corner` is a real corner, not a cube standing in for one. The 24 proper
cube rotations are generated rather than written out, and each form declares how
many of them are meaningful (a cube has 1, a column 3, a slope 12, a corner 24).

An orientation outside a form's range is an error, and cladding on a face the
form cannot clad is an error — the two combinatorial holes the engine review
asked us to close, closed by the same table the engine reads.

### Volumes, not cells

The grammar had one hard requirement: a 24×12×24 ruin is 7,000 cells and no
model can write that. So it composes.

```
structure foundry_ruin size=(24,12,20) seed=7

material wall    soot_iron_plate      color=#3A3F45 strength=56
material floor   soot_basalt          color=#525659 strength=56
material pillar  brushed_brass        color=#C79A4B strength=30
material slag    molten_slag          color=#4E7D70 strength=12

room (2,0,2) (21,7,17) walls=wall floor=floor ceiling=none
door  south at=(10,2) width=4 height=5
window east at=(3,3) width=2 every=4

colonnade (4,1,4) to=(18,1,4) material=pillar form=column every=4 height=3
stairs (4,0,16) to=(8,4,16) material=wall facing=east

collapse roof amount=0.3 seed=7
rubble   amount=0.35 material=slag
damage   amount=0.5
```

Seventeen lines, 838 cells. `collapse`, `rubble` and `damage` are what make it
a ruin generator rather than a block editor: all three are seeded, so the same
document gives the same ruin every time and a new seed gives a sibling. The
example above is REAL grammar - copy it, compile it, it passes - and it shows
the two rules a ruin must respect: every material it names is declared above
it, and the base cells are strong enough for what stands on them
(`strength=` is part of the material line).

### What it reports

Status and cell count, the parse diagnostics, the checks, a histogram of forms
used, total mass in cell-equivalents, and **a top-down ASCII plan per floor** —
which is genuinely readable for architecture in a way it never is for a
creature. Plus a preview PNG and the four-angle contact sheet.

The standing check is provisional and says so: plain connectivity to the
ground, not the weighted BFS the engine will run. It still catches the thing
that matters — `collapse roof amount=0.55` left 114 cells floating, which would
have fallen the moment the ruin spawned.

### Output

`<name>.structure.json` carries the form table, the materials with the texture
each binds to, and every cell as the **engine's 64-bit packed record**:

```
bits  0..15 materialId   16..21 formId      22..26 orientation
bits 27..42 claddingMat  43..48 claddingMask  49..50 crackStage
```

Verified: 1,178 cells, every record inside 64 bits, unpacking back to the right
form and material.

### In the Studio

A fourth track card, a fifth button on the track switcher (`BUILD`), AUTO
detection from the `structure` keyword, intake routing, the viewport mesh with
**materials as the components** — click `wall` and every wall cell highlights —
and the structure exports in the revision zip.

### Two bugs caught while building it

**`#` is both the comment character and the hex prefix.** `color=#6E7378` was
being read as `color=` and every material came out colourless. A `#` now counts
as a comment only at the start of a line or after whitespace.

**The preview was unreadable.** STRATA's palette is soot and iron, which is
correct in the game and black in a 250px thumbnail, and three stages of damage
darkening took it the rest of the way. Damage now darkens by 6% a stage rather
than 18%, and the preview applies an exposure lift that keeps materials
distinguishable from one another — which is the only thing a preview is for.

## Round 17 — drag that actually drags, visible waits, JSON picking

**Drag and drop rewritten on pointer events.** The HTML5 version was wrong in a
way that read as right: `draggable="true"` was set, `dragstart` fired, and the
drop target's `dragover` even called `preventDefault()` — and the `drop` event
still never arrived. Chromium refuses a drop whose `dropEffect` disagrees with
`effectAllowed`, and the native drag also swallows the pointer stream it rides
on. The replacement is delegated from `document`, so it survives a re-render,
and it works the same under a finger as under a mouse. It carries assets,
folders and revisions, shows a ghost label of what you are holding, highlights
only legal targets, and still refuses a folder dropped into its own descendant.

**Assets take ctrl/shift-click.** Selecting assets used to require finding the
checklist button first, so multi-drag was impossible until you knew about a mode
you had not seen. Ctrl-click toggles, shift-click takes a range, and a plain
click sets the anchor the range runs from — the same gesture the revision rail
already had.

**Waiting is visible.** A top bar names what is running: `BUILDING STRUCTURE…`,
`ZIPPING 7 ASSETS…`, `PACKING REPOSITORY…`. Downloads go through `fetch` rather
than an `<a download>` click, so there is a real finish to report — and the
toast names the file and its size.

**Downloads are named.** `designbridge_selection_glb.zip` told you nothing and
the second one became `...(1).zip`. Now:
`STRATA-era2-foundry_12-assets_head_glb_20261128-0032.zip`.

**Pick by JSON.** Paste a list and get that set selected, or zipped and
downloaded. Entries match an asset's name or id case-insensitively, `*` is a
wildcard, `folder:PATH` takes a whole subtree and `track:structure` a whole
track. COPY JSON-PICK PROMPT hands the AI the shape *and your real asset names*,
so it cannot invent one. It sits with the set-once prompts, not beside the
per-asset prompt.

## Round 18 — one door to create, and animation that is no longer a label

**CREATE replaces three modals.** There were only ever two questions — *do I
have the AI's answer yet?* and *one or many?* — but they were spread across
START NEW ASSET (one, brief-first), BATCH (many) and INTAKE (paste output).
"I already have the output" was reachable only from an open asset's response
box, so turning five finished documents into five assets meant creating a
throwaway asset first. Both questions are now toggles on one modal behind the
`+` button, and all four combinations work. Paste source while DESCRIBE is
selected and it switches for you instead of creating one asset per line of
code. INTAKE keeps only its distinct job: adding versions to the open asset.

**The scrubber was a gimmick and now is not.** `designbridge.py` has always
compiled real keyframe animation and exported proper glTF channels — but the
viewport was never sent the keys, `animDuration` sat hardcoded at `0.5`, and
nothing read `animTime`. The payload now carries the clips; the per-bone groups
(which already had `parent` and `pivot`) are parented into a real rig, geometry
re-pivoted so a bone turns about its own joint and carries its children. The
clip name became a dropdown, the duration is the clip's own, and dragging the
scrubber poses the rig. Rotation is XYZ Euler degrees — the same convention
`_euler_quat` writes — so what you scrub is what the GLB ships.

**ANIMATE THIS REVISION.** Asking for geometry and clips in one answer makes the
model re-emit every box to add a wave: expensive, and it routinely damages a
mesh that was already approved. This asks for `animation` blocks *only*, handing
the AI the real bone names, parents and pivots, and merges what comes back into
the revision you already have. A clip name sent again replaces that clip; the
ones you leave out are kept. Tolerant of fenced blocks and chatter around them.

**Clip lists come from the brief.** A description ending `Animations: idle, run,
lunge_attack, hit, death` already said what it wants, so the clip field is
seeded from it — backticks, bullets and the trailing full stop included. The
line is matched mid-paragraph, which is where models actually put it.

**`window.__studio`** is a small read-only view of the running viewport — clips,
duration, the bone tree with live rotations, and `seek(t)`. For debugging a rig
from the browser console.

## Round 19 — setup in groups, region palettes, clips in the prompt

**The setup panel was a wall and is now four lines.** Eight unrelated cards sat
in one flat scroll — the AI briefing directly above the colour palette directly
above the block allow-list — so finding anything meant reading all of it. The
cards were fine; what was missing was any statement of what each one governs.
They are now collected by exactly that, and collapse:

| group | governs | cards |
|---|---|---|
| THE AI | set once per chat | SET UP THE AI |
| ART DIRECTION | the whole project | REGION PALETTES, STYLE LOCK, STYLE SPEC, SHAPE CONTROLS |
| THIS ASSET | switchable per asset | TRACK, BLOCKS ALLOWED |
| LIBRARY & BULK | reusable parts, picking by name | REUSE LIBRARY, PICK BY JSON |

Grouping moves the existing cards at runtime rather than rewriting the markup,
so every control keeps its id, its listeners and its render function. A group
whose cards are all hidden for the current track hides itself. Open/closed is
remembered.

**REGION PALETTES.** A project is not one palette — the briefs name regions
(Overgrown Shelf, Ashen Foundry Basin), each with its own colours off the same
locked style. A region is a named style text; the active one is layered onto the
Style Lock, so it overrides without restating the whole style. Regions are
workspace-wide, like the lock they branch off.

The point of it: a brief that says ``oxidized_copper`` (`#4E7D70`) is naming a
palette entry, but the grammar only accepts hex, so the model had to carry the
mapping in prose and drifted a shade at a time. Named colours now reach the
prompt as an explicit table:

```
THE PALETTE - these names are how the brief refers to each colour.
Write the HEX in `color=`; the grammar does not accept the names.
  shadow           #22252A
  oxidized_copper  #4E7D70
Use no colour outside this list.
```

The name is read as the identifier immediately before the hex, with any
punctuation between, so `` `shadow` (`#22252A`) ``, `shadow: #22252A` and
`shadow = #22252A` all parse — and a bare list of hexes yields no names rather
than nonsense ones. All twelve entries from the mob briefs were verified.

**ANIM, beside the other prompt options.** Asks for clips in the same answer as
the geometry, for a new asset that has no approved mesh yet. Clip names come
from the brief; keys and clips are capped by complexity (level 1: 2 clips of 3
keys; level 3: 5 of 5) because asking for a key per frame is the commonest
animation mistake. Only the model track gets it. For a mesh already approved,
ANIMATE THIS REVISION remains the cheaper path — it does not re-send the boxes.

**askText takes multiline.** A region body is many lines and a name is one; same
dialog either way, so there is still only one way to be asked for text.

## Round 20 — one PROMPTS panel, and a guide for writing briefs

**The prompts were in five places.** The briefing and self-check in SETUP, PICK
BY JSON in another SETUP group, BULK RENAME inside the rename modal, the asset
prompt in BUILD step 2, and the clips prompt inside the animate modal. "Where is
the prompt?" was the correct reaction. There is now a **PROMPTS** tab listing all
seven in the order you use them, each marked SET ONCE or PER ASSET, each with
COPY and READ (expands in place, so you can check a prompt without pasting it
somewhere to look at it). The two that depend on what is open — the asset prompt
and the clips prompt — are listed with TAKE ME THERE rather than copied blind,
because a clips prompt has to know the rig.

**COPY BOTH SETUP PROMPTS** puts the briefing and the brief guide on the
clipboard as one paste, in order, for the top of a new AI chat.

**HOW TO WRITE BRIEFS is new** — the guide that was missing. Silhouette first,
one scale number, masses and the joints they turn about, materials by palette
name (never hex in a brief), one readable detail, facing, and the `Animations:`
line last. Plus what to leave out (lore, counts you don't mean, two assets in one
brief), the shape budget to write against, the one-per-line batch form, and the
note that briefs are unnecessary if the documents already exist. Everything in it
is behaviour the Studio actually parses, so it stays in step with the app.

**Bug found while writing it:** the briefing still said "THE THREE KINDS OF
ASSET" and never mentioned `structure`, months after the building track shipped —
so any AI set up with it had no idea the track existed, and was never told that
a prop document starts with `design` rather than `prop`. Both fixed.

## Round 21 — the prompts now have a way back

**A prompt you send out has an answer that comes back, and half of them had
nowhere to put it.** PROMPTS listed every prompt and let you copy it, then
dead-ended: you copied PICK BY JSON, got JSON from the AI, and the box that
accepts it was a button on a card inside the LIBRARY & BULK group in SETUP —
collapsed by default. There was no way to get from the prompt to its own reply.

Every prompt with a return path now carries a green paste button beside COPY,
named for what it takes:

| prompt | → | takes you to |
|---|---|---|
| HOW TO WRITE BRIEFS | PASTE THE BRIEFS | CREATE, in describe + batch |
| THE ASSET PROMPT | PASTE THE DOCUMENT | BUILD, focused on the response box |
| ANIMATE THIS REVISION | PASTE THE CLIPS | the animate modal |
| PICK BY JSON | PASTE THE JSON | the JSON pick box |
| BULK RENAME JSON | PASTE THE JSON | the rename box |

THE BRIEFING and SELF-CHECK SETUP have no button, because nothing comes back
from them.

LIBRARY & BULK also opens by default now, so the card is not hidden either way.
An existing install keeps whatever you last left open — the setting is yours,
not a default — so the PROMPTS door is the reliable one.

Also removed a wasted request: THE BRIEFING was fetching the brief guide and
throwing the result away before fetching the briefing.

## Round 22 — lighting

**Default is unchanged on purpose.** Studio lighting shows an asset as clearly
as possible in its own colours, with no light physics. That is the right mode
for designing a shape, and it stays the default.

**LIT mode** (toolbar, or `L`) answers a different question — will this build be
lit in the game — and that has a numeric answer a renderer alone cannot give.
So it does both: real GPU point lights at the emitters for the look, and the
compiler's propagated 0–15 grid written into vertex colours for the truth. A
cell at level 0 renders black however close a point light happens to be, so what
you see is what the engine will compute. Turning it off restores the flat
colours exactly.

**The light model is the game's, not the renderer's.** One cell is one block is
one metre is 16 voxels. Light runs 0–15 and loses exactly one level per block —
no inverse-square, no colour bleed — so `light=14` means "lights 14 blocks of
open air". Occlusion needs no new table: a form already declares its fluid mode
and its mass in the Core 12 contract, so a grate passes light, a quarter plate
passes light, and anything half-filled or more stops it. Light does not bend
around corners, which is why an interior needs an emitter inside it.

    material lamp glowstone color=#FFD9A0 light=14

`light=` is new on `material`, defaults to 0, and is range-checked. It is packed
into **bits 51–54** of the cell record — free bits above `crackStage`, 4 bits for
the same 0–15 scale — so the engine reads a cell's emission with no side table
and the locked Core 12 layout in bits 0–50 is untouched.

**"Is it lit enough" is now a measurement.** A standable cell — empty, solid
below, headroom above — at or below level 7 counts as dark, and both the compiler
report and the LIT HUD state it:

    1 emitter(s), brightest level 14
    484 cell(s) receive light
    40 of 121 standable cells at or below level 7 (33% dark)
    darkest standable cell is level 4

**LIGHTING & UNITS** is a new prompt in the shelf: the real measurements, the
0–15 scale, what blocks light, and how to choose a brightness from the distance
you want covered (with a table from `light=15` down to `light=4`). It also says
plainly what not to write — no lightmaps, no lumens, no falloff curves.

### Round 22 addendum — you can see what is inside a folder

**Nesting was a 10px margin and nothing else**, so an asset inside a folder
looked identical to one outside it. Depth is now structural: the children of an
open folder live in a container with a guide rail down its left edge, each level
adding 21px, and a nested card draws a short elbow to the rail it belongs to. A
root asset sits at x=1; one three folders deep sits at x=64, with a rail per
level. The indent lives in the page's own stylesheet rather than in utility
classes, because the whole point of the change is that it must be visible.

**Finding something now shows you where it is.** `revealAsset` opens every
collapsed folder above an asset, scrolls it into view if it was off screen, and
flashes its outline. Opening an asset reveals it; a search hit always flashes,
even when it was already the open asset, because being shown the location was
the point of searching. Verified against an asset three levels down with its
grandparent collapsed.

## Round 23 — a texture is not always a block

Three findings before any of this was built, all measured rather than assumed:

- **A texture could only ever be a block face.** The only place anything bound a
  texture was the structure track's `material <alias> <texture>`.
- **The model and prop grammars have no texture binding at all.** Model
  statements are `model / bone / box / animation / key`; prop statements are
  `design` plus profiles and sweeps. Both carry `color=#hex` and nothing else.
- **No UVs are exported.** No `TEXCOORD`, no `baseColorTexture`, no
  `KHR_materials` anywhere in the exporter. So even a bound texture had nothing
  to map with. The viewport sampled a texture image in exactly one place: the
  texture track's own flat preview plane.

So it is built in three layers, none of which touch `designbridge.py`.

**Layer 1 — THIS TEXTURE IS FOR.** A texture declares its target, and the target
decides what *correct* means. A block face must tile in both axes; a prop wrap
tiles around the axis (or along the sweep) and is free in the other; a model
panel never repeats. This has teeth because of what `GRAMMAR_NOTES.md` measured:
`noise`, `veins`, `bevel`, `outline` and `border` do **not** wrap across a tile
edge, while `brick` does. So those layers are bugs on a block and exactly right
on a model panel — and the prompt now says which, per target.

**Layer 2 — MATERIAL SLOTS, keyed on colour.** This is the answer to "which part
of a model?". Every box and solid already carries `color=#hex`, and the region
palette already names it, so **the colour is the material slot**. A model has
many boxes but few distinct colours; a prop is one solid with one to three; a
structure already worked this way with its `material` aliases. Bind a texture to
a colour and every part made of that stuff is textured — no new grammar, no slot
per box. The prompt lists the slots and which already carry a texture.

**Layer 3 — seeing it, without touching the compiler.** There are no UVs, so the
viewport generates them: per triangle, the dominant axis picks the projection
plane and the other two world coordinates become u and v, one tile per block —
16 voxels on a model, one cell on a structure. Exact for axis-aligned voxel
faces, a reasonable projection on a swept solid.

A bone turned out to be the wrong unit for this: one bone can hold boxes of
several colours, and the payload's bone groups carry no colour at all. So
triangles are bucketed by their own vertex colour and the mesh gets one geometry
group and material per bucket. Unbinding restores the flat mesh exactly.

The binding ships as `materials.json` beside the geometry in every export, since
it can live neither in the document nor in a UV-less GLB.

## Round 24 — the building section gets its controls

The structure track had the data and almost none of the controls, and one of
them was a real bug rather than a missing feature.

**The texture name was being thrown away.** `material wall soot_iron_plate
color=#3A3F45` names a texture, the compiler parses it — and the mesh payload
dropped it. So the viewport could only ever show the colour, and a building with
every texture declared still rendered as flat paint with nothing saying so. The
payload now carries each material's texture, its light level and its cell count,
and the server resolves every declared texture against the workspace so the UI
can distinguish three states that used to look identical:

    wall   361  textured · soot_iron_plate
    floor  169  MISSING: foundry_grate          <- names a texture that does not exist
    lamp     1  colour only — no texture named

**BUILD panel**, on the viewport rather than buried in a settings tab:

- **Blocks used** — every form with its count, from the compiled build.
- **Materials** — colour swatch, cell count, texture state, and the light level
  of any emitter.
- **EXTERIOR / INTERIOR** plus a **CUT** slider. Cutting drops every triangle
  above the level rather than using a clip plane, so the interior reads as solid
  geometry from any angle instead of as a hollow shell. INTERIOR opens it at
  roughly head height.
- **LIGHT ON/OFF** and **LEVELS**, which paints the propagated 0–15 light level
  straight onto the geometry — dark blue at 0 through pale yellow at 15 — so
  "where is it dark" is something you look at rather than infer.

A structure's textures come from its own document, so they are applied from the
`material` lines with one tile per cell; the model/prop slot pass is skipped for
structures entirely, since it would strip them.

**Bug found while testing:** `loadSlotTexture` returned nothing on a cache hit,
so the second application of any texture set `material.map` to `undefined`. Every
re-render — a cut, a light toggle — silently stripped all textures. Returning the
cached texture fixes it.

## Round 25 — the model is asked what it wants to build with

The app used to pick the block list and simply hand it over, so the model had no
say in what it was given and no reason to think about it. That is how a building
ends up naming four textures that are not in the workspace — the one that was
rendering as flat paint in round 24.

**PLAN THE BLOCKS** is a round trip that happens before any geometry:

1. **The ask** names all twelve forms with the facts that decide whether you want
   one — valid orientations, support rule, how much of a cell it fills, and
   whether light passes — read out of the form table rather than from memory:

       cube           1 orientations   STD       fills 1.0   blocks light   - the default solid block
       stair         12 orientations   STD       fills 0.75  blocks light   - a step - the only form that climbs
       column         6 orientations   COLUMN    fills 0.46  light passes   - a central post - load bearing

   It also lists the textures that actually exist, the region palette as a
   name → hex table, the brief, and the json shape to answer in. It opens with
   *"do not write the building yet"*.

2. **The answer is locked in.** The forms become the project's form allow-list
   (which the compiler already enforces) and the materials are stored. Anything
   outside the twelve is dropped and named; any texture that does not exist is
   reported so you can make it before building rather than discovering flat paint
   afterwards.

3. **Every build prompt states it back**, which is what makes "use these blocks"
   true rather than hopeful:

       THE BLOCK PLAN YOU AGREED - build with exactly this
         forms: cube, slab_half, stair, girder
         material wall soot_iron_plate color=#22252A
         material lamp glowstone color=#FFD9A0 light=14
         material pipe copper_pipe_wrap color=#4E7D70   <- NOT IN THE WORKSPACE YET
         Declare these material lines verbatim at the top of the document.
         Do not rename an alias, add a material or use a form outside the list.

It is step 5 in PROMPTS, with the same COPY / PASTE THE PLAN pair as every other
prompt that has an answer coming back. The reader is tolerant of a fenced block
with chatter either side.

## Round 26 — projects, at last

This was outstanding for many rounds and it is the thing the rest depended on.

**A project is a top-level folder treated as a repository.** Every asset under
its root belongs to it. The `projects` table in the database is assets and
predates this, so the container is `workspaces` internally and "project"
everywhere a person reads it.

**The selector is in the top bar, beside the brand** — where IntelliJ and PyCharm
put it — not crammed into a sidebar card. It shows which project you are in and
how many assets it holds. Clicking it switches project, creates one from a
folder, renames, forgets (the folder and its contents are untouched), or opens
the history.

**The tree is scoped to the project you are in**, the way an IDE shows one
project's files: everything under its root and nothing else. Measured: 46 cards
across the whole workspace, 2 in `Foundry Era`. "All projects" restores the full
tree, which is what the sidebar always used to do.

**PROJECT HISTORY is the whole repository, not one asset.** Every revision so far
was only visible from inside the asset that owned it, so there was no way to ask
what the project gained this week. The feed is one line per revision across every
asset under the root, newest first, grouped by day, marked ADDED or REVISED, and
clicking a line opens that asset:

    2026-11-27 · 1
      ADDED  soot_wall_panel        v1  PASS   Starter auto — brief: a dented steel barrel
    2026-11-26 · 1
      ADDED  foundry_valve_cluster  v1  PASS   Oxidised iron plate with amber pitting

It opens as its own overlay rather than another panel in a side rail.

## Round 27 — scoped locks, and batches that stay together

**A style lock now has a SCOPE.** It was one global string, so a workspace
holding two art directions could only ever have one of them. The card gained a
selector — **ALL / THIS PROJECT / THIS FOLDER** — with a dot on each scope that
already holds a lock, and a line saying which ones reach the open asset:

    Sent with this asset: every project + project Foundry Era

Locks that cover an asset layer general to specific, the same inheritance the
region palettes use, so a project adds to the house style without restating it.
A `dir:ZD/inner` lock correctly does not reach an asset sitting in `ZD`. The ALL
scope is still the old global setting, so an existing workspace keeps working.

**A batch stays together.** Everything pasted in one go used to scatter into
whatever folder happened to be selected, mixed in with work from days ago. CREATE
now offers *"Keep this batch together in its own dated folder"* (on by default,
and only shown in BATCH mode), which puts the import in
`<chosen folder>/batch_2026-11-28_2141_mob-pack` and tags every asset with the
group, so the import is a thing you can point at afterwards.

**And the prompts come back in one copy.** A batch of briefs left you with N
assets each needing its own prompt, fetched by clicking through the list — the
slow part of the whole flow, and the thing that was missing. After a brief batch
the Studio offers to copy all of them at once, each under a header naming its
asset:

    ======================================================================
    ASSET 2 OF 3:  grp_two   [model]
    ======================================================================

Measured: three briefs in, three prompts out, 37,010 characters in one clipboard.

## Round 28 — block shapes, a palette sheet, real darkness, and a scale bug

**The briefing was teaching the wrong scale.** It said *"a 32-unit-tall model is
a 32-block-tall character"*. 16 voxels is one metre, so 32 units is 2 m. Every
agent set up with that briefing had the world a factor of sixteen out. Replaced
with a THE SCALE section: 16 voxels = 1 m = 1 block, a 2.2 m boss is 35 units, a
1/8 m step is 2 units.

**The briefing now lists what the Studio can do**, so an agent can take the
initiative instead of waiting to be told: PLAN THE BLOCKS, ANIMATE A REVISION,
PICK BY JSON, BULK RENAME, BLOCK SHAPE MODE, REGION PALETTES, MATERIAL SLOTS,
TEXTURE TARGETS, LIGHT, SELF-CHECK — each with one line on when to ask for it,
and an instruction not to invent a json shape but to ask for the prompt that
defines it.

**BLOCK SHAPE MODE.** A custom non-cube block — a stair, a thin rail, a pipe
with flanges — is a model in a one-block envelope on the 1/8 m grid. Since 16
voxels is a metre, the envelope is 0..16 and the grid step is 2, so this needed
no new compiler and no grammar change: a different contract in the prompt, a
validator, and an exporter.

The validator names exactly what is wrong:

    stair: to.x=21 is outside the 0..16 block envelope
    stair: to.z=7 is off the 1/8 m grid (use a multiple of 2)
    2 bones - a block shape uses one, since nothing moves

and the asset exports `shape.json` carrying both fractions of a block and 1/8
steps for the shape mesher and collision `worldBoxes`.

The prompt also states how size and texture interact, which was the other half
of the request: the texture is laid on at a fixed density, one tile per block,
rather than stretched to fit. A half-height slab shows the bottom half of the
tile and a thin rail a narrow strip, so the grain stays the same size whatever
the box — and the model is told never to compensate for that in the geometry.

**PROJECT PALETTE**, off the project chip: one sheet answering what a project is
built out of — block types with cell counts and which assets use them, materials
with their texture or a `colour only` warning, textures with their target and
what they are used on (or `unused`), and every custom block shape with its box
count and whether it fits. Clicking anything opens that asset.

**Darkness is dark now.** The studio lights were dimmed to 6% in LIT mode and
the vertex floor was also 6%, so a cell at light level 0 read as dim grey rather
than as unlit. Both are 1.5%: enough to make out a silhouette, far too little to
read detail by.

## Round 29 — the bottom of the screen exists

Everything about *what you are looking at* had accumulated on the right rail,
next to everything about *what you are making*. Those are different questions,
and the viewport controls now live along the bottom of the stage in their own
band: zone picker, cut slider, LIGHT, LEVELS, and a sun you can move.

**Interior zones.** `zone "upper gallery" (4,8,4) (20,14,20) kind=interior
level=2` in the structure source, with `Doc.zones`, a ZONES section in the
report that nudges when a building declares none, and a round trip — `ADD
INTERIOR ZONES` is step 6 in PROMPTS, the AI answers with zone lines, and
`merge_zones` replaces by name the way the animation merge does. Picking one
zone on `foundry_hall` dropped the drawn geometry from 86,400 position floats
to 39,258, which is what makes stepping inside a building possible at all.

**A movable sun.** Azimuth, elevation and a sky dial. Measured: intensity
1.966 at elevation 55 in day, **0 below the horizon** — the sun does not light
the building from underneath — and 0.197 at sky 10, which is night.

### The stage bar was cramped into the dock, twice

First version used Tailwind's `absolute bottom-3`, which the test harness stubs
out, so the bar reported `position: static` and I could not tell whether it was
anchored. Moving the positioning into the page's own stylesheet fixed that —
the same blind spot as the folder indent in round 22, and the second time
load-bearing layout has had to come off utility classes.

The worse one was only visible once the geometry could be read: the bar had
been nested **inside the camera-disc group, inside the dock pill**. It was
technically at the bottom of the screen and still crammed in among other
controls. It is now its own band, 92px above the floor, centred, and outside
the dock entirely — verified by measurement rather than by looking at markup.

## Round 30 — your own textures, on models too

Every texture in the studio had to be authored in the texture DSL. That is the
right tool for a block face you want to stay consistent and the wrong one when
the artist already has the PNG.

An imported texture is stored as bytes and listed beside the authored ones, so
it reaches a model's material slots and a building's `material` line through
the paths that already existed. **No grammar changed**, because the binding
never lived in the document — which is precisely why a model can wear one.

**TEXTURE LIBRARY** is a sheet, not another card on a rail. Drop PNGs on it or
paste them; the file name becomes the binding name (`My Hand Painted
Brick!.png` → `My_Hand_Painted_Brick`). Then pick one of the model's colours
and click the picture. Binding used to be a dropdown of names, which meant
choosing a texture without seeing it.

- Re-importing the same name replaces the bytes everywhere it is already bound.
- A non-square or non-power-of-two file is accepted and *says* it will not tile
  on a block face, because it is still fine on a model panel.
- Non-PNG files in a multi-select are named in the report rather than dropped
  silently.
- Deleting an import makes anything bound to it report `missing`, which is
  honest, instead of quietly losing its surface.
- `foundry_hall` named three textures that did not exist. Importing
  `stone_block.png` and `timber_plank.png` flipped two of them from `missing`
  to `ok`, sourced from the imported files.

### A bug this uncovered: textures were being stripped on every refresh

`applySlotTextures` set the map correctly — the trace said `mats:1, mapped:1`
— and a later probe found `maps:0`. `applyStructureTextures` was traversing
**every** mesh with no kind guard. On a model it found no matching group for
the part, took the "no texture here" branch, and nulled the map that the
material slots had just set. Binding appeared to work and then silently undid
itself on the next re-render.

This was not specific to imported textures; it stripped authored slot bindings
too, and had been doing so since slots existed. The guard is the mirror of the
structure check already inside `applySlotTextures`. Verified mapped and
**still mapped** at 1.5s, 3s and 5s, through a re-render, on both a model
(`/api/imported/…`, tile 16) and a building (tile 1).

Two harness gaps closed on the way: the stub's `TextureLoader` called `onLoad`
with no argument where real THREE passes the texture, and the `textured` probe
reported one `hasMap` boolean — it now reports groups, material count, mapped
count and the actual map URLs, which is what made the stripping visible.

## Round 31 — the view controls move to the rail, and the light becomes visible

The bottom band was the wrong place after all. It sat over the 2D blueprints,
and the block counts collided with it. These are per-asset controls, so they
belong beside the asset: **VIEW** is now a pod in the left rail, under the
revisions, and it folds away because it is something you set and then stop
looking at. The fold state is re-asserted from `renderStageBar` rather than
only at wire time — saved settings arrive after the controls are wired, so a
collapsed pod used to come back expanded on reload.

**Split by what the asset actually is.** Only a building has an inside, so the
zone picker, the cut slider, LIGHT and LEVELS appear for structures alone. The
sun is shading, not architecture, so **every** 3D kind gets it — a model and a
prop can be turned in the light like anything else. A texture has no 3D view
at all and the pod hides entirely, instead of inheriting the last asset's.

**You can see where the light is.** A ball with a soft halo sits at the sun's
position with a short shaft pointing back toward the subject, so direction
reads at a glance rather than being inferred from shadows. It is drawn unlit,
marked `userData.helper`, and sits outside the asset — viewport furniture, not
geometry. Below the horizon it dims and drops under the floor, because at that
point the sun is not lighting anything. `SOURCE` turns it off.

Verified by measurement: azimuth 0° puts the marker at `[79, -14, 0]`, 90° at
`[0, -14, 79]`, 180° at `[-79, -14, 0]` — it tracks the dial, rather than the
dial merely changing a number.

### The bug the marker exposed

`applySun` returned early when the sun was off — setting both intensities to
zero and leaving before the marker was touched. So switching the sun off left
a glowing ball hanging in the scene, pointing at a light that was no longer
on, and dragging the direction dial while off moved nothing. The marker is now
updated on the way out of that branch too.

Three stub gaps closed to make the marker testable at all: `SphereGeometry`
(carrying `parameters.radius`, which is how the ball is told from its halo),
`MeshBasicMaterial`, and `Line`.

## Round 32 — borders, the mapping prompt, and a scan for block shapes

**BORDERS.** Every mesh has always carried an `EdgesGeometry` outline at 15%
opacity, with no way to turn it off. On a building that is one outline per
cell, which reads as graph paper; on a model it is often the only thing
separating two boxes of the same colour. So it is a toggle in the VIEW pod,
remembered between sessions.

**MAP TEXTURES TO A MODEL.** A building writes `material wall stone_block`
into its own source, so its mapping merges as text. A model has no texture
binding in its grammar at all — the colour *is* the slot, and the binding
lives beside the asset — so there was no line to write and no prompt to ask
for. The mapping now comes back as JSON instead: the prompt hands over the
model's own colours (with where each is used and what it is currently bound
to) and the textures that may legally go on them, and the reply is
`{"bind": {"#9AA0AC": "rust_plate", "#C8CCD4": null}}`. Same round trip as
zones and animations, different carrier — because the binding was never in
the document.

It is reachable from the PROMPTS shelf and from an `ASK AI TO MAP` button in
the texture library, which is the moment you actually want it: the colours and
the textures are both already on screen.

The reply is validated rather than trusted. A colour that is not in the asset
is skipped by name, a texture that does not exist leaves the colour flat, a
texture declared for another surface is bound with a warning, and `null` means
*stay a flat colour* — because a tiled image on a two-voxel indicator reads as
noise, and the prompt says so.

The paste door now runs that same validation as a **dry run while the reply is
being pasted**. The dialog lists every asset, the colour under it, and the
texture it is about to receive — or the reason it will be skipped — before
`APPLY` is pressed. The parser accepts the documented multi-asset shape,
`{"assets": {"name": {...}}}` and a bare `{"asset_name": {"#hex": "texture"}}`,
because all three carry the same information.

For several assets, one reply carries one `bind` per asset:

    {"format":"strata.slotmap.v2","assets":[
      {"asset":"moss_stalker","bind":{"#9AA0AC":"rust_plate","#C8CCD4":null}},
      {"asset":"slag_hound","bind":{"#6E7378":"rust_plate"}}]}

Each `bind` holds only the colours of its own asset; a colour from another
asset is skipped and named in the preview rather than applied to the wrong
model.

**WHICH ASSETS ARE BLOCK SHAPES.** Block shape mode is a per-asset switch, and
deciding which of thirty models deserve it is exactly the judgement nobody
wants to make by hand. The prompt lists every model with its **measured**
extent and asks for JSON. Anything bigger than one block is refused on apply
with its measurements, so a model named `bad_stair` at 21×16×16 cannot be
switched on by an AI that went by the name.

### Size is not placement

The first version of the scan reported almost every asset as too big, because
it tested whether the model sat inside the `0..16` envelope. Most models are
authored centred on the origin, so a 4×6×4 bat spans −2..2 and failed — which
would have had the AI marking everything false for the wrong reason.

Those are two different facts. Whether the *shape* fits one block is its
extent; whether it is *already* inside the envelope is where it was placed,
and that is fixed with an offset. The scan now reports both, and the prompt
says plainly that needing an offset is a correction rather than a
disqualification. Models with no boxes at all are dropped from the list, since
there is no shape to judge.

### The bug the borders toggle exposed

`applyZone` and `applyBuildCut` rewrite the mesh positions to drop triangles,
but nothing rebuilt the outlines. Slicing a building left a ghost wireframe of
the *whole* structure hanging around the part you had kept — most visible
precisely when you are trying to look inside. Edges are now regenerated from
the geometry as it stands, after those passes run, and only when the triangle
count has actually moved so a re-render does not pay for `EdgesGeometry` twice.

## Round 33 — a batch is three steps, and nothing is created until it compiles

Describing six mobs used to create six empty assets on the spot, each of which
then had to be opened to find its own prompt. That is backwards. An asset with
no document is not worth filing, and the prompt is the only thing you actually
want at that moment.

CREATE now stages the describe path, and the dialog never closes in between:

1. **DESCRIBE THEM** — one line each. `name: description` names it.
2. **COPY THE PROMPTS** — every item listed with its track, and one copy
   holding all of their prompts, each under its own `ASSET n OF m` header.
   **Nothing has been created at this point.**
3. **PASTE THE ANSWER** — in the same dialog. Documents are matched to items
   by name and the match is shown live, item by item, before you commit.

Only the last step writes anything, and what it writes is finished: assets
whose first revision is the compiled document. The items live in the browser
until then, so abandoning a batch halfway leaves nothing behind.

**The track is per item, because it changes the prompt completely.** A texture
is asked for in layers, a structure in cells, a model in boxes and bones, a
prop as a swept profile. One track for a mixed batch makes most of the prompts
wrong. Each line's track is guessed from its own words — `tileable` reads as a
texture, `two-storey building` as a structure, `revolved valve` as a prop — and
is a dropdown per row when the guess is wrong. Verified with one four-line
batch that produced one of each, four correct prompts, and four compiling
assets.

The brief typed in step 1 now survives the round trip as the revision's note.
It used to be replaced by `Intake 3 of 4`, which records the mechanics of the
import and nothing about what was asked for.

The old behaviour is kept deliberately, as a link in step 3: *file them as
briefs, with no documents yet*. Reserving names before the answers exist is
reasonable — it just should not be what happens by default.

### A latent bug this surfaced

`_insert_project` checked whether an id was free in `projects`, but a project
also owns a row in `branches`. A branch row left behind by a half-deleted
asset made every later attempt at that name fail with a raw
`UNIQUE constraint failed: branches.project_id` straight from SQLite — which
tells the operator nothing and cannot be cleared from the UI. The id is now
required to be free in both tables.

### And one about the test harness

Two of the four suites went green for the wrong reason. The slotmap
diagnostic called the endpoint but skipped the re-render the real door does,
so whether the texture arrived depended on leftover state from an earlier
suite; and the batch assertion checked `'Intake:' not in brief` against a
field the bootstrap does not expose at all, so an empty string passed it. A
check that cannot fail is worse than no check: both now exercise the real path
and read the real record.

## Rounds 34–35 — batch mappings, and the reason no textures showed up

### 34: one JSON for many assets

`strata.slotmap.v2` carries several assets in one reply:

    {"format":"strata.slotmap.v2","assets":[
      {"asset":"moss_stalker","bind":{"#9AA0AC":"rust_plate","#C8CCD4":null}},
      {"asset":"slag_hound","bind":{"#6E7378":"rust_plate"}}]}

Asking per asset meant one round trip per mob, and the answers drifted — the
same grey came back as rust on one and bare metal on the next, because nothing
held them side by side. Listed together, a colour appearing on more than one
asset is marked `SHARED` and the prompt asks for it to be bound the same way
everywhere unless there is a reason not to. The prompt's worked example is
built from the first two real assets, so "one `bind` per asset" is shown with
the actual names and colours rather than a generic placeholder.

The prompt scopes itself to whatever you are plainly working on: selected
assets, else the open one, else every model and prop in the project. One door
takes either shape — `{"bind": …}` or `{"assets": […]}` — because an operator
pasting the wrong one into the other is not an error worth refusing. The paste
dialog previews the parsed result before applying it: each asset, each colour,
and the texture or skip reason, so a reply that names the wrong asset or a
colour it does not own is visible before anything is written. A batch touches
assets that are not on screen, so what changed is listed afterwards rather
than left to be discovered one asset at a time.

### 35: it found no textures, and that was a default pretending to be a decision

The real complaint: the mapping UI detected none of the available textures.
It was filtering by the texture's declared target — and the default target is
`block`. So in a workspace where nobody had ever opened a texture and set
THIS TEXTURE IS FOR, **every** authored texture was hidden when mapping a
model, and the feature looked broken rather than empty. Measured here: 16
textures in the workspace, 5 offered for a model, 11 hidden on a guess the
studio made on the operator's behalf.

A default is not a declaration. Every texture is now offered, each marked with
whether it was drawn for this surface; a mismatched one binds with a note that
it may not tile cleanly, instead of being refused. The prompts say the same:
prefer a fitting texture, reach for another only when nothing better exists.

**Scope.** Where textures are searched is now yours to set — everywhere in the
workspace, or one folder and everything under it, listed with a count each.
The scope applies to the library grid, the slot dropdowns and both prompts
together.

**Pick the asset.** The library paints whichever model or prop you choose from
a picker covering the whole project, not only the one open in the viewport, so
mapping thirty mobs no longer means opening thirty assets.

### The bug underneath that

`bindSlot` took no asset: it always wrote to whatever was open. With a picker
in front of it, clicking a texture for `bad_stair` wrote
`#6E7378 → soot_iron_plate` onto `grp_one` — **a colour `grp_one` does not
even have** — and reported success. It now takes the asset explicitly and only
touches viewport state when the painted asset is the open one.

That edit had been written once already and lost: a batch of four edits threw
on its last assertion and wrote nothing, so three good changes silently went
with it. The surviving symptom was a toast saying TEXTURE BOUND while the
database recorded it against the wrong asset. Worth remembering that a failed
edit batch is not a no-op — it is a partial intention with no record.

---

## Round 36 — motion & vfx: the combat layer

The model track had keyframe animation from the start: bones, pivots, rot and
pos keys, exported as real glTF channels. But a *game* needs more than bones
that move — an attack is timing. The moment damage goes active, the wind-up
tell that says dodge now, the spark where the sword lands, the shake when the
boss hits the ground. None of that had a place in the language.

This round gives it one, holding the line the whole tool is built on: the AI
writes *intent*, the compiler builds the thing.

**Scale keys.** `key body t=0.35 scale=(1,0.85,1)` — a multiplier, 1 is rest,
applied about the bone's pivot so children ride it. Squash on impact, stretch
on anticipation, deflate on death. Exported as real glTF `scale` channels.

**Eases.** `ease=` on any key shapes the segment it starts: `in_back` overshoots
backwards first (free anticipation), `out` is the snap of a strike, `bounce`
is a settle. The viewport evaluates the curves directly; the GLB export *bakes*
eased segments into dense linear sub-keys (~30/s, capped) — because LINEAR is
the only interpolation every glTF consumer honours, and the curve you wrote
should survive the trip into any engine.

**Events — the Unity-events / Unreal-notifies idea.** `event hit "impact"
t=0.36 bone=sword` is a marker on the clip that fires when the playhead
crosses it. Nine types, each meaning something to gameplay: `hit` (damage
window), `window` (cancel/invuln/parry), `telegraph` (the boss wind-up tell),
`fx`, `sfx` (a named sound cue), `camera` (shake, with strength), `footstep`,
`projectile` (spawn point + direction), and `message` for anything else. The
viewport shows every event as a coloured diamond on the scrubber — click to
seek — fires them during playback, and keeps a log so you can *see* that the
hit frame fired, not just trust it.

**Fx — eleven particle archetypes.** `fx hit_spark spark color=#ffd34d
count=16` describes an effect by intent; the kinds are `spark burst ring
flash smoke trail muzzle beam projectile aura debris`, each with sane defaults
so a bare `fx x spark` still looks right. A new engine (52-vfx.js) renders
them on the stage: one pooled particle system with a small additive shader,
a recipe per kind, camera shake for `camera` events, and synthesized WebAudio
blips for `sfx` events — no audio files, the blips exist so *timing* is
checkable by ear. Two dock toggles (FX, CUES) control both.

**Where it all lands.**
- **GLB** — scale channels, eased curves baked, events + the fx they use in
  `animations[].extras.designbridge`.
- **`.boxmodel.json`** — scale/ease on keys, `events` per clip, `fx` block.
- **`_cues.json` — new.** The standalone cue sheet: every event on every clip
  with its time and params, for FMOD/Wwise and gameplay code. There is a
  **CUES** export key in the dock, and the ZIP bundle carries it too.
- **The report** — EVENTS lines per clip, and when `hit` events exist, the
  attack anatomy a combat designer argues about: `windup 0→0.36s → active
  until 0.36s → recover to 0.75s`.
- **The animate round trip** — the clips-only door now accepts events inside
  the blocks and standalone `fx` lines; a resent fx replaces the old one, the
  same way a resent clip does. The brief teaches the whole combat syntax and
  lists the fx the rig already has. The plan `animate` op covers it, and MCP
  gains `animate_prompt` / `animate_apply`.

**Validation grew teeth.** Unknown ease, unknown event type, unknown fx kind,
an event pointing at a bone that isn't there — each is an error with a
suggestion. An fx nothing fires is a warning. And the extreme-pose check from
the roadmap landed: a bone rotating more than 200° in one segment reads as a
spin, so the compiler says so.

**Combat chips.** The ANIMATE modal has one-tap clip sets — ATTACKS, BOSS,
REACT, CAST, SHOOT, DEATH — because remembering the vocabulary should not be
the hard part of choreographing a fight.

Two files changed materially: `designbridge.py` (data classes, parser,
validation, exports, selftest — all four assertions green: scale channel,
baked easing, events in extras, cue sheet) and the studio server (payload,
brief, merge, runbook, MCP, cues export). The UI gained `52-vfx.js` and edits
to `05-stage-core.js`, `09-stage-bar.js`, `35-animate.js`, `45-boot.js`,
`38-prompt-shelf.js`, `index.html`, `studio.css`. Checks: `selftest`,
`checks/verify_all.py` (40/40), and a browser run asserting clips, events,
fx, markers, eased sampling (-138° at the in_back overshoot), fired events
and live particles through `window.__studio`.

---

## Round 37 — the stage reads properly: HUDs that were clipped, AUTOMATE that covers nothing, a grid that aligns, and a header that fits

Four things were broken at once, and all four were about the same thing:
the stage is a small, busy place, and every element on it has to earn its
pixels without falling over another one.

**The brightness read-outs never showed.** The LIT capsule (emitter count,
how many standable cells are dark) and the BUILD inspector (blocks,
materials, the truth about textures) were absolutely-positioned children
of the bottom dock — a rounded, `overflow-hidden` pill about 44px tall.
Both were clipped to nothing: the one number LIT mode exists to give was
invisible. They now live in a `#viewport-hud-layer` of their own over the
stage: the LIT capsule under the telemetry capsule (centred in the band
between the pods), the BUILD inspector beside the left pod above the
collapsed-ortho line — measured against the dock (66px), the ortho strip
(96px) and both pods, so no pair can ever meet. And while in there, LIT
mode's emitters were fixed: the code set the emissive colour and then the
intensity to 0.0, so every lamp rendered as a dead black block in the one
mode whose point is showing where light comes from. A material with
`light>0` now glows in proportion to its level.

**AUTOMATE stopped floating and started replacing.** It used to hang over
the studio in its own 560px window — covering the right slab AND the
stage, which is exactly the kind of stacking a small window cannot afford.
It now takes over the right slab in place: the slab's own header, tab rail
and panels ease out to the left, the automate surface eases in from the
right — same glass pod, same width, same resizer, same spring physics
(opening eases the slab a little wider and closing restores it, without
touching your saved width). Anything that switches the slab to another tab
hands it back first, so a compile's result is never hidden behind the
panel. The two AI-round-trip cards moved with it properly this time: they
were listed in the SETUP groups, and `buildSetupGroups()` — which runs on
the first render, after every script — moved them straight back out again,
so the original move silently undid itself.

**The grid view aligned.** Each sub-folder's cards were wrapped in another
2-column grid *inside* the parent's grid, halving card width per level of
nesting: every card came out a different shape and nothing lined up with
its folder. Now a folder is never a grid inside a grid — every folder, at
any depth, gets one full-width header row (indented per depth, with the
same elbow the list view's rail gives) and one 2-column run of cards that
always starts at the panel's left edge. All cards are pixel-identical.
Headers carry the full `tree-folder` behaviour: click to fold, right-click
for the folder menu, drop an asset on one to file it. Empty folders show a
dashed drop hint instead of vanishing.

**The header fits every window.** The right cluster (mode rail, AUTOMATE,
ortho, NEW_ASSET) used to overflow the viewport below ~1300px — NEW_ASSET
was literally off screen. Side clusters are now pinned (`shrink-0`) and
the middle one flexes, so a cramped window eats the middle first and never
the primary key; optional labels drop out in width tiers (bare controls
below 1600px, +labels at 1600, +branch map/CTX/branches/settings/LOD at
1800). The engine pill carries its tier classes through repaints (the
status code rebuilt `className` wholesale and used to strip them). The
telemetry capsule is centred in the free band between the pods — not on
the viewport — because the pods are different widths and a viewport-centred
capsule ran under the wider one.

**The frozen-Tailwind rule, written down at last.** The server swaps the
Tailwind CDN for a precompiled snapshot (`ui/css/studio.tailwind.css`) so
the app runs offline — but the snapshot cannot grow, and a class it does
not contain renders as *nothing*, no error anywhere. That is how the BUILD
inspector's size classes, the plan runner's `w-56`/`mt-4`, the VFX round's
hover tones and the old `border-white/12` all silently vanished. Every
utility the snapshot lacks is now hand-compiled in a marked FROZEN-TAILWIND
PATCH block at the end of `studio.css` (never edit the snapshot itself),
and `scripts/audit_tailwind_tokens.py` in the project scripts folder lists
any class that is missing from both — run it whenever markup gains a class.

Also fixed on the way past: `studio.css` shipped with literal `<style>`
wrapper tags while being served as a linked sheet, which made the parser
drop its first rule (the `:root` token block) entirely.

Files touched: `ui/index.html` (HUD layer, header tiers, telemetry band),
`ui/css/studio.css` (HUD anchors, AUTOMATE transition, grid sections, the
frozen-tailwind patch), `ui/js/01-api.js`, `04`—`08`, `15-render.js`,
`17-wiring.js`, `36-setup-groups.js`, `51-automate-panel.js`. Checks:
`checks/verify_all.py` 40/40, plus a browser run asserting no console
errors at 1280/1440/1600/1920, NEW_ASSET on screen at every width,
pixel-identical grid cards, folder fold/unfold in both views, the AUTOMATE
handover both ways, and LIT mode on a real `light=14` structure showing
the survey pill and a glowing lamp (emissive `#ffd9a0` at intensity 1.16).

## Round 38 — the animation round: sockets, the report, the lock, and Ctrl+Z

Everything in this round answers the STRATA animation review and the
operator's batch wishlist. The standing rule held: **no schema changes, no
migrations, no database files in the zip.** New settings live in the tables
that already exist (`scope_settings` gained an `anim_lock` key), and the undo
history lives in `workspace/undo.json` — a file, never a table.

**The grammar grew, backwards compatibly** (designbridge.py): `socket <name>
bone= offset=` names tip points so hits and fx land at the fist instead of
the shoulder; events take `socket=` and `offset=`; the hit params `dur=
radius= dmg= knock= hitstop=` pass through and print in the report;
`shake <bone> amp= freq=` is procedural tremor; `spin <bone> axis= rate=`
is loop-safe constant rotation (a pure spin bakes to two linear keys in the
GLB); animation lines take `mirror=true`, `close=true dur=`, `fps=12`
(stepped playback); keys gained `color=` tint flashes and `visible=` pops;
new eases `in_out_back`, `out_elastic`, `in_elastic`, `step`. The prompt
teaching was corrected against the review: the key budget is PER BONE (8),
the ease rule is stated and the worked example now obeys it (the old one
curved the wrong segments — models copied it), the facing/sign convention
is explicit (faces -Z, +X swings a resting limb forward), footsteps name
the leg (there are no foot bones), and the timing tables / walk formula /
VFX recipes ride every animate prompt.

**The compile report has eyes for motion.** Each clip reads back as: a drawn
event timeline (T/H/F/S/C/P/>), the telegraph-to-hit dodge window with a
fairness verdict, active time and hit params, the punish window, the biggest
joint angle, keys-per-bone against budget, the pose at every key, loop
closure, and — for gaits — the ground speed the stride produces
(`speed ~ 4·L·sin(a)/T`) so rigid legs are matched to move speed before
anyone sees them slide.

**The animation lock** is folder-scoped like the style lock: a required clip
set, each clip with the description the AI must obey. It is stated in every
build prompt for assets in scope (model AND clips in ONE answer — the
seamless pipeline), restated in every ANIMATE round, and the compile report
judges each revision against it (`[have] idle`, `[MISSING] walk`). Edited in
the ANIMATE dialog or set by the runbook's `anim_lock` op.

**Batch on everything, including animate.** BATCH NEW ASSETS builds ONE
prompt (grammar once per distinct track, style lock once, briefs listed) —
the old flow pasted N full prompts end to end. The ANIMATE dialog gained a
SINGLE/BATCH toggle: pick the rigs or a folder, copy one prompt, paste one
answer where each group starts with `@asset <name>`; every group merges
into its own asset and a COVERAGE panel reports who is missing what.

**Duplicate names ask.** A pasted document naming an existing asset used to
silently become its next version. The intake now stops with nothing written
and a per-name dialog: ADD AS NEW VERSION / CREATE A COPY / SKIP, with
apply-to-all. The bulk-create step-3 path and the intake door share it.

**Ctrl+Z / C / X / V for the library.** Copy/cut selections, assets or whole
folders (right-click menu), paste into the folder with the green ring (the
last-clicked folder). Delete (single or selection), rename, move, copy and
folder renames are journaled as single undoable steps; deleted assets go to
`workspace/trash/` with every DB row captured, so undo restores the whole
asset with its revision history. The journal is a file — studio.db is never
restructured by an undo.

**Viewport feel:** playback speed 0.25x–2x (persisted, scales clock, events
and fx), `hitstop=` freezes the attacker on the frame, trails and beams
follow the bone they fired from, and sfx cues are synthesized per NAME —
ten voices (slam thump, swing sweep, shot pop, charge rise, death fall…)
keyed off the cue's own words, zero audio files. The style-lock note in
BUILD collapsed to one line + chevron + a DISMISS that remembers what it
dismissed until the lock text changes. New assets from any batch glow with
a NEW dot for half a minute so a batch is findable in a long list.

**New endpoints:** `/api/prompt/batch`, `/api/animate/prompt-batch`,
`/api/animate/apply-batch`, `/api/animate/coverage`, `/api/anim-lock`
(+`/set`, `/clear`), `/api/undo` (+`/redo`, `/state`), `/api/assets/copy`,
`/api/assets/move`, `/api/folders/move`. New runbook ops: `move_folder`,
`anim_lock`; `animate` now accepts `assets` with `@asset` groups. New
front-end module: `ui/js/56-clipboard-keys.js`. The FROZEN-TAILWIND patch
block gained the classes the new markup introduced (run
`scripts/audit_tailwind_tokens.py` after touching markup — it caught all of
these).

## Round 41 — the world builder, the daylight channel, and the numbers made real

### The compiler rejected the keyframes half the models write

The grammar taught `key bone t=0.25`. Models write `key 0.25 bone` —
time first — and the parser read the TIME as the bone name:
"keyframe targets unknown bone '0'". The key statement now sorts its
bare words into bone and time in either order (`key arm 0.25` works,
`key 0.25 arm` works, `key 0.25 bone=arm` works), takes `time=` and
`frame=` (divided by the clip's fps) as aliases, and still answers a
near-miss bone name with the suggester instead of a number.

### A building's exterior was black in the LIGHT mode, whatever the sun

Three causes, stacked:

1. **The light grid only carried emitter light.** There was no sky
   channel, so anything a torch did not reach was level 0.
2. **A structure fills its own bounding box.** The outside face of the
   wall at x=0 IS cell (0,y,z) — solid, unlit, level 0. There is no
   exterior air cell anywhere in the grid.
3. **The display had nothing to shine with.** LIT mode dims the studio
   rig to 1.5%; the vertex colours said "bright" and no light source
   was left to illuminate them.

The fix is a real Minecraft-style sky channel: the server propagates
level 15 over every cell with open sky (column scan) and floods it
sideways at −1 per step under eaves and through doorways
(`structurebridge.propagate_sky`); the survey counts a standable cell
as lit when EITHER channel lights it; the client reads the brighter of
the two, with **any lookup outside the grid counted as full day** —
which is what puts light on the outside of a sealed box. SUN POWER
scales the sky channel, and entering LIT mode turns the display sun on
by itself. The LEVELS view reads the same combined level, so the
outdoors stops painting blue.

### The BULK bar pushed the buttons out of the card

It was injected INTO the PEEK / COPY / RUN row. Four chips plus a
folder picker plus a note that grew with every tick — COPY FULL and
RUN AI slid past the card edge and became unclickable, and every
selection change reshaped the row. The bar is its own full-width row
above the buttons now, with a fixed two-line shape and a reserved
note line: switching modes or ticking assets moves nothing.

### BUILD | SCENE | WORLD

The third stage mode is the **world builder**: block-by-block
construction on a big canvas (up to 192 × 96 × 192, one block = one
metre). Click a face to place against it, right-click to erase, R
turns the form, tools 1–5 are place / erase / paint / pick / fill
(press-drag-release a rectangle on one layer), ctrl+Z walks back
through the edits. All twelve Core forms render true — the slopes as
wedges, slope_corner as a pyramid — merged into one mesh per
material with the classic face shading baked in. Library assets stand
on the ground (ADD ASSET, drag to move) and save with the world.

The AI's door is the **world ops JSON** (`db.world.ops.v1`): fill /
place / erase / paint / clear / asset / unasset plus size, materials
and sun — the same validation for the paste dialog's PREVIEW, its
APPLY, and the plan runner's `world` op, so the three can never
disagree. The WORLD PROMPT (in the shelf) teaches it with your real
asset names. New endpoints: `/api/world` (list / load / save /
delete), `/api/world/apply`, `/api/world/prompt`.

### The numbers, made real

- **Dates.** Every card can show its age (SHOW DATES ON CARDS in the
  sort menu; hover for the full stamps), the library filters by date
  (today / 7 days / since / until / on), and the read side takes
  `&after= / &before= / &day= / &order=newest|oldest`.
- **STATISTICS** (⌘K): assets by track, revisions and pass rate,
  blocks by form, model boxes, distinct colours, lines of source,
  world blocks, automation runs, and the per-day series — COPY FOR AI
  hands the same JSON to a model. `GET /api/stats`.
- **The hardware readout is measured, not decorated.** The invented
  "128 MB VRAM" and "MB/s BUS" are gone; the panel now shows FPS and
  frame time from the render loop's own clock (worst frame tracked),
  draw calls / triangles / geometries / textures / programs from
  `renderer.info`, the GPU string from WEBGL_debug_renderer_info, and
  the JS heap from `performance.memory`. Three sections, each folds.
- **CLEANUP** (the broom beside sort): blank assets (still on their
  seeded starter, or never compiled), failed-only assets, and empty
  folders — listed with reasons, gone on your word, one ctrl+z for
  the assets. `POST /api/cleanup` with `action: scan | apply`.

### Everything is JSONable now

Two new prompts in the shelf say it out loud: **THE FEATURE BRIEFING**
(`/api/featurebrief`) — what every build type can do, every door — and
**EVERY JSON YOU CAN SEND** (`/api/toolsprompt`) — the tool-call
contract. Five new plan ops close the gaps: `style_lock` (per scope),
`settings` (styleLock, targetSize, lightCfg…), `world`, `cleanup`, and
`delete` (journaled). A local model with tool calls can now drive
everything a human clicks.

Also: the three BUILD steps fold (and remember it), the left pod ends
above the bottom dock, and `ui/js/62-hw-stats.js`, `63-world-builder.js`
and `64-dates-stats.js` are the new front-end modules. New tables
(`worlds`) are created with IF NOT EXISTS on first use; nothing
existing is altered, and the bundle still ships no database file.
