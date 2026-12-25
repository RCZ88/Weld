#!/usr/bin/env python3
"""verify_v56_automate_catalogue - 2026.12.21-5, THE AUTOMATE
CATALOGUE ROUND.

The operator's words:

  "we need to MAKE SURE THAT ALL OF THE AUTOMATION FEATURES IS SHOWN
   PROPERLY AND LIKE HAS THE PROPER UI THAT REPRESENTS THE SESSION...
   THE FEATURES LIKE DOWNLOAD, editing stuff, creating new stuff, and
   all of the action, SHOULD BE VISUALLY SHOWN. LIKE CLEARLY
   CATEGORIZED ON WHAT EACH OF THEM ARE... it should show THE CLEAR
   TOTAL AND ALL THE STUFF THAT IS DONE by the automation."

The law this round installs, and what this file proves:

  1. THE ACTION CATALOGUE. The AUTOMATE panel carries "WHAT A PLAN CAN
     DO - every action, categorized": the six categories (BUILD /
     CHANGE / READ & CHECK / EXPORT & DOWNLOAD / STAGE & FLOW /
     MAINTAIN) as collapsible sections, every op row with its chip,
     its fields and its one-line purpose. GET /api/runbook/ops feeds
     it; when that endpoint 404s the LOCAL registry (copied verbatim
     from studio/runbook.py) renders instead - behaviorally proven
     both ways in node.
  2. THE COPY EXAMPLES. Every row carries a COPY button that hands
     over a ready-to-paste one-line step JSON for that op - driven
     through the real delegation in node, asserted on the clipboard.
  3. THE TOTALS STRIP. "ALL THE STUFF THAT IS DONE": sessions (active
     vs completed), rounds, steps ran, steps failed, ASSETS TOUCHED
     (summed from steps[].changes[].name, entries without changes[]
     skipped without failing) and the by-category chips - sums proven
     against a fixed fixture.
  4. THE EXPORTS CARD. The mirror (GET /api/paths), RECENT EXPORTS
     (POST /api/export/recent, hidden when it 404s), and the quick
     EXPORT-THE-SELECTION door (POST /api/export/layout with the
     selection's ids + chip formats) that reports the written files
     with byte sizes and a copyable root. On a 404 it says "this
     build's server predates the exports card", never an error.
  5. VIEW STEPS. Every history round opens its full step rows in a
     modal (askInfo) with a COPY-ALL; the contract's history `get`
     action feeds it, the cached list entry answers when the server
     predates the action - both proven here.

Static gates + the v46/v53 node harness pattern (the real
51-automate-panel.js and 58-automate-extras.js evaluated in a
DOM-stubbed context, clicks driven through captured delegated
listeners) + node syntax gates + the offline stylesheet gate. Fully
offline.
"""

import subprocess
import sys
import os
import json
import tempfile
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


js51 = (UI / "js" / "51-automate-panel.js").read_text(encoding="utf-8")
js58 = (UI / "js" / "58-automate-extras.js").read_text(encoding="utf-8")
runbook = (ROOT / "studio" / "runbook.py").read_text(encoding="utf-8")

# ======================================================================
section("static: the panel ships the three overview cards")

check("51: the overview wrapper exists (TOTALS on top, then CATALOGUE, then EXPORTS)",
      'id="automate-overview-cards"' in js51
      and js51.index('id="automate-totals-card"')
      < js51.index('id="automate-ops-card"')
      < js51.index('id="automate-exports-card"')
      < js51.index('id="automate-plan-card"'))
check("51: the overview cards sit above every pre-existing card",
      js51.index('id="automate-overview-cards"') < js51.index('id="automate-plan-card"')
      and js51.index('id="automate-overview-cards"') < js51.index('id="automate-plan-history"')
      and js51.index('id="automate-overview-cards"') < js51.index('id="automate-prompt-links"'))
check("51: the overview re-reads on every panel open",
      "renderAutomateTotals()" in js51 and "renderAutomateOpsCatalogue()" in js51
      and "renderAutomateExportsCard()" in js51)
check("51: the order guard keeps the overview above the later-arriving cards",
      "function automateOverviewOrder" in js51
      and "window.addEventListener('load', () => automateOverviewOrder())" in js51)
check("51: the pre-existing cards survive untouched",
      'id="automate-plan-card"' in js51 and 'id="automate-plan-history"' in js51
      and 'id="automate-prompt-links"' in js51 and 'id="automate-plan-slot"' in js51
      and 'id="automate-batch-map"' in js51 and 'id="automate-batch-customize"' in js51
      and 'id="auto-hist-rows"' in js51 and 'data-get-example' in js51)

# ======================================================================
section("static: the catalogue, the totals, the exports, the view-steps")

check("58: the six canonical categories are hardcoded in order",
      "RUNBOOK_CATEGORY_ORDER" in js58
      and all(c in js58 for c in
              ("'BUILD'", "'CHANGE'", "'READ & CHECK'", "'EXPORT & DOWNLOAD'",
               "'STAGE & FLOW'", "'MAINTAIN'")))
check("58: the local fallback catalogue carries the registry's ops",
      "RUNBOOK_OPS_FALLBACK" in js58
      and all(op in js58 for op in ("'create'", "'compile'", "'animate'",
                                    "'world.validate'", "'revisions'",
                                    "'report'", "'export'", "'ask_human'",
                                    "'fixbatch'", "'cleanup'", "'delete'")))
check("58: the fallback wording is verbatim from studio/runbook.py",
      "compile a full design document as the next revision of that asset" in js58
      and "compile a full design document as the next revision of that asset" in runbook
      and "make a folder (parents included) so later steps can file into it" in js58
      and "make a folder (parents included) so later steps can file into it" in runbook)
check("58: the copy examples exist for the catalogue ops",
      "RUNBOOK_OP_EXAMPLES" in js58
      and "compile: { op: 'compile', asset: '<asset name>',"
          " source: '<the full design document>'" in js58.replace('\n', ' '))
check("58: GET /api/runbook/ops is feature-detected with a local fallback",
      "apiCall('/api/runbook/ops'" in js58 and "RUNBOOK_OPS_FALLBACK" in js58)
check("58: the budget revision chip says 'shape budget rev'",
      "shape budget rev" in js58)
check("58: the totals read sessions + history and count assets touched",
      "'/api/sessions'" in js58 and "action: 'list'" in js58
      and "assetsTouched" in js58 and "changes" in js58)
check("58: the exports card reuses the settings page's mirror call",
      "apiCall('/api/paths', { method: 'GET' }" in js58)
check("58: the exports card feature-detects the new endpoints",
      "'/api/export/recent'" in js58 and "'/api/export/layout'" in js58
      and "predates the exports card" in js58)
check("58: the launcher exports the selection ids + chip formats",
      "automateExportSelectionIds" in js58 and "state.selection" in js58
      and "state.activeProjectId" in js58)
check("58: VIEW STEPS asks the history get action and degrades",
      "action: 'get'" in js58 and "automationViewSteps" in js58
      and "_automationEntryCache" in js58)
check("58: the COPY-ALL rides the askInfo actions row",
      "COPY ALL STEPS" in js58)
check("58: every interactive row is delegated, never re-wired",
      "wireAutomateOverview" in js58
      and "data-ops-copy" in js58 and "data-exports-run" in js58
      and "data-autoview" in js58)
check("the pre-existing history surfaces keep their doors",
      "data-autohist-reopen" in js58 and "auto-hist-rows" in js51
      and "WHAT HAS RUN" in js51)
check("107: the action ledger is untouched by this round (still parses + wired)",
      "renderActionLedger" in (UI / "js" / "107-action-ledger.js").read_text(encoding="utf-8"))

# ======================================================================
section("node: the reworked files parse")

for f in ("51-automate-panel.js", "58-automate-extras.js",
          "107-action-ledger.js"):
    r = subprocess.run(["node", "--check", str(UI / "js" / f)],
                       capture_output=True, text=True)
    check(f"node --check {f}", r.returncode == 0, r.stderr[:200])

# ======================================================================
section("behavior: the real panel, driven like the UI drives it")

PROBE = r"""
// The catalogue harness: the REAL 51-automate-panel.js and
// 58-automate-extras.js, loaded into a DOM-stubbed sandbox, the panel
// OPENED through the real setAutomateOpen, the cards' delegated
// listeners driven with hand-built targets. Every copy lands in
// `copied`, every dialog in `asked`, every call in `calls`.
const fs = require('fs'), vm = require('vm');
const UI = __UIDIR__;

const els = {};
function makeEl(id) {
  const listeners = {};
  const el = {
    id: id || '', value: '', innerHTML: '', textContent: '', title: '',
    disabled: false, style: {}, rows: 0, checked: false,
    dataset: {},
    classList: { add(){}, remove(){}, toggle(){}, contains: () => false },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    fire(type, ev) { (listeners[type] || []).forEach(fn => fn(ev || { target: el })); },
    querySelector: () => (el._sp = el._sp || makeEl(id + ':span')),
    querySelectorAll: () => [],
    getAttribute: () => '', setAttribute(){}, removeAttribute(){},
    appendChild() {}, insertBefore() {}, remove() {},
    getContext: () => null,
  };
  return el;
}
const doc = {
  getElementById: (id) => (els[id] = els[id] || makeEl(id)),
  createElement: (tag) => makeEl('el:' + tag),
  querySelector: () => makeEl('doc:q'),
  querySelectorAll: () => [],
  addEventListener() {},
  body: { appendChild() {} },
};

const copied = [];
const asked = [];
const toasts = [];
const calls = [];
const mode = { missing: [], histGetReturnsList: false };

// ---- fixtures ------------------------------------------------------
const SERVER_OPS = {
  ok: true, budgetRevision: '2026.12.21-5',
  categories: [
    { name: 'BUILD', ops: [
      { op: 'compile', fields: 'asset, source, note?',
        does: 'compile a full design document as the next revision of that asset' },
      { op: 'create', fields: 'name, track, folder?, brief?',
        does: 'make a new, empty asset of that track' } ] },
    { name: 'CHANGE', ops: [
      { op: 'resize', fields: 'assets, factor', does: 'scale the geometry' } ] },
    { name: 'READ & CHECK', ops: [
      { op: 'validate', fields: 'assets? or folder?', does: 'automated diagnostics' } ] },
    { name: 'EXPORT & DOWNLOAD', ops: [
      { op: 'export', fields: 'assets, formats?', does: 'export the named assets as a set' } ] },
    { name: 'STAGE & FLOW', ops: [
      { op: 'stage', fields: 'name, note?', does: 'open a named page in the plan runner' } ] },
    { name: 'MAINTAIN', ops: [
      { op: 'cleanup', fields: 'what', does: 'tidy the library' } ] },
    // an unknown category must survive normalization, after the six
    { name: 'MISC', ops: [ { op: 'validate_plan', fields: 'plan?',
                            does: 'the pre-flight as a step' } ] },
  ],
};
const FIXTURE_SESSIONS = [
  { id: 'task-a', title: 'A', status: 'running', rounds: 2 },
  { id: 'task-b', title: 'B', status: 'completed', rounds: 4 },
  { id: 'task-c', title: 'C', status: 'waiting_for_ai', rounds: 1 },
];
const FIXTURE_STEPS_E7 = [
  { op: 'compile', title: '3. compile', ok: true, detail: 'filed v3 as PASS',
    ms: 412, target: 'wpn_cutter_mk1',
    changes: [{ name: 'wpn_cutter_mk1', track: 'model', head: 'v3', status: 'PASS' }] },
  { op: 'export', title: '4. export', ok: true, detail: '2 file(s) at the root',
    changes: [{ name: 'wpn_cutter_mk1', track: 'model', head: 'v3', status: 'PASS' }] },
  { op: 'validate', title: '5. validate', ok: false, detail: '2 unbound slot(s)',
    changes: [] },
];
const FIXTURE_STEPS_E9 = [
  { op: 'move', title: '1. move', ok: true, detail: '2 asset(s) filed',
    changes: [{ name: 'crate_a', status: 'PASS' }, { name: 'wpn_cutter_mk1', status: 'PASS' }] },
  { op: 'stage', title: '2. stage', ok: true, detail: 'page 2', changes: [] },
];
const FIXTURE_ENTRIES = [
  { id: 9, at: '2026-12-22T09:00:00', kind: 'plan', summary: 'refile the crates',
    ok: true, steps: FIXTURE_STEPS_E9, stepCount: 2, stepDone: 2, progress: 100 },
  { id: 7, at: '2026-12-22T10:14:00', kind: 'plan', summary: 'cutter round 2',
    ok: false, steps: FIXTURE_STEPS_E7, stepCount: 3, stepDone: 2, progress: 66.7 },
];
const FIXTURE_RECENT = [
  { path: 'exports/engine_handoff/model/x_v1.glb', bytes: 8123,
    at: '2026-12-22T10:14:03' },
  { path: 'exports/engine_handoff/manifest.json', bytes: 410,
    at: '2026-12-22T10:14:03' },
];
const FIXTURE_LAYOUT = {
  ok: true,
  files: [
    { path: 'model/Weapons/x_v1.glb', bytes: 8123, asset: 'wpn_cutter_mk1', rev: 'v1' },
    { path: 'model/Weapons/x_v1.json', bytes: 2210, asset: 'wpn_cutter_mk1', rev: 'v1' },
  ],
  root: '/tmp/s3test/exports/engine_handoff',
  manifestPath: '/tmp/s3test/exports/engine_handoff/manifest.json',
  skipped: [{ asset: 'broken_one', rev: 'v1', msg: 'This revision does not compile' }],
};

// ---- the endpoint router -------------------------------------------
const apiCall = async (path, options) => {
  const method = ((options || {}).method) || 'GET';
  let body = null;
  try { body = (options && options.body) ? JSON.parse(options.body) : null; } catch { body = null; }
  calls.push({ path, method, body });
  if ((mode.missing || []).includes(path)) throw new Error('API 404');
  if (path === '/api/runbook/ops') return SERVER_OPS;
  if (path === '/api/sessions') return { ok: true, sessions: FIXTURE_SESSIONS };
  if (path === '/api/automation/history' && method === 'POST'
      && body && body.action === 'get') {
    if (mode.histGetReturnsList) {
      return { ok: true, entries: FIXTURE_ENTRIES,
               totals: { automations: 2, steps: 5, stepsDone: 4, progress: 80 } };
    }
    return { ok: true, entry: { id: 7, at: '2026-12-22T10:14:00', kind: 'plan',
      summary: 'cutter round 2', ok: false, counts: { done: 2, failed: 1 },
      steps: FIXTURE_STEPS_E7 } };
  }
  if (path === '/api/automation/history') {
    return { ok: true, entries: FIXTURE_ENTRIES,
             totals: { automations: 2, steps: 5, stepsDone: 4, progress: 80 } };
  }
  if (path === '/api/paths') {
    return { ok: true, workspace: '/tmp/s3test',
             exportMirror: { dir: '/home/op/mirror', enabled: true, writable: true } };
  }
  if (path === '/api/export/recent') return { ok: true, files: FIXTURE_RECENT };
  if (path === '/api/export/layout') return FIXTURE_LAYOUT;
  throw new Error('no stub for ' + path);
};

const sandbox = {
  console,
  setTimeout: (fn) => { fn(); return 0; },   // resolve at once: no races
  clearTimeout() {},
  document: doc,
  window: { addEventListener() {}, location: { protocol: 'http:' } },
  state: {
    selection: ['pid1', 'pid2'],
    activeProjectId: 'pid2',
    projects: { pid1: { name: 'wpn_cutter_mk1' }, pid2: { name: 'crate_a' } },
    settings: {},
  },
  sceneModeOn: false,
  API: { LIVE: true },
  escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
                              .replace(/>/g, '&gt;'),   // the REAL 03-ui-kit one: quotes are NOT escaped
  prettyBytes: (n) => n < 1024 ? n + ' B' : (n / 1024).toFixed(1) + ' KB',
  toast: (title, body, tone) => toasts.push({ title, body, tone }),
  copyTextRobust: async (t) => { copied.push(String(t)); return 'clipboard'; },
  // (2026.12.23-9) the report-shaped copies moved onto the big-copy door
  // (03-ui-kit's copyBigTextForAi, COMPACTIBLE): under the split maximum
  // it IS the ordinary clipboard copy, so the stub mirrors exactly that -
  // small texts land in `copied` unchanged, big ones would split (never
  // tested here; these fixtures are small).
  copyBigTextForAi: async (label, text, opts) => {
    copied.push(String(text));
    return { split: false, how: 'clipboard', size: String(text).length };
  },
  askInfo: (opts) => { asked.push(opts); return Promise.resolve(true); },
  apiCall,
  planLoadSaved: () => null,
  planHistoryAll: () => [],
  openPlanRunner() {}, openRunbook() {}, openBatchMapping() {},
  openBatchCustomize() {}, openAutomationHistory() {}, openSourcesView() {},
  openImportsLedger() {}, openPromptPalette() {}, promptShelfSearch() {},
  switchRightTab() {}, setSceneMode() {}, refreshVcsHeaderPill() {},
  renderAutoHistorySummary: async () => {},
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(UI + '51-automate-panel.js', 'utf8'), sandbox,
                { filename: '51-automate-panel.js' });
vm.runInContext(fs.readFileSync(UI + '58-automate-extras.js', 'utf8'), sandbox,
                { filename: '58-automate-extras.js' });
const run = (code) => vm.runInContext(code, sandbox);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (id) => sandbox.document.getElementById(id);
// A delegation target that answers closest() the way the real DOM
// does: only for the one data attribute it actually carries.
const fakeTarget = (dataset) => {
  const t = {
    dataset,
    closest: (sel) => {
      const m = /^\[data-([a-z-]+)\]$/.exec(sel);
      const key = m ? m[1].replace(/-([a-z])/g, (x, c) => c.toUpperCase()) : '';
      return (m && t.dataset[key] !== undefined) ? t : null;
    },
  };
  return t;
};

(async () => {
  const out = {};

  // ---- open the panel through the real door ------------------------
  run('setAutomateOpen(true)');
  await wait(30);

  // 1. THE TOTALS: the fixture's exact sums.
  const totals = el('automate-totals-body').innerHTML;
  out.totals_sessions_cell = totals.includes('>3<') && /sessions/.test(totals);
  out.totals_rounds_cell = totals.includes('>7<') && /rounds/.test(totals);
  out.totals_ran_cell = totals.includes('>4<') && /steps ran/.test(totals);
  out.totals_failed_cell = totals.includes('>1<') && /failed/.test(totals);
  out.totals_active_done = totals.includes('2 active · 1 done');
  out.totals_assets = (totals.match(/>3</g) || []).length >= 2
    && /assets touched/.test(totals);
  out.totals_by_category = ['build 1', 'change 1', 'read & check 1',
    'export & download 1', 'stage & flow 1', 'maintain 0']
    .every(x => totals.includes(x));

  // 2. THE CATALOGUE, server mode: six categories + the extras, the
  //    budget chip, every op row with fields + does + COPY.
  const opsBody = el('automate-ops-body').innerHTML;
  out.ops_six_cats = ['data-ops-cat="BUILD"', 'data-ops-cat="CHANGE"',
    'data-ops-cat="READ &amp; CHECK"', 'data-ops-cat="EXPORT &amp; DOWNLOAD"',
    'data-ops-cat="STAGE &amp; FLOW"', 'data-ops-cat="MAINTAIN"']
    .every(x => opsBody.includes(x));
  out.ops_extra_cat_survives = opsBody.includes('data-ops-cat="MISC"')
    && opsBody.includes('validate_plan');
  out.ops_budget_chip = el('automate-ops-budget').textContent;
  out.ops_rows_carry_chips = opsBody.includes('compile a full design document')
    && opsBody.includes('fields: asset, source, note?')
    && (opsBody.match(/data-ops-copy="compile"/g) || []).length >= 1
    && (opsBody.match(/data-ops-copy="/g) || []).length >= 8;
  out.ops_escape_everything = opsBody.includes('fields: assets? or folder?')
    && !opsBody.includes('<the full design document>"')
    // the real escapeHtml leaves quotes alone, so attribute values must
    // carry their own &quot; - the example JSON rides inside title="..."
    && opsBody.includes('title="Copy a ready-to-paste step example: {&quot;op&quot;');

  // 3. THE COPY EXAMPLE: a click lands the curated step JSON.
  el('automate-ops-card').fire('click', { target: fakeTarget({ opsCopy: 'compile' }) });
  await wait(10);
  out.copy_example = copied.length
    ? copied[copied.length - 1].startsWith('{"op":"compile","asset":"<asset name>","source":"<the full design document>"')
    : false;
  out.copy_example_json_ok = copied.length
    ? (() => { try { return JSON.parse(copied[copied.length - 1]).op === 'compile'; }
               catch { return false; } })() : false;
  out.copy_toast = (toasts.slice(-1)[0] || {}).title === 'STEP COPIED';

  // 4. THE EXPORTS CARD, server mode: mirror + recent + launcher.
  const exBody = el('automate-exports-body').innerHTML;
  out.exports_mirror = exBody.includes('/home/op/mirror')
    && exBody.includes('mirror ON - writable');
  out.exports_recent = exBody.includes('exports/engine_handoff/model/x_v1.glb')
    && exBody.includes('7.9 KB') && exBody.includes('Recent exports');
  out.exports_launcher_count = exBody.includes('2 asset(s) in the crosshair');
  out.exports_chips = (el('automate-export-chips').innerHTML.match(/data-exports-fmt="/g) || []).length === 4;

  // 5. THE LAUNCHER: chip toggle, then EXPORT with the selection ids.
  el('automate-exports-card').fire('click', { target: fakeTarget({ exportsFmt: 'report' }) });
  await wait(5);
  const before = calls.length;
  el('automate-exports-card').fire('click', { target: fakeTarget({ exportsRun: '1' }) });
  await wait(20);
  const layoutCall = calls.slice(before).find(c => c.path === '/api/export/layout');
  out.export_payload_ids = layoutCall && JSON.stringify(layoutCall.body.ids) === '["pid1","pid2"]';
  out.export_payload_formats = layoutCall
    && JSON.stringify(layoutCall.body.formats) === '["glb","json","report"]';
  out.export_payload_scope = layoutCall && layoutCall.body.scope === 'head';
  const result = el('automate-exports-result').innerHTML;
  out.export_result_files = result.includes('model/Weapons/x_v1.glb')
    && result.includes('2.2 KB') && result.includes('Wrote 2 file(s)');
  out.export_result_root = result.includes('/tmp/s3test/exports/engine_handoff')
    && result.includes('COPY ROOT');
  out.export_result_skipped = result.includes('broken_one')
    && result.includes('does not compile');
  el('automate-exports-card').fire('click', { target: fakeTarget({ exportsCopyRoot: '1' }) });
  await wait(10);
  out.export_root_copied = copied[copied.length - 1] === '/tmp/s3test/exports/engine_handoff';
  el('automate-exports-card').fire('click', { target: fakeTarget({ exportsCopyPath: 'exports/engine_handoff/model/x_v1.glb' }) });
  await wait(10);
  out.export_path_copied = copied[copied.length - 1] === 'exports/engine_handoff/model/x_v1.glb';

  // 6. THE TOTALS' nothing-selected branch: the toast, not a call.
  run('state.selection = []; state.activeProjectId = null');
  const callsBefore = calls.length;
  el('automate-exports-card').fire('click', { target: fakeTarget({ exportsRun: '1' }) });
  await wait(10);
  out.export_empty_toast = (toasts.slice(-1)[0] || {}).title === 'NOTHING TO EXPORT'
    && calls.length === callsBefore;
  run('state.selection = ["pid1", "pid2"]; state.activeProjectId = "pid2"');

  // 7. VIEW STEPS from the panel's WHAT HAS RUN rows: the get action.
  el('auto-hist-rows').fire('click', { target: fakeTarget({ autoview: '7' }) });
  await wait(20);
  const vs = asked[asked.length - 1] || {};
  out.viewsteps_title = String(vs.title || '').startsWith('VIEW STEPS - cutter round 2');
  out.viewsteps_rows = (vs.body || '').includes('filed v3 as PASS')
    && (vs.body || '').includes('-&gt; wpn_cutter_mk1') && (vs.body || '').includes('412ms')
    && (vs.body || '').includes('FAIL') && (vs.body || '').includes('changed: wpn_cutter_mk1');
  out.viewsteps_copyall = (vs.actions || [])[0]
    && vs.actions[0].label === 'COPY ALL STEPS';
  const copiedBefore = copied.length;
  await vs.actions[0].run();
  out.viewsteps_copyall_json = (() => {
    try {
      const rows = JSON.parse(copied[copied.length - 1]);
      return Array.isArray(rows) && rows.length === 3 && rows[2].ok === false;
    } catch { return false; }
  })();
  out.viewsteps_get_call = calls.some(c => c.path === '/api/automation/history'
    && c.body && c.body.action === 'get' && c.body.id === 7);

  // 8. VIEW STEPS on an old server: the get action answers the LIST -
  //    the cached entry still opens, the same steps, no error dialog.
  mode.histGetReturnsList = true;
  el('auto-hist-rows').fire('click', { target: fakeTarget({ autoview: '7' }) });
  await wait(20);
  const vs2 = asked[asked.length - 1] || {};
  out.viewsteps_legacy_still_opens = String(vs2.title || '').startsWith('VIEW STEPS')
    && (vs2.body || '').includes('filed v3 as PASS');
  out.viewsteps_legacy_source = (vs2.body || '').includes('the steps the history list carries');
  mode.histGetReturnsList = false;

  // 9. FALLBACK CATALOGUE: /api/runbook/ops 404s -> the local registry.
  mode.missing = ['/api/runbook/ops'];
  run('_opsCatalogueCache = null');
  run('renderAutomateOpsCatalogue()');
  await wait(20);
  const localBody = el('automate-ops-body').innerHTML;
  out.fallback_renders = el('automate-ops-budget').textContent === 'LOCAL CATALOGUE';
  out.fallback_six_cats = ['BUILD', 'CHANGE', 'READ &amp; CHECK',
    'EXPORT &amp; DOWNLOAD', 'STAGE &amp; FLOW', 'MAINTAIN']
    .every(x => localBody.includes('data-ops-cat="' + x + '"'));
  const iBuild = localBody.indexOf('data-ops-cat="BUILD"');
  const iCompile = localBody.indexOf('>compile</span>');
  const iChange = localBody.indexOf('data-ops-cat="CHANGE"');
  out.fallback_compile_under_build = iBuild > -1 && iCompile > iBuild
    && (iChange === -1 || iCompile < iChange);
  out.fallback_opcount = (localBody.match(/data-ops-copy="/g) || []).length >= 47;
  out.fallback_examples_survive = localBody.includes('world.validate')
    && localBody.includes('revisions') && localBody.includes('report');

  // 10. The fallback COPY still lands the curated example.
  el('automate-ops-card').fire('click', { target: fakeTarget({ opsCopy: 'compile' }) });
  await wait(10);
  out.fallback_copy = copied[copied.length - 1]
    .startsWith('{"op":"compile","asset":"<asset name>","source":"<the full design document>"');
  // An op the local registry does not know still copies a bare step.
  out.generic_example = run('opExampleStep("brand_new_op", "asset, note?")')
    === '{"op":"brand_new_op","asset":"<asset>","note":"<note>"}';

  // 11. THE EXPORTS CARD on an old server: recent 404s -> mirror only;
  //     the launcher 404s -> "predates the exports card", no error.
  mode.missing = ['/api/export/recent', '/api/export/layout'];
  run('renderAutomateExportsCard()');
  await wait(20);
  const oldBody = el('automate-exports-body').innerHTML;
  out.old_mirror_only = oldBody.includes('/home/op/mirror')
    && !oldBody.includes('Recent exports');
  el('automate-exports-card').fire('click', { target: fakeTarget({ exportsRun: '1' }) });
  await wait(20);
  out.old_predates_note = el('automate-exports-launcher').innerHTML
    .includes("this build's server predates the exports card");
  out.old_no_error_toast = !toasts.some(t => t.title === 'EXPORT FAILED');
  // And the launcher stays demoted on re-render.
  run('renderAutomateExportsCard()');
  await wait(20);
  out.old_note_sticks = el('automate-exports-launcher').innerHTML
    .includes('predates the exports card');

  // 12. The offline panel: every read 404s - the cards say so, they
  //     do not throw, and the totals show the honest empty line.
  mode.missing = ['/api/runbook/ops', '/api/sessions',
                  '/api/automation/history', '/api/paths',
                  '/api/export/recent', '/api/export/layout'];
  run('_opsCatalogueCache = null');
  run('setAutomateOpen(true)');
  await wait(30);
  out.offline_no_crash = true;
  out.offline_totals_line = el('automate-totals-body').innerHTML
    .includes('Nothing automated yet');
  out.offline_catalogue_local = el('automate-ops-body').innerHTML
    .includes('data-ops-cat="BUILD"');
  out.offline_exports_line = el('automate-exports-body').innerHTML
    .includes('needs the studio server');

  // 13. THE ORDER GUARD is a no-op against stub parents (parentNode
  //     is undefined), but the function is reachable and returns.
  out.order_guard_safe = run('typeof automateOverviewOrder === "function"')
    && run('automateOverviewOrder()') === undefined;

  console.log('RESULT ' + JSON.stringify(out));
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });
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


sc, rsc = run_probe(PROBE, "51+58")
if sc is None:
    check("the automate overview harness runs", False,
          (rsc.stdout or "")[-500:] + (rsc.stderr or "")[-900:])
else:
    check("TOTALS: sessions count (3) with 2 active · 1 done",
          sc.get("totals_sessions_cell") and sc.get("totals_active_done"), sc)
    check("TOTALS: rounds summed across sessions (7)",
          sc.get("totals_rounds_cell"), sc)
    check("TOTALS: steps ran (4) and steps failed (1)",
          sc.get("totals_ran_cell") and sc.get("totals_failed_cell"), sc)
    check("TOTALS: ASSETS TOUCHED counts distinct names per round (3)",
          sc.get("totals_assets"), sc)
    check("TOTALS: by-category chips count with the catalogue's own map",
          sc.get("totals_by_category"), sc)
    check("CATALOGUE: the six categories render, server mode",
          sc.get("ops_six_cats"), sc)
    check("CATALOGUE: an unknown server category survives after the six",
          sc.get("ops_extra_cat_survives"), sc)
    check("CATALOGUE: the budget revision chip says the build",
          sc.get("ops_budget_chip") == "shape budget rev 2026.12.21-5", sc)
    check("CATALOGUE: rows carry the op chip, fields, does and COPY",
          sc.get("ops_rows_carry_chips"), sc)
    check("CATALOGUE: everything user-supplied is escaped",
          sc.get("ops_escape_everything"), sc)
    check("COPY: a row's COPY lands the curated one-line step JSON",
          sc.get("copy_example") and sc.get("copy_example_json_ok")
          and sc.get("copy_toast"), sc)
    check("EXPORTS: the mirror line reuses the settings page's /api/paths",
          sc.get("exports_mirror"), sc)
    check("EXPORTS: RECENT EXPORTS lists the files with byte sizes",
          sc.get("exports_recent"), sc)
    check("EXPORTS: the launcher names the selection size and the 4 chips",
          sc.get("exports_launcher_count") and sc.get("exports_chips"), sc)
    check("EXPORTS: EXPORT posts the selection ids + the picked formats",
          sc.get("export_payload_ids") and sc.get("export_payload_formats")
          and sc.get("export_payload_scope"), sc)
    check("EXPORTS: the result lists files, bytes, root and skipped",
          sc.get("export_result_files") and sc.get("export_result_root")
          and sc.get("export_result_skipped"), sc)
    check("EXPORTS: COPY ROOT and click-a-file-copy-path both land",
          sc.get("export_root_copied") and sc.get("export_path_copied"), sc)
    check("EXPORTS: nothing selected is an honest toast, not a call",
          sc.get("export_empty_toast"), sc)
    check("VIEW STEPS: the panel rows open the full round in a modal",
          sc.get("viewsteps_title") and sc.get("viewsteps_rows"), sc)
    check("VIEW STEPS: COPY ALL STEPS copies the steps as JSON",
          sc.get("viewsteps_copyall") and sc.get("viewsteps_copyall_json"), sc)
    check("VIEW STEPS: the get action is asked with the entry id",
          sc.get("viewsteps_get_call"), sc)
    check("VIEW STEPS: an old server's list answer still opens the modal",
          sc.get("viewsteps_legacy_still_opens")
          and sc.get("viewsteps_legacy_source"), sc)
    check("FALLBACK: /api/runbook/ops 404 -> the local registry renders",
          sc.get("fallback_renders") and sc.get("fallback_six_cats"), sc)
    check("FALLBACK: compile appears under BUILD",
          sc.get("fallback_compile_under_build"), sc)
    check("FALLBACK: the local registry carries the whole op set",
          sc.get("fallback_opcount") and sc.get("fallback_examples_survive"), sc)
    check("FALLBACK: the COPY example still lands",
          sc.get("fallback_copy"), sc)
    check("EXAMPLES: an unknown op gets a generic step from its fields",
          sc.get("generic_example"), sc)
    check("OLD SERVER: /api/export/recent 404 -> the mirror shows alone",
          sc.get("old_mirror_only"), sc)
    check("OLD SERVER: /api/export/layout 404 -> 'predates the exports card'",
          sc.get("old_predates_note") and sc.get("old_no_error_toast"), sc)
    check("OLD SERVER: the predates note survives a card re-render",
          sc.get("old_note_sticks"), sc)
    check("OFFLINE: no endpoint answers - honest lines, no crash",
          sc.get("offline_no_crash") and sc.get("offline_totals_line")
          and sc.get("offline_catalogue_local")
          and sc.get("offline_exports_line"), sc)
    check("the order guard is safe to call in a stubbed DOM",
          sc.get("order_guard_safe"), sc)

# ======================================================================
section("gates: the offline stylesheet knows the new classes")

# The audit runs over EVERY ui file, and neighboring agents edit theirs
# concurrently - so this gate only fails when a missing or unrecognized
# token is attributable to THIS round's files (51 / 58 / 107). Anything
# else is printed as a cross-file note for the report, not a failure.
r = subprocess.run([sys.executable, str(ROOT / "tools" / "patch_tailwind_fallback.py"),
                    "--check"], capture_output=True, text=True)
MINE = js51 + js58
if r.returncode == 0:
    check("the offline stylesheet audit passes (every utility styled)", True)
else:
    # Replicate the audit in-process so the failing tokens can be named
    # and attributed (the CLI only prints counts for missing rules).
    import importlib.util as _ilu
    _spec = _ilu.spec_from_file_location(
        "ptf_v56", str(ROOT / "tools" / "patch_tailwind_fallback.py"))
    _ptf = _ilu.module_from_spec(_spec)
    _spec.loader.exec_module(_ptf)
    _tokens = _ptf.collect_tokens() | _ptf.FORCE_TOKENS
    _raw = _ptf.FALLBACK.read_text(encoding="utf-8")
    _comp = _ptf.COMPONENTS.read_text(encoding="utf-8")
    _frozen = _raw.split(_ptf.MARK)[0].rstrip()
    _stale_toks, _unknown_toks = [], []
    for _tok in sorted(_tokens):
        if ("." + _ptf.esc(_tok)) in _frozen or ("." + _ptf.esc(_tok)) in _comp:
            continue
        if _tok in _ptf.MARKERS:
            continue
        _rule = _ptf.build_rule(_tok)
        if _rule is None:
            if _ptf.re.fullmatch(r"[a-z][a-z0-9\-]*", _tok):
                _unknown_toks.append(_tok)
        elif _rule not in _raw:
            _stale_toks.append(_tok)
    mine_stale = [t for t in _stale_toks if t in MINE]
    mine_unknown = [t for t in _unknown_toks if t in MINE]
    check("the offline stylesheet audit passes for THIS round's files "
          + "(51/58/107 introduce no unstyled or unrecognized class)",
          not mine_stale and not mine_unknown,
          f"attributable to this round: {mine_stale + mine_unknown}")
    print(f"    NOTE (outside this round's files): the whole-ui audit still "
          f"reports {len(_stale_toks)} missing + {len(_unknown_toks)} "
          f"unrecognized token(s) ({_unknown_toks}) - other agents' "
          "concurrent edits own them.")

# ======================================================================
print()
print(f"verify_v56: {len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILURES:", FAIL)
    sys.exit(1)
print("AUTOMATE CATALOGUE ROUND VERIFIED")
