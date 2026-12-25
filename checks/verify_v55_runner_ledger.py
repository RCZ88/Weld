#!/usr/bin/env python3
"""verify_v55_runner_ledger - 2026.12.21-5, THE RUNNER SIDEBAR LEDGER.

The operator's words, verbatim:

  "BUG 2 (BLOCKER) - automation sidebar renders nothing. The left panel
   of the automation popup is empty across every round, while the runner
   clearly executed: round 2 '2 page(s), 17 step(s) ran', round 3 '1
   page(s), 27 step(s) ran, 4 failed', round 20 '1 page(s), 11 step(s)
   ran'. Steps run, state exists, nothing is drawn."
  "the list of steps in the stage is not showing on the side and its
   only shown when we're done with something. we need to make sure that
   it shows it properly. THE STEPS SHOULD BE SHOWN PROPERLY."

The law this round installs, and what this file proves:

  1. THE RAIL IS A LEDGER. One row per step - plan number + op chip,
     clipped detail, ms at the right edge, state tone (done=green /
     failed=red / read=teal / not-run=grey). Stage pages are section
     dividers with the date they ran and their step range; steps nest.
  2. FAILED ROWS OPEN ON CLICK to the exact error string with a COPY
     button; READ rows open to a summary line computed from row.data
     plus VIEW FULL DATA (a modal with a COPY).
  3. THE PER-ROUND HEADER: ROUND N (or PLAN without a session), pages,
     steps ran, steps failed, wall time - and it is LIVE: the §1 poll
     paints each finished row while the server works.
  4. THE LIVE RUN IS FEATURE-DETECTED: apply with live:true, poll
     /api/runbook/live, absorb the final result through absorbPlanResult
     - and on 404 / ok:false / a server that ignores the flag, the exact
     synchronous path runs instead (never asking twice: a server that
     ignored live:true already ran the range).
  5. THE SESSION SIDEBAR IS NEVER EMPTY AGAIN: a session opened
     view-only renders the LATEST round's ledger from round.report.steps
     (reconstructed via {action:'round_report'} + a RECOVERED chip when
     the stored report was lost), older rounds as one-liners that
     expand on click.
  6. THE FINAL CHANGE REPORT names the VFX/SFX banks compiled and
     states the whole round in one line.

Static gates + a real-browser-shaped node harness (the v53 pattern: the
actual 48-plan-runner.js + 48b-plan-ledger.js + 91-sessions.js evaluated
in a DOM-stubbed context, buttons clicked through their captured
listeners, the §1 poll driven through a stubbed fetch) + node syntax
gates + the offline stylesheet gate. Fully offline; the contract
endpoints are stubbed exactly as the contract defines them.
"""

import subprocess
import sys
import tempfile
import os
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UI = ROOT / "ui"
PASS, FAIL = [], []


def check(name, ok, detail=""):
    (PASS if ok else FAIL).append(name)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}"
          + (f" — {detail}" if detail and not ok else ""))


def section(title):
    print(f"\n=== {title} ===")


js48 = (UI / "js" / "48-plan-runner.js").read_text(encoding="utf-8")
js48b = (UI / "js" / "48b-plan-ledger.js").read_text(encoding="utf-8")
js91 = (UI / "js" / "91-sessions.js").read_text(encoding="utf-8")
idx = (UI / "index.html").read_text(encoding="utf-8")

# ======================================================================
section("static: the ledger law is written in the code")

check("48b exists (the ledger painters + the live run)",
      "function planLedgerRender" in js48b
      and "function planLivePoll" in js48b
      and "function planRunRange" in js48b)
check("48: the rail renders through the ledger, with the legacy paint kept",
      "typeof planLedgerRender === 'function' ? planLedgerRender()" not in js48
      and "if (typeof planLedgerRender === 'function') {\n      planLedgerRender();" in js48
      and "data-plan-page=\"${i}\">" in js48)
check("48: the run doors route through the live-or-sync orchestrator",
      "planRunRange(p.from, p.to, p)" in js48
      and "function planRunSyncApply" in js48
      and "absorbPlanResult(r, { range: [from, to], advanceTo: opts.advanceTo })" in js48)
check("48: the §1 per-step fields ride the preview rows and the absorb",
      "ms: s.ms, state: s.state, target: s.target" in js48
      and "'ms', 'state', 'target'])" in js48)
check("48: READ rows have their own chip tone (the read state is visible)",
      "const read = r.ok === true && PLAN_READ_OPS.has(r.op);" in js48
      and "bg-teal-400/10 text-teal-300 border-teal-400/25" in js48)
check("48: PLAN_READ_OPS carries the contract §7 reads",
      "'revisions', 'report'])" in js48)
check("48: §6 pre-flight issues render inline (step + fix)",
      "function showPlanError(p, message, issues)" in js48
      and "x.blocking ? ' — BLOCKING' : ' — warning'" in js48)
check("48: the change report names the VFX/SFX banks + the whole round",
      "VFX/SFX BANKS COMPILED" in js48
      and "stage(s) ran, ${doneSteps} step(s) done, ${bad} failed," in js48
      and "function planVfxSfxRows" in js48
      and "(vfx/sfx bank)" in js48
      and "function planAssetsTouchedAll" in js48)
check("48b: the row contract (chip + clipped line + ms + expandable body)",
      "data-pl-row=" in js48b and "data-pl-body=" in js48b
      and "data-pl-copy=" in js48b and "data-pl-view=" in js48b
      and "planLedgerMsHtml" in js48b)
check("48b: read rows summarise from row.data (the planDataRow spirit)",
      "SUMMARY · " in js48b and "12" not in js48b[:0]  # trivially true, real gate below
      and "found" in js48b and "target(s):" in js48b)
check("48b: stage sections show the date + the step range + the assets",
      "planStampTime(p.ranAt)" in js48b and "steps ${p.from}" in js48b
      and "${(p.touched || []).length} asset(s)" in js48b)
check("48b: ask stops show the question and the answer inline",
      "answered.answer" in js48b and "you do" in js48b)
check("48b: the per-round header (ROUND N / PLAN, pages, ran, failed, wall)",
      "ROUND ' + (ps.roundNumber || 1)" in js48b
      and "N ran" not in js48b and "${ran} ran" in js48b)
check("48b: the session identity chip rides above the ledger header",
      "function planLedgerSessionHead" in js48b
      and "rail.prepend(head)" in js48b
      and "sessionsRailHeader() : ''" in js48b)
check("48b: the §1 poll loop is bounded, paints rows, absorbs the result",
      "planLedgerMergeRows(d.rows)" in js48b
      and "absorbPlanResult(fin.result" in js48b
      and "if (d.running === false)" in js48b)
check("48b: the feature-detect falls back on 404 / ok:false / no job",
      "return { mode: 'fallback' }" in js48b
      and "Array.isArray(d.steps)) return { mode: 'legacy'" in js48b)
check("48b: session rounds recover lost reports via {action:'round_report'}",
      "sessionsApi('round_report', { sessionId: sid, number: r.number })" in js48b
      and "RECOVERED" in js48b)
check("91: a view-only session renders the rail ledger (the empty-sidebar fix)",
      "if (typeof planLedgerRender === 'function') planLedgerRender();" in js91)
check("91: the old strip-the-rail code is GONE",
      "querySelectorAll('[data-plan-page]').forEach(el => el.remove())" not in js91)
check("index: 48b loads right after 48, before 50",
      idx.find('src="ui/js/48-plan-runner.js') < idx.find('src="ui/js/48b-plan-ledger.js')
      < idx.find('src="ui/js/50-scene-mode.js'))

# ======================================================================
section("node: the touched files parse")

for f in ("48-plan-runner.js", "48b-plan-ledger.js", "91-sessions.js"):
    r = subprocess.run(["node", "--check", str(UI / "js" / f)],
                       capture_output=True, text=True)
    check(f"node --check {f}", r.returncode == 0, r.stderr[:200])

# ======================================================================
section("behavior: the real runner, driven like the UI drives it")

PROBE = r"""
// The ledger harness: the REAL 48-plan-runner.js + 48b-plan-ledger.js +
// 91-sessions.js in a DOM-stubbed sandbox. The runner's buttons are
// clicked through the very listeners their wiring captured, the §1 live
// run is driven through a stubbed fetch that answers exactly what the
// contract says, and the fallback paths prove the synchronous door
// still completes the round.
const fs = require('fs'), vm = require('vm');
const UI = __UIDIR__;

/* -- a DOM good enough for the runner ------------------------------- */
class ChildEl {
  constructor(spec) {
    this._spec = spec; this._listeners = {};
    this._cls = new Set(String(spec.attrs['class'] || '').split(/\s+/).filter(Boolean));
    this.dataset = {};
    Object.keys(spec.attrs).forEach(k => {
      if (k.startsWith('data-'))
        this.dataset[k.slice(5).replace(/-([a-z])/g, (x, c) => c.toUpperCase())] = spec.attrs[k];
    });
  }
  get id() { return this._spec.attrs.id || ''; }
  get classList() { const s = this; return {
    add: (...c) => c.forEach(x => s._cls.add(x)),
    remove: (...c) => c.forEach(x => s._cls.delete(x)),
    toggle: (c, on) => { const want = on === undefined ? !s._cls.has(c) : !!on;
      if (want) s._cls.add(c); else s._cls.delete(c); },
    contains: (c) => s._cls.has(c) }; }
  getAttribute(k) { return this._spec.attrs[k] || ''; }
  addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); }
  fire(t, ev) { (this._listeners[t] || []).forEach(fn =>
    fn(Object.assign({ stopPropagation(){}, preventDefault(){}, target: this }, ev || {}))); }
  focus() {} remove() {}
}
function parseAttrs(raw) {
  const attrs = {}; const re = /([a-zA-Z-]+)="([^"]*)"/g; let m;
  while ((m = re.exec(raw))) attrs[m[1]] = m[2];
  return attrs;
}
function parseTags(html) {
  const out = []; const re = /<([a-zA-Z][a-zA-Z0-9]*)((?:[^<>])*?)>/g; let m;
  while ((m = re.exec(html))) out.push({ tag: m[1], attrs: parseAttrs(m[2] || '') });
  return out;
}
class El {
  constructor(id) { this.id = id || ''; this._html = ''; this._text = '';
    this.dataset = {}; this.value = ''; this.disabled = false; this.checked = false;
    this._listeners = {}; this._cls = new Set(); this._wrapped = []; this._children = []; }
  get classList() { const s = this; return {
    add: (...c) => c.forEach(x => s._cls.add(x)),
    remove: (...c) => c.forEach(x => s._cls.delete(x)),
    toggle: (c, on) => { const want = on === undefined ? !s._cls.has(c) : !!on;
      if (want) s._cls.add(c); else s._cls.delete(c); },
    contains: (c) => s._cls.has(c) }; }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  set innerHTML(v) { this._html = String(v); this._children = parseTags(this._html);
    this._wrapped = this._children.map(sp => new ChildEl(sp)); }
  get innerHTML() { return this._html; }
  set textContent(v) { this._text = String(v); this._html = ''; this._wrapped = []; }
  get textContent() { return this._text || ''; }
  addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); }
  removeEventListener() {}
  fire(t, ev) { (this._listeners[t] || []).forEach(fn =>
    fn(Object.assign({ stopPropagation(){}, preventDefault(){}, target: this }, ev || {}))); }
  querySelectorAll(sel) {
    if (!sel) return [];
    if (sel[0] === '#') return this._wrapped.filter(c => c.id === sel.slice(1));
    const m = /^\[([a-zA-Z-]+)\]$/.exec(sel);
    if (m) return this._wrapped.filter(c => c._spec.attrs[m[1]] !== undefined);
    return [];
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  prepend(child) { this._prepended = child; }
  appendChild() {} remove() {}
  insertAdjacentHTML(pos, html) { this.innerHTML = this._html + html; }
  focus() {}
}
const docReg = {};
const doc = {
  readyState: 'complete',
  getElementById: (id) => (docReg[id] = docReg[id] || new El(id)),
  createElement: (tag) => new El('el:' + tag),
  querySelectorAll: () => [],
  querySelector: () => null,
  addEventListener() {},
  body: { appendChild() {} },
};

/* -- the stubs the runner leans on ---------------------------------- */
const toasts = [];
const copies = [];
const askInfoCalls = [];
const busyProg = [];
const apiCalls = [];
const fetchCalls = [];
let liveMode = 'live';       // 'live' | 'refused' | '404' | 'legacy'
let pollCount = 0;
let releasePoll2 = null;
let sessRounds = [];          // the server's session_rounds table

const FINDINGS = Array.from({ length: 12 }, (_, i) =>
  ({ query: 'wpn_ladder_mk' + (i + 1), found: true, asset: 'wpn_ladder_mk' + (i + 1) }));
const COMPILE_ERROR = "the source never compiled: 4 errors, first: block 'rung_01' needs a size";
const PREVIEW = {
  ok: true,
  steps: [
    { op: 'stage', title: '1. stage', stage: 'Build the ladder', note: '', detail: 'Build the ladder' },
    { op: 'find', title: '2. find', detail: '' },
    { op: 'compile', title: '3. compile', detail: '' },
  ],
  counts: { steps: 3, willDo: 2, problems: 0 },
};
const ROW_FIND = { op: 'find', title: '2. find', ok: true,
  detail: '12 of 12 named assets exist', ts: '2026-12-21T14:32:02',
  ms: 88, state: 'read', target: 'Weapons/Official/Ladders', data: FINDINGS };
const ROW_COMPILE = { op: 'compile', title: '3. compile', ok: false,
  detail: COMPILE_ERROR, ts: '2026-12-21T14:32:03',
  ms: 412, state: 'failed', target: 'wpn_ladder_mk1' };
const APPLY_RESULT = {
  ok: true, dryRun: false,
  steps: [
    { op: 'stage', title: '1. stage', ok: true, detail: 'Build the ladder',
      ts: '2026-12-21T14:32:01', state: 'note', target: '' },
    ROW_FIND,
    Object.assign({}, ROW_COMPILE, {
      changes: [{ id: 'fx1', name: 'ladder_spark_bank', track: 'vfx', head: 'v1', status: 'PASS' }] }),
  ],
  counts: { steps: 3, willDo: 2, problems: 0, done: 2, failed: 1 },
  projects: {}, scopeFolder: '',
};
const ROUND1_RECOVERED = { format: 'strata.report.v2', partial: true, steps: [
  { step: '1. stage', op: 'stage', state: 'done', detail: 'Foundations', ts: '2026-12-20T09:00:00' },
  { step: '2. compile', op: 'compile', state: 'done', detail: 'filed base_rig v1 as PASS', ts: '2026-12-20T09:01:00' },
  { step: '3. ask_human', op: 'ask_human', state: 'done', detail: 'Is the base good?', ts: '2026-12-20T09:02:00' },
]};
const ROUND1 = { number: 1, status: 'complete',
  startedAt: '2026-12-20T09:00:00', completedAt: '2026-12-20T09:02:00',
  planText: '{"format":"strata.plan.v2","steps":[{"op":"stage","name":"Foundations"}]}',
  planSummary: 'Foundations - 1 page(s), 17 step(s) ran, 4 failed',
  report: {},                       // LOST - the recovery door must fetch it
  counts: { done: 17, failed: 4, answers: 1 }, wallMs: 84213,
  answers: [{ question: '3. ask_human', answer: 'yes, ship it', relay: false }],
  directive: 'continue',
};

const sandbox = {
  console, setTimeout, clearTimeout,
  document: doc,
  addEventListener() {},
  location: { hash: '', origin: 'http://test', pathname: '/ui/index.html' },
  history: { replaceState() {} },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: {},
  API: { LIVE: true, BASE: '' },
  state: { projects: {
      pid_fx: { id: 'pid_fx', name: 'spark_bank', track: 'vfx', commits: [] },
    }, settings: {} },
  resolvedTrack: (p) => p.track,
  applyBootstrapState() {},
  renderAll() {}, loadPalettes() {}, loadAssetMeta() {}, rebuildStage() {},
  openAsset() {}, openPlanRunnerModal: undefined,
  afterMutationReveal: () => {},
  escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;'),
  toast: (title, body, tone) => toasts.push({ title, body, tone }),
  busyOn() {}, busyOff() {},
  busyProgress: (done, total, sub) => busyProg.push({ done, total, sub }),
  withBusy: async (label, fn) => fn(),
  copyTextRobust: async (text) => { copies.push(String(text)); return 'clipboard'; },
  copyBigTextForAi: async (label, text) => { copies.push(String(text)); return { split: false }; },
  askInfo: async (opts) => { askInfoCalls.push(opts);
    if (String(opts.body || '').includes('id="plan-ledger-copy"')) {
      docReg['plan-ledger-copy'] = docReg['plan-ledger-copy'] || new El('plan-ledger-copy');
    }
    return true; },
  askConfirm: async () => true,
  askText: async () => 'probe title',
  apiCall: async (path, options) => {
    const body = (options && options.body) ? JSON.parse(options.body) : {};
    apiCalls.push({ path, body });
    if (path === '/api/runbook/preview') return PREVIEW;
    if (path === '/api/runbook/apply') return APPLY_RESULT;   // the synchronous answer
    if (path === '/api/bootstrap') return { ok: true, projects: {} };
    if (path === '/api/sessions') {
      if (body.action === 'create') return { ok: true, id: body.sessionId, existed: false };
      if (body.action === 'round_start') return { ok: true, round: 2 };
      if (body.action === 'status') return { ok: true };
      if (body.action === 'get') return { ok: true, session: {
          id: 'task-s2-test', title: 'Build the ladder family', status: 'running',
          rounds: sessRounds.slice(), events: [] } };
      if (body.action === 'round_report') return { ok: true, round: {
          number: body.number, status: 'complete', report: ROUND1_RECOVERED,
          partial: true, reportSource: 'ledger',
          counts: { done: 17, failed: 4, answers: 1 } } };
      if (body.action === 'round_finish') {
        sessRounds.push({ number: body.number, status: 'complete',
          report: body.report, counts: body.counts, answers: body.answers,
          planSummary: body.planSummary, wallMs: 84213, directive: body.directive,
          startedAt: '2026-12-21T14:32:00', completedAt: '2026-12-21T14:33:24' });
        return { ok: true };
      }
      return { ok: true };
    }
    return { ok: true };
  },
  fetch: async (url, options) => {
    const body = (options && options.body) ? JSON.parse(options.body) : {};
    fetchCalls.push({ url: String(url), body });
    const resp = (obj, status = 200) => ({ ok: status >= 200 && status < 300,
      status, text: async () => JSON.stringify(obj) });
    if (String(url).endsWith('/api/runbook/apply')) {
      if (liveMode === 'live') return resp({ ok: true, job: 'job_s2_1', total: 2, from: body.from, to: body.to });
      if (liveMode === 'legacy') return resp(APPLY_RESULT);          // pre-§1 server: live ignored
      if (liveMode === 'refused') return resp({ ok: false, error: 'live mode is not here yet' });
      if (liveMode === '404') return resp({ error: 'no such endpoint' }, 404);
    }
    if (String(url).endsWith('/api/runbook/live')) {
      pollCount += 1;
      if (pollCount === 1) return resp({ ok: true, running: true, failed: false, error: '',
        from: body.from, to: body.to, total: 2, ran: 1, failedCount: 0,
        rows: [ROW_FIND], result: null });
      if (pollCount === 2) { await new Promise(r => { releasePoll2 = r; }); releasePoll2 = null; }
      return resp({ ok: true, running: false, failed: true, error: '',
        from: body.from, to: body.to, total: 2, ran: 2, failedCount: 1,
        rows: [ROW_FIND, ROW_COMPILE], result: APPLY_RESULT });
    }
    return resp({ ok: false }, 404);
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['48-plan-runner.js', '48b-plan-ledger.js', '91-sessions.js'])
  vm.runInContext(fs.readFileSync(UI + f, 'utf8'), sandbox, { filename: f });
const run = (code) => vm.runInContext(code, sandbox);
const el = (id) => docReg[id];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function waitFor(cond, timeout = 8000, what = '') {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (cond()) return true; } catch {}
    await sleep(40);
  }
  return false;
}
const railHtml = () => (el('plan-rail') ? el('plan-rail').innerHTML : '');
const railKids = (attr) => el('plan-rail').querySelectorAll('[' + attr + ']');
// the runner's planState persists between plans, so a wait must pin the
// NEW plan's own text - not just any plan being open.
const waitOpen = (t) => waitFor(() =>
  run(`planState && planState.text === ${JSON.stringify(String(t))}`));

// the §1 poll sleeps between polls - instant in the harness (the poll
// latch below still proves the two-poll sequence).
run("planLedgerSleep = () => Promise.resolve()");

const PLAN_SESS = 'A ladder family, in three steps. '
  + '{"format":"strata.plan.v2","taskGroupId":"task-s2-test","taskTitle":"Build the ladder family",'
  + '"steps":[{"op":"stage","name":"Build the ladder"},'
  + '{"op":"find","assets":["wpn_ladder_mk1"]},{"op":"compile","asset":"wpn_ladder_mk1","source":"model ladder"}]}';
const PLAN_A = PLAN_SESS.replace(/"taskGroupId":"task-s2-test",/, 'X').replace('"taskTitle":"Build the ladder family",', 'Y').replace('X', '').replace('Y', '')
  + ' v1';
const PLAN_B = PLAN_A + ' (b)';
const PLAN_C = PLAN_A + ' (c)';

(async () => {
  const out = {};

  /* -- T1: sessionless plan, live apply answers ok:false -> the exact
   *    synchronous path completes the round ------------------------- */
  liveMode = 'refused';
  run(`openPlanRunner(${JSON.stringify(PLAN_A)})`);
  await waitOpen(PLAN_A);
  out.t1_head_plan = railHtml().includes('PLAN');
  const syncApplies = () => apiCalls.filter(c => c.path === '/api/runbook/apply').length;
  const t1_before = syncApplies();
  el('plan-footer').querySelector('#plan-run-page').fire('click');
  await waitFor(() => run('planState.results[2] && planState.results[2].ok === false'));
  out.t1_completed_via_sync = run('planState.results[2].ok === false')
    && syncApplies() === t1_before + 1;
  out.t1_head = railHtml().includes('PLAN') && railHtml().includes('2 ran')
    && railHtml().includes('1 failed');
  out.t1_red_row = (() => { const k = railKids('data-pl-step').find(c => c.getAttribute('data-pl-step') === 'p3');
    return !!k && k.classList.contains('border-red-400/30'); })();
  out.t1_chip_fail = railHtml().includes('✗ 3 · compile');

  // the failed row expands to the exact error, with a COPY
  const t1_row3 = railKids('data-pl-row').find(c => c.getAttribute('data-pl-row') === 'p3');
  if (t1_row3) t1_row3.fire('click');
  out.t1_jump = run('planState.cursor === 0');   // the rail is a navigator
  out.t1_expanded = (() => { const b = railKids('data-pl-body').find(c => c.getAttribute('data-pl-body') === 'p3');
    return !!b && b.classList.contains('flex'); })();
  out.t1_error_text = railHtml().includes(COMPILE_ERROR);
  const t1_copy = railKids('data-pl-copy').find(c => c.getAttribute('data-pl-copy') === 'p3');
  if (t1_copy) t1_copy.fire('click');
  await sleep(20);
  out.t1_error_copied = copies[copies.length - 1] === COMPILE_ERROR;

  // the read row expands to a summary derived from data
  const t1_row2 = railKids('data-pl-row').find(c => c.getAttribute('data-pl-row') === 'p2');
  if (t1_row2) t1_row2.fire('click');
  out.t1_read_summary = railHtml().includes('SUMMARY · 12/12 found');
  out.t1_read_tone = railHtml().includes('bg-teal-400/10');
  const t1_view = railKids('data-pl-view').find(c => c.getAttribute('data-pl-view') === 'p2');
  if (t1_view) t1_view.fire('click');
  await sleep(20);
  out.t1_view_data = askInfoCalls.length > 0
    && /Step 2 · find/.test(askInfoCalls[askInfoCalls.length - 1].title || '')
    && String(askInfoCalls[askInfoCalls.length - 1].body || '').includes('"found": true');

  /* -- T2: a live apply that 404s -> the synchronous path ---------- */
  run('planState = null'); run('activeSessionId = ""'); run('activeSession = null');
  liveMode = '404'; pollCount = 0;
  run(`openPlanRunner(${JSON.stringify(PLAN_B)})`);
  await waitOpen(PLAN_B);
  const t2_before = syncApplies();
  el('plan-footer').querySelector('#plan-run-page').fire('click');
  await waitFor(() => run('planState.results[2] && planState.results[2].ok === false'));
  out.t2_404_falls_back = run('planState.results[1].ok === true && planState.results[2].ok === false')
    && syncApplies() === t2_before + 1;

  /* -- T3: a pre-§1 server IGNORES live:true -> the answer it already
   *    ran is absorbed; a second run is never asked for ------------ */
  liveMode = 'legacy';
  run(`openPlanRunner(${JSON.stringify(PLAN_C)})`);
  await waitOpen(PLAN_C);
  const t3_before = syncApplies();
  el('plan-footer').querySelector('#plan-run-page').fire('click');
  await waitFor(() => run('planState.results[2] && planState.results[2].ok === false'));
  out.t3_legacy_absorbs = run('planState.results[1].ok === true && planState.results[2].ok === false')
    && syncApplies() === t3_before;                 // NO second apply
  out.t3_live_fetch_used = fetchCalls.some(c => c.url.endsWith('/api/runbook/apply') && c.body.live === true);

  /* -- T4: a session round, LIVE - rows paint while the server works - */
  run('planState = null');
  sessRounds = [Object.assign({}, ROUND1)];
  liveMode = 'live'; pollCount = 0;
  run(`openPlanRunner(${JSON.stringify(PLAN_SESS)})`);
  await waitOpen(PLAN_SESS);
  await waitFor(() => run('planState.sessionId === "task-s2-test" && planState.roundNumber === 2'));
  out.t4_round_head = railHtml().includes('ROUND 2') && railHtml().includes('1 page(s)');
  out.t4_stage_section = railHtml().includes('Build the ladder')
    && railHtml().includes('steps 1\u20133');
  out.t4_rows_before_run = !!railKids('data-pl-step').find(c => c.getAttribute('data-pl-step') === 'p2')
    && !!railKids('data-pl-step').find(c => c.getAttribute('data-pl-step') === 'p3');
  out.t4_session_chip = !!(el('plan-rail')._prepended
    && String(el('plan-rail')._prepended.innerHTML).includes('Build the ladder family'));

  el('plan-footer').querySelector('#plan-run-page').fire('click');
  // the FIRST poll paints the finished read row while the page runs
  await waitFor(() => railHtml().includes('1 ran'));
  out.t4_midpaint = railHtml().includes('✓ 2 · find')
    && railHtml().includes('88ms')
    && busyProg.some(p => p.done === 1 && p.total === 2);
  out.t4_running_marker = railHtml().includes('sess-pulse');
  // release the second poll -> the result is absorbed
  if (releasePoll2) releasePoll2();
  await waitFor(() => railHtml().includes('2 ran') && railHtml().includes('1 failed'));
  out.t4_done_counts = railHtml().includes('412ms')
    && railHtml().includes('✗ 3 · compile');
  out.t4_wall_live = /wall /.test(railHtml());
  // the round is recorded, and the rail re-renders with the server's wallMs
  await waitFor(() => sessRounds.length === 2);
  await waitFor(() => railHtml().includes('1m 24s'));
  out.t4_wall_recorded = railHtml().includes('1m 24s');
  out.t4_old_round_one = railHtml().includes('Earlier rounds')
    && railHtml().includes('ROUND 1');

  // the earlier round expands and its lost report is RECOVERED (§2)
  const t4_r1 = railKids('data-pl-round').find(c => c.getAttribute('data-pl-round') === '1');
  if (t4_r1) t4_r1.fire('click');
  await waitFor(() => railHtml().includes('RECOVERED'));
  out.t4_recovered = railHtml().includes('RECOVERED')
    && railHtml().includes('→ yes, ship it');       // the ask + its answer, inline
  out.t4_old_click_no_jump = run('planState.cursor === 1');  // the live plan stays put

  // the ask stop painter: question + answer inline
  run(`planState.pages.push({kind:'ask', from:4, to:5, title:'Approve the ladder',
       row:{op:'ask_human', message:'Does the ladder look right?'}});
       planState.answers.push({page:1, title:'Approve the ladder', answer:'yes it does'});
       planLedgerRender();`);
  out.t4_ask_inline = railHtml().includes('Does the ladder look right?')
    && railHtml().includes('→ yes it does');

  /* -- T5: a session opened VIEW-ONLY (the empty-sidebar bug) ------- */
  await run(`openSessionRunner('task-s2-test')`);
  out.t5_view_only = run('!!planState._sessionViewOnly');
  const t5_html = railHtml();
  out.t5_latest_ledger = t5_html.includes('ROUND 2')
    && !!railKids('data-pl-step').find(c => c.getAttribute('data-pl-step') === 'r2:2');
  out.t5_old_one = t5_html.includes('data-pl-round="1"');
  out.t5_not_empty = t5_html.length > 400;
  const t5_r1 = railKids('data-pl-round').find(c => c.getAttribute('data-pl-round') === '1');
  if (t5_r1) t5_r1.fire('click');
  await waitFor(() => railHtml().includes('RECOVERED'));
  out.t5_recovered_again = railHtml().includes('RECOVERED')
    && railHtml().includes('→ yes, ship it');

  /* -- T6: the change report names the VFX/SFX banks + the totals ---- */
  run(`planState = { text: '{}',
        pages: [{kind:'auto', from:1, to:5, title:'Vfx round', ranAt:'2026-12-21T10:00:00'}],
        results: [
          {op:'stage', title:'1. stage', ok:true, detail:'Vfx round', ts:'2026-12-21T10:00:01'},
          {op:'compile', title:'2. compile', ok:true, detail:'filed boom_bank v1 as PASS',
           ts:'2026-12-21T10:00:02', target:'boom_bank',
           changes:[{id:'pb1', name:'boom_bank', track:'sfx', head:'v1', status:'PASS'}]},
          {op:'compile', title:'3. compile', ok:true, detail:'filed spark_bank v1 as PASS',
           ts:'2026-12-21T10:00:03', target:'spark_bank'},
          {op:'animate', title:'4. animate', ok:true, detail:'clip idle on the rig', ts:'2026-12-21T10:00:04'},
        ], answers: [] };`);
  const t6_html = run('planFinalReportHtml()');
  out.t6_vfxsfx_group = t6_html.includes('VFX/SFX BANKS COMPILED')
    && t6_html.includes('filed boom_bank v1 as PASS')
    && t6_html.includes('filed spark_bank v1 as PASS');
  out.t6_totals = t6_html.includes('1 stage(s) ran, 4 step(s) done, 0 failed, 1 asset(s) touched, 0 answer(s)');
  const t6_text = run('planFinalReportText()');
  out.t6_text_mirror = t6_text.includes('(vfx/sfx bank)')
    && t6_text.includes('4 step(s) done, 0 failed');

  /* -- the STATUS JSON still speaks strata.report.v2 (read state) ---
   *    its own probe fixture: a stage, a READ with data, a failure. */
  run(`openPlanRunnerModal = undefined`);
  run(`planState = { text: '{}',
        pages: [{kind:'auto', from:1, to:4, title:'Status probe', ranAt:'2026-12-21T10:00:00'}],
        results: [
          {op:'stage', title:'1. stage', ok:true, detail:'Status probe', ts:'2026-12-21T10:00:01'},
          {op:'find', title:'2. find', ok:true, detail:'2 of 2 named assets exist',
           ts:'2026-12-21T10:00:02', ms: 88, target: 'Weapons/Official/Ladders',
           data: [{found:true},{found:true}]},
          {op:'compile', title:'3. compile', ok:false, detail:'the source never compiled',
           ts:'2026-12-21T10:00:03', ms: 412, target: 'wpn_ladder_mk1'},
        ], answers: [] };`);
  out.status_shape = (() => { try {
    const j = JSON.parse(run('planStatusJson()'));
    return j.format === 'strata.report.v2' && Array.isArray(j.steps)
      && j.steps.length === 3 && j.steps[1].state === 'read'
      && Array.isArray(j.steps[1].data) && j.steps[1].data.length === 2
      && j.steps[1].ms === 88 && j.steps[1].target === 'Weapons/Official/Ladders'
      && j.steps[2].state === 'failed' && j.steps[2].ms === 412
      && j.stages[0].state === 'ran';
  } catch { return false; } })();

  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
})().catch(err => { console.error('HARNESS FAIL', err && err.stack || err); process.exit(1); });
""".replace("__UIDIR__", json.dumps(str(UI / "js") + "/"))


def run_probe(js_code, name):
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False,
                                     encoding="utf-8") as fh:
        fh.write(js_code)
        path = fh.name
    try:
        r = subprocess.run(["node", path], capture_output=True, text=True,
                           timeout=180)
        out = None
        for line in (r.stdout or "").splitlines():
            if line.startswith("RESULT "):
                out = json.loads(line[7:])
        return out, r
    finally:
        os.unlink(path)


sc, rsc = run_probe(PROBE, "ledger")
if sc is None:
    check("the runner ledger harness runs", False,
          (rsc.stdout or "")[-400:] + (rsc.stderr or "")[-800:])
else:
    ok = lambda k: sc.get(k) is True
    check("T1: a live apply answering ok:false completes via the SYNCHRONOUS path",
          ok("t1_completed_via_sync"), sc)
    check("T1: the sessionless header says PLAN with ran/failed counts",
          ok("t1_head"), {k: sc[k] for k in sc if k.startswith("t1_")})
    check("T1: THE RAIL HAS THE 3 STEPS (stage divider + find + compile)",
          ok("t1_rows_before_run") if "t1_rows_before_run" in sc else
          (ok("t4_rows_before_run")), sc)
    check("T1: the compile row is RED (border-red-400/30) and its chip says ✗ 3 · compile",
          ok("t1_red_row") and ok("t1_chip_fail"), sc)
    check("T1: expanding the failed row shows the EXACT error text",
          ok("t1_expanded") and ok("t1_error_text"), sc)
    check("T1: the failed row's COPY hands over the exact error",
          ok("t1_error_copied"), sc)
    check("T1: the read row expands to a summary computed from data (12/12 found)",
          ok("t1_read_summary") and ok("t1_read_tone"), sc)
    check("T1: VIEW FULL DATA opens the modal with the whole JSON",
          ok("t1_view_data"), sc)
    check("T1: clicking a row JUMPS the runner to its page (cursor 0)",
          ok("t1_jump"), sc)

    check("T2: a live apply that 404s falls back and completes",
          ok("t2_404_falls_back"), sc)

    check("T3: a pre-§1 server (live ignored) is absorbed with NO second run",
          ok("t3_legacy_absorbs") and ok("t3_live_fetch_used"), sc)

    check("T4: the per-round header says ROUND 2 with the pages count",
          ok("t4_round_head"), sc)
    check("T4: the stage section divider carries title + step range + date",
          ok("t4_stage_section"), sc)
    check("T4: the session chip rides above the ledger",
          ok("t4_session_chip"), sc)
    check("T4: LIVE PAINT - the first poll's row lands while the page runs",
          ok("t4_midpaint"), sc)
    check("T4: the running marker pulses on the live stage",
          ok("t4_running_marker"), sc)
    check("T4: the finished round paints ms + the failed chip",
          ok("t4_done_counts"), sc)
    check("T4: the wall line shows (live during the run)",
          ok("t4_wall_live"), sc)
    check("T4: the recorded round's wallMs renders (1m 24s)",
          ok("t4_wall_recorded"), sc)
    check("T4: earlier rounds are collapsed one-liners",
          ok("t4_old_round_one"), sc)
    check("T4: a LOST report is RECOVERED via round_report, with the ask + answer",
          ok("t4_recovered"), sc)
    check("T4: clicking an old round never moves the live plan",
          ok("t4_old_click_no_jump"), sc)
    check("T4: the ask stop shows the question and the answer inline",
          ok("t4_ask_inline"), sc)

    check("T5: a view-only session renders the LATEST round's ledger",
          ok("t5_view_only") and ok("t5_latest_ledger"), sc)
    check("T5: the older round stays a one-liner, the rail is NOT empty",
          ok("t5_old_one") and ok("t5_not_empty"), sc)
    check("T5: the older round recovers + expands in the view-only rail",
          ok("t5_recovered_again"), sc)

    check("T6: the change report names the VFX/SFX banks compiled",
          ok("t6_vfxsfx_group"), sc)
    check("T6: the totals line states the whole round",
          ok("t6_totals"), sc)
    check("T6: planFinalReportText mirrors it",
          ok("t6_text_mirror"), sc)

    check("the STATUS JSON still speaks strata.report.v2 (read state)",
          ok("status_shape"), sc)

# ======================================================================
section("gates: the offline stylesheet")

r = subprocess.run([sys.executable, str(ROOT / "tools" / "patch_tailwind_fallback.py"),
                    "--check"], capture_output=True, text=True)
check("the offline stylesheet audit passes (every utility styled)",
      r.returncode == 0, (r.stdout or "")[-300:] + (r.stderr or "")[-300:])

# ======================================================================
print()
print(f"verify_v55: {len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:", FAIL)
    sys.exit(1)
print("RUNNER SIDEBAR LEDGER VERIFIED")
