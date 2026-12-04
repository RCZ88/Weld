# JSON FORMATS — the honest contract, and the lint that enforces it

This document is the studio's answer to the implementers' critique of the
JSON formats (5.1 boxmodels, 5.2 machines.json, 5.3 blocks.json, 5.4 naming
drift). Every recommendation is marked ADOPTED (it is in the studio and in
this build), SPECIFIED (the rule is written here for the game-side
`dbcheck.py` to implement verbatim), or DEFERRED (decided, with the reason
and where it lives instead).

The one rule underneath everything: **a format that can fail silently will
fail silently.** Every rule below exists to make SOME silent failure
impossible.

---

## 1. The lint, once, shared (ADOPTED)

`studio/boxmodel_lint.py` is the boot-time validator the critique asked
for. It runs in the studio (the `/api/boxmodel/lint` endpoint and the plan
op `lint`), and the SAME rules are written below as a spec so the game's
own `dbcheck.py` can implement them without drift. Lint a document from
anywhere:

- plan step: `{"op": "lint", "json": "<the boxmodel JSON>"}`
- HTTP: `POST /api/boxmodel/lint {"json": "<the boxmodel JSON>"}`

| rule | level | what it kills |
|---|---|---|
| R1 | error | a clip key whose `bone` is not a declared bone — the `evaluatePose` returns-null bug |
| R2 | error | a socket on an unknown bone |
| R3 | warn  | a cuboid on an unknown bone (renders at the origin or vanishes) |
| R4 | error | a bone whose parent is missing or is itself — silent pose-inheritance break |
| R5 | error | a parent cycle — the pose walk never ends |
| R6 | warn  | clip key `t` values out of order — the motion snaps |
| R7 | warn  | a clip with no keys — a no-op the renderer skips past |
| R8 | warn  | no `units` declaration (see §2) |
| R9 | warn  | overlapping scale sources (see §2) |
| R10 | info | freeform clip name (see §3) |

Every R1–R3 error carries a **did-you-mean** — the rotor_wheel/rotor class
of bug dies the moment the message names its own fix. Verified live: the
critique's own example (`rotor_wheel` vs `rotor`) lints to

```
R1 error clip spin - key at t=0.4 targets unknown bone 'rotor_wheel'
   - evaluatePose returns null and the track is dropped - did you mean 'rotor'?
```

`checks/verify_v28.py` section 5 drives this end to end.

## 2. Units, declared once (ADOPTED + SPECIFIED)

The critique: "pivots are in voxels, cuboid from/to are voxel units, some
models carry a scale root, the renderer applies visualScale from
machines.json on top, and renderScale() on top of that. Three overlapping
scale sources."

**ADOPTED in this build** — every document the studio exports now declares
its own units and carries NO scale of its own:

- `*.boxmodel.json`: `"units": "vox", "voxPerMetre": 16` at the top level.
  The file's numbers are voxels and nothing else. No `scale`, no `scaleRoot`.
- `*_sfx/sfx.json`: `"units": "seconds", "sampleRate": 44100` plus the cue
  manifest.
- The world document (`db.world.v1`): coordinates are block cells, stated
  in its own format line.

**SPECIFIED for the game repo** — the same rule for the files the studio
does not write:

1. One `units: "vox"` declaration per file, top level. The loader refuses
   an undeclared file (that is R8 moving from warn to error once every
   file carries the line).
2. `displayScale` exists in exactly ONE place: the machine's registration
   (`machines.json`). The model file never carries a scale. `visualScale`
   and `renderScale` are retired: same number, one owner. R9 lints for
   any file that still carries more than one scale source.

## 3. Clip naming: the idle_/run_ convention (ADOPTED + SPECIFIED)

The critique: "clip naming is freeform… a convention (idle_* for
unpowered, run_* for powered) would let the engine pick the right clip
with zero hardcoded ids."

**ADOPTED in this build**: the studio's sfx grammar prompt and the
timeline prompt both teach prefix conventions (`ui_*`, `hit_*`, `loop_*`,
`run_*`, `idle_*`), and the lint reports a freeform name as INFO (R10) —
present, never blocking. The studio's animation-lock machinery already
names clips per folder, so the convention spreads with the locks.

**SPECIFIED for the game repo**: the renderer's fallback preference order
is `run_*` (powered) / `idle_*` (unpowered) / any looping clip
(`firstLoopingClip` already does this) / any clip / nothing. Renaming
later is zero-risk: the fallback chain only ever broadens.

## 4. Explicit fields over implicit chains (SPECIFIED for machines.json)

The critique: "machine key must equal the blocks.json key must equal the
boxmodels filename must equal the bone names in clips. Rename one and
three things break silently."

The loader should prefer explicit optional fields when present, and only
fall back to the implicit chain when they are absent:

```json
"waterwheel_generator": {
  "blockId": 150,
  "model": "waterwheel_generator",
  "animPowered": "run_wheel",
  "animIdle": "idle_stop",
  "recipes": { ... },
  "power": { ... }
}
```

That single change removes the whole class of "machine renders at wrong
size / wrong clip" bugs: an explicit field can be linted (unknown blockId
= error, unknown model file = error, unknown clip = R1 against the named
file), while an implicit chain cannot be checked at all. The studio's own
exports already work this way (the manifest names its files; nothing is
inferred).

## 5. blocks.json: the paint-recipe dictionary (SPECIFIED)

The critique: "textures entries are paint recipes, not image paths… 40+
recipe kinds… adding a recipe kind that doesn't exist = silent default."

The recipes ARE the format (225 blocks in 149 KB is the point). What was
missing is the DICTIONARY. Generate it from the painter source:

```
docs/paint-recipes.md   <- generated from Atlas.java, do not hand-edit
  speckle   color= base= amount= seed=     pitted stone, rust
  layers    colors= bands=                   sediment, bark
  log_side  bark= heart=                    tree trunks
  machine_glow base= glow= pulse=            powered blocks
  hazard    base= stripe= width=            warning stripes
  ...one line per recipe: fields, ranges, what it reads like
```

and make the loader warn on an unknown recipe kind (the same
did-you-mean list the lint uses). "The assets aren't there" stops being
misleading the moment the 40 words are written down.

## 6. The naming-drift table (ADOPTED as documentation)

The critique's table, kept as the canonical reference. The rule for the
game console and the studio's world/plan ops: **the canonical id is the
one in the registry file; everything else is an alias, and unknown names
get a did-you-mean** (the world `asset` op and the `find` plan op already
suggest; the lint does it for bones).

| thing | canonical | aliases / drift |
|---|---|---|
| boss (console/JSON) | `ophir` | `ophir_abyssal_leviathan` (boxmodel file); enum `OPHIR_LEVIATHAN` |
| boss | `solis_zero` | boxmodel file `solis_zero_broken_relay.json` |
| boss | `bramble_sentinel` | no own model — renders with `moss_stalker` |
| boss | `husk_king` | no JSON model — coded boxes in MobRenderer |
| waterwheel | `waterwheel_gen` (137) | `waterwheel_generator` (150) — two blocks, both real |
| grid lamp | `grid_lamp` (190) | `grid_lamp_off` (199) — the renderer swaps 190→199 |

## 7. Textures on entity boxes (DEFERRED, decided)

The critique is right that per-cuboid UV is a renderer feature, not a
data change. It is scheduled on the ASSET TRACK (the studio's texture
authoring + export pipeline), not this fix pass. The boxmodel format
already reserves `"tex"` on a cuboid as OPTIONAL — when the renderer
lands, the data shape is `{"tex": "<atlas name>", "uv": [u0,v0,u1,v1]}`
and files without it render exactly as today.

## 8. The schema (SPECIFIED — the "60-line JSON schema" made concrete)

The studio's own formats, as compact schemas a `dbcheck.py` pass can be
written from directly:

```
designbridge.boxmodel.v1
  units: "vox"  voxPerMetre: 16
  bones:  [{ name, parent?, pivot:[3], cubes: [{origin:[3], size:[3], color}] }]
  sockets?: [{ name, bone, offset:[3] }]
  animations?: { name: { loop, keys: [{t, bone, rot?:[3], pos?:[3], scale?:[3], ease?}] } }
  invariants: every animation key's bone ∈ bones[].name (R1)
              every bone's parent ∈ bones[].name or "" (R4)
              keys sorted by t (R6)

db.world.v1
  size:[3]  sun:{az,el,sky,exposure}
  lighting?: { zones:[{name, at:[3], radius, color, intensity, anim, speed}],
               scenarios:{name:{sun, zones[]}}, active?: name }
  materials:{name: "#hex"}  tex?:{material: texture}
  blocks:{"x,y,z": {form, mat, ori, yoff?, tex?}}   # yoff: the half-cell lift
  assets:[{asset, at:[3], rotY, scale, anim?, animSpeed?}]
  groups:{name:{box:[6]}}  anims:{name:{kind, amp, speed}}
  invariants: form ∈ Core 12; yoff ∈ {0,.25,.5,.75}; scenario active ⇒ defined

db.scene.timeline.v1
  scene: name  duration: s  loop: bool
  steps: [{t, actor?, do: spawn|hide|move|rotY|scale|clip|fx|sfx|camera|note, ...}]
  invariants: every actor ∈ the scene's roles (refused loudly at save)
              t ≥ 0, sorted; move needs to=[3] + dur + ease

strata.plan.v2 (the op names, for the plan linter)
  stage ask_human relay prompt role restyle note open | scope folder create
  compile slotmap texture_intent animate move_folder anim_lock rename move
  copy track blockshape find query inspect validate snapshot errors size lint
  resize world cleanup delete settings style_lock
```
