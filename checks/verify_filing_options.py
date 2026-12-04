"""Verify the filing/placement semantics end to end over the HTTP API,
with a valid compiling document and head-tag progression checks.
Re-runnable: every run files assets with unique names (fo_tower_<suf>).

Scenario: two assets exist in folder 'village'. A batch repair answer is
filed exactly like the batch workshop files it (mode=auto + the
placement from the new filing block):

  dup=version  -> named assets get a NEW REVISION (head tag advances),
                  same folder, no new asset
  dup=replace  -> the head revision is overwritten in place (tag stays)
  dup=copy     -> a SEPARATE model appears (<name>_copy), original untouched
  dup=ask      -> needsDecision comes back, nothing written
  unknown name under dup=version -> new asset in the round folder

Run with the studio server up:  python3 checks/verify_filing_options.py [port]
"""
import json
import sys
import time
import urllib.request

BASE = "http://localhost:" + (sys.argv[1] if len(sys.argv) > 1 else "8765")
SUF = str(int(time.time()))[-6:]
NTOWER = "fo_tower_" + SUF
NCRATE = "fo_crate_" + SUF
NARCH = "fo_arch_" + SUF

def call(path, payload=None, method=None):
    data = json.dumps(payload or {}).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method or "POST",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read().decode())

def get(path):
    with urllib.request.urlopen(BASE + path) as r:
        return json.loads(r.read().decode())

def boot():
    return get("/api/bootstrap")

def proj(name):
    for p in boot()["projects"].values():
        if p["name"] == name:
            return p
    return None

def head(p):
    for c in p.get("commits") or []:
        if c["id"] == p.get("headCommitId"):
            return c["tag"], c["status"]
    c = (p.get("commits") or [{}])[-1]
    return c.get("tag", ""), c.get("status", "")

ok = True
def check(name, cond, detail=""):
    global ok
    print(("PASS " if cond else "FAIL ") + name + ("  | " + str(detail) if detail else ""))
    if not cond: ok = False

DOC = '''```model
model "''' + NTOWER + '''"
bone trunk pivot=(0,0,0)
  box from=(-2,0,-2) to=(2,8,2) color=#6b5a3e
bone crown pivot=(0,8,0) parent=trunk
  box from=(-3,8,-3) to=(3,13,3) color=#3e6b4f
```'''

# ---- seed two compiling assets ----------------------------------------
boot0 = call("/api/intake", {
    "text": DOC + '\n\n```model\nmodel "' + NCRATE + '''"
bone shell pivot=(0,0,0)
  box from=(-2,0,-2) to=(2,3,2) color=#8a6d3b
```''',
    "mode": "assets", "folder": "village", "track": "auto",
    "signature": {"by": "verify-bot", "note": "filing options verification"},
})
rows = boot0.get("intake", [])
check("seed filed 2 PASS assets",
      len(rows) == 2 and all(r["status"] == "PASS" for r in rows), json.dumps(rows)[:160])

tower = proj(NTOWER)
check("asset exists in village", bool(tower) and tower["folder"] == "village",
      str(tower and tower["folder"]))
t_tag0, _ = head(tower)
check("seed head is v1", t_tag0.endswith("v1"), t_tag0)

# ---- 1. dup=version: the fixed version comes back ---------------------
n_before = len(boot()["projects"])
r = call("/api/intake", {"text": DOC, "mode": "auto", "dup": "version",
    "folder": "village", "track": "auto", "note": "batch repair round"})["intake"][0]
tower2 = proj(NTOWER)
t_tag1, _ = head(tower2)
check("dup=version -> route version", r["route"] == "version", r["route"])
check("dup=version -> same project", r["projectId"] == tower["id"])
check("dup=version -> PASS", r["status"] == "PASS", r["status"])
check("dup=version -> no new asset", len(boot()["projects"]) == n_before)
check("dup=version -> same folder", tower2["folder"] == "village")
check("dup=version -> head tag advanced", t_tag1 != t_tag0 and t_tag1.endswith("v2"),
      f"{t_tag0} -> {t_tag1}")

# ---- 2. dup=replace: head overwritten in place ------------------------
r = call("/api/intake", {"text": DOC, "mode": "auto", "dup": "replace",
    "folder": "village", "note": "replace round"})["intake"][0]
t_tag2, _ = head(proj(NTOWER))
check("dup=replace -> route replace", r["route"] == "replace", r["route"])
check("dup=replace -> no new asset", len(boot()["projects"]) == n_before)
check("dup=replace -> tag unchanged", t_tag2 == t_tag1, t_tag2)
check("dup=replace -> PASS", r["status"] == "PASS")

# ---- 3. dup=copy: a separate model, original untouched ----------------
r = call("/api/intake", {"text": DOC, "mode": "auto", "dup": "copy",
    "folder": "village", "note": "copy round"})["intake"][0]
projects = boot()["projects"]
tower4 = next(p for p in projects.values() if p["name"] == NTOWER)
copies = [p for p in projects.values() if p["name"].startswith(NTOWER + "_")]
check("dup=copy -> new asset route", r["route"] == "asset", r["route"])
check("dup=copy -> exactly one copy", len(copies) == 1, [p["name"] for p in copies])
check("dup=copy -> copy in the chosen folder", copies and copies[0]["folder"] == "village")
check("dup=copy -> original head untouched", head(tower4)[0] == t_tag1, head(tower4)[0])

# ---- 4. dup=ask: nothing written, decision requested ------------------
b = call("/api/intake", {"text": DOC, "mode": "auto", "dup": "ask", "folder": "village"})
check("dup=ask -> needsDecision", b.get("needsDecision") is True)
names = [c["name"] for c in b.get("collisions", [])]
check("dup=ask -> collision names the asset", NTOWER in names, names)
check("dup=ask -> collision says where it lives", bool(b["collisions"][0].get("folder")))
check("dup=ask -> nothing written", len(boot()["projects"]) == n_before + 1)

# ---- 5. unknown name under dup=version -> NEW asset in folder ---------
r = call("/api/intake", {"text": '```model\nmodel "' + NARCH + '''"
bone arch pivot=(0,0,0)
  box from=(-3,0,-1) to=(3,5,1) color=#7a7a7a
```''',
    "mode": "auto", "dup": "version", "folder": "village", "note": "batch repair round"})["intake"][0]
arch = proj(NARCH)
check("unknown name + dup=version -> new asset", r["route"] == "asset", r["route"])
check("unknown name -> lands in the round folder", bool(arch) and arch["folder"] == "village",
      str(arch and arch["folder"]))
check("unknown name -> compiles PASS", r["status"] == "PASS")

# ---- 6. decisions still override (the ask dialog path) ----------------
r = call("/api/intake", {"text": DOC, "mode": "auto", "dup": "ask", "folder": "village",
    "decisions": {NTOWER: "copy"}})["intake"][0]
check("decisions override -> asset", r["route"] == "asset", r["route"])

print("\nRESULT:", "ALL PASS" if ok else "FAILURES PRESENT")
