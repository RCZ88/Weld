#!/usr/bin/env python3
"""verify_v44 — the 2026.12.19-6 round: THE FX ARE THE DISPLAY.

The operator's directive, verbatim in spirit: "wheres the proper revamp
for it? why is it still not showing the visual effects at all and just
shows that stupid circle pyramid shit? why is it only showing on the
preview display? wheres the fix for the sound effect? wheres the proper
feature for the visual effect so that the AI has full customization? it
should always show no matter what model or type of model that I am in -
all the VFX and all the SFX, and the preview the same as when I am on
the sfx or vfx item type."

The five workstreams this round shipped, each verified where it lives:

  1. SERIALIZATION (8) - spec_json/cue_json/effect_seconds/cue_seconds:
     every v2 statement serializes JSON-safe (emits shapes, spawn
     ranges, age curves incl. color ramps, fields, render kinds, light
     with flicker, at/on fires; cue layers osc/env/filter/lfo/pan,
     mods, at-actions, variance, bus).
  2. PAYLOADS (9) - a pure-v2 vfxbank's /api/mesh payload now LISTS its
     effects with specs (the pre-fix build shipped effects:[] and the
     stage fell back to the sculpture); same for a pure-v2 soundbank's
     cues; the model payload merges fx2/sfx2 from the workspace banks.
  3. THE STAND-IN IS RETIRED (5) - buildVfxEmitter is a small anchor
     pad now, not the decorative sculpture; the sculptures' geometry
     (floating torus + icosahedron) is gone from the stage path.
  4. THE ENGINES + THE SHOWCASE (12) - 113-fx2-engine.js renders every
     v2 statement and synthesises v2 cues; 114-fx-showcase.js fires ALL
     vfx + ALL sfx on EVERY asset type; the wiring (09 tick, 05 clear +
     rebuild door, 52 fx2/sfx2 resolution + one toggle both engines,
     102/84 routing, 45 boot, index.html load order) - node --check on
     every touched module.
  5. REGRESSION - the v1 paths unchanged: v38 (banks/scope/temporal),
      v36 (bank displays), split-typed-blocks.
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

PASS, FAIL = [], []


def check(label, cond, detail=""):
    (PASS if cond else FAIL).append(
        f"{label}" + (" OK" if cond else f" FAIL: {str(detail)[:220]}"))


def section(name):
    print(f"--- {name} ---")


UI = Path(ROOT) / "ui" / "js"

# ======================================================================
# 1. SERIALIZATION
# ======================================================================
section("serialization: every v2 statement, JSON-safe")

from studio.vfx2 import (parse_bank_v2, analyze_bank, spec_json, cue_json,
                         effect_seconds, cue_seconds)

VFX_V2 = """
vfxbank foundry_fx_v2
  # the maul: three-beat impact, full grammar
  effect maul_ground_impact dur=1.1 seed=7 budget=220 cull=90
    emit cone=55,1.2 rate=180 over=0.02..0.16 curve=maul_rate
    emit point count=26 at=0 burst=40@0.05
    spawn speed=40..80 dir=cone=62 size=0.7..1.6 life=0.5..1.1
          spin=-240..240 alpha0=0.55..1
    age alpha=curve=(0:1.0@smooth,0.55:0.9@out,1:0.0@in)
    age size=curve=(0:0.4@out_back,0.35:1.5,1:1.1)
    age color=ramp=(0:#FFE0A8,0.15:#FF6A1A,1:#3A3F45)
    field gravity=(0,-90,0) drag=1.4
    field collide surface=ground bounce=0.38 friction=0.55
    render kind=billboard blend=add soft=1
    light color=#FF9A4D intensity=2.6 radius=14 flicker=26,0.3
    at 0.05 fire maul_shock_ring scale=1.0
    on death fire ember_rest inherit=color seed=78
  effect maul_shock_ring dur=0.5
    emit ring=0.2 rate=90 over=0.0..0.08
    spawn speed=60..95 dir=sphere size=1.0..2.4 life=0.25..0.4
    render kind=oriented blend=alpha
  track maul_rate scalar
    key t=0 v=1.0
    key t=0.5 v=0.35 ease=out
"""
d = parse_bank_v2(VFX_V2, "vfx")
analyze_bank(d)
check("parse: v2 bank clean", not d.errors, d.errors)

sp = spec_json(d.effects["maul_ground_impact"])
check("spec: json-safe", json.dumps(sp) is not None)
check("spec: emits carry shape + window",
      sp["emits"][0]["shape"]["shape"] == "cone"
      and sp["emits"][0]["shape"]["cone"] == [55.0, 1.2]
      and sp["emits"][0]["over"] == [0.02, 0.16]
      and sp["emits"][0]["rate"] == 180.0, sp["emits"][0])
check("spec: rate track baked to keys",
      sp["emits"][0]["curve"] and len(sp["emits"][0]["curve"]["keys"]) == 2,
      sp["emits"][0].get("curve"))
check("spec: bursts serialized",
      sp["emits"][1]["bursts"] == [[0.0, 26], [0.05, 40]], sp["emits"][1]["bursts"])
check("spec: spawn ranges + dir mode",
      sp["spawn"]["speed"] == [40.0, 80.0] and sp["spawn"]["dir"] == ["cone", 62.0]
      and sp["spawn"]["alpha0"] == [0.55, 1.0], sp["spawn"])
check("spec: age curves + color ramp",
      sp["age"]["color"][0][1] == "#ffe0a8" and sp["age"]["size"][1][2] == "",
      sp["age"])
check("spec: fields (gravity + collide)",
      sp["field"]["gravity"] == [0.0, -90.0, 0.0]
      and sp["field"]["collide"]["bounce"] == 0.38, sp["field"])
check("spec: render + light + at/on fires",
      sp["render"]["kind"] == "billboard" and sp["render"]["blend"] == "add"
      and sp["light"]["flicker"] == [26.0, 0.3]
      and sp["at_fires"][0]["fx"] == "maul_shock_ring"
      and sp["on_fires"][0]["inherit"] == "color", (sp["render"], sp["light"]))
check("spec: seconds = dur + longest tail",
      effect_seconds(d.effects["maul_ground_impact"]) == 2.2,
      effect_seconds(d.effects["maul_ground_impact"]))

SFX_V2 = """
soundbank foundry_snd_v2
  cue maul_impact dur=0.85 bus=combat variance=0.05,0.015,0.04
    layer body at=0 gain=0.9
      osc wave=noise:brown freq=90 sweep=exp
      env a=0.004 h=0.02 d=0.28 r=0.09
      filter type=low cutoff=900 q=0.9 env_amount=0.7 env_time=0.2
    layer clang at=0.01 gain=0.35 pan=-0.2
      osc wave=square freq=520 freq2=180 detune=8 unison=3 spread=0.4
      env a=0.002 h=0.01 d=0.12 r=0.2
    lfo l1 wave=sine rate=7 depth=0.3 target=gain
    mod env_body -> cutoff amount=0.6
    at 0.4 duckOther=0.5
"""
s = parse_bank_v2(SFX_V2, "sfx")
analyze_bank(s)
check("parse: v2 soundbank clean", not s.errors, s.errors)
cj = cue_json(s.cues["maul_impact"])
check("cue: json-safe + layers carry osc/env/filter/lfo",
      json.dumps(cj) is not None
      and cj["layers"][0]["wave"] == "noise:brown"
      and cj["layers"][0]["env"]["a"] == 0.004
      and cj["layers"][0]["filter"]["cutoff"] == 900.0
      and cj["layers"][1]["lfo"]["target"] == "gain", cj["layers"][0])
check("cue: mods + at-actions + variance + bus",
      cj["mods"][0]["dst"] == "cutoff"
      and cj["at_actions"][0]["action"] == "duckOther"
      and cj["variance"][0] == 0.05 and cj["bus"] == "combat", cj)
check("cue: seconds covers at + dur + release",
      cue_seconds(s.cues["maul_impact"]) > 0.4, cue_seconds(s.cues["maul_impact"]))

# ======================================================================
# 2. PAYLOADS - the pre-fix build shipped effects:[] for a pure-v2 bank
# ======================================================================
section("payloads: v2 banks + the model merge (the silent-empty fix)")

from studio.storage import StudioStorage

fence = chr(96) * 3
MIX = f"""
{fence}vfxbank foundry_fx_v2
  effect maul_ground_impact dur=1.1 seed=7 budget=220 cull=90
    emit cone=55,1.2 rate=180 over=0.02..0.16
    emit point count=26 at=0 burst=40@0.05
    spawn speed=40..80 dir=cone=62 size=0.7..1.6 life=0.5..1.1
          spin=-240..240 alpha0=0.55..1
    age alpha=curve=(0:1.0@smooth,0.55:0.9@out,1:0.0@in)
    age color=ramp=(0:#FFE0A8,0.15:#FF6A1A,1:#3A3F45)
    field gravity=(0,-90,0) drag=1.4
    field collide surface=ground bounce=0.38 friction=0.55
    render kind=billboard blend=add soft=1
    light color=#FF9A4D intensity=2.6 radius=14 flicker=26,0.3
    at 0.05 fire maul_shock_ring scale=1.0
    on death fire ember_rest inherit=color seed=78
  effect maul_shock_ring dur=0.5
    emit ring=0.2 rate=90 over=0.0..0.08
    spawn speed=60..95 dir=sphere size=1.0..2.4 life=0.25..0.4
    render kind=oriented blend=alpha
{fence}

{fence}soundbank foundry_snd_v2
  cue maul_impact dur=0.85 bus=combat variance=0.05,0.015,0.04
    layer body at=0 gain=0.9
      osc wave=noise:brown freq=90 sweep=exp
      env a=0.004 h=0.02 d=0.28 r=0.09
      filter type=low cutoff=900 q=0.9 env_amount=0.7 env_time=0.2
    layer clang at=0.01 gain=0.35 pan=-0.2
      osc wave=square freq=520 freq2=180 detune=8 unison=3 spread=0.4
      env a=0.002 h=0.01 d=0.12 r=0.2
    at 0.4 duckOther=0.5
{fence}

{fence}model maul_dummy
  bone body
    box from=(-5,0,-5) to=(5,14,5) color=#5a5f66
  animation slam loop=true
    key body t=0 rot=(0,0,0)
    key body t=0.5 rot=(-8,0,0)
    key body t=1 rot=(0,0,0)
    event hit t=0.5 fx=maul_ground_impact
    event hit t=0.5 sfx=maul_impact
{fence}
"""
tmp = tempfile.mkdtemp(prefix="verify_v44_")
st = StudioStorage(Path(tmp))
boot = st.intake_documents({"text": MIX, "mode": "assets", "dup": "copy"})
rows = boot.get("intake") or []
check("intake: 3 documents filed",
      len(rows) == 3 and all(r["status"] == "PASS" for r in rows),
      [(r.get("kind"), r.get("status")) for r in rows])

projects = st.get_bootstrap_state()["projects"]
vpid = next(p["id"] for p in projects.values() if p["name"] == "foundry_fx_v2")
spid = next(p["id"] for p in projects.values() if p["name"] == "foundry_snd_v2")
mpid = next(p["id"] for p in projects.values() if p["name"] == "maul_dummy")

vm = st.mesh_json(vpid, projects[vpid]["headCommitId"])
check("vfx payload: ok + kind", vm.get("ok") and vm.get("kind") == "vfx", vm.get("error"))
fx_rows = vm.get("effects") or []
check("vfx payload: BOTH effects listed (pre-fix shipped 0)",
      len(fx_rows) == 2, [e.get("name") for e in fx_rows])
row = next((e for e in fx_rows if e["name"] == "maul_ground_impact"), {})
check("vfx payload: row is gen v2 with the full spec",
      row.get("gen") == "v2" and row.get("spec")
      and row["spec"]["emits"] and row["spec"]["spawn"]["speed"] == [40.0, 80.0]
      and row["spec"]["light"]["color"] == "#ff9a4d"
      and row["spec"]["at_fires"][0]["fx"] == "maul_shock_ring", row.get("gen"))
check("vfx payload: honest seconds",
      row.get("seconds") == 2.2, row.get("seconds"))

sm = st.mesh_json(spid, projects[spid]["headCommitId"])
check("sfx payload: ok + kind", sm.get("ok") and sm.get("kind") == "sfx", sm.get("error"))
cue_rows = sm.get("cues") or []
check("sfx payload: the v2 cue is listed with its spec (pre-fix: silent)",
      len(cue_rows) == 1 and cue_rows[0].get("gen") == "v2"
      and cue_rows[0]["spec"]["layers"][0]["wave"] == "noise:brown"
      and cue_rows[0]["spec"]["layers"][1]["wave"] == "square"
      and cue_rows[0]["spec"]["layers"][1]["pan"] == -0.2,
      [(c.get("name"), c.get("gen")) for c in cue_rows])

mm = st.mesh_json(mpid, projects[mpid]["headCommitId"])
check("model payload: ok", mm.get("ok"), mm.get("error"))
check("model payload: fx2 merge names the bank effect",
      (mm.get("fx2") or {}).get("maul_ground_impact", {}).get("emits") is not None,
      list((mm.get("fx2") or {}).keys()))
check("model payload: sfx2 merge names the bank cue",
      (mm.get("sfx2") or {}).get("maul_impact", {}).get("layers") is not None,
      list((mm.get("sfx2") or {}).keys()))

# v1 banks unchanged: a v1 fx bank still ships resolved defs, no specs
V1 = f"""
{fence}vfxbank legacy_fx
  fx old_spark spark count=24 speed=70 color=#FFD34D
{fence}
"""
boot2 = st.intake_documents({"text": V1, "mode": "assets", "dup": "copy"})
projects2 = st.get_bootstrap_state()["projects"]
lp = next(p["id"] for p in projects2.values() if p["name"] == "legacy_fx")
lm = st.mesh_json(lp, projects2[lp]["headCommitId"])
lrows = lm.get("effects") or []
check("v1 bank: unchanged shape (def, no spec, gen v1)",
      len(lrows) == 1 and lrows[0]["gen"] == "v1"
      and lrows[0]["def"]["kind"] == "spark" and not lrows[0]["spec"], lrows)

# ======================================================================
# 3. THE STAND-IN IS RETIRED
# ======================================================================
section("stage: the sculpture is retired, the effects are the display")

stage = (UI / "05-stage-core.js").read_text()
check("stage: emitter stand-in is the anchor pad (no floating torus at y=8)",
      "OctahedronGeometry" in stage and "TorusGeometry(3.4" in stage
      and "TorusGeometry(6" not in stage, "sculpture geometry still present")
check("stage: pad flares through __fxPulse", "window.__fxPulse" in stage, "")
check("stage: clearStage clears the v2 engine", "FX2.clear()" in stage, "")
check("stage: rebuild notifies the showcase",
      "__fxShowcaseStageRebuilt" in stage, "")
check("stage: buildVfxEmitter name kept (the anchor builds there)",
      "buildVfxEmitter" in stage, "")

# ======================================================================
# 4. THE ENGINES + THE SHOWCASE + THE WIRING
# ======================================================================
section("engines: FX2 renders every statement; the showcase runs everywhere")

eng = (UI / "113-fx2-engine.js").read_text()
for token, why in [
    ("window.FX2", "the v2 renderer exists"),
    ("_shapePos", "emit shapes (point/sphere/ring/box/cone)"),
    ("dt * rate", "rate windows"),
    ("bursts", "burst scheduling"),
    ("_spawnDir", "dir modes (cone/sphere/axis/vec)"),
    ("age.size", "size curves"),
    ("age.color", "color ramps"),
    ("turbulence", "turbulence field"),
    ("vortex", "vortex field"),
    ("attract", "attract field"),
    ("collide", "ground collide"),
    ("buoyancy", "buoyancy field"),
    ("ribbon", "trail kinds render"),
    ("TRAIL_PTS", "trail line pool"),
    ("PointLight", "real dynamic lights"),
    ("at_fires", "scheduled child fires"),
    ("on_fires", "reaction child fires"),
    ("flipbook", "flipbook frames"),
    ("window.FX2Cue", "the v2 cue synth"),
    ("'brown'", "coloured noise"),
    ("createBiquadFilter", "filters"),
    ("createStereoPanner", "pan/spread"),
    ("variance", "variance jitter"),
    ("duckOther", "bus ducking"),
]:
    check(f"engine: {why}", token in eng, token)

sc = (UI / "114-fx-showcase.js").read_text()
for token, why in [
    ("window.__fxShowcaseTick", "the animate-loop door"),
    ("window.__fxShowcase", "the registry (rowOf/specOf/fireRow)"),
    ("api/mesh/", "sibling payloads through the mesh door"),
    ("orbitPos", "effects orbit the on-stage bank"),
    ("fxShowcaseOn", "the operator's persisted toggle"),
    ("VFX.spawnFx", "v1 rows still fire through the proven engine"),
    ("FX2Cue", "v2 cues remain reachable through the registry"),
]:
    check(f"showcase: {why}", token in sc, token)
# (2026.12.20-8) THE CONSENT LAW replaces the always-on rotisserie: the
# operator revoked "it fires on every asset kind" in so many words. The
# tick now runs ONLY on an explicitly-started rotation of the OPEN
# BANK (openBank() gate), SFX never plays by itself anywhere, and the
# one-shot preview is the bank-open click's own feedback.
check("showcase: CONSENT - the tick is gated on the OPEN BANK + explicit rotation",
      "function (dt)" in sc and "openBank()" in sc
      and "if (!FXSC.on) return 0;" in sc, "")
check("showcase: CONSENT - opening a bank previews ONE fire of its own first effect",
      "window.__fxShowcase.preview()" in sc and "fireOwn(0)" in sc, "")
check("showcase: CONSENT - SFX never plays by itself (no ambient cue block)",
      "FXSC.cueIdx" not in sc, "")

bar = (UI / "09-stage-bar.js").read_text()
check("wiring: the animate loop ticks FX2 + the showcase",
      "FX2.tick(dt)" in bar and "__fxShowcaseTick" in bar, "")
vfx = (UI / "52-vfx.js").read_text()
check("wiring: events resolve fx2 first, v1 after",
      "state.mesh.fx2" in vfx or "mesh.fx2" in vfx, "")
check("wiring: playSfx resolves sfx2",
      "sfx2" in vfx, "")
check("wiring: ONE toggle gates BOTH engines",
      "FX2.setFx" in vfx, "")
bt = (UI / "102-bank-tab.js").read_text()
check("wiring: the bank tab rows carry specs",
      "spec: e.spec" in bt, "")
check("wiring: the transport fires v2 specs through FX2",
      "FX2.play" in bt and "FX2Cue.playCue" in bt, "")
vc = (UI / "84-vfx-bank-card.js").read_text()
check("wiring: the card fires v2 specs + previews from them",
      "FX2.play(e.spec" in vc and "_vpDefFromSpec" in vc, "")
boot_js = (UI / "45-boot.js").read_text()
check("wiring: boot resumes the showcase from its setting",
      "__fxShowcase" in boot_js, "")
idx = (Path(ROOT) / "ui" / "index.html").read_text()
check("wiring: index.html loads 113 + 114 before boot",
      idx.index('src="ui/js/113-fx2-engine.js') < idx.index('src="ui/js/45-boot.js')
      and idx.index('src="ui/js/114-fx-showcase.js') < idx.index('src="ui/js/45-boot.js'), "")
from studio.http_api import BUILD_ID as _BUILD  # noqa: E402
check("wiring: version stamp bumped",
      # (2026.12.20-8) the stamp check pinned the RUNNING build.
      # (2026.12.23-7) it READS it now: parity with the current
      # BUILD_ID, not a literal that goes stale every round.
      _BUILD in idx and f"window.DB_BUILD = '{_BUILD}'" in idx, "stale stamp")

for f in ("113-fx2-engine.js", "114-fx-showcase.js", "05-stage-core.js",
          "09-stage-bar.js", "52-vfx.js", "84-vfx-bank-card.js",
          "102-bank-tab.js", "45-boot.js"):
    r = subprocess.run(["node", "--check", str(UI / f)],
                       capture_output=True, text=True)
    check(f"syntax: node --check {f}", r.returncode == 0, r.stderr[:200])

# ======================================================================
print()
print(f"PASS {len(PASS)}  FAIL {len(FAIL)}")
for f in FAIL:
    print("  " + f)
sys.exit(1 if FAIL else 0)
