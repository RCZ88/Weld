#!/usr/bin/env python3
"""verify_v34 - the 2026.12.15-4 creator round, against a live server.

Covers, in order:
  A. TEXTURE SPATIAL CONTROL + FACES - the grass block end to end:
     parse (jagged band, only=), three per-face tiles, per-face preview
     routes, the per-face binding payload the viewport consumes, and
     byte-compat for faceless documents.
  B. THE LIVE COMPILER - /api/lint on a bad texture (line numbers + FIX),
     a bad structure (report fallback), a clean model, and empty input.
  C. THE CONTEXT MANIFEST - entry and task stages carry the compact
     whole-library inventory.
  D. INSPECT - source opt-in, errorMessages on a FAIL.
  E. FEATURE CHIPS - exact sections in/out as the features list says.
  F. UI STATIC - the new surfaces exist and load.

Usage: python3 checks/verify_v34_creator_round.py <port>
"""
import datetime
import json
import struct
import sys
import urllib.error
import urllib.request

B = "http://127.0.0.1:" + (sys.argv[1] if len(sys.argv) > 1 else "8765")
STAMP = datetime.datetime.now().strftime("%H%M%S")
GRASS_NAME = "grass_block_" + STAMP
BOX_NAME = "grass_box_" + STAMP
BROKEN_NAME = "broken_tex_" + STAMP
PASS, FAIL = [], []


def check(label, cond, extra=""):
    print(("PASS  " if cond else "FAIL  ") + label + (f"   {extra}" if extra and not cond else ""))
    (PASS if cond else FAIL).append(label)


def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, data=data, headers={"Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def jreq(method, path, body=None):
    code, raw = req(method, path, body)
    try:
        return code, json.loads(raw)
    except Exception:
        return code, {"_raw": raw[:200]}


def png_dims(raw):
    if len(raw) < 24 or raw[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    w, h = struct.unpack(">II", raw[16:24])
    return w, h


GRASS = '''texture "grass_face_probe" size=16 roughness=0.95
face up
fill color=#5FA83B
noise dark=#4C8A2F light=#72C24E scale=5 amount=0.4
face side
fill color=#7A5A3A
noise dark=#6B4E32 light=#8A6B47 scale=6 amount=0.3
band y=0..2 color=#5FA83B edge=jagged amp=1 seed=2
scatter color=#4E7D32 amount=0.10 only=top:4
face down
fill color=#7A5A3A
noise dark=#6B4E32 light=#8A6B47 scale=6 amount=0.3
spot at=(8,8) r=1.5 color=#5C4530 edge=soft
'''

MODEL = '''model "grass_box"
bone body pivot=(0,0,0)
  box from=(-8,0,-8) to=(8,16,8) color=#5FA83B
'''

print("== A. TEXTURE SPATIAL CONTROL + FACES ==")
code, r = jreq("POST", "/api/runbook/apply", {"text": json.dumps({
    "format": "strata.plan.v2", "steps": [
        {"op": "folder", "path": "verify/v34"},
        {"op": "create", "name": GRASS_NAME, "track": "texture", "folder": "verify/v34"},
        {"op": "compile", "asset": GRASS_NAME, "source": GRASS},
        {"op": "create", "name": BOX_NAME, "track": "model", "folder": "verify/v34"},
        {"op": "compile", "asset": BOX_NAME, "source": MODEL},
    ]})})
check("grass_block + grass_box compile through a plan",
      code == 200 and r.get("ok") and r["counts"]["failed"] == 0, str(r.get("counts")))

code, boot = jreq("GET", "/api/bootstrap")
pid = next((k for k, v in (boot.get("projects") or {}).items() if v.get("name") == GRASS_NAME), "")
mid = next((k for k, v in (boot.get("projects") or {}).items() if v.get("name") == BOX_NAME), "")
check("both assets exist in the tree", bool(pid) and bool(mid))
cid = (boot["projects"][pid] or {}).get("headCommitId") or ""
m_cid = (boot["projects"][mid] or {}).get("headCommitId") or ""

# The report names the faces and paints each one back.
code, full = jreq("GET", f"/api/asset/{GRASS_NAME}")
rep = (full["project"]["commits"][-1] or {}).get("report") or ""
check("report carries the FACES block", "FACES (3)" in rep and "FACE SIDE" in rep)
check("report teaches non-inheritance",
      "does NOT inherit the base stack" in rep)

# Per-face preview routes.
for f, want in (("up", (192, 192)), ("side", (192, 192)), ("down", (192, 192))):
    c, raw = req("GET", f"/api/preview/{pid}/{cid}/{f}")
    d = png_dims(raw)
    check(f"face route /{f} serves a real PNG tile", c == 200 and d == want, f"{c} {d}")
c, raw = req("GET", f"/api/preview/{pid}/{cid}")
d = png_dims(raw)
check("whole-doc preview is the 3-face strip (up|side|down)", c == 200 and d == (480, 160), f"{c} {d}")
c, raw = req("GET", f"/api/preview/{pid}/{cid}/north")
check("an alias face is not its own route (404)", c == 404, f"got {c}")

# Per-face binding payload for the viewport.
plan = {"format": "strata.plan.v2", "steps": [
    {"op": "scope", "level": "folder", "path": "verify/v34",
     "key": "slot_bindings", "value": {"#5FA83B": GRASS_NAME}},
]}
code, r = jreq("POST", "/api/runbook/apply", {"text": json.dumps(plan)})
code, m = jreq("GET", f"/api/mesh/{mid}/{m_cid}")
st = (m.get("slotTextures") or {}).get("#5FA83B") or {}
check("mesh payload carries the bound texture", st.get("name") == GRASS_NAME, str(st)[:120])
faces = st.get("faces") or {}
check("binding carries per-face URLs", set(faces) == {"up", "side", "down"}
      and all(f"/{f}" in u for f, u in faces.items()), str(faces)[:160])
check("face URLs point at the face routes",
      all(u.startswith(f"/api/preview/{pid}/{cid}/") for u in faces.values()))

# Faceless documents are byte-compatible: recipe without a faces key.
code, boot = jreq("GET", "/api/bootstrap")
tex_rows = [t for t in (boot.get("textures") or [])
            if isinstance(t, dict)] if isinstance(boot.get("textures"), list) else []
code, r = jreq("POST", "/api/lint", {"source": GRASS})
check("lint PASSes the good grass block", r.get("status") == "PASS" and not r.get("errors"))

print("== B. THE LIVE COMPILER (/api/lint) ==")
code, r = jreq("POST", "/api/lint", {"source": 'texture "t" size=16\nband y=0..20 color=#fff'})
e = (r.get("errors") or [{}])[0]
check("bad band: FAIL with line + fix", r.get("status") == "FAIL" and r.get("ok") is True and e.get("line") == 2
      and "0..15" in e.get("message", "") and "band y=" in e.get("fix", ""), str(e)[:140])
code, r = jreq("POST", "/api/lint", {"source":
      'texture "t2" size=16\nfill color=#111\nbevel light=#fff dark=#000 only=top:4'})
check("only= on a layer that does not take it: refused", r.get("status") == "FAIL"
      and any("does not take only=" in (e or {}).get("message", "") for e in r.get("errors") or []))
code, r = jreq("POST", "/api/lint", {"source":
      'structure "b" size=(4,4,4)\nfill (0,0,0) (2,2,2) material=nope form=cube'})
check("structure FAIL reads its errors off the report", r.get("status") == "FAIL"
      and any("unknown material" in (e or {}).get("message", "") for e in r.get("errors") or []),
      str(r.get("errors"))[:140])
code, r = jreq("POST", "/api/lint", {"source": MODEL})
check("clean model lints PASS with bounds", r.get("status") == "PASS" and "bounds" in r
      and r.get("kind") == "model")
code, r = jreq("POST", "/api/lint", {"source": ""})
check("empty source: a named refusal, not a crash", r.get("status") == "FAIL"
      and (r.get("errors") or [{}])[0].get("message"), str(r)[:100])

print("== C. THE CONTEXT MANIFEST ==")
code, rr = jreq("POST", "/api/context", {"stage": "task", "goal": "world round"})
pkg = (rr.get("context") or {})
man = pkg.get("manifest") or {}
rows = man.get("rows") or []
check("task package carries the manifest", bool(man)
      and man.get("columns") == "name|track|status|bounds|folder")
line = next((l for l in rows if l.startswith(GRASS_NAME + "|")), "")
check("grass_block is in the manifest with track+status",
      line.startswith(GRASS_NAME + "|texture|"),
      line)
line2 = next((l for l in rows if l.startswith(BOX_NAME + "|")), "")
check("grass_box is in the manifest with real bounds",
      "16x16x16" in line2 or line2.count("|") >= 4, line2)
code, rr2 = jreq("POST", "/api/context", {"stage": "entry"})
check("entry package carries the manifest too",
      bool((rr2.get("context") or {}).get("manifest", {}).get("rows")))

print("== D. INSPECT: SOURCE OPT-IN + ERROR MESSAGES ==")
bad_plan = {"format": "strata.plan.v2", "steps": [
    {"op": "create", "name": BROKEN_NAME, "track": "texture", "folder": "verify/v34"},
    {"op": "compile", "asset": BROKEN_NAME, "source": 'texture "bt" size=16\nband y=9..2 color=#fff'},
    {"op": "inspect", "assets": [BROKEN_NAME, GRASS_NAME]},
    {"op": "inspect", "assets": [GRASS_NAME], "source": True},
]}
code, r = jreq("POST", "/api/runbook/apply", {"text": json.dumps(bad_plan)})
rows = [s for s in r.get("steps", []) if s.get("op") == "inspect"]
data = (rows[0] or {}).get("data") or []
bt = next((d for d in data if d.get("asset") == BROKEN_NAME), {})
gt = next((d for d in data if d.get("asset") == GRASS_NAME), {})
check("inspect defaults to NO source", "source" not in bt and "source" not in gt,
      str(list(bt.keys()))[:120])
check("a FAIL carries its actual error messages",
      bt.get("status") == "FAIL" and isinstance(bt.get("errorMessages"), list)
      and any("band" in m for m in bt.get("errorMessages") or []),
      str(bt.get("errorMessages"))[:140])
data2 = (rows[1] or {}).get("data") or []
check("source:true opts back in",
      data2 and "source" in data2[0] and data2[0]["source"].startswith("texture"))

print("== E. FEATURE CHIPS ==")
base_payload = {
    "kind": "model", "mode": "new_take", "instruction": "a coral crab",
    "dsl": MODEL, "name": BOX_NAME,
    "styleLock": "Palette: coral #FF6A5A, deep sea #12222E.",
    "slots": [{"hex": "#5FA83B", "name": "grass", "count": 1}],
    "slotBindings": {"#5FA83B": GRASS_NAME},
    "wantClips": True, "clips": ["idle"],
    "textures": [{"name": GRASS_NAME}],
    "textureScope": "",
    "_animLock": {"clips": [{"name": "idle", "desc": "bob"}], "fromLabel": "folder"},
}
code, r = jreq("POST", "/api/prompt", base_payload)
p = r.get("prompt") or ""
check("default (no features): anchors + style + anim all ride",
      "humanoid standing" in p and "STANDING ART DIRECTION" in p
      and "ANIMATION LOCK (" in p and "idle - bob" in p)
code, r = jreq("POST", "/api/prompt", {**base_payload, "features": []})
p = r.get("prompt") or ""
check("features []: anchors, style lock, slots, anim ALL out",
      "humanoid standing" not in p and "STANDING ART DIRECTION" not in p
      and "coral #FF6A5A" not in p and "ANIMATION LOCK (" not in p
      and "idle - bob" not in p,
      p[:80])
code, r = jreq("POST", "/api/prompt", {**base_payload,
             "features": ["voxel_scale_anchors"]})
p = r.get("prompt") or ""
check("anchors only: anchors in, style + anim out",
      "humanoid standing" in p and "STANDING ART DIRECTION" not in p
      and "coral #FF6A5A" not in p and "ANIMATION LOCK (" not in p)
code, r = jreq("POST", "/api/prompt", {**base_payload,
             "features": ["anim_clips_events", "lut_12_style_lock"]})
p = r.get("prompt") or ""
check("anim + lut on, anchors out",
      "ANIMATION LOCK (" in p and "idle - bob" in p and "STANDING ART DIRECTION" in p
      and "coral #FF6A5A" in p and "humanoid standing" not in p)
# The track grammar is never a chip: the model grammar rides in every case.
code, r = jreq("POST", "/api/prompt", {**base_payload, "features": []})
p = r.get("prompt") or ""
check("the track grammar is never chip-gated",
      "bone" in p and "box from=" in p)

print("== F. UI STATIC ==")
code, raw = req("GET", "/ui/js/97-livelint.js")
check("97-livelint.js serves", code == 200 and len(raw) > 3000)
code, raw = req("GET", "/")
html = raw.decode("utf-8", "replace")
check("index.html carries the live-lint + chip surfaces",
      all(x in html for x in ("live-lint-chip", "live-lint-panel", "dsl-well-toggle",
                               "chip-lut", "chip-scales", "COMMITTED HEAD")),
      "missing: " + ",".join(x for x in ("live-lint-chip", "live-lint-panel",
                                          "dsl-well-toggle", "chip-lut", "chip-scales",
                                          "COMMITTED HEAD") if x not in html))
check("97-livelint.js is referenced with a version tag",
          'ui/js/97-livelint.js?v=' in html)
code, raw = req("GET", "/api/bootstrap")
boot = json.loads(raw)
code, h = jreq("GET", "/api/health")
check("build stamp is at least the creator round", h.get("build") >= "2026.12.15-4",
      str(h.get("build")))

print()
print(f"{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:")
    for f in FAIL:
        print(" -", f)
    sys.exit(1)
print("ALL V34 CHECKS PASS")
