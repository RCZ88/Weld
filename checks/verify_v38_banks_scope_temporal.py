#!/usr/bin/env python3
"""verify_v38 — the 2026.12.16-7 round: showcase, scope, temporal, batch.

The round's seven workstreams, each verified where it lives:

  1.  GRAMMAR (16) - showcase directives (both banks), compound groups
      with delay layers, the bolt/ribbon kinds, the over-lifetime curve
      params, and the error cases (bad stops, bad kinds, dup names).
  2.  TELEMETRY (5) - fx_telemetry metrics + filmstrip, sfx_telemetry
      dBFS/envelope, both riding the compile reports.
  3.  PAYLOADS (10) - bank showcase resolved against a real model (with
      the socket/anim fit checks), groups on the mesh payload and in the
      exported manifests, the model audiovisual manifest, rich slot
      bindings end to end (slotmap JSON -> meta -> mesh payload ->
      materials sidecar).
  4.  SCOPE (9) - the new scoped keys set/clear, the deep-merge ladder,
      shape_controls/vfx_policy/sfx_policy resolvers, the audit's four
      categories, COMPILE SCOPE in dependency order.
  5.  TEMPORAL (7) - the query operators (modified_within_days,
      created_within_days, date_from/to, depth, kind lists,
      sort_by=updated_at_desc) over the shared query_state, plus the
      plan op delegation.
  6.  BATCH (6) - the fence splitter (named fences, JSON fences, bare
      declarations), dependency order, the typeCounts summary, and the
      slotmap tail binding onto models from the same paste.
  7.  STATIC WIRING (14) - the BANK tab, the transport bar, the quality
      strip, the SCOPE door + modal, the clip-hover popover, the
      calendar module, the audio engine singleton, node --check on every
      new/edited module.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

PASS, FAIL = [], []


def check(label, cond, detail=""):
    (PASS if cond else FAIL).append(
        f"{label}" + (" OK" if cond else f" FAIL: {str(detail)[:220]}"))


def section(name):
    print(f"--- {name} ---")


# ======================================================================
# 1. THE GRAMMAR SUITE
# ======================================================================
section("grammar: showcase, groups, bolt/ribbon, curves")

from studio.vfxbank import parse_vfxbank, bank_seconds, group_payload
from studio.soundbank import parse_soundbank
from studio.telemetry import fx_telemetry, sfx_telemetry
from designbridge import FX_KINDS, fx_resolved, FXDef

VFX_DOC = """
vfxbank arc_overlord_fx
  showcase gate_keeper_sentinel socket=ram_tip anim=ram_thrust loop=true
  note "high-voltage arc weapon"
  fx trail_arc_slash trail color=#1CE8FF count=10 life=0.24
  fx zap bolt color=#1CE8FF segments=9 jitter=3.0 branch=2 flicker=40 ramp=(0:#FFFFFF,0.4:#1CE8FF,1:#1E3A8A) size_curve=(0:0.4,0.2:1.3,1:0.0) drag=0.4
  fx wave ribbon color=#EAF8FF width_start=3 width_end=0.3 life=0.3
  group impact_arc_overload
    layer flash color=#FFFFFF size=7.0 life=0.10 delay=0.00
    layer bolt color=#1CE8FF segments=7 jitter=2.4 count=4 life=0.18 delay=0.01
    layer named_bolt bolt color=#1CE8FF life=0.2 delay=0.02
"""
vdoc = parse_vfxbank(VFX_DOC)
check("vfx: no errors", not vdoc.errors, vdoc.errors)
check("vfx: showcase parsed",
      vdoc.showcase == {"model": "gate_keeper_sentinel", "socket": "ram_tip",
                        "anim": "ram_thrust", "loop": True}, vdoc.showcase)
check("vfx: example is showcase's short form",
      vdoc.example == "gate_keeper_sentinel", vdoc.example)
check("vfx: bolt + ribbon kinds exist", "bolt" in FX_KINDS and "ribbon" in FX_KINDS)
zap = vdoc.fx["zap"]
check("vfx: bolt params", zap.kind == "bolt" and zap.params.get("segments") == 9
      and zap.params.get("branch") == 2, zap.params)
check("vfx: ramp stops", zap.params.get("ramp") == [[0, "#ffffff"], [0.4, "#1ce8ff"], [1.0, "#1e3a8a"]],
      zap.params.get("ramp"))
check("vfx: size_curve stops", zap.params.get("size_curve") == [[0, 0.4], [0.2, 1.3], [1.0, 0.0]],
      zap.params.get("size_curve"))
grp = vdoc.groups.get("impact_arc_overload")
check("vfx: group with 3 layers", grp and len(grp) == 3,
      {g: len(l) for g, l in vdoc.groups.items()})
check("vfx: layer delays", [l.params.get("delay") for l in grp] == [0.0, 0.01, 0.02],
      [l.params.get("delay") for l in (grp or [])])
check("vfx: named layer keeps explicit name", grp[2].name == "named_bolt", grp[2].name)
check("vfx: group payload resolves layers",
      len(group_payload(vdoc)["impact_arc_overload"]["layers"]) == 3)

SFX_DOC = """
soundbank hit_arc_bank
  showcase gate_keeper_sentinel anim=ram_thrust
  sfx hit_zap laser dur=0.12 gain=0.5
  group hit_heavy
    layer thump wave=triangle freq=140 freq2=28 dur=0.18 gain=0.75 delay=0.00
    layer slash wave=saw freq=2600 freq2=220 dur=0.14 gain=0.55 delay=0.02
"""
sdoc = parse_soundbank(SFX_DOC)
check("sfx: no errors", not sdoc.errors, sdoc.errors)
check("sfx: showcase + group", sdoc.showcase.get("anim") == "ram_thrust"
      and len(sdoc.groups.get("hit_heavy", [])) == 2, sdoc.showcase)

bad = parse_vfxbank("vfxbank x\n  fx a bolt ramp=(0:nope)\n")
check("vfx: bad stop colour is an error", bad.errors and "colour" in bad.errors[0][2], bad.errors)
bad2 = parse_soundbank("soundbank x\n  group g\n    layer zzz dur=0.1\n")
check("sfx: unknown layer voice is an error", bad2.errors, bad2.errors)

# example= stays the short form
old = parse_vfxbank("vfxbank foundry_fx example=press\n  fx a spark\n")
check("vfx: example= maps to showcase", old.showcase == {"model": "press"}, old.showcase)

# ======================================================================
# 2. TELEMETRY
# ======================================================================
section("telemetry: the compiler reports what the effects DO")

tel = fx_telemetry(fx_resolved(FXDef("zap", "bolt", {"segments": 9, "jitter": 3, "width": 12}, 0)))
check("fx telemetry: metrics line", "particles_peak=" in tel and "max_radius=" in tel, tel[:80])
check("fx telemetry: filmstrip frames", tel.count("t=0.") >= 4, tel)
stel = sfx_telemetry({"voice": "boom", "wave": "sine", "freq": 110, "freq2": 30,
                      "dur": 0.6, "gain": 0.9, "attack": 0.004, "decay": 0.55, "noise": 0.55})
check("sfx telemetry: dBFS + clip", "dBFS" in stel and "clip=" in stel, stel[:80])
check("sfx telemetry: envelope", "envelope [" in stel, stel)
rep = parse_vfxbank(VFX_DOC)
from studio.vfxbank import vfxbank_report
report_text = vfxbank_report(rep)
check("report carries showcase", "showcase gate_keeper_sentinel" in report_text)
check("report carries group", "impact_arc_overload: GROUP" in report_text)
check("report carries telemetry", "particles_peak=" in report_text)

# ======================================================================
# 3-6. LIVE STORAGE: payloads, scope, temporal, batch
# ======================================================================
section("storage: payloads, scope ladder, temporal, batch")

from studio.storage import StudioStorage
tmp = tempfile.mkdtemp(prefix="verify_v38_")
st = StudioStorage(Path(tmp))

fence = chr(96) * 3
MIX = f"""
{fence}texture plate_a
fill #5a5f66
{fence}

{fence}vfxbank spark_fx
  showcase press_mk1 socket=punch_tip anim=press_slam loop=true
  fx impact_spark spark count=24 speed=70 color=#FFD34D
  group impact_overload
    layer flash color=#FFFFFF size=7 life=0.1 delay=0
    layer bolt color=#1CE8FF segments=7 jitter=2.4 count=4 life=0.18 delay=0.01
{fence}

{fence}model press_mk1
  bone body
    box from=(-6,0,-6) to=(6,16,6) color=#5a5f66
  bone punch
    parent body
    box from=(-2,16,-2) to=(2,26,2) color=#B89B5E
  socket punch_tip bone=punch offset=(0,10,0)
  animation press_slam loop=true
    key punch t=0 rot=(0,0,0)
    key punch t=0.5 rot=(-25,0,0)
    key punch t=1 rot=(0,0,0)
    event hit t=0.5 fx=impact_spark
{fence}

{fence}json
{{
  "format": "strata.slotmap.v2",
  "assets": [{{"asset": "press_mk1", "bind": {{"#5A5F66": {{"tex": "plate_a", "projection": "triplanar", "metallic": 0.8}}}}}}]
}}
{fence}
"""
boot = st.intake_documents({"text": MIX, "mode": "assets", "dup": "copy"})
rows = boot.get("intake") or []
kinds = [r["kind"] for r in rows]
check("batch: dependency order", kinds[:3] == ["texture", "vfx", "model"], kinds)
check("batch: slotmap doc bound from the same paste", "slotmap" in kinds, kinds)
check("batch: everything PASS", all(r["status"] == "PASS" for r in rows), rows)
tc = boot.get("typeCounts") or {}
check("batch: typeCounts summary", tc.get("texture") == 1 and tc.get("vfx") == 1
      and tc.get("model") == 1 and tc.get("slotmap") == 1, tc)

projects = st.get_bootstrap_state()["projects"]
pid = next(p["id"] for p in projects.values() if p["name"] == "press_mk1")
vpid = next(p["id"] for p in projects.values() if p["name"] == "spark_fx")
m = st.mesh_json(vpid, projects[vpid]["headCommitId"])
check("payload: showcase resolved to the real asset",
      m.get("exampleProjectId") == pid and m.get("socket") == "punch_tip"
      and m.get("anim") == "press_slam" and m.get("loop") is True,
      {k: m.get(k) for k in ("exampleProjectId", "socket", "anim", "loop")})
check("payload: groups ride the mesh", "impact_overload" in (m.get("groups") or {}))
mm = st.mesh_json(pid, projects[pid]["headCommitId"])
check("payload: model audiovisual manifest",
      any(r["name"] == "impact_spark" and r["source"] == "bank"
          for r in (mm.get("audiovisual") or [])), mm.get("audiovisual"))
slot = (mm.get("slotTextures") or {}).get("#5A5F66") or {}
check("payload: rich slot binding (projection + PBR)",
      slot.get("name") == "plate_a" and slot.get("projection") == "triplanar"
      and slot.get("metallic") == 0.8, slot)
side = json.loads(st.materials_sidecar(pid))
check("sidecar: rich slot ships", side["slots"][0].get("projection") == "triplanar", side["slots"])
zipb, _ = st.build_vfx_zip(vpid, projects[vpid]["headCommitId"])
import io, zipfile
zmanifest = json.loads(zipfile.ZipFile(io.BytesIO(zipb)).read(
    [n for n in zipfile.ZipFile(io.BytesIO(zipb)).namelist() if n.endswith("vfx.json")][0]))
check("export: vfx.json carries showcase", zmanifest.get("showcase", {}).get("socket") == "punch_tip")
check("export: vfx.json carries groups",
      zmanifest["effects"].get("impact_overload", {}).get("group") is True)

# --- scope ---
st.set_scope_setting("dir:STRATA/MOBS", "shape_controls", {"default_complexity": 3, "max_parts": 48})
st.set_scope_setting("dir:STRATA/MOBS", "vfx_policy",
                     {"required_triggers": ["impact_*"], "palette_allow": ["#FFD34D"],
                      "max_particles_per_fx": 48})
st.set_scope_setting("dir:STRATA/MOBS", "sfx_policy",
                     {"required_cues": ["hit_*"], "regular_gain_range": [0.3, 0.7],
                      "impact_max_dur": 0.22})
sc = st.shape_controls_for_folder("STRATA/MOBS")
check("scope: shape deep-merge (own keys win, defaults fill)",
      sc["default_complexity"] == 3 and sc["max_parts"] == 48
      and sc["require_watertight"] is True, sc)
check("scope: sibling folder unaffected",
      st.shape_controls_for_folder("")["default_complexity"] == 5)
vp = st.vfx_policy_for_folder("STRATA/MOBS")
check("scope: vfx policy resolves", vp.get("required_triggers") == ["impact_*"], vp)
check("scope: sfx policy resolves",
      st.sfx_policy_for_folder("STRATA/MOBS").get("impact_max_dur") == 0.22)
audit = st.scope_batch_audit({"folder": "STRATA/MOBS", "depth": 0})
check("scope: audit four categories",
      all(k in audit for k in ("slotmaps", "animations", "vfxSfx", "styleBudget")))
comp = st.compile_folder_scope({"folder": "", "depth": 0})
check("scope: COMPILE SCOPE re-verifies in place",
      comp["ok"] and comp["compiled"] >= 4 and comp["failed"] == 0,
      (comp["compiled"], comp["failed"]))

# --- temporal ---
from studio.http_api import query_state
q = query_state(st, {"what": "assets", "modified_within_days": "1", "kind": "vfx,model"})
check("temporal: modified_within_days + kinds", q["count"] >= 2, q.get("filters"))
q2 = query_state(st, {"what": "assets", "date_from": "2000-01-01", "depth": "0"})
check("temporal: date_from + depth", q2["count"] >= 4, q2.get("filters"))
q3 = query_state(st, {"what": "assets", "sort_by": "updated_at_desc", "order": "newest"})
check("temporal: sort_by accepted", q3["ok"], q3.get("error"))

# --- the fence splitter ---
from studio.dsl import split_documents, document_name, detect_kind_from_source
docs = split_documents(MIX)
check("splitter: named fences split", len(docs) == 4, len(docs))
names = [document_name(d) or "(json)" for d in docs]
check("splitter: names kept", names == ["plate_a", "spark_fx", "press_mk1", "(json)"], names)
bare = split_documents("model a\n  bone b\n\nmodel c\n  bone d\n")
check("splitter: bare declarations still split", len(bare) == 2, len(bare))

# --- imported texture + derived PBR ---
import base64, struct, zlib
def png(w, h, draw):
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            raw += bytes(draw(x, y) + (255,))
    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))
res = st.import_texture("steel_panel", png(32, 32, lambda x, y: (x * 8 % 256, y * 8 % 256, 64)),
                        "model", "t", "STRATA/VFX")
check("import: derived material map", res["ok"] and res["materialMap"] == "derived", res)
check("import: material map served", len(st.imported_png(res["id"], "material") or b"") > 100)

# ======================================================================
# 7. STATIC WIRING
# ======================================================================
section("static wiring: the UI the round added")

html = open(os.path.join(ROOT, "ui", "index.html")).read()
check("ui: BANK tab button", 'data-tab="bank"' in html and 'data-panel="bank"' in html)
check("ui: bank transport bar", "bank-transport-cluster" in html and "bank-tp-host" in html)
# (2026.12.17-4) The strip's HOME moved: the header chip ("why is the
# complexity here... the configuration should be when we make the
# prompt") became the SHAPE BUDGET card in the create doors. The round's
# substance - CX controls synced to the folder's scope - is verified in
# its new home, and the scope write stays checked below.
check("ui: quality strip (now the create doors' SHAPE BUDGET)",
      "new-shape-budget" in html and "new-shape-cx" in html)
check("ui: SCOPE door + modal", "open-scope-batch-btn" in html and "scope-batch-modal" in html)
check("ui: clip hover popover", "clip-hover-pop" in html and "clip-hover-canvas" in html)
check("ui: new modules included", all(f"ui/js/{m}" in html for m in
      ("102-bank-tab.js", "103-clip-hover.js", "104-scope-batch.js",
       "105-history-calendar.js", "106-quality-strip.js")))
check("ui: build stamp bumped", "2026.12.16-7" in html)

js = {m: open(os.path.join(ROOT, "ui", "js", m)).read() for m in
      ("102-bank-tab.js", "103-clip-hover.js", "104-scope-batch.js",
       "105-history-calendar.js", "106-quality-strip.js", "52-vfx.js",
       "82-clip-picker.js", "05-stage-core.js", "15-render.js", "25-intake.js")}
check("js: audio engine singleton", "StudioAudio" in js["52-vfx.js"])
check("js: clip hover no longer hijacks",
      js["82-clip-picker.js"].count("activeClip = v") == 1   # only the PICK keeps it
      and "__clipHoverShow" in js["82-clip-picker.js"])
check("js: scrub fires crossed events", "advanceEvents(prev, animTime)" in js["05-stage-core.js"])
check("js: av badges on cards", "head.params.av" in js["15-render.js"])
check("js: batch ribbon in intake", "type-breakdown" in js["25-intake.js"])
check("js: showcase demo poses the host", "startDemo" in js["102-bank-tab.js"])
check("js: quality strip writes the scope", "shape_controls" in js["106-quality-strip.js"])

# node --check every module the round touched
mods = ["102-bank-tab.js", "103-clip-hover.js", "104-scope-batch.js",
        "105-history-calendar.js", "106-quality-strip.js", "52-vfx.js",
        "82-clip-picker.js", "05-stage-core.js", "15-render.js", "25-intake.js",
        "84-vfx-bank-card.js", "77-sfx-track.js"]
bad = []
for m in mods:
    r = subprocess.run(["node", "--check", os.path.join(ROOT, "ui", "js", m)],
                       capture_output=True)
    if r.returncode:
        bad.append(m)
check("js: node --check all touched modules", not bad, bad)

# ======================================================================
print()
print(f"PASSED {len(PASS)}   FAILED {len(FAIL)}")
for f in FAIL:
    print("  " + f)
sys.exit(1 if FAIL else 0)
