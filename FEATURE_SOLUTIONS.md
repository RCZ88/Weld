# FEATURE SOLUTIONS — the request, the approaches, the choice, the why

One section per request in this round. Each section answers the four
questions the operator asked to be documented: **what was requested**, **the
approaches that were on the table**, **which one was chosen and why**, and
**what the feature actually does now** (files, endpoints, ops, doors).

The standing question behind all of them: *"is it to make it multiple steps
so that the AI can check and retrieve the sizes, or is it to update the
self-review script so that it's able to render stuff?"* The answer this
build gives, over and over: **BOTH, one per side of the relay.** The AI's
side gets read ops (query/inspect/size/lint) so a plan can MEASURE before
it acts; the studio's side gets validators and check scripts so nothing
lands silently. What is never chosen: guessing. Every feature below is
either a measurement, a validation, or an edit that is itself measured.

---

## 1. Copy the sources of a multi-selection

**Requested**: "im unable to copy the model sources when selecting multiple
model (I SHOULD BE ABLE TO)."

**Approaches**: (a) a new endpoint that bundles sources; (b) fix the
existing menu entry that already promised it; (c) export-as-file.

**Chosen**: (b) — and the discovery is the point: the menu entry ("COPY THE
CONTENTS") had existed since the selection batch was built, and clicking it
threw a ReferenceError because `selBatchCopyContents` and
`selBatchRestyle` were **never written**. The feature was not missing; it
was a promise with no code under it. Same for the RESTYLE entry next to it.

**Implementation**: `ui/js/70-selbatch.js` — both functions implemented:
per ticked asset, the lazy full view (`GET /api/asset/<id>`) yields the head
revision's dsl; the copy joins them as `# name — track — tag status`
headers with fenced blocks. BATCH RESIZE (below) joined the same menu.

**What it does now**: tick twelve models → SELECT BATCH PROCESSES → COPY
THE CONTENTS → one clipboard paste carrying all twelve documents, ready
for a chat. Browser-verified: 3 assets → 3 named, fenced documents.

## 2. World lighting: zones, modes, and both hands on the rig

**Requested**: "the lighting on the world feature is just WRONG … it should
be that the ai and the user should be able to control the light zone and
to make different modes or like different scenarios with different
combinations of lightings animation combinations."

**Approaches**: (a) more sun presets; (b) sun controls in the panel only
(user-only); (c) a lighting RIG as data — named local zones plus named
scenario combinations — driven by both a panel card and world ops.

**Chosen**: (c). A preset is a number, a control is one hand — the request
was for a RIG both hands can drive and for combinations that persist.
The rig is data (`world.lighting`), so the operator and the AI edit the
SAME list and a saved mode is a document, not a UI state.

**Implementation**:
- server: `studio/storage/worlds.py` — the lighting section on every world
  doc (zones + scenarios + active), normalized and clamped; ops
  `light.zone` (place/tune/remove), `light.scenario` (save/switch/delete/
  clear), `light.set`; `studio/prompts.py` — the world prompt lists the
  rig as it stands AND teaches the light ops.
- client: `ui/js/75-world-light.js` + the LIGHTING card in the world panel
  (`ui/js/63-world-builder.js`): add a zone at the screen centre, tune
  colour/reach/power/animation (none/pulse/flicker/breathe/spin) inline,
  SAVE MODE AS… snapshots sun+zones under a name, chips switch the whole
  rig in one click. Each zone is a real `THREE.PointLight` with a visible
  bulb, animated on the same `worldTick` clock as the block groups.

**What it does now**: dusk over the arena in one click, the AI can author
the same rig in one paste, and "wrong lighting" is one chip away from
right. Verified live: ops apply, scenarios switch (sun AND zones), the
prompt carries the rig, an unknown scenario is refused with the defined
list.

## 3. Right-click a folder → fix all in this folder

**Requested**: "right clicking on a folder should show the fix all in this
folder."

**Approaches**: (a) keep it in the "Batch rounds" submenu; (b) promote to a
top-level entry with the broken count.

**Chosen**: (b) — it was ALREADY there, two menus deep, which reads as "not
there." The menu entry now leads the folder menu and carries the count
("3 broken" / "all compile") so the answer arrives before the dialog.

**Implementation**: `ui/js/27-ctx-menu.js` — the entry is first in the
folder menu, computing the broken count from the same head-commit data the
badge counts. The dialog it opens is the unchanged batch workshop, which
since 12.4-6 files the reply as NEW VERSIONS by default.

**What it does now**: right-click → first line is the fix. Verified in the
browser: "Fix all in this folder… / all compile" leads the menu.

## 4. Select multiple parts to edit

**Requested**: "we should be able to select multiple parts to edit."

**Approaches**: (a) scope every AI prompt by a comma list; (b) a checkbox
multi-selection with per-set transforms; (c) full in-viewport gizmo
editing.

**Chosen**: (b). The AI-scoped route still costs a round trip per edit and
the gizmo route is a project of its own; a checked SET plus five honest
transforms (recolor/move/scale/delete/copy) is what "edit these parts"
means in a document-based studio. The transforms run on the document's
TEXT — the numbers the next AI round sees are the numbers that changed —
and file as the asset's NEXT REVISION, so the compiler judges every edit
and the previous state is one checkout away.

**Implementation**: `ui/js/11-components.js` — ctrl/shift-click in the list
or the viewport builds a set (the old single selection still works);
`ui/js/76-parts-batch.js` — the PARTS BATCH bar (RECOLOR / MOVE / SCALE /
DELETE / COPY); server: `studio/storage/parts.py` + `POST /api/parts/action`
— section-aware rewriting (a bone's lines and everything indented under
it; a structure's material line), primitive scalars (r/h/w/d) included in
scale, verbatim passthrough for anything unparseable.

**What it does now**: ctrl-click `torso`, `head`, `left_arm` → the scope
row names all three, the bar appears, RECOLOR lands one hex across all
three parts in one revision. Browser-verified; API-verified (recolor,
move, scale, copy, delete each filed and re-read).

## 5. Slabs and thin blocks: stacking without the gaps

**Requested**: "how IS THE HANDLING OF THE SLAB BLOCKS AND THE THINNER
BLOCKS for the structure? HAVE WE MADE SO THAT WE CAN STACK STUFF ON TOP
OF THE OTHER WITHOUT THE GAPS?"

**Approaches**: (a) sub-grid blocks (half-cells as first-class keys);
(b) a vertical lift `yoff` per block cell + flush-snap placement;
(c) nothing — the structure track already stacks thin parts flush.

**Chosen**: (b) for the WORLD grid, because (a) doubles the key space and
breaks every existing world, and the gap the operator sees is exactly
the "block snaps one whole cell up" moment. `yoff` ∈ {0, .25, .5, .75}
rides the cell (old worlds: the key is absent → byte-identical), the
renderer lifts the form by it, and placing against a block's TOP face
snaps flush onto that block's REAL surface: a cube on a slab sits at
y+0.5, a slab on a quarter plate at +0.25. Side faces and full blocks keep
the integer grid. The AI can pass `yoff` on place/fill ops; an invalid
lift is refused loudly (a silent 0.3 would render a hairline seam).
(c) is ALSO true and worth saying: STRUCTURES are arbitrary from/to boxes,
so thin walls, floors and cornices in a structure stack flush by
coordinates already — `checks/test_geometry.py` keeps proving it.

**Implementation**: `studio/storage/worlds.py` (yoff normalize + op
validation), `ui/js/63-world-builder.js` (renderer lift, the
`worldFlushPlace` snap for the ghost AND the placed block).

**What it does now**: slab on slab = one full block, cube on slab = no
gap, and the prompt teaches the AI the same lift. API-verified (yoff
rides the cell, invalid yoff refused, an old world round-trips
unchanged).

## 6. The tabs dock, off the bottom-centre panel

**Requested**: "can we tabs list of tabs thing to be on like the bottom
right or the bottom left so it doesn't cover the bottom center panel?"

**Approaches**: (a) shrink it; (b) auto-hide; (c) dock it in a corner,
operator's choice of which, remembered.

**Chosen**: (c) — the bar is not the problem; standing on the bottom
dock's ground is. Bottom-RIGHT by default (toasts live above the right),
a corner switch on the bar flips it to bottom-left, the choice persists
in localStorage.

**Implementation**: `ui/css/studio.css` + `ui/js/73-windows.js`
(`#db-taskbar` right-docked, `.db-corner-left` variant, the
`#db-task-corner` toggle).

**What it does now**: browser-measured: chip spans x 1057–1268 of 1280 —
the bottom-centre dock is clear; the toggle moves it to x 12 and back.

## 7. The paste-AI-JSON box: a real box, saying its real action

**Requested**: "why IS THE PASTE AI JSON STILL A ONE LINER INPUT IDIOT? YOU
KNOW ITS GOING TO BE LONG WHY IS IT A ONE LINE INPUT BOX?? AND WHY DOES IT
SAY RENAME???"

**Approaches**: (a) widen the one-line input; (b) make the paste doors
multiline (the ask dialog already supports it) and stop defaulting every
confirm button to RENAME.

**Chosen**: (b). The root cause: the world paste door called the shared
ask-dialog WITHOUT `multiline`, and the dialog's button default for a
single-line field was "RENAME" — so a paste-AI-JSON box grew a RENAME
button. Fixed at BOTH ends: the world paste door is a wide 20-row
textarea with PREVIEW THE OPS (plus a live parse preview: op counts while
typing, lighting ops highlighted) and a PASTE FROM CLIPBOARD action; the
dialog's defaults are now the neutral OK/SAVE, and the three actual
rename doors (asset, folder, project) say RENAME explicitly. All other
paste doors audited: already multiline.

**Implementation**: `ui/js/63-world-builder.js` (the door), `ui/js/32-ask-dialogs.js`
(the defaults), `ui/js/16-crud.js` / `27-ctx-menu.js` / `42-workspaces.js`
(explicit RENAME labels).

**What it does now**: browser-verified: title "PASTE WORLD JSON", a
20-row wide textarea, one-liner hidden, button "PREVIEW THE OPS", live
preview "3 op(s) · place×1, light.zone×1, light.scenario×1".

## 8. Batch resize

**Requested**: "a feature to resize certain stuff so that is a smaller
thing, so batch resizings."

**Approaches**: (a) an AI round that rewrites each document (costly, lossy
by prompt); (b) a direct factor transform on the DSL text, filed as
revisions; (c) scale at render time only.

**Chosen**: (b). A resize is arithmetic, not design — the AI round spends
a whole round trip to multiply numbers, and render-time scaling (c) lies
about the document (the numbers the AI sees would no longer be the
numbers that render). The transform scales GEOMETRY only (from/to/
pivot/at/offset/pos tuples; primitive r/h/r2/hole/w/d; structure spacing
and bare tuples), leaves colours/times/angles untouched, and the compiler
judges the result — a bad scale lands as a visible FAILING revision.

**Implementation**: `studio/storage/resize.py` (`rescale_source`,
`resize_documents` — factor OR targetHeight, which fits each asset to a
height by measuring first), `POST /api/assets/resize`, the selection's
BATCH RESIZE door (`ui/js/70-selbatch.js`), the plan op `resize`
(`studio/runbook.py` — preview checks names/factor/revisions, apply runs
the same storage path the selection uses).

**What it does now**: API-verified: 0.5 halved both test assets'
geometry; targetHeight=32 fitted both; factor 99 refused; a plan's
resize step previews and applies.

## 9. Multi-phase automation: measure, then act

**Requested**: "multiple step, involving requesting the sizes and like
shape and stuff of the item… multi phase. should be available on
automation mode."

**Approaches**: (a) teach the AI to guess sizes from documents; (b) a
`size` READ op that returns real numbers (voxels AND metres) into the
plan report, plus the two-phase pattern taught in the plan prompt; (c)
upgrade the self-check script to measure.

**Chosen**: (b) + (c), per the standing answer: the AI's side gets the
read; the studio's side gets the check. `{"op":"size","assets":[...]}`
answers per asset the width×height×depth in VOX and in METRES
(16 vox = 1 m — the one conversion, declared), the part counts
(bones/boxes), the shape census (what statements the document is built
from), and its clips. The plan prompt now carries THE TWO-PHASE PATTERN
in the read-ops section: phase 1 measure (size/inspect), phase 2 compute
(the factor is target/measured — say the numbers) then resize/compile.
Never hardcode a size you did not read. (c) is already true: the
self-check scripts render and measure documents; the read op surfaces the
same numbers to the AI.

**Implementation**: `studio/runbook.py` — the `size` op (check + prompt
teaching), reusing the head-revision machinery inspect uses.

**What it does now**: API-verified: the size step's report carries
vox + metres + voxPerMetre per asset; the prompt teaches the pattern.

## 10. SFX as an AI-creatable track

**Requested**: "why is the sfx not something the ai can create custom?
like it should be JUST LIKE ANY OF THE OTHER LIKE THE MODEL AND STRUCTURE
AND EVERYTHING."

**Approaches**: (a) keep sfx inside model documents only; (b) a
`soundbank` document kind with its own grammar door, playback, and WAV
export — a first-class track.

**Chosen**: (b). The `sfx` statement already lived inside models (a rig
could carry its own cues) — what was missing was the bank AS THE ASSET:
no track, no prompt, no playback, no export of its own. The soundbank
kind reuses the SAME statement shape (one grammar, two homes), the SAME
voice vocabulary, and the SAME synth (preview and download are the same
samples — that was already true for model banks and is now true for
banks as assets).

**Implementation**:
- `studio/soundbank.py` (parse + report), `studio/compile_bridge.py`
  (kind 'sfx'), `studio/dsl.py` + `ui/js/18-tracks.js` + the track card
  (SFX button, AUTO resolution), `designbridge.py` `prompt_sfx` — the
  grammar door: voices with defaults, params with ranges, the naming
  convention, craft.
- playback + export: the mesh payload carries the resolved cues
  (`studio/storage/exports.py`), `ui/js/77-sfx-track.js` renders the
  SOUND BANK card (PLAY per cue, PLAY ALL in order); `fmt 'sfx'` exports
  the WAV bank (already existed for models; banks ride it unchanged).

**What it does now**: API-verified: a soundbank compiles PASS with
"N s of sound", the track pill reads SFX, the mesh payload carries the
cues, the export renders a real WAV zip; browser-verified: the card
auto-renders with 3 PLAY buttons + PLAY ALL, clicking a cue is clean.

## 11. Two assets, one animation: the scene timeline

**Requested**: "an example for the effect and the new feature which is
using like two asset to make like an animation is like someone shooting
which means a bullet needs to be there and for example a dummy or a target
should be there. that should be a feature we can have for the model
animation."

**Approaches**: (a) author a merged "shooter+bullet" model; (b) a
timeline of timed steps addressed to ROLES in a saved scene — the
vignette as a document; (c) in-engine cutscene scripting.

**Chosen**: (b). (a) couples two assets that deserve separate lives
(the bullet is reused by every gun; the dummy by every range), and (c)
is out of the studio's hands. A scene already places several assets on
one stage; what it lacked was TIME. The timeline is data saved WITH the
scene: every placed asset is an ACTOR (role auto-named from the asset),
and one document of timed steps makes them act together — spawn, hide,
move, rotY, scale, clip, fx, sfx, camera. The bullet IS a placed asset
that stays hidden until its t — that is how two assets make one
animation, exactly as requested.

**Implementation**:
- server: `studio/scene_timeline.py` (the `db.scene.timeline.v1`
  cleaner — unknown actor REFUSED with the real list; clips validated
  against the compiled document), `studio/storage/scopes.py` (roles +
  timeline on saved scenes, old scenes migrate in place),
  `POST /api/scene/prompt` (the AI door: the scene's real actors, their
  REAL clips, and the grammar) and `POST /api/scene/timeline` (the paste
  door).
- client: `ui/js/78-scene-timeline.js` (the player: tween with ease,
  spawn/hide, the actor's own clips evaluated against its own rig, fx
  from the shared bank, sfx through the viewport synth, camera shake;
  PLAY/STOP/LOOP + the step list) + `ui/js/50-scene-mode.js` (placed
  items now carry their boneSubs/clips/sfx defs).

**What it does now**: API-verified: roles ride the save, the prompt
names the actors and their real clips, a pasted timeline validates and
persists (6 steps), an unknown actor is refused. The example in the
request is now the prompt's own taught shape.

## 12. The JSON-format critique: respond as a system

**Requested**: the implementers' critique of boxmodels / machines.json /
blocks.json / naming drift — "we should plan out a solution for [it]."

**Approaches**: (a) answer each point ad hoc in chat; (b) one lint engine
+ one spec document the game's dbcheck can be written from, with the
studio implementing the same rules today.

**Chosen**: (b) — a critique answered only in prose dies in the scroll.
See `JSON_FORMATS.md` (in this bundle) for the full table: the lint rules
R1–R10 (adopted, live, with did-you-mean), the units declaration
(adopted on every export the studio writes), the idle_/run_ convention,
the explicit-fields spec for machines.json, the paint-recipe dictionary
spec, the naming-drift table, the per-cuboid-texture decision (deferred
to the asset track, with the reserved data shape), and the schemas.

**Implementation**: `studio/boxmodel_lint.py` + `POST /api/boxmodel/lint`
+ the plan op `lint`; `designbridge.py` (units + voxPerMetre on the
boxmodel export, no scale fields); `checks/verify_v28.py` §5 drives the
critique's own rotor_wheel example to a did-you-mean error.

## 13. What each check proves

`checks/verify_v28.py` (47 assertions, all passing) and the untouched
older suites (`verify_all` 40, `test_geometry` 35, prompt ops, filing
options, model prims — all passing) — plus the browser drive above:
build 2026.12.4-7 loads clean, the paste dialog, the lighting card, the
zone point light, the corner-docked taskbar, the folder fix-all, the
parts bar, and the sound-bank card were each exercised in the real DOM
with zero console errors.
