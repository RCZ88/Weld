# DesignBridge Studio — Commit Log (per day)

One commit message per build round, grouped by day, so progress is
trackable at a glance. Format: `type(scope): subject` plus the body a
`git log` would show. Rounds are the versions in `CHANGELOG.md`
(`YYYY.MM.DD-N`); the same stamp is the UI build, `/api/health` and
`DB_BUILD`.

---

## 2026-12-21 — the flora-loads round, the fx-substance round, the formats round, the self-check-folder round, the load-honesty round, the copyable-errors / neutral-packer / stage-and-step round, the playback round, the ship-it round

**2026.12.21-5 — fix(runner): the ship-it round - export resolves the HEAD pointer, the sidebar draws the live ledger, a report can never come back empty, and plans are pre-flighted before a step runs**

```
fix(export): BUG 1 - the exporter took commits[0] of an oldest-first
list, so vanguard_base_rig exported a dead v1 for seven straight
rounds while the head was v11/v14/v15, and the skip message said
"does not compile" about a revision selfcheck called PASS. Every
revision decision goes through storage.resolve_export_commits now
(the same head POINTER selfcheck reads); scope=all writes the tree;
every skip names the revision's tag, whether it was the head, and
that revision's real error list. _changes_of carried the same
commits[0] costume - fixed. New revisions op: one read that
diagnoses a stuck exporter.

fix(runner): BUG 2 - the automation popup's left panel was empty
across every round while the runner executed. New
48b-plan-ledger.js: one row per step (plan number, op, target,
state chip done/failed/read/not-run, elapsed ms), stage sections
with dates, failed rows expandable to the exact error with COPY,
read rows expandable to data summaries + full JSON, ask rows with
the operator's answer inline, per-round headers with wall time,
older rounds expandable from recorded (and recovered) reports.
LIVE: /api/runbook/apply live:true streams each finished row to
/api/runbook/live while the page runs - the sidebar paints during
the work, not after; the synchronous path remains the fallback.

fix(persistence): BUG 3 - the most expensive defect in the tool:
rounds 0/2/9/11/15 answered the relay with "(no report recorded)"
while their own summaries said steps ran, because
json.dumps(report)[:200000] cut mid-escape and the parse died.
safe_budget_json trims (read data first, details second, honest
stub last) and ALWAYS parses; the full report lands as a sidecar
json under session_reports/ before the row is written; a lost
report reconstructs from the per-page automation ledger with
partial:true (the kill-mid-page acceptance case); {"op":"report",
"round":N} re-fetches by number; a failed ledger write is said
(historyError), never swallowed; the session context prompt can no
longer claim silence about a round that ran.

fix(reads): BUG 4 - selfcheck showed every clip as "0 key(s),
0.00s" for a rig with hundreds of keys (doc.anims holds Anim
objects with .keys, two readers treated them as the list) - the
operator re-authored 36 clips that were never missing; both read
the real keys and the boxmodel lint finally sees key data again.
validate said "none bound to a texture" from a slot.texture field
that never exists - it resolves resolved_slot_bindings now, the
same ladder as selfcheck, and the two tools agree.

feat(export): FEATURE 1 - export path templates:
layout="{track}/{folder}/{asset}/{asset}_v{rev}.{ext}" with
root/manifest/collision, unknown tokens a hard error, traversal
refused, and a manifest.json per asset (files + sizes, verdict,
bounds in voxels AND metres, colour->texture bindings) that an
engine imports from. Direct door /api/export/layout +
/api/export/recent for the panel.

feat(runner): FEATURE 2 - pre-flight validation. A source-less
compile burned round 12, an assets-less export burned round 4 -
both knowable before execution. validate_plan_issues walks the
plan in order against its own future (creates, compiles, folders,
bones, colours, eases, ask shapes); every apply runs it implicitly
and REFUSES before any step runs, naming the step; issues ride
preview and apply.

feat(automate): the panel this round: every op categorized (BUILD
/ CHANGE / READ & CHECK / EXPORT & DOWNLOAD / STAGE & FLOW /
MAINTAIN) from GET /api/runbook/ops with copyable example steps,
a totals strip (sessions, rounds, steps, ASSETS TOUCHED), an
EXPORTS & DOWNLOADS card, VIEW STEPS on every history entry.

chore(budget): the shape budget carries a revision id
(BUDGET_REV 2026.12.21-5) - "48 boxes / 7 per bone in one prompt,
320 / 20 in another, no version marker" is over. Inspect pages
long sources (source_offset/source_limit/sourceNext); animate
says "merged N clip(s), M existing preserved"; the ledger rows
carry state/target/ms; the self-check bundle is rebuilt in sync
at 49 ops.

checks/verify_v57_ship_it.py - 51 gates over a real workspace and
a live server; the v33-v56 battery re-run green after it.
```

**2026.12.21-4 — fix(bank-transport): the bank plays itself — standalone by default, an effect picker for the many cues one bank holds, an honest no-host, and SYNC TO CLIP as the opt-in model-side demonstration**

```
fix(playback): "WHY IS PLAYING JUST PLAYS THE ANIMATION OF THE
MODEL AND NOT PLAYING THE THING THAT IS SELECTED?" Because the bank's
showcase= directive auto-seeded host + socket + clip into the transport
AND auto-loaded the host model onto the stage, so PLAY ran the host's
clip with the cues silently gated to its event frames - and the
no-host pick left the old model standing. Both halves of that
arrangement are gone: renderBankTransport seeds nothing (the
transport opens standalone: host '', clip '', SYNC off; the
directive's host only LEADS the picker, badged · showcase, and the
tab's showcase row carries a one-click ATTACH / ATTACHED button), and
buildBankDisplay's example-model branch is deleted - the totem /
anchor pad is what every bank opens to, with the badge saying "plays
standalone — the bank IS the display" vs "on <model> — cues land on
it", repainted live on attach/detach. "No host" now rebuilds the
standalone display through the new __bankShowStandalone door; a host
with no head or no mesh is refused with a toast, never a silent
nothing.

feat(picker): "WE THE AI SHOULD HAVE THE ABILITY TO SWITCH BETWEEN
THE MULTIPLE VFX THAT IS PART OF A GROUP." One bank holding many
named cues is on purpose - a cue library, like the export that ships
one file per effect - and it finally has the switch: bank-tp-cue in
the transport ("(all N)" or one cue) plus the cue cards themselves -
click a row to SELECT it (amber ring), click again to hand the pass
back, and the fx canvas click selects too. The precedence is law: a
selected cue beats SYNC and beats the pass - "PLAY plays the thing
that is selected", loop and speed honoured. PLAY's tooltip is the
contract before the click: which cue, how many, landing where, or why
nothing can. The default pass toast says the truth too ("BANK
PLAYING · N cue(s) · standalone - no model").

feat(sync): the model-side demonstration is OPT-IN and HONEST. The
old trigger-on-event toggle (default ON, auto-seeded) is gone; SYNC
TO CLIP is a labelled chip that only exists with a host + clip, is
OFF by default, and picking a clip arms it ("(no clip)" disarms). A
clip whose events wire NONE of the bank's cues used to play the
model's animation to the end with nothing firing - startSyncedDemo
counts the wired cues up front and REFUSES with the fix; a wired
clip plays and the toast names the count. The fx-for-animation
binding itself stays where it belongs - on the model (its clip
events, its sequence steps) - "NOT PART OF THE VFX TYPE
INFRASTRUCTURE".

fix(sequences): a sequence step's vfx/sfx spawned at the bare
stage-centre fallback, never touching the rig it belonged to; the
step now carries the rig's own centre as bonePos/getPos in the
fireEvent ctx, the same anchor a clip event gets.

fix(copy): the SFX dock toggle's title claimed "timing preview, not
the real sound" while it gates EVERY synthesized cue - it now says
what it does. Battery: verify_v53 (41 checks incl. the node harness
driving the real 102 transport through every law above) wired into
verify_all; verify_v52 - shipped in -3 but never actually wired - is
wired in now, which is exactly the kind of lie the ledger gate
exists to catch.
```

**2026.12.21-3 — feat(errors+packer+runner+ui): every compile error copies as one fix package, the prompt selection is neutral with real customization, the runner draws stages with dates and change cards, and the sequences get their door in the model panel**

```
feat(errors): "the errors on the compile source section is not shown
on the report and im unable to copy those errors." strata.fixpack.v1
is ONE copy format for every error surface: the rows, the REAL source
lines, the compiler's FIX hints, and the same errors as a fenced JSON
block - "the fix JSON", pasteable straight to the fixing AI. The
live-lint panel gains COPY ERRORS and paints its rows on the REPORT
tab as a LIVE DRAFT block while the draft differs from the head (one
painter, so the tabs never disagree); the REPORT tab adds COPY AS A
FIX PACKAGE for a failing head; the intake receipt stops truncating -
failed docs list their real rows with COPY ERRORS per document and
COPY ALL FAILURES for the batch (studio.util.parse_report_errors
parses the commit's own report into structured errorRows); the scope
compile names each failure and copies them all. The reports name the
same problem twice on purpose (ERRORS + SYNTAX blocks), so both
parsers - server and client - dedupe on (sev, line, message); parity
asserted row for row.

feat(packer): "the prompt selection is all NEUTRAL, but there's the
option to customize." The manuals stay context-free (asserted); the
customization is opt-in and the operator's: ADDITIONAL INSTRUCTIONS
verbatim, REFER TO (the picked assets' real heads, notes and folders -
a miss is named, never dropped), the FOLDER-SCOPE CONTEXT (one
folder's asset list), and SAVED SELECTIONS - the whole customized
state under a name, one click to load, CLEAR ALL for the neutral
start. build_manual_prompt carries refer/folder through
/api/manuals/build with live storage.

feat(runner): "switch and see between steps and stages... the title
of that stage and the date and the details... SHOW IT DIRECTLY." The
runner consumes the server's per-step ts + changes: every stage page
gets its header (title, details, step range, run date, touched
count), every step is numbered, timestamped and expandable to its
full report + data; change cards (thumbnail, head, status, clips,
sequences, OPEN) ride the step that made them; the ask pages resolve
the AI's show names against the live library and carry everything
BUILT SO FAR above the question; the done page and the session
composer collect THE FINAL CHANGE REPORT (stages with dates, every
asset with a face, animations/sequences/folders) with a copy-out;
strata.report.v2 carries steps[].ts, steps[].changed[] and stages[]
with ranAt + touched for the planning AI.

feat(ui): "where's that feature?" - the ANIMATE modal lists the rig's
sequences (per-step speed/wait/hold/fx/sfx, PLAY, EDIT) beside the
authoring doors, and stays in breath with every combo door. The
tracks line draws the RUNNING sequence as segments (clip length over
its own speed + wait + hold, the live step lit). The dock's FX/SFX/
MUTE/audio buttons group into one pill. The offline sheet
regenerated (290 utilities, two hook classes registered).

test: verify_v52_copy_neutral_packer.py: 49 checks - the parser (incl.
the dedupe law), the fix-package format node-evaluated against the
real compiler's report, client/server parser parity, intake errorRows
over the real door, scope rows, the packer's neutrality + blocks,
the plan rows' ts/changes/show/sequence applied end to end incl. the
missing-clip refusal, static + node gates on the 11 touched client
files, the stamp. verify_all 48/48 live; v49 73/73, v50 93/93, v51
47/47; self-check bundle IN SYNC; live browser boot with zero console
errors and the new doors exercised in-page.
```

**2026.12.21-2 — fix(load+ui+compiler): failing assets render their real shapes and say why - the partial door banks got in 2026.12.20-7 now covers every geometry track; the stage, the card and the error center name the verdict; the compiler refuses to PASS a model with nothing to draw; the plan runner files through the same doors as a paste; the reference docs stopped teaching broken syntax**

```
fix(load): the mesh door returned ok:false for ANY failing geometry,
so a model with one unresolved fx reference (or a flora with one
floating part, or a structure with a disconnected wall) painted the
bare wireframe box - "compiles without error but doesn't load... show
error if something isn't right and not just display empty thing". The
partial policy: real triangles ride WITH every compile error and every
geometry-verdict reason (compileErrors gains a GEOMETRY channel), the
refusal keeps nothing-but-the-reason and now NAMES the first three
rows instead of "1 compile error(s)". The refusal text and the
structure texture resolver are ONE helper each, shared by the passing
and the partial paths.

fix(ui): surfaceStageLoad is the one honesty door every load goes
through - a red chip on the stage ("PARTIAL RENDER - N ERRORS · <asset>
— <first row>" / "NOT RENDERED · <asset> — <reason>" / "RENDERED
NOTHING - named as the studio bug it would be") plus one deduped
error-center row per asset+reason. The library card said "READY" for a
failing head and showed no face: the thumbnail gate was status===PASS
and both renderers refused failing revisions - the thumbnail is now
evidence, not a reward (preview_any draws what was built; both
thumbnail_bytes and preview_png), the list card shows "N ERRORS" in
red, the grid card gains an ERRORS chip. errorCenter.report never set
`kind`, so fresh rows were invisible in both drawer tabs while the
badge counted them - classify at insert, explicit kind wins.

fix(compiler): a bones-only model (no boxes, no prims) PASSED with
zero triangles - the literal empty stage with 0 errors; it is now a
compile ERROR with the fix line. Structure numeric keywords parse
through a safe num() closure: seed=N is a document error naming the
line and the default, never the mislabeled STUDIO-CRASH; the
current_strength alias survives.

fix(docs): the reference docs taught broken syntax - ROADMAP's ruin
used palette/wall/floor/pillar words that do not exist (8 syntax
errors for an AI that copied it), STUDIO_README's ruin named undeclared
materials and floated its stairs, COMPILATION_SYSTEM_SPEC's stalker
fired an fx it never defined, and no gate ran. All rewritten in real
grammar and re-verified PASS; synopsis blocks are marked; verify_v51
now compiles every fenced example in six reference docs.

test(parity): the plan runner's create+compile goes through the same
compile_and_save as a paste - asserted end to end: same head status,
same partial payload, same thumbnail bytes (verify_v51 section C).
checks/verify_v51_load_honesty.py: 47 checks (fixtures include the
operator's real strata_signature_fx - 34 effects render partial with
the over-budget row named); wired into verify_all. BUILD
2026.12.21-2; the self-check bundle re-synced (designbridge.py and
structurebridge.py are byte-copied into it, so both changes
re-copied); the offline stylesheet regenerated for the new utilities.
```

**2026.12.21-1 — fix(flora+fx+formats+selfcheck): the operator's trees load - four cooperating false-FAIL causes found by reproduction and fixed at the root; opacity= and thickness= become grammar and the ghost sprites get substance; PLY/DAE/USDZ/TGA/BMP on every track through every door; the self-check folder is generated from the live tree with a drift gate that bites**

```
fix(flora): the compile validated BEFORE it built - florabridge's
build() fills the parts' sampled points, validate() reads them, and
the route called validate on a parsed-but-unbuilt doc, so every clean
tree was "no geometry was built" (stored FAIL; the mesh door honestly
refuses non-compiling geometry - a blank stage). Build first, then
validate, one order everywhere. OOB samples and 1.5-2.9px section gaps
demoted to honest warnings with fixes (the declared size= is the
author's envelope claim, not a load gate); the contact pass walked
the SMALLER list at stride //30 (the comment said the larger) so
anchored canopies read as floating - the smaller list is now walked
fully against a bucket grid, and build records _host on every attached
part so validate unions the DECLARED attachment before sampling.
preview_any gained the flora branch (the cards were faceless);
export_any gained one too (the track exported nothing at all).

feat(fx): opacity= / thickness= in the v2 grammar - the plain-words
controls the operator asked for - on the spawn line, as effect-header
defaults every emit inherits, and as the ribbon/beam/bolt width on
the render line; ranges a..b; alpha0/size still win when written. The
sprite atlas stops drawing ghosts (smoke 0.22->0.5, dust 0.07->0.18,
flipbooks doubled, fog/distortion/decal multipliers un-ghosted), and
the showcase chip gains the TUNE panel: two live sliders that scale
every fired particle and copy the exact grammar lines for the AI.
Measured in the browser: 59,270 px painted at defaults, 76,686 at
tune 2.0/3.0.

feat(formats): one generic writer set over the flat triangle list
every track already produces - PLY (binary, vertex colours), Collada
DAE 1.4.1 (a material per colour), USDZ (usda + stored zip), plus
generic tris STL/OBJ twins (flora exports at all; structure finally
gets the glb/obj/stl its scope list promised while the branch wrote
only JSON+PNGs) and TGA/BMP for textures. Wired through the scope
mapping, the export menu cards, the settings allowlist, the plan
export op and the MIME table; the mangrove's door files measured
(PLY 60KB / DAE 80KB / USDZ 135KB / GLB 59KB).

feat(selfcheck): the folder is GENERATED - tools/build_selfcheck_bundle.py
byte-copies the compilers + the stdlib closure of studio.selfcheck and
the bank parsers, generates ops_registry.json from studio/runbook.py
(45 ops, 12 scope keys), and SYNC-STAMP.json proves it; --check is
wired into the battery and caught this round's own stamp sweep. The
new dbcheck speaks the 45-op plan check, routes flora in the
build-then-validate order, compiles banks through the bundled v2
parser, and --selfcheck runs the AI EYES standalone (the same
strata.selfcheck.v1, --json for tool-call readers). The README teaches
the current truth. style(ui): the plan parse pages restyled into the
version-control log's design language - state-toned row edges, the op
pill on its own column, rail at log sizes with a state accent bar;
the offline sheet patcher learned self-stretch / backdrop-blur / py-[]
and the gate is green again.

tests: verify_v50 (93 checks) - the operator's three trees PASS on
both report paths with 1836/1516/2936 triangles and an honest-FAIL
control, grammar precedence incl. header defaults and ranges, every
format's real bytes through export_artifacts + the plan op + the live
door, the bundle exercised from a scratch copy incl. a tamper proof,
node checks, BUILD 2026.12.21-1. verify_all 47/47 top-level, v35-v50
green; v47's chip gate accepts the block early-return; v49's
elapsed-window probe pinned by label (it flapped under battery load).
Browser-measured: the three trees paint 30-33% of the stage; the
export menu carries six new cards; the runner walks the restyled
pages. Evidence in the round folder.
```

---

## 2026-12-20 — the pipeline round, the consent round, the chip/vocab/mapping round, the grammar-rules round, then the AI-eyes round

**2026.12.20-11 — feat(eyes+speed+qol): the review an AI can run itself - tests, measures and a SEEING report - served to the operator's card, the plan, and the MCP client; the automation at parity with every user door; the model-open bill halved and then cached; the performance recorder with machine fingerprints; the palette on the keyboard, the reopen shelf, the honest shortcuts**

```
feat(eyes): strata.selfcheck.v1 - the AI reviews its own work without a
relay. studio/selfcheck.py runs the real compile + the studio's own
rules as named tests (geometry policy, boxmodel lint, size-vs-scope,
slots bound, required clips, fx/sfx wiring, bank policy) + measures in
voxels AND metres + THE SEEING REPORT: the rendered 4-angle turnaround
(/api/eyes, server-rasterized), coverage, palette histogram, mirror
symmetry, the ASCII footprint, bank telemetry. Three doors, one JSON:
the CHECK MY WORK card, the plan op selfcheck, the MCP tools
selfcheck/eyes/coverage. The CLI helpers moved into the module, so the
script and the door are one truth.

feat(automation): parity - coverage (the missing-clips matrix), audit
(the four categories), fixbatch (the consolidated repair round as a
flow stop), export (real files to the mirror, fenced) - plus the
teaching fixed where it drifted: the real scope keys, the temporal
query operators, the slotmap v2 rich values.

perf(speed): the report builder off the viewport paths (it was half
the mesh bill), mesh_json cached on (revision, library generation)
with every mutation door bumping the generation (record_action /
journal / undo / redo) and mid-write composite batches never trusted
from cache; library_bank_defs memoized; the client keeps parsed
payloads with ETag revalidation; boot is one parallel wave.

feat(perf): THE PERFORMANCE RECORDER - every /api/ response timed,
30s/60s/5min or unlimited background, the browser half (api, stage,
fps) joined with its machine fingerprint, sessions persisted with
per-op mean/p50/p95. /api/perf + the panel.

feat(qol): the palette navigates by keyboard with a recents tier; the
changed-since-you-left shelf; the honest shortcuts (CTRL+S, H, P, ?);
docs/UX_QOL_REVIEW.md - the whole-project review with the ranked
backlog.

verify: verify_v49 (73 checks) + verify_all 46/46 + the v35-v48
regressions + a real-browser pass (self-check card, palette keyboard
run, shelf, perf round-trip, shortcuts) with screenshots in the
evidence. build triple rebuilt to 2026.12.20-11.
```



**2026.12.20-10 — fix(compiler+manuals): the bezier the parser tore apart, one ease set everywhere, the colour track the grammar always promised, real line numbers, the mesh id in its own key, the scorch that is allowed to appear instantly - and the four rules stated where authors read them**

```
fix(curve): parse_curve splits stops bracket-aware, so bez(x1,y1,x2,y2)
rides ONE intact ease token (the evaluator has solved it since the
first v2 build; a bare split(",") reported "unknown ease 'bez(0.16'").

fix(eases): one canonical set everywhere - _EASE_HELP rides all four
error sites (no more EASE_NAMES[:8]+"..." hiding step/smooth), the vfx
manual's fictional back_in_out is corrected to in_out_back, the sfx env
curves teach the same set, and the client engine gains the missing
step/bounce/elastic/ease_* spellings plus a real 24-step bez solve
(parity probe: client and server agree to 1e-3).

fix(light): light color=track:<id> finally honors what the grammar
summary has promised since the first v2 manual - colour tracks resolve
(scalar tracks on a colour field are a loud warning), spec_json carries
color_track, the engine samples color_track and radius_track per frame
like intensity_track, and wrapped light lines MERGE instead of wiping
the line above them.

fix(lines): an inline curve=(...) on emit is refused at parse time on
its REAL line ("emit curve= takes a NAMED track"), deferred track
references carry their source line, and the v1/v2 halves keep the
ORIGINAL document's line count (blank padding) so every reported line -
both halves - is the author's line. "line 0" is dead.

fix(mesh): kind=mesh=<id> is rejected as chained '=' by name with the
real syntax in the error, the manual (which TAUGHT the chained form)
and the spec; kind=mesh with no mesh= warns (nothing to draw).

fix(decal): decals and ground-marks (kind=decal or an id saying
decal/scorch/ground_mark) are exempt from the attack<40ms reads-light
flag - a 2.4s scorch appearing instantly is the point of a scorch; the
tail flag still applies. The early-frame filmstrip sampling
(t=0.03/0.08) is pinned by regression so it never regresses.

docs(rules): four rules STATED for AI authors across prompt_vfx,
prompt_sfx, the model manual and docs/VFX_SFX_v2_SPEC.md - the
canonical eases + the kind=mesh mesh=<id> form; the inline-curve vs
named-track matrix (normalized particle age vs real-second tracks,
which light fields take track:); the units (seconds, metres, m/s,
m/s², 16 voxels per metre - reach is metres); and the canonical weapon
bindings muzzle_tip / hl_fire pinned across BOTH the model and VFX
prompts so showcase: always binds.

verify: verify_v48_fx2_grammar_rules.py (86 checks, offline: the six
bugs reproduced from the audit's own lines, the four rules grepped in
the built prompts, the client/server bez parity, the early-frame pin)
wired into verify_all; build triple rebuilt to 2026.12.20-10.
```

**2026.12.20-9 — fix(consent+vocab+mapping): the dead chip retired while it is unusable, the selected type's vocabulary rides every batch prompt, the texture mapping sees its ladder, paints, edits inline, and carries the standing UPDATE CHILDREN button**

```
fix(consent): the FX SHOWCASE HUD exists only while an open bank has
its own rows to control - no banks, no chip, no dead buttons in the
bottom-left corner.

THE DEAD CHIP ("theres like the vfx sfx thing from the background and
like half transparent... on the left bottom side corner... why is it
there and i cant even use it"): 114-fx-showcase.js painted the glass
HUD on every screen - "no banks yet" with zero banks, a dead sentence
with no bank open - while the consent law it serves requires an open
bank for the buttons to do anything. The chip now appears only in the
one state its PLAY/NEXT act on; everything else is no chip at all.

THE MISSING VOCAB ("when i already select the types on the batch or
like any input thing, it still doesnt give the specification of the
language for that type... im doing the visual effect... IT SHOULD
INCLUDE THE VOCAB FOR IT"): the batch grammar cut ran from THE BRIEF
to the next PURE-CAPS heading, and the vfx/sfx manuals title their
sections in lowercase - the cut deleted 6,525 characters of the vfx
statement vocabulary and 2,927 of the sfx one, and the repair, edit
and restyle builders truncated AT THE BRIEF and kept only the role
paragraph. One _cut_brief() now removes only the brief block in all
four builders: emit/spawn/age/render/curves ride the vfx round,
cue/osc/layer/env ride the sfx round, measured. And the batch finally
offers the types: #bulk-track and the per-item dropdown speak all
seven kinds, the AUTO guesser recognises bank words, and a hand-pick
still wins.

THE BLIND TEXTURE MAPPING ("the texture mapping from color to texture
has no visuals on the folder settings? it doesn't show the current
parent that is still applied in this and not overridden... the popup
for the update should be something on the ui itself not a separate
one... a button to update the texture manually that applies to the
child assets and dirs"): the settings page card now shows the
EFFECTIVE map - every colour a child inherits, each tagged "set
here" or "<- FOLDER (still applies - not overridden)", the ladder
mirroring the server's own per-key merge - painted with colour
swatches and texture preview thumbnails like the other cards' canvases;
edited INLINE on the page (the old modal stays for the sourcing-folder
picker only); and the standing UPDATE CHILD ASSETS & FOLDERS NOW
button - the folder-scoped /api/slotmap/automap, preview, confirm,
write, narrowed to the scope's folder and everything under it.

verify_v47 (53, wired into verify_all) + verify_all 44 + the v35/v36/
v37/v38/v45/v46 regressions + prompt ops + split blocks + geometry +
tailwind gate, all green.
```

**2026.12.20-8 — fix(consent): nothing fires without an appointment — the autoplay epidemic ends, the client splitter tells the truth, the error center stops drinking extension noise**

```
fix(consent): the stage never plays a vfx or sfx the operator did not
ask for; the batch detect line counts every document by type and says
where each lands; the error center ignores extension faults and
retries the momentary ones.

THE AUTOPLAY EPIDEMIC (the operator's report: "the visual effects
would just CONSTANTLY be on, switching through all of the vfx without
my consent on all the different models. It just doesn't stop."): the
2026.12.19-6 showcase fired every bank's every effect on every asset
type on a 1.5-5s timer, default ON. Now nothing fires by itself —
opening a bank previews its OWN first effect once, NEXT is one click
one effect, the rotation is explicit, banks-only, and stops itself on
any other asset; SFX never plays by itself anywhere. An effect fires
on the showcase of the model it was appointed to.

THE BATCH INPUT LIE ("the compiler still doesn't detect that there are
multiple assets where it only detects one"): ui/js/29-split.js still
carried the old fence-only regex — one fence holding six documents
counted as one, bare documents died when any fence matched, the detect
line printed one bare number. The client now ports the server's typed
split VERBATIM (parity suite), and the detect line prints the type
amounts plus a per-document plan: name, type, where it lands, and for
banks the appointed showcase model/socket/anim. The operator's bare
two-bank paste files BOTH documents, as their real types.

THE SYSTEM-FAULT NOISE: "chrome is not defined" from an anonymous
extension script never reaches the error center; a momentary
NetworkError retries quietly and lands; an answered 400 never retries;
a dead server says so honestly after three tries; the PLAN IN PROGRESS
toast is once per plan+cursor; NOTHING TO PLAY is a disabled button
that names why, not a toast after the click; a refused mapping names
the keys and types the JSON carried.

THE BOOKKEEPING THIS ROUND OWED: BUILD_ID rebuilt to 2026.12.20-8 (the
triple was 2026.12.19-6 / 2026.12.20-7 / 2026.12.20-8); the commit log
repaid its missing 2026.12.20-7 entry; the shared ledger records the
zip history the sandbox recycled (zip_pruned) instead of failing on
it, the checker honors the ledger's declared root, and round 8 ships
its zip.

verify_v46 (30) + verify_all + the shared ledger checker, all green.
```

**2026.12.20-7 — fix(pipeline): the asset pipeline, whole — the extractor, the tokenizer, the fire linker, the diagnostics, the report, the palettes, the payloads, FX2, the audio mute, the tabs**

```
fix(pipeline): the six failure areas of the strata_signature round,
fixed and verified on the REAL reply — an LLM answer that defined 4
weapons + 2 banks now files all of them, as themselves, with an honest
verdict, an honest repair prompt, a complete report, scoped palettes
and a live viewport.

strict 7 document keywords (prop/props + <<<DESIGN>>> rejected loudly,
never silently dropped); parenthesis-aware lexer (chained dir=cone=N,
curves with internal spaces, multi-clause fields — 98 errors became
one on the real bank); two-pass fire linker (both declaration orders)
+ named FIRE-TARGET warnings; structured diagnostics on every commit
with the repair prompt carrying every {line, code, message, fix}; the
report states its verdict, carries the error sections, prints example=
and one-line filmstrip frames for all 34 effects; kind- and
folder-scoped palettes (innermost wins; armor never rides weapon
VFX); partial bank payloads on FAIL + schema markers + runtime schema
check; named missing-dep warnings with safe fallbacks; FX2 procedural
sprite atlas + real 16-frame flipbooks + instanced 3D debris + the 16
units/metre law; global audio mute; persistent tabs/window layout;
multi-document compile guard + per-kind batch prompt budgets with a
language fence.

verify_v45 (82) + v44 (80) + the v38/v36/v37 regressions + split
blocks + prompt ops + the tailwind gate.
```

## 2026-12-19 — the nature round

**2026.12.19-2 — feat(structure): the block-form tree correction — four XL titans as STRUCTURES, the 18-6 debts paid, the shared ledger exists**

```
feat(structure): the block-form tree correction — the four XL titans
become block-cell structures, the flora XL versions retire, the routing
law is published, and the 18-6 closeout debts (G I A D E K) are paid

TASK 0 (answered first, with loader citations): /api/mesh recompiles the
head commit's source — .structure.json and flora exports are deliverables,
not load paths; the track comes from the source's first line, never the
name. The only exact both-track collision was tree_conduit_strangler_xl
(18-3 landmark vs 19-1 flora titan). Resolution: structures own the four
canonical names; the flora titans are RETIRED with a notice.

THE TITANS (scripts/titans_blockform_2026_12_19_2.py, artifacts in
download/round_2026_12_19_2_titans_blockform/): S1 cedar 24x28x24/772
cells, S2 mangrove 28x26x28/1074 (waterline 8, current 1.2, drag safety
95), S3 strangler 26x30x26/1571 (the hollow court is a zone), S4 banyan
31x31x31/2179 (spiral of 8 rotating cell offsets) — all 0 errors, all
force identities kept as countable cell offsets, all inside the 55-70%
crown bias band, terraces 17/13/11/7/3 - 15/16/9 - 17/15/9/7/5 -
19/17/13/9/5. Silhouette gate: flat block-grid projections + metrics +
a vision-model read (all four countable). Declared floats became three
model-track props (mote wisp, conduit shard, rift lamp).

THE DEBTS: profiler works on Firefox/Zen (storage estimate, lag-derived
freezes, no dead n/a); Ctrl+K is fuzzy with combo entries; error feeds
run newest-first for real; the audio state is visible and failures are
reported, not swallowed; the bank tab aggregates every bank of the kind;
the SHARED LEDGER exists (ledger/ with ledger.json, contracts, messages,
evidence index, checker; verify_v43 in the checks suite).

BYTE-COMPAT: zero compiler changes; all ten shipped 18-3 structure
exports recompile sha256-identical. The S3 titan supersedes the 18-3
landmark as the head version of the same name (the intended correction,
listed per DB-T6; shipped files untouched).

NOTE: this commit also lands the uncommitted 18-3/18-4/18-5/18-6 work
(the 18-3 asset backlog, the 18-4 description system, the 18-5 animation
combos, the 18-6 rail/error-center/paste-well work) that predates the
last commit.
```

**2026.12.19-1 — fix(flora): the nature round — flora first-class in the batch pipeline, the compiler stops lying, the four XL titans compile**

```
fix(flora): the nature round — batch repair handles flora, four silent
compiler approximations become loud, the manual tells the truth, four XL
titans ship PASS/PASS

THE PIPELINE (all five batch-repair bugs, root-caused and fixed)
- intake cleaner: track- and indentation-aware for flora — indented
  property lines and shelf/needles/frond blocks survive the paste;
  per-document dropped-line counts on every receipt row
- fence splitter + document_name: a bare ```flora tag stays a language
  tag; names resolve from the real header (no untitled_flora_*, repair
  replies file as versions); mirrored in 25-intake.js
- all four batch builders derive kind from the document source, inject
  THE FLORA GRAMMAR on the plant base (CAD prop base refused), dispatcher
  names every legal first keyword incl. flora + the banks
- florabridge report speaks the studio error-line contract: [ERROR] line
  N / FIX:, so FAIL revisions carry real diagnostics into repairs
- standing art direction resolves PER ASSET against its own folder chain
  (armour locks stop bleeding onto nature trees); one-folder rounds are
  byte-identical
- compile_and_save: a compiler exception no longer unfiles the revision

THE COMPILER (silent approximation is a bug — rule 19)
- =#hex opens a colour value: unquoted color=#RRGGBB stops silently
  rendering default brown (every existing example was exporting wrong
  colours)
- at=/at2= mismatch warns (canopy anchors at2=, everything else at=)
- float at=(x,y,z) positions the float (was silently ignored; header
  tuples crashed — now a loud error with the fix)
- malformed size=/seed= are loud syntax errors, not tracebacks

THE DOCS
- FLORA_SYNTAX_REFERENCE: anchor spelling, quoted-hex law, exact
  sub-part keys per kind, THE GAP RULE (XL caps), the fat-trunk
  growth-canopy pattern, exit codes, and a complete WORKED EXAMPLE
  compiled PASS/PASS before it was pasted; FLORA_GRAMMAR (prompt side)
  teaches the same; PLAYBOOK references the titans

THE TITANS (the operator's previous request, completed)
- tree_sluice_cedar_xl (S1) 384x448x384 — wind-bent pyramid cedar,
  buttress flare + pneumatophore knee ring + flat sprays
- tree_abyssal_mangrove_xl (S2) 448x416x448 — S-trunk on stilt arches
  over open water, biolum veils, declared spore motes
- tree_conduit_strangler_xl (S3) 416x480x416 — fig ring around a HOLLOW
  COURT, deadwood core, glowing sap column + drips, rust brackets,
  declared conduit shard
- tree_rift_helix_banyan_xl (S4) 496x496x496 — rift-torsioned trunk,
  spiral aerial-root skirt, ember-gold dome, drifting lamps + motes
- all four: ten-point plans in note lines, syntax PASS + geometry PASS,
  six preview views + STL/OBJ/JSON exports, silhouettes verified

PROOF
- scripts/fixbatch_flora_probe.py: 27/27 assertions, 3 stable runs
- floors: test_geometry 35/35, verify_prompt_ops, serverless suites
  v29-v33 + v38 + v39, florabridge selftest, four titans' check reports
- build stamp 2026.12.19-1 everywhere (historical comments preserved)
```

## 2026-12-17 — the action ledger round + the polish round + the texture-trust round + the console round

**2026.12.17-4 — refactor(ui): the console round — one bar, one error pill with three scoped homes, the shape budget at the create doors, a dock that folds, a findable timeline, and a build stamp that cannot lie**

```
refactor(ui): the console round — the bar re-cut to one error pill,
the budget where prompts are made, the dock slim, the TIME tab

ONE ERRORS PILL, THREE SCOPES
- the error center's pill is the only error indicator on the bar;
  it counts RUNTIME (its journal) + LIBRARY (/api/errors census)
  and its title breaks the number down
- the drawer gains scoped sections above the journal: LIBRARY
  (per-folder / per-asset census, FIX FOLDER, FIX EVERYTHING,
  COPY THE LIST - absorbed from the removed 71 standalone panel)
  and THIS ASSET (the open asset's error lines, COPY PROBLEMS,
  GO TO REPORT); openErrorsPanel() now opens the one drawer
- the project button carries the library's health as a red dot
  (71-errors-badge.js paints it from the census); the asset's own
  status pill stays beside its name at EVERY width now
- the pill is created eagerly at load (ecDom() at module end) so a
  failing library lights it without waiting for a runtime error

THE BAR, RE-CUT
- gone from the header: the track pill ("AUTO → FLORA" - the chip
  nobody could name), the BUILD/SCENE/WORLD/AI mode switch (the
  slab's own CAD/AUTO/SCENE/WORLD toggle is the one home, plus A
  and Ctrl+K), the engine chip (its state moved into the build
  stamp's title + SETTINGS), the CX 1-5 strip (see the budget)
- the middle console is [LED - asset - status] [SEARCH] [ERRORS]
  [fps - build]; zero overlapping pairs across 33 visible header
  elements at 1280px (measured)
- the right cluster's three free-floating pills (SCOPE - CLEAN UI
  - PANELS - SETTINGS) are ONE joined segmented pill; 108-panel-mgr
  injects CLEAN UI + the PANELS caret into #header-tidy-slot

THE BUDGET AT THE DOORS
- 106-quality-strip.js rewritten: a SHAPE BUDGET card (CX 1-5, WT,
  governing scope) in the NEW ASSET modal synced to its folder
  select, and a compact row in the CREATE door synced to the batch
  folder (hidden for pasted output, textures and banks); the same
  /api/shape/controls + /api/scopes/set ladder as SETUP and SCOPE

THE DOCK FOLDS
- w-fit max-w-[880px] instead of max-w-5xl; paintDockAnimState()
  (15-render.js) sets data-anim on the rack: no clips on the open
  asset and the middle folds to one STATIC chip naming the
  compile's own anim line; clips restore the full rack

THE TIMELINE, FINDABLE
- the slab's eighth tab is TIME (header: TIMELINE & PROMPT LOG)
- the undo journal's modal carries OPEN THE TIMELINE (switches to
  the tab, scrolls to the calendar)
- the VERSIONS window gains LATEST-STATE PROMPT: build, now, last
  project commit, every asset's newest head with its stamps, and
  the contract (work from THESE; SINCE/UNTIL/ON name other moments)

THE BATCH MAPPING SHOWS ITS HAND
- a FROM YOUR SELECTION banner (count + thumbnail chips +N more,
  chip jumps to its row) painted when the opening door handed ids

THE STAMP CANNOT LIE
- the build stamp derives from DB_BUILD at boot (45-boot.js) and
  gains the engine state in its title (01-api.js); all 110
  cache-busters + BUILD_ID bumped to 2026.12.17-4 together; v41's
  stamp check made source-driven so it survives later bumps

Verified: checks/verify_v42_console_round.py green (static + live);
v35 79, v36 65, v37 54, v38 63 (quality-strip check re-pointed to
the budget's new home), v39 91, v40 45, v41 53, verify_all 40,
self_check_source clean; live browser: pill "2 - 1 runtime -
1 library" with the project dot and the LIBRARY section on a
deliberately broken asset; dock 792px where it stretched to 1024.
```

**2026.12.17-3 — fix(ui,textures): the texture round's trust repairs — the popup speaks only when spoken to, the batch remembers its selection, the ask follows the ticks, the folder list is the whole tree**

```
fix(ui,textures): texture trust — popup on config change only,
batch preselection, ask follows the ticks, whole-tree folder list

THE POPUP SPEAKS ONLY WHEN SPOKEN TO
- the update-the-unmapped ask fired on boot, after every intake and
  after every texture import; now it has ONE trigger: db:texconfig,
  dispatched by every slot_bindings / texture_scope write (bindings
  studio saves + AI apply, scoped mapping door, settings page clear +
  settings-AI apply, scope defaults clear)
- the ask names the configuration that triggered it; the boot, intake
  and import asks and the unmappedAskedSig bookkeeping are gone
- the batch mapping modal's quiet row still reports unmapped state

THE SELECTION TRAVELS
- openBatchMapping(ids): the batch-edit selection's models land TICKED;
  selbatch passes its ids (setSelectMode(false) wiped them first);
  other doors fall back to the library selection
- TICK ALL / NONE in the toolbar; live ticked count in the header;
  BUILD JSON warns about ticked-but-no-change rows instead of
  silently skipping them

THE ASK FOLLOWS THE TICKS
- slotmapPromptFor(ids)/slotmapContext(ids) take an explicit id set;
  COPY THE ASK passes bmPromptIds() (single pick or ticked rows)
- live coverage note in the ask row repaints on every change;
  copying with nothing ticked is refused with instructions

THE FOLDER LIST IS THE WHOLE TREE
- texture_scopes(): every ANCESTOR of every texture's folder,
  root-first, with direct + at-or-under counts
- all three pickers (bindings studio chips, batch dropdown, texture
  library) state the rule and show at-or-under numbers

Verified: checks/verify_v41_texture_trust.py green; verify_all, v35,
v36, v37, v38, v39, v40 re-run green.
```

**2026.12.17-2 — fix(ui,security,docs): the polish round — the dark theme finished, the panels tamed, the keys vaulted, the README rebuilt**

```
fix(ui,security,docs): the polish round — dark theme finished, panels
tamed, keys vaulted, README rebuilt

THE FROZEN SHEET, COMPLETED
- the dark-theme invisibility was MISSING RULES: markup since 12.16-3
  referenced utilities the frozen Tailwind build never contained, so
  buttons rendered with no background and near-black text
- scripts/e2_css_complete.py: every class token the UI uses (markup,
  strings, template literals, the BANK tab's sky/fuchsia/amber runtime
  cross-products) -> 62 rules appended in Tailwind's own format
- the verify suite runs the same audit as a check: a future round that
  ships markup the sheet lacks fails in checks, not in the UI
- verified live: the packer's selected rows compute violet fill + ring
  + check + the IN THE PROMPT chip

PANELS, ANCHORED AND TAMED
- the ERROR CENTER is draggable: header grip, viewport-clamped, position
  persisted (designbridge.panels.v1); double-click re-docks
- 108-panel-mgr.js: one position store, one draggable helper, the PANELS
  popover (anchored to a header caret, hanging DOWN from the top bar)
  listing every floating surface with DOCK / OPEN doors
- popovers take a prefer direction now: the console's pop UP, the top
  bar's hang DOWN, auto reads the anchor's place; flip + clamp kept
- CLEAN UI: the header broom re-docks every panel, closes the transient
  surfaces, springs the side pods back to defaults - one beat, tidy

AI PROVIDERS & MCP, A REAL ROOM
- 109-settings-providers.js + /api/settings/providers[/save|test] +
  /api/mcp/info: opencode, Ollama, custom cards (endpoint, model,
  enabled, key, TEST CONNECTION - /api/tags for Ollama with the model
  list, one-token ping for OpenAI-compatible, latency measured)
- the ACTIVE selector feeds the direct relay and re-syncs ENGINE & RELAY
- MCP section: server card, the 23-tool list, copyable Claude Desktop /
  Claude Code / Cursor snippets

THE KEY VAULT (studio/vault.py)
- API keys encrypted at rest: PBKDF2-HMAC-SHA256 (240k rounds, two
  derived keys), HMAC-SHA256 counter-mode keystream, encrypt-then-MAC
  (tampered reads as absent, loudly), 0600, pure stdlib
- keys never cross an API in the clear: writes via POST, reads get
  hasKey + a mask ("s...EF56"); never in the settings table, settings
  .json, or any export
- the legacy plaintext llmApiKey is migrated into the vault and
  scrubbed on every vault contact; run_direct_llm reads from the vault;
  the ENGINE form's key field is a vault status + MANAGE KEYS door

GROUPS ARE CUES - FIXED END TO END
- library_bank_defs never indexed a bank's compound groups, so a model
  event firing fx=<group> died as "references unknown fx" (the 12.16-7
  promise, broken at the last step)
- groups indexed on both tracks as kind=group defs (layers resolved,
  delay included); spawnFx + playSfxDef spread the layers at their
  millisecond offsets; verified through a live five-kind intake

THE README, REBUILT FEATURES-FIRST
- the version wall is gone (CHANGELOG.md is its home); the body is the
  STUDIO FEATURE TOUR - 12 real screenshots from a running build - then
  THE BATCH SYSTEM, THE JSON SYSTEM, MAPPING DETAIL, the small-features
  grid; What's New is one demoted section at the bottom

verified: verify_v40_polish_round.py 45/45 (CSS completeness, vault,
providers doors, MCP info, panels, group-fired batch, README structure)
+ prior suites re-run green (40/79/65/54/63/91) + live browser checks
```

**2026.12.17-1 — feat(history): the action ledger — every mutation captured, documented, reversible**

```
feat(history): the action ledger — every mutation captured, documented, reversible

THE ONE MEMORY
- action_log: one row per mutation - kind, label, when, projects,
  from->to meta, reversible, undone; record_action() files the journal
  entry and the ledger row together (they cannot drift); journal() is
  ledger-aware so all legacy journaled actions appear in the same list
- undo()/redo() mark the rows - "what did I undo" is a query

24 SILENT DOORS BECOME REVERSIBLE
- slot bindings (bind_slot door, one + batch), scoped settings (the
  whole ladder), style locks, worlds, scenes, studio settings, folders
  (create/delete, parents+children together), palettes, texgroups,
  texture imports (previous PNG bytes in the undo op; >512KB recorded
  honestly as not reversible), blockshapes, blockplans, texture
  intents, track changes, checkouts, commit labels, commit deletions
  (rows restore whole), workspaces, blocks, VCS commits (documented)
- 6 new generic undo ops: set_project_meta, set_scope_setting,
  set_settings, set_head, set_track, restore_row/delete_row/
  restore_rows (+ folder-row and commit-row variants)

UNDO BACK TO HERE
- /api/actions/undo-to walks the stack from newest down to the chosen
  row; refuses loudly at non-reversible rows
- THE LEDGER PANEL in the HIST tab: kind chips with counts + tooltips,
  from->to per row, reversible badges, search, BACK TO HERE buttons
- /api/actions answers every filter question (kind, search, date,
  project, undone) for any caller

MCP, COMPLETE
- new tools: action_history, undo, redo, set_binding (asset or scope,
  rich objects), studio_do (ANY plan op - create/compile/animate/
  customize/move/rename/scope/settings/slotmap/world/cleanup/query... -
  preview or apply through the plan executor), scene_save
- new plan op: scene (save/delete) - scenes are plannable

fix(ledger): record_action + journal wrote duplicate rows - one door
now, replays record nothing; fix(import): prev-row captured AFTER the
insert saw the new row (undo restored it to itself); fix(scene op):
the registry printer expects "does", not "what"

Verified: verify_v39 (91 - route coverage, per-kind undo roundtrips,
ledger completeness/filters, stack walker, MCP surface, wiring);
verify_all (40) + v35 (79) + v36 (65) + v37 (54) + v38 (63) re-run
green; MCP driven over stdio JSON-RPC the way a client does; live
HTTP walk: intake->scope->binding->scene->settings, undo-to the
binding (3 rolled back, older scope correctly still applied), 3 redos,
every value back.
```

---

## 2026-12-16 — the architecture round (7 rounds)

**2026.12.16-7 — feat(stage,scope,grammar): the stage routes by asset kind, folders become scopes, time becomes a filter**

```
feat(stage,scope,grammar): the stage routes by asset kind, folders become scopes, time becomes a filter

WORKSTREAM 1 — viewport routing & audio
- vfxbank on stage: dark studio backdrop (#111418); soundbank: waveform
  totem; the showcase rig loads when the bank names one
- bank transport bar replaces VIEW/DISPLAY/LIGHT for banks: play/pause/
  loop, 0.25x slow-mo, showcase host picker (model + socket/bone + clip,
  live-overridable), trigger-on-anim-event, active STAGE stack
- StudioAudio singleton AudioContext, resumed on first pointerdown/
  keydown, so the first cue is never lost to the autoplay policy
- the scrubber fires the events it crosses (forward scrubs, like a
  video player)

WORKSTREAM 1 — the BANK tab
- vfxbank/soundbank leave BUILD's last 120px: full-height internally
  scrollable right-dock tab, PLAY ALL SEQ / PLAY STACKED / export /
  prefix filter pills, cue cards with play, loop, + STAGE, live sliders;
  compound groups render their layers + delays; auto-selects for banks

WORKSTREAM 2 — top nav & model cards
- quality strip in the header: CX 1-5 (default 5, up from 3) + WT,
  synced to the folder's shape scope; hover names the governing scope;
  clicks write the folder scope
- library cards badge BONES / CLIPS / FX / SFX from compiled counts;
  BUILD gains the FX & SFX drawer with one-click auditions
- clip hover is a detached 240x240 mini renderer (cloned rig, event
  ticks, muted-by-default audition) — the main viewport is never touched

WORKSTREAM 3 — image-as-texture
- import_texture (API + MCP): name, folder, image_base64, target,
  optional material/emissive PNGs; material map auto-derived from
  luminance (height normals + roughness) when omitted; pure-stdlib PNG
  decoder (RGB/RGBA/gray/palette, all 5 filters)
- slot bindings accept objects: {tex, projection, scale, metallic,
  roughness, emissive} through slotmap.v2, the bind modal and scoped
  defaults; mesh payload + materials sidecar carry them

WORKSTREAM 4 — mixed batches
- the fence splitter reads fences that NAME their document
  ("```texture rust_plate" was invisible to the old pattern — a named
  5-fence batch mangled into one doc named after its first statement)
- JSON fences (strata.slotmap.v2) ride the same paste
- compile order: textures -> banks -> geometry -> slotmap binds
- receipt gains the horizontal type ribbon (ALL · TEXTURES 2 · VFX 1 +
  grouped PASS/FAIL chips, click-to-inspect, capped 112px) + typeCounts

WORKSTREAM 5 — scope & batch
- new scoped keys: shape_controls, required_animations (anim_lock
  alias), vfx_policy, sfx_policy — deep-merged up the closest-scope
  ladder
- SCOPE & BATCH view (header door): folder + depth (0/1/2/all) with
  matched counts; SLOTMAPS / ANIMATIONS / VFX & SFX / STYLE & BUDGET
  audits; COMPILE SCOPE re-verifies the subtree in dependency order

WORKSTREAM 6 — temporal
- query doors (GET/POST/plan op, one implementation) accept
  modified_within_days, created_within_days, date_from, date_to, folder
  + depth, kind lists, sort_by=updated_at_desc
- MCP tools: query_assets, import_texture
- HIST tab gains the activity calendar: 7-column month grid,
  kind-coloured dots, TODAY/24H/3D/7D pills, drag ranges, SELECT RANGE /
  EXPORT ZIP / SEND TO SCOPE

WORKSTREAM 7 — grammar & telemetry
- showcase <model> [bone=] [socket=] [anim=] [loop=] on both banks,
  validated against the real model (socket/bone/anim fit reported)
- new fx kinds: bolt (segments/jitter/branch/flicker), ribbon
  (width_start/width_end/texture)
- over-lifetime curves: ramp=(0:#FFF,0.35:#1CE8FF,1:#1E3A8A),
  size_curve=(...), drag=, hitstop_freeze=
- compound groups: group <name> + layer ... delay= (ms choreography) on
  both banks; events fire them with fx=/sfx= like any cue
- compile telemetry: fx → peak particles, max radius, peak luma, 5-frame
  ASCII filmstrip, arena overlap warning; sfx → peak/RMS dBFS, clip
  PASS/FAIL, 20-char envelope (from the WAV-export synth)
- prompts teach all of it; bank prompts carry the folder's vfx/sfx
  policy; model prompts state the shape budget (CX 5 default)

fix(splitter): named fences split; fix(slots): the slots compile passes
the bank library (a model referencing bank cues read as "no slots");
fix(audio): first-gesture unlock

Verified: verify_v38 (63), verify_all (40), v35 (79), v36 (65), v37 (54),
node --check on every touched module, live HTTP walk of the full round.
```

**2026.12.16-6 — fix(textures): mapping that tells the truth, and paint that goes where you say**

```
fix(textures): mapping that tells the truth, and paint that goes where you say

- every stage build reports: TEXTURES ON toast, or the error center
  opens with THE MODEL WEARS / THE BINDINGS NAME and the fix
- slots card shows the effective binding per colour with source chips
  (OWN / FOLDER / STUDIO DEFAULT) + unmatched + dropped sections
- slotDrops ride the mesh payload; bind modal offers the model's own
  colours as one-click chips
- per-layer PBR: metallic=/roughness=/emissive= on rect, spot, band, px
  and grid; emissive exports its own <name>_emissive.png
- the ASCII grid: legend + 16 rows of 16 chars paints a tile in 17 lines
- toroidal noise: wrap=true on noise and veins (edge-to-edge tiling)
- texture_scope accepts a LIST of folders; MAP TEXTURES spans catalogues
- prompt_texture teaches WHY TEXTURES TURN OUT GRAINY (never noise on
  mechanical/armour; clean pixel art instead)

Verified: verify_v37 — 54 assertions (compiler, wiring, live walk) +
browser evidence.
```

**2026.12.16-5 — feat(banks): the banks come out of hiding — identity, examples, and the explained source**

```
feat(banks): identity, examples, and the explained source

- a compiling bank is no longer drawn as a failure: the stage shows the
  example model (example=<model>) or the bank's own stand-in (waveform
  totem / emitter ring)
- lenient declarations: `sfx <name>` and `fx <name>` declare banks; a
  declaration-less bank is named after its first cue, warned not killed
- fence extraction keeps a declaration line that IS the fence's first
  line (```vfxbank foundry_fx example=press)
- guess_kind knows the sfx/vfx vocabulary; same-line sfx syntax parses
- SOURCE tab: the explained source — every line says what it is, hover
  for the one-line meaning, expand for the full translation with
  cross-references (which event fires which effect, which bank a cue
  came from); default closed
- vfxbank/soundbank reports carry the example model; payloads resolve
  exampleProjectId/exampleCommitId; models merge bank fx/sfx defs

Verified: verify_v36 — 64 assertions + browser evidence.
```

**2026.12.16-4 — feat(errors): the error center, and every error becomes usable**

```
feat(errors): the error center, and every error becomes usable

- THE ERROR CENTER: a persistent drawer (not a 5-second toast) for
  every error the studio surfaces — source, the fix, copy, open-the-
  asset, paste-the-fixed-reply; an error history with what fixed it
- covers every error type: compiles, intake, settings (folder settings
  included), exports, plans
- CONTROLS: the visible keymap with rebinding (find what E does, change
  it) — persisted per browser
- the changelog UI parses into per-version sections, selectable,
  collapsible
- history tidy: grouped by day/action with colour coding + filters
  (date, action, model, project); paste icon renders as an icon
- scene multi-picker for loading several models; source editor fill
- syntax colouring: the shadow that stuck is gone; committed reads
  dimmer, editable reads clear; every input covered (settings JSON
  included); the Y axis is used properly

Verified: verify_v35 — 79 assertions + browser evidence.
```

**2026.12.16-3 — feat(prompts): the manual packer (many manuals, one prompt, one way)**

```
feat(prompts): the manual packer (many manuals, one prompt, one way)

- THE MANUAL PACKER: search every manual, tick several, one combined
  one-way prompt — separate from the main edit/input cassette
- prompts tab gains its own door + shelf row for the packer
- the packed prompt is copy-only (nothing expected back)

Verified: evidence pack (packer open / ticked / prompts door) +
verify additions.
```

**2026.12.16-2 — fix(anim): the clip picker keeps the wheel (scroll and click, fixed)**

```
fix(anim): the clip picker keeps the wheel

- the clip picker popup takes the wheel: scrolling the list no longer
  closes the popup (the self-scroll guard) or zooms the viewport (focus
  ownership); arrows/PgUp/PgDn/Home/End work on the list
- anchored placement, screen-clamped, outside-click/Escape close

Verified: evidence (picker open + scrolled) + regression run.
```

**2026.12.16-1 — feat(roundtrip): the ask row, the unmapped updater, the complete world view, and split-file copies**

```
feat(roundtrip): the ask row, the unmapped updater, the complete world view, split-file copies

- THE ASK ROW: what the operator wants, in one line, riding the prompt
- the unmapped updater: new assets with unbound colours ask to update
  the mapping immediately, with the library's own votes as suggestions
- the world view shows the complete canvas
- cut/copy-by-JSON moves entries (with the move/moving prompt + JSON
  entries, searchable)

Verified: regression suite + evidence.
```

---

## 2026-12-15 — the creator's round (4 rounds)

**2026.12.15-4 — feat(creator): spatial textures, per-face tiles, the live compiler, leaner AI rounds**

```
feat(creator): spatial textures, per-face tiles, the live compiler, leaner AI rounds

- textures gain spatial layers (rect/spot/band/px) + per-face sections
  (up/side/down tiles)
- the live compiler: direct DSL edits recompile on save from the SOURCE
  tab
- faces bind per-face in the viewport; the slots card carries faces
- leaner AI rounds (smaller context, same contracts)

Verified: verify_v34 + evidence.
```

**2026.12.15-3 — feat(console): global popovers, generic lighting, the bindings studio, IDE colour**

```
feat(console): global popovers, generic lighting, the bindings studio, IDE colour

- dock popovers float free of the pill (viewport-clamped, never clipped)
- generic lighting rig for every asset kind (the sun, exposure, sky)
- the bindings studio: scoped texture bindings with a real editor
- IDE-style colour on every source surface

Verified: verify_v33 + evidence.
```

**2026.12.15-2 — feat(library): the library navigator, the playback rack, MULTI-EDIT**

```
feat(library): the library navigator, the playback rack, MULTI-EDIT

- the library navigator: find/filter the whole tree, visual grid
- the playback rack: duration, key ticks, ms readout, hover time
- MULTI-EDIT: several assets, one instruction, one paste back

Verified: verify_v32 + evidence.
```

**2026.12.15-1 — feat(sessions): continuous sessions, the physics layer, the inline AI round-trip**

```
feat(sessions): continuous sessions, the physics layer, the inline AI round-trip

- continuous automation sessions: the multi-round container around the
  plan runner, with context packages and copy-back prompts
- the physics layer on the world canvas
- the inline AI round-trip (paste reply -> apply -> report, in place)

Verified: verify_v31 + evidence.
```

---

## 2026-12-06 — type control, the world language, the AI loop (6 rounds)

**2026.12.6-6** — `feat(types): type control, copy the problems, the nature pipeline` — AUTO tracks hold several kinds; the copy-the-problems prompt; the flora/botany pipeline. (verify_v32-era additions)

**2026.12.6-5** — `fix(world): the world-ops expression language — fixed, taught, loud` — world expressions compile with real diagnostics; the manual teaches them.

**2026.12.6-4** — `feat(context): the context contract, the box-only rule, THE AI LOOP` — the context package contract; strata.geometry.v1 enforcement; THE AI LOOP (the studio-driven round trip).

**2026.12.6-3** — `fix(boot): the boot the 12.6-2 build never had, the freeze killed, the console filled` — boot veil, progress, the console filled with real state.

**2026.12.6-2** — `feat(vfx): the VFX track, BATCH CUSTOMIZE, one grammar everywhere, the action matrix` — vfxbank as a first-class track; BATCH CUSTOMIZE; the action matrix.

**2026.12.6-1** — `feat(tabs): the corner tabs bar back, the deduplicated header, the PROFILER, imports that count out loud` — corner tabs; one header; the profiler; import progress ("3 / 12 · tower_keep").

---

## 2026-12-05 — the studio's own mark (4 rounds)

**2026.12.5-4** — `fix(css): the frozen stylesheet that broke the header, found and fixed at the root`

**2026.12.5-3** — `feat(header): the header un-crushed, the batch menu at parity, the clip picker, db.settings.v1, two engine specs`

**2026.12.5-2** — `feat(undo): the import ledger, undo for (almost) everything, a measure mode, the studio's own mark, the GCD stacking grid`

**2026.12.5-1** — `feat(ui): the dropdowns close, the badge moves in, the lamps grow, a download that shows its work`

---

## 2026-12-04 — one module per feature (10 rounds)

**2026.12.4-10** — `feat(settings): one Plan Studio screen, one SETTINGS page with scopes, exports that follow a mapping`

**2026.12.4-9** — `fix(ux): the runaway paste stopped, one Plan Studio, folders that select, dropdowns you can type into`

**2026.12.4-7** — `feat(sound): the dead button brought to life, a lighting rig both hands can drive, sound as an asset`

**2026.12.4-6** — `feat(filing): ONE filing module everywhere, the batch repair says "the fixed versions"`

**2026.12.4-5** — `fix(state): the stale-browser fix, dormant tabs that come back, true/false`

**2026.12.4-4** — `fix(windows): one fixed minimize/close pair, a real tab bar`

**2026.12.4-3** — `feat(geo): the collapse fix, geometric primitives, the bundle cleaned`

**2026.12.4-2** — `feat(flora): the flora track, geometry-aware validation, the relay gaps closed`

**2026.12.4-1** — `feat(ops): every studio feature is now an op an AI can plan for`

---

## 2026-12-03 — the relay loop

**2026.12.3-2** — `feat(relay): the relay loop — the AI does the work, you carry the paper`

**2026.12.3-1** — `feat(edit): replace, not just add; windows that move and fold`

---

## 2026-12-02 — batch everything; the craft layer

**2026.12.2-5** — `feat(world): the world, the whole library, the batch door on the selection`

**2026.12.2-4** — `feat(batch): batch everything; the craft layer; docks, not overlays`

**2026.12.2-3** — `fix(popups): no popup past the screen; the plan prompt, in steps`

**2026.12.2-2** — `feat(catalog): the catalog contract — a library of any size, the folder you meant, the identity card`

**2026.12.2-1** — `feat(world): the world builder, the daylight channel, the numbers made real`

---

## 2026-12-01 and earlier

**2026.12.1-2** — `feat(locks): the locks page, forward; the folder menu, styling`

**2026.12.1-1** — `feat(automate): the automation, seen; the read side, asked`

**2026.11.30-3** — `feat(safety): data safety, the CAD/AUTOMATE sidebar, batch mapping`

**2026.11.30-2 and earlier** — the studio's founding rounds: the DSL
compiler wiring, the versioned storage engine, the first prompt
round-trip, the first exports. See `CHANGELOG.md` tail.
