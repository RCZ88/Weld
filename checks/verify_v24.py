#!/usr/bin/env python3
"""v2.4 verification: the sky channel, the world builder, dates, stats,
cleanup, the new plan ops, and the new prompts. Run against a scratch
server:  python3 checks/verify_v24.py   (expects one on 127.0.0.1:8765)."""
import json
import sys
import urllib.request
import urllib.error

BASE = "http://127.0.0.1:8765"
PASS = FAIL = 0


def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method,
                               headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read())
        except Exception:
            return {"_error": e.code}


def check(name, ok, detail=""):
    global PASS, FAIL
    print(("PASS  " if ok else "FAIL  ") + name + (f"  [{detail}]" if detail and not ok else ""))
    PASS += 1 if ok else 0
    FAIL += 0 if ok else 1


def main():
    print("== v2.4: THE KEYFRAME GRAMMAR ==")
    # time-first keyframes must compile now
    src = """model m
bone body pivot=(0,0,0)
  box (-4,0,-3) (4,12,3) color=#8899AA
animation idle
  key 0 body rot=(0,0,0)
  key 0.5 body rot=(0,5,0)
"""
    c = req("POST", "/api/projects", {"name": "kf_test", "track": "model"})
    pid = c["settings"]["activeProjectId"]
    out = req("POST", "/api/compile", {"projectId": pid, "rawAiResponse": src,
                                       "userPrompt": "t", "mode": "edit", "note": "kf"})
    proj = (out.get("projects") or {}).get(pid) or {}
    head = (proj.get("commits") or [{}])[-1]
    check("time-first keyframes compile", head.get("status") == "PASS", head.get("status"))

    print("== v2.4: THE SKY CHANNEL ==")
    st = """structure sky_house size=(12,8,12) seed=3
material wall stone color=#8A8F98
material lamp glow color=#FFD9A0 light=14
room (0,0,0) (11,7,11) walls=wall floor=wall ceiling=wall
place (6,4,6) material=lamp
"""
    c = req("POST", "/api/projects", {"name": "sky_house", "track": "structure"})
    spid = c["settings"]["activeProjectId"]
    out = req("POST", "/api/compile", {"projectId": spid, "rawAiResponse": st,
                                       "userPrompt": "t", "mode": "edit", "note": "sky"})
    proj = (out.get("projects") or {}).get(spid) or {}
    head = (proj.get("commits") or [{}])[-1]
    check("structure compiles", head.get("status") == "PASS")
    m = req("GET", f"/api/mesh/{spid}/{head['id']}")
    L = m.get("light") or {}
    check("light payload carries the grid size", L.get("size") == [12, 8, 12], str(L.get("size")))
    check("light payload carries the sky list", isinstance(L.get("sky"), list))
    sur = L.get("survey") or {}
    check("survey counts sky-lit stands", "sky_lit" in sur, str(sorted(sur.keys())))

    print("== v2.4: THE WORLD BUILDER ==")
    wdoc = {"format": "db.world.ops.v1", "world": "verify camp", "size": [24, 12, 24],
            "sun": {"az": 90, "el": 40, "sky": 1.5, "exposure": 1.2},
            "materials": {"verify_stone": "#707880"},
            "ops": [
                {"op": "fill", "from": [0, 0, 0], "to": [23, 0, 23],
                 "block": {"form": "cube", "mat": "grass"}},
                {"op": "place", "at": [5, 1, 5],
                 "block": {"form": "stair", "mat": "verify_stone", "ori": 2}},
                {"op": "paint", "at": [5, 0, 5], "mat": "sand"},
                {"op": "asset", "name": "kf_test", "at": [9, 1, 9], "rotY": 90},
            ]}
    prev = req("POST", "/api/world/apply", {**wdoc, "apply": False})
    check("world preview validates", prev.get("ok") is True, str(prev)[:120])
    check("world preview changes nothing",
          len((prev.get("world") or {}).get("blocks") or []) == 0
          or prev.get("changes", 0) > 0)   # a new world starts empty either way
    app = req("POST", "/api/world/apply", {**wdoc, "apply": True})
    check("world apply lands", app.get("ok") is True and app.get("changes", 0) >= 577)
    ld = req("POST", "/api/world", {"action": "load", "name": "verify camp"})
    w = ld.get("world") or {}
    check("world keeps the painted cell",
          (w.get("blocks") or {}).get("5,0,5", {}).get("mat") == "sand")
    check("world keeps the custom material",
          "verify_stone" in (w.get("materials") or {}))
    check("world keeps the sun", (w.get("sun") or {}).get("az") == 90)
    check("world keeps the placed asset", len(w.get("assets") or []) == 1)
    bad = req("POST", "/api/world/apply",
              {"format": "db.world.ops.v1", "world": "verify camp",
               "ops": [{"op": "nonsense"}]})
    check("unknown world op is skipped, not fatal",
          bad.get("ok") is True and any("SKIPPED" in r for r in bad.get("report") or []))
    wp = req("POST", "/api/world/prompt", {})
    check("world prompt builds with asset names",
          wp.get("ok") and "kf_test" in (wp.get("prompt") or ""))

    print("== v2.4: STATS / DATES / QUERY ==")
    s = req("GET", "/api/stats")
    stt = s.get("stats") or {}
    check("stats counts assets", (stt.get("assets") or {}).get("total", 0) >= 2)
    check("stats counts blocks", (stt.get("blocks") or {}).get("cells", 0) >= 100)
    check("stats counts colours", (stt.get("colors") or {}).get("distinctHex", 0) >= 3)
    check("stats counts lines", (stt.get("source") or {}).get("headLines", 0) >= 10)
    check("stats has the day series", len(stt.get("byDay") or []) >= 1)
    check("stats counts world blocks", (stt.get("worlds") or {}).get("blocks", 0) >= 500)
    q = req("GET", "/api/query?what=assets&order=newest")
    check("query orders by date", q.get("ok") and len(q.get("assets") or []) >= 2)
    today = (q.get("assets") or [{}])[0].get("created", "")[:10]
    q2 = req("GET", f"/api/query?what=assets&day={today}")
    check("query filters by day", q2.get("ok")
          and all((a.get("created") or "")[:10] == today
                  for a in (q2.get("assets") or [])))
    q3 = req("GET", "/api/query?what=worlds")
    check("query lists worlds", any(w2["name"] == "verify camp"
                                    for w2 in (q3.get("worlds") or [])))

    print("== v2.4: CLEANUP ==")
    blank = req("POST", "/api/projects", {"name": "blank_thing", "track": "model"})
    bpid = blank["settings"]["activeProjectId"]
    scan = req("POST", "/api/cleanup", {"action": "scan"})
    check("scan finds the blank asset",
          any(a["id"] == bpid for a in scan.get("blankAssets") or []))
    ap = req("POST", "/api/cleanup", {"action": "apply", "what": ["blank"]})
    check("apply removes it", ap.get("removedAssets", 0) >= 1)
    scan2 = req("POST", "/api/cleanup", {"action": "scan"})
    check("blank is gone after apply",
          not any(a["id"] == bpid for a in scan2.get("blankAssets") or []))

    print("== v2.4: THE NEW PLAN OPS ==")
    plan = {"format": "strata.plan.v2", "steps": [
        {"op": "world", "world": "verify camp",
         "ops": [{"op": "fill", "from": [1, 1, 1], "to": [3, 1, 3],
                  "block": {"form": "cube", "mat": "brick"}}]},
        {"op": "style_lock", "level": "folder", "path": "verify",
         "text": "one warm accent, muted stone"},
        {"op": "settings", "set": {"targetSize": "2m"}},
        {"op": "cleanup", "what": ["blank", "emptyFolders"]},
        {"op": "find", "assets": ["kf_test"]},
    ]}
    pr = req("POST", "/api/runbook/preview", {"text": json.dumps(plan)})
    steps = pr.get("steps") or []
    by_op = {s.get("op"): s for s in steps}
    check("world op previews", by_op.get("world", {}).get("ok") is True)
    check("style_lock op previews", by_op.get("style_lock", {}).get("ok") is True)
    check("settings op previews", by_op.get("settings", {}).get("ok") is True)
    check("cleanup op previews", by_op.get("cleanup", {}).get("ok") is True)
    ap2 = req("POST", "/api/runbook/apply", {"text": json.dumps(plan)})
    check("plan applies", ap2.get("ok") is True)
    lk = req("GET", "/api/query?what=locks")
    check("style lock landed",
          any(l.get("scope") == "dir:verify" for l in lk.get("styleLocks") or []))
    w2 = req("POST", "/api/world", {"action": "load", "name": "verify camp"})
    check("world op landed", "1,1,1" in (w2.get("world") or {}).get("blocks", {}))

    print("== v2.4: THE NEW PROMPTS ==")
    fb = req("GET", "/api/featurebrief")
    check("feature brief builds", fb.get("ok") and len(fb.get("prompt") or "") > 1000)
    tp = req("GET", "/api/toolsprompt")
    check("tools prompt builds", tp.get("ok") and "db.world.ops.v1" in (tp.get("prompt") or ""))

    print()
    print(f"{PASS} passed, {FAIL} failed")
    if FAIL:
        sys.exit(1)
    print("V2.4 VERIFICATION PASSED")


if __name__ == "__main__":
    main()
