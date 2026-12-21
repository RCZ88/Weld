/* =====================================================================
 * DesignBridge Studio - 48-plan-runner.js
 * THE PLAN RUNNER - a pasted plan walked page by page.
 *
 * A runbook applied in one lump answered "what happened" with a wall of
 * toasts. A PLAN has flow ops now - stages, notes, opens and, above all,
 * ask_human stops - and walking it needs a stage: machine pages run on
 * their own, human pages stop for the operator, and at the end the whole
 * story goes back to the AI as one JSON block.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const PLAN_STORE_KEY = 'dbstudio.plan.v2';

  let planState = null;       // {text, pages, cursor, results, answers}
  let planPreviewCache = null;

  /* ------------------------------------------------------------------ *
   * Geometry of a plan: split the validated steps into pages.
   *  - a `stage` step opens a new page and names it
   *  - an `ask_human` step is its own page (a stop)
   *  - everything else joins the current page
   * The from/to indexes are 1-based step numbers, matching what the
   * server's /api/runbook/apply expects.
   * ------------------------------------------------------------------ */
  function planPages(rows) {
    const pages = [];
    let cur = null;
    // relay-like ops: ask_human, relay, and the three prompt-round ops the
    // studio builds itself (prompt / role / restyle). Each is its own page -
    // a stop where the operator copies a prompt and pastes a reply.
    const stopOps = new Set(['ask_human', 'relay', 'prompt', 'role', 'restyle', 'fixbatch']);
    rows.forEach((r, idx) => {
      const n = idx + 1;                      // 1-based step number
      if (stopOps.has(r.op)) {
        if (cur) pages.push(cur);
        pages.push({ kind: 'ask', from: n, to: n + 1, title: r.title ||
          (r.op === 'relay' ? 'ASK YOUR AI'
            : r.op === 'prompt' ? 'COPY THE ENGINEERED PROMPT'
            : r.op === 'role' ? 'COPY THE ROLE BRIEFING'
            : r.op === 'restyle' ? 'COPY THE RESTYLE ROUND'
            : r.op === 'fixbatch' ? 'COPY THE BATCH REPAIR ROUND'
            : 'YOUR MOVE'), row: r });
        cur = null;
        return;
      }
      if (r.op === 'stage' || !cur) {
        if (cur) pages.push(cur);
        cur = { kind: 'auto', from: n, to: n + 1,
                title: r.op === 'stage' ? (r.stage || 'Untitled stage') : 'Run',
                stageNote: r.op === 'stage' ? (r.note || '') : '' };
        return;
      }
      cur.to = n + 1;
    });
    if (cur) pages.push(cur);
    return pages;
  }

  const PLAN_READ_OPS = new Set(['find', 'query', 'inspect', 'validate', 'snapshot', 'context', 'errors', 'size', 'lint', 'world.validate', 'selfcheck', 'coverage', 'audit']);

  function planHasFlowOps(rows) {
    return rows.some(r => ['ask_human', 'relay', 'prompt', 'role', 'restyle', 'stage', 'note', 'open'].includes(r.op));
  }

  /* ------------------------------------------------------------------ *
   * Persistence: a plan survives a reload at the page it stopped on.
   * ------------------------------------------------------------------ */
  function planSave() {
    if (!planState) return;
    try {
      const { text, pages, cursor, results, answers, taskGroupId, taskTitle,
              sessionId, roundNumber, sessionDirective, sessionDirectiveSummary,
              _roundRecorded, _inheritedGroup, _sessionViewOnly,
              scopeFolder } = planState;
      let payload = JSON.stringify({ text, pages, cursor, results, answers, taskGroupId, taskTitle,
              sessionId, roundNumber, sessionDirective, sessionDirectiveSummary,
              _roundRecorded, _inheritedGroup, _sessionViewOnly,
              scopeFolder });
      // Read ops can carry big data (inspected sources, query pages); a
      // plan too big for localStorage would save NOTHING, so the data is
      // the first thing to go - re-running a read page brings it back.
      if (payload.length > 1200000) {
        payload = JSON.stringify({ text, pages, cursor, answers,
          sessionId, roundNumber, sessionDirective, sessionDirectiveSummary,
          _roundRecorded, _inheritedGroup, _sessionViewOnly,
          results: results.map(r => ({ ...r, data: undefined })) });
      }
      localStorage.setItem(PLAN_STORE_KEY, payload);
    } catch {}
  }

  /* (2026.12.19-4) THE SCOPE CHIP: what the automation session was
   * limited to, straight off the report's stamp. Cosmetic by design -
   * never break a run for it.
   */
  function planScopeNote(r) {
    try {
      const host = document.getElementById('plan-scope-chip');
      if (!host) return;
      const sc = r.scope || {};
      if (!sc.folder) { host.classList.add('hidden'); return; }
      host.classList.remove('hidden');
      host.textContent = 'SCOPE ' + sc.folder + ' · ' +
        (sc.visibleAssets ?? '?') + '/' + (sc.totalAssets ?? '?') +
        ' assets · writes outside are REFUSED';
      host.title = 'This automation session is limited to the folder ' + sc.folder +
        '. Reads report only what is inside it; writes outside are refused.';
    } catch { /* the chip is cosmetic; never break a run for it */ }
  }

  function planLoadSaved() {
    try {
      const raw = localStorage.getItem(PLAN_STORE_KEY);
      if (!raw) return null;
      const got = JSON.parse(raw);
      if (got && got.text && Array.isArray(got.pages) && got.pages.length) return got;
    } catch {}
    return null;
  }

  function planClearSaved() {
    try { localStorage.removeItem(PLAN_STORE_KEY); } catch {}
  }

  /* ------------------------------------------------------------------ *
   * PLAN HISTORY: every plan that was OPENED lands here, newest first,
 * capped at 20. The single in-progress slot above survives a reload;
 * this list is the archive - the previous automations are reopenable
 * from the AUTOMATE panel even after they were finished, closed or
 * replaced. An entry carries where it stopped and how much ran, so the
 * card can say what each one is before anything is clicked.
   * ------------------------------------------------------------------ */
  const PLAN_HISTORY_KEY = 'dbstudio.plan.history';
  function planHistoryAll() {
    try {
      const got = JSON.parse(localStorage.getItem(PLAN_HISTORY_KEY) || '[]');
      return Array.isArray(got) ? got : [];
    } catch { return []; }
  }
  function planHistoryPush(text, pages, results, cursor) {
    try {
      const rows = results || [];
      const done = rows.filter(r => r.ok === true).length;
      const failed = rows.filter(r => r.ok === false).length;
      const entry = {
        ts: Date.now(),
        text: String(text || ''),
        pages: (pages || []).length,
        cursor: cursor || 0,
        done, failed,
        title: ((pages || [])[(cursor || 0)] || {}).title
          || ((pages || [])[0] || {}).title || 'plan',
      };
      const list = planHistoryAll().filter(x => x.text !== entry.text);
      list.unshift(entry);
      // A plan text can be huge; keep the archive honest but bounded.
      let kept = [];
      let bytes = 0;
      for (const e of list.slice(0, 20)) {
        bytes += (e.text || '').length;
        if (bytes > 2400000) break;
        kept.push(e);
      }
      localStorage.setItem(PLAN_HISTORY_KEY, JSON.stringify(kept));
    } catch {}
  }
  function planHistoryRemove(ts) {
    try {
      localStorage.setItem(PLAN_HISTORY_KEY,
        JSON.stringify(planHistoryAll().filter(x => x.ts !== ts)));
    } catch {}
  }

  /* ------------------------------------------------------------------ *
   * The overlay. One DOM tree, created once, shown and refilled.
   * ------------------------------------------------------------------ */
  function planRunnerDom() {
    let root = document.getElementById('plan-runner');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'plan-runner';
    root.className = 'hidden fixed inset-0 z-[280] items-center justify-center p-6';
    root.innerHTML = `
      <div class="absolute inset-0 bg-black/70 backdrop-blur-sm"></div>
      <div class="relative w-full max-w-5xl h-[86vh] flex rounded-[26px] glass-pod-panel overflow-hidden">
        <div class="w-56 shrink-0 border-r border-white/[0.08] flex flex-col">
          <div class="px-4 pt-4 pb-2 flex items-center gap-2">
            <span class="material-symbols-outlined text-[16px] text-emerald-300">route</span>
            <span class="font-mono text-[11px] font-bold text-white uppercase tracking-wider">The plan</span>
          </div>
          <div class="font-mono text-[9px] text-zinc-500 px-4 pb-2" id="plan-title">—</div>
          <div class="font-mono text-[9px] px-4 pb-2 hidden text-sky-300 bg-sky-950/40 rounded mx-3 mb-1 py-1 px-2 border border-sky-900" id="plan-scope-chip"></div>
          <div class="flex-1 overflow-y-auto px-2 pb-2 flex flex-col gap-1" id="plan-rail"></div>
          <div class="p-2 border-t border-white/[0.08] flex flex-col gap-1">
            <button id="plan-copy-status" class="w-full px-3 py-1.5 rounded-xl bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[10px] font-bold text-emerald-200 tactile-btn">COPY STATUS FOR THE AI</button>
            <button id="plan-copy-link" class="w-full px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-300 tactile-btn">COPY AS A LINK</button>
            <button id="plan-close" class="w-full px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-300 tactile-btn">CLOSE</button>
          </div>
        </div>
        <div class="flex-1 min-w-0 flex flex-col">
          <div class="px-6 pt-5 pb-3 border-b border-white/[0.08] flex items-center gap-3">
            <span class="material-symbols-outlined text-[20px] text-zinc-300" id="plan-page-icon">bolt</span>
            <div class="flex flex-col min-w-0">
              <div class="font-mono text-[13px] font-bold text-white truncate" id="plan-page-title">—</div>
              <div class="font-mono text-[9.5px] text-zinc-500" id="plan-page-sub">—</div>
            </div>
            <div class="flex-1"></div>
            <div class="font-mono text-[10px] text-zinc-400" id="plan-progress">—</div>
          </div>
          <div class="flex-1 overflow-y-auto px-6 py-4" id="plan-page-body"></div>
          <div class="px-6 py-3 border-t border-white/[0.08] flex items-center gap-2" id="plan-footer"></div>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.querySelector('#plan-close').addEventListener('click', closePlanRunner);
    root.querySelector('#plan-copy-status').addEventListener('click', copyPlanStatus);
    root.querySelector('#plan-copy-link').addEventListener('click', copyPlanAsLink);
    return root;
  }

  function closePlanRunner() {
    const root = document.getElementById('plan-runner');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  /* ------------------------------------------------------------------ *
   * Opening: validate the whole plan once, then walk it.
   * ------------------------------------------------------------------ */
  async function openPlanRunner(text, opts = {}) {
    const raw = String(text || '').trim();
    if (!raw) return;
    const root = planRunnerDom();
    // The window system reads this: a minimized plan tab carries its text
    // in the tab record, so restoring it after a reload re-runs the whole
    // plan instead of restoring a hollow shell.
    root.__planText = raw;
    root.classList.remove('hidden'); root.classList.add('flex');
    document.getElementById('plan-page-body').innerHTML =
      '<div class="font-mono text-[11px] text-zinc-500">checking the plan against the real studio…</div>';
    let r;
    try {
      r = await withBusy('CHECKING THE PLAN…', () => apiCall('/api/runbook/preview', {
        method: 'POST', body: JSON.stringify({ text: raw, scopeFolder: opts.scopeFolder || '' }),
      }));
    } catch (err) {
      document.getElementById('plan-page-body').innerHTML =
        `<div class="font-mono text-[11px] text-red-300">${escapeHtml(err.message)}</div>`;
      return;
    }
    if (!r.ok) {
      document.getElementById('plan-page-body').innerHTML =
        `<div class="font-mono text-[11px] text-red-300 leading-relaxed">${escapeHtml(r.error || 'Could not read that plan.')}</div>`;
      return;
    }
    const pages = planPages(r.steps || []);
    if (!pages.length) {
      document.getElementById('plan-page-body').innerHTML =
        '<div class="font-mono text-[11px] text-zinc-500">That plan has no steps.</div>';
      return;
    }
    // ---- THE TASK GROUP (2026.12.4-9) --------------------------------
    // A relay loop is many plans: Plan 1 runs, the report goes back to
    // the AI, Plan 2 runs what it learned. Every round of ONE goal lands
    // under one collapsible group in the automation history. Priority:
    // the plan's own taskGroupId > the operator's pick in the Plan
    // Studio > the previous plan's group (the relay continuation).
    const inGroup = { id: '', title: '' };
    try {
      const gm = raw.match(/\{[\s\S]*\}/);
      const j = gm ? JSON.parse(gm[0]) : null;
      if (j && typeof j === 'object') {
        inGroup.id = String(j.taskGroupId || '').trim();
        inGroup.title = String(j.taskTitle || '').trim();
      }
    } catch { /* prose around the json - the defaults below still work */ }
    if (!inGroup.id && opts.taskGroupId) {
      inGroup.id = String(opts.taskGroupId).trim();
      inGroup.title = String(opts.taskTitle || '').trim();
    }
    if (!inGroup.id && planState && planState.taskGroupId && planState.text !== raw) {
      // A NEW plan pasted while a task is running: the relay loop's next
      // round. It inherits the parent group, so the history reads as one
      // thread instead of confetti.
      inGroup.id = planState.taskGroupId;
      inGroup.title = planState.taskTitle;
    }
    if (inGroup.id && !inGroup.title) inGroup.title = 'automation task';
    // (2026.12.19-4) THE FOLDER SCOPE: the plan may declare scopeFolder;
    // the operator's pick (opts.scopeFolder) overrides it, and a relay
    // continuation inherits the previous round's fence like the task group.
    let inScope = '';
    try {
      const gm2 = raw.match(/\{[\s\S]*\}/);
      const j2 = gm2 ? JSON.parse(gm2[0]) : null;
      if (j2 && typeof j2 === 'object') inScope = String(j2.scopeFolder || '').trim();
    } catch { /* prose around the json */ }
    if (opts.scopeFolder) inScope = String(opts.scopeFolder).trim();
    if (!inScope && planState && planState.scopeFolder && planState.text !== raw) {
      inScope = planState.scopeFolder;      // the relay loop keeps its fence
    }
    planState = {
      text: raw, pages, cursor: 0, scopeFolder: inScope,
      taskGroupId: inGroup.id, taskTitle: inGroup.title,
      // THE FULL ROW, data and all. A read op's answer (findings, query
      // pages, inspected sources, validation issues) rides the report
      // verbatim - a count with the names dropped was the bug this
      // rewrite exists to kill.
      results: (r.steps || []).map(s => ({
        op: s.op, title: s.title, ok: null, detail: s.detail,
        data: s.data || s.findings || s.issues || null,
        assets: s.assets, angles: s.angles, snapshot: s.snapshot,
        message: s.message, expect: s.expect, relay: s.relay,
        placeholder: s.placeholder, checklist: s.checklist, choices: s.choices,
        needsHuman: s.needsHuman,
      })),
      answers: [],
    };
    document.getElementById('plan-title').textContent =
      `${pages.length} page(s) · ${(r.counts || {}).willDo || 0} machine step(s)`
      + ` · ${pages.filter(p => p.kind === 'ask').length} stop(s) for you`;
    if (opts.resumeFrom !== undefined) planState.cursor = opts.resumeFrom;
    planSave();
    planHistoryPush(raw, pages, planState.results, planState.cursor);
    renderPlanRunner();
    // (2026.12.15-1) THE SESSION LAYER: the plan was opened - resolve it
    // against the sessions (same taskGroupId joins, absent inherits,
    // different never silently switches), start its round, and keep the
    // session's live status honest. The runner itself is unchanged: it
    // still walks pages exactly as before.
    if (typeof sessionsPlanOpened === 'function') sessionsPlanOpened(planState, opts);
  }

  /* ------------------------------------------------------------------ *
   * Rendering: the rail, then the current page.
   * ------------------------------------------------------------------ */
  function renderPlanRunner() {
    if (!planState) return;
    const { pages, cursor, results } = planState;

    const rail = document.getElementById('plan-rail');
    rail.innerHTML = pages.map((p, i) => {
      const done = i < cursor;
      const active = i === cursor;
      const ran = results.slice(p.from - 1, p.to - 1).some(r => r.ok !== null);
      const isRelay = p.kind === 'ask' && (p.row || {}).relay;
      const icon = p.kind === 'ask'
        ? ((p.row || {}).op === 'prompt' ? 'auto_awesome'
          : (p.row || {}).op === 'role' ? 'badge'
          : (p.row || {}).op === 'restyle' ? 'palette'
          : isRelay ? 'forward_to_inbox' : 'front_hand') : 'bolt';
      const tone = p.kind === 'ask'
        ? (isRelay ? 'text-amber-300' : 'text-amber-300') : (ran ? 'text-emerald-300' : done ? 'text-emerald-300' : 'text-zinc-400');
      // Every page is clickable, including the ones ahead of the cursor:
      // the runner is a walker, not a prison. A page that has not run yet
      // just says so - being unable to look ahead kept operators stuck on
      // a failed page with no way to see what was coming.
      return `<button class="w-full text-left px-3 py-2.5 rounded-xl flex items-center gap-2.5 tactile-btn ${
        active ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-plan-page="${i}">
        <span class="w-[3px] self-stretch rounded-full ${
          active ? 'bg-amber-300/90' : ran ? 'bg-emerald-400/50' : done ? 'bg-emerald-400/25' : 'bg-white/[0.08]'}"></span>
        <span class="material-symbols-outlined text-[15px] ${tone} shrink-0">${ran || done ? 'check_circle' : icon}</span>
        <span class="flex flex-col min-w-0 flex-1 gap-0.5">
          <span class="font-mono text-[10.5px] font-semibold ${active ? 'text-white' : 'text-zinc-200'} truncate">${escapeHtml(p.title || 'Run')}</span>
          <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wide">${isRelay ? 'ask your AI' : p.kind === 'ask' ? 'you do' : ran ? 'ran' : i < cursor ? 'done' : 'not run yet'}</span>
        </span>
      </button>`;
    }).join('');
    rail.querySelectorAll('[data-plan-page]').forEach(b =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.planPage);
        planState.cursor = i; planSave(); renderPlanRunner();
      }));
    // (2026.12.15-1) the session header rides above the pages, and the
    // session's live status follows the page kind (a stop is a stop).
    if (typeof sessionsRenderRail === 'function') sessionsRenderRail();
    if (typeof sessionsNotePage === 'function') {
      const p0 = pages[cursor];
      if (p0) sessionsNotePage(p0.kind === 'ask'
        ? ((p0.row || {}).relay || ['relay', 'prompt', 'role', 'restyle'].includes((p0.row || {}).op)
            ? 'relay' : 'ask') : 'auto');
    }

    const p = pages[cursor];
    if (!p) return renderPlanDone();
    const isRelay = p.kind === 'ask' && (p.row || {}).relay;
    const stopOp = (p.row || {}).op;
    const railIcon = p.kind === 'ask'
      ? (stopOp === 'prompt' ? 'auto_awesome'
        : stopOp === 'role' ? 'badge'
        : stopOp === 'restyle' ? 'palette'
        : isRelay ? 'forward_to_inbox' : 'front_hand')
      : 'bolt';
    document.getElementById('plan-page-icon').textContent = railIcon;
    document.getElementById('plan-page-title').textContent = p.title;
    document.getElementById('plan-page-sub').textContent =
      (stopOp === 'prompt' || stopOp === 'role' || stopOp === 'restyle')
      ? 'the studio BUILT this prompt for you - copy it, send it to your AI, paste the reply'
      : isRelay
      ? 'a turn for an AI OUTSIDE this loop - copy the prompt, send it, paste the reply'
      : p.kind === 'ask'
      ? 'the plan is stopped until you answer'
      : `steps ${p.from}–${p.to - 1} · applied for real when you run the page`;
    document.getElementById('plan-progress').textContent = `${cursor}/${pages.length} pages`;

    const body = document.getElementById('plan-page-body');
    const footer = document.getElementById('plan-footer');
    if (isRelay) renderRelayPage(p, body, footer);
    else if (p.kind === 'ask') renderAskPage(p, body, footer);
    else renderAutoPage(p, body, footer);
  }

  /* (2026.12.21-1) THE PARSE-PAGE RESTYLE - "the fonts and the
   * proportions and the styling of those parsings is kind of off". The
   * plan's step rows were the densest thing on screen while the
   * version-control log beside them breathed: tiny 9px chips jammed
   * inline with 10.5px text, no state edge, a rail that squeezed its
   * titles to 10px with 8.5px subs. One design language with the VCS
   * log now: a fixed-width state pill on a column of its own, the
   * sentence on flex-1 with room, roomier rows, a state TINT on the
   * row edge (emerald for ran, red for failed) like the log's HEAD
   * ring, and the rail at the log's own sizes. */
  function stepChip(r) {
    const tone = r.ok === null ? 'bg-white/[0.06] text-zinc-300 border-white/[0.1]'
      : r.ok ? 'bg-emerald-400/10 text-emerald-300 border-emerald-400/25'
             : 'bg-red-400/10 text-red-300 border-red-400/25';
    const mark = r.ok === null ? '·' : r.ok ? '✓' : '✗';
    return `<span class="font-mono text-[9.5px] leading-none px-2 py-[3px] rounded-full border shrink-0 ${tone}">${mark} ${escapeHtml(r.op)}</span>`;
  }
  function stepRowTone(r) {
    if (r.ok === false) return 'border-red-400/30 bg-red-400/[0.05]';
    if (r.ok === true) return 'border-emerald-400/20 bg-emerald-400/[0.035]';
    return 'border-white/[0.06] bg-black/25';
  }

  /* One page's outcome as text, for the clipboard and for the AI that has
   * to fix whatever went wrong. An error you cannot copy is an error your
   * AI never sees.
   *
   * strata.report.v2: every step carries its STATE (done / failed / read /
   * not-run) and, for the read ops, its FULL DATA - the findings, the query
   * page, the inspected source, the validation issues. No truncated
   * library dump rides along any more: the AI that needs names asks with
   * a query op, it does not get a stale 60-name footer. */
  function planPageReport(p) {
    const rows = planState.results.slice(p.from - 1, p.to - 1);
    return JSON.stringify({
      format: 'strata.report.v2',
      page: p.title, steps: p.from + '-' + (p.to - 1),
      results: rows.map(r => ({
        op: r.op,
        state: r.ok === null ? 'not run'
          : r.ok ? (PLAN_READ_OPS.has(r.op) ? 'read' : 'done') : 'failed',
        detail: r.detail,
        ...(r.data ? { data: r.data } : {}),
      })),
      nextPage: (planState.pages[planState.cursor + 1] || {}).title || null,
    }, null, 2);
  }

  async function copyPageReport(p) {
    try {
      // (2026.12.16-1) page reports carry read-op data in full, so they
      // can outgrow one paste; the split door handles both sizes.
      const res = await copyBigTextForAi('page-report', planPageReport(p), {
        what: 'the page report',
        note: 'Paste the parts to your AI in order - part 1 is on the clipboard.',
      });
      if (!res.split) {
        toast('PAGE REPORT COPIED', 'Paste it to your AI; it sees exactly what ran and what failed.', 'ok');
      }
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  /* A failed apply is shown INSIDE the runner with a copy button, not
   * only as a toast that vanishes and cannot be quoted. */
  function showPlanError(p, message) {
    planState._lastError = { page: planState.cursor, message: String(message || '') };
    const body = document.getElementById('plan-page-body');
    body.insertAdjacentHTML('beforeend', `
      <div class="mt-3 p-3 rounded-xl bg-red-400/[0.08] border border-red-400/30 flex flex-col gap-2">
        <div class="font-mono text-[10px] font-bold text-red-300 uppercase tracking-wide">The page could not run</div>
        <div class="font-mono text-[10.5px] text-red-200 leading-relaxed break-words">${escapeHtml(String(message || ''))}</div>
        <div class="flex gap-1.5 flex-wrap">
          <button id="plan-copy-err" class="px-3 py-1.5 rounded-full bg-red-400/20 hover:bg-red-400/30 border border-red-400/35 font-mono text-[10px] font-bold text-red-100 tactile-btn">COPY THE ERROR FOR YOUR AI</button>
          <button id="plan-retry-err" class="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[10px] font-semibold text-zinc-100 tactile-btn">RETRY THE PAGE</button>
        </div>
      </div>`);
    body.querySelector('#plan-copy-err').addEventListener('click', async () => {
      try {
        await copyTextRobust(planPageReport(p)
          + '\n\nERROR: ' + planState._lastError.message);
        toast('ERROR COPIED', 'Paste it to your AI so it can fix the plan.', 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    body.querySelector('#plan-retry-err').addEventListener('click', () => runPlanPage(p));
  }

  /* One read op's data, as a table the eye can scan - the names are the
   * whole point of the read, so they are shown, not just carried. */
  function planDataRow(i, r) {
    if (!r.data) return '';
    // THE CONTEXT PACKAGE: a summary of what the package carries, not a
    // table - the assets it matched, the policy in force, the scope. The
    // whole JSON rides the copied report either way.
    if (r.op === 'context') {
      const d = r.data || {};
      const lib = d.library || {};
      const pol = (d.rules && d.rules.geometryPolicy) || {};
      const scope = (d.task && d.task.scope) || {};
      const assets = (lib.matchingAssets || []).slice(0, 8);
      return `
      <div class="mt-1 px-3 py-2 rounded-xl bg-black/25 border border-white/[0.05] flex flex-col gap-1">
        <div class="font-mono text-[9.5px] text-emerald-300 leading-snug">CONTEXT PACKAGE ${escapeHtml(d.format || 'strata.context.v1')} · build ${escapeHtml((d.studio && d.studio.build) || '?')} · stage ${escapeHtml(d.stage || 'task')} · ${escapeHtml(scope.label || 'the whole studio')}</div>
        <div class="font-mono text-[9px] text-zinc-400 leading-snug">${escapeHtml(String(pol.statement || 'geometry policy')).slice(0, 120)}</div>
        <div class="font-mono text-[9px] text-zinc-500 leading-snug">matching assets: ${escapeHtml(String(lib.matchingTotal ?? 0))}${lib.truncated ? ' (first page shown — page the rest with a query op)' : ''} · ${escapeHtml(String((lib.textures || []).length))} texture(s) · ${escapeHtml(String((lib.folders || []).length))} folder(s)</div>
        ${assets.map(a => `<div class="font-mono text-[9px] text-zinc-300 leading-snug">${escapeHtml(a.name)} <span class="text-zinc-600">· ${escapeHtml(a.track)} · ${escapeHtml(a.folder || '(unfiled)')}</span></div>`).join('')}
        ${lib.matchingTotal > assets.length ? `<div class="font-mono text-[9px] text-emerald-300/80">… ${lib.matchingTotal - assets.length} more — all of them ride the copied report</div>` : ''}
        <button class="plan-copy-data self-start px-2 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" data-plan-di="${i}">COPY THIS DATA</button>
      </div>`;
    }
    let rows = [];
    if (Array.isArray(r.data)) rows = r.data;
    else if (r.data.assets) rows = r.data.assets;
    else if (r.data.textures) rows = r.data.textures;
    else if (r.data.findings) rows = r.data.findings;
    else if (r.data.issues) rows = r.data.issues;
    else if (r.data.tree) {
      rows = Object.entries(r.data.tree).flatMap(([f, list]) =>
        (list || []).map(a => ({ folder: f, name: a.name, track: a.track })));
    } else if (r.data.folders) {
      rows = r.data.folders.map(f => ({ folder: f.path, count: f.count }));
    }
    if (!rows.length && !Array.isArray(r.data)) return `
      <div class="mt-1 px-3 py-2 rounded-xl bg-black/25 border border-white/[0.05] font-mono text-[9px] text-zinc-400 leading-snug">full data rides the copied report JSON (COPY REPORT below)</div>`;
    const shown = rows.slice(0, 8);
    const cells = x => ['name', 'asset', 'folder', 'track', 'head', 'status', 'found', 'count']
      .filter(k => x[k] !== undefined && x[k] !== '' && x[k] !== null)
      .map(k => `<span class="${k === 'name' || k === 'asset' ? 'text-zinc-200 font-semibold' : 'text-zinc-500'}">${escapeHtml(String(x[k]))}</span>`).join(' <span class="text-zinc-700">·</span> ');
    return `
      <div class="mt-1 px-3 py-2 rounded-xl bg-black/25 border border-white/[0.05] flex flex-col gap-1">
        ${shown.map(x => `<div class="font-mono text-[9.5px] leading-snug">${cells(x) || escapeHtml(JSON.stringify(x).slice(0, 90))}</div>`).join('')}
        ${rows.length > shown.length ? `<div class="font-mono text-[9px] text-emerald-300/80">… ${rows.length - shown.length} more — all ${rows.length} ride the copied report</div>` : ''}
        <button class="plan-copy-data self-start px-2 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" data-plan-di="${i}">COPY THIS DATA</button>
      </div>`;
  }

  /* The snapshot op's contact sheet: each asset's head render, its name,
   * head tag, bounds and clips - one image the operator can paste back to
   * the AI beside the JSON report. */
  async function planSnapshotSheet(r) {
    const metrics = Array.isArray(r.data) ? r.data : [];
    const ids = (metrics || []).map(m => m.asset).filter(Boolean);
    if (!ids.length) return '';
    const cards = await Promise.all(metrics.slice(0, 4).map(async m => {
      const p = Object.values((state && state.projects) || {})
        .find(x => x.name === m.asset);
      const head = (p && (p.commits || []).find(c => c.id === p.headCommitId)) || null;
      const thumb = head ? `${API.BASE}/api/thumb/${encodeURIComponent(p.id)}/${encodeURIComponent(head.id)}` : '';
      return `<div class="rounded-xl border border-white/10 bg-black/40 overflow-hidden flex flex-col">
        <div class="aspect-square bg-[#0a0c11] flex items-center justify-center">
          ${thumb ? `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(m.asset)}" class="w-full h-full object-contain" onerror="this.style.display='none'"/>` : ''}
        </div>
        <div class="px-2 py-1.5 font-mono text-[9px] leading-snug flex flex-col gap-0.5">
          <span class="text-zinc-100 font-bold truncate">${escapeHtml(m.asset || '?')}</span>
          <span class="text-zinc-500">${escapeHtml(m.head || 'no revision')} · ${escapeHtml(m.status || '?')}</span>
          ${m.bounds ? `<span class="text-zinc-500 truncate">bounds ${escapeHtml(String(m.bounds))}</span>` : ''}
          ${(m.clips || []).length ? `<span class="text-emerald-300/80 truncate">clips: ${escapeHtml(m.clips.join(', '))}</span>` : '<span class="text-zinc-600">no clips</span>'}
        </div>
      </div>`;
    }));
    return `
      <div class="mt-2 px-3 py-2.5 rounded-xl bg-black/30 border border-emerald-400/20 flex flex-col gap-2">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[13px] text-emerald-300">photo_camera</span>
          <span class="font-mono text-[9.5px] font-bold text-emerald-200 uppercase tracking-wide">Turnaround sheet for your AI</span>
        </div>
        <div class="grid gap-2" style="grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));">${cards.join('')}</div>
        <div class="flex gap-1.5 flex-wrap">
          <button id="plan-snap-copy" class="px-3 py-1.5 rounded-full bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[9.5px] font-bold text-emerald-200 tactile-btn">COPY THE SHEET AS AN IMAGE</button>
          <span class="font-mono text-[9px] text-zinc-500 self-center">paste it to your AI beside the JSON report (the geometry metrics ride the report)</span>
        </div>
      </div>`;
  }

  async function copyPlanSnapshotSheet(body) {
    try {
      const host = body.querySelector('.grid');
      if (!host) throw new Error('no sheet');
      const imgs = [...host.querySelectorAll('img')];
      const W = 300, H = 300, GAP = 10;
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(imgs.length, 2) * W + GAP * 3;
      canvas.height = Math.ceil(imgs.length / 2) * (H + 34) + GAP * 2;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0a0c11';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await Promise.all(imgs.map((img, i) => new Promise(res => {
        const x = GAP + (i % 2) * (W + GAP);
        const y = GAP + Math.floor(i / 2) * (H + 34);
        const draw = () => {
          try { ctx.drawImage(img, x, y, W, H); } catch {}
          const label = (img.alt || '').slice(0, 40);
          ctx.fillStyle = '#a1a1aa';
          ctx.font = '13px monospace';
          ctx.fillText(label, x + 2, y + H + 18);
          res();
        };
        if (img.complete && img.naturalWidth) draw();
        else { img.onload = draw; img.onerror = draw; }
      })));
      const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('the sheet could not be rendered');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast('SHEET COPIED', 'The turnaround image is on the clipboard - paste it to your AI beside the JSON report.', 'ok');
    } catch (err) {
      toast('COPY FAILED', (err && err.message) || 'clipboard image copy is not available here - right-click a card and copy it instead.', 'warn');
    }
  }

  function renderAutoPage(p, body, footer) {
    const rows = planState.results.slice(p.from - 1, p.to - 1);
    const ran = rows.some(r => r.ok !== null);
    const bad = rows.filter(r => r.ok === false).length;
    const one = p.to - p.from === 1;
    body.innerHTML =
      (p.stageNote ? `<div class="font-mono text-[10.5px] text-zinc-400 mb-3 leading-relaxed">${escapeHtml(p.stageNote)}</div>` : '')
      + `<div class="flex flex-col gap-1.5">`
      + rows.map((r, i) => {
        if (r.op === 'note') {
          return `<div class="px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07] font-mono text-[10.5px] text-zinc-300 leading-relaxed">${escapeHtml(r.detail)}</div>`;
        }
        const dataRows = (r.ok !== null && r.ok && PLAN_READ_OPS.has(r.op)) ? planDataRow(i, r) : '';
        return `<div class="px-3.5 py-2.5 rounded-xl border flex flex-col gap-1.5 ${stepRowTone(r)}">
          <div class="flex items-center gap-2.5 min-w-0">
            ${stepChip(r)}
            <span class="font-mono text-[10.5px] ${r.ok === false ? 'text-red-300' : r.ok === true ? 'text-zinc-100' : 'text-zinc-300'} min-w-0 flex-1 leading-relaxed break-words">${escapeHtml(r.detail || r.title)}</span>
          </div>
          <div id="plan-data-${i}">${dataRows}</div>
        </div>`;
      }).join('') + `</div>`;
    // snapshot steps paint their sheet after the html lands
    const snapRow = rows.findIndex(r => r.op === 'snapshot' && r.ok);
    if (snapRow >= 0) {
      planSnapshotSheet(rows[snapRow]).then(html => {
        const host = document.getElementById(`plan-data-${snapRow}`);
        if (host) {
          host.insertAdjacentHTML('beforeend', html);
          const btn = host.querySelector('#plan-snap-copy');
          if (btn) btn.addEventListener('click', () => copyPlanSnapshotSheet(host));
        }
      });
    }
    body.querySelectorAll('.plan-copy-data').forEach(b =>
      b.addEventListener('click', async () => {
        const i = Number(b.dataset.planDi);
        const r = planState.results[p.from - 1 + i];
        try {
          await copyTextRobust(JSON.stringify({ op: r.op, detail: r.detail, data: r.data }, null, 2));
          toast('DATA COPIED', 'The full answer of that step, for your AI.', 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      }));
    footer.innerHTML = `
      <button id="plan-prev-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor === 0 ? 'opacity-40' : ''}" ${planState.cursor === 0 ? 'disabled' : ''}>
        <span class="material-symbols-outlined text-[13px] align-middle">chevron_left</span> BACK
      </button>
      ${one ? '' : `<button id="plan-run-one" class="px-4 py-2 rounded-full bg-white/[0.1] hover:bg-white/[0.2] border border-white/[0.15] text-white font-mono text-xs font-bold tactile-btn ${ran ? 'opacity-50' : ''}" title="Run only the first step of this page, then stop for you">
        ${ran ? 'STEP DONE' : 'RUN 1 STEP'}
      </button>`}
      <button id="plan-run-page" class="px-5 py-2 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-xs font-bold shadow-glow-white tactile-btn ${ran ? 'opacity-50' : ''}">
        ${ran ? 'RAN' : `RUN ${p.to - p.from} STEP${p.to - p.from === 1 ? '' : 'S'}`}
      </button>
      <button id="plan-run-all" class="px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-xs font-semibold text-zinc-200 tactile-btn">RUN TO THE NEXT STOP</button>
      <button id="plan-next-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor >= planState.pages.length - 1 ? 'opacity-40' : ''}" ${planState.cursor >= planState.pages.length - 1 ? 'disabled' : ''}">
        NEXT <span class="material-symbols-outlined text-[13px] align-middle">chevron_right</span>
      </button>
      ${bad ? '<span class="font-mono text-[10px] text-red-300">' + bad + ' step(s) could not run — copy the report below for your AI</span>' : ''}
      <div class="flex-1"></div>
      <button id="plan-copy-report" class="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-300 tactile-btn" title="Copy this page's outcome as JSON, for the AI">COPY REPORT</button>
      <button id="plan-skip-page" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn">SKIP PAGE</button>`;
    const prev = footer.querySelector('#plan-prev-page');
    if (prev && planState.cursor > 0) prev.addEventListener('click', () => {
      planState.cursor -= 1; planSave(); renderPlanRunner();
    });
    const oneBtn = footer.querySelector('#plan-run-one');
    if (oneBtn && !ran) oneBtn.addEventListener('click', () =>
      runPlanRange(p.from, p.from + 1, p));
    const runBtn = footer.querySelector('#plan-run-page');
    if (!ran) runBtn.addEventListener('click', () => runPlanPage(p));
    footer.querySelector('#plan-run-all').addEventListener('click', () => runPlanPagesUntilAsk(p));
    const next = footer.querySelector('#plan-next-page');
    if (next && planState.cursor < planState.pages.length - 1) next.addEventListener('click', () => {
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
    footer.querySelector('#plan-copy-report').addEventListener('click', () => copyPageReport(p));
    footer.querySelector('#plan-skip-page').addEventListener('click', () => {
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
  }

  /* The RELAY page: the plan handed us a prompt for an AI OUTSIDE this
   * loop. The operator's whole job on this page is copy -> send -> paste -
   * the runner surfaces every piece of that, and the pasted reply rides
   * the report back to the planning AI so the NEXT plan can use it. */
  function renderRelayPage(p, body, footer) {
    const a = p.row || {};
    const prompt = a.message || a.detail || '';
    const prev = (planState.answers || []).find(x => x.page === planState.cursor);
    body.innerHTML = `
      <div class="max-w-3xl flex flex-col gap-3">
        <div class="px-3.5 py-2.5 rounded-xl bg-amber-400/[0.07] border border-amber-400/25 flex flex-col gap-2">
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[14px] text-amber-300">content_copy</span>
            <span class="font-mono text-[10px] font-bold text-amber-200 uppercase tracking-wide">1 · Copy this prompt</span>
            <span class="font-mono text-[9px] text-zinc-500">${prompt.length.toLocaleString()} chars</span>
            <div class="flex-1"></div>
            <button id="plan-relay-copy" class="px-3 py-1.5 rounded-full bg-amber-400/90 hover:bg-amber-300 text-zinc-950 font-mono text-[10px] font-bold tactile-btn">COPY THE PROMPT</button>
          </div>
          <pre class="px-3 py-2.5 rounded-xl recessed-well font-mono text-[10px] leading-relaxed text-zinc-200 max-h-64 overflow-y-auto whitespace-pre-wrap break-words">${escapeHtml(prompt)}</pre>
        </div>
        <div class="px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.1] flex flex-col gap-2">
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[14px] text-zinc-300">forward_to_inbox</span>
            <span class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">2 · Send it, then paste your AI's reply</span>
          </div>
          <textarea id="plan-relay-answer" rows="7" spellcheck="false" data-db-lang="json"
            class="w-full rounded-xl recessed-well px-3 py-2.5 font-mono text-[10.5px] text-white placeholder-zinc-600 resize-y"
            placeholder="${escapeHtml(a.placeholder || 'paste your AI\u2019s whole reply here - it rides the report back to the planning AI')}">${escapeHtml((prev && prev.answer) || '')}</textarea>
          <div class="font-mono text-[9px] text-zinc-500 leading-snug">The pasted reply is handed back to the AI that wrote this plan, with the status of every step. Its next plan can compile what your AI made.</div>
        </div>
      </div>`;
    body.querySelector('#plan-relay-copy').addEventListener('click', async () => {
      try {
        const res = await copyBigTextForAi('relay-prompt', prompt, {
          what: 'the relay prompt',
          note: 'Paste the parts to your AI in order - part 1 is on the clipboard.',
        });
        if (!res.split) {
          toast('PROMPT COPIED', 'Send it to your AI, paste the reply below.', 'ok');
        }
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    footer.innerHTML = `
      <button id="plan-prev-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor === 0 ? 'opacity-40' : ''}" ${planState.cursor === 0 ? 'disabled' : ''}>
        <span class="material-symbols-outlined text-[13px] align-middle">chevron_left</span> BACK
      </button>
      <button id="plan-relay-continue" class="px-5 py-2 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-mono text-xs font-bold tactile-btn">REPLY PASTED — CONTINUE</button>
      <div class="flex-1"></div>
      <button id="plan-answer-skip" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn">SKIP THIS TURN</button>`;
    const askPrev = footer.querySelector('#plan-prev-page');
    if (askPrev && planState.cursor > 0) askPrev.addEventListener('click', () => {
      planState.cursor -= 1; planSave(); renderPlanRunner();
    });
    footer.querySelector('#plan-relay-continue').addEventListener('click', () => {
      const answer = (body.querySelector('#plan-relay-answer').value || '').trim();
      if (!answer) { toast('PASTE THE REPLY', 'Or SKIP if this turn is not needed.', 'warn'); return; }
      planState.answers = (planState.answers || []).filter(x => x.page !== planState.cursor);
      planState.answers.push({ page: planState.cursor, title: a.title || 'relay', answer, relay: true });
      planState.cursor += 1; planSave(); renderPlanRunner();
      toast('RELAY DONE', 'The reply rides the report - COPY STATUS when you want it in your AI.', 'ok');
    });
    footer.querySelector('#plan-answer-skip').addEventListener('click', () => {
      planState.answers = (planState.answers || []).filter(x => x.page !== planState.cursor);
      planState.answers.push({ page: planState.cursor, title: a.title || 'relay', answer: '(skipped)', relay: true });
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
  }

  function renderAskPage(p, body, footer) {
    const a = p.row;
    const expect = a.expect || 'confirm';
    const prev = planState.answers.find(x => x.page === planState.cursor);
    const checklist = (a.checklist || []).map((c, i) => `
      <label class="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/[0.09] cursor-pointer hover:bg-black/45 tactile-btn">
        <input type="checkbox" class="plan-check mt-0.5 rounded focus:ring-0 w-3.5 h-3.5 accent-emerald-400" data-ci="${i}"/>
        <span class="font-mono text-[11px] text-zinc-200 leading-snug">${escapeHtml(c)}</span>
      </label>`).join('');
    const choices = (a.choices || []).map((c, i) => `
      <button class="plan-choice px-4 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[11px] font-semibold text-zinc-100 tactile-btn text-left" data-ch="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('');
    const meta = (a.title && a.title !== a.message) ? `<div class="font-mono text-[10px] uppercase tracking-widest text-amber-300 mb-2">${escapeHtml(a.title)}</div>` : '';
    body.innerHTML = `
      <div class="max-w-2xl">
        ${meta}
        <div class="font-mono text-[13px] text-zinc-100 leading-relaxed">${escapeHtml(a.message)}</div>
        ${expect === 'checklist' ? `<div class="mt-4 flex flex-col gap-1.5">${checklist}</div>` : ''}
        ${expect === 'choice' ? `<div class="mt-4 flex flex-col gap-1.5">${choices}</div>` : ''}
        ${expect === 'text' ? `<textarea id="plan-answer-text" rows="4" class="mt-4 w-full rounded-xl recessed-well px-3 py-2.5 font-mono text-[11px] text-white placeholder-zinc-500 resize-y" placeholder="${escapeHtml(a.placeholder || 'type your answer for the AI')}">${escapeHtml((prev && prev.answer) || '')}</textarea>` : ''}
        ${expect === 'confirm' ? '<div class="mt-4 font-mono text-[9.5px] text-zinc-500">read it, look at the stage if the plan opened something, then continue.</div>' : ''}
      </div>`;
    footer.innerHTML = `
      <button id="plan-prev-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor === 0 ? 'opacity-40' : ''}" ${planState.cursor === 0 ? 'disabled' : ''}>
        <span class="material-symbols-outlined text-[13px] align-middle">chevron_left</span> BACK
      </button>
      <button id="plan-answer-continue" class="px-5 py-2 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-mono text-xs font-bold tactile-btn">ANSWERED — CONTINUE</button>
      <button id="plan-next-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor >= planState.pages.length - 1 ? 'opacity-40' : ''}" ${planState.cursor >= planState.pages.length - 1 ? 'disabled' : ''}">
        NEXT <span class="material-symbols-outlined text-[13px] align-middle">chevron_right</span>
      </button>
      <div class="flex-1"></div>
      <button id="plan-answer-skip" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn">SKIP THIS QUESTION</button>`;
    const askPrev = footer.querySelector('#plan-prev-page');
    if (askPrev && planState.cursor > 0) askPrev.addEventListener('click', () => {
      planState.cursor -= 1; planSave(); renderPlanRunner();
    });
    const askNext = footer.querySelector('#plan-next-page');
    if (askNext && planState.cursor < planState.pages.length - 1) askNext.addEventListener('click', () => {
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
    footer.querySelector('#plan-answer-continue').addEventListener('click', () => {
      let answer = true;
      if (expect === 'checklist') {
        const boxes = [...body.querySelectorAll('.plan-check')];
        answer = boxes.filter(b => b.checked).length + '/' + boxes.length + ' ticked';
      } else if (expect === 'choice') {
        const picked = planState._pickedChoice;
        if (!picked) { toast('PICK ONE', 'Choose an option to continue.', 'warn'); return; }
        answer = picked;
      } else if (expect === 'text') {
        answer = (body.querySelector('#plan-answer-text').value || '').trim() || '(no answer)';
      }
      planState.answers = (planState.answers || []).filter(x => x.page !== planState.cursor);
      planState.answers.push({ page: planState.cursor, title: a.title || a.message || 'question', answer });
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
    footer.querySelector('#plan-answer-skip').addEventListener('click', () => {
      planState.answers = (planState.answers || []).filter(x => x.page !== planState.cursor);
      planState.answers.push({ page: planState.cursor, title: a.title || 'question', answer: '(skipped)' });
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
    body.querySelectorAll('.plan-choice').forEach(b =>
      b.addEventListener('click', () => {
        body.querySelectorAll('.plan-choice').forEach(x => x.classList.remove('ring-2', 'ring-amber-300/70', 'bg-white/[0.16]'));
        b.classList.add('ring-2', 'ring-amber-300/70', 'bg-white/[0.16]');
        planState._pickedChoice = b.dataset.ch;
      }));
  }

  function renderPlanDone() {
    // (2026.12.15-1) THE SESSION LAYER OWNS THIS SCREEN when the plan
    // belongs to a session: the round is recorded with its full report,
    // the session moves to waiting_for_ai, and the dead end becomes the
    // CONTINUATION COMPOSER (timeline + paste-the-next-plan + the
    // session-aware copy). A session-less plan keeps the classic screen.
    if (typeof sessionsRoundDone === 'function' && sessionsRoundDone()) return;
    document.getElementById('plan-page-icon').textContent = 'task_alt';
    document.getElementById('plan-page-title').textContent = 'Plan walked';
    document.getElementById('plan-page-sub').textContent = 'every page ran or was answered';
    document.getElementById('plan-progress').textContent = `${planState.pages.length}/${planState.pages.length}`;
    const okSteps = planState.results.filter(r => r.ok === true).length;
    const badSteps = planState.results.filter(r => r.ok === false).length;
    document.getElementById('plan-page-body').innerHTML = `
      <div class="max-w-2xl flex flex-col gap-3">
        <div class="font-mono text-[13px] text-zinc-100">${okSteps} step(s) ran${badSteps ? `, ${badSteps} could not` : ''}, ${planState.answers.length} answer(s) given.</div>
        <div class="font-mono text-[10.5px] text-zinc-400 leading-relaxed">Copy the status back to the AI and it can write the next plan knowing exactly what happened - which steps ran, which failed and why, and every answer you gave at the stops.</div>
        <div class="font-mono text-[10.5px] text-zinc-400 leading-relaxed">Closing the runner keeps the plan; reopen it from the command palette to run it again.</div>
      </div>`;
    document.getElementById('plan-footer').innerHTML = `
      <button id="plan-copy-status-2" class="px-5 py-2 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-400/35 font-mono text-xs font-bold text-emerald-200 tactile-btn">COPY STATUS FOR THE AI</button>
      <div class="flex-1"></div>
      <button id="plan-discard" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-red-300 underline tactile-btn">DISCARD THE PLAN</button>`;
    document.getElementById('plan-footer').querySelector('#plan-copy-status-2')
      .addEventListener('click', copyPlanStatus);
    document.getElementById('plan-footer').querySelector('#plan-discard')
      .addEventListener('click', () => { planClearSaved(); planState = null; closePlanRunner(); });
  }

  /* ------------------------------------------------------------------ *
   * Execution: a page at a time, a STEP at a time, or to the next stop -
   * all through the same server parse, so what ran is what was checked.
   * ------------------------------------------------------------------ */
  async function runPlanRange(from, to, page) {
    const r = await withBusy(`RUNNING STEP ${from}…`, () => apiCall('/api/runbook/apply', {
      method: 'POST', body: JSON.stringify({ text: planState.text, from, to,
        taskGroupId: planState.taskGroupId || '', taskTitle: planState.taskTitle || '', scopeFolder: planState.scopeFolder || '' }),
    }));
    if (!r.ok) { showPlanError(page, r.error || 'the plan could not be run'); return; }
    absorbPlanResult(r, { range: [from, to] });
  }

  async function runPlanPage(p) {
    const r = await withBusy('RUNNING THE PAGE…', () => apiCall('/api/runbook/apply', {
      method: 'POST', body: JSON.stringify({ text: planState.text, from: p.from, to: p.to,
        taskGroupId: planState.taskGroupId || '', taskTitle: planState.taskTitle || '', scopeFolder: planState.scopeFolder || '' }),
    }));
    if (!r.ok) { showPlanError(p, r.error || 'the plan could not be run'); return; }
    absorbPlanResult(r);
  }

  async function runPlanPagesUntilAsk(first) {
    const { pages, cursor } = planState;
    let i = pages.indexOf(first);
    while (i < pages.length && pages[i].kind !== 'ask') {
      const r = await withBusy(`RUNNING PAGE ${i + 1}…`, () => apiCall('/api/runbook/apply', {
        method: 'POST', body: JSON.stringify({ text: planState.text, from: pages[i].from, to: pages[i].to,
          taskGroupId: planState.taskGroupId || '', taskTitle: planState.taskTitle || '', scopeFolder: planState.scopeFolder || '' }),
      }));
      if (!r.ok) { showPlanError(pages[i], r.error || 'the plan could not be run'); return; }
      absorbPlanResult(r, { advanceTo: i + 1 });
      if (pages[i + 1] && pages[i + 1].kind === 'ask') break;
      i += 1;
    }
  }

  async function absorbPlanResult(r, opts = {}) {
    // (2026.12.19-4) the scope stamp rides every result; the chip says
    // what the fence WAS, refused steps say REFUSED (scope) in their rows.
    if (r.scopeFolder !== undefined) {
      if (planState) planState.scopeFolder = r.scopeFolder || planState.scopeFolder || '';
      planScopeNote(r);
    }
    // write each row's FULL outcome back into the plan's step results -
    // the detail, and the DATA of every read op (findings, query pages,
    // inspected sources, validation issues), so the report carries it.
    (r.steps || []).forEach(row => {
      const m = /^(\d+)\./.exec(row.title || '');
      if (m) {
        const idx = Number(m[1]) - 1;
        if (planState.results[idx]) {
          planState.results[idx].ok = row.ok;
          planState.results[idx].detail = row.detail;
          if (row.data !== undefined) planState.results[idx].data = row.data;
          else if (row.findings !== undefined) planState.results[idx].data = row.findings;
          else if (row.issues !== undefined) planState.results[idx].data = row.issues;
          for (const k of ('assets', 'angles', 'snapshot'))
            if (row[k] !== undefined) planState.results[idx][k] = row[k];
        }
      }
    });
    // refreshed library state from the apply response
    // (2026.12.15-2) THE REFRESH IS UNCONDITIONAL NOW. A response that
    // carries no `projects` used to leave the tree silently stale - the
    // plan's new assets existed on the server, Ctrl+F found them, and
    // the folder view never showed them until reload. Missing payload =
    // fetch the fresh bootstrap, then paint.
    const beforeIds = Object.keys(state.projects);
    if (r.projects) {
      applyBootstrapState(r);
    } else {
      try {
        const boot = await apiCall('/api/bootstrap', { method: 'GET' });
        if (boot && boot.projects) applyBootstrapState(boot);
      } catch { /* offline: keep the state we have */ }
    }
    renderAll();
    loadPalettes(); loadAssetMeta();
    rebuildStage();
    // Direct the tree to the first asset this page created.
    if (typeof afterMutationReveal === 'function') { try { afterMutationReveal(beforeIds); } catch {} }
    // open steps put their assets on the stage for the operator to look at
    const openNames = (r.steps || []).filter(s => s.op === 'open' && s.ok)
      .flatMap(s => s.assets || []);
    const target = openNames.length
      ? Object.values(state.projects).find(p => openNames.includes(p.name)) : null;
    if (target) openAsset(target.id);

    // A single-step run stays ON the page (so the next step is one click
    // away, and a failed one does not strand the rest); it only advances
    // when the page it belongs to has finished.
    if (opts.range) {
      const pg = page_of(planState, opts.range[0], opts.range[1]);
      const ranAll = planState.results.slice(pg.from - 1, pg.to - 1)
        .every(x => x.ok !== null);
      if (ranAll) planState.cursor += 1;
    } else if (opts.advanceTo !== undefined) planState.cursor = opts.advanceTo;
    else planState.cursor += 1;
    planSave();
    planHistoryPush(planState.text, planState.pages, planState.results, planState.cursor);
    renderPlanRunner();
    const c = r.counts || {};
    if (c.failed) toast('PAGE DONE', `${c.done} ran · ${c.failed} could not — see the page`, 'warn');
    else if (c.done) toast('REPORT READY', `${c.done} step(s) ran — COPY STATUS FOR THE AI hands it back to your AI.`, 'ok');
  }

  /* The page a step range belongs to - used by single-step runs to know
   * whether the whole page is finished. */
  function page_of(ps, from, to) {
    return (ps.pages || []).find(pg => pg.from <= from && to <= pg.to) || { from, to };
  }

  /* ------------------------------------------------------------------ *
   * The round trip back: one JSON block the AI can plan from.
   * ------------------------------------------------------------------ */
  function planStatusJson() {
    const { results, answers } = planState || {};
    const rows = (results || []).map(r => ({
      step: r.title, op: r.op,
      state: r.ok === null ? 'not run'
        : r.ok ? (PLAN_READ_OPS.has(r.op) ? 'read' : 'done') : 'failed',
      detail: r.detail,
      ...(r.data ? { data: r.data } : {}),
    }));
    return JSON.stringify({
      format: 'strata.report.v2',
      note: 'The report of the plan you wrote, as reported by the studio. steps[].state is done / failed / read / not-run; read ops carry their full data in steps[].data. answers[] is what the operator said at your ask_human stops, relay[].answer is the reply their AI gave at your relay turns.',
      steps: rows,
      answers: (answers || []).map(a => ({ question: a.title, answer: a.answer, relay: !!a.relay })),
      nextPage: (planState.pages[planState.cursor] || {}).title || null,
    }, null, 2);
  }

  async function copyPlanStatus() {
    if (!planState) return;
    try {
      // (2026.12.16-1) A report with many read ops carries their full data,
      // so it can outgrow one paste; over the split maximum it lands as
      // numbered .txt files the relay pastes in order.
      const res = await copyBigTextForAi('plan-report', planStatusJson(), {
        what: 'the plan report',
        note: 'Paste the parts to your AI in order - part 1 is on the clipboard.',
      });
      if (!res.split) {
        toast('STATUS COPIED', 'Paste it to the AI; it knows exactly where the plan stopped', 'ok');
      }
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  /* A saved plan from a previous session can be resumed where it stopped. */
  function offerSavedPlan() {
    const saved = planLoadSaved();
    if (!saved) return;
    // (2026.12.20-8) THE NUDGE IS ONCE PER PLAN+PAGE. The toast used to
    // fire on EVERY boot while a plan sat unfinished, which read as a
    // recurring system error ("PLAN IN PROGRESS - BOOT-VEIL", again and
    // again). The AUTOMATE panel's PLAN IN PROGRESS card remains the
    // standing surface and RESUME THE PLAN is always in the palette -
    // the boot toast is a one-time nudge per plan+cursor, not an alarm.
    try {
      const nudgeKey = 'planResumeNudge:'
        + (saved.taskGroupId || saved.sessionId
           || String(saved.text || '').slice(0, 96))
        + ':' + (saved.cursor || 0);
      if (localStorage.getItem(nudgeKey)) return;
      localStorage.setItem(nudgeKey, '1');
    } catch {}
    toast('PLAN IN PROGRESS', `A plan stopped at page ${(saved.cursor || 0) + 1} — ⌘K → RESUME THE PLAN`, 'warn');
  }

  /* =====================================================================
   * RUN LINKS - a plan as one clickable URL.
   *
   * An AI chat that renders links can carry the plan itself: the studio
   * encodes the JSON into the URL hash (compressed with the browser's own
   * CompressionStream, base64url after), and anyone - the operator on
   * another tab, a teammate, the same operator next week - clicks it and
   * the runner opens with the plan loaded. The hash never reaches the
   * server, so nothing about the plan leaves the machine it was made on.
   * ================================================================ */
  function _b64urlEncode(bytes) {
    let s = '';
    bytes.forEach(b => s += String.fromCharCode(b));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function _b64urlDecode(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    const bin = atob(str);
    return Uint8Array.from(bin, c => c.charCodeAt(0));
  }

  async function _stream(bytes, transform) {
    const stream = new Blob([bytes]).stream().pipeThrough(transform);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function planRunLink(text) {
    const raw = new TextEncoder().encode(String(text || ''));
    try {
      const z = await _stream(raw, new CompressionStream('deflate-raw'));
      return `${location.origin}${location.pathname}#run=z${_b64urlEncode(z)}`;
    } catch {
      return `${location.origin}${location.pathname}#run=r${_b64urlEncode(raw)}`;
    }
  }

  async function planFromLink(hash) {
    try {
      const payload = String(hash || '').replace(/^#run=/, '');
      const version = payload.slice(0, 1);
      const bytes = _b64urlDecode(payload.slice(1));
      if (version === 'z') {
        return new TextDecoder().decode(
          await _stream(bytes, new DecompressionStream('deflate-raw')));
      }
      return new TextDecoder().decode(bytes);
    } catch { return ''; }
  }

  async function copyPlanAsLink() {
    if (!planState) return;
    try {
      const url = await planRunLink(planState.text);
      await copyTextRobust(url);
      toast('LINK COPIED', 'Anyone (or any tab) that opens it gets this plan in the runner', 'ok');
    } catch (err) { toast('LINK FAILED', err.message, 'err'); }
  }

  /* Boot-time hook: a #run= link opens straight into the runner, before
   * anything else says a word. */
  (function planRunnerLinkWatcher() {
    const waitLive = async () => {
      // The runner previews against the real studio, so a link that fires
      // before the server is answering would open onto an error page. Wait
      // for it, briefly.
      for (let i = 0; i < 40 && !(window.API && API.LIVE); i++) {
        await new Promise(r => setTimeout(r, 150));
      }
    };
    const hook = async () => {
      const h = location.hash || '';
      if (!h.startsWith('#run=')) return;
      const text = await planFromLink(h);
      history.replaceState(null, '', location.pathname);
      await waitLive();
      if (text) openPlanRunner(text);
      else toast('BAD LINK', 'That run link could not be read.', 'err');
    };
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', () => setTimeout(hook, 400));
    } else { setTimeout(hook, 400); }
    window.addEventListener('hashchange', hook);
  })();
