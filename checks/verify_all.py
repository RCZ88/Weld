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

# ------------------------------------------------- chip + vocab + texbind round (2026.12.20-9)
# THE DEAD CHIP, THE MISSING VOCAB, THE BLIND TEXTURE MAPPING: the HUD
# chip only exists while usable, the batch grammar cut stops at the brief
# (the vfx/sfx vocabulary rides every builder), the batch type pickers
# speak the bank kinds, the settings page shows the effective/inherited
# map with previews, edits inline, and carries the folder-scoped UPDATE
# CHILDREN button. The live section needs THIS server, so the port rides.
_v47 = subprocess.run(
    [sys.executable, str(Path(__file__).resolve().parent
                         / "verify_v47_chip_vocab_texbind.py"),
     sys.argv[1] if len(sys.argv) > 1 else "8765"],
    capture_output=True, text=True)
print(_v47.stdout.rstrip())
if _v47.stderr.strip():
    print(_v47.stderr.rstrip())
check("verify_v47_chip_vocab_texbind exits 0", _v47.returncode == 0, f"exit {_v47.returncode}")

# ------------------------------------------------- grammar rules round (2026.12.20-10)
# THE batch3_weapons_fx V2 BANK AUDIT: bez(...) torn apart by a bare
# comma split, two disagreeing ease lists, light color=track: promised by
# the grammar but refused by the parser, emit curve errors at "line 0"
# calling the curve a track name, kind=mesh=slag_chunk chained equals
# with a kinds-only hint, and a 2.4s scorch decal flagged for landing
# its flash and core on the same frame. Plus the four rules STATED for
# AI authors: canonical eases + kind=mesh syntax, the inline-curve vs
# named-track matrix, the units (metres, m/s, 16 voxels per metre), and
# the canonical weapon bindings (muzzle_tip / hl_fire) in BOTH the model
# and the VFX manuals. Fully offline - no server needed.
_v48 = subprocess.run(
    [sys.executable, str(Path(__file__).resolve().parent
                         / "verify_v48_fx2_grammar_rules.py")],
    capture_output=True, text=True)
print(_v48.stdout.rstrip())
if _v48.stderr.strip():
    print(_v48.stderr.rstrip())
check("verify_v48_fx2_grammar_rules exits 0", _v48.returncode == 0, f"exit {_v48.returncode}")

# ------------------------------------------------- the AI eyes round (2026.12.21-1)
# THE AI EYES: the self-check an AI can run itself (tests + measures +
# the SEEING report - render metrics, footprint, turnaround PNG) served
# over HTTP, the plan op and MCP with the same JSON; automation parity
# (selfcheck/coverage/audit reads, the fixbatch repair stop, the export
# write, the fence, the teaching); the speed work (report=False compile,
# the mesh cache keyed on the library generation, the bank-defs memo,
# undo/redo bumps); the performance recorder (windowed + unlimited, the
# client half, persisted per-op numbers); and the client (node checks,
# the mirrors, the new doors, BUILD 2026.12.21-1). Fully offline.
_v49 = subprocess.run(
    [sys.executable, str(Path(__file__).resolve().parent
                         / "verify_v49_ai_eyes_perf.py")],
    capture_output=True, text=True)
print(_v49.stdout.rstrip())
if _v49.stderr.strip():
    print(_v49.stderr.rstrip())
check("verify_v49_ai_eyes_perf exits 0", _v49.returncode == 0, f"exit {_v49.returncode}")

# ------------------------------------------------- flora loads + fx substance (2026.12.21-1)
# FLORA LOADS: the compile validated before it built (every clean tree
# was "no geometry was built"), OOB samples and section gaps were
# ERROR-level, and the contact stride read the smaller part - fixed to
# build-first + declared-attachment unions + honest severities, and the
# flora track gained a thumbnail and real exports at last. FX SUBSTANCE:
# opacity=/thickness= join the v2 grammar (header defaults, spawn
# precedence, render width), the sprite atlas and kind multipliers stop
# drawing ghosts, the showcase TUNE panel previews and copies the lines.
# MORE FORMATS: PLY/DAE/USDZ on every geometry track, TGA/BMP on
# textures, wired through every door. THE SELF-CHECK FOLDER: rebuilt
# byte-identical from the live tree by a build tool with a drift gate,
# dbcheck speaking the 45-op registry and the AI-EYES review, exercised
# from a scratch copy. Fully offline.
_v50 = subprocess.run(
    [sys.executable, str(Path(__file__).resolve().parent
                         / "verify_v50_flora_fx_formats_selfcheck.py")],
    capture_output=True, text=True)
print(_v50.stdout.rstrip())
if _v50.stderr.strip():
    print(_v50.stderr.rstrip())
check("verify_v50_flora_fx_formats_selfcheck exits 0", _v50.returncode == 0, f"exit {_v50.returncode}")

# (2026.12.21-2) LOAD HONESTY: a failing geometry asset renders its real
# triangles as a partial payload with the reasons named, the thumbnail is
# evidence rather than a reward, the stage + the card say the verdict, the
# plan runner files through the same doors as a paste, and every reference
# doc example compiles. Fully offline.
_v51 = subprocess.run(
    [sys.executable, str(Path(__file__).resolve().parent
                         / "verify_v51_load_honesty.py")],
    capture_output=True, text=True)
print(_v51.stdout.rstrip())
if _v51.stderr.strip():
    print(_v51.stderr.rstrip())
check("verify_v51_load_honesty exits 0", _v51.returncode == 0, f"exit {_v51.returncode}")

# (2026.12.21-3) THE COPYABLE ERRORS, THE NEUTRAL PACKER, THE STAGE-AND-STEP
# RUNNER, THE SEQUENCES DOOR: one fix-package format on every error surface
# (live-lint, report tab, intake receipt, scope compile; server+client
# parsers dedupe on sev/line/message), the manual packer neutral by
# default with opt-in customization (note, REFER TO assets, folder-scope
# context, saved selections), the stage-and-step runner (stage headers
# with dates, numbered chips, per-step reports + change cards, ask pages
# showing the work, the final change report), the sequences door in the
# ANIMATE panel + the tracks-line plan + the dock's FX pill. The round
# shipped the script but never wired it into the battery - wired now.
_v52 = subprocess.run(
    [sys.executable, str(Path(__file__).resolve().parent
                         / "verify_v52_copy_neutral_packer.py")],
    capture_output=True, text=True)
print(_v52.stdout.rstrip())
if _v52.stderr.strip():
    print(_v52.stderr.rstrip())
check("verify_v52_copy_neutral_packer exits 0", _v52.returncode == 0, f"exit {_v52.returncode}")

# (2026.12.21-4) THE PLAYBACK ROUND: the bank plays itself (PLAY runs the
# open bank's cues, standalone by default - no auto-seeded showcase host,
# the stage shows the totem/pad), the EFFECT picker switches between the
# many cues one bank holds (a selected cue is what PLAY plays), "no host"
# rebuilds the standalone stage, and SYNC TO CLIP is the opt-in
# model-side demonstration that REFUSES a clip wiring none of the cues -
# plus sequence-step fx anchored on the rig. Fully offline.
_v53 = subprocess.run(
    [sys.executable, str(Path(__file__).resolve().parent
                         / "verify_v53_bank_playback.py")],
    capture_output=True, text=True)
print(_v53.stdout.rstrip())
if _v53.stderr.strip():
    print(_v53.stderr.rstrip())
check("verify_v53_bank_playback exits 0", _v53.returncode == 0, f"exit {_v53.returncode}")

# (2026.12.23-7) THE BATTERY IS COMPLETE: rounds v54..v59 shipped their
# scripts but were never wired into this battery - a green verify_all
# could say nothing about six shipped rounds. Every round suite from
# v54 (selfcheck clip keys) through v60 (the fix-and-library round) now
# rides the same run, so ONE command answers for the whole history.
for _suite in ("verify_v54_selfcheck_clip_keys",
               "verify_v55_runner_ledger",
               "verify_v56_automate_catalogue",
               "verify_v57_ship_it",
               "verify_v58_continuation_and_scale",
               "verify_v59_human_centric",
               "verify_v60_fix_and_library",
               "verify_v61_error_grammar",
               # (2026.12.25-10) the workbench round joins the battery.
               "verify_v62_workbench_round"):
    _r = subprocess.run(
        [sys.executable, str(Path(__file__).resolve().parent / f"{_suite}.py")],
        capture_output=True, text=True)
    print(_r.stdout.rstrip())
    if _r.stderr.strip():
        print(_r.stderr.rstrip())
    check(f"{_suite} exits 0", _r.returncode == 0, f"exit {_r.returncode}")

print()
print(f"{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:", FAIL)
    sys.exit(1)
print("ALL VERIFICATION PASSED")
