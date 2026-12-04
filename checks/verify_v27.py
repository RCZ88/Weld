"""Exercise the 2026.12.4-5 additions against the running server.

Three things are verified here, all against the LIVE studio:

1. SFX GENERATION - the sound bank export. A model with `sfx` statements
   exports fmt 'sfx' (alias 'wav') as a zip of real .wav files plus an
   sfx.json manifest; the renderer is deterministic, produces valid
   RIFF/WAVE data of the right duration, and refuses (honestly) models
   with no sound.
2. THE COMPILER'S BACKWARD COMPATIBILITY - a legacy model written in the
   earliest grammar (boxes only, no prims, no sfx, no events) still
   compiles, still loads, still exports every pre-existing format, and
   the new sfx export degrades to a clear error rather than touching the
   old paths. Nothing about the new features may change old artefacts.
3. THE WORLD GEN SURFACE - the control ops (let / for / while with $vars
   and arithmetic), the block shapes, and the coordinate handling still
   run end to end through the API, exactly as the design spec promises.

Run with the studio server up:  python3 checks/verify_v27.py [port]
"""

import io
import json
import struct
import sys
import urllib.error
import urllib.request
import wave
import zipfile

BASE = "http://localhost:" + (sys.argv[1] if len(sys.argv) > 1 else "8765")

PASS = []
FAIL = []


def check(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print(("PASS " if cond else "FAILED ") + name, extra if not cond else "")


def req(method, path, body=None, raw=False):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method,
                               headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r) as resp:
            blob = resp.read()
            if raw:
                return resp.status, blob
            return resp.status, json.loads(blob or b"{}")
    except urllib.error.HTTPError as e:
        blob = e.read()
        try:
            return e.code, (blob if raw else json.loads(blob or b"{}"))
        except Exception:
            return e.code, (blob if raw else {"error": blob[:200].decode("utf-8", "replace")})


def intake(name, src, note):
    s, r = req("POST", "/api/intake", {
        "text": f"## {name}\n```\n{src}\n```\n{note}",
        "mode": "assets", "dup": "version"})
    rows = r.get("intake") or []
    return rows[0] if rows else {}, r


print("== SFX GENERATION (the sound bank export) ==")
sfx_src = """model v27_sfx_bank
bone body
  box from=(-4,0,-2) to=(4,12,2) color=#8a5a3a
sfx slam boom dur=0.5 noise=0.6
sfx swing slash freq2=200
sfx chime_up chime tune=2.0 dur=0.3
animation atk loop=false
  key t=0 bone=body rot=(0,0,0)
  key t=0.4 bone=body rot=(0,90,0)
  event sfx "swing" t=0.2 sfx=swing
  event sfx "slam" t=0.38 sfx=slam
"""
row, _ = intake("v27_sfx_bank", sfx_src, "A model with custom sfx for the bank export.")
check("sfx model compiles", row.get("status") == "PASS", str(row)[:200])
pid = row.get("projectId") or ""
s, r = req("GET", f"/api/asset/{pid}")
cid = (r.get("project") or {}).get("headCommitId") or ""

s, rep_raw = req("GET", f"/api/export/{pid}/{cid}/report", raw=True)
txt = rep_raw.decode("utf-8", "replace")
check("report lists the sfx cues", "sfx cue(s)" in txt and "slam" in txt, txt[-500:])
check("report teaches the sfx export", "fmt 'sfx'" in txt, txt[-400:])

s, blob = req("GET", f"/api/export/{pid}/{cid}/sfx", raw=True)
check("sfx export answers 200 with a zip", s == 200 and blob[:2] == b"PK", str(s))
zf = zipfile.ZipFile(io.BytesIO(blob)) if s == 200 and blob[:2] == b"PK" else None
names = zf.namelist() if zf else []
check("bank has every cue + manifest",
      any(n.endswith("slam.wav") for n in names)
      and any(n.endswith("swing.wav") for n in names)
      and any(n.endswith("chime_up.wav") for n in names)
      and any(n.endswith("sfx.json") for n in names), str(names))
manifest = json.loads(zf.read([n for n in names if n.endswith("sfx.json")][0])) if zf else {}
slam = manifest.get("slam") or {}
check("manifest carries the resolved def",
      slam.get("voice") == "boom" and (slam.get("def") or {}).get("dur") == 0.5, str(slam))

wav_blob = zf.read([n for n in names if n.endswith("slam.wav")][0]) if zf else b""
check("wav is a RIFF/WAVE file", wav_blob[:4] == b"RIFF" and wav_blob[8:12] == b"WAVE")
with wave.open(io.BytesIO(wav_blob)) as w:
    frames, rate, ch, sw = w.getnframes(), w.getframerate(), w.getnchannels(), w.getsampwidth()
    check("wav is 44.1k mono 16-bit", rate == 44100 and ch == 1 and sw == 2,
          f"{rate}/{ch}/{sw}")
    # dur=0.5 with the boom voice's default decay=0.55 -> hold=max(0.5,0.55)
    # =0.55, +0.05 tail = 0.60s. The resolved def rides sfx.json.
    seconds = frames / rate
    check("wav duration = hold + tail", abs(seconds - 0.60) < 0.02, f"{seconds:.3f}s")
    pcm = w.readframes(frames)
    peak = max(abs(v) for v in struct.unpack(f"<{len(pcm)//2}h", pcm))
    check("wav is not silent", peak > 8000, f"peak={peak}")
    loud = sum(1 for v in struct.unpack(f"<{len(pcm)//2}h", pcm) if abs(v) > 1000)
    check("wav is mostly voiced", loud > frames * 0.2, f"loud={loud}/{frames}")

s, blob2 = req("GET", f"/api/export/{pid}/{cid}/sfx", raw=True)
check("sfx render is deterministic (byte-identical)", blob == blob2)

# the alias: fmt 'wav' reaches the same bank
s, blob3 = req("GET", f"/api/export/{pid}/{cid}/wav", raw=True)
check("wav alias is the same zip", blob3 == blob)

print("== LEGACY MODELS STILL COMPILE AND LOAD (backward compatibility) ==")
# The earliest grammar: bones, boxes, colours, one animation. No prims,
# no sfx, no events, no sockets - exactly what a v1-era asset looked like.
legacy_src = """model v27_legacy_widget
bone base
  box from=(-6,0,-6) to=(6,2,6) color=#5c6470
bone stem parent=base
  box from=(-1,2,-1) to=(1,14,1) color=#3f8f5a
bone head parent=stem
  box from=(-4,14,-4) to=(4,18,4) color=#d9a441
animation idle loop=true
  key t=0 bone=head rot=(0,0,0)
  key t=2 bone=head rot=(0,20,0)
  key t=4 bone=head rot=(0,0,0)
"""
row, _ = intake("v27_legacy_widget", legacy_src, "A legacy plain-boxes model, v1 grammar.")
check("legacy model compiles", row.get("status") == "PASS", str(row)[:200])
lpid = row.get("projectId") or ""
s, r = req("GET", f"/api/asset/{lpid}")
lcid = (r.get("project") or {}).get("headCommitId") or ""
check("legacy model loads", bool(lpid and lcid), str(r)[:150])
s, mesh = req("GET", f"/api/mesh/{lpid}/{lcid}")
check("legacy mesh payload has triangles",
      mesh.get("ok") is True and len(mesh.get("positions") or []) >= 8 * 3,
      str(mesh)[:150])
for fmt in ("glb", "json", "obj"):
    s, blob = req("GET", f"/api/export/{lpid}/{lcid}/{fmt}", raw=True)
    ok = s == 200 and len(blob) > 100
    check(f"legacy export {fmt} still works", ok, f"{s} len={len(blob)}")
s, blob = req("GET", f"/api/export/{lpid}/{lcid}/sfx", raw=True)
check("legacy sfx export is an honest error, not a crash",
      s >= 400 and b"no sound" in blob, f"{s} {blob[:120]}")

print("== WORLD GEN: control ops, block shapes, coordinates ==")
# The db.world.ops.v1 doc the AI writes: variables, loops with $arithmetic
# in the coordinates, and the Core 12 block forms.
world_ops = {
    "format": "db.world.ops.v1",
    "world": "v27_control_probe",
    "size": [64, 48, 64],
    "ops": [
        {"op": "let", "var": "$h", "value": 3},
        # fill = a RANGE of blocks, from..to - the coordinate arithmetic
        # rides inside the loop
        {"op": "for", "var": "$i", "from": 0, "to": 3, "step": 1, "body": [
            {"op": "fill", "at": ["$i*4", 0, 0], "to": ["$i*4+2", "$h", 2],
             "color": "#4a7d4a", "mat": "moss"},
        ]},
        {"op": "let", "var": "$n", "value": 0},
        {"op": "while", "cond": "$n < 3", "body": [
            {"op": "fill", "at": [16, 0, "$n*4"], "to": [18, 1, "$n*4+2"],
             "color": "#7d4a4a", "mat": "brick"},
            {"op": "let", "var": "$n", "value": "$n+1"},
        ]},
        # a shaped single block, not a cube: a Core 12 form + orientation
        {"op": "place", "at": [24, 0, 24], "color": "#4a4a7d",
         "mat": "slate", "form": "column", "ori": 1},
        # an if over variables, so conditionals are covered too
        {"op": "if", "cond": "$h >= 3", "body": [
            {"op": "fill", "at": [28, 0, 24], "to": [29, 0, 25],
             "color": "#7d7d4a", "mat": "sand", "form": "stair"},
        ]},
    ],
}
s, r = req("POST", "/api/world/apply", world_ops)
ok_world = r.get("ok") is True
check("world ops apply (let/for/while/if + $arithmetic coordinates)", ok_world, str(r)[:250])
check("control ops really expanded",
      any("expanded" in str(x) for x in (r.get("report") or [])), str(r.get("report"))[:200])
s, r = req("POST", "/api/world", {"action": "list"})
probe = next((w for w in (r.get("worlds") or [])
              if w.get("name") == "v27_control_probe"), None)
# 4 for-fills of 3x4x3=36 (144, no overlap) + 3 while-fills of 3x2x3=18 (54)
# + 1 shaped place + 1 if-fill of 2x1x2=4 = 203 blocks
check("world saved with its blocks", probe is not None and probe.get("blocks", 0) >= 150,
      str(probe))
wid = (probe or {}).get("id") or ""
if wid:
    s, r = req("POST", "/api/world", {"action": "load", "id": wid})
    shapes = json.dumps(r.get("world") or {})
    check("the Core 12 forms survived the round trip",
          "column" in shapes and "stair" in shapes, shapes[:200])
    s, r = req("POST", "/api/world", {"action": "delete", "id": wid})
    check("world probe deletes", r.get("ok") is True)

print("== CLEANUP ==")
# Delete by NAME, not just the ids this run created: an earlier interrupted
# run (or a manual probe) leaves same-named projects behind.
s, boot = req("GET", "/api/bootstrap")
for pr in list((boot.get("projects") or {}).values()):
    if pr.get("name") in ("v27_sfx_bank", "v27_legacy_widget", "v27_control_probe"):
        req("DELETE", f"/api/projects/{pr.get('id')}")
s, boot = req("GET", "/api/bootstrap")
names = {p["name"] for p in (boot.get("projects") or {}).values()}
check("probes removed", not ({"v27_sfx_bank", "v27_legacy_widget", "v27_control_probe"} & names))

print()
print(f"{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:", ", ".join(FAIL))
    sys.exit(1)
print("V2.7 VERIFICATION PASSED")
