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
    rows.forEach((r, idx) => {
      const n = idx + 1;                      // 1-based step number
      if (r.op === 'ask_human') {
        if (cur) pages.push(cur);
        pages.push({ kind: 'ask', from: n, to: n + 1, title: r.title || 'YOUR MOVE', row: r });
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

  function planHasFlowOps(rows) {
    return rows.some(r => ['ask_human', 'stage', 'note', 'open'].includes(r.op));
  }

  /* ------------------------------------------------------------------ *
   * Persistence: a plan survives a reload at the page it stopped on.
   * ------------------------------------------------------------------ */
  function planSave() {
    if (!planState) return;
    try {
      const { text, pages, cursor, results, answers } = planState;
      localStorage.setItem(PLAN_STORE_KEY, JSON.stringify({ text, pages, cursor, results, answers }));
    } catch {}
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
    root.classList.remove('hidden'); root.classList.add('flex');
    document.getElementById('plan-page-body').innerHTML =
      '<div class="font-mono text-[11px] text-zinc-500">checking the plan against the real studio…</div>';
    let r;
    try {
      r = await withBusy('CHECKING THE PLAN…', () => apiCall('/api/runbook/preview', {
        method: 'POST', body: JSON.stringify({ text: raw }),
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
    planState = {
      text: raw, pages, cursor: 0,
      results: (r.steps || []).map(s => ({ op: s.op, title: s.title, ok: null, detail: s.detail })),
      answers: [],
    };
    document.getElementById('plan-title').textContent =
      `${pages.length} page(s) · ${(r.counts || {}).willDo || 0} machine step(s)`
      + ` · ${pages.filter(p => p.kind === 'ask').length} stop(s) for you`;
    if (opts.resumeFrom !== undefined) planState.cursor = opts.resumeFrom;
    planSave();
    renderPlanRunner();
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
      const icon = p.kind === 'ask' ? 'front_hand' : 'bolt';
      const tone = p.kind === 'ask'
        ? 'text-amber-300' : (ran ? 'text-emerald-300' : done ? 'text-emerald-300' : 'text-zinc-400');
      // Every page is clickable, including the ones ahead of the cursor:
      // the runner is a walker, not a prison. A page that has not run yet
      // just says so - being unable to look ahead kept operators stuck on
      // a failed page with no way to see what was coming.
      return `<button class="w-full text-left px-2.5 py-2 rounded-xl flex items-center gap-2 tactile-btn ${
        active ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-plan-page="${i}">
        <span class="material-symbols-outlined text-[14px] ${tone}">${ran || done ? 'check_circle' : icon}</span>
        <span class="flex flex-col min-w-0 flex-1">
          <span class="font-mono text-[10px] font-semibold ${active ? 'text-white' : 'text-zinc-300'} truncate">${escapeHtml(p.title || 'Run')}</span>
          <span class="font-mono text-[8.5px] text-zinc-600 uppercase">${p.kind === 'ask' ? 'you do' : ran ? 'ran' : i < cursor ? 'done' : 'not run yet'}</span>
        </span>
      </button>`;
    }).join('');
    rail.querySelectorAll('[data-plan-page]').forEach(b =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.planPage);
        planState.cursor = i; planSave(); renderPlanRunner();
      }));

    const p = pages[cursor];
    if (!p) return renderPlanDone();
    document.getElementById('plan-page-icon').textContent = p.kind === 'ask' ? 'front_hand' : 'bolt';
    document.getElementById('plan-page-title').textContent = p.title;
    document.getElementById('plan-page-sub').textContent = p.kind === 'ask'
      ? 'the plan is stopped until you answer'
      : `steps ${p.from}–${p.to - 1} · applied for real when you run the page`;
    document.getElementById('plan-progress').textContent = `${cursor}/${pages.length} pages`;

    const body = document.getElementById('plan-page-body');
    const footer = document.getElementById('plan-footer');
    if (p.kind === 'ask') renderAskPage(p, body, footer);
    else renderAutoPage(p, body, footer);
  }

  function stepChip(r) {
    const tone = r.ok === null ? 'bg-white/[0.06] text-zinc-300 border-white/[0.1]'
      : r.ok ? 'bg-emerald-400/10 text-emerald-300 border-emerald-400/25'
             : 'bg-red-400/10 text-red-300 border-red-400/25';
    const mark = r.ok === null ? '·' : r.ok ? '✓' : '✗';
    return `<span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full border shrink-0 ${tone}">${mark} ${escapeHtml(r.op)}</span>`;
  }

  /* One page's outcome as text, for the clipboard and for the AI that has
   * to fix whatever went wrong. An error you cannot copy is an error your
   * AI never sees. */
  function planPageReport(p) {
    const rows = planState.results.slice(p.from - 1, p.to - 1);
    return JSON.stringify({
      format: 'strata.plan.page-report.v1',
      page: p.title, steps: p.from + '-' + (p.to - 1),
      results: rows.map(r => ({
        op: r.op, state: r.ok === null ? 'not run' : r.ok ? 'done' : 'failed',
        detail: r.detail })),
      nextPage: (planState.pages[planState.cursor + 1] || {}).title || null,
      library: Object.values((state && state.projects) || {}).slice(0, 60)
        .map(x => `${x.name} [${x.track || 'auto'}]${x.folder ? ' in ' + x.folder + '/' : ''}`),
    }, null, 2);
  }

  async function copyPageReport(p) {
    try {
      await navigator.clipboard.writeText(planPageReport(p));
      toast('PAGE REPORT COPIED', 'Paste it to your AI; it sees exactly what ran and what failed.', 'ok');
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
        await navigator.clipboard.writeText(planPageReport(p)
          + '\n\nERROR: ' + planState._lastError.message);
        toast('ERROR COPIED', 'Paste it to your AI so it can fix the plan.', 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    body.querySelector('#plan-retry-err').addEventListener('click', () => runPlanPage(p));
  }

  function renderAutoPage(p, body, footer) {
    const rows = planState.results.slice(p.from - 1, p.to - 1);
    const ran = rows.some(r => r.ok !== null);
    const bad = rows.filter(r => r.ok === false).length;
    const one = p.to - p.from === 1;
    body.innerHTML =
      (p.stageNote ? `<div class="font-mono text-[10.5px] text-zinc-400 mb-3 leading-relaxed">${escapeHtml(p.stageNote)}</div>` : '')
      + rows.map((r, i) => {
        if (r.op === 'note') {
          return `<div class="mb-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.07] font-mono text-[10.5px] text-zinc-300 leading-relaxed">${escapeHtml(r.detail)}</div>`;
        }
        return `<div class="flex items-start gap-2 px-3 py-2 mb-1.5 rounded-xl bg-black/25 border border-white/[0.06]">
          ${stepChip(r)}
          <span class="font-mono text-[10.5px] ${r.ok === false ? 'text-red-300' : 'text-zinc-300'} min-w-0 break-words leading-snug">${escapeHtml(r.detail || r.title)}</span>
        </div>`;
      }).join('');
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
      method: 'POST', body: JSON.stringify({ text: planState.text, from, to }),
    }));
    if (!r.ok) { showPlanError(page, r.error || 'the plan could not be run'); return; }
    absorbPlanResult(r, { range: [from, to] });
  }

  async function runPlanPage(p) {
    const r = await withBusy('RUNNING THE PAGE…', () => apiCall('/api/runbook/apply', {
      method: 'POST', body: JSON.stringify({ text: planState.text, from: p.from, to: p.to }),
    }));
    if (!r.ok) { showPlanError(p, r.error || 'the plan could not be run'); return; }
    absorbPlanResult(r);
  }

  async function runPlanPagesUntilAsk(first) {
    const { pages, cursor } = planState;
    let i = pages.indexOf(first);
    while (i < pages.length && pages[i].kind !== 'ask') {
      const r = await withBusy(`RUNNING PAGE ${i + 1}…`, () => apiCall('/api/runbook/apply', {
        method: 'POST', body: JSON.stringify({ text: planState.text, from: pages[i].from, to: pages[i].to }),
      }));
      if (!r.ok) { showPlanError(pages[i], r.error || 'the plan could not be run'); return; }
      absorbPlanResult(r, { advanceTo: i + 1 });
      if (pages[i + 1] && pages[i + 1].kind === 'ask') break;
      i += 1;
    }
  }

  function absorbPlanResult(r, opts = {}) {
    // write each row's outcome back into the plan's step results
    (r.steps || []).forEach(row => {
      const m = /^(\d+)\./.exec(row.title || '');
      if (m) {
        const idx = Number(m[1]) - 1;
        if (planState.results[idx]) {
          planState.results[idx].ok = row.ok;
          planState.results[idx].detail = row.detail;
        }
      }
    });
    // refreshed library state from the apply response
    if (r.projects) {
      applyBootstrapState(r);
      renderAll();
      loadPalettes(); loadAssetMeta();
      rebuildStage();
    }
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
    renderPlanRunner();
    const c = r.counts || {};
    if (c.failed) toast('PAGE DONE', `${c.done} ran · ${c.failed} could not — see the page`, 'warn');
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
      state: r.ok === null ? 'not reached' : r.ok ? 'done' : 'failed',
      detail: r.detail,
    })).filter(r => r.state !== 'not reached');
    return JSON.stringify({
      format: 'strata.plan.status.v1',
      note: 'The status of the plan you wrote, as reported by the studio. Failed steps keep their reason. answers[] is what the operator said at your ask_human stops.',
      steps: rows,
      answers: (answers || []).map(a => ({ question: a.title, answer: a.answer })),
      library: Object.values((state && state.projects) || {}).slice(0, 60)
        .map(p => `${p.name} [${p.track || 'auto'}]${p.folder ? ' in ' + p.folder + '/' : ''}`),
    }, null, 2);
  }

  async function copyPlanStatus() {
    if (!planState) return;
    try {
      await navigator.clipboard.writeText(planStatusJson());
      toast('STATUS COPIED', 'Paste it to the AI; it knows exactly where the plan stopped', 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  /* A saved plan from a previous session can be resumed where it stopped. */
  function offerSavedPlan() {
    const saved = planLoadSaved();
    if (!saved) return;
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
      await navigator.clipboard.writeText(url);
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
