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
  resize world world.validate cleanup delete settings style_lock context
```

## 8b. The context package (ADOPTED 2026.12.6-4)

`strata.context.v1` — the studio assembles its own answer for a task from
the LIVE library, so the relay's first message is never hand-gathered or
stale. One builder, three doors: a plan op (`{"op":"context",...}`), a
POST endpoint (`/api/context`, the AI LOOP screen's COPY button) and the
`audit:true` flag (the read-only audit plan). Read-only everywhere:

```json
{
  "format": "strata.context.v1",
  "stage": "entry | task | asset",
  "studio":  {"build": "…", "protocol": "strata.plan.v2",
               "workspace": {"assets": 9, "folders": 5, "textures": 1}},
  "task":    {"goal": "reorganise the mobs folder", "scope": {"kind": "folder", …}},
  "rules":   {"geometryPolicy": {"rule": "strata.geometry.v1", "mode": "boxes", …},
               "classification": [ {"content": "…", "track": "model", …} ],
               "safety": ["read before write", "move-only proposals first", …]},
  "library": {"matchingAssets": […], "matchingTotal": 9, "folders": […],
               "textures": […]},
  "scope":   {"styleLock": {…}, "animLock": {…}, "modelGeometry": {…},
               "exportFormats": {…}},
  "assets":  [ {"name": "…", "source": "<head revision, verbatim>",
                 "bounds": "…", "clips": […], "status": "PASS"} ],
  "howToUse": ["…"]
}
```

Staged retrieval: `entry` carries identity + policy + every op only;
`task` (default) adds the scope's matching assets, folders, textures and
resolved locks with provenance; `asset` adds the named assets' exact
sources, bounds, clips and slots. Capped honestly (40 assets, 120
textures, 8 deep sources) with the cap said out loud — more is paged
through the `query` op.

## 9. The world ops compile report (ADOPTED 2026.12.4-9)

`POST /api/world/apply` — preview (`apply: false`) and apply — both answer
with `compileReport`, the numbers the preview card renders:

```json
"compileReport": {
  "rawOps": 4,               // ops written in the pasted JSON
  "expandedOps": 13,         // after for/while/if/repeat expansion
  "blocksAdded": 451,        // cells written (place + fill)
  "blocksRemoved": 0,        // cells erased
  "netBlockDelta": 451,
  "uniqueBlockTypes": 2,     // distinct (form, mat) pairs
  "blockBreakdown": [        // sorted by count; top 40 + a rollup row
    {"block": "grass", "form": "cube", "count": 441},
    {"block": "planks", "form": "cube", "count": 10}
  ],
  "assetsPlaced": 0,         // asset op placements this paste
  "assetCap": 250,           // the budget in force (doc may raise it)
  "assetBreakdown": [{"asset": "watchtower", "count": 3}],
  "worldBlocksAfter": 451,
  "bounds": {"min": [5,0,5], "max": [25,1,25], "size": [21,2,21]},
  "warnings": []              // >10000-block caution, near-budget, near-ceiling
}
```

The same numbers drive the UI's confirmation gate: over 10,000 blocks or
the asset budget, APPLY stays locked until the explicit checkbox.

## 10. Strict asset resolution + the budget (ADOPTED 2026.12.4-9)

An `asset`/`unasset` op resolves an exact project id, an exact name
(case-insensitive), or an explicit user alias (project meta `"aliases"`).
Anything else raises a FATAL `WorldAssetError` — the whole paste is
rejected, nothing written, with did-you-mean names in the message; an
ambiguous name lists every candidate with its folder. One document places
at most 250 assets unless it declares `"assetCap": N` at the top; loop
expansion counts asset ops as it emits them and dies at the budget.

## 11. Task groups (ADOPTED 2026.12.4-9)

`strata.plan.v2` may carry `taskGroupId` + `taskTitle`; the runner also
accepts them in the `/api/runbook/apply` body (a relay continuation
inherits the running task's group when the plan carries none). Both land
on `automation_log.task_group_id` / `task_title`, and the history groups
every round of one goal into a single collapsible folder.

## 12. Full lighting scenarios + markerSize (ADOPTED 2026.12.4-9)

A light zone carries `markerSize` (0.5..10, default 1.75) — the 3D
marker's visual size, separate from `intensity` (brightness) and `radius`
(reach). `light.zone` and `light.set` accept it, and a saved scenario is a
FULL snapshot:

```json
"battle_night": {
  "sun": {"az": 300, "el": 20, "sky": 0.6, "exposure": 1.2},
  "zones": [{"name": "forge_lamp", "at": [20,4,20], "radius": 10,
             "color": "#FFB56B", "intensity": 1.6, "anim": "flicker",
             "speed": 1.4, "markerSize": 1.75}],
  "assetAnims": {"<projectId>@[10.0, 0.0, 10.0]": {"anim": "idle", "animSpeed": 1}},
  "groupAnims": {"canopy": {"kind": "wind", "amp": 0.2, "speed": 1.2, "phase": 0.0}}
}
```

`world.scenario` is an alias of `light.scenario`.

## 13. world.validate (ADOPTED 2026.12.4-9)

Read-only, as an endpoint (`POST /api/world/validate` with `{"world":
"name"}`) and as a plan op (`{"op": "world.validate", "world": "name"}`):

```json
{"ok": true, "world": "camp",
 "boxes": [{"who": "asset watchtower at [10,0,10]", "kind": "asset",
            "min": [10,0,10], "max": [26,24,26]}],
 "issues": [{"kind": "overlap", "severity": "warn", "who": "asset A x asset B",
             "detail": "asset A intersects asset B - one of them needs moving"}],
 "counts": {"overlap": 1, "floating": 2, "outOfBounds": 0},
 "summary": "12 box(es) audited - 1 overlap, 2 floating"}
```

Issue kinds: `overlap`, `floating` (asset at y>0 with nothing under its
footprint), `outOfBounds` (AABB outside the canvas).

## 14. Multi-folder batch fix (ADOPTED 2026.12.4-9)

`POST /api/prompt/fixbatch` accepts `"folders": ["village", "mobs"]`
(the bare `"folder"` still works for one-folder rounds). The reply's
`broken[]` rows each carry their own `"folder"`, and the prompt names
every scoped folder.

## 15. The export format mapping (ADOPTED 2026.12.4-10)

"Which file does each TYPE of asset become when exported?" is a scoped
setting: one JSON object, `{track: format}`, layered like every other
scoped setting (folder beats project beats global, per track).

### The setting

`scope_settings` key `export_formats`:

```json
{"model": "json", "texture": "jpg", "structure": "json"}
```

- The six real tracks: `model`, `prop`, `texture`, `structure`, `flora`,
  `sfx`. Any other key is dropped by the cleaner, never saved.
- `"jpeg"` folds to `"jpg"` on the way in.
- Each track only accepts formats it can honestly export
  (`EXPORT_TRACK_FORMATS` in `studio/storage/scopes.py`):
  - `model`/`prop`: json, glb, obj, stl, dsl, zip, png, jpg, report
    (jpg added for prop since -10: any renderable kind may map to jpg)
  - `texture`: png, jpg, dsl, zip, report
  - `structure`/`flora`: json, glb, obj, stl, dsl, zip, png, report
  - `sfx`: wav, zip, dsl, report
- An impossible pair (`texture: "glb"`) is dropped; if NOTHING valid
  remains, the row is CLEARED (the scope inherits again) rather than
  saved empty.
- BUILT-IN DEFAULTS (what a scope that sets nothing exports):
  `model/structure/flora → json`, `prop → glb` (mesh interchange),
  `texture → png`, `sfx → wav`.

### Layering

Per track, innermost scope wins: a folder that says "textures leave here
as .jpg" does not restate what models become — tracks a scope does not
set fall through to the broader scopes, then to the defaults.
`resolved_export_formats(project_id)` is the merged map an asset
exports with; `/api/scopes` (with a `projectId`) returns it as
`exportFormats`.

### The doors

- `POST /api/scopes/set {scope, key: "export_formats", value}` — the
  SETTINGS page and the `scope` plan op (level global/project/folder).
- `GET /api/export/<pid>/<cid>/mapped` — one revision in the format its
  track resolves to. `jpg` converts the real render through Pillow
  (an honest error names the missing package and the PNG fallback).
- `GET /api/export/bulk.zip?...&fmt=mapped` — each asset in the set
  exports in ITS OWN track's format (model .json + texture .jpg in one
  zip).
- The UI export menus list "Per export settings (mapping)" FIRST
  (asset right-click, selection batch, folder right-click, versions).

### Example

```json
{"op": "scope", "level": "folder", "path": "village",
 "key": "export_formats", "value": {"model": "obj", "texture": "jpg"}}
```

A `model` in `village/` now exports as `.obj`, a `texture` there as a
real `.jpg`, and the prop default (`.glb`) is untouched.

## 16. Light zone `size` + the export job routes (ADOPTED 2026.12.5-1)

A light zone carries `size` (0.25..8, default 1) — the lamp's PHYSICAL
size, deliberately different from `markerSize` (the 3D handle's visual
size), `radius` (reach) and `intensity` (power). `size` scales the bulb's
visible orb AND the light's actual distance and falloff: distance =
`radius * 2.2 * (0.55 + 0.45 * size)`, decay eases with it, so a size-3
lamp reaches ~1.9x farther and falls off softer at the same power. Old
zones without `size` are size-1 lamps, unchanged. `light.zone` accepts it
in world ops, the LIGHTING card edits it with a slider, and a scenario
snapshot carries it like every other zone field:

```json
{"op": "light.zone", "name": "forge_lamp", "at": [20,4,20], "radius": 10,
 "color": "#FFB56B", "intensity": 1.6, "size": 3, "markerSize": 1.75,
 "anim": "flicker", "speed": 1.4}
```

The export job routes (8+ assets; smaller selections use the direct
`/api/export/bulk.zip` and single-revision routes unchanged):

- `POST /api/export/job` `{ids: [...], fmt, versions, commits?, name?}`
  → `{ok, job, assets}` (at most 2 concurrent jobs; a third is refused)
- `GET /api/export/job/status?job=<id>` →
  `{ok, done, failed, error, done_n, total, current, cancelAsked, job}`
  and, when finished, `bytes` + `name`; `&cancel=1` on the same route
  asks the worker to stop after the current asset
- `GET /api/export/job/fetch?job=<id>` → the zip bytes (job results live
  10 minutes, then are pruned)

## 17. The import ledger + the export mirror + the stacking grid (ADOPTED 2026.12.5-2)

### The import ledger

Every pasted intake round (`POST /api/intake`) appends one JSON line to
`workspace/import_history.jsonl` AND a `kind='intake'` row to
`automation_log`. The line's shape:

```json
{"at": "2026-12-05T09:58:11", "kind": "intake",
 "summary": "2 doc(s) -> ledger_demo",
 "folder": "ledger_demo", "mode": "auto", "dup": "version",
 "batchId": "bat_ab12cd34", "label": "",
 "signature": {"by": "ChatGPT", "chat": "https://..."},
 "counts": {"documents": 2, "filed": 2, "newAssets": 2, "newVersions": 0,
            "replaced": 0, "skipped": 0, "failed": 0, "cleanedLines": 7},
 "results": [{"name": "ledger_tower", "projectId": "ledger_tower",
              "route": "asset", "tag": "v1", "status": "PASS",
              "error": ""}]}
```

- `GET /api/intake/history?limit=80` →
  `{ok, intakes: [{id, at, summary, ok, counts, signature, results}],
    fileRows, logFile}` — the UI view is AUTOMATE → IMPORTS.
- `results[].route` is the destination answer: `asset` (new asset),
  `version` (a new revision on an existing asset; carries `commitId`),
  `replace` (the head was overwritten; the previous row rides the undo
  journal, not the ledger), `skipped`.

### The undo journal ops (workspace/undo.json)

The journal grew: entries may carry a LIST as undo/redo (composite —
one Ctrl+Z for a whole multi-write action), and these ops were added to
the executor:

- `drop_commits` `{list: [{projectId, commitId}]}` — undo of takes /
  version-intakes: the revision rows are removed, the head walks back
  to each commit's parent, artifacts park in `trash/<pid>_commit_<cid>/`.
- `restore_heads` `{list: [{projectId, row}]}` — undo of a replace: the
  overwritten head's row (dsl, report, bounds, status, ...) is restored
  byte for byte.
- `restore_commit` `{projectId, row}` — redo of a take: the EXACT row
  comes back (same id), the head walks onto it; the exact inverse of a
  drop, so undo/redo never drift.
- `recreate_project` `{payload}` — redo of a create.
- `reintake` `{payload}` — redo of a pasted round: re-runs the intake
  (marks `redoReplay` so it files no second journal entry) and rewrites
  the entry's undo to the replay's fresh ids.
- `reapply_resize` `{body}` — same self-heal for a batch resize.

### The export mirror

`POST /api/paths/export-mirror` `{dir, enabled}` probes the folder
(mkdir + a write test) before saving `exportMirrorDir` / `exportMirror`
in settings. Every export door mirrors its finished bytes:
`/api/export/bulk.zip`, `/api/export/<pid>/<cid>/<fmt>`,
`/api/export/<pid>/repo.zip`, and the export job worker at completion.
`GET /api/paths` returns the full storage map plus
`exportMirror: {dir, raw, enabled, writable}`.

### The stacking grid (block shapes without gaps)

Every core world form's height in 1/8-block steps:
`FORM_HEIGHTS_EIGHTHS = {cube: 8, slab_half: 4, plate_quarter: 2, ...,
trim_edge: 2}`. `stacking_grid_eighths(forms)` is the GCD of the named
forms' heights (2 — a quarter block — for all twelve). Block cells
carry optional `yoff` (a multiple of the grid, 0 <= yoff < 1) that
lifts the shape inside its cell:

```json
{"op": "place", "at": [3, 1, 4],
 "block": {"form": "cube", "mat": "wood", "yoff": 0.5}}
```

A cube with `yoff=0.5` sits flush on a slab below it; a slab beside a
raised cube takes the same `yoff` so the row stays flush; a block
placed on top of a placed library asset lands on the model's real top
(the world builder snaps the exact ray-hit height to the grid). The
world prompt teaches the whole contract via
`studio.blockshape.stacking_contract_text()`.

## 18. db.settings.v1 — the settings tree as one JSON document (ADOPTED 2026.12.5-3)

"Every single section of the settings should have the copy prompt and
paste the result — and one prompt in JSON output that can set
everything, and the JSON should be able to set which setting goes to
which path." One document format, one prompt builder, one applier
(`studio/settings_ai.py`; the UI is the settings page's whole-tree row
plus an AI chip on every section card).

```
db.settings.v1
  sections: [{ section, scope, value }]
  section ∈ styleLock | animLock | slotBindings | blockshape | targetSize
           | style | exportFormats | engine | exportMirror
  scope     "global" (the default) | "dir:<folder>" — the JSON says
            WHICH PATH each setting lands on; a more specific scope
            layers on top of a broader one exactly like the UI
  value     the section's own kind: text (styleLock, targetSize) or
            object (everything else); null CLEARS the setting
  invariants: unknown sections and malformed values are REFUSED and
              reported, never silently applied; engine + exportMirror
              accept scope "global" only; one bad row never blocks
              the good ones; the applier re-answers with the whole
              fresh document
```

- **Read**: `POST /api/settings/ai {sections?, scopes?}` → `{doc}` (the
  current tree; narrowing to one card's sections is how the per-section
  chips ask).
- **Prompt**: `POST /api/prompt/settings {sections?, focus?}` → the one
  prompt: the format, the scope vocabulary, what each section IS, and
  the CURRENT values of the requested sections.
- **Apply**: `POST /api/settings/ai/apply {doc | json | sections}` — a
  bare JSON object, a fenced ```json block, or a bare list; validates
  every row first, applies through the SAME doors the settings page
  uses (`set_lock`, `set_scope_setting`, `update_settings`), and
  answers `{applied[], refused[]}`.

Example — one paste, three scopes:

```json
{ "format": "db.settings.v1",
  "sections": [
    { "section": "animLock", "scope": "dir:mobs",
      "value": { "clips": [{"name": "death", "desc": "collapse + fade"}] } },
    { "section": "exportFormats", "scope": "global",
      "value": { "model": "json", "texture": "jpg" } },
    { "section": "targetSize", "scope": "dir:props", "value": null }
  ] }
```

The companion engine-facing specs (the model/animation compile
pipeline, and the stacking-grid GCD law) live in
`COMPILATION_SYSTEM_SPEC.md` and `STACKING_GRID_SPEC.md`.

## 11. The 2026.12.15-4 additions (SPECIFIED + SHIPPED)

**POST /api/lint** — the live compiler. Body `{source}`; response
`{ok: true (transport), status: "PASS"|"FAIL", kind, bounds,
errors: [{severity, line, message, fix, code}], warnings}`. Pure: nothing
is saved. The SOURCE tab's LIVE chip runs this as you type; it is the
same compiler that will judge the commit, so the two can never disagree.

**Texture faces** — `face up|side|down` sections in a texture document.
Exports `<name>_<face>.png` + `@16x` + `_material.png` per face; the
recipe carries a `faces` map. Served per face at
`/api/preview/<pid>/<cid>/<face>`. Faceless documents are byte-identical
to before. The spatial layers (`band`, `spot`, `rect`, `px`, `ramp`,
`only=<region>`) are all documented in the texture grammar prompt.

**inspect** — `source` is OPT-IN (`"source": true`); FAILs carry
`errorMessages` (the actual `[ERROR]` lines, capped at 8).

**Context manifest** — every `strata.context.v1` package (entry + task)
carries `manifest: {columns: "name|track|status|bounds|folder", rows,
total}`, live-built per request, capped at 240 with an explicit marker.

**Feature chips** — any prompt payload may carry
`features: ["anim_clips_events", "lut_12_style_lock",
"voxel_scale_anchors"]`. ABSENT = today's behaviour; PRESENT = only the
named modules ride. The track grammar is never a chip. The PROMPTS tab
exposes them as toggles.

**The 2026.12.23-9 additions** (the error-grammar round; the LIVE truth
for every JSON the studio speaks stays `prompts/complete.md` §17 — this
file is the map, not the road):

- **inspect view ladder** — `"view": "names" | "summary" | "meta" |
  "full"` (default `meta`, the legacy row): `names` answers a bare
  string array; `summary` keeps track/folder/status/head/bounds/errors
  and drops the long lists; `full` (or `"source": true`) pages the DSL
  (`source_offset`/`source_limit`/`sourceNext`). `"max_chars"` budgets
  a whole read: full rows ride until it is spent and the report names
  how many were held back.
- **query view** — `"view": "names"` narrows an assets page to the bare
  name array (the cheapest sweep); the `next` object carries the view.
- **errors by scene** — the `errors` op and `/api/errors` carry a
  `scenes` rollup: `[{scene, assets, errors, names}]` worst-first plus a
  `"(not in any scene)"` bucket, so a repair round can be aimed at the
  scene that is actually broken.
- **references** — `{"op":"references","refs":[{"kind":"asset"|"folder"
  |"scene"|"bank","name":"...","depth":"name"|"card"|"full"}]}` (a bare
  list of names means asset cards): the operator's picked references,
  re-readable mid-plan - what the AI LOOP's REFERENCES picker sent on
  move 1.
- **context references + compact** — `strata.context.v1` accepts
  `references: [...]` (rendered per item at its depth) and
  `compact: false` to restore the full per-op field contracts (the
  default is one line per op).
- **session digest** — the session handoff embeds the latest
  `strata.report.v2` as a DIGEST by default (`digest:true`,
  `dataDigest` counts per read, `digestNote` names the door); the
  `/api/sessions` `context_prompt` action takes `full:true` for the
  complete verbatim payload, and `{"op":"report","round":N}` re-fetches
  it from a plan.
- **fixbatch unfiled** — `/api/prompt/fixbatch` takes `unfiled:true`
  for the honest unfiled-assets-only round (folder `""` alone still
  means the whole library).
- **anim_combos** — an asset's `asset_meta.json` carries
  `anim_combos: [{name, clips:[...], mode:"sequence"}]`; the slim
  bootstrap counts them in `metaCounts`, `{"op":"animate",
  "mode":"sequence"}` writes them, and the identity card renders them.
