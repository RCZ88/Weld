# DesignBridge Studio — Changelog

Versions are `YYYY.MM.DD-N` (N = subversion within the day). The same
stamp shows in the UI header, `/api/health`, and `/api/changelog`, so
"which build is running?" always has one answer.

## 2026.12.2-1 — the world builder, the daylight channel, the numbers made real

### Fixed
- **The compiler rejected the keyframes half the models write.** The
  grammar taught `key bone t=0.25`, but time-first form (`key 0.25 bone`)
  parsed the TIME as the bone name and failed with "keyframe targets
  unknown bone '0'". The key parser now sorts bare words into bone and
  time in either order, takes `time=` and `frame=` (through the clip's
  fps) as aliases, and still gives a helpful error for a near-miss bone.
- **A building's exterior rendered black in the LIGHT mode however bright
  the sun slider was.** Two causes, both real: the light grid only
  carried emitter light (no sky), and a structure fills its own bounding
  box so there was no exterior air cell to be sky-lit anyway. The server
  now propagates a Minecraft-style sky channel (full level over open
  sky, seeping under eaves at -1 per step), the survey counts a stand
  lit when EITHER channel lights it, and the client reads the brighter
  of the two - with the world outside the grid counted as full day.
  **SUN POWER now scales the sky channel in the LIGHT mode**, and the
  mode turns the display sun on by itself (the studio rig it dims to
  1.5% left nothing to illuminate a correctly-baked exterior).
- **The BULK bar pushed COPY FULL and RUN AI out of the card.** It was
  injected INTO the button row; four chips plus a folder picker plus a
  growing note shoved the buttons past the card edge, unclickable. It is
  its own full-width row above the buttons now, with a fixed two-line
  shape: switching THIS ASSET / SELECTED / AI PICKS / FOLDER, or ticking
  assets, no longer moves anything else by a pixel.
- **The left pod ran through the bottom dock.** It ends above it now,
  with the same margin as the right slab.

### Added — the WORLD BUILDER
- **A third stage mode: BUILD | SCENE | WORLD.** Minecraft-style block
  construction on a big canvas (up to 192 × 96 × 192). Click a face to
  place, right-click to erase, R to turn the form, tools 1-5 are place /
  erase / paint / pick / fill (press-drag a rectangle), ctrl+Z walks
  back through edits. All twelve Core forms render true (slopes are
  wedges, slope_corner a pyramid), one merged mesh per material.
- **Library assets stand in the world** — ADD ASSET places any model,
  prop or structure on the ground; drag to move; both blocks and
  placements save with the world.
- **The AI's door is the world ops JSON** (`db.world.ops.v1`): fill /
  place / erase / paint / clear / asset / unasset, plus size, materials
  and sun, previewed then applied. `POST /api/world` (list / load /
  save / delete), `/api/world/apply`, and the WORLD PROMPT in the shelf
  that teaches the format with your real asset names.
- **A `world` plan op** builds or edits a world inside a plan.

### Added — the numbers
- **Dates on assets, and by them.** SHOW DATES ON CARDS puts the age of
  every asset on its row (hover for the full stamps); FILTER BY DATE
  (today / 7 days / since / until / on a date) filters the library, with
  a chip that says it is on. NEWEST / OLDEST sorts already existed; the
  read side gained `&after= / &before= / &day= / &order=` so an agent
  can select by date too.
- **THE STATISTICS SCREEN** (⌘K → Statistics): assets by track,
  revisions and pass rate, blocks in buildings (by form), model boxes,
  distinct colours, lines of source (heads and all revisions), world
  blocks, automation runs, and the per-day series of what was built.
  COPY FOR AI hands the same numbers to a model. `GET /api/stats`.
- **THE HARDWARE READOUT IS REAL.** The fake "128 MB VRAM" ceiling and
  the invented "MB/s BUS" are gone: FPS and frame time measured in the
  render loop (worst frame tracked), draw calls, triangles, geometries,
  textures and shader programs from `renderer.info`, the GPU name from
  the WebGL debug extension, and the JS heap from `performance.memory`.
  Three sections, each folds on its own, fold state persists.
- **THE CLEANUP DOOR** (the broom beside sort, or ⌘K): blank assets
  (still on their seeded starter, or never compiled), failed-only
  assets, and empty folders - listed with reasons, ticked by default,
  gone on your word, one ctrl+z for the assets. `POST /api/cleanup`
  (scan / apply); a `cleanup` plan op does the same inside a plan.

### Added — the briefings and the JSON contract
- **THE FEATURE BRIEFING** (prompt shelf, step 2): the whole studio,
  feature by feature - what every build type can do, which doors exist,
  what is bulk, what is JSON. The briefing for an AI that will drive
  the app, not just write one asset. `GET /api/featurebrief`.
- **EVERY JSON YOU CAN SEND** (prompt shelf, step 3): the tool-call
  contract - plan ops, world ops, the slot map, pick and rename, the
  GET read side, settings and locks as plan steps. `GET /api/toolsprompt`.
- **Five new plan ops**: `style_lock` (set/clear per scope), `settings`
  (styleLock, targetSize, lightCfg, ...), `world`, `cleanup`, and
  `delete` (journaled - one ctrl+z brings them back). Everything a
  human can click now has a JSON.
- **The three BUILD steps fold** (Say what you want / Hand it to your
  AI / Paste the reply back), and the fold state persists.
- `GET /api/query` gained `what=worlds` and `what=stats`, plus the date
  filters above. The worlds table is created with IF NOT EXISTS on
  first use; no existing table or row is altered, and the bundle still
  ships no database file.

## 2026.12.1-2 — the locks page, forward; the folder menu, styling

### Fixed
- **The LOCKS page was behind every other menu, and could not be
  closed.** Its layer class (`z-[265]`) was invented after the
  precompiled Tailwind snapshot was frozen, so it never existed in the
  CSS: the page rendered with NO z-index at all and stacked under the
  pods, its close button buried behind them. The whole overlay ladder
  (250 / 260 / 265 / 270 / 280 / 290) is now hand-compiled into
  studio.css, and the locks page owns the top rung — `z-[340]`, above
  every dialog in the app.
- **The locks page's STYLE LOCK and ANIMATION LOCK cards had no
  borders and no tint** — eight more classes the snapshot never
  contained, silently invisible. All eight compile now, so the two
  cards read as the amber and sky cards they were designed to be.
- **The automate modals (history, sources, changelog) were on the same
  missing rung** (`z-[270]`) — they worked only because they happened
  to be appended late in the DOM. They now have a real layer.
- **Toasts were buried by every full-screen dialog.** A toast fired by
  a SAVE inside a modal appeared behind that modal's own backdrop.
  The toast stack now sits above every overlay (z-500).

### Added
- **The locks page can actually be closed, three ways**: a labelled
  CLOSE button in the header (was a 24px icon in the dead layer), a
  DONE button in a new footer, and Esc / backdrop click as before.
- **Right-click a folder → "Style palette for this folder…"** — the
  folder's own art direction, without hunting through SETUP:
  - *Open this folder's style config* jumps the LOCKS page straight to
    that folder's scope (style lock, animation lock, scoped defaults).
  - *Edit the style lock text…* is the one-dialog path: the current
    dir:-scoped lock prefilled, saved back to the same scope, with the
    full locks page one click away from inside the dialog.
  - *Clear this folder's style lock* confirms and reverts the folder to
    the broader locks.
  - The menu row shows a `locked` hint when the folder already carries
    its own lock.
- **Every SETUP card minimizes.** The STYLE LOCK and STYLE SPEC cards
  carry long bodies (the lock text, the parsed palette and rules); each
  card now has a "–" in its header that folds just that card — the
  group's own collapse stays for folding everything at once. Folded
  state persists with the other UI settings.
- **THE FEATURE MATRIX — what every build type can do.** Four build
  types share one studio, and what each CAN do ("can a prop have
  animation?", "which types can I batch texture?") was only ever
  written inside prompts meant for an AI. Now it is a screen: every
  capability grouped (geometry, colour & texture, motion & FX,
  studio-wide), each with the exact place in the UI that owns it, and
  a column per build type with yes / partly / not-this-grammar marks.
  A track column doubles as a filter — click MODEL and the matrix
  becomes the MODEL feature list. Doors: ⌘K ("What each build type can
  do"), the FEATURES chip on the SETUP track card (opens on whatever
  the open asset resolves to), a link under the new-asset track cards,
  and "What can a … do?" on an asset's right-click.

## 2026.12.1-1 — the automation, seen; the read side, asked

### Fixed
- **Batch texture mapping could not be closed.** The dialog's own
  `display:flex` rule (an ID selector) outranked Tailwind's `.hidden`
  class, so CLOSE and Esc changed nothing. Hidden state now wins with
  force, for every centred dialog.
- **"New project from a folder…" threw `run is not a function`.** The
  project menu and the scene asset picker used the ctx-menu's older
  `onPick` callback name, which the menu no longer called. The menu
  honours both names now; a row that does nothing is fixed by one word.
- **Scene mode: ADD AN ASSET placed nothing.** Same root cause (`onPick`),
  plus the picker itself was a text list. It is now a thumbnail grid —
  the rendered head revision of every placeable asset, with a filter and
  a NO MESH badge for assets that cannot stand on the stage.
- **The realistic LIGHT mode painted whole rooms black.** It was honest
  (level 0 IS dark) and unusable. The BRIGHT panel (below) keeps the
  honesty and fixes the readability.

### Added — the BRIGHT panel (VIEW pod)
- **EXPOSURE** — the renderer's tone-mapping exposure, 0.2× to 3×.
- **SUN POWER** — how strong a day is; scales the sun and the sky fill.
- **LIT LIFT** — the ambient floor the realistic LIGHT mode leaves in
  unlit cells (was hard-coded at 1.5%, now 2%–45%).
- **LIT CURVE** — the light→brightness curve exponent (was 1.6).
- All four persist with the other UI settings, and RESET is one click.

### Added — the plan runner, un-stuck
- **RUN 1 STEP** on every multi-step page: walk a plan one step at a
  time instead of a page at a time.
- **BACK / NEXT** on every page, and every rail page is clickable,
  including the ones ahead — the runner is a walker, not a prison.
- **Failed pages show their error inside the runner**, with COPY THE
  ERROR FOR YOUR AI and RETRY. An error you cannot copy is an error
  your AI never sees.
- **COPY REPORT** on every page: what ran, what failed, the library
  state, as one JSON block.
- **RUN A PLAN carries the prompt that writes the plan**: COPY THE PLAN
  PROMPT and PASTE FROM CLIPBOARD live inside the paste dialog. The
  whole round trip happens in one popup.
- **askText/askConfirm dialogs can carry action buttons** — the
  mechanism the above is built on, available to every door.

### Added — the automation history
- Every executed plan page is logged server-side (new `automation_log`
  table; created with IF NOT EXISTS, nothing existing is touched):
  when, what kind, the summary, every step's outcome, the counts.
- **HISTORY** (AUTOMATE panel): the log, newest first, with progress
  bars per entry, expandable step lists, and COPY FOR THE AI.
- The panel carries a live summary: N automations, X/Y steps, % done.
- `GET /api/automation/history?limit=N` and `POST` with
  `{"action":"clear"}` for agents and curl.

### Added — signatures and SOURCES (the trademark)
- A plan may sign itself:
  `{"signature":{"by":"model name","chat":"link","note":"…"}}`.
- The signature rides the history entry AND is stamped onto every asset
  the plan touched (provenance, kept in asset meta).
- **SOURCES** (AUTOMATE panel): which asset came from which AI, with the
  chat link one click away. `GET /api/sources` returns the same.
- The plan prompt teaches the signature and asks for it.

### Added — the read side of the API (GET, for agents)
- **`GET /api/query`** — ask without changing anything:
  - `?what=assets` (filter by name/folder/track) — the asset list
  - `?what=tree` — the folder arrangement, every folder with its assets
  - `?what=asset&name=X` — one asset: slots, bindings, anim lock,
    provenance, and `exists:false` when it is not there
  - `?what=textures` / `?what=locks` / `?what=scenes` /
    `?what=sources` / `?what=automation`
  - `?q={"what":"assets","folder":"mobs"}` — the whole question as one
    JSON blob, for agents that prefer it
- **The `find` plan op** — the same answers inside a plan:
  `{"op":"find","assets":["mob_a","boss"]}` tests existence per name;
  `{"op":"find","folder":"mobs"}` lists what lives there. Read-only in
  preview AND apply; the report names what is missing. Taught in the
  plan prompt under "THE LOOK-UP OP".

### Added — the LOCKS page
- One page for every lock and scoped config: style locks by scope
  (studio / project / folder), animation locks by scope (with each
  required clip's description), and the scoped defaults
  (slot_bindings, blockshape, target size).
- Edit and clear in place; a resolver at the top answers "which locks
  land on THIS asset, and from where".
- Reachable from the SETUP style-lock card (ALL LOCKS), the ANIMATE
  dialog's lock card, and the command palette.

### Added — the BULK bar (batch, inside the prompt)
- The prompt's own card carries a bulk row now:
  - **THIS ASSET** — the classic single prompt (default)
  - **SELECTED (N)** — one batch prompt for everything ticked in the
    library: the human picks
  - **AI PICKS** — the plan prompt: the AI's JSON names what it touches
  - **FOLDER** — one batch prompt for everything under a folder
- COPY FULL copies whichever prompt the chip says. No separate batch
  place to remember.

### Added — the project palette, navigable
- The counts (N block types, N materials, …) are buttons: click to
  scroll to the section and flash it.
- Block type chips list the assets using them, each clickable.
- **A MAPPING section**: every model and prop with its colour slots and
  the texture each wears — which model, which texture, at a glance.
- Click opens, ctrl-click and middle-click open without closing the
  sheet, throughout.

### Housekeeping
- `automation_log` is a new table, created on first use; no existing
  table or row is altered, and the user's database is never touched by
  the bundle (the delivery zip contains no DB files, as before).

## 2026.11.30-3 — data safety, the CAD/AUTOMATE sidebar, batch mapping

- Rotating workspace backups (boot + timer), disk→DB rebuild,
  `--backup-now` / `--restore-backup` / `--list-backups` CLI.
- The delivery zip no longer contains any SQL DB file.
- CAD engine and AUTOMATE share one right pod behind a toggle; prompts
  became a real tab plus a palette popup (Ctrl+K style).
- Single/batch toggles in the doors; per-asset batch texture mapping
  builder with preview-then-apply.
- Full-height left pod, foldable hardware buffer, responsive fit.

## 2026.11.30-2 and earlier

- The animation grammar round: sockets, hit data, the animation report
  in the compile output, per-clip scrubbing, SFX cues, VFX timeline.
- Clipboard for files/models/folders: Ctrl+Z/C/X/V with undo/redo.
- Directory operations from JSON (folder, move, move_folder) and the
  scoped animation lock with clip descriptions.
- Intake overwrite protection: a name collision asks — replace, new
  copy, or new version — instead of silently replacing.
- Freshly inserted batch assets flash in the library (reveal-flash).
- Modular studio package (studio/), action-JSON envelope protocol with
  human-in-the-loop stops, plan runner pages.
