# 2026-12-23 — the error-grammar round, recorded

**Written in the 2026.12.23-9 round. Date of record: 2026-12-23.**

The operator's live error log (pasted 2026-12-23, against build
2026.12.23-8) was mostly NOT errors: "PAGE DONE", "PLAN IN PROGRESS",
"NOTHING PASTED YET", "ANOTHER TASK GROUP" - informational toasts
wearing the DESIGNBRIDGE ERROR header - plus one genuine dead end
("NOTHING TO COPY - BATCH FIX - THE SELECTION - Rescan the folder
first", fired on a selection round where "rescan the folder" is
nonsense) and one browser-extension throw ("ReferenceError: chrome is
not defined (<anonymous code>:4)") that the 2026.12.20-8 filter missed
because the anonymous "filename" was non-empty, so the message was
never checked.

What the -9 round changed, all gated by
`checks/verify_v61_error_grammar.py` (59 gates) and the full battery
(`checks/verify_all.py`: 58 passed, 0 failed, including the new rider):

1. THE SEVERITY SPLIT - the error center carries a third feed, NOTES:
   warns land there, never in the MODEL/SYSTEM counts, never in the
   pill, and copy as DESIGNBRIDGE NOTE. The drawer still never opens
   itself (2026.12.23-6 FIX 8 stands).
2. THE PILE-UP IS DEAD - one toast per burst with a bumping xN counter
   (window 10s), a four-toast stack cap, the entry's count rendered and
   copied, MUTE covering errors AND notes, feeds grouped by the surface
   they fired on, and the extension filter hardened (anonymous sources
   + unhandledrejection).
3. BATCH FIX NEVER DEAD-ENDS - the rescan-first toast is gone; the COPY
   button states the truth and fixes itself; the offline null-answer
   crash is caught; empty scans paint the pane; selection rounds keep
   their scope on rebuild and hide the folder UI; FIX THE ERRORS is
   never dead-gated on stale client state; the error center gains FIX
   THESE (a pre-ticked selection round) and an honest unfiled door
   (the old one passed folder="" and scanned the WHOLE library); the
   workshop gains the SEND TO THE AI relay.
4. RETRIEVE EFFICIENTLY - the readops view/max_chars ladder is wired
   (inspect names/summary/meta/full, query view:names); the session
   handoff embeds a DIGEST by default (FULL REPORT VERSION is one
   click); the context package is compact by default; the report-shaped
   copies ride the new COMPACT layer (Settings, on by default, 12000
   chars); prompts are NEVER compacted.
5. REFERENCES - the AI LOOP picker (asset/folder/scene/bank, each at
   name/card/full depth) rides the context package and re-reads
   mid-plan via {"op":"references"}.
6. ERRORS BY SCENE - the census, the errors op and COPY THE LIST fold
   the broken assets by the scene that holds them.

The v56 harness gained a copyBigTextForAi stub (the report-shaped
copies moved onto the big-copy door; under the split maximum that door
IS the ordinary clipboard copy, and the stub mirrors exactly that).

Two behaviors shipped in earlier rounds still lack a DEDICATED gate
(noted honestly, not fixed here): the recursive folder aggregates
(folderAggOf/breadcrumbs, 15-render.js) and the world-gen merged
progress half (63-world-builder.js). Both are covered indirectly (v58
scale series, v59 mode-purpose series) but a focused node-harness gate
is the open next check.

The next-AI handoff note (PROMPT_FOR_NEXT_AI.md) now records the read
contract as WIRED (-9) and names what is still inert: the hard
task_scope fence and studio/strict.py.
