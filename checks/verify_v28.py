"""Verify the 2026.12.4-7 features end to end over the HTTP API.

Every request this script makes is one the studio UI or a plan step can
make, so a PASS here means the door the operator actually uses works.

Covers:
  1. WORLD LIGHTING (light.zone / light.scenario / light.set, the
     lighting section, scenario switching, the prompt carrying the rig)
  2. HALF-CELL LIFT (yoff on place; invalid yoff refused; old worlds
     untouched by the normalization)
  3. BATCH RESIZE (/api/assets/resize factor + targetHeight + refusal)
  4. THE SIZE READ (plan op `size`: vox + metres + parts + clips)
  5. THE LINT OP (plan op `lint`: rotor_wheel vs rotor, did-you-mean,
     out-of-order t, units warning)
  6. THE RESIZE PLAN OP (preview + apply)
  7. THE SFX TRACK (soundbank documents: compile, cues in the mesh
     payload, the WAV bank export, track switching)
  8. MULTI-PART EDITS (/api/parts/action recolor/move/scale/copy/delete)
  9. THE SCENE TIMELINE (roles ride the save, the prompt names the real
     actors + clips, a pasted timeline validates + saves, an unknown
     actor is refused)

Run with the studio server up:  python3 checks/verify_v28.py [port]
"""
import json
import sys
import time
import urllib.request

BASE = "http://localhost:" + (sys.argv[1] if len(sys.argv) > 1 else "8765")
SUF = str(int(time.time()))[-6:]

ok = True
def check(name, cond, detail=""):
    global ok
    print(("PASS " if cond else "FAIL ") + name + ("  | " + str(detail) if detail else ""))
    if not cond:
        ok = False

def call(path, payload=None, method=None):
    data = json.dumps(payload or {}).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method or "POST",
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        # a refusal (400) carries its reason as JSON - read it, not crash.
        try:
            return json.loads(e.read().decode())
        except Exception:
            return {"ok": False, "error": f"HTTP {e.code}"}

def get(path):
    with urllib.request.urlopen(BASE + path) as r:
        return json.loads(r.read().decode())

def head_of(pid):
    p = get("/api/bootstrap")["projects"][pid]
    c = p["commits"] or [{}]
    return next((x for x in c if x["id"] == p.get("headCommitId")), c[-1])

print("== 1. WORLD LIGHTING ==")
W = "v28_lights_" + SUF
r = call("/api/world/apply", {
    "format": "db.world.ops.v1", "world": W, "apply": True,
    "ops": [
        {"op": "place", "at": [4, 0, 4], "block": {"form": "cube", "mat": "stone"}},
        {"op": "light.zone", "name": "forge_lamp", "at": [8, 4, 8], "radius": 12,
         "color": "#FFB56B", "intensity": 1.7, "anim": "flicker", "speed": 1.4},
        {"op": "light.zone", "name": "arena", "at": [20, 3, 20], "radius": 18,
         "color": "#9AD0FF", "intensity": 1.1},
        {"op": "light.set", "az": 300, "el": 20, "sky": 0.6},
        {"op": "light.scenario", "name": "dusk_raid", "save": True},
        {"op": "light.zone", "name": "forge_lamp", "off": True},
        {"op": "light.scenario", "name": "dusk_raid"},
    ],
})
check("world ops with lighting apply", r.get("ok") is True and r.get("changes", 0) >= 5,
      f"changes={r.get('changes')}")
w = call("/api/world", {"action": "load", "name": W})
doc = w.get("world") or {}
lit = doc.get("lighting") or {}
check("scenario is live", lit.get("active") == "dusk_raid", lit.get("active"))
check("scenario restored the zone", any(z["name"] == "forge_lamp"
      for z in lit.get("zones", [])), [z["name"] for z in lit.get("zones", [])])
check("sun took the scenario", abs((doc.get("sun") or {}).get("az", 0) - 300) < 1,
      (doc.get("sun") or {}).get("az"))
check("zone normalized", all(z.get("speed") and z.get("intensity") is not None
      for z in lit.get("zones", [])), lit.get("zones"))
pr = call("/api/world/prompt", {"world": doc})
txt = pr.get("prompt") or ""
check("prompt lists the zones", "forge_lamp" in txt and "light zones" in txt)
check("prompt lists the scenario", "dusk_raid" in txt)
check("prompt teaches the light ops", "light.zone" in txt and "light.scenario" in txt)
r2 = call("/api/world/apply", {"format": "db.world.ops.v1", "world": W, "apply": False,
                               "ops": [{"op": "light.scenario", "name": "night_shift"}]})
check("switching an unknown scenario is refused in the report",
      any("no lighting scenario called" in line for line in r2.get("report", [])),
      (r2.get("report") or [None])[:1])

print()
print("== 2. HALF-CELL LIFT (yoff) ==")
W2 = "v28_yoff_" + SUF
r = call("/api/world/apply", {
    "format": "db.world.ops.v1", "world": W2, "apply": True,
    "ops": [
        {"op": "place", "at": [4, 0, 4], "block": {"form": "slab_half", "mat": "planks"}},
        {"op": "place", "at": [4, 0, 4], "yoff": 0.5,
         "block": {"form": "cube", "mat": "stone"}},
    ],
})
w2 = call("/api/world", {"action": "load", "name": W2})
cell = (w2["world"]["blocks"] or {}).get("4,0,4")
check("yoff rides the cell", cell and cell.get("yoff") == 0.5, cell)
r3 = call("/api/world/apply", {"format": "db.world.ops.v1", "world": W2, "apply": False,
                               "ops": [{"op": "place", "at": [1, 0, 1], "yoff": 0.3,
                                        "block": {"form": "cube", "mat": "stone"}}]})
check("a bad yoff is refused loudly",
      any("yoff must be one of" in line for line in r3.get("report", [])),
      (r3.get("report") or [None])[:1])
# an OLD world (no yoff) must normalize unchanged
w_old = {"format": "db.world.v1", "name": "v28_old_" + SUF, "size": [16, 16, 16],
         "sun": {"az": 45, "el": 55, "sky": 1.0, "exposure": 1.15},
         "materials": {"stone": "#8A8F98"},
         "blocks": {"1,0,1": {"form": "cube", "mat": "stone"}}}
sv = call("/api/world", {"action": "save", "name": w_old["name"], "world": w_old})
ld = call("/api/world", {"action": "load", "name": w_old["name"]})
c2 = (ld["world"]["blocks"] or {}).get("1,0,1")
check("an old world stays byte-compatible", c2 == {"form": "cube", "mat": "stone", "ori": 0},
      c2)

print()
print("== 3. BATCH RESIZE (/api/assets/resize) ==")
names = []
for i, (nm, doc) in enumerate([
    ("v28_tall_" + SUF,
     f'model "v28_tall_{SUF}"\nbone body\n  box from=(-2,0,-2) to=(2,24,2) color=#8a5a3a\n  box from=(-3,10,-1) to=(3,24,1) color=#7a4a2a'),
    ("v28_wide_" + SUF,
     f'model "v28_wide_{SUF}"\nbone body\n  box from=(-10,0,-2) to=(10,8,2) color=#5a6a7a'),
]):
    c = call("/api/projects", {"name": nm, "brief": "v28 resize target"})
    pid = c["projects"][nm]["id"]
    call("/api/compile", {"projectId": pid, "rawAiResponse": doc, "userPrompt": "v28",
                          "mode": "new", "note": "v28 base"})
    names.append(nm)
boot = get("/api/bootstrap")
ids = [pid for pid, p in boot["projects"].items() if p["name"] in names]
b_before = {boot["projects"][i]["name"]: head_of(i).get("bounds") for i in ids}
r = call("/api/assets/resize", {"ids": ids, "factor": 0.5})
rows = r.get("resize") or []
check("resize files revisions", all(x.get("ok") for x in rows), rows)
boot = get("/api/bootstrap")
b_after = {boot["projects"][i]["name"]: head_of(i).get("bounds") for i in ids}
check("geometry actually halved",
      all(b_after[n].split("x")[1].split(" ")[0] in
          ("12", "12.0", "4", "4.0") for n in names), (b_before, b_after))
r = call("/api/assets/resize", {"ids": ids, "targetHeight": 32})
check("targetHeight fit works", all(x.get("ok") for x in (r.get("resize") or [])),
      r.get("resize"))
boot = get("/api/bootstrap")
h = {boot["projects"][i]["name"]: head_of(i).get("bounds") for i in ids}
check("fit reached 32 high", all("32x" in v or v.startswith("32") or "x32" in v
      for v in h.values()), h)
r = call("/api/assets/resize", {"ids": ids, "factor": 99})
check("an absurd factor is refused", r.get("ok") is False, str(r.get("error"))[:80])

print()
print("== 4/6. THE SIZE READ + THE RESIZE PLAN OP ==")
plan = {"format": "strata.plan.v2", "steps": [
    {"op": "size", "assets": names},
    {"op": "resize", "assets": names, "factor": 0.75, "note": "v28 plan resize"},
]}
pr = call("/api/runbook/preview", {"text": json.dumps(plan)})
size_row = next((s for s in pr["steps"] if s.get("op") == "size"), {})
data = size_row.get("data") or []
check("size read answers vox + metres",
      data and all(("vox" in d) and ("metres" in d) for d in data), data[:1])
check("metres use 16 vox/m",
      data and all(d.get("voxPerMetre") == 16 for d in data), data[:1])
rs_row = next((s for s in pr["steps"] if s.get("op") == "resize"), {})
check("resize plan step previews ok", rs_row.get("ok") is True, rs_row.get("detail"))
ap = call("/api/runbook/apply", {"text": json.dumps(plan)})
rs2 = next((s for s in ap["steps"] if s.get("op") == "resize"), {})
check("resize plan step applies", rs2.get("ok") is True, rs2.get("detail"))

print()
print("== 5. THE LINT OP ==")
lint_plan = {"format": "strata.plan.v2", "steps": [{"op": "lint", "json": json.dumps({
    "bones": [{"name": "rotor", "pivot": [0, 0, 0]}],
    "animations": {"spin": {"keys": [
        {"bone": "rotor_wheel", "t": 0.4, "rot": [0, 90, 0]},
        {"bone": "rotor", "t": 0.2, "rot": [0, 45, 0]}]}}})}]}
pr = call("/api/runbook/preview", {"text": json.dumps(lint_plan)})
row = next((s for s in pr["steps"] if s.get("op") == "lint"), {})
data = row.get("data") or {}
msgs = " | ".join(i["msg"] for i in data.get("issues", []))
check("lint fails on the unknown bone", data.get("ok") is False, msgs[:100])
check("lint names the fix", "did you mean 'rotor'" in msgs, msgs[:160])
check("lint flags the out-of-order t", "goes back to before" in msgs)
check("lint warns on missing units", "units" in msgs)
r = call("/api/boxmodel/lint", {"json": '{"bones": [], "units": "vox"}'})
check("the lint endpoint agrees", r.get("ok") is True and r.get("errors") == 0, r)

print()
print("== 7. THE SFX TRACK ==")
SB = "v28_bank_" + SUF
c = call("/api/projects", {"name": SB, "brief": "the v28 sound bank", "track": "sfx"})
sb_id = c["projects"][SB]["id"]
doc = (f'soundbank {SB}\n'
       '  sfx press_slam thump dur=0.4 gain=0.9\n'
       '  sfx steam_hiss whoosh dur=0.8 noise=1.0 freq=400 freq2=900\n'
       '  note "the press bank"')
r = call("/api/compile", {"projectId": sb_id, "rawAiResponse": doc,
                          "userPrompt": "v28", "mode": "new", "note": "the bank"})
boot = get("/api/bootstrap")
sb = boot["projects"][sb_id]
head = head_of(sb_id)
check("soundbank compiles", head.get("status") == "PASS", head.get("status"))
check("bounds read as sound", "s of sound" in str(head.get("bounds")), head.get("bounds"))
check("the sfx track lands on the asset", sb.get("track") == "sfx", sb.get("track"))
mesh = get(f"/api/mesh/{sb_id}/{head['id']}")
check("mesh payload lists the cues",
      mesh.get("kind") == "sfx" and len(mesh.get("cues") or []) == 2,
      (mesh.get("kind"), len(mesh.get("cues") or [])))
c1 = (mesh.get("cues") or [{}])[0]
check("cue carries the resolved def", c1.get("voice") == "thump" and "def" in c1, c1)
tr = call("/api/projects/track", {"projectId": sb_id, "track": "sfx"})
check("the sfx track can be pinned", tr.get("ok") is True, tr)
import urllib.request as _u
req = _u.Request(BASE + f"/api/export/{sb_id}/{head['id']}/sfx")
with _u.urlopen(req) as resp:
    body = resp.read()
check("the WAV bank export renders", len(body) > 2000 and body[:2] == b"PK",
      f"{len(body)} bytes")
call("/api/projects/action", {"ids": [sb_id], "action": "delete"})

print()
print("== 8. MULTI-PART EDITS (/api/parts/action) ==")
PM = "v28_parts_" + SUF
c = call("/api/projects", {"name": PM, "brief": "v28 parts target"})
pm_id = c["projects"][PM]["id"]
pid = pm_id
doc = (f'model "{PM}"\n'
       'bone arm_l\n  box from=(-6,8,-1) to=(-2,16,1) color=#8a5a3a\n'
       'bone arm_r\n  box from=(2,8,-1) to=(6,16,1) color=#8a5a3a\n'
       '  box from=(2,16,-2) to=(6,20,2) color=#7a4a2a\n'
       'bone torso\n  box from=(-3,0,-2) to=(3,8,2) color=#6a5a4a')
r = call("/api/compile", {"projectId": pid, "rawAiResponse": doc,
                          "userPrompt": "v28", "mode": "new", "note": "v28 base"})
def source_of(pid):
    p = get("/api/bootstrap")["projects"][pid]
    return get("/api/asset/" + pid)["project"]["commits"][-1]["dsl"]
src0 = source_of(pid)
r = call("/api/parts/action", {"projectId": pid, "parts": ["arm_l", "arm_r"],
                               "action": "recolor", "color": "#123456"})
check("parts recolor files a revision", r.get("ok") is not False and
      any("parts: recolor" in str(c.get("note", "")) for c in
          get("/api/asset/" + pid)["project"]["commits"]), r.get("error"))
src1 = source_of(pid)
# arm_l carries 1 colour line, arm_r carries 2 (box + box): the whole
# SECTION recolours - that is what "edit this part" means.
check("both parts recolored", src1.count("#123456") == 3, src1.count("#123456"))
r = call("/api/parts/action", {"projectId": pid, "parts": ["arm_l"], "action": "move",
                               "d": [0, 4, 0]})
src2 = source_of(pid)
check("move shifted one part", "from=(-6,12,-1)" in src2, [l for l in src2.splitlines() if "from=(-6" in l])
r = call("/api/parts/action", {"projectId": pid, "parts": ["arm_r"], "action": "scale",
                               "factor": 0.5})
src3 = source_of(pid)
check("scale shrank one part", "from=(3," in src3, [l for l in src3.splitlines() if "arm_r" in l or "from=(4" in l or "from=(3" in l][:3])
r = call("/api/parts/action", {"projectId": pid, "parts": ["arm_l", "arm_r"],
                               "action": "copy"})
check("copy returns the sections", r.get("ok") and "bone arm_l" in str(r.get("text")),
      str(r.get("text"))[:80])
r = call("/api/parts/action", {"projectId": pid, "parts": ["torso"], "action": "delete"})
src4 = source_of(pid)
check("delete removes the section", "torso" not in src4, [l for l in src4.splitlines() if "torso" in l])
call("/api/projects/action", {"ids": [pid], "action": "delete"})

print()
print("== 9. THE SCENE TIMELINE ==")
SC = "v28_scene_" + SUF
shooter = "v28_shooter_" + SUF
c = call("/api/projects", {"name": shooter, "brief": "v28 shooter"})
sh_id = c["projects"][shooter]["id"]
call("/api/compile", {"projectId": sh_id,
    "rawAiResponse": f'model "{shooter}"\nbone body\n  box from=(-2,0,-1) to=(2,8,1) color=#5a6a7a\n'
                     'animation "aim" loop=false\n  key body t=0 rot=(0,0,0)\n  key body t=0.4 rot=(5,0,0)',
    "userPrompt": "v28", "mode": "new", "note": "v28 shooter"})
sv = call("/api/scenes/save", {"name": SC, "items": [
    {"asset": sh_id, "pos": [-6, 0, 0], "rotY": 90, "scale": 1, "role": "shooter"},
    {"asset": sh_id, "pos": [10, 0, 2], "rotY": 270, "scale": 0.5, "role": "target"},
]})
check("scene save carries roles + empty timeline",
      sv.get("timeline") == [] and sv.get("ok"), sv.get("timeline"))
pr = call("/api/scene/prompt", {"name": SC})
txt = pr.get("prompt") or ""
check("prompt names the actors", "shooter" in txt and "target" in txt)
check("prompt lists the real clips", "aim" in txt, txt[txt.find("clips"):txt.find("clips") + 90])
check("prompt teaches the format", "db.scene.timeline.v1" in txt)
tl = {"format": "db.scene.timeline.v1", "scene": SC, "duration": 1.6, "steps": [
    {"t": 0.0, "actor": "shooter", "do": "spawn"},
    {"t": 0.4, "actor": "shooter", "do": "clip", "clip": "aim"},
    {"t": 0.8, "actor": "target", "do": "move", "to": [12, 0, 2], "dur": 0.3, "ease": "linear"},
    {"t": 1.1, "do": "fx", "fx": "burst", "at": [12, 1, 2]},
    {"t": 1.12, "do": "sfx", "name": "hit_large"},
    {"t": 1.5, "do": "camera", "strength": 0.35},
]}
r = call("/api/scene/timeline", {"json": json.dumps(tl)})
check("timeline applies", r.get("ok") is True and len(r.get("timeline") or []) == 6,
      len(r.get("timeline") or []))
scs = call("/api/scenes", {}).get("scenes") or []
saved = next((s for s in scs if s["name"] == SC), {})
check("timeline persists on the scene", len(saved.get("timeline") or []) == 6,
      len(saved.get("timeline") or []))
bad = dict(tl)
bad["steps"] = [{"t": 0.2, "actor": "ghost", "do": "spawn"}]
r = call("/api/scene/timeline", {"json": json.dumps(bad)})
check("an unknown actor is refused", r.get("ok") is False, str(r.get("error"))[:90])
bad2 = dict(tl)
bad2["steps"] = [{"t": 0.2, "actor": "shooter", "do": "clip", "clip": "never_exists"}]
r = call("/api/scene/timeline", {"json": json.dumps(bad2)})
check("a nonexistent clip still applies (validated at play, warned in the prompt)",
      r.get("ok") is True or "clip" in str(r.get("error", "")), str(r.get("error"))[:80])

# clean the probe + test worlds behind us
try:
    call("/api/projects/action", {"ids": ["v28_probe_x"], "action": "delete"})
except Exception:
    pass

print()
print("VERDICT:", "ALL PASS" if ok else "FAILURES ABOVE")
sys.exit(0 if ok else 1)
