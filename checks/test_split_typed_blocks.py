#!/usr/bin/env python3
"""(2026.12.19-5) MULTI-BLOCK PARSING TESTS.

The operator's audit, on a reply holding 4 models + 1 vfxbank + 1
soundbank, found the intake (a) filing only the fenced banks - the four
sentinel-wrapped models evaporated - and (b) stripping every v2 bank
statement inside the banks it did recover (effect/emit/spawn/age/field/
render/at/track and cue/osc/filter/env/lfo/mod deleted; vfxbank/showcase/
note/light/layer/key orphaned). These tests pin the fix:

  1. the operator's exact failure shape -> 6 typed blocks, zero drops
  2. N documents inside ONE fence -> N typed blocks
  3. mixed fenced + unfenced -> all blocks, bare bank verbatim
  4. full v2 vfxbank + soundbank -> 100% line preservation, no orphans,
     and the banks still compile PASS
  5. a model's own top-level `sfx` line never splits the model (the old
     bare path filed the fragment as a second document)

Run:  python3 checks/test_split_typed_blocks.py   (exit 0 = all pass)
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from studio.dsl import (split_typed_blocks, split_documents,
                         split_documents_audited, clean_dsl_text,
                         document_name)
from studio.compile_bridge import compile_source

FAILS = []


def check(name, ok, detail=""):
    print(("  PASS  " if ok else "  FAIL  ") + name +
          (f"   [{detail}]" if detail and not ok else ""))
    if not ok:
        FAILS.append(name)


def section(t):
    print()
    print("=" * 72)
    print(t)
    print("=" * 72)


# ---------------------------------------------------------------- fixtures
def model_src(name, hue):
    return f'''model "{name}"
bone body pivot=(0,0,0)
  box from=(-4,0,-4) to=(4,14,4) color={hue}
  box from=(-3,14,-3) to=(3,20,3) color={hue} array count=3 dy=4 dz=0
  box from=(-2,-6,-1) to=(2,-1,1) color=#6E4E37
socket muzzle bone=body offset=(0,18,-4)
sfx {name}_hum laser dur=0.4 gain=0.3
fx {name}_flash flash color=#FFD34D size=3 life=0.2
animation "fire" loop=false
  key body t=0 rot=(0,0,0) ease=in_back
  key body t=0.3 rot=(-18,0,0) ease=out_back
  key body t=0.8 rot=(0,0,0)
  event sfx "hum" t=0.05 socket=muzzle sfx={name}_hum
  event fx "flash" t=0.3 socket=muzzle fx={name}_flash
'''

V2_VFX = '''vfxbank strata_signature_fx
  showcase hydro_lance_harpoon socket=muzzle anim=fire loop=true
  # the cavitation punch
  effect muzzle_hydro_cav dur=0.35 seed=61 budget=120
    emit cone=55,1.2 rate=140 over=0.02..0.12 curve=cav_rate
    spawn speed=40..80 dir=cone=62 size=1.2..2.4 life=0.12..0.24
          spin=-240..240 alpha0=1
    age size=curve=(0:1.0@out_back,0.4:1.2,1:0.2@in)
        color=ramp=(0:#EAF8FF,0.2:#66F0FF,0.7:#2E7E9E,1:#1E3A4F)
    field gravity=(0,-14,0) drag=0.4
    render kind=billboard blend=add soft=0.3 hdr=2.0
    light color=#66F0FF intensity=track:cav_light radius=5 flicker=18,0.3
    at 0.02 fire trail_harpoon_tunnel
  track cav_rate scalar
    key t=0 v=1.0
    key t=0.5 v=0.35 ease=out
    key t=1 v=0
  track cav_light
    key t=0 v=2.5
    key t=0.3 v=0.8
  note "the cavitation punch - reads as a dry electrical snap"
'''

V2_SFX = '''soundbank strata_signature_bank
  showcase hydro_lance_harpoon anim=fire
  cue hl_cav_dry variance=0.18 bus=combat duck=0.25,0.3
    layer body
      osc wave=sine freq=220 sweep=exp freq2=48 detune=0.4 unison=3
      env a=8ms h=40ms d=120ms s=0.25 r=180ms
      filter kind=lowpass cutoff=900 q=0.7 track=hb_open
    layer texture
      osc wave=noise:pink
      filter kind=bandpass cutoff=2400 q=2.0 sweep=2600..700
      lfo tremble target=gain rate=5.5 depth=0.3 wave=tri
    mod env_body -> cutoff amount=0.55
    at 0.12 duckOther=0.2,0.25
  track hb_open scalar
    key t=0 v=1200
    key t=1 v=360 ease=in_out
'''


def n_lines(text):
    return len([l for l in (text or "").splitlines() if l.strip()])


# ================================================================ CASE 1
section("CASE 1 - the operator's reply: 4 models + 1 vfxbank + 1 soundbank, "
        "markdown headings and prose between")

REPLY = f'''Here are the four launchers and their shared banks.

### 1. The harpoon
<<<DESIGN
{model_src("hydro_lance_harpoon", "#3A3F45")}
>>>

### 2. The mortar
<<<DESIGN
{model_src("slag_caster_mortar", "#4E5A68")}
>>>

### 3. The carbine
<<<DESIGN
{model_src("voltaic_rail_carbine", "#2E7E9E")}
>>>

### 4. The projector
<<<DESIGN
{model_src("lumen_prism_projector", "#6A4E8B")}
>>>

### The shared banks
```vfxbank
{V2_VFX}
```

```soundbank
{V2_SFX}
```

All four share the same cavitation language. Hope they help!
'''

blocks, diags = split_typed_blocks(REPLY)
check("6 typed blocks extracted", len(blocks) == 6, str([b["id"] for b in blocks]))
check("types in order (4 models, vfxbank, soundbank)",
      [b["type"] for b in blocks] == ["model", "model", "model", "model", "vfx", "sfx"],
      str([b["type"] for b in blocks]))
check("ids in order",
      [b["id"] for b in blocks] == ["hydro_lance_harpoon", "slag_caster_mortar",
                                    "voltaic_rail_carbine", "lumen_prism_projector",
                                    "strata_signature_fx", "strata_signature_bank"],
      str([b["id"] for b in blocks]))
# zero dropped lines: every body line is a line of the reply
reply_lines = REPLY.splitlines()
missing = []
for b in blocks:
    for ln in b["body"].splitlines():
        if ln.strip() and ln not in reply_lines:
            missing.append((b["id"], ln[:50]))
check("zero dropped lines (every body line exists in the reply)",
      not missing, str(missing[:4]))
# the cleaner keeps the banks verbatim now
for b in blocks:
    if b["type"] in ("vfx", "sfx"):
        cleaned, dropped = clean_dsl_text(b["body"])
        check(f"clean keeps {b['id']} verbatim (0 dropped)",
              dropped == 0 and n_lines(cleaned) == n_lines(b["body"]),
              f"dropped={dropped}")
# the honesty trail: legacy would have filed only the fenced banks
codes = [d[4] for d in diags]
check("SPLIT-DROP names what legacy dropped", "SPLIT-DROP" in codes, str(codes))
drop_row = next((d for d in diags if d[4] == "SPLIT-DROP"), None)
if drop_row:
    for nm in ("hydro_lance_harpoon", "lumen_prism_projector"):
        check(f"SPLIT-DROP names {nm}", nm in drop_row[2], drop_row[2])
# every block compiles
for b in blocks:
    r = compile_source(b["body"])
    check(f"compile {b['id']}: {r.status}", r.ok and not r.system_errors,
          (r.syntax_errors or [""])[0] if not r.ok else "")
# the array count= lines survived into the parsed geometry
r = compile_source(blocks[0]["body"])
doc = r.doc
n_boxes = sum(len(bn.boxes) for bn in doc.bones.values())
check("array count= lines survived (body bone carries 5 boxes)",
      len(doc.bones["body"].boxes) == 5, str(len(doc.bones["body"].boxes)))

# ================================================================ CASE 2
section("CASE 2 - N documents inside ONE fence")

ONE_FENCE = f'''First, the wave of documents in a single block:

```
{model_src("fence_model_a", "#3A3F45")}

vfxbank fence_bank_a
  showcase fence_model_a anim=fire
  effect a_pulse dur=0.3 seed=4 budget=80
    emit sphere=2 rate=60 over=0.05..0.2
    spawn speed=30..60 size=1..2 life=0.1..0.3
    render kind=billboard blend=add

{V2_SFX}
```

That is one fence, three documents.
'''
blocks2, diags2 = split_typed_blocks(ONE_FENCE)
check("one fence -> 3 typed blocks", len(blocks2) == 3,
      str([b["id"] for b in blocks2]))
check("one fence -> types model/vfxbank/soundbank",
      [b["type"] for b in blocks2] == ["model", "vfx", "sfx"],
      str([b["type"] for b in blocks2]))
check("fence sub-block ids",
      [b["id"] for b in blocks2] == ["fence_model_a", "fence_bank_a",
                                     "strata_signature_bank"],
      str([b["id"] for b in blocks2]))
check("one-fence bodies verbatim (no dropped lines)",
      all(ln in ONE_FENCE.splitlines()
          for b in blocks2 for ln in b["body"].splitlines() if ln.strip()))
r = compile_source(blocks2[1]["body"])
check("the fence's vfxbank compiles", r.ok, str((r.syntax_errors or [""])[0]))

# ================================================================ CASE 3
section("CASE 3 - mixed fenced and unfenced in one reply")

MIXED = f'''### The rig (fenced)

```model
{model_src("mixed_rig", "#C9D1D9")}
```

And here is the bare effect bank, no fence around it:

{V2_VFX}

Hope that helps!
'''
blocks3, diags3 = split_typed_blocks(MIXED)
check("mixed reply -> 2 typed blocks", len(blocks3) == 2,
      str([b["id"] for b in blocks3]))
check("mixed reply types model/vfx",
      [b["type"] for b in blocks3] == ["model", "vfx"],
      str([b["type"] for b in blocks3]))
bare = blocks3[1]
check("the bare bank arrived by the bare path", bare["how"] == "bare", bare["how"])
v2_heads = ("effect", "emit", "spawn", "age", "field", "render",
            "light", "at", "track", "key")
present = {h: any(l.strip().startswith(h + " ") or l.strip() == h
                  or l.strip().split()[0] == h
                  for l in bare["body"].splitlines() if l.strip())
           for h in v2_heads}
check("bare bank keeps every v2 statement head",
      all(present.values()), str([h for h, ok in present.items() if not ok]))
cleaned, dropped = clean_dsl_text(bare["body"])
check("bare bank clean: 0 dropped, all lines kept",
      dropped == 0 and n_lines(cleaned) == n_lines(bare["body"]),
      f"dropped={dropped}")
r = compile_source(bare["body"])
check("the bare v2 bank compiles PASS", r.ok, str((r.syntax_errors or [""])[0]))

# ================================================================ CASE 4
section("CASE 4 - full v2 round-trip: 100% line preservation, no orphans")

for title, dsl, heads, parents in (
        ("vfxbank v2", V2_VFX,
         ("effect", "emit", "spawn", "age", "field", "render", "light",
          "at", "track", "key"),
         {"light": "effect", "key": "track", "at": "effect"}),
        ("soundbank v2", V2_SFX,
         ("cue", "layer", "osc", "filter", "env", "lfo", "mod", "track",
          "key"),
         {"layer": "cue", "key": "track", "osc": "layer"})):
    n_in = n_lines(dsl)
    cleaned, dropped = clean_dsl_text(dsl)
    n_out = n_lines(cleaned)
    check(f"{title}: clean is 100% preserving ({n_in} -> {n_out}, dropped={dropped})",
          dropped == 0 and n_in == n_out, f"{n_in}->{n_out} dropped={dropped}")
    # every grammar head the operator listed is present after the clean
    kept_heads = {l.strip().split()[0] for l in cleaned.splitlines()
                  if l.strip() and not l.strip().startswith("#")}
    absent = [h for h in heads if h not in kept_heads]
    check(f"{title}: all grammar heads present after clean", not absent,
          str(absent))
    # no orphaned children: every parent statement is still there
    lines = [l.strip() for l in cleaned.splitlines() if l.strip()]
    orphan = [ch for ch, pa in parents.items()
              if any(l.split()[0] == ch for l in lines)
              and not any(l.split()[0] == pa for l in lines)]
    check(f"{title}: no orphaned children (parents present)", not orphan,
          str(orphan))
    # and through the whole pipeline the bank still compiles
    r = compile_source(cleaned)
    check(f"{title}: compiles PASS after the round-trip", r.ok,
          str((r.syntax_errors or [""])[0]))

# ================================================================ CASE 5
section("CASE 5 - a model's own top-level sfx/fx lines never split the model")

MODEL_WITH_SFX = model_src("sfx_host", "#3A3F45") + "\nnothing follows"
blocks5, _ = split_typed_blocks(MODEL_WITH_SFX)
check("one model, its sfx/fx inside, ONE block",
      len(blocks5) == 1 and blocks5[0]["type"] == "model",
      str([(b["type"], b["id"]) for b in blocks5]))
check("the model's sfx statement rode inside the block",
      "sfx sfx_host_hum" in blocks5[0]["body"])
# and the old wrapper API still behaves identically
docs = split_documents(MODEL_WITH_SFX)
check("split_documents agrees (1 doc)", len(docs) == 1, str(len(docs)))
bare2 = split_documents("model a\n  bone b\n\nmodel c\n  bone d\n")
check("split_documents: bare two-model text still splits", len(bare2) == 2,
      str(len(bare2)))

# ================================================================ SUMMARY
section("SUMMARY")
total = 0
print(f"  {len(FAILS)} failure(s)")
if FAILS:
    for f in FAILS:
        print("   -", f)
    sys.exit(1)
print("  ALL MULTI-BLOCK PARSING TESTS PASS")
sys.exit(0)
