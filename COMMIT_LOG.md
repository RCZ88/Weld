# DesignBridge Studio — Commit Log (per day)

One commit message per build round, grouped by day, so progress is
trackable at a glance. Format: `type(scope): subject` plus the body a
`git log` would show. Rounds are the versions in `CHANGELOG.md`
(`YYYY.MM.DD-N`); the same stamp is the UI build, `/api/health` and
`DB_BUILD`.

---

## 2026-12-20 — the pipeline round, then the consent round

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
