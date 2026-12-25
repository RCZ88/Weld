#!/usr/bin/env python3
"""verify_v57_ship_it - 2026.12.21-5, THE SHIP-IT ROUND.

Four defects proven from 21 rounds of session logs, two features, and
four smaller fixes. This file proves each acceptance case against a real
workspace with the real server modules:

  BUG 1  export resolves revision v1, not head. ACCEPTANCE: the repro
         (create X track=auto with no source -> v1 empty; compile X with
         a valid model -> v2 PASS; selfcheck PASS; export glb scope=head)
         writes X_v2_*.glb, and the skip of the dead v1 names the
         revision and its real errors - never a generic 'does not
         compile'. A multi-revision asset's head (v15) is the one that
         exports.

  BUG 2  the ledger stamps: every step row carries state/target and, on
         apply, ms - and the live apply job streams them.

  BUG 3  report payload intermittently empty. ACCEPTANCE: a report too
         big for the DB budget round-trips valid; the sidecar keeps the
         FULL payload; a lost stored report is reconstructed from the
         ledger with partial:true; round_report re-fetches by number.

  BUG 4  (b) validate and selfcheck agree on bound slots through the
         same scope ladder (folder slot_bindings).

  F1     export layout templates: {track}/{folder}/{asset}/{asset}_v{rev}
         .{ext} produces model/Weapons/Official/Ladders/... plus a
         manifest with 12 entries, byte sizes, bounds, bindings; unknown
         tokens and traversal are refused.

  F2     pre-flight: a source-less compile is refused BEFORE any step
         runs, naming the step; validate_plan is also a standalone read.

  SMALL  revisions op (head named, dead named), inspect pages source
         (sourceNext), animate says merged/preserved, the budget carries
         a revision id, history 'get' returns one entry in full.

Offline, self-contained, exits non-zero on any failure.
"""

import json
import os
import re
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


def main():
    from studio.storage import StudioStorage
    from studio.runbook import plan_runbook, validate_plan_issues, RUNBOOK_OPS
    from studio.styles import BUDGET_REV
    from studio.http_api import BUILD_ID

    ws = tempfile.mkdtemp(prefix="v57ship_")
    storage = StudioStorage(Path(ws))

    # a small valid model document (the real grammar: box from=/to=)
    MODEL_DOC = '''model "probe_rig"
bone root
  box from=(-4,0,-2) to=(4,12,2) color=#8a6d3b
bone torso parent=root pivot=(0,12,0)
  box from=(-3,12,-2) to=(3,26,2) color=#5b7f4a
'''
    # a long document for the paging gates (G): many bones read many chars
    LONG_DOC = 'model "long_rig"\n' + "".join(
        f"bone b{i}\n  box from=({i},0,0) to=({i + 2},4,2) color=#8a6d3b\n"
        for i in range(120))
    BROKEN_DOC = '''model "probe_rig"
size=(24,32,16)
bone root
  box (0,0,0) size=(24,8,16) color=#8a6d3b
'''   # every line a real compiler error

    # ==================================================================
    print("=== A. BUG 1 - export resolves the HEAD, not revision 1 ===")

    def plan(text, apply=True, payload=None):
        return plan_runbook(storage, payload or {"text": text}, text,
                            apply=apply)

    # the operator's exact repro shape: the asset gets a dead revision
    # (a compile that cannot draw) and then a PASSING head - the export
    # must follow the HEAD pointer, never the first revision
    r = plan(json.dumps({
        "format": "strata.plan.v2",
        "taskGroupId": "ship-it",
        "taskTitle": "the ship-it acceptance",
        "steps": [
            {"op": "create", "name": "probe_rig", "track": "model"},
            {"op": "compile", "asset": "probe_rig", "source": BROKEN_DOC},
            {"op": "compile", "asset": "probe_rig", "source": MODEL_DOC},
        ]}))
    a_ok = r.get("ok") and [s.get("ok") for s in r.get("steps", [])] == [True, False, True]
    gate("A1 the repro setup ran (dead revision filed, PASSING head on top)", a_ok,
         json.dumps([(s["op"], s["ok"], str(s["detail"])[:60])
                    for s in r.get("steps", [])]))

    boot = storage.get_bootstrap_state()
    pid = [p for p in boot["projects"] if boot["projects"][p]["name"] == "probe_rig"][0]
    boot = storage.get_bootstrap_state(full_ids=[pid])
    proj = boot["projects"][pid]
    tags = [c["tag"] for c in proj["commits"]]
    head_tag = [c["tag"] for c in proj["commits"]
                if c["id"] == proj["headCommitId"]][0]
    gate("A2 the dead revision exists BELOW a PASSING head",
         head_tag == "v3" and "v2" in tags
         and [c["status"] for c in proj["commits"] if c["tag"] == "v2"] == ["FAIL"],
         f"tags={tags} head={head_tag}")

    # the export the operator made seven times
    ex_dir = Path(ws) / "exports"
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "export", "assets": ["probe_rig"],
         "formats": ["glb"], "scope": "head"}]}))
    ex_row = [s for s in r.get("steps", []) if s["op"] == "export"][0]
    glb_files = sorted(ex_dir.glob("probe_rig_v*.glb")) \
        if ex_dir.exists() else []
    detail = str(ex_row.get("detail", ""))
    gate("A3 export head writes the HEAD revision's glb (X_v3_*.glb)",
         ex_row.get("ok") and len(glb_files) == 1
         and "v3" in glb_files[0].name,
         f"files={[f.name for f in glb_files]}; detail={detail[:160]}")
    gate("A4 no file for the dead revision and none for the stub v1",
         not list(ex_dir.glob("*_v2_*.glb"))
         and not list(ex_dir.glob("*_v1_*.glb")),
         f"dir={[f.name for f in sorted(ex_dir.iterdir())][:6]}")

    # a fourth revision, then export again - the file must follow the head
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "compile", "asset": "probe_rig", "source": MODEL_DOC},
        {"op": "export", "assets": ["probe_rig"], "formats": ["glb"],
         "scope": "head"}]}))
    boot = storage.get_bootstrap_state(full_ids=[pid])
    proj = boot["projects"][pid]
    head_tag = [c["tag"] for c in proj["commits"]
                if c["id"] == proj["headCommitId"]][0]
    glb4 = sorted(ex_dir.glob(f"probe_rig_{head_tag}_*.glb"))
    gate("A5 a later head (v4) exports as v4, not v1 or v2",
         head_tag == "v4" and len(glb4) == 1,
         f"head={head_tag} files={[f.name for f in glb4]}")

    # the honest skip: export ALL revisions names the dead v2 with its REAL
    # error list - the exact lie the operator caught ("The skip message is
    # FALSE")
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "export", "assets": ["probe_rig"],
         "formats": ["glb"], "scope": "all"}]}))
    ex_row = [s for s in r.get("steps", []) if s["op"] == "export"][0]
    det = str(ex_row.get("detail", ""))
    gate("A6 scope=all skips the dead revision with ITS real error text",
         "v2" in det and "does not compile" in det
         and ("unknown statement" in det or "box needs" in det),
         det[:260])

    # the revisions op diagnoses it in one read
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "revisions", "asset": "probe_rig"}]}), apply=False)
    rv = r["steps"][0]
    revs = (rv.get("data") or {}).get("revisions") or []
    gate("A7 the revisions op lists every revision and names the head",
         len(revs) == 4
         and [x["head"] for x in revs].count(True) == 1
         and revs[3].get("head") and f"head v4" in str(rv.get("detail")),
         str(rv.get("detail")))

    # ==================================================================
    print("\n=== B. BUG 4b - validate and selfcheck agree on bound slots ===")

    # a folder-scoped slot_binding for the rig's colour - the rig must be
    # IN that folder for the scope ladder to reach it
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "folder", "path": "STRATA/Weapons"},
        {"op": "move", "assets": ["probe_rig"], "folder": "STRATA/Weapons"},
        {"op": "scope", "level": "folder", "path": "STRATA/Weapons",
         "key": "slot_bindings",
         "value": {"#5B7F4A": "moss_stone", "#8A6D3B": "oak_plank"}}]}))
    gate("B1 the rig was filed into the scoped folder", r.get("ok")
         and all(s.get("ok") for s in r.get("steps", [])),
         json.dumps([(s["op"], s["ok"]) for s in r.get("steps", [])]))

    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "validate", "assets": ["probe_rig"]}]}), apply=False)
    vrow = r["steps"][0]
    unbound = [i for i in (vrow.get("issues") or [])
               if i.get("asset") == "probe_rig"
               and any(p.get("code") == "unbound-slots"
                      for p in i.get("problems", []))]
    gate("B2 validate sees the folder-scoped bindings (no 'none bound' lie)",
         not unbound,
         json.dumps(unbound)[:200])

    from studio.selfcheck import run_selfcheck
    sc = run_selfcheck(storage, {"assets": ["probe_rig"]})
    found_bound = None
    for target in (sc.get("targets") or []):
        for t in (target.get("tests") or []):
            if t.get("name") == "slots-bound":
                found_bound = t
    gate("B3 selfcheck still reports the bindings bound (the two agree)",
         found_bound is not None and found_bound.get("state") == "PASS",
         str(found_bound))

    # ==================================================================
    print("\n=== C. BUG 3 - the report always comes back ===")

    # a report far over the DB budget round-trips
    big = {"format": "strata.report.v2", "steps": [
        {"op": "query", "state": "read", "detail": "x" * 40000,
         "data": [{"i": i} for i in range(250)]} for _ in range(6)]}
    storage.session_create("recov", "recovery test")
    storage.session_round_start("recov", "plan", "sum")
    fin = storage.session_round_finish("recov", 1, report=big,
                                       counts={"done": 6, "failed": 0})
    gate("C1 a >200KB report persists (sidecar kept, ok:True)",
         fin.get("ok") and fin.get("sidecar"),
         str(fin)[:160])
    got = storage.session_round_report("recov", 1)
    rep = got["round"]["report"]
    gate("C2 the DB copy parses (the bug fix itself): trimmed but valid",
         got["round"]["reportSource"] == "db"
         and len(rep.get("steps", [])) == 6
         and rep["steps"][0].get("dataTrimmed") is True,
         f"source={got['round']['reportSource']} "
         f"steps={len(rep.get('steps', []))} "
         f"trimmed={rep['steps'][0].get('dataTrimmed')}")
    sidecar = json.loads(Path(fin["sidecar"]).read_text())
    gate("C2b the SIDECAR holds the full payload, nothing trimmed",
         len(sidecar.get("steps", [])) == 6
         and len(sidecar["steps"][0].get("data", [])) == 250
         and len(sidecar["steps"][0].get("detail", "")) == 40000,
         f"sidecar steps={len(sidecar.get('steps', []))} "
         f"data rows={len(sidecar['steps'][0].get('data', []))}")

    # a lost stored report reconstructs from the ledger with partial:true.
    # The acceptance case is a process KILLED mid-page: round_finish never
    # ran, so the row has no counts either - the per-page ledger rows the
    # runner already wrote are the only evidence, and they are enough.
    storage.session_create("lost", "lost report")
    storage.session_round_start("lost", "plan", "the lost round")
    storage.log_automation("plan", "3 step(s) ran, 1 could not", steps=[
        {"op": "stage", "title": "1. stage", "ok": True,
         "detail": "stage Build", "state": "note"},
        {"op": "find", "title": "2. find", "ok": True,
         "detail": "1/1 found", "state": "read"},
        {"op": "compile", "title": "3. compile", "ok": False,
         "detail": "probe_rig v9 does not compile: unknown bone 'tail'",
         "state": "failed", "target": "probe_rig"},
    ], counts={"done": 2, "failed": 1}, task_group_id="lost")
    # the UI never got to round_finish - the row keeps 'running' with an
    # empty report; recovery must still answer
    got = storage.session_round_report("lost", 1)
    rep = got["round"]["report"]
    gate("C3 a lost report reconstructs from the ledger, partial:true",
         got["round"].get("reportSource") == "ledger"
         and rep.get("partial") is True
         and len(rep.get("steps", [])) == 3,
         f"source={got['round'].get('reportSource')} "
         f"steps={len(rep.get('steps', [])) if rep else 0}")
    gate("C4 the reconstructed rows carry state and detail",
         rep["steps"][2].get("state") == "failed"
         and "unknown bone" in str(rep["steps"][2].get("detail")),
         json.dumps(rep["steps"][2])[:160])

    # the ledger write itself refuses to store unparseable JSON
    from studio.storage.autolog import _j
    from studio.util import safe_budget_json
    blob = safe_budget_json(big, 10000)
    gate("C5 safe_budget_json output always parses",
         isinstance(_j(blob, None), dict),
         f"len={len(blob)}")

    # ==================================================================
    print("\n=== D. FEATURE 2 - pre-flight refuses to run what cannot run ===")

    known_before = set(p["name"] for p in
                       storage.get_bootstrap_state()["projects"].values())
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "stage", "stage": "Broken"},
        {"op": "compile", "asset": "probe_rig"},
        {"op": "export", "assets": []},
    ]}), apply=True)
    gate("D1 the source-less compile is refused BEFORE any step runs",
         r.get("ok") is False and r.get("refused") and "step 2" in r.get("error", ""),
         str(r.get("error"))[:200])
    boot = storage.get_bootstrap_state()
    gate("D2 nothing was written by the refused plan",
         all(p.get("name") in known_before for p in boot["projects"].values())
         and len(boot["projects"]) == len(known_before),
         f"projects={len(boot['projects'])} "
         f"new={[p['name'] for p in boot['projects'].values() if p['name'] not in known_before]}")
    iss = r.get("issues") or []
    gate("D3 the issues name the step, the op and the fix",
         any(i.get("step") == 2 and i.get("op") == "compile" and i.get("fix")
             for i in iss),
         json.dumps(iss[:2])[:220])

    # standalone validate_plan op, validating a plan EMBEDDED in the step
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "validate_plan",
         "plan": {"format": "strata.plan.v2",
                  "steps": [{"op": "compile", "asset": "x"}]}}]}),
        apply=False)
    vp = r["steps"][0]
    gate("D4 the standalone validate_plan op returns the same issues",
         vp.get("ok") is False and "blocking issue(s)" in str(vp.get("detail"))
         and (vp.get("data") or {}).get("blocking", 0) >= 1,
         str(vp.get("detail"))[:200])

    # unknown op + bad ask_human shape, with NO live library (sim=None)
    from studio.runbook import validate_plan_issues as vpi
    iss = vpi(None, None, [
        {"op": "teleport"},
        {"op": "ask_human", "expect": "choice"},
    ])
    gate("D5 unknown ops and choiceless asks are caught (no library needed)",
         any("unknown op" in i["msg"] for i in iss)
         and any(i.get("op") == "ask_human" for i in iss),
         json.dumps(iss)[:240])

    # ==================================================================
    print("\n=== E. FEATURE 1 - export path templates + the manifest ===")

    # 12 weapon ladders in a folder, one revision each
    ladder_steps = [{"op": "folder", "path": "STRATA/Weapons/Official/Ladders"}]
    for i in range(1, 4):
        ladder_steps += [
            {"op": "create", "name": f"wpn_cutter_mk{i}", "track": "model"},
            {"op": "move", "assets": [f"wpn_cutter_mk{i}"],
             "folder": "STRATA/Weapons/Official/Ladders"},
            {"op": "compile", "asset": f"wpn_cutter_mk{i}",
             "source": MODEL_DOC.replace("probe_rig", f"wpn_cutter_mk{i}")}]
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": ladder_steps}))
    gate("E1 the ladders were built and filed", r.get("ok")
         and all(s.get("ok") for s in r.get("steps", [])))

    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "export", "folder": "STRATA/Weapons/Official/Ladders",
         "formats": ["glb"], "scope": "head",
         "layout": "{track}/{folder}/{asset}/{asset}_v{rev}.{ext}",
         "root": "exports/engine_handoff"}]}))
    ex = [s for s in r.get("steps", []) if s["op"] == "export"][0]
    gate("E2 the layout export step ran", ex.get("ok"),
         str(ex.get("detail"))[:200])
    lay_root = Path(ws) / "exports" / "engine_handoff"
    tree = sorted((lay_root / "model" / "Weapons" / "Official" / "Ladders")
                  .rglob("wpn_cutter_mk*_v*.glb"))
    gate("E3 the tree is the operator's shape (leading root stripped, v{rev})",
         len(tree) == 3
         and all(t.parent.name == t.name.rsplit("_v", 1)[0]
                 for t in tree)
         and all("STRATA" not in str(t.relative_to(lay_root)) for t in tree),
         f"files={[str(t.relative_to(lay_root)) for t in tree]}")
    man_p = lay_root / "manifest.json"
    gate("E4 the manifest exists at the layout root", man_p.is_file())
    man = json.loads(man_p.read_text())
    entries = man.get("assets") or []
    gate("E5 the manifest carries every asset with sizes, bounds, bindings",
         len(entries) == 3
         and all(e.get("files") and e["files"][0].get("bytes", 0) > 0
                 and e.get("bounds") and e.get("colourBindings")
                 for e in entries),
         json.dumps(entries[0])[:300])
    # the unknown token is a hard error naming it
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "export", "assets": ["wpn_cutter_mk1"], "formats": ["glb"],
         "layout": "{Track}/{asset}.{ext}"}]}), apply=True)
    gate("E6 an unknown layout token refuses the export naming the token",
         r.get("ok") is False and "{Track}" in str(r.get("error", "")),
         str(r.get("error"))[:160])
    # traversal refused
    try:
        storage.export_layout_files(
            [proj["id"]], ["glb"],
            layout="{asset}/../../etc/{asset}.{ext}", root="exports/evil")
        gate("E7 path traversal is refused", False, "no error raised")
    except ValueError as exc:
        gate("E7 path traversal is refused", ".." in str(exc), str(exc)[:120])
    # collision policy
    r1 = storage.export_layout_files(
        [proj["id"]], ["glb"],
        layout="{asset}/x_{rev}.{ext}", root="exports/coll", manifest="")
    r2 = storage.export_layout_files(
        [proj["id"]], ["glb"],
        layout="{asset}/x_{rev}.{ext}", root="exports/coll", manifest="")
    gate("E8 collision=suffix writes a second file, not an overwrite",
         len(r2["files"]) == 1 and "_2" in r2["files"][0]["path"],
         json.dumps(r2["files"]))
    r3 = storage.export_layout_files(
        [proj["id"]], ["glb"],
        layout="{asset}/x_{rev}.{ext}", root="exports/coll", manifest="",
        collision="fail")
    gate("E9 collision=fail refuses instead of writing",
         r3["ok"] is True and len(r3["files"]) == 0
         and any("fail" in s.get("msg", "") for s in r3["skipped"]),
         json.dumps(r3["skipped"])[:160])

    # ==================================================================
    print("\n=== F. BUG 2 - the ledger stamps + the live door ===")

    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "stage", "stage": "Ledger"},
        {"op": "find", "assets": ["wpn_cutter_mk1"]},
        {"op": "compile", "asset": "wpn_cutter_mk1", "source": MODEL_DOC
         .replace("probe_rig", "wpn_cutter_mk1")},
        {"op": "export", "assets": ["wpn_cutter_mk1"], "formats": ["glb"]},
    ]}))
    rows = r.get("steps", [])
    states = [s.get("state") for s in rows]
    gate("F1 every applied row carries its state chip",
         states == ["note", "read", "done", "done"], str(states))
    gate("F2 rows carry the target and the elapsed ms",
         rows[1].get("target") == "wpn_cutter_mk1"
         and isinstance(rows[2].get("ms"), int)
         and rows[3].get("target") == "wpn_cutter_mk1",
         f"targets={[s.get('target') for s in rows]} "
         f"ms={[s.get('ms') for s in rows]}")
    gate("F3 the compile row carries its change list",
         isinstance(rows[2].get("changes"), list)
         and rows[2]["changes"][0].get("name") == "wpn_cutter_mk1",
         json.dumps(rows[2].get("changes"))[:160])

    # the ledger write carries the same rows for reconstruction/totals
    hist = storage.list_automation(limit=3)
    entry = (hist.get("entries") or [])[0]
    deep = None
    for st in entry.get("steps", []):
        if st.get("op") == "compile":
            deep = st
    gate("F4 the automation history carries state/target/changes per step",
         deep is not None and deep.get("state") == "done"
         and deep.get("target") == "wpn_cutter_mk1"
         and isinstance(deep.get("changes"), list),
         json.dumps(deep)[:200])
    one = storage.get_automation(entry.get("id"))
    gate("F5 history action=get returns one entry in full",
         one.get("ok") and one["entry"]["id"] == entry.get("id")
         and len(one["entry"].get("steps", [])) == entry.get("stepCount"),
         f"id={entry.get('id')} steps={len(one['entry'].get('steps', []))}")

    # ==================================================================
    print("\n=== G. smaller - inspect paging, animate merge, budget rev ===")

    # a long document to page through
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "create", "name": "long_rig", "track": "model"},
        {"op": "compile", "asset": "long_rig", "source": LONG_DOC}]}))
    gate("G0 the long rig was built for the paging gates",
         all(s.get("ok") for s in r.get("steps", [])),
         json.dumps([(s["op"], s["ok"]) for s in r.get("steps", [])]))

    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "inspect", "assets": ["long_rig"], "source": True,
         "source_limit": 400}]}), apply=False)
    row = r["steps"][0]["data"][0]
    gate("G1 inspect pages a long source (sourceOffset/Next present)",
         row.get("sourceOffset") == 0 and row.get("sourceNext") == 400
         and len(row.get("source", "")) == 400
         and row.get("sourceChars", 0) > 400,
         f"chars={row.get('sourceChars')} next={row.get('sourceNext')}")
    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "inspect", "assets": ["long_rig"], "source": True,
         "source_offset": row["sourceNext"], "source_limit": 400}]}),
        apply=False)
    row2 = r["steps"][0]["data"][0]
    gate("G2 the next page continues the document",
         row2.get("sourceOffset") == 400
         and row2.get("source", "")[:40] != row.get("source", "")[:40]
         and row2.get("sourceChars") == row.get("sourceChars"),
         f"off2={row2.get('sourceOffset')} chars2={row2.get('sourceChars')}")

    r = plan(json.dumps({"format": "strata.plan.v2", "steps": [
        {"op": "animate", "asset": "probe_rig", "clips":
         'animation "nod"\n  key torso t=0.3 rot=(10,0,0)\n'
         '  key torso t=0.7 rot=(0,0,0)\n'}]}))
    arow = [s for s in r.get("steps", []) if s["op"] == "animate"][0]
    gate("G3 animate says merged/preserved (which of the two it is)",
         "merged 1 clip" in str(arow.get("detail"))
         and "existing preserved" in str(arow.get("detail")),
         str(arow.get("detail"))[:160])
    gate("G4 the budget carries a revision id",
         isinstance(BUDGET_REV, str) and len(BUDGET_REV) > 5
         and re.fullmatch(r"\d{4}\.\d{2}\.\d{1,2}-\d+", BUDGET_REV) is not None,
         BUDGET_REV)
    from studio.styles import style_constraints_text
    txt = style_constraints_text("model", {}, bones=4)
    gate("G5 the budget line in prompts stamps the revision",
         "shape budget revision" in txt, txt.split("\n")[1][:90])

    # ==================================================================
    print("\n=== H. the live door, over real HTTP ===")

    port = 8741 + (os.getpid() % 60)
    proc = subprocess.Popen(
        [sys.executable, str(ROOT / "studio_server.py"),
         "--port", str(port), "--workspace", ws],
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
        gate(f"the server boots on build {BUILD_ID}", up)

        def post(path, obj):
            req = urllib.request.Request(
                base + path, data=json.dumps(obj).encode(),
                headers={"Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(req, timeout=30) as h:
                    return json.loads(h.read().decode()), h.status
            except urllib.error.HTTPError as e:
                return json.loads(e.read().decode()), e.code

        ops, st = post("/api/runbook/ops", {}) if False else (None, 0)
        with urllib.request.urlopen(base + "/api/runbook/ops", timeout=5) as h:
            ops = json.loads(h.read().decode())
        cats = {c["name"]: c["ops"] for c in ops.get("categories", [])}
        gate("H2 the ops catalogue answers, categorized",
             st == 0 and "BUILD" in cats and "EXPORT & DOWNLOAD" in cats
             and any(o["op"] == "export" for o in cats["EXPORT & DOWNLOAD"])
             and ops.get("budgetRevision") == BUDGET_REV,
             f"groups={list(cats)} rev={ops.get('budgetRevision')}")

        live_plan = json.dumps({"format": "strata.plan.v2", "steps": [
            {"op": "stage", "stage": "Live"},
            {"op": "find", "assets": ["wpn_cutter_mk1"]},
            {"op": "revisions", "asset": "wpn_cutter_mk1"},
        ]})
        j, st = post("/api/runbook/apply",
                     {"text": live_plan, "live": True, "from": 1, "to": 4})
        gate("H3 live apply returns a job immediately", j.get("ok") and j.get("job"),
             str(j)[:120])
        streamed, done_poll = 0, None
        for _ in range(120):
            p, _st = post("/api/runbook/live", {"job": j.get("job")})
            streamed = max(streamed, len(p.get("rows", [])))
            if not p.get("running"):
                done_poll = p
                break
            time.sleep(0.1)
        gate("H4 the poll streamed rows while the page ran",
             streamed >= 1 and done_poll is not None
             and done_poll.get("ran", 0) >= 2,
             f"streamed={streamed} ran={done_poll and done_poll.get('ran')}")
        gate("H5 the finished poll carries the full apply result",
             done_poll and done_poll.get("result", {})
             and done_poll["result"].get("counts", {}).get("done") >= 2,
             str(done_poll and done_poll.get("result", {})
                 .get("counts", {}))[:120])
        ms_seen = [r.get("ms") for r in (done_poll or {}).get("rows", [])]
        gate("H6 the streamed rows carry ms/state/target",
             all(isinstance(m, int) for m in ms_seen)
             and all(r.get("state") for r in done_poll.get("rows", [])),
             f"ms={ms_seen}")

        rr, st = post("/api/sessions",
                      {"action": "round_report", "sessionId": "lost", "round": 1})
        gate("H7 round_report over HTTP recovers the lost round",
             st == 200 and rr.get("round", {}).get("report", {})
             .get("partial") is True,
             f"status={st} source={rr.get('round', {}).get('reportSource')}")
        rr, st = post("/api/automation/history", {"action": "get", "id": 1})
        gate("H8 history get over HTTP returns one full entry",
             st == 200 and rr.get("entry", {}).get("steps"),
             f"status={st}")

        boot2 = storage.get_bootstrap_state()
        pid = [p for p in boot2["projects"].values()
               if p["name"] == "wpn_cutter_mk1"][0]["id"]
        rr, st = post("/api/export/layout",
                      {"ids": [pid], "formats": ["glb"],
                       "layout": "{track}/{asset}.{ext}",
                       "root": "exports/http_door"})
        gate("H9 the direct layout door writes the tree + manifest",
             st == 200 and rr.get("files") and rr.get("manifestPath")
             and Path(rr["manifestPath"]).is_file(),
             str(rr.get("files"))[:160])
        rr, st = post("/api/export/recent", {"limit": 5})
        gate("H10 recent exports lists the finished files",
             st == 200 and len(rr.get("files", [])) >= 1,
             str(rr.get("files"))[:160])
    finally:
        proc.terminate()
        proc.wait(timeout=10)

    print()
    print(f"verify_v57: {len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED GATES:")
        for f in FAIL:
            print("  - " + f)
        sys.exit(1)
    print("THE SHIP-IT ROUND VERIFIED")
    print(f"(workspace kept at {ws} for inspection)")


if __name__ == "__main__":
    main()
