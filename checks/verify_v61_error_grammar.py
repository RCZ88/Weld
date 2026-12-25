#!/usr/bin/env python3
"""verify_v61 - 2026.12.23-9, THE ERROR GRAMMAR ROUND.

The operator's words, verbatim:

  "when i try to fix use        BATCH FIX NEVER DEAD-ENDS: the
   the fix the error            "Rescan the folder first" dead end is
   feature, it doesnt ukcing    gone; the COPY button says the true
   work, it doesnt select and   state and fixes it; the offline null
   doenst load hte prompt       crash is caught; a selection round
   properly"                    keeps its scope; FIX THESE pre-ticks
                                 the broken assets; the unfiled door
                                 is honest; the relay rides along.

  "wheres the feature of the   THE SEVERITY SPLIT + THE PILE-UP IS
   FUKCING ERROR JUST SHOWING   DEAD: warns (PAGE DONE, PLAN IN
   AS A NOTIFICATION AND       PROGRESS...) are NOTES, never errors;
   SHOULDNT PILE UP ... the     one toast with a bumping counter,
   error list should only be    a four-toast stack cap, entries
   opened if the user manually  grouped by the surface they fired
   wants to open them"          on, extension noise filtered.

  "NOT ALL RESPONSES FROM THE  RETRIEVE EFFICIENTLY: the read
   SYSTEM COPIED SHOULD BE      contract's view/max_chars ladder is
   LIKE 1000 LINES IDIOT...     wired (inspect/query), the session
   make sure we optimize the   handoff embeds a DIGEST by default,
   system so that it asks the   the context package is compact, the
   ai to be efficient on what   report-shaped copies ride the COMPACT
   it retrieves"                layer, prompts stay verbatim.

  "i need a feature for like   REFERENCES: the operator picks the
   SELECTING WHAT THINGS TO     assets/folders/scenes/banks this
   REFER TO ... the controls    round is about, each at its own
   of how the AI can see or     depth (name/card/full); they ride
   view stuff should be         the context package and re-read
   customizable"                mid-plan via {"op":"references"}.

  "the ai should be able to    ERRORS BY SCENE: the census and the
   see the list of errors and   errors op carry the scenes rollup;
   see the groupings of the     the error center's copy folds by
   errors from which scene"     scene first.

Offline (temp workspaces, the real modules, the only socket the studio
server it boots itself), self-contained, exits non-zero on any failure.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PASS, FAIL = [], []


def gate(name, ok, note=""):
    (PASS if ok else FAIL).append(name)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f"\n      {note}" if note else ""))


def node_check(path):
    if not Path(path).exists():
        return False, "file missing"
    r = subprocess.run(["node", "--check", str(path)],
                       capture_output=True, text=True)
    return r.returncode == 0, (r.stderr or r.stdout).strip()[:200]


MODEL_DOC = '''model "v61_probe_rig"
bone body pivot=(0,0,0)
  box from=(-2,0,-2) to=(2,6,2) color=#9aa0ac
animation "idle" loop=true
  key body t=0.0 rot=(0,0,0)
'''

# a real document is longer than one page of source: padding comments ride
# the DSL verbatim, so the paging gate has something to page.
MODEL_LONG = MODEL_DOC.replace("v61_probe_rig", "v61_clean_rig") \
    + "\n" + "\n".join(f"# part note {i}: the padding that makes the source page"
                        for i in range(30))

BROKEN_DOC = '''model "v61_broken_rig"
bone body pivot=(0,0,0)
  boxx from=(-2,0,-2) to=(2,6,2) color=#9aa0ac
'''


def lift_fn(src, name):
    """Lift one standalone function out of a JS file for the pure
    tests (same depth-aware lifter the v55/v60 harnesses use)."""
    for probe in ("function " + name + "(", "window." + name + " = function"):
        if probe in src:
            i = src.index(probe)
            depth = 0
            j = src.index("{", i)
            k = j
            while k < len(src):
                if src[k] == "{":
                    depth += 1
                elif src[k] == "}":
                    depth -= 1
                    if depth == 0:
                        return src[i:k + 1]
                k += 1
    return ""


def read(p):
    return (ROOT / p).read_text("utf-8")


def main():
    idx = read("ui/index.html")
    bw = read("ui/js/69-batch-fix.js")
    sb = read("ui/js/70-selbatch.js")
    ec = read("ui/js/99-error-center.js")
    kit = read("ui/js/03-ui-kit.js")
    loop = read("ui/js/90-ai-loop.js")
    badge = read("ui/js/71-errors-badge.js")

    # ==============================================================
    print("\n=== A. BATCH FIX NEVER DEAD-ENDS ===")

    ok, note = node_check(ROOT / "ui/js/69-batch-fix.js")
    gate("A1 node --check 69-batch-fix.js", ok, note)
    ok, note = node_check(ROOT / "ui/js/70-selbatch.js")
    gate("A1 node --check 70-selbatch.js", ok, note)

    gate("A2 the dead-end string is gone ('Rescan the folder first')",
         "Rescan the folder first" not in bw, "")
    gate("A3 COPY says the true state and fixes itself",
         "STILL SCANNING" in bw and "NOTHING TO ASK" in bw
         and "NO PROMPT YET" in bw, "")
    gate("A4 the offline null is caught everywhere (bwOpen guard + 3 null branches)",
         "requireServer" in bw
         and bw.count("if (!r) {") >= 3
         and "the studio server is not answering" in bw, "")
    gate("A5 the rebuild keeps the selection's scope (projectIds ride bwBuild)",
         "projectIds: BW.selIds" in bw
         and re.search(r"isSel.*projectIds", bw, re.S) is not None, "")
    gate("A6 the unfiled round is honest (the flag rides every fix body)",
         bw.count("unfiled: true") >= 2
         and "THE UNFILED ASSETS" in bw, "")
    gate("A7 the selection scan has the seq guard + the null guard",
         "const seq = ++BW.seq" in sb and "if (!r) {" in sb, "")
    gate("A8 FIX THE ERRORS is never dead-gated again",
         "disabled: !broken.length" not in sb.split("FIX THE ERRORS")[0].split("selBatchOps(ids) {")[-1]
         if "selBatchOps(ids) {" in sb else False,
         "the scan decides")
    gate("A9 the workshop carries the relay",
         'id="bw-relay"' in bw and "/api/llm/run" in bw
         and "AI REPLIED" in bw, "")
    gate("A10 a selection round hides the folder UI it would wreck",
         "sel.disabled = true" in sb
         and "bw-chips-wrap" in sb, "")

    # ==============================================================
    print("\n=== B. A NOTE IS NOT AN ERROR (the severity split) ===")

    ok, note = node_check(ROOT / "ui/js/99-error-center.js")
    gate("B1 node --check 99-error-center.js", ok, note)
    gate("B2 the NOTES feed exists (button + view + filter)",
         'id="ec-kind-notes"' in ec and "view === 'notes'" in ec, "")
    gate("B3 warns never count as errors (badge + feed filters)",
         "e.tone !== 'warn'" in ec, "")
    gate("B4 the copy label says NOTE for advisories",
         "DESIGNBRIDGE NOTE" in ec and "ADVISORY" in ec, "")
    gate("B5 the no-auto-open law still stands + the view persists",
         "NO AUTO-OPEN" in ec and "view: ecState.view" in ec, "")
    gate("B6 the collapsed repeat is visible (xN chip + seen count)",
         "\\u00d7${nSeen}" in ec and "seen ${e.count} times" in ec, "")
    gate("B7 the pile-up is dead (toast collapse + stack cap + mute warns)",
         "ecToastSeen" in ec and "EC_TOAST_WINDOW" in ec
         and "children.length > 4" in kit
         and "(tone === 'err' || tone === 'warn')" in ec, "")
    gate("B8 the extension noise is filtered for good (anon src + rejections)",
         "_ecAnonSrcRE" in ec
         and re.search(r"unhandledrejection[\s\S]{0,900}_ecExtGlobalRE\.test\(msg\)",
                       ec) is not None, "")
    gate("B9 the feeds group by the surface they fired on",
         "g.src" in ec and "row(s)</div>" in ec, "")
    gate("B10 COPY ALL is a capped digest through the big-copy door",
         "detailCap: 1200" in ec and "error-digest" in ec
         and "const CAP = 25" in ec, "")
    gate("B11 FIX THESE + the honest unfiled door live in the error center",
         "data-ec-fixthese" in ec and "data-ec-unfiled" in ec
         and "selBatchFix(ids, ids)" in ec, "")
    gate("B12 the census carries the scenes rollup client-side",
         "ERRS.scenes" in badge, "")

    # ==============================================================
    print("\n=== C. LIVE: the batch-fix scan answers honestly ===")

    from studio.storage import StudioStorage
    from studio.prompts import fixbatch_prompt

    ws = Path(tempfile.mkdtemp(prefix="v61live_"))
    storage = StudioStorage(ws)
    # one BROKEN unfiled asset, one BROKEN foldered asset, one PASSING asset
    storage.intake_documents({"text": BROKEN_DOC.replace("v61_broken_rig", "v61_stray_broken"),
                              "mode": "assets", "dup": "replace"})
    storage.intake_documents({"text": BROKEN_DOC.replace("v61_broken_rig", "v61_armour_broken"),
                              "mode": "assets", "dup": "replace",
                              "folder": "village/armour"})
    storage.intake_documents({"text": MODEL_LONG,
                              "mode": "assets", "dup": "replace",
                              "folder": "village/armour"})
    boot = storage.get_bootstrap_state()
    ids = {boot["projects"][p]["name"]: p for p in boot["projects"]}

    r_all = fixbatch_prompt(storage, folder="")
    names_all = {b["name"] for b in r_all.get("broken", [])}
    gate("C1 the whole-library scan finds both broken assets",
         "v61_stray_broken" in names_all and "v61_armour_broken" in names_all,
         str(names_all))
    r_unf = fixbatch_prompt(storage, folder="", unfiled=True)
    names_unf = {b["name"] for b in r_unf.get("broken", [])}
    gate("C2 unfiled=true scopes the round to the UNFILED assets only",
         names_unf == {"v61_stray_broken"}, str(names_unf))
    r_sel = fixbatch_prompt(storage, project_ids=[ids["v61_clean_rig"]])
    gate("C3 a clean selection answers count 0 with an empty prompt (the UI paints the truth)",
         r_sel.get("count") == 0 and r_sel.get("prompt") == "", "")
    r_fix = fixbatch_prompt(storage, project_ids=[ids["v61_armour_broken"]])
    gate("C4 a broken selection compiles the repair prompt naming it",
         r_fix.get("count") == 1
         and "v61_armour_broken" in (r_fix.get("prompt") or ""), "")

    # the scene rollup: put the broken foldered asset in a scene
    storage.save_scene({"name": "boss_arena",
                        "items": [{"asset": ids["v61_armour_broken"],
                                   "pos": [0, 0, 0]}]})
    ov = storage.error_overview()
    scenes = ov.get("scenes") or []
    s_names = {s.get("scene") for s in scenes}
    gate("C5 the census folds the errors by scene (with the stray bucket)",
         "boss_arena" in s_names and "(not in any scene)" in s_names,
         str(scenes)[:160])

    # ==============================================================
    print("\n=== D. RETRIEVE EFFICIENTLY (the view ladder, live) ===")

    from studio.runbook import plan_runbook, runbook_prompt, RUNBOOK_OPS

    def plan(obj, apply=False):
        text = json.dumps(obj)
        return plan_runbook(storage, {"text": text}, text, apply=apply)

    r = plan({"format": "strata.plan.v2",
              "taskGroupId": "v61-grammar",
              "taskTitle": "the error-grammar acceptance",
              "steps": [
                  {"op": "inspect", "assets": ["v61_clean_rig"], "view": "names"},
                  {"op": "inspect", "assets": ["v61_clean_rig"], "view": "summary"},
                  {"op": "inspect", "assets": ["v61_clean_rig"], "view": "full",
                   "source_limit": 400},
              ]})
    steps = r.get("steps", [])
    g_ok = [s.get("ok") for s in steps] == [True, True, True]
    d_names = steps[0].get("data") if len(steps) == 3 else None
    d_sum = steps[1].get("data") if len(steps) == 3 else None
    d_full = steps[2].get("data") if len(steps) == 3 else None
    gate("D1 inspect view:names answers a bare name array",
         g_ok and isinstance(d_names, list) and d_names == ["v61_clean_rig"],
         json.dumps(d_names)[:120])
    gate("D2 inspect view:summary keeps the facts and drops the long lists",
         isinstance(d_sum, list) and isinstance(d_sum[0], dict)
         and d_sum[0].get("asset") == "v61_clean_rig"
         and "slots" not in d_sum[0] and "clips" not in d_sum[0]
         and d_sum[0].get("bounds"), str(d_sum)[:140])
    gate("D3 inspect view:full pages the source (sourceNext rides the row)",
         isinstance(d_full, list) and d_full[0].get("source")
         and d_full[0].get("sourceChars", 0) > 400
         and d_full[0].get("sourceNext") == 400,
         str({k: d_full[0].get(k) for k in ("sourceChars", "sourceNext")})
         if d_full else "no row")
    r = plan({"format": "strata.plan.v2", "taskGroupId": "v61-grammar",
              "steps": [{"op": "query", "what": "assets", "view": "names",
                         "limit": 2}]})
    qd = (r.get("steps") or [{}])[0].get("data") or {}
    gate("D4 query view:names pages the bare name list (next carries the view)",
         isinstance(qd.get("assets"), list)
         and all(isinstance(x, str) for x in qd["assets"])
         and (qd.get("next") or {}).get("view") == "names",
         str(qd.get("assets"))[:120])
    r = plan({"format": "strata.plan.v2", "taskGroupId": "v61-grammar",
              "steps": [{"op": "errors", "limit": 5}]})
    ed = (r.get("steps") or [{}])[0].get("data") or {}
    gate("D5 the errors op carries the scenes rollup",
         any(s.get("scene") == "boss_arena" for s in (ed.get("scenes") or [])),
         str(ed.get("scenes"))[:140])

    prompt_text = runbook_prompt(storage)
    gate("D6 the plan prompt teaches RETRIEVE EFFICIENTLY",
         "RETRIEVE EFFICIENTLY" in prompt_text
         and 'view":"names"' in prompt_text
         and "max_chars" in prompt_text, "")
    gate("D7 the plan prompt names the operator's references contract",
         "OPERATOR'S REFERENCES" in prompt_text
         and '"op":"references"' in prompt_text, "")

    # the compact helper, lifted and driven under node
    lifted = lift_fn(kit, "compactAiText")
    ok = bool(lifted)
    if ok:
        probe_js = tempfile.NamedTemporaryFile("w", suffix=".js", delete=False)
        probe_js.write("const state = { settings: {} };\n" + lifted + """
const probe = "L" + "O".repeat(60000) + "NG";
const res = compactAiText("the report", probe, 12000);
console.log(JSON.stringify({
  compacted: res.compacted,
  marker: res.text.includes("[DIGEST]"),
  len: res.text.length,
  short: compactAiText("s", "tiny", 12000).compacted === false,
}));
""")
        probe_js.close()
        r8 = subprocess.run(["node", probe_js.name],
                            capture_output=True, text=True)
        os.unlink(probe_js.name)
        try:
            out8 = json.loads(r8.stdout.strip().splitlines()[-1])
            ok = (out8.get("compacted") is True and out8.get("marker")
                  and out8.get("len", 99999) < 15000
                  and out8.get("short") is True)
        except Exception:
            ok = False
    gate("D8 compactAiText cuts head + named elision + tail (prompts never ride it)",
         ok, "" if ok else "the node probe failed")
    gate("D9 the compact settings exist + ride the save",
         "aiCompactOn" in kit and "aiCompactMax" in kit
         and "aiCompactOn" in read("ui/js/17-wiring.js")
         and "set-ai-compact-on" in idx, "")
    gate("D10 the report-shaped copies are compactible; prompts are not",
         kit.count("compactible: true") >= 0
         and "compactible: !wantFull" in read("ui/js/91-sessions.js")
         and "compactible: true" in read("ui/js/48-plan-runner.js")
         and read("ui/js/91-sessions.js").count("sess-copy-context-full") >= 2, "")

    # the session handoff: DIGEST by default, FULL on demand
    from studio.sessionloop import session_context_prompt, digest_report
    report = {"format": "strata.report.v2", "round": 1,
              "steps": [{"op": "query", "ok": True,
                         "detail": "3 of 3 asset(s)",
                         "data": [{"name": f"asset_{i}"} for i in range(300)]}]}
    dig = digest_report(report)
    gate("D11 digest_report keeps every step, compresses the read data to counts",
         dig.get("digest") is True
         and dig["steps"][0]["op"] == "query"
         and dig["steps"][0]["dataDigest"].get("rows") == 300
         and "dataOmitted" in dig["steps"][0]
         and len(json.dumps(dig)) < len(json.dumps(report)) * 0.2,
         f"full={len(json.dumps(report))} digest={len(json.dumps(dig))}")

    # a real session round: store one, then ask for both handoffs
    sid = "v61-grammar-session"
    storage.session_create(sid, "the error-grammar acceptance")
    r1 = storage.session_round_start(sid, "{}", "the acceptance round")
    storage.session_round_finish(sid, r1["number"], report=report,
                                 counts={"done": 1, "failed": 0})
    h_digest = session_context_prompt(storage, sid, "2026.12.23-9", full=False)
    h_full = session_context_prompt(storage, sid, "2026.12.23-9", full=True)
    ok = h_digest.get("ok") and h_full.get("ok")
    gate("D12 the session handoff: DIGEST default, FULL on demand, door named",
         ok and h_digest["prompt"].find("(digest") >= 0
         and h_full["prompt"].find("(complete, verbatim)") >= 0
         and len(h_digest["prompt"]) < len(h_full["prompt"])
         and '"op":"report"' in h_digest["prompt"],
         f"digest={len(h_digest['prompt'])} full={len(h_full['prompt'])}")

    # the context package: compact by default, full on demand
    from studio.context import build_context_package, render_references
    pkg_c = build_context_package(storage, {"stage": "entry"})
    pkg_f = build_context_package(storage, {"stage": "entry", "compact": False})
    gate("D13 the context package is compact by default (one line per op)",
         all("fields" not in o for o in pkg_c.get("availableOperations", []))
         and pkg_c.get("availableOperationsNote")
         and any("fields" in o for o in pkg_f.get("availableOperations", [])),
         "")

    # ==============================================================
    print("\n=== E. REFERENCES - the operator picks what the AI sees ===")

    refs = render_references(storage, [
        {"kind": "asset", "name": "v61_clean_rig", "depth": "name"},
        {"kind": "asset", "name": "v61_clean_rig", "depth": "card"},
        {"kind": "asset", "name": "v61_clean_rig", "depth": "full"},
        {"kind": "folder", "name": "village/armour", "depth": "name"},
        {"kind": "scene", "name": "boss_arena", "depth": "card"},
        {"kind": "asset", "name": "no_such_thing", "depth": "card"},
    ])
    items = {i["depth"] + "|" + i["kind"]: i for i in refs.get("items", [])}
    gate("E1 render_references answers every depth honestly",
         refs.get("ok")
         and items.get("name|asset", {}).get("track") is not None
         and items.get("card|asset", {}).get("head")
         and "source" in items.get("full|asset", {})
         and items.get("name|folder", {}).get("assets"),
         str(refs.get("missing"))[:80])
    gate("E2 a typo is reported in missing[], never silently dropped",
         "no_such_thing" in (refs.get("missing") or []), "")
    gate("E3 the scene reference resolves (placements + member names)",
         items.get("card|scene", {}).get("placements") == 1
         and "v61_armour_broken" in (items.get("card|scene", {}).get("assets") or []),
         str(items.get("card|scene"))[:140])
    pkg_r = build_context_package(storage, {"stage": "task",
                                            "references": [
                                                {"kind": "asset",
                                                 "name": "v61_clean_rig",
                                                 "depth": "card"}]})
    gate("E4 the references ride the context package as their own section",
         (pkg_r.get("references") or {}).get("ok")
         and len((pkg_r["references"] or {}).get("items") or []) == 1,
         "")
    r = plan({"format": "strata.plan.v2", "taskGroupId": "v61-grammar",
              "steps": [{"op": "references",
                         "refs": [{"kind": "asset", "name": "v61_clean_rig",
                                   "depth": "name"}]}]})
    rd = (r.get("steps") or [{}])[0]
    gate("E5 {\"op\":\"references\"} re-reads the picks mid-plan",
         rd.get("ok") and "reference(s) rendered" in rd.get("detail", ""),
         str(rd.get("detail"))[:100])
    gate("E6 the AI LOOP picker exists (kind + name + per-item depth + chips)",
         'id="ail-ref-kind"' in loop and 'id="ail-ref-name"' in loop
         and 'id="ail-ref-depth"' in loop and "AI_LOOP_REFS" in loop
         and loop.count('value="name"') >= 1 and 'value="full"' in loop, "")
    gate("E7 the picker feeds the payload",
         "payload.references = refs.slice()" in loop, "")
    gate("E8 the registry teaches the references op",
         "references" in RUNBOOK_OPS
         and RUNBOOK_OPS["references"].get("read") is True, "")

    # ==============================================================
    print("\n=== F. THE LIVE DOORS (boot the real server) ===")

    from studio.http_api import BUILD_ID
    port = 8781 + (os.getpid() % 40)
    proc = subprocess.Popen(
        [sys.executable, str(ROOT / "studio_server.py"),
         "--port", str(port), "--workspace", str(ws)],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        base = f"http://127.0.0.1:{port}"
        up = False
        for _ in range(80):
            try:
                with urllib.request.urlopen(base + "/api/health", timeout=2) as h:
                    up = json.loads(h.read().decode()).get("build") == BUILD_ID
                    break
            except Exception:
                time.sleep(0.25)
        gate(f"F1 the server boots on build {BUILD_ID}", up)

        with urllib.request.urlopen(base + "/api/errors", timeout=15) as h:
            errs = json.loads(h.read().decode())
        gate("F2 /api/errors carries the scenes rollup",
             any(s.get("scene") == "boss_arena"
                 for s in (errs.get("scenes") or [])),
             str(errs.get("scenes"))[:120])

        req = urllib.request.Request(
            base + "/api/prompt/fixbatch",
            data=json.dumps({"unfiled": True}).encode(),
            headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=20) as h:
            live_unf = json.loads(h.read().decode())
        gate("F3 POST /api/prompt/fixbatch {unfiled:true} over HTTP",
             {b["name"] for b in live_unf.get("broken", [])} == {"v61_stray_broken"},
             "")

        req = urllib.request.Request(
            base + "/api/context",
            data=json.dumps({"stage": "entry",
                             "references": [{"kind": "asset",
                                             "name": "v61_clean_rig",
                                             "depth": "name"}]}).encode(),
            headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=20) as h:
            live_pkg = json.loads(h.read().decode())
        lp = (live_pkg.get("context") or {})
        gate("F4 POST /api/context rides references + compact over HTTP",
             lp.get("studio", {}).get("compact") is True
             and (lp.get("references") or {}).get("ok")
             and "fields" not in lp["availableOperations"][0], "")

        req = urllib.request.Request(
            base + "/api/sessions",
            data=json.dumps({"action": "context_prompt",
                             "sessionId": sid}).encode(),
            headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=20) as h:
            live_digest = json.loads(h.read().decode())
        req = urllib.request.Request(
            base + "/api/sessions",
            data=json.dumps({"action": "context_prompt",
                             "sessionId": sid, "full": True}).encode(),
            headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=20) as h:
            live_full = json.loads(h.read().decode())
        gate("F5 the session handoff honours full= over HTTP (digest default)",
             live_digest.get("ok") and live_full.get("ok")
             and len(live_digest["prompt"]) < len(live_full["prompt"])
             and "(digest" in live_digest["prompt"]
             and "(complete, verbatim)" in live_full["prompt"],
             f"digest={len(live_digest['prompt'])} full={len(live_full['prompt'])}")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
        shutil.rmtree(ws, ignore_errors=True)

    # ==============================================================
    print("\n=== G. THE BUILD TRIPLE + THE DOCS ===")

    # (2026.12.25-10) the build triple advances with the shipped build:
    # this round ships 2026.12.25-10; the 23-9 stamps are history.
    gate("G1 BUILD_ID is the shipped build and the only assignment",
         read("studio/http_api.py").count('BUILD_ID = "2026.12.25-10"') == 1
         and "2026.12.23-9" not in read("studio/http_api.py").split("\n")[
             read("studio/http_api.py").split("\n").index(
                 'BUILD_ID = "2026.12.25-10"')].strip(), "")
    gate("G2 the UI stamp + cache busts are all the shipped build",
         "window.DB_BUILD = '2026.12.25-10'" in idx
         and "2026.12.23-9" not in idx, "")
    ch = read("CHANGELOG.md")
    m = re.search(r"^## (20\d\d\.\d\d\.\d\d-\d+)", ch, re.M)
    gate("G3 the CHANGELOG's newest round is this build",
         m and m.group(1) == "2026.12.25-10", str(m and m.group(1)))
    setup = read("MCP_SETUP.md")
    gate("G4 MCP_SETUP.md carries no stale stamps",
         "2026.12.23-7" not in setup and "2026.12.23-8" not in setup, "")
    allv = read("checks/verify_all.py")
    gate("G5 verify_all runs the v61 rider",
         "verify_v61" in allv, "")

    print()
    print(f"verify_v61: {len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED:", FAIL)
        print("THE ERROR-GRAMMAR ROUND IS NOT SHIPPED")
        return 1
    print("THE ERROR-GRAMMAR ROUND VERIFIED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
