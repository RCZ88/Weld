# STACKING GRID SPEC — how blocks stack without gaps (the GCD law)

> **What this is.** The complete specification of how DesignBridge Studio
> makes mixed block shapes stack **flush** — cube on slab on plate, any
> permutation, no gaps and no overlaps — including the 1/8-block accuracy,
> the greatest-common-divisor snap grid, the `yoff` sub-cell lift, and the
> exact placement rules for the world builder and the world ops language.
> Written so a Java Minecraft-like engine implements the identical math.
>
> Build 2026.12.5-3. The operator's own words, which this whole system
> answers: *"handle the gaps between the blocks so there's no gaps, and the
> blocks can be placed in like the accuracy of 1/8 of the block — find the
> greatest common divisor of the sizes, so that every combination and
> permutation of blocks fits properly without any gaps."*

---

## 1. The problem in one picture

World cells are 1 metre cubes. But not every block form IS a full cube: a
slab is half a cell tall, a quarter-plate a quarter. Without a law,
stacking mixed shapes produces **gaps**:

```
wrong (free stacking):          right (the stacking grid):
 ┌───┬───┬───┐                   ┌───┬───┬───┐
 │cube│cube│cube│                │cube│cube│cube│   ← 8/8
 ├───┴───┴───┤                   ├───┴───┴───┤
 │   slab    │  ← 4/8            │   slab    │   ← 4/8
 ├───┬───┬───┤                   ├───┬───┬───┤
 │plate│…gap…│   ← 2/8 then 6/8  │plate│plate│   ← 2/8
 └───┴───┴───┘  of dead air      └───┴───┴───┘
```

The fix is not a special case per pair of shapes. It is a **grid**: every
vertical height a block form can present is a multiple of one common unit,
so every possible top surface every possible stack can produce **lands on
the grid**, and every block placed on that surface **snaps to it**.

---

## 2. The unit: 1/8 of a block

Every core form's height, measured in **eighths of a cell**, is a whole
number. That is the "accuracy of 1/8 of the block": the vertical quantum
the whole system is expressed in.

### 2.1 The Core 12 forms, in eighths

| Form | Height (eighths) | Height (cells) |
|---|---|---|
| `cube` | 8 | 1.0 |
| `slab_half` | 4 | 0.5 |
| `plate_quarter` | 2 | 0.25 |
| `stair` | 8 | 1.0 |
| `slope_45` | 8 | 1.0 |
| `slope_corner` | 8 | 1.0 |
| `chamfer_edge` | 8 | 1.0 |
| `column` | 8 | 1.0 |
| `girder` | 8 | 1.0 |
| `corbel_arch` | 8 | 1.0 |
| `channel_trough` | 8 | 1.0 |
| `trim_edge` | 2 | 0.25 |

(A new form joins the system by adding its height in eighths to this
table; nothing else changes.)

### 2.2 Why eighths

The finest form is a quarter block (2/8). Using 1/8 (not 1/4) as the
reporting unit keeps **room for future finer forms** (a trim of 1/8, a
step of 3/8) without re-defining the unit, and makes the `yoff` lift
range (§4) divide evenly for all current forms. All heights being whole
eighths is the invariant the GCD step depends on.

---

## 3. The law: the snap grid is the GCD

### 3.1 Statement

For a set of forms S, the **stacking grid** is:

```
grid_eighths(S) = gcd( height_eighths(f) for f in S )
```

Every legal top surface, every legal lift and every legal neighbour
alignment is a **multiple of grid_eighths/8 of a block**.

For the Core 12: `gcd(8, 4, 2, …, 2) = 2` → the grid is **2/8 = a quarter
block**. A cube (8) on a slab (4) tops out at 12 eighths; a slab on a
plate at 6; plate-on-plate-on-plate at 6 — all multiples of 2, all flush.
Add a hypothetical 1/8 trim and the grid tightens to 1/8 automatically:
**the law generalises; no per-form cases exist.**

### 3.2 Implementation (both sides, identical)

Studio server (`studio/blockshape.py`):

```python
def gcd_eighths(values) -> int:
    from math import gcd as _gcd
    g = 0
    for n in values:            # whole eighths only
        g = _gcd(g, int(round(float(n))))
    return g or 8                # empty set → whole blocks

def stacking_grid_eighths(forms=None) -> int:
    heights = [FORM_HEIGHTS_EIGHTHS.get(str(f).strip().lower(), 8)
               for f in forms] if forms else list(FORM_HEIGHTS_EIGHTHS.values())
    return gcd_eighths(heights)
```

Studio front-end (`ui/js/63-world-builder.js`), computed from the same
table independently:

```js
const STACK_EIGHTHS = (() => {
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  let g = 0;
  Object.values(WORLD_FORM_HEIGHT).forEach(h => {
    const e = Math.round(h * 8);       // cells → eighths
    if (e > 0) g = gcd(g, e);
  });
  return g || 8;
})();
const snapEighths = y => Math.round(y * 8 / STACK_EIGHTHS) * STACK_EIGHTHS / 8;
```

Java port (one method, no dependencies):

```java
static int stackingGridEighths(Collection<Integer> heightEighths) {
    int g = 0;
    for (int e : heightEighths) if (e > 0) g = gcd(g, e);
    return g != 0 ? g : 8;
}
static double snapToGrid(double cells, int gridEighths) {
    return Math.round(cells * 8 / gridEighths) * gridEighths / 8.0;
}
```

---

## 4. `yoff` — the sub-cell lift

A block cell carries an optional **`yoff`**: how far the form is lifted
**inside its own cell**, in cells, `0 ≤ yoff < 1`.

### 4.1 The rules

1. `yoff` is a **multiple of the grid**: for the Core 12,
   `yoff ∈ {0, 0.25, 0.5, 0.75}` (quarters — the GCD of the forms
   present; recompute per world if you allow form subsets).
2. A cell's real top surface is `cell.y + yoff + height_eighths(form)/8`.
   The real bottom is `cell.y + yoff`.
3. `yoff` never stacks: heights ≥ 1 roll into the integer cell
   coordinate (`y`), only the fractional remainder stays as `yoff`
   (§5.1 shows the roll).
4. Invalid `yoff` values are **refused loudly** at both the ops door and
   the save door — never silently clamped. The world JSON stores
   `yoff` per cell; old worlds without it read as `0` (byte-identical
   rendering).

### 4.2 The world JSON

```
blocks: { "x,y,z": { form, mat, ori, yoff?, tex? } }     # db.world.v1
invariant: form ∈ Core 12; yoff ∈ grid multiples, 0 ≤ yoff < 1
```

---

## 5. Placement: the four rules that produce flush stacks

`worldFlushPlace(target)` is the studio's entire placement law, in four
rules. Port them in order; the first that matches wins.

### 5.1 Rule A — ON TOP of a block: land on its real surface

Clicking a block's **top face** places the new block at:

```
top      = y + yoff_neighbour + height_eighths(form_neighbour)/8
new.y    = floor(top)          # the integer cell
new.yoff = snapToGrid(top - floor(top))   # the fractional remainder
```

A cube on a slab: top = 0 + 0 + 4/8 = 0.5 → y unchanged, `yoff = 0.5` —
the cube sits **flush on the slab**, not hovering a half-air above it.
A cube on a slab on a plate: top = 6/8 → `yoff = 0.75`. Any stack
permutation lands on a grid multiple by §3, so this is always exact.

### 5.2 Rule B — SIDE of a block: inherit the neighbour's lift

Clicking a **side face** places beside the neighbour and **inherits its
`yoff`** (`yoff_new = yoff_neighbour`), so a row raised on slabs stays
raised flush instead of dropping to the floor and leaving a gap under
the new block.

### 5.3 Rule C — ON TOP of a placed ASSET: the ray height is the surface

Placing a block on a placed library model: the ray's **exact hit height**
IS the surface. `y = floor(hitY)`, `yoff = snapToGrid(hitY - floor(hitY))`
— the block lands flush on the model's real top (a shoulder, a rim),
not a whole cell above its bounding box.

### 5.4 Rule D — flat ground (no neighbour): `yoff = 0`

Ground plane, empty space: plain cell placement, `yoff = 0`.

### 5.5 Snapping, not solving

Note what the system does **not** do: no physics, no collision resolution,
no per-pair special cases. Every surface the player can click is already
a grid multiple (because all heights are whole eighths and `yoff` is
grid-multiples only), so **one snap** (`snapToGrid`) is the entire
computation. That is the point of the GCD law: snap-to-grid alone
guarantees flushness for every permutation, provably — every height is
`Σ (grid multiples)` which is itself a grid multiple.

---

## 6. The world ops language (AI/automation side)

World documents and the `world ops` JSON apply the same rules. The ops
door (`place`, `fill`, loops `for/while/if/let/repeat`, `asset`, `light.*`,
`sun`, `sfx`) accepts `yoff` on any placement op and:

- **validates** it (grid multiple, `0 ≤ yoff < 1`) — a bad value fails
  the whole paste loudly with the offending op named;
- **normalises** heights ≥ 1 by rolling them into `y` (Rule 3);
- `world.validate` re-checks the finished world (AABB overlaps, floating
  assets, out-of-bounds) before anything renders;
- the **world prompt teaches the contract** by quoting
  `stacking_contract_text()` (below) — so AI-generated worlds honour the
  grid without ever seeing the code.

### 6.1 The contract paragraph (what prompts quote)

> FLUSH STACKING — the stacking grid is the greatest common divisor of
> the shapes' heights: 2/8 of a block here. Any shape may sit on any
> other shape and on any raised position that is a multiple of 2/8: a
> cube on a slab tops out at 8+4=12 eighths, a slab on a plate at 6, a
> plate on a plate on a plate at 6 — all flush. When placing beside (not
> on) a raised shape, use the SAME base height as the neighbour so the
> row stays flush instead of dropping to the floor. Block cells carry an
> optional yoff (a multiple of 2/8, 0 ≤ yoff < 1) that lifts the shape
> inside its cell; the world builder and the ops both honour it.

---

## 7. Rendering and collision: what an engine must implement

1. **Geometry offset.** A cell's form mesh is drawn at
   `worldY = y + yoff`; the cell's integer coordinate stays the storage
   key (never re-bake fractional coordinates into keys —
   `"x,y,z"` with a `yoff` field, exactly like `db.world.v1`).
2. **Collision.** Treat the cell as the form's **real** solid:
   `top = y + yoff + h/8`, sides from `y + yoff`. A slab at `yoff=0.5`
   is a waist-height step, not a full cube.
3. **Neighbour culling.** Only cull faces between two cells when their
   real surfaces coincide (both cube, both same `yoff`) — mixed forms
   must keep their seam faces or you can see through the world.
4. **Placement UI.** Your block-picker should run Rules A–D on the ray
   hit (§5) — including the asset-top rule — or players will reproduce
   the gap bug by hand.
5. **Persistence.** Round-trip `yoff` exactly; never serialize
   `y + yoff` as a float cell key (drift), never drop it (the gap
   returns).

---

## 8. Test vectors (assert these in your port)

| Stack (bottom → top) | Surface (eighths) | New block lands at |
|---|---|---|
| plate | 2 | `yoff = 0.25` |
| plate + plate | 4 | `yoff = 0.5` |
| slab | 4 | `yoff = 0.5` |
| slab + plate | 6 | `yoff = 0.75` |
| cube + slab | 12 | `y + 1`, `yoff = 0.5` |
| slab + cube + slab | 16 | `y + 2`, `yoff = 0` |
| cube + slab + plate | 14 | `y + 1`, `yoff = 0.75` |
| plate × 3 | 6 | `yoff = 0.75` |
| beside any raised row | — | inherits `yoff` (Rule B) |
| on a model shoulder at hitY = 12.37 | — | `y = 12`, `yoff = 0.25` (snapped) |

Property test, the GCD proof as code:

```java
// every reachable surface is a grid multiple, for every permutation
Set<Integer> reachable = new HashSet<>(Set.of(0));   // the ground
boolean changed = true;
while (changed) {
    changed = false;
    for (int h : HEIGHT_EIGHTHS.values())
        for (int s : Set.copyOf(reachable))
            if (reachable.add(s + h)) changed = true;
}
int grid = stackingGridEighths(HEIGHT_EIGHTHS.values());
for (int s : reachable) assert s % grid == 0;
```

---

## 9. Where each piece lives (source of truth)

| Piece | File |
|---|---|
| Heights table, GCD, contract text | `studio/blockshape.py` (`FORM_HEIGHTS_EIGHTHS`, `gcd_eighths`, `stacking_grid_eighths`, `stacking_contract_text`) |
| Client grid + snap + `worldFlushPlace` (Rules A–D) | `ui/js/63-world-builder.js` (`WORLD_FORM_HEIGHT`, `STACK_EIGHTHS`, `snapEighths`, `worldFlushPlace`) |
| World ops validation (`yoff`, loops, budgets) | `structurebridge.py` + `checks/self_check_world.py` |
| World JSON schema (`db.world.v1`) | `JSON_FORMATS.md` §8 |
| Server `place` op honouring `yoff` | `studio/http_api.py` (world apply) |
| The spec's sibling: models & animation | `COMPILATION_SYSTEM_SPEC.md` |
