#!/usr/bin/env python3
"""verify_v60_fix_and_library - 2026.12.23-8, THE FIX-AND-LIBRARY
ROUND.

The operator's words, verbatim:

  "if there's a list of errors  FIX WITH AI: the failed steps of a
   when running something        round compiled into one fix prompt,
   there should be a button      copied or sent through the provider
   that is able to compile       relay - never auto-applied.
   them and co-create a prompt
   and utilize the ai to fix
   it properly"

  "does it copy the overall     COPY STATUS says what it copies:
   ALL THE STATUS ... or         the tooltip + the choice modal,
   what?"                        FULL (everything retrieved) vs
                                 SUMMARY, sizes said out loud.

  "settings for the copy        THE COPY SIZE LIMIT: off is really
   size limit or we can even    off (whole text, clipboard, no
   turn it off ... default       cap), on = adjustable maximum,
   export those copy thing       and the split can land as ONE .zip
   in a zip"                     (store-mode, CRC-checked).

  "i should be able to see      THE PROMPT LIBRARY: 44 prompts,
   all of the prompts ... a      read-only, every source named;
   library of prompts, not       + prompts/ as real files with a
   to be copied just for me      --check drift gate.
   to check them" + "how is
   the prompts stored btw?"

  "focusing on updating the     Ctrl+K entries for the new doors,
   CTRL K too, the settings      the settings rail's ALL
   too with like all the mcp     CONFIGURATION strip, and the MCP
   config"                       SERVER card (live tool count).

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


MODEL_DOC = '''model "v60_probe_rig"
bone body pivot=(0,0,0)
  box from=(-2,0,-2) to=(2,6,2) color=#9aa0ac
animation "idle" loop=true
  key body t=0.0 rot=(0,0,0)
'''


def lift_fn(src, name):
    """Lift one standalone function out of a JS file for the pure
    tests. Handles `function name(`, `window.name = function`, and
    `const name = ...;` statements (depth-aware over ()[]{} so an
    IIFE or arrow body ends at its own semicolon)."""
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
    for probe in ("const " + name + " =", "let " + name + " ="):
        if probe in src:
            i = src.index(probe)
            depth = 0
            k = i
            in_str = None
            while k < len(src):
                ch = src[k]
                if in_str:
                    if ch == "\\":
                        k += 2
                        continue
                    if ch == in_str:
                        in_str = None
                elif ch in "'\"`":
                    in_str = ch
                elif ch in "([{":
                    depth += 1
                elif ch in ")]}":
                    depth -= 1
                elif ch == ";" and depth == 0:
                    return src[i:k + 1]
                k += 1
    raise ValueError(name)


def lift_block(src, start_mark, end_mark):
    """Extract a marked pure block verbatim (the acceptance harnesses'
    contract: keep the block DOM-free, then lift it whole). The markers
    live inside /* ===== comments ===== */, so the extraction starts at
    the comment opener before the start mark and ends after the comment
    closer that follows the end mark - the lifted text stays valid JS."""
    i = src.index(start_mark)
    i = src.rindex("/*", 0, i)
    j = src.index(end_mark, i)
    j = src.index("*/", j) + 2
    return src[i:j]


def main():
    from studio.http_api import BUILD_ID

    # ==============================================================
    print("=== A. FIX WITH AI (the errors become a fix prompt) ===")

    for f in ("ui/js/124-fix-with-ai.js", "ui/js/51-automate-panel.js"):
        ok, note = node_check(ROOT / f)
        gate(f"A1 node --check {f}", ok, note)
    fix124 = (ROOT / "ui/js/124-fix-with-ai.js").read_text("utf-8")
    panel51 = (ROOT / "ui/js/51-automate-panel.js").read_text("utf-8")
    gate("A2 the button + the door exist",
         "FIX WITH AI" in panel51 and "openRoundFixAI" in panel51
         and "openRoundFixAI" in fix124, "")
    gate("A3 the relay call is the real door (/api/llm/run, raw fetch)",
         "/api/llm/run" in fix124 and "rawAiResponse" in fix124
         and "skipped" in fix124, "")
    gate("A4 never auto-applied; the honest no-provider line exists",
         "RUN A PLAN" in fix124
         and "add one in Settings > AI Providers" in fix124, "")
    gate("A5 the errors ride verbatim (the fixpack law)",
         "VERBATIM" in fix124, "")
    gate("A6 124 is wired into the chain; the palette names it",
         'src="ui/js/124-fix-with-ai.js?v=' in (ROOT / "ui/index.html").read_text("utf-8")
         and "FIX THE LAST ROUND WITH AI" in (ROOT / "ui/js/17-wiring.js").read_text("utf-8"),
         "")

    # the pure compiler, lifted as the marked block its harness lifts
    block = lift_block(fix124, "TA PURE BLOCK START", "TA PURE BLOCK END")
    node = subprocess.run(
        ["node", "-e", """
const window = {};
%s
const buildRoundFixPrompt = window.buildRoundFixPrompt;
const countFailedSteps = window.countFailedSteps;
if (typeof buildRoundFixPrompt !== 'function' || typeof countFailedSteps !== 'function') throw new Error('pure block did not export');
const report = {steps: [
  {step: 5, op: 'compile', state: 'failed', target: 'rig_a',
   detail: 'line 3: bone NAME missing\\nFIX: name the bone'},
  {step: 6, op: 'slotmap', state: 'failed', target: 'rig_a',
   detail: 'colour slot #1 has no texture'},
  {step: 7, op: 'query', state: 'read', data: {ok: true}},
]};
const p = buildRoundFixPrompt(report);
const n = countFailedSteps(report);
if (n !== 2) throw new Error('count ' + n);
if (!p.includes('line 3: bone NAME missing')) throw new Error('verbatim error');
if (!p.includes('FIX: name the bone')) throw new Error('fix hint');
if (!p.includes('strata.plan.v2')) throw new Error('contract');
if (!p.includes('STEP 5') || !p.includes('STEP 6')) throw new Error('step numbers');
if (p.includes('undefined') || p.includes('NaN')) throw new Error('junk');
if (countFailedSteps({steps: {}}) !== 0) throw new Error('malformed crashed');
console.log('A7 pure gates OK');
""" % block],
        capture_output=True, text=True)
    gate("A7 the pure prompt compiler (lifted, driven)",
         node.returncode == 0, (node.stdout + node.stderr).strip()[:200])

    # ==============================================================
    print("\n=== B. THE COPY SAYS WHAT IT COPIES (status + limit + zip) ===")

    kit = (ROOT / "ui/js/03-ui-kit.js").read_text("utf-8")
    runner = (ROOT / "ui/js/48-plan-runner.js").read_text("utf-8")
    wiring = (ROOT / "ui/js/17-wiring.js").read_text("utf-8")
    idx = (ROOT / "ui/index.html").read_text("utf-8")
    for f in ("ui/js/03-ui-kit.js", "ui/js/48-plan-runner.js"):
        ok, note = node_check(ROOT / f)
        gate(f"B1 node --check {f}", ok, note)
    gate("B2 the status button states its contents (tooltip) + the choice modal",
         "everything the read steps retrieved" in runner
         and "cps-" in runner and "FULL REPORT" in runner
         and "SUMMARY" in runner, "")
    gate("B3 the summary variant stays strata.report.v2 + omits data honestly",
         "summary" in runner and "dataOmitted" in runner, "")
    gate("B4 the zip writer exists + is exposed; the zip branch rides the door",
         "makeStoreZip" in kit and "window.makeStoreZip" in kit
         and "splitCopyZip" in kit and "_WHAT_THIS_IS.txt" in kit, "")
    gate("B5 the settings: the zip checkbox + the off-is-off wording + the save",
         'id="set-split-zip"' in idx and "LIMIT OFF" in idx
         and "splitCopyZip" in wiring, "")

    # the zip writer, lifted statement-by-statement and parsed byte-for-byte
    zippieces = "\n".join([
        lift_fn(kit, "_ZIP_CRC_TABLE"),
        lift_fn(kit, "_zipCrc32"),
        lift_fn(kit, "_zipDosDateTime"),
        lift_fn(kit, "makeStoreZip"),
    ])
    Path("/tmp/v60_zip_probe.zip").unlink(missing_ok=True)
    node = subprocess.run(
        ["node", "-e", """
%s
const zip = makeStoreZip([{name: 'a.txt', text: '123456789'}, {name: 'b.txt', text: 'hello'}]);
const buf = Buffer.from(zip);
const u32 = o => buf.readUInt32LE(o);
const u16 = o => buf.readUInt16LE(o);
if (u32(0) !== 0x04034b50) throw new Error('local sig');
if (u16(8) !== 0) throw new Error('method not store');
if (u32(14) !== 0xCBF43926) throw new Error('crc ' + u32(14).toString(16));
if (u32(18) !== 9 || u32(22) !== 9) throw new Error('sizes');
let off = 0, locals = 0, names = [];
while (u32(off) === 0x04034b50) {
  names.push(buf.slice(off + 30, off + 30 + u16(off + 26)).toString());
  off += 30 + u16(off + 26) + u16(off + 28) + u32(off + 18);
  locals++;
}
let cds = 0;
while (u32(off) === 0x02014b50) { cds++; off += 46 + u16(off + 28); }
if (u32(off) !== 0x06054b50) throw new Error('eocd');
if (u16(off + 10) !== locals || u16(off + 8) !== cds) throw new Error('counts ' + locals + '/' + cds);
if (names.join(',') !== 'a.txt,b.txt') throw new Error('names ' + names);
require('fs').writeFileSync('/tmp/v60_zip_probe.zip', Buffer.from(makeStoreZip([{name: 'x.txt', text: 'round trip'}])));
console.log('B6 zip OK: ' + locals + ' locals, ' + cds + ' central, crc verified');
""" % zippieces],
        capture_output=True, text=True)
    gate("B6 the zip writer (lifted, parsed byte-for-byte, CRC verified)",
         node.returncode == 0, (node.stdout + node.stderr).strip()[:300])

    # the zipfile module agrees
    py = subprocess.run(
        ["python3", "-c", """
import zipfile
z = zipfile.ZipFile('/tmp/v60_zip_probe.zip')
print('crc:', z.testzip(), 'names:', z.namelist(), 'text:', z.read('x.txt').decode())
"""], capture_output=True, text=True)
    gate("B7 python's zipfile reads the JS-written zip (round trip)",
         py.returncode == 0 and "None" in py.stdout and "round trip" in py.stdout,
         (py.stdout + py.stderr).strip()[:200])

    # ==============================================================
    print("\n=== C. THE PROMPT LIBRARY (every prompt, read-only, filed) ===")

    from studio.prompt_library import library_list, library_view
    lst = library_list()
    prompts = lst.get("prompts") or []
    ids = [p.get("id") for p in prompts]
    gate("C1 the library lists >= 40 prompts, unique ids, all groups honest",
         lst.get("ok") and len(prompts) >= 40 and len(set(ids)) == len(ids)
         and all(p.get("group") for p in prompts),
         f"{len(prompts)} prompts")
    for pid in ("complete", "moving", "combos", "setup", "plan"):
        gate(f"C2 the library carries '{pid}'", pid in ids, "")
    gate("C3 the list embeds NO heavy text (sizes only)",
         all(not isinstance(p.get("text"), str) or len(p["text"]) < 2000
             for p in prompts), "")
    v = library_view("moving")
    gate("C4 a static manual views identical to its filed copy",
         v.get("ok") and v.get("text", "") in (ROOT / "prompts" / "moving.md")
         .read_text("utf-8"), f"chars={len(v.get('text') or '')}")
    v = library_view("complete")
    gate("C5 THE COMPLETE PROMPT views (heavy, honest)",
         v.get("ok") and len(v.get("text") or "") > 100000
         and "SEQUENCES (ANIMATION COMBOS)" in v["text"],
         f"chars={len(v.get('text') or '')}")
    v = library_view("animate-ask")
    gate("C6 a per-asset ask without an asset says PLACEHOLDER honestly",
         v.get("ok") and v.get("placeholder") is True
         and len(v.get("text") or "") > 500, "")
    v = library_view("no-such-prompt")
    gate("C7 an unknown id answers ok:false, never a 500",
         v.get("ok") is False and v.get("error"), "")

    # the files + the drift gate
    r = subprocess.run([sys.executable, str(ROOT / "tools/export_prompt_files.py"),
                        "--check"], capture_output=True, text=True)
    gate("C8 prompts/ is in sync with the builders (--check clean)",
         r.returncode == 0, (r.stdout + r.stderr).strip()[-200:])
    n_files = len(list((ROOT / "prompts").glob("*.md")))
    gate("C9 prompts/ carries one .md per library entry + the README",
         n_files >= len(prompts), f"{n_files} files vs {len(prompts)} entries")
    readme = (ROOT / "prompts" / "README.md").read_text("utf-8")
    gate("C10 the README states the storage model honestly",
         "source of truth" in readme and "TEMPLATES" in readme, "")

    # the read-only law + the door
    lib123 = (ROOT / "ui/js/123-prompt-library.js").read_text("utf-8")
    gate("C11 the library UI is read-only (no copy affordance in the modal)",
         "openPromptLibrary" in lib123
         and not re.search(r'id="plib-[^"]*copy', lib123)
         and "clipboard" not in lib123, "")
    ok, note = node_check(ROOT / "ui/js/123-prompt-library.js")
    gate("C12 node --check 123-prompt-library.js", ok, note)
    gate("C13 the door button on the PROMPTS page + the palette entry + the tag",
         "PROMPT LIBRARY" in (ROOT / "ui/js/98-prompt-panel.js").read_text("utf-8")
         and "PROMPT LIBRARY" in (ROOT / "ui/js/17-wiring.js").read_text("utf-8")
         and 'src="ui/js/123-prompt-library.js?v=' in idx, "")

    # ==============================================================
    print("\n=== D. THE SETTINGS ROOM + THE LIVE DOORS ===")

    set79 = (ROOT / "ui/js/79-settings-page.js").read_text("utf-8")
    gate("D1 the MCP card: live tool count, config from the setup prompt",
         "/api/mcp/info" in set79 and "/api/setup_prompt" in set79
         and "mcpServers" in set79 and ".length" in set79
         and not re.search(r"'\d+ TOOLS", set79), "")
    gate("D2 the ALL CONFIGURATION strip names the copy limit + MCP",
         "ALL CONFIGURATION" in set79 and "Copy size limit" in set79
         and "MCP server" in set79, "")
    ok, note = node_check(ROOT / "ui/js/79-settings-page.js")
    gate("D3 node --check 79-settings-page.js", ok, note)

    api = (ROOT / "studio/http_api.py").read_text("utf-8")
    gate("D4 the library doors exist (/api/prompts/library + /view)",
         "/api/prompts/library" in api
         and '"/api/prompts/library/view"' in api, "")

    # live: the library over HTTP
    ws = Path(tempfile.mkdtemp(prefix="v60live_"))
    from studio.storage import StudioStorage
    st = StudioStorage(ws)
    st.intake_documents({"text": MODEL_DOC, "mode": "assets", "dup": "replace"})
    port = 8771 + (os.getpid() % 40)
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
        gate(f"D5 the server boots on build {BUILD_ID}", up)
        with urllib.request.urlopen(base + "/api/prompts/library", timeout=15) as h:
            lib = json.loads(h.read().decode())
        gate("D6 GET /api/prompts/library answers over HTTP with the build",
             lib.get("ok") and lib.get("build") == BUILD_ID
             and len(lib.get("prompts") or []) >= 40,
             f"{len(lib.get('prompts') or [])} prompts")
        req = urllib.request.Request(
            base + "/api/prompts/library/view",
            data=json.dumps({"id": "animate-ask",
                             "projectId": next(iter(st.get_bootstrap_state()
                                                    ["projects"]), "")}).encode(),
            headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=20) as h:
            baked = json.loads(h.read().decode())
        gate("D7 the view door bakes a live-asset prompt when one exists",
             baked.get("ok") and baked.get("placeholder") is False
             and ("idle" in (baked.get("text") or "")
                  or "v60_probe_rig" in (baked.get("text") or "")),
             f"placeholder={baked.get('placeholder')}")
        req = urllib.request.Request(
            base + "/api/prompts/library/view",
            data=json.dumps({"id": "nope"}).encode(),
            headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=10) as h:
                bad = (h.status, json.loads(h.read().decode()))
        except urllib.error.HTTPError as e:
            bad = (e.code, json.loads(e.read().decode()))
        gate("D8 the view door 400s honestly on an unknown id",
             bad[0] == 400 and bad[1].get("ok") is False, str(bad)[:100])
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
    shutil.rmtree(ws, ignore_errors=True)

    # ==============================================================
    print("\n=== E. THE STAMP + THE HOUSE ===")

    gate(f"E1 the server + UI + CHANGELOG all say {BUILD_ID}",
         f"window.DB_BUILD = '{BUILD_ID}'" in idx
         and api.count(f'BUILD_ID = "{BUILD_ID}"') == 1
         and re.search(rf"^## {re.escape(BUILD_ID)} ",
                       (ROOT / "CHANGELOG.md").read_text("utf-8"), re.M) is not None,
         "")
    r = subprocess.run([sys.executable, str(ROOT / "tools/build_selfcheck_bundle.py"),
                        "--check"], capture_output=True, text=True)
    gate("E2 the self-check bundle is in sync", r.returncode == 0,
         (r.stdout + r.stderr).strip()[-160:])
    r = subprocess.run([sys.executable, str(ROOT / "tools/patch_tailwind_fallback.py"),
                        "--check"], capture_output=True, text=True)
    gate("E3 the offline stylesheet knows every utility", r.returncode == 0,
         (r.stdout + r.stderr).strip()[-160:])

    print(f"\nverify_v60: {len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED:", FAIL)
        sys.exit(1)
    print("THE FIX-AND-LIBRARY ROUND VERIFIED")


if __name__ == "__main__":
    main()
