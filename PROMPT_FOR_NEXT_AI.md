# PROMPT FOR THE NEXT AI — the state of this project, in one paste

> This is the handoff prompt for any AI session that picks the project up
> next. Paste this whole file as your first message. It describes what the
> system IS right now (build `2026.12.15-4`), what was just verified by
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
`florabridge.py` compiles flora (trees/plants) as connected organic geometry;
`studio/soundbank.py` compiles SOUND BANKS and `studio/vfxbank.py` compiles
VFX BANKS as their own asset tracks. Studio (`studio_server.py`,
stdlib-only Python 3 + `ui/` JS chain, no build step, no npm) is the
operator's cockpit: library, prompt engineering, batch rounds, a block
world builder with a lighting rig, scene timelines, and the Run-a-Plan
protocol. Start it with:

```
python3 studio_server.py --port 8765 --workspace ./workspace
```

## THE CURRENT BUILD: 2026.12.15-4 — the creator's round

The operator's round report (full detail in CHANGELOG.md §2026.12.15-4;
the creator-experience audit with the ranked next rocks is
`docs/CREATOR_AUDIT.md`):

1. **THE SPATIAL TEXTURE LAYERS.** "The AI has no control over where the
   colour changes are" - now it has exact placement: `band y=a..b` with
   `edge=jagged amp=N` (the grass-side lip), `spot at=(x,y) r=R`,
   `rect`, `px`, `ramp stops=(0:#.., 0.5:#.., 1:#..) dir=v|h|d`, and
   `only=<region>` (top:R / bottom:R / left:C / right:C / y=a..b /
   x=a..b) on noise/scatter/veins/dither. All validated loudly at parse
   time with line numbers and FIX lines.
2. **FACES - one texture, a different tile per side of the block.**
   `face up / face side / face down` sections; a face does NOT inherit
   the base stack. Exports `<name>_<face>.png` + materials per face,
   previews as a strip, serves `/api/preview/<pid>/<cid>/<face>`, and
   binds PER FACE in the viewport (triangles bucketed by colour AND
   signed-normal face class). A face not declared stays flat colour.
   Faceless documents are byte-identical to before (--audit 100%).
3. **THE CODE SURFACE EARNS ITS VERTICAL.** One IDE metric set for every
   mounted code editor (12.5px/1.7), soft wrap in narrow wells, the
   SOURCE tab rebuilt: LIVE chip on top, the editor in the prime space,
   the committed HEAD foldable below.
4. **THE LIVE COMPILER.** POST /api/lint runs the REAL compiler on a
   draft in memory (pure, nothing saved). The SOURCE tab shows the
   verdict as you type: LIVE chip (PASS + bounds / N errors), a
   diagnostics panel with FIX lines (click a row to jump to its line),
   and red rails on the bad lines inside the editor.
5. **LEANER AI ROUNDS.** The context package (entry AND task stages)
   carries a whole-library manifest `name|track|status|bounds|folder`;
   inspect is source-opt-in and FAILs carry their actual errorMessages;
   feature chips (`anim_clips_events`, `lut_12_style_lock`,
   `voxel_scale_anchors`) gate the optional prompt modules - ABSENT =
   today's behaviour, PRESENT = only the named modules ride, the track
   grammar is NEVER a chip.

## THE PREVIOUS BUILD: 2026.12.15-3 — the console earns its space

The operator's round report (full detail in CHANGELOG.md §2026.12.15-3):

1. **POPOVERS ARE GLOBAL, NEVER CLIPPED, NEVER BURIED.** The dock's
   VIEW dropdown was mounted inside the overflow-hidden pill and sank
   behind it; the AI menus opened at z 70 under the z 330 settings
   page, AND the ctx menu was accidentally nested inside the blockplan
   modal (invisible whenever that modal was hidden). Now: ONE popover
   layer at the end of <body> (`94-poplayer.js`, z 460) places its
   panels against the anchor's real rectangle - viewport-clamped,
   closing on outside click, Esc, and any modal opening. The z ladder
   is explicit: windows 390 - boot 400 - ask 420 - export menu 455 -
   pop layer 460 - ctx menu 480 - toasts 500. The ctx menu is a
   top-level element.
2. **THREE CONSOLE DOORS, ONE JOB EACH.** The angles and the surface
   are separate buttons (the operator called the mixed popover "two
   separate things"): VIEW (angles + reset), DISPLAY (structure / LIT
   / borders / measure / rotate / floor as tiles), and LIGHT - the sun
   and the display's illumination, GENERIC for every kind: a texture
   on stage keeps the whole LIGHT panel (its display form is lit by
   the same sun). The left pod keeps only per-kind rows (texture
   shape, structure interior) and hides for models/props. The playback
   rack compacted (442px of scrubber where -2 carried 541+).
3. **THE START NEW ASSET MODAL SCROLLS.** Card capped at 92vh, header
   and action row pinned, everything between scrolls - the folder
   preview can grow all it wants.
4. **THE TEXTURE BINDINGS STUDIO** (`96-texbind.js`): plain-words
   explanation, colour + texture ROWS (no format syntax), the SOURCING
   folder picker (the new `texture_scope` scoped setting, layered like
   everything else), and the inline AI round-trip for slotBindings.
   The prompt's TEXTURES AVAILABLE block narrows to the scope AND SAYS
   SO; the slot pickers offer the same closed set; a bad folder is
   refused loudly. `db.settings.v1` grows the `textureScope` section.
5. **IDE COLOUR EVERYWHERE** (`95-syntax.js`): JSON and every track's
   grammar in the JetBrains palette, via a backdrop-behind-transparent-
   textarea editor that keeps input fully native. Every paste surface
   that takes code is wired (cassette, lock JSON, block plan, jsonpick,
   rename, intake, bulk, direct DSL, botany, plan relay, AI wells,
   askText doors that pass `lang:`); fields inside closed modals mount
   on first focus. The DSL well keeps its gutter and gains the full
   track vocabulary.
6. **THE OVERLAP SCAN IMPROVED**: every stage (boot/world/paste at
   1280/1366/1920/2560) carries exactly one FEWER overlap than the
   shipped -2 build on the same fresh-workspace state - the
   pre-existing "+ FORK <-> view-collapse" collision died with the
   smaller STAGE pod. Nothing new overlaps.

## THE PREVIOUS BUILD: 2026.12.15-2 — the library navigator, the playback rack, and MULTI-EDIT

The operator's round report (full detail in CHANGELOG.md §2026.12.15-2):

1. **NEW ASSETS ARE NEVER INVISIBLE.** Root cause found by driving the
   app: fresh assets land UNFILED and a scoped library dropped them from
   the tree (Ctrl+F found them; the folder view never showed them).
   Unfiled assets now always render at the tree's root, scoped or not;
   the plan runner's refresh is unconditional; and every creation path
   lands the tree ON the new asset (`revealNewAssets`: un-collapsed
   path, expanded chunk, date filter cleared loudly if hiding, flash
   ring).
2. **SEARCH DIRECTS, NEVER FILTERS.** The left pod's search button opens
   the inline NAVIGATE BAR (`93-library-nav.js`): matches wear rings in
   the WHOLE tree, the current match is scrolled to with its neighbours
   intact, Enter/arrows walk them. Ctrl+F keeps the deep FIND modal.
3. **THE PLAYBACK RACK IS THE DOCK'S CENTRE.** The scrubber was 2px
   wide; it is now a 520px+ YouTube-style timeline (fat hit area,
   swelling knob, key ticks, event diamonds, hover time, arrow-key
   seek). The mode rail is GONE from the dock (the header's mode chip,
   the slab's CAD/AUTO control and the A key remain — one home per
   feature); the camera cluster collapsed into a VIEW button + popover
   (same button ids, same wiring).
4. **THE CLIP CHIP IS ALL DOOR.** The native `<select>` is permanently
   hidden; every click on the chip opens the real clip picker. The
   label always names the live clip.
5. **WINDOW CONTROLS NEVER SIT ON CONTENT.** `dbWinReserveCorner`
   measures the real cluster and reserves 86px on every header-like row
   in the corner, re-measuring on every show/rebuild AND after the
   modalIn motion settles (mid-animation geometry lies). Verified: zero
   interactive elements under the pair on find/settings/branch map/
   versions/animate/intake/multi-edit.
6. **MULTI-EDIT IS FIRST-CLASS.** The selection bar carries a MULTI-EDIT
   button opening all fifteen batch processes aimed at the ticked set;
   RESTYLE WITH THE ACTIVE PALETTE prefills the round; the palette card
   grows a RESTYLE-THE-SELECTED button when assets are ticked. Palette
   activation now SAYS what it does (rides future prompts, does not
   recolor existing revisions — the restyle round does that).
7. **BUILD-STAMP HYGIENE.** `DB_BUILD`/chip/`?v=` tags/BUILD_ID all say
   2026.12.15-2 (one tag was still 12.6-6); the e2e build comparisons
   parse dates now (lexical compare fails on the 15th of a month).
   A CSS comment must never contain `*/` inside itself — one did and
   silently dropped rules ("px-*/pr-*" in a comment terminated it).

## THE PREVIOUS BUILD: 2026.12.15-1 — continuous sessions, physics, and the inline AI round-trip

The operator's three demands this round (full detail in
CHANGELOG.md §2026.12.15-1):

1. **CONTINUOUS AUTOMATION SESSIONS.** A plan is a ROUND, not an
   interaction. Sessions live server-side (`studio/storage/sessions.py`,
   `/api/sessions`), keyed by the plan's own `taskGroupId`. The runner's
   finished round lands on the CONTINUATION COMPOSER (timeline + paste
   the next plan + COPY SESSION CONTEXT FOR THE AI), and the session
   completes only on the AI's explicit
   `"session": {"status": "complete"}` marker (operator-confirmed) or
   the operator's own action. **Write `session.status` on every plan; it
   defaults to continue.**
2. **PHASED DELIVERY.** One plan = one coherent phase (≈30 machine
   steps). The session context you receive after each round carries the
   full latest report + earlier-round summaries + the contracts. Never
   dump a 15,000-line plan; the phase budget is shown on every preview.
3. **THE PHYSICS LAYER** (`structurebridge.py physics_analysis`, see
   `PHYSICS_REFERENCE.md`): tipping (support polygon), crush, cantilever
   spans, Archimedes buoyancy (`waterline=N`), current drag
   (`current=(dx,dz) strength=`), per-material `density=`/`strength=`.
   The structure report's PHYSICS section carries every number; tipping,
   crush and unsafe drag FAIL the compile. Design wide footings under
   tall crowns, declare anchor roots in current, and read the numbers
   before shipping a structure.
4. **THE INLINE AI ROUND-TRIP** (`ui/js/92-ai-paste.js`): every settings
   card and every style-spec section carries its own paste well — copy
   the SECTION's prompt (its schema + its current values), paste the
   reply inline, PREVIEW the real dry-run diff
   (`/api/settings/ai/apply` `dry_run:true`), APPLY through the one
   applier. Style spec answers are MERGED per section
   (`/api/style-prompt` POST `{section, brief, current}`), so a palette
   round can never clobber the rules. When asked to adjust SETTINGS,
   answer in `db.settings.v1` sections; when asked to adjust a STYLE,
   answer with only the section's fields.

Everything below about the plan protocol, the report contract and the
grammar laws still holds exactly as written.

## THE PREVIOUS BUILD: 2026.12.6-5 — the world-ops expression language: fixed, taught, and loud

The operator's report: a coffee-mug world reply "generates a bunch of
glass … glitches [that] spawn like an infinite amount of things …
it's supposed to generate all of the things that are from the JSON
syntax." Reproduced, root-caused, fixed, taught, and proven (full detail
in CHANGELOG.md §2026.12.6-5):

1. **THE ROOT CAUSE.** The world-ops expression tokenizer was a
   `re.findall` over a whitelist, which SILENTLY DROPS every character it
   does not recognise. `"10+round(cos($a)*5)"` had `round`/`cos`/`sin`
   stripped and evaluated as `10+$a*5` — a diagonal of glitch blocks
   marching across the whole 2000-cell canvas. Two more silent
   approximations rode along: `at` coordinates TRUNCATED instead of
   rounding, and undeclared materials rendered the DEFAULT GREY with
   nothing naming it.
2. **THE LANGUAGE NOW KNOWS THE MATH** (`studio/storage/worlds.py`):
   `round floor ceil abs min max sqrt` + `sin cos tan` in **DEGREES** (the
   sun's convention; loops are 0..359). One rounding rule everywhere:
   nearest, halves up (`_half_up`, 1e-9 float slack). A `let` may set
   plain text (a material by loop variable) — documented since forever,
   real since now.
3. **UNKNOWN TEXT FAILS THE WHOLE PASTE, LOUDLY.** The tokenizer is a
   full-coverage scanner: any character it cannot consume raises with the
   residue named and the grammar restated — `Math.round`, `pow`, `^`,
   unmatched brackets, arity errors, `/ 0` and `% 0` are all ValueErrors
   with the fix in the message. Nothing is ever silently re-parsed.
4. **THE DEAD GUARDRAILS LIVE.** `for` with an explicit `"step": 0` was
   swallowed by an or-chain into `step 1` (the "step 0 never ends"
   refusal was DEAD); `repeat` `"times": 0` ran once. Both use
   None-checks now.
5. **THE PREVIEW CARD SAYS WHAT IS NOT FROM THE JSON.** Undeclared
   materials ride `compileReport.undeclaredMaterials` and render as a
   distinct **"NOT FROM YOUR JSON"** line — every name, its block count,
   the default colour it would render, and the fix — in the paste card,
   the confirm card and `self_check_world.py`'s NOTE lines.
6. **`validate_world` NAMES A LIGHT ZONE OUTSIDE THE CANVAS** with its
   exact coordinates and the repair op (the live `untitled world`
   carried `lamp1` at `[556, 9.5, -126]` under a documented `0..size-1`
   range). Validation still moves nothing.
7. **THE WORLD PROMPT TEACHES THE TRUTH** (`studio/prompts.py`): the
   function set, DEGREES, "any other text FAILS THE WHOLE PASTE with the
   offending characters named — nothing is skipped silently",
   nearest-cell rounding, and "declare your materials or the preview
   card will flag them."
8. **A DEAD SCRIPT TAG IS GONE.** `ui/js/42-workspaces.js` was
   referenced in index.html but never existed — every boot paid a 404
   console error (the `#slab-mode-automate` class of bug, rule 18). A
   full asset-reference scan now says: no missing local asset, no
   unreferenced JS, favicon routes serve real bytes.
9. **THE PROOF.** New `checks/test_world_expr.py` — **52 checks, no
   server**: function values vs hand-computed truth, loud refusals, the
   guardrails firing, a ring landing within radius with preview ==
   apply counts, old arithmetic documents placing exactly as before, the
   zone diagnostic, the prompt teaching. `self_check_world.py` on a
   205-op mug: 325 blocks, footprint `[14,0,14]..[28,7,26]`. The plan
   `world` op inherits everything (one executor). Browser-driven at
   1280/1366/1920/2560: the paste door previews the card (undeclared
   line present), applies, ZERO console errors. The overlay-aware
   overlap scan on a FRESH workspace reports the same counts as the
   shipped -4 build at every stage (nothing new overlaps; the paste
   dialog is 0).

## THE 17-ITEM ANGRY LIST — every item stands (re-verified through -4)

Boot with zero page errors and the library painting; the SCENE freeze is
dead; the middle console is full at every width; the tabs strip rides the
bottom dock's top edge; the ACTION MATRIX is a screen with real COPY
buttons; the hardware card folds closed with the `undo` glyph and a real
heap meter; THE ANIMATION RACK and the CLIP LAB + STYLE PREVIEW on the
settings page; ONE EXPORT key + the export menu; the settings rail shows
only configured scopes with the + ADD A SCOPE picker; dimension labels
keep their exact aspect; the commit shows the line diff; the favicon
routes serve real bytes; Ctrl+K carries everything.

## THE WINDOW / POPUP / TAB CONTRACT (memorize this)

- EVERY popup — static modal or built at runtime — gets exactly ONE
  minimize + ONE close, in ONE place: the `.db-win-controls` cluster
  (`73-windows.js` `dbWinEnsureControls`).
- **Minimize = dock into the tabs strip**, which rides the BOTTOM DOCK's
  top edge as its own full-width strip (`dbTabPlace` re-parents it into
  `#bottom-dock-container`; the container carries `.has-tabs` while any
  tab exists). It is z-40: an open modal covers it.
- A minimized tab survives a reload as a DORMANT chip; clicking it re-runs
  the popup's real opener.
- While any tab exists, the ortho strip and the toast stack lift by the
  strip's band (`body.db-tabs-visible` rules) — nothing may sit on it.

## WHAT WAS VERIFIED IN THIS BUILD (by driving the real app)

- **All suites green on a fresh workspace:** `verify_all.py` 40/40 ·
  e2e `.5-2` 41/41 · `.5-3` 32/32 · `.5-4` 16/16 (pinned to the -3
  stamp) · v28-v33 suites · `test_world_expr.py` 52/52 · geometry
  policy · prompt ops · filing options ·
  `patch_tailwind_fallback.py --check` exits 0 · `--audit` 4/4.
- **Browser-driven:** boot paints with ZERO console errors; the three
  console doors open through the global layer FULLY VISIBLE at every
  width (never clipped by the pill); a toggle pick closes DISPLAY; the
  LIGHT door names the sun's live state and its sliders drive it; a
  TEXTURE on stage keeps the whole LIGHT panel (the -2 build swapped
  it out) while the LIT lift/curve hide (no light data); the AI chip's
  menu opens OVER the settings page (z 480 over 330); the bindings
  studio opens with rows + sourcing picker + AI well, saves through
  the real API, and narrows its texture options to the sourcing
  folder; the model prompt carries the narrowed TEXTURES AVAILABLE
  line; the new-asset modal scrolls (1112px of content in a 355px
  host, capped at 92vh); the syntax editors paint tokens on the
  cassette, the ask dialog and the jsonpick field; every modal is
  present in the DOM (a broken textarea attribute swallowed three
  modals mid-round - found by the DOM parse check, fixed from the
  pristine -2 source).
- **Overlap scan at 1280/1366/1920/2560, fresh workspace, against the
  SHIPPED -2 build on its own fresh workspace:** every stage improved
  by exactly one (the "+ FORK <-> view-collapse" collision is gone);
  nothing new overlaps; the remaining hits are -2's own pre-existing
  patterns (instruction-apply vs the quick chips, world-add-asset /
  world-undo vs the dock's right end).

## NON-NEGOTIABLE RULES

1. Human-as-relay: every capability stays a JSON op; reads return data;
   stops are pages. No capability may become button-only.
2. The compiler is the only judge: never claim success from a compile
   alone; syntax PASS + geometry PASS is the floor, views and the rubric
   are the judge. Never fabricate geometry, reports or placeholder boxes.
3. Backward compatibility: models that compiled in older builds must keep
   compiling (the `--audit` flag must stay 100%). The geometry policy
   applies to AUTHORING doors only — restore, resize, undo/redo replay,
   part edits and animation merges re-file existing geometry and are
   never gated.
4. **STRATA models are BOXES ONLY (`strata.geometry.v1`).** One lint
   (`designbridge.strata_geometry_lint`), one gate
   (`storage.strata_geometry_gate`), every authoring door — never
   re-widen a door without the gate, and never copy the prim teachings
   back into a prompt. Curves are stepped box profiles. The only opening
   is the scoped `model_geometry: any` for genuinely non-STRATA
   workflows.
5. **The context package is the relay's first message.** Do not hand-
   assemble library state into prompts — build on
   `studio/context.py` (`strata.context.v1`) and the read ops; never bake
   a supposedly complete inventory or folder tree into a permanent prompt
   (it is stale the moment it is saved).
6. Version stamps move together: `ui/index.html` (`window.DB_BUILD`, the
   `BUILD 12.6-5` chip, every `?v=` tag) and `studio/http_api.py`
   (`BUILD_ID`) must agree on every bump — and
   `checks/e2e_test_2026.12.5-4.py` pins the tag too.
7. Units: 16 px = 1 metre everywhere; every export declares `units` +
   `voxPerMetre` and carries NO scale of its own.
8. The flora prototype trees live OUTSIDE the bundle (`../flora_prototypes/`).
9. **ONE filing vocabulary.** Any new door that files an AI answer MUST
   render the shared filing options block (`21b-filing.js`).
10. **Paste boxes are multiline.** Any door that accepts an AI reply MUST
    use `askText({multiline: true, ...})`.
11. **The world drag is NOT inverted by default** — do not "fix" it.
12. **Copy is never a two-step dance**: a COPY button builds what it
    copies ON DEMAND.
13. **ONE settings surface**: scope-level settings live on the SETTINGS
    page (`79-settings-page.js`).
14. **The Plan Studio stays ONE screen.**
15. **The offline stylesheet is the real stylesheet**: any UI change that
    adds a class RUNS `python3 tools/patch_tailwind_fallback.py` (its
    `--check` must exit 0). studio.css's own plain-CSS blocks count as
    coverage too.
16. **Nothing may overlap, ever.** A fixed chrome element never sits on
    another; a flexible cluster degrades in steps. Re-run the
    clipping-aware overlap scan at 1280/1366/1920/2560 after layout
    changes.
17. **OBSERVERS THAT PAINT MUST NOT WATCH THEMSELVES.** Any
    MutationObserver that triggers a render must not observe a subtree
    that the render itself mutates.
18. **ICON NAMES AND FILE REFERENCES MUST EXIST.** Material Symbols
    renders an unknown ligature as raw text, and a `<script src>` for a
    file that does not exist is a 404 console error on every boot — the
    `return_anchor`, `slab-mode-automate` and `42-workspaces.js` bugs are
    the cautionary tales. After touching markup, run the asset-reference
    scan (every local `src`/`href` must exist; favicon ROUTES count).
19. **SILENT APPROXIMATION IS A BUG.** A token, value or name the engine
    does not understand must be refused loudly with the fix in the
    message — never dropped, never defaulted without a warning, never
    "approximately" converted. The tokenizer fix is the law now; keep it
    that way in every expression language you touch.
20. **A CSS COMMENT MUST NEVER CONTAIN `*/` INSIDE ITSELF** (e.g. the
    words "px-*/pr-*"): it terminates the comment early and SILENTLY
    drops every rule until the parser resyncs — the 2026.12.15-2 round
    shipped two dead rules for exactly this reason before the scan
    caught it. Scan for embedded comment terminators after editing
    studio.css. The same class of bug: measuring popup geometry
    mid-animation (modalIn is 180ms — re-measure after ~240ms), and
    lexical build-stamp compares (parse `YYYY.MM.DD-N` into tuples).

## FIRST MOVES FOR YOU

1. Read APP_STATE_SPEC.md fully; skim CHANGELOG.md top-down (the
   2026.12.6-5 entry is the newest); read ACTION_MATRIX.md (the UI screen
   mirrors it) and JSON_FORMATS.md §8/§8b (the plan ops + the context package).
2. Run the regression floors against a live server:
   `python3 checks/verify_all.py <port>` (40 checks),
   `checks/e2e_test_2026.12.5-{2,3,4}.py <port>`,
   `python3 checks/test_world_expr.py` (the world-ops expression suite,
   no server needed), `python3 checks/test_geometry_policy.py`, and
   `python3 studio_server.py --workspace <ws> --audit`. Before shipping
   ANY UI change: `python3 tools/patch_tailwind_fallback.py` then its
   `--check` (rule 15).
3. Drive the studio like the operator does — a headless browser against
   a running server is how every bug in this project was found. Boot must
   paint the library with ZERO console errors, THE AI LOOP must open
   (Ctrl+K), and the WORLD paste door must preview then apply.
4. Read EXTRA_SPECIFICATION.md before touching the window system, the
   filing block, the SFX pipeline, or the world ops language.

## THE NEXT BIG ROCKS (the operator's two uploaded specs, still open)

The operator shipped two full implementation briefs that are NOT yet
built; a future round should take them in this order:

1. **Continuous automation sessions** (STRATA_Continuous_Automation_
   Sessions_Spec.md): the Plan Runner's completed round must not be a
   dead-end — a persistent next-plan composer inside the same session,
   multiple named sessions grouped by `taskGroupId`, round history with
   immutable plans/reports, explicit session completion
   (`session.status = complete` marker, backward compatible), and a
   session-aware COPY for the AI. Reuse the existing executor and
   grouping; do NOT build a second plan engine.
2. **The full UI/UX audit + world integration**
   (STRATA_UI_UX_AUDIT_AND_WORLD_INTEGRATION_PROMPT.md): the duplication
   matrix (one canonical home per capability), the inert-paste-door
   audit, mode-scoped measurements, prompt explainability popovers, and
   World-mode context generation through the shared session flow
   (§7.5's `lamp1` zone diagnostic now EXISTS — the bounds check and
   repair op landed in this build).
