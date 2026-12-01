# DesignBridge Studio — Changelog

Versions are `YYYY.MM.DD-N` (N = subversion within the day). The same
stamp shows in the UI header, `/api/health`, and `/api/changelog`, so
"which build is running?" always has one answer.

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
