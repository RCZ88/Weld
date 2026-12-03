#!/usr/bin/env python3
"""Exercise every new 2026.12.2-5 endpoint against the running server.

The world's new vocabulary (tex brush, groups, anims, sun, events), the
selection-scoped batch rounds, the errors overview, the texture groups,
the note/signature parsing, and the sfx DSL.
"""
import json
import re
import sys
import urllib.request
import urllib.error

B = "http://127.0.0.1:8765"
PASS, FAIL = [], []


def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, data=data,
                               headers={"Content-Type": "application/json"},
                               method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read())
        except Exception:
            return e.code, {}


def check(name, ok, detail=""):
    (PASS if ok else FAIL).append(name)
    print(("PASS  " if ok else "FAIL  ") + name + (f"  [{detail}]" if detail and not ok else ""))


print("== BUILD ==")
s, r = req("GET", "/api/health")
check("health says 2026.12.2-5", r.get("build") == "2026.12.2-5", str(r.get("build")))

print("== WORLD OPS: the new vocabulary ==")
doc = {"format": "db.world.ops.v1", "world": "v25 check", "size": [96, 48, 96], "ops": [
    {"op": "fill", "from": [0, 0, 0], "to": [95, 0, 95],
     "block": {"form": "cube", "mat": "grass", "tex": "none_such"}},
    {"op": "group", "name": "canopy", "from": [10, 1, 10], "to": [14, 5, 14]},
    {"op": "fill", "from": [10, 1, 10], "to": [14, 5, 14], "block": {"form": "cube", "mat": "wood"}},
    {"op": "anim", "group": "canopy", "kind": "wind", "amp": 0.2, "speed": 1.4},
    {"op": "anim", "group": "nope", "kind": "wind"},          # must SKIP, not crash
    {"op": "sun", "az": 300, "el": 20, "sky": 0.6},
    {"op": "texture", "mat": "grass", "tex": "none_such"},    # bind without a library: still binds
    {"op": "paint", "group": "canopy", "tex": None},          # strip to colour
    {"op": "sfx", "name": "boom", "at": [12, 3, 12]},
    {"op": "vfx", "name": "burst", "at": [12, 3, 12], "scale": 2},
    {"op": "projectile", "name": "arrow", "from": [0, 2, 0], "to": [12, 3, 12], "speed": 90},
    {"op": "camera", "strength": 0.4},
    {"op": "bogus"},                                          # unknown op: SKIPPED + report
]}
s, r = req("POST", "/api/world/apply", {**doc, "apply": True})
check("world apply ok", r.get("ok") and r.get("changes", 0) > 9000, str(r)[:120])
w = r.get("world") or {}
check("cell carries placed tex", "tex" in (list(w.get("blocks", {}).values())[0] if w.get("blocks") else {}))
check("groups saved", (w.get("groups") or {}).get("canopy", {}).get("box") == [10, 1, 10, 14, 5, 14])
check("anim saved", (w.get("anims") or {}).get("canopy", {}).get("kind") == "wind")
check("sun op applied", (w.get("sun") or {}).get("az") == 300)
evs = r.get("events") or []
check("events returned, not saved", len(es := evs) == 4 and "events" not in (w or {}), str(evs)[:100])
check("unknown op reported", any("bogus" in str(x) for x in r.get("report", [])))
check("bad anim skipped", any("nope" in str(x) for x in r.get("report", [])))
check("paint stripped tex", "tex" not in w["blocks"]["12,3,12"])
check("canvas cap raised", w.get("size") == [96, 48, 96])

print("== WORLD PROMPT: the whole library + the current world ==")
s, r = req("POST", "/api/world/prompt", {"world": {
    "name": "v25 check", "size": [96, 48, 96],
    "materials": {"grass": "#5FA052", "wood": "#9A7248"},
    "materialCounts": {"grass": 9216, "wood": 125},
    "assets": [], "groups": {"canopy": {"box": [10, 1, 10, 14, 5, 14]}},
    "anims": {"canopy": {"kind": "wind", "amp": 0.2, "speed": 1.4, "phase": 0}},
    "sun": {"az": 300, "el": 20, "sky": 0.6, "exposure": 1.15}}})
p = r.get("prompt") or ""
check("prompt builds", r.get("ok") and len(p) > 3000, str(len(p)))
for kw in ["THE WORLD AS IT STANDS", "canopy", "wind", "explode", "projectile",
           "SAVING: automatic", "sfx", "sun"]:
    check(f"prompt teaches {kw!r}", kw in p)
check("prompt counts from client", "9,216" in p or "9216" in p)
check("prompt lists real assets", "good_tower" in p or "stalker_mob" in p)

print("== A BROKEN ASSET, for the counters below ==")
broken = """## v25_broken
```design
design v25_broken
solid broken from=nothing extrude h=10
```
Deliberately broken.
"""
s, r = req("POST", "/api/intake", {"text": broken, "mode": "assets", "dup": "version"})
check("broken asset filed", (r.get("intake") or [{}])[0].get("status") == "FAIL", str(r)[:150])

print("== ERRORS OVERVIEW ==")
s, r = req("GET", "/api/errors")
check("errors ok", r.get("ok") is True)
check("errors counted", r.get("total", 0) >= 1, str(r.get("total")))
check("folders counted", any(f.get("errors", 0) >= 1 for f in r.get("folders", [])))

print("== SELECTION-SCOPED ROUNDS ==")
s, r = req("POST", "/api/prompt/fixbatch", {"projectIds": [], "includeSource": False})
check("empty selection: empty round", r.get("ok") and r.get("count", 0) == 0)
s, r = req("POST", "/api/prompt/restyle", {"projectIds": [], "styleLock": " "})
check("empty selection restyle: clean error", r.get("ok") is False, str(r)[:120])
# a selection round lists exactly the ticked names
s, allp = req("GET", "/api/query?what=assets")
names = [a["name"] for a in allp.get("assets", [])]
pick = names[:2]
s, r = req("POST", "/api/prompt/restyle", {"projectIds": pick, "styleLock": "palette: soot"})
listed = [i["name"] for i in (r.get("items") or [])]
check("selection restyle lists exactly the ticked", sorted(listed) == sorted(pick), f"{listed} vs {pick}")

print("== TEXTURE GROUPS ==")
s, r = req("POST", "/api/texgroups/save", {"name": "v25 group", "textures": ["a", "b", "b"], "source": "manual"})
check("group saved + de-duped", r.get("ok") and
      len([g for g in r["groups"] if g["name"] == "v25 group"][0]["textures"]) == 2)
s, r = req("POST", "/api/texgroups/save", {"name": "v25 group", "textures": ["c"]})
check("group upsert by name", len([g for g in r["groups"] if g["name"] == "v25 group"][0]["textures"]) == 1)
s, r = req("POST", "/api/texgroups/delete", {"name": "v25 group"})
check("group deleted", not any(g["name"] == "v25 group" for g in r.get("groups", [])))
s, r = req("GET", "/api/texgroups")
check("groups GET", r.get("ok") is True and isinstance(r.get("groups"), list))

print("== INTAKE: notes + signature parse ==")
answer = """## v25_widget
```design
design v25_widget
profile body
  circle r=3
solid v25_widget from=body extrude h=8
```
Rebuilt so the cap closes.

{"signature": {"by": "v25-verifier", "chat": "https://example/c", "note": "v25 round"}}
"""
s, r = req("POST", "/api/intake", {"text": answer, "mode": "assets", "dup": "version"})
rows = r.get("intake") or []
check("filed", len(rows) == 1 and rows[0]["name"] == "v25_widget", str(rows))
check("signature echoed", (r.get("signature") or {}).get("by") == "v25-verifier")
s, r = req("GET", "/api/sources")
grp = [g for g in r.get("sources", []) if g.get("by") == "v25-verifier"]
check("provenance stamped", len(grp) == 1 and "v25_widget" in grp[0]["assets"], str(grp))
s, r = req("GET", "/api/asset/v25_widget")
notes = [c.get("note") for c in ((r.get("project") or {}).get("commits") or [])]
check("revision note is the AI line", any("Rebuilt" in (n or "") for n in notes), str(notes))

print("== SFX DSL ==")
sfx_src = '''model v25_sfx_model
bone body
  box from=(-4,0,-2) to=(4,12,2) color=#8a5a3a
sfx slam boom dur=0.5 noise=0.6
sfx swing slash freq2=200
sfx bad thump wave=triangle freq=900 gain=0.4
animation atk loop=false
  key t=0 bone=body rot=(0,0,0)
  key t=0.4 bone=body rot=(0,90,0)
  event sfx "swing" t=0.2 sfx=swing
  event sfx "slam" t=0.38 sfx=slam
  event sfx "odd" t=0.4 sfx=not_defined_here
'''
s, r = req("POST", "/api/intake", {"text": "## v25_sfx_model\n```\n" + sfx_src + "\n```\nA model with custom sfx.",
                                    "mode": "assets", "dup": "version"})
rows = r.get("intake") or []
check("sfx model compiles", rows and rows[0]["status"] == "PASS", str(rows)[:200])
pid = rows[0].get("projectId") if rows else ""
s, r = req("GET", f"/api/asset/{pid}") if pid else (0, {})
proj = r.get("project") or {}
cid = proj.get("headCommitId") or ""
s, r = req("GET", f"/api/mesh/{pid}/{cid}") if cid else (0, {})
blob = json.dumps(r)
check("sfx defs in payload", '"slam"' in blob and '"voice": "boom"' in blob, blob[:200])

print("== STRUCTURE note statement ==")
note_src = '''structure v25_notes size=(8,8,8)
note "the keep predates the wall"
material stone stone_brick color=#8A8F98
fill (0,0,0) (7,2,7) material=stone
'''
s, r = req("POST", "/api/intake", {"text": "## v25_notes\n```\n" + note_src + "\n```\nA keep with a note.",
                                   "mode": "assets", "dup": "version"})
rows = r.get("intake") or []
check("structure with note compiles", rows and rows[0]["status"] == "PASS", str(rows))
s, r = req("GET", "/api/asset/v25_notes")
blob = json.dumps(r)
check("note in report/payload", "the keep predates" in blob, blob[:200])

print()
print(f"{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILED:", ", ".join(FAIL))
    sys.exit(1)
print("V2.5 VERIFICATION PASSED")
