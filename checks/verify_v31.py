#!/usr/bin/env python3
"""Verify the 2026.12.6-1 features end to end.

Boots the real studio server on a scratch port + scratch workspace, drives
it over HTTP exactly like the browser does, and proves every contract of
this round:

  1.  THE INTAKE JOB: a paste of 3+ documents goes through
      /api/intake/job, the status polls report done_n / total / the
      current document's name while the round runs, and the finished job
      carries the same boot payload the direct route returns (intake
      rows, PASS verdicts). A duplicate-name round still returns
      needsDecision through the job.
  2.  THE DIRECT ROUTE STILL EXISTS: /api/intake works exactly as
      before for the small pastes the UI keeps on it.
  3.  THE UI CONTRACT (static source checks): the header carries no
      AUTOMATE door, no PROMPTS key and no 2D_ORTHO button (one home
      per feature - the slab's PROMPTS tab owns prompts, the strip's
      own pill owns the ortho round); the status pill is dot-only on a
      pass (no VERIFIED text); the asset name is double-click
      editable; the tabs bar is a fixed corner window whose wheel
      handler turns vertical motion into scrollLeft; the hardware
      card's zeros bug is fixed (window.HW exported) and the PROFILER
      window exists; the dock's clip chip opens the clip picker; the
      idle throttle reports itself; the export job HUD starts at 3.

Usage:  python checks/verify_v31.py [port]
Exit 0 = every check passed.
"""

import json
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8793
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


def call(path, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def source(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def main():
    global PASS, FAIL
    tmp = Path(tempfile.mkdtemp(prefix="db-v31-"))
    server = subprocess.Popen(
        [sys.executable, str(ROOT / "studio_server.py"),
         "--port", str(PORT), "--workspace", str(tmp / "ws")],
        cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try:
                with urllib.request.urlopen(BASE + "/api/health", timeout=1):
                    break
            except Exception:
                time.sleep(0.25)
        else:
            print("the server never came up")
            return 1

        print("THE INTAKE JOB")
        towers = "\n\n".join(
            f'## t{i}\nmodel "v31_tower_{i}"\n'
            f"bone trunk pivot=(0,0,0)\n"
            f"  box from=(-{i},0,-{i}) to=({i},{4+i},{i}) color=#6b5a3e\n"
            f"bone crown pivot=(0,{4+i},0) parent=trunk\n"
            f"  box from=(-{i + 1},{4 + i},-{i + 1}) to=({i + 1},{6 + i},{i + 1}) color=#3e6b4f"
            for i in range(1, 4))
        start = call("/api/intake/job", "POST", {
            "text": towers, "mode": "assets", "folder": "v31",
            "track": "model", "dup": "copy",
            "signature": {"by": "v31 check"}})
        check("the job route starts and returns a job id",
              bool(start.get("ok")) and bool(start.get("job")), str(start)[:120])
        jid = start.get("job", "")
        seen, result = [], None
        for _ in range(80):
            st = call(f"/api/intake/job/status?job={jid}")
            seen.append((st.get("done"), st.get("done_n"),
                         st.get("total"), st.get("current")))
            if st.get("done"):
                if st.get("failed"):
                    break
                result = st.get("result")
                break
            time.sleep(0.15)
        check("the job finished and returned the boot payload",
              result is not None and isinstance(result.get("intake"), list),
              str(seen[-1])[:120] if seen else "no polls")
        rows = {r.get("name"): r.get("status")
                for r in (result or {}).get("intake", [])}
        check("all three documents filed and compiled PASS",
              rows == {f"v31_tower_{i}": "PASS" for i in (1, 2, 3)}, str(rows))
        total_seen = {s[2] for s in seen}
        check("the polls carried the real total (3) and the document names",
              3 in total_seen
              and any(s[3] and "v31_tower" in str(s[3]) for s in seen),
              str(total_seen))

        print("THE DIRECT ROUTE (small pastes stay on it)")
        small = call("/api/intake", "POST", {
            "text": 'model "v31_single"\nbone b pivot=(0,0,0)\n'
                    '  box from=(-1,0,-1) to=(1,3,1) color=#8a7a5e',
            "mode": "assets", "folder": "v31", "track": "model"})
        check("a single document still files directly",
              small.get("ok") and not small.get("needsDecision")
              and any(r.get("name") == "v31_single"
                      and r.get("status") == "PASS"
                      for r in small.get("intake", [])),
              str(small)[:120])

        print("THE JOB ROUTE CARRIES needsDecision (duplicates)")
        dup = call("/api/intake/job", "POST", {
            "text": 'model "v31_single"\nbone b pivot=(0,0,0)\n'
                    '  box from=(-1,0,-1) to=(1,3,1) color=#8a7a5e',
            "mode": "auto", "folder": "v31", "track": "model", "dup": "ask"})
        jid2 = dup.get("job", "")
        res2 = None
        for _ in range(60):
            st = call(f"/api/intake/job/status?job={jid2}")
            if st.get("done"):
                res2 = st.get("result")
                break
            time.sleep(0.15)
        check("the duplicate round comes back as needsDecision",
              bool((res2 or {}).get("needsDecision"))
              and bool((res2 or {}).get("collisions")),
              str((res2 or {}).get("collisions"))[:120])

        print("THE UI CONTRACT (static source checks)")
        idx = source("ui/index.html")
        hw = source("ui/js/62-hw-stats.js")
        sb = source("ui/js/09-stage-bar.js")
        win = source("ui/js/73-windows.js")
        prof = source("ui/js/83-profiler.js")
        clip = source("ui/js/82-clip-picker.js")
        exj = source("ui/js/80-export-jobs.js")
        intake = source("ui/js/25-intake.js")
        render = source("ui/js/15-render.js")
        wiring = source("ui/js/17-wiring.js")

        check("the header carries no AUTOMATE door",
              'id="top-automate-btn"' not in idx)
        check("the header carries no PROMPTS key (the slab tab owns it)",
              "prompt-palette-btn" not in source("ui/js/53-prompt-palette.js")
              and "prompt-palette-door" in source("ui/js/53-prompt-palette.js"))
        check("the header carries no 2D_ORTHO button",
              'id="toggle-2d-ortho-btn"' not in idx)
        check("the header's status pill says nothing on a pass (dot only)",
              # The HEADER pill's text is emptied on a pass. The words
              # live on where they carry information the dot cannot:
              # the asset CARDS in the library (per-row badges) and the
              # collapsed-dock pill.
              "sText.textContent = ''" in render
              and ">WATERTIGHT</span>" not in idx
              and ">VERIFIED</span>" not in idx)
        check("the asset name is double-click editable in the top console",
              "dblclick" in wiring and "header-project-name" in wiring
              and "/api/projects/" in wiring)
        check("the tabs bar is a fixed corner window with a plain-wheel scroll",
              "scrollLeft += (ev.deltaY" in win
              and "document.body.appendChild(bar)" in win
              and "bottom-dock-content" not in
              win.split("function dbTabPlace")[1].split("function dbTabRender")[0])
        check("the hardware card's window.HW is exported (the zeros bug)",
              "window.HW = HW" in hw)
        check("THE PROFILER window exists with heap, lag, freezes, quality",
              "profiler-modal" in prof and "prof-heap-now" in prof
              and "prof-lag-med" in prof and "prof-lt-log" in prof
              and "prof-scale-row" in prof)
        check("the idle throttle reports itself and the FPS chip says idle",
              "window.__stageIdle" in sb and "__stageIdle" in hw
              and "FPS · idle" in hw)
        check("preserveDrawingBuffer is off (thumbnails re-render instead)",
              "preserveDrawingBuffer: false" in source("ui/js/05-stage-core.js"))
        check("the dock's clip chip opens the clip picker",
              'id="anim-chip-btn"' in idx and "wireStageClipChip" in clip)
        check("the export job HUD starts at 3 assets",
              "EXPORT_JOB_MIN_ASSETS = 3" in exj)
        check("the intake uses the job route for real batches",
              "INTAKE_JOB_MIN_DOCS" in intake and "/api/intake/job" in intake)

        print("THE FROZEN STYLESHEET")
        sheet = source("ui/css/studio.tailwind.css")
        check("the regenerated sheet knows this build's utilities",
              "cursor-text" in sheet and "outline-none" in sheet)

    finally:
        server.terminate()
        try:
            server.wait(timeout=10)
        except Exception:
            server.kill()
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)

    print(f"\n{PASS} passed, {FAIL} failed")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
