# THE UI/UX REVIEW (2026.12.20-11) — the whole project, honestly

"REVIEW THE ENTIRE PROJECT AS A WHOLE AND REVIEW WHAT ARE THE IMPROVEMENTS
THAT CAN BE MADE TO IMPROVE THE UI UX... SO THAT IT'S MORE CLEAN AND HAS
QOL... BUILD AT LEAST 1-2 QOL ADDITIONS... AND JUST REVIEW THINGS AND FIND
THINGS TO IMPROVE UPON TO MAKE THE SYSTEM RUN SMOOTHER."

This is that review: what the studio's UI is today, what was shipped in this
round, and the ranked backlog of what should change next. Every claim names
its file and line; nothing here is a feeling.

---

## 1. What the studio's UI is today — the honest inventory

**The layout.** A full-viewport 3D stage with floating glass HUD surfaces
(index.html): header (z-30, index.html:144-312), left pod (z-20, :319-598),
right slab (z-20, :603-1873), bottom dock (z-30, :1980-2195), ~35 modal
surfaces on a documented z-ladder (studio.css:938-960 — 250 batch-mapping →
340 locks → 420 ask → 480 ctx → 500 toasts → 400 boot).

**The strengths (do not touch these).**
- Progress honesty: the busy bar with "12 / 40" counts (03-ui-kit.js:45-66),
  the export HUD, the boot veil — long operations say what they are doing.
- Undo breadth: server-journaled, one action ledger, per-row reversibility
  flags (studio/storage/actions.py).
- Error plumbing: the header badge → the draggable error center drawer with
  MODEL and SYSTEM feeds, copy/fix doors per row (99-error-center.js).
- The command palette (Ctrl+K) with lenient fuzzy matching over ~50 commands
  (17-wiring.js:1141-1246).
- The empty states, the toasts that survive modals (z-500), the tactile
  press physics (studio.css:34-38), the CONTROLS page with a remapper.

**The weaknesses this review found** (each verified in code):
1. **The palette was mouse-only** — items had click handlers, no keydown on
   the input (17-wiring.js:1281-1292, pre-2026.12.20-11). Type to filter,
   then a pointer grab to run.
2. **The shortcuts page lied.** "If it is written here, it is true"
   (100-controls.js:15-16) listed CTRL+S (:76) and P (:104); index.html:489
   advertised H — none of the three existed (17-wiring.js:1302-1332 had no
   such handlers). And the page itself was unreachable from the palette.
3. **No reopen orientation.** The only recents signals were a 30-second NEW
   dot (15-render.js:48, markFresh ids ms=30000), a manual sort and the
   calendar. "Where did I leave off?" after a reload or an overnight
   automation run had no answer at the library surface.
4. **Per-card health was invisible.** A failing asset silently loses its
   thumbnail (15-render.js:215-220 renders thumbs only when
   head.status === 'PASS') and no per-card error pip exists — in a
   200-asset library you must open the error center to find the broken
   ones.
5. **Modal radius drift**: [24px]/[26px]/[28px] mixed across modals
   (69:49, 100:128, index.html:604/2201/2275); ~12 arbitrary font steps
   between 8 and 11px; only 5 real design tokens in :root.
6. **The frozen-Tailwind fragility** (documented in studio.css:918-935):
   a class missing from the precompiled snapshot renders as nothing, and it
   has shipped half-invisible controls more than once.
7. **World-mode dual-fire keys**: 63-world-builder.js:1010 never stops
   propagation, so 1-4 also fire camera presets and R rotates the block AND
   toggles auto-rotate (17-wiring.js:1323-1331).
8. **Per-stop automation paste loop**: every relay/prompt/role/restyle stop
   is COPY → AI → paste → CONTINUE (48-plan-runner.js:37-62) — several
   clicks per stop, several stops per round.

---

## 2. What this round shipped (the QOL additions)

### QOL 1 — The command palette became a real keyboard hub
17-wiring.js (2026.12.20-11): arrows/Enter/Home/End navigate and run, a
RECENT tier (localStorage `db.cmd.recents.v1`, 6 deep) sits above the full
list when the query is empty, the selection follows the filter, and three
missing doors joined the list (CHECK MY WORK, THE PERFORMANCE RECORDER,
CONTROLS). Keyboard fluency for the muscle-memory workflow.

### QOL 2 — The changed-since-you-left shelf
117-recents.js + index.html `#recents-shelf`: this browser stamps its last
visit; every asset whose fresh touch (updatedAt) is newer than the stamp
lists as a one-click chip — "2 changed since you left" with age labels.
Dismiss re-stamps. The reopen ritual and the post-automation review now
have a surface.

### QOL 3 — The honest shortcuts
- **CTRL+S** saves the working draft: the SOURCE editor when it holds one,
  else the workbench cassette — exactly what COMMIT EDIT / COMPILE press.
- **H** folds the hardware buffer (the title index.html:489 always claimed).
- **P** opens the prompt palette (the kbd hint 17-wiring.js:1206 always
  claimed).
- **?** opens the CONTROLS page from anywhere.
The page that says "if it is written here, it is true" is true again.

### QOL 4 — CHECK MY WORK (the self-check, as a UI door)
115-selfcheck.js + the SELF-CHECK key beside EXPORT: the
strata.selfcheck.v1 review as a card — verdict, named tests with evidence,
measures in voxels AND metres, the rendered turnaround, coverage, palette,
symmetry, the ASCII footprint, bank telemetry — with COPY REPORT FOR THE AI.
The same JSON serves the plan op and the MCP tool; the operator just gets
the version with pictures.

### QOL 5 — The performance recorder as a first-class panel
116-perf-rec.js + `#hw-perf-btn` + the PERFORMANCE RECORDER command:
30s / 60s / 5 min windows or UNLIMITED background capture, machine
fingerprints on both halves, persisted sessions with per-op mean/p50/p95,
and a REPORT view. "How fast is this machine" is now a question with a
file for an answer.

### And the speed work underneath (not QOL features, but QOL)
- Server: mesh payloads cached per (revision, library generation) — a
  re-open of the same asset is a dict lookup; the human-readable report is
  no longer built on the viewport path (it was ~half the bill);
  library_bank_defs memoized. Measured on this build machine: a mid-size
  prop's mesh_json went 118 ms → 52 ms cold, ~0 ms warm.
- Client: the stage keeps parsed mesh payloads with ETag revalidation
  (05-stage-core.js) — always correct after mapping changes, never
  re-parsed twice; boot loads the asset + palettes + the seven meta reads
  as ONE parallel wave (45-boot.js, 39-textures-slots.js) and the prompt
  preview no longer blocks the first painted stage.

---

## 3. The ranked backlog (found, verified, deliberately not this round)

1. **Per-card health pip** (cheap, high value): a red pip + error count on
   each library card, opening the error center scoped to that asset. The
   data is already in the loaded head; only 15-render.js's card template
   and a click handler are missing. The thumbnail-loss rule
   (15-render.js:215-220) should also be softened to render a failure
   glyph instead of nothing.
2. **The per-stop automation loop** (48-plan-runner.js:37-62): Enter =
   continue when the paste well is non-empty, auto-copy the next stop's
   prompt on continue. Halves the clicks per relay round. A stretch tier
   could run stops through the configured providers (109-settings-providers)
   when the operator opts in.
3. **Design-token pass** (medium): one radius token for modals, a real type
   scale (the ~12 arbitrary font steps collapse to 6), :root carries them.
   Touches many files; do it as its own round with the visual audit gate.
4. **World-mode key isolation** (63-world-builder.js:1010): stop propagation
   so 1-7 and R mean what the world canvas says they mean.
5. **The frozen-Tailwind gate**: a build-time check that every class in
   the HTML/JS exists in the compiled sheet, so "half-invisible control"
   can never ship again. The audit script exists
   (tools/patch_tailwind_fallback.py); the gate needs to run in verify_all.
6. **Palette auto-registry**: generate part of the command list from the
   window registry (73-windows.js:720/752) so a new surface can never drift
   out of the palette.
7. **Ctrl+A select-all + an EXPORT shortcut** — the selbar's ALL button and
   the export menu are mouse-only today.

---

## 4. The one-line verdict

The studio's bones are unusually good — progress honesty, undo breadth,
error plumbing, a documented z-ladder and design intent everywhere. The
friction was never structure; it was the last mile of fluency (keyboard,
reopen orientation, honest docs) and the cost of the basics (opening a
model). This round spent itself exactly there, and the backlog above is
ranked by the same standard.
