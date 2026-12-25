#!/usr/bin/env python3
"""verify_v59_human_centric - 2026.12.23-7, THE HUMAN-CENTRIC ROUND.

The operator's words, verbatim:

  "REFINE THE SYSTEM IN THE MOST HUMAN-CENTRIC WAY POSSIBLE
   TO MAKE IT THE MOST UNDERSTANDABLE PROPER UI SYSTEM
   FOR THE HUMANS"        six workstreams, one round:

  "the current state of   the MODE PURPOSE STRIP + the empty-state
   the canvas mode is     cards: every surface says what it is for
   unclear ... MAKE IT    and the first move; the erase-drag promise
   ALIVE AGAIN"           is real; Enter applies in the number fields.

  "MAKE SURE THAT THE     asset_meta is FIRST-CLASS: it rides the
   SEQUENTIAL ANIMATION   bootstrap, manifest.json, repo.zip and the
   FEATURE ... SAVED      disk-sync; the copy keeps it; the save
   PROPERLY ... PART OF   refreshes the manifest the moment it lands;
   THE MODEL THING"       and the sequences are VISIBLE (chips, the
                          identity card, the SETUP header, the apply
                          repaint).

  "make one prompt that   the SEQUENCES manual joins the packer and
   gives a new AI all the  THE COMPLETE PROMPT ticks every grammar +
   context about ALL of    every action in one click ('*').
   the syntaxes ... also
   the common actions"

  "make sure that the API the setup prompt (one text, one source:
   and the MCP IS         /api/setup_prompt + AI_SETUP_PROMPT.md + a
   WORKING PROPERLY and   Settings copy card), the MCP path verified
   there's a prompt that  LIVE over stdio, and the swarm's backend
   I CAN USE TO TELL MY   finds fixed (delete-twice trash collision,
   AI SET IT UP"          the assets door's empty updated column).

  "make sure that the     the WHAT CHANGED card in AUTOMATE: the
   NEW CHANGES is shown   round's own changes, scannable + copyable.
   from the automation"

Offline (temp workspaces, the real modules, the only socket the studio
server it boots itself), self-contained, exits non-zero on any failure.
"""

import io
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
import zipfile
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


MODEL_DOC = '''model "v59_persist_rig"
bone body pivot=(0,0,0)
  box from=(-2,0,-2) to=(2,6,2) color=#9aa0ac
animation "idle" loop=true
  key body t=0.0 rot=(0,0,0)
animation "attack" loop=false
  key body t=0.0 rot=(0,0,0)
  key body t=0.2 rot=(30,0,0)
'''

COMBO_DOC = {"format": "strata.animcombo.v1",
             "combos": [
                 {"name": "jump_land", "label": "Jump - Fall - Land",
                  "loop": False,
                  "steps": [{"clip": "idle", "speed": 1.0},
                            {"clip": "attack", "speed": 0.55, "hold": 0.1}]},
                 {"name": "spin_loop", "label": "Idle Spin", "loop": True,
                  "steps": [{"clip": "idle", "speed": 0.8, "delay": 0.2}]}]}

BLOCK_PLAN = {"format": "strata.blockplan.v1", "forms": ["box"],
              "materials": [{"alias": "shell", "texture": "",
                             "color": "#9aa0ac", "light": 4}]}


def main():
    from studio.storage import StudioStorage

    ws = Path(tempfile.mkdtemp(prefix="v59hum_"))
    st = StudioStorage(ws)

    # ==============================================================
    print("=== A. THE MODEL KEEPS ITS MOVES (asset_meta is first-class) ===")

    rec = st.intake_documents({"text": MODEL_DOC, "mode": "assets",
                               "dup": "replace"})
    boot0 = st.get_bootstrap_state()
    pid = next((k for k, v in boot0["projects"].items()
                if v["name"] == "v59_persist_rig"), "")
    gate("A1 the rig exists and compiled (with real clips)",
         bool(pid) and boot0["projects"][pid]["commits"][0]["status"] == "PASS",
         f"pid={pid!r}")

    app = st.anim_combos_apply({"projectId": pid,
                                "combos": COMBO_DOC["combos"]})
    st.set_meta(pid, "block_plan", BLOCK_PLAN)
    gate("A2 the sequences landed through the real door",
         bool(app.get("ok")), json.dumps(app)[:160])

    slim = st.get_bootstrap_state()["projects"].get(pid) or {}
    gate("A3 slim carries metaCounts.anim_combos == 2 and NO values",
         slim.get("metaCounts", {}).get("anim_combos") == 2
         and "meta" not in slim,
         f"metaCounts={slim.get('metaCounts')}")
    full = st.get_bootstrap_state(full_ids=[pid])["projects"].get(pid) or {}
    gate("A4 full carries meta.anim_combos (the two named sequences)",
         [c.get("name") for c in (full.get("meta", {}).get("anim_combos") or [])]
         == ["jump_land", "spin_loop"],
         f"names={[c.get('name') for c in (full.get('meta', {}).get('anim_combos') or [])]}")

    man = json.loads((st.projects_dir / pid / "manifest.json").read_text("utf-8"))
    gate("A5 the on-disk manifest carries the meta (set_meta refreshed it "
         "the moment it saved - no other mutation was run)",
         isinstance(man.get("meta", {}).get("anim_combos"), list)
         and len(man["meta"]["anim_combos"]) == 2
         and man.get("metaCounts", {}).get("anim_combos") == 2,
         f"manifest keys={sorted(man)}")

    data, _, _ = st.build_repo_zip(pid)
    zf = zipfile.ZipFile(io.BytesIO(data))
    names = zf.namelist()
    gate("A6 repo.zip carries <asset>/asset_meta.json with the sequences",
         f"{pid}/asset_meta.json" in names
         and len(json.loads(zf.read(f"{pid}/asset_meta.json"))
                 .get("anim_combos", [])) == 2,
         f"entries={[n for n in names if 'meta' in n]}")

    # the copy keeps its moves
    dup = st.duplicate_project(pid)
    new_pid = dup.get("newId") or ""
    gate("A7 a duplicated rig keeps its sequences",
         bool(new_pid)
         and [c.get("name") for c in st.get_meta(new_pid, "anim_combos")]
         == ["jump_land", "spin_loop"],
         f"new_pid={new_pid!r}")

    # disk -> DB: a lost database brings the sequences back, never
    # overwrites, and a second run is a no-op
    db_file = ws / "studio.db"
    db_file.unlink()
    st2 = StudioStorage(ws)
    got = st2.get_meta(pid, "anim_combos")
    gate("A8 a wiped DB rebuilds from disk WITH the sequences",
         [c.get("name") for c in got] == ["jump_land", "spin_loop"],
         f"names={[c.get('name') for c in got]}")
    st2.set_meta(pid, "block_plan", {"format": "strata.blockplan.v1",
                                     "forms": ["slab"], "materials": []})
    n_before = (st2.get_meta(pid, "block_plan") or {}).get("forms")
    st3 = StudioStorage(ws)
    n_after = (st3.get_meta(pid, "block_plan") or {}).get("forms")
    gate("A9 sync never overwrites a key the DB already has",
         n_before == ["slab"] and n_after == ["slab"],
         f"before={n_before} after={n_after}")

    # ==============================================================
    print("\n=== B. THE SEQUENCES ARE VISIBLE (part of the model thing) ===")

    ok, note = node_check(ROOT / "ui/js/121-seq-badges.js")
    gate("B1 121-seq-badges.js parses", ok, note)
    idx = (ROOT / "ui/index.html").read_text("utf-8")
    r15 = (ROOT / "ui/js/15-render.js").read_text("utf-8")
    id66 = (ROOT / "ui/js/66-identity-card.js").read_text("utf-8")
    setup36 = (ROOT / "ui/js/36-setup-groups.js").read_text("utf-8")
    combos111 = (ROOT / "ui/js/111-anim-combos.js").read_text("utf-8")
    gate("B2 index.html wires 121 into the chain",
         "ui/js/121-seq-badges.js?v=" in idx, "")
    gate("B3 the library rows + grid cards call seqBadgeFor (guarded)",
         r15.count("seqBadgeFor") >= 2
         and "typeof seqBadgeFor === 'function'" in r15,
         f"call sites={r15.count('seqBadgeFor')}")
    gate("B4 the identity card has the ANIMATION SEQUENCES section "
         "(real data door + PLAY)",
         "ANIMATION SEQUENCES" in id66 and "animcombo/get" in id66,
         "")
    gate("B5 the SETUP header states the count; every apply repaints it",
         "SEQUENCES" in setup36 and "seqAfterApply" in combos111
         and "metaCounts" in combos111, "")
    for f in ("ui/js/15-render.js", "ui/js/66-identity-card.js",
              "ui/js/36-setup-groups.js", "ui/js/111-anim-combos.js"):
        ok, note = node_check(ROOT / f)
        gate(f"B6 node --check {f}", ok, note)

    # ==============================================================
    print("\n=== C. THE SURFACES SAY WHAT THEY'RE FOR (canvas alive) ===")

    ok, note = node_check(ROOT / "ui/js/119-mode-purpose.js")
    gate("C1 119-mode-purpose.js parses + is wired", ok
         and "ui/js/119-mode-purpose.js?v=" in idx, note)
    mp = (ROOT / "ui/js/119-mode-purpose.js").read_text("utf-8")
    gate("C2 all four purposes are spelled out",
         all(s in mp for s in ("AUTHOR ONE ASSET", "RUN THE AI ROUND TRIP",
                              "SEVERAL ASSETS, ONE STAGE", "THE BLOCK CANVAS")),
         "")
    w63 = (ROOT / "ui/js/63-world-builder.js").read_text("utf-8")
    s50 = (ROOT / "ui/js/50-scene-mode.js").read_text("utf-8")
    gate("C3 the world empty-canvas card exists and paints through "
         "paintWorldPanel",
         "world-empty-card" in w63 and "worldPaintEmptyCard" in w63
         and w63.index("worldPaintEmptyCard()") < w63.index("function paintWorldPanel"),
         "")
    gate("C4 the scene empty card says its purpose",
         "SEVERAL ASSETS, ONE STAGE" in s50, "")
    gate("C5 the ERASE drag-rect is armed (the promise is real)",
         "worldTool === 'erase'" in w63
         and re.search(r"worldTool === 'erase'\s*\?\s*worldTarget\.cell",
                       w63) is not None
         and "worldEraseRect" in w63, "")
    gate("C6 the form labels lost their no-op underscores; the canvas hint "
         "follows resizes; Enter applies in both panels",
         "replace(/_/g, ' ')" in w63
         and "world-canvas-hint" in w63
         and "world-resize')?.click()" in w63
         and "scene-arena-set')?.click()" in s50, "")
    gate("C7 the mode painter calls the purpose strip on every switch",
         "_paintModePurpose" in s50, "")
    for f in ("ui/js/63-world-builder.js", "ui/js/50-scene-mode.js"):
        ok, note = node_check(ROOT / f)
        gate(f"C8 node --check {f}", ok, note)

    # ==============================================================
    print("\n=== D. THE COMPLETE PROMPT (one prompt, everything) ===")

    from studio.prompt_manuals import (ALL_MANUAL_IDS, MANUALS,
                                        build_manual_prompt, manual_text,
                                        manuals_list)
    gate("D1 the SEQUENCES manual is registered under MOTION & LOOK",
         "combos" in ALL_MANUAL_IDS
         and any(m["id"] == "combos" and m["group"] == "MOTION & LOOK"
                 for m in MANUALS), f"{len(MANUALS)} manuals")
    txt = manual_text("combos")
    gate("D2 it teaches the real format (v1 JSON, speeds, the judging rule)",
         "strata.animcombo.v1" in txt and '"steps"' in txt
         and "0.25-2" in txt and "ITS OWN compiled clips" in txt, "")
    everything = build_manual_prompt(["*"])
    ids = [s["id"] for s in everything["sections"]]
    gate("D3 the '*' preset packs EVERY manual in registry order",
         everything.get("ok") and ids == ALL_MANUAL_IDS,
         f"{len(ids)} sections")
    gate("D4 the complete prompt is honest about its size",
         everything["chars"] > 100000
         and "SEQUENCES (ANIMATION COMBOS)" in everything["prompt"]
         and "MOVING, CUT & COPY" in everything["prompt"],
         f"chars={everything['chars']} tokens~{everything['tokens']}")
    p98 = (ROOT / "ui/js/98-prompt-panel.js").read_text("utf-8")
    gate("D5 the packer UI has the one-click row (tick everything + clear)",
         "THE COMPLETE PROMPT" in p98
         and ("CLEAR THE TICKS" in p98 or "CLEAR" in p98), "")
    ok, note = node_check(ROOT / "ui/js/98-prompt-panel.js")
    gate("D6 node --check 98-prompt-panel.js", ok, note)

    # ==============================================================
    print("\n=== E. THE ONE SETUP PROMPT + THE MCP, LIVE ===")

    from studio.http_api import BUILD_ID
    from studio.mcp import build_setup_prompt
    api = (ROOT / "studio/http_api.py").read_text("utf-8")
    gate("E1 the /api/setup_prompt door exists in the API",
         "/api/setup_prompt" in api, "")
    prompt = build_setup_prompt("http://127.0.0.1:8765")
    gate("E2 the setup prompt is the real thing (MCP block + HTTP doors + "
         "the build + the honesty rules)",
         len(prompt) > 4000 and "mcpServers" in prompt
         and "/api/runbook/preview" in prompt
         and BUILD_ID in prompt and "HONESTY RULES" in prompt,
         f"chars={len(prompt)}")
    file_prompt = (ROOT / "AI_SETUP_PROMPT.md").read_text("utf-8")
    gate("E3 AI_SETUP_PROMPT.md is the generated file (no drift)",
         prompt in file_prompt or file_prompt.strip().endswith(prompt.strip()),
         f"file_chars={len(file_prompt)}")

    # (2026.12.25-10, FIX) THE SETUP-PROMPT DRIFT CHECK IS PORT-STABLE
    # NOW. E3 compares the file against the prompt built for THIS spawn,
    # and the spawn used to sit on a random port (8761 + pid%40) - the
    # file is saved from whatever server the operator generated it on
    # (the documented default, 8765), so the check only passed when the
    # two ports collided by luck. The spawn now uses the documented
    # default port; the file regenerated from a :8765 server passes
    # every time, on any machine.
    port = 8765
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
        gate(f"E4 the server boots on build {BUILD_ID}", up)

        with urllib.request.urlopen(base + "/api/setup_prompt", timeout=10) as h:
            sp = json.loads(h.read().decode())
        gate("E5 /api/setup_prompt answers ok with the build + the text",
             sp.get("ok") and sp.get("build") == BUILD_ID
             and len(sp.get("prompt") or "") > 4000,
             f"chars={sp.get('chars')}")

        # the MCP path, over stdio like a real client
        mcp = subprocess.Popen(
            [sys.executable, str(ROOT / "mcp_server.py"),
             "--studio", base],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, bufsize=1)

        def rpc(method, params=None):
            msg = {"jsonrpc": "2.0", "method": method}
            if params is not None:
                msg["params"] = params
            mcp.stdin.write(json.dumps(msg) + "\n")
            mcp.stdin.flush()
            line = mcp.stdout.readline()
            return json.loads(line) if line.strip() else {}

        init = rpc("initialize", {"protocolVersion": "2024-11-05",
                                  "capabilities": {},
                                  "clientInfo": {"name": "v59", "version": "0"}})
        mcp.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
        mcp.stdin.flush()
        tools = rpc("tools/list")
        names = [t.get("name") for t in (tools.get("result") or {}).get("tools") or []]
        gate("E6 MCP initialize + tools/list answer", bool(init.get("result"))
             and len(names) >= 20, f"{len(names)} tools")
        health = rpc("tools/call", {"name": "health", "arguments": {}})
        blob = json.dumps(health)
        gate("E7 the health tool names the live build", BUILD_ID in blob, "")
        tex = rpc("tools/call", {"name": "list_textures", "arguments": {}})
        mcp_src = (ROOT / "studio/mcp.py").read_text("utf-8")
        gate("E8 the dead tool is alive (list_textures reads the real "
             "textures door, answers as a result, not an error)",
             "result" in tex and "error" not in tex
             and "what=textures" in mcp_src,
             json.dumps(tex)[:160])
        mcp.stdin.close()
        mcp.wait(timeout=10)
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()

    # ==============================================================
    print("\n=== F. WHAT CHANGED (the automation shows its own work) ===")

    p51 = (ROOT / "ui/js/51-automate-panel.js").read_text("utf-8")
    l48b = (ROOT / "ui/js/48b-plan-ledger.js").read_text("utf-8")
    gate("F1 the WHAT CHANGED card + the copy button exist",
         "WHAT CHANGED" in p51 and "COPY THE CHANGES" in p51
         and "summarizeRoundChanges" in p51
         and "buildWhatChangedCopyText" in p51, "")
    gate("F2 the honest paths exist (no changes / malformed report)",
         "changed no assets" in p51 and "report unavailable" in p51, "")
    gate("F3 the rail round headers carry the guarded changes chip",
         "wcRailChangesChip" in p51 and "wcRailChangesChip" in l48b, "")
    for f in ("ui/js/51-automate-panel.js", "ui/js/48b-plan-ledger.js"):
        ok, note = node_check(ROOT / f)
        gate(f"F4 node --check {f}", ok, note)

    # ==============================================================
    print("\n=== G. HOUSEKEEPING THE SWARM SURFACED ===")

    ws_g = Path(tempfile.mkdtemp(prefix="v59del_"))
    stg = StudioStorage(ws_g)
    rec1 = stg.intake_documents({"text": MODEL_DOC.replace("v59_persist_rig",
                                                           "v59_delete_twice"),
                                 "mode": "assets", "dup": "replace"})
    bootg = stg.get_bootstrap_state()
    pidg = next((k for k, v in bootg["projects"].items()
                 if v["name"] == "v59_delete_twice"), "")
    stg.delete_project_journaled(pidg)
    err = None
    try:
        rec2 = stg.intake_documents({"text": MODEL_DOC.replace("v59_persist_rig",
                                                               "v59_delete_twice"),
                                     "mode": "assets", "dup": "replace"})
        bootg2 = stg.get_bootstrap_state()
        pidg2 = next((k for k, v in bootg2["projects"].items()
                      if v["name"] == "v59_delete_twice"), "")
        stg.delete_project_journaled(pidg2)
    except Exception as exc:
        err = str(exc)
    gate("G1 delete the same-named asset twice: no 400, no orphan",
         err is None, err or "")
    stg2 = StudioStorage(ws_g)
    names_g = [p["name"] for p in stg2.get_bootstrap_state()["projects"].values()]
    gate("G2 a fresh boot imports no ghost of the deleted asset",
         "v59_delete_twice" not in names_g, f"library={names_g}")

    qry = (ROOT / "studio/http_api.py").read_text("utf-8")
    gate("G3 the assets door reads the real updatedAt stamp",
         'p.get("updatedAt") or p.get("updated")' in qry, "")
    for f in ("studio/storage/base.py", "studio/storage/compile.py",
              "studio/storage/exports.py", "studio/storage/backup.py",
              "studio/storage/projects.py", "studio/storage/meta.py",
              "studio/storage/clipboard.py", "studio/http_api.py",
              "studio/prompt_manuals.py", "studio/mcp.py"):
        r = subprocess.run([sys.executable, "-m", "py_compile", str(ROOT / f)],
                           capture_output=True, text=True)
        gate(f"G4 py_compile {f}", r.returncode == 0,
             (r.stderr or "")[:160])

    r = subprocess.run([sys.executable, str(ROOT / "tools/build_selfcheck_bundle.py"),
                        "--check"], capture_output=True, text=True)
    gate("G5 the self-check bundle is in sync (drift gate clean)",
         r.returncode == 0, (r.stdout + r.stderr).strip()[-200:])

    # ==============================================================
    print("\n=== H. THE STAMP (one answer everywhere) ===")
    gate(f"H1 the server stamps {BUILD_ID} and so does the UI",
         f"window.DB_BUILD = '{BUILD_ID}'" in idx
         and api.count(f'BUILD_ID = "{BUILD_ID}"') == 1, "")
    chlog_m = re.search(r"^## (\d{4}\.\d{2}\.\d{2}-\d+) ",
                        (ROOT / "CHANGELOG.md").read_text("utf-8"), re.M)
    gate("H2 the newest CHANGELOG round IS the stamped build",
         bool(chlog_m) and chlog_m.group(1) == BUILD_ID,
         f"changelog={chlog_m.group(1) if chlog_m else '-'} vs {BUILD_ID}")

    shutil.rmtree(ws, ignore_errors=True)
    shutil.rmtree(ws_g, ignore_errors=True)

    print(f"\nverify_v59: {len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED:", FAIL)
        sys.exit(1)
    print("THE HUMAN-CENTRIC ROUND VERIFIED")


if __name__ == "__main__":
    main()
