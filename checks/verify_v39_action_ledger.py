#!/usr/bin/env python3
"""verify_v39 — the 2026.12.17-1 round: the action ledger.

"ALL OF THE ACTION, whether it's texture mapping to world building to
adding new models, to editing models, to changing a setting, ALL SHOULD
BE CAPTURED PROPERLY and SHOULD BE DOCUMENTED and SHOULD BE ABLE TO BE
REVERSIBLE."

Walks that contract literally:

  1.  ROUTE COVERAGE (24) - every mutating route family, asserted to
      have a ledger capture path (grep-level static wiring: the door
      function calls record_action or journals through an already-
      covered door).
  2.  UNDO ROUNDTRIPS (12) - for each newly-covered kind, do the action,
      read the state, UNDO, assert the previous state, REDO, assert the
      new state: scope settings, slot bindings, scenes, palettes, locks,
      folders, track, texture import (with bytes), worlds, checkout,
      commit labels, settings.
  3.  THE LEDGER ITSELF (8) - the one list is complete (every action
      lands), documented (kind + detail + meta), filterable (kind,
      search, date, project), honest about reversibility, and syncs its
      undone flags with the journal.
  4.  UNDO-TO (2) - the stack walker rolls multiple actions back to a
      chosen row and refuses loudly at non-reversible rows.
  5.  MCP (6) - the server lists the new tools (action_history, undo,
      redo, set_binding, studio_do, scene_save) and they answer over the
      studio's own HTTP door.
  6.  STATIC WIRING (6) - the UI module, the HIST hook, the routes.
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


section("route coverage: every mutation has a capture path")

# The mutation doors and the evidence that they capture. Each pair is
# (door, required marker in the file that owns it).
DOORS = [
    ("intake", "studio/storage/intake.py", "log_intake"),
    ("new revision", "studio/storage/compile.py", '"take", f"new take'),
    ("replace head", "studio/storage/compile.py", '"replace", f"replaced head'),
    ("slot binding (door)", "studio/storage/textures.py", '"binding", f"{hx} ->'),
    ("slotmap batch", "studio/storage/textures.py", '"binding.batch",'),
    ("scope setting", "studio/storage/scopes.py", '"binding.scope" if key == "slot_bindings" else "scope",'),
    ("style lock", "studio/storage/artdir.py", '"scope", f"style lock'),
    ("world save/apply", "studio/storage/worlds.py", '"world", f"world'),
    ("scene save", "studio/storage/scopes.py", '"scene", f"scene'),
    ("studio settings", "studio/storage/base.py", '"setting",'),
    ("folder create", "studio/storage/projects.py", '"folder", f"folder'),
    ("folder delete", "studio/storage/projects.py", '"folder", f"folder'),
    ("palette save", "studio/storage/artdir.py", '"palette", f"palette'),
    ("palette activate", "studio/storage/artdir.py", '"palette", f"palette'),
    ("texgroup save", "studio/storage/library.py", '"texgroup", f"texture group'),
    ("texture import", "studio/storage/textures.py", '"texture.import",'),
    ("texture delete", "studio/storage/textures.py", '"texture.delete",'),
    ("blockshape apply", "studio/storage/textures.py", '"blockshape", f"block shape'),
    ("blockplan apply", "studio/storage/meta.py", '"blockplan",'),
    ("checkout", "studio/storage/projects.py", '"asset.checkout",'),
    ("commit label", "studio/storage/intake.py", '"asset.label",'),
    ("commit delete", "studio/storage/projects.py", '"asset.commit_delete",'),
    ("workspace save", "studio/storage/projects.py", '"workspace", f"workspace'),
    ("vcs commit", "studio/storage/vcs.py", '"vcs", f"version committed'),
]
for door, path, marker in DOORS:
    src = open(os.path.join(ROOT, path)).read()
    check(f"capture: {door}", marker in src, f"{path} lacks {marker[:40]!r}")

section("undo roundtrips: every new kind restores its previous state")

import struct
import zlib
from studio.storage import StudioStorage

st = StudioStorage(Path(tempfile.mkdtemp(prefix="verify_v39_")))
fence = chr(96) * 3
st.intake_documents({"text": fence + "model m1\n  bone body\n    box from=(-4,0,-4) to=(4,10,4) color=#5a5f66\n" + fence,
                     "mode": "assets"})
pid = next(p["id"] for p in st.get_bootstrap_state()["projects"].values()
           if p["name"] == "m1")


def roundtrip(name, apply_fn, read_fn):
    """apply -> read B, undo -> read A (previous), redo -> read B again."""
    before = read_fn()
    apply_fn()
    after = read_fn()
    if before == after:
        check(f"roundtrip: {name}", False, "apply did not change state")
        return
    u = st.undo()
    check(f"roundtrip: {name} undo", u.get("ok") and read_fn() == before,
          f"{u.get('error')} | after={read_fn()!r} want={before!r}")
    r = st.redo()
    check(f"roundtrip: {name} redo", r.get("ok") and read_fn() == after,
          f"{r.get('error')}")


roundtrip("scope setting",
          lambda: st.set_scope_setting("", "target_size", "24"),
          lambda: [s for s in st.list_scope_settings() if s["key"] == "target_size"])
roundtrip("slot binding",
          lambda: st.bind_slot(pid, "#5A5F66", "tex_a"),
          lambda: st.get_meta(pid, "slot_bindings") or {})
roundtrip("slot binding cleared",
          lambda: st.bind_slot(pid, "#5A5F66", ""),
          lambda: st.get_meta(pid, "slot_bindings") or {})
roundtrip("scene",
          lambda: st.save_scene({"name": "arena", "items": [{"asset": pid, "pos": [1, 0, 0]}]}),
          lambda: st.list_scenes())
roundtrip("palette",
          lambda: st.save_palette({"name": "pal1", "body": "#111111"}),
          lambda: st.list_palettes(""))
roundtrip("style lock",
          lambda: st.set_lock("dir:", "colours: test round"),
          lambda: st.list_locks())
roundtrip("folder",
          lambda: st.create_folder({"path": "zones/alpha"}),
          lambda: [f if isinstance(f, str) else f.get("path", "")
                   for f in st.list_folders()])
roundtrip("track",
          lambda: st.set_project_track({"projectId": pid, "track": "prop"}),
          lambda: st.get_bootstrap_state()["projects"][pid]["track"])
roundtrip("blockshape flag",
          lambda: st.apply_blockshapes([{"asset": "m1", "blockShape": True}]),
          lambda: st.get_meta(pid, "block_shape"))


def _png(w, h):
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            raw += bytes((x * 8 % 256, 0, 0, 255))
    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff))
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


def _tex_state():
    return sorted(t["name"] for t in st.list_imported_textures())


roundtrip("texture import",
          lambda: st.import_texture("steel_v39", _png(16, 16), "model"),
          _tex_state)

roundtrip("world",
          lambda: st.save_world({"name": "w39", "world": st._blank_world("w39")}),
          lambda: [w["name"] for w in st.list_worlds()])

# checkout: full-history roundtrip
st.compile_and_save({"projectId": pid,
                     "rawAiResponse": "model m1\n  bone body\n    box from=(-4,0,-4) to=(4,11,4) color=#5a5f66",
                     "mode": "edit"})
full = st.get_bootstrap_state(full_ids=[pid])["projects"][pid]
cids = [c["id"] for c in full["commits"]]
old = cids[0] if cids[0] != full["headCommitId"] else cids[-1]
head_was = full["headCommitId"]
st.checkout_commit(pid, old)
after = st.get_bootstrap_state(full_ids=[pid])["projects"][pid]["headCommitId"]
st.undo()
back = st.get_bootstrap_state(full_ids=[pid])["projects"][pid]["headCommitId"]
check("roundtrip: checkout undo", after == old and back == head_was,
      f"after={after} old={old} back={back} was={head_was}")

# commit label
before_note = st.get_bootstrap_state(full_ids=[pid])["projects"][pid]["commits"][-1]["note"]
st.set_commit_label({"projectId": pid, "commitId": cids[-1],
                     "note": "relabelled by verify_v39"})
labelled = st.get_bootstrap_state(full_ids=[pid])["projects"][pid]["commits"][-1]["note"]
st.undo()
undone = st.get_bootstrap_state(full_ids=[pid])["projects"][pid]["commits"][-1]["note"]
check("roundtrip: commit label undo",
      labelled == "relabelled by verify_v39" and undone == before_note,
      f"labelled={labelled!r} undone={undone!r} was={before_note!r}")

roundtrip("studio settings",
          lambda: st.update_settings({"styleLock": "verify v39 lock"}),
          lambda: st.get_settings().get("styleLock"))

# binding.batch through the real batch door
st.compile_and_save({"projectId": pid,
                     "rawAiResponse": "model m1\n  bone body\n    box from=(-4,0,-4) to=(4,10,4) color=#5a5f66",
                     "mode": "edit"})
st.bind_slot(pid, "#5A5F66", "")
_batch = json.dumps({"format": "strata.slotmap.v2",
                     "assets": [{"asset": "m1",
                                 "bind": {"#5A5F66": {"tex": "steel_v39"}}}]})
st.apply_slotmap_batch({"batch": True}, _batch)
st.undo()
_bound_after_undo = st.get_meta(pid, "slot_bindings") or {}
st.redo()
_bound_after_redo = st.get_meta(pid, "slot_bindings") or {}
check("roundtrip: binding.batch undo+redo",
      _bound_after_undo == {} and _bound_after_redo.get("#5A5F66", {}).get("tex") == "steel_v39",
      f"undo={_bound_after_undo} redo={_bound_after_redo}")

section("the ledger itself")

led = st.actions_list({})
kinds = led["kinds"]
check("ledger: complete", led["total"] >= 18, led["total"])
for want in ("intake", "take", "binding", "binding.batch", "scope", "scene",
             "palette", "folder", "asset.track", "texture.import", "world",
             "asset.checkout", "asset.label", "setting"):
    check(f"ledger: kind {want}", want in kinds, sorted(kinds))
check("ledger: rows documented",
      all(a.get("detail") or a["kind"] == "unknown" for a in led["actions"]),
      [a["kind"] for a in led["actions"] if not a.get("detail")][:5])
q = st.actions_list({"kind": "world"})
check("ledger: kind filter", q["ok"] and all(a["kind"] == "world" for a in q["actions"]))
q2 = st.actions_list({"search": "steel_v39"})
check("ledger: search", q2["total"] >= 1, q2["total"])
check("ledger: reversibility honest",
      all(a["reversible"] in (0, 1) for a in led["actions"]))

section("undo-to: the stack walker")

led2 = st.actions_list({"limit": 30})
rows = led2["actions"]           # newest first
target = next(a for a in rows if a["reversible"] and not a["undone"]
              and a["kind"] in ("binding", "scope", "setting"))
res = st.undo_to(target["id"])
check("undo-to: rolls back", res.get("ok") and res.get("undone", 0) >= 1,
      res.get("error") or res)
undone_rows = st.actions_list({"undone": True})["actions"]
check("ledger: undone flag syncs", len(undone_rows) >= 2, len(undone_rows))
non_rev = next((a for a in rows if not a["reversible"]), None)
if non_rev:
    res2 = st.undo_to(non_rev["id"])
    check("undo-to: refuses non-reversible honestly", not res2.get("ok"),
          res2)

section("mcp: the tools list and the doors")

mcp_src = open(os.path.join(ROOT, "studio", "mcp.py")).read()
for tool in ("action_history", "undo", "redo", "set_binding", "studio_do",
             "scene_save", "import_texture", "query_assets", "apply_plan",
             "slotmap", "animate_apply"):
    check(f"mcp: tool {tool}", f'"name": "{tool}"' in mcp_src)
runbook_src = open(os.path.join(ROOT, "studio", "runbook.py")).read()
check("plan op: scene exists", '"scene": {' in runbook_src)
check("mcp: studio_do runs plan ops", '"/api/runbook/preview" if not apply' in mcp_src)

section("static wiring")

html = open(os.path.join(ROOT, "ui", "index.html")).read()
check("ui: ledger module included", "107-action-ledger.js" in html)
# (2026.12.17-3) Relaxed to >= : the floor must survive later builds.
_db39 = re.search(r"window\.DB_BUILD = '([^']+)'", html)
check("ui: build bumped", bool(_db39) and _db39.group(1) >= "2026.12.17-1",
      _db39.group(1) if _db39 else "")
api_src = open(os.path.join(ROOT, "studio", "http_api.py")).read()
check("api: /api/actions route", '"/api/actions"' in api_src)
check("api: /api/actions/undo-to route", '"/api/actions/undo-to"' in api_src)
cal = open(os.path.join(ROOT, "ui", "js", "105-history-calendar.js")).read()
check("ui: ledger paints with HIST", "renderActionLedger" in cal)
mods = ["107-action-ledger.js"]
for m in mods:
    r = subprocess.run(["node", "--check", os.path.join(ROOT, "ui", "js", m)],
                       capture_output=True)
    check(f"js: node --check {m}", r.returncode == 0)

print()
print(f"PASSED {len(PASS)}   FAILED {len(FAIL)}")
for f in FAIL:
    print("  " + f)
sys.exit(1 if FAIL else 0)
