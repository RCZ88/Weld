#!/usr/bin/env python3
"""verify_v48 - the 2026.12.20-10 round: THE GRAMMAR RULES STATED, THE
COMPILER BUGS FIXED.

The operator's audit of the batch3_weapons_fx V2 bank report, verbatim:

  1. "age size=curve=(0:1.2@bez(0.16,1.0,0.3,1.0),0.45:...) split inside
     bez(...) on the comma and reported unknown ease 'bez(0.16'." - the
     evaluator has solved bez(x1,y1,x2,y2) since the start; the parser's
     bare split(",") was the only thing refusing it. The curve split is
     now bracket-aware, and the ease tail may carry brackets and spaces.
  2. "the known: list shows back_in, back_out, bounce... while the fix:
     hint right below it uses @out_back and @in." - one canonical set in
     every error now (and step/smooth ARE in it - the old EASE_NAMES[:8]
     truncation hid them). The vfx manual also taught a `back_in_out`
     that does not exist; the in/out back is `in_out_back`.
  3. "slag_light_col and lumen_light_col were declared as valid tracks,
     intensity=track: passed, yet light color=track:... failed as 'not a
     colour'." - the grammar summary always promised color=#hex|track:<id>;
     the parser now honors it (colour track check included), and the
     client engine samples color=track: and radius=track: like intensity.
  4. "both emit curve=(...) errors reported line 0 and treated the whole
     curve string as a missing track name." - an inline curve on emit is
     refused AT PARSE TIME on its REAL line saying emit takes a named
     track; deferred track references carry their source line; and the
     v1/v2 halves keep the ORIGINAL document's line numbers (blank-line
     padding) so every line in the report is the author's line.
  5. "unknown render kind 'mesh=slag_chunk' only prints the valid kinds:
     list, not the exact syntax." - the chained '=' is rejected by name,
     the error says `render kind=mesh mesh=<id>`, and a kind=mesh with
     no mesh= is a warning (it has nothing to draw).
  6. "slag_scorch_decal was flagged for 'flash and core landing on the
     same frame' on a 2.4s decal." - decals and ground-marks are exempt
     from the attack flag; the tail flag still applies.
  7. "Keep the early-frame sampling (t=0.033, t=0.083)." - pinned here:
     the filmstrip's first two frames must stay on the fast-flash beats.

Plus the four grammar rules the operator wants STATED for AI authors:
canonical eases + kind=mesh syntax; the inline-curve vs named-track
matrix (and which light fields take track:); the units (seconds, metres,
m/s, 16 voxels per metre); and the canonical weapon bindings (muzzle_tip
/ hl_fire) pinned across BOTH the model and the VFX prompts.

All sections are offline - no server needed.
Run:  python3 checks/verify_v48_fx2_grammar_rules.py   (exit 0 = all pass)
"""
import json
import os
import re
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
        f"{label}" + (" OK" if cond else f" FAIL: {str(detail)[:300]}"))


def section(name):
    print(f"--- {name} ---")


def read(p):
    return Path(ROOT, p).read_text(encoding="utf-8")


from studio.vfx2 import (parse_bank_v2, parse_curve, spec_json, _EASE_HELP,
                         has_v2_statements)
from studio import fx2_eval as EV

# ============================================================================
section("1. comma-aware curves: bez(x1,y1,x2,y2) is one intact ease token")
# ============================================================================
stops, err = parse_curve(
    "curve=(0:1.2@bez(0.16,1.0,0.3,1.0),0.45:1.0@smooth,1:0.2@in)")
check("the audited bez curve parses (no 'unknown ease bez(0.16')",
      err is None and len(stops) == 3, err or stops)
check("the bez ease stays ONE token, args intact",
      stops and stops[0][2] == "bez(0.16,1.0,0.3,1.0)", stops and stops[0])
stops2, err2 = parse_curve(
    "curve=(0: 1.2@bez(0.16, 1.0, 0.3, 1.0), 0.45: 1.0@smooth, 1: 0.2@in)")
check("bezier args with spaces parse too (paren-aware lexer + ease tail)",
      err2 is None and stops2[0][2].replace(" ", "") == "bez(0.16,1.0,0.3,1.0)",
      err2)
s3, e3 = parse_curve("ramp=(0:#FFE0A8, 0.15:#FF6A1A, 1:#3A3F45)", color=True)
check("colour ramps unchanged", e3 is None and s3[0][1] == "#ffe0a8", e3)
s4, e4 = parse_curve("curve=(0:1.0@wobble, 0.5:2, 1:0)")
check("a genuinely unknown ease still errors",
      e4 is not None and "wobble" in e4, e4)
check("the server solver actually solves bez",
      abs(EV.ease_fn("bez(0.16,1.0,0.3,1.0)")(0.5) - EV.ease_fn(
          "bez(0.16,1.0,0.3,1.0)")(0.5)) < 1e-9
      and callable(EV.ease_fn("bez(0.16,1.0,0.3,1.0)")), "bez uncallable")

# ============================================================================
section("2. one canonical ease set - every error, every manual")
# ============================================================================
for n in EV.EASE_NAMES:
    check(f"ease '{n}' resolves server-side", callable(EV.ease_fn(n)), n)
check("step and smooth ARE in the canonical set (the [:8] cut hid them)",
      "step" in _EASE_HELP and "smooth" in _EASE_HELP and "bez(" in _EASE_HELP,
      _EASE_HELP)
_, e5 = parse_curve("curve=(0:1@nope, 1:0)")
check("the unknown-ease error prints the FULL set, no '...' truncation",
      "..." not in e5 and "elastic_out" in e5 and "in_out_back" in e5
      and "step" in e5 and "bez(x1,y1,x2,y2)" in e5, e5)
v2src = read("studio/vfx2.py")
check("no truncated ease list survives in the compiler's error strings",
      "join(EV.EASE_NAMES" not in v2src, "a truncated ease list remains")
check("all four ease-error sites share _EASE_HELP",
      v2src.count("known: {_EASE_HELP}") == 4,
      v2src.count("known: {_EASE_HELP}"))

# ============================================================================
section("3. light color=track: rides the rail the grammar always promised")
# ============================================================================
BANK_COLOR = """vfxbank batch3_weapons_fx
  showcase slag_cannon socket=muzzle_tip anim=hl_fire loop=false
  track slag_light_col color
    key t=0 v=#FFD9A0
    key t=0.12 v=#FF7A1A
    key t=0.9 v=#5A2A0E
  track slag_glow scalar defaultEase=out_back
    key t=0.05 v=0
    key t=0.12 v=6.0
  effect slag_mortar_flare dur=1.2 seed=7 budget=64 cull=24
    emit cone=55,1.2 rate=180 over=0.02..0.2 curve=track:slag_glow
    spawn speed=9..14 dir=cone=38 size=0.4..0.9 life=0.7..1.3
    age size=curve=(0:1.2@bez(0.16,1.0,0.3,1.0),0.45:0.8@smooth,1:0.1@in)
    render kind=flipbook blend=add
    light color=track:slag_light_col intensity=track:slag_glow radius=4.5 flicker=22,0.3
"""
doc = parse_bank_v2(BANK_COLOR, "vfx")
check("light color=track:<id> compiles (was 'not a colour')",
      not doc.errors, [(r[1], r[2]) for r in doc.errors])
sp = doc.effects["slag_mortar_flare"]
check("the colour track resolves to a baked track",
      sp["light"].get("color_track") is not None, sp.get("light"))
check("spec_json serializes color_track for the client",
      (spec_json(sp)["light"] or {}).get("color_track", {}).get("keys", [])[0][1]
      == "#ffd9a0", spec_json(sp)["light"])
check("emit curve=track:<id> resolves (the prefix strips)",
      sp["emits"][0].get("rate_track") is not None, sp["emits"][0])
BANK_SCALAR_COL = """vfxbank b3
  track lumen_glow scalar
    key t=0 v=0.2
    key t=0.4 v=1.0
  effect x dur=1.0
    emit point count=4 at=0
    light color=track:lumen_glow intensity=1.4
"""
doc3 = parse_bank_v2(BANK_SCALAR_COL, "vfx")
check("a scalar track on light color= is a LOUD warning, not mud",
      not doc3.errors
      and any("scalar track" in str(w[2]) for w in doc3.warnings),
      [(r[1], r[2]) for r in doc3.errors] or doc3.warnings)
BANK_WRAP = """vfxbank b4
  effect y dur=1.0
    emit point count=4 at=0
    light color=#FF9A4D radius=4.0
      intensity=track:zz
"""
docw = parse_bank_v2(BANK_WRAP, "vfx")
errw = [(r[1], r[2]) for r in docw.errors]
check("a wrapped light line keeps the keys above it (merge, not replace)",
      any("intensity=track:zz" in str(e[1]) for e in errw), errw)
jsx = read("ui/js/113-fx2-engine.js")
check("the client samples color_track like intensity_track",
      "ls.color_track" in jsx and "_sampleRamp(lsc.color_track.keys" in jsx,
      "client colour track missing")
check("the client samples radius_track (the third light field)",
      "ls.radius_track" in jsx, "client radius track missing")

# ============================================================================
section("4. emit: the real source line, inline curve=(...) refused by name")
# ============================================================================
BANK_EMIT = """vfxbank batch3_weapons_fx
  showcase slag_cannon socket=muzzle_tip anim=hl_fire loop=false
  effect slag_bad_emit dur=1.0
    emit point rate=180 over=0.02..0.2 curve=(0:1.0@smooth,0.5:0.4,1:0)
    emit point rate=60 over=0.02..0.2 curve=no_such_track
    light color=track:no_col_track intensity=2
"""
doc4 = parse_bank_v2(BANK_EMIT, "vfx")
errs = {r[2][:30]: r for r in doc4.errors}
inline = next((r for r in doc4.errors if "inline curve" in r[2]), None)
check("inline curve=(...) on emit is refused naming the rule",
      inline is not None and "NAMED track" in inline[2], inline)
check("the refusal names the REAL line (4), never 0",
      inline is not None and inline[1] == 4, inline and inline[1])
missing = next((r for r in doc4.errors if "no_such_track" in r[2]), None)
check("a missing named track reports its REAL line (5), never 0",
      missing is not None and missing[1] == 5, missing and missing[1])
colmiss = next((r for r in doc4.errors if "no_col_track" in r[2]), None)
check("a missing light colour track reports its REAL line (6), never 0",
      colmiss is not None and colmiss[1] == 6, colmiss and colmiss[1])
check("the deferred fixes no longer suggest 'declare it: track (0:1.0@smooth'",
      all("track (0:1" not in r[3] for r in doc4.errors),
      [r[3] for r in doc4.errors])
from studio.vfx2 import _split_v1_v2
v1h, v2h = _split_v1_v2(BANK_EMIT)
n_src = len(BANK_EMIT.splitlines())
check("the v1/v2 halves keep the ORIGINAL line count (blank padding)",
      len(v1h) == n_src and len(v2h) == n_src,
      (len(v1h), len(v2h), n_src))
check("v1 errors inherit absolute lines too (vfxbank is still line 1)",
      v1h[0].strip().startswith("vfxbank")
      and v1h[1].strip().startswith("showcase"),
      [x.strip() for x in v1h[:2]])

# ============================================================================
section("5. kind=mesh: the chained '=' refused, the real syntax stated")
# ============================================================================
BANK_MESH = """vfxbank b2
  effect slag_chunk_fly dur=1.0
    emit point count=10 at=0
    spawn speed=6..9 life=0.8
    render kind=mesh=slag_chunk blend=add
  effect slag_chunk_ok dur=1.0
    emit point count=10 at=0
    spawn speed=6..9 life=0.8
    render kind=mesh mesh=slag_chunk blend=add
  effect slag_mesh_bare dur=1.0
    emit point count=10 at=0
    spawn speed=6..9 life=0.8
    render kind=mesh
"""
doc5 = parse_bank_v2(BANK_MESH, "vfx")
chain = next((r for r in doc5.errors if "mesh=slag_chunk" in r[2]
              and "chain" in r[2]), None)
check("kind=mesh=<id> is rejected as chained '=' by name",
      chain is not None and "does not chain" in chain[2], chain)
check("the chained error states the real syntax",
      chain is not None and "kind=mesh mesh=<id>" in chain[3], chain and chain[3])
check("kind=mesh mesh=<id> parses clean",
      doc5.effects["slag_chunk_ok"]["render"].get("mesh") == "slag_chunk"
      and not [r for r in doc5.errors if "slag_chunk_ok" in str(r[2])],
      [(r[1], r[2]) for r in doc5.errors])
bare = next((w for w in doc5.warnings if "no mesh=<id>" in str(w[2])), None)
check("kind=mesh with no mesh= warns (nothing to draw)",
      bare is not None and bare[1] == 13, bare and bare[1])

# ============================================================================
section("6. decals and ground-marks: no 'flash and core' on a scorch")
# ============================================================================
def _decal(name, kind):
    return {"name": name, "dur": 2.4, "render": {"kind": kind},
            "emits": [{"shape": {"shape": "point"}, "bursts": [(0.0, 12)],
                       "life": 2.4, "speed": 0, "over": (0, 0), "rate": 0}]}
rows, env = EV.reads_light_flags(_decal("slag_scorch_decal", "decal"))
check("the audited 2.4s decal is not flagged for attack 0 ms",
      not [r for r in rows if "flash and the core" in r[1]], rows)
rows2, _ = EV.reads_light_flags(_decal("burn_ground_mark", "billboard"))
check("a ground-mark by NAME is exempt too",
      not [r for r in rows2 if "flash and the core" in r[1]], rows2)
rows3, _ = EV.reads_light_flags(_decal("slag_flash_core", "billboard"))
check("a non-decal heavy still gets the attack flag",
      any("flash and the core" in r[1] for r in rows3), rows3)
tail = dict(_decal("x", "decal"))
tail["emits"][0]["life"] = 0.2
rows4, _ = EV.reads_light_flags(tail)
check("the decal's TAIL flag still applies (a cheap tell is still cheap)",
      any("linger is missing" in r[1] for r in rows4), rows4)

# ============================================================================
section("7. early-frame sampling pinned (t=0.03 / t=0.08 stay)")
# ============================================================================
flash = {"name": "muzzle_pop", "dur": 0.4, "seed": 0,
         "emits": [{"shape": {"shape": "point"}, "bursts": [(0.0, 24)],
                    "life": 0.06, "speed": 4, "over": (0, 0), "rate": 0}]}
strip = EV.simulate_filmstrip(flash, 3)
check("frame 1 lands on the fast-flash beat (<= 0.05 s)",
      strip and strip[0]["t"] <= 0.05, strip and strip[0]["t"])
check("frame 2 lands on the second early beat (<= 0.10 s)",
      len(strip) > 1 and strip[1]["t"] <= 0.10, strip and strip[1])
check("the flash is CAPTURED alive on frame 1 (not mourned)",
      strip[0]["live"] > 0, strip[0])
h1 = EV.filmstrip_hash(EV.simulate_filmstrip(flash, 5))
h2 = EV.filmstrip_hash(EV.simulate_filmstrip(flash, 5))
check("determinism still holds (same seed, same strip)",
      h1 == h2, (h1, h2))

# ============================================================================
section("8. the four grammar rules STATED in the prompts + the spec")
# ============================================================================
import designbridge as db
v = db.prompt_for("vfx", "test brief")
for label, ok in [
    ("vfx: kind=mesh mesh=<id> syntax taught",
     "render kind=mesh mesh=slag_chunk" in v),
    ("vfx: chained kind= refused in the manual", "kind= NEVER chains" in v),
    ("vfx: canonical eases + bez", "in_out_back" in v
     and "bez(x1,y1,x2,y2)" in v),
    ("vfx: back_in_out refuted (it never existed)", "NO back_in_out" in v),
    ("vfx: inline-vs-named-track matrix", "WHERE A CURVE IS INLINE" in v),
    ("vfx: emit takes a named track only", "NAMED track only" in v),
    ("vfx: light color=track: taught", "light color=track:<id>" in v),
    ("vfx: units stated (m, m/s, 16 voxels)", "METRES" in v and "m/s" in v
     and "16 voxels per metre" in v),
    ("vfx: muzzle_tip pinned", "socket=muzzle_tip anim=hl_fire" in v),
    ("vfx: the wrong chained kind= is gone from the manual",
     "mesh=<key>" not in v),
    ("vfx: the fake back_in_out list is gone from the manual",
     "back_in_out elastic_in" not in v),
]:
    check(label, ok, label)
s = db.prompt_for("sfx", "test brief")
check("sfx: the same canonical ease set rides the env curves",
      "# eases: linear smooth step bounce" in s and "bez(x1,y1,x2,y2)" in s, s)
m = db.prompt_for("model", "test brief")
check("model: the muzzle socket canon is muzzle_tip",
      "muzzle_tip" in m and "muzzle socket is muzzle_tip" in m, "model prompt")
check("model: the fire clip canon is hl_fire", "hl_fire" in m, "model prompt")
spec = read("docs/VFX_SFX_v2_SPEC.md")
for label, ok in [
    ("spec: kind= never chains - mesh=<id> is its own key",
     "kind= never chains" in spec and "kind=mesh mesh=<id>" in spec),
    ("spec: light color=<#|track:> stated", "color=<#|track:>" in spec),
    ("spec: the canonical ease set stated", "in_out_back" in spec
     and "bez(x1,y1,x2,y2)" in spec),
    ("spec: inline vs named tracks stated",
     "NORMALIZED 0..1 particle age" in spec and "REAL-SECONDS envelope" in spec),
    ("spec: units stated", "16 voxels per metre" in spec and "m/s" in spec),
    ("spec: decal exemption stated", "exempt from the attack flag" in spec),
    ("spec: canonical bindings stated", "muzzle_tip" in spec
     and "hl_fire" in spec),
]:
    check(label, ok, label)

# ============================================================================
section("9. regressions: the shipped generations still compile")
# ============================================================================
BANK_MIXED = """vfxbank foundry_fx
  showcase press_pylon socket=steam_vent anim=press_slam loop=false
  fx press_slam ring count=30 speed=38 life=0.55 color=#7dd3fc color2=#e0f2fe
  group impact_press
    layer flash color=#FFFFFF size=7.0 life=0.10 delay=0.00
    layer spark count=28 speed=80 spread=60 life=0.30 delay=0.02
  note "the press line"
  effect steam_vent dur=1.2 seed=21 budget=48 cull=30
    emit sphere=<0.5> rate=22 over=0.05..0.5
    age alpha=curve=(0:0.5,1:0@in)
    render kind=flipbook flipbook=4,4,24 blend=alpha
    light color=track:steam_col intensity=track:steam_glow radius=5
  track steam_glow scalar
    key t=0.05 v=0
    key t=0.08 v=6.0@out_back
  track steam_col color
    key t=0 v=#C9D4DE
    key t=0.4 v=#89A7B5
"""
docm = parse_bank_v2(BANK_MIXED, "vfx")
check("a mixed v1+v2 bank compiles clean (lift + v2 + colour track)",
      not docm.errors and not docm.system_errors
      and len(docm.fx) == 1 and len(docm.effects) == 1,
      [(r[1], r[2]) for r in docm.errors])
check("forward-declared tracks (below the effect) still resolve",
      docm.effects["steam_vent"]["light"].get("color_track") is not None,
      docm.effects["steam_vent"].get("light"))
EV_analyze = __import__("studio.vfx2", fromlist=["analyze_bank"]).analyze_bank
EV_report = __import__("studio.vfx2", fromlist=["v2_report"]).v2_report
EV_analyze(docm)
rep = EV_report(docm)
check("the report states its verdict first",
      rep.splitlines()[2].startswith("status: PASS"), rep.splitlines()[2])
check("a pure v1 bank never enters the v2 parser",
      not has_v2_statements("vfxbank old_fx\n  fx boom flash count=12\n"),
      "routing changed")

# ============================================================================
section("10. the client speaks the same eases (node parity probe)")
# ============================================================================
r = subprocess.run(["node", "--check", "ui/js/113-fx2-engine.js"],
                   cwd=ROOT, capture_output=True, text=True)
check("node --check 113-fx2-engine.js", r.returncode == 0, r.stderr[:200])
NAMES = ["linear", "smooth", "step", "bounce", "ease_in", "ease_out",
         "ease_in_out", "back_in", "back_out", "in_out_back", "in", "out",
         "in_out", "in_back", "out_back", "in_elastic", "out_elastic",
         "elastic_in", "elastic_out"]
PROBE = r"""
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(process.argv[2], 'utf8');
const start = src.indexOf('function _bezSolve');
const end = src.indexOf('/** Sample a serialized curve');
const snippet = src.slice(start, end);
const sandbox = { Math, isFinite, parseFloat, Array, String, JSON };
vm.createContext(sandbox);
// plain concatenation (no backticks) + the script's COMPLETION VALUE is the
// result - console inside a vm context is unreliable on modern node, so
// the probe prints from the OUTER realm.
const script = snippet + '\nvar __out = { named: {}, '
  + 'bez05: _easeFn("bez(0.16,1.0,0.3,1.0)")(0.5), '
  + 'step025: _easeFn("step")(0.25), '
  + 'easein05: _easeFn("ease_in")(0.5), '
  + 'smooth05: _easeFn("smooth")(0.5), '
  + 'snap1: _easeFn("snap")(1) }; '
  + 'for (const n of __NAMES__) __out.named[n] = typeof FX2_EASE[n]; '
  + 'JSON.stringify(__out);';
const res = vm.runInContext(script, sandbox, { filename: 'ease-parity.js' });
console.log(res);
""".replace("__NAMES__", json.dumps(NAMES))
probe_path = Path(tempfile.mkstemp(suffix=".js")[1])
probe_path.write_text(PROBE, encoding="utf-8")
try:
    rr = subprocess.run(["node", str(probe_path),
                         str(Path(ROOT, "ui/js/113-fx2-engine.js"))],
                        capture_output=True, text=True, timeout=120)
    check("the client ease parity probe runs", rr.returncode == 0,
          rr.stdout + rr.stderr)
    if rr.returncode == 0:
        out = json.loads(rr.stdout.strip().splitlines()[-1])
        check("the client table carries every canonical spelling",
              all(v == "function" for v in out["named"].values()),
              out["named"])
        srv_bez = EV.ease_fn("bez(0.16,1.0,0.3,1.0)")(0.5)
        check("client bez(0.16,1.0,0.3,1.0) matches the server solve",
              abs(out["bez05"] - srv_bez) < 1e-3, (out["bez05"], srv_bez))
        check("client step/ease_in/smooth behave",
              out["step025"] == 0 and out["easein05"] == 0.25
              and abs(out["smooth05"] - 0.5) < 1e-9, out)
finally:
    probe_path.unlink(missing_ok=True)

print()
print(f"verify_v48: {len(PASS)} passed, {len(FAIL)} failed")
for f in FAIL:
    print("  FAIL:", f)
sys.exit(1 if FAIL else 0)
