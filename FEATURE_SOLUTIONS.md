# FEATURE SOLUTIONS — the request, the approaches, the choice, the why

## The 2026.12.5-3 solution log

**1. "The top area is WAY too crowded, everything stacked horizontally,
the search bar crushed invisible."** The diagnosis first: the header was
not merely dense, it was a MAGNET — three other scripts injected their
controls into its right cluster at runtime (the BUILD/SCENE/WORLD mode
rail, a second AUTOMATE pill, PROMPTS), so the designed bar grew to 15+
controls at boot regardless of what the markup said. Approaches: (a)
more responsive-collapse tiers (a breakpoints treadmill — the next
injection re-breaks it), (b) an overflow "…" menu in the header (hides
the problem; the mode switcher becomes a hunt), (c) a PLACEMENT RULE
plus homes for the migrants. Chose (c): LEFT = identity (logo, project,
VERSIONS + its dirty badge), MIDDLE = status + THE SEARCH BAR as a real
flexible bar (`flex-1 min-w-[130px] max-w-[480px]` — spare width flows
INTO it, so crushing it requires crushing the window itself) + AUTOMATE
+ PROMPTS, RIGHT = edit actions only (undo/redo/history as one joined
segmented pill — the "place that fits" for journal controls, beside
SETTINGS and NEW_ASSET). The mode rail moved to the BOTTOM DOCK leading
the camera cluster (a mode switcher belongs where the work is), with
AUTOMATE merged as its fourth segment — one rail, four modes, one fewer
header pill. The BRANCHES pill moved into the VERSIONS window (same
domain), reachable also via B. Verified by a vision-model review at
1366/1920/2560: no overlap, nothing cut off, search fully readable —
rated 6/10 (dense but functional) at 1920, 3/10 at 2560.

**2. "The circle buttons when something is selected are way too full —
scroll or don't make it all one row."** Approaches: (a) horizontal
scroll (hidden controls are undiscoverable), (b) an overflow menu (the
common tools must stay one click), (c) TWO ROWS by role. Chose (c): the
SCENE CARTRIDGES header split into a title row (title · count · list/grid
· minimize) and a toolbar row (NEW · FIND · SELECT · ANIM · SORT ·
broom) — fixed-size icons, flexible gaps, nothing covered at any pod
width; the broom (injected before SORT by 64-dates-stats.js) lands in
the toolbar row naturally.

**3. "All the features of a single model should have their batch
version — and the user should be able to give a custom instruction on
the selection."** The parity audit: the single-model surface has fix /
restyle / resize / animate / map textures / rename / move / track /
export / delete / lint / copy-source; the batch menu had all but
custom-edit, lint-as-a-report and the missing-animation catch-up.
Approaches for custom edit: (a) client-side prompt gluing (a second
prompt builder to drift from the server's), (b) reuse the repair round
with the instruction stuffed into the doctrine (a lie in the contract),
(c) a real server round: `editbatch_prompt` — the operator's instruction
is THE contract, the grammar rides once per track, full sources ride
per asset, the output contract is one fence per asset under the same
names, so the intake and the filing block work unchanged. Chose (c),
wired into the workshop modal as a mode (instruction editable, prompt
rebuilt debounced). LINT THE SET: the R1-R10 lint over the selection as
a report modal (the read-out FIX THE ERRORS acts on). Verified: the
menu carries 13 ops; the custom flow ran end to end in the browser.

**4. "The animation popup should show the display and details of the
animations, the user can edit them, hovering should show the
animation."** The old control was a bare `<select>` — names only.
Approaches: (a) enrich the `<select>` (a dropdown cannot host live
previews or edit buttons), (b) a modal per pick (a modal for a
one-click switch is ceremony), (c) a shared anchored POPUP component.
Chose (c): `82-clip-picker.js` — every clip row with its stats
(duration, keys, bones, events, loop), HOVER previews the clip live on
the placed asset (the tick loops already animate; hover just switches
the clip pointer and restores it on leave), click picks, STAND STILL
stops, and the pencil opens the clip's OWN DSL (extracted from the head
source) in the multiline editor — SAVE merges it as the asset's next
revision through the same `/api/animate/apply` the paste door uses, so
the compiler stays the only judge. Integrated into the world's placed
assets AND the scene's placed actors (with a new scene tick so actors
animate outside timelines too).

**5. "Add missing animation: add a requirement to a folder, check all
members, prompt for the ones still missing."** Approaches: (a) a new
"gap prompt" builder (a second prompt format to maintain), (b) reuse
the batch animate prompt as-is (it asks for every clip — a catch-up
that rewrites what already exists), (c) teach the EXISTING batch
`missingOnly`: per rig, CLIPS WANTED becomes exactly the required clips
it lacks (judged against its folder lock), complete rigs drop out, and
the prompt explicitly says not to resend existing names (a resent name
REPLACES). Chose (c) — one prompt format, one paste door, plus the
coverage scan first so the operator sees who is missing what before
any round. Doors: the folder right-click and the batch menu. Verified:
lock → coverage ['death'] → prompt asks exactly 'death' and says do-NOT
resend → merge compiles → coverage complete → second round empty.

**6. "Show EVERYTHING that will be applied when creating a model into
that folder — in detail."** Approaches: (a) reuse the identity card's
call and render it in place (the identity card is asset-scoped; folder
preview needs folder-scoped ladders for every key at once), (b) a new
one-call endpoint that gathers everything the folder applies.
Chose (b): `/api/folder/preview` — lock ladder + text, anim lock with
descriptions, scoped-default ladders (slot bindings, block shape,
target size, style budget), export formats — and the START NEW ASSET
dialog renders it the moment a folder is picked (a typed new folder
re-reads too; the studio-defaults answer is stated just as loudly).
The BULK banner got the Clips row in the same pass (the animLock
already rode the batch prompt; now the banner SAYS so before the
prompt is copied).

**7. "The settings should have a full connection with the JSON AI
input/output — every section a copy prompt + paste result, ONE prompt
that sets everything, the JSON setting which setting goes to which
path."** Approaches: (a) per-section ad-hoc prompts (N formats to
drift), (b) a generic "settings chat" with no schema (nothing to
validate), (c) db.settings.v1: one document (sections[] of
{section, scope, value}), one prompt builder that teaches the format +
the scope vocabulary + the current values, one applier that validates
every row first and reports refusals without blocking the good rows.
Chose (c), on the standing JSON contract rules (explicit fields, no
silent drops): rows carry their own scope (global / dir:<folder>), so
one paste can set a folder's palette, another folder's clips and the
studio relay at once; value null CLEARS; engine/mirror are studio-wide
and refuse other scopes; styleLock clears through the same set_lock
door the page uses. UI: the whole-tree row on the settings page header
+ an AI chip on EVERY section card (menu: copy prompt / paste JSON).

**8. "A markdown spec on how the system compiles models and animations
so a Java Minecraft-like game can compile them too."** Approaches: (a)
point at the code (not a spec), (b) document the JSON schema only (a
schema without the runtime math produces engines that render but
animate differently), (c) the full pipeline walkthrough: DSL → parse →
validate → boxmodel JSON → the exact runtime math, with the easing
formulas ported verbatim and a Java class sketch. Chose (c):
COMPILATION_SYSTEM_SPEC.md — including the reset-to-rest rule,
per-bone per-channel sampling, stepped playback, event firing on
crossing, and the bit-for-bit test list.

**9. "Spec the block-gap handling: 1/8 accuracy, the GCD, no gaps in
any permutation."** STACKING_GRID_SPEC.md states the law as the operator
proposed it and the code executes it: every core form's height in
eighths, the GCD as THE snap grid, `yoff` as the sub-cell lift, the
four placement rules (real top surface, side-inherit, asset-top ray
height, flat ground), the ops validation, rendering/collision guidance,
and — the proof as code — the property test that every reachable
surface is a grid multiple for every permutation.


## The 2026.12.5-1 solution log

**1. "The dropdown's search bar shows when the dropdown is not opened,
and it covers things."** Approaches considered: (a) raise the specificity
of `.hidden` (a utility-class arms race with the CDN), (b) load the
studio stylesheet BEFORE Tailwind (breaks the deliberate override order
the rest of the file depends on), (c) stop relying on the utility at all.
Chose (c): the component's open state is now its OWN class in the
component's own stylesheet (`.dbcombo-menu` default `display:none`,
`.dbcombo-menu.open` flex), which nothing can out-cascade, and the JS
toggles `.open` (still syncing `.hidden` for anything that checks it).
The same audit added `#id.hidden{display:none!important}` guards for the
pods' collapsed pills and the errors badge — the class of bug is now
structurally closed, not patched per-instance. This also fixed the "dead"
BUILD-tab collapse button: it was never dead, it was buried under
invisible always-open menus that ate the click.

**2. "The error badge overlaps the search bar."** Approaches: (a) hide
more pills at narrower widths (a breakpoints treadmill), (b) let the left
cluster shrink (a glass pill crushed to nothing looks broken), (c) MOVE
the badge. Chose (c) + a strip-behaviour fix: the badge is a STATUS, so
it stands in the status strip right before the search door, and the
middle strip left-anchors and clips at its own edge (a centred overflow
spills both ways - that is how the overlap read). Verified in the
browser at 1920 and 2560px with the badge forced visible: a 12px gap.

**3. "The light should be made bigger, which should affect how it
illuminates - the physical size. Also direct me to where it is."**
Approaches for size: (a) reuse `markerSize` and make it scale the light
too (conflates the handle with the lamp - the operator tunes them for
different reasons), (b) scale `radius` (reach is a different axis; a
bigger bulb is not a farther throw), (c) a new `size` field that scales
the bulb AND the distance/decay (physical: a bigger lamp at the same
power covers more area, softer). Chose (c), defaults preserving every
saved zone (missing size = 1 = the old lamp). The beacon: a camera
flight lands you NEAR, never AT - a 2.4s additive beam + two sonar rings
at the lamp says "here", visible with gizmos off, fired by the row name,
GO TO, and the viewport gizmo click.

**4. "Exporting hundreds of assets should be faster, and the loading
should show more detail."** Approaches: (a) chunked progress headers
(requires fetch streaming + special client), (b) WebSocket push (new
transport for one feature), (c) a job registry with polling. Chose (c):
POST /api/export/job starts a worker thread, GET status polls every
380ms (done/total/current/cancel), GET fetch delivers the bytes.
Threshold at 8 assets - below it the job machinery costs more than the
work it measures, so the direct route stays. Performance: one read pass
(one SQLite connection instead of one per asset) + a 4-worker
ThreadPoolExecutor prebuild (zlib and the image codecs release the GIL).
The UI wraps the ONE shared `exportAssets(...)` in a layer that loads
last, so every export door in the studio inherits both behaviours
without touching a single caller.

**5. "The AI should be able to create and customize its own SFX."**
The sound-bank track already compiled, previewed, and exported WAVs -
what was missing were the DOORS. Fixed each: a real compiling starter
document (was: a model document in a sound bank's clothes), a SOUND BANK
card in the START NEW ASSET dialog, a one-click WAV button on the bank's
card (was: buried in a right-click menu's format list), sfx named in
the `create` op's vocabulary, and AUTHOR A SOUND BANK as a Plan Studio
preset.

**6. "World building as an automation - the AI needs to select the
models and know their sizes first."** The ops already existed (`size`
read → `world` → `world.validate`); what was missing was the SHAPE being
taught. The SCENE & WORLD preset now states the phases by name (measure
first, terrain, exact placement, lighting, validate-until-clean), the
`world` op's vocabulary says the two-phase flow, and the world builder's
own STAGED/FULL selection phase moved into the SETTINGS page (it was a
world-panel toggle with no home in settings).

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

---

# The 2026.12.4-10 solution log — every request, the decision and why

## 1. "I can't copy the prompt — it tells me to pick the fields first"

**The diagnosis.** The fields WERE picked — the essentials were on by
default. The failure was a race: the copy handler required `PS.prompt`
to be non-empty, and the prompt is built by a debounced server round
trip (~300 ms after open). A click that landed before the build got a
message that blamed the operator for the app's own timing.

**The approaches on the table:** (a) disable the button until the
prompt lands; (b) make the toast gentler; (c) build on demand.
(a) is the same refusal with a greyer paint — the button is the whole
point of the screen. (b) is cosmetic. **Chosen: (c)** — `psCopyPrompt()`
awaits the SHARED manifest promise (`psLoadManifest`, the same one the
opener uses, so a mid-load click waits rather than duplicating the
fetch), rebuilds the prompt via `psRebuild()`, and copies the moment
it lands. Only a server error stops a copy now; "Pick the fields
first" is gone from the codebase, and a new non-negotiable rule says a
COPY button that demands prerequisites is a bug.

## 2. "Why is there a switch between the prompt and the paste?"

**The diagnosis.** The Plan Studio was two tabs of one modal, split by
mode (configure vs execute). But the round trip is one workflow: build
the prompt → copy → paste the reply → run. A mode split across a tab
switch turned one workflow into a navigation puzzle, and the copy
button was hidden on the execute tab besides.

**The approaches on the table:** (a) keep the tabs but always show both
buttons; (b) one screen, two columns; (c) one scrolling column.
**Chosen: (b)** — the round's INPUTS (task, presets, scope, fields,
capabilities) in the left column; the round trip's two ENDS stacked in
the right column (THE PROMPT with its own COPY PROMPT, PASTE & EXECUTE
with the live preview and RUN IT). (c) was rejected because a single
column makes the prompt and the paste box fight for the same vertical
space. The CSS is the interesting part: the body is a flex column, the
grid is `flex: 1 1 auto` with `grid-template-rows: minmax(0, 1fr)` —
WITHOUT that row cap the grid's row grew past the card and the last
field rows slid UNDER the footer, clipped mid-text (found by driving
the browser, fixed by the cap). `openPlanStudio('execute')` (the old
"Run a plan" doors) focuses the paste box instead of switching.

## 3. "Can't we make it show the setup button on the main screen?"

**The diagnosis.** The Plan Studio lived INSIDE the AUTOMATE surface:
open the surface (a segmented control + the A hotkey), then find the
button inside its card stack. Two steps and a hidden prerequisite for
the studio's most powerful door.

**The decision.** A dedicated AUTOMATE button in the top bar's centre
cluster (`#top-automate-btn`), always visible (label folds out at
1400px, icon never hides), opening `openPlanStudio()` from anywhere.
The AUTOMATE surface keeps its own door for those who live there; the
command palette gains the same round. Nothing else moved.

## 4. "A setting that maps which type of model exports as what — model as JSON, texture as JPG"

**The approaches on the table:** (a) a global enum on the settings
store (UI-only); (b) a per-asset meta; (c) a scoped setting shaped
`{track: format}`.
(a) cannot express "textures leave this folder as jpg"; (b) is a
per-asset chore, not a setting. **Chosen: (c)** — `export_formats` in
the same `scope_settings` table and `SCOPE_KEYS` vocabulary as every
other scoped default, so it layers per track (folder beats project
beats global), resolves through the same ladder, and is speakable by
the existing `scope` plan op and `/api/scopes/set`. The cleaner drops
unknown tracks and impossible pairs (texture→glb) and CLEARS on an
empty result rather than saving a broken row. `fmt=mapped` on the
single and bulk export routes resolves the asset's track through the
ladder; `.jpg` converts the real render through Pillow (an honest
error if the package is absent) so a jpg export is a REAL JPEG, not a
renamed PNG. The DEFAULTS follow each track's natural interchange:
model/structure/flora → json, prop → glb (profile-built props have no
boxmodel json — the demo coffee_mug taught us), texture → png,
sfx → wav.

## 5. "The palette / animation / project-and-folder settings need to be in the SETTINGS page, not only behind a folder right-click"

**The diagnosis.** Five surfaces owned pieces of the settings: the
folder right-click (a one-off style-lock dialog), the LOCKS page
(style + animation + raw scoped defaults), a SETUP popover (slot
bindings/blockshape/target size/budget), the ANIMATE modal (animation
lock), and the SETTINGS button (a small relay dialog — that also hid
below a 2000px-wide window, so on a normal screen there was no SETTINGS
button at all).

**The approaches on the table:** (a) link the SETTINGS button to the
LOCKS page; (b) build a NEW settings page that duplicates those
editors; (c) make ONE settings page that owns everything, and turn
every old door into a redirect.
(b) duplicates every editor (the exact scatter the complaint is about);
(a) leaves the relay dialog orphaned and the button hidden. **Chosen:
(c)** — `ui/js/79-settings-page.js` builds the SCOPE RAIL (ENGINE &
RELAY / GLOBAL / every project / every folder / the WHAT APPLIES WHERE
resolver) and, per scope, the full editor stack: colour palette, animation
defaults, scoped defaults (with real editors, not raw JSON), and the
export mapping. The SETTINGS button is always visible and opens this
page; the folder right-click opens it ON the folder's scope; the LOCKS
page is a redirect; the relay form keeps its IDs and its SAVE RELAY
footer. One lesson baked into the code: the rail paints from a
MutationObserver on the modal's class list, not from patching
`openSettings` — 17-wiring binds the button to the original function
object at boot, so a later reassignment of the name is invisible to
the click. Watching the class is the one hook no door can dodge.

---

# The 2026.12.4-9 solution log — every request, the decision and why

## 1. "Pasting a World JSON spirals into a runaway loop spamming random assets"

**The diagnosis.** The pasted JSON was AI-written, and the world prompt
taught the catalog - so the AI (never having seen the names) emitted a
loop over "all assets" with invented or wildcard-ish names. The old
resolver resolved what it could and SKIPPED the rest op by op, so nothing
stopped the loop; 10,000 while-passes × several assets per pass later,
the scene was full of strangers.

**The decision, made as three walls rather than one:**
1. **Strict resolution at the op level** (worlds.py `_resolve_asset`):
   exact id / exact name / explicit alias, or a FATAL WorldAssetError
   naming the closest real names (did-you-mean). A fatal error — not a
   SKIPPED row — because a half-resolved paste is exactly the runaway
   state the operator caught. Nothing is written when it fires.
2. **The budget at the expansion level** (`MAX_ASSET_PLACEMENTS = 250`):
   counted at EMISSION time inside `_expand`, so a malformed `for`/`while`
   dies before a single placement runs. Chose counting-at-emission over
   counting-at-execution because a runaway loop's cost is the expansion
   itself. `assetCap` in the document header raises it deliberately — a
   conscious decision, never an accident.
3. **The prompt level** (worlds prompt): forbid the pattern by name
   ("NEVER loop over all assets or invent unrequested asset placements")
   and teach the exact-resolution consequence, so the model avoids the
   walls instead of hitting them.

**Why not fuzzy matching?** The user's own words: the world filled with
assets that were never asked for. A fuzzy resolver IS that failure mode.
Exact + did-you-mean gives the AI the fix in the error message.

## 2. "Self-check scripts are stale relative to the new features"

**self_check_source.py**: rewritten to run every track through the REAL
compiler — the flora branches were dead code referencing undefined
variables (never reachable, so never noticed); now flora renders a real
side silhouette via `fb.ascii_side`. The boxmodel lint question was
"lint the JSON file" vs "lint what the AI writes": chosen the second —
the compiled model rig is serialized into the boxmodel shape and linted
by the very same `lint_boxmodel` R1–R10, so one rule set covers both
formats. Units: every bounds line is doubled with the metre conversion
(16 vox = 1 m, 1 cell = 1 m) because world-mode placement needs metres
and the AI should not do arithmetic.

**self_check_world.py**: chose BOTH modes over one. With a studio
workspace it does the real dry-run (asset names checked, and now the
compileReport). Without one — or with `--offline` — a pure-python
simulator using the studio's own expression evaluator expands the same
control ops and counts the same cells (erase counts the box ceiling,
clear is reported as unknown, and the report says so). Exit codes: a
runaway loop, an invalid yoff, an unknown asset name, or a >10,000-block
/ >250-asset spike → exit 1, matching the studio's confirmation gate;
`--allow-spike` accepts a deliberate batch.

## 3. "Unify the automation entry, rename the confusing buttons"

**The decision**: ONE modal, PLAN STUDIO / AUTOMATION, two tabs —
CONFIGURE & PROMPT AI and PASTE & EXECUTE PLAN — instead of merging the
two old dialogs' code. The stepper (67) became tab 1's body; the paste
dialog's preview engine (46) became tab 2's preview; the old openRunbook
is now a stub that opens tab 2, so every existing caller (command
palette, AUTOMATE panel, prompts shelf) finds one door. The confusing
names were replaced with the honest ones: "AI Permissions & Scope",
"Generate Plan Prompt" (the copy button), "AI Capabilities" (the
cheatsheet, now inline), and the TASK / GOAL field at the top.

**Autonomous presets**: four one-click chips that pre-populate the goal
and the sections rather than auto-RUNNING anything — the human-as-relay
architecture means the operator always stays between the machine and the
library; a preset that acted on its own would break the contract.

**Task groups**: server-side columns (task_group_id, task_title via
ALTER TABLE — existing tables are never rebuilt) + the plan JSON fields
+ the runner passing them on apply. A follow-up plan pasted while a task
runs inherits the group automatically — that IS the relay loop
(Plan → Report → Plan 2) the operator described; the history draws each
group as one collapsible folder.

## 4. "Folder multi-selection, checkboxes, shift-click, empty folders"

**Chosen model**: folder selection as its own state
(`state.folderSelection`) beside the asset selection, NOT "folders
expand to their assets on tick". Reasons: (a) an empty folder must be
selectable — expansion erases it; (b) the two counts must stay visible
("3 folders, 12 assets selected"); (c) batch delete needs to remove the
folder ROWS too, not just their contents. Ctrl+click keeps its old
meaning (folder + contents in one motion) AND now selects the folder
itself. Shift+click ranges across the merged visible-target list
(folders and assets in tree order), the same way asset ranges work.

**Batch delete undo**: the VCS already snapshots the whole studio state
(`vcs_commit`) — chosen over a bespoke undo log because one mechanism
the operator can already see (the versions pill) beats a second one they
cannot. The confirm dialog says a restore point is committed first.

## 5. "Multi-folder batch fix points at a single folder"

**The decision**: the UI passes the full `folders[]` to the endpoint, and
the endpoint walks each scoped folder (`_multi_folder_projects` — one
SQL-backed read per folder, deduped for overlapping scopes). Display:
removable scope chips + a + ADD FOLDER combo picker, rather than a
multi-select — chips read as "this round is THIS set of folders" and can
be trimmed without reopening anything. Each broken row is badged with its
own folder, because "village/tower" vs "mobs/tower" was exactly the
ambiguity the operator named. The one-folder picker stays for the common
case and RESETS the scope when used.

## 6. "Native dropdowns cannot be typed into"

**dbComboSelect** as a progressive enhancement, not a replacement: the
native `<select>` stays in the DOM as the source of truth (options are
read at open time so rebuilt hosts stay in sync; picking fires a real
change event so existing listeners never know), and a MutationObserver
enhances `.ds-select` + `[data-combo]` selects as they appear. Chose this
over rewriting every dropdown call site: ~40 select usages across 20
files, one component, zero call-site changes. Multi/size selects and
`data-combo="off"` are left native. The menu flips up or down by
measuring the button's viewport room, so nothing clips off-screen.

## 7. Plus the -8 handoff items (landed in this build)

- **Compile report before apply**: counted at execution time inside
  `apply_world_ops` (the same run that applies), not a separate simulator
  — the preview and the apply can never disagree. The dialog gates APPLY
  behind a checkbox when the caution lines are crossed; the ask dialog
  gained `bodyHtml` + `gate` options rather than a new dialog type.
- **Light gizmos**: one composite group per zone (orb + billboard +
  range sphere + ground ring + selection halo). markerSize scales the
  core/billboard only — the reach ring/sphere track radius — so "make
  the marker bigger" can never accidentally mean "light more area".
  Click-to-focus is an eased camera tween on the studio's own orb model,
  not a camera swap; viewport picking runs in capture phase and stops
  propagation, so a light click never places a block.
- **Full scenario snapshots**: saved as extra fields on the scenario
  (`assetAnims`, `groupAnims`) keyed by `projectId@at`, normalized in
  `_normalize_world` so old worlds load unchanged. The mid-apply save
  reads the LIVE placement dict (the bug the verifier caught: the saved
  list is only written at the end of an apply).
- **world.validate**: a read endpoint + a read plan op sharing one
  storage method; AABBs computed from each asset's head-revision bounds
  string × scale with a rotY-aware footprint (yaw rotates x/z, height
  unchanged), because a rotated tower's footprint is not its bounding
  box's transpose.
- **Form ID 12**: NATURAL_COLUMN defined at 12 (a tapered organic
  column), ground_extend → 13, diag_brace_45 → 14 — moved rather than
  macro-emitted, because the engine's FormLUT is positional and a
  compile-time macro would leave the engine's table without rows 13/14.
