#!/usr/bin/env python3
"""verify_v36 — the 2026.12.16-5 round: banks, examples, explained source.

Walks the wiring the round added, then boots the real server and runs
the end-to-end path. Everything here fails loudly; nothing is advisory.

  1.  Parser/detection assertions (23) - the "automatic type detection
      should be improved and be tested... handling different cases"
      request, taken literally.
  2.  Static wiring: the 101 module registered, the stage branches, the
      pulse hooks, the example row, the blueprint strip.
  3.  Live server: boot, health stamp, and the 15-step e2e walk.
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

PASS, FAIL = [], []


def check(label, cond, detail=""):
    (PASS if cond else FAIL).append(f"{label}" + (" OK" if cond else f" FAIL: {str(detail)[:200]}"))


# ======================================================================
# 1. THE PARSER AND DETECTION SUITE
# ======================================================================
def section(name):
    print(f"--- {name} ---")


def _errs_of(res):
    out = []
    for d in (getattr(res.doc, "errors", None) or []):
        if isinstance(d, (tuple, list)):
            out.append(d[2])
        else:
            out.append(getattr(d, "msg", "") or getattr(d, "message", ""))
    return out


def run_parser_suite():
    section("parsers and detection")
    from studio.compile_bridge import compile_source
    from studio.dsl import detect_kind_from_source, guess_kind_from_text
    from studio.soundbank import parse_soundbank
    from studio.vfxbank import parse_vfxbank

    cases = {
        "soundbank decl": ('soundbank b\n  sfx x thump dur=0.4', "PASS"),
        "sfx <name> decl": ('sfx b\n  sfx x thump dur=0.4', "PASS"),
        "bare sfx stmts": ('sfx x thump dur=0.4\nsfx y whoosh dur=0.8', "PASS"),
        "vfxbank decl": ('vfxbank b\n  fx x ring count=3', "PASS"),
        "vfx <name> decl": ('vfx b\n  fx x ring count=3', "PASS"),
        "fx <name> decl": ('fx b\n  fx x ring count=3', "PASS"),
        "bare fx stmts": ('fx x ring count=3\nfx y spark count=4', "PASS"),
        "soundbank+example": ('soundbank b example=press\n  sfx x thump', "PASS"),
        "vfxbank+example": ('vfxbank b example=press\n  fx x ring', "PASS"),
    }
    for label, (src, want) in cases.items():
        try:
            res = compile_source(src)
            check(label, res.status == want, f"{res.status}: {_errs_of(res)[:2]}")
        except Exception as exc:
            check(label, False, f"exception {exc}")

    d = parse_soundbank('soundbank b example=press\n  sfx x thump')
    check("sfx example param", d.example == "press", d.example)
    d = parse_soundbank('soundbank b\n  example "steam engine"\n  sfx x thump')
    check("sfx example stmt quoted", d.example == "steam engine", d.example)
    d = parse_vfxbank('vfxbank b example=press\n  fx x ring')
    check("vfx example param", d.example == "press", d.example)
    d = parse_vfxbank('vfx b\n  example press\n  fx x ring')
    check("vfx example stmt", d.example == "press", d.example)

    MODEL = ('model m\n  bone body\n    box from=(-4,0,-2) to=(4,12,2) color=#8a5a3a\n'
             '  sfx local_cue thump dur=0.4\n  fx local_fx spark count=12 color=#ffd34d\n'
             '  animation attack\n    key bone=body t=0 rot=(0,0,0)\n'
             '    key bone=body t=0.5 rot=(0,90,0)\n'
             '    event fx "pop" t=0.3 fx=local_fx sfx=local_cue\n')
    res = compile_source(MODEL)
    check("model inline sfx/fx", res.status == "PASS", _errs_of(res))

    res = compile_source(MODEL.replace("key bone=body t=0 rot=(0,0,0)",
                                       "key t=0 rot=(0,0,0)"))
    errs = _errs_of(res)
    check("key w/o bone = clean diagnostic",
          res.status == "FAIL" and any("no bone" in e for e in errs), errs[:2])

    LIB = {"fx": {"bank_fx": {"kind": "ring"}}, "sfx": {"bank_cue": {"voice": "thump"}}}
    CROSS = ('model m\n  bone body\n    box from=(-4,0,-2) to=(4,12,2) color=#8a5a3a\n'
             '  animation attack\n    key bone=body t=0 rot=(0,0,0)\n'
             '    event fx "pop" t=0.3 fx=bank_fx sfx=bank_cue\n')
    res = compile_source(CROSS)
    check("bank fx w/o library = error", res.status == "FAIL", res.status)
    res = compile_source(CROSS, library=LIB)
    check("bank fx with library = pass", res.status == "PASS", _errs_of(res)[:2])

    for brief, want in [("a whoosh sound effect", "sfx"),
                        ("a sound bank of factory cues", "sfx"),
                        ("an explosion particle effect", "vfx"),
                        ("a rigged character with walk cycle", "model"),
                        ("a mossy cobblestone texture", "texture")]:
        check(f"brief {brief!r}", guess_kind_from_text(brief) == want,
              guess_kind_from_text(brief))

    check("detect fx-leading", detect_kind_from_source("fx x ring count=3") == "vfx",
          detect_kind_from_source("fx x ring count=3"))
    check("detect sfx-leading", detect_kind_from_source("sfx x thump") == "sfx",
          detect_kind_from_source("sfx x thump"))
    check("model stays model", detect_kind_from_source(MODEL) == "model")

    # the declaration-riding fence
    from studio.dsl import strip_sentinels
    out = strip_sentinels("Here you go:\n\n```vfxbank b example=press\n  fx x ring count=3\n```\n")
    check("decl-riding fence keeps declaration",
          out.startswith("vfxbank b example=press"), out[:60])


# ======================================================================
# 2. STATIC WIRING
# ======================================================================
def run_static_suite():
    section("static wiring")
    idx = open(os.path.join(ROOT, "ui", "index.html")).read()
    check("101 module registered", "ui/js/101-source-annotations.js" in idx, "")
    # (2026.12.17-3) The pin relaxed from a bounded list of builds to
    # "at least this round": a regression floor must survive the builds
    # that come after the round it verified.
    _db = re.search(r"window\.DB_BUILD = '([^']+)'", idx)
    check("build stamp bumped",
          bool(_db) and _db.group(1) >= "2026.12.16-5", _db.group(1) if _db else "")

    stage = open(os.path.join(ROOT, "ui", "js", "05-stage-core.js")).read()
    check("stage: bank display branch", "buildBankDisplay(payload)" in stage, "")
    check("stage: sfx totem", "buildSfxTotem" in stage, "")
    check("stage: vfx emitter", "buildVfxEmitter" in stage, "")
    check("stage: re-entrancy guard", "_stageRebuildGen" in stage, "")
    check("stage: hooks cleared on clear", "window.__bankPulse = null" in stage, "")

    bar = open(os.path.join(ROOT, "ui", "js", "09-stage-bar.js")).read()
    check("animate loop ticks the bank display", "__bankDisplayTick" in bar, "")

    vfx = open(os.path.join(ROOT, "ui", "js", "52-vfx.js")).read()
    check("playSfxDef pulses the totem", "window.__bankPulse" in vfx, "")
    check("spawnFx flares the emitter", "window.__fxPulse" in vfx, "")

    ann = open(os.path.join(ROOT, "ui", "js", "101-source-annotations.js")).read()
    check("annotations: toggle guard id", 'id = \'src-annot-toggle\'' in ann, "")
    check("annotations: default closed", "db-ann-row hidden" in ann, "")
    check("annotations: persisted", "db.source.explained" in ann, "")

    card = open(os.path.join(ROOT, "ui", "js", "77-sfx-track.js")).read()
    check("cards: example row shared", "__bankExampleRow" in card, "")
    # (2026.12.16-7) the in-BUILD card retired into the BANK tab; the
    # example/showcase row it carried lives in 102-bank-tab.js now.
    bank_tab = open(os.path.join(ROOT, "ui", "js", "102-bank-tab.js")).read()
    check("vfx card uses the example row",
          "bankShowcaseRow" in bank_tab, "")

    bp = open(os.path.join(ROOT, "ui", "js", "10-blueprints.js")).read()
    check("blueprints calm for banks", "A SOUND BANK - heard on its card" in bp, "")

    api = open(os.path.join(ROOT, "studio", "http_api.py")).read()
    check("BUILD_ID is a real round",
          # (2026.12.18-1) Relaxed to a prefix family: a regression floor
          # must survive later builds.
          # (2026.12.20-8) And the prefix family aged out of 2026.12.1x
          # once real builds crossed into 2026.12.20-x: the floor is now
          # the STAMP SHAPE (any real round passes). The CHANGELOG-head
          # equality is verify_v35's build-triple check, not this one.
          re.search(r'BUILD_ID = "20\d\d\.\d\d\.\d+-\d+"', api) is not None, "")
    check("prompt route injects bank vocab", "_bankFx" in api, "")

    exports = open(os.path.join(ROOT, "studio", "storage", "exports.py")).read()
    check("mesh_json example resolution", "_example_payload" in exports, "")
    check("mesh_json bank merge", "fxSources" in exports, "")

    lib = open(os.path.join(ROOT, "studio", "storage", "library.py")).read()
    check("library_bank_defs exists", "def library_bank_defs" in lib, "")

    # node --check on the new module
    r = subprocess.run(["node", "--check", os.path.join(ROOT, "ui", "js",
                        "101-source-annotations.js")], capture_output=True, text=True)
    check("node --check 101", r.returncode == 0, r.stderr[:120])

    log = open(os.path.join(ROOT, "CHANGELOG.md")).read()
    # (2026.12.17-3) Searched whole-log: newer rounds push old headings
    # past any fixed window.
    check("changelog round present", "## 2026.12.16-5" in log, "")

    # every JS module still parses
    bad = []
    for f in sorted(os.listdir(os.path.join(ROOT, "ui", "js"))):
        if not f.endswith(".js"):
            continue
        r = subprocess.run(["node", "--check", os.path.join(ROOT, "ui", "js", f)],
                           capture_output=True, text=True)
        if r.returncode != 0:
            bad.append(f)
    check("node --check all modules", not bad, bad)


# ======================================================================
# 3. LIVE SERVER + END-TO-END
# ======================================================================
def call(base, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def run_live_suite():
    section("live server")
    import tempfile
    import shutil
    ws = tempfile.mkdtemp(prefix="db_verify_v36_")
    port = 8891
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
            check("server boots", False, "never answered /api/health")
            return
        check("server boots", True)
        check("health stamp is at least this round", h.get("build") >= "2026.12.16-5",
              h.get("build"))

        def by_name(r, name):
            for pid, p in (r.get("projects") or {}).items():
                if p.get("name") == name:
                    return pid
            return ""

        # model (the example target)
        r = call(base, "/api/projects", {"name": "press", "track": "model", "folder": "STRATA"})
        pid_model = by_name(r, "press")
        r = call(base, "/api/compile", {"projectId": pid_model,
            "rawAiResponse": "```model press\n  bone body\n    box from=(-4,0,-2) to=(4,12,2) color=#8a5a3a\n```",
            "userPrompt": "a press", "mode": "new_take"})
        cm = (r["projects"][pid_model]["commits"] or [{}])[-1]
        check("e2e: model compiles", cm.get("status") == "PASS", cm.get("status"))

        # vfx bank with example
        r = call(base, "/api/projects", {"name": "foundry_fx", "track": "vfx", "folder": "STRATA"})
        pid_vfx = by_name(r, "foundry_fx")
        r = call(base, "/api/compile", {"projectId": pid_vfx,
            "rawAiResponse": "```vfxbank foundry_fx example=press\n  fx slam_shock ring count=30 speed=40 color=#7dd3fc\n  fx press_spark spark count=24 speed=70 color=#ffd34d\n```",
            "userPrompt": "foundry effects", "mode": "new_take"})
        cm = (r["projects"][pid_vfx]["commits"] or [{}])[-1]
        check("e2e: vfxbank+example compiles", cm.get("status") == "PASS", cm.get("status"))

        boot = call(base, "/api/bootstrap")
        cid_vfx = ((boot["projects"].get(pid_vfx) or {}).get("commits") or [{}])[0].get("id")
        mesh = call(base, f"/api/mesh/{pid_vfx}/{cid_vfx}")
        check("e2e: vfx payload kind", mesh.get("kind") == "vfx", mesh.get("kind"))
        check("e2e: example resolved to the model",
              mesh.get("example") == "press" and mesh.get("exampleProjectId") == pid_model,
              {k: mesh.get(k) for k in ("example", "exampleProjectId")})
        check("e2e: effects ride the payload", len(mesh.get("effects") or []) == 2, "")

        # sfx bank via the lenient declaration
        r = call(base, "/api/projects", {"name": "foundry_bank", "track": "sfx", "folder": "STRATA"})
        pid_sfx = by_name(r, "foundry_bank")
        r = call(base, "/api/compile", {"projectId": pid_sfx,
            "rawAiResponse": "```sfx foundry_bank example=press\n  sfx press_slam thump dur=0.4 gain=0.9\n  sfx steam_hiss whoosh dur=0.8 noise=1.0\n```",
            "userPrompt": "foundry sounds", "mode": "new_take"})
        cm = (r["projects"][pid_sfx]["commits"] or [{}])[-1]
        check("e2e: lenient sfx bank compiles", cm.get("status") == "PASS", cm.get("status"))

        # a model firing the BANK's fx
        r = call(base, "/api/projects", {"name": "walker", "track": "model", "folder": "STRATA"})
        pid_w = by_name(r, "walker")
        r = call(base, "/api/compile", {"projectId": pid_w,
            "rawAiResponse": "```model walker\n  bone body\n    box from=(-2,0,-2) to=(2,10,2) color=#475569\n  bone arm_r parent=body pivot=(2,9,0)\n    box from=(2,7,-1) to=(5,10,1) color=#475569\n  animation attack\n    key arm_r t=0 rot=(0,0,0)\n    key arm_r t=0.3 rot=(0,0,-90)\n    event fx \"pop\" t=0.3 fx=slam_shock sfx=press_slam\n```",
            "userPrompt": "a walker", "mode": "new_take"})
        cm = (r["projects"][pid_w]["commits"] or [{}])[-1]
        check("e2e: cross-asset fx compiles", cm.get("status") == "PASS", cm.get("status"))

        boot = call(base, "/api/bootstrap")
        cid_w = ((boot["projects"].get(pid_w) or {}).get("commits") or [{}])[0].get("id")
        mesh = call(base, f"/api/mesh/{pid_w}/{cid_w}")
        check("e2e: bank fx merged into model mesh",
              (mesh.get("fx") or {}).get("slam_shock", {}).get("kind") == "ring", "")
        check("e2e: provenance names the bank",
              (mesh.get("fxSources") or {}).get("slam_shock") == "foundry_fx", "")
        check("e2e: bank sfx merged", "press_slam" in (mesh.get("sfx") or {}), "")

        r = call(base, "/api/prompt", {"projectId": pid_w, "kind": "model",
                                       "brief": "an attack animation"})
        p = r.get("prompt") or ""
        check("e2e: model prompt lists bank fx",
              "slam_shock" in p and "THE WORKSPACE'S OWN EFFECTS" in p, "")
        r = call(base, "/api/prompt", {"projectId": pid_vfx, "kind": "vfx",
                                       "brief": "foundry effects"})
        p2 = r.get("prompt") or ""
        check("e2e: vfx prompt lists model names", "press" in p2 and "example=" in p2, "")

        r = call(base, "/api/lint", {"source": "sfx lone_cue boom dur=0.5"})
        check("e2e: lint on bare sfx doc", r.get("compiles") and r.get("kind") == "sfx", "")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        shutil.rmtree(ws, ignore_errors=True)


if __name__ == "__main__":
    run_parser_suite()
    run_static_suite()
    run_live_suite()
    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    for f in FAIL:
        print("  FAIL:", f)
    sys.exit(1 if FAIL else 0)
