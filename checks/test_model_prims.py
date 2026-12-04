"""Model-track shaped-primitive regressions (v14).

Runs the REAL compiler end to end: parse -> geometry -> views -> exports.
Every claim here is executed, never assumed.
"""
import math
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import designbridge as db  # noqa: E402

FAILS = []


def check(name, cond, detail=""):
    if cond:
        print(f"  PASS  {name}")
    else:
        FAILS.append(f"{name} {detail}")
        print(f"  FAIL  {name}  {detail}")


ALL_SHAPES = '''model "prims-demo"
bone body pivot=(0,0,0)
  box from=(-4,0,-4) to=(4,10,4) color=#3a4048
  cyl at=(0,10,0) r=2.5 h=6 color=#5a6068
  tube at=(6,0,0) r=4 h=6 hole=2.5 seg=18 color=#5a6068
  sphere at=(0,19,0) r=4 color=#8a5a3a
  dome at=(8,0,0) r=4 h=5 color=#8a5a3a
  cone at=(-6,0,0) r=3 h=8 color=#4a6a4a
  pyramid at=(-10,0,0) w=5 d=5 h=7 color=#6a4a6a
  wedge at=(0,0,8) w=6 h=4 d=6 dir=north color=#7a6a3a
  hexagon at=(0,0,-8) r=4 h=2 spin=30 color=#3a6a8a
  ngon at=(0,24,0) r=3 h=1.5 n=5 color=#8a3a3a
  prism at=(12,0,0) r=2.2 h=3 n=6 color=#1e222b
  cyl at=(14,0,0) r=1 h=3 array n=4 dx=2 color=#2a2a2a
bone head pivot=(0,24,0) parent=body
  hexagon at=(0,0,0) r=2.2 h=3 tilt=12 color=#1e222b
'''


def main():
    doc = db.parse_model(ALL_SHAPES)
    errs = [d[2] for d in doc.diags if d[0] == "error"]
    check("all shapes compile with zero errors", not errs, str(errs))

    nprims = sum(len(getattr(doc.bones[n], "prim_tris", []) or []) for n in doc.order)
    check("12 prim commands landed as prim_tris entries", nprims == 12, f"got {nprims}")

    lo, hi = db.bbox(doc)
    size = [hi[i] - lo[i] for i in range(3)]
    check("bbox covers prims (height >= 25.5)", size[1] >= 25.4, f"h={size[1]:.2f}")

    ct = db.colored_tris(doc)
    boxes_only = sum(len(doc.bones[n].boxes) for n in doc.order) * 12
    check("preview tris include prims", len(ct) > boxes_only + 200,
          f"{len(ct)} vs {boxes_only}+200")

    m = db._model_mesh(doc)
    check("merged mesh non-empty", len(m.tris) == len(ct), f"{len(m.tris)} vs {len(ct)}")

    # cyl volume: pi r^2 h within tessellation tolerance (14 segments underestimates)
    cyl = db.parse_model('model "c"\nbone b\n  cyl at=(0,0,0) r=10 h=40 seg=32')
    mc = db._model_mesh(cyl)
    want = math.pi * 100 * 40
    check("cyl volume ~= pi r^2 h", abs(mc.volume() - want) / want < 0.05,
          f"{mc.volume():.0f} vs {want:.0f}")

    # hexagon is exactly 6-sided: 6 walls + 2 caps * (n-2) tris
    hexd = db.parse_model('model "h"\nbone b\n  hexagon at=(0,0,0) r=4 h=2')
    n_t = sum(len(t) for t, _c in hexd.bones["b"].prim_tris)
    check("hexagon tri count = 6 walls*2 + caps*2*4", n_t == 12 + 8, f"{n_t}")

    # spin actually rotates: a 4-side prism spun 45deg changes the bbox
    a = db.parse_model('model "a"\nbone b\n  prism at=(0,0,0) r=10 h=2 n=4')
    b = db.parse_model('model "b"\nbone b\n  prism at=(0,0,0) r=10 h=2 n=4 spin=45')
    la, ha = db.bbox(a)
    lb, hb = db.bbox(b)
    w_a, w_b = ha[0] - la[0], hb[0] - lb[0]
    check("spin=45 widens a square prism bbox", abs(w_b - w_a) > 5.0,
          f"{w_a:.1f} vs {w_b:.1f}")

    # array stamps copies
    arr = db.parse_model('model "ar"\nbone b\n  cone at=(0,0,0) r=1 h=2 array count=5 dx=3')
    check("array count=5 stamps 5 cones", len(arr.bones["b"].prim_tris) == 5,
          str(len(arr.bones["b"].prim_tris)))
    arr2 = db.parse_model('model "ar"\nbone b\n  box from=(0,0,0) to=(1,1,1) array count=3 dx=4')
    check("box array count=3 stamps 3 boxes", len(arr2.bones["b"].boxes) == 3,
          str(len(arr2.bones["b"].boxes)))

    # exports: GLB and OBJ build with prims present
    with tempfile.TemporaryDirectory() as td:
        try:
            db.export_glb(doc, os.path.join(td, "m.glb"))
            db.export_obj(doc, os.path.join(td, "m.obj"))
            db.export_strata_json(doc, os.path.join(td, "m.json"))
            ok = (os.path.getsize(os.path.join(td, "m.glb")) > 1000
                  and os.path.getsize(os.path.join(td, "m.obj")) > 1000)
            check("GLB+OBJ exports succeed with prims", ok)
        except Exception as e:  # noqa: BLE001
            check("GLB+OBJ exports succeed with prims", False, repr(e))

    # error paths give FIX-able diagnostics, never silent geometry
    def errs_of(src):
        d = db.parse_model(src)
        return [d[2] for d in d.diags if d[0] == "error"]

    check("missing r is an error", "cyl needs r=" in errs_of('model "m"\nbone b\n  cyl h=4')[0])
    check("negative r is an error", "must be positive" in errs_of('model "m"\nbone b\n  sphere r=-3')[0])
    check("n=2 is an error", "outside 3..64" in errs_of('model "m"\nbone b\n  prism r=3 h=2 n=2')[0])
    check("hole>=r is an error", "smaller than r" in errs_of('model "m"\nbone b\n  tube r=4 h=6 hole=5')[0])
    check("bad dir is an error", "compass point" in errs_of('model "m"\nbone b\n  wedge w=4 h=4 d=4 dir=up')[0])
    check("non-number is an error", "is not a number" in errs_of('model "m"\nbone b\n  cyl r=abc h=4')[0])
    check("prim outside a bone is an error", "outside any bone" in errs_of('model "m"\n  sphere r=4')[0])

    print()
    if FAILS:
        print(f"{len(FAILS)} FAILED")
        return 1
    print("ALL PRIMITIVE REGRESSIONS PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
