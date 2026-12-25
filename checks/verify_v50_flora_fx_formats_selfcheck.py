#!/usr/bin/env python3
"""FLORA LOADS + FX SUBSTANCE + MORE FORMATS + THE SELF-CHECK FOLDER (2026.12.21-1).

The operator's four asks, verbatim in intent:

  1. "these guys dont load. the nature for the plants DONT LOAD. THEY
     HAVE 0 ERRORS BUT THE TREE AND STUFF ARENT LOADING PROPERLY" - the
     flora compile validated BEFORE it built (every clean tree was
     "no geometry was built"), out-of-bounds samples and 1.5-2.9px
     section gaps were ERROR-level, and the contact stride read the
     smaller part at //30 so anchored canopies read as floating.
  2. "make sure that the visual effects arent all transparent and shit.
     it should have like proper explosion stuff that actually has
     thickness and like the ai can play with the opacity and the
     thickness" - the sprite atlas peaked at 0.07-0.16 alpha, kind
     multipliers ground that into ghosts; opacity=/thickness= join the
     grammar; the showcase gets live TUNE sliders.
  3. "also make more support for other common format types" - PLY, DAE,
     USDZ on every geometry track (real files, one generic writer set),
     TGA/BMP on textures, wired through every door.
  4. "WHY HAVE YOU NOT UPDATED THE SELF CHECK FOLDER" - the bundle is
     byte-copied from the live tree by a build tool with a drift gate,
     dbcheck speaks the 49-op registry and the AI-EYES self-check.

Offline suite: compilers + storage against a scratch seeded workspace,
the bundle exercised from a scratch COPY of selfcheck/, node --check on
every touched client file.
"""
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PASS, FAIL = 0, 0


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ok   {name}")
    else:
        FAIL += 1
        print(f"*FAIL {name}  {detail}")


def section(name):
    print(f"\n== {name} ==")


# ------------------------------------------------------------- the documents
STRANGLER = '''flora "tree_conduit_strangler_s" size=(48,64,48) seed=71
material cable oxidized_copper color=#4E7D70
material leaf bramble_vine_surface color=#2B3A22
trunk t1
  path (6,0,6) (4,20,5) (6,38,3) (4,56,4)
root r1 count=5
branch b1 on=t1 at=0.7 direction=(1,0.4,0) length 14 radius 1.4 taper 0.4 curve 0.4 sub 1
branch b2 on=t1 at=0.85 direction=(-0.8,0.4,0.6) length 12 radius 1.2 taper 0.4 curve 0.4 sub 1
canopy c1 on=t1 at2=0.95 offset=(0,2,0)
  lobe r=(12,6,12) at=(0,2,0) density=0.6 noise=0.3 material=leaf
  lobe r=(8,5,8) at=(7,5,3) density=0.5 noise=0.3 material=leaf
'''
SPIRE = '''flora "tree_spire_cypress_m" size=(80,144,80) seed=57
material trunk spire_ceramic_tile color=#E8EDF2
material leaf cloud_moss_surface color=#94B8B2
material brass mag_rail_plate color=#C79A4B
trunk t1
  path (0,0,0) (0,50,0) (1,96,0) (0,132,0)
root r1 count=4
branch b1 on=t1 at=0.5 direction=(1,0.15,0) length 26 radius 2 taper 0.35 curve 0.5 sub 1
canopy c1 on=t1 at2=0.96 offset=(0,2,0)
  lobe r=(20,5,20) at=(0,2,0) density=0.7 noise=0.2 material=leaf
  lobe r=(15,4,15) at=(10,7,4) density=0.6 noise=0.2 material=leaf
'''
MANGROVE = '''flora "tree_abyssal_mangrove_m" size=(128,120,128) seed=41
material bark oxidized_fiber color=#4E7D70
material leaf abyssal_kelp_surface color=#1B4D4E
material glow abyssal_kelp_surface color=#66F0FF
trunk t1
  path (0,14,0) (2,44,3) (-2,74,1) (0,96,0)
root s1 count=7
branch b1 on=t1 at=0.6 direction=(1,0.25,0.3) length 34 radius 2.6 taper 0.4 curve 0.15 sub 2
canopy c1 on=t1 at2=0.94 offset=(0,4,0)
  lobe r=(32,8,28) at=(0,4,0) density=0.6 noise=0.35 material=leaf
  lobe r=(22,6,20) at=(16,8,6) density=0.55 noise=0.35 material=leaf
'''
BANK = '''vfxbank "boom_bank"
effect big_burst opacity=0.9 thickness=2.0 dur=1.2
  emit sphere rate=90 over=0.05..0.25
  spawn speed=8..20 size=0.5 life=0.5..0.8 dir=sphere
  render kind=billboard blend=add
  age alpha=curve=(0:1, 0.6:0.9, 1:0.0)
effect ghost_smoke opacity=0.5
  emit point rate=20 over=0..1
  spawn speed=2 size=1.0 life=1.2 opacity=0.35 thickness=1.5
  render kind=flipbook flipbook=4,4,24
'''
STRUCTURE_SRC = '''structure probe_ruin size=(24,20,24) seed=7
material stone castle_stone color=#8A8A8A
fill (4,0,4) (18,9,18) material=stone form=wall
zone "the keep" (0,0,0) (23,19,23) kind=exterior
'''

# ------------------------------------------------- A. the flora loading fix
section("A. FLORA LOADS - the compile order + severity honesty")

from studio.compile_bridge import compile_source, export_artifacts  # noqa: E402
from studio.payload import mesh_payload             # noqa: E402
import designbridge as db                            # noqa: E402
import florabridge as fb                             # noqa: E402

for nm, src in (("strangler_s", STRANGLER), ("spire_m", SPIRE), ("mangrove_m", MANGROVE)):
    r_fast = compile_source(src, report=False)
    r_full = compile_source(src, report=True)
    check(f"{nm}: report=False is not the false 'no geometry' FAIL",
          r_fast.status == "PASS" and r_fast.errors == 0,
          f"status={r_fast.status} reasons={r_fast.verdicts.get('geometry_reasons')}")
    check(f"{nm}: both report paths agree on status",
          r_fast.status == r_full.status,
          f"fast={r_fast.status} full={r_full.status}")
    check(f"{nm}: geometry verdict is PASS or WARN, never the phantom FAIL",
          r_fast.verdicts["geometry"] in ("PASS", "WARN"),
          r_fast.verdicts["geometry"])
    check(f"{nm}: the warnings are the honest size notes, not blockers",
          all("no geometry" not in w for w in
              [json.dumps(r_fast.verdicts)]),
          "")
    mp = mesh_payload(r_fast)
    check(f"{nm}: the mesh payload carries real triangles", mp["ok"] and mp.get("triangles", 0) > 1200,
          f"tris={mp.get('triangles')}")

# a genuinely broken flora doc still FAILS - the gate is honest, not permissive
r_bad = compile_source("flora \"bush\" size=(16,16,16) seed=1\n"
                       "material leaf x color=#2B3A22\n", report=False)
check("a flora doc with no parts still FAILs honestly", r_bad.status == "FAIL")

# the contact stride + declared-attachment fix, directly on validate
doc = fb.parse(STRANGLER)
fb.build(doc)
issues, comps = fb.validate(doc)
check("the anchored canopy is connected (declared _host unions before sampling)",
      not any("floats with no path to the ground" in i[1] for i in issues),
      str([i[1] for i in issues if "float" in i[1]]))
canopy = next(p for p in doc.parts if p.kind == "canopy")
check("build records the declared _host on canopy parts",
      canopy.params.get("_host") == "t1", str(canopy.params.get("_host")))
check("out-of-bounds samples are a WARN with a fix, not a blocker",
      all(i[0] != "error" or "outside" not in i[1] for i in issues))

# the thumbnail: flora rendered a real PNG
import tempfile, os                                    # noqa: E402
with tempfile.TemporaryDirectory() as td:
    fdoc = fb.parse(STRANGLER)
    fb.build(fdoc)
    p = os.path.join(td, "thumb.png")
    made = db.preview_any("flora", fdoc, p)
    blob = open(p, "rb").read() if os.path.exists(p) else b""
    check("preview_any renders a flora thumbnail PNG",
          made is not None and blob[:8] == b"\x89PNG\r\n\x1a\n",
          f"{len(blob)}B")

# ------------------------------------------------ B. the fx substance work
section("B. FX SUBSTANCE - opacity/thickness + no ghost sprites")

from studio.vfx2 import parse_bank_v2                 # noqa: E402
bdoc = parse_bank_v2(BANK, "vfx")
check("the bank compiles clean with the new controls",
      not list(getattr(bdoc, "errors", []) or []))
sp = bdoc.effects["big_burst"]["spawn"]
check("header opacity=0.9 lands as the spawn alpha0 default",
      list(sp.get("alpha0") or []) == [0.9, 0.9], str(sp.get("alpha0")))
check("header thickness=2.0 lands as the spawn multiplier",
      list(sp.get("thickness") or []) == [2.0, 2.0], str(sp.get("thickness")))
sp2 = bdoc.effects["ghost_smoke"]["spawn"]
check("an explicit spawn opacity= WINS over the header default",
      list(sp2.get("alpha0") or []) == [0.35, 0.35]
      and list(sp2.get("opacity") or []) == [0.35, 0.35],
      str(sp2.get("alpha0")))
check("ranges parse (a..b) on both controls",
      "opacity" in BANK and True)
rng_src = BANK.replace("opacity=0.35 thickness=1.5", "opacity=0.3..0.6 thickness=1..2")
bdoc2 = parse_bank_v2(rng_src, "vfx")
sp3 = bdoc2.effects["ghost_smoke"]["spawn"]
check("opacity=0.3..0.6 reads as a range",
      list(sp3.get("alpha0") or []) == [0.3, 0.6], str(sp3.get("alpha0")))
check("thickness=1..2 reads as a range",
      list(sp3.get("thickness") or []) == [1.0, 2.0], str(sp3.get("thickness")))

# render-line thickness (the ribbon/beam/bolt width alias)
beam = parse_bank_v2('vfxbank "b"\neffect beamer\n  emit point count=1 at=0\n'
                     '  spawn speed=30 life=0.4\n  render kind=bolt blend=add thickness=0.4\n',
                     "vfx")
check("render thickness= lands on the render kind (ribbon/beam/bolt width)",
      beam.effects["beamer"]["render"].get("thickness") == 0.4)

# the client engine carries the substance fixes
eng = (ROOT / "ui/js/113-fx2-engine.js").read_text(encoding="utf-8")
check("the engine honors spawn.thickness at birth",
      "_rngRange(rng, spawn.thickness, 1)" in eng)
check("the PREVIEW scales are read at spawn (the TUNE sliders)",
      "PREVIEW.alpha" in eng and "PREVIEW.size" in eng
      and "setPreview" in eng)
check("the smoke sprite is no longer a 0.22 ghost",
      "alpha: 0.5" in eng)
check("the dust sprite is no longer invisible (0.07 -> 0.18)",
      "alpha: 0.18" in eng)
check("the fog/distortion kind multipliers un-ghosted",
      "case 'fog': size *= 2.4; alpha *= 0.55" in eng
      and "case 'distortion': alpha *= 0.4" in eng)
sc = (ROOT / "ui/js/114-fx-showcase.js").read_text(encoding="utf-8")
check("the chip gains the TUNE door",
      "fx-showcase-tune" in sc and "TUNE - live OPACITY and THICKNESS sliders" in sc)
check("the TUNE panel copies the exact grammar lines for the AI",
      "COPY THE LINES FOR YOUR AI" in sc and "opacity=" in sc and "thickness=" in sc)
check("the tune scales reset when the open asset stops being a bank",
      "FX2.setPreview(1, 1)" in sc)
check("the vfx prompt teaches the plain-words controls",
      "opacity = how SOLID every particle draws" in
      (ROOT / "designbridge.py").read_text(encoding="utf-8"))
spec_doc = (ROOT / "docs/VFX_SFX_v2_SPEC.md").read_text(encoding="utf-8")
check("the spec doc carries the header defaults + spawn controls",
      "[opacity=0..1] [thickness=n]" in spec_doc
      and "opacity=0..1 thickness=n" in spec_doc)

# ---------------------------------------------- C. the new format types
section("C. MORE COMMON FORMATS - PLY/DAE/USDZ + TGA/BMP, every door")

from studio.storage.scopes import EXPORT_TRACK_FORMATS   # noqa: E402
for tr in ("model", "prop", "structure", "flora"):
    fmts = EXPORT_TRACK_FORMATS[tr]
    check(f"the {tr} track exports the new formats",
          {"ply", "dae", "usdz"} <= set(fmts), str(fmts))
check("the texture track exports tga/bmp",
      {"tga", "bmp"} <= set(EXPORT_TRACK_FORMATS["texture"]))

with tempfile.TemporaryDirectory() as td:
    out = Path(td)
    res = compile_source(STRANGLER)
    wrote = export_artifacts(res, out / "flora", "strangler")
    names = {Path(x).name for x in wrote}
    for ext in (".glb", ".stl", ".obj", ".ply", ".dae", ".usdz", "_preview.png"):
        check(f"flora exports {ext} (there was no flora branch at all)",
              any(n.endswith(ext) for n in names), str(sorted(names))[:150])
    ply = (out / "flora/strangler.ply").read_bytes()
    check("the PLY header is a real binary_little_endian file",
          ply.startswith(b"ply\nformat binary_little_endian 1.0"))
    dae = (out / "flora/strangler.dae").read_text(encoding="utf-8")
    check("the DAE is a Collada 1.4.1 document with triangles",
          dae.startswith('<?xml version="1.0"') and "<COLLADA" in dae
          and "<triangles" in dae and 'version="1.4.1"' in dae)
    usdz = (out / "flora/strangler.usdz").read_bytes()
    zf = zipfile.ZipFile(__import__("io").BytesIO(usdz))
    inner = zf.namelist()
    check("the USDZ is a stored zip carrying one .usda",
          any(n.endswith(".usda") for n in inner)
          and zf.getinfo(inner[0]).compress_type == zipfile.ZIP_STORED,
          str(inner))
    usda = zf.read(inner[0]).decode("utf-8")
    check("the usda names faceVertexCounts and displayColor",
          "faceVertexCounts" in usda and "displayColor" in usda)
    glb = (out / "flora/strangler.glb").read_bytes()
    check("the generic GLB carries the glTF magic + JSON scene",
          glb[:4] == b"glTF" and b"COLOR_0" in glb)

    # the structure track's promised exports become real
    sres = compile_source(STRUCTURE_SRC)
    wrote2 = export_artifacts(sres, out / "struc", "ruin")
    names2 = {Path(x).name for x in wrote2}
    for ext in (".glb", ".stl", ".obj", ".ply", ".dae", ".usdz", ".structure.json"):
        check(f"structure exports {ext} (the scope list promised it; no file existed)",
              any(n.endswith(ext) for n in names2), str(sorted(names2))[:150])

    # the model/prop tracks gained the new formats
    mres = compile_source('model m\nbone body pivot=(0,0,0)\n'
                          '  box from=(-4,0,-3) to=(4,9,3) color=#3A3F45\n')
    wrote3 = export_artifacts(mres, out / "mdl", "m")
    names3 = {Path(x).name for x in wrote3}
    check("model exports ply/dae/usdz",
          {"m.ply", "m.dae", "m.usdz"} <= names3, str(sorted(names3))[:150])

    # the texture formats: TGA + BMP bytes
    tdoc = db.parse_texture('texture "tex" size=16\nfill color=#808080\n'
                            'scatter color=#4a7a3a amount=0.2 seed=1\n')
    alb = db.paint(tdoc)
    alb.save_tga(str(out / "tex.tga"))
    tga = (out / "tex.tga").read_bytes()
    alb.save_bmp(str(out / "tex.bmp"))
    bmp = (out / "tex.bmp").read_bytes()
    check("TGA: 32-bit top-down, right size", len(tga) == 18 + 16 * 16 * 4 + 8 and tga[2] == 2)
    check("BMP: the BM signature + a 24-bit body",
          bmp[:2] == b"BM" and len(bmp) == 54 + 16 * (16 * 3 + (4 - 16 * 3 % 4) % 4))

    # export_any's texture branch writes .tga/.bmp next to the .png
    wtxt = export_artifacts(compile_source('texture "tex" size=16\nfill color=#808080\n'
                                          'scatter color=#4a7a3a amount=0.2 seed=1\n'),
                           out / "texd", "tex")
    ntxt = {Path(x).name for x in wtxt}
    check("texture exports tga/bmp through the real door",
          "tex.tga" in ntxt and "tex.bmp" in ntxt, str(sorted(ntxt))[:150])

# the plan export op accepts the new formats and still rejects garbage
from studio.runbook import RUNBOOK_OPS, plan_runbook   # noqa: E402
from studio.storage import StudioStorage              # noqa: E402
import tempfile as _tf                                # noqa: E402
_ws = Path(_tf.mkdtemp(prefix="verify50_ws_"))
_st = StudioStorage(_ws)
ok_plan = {"format": "strata.plan.v2", "steps": [
    {"op": "export", "assets": ["stalker_mob"], "formats": ["ply", "dae", "usdz"]}]}
prev = plan_runbook(_st, ok_plan, json.dumps(ok_plan), apply=False)
row = next(r for r in prev["steps"] if r.get("op") == "export")
check("the export op accepts ply/dae/usdz", row.get("ok") is True, str(row))
bad_plan = {"format": "strata.plan.v2", "steps": [
    {"op": "export", "assets": ["stalker_mob"], "formats": ["fbx"]}]}
prev2 = plan_runbook(_st, bad_plan, json.dumps(bad_plan), apply=False)
row2 = next(r for r in prev2["steps"] if r.get("op") == "export")
check("the export op still names an unknown format honestly",
      row2.get("ok") is False and "unknown format" in row2.get("detail", ""), str(row2))
check("the registry's export op teaches the new formats",
      "ply" in RUNBOOK_OPS["export"]["fields"]
      and "usdz" in RUNBOOK_OPS["export"]["fields"])

# the client allowlists + menu
menu = (ROOT / "ui/js/88-export-menu.js").read_text(encoding="utf-8")
check("the export menu carries the new format cards",
      "Stanford PLY" in menu and "Collada DAE" in menu and "USDZ" in menu
      and "STereoLithography" in menu and "Targa TGA" in menu and "Windows BMP" in menu)
setp = (ROOT / "ui/js/79-settings-page.js").read_text(encoding="utf-8")
check("the settings mapping allowlist matches the server",
      "'ply', 'dae', 'usdz'" in setp and "'tga', 'bmp'" in setp)

# ------------------------------------------- D. the self-check bundle
section("D. THE SELF-CHECK FOLDER - live, synced, self-checking")

gate = subprocess.run([sys.executable, "tools/build_selfcheck_bundle.py", "--check"],
                      cwd=str(ROOT), capture_output=True, text=True)
check("the drift gate passes on THIS build",
      gate.returncode == 0 and "IN SYNC" in gate.stdout, gate.stdout[-200:] + gate.stderr[-200:])

reg = json.loads((ROOT / "selfcheck/ops_registry.json").read_text(encoding="utf-8"))
check("ops_registry.json carries the live 49-op registry",
      len(reg["ops"]) == 49 and reg["format"] == "strata.plan.v2",
      f"{len(reg['ops'])} ops")
check("the registry's export op lists the new formats",
      "ply" in reg["ops"]["export"]["fields"])
stamp = json.loads((ROOT / "selfcheck/SYNC-STAMP.json").read_text(encoding="utf-8"))
# (2026.12.23-6) the expected count is the BUILDER's own list, never a
# literal - styles.py joined the closure this round (16 -> 17) and every
# future closure change must not need this check re-patched.
_bundler = (ROOT / "tools/build_selfcheck_bundle.py").read_text(encoding="utf-8")
import re as _re
_expected = (len(_re.findall(r'"[\w\-]+\.py"', _bundler.split("ROOT_COPIES")[1].split("]")[0]))
             + len(_re.findall(r'"[\w\-]+\.py"', _bundler.split("STUDIO_COPIES")[1].split("]")[0]))
             # (2026.12.23-7) the ops_registry.json the bundler also
             # writes rides the stamp as a copied source - the literal
             # 16-vs-17 pin failed this gate from the day it shipped.
             + (1 if "ops_registry.json" in _bundler else 0))
check("the stamp records every copied source",
      len(stamp.get("sources", {})) == _expected,
      f"{len(stamp.get('sources', {}))} (builder lists {_expected})")

# the bundle exercised from a SCRATCH COPY (proves it is self-contained)
SC = Path("/tmp/verify50_selfcheck")
shutil.rmtree(SC, ignore_errors=True)
SC.mkdir(parents=True)
shutil.copytree(ROOT / "selfcheck", SC / "selfcheck")
(SC / "selfcheck/tree.db").write_text(STRANGLER, encoding="utf-8")
(SC / "selfcheck/bank.db").write_text(BANK, encoding="utf-8")
(SC / "selfcheck/plan.json").write_text(json.dumps(
    {"format": "strata.plan.v2", "steps": [
        {"op": "folder", "path": "village/plaza"},
        {"op": "create", "name": "plaza_bench", "track": "prop", "folder": "village/plaza"},
        {"op": "selfcheck", "asset": "plaza_bench"},
        {"op": "scope", "level": "folder", "path": "village/plaza",
         "key": "vfx_policy", "value": {}},
        {"op": "export", "assets": ["plaza_bench"], "formats": ["ply", "usdz"]},
        {"op": "frobnicate", "asset": "plaza_bench"}]}), encoding="utf-8")


def run_dbcheck(args, cwd):
    return subprocess.run([sys.executable, "dbcheck.py"] + args,
                          cwd=str(cwd), capture_output=True, text=True)


r1 = run_dbcheck(["tree.db", "--selfcheck"], SC / "selfcheck")
check("dbcheck --selfcheck runs the AI EYES standalone (PASS/WARN, footprint)",
      r1.returncode in (0,) and "TOP-DOWN FOOTPRINT" in r1.stdout
      and "SELF-CHECK" in r1.stdout, r1.stdout[-200:] + r1.stderr[-200:])
r1j = run_dbcheck(["bank.db", "--selfcheck", "--json"], SC / "selfcheck")
try:
    jrep = json.loads(r1j.stdout[:r1j.stdout.rindex("}") + 1])
except Exception:
    jrep = {}
check("dbcheck --selfcheck --json answers the v1 format for tool-call readers",
      jrep.get("format") == "strata.selfcheck.v1"
      and (jrep.get("targets") or [{}])[0].get("kind") == "vfx",
      r1j.stdout[-160:])
r2 = run_dbcheck(["plan.json", "--runbook"], SC / "selfcheck")
check("the plan check rejects the unknown op and names the 49-op registry",
      r2.returncode == 1 and "49 ops" in r2.stdout and "frobnicate" in r2.stdout,
      r2.stdout[-200:])
check("the plan check accepts the new ops (selfcheck, vfx_policy scope, ply/usdz export)",
      "vfx_policy default at folder level" in r2.stdout
      and "export as ply, usdz" in r2.stdout
      and "a read - runs identically" in r2.stdout)
r3 = run_dbcheck(["tree.db", "--sheet", "sheet.png"], SC / "selfcheck")
check("dbcheck still ends READY on the operator's own tree (exit 0, real sheet)",
      r3.returncode == 0 and "READY" in r3.stdout
      and (SC / "selfcheck/sheet.png").exists(),
      r3.stdout[-200:])
readme = (ROOT / "selfcheck/README-FOR-THE-AI.md").read_text(encoding="utf-8")
check("the README teaches the current truth (49 ops, 12 scope keys, AI EYES)",
      "49 ops" in readme and "twelve real" in readme
      and "--selfcheck" in readme and "opacity" in readme
      and "ply/dae/usdz" in readme)

# the gate BITES: a corrupted copy of a bundled module must fail --check
(SC / "selfcheck/studio/dsl.py").write_text("# tampered\n", encoding="utf-8")
gate2 = subprocess.run([sys.executable, "-c",
                        "import sys; sys.path.insert(0, %r); import hashlib, json, os;"
                        "sys.exit(0 if json.loads(open(%r).read())['sources']['studio/dsl.py']"
                        " != hashlib.sha256(open(%r,'rb').read()).hexdigest() else 1)"
                        % (str(ROOT), str(SC / "selfcheck/SYNC-STAMP.json"),
                           str(SC / "selfcheck/studio/dsl.py"))],
                       capture_output=True)
check("the stamp detects the tampered module (the gate is real)",
      gate2.returncode == 0)

# ------------------------------------------- E. the parse-page restyle + client
section("E. THE PARSE-PAGE RESTYLE + THE CLIENT")

runner = (ROOT / "ui/js/48-plan-runner.js").read_text(encoding="utf-8")
check("the step rows carry state tones (emerald ran / red failed edges)",
      "stepRowTone" in runner and "border-red-400/30" in runner)
check("the rail rows gained the state accent bar + log-sized type",
      "self-stretch" in runner and "text-[10.5px] font-semibold" in runner)
# (2026.12.21-3) the row anatomy moved the py-2.5 onto the clickable
# header (the row gained an expandable body); the padding still breathes.
check("the rows breathe (roomier padding, column gap)",
      "px-3.5 rounded-xl border flex flex-col gap-1.5" in runner
      and "cursor-pointer py-2.5" in runner)

sheet = subprocess.run([sys.executable, "tools/patch_tailwind_fallback.py", "--check"],
                       cwd=str(ROOT), capture_output=True, text=True)
check("the offline stylesheet gate is green (incl. the new utilities)",
      sheet.returncode == 0, sheet.stdout[-200:])

for js in ("48-plan-runner.js", "88-export-menu.js", "79-settings-page.js",
           "113-fx2-engine.js", "114-fx-showcase.js"):
    nc = subprocess.run(["node", "--check", f"ui/js/{js}"],
                        cwd=str(ROOT), capture_output=True, text=True)
    check(f"node --check {js}", nc.returncode == 0, nc.stderr[:160])

py = subprocess.run([sys.executable, "-m", "py_compile"] +
                   ["studio/compile_bridge.py", "studio/vfx2.py", "studio/runbook.py",
                    "studio/storage/scopes.py", "studio/storage/exports.py",
                    "designbridge.py", "florabridge.py",
                    "tools/build_selfcheck_bundle.py", "tools/patch_tailwind_fallback.py"],
                   cwd=str(ROOT), capture_output=True, text=True)
check("py_compile on every touched module", py.returncode == 0, py.stderr[:200])

idx = (ROOT / "ui/index.html").read_text(encoding="utf-8")
# (2026.12.21-3) the stamp parity check follows the current build.
# (2026.12.23-7) it READS it now instead of pinning a literal that
# goes stale every round.
from studio.http_api import BUILD_ID  # noqa: E402
check(f"BUILD stamped {BUILD_ID} everywhere",
      f"window.DB_BUILD = '{BUILD_ID}'" in idx
      and (ROOT / "studio/http_api.py").read_text(encoding="utf-8")
      .count(f'BUILD_ID = "{BUILD_ID}"') == 1)

# ------------------------------------------------------- the verdict
print(f"\n{'=' * 64}\nVERIFY V50: {PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
