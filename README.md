<div align="center">

<img src="docs/logo.svg" alt="The DesignBridge mark: three voxel cubes bridging two piers" width="72">

# DesignBridge

**Give any text-only AI a real asset pipeline.**

ChatGPT, Gemini, Claude, or a local 7B model writes a short declarative design. DesignBridge compiles it into game-ready textures, animated 3D models, and printable props — with a text report the model can read and a real PNG you can see.

No tool calling. No API key. No third-party packages. No GPU needed to compile.

[![Python 3.8+](https://img.shields.io/badge/Python-3.8%2B-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![Dependencies: zero](https://img.shields.io/badge/dependencies-zero-2ea44f?style=flat-square&logo=python&logoColor=white)](#zero-dependencies)
[![glTF 2.0](https://img.shields.io/badge/glTF-2.0-F5A623?style=flat-square&logo=gltf&logoColor=white)](https://www.khronos.org/gltf/)
[![SQLite](https://img.shields.io/badge/SQLite-WAL-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://sqlite.org/)
[![LLM agnostic](https://img.shields.io/badge/LLM-agnostic-8A2BE2?style=flat-square)](https://en.wikipedia.org/wiki/Large_language_model)
[![Complexity: advanced](https://img.shields.io/badge/complexity-advanced-red?style=flat-square)](#computer-science-under-the-hood)

[The problem](#the-problem) · [Three tracks](#three-tracks-one-language) · [Quick start](#quick-start) · [Free-tier workflow](#use-it-with-a-free-tier-chat-ai) · [The Studio](#the-studio) · [API](#api-reference)

<img src="docs/studio-v2.png" alt="DesignBridge Studio: 3D viewport, git-style commit rail, prompt workbench, 2D orthographic blueprints, and the errors badge on the status strip" width="100%">

*Studio v2 — live 3D viewport, git-style commit history, prompt workbench, and 2D orthographic blueprints.*

</div>

---

## What's new in 2026.12.16-7 — the architecture round: the stage routes by what the asset IS, the folder becomes a scope, and time becomes a filter

- **THE STAGE ROUTES BY ASSET KIND.** A `vfxbank` on stage gets a dark
  studio backdrop and a TRANSPORT BAR (play/pause/loop, 0.25x slow-mo,
  a showcase host picker, trigger-on-anim-event, and a STAGE stack that
  fires pinned cues together); a `soundbank` keeps its waveform totem.
  The bank's `showcase <model> [socket=] [anim=] [loop=]` directive
  loads the real rig and the transport plays its clip, firing the
  bank's cues at the event frames.
- **THE BANK TAB.** vfxbank and soundbank left BUILD's last 120 pixels:
  a full-height, internally scrollable right-dock tab — PLAY ALL SEQ,
  PLAY STACKED, prefix filters, cue cards with play/loop/+STAGE and
  live parameter sliders, compound groups with their layer offsets.
- **ONE AUDIO ENGINE, UNLOCKED ON THE FIRST GESTURE.** The shared
  AudioContext resumes on the session's first pointerdown/keydown, so
  the first cue is never lost; the scrubber fires the events it crosses.
- **THE CLIP HOVER IS DETACHED.** Hovering a clip row previews in its
  own floating 240x240 renderer (cloned rig, event ticks, muted-by-
  default audition) — the main viewport is never hijacked.
- **THE QUALITY STRIP IS IN THE BAR.** CX 1-5 (default 5, up from 3)
  and the WT watertight toggle, synced to the folder's resolved shape
  scope; clicking writes the folder's own scope.
- **MIXED BATCHES, IN DEPENDENCY ORDER.** A paste of "3 models + 4
  structures + 2 textures + 1 vfxbank + 1 soundbank" splits correctly
  (named fences, JSON slotmap fences, bare declarations), compiles
  textures -> banks -> geometry, binds the slotmap last, and reports a
  horizontal type ribbon instead of a wall of cards.
- **SCOPE & BATCH.** A dedicated view for folder-wide work: recursion
  depth, four audit categories (slotmaps, required animations, vfx/sfx
  policy, style budget) and COMPILE SCOPE — the subtree re-verified in
  dependency order. The scope system gained `shape_controls`,
  `required_animations`, `vfx_policy` and `sfx_policy`, deep-merged up
  the closest-scope ladder.
- **TIME IS A FILTER.** The query doors accept `modified_within_days`,
  `created_within_days`, `date_from`, `date_to`, `folder` + `depth`,
  `kind` lists and `sort_by=updated_at_desc`; the HIST tab opens with
  an activity calendar (quick pills, drag ranges, SELECT RANGE /
  EXPORT ZIP / SEND TO SCOPE).
- **THE COMBAT GRAMMAR.** `bolt` (jagged branching lightning) and
  `ribbon` (tapered slash waves); over-lifetime curves (`ramp=`,
  `size_curve=`, `drag=`, `hitstop_freeze=`); compound groups
  (`group impact_arc_overload` + `layer flash ... delay=0.01`); and
  compile TELEMETRY — fx filmstrips, particle ceilings and arena
  warnings; sfx dBFS, clipping PASS/FAIL and amplitude envelopes.
- **IMAGE-AS-TEXTURE, THE AI'S OWN DOOR.** `import_texture` (API + MCP)
  registers a PNG with optional material/emissive maps, auto-deriving
  the PBR pair from luminance when omitted; slot bindings accept
  objects (`{"tex", "projection": "triplanar", "scale", "metallic",
  "roughness", "emissive"}`).
- **THE AUDIOVISUAL FOOTPRINT, ON THE CARD.** Library cards badge
  `BONES / CLIPS / FX / SFX`; the BUILD tab gains an FX & SFX drawer
  with one-click auditions; the payload carries the full manifest
  (inline and bank cues, with clips, timestamps and sockets).

## What's new in 2026.12.16-1 — the ask row, the unmapped updater, the complete world view, and split-file copies

- **THE ASK ROW — TWO TOGGLES AND THE SELECTED FOLDER.** The
  texture-mapping prompt now lists the SELECTED folder's textures by
  default (the texture library's picker, or the open asset's sourcing
  scope) and names the folder in the section header. Two toggles in the
  batch mapping modal control what rides it: THE FOLDER'S TEXTURES
  (default on) and THE MODELS' COLOURS (default on - drop them for a
  much smaller round; the AI is taught the `inspect` op so it still
  binds by real hex). Both persist with the rest of the settings, and
  every door - the shelf, the modal, the library's ASK THE AI - asks
  the same way.
- **THE UPDATE-THE-UNMAPPED ROUND.** A model copied into a folder
  arrives with every colour flat. `/api/slotmap/unmapped` reports which
  assets have unmapped colours and what the library suggests for each
  (the binding the rest of the design already agreed on); the
  UPDATE THE UNMAPPED button applies exactly those, previewed through
  the same door a pasted AI reply uses. When something NEW lands
  unmapped - a texture import, an intake round - the studio ASKS, once
  per change: "update them now?"
- **THE COMPLETE VIEW.** The world prompt can now carry the actual
  block map - layer by layer, run-length encoded, capped at 16k
  characters - so the AI extends the real place instead of inventing a
  parallel one. A WORLD VIEW row (COMPACT / COMPLETE) sits beside
  ASSET LIST; WHAT'S IN THE PROMPT measures the view like every other
  section.
- **BIG COPIES, SPLIT INTO FILES.** Over a customizable maximum
  (characters or words - the new ENGINE & RELAY card), any copy that
  goes back to the AI lands as numbered `.txt` files with PART k OF n
  headers, part 1 also on the clipboard: the session context, the
  reports, the context package, and the world prompt.

## What's new in 2026.12.5-3 — the header un-crushed, batch parity + custom edit, the clip picker, db.settings.v1, and two engine specs

- **THE HEADER, RE-BALANCED.** The top bar carried 15+ controls at
  runtime (three of them injected into it by other scripts) and the
  search bar was crushed invisible on normal windows. The redesign is a
  placement rule: identity LEFT (logo, project, VERSIONS), status + a
  REAL FLEXIBLE SEARCH BAR + AUTOMATE + PROMPTS in the MIDDLE,
  edit-actions RIGHT (undo / redo / history as one joined segmented
  pill). The BUILD / SCENE / WORLD / AUTO mode rail moved to the bottom
  dock beside the camera cluster; BRANCHES moved into the VERSIONS
  window. Verified by a vision-model review at 1366 / 1920 / 2560 px:
  no overlap, nothing cut off, search fully readable.
- **THE BATCH MENU AT PARITY — CUSTOM EDIT.** "Everything you can do to
  one model, in batch." SELECT BATCH PROCESSES now carries thirteen
  rounds, including **CUSTOM EDIT**: write one instruction ("all eyes
  glowing amber") and it is applied to every ticked asset — one prompt
  carrying the grammar + every full source, one reply, filed as each
  asset's next revision. Plus **LINT THE SET** (the R1–R10 boxmodel lint
  as a read-out report) and **ADD MISSING ANIMATIONS** (below).
- **THE CLIP PICKER — a real popup for choosing an animation.** The
  world's placed assets (and the scene's actors) no longer pick clips
  from a bare dropdown: every clip row shows its details (duration,
  keys, bones, events, loop), **hovering a row previews the clip live
  on the asset**, and the pencil opens the clip's own lines in an
  editor — saved as the asset's next revision, judged by the compiler.
- **ADD MISSING ANIMATIONS — the folder catch-up round.** Add a new
  required clip to a folder's animation defaults, then right-click the
  folder: the studio scans every member against the lock, shows who is
  missing what, and copies ONE prompt that asks for exactly the missing
  clips (and tells the AI not to resend what exists). Paste the reply
  in ANIMATE → batch → MERGE INTO EVERY RIG.
- **WHAT THE FOLDER WILL APPLY — before anything is created.** Pick a
  destination folder in START NEW ASSET and the dialog spells out
  everything that folder applies: the style lock ladder + full text,
  every required clip with its description, every scoped default (slot
  bindings, block shape, target size, style budget) as its own
  inheritance ladder, and the export format mapping. The batch dialog's
  banner states the same clips before its prompt is copied.
- **db.settings.v1 — the settings tree as one JSON round trip.** Every
  section card on the SETTINGS page carries an **AI** chip (copy the
  prompt for that card / paste its answer), and the page header carries
  the whole-tree round: **COPY THE SETTINGS PROMPT** builds the one
  prompt that teaches the format and shows every current value;
  **PASTE THE AI JSON** applies it — each row says which SECTION lands
  on WHICH PATH (global / dir:<folder>), refusals are reported row by
  row, never silent. The bulk-create banner + the folder preview say
  the same for art direction.
- **TWO ENGINE SPECS — for your own game engine.**
  **[COMPILATION_SYSTEM_SPEC.md](COMPILATION_SYSTEM_SPEC.md)** — the
  full model + animation compile pipeline: the DSL, the
  `designbridge.boxmodel.v1` contract, the bone/mesh math, and the
  ENTIRE runtime animation math (the clock, per-bone per-channel
  sampling, all twelve easing formulas, stepped playback, events,
  sockets) ported verbatim for a Java implementation.
  **[STACKING_GRID_SPEC.md](STACKING_GRID_SPEC.md)** — the block-gap
  law: the 1/8-block unit, the Core-12 heights table, the GCD snap
  grid with its proof, the `yoff` sub-cell lift, the four placement
  rules, and property-test vectors so mixed shapes stack flush in any
  permutation.

## What's new in 2026.12.5-2 — the import ledger, undo for everything, a measure mode, the mark, and the GCD stacking grid

- **THE IMPORT LEDGER — every pasted AI round, and where every model
  went.** AUTOMATE → WHAT HAS RUN → **IMPORTS** lists each pasted round
  (newest first): when it landed, how many documents, which AI signed
  it, and per model whether it became a NEW ASSET, a NEW VERSION, a
  REPLACED head or was skipped — with folder, tag and compile status.
  Click a model to open it; click a folder to jump the library there.
  The same trail is appended to `workspace/import_history.jsonl`, a
  plain file you can grep, back up, or read without the database.
- **UNDO FOR (ALMOST) EVERYTHING, WITH BUTTONS.** The journal now
  covers creates, AI takes, head replaces, batch resizes and whole
  pasted rounds — one Ctrl+Z rolls an entire intake back (created
  assets removed, added revisions dropped, replaced heads restored byte
  for byte) and Ctrl+Y re-files the same paste. The header carries
  UNDO / REDO / HISTORY buttons labelled with the exact action each
  would act on, plus a popover that lists the journal, applied and
  undone rows marked apart.
- **THE MEASURE MODE (M).** A bounding box on the model's edges plus
  WIDTH / HEIGHT / DEPTH dimension lines with tick ends, each labelled
  in voxels and metres (16 vox = 1 m). Stage-bar button or the M key;
  follows the asset, vanishes when nothing compiles.
- **THE STUDIO HAS A MARK.** A real logo in the browser tab (SVG + ICO,
  served by the studio server itself, offline-friendly) — the same
  three-cube bridge you see at the top of this README.
- **LOADING SHOWS ITS STEPS.** A boot veil names each stage (connecting,
  reading the library, building the viewport) instead of a black page;
  multi-item actions show "4 / 12" and a filling track in the busy bar.
- **THE STACKING GRID — the GCD idea, made law.** Every core form's
  height measured in 1/8-block steps, the greatest common divisor of
  those numbers is the snap grid (a quarter block for the twelve core
  forms), and every placement lands on it: blocks stack on top of
  slabs, plates and each other FLUSH; side placement inherits the
  neighbour's lift so raised rows stay raised; blocks placed on a
  library asset land on the model's real top. The AI's `place` op takes
  `yoff` too, and the world prompt teaches the whole contract.
- **STORAGE & PATHS, AND THE EXPORT MIRROR.** The SETTINGS page (global
  scope) shows the honest map of where everything lives — workspace,
  database, model files, backups, trash, undo journal, import history —
  and one folder you can re-point: set an EXPORT MIRROR and every
  finished export is ALSO written there with the same name, proven
  writable before it is trusted.
- **Batch fixes on a selection, re-verified.** Tick any assets →
  BATCH PROCESSES → FIX THE ERRORS: one repair prompt for the whole
  ticked set, one reply, filed as their next revisions — now one undo
  step if you change your mind.

## What's new in 2026.12.5-1 — a quieter bar, bigger lamps, honest downloads, and a sound bank with its own door

- **THE DROPDOWN SEARCH BARS NO LONGER LEAK.** Every searchable dropdown
  rendered its filter box *permanently open* under the control - a CSS
  cascade tie between the studio stylesheet and the Tailwind CDN meant
  `.hidden` lost to `.dbcombo-menu{display:flex}`. The open state now
  lives in the studio's own stylesheet where nothing can out-cascade it;
  a closed dropdown shows only its closed button. This is also why the
  BUILD tab's collapse button felt dead: it was buried under invisible
  menus that ate the clicks.
- **THE ERRORS BADGE MOVED IN WITH THE STATUS IT REPORTS.** It used to be
  injected at the end of the widest, never-shrinking pill cluster on the
  top bar, which is how it ended up painted over the search box on full
  windows. It now stands in the status strip, right beside the search
  door - and the strip left-anchors and clips at its own edge instead of
  spilling both ways. The unexplained CTX token bar is gone entirely.
- **A LIGHT HAS A PHYSICAL SIZE NOW.** `size` (0.25..8, default 1) on
  every light zone: a size-3 lamp is three times the bulb *and* its
  light reaches farther and falls off softer at the same power - both
  hands (the LIGHTING card slider) and the AI (`light.zone` op) set it.
  GO TO on a zone flies the camera there **and fires a beacon** - a
  2.4-second vertical beam with expanding sonar rings - so a light is
  never something you have to hunt after arriving.
- **EXPORTS SHOW THEIR WORK.** Eight-plus assets export as a *job*: a
  HUD with the count (`47 / 312 exported`), the asset being written,
  an ETA, and a CANCEL that stops the build. Under the hood the bulk
  zip is read in one pass and rendered by a small thread pool, so
  hundreds of assets build measurably faster too.
- **THE AI CAN AUTHOR SFX LIKE ANY OTHER ASSET.** A sound bank is a
  first-class track: it has a card in the START NEW ASSET dialog, a real
  compiling starter document, a `prompt_sfx`-taught grammar round, a
  one-click **WAV** button on its card, and `AUTHOR A SOUND BANK` as a
  one-click preset in the Plan Studio.
- **WORLD BUILDING IS A PLAN.** The SCENE & WORLD preset teaches the
  measure-first flow - `size` the candidate assets before placing them,
  build terrain with loops, place by exact name, light it, save the
  mode, then `world.validate` until clean - and the world's own
  selection phase (STAGED / FULL asset list) is a setting on the
  SETTINGS page now.
- **SETTINGS GREW ITS LAST MISSING PIECE** (a world-builder card on the
  global scope), the plan studio has its own SETUP door, and a socket
  that hangs up mid-reply no longer prints a BrokenPipeError traceback
  on the server console.

---
## What's new in 2026.12.2-5 — the world, the whole library, and the batch door on the selection

- **THE WORLD BUILDER'S TEXTURES RESPECT THE PAST** — clicking a texture
  arms a BRUSH: the next blocks you place wear it, nothing already placed
  changes. SHIFT-click binds a whole material; PAINT applies the brush to
  blocks that exist. Blocks carry the texture they were placed with.
- **A CANVAS YOU CAN SEE** — a glass-shell border with corner posts draws
  the volume on stage; the panel resizes it (X/Y/Z + presets) up to
  **320 x 160 x 320**. The ghost preview shows the actual form, rotated.
- **MOTION IN THE WORLD** — placed assets play their clips (picker +
  speed per asset); tool 6 drags a GROUP (a tree, a wall) and the panel
  gives it **wind, bob, spin, pulse or an exploded view**. The ops
  vocabulary grew `sun`, `texture`, `group`/`anim`, and the transient
  `sfx`/`vfx`/`projectile`/`camera` cues (played once, never saved).
- **THE WORLD PROMPT CARRIES THE WORLD** — canvas, materials, what stands
  where, what moves — and **every placeable asset in the library**,
  grouped by folder, no 60-name page. Applying is saving.
- **SELECT BATCH PROCESSES** — tick assets, open the ⋯ menu: every batch
  operation aimed at exactly the selection (fix, restyle, map textures,
  animate, copy contents, prompt, rename, export, delete).
- **THE ERRORS BADGE** — a red pill in the header with the studio's
  failing heads; click it for per-folder and per-asset counts, one click
  from the round that fixes each scope. `GET /api/errors`.
- **NOTES THAT PARSE** — the `note` statement is in the STRUCTURE
  grammar; pasted answers are read for the AI's own one-liners (they
  become the revision notes), `deviations:` lines, and
  `{"signature":{...}}` objects (provenance, per asset). Revision cards
  show the full date and an `Ⓐ model` chip.
- **CUSTOM SFX** — `sfx <name> <voice>` in the model grammar (thump
  slash boom chime whoosh laser roar blip, tuned by wave/freq/dur/
  noise/...); events fire them, the viewport synthesises them with
  WebAudio, no audio files.
- **TEXTURE GROUPS** — saved named groups, filter chips in the library
  and the world brush grid, and FROM LOCK seeds a group from a folder
  style lock's palette by colour matching. `/api/texgroups`.

## What's new in v2.3 — your data is safe, and the sidebar grew a second surface

- **THE DATABASE REBUILDS ITSELF** — the projects on disk were always the
  truth; `studio.db` is only the index. On every boot the server imports
  any project folder the database does not know and re-adopts assets the
  database has under the wrong head, so a lost, corrupted or replaced
  database heals itself on the next start. See `RESTORE_YOUR_DATA.md`.
- **AUTOMATIC BACKUPS** — a rotating snapshot of the database plus every
  project file lands in `workspace/backups/` on boot and every few hours
  while the server runs. The SETUP tab has a BACKUPS card (back up now,
  list, restore), and the CLI has `--backup-now` / `--list-backups` /
  `--restore-backup`. The bundle zip itself carries no database, so
  unzipping an update can never overwrite your workspace again.
- **CAD ⇄ AUTOMATE, ONE SIDEBAR** — the AI round trip is the second
  surface of the same right sidebar, behind a CAD/AUTOMATE toggle in the
  header (or the A key, or the AUTOMATE key in the top rail). Same pod,
  same width, same aspect ratio; nothing floats over the stage and the
  collapse no longer leaves a glass ghost behind.
- **PROMPTS, TWICE OVER** — the PROMPTS tab is back in the CAD engine
  (the traditional shelf, untouched by automation), and a new popup
  (Ctrl+P, or the PROMPTS key in the header) lists every prompt from
  every role, accepts a pasted AI reply, recognises what it is — mapping,
  plan, zones, block shapes, rename, pick list, or a design document,
  junk prose and fences and all — and opens the door it belongs to,
  prefilled.
- **SINGLE ⇄ BATCH, ON EACH SECTION** — the prompts tab has a SINGLE/BATCH
  toggle (one asset at a time vs. batch briefs, batch asset prompts,
  plans), and the new BATCH MAPPING builder maps textures onto many
  assets at once where EACH ASSET can carry a different mapping — its own
  picked textures per colour slot, or a config from its folder, its
  project, or the studio default. Same v2 JSON, previewed against the
  real assets before anything is written.
- **THE LAYOUT FITS THE SCREEN IT IS GIVEN** — the left pod runs the full
  height of the window (clear of the header, a hand's margin below), the
  hardware buffer folds to its title bar, and the pods trim themselves
  proportionally on small windows so nothing is pushed off screen or
  under anything else.

## What's new in v2.2 — motion & vfx: the combat layer

- **ANIMATION EVENTS** — the Unity-events / Unreal-notifies idea in the DSL:
  `event hit "impact" t=0.36 bone=sword` fires gameplay at a moment. Nine
  types: hit, window, telegraph, fx, sfx, camera, footstep, projectile,
  message. They play on the stage (diamonds on the scrubber, a live event
  log), ride in the GLB extras, and export as a standalone **cue sheet**
  (`_cues.json` + a CUES dock key) for FMOD/Wwise and gameplay code.
- **PARTICLE FX** — eleven compiler-built archetypes (`spark burst ring
  flash smoke trail muzzle beam projectile aura debris`) described by intent:
  `fx hit_spark spark color=#ffd34d count=16`. A new viewport engine renders
  them additively, with camera shake and synthesized cue blips.
- **SCALE + EASE KEYS** — squash & stretch (`scale=(1,0.85,1)`) and game-feel
  curves (`in_back`, `out`, `bounce`...). The viewport plays the curves; the
  GLB export bakes them to dense linear keys so every engine sees the same
  motion. Scale exports as real glTF scale channels.
- **COMBAT TEACHING** — the animate brief now teaches attack anatomy
  (anticipation -> strike -> recover), telegraphs for boss moves, hit
  windows, and lists the rig's existing fx. The plan `animate` op carries
  events + fx, and MCP gains `animate_prompt` / `animate_apply`.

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

---

## The problem

Text models can't draw.

Not because they lack taste — because they have no eyes, no geometry kernel, and no way to check their own work. Ask for a mesh and you get invented vertices, broken syntax, and a result nobody can debug. Tool calling helps, but most people using free-tier ChatGPT or Gemini don't have it, and many local models don't either.

The bottleneck isn't the model's imagination. It's the missing compiler between the model and the asset.

## The bridge

DesignBridge puts one there.

The AI never emits pixels or vertices. It writes a short declarative description in a tiny domain-specific language. DesignBridge parses it, builds real geometry, measures it, renders it, and sends back a plain-text report the model can act on. You get a real PNG preview and files that open in Blender, a browser, Godot, Unity, or your own engine.

```text
brief ─▶ prompt ─▶ [ any AI ] ─▶ source text ─▶ compile ─▶ check ─▶ feedback
                        ▲                                              │
                        └────── palette / bone tree / ASCII views ◀────┘
                                   + a real PNG preview for you
                                                                       ▼
                     PNG · material map · glTF/GLB · engine JSON · STL · OBJ · SVG
```

The whole engine is one file. Pure Python 3.8+, standard library only — so it pastes straight into an AI's code sandbox and runs on a bare machine with nothing installed.

---

## The loop

```mermaid
flowchart LR
    A["Brief<br/>natural language"] --> B["Prompt compiler<br/>teaches the model how to think"]
    B --> C["Any text model<br/>writes intent, not vertices"]
    C --> D["Tolerant parser<br/>repairs chat noise"]
    D --> E["Geometry kernel<br/>2D profiles to 3D solids"]
    E --> F{"Linter and verifier"}
    F -->|"errors or warnings"| G["Text report<br/>line + fix + measurements<br/>+ ASCII ray-cast views"]
    G --> C
    F -->|"PASS"| H["Exports<br/>PNG · glTF/GLB · OBJ · STL · SVG · JSON"]
    H --> I["Human preview<br/>and asset in your engine"]
```

Three ideas make the loop work:

1. **The model writes intent, not geometry.** A texture is a stack of named layers. A mob is coloured boxes grouped into bones. A prop is 2D profiles swept into 3D. The compiler owns the math.
2. **The compiler answers in the model's language.** Errors carry a line number and a concrete fix. Measurements expose wrong units. ASCII orthographic views expose wrong shapes. The model can debug without eyes.
3. **Failure is cheap.** Compile, read, repair, repeat. Nothing is hidden in a binary. The source is text, the report is text, and the history is saved.

---

## Features

| | Capability | Why it matters |
|---|---|---|
| 🧠 | **Prompt compiler** | Every prompt carries a role, a reasoning ladder, the complete grammar, real-world dimension anchors, a failure catalogue, a worked example, an output contract, and a self-check. Weak models produce valid assets instead of guesses. |
| 🧩 | **Three asset tracks** | One language for 2D tiles, blocky animated 3D, and smooth parametric CAD. The first keyword routes the source automatically. |
| 🛡️ | **Tolerant parser** | Extracts `<<<DESIGN>>>` from chatter, strips markdown fences, repairs smart quotes, accepts `key: value` where the grammar allows it, and suggests the nearest token, key, layer, or bone when the model misspells one. |
| 🔁 | **Blind-readable feedback** | Diagnostics carry a line, a message, and a fix. Measurements, palettes, bone trees, and ASCII views tell the model what it actually built. |
| 👁️ | **Human-readable preview** | A pure-Python software renderer writes a real shaded PNG — no GPU, no browser, no image library. |
| 🌿 | **Git-style studio** | Studio v2 stores projects, branches, commits, prompts, and chat history in SQLite with a filesystem mirror. Fork, merge, checkout, diff, restore. |
| 🔌 | **Direct LLM relay** | Optional server-side bridge for OpenAI-compatible, Gemini, or Ollama endpoints — no browser CORS pain. Or use the manual copy/paste loop, which needs no key at all. |
| 📦 | **Real formats** | GLB, OBJ, STL, SVG, PNG, material maps, recipe JSON, and engine-native box-model JSON. |
| 🪶 | **Zero dependencies** | The core and the studio server are pure Python standard library. Runs in an AI sandbox, a bare Fedora box, or a locked-down machine. |
| 🎛️ | **Kind-routed stage** | The viewport renders by what the asset IS: meshes for models/props, cell grids for structures, a dark particle stage + transport bar for vfx banks, a waveform totem for sound banks — with `showcase` rigs, slow-mo and a pinned STAGE stack. |
| 🗂️ | **Scoped folders** | Every folder is a scope: shape budget (CX 5 default), required animations, vfx/sfx policies — deep-merged up the ladder, audited and compile-ordered by the SCOPE & BATCH view. |
| ⏱️ | **Temporal queries** | `modified_within_days`, `date_from/to`, `depth`, `kind` lists and `updated_at_desc` on every query door (HTTP, plan ops, MCP) — plus the HIST activity calendar. |
| 🧪 | **Compile telemetry** | Bank reports measure what effects DO: particle peaks, reach, luma, ASCII filmstrips, dBFS/clipping/envelopes — an AI that cannot see the stage can still tune it. |
| 🖼️ | **Image-as-texture** | `import_texture` registers AI-generated PNGs straight into the library with auto-derived PBR maps; per-slot projection/PBR overrides on every binding. |
| ✅ | **Verified kernel** | 11 reference solids, 9 deliberate failures, 200 random outlines, PNG validation, and GLB accessor checks all run in `selftest`. |

<a id="zero-dependencies"></a>
### Zero dependencies

`designbridge.py` imports only `sys`, `os`, `math`, `json`, `re`, `struct`, `argparse`, `hashlib`, `base64`, and `zlib`. No NumPy. No Pillow. No trimesh. No FastAPI. The geometry kernel, PNG encoder, glTF writer, software rasterizer, and HTTP server in the core — plus Studio v2's SQLite storage — are all built from the standard library.

That is not purity for its own sake. It means the same file can run inside a chat AI's code interpreter, on a machine with no package manager, or inside a build pipeline that refuses new dependencies.

> The Studio v2 browser UI loads Tailwind and three.js from a CDN on first load. The compiler itself remains fully offline.

---

## Three tracks, one language

The first real statement in a source file picks the track. Each track has a tolerant parser: all three extract the sentinel block and strip markdown fences, texture and prop sources repair smart quotes, and the prop parser also accepts `key: value` and evaluates arithmetic.

| Track | First word | Best for | Exports |
|---|---|---|---|
| **2D texture** | `texture` | Pixel-art tiles, block faces, material sets | Albedo PNG, `@16x` PNG, material map, recipe JSON |
| **Blocky 3D model** | `model` | Mobs, bosses, props with bones and keyframes | GLB, OBJ, box-model JSON, preview PNG |
| **Smooth 3D prop** | `design` / `profile` | Printable parts, pipes, machines, vases | GLB, STL, OBJ, profile SVG, preview PNG |

<img src="docs/examples.png" alt="A blocky stalker model, a rusted iron texture, and a coffee mug prop, each compiled from text" width="100%">

*Three real outputs, each compiled from a short text source: the stalker mob (model track), the rusted iron tile (texture track), and the coffee mug (prop track, revolved from a 2D profile).*

### `texture` — 2D procedural tiles

A texture is a stack of layers painted in order: `fill`, `noise`, `brick`, `planks`, `scatter`, `veins`, `bevel`, `outline`, and more. The compiler paints a real tile, derives a tangent-space material map, and reports the palette back to the model.

```text
texture "mossy_cobble" size=16 roughness=0.9
fill color=#6b6b6b
noise dark=#55555570 light=#88888870 scale=3 amount=0.6
brick color=#6b6b6b mortar=#3f3f3f w=8 h=5 line=1 jitter=0.18
scatter color=#4a7a3a amount=0.22 seed=3
bevel light=#9a9a9a50 dark=#40404060
```

The material PNG packs **R,G = tangent normal, B = metallic, A = roughness** — the layout a procedural-atlas engine expects. A `recipe.json` preserves the layer stack so the tile can be repainted at another resolution.

### `model` — blocky 3D with animation

A model is coloured boxes grouped into named bones with pivots, plus keyframe animation. The pivot is the joint the bone rotates about, so a shoulder pivot sits at the top of the arm, not its centre.

```text
model "husk_king"
bone body pivot=(0,0,0)
  box from=(-7,0,-4) to=(7,16,4) color=#4a6a3a
bone arm_r parent=body pivot=(-7,15,0)
  box from=(-11,3,-3) to=(-7,16,3) color=#45603a
animation "attack" loop=false
  key arm_r t=0 rot=(0,0,0)
  key arm_r t=0.25 rot=(-120,0,0)
  key arm_r t=0.5 rot=(0,0,0)
```

This is where mobs, bosses, and their attack animations come from. The GLB carries the bones and animation channels; the box-model JSON is a flat list a blocky-mob renderer can load directly.

Keyframes accept the bone and the time in either order — `key arm_r t=0.25 rot=…`, `key arm_r 0.25 rot=…`, or `key 0.25 arm_r rot=…` — plus `at=`/`time=`/`frame=` (frames go through the clip's `fps`).

### `design` / `prop` — smooth parametric 3D

Props are 2D profiles swept into 3D with `extrude`, `revolve`, or `loft`. Hollow objects put the void in the 2D profile, so parts are watertight by construction instead of by luck.

```text
design "Twisted Vase" units=mm
profile shell
  ngon n=6 r=45
  hole ngon n=6 r=45-$wall.thin/0.866
solid body from=shell extrude h=180 twist=240 steps=90
```

Use this track for pipes, brackets, enclosures, mugs, vases, machines, and ruin details. `designbridge.py tokens` lists manufacturing-aware values such as wall thickness, clearances, fillets, screw holes, and print-bed limits.

---

## The prompt is the product

A naive request — *"write an OBJ of a mug"* — fails because the model has to invent coordinates it cannot verify. DesignBridge replaces that with a structured prompt that teaches the model how to answer before it writes a single line.

| Layer | What it does |
|---|---|
| **Role** | Tells the model it cannot see, must not emit mesh data, and will receive a report it can use. |
| **Reasoning ladder** | Function → generating view → construction strategy → dimension anchors → tolerance and wall → verify. Each rung produces a short written answer. |
| **Complete grammar** | Every shape, operation, token, and placement rule. Nothing is left implicit. |
| **Dimension anchors** | Real-world sizes: mug, hand, phone, M3 screw, USB-C, chair, desk, print bed. Sizes become believable. |
| **Failure catalogue** | The six failures that actually happen, with their causes and repairs. |
| **Worked example** | A mug built the right way, with the wall derived from a token and the cavity built by a revolve. |
| **Output contract** | Source goes between `<<<DESIGN` and `>>>`, alone, with no markdown fence and no prose. Whole source every round, never a patch. |
| **Self-check** | Silent questions before sending: are all profiles used, are inner dimensions derived, do the three extents match the committed size, could parts overlap? |
| **Repair protocol** | Fix errors first, judge warnings, compare the views, resend the whole document, change one thing per round. |

The prop prompt is about 11.7k characters; texture and model prompts are about 3k. They fit comfortably in free-tier context windows.

### For models with a shell: `--runnable`

If the AI can execute code — a local agent, a code interpreter, a CI bot — pass `--runnable`. The prompt then tells it to write `design.db`, run `check`, read the report, fix, and repeat until `STATUS: PASS`, then run `build`. That is a complete self-correcting asset agent with only one tool: a shell.

```bash
python3 designbridge.py prompt --kind prop --brief "a wall bracket for a 30mm pipe" --runnable
```

### The parser meets the model halfway

Chat models wrap answers in prose, use curly quotes, add markdown fences, and sometimes write `key: value` when the grammar says `key=value`. The parsers meet them halfway and log every repair, so the model can learn what it did:

- extracts the `<<<DESIGN ... >>>` block
- strips a markdown code fence
- repairs smart quotes in texture and prop sources, plus dashes and full-width punctuation in prop sources
- converts tabs to spaces in prop sources
- accepts `key=value`, `key = value`, and `key: value` in prop sources
- evaluates arithmetic and `$tokens` in prop sources
- suggests the nearest valid token, key, layer, bone, or reference with edit distance
- routes the source to the texture, model, or prop track by its first statement

---

## The feedback is the product

A compiler that only says *"invalid"* is useless to a blind model. DesignBridge reports like a patient reviewer.

```text
==================================================================
DESIGNBRIDGE 0.1.0   design 'bad'   units mm
STATUS: FAIL   1 error(s), 0 warning(s)
==================================================================

ERRORS -- 1 blocking problem(s). Affected solids were not built.
  [ERROR] line 2: wall between hole 1 and the outside of 'p' is 0.50mm - too thin to print
          FIX: keep at least ${wall.thin} = 1.2mm; shrink the hole or grow the outer shape
```

Passing reports add measurements, per-part volumes, and three orthographic views:

```text
MEASUREMENTS
  profiles 2   solids 2   parts 2   triangles 848
  bounding box   93.0 x 80.0 x 95.0 mm   (X x Y x Z)
  volume         79.89 cm^3   (79894 mm^3)
  every part closed   yes
```

The ASCII views are not ordinary wireframes. Each character is a ray fired through the solid, shaded by **how much material it crossed**. A hollow part reads as a bright rim around a dim middle. That single detail is how a model without eyes can tell a vessel from a plug.

```text
VIEWS -- three orthographic views. Shade = material along the ray.
  FRONT  (X right, Z up, looking along Y)
    |:#*++++============++++*#.....|
    |:#*++++============++++*#.....|
    |:#*++++============++++*#*.**.|
```

The report also includes:

- **line-numbered diagnostics** with a concrete fix and a stable code (`WALL`, `SELFX`, `HOLE`, `TOKEN`, `KEY`, `REF`, `MANIFOLD`, `OVERLAP`, …)
- **input repairs**, so the model sees when its formatting was fixed
- **palette and layer order** for textures
- **bone tree, pivots, and animation keys** for models
- **profile previews** that mark the first and last point, so revolve paths can be checked
- **change-since-last-round diffs** via `check --prev last.json --save-stats last.json`

And for you — not the model — `build` exports a real colour preview PNG (or the albedo tile for a texture), and both Studios show it live.

---

## What you get

| Kind | Universal formats | Engine-native |
|---|---|---|
| `texture` | `.png` albedo + `@16x.png` + `_material.png` | `.recipe.json` (repaint in your atlas) |
| `model` | `.glb` (glTF 2.0) + `.obj` | `.boxmodel.json` (bones + cubes + pivots + animation) |
| `prop` | `.glb` + `.stl` + `.obj` + `_profiles.svg` | — |

The GLB is validated: correct header, in-bounds accessors, animations encoded as glTF channels. The box-model JSON is a flat list of bones with pivots and coloured cubes, trivial to load in a blocky-mob renderer.

---

## Architecture

```mermaid
graph TB
    subgraph Humans["Humans"]
        U["Designer or player<br/>browser"]
        DEV["Developer<br/>CLI or CI"]
    end

    subgraph AI["Any text-only model"]
        M["ChatGPT · Gemini · Claude · local 7B<br/>no tool calling required"]
    end

    subgraph Studio["Studio v2"]
        UI["index.html<br/>three.js viewport · branch DAG<br/>prompt workbench · 2D blueprints"]
        SRV["studio_server.py<br/>stdlib HTTP · SQLite WAL"]
        HIST["Projects · branches · commits<br/>chat history · thumbnails"]
    end

    subgraph Core["designbridge.py — single file, stdlib only"]
        P["Prompt compiler<br/>ladder · grammar · anchors · contract"]
        X["Tolerant parser<br/>extract · repair · route"]
        G["Geometry kernel<br/>earcut · extrude · revolve · loft"]
        L["Linter and verifier<br/>manifold · volume · wall · clearance"]
        V["Text reporter<br/>line + fix · measurements · ASCII views"]
        E["Exporters<br/>GLB · OBJ · STL · SVG · PNG · JSON"]
        R["Software renderer<br/>z-buffer PNG · ray-cast ASCII"]
    end

    U --> UI
    UI <--> SRV
    SRV <--> HIST
    SRV --> P
    DEV --> P
    P -->|"engineered prompt"| M
    M -->|"DESIGN source"| X
    U -->|"paste response"| UI
    UI --> X
    X --> G
    G --> L
    L --> V
    V -->|"feedback the model can read"| M
    G --> R
    G --> E
    E --> U
    V --> UI
    R --> UI
```

| Component | Responsibility |
|---|---|
| `designbridge.py` | The whole engine: prompt compiler, parser, geometry kernel, linter, reporters, renderers, exporters, CLI, and built-in Studio v1. |
| `studio_server.py` + `studio/` | Studio v2 server, now a package: thin entry plus focused modules (storage mixins, prompt builders, runbook executor, HTTP API). Imports `designbridge` automatically when present. |
| `ui/` | The Studio browser UI: `index.html` layout, `css/`, and the ordered `js/` chain (01-api … 45-boot) that used to be one 12,000-line file. |
| `index.html` | Studio v2 interface: three.js viewport, commit rail, branch map, orthographic blueprints, prompt workbench, diff/history tabs, settings. |
| `examples/` | Ready-to-check sources for all three tracks. |
| `GEOMETRY_GUIDE.md` | The full how-to-think guide for the parametric prop track. |

---

## Quick start

**Prerequisite:** Python 3.8 or newer for the core. Studio v2 uses modern type hints and needs Python 3.10 or newer. Nothing to `pip install`.

```bash
git clone https://github.com/RCZ88/Weld.git
cd Weld

# Verify the engine, linter, tessellator, PNG writer, and GLB exporter.
python3 designbridge.py selftest
# all good: 11 solids built and measured, 9 bad designs correctly rejected,
# 200 random outlines tessellated exactly
```

Try a real example:

```bash
# Compile and print the report + three ASCII views.
python3 designbridge.py check examples/husk_king.model.db

# Export GLB + OBJ + engine JSON + a real preview PNG.
python3 designbridge.py build examples/husk_king.model.db -o out/
```

Try the other tracks:

```bash
python3 designbridge.py check examples/mossy_cobble.tex.db
python3 designbridge.py build examples/mossy_cobble.tex.db -o out/

python3 designbridge.py check examples/mug.db
python3 designbridge.py build examples/mug.db -o out/
```

Start the built-in Studio:

```bash
python3 designbridge.py serve
# open http://127.0.0.1:8765
```

Start Studio v2:

```bash
python3 studio_server.py --workspace ./workspace
# open http://127.0.0.1:8765
```

---

## Use it with a free-tier chat AI

This is the workflow the project was built for. It needs no API key, no plugin, no function calling, and no vision. The model only needs a text box.

```bash
# 1. Generate the engineered prompt for the asset you want.
python3 designbridge.py prompt --kind model \
  --brief "a 2.4-block-tall moss golem boss with a telegraphed slam" > prompt.txt

# 2. Paste prompt.txt into ChatGPT, Gemini, Claude, or a local model.
#    Copy the source between <<<DESIGN and >>> into golem.model.db.

# 3. Compile it. You get errors, measurements, and three ASCII views.
python3 designbridge.py check golem.model.db

# 4. Paste that report back to the model and ask it to fix the design.
#    Repeat until the report says STATUS: PASS.

# 5. Export real files.
python3 designbridge.py build golem.model.db -o out/
```

Or do the same loop visually in Studio v2:

1. **Step 1 — Copy prompt.** The workbench assembles the current DSL, the compiler report, and your instruction.
2. **Step 2 — Paste response.** Drop the AI's answer into the response box. The parser extracts the design even if it is wrapped in prose.
3. **Compile.** The report and preview update. Fix errors, adjust the prompt, repeat.
4. **Export.** Download GLB, OBJ, STL, JSON, a commit ZIP, or the full repository.

### Paste this into any AI — the guided round

The block below is written to be pasted *into* an AI assistant (a website chat, an IDE agent, anything with a text box) so that IT can guide YOU through DesignBridge. It tells the AI what DesignBridge is, what the loop is, and what to ask you for at each step. Copy everything between the fences and hand it over as the first message of a chat.

```text
You are helping me drive DESIGNBRIDGE — a local, browser-based game-asset
studio that turns short text sources into real files (GLB, OBJ, STL, PNG,
WAV). I run the studio app myself; you never need to open a URL or a tool.
Work with me in this loop:

1. NAME THE GOAL — ask me, in one line, what I want to exist (a mob, a
   texture set, a building, a sound bank, a whole block world).
2. PICK THE DOOR — from my goal, tell me which studio screen to use:
   - one asset  -> the workbench: I copy the STEP 1 prompt and paste it to
     you; you reply with one fenced source document.
   - many assets or the whole library -> AUTOMATE / PLAN STUDIO: I copy
     the plan prompt; you reply with a plan JSON (the prompt teaches the
     ops: create, compile, restyle, resize, world, world.validate ...).
   - a block world -> the WORLD surface, or a plan that places my assets.
   - sounds -> a SOUND BANK: you write `soundbank` documents of named
     cues (thump, whoosh, chime, laser, roar ...) tuned with numbers.
3. ANSWER WITH A COMPLETE DOCUMENT — never a diff or a fragment. Wrap the
   source in one fenced block and send the WHOLE thing every round.
4. READ MY REPORTS BACK — after each paste I will give you the compiler
   report or the plan preview. Treat FAIL lines as your own compile log:
   fix them and resend. Iterate until the report says PASS / clean.
5. MEASURE BEFORE YOU PLACE — before placing library assets in a world,
   ask me for the size read of the candidates so placements are flush and
   scaled right, never guessed.
6. STOP AND ASK — if a name, a folder, a palette or a scope is ambiguous,
   ask me instead of inventing. Exact names only: no fuzzy picks.

Never claim to have exported, saved or compiled anything yourself. I am
your hands; you are my engineer. When we finish a round, tell me which
export format fits my goal (models -> .glb/.json, textures -> .png/.jpg,
sound banks -> .wav zip, everything -> repo zip).

When I paste your reply into the studio's INTAKE, the round lands in the
IMPORT LEDGER (AUTOMATE -> IMPORTS) with each model's destination, and
the studio's UNDO can roll the whole paste back in one step - so tell me
in your reply if a document is meant to REPLACE an existing asset (I
will pick REPLACE for it in the dialog) and sign your batch like:

  "signature": {"by": "ChatGPT", "chat": "the chat link", "note": "what this round is"}
```

The same loop, shown as screenshots: copy the prompt (Plan Studio or Step 1) → paste it to any AI → paste the reply back into the studio (paste box or intake) → read the report with the AI's help → export.

The optional **Direct LLM Relay** sends the prompt straight from the server to an OpenAI-compatible, Gemini, or Ollama endpoint — useful when your browser cannot call the provider because of CORS.

> **No tool calling required.** If the model can type a `<<<DESIGN>>>` block, it can ship an asset. If it can also run a shell, add `--runnable` and let it compile itself.

---

## The Studio

There are two workbenches. Both are local, both save your work, and both export real files.


### The studio, feature by feature — every screenshot below is real

| | |
|---|---|
| **START NEW ASSET** — every track with its own card, the sound bank included. | <img src="docs/new-asset-dialog.png" alt="The START NEW ASSET dialog with VOXEL MODEL, CAD PROP, PBR TEXTURE, STRUCTURE, SOUND BANK and AUTO cards" width="100%"> |
| **THE SOUND BANK CARD** — named cues with one-click PLAY, PLAY ALL, and the WAV download right on the card. What plays is, sample for sample, what the engine downloads. | <img src="docs/sfx-bank-card.png" alt="The SOUND BANK card listing cues with play buttons and a WAV export" width="100%"> |
| **THE PLAN STUDIO** — one screen: the goal, the scope, the fields on the left; the live prompt with its COPY button and the paste-and-RUN box on the right. No tab dance. | <img src="docs/plan-studio.png" alt="The Plan Studio modal: task, presets, scope and fields on the left, the prompt and the paste box on the right" width="100%"> |
| **THE SETTINGS PAGE** — one rail, every scope (engine, global, projects, folders), and per-scope editors: the palette, animation defaults, scoped defaults, the export format mapping, and the world builder's asset-list phase. | <img src="docs/settings-page.png" alt="The settings page with its scope rail and the export format mapping and world builder editors" width="100%"> |
| **THE STUDIO AT 1366 (build 2026.12.5-4)** — the header un-crushed: identity on the left, THE SEARCH BAR flexible in the middle (130px at 1366, 480px at 2560 — it can never be squeezed again), edit actions on the right; the BUILD/SCENE/WORLD/AUTO rail in the bottom dock, with the tab chips riding the dock as a scrollable cluster. Zero overlapping controls, measured at 1280/1366/1920/2560. | <img src="docs/studio-2026.12.5-4.png" alt="The studio at 1366px: clean header with a visible search bar, left cartridge pod, CAD workbench on the right, mode rail and tabs in the bottom dock" width="100%"> |
| **WORLD LIGHTING, BY HAND OR BY AI** — light zones with colour, reach, power, animation, the marker handle and the physical SIZE slider; GO TO flies you there and pings a beacon. | <img src="docs/world-lighting.png" alt="The world builder lighting card with zone rows and size sliders" width="100%"> |
| **EXPORTS THAT SHOW THEIR WORK** — from eight assets up, the export is a job with a count, the current asset, an ETA and a working CANCEL. | <img src="docs/export-hud.png" alt="The export progress HUD showing 1 of 20 exported with a progress bar" width="100%"> |
| **⌘K FROM ANYWHERE** — every action in the studio, searchable. | <img src="docs/command-palette.png" alt="The command palette" width="100%"> |

### Studio v2 — the spatial CAD IDE

```bash
python3 studio_server.py \
  --host 127.0.0.1 \
  --port 8765 \
  --workspace ./workspace
```

Open `http://127.0.0.1:8765`.

- **Three.js viewport** — orbit, zoom, wireframe, auto-rotate, camera presets, animation playback, and thumbnail capture for every commit.
- **Git-style history** — projects, branches, commits, parents, merges. Fork a branch, checkout an old commit, duplicate a project, diff revisions, restore source.
- **Prompt workbench** — edit / new-take / fix modes, include-report and full-DSL context toggles, token estimate, prompt preview, clipboard copy, paste-response, compile.
- **2D orthographic blueprints** — front, side, and top views beside the 3D stage.
- **Diff and history tabs** — see what changed between commits and reuse an earlier prompt.
- **Exports** — GLB, OBJ, STL, JSON, a per-commit ZIP, or a full-repository ZIP with every commit and its report.
- **Direct LLM relay** — OpenAI-compatible, Gemini, or Ollama, configured in Settings.
- **Persistence** — SQLite in WAL mode plus human-readable files on disk. UI settings, layout, API keys, chat history, and thumbnails survive restarts.

Generated workspace:

```text
workspace/
├── studio.db                  # projects, branches, commits, chat, settings
├── settings.json              # redacted settings mirror
└── projects/
    └── <project>/commits/<commit>/
        ├── source.dsl
        ├── report.txt
        ├── meta.json
        ├── mesh.obj
        └── thumb.png
```

> Studio v2 is an evolving front-end. The CLI is the source of truth for compiler diagnostics and production exports. Its 3D viewport is a parametric preview; open the exported GLB for exact geometry.

### Studio v1 — the single-file workbench

```bash
python3 designbridge.py serve
```

Open `http://127.0.0.1:8765`.

- **Left** — assets and a version history saved to disk. Every compile-and-save is a version with a note, timestamp, and pass/fail dot. Click any version to restore its source, report, and preview.
- **Centre** — source editor, note field, Compile / Save, the right AI prompt for the current track, and one-click examples.
- **Right** — a real colour preview rendered by the software rasterizer, plus the feedback report the AI reads.
- **Export** — writes every file format to `export_v<n>/`.

Projects live in `~/designbridge_studio/`. Override with `DESIGNBRIDGE_HOME`.

---

## Language cheat sheet

```text
design "<name>" units=mm          first line of a prop document

profile <name>                    a 2D shape, the source of all 3D
  <shape>                         exactly one outer shape
  hole <shape>                    zero or more holes inside it

solid <name> from=<profile> extrude h=<mm> [taper=<deg>] [twist=<deg>]
solid <name> from=<profile> revolve [angle=<deg>] [segments=<n>]
solid <name> loft from=<profA> to=<profB> h=<mm>

assembly                          optional placement block
  part <solid> [at=(x,y,z)] [rot=(rx,ry,rz)] [scale=<n>] [mirror=x|y|z]

note "<text>"                     record a decision you made on purpose
```

| Shapes | Values |
|---|---|
| `circle r=20` / `circle d=40` | numbers are millimetres: `40`, `40mm`, `2.5` |
| `ellipse rx=40 ry=15` | design tokens: `$wall.std`, `$m3.hole`, `$clear.slip` |
| `rect w=40 h=30 r=3` | arithmetic: `40-$wall.std*2`, `(0,0) (40-2.4,0)` |
| `slot w=18 h=58` | angles in degrees: `rot=(0,90,0)`, `twist=240` |
| `ngon n=6 r=45` | colours: `#rgb`, `#rrggbb`, `#rrggbbaa`, or names |
| `poly (0,0) (80,0) (80,12) ...` | open `path` is only for `revolve` |

A complete mug:

```text
design "Coffee Mug" units=mm
profile body_section
  path (0,0) (40,0) (40,95) (37.6,95) (37.6,4.8) (0,4.8)
solid body from=body_section revolve segments=72
```

80 mm across, 95 mm tall, 2.4 mm wall, 4.8 mm floor — and watertight, because the cavity is part of the revolved profile.

### CLI

| Command | What it does |
|---|---|
| `prompt --kind <texture / model / prop> --brief "..."` | Print the engineered prompt for an AI. Add `--runnable` for agents with a shell. |
| `check <file>` | Compile, lint, measure, render ASCII views, and print the report. `-` reads stdin. |
| `build <file> -o out/` | Export every format for the track. `--force` exports despite errors. |
| `guide` | Print the full how-to-think guide. |
| `tokens` | List every design token and the build volume. |
| `selftest` | Verify geometry, tessellation, linter diagnostics, PNG, and GLB. |
| `serve` | Start the built-in Studio. |

---

## API reference

Studio v2 exposes a small JSON API. Responses are JSON except for thumbnails and file exports, which are binary.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Engine mode, database path. |
| `GET` | `/api/bootstrap` | Full workspace: settings, projects, branches, commits, chat history. |
| `GET` | `/api/settings` | Current UI, storage, and LLM settings. |
| `PUT` | `/api/settings` | Patch and persist settings. |
| `POST` | `/api/projects` | Create a project from `{name, track, brief}`. |
| `POST` | `/api/projects/{id}/duplicate` | Duplicate a project with its full history. |
| `PATCH` | `/api/projects/{id}` | Rename a project. |
| `DELETE` | `/api/projects/{id}` | Delete a project and its artifacts. |
| `POST` | `/api/checkout` | Move HEAD to a commit: `{projectId, commitId}`. |
| `POST` | `/api/branches/fork` | Fork a branch: `{projectId, sourceCommitId, branchName}`. |
| `POST` | `/api/branches/merge` | Merge a commit into `main`: `{projectId, sourceCommitId}`. |
| `POST` | `/api/compile` | Extract DSL from an AI response, compile, and save a commit. |
| `POST` | `/api/llm/run` | Relay a prompt to the configured LLM endpoint. |
| `POST` | `/api/world` | Block worlds: `{action: list \| load \| save \| delete}`. |
| `POST` | `/api/world/apply` | Apply a `db.world.ops.v1` document (preview with `apply:false`). |
| `POST` | `/api/world/prompt` | The world-builder prompt, with your real asset names. |
| `GET` | `/api/stats` | The studio, counted: assets, blocks, colours, lines, per-day series. |
| `POST` | `/api/cleanup` | Scan or remove blank assets, failed-only assets, empty folders. |
| `GET` | `/api/featurebrief` | The feature briefing prompt (what every build type can do). |
| `GET` | `/api/toolsprompt` | The JSON tool-call contract (every format an agent can send). |
| `GET` | `/api/query` | The read side: `what=assets\|tree\|asset\|textures\|locks\|scenes\|worlds\|sources\|automation\|stats`, with `folder`/`track`/`after`/`before`/`day`/`order` filters. |
| `GET` | `/api/export/{project}/{commit}/{fmt}` | Download `glb`, `obj`, `stl`, `json`, or `zip`. |
| `GET` | `/api/export/{project}/repo.zip` | Download the full repository archive. |
| `GET` | `/api/thumb/{project}/{commit}` | Commit thumbnail PNG. |

Compile request:

```json
{
  "projectId": "stalker_mob",
  "mode": "edit",
  "userPrompt": "add shoulder pauldrons",
  "rawAiResponse": "<<<DESIGN ... >>>",
  "autoFork": true,
  "includeReport": true,
  "thumbnail": "data:image/png;base64,..."
}
```

The response is the refreshed workspace state — the same shape as `/api/bootstrap`.

For scripts and agents, the CLI also speaks JSON:

```bash
python3 designbridge.py check design.db --json
```

```json
{
  "kind": "prop",
  "report": "STATUS: FAIL ...",
  "diagnostics": [
    {
      "severity": "error",
      "line": 2,
      "message": "wall between hole 1 and the outside of 'p' is 0.50mm - too thin to print",
      "fix": "keep at least ${wall.thin} = 1.2mm; shrink the hole or grow the outer shape",
      "code": "WALL"
    }
  ],
  "ok": false
}
```

---

## Project structure

```text
.
├── designbridge.py          # compiler, CLI, linter, renderers, exporters, Studio v1
├── studio_server.py         # thin entry: python3 studio_server.py
├── studio/                  # the server: storage mixins, prompts, runbook,
│                            # styles, compile bridge, HTTP API (see
│                            # studio/README_STUDIO.md for the module map)
├── ui/                      # the Studio UI: index.html + css/ + js/ chain
├── index.html               # Studio v2 three.js interface
├── examples/
│   ├── mossy_cobble.tex.db  # texture
│   ├── gold_ore.tex.db      # texture
│   ├── husk_king.model.db   # animated model
│   ├── crate.model.db       # model
│   ├── mug.db               # revolve prop
│   ├── vase.db              # twisted prop
│   ├── bracket.db           # prismatic prop
│   └── box.db               # assembly with lid
├── docs/                   # the screenshots this README shows (all real)
│   ├── studio-v2.png        # the full studio: viewport, rail, workbench
│   ├── new-asset-dialog.png # every track, SFX included
│   ├── sfx-bank-card.png    # the sound bank card: cues, PLAY, WAV
│   ├── plan-studio.png      # PLAN STUDIO: prompt + paste on one screen
│   ├── settings-page.png    # the settings page with its scope rail
│   ├── world-lighting.png   # world lighting zones, size sliders
│   ├── export-hud.png       # the export progress HUD
│   ├── command-palette.png  # ⌘K
│   └── examples.png         # compiled-output samples
├── GEOMETRY_GUIDE.md        # how-to-think for the parametric prop track
├── requirements.txt         # not needed by the stdlib core or studio server
└── README.md
```

Generated at runtime: `out/` for CLI exports, `workspace/` for Studio v2, and `~/designbridge_studio/` for the built-in Studio.

---

## Tech stack

| Component | Technology |
|---|---|
| **Language** | Python 3.8+ for the core, Python 3.10+ for Studio v2 (standard library only) |
| **Geometry** | Custom ear-clipping triangulation with holes, manifold checks, volume and area measurement |
| **3D output** | Custom glTF 2.0 binary writer, OBJ, STL |
| **2D output** | Custom PNG encoder via `zlib`, material-map packer, SVG profile writer |
| **Rendering** | Software z-buffer rasterizer; volumetric ray casting for ASCII views |
| **Studio v1** | `http.server`, JSON files on disk |
| **Studio v2** | `ThreadingHTTPServer`, SQLite WAL, filesystem artifact mirror |
| **Studio UI** | Static HTML, Tailwind CDN, three.js r128 |
| **AI integration** | Prompt compiler, tolerant parser, line-numbered diagnostics, repair protocol |
| **LLM relay** | OpenAI-compatible, Gemini, Ollama |
| **Verification** | Built-in `selftest`: solids, volumes, diagnostics, tessellation, PNG, GLB |

---

## Computer science under the hood

| Concept | Where it is used |
|---|---|
| **Computational geometry** | Polygon area, winding, point-in-polygon, segment intersection, gap measurement |
| **Ear-clipping triangulation** | Converts arbitrary simple polygons with holes into triangles |
| **Hole bridging** | Connects holes to the outer ring so one triangulation handles the whole profile |
| **Mesh topology** | Open-edge and inconsistent-edge checks decide whether a part is watertight |
| **Solid of revolution** | Sweeps a profile around the Z axis, with optional partial angle |
| **Extrusion with taper and twist** | Steps a profile along a path while scaling and rotating it |
| **Lofting** | Blends one cross-section into another |
| **Procedural noise** | Value noise and fractional Brownian motion for texture grain |
| **Alpha compositing** | Layer painting with per-pixel RGBA |
| **Software rasterization** | Projection, z-buffer, Lambert shading, and PNG output without a GPU |
| **Volumetric ray casting** | Each ASCII character accumulates material crossed along a ray |
| **glTF binary serialization** | Chunked GLB, accessors, buffer views, animations, node hierarchy |
| **Quaternion / Euler transforms** | Bone animation channels and part placement |
| **Tolerant parsing** | Sentinel extraction, fence stripping, smart-quote repair, `key: value` |
| **Levenshtein suggestions** | "Did you mean `$wall.std`?" for tokens, keys, and references |
| **Version DAG** | Branches, commits, parents, merge parents, checkout, fork, merge |
| **SQLite WAL** | Durable local storage with concurrent reads |
| **Prompt engineering** | Reasoning ladder, anchors, output contract, self-check, repair loop |
| **Constrained generation** | The model writes a small DSL instead of unverifiable coordinates |
| **HTTP / REST** | A dependency-free local API for the studio and external agents |

---

## Verified

```bash
$ python3 designbridge.py selftest
all good: 11 solids built and measured, 9 bad designs correctly rejected,
200 random outlines tessellated exactly
```

`selftest` is not a smoke test. It checks:

- **11 reference solids** against known volumes: tube, slot, rounded plate, multi-hole plate, concave outline, revolve, partial revolve, loft, twist, taper, ellipse.
- **9 malformed designs** rejected with the correct diagnostic: self-crossing outline, hole outside outline, thin wall, taper that closes the form, unknown token, misspelled key, missing profile, extruding an open path, invalid revolve argument.
- **200 random star-shaped outlines**, with up to four random holes each, tessellated to exact area conservation.
- **A texture** painted to a valid PNG with a non-collapsed palette and a correctly sized material map.
- **A model** exported to a GLB with a valid header, a matching buffer length, every accessor in bounds, and its animation present.
- **Dispatcher routing** for texture, model, and prop sources.

Try it with `-v` to see each check print as it runs.

---

## Design principles

- **2D in, 3D out.** Models reason about flat outlines and boxes far better than volumes. The compiler does the geometry.
- **No 3D booleans.** Hollow props put the hole in the 2D profile, so parts are watertight by construction, not by luck.
- **The feedback is the product.** Errors carry a line number and a concrete fix. The ASCII views are ray casts through material, so a blind model can see inside a part.
- **Teach the model how to think.** The prompt supplies a reasoning ladder, anchors, examples, and a contract — not just a grammar.
- **The model never guesses a unit.** Millimetres, tokens, and dimension anchors keep sizes believable.
- **Text is the source of truth.** DSL in, report out, history on disk. No opaque binary between the model and the result.
- **Zero dependencies is a feature.** The same file runs in an AI sandbox, a bare server, and a locked-down build machine.

---

## Honest limits

- **No 3D booleans.** Assembled prop parts are placed, not fused; overlaps are reported. There are no 3D fillets. Nothing organic — this is the blocky, prismatic, axisymmetric world, which is most of a voxel game.
- **Texture generators are pattern-based.** There is no freehand pixel editing. You compose layers; you do not paint strokes.
- **The preview is flat-shaded.** It is fine for judging form and colour, not for a beauty render. Open the GLB in Blender for that.
- **Studio v2 is evolving.** Its viewport is a parametric preview, and the CLI remains the source of truth for diagnostics and production export.
- **The Studio v2 UI needs a network on first load** for Tailwind and three.js. The compiler does not.
- **No skeletal weights yet.** Box models animate through bone transforms; smooth skinning is on the roadmap.

---

## Roadmap

1. **A vision critic.** Render the GLB, show the PNG to a multimodal model, feed its critique back as text. This is what closes the aesthetic gap.
2. **An MCP server** wrapping `check` and `build`, for AIs that support tools.
3. **A browser helper for free-tier chat UIs.** A bookmarklet or userscript that injects the current prompt and parses the response directly in ChatGPT or Gemini.
4. **More texture generators.** Cellular stone, gradients along normals, tiling checks.
5. **Skeletal weights** for smooth-skinned models. Box models already animate.
6. **STRATA glue.** A tiny Java loader for `.boxmodel.json` and the texture recipe, so assets drop straight into the engine.
7. **A hosted demo** with shareable project links.

---

## FAQ

**Do I need an OpenAI or Gemini API key?**
No. The default workflow is copy/paste between DesignBridge and any chat UI. The direct relay is optional.

**Does the AI need tool calling or function calling?**
No. It only needs to write text. If it also has a shell, `--runnable` lets it compile and repair itself.

**Which models work?**
Any model that can follow a structured prompt: GPT, Gemini, Claude, Llama, Mistral, Qwen, and local Ollama models. Weaker models benefit most from the reasoning ladder and the feedback loop.

**Does it work offline?**
The compiler, CLI, built-in Studio, and Studio v2 server are offline. The Studio v2 browser UI fetches Tailwind and three.js from a CDN on first load.

**Is this a Blender replacement?**
No. It is a generator and a feedback loop. Blender is where you refine, texture, rig, and render the result.

**Can it make organic characters?**
Not yet. It makes blocky mobs, hard-surface props, and axisymmetric vessels. Smooth skinning and organic sculpting are not in scope.

**Why not just ask the model for an OBJ?**
Because coordinate soup is the one thing text models are worst at, and a broken OBJ gives the model nothing to debug. A small DSL plus a compiler plus a text report gives it a chance to be correct.

---

## Contributing

Contributions that keep the project small and sharp are welcome:

- Add an example for a track or a genre.
- Add a `MUSTFAIL` case whenever you add a diagnostic.
- Keep the core and studio server standard-library only.
- Preserve the rule that every error carries a line number and a fix.
- Run `python3 designbridge.py selftest` before opening a pull request.

Good first issues: new texture layers, new prop tokens, better ASCII shading, more glTF validation, and small Studio v2 UX fixes.

---

## License

No `LICENSE` file is present in this repository yet. That means the code is currently “all rights reserved” by default. If you intend to share it, accept contributions, or ship it in a product, add a license first — MIT and Apache-2.0 are common choices.

---

## Acknowledgments

- The **Khronos Group** for the glTF 2.0 specification.
- **three.js** and **Tailwind CSS** for the Studio v2 interface.
- The ear-clipping approach popularized by **Mapbox earcut**, which inspired the triangulation strategy.
- Python's `zlib`, `struct`, `sqlite3`, and `http.server` for making a zero-dependency stack possible.
- Every text model that tried to draw a mesh, failed, and made the case for a compiler.

---

<div align="center">

**Text in. Assets out.**

[Report a bug](https://github.com/RCZ88/Weld/issues) · [Request a feature](https://github.com/RCZ88/Weld/issues) · [Read the geometry guide](GEOMETRY_GUIDE.md)

</div>


## v2.3 — the animation round

Everything in this release answers the STRATA animation review and the
operator's batch wishlist. **Your data is untouched**: no schema changes, no
migrations, and the delivery zip still carries no database files - new
features store their settings in the tables that already exist, and the undo
history lives in `workspace/undo.json`, a file, never a table.

### The grammar grew (backwards compatible)

`socket fist_r bone=arm_r offset=(0,-12,0)` names tip points, so hits and fx
land at the fist instead of the shoulder. `shake <bone> amp= freq=` is
procedural tremor; `spin <bone> axis= rate=` is loop-safe constant rotation.
Animation lines take `mirror=true` (write half a symmetric loop, get the
other half), `close=true dur=` (end on the rest pose, guaranteed), and
`fps=12` (stepped playback - animating on twos). Keys gained `color=#hex`
tint flashes and `visible=false` pops. Events take `socket=`, `offset=`, and
the hit params `dur= radius= dmg= knock= hitstop=`. New eases:
`in_out_back`, `out_elastic`, `in_elastic`, `step`.

### The report has eyes for motion

Every clip now reads back as: a drawn event timeline, the dodge window with
a fairness verdict (TIGHT / FAIR / HEAVY / BOSS), active time and hit
params, the punish window, the biggest joint angle, keys-per-bone against
the budget, the pose at every key, loop-closure status, and - for gaits -
the ground speed the stride actually produces, so feet do not slide.

### The animation lock (folder-scoped, like the style lock)

Say once, on a folder: every model here ships with `idle - low twitchy
breathing`, `walk - quick gait, stride matched to speed`, `death - deflate
and collapse`... The lock is stated in every build prompt for assets in
scope (the model AND its clips arrive in one answer - the seamless
pipeline), restated in every ANIMATE round, and the compile report judges
each revision against it: `[have] idle`, `[MISSING] walk`. Set it in the
ANIMATE dialog, or with the runbook op
`{"op":"anim_lock","level":"folder","path":"mobs","clips":[{"name":"idle","desc":"..."}]}`.

### Batch on everything, including animate

- **One batch prompt, not N.** BATCH NEW ASSETS now builds a single prompt:
  the grammar is stated once per distinct track, the style lock once, the
  briefs as a numbered list. No more N copies of the system briefing.
- **Batch animate.** The ANIMATE dialog has a SINGLE / BATCH toggle. Pick
  the rigs (or a whole folder), copy ONE prompt that teaches the grammar
  once and lists every rig, and paste ONE answer back - each group starts
  with `@asset <name>` and is merged into its own asset. A COVERAGE panel
  reports which rigs are missing which required clips.
- **Duplicate names ask.** Pasting a document whose name matches an existing
  asset used to silently replace its head. Now nothing is written until you
  choose per name: ADD AS NEW VERSION, CREATE A COPY, or SKIP - or apply
  one choice to the whole batch.

### Ctrl+Z / C / X / V for the library

Copy/cut a selection, an asset, or a whole folder (right-click); paste into
the folder with the green ring. Delete, rename, move, copy and folder
renames are all journaled - one Ctrl+Z undoes the whole action, redo
re-applies it. Deleted assets move to `workspace/trash/` with every row
captured, so undo restores them complete with their revision history. The
journal is a JSON file in the workspace; **studio.db is never restructured
by an undo**.

### Feel upgrades in the viewport

Playback speed (0.25x-2x, persisted) scales the clock, the events and the
fx. `hitstop=` freezes the attacker on the frame for a beat - the biggest
feel booster there is. Trails and beams follow the bone they were fired
from. sfx cues are synthesized per NAME now: `sfx_slam_heavy` is a low
frequency drop with a noise thump, `sfx_swing_heavy` a filtered noise
sweep, `sfx_footstep_a` a short thud - ten voices keyed off the cue's name,
zero audio files. The style-lock note in BUILD collapsed to one line with a
chevron and a DISMISS that remembers what it dismissed.

### Runbook ops

`move_folder` (rename/move a folder, everything under it follows, keeping
sub-paths), `anim_lock` (set the required-clip lock for a scope), and
`animate` now takes `assets` (many rigs, `@asset` groups in one step).
