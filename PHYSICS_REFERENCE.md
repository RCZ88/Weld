# PHYSICS_REFERENCE.md — the DesignBridge static analysis model

**(2026.12.15-1)** The structure track gained a physics layer: every
compiled structure is now analysed for tipping, crushing, cantilever
overreach, buoyancy and current drag, the numbers are printed in the
report under `PHYSICS`, and the verdicts ride the `CHECKS` section
(errors fail the compile, warnings mark fragility). This document is
the model's contract and its research grounding.

The layer is an **authoring model**: honest, cheap, and calibrated to
block scales. The game engine's runtime solver remains the truth for
what actually explodes in-world. The point is that "will it stand"
stops being a vibe **before** anything is exported.

---

## 1. Where the model comes from (research grounding)

### Per-voxel stress propagation — Medieval Engineers, Teardown

The two reference implementations of voxel structural physics:

* **Medieval Engineers** (Keen Software House) runs a structural
  integrity system: every block carries an integrity value derived
  from its material and the weight pressing through it; damage or
  removal rec propagates stress to neighbours, and overloaded or
  disconnected regions collapse. Community teardowns of the system
  describe exactly this: block weight + pre-defined material
  multipliers, stress flowing from block to block, structural failure
  when a block's capacity is exceeded
  (support.keenswh.com — "Structural Integrity System Overhaul";
  steamcommunity.com discussions on how structural integrity works).
* **Teardown** (Tuxedo Labs) attaches a structural integrity value to
  every voxel; when voxels take damage or supporting voxels are
  destroyed, integrity of the relevant neighbours is recomputed and
  stress-failures destroy further voxels; any mesh fully separated
  from the ground mesh becomes its own physics-simulated object
  (r/VoxelGameDev — "Structural Integrity approach with Voxels";
  80.lv — Dennis Gustafsson on Teardown's voxel destruction tech;
  en.wikipedia.org — Teardown's fully destructible voxel levels).

DesignBridge mirrors the *authoring half* of that model: our
**crush check** is the per-voxel stress test (can this cell carry what
is stacked on it?), and the pre-existing **topology census** (ground
connectivity, floating components) is the same "separated from the
ground mesh becomes its own object" rule every voxel game runs.

### Tipping — the support polygon rule

The classical rigid-body stability rule, as taught in engineering
statics (Royal Academy of Engineering education series, "Forces,
centre of gravity, reactions and stability": *"The tipping point is
reached when the weight force acts through the corner of the object"*;
LibreTexts Body Physics 5.5: *"The critical tipping point is reached
when the center of gravity passes outside of the support base"*).

Our implementation: the **support polygon** is the convex hull of the
ground-level cells' corner points; the structure tips as authored when
the **centre of mass projection** leaves it. We also report the
**stability ratio** — margin ÷ centre-of-mass height — whose arctangent
is the push angle at which the build tips.

### Buoyancy — Archimedes' principle

The buoyant force equals the weight of the displaced fluid
(Archimedes; PhET buoyancy simulation documentation: "Relate the
buoyant force on an object to the weight of the liquid it displaces").
Voxel games implement this by voxelising the body and summing
per-voxel displaced volume (vertexfragment.com — "Buoyancy for
Dummies", which describes exactly the voxelisation approach;
seawisphunter.com — "Simulating Buoyancy", F_b proportional to
displaced volume).

Our implementation: displaced volume = the sum of **submerged cells'
form volume fractions** (the FORMS table's mass column *is* the volume
fraction: cube 1.0, slab_half 0.5, plate_quarter 0.25, column 0.56,
girder 0.14 …). Water weighs 1.0 mass unit per cell. If the structure
is lighter than the water it displaces **and** `ground_extend=0`, it
floats free of the seabed — anchored builds are recognised.

### Current drag — the standard drag equation

F = ½ · ρ · C_d · A · v², with C_d = 1.2 (a bluff body — the value
wind-engineering handbooks give for flat plates and prisms at game
Reynolds numbers). The force is applied at the **windward face's
centroid height** (the pressure centre), producing a tipping moment
that is compared against the restoring moment W · ℓ, where ℓ is the
lever from the centre-of-mass projection to the support polygon edge
**in the direction of the push** — the same directional-lever analysis
as the RAEng tipping material. The projected area is
**porosity-aware**: each sight-line's exposed solidity is the volume
fraction of its most solid cell, so a kelp canopy of quarter-plates is
not modelled as a solid wall (real canopies stream; rigid-body
analysis is deliberately conservative about everything except
porosity, which is geometric and exact). The whole block is labelled
an estimate in the report: first-order numbers an author can act on.

### Cantilevers — the quarter-span rule

Real deck and joist codes cap an unsupported overhang at roughly a
quarter of the back-span (apexbalcony.com — "the 1/4 ratio: the
cantilevered overhang should not exceed one-quarter of the…";
weyerhaeuser.com — cantilever length restrictions prevent compression
-edge buckling). Block worlds encode the same idea as per-form span
limits. Ours, keyed to the FORMS **support class**:

| support class | forms | max reach from support |
| --- | --- | --- |
| `STD` | cube, slab, stair, slope, chamfer, trough, ground_extend | 2 cells |
| `SPAN` | girder | 4 cells |
| `BRACKET` | corbel_arch, diag_brace_45 | 1 cell |
| `COLUMN` | column, natural_column | 1 cell |
| `NON_LOAD` | plate_quarter, trim_edge | 1 cell |

A run that overreaches is a warning with the far-end coordinate and
the fix (put a column or corbel under it, or restate it as girders).

---

## 2. The grammar contract (what an author writes)

All optional; a structure without them is analysed in air only.

This block is a GRAMMAR SYNOPSIS - the placeholders (`<name>`, N) do not
compile; paste a real document like the STUDIO_README ruin and add these
lines to it.

```
structure <name> size=(x,y,z) seed=N ground_extend=N
           waterline=N current=(dx,dz) strength=0-3

material <alias> <texture> color=#RRGGBB density=0.05-20 strength=0.5-64
```

* `waterline=N` — the water surface at y=N; cells below are submerged
  and the buoyancy analysis runs.
* `current=(dx,dz) strength=S` — a prevailing current; the drag and
  tipping analysis runs against it.
* `density` / `strength` on a material line — physics overrides.
  **Texture keywords already carry numbers**: a texture whose name
  contains `stone`/`iron`/`wood`/`brick`/`kelp`/`glass`/… gets that
  material's density and strength from `MAT_PHYSICS`
  (structurebridge.py). Declared values always win.

## 3. The checks (what the compiler enforces)

| check | error when | warn when |
| --- | --- | --- |
| Tipping | COM projection outside the support polygon | stability ratio < 0.15 (tip angle ≲ 8.5°) |
| Crush | column load > material strength | load > 0.8 × strength |
| Cantilever | — | reach > per-class limit |
| Buoyancy | — | floats (SG > 1.15) unanchored, or held only by ground_extend |
| Drag | drag moment > restoring moment (safety < 1.0) | safety < 1.5 |

Every number the verdict used is printed in the report's PHYSICS
section — the mass table with each material's density source
(texture keyword or declared), the COM, the hull, the margins, the
worst column with its load and strength, the displaced volume, the
face area and force. An author (or an AI) can check every claim.

## 4. What it caught the day it shipped

The layer's first run against the existing botany generator found two
real flaws, both fixed in the same build:

1. **The crush**: a canopy cluster's bark *leader* chain landed
   directly above another cluster's hanging kelp *droop* — 7.2 mass
   units on a strength-2 kelp cell. Fix: botany now grows **reaction
   wood** — any soft cell that ends up load-bearing becomes bark
   (trees grow wood where the load flows).
2. **The tipping**: leaning species and current-loaded crowns tipped
   small root plates. Fix: botany now grows **anchor roots** on the
   lean side and downstream, scaled to the push.

Generated trees also *declare* their wood's `strength=`, sized from
the measured worst column load (×1.35 headroom) — the grammar's own
override, used as intended.

## 5. Non-goals

* No runtime simulation: no crack propagation, no dynamic collapse —
  the engine owns runtime truth.
* No lateral load-spreading through the face-connected graph (the
  crush check is per-column, worst case). A Medieval Engineers-grade
  graph solver is recorded in ROADMAP.md as engine-side work.
* No flexure: kelp bends in real currents; rigid-body analysis
  rejects it. That is deliberate — if you want a build to pass,
  build it rigid or anchor it.
