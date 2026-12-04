# PROMPT FOR THE NEXT AI — the state of this project, in one paste

> This is the handoff prompt for any AI session that picks the project up
> next. Paste this whole file as your first message. It describes what the
> system IS right now (build `2026.12.4-7`), what was just verified by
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
`florabridge.py` compiles flora (trees/plants) as connected organic geometry.
`studio/soundbank.py` compiles SOUND BANKS (sfx cues as their own asset
track). Studio (`studio_server.py`, stdlib-only Python 3 + `ui/` JS chain,
no build step, no npm) is the operator's cockpit: library, prompt
engineering, batch rounds, a block world builder with a lighting rig, scene
timelines, and the Run-a-Plan protocol. Start it with:

```
python3 studio_server.py --port 8765 --workspace ./workspace
```

## THE CURRENT BUILD: 2026.12.4-7 — what just changed and why

Eleven operator requests landed in one pass, plus the implementers'
JSON-format critique answered as a system. Two documents record the
reasoning: **FEATURE_SOLUTIONS.md** (per feature: the request, the
approaches considered, the choice and WHY, the implementation, what it does
now) and **JSON_FORMATS.md** (the format contract: lint rules R1–R10, units
policy, naming conventions, the naming-drift table, the schemas).

1. **The dead button brought to life (`ui/js/70-selbatch.js`).** COPY THE
   CONTENTS on a multi-selection had NEVER had a function under it —
   clicking threw ReferenceError. Implemented (plus the equally dead
   RESTYLE), plus a new BATCH RESIZE entry in the same menu.
2. **The lighting rig (world docs + `ui/js/75-world-light.js`).** Worlds
   carry `lighting: {zones, scenarios, active}`: named local lights
   (colour, reach, intensity, anim = none/pulse/flicker/breathe/spin) and
   named MODES (whole sun+zone snapshots). Ops: `light.zone`,
   `light.scenario` (save/switch/off/clear), `light.set`; the world prompt
   lists the rig and teaches the ops. The LIGHTING card in the world panel
   edits the same list; each zone is a real THREE.PointLight on the
   worldTick clock.
3. **The flush stack.** World blocks carry an optional `yoff`
   (0/.25/.5/.75) — the half-cell lift. Placing against a block's TOP face
   snaps flush onto its real surface (a cube on a slab sits at y+0.5) —
   stacked WITHOUT the gap. Old worlds render byte-identically; invalid
   yoffs are refused loudly; place/fill ops accept yoff.
4. **Folder right-click leads with "Fix all in this folder…"** and the
   broken count (it was two menus deep — which read as not there).
5. **Multi-part edits.** ctrl/shift-click (list or viewport) builds a SET
   of parts; the PARTS BATCH bar offers RECOLOR / MOVE / SCALE / DELETE /
   COPY across the set via `POST /api/parts/action` — transforms on the
   DSL text, filed as the asset's NEXT revision (the compiler judges).
6. **The tab bar docks in a corner** (bottom-right default; a switch on
   the bar flips it to the left, remembered) — it no longer covers the
   bottom-centre dock.
7. **The paste box, fixed at both ends.** PASTE WORLD JSON is a wide
   20-row textarea with "PREVIEW THE OPS", a live parse preview (op counts
   while typing) and PASTE FROM CLIPBOARD. The ask dialog's confirm button
   defaults are the neutral OK/SAVE now (RENAME leaked onto every
   single-line door); the three real rename doors say RENAME explicitly.
8. **Batch resize + the sizes read.** `POST /api/assets/resize` (factor or
   targetHeight — geometry only), the `resize` plan op, and the `size`
   READ op (per asset WxHxD in VOX and METRES, 16 vox = 1 m; part counts;
   shape census; clips). The plan prompt teaches THE TWO-PHASE PATTERN:
   measure first (size/inspect), compute from the numbers you actually
   read (factor = target/measured — say the numbers), then act.
9. **SFX is a track.** `soundbank <name>` documents (the same sfx
   statement the model track knows, standing alone) compile as kind `sfx`,
   auto-resolve the track, show the SOUND BANK card (PLAY per cue, PLAY
   ALL), and export a real WAV bank (`fmt 'sfx'`).
10. **The scene timeline.** Saved scenes carry a
    `db.scene.timeline.v1` timeline: every placed asset is an ACTOR
    (role-named); timed steps (spawn/hide/move/rotY/scale/clip/fx/sfx/
    camera) play them as one vignette — the shooter-and-bullet example
    from the request. PLAY/STOP/LOOP in the scene panel; the AI doors
    `POST /api/scene/prompt` (real actors + their REAL clips) and
    `POST /api/scene/timeline` (validated; unknown actors refused with
    the real list). Placed scene items carry their boneSubs/clips/sfx
    defs so clip steps pose the real rig.
11. **The lint + the units.** `POST /api/boxmodel/lint` + the `lint` plan
    op: R1 unknown bone/clip/socket/cuboid refs, R4/R5 parent self/cycle,
    R6 out-of-order t, R7 empty clips, R8 missing units, R9 overlapping
    scales, R10 freeform clip names — each with a did-you-mean. Every
    studio export now declares `units` + `voxPerMetre` and carries NO
    scale of its own.

## THE WINDOW / POPUP / TAB CONTRACT (memorize this)

- EVERY popup — static modal or built at runtime — gets exactly ONE
  minimize + ONE close, in ONE place: the `.db-win-controls` cluster pinned
  to the card's top-right corner (`73-windows.js` `dbWinEnsureControls`).
- **Minimize = dock into the tab bar.** `designbridge.win.tabs`
  (`localStorage`) is THE central store of which popups are open, which are
  minimized, and (per-window keys) where they sit. The bottom task bar is
  its visible face, docked in a CORNER (right default, left on flip —
  never over the bottom-centre dock).
- A minimized tab survives a reload as a DORMANT chip; clicking it re-runs
  the popup's real opener (the plan runner gets its remembered plan text
  back via `t.resume`).
- Escape hatches: RESET ALL WINDOWS in Settings (console:
  `window.dbWinResetAll()`), and the boot-time build-stamp reset.

## WHAT WAS VERIFIED IN THIS BUILD (by driving the real app)

- **`checks/verify_v28.py` — 47 assertions, ALL PASS**: world lighting ops
  (zones normalize, scenario save/switch restores sun AND zones, unknown
  scenario refused with the defined list, the prompt lists the rig and
  teaches the ops); yoff (rides the cell, invalid refused, an old world
  round-trips byte-identical); resize (factor halved both test assets'
  geometry, targetHeight=32 fitted both, absurd factor refused); the size
  read (vox + metres + voxPerMetre per asset); the lint plan op
  (rotor_wheel → "did you mean 'rotor'?", out-of-order t flagged, units
  warning); the resize plan op (preview + apply); the sfx track (compile
  PASS "1.3 s of sound", track pill SFX, mesh payload carries the cues,
  the WAV bank export renders); parts actions (recolor/move/scale/copy/
  delete each filed and re-read); the scene timeline (roles ride the
  save, the prompt names the actors and their real clips, a pasted
  timeline validates + persists, an unknown actor is refused).
- **Browser-driven, zero console errors** (agent-browser against the
  running studio): the paste box (title PASTE WORLD JSON, 20-row wide
  textarea, one-liner hidden, button "PREVIEW THE OPS", live preview
  "3 op(s) · place×1, light.zone×1, light.scenario×1"); the LIGHTING card
  (zone added via the button, one real PointLight in the scene, all tune
  controls); the taskbar (chip spans x1057–1268 of 1280, the corner
  toggle flips it to x12 and back); the folder menu ("Fix all in this
  folder… / all compile" first); the selection batch (COPY THE CONTENTS
  + BATCH RESIZE present; the copy itself exercised — 3 assets → 3 named
  fenced documents); multi-part selection (3 parts via ctrl-click, scope
  row "3 PARTS: torso, head, left_arm", the batch bar with all five
  actions); the SOUND BANK card (auto-renders on stage, 3 PLAY buttons +
  PLAY ALL, cue click clean).
- **Regression floors all still pass**: `verify_all` 40/40, filing
  options ALL PASS, prompt ops ALL OPS PASSED, `test_geometry` 35/35,
  model prims ALL PASS.

## NON-NEGOTIABLE RULES

1. Human-as-relay: every capability stays a JSON op; reads return data;
   stops are pages. No capability may become button-only.
2. The compiler is the only judge: never claim success from a compile
   alone; syntax PASS + geometry PASS is the floor, views and the rubric
   are the judge. Never fabricate geometry, reports or placeholder boxes.
3. Backward compatibility: models that compiled in older builds must keep
   compiling (the `--audit` flag must stay 100%).
4. World gen keeps everything: block shapes (Core 12 forms), coordinate
   handling, `for`/`while`/`if`/`let` + `$var` control ops, `repeat`,
   asset placement, sun/texture/animation/sfx ops — AND the new lighting
   ops + yoff lifts.
5. Version stamps move together: `ui/index.html` (`window.DB_BUILD`, the
   `BUILD 12.4-7` chip, every `?v=` tag) and `studio/http_api.py`
   (`BUILD_ID`) must agree on every bump.
6. Units: 16 px = 1 metre everywhere, world blocks are 1 m cells; every
   export declares `units` + `voxPerMetre` and carries NO scale of its
   own. See JSON_FORMATS.md §2.
7. The flora prototype trees live OUTSIDE the bundle (`../flora_prototypes/`);
   the operator's library shows only their own work. Do not move them back.
8. **ONE filing vocabulary.** Any new door that files an AI answer MUST
   render the shared filing options block (`21b-filing.js`,
   `renderFilingOptions`). The batch repair round always re-opens on NEW
   VERSIONS.
9. **Paste boxes are multiline.** Any door that accepts an AI reply MUST
   use `askText({multiline: true, ...})` (wide for long documents) with a
   confirm label that says what the door DOES — never a one-line input,
   never a borrowed default label.
10. **The world drag is NOT inverted by default** (`worldOrbitGrab` =
    object feel, `worldOrbitInvert` stays a deliberate flip) — do not
    "fix" the direction.

## FIRST MOVES FOR YOU

1. Read APP_STATE_SPEC.md fully; skim CHANGELOG.md top-down; read
   FEATURE_SOLUTIONS.md and JSON_FORMATS.md — they are the reasoning
   record for everything in -7.
2. Run the regression floors:
   `python3 checks/verify_v28.py` (47 checks) and
   `python3 studio_server.py --workspace <ws> --audit`.
3. Drive the studio like the operator does before changing UI code — a
   headless browser against a running server is how every -5 through -7
   bug was found. Do not trust "it should work".
4. Read EXTRA_SPECIFICATION.md before touching the window system, the
   filing block, the SFX pipeline, or the world ops language — it is the
   contract for each.
