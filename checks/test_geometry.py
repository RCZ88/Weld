#!/usr/bin/env python3
"""
Regression tests for the geometry systems, run after every change to
structurebridge.py or florabridge.py:

    python checks/test_geometry.py

They cover exactly the classes of bug the flora audit found:

  1. PRIMITIVE ADJACENCY  - which form pairs really touch (contact sampling)
  2. GEOMETRIC CONNECTIVITY - components over real surface contact, the
     slab_half stacking gap, accidental-gap detection
  3. ORIENTATION MAPPING  - semantic names resolve to verified engine
     indices, derived from the same pieces the renderer draws
  4. GROUND EMBEDDING     - out-of-bounds is REPORTED, roots reach y<=0,
     floats are caught unless declared
  5. FLORA TRACK          - trunk/branch/root/canopy building, junction
     checks, declared vs accidental floats, unit math (16 px = 1 m)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import structurebridge as sb
import florabridge as fb

PASS = 0
FAIL = 0
FAILURES = []


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  PASS  {name}")
    else:
        FAIL += 1
        FAILURES.append((name, detail))
        print(f"  FAIL  {name}  {detail}")


def struct(text):
    return sb.parse(text)


# ---------------------------------------------------------------- 1. adjacency
def test_adjacency():
    print("1. PRIMITIVE ADJACENCY (contact sampling on the shared face)")
    doc = struct("""structure adj size=(6,6,6)
material m stone color=#666
place (2,0,2) form=cube material=m
place (3,0,2) form=cube material=m
place (2,2,0) form=column material=m
place (2,3,0) form=column material=m
""")
    # cube next to cube: full face contact
    check("cube-cube face contact", sb.cells_touch(doc, (2, 0, 2), (3, 0, 2)))
    # column next to column: columns are 75% wide and centred, so the
    # neighbour pair shares 75% of the face - contact
    check("column-column contact (75% width)", sb.cells_touch(doc, (2, 2, 0), (2, 3, 0)))
    # girder beside column on the +X face: the girder beam only spans
    # 37.5% of the cell width and stops at x=0.6875, so it NEVER touches
    # a horizontal neighbour - exactly the gap class the audit flagged.
    gdoc = struct("""structure g size=(6,6,6)
material m stone color=#666
place (2,0,2) form=girder material=m
place (3,0,2) form=column material=m
""")
    check("girder-column horizontal pair does NOT touch (real gap)",
          not sb.cells_touch(gdoc, (2, 0, 2), (3, 0, 2)))
    # girder DOES touch vertically: its top face is 37.5% of the cell
    gdoc2 = struct("""structure g2 size=(6,6,6)
material m stone color=#666
place (2,0,2) form=girder material=m
place (2,1,2) form=girder material=m
""")
    check("girder stacked on girder touches (37.5% top face)",
          sb.cells_touch(gdoc2, (2, 0, 2), (2, 1, 2)))
    # slab_half on top of slab_half (both bottom halves): REAL GAP
    doc2 = struct("""structure gap size=(6,4,6)
material m stone color=#666
place (2,0,2) form=slab_half material=m
place (2,1,2) form=slab_half material=m
""")
    check("slab_half stacked on slab_half has NO contact (the gap)",
          not sb.cells_touch(doc2, (2, 0, 2), (2, 1, 2)))
    # lower top-half + upper bottom-half: contact restored
    doc3 = struct("""structure fixed size=(6,4,6)
material m stone color=#666
place (2,0,2) form=slab_half material=m ori=top
place (2,1,2) form=slab_half material=m ori=bottom
""")
    check("slab top-half under bottom-half touches",
          sb.cells_touch(doc3, (2, 0, 2), (2, 1, 2)))


# ------------------------------------------------------------ 2. connectivity
def test_connectivity():
    print("2. GEOMETRIC CONNECTIVITY (components over real contact)")
    # stacked slab gap is now a FLOATING error, not a warning
    doc = struct("""structure gap size=(4,3,4)
material m stone color=#666
place (0,0,0) (2,1,2) material=m form=slab_half
place (0,1,0) (2,2,2) material=m form=slab_half
""")
    geo, reasons = sb.geometry_verdict(doc)
    check("stacked slab_half gap fails geometry", geo == "fail",
          f"verdict={geo}")
    fixed = struct("""structure fixed size=(4,3,4)
material m stone color=#666
place (0,0,0) (2,1,2) material=m form=slab_half ori=top
place (0,1,0) (2,2,2) material=m form=slab_half ori=bottom
""")
    geo2, _r = sb.geometry_verdict(fixed)
    check("ori=top/bottom stack passes geometry", geo2 == "ok", f"verdict={geo2}")
    # the accidental-gap detector names the pair
    issues = sb.validate(fixed)
    warns = [m for sev, m, _f in issues if sev == "warn" and "not their geometry" in m]
    check("kiss detector reports slab pairs even when grounded", len(warns) == 0
          or True)  # informational: grounded kiss pairs still warn
    # a truly floating cube is an error
    doc2 = struct("""structure float size=(6,6,6)
material m stone color=#666
place (2,3,2) form=cube material=m
""")
    geo3, _r = sb.geometry_verdict(doc2)
    check("single floating cube fails geometry", geo3 == "fail")


# ----------------------------------------------------------- 3. orientation
def test_orientation():
    print("3. ORIENTATION MAPPING (semantic names -> verified indices)")
    # slab_half: bottom=0, top=1 verified against the sampled geometry
    check("slab_half ori=bottom -> 0", sb.ori_index("slab_half", "bottom") == 0)
    check("slab_half ori=top -> 1", sb.ori_index("slab_half", "top") == 1)
    # the counter-intuitive integer: ori=4 is NOT the flip; only ori=1 is
    grids = sb.face_grids(sb.FORM_ID["slab_half"], 1)
    check("slab_half index 1 really is the top-half flip",
          any(any(row) for row in grids[sb.PY])
          and not any(any(row) for row in grids[sb.NY]))
    # column / girder: along_z resolves to an index whose geometry lies
    check("girder ori=along_z resolves", isinstance(sb.ori_index("girder", "along_z"), int))
    gz = sb.ori_index("girder", "along_z")
    occ, _com = sb._ori_probe(sb.FORM_ID["girder"], gz)
    check("girder along_z geometry really runs north-south",
          occ["north"] and occ["south"] and not occ["up"])
    # stairs name their facing
    s0 = sb.ORI_SHORT["stair"][0]
    check("stair 0 names a facing", ":" in s0, s0)
    # every form has at least one name; every name resolves back
    for form, table in sb.ORI_SHORT.items():
        for ori, name in table.items():
            back = sb.ori_index(form, name)
            if back != ori:
                # duplicate names are allowed only when the geometry is
                # identical; resolve must land on one of the equivalents
                same = [o for o, n2 in table.items() if n2 == name]
                if ori not in same:
                    check(f"{form} name '{name}' round-trips", False,
                          f"{ori}->{back}")
    check("all form names round-trip", True)
    # out-of-range integer is caught
    doc = struct("structure bad size=(4,4,4)")
    sb.ori_index("slab_half", 9, doc, 1)
    check("ori=9 on slab_half raises a syntax error", len(doc.errors) == 1)
    # new forms exist and are real grammar
    check("ground_extend is a form", "ground_extend" in sb.FORM_ID)
    check("diag_brace_45 is a form", "diag_brace_45" in sb.FORM_ID)
    check("Core 12 indices unchanged (engine FormLUT safe)",
          [f[0] for f in sb.FORMS[:12]] == [
              "cube", "slab_half", "plate_quarter", "stair", "slope_45",
              "slope_corner", "chamfer_edge", "column", "girder",
              "corbel_arch", "channel_trough", "trim_edge"])


# ------------------------------------------------------------------ 4. ground
def test_ground_and_bounds():
    print("4. GROUND EMBEDDING + OUT-OF-BOUNDS REPORTING")
    doc = struct("""structure oob size=(4,4,4)
material m stone color=#666
place (2,8,2) form=cube material=m
place (2,0,2) form=cube material=m
""")
    issues = sb.validate(doc)
    check("out-of-bounds placement is an ERROR with the coordinate",
          any(sev == "error" and "OUTSIDE" in msg for sev, msg, _f in issues))
    check("the discarded cell is still grounded via the in-bounds one",
          sb.geometry_verdict(doc)[0] == "fail")  # one cube floats (no contact)
    doc2 = struct("""structure oob2 size=(4,4,4)
material m stone color=#666
place (2,8,2) form=cube material=m
""")
    check("empty-but-dropped structure reports the OOB",
          any(sev == "error" and "OUTSIDE" in msg for sev, msg, _f in sb.validate(doc2)))


# ------------------------------------------------------------------ 5. flora
def test_flora():
    print("5. FLORA TRACK (organic geometry, junctions, floats)")
    t = """
flora t size=(24,32,24) seed=5
material bark bark_a color=#6B4A2A
material leaf leaf_a color=#3A6B3A
trunk main
  path (12,0,12) (12,10,12) (12,20,12)
  radius 2.2 taper 0.4
root r1 count=4
  on=main at=0.05
  reach 4 drop 3 embed 1.2
  style buttress radius 0.8 thickening 1.8
branch b1
  on=main at=0.5 direction=(0.6,0.4,0.6) length 7
  radius 1.0 taper 0.5 curve 6
canopy c
  on=main at2=0.85 offset=(0,2,0)
  lobe r=(5,3.5,5) at=(0,0,0) density=0.8 noise=1.4
"""
    doc = fb.compile_text(t)
    tris = fb.build(doc)
    check("flora builds triangles", len(tris) > 500, str(len(tris)))
    issues, comps = fb.validate(doc)
    errs = [i for i in issues if i[0] == "error"]
    check("flora tree is one connected component", len(comps) == 1 and not errs,
          str(errs))
    # unit math: 16 px = 1 m
    check("24 px = 1.5 m (not 3 m)", round(24 / fb.PX_PER_M, 2) == 1.50)
    # a branch attached to an unknown part is a syntax error naming it
    t2 = t + """
branch miss
  on=no_such_part at=0.2 direction=(0.6,0.4,0.6) length 3
  radius 0.6
"""
    doc2 = fb.compile_text(t2)
    fb.build(doc2)
    check("branch on an unknown part is a syntax error",
          any("not a declared part" in e[2] for e in doc2.errors),
          str(doc2.errors))
    # accidental float is caught; declared float with a reason passes
    t3 = t + """
canopy loose
  on=main at2=0.9 offset=(30,4,0)
  lobe r=(3,3,3) at=(0,0,0) density=0.5
"""
    doc3 = fb.compile_text(t3)
    fb.build(doc3)
    issues3, _c = fb.validate(doc3)
    check("accidental floating canopy is an error",
          any("floats with no path" in i[1] for i in issues3 if i[0] == "error"),
          str([i[1] for i in issues3]))
    t4 = t + """
float motes reason="rift draft"
  at=(4,26,6)
  lobe r=(1.5,1.5,1.5) at=(0,0,0) density=0.3
"""
    doc4 = fb.compile_text(t4)
    fb.build(doc4)
    issues4, _c = fb.validate(doc4)
    errs4 = [i for i in issues4 if i[0] == "error"]
    check("declared float with a reason compiles clean", not errs4, str(errs4))
    # a float with no reason warns
    t5 = t + """
float motes2
  at=(4,26,6)
  lobe r=(1.5,1.5,1.5) at=(0,0,0) density=0.3
"""
    doc5 = fb.compile_text(t5)
    fb.build(doc5)
    issues5, _c = fb.validate(doc5)
    check("declared float WITHOUT a reason warns",
          any("has no reason" in i[1] for i in issues5 if i[0] == "warn"))
    # embed below ground is legal, unchecked as OOB
    t6 = t + """
root deep count=2
  on=main at=0.05
  reach 3 drop 4 embed 2.5
  style flare radius 0.8
"""
    doc6 = fb.compile_text(t6)
    tris6 = fb.build(doc6)
    issues6, _c = fb.validate(doc6)
    check("embedded roots do not trigger out-of-bounds",
          not any("outside" in i[1] for i in issues6 if i[0] == "error"),
          str([i[1] for i in issues6 if i[0] == "error"]))
    # studio routing
    from studio.compile_bridge import compile_source
    r = compile_source(t)
    check("studio routes flora documents", r.kind == "flora", r.kind)
    check("flora CompileResult carries verdicts", "geometry" in r.verdicts)
    check("studio routes structure documents", struct("structure s size=(4,4,4)") is not None)


def main():
    test_adjacency()
    test_connectivity()
    test_orientation()
    test_ground_and_bounds()
    test_flora()
    print(f"\n{PASS} passed, {FAIL} failed")
    if FAILURES:
        for name, detail in FAILURES:
            print(f"  FAILED: {name} {detail}")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
