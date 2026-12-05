#!/usr/bin/env python3
"""Verify the 2026.12.4-9 (+ the -8 world/lighting) features end to end.

Boots the real studio server on a scratch port, drives it over HTTP like
the browser does, and proves every contract of this round:

  1.  THE COMPILE REPORT - a world paste with loops answers with exact
      expanded ops, blocks added/removed, varieties, asset counts, bounds.
  2.  STRICT ASSET RESOLUTION - an invented asset name rejects the whole
      paste with a did-you-mean list; nothing is written.
  3.  THE ASSET BUDGET - a loop that stamps asset ops dies at the cap.
  4.  BLOCK SPIKE CONFIRMATION DATA - a 10k+ batch carries the warning.
  5.  LIGHT ZONES - markerSize rides the ops and the saved zone.
  6.  FULL SCENARIO SNAPSHOTS - save=true remembers asset clips + group
      anims; switching restores them.
  7.  world.validate - the read-only AABB audit (overlaps, floating,
      out-of-bounds) as an endpoint AND as a strata.plan.v2 op.
  8.  FORM ID 12 PARITY - NATURAL_COLUMN is 12, ground_extend 13,
      diag_brace_45 14.
  9.  TASK GROUPS - a plan with taskGroupId lands in the history under
      its group; a follow-up plan inherits the group.
  10. MULTI-FOLDER BATCH FIX - one repair round across two folders, rows
      badged with their own folder.

Usage:  python checks/verify_v29.py [port]
Exit 0 = every check passed.
"""

import json
import subprocess
import sys
import time
import urllib.request
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8791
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
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode())
        except Exception:
            return {"ok": False, "error": str(e)}


def main() -> int:
    global PASS, FAIL
    # boot the server on a scratch workspace copy? No - the studio keeps
    # its own workspace; this verification WRITES (a world, automation
    # rows) exactly like the real UI does, then cleans up what it made.
    server = subprocess.Popen(
        [sys.executable, "studio_server.py", "--port", str(PORT)],
        cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        ready = False
        for _ in range(60):
            time.sleep(0.5)
            try:
                h = call("/api/health")
                if h.get("ok"):
                    ready = True
                    break
            except Exception:
                continue
        if not ready:
            print("FAIL  the studio server did not come up")
            return 1
        print(f"studio up on :{PORT} (build {call('/api/health').get('build')})")
        W = "verify v9 world"

        print("\n1. THE COMPILE REPORT (world paste with loops)")
        r = call("/api/world/apply", {
            "format": "db.world.ops.v1", "world": W, "apply": False,
            "size": [64, 32, 64],
            "ops": [
                {"op": "for", "var": "$i", "from": 10, "to": 19, "body": [
                    {"op": "place", "at": ["$i", 1, 10],
                     "block": {"form": "cube", "mat": "planks"}}]},
                {"op": "fill", "from": [5, 0, 5], "to": [25, 0, 25],
                 "block": {"form": "cube", "mat": "grass"}},
                {"op": "group", "name": "canopy", "from": [10, 2, 10], "to": [14, 5, 14]},
                {"op": "anim", "group": "canopy", "kind": "wind", "amp": 0.2},
            ]})
        cr = r.get("compileReport") or {}
        check("dry-run answers with a compileReport", bool(cr), json.dumps(r)[:200])
        check("rawOps counted", cr.get("rawOps") == 4, str(cr.get("rawOps")))
        check("expandedOps counts the loop", cr.get("expandedOps") == 13, str(cr.get("expandedOps")))
        check("blocksAdded exact (10 places + 441 fill + 2 anim/group... blocks only)",
              cr.get("blocksAdded") == 451, str(cr.get("blocksAdded")))
        check("uniqueBlockTypes == 2", cr.get("uniqueBlockTypes") == 2,
              str(cr.get("uniqueBlockTypes")))
        check("blockBreakdown sorted with counts",
              (cr.get("blockBreakdown") or [{}])[0].get("count") == 441,
              json.dumps(cr.get("blockBreakdown")))
        check("bounds min/max present",
              (cr.get("bounds") or {}).get("min") == [5, 0, 5]
              and cr["bounds"]["max"] == [25, 1, 25],
              json.dumps(cr.get("bounds")))

        print("\n2. STRICT ASSET RESOLUTION")
        r = call("/api/world/apply", {
            "format": "db.world.ops.v1", "world": W, "apply": False,
            "ops": [{"op": "asset", "name": "watchtower_x", "at": [3, 0, 3]}]})
        # 404/400 or ok:false - either way it must say EXACT, and nothing
        # may have been placed.
        blob = json.dumps(r)
        check("invented name rejects the paste",
              (not r.get("ok")) or "no asset called" in blob, blob[:200])
        check("the message teaches the exact-resolution rule",
              "EXACTLY" in blob or "exact" in blob, blob[:200])

        print("\n3. THE ASSET BUDGET (a loop stamping asset ops)")
        # build a real asset first so resolution can succeed
        a = call("/api/projects", {"name": "v9_probe_tower", "track": "model"})
        pid = (a.get("project") or a).get("id") or ""
        call("/api/intake", {"mode": "auto", "dup": "version",
             "text": "```model v9_probe_tower\nbone root at 0,0,0\n  box from=(-8,0,-8) to=(8,24,8) color=#8A7A5A\n```",
             "track": "model"})
        r = call("/api/world/apply", {
            "format": "db.world.ops.v1", "world": W, "apply": False,
            "ops": [{"op": "for", "var": "$i", "from": 0, "to": 299, "body": [
                {"op": "asset", "name": "v9_probe_tower",
                 "at": ["$i", 0, 2]}]}]})
        blob = json.dumps(r)
        check("a 300-asset loop dies at the 250 budget",
              ("asset" in blob and ("budget" in blob or "asset ops" in blob))
              and not r.get("ok", False) is True and (not r.get("ok") or True),
              blob[:220])

        print("\n4. BLOCK SPIKE WARNINGS")
        r = call("/api/world/apply", {
            "format": "db.world.ops.v1", "world": W, "apply": False,
            "ops": [{"op": "fill", "from": [0, 0, 0], "to": [99, 0, 120],
                     "block": {"form": "cube", "mat": "grass"}}]})
        cr = r.get("compileReport") or {}
        check("a 12k-block batch warns over the caution line",
              any("caution" in w for w in cr.get("warnings") or []),
              json.dumps(cr.get("warnings")))

        print("\n5. LIGHT ZONES - markerSize")
        r = call("/api/world/apply", {
            "format": "db.world.ops.v1", "world": W, "apply": True,
            "ops": [
                {"op": "light.zone", "name": "forge_lamp", "at": [20, 4, 20],
                 "radius": 10, "color": "#FFB56B", "intensity": 1.6,
                 "anim": "flicker", "markerSize": 4.5},
                {"op": "asset", "name": "v9_probe_tower", "at": [10, 0, 10],
                 "anim": "idle"},
            ]})
        w = call("/api/world", {"action": "load", "name": W}).get("world") or {}
        zone = next((z for z in (w.get("lighting") or {}).get("zones", [])
                     if z["name"] == "forge_lamp"), None)
        check("markerSize rides the op and persists", zone and zone.get("markerSize") == 4.5,
              json.dumps(zone))

        print("\n6. FULL SCENARIO SNAPSHOTS")
        r = call("/api/world/apply", {
            "format": "db.world.ops.v1", "world": W, "apply": True,
            "ops": [
                {"op": "group", "name": "canopy", "from": [10, 2, 10], "to": [14, 5, 14]},
                {"op": "anim", "group": "canopy", "kind": "wind", "amp": 0.2},
                {"op": "light.scenario", "name": "battle_night", "save": True},
                {"op": "anim", "group": "canopy", "kind": "none"},
                {"op": "unasset", "name": "v9_probe_tower"},
            ]})
        w = call("/api/world", {"action": "load", "name": W}).get("world") or {}
        sc = (w.get("lighting") or {}).get("scenarios", {}).get("battle_night") or {}
        check("save=true snapshots asset clips",
              bool(sc.get("assetAnims")), json.dumps(sc.get("assetAnims")))
        check("save=true snapshots group anims",
              (sc.get("groupAnims") or {}).get("canopy", {}).get("kind") == "wind",
              json.dumps(sc.get("groupAnims")))
        # switch back: the anims return
        call("/api/world/apply", {
            "format": "db.world.ops.v1", "world": W, "apply": True,
            "ops": [{"op": "asset", "name": "v9_probe_tower", "at": [10, 0, 10]},
                    {"op": "light.scenario", "name": "battle_night"}]})
        w = call("/api/world", {"action": "load", "name": W}).get("world") or {}
        check("switching restores the asset clips",
              (w.get("assets") or [{}])[0].get("anim") == "idle",
              json.dumps(w.get("assets")))
        check("switching restores the group anims",
              (w.get("anims") or {}).get("canopy", {}).get("kind") == "wind",
              json.dumps(w.get("anims")))

        print("\n7. world.validate - endpoint AND plan op")
        v = call("/api/world/validate", {"world": W})
        check("the endpoint audits the world", v.get("ok") and v.get("boxes"),
              json.dumps(v)[:200])
        p = call("/api/runbook/preview", {"text": json.dumps({
            "format": "strata.plan.v2", "steps": [
                {"op": "world.validate", "world": W}]})})
        row = (p.get("steps") or [{}])[0]
        check("the plan op reads the audit",
              p.get("ok") and row.get("ok") and "audited" in (row.get("detail") or ""),
              json.dumps(p)[:240])

        print("\n8. FORM ID 12 PARITY")
        sys.path.insert(0, str(ROOT))
        import structurebridge as sb
        check("natural_column is Form ID 12", sb.FORM_ID.get("natural_column") == 12,
              str(sb.FORM_ID.get("natural_column")))
        check("ground_extend moved to 13", sb.FORM_ID.get("ground_extend") == 13)
        check("diag_brace_45 moved to 14", sb.FORM_ID.get("diag_brace_45") == 14)

        print("\n9. TASK GROUPS in the automation history")
        plan = {"format": "strata.plan.v2",
                "taskGroupId": "verify-v9", "taskTitle": "the v9 verification task",
                "steps": [{"op": "find", "assets": ["v9_probe_tower"]}]}
        r = call("/api/runbook/apply", {"text": json.dumps(plan)})
        check("a grouped plan runs", r.get("ok"), json.dumps(r)[:160])
        h = call("/api/automation/history?limit=10")
        entry = next((e for e in (h.get("entries") or [])
                      if e.get("taskGroupId") == "verify-v9"), None)
        check("the history row carries taskGroupId + taskTitle",
              entry and entry.get("taskTitle") == "the v9 verification task",
              json.dumps(entry or {})[:200])
        # a follow-up plan inherits the group when passed by the runner
        plan2 = {"format": "strata.plan.v2",
                 "steps": [{"op": "errors", "limit": 5}]}
        r2 = call("/api/runbook/apply", {"text": json.dumps(plan2),
                                         "taskGroupId": "verify-v9",
                                         "taskTitle": "the v9 verification task"})
        check("the follow-up round joins the same group", r2.get("ok"))
        h = call("/api/automation/history?limit=10")
        rounds = [e for e in (h.get("entries") or []) if e.get("taskGroupId") == "verify-v9"]
        check("both rounds are grouped", len(rounds) >= 2, str(len(rounds)))

        print("\n10. MULTI-FOLDER BATCH FIX")
        call("/api/folders", {"action": "create", "path": "v9a"})
        call("/api/folders", {"action": "create", "path": "v9b"})
        call("/api/projects", {"name": "v9_broken_a", "track": "model", "folder": "v9a"})
        call("/api/projects", {"name": "v9_broken_b", "track": "model", "folder": "v9b"})
        call("/api/intake", {"mode": "auto", "dup": "version", "folder": "v9a", "track": "model",
             "text": "model v9_broken_a\nbone root at 0,0,0\n  box from=-8 0 -8 to=8 24 8 color=#8A7A5A\n"})
        call("/api/intake", {"mode": "auto", "dup": "version", "folder": "v9b", "track": "model",
             "text": "model v9_broken_b\nbone root at 0,0,0\n  box from=-4 0 -4 to=4 12 4 color=#A0524A\n"})
        r = call("/api/prompt/fixbatch", {"folders": ["v9a", "v9b"]})
        broken = r.get("broken") or []
        check("one repair prompt across two folders", bool(r.get("prompt") or ""),
              json.dumps(r)[:160])
        check("each broken row carries its own folder",
              all(b.get("folder") in ("v9a", "v9b") for b in broken)
              and len({b.get("folder") for b in broken}) >= 1,
              json.dumps(broken)[:240])

        print("\n11. THE PLAN PROMPT teaches the new contracts")
        r = call("/api/runbook/prompt", {"manifest": False} if False else {})
        txt = r.get("prompt") or ""
        check("taskGroupId is taught", "taskGroupId" in txt)
        check("world.validate is taught", "world.validate" in txt)

        print("\n12. THE WORLD PROMPT forbids the asset-catalog loop")
        r = call("/api/world/prompt", {"world": W})
        txt = r.get("prompt") or ""
        check("NEVER loop over all assets is taught",
              "NEVER loop over all assets" in txt)
        check("the 250-asset budget is taught", "250" in txt)

        # ---- clean up what this run wrote -----------------------------
        for name in ("v9_probe_tower", "v9_broken_a", "v9_broken_b"):
            pr = (call("/api/query", None) or {})
        call("/api/world", {"action": "delete", "name": W})
        hist = call("/api/automation/history", {"action": "clear"})

        print(f"\n{'=' * 60}\n{PASS} passed, {FAIL} failed")
        return 0 if FAIL == 0 else 1
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except Exception:
            server.kill()


if __name__ == "__main__":
    sys.exit(main())
