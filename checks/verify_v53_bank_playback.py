#!/usr/bin/env python3
"""verify_v53_bank_playback - 2026.12.21-5, THE PLAYBACK ROUND.

The operator's words, one message, five failures:

  "we add it to the thing, and then what? WHY IS IT NOT PLAYING?"
  "WHY IS PLAYING JUST PLAYS THE ANIMATION OF THE MODEL AND NOT PAPLYING
   THE THING THAT IS SELETED?"
  "why is it that one vfx can hold multiple vfx? ... WE THE AI SHOULD
   HAVE THE ABILITY TO SWITCH BETWEEN THE MULTIPLE VFX THAT IS PART OF A
   GROUP ... DEFUALT SHOULD BE SEPERATED ... IT SHOULD ONLY SHOW THE VFX
   WITHOUT ANY MODEL"
  "when i sleect no model, it SHOULD FUCKING UPDATE"
  "IT SHOULD PLAY THE VFX FOR THE ANIMATION OF THE MODEL ... which should
   be more towards the partake of the model and NOT PART OF THE VFX TYPE
   INFRASTRUCTURE"

The law this round installs, and what this file proves:

  1. THE BANK PLAYS ITSELF. PLAY runs the open bank's own cues; the
     showcase= directive no longer auto-seeds host + clip into the
     transport (the seed line is GONE, asserted), and the stage shows the
     stand-in (the example-model branch in buildBankDisplay is GONE).
  2. THE EFFECT PICKER. One bank holds many named cues; the transport's
     bank-tp-cue select switches between them, and a selected cue is
     what PLAY plays - behaviorally driven through the real module in
     node: select cue_2, click PLAY, exactly cue_2 fires.
  3. NO HOST IS HONEST. Picking "(no host)" rebuilds the standalone
     display (__bankShowStandalone called; the model leaves the stage).
  4. SYNC TO CLIP IS OPT-IN MODEL-SIDE. Off by default (syncToClip:
     false), needs host + clip, and REFUSES a clip whose events wire
     none of the bank's cues - behaviorally: the refusal toast fires and
     the transport never starts; a wired clip plays the cue at its event
     frame on the transport clock.
  5. THE MODEL-SIDE FX TOUCH THE MODEL. A sequence step's fx/sfx anchor
     on the rig's own centre (bonePos rides the fireEvent ctx), not the
     bare stage-centre fallback.

Static gates + a real-browser-shaped node harness (the v46 pattern: the
actual 102-bank-tab.js evaluated in a DOM-stubbed context, buttons
clicked through their captured listeners, rAF pumped by hand) + node
syntax gates + the offline stylesheet gate + the self-check bundle drift
gate. Fully offline.
"""

import subprocess
import sys
import tempfile
import os
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# (2026.12.23-7) the dynamic stamp gate imports studio.http_api, so
# the bundle root must be importable the same way the other suites
# make it.
sys.path.insert(0, str(ROOT))
UI = ROOT / "ui"
PASS, FAIL = [], []


def check(name, ok, detail=""):
    (PASS if ok else FAIL).append(name)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}"
          + (f" — {detail}" if detail and not ok else ""))


def section(title):
    print(f"\n=== {title} ===")


js102 = (UI / "js" / "102-bank-tab.js").read_text(encoding="utf-8")
js05 = (UI / "js" / "05-stage-core.js").read_text(encoding="utf-8")
idx = (UI / "index.html").read_text(encoding="utf-8")
api = (ROOT / "studio" / "http_api.py").read_text(encoding="utf-8")

# ======================================================================
section("static: the transport law is written in the code")

check("102: the triggerOnEvent default is gone (the silent event-gate)",
      "BANK_STATE.triggerOnEvent" not in js102)
check("102: SYNC TO CLIP is opt-in (syncToClip: false)",
      "syncToClip: false" in js102)
check("102: the auto-seed of the showcase host into PLAY is gone",
      "BANK_STATE.hostPid = m.exampleProjectId" not in js102
      and "BANK_STATE.anim = m.anim || ''" not in js102)
check("102: THE EFFECT PICKER exists (bank-tp-cue, populated, wired)",
      "bank-tp-cue" in js102 and "function populateCuePicker" in js102
      and "BANK_STATE.selected = sel.value" in js102)
check("102: PLAY plays the thing that is selected (route 1 in startDemo)",
      "startModellessDemo([c]); return;" in js102)
check("102: the synced demo is its own honest door",
      "function startSyncedDemo" in js102
      and "SYNC HAS NOTHING TO FIRE" in js102
      and "SYNC PLAYING" in js102)
check("102: a cue card selects (the row is the picker)",
      "THE ROW IS THE PICKER" in js102
      and js102.count("data-bank-cue") >= 2)
check("102: the no-host pick rebuilds the standalone stage",
      "__bankShowStandalone" in js102)
check("102: the showcase row carries ATTACH (the offer, not the hijack)",
      "data-bk-attach=" in js102 and "the bank plays itself" in js102)
check("102: the play title states the exact intent before the click",
      "function paintPlayTitle" in js102 and "Play the SELECTED cue" in js102
      and "Play THIS BANK" in js102)
check("102: v38's anchors survive (startDemo, transport ids)",
      "function startDemo" in js102)

check("05: buildBankDisplay no longer auto-loads the example model",
      "payload.exampleProjectId && payload.exampleCommitId" not in js05)
check("05: the standalone rebuild door is exported",
      "window.__bankShowStandalone" in js05)
check("05: the badge tells the truth both ways",
      "plays standalone — the bank IS the display" in js05
      and "cues land on it" in js05
      and "window.__paintBankStageBadge = paintBankStageBadge" in js05)
check("05: a sequence step's fx anchor ON the rig",
      "bonePos: anchor" in js05
      and "THE STEP'S FX LAND ON THE MODEL" in js05)
check("05: the missing-host warning stays honest (standalone, stated)",
      "The bank plays standalone - file the showcase" in js05)

check("index: the EFFECT picker is in the transport",
      'id="bank-tp-cue"' in idx)
check("index: the host option says what no-host means",
      "(no host — the bank plays standalone)" in idx)
check("index: the SYNC chip is labelled, not a bare bolt",
      "SYNC TO CLIP" in idx and ">SYNC</span>" in idx)
check("index: the transport cluster + host picker ids survive (v38)",
      "bank-transport-cluster" in idx and "bank-tp-host" in idx)
check("index: the SFX dock button's title stops lying about 'blips'",
      "every synthesized cue on/off" in idx)
# (2026.12.23-7) the stamp gate READS the current build (server == UI)
# instead of pinning a literal that goes stale every round.
from studio.http_api import BUILD_ID  # noqa: E402
check(f"BUILD stamped {BUILD_ID} everywhere",
      f"window.DB_BUILD = '{BUILD_ID}'" in idx
      and api.count(f'BUILD_ID = "{BUILD_ID}"') == 1)
check("the reworked client files carry fresh cache busters",
      f"102-bank-tab.js?v={BUILD_ID}" in idx
      and f"05-stage-core.js?v={BUILD_ID}" in idx)

# ======================================================================
section("static: the offline stylesheet knows the new classes")

sheet = (ROOT / "ui" / "css" / "studio.tailwind.css").read_text(encoding="utf-8")
_sheet_flat = sheet.replace("\\", "")
check("the sheet ships the selection ring utilities",
      "bg-amber-400/[0.07]" in _sheet_flat and "border-amber-400/60" in _sheet_flat)

# ======================================================================
section("node: the reworked files parse")

for f in ("102-bank-tab.js", "05-stage-core.js"):
    r = subprocess.run(["node", "--check", str(UI / "js" / f)],
                       capture_output=True, text=True)
    check(f"node --check {f}", r.returncode == 0, r.stderr[:200])

# ======================================================================
section("behavior: the real transport, driven like the UI drives it")

PROBE = r"""
// The transport harness: the REAL 102-bank-tab.js, loaded into a
// DOM-stubbed sandbox, its buttons clicked through the very listeners
// wireTransportButtons captured, its rAF clock pumped by hand. Every
// fire is counted by tag; every toast recorded.
const fs = require('fs'), vm = require('vm');
const UI = __UIDIR__;

const els = {};
function makeEl(id) {
  const listeners = {};
  const el = {
    id: id || '', value: '', innerHTML: '', title: '', disabled: false,
    dataset: {},
    classList: { add(){}, remove(){}, toggle(){}, contains: () => false },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    fire(type, ev) { (listeners[type] || []).forEach(fn => fn(ev || { target: el })); },
    querySelector: () => (el._sp = el._sp || makeEl(id + ':span')),
    querySelectorAll: () => [],
    getAttribute: () => '', appendChild() {}, remove() {},
    getContext: () => null,
  };
  return el;
}
const doc = {
  getElementById: (id) => (els[id] = els[id] || makeEl(id)),
  createElement: (tag) => makeEl('el:' + tag),
  querySelectorAll: () => [],
  addEventListener() {},
  body: { appendChild() {} },
};

const fired = { sfxDef: [], cue2: [] };
const toasts = [];
const rafQ = [];
let standaloneCalls = 0;

const sandbox = {
  console, setTimeout: () => 0, clearTimeout() {},
  requestAnimationFrame: (cb) => { rafQ.push(cb); return rafQ.length; },
  cancelAnimationFrame() {},
  document: doc,
  window: { addEventListener() {}, __bankShowStandalone: () => { standaloneCalls++; } },
  THREE: { Vector3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } } },
  CSS: { escape: (s) => s },
  state: {
    projects: {
      pid_bank: { id: 'pid_bank', name: 'ui_bank', track: 'sfx', commits: [{ id: 'cb1' }] },
      pid_model: { id: 'pid_model', name: 'rig_m', track: 'model', commits: [{ id: 'c1' }] },
    },
    activeProjectId: 'pid_bank', mesh: null, settings: {},
  },
  resolvedTrack: (p) => p.track,
  getActiveProject: () => sandbox.state.projects[sandbox.state.activeProjectId],
  headCommitOf: (p) => (p.commits || [])[0] || null,
  getActiveCommit: () => null,
  escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
                              .replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  toast: (title, body, tone) => toasts.push({ title, body, tone }),
  busyOn() {}, busyOff() {},
  apiCall: async (path) => {
    if (path.includes('/api/mesh/pid_model/')) {
      return { ok: true, kind: 'model', positions: [0, 0, 0, 1, 1, 1], sockets: {},
               animations: {
                 swing: { duration: 1.0, events: [], keys: [] },
                 hit: { duration: 1.0,
                        events: [{ t: 0.3, type: 'fx', name: 'cue_1', params: {} }],
                        keys: [] },
               } };
    }
    return null;
  },
  VFX: { playSfxDef: (def) => fired.sfxDef.push(def.voice || def.tag) },
  FX2Cue: { playCue: (spec) => fired.cue2.push(spec.tag) },
  FX2: {},
  modelCentreY: 5,
  boneSubs: {},
  switchRightTab: () => {},
  state_activeRightTab: undefined,
};
sandbox.state.activeRightTab = 'bank';
sandbox.window.VFX = sandbox.VFX;
sandbox.window.FX2Cue = sandbox.FX2Cue;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(UI + '102-bank-tab.js', 'utf8'), sandbox,
                { filename: '102-bank-tab.js' });
const run = (code) => vm.runInContext(code, sandbox);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (id) => sandbox.document.getElementById(id);
const pump = (ticks) => { for (let i = 0; i < ticks; i++) {
  const cbs = rafQ.splice(0); cbs.forEach((cb) => cb(i * 16)); } };

(async () => {
  const out = {};

  // -- open an SFX bank whose showcase directive names a host + clip:
  //    exactly the payload that used to hijack PLAY.
  run(`state.mesh = { ok: true, kind: 'sfx', bank: 'ui_bank',
       example: 'rig_m', exampleProjectId: 'pid_model', anim: 'hit',
       socket: '', loop: true,
       cues: [ { name: 'cue_1', def: { voice: 'thump' }, seconds: 0.5 },
               { name: 'cue_2', spec: { tag: 'c2spec' }, seconds: 0.5 } ],
       groups: {} };`);
  run('window.__renderBankUI()');
  await wait(10);

  // 1. NO AUTO-SEED: the directive's host did NOT take the transport.
  out.no_seed_host = run('window.__bankHost === null');
  out.host_picker = el('bank-tp-host').innerHTML;
  // 2. THE EFFECT PICKER lists the whole bank.
  out.cue_picker = el('bank-tp-cue').innerHTML;
  // 3. PLAY = the bank's own cues, no model needed.
  el('bank-tp-play').fire('click');
  pump(100);
  out.pass_fired = { sfxDef: fired.sfxDef.slice(), cue2: fired.cue2.slice() };
  out.span_after_pass = el('bank-tp-play').querySelector('span').textContent;
  out.pass_toast = toasts.slice(-1)[0] || null;

  // 4. SELECT A CUE -> PLAY plays exactly it ("the thing that is selected").
  el('bank-tp-cue').value = 'pid_bank|cue_2';
  el('bank-tp-cue').fire('change');
  const before = { sfxDef: fired.sfxDef.length, cue2: fired.cue2.length };
  el('bank-tp-play').fire('click');
  pump(100);
  out.sel_fired = { sfxDef: fired.sfxDef.slice(before.sfxDef),
                    cue2: fired.cue2.slice(before.cue2) };
  out.play_title_selected = el('bank-tp-play').title;
  // hand the pass back (a selected cue always wins over SYNC - that is
  // the precedence law - so the SYNC tests below start from no selection)
  el('bank-tp-cue').value = '';
  el('bank-tp-cue').fire('change');

  // 5. ATTACH a host: the anchor, never the thing that plays.
  el('bank-tp-host').value = 'pid_model';
  el('bank-tp-host').fire('change');
  await wait(40);
  out.host_attached = run('!!(window.__bankHost && window.__bankHost.projectId === "pid_model")');

  // 6. SYNC with a clip that wires NONE of the cues -> REFUSED, honestly.
  el('bank-tp-anim').value = 'swing';
  el('bank-tp-anim').fire('change');
  el('bank-tp-play').fire('click');
  out.sync_refusal = (toasts.slice(-1)[0] || {}).title;
  out.span_after_refusal = el('bank-tp-play').querySelector('span').textContent;

  // 7. SYNC with a WIRED clip -> the clip plays, the cue fires at its event.
  el('bank-tp-anim').value = 'hit';
  el('bank-tp-anim').fire('change');
  const before2 = fired.sfxDef.length;
  el('bank-tp-play').fire('click');
  pump(40);
  out.sync_toast = (toasts.slice(-1)[0] || {}).title;
  out.sync_fired = fired.sfxDef.slice(before2);
  el('bank-tp-play').fire('click');            // stop the demo
  out.sync_stopped = true;

  // 8. NO HOST UPDATES THE STAGE: the standalone rebuild door runs.
  el('bank-tp-host').value = '';
  el('bank-tp-host').fire('change');
  await wait(20);
  out.no_host_rebuild_calls = standaloneCalls;
  out.host_after_detach = run('window.__bankHost === null');

  // 9. the showcase row's ATTACH button is on the tab (the offer).
  out.showcase_row = el('bank-list').innerHTML;

  console.log('RESULT ' + JSON.stringify(out));
})();
""".replace("__UIDIR__", json.dumps(str(UI / "js") + "/"))


def run_probe(js_code, name):
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False,
                                     encoding="utf-8") as fh:
        fh.write(js_code)
        path = fh.name
    try:
        r = subprocess.run(["node", path], capture_output=True, text=True,
                           timeout=120)
        out = None
        for line in (r.stdout or "").splitlines():
            if line.startswith("RESULT "):
                out = json.loads(line[7:])
        return out, r
    finally:
        os.unlink(path)


sc, rsc = run_probe(PROBE, "102")
if sc is None:
    check("the 102 transport harness runs", False,
          (rsc.stdout or "")[-400:] + (rsc.stderr or "")[-600:])
else:
    check("NO AUTO-SEED: a showcase directive no longer takes the transport",
          sc["no_seed_host"] is True, sc)
    check("the host picker still LEADS with the directive's host (badged)",
          "rig_m" in sc["host_picker"] and "· showcase" in sc["host_picker"]
          and "no host" in sc["host_picker"], sc["host_picker"])
    check("THE EFFECT PICKER lists the whole bank (all 2 cues)",
          "(all 2 cues)" in sc["cue_picker"] and "cue_2" in sc["cue_picker"],
          sc["cue_picker"])
    check("PLAY plays the BANK: both cues fired, no model involved",
          sc["pass_fired"]["sfxDef"] == ["thump"]
          and sc["pass_fired"]["cue2"] == ["c2spec"], sc["pass_fired"])
    check("the pass ends itself back at the play icon",
          sc["span_after_pass"] == "play_arrow", sc["span_after_pass"])
    check("the pass toast says what is playing",
          (sc["pass_toast"] or {}).get("title") == "BANK PLAYING"
          and "standalone" in (sc["pass_toast"] or {}).get("body", ""),
          sc["pass_toast"])
    check("A SELECTED CUE is what PLAY plays (exactly cue_2)",
          sc["sel_fired"]["cue2"] == ["c2spec"]
          and sc["sel_fired"]["sfxDef"] == [], sc["sel_fired"])
    check("the PLAY title states the selection contract",
          "SELECTED cue 'cue_2'" in sc["play_title_selected"],
          sc["play_title_selected"])
    check("ATTACH loads the host as the anchor",
          sc["host_attached"] is True, sc["host_attached"])
    check("SYNC REFUSES a clip that wires none of the cues",
          sc["sync_refusal"] == "SYNC HAS NOTHING TO FIRE"
          and sc["span_after_refusal"] == "play_arrow",
          {"toast": sc["sync_refusal"], "span": sc["span_after_refusal"]})
    check("a WIRED clip plays: the cue fires at the event frame",
          sc["sync_toast"] == "SYNC PLAYING"
          and sc["sync_fired"] == ["thump"],
          {"toast": sc["sync_toast"], "fired": sc["sync_fired"]})
    check("NO HOST UPDATES: the standalone stage rebuild runs",
          sc["no_host_rebuild_calls"] >= 1
          and sc["host_after_detach"] is True,
          {"calls": sc["no_host_rebuild_calls"],
           "host": sc["host_after_detach"]})
    check("the tab's showcase row carries the ATTACH offer",
          'data-bk-attach="pid_model"' in sc["showcase_row"],
          sc["showcase_row"][:200])

# ======================================================================
section("gates: the offline stylesheet + the self-check bundle")

r = subprocess.run([sys.executable, str(ROOT / "tools" / "patch_tailwind_fallback.py"),
                    "--check"], capture_output=True, text=True)
check("the offline stylesheet audit passes (every utility styled)",
      r.returncode == 0, (r.stdout or "")[-300:] + (r.stderr or "")[-300:])

r = subprocess.run([sys.executable, str(ROOT / "tools" / "build_selfcheck_bundle.py"),
                    "--check"], capture_output=True, text=True)
check("the self-check bundle is IN SYNC (no compiler drift this round)",
      r.returncode == 0, (r.stdout or "")[-300:] + (r.stderr or "")[-300:])

# ======================================================================
print()
print(f"verify_v53: {len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:", FAIL)
    sys.exit(1)
print("BANK PLAYBACK ROUND VERIFIED")
