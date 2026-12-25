# QA REPORT — flora pipeline prototypes and geometry system

Date: 2026-12-4 · Everything below was produced by running the code in this
bundle; no claim is based on a compile alone.

## 0z5. QA log — 2026.12.25-10 (the workbench round)

| suite | command | result |
|---|---|---|
| this build's verifier | `python3 checks/verify_v62_workbench_round.py 8901` | **85 passed, 0 failed** |
| live browser audit (Playwright, real pointer) | sections 1-3 + the picker harness | **13/13 + 15/15 + 6/6 + 42/42 = 76/76** |
| full regression battery | `python3 checks/verify_all.py 8901` | **58 passed, 0 failed** |
| recent rounds' verifiers | v54 · v55 · v56 · v57 · v58 · v59 | **all green** (v52/v61 pins advanced with the shipped build; v59's setup-prompt drift check made port-stable) |
| prompt ops | `python3 checks/verify_prompt_ops.py` | **ALL OPS TESTS PASSED** |
| the shared ledger gate | `python3 checks/verify_v43_shared_ledger.py` | **PASS** |
| the self-check bundle gate | `python3 tools/build_selfcheck_bundle.py --check` | **IN SYNC** (client-only round - no compiler changed) |
| offline stylesheet gate | `python3 tools/patch_tailwind_fallback.py --check` | **OK (340 utilities regenerated)** |
| the setup prompt files gate | `python3 tools/export_prompt_files.py --check` | **IN SYNC (44 files, build 2026.12.25-10)** |
| js syntax sweep | `node --check` on 48 · 91 · 73 · 111 | OK |

The workbench round's findings, all verified by DRIVING THE REAL UI:

- **RESIZE (real mouse, not synthetic)**: a genuine SE-corner drag on
  the settings card grew it and persisted `{w,h,blur}` in one record;
  the first cut hung the handles OUTSIDE the card where the rounded
  corner + overflow hidden clipped the corner crescent away - a real
  pointer fell through to the backdrop (synthetic events bypass
  hit-testing, which is exactly why the harness first missed it). The
  second cut let `dbWinToAbsolute` re-write `min(92vh, ...)` over a
  lifted cap, so a second resize DRAGGED THE HEIGHT DOWN (832px +28
  landed at 828); a resize-wired card never gets that cap back.
- **Z-ORDER**: the counter originally started at 281, below the modals'
  own class z's (settings z-[330], ask z-[420]) - dbWinRaise silently
  SKIPPED windows whose class z was already above it, so a freshly
  opened popup was born UNDER the last-clicked one. The counter starts
  at 500 now and RAISE ON SHOW makes an opening panel the active one.
- **THE DOCK SABOTAGE (months old, caught live)**: a 2026.12.18-6 rule
  `#dock-anim-cluster .flex-1 { min-width: 0 }` hit the timeline track
  (it is a .flex-1 too), silently zeroing the 200px floor a rule ten
  lines below was written to guarantee. The operator's "THE LINE OF
  TIMELINE DOESN'T FIT" was that sabotage; the floor never applied
  once. The blanket exempts the track; the id rule is the one
  authority; at 1100px the audit measures the timeline at its floor
  with zero dock overflow.
- **THE COMPOSER**: STEP-1 strip + `COPY THE HANDOFF FOR YOUR AI` live
  beside the paste box; the WHAT THE PROMPT CONTAINS card lists every
  section with live facts; LOAD THE REAL TEXT fetches the actual
  digest and splits it by the server builder's own headings; every
  section gains a size badge and a VIEW excerpt. Footer digest door
  removed while the composer shows.
- **THE OPEN-FLOW GATES**: a same-id plan warns (SAME AUTOMATION
  DETECTED) and SEPARATE rewrites the taskGroupId to a fresh mint;
  a second plan while one is open and unfinished queues behind it
  (ANOTHER PLAN IS ALREADY OPEN), the queue chip parks it, and the
  chip opens it; a mid-run open can only queue or bring the runner
  front - there is no replace.
- **THE SEQUENCE PICKER** pops UP from the dock, mirrors the clip
  picker's chrome, and hover shows the step-chain DISPLAY first, with
  per-step speed/wait/hold/fx/sfx and an honest red `missing` mark for
  a clip the rig lost.

## 0z3. QA log — 2026.12.21-4 (the playback round)

| suite | command | result |
|---|---|---|
| this build's verifier | `python3 checks/verify_v53_bank_playback.py` | **41 passed, 0 failed** |
| previous rounds' verifiers | `python3 checks/verify_v50_flora_fx_formats_selfcheck.py` | **93 passed, 0 failed** |
| | `python3 checks/verify_v51_load_honesty.py` | **47 passed, 0 failed** |
| | `python3 checks/verify_v52_copy_neutral_packer.py` | **49 passed, 0 failed** |
| | `python3 checks/verify_v49_ai_eyes_perf.py 8790` (live server) | **73 passed, 0 failed** |
| full regression battery | `python3 checks/verify_all.py 8790` (live server) | **50 passed, 0 failed** |
| prompt ops | `python3 checks/verify_prompt_ops.py` | **ALL OPS TESTS PASSED** |
| the shared ledger gate | `python3 checks/verify_v43_shared_ledger.py` | **PASS** (the -3 evidence folder, shipped without its index entry, is indexed with this round) |
| the self-check bundle gate | `python3 tools/build_selfcheck_bundle.py --check` | **IN SYNC** (client-only round — no compiler changed) |
| offline stylesheet gate | `python3 tools/patch_tailwind_fallback.py --check` | **OK (291 utilities regenerated)** |
| js syntax sweep | `node --check` on the 2 touched client files (102, 05) | OK |
| the live door | the probe banks through `/api/intake` + `/api/mesh` | **filed PASS; cues/effects served; the showcase directive rides the payload while the stage stays standalone** |

The five operator complaints, verified by DRIVING THE REAL MODULE (the
harness loads the actual 102-bank-tab.js into a DOM-stubbed context and
clicks its own buttons):

- **"WHY IS IT NOT PLAYING / IT JUST PLAYS THE MODEL'S ANIMATION"** —
  a bank whose showcase directive names a host AND a clip opens with
  `__bankHost === null` (the auto-seed is gone, asserted); PLAY then
  fires BOTH of the bank's own cues with no model involved, ends itself
  back at the play icon, and the toast says "BANK PLAYING ·
  standalone - no model". Over the live door: `example=press` with no
  such model answers `exampleMissing: true` with the hint "the stage
  shows the bank's own display instead" — and nothing hijacks PLAY.
- **"THE THING THAT IS SELECTED"** — select `cue_2` in the EFFECT
  picker, click PLAY, and exactly one fire happens (cue_2, nothing
  else); the PLAY tooltip states the contract before the click
  ("Play the SELECTED cue 'cue_2'").
- **"SWITCH BETWEEN THE MULTIPLE VFX / DEFAULT SEPARATED"** — the
  picker lists "(all 2 cues)" plus every cue by name; the cue cards
  wear the selection ring; one bank carrying many named cues stays a
  library (the export already ships one file per effect) and now has
  the switch.
- **"WHEN I SELECT NO MODEL IT SHOULD UPDATE"** — after attaching a
  host, picking "(no host)" runs the standalone rebuild door and the
  host is gone (`__bankHost === null`, calls ≥ 1, asserted).
- **"THE VFX FOR THE ANIMATION, NOT PART OF THE VFX INFRASTRUCTURE"** —
  SYNC with a clip whose events name NONE of the cues is REFUSED
  (toast "SYNC HAS NOTHING TO FIRE", the icon never moves); a wired
  clip plays the cue at its event frame ("SYNC PLAYING · 1/2 cue(s)
  wired"); and the model side keeps its binding — a sequence step's
  fx/sfx now anchor on the rig's own centre instead of the bare
  stage-centre fallback.

## 0z2. QA log — 2026.12.21-3 (the copyable-errors / neutral-packer / stage-and-step round)

| suite | command | result |
|---|---|---|
| this build's verifier | `python3 checks/verify_v52_copy_neutral_packer.py` | **49 passed, 0 failed** |
| previous rounds' verifiers | `python3 checks/verify_v50_flora_fx_formats_selfcheck.py` | **93 passed, 0 failed** |
| | `python3 checks/verify_v51_load_honesty.py` | **47 passed, 0 failed** |
| | `python3 checks/verify_v49_ai_eyes_perf.py 8790` (live server) | **73 passed, 0 failed** |
| full regression battery | `python3 checks/verify_all.py 8790` (live server) | **48 passed, 0 failed** |
| prompt ops | `python3 checks/verify_prompt_ops.py` | **ALL OPS TESTS PASSED** |
| the self-check bundle gate | `python3 tools/build_selfcheck_bundle.py --check` | **IN SYNC** |
| offline stylesheet gate | `python3 tools/patch_tailwind_fallback.py --check` | **OK (290 utilities regenerated)** |
| js syntax sweep | `node --check` on all 11 touched client files | OK |
| py compile sweep | `py_compile` on every touched module | OK |
| live browser boot | agent-browser on a fresh 8790 workspace | **0 console errors** |

The four operator asks, verified by MEASUREMENT:

- **COPYABLE ERRORS** ("im unable to copy those errors"): the
  strata.fixpack.v1 format is real and parseable - node-evaluated
  against the live compiler's own report, the package carries the row,
  the REAL source line, the FIX hint and a fenced JSON block that
  parses back. Client and server parsers agree ROW FOR ROW on the real
  report (4 errors -> 4 rows on both sides, deduped past the ERRORS +
  SYNTAX duplication). Over the live `/api/intake` door, a failing
  document answers `errorRows: [{sev: ERROR, line: 3, message: 'box
  needs from= and to= corners', fix: 'box from=...'}]` - and the
  receipt's COPY ERRORS / COPY ALL FAILURES buttons copy them as one
  paste. In a real browser: the REPORT tab on the failing
  `probe_bad_l` reads "v1 — FAIL · 2 errors" with the COPY AS A FIX
  PACKAGE button present (DOM-probed, screenshot in evidence).
- **THE NEUTRAL PACKER**: an untouched packer builds a prompt with NO
  workspace state (asserted); with refer + folder picked, the live
  `/api/manuals/build` answers sections `[briefing, model, refer,
  note]` with the real asset named in the WHAT TO REFER TO block
  (DOM-probed in-page: `hasReferBlock: true, referNamesAsset: true`);
  a referent that matches nothing is named in the block; the
  folder-scope block lists the folder's real assets; saved selections
  keep the whole customized state.
- **STAGES AND STEPS WITH DATES + SHOW IT DIRECTLY**: applied end to
  end on a real storage - every executed row carries `ts`, the
  compile row carries its change list (`changes[0].name == the
  compiled rig`), the SEQUENCE step lands the preset on the rig with
  its authored `speed 0.55` + `hold 0.1` intact and its change card
  carries the clips + the `burst` sequence; the ask's `show` names
  ride the row; a sequence naming a clip the rig lacks is refused WITH
  the missing name. The runner draws the stage header (title /
  details / steps / RAN date), the numbered expandable step rows, the
  change cards, the ask pages' BUILT SO FAR strip and the final
  change report (gated statically + node; the server half measured).
- **THE SEQUENCES DOOR + THE REFINED DOCK**: the ANIMATE modal's
  sequences panel paints the rig's presets (all door functions
  present in-page, `__seqRowsPaint` live), the tracks line carries
  the running sequence's plan as segments, and the FX / SFX / MUTE /
  audio buttons ride one pill.

Screenshots and door-measured numbers:
`download/round_2026_12_21_3_copy_neutral_packer/evidence/`.

## 0y. QA log — 2026.12.21-2 (the load-honesty round)

| suite | command | result |
|---|---|---|
| this build's verifier | `python3 checks/verify_v51_load_honesty.py` | **47 passed, 0 failed** |
| previous round's verifier | `python3 checks/verify_v50_flora_fx_formats_selfcheck.py` | **93 passed, 0 failed** |
| full regression battery | `python3 checks/verify_all.py 8790` (live server) | **46 passed, 0 failed** |
| the self-check bundle gate | `python3 tools/build_selfcheck_bundle.py --check` | **IN SYNC** (both compilers changed, re-copied) |
| offline stylesheet gate | `python3 tools/patch_tailwind_fallback.py --check` | **OK (282 utilities appended)** |
| js syntax sweep | `node --check` on 05-stage-core / 15-render / 99-error-center | OK |
| py compile sweep | `py_compile` on exports.py / designbridge.py / structurebridge.py / http_api.py | OK |
| ledger checker (post-zip) | `python3 ledger/checker.py` | **PASS** (zip-always holds 2026.12.21-2) |

The operator's ask, verified by MEASUREMENT on a live 8790 server with the
pasted evidence assets filed through the real `/api/intake`:

- **FAILING ASSETS LOAD**: the operator's real `strata_signature_fx` (34
  authored effects, one over-budget row) answers `/api/mesh` as
  `ok:true, partial:true` with all 34 effects and the exact error
  (`lp_gloom_strip` peak 37 > budget 36) in `compileErrors`; its bank-icon
  thumbnail renders (3,102 B PNG) where it was 0 bytes before.
- **A ONE-REFERENCE MODEL RENDERS + SAYS WHY**: `broken_ref` (one unknown
  `fx=` in an event) answers `ok:true, partial:true, positions:108` and
  the live stage chip reads **"PARTIAL RENDER - 1 ERROR · broken_ref —
  event 'impact' references unknown fx 'no_such_spark' (line 6)"** (DOM-
  probed, screenshot in evidence).
- **NOTHING-BUILT IS NAMED, NOT BLANK**: `empty_one` (a bone, zero boxes)
  is now a compile ERROR; the live chip reads **"NOT RENDERED · empty_one
  — nothing was built - the model has bones but nothing to draw - no box
  and no shaped primitive was ever placed (line 2)"** — the compiler gate
  from this round, word for word. Its card stays honestly faceless.
- **GEOMETRY VERDICTS RIDE THE PAYLOAD**: `float_probe` (a floating block
  wall) shows its 306 cells AND the chip names **"floating component 1 of
  1: 18 cell(s) ... from line 4"** — the `GEOMETRY` channel rows.
- **THE CARD STOPS LYING**: the failing cards carry real
  `/api/thumb/...` images (DOM-verified on all four fixtures) and the
  `1 ERROR` red chip replaces the old "READY"; the grid card shows the
  ERRORS chip beside its version count (static gate).
- **AUTOMATION PARITY**: the same two models filed by a `strata.plan.v2`
  (create + compile) through `plan_runbook` answer byte-identical status,
  the same partial mesh payload and the same thumbnail treatment as the
  pasted ones (asserted in verify_v51 section C on the same workspace).
- **THE ERROR CENTER SHOWS FRESH ROWS**: `report()` now classifies
  `kind` at insert - the drawer's MODEL tab held 9 rows live where it
  showed 0 for the same reports before (the badge counted 15, the drawer
  counted none).
- **THE REFERENCE DOCS COMPILE**: ROADMAP's ruin (8 syntax errors for an
  AI following it), STUDIO_README's ruin (23 errors, undeclared
  materials, floating walls) and COMPILATION_SYSTEM_SPEC's stalker
  (unresolved fx) rewritten in real grammar; all re-verified PASS and the
  gate now runs on every fenced example in six reference docs.
- **TEMPLATE HEADERS DON'T CRASH THE COMPILER**: `seed=N` /
  `size=(x,y,z)` answers three clean document errors naming the line and
  the fix, never the mislabeled STUDIO-CRASH row.

## 0z. QA log — 2026.12.21-1 (the flora-loads / fx-substance / formats / self-check-folder round)

| suite | command | result |
|---|---|---|
| this build's verifier | `python3 checks/verify_v50_flora_fx_formats_selfcheck.py` | **93 passed, 0 failed** |
| full regression battery | `python3 checks/verify_all.py 8790` (live server) | **47 passed, 0 failed** |
| the self-check bundle gate | `python3 tools/build_selfcheck_bundle.py --check` | **IN SYNC** |
| offline stylesheet gate | `python3 tools/patch_tailwind_fallback.py --check` | **OK (0 unrecognized)** |
| js syntax sweep | `node --check` on every touched file (48/88/79/113/114) | OK |
| py compile sweep | `py_compile` on every touched module | OK |
| live door measurements | `/api/mesh` `/api/export` `/api/thumb` on the operator's documents | all green (below) |

The four operator asks, verified by MEASUREMENT, not by compile alone:

- **FLORA LOADS**: the false FAIL had four cooperating causes (validate
  before build; OOB/gap samples at error severity; the contact stride
  walking the smaller list at //30; no declared-attachment edge). All
  four fixed at the root and reproduced on the operator's own three
  documents before and after: strangler 0-error FAIL -> PASS 1836 tris,
  spire FAIL -> PASS 1516, mangrove FAIL -> PASS 2936 - committed
  through the real `/api/compile` door on a live server, opened on the
  stage, each painting **30.1-32.9% of the measured stage area**
  (pixel-diffed screenshots vs a texture baseline, stage region only).
  A no-parts flora doc still FAILs honestly. `preview_any` renders real
  flora thumbnails (6,106-byte PNG through `/api/thumb`).
- **FX SUBSTANCE**: `opacity=`/`thickness=` parse in the v2 grammar with
  header-default precedence verified (explicit spawn wins; ranges a..b;
  render-line width alias), the sprite atlas' ghost alphas raised
  (0.07-0.22 -> 0.18-0.5) and the kind multipliers un-ghosted; measured
  live in the browser: the fired burst paints **59,270 stage pixels at
  authored defaults and 76,686 with the TUNE sliders at 2.0/3.0**
  (+5,751 bright pixels) - the TUNE panel demonstrably scales the
  effect and copies the exact grammar lines for the AI.
- **MORE FORMATS**: PLY/DAE/USDZ + generic STL/OBJ/GLB on all four
  geometry tracks and TGA/BMP on textures, verified at three levels -
  export_artifacts bytes (PLY header, DAE 1.4.1 root, USDZ stored-zip
  carrying one .usda, glTF magic, TGA/BMP signatures), the plan export
  op (ply/dae/usdz accepted, `fbx` still refused by name), and the live
  `/api/export` door: the mangrove's **PLY 60,134B / DAE 80,471B /
  USDZ 135,559B / GLB 59,420B / OBJ 84,131B**.
- **THE SELF-CHECK FOLDER**: regenerated by
  `tools/build_selfcheck_bundle.py` - 19 files, the compilers and the
  studio closure byte-identical (SYNC-STAMP.json, sha256 per file),
  ops_registry.json generated from the live runbook (45 ops / 12 scope
  keys). Exercised from a scratch COPY: the operator's own tree ends
  READY with a real contact sheet, `--selfcheck --json` answers
  strata.selfcheck.v1, the plan check refuses `frobnicate` while
  naming all 45 ops and accepts the new scope keys and formats, and a
  tampered module fails the stamp. The gate caught this round's own
  BUILD-stamp sweep touching two bundled modules - it bites.
- **THE PARSE-PAGE RESTYLE**: the runner's rows and rail restyled into
  the version-control log's design language; the frozen offline sheet
  regenerated for every new utility (and the patcher taught
  self-stretch / backdrop-blur-* / arbitrary spacing; the sheet gate
  that was quietly red on three pre-existing tokens is green again).

Screenshots and door-measured numbers: `download/round_2026_12_21_1_flora_fx_formats/evidence/`.

## 0a. QA log — 2026.12.5-4 (the frozen stylesheet round)

| suite | command | result |
|---|---|---|
| this build's e2e | `python3 checks/e2e_test_2026.12.5-4.py 8770` | **17 passed, 0 failed** |
| full regression floor | `python3 checks/verify_all.py 8770` (live server) | **40 passed, 0 failed** |
| e2e 2026.12.5-2 (re-run) | `python3 checks/e2e_test_2026.12.5-2.py 8770` | **41 passed, 0 failed** |
| e2e 2026.12.5-3 (re-run) | `python3 checks/e2e_test_2026.12.5-3.py 8770` | **32 passed, 0 failed** |
| geometry regressions | `python3 checks/test_geometry.py` | **35 passed, 0 failed** |
| model primitives | `python3 checks/test_model_prims.py` | **ALL PASS** |
| prompt ops | `python3 checks/verify_prompt_ops.py` | **ALL OPS TESTS PASSED** |
| offline-sheet coverage | `python3 tools/patch_tailwind_fallback.py --check` | **exit 0** |
| js syntax sweep | `node --check` on every touched file | OK |
| py compile sweep | `py_compile` on every touched module | OK |

The bug this round was found by MEASUREMENT, not by eye: the header
overflowed by 82px because `min-w-[130px]`/`max-w-[480px]` had been
generated with the nonexistent CSS properties `min-w:`/`max-w:`, and the
`min-[1300px]:` responsive ladder was missing from the offline stylesheet
entirely — the studio always serves that frozen sheet (the CDN swap is
unconditional whenever the file exists), so every arbitrary utility
added after the sheet was compiled silently rendered unstyled. The patch
tool was rewritten (correct properties, full grammar, `!` variants,
stacked variants, media variants, true idempotence, `--check` gate) and
112 utilities regenerated. Browser-driven verification on the fixed
sheet: a clipping-aware overlap scan over every visible interactive
element — **85 elements, 0 overlaps at 1280/1366/1920/2560**; the search
bar 130/151/240/480px across those widths; the tabs bar re-homed INSIDE
the bottom dock (the old fixed corner sat on the export keys) with the
anim cluster degrading first and a scrollable chip row; the slab header
on one line with the full title fitting at a 452px slab; the ortho strip
header wrapping to two rows instead of jamming its chips; vision-model
reviews of the 1366px screenshot before and after, with every remaining
note from the "before" review fixed and re-measured. Feature surfaces
re-verified live on the fixed sheet: the 13-item batch menu, CUSTOM EDIT
(typed instruction riding the 8,388-char prompt), the WHAT-WILL-APPLY
card (lock ladder + 2 required animations + scoped defaults), the 6
per-section settings AI chips + the master prompt row, and the clip
picker (in-viewport, per-clip stats, hover previews).

## 0. QA log — 2026.12.4-10 (the Plan Studio / settings / export-mapping round)

| suite | command | result |
|---|---|---|
| this build's verifier | `python3 checks/verify_v30.py` | **27 passed, 0 failed** |
| full regression floor | `python3 checks/verify_all.py 8770` (live server) | **40 passed, 0 failed** |
| prompt ops | `python3 checks/verify_prompt_ops.py` | **ALL OPS TESTS PASSED** |
| model primitives | `python3 checks/test_model_prims.py` | **ALL PASS** |
| geometry regressions | `python3 checks/test_geometry.py` | **35 passed, 0 failed** |
| py compile sweep | `py_compile` on every touched module | OK |
| js syntax sweep | `node --check` on every touched file | OK |

Browser-driven against the running studio (agent-browser, zero page
errors): the top-bar AUTOMATE and SETTINGS buttons visible at 1720px; the
Plan Studio opens as ONE screen (no tab switch) with the prompt + COPY
PROMPT and the paste box + RUN IT on the same screen; with the prompt
deliberately emptied, GENERATE PLAN PROMPT — COPY built it on demand and
toasted "PLAN PROMPT COPIED — 17,502 chars" (the old "Pick the fields
first" refusal is gone); a pasted plan previewed live against the real
library ("1/2 found — missing: nope_missing"); the SETTINGS page opened
from the top bar with the engine & relay panel (RESET ALL WINDOWS intact),
the GLOBAL scope editor saved `model→json` + `texture→jpg` and the
resolved line confirmed it; the village folder right-click → "Style
palette for this folder…" → "Open this folder's settings" landed on the
settings page with the folder scope already selected; Escape closes both
pages. VLM-checked screenshots: no overlapping text; both columns scroll
inside their own bounds; the export mapping section fully visible when
scrolled. Two real bugs were found by this drive and fixed in the build:
the settings rail not painting when opened via the SETTINGS button
(listener captured the original `openSettings` at boot — replaced with a
MutationObserver on the modal's class list), and the plan-studio grid
growing past the card (missing `grid-template-rows: minmax(0,1fr)` cap,
which slid the last field rows under the footer).

## 1. Test results (all runnable)

| suite | command | result |
|---|---|---|
| geometry regressions (35) | `python3 checks/test_geometry.py` | **35 passed, 0 failed** |
| designbridge selftest | `python3 designbridge.py selftest` | **all good** (11 solids, 9 bad designs rejected, 200 outlines tessellated) |
| florabridge selftest | `python3 florabridge.py selftest` | **PASS** (2 860 tris, OOB branch correctly reported) |
| studio routing | compile_bridge flora/structure dispatch | flora → `kind=flora` with verdicts; structure unchanged |
| prototype checks | `florabridge.py check <src>` | both PASS syntax AND geometry (below) |

## 2. Prototype 1 — tree_sluice_cedar_m

**Compilation** PASS · **Structural correctness** PASS · **Visual** below.

```
FLORA tree_sluice_cedar_m  32x48x32px  = 2.00x3.00x2.00 m  seed=11
parts: 8 (trunk, 6 buttress roots, 4 branches, canopy, moss)  triangles: 4540
VERDICTS: syntax PASS · geometry PASS
OK: 1 connected component; every non-float part reaches the ground by real
    surface contact.
```

- wind-bent trunk: continuous swept tube, lean +X, radius 3.0 → 1.26, wobble + lobes;
- roots: 6 buttress roots, thickened toward the ground, embedded 1.6 px below y=0;
- canopy: 6 lobes centred ON the branch tips (checked numerically before authoring), asymmetric, darker with depth;
- moss rides the trunk flank at 30 % height — connected through trunk surface samples;
- views: front / rear / side / three-quarter / silhouette / diagnostic in
  `(moved) flora_prototypes/previews/` — the silhouette reads unmistakably as a tree;
  exports in `(moved) flora_prototypes/exports/` (STL/OBJ/strata JSON).

**Visual verdict:** accepts. The trunk reads dominant, the root flare is
visible from the front, negative space between lobes is deliberate, and the
lean gives the species its identity. Retained for the growth-stage family.

## 3. Prototype 2 — tree_abyssal_mangrove_m

**Compilation** PASS · **Structural correctness** PASS · **Visual** below.

```
FLORA tree_abyssal_mangrove_m  36x52x36px  = 2.25x3.25x2.25 m  seed=21
parts: 12 (trunk, 8 stilt roots, 4 branches, canopy, 3 frond sets, shelf,
        float spore_motes)  triangles: 5928
VERDICTS: syntax PASS · geometry PASS
```

- S-curved trunk through 5 control points, taper 0.45;
- 8 stilt roots arcing from 30 % up the trunk to embedded feet — the open
  stilt zone reads clearly in silhouette (the negative-space goal);
- hanging fronds at two heights + biolum frond veil + fungal shelf at the base;
- declared float `spore_motes` with its reason ("the rift draft lifts glowing
  spores…") — validation passes it AND warns nothing, because the reason is
  present;
- distinct silhouette from the Cedar (taller, thinner, arched base) — the
  system does not reproduce one shape.

**Visual verdict:** accepts with one note: the crown is slightly sparse from
direct front view; acceptable for a mangrove (light through gaps), revisit
when the family grows.

## 4. The three verdict layers, separated as required

| layer | where it lives | blocks READY? |
|---|---|---|
| **Compilation** (syntax) | `doc.errors` per compiler; `verdicts.syntax` | yes |
| **Structural correctness** (geometry) | `verdicts.geometry` — contact graph, ground path, bounds, junctions | **yes** (was: warnings sailed past) |
| **Visual quality** | the six rendered views + the §5 rubric; `verdicts.visual` stays `review` | human/AI review, never auto-pass |

## 5. Rubric scoring of the two prototypes

| criterion | sluice_cedar_m | abyssal_mangrove_m |
|---|---|---|
| Tree recognition | yes — thumbnail silhouette | yes |
| Trunk | continuous, dominant, tapered | continuous, S-curve, tapered |
| Roots | 6 buttress, embedded, connected | 8 stilts, arched, embedded, connected |
| Branches | junctions on the trunk axis, sub-forks | junctions on the trunk axis |
| Canopy | lobes at branch tips, asymmetric | lobes at branch tips, sparse by intent |
| Connectivity | 1 component | 1 component + 1 declared float |
| Negative space | gaps between sprays | open stilt zone + crown gaps |
| Materials | bark/needle/deep/moss | bark/frond/deep/biolum/fungus |
| Species identity | lean + buttress vs mangrove's stilts + S-curve | distinct |
| Growth progression | base language set for the family | ditto |

## 6. Units audit

16 px = 1 m everywhere: flora reports print both (`32x48x32px = 2.00x3.00x2.00
m`), exports carry `px_per_m`, the playbooks and the studio prompt state the
same number, and `checks/test_geometry.py` asserts 24 px = 1.5 m (not 3 m).

## 7. Known limits (honest)

- The runtime library's 24 existing tree documents were not in this bundle;
  regenerating them happens in the user's studio with the shipped prompts,
  playbook and self-checks. The two prototypes here demonstrate the pipeline
  end to end.
- Foliage is mesh-based (watertight lobes), not per-leaf cards: silhouettes
  are correct and cheap; extreme close-ups will want a texture-side pass.
- The diagnostic view colours one component per palette entry; a tree with
  more than six components cycles colours.
- structurebridge's contact sampling is 5×5 per face: contacts narrower than
  ~20 % of a face are treated as kisses (documented in the code; this is the
  required "no mere edge contact" rule, applied at a fixed resolution).

> NOTE (v14): the flora prototype trees were moved OUT of this bundle at the
> operator's request - they are AI-generated review artefacts, not studio
> content. They now live beside the bundle in `flora_prototypes/`.
