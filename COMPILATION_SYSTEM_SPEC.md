# COMPILATION SYSTEM SPEC — models & animations, from DSL to your Java engine

> **What this is.** The complete, implementation-grade specification of how
> STRATA DesignBridge Studio compiles model assets (voxel rigs with
> keyframe animation) — the same pipeline, formats and math a Java
> Minecraft-like game engine needs in order to compile and play the
> studio's assets itself. Follow this document and your engine's results
> are bit-for-bit the studio's results.
>
> Build 2026.12.5-3. The authoritative format contract lives in
> `JSON_FORMATS.md` (§2 units, §8 schema, §1 lint); the stacking rules for
> world blocks live in `STACKING_GRID_SPEC.md`. This file is the compiler
> walkthrough: input language → intermediate document → validated JSON →
> runtime math.

---

## 0. The pipeline in one paragraph

The AI (or a human) writes a small **declarative text document** — the DSL,
never geometry. `designbridge.py` parses it (`parse_model`), validates it
(lint R1–R10, section 7), builds a `ModelDoc` (bones → boxes, clips → keys,
sockets, events, fx, sfx), and exports interchangeable files:
`<name>.boxmodel.json` (the engine JSON), `.glb` / `.obj` (meshes),
`.stl`/`.svg` (props), a `.cues.json` event sheet, and a plain-text compile
**report** that is the AI's eyes. The studio UI renders the same document
live with identical math. Your Java engine compiles the **boxmodel JSON**
— that is the contract below.

```
DSL text ──parse──▶ ModelDoc ──validate──▶ designbridge.boxmodel.v1 JSON
                                                │
                        ┌───────────────────────┼─────────────────┐
                        ▼                       ▼                 ▼
                  .glb / .obj mesh        .cues.json         compile report
```

---

## 1. Units, coordinates, and the one scale rule

| Rule | Value |
|---|---|
| Unit | 1 **vox** (voxel). `16 vox = 1 metre` (`voxPerMetre: 16`). |
| Axes | **X** east, **Y up**, **Z** south (right-handed, Y-up). |
| Angles | **degrees** in the DSL and in the JSON (`rot: [x, y, z]`); engines convert with `Math.toRadians`. |
| Time | **seconds** (float). `t=0.35` is 350 ms. |
| Scale | **the file carries no scale.** Every export declares `units: "vox"` + `voxPerMetre: 16`; the one display scale lives wherever the machine registers the model, never in the file (JSON_FORMATS §2 — three overlapping scale sources was a real bug class). |

A voxel model of a mob is typically 16–32 vox tall (1–2 m). A world block
cell is exactly 1 m = 16 vox.

---

## 2. The DSL (the input language)

One document = one model. First keyword names the model. Indentation is
cosmetic but conventional (2 spaces); `#` starts a comment.

```text
model stalker_mob
  bone body            pivot=(0,8,0)
    box from=(-4,0,-3) to=(4,10,3) color=#3a4a3f
    box from=(-2,10,-2) to=(2,14,2) color=#4a5a4f
  bone arm_r           pivot=(4,10,0) parent=body
    box from=(4,8,-1) to=(7,16,1) color=#3a4a3f
  bone arm_l           pivot=(-4,10,0) parent=body
    box from=(-7,8,-1) to=(-4,16,1) color=#3a4a3f

  animation "idle" loop=true fps=12
    key body  t=0    pos=(0,0,0)
    key body  t=1.0  pos=(0,0.6,0)  ease=in_out
    key body  t=2.0  pos=(0,0,0)

  animation "lunge_attack" loop=false
    key arm_r t=0     rot=(0,0,0)
    key arm_r t=0.25  rot=(150,0,0) ease=out_back
    key arm_r t=0.9   rot=(0,0,0)

  socket fist_r bone=arm_r offset=(0,-12,0)

  # the event below fires fx=hit_spark and sfx=sfx_impact by name, so both
  # must be defined in this document - a reference without a definition is
  # a compile error, never a silent no-op (copy this pattern):
  fx hit_spark spark count=22 speed=70 spread=25 color=#ffd34d color2=#ff7a1a
  sfx sfx_impact thump dur=0.16 gain=0.8 noise=0.12

  animation "lunge_attack"        # re-opening a clip appends keys
    event hit "impact" t=0.25 socket=fist_r fx=hit_spark sfx="sfx_impact"
```

### 2.1 Statement reference (model track)

| Statement | Form | Meaning |
|---|---|---|
| `model` | `model <name>` | names the document; one per doc |
| `bone` | `bone <name> pivot=(x,y,z) [parent=<bone>]` | a transform node; `parent` builds the hierarchy (default `""` = root) |
| `box` | `box from=(x,y,z) to=(x,y,z) color=#hex [array n= dx= dy= dz=]` | an axis-aligned cube in **bone-local vox**; `from`/`to` are normalized (min/max taken) |
| primitives | `cyl/tube/sphere/cone/pyramid/wedge/hexagon/ngon/prism/dome at=(x,y,z) <r=/n=/…> [spin=deg] [tilt=deg] [array n= dx=dy=dz=] color=#hex` | real geometric primitives in the same grammar, each emitted as triangles attached to the current bone |
| `animation` | `animation "<name>" [loop=true\|false] [fps=N] [dur=s] [mirror=…] [close=…]` | opens a clip; re-opening appends |
| `key` | `key <bone> t=<sec> [rot=(deg)] [pos=(vox)] [scale=(mul)] [ease=<name>] [color=#hex] [visible=true\|false]` | one keyframe; only the channels written are animated |
| `shake` | `shake <bone> amp=<vox> freq=<hz>` | procedural jitter on a bone inside a clip |
| `socket` | `socket <name> bone=<bone> offset=(x,y,z)` | a named tip point on a bone (where events spawn) |
| `event` | `event <type> "<name>" t=<sec> [bone=\|socket=] [fx=<name>] [sfx="<cue>"] [dmg=…] …` | a gameplay/audio/feel moment on the timeline; `socket=` resolves to the socket's bone + offset |
| `fx` | `fx <name> kind=<kind> …` | a particle/graphic definition events reference |
| `sfx` | `sfx <cue> <synth statement>` | a sound cue (a designbridge SFX track or an in-model cue) |
| `mirror` | `mirror x` on a bone | mirrored copy of the bone across the X axis |

Event types include `hit`, `spawn`, `step`, `sfx`, `fx`, `camera`… — a
closed vocabulary the compiler enforces with did-you-mean suggestions.

### 2.2 What the compiler tolerates (parse_model)

- Content between `<<<DESIGN … >>>` sentinels is extracted; markdown code
  fences are stripped. (AI answers arrive fenced.)
- Unknown keywords / unknown bones in keys, sockets and events produce
  **error rows with a did-you-mean** (e.g. `rotor_wheel` → `did you mean
  'rotor'?`), not silent drops.
- Zero-thickness boxes, duplicate bone/socket names, boxes outside any
  bone: all refused loudly.

---

## 3. The engine contract: `designbridge.boxmodel.v1`

The JSON your Java engine reads. Full schema (JSON_FORMATS §8, restated):

```json
{
  "name": "stalker_mob",
  "format": "designbridge.boxmodel.v1",
  "units": "vox",
  "voxPerMetre": 16,
  "bones": [
    { "name": "body", "parent": null, "pivot": [0, 8, 0],
      "cubes": [
        { "origin": [-4, 0, -3], "size": [8, 10, 6], "color": "#3a4a3f" }
      ] },
    { "name": "arm_r", "parent": "body", "pivot": [4, 10, 0],
      "cubes": [ { "origin": [4, 8, -1], "size": [3, 8, 2], "color": "#3a4a3f" } ] }
  ],
  "sockets": [
    { "name": "fist_r", "bone": "arm_r", "offset": [0, -12, 0] }
  ],
  "animations": {
    "idle": {
      "loop": true, "fps": 12,
      "keys": [
        { "t": 0.0, "bone": "body", "pos": [0, 0, 0] },
        { "t": 1.0, "bone": "body", "pos": [0, 0.6, 0], "ease": "in_out" },
        { "t": 2.0, "bone": "body", "pos": [0, 0, 0] }
      ]
    },
    "lunge_attack": {
      "loop": false,
      "keys": [
        { "t": 0.0,  "bone": "arm_r", "rot": [0, 0, 0] },
        { "t": 0.25, "bone": "arm_r", "rot": [150, 0, 0], "ease": "out_back" },
        { "t": 0.9,  "bone": "arm_r", "rot": [0, 0, 0] }
      ],
      "events": [
        { "type": "hit", "name": "impact", "t": 0.25, "socket": "fist_r",
          "fx": "hit_spark", "sfx": "sfx_impact", "dmg": 12 }
      ]
    }
  },
  "fx": { "hit_spark": { "kind": "spark", "color": "#ffd34d", "count": 16 } }
}
```

Field-by-field:

| Path | Type | Notes |
|---|---|---|
| `bones[].name` | string | unique; keys reference it (R1) |
| `bones[].parent` | string \| null | must be another bone's name or null; **no cycles** (R4/R5) |
| `bones[].pivot` | [3] float | the bone's local transform origin, in vox |
| `bones[].cubes[].origin` | [3] float | min corner, **bone-local** vox |
| `bones[].cubes[].size` | [3] float | extent; the box spans `origin … origin+size` |
| `bones[].cubes[].color` | "#rrggbb" | per-cube colour; the engine may tint per event |
| `animations.<name>.loop` | bool | wrap or hold last frame |
| `animations.<name>.fps` | float? | **stepped playback** (usually 12) — see §5.4 |
| `animations.<name>.keys[]` | list | `{t, bone, rot?, pos?, scale?, ease?, color?, visible?}` — absent channels are un-animated |
| `animations.<name>.events[]` | list | `{t, type, name, bone?/socket?, fx?, sfx?, …params}` |
| `sockets[].bone` + `offset` | | world position = bone world matrix · (offset) |
| `units` + `voxPerMetre` | | always present; the file carries **no scale** |

Invariants (enforced by the lint, expected by the engine):

- **R1** every key's `bone` ∈ `bones[].name`.
- **R2** every socket's `bone` ∈ `bones[].name`.
- **R4/R5** parents exist and the hierarchy is a forest (no cycles).
- **R6** keys' `t` are non-decreasing per bone (sort before sampling).

---

## 4. Geometry: bones → mesh

1. **Bone hierarchy.** Each bone is a transform node:
   `localMatrix = T(pivot) · (animation pose) · T(-pivot)` — the pivot is
   the joint; boxes hang from the bone. A child bone composes:
   `world = parentWorld · localMatrix`.
2. **Cubes.** Each cube is 12 triangles (6 faces, CCW from outside). The
   studio's face table (winding matters for culling):
   - east/west: normals ±X; up/down: ±Y; south/north: ±Z.
3. **Primitives.** `cyl/sphere/cone/…` are baked to triangles at compile
   time and ride the bone like cubes do; the JSON keeps cubes only —
   primitives are already triangulated into the mesh exports (`.glb`/`.obj`)
   and the viewport payload, and in the boxmodel JSON they appear as their
   `box` bounding representation plus `prim` triangle lists where emitted.
4. **Rest pose.** All keys absent → identity. A bone the active clip never
   mentions stays at rest (the sampler resets to rest each frame, §5.3).

### Java sketch

```java
record Cube(float[] origin, float[] size, int color) { }
final class Bone {
    String name; Bone parent; float[] pivot; List<Cube> cubes;
    // runtime:
    float[] rotDeg = {0,0,0}, pos = {0,0,0}, scale = {1,1,1};
    Matrix4f local = new Matrix4f(), world = new Matrix4f();
}
```

`world` is recomposed top-down each frame after the sampler writes
`rot/pos/scale` into every bone (§5.3). Mesh vertices are generated once:
`for each cube → 12 triangles` in bone-local space, then transformed by
`bone.world` on the GPU or baked per frame.

---

## 5. Animation: the exact runtime math

This is the part to port **verbatim** — the studio's renderer
(`ui/js/05-stage-core.js`) and the world/scene ticks all run this exact
algorithm, and the GLB exporter bakes eased segments into dense linear
keys with the same formulas, so results agree across every consumer.

### 5.1 The clock

```
animTime += dt * speed          // dt = frame delta seconds, clamped
if (animTime > duration)
    animTime = (clip.loop == false) ? duration : 0    // loop=false HOLDS the last frame
```

`duration` = max over: every key's `t`, every event's `t`, `dur=` if
declared.

### 5.2 Channels are independent, per bone

Group the clip's keys **by bone**, sort each group by `t`. Within a bone,
`rot`, `pos` and `scale` are sampled **independently** — a bone may have 3
rot keys and 2 pos keys; each channel straddles on its own key subset,
each span eased by **the ease of the key that starts the span**.

```java
static float[] sample(List<Key> keys, float t, String field) {
    List<Key> ks = keys.stream().filter(k -> k.has(field)).toList();
    if (ks.isEmpty()) return null;                       // channel not animated
    if (t <= ks.get(0).t)        return ks.get(0).get(field).clone();
    if (t >= ks.get(ks.size()-1).t) return ks.get(ks.size()-1).get(field).clone();
    for (int i = 0; i < ks.size() - 1; i++) {
        Key a = ks.get(i), b = ks.get(i+1);
        if (t >= a.t && t <= b.t) {
            float span = b.t - a.t;
            float f = span > 1e-6f ? (t - a.t) / span : 0f;
            f = EASE.getOrDefault(a.ease, LINEAR).apply(f);
            float[] out = new float[3];
            for (int j = 0; j < 3; j++)
                out[j] = a.get(field)[j] + (b.get(field)[j] - a.get(field)[j]) * f;
            return out;
        }
    }
    return ks.get(ks.size()-1).get(field).clone();
}
```

### 5.3 Applying the pose (every frame)

```java
for (Bone b : bones) {                  // 1. RESET TO REST — a bone the clip
    b.rotDeg = {0,0,0}; b.pos = {0,0,0}; b.scale = {1,1,1};  // never mentions must not
    b.visible = true;                   //    keep a pose from the last clip
}
if (clip != null) {
    float t = clip.fps != null                          // 2. STEPPED playback
        ? (float)(Math.floor(animTime * clip.fps + 1e-6) / clip.fps) : animTime;
    for ((boneName, keys) : clip.keysByBone()) {
        Bone b = bonesByName.get(boneName);
        float[] rot = sample(keys, t, "rot");
        float[] pos = sample(keys, t, "pos");
        float[] scl = sample(keys, t, "scale");
        if (rot != null) b.rotDeg = rot;                // DEGREES → radians when composing
        if (pos != null) b.pos = pos;                   // pos is an OFFSET from the rest position
        if (scl != null) b.scale = scl;                 // multiplier about the bone's pivot
        // VISUAL tracks are step-sampled (hold the last key at or before t):
        for (Key k : keys) if (k.t <= t + 1e-6) {
            if (k.color != null)   b.tint = k.color;     // colour flash holds until changed
            if (k.visible != null) b.visible = k.visible;
        }
    }
}
for (Bone b : bonesInOrder()) b.composeWorld();          // 3. top-down world matrices
```

`pos` composes as `restPos + pos` (the studio stores `userData.basePos` —
your engine stores the declared pivot/parked position and adds `pos`).
`scale` is a multiplier around the pivot, so squash-and-stretch carries
children with it.

### 5.4 Stepped playback (`fps`)

`fps=12` means **the pose snaps on 12ths of a second** (animating "on twos"
at game feel) while the clock, scrubber and events stay smooth:
`t_sample = floor(t · fps + ε) / fps`. Optional; absent = continuous.

### 5.5 The easing library (exact formulas, port verbatim)

`ease=` shapes **the segment the key starts**. The complete set — exactly
as `designbridge.py` (`EASES`) and the reference renderer
(`05-stage-core.js` `EASE`) define them, both consumers identical:

```java
linear      f -> f
smooth      f -> f*f*(3 - 2*f)
in          f -> f*f
out         f -> 1 - (1-f)*(1-f)
in_out      f -> (f < 0.5) ? 2*f*f : 1 - 2*(1-f)*(1-f)
in_back     f -> 2.70158*f*f*f - 1.70158*f*f          // anticipation
out_back    f -> 1 + 2.70158*(f-1)^3 + 1.70158*(f-1)^2 // settle
in_out_back f -> { c = 1.70158 * 1.525; g = f * 2;
                   g < 1 ? (g*g*((c+1)*g - c))/2
                         : ((g-2)*(g-2)*((c+1)*(g-2) + c))/2 + 1; }
out_elastic f -> f<=0 ? 0 : f>=1 ? 1
                   : pow(2, -10*f) * sin((f*10 - 0.75) * (2*PI/3)) + 1
in_elastic  f -> f<=0 ? 0 : f>=1 ? 1
                   : -pow(2, 10*f - 10) * sin((f*10 - 0.75) * (2*PI/3))
step        f -> f < 1 ? 0 : 1                          // hold then snap
bounce      f -> { n1=7.5625, d1=2.75;
                   f < 1/d1   ? n1*f*f
                   : f < 2/d1   ? (f-=1.5/d1,  n1*f*f + 0.75)
                   : f < 2.5/d1 ? (f-=2.25/d1, n1*f*f + 0.9375)
                   :              (f-=2.625/d1, n1*f*f + 0.984375); }
```

An unknown ease falls back to **linear** (never an exception). When
exporting GLB, eased spans are baked into dense LINEAR keys (the only
interpolation every glTF consumer reliably honours) so linear-only
engines still match the viewport frame for frame.

### 5.6 Events, sockets, fx, sfx

- **Events** fire when the playhead crosses their `t` — **once per
  crossing**, including across a loop wrap (the tail then the head, so a
  looping clip never eats an event). Each carries free params (`dmg`,
  `hitstop`, `fx`, `sfx`…) your gameplay/audio hooks read by name.
- **Sockets**: `world = boneWorldMatrix · translate(offset)`; spawn fx /
  hits at the socket, not the pivot.
- **fx** definitions (`kind`, params) and **sfx** cues are data; the
  engine dispatches `type`/`kind` to its own particle/audio systems. The
  studio exports the event schedule as `designbridge.cues.v1`
  (name, loop, duration, events) for exactly this hand-off.

---

## 6. World blocks and assets (how models land in the world)

World documents (`structurebridge.py` / world builder) compile to
`db.world.v1`: 1-metre cells with one of the **Core 12 forms** (cube,
slab_half, plate_quarter, stair, slope_45, slope_corner, chamfer_edge,
column, girder, corbel_arch, channel_trough, trim_edge), materials,
lighting zones/scenarios, and **placed assets** referencing compiled
models by id — each with `at`, `rotY`, `scale`, `anim`, `animSpeed`. The
gap-free stacking math that lets mixed forms sit flush (including the
`yoff` 1/8-block lift) is specified in **`STACKING_GRID_SPEC.md`** —
implement `yoff` exactly as that file states or stacks will show gaps.

---

## 7. Validation: implement the lint as your import check

Reject at import with did-you-means (the list from `studio/boxmodel_lint.py`,
JSON_FORMATS §1):

| Rule | Level | Kills |
|---|---|---|
| R1 | error | key targeting a bone that isn't declared |
| R2 | error | socket on an unknown bone |
| R3 | warn | cube on an unknown bone (renders at origin / vanishes) |
| R4 | error | missing or self parent |
| R5 | error | parent cycle |
| R6 | warn | keys out of `t` order (snapping motion) |
| R7 | warn | clip with no keys |
| R8 | warn | missing `units` declaration |
| R9 | warn | overlapping scale sources |
| R10 | info | freeform clip name (idle_/run_/attack_ convention is `verb_noun`) |

Clip naming convention: `idle`, `walk`, `run`, `attack`, `attack_2`,
`hit_react`, `death` — verbs first, suffix disambiguates.

---

## 8. A minimal Java engine checklist

1. **Parse** `designbridge.boxmodel.v1` (Jackson/Gson). Verify `format`,
   `units == "vox"`, `voxPerMetre == 16`.
2. **Build the skeleton**: `Map<String, Bone>`; link parents; **detect
   cycles (R5) and orphans (R4) at load.**
3. **Mesh per bone**: 12 triangles per cube (face table §4), one draw
   batch per material/colour; static VBos, per-bone transform on top.
4. **ClipPlayer**: fields `clip`, `time`, `speed`; `advance(dt)` per §5.1;
   `pose()` per §5.2–5.3 (reset-to-rest, per-bone/per-channel sampling,
   eased spans, degrees→radians, `basePos + pos`, scale about pivot).
5. **Event pump**: sorted event list, fire on crossing, handle loop wrap
   tail+head (§5.6).
6. **Sockets**: `bone.world · offset` for fx/hit spawn points.
7. **Stepped playback**: honour `fps` (§5.4) for the voxel/Minecraft feel.
8. **Unit tests to match the studio bit-for-bit**:
   - `sample()` at key times and mid-span for each ease (formulas §5.5);
   - `fps=12` step boundaries;
   - loop=false holds the final frame;
   - a `rot` + `pos` mixed-channel clip with unequal key counts;
   - event-once-per-crossing incl. wrap.

---

## 9. Source-of-truth pointers

| Topic | File |
|---|---|
| DSL parser / primitives / GLB export | `designbridge.py` (`parse_model`, `export_strata_json`, easing at `_ease_*`) |
| Runtime sampler (reference impl) | `ui/js/05-stage-core.js` (`sampleBone`, `poseBones`, `EASE`) |
| Scene/world per-asset clip tick | `ui/js/78-scene-timeline.js` (`sceneTLClip`), `ui/js/63-world-builder.js` (worldTick) |
| Lint | `studio/boxmodel_lint.py` + `JSON_FORMATS.md` §1 |
| Schemas + naming | `JSON_FORMATS.md` §2–§8 |
| Block stacking / `yoff` | `STACKING_GRID_SPEC.md` |
| Props (profile solids), flora, structures | `designbridge.py` prop track, `florabridge.py`, `structurebridge.py` |
