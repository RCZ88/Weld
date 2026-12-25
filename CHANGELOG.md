# DesignBridge Studio — Changelog

Versions are `YYYY.MM.DD-N` (N = subversion within the day). The same
stamp shows in the UI header, `/api/health`, and `/api/changelog`, so
"which build is running?" always has one answer.

## 2026.12.25-10 — THE WORKBENCH ROUND: EVERY POPUP A REAL WINDOW, THE HANDOFF BESIDE THE PASTE BOX, NO PLAN EVER STEPS ON ANOTHER

### The problem this version is about

The operator's words, verbatim: "MAKE SURE EVERY POPUP, WE'RE ABLE TO
RESIZE THE HEIGHT AND WIDTH OF THAT UI POPUP, so like the automation
popup for example ... and then i like be able to toggle the blur so that
we can turn the blur background on and off. and also like we should be
able to open multiple panels at the same time, collapse it minimize and
everything. so like everything is A PROFESSIONAL SETUP"; "the prompt
that we give back to the AI after the round. IT NEEDS TO BE PLACED
WITHIN RANGE OF THE PASTE BACK TEXT BOX so that IT IS CLEAR WHICH
BUTTON TO PRESS"; "THE PROMPT SHOULD SHOW DIFFERENT SECTIONS THAT IS
INCLUDED in the prompt like if there's any errors, or the reports";
"A NEW AUTOMATION DISTURBING THE EXISTING AUTOMATION ... when the new
automation with the AI planning is created, it SHOULD BE A SEPARATE
AUTOMATION. if it detects the same name or id, it should warn the user
that it's going to continue on the same thing"; "the sequence of move
should be the same design ui wise as the animation. IT SHOULD POP
UPWARDS NOT DOWNWARDS AND SHOULD WHEN HOVERED SHOW THE DISPLAY FIRST";
"THE BOTTOM BAR CENTER BAR IS A MESS. IT DOESN'T FIT, THE LINE OF
TIMELINE DOESN'T FIT." Six demands, one round - plus the
professional-windowing research the operator asked for.

### 1. EVERY POPUP IS A REAL WINDOW — resize, blur, z-order

- RESIZE: every windowized popup card gains three handles (east edge,
  south edge, SE corner) with pointer-capture drags, per-window floors,
  viewport ceilings, grid-snapped release, and `winSizeRestore` records
  so a double-click returns the designed size. The plan runner and the
  Plan Studio get real floors (560x400). Two live-audit bugs fixed on
  the way: the handles first hung OUTSIDE the card, where a rounded
  corner + overflow hidden clipped the corner crescent away - a real
  pointer at the SE zone fell straight through to the backdrop (they
  now live inside, sized to clear a 34px radius); and
  `dbWinToAbsolute` re-wrote its drag-era `min(92vh, ...)` max-height
  over a cap the resize system had just lifted, so a second resize
  DRAGGED THE HEIGHT DOWN (832px pulled +28 landed at 828) - a
  resize-wired card never gets that cap back.
- THE BLUR TOGGLE: a third button in every popup's fixed control
  cluster (blur_on / blur_off) hides or restores the dim+blur backdrop
  for THAT popup, persisted in the same `{x,y,w,h,blur}` record, hidden
  entirely when a popup has no dim layer. The layer keeps catching
  clicks - only the visual hides.
- Z-ORDER: clicking anywhere in a window raises it (one shared
  counter); RAISE ON SHOW means a panel that opens is born the active
  one; the blocking confirmations (ask dialog, session choice, plan
  choice) are re-lifted after every raise so they can never sink. The
  counter starts at 500 - ABOVE every designed layer - because the old
  281 start let a modal's own z-[330] outrank the raise system
  silently (settings opened, stayed at 330, and a freshly-raised
  popup was born UNDER it).
- RESET ALL WINDOWS now clears size and blur state too, and the
  settings button says so.

### 2. THE HANDOFF LIVES WITH THE PASTE BOX — and it stops being a mystery

The session composer's copy action moved OUT of the footer and INTO a
STEP 1 strip directly above the paste box: "Give this round back to
your AI" + `COPY THE HANDOFF FOR YOUR AI` + the three-step loop spelled
out (copy -> paste below -> RUN NEXT ROUND). The footer keeps the
digest door only for the composer-less completed view.

The new WHAT THE PROMPT CONTAINS card inspects the handoff BEFORE the
copy: one row per section the server's builder actually puts in it
(WHO/WHERE identity, EARLIER ROUNDS, the round N REPORT digest with
live counts - steps ran/failed, reads, assets written -, THE ERRORS
THE AI WILL SEE when a round failed, OPERATOR ANSWERS, the
continuation + phased-delivery contracts, the completion marker, the
format reminder), each with live facts from the same planState the
server serializes, and a LOAD THE REAL TEXT door that fetches the
actual digest, splits it into those sections by the builder's own
headings, sizes every section, and gives each one a VIEW excerpt. The
panel never invents a fact the prompt does not carry.

### 3. NO PLAN EVER STEPS ON ANOTHER — the open-flow gates

Opening plan B on top of a live plan A used to clobber planState
mid-flight and silence A forever. Three gates now stand between a
pasted plan and that, in priority order:
  1. MID-RUN: nothing replaces a running plan - the new one QUEUES (a
     chip in the plan rail, opened from there the moment the run
     stops, announced at the stop) or the running one is brought to
     front. There is no "replace anyway": the in-flight walk holds
     references into planState; stepping on it is the exact
     disturbance being fixed.
  2. SAME NAME OR ID: a plan whose taskGroupId (or taskTitle) matches
     an existing session SAYS SO - "SAME AUTOMATION DETECTED ... it
     will continue on the same thing" - with CONTINUE vs START A
     SEPARATE AUTOMATION (the plan text is rewritten with a freshly
     minted taskGroupId, so it lands as its own session, round 1) vs
     never mind.
  3. A DIFFERENT, UNFINISHED PLAN IS OPEN: bring it in front, queue
     the new one, or swap - and a swap KEEPS the current plan in
     RECENT PLANS at its live cursor.
The composer's own continuation and a plain reopen pass untouched.

### 4. THE SEQUENCE PICKER IS THE ANIMATION PICKER'S SIBLING

The SEQUENCES chip used to pop a bare menu DOWNWARD from the bottom
dock - off-screen-ish, no preview, no edit door. It is now the
clip-picker design exactly: the glass panel pops UP from the chip,
rows carry step counts / loop / honest per-step duration estimates
from the rig's own clips, hover shows THE DISPLAY FIRST (a detached
step-chain card - every step with its speed, waits, holds, fx/sfx, and
a red `missing` mark for a clip the rig lost), a PLAY THIS SEQUENCE
button, hover-revealed edit pencils, a STOP row while a sequence
plays, a feature-guarded LIVE SPEED slider, and an empty state that
opens the composer instead of doing nothing. The dock caret now says
expand_less.

### 5. THE BOTTOM BAR FITS — the sabotage finally found

The live audit caught a real, months-old bug: a 2026.12.18-6 rule -
`#dock-anim-cluster .flex-1 { min-width: 0 }` - hit EVERY flex-1 in the
dock, including the timeline track, silently zeroing the 200px floor
that a rule TEN LINES BELOW was written to guarantee. The floor never
applied once; the "LINE OF TIMELINE DOESN'T FIT" complaint was that
sabotage. The blanket now exempts the track, the id-scoped rule is the
ONE authority (floor 200 / cap 460 / basis 380), the pill's cap is
1060, the time readouts fold below 1440/1700px, the speed pill below
1280, the FX pill below 1366, the audio chip below 1600, labels
truncate instead of squishing, and the console doors go icon-only on
narrow viewports. At 1100px the audit measures the timeline at its
floor with zero dock overflow.

### 6. VERIFIED

`checks/verify_v62_workbench_round.py 8901` — **85 passed, 0 failed**
(the window system, the picker, the dock, the gates, the composer, the
sheet + bundle gates, and the live API paths). The live browser audit
(Playwright, real pointer gestures, real server): **34/34** — a real
SE-corner drag grows the card and persists `{w,h,blur}`, the blur
toggle hides/restores/persists, an opening popup outranks the one
beneath, the timeline keeps its floor at 1600 and 1100px, the composer
strip + sections card + real-digest peek + VIEW excerpts all paint, the
same-id warning fires and SEPARATE rewrites the id, the
unfinished-plan gate queues the new plan behind the open one, and the
queue chip opens it. The sequence picker's own headless harness:
**42/42** (upward placement, on-screen clamps, stats lines, the hover
display chain, play-from-display, live ring + STOP, slider, close
contract, corrupt-data guards, empty state). Regression battery
(v54-v58 + the sheet, bundle and prompt gates): green; v59's two
drift failures were the round's own not-yet-written changelog entry and
generated setup prompt, both green after this entry landed.

## 2026.12.23-9 — THE ERROR GRAMMAR ROUND: A NOTE IS NOT AN ERROR, BATCH FIX NEVER DEAD-ENDS, THE AI RETRIEVES EFFICIENTLY

### The problem this version is about

The operator's words, verbatim: "when i try to fix use the fix the
error feature, it doesnt ukcing work, it doesnt select and doenst load
hte prompt properly"; "wheres the feature of the FUKCING ERROR JUST
SHOWING AS A NOTIFICATION AND SHOULDNT PILE UP ... the error list
should only be opened if the user manually wants to open them"; "NOT
ALL RESPONSES FROM THE SYSTEM COPIED SHOULD BE LIKE 1000 LINES IDIOT.
make sure we optimize the system so that it asks the ai to be
efficient on what it retrieves"; "i need a feature for like SELECTING
WHAT THINGS TO REFER TO ... the controls of how the AI can see or view
stuff should be customizable"; "the ai should be able to see the list
of errors and see the groupings of the errors from which scene". Five
demands, one round.

### 1. THE SEVERITY SPLIT — a note is not an error

The error center gains a third feed, NOTES. tone 'err' lands in MODEL /
SYSTEM and counts in the pill; tone 'warn' ("PAGE DONE", "PLAN IN
PROGRESS", "NOTHING PASTED YET", over-budget warnings) lands in NOTES,
never inflates the pill, and copies as DESIGNBRIDGE NOTE - the 1000-line
error logs that were mostly round summaries stop reading as faults.
The drawer still never opens itself (a click only - the toast VIEW
chip, the pill, the palette); the pill's title now says how many notes
wait uncounted.

### 2. THE PILE-UP IS DEAD

The same error firing N times in a burst is ONE toast whose counter
bumps (xN, window 10s) - not N toasts; the entry shows its xN count
(rendered, and riding the copy); the toast stack caps at four; MUTE
now silences error AND note toasts; entries group under the surface
they fired on (the plan page, the modal - "which scene" answered in
the drawer itself).

### 3. BATCH FIX NEVER DEAD-ENDS

The wild "NOTHING TO COPY - Rescan the folder first" is gone. The COPY
button says the TRUE state and fixes it: still scanning (waits), every
asset compiles (a green "nothing to ask"), no prompt yet (it triggers
the scan itself). The offline null-answer crash (stuck "scanning..."
forever) is caught with an honest server line + RESCAN; the empty
folder scan paints the prompt pane instead of leaving it blank; a
selection round keeps its scope on rebuild (SOURCES/DOCTRINE toggles
used to silently widen the ticked set to a whole folder); the selection
round hides the folder UI that could wreck it; rapid RESCANs get the
seq guard; FIX THE ERRORS is never dead-gated on stale client state
again (the server scan decides); the error center gains FIX THESE
(pre-ticked selection round of exactly the broken assets) and an
honest "(unfiled)" round (the old door passed folder="" and scanned
the WHOLE library); the workshop gains SEND TO THE AI (the /api/llm/run
relay, the reply lands in the paste box for review, never auto-filed).

### 4. RETRIEVE EFFICIENTLY — the 1000-line answer

The read contract that landed inert (2026.12.19-5) is WIRED: inspect
takes view:'names'|'summary'|'meta'|'full' (names is a bare name array;
summary is the status facts; meta is the legacy default; full pages
the source), max_chars budgets whole reads (whole rows ride until the
budget is spent, the held-back count is reported - never a mid-row
cut); query takes view:'names' for the cheap sweeps. The plan prompt
teaches it as the RETRIEVE EFFICIENTLY doctrine. The session handoff
embeds a DIGEST of the latest report by default (every step, its state
and detail, read data as counts; FULL REPORT VERSION is one click away,
and {"op":"report","round":N} stays the door); the context package
ships compact by default (one line per op; compact=false restores);
the report-shaped copies ride a new COMPACT layer (Settings: on by
default, cap 12000 chars) - head + named elision + tail with the
re-fetch instruction - and PROMPTS are never compacted.

### 5. REFERENCES — the operator picks what the AI looks at

The AI LOOP card gains a REFERENCES picker: kind (ASSET / FOLDER /
SCENE / BANK) + exact name + per-item depth (NAME one line / CARD the
facts / FULL the source, paged) - up to twelve chips ride the context
package as their own section, and {"op":"references"} re-reads the
same picks mid-plan. A typo is reported in missing[], never silently
dropped.

### 6. ERRORS BY SCENE

error_overview grows a scenes rollup (broken assets folded by the
scene that holds them, plus a "(not in any scene)" bucket); the
errors plan op and /api/errors carry it; the error center's COPY THE
LIST folds by scene first. The chrome-is-not-defined extension noise
is filtered for good (anonymous filename + extension-only globals,
and unhandledrejection gets the same filter).

## 2026.12.23-8 — THE FIX-AND-LIBRARY ROUND: ERRORS BECOME A FIX PROMPT, EVERY PROMPT IS CHECKABLE, THE COPY SAYS WHAT IT COPIES

### The problem this version is about

The operator's words, verbatim: "if there's a list of errors when
running something there should be a button that is able to compile
them and like co-create a prompt and utilize the ai to fix it
properly"; "make sure that the copy status thing is clear"; "settings
for the copy size limit or we can even turn it off ... a setting that
allows us to default export those copy thing in a zip"; "i should be
able to see all of the prompts ... a library of prompts, not to be
copied just for me to check them"; "how is the prompts stored btw?";
"focusing on updating the CTRL K too, the settings too with like all
the mcp config". Five workstreams, one round.

### 1. FIX WITH AI — the automation's errors become a fix prompt

The AUTOMATE panel's WHAT CHANGED card grows a FIX WITH AI button the
moment a round has failed steps (counted from the report, never a
hunch). It opens one modal: the failed steps with their EXACT errors
(the fixpack law - compiler rows and FIX hints ride verbatim), the
co-created prompt for an AI that has never seen this studio (what this
is / the errors / the strata.plan.v2 contract / where the ops
catalogue lives), and two ways out: COPY THE FIX PROMPT (the big-copy
door handles size) or SEND TO THE AI through the configured provider
relay - the reply is shown with COPY THE REPLY and "paste it into RUN
A PLAN - the preview will check every step first", NEVER auto-applied;
no provider is the honest "add one in Settings > AI Providers, or copy
the prompt instead". A round with zero failures says so; a report that
cannot be fetched says why. Ctrl+K: "FIX THE LAST ROUND WITH AI".

### 2. THE COPY STATUS SAYS WHAT IT COPIES

"does it copy like the overall ALL THE STATUS that includes everything
of like the things retrieved or what?" - it did, silently. The COPY
STATUS FOR THE AI button now states its contents in the tooltip and
opens the choice, with the size of each said out loud: THE FULL REPORT
(every step's detail, EVERYTHING the read steps retrieved, the stages,
your answers - what the AI relays need) or THE SUMMARY (steps +
states, one-line digests instead of the retrieved data - a valid
strata.report.v2 that names its variant in the note). Both go through
the big-copy door with the variant named in the toast.

### 3. THE COPY SIZE LIMIT: OFF IS REALLY OFF, AND THE SPLIT CAN ZIP

The settings card is THE COPY SIZE LIMIT now, and it says what off
means: LIMIT OFF = the whole text goes to the clipboard in ONE piece,
no matter how big - no studio cap, ever (only the browser itself can
refuse a giant write, and when it does the toast says so and the text
lands as ONE .txt). LIMIT ON = the adjustable maximum (chars or words,
default 20000, clamped) cuts the copy into numbered parts - and the
new ZIP option exports those parts as ONE .zip (the numbered files +
a _WHAT_THIS_IS.txt readme, part 1 still on the clipboard), written
by a dependency-free store-mode zip builder in the kit. The settings
rail's ALL CONFIGURATION strip names it, and the round check parses
the zip byte-by-byte (headers, central directory, CRC-32).

### 4. THE PROMPT LIBRARY — every prompt, read-only

One button on the PROMPTS page ("PROMPT LIBRARY - see every prompt
(read-only)", and a Ctrl+K entry) opens the library: 44 prompts - the
17 packer manuals, THE COMPLETE PROMPT, the per-track asset grammars,
the animation and sequences manuals, the world ops, the batch asks,
the plan prompt, the tools contract, THE ONE SETUP PROMPT - grouped,
with honest sizes and sources, each viewable full-text. Per-asset
prompts bake against the OPEN ASSET when there is one and say
PLACEHOLDER when there is not. Read-only by contract: the copy doors
stay where they are.

### 5. THE PROMPTS, ON THEIR OWN FILES

"how is the prompts stored btw? in markdown files? it shouldn't be
really on codes directly no?" - answered honestly and materially: the
new prompts/ folder carries every prompt as its own .md (44 files +
a README that states the storage model: round-trip prompts are
TEMPLATES baked with live library state at call time, so code is their
only truthful home; static manuals are stable and these files are
their readable copies), generated by tools/export_prompt_files.py
with a --check drift gate that fails any round that ships a stale
copy. The in-app library always shows the live truth.

### 6. THE SETTINGS ROOM

The settings rail opens with an ALL CONFIGURATION line naming every
room, and the AI PROVIDERS panel grows THE MCP SERVER card: the honest
status line, the EXACT mcpServers config block for this machine
(parsed from the setup prompt, never invented, copyable), and the
full tool catalogue collapsed behind a count that comes from the live
registry - not hardcoded. The configuration audit that came with it
listed twelve settings that live only in their own panels (shape
budgets, slotmap prompt toggles, context-package switches, vfx/sfx
policy forms) - recorded for the next round, not papered over.

## 2026.12.23-7 — THE HUMAN-CENTRIC ROUND: THE MODEL KEEPS ITS MOVES, THE SURFACES SAY WHAT THEY'RE FOR

### The problem this version is about

The operator's words, verbatim: "REFINE THE SYSTEM IN THE MOST
HUMAN-CENTRIC WAY POSSIBLE TO MAKE IT THE MOST UNDERSTANDABLE PROPER UI
SYSTEM FOR THE HUMANS"; "the current state of the canvas mode is
unclear ... MAKE IT ALIVE AGAIN"; "MAKE SURE THAT THE SEQUENTIAL
ANIMATION FEATURE ... IT'S SAVED PROPERLY AND WE CAN SEE IT AND IT'S
PART OF THE MODEL THING"; "make one prompt that gives a new AI all the
context about ALL of the syntaxes ... not just the model types but
also the common actions"; "make sure that the API and the MCP IS
WORKING PROPERLY and there's a prompt that I CAN USE TO TELL MY AI SET
IT UP"; "make sure that the NEW CHANGES is shown from the automation".
Six workstreams, one round.

### 1. THE MODEL KEEPS ITS MOVES — sequences are saved with the asset, everywhere

Animation SEQUENCES (strata.animcombo.v1) lived only in the database's
asset_meta table, and it did not travel: the on-disk manifest.json
(the documented "truth a lost studio.db rebuilds from") omitted it, a
repo.zip handoff omitted it, a disk rebuild lost it, and COPY/PASTE
of a rig dropped every sequence. All of it, fixed at the storage layer:

- the bootstrap carries `metaCounts` per asset in BOTH slim and full
  forms (counts only in slim - the bloat law holds) and `meta` (the
  values) in full;
- manifest.json carries the asset's whole meta - a DB rebuilt from
  disk now brings the sequences back (sync imports keys the database
  does NOT have; it never overwrites);
- repo.zip carries `<asset>/asset_meta.json` (always written, `{}`
  when the asset has none - an honest receipt, not a missing file);
- `set_meta` rewrites the manifest THE MOMENT IT SAVES (a crash can
  no longer eat a just-saved sequence);
- a duplicated/copied rig keeps its sequences (duplicate_project
  copies the meta rows);
- the assets query door's `updated` column reads the real bootstrap
  key (`updatedAt`) - it was always empty, on every asset, forever.

### 2. THE SEQUENCES ARE VISIBLE — part of the model thing

- a `3 SEQUENCES` chip on every library row and grid card (same
  language as the `3 CLIPS` / `2 FX` chips; violet, the sequences
  accent everywhere), from the live counts, hidden when there are
  none, never a NaN;
- the IDENTITY CARD grew an ANIMATION SEQUENCES section - the
  combo names as PLAY buttons on the open asset, and sequences ride
  the card's COPY FOR AI JSON;
- the SETUP card header states `SEQUENCES · n`;
- every apply door (editor save, single paste, BATCH APPLY, delete)
  refreshes the counts and repaints the rows immediately.

### 3. THE SURFACES SAY WHAT THEY'RE FOR — the canvas is alive again

- a MODE PURPOSE STRIP rides under the CAD/AUTO/SCENE/WORLD toggle on
  every surface: what this surface is FOR, and the first move, spelled
  out ("THE BLOCK CANVAS - 1 block = 1 metre ... First move: NEW
  WORLD or paste the AI's world JSON");
- an empty WORLD canvas greets with a purpose card: NEW WORLD /
  PASTE WORLD JSON / HOW IT WORKS (straight into the manual packer);
  an empty SCENE the same (SEVERAL ASSETS, ONE STAGE / ADD AN ASSET);
  both vanish with the first real content and never fight the busy
  bar;
- the ERASE tool's promise ("drag a rectangle to erase many at once")
  was DEAD - erase never armed the drag, a held press became an
  orbit. The rect erase is real now (bulk undo included, a still
  press still erases one);
- the form buttons lost their no-op underscores (channel_trough ->
  channel trough), the canvas-size hint follows resizes instead of
  saying a stale default, ENTER applies in the canvas-size and scene
  arena fields (the number-field reflex worked nowhere), and the
  world UNDO tooltip says what the stack really covers.

### 4. THE COMPLETE PROMPT — one prompt, every syntax, every action

The prompt packer gained the missing manual: SEQUENCES (ANIMATION
COMBOS) - the full strata.animcombo.v1 grammar (fields, limits,
the judging rule, replace/merge, the plan op) - and a one-click
THE COMPLETE PROMPT row: every grammar (model, prop, texture,
structure, flora, sfx, vfx, animation, sequences, styles, world) plus
every common action (moving/cut/copy, the plan-ops contract), 17
sections, ~120,000 chars, honest char/token counts, one COPY. The
`"*"` preset works from scripts and over HTTP too. The neutral law
holds: the ticks change, the operator's note/referents/folder do not.

### 5. THE ONE SETUP PROMPT — give your AI the keys

- `GET /api/setup_prompt` + AI_SETUP_PROMPT.md + a COPY THE SETUP
  PROMPT card in Settings > AI PROVIDERS - one text, one source:
  what the studio is, the MCP config block, the HTTP alternative
  with the real endpoints and a live-tested example plan body, the
  full 26-tool catalogue generated from the registry (a tool cannot
  be named that does not exist), the verify-first step (build
  2026.12.23-7), and the honesty rules (unreachable = say so and
  stop; real names only; validate before apply; ask_human is for
  the operator);
- the MCP path was verified END-TO-END live: initialize, tools/list,
  health, and every one of the 26 tools answering against the real
  studio - which flushed out and fixed a dead tool (list_textures
  read a key the API never carried; it said "(no textures yet)"
  forever), a health answer that dropped the build stamp, blank
  date columns, and an MCP_SETUP.md that still documented 13 tools
  of a 26-tool registry.

### 6. WHAT CHANGED — the automation shows its own work

The AUTOMATE panel grew a WHAT CHANGED THIS ROUND card: every asset
the round touched (name, the ops that hit it, deduped with counts,
red + failure count where an op failed), every file an export step
wrote, folders made or moved, ask_human answers - plus a per-round
line in the totals ("ROUND 1 · 3 asset(s) changed · 2 file(s)
written"), a CHANGES chip on every round header in the rail, a VIEW
CHANGES modal, and COPY THE CHANGES (a fenced, scannable summary).
A round that changed nothing SAYS SO; a malformed or missing report
is named honestly ("report unavailable: ..."), never a blank card -
the law the 2026.12.23-6 round wrote for the ledger, now held by the
changes view too.

### 7. Housekeeping the swarm surfaced

- deleting a same-named asset twice 400'd AFTER the DB row was gone
  and orphaned the folder, which booted back in as a ghost the
  operator could not delete again - the trash target now suffixes
  itself, every tombstone stays;
- the build-stamp gates in the v51/v52 checks pinned a literal and
  went stale every round - they now READ the current build and hold
  it to the newest CHANGELOG round.

## 2026.12.23-6 — THE CONTINUATION AND SCALE ROUND: ONE PLAN, ONE SESSION; ONE METRE, EVERYWHERE

### The problem this version is about

The operator's words, verbatim: "answers crash", "all JSON plans
combine into ONE session?? WHY?", "the system automatically prompts
the AI", "find a SOLUTION TO THE SCALE PROBLEM", "sorting must also
sort the folders INSIDE folders", "double-click a folder to focus it
only", "the error list must NOT always show", "world generation must
NOT show a notification per model". Ten fixes, one verified round
(checks/verify_v58_continuation_and_scale.py, 28 gates, all green).

### FIX 1 (crash) — `TypeError: (intermediate value).find is not a function`

`48b-plan-ledger.js:457` — a plan round's ANSWERS list overran its
byte budget, the old writer stored it as `{}`, and the reader handed
the ledger a truthy non-array. `Array.isArray` guards now stand at
every answers/plan/results read door (48b, 91, the runner), the writer
uses `safe_budget_list` (util.py) which keeps a list a LIST (newest
kept) and serializes anything non-list as `[]`, and legacy `{}`
payloads coerce to `[]` on every read door - the crash site, its
callers, and its data are all fixed.

### FIX 2/5/9 (the runner) — double-apply, memo, and one finish flight

`withBusy`'s veil is a real lock now (the sync path claims the same
one the live poller holds - a second RUN can never double-apply);
`round_start` is memoized per (sessionId, plan) so reopening the same
plan REUSES the same round number instead of minting a ghost; and
`round_finish` is checked - one flight at a time, a failed refresh
keeps the previous list.

### FIX 6 (sessions) — one plan, one project, never combined

"all json combine into one session of automation?? WHY? IT SHOULD BE
A SEPARATE PROJECT IF IT'S DIFFERENT." A plan with no group of its own
is no longer silently INHERITED into whatever session happens to be
open: the server MINTS a taskGroupId for every plan (`/api/runbook/
apply` returns it), the UI asks which way to route it (existing
session / its own new one), and a one-time cleanup closes the old
inherited rows. Two plans from one chat are two sessions unless the
operator says otherwise - rounds continue only WITHIN a session
(verify: round_start twice reuses the number; an older still-'running'
round closes as 'partial'; finish then start increments).

### FIX 7 (continuation) — the studio offers the next round, and can ask the AI itself

Returning a model no longer dead-ends a session: a CONTINUATION
STATUS STRIP names the round state and the next move, and ASK THE AI
AUTOMATICALLY (auto_continue) relays the handoff prompt straight to
the configured provider - with an honest error when none is
configured ("add one in Settings > AI Providers, or copy the handoff
prompt instead"), never a silent no-op.

### FIX 8 (error center) — the drawer never opens itself any more

An error surfaces as the bottom-right toast ONLY; the drawer opens
when the toast (or the badge, or the button) is clicked. MUTE means no
per-ERROR toasts, and the entry still lands in the center.

### FIX 10 (generation token) — a replaced plan cannot paint over the live one

Every run carries a runGen token; a poll whose generation is stale
stops painting, so replacing a plan mid-flight can no longer bleed
another plan's rows into the open rail.

### THE SCALE SYSTEM (FIX 4) — one metre, everywhere

One canonical SCALE table (styles.py, SCALE_REV 2026.12.23-6) is the
single source every surface quotes: the model prompt's SCALE ANCHORS
(the conflicting 12x30 teaching is gone from designbridge), the
guide's THE SCALE section, the ops door's scaleRevision, and a lint
that judges compiled bounds against the brief - a humanoid-named model
at 3.75 m WARNs with the envelope and the fix; an unclassifiable name
SKIPs (no verdict beats a wrong one); a brief asking ~2.2 m compiled at
0.56 m is called out by number; `target_size` scopes finally reach the
prompt as the operator's own scale target line. On the stage, a SCALE
REFERENCE overlay (2.1 m wireframe human, 1 m / 2 m ground rings, a
metre ladder) sits next to MEASURE and survives mode switches.

### The library, sorted and focused (FIX 3-era follow-ups)

Sorting by NEWEST/OLDEST now reaches the assets INSIDE folders at
every depth, not just the top level; DOUBLE-CLICK a folder to focus it
(the tree shows only that folder's subtree, a breadcrumb bar rides
above the list and every segment is a jump), reveal-beats-focus so
FIND and REVEAL still land on the match, and FIND says the folders
follow. World loads are QUIET: one 'PLACED' toast per model on a
20-asset world is gone - the busy bar carries the count ("7 / 20 ·
name"), the panel repaints debounced, and ONE summary toast lands at
the end (failures named, at most 3 plus "+n more").

## 2026.12.21-5 — THE SHIP-IT ROUND: EXPORT THE HEAD, SHOW THE LEDGER, NEVER LOSE A REPORT

### The problem this version is about

Four defects proven from 21 rounds of session logs, two features, four
smaller fixes - the round that makes the automation loop trustworthy
enough to ship a file at the end of it.

### BUG 1 (BLOCKER) — export resolved revision v1, not the head

Seven logged rounds prove it: `export vanguard_base_rig scope=head`
kept writing `vanguard_base_rig_v1_report.txt` while the head was v11,
then v14, then v15, because the export step took `commits[0]` of a list
the bootstrap orders OLDEST-FIRST - on single-revision assets that is
accidentally the head (the 12 weapons that "worked"), on this asset it
was a dead v1 created with no compiled source. And the skip message
lied: "This revision does not compile" about a revision that was never
the head, while selfcheck on the same commit said PASS.

- every export decision now goes through `storage.resolve_export_commits`
  - the head POINTER for scope=head (the same pointer selfcheck reads),
  every revision for scope=all, the named ids for picked - one function,
  the plan step and the export door both call it;
- scope is honored for real: head writes one file, all writes the tree;
- every skip names the revision it tried (its tag), whether it was the
  head, and that revision's REAL error list - never a generic lie;
- the same class of bug was found and fixed in `_changes_of` (change
  cards) which took `commits[0]` of a full payload;
- the new `revisions` read op diagnoses a stuck exporter in one read:
  every revision with its verdict, the head named, dead ones named.

### BUG 2 (BLOCKER) — the automation sidebar rendered nothing

"The left panel of the automation popup is empty across every round,
while the runner clearly executed" - and steps only showed when
something finished. The rail now draws a real LEDGER (new
`ui/js/48b-plan-ledger.js`): one row per step with its plan number, op,
target, state chip (done / failed / read / not-run) and elapsed ms;
stage sections with their date and touched-asset count; failed rows
expand to the exact error with COPY; read rows expand to a data-derived
summary and a full-JSON modal; ask rows show the question and the
operator's answer inline; a per-round header (ROUND N, pages, ran,
failed, wall time); older rounds expand from the session's recorded
reports - and a view-only session open is no longer a hollow rail.

- LIVE: the server streams. `/api/runbook/apply` with `live:true` runs
  the same apply on a worker thread and `/api/runbook/live` hands the
  finished rows to the runner's poll every step (each stamped with
  state/target/ms by the runner itself), so the sidebar paints WHILE
  the page runs and absorbs the full result on the final poll;
- the old synchronous path is the fallback, feature-detected, so an
  older server still works;
- the AUTOMATE panel got its own round: every plan op, categorized
  (BUILD / CHANGE / READ & CHECK / EXPORT & DOWNLOAD / STAGE & FLOW /
  MAINTAIN) from the new `GET /api/runbook/ops`, each with fields, what
  it does, and a copyable example step; a totals strip (sessions,
  rounds, steps ran/failed, ASSETS TOUCHED); an EXPORTS & DOWNLOADS
  card (mirror path, recent files via `/api/export/recent`, an
  export-the-selection launcher through the layout door); VIEW STEPS on
  every history entry via the new history `get`.

### BUG 3 (BLOCKER) — the report payload came back empty

Rounds 0/2/9/11/15 answered the relay with "(no report recorded for
this round)" while the same rounds' summaries said "17 step(s) ran" -
`json.dumps(report)[:200000]` sliced the payload mid-escape, the parse
on read failed, and silence swallowed work that had really landed.

- what goes INTO the database is now always valid JSON
  (`util.safe_budget_json`: read-op data trims first, detail strings
  second, an honest stub last - never a mid-escape slice);
- NOTHING is lost: the FULL report lands as a sidecar file
  (`workspace/session_reports/<session>/round_<n>.json`) before the
  row is written;
- a lost report is RECONSTRUCTED from the automation ledger rows the
  runner wrote per page (they survive a kill mid-page) and marked
  `partial:true` - the acceptance case (kill the process, restart, ask
  for the round) answers with the steps and their states, not silence;
- `{"op":"report","round":N}` re-fetches by round number without
  re-running anything; the sessions layer gained `round_report`; the
  session context prompt never says "no report recorded" about a round
  that ran;
- a ledger write that fails is SAID (`historyError`), never swallowed.

### BUG 4 (CORRECTNESS) — two tools, two answers

- selfcheck read every clip as "0 key(s), 0.00s" while the source held
  hundreds of keys: `doc.anims` values are Anim OBJECTS with a `.keys`
  list, and two readers treated them as the list itself. Both
  (`_clips`, `_lint_rig`) read the real keys now - the operator's 36
  re-authored clips were never missing - and the boxmodel lint finally
  sees key data (R6 on out-of-order times fires again);
- validate said "N colour slot(s), none bound to a texture" for assets
  whose folder carried slot_bindings, because it checked a
  `slot.texture` field that never exists. Both tools now resolve
  `resolved_slot_bindings` - the same scope ladder - and validate says
  how many are bound and which are not.

### FEATURE 1 — export path templates + the manifest

`{"op":"export", ..., "layout":"{track}/{folder}/{asset}/{asset}_v{rev}.{ext}",
"root":"exports/engine_handoff", "manifest":"manifest.json",
"collision":"suffix"}` writes the tree the operator chose - tokens
{track} {folder} {asset} {id} {rev} {ext} {kind} {date} {seed}, the
leading root folder stripped from {folder}, unknown tokens a hard
error, traversal refused, collisions suffixed/overwritten/refused by
policy - plus a manifest.json per asset: name, id, revision, every file
with its byte size, the compile verdict, bounds in voxels AND metres,
and the colour->texture binding table. The direct door
`/api/export/layout` serves the UI the same way. No layout = today's
flat names, so existing plans keep their meaning.

### FEATURE 2 — pre-flight validation

"a compile step needs \"source\" with the full document" is a shape
error knowable BEFORE execution - and it burned rounds 4 and 12.
`validate_plan_issues` walks the whole plan in order against a shadow
of its own future: compile without source, export without assets,
unknown ops, create-after-compile ordering, moves into folders no step
made, animate keys naming bones the target does not have (checked
against the source an earlier step compiles, or the live head), unknown
eases, ask_human without message/choices, slotmaps naming colours the
asset lacks or textures that do not exist. Every apply runs it
implicitly and REFUSES the plan before any step executes, naming the
step; `{"op":"validate_plan"}` is the standalone read; the issues ride
preview and apply responses as `preflight`/`issues`.

### Smaller, still from the logs

- inspect pages a long source: `source_offset`/`source_limit` (default
  12000 chars) with `sourceNext` on every row, so a 70k-character rig
  is read completely without two overlapping uploads;
- animate now SAYS what it is: "merged 1 clip(s) (nod), 0 existing
  preserved - animated revision v5 filed as PASS";
- the shape budget is versioned: `BUDGET_REV = 2026.12.21-5`, stamped
  into every budget line the prompts carry and exposed by the ops
  catalogue, so a document knows which rule it was authored under;
- automation history entries carry the full step row (state, target,
  ms, changed asset names) and `{"action":"get","id":N}` reads one
  entry uncut.

### Verified

`checks/verify_v57_ship_it.py` - 51 gates over a real workspace and a
live server: the exact export repro (dead revision below a passing
head, head file written, honest skips), the layout tree + manifest,
traversal and collision policy, the pre-flight refusal, the report
round-trip (DB trimmed-but-valid, sidecar full, ledger reconstruction
with partial:true), the validate/selfcheck agreement, the live run
streaming rows with ms, and the new doors over HTTP. Plus the full
older battery re-run green (v33-v56) and the self-check bundle rebuilt
in sync (49 ops).

## 2026.12.21-4 — THE PLAYBACK ROUND: THE BANK PLAYS ITSELF

### The problem this version is about

The operator's words, one message, five failures:

1. "we add it to the thing, and then what? WHY IS IT NOT PLAYING?";
2. "WHY IS PLAYING JUST PLAYS THE ANIMATION OF THE MODEL AND NOT
   PLAYING THE THING THAT IS SELECTED?";
3. "why is it that ONE VFX can hold MULTIPLE VFX? ... WE THE AI SHOULD
   HAVE THE ABILITY TO SWITCH BETWEEN THE MULTIPLE VFX THAT IS PART OF A
   GROUP ... DEFAULT SHOULD BE SEPARATED ... IT SHOULD ONLY SHOW THE VFX
   WITHOUT ANY MODEL";
4. "when I select NO MODEL, it SHOULD UPDATE" - and it didn't: the
   no-host pick left the previous model standing on the stage;
5. "IT SHOULD PLAY THE VFX FOR THE ANIMATION OF THE MODEL ... unless the
   run specifies so which should be more towards the partake of the
   model and NOT PART OF THE VFX TYPE INFRASTRUCTURE."

The root cause was one arrangement: the bank's showcase= directive
auto-seeded host + socket + clip into the transport AND auto-loaded the
host model onto the stage, so PLAY ran the HOST'S CLIP with the bank's
cues silently gated to its event frames - and nothing on screen said
any of that. Both halves of that arrangement are gone.

### 1. THE TRANSPORT STARTS STANDALONE (ui/js/102-bank-tab.js, 05)

- **NO AUTO-SEED.** The seed lines (`hostPid = m.exampleProjectId`,
  `attach = m.socket`, `anim = m.anim`, `loop = m.loop`) are deleted:
  opening a bank resets the transport to standalone - host '', clip
  '', SYNC off. The bank's own showcase directive is now an OFFER, not a
  hijack: the host picker LEADS with its host (badged "· showcase",
  one click to attach) and the tab's showcase row carries an ATTACH /
  ATTACHED button. The transport was the last thing that inherited a
  model without being asked.
- **THE STAGE SHOWS THE BANK.** buildBankDisplay's example-model branch
  is gone (the totem / anchor pad is what every bank opens to - "IT
  SHOULD ONLY SHOW THE VFX WITHOUT ANY MODEL"), and the missing-host
  warning says the new truth: the bank plays standalone - file the
  model or drop the showcase= line. The stage badge is bilingual:
  "on <model> — cues land on it" when attached, "plays standalone — the
  bank IS the display" when not, and it repaints on attach/detach.
- **NO HOST UPDATES.** Selecting "(no host — the bank plays
  standalone)" used to null the anchor and return, leaving the previous
  model standing; it now rebuilds the standalone display through the
  new __bankShowStandalone door and repaints the badge. A picked host
  with no compiled head or no renderable mesh is refused with a toast,
  never a silent nothing.

### 2. PLAY PLAYS THE BANK - AND THE THING THAT IS SELECTED

- **THE PASS IS THE DEFAULT.** PLAY runs the open bank's own cues on
  the transport's own clock (the old startModellessDemo, renamed THE
  BANK PASS in the code's own words) - loop, speed and the filter pill
  honoured, and a picked host is only WHERE the cues land (its centre,
  or the picked socket/bone - cueAnchor learned the host-centre
  fallback). No model required, none attached, and the toast says so:
  "BANK PLAYING · N cue(s) · standalone - no model".
- **THE EFFECT PICKER.** One bank holding MANY named cues is on
  purpose - a bank is a cue library, exactly like the export that
  ships one file per effect - and this round gives it the switch the
  operator asked for: a bank-tp-cue select in the transport
  ("(all N)" or one cue) and the cue cards themselves - click a row to
  SELECT it (amber ring, "the thing that is selected"), click again to
  hand the pass back, and the fx canvas click selects too. The
  precedence is the law: a selected cue beats SYNC and beats the pass -
  PLAY plays exactly it, loop and speed honoured.
- **THE PLAY TITLE IS THE CONTRACT.** PLAY's tooltip states the exact
  intent BEFORE the click - which cue, how many, landing where, or why
  nothing can ("no cues match the filter pill"); the empty-bank
  disable from 2026.12.20-8 rides inside it.

### 3. SYNC TO CLIP - THE MODEL-SIDE DEMONSTRATION, OPT-IN AND HONEST

"the vfx FOR the animation of the model" is real and kept: a model's
own events have always fired its fx/sfx during playback, and that is
where the binding belongs - "NOT PART OF THE VFX TYPE INFRASTRUCTURE".
What changed is the bank-side door:

- The old trigger-on-event toggle (default ON, auto-seeded) is gone.
  SYNC TO CLIP is a labelled chip that only EXISTS once a host AND a
  clip are picked, is OFF by default, and picking a clip arms it (and
  "(no clip)" disarms it) - the choice means the demo.
- **THE SILENT SHOWCASE IS REFUSED.** A clip whose events wire NONE of
  the bank's cues used to play the model's animation to the end with
  nothing firing - the exact complaint. startSyncedDemo counts the
  wired cues up front and REFUSES with the fix ("pick a clip that
  fires them, or turn SYNC off and PLAY plays the cues"); a wired clip
  plays and the toast says the count ("SYNC PLAYING · hit on the host
  rig · 1/2 cue(s) wired to its events").

### 4. THE MODEL-SIDE FX TOUCH THE MODEL (05-stage-core.js)

A SEQUENCE step's vfx/sfx used to spawn at the bare stage-centre
fallback (comboFireStepEffects passed no anchor), so a step's effect
never touched the rig it belonged to. The step now carries the rig's
own centre as bonePos/getPos in the fireEvent ctx - the same anchor a
clip event gets through eventWorldPos.

### 5. THE SFX DOOR STOPS LYING

The #vfx-sfx-btn title claimed "timing preview, not the real sound"
while it gated EVERY synthesized cue - bank cues included. It now says
what it does: "SFX — every synthesized cue on/off: bank cues,
clip-event sounds, sequence steps".

### Verified

verify_v53_bank_playback.py (41 checks) wired into verify_all - static
gates (the seed lines GONE, the example-model branch GONE, the picker,
the refusal, the badges, the stamps) plus a node harness that loads the
REAL 102-bank-tab.js into a DOM-stubbed context and drives the
transport through its captured listeners: a showcase-directive payload
does NOT take the transport; PLAY plays both cues standalone; the
selected cue plays exactly itself; ATTACH loads the host; SYNC with an
unwired clip is refused with the icon still at play; SYNC with a wired
clip fires the cue at its event frame; NO HOST rebuilds the standalone
stage. verify_v52 - shipped in 2026.12.21-3 but never actually wired
into the battery - is wired in now (the round's changelog claimed it;
the ledger audit caught the lie). v50's stamp parity follows the
build. The offline stylesheet regenerated (the patcher also learned
nothing new this round - the selection ring reuses shipped utilities);
the self-check bundle gate IN SYNC untouched (client-only round: no
compiler, no server data shape changed - proven by the live door: the
mesh payload still carries the directive fields, and the stage stays
standalone regardless). verify_all 50/50 live.

## 2026.12.21-3 — THE COPYABLE ERRORS, THE NEUTRAL PACKER, THE STAGE-AND-STEP RUNNER, THE SEQUENCES DOOR

### The problem this version is about

Four operator asks in one round:

1. "the errors on the compile source section of the page is NOT SHOWN
   ON THE REPORT and im UNABLE TO COPY those errors - make sure im able
   to copy it and paste the fix JSON or something. basically be able to
   copy ALL THE ERRORS";
2. "make sure the prompt selection is ALL NEUTRAL, but there's the
   option to CUSTOMIZE the prompt selection - adding the details like
   the additional instruction, or like what to refer to and stuff, and
   the context prompt of like a selected folder scope";
3. "im able to SWITCH AND SEE between steps and stages... it should show
   the TITLE of that stage and the DATE and the DETAILS... the upmost
   clearest for the user to understand what's going on whilst the AI is
   working" and, on the same breath, "when the AI tells us to check
   things, it should SHOW IT DIRECTLY - a report of what each step of a
   stage is, and the FINAL REPORT of what changed";
4. the animation-sequence feature had to be CLEAR where to access it -
   viewable from the normal model panel, with the tracks line and the
   other buttons grouped properly and refined.

### 1. THE FIX PACKAGE - one copy format for every error surface
###    (ui/js/118-fixpack.js, 97-livelint, 15-render, 25-intake, 104,
###     studio/util.py, intake.py, scopebatch.py)

An error the operator cannot copy is an error their AI never sees.
`strata.fixpack.v1` is ONE format every compile-error surface hands
through: the readable half (one row per error, its line number, the
REAL source line when the source is at hand, the compiler's FIX hint
verbatim) and the machine half (the same errors as a fenced JSON
block - "the fix JSON" the operator asked to paste). The rows come
from the compiler's own words, whatever door they arrived by:

- **THE LIVE-LINT PANEL (the compile-source section)** gains COPY
  ERRORS in its header, and its rows are selectable text. The panel
  painted the same rows as a LIVE DRAFT block on the REPORT tab while
  the draft differs from the committed head, so "what is wrong" is one
  tab away with its own copy button - the two tabs can never disagree,
  they are painted by the same verdict (dbLintRender calls the same
  painter as renderAll).
- **THE REPORT TAB** adds COPY AS A FIX PACKAGE beside the standing
  COPY PROBLEMS for a failing head - rows, real source lines, FIX
  hints, the JSON.
- **THE INTAKE RECEIPT** stops truncating: a failed document lists its
  real rows (line / message / FIX, straight off the commit's own
  report, parsed once server-side by studio.util.parse_report_errors
  and carried as errorRows), a COPY ERRORS button per failed document,
  and COPY ALL FAILURES for the whole batch as one paste.
- **THE SCOPE COMPILE** names each failing asset's first error in its
  row and offers COPY FAILURES for every failing asset at once.
- A report names the same problem twice on purpose (the ERRORS block
  and the SYNTAX ERRORS block repeat each other), so both parsers -
  the server's and the client's - DEDUPE on (sev, line, message): the
  row count matches the compiler's own error count, and a copied
  package never lists one problem as two. Verified row-for-row parity
  between the two parsers.

### 2. THE MANUAL PACKER - neutral by default, customized on request
###    (studio/prompt_manuals.py, http_api, 98-prompt-panel, index.html)

The ticked manuals stay exactly the context-free reference they always
were - asserted: an untouched packer builds a prompt with no workspace
state in it. The customization is opt-in, and it is the operator's:

- **ADDITIONAL INSTRUCTIONS** - the note, verbatim, at the very end;
- **REFER TO** - "what to refer to": picked assets from the library
  ride a WHAT TO REFER TO block (name, track, folder, head revision,
  status, the revision's own one-line note); a name that matches
  nothing is named in the block, never a silent drop;
- **FOLDER-SCOPE CONTEXT** - one picked folder's asset list rides the
  prompt (the "context prompt of a selected folder scope"), so the
  receiving AI knows what already exists in that scope;
- **SAVED SELECTIONS** - the "multiple prompt selection thing": the
  whole customized state (ticks + note + referents + folder) saves
  under a name, loads in one click, forgets with an x; CLEAR ALL
  unticks everything and empties every block - the neutral start, one
  button away.

### 3. THE STAGE-AND-STEP RUNNER + THE CHANGE REPORT
###    (studio/runbook.py - shipped with this round's server half;
###     ui/js/48-plan-runner.js, 91-sessions.js - the client half)

The server already stamped every executed step with `ts` and `changes`
(the assets it wrote, with head, status, clips and sequences - the
per-step change list), validated the ask's `show` names against the
real library, and executed the SEQUENCES step. This round the runner
DRAWS all of it:

- **THE STAGE HEADER** - title, the stage note (the details), the step
  range, the count of assets touched, and WHEN it ran (the rail names
  the date too) - "the upmost clearest... while the AI is working";
- **THE STEPS** - numbered chips (`3 · compile`), per-step timestamps,
  and every step row expands in place to its FULL report and data -
  the rail switches the stages, the rows open the steps inside them;
- **CHANGE CARDS** - under the step that made them: a real thumbnail,
  the head revision and status, the clips and sequences the asset now
  carries, and an OPEN door. Click a card, the asset opens;
- **THE ASK PAGES SHOW THE WORK** - the AI's `show` names resolve
  against the live library (a folder lists everything in it) and
  everything the plan has BUILT SO FAR sits above the question, faces
  first - "when the AI tells us to check things, it should SHOW IT
  DIRECTLY";
- **THE FINAL CHANGE REPORT** - the done page (and the session
  composer, which owns the done screen for session plans) collects
  every stage with its date, every touched asset with a face, the
  animations / sequences / folders the round added, and a COPY THE
  CHANGE LIST button. The report JSON (strata.report.v2) carries it
  all for the planning AI: steps[].ts, steps[].changed[], stages[]
  with ranAt and touched.

### 4. THE SEQUENCES DOOR + THE REFINED DOCK
###    (35-animate.js, 89-anim-rack.js, 111, index.html, studio.css)

- **THE ANIMATE MODAL IS THE MODEL PANEL FOR SEQUENCES** - "where's
  that feature?" answered: the ANIMATION panel lists every sequence
  the rig owns (steps with per-step speed / wait / hold / fx / sfx),
  PLAY and EDIT per row, and the authoring doors (COPY THE ASK over
  the rig's real clips, PASTE THE REPLY validated against them). The
  stage-bar SEQUENCES chip (a door since this round's server half),
  the SETUP card and the plan op remain the other doors;
- **THE TRACKS LINE DRAWS THE SEQUENCE** - while a combo runs, the
  key-tick row becomes the sequence's plan: one segment per step,
  sized by its real duration (clip length over its own speed, plus its
  wait and hold), the live step lit, every segment's tooltip naming
  clip, speed, wait, hold, fx, sfx;
- **THE DOCK'S FX BUTTONS GROUP INTO ONE PILL** - FX / SFX / MUTE and
  the honest audio chip ride one recessed pill, the same design
  language as the console doors, instead of four floating buttons.

### Verified

verify_v52_copy_neutral_packer.py (49 checks: the report parser incl.
the dedupe law, the fix-package format node-evaluated with the real
compiler's report, client/server parser parity, the intake errorRows
over the real door, the scope-compile rows, the packer's neutrality +
refer/folder/note blocks with real library data, the plan rows' ts /
changes / show / sequence applied end to end incl. the missing-clip
refusal, static + node gates on all 11 touched client files, the
build stamp) wired into verify_all; v49 73/73, v50 93/93, v51 47/47,
verify_all 48/48 live (8790), prompt ops green, the self-check bundle
gate IN SYNC, the offline stylesheet gate OK (290 utilities
regenerated, two new hook classes registered), zero console errors on
a live browser boot, the packer / the report tab / the fix-package
buttons exercised in a real browser with screenshots in the round's
evidence folder.

## 2026.12.21-2 — LOAD HONESTY: FAILING ASSETS SHOW THEIR SHAPES AND SAY WHY

### The problem this version is about

The operator's words: "there's a lot of models and other types of
models that compile without error BUT DON'T LOAD the model properly. it
just has the error box lines as usual. MAKE SURE TO EITHER FIX THE ERROR
THING or fix the compiler of those models in general - make sure that
they render things properly and show error if something isn't right and
not just display empty thing without showing anything. also when the
automation feature handles the import of new assets, make sure it has
the same proper loading... the app should be consistent, no redundant
stuff, clear design, clear message." The pasted evidence
(seperated_unjustified_models) carried the operator's real
strata_signature_fx bank: 34 authored effects failing on ONE budget row
(peak 37 > 36), invisible on the stage and faceless in the tree.

Reproduction found five distinct silent paths, all now closed:

### 1. THE PARTIAL DOOR FOR GEOMETRY (studio/storage/exports.py)

A FAILING geometry asset used to return ok:false for ANY compile error,
so a model whose only sin was one unresolved fx reference (or a flora
with one floating part) painted the bare wireframe box with no message
anywhere on the stage. Banks got the partial door in 2026.12.20-7;
geometry gets the SAME door now: when the document built real triangles
they ride WITH the compile errors named (ok:true + partial:true), the
stage renders what exists, and the badge + the error center say exactly
what is wrong. Zero triangles keeps the honest refusal - and the refusal
now NAMES the first three real rows (or the geometry verdict reasons)
instead of "1 compile error(s) - nothing to display". Geometry-verdict
fails (floating parts, disconnected wings) ride as GEOMETRY rows in
compileErrors so a partial render never reads as "nothing wrong".

### 2. THE STAGE SAYS IT (ui/js/05-stage-core.js)

One honesty door - surfaceStageLoad - runs on EVERY stage load (stage,
hover, scene and banks all fetch through the same /api/mesh JSON):
PARTIAL RENDER - N ERRORS + the first row on a chip at the stage's top
edge; NOT RENDERED + the payload's real reason; RENDERED NOTHING named
as the studio bug it would be. Every case lands one deduped row in the
error center. The bare wireframe box is gone as a silent answer.

### 3. THE CARD STOPS LYING (ui/js/15-render.js)

The library card said "READY" for a failing asset and showed no face:
the thumbnail gate was status === PASS, and both thumbnail renderers
refused to draw any failing revision. Three fixes: the thumbnail is
EVIDENCE, not a reward - preview_any renders whatever the document
actually built (thumbnail_bytes and preview_png both); the list card
shows "N ERRORS" in red where "READY" used to lie; the grid card shows
an ERRORS chip beside the version count. strata_signature_fx gets its
bank-icon thumbnail back; a one-bad-reference model shows its own body.

### 4. THE COMPILER GATES THE EMPTY PROMISE (designbridge.py)

A bones-only model (no boxes, no prims) used to compile "0 errors" and
render the empty stage - the literal "compiles without error but
doesn't load". A model with nothing to draw is now a compile ERROR with
the fix line, so the refusal names it. Template headers
(`seed=N`) stopped crashing the structure parse as a mislabeled studio
bug: every numeric keyword on the statement lines reads through a safe
num() closure that reports the line + the default instead of raising.

### 5. ONE PIPELINE FOR EVERY DOOR (automation parity + docs)

The plan runner files through the same compile_and_save as a paste, so
a runbook-imported asset answers the same status, the same partial mesh
payload and the same thumbnail treatment - asserted end to end in
verify_v51. The reference docs stopped teaching broken syntax: the
ROADMAP ruin used palette/wall/floor/palette words that do not exist
(8 syntax errors for an AI following it); STUDIO_README's ruin named
undeclared materials and floated; COMPILATION_SYSTEM_SPEC's stalker
fired an fx it never defined. All three rewritten in real grammar and
re-verified to PASS; grammar-synopsis blocks are marked as such in
FLORA_SYNTAX_REFERENCE and PHYSICS_REFERENCE. Every fenced example in
the reference docs now compiles - the verify gate enforces it.

### Evidence and verification

`ledger/evidence/round_2026_12_21_2_load_honesty/` (mirrored to the
delivery folder): stage screenshots of the failing model rendering with
its PARTIAL chip, the ERRORS card, the error-center row, verify_v50 +
verify_v51 outputs, and the full battery log. Offline suite:
checks/verify_v51_load_honesty.py (47 checks - partial payloads for
every failing kind, thumbnail bytes, refusal text, plan-runner parity,
doc corpus, client static gates, node/py_compile, the bundle drift
gate), wired into verify_all. BUILD stamped 2026.12.21-2 in
studio/http_api.py and ui/index.html; the self-check bundle re-synced
(both compilers changed).

## 2026.12.21-1 — FLORA LOADS, FX GET SUBSTANCE, MORE FORMATS, THE SELF-CHECK FOLDER LIVES

### The problem this version is about

Four operator asks in one round, three of them angry:

1. "these guys dont load. the nature for the plants DONT LOAD. THEY
   HAVE 0 ERRORS BUT THE TREE AND STUFF ARENT LOADING PROPERLY" - the
   operator's shipped trees (tree_conduit_strangler_s, tree_spire_
   cypress_m, tree_abyssal_mangrove_m) compiled with zero syntax errors
   and refused to appear;
2. "make sure that the visual effects arent all transparent and shit.
   it should have like proper explosion stuff that actually has
   thickness and like the ai can play with the opacity and shit and
   like the thickness and other aspects of a visual effect";
3. "also make more support for other common format types";
4. "WHY HAVE YOU NOT UPDATED THE SELF CHECK FOLDER??" - the standalone
   folder an AI works from was a Nov-30 snapshot no round updated; and
   the plan-parse pages were styled "off" next to the version-control
   log they sit beside.

### 1. FLORA LOADS (florabridge.py + studio/compile_bridge.py)

The false FAIL had four cooperating causes, all found by reproduction
before any was fixed:

- **validate ran BEFORE build.** florabridge's build() is what fills
  each part's sampled points, and validate() reads THOSE points; the
  studio's flora route validated the parsed-but-unbuilt doc, so EVERY
  clean tree was refused as "no geometry was built - nothing to
  validate" - stored FAIL, and the mesh door (which honestly refuses
  geometry tracks that did not compile) painted nothing. The CLI never
  had the bug because report() builds internally; compile_source hit it
  on both report paths. Build first, then validate - one order,
  everywhere.
- **out-of-bounds samples were ERROR-level.** A trunk path at (0,0,0)
  HAS a radius, so the trunk itself poked past the declared size= box;
  canopy lobes overshot by pixels. The declared size is the author's
  own envelope claim: a sample outside it is a SIZING NOTE with a fix
  (warn), still loud in every report - no longer a load-blocker.
- **the contact stride read the wrong list.** The comment said "stride
  the larger list"; the code strode the SMALLER one to 30 samples, so
  a canopy whose only near sample sat between strides read as floating.
  The smaller list is walked fully now, the larger goes through a
  spatial bucket grid, and - the real fix - build records `_host` on
  every attached part (canopy, moss, vine, shelf, needles, frond:
  branches already had it), and validate unions the DECLARED attachment
  before it samples anything: a canopy anchored on a trunk IS attached,
  by construction.
- **1.5-2.9px section gaps** along 50-96px trunk paths - invisible at
  16 px = 1 m - were ERROR-level. They are warnings with the same fix.

The operator's three trees now compile PASS with honest warnings and
1836/1516/2936 triangles; a genuinely broken flora doc (no parts)
still FAILs. And the two holes around it: **preview_any had no flora
branch** (the prop fallback touched `p.mesh`, which flora parts lack;
every card was faceless) - florabridge's build() now renders the
thumbnail - and **export_any had no flora branch either** (the scope
format list promised glb/obj/stl; a flora doc fell into the prop path
whose merged(doc) does not exist, and exported NOTHING) - see §3.

### 2. FX SUBSTANCE (studio/vfx2.py + ui/js/113-fx2-engine.js + 114)

- **opacity= and thickness= are grammar.** opacity (0..1, a..b ranges
  too) is how SOLID every particle draws - alpha0's plain-words alias;
  thickness (>0) is how MEATY - a size multiplier on sprite kinds, the
  width of ribbons/beams/bolts (the render line takes it too). Both
  sit on the spawn line or on the EFFECT HEADER as the default every
  emit inherits (an explicit spawn value still wins). Taught in the
  prompt, the spec doc and the bank error hints; honored by the client
  engine at birth.
- **no more ghost sprites.** The atlas drew its puff blobs at 0.07-0.22
  peak alpha; the render-kind multipliers ground that further (fog
  x0.28 -> 0.02 effective). Sprites are masks: they now carry real
  substance (smoke 0.5, steam 0.3, dust 0.18, flipbooks doubled), the
  kind multipliers shape instead of delete (fog 0.55, distortion 0.4,
  decal 0.85), and the authored opacity/thickness reads on top.
- **the TUNE panel** (114): the showcase chip gains a tune door - two
  live sliders (OPACITY x0.1-2, THICKNESS x0.2-3) that scale every
  particle the showcase fires, re-firing the bank's own effect on each
  drag, with COPY THE LINES FOR YOUR AI producing the exact
  `opacity=... thickness=...` grammar to bake in. Nothing is written to
  the bank; it previews and it teaches. The scales reset the moment
  the open asset stops being a bank, so a model's own animation fx
  never inherits them. Measured live: the fired burst paints 59,270
  stage pixels at defaults, 76,686 with the sliders at 2.0/3.0.

### 3. MORE COMMON FORMATS (designbridge.py + every door)

One generic writer set takes the flat `[(a,b,c,rgba)]` triangle list
every track already produces, so every geometry track exports the same
list:

- **PLY** (binary little-endian, per-vertex colour), **Collada DAE**
  (1.4.1, one material per colour) and **USDZ** (ASCII usda with
  displayColor primvars, STORED in the zip as the spec demands) are new
  for model, prop, structure AND flora; **STL/OBJ gained generic tris
  twins** so flora exports at all and structures finally get the
  glb/obj/stl the scope format list has promised since the settings
  round (that branch wrote only the JSON and the PNGs - three formats
  of pure promise).
- **TGA and BMP** for textures (uncompressed, stdlib-only, alpha kept
  in TGA) join png/jpg.
- Wired through EVERY door at once: the per-track scope mapping
  (EXPORT_TRACK_FORMATS), the export menu's format cards (six new
  rows), the settings page allowlist, the plan export op's accepted
  formats (with the teaching updated), the export MIME table - and the
  real files verified: the mangrove's PLY is 60KB, DAE 80KB, USDZ
  135KB, GLB 59KB through the live /api/export door.

### 4. THE SELF-CHECK FOLDER (selfcheck/ + tools/build_selfcheck_bundle.py)

"WHY HAVE YOU NOT UPDATED THE SELF CHECK FOLDER??" - because it was a
hand-copied snapshot from 2026.11.30 that no round was forced to
update: it knew 15 plan ops where the studio has 45, three scope keys
where there are twelve, no flora, no banks, no AI-EYES. Now:

- **it is generated.** tools/build_selfcheck_bundle.py byte-copies the
  three compilers and the complete stdlib-only closure of
  studio.selfcheck + the bank parsers (15 files), and GENERATES
  ops_registry.json from studio/runbook.py itself. SYNC-STAMP.json
  records every sha256; `--check` (wired into the verification battery)
  FAILS any round that ships a stale bundle - demonstrated live this
  round when the BUILD-stamp sweep touched two modules and the gate
  caught it.
- **dbcheck.py speaks the current truth**: the 45-op plan check (an
  unknown op is refused with the full registry named; the twelve scope
  keys; the new export formats), flora routes through florabridge in
  the studio's build-then-validate order, banks compile through the
  bundled v2 parser, and **--selfcheck runs the AI EYES standalone** -
  the same strata.selfcheck.v1 JSON /api/selfcheck/run serves, with
  --json for tool-call readers. The README-FOR-THE-AI teaches all of
  it: the four doors (paste, run links, plan, MCP), the READS writing
  the next round, opacity/thickness, the twelve scope keys, the flora
  and bank sections. Exercised from a scratch COPY in the verifier.

### 5. THE PARSE-PAGE RESTYLE (ui/js/48-plan-runner.js)

"the parsing of the plan... the fonts and the proportions and the
styling of those parsings is kind of off" - the plan's step rows were
the densest thing on screen while the version-control log beside them
breathed. One design language now: a state-toned edge on every row
(emerald for ran, red for failed - the log's HEAD ring, borrowed), the
op pill on its own column with roomier rows, the rail at the log's own
type sizes with a state accent bar per page, and the offline
stylesheet regenerated for every new utility (the patcher also
learned self-stretch, backdrop-blur-* and arbitrary spacing - and the
sheet gate that was quietly red on three pre-existing tokens is green
again).

### Verified

verify_v50_flora_fx_formats_selfcheck.py (93 checks: the three operator
trees PASS on both report paths with real triangle counts, the
declared-attachment and stride fixes, the honest-FAIL flora doc, the
opacity/thickness grammar incl. header-default precedence and ranges,
the substance asserts on the engine, the tune panel, every format's
real bytes - PLY header, DAE root, USDZ zip/usda, GLB magic, TGA/BMP -
through export_artifacts AND the plan op AND the live door, the
bundle's gate + scratch-copy exercise + tamper proof, the restyle
asserts, node checks, BUILD 2026.12.21-1) wired into verify_all;
verify_all 47/47 top-level with the full regression battery (v35-v50)
green; v47's chip gate updated for the block early-return; v49's
elapsed-window probe pinned BY LABEL (it flapped under battery load
when two sessions shared a clock tick). Live in a real browser: the
three operator trees committed through the real /api/compile door
(PASS), each painting 30-33% of the measured stage area; the bank's
fired burst painting 59k pixels at defaults and 77k with the tune
sliders up; the export menu carrying the six new cards; the restyled
parse pages walked in the runner. Screenshots and door-measured
numbers in the round's evidence folder.

## 2026.12.20-11 — THE AI EYES, THE AUTOMATION PARITY, THE SPEED, THE RECORDER, THE QOL

### The problem this version is about

Four operator asks in one round:

1. "make sure that an AI has ALL THE ACCESS... INTO 'SEEING' and most
   importantly UNDERSTANDING what they have built... without doing it
   blindly... run certain different tests to measure the success" - and
   the same for the API and the MCP system;
2. "the automation feature is updated with the new features" - everything
   a user can do (the sfx/vfx banks, the mapping, the settings, the error
   inspection, the animation fill, the date-modified reads), the AI can do;
3. "REVIEW THE ENTIRE PROJECT... and build me at least 1-2 QOL additions";
4. "loading a model still takes quite a bit of time... WAY WAY FASTER" and
   "recording the speed of the render and stuff... a toggle a record
   performance mode... or leave it on... so we can see the speed and the
   difference between machines".

### 1. THE AI EYES (studio/selfcheck.py, /api/selfcheck/run, /api/eyes,
###    the selfcheck plan op, the MCP tools selfcheck/eyes/coverage)

The self-checks were CLI scripts the operator had to run and paste back;
the SEEING was ASCII-only; no HTTP, plan or MCP door let an AI ask for
any of it. `strata.selfcheck.v1` is the review the AI now runs itself:

- **targets**: one asset, a list, a folder sweep (worst-first, capped),
  raw draft sources, or every compile step of a whole plan - a draft is
  judged BEFORE it costs a revision;
- **tests[]**: the studio's own rules as named PASS/WARN/FAIL rows with
  evidence - compiles, the geometry policy, boxmodel lint R1-R10,
  size-vs-scope, colour slots bound, required clips (the anim lock),
  fx/sfx wiring (do the referenced cues exist?), bank policy (the scope
  audit's own rows) - no new policy invented anywhere;
- **measures**: bounds in voxels AND metres, part counts, distinct
  colour slots, clips by name;
- **SEEING**: the rendered 4-angle turnaround (GET /api/eyes/<pid>/<cid>,
  server-rasterized with the same software renderer the thumbnails use),
  render metrics measured off the actual raster (coverage %, palette
  histogram, mirror symmetry), the top-down ASCII footprint, structural
  grid symmetry, and bank telemetry (peak particles, max radius, dBFS) for
  fx/sfx assets - numbers for readers without vision, pixels for readers
  with it;
- **three doors, one JSON**: the operator's CHECK MY WORK card
  (115-selfcheck.js, beside EXPORT, with COPY REPORT FOR THE AI), the
  plan op {"op":"selfcheck"} (a read, identical in preview and apply, full
  data riding the report), and the MCP tools (selfcheck returns the JSON;
  eyes returns the PNG as an image content block; coverage the
  checklist).

### 2. THE AUTOMATION PARITY (five new ops + the teaching fixed)

- `selfcheck`, `coverage` (the required-clips matrix a fill-up-animations
  round is written from), `audit` (the scope audit's four categories) -
  READS; `fixbatch` (the consolidated batch-repair prompt as a FLOW STOP,
  exactly the workshop's round); `export` (the real files - glb/obj/stl/
  dsl/report or one zip - to the export mirror, fenced by the session
  scope like every write).
- The teaching stopped drifting: the scope op's key list named 4 of the 9
  real settings (vfx_policy, sfx_policy, required_animations,
  shape_controls, model_geometry, texture... are named now), the query
  op finally teaches the temporal operators it has shipped since
  2026.12.19-5 (sort_by=updated_at_desc, modified_within_days,
  date_from/date_to), and the slotmap op teaches the rich
  strata.slotmap.v2 object values. 45 ops in the registry.

### 3. THE SPEED (measured, not claimed)

- `compile_source(report=False)`: the viewport paths (mesh, previews,
  slots, exports) never read the human-readable report, and building it
  was ~half the bill (stats x12, manifold x12, ascii views on a mid-size
  prop: 118 ms -> 52 ms cold, same machine).
- **the mesh cache**: mesh_json keyed on (project, commit, library
  generation); record_action/journal/undo/redo all bump the generation
  (they are the mutation choke points), and a mid-flight composite write
  (an intake batch journals suppressed) is not trusted from cache - so
  the second open of any revision is a dict lookup and never stale.
- **library_bank_defs memoized** on the same generation (it re-parsed
  every bank head on every mesh/prompt/scope call).
- **the client**: parsed mesh payloads cached with ETag revalidation
  (05-stage-core.js) - always correct after a mapping change, never
  re-parsed twice; boot loads the asset + palettes + the seven meta reads
  as ONE parallel wave (45-boot.js, 39-textures-slots.js) and the prompt
  preview no longer blocks the first painted stage.

### 4. THE PERFORMANCE RECORDER (studio/perf.py, /api/perf, 116-perf-rec.js)

A toggleable flight recorder on the server: every /api/ response timed
(op, ms, bytes, status), 30s / 60s / 5 min windows or UNLIMITED
background capture, the browser's half (apiCall timings, stage rebuilds,
fps samples) joined on stop with its MACHINE FINGERPRINT (UA, cores,
deviceMemory, GPU string) - so two machines compare number for number.
Sessions persist in workspace/perf/ with per-op mean/p50/p95/max, the
slowest single calls, and a REPORT view. The PERFORMANCE panel opens
from the hardware card, the command palette, or /api/perf.

### 5. THE QOL (docs/UX_QOL_REVIEW.md - the full review, shipped in-bundle)

- **the command palette became a keyboard hub**: arrows/Enter/Home/End
  navigate and run, a RECENT tier (localStorage) sits above the list,
  and three missing doors joined (CHECK MY WORK, PERFORMANCE RECORDER,
  CONTROLS);
- **the changed-since-you-left shelf** (117-recents.js): this browser
  stamps its last visit; every asset touched since lists as a one-click
  chip above the tree - the reopen ritual and the post-automation
  review finally have a surface;
- **the honest shortcuts**: CTRL+S saves the working draft (the SOURCE
  editor when it holds one, else the workbench), H folds the hardware
  buffer, P opens the prompt palette, ? opens CONTROLS - the page that
  says "if it is written here, it is true" is true again;
- the whole-project review (the strengths, the seven verified
  weaknesses, the ranked backlog) is delivered as
  docs/UX_QOL_REVIEW.md.

### Verified

verify_v49_ai_eyes_perf.py (73 checks: the self-check shape and tests,
the eyes PNG, the five new ops incl. the fence and the repair stop, the
teaching probes, the cache + generation discipline, the recorder
round-trip, node checks, the mirrors, BUILD 2026.12.20-11) wired into
verify_all; verify_all 46/46 top-level with the full regression battery
(v35-v48) green; the UI exercised in a real browser (self-check card,
palette keyboard run, recents shelf, perf round-trip, all four
shortcuts) with screenshots in the round's evidence.

## 2026.12.20-10 — THE SIX COMPILER BUGS, THE FOUR RULES STATED

### The problem this version is about

The operator's audit of the batch3_weapons_fx V2 bank report: "FEEDBACK
FROM batch3_weapons_fx V2 BANK REPORT (6 syntax errors)" — six
compiler/validator bugs with reproduction lines, and four grammar rules
that were never stated anywhere an authoring AI could read them, so
every one of the six was authored in good faith against either a manual
that taught the wrong thing or an error that could not say what it
wanted.

### What was broken, with the receipts

1. **bez(...) torn apart by a comma** — `studio/vfx2.parse_curve` split
   stops on a bare `split(",")`, so `0:1.2@bez(0.16,1.0,0.3,1.0)` broke
   inside the bezier and reported `unknown ease 'bez(0.16'` — while
   `studio/fx2_eval.ease_fn` has SOLVED `bez(x1,y1,x2,y2)` since the
   first v2 build. The split is bracket-aware now, and the ease tail may
   carry brackets and spaces.
2. **Two disagreeing ease lists** — every error printed
   `EASE_NAMES[:8] + "..."`, which truncated away `smooth`, `step` and
   `bez(...)`, while the fix-hints below spoke `@out_back`/`@in`; and
   the vfx manual taught a `back_in_out` that has never existed (the
   in/out back is `in_out_back`). One canonical set — `_EASE_HELP` —
   now rides all four error sites, both manuals, the spec, and the
   client engine (which also gained the missing step/bounce/elastic/
   ease_* spellings and a real 24-step bez solve instead of a linear
   approximation).
3. **light color=track: refused** — the grammar summary has promised
   `color=#hex|track:<id>` since the first v2 manual, and the bank
   declared `slag_light_col`/`lumen_light_col` as valid tracks, yet
   `light color=track:...` died as "not a colour" while
   `intensity=track:` passed. The parser now honors it: a colour track
   resolves (a scalar track on a colour field is a LOUD warning, not
   mud), the JSON carries `color_track`, and the client engine samples
   `color_track` and `radius_track` per frame exactly like
   `intensity_track`. Wrapped `light` lines merge instead of wiping
   the line above.
4. **"line 0" and the curve-as-track-name** — `emit curve=(...)` was
   deferred to end-of-parse, reported at line 0, and the fix suggested
   `declare it: track (0:1.0@smooth,...) scalar`. An inline curve on
   emit is now refused AT PARSE TIME on its real line, saying emit
   takes a NAMED track (age= owns the normalized-age inline form);
   deferred references carry their source line; and the v1/v2 halves
   keep the ORIGINAL document's line count (blank-line padding), so
   every line in the report — v1 half included — is the author's line.
5. **kind=mesh=slag_chunk** — the chained-equals value rode whole, and
   the error printed only the kinds list the author had already
   matched. It is now rejected as chained '=' by name, with the real
   syntax (`render kind=mesh mesh=<id>`) in the error, the manual
   (which used to TEACH the chained form), and the spec; a `kind=mesh`
   with no `mesh=` warns (it has nothing to draw).
6. **The scorch that read light** — `reads_light_flags` ran the
   attack<40ms "flash and core land on the same frame" flag on a 2.4 s
   `slag_scorch_decal`: appearing instantly is what a burn mark does.
   Decals and ground-marks (render kind=decal, or an id saying
   decal/scorch/ground_mark) are exempt from the attack flag; the tail
   flag still applies.
7. **Early-frame sampling kept** — t=0.03/t=0.08 are pinned by a
   regression check (frame 1 captures the 75 ms muzzle flash alive).

### The four rules, stated where authors read them

`designbridge.prompt_vfx` / `prompt_sfx` / the model manual and
`docs/VFX_SFX_v2_SPEC.md` now say, in full: the canonical ease set and
the exact `kind=mesh mesh=<id>` form; the inline-curve vs named-track
matrix (which properties take normalized-age `curve=(...)`, which take
REAL-SECOND named tracks, which light fields take `track:`); the units
(seconds, metres, m/s, m/s², 16 voxels per metre — reach is metres, so
18 m in under a second means tune the speed, not the unit); and the
canonical weapon bindings `muzzle_tip` / `hl_fire` pinned across BOTH
the model and the VFX prompts so `showcase:` always binds.

## 2026.12.20-9 — THE DEAD CHIP, THE MISSING VOCAB, THE BLIND TEXTURE MAPPING

### The problem this version is about

Three of the operator's reports, verbatim: "theres like the vfx sfx
thing from the background and like half transparent and shit on the
left bottom side corner... idk what it is but why is it there and i
cant even use it." — "when i already select the types and shit on the
batch or like any input thing, it still doesnt give the specification
of the language for that type. for example im doing the visual
effect... IT SHOULD INCLUDE THE VOCAB FOR IT. SAME FOR OTHER TYPES." —
"WHY IS IT that the texture mapping from color to texture has no
visuals on the folder settings? it doesn't show the current parent
that is still applied in this and not overridden... the popup for the
update should be something on the ui itself not a separate one, and
there should be a button to update the texture manually... that
applies to the child assets and dirs."

### What was broken, with the receipts (measured before it was fixed)

1. **THE DEAD CHIP** — `ui/js/114-fx-showcase.js` painted the FX
   SHOWCASE HUD (glass pod, bottom-left) on EVERY screen: "no banks
   yet" with zero banks, a long dead sentence with no bank open — and
   its PLAY/NEXT buttons legally do nothing in exactly those states
   (the consent law requires an open bank). A control that exists
   only to be unusable.
2. **THE MISSING VOCAB** — `studio/prompts.py` cut "THE BRIEF" out of
   each grammar before it rode a batch prompt, but the cut ran to the
   next PURE-CAPS heading — and the vfx/sfx manuals title their
   sections in lowercase ("THE DOCUMENT - v1 statements and v2 blocks
   coexist in one bank"), so it ran on through CURVES AND RAMPS, THE
   KINDS and CRAFT RULES to OUTPUT CONTRACT: **6,525 characters of the
   vfx vocabulary and 2,927 of the sfx one deleted**; the batch
   prompt for a visual-effect bank carried a role paragraph and a
   shape budget, zero statements. The repair, edit and restyle
   builders were worse: they truncated AT THE BRIEF, so a bank repair
   round answered in invented syntax. And the batch never offered the
   types at all: `#bulk-track` and the per-item dropdown had no vfx,
   no sfx (the dropdown had no flora either), and the AUTO guesser
   had no bank words — "a visual effect" was taught the model grammar.
3. **THE BLIND TEXTURE MAPPING** — the settings page's texture mapping
   row read ONLY the exact scope's own bindings as text chips: the
   parent folder's bindings still in effect (per-key merge,
   `resolved_slot_bindings`) were invisible; the style lock and
   animation cards carried live canvases while the mapping carried
   text; the edit was a separate popup (`texbind-modal`); and the only
   apply path was a one-time auto-ask — no standing button.

### What this version does about it

- The chip exists only while it is usable: an open bank with its own
  rows. No banks, no bank open — no chip. The consent law is
  untouched; the dead HUD is gone.
- One cut, `_cut_brief()`: THE BRIEF heading and its block through to
  the first blank line, nothing else — in all four builders (create,
  repair, edit, restyle). Every kind's statement vocabulary rides
  every batch prompt, measured: the vfx section carries emit/spawn/
  age/render/curves, the sfx section carries cue/osc/layer/env.
- The batch speaks the bank types: `#bulk-track` and the per-item
  dropdown offer all seven kinds, the AUTO guesser recognises bank
  words (muzzle flash, particle effect, visual effects, sound bank,
  audio cue...), and a hand-picked track still wins over the guess.
- The settings page's texture mapping card: the EFFECTIVE map —
  every colour a child actually inherits, each tagged "set here" or
  "← FOLDER (still applies - not overridden)", the ladder mirroring
  the server's own merge; painted (colour swatch → texture preview
  thumbnail, the same previews the texture library renders); edited
  INLINE on the page (colour picker + hex + texture rows, no popup —
  the old modal stays for the sourcing-folder picker only); and the
  standing **UPDATE CHILD ASSETS & FOLDERS NOW** button: the
  folder-scoped `/api/slotmap/automap` — preview, confirm, write —
  narrowed to the scope's folder and everything under it.

Verified: checks/verify_v47_chip_vocab_texbind.py (53 checks, wired
into verify_all), plus the full board and the tailwind gate, green.

## 2026.12.20-8 — CONSENT ON THE STAGE + AN HONEST BATCH INPUT

### The problem this version is about

The operator's report, verbatim: "the visual effects would just CONSTANTLY
be on, switching through all of the vfx without my consent on all the
different models. It just doesn't stop." And the second: "the compiler
still doesn't detect that there are multiple assets where it only detects
one." And the third: an error center that drinks extension noise
("chrome is not defined") and turns a momentary NetworkError into
CHECKOUT FAILED.

### What was broken, with the receipts (reproduced before it was fixed)

1. **THE AUTOPLAY EPIDEMIC** — the (2026.12.19-6) showcase fired EVERY
   bank's every effect on EVERY asset type on a 1.5-5s timer, default ON
   (ui/js/114-fx-showcase.js). Consent did not exist: nothing was ever
   appointed, and nothing ever stopped.
2. **THE CLIENT SPLITTER** — ui/js/29-split.js still carried the old
   fence-only regex: one fence holding SIX documents counted as ONE, bare
   documents died the moment any fence matched, and the detect line
   printed one bare number.
3. **THE SYSTEM-FAULT NOISE** — every window.onerror reached the error
   center, browser extensions included; a momentary NetworkError became
   CHECKOUT FAILED / COMPILE ERROR with no retry; the PLAN IN PROGRESS
   toast fired on every page; NOTHING TO PLAY was a toast after the
   click instead of a disabled button before it; a refused mapping said
   "invalid" without naming what the JSON carried.

### What this version does about it

- Nothing fires by itself. Opening a bank previews ITS OWN first effect
  once; NEXT is one click one effect; the rotation is explicit,
  banks-only, and stops itself on any other asset; SFX NEVER plays by
  itself anywhere. An effect fires on the showcase of the model it was
  appointed to (showcase <model> socket=<socket> anim=<anim>), nowhere
  else.
- The client ports the server's typed split VERBATIM (parity proven in
  checks/verify_v46_consent_and_detect.py), and the detect line says the
  amount of each type plus a per-document plan: name, type, where it
  lands, and for banks the appointed showcase model/socket/anim.
- Extension faults from anonymous scripts never reach the error center;
  a momentary NetworkError retries quietly and lands; a 400 the server
  actually answered never retries; a dead server says so honestly after
  three tries; the boot toast is once per plan+cursor; the transport
  disables itself on an empty or filtered bank and the disabled button
  names why; a refused mapping names the keys and types it carried.
- The ledger stops pretending: pruned zip history is recorded
  (zip_pruned), the checker honors the ledger's declared root, BUILD_ID
  is rebuilt to 2026.12.20-8 (head == BUILD_ID == DB_BUILD again), and
  the commit log gains its missing 2026.12.20 entries.

Verified: checks/verify_v46_consent_and_detect.py (30 checks), the full
verify_all board, and the shared ledger checker, all green.

## 2026.12.20-7 — THE ASSET PIPELINE, WHOLE: the six failure areas of the strata_signature round, fixed and verified

### The problem this version is about

The operator's audit of the STRATA signature-weapons batch, in their own
framing: an LLM reply that defined 4 weapons + 2 banks ingested only 2
assets; the batch repair prompt said a FAIL revision "carries no error
lines"; the V2 Bank Report passed determinism and budget yet the
revision was marked FAIL with 98 errors; the report cut off mid-line at
effect #31; the armor palette was locked onto weapon VFX; and the
viewport showed an error instead of the effects.

### What was broken, with the receipts (reproduced on the REAL reply)

1. **THE EXTRACTOR** — `studio/dsl.py`: `prop`/`props` were accepted
   document keywords and the name regex did not know the word, so every
   `prop <weapon>` block was typed "prop" and NAMED "prop"; `<<<DESIGN
   ...>>>` wrappers were recovered with no error row anywhere.
2. **THE TOKENIZER** — `studio/vfx2.py:82 _KV_RE`: the value alternation
   only matched a parenthesized group when the value STARTED with `(`,
   so `size=curve=(0:0.4@back_out, 0.35:1.25@smooth, 1:0.0@ease_in)`
   truncated at the first space. One regex = 63 CURVE + 34 RAMP = 97 of
   the 98 errors. The 98th is real: lp_gloom_strip predicts peak 37
   against budget=36 (at-fire children count half).
3. **THE FIELD PARSER** — one clause per line: `field vortex axis=(1,0,0)
   strength=6.0 radius=0.6 attract at=spool_socket strength=5.0` kept
   ONE strength (the last, 5.0) and dropped the attract clause whole.
4. **THE REPAIR EXPORT** — `studio/prompts.py _error_lines` matched only
   the legacy `[ERROR]`/`FIX:` shapes; the v2 report prints
   `[SYNTAX] line N: ...` + `fix:`, so every v2 FAIL exported as "(the
   revision is marked FAIL but carries no error lines)".
5. **THE REPORT TRANSPORT** — `scopebatch.py` capped reports at 20000
   chars (mid-line cuts) and the filmstrip printed 9 lines per frame
   (35 KB for the real bank), blowing every paste cap at effect #31.
   The report also never said PASS or FAIL — so the row said FAIL(98)
   while the report read healthy.
6. **THE PALETTE SCOPE** — `style_lock_text` rendered ONE lock chain for
   every asset kind; a 12-colour Dam Keeper armor palette rode every
   STRATA/Weapons VFX repair prompt.
7. **THE VIEWPORT** — `/api/mesh` refused ANY failing bank outright
   (98 errors = "nothing to display"); the renderer drew SI-authored
   numbers (gravity 9.8, radius 0.6 m) at raw voxel scale (16x too
   small); every particle was the same radial glow; `sheet=`,
   `at=socket`, missing showcase models and unknown fired names were
   silent.

### What shipped

- **STRICT KEYWORDS + LOUD REFUSALS** (`dsl.py`, `intake.py`): the seven
  valid document keywords (model design texture structure flora
  soundbank vfxbank); `prop`/`props` blocks are recovered but REJECTED -
  an explicit receipt row (route "rejected", the exact fix text), never
  filed, never silent; every `<<<DESIGN>>>` occurrence gets a
  SENTINEL-DEPRECATED system row naming its line; the workbench compile
  door refuses multi-document pastes with the exact document list and
  points at INTAKE (the "compiled into one thing" complaint).
- **THE PARENTHESIS-AWARE LEXER** (`vfx2.py`): ordered flat token stream
  - values keep internal spaces, chained `dir=cone=55` rides whole,
  quotes honoured, duplicates preserved. Multi-clause field lines walk
  clause by clause (vortex.strength 6.0 AND attract.strength 5.0 stay
  distinct; a duplicate key INSIDE one clause is a loud DUP error).
- **THE TWO-PASS LINKER** (`vfx2.py _link_fires`): fires resolve against
  the bank's complete name set regardless of declaration order; a name
  missing from THIS bank is a NAMED FIRE-TARGET warning (cross-bank
  fires are legal - the client resolves across the workspace registry).
- **STRUCTURED DIAGNOSTICS EVERYWHERE** (`compile.py`, `prompts.py`,
  `http_api.py`, `99-error-center.js`): every commit persists
  `params.diagnostics = {system:[], syntax:[]}` of exact
  {line, code, message, fix} rows; a FAIL revision with error_count>0
  and an empty list is impossible by construction (a DIAG-MISSING stub
  names the studio bug); the repair prompt reads the structured rows
  first and the export cap rose 10 -> 240 lines; `/api/lint` now speaks
  both diagnostic shapes so a bank draft lints as loudly as a model.
- **REPORT = STATUS** (`vfx2.py v2_report`, `scopebatch.py`,
  `fx2_eval.py`): the report states its verdict first (same rows the
  status counted), carries the error sections, prints `example=`, joins
  every filmstrip frame to ONE line (35 KB -> 27.6 KB, all 34 effects
  print, no caps anywhere), and samples frames at t=0.03/0.08 first so a
  75 ms muzzle flash is captured alive, reach in metres.
- **SCOPED PALETTES** (`palette.py`, `artdir.py`, `prompts.py`): palette
  sections are KIND-scoped (geometry by default, emissive banks OUT
  unless `palette applies to: vfx` or a `VFX PALETTE:` section;
  `palette off for:` opts out) and FOLDER-scoped (innermost palette
  replaces, rules still layer) - the armor palette no longer bleeds onto
  weapon VFX.
- **THE VIEWPORT CONTRACT** (`exports.py`, `113-fx2-engine.js`,
  `05-stage-core.js`, `114-fx-showcase.js`): a FAILING bank still ships
  a PARTIAL payload (parsed effects render, `compileErrors` named);
  `schema: strata.vfx.payload/2` markers + a runtime schema check that
  prints the exact missing key path; missing showcase models, attractor
  sockets, fired names and flipbook sheets are NAMED warnings in the
  error center with safe fallbacks (origin pins, procedural smoke);
  clicking a bank fires its first effect immediately.
- **THE PROPER VFX RENDERER** (`113-fx2-engine.js`): one procedural
  1024px atlas - starburst muzzle flares, noise-textured smoke and steam
  puffs, hot embers, spark streaks, shock rings, faceted shards, bolt
  cores, plus TWO REAL 16-frame flipbooks (steam_puff_4x4,
  smoke_column_4x4); per-particle cell + in-shader rotation (spinning
  shards); an instanced 3D debris pool (tumbling low-poly chunks for
  kind=mesh / heavy oriented debris); the unit law 16 stage units per
  metre applied to every SI number (sizes, speeds, forces, lights);
  attractors pin to NAMED sockets through the showcase host.
- **THE GLOBAL MUTE** (`52-vfx.js`, `index.html`, `45-boot.js`): one
  master gain node in StudioAudio; every v1 voice, every v2 cue bus and
  every blip routes through it; `#vfx-mute-btn` in the dock, persisted
  like every toggle; the v2 cue path no longer bypasses the SFX gate.
- **PERSISTENT TABS** (`73-windows.js`, `uistate.py`, `http_api.py`): the
  tab strip, window positions and per-window state snapshots (scroll
  positions, the plan runner's text) live in `ui_state.json` in the
  WORKSPACE through `/api/ui/state` - they survive reloads AND version
  changes (the build-stamp reset no longer wipes the layout), with
  localStorage as the fast mirror; restore lands each window where it
  was.
- **PROMPT LANGUAGE FENCES** (`prompts.py build_batch_prompt`): per-kind
  style locks and shape budgets under each grammar heading; the clips
  block is scoped "FOR THE MODEL ASSETS ONLY"; a LANGUAGE FENCE clause
  in the output contract (one grammar per fence, never two).

### Proof

`checks/verify_v45_pipeline.py` (82 checks, all on the real reply):
extractor (6/6 typed blocks, 4 weapons register as models end-to-end,
prop+sentinel loud), parser (98 -> 1 errors, distinct clause strengths,
both-order fires, sfx arrows), diagnostics (structured rows on the
commit, repair prompt carries every line, FAIL+empty impossible), palette
(kind + folder scoping, opt-in/out markers), report (status line,
post-#31 effects print, early filmstrip, 27.6 KB), client contract
(schema keys, partial payload, named missing deps, units, ui-state
round-trip). Regressions: v44 80/80, v38 63/63, v36 65/65, v37 54/54,
split-blocks 0 failures, prompt ops, geometry policy,
`patch_tailwind_fallback.py --check` clean, `verify_all.py` 42/43 (the
one failure is v43's PRE-EXISTING historical-evidence rows - the 19-6
download/ dirs are not in this sandbox; nothing this round touched).

Evidence: `download/round_2026_12_20_7_pipeline/`.

## 2026.12.19-6 — THE FX ARE THE DISPLAY: v2 banks render and sound, the sculpture is retired, the stage shows everything always

### The problem this version is about

The operator's audit of the v2 FX round, verbatim in spirit: "WHATS THE
FUCK IS THAT FX? WHERES THE PROPER REVAMP FOR IT? why is it still not
showing the visual effects at all and just shows that stupid circle
pyramid shit? why is it only showing on the preview display? wheres the
fix for the sound effect? wheres the proper feature for the visual
effect so that the AI has full customization? it should always show no
matter what model or type of model that I am in - it should show all the
VFX and all the SFX, and the preview the same as when I am on the sfx or
vfx item type."

Four structural bugs, all confirmed in the live tree before this round:

| # | Bug | What the operator saw |
|---|-----|----------------------|
| 1 | `mesh_json` exposed only `doc.fx`/`doc.sfx` — the v2 halves (`doc.effects`/`doc.cues`) never left the server | A pure-v2 bank arrived as `effects: []` / `cues: []`: the bank tab was empty, the stage fell back to the decorative emitter sculpture. The AI's full-customization grammar compiled and measured - and then turned into a floating torus. |
| 2 | No v2 renderer existed client-side: `spawnFx` knows 11 v1 kinds, nothing of emit/spawn/age/field/render/light | Even where a spec existed, nothing could draw it. |
| 3 | Effects fired ONLY on button clicks (STAGE / PLAY ALL / clip events) | "Only showing on the preview display" - the stage itself never showed anything, on any asset type. |
| 4 | Same silent-empty class on the sound side | A pure-v2 soundbank (cue/layer/osc/env/filter/lfo) read as silent - "wheres the fix for the sound effect". |

### What changed

**THE SERIALIZATION (`studio/vfx2.py`)** — `spec_json()` / `cue_json()`
turn a parsed v2 spec/cue into a JSON-safe dict: emits (shape +
parameter, rate window, bursts, life/speed ranges, baked rate tracks),
spawn ranges + dir modes, age curves incl. color ramps, fields
(gravity/wind/drag/turbulence/vortex/attract/collide/buoyancy), render
kind/blend/flipbook, light (color/intensity-or-track/radius/flicker),
at_fires/on_fires; cues carry layers (osc or noise colour, AHDSR env,
filter, LFO, pan/spread, unison/detune), mods, at-actions, variance,
bus/duck. `effect_seconds()` / `cue_seconds()` give honest durations for
scheduling.

**THE PAYLOAD (`studio/storage/exports.py`, `studio/storage/library.py`)**
— a vfx bank's `effects` list now carries BOTH generations per row:
`gen:'v2'` rows with the full `spec`, `gen:'v1'` rows with the resolved
def exactly as before (shape unchanged for v1 consumers). Same for sfx
`cues`. A model's mesh payload merges `fx2`/`sfx2` (name -> spec) from
every workspace bank, and the v2 names ALSO register in the v1 library
index (a stub def marked `v2: true`), so a model event's
`fx=maul_ground_impact` resolves at compile time instead of erroring -
and the viewport renders the REAL recipe, because the client checks fx2
first.

**THE V2 ENGINE (`ui/js/113-fx2-engine.js`, new)** — `FX2` renders every
effect statement: emit shapes (point/sphere/ring/box/cone), rate windows
with track-scaled curves, bursts, spawn ranges (speed/size/life/spin/
alpha0, dir=cone/sphere/axis/vec), age curves (size/alpha/color/spin/
drag/gravityScale/emissive), every field incl. ground collide with
bounce/friction/kill, render kinds (billboard/oriented/velocity/mesh/
flipbook/fog/decal/distortion/light as sprites; ribbon/beam/bolt as real
THREE.Line trails), blend modes (additive + alpha pools), `light` as a
pooled real THREE.PointLight with flicker and intensity tracks, `at fire`
children and `on birth|death|collide fire` reactions (cross-bank, via
the showcase registry), loop/dur/seed with a seeded RNG. `FX2Cue`
synthesises v2 cues through the shared StudioAudio context: per-layer
oscillators and coloured noise, exponential AHDSR, biquad filters with
env sweeps (mod env_* -> cutoff rides the same door), LFOs, stereo pan /
unison spread, variance jitter, buses with duckOther, at-action fires.
Stated approximations (sample layers -> filtered noise; ease names on
baked tracks -> linear segments) are labelled in the source, and the
compile report remains the measurement authority.

**THE STAGE SHOWCASE (`ui/js/114-fx-showcase.js`, new)** — the operator's
"always, everywhere" directive as code: EVERY vfx bank's effects fire on
the stage in rotation (the open bank's first), one soundbank cue per
fire, on EVERY asset type - model, texture, structure, flora, prop,
bank: same showcase, same preview. Positions orbit whatever is on stage
(the model's own radius; a bank keeps them close to the pad). A HUD chip
bottom-left names the firing effect with counts and carries pause/next;
the state persists as `fxShowcaseOn` (default ON); the stage's FX/SFX
toggles still gate it. Sibling payloads are fetched through the same
`/api/mesh` door the stage uses, cached by commit id - a re-compile
moves the head to a new id, so the cache refreshes itself.

**THE STAND-IN IS RETIRED (`ui/js/05-stage-core.js`)** — `buildVfxEmitter`
is no longer a floating torus + icosahedron "pretending to be an
emitter": it is a small anchor pad (disc + pulse ring + bobbing mark)
that flares through `__fxPulse` when effects actually fire on it. The
effects themselves are the display. The sound bank keeps its waveform
totem (it is an honest level meter), and both kinds get the showcase.

**ONE TOGGLE, BOTH ENGINES (`ui/js/52-vfx.js`)** — the stage FX button
gates the v1 recipes AND FX2 behind the same click; `clearStage` clears
both; `fireEvent` resolves a named fx through `fx2` FIRST (so a model
event fires the real v2 recipe), `playSfx` resolves through `sfx2` first.
The bank tab (`102`) rows carry `spec`/`gen` and every fire door (STAGE,
PLAY ALL, transport, the manifest cards) routes v2 rows through
FX2/FX2Cue; the mini previews (`84`) preview FROM the spec
(`_vpDefFromSpec` translates the recipe to the toy's def shape); the
card's STAGE button fires the spec at the camera's look point.

### Proof

- `checks/verify_v44_fx_render.py` (new, 80 checks, all pass):
  serialization of every statement (incl. baked tracks and light
  flicker), the payload exposure on a real workspace (a pure-v2 bank
  lists its effects/cues with specs - the pre-fix build shipped 0), the
  model fx2/sfx2 merge, the v1 paths unchanged, the retired sculpture,
  the engine/showcase wiring, node --check on every touched module.
- Regressions: verify_v38 (63/63), verify_v36 (65/65 - the bank display
  checks still pass; the anchor pad keeps the `buildVfxEmitter` name and
  the `__fxPulse` flare), verify_v37 (54/54), verify_prompt_ops,
  test_geometry_policy, test_split_typed_blocks - all green.
- BROWSER SELF-TEST (driven, not asserted): a fresh workspace with a v2
  vfxbank (3 effects: a looping forge spawner, a three-beat impact with
  light + scheduled ring, an oriented shock ring), a v2 soundbank (2
  cues) and a model firing both by name. Verified in a real browser:
  the showcase collects 3 fx + 2 sfx and fires on boot; the bank stage
  shows the PAD with effects landing on it (84 live particles, the
  impact's dynamic light washing the floor - 239k warm pixels in the
  viewport region); switching to the model keeps the showcase firing
  around it AND the model's own event door fires the v2 recipe (170
  particles through fx2); the bank tab lists all 3 v2 cards with mini
  previews and clicking one fires through FX2 (16 -> 44 live); the v2
  cue synth plays without errors and the audio context runs; zero page
  errors. A vision-model read of the capture confirms visible glowing
  amber sparks falling toward the pad with floor glow - the effect, not
  a placeholder.

## 2026.12.19-5 — TYPED MULTI-BLOCK SPLITTING: no more dropped models, no more stripped v2 bank lines

### The problem this version is about

The operator's audit of the parsing/splitting agent, on a reply holding
4 `model` definitions + 1 `vfxbank` + 1 `soundbank`:

1. WRONG SPLIT & MISCLASSIFICATION. The legacy splitter returned early
   on the fence pass (fixed for the sentinel case in 19-4), but a fence
   holding TWO documents still filed ONE, a bare (unfenced) bank was
   carved by a whitelist that knew no v2 word at all, and everything
   arrived in one generic channel where a vfxbank was labelled "first
   model" and a soundbank "SECOND MODEL".
2. SILENT LINE STRIPPING INSIDE BLOCKS. The intake cleaner ran a line
   whitelist over every document. Inside the recovered banks,
   `vfxbank/showcase/#/light/key/note` and `soundbank/showcase/#/
   layer/key/note` survived (they were already on the list) while
   `effect/emit/spawn/age/field/render/at/track` and
   `cue/osc/filter/env/lfo/mod/track` were silently DELETED - the bank
   reached the compiler as a skeleton with orphaned light/layer/key
   children and blank gaps where the v2 statements were. A v2 bank
   round-tripped 20 lines in, 9 lines out, and PASSed anyway (rule 19:
   silent approximation is a bug).

### What changed (`studio/dsl.py`, `studio/storage/intake.py`)

- `split_typed_blocks(text) -> (blocks, system_diags)` is the new core.
  Every recovered span (fence closed or not, sentinel, marker) AND the
  remaining bare text are cut on top-level declarations, so N documents
  in one fence become N documents - each block carrying its own `type`
  (model | vfxbank | soundbank | texture | structure | flora | prop |
  sfx | vfx | slotmap), its declared `id`, its verbatim `body`, its
  `start` line and its `how` (fence/sentinel/marker/bare), in paste
  order. `split_documents_audited()` is a thin wrapper returning the
  bodies exactly as before; `split_documents()` unchanged.
- BLOCK BOUNDARIES FOLLOW THE GRAMMAR: a block continues across indented
  children, blank lines and `#` comments, and ends at the next top-level
  declaration or at column-0 prose (two lines of it; one rides as grace
  so a wrapped v3 statement survives). `sfx`/`fx`/`vfx` only OPEN a bank
  when nothing is open - inside a model they are statements, so the old
  bare path no longer splits a model at its own `sfx` line and files the
  fragment as a second document.
- BANK BODIES ARE VERBATIM: `clean_dsl_text()` returns a vfx/sfx document
  UNCHANGED - nothing is ever dropped. Boundaries come from the splitter;
  the bank parsers (studio.vfx2) reject an unknown statement loudly with
  its line number. No whitelist can know next year's keywords.
- `_carve_bare_source()` (the fenceless single-document door behind
  `strip_sentinels`) is kind-aware: once the declaration names a bank,
  the v2 statements are statements, not prose, and an indented line is a
  child in every STRATA grammar, so it never ends the block.
- INTAKE RECEIPTS ARE TYPED: `intake_documents()` files from the typed
  blocks and every receipt row now carries `blockType` - the document's
  own declaration - so nothing downstream ever labels a bank a model.
  `cleanedLines` is 0 for banks by construction.

### Proof (checks/test_split_typed_blocks.py - new, 5 cases, all pass)

1. The operator's exact failure shape (4 sentinel models + fenced
   vfxbank + fenced soundbank, markdown headings and prose between):
   6 typed blocks in order, zero dropped lines, banks clean at 0 dropped,
   SPLIT-DROP names what the legacy build would have lost, all 6 compile
   PASS, `array count=` survives into the parsed geometry (5 boxes).
2. One fence holding model + vfxbank + soundbank: 3 typed blocks.
3. Mixed fenced + unfenced: the bare v2 bank arrives by the bare path
   with every v2 statement head present and compiles PASS.
4. Full v2 round-trip: vfxbank (effect/emit/spawn/age/field/render/light/
   at/track/key) and soundbank (cue/layer/osc/filter/env/lfo/mod/track/
   key) 100% line preservation, no orphaned children, still PASS.
5. A model's own top-level sfx/fx lines never split the model.

End-to-end through the real intake and the live HTTP door (`/api/intake`
on the operator's uploaded reply): 6/6 filed, banks verbatim (21/21 and
16/16 lines), blockType vfx/sfx/model on every row, all PASS. The
uploaded `failtocompileresutl1modelonly.txt` - the file that "fails to
compile" - now splits 4 models + vfxbank + soundbank and every document
compiles clean. Regression suites: verify_v38 (63/63), verify_v36 (65),
verify_v37 (54), verify_prompt_ops, test_geometry_policy,
verify_filing_options against a live server - all pass.

### In flight (landed inert, wired next round)

`studio/readops.py` (the shared read contract: view/fields/limit/offset/
next/max_chars + the hard task_scope fence) and `studio/strict.py` (the
strict audit: socket-space, ground y<0, track-mismatch, name-drift,
failing-bank references, empty-body, clip vocabulary) are in the tree as
standalone modules. Nothing imports them yet; the plan.v2 upgrade round
wires them into the runbook, the validator and the prompt builders.


## 2026.12.19-4 — the VFX/SFX v2 grammar, the parsing system that stops dropping documents, and the error classes split

### The problem this version is about

Three operator directives, all answered in code:

1. "that fails to compile - there is something wrong with either the
   prompt or the parsing system." A real six-document reply (four
   <<<DESIGN>>>-wrapped weapons + a vfxbank fence + a soundbank fence
   whose closer never came) filed ONE asset. The splitter returned early
   on fenced blocks and silently dropped every sentinel-wrapped document;
   an unclosed final fence deleted its own block. Both are structural,
   and both are fixed by span-based recovery (fences closed or not,
   sentinels per block, markers, slotmap JSON, bare declarations - all
   recovered in ONE pass, merged by position).
2. "WHY HAVE YOU NOT SPLIT THE ERRORS PROPERLY? THE ERRORS OF THE SYSTEM
   AND THE ERRORS OF THE MODEL SYNTAX STUFF SHOULD BE SEPARATED." There
   was one error channel, and the studio's own failures were either
   invisible (dropped documents) or dressed as document errors. There are
   now two channels everywhere: SYSTEM (the studio's handling - the
   splitter's drops, unclosed fences, compiler crashes) and SYNTAX (the
   document's grammar). `studio/errors.py` owns the contract;
   `CompileResult` carries both lists; the reports print both sections;
   the intake response carries `systemDiagnostics`; a compiler crash is a
   system FAIL, never "[ERROR] input:" again. (The prop track's Diag
   objects crashed the first split - `errors.py` now maps every diag
   shape to channel rows.)
3. "ALSO IMPLEMENT ALL THESE FX STUFF, plan these stuff further and like
   what professionals do." `strata.vfx.v2` / `strata.sfx.v2` are real:
   `studio/vfx2.py` (the grammar: effect/cue blocks, emit/spawn/age/
   field/render/light/at/on, tracks with the full ease vocabulary incl.
   bez(), distributions a..b everywhere, flipbook + light renderers,
   sub-emitter causality) and `studio/fx2_eval.py` (the reference
   evaluator: baked Track sampling, xorshift64* per effect, exactly-once
   bursts - the clip-event rule; static prediction: predictedPeak vs
   budget= is a compile ERROR, the kit-buffer lesson applied at the only
   gate that can refuse; three-beat envelope with reads-light flags;
   deterministic filmstrips verified by running the strip twice; audio:
   voice caps, LUFS-ish loudness, spectral centroid, clipping, layer
   offsets). The v1 statements coexist in the SAME bank and still parse
   through the UNTOUCHED v1 parsers - v1 banks compile identically.
   The reference manuals (designbridge.prompt_vfx/prompt_sfx) are the v2
   manuals now: what the prompt teaches is exactly what the parser
   accepts, which is the whole complaint.

### The scope feature (the operator's directive, verbatim in intent)

"A scope feature which allows us to make so that the automation system
of an AI is limited and should be only specific to a folder that is
selected - all the telemetry and stuff should only be from the folder
selected and not the entire project." A plan may declare a top-level
`scopeFolder`; reads that scan (find/query/validate/size/errors/
snapshot) inherit the folder; writes naming anything outside it are
REFUSED in preview AND apply, with a scope row the AI can read; the
report carries the stamp (folder + visible/total counts); the Plan
Studio has a folder-scope picker that OVERRIDES the plan's own
declaration (the fence belongs to the operator), and the runner shows a
SCOPE chip. Unscoped plans behave exactly as before.

### The display modes (the window management directive)

`ui/js/112-display-modes.js`: one registry, every door. Per-track modes
(stage 3d, silhouette, skeleton, wireframe, flat/shape, sheet/blueprint,
totem/on-host/transport/filmstrip for the banks), which is default,
where each lives (stage/card/window), remembered per (asset, surface);
window headers gain a MODE pill that cycles the legal modes for that
track in a window. No door invents a private list any more.

### Evidence

`download/round_v2_fx/` - the repro (before), the gates (after), the
intake run, and GATE_REPORT_V2.md. The full check suite passes:
verify_all 42/42, v36 65/65, v38 63/63, v39 91/91, prompt_ops ALL,
filing ALL, v31 20/20, v32 40/40, v33 55/55, v35 80/80, v37 54/54.

## 2026.12.19-2 — the block-form tree correction: the four XL titans become STRUCTURES, the 18-6 closeout debts are paid, and the shared ledger exists

### The problem this version is about

Two things were unacceptable. First, the trees: the four XL titans had been
authored as FLORA documents — swept-tube meshes on the wrong track for the
landmark tier ("the quality of it with the nonsense concept doesn't work"),
one of them colliding by name with a shipped structure landmark. Second,
the books: the 2026.12.18-6 closeout claimed ten UI items done when four of
them (G profiler, I palette, E bank aggregation, K shared ledger) had never
existed in the tree, two (A error feeds, D audio state) were half done, and
nothing since 18-2 had been committed. This round fixes the trees properly,
pays the debts, and starts the shared ledger so a claim and a file can never
drift apart silently again.

### The block-form tree correction (the operator's directive, executed)

* **TASK 0 FIRST — the collision, answered with loader citations before a
  single cell was authored.** The engine reads NEITHER `.structure.json`
  nor the flora export at render time: `/api/mesh` recompiles the head
  commit's stored source (`studio/storage/exports.py:815-896`), and the
  track comes from the source's first line (`studio/dsl.py:445-451`), never
  from the name. The only exact both-track collision in the bundle was
  `tree_conduit_strangler_xl` (the 18-3 structure landmark vs the 19-1
  flora titan, same seed). Resolution, recommended and executed: the four
  titans are re-authored as STRUCTURES under their canonical names; the
  flora XL versions are RETIRED (`RETIREMENT_NOTICE.md` in the 19-1 folder)
  and must not be pasted under landmark names again.
* **THE ROUTING LAW IS PUBLISHED** (`docs/TREE_TRACK_ROUTING.md` +
  `ledger/contracts/track-routing.md`): tree `_s` → model track (boxes,
  6-14), tree `_m/_l/_xl` → STRUCTURE (block cells), ground `_2/_3` →
  model, the four engine FLORA_MESH species (variants 44..47) → flora ONLY
  under the hard 400-triangle / 15,600-float cap. Anything with a trunk
  that is not `_s` is a STRUCTURE. No exceptions.
* **FOUR BLOCK-FORM TITANS, ALL 0 ERRORS** (authoring:
  `scripts/titans_blockform_2026_12_19_2.py`; artifacts:
  `download/round_2026_12_19_2_titans_blockform/`). Every force identity
  survived, expressed as COUNTABLE CELL OFFSETS instead of tube curvature:
  S1 sluice cedar (24×28×24, 772 cells) — a wind-bent 2×2 cube column with
  three countable jogs, stair/slope buttress flare, a natural_column knee
  ring, four donut plates stepping up a central leader (17→13→11→7→3), a
  storm-snagged mag-rail plate, and the game registry's own material
  bindings (buttress_cedar_log / cedar_canopy_plate / bramble_vine /
  mag_rail_plate). S2 abyssal mangrove (28×26×28, 1,074 cells) — six stilt
  arches of cube jog runs over declared open water (`waterline=8`,
  waterlogged rootbark that sinks honestly, `current=(1,0) strength=1.2`
  with drag safety 95), a 20° stepped bole, a 3-layer tide dome with a
  3-cell-deep +X chute gap, a -X hero lobe, kelp-cube veil with biolum
  tips. S3 conduit strangler (26×30×26, 1,571 cells) — a RING of eight 1×1
  columns plus four glowing sap conduits around THE HOLLOW COURT (a zone,
  kind=interior — the void is a room, not a gap), the snapped deadwood
  host with a glowing heart, five over-doming bands (17→15→9→7→5) with
  deadwood rim ledges. S4 rift helix banyan (31×31×31, 2,179 cells) — a
  spiral bole of rotating cell offsets (8 jogs, two turns — a helix of
  blocks, not a helix tube), three staggered rings of descending aerial
  roots on natural_column feet, a 19-wide ember dome, a long-arm hero lobe
  with glowing tips. AUTHORED BUT NOT WIRED per the DEFER ruling — the rift
  family stays Post-1.0 gated.
* **THE BLOCK-TREE LANGUAGE, LEARNED BY PROBE.** `stairs` RUNS FLOAT (the
  interpolator's diagonal steps never share a face — measured, not
  guessed); `column` cells never touch sideways; quarter-plate rims don't
  stack vertically. So: every stepped run is a CUBE JOG chain (out 1, up
  1), crowns hang on cube leaders as donut plates or stack as touching
  2-thick bands, and the seams that remain (plate rims, pillar profiles)
  are deliberate, reported as-is.
* **THE SILHOUETTE GATE WAS TAKEN SERIOUSLY.** A compiler PASS does not
  satisfy it, so: flat orthographic cell projections (literal block grids)
  for front/side/top, a vision-model read (all four countable; S2's jogs
  live in the side view because its lean runs along X — stated, not
  hidden), and objective metrics — terrace widths 17/13/11/7/3,
  15/16/9, 17/15/9/7/5, 19/17/13/9/5; trunk jogs 3/3/8; crown mass bias
  69.7% / 63.5% / 61.3% / 61.9% vs the trunk-base axis — all inside the
  55-70% contract band. `silhouette_metrics.json` carries the numbers.
* **THE DECLARED FLOATS BECAME PROPS** (`float_props/`): spore mote wisp
  (S1), conduit shard (S3), rift lamp (S4) — model-track boxmodel props,
  4-6 boxes each, all PASS, because the structure track cannot carry
  drifting content.
* **MESH FLORA BUDGET, ANSWERED HONESTLY**: variants 44..47 are
  engine-side (no mesh data exists in this bundle — stated, not guessed);
  the duskcap's reported 3,146 tris is 7.9× over the cap; florabridge
  cannot emit boxes (its whole vocabulary is tube()+blob(), one canopy
  lobe alone is 192 tris — half the cap), so every over-cap species
  converts to a boxmodel prop (~96 tris) or a block structure. The
  measurement harness ships with this round.
* **BYTE-COMPAT HOLDS**: zero compiler changes this round (structurebridge,
  designbridge, payload untouched), and all ten shipped 18-3 structure
  exports recompile sha256-identical with today's tree. The one intended
  head change (the S3 titan superseding the 18-3 landmark at 26×30×26) is
  listed in the gate report per the DB-T6 rule; the shipped files are
  untouched on disk.

### The 18-6 closeout debts, paid

The audit (this round, in the ledger): B/F/H/C were real; A and D were
half-done; **G, I, E, K never existed**. All fixed now:

* **G — the profiler works on Firefox/Zen**: `navigator.storage.estimate()`
  storage card (usage/quota/fill bar), freezes derived from frame deltas
  (over max(250ms, 3× rolling median)) when `PerformanceObserver` is
  missing, the heap card folds away instead of painting a dead "n/a", and
  the meters start at page load so the stutter that prompted the trip is
  already in the log.
* **D — honest audio state**: a real audio-state chip on the stage bar
  (running / suspended / blocked / unavailable, live on `statechange`),
  click-to-resume, and the three former silent catches now surface through
  the error center (throttled) instead of swallowing failures.
* **I — Ctrl+K gets fuzzy and gets combos**: tiered lenient matching
  (exact > prefix > word-boundary > subsequence with a consecutive-run
  bonus; "opn ass" now finds "Open asset"), and one palette entry per
  saved animation combo of the open asset, played through the same code
  path as the combo card's play button.
* **A — the error feeds really run newest-first now** (both MODEL and
  SYSTEM, every view, including the scoped sections and COPY ALL; the
  store keeps arrival order for eviction, the paint sorts).
* **E — the bank tab aggregates ALL banks of the kind**: sibling banks are
  fetched once (cached by commit id), merged into one cue list with
  per-cue provenance chips, the pills filter by BANK (open bank first),
  ALL covers the whole union, and unreadable banks are named in an honest
  notice line instead of vanishing.
* **K — THE SHARED LEDGER EXISTS** (`ledger/`): `ledger.json` (the
  round-by-round claim ledger, including 18-6 recorded as
  `claimed-never-shipped`), `contracts/` (zip-always, track-routing,
  byte-compat — the standing orders, verbatim), `messages/` (the
  directives), `evidence/` (an index over `download/`), and
  `checker.py`, wired into the checks suite as `verify_v43_shared_ledger`
  (20 assertions, PASS).

### Standing order, recorded

**Every delivery from here on outputs THE ZIP OF THE PROJECT**
(`strata_designbridge_<stamp>.zip` in `download/`), not an archive or any
other format, unless explicitly asked otherwise. It is contract #1 in the
ledger (`ledger/contracts/zip-always.md`).

## 2026.12.19-1 — the nature round: flora is a first-class citizen of the batch pipeline, the compiler stops lying, and the four XL titans compile

### The problem this version is about

The operator ran a batch repair over four FLORA (tree) assets and every
one of them came back corrupted: routed through the MODEL grammar, stored
under `untitled_flora_*` names with a stray bare `flora` line, their
CURRENT SOURCE stripped of every property line (radius, on=, at=,
direction=, whole shelf/needles/frond blocks gone), their 40/30/28/19
error counts carried with NO error lines, and an armour style lock
("S1 Dam Keeper — use no colour outside this list") stamped onto nature
assets from other folders. The round's verdict: the pipeline and the
manual, not the author, owned most of the failure — and the flora
feature itself needed research and development to actually work at XL
scale.

### What was built

* **THE INTAKE CLEANER STOPPED EATING FLORA (bug 3, fixed first).**
  `clean_dsl_text` was a word whitelist that kept nine flora words and
  silently dropped every indented property line plus the whole
  shelf/needles/frond blocks — and the stripped document was what got
  STORED. The cleaner is now track- and indentation-aware: for a flora
  document, every indented line under a part is params (florabridge's own
  rule) and survives; `shelf`/`needles`/`frond` join the statement list;
  every intake result row now carries its OWN dropped-line count (rule 19
  loudness), not one aggregate number per paste.
* **NAMES AND FENCES (bug 2).** A bare ```flora fence tag is no longer
  mistaken for a document declaration (no more stray `flora` line above
  the header), and `document_name()` skips bare track keywords instead of
  returning empty — so pasted trees file under their declared names, not
  `untitled_flora_<hash>`, and repair replies land as new VERSIONS of the
  same asset instead of new assets. Mirrored in `25-intake.js`.
* **FLORA IS A FIRST-CLASS BATCH CITIZEN (bug 1).** The batch repair
  classified every AUTO asset as `model` and injected the box/bone MODEL
  grammar into flora repair prompts. All four batch builders
  (build_batch / fixbatch / editbatch / restyle) now derive the kind from
  the document source, inject THE FLORA GRAMMAR (on the plant base the
  single-asset door already used — the CAD prop base is explicitly
  refused for flora), and the dispatcher text names every legal first
  keyword: model/design/texture/structure/flora/soundbank/vfxbank.
* **ERROR LINES THAT EXIST (bug 4).** florabridge's report now emits the
  studio's `[ERROR] line N: …` / `FIX: …` shape for syntax errors and
  `[ERROR] …` for geometry errors, so a FAILing flora revision carries
  its real diagnostics into the repair prompt instead of "(the revision
  is marked FAIL but carries no error lines)".
* **STYLE LOCKS ARE SCOPED PER ASSET (bug 5).** The batch builders
  resolved ONE lock chain from the first scope folder and stamped it
  "applies to every asset in this project" — armour art direction bled
  onto nature trees. Locks now resolve per asset against its OWN folder
  chain, printed per run of identical assets (a one-folder round is
  byte-identical to before).
* **THE COMPILER STOPS LYING (florabridge hardening).** Four silent
  approximations are gone: unquoted `color=#hex` was eaten by the `#`
  comment stripper and every material silently fell back to default brown
  (`=#` now opens a colour value — the fix that makes every existing
  example correct); `at=`/`at2=` mismatches were silently ignored (canopy
  anchors with `at2=`, everything else with `at=` — the wrong spelling
  now warns); `float at=(x,y,z)` was silently ignored (now positions the
  float, as the reference always claimed); a malformed `size=`/`seed=` or
  a tuple on a float header crashed with a traceback (now loud syntax
  errors with fixes). Plus one pre-existing crash fixed in
  `compile_and_save`: a compiler EXCEPTION unfiled the failing revision
  entirely (`result` was never bound) — a failed revision is information.
* **THE MANUAL TELLS THE TRUTH.** FLORA_SYNTAX_REFERENCE.md now documents
  the anchor spelling (`at2=` on canopy, `at=` everywhere else), the
  quoted-hex law, the exact sub-part parameters per kind, THE GAP RULE
  (the XL caps that actually bite: branch length <~ 20·radius·taper+13,
  low-anchored or flare roots, vines on thin limbs only, fronds <= 12,
  trunk steps scale with path length), and the FAT-TRUNK reality: moss
  rings, shelves and vines stop connecting on trunks fatter than ~5 px —
  grow bark features as a canopy whose first lobe is a toucher at
  (0,0,0), guaranteed by a shared point. A complete WORKED EXAMPLE
  (every part type, compiled PASS/PASS before it was pasted) rides the
  reference; the prompt-side FLORA_GRAMMAR teaches the same truths.
* **THE FOUR XL TITANS (the previous request, completed).** Four
  stratum-themed titan trees, authored through the playbook, each with
  its ten-point plan in the note lines, each verified syntax PASS +
  geometry PASS by the real compiler with previews and exports:
  `tree_sluice_cedar_xl` (S1, 384×448×384 px, wind-bent pyramid cedar
  with buttress flare, pneumatophore knee ring, flat needle sprays),
  `tree_abyssal_mangrove_xl` (S2, 448×416×448, S-curved trunk on eight
  stilt arches over open water, biolum frond veils, declared spore
  motes), `tree_conduit_strangler_xl` (S3, 416×480×416, a ring of fig
  stems around a HOLLOW COURT with a snapped deadwood core, a glowing
  sap column grown up the bark, rust brackets, a declared conduit shard),
  and `tree_rift_helix_banyan_xl` (S4, 496×496×496, rift-torsioned
  trunk, a spiral skirt of staggered aerial-root rings, ember-gold dome,
  drifting aether lamps and ember motes — both declared floats).
  Silhouettes verified in the reports' thumbnail test; the hollow court
  and the open water under the stilts read at a glance.
* **PROOF.** `scripts/fixbatch_flora_probe.py` — 27 assertions across
  the five pipeline fixes (stored source retention line-by-line, real
  names, kind=flora, FLORA grammar present / model grammar absent, real
  [ERROR] lines, no armour-lock leak, multi-folder lock scoping,
  editbatch/restyle inheritance) — 27 PASS / 0 FAIL, run three times
  stable. The standing floors re-run green: test_geometry 35/35,
  verify_prompt_ops, the serverless verify suites (v29-v33, v38, v39),
  florabridge selftest, and the four titans' check reports. Also fenced
  two pre-existing breaks from the uncommitted 12.18-6 error-center
  rework that this round's gates caught: an unescaped apostrophe in
  `99-error-center.js` (a `node --check` syntax error that killed the
  module on every boot) and its `ec-kind-btn`/`ec-kind-chip` classes
  that shipped unstyled — `patch_tailwind_fallback.py --check` exits 0
  again.

### Untouched

The model/structure compilers, the JSON contracts, the export formats
(one real change: flora materials now export their DECLARED colours
instead of the silent brown default — unquoted-hex documents were
exporting wrong values before), the plan protocol. R11-R13 hold.

## 2026.12.18-5 — animation combos: sequences as a per-asset preset, played on the stage, authored by the AI, applied in a batch

### The problem this version is about

"add the feature of having the AI be able to make multiple animations
go in a sequence - jumping, falling, landing - the AI customizes which
animation in which time and the speed and every single detail, the
visual effects for each and sound effects... a preset, and each
character should be able to have those... and a batch where we can
select multiple of them."

### What was built

* **THE COMBO DATA MODEL** - a combo is a named, ordered list of steps
  over the clips a rig ALREADY has; each step carries its own speed
  (0.25-2x), an optional hold (a beat the pose freezes at the step's
  end), and the VFX + SFX fired when the step starts. Format
  strata.animcombo.v1; storage rides asset_meta (`anim_combos`) - the
  DSL and the compilers are untouched, zero exported bytes change.
* **THE STAGE PLAYER** (05-stage-core + the 09-stage-bar tick): the
  clock runs the whole chain - each step lands on the scrubber at its
  own speed multiplier, the hold freezes the pose while particles keep
  breathing, and the step's effect + cue fire through the same event
  door the clip events use (log chips included). No combo running: the
  stock loop and one-shot park behave exactly as before.
* **THE UI SANDBOX** - the SETUP card ANIMATION COMBOS (PLAY / EDIT /
  DELETE per combo), the editor modal (steps reordered, per-step clip /
  speed / hold / vfx / sfx from the asset's REAL inventories, a per-run
  duration tally, PLAY ON THE STAGE preview of the unsaved draft), and
  the stage-bar COMBO chip: one click from the transport, live naming
  of the running step, a picker menu with STOP.
* **THE AI ROUND TRIP** - COPY THE ASK teaches the grammar over the
  rig's real clips/effects/cues (batch asks carry one @asset block per
  rig); PASTE THE REPLY validates against the REAL clips first and
  refuses with the missing names. The 18-4 scope rule holds: explicit
  ids, the open asset, or an explicitly-gated whole ask; listOnly for
  pickers.
* **THE BATCH DOOR** - the same set to many rigs, each judged against
  its OWN compiled clips: a rig gets every combo it can fully play, a
  combo it cannot is SKIPPED FOR THAT RIG and named with the missing
  clips in the preview row - "they have their own" without silently
  dropping anything. REPLACE theirs wipes first; an explicit wipe is
  honoured, an empty set without it is refused.
* **PROOF** - scripts/a2_combo_proof_185.py: 27 assertions (API scope +
  validation + clamp + slug + wipe, stage step advance + hold, card +
  editor + chip + batch modal + ask clipboard), run twice for
  stability; the standing gates re-run green.

### Untouched

The compilers, the JSON contracts, the export bytes. R11-R13 hold.

## 2026.12.18-4 — the ask covers what is selected: the mapping-scope rule enforced end to end, every mapping surface named for what it does, and descriptions that shut up (hover to show, right-click to lock)

### The problem this version is about

"the prompt ask it to map all of the 60 textures when im selecting it
from the individual texture mapping for that single model thing and
make sure that the texture mapping doesnt and should never MAP to
EVERYTHING unless the user SELECT FOR THE ENTIRE THING." And, same
round: the mapping surfaces all repeated the same "AI round trip"
badge instead of saying what each one does, and the UI was drowning
in permanently-visible explanation text.

### What was built

* **THE ASK COVERS WHAT IS SELECTED** (/api/slotmap/prompt). An ask
  with explicit ids covers exactly those ids; an ask with only an open
  asset covers THAT asset - the old "the others are listed for
  context" page is gone, because it taught the AI to bind all sixty
  assets from one model's mapping round. The whole library rides an
  ask ONLY when the caller sends wholeWorkspace, and the UI puts that
  behind a gated COVER EVERYTHING? confirm with an "I want all N of
  them" checkbox. Nothing selected and nothing open is an honest 400,
  never a guess. listOnly returns the picker list without building a
  prompt (the texture library used to build the full ask text on every
  open just to read sixty names out of it).
* **THE UI DOORS OBEY THE SAME RULE.** The texture library's ASK AI TO
  MAP covers the picked asset; the SETUP card's COPY THE ASK covers
  the open asset; the batch modal's ask covers exactly the ticked set
  with a live coverage note; the prompt shelf's mapping ask covers the
  selection and asks before EVERYTHING. The batch-mapping modal keeps
  its SINGLE ASSET ⇄ BATCH modes with the picker defaulting to the
  open asset, and the dead single-pick select in the toolbar is gone.
* **EVERY SURFACE NAMED FOR WHAT IT DOES.** The automate panel is
  PROMPTS & PLANS (ASK · PASTE · RUN - was "AI ROUND TRIP"), the
  world-textures door is WORLD TEXTURES - COPY PROMPT, PASTE THE
  BINDS, every settings ai-paste well names ITS section (prompt &
  paste · style lock / animation lock / texture mapping ...), and the
  action-matrix animate door describes a prompt, not a "round trip".
  No main title says "AI round trip" any more.
* **DESCRIPTIONS THAT SHUT UP** (ui/js/110-descriptions.js + the
  .db-desc / data-desc contract in studio.css). Explanations hide by
  default; hovering the panel floats its explanation over the content
  (absolutely positioned - panels never jump), right-click LOCKS it
  open (persisted per panel, green pip marks a locked panel), a second
  right-click / Esc / the X unlocks. Converted this round: the texbind
  studio's what-this-does intro, the ask dialog's help line (every
  paste door at once), the prompt shelf's what/when paragraphs, the
  ai-paste wells' hints, the botany and texture-import notes. Native
  title= tooltips and status lines (chips, counts, coverage notes)
  stay exactly where they were.
* **PROOF**: scripts/a2_scope_proof_184.py (27 assertions, API +
  browser), a2_desc_proof_184.py (22 assertions, titles + hover +
  pin), a2_dom_audit_184.py, a2_uiqa_184.py screenshots; the standing
  gates re-run green (mapping-doors 23, model-integration 33, overlap
  4x4 clean, wave1 58, verify_all).

### Untouched

The compilers, the JSON contracts, the export bytes: this round is UI
and one prompt endpoint. R11-R13 hold.

## 2026.12.18-3 — the H9 ruling executed: option D verified NO (17 assertions), option A shipped as documentation, option B filed for 1.1 with its re-export list, the byte-compat handoff kit, and the asset backlog authored

### The problem this version is about

The campaign ruling on H9: "verify D, then ship A. Do not change
exported bytes for 1.0." Option D was the claim that semantic
facing=/axis=/flip= rotate the WHOLE structure stamp. This version
executes that ruling end to end - and adds the two pieces of Dispatch 1
that live in this repository: the byte-compat scope gap and the asset
backlog.

### What was built

* **OPTION D, VERIFIED NO** (scripts/a2_h9_ruling.py, 17/17 pass, on
  the frozen compiler). Doc-level facing=/axis=/flip= on the structure
  line change NO export byte and the export schema carries no rotation
  field at all; the semantic keys are per-piece only, and on girder/
  column axis=x is a LOUD error, never a silent clamp. Under Task C's
  strict clear-elongation rule, only trim_edge expresses along-X
  in-range (numeric ori 0-4); slope_corner accepts the semantic request
  but renders with no principal axis. R12 held throughout: nori,
  ORI_SHORT, ROT's order and validate()'s range checks untouched.
* **OPTION A, SHIPPED AS DOCUMENTATION** - the new bundle-root contract
  `ORIENTATION_AND_STAMP_ROTATION.md`: the east-west routes for authors
  (trim_edge numeric ori 0-4; north-south spans as girder ori=2, the
  sanctioned SPAN form), the per-form mounting rules the real geometry
  dictates (cube contacts everywhere; column only vertically; girder
  ori=2 only through its ends; trim_edge ori 0 south face / ori 4
  north face), and the explicit statement that whole-stamp rotation is
  the placement layer's job, not the compiler's - nothing in the
  .structure.json bytes encodes rotation.
* **OPTION B, FILED FOR 1.1** with its re-export list, scanned across
  the corpus and this round's assets: 5 structures carry girder
  ori=1/2 today (4 authored this round, plus the mangrove fixture - the
  only corpus document that uses ori=1). The 32 shipped structures and
  the 5 armor re-exports have no sources in this bundle, so their list
  must be produced game-side; stated plainly in the contract.
* **TWO LATENT CAVEATS FOUND, FILED, NOT FIXED** (zero byte impact, per
  the ruling): unknown doc-level keys are silent no-ops today; and a
  malformed note line crashes Doc.err() with five arguments instead of
  reporting the diagnostic. Both are 1.1 items alongside option B.
* **THE BYTE-COMPAT HANDOFF, OPTION (b)** - `tools/byte_compat_probe/`:
  a self-contained, game-side-runnable probe in two modes. FINGERPRINT
  compiles a corpus inside any tree and emits normalised fingerprints
  (the Task-E runner, productised); SHIPPED compiles each corpus
  document and byte-compares the fresh export against the shipped
  .structure.json/.boxmodel.json, reporting MATCH / ADDITIVE_ONLY (the
  sanctioned R7 units header) / DISAGREE / MISSING per document, with
  corpus size printed so a small N can never stand in for the 276.
  First live use: it caught the authored exports missing the packed
  light bits (bits 51-54) because the authoring path had bypassed
  propagate_light - the production side effect studio/payload.py runs.
  The assets were re-exported through the production-equivalent path;
  the probe now reads MATCH x10, exit 0. Byte-compat remains NOT
  campaign-green until the game corpus is fingerprinted.
* **THE ASSET BACKLOG, THE SLICE THAT LIVES HERE** - 10 structures
  authored, all 0 validation errors, all exported with preview and
  contact sheet to round_2026_12_18_3_assets/ with ASSET_MANIFEST.json:
  tree_conduit_strangler_xl (the MISSING one), npc_okafor at the
  dispatched 14x30x12 and npc_sol_remnant at the dispatched 24x40x24
  exactly, bathysphere_warden (waterline 14, current on), and the six
  machines - rotary_drill, fluid_pump_refinery, assembler,
  optical_relay_solar, aether_reactor, protocol_stash - with their
  Law-2 block IDs (193/194/197/202/203/207) noted for the game side's
  registry. The RE-EXPORT armor pieces stay blocked on missing sources
  (Task D, unchanged); the RENAME of untitled_7d59 is game-side block
  registry work, not this repository; the three DEFER items stay gated.
  Every authored structure exercises H9 option A for real: east-west
  runs are trim_edge with numeric ori, north-south spans are girder
  ori=2 between cube anchors - no beam is ever asked to lie east-west.
* **THE STAMP MOVES WITH ALL OF IT (R13).** BUILD_ID, window.DB_BUILD,
  the header chip and all 111 `?v=` cache-busters: 2026.12.18-2 ->
  2026.12.18-3, plus this changelog head. The three compilers
  (structurebridge, designbridge, florabridge) are untouched this
  round; zero exported bytes changed, and the widened byte-compat
  corpus still agrees 34/34 with the last shipped compiler.

### Verified

* The H9 ruling proof: 17/17 (D1-D5 above).
* The authored assets: 10/10 with 0 validation errors; the probe's
  shipped mode: MATCH x10, exit 0.
* The regression floor re-run green: verify_all (40), the byte-compat
  corpus 34/34 agree, selftest, tailwind --check exit 0.

## 2026.12.18-2 — the sound-and-light round, finished: a bank plays with no host, a model's vfx/sfx integration proven end to end, and the MAPPING answers to its name at every door

### The problem this version is about

The operator's round report, in substance:

> "the vfx showing and the sound fx actually sounding and play and
>  applied to an animation and stuff integrated into the model???"

> "like all the prompts and features like the ones for like the
>  mapping, for some reason its missing from the setup thing. why is
>  it not like there on the setup now? wheres the mapping view and
>  ability button ot configurate those?"

Three separate truths were hiding behind those two questions, and the
audit found a fourth on the way:

1. **A hostless bank refused to play at all.** The bank transport's
   PLAY demanded a showcase clip - "NO SHOWCASE CLIP" - so a sound
   bank with no host model was a brick, and the bank tab mixed both
   banks' cards in one unlabelled list.
2. **The model-side integration worked but was never PROVEN, and the
   transport could vanish under it.** A model whose events fire fx=/
   sfx= has a full chain - manifest, particle layer, WebAudio engine -
   but nothing drove it end to end. And the dock's playback rack was
   painted by `renderAll`, which ran BEFORE the mesh landed: on a
   fresh compile a clip-carrying model sat on stage AUTO-PLAYING with
   a STATIC chip, no play button and no scrubber - the sound plays
   and there is no transport.
3. **The mapping existed but answered to no name.** The SETUP tab
   carried the colour-to-texture mapping under two titles that never
   say the word - "texture bindings" behind a BINDINGS link in
   Project defaults, and "MATERIAL SLOTS" for the per-asset view -
   while the doors where prompts are born (START NEW ASSET, CREATE)
   stated the SHAPE BUDGET but said nothing about the mapping riding
   the very same prompt.
4. **The offline sheet had rotted underneath the 18-2 bank markup.**
   The bank round's classes (bracket alphas like
   `bg-amber-400/[0.12]`, dashless `bg-black/15`, negative margins
   `-my-1`, ring colours, `disabled:cursor-default`) never resolved
   offline: the fallback generator silently returned None for every
   one of those shapes, and the v40/v41 fence audits failed.

### What was built

* **A BANK RUNS BY ITSELF (the sound-and-light half).** The bank
  transport's PLAY no longer refuses a hostless bank - it plays the
  cues in order, and the stage says what it is showing: a badge over
  the stage names the bank and "plays standalone", or names the
  showcase host when one is declared. The BANK tab is ONE room with
  TWO shelves - a SOUND / VISUAL sub-page toggle - so the sound cues
  and the visual effects stop sharing one unlabelled list. The host
  picker leads with the badged showcase host, PLAY ALL toasts
  "BANK PLAYING IN ORDER", the panels list opens every row (an
  anchored popover is "open" when its layer div exists), and the
  live editor's textarea is transparent (no black sheet over the
  syntax colours). The bank POLICIES joined the settings page's
  scope panel - vfx_policy and sfx_policy (required triggers, the
  palette, the particle ceiling, the showcase host) are finally
  settable by hand and by the settings-AI round.
* **THE MODEL INTEGRATION, PROVEN (the operator's question).** A
  33-assertion browser proof drives the real studio through a model
  whose clip carries every event shape: an INLINE fx def, BANK
  cross-asset fx (the manifest merges the bank's numbers in), BANK
  cross-asset sfx, and a HIT carrying BOTH fx= and sfx= plus a
  hitstop. All five events fire in the pass; the particle layer
  receives spark + ring + burst (21 particles alive mid-pass); the
  WebAudio engine receives all three cues at their authored
  frequencies (600 / 160 / 1200 Hz); replay rewinds to 0 and fires
  everything again; a one-shot parks stopped with the replay icon;
  the FX/SFX toggles gate their layers while the events (the export
  layer) keep firing; zero console errors.
* **THE DOCK FOLDS WITH THE MESH, NOT WITH THE RENDER.**
  `paintDockAnimState` now runs inside `rebuildStage` the moment
  `state.mesh` lands - the one moment its input changes - so the
  transport can never be missing on a clip-carrying model again
  (the auto-playing-with-no-buttons race, above).
* **THE THUMBNAIL COMPILES WITH THE LIBRARY.** A model whose events
  fire bank fx/sfx compiled fine on the stage but FAILED the
  thumbnail's library-less compile ("event references unknown fx"),
  so exactly the models that use the cross-asset reuse were the ones
  whose tree cards had no face (and the console logged the 404).
  `thumbnail_bytes` passes the same flattened bank vocabulary
  `mesh_json` uses.
* **THE MAPPING, AT EVERY DOOR (the setup half).** The SETUP tab's
  per-asset card is **MAPPING - THIS ASSET** now (was MATERIAL
  SLOTS), and its header carries the doors the operator asked for:
  CONFIGURE DEFAULTS (the bindings studio at the open asset's
  folder), MAP A BATCH (the batch mapping view) and COPY THE ASK
  (the mapping prompt for this asset). The Project defaults row says
  TEXTURE MAPPING / MAPPING (same endpoints, the operator's own
  word). And both create doors carry a **TEXTURE MAPPING** row
  beside the SHAPE BUDGET - START NEW ASSET gets a card, CREATE gets
  a compact row - resolving the colour-to-texture ladder for the
  folder chosen in the door (folder beats studio, the same chain the
  prompt resolves), with CONFIGURE one click away. Hidden where it
  cannot apply: pasting finished output, textures, banks, flora.
* **THE OFFLINE SHEET, REPAIRED AND FENCED.** The fallback generator
  learned the shapes it used to silently drop: bracket alphas
  (`bg-amber-400/[0.12]`), dashless colour names (`bg-black/15`),
  NEGATIVE MARGINS (`-my-1`, `-mr-1.5`), ring colours
  (`ring-violet-300/30` sets `--tw-ring-color`), full-token cursors
  (`disabled:cursor-default`), and the bank-accent cross-products
  are forced into every build (no literal token carries them - they
  are interpolated). 253 utilities appended; `--check` exits 0 and
  the v40/v41 fences pass again.
* **THE STAMP MOVES WITH ALL OF IT (R13).** `BUILD_ID`,
  `window.DB_BUILD`, the header chip and all 111 `?v=` cache-busters:
  `2026.12.18-1` -> `2026.12.18-2`, plus this changelog head. The
  e2e pin reads the served stamp and floors at 18-1, so a future
  bump cannot rot it.

### Verified

* `node --check` on every touched module - clean; `py_compile` on the
  touched Python - clean.
* **THE MODEL-INTEGRATION PROOF** (33 assertions, headless Chromium
  against the real server): every claim in the bullet above, plus
  zero console errors and the tree-card thumbnail returning 200.
* **THE MAPPING-DOORS PROOF** (23 assertions): the SETUP card is
  titled MAPPING and carries all three doors; CONFIGURE DEFAULTS
  opens the studio; MAP A BATCH opens the batch view; the Project
  defaults row says texture mapping / MAPPING; the NEW ASSET modal's
  card resolves the chosen folder's mapping (the rust_plate chip and
  the governing folder named); CONFIGURE opens the studio from the
  door; the CREATE door's row shows the folder's mapping and hides
  in paste mode; the header stamp and /api/health agree on 18-2;
  zero console errors.
* **THE BANK PROOF** (16 assertions): the hostless bank plays from
  the transport, the stage badge names the showcase host, the
  SOUND/VISUAL sub-pages list the right banks, PLAY ALL plays in
  order, the panels list opens the VIEW popover, the editor is
  transparent, zero console errors.
* The regression floor re-run green: verify_all (40), v36 (65),
  v37 (54), v38 (63), v39 (91), v40 (45), v41 (53), v42 - and v35
  once this changelog head landed. `tools/patch_tailwind_fallback.py
  --check` exits 0.

## 2026.12.18-1 — the units round, wave 2: the stage's measure stops dividing cells by 16, the structure payload declares its unit, and the build stamp moves with the code it names

### The problem this version is about

The wave-1 units fix (runbook SIZES, `structurebridge` export metadata)
landed while `BUILD_ID` still said `2026.12.17-4` - the code moved and
the stamp did not, which is exactly the lie rule 6 exists to prevent.
Behind it sat the SECOND `/16`: the 3D stage's MEASURE overlay divided
every track's extents by 16, so a 7-cell structure read `0.44 m` on the
stage the same day the runbook had learned to say `7.00 m`.

### What was built

* **THE BUILD STAMP MOVES WITH THE CODE (R13).** `BUILD_ID`,
  `window.DB_BUILD`, the header chip (derived at boot), all 110 `?v=`
  cache-busters: `2026.12.17-4` -> `2026.12.18-1`, plus this changelog
  head (the v35 triple). The e2e `.5-4` pin had ALREADY rotted (it
  demanded a literal `2026.12.16-1` while the build ran `17-4`); the
  pin now reads the stamp the served page actually carries, demands it
  EQUAL `/api/health`'s build, and floors at this round - it cannot rot
  on a future bump. v42's four exact pins relaxed the same way
  (self-consistency + floor, the v36/v37/v39 precedent).
* **THE STAGE'S MEASURE IS PER-UNIT (the second /16).** The structure
  mesh payload now declares `"units": "cells"` (the model/flora payload
  always said `px`, a prop its own `mm` - the structure branch was the
  one that returned without a unit). The MEASURE overlay's labels and
  the MEASURE ON toast convert through ONE table - cells ARE metres,
  px are 16-to-the-metre, mm are 1000-to-the-metre - and the native
  count is labelled in its own unit (`7 cells`, not `7 vox`), matching
  the runbook's own SIZES read. The `/16` constant exists exactly once
  in the JS chain.
* **WIDENED BYTE-COMPAT EVIDENCE.** `--audit` covers the 4 seed
  revisions (all model/prop/texture - no structure). The widened
  corpus compiles every structure and model source findable in this
  bundle plus the sandbox's one structure source (the mangrove
  fixture) against both the shipped `17-4` compiler and this build:
  counts in the round report, stated with the corpus size, so 4/4 can
  never stand in for the game side's 276 rigs.

### What was characterised, not changed (H9, R12)

The girder/column in-range orientations `{0,1,2}` were probed with the
face-grids machinery: they carry TWO uprights and ONE along-Z - the
along-X class has no in-range index at all, and the square
cross-section's symmetry is why. `nori`, `out.sort()` and the
`validate()` range are untouched; the two candidate fixes (validate by
shape class - needs engine consent - or route along-X spans to a form
that can express them) are written up for A3/A1, whose answer about the
engine's FormLUT indexing decides which is legal.

## 2026.12.17-4 — the console round: one bar carrying one error pill, the shape budget at the doors where prompts are made, a dock that folds when there is nothing to scrub, a timeline you can actually find, and a build stamp that can no longer lie

### The problem this version is about

The operator ran the 12.17-3 build, recorded a walkthrough, and the
verdict on the top bar was total:

> "we have three separate fucking errors on the top navigation bar.
>  That's the first problem. It's overlapping. There's so much things
>  on the top navigation bar, the top center bar console right there.
>  There's too much stuff over there."

> "And there's also the auto flora thing, which I have no idea what
>  that is."

> "why is the complexity here, right? It is on the top bar. Why is it
>  not on like some sort of edit control panel? ... the configuration
>  should be when we make the prompt. So those complexity stuff and
>  stuff related to the setup should be put on the part where it's
>  actually going to matter, which is when we're generating the prompt
>  or when we're pasting the prompt, right? For example, on the new
>  asset, batch asset and so on."

> "the project error needs to be put at the project stuff and so on
>  and so forth because it's too convoluted."

> "the time bar on the bottom here, the ones that shows the timeline
>  of things, it's too big. Why would you use something that's that
>  big of the width?"

> "Again, what is this scenes toggle thing, world scene toggle on the
>  top bar? I've already told you that you shouldn't include that."

> "But where is the history? I haven't seen the history ... The
>  timeline, the UI visualization for the timeline, is it there? I
>  don't think it's there."

> "There's no prompt for me to make sure that the AI is able to access
>  the latest latest stuff."

### What was actually happening

The audit, item by item:

1. **THREE error indicators on one bar.** The open asset's status pill
   (red, with its count), the studio-wide ERRORS badge (71-errors-badge,
   inserted before the search) and the error center's RUNTIME pill
   (99-error-center, also inserted before the search) - three pills,
   three scopes, zero explanation of which is which.
2. **The "auto flora thing" was the track pill.** For an auto-track
   asset that resolved to flora, the header read `AUTO → FLORA` - a
   correct sentence in a place nobody asked for it.
3. **Five chips right of the search.** Mode switch (BUILD/SCENE/WORLD/
   AI), FPS, engine status, the CX 1-5 shape strip, build stamp - all
   `shrink-0`, all competing with the search on a 1280px window.
4. **The CX strip answered a question nobody was asking at the bar.**
   The budget decides what a prompt builds - it belongs to the doors
   where prompts are born, not to a status console.
5. **The dock was 1024px of timeline with nothing on it.** `max-w-5xl`
   always, so a static model still dragged a full-width scrubber
   across the stage.
6. **The timeline existed - under the eighth tab, labelled HIST.**
   The activity calendar and the action ledger were real; the name
   and the position hid them.
7. **The build stamp lied.** The 12.17-3 bundle shipped with a
   hand-typed `BUILD 12.17-2` in the header and 109 script tags still
   cache-busted `?v=2026.12.17-2` - so the operator's screen said one
   build while /api/health said another. Part of "the features I asked
   for don't work" was the browser showing stale judgment.

### What was built

* **ONE ERRORS PILL, THREE SCOPES.** The error center's pill is the
  only error indicator on the bar, and it counts every scope: RUNTIME
  entries (its own journal) + LIBRARY failing head revisions (the
  /api/errors census, 71-errors-badge.js). The title breaks the number
  down ("4 error(s) - 2 runtime - 2 library"). Inside the drawer, two
  scoped sections join the runtime journal: **LIBRARY** - the census
  per folder and per asset, with FIX FOLDER, FIX EVERYTHING and COPY
  THE LIST riding exactly where the old standalone panel had them -
  and **THIS ASSET** - the open asset's own compile problems, its
  error lines, COPY PROBLEMS and GO TO REPORT. The scopes the
  operator named all have homes now: runtime and library in the one
  pill, the project's health as a small red dot on the project button
  (title says what it means), the asset's state in the pill beside
  its name (now visible at every window width, not just >= 1500px).
* **THE BAR, RE-CUT.** The track pill, the mode switch, the engine
  chip and the CX strip are gone from the header. The middle console
  is what it always should have been: `[ LED - the open asset - its
  status ] [ THE SEARCH - all spare width ] [ THE ERRORS PILL ]
  [ fps - build ]`. The mode switch has ONE home - the right slab's
  own CAD/AUTO/SCENE/WORLD toggle (plus the A key and Ctrl+K), per
  "I've already told you that you shouldn't include that." The engine
  status moved into the build stamp's title and the settings page.
  The track lives in SETUP - THIS ASSET - TRACK, the card the pill
  used to jump to.
* **THE RIGHT CLUSTER, JOINED.** "Small buttons, very much separated,
  leaving empty rooms" - the three free-floating pills (SCOPE - CLEAN
  UI - PANELS - SETTINGS) are ONE joined segmented pill with
  dividers, matching heights (h-8) and one hover language. The undo
  journal keeps its own pill (it is an edit action, not a utility)
  and NEW_ASSET stays the one white key.
* **THE BUDGET AT THE DOORS.** A SHAPE BUDGET card - CX 1-5, the
  watertight toggle, the governing scope read out - now lives in the
  NEW ASSET modal (synced to the folder chosen above it) and as a
  compact row in the CREATE door beside the two questions (synced to
  the batch's own folder select, hidden when pasting finished output
  or making textures/banks). Same scope ladder as always
  (/api/shape/controls, /api/scopes/set on `dir:<folder>`), so the
  SETUP card, the create doors and the scope window can never
  disagree. The header strip is gone.
* **THE DOCK FOLDS.** `w-fit max-w-[880px]` instead of `max-w-5xl`,
  and when the open asset has no clips the playback rack (play
  button, clip chip, time readouts, scrubber, speed, fx, sfx) folds
  into one STATIC chip that names the compile's own anim line. A
  clip-carrying asset gets the full rack back, unchanged.
* **THE TIMELINE, FINDABLE.** The right slab's eighth tab is TIME now
  (the header reads TIMELINE - PROMPT LOG); the undo journal's modal
  carries an OPEN THE TIMELINE door that switches to it and scrolls
  to the calendar; and the VERSIONS window gained **LATEST-STATE
  PROMPT** - one copy that hands the next AI round the build, the
  now, the last project commit, every asset's newest head revision
  with its stamps, and the contract sentence: work from THESE; the
  library's date predicates (SINCE / UNTIL / ON) name any other
  moment. That is "the prompt to make sure the AI is able to access
  the latest stuff."
* **THE BATCH MAPPING SHOWS ITS HAND.** The 12.17-3 preselection was
  true but invisible if you ran the stale page. It is proof now: a
  FROM YOUR SELECTION banner at the top of the modal - count,
  thumbnail chips of the first eight ticked models (each chip jumps
  to its row), "+N more" - painted only when the door that opened the
  modal actually handed ids over.
* **THE STAMP CANNOT LIE.** The header's build stamp is derived from
  `DB_BUILD` at boot (45-boot.js) and re-derived with the engine state
  in its title once the server answers (01-api.js) - the same constant
  /api/health reports, so "which build is running?" has one answer
  again. All 110 cache-busters and the server's BUILD_ID were bumped
  to 2026.12.17-4 together, and v41's pinned stamp check was made
  source-driven so it survives every later bump.

### Verified

* `node --check` on all 12 touched modules - clean.
* `checks/verify_v42_console_round.py` (new): static - every new id
  exists, every removed id is gone from the HTML AND unguarded in no
  JS, no duplicate ids anywhere, the version bump is total (DB_BUILD
  == every `?v=` == no stale strings), exactly ONE script inserts
  before the search, the folding CSS exists, the joined pill is
  targeted by the panel manager, the TIME tab and its doors exist,
  the budget targets the create doors, the preselection banner and
  the scoped sections exist. Live - a scratch server serves the
  health build 2026.12.17-4 and the page carries the new markup with
  none of the removed ids.
* Live in the browser (zero page errors): 33 visible header elements
  with ZERO overlapping pairs at a 1280px viewport; the errors pill
  sits immediately left of the search; a fired runtime error and a
  deliberately-broken asset produce the pill reading "2 - 1 runtime -
  1 library", the project button's red dot, and a drawer whose
  LIBRARY section names the broken asset with FIX FOLDER / FIX
  EVERYTHING / COPY THE LIST live; the build stamp reads
  BUILD 12.17-4 with the engine state in its title; a static asset
  folds the dock's middle to the STATIC chip (anim dataset `none`)
  and a clip-carrying asset restores the full rack (`clips`); the
  dock measures 792px where it used to stretch to 1024.
* Regressions re-run green: v36 (65), v37 (54), v39 (91),
  v41 (53 - its stamp check now source-driven), v38 after its
  quality-strip check was re-pointed at the budget's new home, v35
  and v40 against a live server, and `checks/self_check_source.py`
  still compiles clean.

## 2026.12.17-3 — the texture round's trust repairs: the popup that only speaks when spoken to, the batch that remembers its selection, the ask that follows the ticks, and the folder list that is the whole tree

### The problem this version is about

The operator's requests, verbatim in substance:

> "update the texture popup should not always show the popup to update
>  the textures, that popup should only show after we update the
>  settings style configuration of a folder and not for every single
>  time i open the fucking system."

> "can we make sure that the texture mapping works PROPERLY. meaning
>  that when we do the batch edit thing from the multiple selection, the
>  edit for the map textures should work properly as in it should
>  AUTOMATICALLY SELECT THE MODELS THAT BEEN SELECTED FOR THE BATCH EDIT
>  feature."

> "EVEN AFTER SELECTING IT MANUALLY, IT DOESN'T UPDATE THE FUCKING
>  PROMPT. The prompt doesnt have the update feature when changed - it
>  should change when i update the fucking selection and shit like
>  that."

> "the selection for the textures is also like the folders is nonsense
>  as some of the folders are shown and some not, theres no clear
>  explanation on which folder quality to be like included or not. like
>  folders that has a texture in it should be included in the list of
>  options."

### What was actually happening

Four defects, each with its root in a 12.16-1/12.16-6 design that meant
well and fired wrong:

1. **The update-the-unmapped ask was a passive stalker.** It fired on
   BOOT (4s in), after EVERY intake paste (the studio's most frequent
   action), and after every texture import - with a signature gate that
   only remembered the last ask, so any change in the unmapped set
   re-armed the popup. The operator's rule is better than the gate: a
   popup that rewrites assets is NEWS only when a configuration it
   depends on just changed.
2. **The batch-edit selection evaporated at the MAP TEXTURES door.**
   BATCH PROCESSES called `setSelectMode(false)` - which CLEARS
   `state.selection` - and THEN opened the batch mapping modal, which
   built its asset list with every `include: false`. Twelve assets
   ticked, then twelve ticked again by hand.
3. **COPY THE ASK read the wrong selection.** The prompt builder
   (`slotmapContext()`) reads `state.selection` - the LIBRARY's
   selection - so the modal's own ticks changed nothing about the
   prompt. Ticking assets in the modal and copying produced an ask for
   whatever the library still had selected (usually nothing = the whole
   workspace, 60 targets), no matter what the operator had just ticked.
4. **The folder pickers showed leaves, not trees.**
   `texture_scopes()` listed only the EXACT folder each texture sits
   in: a texture in `STRATA/Armor/S2/Textures` offered that leaf and
   nothing above it - `STRATA` and `STRATA/Armor` were invisible
   options despite covering the texture perfectly. And no picker said
   what the list's membership rule was.

### What was built

* **THE POPUP SPEAKS ONLY WHEN SPOKEN TO.** The update-the-unmapped ask
  has exactly ONE trigger now: `db:texconfig`, a window event dispatched
  by every texture-CONFIGURATION write - the bindings studio's SAVE
  BINDINGS and SAVE SCOPE, its inline AI round's apply, the scoped
  mapping door's SCOPE DEFAULT SET, the settings page's bindings CLEAR
  and its settings-AI apply when the answer carried slotBindings rows,
  and the scope defaults card's CLEAR. The ask says WHAT just changed
  ("You just updated the texture bindings for FOLDER X") and offers the
  update; unmapped-with-no-suggestion stays quiet even then, because a
  popup that cannot do anything is noise whatever triggered it. The
  boot ask, the post-intake ask and the post-import ask are GONE; the
  batch mapping modal's own row still reports the unmapped state
  whenever the door is open, and the signature bookkeeping
  (`unmappedAskedSig`) was deleted with the passive triggers.
* **THE SELECTION TRAVELS.** `openBatchMapping(ids)` accepts the
  batch-edit selection's model/prop ids and lands them TICKED (the
  selbatch door passes its ids explicitly because
  `setSelectMode(false)` wipes the library selection before the modal
  could read it; every other door falls back to whatever is still
  selected). TICK ALL / NONE joined the toolbar for the set-wide
  switches, the batch header counts the ticked set live, and BUILD
  JSON is honest about the gap: ticked assets still saying "no change"
  get a named warning instead of a silent skip.
* **THE ASK FOLLOWS THE TICKS.** `slotmapPromptFor(ids)` /
  `slotmapContext(ids)` accept an explicit id set, and COPY THE ASK
  passes `bmPromptIds()` - single mode's pick, or exactly the ticked
  rows. The prompt and the checkboxes can no longer disagree. A LIVE
  COVERAGE NOTE sits in the ask row ("the ask covers 5 ticked: crate,
  barrel, chest +2 more"), repainting on every tick, untick, tick
  all/none, mapping pick and mode switch - the update-on-change the
  operator asked for, visible BEFORE the copy. Copying with nothing
  ticked is refused with instructions instead of silently asking about
  the whole workspace.
* **THE FOLDER LIST IS THE WHOLE TREE.** `texture_scopes()` now
  contributes every ANCESTOR of every texture's folder, root-first,
  each entry carrying `direct` (textures sitting exactly there) and
  `count` (at or under - exactly what picking it offers). Every picker
  explains itself: the bindings studio's chip block states the rule
  ("Every folder with a texture in it or under it is listed · the count
  is textures at or under the folder"), the batch modal's dropdown
  reads `STRATA/Armor/ (5 at-or-under)` with the direct/under split in
  the tooltip, and the texture library's picker carries the same
  numbers and hint.

### Verified

* `node --check` on every touched module - clean.
* `checks/verify_v41_texture_trust.py`: 53 assertions - the passive asks
  are gone from the source (boot, intake, import) with the removal
  documented at each site, the db:texconfig dispatchers exist at every
  configuration door (7 in all) and the listener is the only ask path,
  the selbatch door passes its model ids and the modal lands them
  ticked, COPY THE ASK carries the ticked ids into the prompt body,
  the honest-build warning fires for ticked-but-keep rows,
  `texture_scopes()` returns ancestors with direct/at-or-under counts,
  every picker renders the at-or-under explanation, and the frozen-sheet
  CSS audit still passes for the new markup. Live against a private
  server: a texture three folders deep lists all three ancestors with
  exact direct/at-or-under counts in root-first order; the prompt
  endpoint names EXACTLY the ids it is handed and nothing else; the
  unmapped engine and automap still run (suggestion = the sibling's
  established binding); scopes/set still writes and resolves.
* Live in the browser (zero page errors): boot sits quiet - no ask
  dialog after 6+ seconds; `openBatchMapping(['a','b'])` opens with
  exactly those two ticked and `bmPromptIds()` returning them; the
  coverage note reads "the ask covers 2 ticked: a, b", repaints to
  "1 ticked" the instant a box is unticked, and to "the ask covers
  nothing - tick below" when the last one goes; COPY THE ASK with
  nothing ticked refuses with instructions instead of asking about the
  whole workspace; TICK ALL ticks the set and the folder dropdown reads
  `STRATA/ (2 at-or-under)` down the whole ancestor chain; a dispatched
  db:texconfig (with a suggestable unmapped set) opens UPDATE THE
  TEXTURES NOW? naming the configuration that fired it. Screenshots in
  `download/round_v41_evidence/`.
* The regression floor re-run green: three suites' build-stamp pins
  relaxed to `>=` (a floor must survive the builds after the round it
  verified): verify_all (40), v35 (79), v36 (65), v37 (54), v38 (63),
  v39 (91), v40 (45).

## 2026.12.17-2 — the polish round: the theme finished, the panels tamed, the keys vaulted, the README rebuilt

### The problem this version is about

The operator's requests, verbatim in substance:

> "make sure to update the README post completion of all the new
>  features and fixes. the README should properly show and highlight
>  the features - the BATCH SYSTEM, the JSON system, the mapping
>  details... all the little features and little adjustments that make
>  it super duper extra good... the features introduction and images
>  that showcase the features should be the main body part of the
>  README. the version changelog should not be the main body - it
>  should be moved to the bottom."

> "the dark theme UI needs fixing. the buttons of the new features
>  (like the prompt selection panel) are mostly black text that blends
>  into the dark background... the selected state is not obvious - the
>  only change is the border becomes white, which doesn't look like
>  it's been selected... the UI overall does not adapt well to the dark
>  theme. all of these must be resolved."

> "the error panel should be draggable and relocatable."

> "maybe make a clean hover system... like how the console buttons at
>  the bottom center work - they pop up FROM the anchor instead of
>  just floating around... if it's coming from the top bar it should
>  hang DOWN from it relative to the anchor... whether it's floating
>  or not should be a choice... the user should be able to control
>  the position and state of every panel on every page/subpage and it
>  should persist... also implement a 'CLEAN UI' function button/system
>  that neatly rearranges (auto-places) the entire UI."

> "the MCP and like local AI provider stuff should have like a proper
>  settings/configuration page for these technical things... external
>  provider API key support - opencode and ollama are the main ones...
>  you can insert the API key, save it, and it should be stored
>  securely with proper encryption."

### What was actually happening

The frozen Tailwind stylesheet was FROZEN INCOMPLETE: every round since
12.16-3 shipped markup referencing utilities the frozen build never
contained. A button that asked for `bg-amber-400/[0.12]` and
`text-amber-200` got NO background and default-dark text - invisible on
the dark theme. The manual packer's selected state asked for
`bg-violet-400/[0.16]` + `ring-violet-300/30` and got neither, so the
only visible change was the border - exactly what the operator saw. The
error center was bolted to the bottom-right corner. Popovers opened
above their anchor whether the anchor was at the top of the screen or
the bottom. Floating panels had no manager, no memory, no reset. The
LLM relay's API key sat in PLAINTEXT in the SQLite settings table, in
settings.json, and in every settings export. opencode and Ollama were
formats in a dropdown, not first-class providers, and the MCP server -
23 tools, fully built since 12.17-1 - had no page, no status, no
snippets. And the README led with 400 lines of version history before
saying what the product does.

### What was built

* **THE FROZEN SHEET, COMPLETED.** A generator (scripts/
  e2_css_complete.py) extracts every class token the UI's markup
  actually uses - HTML attributes, quoted strings, template literals,
  the BANK tab's runtime-composed accent classes (sky/fuchsia/amber
  cross-products) - and appends every missing rule to
  studio.tailwind.css in the same format Tailwind itself emits: 62
  rules this round (amber/violet/emerald/red/sky/white alpha tints,
  ring colors, arbitrary shadows, arbitrary backgrounds, the important
  modifiers' cousins, `shadow-glow-emerald`, `pr-16`). The verify
  suite now runs the same audit as a CHECK - a future round that ships
  markup the sheet lacks fails in checks, not in front of the
  operator. The packer's selected rows now compute violet fill + ring
  + check + the IN THE PROMPT chip (verified live against the rendered
  page), and every new-feature button reads on the dark theme.
* **THE ERROR CENTER IS DRAGGABLE.** Its header is a grip: pointer-
  captured drag, viewport-clamped, saved per panel in localStorage;
  double-click the grip and the drawer re-docks to its bottom-right
  home; a quiet drag_indicator says so. While dragged, the drawer's
  slide transition is suspended so it never fights the pointer.
* **THE PANEL MANAGER (108).** One position store
  (designbridge.panels.v1), one draggable helper, one registry of every
  floating surface. THE PANELS popover - anchored to a new header caret
  and hanging DOWN from the top bar - lists them all with where they
  live, whether they float where you left them, and DOCK / OPEN doors.
* **ANCHORED POPOVERS, BOTH DIRECTIONS.** dbPopPlace now takes a
  `prefer` - the bottom dock's three console popovers pop UP from
  their buttons, the top bar's hang DOWN beneath theirs, 'auto' reads
  the anchor's own place on the screen; all flip when there is no room
  and clamp to the viewport.
* **CLEAN UI.** The header's broom button (and the command palette,
  and the PANELS popover's foot) re-arranges the whole studio in one
  beat: every dragged panel re-docks, the transient surfaces close
  (context menus, popovers, the command and prompt palettes, the
  finder, hover cards), and the side pods spring back to their default
  widths standing open. The toast says exactly what was tidied.
* **THE AI PROVIDERS & MCP PAGE.** A new rail entry on the SETTINGS
  page (109-settings-providers.js): provider cards for opencode,
  Ollama and any OpenAI-compatible endpoint - endpoint, model,
  enabled, the API key, TEST CONNECTION (Ollama's own /api/tags health
  door with the model list back; a one-token chat ping for the
  OpenAI-compatible ones, latency measured, wrong model names flagged)
  - plus the ACTIVE selector that says which card the studio's relay
  dials, re-syncing the ENGINE & RELAY panel's legacy keys. Below it,
  the MCP section: the server card (command, transport, tool count),
  the full tool list, and the exact client snippets for Claude
  Desktop, Claude Code and Cursor with one-click copies.
* **THE KEY VAULT (studio/vault.py).** Keys are stored ENCRYPTED AT
  REST: PBKDF2-HMAC-SHA256 key derivation (240k rounds, two derived
  keys - keystream and MAC), an HMAC-SHA256 counter-mode keystream,
  encrypt-then-MAC integrity (a tampered entry reads as absent,
  loudly), file permissions 0600, pure stdlib. The key NEVER crosses
  an API in the clear: writes go through POST with the key, reads get
  `hasKey` + a mask ("s...EF56"). The old plaintext `llmApiKey`
  setting is migrated into the vault and scrubbed everywhere it lived
  (settings table, settings.json mirror) on every vault contact - a
  key restored by an old backup is caught the same way.
  `run_direct_llm` reads the key from the vault; the ENGINE form's old
  plaintext key field is now a vault status line + a MANAGE KEYS
  door.
* **GROUPS ARE CUES - FIXED END TO END.** The 12.16-7 round promised
  "the model track's events fire group names with fx=/sfx= like any
  other cue", but the library index never registered a bank's compound
  groups, so a model event firing `fx=impact_arc_overload` died as
  "references unknown fx". library_bank_defs now indexes groups on
  both tracks (kind=group defs with their layers resolved, delay
  included), and the runtimes fire them: spawnFx and playSfxDef
  spread the layers at their millisecond offsets. Verified end to end
  through a live five-kind intake whose model event fires both a fx
  group and a sfx group - PASS, with the group def riding the model's
  mesh payload and the bank named as its source.
* **THE README, REBUILT FEATURES-FIRST.** The version wall is gone
  (it lives in CHANGELOG.md, where version history belongs). The body
  is now THE STUDIO, FEATURE BY FEATURE - twelve real screenshots
  captured from a running build (the overview, the kind-routed stages,
  the BANK tab, the round-trip workbench, SCOPE & BATCH, the activity
  calendar + action ledger, the manual packer with its selected state,
  the error center dragged mid-screen, the PANELS popover, the
  providers + MCP page), then THE BATCH SYSTEM (the five-fence paste,
  the dependency order, the ribbon), THE JSON SYSTEM (every db.*
  format and its doors, the temporal query example), and MAPPING
  DETAIL (slots, rich bindings, PBR derivation, projections). A
  small-features grid collects the "super duper extra good" bits, and
  What's New is one demoted section at the bottom pointing at the
  changelog.

### Verified

* `node --check` on every touched module - clean.
* `checks/verify_v40_polish_round.py`: 45 assertions - the CSS
  completeness audit (every utility token resolves in the frozen
  sheets), the vault (round trip, tamper-detection, 0600, no
  plaintext at rest), the providers doors (masked reads, key save,
  active switch + legacy sync + enable, honest test failure, plaintext
  migration + scrub), the MCP info (tools, snippets), the panel
  manager + CLEAN UI + popover direction wiring, the providers panel
  wiring, the group-fired-event batch end to end (model payload
  carries the group def, provenance names the bank), and the README's
  structure (features-first, all 13 images exist, one demoted
  What's New).
* The prior suites re-run green against the new build: verify_all
  (40), v35 (79), v36 (65), v37 (54), v38 (63), v39 (91).
* Live in the browser: the packer's selected rows compute the violet
  fill + ring + chip; the error drawer dragged to (1152,293) and the
  position survived in the panel store; CLEAN UI re-docked it and
  closed the popover; the PANELS popover hangs DOWN from the header
  caret (top 78px, below the button's 68px bottom edge); the provider
  panel paints 3 cards with 1 active and the vault sealed.

## 2026.12.17-1 — the action ledger: every mutation captured, documented, reversible

### The problem this version is about

The operator's request, verbatim in substance:

> "HISTORY AND LIKE THE UNDO AND LIKE THE ACTION STUFF... can we make
> sure that ALL OF THE ACTION, whether it's texture mapping to world
> building to adding new models, to editing models, to changing a
> setting, ALL SHOULD BE CAPTURED PROPERLY and SHOULD BE DOCUMENTED and
> SHOULD BE ABLE TO BE REVERSIBLE."

And on the machine side:

> "make sure that the MCP and like API calling stuff so that an API of
> AI can use these properly with MCP with all of the features?"

### What was actually happening

The studio had three PARTIAL memories. The undo journal covered asset
structure only - copy, move, delete, rename, resize, intakes, new
revisions, replace-head. The automation log knew plans and pastes. Chat
history knew prompts. A slot binding, a scope setting, a world op, a
scene, a palette, a texture import, a checkout, a settings change -
none of them was journaled (Ctrl+Z silently did nothing) and none
appeared in one documented list. And MCP could read the library and
apply plans, but not undo, not bind, not ask "what happened".

### What was built

* **THE ACTION LEDGER - one memory.** Every mutation lands in
  `action_log`: kind, label, when, the projects it touched, a meta blob
  (what changed, from what, to what), whether it is reversible and
  whether it is currently undone. `record_action()` is the ONE door: it
  files the journal entry and the ledger row together (they can never
  drift), and the existing `journal()` is ledger-aware, so every
  previously-journaled action appears in the same list. `undo()`/`redo()`
  mark the rows, so "what did I undo" is a query, not a guess.
* **24 DOORS THAT WERE SILENT ARE REVERSIBLE NOW.** Slot bindings (one
  and batch), scoped settings (the whole scope ladder: shape_controls,
  vfx/sfx policy, locks, anim locks, export formats, texture scopes),
  style locks, world saves/ops, scenes, studio settings, folders
  (create/delete - parents and children restore together), palettes
  (save/activate/delete), texture groups, texture imports (the PREVIOUS
  PNG's bytes ride the undo, base64 in the op; over 512 KB is recorded
  honestly as not reversible), block shapes, block plans, texture
  intents, track changes, checkouts, commit labels, commit deletions
  (the deleted rows restore whole), workspaces, blocks, VCS commits
  (documented; restore lives in the VERSIONS window). Six new generic
  undo ops power them: set_project_meta, set_scope_setting,
  set_settings, set_head, set_track, restore_row/delete_row/
  restore_rows (with folder- and commit-row variants).
* **UNDO BACK TO HERE.** The ledger's rows carry a stack walker:
  `/api/actions/undo-to` rolls every journaled action from the newest
  down to (and including) the chosen row, and refuses loudly at a
  non-reversible row instead of skipping it silently.
* **THE LEDGER PANEL, IN THE HIST TAB.** Above the prompt log and the
  activity calendar: one row per action, kind chips with counts and a
  what-it-means tooltip, the from -> to in the row's own words, a
  reversible badge, search, and BACK TO HERE on every reversible row.
  `/api/actions` answers the same questions for any caller (kind,
  search, date range, project, undone).
* **MCP, COMPLETE.** Six new tools - `action_history`, `undo`, `redo`,
  `set_binding` (asset or scope, rich objects included),
  `studio_do` (THE GENERIC DOOR: any single plan op - create, compile,
  animate, customize, move, rename, scope, settings, slotmap, world,
  cleanup, query... - through the same executor the plan runner uses,
  preview or apply), `scene_save` - plus the `scene` plan op, so scenes
  are plannable from `apply_plan` too. Every mutation an MCP tool makes
  lands in the ledger like a human's does.
* **THE ONE-DOOR BINDING.** The bind logic left the HTTP route for a
  storage door (`bind_slot`), so the route, MCP and plans share one
  capture path instead of three implementations.

### Verified

* `checks/verify_v39_action_ledger.py`: 91 assertions - route coverage
  (24 doors asserted to capture), undo ROUNDTRIPS per kind (apply ->
  read, undo -> previous state, redo -> new state), the ledger itself
  (complete, documented, filterable, honest reversibility, undone
  sync), the stack walker, the MCP surface, the static wiring.
* All prior suites re-run green against the new build: verify_all (40),
  v35 (79), v36 (65), v37 (54), v38 (63).
* Live HTTP walk: intake -> scope -> binding -> scene -> settings ->
  undo-to the binding (3 actions rolled back, the older scope change
  correctly still applied) -> 3 redos -> every value back. No duplicate
  ledger rows; replayed actions record nothing.

## 2026.12.16-7 — the architecture round: the stage routes by what the asset IS, the folder becomes a scope, and time becomes a filter

### The problem this version is about

The operator's requests, verbatim in substance:

> "The center viewport falls back to Model Mode whenever
> asset.kind !== 'structure'. Because arc_overlord_fx has zero geometry
> boxes, Three.js renders an empty bounding-box wireframe... Switch the
> center viewport renderer by asset track: model / prop -> Mesh
> Viewport, structure -> Cell Grid Viewport, vfxbank -> Live 3D Particle
> Stage, soundbank -> Audio Waveform & Cue Lab."

> "The VFX BANK panel is mounted inside the bottom of the BUILD
> inspector tab below AIM AT ONE PART, leaving ~120px of height so 9 of
> 10 effects are clipped off-screen. Extract VFX BANK and SOUND BANK
> out of BUILD into a dedicated, full-height, internally scrollable Bank
> Inspector tab."

> "Sound effects not playing... Web Audio AudioContext initializes in
> suspended state... Hovering animation clips hijacks the main model...
> Promote Shape & Quality Controls directly into the Top Navigation Bar
> with COMPLEXITY: 5 (Max) as the default."

And the three systems that had no home at all:

> "When pasting or importing multiple documents in AUTO mode (e.g., 3
> models + 4 structures + 2 textures + 1 vfxbank + 1 soundbank), the
> compiler must neither fail on mixed grammars nor render a tall
> vertical wall of cards."

> "Isolating this [folder-wide batch work] into a dedicated top-level
> Studio view gives you deterministic control over recursion depth and
> per-category fulfillment."

> "'Select and export everything I built in the past 3 days'... every
> asset revision needs first-class timestamp metadata... Extend query
> and select / download JSON operations so both the user and AI can
> filter temporally."

Plus the grammar the combat brief demanded - jagged lightning, tapered
slash waves, layered impacts, and a compiler that reports what effects
actually DO.

### What was actually happening

A bank on stage was drawn by the model path's failure machinery, its
controls were the model's controls, and its cue list lived in the last
120 pixels of the BUILD tab. Audio worked only after the browser's
first gesture happened to land before a PLAY. Hovering a clip row
overwrote the main stage's clip mid-inspection. The shape budget
defaulted to complexity 3 and lived three clicks deep in SETUP. A mixed
paste of five asset kinds mangled together when every fence NAMED its
document (the splitter's fence pattern stopped at the first space, so
"```texture rust_plate" matched no fence at all and the whole batch fell
to the fenceless carve). Folder-wide work had no door: no recursion
depth, no audit, no compile order. "What did I build this week" had no
answer that didn't mean reading the tree by eye. And the fx grammar had
no bolt, no ribbon, no layers with millisecond offsets, no over-lifetime
curves - a heavy electric impact was three separate triggers and a
rigid laser rod.

### What was built

* **THE STAGE ROUTES BY WHAT THE ASSET IS.** A vfxbank on stage gets a
  dark studio backdrop (#111418) so additive particles read at true
  luminance; a soundbank keeps its waveform totem - and the bank's own
  SHOWCASE rig loads when the document names one (2026.12.16-5's
  example=, grown up). The dock's model console (VIEW / DISPLAY /
  LIGHT) hides for banks and a TRANSPORT BAR takes its place: play /
  pause / loop, 0.25x slow motion for impact timing, the SHOWCASE HOST
  PICKER (which model, which socket or bone, which clip - the bank's
  own directive, overridable live), TRIGGER ON ANIM EVENT, and the
  ACTIVE STAGE STACK of pinned cues fired together on one beat. The
  demo poses the host rig through the clip and fires the bank's cues at
  the event frames - the same engines the events use.
* **THE BANK TAB.** vfxbank and soundbank left BUILD entirely: a
  full-height, internally scrollable right-dock tab with a fixed header
  (PLAY ALL SEQ, PLAY STACKED, the JSON/WAV export, prefix filter
  pills) and one expandable card per cue - play, loop, + STAGE pinning,
  inline parameter sliders, and the fx mini previews riding 84's shared
  rAF loop. Compound groups render as their own cards with their layers
  and millisecond offsets. The tab auto-selects when a bank is open.
* **THE AUDIO ENGINE IS A SINGLETON.** One shared AudioContext, resumed
  on the session's first pointerdown or keydown - before any cue needs
  it - so the first PLAY is heard, not sacrificed to the autoplay
  policy. And the scrubber now fires the events it crosses: dragging to
  the hit frame lands the hit, exactly like a video player.
* **THE CLIP HOVER IS DETACHED.** Hovering a clip row used to overwrite
  the main stage's clip mid-pose. The preview is its own floating card
  now - a 240x240 renderer with a cloned rig looping the hovered clip,
  its events ticked on its own timeline, muted by default with a
  one-click audition toggle. The main viewport's clip, pose and camera
  are never touched.
* **THE QUALITY STRIP IS IN THE BAR.** CX 1-5 (default 5 - the full
  96-part budget, up from the old default of 3) and the WT watertight
  toggle, in the header, synced to the folder's resolved shape scope;
  hover says WHICH scope governs the number, and clicking writes the
  folder's own scope. The studio-wide style default is complexity 5.
* **MIXED BATCHES, IN DEPENDENCY ORDER.** The document splitter now
  reads a fence that NAMES its document ("```texture rust_plate" was
  invisible to the old pattern - the tag stopped at the first space, so
  a five-fence batch fell through to the fenceless carve and arrived
  mangled, named after its first statement). Named fences, JSON fences
  (a strata.slotmap.v2 block rides the same paste) and bare
  declarations all split correctly; the batch compiles textures first,
  then banks, then geometry, then the slotmap binds onto the models
  that just compiled; and the receipt carries a horizontal type ribbon
  (ALL - TEXTURES 2 - VFX 1 - ... plus grouped PASS/FAIL name chips,
  click-to-inspect, capped at 112px) above the full per-document list.
* **SCOPE & BATCH.** A dedicated top-level view (the header's SCOPE
  door): folder picker, recursion depth (THIS FOLDER / +1 / +2 / ALL
  SUBFOLDERS) with a live matched count, and four isolated sub-tabs -
  SLOTMAPS (the batch bind, previewed per asset), ANIMATIONS (the
  required-clips matrix), VFX & SFX (the policy audit: required
  triggers, palette, particle caps, gain headroom, showcase links,
  broken event references) and STYLE & BUDGET (complexity/part
  ceilings) - plus COMPILE SCOPE: every asset under the folder
  re-verified in dependency order, in place, with the audit's verdicts
  attached. The scope system itself gained shape_controls,
  required_animations (the anim_lock's clear alias), vfx_policy and
  sfx_policy as scoped keys, deep-merged up the closest-scope ladder.
* **TIME IS A FILTER.** The query doors (GET, POST, the plan's query op
  - one implementation) accept modified_within_days,
  created_within_days, date_from, date_to, folder + depth, kind lists
  and sort_by=updated_at_desc. "Everything I built in the past 3 days"
  is one call or one deterministic plan step. The MCP tool set gained
  query_assets and import_texture. And the HIST tab opens with an
  ACTIVITY CALENDAR: a 7-column month grid with kind-coloured dots and
  counts, TODAY / 24H / 3D / 7D quick pills, click-and-drag day ranges,
  and the matching assets as grouped chips with SELECT RANGE, EXPORT
  ZIP and SEND TO SCOPE.
* **THE GRAMMAR THE COMBAT BRIEF DEMANDED.** `showcase <model> [bone=]
  [socket=] [anim=] [loop=]` on both banks (validated against the real
  model - a socket it does not have is reported with the real list).
  `bolt` (jagged midpoint-displaced lightning: segments, jitter,
  branch, flicker) and `ribbon` (a tapered continuous slash wave:
  width_start/width_end, texture=). Over-lifetime curves -
  `ramp=(0:#FFFFFF, 0.35:#1CE8FF, 1:#1E3A8A)`, `size_curve=(0:0.4,
  0.15:1.3, 1:0.0)`, `drag=`, `hitstop_freeze=`. Compound groups:
  `group impact_arc_overload` + `layer flash ... delay=0.01` - one cue,
  layered, with millisecond choreography, on both banks, riding the
  payloads and the exported manifests. The model track's events fire
  group names with fx=/sfx= like any other cue.
* **THE COMPILER REPORTS WHAT EFFECTS DO.** Every fx in a bank report
  carries telemetry: peak particle count, farthest reach in stage
  units, peak luma, a 5-frame ASCII filmstrip and an overlap warning
  when the effect outruns a 96-unit arena. Every sfx cue carries
  peak/RMS dBFS, a clipping PASS/FAIL and a 20-character amplitude
  envelope, measured from the same synth the WAV export renders. An AI
  that cannot see the stage can still tell that speed=150 overshoots.
* **IMAGE-AS-TEXTURE, THE AI'S OWN DOOR.** import_texture (API and MCP
  tool) takes name, folder, image_base64, target and OPTIONAL
  material/emissive PNGs; when the material map is omitted it is
  AUTO-DERIVED from the image's own luminance (height normals from the
  luma gradient, roughness from the luma), so every imported PNG ships
  a PBR pair - and an explicit pair always wins. A pure-stdlib PNG
  decoder reads the pixels (RGB/RGBA/gray/palette, all five filters).
  Slot bindings may now be OBJECTS - `{"tex": "arc_blade_steel",
  "projection": "triplanar", "scale": 1.0, "metallic": 0.8}` - through
  strata.slotmap.v2, the bind modal and every scoped default; the mesh
  payload and the materials sidecar carry the projection and PBR
  overrides to the engine.
* **THE MODEL'S AUDIOVISUAL FOOTPRINT, ON THE CARD.** Every model
  commit carries its compiled counts, and the library cards badge
  `6B - 2 CLIPS - 3 FX - 1 SFX`. The payload carries an audiovisual
  manifest - every fx and sfx the model can fire, inline AND bank, each
  with its clip, timestamp and socket - and the BUILD tab gains an FX &
  SFX drawer with one-click auditions (the bolt fires the effect at its
  socket, the speaker plays the cue).
* **THE PROMPTS TEACH ALL OF IT.** Both bank manuals carry the showcase
  directive, the group/layer choreography, the new kinds, the curves
  and how to read telemetry; model prompts state the shape budget in
  force (complexity 5 of 5 unless the folder clamps it) and banks in a
  scoped folder are told the vfx/sfx policy they must satisfy - the
  same ladder the audit judges against, so the prompt and the verdict
  can never disagree.

### Verified

* `node --check` on every touched module in `ui/js/` - clean.
* `checks/verify_v38_banks_scope_temporal.py`: 63 assertions - the
  grammar suite (showcase, groups, bolt/ribbon, curves, error cases),
  telemetry, the payload/export round trips (showcase resolved against
  a real model with socket fit checks, groups in vfx.json/sfx.json, the
  audiovisual manifest, rich slot bindings end to end), the scope
  ladder and audit, COMPILE SCOPE, the temporal operators, the fence
  splitter and the static wiring of every new surface.
* `checks/verify_all.py` (40), plus the prior rounds' suites re-run
  against the new build: v35 error-center/controls, v36 banks/
  annotations, v37 texture round - all green (two stale expectations
  updated to the new contracts: the bank card's home is the BANK tab,
  the build stamp is this round).
* Live server walk over HTTP: mixed five-kind batch intake in
  dependency order with the slotmap tail, showcase payload + groups,
  scope audit + compile, temporal query, shape-controls ladder,
  imported texture with derived material map served back as PNG.

## 2026.12.16-6 — the texture round: mapping that tells the truth, and paint that goes where you say

### The problem this version is about

The operator's requests, verbatim in substance:

> "WHY IS IT THAT THE MAPPING OF THE TEXTURE IS NOT WORKING PROPERLY?
> It doesn't show any logs or show any progress or show what maps to
> which and so on? The UI doesn't show what it applies to, and then
> there's no error, no logs... and the model itself, even with all 3
> different ways to map the texture, it still doesn't have yet to be
> applied to the mob I have selected. That needs a fix."

And the four upgrades, planned together:

> per-layer metallic=, roughness=, emissive= overrides... a 16x16 ASCII
> pixel-grid block... toroidal/periodic noise (wrap=true)... multi-folder
> texture scope in MAP TEXTURES... plus WHY TEXTURES LOOK GRAINY (never
> use noise or veins on mechanical, armour or mob plating).

### What was actually happening

The slot pipeline worked, and that was the problem: it worked SILENTLY.
applySlotTextures filled a trace array nothing ever read. The slots card
showed only the ASSET'S OWN bindings, so a folder-level binding - the
one actually applying - read as "flat colour" on the card while the
stage textured away under it. A binding whose hex did not match any
colour the model wore (the #1 reason "all 3 ways never apply") produced
exactly nothing. A binding whose texture had been renamed or deleted
vanished server-side with a `continue`. The binding modal made you GUESS
hexes with a colour picker, when the model's own colours were one API
call away. And on the compiler side: metallic/roughness were tile-wide
scalars with no per-pixel override and no emissive channel at all;
painting a real 16x16 icon took dozens of px lines; noise and veins
sampled an unwrapped lattice, so tiles showed grid seams at the edges;
and texture_scope offered exactly ONE folder's catalogue.

### What was built

* **THE MAPPING SAYS WHAT IT DOES.** Every stage build now reports:
  a TEXTURES ON toast ("1 of 2 part(s) textured · abyss_plate · 1
  binding(s) dropped") when textures applied, and - the case the
  operator was owed - when bindings exist but NONE matched, the error
  center opens with the full answer: THE MODEL WEARS (#292F34 x1 body,
  #B89B5E x1 claw), THE BINDINGS NAME (each hex -> texture), and the fix
  (bind a colour the model actually wears). No more silent nothing.
* **THE SLOTS CARD TELLS THE WHOLE STORY.** Each colour row now shows
  the EFFECTIVE binding (the asset's own, else the folder ladder, else
  the studio) with a source chip - OWN / FOLDER STRATA/ARMOR/S2 / STUDIO
  DEFAULT - plus the texture name and its preview thumbnail. Bindings
  whose colour the model does not wear get their own amber section
  ("2 BINDING(S) MATCH NO COLOUR ON THIS ASSET"); bindings pointing at
  a missing texture get a red section with the reason. What maps to
  which, where each one came from, and why anything is not applying -
  all on one card.
* **DROPPED BINDINGS ARE REPORTED, NOT SWALLOWED.** The mesh payload
  carries slotDrops: [{hex, name, reason}] for every binding whose
  texture no longer exists - the card shows them, and they ride the
  apply report.
* **BIND FROM THE MODEL'S OWN COLOURS.** The TEXTURE BINDINGS modal
  gains a COLOURS ON THIS ASSET row: the open model's colours as
  one-click chips (#292F34 x1, #B89B5E x1) - click one to add a binding
  with THAT hex. The wrong-hex mistake, the root of "it never applies",
  is now a click away from impossible. The batch mapping door refreshes
  the slots payload after APPLY, so the card reflects what just landed.
* **PER-LAYER PBR: metallic=, roughness=, emissive= on rect, spot,
  band, px and grid.** The header scalars stay as tile-wide defaults;
  each spatial layer may override per pixel, painting parallel mask
  images that material_map() reads instead of the flat values - matte
  iron (#5a5f66, roughness 0.8) with polished brass rivets
  (metallic=1.0, roughness=0.25) and a glowing cyan filament
  (emissive=0.9) in ONE tile. Emissive exports as its own
  <name>_emissive.png (the material map's RG=normal/B=metallic/A=
  roughness has no room for it). Ranges validated loudly at parse time.
* **THE ASCII GRID: legend + grid.** `legend .=#292F34 r=#B89B5E
  c=#1CE8FF` followed by `grid` and 16 rows of 16 characters paints
  every pixel deterministically in 17 lines - a space leaves the pixel
  as-is so grids compose over the layers beneath. Rows share the grid
  statement's indentation (the DSL's layout, not its pixels); a wrong
  width, a missing row, or a symbol the legend never defined is an
  error naming the line, never a silently skipped pixel. Per-symbol
  painting with grid-level PBR overrides.
* **TOROIDAL NOISE: wrap=true on noise and veins.** The lattice resamples
  with an integer period that divides the tile, wrapping mod M, so pixel
  N lands exactly on lattice point 0 - moss, bark, chitin and concrete
  tile edge-to-edge with no grid seam. Plain unwrapped sampling is the
  default and unchanged; wrap on a non-noise layer is a loud error.
* **MULTI-FOLDER TEXTURE SCOPE.** texture_scope accepts a LIST of
  folders (a bare string still works, becoming the one-entry list): the
  sourcing picker in the bindings modal is now a chip grid - toggle
  several folders on at once, SAVE writes the list, and usable_textures
  offers every texture under ANY of them. A MAP TEXTURES batch spanning
  STRATA/Textures and STRATA/Armor/S2/Textures sees both catalogues.
  Every entry is still validated against the real folder tree.
* **THE MANUAL TEACHES THE GRAIN RULE.** prompt_texture now carries
  "WHY TEXTURES TURN OUT GRAINY": noise and veins are unwrapped lattice
  noise, which reads as muddy pixel static on a 16x16 tile and seams at
  the edges - so NEVER on mechanical, armour or mob plating; build clean
  pixel art from fill + ramp + staggered brick/rect seams + crisp spot
  rivets + hand-placed px highlights, and use wrap=true when an organic
  surface genuinely needs noise. The new grammar (grid, per-layer PBR,
  wrap) rides the same manual with worked shapes.

### Verified

* `node --check` on every module in `ui/js/` - clean.
* `checks/verify_v37_texture_round.py`: 54 assertions - the compiler
  suite (grid parse/paint/error cases, per-pixel material map values,
  emissive mask, torus continuity AND the plain-noise non-wrap
  regression guard, misuse errors), the static wiring (report, sources,
  chips, drops, multi-folder, manual), and the live walk (own + folder +
  studio bindings resolving with named sources, the mesh payload
  carrying the slot texture, slotDrops on a ghost binding, list scopes
  accepted and bad folders refused, a grid texture compiling end-to-end).
* Browser evidence (`docs/round_2026_12_16_6_*.png`): the mob on stage
  with its body textured from a FOLDER-level binding and the TEXTURES ON
  toast; the slots card showing both colours with source chips, the
  unmatched-binding section and the dropped-binding section; the bind
  modal with the worn-colour chips and the multi-folder sourcing chips.

## 2026.12.16-5 — the banks come out of hiding: identity, examples, and the explained source

### The problem this version is about

The operator's requests, verbatim in substance:

> "I don't even know that it's a sound effect, first of all... if it's
> part of a model, the syntax of the sound effects instead of belonging
> to the model, it shouldn't give the error, right? It should have its
> proper stuff and it's supposed to show that it IS a sound effect and
> it shouldn't show the 3D thing, but it should show something
> representing that it is a sound effect or a visual effect... how is it
> that the syntax that the AI is able to generate is able to attach an
> example, a model to use to display the visual effects... the syntax is
> able to allow the AI to select which model from the existing models
> that we have to make as the example."

And on the source view:

> "instead of just showing the source... each of the source components
> show up showing each of the different components. Like this part of
> the code, this line is to shape the blocks of this part of the
> thing... hover on top of it or default have it closed, but if we open
> it, we're able to see the different lines of code and what it
> translates to... we're able to see the visual effects that is
> attached... this animation of attack is using this sort of visual
> effects... just a decorative purpose to be able to understand the code
> a bit more."

Plus, plainly: "the parsing of the vfx/sfx whilst being on the same
line as the model should be handled better... the automatic type
detection should be improved and be tested so that it works most of the
time if not all of the time properly, handling different cases."

### What was actually happening

* A COMPILING bank drew the failure marker on the 3D stage - a dark
  wireframe cube where geometry should be - and the blueprint strip said
  "This revision has no displayable geometry" in amber. A perfect sound
  bank read as a broken asset. "I don't even know that it's a sound
  effect" - because the studio drew it as a failure.
* The sfx track's declaration was strict in a way its own sibling was
  not: `vfxbank x` AND `vfx x` both declared a bank, but `sfx x` errored
  twice ("sfx needs a name and a voice" + "no soundbank declaration"),
  and a bank with no declaration line at all DIED even when every cue
  under it was perfect. Bare `fx ...` statements with no declaration
  didn't even detect as vfx - they fell to the model grammar as
  "unknown statement 'fx'".
* A fence whose first line IS the declaration (` ```vfxbank foundry_fx
  example=press `) never matched the fence extractor - the tag pattern
  stops at the first space - so the declaration line was LOST on
  intake and the bank arrived nameless and example-less. Models only
  survived this because their parser tolerates prose.
* `guess_kind_from_text` had NO sfx vocabulary at all, so the brief "a
  whoosh sound effect" scored vfx (the word "effect" is a vfx hint) and
  "a sound bank of factory cues" scored nothing. AUTO routing sent
  sound work to the wrong grammar.
* A `key` with no bone target crashed the whole compiler with
  AttributeError ('NoneType' has no 'lower') instead of a diagnostic.
* A model's event could only fire fx/sfx defined in its OWN document -
  the banks existed as assets, but "this animation of attack is using
  this sort of visual effects" was impossible: the reference errored as
  unknown.
* The source was code and nothing but code. Which line shapes which
  part, which event fires which effect, which cue a clip uses - all of
  it lived only in the reader's head.

### What was built

* **BANKS GET A STAGE DISPLAY, NOT A FAILURE.** A compiling sfx/vfx
  asset on stage is now one of: THE EXAMPLE MODEL - `example=<model>`
  on the declaration (or an `example <model>` line in the body) names
  an existing model asset, the stage loads THAT mesh and the bank plays
  against it; or THE STAND-IN - a waveform TOTEM for sound (nine
  cyan bars that idle-bob and JUMP when a cue plays, on a dark slab)
  and an EMITTER for effects (a spinning amber ring, a glowing core on
  a plinth that flares when an effect fires). The bank card says which
  model the example resolved to - or says in amber that the name
  matches no asset. The blueprint strip says what the asset IS instead
  of complaining it has no triangles. A real failure still shows the
  failure marker; a bank never does again.
* **THE DECLARATIONS ARE LENIENT NOW, BOTH TRACKS SYMMETRICALLY.**
  `soundbank x`, `sfx x` (one bare word after the keyword - mirrors
  `vfx x`), `vfxbank x`, `vfx x`, `fx x`: all declare. A bank with NO
  declaration line is named after its first cue/effect with a warning,
  not killed with an error. Quoted example names keep their spaces
  (`example="steam engine"`). The fence extractor understands a
  declaration riding the fence's first line, so `example=` and the bank
  name survive intake.
* **AUTO TYPE DETECTION: sfx vocabulary exists, and it is tested.**
  `fx` joins the declaration keywords (a bare `fx x ring` document IS a
  vfx bank); the sfx signature matches `sfx`/`cue` lines; and the brief
  guesser has sfx hints of its own with "sound effect" resolved BEFORE
  scoring so the vfx hint word "effect" can never steal a sound brief.
  The regression suite walks 23 shapes: every declaration spelling,
  bare-statement banks, example params and statements, models with
  inline sfx/fx, cross-asset references, and the brief guesses.
* **MODELS REUSE THE WORKSPACE'S BANKS.** compile_source now takes the
  workspace's bank vocabulary (storage collects every bank asset's
  resolved fx/sfx on each compile), so an event's `fx=slam_shock` may
  name an effect that lives in a BANK ASSET - it compiles, and the mesh
  payload MERGES the bank's own numbers in (with fxSources/sfxSources
  provenance saying which bank each name came from). The viewport fires
  the real thing. A typo still errors; a bank name never does. The
  /api/prompt route tells the model AI which effects and cues exist
  ("prefer an existing one over re-inventing it") and tells bank AIs
  the workspace's model names so example= names a real asset.
* **THE EXPLAINED SOURCE** (`ui/js/101-source-annotations.js`). The
  committed HEAD well gains a SOURCE / EXPLAINED toggle (persisted).
  EXPLAINED keeps the full colouring and adds, per line: a small type
  badge, a hover tooltip, and a click-to-open translation - parameters
  in plain numbers ("8 × 12 × 4 px", "90° left (Y)", "t=0.3s"), and
  cross-references: an event's row names the fx and sfx it fires and
  WHICH BANK they came from; an effect's row says which clip's event
  fires it (or that nothing does); a bank's declaration row carries its
  example model. Default: CLOSED, exactly as asked; EXPAND ALL /
  COLLAPSE ALL for the impatient. Purely decorative - nothing in the
  compile path reads it.
* **THE KEYFRAME CRASH IS A DIAGNOSTIC.** `key t=0.2 rot=(0,90,0)` with
  no bone now says "keyframe has no bone - say which joint it moves"
  with a fix example, instead of dying with AttributeError; the
  suggester is None-safe everywhere.
* **THE STAGE REBUILD IS RE-ENTRANT.** The bank display awaits a second
  fetch (the example model), so two overlapping rebuilds could
  interleave and drop a stale display onto a new asset's stage. Every
  rebuild owns a generation number; an await that resolves after a
  newer rebuild started simply stops.

### Verified

* `node --check` on every module in `ui/js/` - clean, including the new
  101 module.
* `checks/verify_v36_banks_and_annotations.py`: 23 parser/detection
  assertions (declaration spellings, example capture, brief guesses,
  the keyframe diagnostic, library-resolved fx refs), a live server
  boot, and the 15-step end-to-end walk (create model, compile bank
  with example, example resolution in the mesh payload, cross-asset fx
  compile + merged defs + provenance, prompt vocabulary, lint).
* Browser evidence (`docs/round_2026_12_16_5_*.png`): the press model
  on stage as foundry_fx's example (no warning panel); the emitter
  stand-in for an example-less bank; the waveform totem for a sound
  bank (mid-pulse); the EXPLAINED source with cross-referenced
  annotations open.

## 2026.12.16-4 — the error center, and every error becomes usable

### The problem this version is about

The operator's requests, verbatim in substance:

> "the error handling, it's kind of good but at the same time really
> bad... there is the error notification showing what the error is,
> but it is ineffective in the sense that I am unable to use it... I'm
> unable to even select it with my mouse... there's no copy button...
> It just shows up for 5 seconds. It's just like a decoration. But in
> reality those errors are key to making sure that the AI on the next
> iteration is able to fix that... it needs its own dedicated panel in
> which it shows, it doesn't go away until the user clicks a button to
> minimize it... and it has a button to copy it... I needed so that
> this is applied to ALL error handling, so none should just be that
> notifications... I'm able to copy it and then I'm able to direct back
> to where the error is coming from and I'm able to put the response,
> the fixed response on there... a history of errors... where is it
> coming from and how am I able to fix it."

Plus, in the same breath: the source editor "is not utilizing the Y
axis properly", a dim/shadow look struck the wrong areas (the COMMITTED
one may read dim, the editable one must be bright, and pasting a
settings reply must never inherit the dim), the colouring "doesn't
cover all of the inputs", the tab system "sometimes just doesn't go
onto the list of tabs properly" (folder settings especially) and "if
it's even possible, just save it - I want to refresh and those tabs
stay open", the history is "very messy" (a paste glyph rendering as
literal text, no grouping, no filters), the changelog "is just one
whole long text" instead of versions you can pick and fold, the
controls need a place where "E does what" and can be changed, and the
scene stage "can't release" a grabbed item that "keeps going far away"
(no arena), with no way to rotate and a save/timeline view leaking raw
JSON ("this value equals 16").

### What was actually happening

Errors died as 3.2-second toasts: unselectable, uncopiable, forgettable
- and window.onerror / unhandledrejection never surfaced at all. The
settings appliers reported into the same void. The source editor's
syntax mount replaced the flexible textarea with a block wrapper, so
the editor stopped growing with its rail; a highlighter failure would
have left transparent glyphs (invisible text) instead of a fallback;
and several JSON paste surfaces (batch customize, batch mapping, plan
paste, batch-fix answer, session plans, prompt palette) were never
mounted at all. Tabs: only MINIMIZED tabs survived a reload, the
settings tab re-opened the bare relay dialog instead of the settings
PAGE at its scope, several runtime windows had no safe opener (so a
restored chip died as TAB UNAVAILABLE), and the chip title fallback
grabbed whatever bold text came first - the "text tab". History was one
flat undifferentiated list with a broken glyph. The changelog poured
230 KB through one markdown pass. Scene drags began on pointerDOWN with
no threshold, no per-event bound, no arena and no way to let go. The
timeline rendered step targets with JSON.stringify.

### What was built

* **THE ERROR CENTER** (`ui/js/99-error-center.js` - the new tail module
  before boot). A docked drawer, bottom-right, above the dock: an error
  SLIDES IT OPEN and it STAYS OPEN until the operator minimizes it. No
  timer kills an error again. Every entry carries: the full detail in a
  SELECTABLE monospace block, WHEN, WHERE (the surface it surfaced on,
  captured from the topmost open window), and doors - COPY (title +
  time + source + detail, formatted for an AI), GO TO SOURCE (reopens
  the window it came from), PASTE A FIX (surfaces that round-trip
  provide their own door; the settings AI wells re-open themselves,
  scroll into view and focus the paste box), DISMISS (explicit, per
  entry, into HISTORY). History keeps the last 100 in localStorage and
  is searchable; every history entry can still be copied or revisited.
  COPY ALL hands over every visible error at once. MUTE stops the
  auto-open (errors still land; the badge still counts).
* **COVERAGE IS TOTAL BY CONSTRUCTION.** `toast(..., 'err')` is wrapped,
  so every error site the studio already has feeds the center with zero
  per-caller work; 'warn' notes land in history silently;
  window.onerror and unhandledrejection land too. Duplicate bursts
  collapse into one entry with a count. The settings whole-document
  applier and the inline AI paste wells upgrade their reports with real
  sources (`settings · animLock @ dir:mobs`), a GO TO SOURCE that
  reopens the settings page at that scope, and a PASTE A FIX that
  reveals their own well - "the paste is still in the box, untouched".
* **THE SOURCE EDITOR USES ITS COLUMN.** A wrap that replaced a
  flexible textarea now carries `db-stretch` (flex: 1 1 auto + the
  textarea back to flex), so the SOURCE editor grows with the rail
  instead of sitting 220px above empty space; small paste wells are
  untouched. The VISIBILITY GUARANTEE: a highlighter failure now falls
  back to escaped plain text - the worst case is monochrome code the
  operator can read, never invisible text. The COMMITTED HEAD well reads
  dim by design (grey tokens, muted gutter, dashed divider) while the
  working draft stays bright - dim means "view only", exactly the
  semantic the operator asked for. Six more paste surfaces are mounted
  (`data-db-lang="json"`): batch customize, batch mapping, plan paste,
  batch-fix answer, session next-plan, prompt palette.
* **TABS THAT SURVIVE AND COME BACK.** Tabs that were simply OPEN when
  the page closed now return after a reload as dormant chips in the bar
  (one click restores each; never a wall of auto-opened modals) - the
  preference is the settings page's new RESTORE TABS toggle. The
  settings tab re-opens through `openSettingsTab`, which lands on the
  settings PAGE at the scope the operator last edited. Five runtime
  windows gained safe openers (versions, action matrix, history log,
  import ledger, batch workshop) plus CONTROLS, so a restored chip can
  no longer die as TAB UNAVAILABLE. The title fallback prefers a real
  heading, then a `*-title` element, capped at 30 chars - no more
  unnamed "text tabs"; four runtime windows gained proper chip names.
* **THE TIDY JOURNAL.** History rows are grouped by day (TODAY /
  YESTERDAY / the date), every row carries a colour-coded kind chip and
  a matching left rail, and a filter row narrows by text, by kind
  (multi-toggle chips) and by applied/undone. The intake row's broken
  `paste` glyph (rendered as literal text) is now `content_paste`.
* **THE CHANGELOG AS VERSIONS.** The markdown is cut on its `##`
  headings: one collapsible card per version, a chip strip to pick one
  (ALL expands everything), the CURRENT BUILD highlighted, tagged
  "THIS BUILD" and expanded first. Quote lines render as quotes.
* **THE CONTROLS PANEL** (`ui/js/100-controls.js`): every key and mouse
  gesture on one page, grouped (GLOBAL / LIBRARY / SCENE MODE /
  VIEWPORT / TEXT), searchable - and the scene keys are REMAPPABLE
  (REBIND: press a key, it stores and works at once; RESET restores).
  Bindings live in `designbridge.keys.v1`; `dbKeyFor()` is the one
  reader. Reachable from the command palette and the scene panel's
  "all controls" link; it joins the window system as a tab like every
  popup.
* **THE SCENE STAGE RELEASE CONTRACT.** A click SELECTS; the drag starts
  only after 6px of movement, so nothing teleports onto the cursor.
  One pointer event can move an item at most 30 units, so a
  grazing-angle raycast can never fling it ("it keeps going far away").
  The ARENA: a settable radius (default 150, persisted per browser,
  input + SET in the scene panel) with a visible amber boundary ring on
  the floor; drags, nudges and typed positions all clamp to it.
  Clicking empty floor releases the selection; ESC releases the drag or
  drops the selection. Rotation exists where you are: Q/E turn the
  selected item (Shift = 5°), plus ↺/↻ buttons beside the
  turn field; arrows nudge; +/- scale; DEL removes - all documented in
  CONTROLS, all remappable.
* **MULTI-PLACE in the scene picker**: MULTI ticks cards (green check
  badges), the bar counts them, PLACE ALL drops every ticked asset in
  one go - "loading multiple models at the same time" as a picker mode
  instead of a click-per-asset marathon.
* **THE JSON LEAK FIXED.** A timeline step aimed at a single number used
  to read `to {"value":16} over 2s`; the detail renderer now says
  `to 16` (or `to 4, 0, 9` for a vector) - no raw JSON in the
  operator's face.

### Verified

* `node --check` on every module in `ui/js/` - clean, including the two
  new ones.
* `checks/verify_v35_error_center_and_controls.py` walks the wiring:
  module registration in index.html, the toast wrap, the drawer's doors,
  the tab restore path, the arena clamp, the remap store, and the
  build-stamp / BUILD_ID / CHANGELOG-head triple match, plus a live
  server boot and health check.
* Browser evidence (`docs/`, `download/round_2026_12_16_4_evidence/`):
  the drawer open with entries + COPY / GO TO SOURCE / DISMISS and
  selectable detail; the GO TO SOURCE door reopening the settings page;
  the versioned changelog with its chip strip; the grouped, filtered
  history; the CONTROLS panel; the scene stage's arena + MULTI picker
  with ticked cards; the restored-tab chips after a reload; the source
  editor filling its column.

## 2026.12.16-3 — the manual packer (many manuals, one prompt, one way)

### The problem this version is about

The operator's request, verbatim in substance:

> "Make sure we have the feature to copy the prompts for anything
> related to the GENERATION of something - so the prompt can be given
> to an AI so it generates the correct syntax. It should be PURELY for
> guiding how to create the model or how to create texture and stuff.
> This should be SEPARATE from the main edit and input cassette thing
> on the left panel - its own prompt panel where you can select a bunch
> of things to include, like manuals for multiple things, combined into
> ONE prompt that includes everything requested. We assume the user's
> AI already knows the context, so the system shouldn't expect anything
> in return. And make sure there's a prompt and JSON for the MOVING of
> items - searching 'moving' or 'move' finds nothing related to the
> cut/copy-by-JSON feature."

### What was actually happening

Every prompt surface in the studio was a ROUND TRIP: the shelf copies a
prompt, the AI answers, and the answer goes back through a paste door.
There was no way to say "here is the reference material, full stop" to
an AI chat that already has the context. And the complaint about
"move"/"moving" was accurate: the clipboard feature (Ctrl+C / Ctrl+X /
Ctrl+V for assets and folders - where cut+paste MOVES and copy+paste
duplicates, plus the `/api/assets/move`, `/api/assets/copy` and
`/api/folders/move` JSON endpoints) existed since 2026.12.5-2, but no
prompt anywhere taught it, and no prompt surface matched those search
words.

### What was built

* **THE MANUAL PACKER** (`ui/js/98-prompt-panel.js`, its own modal -
  deliberately NOT part of the left slab's build loop or the input
  cassette). Tick the manuals to combine - each is a row, so STYLES and
  ANIMATIONS are included or left out exactly as asked - plus an
  optional operator note that rides at the very end. ONE combined
  prompt comes out, with a live `N manual(s) · X chars · ~Y tokens`
  count, a READ preview, and one big COPY button.
* **ONE-WAY BY DESIGN.** The panel has no reply box and no paste door;
  its header says so (`ONE-WAY · NOTHING COMES BACK`), the copied
  prompt's own header tells the receiving AI the same, and no code path
  accepts an answer to it.
* **THE MANUAL REGISTRY** (`studio/prompt_manuals.py`): 16 context-free
  manuals in 4 groups - FOUNDATIONS (system briefing, brief writing,
  lighting & units, feature briefing), ASSET GRAMMARS (models, props,
  textures, structures, flora & botany, sound banks, vfx), MOTION &
  LOOK (animations & clips, styles & locks), THE LIBRARY & WORLDS
  (MOVING/CUT/COPY, world ops, every-JSON tools). Every text is re-used
  from the same single sources the round-trip prompts use - the world
  vocabulary was split into `world_vocab_block()` so there is still
  exactly one copy of it - so a manual can never drift from the real
  prompt.
* **THE MOVING MANUAL, closing the search gap.** A complete reference
  for moving items: the keyboard contract (cut+paste = move,
  copy+paste = duplicate, folders whole, Ctrl+Z undoes), the three JSON
  endpoints with their exact request/reply shapes, and the plan ops
  (`folder`, `move`, `copy`, `move_folder`, `rename`) an AI answers
  with. Its keywords - move, moving, relocate, reorganize, transfer,
  cut, copy, paste, clipboard - make it findable by the words the
  operator actually typed.
* **THREE DOORS, ALL LEADING OUT.** The PROMPTS tab card (violet, next
  to the shelf), a shelf row whose text names "moving items (cut /
  copy / move by JSON)" so the shelf's own search matches "move" and
  "moving", and a command-palette entry. The selection and note persist
  in localStorage; ticking a row repaints that row only, so the scroll
  position never jumps (the 12.16-2 lesson).
* **API**: `GET /api/manuals` (the registry with honest per-manual
  sizes), `POST /api/manuals/build` (ids + note -> one prompt, with a
  section manifest and the char/token counts).

### Verified

* `python -m py_compile` clean on the touched modules; `node --check`
  clean on the touched JS.
* Live server: `/api/manuals` lists 16 manuals; `/api/manuals/build`
  combines in registry order, includes the moving JSON endpoints
  verbatim, and rejects an empty selection with a 400.
* Browser: the panel opens from all three doors, "move" and "moving"
  in its filter find the moving manual, styles/animation tick in and
  out, the combined prompt copies, and the shelf search matches the
  packer row for "move"/"moving".
* The full cache-bust chain bumped together (`?v=2026.12.16-3` on every
  script and the stylesheet, `DB_BUILD`, the header build stamp), per
  the 12.16-2 rule.

## 2026.12.16-2 — the clip picker keeps the wheel (scroll and click, fixed)

### The problem this version is about

The operator's report, verbatim:

> "IM UNABLE TO SCROLL TO THE LIST OF ANIMATIONS BECAUSE IT'S NOT
> FOCUSED ON THEM — THE SCROLL FUCKING ZOOMS IN AND OUT. Make sure that
> when I open the popup thing it should be able to interact with the
> scroll properly and click properly."

### What was actually happening

The clip picker (`82-clip-picker.js`, the popup behind every animation
door: the dock's clip chip, the scene actor's picker, the world's
placed-asset picker) opened fine — and then committed suicide on the
first wheel tick:

1. The popup's root is its own scroll container
   (`overflow-y-auto`, `max-h 62vh`), so wheeling over the rows
   scrolled the list one notch. So far, correct.
2. But `scroll` events don't bubble — and the picker had registered
   its "the page moved, close so the popup doesn't drift" listener on
   `window` with **capture: true**, which sees scroll events from
   EVERY element, including the popup itself. One notch of list
   scrolling = "the page moved" = the popup closed itself, instantly.
3. The popup had opened upward from the dock chip, so it was sitting
   over the 3D viewport. The moment it closed, the cursor was over the
   bare stage — and every further wheel tick hit the viewport's zoom
   handler. Scroll the list → popup vanishes → camera zooms in and
   out. Nothing was "focused on the animations" because the list kept
   destroying itself, and clicks died with it (the popup was gone
   before there was anything left to click).

### The fix (three layers, one promise: the open popup owns the wheel)

* **THE SELF-SCROLL GUARD** (`82-clip-picker.js`). The capture-phase
  scroll listener stays — a scroll of the page or of the panel an
  anchor lives in still closes the popup (a fixed popup whose chip
  scrolled away is litter) — but a scroll whose target is INSIDE the
  popup is the list being used, and it is ignored. Scrolling the list
  can no longer close the list.
* **THE POPUP TAKES FOCUS ON OPEN** (`82-clip-picker.js`). The root
  gets `tabIndex=-1` and focus when the picker opens, so the wheel AND
  the keyboard (arrows, PgUp/PgDn, Home/End) drive the clip list —
  input ownership without a focus ring. This is the literal "it's not
  focused on them" complaint, answered.
* **OVERSCROLL CONTAINMENT** (`studio.css`, `#clip-picker-pop`).
  `overscroll-behavior: contain` means a wheel that runs past the top
  or the bottom of the list stops there; the scroll never chains to
  whatever sits under the popup, so the stage behind it never sees a
  single tick of it.

### The belt-and-braces behind it

* **ONLY THE STAGE'S OWN SURFACE ZOOMS** (`05-stage-core.js`). The
  viewport's wheel handler now zooms only when the wheel actually
  started on the bare viewport or its canvas — a wheel that started on
  any overlay mounted inside the stage (now or in any future round)
  belongs to that overlay, not the camera. The clip picker lives
  outside the viewport so this guard is not what fixes it — it is the
  promise that the class of bug cannot come back through the front
  door.
* **CACHE BUSTING, ALL THE WAY** (`ui/index.html`). Every `<script>`
  tag and the stylesheet now carry `?v=2026.12.16-2`. The 12.16-1
  round shipped edited JS files under the old `?v=2026.12.15-4`
  query, which meant a browser could serve the previous round's cached
  JS for a freshly unzipped bundle — exactly the "I'm reading about a
  fix that isn't in my page" trap the build-stamp tooltip warns about.
  The whole chain bumps together from now on.

### Verified

* Wheel over the open popup: the list scrolls, the popup stays open,
  the camera does not move (`e.defaultPrevented` false for a wheel
  dispatched on the popup; the viewport handler never runs).
* Wheel on the bare viewport: zoom still works exactly as before
  (`e.defaultPrevented` true from the viewport's own handler).
* Scroll of a panel that is NOT the popup (the old close-on-drift
  behaviour): the popup still closes — the guard only exempts the
  popup's own list.
* Click a row: the clip is picked, the chip names it, the popup
  closes. Escape and outside-pointerdown still close it.

## 2026.12.16-1 — the ask row, the unmapped updater, the complete world view, and split-file copies

### The problem this version is about

The operator's round report, verbatim in essence:

1. "the copy prompt for the texture mapping doesn't even show the list
   of textures that is from the selected folder to search for, and it
   should also give the colors that are used by the models so that it's
   able to generate the proper mapping following the design... the color
   thing and the showing the textures is optional, but the default
   should be that it shows the textures from the selected folder. there
   needs to be those two toggles."
2. "there needs to be a feature to update the mapping for those that
   hasn't yet been mapped to those textures. so for instance if we just
   copied something into the folder and now it's all new and has not
   been mapped yet, it should be able to be automatically mapped with a
   button that updates them, and it should also give a prompt asking
   whether we want to update the thing immediately."
3. "the improvements on the world generation feature: it should have the
   complete viewing, and the feature to split the response into multiple
   files so that it's not too big a file. the automation feature should
   be able to split the response from the system to give back to the AI
   in the form of multiple txt files that have a maximum of X words or
   characters, customizable from the settings."

### 1. THE ASK ROW - the two toggles and the selected folder

The texture-mapping prompt (`/api/slotmap/prompt`, every door that
copies it) now says WHICH folder it speaks for and carries two operator
toggles:

* **THE FOLDER'S TEXTURES** (default ON): the prompt lists the textures
  of the SELECTED folder - the texture library's own picker (`texScope`),
  falling back to the open asset's sourcing scope. The section header
  names the folder: "TEXTURES YOU MAY NAME - from the selected folder
  `mobs/` and everything under it". Off: the AI is told the list was
  left out and to ask for it rather than invent names (an invented name
  is dropped and the colour stays flat).
* **THE MODELS' COLOURS** (default ON): the per-asset colour slots -
  what lets the AI follow the design. Off: a much smaller prompt; the
  assets are listed by name and the AI is taught the `inspect` plan op
  (`{"op":"inspect","assets":["<name>"]}` returns the colour slots) so a
  reply still binds by real hex.

The toggles live in the batch mapping modal's ask row with a folder
picker (the same one the texture library uses - one voice across the
studio), persist with the rest of the settings
(`slotmapPromptTextures` / `slotmapPromptColours`), and every door -
the shelf, the modal, the library's ASK THE AI - reads the same values.

### 2. THE UPDATE-THE-UNMAPPED ROUND

A model copied into a folder arrives with every colour flat. The
folder's defaults and the siblings' own bindings already know what most
of those colours MEAN, so the studio can bring the new asset into the
design instead of waiting for a manual round:

* `/api/slotmap/unmapped` (read-only): which models/props have colours
  no binding covers (own meta or any scope default), and for each a
  SUGGESTION - the texture the rest of the library binds that same
  colour to (majority vote across scope defaults and asset bindings).
  Also reports the textures nothing wears yet (the "just imported"
  list).
* `/api/slotmap/automap` (preview / apply): builds the same
  strata.slotmap.v2 document the AI round would answer with - only the
  colours that carry a suggestion - and runs it through the SAME
  plan/apply machinery the paste door uses. A colour with no suggestion
  stays flat and is reported, never guessed at.
* The batch mapping modal shows the row ("N asset(s) with unmapped
  colours - M can follow the mapping the library already agreed on")
  with an UPDATE THE UNMAPPED button; the flow is preview -> confirm ->
  write, the same gate every mapping door uses.
* THE ASK: when something NEW lands unmapped - a texture import, an
  intake round, a boot after assets arrived - the studio asks once,
  "UPDATE THE UNMAPPED NOW?", and only when the unmapped set CHANGED
  since the last ask (a signature is kept in the settings, so it never
  nags on every boot). Answering yes runs the same previewed flow.

### 3. THE COMPLETE VIEW - the world prompt carries the actual map

The world prompt used to carry only per-material counts, so an AI asked
to EXTEND a place could not see the place. The world panel gains a
WORLD VIEW row (COMPACT / COMPLETE, persisted like ASSET LIST):

* COMPLETE sends the block map with the prompt doc; the server builds a
  layer-by-layer, run-length-encoded view ("y=0: z=0: x0-2 grass |
  x3 stone", a non-cube form named after its material) with the
  bounding box stated first and a 16,000-character cap - past the cap
  the remaining rows are named and the AI is told to ask in bands, not
  guess. A 20,000-block world costs about 16k characters.
* The WHAT'S IN THE PROMPT manifest measures the view section like
  every other section, so the cost is visible before the copy.
* COMPACT is the default and behaves exactly as before.

### 4. BIG COPIES, SPLIT INTO FILES

One giant paste is its own failure mode - chat UIs truncate, clipboard
writes die quietly, and the AI loses the tail. Every copy that goes
back to the AI now goes through `copyBigTextForAi()`:

* Under the setting's maximum: the ordinary clipboard copy, unchanged.
* Over it: the text is cut into numbered `.txt` files
  (`<label>_part01of04_<timestamp>.txt`), each with a "PART k OF n"
  header, downloaded together, and part 1 ALSO lands on the clipboard
  so the round can start immediately. Cuts never break a word, and
  prefer a line boundary - the natural seam of these documents.
* The settings (ENGINE & RELAY page, new card): SPLIT WHEN OVER THE
  MAXIMUM (on by default), COUNT BY characters or words, MAXIMUM PER
  FILE (default 20,000 characters). Persisted to the SQLite store with
  the rest of the settings.
* Wired into: the SESSION CONTEXT and the LATEST REPORT (the automation
  loop's copy-backs), the CONTEXT PACKAGE (AI loop step 1), the page
  reports and the relay prompt in the plan runner, and the world prompt
  (where the COMPLETE view can make it big).

## 2026.12.15-4 — the creator's round: spatial textures, per-face tiles, the live compiler, and leaner AI rounds

### The problem this version is about

The operator's round report, verbatim in essence:

1. "the texture has always been like random and like the AI has no full
   control of it. so like we need to make so that the AI is able or the
   feature allows for the AI to customize where the color changes are
   and like for example making a grass block texture where the texture
   is sort of different for each side."
2. "the ui of the code preview and the code editor is like really bad
   since it doesn't have any vertical. it's being like tightly packed
   there and it's not utilizing the space properly."
3. "make a compiler maybe that can show the errors real time."
4. The relay-AI feedback: blind guessing of asset names, 7,000+-character
   `inspect` dumps, FAILs that never say why, and no way to keep CAD
   boilerplate out of a prompt that does not need it.

### 1. THE SPATIAL TEXTURE LAYERS - every boundary where the author says it is

Four new texture layers put exact placement in the grammar (designbridge.py):

* `band y=a..b` / `x=a..b` - a stripe over EXACT rows, with `edge=crisp |
  jagged | soft` and `amp=N`: jagged displaces the far edge by +/-N
  pixels per column, deterministic. The grass-side lip in one line.
* `spot at=(x,y) r=R [edge=soft]` - a disc at exact coordinates.
* `rect x= y= w= h=` - an exact rectangle. `px at=(x,y)` - one pixel.
* `ramp stops=(0:#.., 0.5:#.., 1:#..) dir=v|h|d` - a real multi-stop ramp.
* `only=<region>` on noise/scatter/veins/dither, where a region is
  `top:R`, `bottom:R`, `left:C`, `right:C`, `y=a..b` or `x=a..b`.

Every one of them is validated LOUDLY at parse time with the line number
and a FIX - a bad range is an error, never a silently widened region.
The multi-token tuple join (`stops=(0:#.., 0.5:#..)`) is handled by the
parser, so spaced tuples are one value, not four tokens.

### 2. FACES - one texture, a different tile per side of the block

`face up` / `face side` / `face down` split a texture document into
per-face stacks (aliases top/bottom/north/south/east/west/lateral all
map in). A face does NOT inherit the base stack. A faces texture:

* exports `<name>_up.png`, `<name>_side.png`, `<name>_down.png` (+ @16x
  + materials) instead of one misleading tile; the recipe carries a
  `faces` map (strictly additive - a faceless document is byte-identical
  to before, and `--audit` stays 100%);
* previews as one strip, its faces side by side (up | side | down);
* serves each face at `/api/preview/<pid>/<cid>/<face>`;
* binds PER FACE in the viewport: `applySlotTextures` buckets triangles
  by colour AND signed-normal face class (+Y up, -Y down, else side), so
  the grass box wears grass on top, the jagged lip on its sides, dirt
  underneath. A face the document does not declare stays flat colour -
  it never borrows another face's tile.

The report paints every face back with its own palette and luminance
preview, and `prompt_texture` + the texture GOTCHAS teach all of it,
with a worked grass-block example.

### 3. THE CODE SURFACE EARNS ITS VERTICAL

One IDE metric set for every mounted editor (12.5px / 1.7 line / real
padding), regardless of the caller's cramped utility classes; soft wrap
ON in the overlay (the backdrop wraps exactly where the textarea wraps -
  no horizontal squeeze in the narrow right rail); the read-only wells
  are taller with their own scroll. The SOURCE tab is rebuilt around
  the editor: live status on top, the editor in the prime space, the
  committed HEAD below with a fold toggle (HEAD ▾ / HEAD ▸).

### 4. THE LIVE COMPILER - errors while you type, from the only judge

`POST /api/lint` runs the REAL compiler on a draft, in memory, pure
(nothing saved), and returns its diagnostics with line numbers. The
SOURCE tab wires it to the DIRECT EDITOR: a LIVE chip (PASS + bounds /
  N errors / compiling / offline), a diagnostics panel (every error
  with its FIX; click a row to jump to its line), and red rails on the
  bad lines inside the editor itself. The botany editor gets the same
  rails. Because it IS the compiler that will judge the commit, the
  live view can never disagree with COMMIT EDIT.

### 5. LEANER AI ROUNDS - the relay feedback, answered

* **The context manifest**: every `strata.context.v1` package (entry and
  task stages) now carries a compact whole-library manifest -
  `name|track|status|bounds|folder`, one line per asset, capped with an
  explicit marker. No more blind-guessing asset names or inventing
  discovery commands; live-built per request, never baked.
* **inspect**: source is OPT-IN (`"source": true`); a FAIL now carries
  its ACTUAL error messages (`errorMessages`), never just a count.
* **Feature chips**: `features: [...]` on any prompt payload gates the
  optional modules - `anim_clips_events`, `lut_12_style_lock` (style
  lock + slot bindings + texture catalogue),
  `voxel_scale_anchors` (humanoid 16x34x12, block 16x16x16, door
  16x32x8). ABSENT = today's behaviour; PRESENT = only the named
  modules ride. The track grammar is NEVER a chip - one grammar per
  track, never mixed. The PROMPTS tab carries the chips as toggles.

### Verification (all green, fresh workspace)

`verify_v34_creator_round.py` 34/34 (the grass block end to end: three
face tiles at exact PNG dimensions, the per-face binding payload, lint
on bad texture/model/structure, the manifest, inspect's opt-in source
and errorMessages, chip on/off exactness) - `verify_all` 40/40 - e2e
`.5-2` 41/41, `.5-3` 32/32, `.5-4` 16/16 - v32 40/40, v33 55/55 -
world-expr 52/52, geometry policy, prompt ops, filing options, model
prims, geometry - `--audit` 18/18 (byte-compat holds) -
`patch_tailwind_fallback.py --check` 0 - browser-driven at
1280/1366/1920/2560: zero console errors, the live chip judging a real
draft (2 errors listed with FIX lines, red rails on both lines, click
  jumps to the line), the per-face viewport binding (3 face-class
  buckets, all mapped), chip toggles changing the compiled prompt, and
  ZERO interactive overlaps at every width on boot and with the
  SOURCE / PROMPTS / REPORT tabs open.

## 2026.12.15-3 — the console earns its space: global popovers, generic lighting, the bindings studio, and IDE colour

### The problem this version is about

The operator's round report, verbatim in essence:

1. "there's so much space on the bottom center console, which is just
   the playing panel thing... the drag to scrub thing. It's too big...
   if there's nothing that we need to put there, that's just empty
   space, then we should just make it a bit smaller."
2. "the dropdown just sinks behind the thing... it's on the container,
   but it can't get out. It's behind the container, so nothing shows up
   properly... The pop-up needs to be separate... globally, a free
   absolute position."
3. "there's the still lighting system that still shines on the textures
   and we have no control of the lighting system because the view
   setting... is replaced with the view texture settings... the lighting
   and stuff should be able to be generic, so it should be available for
   all of the types... maybe put it on the bottom."
4. "on the use asset... it's very much too vertically tall... it doesn't
   fit on the UI vertically. We need a scroll system, a proper scrolling
   system. Especially if I select a folder... it's going to add more
   height."
5. "when I click the AI thing, it pops up, but it's... too in the back
   of the layer... that pop-up is above the pop-up of the AI... the Z
   layer needs to be way more on the front, in front of the studio
   settings."
6. "this scope bindings... I don't really understand anything... it's
   just empty... there's some descriptions, but I don't really
   understand" + "there's no buttons to copy a prompt or paste JSON...
   the AI button for the scope bindings" + "the ability to select a
   scope in which which texture to select out of, from like which
   folder... because the AI is going to go blindly with all the textures
   in different locations."
7. "add a proper syntaxing coloring... the bone or like the model or
   like the box would have a different syntax and a different color...
   like JetBrains IDEs... not only the JSON but also the syntax that we
   have over here on the design bridge."
8. "there's the viewing, which is the angles, and then the other one
   which turns on the structure mode... Those are two separate things."

### A. The global popover layer — popovers that can never be clipped or buried (`94-poplayer.js`, new)

The dock's VIEW dropdown was MOUNTED INSIDE the dock pill, and the pill
is overflow-hidden on purpose - so the popover opened and half of it was
clipped away: the sinking dropdown. The fix is architectural: ONE fixed,
pointer-transparent host at the end of <body> (#db-pop-layer, z 460)
whose panels are placed against their anchor's real screen rectangle
when they open - viewport-clamped, flipping below when there is no room
above, following resize, closing on outside pointerdown, Esc, AND the
moment any modal opens over the console (an orphaned popover above a
fresh modal is floating chrome). The panels keep every element id they
always carried, so every existing wire survived the move untouched.

### B. Three console doors, one job each — and the angles are no longer the surface

The old single VIEW popover mixed two different questions, and the
operator called it: the camera ANGLES and the SURFACE toggles "are two
separate things." The dock's left end is three doors now:

- VIEW - ISO / FRONT / SIDE / TOP + reset framing. Nothing else.
- DISPLAY (new) - the surface: STRUCTURE (the bones), LIT, BORDERS,
  MEASURE, ROTATE, FLOOR - six tiles in a grid, lit when on, a pick
  closes the popover (a toggle is a decision).
- LIGHT (new) - the sun (direction, height, sky, the source marker) and
  the display's own illumination (exposure, sun power, the LIT lift and
  curve). GENERIC: it shows for EVERY kind - a texture's display form is
  lit by the same sun, and until now a texture on stage swapped the
  lighting controls out for the shape picker and the sun shone with no
  way to aim it. The left pod keeps only what is per-kind by nature (a
  texture's display shape, a structure's interior), so a model or prop
  hides the pod entirely and the left column gets its space back.

### C. The playback rack, right-sized

"if it's just used for dragging the thing, that's a waste of space."
The rack keeps every behaviour - play, the clip chip door, the
millisecond readouts, the draggable timeline with key ticks, speed, fx
and sfx - in a tighter line: a smaller play button, tighter gaps and
chips, the time labels a notch smaller, the speed icon and the fx/sfx
keys yielding below their width thresholds. Measured 442px of scrubber
where the -2 build carried 541-570 at the same viewport.

### D. The z ladder, written down and enforced

The AI menus opened BEHIND the settings page because the ctx menu sat
at z 70 under a z 330 modal - and a second bug rode along: the ctx menu
was NESTED INSIDE the blockplan modal's markup, so whenever that modal
was hidden the menu inherited display:none and opened invisible. The
menu is a top-level element now, and the whole ladder is explicit:
windows stack to 390, boot overlay 400, the ASK dialog 420 (above the
window stack, so a paste never opens behind a focused popup), the
export menu 455, the popover layer 460, the context menu 480 (it opens
FROM anything), toasts 500.

### E. The START NEW ASSET modal scrolls

Seven track cards, the folder preview that grows when a destination
folder is chosen, and the brief overran every laptop screen with no
scroll at all. The card is capped at 92vh now: the header and action
row stay pinned, everything between scrolls (measured: 1112px of
content in a 355px scroll host, capped at the viewport).

### F. The texture bindings studio (`96-texbind.js`, new)

The old door was a bare multiline ASK titled "SCOPE BINDINGS" - a
storage key, one format line, an empty box. The studio is the same
setting with its workings on the table:

- WHAT IT DOES in plain words, with the worked example drawn in the
  studio's own chips (a swatch, an arrow, a texture).
- The bindings as ROWS: a colour picker per row and a texture dropdown -
  no format syntax to remember. Rows add and remove with buttons.
- WHERE THE TEXTURES COME FROM: the SOURCING picker - the new
  texture_scope scoped setting, layered like everything else (folder
  beats project beats studio). The AI is no longer "going blindly with
  all the textures in different locations": the prompt's TEXTURES
  AVAILABLE block is narrowed to the scope AND SAYS SO ("from
  STRATA/tiles and below, the sourcing scope the operator set"), the
  slot-binding pickers offer the same closed set, and an invalid folder
  is refused loudly, never silently empty.
- The AI round-trip inline: copy the prompt for slotBindings at THIS
  scope, paste the reply, preview the exact change, apply - the same
  per-section well the settings page carries, inside the studio.
- db.settings.v1 grows the textureScope section, so the AI can set it
  in a settings round too.

### G. IDE colour on every code surface (`95-syntax.js`, new)

JSON and the asset grammars, in the JetBrains palette the operator
named: keys amber, strings green, numbers blue, keywords violet,
booleans orange, punctuation grey, unknown characters red. One
component upgrades a textarea in place - a coloured backdrop behind
transparent-text input, metrics copied from the field's own computed
style, so the caret, selection, undo and IME stay native. Mounted on
every paste surface that takes code: the AI cassette, the style-lock
JSON well, the block plan, pick-by-JSON, bulk rename, intake, the bulk
results, the direct DSL editor, the botany spec, the plan relay, every
AI paste well, and every askText door that names its grammar (the
settings, world and slot-map paste doors). Fields inside closed modals
mount on first focus, when their geometry is real. The read-only DSL
well keeps its gutter and gains the full track vocabulary - bone and
box and room and trunk are keywords now, not plain identifiers.

### What was verified (by driving the real app)

- All suites green on a fresh workspace: verify_all 40/40, e2e .5-2
  41/41, .5-3 32/32, .5-4 16/16 (pinned to the -3 stamp), v28-v33, the
  world-ops expression suite, the geometry policy, prompt ops, filing
  options, `--audit` 4/4 revisions agree, the tailwind fallback --check
  exits 0.
- Browser-driven: boot paints with ZERO console errors; the three
  console doors open through the global layer fully visible at every
  width (never clipped by the pill), a toggle pick closes DISPLAY, the
  LIGHT door names the sun's live state and its sliders drive it; a
  TEXTURE on stage keeps the whole LIGHT panel (the old build swapped
  it out) while the LIT lift/curve hide (no light data - a control
  that does nothing for the thing on stage is not seen); the AI chip's
  menu opens OVER the settings page (z 480 over 330) with every modal
  present in the DOM; the bindings studio opens with its rows, the
  sourcing picker and the AI well, saves a binding through the real
  API, and the texture options narrow to the sourcing folder; the
  prompt carries the narrowed TEXTURES AVAILABLE line; the new-asset
  modal scrolls with header and footer pinned; the syntax editors
  paint tokens on the cassette, the ask dialog and the jsonpick field;
  the ctx menu is a top-level element (no longer nested inside the
  blockplan modal).
- Overlap scan at 1280/1366/1920/2560 on a fresh workspace, compared
  against the SHIPPED -2 build on its own fresh workspace: every stage
  improved by exactly one - the pre-existing "+ FORK <-> view-collapse"
  collision is GONE (the STAGE pod shrank when the generic controls
  moved to the dock). Nothing new overlaps; the remaining hits are the
  same pre-existing patterns as -2 (instruction-apply vs the quick
  chips, world-add-asset/world-undo vs the dock's right end).

## 2026.12.15-2 — the library navigator, the playback rack, and MULTI-EDIT

### The problem this version is about

The operator's round report, verbatim in essence:

1. "new assets aren't added to the file system. IT IS NOT SHOWING ON THE
   FOLDER SYSTEM. it is there when we search using the keyword on Ctrl+F
   but it doesn't show" + "when the thing just loaded, it SHOULD DIRECT
   THE VIEW OF THE FOLDER TO IT."
2. "the search bar feature of the side left thing should not just
   display the thing and remove all — it should keep it as it is and
   just show the items surrounding it. Only direct me to it without
   removing the others from the view."
3. "the selection of the animation, when you don't click on the icon it
   still opens the default popup."
4. "we still haven't got the time player thing with the proper timeline
   draggable thing, like the ones on YouTube — that line thing."
5. "the minimize and the close button is in a lot of the UI still
   overlapping the other stuff — make sure it doesn't overlap anything
   on any and all of the UI." + "is the applying of the palette working?"
6. "I would like you to work on the FEATURE OF MULTIPLE SELECT then BE
   ABLE TO MULTIPLE EDIT — select multiple things to be editing and
   changing. It doesn't have to be edit, it can be like fix or stuff in
   that area."
7. "WHY IS THE BOTTOM BAR HAVING THE SWITCH FEATURE OF THE OTHER
   FEATURES? NO DUPLICATION of the same features with multiple different
   buttons on different places. The viewing point on the center bottom
   bar can be collapsed into something so we can fit more features like
   THE PLAYBACK. Make it a proper and intentional and PROFESSIONAL
   DESIGN SYSTEM."

### A. The library navigator — search that directs, and the reveal on load (`93-library-nav.js`, new)

- **THE ROOT CAUSE OF THE INVISIBLE ASSET, found by driving the real
  app:** a fresh asset lands UNFILED (empty folder), and a scoped
  library (`inScope`, 15-render.js) dropped everything outside the
  active workspace root — so a new asset existed (Ctrl+F searches all
  of `state.projects`) but never rendered in the folder tree. An
  unfiled asset is now NEVER hidden by the scope: it renders at the
  tree's root under the Unfiled marker, scoped or not, so a new thing
  is never invisible and can be dragged into the project.
- **THE PLAN RUNNER'S REFRESH IS UNCONDITIONAL** (48-plan-runner.js): a
  response without `projects` used to leave the tree silently stale
  until reload. Missing payload = fetch the fresh bootstrap, then
  paint. Plus the creation diff (before/after ids) directs the tree to
  whatever the round created.
- **THE REVEAL ON LOAD — `revealNewAssets(ids)`**: every creation path
  funnels through `afterMutation` (16-crud.js now captures the library
  before applying the response) or the plan runner, and the tree is
  DIRECTED to the first new asset: folder path un-collapsed, the
  folder's chunk expanded past it if the sort would hide it beyond the
  120-card window, a date filter that would hide it cleared WITH A
  TOAST (loud, not silent), the flash ring, and the NEW dot. When a
  round creates several, the toast says how many and which one is
  showing.
- **THE INLINE NAVIGATE BAR** (the left pod's search button): typing
  NEVER filters the tree — matches wear quiet amber rings, the current
  match wears the accent ring and is scrolled to with its neighbours
  intact (the "keep it as it is" contract), Enter/Shift+Enter/arrow
  keys walk the matches, the count chip says `3/17`, Esc clears.
  Moving to a match un-collapses only its folder path and expands only
  its chunk. The deep FIND modal (versions, folders, source lines)
  keeps Ctrl+F and its result-click still reveals inside the tree.

### B. The playback rack — the YouTube line, for real (index.html + 05-stage-core.js)

- **The dock's centre belongs to playback.** The scrubber was literally
  2px wide at 1600px — crushed behind the mode rail and the camera
  cluster. It is now 520-570px wide at every width from 1280 up.
- **A real video-player bar**: play/pause, the clip chip, the current
  time in milliseconds, the WIDE draggable timeline (fat ~21px hit
  area, 5px visible line, white gradient fill, a knob that swells
  1.35x under the pointer), the key-tick row and the event diamonds on
  it, the total time, speed, FX, SFX. Hover anywhere for the exact
  time (the rack's readout chip); drag anywhere to scrub.
- **The timeline is a real slider**: `role="slider"` + `tabindex="0"`,
  arrow keys nudge ±50ms (Shift = ±25% of the clip), Home/End jump,
  focus ring for discoverability.
- **THE CLIP CHIP OPENS THE REAL PICKER FROM ANYWHERE ON IT.** The
  native `<select>` used to be un-hidden across the chip's middle, so
  a click there opened the browser's default dropdown instead of the
  custom clip picker. The select is now permanently hidden (kept for
  programmatic compatibility), the label always names the live clip
  (`idle ↻`), and the whole chip is the door.

### C. The bottom dock — one home per feature, playback in the middle

- **THE MODE RAIL IS GONE FROM THE DOCK.** BUILD/SCENE/WORLD/AUTO
  duplicated the header's mode chip (which opens the same four
  surfaces), the right slab's CAD/AUTO control, and the A key — three
  doors to one feature on a bar that needed the width. The chip is the
  canonical switcher; `_paintModeRail` survives as the one painter of
  "which surface is live" for the chip and the slab.
- **THE CAMERA CLUSTER COLLAPSED INTO ONE VIEW BUTTON** that opens a
  popover with the same buttons (same ids, same wiring — nothing
  relearned): ISO/FRONT/SIDE/TOP, LIT, wireframe, auto-rotate, floor,
  reset. The button names the live preset (VIEW · SIDE). Keyboard
  1/2/3/4, W/L/R/G/F unchanged. Outside click and Esc close it.
- Layout verified at 1280/1366/1920/2560: no overflow, the scrubber
  541-570px at the narrow widths.

### D. The window controls never sit on content — measured, not assumed

- **`dbWinReserveCorner`** (73-windows.js): after the fixed minimize/
  close pair attaches — and again every time the popup is shown, its
  innards rebuilt, or the modalIn motion settles (240ms re-run; geometry
  measured mid-animation is the wrong geometry) — the REAL cluster
  rectangle is measured against the card's top rows and every
  header-like row that reaches into the corner gets
  `.db-win-clear` (86px of reserved padding, `!important` against the
  Tailwind runtime's injection order). The pair itself tightened to
  24px buttons in a 30px band.
- **Every show path re-measures**: the registry observers watch class
  flips now (a popup's SHOW is a class change, which the old
  childList-only observers never saw), and the static popups wired
  while hidden (animate, palette sheet, …) get the same show-watch —
  the animate modal's button group was the bug that proved the gap.
- Browser-verified on find, settings, branch map, versions, animate,
  intake and the multi-edit modal: ZERO interactive elements under the
  cluster on any of them.
- (Found and fixed a round-older bug on the way: a CSS comment
  containing `px-*/pr-*` terminated itself early and silently dropped
  two rules from the sheet — the "embedded comment terminator" scan is
  now part of the round's checks.)

### E. MULTI-EDIT — multi-select then edit/fix/change, first-class

- **The selection bar carries a MULTI-EDIT button** (30-selbar.js):
  tick assets (or ctrl-click cards, or tick folders), and the bar's
  accent button opens the whole batch menu aimed at exactly the ticked
  set (folders expand to their contents). It used to hide behind the ⋯
  menu as "SELECT BATCH PROCESSES…".
- **The modal is titled what it is**: MULTI-EDIT — N ASSETS, with all
  fifteen processes (fix, custom edit, restyle, map textures,
  customize JSON, animate, add missing animations, copy contents,
  lint, resize, batch prompt, rename, export, delete).
- **RESTYLE WITH THE ACTIVE PALETTE** (new op): the active region's
  palette becomes the style lock for the restyle round, prefilled —
  "apply the palette to these" without retyping a word.
- **The palette card bridges to the selection too** (37-palettes.js):
  with assets ticked, every region row grows RESTYLE THE N SELECTED
  WITH THIS, which opens the same round prefilled. The palette
  repaints on every tick (the checkbox fast path now refreshes it).

### F. The palette truth, said out loud

- Activating a region now answers with what it actually does: "N named
  colours ride every prompt from now on. It does not recolor existing
  revisions: tick assets and RESTYLE them with it, or run a prompt
  round." The old toast ("N named colours in the prompt") is exactly
  the silence that read as "applying the palette not working."
- `afterMutation` refreshes palettes and asset meta (they ride the
  library; a palette saved in a round is instantly usable, no stale
  "No regions yet").

### G. Build-stamp hygiene (the checks that were quietly lying)

- `window.DB_BUILD` was still `2026.12.6-5` in index.html while the
  chip said 12.15-1 — the e2e pin agreed with the STALE stamp, so the
  suite was green against the wrong truth. Both now say 2026.12.15-2,
  and one script tag still carrying `?v=2026.12.6-6` is bumped too.
- The build comparisons in `e2e_test_2026.12.5-{2,3,4}.py` were LEXICAL:
  `"2026.12.15-2" >= "2026.12.5-4"` is false ( `'1' < '5'` ), so the
  same suite passes on the 5th of a month and fails on the 15th. All
  three now parse `YYYY.MM.DD-N` into sortable tuples.
- The offline-sheet generator knows `h-9` (2.25rem) and the
  `ai-paste-mount` marker class now — both were flagged unrecognized
  since the last round.

### Checks

Fresh workspace, live server: `verify_all` 40/40 · `verify_v33` 55/55 ·
`verify_v32` 40/40 · `e2e_test_2026.12.5-2` 41/41 · `-3` 32/32 · `-4`
16/16 · `test_world_expr` 52/52 · geometry policy, model prims, prompt
ops, filing options all green · `patch_tailwind_fallback --check` exits
0 (with the two new tokens) · `--audit` 4/4 revisions agree · favicon
routes serve real bytes · no missing local asset references · the
undefined-call scan reports nothing new from the round's files.
Browser-driven at 1280/1366/1920/2560: boot paints with ZERO console
errors; the pairwise overlap scan counts 61/59/52/48 against the
shipped -1 build's 60/59/52/48 on equivalent state — the same
pre-existing patterns (the hardware panel's detach/profiler buttons
near the tabs strip, the scene toolbar's fresh-chip), nothing this
round added. The frozen-in-time suites v24/v25/v26 (which pin exact
2026.12.2-3 build ids) and v27's "manifest carries the resolved def"
fail exactly as they do on the shipped -1 build — pre-existing, not
this round's.

### Files touched

Frontend: `ui/js/93-library-nav.js` (new), `ui/js/15-render.js`,
`ui/js/16-crud.js`, `ui/js/21-selection.js`, `ui/js/30-selbar.js`,
`ui/js/37-palettes.js`, `ui/js/48-plan-runner.js`, `ui/js/05-stage-core.js`,
`ui/js/51-automate-panel.js`, `ui/js/70-selbatch.js`, `ui/js/73-windows.js`,
`ui/js/82-clip-picker.js`, `ui/index.html`, `ui/css/studio.css`,
`ui/css/studio.tailwind.css`.
Backend: `studio/http_api.py` (BUILD_ID only).
Tools/checks: `tools/patch_tailwind_fallback.py`,
`checks/e2e_test_2026.12.5-2.py`, `checks/e2e_test_2026.12.5-3.py`,
`checks/e2e_test_2026.12.5-4.py`.

## 2026.12.15-1 — continuous sessions, the physics layer, and the inline AI round-trip

### The problem this version is about

Three operator demands:

1. "Once you're done with one request, you're not able to group and
   continue to the other... it needs to be able to handle multiple
   rounds... unless the AI specifies that it's done."
2. "Give a context of how long everything will be — a few thousand lines,
   15,000 lines is ridiculous. It needs to be in phases: multiple back
   and forth, not everything at once."
3. "The JSON settings — colour style, animation, palette — the paste AI
   thing is very much separate from the main configuration UI... the
   paste shouldn't just be for all of it, it can be specific for certain
   parts... this applies to ALL generate-ai-prompt and response pasting."
   Plus: research the physics that is actually useful for these games and
   3D modelling, and put it to work.

### A. Continuous automation sessions (the multi-round container)

- **`studio/storage/sessions.py`** (new): `sessions`, `session_rounds`
  and `session_events` tables — server-authoritative persistence keyed
  by the plan's own `taskGroupId`. Rounds are append-only and immutable
  (a rerun is a new round); completion is never inferred from a plan
  finishing its steps.
- **`/api/sessions`** (new route, one action-based door): list / get /
  create / round_start / round_finish / status / rename / summary /
  archive / unarchive / complete / reopen / context / context_prompt.
- **`studio/sessionloop.py`** (new): the relay protocol —
  `read_session_directive` (the plan's `session.status` =
  continue|complete, absent = continue) and `session_context_prompt`
  (the copy-back package: identity + earlier-round summaries + the
  COMPLETE latest report + the continuation, phased-delivery and
  completion contracts).
- **The runner's dead end became the continuation composer**
  (`91-sessions.js`, new; hooks in `48-plan-runner.js`): the session
  header rides the pages rail; ask/relay stops update the session's live
  status (waiting_for_human / waiting_for_relay / running); a finished
  round lands on the ROUND screen — timeline of collapsible round cards
  (view plan / view full report / answers), COPY SESSION CONTEXT FOR THE
  AI (recommended) + COPY LATEST REPORT (compat), and the composer:
  paste the AI's next plan → PREVIEW (validated by the real runner,
  priced by the phase budget) → RUN NEXT ROUND, all inside the same
  session. taskGroupId routing follows the spec: same id joins, absent
  id inherits (announced), different id never silently joins (dialog).
- **Completion**: the AI's `session.status=complete` shows a banner with
  its summary — the operator confirms (COMPLETE THE SESSION / KEEP IT
  OPEN). Explicit operator complete/reopen/archive always available;
  history is kept, reopening records a resumed event.
- **The AUTOMATE surface gains the SESSIONS navigator**: every session
  with status chip (pulsing while waiting_for_ai), rounds count, last
  round result; open / new / refresh; sessions survive reload
  (server-side) and restore into the runner. The AI LOOP card's move 4
  now sends the session context.
- Plan prompts teach the protocol (MARK THE SESSION + PHASED DELIVERY:
  one plan = one phase, ≈30 steps; "a 15,000-line everything-at-once
  dump is a bug, not a virtue").

### B. The physics layer (static structural analysis)

- **`structurebridge.py`**: `physics_analysis(doc)` — per-cell mass
  (form volume × material density), centre of mass, support polygon
  (convex hull of ground cells) + tipping margin/stability ratio,
  cantilever scan (per support-class reach limits: STD 2, SPAN/girder 4,
  BRACKET/COLUMN/NON_LOAD 1), column crush (load vs material strength),
  Archimedes buoyancy (declared `waterline=N`), and current drag
  (declared `current=(dx,dz) strength=0-3`; porosity-aware projected
  area, windward centroid arm, restoring lever measured along the push).
  `physics_issues` feeds `validate()` (tipping/crush/drag can FAIL the
  compile) and the report prints a PHYSICS section with every number.
- Materials: optional `density=` / `strength=` on the material line;
  ~40 texture keywords carry defaults (MAT_PHYSICS). The grammar prompt
  documents the whole contract; **`PHYSICS_REFERENCE.md`** (new) records
  the research grounding (Medieval Engineers / Teardown per-voxel
  integrity, the support-polygon tipping rule, Archimedes, the 1/4
  cantilever rule, the drag equation).
- **Botany is physics-aware now**: the layer caught two real flaws in
  the generated trees (a canopy leader crushing another cluster's kelp
  droop at 3.7× strength; leaning/current-loaded crowns tipping small
  root plates). Fixes: reaction wood (soft cells under load become
  bark), anchor roots on the lean side and downstream, porosity-aware
  drag, declared wood strength sized from the measured worst load, and
  `waterline=`/`current=` riding the generated header.

### C. The inline AI round-trip (paste lives IN the setting)

- **`92-ai-paste.js`** (new): one component, `aiPasteWell`, two kinds —
  `settings` (db.settings.v1 sections) and `stylespec` (the style spec's
  palette / budget / prose). COPY PROMPT (section-scoped, carrying the
  section's current values) → paste INLINE in the card → PREVIEW WHAT
  CHANGES (real dry-run diff: current → incoming, refusals named) →
  APPLY through the ONE applier. Bare values are addressed automatically
  (plain text → text-kind sections, bare JSON → the section's value).
- **`studio/settings_ai.py`**: `dry_run` on
  `/api/settings/ai/apply` — validates and describes every row with its
  current value and `wouldChange`, writes nothing.
- **Settings page** (`79-settings-page.js`): every section card mounts
  its well (styleLock, animLock, the scoped-defaults four, export
  formats, export mirror) at the card's own scope. The modal door stays
  for whole-document rounds.
- **Style spec card** (`14-style-controls.js`): each spec block carries
  its own well; a section not yet in the spec still gets its door in a
  card footer (a fresh style needs the palette round most). The answer
  is MERGED into the spec and the lock re-derived from the merged whole
  — a palette round can never clobber the rules.
- **`/api/style-prompt` POST {section, brief, current}**: section-scoped
  prompts (`studio/guides.py style_section_prompt`) — palette / budget /
  prose, each teaching only its schema with the current values inline.

### Checks

`checks/verify_v33_sessions_physics.py` (new): sessions lifecycle over
HTTP (create/idempotent create/rounds immutable/context/context_prompt/
complete/reopen/archive/events/directive protocol/unknown action), the
directive parser, the plan prompt's protocol teaching, physics
(hand-checkable COM, tipping/crush/cantilever/buoyancy/drag verdicts,
porosity, sound build passes), physics-aware botany, and the paste
integration (dry_run + refusals + section prompts). 55/55. Regressions:
verify_v32 40/40, verify_all 40/40, geometry suites green, tailwind
fallback check green.

### Files touched

Backend: `studio/storage/sessions.py` (new), `studio/storage/__init__.py`,
`studio/sessionloop.py` (new), `studio/http_api.py`,
`studio/settings_ai.py`, `studio/guides.py`, `studio/runbook.py`,
`structurebridge.py`, `studio/botany.py`, `checks/verify_v33_sessions_physics.py` (new),
`checks/verify_v32_type_control_and_nature.py` (physics-era fixtures),
`PHYSICS_REFERENCE.md` (new).
Frontend: `ui/js/91-sessions.js` (new), `ui/js/92-ai-paste.js` (new),
`ui/js/48-plan-runner.js`, `ui/js/79-settings-page.js`,
`ui/js/14-style-controls.js`, `ui/js/90-ai-loop.js`, `ui/index.html`,
`ui/css/studio.css`, `ui/css/studio.tailwind.css`.

## 2026.12.6-6 — type control, copy the problems, and the nature pipeline

### The problem this version is about

Two operator complaints, then an audit of the whole nature pipeline:

1. "I don't think the automatic detection of type is working properly. It
   renders, but it doesn't select the type properly - and I'm UNABLE TO
   CHANGE those. The prompts shouldn't be locked. If it's not suitable,
   just give a warning and let me proceed anyway - it might be the
   system's fault, not mine."
2. "I should be able to copy the error message RIGHT AWAY. Keep the fix
   prompt feature."
3. The audit: track-specific prompt generation (P0), a structural
   topology validator (P0), botanical structure authoring (P1), a tree
   family generator (P1), environmental growth (P1), gameplay-aware
   validation (P1), an ecosystem composer (P2) and an LOD profiler (P2).

### The root causes (found by running the studio, not by reading it)

- A PINNED track silently overrode the document: paste a structure
  document into an asset pinned MODEL and it compiled and rendered (the
  compiler routes on the document's own first line) while every prompt
  kept carrying the MODEL grammar. No warning anywhere.
- The TRACK switcher worked but was buried (SETUP -> THIS ASSET ->
  TRACK); the header pill displayed a type with no way to reach it.
- The FLORA track existed in the compiler (florabridge.py, routed in
  compile_source) with no button, label, prompt grammar or mesh payload -
  a track the system supported that the operator could not pick, could
  not prompt, and could not see.
- AUTO detection read only the first line; prose before the document
  left it resolving to MODEL.
- The engineered prompt preview was a read-only <pre> - locked.
- No copy path existed for a compiler report; only the fix prompt.

### The fixes

TYPE CONTROL - a warning, never a lock:
- The MISMATCH WARNING: a pinned track that disagrees with the head
  document is shown in the TRACK card, on the prompt verifier and at
  step 1, each with one-click SWITCH TO <DETECTED> / LET THE DOCUMENT
  DECIDE. Proceeding is always allowed; the prompt itself tells the AI
  which grammar is in force and to flag the conflict rather than mix.
- FLORA is selectable everywhere: track card, header pill, new-asset
  dialog, intake split + filing selects, bulk guess, feature matrix,
  context menu.
- SMARTER AUTO, one rule on both sides: the declaration line still wins;
  with none, a line-initial statement signature decides (structure ops,
  flora parts, model bones/boxes...). studio/dsl.py is authoritative and
  18-tracks.js mirrors it, so the client preview and the server verdict
  never disagree. explain_kind_detection() says which rule fired.
- THE PROMPT IS UNLOCKED: an EDIT toggle swaps the read-only preview for
  a textarea; the badge says MANUAL EDITS; COPY FULL and RUN AI use the
  edited text; regenerating overwrites, EDIT again restores.
- The header pill names the track IN FORCE (AUTO says what it resolved
  to) and is a door: one click opens SETUP, expands THIS ASSET, lands on
  the TRACK card.

COPY THE PROBLEMS - the handover without a round:
- COPY PROBLEMS on the REPORT tab (the whole compiler report text) and on
  the WHAT-NEXT fail card; COPY THE LIST in the errors modal (every
  broken asset with counts). The fix-prompt doors are unchanged.

P0 TRACK-SPECIFIC PROMPTS:
- FLORA_GRAMMAR added and carried by every flora prompt; the flora base
  prompt is built in the studio, never designbridge's generic prompt
  (which teaches the CAD grammar - the exact cross-track contamination
  the audit flagged). Flora gets its own shape budget (parts, not boxes
  or layers).
- The mismatch note travels in the prompt when pin and document disagree.

P0 TOPOLOGY VALIDATOR (structurebridge):
- Cell provenance: every cell remembers the source line that wrote it.
- Conflicting assignments: a cell rewritten with different content is a
  reported conflict naming both lines (the later write still wins).
- COMPONENT CENSUS in the audit's own shape: "N component(s) detected, M
  connected to ground, K floating", and per floating component the line,
  an example cell, the NEAREST grounded cell and the suggested
  correction.
- ground_extend=N (0-8): the world-generation placement contract the tree
  specs kept demanding, now a real, documented, validated header field,
  echoed in the report.
- GAMEPLAY section: measured player passages at ground level and the
  largest clear rectangle ("can a leviathan pass" has a number).
- LOD ESTIMATES: cells / merged columns / silhouette per level, labelled
  as authoring-side estimates.
- geometry_verdict() recognises the census phrasing (the READY gate
  still fails floating geometry).

P1 BOTANICAL MODE (studio/botany.py + the BOTANY card):
- A species profile (palette, trunk, roots, branches, canopy,
  environment, seed) compiles to a structure document whose every cell
  is face-connected BY CONSTRUCTION - built on contacts measured against
  cells_touch, not assumed: cube chains for roots/trunk/branches (cubes
  touch on every face; columns never touch sideways), slab_half /
  plate_quarter only as canopy shells (nothing may stand on a slab),
  crown cubes between shell layers.
- FAMILY: one profile -> the S/M/L/XL set with NON-LINEAR morphology
  (XL: 6 roots, 3 whorls, +1 branch level, a third shell layer - never
  "M x 2"), each variant compiled for real and judged by the real
  validator; a family report, not a hope.
- ENVIRONMENTAL GROWTH: current=(dx,dz) strength, water_depth, substrate
  and light deform the tree deterministically at generation time - never
  runtime animation. Substrate picks the root style when the profile
  does not; water depth raises the stilts; the current drags branches,
  canopies and root angles downstream.
- The BOTANY card (structure track, SETUP -> THIS ASSET): spec textarea,
  GENERATE (compiles through the standard door - real commit, real
  report), FAMILY, and ASK THE AI FOR A SPEC (the model authors the
  species profile; BOTANY_GRAMMAR travels with that round).

THE FLORA TRACK, FINALLY WHOLE:
- mesh_payload carries flora: 452-triangle trees render on the stage
  with vertex colours (the compiler's own shading), one plant group,
  pixel-space extents and a 1/16 scale note.
- A FAIL with zero syntax errors now says "geometry verdict FAIL - the
  shapes do not connect" instead of the contradictory "0 compile
  errors".

P2, PLANNED (ROADMAP.md): the ecosystem composer (species mix + density
+ spacing through the world builder) and the runtime LOD profiler
(engine-side parity checks). The authoring halves - LOD estimates,
gameplay clearance - shipped above.

### Verification
- checks/verify_v32_type_control_and_nature.py: 40/40 (detection,
  prompt separation, mismatch note, ground_extend, census, conflicts,
  6 species x 4 variants, flora payload).
- checks/test_geometry.py 35/35; verify_v26 22/22; verify_v31 20/20;
  verify_all 35 passed (the same 5 pre-existing failures as the
  pre-change baseline - proven by stashing the round and re-running).
- Browser walkthrough: mismatch warning + one-click switch, COPY
  PROBLEMS (8,226 chars of report), prompt EDIT round trip, BOTANY
  GENERATE (PASS, connected, full report), FAMILY (4 assets filed),
  flora compile + stage render, pill-click door. Walkthrough assets
  removed afterwards.

## 2026.12.6-5 — the world-ops expression language: fixed, taught, and loud

### The problem this version is about

The operator's report: a coffee-mug world reply — one JSON built from the
syntax, "a total of a thousand blocks or something like that" — came back
as "a bunch of glass … glitches [that] spawn like an infinite amount of
things … it's supposed to generate all of the things that are from the
JSON syntax." The board generation was broken: the world filled with
blocks that were not what the JSON said.

### The root cause (found by reproducing it, not by reading it)

The world-ops expression tokenizer was a `re.findall` over a whitelist of
tokens — which **silently drops every character it does not recognise**.
An AI writing the natural ring expression `10+round(cos($a)*5)` had
`round`, `cos` and `sin` stripped and got `10+$a*5` instead: a diagonal of
glitch blocks marching across the whole 2000-cell canvas at 150-block
intervals. The prompt never taught functions, so the AI was
off-contract — but the studio's own law ("invalid values are refused
loudly, never silently clamped") applied to tokens too, and it was being
broken silently. Two more silent approximations rode along: `at`
coordinates TRUNCATED (`int(float(10.9))` → 10) instead of rounding, and
a material the paste never declared rendered the DEFAULT GREY with
nothing naming it — "a bunch of blocks that are not from my JSON."

### The fix (one rule: the JSON is the truth, approximations must be loud)

- **The language knows the math the ops need** (`studio/storage/worlds.py`):
  `round floor ceil abs min max sqrt` and `sin cos tan` — **trig in
  DEGREES**, the studio's own angle convention (the sun's az, the natural
  `0..359` loop). A round tower is now one loop:
  `"10+round(cos($a)*5)"`, and it draws a ring.
- **Unknown text fails the WHOLE paste, loudly.** The tokenizer is a
  full-coverage scanner: any character it cannot consume raises with the
  offending residue named and the grammar restated — `Math.round($x)`,
  `pow($a,2)`, `$x ^ 2`, `random()` are all refused instead of quietly
  re-parsed into a different expression. Division by zero (both `/` and
  `%`) and arity errors (`round(x, y)`) are ValueErrors with the fix in
  the message, not crashes.
- **One rounding rule, everywhere: nearest, halves up.** `_xyz`
  coordinates, `_num` loop bounds and the `round` function all round
  half-up (Python's banker's `round(2.5) == 2` is gone from the ops
  path); a 1e-9 slack absorbs float noise so `sin(30)*5` (2.4999999996)
  still lands on 3.
- **`let` may set text** — documented since the language was written, but
  a plain word always failed as "value is empty". `{"op":"let","var":
  "$m","value":"clay_red"}` followed by `"mat": "$m"` now places the
  named material.
- **The loop guardrails actually fire**: `for` with an explicit
  `"step": 0` was swallowed by an or-chain into the default `step 1`
  (the "for with step 0 never ends" refusal was DEAD — `step.get("step")
  or … or 1` eats a spelled-out zero); `repeat` with `"times": 0` ran
  once instead of never. Both use None-checks now; the refusals are real.
- **Undeclared materials are named before anything applies**: the
  compiled preview card carries a distinct **"NOT FROM YOUR JSON"** line —
  every undeclared name with its block count and the default colour it
  would render, plus the fix (declare it in the document's `materials`
  or pass `color` on the op). The data rides
  `compileReport.undeclaredMaterials`; the warnings flow into the paste
  card, the confirm card and `self_check_world.py`'s NOTE lines.
- **`validate_world` names a light zone outside the canvas** with its
  exact coordinates and the repair op (the live `untitled world` carried
  `lamp1` at `[556, 9.5, -126]` under a documented `0..size-1` range and
  nothing ever said so). Validation moves nothing — a zone MAY sit
  outside on purpose; the diagnostic carries the exact re-place/remove op.
- **The world prompt teaches the truth** (`studio/prompts.py`): the
  function set, the DEGREES rule, "any other text FAILS THE WHOLE PASTE
  with the offending characters named — nothing is skipped silently",
  nearest-cell rounding, and "declare your materials or the preview card
  will flag them." The manifest blurb carries the same.

### The proof

`checks/test_world_expr.py` — **52 checks, no server needed**: every
function evaluated against hand-computed truth, unknown text refused with
the residue named, the guardrails firing (step 0, stuck while, expansion
ceiling, `repeat times 0`), a ring landing within radius of its centre
with preview counts equal to apply counts, old arithmetic documents
placing exactly where they always did, the zone diagnostic naming
`lamp1` at `-126` with the repair op, and the prompt teaching all of it.
`self_check_world.py` on a 205-op mug document: 325 blocks, footprint
`[14,0,14]..[28,7,26]` — a mug, not a scatter. Full battery green:
verify_all 40/40 · e2e-2 41/41 · e2e-3 32/32 · e2e-4 16/16 (pinned to
the new stamp) · geometry policy · prompt ops · filing options · model
prims · `patch_tailwind_fallback.py --check` exit 0 · `--audit` 6/6
revisions agree.

## 2026.12.6-4 — the context contract, the box-only rule, and THE AI LOOP

### The problem this version is about

1. **"Plan how you're going to have the UI for this — not just a working
   architecture but THE PROPER COMPLEMENTING UI, so it's usable and it's
   clear what things there are to do to use the feature properly."**
   The architecture v3 handoff described a context contract — each task
   receiving correct, current context from the studio — but no surface
   taught or drove it. The relay loop's four moves were tribal knowledge.
2. **"Every STRATA model must be built exclusively from cuboid `box`
   geometry"** — the operator's explicit, newer requirement, overriding
   the 2026.12.6-2 shaped-primitive unification for STRATA models. It had
   to be CENTRAL: one rule, one lint, every door, or the next round
   would reintroduce the exact door-dependent inconsistency 12.6-2
   killed — in reverse.
3. The handoff's asset-type classification (mobs/machines/props of the
   game kind → model track; block-face images → texture; worldgen stamps
   → structure; connected plants → flora) lived in a document, not in the
   prompts or the doors.
4. A Ctrl+K entry pointed at `#slab-mode-automate` — an id that does not
   exist (the real one is `slab-mode-auto`), so "AUTOMATE panel" did
   nothing when picked.

### THE CONTEXT PACKAGE — `strata.context.v1` (studio/context.py)

The studio now assembles its own answer for a task from the LIVE
library, so the relay's first message is never hand-gathered or stale:
- **Staged retrieval**: `stage "entry"` carries identity only (build,
  protocol, workspace counts, the geometry policy, the classification
  table, every plan op); `stage "task"` (default) adds the scope's
  matching assets, folders, textures and every resolved lock with its
  provenance; `stage "asset"` adds the named assets' exact head sources,
  measured bounds, clips and colour slots. Caps are said out loud (40
  assets / 120 textures / 8 deep sources) — more pages through `query`.
- **Three doors, one builder**: the plan op `{"op":"context","goal":...}`
  (a READ op — identical in preview and apply, the whole package rides
  the report), the API `POST /api/context`, and the `audit:true` flag
  that returns the READ-ONLY AUDIT PLAN (query tree/catalog/unfiled/
  textures → errors → validate — nothing changes; the report grounds the
  next plan).
- The package carries the STRATA classification table + the geometry
  policy (rule id, resolved mode, where it came from) + the safe-planning
  rules (read before write, move-only proposals first, task continuity),
  so an AI that never read the handoff still gets the rules.

### THE BOX-ONLY RULE — `strata.geometry.v1` (designbridge.py)

- **One lint, every door**: `designbridge.strata_geometry_lint()` finds
  every non-box geometry line in a MODEL document; every authoring door
  runs it and REFUSES with the rule, the offending line numbers and the
  stepped-box-profile fix: the paste door (`/api/compile`,
  `/api/checkout`), the plan `compile` step (preview AND apply — a
  preview never promises what an apply refuses), intake (all routes),
  and the batch/AUTO paths that funnel through them.
- **The prompts teach it, not just enforce it**: `prompt_model` now
  teaches stepped profiles ("a barrel is 3 boxes of decreasing width;
  a dome is a 2-3 step cap"), the engineered prompt's grammar block
  states the policy in the same breath as the vocabulary, and the role
  briefing + the plan prompt carry the rule. No door still teaches
  "a barrel is a cyl" — the 12.6-2 sentence is gone everywhere.
- **The override is a scoped setting, not a hack**: `model_geometry`
  (boxes | any) at studio/folder/project scope — the settings page's
  SCOPED DEFAULTS row (BOXES ONLY ⇄ ANY PRIMITIVE), the plan `scope` op,
  and the `modelGeometry` section of the customize JSON. `any` is the
  explicit opening for a genuinely non-STRATA workflow; the resolver
  reports where the answer came from.
- **Re-filing doors are never gated** (restore, resize, undo/redo
  replay, part edits, animation merges re-file EXISTING geometry; each
  call site says so with `geometryGate: False`), so legacy prim
  revisions keep compiling, restoring and resizing. The compiler keeps
  its primitive capability — `checks/test_model_prims.py` still passes
  untouched.
- **The self-check enforces it before a round is wasted**:
  `checks/self_check_source.py` prints a POLICY block and FAILS (exit 1)
  for a model document with prims; the plan prompt tells the AI to run
  it before sending.

### THE AI LOOP — the relay, as four numbered moves (ui/js/90-ai-loop.js)

The AUTOMATE surface now opens with THE AI LOOP card — the workflow
itself, usable without a manual:
- **Four numbered buttons, each doing its move**: 1 GET CONTEXT (focuses
  the goal field), 2 COPY A DOOR (opens THE ACTION MATRIX's doors), 3
  RUN THE PLAN (opens the Plan Studio's paste box), 4 SEND THE REPORT
  (copies the plan's report for the AI — or says to run one first).
- **THE CONTEXT BUILDER lives inside the card** (not behind a dialog):
  a goal field, a scope picker (the whole studio / any folder / the open
  asset / the selection) and a stage picker; COPY THE CONTEXT PACKAGE
  builds it via `/api/context` and copies a plain-language header + the
  JSON + how to answer. COPY THE AUDIT PLAN is one click below.
- **Ctrl+K → THE AI LOOP** opens the surface and flashes the card; the
  dead AUTOMATE entry was fixed (it now finds `#slab-mode-auto`).

### THE ACTION MATRIX — the doors panel gains the workflow's front doors

- THE DOORS now leads with THE CONTEXT PACKAGE (BUILD → opens THE AI
  LOOP) and THE AUDIT PLAN (COPY → the read-only first plan, verbatim),
  ahead of the plan/settings/customize doors.
- GENERATION gains the WHICH TRACK classification table (what the
  brief's English means in track terms, with the "report the mismatch,
  never silently compile the wrong type" rule) and the boxes-only rule.
- CONFIGURATION gains the MODEL GEOMETRY row (studio/folder/project,
  customize section `modelGeometry`); THE PLAN OPS now lists every real
  read op (context, inspect, validate, errors, snapshot, world.validate)
  instead of a stale subset.

### The rest of the round

- **The plan prompt teaches the safe-planning pattern**: read first; one
  kind of change per plan (a reorganisation is a MOVE-ONLY proposal with
  the exact per-asset mapping, never classify+rename+delete+compile in
  one broad operation); never delete on spec; the same taskGroupId +
  taskTitle across every plan of one effort; the answer is the report.
- **`context` renders in the Plan Studio** like the other reads: a
  summary block (format, build, stage, scope label, the policy, the
  matching assets by name/track/folder) with COPY THIS DATA.
- **The settings page**: MODEL GEOMETRY joins the SCOPED DEFAULTS card
  with the BOXES ONLY / ANY PRIMITIVE toggle pair + INHERIT, writing
  `model_geometry` through `/api/scopes/set`.
- Two old suite fixtures that used prim models incidentally (e2e
  2026.12.5-2's intake paste, verify_v28's parts document) were updated
  to box-only documents — their intent (intake mechanics, part recolor
  counts) is unchanged.

### Verified by driving it

`verify_all.py` 40/40 · e2e 2026.12.5-2 41/41 · 2026.12.5-3 32/32 ·
2026.12.5-4 16/16 · geometry 35/35 · model prims (compiler capability
kept) · **the new `test_geometry_policy.py` — 31 checks: every forbidden
primitive flagged; prose and fences do not hide it; the paste door and
the plan preview/apply refuse a prim model with the rule named; a box
model and a prop document pass untouched; `model_geometry: any` opens
the scope and the resolver says where from; a legacy prim revision still
resizes; every prompt door teaches the rule; the self-check fails a prim
document before the round; the context package carries the policy + the
classification** · prompt ops · filing · tailwind `--check` · `--audit`
green. In the browser: boot with zero page errors, THE AI LOOP card with
all four moves, the context copy (toast + package with 3 matching
assets), the audit-plan copy, the action matrix's 8 doors with CONTEXT
and AUDIT first, the MODEL GEOMETRY toggle writing the scope both ways,
the plan runner's context page rendering `strata.context.v1 · build
2026.12.6-4`, the SCENE toggle surviving 11+ seconds and returning
clean, zero real overlaps at 1280/1366/1920/2560 (clipping-aware scan),
and Ctrl+K carrying THE AI LOOP.

## 2026.12.6-3 — the boot the 12.6-2 build never had, the freeze killed, and the console filled

### The problem this version is about

1. **The studio booted into a broken page.** The 12.6-2 build shipped
   call sites for a PROJECTS feature that was never implemented:
   `renderAll` called `activeWorkspaceRoot()` — a function that did not
   exist — and threw on every boot. The library painted nothing, the
   project chip never filled, the top-project button threw on click,
   and eight prompt builders called a missing `activeWorkspace()`. Every
   "everything is broken / ugly" report traces to this one ReferenceError.
2. **"Switching to the scene mode and the other mode just makes the
   website freeze."** A MutationObserver in the scene-timeline card
   watched the panel it also painted — its own `innerHTML` re-fired the
   observer, which repainted, which re-fired: an endless microtask loop
   that wedged the whole tab (verified: the tab died to about:blank
   within seconds of the SCENE toggle).
3. **"The top bar now has the right side of the center top console bar
   empty. Why did you not use the space properly?"** The middle strip
   left-anchored everything and capped the search at 480px, so on any
   normal window a third of the console sat empty.
4. **"Why did you put the tabs there? It's placed so randomly without
   design intention."** The tabs bar floated as a corner pill.
5. **"Where's the feature for the action matrix... making it clear what
   we're copying from the prompt. What settings are we changing? There
   shouldn't be any guessing games."** ACTION_MATRIX.md was a document
   for AIs; the operator had no screen for it.
6. **"The collapsed hardware buffer isn't closing fully."** A folded card
   still reserved its 148px livable floor. And the DOCK BACK button
   carried `return_anchor` — not a glyph in Material Symbols — so the
   font drew the raw words ("loads the HUGE TEXT").
7. **"Where's the animation display — hover on the animation name to
   see it... the rack showing the duration and the current
   second/millisecond, like the video-player thing we previously had?"**
8. **"The export buttons — grouped into one button that opens the
   export menu. Create the custom export menu."**
9. **"Only the folders that have configuration should show. When we add
   a settings configuration, we select which folder path or project
   first."**
10. **"Make sure the label that shows the dimensions isn't distorted."**
    The label sprite was scaled to a fixed 9:2.25 box regardless of the
    text drawn.
11. **"The commit should show the line changes difference."** The
    VERSIONS window listed which assets changed; now it diffs the lines.
12. **"Where's the icon that I requested for the website?"** plus
    "Ctrl+K not updated with the new features."

### The projects layer — built, not just called (ui/js/86-projects.js)
- **`activeWorkspace()` / `activeWorkspaceRoot()` / `setActiveWorkspace(id)`**
  — a project is a top-level folder treated as one repo (server API was
  already there: `/api/workspaces` list/save/delete/history). Entering
  one scopes the library to its root, the way an IDE shows one
  project's files; ALL PROJECTS shows the whole workspace. The choice
  is remembered with the settings.
- **The header chip's real menu** (`projectMenu`): ALL PROJECTS, every
  project with its root + asset count, NEW PROJECT (a name + a top
  folder — the folder is created even when empty), MANAGE (rename,
  re-root, forget), and the project's HISTORY.
- **THE PROJECT HISTORY** (`openProjectHistory`): every revision under
  the project's root across every asset, one feed — ADDED / REVISED,
  tag, status, note, click-to-open. The prjhist modal finally has a
  feeder.
- **The prompt builders' `THIS PROJECT` scopes work again** — the eight
  call sites (runbook, roles, blockshapes, batch mapping, scoped
  defaults, prompt palette, plan steps, bulk bar) get the active
  project's id instead of the old crash.

### The freeze, killed at the root
- **78-scene-timeline.js**: the observer now watches ONLY `#scene-items`
  (childList, no subtree) — the card paints as its SIBLING, so its own
  DOM work is invisible to the observer BY CONSTRUCTION; a
  re-entrancy guard and a one-per-frame rAF debounce back it up.
  Verified: SCENE on, 11+ seconds alive, back to BUILD clean.
- **50-scene-mode.js**: a drag no longer rebuilds the whole items panel
  per pointermove — the drag updates the selected item's readouts in
  place; the full rebuild happens once, on pointerup.

### The middle console — full at every width
- `[ WHAT'S OPEN ] [ THE SEARCH — grows into all spare width ]
  [ THE STAGE — mode · measured FPS · engine · build ]`, right-anchored,
  `justify-between`: the search is the console's command line (min
  130px, no low cap) and the right cluster carries real readouts — the
  MODE chip (a real switch: the mode menu) and the FPS chip (measured
  by the render loop, opens THE PROFILER), with the engine pill and
  build stamp behind them in the degrade ladder. Measured at
  1280/1366/1920/2560: no dead band, 12px flex gaps only.
- Toggling AUTO left the rail + chip one state behind —
  `setAutomateOpen` now paints them too.

### The tabs strip — the dock's own top edge
- `#db-taskbar` rides INSIDE `#bottom-dock-container` as a full-width
  strip attached to the dock's top edge (the container grows a column
  while any tab is open): part of the console, never a floating pill,
  never buried among buttons. The corner-switch is gone — one home.
  The ortho strip and the toast stack lift clear of the strip's band
  while tabs are open (`body.db-tabs-visible` rules); measured: no
  overlap at any width. The VERSIONS window and the ACTION MATRIX are
  now registered popups too — they finally minimize into the strip.

### THE ACTION MATRIX — the operator's screen (ui/js/87-action-matrix.js)
- Four panels: GENERATION (7 tracks × one/selection/folder), the
  CONFIGURATION matrix (10 settings × 5 scopes + the customize JSON
  section that writes each), THE PLAN OPS (read/write/flow by name),
  and THE DOORS — which prompt to copy for which round, with real COPY
  buttons where the server builds the prompt (the plan prompt, the
  settings prompt) and door-opening buttons for the UI-built rounds
  (BATCH CUSTOMIZE, the animate round, batch mapping, the palette).
  Ctrl+K carries both doors.

### The hardware card — closed means closed
- `.hw-folded` drops the 148px livable floor: a folded card is its
  title bar (verified 271px → 50px).
- The DOCK BACK icon is `undo` — a glyph that actually exists.
- The heap meter works in EVERY browser: where `performance.memory` is
  hidden, it shows the MEASURED scene buffers (mesh bytes, a real
  segment meter) instead of a dead "n/a in this browser".

### THE ANIMATION RACK (ui/js/89-anim-rack.js)
- The scrubber is a rack: the KEY TICK ROW (one thin mark per bone
  key, in its own row under the track), the event diamonds the engine
  already drew, a hover readout with the exact second under the
  pointer (milliseconds) plus the nearest event within 120ms, and the
  time readout in `0.000s / 0.500s` form.
- Hovering the clip chip plays the clip from its start (leave restores
  the rack's state); the settings page's CLIP LAB previews required
  clips on a dummy three-bone figure — and when the asset on stage
  carries the named clip, the stage plays the REAL one.

### The export menu (ui/js/88-export-menu.js)
- One EXPORT key on the dock opens a designed panel: the
  settings-driven MAPPING first, every format this track exports with
  plain-words rows, the bundles, the repository zip — closed by pick,
  Esc, or outside click. `triggerExport` unchanged: one write path.

### The settings rail — configured by default
- GLOBAL + the scopes that CARRY a setting; everything else waits
  behind + ADD A SCOPE (a picker of every folder/project). A "show all"
  toggle keeps the old wall reachable. The scope being edited stays
  listed even before it saves.
- THE STYLE PREVIEW: every colour the lock text names, as swatches and
  as a live voxel slab; THE CLIP LAB beside the animation defaults.

### The rest of the round
- **Dimensions labels**: the canvas is sized to the measured text and
  the sprite's scale follows the pill's own aspect (verified: scale ratio
  == aspect ratio, exactly).
- **THE COMMIT LINE DIFF**: `/api/vcs/diff` computes a unified line diff
  per changed asset (capped at 60 rows per side); the WHAT CHANGED panel
  renders git-style red/green rows with +N/−M counts per asset.
- **The favicon**: a true multi-size .ico (16/32/48) + a real PNG
  apple-touch-icon, both served (the old single-48px ICO is why some
  machines showed nothing).
- **Ctrl+K**: THE ACTION MATRIX (doors + config), PROJECTS, THE
  PROFILER, THE EXPORT MENU, BATCH CUSTOMIZE.
- **The quick-chips row** stays on one line and scrolls with the plain
  wheel — the 12.6-1 wrap landed its second line ON the bulk bar (an
  overlap, which is worse than a scroll).
- **The e2e suite `e2e_test_2026.12.5-2.py` had a hardcoded absolute
  path from another machine** — now bundle-relative, and 41/41 green
  again.

### Verified by driving it
`verify_all.py` 40/40 · `e2e_test_2026.12.5-2.py` 41/41 ·
`e2e_test_2026.12.5-3.py` 32/32 · `e2e_test_2026.12.5-4.py` 16/16 ·
geometry 35/35 · prims · prompt ops · filing options — all green on a
fresh workspace; `--audit` 16/16 revisions agree (backward compat
holds). In the browser: boot with zero page errors, the library
rendering, the scene toggle surviving (11s+ in scene mode and a clean
return — the old build died in 2s), every mode chip tracking, the
tabs strip docked with no overlap at 4 widths (clipping-aware scan),
the export menu opening with 10 rows, the rack painting 9 key ticks
with the 0.000s readout, the measure overlay's three labels at their
own exact aspects, the VCS line diff rendering for a real commit, and
the clip lab playing on hover.

## 2026.12.6-2 — the VFX track, BATCH CUSTOMIZE, one grammar everywhere, and the action matrix

### The problem this version is about

1. **"I think I described the wrong thing — it should be VFX for SFX.
   Visual, not sound. Split the UI options into two so I can select
   them. The important part is the visuals; the sound can be addressed
   later."** The sound bank stays; VISUAL EFFECTS become their own
   first-class track beside it.
2. **"The batch animation — applying the animation requirement for an
   individual model — should be implemented too. The prompt for the AI
   to generate the JSON: applied to the folder AND the model they
   selected. Not exclusive to the animation but also the art style,
   colour palettes and much more. Full customization batch on those."**
3. **"Why is it that suddenly, in the universal automatic mode, the AI
   can generate non-blocky shapes? Why not in the rest? Make sure the
   prompt is CONSISTENT no matter how you access it."**
4. **"Plan out what other possible actions the AI might need — not just
   the ones I mentioned — so I don't need to mention each and every
   possible combination."**

### The VFX track — a visual effects bank, first-class everywhere
- **The grammar** (studio/vfxbank.py): a `vfxbank <name>` document is
  `fx <name> <kind> [params]` lines — the SAME statement the model track
  knows, standing alone. Eleven kinds (spark, burst, ring, flash, smoke,
  trail, muzzle, beam, projectile, aura, debris) with the same parameter
  vocabulary the model track's fx lines use.
- **The doors**: a VFX button in the TRACK card and the START NEW ASSET
  dialog (listed before SFX — the visuals are the important part), the
  bulk-create track list, both SET TRACK menus, and the export mapping
  settings. The SFX option stays beside it unchanged — two selectable
  siblings, not one conflated thing.
- **The card** (ui/js/84-vfx-bank-card.js): every effect listed with a
  LIVE LOOPING MINI PREVIEW — a tiny 2D particle sim mirroring the
  effect's own recipe — plus a STAGE button that fires the real effect
  through the viewport FX engine at the camera's look point, PLAY ALL,
  and the JSON export one click away. One shared rAF loop, 16 particles
  a preview, pauses when hidden: the previews cost nothing when nobody
  looks at them.
- **The export** (fmt `vfx`): one JSON file per effect plus the
  `vfx.json` manifest, resolved through the same defaults the stage
  renders from. The default mapping says vfx → json.
- **The teaching** (designbridge.py `prompt_vfx`): the VFX grammar gets
  its own prompt — kinds, params, naming conventions, craft, a worked
  example — so an AI that learned the model track's fx lines already
  knows the bank.
- **The starter**: a new VFX asset opens on three real, previewable
  effects, not a coloured torso.

### BATCH CUSTOMIZE — one AI JSON for every configuration surface
- **The protocol** (`strata.customize.v1`, studio/customize.py):
  sections for animation requirements, art-direction lock + palette +
  shape budget, texture bindings, blockshape, target size, export
  formats — and, on the SELECTED MODELS target, each model's OWN
  animation requirement, its track, its folder, its rename.
- **The flow**: COPY THE ASK (a prompt built from the REAL library —
  the target's assets, their colour slots, the texture names, the
  folder tree, what is already in force and from where), paste the
  AI's one JSON back, PREVIEW (every change, every refusal, per
  target — nothing written), APPLY through the same doors the
  individual settings use.
- **The doors**: the AUTOMATE panel (BATCH CUSTOMIZE), the selection's
  batch menu (CUSTOMIZE (JSON)…), the folder right-click (Customize
  this folder), and the plan protocol (`{"op":"customize",...}`).
- **Per-model animation requirements** are enforced: resolved as the
  innermost scope (the asset beats its folder), shown as "this asset"
  in the settings ladder, and carried on every generation prompt for
  that model — "these five rigs need exactly these clips" is now one
  JSON, not a folder-wide lock.

### One grammar, every door
- The single-asset prompt carried a stale "WHAT THIS GRAMMAR CANNOT DO"
  block forbidding wedges, cylinders and sockets — written before shaped
  primitives existed. The batch and AUTO doors never said it, so an
  AUTO round happily generated cylinders while a pinned MODEL round
  refused them: the exact inconsistency the operator noticed. The block
  now teaches what the grammar HAS (boxes + every primitive + arrays +
  sockets) and what genuinely does not exist (rotated boxes, material
  ids, glow channels) — and designbridge's own prompt is the one source
  every door reads.
- **The extraction layer learned every declaration**: a fenceless paste
  of a structure, flora, sound bank or VFX bank used to fall through the
  carver and arrive wrapped in the model's prose, reading as syntax
  errors. TOP_KEYWORDS / BODY_KEYWORDS / the doc-start splitter now
  know all five tracks; `document_name` reads every bank's name.
- The role briefing's track table lists all seven tracks, with the
  model's shaped primitives named.

### The action matrix (ACTION_MATRIX.md)
- Every action surface, planned as a matrix: generation (7 tracks ×
  one/selection/folder), configuration (10 settings ×
  studio/folder/project/asset/selection), library ops (the plan
  protocol), the combinations the matrix answers by construction, and
  what is deliberately unavailable. So "which combination do I need to
  ask for next?" has an answer: check the matrix.

### Housekeeping
- The scoped-settings ladder shows a per-asset animation requirement as
  "this asset"; runbook prompts teach the customize op; the export
  format lists everywhere (context menu, settings page, roles, runbook)
  know fmt vfx.

## 2026.12.6-1 — the corner tabs bar back, the deduplicated header, the PROFILER, and imports that count out loud

### The problem this version is about
The operator's reports, each answered at the root:

1. **"The minimized tabs should be on the right bottom side — the
   previous place was already really good. Revert it there."** The
   2026.12.5-4 move into the bottom dock read as "buried in the main
   console where I can't find them".
2. **"I need Shift+scroll to scroll the horizontal tab row — a normal
   scroll wheel should do it."**
3. **"Remove the AUTOMATE button from the top — we already have CAD /
   AUTO / SCENE / WORLD on the right and BUILD / SCENE / WORLD / AUTO
   in the dock. We're trying to avoid duplication of buttons."**
4. **"The VERIFIED tag on the top console — the green is already
   enough. Remove it."**
5. **"Double-clicking the name on the top console should edit it right
   there."**
6. **"It's using so much RAM and CPU that it lags really badly, it
   keeps freezing. A profiler for the website's RAM usage, please."**
7. **"Loading a bunch of assets / exporting — it does it one by one,
   so show which model we're at right now, how many are done, how many
   are left."** (The initial boot veil is fine as it is.)
8. **"The hardware buffer shows everything at zero."** And: "make it
   adjustable so it's not taking too much space."
9. **"The pop-up stuff should be displayable — I can't find where to
   view the animations at all."**
10. **"Remove the 2D ortho views button from the top right — the strip
    above the bottom console is enough."**

### What changed

**THE TABS BAR, HOME AGAIN (73-windows.js, studio.css)**
- The bar is a fixed corner window once more. With the dock OPEN its
  right tip owns the true corner, so the bar rides just above the
  dock, tucked under the side slab's bottom edge; the side panel on
  that side gains matching bottom padding while tabs are docked, so
  the band the bar overlaps is empty padding, never content. With the
  dock COLLAPSED (a small centre pill) both corners are free and the
  bar takes the true corner (`db-dock-open` body class, set by
  `setDockCollapsed`).
- **The plain mouse wheel scrolls the chips**: a `wheel` listener turns
  vertical wheel motion into `scrollLeft` (passive: false,
  overscroll contained). Shift is nobody's job anymore.
- The bar dropped below the modals (z-40): an open dialog covers the
  bar like it covers the stage, instead of the bar sitting on top of
  a modal's CLOSE button.
- The 2026.12.5-4 `db-tabs-visible` rules that hid the dock's anim
  chip and speed selector are GONE — the bar never rides the dock, so
  the anim cluster keeps everything at every width.

**THE HEADER, DEDUPLICATED (index.html, 53, 67, 15-render.js)**
- The AUTOMATE door is gone from the header (the slab's CAD/AUTO/
  SCENE/WORLD toggle and the dock's mode rail are the same switch —
  the header copy was the third). The Plan Studio stays reachable
  from the AUTO surface and Ctrl+K.
- The header PROMPTS button is gone too — the right slab's PROMPTS tab
  is the one home. The palette's PASTE ANY REPLY recognizer (the part
  the tab never had) now lives as a sky chip at the end of the tab's
  role row, and Ctrl+P still opens the palette. `renderShelfRoles`
  preserves the door across repaints.
- The 2D_ORTHO button left the header: the strip above the dock owns
  its own MINIMIZE and collapsed pill, and the round stays on the
  keyboard (O — B belongs to the branch map).
- The VERIFIED/WATERTIGHT words are gone: a clean compile collapses
  the status pill to the green dot alone (tooltip says what it means);
  only a failure speaks, red, with the count.
- **Double-click the asset name in the top console to rename it in
  place** — an input swaps in (Enter saves via the same PATCH the
  rename dialog uses, Escape cancels, blur commits), and renderAll
  refuses to overwrite the name while the editor is open.

**THE PROFILER (83-profiler.js, new) + THE HARDWARE BUFFER, FIXED**
- **The bug that zeroed the whole card**: `const HW = ...` at a
  script's top level never became a `window` property, so the render
  loop's `if (window.HW)` guard was never true — FPS stayed "—", draw
  calls 0, the heap meter never drew. `window.HW = HW` fixes the card
  in one line.
- **THE PROFILER window**: heap history as a live sparkline (sampled
  every second, 2-minute window, with min/max/trend), event-loop lag
  (median + worst, a 250ms timer's drift — the honest CPU proxy),
  the FREEZE log (every main-thread stall over 50ms via
  PerformanceObserver), a render-quality dial (pixel-ratio cap 1x /
  1.25x / 1.5x / FULL, applied immediately and remembered), and the
  idle-throttle badge. While it is open the loop pins full rate.
- **THE IDLE THROTTLE (09-stage-bar.js)**: a still stage — nothing
  playing, rotating, posing or emitting, no pointer for 1.8s — renders
  at ~10fps instead of 60+, and the FPS chip says `FPS · idle` so a
  low number never reads as a dying machine. The first sign of life
  snaps back to full rate on the next frame. `preserveDrawingBuffer`
  is OFF (the thumbnail path re-renders before it reads pixels), which
  ends a standing per-frame backbuffer copy nobody needed.
- **DETACH**: the hardware card pops out as a floating, draggable
  window (the same grip/snap/memory as every HUD), DOCK BACK returns
  it, and the choice survives a reload. In the pod the card now has
  `max-height: min(340px, 42vh)`, an internal scrollbar, a 148px
  floor, and MAY SHRINK (a two-ID rule beats the pod's own
  `#left-pod-content > *` pin) — it can never render clipped in half
  again. On a short window, a first-run card starts folded to its
  title bar; the first manual fold/unfold writes the preference and
  the default never applies again.

**IMPORTS AND EXPORTS THAT COUNT OUT LOUD**
- **INTAKE JOBS (studio/storage/intake.py, studio/http_api.py,
  25-intake.js)**: `intake_documents` takes an optional
  `progress(done, total, label)` callback; `/api/intake/job` +
  `/api/intake/job/status` run it on a worker thread; the UI picks the
  job route for pastes of 3+ documents and the busy bar shows
  `FILING THE BATCH… 4 / 12 · tower_keep` with a filling track —
  WHICH document, HOW far in, live. One or two documents keep the
  direct route (the job machinery would cost more than the compile
  it measures). `needsDecision` (duplicate names) works identically on
  both routes.
- **EXPORTS**: the job HUD threshold dropped from 8 assets to 3 — the
  first export that takes real time is the first one that shows
  counts, current asset, ETA and CANCEL.

**THE ANIMATION DOOR (82-clip-picker.js, index.html)**
- The dock's clip chip is a door now, not a bare `<select>`: clicking
  it opens the clip picker anchored right there — every clip with its
  duration, key count, bones and events, hover-to-preview on the
  stage (hover a row, the rig plays it; leave, the previous clip comes
  back), STAND STILL to pause, and the pencil that edits the clip's
  own lines as a new revision.

**AND THE FROZEN STYLESHEET KEPT HONEST**
- `tools/patch_tailwind_fallback.py` learned `cursor-text` and
  `outline-none`; the sheet was regenerated (114 utilities appended)
  and the handful of utilities this build introduced are also written
  as plain CSS in studio.css (which loads after the frozen sheet), so
  the offline build cannot silently unstyle them.

### Verified by actually driving it (port 8811, real browser)
- The corner bar: on BODY, above the dock when open (0 covered dock
  buttons, measured against every button's rect), in the true corner
  when the dock is collapsed; wheel over injected overflow chips moved
  `scrollLeft` 0 -> 240.
- The deduplicated header: no `top-automate-btn`, no header prompts
  button, no `toggle-2d-ortho-btn` in the DOM; the status pill is dot
  with an empty text node on a PASS commit ("Verified — this revision
  compiles clean" tooltip) and red `2 ERRORS` on a failing one.
- Inline rename: dblclick -> input focused -> typed `job_tower_renamed`
  -> Enter -> `header-project-name` reads the new name; a background
  renderAll did not eat the editor.
- The profiler: heap 6.7-8.3 MB live, lag median/worst counting, 8-13
  freezes logged, sparkline drawn, 1.5x quality click re-rendered and
  persisted; the window itself is windowized (drag, fold, minimize to
  the corner bar).
- The hardware card: auto-folded on a 900px window (50px, inside the
  pod, revisions got 231px back), expanded to its 340px cap with an
  internal scrollbar, detached to a floating window with grip + dock
  back, choice persisted.
- Intake job: a 3-document paste filed `0/3 -> 3/3` with the current
  document name at each poll, all PASS; export of 4 assets through the
  job HUD: "EXPORTING 4 ASSETS", count and ETA moving, ZIP downloaded.
- The clip door: chip click opens the picker (2 rows: `lunge` with
  0.5s / 9 keys / 3 bones, and STAND STILL), hover preview set the
  stage to the clip, STAND STILL paused.
- Two harsh vision-model passes over full screenshots: the final one
  is a PASS — search roomy, all export buttons unobstructed, the card
  fully inside its panel, no clipped or overlapping elements. The two
  real defects it caught on the first pass (the corner bar covering
  the dock's ZIP button; the clipped hardware card) are the two fixes
  above, both re-verified by rect measurement after the fix.

## 2026.12.5-4 — the frozen stylesheet that broke the header, found and fixed at the root

### The problem this version is about
The operator's report on 2026.12.5-3 was "the polish made it WORSE":
the search bar invisible, controls covering each other. The build's
HTML was correct — the STYLESHEET was the bug. Two facts, found by
measurement, not by eye:

1. **The offline Tailwind sheet is THE stylesheet.** When
   `ui/css/studio.tailwind.css` exists, the server unconditionally
   swaps the runtime CDN compiler for that frozen compile
   (`studio/http_api.py`, the DB_TAILWIND swap). The studio is
   local-first: no CDN at load, ever. So every utility class the
   frozen compile predates simply rendered UNSTYLED — silently, on
   every machine, no error anywhere.
2. **The patch tool that was supposed to keep it current wrote dead
   CSS.** `tools/patch_tailwind_fallback.py` generated
   `.min-w-\[130px\]{min-w:130px}` and `.max-w-\[480px\]{max-w:480px}`
   — `min-w:` / `max-w:` are NOT CSS properties; browsers drop them.
   The new header's flexible search bar could never shrink, the pod
   overflowed by 82px, and the PROMPTS key landed on top of the
   undo/redo cluster. The tool also skipped the `min-[1300px]:`
   responsive ladder entirely (no display utilities in its grammar)
   and checked "presence" against its own stale output, so re-running
   it could never repair the damage.

### What changed
- **`tools/patch_tailwind_fallback.py` — rewritten.** Correct property
  names (`min-width` / `max-width` / `min-height`); the complete
  utility grammar this codebase actually uses: the `!` important
  prefix, STACKED variants (`disabled:hover:…`), media variants
  (`min-[1300px]:…`, `md:`, `sm:`), display/position/inset/z-index,
  hex colors, arbitrary gradients/shadows/aspect-ratios/grid-cols,
  gradient stops (from-/via-/to-), accent-color, cursor, opacity,
  duration, gap-x/y, tracking/leading, self-*, the max-w scale
  (none/xs…7xl), word-break and vertical-align. TRUE idempotence: the
  old generated block is stripped BEFORE the presence check, so a
  generator change always rewrites every rule. `--check` mode exits 1
  when any class in `ui/` has no rule — the sheet can never silently
  drift out of date again. 112 utilities regenerated on this run.
- **The header's flex chain, finished.** The status cluster was
  `shrink-0`: its long project name pushed the search bar to its
  130px floor and overflowed the pod. It is now shrinkable
  (`min-w-0`, the name truncates) and capped at 200px — the header's
  spare width belongs to THE SEARCH BAR first. The VERSIONS word
  label joins the ladder at 1500px (icon + dirty badge below that).
  Measured at 1280/1366/1920/2560: the search bar 130/151/240/480px,
  ZERO overlapping controls at every width.
- **The tabs bar moved INTO the bottom dock.** The dock spans the
  whole bottom edge (`min(1320px,100vw-56px)`), so the old fixed
  bottom-right tab bar sat ON TOP of the export and collapse keys.
  The bar now rides the dock as a scrollable chips cluster
  (`73-windows.js dbTabPlace` re-parents it between the anim cluster
  and the export keys; `17-wiring.js` re-places it when the dock
  collapses, where it falls back to the fixed corner). While tabs
  ride the dock, the anim cluster sheds its optional read-outs first
  (clip name chip + speed selector) — the fx/sfx keys and scrubber
  never bleed under the chips again, and a last-resort
  `overflow:hidden` guard makes that class of bug impossible.
- **The right slab header, de-wrapped.** The title was wrapping into
  a 98px three-line column under the CAD/AUTO/SCENE/WORLD toggle.
  Title and subtitle are one-line truncating; the mode toggle's
  AUTOMATE segment says AUTO (the dock rail's vocabulary); the
  pipeline pill says READY/BLOCKED with the long form in its tooltip.
  At a 452px slab the FULL title now fits.
- **The ortho strip header wraps instead of cramming.** The CAD SCALE
  chip sat flush against the TOLERANCE text with a ZERO gap. The
  header is now `flex-wrap` with a min-width title: the full title
  keeps row one, the spec chips + collapse fold to row two.
- **The VIEW pod's track label** (`view-kind`) bumped 9.5px zinc-500
  → 10px zinc-400 — it read as unreadable.

### Verification (all by measurement)
- Clipping-aware overlap scan (every visible button/input/select, any
  ancestor that clips excluded): **85 elements, 0 overlaps at
  1280/1366/1920/2560.**
- The middle pod's clientWidth vs scrollWidth: 553 vs 553 (was 553 vs
  635 — 82px of hidden overflow).
- A vision-model review of the 1366px screenshot: header search
  visible and usable, dock clusters cleanly separated, no cut-off
  text; its remaining notes (slab header cramping, ortho strip
  crowding) are the two fixes above.
- `tools/patch_tailwind_fallback.py --check`: the sheet covers every
  class in `ui/` — exit 0.
- Full regression floor re-run on this build (below): 40/40, plus the
  2026.12.5-2 and 2026.12.5-3 e2e suites (32/32) — the feature
  surfaces re-verified IN THE BROWSER on the fixed stylesheet:
  the 13-item batch menu, the CUSTOM EDIT round (typed instruction
  riding the 8,388-char prompt), the WHAT-WILL-APPLY card (304px of
  lock ladder + 2 required animations + scoped defaults), the 6
  per-section settings AI chips + the master row, and the clip picker
  (in-viewport, per-clip stats, hover previews).

## 2026.12.5-3 — the header un-crushed, the batch menu at parity, the clip picker, db.settings.v1, and two engine specs

### The problem this version is about
The operator's reports, each answered at the root:

1. **"The top sectional area is WAY too crowded — everything is all
   stacked horizontally, the search bar is not even visible anymore
   because it's being crushed."** The header carried 15+ controls at
   runtime: three of them (the BUILD/SCENE/WORLD mode rail, PROMPTS and a
   second AUTOMATE pill) were INJECTED into the right cluster by other
   scripts, joining VERSIONS, the VCS pill, the build stamp, the engine
   pill, undo/redo/history, ortho, settings and NEW_ASSET. The redesign
   is a rule, not a resize: LEFT = identity (logo, project, VERSIONS
   with the dirty count as its own badge); MIDDLE = status + THE SEARCH
   BAR (a real flexible bar, `flex-1 min-w-[130px] max-w-[480px]` —
   spare width flows into it, it can never be crushed) + AUTOMATE +
   PROMPTS; RIGHT = edit actions only (undo/redo/history as one joined
   segmented pill — "the place that fits" — ortho, SETTINGS, NEW_ASSET).
   The MODE RAIL moved to its real home: the BOTTOM DOCK, leading the
   camera cluster, with AUTOMATE as its fourth segment (BUILD / SCENE /
   WORLD / AUTO). The BRANCHES pill moved into the VERSIONS window
   (same domain) and stays on the B key. CAD·OS is gone; the engine
   pill and the build stamp are compact status chips beside the asset
   status. VERIFIED AT 1366/1920/2560 by a vision-model review: no
   overlap, nothing cut off, search fully readable at 1366.
2. **"The circle buttons on the left side when something is selected
   are simply way too full — should be a scroll or not all in one
   row."** The SCENE CARTRIDGES header carried nine controls in one
   ~370px row. It is now TWO rows: the title row (title · count ·
   list/grid · minimize) and a toolbar row (NEW · FIND · SELECT · ANIM ·
   SORT · the broom), fixed-size icons with flexible gaps.
3. **"Basically all of the features of what you can do on a single
   model should have their batch version… where the user can edit and
   give custom instruction on those."** The SELECT BATCH PROCESSES menu
   grew to thirteen: CUSTOM EDIT (one operator instruction, every
   selected asset, one prompt with grammar + full sources, one reply,
   filed as each asset's next revision — `/api/prompt/editbatch` +
   `editbatch_prompt`, instruction editable in the workshop, prompt
   rebuilt as it changes), LINT THE SET (the boxmodel lint R1–R10 as a
   read-out report over the selection), and ADD MISSING ANIMATIONS
   (below). COPY THE CONTENTS (the batch source copy) re-verified.
4. **"The popup selection of the animation has the display and details
   of those animations and the user should be able to edit the
   animation — hovering on the selection should show the animation."**
   The world's placed-asset clip control was a bare `<select>` of
   names. It is now THE CLIP PICKER (`ui/js/82-clip-picker.js`): a
   custom popup where every clip row shows its details (duration, key
   count, bones moved, events, loop), HOVERING a row previews the clip
   LIVE on the placed asset, clicking plays it, STAND STILL stops it,
   and the pencil on each row opens the clip's own DSL in an editor —
   SAVE merges it as the asset's next revision through the same
   `/api/animate/apply` the paste door uses. The same picker rides the
   SCENE panel's placed actors (`data-scene-clip`), and a new scene
   tick (`window.__sceneTick`) plays placed actors' clips outside a
   timeline too.
5. **"The 'add missing animation' feature: add a requirement to a
   project or folder, check the members, generate the prompt for the
   ones that still don't have them."** The catch-up round.
   `/api/animate/prompt-batch` grew `missingOnly: true` (and a folder
   scope): each rig's CLIPS WANTED becomes exactly the required clips
   it does NOT have (judged against its folder's animation lock),
   complete rigs are left out, and the prompt says not to resend what
   exists (re-sending a name REPLACES it). Doors: the folder
   right-click ("Add missing animations…") and the batch menu — both
   scan first (`/api/animate/coverage`), show the missing per rig,
   then copy the one catch-up prompt. Verified end to end: coverage
   saw the missing clip, the prompt asked for exactly it, the merge
   compiled, coverage went complete, the second round came back empty.
6. **"What about the display of everything that's going to be modified
   because of the style and every config about that folder when
   creating a model and selecting it as the destination? Does it
   include everything in detail?"** The WHAT-WILL-APPLY card.
   `/api/folder/preview` answers with EVERYTHING the destination
   folder applies — the style lock ladder + full text, the animation
   lock with every clip description, every scoped default (slot
   bindings, block shape, target size, style budget) as its own
   inheritance ladder, and the export format mapping — and the START
   NEW ASSET dialog renders it under the folder picker the moment a
   folder is chosen (also for a typed new folder). The BULK dialog's
   banner gained the Clips row at the same time, so random/batch
   generation into a locked folder states the template it follows —
   and the prompt already carries it (animLock on /api/prompt/batch).
7. **"Why doesn't the setting have a full connection with the JSON AI
   input/output setting? Where's the prompt for the AI to configure
   those? Why doesn't every single section have the copy prompt and
   paste result? One prompt in JSON output that can set everything,
   and the JSON should be able to set which setting goes to which
   path."** db.settings.v1 (`studio/settings_ai.py`): one document
   format, one prompt builder (`/api/prompt/settings`), one applier
   (`/api/settings/ai` + `/api/settings/ai/apply`). The settings page
   carries the whole-tree row (COPY THE SETTINGS PROMPT / PASTE THE
   AI JSON) and an AI chip on EVERY section card (palette, animation
   defaults, scoped defaults, export mapping, engine & relay, export
   mirror). Every row says which SECTION lands on WHICH SCOPE
   (global / dir:<folder>); value null CLEARS; unknown sections and
   malformed values are REFUSED and reported, never silent; a fenced
   ```json paste parses. Verified in the browser: chip → menu → paste
   → "SETTINGS APPLIED — 1 section(s): exportFormats@global", the
   mapping select updated live.
8. **"A markdown to give like the system on how the system compiles
   things — the model and the animation — so my Java Minecraft-like
   game could compile them properly too."** **COMPILATION_SYSTEM_SPEC.md**:
   the DSL, the parse-and-validate pipeline, the designbridge.boxmodel.v1
   contract field by field, the bone/mesh math, and the ENTIRE runtime
   animation math ported verbatim — the clock, per-bone per-channel
   sampling, the twelve easing formulas, stepped playback, reset-to-rest,
   events/sockets/fx — plus a Java class sketch and the bit-for-bit test
   list.
9. **"How the system handles the gaps between the blocks so there's no
   gaps and the blocks can be placed in the accuracy of 1/8 of the
   block — the GCD of the sizes."** **STACKING_GRID_SPEC.md**: the
   1/8-block unit, the Core 12 heights table, the GCD law with proofs,
   the `yoff` lift rules, the four placement rules (top-face surface,
   side-face inherit, asset-top ray height, flat ground), the ops
   vocabulary, rendering/collision guidance, and property-test vectors
   for a port.

### What changed, file by file
- `ui/index.html` — the header rebuilt (three clustered bars, the
  search as a real flexible bar, #hist-cluster in the right bar, the
  BRANCHES pill removed, the CAD·OS chip removed, engine + build as
  status chips); the SCENE CARTRIDGES header split into title + toolbar
  rows; the new-asset dialog's WHAT-WILL-APPLY card; the bulk banner's
  Clips row; the settings page's AI SETTINGS ROUND row + the engine AI
  chip; #mode-rail-home in the bottom dock; 82-clip-picker.js loaded;
  every `?v=` tag at 2026.12.5-3.
- `ui/js/81-history-ui.js` — the undo/redo/history buttons anchored in
  #hist-cluster (the right cluster's segmented pill).
- `ui/js/51-automate-panel.js` — buildModeRail rebuilt: BUILD / SCENE /
  WORLD / AUTO in the bottom dock's #mode-rail-home (AUTOMATE is now the
  fourth segment; the separate header pill is gone).
- `ui/js/53-prompt-palette.js` — the PROMPTS key anchored after the
  AUTOMATE door in the middle cluster.
- `ui/js/17-wiring.js` — renderNewFolderPreview (the WHAT-WILL-APPLY
  card); the branch-map listeners re-homed; folder input listeners.
- `ui/js/74-project-vcs.js` — the BRANCH MAP door lives in the versions
  window header.
- `ui/js/15-render.js`, `ui/js/09-stage-bar.js` — the removed header
  ids cleaned up; `window.__sceneTick` in the frame loop.
- `ui/js/50-scene-mode.js` — the clip button + picker on placed actors;
  the scene tick.
- `ui/js/63-world-builder.js` — the placed-asset clip control is the
  custom picker button (details, hover preview, edit).
- `ui/js/82-clip-picker.js` — NEW: the shared clip picker (details,
  hover preview, pick, stand still, edit-as-revision) + extractClipDsl.
- `ui/js/69-batch-fix.js` — the CUSTOM EDIT mode (instruction box,
  scan via /api/prompt/editbatch, debounced rebuild, edit-aware filing
  labels).
- `ui/js/70-selbatch.js` — CUSTOM EDIT, ADD MISSING ANIMATIONS, LINT
  THE SET ops; the lint report modal; the custom-mode scan.
- `ui/js/27-ctx-menu.js` — "Add missing animations…" on the folder menu.
- `ui/js/79-settings-page.js` — the AI chips on every section card +
  the whole-tree AI round (setAiCopyPrompt / setAiPasteApply).
- `ui/js/22-bulk-create.js` — the Clips row (the folder's animation
  lock, visible before the prompt is copied).
- `ui/js/21b-filing.js` — the 'edit' filing label.
- `ui/css/studio.css` — #vcs-header-pill as a badge (hidden when empty).
- `studio/http_api.py` — BUILD_ID 2026.12.5-3; /api/prompt/editbatch;
  /api/folder/preview; /api/settings/ai; /api/settings/ai/apply;
  /api/prompt/settings.
- `studio/prompts.py` — editbatch_prompt (the custom-edit round).
- `studio/storage/meta.py` — animation_brief_batch grew missingOnly +
  the folder scope (the catch-up round).
- `studio/settings_ai.py` — NEW: db.settings.v1 (read, prompt, apply).
- `checks/e2e_test_2026.12.5-3.py` — NEW: 32 checks over the live API.
- `COMPILATION_SYSTEM_SPEC.md`, `STACKING_GRID_SPEC.md` — NEW: the two
  engine-facing specifications.

### Verified by actually driving it
`checks/e2e_test_2026.12.5-3.py` — 32/32 over the live HTTP API (the
custom-edit round incl. refusals, the folder preview payload, the
db.settings.v1 read/narrow/apply/refuse/fence cases, the settings
prompt, the catch-up round trip: lock → coverage → exactly-the-missing
prompt → merge → complete → empty second round). Regression floors
re-run clean: verify_v30 27/27, verify_all 40/40, prompt ops ALL PASS,
geometry 35/35. In the browser (fresh context, zero page errors): the
header at 1366/1920/2560 reviewed by a vision model — no overlap,
nothing cut off, the search bar fully readable everywhere; the SCENE
CARTRIDGES two-row toolbar; the new-asset dialog's WHAT-WILL-APPLY card
reading the folder's lock + clips; the bulk banner's Clips row; the
settings page's AI row + six section chips, chip → menu → PASTE THE AI
JSON → applied with toast + the mapping select updated live; the
batch menu's thirteen ops; the CUSTOM EDIT flow end to end (instruction
→ workshop → prompt carrying the instruction + sources → scan card);
the clip picker on a placed world asset (rows with duration/keys/bones,
hover previews, edit pencils); the mode rail BUILD/SCENE/WORLD/AUTO in
the bottom dock; world mode driven with an asset placed.


## 2026.12.5-2 — the import ledger, undo for (almost) everything, a measure mode, the studio's own mark, and the GCD stacking grid

### The problem this version is about
Seven operator asks, each answered with a real mechanism, not a label:

1. **"Select multiple assets and do the batch fixes for the selected
   ones."** The selection batch (BATCH PROCESSES on the selection bar)
   already aimed FIX / RESTYLE / RESIZE / MAP / ANIMATE / RENAME /
   EXPORT / DELETE / COPY-CONTENTS at the ticked set — this version makes
   every one of those rounds one-undo-step safe (below), and the
   fixbatch prompt for an explicit selection was re-verified end to end.
2. **"A history file like the IMPORTS — any AI output the user pasted —
   so I can see the latest batch import and where do those models go
   to."** The import ledger. Every pasted round now writes TWO records:
   a row in the automation log the new IMPORTS view reads, and one JSON
   line in `workspace/import_history.jsonl` — a plain file a text
   editor, a grep, or a backup script can read without the database.
   Each row says when, how many documents, which AI signed it, and — per
   model — WHERE it went: new asset, new version, replaced head or
   skipped, with folder, tag and compile status. Clicking a model opens
   it; clicking a folder jumps the library there.
3. **"The history system should be like for most of the actions, and
   maybe add an undo button somewhere on the UI where there's still
   some space."** The undo journal used to know delete / rename / move /
   copy. Now it also knows: asset CREATES, AI TAKES (every compiled
   revision), HEAD REPLACES, batch RESIZES, and whole PASTED ROUNDS (one
   Ctrl+Z rolls an entire intake back: created assets are removed,
   added revisions are dropped, replaced heads are restored byte for
   byte; Ctrl+Y re-files the same paste and re-points its undo at the
   fresh ids the replay minted). The header's left cluster carries
   UNDO / REDO / HISTORY buttons — labelled with the action each would
   act on, so pressing one is never a guess — and the HISTORY popover
   lists the journal itself, applied and undone rows marked apart.
4. **"A mode showing the dimensions of the model — the xyz height width
   length with lines on the edges."** The MEASURE mode: a bounding box
   on the asset's edges plus three dimension lines with tick ends —
   WIDTH, HEIGHT, DEPTH — each labelled in voxels AND metres
   (16 vox = 1 m). Stage-bar button + the M key; it follows the asset
   and vanishes when nothing compiles.
5. **"A proper logo, like one that shows on the Chrome tab."** The
   studio mark: three voxel cubes bridging two piers, drawn as SVG for
   the tab (plus a real PNG-in-ICO fallback and a 512px lockup for the
   README) — served by the studio server itself, so it works offline.
6. **"Showing the progress of the loading."** Two answers: the boot
   veil (the first seconds now say what is happening — connecting,
   reading the library, building the viewport — with the mark and a
   progress bar, instead of a black page that reads as a dead server),
   and busyProgress (multi-item actions show "4 / 12" and a filling
   track in the busy bar).
7. **"The handling of different block shapes in a structure — the
   coordinates so blocks stack directly on top or left/right without
   gaps — find the greatest common divisor of the sizes so every
   combination fits."** The stacking grid, exactly as proposed: every
   core form's height measured in 1/8-block steps, the GCD of those
   numbers is the snap grid (a quarter block for the twelve core
   forms), and every placement lands on it. Three flush lands: TOP face
   (on the neighbour's real surface), SIDE face (inherits the
   neighbour's lift, so rows raised on slabs stay raised), and ASSET top
   (blocks land flush on a placed model's real top from the exact ray
   height). The server's `place` op honours `yoff` too, and the world
   prompt teaches the contract.

Plus one more from the same list: **"configure where the models are
saved and where the data is saved and the default path to export to."**
The SETTINGS page (global scope) grew a STORAGE & PATHS card: the honest
map of where everything lives (workspace, database, model files,
backups, trash, undo journal, import history), and the ONE folder worth
re-pointing — the EXPORT MIRROR: set a folder once and every finished
export (single asset, selection, whole folder, repo zip) is ALSO written
there with the same name, proven writable before it is trusted. An
export must not fail because a USB stick was unplugged, so a mirror
that cannot be written is reported, never raised.

### THE MECHANISMS

- **THE IMPORT LEDGER** (studio/storage/autolog.py `log_intake` /
  `list_intakes`, studio/storage/intake.py, studio/http_api.py
  `/api/intake/history`, ui/js/58-automate-extras.js
  `openImportsLedger`, ui/js/51-automate-panel.js). The ledger never
  breaks an intake: every failure in it is swallowed, the paste files
  first, the ledger catches up. The AUTOMATE panel's WHAT HAS RUN card
  grew the third button (HISTORY / SOURCES / IMPORTS).
- **THE JOURNAL GREW OPS** (studio/storage/clipboard.py). `_apply_op`
  accepts composite ops (a LIST run in order = one Ctrl+Z for a whole
  multi-write action). New ops: `drop_commits` (remove added revisions,
  walk the head back, park artifacts in the trash so a
  rebuild-from-disk never resurrects a rolled-back revision),
  `restore_heads` (put an overwritten head back byte for byte),
  `restore_commit` (the exact inverse of a drop — same id, same bytes —
  so take-undo/redo can never drift), `recreate_project`,
  `reintake` + `reapply_resize` (redo replays that self-heal their
  entry's undo to the replay's fresh ids), and legacy `reapply_take` /
  `replace_head_again` for journals written by older builds. Journal
  writes are suppressed while a composite writer (an intake round, a
  redo) is mid-flight — one action, one entry, never one per document.
  Hooks: compile.py (take + replace), projects.py (create),
  resize.py (batch resize as one entry), intake.py (the composite
  round). undo()/redo() re-read the journal before moving the cursor —
  a replay may have rewritten its own entry mid-flight, and writing the
  stale copy read before the apply would silently drop that repair.
- **THE MEASURE MODE** (ui/js/05-stage-core.js). `meshGroupFromPayload`
  returns the asset's real extents; the overlay is a Box3Helper plus
  three dimension lines with tick ends and canvas-sprite labels
  (512-wide canvas — a 256-wide one clipped "W 6 vox · 0.38 m" to
  "6 vox"). Everything is `userData.helper`, so exports and thumbnails
  are untouched. Persisted with the view settings like BORDERS.
- **THE STACKING GRID** (studio/blockshape.py `FORM_HEIGHTS_EIGHTHS` /
  `gcd_eighths` / `stacking_grid_eighths` / `stacking_contract_text`;
  ui/js/63-world-builder.js `STACK_EIGHTHS` / `worldFlushPlace`;
  studio/prompts.py; studio/storage/worlds.py yoff passthrough already
  honoured `place` ops). The old top-face snap hardcoded quarters; the
  new one derives the grid from the GCD of the forms actually present,
  so a future form with a 1/8 profile snaps to 1/8 without edits.
- **THE MARK** (ui/assets/favicon.svg + favicon.ico + logo.svg, built by
  scripts/make_logo_assets.py — pure stdlib zlib/struct PNG-in-ICO).
  index.html links it with a theme-color; /favicon.svg, /favicon.ico
  and /logo.svg are served routes.
- **THE EXPORT MIRROR** (studio/storage/exports.py `mirror_export_bytes`
  / `set_export_mirror` / `paths_overview`, studio/http_api.py
  `/api/paths`, `/api/paths/export-mirror`, ui/js/79-settings-page.js).
  Wired into every export door: the direct zip routes, the single-asset
  and repo routes, and the export job worker (mirrored at completion).
- **THE BOOT VEIL + busyProgress** (ui/index.html, ui/js/45-boot.js,
  ui/js/03-ui-kit.js). The veil names each boot stage and is removed the
  moment the real UI paints — and after 30 s regardless, so it can never
  trap the page.

### VERIFIED (driven live, not assumed)

41-check end-to-end suite against a live server: health bump, all three
mark routes, the paths map, mirror set/probe/write (an export mirrored to
disk), seed asset, take + journal entry + undo/redo with exact commit
counts, intake round (ledger row + jsonl line + destinations), composite
intake undo/redo (assets removed, re-filed), replace + byte-exact
restore, batch resize + undo, the `while` loop guard ("while ran past
10000 passes"), world ops honouring `yoff`, the GCD helpers, the
selection fixbatch prompt, and the journal history view. Redo-replay
torture: intake and resize redo → undo walk back the REPLAY's own rows.
UI verified in a real browser: header buttons + popover, the ledger
(empty and populated), the settings paths card + mirror save ("writable
✓"), the measure overlay with full W/H/L labels, the boot veil.

## 2026.12.5-1 — the dropdowns close, the badge moves in, the lamps grow, and a download that shows its work

### The problem this version is about
Six operator reports, each traced to its root cause:

1. **"The search bar of the dropdown shows when the dropdown is not
   opened, and it covers things."** A CSS cascade tie: the studio
   stylesheet loads after the Tailwind CDN's injected utilities, and
   `.dbcombo-menu { display: flex }` beat `.hidden { display: none }` -
   so every enhanced dropdown rendered its filter menu PERMANENTLY open
   under the closed control, covering the page and eating clicks.
2. **"The button that is supposed to minimize and open the BUILD tab
   back up is dead."** It was not dead; it was buried. The invisible
   always-open combo menus stacked over the right slab's header and
   swallowed the click. Same root cause as (1).
3. **"The error badge overlaps the search bar" (the screenshot).** The
   badge was injected at the END of the left cluster - the widest,
   never-shrinking pill row on the bar. On a full window the pinned
   clusters filled the bar and the badge ran into the search button's
   space. A centred, overflowing middle strip spilled both ways instead
   of clipping one.
4. **"The CTX bar is nonsense - remove it."** It counted the compiled
   prompt's rough tokens with five squares, at 2000px+ only, and
   explained nothing. Removed; the honest size already rides the
   prompt well's own badge.
5. **"The light should be able to be MADE BIGGER, which should also
   affect how it illuminates. The physical size of it. Also direct me
   to where it is."** markerSize only grew the handle, never the lamp.
   And GO TO flew the camera NEAR the zone but never pointed at it.
6. **"Exporting hundreds of assets should be faster, and the loading
   should show more detail on its progress than just 'loading'."** One
   request, one spinner, no counts, no cancel - and one SQLite
   connection per asset in the build loop.
7. **"The AI should be able to CREATE its own SFX, like any other model
   or structure."** The sound bank track existed everywhere except the
   door a new asset comes through, its starter document, and its card's
   own download button.
8. **BrokenPipeError tracebacks** spamming the server console whenever
   a browser hung up mid-reply (a closed tab, an aborted fetch) - and
   the error handler then tried to ANSWER the dead socket, doubling it.

### THE FIXES

- **THE COMBO MENUS CLOSE (ui/css/studio.css, ui/js/03b-combo.js).**
  `.dbcombo-menu` is `display: none` by its own stylesheet now, opened
  by its own `.open` class - never by removing a utility class another
  stylesheet may out-cascade. Same defensive `#id.hidden { display:
  none !important }` guards added for the pods' collapsed pills and
  the errors badge. THE BUILD TAB'S COLLAPSE BUTTON WORKS AGAIN, and so
  does every dropdown's blur-close.
- **THE ERRORS BADGE LIVES WITH THE STATUS (71-errors-badge.js,
  index.html).** Injected into the middle status strip, right before the
  search door. The strip LEFT-ANCHORS and clips at its own right edge
  (a centred overflow spills both ways); the status cluster truncates
  instead of crushing the middle. Verified in the browser at 1920 and
  2560 px with the badge forced visible: a clean 12px gap, NEW_ASSET
  never pushed off screen.
- **CTX BAR REMOVED** (index.html, 12-prompt-engine.js) - and with it
  the decorative corner calibration marks, which sat behind the top
  bar's pills and read as broken layout.
- **A LAMP HAS A PHYSICAL SIZE (75-world-light.js, worlds.py,
  prompts.py).** `size` (0.25..8, default 1) on every light zone: the
  core orb and billboard scale with it, the PointLight's distance and
  decay scale with it (a size-3 lamp reaches ~1.9x farther and falls
  off softer at the same power), the animation tick applies the same
  scaling so it survives every frame, the AI's `light.zone` op carries
  it, and the world prompt teaches it. Old zones default to size 1 -
  unchanged. THE BEACON: clicking a zone's name, its GO TO button, or
  its gizmo in the viewport fires a 2.4-second vertical beam with two
  expanding sonar rings at the lamp - visible even with the gizmos
  toggled off - so "where is this light?" answers itself.
- **EXPORT JOBS (http_api.py, exports.py, 80-export-jobs.js).** From 8
  assets up, the export becomes a job: `POST /api/export/job` starts a
  worker thread, `GET /api/export/job/status` reports done/total +
  the current asset + cancel, `GET /api/export/job/fetch` delivers the
  bytes. The UI wraps the one shared `exportAssets(...)` in its own
  layer (loaded last), so every export door in the studio inherits the
  job route with zero caller changes. The HUD shows the count, the
  current asset, an ETA, and a CANCEL that actually stops the build.
  Perf: the selection is read in ONE pass (one connection), and the
  per-revision bytes are prebuilt by a 4-worker thread pool (zlib and
  the image codecs release the GIL). Under 8 assets: the direct
  one-request route, unchanged.
- **AI-AUTHORED SFX, END TO END (seeds.py, index.html, 77-sfx-track.js,
  runbook.py, 67-plan-steps.js).** A new SFX-track asset starts on a
  REAL compiling soundbank (three cues, one per voice family) instead
  of a model document; the START NEW ASSET dialog has its own SOUND
  BANK card; the bank's card has a one-click WAV button; the `create`
  op's vocabulary names the sfx track; AUTHOR A SOUND BANK is a
  one-click Plan Studio preset. The prompt side already taught the
  grammar (`prompt_sfx`) - the doors now match it.
- **WORLD BUILDING AS A PLAN (67-plan-steps.js, runbook.py).** The
  SCENE & WORLD preset teaches the phases: MEASURE FIRST (the `size`
  read), terrain with fills and loops, placement by exact name, light
  zones (size for lamps that must READ BIG), the lighting mode, then
  `world.validate` until the report is clean. The `world` op's
  vocabulary says it out loud, and the world builder's own selection
  phase (STAGED / FULL asset list) is a setting on the SETTINGS page
  now, with the scope ladder explained beside it.
- **THE PLAN STUDIO'S SETUP DOOR (67-plan-steps.js).** A SETUP... chip
  on the AI PERMISSIONS & SCOPE row closes the studio, lands on the
  SETUP tab, and says how to come back. The scoped defaults shape what
  the prompt promises; they were two surfaces away from the round that
  needs them.
- **NO MORE BROKEN-PIPE TRACEBACKS (http_api.py, studio_server.py).**
  `_send_bytes` guards the whole write (headers + body) against
  `ConnectionError`; the POST error handler no longer tries to answer a
  dead socket; `StudioServer.handle_error` swallows hangups quietly at
  the socketserver level too. Verified by slamming sockets mid-request:
  zero tracebacks in the server log.
- **SMALLER HONESTY FIXES.** The ALL PROJECTS pill no longer says
  "no projects yet" over a library full of unfiled assets (it counts
  folders, else assets, else says "empty"); new `size` values ride the
  world's saved lighting scenarios; the GPU string truncates with a
  tooltip instead of clipping mid-token.

## 2026.12.4-10 — one Plan Studio screen, one SETTINGS page with scopes, and exports that follow a mapping

### The problem this version is about
Four operator complaints, one root cause each:

1. **COPY refused to copy.** The Plan Studio's GENERATE PLAN PROMPT —
   COPY button answered "Pick the fields first" when the fields were
   already picked — it was the prompt BUILDER that had not answered
   yet, and the message blamed the operator for the app's own timing.
2. **A tab switch between the prompt and the paste.** CONFIGURE & PROMPT
   AI and PASTE & EXECUTE PLAN were two tabs of one modal, so every
   round trip was a switch: the prompt, its copy button and the paste
   box lived on different screens. Worse, the studio itself hid behind
   the AUTOMATE surface — open the surface, then hunt the button.
3. **The settings were scattered and half-trapped.** The colour palette
   lived in a folder right-click dialog, the animation defaults on the
   LOCKS page and in ANIMATE, the scoped defaults in a SETUP popover —
   and the SETTINGS button opened a small relay dialog only, while
   HIDING below a 2000px-wide window, which on a normal screen means
   the button was not there at all.
4. **No way to say which file a type of asset becomes when exported.**
   "The model should be exported as JSON and the texture as JPG" was
   not a setting; every export picked its format by hand, every time.

### THE PLAN STUDIO, ONE SCREEN (ui/js/67-plan-steps.js, studio.css)
- NO TABS. The modal is one screen, two columns: LEFT the round itself
  (TASK/GOAL + autonomous presets, AI PERMISSIONS & SCOPE, the FIELDS,
  AI capabilities); RIGHT both ends of the round trip stacked — THE
  PROMPT with its own COPY PROMPT button, and PASTE & EXECUTE with the
  live per-step preview and its own RUN IT. The footer keeps both
  actions for muscle memory. `openPlanStudio('execute')` (the old
  "Run a plan" doors) lands with the paste box focused, not switched.
- COPY IS NEVER A TWO-STEP DANCE. If the prompt is not built yet, the
  copy button BUILDS IT ON DEMAND (the manifest promise is shared with
  the opener, so a click that lands mid-load waits on the same fetch
  rather than failing) and copies the moment it lands. Only a server
  error can stop a copy — never a missing click. "Pick the fields
  first" is gone.
- THE AUTOMATE DOOR IS ON THE TOP BAR (`#top-automate-btn`), always
  visible, opening the studio from anywhere — no need to enter the
  AUTOMATE surface first. The command palette carries the same round.

### ONE SETTINGS PAGE, WITH SCOPES (ui/js/79-settings-page.js, ui/index.html)
- The SETTINGS button — now ALWAYS VISIBLE, no 2000px tier — opens a
  full page with a SCOPE RAIL: ENGINE & LLM RELAY (studio-wide), then
  GLOBAL, every PROJECT, every FOLDER, plus the WHAT APPLIES WHERE
  resolver (pick an asset, see every lock, clip requirement and export
  format that lands on it, and from where).
- The selected scope's editors, all in one room: the COLOUR PALETTE /
  style lock (textarea, save/clear), ANIMATION DEFAULTS (required
  clips, each name + description, notes), SCOPED DEFAULTS (texture
  bindings with MAP…, block shape, target size, style budget cx /
  detail / symmetry / proportions), and the EXPORT FORMAT MAPPING.
  Each section saves itself; the relay keeps its own SAVE at the
  bottom.
- The folder right-click "Style palette for this folder…" opens THIS
  page with the folder already picked — the same room from every door.
  The LOCKS page is now a redirect (openLocksPage → openSettingsPage),
  so the SETUP and ANIMATE "ALL LOCKS" buttons, old minimized tabs and
  the command palette land in the settings page too; there is no
  second half-settings page.
- Scope settings apply to the range you pick: GLOBAL covers the whole
  studio, PROJECT covers one project's corner, FOLDER covers a folder
  and everything under it — a more specific scope layers ON TOP, and
  anything a scope does not set is inherited. The rail's lock icons
  show which scopes carry anything.

### THE EXPORT FORMAT MAPPING (studio/storage/scopes.py, exports.py)
- A new scoped setting, `export_formats`:
  `{"model": "json", "prop": "glb", "texture": "jpg", "structure":
  "json", "flora": "json", "sfx": "wav"}` — which file each TYPE of
  asset becomes when exported. Built-in defaults: model/structure/
  flora → json, prop → glb (mesh interchange), texture → png, sfx →
  wav.
- Layered per track: a folder that says "textures leave here as .jpg"
  does not need to restate what models become; tracks a scope does not
  set fall through to the broader scopes, then the defaults. Invalid
  pairs (a texture mapped to glb) are dropped by the cleaner, never
  saved; an empty mapping clears the row.
- `fmt=mapped` on `/api/export/<pid>/<cid>/<fmt>` and on the bulk zip
  resolves the asset's track through the ladder and exports in that
  format. "Per export settings (mapping)" is FIRST in every export
  menu (asset, selection, folder, versions). A `.jpg` export converts
  the real render through Pillow (honest error if it is absent; PNG
  keeps working everywhere) — a real JPEG, not a renamed PNG.
- The strata.plan.v2 `scope` op accepts `export_formats` like every
  other scoped default, so a plan can set the mapping too.
  `/api/scopes` (with an asset named) returns `exportFormats` — the
  merged map that asset exports with.

### Verified
`checks/verify_v30.py` (27/27: scoped mapping save/merge/override,
mapped single + bulk exports with real JSON and JPEG bytes, the
cleaner refusing impossible pairs, the API's merged map, the plan op,
and the UI contract as static source checks), `checks/verify_all.py`
40/40, prompt-ops and geometry suites all pass. In the browser: the
AUTOMATE and SETTINGS buttons visible on a 1720px window, the Plan
Studio single screen with the prompt + paste together, COPY clicked
with the prompt deliberately unbuilt → "PLAN PROMPT COPIED, 17,502
chars", the settings page rail + scope editors + export mapping saved
(model→json, texture→jpg) and resolved live, and the folder
right-click opening the settings page on the folder's scope.

## 2026.12.4-9 — the runaway paste stopped, one Plan Studio, folders that select, and dropdowns you can type into

### The problem this version is about
A pasted World JSON placed its requested items and then spiralled - a
loop over the catalog, invented names, hundreds of unrequested assets -
because nothing counted placements and the resolver would rather place
SOMETHING than stop. The same round: "Build it in steps" vs "Run a plan"
vs "What the AI can do" were three confusing doors to one round trip;
folders had no checkboxes (empty ones answered "EMPTY FOLDER" when
ctrl-clicked); Batch Fix over a multi-folder selection silently pointed
at one folder; every native dropdown was a list you could not type into;
the plan runner's relay rounds landed in the history as confetti; and the
world paste preview counted ops when it should have counted BLOCKS.

### THE RUNAWAY WORLD PASTE, STOPPED (worlds.py, prompts.py)
- STRICT ASSET RESOLUTION: an `asset` op resolves an exact id, an exact
  name (case-insensitive) or an explicit user alias - never a fuzzy pick,
  never a wildcard, never a random library asset. A miss FAILS THE WHOLE
  PASTE (a fatal WorldAssetError) with the closest real names in the
  message, so the AI fixes the names instead of the operator discovering
  a scene full of strangers. An ambiguous name lists the candidates.
- THE ASSET BUDGET: one ops document places at most 250 assets
  (MAX_ASSET_PLACEMENTS; the doc may raise it deliberately with
  "assetCap": N). Loop expansion counts every asset op it EMITS and dies
  at the budget line before anything runs; a while whose body spawns
  assets runs on the budget, not the 10000-pass guard.
- THE COMPILED PREVIEW: /api/world/apply (both preview and apply) answers
  with a compileReport - rawOps, expandedOps, blocksAdded/Removed/net,
  uniqueBlockTypes, a per-variety blockBreakdown, assetsPlaced (+ a
  per-asset breakdown), the affected bounding box and warnings. The paste
  dialog renders it as a COMPILED PREVIEW CARD (live while typing for
  payloads under 50 KB, debounced), and a batch over 10,000 blocks or the
  asset budget needs an explicit checkbox before APPLY unlocks.
- THE WORLD PROMPT now forbids the failure by name: "NEVER loop over all
  assets or invent unrequested asset placements", the exact-resolution
  rule, the 250 budget, and the same caution lines the studio enforces.

### THE SELF-CHECKS, AT PARITY (checks/self_check_source.py, checks/self_check_world.py)
- self_check_source.py: every track cleanly - model, prop, texture,
  structure, FLORA (the broken side-silhouette branches fixed) and
  SFX/soundbank banks (cue list with voice/params/duration). Model rigs
  are serialized into the boxmodel shape and linted by the REAL
  boxmodel_lint rules R1-R10; bounds are reported in document units AND
  metres (16 vox = 1 m; 1 cell = 1 m for structures); clips are listed by
  name; colour slots and the ASCII footprint (top-down for models and
  structures, side silhouette for flora, measured bbox for props) stay.
- self_check_world.py: the real dry-run plus an OFFLINE simulator
  (--offline, or when no studio workspace opens) using the same
  control-op expander - raw ops, expanded ops, blocks added/removed,
  varieties, asset count, bounds are exact either way. A runaway loop,
  an invalid yoff, an unknown asset name, a >10,000-block or >250-asset
  SPIKE all exit non-zero (--allow-spike accepts a deliberate batch);
  the compile report and a block breakdown are printed.

### ONE PLAN STUDIO (67-plan-steps.js, 46-runbook.js, 48-plan-runner.js, 51-automate-panel.js)
"Build it in steps" and "Run a plan" are one modal now - PLAN STUDIO /
AUTOMATION, two tabs: CONFIGURE & PROMPT AI (the AI Permissions & Scope
stepper + the fields + the prompt) and PASTE & EXECUTE PLAN (paste box,
live per-step preview, RUN - walked page by page with stops). The TASK /
GOAL field sits at the top, with one-click AUTONOMOUS PRESET MODES (Full
Library Audit & Fix, Production Export Readiness Check, Auto-Texture
Unbound Slots, Scene & World Assembly) that pre-populate the goal and
the fields; "What can the AI do" lives inside as the AI CAPABILITIES
list. TASK GROUPS: strata.plan.v2 and automation_log gained taskGroupId
+ taskTitle; a plan that carries them (or a follow-up plan pasted while
a task runs) lands under ONE collapsible folder in the automation
history - the relay loop reads as one thread, not confetti.

### FOLDERS THAT SELECT (15-render.js, 21-selection.js, 30-selbar.js, 27-ctx-menu.js)
Every folder row (list and grid) carries a checkbox in select mode:
click toggles the folder, shift+click range-selects across every visible
folder AND asset, ctrl+click grabs the folder AND its contents (empty
folders included - "EMPTY FOLDER" is gone). The bar reads "N folders, M
assets selected". BATCH DELETE takes one confirmation for folders +
everything under them, and a VCS restore point is committed first - the
undo journal. BATCH EXPORT expands the ticked folders into one export
set. Batch Fix over the ticked folders opens the multi-folder round.

### THE MULTI-FOLDER BATCH FIX (69-batch-fix.js, prompts.py)
Select 2 or 3 folders, open Batch Fix: the full folders[] rides the
round (no collapsing to folders[0]), the header shows removable scope
chips ("Fixing across 2 folder(s): v9a/ ×, v9b/ ×") plus a + ADD FOLDER
picker, the title says "BATCH FIX — 2 FOLDERS AT ONCE", and every broken
asset row is badged with its own folder path (v9a/, v9b/). The prompt
itself names every scoped folder and tags each asset with its own.

### THE SEARCHABLE DROPDOWN (ui/js/03b-combo.js, studio.css)
dbComboSelect: one lightweight combobox that progressively enhances the
studio's dropdowns (.ds-select + any select that asks) - type-to-filter
(substring then fuzzy, matched characters highlighted),
ArrowUp/ArrowDown/Enter/Esc/Tab, a smart viewport flip so the menu opens
downward or upward as space allows, and one frosted dark-glass style on
every modal and panel. The native select stays as the source of truth;
picking fires a real change event, so existing listeners never know.

### Plus, from the same handoff (the -8 items landed here):
- FULL LIGHT GIZMOS + markerSize (75-world-light.js, worlds.py): each
  zone is a glowing core orb + a billboard glow + a translucent range
  sphere + a ground ring; markerSize (0.5..10, default 1.75) resizes the
  MARKER only - never brightness or reach; clicking a row (or its GO TO
  button) flies the camera to the zone and selects it; clicking a gizmo
  in the viewport selects it in the list; a GIZMOS toggle hides them.
- FULL SCENARIO SNAPSHOTS: light.scenario save=true remembers what
  everything was PLAYING (placed asset clips, group anims) beside the sun
  and zones; switching restores the whole rig.
- world.validate: a READ-ONLY audit (endpoint + strata.plan.v2 op) with
  world-space AABBs for placed assets and groups, and an issues list of
  overlaps, floating assets and out-of-bounds boxes.
- FORM ID 12 PARITY (structurebridge.py): NATURAL_COLUMN is Form ID 12
  (STRATA v8.0 owns that row in bf.ShapeMesher); ground_extend moved to
  13 and diag_brace_45 to 14.

### Verified by hand this round
checks/verify_v29.py: 31/31 (compile report numbers, fatal asset errors,
the budget, spike warnings, markerSize, full snapshots both directions,
world.validate as endpoint + plan op, form-id parity, task groups in the
history, the multi-folder repair prompt, the taught prompts). All five
earlier verify suites re-run: v24 0 fails on a fresh workspace, v28 ALL
PASS, v25/v26 fail only their hardcoded old-version assertions, v27's 2
fails reproduce identically on the -7 bundle (pre-existing). The
geometry suite passes 35/35. In the browser: the page boots clean at
2026.12.4-9, five dropdowns enhanced, presets preload the goal, the
paste preview card shows live numbers, folder checkboxes + shift-range
and the counter work, the multi-folder fix modal shows chips + badges,
the markerSize slider resizes the orb while the reach sphere keeps its
radius, and the GO TO flight lands with the halo on - zero page errors.

## 2026.12.4-7 — the dead button brought to life, a lighting rig both hands can drive, and sound as an asset

### The problem this version is about
Eleven requests in one round, and one of them was a corpse: "im unable to
copy the model sources when selecting multiple model" — because the menu
entry that promised it had never had a function under it. The rest: the
world's lighting was one sun with no zones and no modes; the folder's fix
was two menus deep; parts could only be selected one at a time; slabs
stacked with gaps; the tab bar stood on the bottom dock; the paste-ops
box was a one-line input with a RENAME button; there was no batch resize,
no sizes read for a multi-phase plan, no way to author sound as an asset,
and no way to make two assets act as one animation. Plus the implementers'
JSON-format critique, which deserved a system, not a reply.

### THE DEAD BUTTON (ui/js/70-selbatch.js)
COPY THE CONTENTS and RESTYLE on a multi-selection threw ReferenceError —
the functions were never written. Both implemented (per-asset head
documents via the lazy full view, fenced and named), plus a new BATCH
RESIZE entry in the same menu. Browser-verified: 3 ticked assets → 3
named fenced documents on one copy.

### THE LIGHTING RIG (studio/storage/worlds.py, ui/js/75-world-light.js)
- world doc: `lighting: {zones, scenarios, active}` — normalized,
  clamped, old worlds untouched.
- ops: `light.zone` (place/tune/remove, anim = none|pulse|flicker|
  breathe|spin), `light.scenario` (save=true snapshots the CURRENT
  sun+zones; a bare name switches the whole rig; off deletes; clear
  deactivates), `light.set`. The world prompt lists the rig as it stands
  and teaches the ops.
- the LIGHTING card in the world panel: add a zone at the screen centre,
  tune colour/reach/power/animation inline, SAVE MODE AS…, one-click mode
  chips. Each zone is a real THREE.PointLight with a visible bulb,
  riding the same worldTick as the block groups.

### THE FLUSH STACK (studio/storage/worlds.py, ui/js/63-world-builder.js)
Blocks carry an optional `yoff` (0/.25/.5/.75) — the half-cell lift.
Placing against a block's TOP face snaps flush onto its real surface:
a cube on a slab sits at y+0.5, a slab on a quarter plate at +0.25 —
stacked WITHOUT the gap. The ghost shows the flush landing before the
click; old worlds render byte-identically; invalid yoffs are refused
loudly; ops may pass yoff on place/fill (the prompt teaches it).
Structures already stack thin parts flush by coordinates (test_geometry
keeps proving it).

### THE FIX-ALL, TOP-LEVEL (ui/js/27-ctx-menu.js)
Right-clicking a folder leads with "Fix all in this folder…" and the
broken count as the hint, instead of hiding it under Batch rounds.

### MULTI-PART EDITS (ui/js/11-components.js, ui/js/76-parts-batch.js, studio/storage/parts.py)
ctrl/shift-click builds a SET of parts (viewport or list; the old single
selection unchanged). The PARTS BATCH bar: RECOLOR / MOVE / SCALE /
DELETE / COPY across the set, each a transform on the document's own
text, filed as the asset's NEXT revision via POST /api/parts/action —
the compiler judges every edit.

### THE CORNER DOCK (ui/css/studio.css, ui/js/73-windows.js)
The tab bar docks bottom-RIGHT (the bottom-centre is the dock's own
ground), a corner switch flips it to the left, remembered. Measured in
the browser: chips span x1057–1268 of 1280; the centre is clear.

### THE PASTE BOX, FIXED AT BOTH ENDS (ui/js/63-world-builder.js, 32-ask-dialogs.js)
PASTE WORLD JSON is a wide 20-row textarea with "PREVIEW THE OPS", a live
parse preview (op counts while typing, lighting ops highlighted) and a
PASTE FROM CLIPBOARD action. The ask dialog's confirm default is the
neutral OK/SAVE now — RENAME leaked onto every single-line door,
including paste-AI-JSON boxes, because it was the default; the three
real rename doors (asset, folder, project) say RENAME explicitly.

### BATCH RESIZE + THE SIZES READ (studio/storage/resize.py, studio/runbook.py)
- POST /api/assets/resize: factor (e.g. 0.75) or targetHeight (fit each
  to a height, measured first). Geometry only — tuples and primitive
  scalars; colours, clips, timings, angles untouched. Filed as each
  asset's next revision; a bad scale is a visible FAILING revision.
- plan ops: `resize` (preview + apply, same storage path as the
  selection door) and `size` — the SIZES read: per asset WxHxD in VOX
  AND METRES (16 vox = 1 m, the one conversion), part counts, shape
  census, clips. The plan prompt teaches THE TWO-PHASE PATTERN:
  measure (size/inspect), compute (factor = target/measured — say the
  numbers), then act. Never hardcode a size you did not read.

### SFX AS A TRACK (studio/soundbank.py, designbridge.py prompt_sfx, ui/js/77-sfx-track.js)
`soundbank <name>` documents — the same sfx statement the model track
knows, standing alone. Compiles as kind 'sfx' ("N s of sound"), the
SFX track button + AUTO resolution, its own grammar door (voices with
defaults, params with ranges, naming conventions, craft), the SOUND BANK
card on stage (PLAY per cue, PLAY ALL), and the WAV bank export
(fmt 'sfx' — what previewed is, sample for sample, what downloads).
Events in any model and world ops cue a bank's cues by name.

### THE SCENE TIMELINE (studio/scene_timeline.py, ui/js/78-scene-timeline.js)
A saved scene now carries a timeline (db.scene.timeline.v1): every
placed asset is an ACTOR (role auto-named), and timed steps — spawn,
hide, move (to+dur+ease), rotY, scale, clip (the actor's own, evaluated
against its own rig), fx, sfx, camera — play them as one vignette. The
shooter-and-bullet example from the request is the taught shape: the
bullet is a placed asset, hidden until its t, moved to the target, fx +
sfx at the impact. PLAY/STOP/LOOP in the scene panel; the AI doors —
POST /api/scene/prompt (the scene's real actors and their REAL clips)
and POST /api/scene/timeline (validated: unknown actors refused with
the real list). Placed scene items now carry their boneSubs/clips/sfx
defs; old scenes migrate in place.

### THE JSON-FORMAT CRITIQUE, ANSWERED AS A SYSTEM (JSON_FORMATS.md, studio/boxmodel_lint.py)
The implementers' critique got a lint engine and a spec, not a reply:
- the LINT (R1–R10): unknown bone/clip/socket/cuboid references, parent
  cycles, out-of-order t values, empty clips, missing units, overlapping
  scales — each with a did-you-mean (the rotor_wheel vs rotor example
  lints to "did you mean 'rotor'?" live). Endpoint POST /api/boxmodel/lint
  + plan op `lint`.
- UNITS, DECLARED ONCE: every studio export carries units + voxPerMetre
  and NO scale of its own; one displayScale, wherever the machine is
  registered (spec'd for machines.json).
- the schemas, the idle_*/run_ convention, the explicit-fields spec
  (blockId/model/animPowered/animIdle preferred over implicit chains),
  the paint-recipe dictionary spec, the naming-drift table, and the
  per-cuboid-texture decision (deferred to the asset track, shape
  reserved): all in JSON_FORMATS.md.
- FEATURE_SOLUTIONS.md: for EVERY request above — the problem, the
  approaches considered, the chosen one and WHY, the implementation, and
  what it does now (the "compile your thoughts" the operator asked for).

### Browser-verified (headless, driving the real studio, zero console errors)
build 2026.12.4-7; the paste box (20-row wide textarea, "PREVIEW THE
OPS", live op-count preview "3 op(s) · place×1, light.zone×1,
light.scenario×1"); the lighting card (zone added via the button, one
real PointLight in the scene, all tune controls present); the taskbar
(chip docked x1057–1268/1280, corner toggle flips to x12 and back);
the folder menu ("Fix all in this folder… / all compile" first);
the selection batch (COPY THE CONTENTS + BATCH RESIZE present, the copy
itself exercised end to end); multi-part selection (3 parts, scope row
"3 PARTS: …", the batch bar with all five actions); the SOUND BANK card
(auto-rendered, 3 PLAY buttons + PLAY ALL, cue click clean).

### checks/verify_v28.py — 47 assertions, ALL PASS
world lighting ops + scenarios + prompt; yoff rides/refused/old-world
compat; resize factor/target/refusal; the size read (vox+metres+
voxPerMetre); the lint op (rotor_wheel did-you-mean, out-of-order t,
units warning); the resize plan op; the sfx track (compile, track,
mesh cues, WAV export); parts actions (recolor/move/scale/copy/delete);
the scene timeline (roles, prompt, apply/refuse, persistence). The older
suites all still pass: verify_all 40, test_geometry 35, prompt ops,
filing options, model prims.

## 2026.12.4-6 — ONE filing module everywhere, and the batch repair says "the fixed versions"

### The problem this version is about
"why does it say file as new copy? IT SHOULD BE THE FIXED VERSION. THERE
SHOULD BE A TOGGLE FOR WHERE IT IS BEING PLACED IF IT'S SEPARATE MODEL,
AND IT SHOULD BE BY DEFAULT A NEW VERSION OF THE SAME FOLDER WHEN WE'RE
DOING THE BATCH ERROR FIXING, for the menu that we have on the all the
errors thing. WE SHOULD HAVE A MODULE FOR THE PROMPT STUFF related to the
model and parsing the model, WHERE NO MATTER WHERE THAT INPUT IS, IT
SHOULD HAVE ALL THE COMPLETE THINGS LIKE THE FOLDER LOCATION, NEW VERSION
OR COMPLETELY NEW COPY AND STUFF LIKE THAT."

Three doors filed AI answers (INTAKE, CREATE, the BATCH WORKSHOP) and
each described the landing differently, in different words, with
different defaults. The batch repair round — the one reachable from the
errors panel — never showed WHERE the answer would land at all; the
operator only found out from the receipt, after the fact, and the one
word that leaked through ("new copy") was the landing they did not ask
for.

### THE FILING OPTIONS BLOCK (ui/js/21b-filing.js — new module)
One block, rendered by every door that parses AI output and files it.
No matter where the input is, it always carries the COMPLETE set:

- **WHERE IT LANDS** — the placement toggle, one vocabulary everywhere:
  `NEW VERSIONS` (each document becomes the next revision of the asset
  whose name it carries — same asset, same folder, nothing new created),
  `REPLACE HEADS` (overwritten in place, same tag, no history added),
  `NEW COPIES` (every document becomes a separate model, `<name>_copy`,
  originals untouched), `DECIDE PER NAME` (names that exist stop and
  ask: replace / version / copy / skip), and — intake only —
  `ALL NEW ASSETS`.
- **THE FOLDER LOCATION** — where new assets and copies land, from the
  live folder list plus a type-a-new-folder input. For versions and
  replacements the field LOCKS and says why ("versions stay in each
  asset's own folder") instead of pretending to matter.
- **THE TRACK** for new assets (auto / model / prop / texture /
  structure), wherever the door did not already have its own.
- A one-line contract under the toggle stating exactly what will
  happen, before it happens.

`renderFilingOptions(host, cfg)` renders it; `readFilingOptions(host)`
reads it back; `presetFilingOptions(host, path)` points it at a folder
(the context menu's "intake here"). Placement choice is remembered per
door (`designbridge.filing.<id>`), except where the default IS the
contract (below).

### THE DOORS (what changed in each)
- **THE BATCH WORKSHOP — fix/restyle (69-batch-fix.js, the "all the
  errors" menu, reachable from FIX EVERYTHING in the errors panel, the
  workshop card, folder right-click and the selection batch):**
  the modal now renders the block above the file button, and the FILE
  BUTTON ITSELF follows the toggle — `NEW VERSIONS` → **"FILE AS THE
  FIXED VERSIONS"** (restyle: "FILE AS THE RESTYLED VERSIONS"), copies →
  "FILE AS NEW COPIES", replace → "REPLACE THEIR HEADS", per-name →
  "FILE — DECIDE PER NAME". The note line states the landing too.
  **Default is NEW VERSIONS, and it STAYS the default: the round re-opens
  on NEW VERSIONS every time (`remember: false`)** — that is the whole
  point of a batch repair, and one round filed as copies must not
  silently make every future round file as copies. For a selection
  round, the folder field defaults to the most common folder among the
  ticked assets (it only feeds copies and unmatched names).
- **INTAKE (index.html + 25-intake.js):** the old three-column grid
  (Routing / New-assets-land-on / Folder) is now the Routing select plus
  the shared block. AUTO offers ask (default, remembered) / versions /
  copies / replace; the ALL VERSIONS and ALL NEW modes lock the block to
  their one semantics instead of hiding it, so the contract is always on
  screen. The detect line names the landing live
  ("1 document · 1 match an existing asset · landing: NEW VERSIONS"),
  and the explain line is generated FROM the placement — the old
  hand-written "file it as a new copy" sentence is gone.
- **CREATE (index.html + 22-bulk-create.js):** the block sits outside
  the three stages, so the landing stays visible at step 3 where the
  answer is actually pasted; both paste paths (source mode and staged
  briefs) carry its placement as `dup`. Default DECIDE PER NAME (CREATE
  is about new things; a collision is unexpected), full toggle one click
  away. Its own folder and track fields stay where they were, so the
  block shows placement only.

### Browser-verified (headless, driving the real studio)
- Batch fix via the errors panel: block renders, NEW VERSIONS picked,
  button reads "FILE AS THE FIXED VERSIONS"; toggling copies / ask /
  replace flips the button label and the folder lock each time; filing a
  repaired `broken_lamp` landed as **v2 of broken_lamp, PASS**, no
  duplicate dialog, receipt "v2 of broken_lamp".
- Intake: routing re-renders the block correctly in all three modes;
  filing a `tower` document under DECIDE PER NAME raised the collision
  dialog ("village/tower · head v3 · PASS", choices replace / version /
  copy / skip + ALL: buttons); cancelling wrote nothing; per-name NEW
  VERSION filed v4 PASS; NEW VERSIONS placement filed straight through,
  no dialog.
- Window system regression intact: settings / intake / bulk / batch
  workshop each still carry exactly ONE controls cluster, ONE minimize,
  ONE close.
- API-level (`scripts/verify_filing_options.py`, 25 checks): dup=version
  advances the head (v1→v2) with no new asset and the folder untouched;
  dup=replace overwrites in place (tag stays); dup=copy creates exactly
  one `tower_copy` in the chosen folder with the original head
  untouched; dup=ask returns needsDecision and writes nothing; a
  document naming nothing known lands as a new asset in the round
  folder; per-name decisions still override.
- Regression floors: `checks/test_geometry.py` 35/35, `--audit` 14
  revisions agree, `checks/verify_v27.py` 26/26 (SFX bank export, world
  control ops, Core 12 forms, coordinate handling).

## 2026.12.4-5 — the stale-browser fix, dormant tabs that come back, and true/false

### The problem this version is about
"IT'S STILL CLOSED AND I'M STILL UNABLE TO EXPAND IT" on a build where
the window system itself was correct: the browser was still running the
OLD one. A cached script chain serves last week's JS, last week's JS
keeps its remembered fold/tab state, and no amount of fixing the new
code changes what that browser does. Plus two real bugs found by
DRIVING the studio in a real browser (headless, scripted, 28 popups
deep): a minimized PLAN RUNNER tab never survived a reload, and a
dormant tab's chip could never restore it.

### THE STALE-BROWSER FIX (index.html, 73-windows.js)
- CACHE BUSTING: every `<script src>` and the studio stylesheet now
  carry `?v=<build>`, so a new build can never inherit an old script
  from the HTTP cache. The visible stamp (`BUILD 12.4-5`) tells you
  which build is actually running; its tooltip says what to do.
- BUILD-STAMP RESET: `window.DB_BUILD` is injected by index.html; at boot,
  if the stored stamp differs from the running build (including "no
  stamp at all" - every build before this one), EVERY remembered window
  state is dropped once: saved positions, fold keys, the whole tab
  store. A browser that last ran -3 or -4 starts this build as clean as
  a fresh profile. Same-build reloads keep everything, as intended.
- Verified in-browser by PLANTING a -4 browser state (stale tabs, an
  offscreen position, a `dyn` fold key) and reloading: stamp updates,
  stale keys gone, taskbar empty, every popup openable.

### THE TWO REAL TAB BUGS (73-windows.js)
- DORMANT TABS NEVER RESTORED: `dbTabFocus` checked for a live card
  BEFORE running the dormant re-opener - but a dormant tab (a popup
  built on demand, like the plan runner after a reload) has NO live
  card. Every dormant chip went straight to "TAB UNAVAILABLE". The
  re-opener now runs FIRST, then the card it created is resolved.
- MINIMIZED PLAN RUNNER DID NOT SURVIVE RELOAD: `dbTabPrune` deleted
  any tab whose modal id was not in the DOM - true at boot for every
  on-demand popup, so the chip the reload was supposed to restore was
  deleted by the same boot. A tab with a safe opener (or a live modal)
  now always survives.
- Browser-verified end to end: open a plan -> minimize -> reload -> the
  THE PLAN chip is there -> click -> the runner returns WITH its plan
  text and pages -> close works.

### TRUE/FALSE IN WORLD CONTROL OPS (studio/storage/worlds.py)
- `"while": "cond=false"` answered "condition is empty": the
  expression tokenizer knew variables, numbers and operators but not
  the boolean literals. `true` and `false` are tokens (and atoms) now.
- Verified live: for/let/if/while with $variables builds 4 towers at
  x=8/16/24/32, glass only on even passes, a `while false` body runs
  never - 706 blocks, exactly as written.

### Browser-verified (28 popups, every one the same drill)
settings, texture library, find, command palette, intake, bulk,
branch map, prompt palette, locks, feature matrix, plan steps, stats,
cleanup, automation history, sources, errors, identity, new design,
rename, block plan (structure open), folder picker (asset), selection
batch (ids), animation (its real button), batch workshop (its real
button), batch mapping (its real button), project history, palette
sheet, changelog - and the plan runner (with plan text). Each: exactly
ONE minimize + ONE close, one controls cluster, minimize docks a chip,
the chip restores, the fixed close closes, no popup left open.

## 2026.12.4-4 — one fixed minimize/close pair, and a real tab bar

### The problem this version is about
A popup could grow a second minimize button in a different corner: the fold
control was injected into a guessed header row, then rebuilt on the row the
geometry check picked, and the old node was never removed. A remembered fold
could also leave a popup closed with no obvious way back, and there was no
single place that answered "which popups are open, and which are minimized?"

### THE WINDOW CONTROLS (73-windows.js, studio.css)
- Every popup now gets exactly ONE minimize + ONE close, in the same place:
  the end of its real top row. The pair is a single DOM node that is MOVED
  when the header is re-resolved, never rebuilt - the double-minimize bug
  cannot return.
- The popup's own X is hidden and driven from the fixed close, so the real
  close handler still runs. Popups with no X fall back to CANCEL/CLOSE, then
  to hiding the backdrop.
- Every static backdrop is auto-wired at boot, including the ones the old
  registry skipped (animate, texture library, palette sheet, project
  history, block plan, folder picker). Runtime modals stay covered by the
  existing observer, and a rebuilt card gets its pair put back.

### THE TAB STORE & TAB BAR
- `designbridge.win.tabs` is the single record of which popups are open and
  which are minimized (title + backdrop id; positions stay in the per-window
  keys).
- Minimize docks the popup into a bottom-centre tab bar. The chip restores
  it, the chip's X closes it properly. Open popups also appear as chips, with
  minimized ones highlighted. A chip is two real buttons (restore + close),
  so both are keyboard- and screen-reader-reachable.
- Minimized tabs survive a reload as dormant chips and re-run their real
  open function when restored; tabs with no safe opener expire instead of
  restoring an empty shell.
- Old `::fold` keys are deleted on boot and any folded card is unfolded, so
  a stale collapse can never hide the UI again. RESET ALL WINDOWS clears the
  tab store too.
- Browser-verified: one minimize/close pair per popup; minimize docks and
  restores; the chip's X closes both a live and a dormant tab; a minimized
  command palette survives a reload and comes back with its input and list;
  the settings native X is hidden and the fixed close drives it; open and
  close both update the chip list.

## 2026.12.4-3 — the collapse fix, geometric primitives, and the bundle cleaned

### The problem this version is about
One minimize press folded every dynamic popup at once (they all shared one
persistence key, "dyn"), a fold could hide the wrong row (a bottom Cancel
button or a floating X could be picked as the "header", leaving a coloured
empty card with no way back), and popups rebuilt by their own render
functions lost their window wiring entirely. On top of that the model track
spoke only in axis-aligned boxes, and the bundle shipped AI-generated tree
prototype files the operator never made and did not recognise.

### THE WINDOW SYSTEM, REBUILT (73-windows.js)
- Per-popup identity: explicit key > backdrop id > card id > title hash >
  none. No popup ever reads another popup's fold state again - folding one
  can no longer fold the rest. A popup with no stable identity keeps its
  fold in memory only, which is still one independent state per element.
- Top-zone header detection: only a close button in the top band of the card
  may drive header choice, and the guess is re-verified against real
  geometry every time the popup actually shows. A footer Cancel or a
  floating X can never again become the drag/fold row.
- Guaranteed way back: a fold is only ever applied or restored when a real
  fold button exists on the same header row; closing a folded popup now
  closes it instead of silently unfolding it; double-clicking the fold
  button forgets that panel's saved position and fold state.
- Self-healing wiring: registry modals re-resolve their card on every DOM
  rebuild, and runtime-built ID-styled overlays (cleanup, stats) are caught
  by id even though they carry no fixed/inset classes.
- RESET ALL WINDOWS in the settings modal (and window.dbWinResetAll() in the
  console): forgets every saved window position and fold state - no
  combination of remembered states can leave the UI unreadable.
- Legacy "dyn" keys written by older builds are deleted on first boot.

### GEOMETRIC PRIMITIVES on the model track (designbridge.py)
- New statements in the same grammar and the same bones: `cyl` (r2= taper,
  hole= pipe), `sphere`, `dome`, `cone`, `pyramid`, `wedge` (dir=n|s|e|w),
  `hexagon`, `prism n=3..64`, `ngon` (n=8 default). Each accepts `spin=`
  yaw, `tilt=` pitch and `array count= dx= dy= dz=` stamping; boxes accept
  `array` too. One line can now stamp ribs, spikes, teeth or fence posts.
- They flow through EVERYTHING with no new plumbing per consumer: the ASCII
  views, the colour PNG preview, the 3D viewport payload, the GLB and OBJ
  exports, the model report (boxes + shaped prim counts per bone).
- Winding is correct by construction (measured: cylinder volume matches
  pi*r^2*h within tessellation tolerance); every malformed parameter is a
  loud diagnostic with a FIX line, never silent geometry.
- 18 new regression tests in checks/test_model_prims.py, all passing; the
  AI-facing grammar prompts teach the primitives with a choice guide
  (barrel = cyl, helmet = dome, crystal = hexagon, spikes = cone array...).

### THE BUNDLE, CLEANED
- flora_sources/ (the two AI-generated prototype trees, their previews and
  exports) moved OUT of the studio bundle into a separate flora_prototypes/
  folder next to it - they were review artefacts, not studio content, and
  they did not match anything the operator had actually made.

### CHECKS (all executed against the running studio)
- checks/test_model_prims.py 18/18; checks/test_geometry.py 35/35;
  designbridge selftest, florabridge selftest, verify_prompt_ops.py;
  checks/verify_all.py 40/40 against a live server on :8777.
- Browser-verified: fold one popup -> every other popup unaffected; folded
  state survives close/reopen per popup; unfold restores the contents;
  RESET ALL WINDOWS clears every saved key.

## 2026.12.4-2 — the flora track, geometry-aware validation, and the relay gaps closed

### The problem this version is about
Trees compiled as buildings. Track choice was a SIZE rule - small trees to
the model track, large ones to the structure track - when the real fault was
vocabulary: the Core 12 is columns, girders and slabs, and no amount of size
budget turns architecture into botany. The validator agreed with anything
that filled adjacent cells, the rotation table answered `ori=4` when a human
meant "flip it", two ops named in every design document (GROUND_EXTEND,
DIAG_BRACE_45) did not exist in the grammar, and out-of-bounds cells
vanished without a diagnostic.

### THE FLORA TRACK (florabridge.py, new)
- Organic vegetation is its own track at ANY size, routed by the first
  token `flora` and hinted for AUTO assets (tree/mangrove/cedar/...).
- Trunks, roots (buttress/stilt/flare with terrain embedding), branches at
  explicit junctions with sub-forks, canopy as noise-displaced watertight
  lobes centred ON branch tips, and secondary vegetation: moss, vines,
  fungal shelves, needle tufts, hanging/biolum fronds, and DECLARED floats
  (`float <id> reason="..."`).
- Continuous surfaces: parallel-transport rings bridged per section, so a
  trunk of many sections is ONE tube - no seams, no stacked boxes.
- Geometry-aware validation over sampled surfaces: connected components,
  root->trunk->branch path, unintended gaps, junction distance, ground
  anchoring, out-of-bounds always reported, floats only when declared with
  a reason. CONTACT_TOL = 1.4 px; an edge kiss never samples.
- Six preview views per asset (front/rear/side/three-quarter/silhouette/
  connectivity diagnostic) rendered by designbridge's software renderer,
  plus STL/OBJ/strata.flora.v1 JSON exports with px_per_m baked in.
- Units resolved and enforced everywhere: 16 px = 1 m (24x32x24 = 1.5x2x1.5 m,
  not 3x4x3), printed in every report and asserted in the tests.

### GEOMETRY-AWARE VALIDATION (structurebridge.py)
- `cells_touch()`: two neighbouring cells connect only when their ACTUAL
  rotated shapes share surface (5x5 sampled face grids, cached). The
  slab_half stacking gap, the girder's zero horizontal contact, and floating
  chunks are now detected and named.
- Floating geometry and out-of-bounds placements are ERRORS that block
  READY; `put()` records every discarded coordinate instead of returning
  False silently.
- `verdicts = {syntax, geometry, visual}` ride every CompileResult; a
  geometry FAIL blocks READY exactly like a syntax error (was: warnings
  sailed past the gate).
- Semantic orientation names derived at import by probing the rendered
  pieces (`ori=top`, `ori=along_z`, `ori=solid-low:north`, `channel:x/z`,
  `cut:<side>`), resolving to VERIFIED engine indices; the lexicographic
  table itself is untouched (FormLUT compatibility), duplicate names resolve
  to the identity index, integer oris are range-checked instead of clamped.

### THE MISSING OPS ARE GRAMMAR NOW
- `ground_extend` and `diag_brace_45` added as forms 12/13 - appended, so
  engine FormLUT indices 0-11 are byte-identical; the engine needs matching
  rows with the same piece definitions.

### THE RELAY GAPS (from the operator's list)
- Clicking an asset in WORLD mode adds it to the world palette (already
  wired; verified end to end with the palette picker and mesh placement).
- Plan history rows are clickable RESUME pages (verify pass; the archive
  carries where each plan stopped and what ran).
- The mystery glow behind the top panels: the header LED ring, telemetry
  capsule ping and the hardware card's activity sweep all ran FOREVER.
  The LED now flashes once per compile result; the telemetry dot is static;
  a folded hardware card pauses its sweep and dims its dot - folded means
  visually still.
- Folders are objects: Ctrl/Cmd+click a folder selects everything inside
  (structure kept, sub-folders included), matching the context menu's
  "Select all N inside".
- Flora taught to the studio: document routing, AUTO hints, UI track
  icons/labels, self_check_source accepts flora documents (verdicts + ASCII
  side footprint).

### VERIFIED
- checks/test_geometry.py (NEW, 35 tests): adjacency (cube/cube, column
  75%, girder 37.5% + its real horizontal gap), connectivity (stacked slab
  gap fails, ori=top/bottom stack passes), orientation mapping round-trips,
  Core 12 index stability, OOB reporting, flora building/junctions/floats/
  embed/unit math, studio routing. 35/35 PASS.
- designbridge.py selftest: all good. florabridge.py selftest: PASS
  (2,860 tris; OOB branch reported).
- Prototypes: tree_sluice_cedar_m and tree_abyssal_mangrove_m compile PASS
  on syntax AND geometry, each with six rendered views, STL/OBJ/JSON exports
  and a distinct silhouette ((moved) flora_prototypes/). Evidence and rubric scoring in
  QA_REPORT.md; the audit trail in TECHNICAL_AUDIT_FLORA.md.

## 2026.12.4-1 — every studio feature is now an op an AI can plan for

### The problem this version is about
The last round made plans able to READ and WRITE the library, but the
studio's prompt features were still click-only: the engineered
single-asset prompt, the role briefings, the batch restyle round and the
failing-assets count all lived behind buttons the AI could not ask for.
A plan that wanted a fresh prompt had to restate the library state
inside a relay step, guessing at texture names and folder paths. And a
generated design document had no self-check on the human-relay path: the
first proof it compiled was the round that failed.

### THE PROMPT FEATURES, AS PLAN OPS
- **`prompt`** - `{"op":"prompt","asset":"watchtower","mode":"new_take",
  "instruction":"..."}` builds the studio's own engineered prompt for up
  to 6 assets, enriched exactly like the /api/prompt door: real folder
  tree, real texture names, resolved style lock, the asset's animation
  lock. The runner opens a stop page - COPY THE ENGINEERED PROMPT - with
  the prompt and a reply box; the pasted documents ride the report back
  to the planning AI, whose next plan compiles them.
- **`role`** - `{"op":"role","role":"coder"}` builds a role briefing
  (artist / coder / texture / worldbuilder / automation) as a stop page:
  the first message of a fresh chat, built by the studio, not restated
  by the planner.
- **`restyle`** - `{"op":"restyle","folder":"village"}` (or an explicit
  `assets` selection) builds ONE batch-restyle prompt under the folder's
  resolved style lock; the reply is one redesigned document per asset,
  each filed as that asset's next revision when pasted.
- **`errors`** (read op) - `{"op":"errors"}` returns every failing head
  revision exactly as the red header badge counts them: per-folder and
  per-asset rows with error counts. The repair plan is written from data,
  never from a QA ask_human stop.
- All four are stops that execute nothing: identical in preview and
  apply, never counted as done or failed, rendered by the same
  copy/paste page machinery as `relay` (with their own icons and page
  titles in the plan rail), and taught in the plan prompt and the
  ops cheat sheet. Plans containing them are archived as `plan` kind.

### THE SOURCE SELF-CHECK (checks/self_check_source.py)
- A design document an AI writes can now be dry-run through the REAL
  compiler before it costs a round: `python checks/self_check_source.py
  <reply>`. It accepts every reply shape - a raw document file, many
  ```fenced blocks, a {"sources":[{name,source}]} file, a plan's compile
  steps, or a pipe - and per document reports PASS/FAIL, the compiler's
  diagnostics, bounds and part/bone/layer counts, the DISTINCT COLOUR
  SLOTS the next slotmap step can bind, and a TOP-DOWN ASCII FOOTPRINT
  of the shape (models and structures; top surface per column, one
  character per colour with a legend). Exit 0 only when everything
  compiles. World ops keep their own checker (self_check_world.py).
- Taught where rounds are made: the plan prompt's compile section, and
  the engineered prompt's OUTPUT CONTRACT now end with the self-check
  instruction - "run checks/self_check_source.py on my reply and paste
  the report back" - so every generated code segment is verifiable from
  the self-check before it is applied. checks/README.md documents both.

### VERIFIED
- checks/verify_prompt_ops.py (new): seeds a scratch library, then
  previews AND applies a plan carrying prompt/role/restyle/errors +
  malformed stops; asserts the built prompts carry real state, the
  stops are not counted as machine steps, the library is untouched by
  prompt rounds, the plan prompt teaches the new ops and the self-check,
  and the errors op sees a failing asset. planPages' stop-splitting is
  behaviour-tested in node (7 pages from 5 stops). All four track kinds
  (model / structure / texture / broken) verified through the self-check.

## 2026.12.3-2 — the relay loop: the AI does the work, you carry the paper

### The problem this version is about
The automation loop kept asking the OPERATOR to be the eyes: `find`
returned counts with the names dropped, the report footer pasted a
60-name library stub, plans closed with no way back, a plan that needed
something generated had no door for the prompt that would generate it,
and the whole studio had no project-scale version history. The operator
was supposed to be a transport pipe - copy the plan in, copy the report
out - but the protocol kept offloading its own blind spots onto them.

### THE RELAY PROTOCOL (strata.report.v2)
- **The report carries the DATA, not the summary.** Every read op's full
  answer rides the report the operator copies back: `find`'s findings,
  `query`'s page of rows with total/offset/next, `inspect`'s sources,
  `validate`'s issues[]. Steps carry an honest state - `done` / `failed`
  / `read` / `not run`. The truncated 60-name `library` footer is GONE:
  an AI that needs names asks with a query op, it does not get a stale
  stub.
- **The read ops the AI never had:**
  - `query` - the paged library read behind /api/query (`what` is
    assets / tree / catalog / unfiled / textures, with folder, track,
    search, limit, offset, order). Runs identically in preview and
    apply, because reading changes nothing.
  - `inspect` - asset DEFINITIONS: the head revision's full source, its
    track, folder, colour slots, animation clips, bounds, compile
    errors. The AI can finally read what it is asked to fix.
  - `validate` - automated diagnostics (compile status, never-compiled,
    no-geometry, unbound colour slots, no-clips) as issues[]; the repair
    plan is written from it, not from a QA checklist for the operator.
  - `snapshot` - a turnaround contact sheet of 1-4 assets (head renders
    + bounds + clips) the runner composes into one image to paste back
    beside the JSON.
- **`relay` - the EXTERNAL AI turn.** A plan that needs something only
  an AI outside the loop can produce carries the prompt for it; the
  runner's relay page surfaces COPY THE PROMPT -> paste your AI's reply,
  and the reply rides the report back to the planning AI. A plan that
  needed generated material without a relay step was a plan that
  guessed.
- **`copy`** - duplicate assets with their whole history; **`ask_human`
  is demoted** in the teaching to what it should be: destructive
  approvals and creative forks only, never a checklist the studio can
  answer itself. The prompt's rules now say it out loud.
- **Read-op data is SHOWN, not only carried**: each read step on a page
  renders its first rows as a table with COPY THIS DATA, so the operator
  sees the names too.

### PLANS REOPEN
- **A closed-but-unfinished plan is reopenable from the AUTOMATE panel**
  (the PLAN IN PROGRESS card: where it stopped, how much ran, RESUME /
  DISCARD) - and from ⌘K, and the boot toast still says so.
- **History entries reopen**: every executed plan stores its own text
  (`planText` in the automation log), and the history view gains a
  REOPEN button that loads it back into the runner.
- The runner's saved plan survives reloads as before; a plan too big
  for localStorage drops the read data first (re-running a read page
  brings it back) instead of saving nothing.

### PROJECT VERSIONS - the studio's own git (74-project-vcs.js)
- **`/api/vcs/status|commit|log|diff|restore`**: the whole library as
  one versioned thing. Status lists the working changes vs the last
  commit (added / changed / removed, each named with folder, head,
  status); a commit freezes every asset's head source, folder and track
  with a message and an author (the AI signature); the log shows every
  version with what it changed; a diff names what a commit added,
  changed and removed; RESTORE rolls the library back through the
  studio's own doors (recreate, refile, recompile as new revisions), so
  per-asset history is never rewritten.
- **The AUTOMATE panel carries the card**: the working-changes line
  (clean, or N uncommitted: a new · b changed · c gone), COMMIT (message
  + which AI + which chat, remembered for the next one), and VERSIONS
  (the log, WHAT CHANGED per commit, RESTORE THIS with a confirm).
  ⌘K knows it too.

### THE WORLD LANGUAGE GREW LOGIC (worlds.py)
- **CONTROL OPS in db.world.ops.v1**: `for` (from/to/step, nested),
  `while` (cond, with a runaway cap of 10000 passes), `if`/`then`/`else`,
  `repeat`, and `let` for `$variables`. Arithmetic (`+ - * / %`,
  parentheses) works anywhere a number does - `at`: `["$i", 1, "$w*2"]`.
  Conditions: `== != < <= > >= and or not`. A wall of 40 identical rows
  is one loop, not 40 pasted ops; the apply report says how many ops the
  control layer expanded (and a runaway loop fails with the reason).
- **The world prompt teaches all of it**, and the example now carries a
  let+for.
- **WHAT'S IN THE PROMPT**: the world panel's new door answers it before
  the copy - every section of the world prompt (vocabulary, the world as
  it stands, the asset list, style/light/motion) with its real size at
  the CURRENT library, plus the total. `manifest:true` on
  /api/world/prompt; a `sections` map can slim the prompt itself.
- **The AI doors have names that say what they do**: COPY THE AI PROMPT
  - BUILD/EDIT THIS WORLD · PASTE THE AI'S JSON · COPY THE WORLD AS
  JSON · AI PICKS THE TEXTURES · COPY ONE FOLDER'S ASSET NAMES. Each
  with a full tooltip of what lands on the clipboard and what to do
  with it. "OPS PROMPT / TEX AI / COPY JSON" are gone.

### INTAKE: traceable and clean
- **WHERE THIS CAME FROM is required**: the intake popup asks WHICH AI
  and WHICH CHAT (remembered across rounds, prefilled from the last
  one; a hand-made, no-AI checkbox opts out). Every asset the round
  files carries the signature - the SOURCES view answers "which model
  came from which chat" for every asset in the library, not only the
  ones a plan touched.
- **KEEP ONLY THE DSL (on by default)**: the compiler reads only the
  statements of the studio's own grammar; the model's chatter around
  the documents ("Here are the 4 models", "1. tower - the keep",
  closing pleasantries) is dropped, and the receipt says how many
  chatter lines were skipped.

### Also in this round
- **The 1000-model picker problem, solved as UI**: the scene/world
  asset picker renders in chunks of 60 cards with a SHOW MORE row and a
  live "N of M shown" count, plus track filter chips (ALL / model N /
  prop N / structure N) beside the search - never 1000 img tags in one
  paint, never "80 cards and the rest is a text line".
- **Clicking an asset adapts to the mode**: in WORLD mode a library
  click ADDS the asset to the world canvas; in SCENE mode it adds it to
  the scene; only CAD mode opens the editor. The click no longer steals
  the surface you are working on.
- **The glow behind the center top panel is gone**: the floating HUD
  capsules (telemetry, lit, ortho, build) now clamp BELOW the frosted
  header - a dragged capsule used to slide under it (z-10 under z-30)
  and pulse through the blur forever, unseeable and ungrabbable.
  Restored positions re-clamp against the current header too.
- **The plan-steps prompt pane is a real scroll area** (taller cap,
  contained overscroll) - "the scroll doesn't suffice" is over.
- **`and N more` spots teach the query door** in the slotmap/batch
  prompts, so a round that needs the rest can ask for the page instead
  of guessing.

## 2026.12.3-1 — replace, not just add; windows that move and fold

### The problem this version is about
A batch import into assets that already exist had no REPLACE at all: the
choices were add-on-top, copy-beside or skip, and the decision dialog
named nothing but a bare asset name — no folder path, no head revision,
so "what is this replacing?" was unanswerable. The floating glass panels
over the stage could not be moved, the popups could not be folded, and
a world prompt that carries every asset name grows with the library
instead of with what the build needs.

### Batch import can now REPLACE the existing models
- **REPLACE HEAD is a real decision** in the duplicate-names dialog (and
  `dup=replace` / `decisions[name]=replace` on /api/intake): the head
  revision's SOURCE is overwritten by the imported document, in place —
  same revision slot, same tag, new source, new report, new date. No
  extra revision row appears; the old source stays in chat_history, so
  nothing is truly lost. The old choices keep their meanings: NEW
  VERSION (added on top), NEW COPY, SKIP.
- **The dialog says WHAT is being replaced and WHERE it lives.** Every
  row now carries the asset's folder path (`village/tower (unfiled)`),
  its head revision (tag · status · errors · date), and a per-choice
  effect line spelled out ("the head revision's source is overwritten…
  same tag, new date"). ALL: REPLACE HEAD joins the one-click row.
- **The intake detect line names the destination** ("2 documents into
  village/ · 1 replace/extend existing · 1 new") and the AUTO explainer
  says REPLACE is on offer. The receipt labels a replaced row
  "REPLACED v4 of tower" instead of pretending it was a version.
- **Escape closes the intake popup** like every other door.

### THE WINDOW SYSTEM — free but closed-ended (73-windows.js)
- **The floating glass panels over the stage move now.** The telemetry
  capsule and the LIT capsule grow a grip pill; the ortho strip drags by
  its title row; the BUILD inspector drags by its header (a press that
  moves is a drag, a press that stays is its existing fold). Each
  remembers where you put it.
- **Free while dragging, neat where it lands.** The release snaps to an
  INVISIBLE 16px GRID — free movement, closed-ended coordinates — and
  the snap GLIDES there with an ease-out curve. While dragging, the
  panel chases the pointer through a small smoothing spring: it
  accelerates to catch up and decelerates as it settles. Windows are
  clamped inside the viewport, never off it.
- **Every popup folds.** Each modal card (intake, create, ask, find,
  command palette, prompt palette, batch mapping, scene picker, stats,
  cleanup, plan steps, locks page, feature matrix, settings, rename,
  jsonpick, texlib, branch map — plus every lazily-created modal: batch
  workshop, selection batch, errors panel, identity card, plan runner,
  history, sources, texgroups…) gains a "–" beside its close button.
  Folded, only the header row remains; one click on it unfolds; the
  fold state and the position are remembered per popup.
- A real drag eats the click that follows it, so dragging by a fold
  header does not also fold.

### The world prompt's asset list comes in STAGES
- **STAGED (the default)**: the ops prompt carries the FOLDER CATALOG
  (every folder with its counts and tracks) plus ONE page of real names
  (60). The AI states which folder it needs — "paste the names in
  <folder>/" — and STOPS; the world panel's new **FOLDER NAME PAGES**
  door answers that in one click (pick the folder from chips, copy a
  150-name page with how many are left). The prompt teaches all three
  stages. A prompt that stays small at a library of any size.
- **FULL** is one toggle away in the world panel: every placeable name,
  up to the cap — and the cap is real now. The old 800-request was
  silently clamped to 500 inside `query_names_page` (the "first 800 of
  more" line could never fire); the ceiling is 2000 and the full-mode
  message tells the truth.

### Also fixed
- **COPY failed everywhere**: `copyTextRobust` called itself recursively
  instead of `navigator.clipboard.writeText`, so the async clipboard
  path always threw and every copy fell back to the legacy path. The
  clipboard works again.
- **The world canvas's vertical edges sat displaced from the box**: the
  corner posts were centred ON the corner coordinates, so half of each
  post hung outside the volume. They are pulled flush inside now.
- **⌘K knows everything**: Create, Intake, SELECT BATCH PROCESSES,
  BATCH FIX, RESTYLE FOLDER, map textures, the errors panel, the plan
  prompt in steps, automation history, sources, the AUTOMATE panel, the
  identity card, All prompts, and (in world mode) the ops prompt, the
  FOLDER NAME PAGES door and copy-JSON.

## 2026.12.2-5 — the world, the whole library, and the batch door on the selection

### The problem this version is about
Six operator reports, one theme each: the world builder's texture change
repainted everything already placed; its block preview never showed the
form; the canvas was invisible until a placement bounced off it; the
batch rounds hid behind folders when the operator had ticked exactly
what they wanted; the error count was nowhere at the top; and a world
prompt that listed 60 assets could not place a library whose structures
sat past the page.

### The world builder — textures that respect the past
- **The TEXTURE click is a BRUSH.** Click a texture and the NEXT blocks
  you place wear it; nothing already placed changes. The old behaviour
  (one click, every block of the material repaints) is now the explicit
  door: SHIFT-click binds the material, and PAINT applies the brush to
  blocks that already exist. A placed block carries the texture it was
  placed with (`tex` on the cell, rides the saved world).
- **The ghost preview IS the form** - stair, slope, column, rotated by
  the current ori. A box preview for a stair was a lie.
- **PICK takes the texture too**; the stats line says the brush is armed.

### The world builder — a canvas you can see and resize
- **The canvas border is on stage**: bright edges, a faint glass shell,
  four corner posts - the volume reads as a place with walls. Rebuilt on
  every resize, never raycast.
- **CANVAS controls in the panel**: X/Y/Z and RESIZE, plus 64 / 128 /
  192 / 320 presets. The ceiling is raised to **320 x 160 x 320**
  (was 192 x 96 x 192); the fill ceiling to 64,000 cells. A shrink says
  how many blocks outside the new volume were removed.
- **The OUT OF BOUNDS toast names the canvas** - and now there is
  something to see when it says so.

### The world builder — motion
- **Placed assets play their clips**: each placed model with animations
  gets a clip picker (and speed) in the PLACED list; the clip rides the
  saved world (`anim`, `animSpeed` on the asset entry). The pose
  machinery is the same one the stage uses - keys, eases, spins.
- **BLOCK STRUCTURES MOVE**: tool 6 (GROUP) drags a footprint and names
  the region - it grows to cover everything standing on the footprint.
  Give it motion in the panel: **wind** (sway about the base - trees,
  banners), **bob** (lanterns, drones), **spin** (turbines, signs),
  **pulse** (cores, hearts), **explode** (every block pushed from the
  group's centre - the exploded diagram by degree). Groups and anims
  ride the saved world and the ops vocabulary below.

### The world ops vocabulary grew up
- `sun` op - the light rig mid-build (az/el/sky/exposure, any subset).
- `texture` op - the material-wide bind, the only retroactive texture
  change.
- `group` / `ungroup` / `anim` ops - the motion above, by name.
- `sfx` / `vfx` / `projectile` / `camera` ops - the TRANSIENT layer:
  cues the apply response carries back, the viewport plays once (sound,
  particles, a shot, a shake), never saved. A moment is not a block.
- `paint` takes `group=` and `tex=`; `asset` takes `anim`/`animSpeed`.

### The world prompt carries the world, and EVERY placeable asset
- `/api/world/prompt` rides the CURRENT world document: canvas, sun,
  materials with colours and counts, what stands where and playing what,
  groups and their motion. The client sends counts, not the block map -
  a 60,000-block world costs the same copy as an empty one.
- **Every placeable asset, grouped by folder, no 60-name page.** The
  "none of the 33 structures are in the first 60 assets" failure is
  dead: a name the AI cannot see is a name it cannot place, so it sees
  them all (up to 800, then the query door).
- The prompt teaches the whole vocabulary - ops, forms, materials,
  textures, groups, anims, events, LIGHT, MOTION - and says SAVING IS
  AUTOMATIC: applying is saving.

### SELECT BATCH PROCESSES - the batch door on the selection
- **Tick assets, open ⋯, SELECT BATCH PROCESSES**: a menu of every batch
  operation aimed at exactly what is ticked - fix the errors (one repair
  prompt for the selection), restyle (the first asset's folder lock is
  the default contract), map textures, animate, copy the contents (each
  document under its name), one batch prompt, rename, export, delete.
  The batch-fix modal runs the selection round through the same
  scan/prompt/file machinery.

### THE ERRORS BADGE - the count, at every scope
- **A red pill in the header** with the studio's failing head revisions.
  Click it: errors per folder (each with a FIX FOLDER round), per asset
  (click to open it where its report lives), and FIX EVERYTHING - the
  whole-studio repair round. `GET /api/errors`; the same counts the
  repair prompt is built from, so the badge, the panel and the round can
  never disagree.

### Notes that parse, provenance that shows
- **The `note` statement is in the STRUCTURE grammar** ("the keep
  predates the wall; the gap is deliberate") - it always existed for
  props; buildings rejected it. The report prints YOUR NOTES and the
  payload carries them.
- **Pasted answers are read for what the AI said**: the one-liner under
  each `## <asset>` header becomes that revision's NOTE (no more
  "Intake 3 of 4"), `deviations:` lines ride along, and a
  `{"signature": {...}}` object stamps every asset the round filed -
  same provenance machinery plans use. `GET /api/sources` answers
  "which AI made this" for pasted rounds too.
- **Revision cards show the full date** (was HH:MM) and an `Ⓐ <model>`
  chip for revisions that landed under a signature.

### CUSTOM SFX - authored like anything else
- **`sfx <name> <voice>` is a model-grammar statement**: eight voices
  (thump slash boom chime whoosh laser roar blip), tuned by
  wave/freq/freq2/dur/gain/attack/decay/noise/sweep/tune. Events fire
  one with `sfx=<name>`; the viewport SYNTHESISES it with WebAudio (no
  files, no loading); `VFX.playSfx` is public for world cues. The
  worked example fires one; the prompt teaches it; sfx nobody fires is
  a warning, like fx.

### TEXTURE GROUPS - the library by palette
- **Named groups of textures, saved server-side** (`/api/texgroups`).
  The TEXTURE LIBRARY renders per group with filter chips; the world
  builder's brush grid follows the same filter.
- **FROM LOCK seeds a group from a folder's style lock**: the lock's
  named palette (`moss #5A7A4A`...) decides membership by each
  texture's dominant colour, matched client-side from the thumbnails.

### Also
- The plan-steps world door and the paste dialog play the events the
  apply returns; a cue that fails plays nothing and breaks nothing.

## 2026.12.2-4 — batch everything; the craft layer; docks, not overlays

### The problem this version is about
Five operator reports, one theme: the batch flow did not trust the
folder's own configuration, the world builder's textures did not exist,
the two stage UIs floated where nothing could move them, and the AI was
taught how to be LEGAL but never how to be GOOD.

### The batch popup now confirms the style it will apply
- **A STYLE CONFIRMATION banner in the batch popup** — stage 1 and
  stage 2 both. Pick a folder and it states the lock ladder (studio →
  project → folder, inner over outer, the winner marked), the folder's
  own shape budget with its provenance, and the palette. The
  "it applied the wrong style even though the folder has its config"
  bug had two halves and both are fixed:
  - **The shape budget followed the OPEN ASSET, not the folder.** A
    folder can now carry its own scoped style budget (SETUP → PROJECT
    DEFAULTS → style budget: cx / detail / proportions per scope), and
    a batch filed into a folder follows THE FOLDER's budget unless the
    operator bends it in step 2.
  - **Two silent vocabulary drops**: the shape controls say
    stubby/even/mixed/lanky and x/y/xy while the budget text says
    cubic/mixed/elongated and mirror-x/mirror-z/radial. Unknown words
    silently became "mixed"/"none" — a folder that locked "stubby" or
    "symmetry x" lost it in every prompt. Both vocabularies now
    translate.
- **The include switches from the sidebar's step 1 are mirrored in the
  batch popup**: BRIEF / SPEC / ANIM / DOCTRINE / LOCK. SPEC off states
  the grammar once as "already in this chat" instead of pasting it
  again — a batch prompt in a long conversation was half repeated
  grammar.

### BATCH FIX — a whole folder's errors, one round
- **FIX ALL ERRORS** (the AUTOMATE panel's BATCH WORKSHOP card, or the
  folder's right-click): the studio scans the folder, lists every asset
  whose head revision fails with its error counts, and compiles ONE
  repair prompt — the grammar once per track, the compiler's own error
  lines per asset, their current documents, the folder's lock so a
  repair cannot restyle. Paste one answer and every fixed model is
  filed AS THE SAME ASSETS' NEXT REVISIONS, all at once. Worst-first
  over 24 splits into rounds and says so.
- **RESTYLE FOLDER** beside it: one style lock applied to every asset
  in a folder, the same one-prompt round, filed the same way. The lock
  box is prefilled with the folder's own ladder.
- The workshop card gathers the rounds that already existed too:
  MAP TEXTURES, ANIMATE, RENAME FROM A LIST.

### The design doctrine — the craft layer, ON by default
- The operator's GUIDE DESIGN document is processed into two prompt
  sections: **ARCHITECTURAL DOCTRINE** (structure track — massing
  60/30/10, base-shaft-crown, layered passes, material value
  separation, playable proportions, lighting arithmetic, a
  pre-send checklist) and **INDUSTRIAL DESIGN DOCTRINE** (prop track —
  form hierarchy with an area of rest, the no-naked-primitive law for
  revolve stations and extrudes, bevels and seams without booleans,
  zero-interpenetration assembly math, ergonomics).
- Optional but ON: a DOCTRINE switch in the batch popup (and the
  `doctrine` flag on /api/prompt) turns it off where the chat already
  carries it. The prompt verifier lists "Design doctrine" as a section.
- The structure grammar now documents what the compiler actually
  accepts but never taught: the **`clear`** carve verb (new in this
  build), **`zone`** declarations, and **`light=0..15`** on materials.

### structurebridge fixes (from the audit in the guide)
- **`door` no longer punches through the floor slab** — an opening
  starts one cell above the floor line, so a doorway is a threshold,
  not a hole.
- **`window every=N` can no longer eat the corner piers** — a repeated
  window that would run into the last cell of the wall is skipped.
- **`clear (x,y,z) (x,y,z)`** — the inverse of fill: interior doorways
  between abutting rooms, stairwells, mezzanines, skylights.

### The stage UIs are surfaces of the sidebar, not overlays
- **SCENE and WORLD dock in the right slab** like AUTOMATE always did.
  They used to float over the stage (absolute, left-6/top-24):
  immovable, covering the left pod and the build HUD. The slab header
  now carries a four-way segmented control — CAD | AUTOMATE | SCENE |
  WORLD — one sidebar, four surfaces, nothing floats, nothing is
  covered, and both panels gain the slab's width and scrolling.

### The world builder can wear textures
- **The texture library is in the world panel**: every texture the
  studio has, thumbnails first, ALL shown by default (the empty grid
  was the "cannot load textures" report). Click a texture to bind it to
  the current material; click it again to take it off; bound materials
  carry a marker.
- **Textured block rendering**: bound materials draw with the texture
  (planar UVs per block face — every 1x1 face maps the whole tile),
  through the same cached tile loader the model slots use.
- **The binds ride the saved world** (db.world.v1 now carries `tex`),
  and the world ops prompt says textures exist.
- **TEX AI**: the JSON round trip for an AI to choose the textures —
  one prompt lists the world's materials (with block counts) and every
  texture that exists; the reply is one `db.world.tex.v1` bind object,
  previewed, then applied.

### SETUP says what applies NOW
- **WHAT APPLIES NOW** at the top of SETUP: for the open asset, the
  resolved lock ladder (which level sets what, which one wins), the
  folder's shape budget, and the animation lock it is judged against —
  read from the same endpoints the prompt uses, so the card and the
  prompt cannot disagree.
- **THE ANIMATION LOCK CARD lives in SETUP** — the required clip set
  per scope (studio or any folder) was reachable only inside the
  ANIMATE dialog. Same endpoints, one home on the page whose job is
  "set these once".
- **Fixed while there**: reading an anim lock by `scope` (what every
  client sends) was ignored in favour of `folder` (what nothing sends)
  — a saved folder lock read back empty, which is why the setup seemed
  to be missing. Both keys are honoured now.

### Also fixed
- **`/api/prompt` was raising UnboundLocalError on every call**: a
  local `from studio.prompts import build_engineered_prompt` inside
  the `/api/prompt/many` branch shadowed the module-level name for the
  whole request method. Every single-asset prompt compiled fell back
  to the offline stub. The shadowing import is gone.

## 2026.12.2-3 — no popup past the screen; the plan prompt, in steps

### The problem this version is about
Two things the last round could not have shipped more visibly: the
folder style config (the LOCKS page) could grow PAST THE SCREEN with no
height limit and nothing to scroll, and the plan prompt was always the
whole plan prompt — every section, every time, no matter that the round
only wanted one folder retextured.

### Fixed — no popup may outgrow the screen
- **The LOCKS page and the FEATURE MATRIX had no height cap at all.**
  Both cards were built with `h-[90vh]` — a class the frozen Tailwind
  snapshot never contained, so it silently did nothing: the card grew
  with its content, the body never scrolled, and everything past the
  fold (including DONE) was unreachable. The class is compiled now, and
  both pages additionally get the cap **by ID**, so no future class
  rename can bring it back.
- **Two more dead tokens died on the same pages**: `bg-[#0d0f14]` (the
  card background — the pages were rendering TRANSPARENT behind their
  blur) and the close button's tint. Plus the dead min-height spacers
  (`min-h-[52px]`, `min-h-[58px]`, `min-h-[420px]`).
- A **token audit** now covers every class the UI markup uses against
  the compiled CSS — the "invented a class the snapshot never had"
  disease has a checker, and every class in the new stepper passed it
  before shipping.

### Added — THE PLAN PROMPT, IN STEPS (AUTOMATE)
A few steps on what this round actually needs, BEFORE any AI is asked
to plan anything:
- **STEP 1 — THE SCOPE**: the whole studio, one folder, or one project.
  A scoped round's library page lists only what lives in that corner,
  with the count for that corner.
- **STEP 2 — THE FIELDS THE AI GETS**: every section of the plan prompt
  as a checkbox with its REAL cost in characters (the contract, the
  flow ops, find, the op index, every op in detail, the rules, the
  folders, the library page, the projects, the colour slots, the
  textures). **ESSENTIALS** and **EVERYTHING** presets; the contract
  (head) is always in — it is the shape of the reply. NAMES PER PAGE
  (20/40/80/150) bounds the library page.
- **STEP 3 — THE ROUND**: one line on what this round is for; it rides
  at the top of the prompt.
- The assembled prompt is shown live with its exact size ("4,182 chars
  · 33% of the full 12,705 — small enough to always copy"), rebuilt as
  you tick, and **COPY THE PROMPT** / **PASTE ITS REPLY — RUN A PLAN**
  close the round trip in the same popup. The RUN A PLAN dialog carries
  **BUILD IT IN STEPS** for the same door from the other side.
- The card is viewport-capped from birth (see above).

### The server side of small prompts
- **The plan prompt is assembled from named sections**, and only the
  asked-for ones are built: `POST /api/runbook/prompt` with
  `preset`, `sections` (list or id→bool map), `folder` / `project`,
  `task`, `nameLimit`. No payload is the whole prompt, **byte for byte
  as before** (verified against the 12.2-2 output).
- **`POST {"manifest": true}`** answers "which fields can go in this
  prompt, and what does each cost" — the stepper's opening call, and a
  tool for agents.
- **The colour walk only happens when colours were asked for** — it is
  the slowest part of the whole prompt path, and a slim round skips it
  entirely.
- **The prompt was being built TWICE per request**: the handler called
  `runbook_prompt` once for the text and once for the length. Every
  plan-prompt copy paid double. Built once now.
- **MCP**: `plan_prompt` gains `sections` / `folder` / `task` /
  `nameLimit`, and a new **`plan_manifest`** tool lists the menu. The
  planner role briefing teaches both doors.

## 2026.12.2-2 — the catalog contract: a library of any size, the folder you meant, the identity card

### The problem this version is about
A library of thousands broke three things at once: the prompts pasted
the whole asset list and then truncated it ("... and 233 other assets"),
the automation copy of that prompt failed on the clipboard, and the UI
built every card on every paint. The fix is one idea applied everywhere:
**the catalog contract** — prompts carry COUNTS plus ONE page of names
plus instructions for fetching exactly the page an AI needs, and nothing
is ever truncated silently again.

### The catalog contract (prompts that stay small at any library size)
- **`/api/query` is paginated**: `limit` (default 100, max 500),
  `offset`, `search` (a substring of the name), and the reply carries
  `total`, `returned`, and a ready-made `next` URL to follow. It also
  answers as **POST** with the same keys as JSON, for agents whose tool
  calls can only POST.
- **`what=catalog`**: the library at a glance — totals by track, counts
  per folder — the same size at 40 assets and at 40,000.
- **Every list-carrying prompt now teaches instead of truncating**: the
  plan prompt (was a silent 80-asset cap), PICK BY JSON (was "and N
  more"), the world prompt, and the folder list all show THE LIBRARY AT
  A GLANCE + a first page of real names + HOW TO SEE THE REST — the GET
  query, the POST query, the MCP tool, or asking the operator to paste
  the page. A model can no longer guess at names it was never shown
  without being told they exist.
- **The MCP `list_assets` tool pages too** (`folder`, `search`, `track`,
  `limit`, `offset`, `order`), and a new `catalog` tool answers the
  summary in one call.

### The copy never dies, and never takes N round trips
- **`copyTextRobust`** backs every one of the studio's 30 copy sites:
  the async clipboard API, then the legacy selected-textarea path, then
  a `.txt` download — a prompt that outgrew the clipboard is handed over
  as a file with a toast that says so, not lost.
- **`/api/prompt/many`** compiles every prompt for a set of assets in
  ONE server round trip (the client used to fire one request per asset
  and glue the parts). Batch prompt copies of 20 assets are one request.

### The batch prompt styles the folder it files into
- The batch prompt (bulk modal AND the bulk bar's SELECTED / FOLDER
  modes) now carries the style lock of the **DESTINATION FOLDER**,
  resolved by the server through the same ladder an asset inside it
  would get. It used to carry the ACTIVE asset's lock — the wrong art
  direction whenever a batch filed anywhere else.
- **ART DIRECTION panel in the batch popup** (step 2): the style budget
  (complexity / detail / symmetry / proportions), the palette as
  swatches, and the destination folder's lock — all editable for this
  one batch without touching the saved setup, and every change rebuilds
  the prompt live.

### Style a FOLDER, knowing which folder
- The style lock card's scope picker offers **every folder in the tree**
  (a dropdown ordered by depth, with a • on folders that carry a lock
  and the open asset's folder marked), not just the active asset's. A
  target line under the row says exactly what is being edited: "the
  folder village/watch and everything below it".
- The PROJECT DEFAULTS card gets the same dropdown — defaults can be
  set on any folder, not just the one the open asset lives in.

### Identity cards — for a model, and for a folder
- Right-click an asset → **IDENTITY CARD**: track, folder, dates, head
  status, revisions, source lines, boxes and bones, colours, bound
  textures, block-shape state, the locks and scoped defaults it
  inherits (each with its origin), and who signed it.
- Right-click a folder → **FOLDER CARD**: what it holds (by track,
  direct and below), oldest and newest, sub-folders — and **THE OVERRIDE
  LADDER**: for the style lock and for every scoped default, each level
  from the studio down to this folder, what it set, and which level
  WINS (the innermost that sets it). "How do inner folders override
  outer ones" is now a screen you read.
- `GET /api/identity?asset=NAME` and `?folder=PATH` (and the POST form)
  answer the same cards for an agent. COPY FOR AI hands the whole card
  over as JSON.

### Textures preview on real shapes
- A texture on stage gets a **display shape picker**: CUBE, HALF SLAB,
  QUARTER PLATE, the 1/8 CUBE, STAIR, COLUMN and a flat PANEL — the
  standard cuts of one block, on the same 1/8 grid the block-shape mode
  authors on. The tile is laid on at fixed density: a half slab shows
  the matching half of the tile, never a squashed whole one, per face.
- **Every library asset whose one-block-shape switch is on joins the
  picker automatically** (`GET /api/blockshape/assets`), so each new
  shape the library gains is a new display option with no code. The
  choice persists; switching costs no refetch.

### Lighting shows only where it configures something
- The LIT toggle in the camera bar appears **only for a build that
  carries light levels** — it used to sit there for every kind and
  refuse with a toast.
- In the BRIGHT panel, SUN POWER shows only for the 3D kinds, and the
  LIT lift / LIT curve rows only for a lit structure. Exposure stays:
  it is the display itself.

### The library stays fast at thousands
- Folders render in **chunks of 120** with a per-folder SHOW MORE
  button that says exactly how many are left (list view and grid view).
  The DOM is proportional to what you are looking at, not to the size
  of the library.
- **The slot walks no longer compile the world.** Three separate
  scale bugs died, measured on a 607-asset library:
  - A slotmap paste used to scan (and cold-compile) EVERY model in the
    studio to validate a reply about three of them — over two minutes,
    i.e. a dead paste door. It now resolves only the assets the reply
    actually names (a name lookup, no compile): 0.02s.
  - The scoped-mapping colour check ("does anything under this folder
    carry this colour?") unioned every asset's slots. It walks the
    named assets first, stops the moment every asked-for colour has
    been seen, and a disproof is capped at 300 with a message that
    says so: 60s → 0.4s.
  - Scope resolution hydrated the whole bootstrap state to learn ONE
    asset's folder, per asset, inside every slot walk. It is one
    indexed row now: the plan prompt fell from 11s to 1.2s on the same
    library.
- **A persistent `slot_cache` table**: colour slots are a pure function
  of a revision's source, so each revision is compiled once — ever,
  across restarts — instead of once per cold server. A background
  warm-up thread fills it at boot while the UI is still loading, so no
  single request ever pays the whole bill.
- The prompt doors that list colour targets carry a bounded page (40
  in the plan prompt, 60 in the batch-mapping prompt, name-sorted so
  the page is stable) and teach how to reach any other asset's colours
  (the find op, `/api/query?what=asset&name=X`).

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

> NOTE (v14): the flora prototype trees were moved OUT of this bundle at the
> operator's request - they are AI-generated review artefacts, not studio
> content. They now live beside the bundle in `flora_prototypes/`.
