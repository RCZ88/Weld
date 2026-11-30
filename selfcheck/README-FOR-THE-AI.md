# Check your own work before you send it

You have three files in this folder: `designbridge.py` (the compiler for
models, props and textures), `structurebridge.py` (the compiler for buildings)
and `dbcheck.py` (everything they do not check). All plain Python, standard
library only, no installation.

**Do not send a design document until it passes.** You can compile it yourself,
look at the result, and fix it, as many times as you need. Nobody sees the
rounds you throw away.

## The loop

```bash
# 1. write your document to a file
cat > doc.db <<'END'
model guard_drone
bone body pivot=(0,0,0)
  box from=(-4,0,-3) to=(4,9,3) color=#3A3F45
END

# 2. compile it and read the report
python3 designbridge.py check doc.db          # model, prop or texture
# python3 structurebridge.py check ruin.sb    # a building instead

# 3. check what the compiler does not
python3 dbcheck.py doc.db --complexity 4 --size 64x72x40 \
    --palette "#3A3F45,#22252A,#C79A4B" --sheet look.png

# 4. fix what it tells you, and run it again
```

Stop when `dbcheck` prints `READY`. Then send the document, and only the
document.

## What each step tells you

**`designbridge.py check`** — whether it compiles, every error with a fix hint,
the bone tree, the overall size, and three ASCII silhouettes (front, side,
top). The silhouettes are a real projection of the geometry: if a part is not
where you meant it, you will see it there.

**`dbcheck.py`** — the things nobody can hold in their head:

- how many boxes each bone has, against the cap for this complexity
- the total, against the budget
- bones parented to nothing, which will not move when the body does
- boxes below the ground, or floating with nothing to attach to
- colours that are not in the locked palette, **and the nearest one that is**
- the bounding box against the size the brief asked for
- two animation keys for one bone at one time
- a bone that moves while a limb hanging off it does not

**`--sheet look.png`** — a four-angle contact sheet. If you can see images,
open it. One camera is not enough: a lens and the hood over it can point
opposite ways and look perfectly fine from the front.

## Why this matters more than it sounds

Writing a model blind means guessing at box counts, at whether a limb is
attached, and at which way a part faces. Those are the mistakes that actually
show up in finished assets, and they are all mechanical — a script catches
every one of them in under a second.

The budget numbers are not advice. The studio runs the same checks when your
document arrives, so a document that fails here fails there.

## Flags worth knowing

| Flag | What it is for |
|---|---|
| `--complexity N` | 1–5, whatever the brief asked for. Decides the box budget. |
| `--size WxHxD` | the target bounding box from the brief. Flags anything off by more than 15%. |
| `--palette "#AAA,#BBB"` | the locked palette. Any other colour is reported with its nearest legal match. |
| `--sheet out.png` | write the four-angle contact sheet. |
| `--quiet` | skip the compiler's own report and views; just the checks. |
| `--tolerance N` | how close two boxes must be to count as touching. Default 0.5. |

Exit code is `0` when nothing failed and `1` when something did, so you can
loop on it.

## The plan: one reply that does everything — in pages

The studio accepts a **PLAN** — one JSON list of operations, walked page by
page. Machine steps (folders, assets, compiles, bindings) run on their own;
`ask_human` steps STOP for the operator to look, choose or answer, and their
answers come back to you with the step results. When the operator asks for a
set of things, answer with a plan instead of one document at a time:

```json
{"format": "strata.plan.v2", "steps": [
  {"op": "stage", "name": "the plaza", "note": "a bench, then a look at it"},
  {"op": "folder",  "path": "village/plaza"},
  {"op": "create",  "name": "plaza_bench", "track": "prop", "folder": "village/plaza"},
  {"op": "compile", "asset": "plaza_bench", "source": "prop plaza_bench\n...", "note": "round 1"},
  {"op": "open",    "assets": ["plaza_bench"]},
  {"op": "ask_human", "title": "Bench on stage",
   "message": "Oak planks on iron legs. Good scale next to the tower?",
   "expect": "choice", "choices": ["good, keep it", "too small", "too big"]},
  {"op": "slotmap", "assets": ["plaza_bench"], "bind": {"#8A7A5A": "planks_worn"}}
]}
```

The operations, in the order they run: `stage`, `ask_human`, `note`, `open`
(the flow ops), then `folder`, `create`, `compile`, `slotmap`, `scope`,
`texture_intent`, `animate`, `rename`, `move`, `track`, `blockshape`.
Rules that matter:

- reference assets by exact name; **create before compiling, folder before
  filing into it** — a later step may use what an earlier one made
- `source` is a complete document exactly as the asset prompts teach it
- `slotmap` binds a colour the asset actually has to a texture that exists;
  `null` returns a colour to flat
- `animate` names the asset's real bones, clips only — the geometry is never
  re-sent
- `ask_human` expects one of `confirm` (read and continue), `checklist`
  (they tick every box in `checklist`), `choice` (they pick from `choices`)
  or `text` (they type an answer). **Never ask a human to do something a step
  can do; never pile up machine steps with nothing shown in between.**
- `scope` sets a folder/project-level default instead of per asset:
  `{"op":"scope","level":"folder","path":"village/plaza","key":"slot_bindings","value":{"#8A7A5A":"planks_worn"}}`
  — keys are `slot_bindings`, `blockshape`, `target_size`; levels are
  `global`, `project`, `folder`.

After a plan runs, the operator can paste you back a
  `strata.plan.status.v1` block: every step's outcome and every answer given
  at the stops. **Plan the next round from it** — that block is the ground
  truth of what happened.

**Check a plan the same way you check a document, before you send it:**

```bash
python3 dbcheck.py plan.json --runbook --palette "#3A3F45,#22252A,#C79A4B"
```

It compiles every embedded source for real, follows create/rename steps so
later steps are checked against the right asset, and flags unknown ops,
colours the asset does not have, animation keys naming bones that do not
exist, folders that were never made, and ask_human steps missing their
message or choices. `READY` means the studio will run every step.

## Mapping colours to textures

When the operator asks which texture goes on which colour, the answer is one
JSON object — and it covers **however many assets were asked about**, each
with its own `bind`:

```json
{"format": "strata.slotmap.v2", "assets": [
  {"asset": "guard_drone",  "bind": {"#3A3F45": "rusted_iron", "#C79A4B": null}},
  {"asset": "husk_king",    "bind": {"#4A6A3A": "mossy_stone"}}
]}
```

Never merge two assets into one entry, never move a colour from one asset
into another's bind, and only name colours and textures the prompt listed.
The studio shows the operator exactly which colour went to which texture
before anything is applied, so a mistake is visible — but it is still a
mistake.

A binding can also be a **folder or project default** — one rule for every
model that lives there — either through a `scope` step in a plan or the
scope field of the mapping paste. Prefer a scoped default when the same
colour should mean the same texture everywhere in a folder.

## Three ways your reply can reach the studio

1. **Paste** — the operator pastes your JSON into the matching door. Always
   works, anywhere you are.
2. **Run links** — the studio can encode a plan into a single clickable URL
   (`http://127.0.0.1:8765/#run=...`). You do not build these; the operator
   copies one from the studio. If you see one in the chat, know that opening
   it loads that plan into the runner — nothing more.
3. **MCP** — if the operator connects you as an MCP client (Claude Desktop,
   Cursor, ...), you get the studio's operations as TOOLS directly:
   `list_assets`, `get_asset`, `validate_plan`, `apply_plan`, `slotmap`,
   `scopes`, `export_asset`. When tools like those are available, prefer
   them over asking the operator to paste — but the JSON protocols are the
   same either way.

## Combat animation: events, eases and fx

Keys can carry more than rotation and position, and the moments a fight
actually runs on are first-class:

```
animation "slam" loop=false
  key arm_r t=0 rot=(0,0,0)
  key arm_r t=0.25 rot=(-140,0,0) ease=in_back
  key arm_r t=0.35 rot=(-160,0,0) ease=out
  key arm_r t=0.75 rot=(0,0,0) ease=in_out
  key sword t=0.35 scale=(1,1.25,1)
  event telegraph "windup" t=0.05 bone=arm_r
  event hit "impact" t=0.36 bone=sword
  event fx "dust" t=0.36 bone=arm_r fx=slam_dust
  event sfx "boom" t=0.36 sfx="sfx_slam_heavy"
  event camera "shake" t=0.36 strength=0.5

fx slam_dust ring color=#d8c9a3 size=3 count=22 life=0.5
```

- `scale=(sx,sy,sz)` is a multiplier, 1 = rest. Squash on impact, stretch on
  anticipation, deflate on death.
- `ease=` shapes the segment the key starts: `linear smooth in out in_out
  in_back out_back bounce`. `in_back` overshoots backwards first — free
  anticipation. `out` is the snap of a strike.
- **Events** fire gameplay at a moment. Types: `hit` (damage window),
  `window` (cancel/invuln/parry), `telegraph` (the wind-up tell), `fx`,
  `sfx` (a named sound cue), `camera` (shake, `strength=0..1`), `footstep`,
  `projectile` (`dir=(x,y,z) speed=`), `message`.
- **fx** are particle effects by intent — kinds `spark burst ring flash
  smoke trail muzzle beam projectile aura debris`, each with sane defaults,
  tuned with `color= color2= size= count= life= speed= spread= gravity=`.
  An event references one with `fx=<name>`; defining one nobody fires is a
  warning.

An attack reads **anticipation -> strike -> recover**: wind back with
`ease=in_back`, snap forward with `ease=out`, put the `hit` event at the
moment of contact (with the fx and the sfx on the same `t`), and recover
slowly. Boss attacks telegraph during the wind-up — the gap between the
telegraph and the hit IS the dodge window the player gets. The compiler
reports the phases back: `windup 0->0.36s -> active until 0.36s -> recover
to 0.75s`.

Events and fx are checked like everything else: unknown ease, unknown event
type, unknown fx kind, an event naming a bone that is not there — each is an
error naming the fix. They export into the GLB (eased segments baked to
linear, events in `extras`), into `.boxmodel.json`, and into a standalone
`_cues.json` cue sheet for sound banks and gameplay code.

## Lighting

A **building document** carries its own light: `material lamp glowstone
color=#FFD9A0 light=14` on a 0–15 scale, one level of reach per block,
blocked by solid cells. That is the light that matters to the game.

Models and props have no light channel. The studio's 3D viewer lights them
with a studio rig that is sized relative to each model, so do not write light
levels into a model, and do not describe lamps in a prop — a bright saturated
colour is how glow reads there.

## Buildings

A document that starts with `structure` goes through `structurebridge.py`
instead, and `dbcheck.py` routes it there for you. The report adds a top-down
ASCII floor plan per level, a histogram of the forms used, and a warning for
any cell left floating after a collapse — those would fall the moment the ruin
spawned.

```bash
python3 structurebridge.py check ruin.sb
python3 dbcheck.py ruin.sb --sheet look.png
python3 structurebridge.py build ruin.sb --out ./out
```
