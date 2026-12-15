#!/usr/bin/env python3
"""E2E for build 2026.12.5-3 — the new endpoints, over a live server.

Run:  python3 checks/e2e_test_2026.12.5-3.py [port]

Covers what this build added:
  1. /api/prompt/editbatch        the CUSTOM EDIT round (instruction-driven)
  2. /api/folder/preview          the WHAT-WILL-APPLY card data
  3. /api/settings/ai             db.settings.v1 read
  4. /api/settings/ai/apply       db.settings.v1 apply (good + refused rows)
  5. /api/prompt/settings         the one AI settings prompt (whole + one section)
  6. /api/animate/prompt-batch missingOnly — the catch-up round
  7. the folder/anim-lock round trip the catch-up judges against
"""
import json
import sys
import urllib.request


import re

def _build_key(b):
    """Parse 'YYYY.MM.DD-N' into a sortable tuple - lexical compare says
    '2026.12.15-2' < '2026.12.4-9' because '1' < '4'."""
    m = re.match(r"(\d{4})\.(\d{2})\.(\d{1,2})-(\d+)$", (b or "").strip())
    return tuple(int(x) for x in m.groups()) if m else (0, 0, 0, 0)



BASE = f"http://127.0.0.1:{sys.argv[1] if len(sys.argv) > 1 else 8765}"
PASS = FAIL = 0


def call(path, body=None, method=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        BASE + path, data=data,
        headers={"Content-Type": "application/json"},
        method=method or ("POST" if data is not None else "GET"))
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        # the studio refuses bad requests as {ok: false, error: ...} with a
        # 400 - that is a valid answer for the refusal checks below.
        try:
            return json.loads(e.read().decode())
        except Exception:
            return {"ok": False, "error": str(e)}


def check(name, ok, why=""):
    global PASS, FAIL
    print(("  PASS  " if ok else "  FAIL  ") + name + (f" — {why}" if why and not ok else ""))
    PASS, FAIL = PASS + (1 if ok else 0), FAIL + (0 if ok else 1)


def main():
    print("== health ==")
    h = call("/api/health")
    check("health reports the current build (>= 2026.12.5-3)", _build_key(h.get("build", "")) >= (2026, 12, 5, 3), str(h.get("build")))

    # A compiling model with clips, filed into a folder the lock covers.
    # The name is unique per run: the intake refuses name collisions on
    # dup="new" with a needsDecision round (the operator decides per name),
    # and a re-run against a seeded library must not collide with itself.
    import time
    suffix = str(int(time.time()))[-6:]
    model_name = f"e2e53_mob_{suffix}"
    src = f"""model {model_name}
  bone body pivot=(0,8,0)
    box from=(-4,0,-3) to=(4,10,3) color=#3a4a3f
  bone arm_r pivot=(4,10,0) parent=body
    box from=(4,8,-1) to=(7,14,1) color=#4a5a4f
  animation "idle" loop=true
    key body t=0 pos=(0,0,0)
    key body t=1 pos=(0,0.4,0)
    key body t=2 pos=(0,0,0)
"""
    print("== seed ==")
    r = call("/api/intake", {"text": src, "mode": "auto",
                             "dup": "new", "folder": "e2e53", "track": "model"})
    pid = next((row.get("projectId") for row in (r.get("intake") or [])
                if row.get("status") == "PASS"), None)
    check("seed model compiles + files", bool(pid), json.dumps(r.get("intake") or r.get("collisions") or [])[:200])

    print("== 1. the CUSTOM EDIT round ==")
    try:
        r = call("/api/prompt/editbatch", {"projectIds": [pid], "instruction": ""})
        check("empty instruction is refused", not r.get("ok"), str(r)[:80])
    except Exception as exc:
        check("empty instruction is refused", "instruction" in str(exc).lower())
    r = call("/api/prompt/editbatch", {"projectIds": [pid],
                                        "instruction": "give every mob glowing amber eyes"})
    check("edit batch builds a prompt", bool(r.get("prompt")) and r.get("count") == 1,
          f"count={r.get('count')}")
    check("the instruction rides the prompt", "glowing amber eyes" in r["prompt"])
    check("the asset's source rides the prompt", model_name in r["prompt"])
    check("the grammar rides the prompt", "GRAMMAR" in r["prompt"])
    r = call("/api/prompt/editbatch", {"projectIds": [], "instruction": "x"})
    check("no selection is refused", not r.get("ok"), str(r)[:80])

    print("== 2. the folder preview ==")
    r = call("/api/folder/preview", {"folder": "e2e53"})
    check("preview answers the folder", r.get("ok") and r.get("folder") == "e2e53")
    check("preview carries the lock ladder", isinstance((r.get("locks") or {}).get("chain"), list))
    check("preview carries animLock", "clips" in (r.get("animLock") or {}))
    check("preview carries scoped defaults ladders", isinstance(r.get("defaults"), dict))
    check("preview carries export formats", "model" in (r.get("exportFormats") or {}))

    print("== 3. db.settings.v1 read ==")
    r = call("/api/settings/ai", {})
    doc = r.get("doc") or {}
    check("doc declares the format", doc.get("format") == "db.settings.v1")
    sections = {s["section"] for s in doc.get("sections", [])}
    check("engine + mirror always present",
          {"engine", "exportMirror"} <= sections, str(sections))
    r = call("/api/settings/ai", {"sections": ["exportFormats"]})
    check("section narrowing works",
          all(s["section"] in ("exportFormats",) for s in r["doc"]["sections"]))

    print("== 4. db.settings.v1 apply ==")
    r = call("/api/settings/ai/apply", {"doc": {
        "format": "db.settings.v1",
        "sections": [
            {"section": "targetSize", "scope": "dir:e2e53", "value": "24"},
            {"section": "bogus", "scope": "global", "value": {}},
            {"section": "engine", "scope": "dir:e2e53", "value": {}},
        ]}})
    applied = {(a["section"], a["scope"]) for a in r.get("applied", [])}
    refused = {(x.get("section")) for x in r.get("refused", [])}
    check("the good row applies", ("targetSize", "dir:e2e53") in applied)
    check("the bogus section is refused", "bogus" in refused)
    check("engine refuses a non-global scope", "engine" in refused)
    # a pasted fenced answer parses too
    r = call("/api/settings/ai/apply", {"doc": '```json\n{"format":"db.settings.v1","sections":[{"section":"blockshape","scope":"dir:e2e53","value":{"on":true}}]}\n```'})
    check("a fenced paste applies", ("blockshape", "dir:e2e53")
          in {(a["section"], a["scope"]) for a in r.get("applied", [])})

    print("== 5. the settings AI prompt ==")
    r = call("/api/prompt/settings", {"focus": "jpg textures everywhere"})
    check("whole prompt builds", bool(r.get("prompt")) and "db.settings.v1" in r["prompt"])
    check("prompt teaches the scopes", "dir:" in r["prompt"])
    r = call("/api/prompt/settings", {"sections": ["nope"]})
    check("unknown section is refused", not r.get("ok"))

    print("== 6. the missing-animation catch-up round ==")
    # A folder lock requiring a clip the model does not have.
    r = call("/api/anim-lock/set", {"scope": "dir:e2e53", "clips": [
        {"name": "idle", "desc": "the breathing loop"},
        {"name": "death", "desc": "collapse and fade"}], "notes": ""})
    check("folder lock saves", r.get("ok"))
    cov = call("/api/animate/coverage", {"assets": [pid]})
    row = next((a for a in cov.get("assets", []) if a.get("id") == pid), {})
    check("coverage sees the missing clip", row.get("missing") == ["death"], str(row.get("missing")))
    # missingOnly prompt: only the missing clip is wanted.
    r = call("/api/animate/prompt-batch", {"assets": [pid], "missingOnly": True})
    check("catch-up prompt builds", bool(r.get("prompt")))
    check("catch-up asks for exactly the missing clip",
          "CLIPS WANTED: death" in r["prompt"] and "CLIPS WANTED: idle" not in r["prompt"])
    check("catch-up says not to resend what exists",
          "do NOT resend" in r["prompt"])
    check("the rig's real bones ride it", "arm_r" in r["prompt"])

    print("== 7. the whole-model catch-up completes ==")
    idle_only = """animation "death" loop=false
  key body t=0 pos=(0,0,0)
  key body t=0.4 pos=(0,-6,0)
"""
    r = call("/api/animate/apply", {"projectId": pid, "text": idle_only})
    head = ((r.get("projects") or {}).get(pid) or {}).get("commits", [{}])[-1]
    check("the missing clip merges + compiles", head.get("status") == "PASS", str(head.get("status")))
    cov = call("/api/animate/coverage", {"assets": [pid]})
    row = next((a for a in cov.get("assets", []) if a.get("id") == pid), {})
    check("coverage now complete", row.get("complete") is True, str(row.get("missing")))
    r = call("/api/animate/prompt-batch", {"assets": [pid], "missingOnly": True})
    check("nothing missing → empty catch-up", r.get("count") == 0 and not r.get("prompt"))

    print(f"\n{PASS} passed, {FAIL} failed")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main()
