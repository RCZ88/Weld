#!/usr/bin/env python3
"""End-to-end test of the 2026.12.5-2 features against a live server.

Covers: favicon/logo routes, /api/paths, export mirror, intake ledger
(database + jsonl file), composite undo/redo of an intake, take-drop undo,
replace-restore undo, resize undo, world while-loop guard, world yoff ops,
and the blockshape GCD helpers.
"""
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path


import re

def _build_key(b):
    """Parse 'YYYY.MM.DD-N' into a sortable tuple - lexical compare says
    '2026.12.15-2' < '2026.12.4-9' because '1' < '4'."""
    m = re.match(r"(\d{4})\.(\d{2})\.(\d{1,2})-(\d+)$", (b or "").strip())
    return tuple(int(x) for x in m.groups()) if m else (0, 0, 0, 0)



BUNDLE = Path(__file__).resolve().parent.parent
WS = Path("/tmp/db_e2e_ws")
PORT = 8932
BASE = f"http://127.0.0.1:{PORT}"

passed, failed = [], []


def check(name, cond, detail=""):
    (passed if cond else failed).append((name, detail))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


def req(method, path, body=None, raw=False):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method)
    if data:
        r.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            b = resp.read()
            return resp.status, (b if raw else (json.loads(b.decode() or "{}")))
    except urllib.error.HTTPError as e:
        b = e.read()
        try:
            return e.code, json.loads(b.decode() or "{}")
        except Exception:
            return e.code, b


def commit_count(pid):
    code, full = req("GET", f"/api/asset/{pid}")
    return len(((full.get("project") or {}).get("commits")) or [])


def head_dsl(pid):
    code, full = req("GET", f"/api/asset/{pid}")
    cs = ((full.get("project") or {}).get("commits")) or []
    return cs[-1].get("dsl", "") if cs else ""


def main():
    import shutil
    shutil.rmtree(WS, ignore_errors=True)
    WS.mkdir(parents=True)
    mirror = Path("/tmp/db_e2e_mirror")
    shutil.rmtree(mirror, ignore_errors=True)

    proc = subprocess.Popen(
        [sys.executable, "studio_server.py", "--port", str(PORT),
         "--workspace", str(WS)],
        cwd=BUNDLE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try:
                code, h = req("GET", "/api/health")
                if code == 200:
                    break
            except Exception:
                time.sleep(0.4)
        else:
            raise RuntimeError("server never came up")

        code, h = req("GET", "/api/health")
        check("health build bumped past 2026.12.4-9", _build_key(h.get("build", "")) >= (2026, 12, 5, 2), str(h))

        # ---- favicon / logo ------------------------------------------------
        code, raw = req("GET", "/favicon.svg", raw=True)
        check("favicon.svg served", code == 200 and raw.startswith(b"<svg"),
              f"{code} {raw[:40]!r}")
        code, raw = req("GET", "/favicon.ico", raw=True)
        check("favicon.ico served", code == 200 and raw[:4] == b"\x00\x00\x01\x00",
              f"{code} {raw[:8]!r}")
        code, raw = req("GET", "/logo.svg", raw=True)
        check("logo.svg served", code == 200 and b"svg" in raw[:200], str(code))

        # ---- paths ---------------------------------------------------------
        code, p = req("GET", "/api/paths")
        check("paths map", code == 200 and p.get("ok") and Path(p["db"]).exists()
              and p["importHistory"].endswith("import_history.jsonl"), str(p)[:120])

        code, r = req("POST", "/api/paths/export-mirror", {"dir": str(mirror)})
        check("export mirror set", r.get("ok"), str(r)[:120])
        code, p2 = req("GET", "/api/paths")
        check("mirror writable flag", p2["exportMirror"]["writable"] is True,
              str(p2["exportMirror"]))

        # ---- seed a compiling asset ----------------------------------------
        doc = ('model "tower_test"\nbone body\n'
               'box "base" from=(0,0,0) to=(16,32,16) colour "#8899aa"\n')
        code, mk = req("POST", "/api/projects", {"name": "tower_test", "track": "model",
                                                 "source": doc})
        pid = next((k for k, v in (mk.get("projects") or {}).items()
                    if v.get("name") == "tower_test"), None)
        check("seed asset created", bool(pid), str(mk)[:200])

        # ---- AI take + undo -------------------------------------------------
        take = doc.replace("to=(16,32,16)", "to=(16,48,16)")
        code, tr = req("POST", "/api/compile", {"projectId": pid, "rawAiResponse": take,
                                                "mode": "edit", "userPrompt": "taller"})
        check("take compiles", tr.get("ok"), str(tr)[:120])
        code, us = req("GET", "/api/undo/state")
        check("journal recorded the take", us["undo"]["canUndo"]
              and "take" in us["undo"]["undoLabel"], str(us))
        check("take commit landed", commit_count(pid) == 2, str(commit_count(pid)))
        code, u1 = req("POST", "/api/undo")
        check("take undo ok", u1.get("ok"), str(u1)[:160])
        check("take undo dropped the commit", commit_count(pid) == 1,
              str(commit_count(pid)))
        code, r1 = req("POST", "/api/redo")
        check("take redo re-applied", r1.get("ok"), str(r1)[:160])
        check("take redo restored the revision", commit_count(pid) == 2,
              str(commit_count(pid)))
        req("POST", "/api/undo")   # back to one commit for a clean slate

        # ---- intake round + ledger + composite undo/redo --------------------
        paste = ('## tower_a\n'
                 'model "tower_a"\nbone body\n'
                 'box "b" from=(0,0,0) to=(12,24,12) colour "#aa4455"\n'
                 '## mug_b\n'
                 'model "mug_b"\nbone body\n'
                 'box "c" from=(2,0,2) to=(14,10,14) colour "#44aa66"\n')
        code, ir = req("POST", "/api/intake", {"text": paste, "mode": "auto",
                                               "dup": "version", "folder": "e2e",
                                               "signature": {"by": "e2e-bot", "chat": "chat-9"}})
        made = [r for r in (ir.get("intake") or []) if r.get("projectId")]
        check("intake filed 2 docs", len(made) == 2,
              json.dumps(ir.get("intake"))[:240])

        code, ih = req("GET", "/api/intake/history")
        ints = ih.get("intakes") or []
        check("intake ledger row", len(ints) >= 1
              and ints[0]["counts"].get("newAssets") == 2
              and (ints[0].get("signature") or {}).get("by") == "e2e-bot",
              str(ih)[:220])
        jl = WS / "import_history.jsonl"
        check("import_history.jsonl written", jl.exists() and len(
            json.loads(jl.read_text().splitlines()[-1])["results"]) == 2, str(jl.exists()))

        names_after = {v.get("name") for v in (ir.get("projects") or {}).values()}
        check("intake assets present", {"tower_a", "mug_b"} <= names_after,
              str(names_after))

        code, u3 = req("POST", "/api/undo")
        check("intake undo ok", u3.get("ok"), str(u3)[:160])
        names_undo = {v.get("name") for v in (u3.get("projects") or {}).values()}
        check("intake undo removed created assets",
              "tower_a" not in names_undo and "mug_b" not in names_undo,
              str(names_undo))
        code, r3 = req("POST", "/api/redo")
        check("intake redo re-filed", r3.get("ok")
              and "tower_a" in {v.get("name") for v in (r3.get("projects") or {}).values()},
              str(r3)[:160])
        req("POST", "/api/undo")   # leave the library as it was

        # ---- replace + undo -------------------------------------------------
        repl = doc.replace("#8899aa", "#ffee22")
        code, rp = req("POST", "/api/intake", {"text": repl, "mode": "auto",
                                               "dup": "replace"})
        check("replace filed", any(r.get("route") == "replace"
                                   for r in (rp.get("intake") or [])),
              json.dumps(rp.get("intake"))[:160])
        check("replace changed the head", "#ffee22" in head_dsl(pid),
              head_dsl(pid)[:80])
        code, u5 = req("POST", "/api/undo")
        check("replace undo ok", u5.get("ok"), str(u5)[:160])
        check("replace undo restored the colour", "#8899aa" in head_dsl(pid),
              head_dsl(pid)[:80])
        code, u6 = req("POST", "/api/redo")
        check("replace redo re-replaced", u6.get("ok")
              and "#ffee22" in head_dsl(pid), head_dsl(pid)[:80])
        code, u6b = req("POST", "/api/undo")   # restore the original colour
        check("second replace undo ok", u6b.get("ok"), str(u6b)[:120])

        # ---- resize + undo ---------------------------------------------------
        code, rs = req("POST", "/api/assets/resize", {"ids": [pid], "factor": 0.5})
        check("resize ok", rs.get("ok"), str(rs.get("resize"))[:160])
        check("resize filed a take", commit_count(pid) == 2, str(commit_count(pid)))
        code, u7 = req("POST", "/api/undo")
        check("resize undo ok", u7.get("ok"), str(u7)[:160])
        check("resize undo dropped the scaled take", commit_count(pid) == 1,
              str(commit_count(pid)))

        # ---- mirror an export ------------------------------------------------
        code, full = req("GET", f"/api/asset/{pid}")
        cs = ((full.get("project") or {}).get("commits")) or []
        head_id = cs[-1]["id"] if cs else None
        code, raw = req("GET", f"/api/export/{pid}/{head_id}/obj", raw=True)
        check("single export downloads", code == 200, f"{code} {raw[:80]!r}")
        mirrored = [f.name for f in mirror.glob("*")]
        check("export mirrored to disk", len(mirrored) >= 1, str(mirrored))

        # ---- world loop guard ------------------------------------------------
        bad_world = json.dumps({
            "format": "db.world.ops.v1", "name": "loopy", "size": [64, 64, 64],
            "ops": [{"op": "let", "var": "$i", "value": 0},
                    {"op": "while", "cond": "$i >= 0",
                     "body": [{"op": "let", "var": "$i", "value": "$i + 1"},
                              {"op": "place", "at": [1, 1, 1],
                               "block": {"form": "cube", "mat": "stone"}}]}],
        })
        code, wr = req("POST", "/api/world/apply", dict(
            json.loads(bad_world), apply=False, save=False))
        guarded = ("while ran past" in json.dumps(wr)) or (wr.get("ok") is False)
        check("world while-loop guarded", guarded, str(wr)[:240])

        # ---- world yoff ops ---------------------------------------------------
        good_world = json.dumps({
            "format": "db.world.ops.v1", "name": "flush", "size": [64, 64, 64],
            "ops": [
                {"op": "place", "at": [3, 1, 3], "block": {"form": "slab_half", "mat": "stone"}},
                {"op": "place", "at": [3, 1, 4], "block": {"form": "cube", "mat": "wood",
                                                           "yoff": 0.5}},
                {"op": "place", "at": [4, 1, 4], "block": {"form": "slab_half", "mat": "wood",
                                                           "yoff": 0.5}},
            ],
        })
        code, wr2 = req("POST", "/api/world/apply", dict(
            json.loads(good_world), apply=True, save=True))
        txt = json.dumps(wr2)
        check("world ops honour yoff", wr2.get("ok") and "yoff" in txt, txt[:240])

        # ---- GCD helpers ------------------------------------------------------
        sys.path.insert(0, str(BUNDLE))
        from studio.blockshape import gcd_eighths, stacking_grid_eighths, \
            stacking_contract_text
        check("gcd(8,4,2)=2", gcd_eighths([8, 4, 2]) == 2)
        check("stacking grid all-core = 2", stacking_grid_eighths() == 2)
        check("stacking contract text", "greatest common divisor"
              in stacking_contract_text())

        # ---- batch-fix prompt for a selection ---------------------------------
        code, fx = req("POST", "/api/prompt/fixbatch",
                       {"projectIds": [pid], "includeSource": False})
        check("fixbatch selection prompt", bool(fx.get("prompt")) or fx.get("count") == 0,
              str(fx)[:120])

        code, uj = req("GET", "/api/undo/history")
        check("journal history view", uj.get("ok")
              and len(uj.get("entries") or []) >= 1, str(uj)[:120])

        print(f"\n== {len(passed)} passed, {len(failed)} failed ==")
        if failed:
            for name, detail in failed:
                print("  FAILED:", name, "--", detail[:220])
            sys.exit(1)
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    main()
