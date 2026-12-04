# TECHNICAL AUDIT — the flora pipeline, geometry validation and orientation system

Date: 2026-12-4 · Scope: `designbridge.py`, `structurebridge.py`, `florabridge.py`
(new), `studio/compile_bridge.py`, `checks/`. Every claim below was verified by
executing the code, not by reading the docs that ship with it.

## 0. What was actually inspected

| File | State | Notes |
|---|---|---|
| `designbridge.py` (5,317 lines) | present, selftest passes | profile-sweep CAD track (prop), model track (rigged boxes), texture track |
| `structurebridge.py` (1,605 lines) | present, patched this round | grid architecture track, Core 12 forms |
| `florabridge.py` | **did not exist** — built this round | the dedicated organic track |
| `checks/self_check_source.py` | present, extended for flora | per-document dry-run before a round costs |
| the 24 tree source documents | **not in this repository** | they live in the runtime library (studio.db / projects/). The audit of the PIPELINE below is from the compilers and prompts that produced them; the prototypes in `(moved) flora_prototypes/` demonstrate the replacement on real assets |
| `dbcheck.py`, `README-FOR-THE-AI.md`, `GUIDE DESIGN`, *Design Quality Playbook v2*, *STRATA_Model_DSL_Syntax_Reference.txt* | **not in this repository** | user-side engine docs. Where a claim depends on them (16 px = 1 m, FormLUT indices), the engine-side numbers are treated as authoritative and NOT changed on the compiler side |

## 1. How the coordinate systems work (verified)

**Prop/model track (designbridge.py).** Millimetre-space continuous geometry:
2D profiles (`circle/rect/ngon/poly/path`) swept by `extrude / revolve / loft`
into triangle meshes. `build()` → watertight meshes; `report()` prints ASCII
views. Coordinates are free — there is no grid, so connectivity between parts
is never checked, only watertightness per solid.

**Structure track (structurebridge.py).** Integer cells `(x, y, z)` inside a
declared `size=(sx,sy,sz)` volume; +Y is up, ground is y=0. Each cell holds
one of the Core 12 forms with an orientation index into a 24-rotation table.
The FormLUT lock comment ("Locked with the engine on 2026-11-27") means the
form indices ARE the engine's — which is why this audit did not reorder them.

**World blocks (studio/storage/worlds.py).** Whole-world placement on a canvas
default 2000×128×2000, ceiling 2048×512×2048; 1 block = 1 metre; control ops
(for/while/if/let) with expansion ceilings.

**Flora track (florabridge.py — new).** Pixel-space continuous geometry at
**16 model pixels = 1 metre** (see §8). +Y up, ground y=0, origin at the base
centre of the declared volume. Roots may declare `embed=` to sink below y=0
legally — that is terrain embedding, not a bounds violation.

## 2. How each primitive occupies its cell (verified)

Measured from the half-space piece definitions, by sampling:

| form | occupancy of its cell | consequence the audit found |
|---|---|---|
| `cube` | 100 % | the only form that always seals a stack |
| `slab_half` | bottom (or top, ori=1) half | **stacking two in consecutive cells leaves a half-cell air gap** |
| `plate_quarter` | bottom 25 % | three stacked plates = three gaps |
| `stair` | bottom slab + top-back half | vertical face only 50 % deep |
| `slope_45` | full box clipped by a diagonal | contacts neighbours on a diagonal |
| `column` | **75 % of width and depth**, centred, full height | touches neighbours sideways on 75 % of the face; visually a floating post on any side view against a wall |
| `girder` | **37.5 % of width and depth**, centred, full height | **never touches a horizontal neighbour at all** — its beam ends at x=0.6875; it only connects up/down |
| `corbel_arch` | top slab + back leg + mid corbel | the arch mouth is open to one side |
| `channel_trough` | floor + two side walls | symmetric pair; orientation matters only for the channel axis |
| `trim_edge` | thin strip on one bottom edge | decorative; non-load |
| `ground_extend` *(new)* | three stacked boxes 100→92→84 % wide | a real base flare / footing for trunks and posts |
| `diag_brace_45` *(new)* | box clipped by two diagonal planes | a 45° strut between cell edges |

## 3. How neighbouring shapes interacted — and what was wrong

The old validator connected cells by **grid adjacency**: any face-neighbour
pair was treated as joined, no matter what shapes were inside. Consequences,
all reproduced and now tested in `checks/test_geometry.py`:

- `slab_half` stacked on `slab_half` compiled clean while carrying a
  half-cell gap; a "connected" building could be separate slabs with air
  between them.
- `girder` running beside a `column` was "connected" while the two shapes
  never touch — 0 cm² of shared surface.
- Edge and corner kisses counted as structure.

**The fix** (`cells_touch`, `face_grids`, `geometry_verdict` in
structurebridge.py): each form+orientation gets a cached 5×5 occupancy
sampling on each of its six faces, rotated into place. Two neighbouring cells
are connected **only when at least one sample is inside both rotated
shapes** — an edge or corner touch never samples, so it is never a
connection. The ground BFS walks that contact graph; neighbours that share a
grid wall but not geometry are reported per pair kind.

## 4. Rotation table and orientation semantics

The 24 rotations are generated, then **sorted lexicographically** (`out.sort()`
before identity reinsertion). Verified absurdity: `slab_half ori=1` is the
top-half flip; `ori=4` is NOT, though any sane reading expects it; `column
ori=0` and `ori=1` are the same geometry (rotation about its own axis).

This audit did **not reorder the table** — the engine FormLUT depends on the
current indices. Instead every form now has **verified semantic orientation
names** derived at import time by probing the same pieces the renderer draws
(`ORI_SHORT`, `_ori_probe` with a 6³ voxel centre-of-mass and per-face
occupancy):

- `slab_half / plate_quarter`: `bottom` / `top` / `full`
- `column / girder`: `upright` / `along_z`
- stairs, slopes, arches, trims, braces: `solid-low:north` … — which half
  carries the mass and which compass side the high edge faces
- `channel_trough`: `channel:x` / `channel:z` probed through the void
- `chamfer_edge`: `cut:<side>` from the top-face occupancy loss
- `ground_extend`: `base`

`ori=<name>` and `ori=<int>` both parse; integers are range-checked (an
out-of-range ori was previously clamped silently by the engine-facing code
and just rendered wrong); duplicate names resolve to the lowest (identity)
index. `checks/test_geometry.py` round-trips every name and asserts index 1
of slab_half really is the flip.

## 5. Ground contact and connectivity validation — before/after

| check | before | after |
|---|---|---|
| standing up | BFS over grid adjacency | BFS over **real surface contact** |
| floating cells | warning (did not block READY) | **error** — blocks READY |
| out-of-bounds | `put()` returned False, cell vanished silently | recorded in `doc.oob`, reported as an **error naming the first discarded coordinate** |
| neighbour gaps | never checked | reported per pair kind (`slab_half/slab_half …`) |
| verdict layers | one PASS/FAIL blob | `verdicts = {syntax, geometry, visual}` on every CompileResult; geometry FAIL blocks READY exactly like a syntax error |

## 6. Features the prompts described but the compiler did not have

- **GROUND_EXTEND and DIAG_BRACE_45** — named in design documents, absent
  from `FORMS`. Now forms 12 and 13, appended so indices 0–11 are untouched;
  the engine's FormLUT needs matching rows (flagged in the CHANGELOG).
- **for/while/if/variables in world building** — now real (`worlds.py`
  expression language) with expansion ceilings (20 000 ops, 10 000 loop
  guard) so an infinite `while` burns a counter, not the tab.
- **flora at all** — no organic track existed; trees were authored as
  structures (buildings with leaves) or model-box props. florabridge.py now
  provides trunks/roots/branches/canopy/secondary vegetation with junctions,
  taper, curves, embedding, declared floats, and its own renderer.

## 7. The track decision (why size routing was wrong)

Routing small trees to the model track and large ones to the structure track
failed for structural reasons, not size reasons:

- the model track sweeps profiles — it has **no junction primitive**: a
  branch lofted near a trunk intersects it as two separate solids, there is
  no root or foliage grammar, and large multi-part trees blow up profile
  bookkeeping;
- the structure track's Core 12 is architectural (columns, girders, slabs):
  convincing bark, buttress roots and foliage clusters are out of its
  vocabulary — the result reads as scaffold with plates.

**Decision:** flora is its own track at any size, from the first pixel. The
studio now routes `flora` documents to florabridge exactly like `structure`
routes to structurebridge; AUTO assets can also be hinted into flora by their
brief (tree/mangrove/cedar/… keyword list). Size does not pick the track; the
*kind of thing being made* does.

## 8. Dimensions and units (resolved)

The syntax reference's 16 px = 1 m is adopted as authoritative everywhere:
a 24 × 32 × 24 grid is **1.5 × 2.0 × 1.5 m**. florabridge prints both units
in every report header and bakes `px_per_m` into its exports; the playbooks,
prompt templates and QA targets all state metres from pixels the same way.
The relationship chain is documented in APP_STATE_SPEC.md:
model pixels (16/m) → flora grid px → structure cells (1 m) → world blocks
(1 m) → engine world units.

## 9. What still needs the engine side (honest list)

- FormLUT rows 12–13 (`ground_extend`, `diag_brace_45`) — piece definitions
  are in structurebridge.py; indices are appended, nothing else moved.
- The runtime library's 24 tree documents were not present here, so the
  regeneration of the remaining trees happens in the user's studio after
  both prototypes are accepted (the workflow, prompts and checks they need
  ship in this bundle).

> NOTE (v14): the flora prototype trees were moved OUT of this bundle at the
> operator's request - they are AI-generated review artefacts, not studio
> content. They now live beside the bundle in `flora_prototypes/`.
