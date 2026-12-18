#!/usr/bin/env python3
"""verify_v37 — the 2026.12.16-6 texture round.

Part A (the mapping feedback contract): slotDrops reporting, binding
sources, the apply-report wiring, the worn-colour chips, the multi-folder
sourcing picker. Part B (the compiler upgrades): per-layer PBR, the ASCII
grid, toroidal noise, multi-folder texture_scope - each asserted against
the REAL compiler, then a live server walk.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

PASS, FAIL = [], []


def check(label, cond, detail=""):
    if cond:
        PASS.append(label)
    else:
        FAIL.append(f"{label} FAIL: {str(detail)[:220]}")


# ======================================================================
# 1. THE COMPILER SUITE (Part B)
# ======================================================================
def compiler_suite():
    print("--- compiler ---")
    import designbridge as db

    rows = (["................"] + ["..rrrr....cc...."] * 5 + ["................"]
            + ["....rr......cc.."] * 2 + ["................"] + ["......cc........"] * 2
            + ["................"] * 4)
    src = ('texture "panel" size=16\n  legend .=#292F34 r=#B89B5E c=#1CE8FF\n  grid\n'
           + "\n".join("  " + r for r in rows) + "\n")
    doc = db.parse_texture(src)
    check("grid: clean parse", not doc.errors, doc.errors)
    img = db.paint(doc)
    check("grid: paints 3+ colours", len(db.palette_of(img)) >= 3,
          len(db.palette_of(img)))

    bad = db.parse_texture(src.replace("..rrrr....cc....", "..rrrr....xx....", 1))
    check("grid: unknown symbol is an error", bool(bad.errors), bad.errors[:1])
    short = db.parse_texture("texture \"s\" size=16\nlegend a=#fff\ngrid\n"
                             + "\n".join(["aaaa"] * 15) + "\n")
    check("grid: missing rows is an error", bool(short.errors), short.errors[:1])

    pbr = db.parse_texture(
        'texture "rivets" size=16\n'
        '  fill color=#5a5f66\n'
        '  rect x=2 y=2 w=3 h=3 color=#8a6d3b metallic=1.0 roughness=0.25\n'
        '  spot at=(10,10) r=2 color=#1CE8FF emissive=0.9\n')
    check("pbr: clean parse", not pbr.errors, pbr.errors)
    alb = db.paint(pbr)
    mm = db.material_map(pbr, alb)
    check("pbr: rect pixel metallic=255", mm.get(3, 3)[2] == 255, mm.get(3, 3))
    check("pbr: rect pixel roughness=63", mm.get(3, 3)[3] == 63, mm.get(3, 3))
    check("pbr: base pixel keeps header defaults",
          mm.get(0, 0)[2] == 0 and mm.get(0, 0)[3] == 204, mm.get(0, 0))
    em = db.emissive_map(pbr)
    check("pbr: emissive mask exists", em is not None and em.get(10, 10)[0] == 229,
          em.get(10, 10) if em else None)
    flat = db.parse_texture('texture "plain" size=16\n  fill color=#808080\n')
    db.paint(flat)
    check("pbr: no masks -> no emissive file", db.emissive_map(flat) is None, "")

    wrap = db.parse_texture(
        'texture "m" size=16\n  fill color=#2d4a2d\n'
        '  noise dark=#1a2e1a light=#4d7c4d scale=4 wrap=true\n')
    check("wrap: clean parse", not wrap.errors, wrap.errors)
    db.paint(wrap)
    check("wrap: torus continuity x=0 == x=16",
          abs(db._fbm_wrap(0, 5, 123, 4, 3, 16)
              - db._fbm_wrap(16, 5, 123, 4, 3, 16)) < 1e-9, "")
    v = db._fbm(0, 5, 123, 4, 3)
    v16 = db._fbm(16, 5, 123, 4, 3)
    check("wrap: plain fbm does NOT wrap (regression guard)",
          abs(v - v16) > 1e-6, (v, v16))

    mis = db.parse_texture('texture "x"\n  fill color=#fff wrap=true\n')
    check("wrap: misuse is an error", bool(mis.errors), mis.errors[:1])
    mis2 = db.parse_texture('texture "y"\n  rect x=0 y=0 w=2 h=2 color=#fff metallic=1.5\n')
    check("pbr: out-of-range is an error", bool(mis2.errors), mis2.errors[:1])

    import json as _json
    rj = _json.dumps(db.recipe_json(doc))
    check("recipe json survives grid layers", '"grid"' in rj, "")


# ======================================================================
# 2. STATIC WIRING (Part A)
# ======================================================================
def static_suite():
    print("--- wiring ---")
    def read(rel):
        return open(os.path.join(ROOT, rel)).read()

    st = read("ui/js/07-slot-textures.js")
    check("apply report function", "function slotApplyReport" in st, "")
    check("apply announcer", "function reportSlotApply" in st, "")
    check("did-not-apply lands in the error center",
          "errorCenter.report" in st and "TEXTURES DID NOT APPLY" in st, "")
    check("announcer says the model's colours",
          "THE MODEL WEARS" in st, "")

    core = read("ui/js/05-stage-core.js")
    check("stage build reports the apply", "reportSlotApply()" in core, "")

    slots = read("ui/js/39-textures-slots.js")
    check("slots card reads effective bindings", "effectiveBindings" in slots, "")
    check("slots card shows the source chip", "bindingSources" in slots, "")
    check("slots card shows unmatched bindings", "MATCH NO COLOUR" in slots, "")
    check("slots card shows drops", "MISSING TEXTURE" in slots, "")

    bind = read("ui/js/96-texbind.js")
    check("bind modal has the worn-colour chips", "Colours on this asset" in bind, "")
    check("bind modal chip handler", "data-tb-wear" in bind, "")
    check("multi-folder chips picker", "texbind-src-chips" in bind, "")
    check("scope helpers list-aware", "Array.isArray(scope)" in bind, "")

    bm = read("ui/js/54-batch-mapping.js")
    check("batch apply refreshes slots", "loadSlots()" in bm, "")

    payload = read("studio/payload.py")
    check("payload reports slotDrops", "slotDrops" in payload, "")

    tex = read("studio/storage/textures.py")
    check("asset_slots carries bindingSources", "bindingSources" in tex, "")
    check("usable_textures accepts lists", "isinstance(scope, (list, tuple))" in tex, "")

    sc = read("studio/storage/scopes.py")
    check("scope set accepts lists", "isinstance(value, list)" in sc, "")

    man = read("designbridge.py")
    check("manual teaches the grid", "THE ASCII GRID" in man, "")
    check("manual teaches per-layer PBR", "PER-LAYER PBR" in man, "")
    check("manual teaches wrap", "SEAMLESS TILING" in man, "")
    check("manual teaches the grain rule", "WHY TEXTURES TURN OUT GRAINY" in man, "")

    idx = read("ui/index.html")
    # (2026.12.17-3) Relaxed to >= : the floor must survive later builds.
    _db = re.search(r"window\.DB_BUILD = '([^']+)'", idx)
    check("build stamp is this round",
          bool(_db) and _db.group(1) >= "2026.12.17-1", _db.group(1) if _db else "")

    bad = []
    for f in sorted(os.listdir(os.path.join(ROOT, "ui", "js"))):
        if not f.endswith(".js"):
            continue
        r = subprocess.run(["node", "--check", os.path.join(ROOT, "ui", "js", f)],
                           capture_output=True, text=True)
        if r.returncode != 0:
            bad.append(f)
    check("node --check all modules", not bad, bad)

    log = read("CHANGELOG.md")
    # (2026.12.18-1) Relaxed from the exact-round heading to "the round's
    # entry still exists somewhere in the log" - the head moves forward on
    # every later build (it was 12.17-4 when this check was already
    # failing), and a regression floor must survive later builds.
    check("changelog round present", "## 2026.12.16-6" in log, "")


# ======================================================================
# 3. LIVE SERVER (Part A end-to-end + multi-folder)
# ======================================================================
def call(base, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def live_suite():
    print("--- live ---")
    ws = tempfile.mkdtemp(prefix="db_verify_v37_")
    port = 8892
    proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "studio_server.py"),
                             "--workspace", ws, "--port", str(port)],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://localhost:{port}"
    try:
        for _ in range(40):
            try:
                h = call(base, "/api/health")
                break
            except Exception:
                time.sleep(0.25)
        else:
            check("server boots", False, "no answer")
            return
        # (2026.12.17-3) The pin relaxed to >= : a regression floor must
        # survive the builds that come after the round it verified.
        check("server boots + stamp", h.get("build") >= "2026.12.17-1", h.get("build"))

        def by_name(r, name):
            for pid, p in (r.get("projects") or {}).items():
                if p.get("name") == name:
                    return pid
            return ""

        # a model with ONE colour
        r = call(base, "/api/projects", {"name": "plates", "track": "model",
                                         "folder": "STRATA/Armor"})
        pid = by_name(r, "plates")
        r = call(base, "/api/compile", {"projectId": pid,
            "rawAiResponse": "```model plates\n  bone body\n    box from=(-4,0,-2) to=(4,12,2) color=#292F34\n```",
            "userPrompt": "plated", "mode": "new_take"})
        cm = (r["projects"][pid]["commits"] or [{}])[-1]
        check("model compiles", cm.get("status") == "PASS", cm.get("status"))

        # a texture in a DIFFERENT folder
        r = call(base, "/api/projects", {"name": "iron_tex", "track": "texture",
                                         "folder": "STRATA/Textures"})
        tid = by_name(r, "iron_tex")
        r = call(base, "/api/compile", {"projectId": tid,
            "rawAiResponse": "```texture \"iron_plate\" size=16\n  fill color=#5a5f66\n  rect x=2 y=2 w=3 h=3 color=#8a6d3b metallic=1.0 roughness=0.25\n```",
            "userPrompt": "iron", "mode": "new_take"})
        cm = (r["projects"][tid]["commits"] or [{}])[-1]
        check("texture compiles (with per-layer PBR)", cm.get("status") == "PASS",
              cm.get("status"))

        # bind at the ASSET level
        r = call(base, "/api/slots", {"projectId": pid})
        check("slots payload has effectiveBindings",
              isinstance(r.get("effectiveBindings"), dict), r.keys())
        check("slots payload has bindingSources",
              isinstance(r.get("bindingSources"), dict), r.keys())

        call(base, "/api/slots/bind", {"projectId": pid, "hex": "#292F34",
                                       "texture": "iron_tex"})
        r = call(base, "/api/slots", {"projectId": pid})
        check("own binding resolves + source named 'this asset'",
              r.get("effectiveBindings", {}).get("#292F34") == "iron_tex"
              and r.get("bindingSources", {}).get("#292F34") == "this asset",
              {k: r.get(k) for k in ("effectiveBindings", "bindingSources")})

        # the mesh payload carries the slot texture
        boot = call(base, "/api/bootstrap")
        cid = ((boot["projects"].get(pid) or {}).get("commits") or [{}])[0].get("id")
        mesh = call(base, f"/api/mesh/{pid}/{cid}")
        check("mesh carries the slot texture",
              (mesh.get("slotTextures") or {}).get("#292F34", {}).get("name") == "iron_tex",
              mesh.get("slotTextures"))

        # a binding to a MISSING texture -> slotDrops
        call(base, "/api/slots/bind", {"projectId": pid, "hex": "#111111",
                                       "texture": "no_such_texture"})
        mesh = call(base, f"/api/mesh/{pid}/{cid}")
        drops = mesh.get("slotDrops") or []
        check("dropped binding is reported",
              any(d.get("name") == "no_such_texture" for d in drops), drops)

        # multi-folder texture scope: list accepted, both folders' textures offered
        r = call(base, "/api/textures/usable", {"scope": ["STRATA/Textures"], "target": ""})
        check("list scope works", any(t.get("name") == "iron_tex"
                                      for t in r.get("textures", [])),
              [t.get("name") for t in r.get("textures", [])][:5])
        r = call(base, "/api/scopes/set", {"scope": "dir:STRATA", "key": "texture_scope",
                                           "value": ["STRATA/Textures", "STRATA/Armor"]})
        check("scope list saved", r.get("ok"), r)
        r = call(base, "/api/textures/usable", {"scope": ["STRATA/Textures", "STRATA/Armor"],
                                                "target": ""})
        check("both folders offered in one call",
              any(t.get("name") == "iron_tex" for t in r.get("textures", [])),
              "")
        # a bad folder in the list is refused loudly
        try:
            call(base, "/api/scopes/set", {"scope": "dir:STRATA", "key": "texture_scope",
                                           "value": ["NOPE/Nothing"]})
            check("bad folder refused", False, "accepted")
        except Exception:
            check("bad folder refused", True, "")

        # the grid texture compiles through the whole studio door
        rows = "\n".join("  " + "." * 16 for _ in range(16))
        r = call(base, "/api/compile", {"projectId": tid,
            "rawAiResponse": "```texture \"grid_tex\" size=16\n  legend .=#292F34 a=#B89B5E\n  grid\n" + rows + "\n```",
            "userPrompt": "grid", "mode": "new_take"})
        cm = (r["projects"][tid]["commits"] or [{}])[-1]
        check("grid texture compiles live", cm.get("status") == "PASS",
              cm.get("note") or cm.get("status"))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        shutil.rmtree(ws, ignore_errors=True)


if __name__ == "__main__":
    compiler_suite()
    static_suite()
    live_suite()
    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    for f in FAIL:
        print("  FAIL:", f)
    sys.exit(1 if FAIL else 0)
