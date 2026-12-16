# THE CREATOR AUDIT — in the shoes of the one writing the model

**Round 2026.12.15-4.** The operator's ask: "put your thinking hat as a
game developer. WHAT ARE THE FEATURES TO ADD INTO THE DESIGNING MODULE
PART OF A GAME? ... TRY TO PUT YOURSELF IN THE SHOES OF THE ONES
CREATING THE MODEL, SEE IF YOU CAN SPOT ANY DIFFICULTIES OR FLAWS in the
design system that can be improved to make it flawless."

This document does three things, in order:

1. **THE SHOES** — walk one asset through every stage of its life as the
   author (an AI, or a human at the direct editor) experiences it, and
   name every point of friction found that way.
2. **WHAT THIS ROUND FIXED** — the frictions that are gone as of
   2026.12.15-4, with the proof that carries them.
3. **WHAT REMAINS** — the ranked list of the flaws and features that
   need their own rounds, each with a concrete design, so the next
   session can build instead of re-discover.

---

## PART 1 — THE SHOES: one asset's life, friction by friction

I am an AI author. I have never seen a pixel. My only eyes are the
compiler's reports and the orthographic previews. Here is my day.

### Stage 1 — "What do I even have?" (the library)

**Friction F1 (was):** I start a world round and I do not know what
exists. I guess `armored_crawler_apc`, I invent a `list` op, I burn
three turns on `find`/`size` before placing a single block.
**Fixed this round** — the context package carries the whole-library
manifest (`name|track|status|bounds|folder`, one line per asset) in the
entry AND task stages, built live per request. I now know every asset
ID, its track, whether its head compiles, and its footprint, before I
write a single plan step.

**Friction F2 (was):** `inspect` dumps 7,000+ characters of raw DSL per
asset into my context, and when an asset says `"status": "FAIL",
"errors": 1` the report does not say WHAT the error is — I have to read
the whole source to guess.
**Fixed this round** — `inspect` is source-opt-in, and a FAIL carries
`errorMessages` (the actual `[ERROR] line N: ...` lines, capped at 8).
A FAIL now says why in the same read that names it.

### Stage 2 — "How do I say what I mean?" (the grammar)

**Friction F3 (was, the operator's own words):** "the texture has always
been like random and like the AI has no full control of it ... the AI
is able to customize where the color changes are." I could say "mossy"
but not "moss on the TOP HALF ONLY" or "a grass lip that hangs 1-2px
over the dirt with a jagged edge". Every boundary was a roll of the
noise dice.
**Fixed this round** — `band` (with `edge=jagged amp=N`), `spot`,
`rect`, `px`, `ramp`, and `only=<region>`. A grass side is now literally
`band y=0..2 color=#5FA83B edge=jagged amp=1`. The AI controls every
colour change by coordinate. See the worked example in `prompt_texture`.

**Friction F4 (was):** a grass BLOCK needs three different tiles (top /
side / bottom). The best I could do was author three separate textures
and hope the operator bound them by hand per face — the studio had no
per-face concept at all.
**Fixed this round** — `face up` / `face side` / `face down` sections in
one document; per-face PNG + material exports; per-face preview routes;
per-face viewport binding by signed-normal face class. One document,
one compile, three tiles.

**Friction F5 (was):** every prompt carries everything. A
geometry-only round still arrives with the animation contract, the
style lock, the texture catalogue — and the real engine features I need
that round are not selectable, so CAD boilerplate leaks in while
`animate` events do not.
**Partly fixed this round** — feature chips (`anim_clips_events`,
`lut_12_style_lock`, `voxel_scale_anchors`) gate the optional modules on
any prompt payload, from the PROMPTS tab toggles or a plan op. The
track grammar lock was already strict (one grammar per track — the
flora/CAD contamination class of bug is dead since 2026.12.6-6; this
round re-verified it).

### Stage 3 — "Did it work?" (the compile + the fix loop)

**Friction F6 (was, the operator's own words):** "make a compiler maybe
that can show the errors real time." At the direct editor I typed a
whole document blind, pressed COMMIT, and only then learned that line 4
was wrong.
**Fixed this round** — `/api/lint` runs the real compiler on the draft
as I type; the LIVE chip, the diagnostics panel with FIX lines, and red
rails on the bad lines are on the SOURCE tab. Clicking a diagnostic
jumps to its line. The live view can never disagree with the commit
because it IS the compiler that will judge the commit.

**Friction F7 (was, the operator's own words):** "the code editor has no
vertical, it is tightly packed, it does not use the space."
**Fixed this round** — one IDE metric set for every mounted code surface
(12.5px on a 1.7 line, real padding), soft wrap in narrow wells, the
SOURCE tab rebuilt around the editor with the committed HEAD foldable
below.

### Stage 4 — the deeper flaws that remain (the honest list)

Walking the same shoes further, these are real and NOT fixed yet. They
are ranked by how much they cost an author per round.

---

## PART 2 — fixed this round, with the proof that carries it

| Friction | Fix | Proof |
|---|---|---|
| F1 blind library | context manifest (entry + task) | `verify_v34` C1-C3; live-built, capped, never baked |
| F2 inspect dump | source opt-in + errorMessages | `verify_v34` D1-D3 |
| F3 texture randomness | band/spot/rect/px/ramp/only= | `round8_tex_smoke.py`; `verify_v34` A/B; jagged edge displaces exactly +/-amp |
| F4 no per-face tiles | face sections + per-face everything | three tiles at exact PNG dims; per-face binding payload; 3 face-class viewport buckets all mapped |
| F5 monolithic prompts | feature chips | `verify_v34` E1-E6 (exact sections in/out; grammar never chip-gated) |
| F6 no live errors | /api/lint + the LIVE surfaces | browser-driven: 2 errors, FIX lines, red rails, click-to-line |
| F7 cramped editor | unified metrics + wrap + SOURCE restructure | zero overlaps at 4 widths; chip and rails in-browser |

Byte-compat held throughout: `--audit` 18/18, a faceless texture
document exports byte-identical files, and every pre-existing suite is
green (verify_all 40/40, e2e 41+32+16, v32 40/40, v33 55/55,
world-expr 52/52).

---

## PART 3 — what remains: the ranked next rocks

Each item carries a concrete design so the next round builds, not
re-discovers.

### R1. THE 2D ICON PIPELINE (`icon_rig` + `render_icons`) — the biggest visible gap

Blocks, machines, weapons, armor, mobs all need uniform 2D inventory
icons. Today nothing renders them; the game's `ItemIcons` would have to
be hand-drawn.

**Design (ready to build):**

1. **Scoped `icon_rig` setting** (`scope` key, `db.settings.v1` section):
   `{ "size": 32, "projection": "ortho"|"persp", "yaw": 45,
   "pitch": 35.264, "roll": 0, "padding": 0.08, "outlineColor":
   "#12161C"|null, "emissiveBoost": 1.2 }`.
   **Folder presets:** BLOCKTYPES/Machines `ortho yaw 45 pitch 35.264`,
   no outline; Weapons `ortho yaw 90 roll -45, outline #12161C`;
   Armor `persp yaw 25 pitch 15, outline #12161C`; Nature/MOBS
   `ortho yaw 35 pitch 20, outline #12161C`.
2. **`render_icons` op** (`{"op": "render_icons", "folder": ...}` or
   `"assets": [...]`): for each PASS head revision, render offscreen in
   the browser (the studio already owns a three.js stage; the export
   menu already captures the canvas for thumbnails), auto-fit the
   bounding sphere with `padding`, nearest-neighbour downsample to
   `size`, optional 1px silhouette outline, write
   `resources/textures/icons/<folder>/<asset>.png` into the bundle, and
   emit/patch `icons_manifest.json`.
3. **The capture path:** one export-menu door (RENDER ICONS) + the op
   through the plan runner, both writing through the existing
   `real_exports` cache so CLI, studio and download doors emit the same
   bytes.
4. **Fallback:** assets without a mesh (schematics, status effects) route
   to an icon prompt template constrained by the folder's palette and a
   32x32 pixel-grid rule.

**Why it is not in this round:** it needs the offscreen capture rig
against the live renderer, its own verify suite, and its own evidence
screenshots; half-shipping it would violate the "compiler is the only
judge" law.

### R2. DSL ERGONOMICS — the authoring math that still hurts

From the model-creator's chair, these cost real rounds today:

1. **Pivot-relative (local) box coordinates.** `box from/to` is absolute
   while `socket offset=` and `key pos=` are relative; a 3-segment tail
   is a wall of hand-added numbers. Design: opt-in `space=local` on a
   bone — `(0,0,0)` means the bone's pivot; the compiler translates at
   parse time; exports unchanged (still absolute in the boxmodel JSON,
   so byte-compat holds).
2. **Bilateral symmetry.** `bone leg_fr mirror_of=leg_fl` — the box set
   and the walk keys mirror with a phase offset; cuts quadruped
   boilerplate in half and kills left/right drift. The `mirror=` flag
   already exists on prop parts; this is the model-track equivalent.
3. **Standardized multi-model wrappers.** A `pack "<name>"` header (or
   per-entity fences) so one reply can carry 3-4 creatures and the
   intake splits them cleanly. The intake already splits on
   declarations; the wrapper makes it contractual.

### R3. THE UNIFIED SUB-PART AUDIT — where fx/sfx/sockets actually stand

Verified this round by reading the compiler: `socket`, `fx` in events,
inline `fx` definitions, and the emitted `sockets`/`fx` maps in the
boxmodel JSON **already exist and compile** (designbridge.py: socket
parse, event `socket=`/`fx=`/`sfx=`, `_sockets_json`, `out["fx"]`).
What remains:

1. **Inline `sfx` definitions inside a model document** (the
   obsidian_drake shape: `sfx drake_roar roar wave=saw ...` as a
   statement, resolved local-first with the global bank fallback).
2. **Two-tier lookup made explicit in lint** (`event fx=...` /
   `sfx=...` resolving local sub-parts first, global bank second) and a
   did-you-mean on typos.
3. **`animate` op merging without wiping** inline sub-parts (re-verify
   with a regression test; the merge path exists).

### R4. THE GOLDEN REGRESSION GATE + AI FEEDBACK LOG

The operator's spec is right and still open: a structured
`ai_feedback` op writing `logs/ai_feedback.jsonl` (category, asset,
symptom, suggestion) that an operator reviews — never auto-mutating the
grammar — plus a `checks/golden_models/` suite (legacy geometry-only +
full unified multi-part models) that any proposed compiler change must
pass 100%. The `--audit` flag is the seed of this; the golden fixtures
are the next step.

### R5. `stratum_lore_context` chip and the world-spec guardrails

The chip vocabulary exists; the lore content does not (it must come
from the operator's own Stratum S0-S4 notes — never invented by the
studio). Alongside it: the benchmark guardrails the relay feedback
asked for — world spec (target size, biome, required landmarks), an
asset policy line ("only place PASS assets; do not repair FAILs unless
asked"), and a turn budget in the world prompt.

### R6. Cohort proxies + `anim_lock` validation inside `validate`

Size cohorts (`_s/_m/_l/_xl`) with auto-generated low-part distance
proxies at export, and the folder's `anim_lock` clip checklist enforced
inside `validate` so a missing `poise_stagger` is a named warning, not
a silent gap.

---

## THE ONE-LINE SUMMARY

The creator's two loudest pains — "I cannot say WHERE the colour
changes" and "I cannot see my mistakes until I commit" — are gone as of
this round; the next biggest win is the icon pipeline (R1), then the
authoring-math ergonomics (R2), and the unified sub-part + golden-gate
work (R3/R4) that makes every future change safe by construction.
