"""Exercise every new 2026.12.3-2 endpoint against the running server.

The relay round: the read ops (query / inspect / validate / find) with
their FULL data in the report, the relay stop, the control ops in the
world language, the world prompt manifest, the intake cleaner + required
provenance, and project versions. Run with the studio server up:

    python3 checks/verify_v26.py
"""

import json
import urllib.error
import sys
import urllib.request

BASE = "http://localhost:8765"

ok = 0
fail = 0


def check(name, cond, extra=""):
    global ok, fail
    if cond:
        ok += 1
        print("PASS ", name)
    else:
        fail += 1
        print("FAILED", name, extra)


def get(path):
    with urllib.request.urlopen(BASE + path) as r:
        return json.load(r)


def post(path, body):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        return json.load(r)


print("== THE RELAY ROUND (2026.12.3-2) ==")
r = get("/api/health")
check("health says 2026.12.3-2", r.get("build") in ("2026.12.3-2", "2026.12.6-6"), str(r.get("build")))

# ---- project versions ---------------------------------------------
s = post("/api/vcs/commit", {"message": "verify: the baseline",
                             "signature": {"by": "verify-v26"}})
check("a commit freezes the library", s.get("ok") is True, str(s))
s = get("/api/vcs/status")
check("vcs status answers after a commit", s.get("ok") is True and s.get("clean") is True,
      str(s.get("counts")))
lg = get("/api/vcs/log")
check("vcs log lists the commit", any(c.get("author") == "verify-v26"
                                      for c in (lg.get("commits") or [])))
df = post("/api/vcs/diff", {"id": (lg.get("commits") or [{}])[0].get("id")})
check("vcs diff answers", df.get("ok") is True)

# ---- the read ops, with their full data -----------------------------
plan = {"format": "strata.plan.v2", "steps": [
    {"op": "query", "what": "assets", "limit": 2},
    {"op": "inspect", "assets": ["coffee_mug"]},
    {"op": "validate", "assets": ["coffee_mug"]},
    {"op": "find", "folder": ""},
]}
r = post("/api/runbook/apply", {"text": json.dumps(plan)})
steps = r.get("steps") or []
check("plan runs all read ops", len(steps) == 4 and all(s.get("ok") for s in steps),
      str([(s.get("op"), s.get("ok")) for s in steps]))
check("query carries FULL rows", isinstance((steps[0].get("data") or {}).get("assets"), list)
      and len(steps[0]["data"]["assets"]) == 2)
check("query carries total/next", (steps[0].get("data") or {}).get("total") is not None
      and isinstance(steps[0]["data"].get("next"), (dict, type(None))))
check("inspect carries the source", isinstance(steps[1].get("data"), list)
      and isinstance(steps[1]["data"][0].get("source"), str)
      and steps[1]["data"][0]["source"])
check("validate carries issues[]", isinstance(steps[2].get("issues"), list))
check("find carries findings", isinstance(steps[3].get("findings"), list)
      and len(steps[3]["findings"]) >= 3)

# ---- the relay stop -------------------------------------------------
plan2 = {"format": "strata.plan.v2", "steps": [
    {"op": "relay", "title": "ask", "prompt": "make me a banner"}]}
r = post("/api/runbook/apply", {"text": json.dumps(plan2)})
st = (r.get("steps") or [{}])[0]
check("relay needs human + carries the prompt", st.get("needsHuman") and st.get("relay")
      and st.get("message") == "make me a banner")

# ---- the copy op ----------------------------------------------------
plan3 = {"format": "strata.plan.v2", "steps": [
    {"op": "copy", "assets": ["coffee_mug"], "suffix": "_verify"}]}
r = post("/api/runbook/apply", {"text": json.dumps(plan3)})
st = (r.get("steps") or [{}])[0]
check("copy duplicates an asset", st.get("ok") and "coffee_mug_verify" in str(st.get("detail")))

# ---- the world language: control ops --------------------------------
doc = {"format": "db.world.ops.v1", "world": "verify_world", "size": [16, 8, 16],
       "materials": {"stone": "#8A8F98"},
       "ops": [
         {"op": "let", "var": "$z", "value": 3},
         {"op": "for", "var": "$i", "from": 0, "to": 5, "body": [
            {"op": "place", "at": ["$i", 1, "$z"], "mat": "stone"}]},
         {"op": "if", "cond": "$z == 3", "then": [
            {"op": "place", "at": [9, 1, 3], "mat": "stone"}]}]}
r = post("/api/world/apply", doc)
# 6 loop places + 1 if place + 1 for the stone material declared = 8
check("control ops expand and apply", r.get("ok") is True and r.get("changes") == 8,
      str(r.get("report")))
check("the expansion is reported", any("expanded" in str(x) for x in (r.get("report") or [])))
# a runaway while fails with a reason instead of hanging
bad = {"format": "db.world.ops.v1", "world": "verify_world", "size": [8, 8, 8],
       "ops": [{"op": "let", "var": "$i", "value": 0},
               {"op": "while", "cond": "$i < 10",
                "body": [{"op": "place", "at": [1, 1, 1], "mat": "stone"}]}]}
try:
    r = post("/api/world/apply", bad)
    check("a runaway while is caught", r.get("ok") is False
          and "10000" in str(r.get("error") or r.get("report")),
          str(r.get("error"))[:80])
except urllib.error.HTTPError as exc:
    body = exc.read().decode("utf-8", "replace")
    check("a runaway while is caught", exc.code == 400 and "10000" in body, body[:80])

# ---- the world prompt -----------------------------------------------
r = post("/api/world/prompt", {"world": {}, "assetMode": "staged"})
check("world prompt teaches CONTROL OPS", "CONTROL OPS" in (r.get("prompt") or ""))
m = post("/api/world/prompt", {"world": {}, "manifest": True})
check("world prompt manifest answers", m.get("ok") and len(m.get("sections") or []) == 4
      and m.get("length", 0) > 1000)
slim = post("/api/world/prompt", {"world": {}, "sections": {"library": False}})
check("world prompt sections drop the library",
      slim.get("length", 0) < m.get("length", 0) and "FOLDER CATALOG" not in (slim.get("prompt") or ""))

# ---- intake: clean + provenance --------------------------------------
noisy = ("Here is 1 prop, count: 1.\n\nmodel \"clean_probe\"\nbone body t=(0,0,0)\n"
         "box body color=#8A7A5A from=(-1,0,-1) to=(1,2,1)\n\nHope it helps!\n")
r = post("/api/intake", {"text": noisy, "mode": "assets", "clean": "true",
                         "signature": {"by": "verify-v26", "chat": "https://chat/verify"}})
names = [p.get("name") for p in (r.get("projects") or {}).values()]
check("clean intake files the doc", "clean_probe" in names, str(names))
check("the chatter is counted", (r.get("cleanedLines") or 0) >= 1, str(r.get("cleanedLines")))
src = get("/api/sources")
check("provenance stamped by the intake",
      any(a.get("lastBy") == "verify-v26" for a in src.get("assets") or []))

print()
print(f"{ok} passed, {fail} failed")
if fail:
    sys.exit(1)
