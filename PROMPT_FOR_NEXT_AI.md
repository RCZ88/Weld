# PROMPT FOR THE NEXT AI — the state of this project, in one paste

> This is the handoff prompt for any AI session that picks the project up
> next. Paste this whole file as your first message. It describes what the
> system IS right now (build `2026.12.6-4`), what was just verified by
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

## THE CURRENT BUILD: 2026.12.6-4 — the context contract, the box-only rule, and THE AI LOOP

The round answered the architecture-v3 handoff ("a working architecture
AND the proper complementing UI") and, before it, the full angry list (all
seventeen items — that was build 2026.12.6-3, verified again below). The
new round, in one breath each (full detail in CHANGELOG.md §2026.12.6-4):

1. **THE CONTEXT PACKAGE — `strata.context.v1` (`studio/context.py`).** The
   studio now assembles its own answer for a task from the LIVE library, so
   the relay's first message is never hand-gathered or stale. Staged
   retrieval: `stage "entry"` (build, protocol, policies, every op),
   `stage "task"` (default — + the scope's matching assets, folders,
   textures, every resolved lock with provenance), `stage "asset"`
   (+ exact head sources, bounds, clips, slots). Three doors, one builder:
   the plan op `{"op":"context","goal":...}` (a READ op, identical in
   preview and apply, the whole package rides the report), `POST
   /api/context`, and the `audit:true` flag which returns the READ-ONLY
   AUDIT PLAN (query tree/catalog/unfiled/textures → errors → validate —
   nothing changes; its report grounds the next plan).
2. **THE BOX-ONLY RULE — `strata.geometry.v1`.** "Every STRATA model must
   be built exclusively from cuboid `box` geometry" — the operator's newer,
   explicit requirement, CENTRAL by design. ONE lint
   (`designbridge.strata_geometry_lint`) refuses a MODEL document that
   declares cyl/tube/sphere/cone/pyramid/wedge/hexagon/ngon/prism/dome at
   every AUTHORING door: the paste door, the plan `compile` step (preview
   AND apply), intake, and the batch/AUTO paths — with the offending line
   numbers, the stepped-box-profile fix, and the override. The prompts
   TEACH it (`prompt_model` teaches stepped profiles; the engineered
   prompt, the role briefing and the plan prompt carry the rule). The
   override is the scoped setting `model_geometry` = boxes|any
   (settings page SCOPED DEFAULTS, the `scope` plan op, the `modelGeometry`
   customize section) — `any` is the explicit opening for a genuinely
   non-STRATA workflow. Re-filing doors (restore, resize, undo/redo
   replay, part edits, animation merges) pass `geometryGate: False` and
   are never gated — legacy prim revisions keep working, and the
   compiler keeps its primitive capability (`test_model_prims.py` still
   passes untouched). `checks/self_check_source.py` FAILS a prim model
   document (exit 1) before a round is wasted.
3. **THE AI LOOP (`ui/js/90-ai-loop.js`).** The AUTOMATE surface now opens
   with the workflow itself: four numbered buttons — 1 GET CONTEXT, 2 COPY
   A DOOR, 3 RUN THE PLAN, 4 SEND THE REPORT — each doing its move, with
   THE CONTEXT BUILDER (goal + scope + stage + COPY THE CONTEXT PACKAGE +
   COPY THE AUDIT PLAN) inside the card. Ctrl+K → THE AI LOOP flashes it.
   The dead Ctrl+K AUTOMATE entry (`#slab-mode-automate` — an id that never
   existed) was fixed.
4. **THE ACTION MATRIX grew the workflow's front doors.** THE DOORS leads
   with THE CONTEXT PACKAGE and THE AUDIT PLAN; GENERATION carries the
   WHICH TRACK classification table (a brief's English → the real track;
   report the mismatch, never silently compile the wrong type) + the
   boxes-only rule; CONFIGURATION gains the MODEL GEOMETRY row; THE PLAN
   OPS lists every real read op (context, inspect, validate, errors,
   snapshot, world.validate) instead of a stale subset.
5. **The plan prompt teaches the safe-planning pattern**: read first; one
   kind of change per plan (a reorganisation is a MOVE-ONLY proposal with
   the exact per-asset mapping, never classify+rename+delete+compile in
   one broad operation); never delete on spec; the same taskGroupId +
   taskTitle across every plan of one effort; the answer is the report.
6. **`context` renders in the Plan Studio** like the other reads: a
   summary block (format, build, stage, scope, the policy, the matching
   assets) with COPY THIS DATA.

## THE 17-ITEM ANGRY LIST — every item stands (verified again this round)

Boot with zero page errors and the library painting (the 12.6-2
ReferenceError is dead); the SCENE freeze is dead (11+ seconds alive,
clean return — verified again on 2026.12.6-4); the middle console is full
at every width; the tabs strip rides the bottom dock's top edge; the
ACTION MATRIX is a screen with real COPY buttons; the hardware card folds
closed (271→50px) with the `undo` glyph and a real heap meter in every
browser; THE ANIMATION RACK (key ticks, event diamonds, hover readout with
milliseconds, clip-chip hover preview) and the CLIP LAB + STYLE PREVIEW on
the settings page; ONE EXPORT key + the export menu; the settings rail
shows only configured scopes with the + ADD A SCOPE picker; dimension
labels keep their exact aspect; the commit shows the line diff; the
favicon routes serve real bytes; Ctrl+K carries everything.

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
  `e2e_test_2026.12.5-2.py` 41/41 · `e2e_test_2026.12.5-3.py` 32/32 ·
  `e2e_test_2026.12.5-4.py` 16/16 · geometry 35/35 · model prims (the
  compiler keeps its primitives) · prompt ops · filing options ·
  `patch_tailwind_fallback.py --check` exits 0 · `--audit` 12/12 revisions
  agree (backward compatibility holds).
- **The new `checks/test_geometry_policy.py` — 31 checks, all green:**
  every one of the ten forbidden primitives is flagged; prose and fences
  do not hide it; the paste door refuses a prim model with the rule named;
  the plan preview AND apply refuse it; a box model and a prop document
  pass untouched; `model_geometry: any` opens the scope (the resolver says
  where from) and `boxes` closes it again; a legacy prim revision still
  resizes through the re-filing door; every prompt door teaches the rule;
  the self-check fails a prim document before the round is wasted; the
  context package carries the policy + the classification table.
- **Browser-driven, zero page errors:** boot paints the library; THE AI
  LOOP card renders with all four moves, the context copy toast fires
  with the live matching-asset count, the audit-plan copy fires; the
  action matrix opens with 8 doors (CONTEXT + AUDIT first), the WHICH
  TRACK table, the MODEL GEOMETRY row and the real op lists; the MODEL
  GEOMETRY toggle writes `model_geometry` to the scope table both ways;
  the plan runner's context page renders `strata.context.v1 · build
  2026.12.6-4` with COPY THIS DATA; the SCENE toggle survives 11+
  seconds and returns clean; zero real overlaps at 1280/1366/1920/2560
  (clipping-aware scan); Ctrl+K carries THE AI LOOP and a working
  AUTOMATE entry.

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
   `BUILD 12.6-4` chip, every `?v=` tag) and `studio/http_api.py`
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
    page (`79-settings-page.js`) — MODEL GEOMETRY is one of them now.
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
18. **ICON NAMES MUST EXIST.** Material Symbols renders an unknown
    ligature name as its raw text. Use glyphs that are proven in the set
    (or already used in the UI) — the `return_anchor` and
    `slab-mode-automate` bugs are the cautionary tales.

## FIRST MOVES FOR YOU

1. Read APP_STATE_SPEC.md fully; skim CHANGELOG.md top-down (the
   2026.12.6-4 entry is the newest); read ACTION_MATRIX.md (the UI screen
   mirrors it) and JSON_FORMATS.md §8/§8b (the plan ops + the context package).
2. Run the regression floors against a live server:
   `python3 checks/verify_all.py <port>` (40 checks),
   `checks/e2e_test_2026.12.5-{2,3,4}.py <port>`,
   `python3 checks/test_geometry_policy.py` (the box-only suite, no
   server needed), and `python3 studio_server.py --workspace <ws> --audit`.
   Before shipping ANY UI change: `python3 tools/patch_tailwind_fallback.py`
   then its `--check` (rule 15).
3. Drive the studio like the operator does — a headless browser against
   a running server is how every bug in this project was found. Boot must
   paint the library, THE AI LOOP must open (Ctrl+K), and the SCENE
   toggle must survive.
4. Read EXTRA_SPECIFICATION.md before touching the window system, the
   filing block, the SFX pipeline, or the world ops language.
