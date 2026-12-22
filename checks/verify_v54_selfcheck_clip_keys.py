#!/usr/bin/env python3
"""verify_v54_selfcheck_clip_keys - 2026.12.21-5, THE HONEST CLIP READ.

The operator's report, in effect: selfcheck listed every clip of a stored
model as "<name> (0 key(s), 0.00s)" while the stored source held hundreds
of `key <bone> t=... rot=...` lines for all 36 clips - so the operator
re-authored 36 clips that were never missing. (The word "idle" in the
report was just that rig's clip name.) The clip COUNT and the event COUNT
read correctly from the same source; only the per-clip key summary lied.

The root cause, verified here first: designbridge compiles a model into a
ModelDoc whose .anims is a dict {clip_name: Anim} where Anim (designbridge
line ~1586) is an OBJECT - anim.keys (a list of Keyframe rows), anim.events,
anim.loop, anim.dur - not a list. studio/selfcheck.py read each dict VALUE
as the key list itself in two places:

  1. _clips:      `keys = keys if isinstance(keys, list) else []` -> always
                  [] -> "0 key(s), 0.00s" for every clip ever written;
  2. _lint_rig:   the same isinstance test fed the boxmodel lint an EMPTY
                  clip per name, and the clip payload it built was a BARE
                  list, which lint_boxmodel silently skips (its rules read
                  a clip as {"keys": [...]}) - so R1/R6/R7 never ran on
                  real key data at all.

This suite proves the fix through the real doors only - compile_source,
run_selfcheck on a raw draft (the dbcheck --selfcheck pattern), run_selfcheck
on a STORED seeded asset (the v49 pattern, the operator's exact case), the
lint rows inside the strata.selfcheck.v1 report, and a spy on
studio.boxmodel_lint.lint_boxmodel that captures the exact payload _lint_rig
sends - plus regression gates so the list-style read cannot come back
quietly. Fully offline, stdlib + the workspace seeds only.
"""

import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PASS, FAIL = [], []


def check(name, ok, detail=""):
    (PASS if ok else FAIL).append(name)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}"
          + (f" -- {detail}" if detail and not ok else ""))


def section(title):
    print(f"\n=== {title} ===")


from studio.compile_bridge import compile_source          # noqa: E402
from studio.selfcheck import (                             # noqa: E402
    run_selfcheck, selfcheck_report_text)
import studio.selfcheck as sc                              # noqa: E402
import studio.boxmodel_lint as bl                          # noqa: E402

SELF_CHECK_FORMAT = "strata.selfcheck.v1"
CLIP_RE = re.compile(
    r"^(?P<name>.+?) \((?P<keys>\d+) key\(s\), (?P<secs>\d+(?:\.\d+)?)s"
    r"(?P<rest>.*)\)$")


def parse_clip(line):
    """'walk (6 key(s), 0.85s, 1 event(s), bones: arm_l, arm_r)' -> facts."""
    m = CLIP_RE.match(line)
    if not m:
        return None
    rest = m.group("rest")
    ev = re.search(r", (\d+) event\(s\)", rest)
    bones = ""
    mb = re.search(r", bones: (.+)$", rest)
    if mb:
        bones = mb.group(1)
    return {"name": m.group("name"), "keys": int(m.group("keys")),
            "secs": float(m.group("secs")),
            "loop": ", loop" in rest,
            "events": int(ev.group(1)) if ev else 0,
            "bones": [b.strip() for b in bones.split(",")] if bones else []}


# ------------------------------------------------------------- the documents
# The main draft: two clips through the real compiler.
#   walk - 6 keys across 2 bones, a declared dur=1.2 (the line must show the
#          KEY time 0.85s, not the dur - the old line never folded dur in),
#          and an event hit at t=0.35;
#   idle - loop=true with keys at t=0 and t=0.8.
MAIN = '''model "gate_rig"
bone body pivot=(0,0,0)
  box from=(-3,0,-2) to=(3,14,2) color=#4A5568
bone arm_l parent=body pivot=(3,14,0)
  box from=(3,8,-1) to=(5,14,1) color=#52603F
bone arm_r parent=body pivot=(-3,14,0)
  box from=(-5,8,-1) to=(-3,14,1) color=#52603F
animation "walk" loop=false dur=1.2
  key arm_l t=0 rot=(0,0,0)
  key arm_r t=0 rot=(0,0,0)
  key arm_l t=0.25 rot=(25,0,0)
  key arm_r t=0.35 rot=(-25,0,0)
  key arm_l t=0.55 rot=(10,0,0)
  key arm_l t=0.85 rot=(0,0,0)
  event hit "strike" t=0.35 bone=arm_r
animation "idle" loop=true
  key arm_l t=0 rot=(3,0,0)
  key arm_l t=0.8 rot=(-3,0,0)
'''
# The lint proof: a clip whose key times go BACKWARD (t=0.8 before t=0.2) -
# exactly the kind of motion data R6 exists to flag, and the kind the old
# empty-clip read could never see.
SNAP = '''model "snap_rig"
bone body pivot=(0,0,0)
  box from=(-2,0,-2) to=(2,9,2) color=#4A5568
bone arm_l parent=body pivot=(2,9,0)
  box from=(2,5,-1) to=(4,9,1) color=#52603F
animation "snap" loop=false
  key arm_l t=0.8 rot=(90,0,0)
  key arm_l t=0.2 rot=(10,0,0)
'''
# The keyless clip: dur=2 with loop=true is real grammar - for it 0 keys is
# the TRUTH, but 0.00s was also a lie (the declared dur must show).
HOLD = '''model "hold_rig"
bone body pivot=(0,0,0)
  box from=(-2,0,-2) to=(2,9,2) color=#4A5568
animation "hold" loop=true dur=2
'''

# =====================================================================
section("A. the compiled contract: doc.anims holds Anim OBJECTS")

res = compile_source(MAIN, report=False)
check("the draft compiles clean (model, PASS)",
      res.kind == "model" and res.status == "PASS" and res.errors == 0,
      f"{res.kind} {res.status} {res.errors} err")
anims = getattr(res.doc, "anims", None) or {}
check("doc.anims is a dict of 2 clips", isinstance(anims, dict) and len(anims) == 2,
      str(type(anims)))
check("the clip count and event count were ALWAYS right (compile_bridge)",
      res.anim == "2 clip(s), 1 event(s)", res.anim)
anims_list = list(anims.values())
check("an anim is an Anim OBJECT, never a list (the root cause, on record)",
      isinstance(anims_list[0], list) is False and len(anims_list[0].keys) == 6,
      f"is_list={isinstance(anims_list[0], list)}")
walk = anims["walk"]
idle = anims["idle"]
check("the Anim carries the real attributes: keys/events/loop/dur",
      len(walk.keys) == 6 and len(walk.events) == 1 and walk.dur == 1.2
      and idle.loop is True,
      f"keys={len(walk.keys)} events={len(walk.events)} dur={walk.dur}")

# =====================================================================
section("B. THE HONEST CLIP LINES - run_selfcheck on the raw draft")

rep = run_selfcheck(None, {"source": MAIN, "name": "gate_rig", "eyes": False})
check("the draft self-check answers the v1 format",
      rep.get("format") == SELF_CHECK_FORMAT and rep["checked"] == 1)
row = rep["targets"][0]
lines = (row.get("measures") or {}).get("clips") or []
print("      measures.clips:", lines)
by_name = {parse_clip(l)["name"]: parse_clip(l) for l in lines if parse_clip(l)}
check("both clips ride the measures", set(by_name) == {"walk", "idle"}, str(lines))

w = by_name.get("walk") or {}
check("walk carries the TRUE key count (6, not 0)", w.get("keys") == 6, str(w))
check("walk's seconds are the max KEY time (0.85s), not the declared dur",
      w.get("secs") is not None and abs(w["secs"] - 0.85) < 0.005, str(w))
check("walk names both animated bones", w.get("bones") == ["arm_l", "arm_r"], str(w))
check("walk carries its 1 event (the hit at t=0.35)", w.get("events") == 1, str(w))
check("walk does not claim to loop (loop=false)", w.get("loop") is False, str(w))

i = by_name.get("idle") or {}
check("idle carries the TRUE key count (2, not 0)", i.get("keys") == 2, str(i))
check("idle's seconds are its max key time (0.80s: keys at t=0 and t=0.8)",
      i.get("secs") is not None and abs(i["secs"] - 0.80) < 0.005, str(i))
check("idle shows ', loop' (loop=true clips mark themselves)", i.get("loop") is True, str(i))
check("idle omits the event count (only shown when > 0)", i.get("events") == 0, str(i))
check("idle names its bone", i.get("bones") == ["arm_l"], str(i))
check("NO clip line of a keyed model reads '0 key(s)' (the operator's lie)",
      not any("0 key(s)" in l for l in lines), str(lines))
check("the per-clip key counts match the compiled Anim exactly",
      w.get("keys") == len(walk.keys) and i.get("keys") == len(idle.keys))

txt = selfcheck_report_text(rep)
check("the report text renders for the relay (SELF-CHECK + the lint row)",
      "SELF-CHECK" in txt and "boxmodel-lint" in txt)

# =====================================================================
section("C. THE OPERATOR'S EXACT CASE - a STORED model, seeded workspace")

WS = Path("/tmp/verify54_ws")
shutil.rmtree(WS, ignore_errors=True)
WS.mkdir(parents=True)
from studio.storage import StudioStorage                  # noqa: E402
st = StudioStorage(WS)
srep = run_selfcheck(st, {"asset": "stalker_mob", "eyes": False})
srow = (srep.get("targets") or [{}])[0]
slines = (srow.get("measures") or {}).get("clips") or []
print("      stored stalker_mob clips:", slines)
lunge = parse_clip(slines[0]) if slines and parse_clip(slines[0]) else {}
check("the stored rig's lunge reads its true 9 keys",
      lunge.get("name") == "lunge" and lunge.get("keys") == 9, str(slines))
check("lunge's seconds are the max key time (0.50s)",
      abs(lunge.get("secs", -1) - 0.50) < 0.005, str(lunge))
check("lunge marks the loop and names all three bones",
      lunge.get("loop") is True and lunge.get("bones") == ["left_arm", "right_arm", "torso"],
      str(lunge))
check("no stored clip reads '0 key(s)'",
      not any("0 key(s)" in l for l in slines), str(slines))

# =====================================================================
section("D. _lint_rig NOW FEEDS THE REAL KEYS - the R6 proof")

snap = compile_source(SNAP, report=False)
check("the out-of-order draft compiles (the doc preserves key order)",
      snap.status == "PASS"
      and [k.t for k in snap.doc.anims["snap"].keys] == [0.8, 0.2],
      str([k.t for k in snap.doc.anims["snap"].keys]))

# D1. the spy: capture the exact payload _lint_rig hands to lint_boxmodel
spy_payload = {}
real_lint = bl.lint_boxmodel


def spy(payload):
    spy_payload.update(payload)
    return real_lint(payload)


bl.lint_boxmodel = spy
try:
    lint_rows = sc._lint_rig(snap.doc, "model")
finally:
    bl.lint_boxmodel = real_lint
fed = ((spy_payload.get("animations") or {}).get("snap") or {}).get("keys") or []
print("      _lint_rig fed:", fed)
check("_lint_rig passes >0 keys to lint_boxmodel (2 keys, not an empty clip)",
      len(fed) == 2, str(fed))
check("the fed keys are the compiled truth (bone + t, in document order)",
      [(k.get("bone"), k.get("t")) for k in fed]
      == [(k.bone, k.t) for k in snap.doc.anims["snap"].keys], str(fed))
check("the clip payload has the shape the lint consumes ({\"keys\": [...]})",
      isinstance((spy_payload.get("animations") or {}).get("snap"), dict)
      and "keys" in (spy_payload.get("animations") or {}).get("snap", {}))

# D2. R6 - the key-ordering rule - fires on the true data
check("the direct _lint_rig call flags R6 (t values must be non-decreasing)",
      any(r.get("rule") == "R6" and "goes back to before" in r.get("msg", "")
          for r in lint_rows), str(lint_rows)[:200])

# D3. the same rule rides the self-check report itself (the door the AI uses)
srep2 = run_selfcheck(None, {"source": SNAP, "name": "snap_rig", "eyes": False})
lint_test = next((t for t in (srep2["targets"][0].get("tests") or [])
                  if t.get("name") == "boxmodel-lint"), {})
issues = lint_test.get("issues") or []
print("      boxmodel-lint issues:", [(x.get("rule"), x.get("level")) for x in issues])
check("the selfcheck's boxmodel-lint row carries R6 on the out-of-order clip",
      any(x.get("rule") == "R6" and x.get("where") == "clip snap" for x in issues),
      str(issues)[:200])

# D4. the honest counter-case: a clip in good order raises no R6
main_lint = sc._lint_rig(res.doc, "model")
check("a clip in order raises no R6 (the rule reads data, not noise)",
      not any(r.get("rule") == "R6" for r in main_lint),
      str([(r.get("rule"), r.get("where")) for r in main_lint]))

# =====================================================================
section("E. the keyless clip: 0 keys is the truth, the dur is the seconds")

hold = compile_source(HOLD, report=False)
hrep = run_selfcheck(None, {"source": HOLD, "name": "hold_rig", "eyes": False})
hlines = (hrep["targets"][0].get("measures") or {}).get("clips") or []
print("      keyless clip lines:", hlines)
h = parse_clip(hlines[0]) if hlines and parse_clip(hlines[0]) else {}
check("a dur=2 loop clip with no keys reads its DECLARED length (2.00s, not 0.00s)",
      h.get("keys") == 0 and abs(h.get("secs", -1) - 2.0) < 0.005 and h.get("loop") is True,
      str(hlines))
check("the lint's R7 (a clip with no keys is a no-op) now fires on it",
      any(r.get("rule") == "R7" for r in sc._lint_rig(hold.doc, "model")))

# =====================================================================
section("F. regression gates - the list-style read cannot come back quietly")

anim0 = list(compile_source(MAIN, report=False).doc.anims.values())[0]
check("gate: a compiled clip is an Anim object, and isinstance(..., list) is False",
      isinstance(anim0, list) is False, str(type(anim0)))
broken_read = anim0 if isinstance(anim0, list) else []
check("gate: the OLD idiom on this very object yields 0 keys (the lie, reproduced)",
      broken_read == [] and len(anim0.keys) > 0,
      f"old read={len(broken_read)} keys, real={len(anim0.keys)}")

src_text = (ROOT / "studio" / "selfcheck.py").read_text(encoding="utf-8")
check("gate: 'isinstance(keys, list)' is gone from selfcheck.py (the exact bug)",
      "isinstance(keys, list)" not in src_text)
check("gate: both readers now source keys from the Anim (getattr(anim, \"keys\", ...))",
      src_text.count('getattr(anim, "keys"') >= 2,
      f"{src_text.count('getattr(anim, \"keys\"')} occurrences")
check("gate: the lint clip payload is the shape the lint consumes",
      '{"keys": clip}' in src_text)
check("gate: the model sfx-cues line and the kind == 'sfx' branch are untouched",
      "sfx cues on the rig: " in src_text and 'elif kind == "sfx":' in src_text)
bank = compile_source('soundbank "probe_bank"\n  sfx press thump dur=0.4 gain=0.9\n',
                     report=False)
check("the sfx branch still reads its bank (unchanged output)",
      sc._clips(bank.doc, "sfx") == ["press (thump, dur=0.4s, gain=0.9)"],
      str(sc._clips(bank.doc, "sfx")))

# =====================================================================
print()
print(f"verify_v54: {len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:", FAIL)
    sys.exit(1)
print("HONEST CLIP READ VERIFIED")
