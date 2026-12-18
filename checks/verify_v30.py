#!/usr/bin/env python3
"""Verify the 2026.12.4-10 features end to end.

Boots the real studio server on a scratch port + scratch workspace, drives
it over HTTP exactly like the browser does, and proves every contract of
this round:

  1.  THE EXPORT FORMAT MAPPING (scoped): a scope can say which file each
      TYPE of asset becomes - "the model leaves as .json and the texture
      as .jpg". Global, per project and per folder, layered per track:
      a folder's texture choice overrides the global one, the global
      model choice survives.
  2.  THE MAPPED EXPORT: fmt=mapped on a single revision and in the bulk
      zip resolves each asset's track through the ladder and exports in
      that format - a model as real .json, a texture as a REAL JPEG
      (magic bytes), not a renamed PNG.
  3.  THE CLEANER: a mapping a track cannot export (texture -> glb) is
      refused rather than saved; an empty mapping clears the row.
  4.  THE API: /api/scopes names an asset and gets the merged per-track
      map it exports with.
  5.  THE PLAN OP: a strata.plan.v2 'scope' step can set export_formats,
      previewed and applied like every other scoped default.
  6.  THE UI CONTRACT (static source checks): the Plan Studio is ONE
      screen (no tab switch, prompt + copy + paste + run together);
      the top rail carries always-visible AUTOMATE and SETTINGS buttons;
      the SETTINGS page is a full page with a scope rail (engine & relay,
      global, projects, folders); the folder right-click opens it with
      the scope preselected; the locks page is a redirect, not a second
      room; the export menus carry "Per export settings".

Usage:  python checks/verify_v30.py [port]
Exit 0 = every check passed.
"""

import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import io
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8792
BASE = f"http://127.0.0.1:{PORT}"

PASS, FAIL = 0, 0


def check(name, ok, detail=""):
    global PASS, FAIL
    print(f"  {'PASS' if ok else 'FAIL'}  {name}"
          + (f"  :: {detail}" if detail and not ok else ""))
    if ok:
        PASS += 1
    else:
        FAIL += 1


def call(path, body=None, method=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data,
                                 headers={"Content-Type": "application/json"})
    req.get_method = lambda: (method or ("POST" if data else "GET"))
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode())
        except Exception:
            return {"ok": False, "error": str(e)}


def raw(path):
    req = urllib.request.Request(BASE + path)
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return r.status, r.headers.get("Content-Type", ""), r.read()
    except urllib.error.HTTPError as e:
        return e.code, "", e.read()


MUG_DSL = ("<<<DESIGN>>>\nmodel v10_mug\n  bone body\n"
           "  box body from=(-3,0,-3) to=(3,6,3) colour=#8A7A5A\n<<<END>>>")
GRASS_DSL = ("<<<DESIGN>>>\ntexture v10_grass\n  fill colour=#3f7f3f\n"
             "  noise amount=0.3\n<<<END>>>")


def main() -> int:
    global PASS, FAIL
    # scratch workspace: this verification writes, like the real UI does
    tmp = tempfile.mkdtemp(prefix="v10_verify_")
    server = subprocess.Popen(
        [sys.executable, "studio_server.py", "--port", str(PORT),
         "--workspace", str(Path(tmp) / "ws")],
        cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        ready = False
        for _ in range(60):
            time.sleep(0.5)
            try:
                ready = call("/api/health").get("ok") is True
                if ready:
                    break
            except Exception:
                pass
        check("server boots on the scratch workspace", ready)
        if not ready:
            return 1

        # ---- two assets: a model and a texture, in folder v10/ ----------
        boot = call("/api/projects", {"name": "v10_mug", "brief": "mug",
                                      "track": "model", "folder": "v10"})
        mug = boot["projects"]["v10_mug"]["id"]
        r = call("/api/compile", {"projectId": mug, "rawAiResponse": MUG_DSL,
                                  "note": "first"})
        mug_head = r["projects"][mug]["headCommitId"]
        boot = call("/api/projects", {"name": "v10_grass", "brief": "grass",
                                      "track": "texture", "folder": "v10"})
        grass = boot["projects"]["v10_grass"]["id"]
        r = call("/api/compile", {"projectId": grass, "rawAiResponse": GRASS_DSL,
                                  "note": "first"})
        grass_head = r["projects"][grass]["headCommitId"]

        # ---- 1. the scoped export format mapping ------------------------
        r = call("/api/scopes/set", {"scope": "global", "key": "export_formats",
                                      "value": {"model": "json", "texture": "jpg",
                                                "nope": "glb"}})
        saved = [s for s in r.get("settings", [])
                 if s.get("scope") == "" and s.get("key") == "export_formats"]
        check("global mapping saves, cleaned of unknown tracks",
              r.get("ok") and saved and
              set(saved[0]["value"].keys()) == {"model", "texture"},
              json.dumps(saved[:1]))

        r = call("/api/scopes/set", {"scope": "dir:v10", "key": "export_formats",
                                      "value": {"texture": "png"}})
        check("folder mapping saves", r.get("ok") is True)

        # the merge: the folder's texture wins, the global model survives
        r = call("/api/scopes", {"projectId": grass})
        fmts = r.get("exportFormats") or {}
        check("folder texture overrides global (texture -> png)",
              fmts.get("texture") == "png", json.dumps(fmts))
        check("global model survives the folder merge (model -> json)",
              fmts.get("model") == "json")
        check("unset tracks carry the studio defaults (prop -> glb)",
              fmts.get("prop") == "glb" and fmts.get("sfx") == "wav")

        # the folder asset vs an unfiled one: the ladder is per asset
        boot = call("/api/projects", {"name": "v10_mug2", "brief": "mug2",
                                      "track": "model"})
        mug2 = boot["projects"]["v10_mug2"]["id"]
        r = call("/api/compile", {"projectId": mug2, "rawAiResponse": MUG_DSL,
                                  "note": "first"})
        mug2_head = r["projects"][mug2]["headCommitId"]

        # ---- 2. the mapped export ---------------------------------------
        code, ctype, data = raw(f"/api/export/{mug}/{mug_head}/mapped")
        check("mapped model export is the engine .json",
              code == 200 and "json" in ctype and data.strip().startswith(b"{"),
              f"{code} {ctype} {data[:40]}")

        # clear the folder override so the texture maps to jpg again
        call("/api/scopes/clear", {"scope": "dir:v10", "key": "export_formats"})
        code, ctype, data = raw(f"/api/export/{grass}/{grass_head}/mapped")
        check("mapped texture export is a REAL jpeg",
              code == 200 and ctype == "image/jpeg"
              and data[:3] == b"\xff\xd8\xff",
              f"{code} {ctype} {data[:6]}")

        # the bulk zip resolves per asset in the set
        code, ctype, data = raw(
            f"/api/export/bulk.zip?ids={mug},{grass}&fmt=mapped")
        names = []
        if code == 200:
            names = zipfile.ZipFile(io.BytesIO(data)).namelist()
        check("bulk mapped zip: model .json + texture .jpg",
              code == 200
              and any(n.endswith(".boxmodel.json") for n in names)
              and any(n.endswith(".jpg") for n in names),
              f"{code} {names}")

        # ---- 3. the cleaner refuses impossible mappings ------------------
        r = call("/api/scopes/set", {"scope": "global", "key": "export_formats",
                                      "value": {"texture": "glb"}})
        left = [s for s in r.get("settings", [])
                if s.get("scope") == "" and s.get("key") == "export_formats"]
        check("texture->glb is refused (an empty mapping clears)",
              not left, json.dumps(left))
        # restore the round's mapping for the API/plan checks below
        call("/api/scopes/set", {"scope": "global", "key": "export_formats",
                                 "value": {"model": "json", "texture": "jpg"}})

        # ---- 4. the API names an asset ----------------------------------
        r = call("/api/scopes", {"projectId": grass})
        check("/api/scopes returns the merged per-track map",
              (r.get("exportFormats") or {}).get("texture") == "jpg")

        # ---- 5. the plan op sets export_formats --------------------------
        plan = {"format": "strata.plan.v2", "steps": [
            {"op": "scope", "level": "folder", "path": "v10",
             "key": "export_formats", "value": {"texture": "png"}}]}
        prev = call("/api/runbook/preview", {"text": json.dumps(plan)})
        step = (prev.get("steps") or [{}])[0]
        check("plan preview accepts the scope op on export_formats",
              prev.get("ok") and step.get("ok") is True, json.dumps(step))
        applied = call("/api/runbook/apply", {"text": json.dumps(plan)})
        r = call("/api/scopes", {"projectId": grass})
        check("applied plan writes the folder mapping (texture -> png)",
              applied.get("ok") and (r.get("exportFormats") or {}).get("texture") == "png")

        # ---- 6. the UI contract (static source checks) --------------------
        idx = (ROOT / "ui" / "index.html").read_text()
        ps = (ROOT / "ui" / "js" / "67-plan-steps.js").read_text()
        sp = (ROOT / "ui" / "js" / "79-settings-page.js").read_text()
        ctx = (ROOT / "ui" / "js" / "27-ctx-menu.js").read_text()
        lp = (ROOT / "ui" / "js" / "59-style-locks-page.js").read_text()

        check("the Plan Studio has no tab switch",
              "data-ps-tab" not in ps and 'id="plan-studio-tabs"' not in ps)
        check("the prompt panel carries its own COPY button",
              'data-ps-copy' in ps and 'COPY PROMPT' in ps)
        check("copy builds the prompt on demand (the old refusal is gone)",
              "NOTHING BUILT YET" not in ps and "Pick the fields first" not in ps.replace(
                  "a message that blamed YOU (\"Pick the fields first\")", "")
              and "psCopyPrompt" in ps and "psLoadManifest" in ps)
        check("the paste box + RUN live on the same screen",
              "plan-studio-paste" in ps and "psRunPlan" in ps
              and "PASTE &amp; EXECUTE" in ps)
        check("the Plan Studio opens from the AUTO surface + the palette",
              # (2026.12.6-1) the header's third copy of the AUTOMATE door
              # is INTENTIONALLY GONE - one home per feature. The studio
              # stays reachable from the slab's AUTO surface and Ctrl+K;
              # the wiring must survive without the button.
              'id="top-automate-btn"' not in idx
              and "wireTopAutomateButton" in ps
              and "openPlanStudio" in ps)
        settings_line = next((ln for ln in idx.splitlines()
                              if 'id="open-settings-btn"' in ln), "")
        check("the SETTINGS button is always visible (no hidden width tier)",
              bool(settings_line) and "hidden" not in settings_line,
              settings_line.strip()[:120])
        check("the settings page is a full page with a scope rail",
              'id="settings-rail"' in idx and 'id="settings-scope-panel"' in idx
              and 'id="settings-engine-panel"' in idx)
        check("the scope rail lists engine/global/projects/folders",
              "paintSettingsRail" in sp
              and "ENGINE &amp; LLM RELAY" in sp
              and "dir:" in sp and "prj:" in sp)
        check("the settings page edits palette + animation + defaults + mapping",
              all(k in sp for k in
                  ("sp-style-save", "sp-anim-save", "sp-size-save",
                   "sp-exp-save", "sp-bind-edit", "sp-style-budget-save")))
        check("the folder right-click opens the settings page preselected",
              "openSettingsPage('dir:' + path)" in ctx)
        check("the locks page is a redirect, not a second room",
              "openSettingsPage(pickScope || undefined)" in lp
              and "locksPageDom" not in lp)
        check("the export menus carry 'Per export settings'",
              "{ fmt: 'mapped', label: 'Per export settings (mapping)' }" in ctx)
        # (2026.12.5-1) the stamp moves with the build; this check pins
        # that the stamp is ONE stamp, consistent across the UI bundle
        # (?v= on every script), the UI header pill and the API's BUILD_ID.
        import re as _re
        root = Path(__file__).resolve().parent.parent
        idx_src = open(root / 'ui' / 'index.html', encoding='utf-8').read()
        api_src = open(root / 'studio' / 'http_api.py', encoding='utf-8').read()
        m_api = _re.search(r'BUILD_ID = "([0-9]{4}\.[0-9]{2}\.[0-9]+-[0-9]+)"', api_src)
        # (2026.12.18-1) The header chip is DERIVED AT BOOT from DB_BUILD
        # since 2026.12.17-4 ("it can never lie again") - the static markup
        # says "BUILD…", so the old hand-typed-pill regex matched nothing
        # and this check failed from that day. The pill's source of truth
        # is the DB_BUILD literal.
        m_pill = _re.search(r"window\.DB_BUILD = '([0-9]{4}\.[0-9]{2}\.[0-9]+-[0-9]+)'", idx_src)
        stamps = set(_re.findall(r"\?v=([0-9]{4}\.[0-9]{2}\.[0-9]+-[0-9]+)", idx_src))
        api_stamp = m_api.group(1) if m_api else ''
        pill_stamp = m_pill.group(1) if m_pill else ''
        check("the build is stamped consistently everywhere (UI == API)",
              bool(api_stamp) and stamps == {api_stamp} and pill_stamp == api_stamp)
        check("cleanup leaves no scoped mapping behind",
              not [s for s in call("/api/scopes").get("settings", [])
                   if s.get("key") == "export_formats"])

        print(f"\n{PASS} passed, {FAIL} failed")
        return 0 if FAIL == 0 else 1
    finally:
        server.terminate()
        try:
            server.wait(timeout=10)
        except Exception:
            server.kill()
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
