"""verify_v32 (2026.12.6-6) - TYPE CONTROL, COPY, AND THE NATURE PIPELINE.

In-process checks for the operator round:
  1. Detection: declaration line still wins; signature fallback decides
     when no declaration exists; the JS and Python rules agree on the
     cases that matter (same regexes, mirrored by hand).
  2. Prompt separation: a flora prompt carries the FLORA grammar and NOT
     the CAD grammar; a botany round carries the BOTANY spec grammar; a
     pinned-vs-declared mismatch is said out loud in the prompt.
  3. ground_extend: parses, validates, echoes in the report.
  4. Topology validator: floating components named with line + nearest
     grounded cell + the census; cell conflicts reported.
  5. Botany: 8 species x 4 variants all PASS; the mangrove spec produces
     a connected tree; family summary is honest.
  6. mesh payload: flora renders (triangles + a plant group).
"""
import json
import sys
import urllib.request

sys.path.insert(0, '/home/z/my-project/strata')

from studio.botany import family, generate
from studio.compile_bridge import compile_source
from studio.dsl import detect_kind_from_source, explain_kind_detection
from studio.payload import mesh_payload
from studio.prompts import build_engineered_prompt
import structurebridge as sb

PASS = 0
FAIL = 0


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ok    {name}")
    else:
        FAIL += 1
        print(f"  FAIL  {name}  {detail}")


print("1. DETECTION - declaration wins, signature falls back")
check("structure first line",
      detect_kind_from_source("structure t size=(4,4,4)\nfill (0,0,0) (1,0,1) material=m") == "structure")
check("flora first line",
      detect_kind_from_source("flora t size=(48,64,48)\ntrunk main") == "flora")
check("model first line",
      detect_kind_from_source('model stalker {\nbone body') == "model")
r = explain_kind_detection("Here is the tree you asked for:\n```\nfill (0,0,0) (3,0,3) material=m\nplace (2,2,2) form=column\n```")
check("no declaration -> signature says structure", r == ("structure", "signature"), str(r))
r = explain_kind_detection("prose then a plant:\ntrunk main\n  path (1,2,3) (4,5,6)\ncanopy c1 on=main")
check("no declaration -> signature says flora", r == ("flora", "signature"), str(r))
r = explain_kind_detection("A quick note about the design.\nbox 10 20 30\nbone arm")
check("no declaration -> signature says model", r == ("model", "signature"), str(r))
check("empty doc -> nothing claimed", explain_kind_detection("") == ("", ""))

print("2. PROMPT SEPARATION - one grammar per track, mismatches said out loud")
flora_prompt = build_engineered_prompt({
    "kind": "flora", "mode": "new_take", "instruction": "a tide-swept mangrove",
    "dsl": "flora old_tree size=(48,64,48)\ntrunk main", "context": False,
})
check("flora prompt carries the FLORA grammar", "THE FLORA GRAMMAR" in flora_prompt["prompt"])
check("flora prompt carries the flora gotchas", "16 px = 1 m" in flora_prompt["prompt"])
check("flora prompt does NOT teach the CAD grammar",
      "revolve / extrude / loft" not in flora_prompt["prompt"])
check("flora prompt does NOT carry box-budget lines",
      "boxes per bone" not in flora_prompt["prompt"])
check("flora prompt carries the flora shape budget", "parts (trunk(s), roots, branches" in flora_prompt["prompt"])

mm = build_engineered_prompt({
    "kind": "model", "mode": "edit", "instruction": "widen the canopy",
    "dsl": "structure tree_m size=(8,10,7)\nfill (0,0,0) (1,0,1) material=m", "context": False,
})
check("pinned model vs structure source -> mismatch note",
      "TRACK - PINNED MODEL, BUT THE SOURCE DECLARES STRUCTURE" in mm["prompt"])

bt = build_engineered_prompt({
    "kind": "structure", "mode": "new_take", "instruction": "a new species",
    "dsl": "", "context": False, "botany": True,
})
check("botany round carries the BOTANY spec grammar", "THE BOTANY SPEC" in bt["prompt"])
check("botany round asks for the spec, not fills",
      "Write or adjust the species profile only" in bt["prompt"])

print("3. GROUND_EXTEND - the placement contract is real")
d = sb.parse("structure t size=(4,4,4) seed=1 ground_extend=3\n"
             "material m stone color=#888\nfill (0,0,0) (3,0,3) material=m form=cube")
check("ground_extend=3 parses", d.ground_extend == 3)
check("report echoes the placement contract",
      "ground_extend=3" in sb.report(d))
d9 = sb.parse("structure t size=(4,4,4) seed=1 ground_extend=9\n"
              "material m stone color=#888\nfill (0,0,0) (3,0,3) material=m form=cube")
check("ground_extend=9 rejected", any("ground_extend" in x[2] for x in d9.diags))

print("4. TOPOLOGY VALIDATOR - the census the audit asked for")
bad = sb.parse("structure t2 size=(8,8,8)\nmaterial m stone color=#888\n"
               "material f leaf color=#1CE8FF\n"
               "fill (0,0,0) (1,0,1) material=m form=cube\n"
               "place (5,5,5) form=cube material=f\n")
checks = sb.validate(bad)
errs = [c for c in checks if c[0] == "error"]
check("floating component named with its line",
      any("from line 5" in e[1] for e in errs), str(errs))
check("nearest grounded cell suggested",
      any("nearest grounded cell is" in e[2] for e in errs))
check("census line: 2 components, 1 grounded, 1 floating",
      any("STRUCTURE CONNECTIVITY: 2 component(s) detected, 1 connected to ground, 1 floating"
          in e[1] for e in errs))
conf = sb.parse("structure t3 size=(4,4,4)\nmaterial m stone color=#888\n"
                "material g gold color=#FFD700\n"
                "fill (0,0,0) (1,0,1) material=m form=cube\n"
                "fill (1,0,1) (1,0,1) material=g form=column\n")
check("cell conflict recorded", len(conf.overlaps) == 1)
check("cell conflict in report", "CELL CONFLICTS" in sb.report(conf))
mang = sb.parse(open('/home/z/my-project/scripts/mangrove_m.txt').read())
rep = sb.report(mang)
check("mangrove honestly FAILs with the census",
      "floating component 1 of" in rep and "FAIL" in rep.splitlines()[2])
check("gameplay section present", "GAMEPLAY" in rep)
check("LOD estimates present", "LOD ESTIMATES" in rep)

print("5. BOTANY - connected by construction, non-linear variants")
MANGROVE = """
species abyssal_mangrove seed=3302
palette bark abyssal_chitin color=#2B383E
palette leaf_a abyssal_kelp color=#1CE8FF light=6
palette leaf_b abyssal_kelp color=#1ED4B8 light=6
trunk height=7 base=1.2 top=0.5 lean=(0,0) flare=0.6
roots count=3 style=stilt spread=3 depth=1
branches whorls=2 levels=1 length=3 taper=0.5 lift=0.4
canopy clusters=5 radius=2 droop=1 density=0.7
environment current=(1,0) strength=0.6 water_depth=1 substrate=mud light=6
ground_extend=3
"""
fam = family(MANGROVE)
check("mangrove family 4/4 PASS", fam["allPass"], fam["summary"])
gen = generate(MANGROVE, "XL")
check("generated doc declares itself a structure", gen["dsl"].startswith("structure abyssal_mangrove_xl"))
check("ground_extend passes through", "ground_extend=3" in gen["dsl"])
d2 = sb.parse(gen["dsl"])
check("XL compiles clean", not [c for c in sb.validate(d2) if c[0] == "error"])
check("XL is non-linear: 6 roots, 3 whorls (not M x 2)",
      "variant XL: 6 roots, 3 whorl(s)" in gen["dsl"])
SPECS = [
    "species oak\ntrunk height=9 base=2 top=0.6 flare=0.8\nroots count=5 style=buttress spread=4\nbranches whorls=3 levels=2 length=4 lift=0.5\ncanopy clusters=7 radius=3 droop=2 density=0.8",
    # (2026.12.15-1) PHYSICS-ERA FIXTURES: the physics layer added real
    # statics, and the pre-physics kelp_palm/giant specs were honestly
    # unsound - a rigid leaning palm in a strength-1.0 current tips
    # (real kelp survives by FLEXING, which rigid-body analysis rightly
    # rejects), and a 30-high crown in a full current was at 0.4x safety.
    # Retuned to stand as rigid bodies; the physics acceptance itself
    # (unsound builds MUST fail, sound ones MUST pass) lives in
    # checks/verify_v33_sessions_physics.py.
    "species kelp_palm seed=77\ntrunk height=10 base=1.4 top=0.4 lean=(0.5,0.5)\nroots count=5 style=flare spread=4\nbranches whorls=1 levels=1 length=4 lift=0.1\ncanopy clusters=3 radius=2 droop=2 density=0.5\nenvironment current=(-1,2) strength=0.5 water_depth=2 substrate=rock light=4",
    "species shrub",
    "species giant seed=9\ntrunk height=28 base=3 top=1.5 lean=(-2,0) flare=1\nroots count=8 style=stilt spread=9 depth=3\nbranches whorls=4 levels=3 length=7 taper=0.9 lift=0.6\ncanopy clusters=10 radius=5 droop=3 density=1.0\nenvironment current=(3,-3) strength=0.7 water_depth=4 substrate=mud light=15",
    "species bare_tree seed=5\ntrunk height=6\nroots style=stilt\ncanopy clusters=4 radius=1",
    "species leaner seed=3\ntrunk height=10 lean=(2,-2)\nroots count=3 style=buttress spread=3\ncanopy clusters=4 radius=2 droop=2",
]
for sp in SPECS:
    f = family(sp)
    check(f"family {sp.splitlines()[0].split()[1]}: {f['summary']}", f["allPass"])

print("6. FLORA RENDERS - the mesh payload carries the plant")
flora_doc = ("flora t size=(48,64,48) seed=1\n"
             "material bark bark_tex color=#6E4A2E\n"
             "material leaf leaf_tex color=#2FA35A\n"
             "trunk main\n  path (24,0,24) (22,34,24) (24,58,22)\n  radius 3 taper 0.5 material=bark\n"
             "canopy c1 on=main at2=0.9\n  lobe r=(13,9,13) at=(0,0,0) density=0.5 noise=1.4 material=leaf\n")
res = compile_source(flora_doc)
mp = mesh_payload(res)
check("flora payload ok", mp.get("ok") is True and mp.get("kind") == "flora")
check("flora payload has triangles", len(mp.get("positions") or []) > 100)
check("flora payload has a plant group", any(g.get("kind") == "plant" for g in mp.get("groups") or []))

print()
print(f"RESULT: {PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
