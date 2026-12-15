# ROUND PLAN 2026-12-15 — Type Control, Copy Problems, and the Nature Pipeline

This plan answers the operator round in three parts: (1) the two direct
complaints, (2) the P0/P1/P2 feature requests from the DesignBridge audit,
(3) verification. Every claim about current behaviour below was verified by
running the studio and reading the code this round — not assumed.

---

## PART 1 — THE TWO DIRECT COMPLAINTS

### 1.1 "Automatic type detection doesn't select the type properly, and I'm unable to change it"

Five verified root causes:

| # | Root cause | Where |
|---|---|---|
| RC1 | The TRACK switcher works but is buried: SETUP tab → "THIS ASSET" group → TRACK card. The header pill, the diagnostics grid and the report all SHOW the track but none of them link to the switcher. Users conclude it cannot be changed. | `ui/index.html` track-card; `19-forms.js` |
| RC2 | A PINNED track silently overrides the document: paste a `structure` document into an asset pinned MODEL and it compiles and renders (compile routes on the document's own first line, `compile_bridge.compile_source`) — but every prompt keeps carrying the MODEL grammar. No warning is shown anywhere. | `18-tracks.js resolvedTrack()`; `prompts.py` |
| RC3 | AUTO detection reads only the FIRST line. If the AI reply puts prose or a fence first, or the document has no declaration line, detection falls back to MODEL. | `18-tracks.js detectKindFromSource()`; `dsl.py detect_kind_from_source()` |
| RC4 | The FLORA track exists in the compiler (`florabridge.py`, routed in `compile_source`) but has NO button, NO label, NO new-asset card, NO intake recognition, NO filing option. A track the system supports that the operator cannot select. Worse: `TRACK_LABELS` has no `flora` key, so a flora-pinned asset renders a blank track card. | `18-tracks.js`, `index.html`, `21b-filing.js`, `25-intake.js` |
| RC5 | The engineered prompt preview is a read-only `<pre>` — the prompt is "locked": it cannot be hand-tweaked before copying. | `index.html` `#prompt-peek-well` |

Fixes (all "warning, never a lock" — the operator can always proceed,
because a mismatch may be the system's fault, not theirs):

* **F1 MISMATCH WARNING + ONE-CLICK SWITCH.** When the pinned track and the
  kind declared by the head document disagree: an amber warning appears in
  the TRACK card, in the prompt verifier, and at step 1, with two actions —
  "SWITCH TO `<DETECTED>`" and "KEEP `<PINNED>` ANYWAY". Proceeding is
  always allowed; the prompt notes the mismatch so the AI knows which
  grammar is in force and is told to flag the conflict rather than mix
  tracks.
* **F2 TRACK EVERYWHERE.** The header pill becomes clickable (jumps to the
  TRACK card, auto-expands the group, opens the SETUP tab) and shows the
  RESOLVED track for AUTO assets. FLORA joins every surface: track card
  button, ctx menu, new-asset dialog, intake split + filing select, bulk
  guess, feature matrix.
* **F3 SMARTER AUTO, SAME RULE BOTH SIDES.** First declaration line still
  wins. When there is none, a whole-document signature scan decides
  (structure ops → structure; trunk/canopy/root parts → flora; bone/box →
  model; layer/texture ops → texture). Implemented identically in
  `dsl.py` (server, authoritative) and `18-tracks.js` (client, preview),
  and the report says which rule fired.
* **F4 THE PROMPT IS UNLOCKED.** The preview gains an EDIT toggle: the
  compiled prompt can be hand-edited; COPY FULL copies the edited text;
  the badge says "MANUAL EDITS — regenerating overwrites". The compiled
  default stays one click away.

### 1.2 "I should be able to copy the error message right away. Keep the fix prompt."

* **COPY PROBLEMS** button on the REPORT tab, directly beside the existing
  fix-mode button (which stays): copies the full compiler report — the
  `[ERROR] line N: … / FIX: …` lines plus the checks — through the robust
  copy path (clipboard → execCommand → .txt download).
* **COPY PROBLEMS** on the WHAT-NEXT card when a compile fails.
* **COPY THE LIST** in the errors modal: every broken asset with its error
  lines, the same lines the batch-fix prompt is built from.

---

## PART 2 — THE FEATURE REQUESTS, MAPPED AND BUILT

The audit's central finding — "the prompt builder should never combine
unrelated track instructions" — is the same defect as RC2/RC4 above. The
work below is sequenced so the P0s land first.

### P0-A Track-specific prompt generation (Critical)

Exists today for model / prop / texture / structure (each gets its own
grammar + doctrine + constraints in `build_engineered_prompt`). Gaps:

1. **FLORA has no grammar prompt at all** — `prompt_for('flora')` falls
   through to the generic prop grammar, so a flora prompt teaches the wrong
   track. → Add `FLORA_GRAMMAR` (from `FLORA_SYNTAX_REFERENCE.md`) +
   flora GOTCHAS to `guides.py`; wire kind `flora` in `prompts.py`.
2. **A pinned-vs-declared mismatch is silent.** → The AUTO/pin note now
   states the conflict explicitly and instructs the AI to write the
   in-force grammar only, and to report — never silently compile — a brief
   that conflicts with it (extends `context.classificationNote`).
3. **Cross-track sections guard.** The section manifest gains a
   `foreignSections` list: any section that does not belong to the
   resolved track is named in the verifier (e.g. "this structure prompt
   carries no bones/box-budget — if you see them, they are stale reuse"),
   so contamination is visible instead of silent.

### P0-B Structural topology validator (Critical)

`structurebridge.validate()` already checks, geometry-aware: ground
connectivity through real surface contact (not grid adjacency), floating
cells, bounds violations, form/orientation legality, cladding faces,
allowed-forms subsets, material coverage, and grid-wall-but-no-geometry
seams. Missing, and now added:

1. **Cell provenance.** The parser records the source line of every
   `place`/`fill`/`room` write (first writer wins for reporting).
2. **Conflicting assignments.** A cell written twice with DIFFERENT
   form/material/orientation is a WARN naming both lines ("the later
   write wins"); identical rewrites stay silent.
3. **Component census** in the report, in the audit's own shape:
   `components detected / connected to ground / floating`, and per
   floating component: an example cell with its source line, the nearest
   grounded cell, and the suggested correction ("fill the gap between
   (x,y,z) and (x,y,z) — connect to an adjacent occupied cell").
4. **GROUND_EXTEND placement contract.** The tree spec demands
   `GROUND_EXTEND: 3`, but the structure grammar never documented a
   placement field, so authors invented one. → `structure <name>
   size=(x,y,z) seed=N ground_extend=N` becomes a real, documented,
   validated (0–8) header field: parsed, echoed in the report, carried in
   the grammar prompt, and reported as the world-gen placement contract.
5. **GAMEPLAY section (P1, same report).** Player-clearance scan (free
   1×2 columns at ground level — "can a player swim through the root
   cage"), creature-obstruction estimate (largest free bounding box vs a
   declared creature size), reported as measured numbers, not opinions.
6. **LOD ESTIMATES (P2-lite, same report).** Cell / merged-column /
   silhouette estimates per LOD level, labelled as estimates.

### P1 Botanical structure authoring mode (the biggest geometry win)

The audit asks for root/trunk/branch/foliage primitives that compile into
**native structure geometry** without changing the game's asset
representation. `florabridge.py` (mesh flora) exists but is a different
representation — so it stays, and a NEW layer is built on the structure
track:

**`studio/botany.py` — the botanical → structure compiler.**

* Input: a botanical spec (species profile) — palette, trunk profile
  (height, base/top radius in cells, lean, flare), root topology (count,
  style stilt|buttress|flare, spread, depth), branch topology (whorls,
  levels, length taper, direction bias), canopy profile (cluster centres,
  shape, density, droop), environmental response (current direction +
  strength, water depth, substrate, light), variation seed.
* Output: a `structure` document using only allowed forms, **connected by
  construction** — every root, branch and foliage cell is placed only
  adjacent to an already-placed cell, so the topology validator passes by
  design, then verifies it anyway.
* Doors: a **BOTANY card** in the studio (structure track): pick a species
  profile, edit the numbers, GENERATE → compiles like any building; and a
  **BOTANY PROMPT** door so a text model can author/adjust the spec too.

### P1 Tree family generator

Same module: one species profile → the S / M / L / XL set with
**non-linear morphology** (XL grows +1 branch level, +2 roots and a
different canopy architecture — it is never "M × 2"). FAMILY button
generates all variants as separate assets and batch-compiles them;
the family report shows each variant's verdicts in one table.

### P1 Environmental growth / current-field

Spec fields, applied at generation time only (the established shape is
static; foliage sway stays runtime animation, exactly as the audit
requires): `current=(dx,dz) strength=F` biases branch directions, canopy
offset and droop; `water_depth=D` raises stilt root height;
`substrate=rock|mud|sand` picks root style; `light=N` sets foliage
material emission.

### P1 Gameplay-aware structure validation — covered by P0-B item 5.

### P2 Ecosystem and biome composer — PLANNED, not built this round

Design sketch recorded in `ROADMAP.md`: a patch = species mix + density +
spacing + substrate + biome boundary + deterministic seed, placed through
the existing WORLD BUILDER canvas (which already places assets on a big
grid), validated by running the topology + gameplay checks per instance.
Not built: it needs world-builder placement semantics settled first.

### P2 Runtime LOD and rendering profiler — estimate now, profiler planned

The report's LOD ESTIMATES block (P0-B item 6) covers the authoring side.
The runtime profiler (draw calls, frame time, DesignBridge-vs-game parity)
is recorded in `ROADMAP.md` as engine-side work.

---

## PART 3 — VERIFICATION

1. `checks/verify_v32_type_and_copy.py` — in-process: detection
   (first-line + signature fallback), mismatch note in built prompts,
   flora grammar present, copy-problems text shape, ground_extend parse,
   topology report on a disconnected tree (floating component named with
   line + nearest cell), botany generator output compiles PASS and is
   connected, family variants all PASS.
2. Browser walkthrough: mismatch warning + one-click switch, FLORA
   selectable, COPY PROBLEMS, prompt EDIT toggle, BOTANY card generate.
3. Existing suites re-run (`checks/verify_all.py` and the structure/
   geometry checks) to prove nothing regressed.

## FILES TOUCHED

Backend: `studio/dsl.py`, `studio/guides.py`, `studio/prompts.py`,
`studio/botany.py` (new), `studio/http_api.py`, `structurebridge.py`,
`studio/payload.py` (flora mesh), `studio/storage/textures.py` (icon map),
`ROADMAP.md`, `CHANGELOG.md`.
Frontend: `18-tracks.js`, `19-forms.js`, `12-prompt-engine.js`,
`14-style-controls.js`, `15-render.js`, `17-wiring.js`, `21b-filing.js`,
`22-bulk-create.js`, `25-intake.js`, `27-ctx-menu.js`, `61-feature-matrix.js`,
`71-errors-badge.js`, `38-prompt-shelf.js`, `ui/index.html`.
