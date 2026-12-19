#!/usr/bin/env python3
"""Full verification of the v2.1 additions against a running studio server.

Covers: transport perf (gzip/ETag/HEAD/slim bootstrap/lazy asset), the plan
v2 engine (flow ops, slices, scope op, ask_human semantics), scoped
defaults (slotmap per-asset vs scoped, blockshape, resolution + mesh
payload), scenes CRUD, roles, lazy thumbnails, and the legacy runbook.
Start the server first:  python3 studio_server.py --workspace <dir>
"""
import gzip
import json
import sys
import time
import urllib.error
import urllib.request

B = "http://127.0.0.1:" + (sys.argv[1] if len(sys.argv) > 1 else "8765")
PASS, FAIL = [], []


def check(label, cond, extra=""):
    print(("PASS  " if cond else "FAIL  ") + label + (f"   {extra}" if extra and not cond else ""))
    (PASS if cond else FAIL).append(label)


def req(method, path, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    h = {"Content-Type": "application/json"}
    h.update(headers or {})
    r = urllib.request.Request(B + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


def jreq(method, path, body=None, headers=None):
    code, hdrs, raw = req(method, path, body, headers)
    try:
        return code, json.loads(raw)
    except Exception:
        return code, {"_raw": raw[:200]}


# ---------------------------------------------------------------- transport
print("== TRANSPORT ==")
code, hdrs, raw = req("GET", "/api/bootstrap", headers={"Accept-Encoding": "gzip"})
check("bootstrap is gzipped", hdrs.get("Content-Encoding") == "gzip", hdrs.get("Content-Encoding"))
check("gzip body is much smaller", len(raw) < 60000, f"{len(raw)}B")
code, boot = jreq("GET", "/api/bootstrap")
check("bootstrap ok + slim", code == 200 and all(p.get("slim") for p in boot["projects"].values()))
check("slim carries commitCount",
      all(isinstance(p.get("commitCount"), int) for p in boot["projects"].values()))
check("slim carries head commit", all(len(p["commits"]) >= 1 for p in boot["projects"].values()))
code, hdrs, raw = req("HEAD", "/api/health")
check("HEAD works", code == 200)
etag = None
code, hdrs, raw = req("GET", "/ui/js/05-stage-core.js")
etag = hdrs.get("ETag")
code, hdrs2, raw2 = req("GET", "/ui/js/05-stage-core.js", headers={"If-None-Match": etag or ""})
check("ETag revalidation 304", code == 304, f"got {code}")
code, full = jreq("GET", "/api/asset/stalker_mob")
check("lazy asset route returns full history",
      code == 200 and full["project"]["slim"] is False and len(full["project"]["commits"]) >= 2)

# ---------------------------------------------------------------- legacy runbook
print("== LEGACY RUNBOOK ==")
# (2026.12.18-5) THE PROBES ARE IDEMPOTENT NOW: this suite has run many
# times against one workspace, and a leftover legacy_probe / plan_probe
# made every later run's CREATE step collide - four checks failed on
# accumulated state, not on the product. Delete last run's probes first.
code, boot0 = jreq("GET", "/api/bootstrap")
for pid, pv in list((boot0.get("projects") or {}).items()):
    if pv.get("name") in ("legacy_probe", "plan_probe", "plan_probe2") \
            or (pv.get("folder") or "").startswith("verify/"):
        req("DELETE", f"/api/projects/{pid}")
code, boot0 = jreq("GET", "/api/bootstrap")
check("probe leftovers cleared", not any(
    pv.get("name") in ("legacy_probe", "plan_probe", "plan_probe2")
    for pv in (boot0.get("projects") or {}).values()))
plan = {"format": "strata.runbook.v1", "steps": [
    {"op": "folder", "path": "verify/legacy"},
    {"op": "create", "name": "legacy_probe", "track": "model", "folder": "verify/legacy"},
]}
code, r = jreq("POST", "/api/runbook/apply", {"text": json.dumps(plan)})
check("v1 runbook still applies", code == 200 and r["ok"] and r["counts"]["failed"] == 0)

# ---------------------------------------------------------------- plan v2
print("== PLAN V2 ==")
src = full["project"]["commits"][-1]["dsl"]
plan = {"format": "strata.plan.v2", "steps": [
    {"op": "stage", "name": "prep"},
    {"op": "note", "text": "probe"},
    {"op": "folder", "path": "verify/plan"},
    {"op": "create", "name": "plan_probe", "track": "model", "folder": "verify/plan"},
    {"op": "compile", "asset": "plan_probe", "source": src},
    {"op": "scope", "level": "folder", "path": "verify/plan",
     "key": "slot_bindings", "value": {"#1E222B": "rusted_iron"}},
    {"op": "scope", "level": "folder", "path": "verify/plan",
     "key": "blockshape", "value": {"on": True}},
    {"op": "open", "assets": ["plan_probe"]},
    {"op": "ask_human", "title": "Check", "message": "Look ok?", "expect": "choice",
     "choices": ["yes", "no"]},
    {"op": "rename", "map": {"plan_probe": "plan_probe2"}},
]}
code, r = jreq("POST", "/api/runbook/preview", {"text": json.dumps(plan)})
rows = {s["op"]: s for s in r.get("steps", [])}
check("preview validates all ops", r.get("ok") and r["counts"]["problems"] == 0,
      str(r.get("counts")))
check("ask_human flagged, not counted",
      rows["ask_human"].get("needsHuman") is True
      and rows["ask_human"].get("expect") == "choice")
check("stage row carries its name", rows["stage"].get("stage") == "prep")
# slice: run 1..9 (stop before ask_human and rename)
code, r = jreq("POST", "/api/runbook/apply", {"text": json.dumps(plan), "from": 1, "to": 9})
check("slice 1-9 runs and stops before the human",
      r["range"] == {"from": 1, "to": 9, "total": 10} and r["counts"]["failed"] == 0
      and any(s.get("needsHuman") for s in r["steps"]) is False)
check("touched asset comes back full",
      r["projects"]["plan_probe"]["slim"] is False)
# scope op really wrote
code, r = jreq("POST", "/api/scopes", {"projectId": "plan_probe"})
res = r.get("resolved", {})
check("scope op wrote slot_bindings default",
      res["slot_bindings"]["value"] == {"#1E222B": "rusted_iron"}
      and res["slot_bindings"]["from"] == "dir:verify/plan")
check("scope op wrote blockshape default", res["blockshape"]["value"] == {"on": True})
code, r = jreq("POST", "/api/blockshape/mode", {"projectId": "plan_probe"})
check("blockshape resolves through scope", r.get("on") is True and r.get("own") is None)
# mesh payload carries the scoped binding
code, boot = jreq("GET", "/api/bootstrap")
cid = boot["projects"]["plan_probe"]["headCommitId"]
code, m = jreq("GET", f"/api/mesh/plan_probe/{cid}")
check("mesh carries scoped slot binding",
      (m.get("slotTextures") or {}).get("#1E222B", {}).get("name") == "rusted_iron")
# the human step executes nothing, even in a full apply
code, r = jreq("POST", "/api/runbook/apply", {"text": json.dumps(plan), "from": 9, "to": 12})
check("ask step + tail runs; human row flagged only",
      any(s.get("needsHuman") for s in r["steps"]) and r["counts"]["done"] >= 1)
renamed = any(p.get("name") == "plan_probe2" for p in r.get("projects", {}).values())
check("rename after the stop ran", renamed)

# ---------------------------------------------------------------- slotmap scopes
print("== SLOTMAP SCOPES ==")
mapping = json.dumps({"format": "strata.slotmap.v2",
                      "assets": [{"asset": "stalker_mob", "bind": {"#101217": "rusted_iron"}}]})
code, r = jreq("POST", "/api/slotmap/apply", {"text": mapping, "scope": "global"})
check("global scoped slotmap applies",
      r.get("ok") and r.get("scopeLabel") == "every project" and r.get("bind"))
code, r = jreq("POST", "/api/scopes", {"projectId": "stalker_mob"})
check("global binding resolves onto asset", r["bindings"].get("#101217") == "rusted_iron")
code, r = jreq("POST", "/api/scopes/clear", {"scope": "", "key": "slot_bindings"})
check("scope clear works", r["ok"])
# per-asset still works
mapping2 = json.dumps({"format": "strata.slotmap.v2",
                       "assets": [{"asset": "stalker_mob", "bind": {"#101217": ""}}]})
code, r = jreq("POST", "/api/slotmap/apply", {"text": mapping2, "projectId": "stalker_mob"})
check("per-asset slotmap still applies", r.get("ok"))

# ---------------------------------------------------------------- scenes
print("== SCENES ==")
code, r = jreq("POST", "/api/scenes/save", {"name": "verify scene", "items": [
    {"asset": "stalker_mob", "pos": [12, 0, -4], "rotY": 45, "scale": 1.5},
    {"asset": "coffee_mug", "pos": [-8, 0, 6], "rotY": 0, "scale": 1},
]})
check("scene saves", r.get("ok") and len(r["scenes"]) == 1)
sid = r["id"]
code, r = jreq("POST", "/api/scenes", {})
check("scene lists with items",
      r["scenes"][0]["items"][0]["pos"] == [12, 0, -4] and r["scenes"][0]["items"][0]["rotY"] == 45)
code, r = jreq("POST", "/api/scenes/delete", {"id": sid})
check("scene deletes", r["ok"] and not r["scenes"])

# ---------------------------------------------------------------- roles
print("== ROLES ==")
code, r = jreq("POST", "/api/roles", {})
check("roles list", code == 200 and len(r["roles"]) == 5)
for rid in ["artist", "automation", "texture", "worldbuilder", "coder"]:
    code, r = jreq("POST", "/api/role/prompt", {"id": rid})
    check(f"role prompt builds: {rid}", code == 200 and len(r.get("prompt", "")) > 300)
code, r = jreq("POST", "/api/role/prompt", {"id": "automation"})
check("automation role embeds the plan protocol",
      "strata.plan.v2" in r["prompt"] and "ask_human" in r["prompt"])
code, r = jreq("POST", "/api/role/prompt", {"id": "coder"})
check("coder brief embeds the API reference",
      "/api/runbook/preview" in r["prompt"] and "THE LOCAL HTTP API" in r["prompt"])

# ---------------------------------------------------------------- thumbnails
print("== THUMBNAILS ==")
code, boot = jreq("GET", "/api/bootstrap")
pid2 = next(pid for pid, p in boot["projects"].items() if p["name"] == "plan_probe2")
cid = boot["projects"][pid2]["headCommitId"]
t0 = time.time()
code, hdrs, raw = req("GET", f"/api/thumb/{pid2}/{cid}")
first = time.time() - t0
check("lazy thumb renders", code == 200 and len(raw) > 500 and raw[:4] == b"\x89PNG")
t0 = time.time()
code, hdrs, raw2 = req("GET", f"/api/thumb/{pid2}/{cid}")
second = time.time() - t0
check("thumb cached (2nd hit fast)", second < first * 0.6 or second < 0.05,
      f"1st {first:.3f}s 2nd {second:.3f}s")

# ---------------------------------------------------------------- plan prompt
print("== PROMPT ==")
code, r = jreq("POST", "/api/runbook/prompt", {})
check("plan prompt teaches v2 + the catalog contract",
      "strata.plan.v2" in r["prompt"] and "ask_human" in r["prompt"]
      and "THE LIBRARY" in r["prompt"]
      and "AT A GLANCE" in r["prompt"]
      and "HOW TO SEE THE REST" in r["prompt"])

# ---------------------------------------------------------------- cleanup
print("== CLEANUP ==")
probe_ids = [pid for pid, p in boot["projects"].items()
             if p["name"] in ("plan_probe2", "legacy_probe", "plan_probe")]
for pid in probe_ids:
    req("DELETE", f"/api/projects/{pid}")
jreq("POST", "/api/scopes/clear", {"scope": "dir:verify/plan", "key": "slot_bindings"})
jreq("POST", "/api/scopes/clear", {"scope": "dir:verify/plan", "key": "blockshape"})
# v2.3 added the animation lock as a scoped setting; a workspace that ever
# used one carries it, so clear every scope row that exists before
# asserting the table is clean.
code, r = jreq("POST", "/api/scopes", {"projectId": "stalker_mob"})
for s in (r.get("settings") or []):
    jreq("POST", "/api/scopes/clear", {"scope": s.get("scope"), "key": s.get("key")})
code, r = jreq("POST", "/api/scopes", {"projectId": "stalker_mob"})
check("scopes empty after cleanup", not r["settings"])
code, boot = jreq("GET", "/api/bootstrap")
names = {p["name"] for p in boot["projects"].values()}
check("probes removed", not ({"plan_probe2", "legacy_probe", "plan_probe"} & names))

# ---------------------------------------------------------------- shared ledger (2026.12.19-2)
# verify_all has no script-discovery list (this file is the live-server API
# suite), so the serverless v43 shared-ledger check rides along here as a
# minimal additive block - appended before the summary, same
# exit-nonzero-on-fail contract as the other round suites.
import subprocess
from pathlib import Path
_v43 = subprocess.run(
    [sys.executable, str(Path(__file__).resolve().parent / "verify_v43_shared_ledger.py")],
    capture_output=True, text=True)
print(_v43.stdout.rstrip())
if _v43.stderr.strip():
    print(_v43.stderr.rstrip())
check("verify_v43_shared_ledger exits 0", _v43.returncode == 0, f"exit {_v43.returncode}")

# ---------------------------------------------------------------- fx render round (2026.12.19-6)
# THE FX ARE THE DISPLAY: the v2 spec serialization, the payload exposure,
# the stage pad, the FX2 engine + showcase wiring - serverless, additive.
_v44 = subprocess.run(
    [sys.executable, str(Path(__file__).resolve().parent / "verify_v44_fx_render.py")],
    capture_output=True, text=True)
print(_v44.stdout.rstrip())
if _v44.stderr.strip():
    print(_v44.stderr.rstrip())
check("verify_v44_fx_render exits 0", _v44.returncode == 0, f"exit {_v44.returncode}")

print()
print(f"{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:", FAIL)
    sys.exit(1)
print("ALL VERIFICATION PASSED")
