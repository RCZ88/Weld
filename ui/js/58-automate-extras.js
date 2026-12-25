/* =====================================================================
 * DesignBridge Studio - 58-automate-extras.js
 * AUTOMATION HISTORY + SOURCES - "what has been done, by whom".
 *
 * Two views over the same record:
 *   HISTORY - every executed plan page, newest first, with the progress
 *             numbers and every step's outcome, copyable for the AI.
 *   SOURCES - the trademark view: which asset came from which AI, with
 *             the chat link the plan signed itself with.
 *
 * The data is server-side (studio/storage/autolog.py), so it survives
 * reloads and covers plans run from curl or an agent, not just the UI.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * The little summary the AUTOMATE panel carries.
   * ------------------------------------------------------------------ */
  async function renderAutoHistorySummary() {
    const total = document.getElementById('auto-hist-total');
    const summary = document.getElementById('auto-hist-summary');
    const rows = document.getElementById('auto-hist-rows');
    if (!total || !summary) return;
    try {
      const r = await apiCall('/api/automation/history?limit=6', { method: 'GET' }, true);
      const t = r.totals || {};
      total.textContent = `${t.automations || 0} run(s)`;
      summary.textContent = t.steps
        ? `${t.stepsDone}/${t.steps} machine step(s) ran across ${t.automations} automation(s) — ${t.progress}% complete.`
        : 'Nothing automated yet. RUN A PLAN to start.';
      if (rows) {
        // (2026.12.21-5) Each row is one round: clicking it opens the full
        // step list (VIEW STEPS). The entries are cached so the view works
        // even on a server build that predates the history `get` action.
        (r.entries || []).forEach(automationCacheEntry);
        rows.innerHTML = (r.entries || []).slice(0, 5).map(e => {
          const tone = e.progress >= 100 ? 'bg-emerald-400/70'
            : e.progress > 0 ? 'bg-amber-300/80' : 'bg-red-400/70';
          return `<div class="flex items-center gap-1.5 min-w-0 cursor-pointer rounded-lg hover:bg-white/[0.04]" data-autoview="${e.id}" title="VIEW STEPS — every step this round ran, copyable">
            <span class="font-mono text-[8.5px] text-zinc-600 shrink-0">${escapeHtml((e.at || '').slice(5, 16))}</span>
            <span class="h-1 flex-1 rounded-full bg-white/[0.07] overflow-hidden min-w-0">
              <span class="block h-full ${tone}" style="width:${Math.max(3, e.progress)}%"></span>
            </span>
            <span class="font-mono text-[8.5px] text-zinc-400 shrink-0">${e.stepDone}/${e.stepCount}</span>
            <span class="material-symbols-outlined text-[11px] text-zinc-600 shrink-0">unfold_more</span>
            <span class="font-mono text-[8.5px] ${e.signature && e.signature.by ? 'text-sky-300' : 'text-zinc-600'} truncate max-w-[70px] shrink-0" title="${escapeHtml(e.signature && e.signature.by || '')}">${escapeHtml((e.signature && e.signature.by) || 'unsigned')}</span>
          </div>`;
        }).join('');
      }
    } catch {
      summary.textContent = 'history unavailable (server off?)';
    }
  }

  /* ------------------------------------------------------------------ *
   * The full history modal.
   * ------------------------------------------------------------------ */
  function autoHistDom() {
    let root = document.getElementById('autohist-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'autohist-modal';
    root.className = 'hidden fixed inset-0 z-[270] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-[24px] bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[15px] text-zinc-100">history</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-xs font-bold text-white uppercase tracking-wide">AUTOMATION HISTORY</div>
            <div class="font-mono text-[9.5px] text-zinc-400" id="autohist-sub">what has been done, and how much of it</div>
          </div>
          <button class="px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-200 tactile-btn shrink-0" id="autohist-refresh">REFRESH</button>
          <button class="px-3 py-1.5 rounded-full bg-red-400/10 hover:bg-red-400/20 border border-red-400/25 font-mono text-[10px] font-semibold text-red-200 tactile-btn shrink-0" id="autohist-clear" title="Wipe the history log">CLEAR</button>
          <button class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" id="autohist-close">
            <span class="material-symbols-outlined text-[14px]">close</span>
          </button>
        </div>
        <div class="px-5 py-3 border-b border-white/[0.06] shrink-0" id="autohist-totals"></div>
        <div class="flex-1 min-h-0 overflow-y-auto px-5 py-3 flex flex-col gap-2" id="autohist-body"></div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) root.classList.add('hidden'); });
    root.querySelector('#autohist-close').addEventListener('click', () => root.classList.add('hidden'));
    root.querySelector('#autohist-refresh').addEventListener('click', () => paintAutomationHistory());
    root.querySelector('#autohist-clear').addEventListener('click', async () => {
      if (!await askConfirm({
        title: 'CLEAR THE HISTORY', danger: true, confirmLabel: 'CLEAR',
        body: 'The automation log is wiped. Your assets are not touched - only the record of what ran.',
      })) return;
      try {
        await apiCall('/api/automation/history', { method: 'POST',
          body: JSON.stringify({ action: 'clear' }) });
        paintAutomationHistory();
      } catch (err) { toast('CLEAR FAILED', err.message, 'err'); }
    });
    return root;
  }

  let _autoHistData = null;

  async function paintAutomationHistory() {
    const root = autoHistDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    const body = root.querySelector('#autohist-body');
    const totals = root.querySelector('#autohist-totals');
    body.innerHTML = '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">reading the history…</div>';
    let r;
    try {
      r = await apiCall('/api/automation/history?limit=120', { method: 'GET' }, true);
    } catch (err) {
      body.innerHTML = `<div class="font-mono text-[10.5px] text-red-300 py-6 text-center">${escapeHtml(err.message)}</div>`;
      return;
    }
    _autoHistData = r;
    // (2026.12.21-5) Cache the list's entries: the VIEW STEPS door uses
    // them as the honest fallback when the full `get` action is missing.
    (r.entries || []).forEach(automationCacheEntry);
    const t = r.totals || {};
    root.querySelector('#autohist-sub').textContent =
      `${t.automations || 0} automation(s) · ${t.stepsDone}/${t.steps} step(s) ran · ${t.progress}% complete`;
    totals.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="h-1.5 flex-1 rounded-full bg-white/[0.07] overflow-hidden">
          <span class="block h-full bg-emerald-400/80" style="width:${Math.max(2, t.progress || 0)}%"></span>
        </span>
        <span class="font-mono text-[10px] text-zinc-300 shrink-0">${t.stepsDone}/${t.steps} steps</span>
        <button class="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn shrink-0" id="autohist-copy" title="Copy the whole history as JSON for your AI">COPY FOR THE AI</button>
      </div>`;
    totals.querySelector('#autohist-copy').addEventListener('click', async () => {
      try {
        // (2026.12.23-9) the big-copy door, compactible - the whole
        // automation history over the cap ships as a digest.
        const res = await copyBigTextForAi('automation-history',
          JSON.stringify(r, null, 2), {
            what: 'the automation history',
            note: 'Paste it to your AI - over the cap it ships as a digest.',
            compactible: true,
          });
        if (!res.split) toast('HISTORY COPIED', 'Paste it to your AI; it sees every automation and its outcome.', 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });

    if (!(r.entries || []).length) {
      body.innerHTML = '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">Nothing has been automated yet.<br/>RUN A PLAN, and every executed page lands here.</div>';
      return;
    }
    /* TASK GROUPS (2026.12.4-9): a relay loop is many rounds - Plan 1,
     * Report, Plan 2 - and they arrive as disconnected entries. Entries
     * carrying a taskGroupId are drawn as ONE collapsible folder: the
     * overarching goal on the outside, each individual round inside. */
    const entryCard = e => {
      const sig = e.signature || {};
      const bad = (e.steps || []).filter(s => s.ok === false).length;
      const canReopen = !!(e.planText || '').trim();
      return `<div class="rounded-2xl border ${bad ? 'border-red-400/25 bg-red-400/[0.04]' : 'border-white/[0.08] bg-white/[0.03]'} p-3 flex flex-col gap-1.5" data-autohist-entry="${e.id}">
        <div class="flex items-center gap-2 min-w-0 flex-wrap">
          <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full ${bad ? 'bg-red-400/15 text-red-200' : 'bg-emerald-400/10 text-emerald-300'} border ${bad ? 'border-red-400/25' : 'border-emerald-400/25'} shrink-0">${bad ? bad + ' FAILED' : 'OK'}</span>
          <span class="font-mono text-[10px] text-zinc-200 truncate">${escapeHtml(e.summary || e.kind)}</span>
          <span class="font-mono text-[9px] text-zinc-600 shrink-0">${escapeHtml(e.at)}</span>
          <div class="flex-1"></div>
          ${sig.by ? `<a href="${escapeHtml(sig.chat || '#')}" target="_blank" rel="noopener" class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-sky-400/10 text-sky-200 border border-sky-400/25 shrink-0 hover:bg-sky-400/20 tactile-btn ${sig.chat ? '' : 'pointer-events-none opacity-60'}" title="${escapeHtml(sig.note || '')}">${escapeHtml(sig.by)}${sig.chat ? ' ↗' : ''}</a>` : ''}
        </div>
        <div class="flex items-center gap-2">
          <span class="h-1 flex-1 rounded-full bg-white/[0.07] overflow-hidden">
            <span class="block h-full ${e.progress >= 100 ? 'bg-emerald-400/70' : 'bg-amber-300/80'}" style="width:${Math.max(3, e.progress)}%"></span>
          </span>
          <span class="font-mono text-[9px] text-zinc-400 shrink-0">${e.stepDone}/${e.stepCount} steps · ${e.progress}%</span>
          ${canReopen ? `<button class="font-mono text-[9px] px-2.5 py-1 rounded-full bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-200 font-bold tactile-btn shrink-0" data-autohist-reopen="${e.id}" title="Reopen this automation in the plan runner - it runs again from page 1">REOPEN</button>` : ''}
          <button class="font-mono text-[9px] px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] text-zinc-200 font-bold tactile-btn shrink-0" data-autoview="${e.id}" title="VIEW STEPS - the full step rows of this round, copyable as JSON">VIEW STEPS</button>
        </div>
        <details class="group">
          <summary class="font-mono text-[9.5px] text-zinc-500 hover:text-zinc-300 cursor-pointer select-none">the steps</summary>
          <div class="mt-1 flex flex-col gap-0.5">
            ${(e.steps || []).map(s => `
              <div class="flex items-start gap-1.5 px-2 py-1 rounded-lg bg-black/25">
                <span class="font-mono text-[8.5px] mt-0.5 ${s.ok ? 'text-emerald-300' : 'text-red-300'} shrink-0">${s.ok ? '✓' : '✗'}</span>
                <span class="font-mono text-[9.5px] text-zinc-300 break-words min-w-0 leading-snug">${escapeHtml((s.title || s.op || '') + ' :: ' + (s.detail || ''))}</span>
              </div>`).join('')}
          </div>
        </details>
      </div>`;
    };
    // Draw grouped rounds first (each task one folder, newest task
    // first), then the standalone entries between them in one flow.
    const groups = new Map();
    const singles = [];
    (r.entries || []).forEach(e => {
      if (e.taskGroupId) {
        if (!groups.has(e.taskGroupId)) groups.set(e.taskGroupId, []);
        groups.get(e.taskGroupId).push(e);
      } else singles.push(e);
    });
    const groupFolder = (gid, entries) => {
      const title = entries[0].taskTitle || gid;
      const rounds = entries.length;
      const totalSteps = entries.reduce((n, e) => n + e.stepCount, 0);
      const doneSteps = entries.reduce((n, e) => n + e.stepDone, 0);
      const badRounds = entries.filter(e => (e.steps || []).some(s => s.ok === false)).length;
      const first = entries[entries.length - 1].at;
      return `<details class="rounded-2xl border ${badRounds ? 'border-amber-400/25' : 'border-white/[0.1]'} bg-white/[0.02] overflow-hidden" data-autohist-group="${escapeHtml(gid)}" open>
        <summary class="flex items-center gap-2 px-3 py-2.5 cursor-pointer select-none hover:bg-white/[0.04]">
          <span class="material-symbols-outlined text-[15px] text-amber-200/80 shrink-0">folder_open</span>
          <span class="font-mono text-[10.5px] font-bold text-zinc-100 truncate flex-1">${escapeHtml(title)}</span>
          <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-amber-400/10 text-amber-200 border border-amber-400/25 shrink-0">${rounds} round${rounds === 1 ? '' : 's'}</span>
          <span class="font-mono text-[9px] text-zinc-500 shrink-0">${doneSteps}/${totalSteps} steps</span>
          <span class="font-mono text-[8.5px] text-zinc-600 shrink-0">since ${escapeHtml(first)}</span>
        </summary>
        <div class="px-3 pb-3 flex flex-col gap-2">
          <div class="font-mono text-[9px] text-zinc-500">one goal, walked in relay rounds — the follow-up plans the AI wrote from its own reports</div>
          ${entries.map(entryCard).join('')}
        </div>
      </details>`;
    };
    const groupBlocks = [...groups.entries()].map(([gid, entries]) => ({ t: entries[0].at, html: groupFolder(gid, entries) }));
    const singleBlocks = singles.map(e => ({ t: e.at, html: entryCard(e) }));
    const all = [...groupBlocks, ...singleBlocks].sort((a, b) => (a.t < b.t ? 1 : -1));
    body.innerHTML = all.map(b => b.html).join('');
    // REOPEN: a plan that ran once can run again - or finish, if it never
    // did. The plan's own text rides the history entry since this round.
    body.querySelectorAll('[data-autohist-reopen]').forEach(b =>
      b.addEventListener('click', () => {
        const e = (r.entries || []).find(x => String(x.id) === b.dataset.autohistReopen);
        if (!e || !e.planText) return;
        openPlanRunner(e.planText);
        toast('AUTOMATION REOPENED', 'It loads into the plan runner from page 1 - re-run the pages you want.', 'ok');
      }));
    // (2026.12.21-5) VIEW STEPS: the full round, one step per row, in a
    // modal with a copy-all. Falls back to the cached list entry when the
    // server predates the history `get` action.
    body.querySelectorAll('[data-autoview]').forEach(b =>
      b.addEventListener('click', ev => {
        ev.stopPropagation();
        automationViewSteps(b.dataset.autoview);
      }));
  }

  function openAutomationHistory() { paintAutomationHistory(); }

  /* ------------------------------------------------------------------ *
   * SOURCES - the trademark view.
   * ------------------------------------------------------------------ */
  function sourcesDom() {
    let root = document.getElementById('sources-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'sources-modal';
    root.className = 'hidden fixed inset-0 z-[270] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-[24px] bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[15px] text-zinc-100">fingerprint</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-xs font-bold text-white uppercase tracking-wide">SOURCES</div>
            <div class="font-mono text-[9.5px] text-zinc-400">which asset came from which AI — the signatures plans left behind</div>
          </div>
          <button class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" id="sources-close">
            <span class="material-symbols-outlined text-[14px]">close</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto px-5 py-3 flex flex-col gap-3" id="sources-body"></div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) root.classList.add('hidden'); });
    root.querySelector('#sources-close').addEventListener('click', () => root.classList.add('hidden'));
    return root;
  }

  async function paintSourcesView() {
    const root = sourcesDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    const body = root.querySelector('#sources-body');
    body.innerHTML = '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">reading the signatures…</div>';
    let r;
    try {
      r = await apiCall('/api/sources', { method: 'GET' }, true);
    } catch (err) {
      body.innerHTML = `<div class="font-mono text-[10.5px] text-red-300 py-6 text-center">${escapeHtml(err.message)}</div>`;
      return;
    }
    const groups = r.sources || [];
    if (!groups.length) {
      body.innerHTML = `<div class="font-mono text-[10.5px] text-zinc-500 py-8 text-center leading-relaxed">
        No signed assets yet. When a plan carries a signature —
        {"signature":{"by":"model name","chat":"link","note":"…"}} —
        every asset it touched is stamped with it, and that stamp shows up here.</div>`;
      return;
    }
    body.innerHTML = groups.map(g => `
      <div class="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3 flex flex-col gap-1.5">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[11px] font-bold text-sky-200">${escapeHtml(g.by)}</span>
          <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-white/[0.07] text-zinc-400 border border-white/10">${g.count} asset(s)</span>
        </div>
        <div class="flex flex-wrap gap-1">
          ${g.assets.slice(0, 40).map(nm => {
            const hit = (r.assets || []).find(a => a.name === nm && a.lastChat);
            const chat = hit ? hit.lastChat : '';
            return chat
              ? `<a href="${escapeHtml(chat)}" target="_blank" rel="noopener" class="font-mono text-[9.5px] px-2 py-0.5 rounded-lg bg-sky-400/10 hover:bg-sky-400/20 text-sky-100 border border-sky-400/25 tactile-btn" title="open the chat this came from">${escapeHtml(nm)} ↗</a>`
              : `<span class="font-mono text-[9.5px] px-2 py-0.5 rounded-lg bg-white/[0.06] text-zinc-300 border border-white/[0.08]">${escapeHtml(nm)}</span>`;
          }).join('')}
        </div>
      </div>`).join('');
  }

  function openSourcesView() { paintSourcesView(); }

  /* ------------------------------------------------------------------ *
   * CHANGELOG - the version history, one click from the build stamp.
   * ------------------------------------------------------------------ */
  function changelogDom() {
    let root = document.getElementById('changelog-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'changelog-modal';
    root.className = 'hidden fixed inset-0 z-[270] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-[24px] bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[15px] text-zinc-100">receipt_long</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-xs font-bold text-white uppercase tracking-wide">CHANGELOG</div>
            <div class="font-mono text-[9.5px] text-zinc-400" id="changelog-sub">what changed, version by version</div>
          </div>
          <button class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" id="changelog-close">
            <span class="material-symbols-outlined text-[14px]">close</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 flex flex-col" id="changelog-layout">
          <div class="flex items-center gap-1.5 px-5 py-2 border-b border-white/[0.08] overflow-x-auto shrink-0" id="changelog-versions"></div>
          <div class="flex-1 min-h-0 overflow-y-auto px-5 py-3" id="changelog-body"></div>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) root.classList.add('hidden'); });
    root.querySelector('#changelog-close').addEventListener('click', () => root.classList.add('hidden'));
    return root;
  }

  /* A small, safe markdown-to-HTML: headings, bullets, bold, code spans.
   * Nothing general — the changelog is our own file. */
  function miniMarkdown(md) {
    const esc = escapeHtml(md);
    return esc
      .replace(/^### (.*)$/gm, '<div class="font-mono text-[11px] font-bold text-white mt-3 mb-1">$1</div>')
      .replace(/^## (.*)$/gm, '<div class="font-mono text-[12.5px] font-bold text-emerald-300 mt-4 mb-1.5 pb-1 border-b border-white/[0.1]">$1</div>')
      .replace(/^# (.*)$/gm, '<div class="font-mono text-[14px] font-bold text-white mt-2 mb-2">$1</div>')
      .replace(/^- \*\*(.+?):\*\* (.*)$/gm,
        '<div class="mt-1.5"><span class="font-mono text-[10.5px] font-bold text-zinc-100">$1:</span> <span class="font-mono text-[10.5px] text-zinc-300">$2</span></div>')
      .replace(/^- (.*)$/gm, '<div class="font-mono text-[10.5px] text-zinc-300 pl-3 mt-0.5">• $1</div>')
      .replace(/^  - (.*)$/gm, '<div class="font-mono text-[10px] text-zinc-400 pl-6 mt-0.5">– $1</div>')
      .replace(/^> ?(.*)$/gm, '<div class="font-mono text-[10px] text-zinc-400 border-l-2 border-white/20 pl-2.5 mt-1 leading-snug">$1</div>')
      .replace(/\*\*(.+?)\*\*/g, '<span class="font-bold text-zinc-100">$1</span>')
      .replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-black/50 text-amber-200 text-[10px]">$1</code>')
      .replace(/\n{2,}/g, '<div class="h-1"></div>');
  }

  /* ================================================================== *
   * (2026.12.16-4) THE CHANGELOG AS VERSIONS, NOT ONE WALL OF TEXT.
   *
   * "everything is just one whole long text... how good would it be if
   *  we can have it so that you can select which versions and see the
   *  changelog on that... expanding, collapsing certain things... less
   *  static."
   *
   * The markdown is cut on its `## <version>` headings: one collapsible
   * section per version, a chip strip to pick one, the CURRENT BUILD
   * highlighted and expanded first, everything else folded. Preamble
   * (the file's header notes) stays at the top, small.
   * ================================================================== */
  function parseChangelogVersions(md) {
    const lines = String(md || '').split('\n');
    const versions = [];
    const preamble = [];
    let cur = null;
    for (const ln of lines) {
      const m = /^##\s+(.+)$/.exec(ln);
      if (m) { cur = { title: m[1].trim(), body: [] }; versions.push(cur); }
      else if (cur) cur.body.push(ln);
      else preamble.push(ln);
    }
    versions.forEach(v => { v.body = v.body.join('\n').trim(); });
    return { preamble: preamble.join('\n').trim(), versions };
  }

  let CL_STATE = { open: null, all: false, build: '' };

  function changelogShortTitle(title, build) {
    // "2026.12.16-3 — the manual packer (...)" → chip label "12.16-3 · manual packer"
    const m = /^(\d{4})\.(\d{2})\.(\d{2})-(\d+)\s*[—–-]?\s*(.*)$/.exec(title || '');
    if (!m) return { chip: (title || 'notes').slice(0, 22), short: (title || '').split(/[—–-]/)[0].trim() };
    const rest = m[5].split(/[—–(]/)[0].trim();
    return { chip: `${m[2]}.${m[3]}-${m[4]}${rest ? ' · ' + rest : ''}`, short: rest || `${m[2]}.${m[3]}-${m[4]}` };
  }

  function changelogPaint(build) {
    const root = document.getElementById('changelog-modal');
    if (!root || !root.__clData) return;
    const { preamble, versions } = root.__clData;
    const strip = root.querySelector('#changelog-versions');
    const body = root.querySelector('#changelog-body');
    CL_STATE.build = build || CL_STATE.build;

    strip.innerHTML = `
      <button data-cl-all class="px-2 py-0.5 rounded-full font-mono text-[9px] font-bold border tactile-btn shrink-0 ${CL_STATE.all ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-400 border-white/[0.1] hover:bg-white/[0.12]'}" title="Expand every version at once">ALL</button>
      ${versions.map((v, i) => {
        const st = changelogShortTitle(v.title, CL_STATE.build);
        const isBuild = v.title.startsWith(CL_STATE.build);
        return `<button data-cl-ver="${i}" class="px-2.5 py-0.5 rounded-full font-mono text-[9px] font-bold border tactile-btn shrink-0 ${
          isBuild ? 'bg-emerald-400/20 text-emerald-200 border-emerald-400/40'
          : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'}"
          title="${escapeHtml(v.title)}${isBuild ? ' — this build' : ''}">${escapeHtml(st.chip)}${isBuild ? ' ●' : ''}</button>`;
      }).join('')}`;

    const isOpen = (v, i) => CL_STATE.all || CL_STATE.open === i || v.title.startsWith(CL_STATE.build);
    body.innerHTML = `
      ${preamble ? `<div class="font-mono text-[9px] text-zinc-600 leading-relaxed mb-2 whitespace-pre-wrap">${escapeHtml(preamble)}</div>` : ''}
      ${versions.map((v, i) => {
        const st = changelogShortTitle(v.title);
        const isBuild = v.title.startsWith(CL_STATE.build);
        const open = isOpen(v, i);
        return `
        <div class="rounded-2xl border ${isBuild ? 'border-emerald-400/30' : 'border-white/[0.09]'} ${open ? 'bg-white/[0.03]' : 'bg-transparent'} mb-1.5 overflow-hidden">
          <button data-cl-head="${i}" class="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-white/[0.05] tactile-btn">
            <span class="material-symbols-outlined text-[13px] ${isBuild ? 'text-emerald-300' : 'text-zinc-500'} shrink-0">${open ? 'expand_less' : 'expand_more'}</span>
            <span class="font-mono text-[11px] font-bold ${isBuild ? 'text-emerald-200' : 'text-zinc-100'} truncate">${escapeHtml(v.title)}</span>
            ${isBuild ? '<span class="font-mono text-[8px] px-1.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 border border-emerald-400/40 shrink-0">THIS BUILD</span>' : ''}
            <span class="flex-1"></span>
            <span class="font-mono text-[8.5px] text-zinc-600 shrink-0">${st.short !== v.title ? escapeHtml(st.short) : ''}</span>
          </button>
          ${open ? `<div class="px-4 pb-3 pt-0.5"><div class="max-w-none">${miniMarkdown(v.body)}</div></div>` : ''}
        </div>`;
      }).join('')}`;

    strip.querySelectorAll('[data-cl-ver]').forEach(b => b.addEventListener('click', () => {
      CL_STATE.open = Number(b.dataset.clVer);
      CL_STATE.all = false;
      changelogPaint();
      const head = body.querySelector(`[data-cl-head="${CL_STATE.open}"]`);
      if (head) head.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }));
    strip.querySelectorAll('[data-cl-all]').forEach(b => b.addEventListener('click', () => {
      CL_STATE.all = !CL_STATE.all;
      changelogPaint();
    }));
    body.querySelectorAll('[data-cl-head]').forEach(b => b.addEventListener('click', () => {
      const i = Number(b.dataset.clHead);
      CL_STATE.open = CL_STATE.open === i ? null : i;
      CL_STATE.all = false;
      changelogPaint();
    }));
  }

  async function openChangelog() {
    const root = changelogDom();
    const body = root.querySelector('#changelog-body');
    root.classList.remove('hidden');
    root.classList.add('flex');
    body.innerHTML = '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">reading the changelog…</div>';
    try {
      const r = await apiCall('/api/changelog', { method: 'GET' }, true);
      root.querySelector('#changelog-sub').textContent =
        `this build: ${r.build} · pick a version, fold the rest`;
      root.__clData = parseChangelogVersions(r.changelog || '');
      CL_STATE = { open: null, all: false, build: r.build || '' };
      changelogPaint(r.build);
    } catch (err) {
      body.innerHTML = `<div class="font-mono text-[10.5px] text-red-300 py-6 text-center">${escapeHtml(err.message)}</div>`;
    }
  }

  /* The build stamp in the header is the door. */
  (function wireChangelogEntry() {
    const stamp = document.getElementById('build-stamp');
    if (stamp) {
      stamp.style.cursor = 'pointer';
      stamp.title = 'What changed in this build — click for the changelog';
      stamp.addEventListener('click', () => openChangelog());
    }
  })();

  /* Modals: Esc closes, like every other dialog. */
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    ['autohist-modal', 'sources-modal', 'changelog-modal'].forEach(id => {
      const m = document.getElementById(id);
      if (m && !m.classList.contains('hidden')) { m.classList.add('hidden'); m.classList.remove('flex'); }
    });
  });

/* =====================================================================
 * THE IMPORT LEDGER (2026.12.5-2) - "I want to see the latest batch
 * import and where do those models go to."
 *
 * Every pasted AI round files one ledger row: when it landed, how many
 * documents, which AI signed it, and - per model - WHERE it went: a new
 * asset, a new version of an existing one, a replaced head, or skipped,
 * each with its folder and compile status. Clicking a row's asset name
 * opens that asset; clicking the folder opens the library there.
 *
 * Backed by /api/intake/history (database) and the plain
 * workspace/import_history.jsonl file the row names, so the trail
 * survives outside the database too.
 * ===================================================================== */
function importsLedgerDom() {
  let root = document.getElementById('imports-modal');
  if (root) return root;
  root = document.createElement('div');
  root.id = 'imports-modal';
  root.className = 'hidden fixed inset-0 z-[270] items-center justify-center bg-black/70 backdrop-blur-md p-6';
  root.innerHTML = `
    <div class="glass-pod-panel w-full max-w-3xl max-h-[88vh] rounded-[24px] p-5 flex flex-col gap-3 animate-modal-in relative">
      <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent"></div>
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center text-zinc-100 shrink-0">
            <span class="material-symbols-outlined text-[15px]">move_to_inbox</span>
          </div>
          <div class="min-w-0">
            <h2 class="font-mono text-xs font-bold text-white">IMPORT LEDGER — EVERY PASTED AI ROUND</h2>
            <p class="font-mono text-[10.5px] text-zinc-400" id="imports-sub">where every model went</p>
          </div>
        </div>
        <button class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0" id="imports-close">
          <span class="material-symbols-outlined text-[15px]">close</span>
        </button>
      </div>
      <div class="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-2" id="imports-list"></div>
      <div class="font-mono text-[9px] text-zinc-500 leading-snug border-t border-white/[0.08] pt-1.5">
        One row per paste, newest first. The same trail is kept as a plain file in the workspace - <span id="imports-file" class="text-zinc-400">import_history.jsonl</span> - so backups and greps see it too.</div>
    </div>`;
  document.body.appendChild(root);
  root.querySelector('#imports-close').addEventListener('click', importsLedgerClose);
  root.addEventListener('click', e => { if (e.target === root) importsLedgerClose(); });
  // Row interactions: open the asset, or jump the library to the folder.
  root.querySelector('#imports-list').addEventListener('click', e => {
    const open = e.target.closest('[data-imports-open]');
    const jump = e.target.closest('[data-imports-folder]');
    if (open) {
      importsLedgerClose();
      openAsset(open.dataset.importsOpen);
    } else if (jump) {
      importsLedgerClose();
      if (typeof state !== 'undefined') {
        state.folderView = jump.dataset.importsFolder || '';
        if (typeof renderAll === 'function') renderAll();
      }
    }
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !root.classList.contains('hidden')) importsLedgerClose();
  });
  return root;
}

function importsLedgerClose() {
  const root = document.getElementById('imports-modal');
  if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
}

const IMPORT_ROUTE_META = {
  asset:    { label: 'NEW ASSET',   cls: 'text-emerald-300 bg-emerald-400/10 border-emerald-400/25' },
  version:  { label: 'NEW VERSION', cls: 'text-sky-300 bg-sky-400/10 border-sky-400/25' },
  replace:  { label: 'REPLACED',    cls: 'text-amber-300 bg-amber-400/10 border-amber-400/25' },
  skipped:  { label: 'SKIPPED',     cls: 'text-zinc-500 bg-white/[0.04] border-white/10' },
};

async function openImportsLedger() {
  if (!requireServer()) return;
  const root = importsLedgerDom();
  root.classList.remove('hidden');
  root.classList.add('flex');
  const list = root.querySelector('#imports-list');
  list.innerHTML = '<div class="font-mono text-[10px] text-zinc-500 py-3">reading the ledger…</div>';
  let r;
  try {
    r = await apiCall('/api/intake/history?limit=60', { method: 'GET' }, true);
  } catch (err) {
    list.innerHTML = `<div class="font-mono text-[10px] text-red-300 py-3">could not read the ledger: ${escapeHtml(err.message)}</div>`;
    return;
  }
  root.querySelector('#imports-file').textContent = r.logFile || 'import_history.jsonl';
  const intakes = r.intakes || [];
  if (!intakes.length) {
    list.innerHTML = `
      <div class="py-8 text-center">
        <span class="material-symbols-outlined text-[24px] text-zinc-600">move_to_inbox</span>
        <div class="font-mono text-[10.5px] text-zinc-400 mt-2">No pasted rounds yet.</div>
        <div class="font-mono text-[9.5px] text-zinc-600 mt-1">INTAKE (or a batch-fix round) files the ledger automatically — every document, its destination, its compile result.</div>
      </div>`;
    return;
  }
  root.querySelector('#imports-sub').textContent =
    `${intakes.length} round(s) on file · ${r.fileRows || intakes.length} line(s) in the journal file`;
  list.innerHTML = intakes.map(t => {
    const sig = t.signature || {};
    const by = sig.by || sig.model || 'unsigned';
    const c = t.counts || {};
    const when = String(t.at || '').slice(0, 16).replace('T', ' ');
    const rows = (t.results || []).map(rr => {
      const meta = IMPORT_ROUTE_META[rr.route] || IMPORT_ROUTE_META.skipped;
      const ok = rr.status === 'PASS';
      const folder = rr.projectId ? ((state.projects[rr.projectId] || {}).folder || '') : '';
      return `
        <div class="flex items-center gap-2 pl-6 pr-2 py-1">
          <span class="font-mono text-[9px] text-zinc-600 w-4 shrink-0">${rr.index || ''}</span>
          ${rr.projectId
            ? `<button class="font-mono text-[10px] text-zinc-200 hover:text-white underline decoration-dotted truncate max-w-[200px]" data-imports-open="${escapeHtml(rr.projectId)}">${escapeHtml(rr.name || rr.projectId)}</button>`
            : `<span class="font-mono text-[10px] text-zinc-500 truncate max-w-[200px]">${escapeHtml(rr.name || '?')}</span>`}
          <span class="font-mono text-[8px] px-1.5 py-0.5 rounded-full border ${meta.cls} shrink-0">${meta.label}</span>
          <span class="font-mono text-[9px] text-zinc-500 shrink-0">${escapeHtml(rr.tag || '')}</span>
          <span class="font-mono text-[9px] ${ok ? 'text-emerald-300' : 'text-red-300'} shrink-0">${escapeHtml(rr.status || '')}</span>
          ${folder ? `<span class="font-mono text-[8.5px] text-zinc-600 truncate" data-imports-folder="${escapeHtml(folder)}" title="jump to this folder">→ ${escapeHtml(folder)}</span>` : ''}
          ${rr.error ? `<span class="font-mono text-[8.5px] text-red-300/80 truncate">${escapeHtml(rr.error)}</span>` : ''}
        </div>`;
    }).join('');
    return `
      <div class="rounded-2xl border ${t.ok ? 'border-white/[0.09]' : 'border-amber-400/25'} bg-white/[0.03] p-2.5 flex flex-col gap-1">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-mono text-[9px] text-zinc-500 shrink-0">${escapeHtml(when)}</span>
          <span class="font-mono text-[10px] font-bold text-zinc-100">${escapeHtml(t.summary || '')}</span>
          <span class="flex-1"></span>
          <span class="font-mono text-[8.5px] px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-zinc-400 shrink-0" title="which AI pasted this">${escapeHtml(by)}</span>
          <span class="font-mono text-[8.5px] text-zinc-500 shrink-0">
            ${c.newAssets ? `${c.newAssets} new · ` : ''}${c.newVersions ? `${c.newVersions} ver · ` : ''}${c.replaced ? `${c.replaced} repl · ` : ''}${c.skipped ? `${c.skipped} skip` : ''}
          </span>
        </div>
        ${rows}
      </div>`;
  }).join('');
}
window.openImportsLedger = openImportsLedger;

/* =====================================================================
 * (2026.12.21-5) THE AUTOMATE OVERVIEW — "all of the automation
 * features, shown properly, clearly categorized, with the clear total
 * of all the stuff that is done."
 *
 * Three cards that slot in at the TOP of the AUTOMATE panel:
 *   ALL THE STUFF THAT IS DONE — the session totals strip (sessions,
 *     rounds, steps ran, steps failed, assets touched, by category).
 *   WHAT A PLAN CAN DO — the action catalogue: every op, in its six
 *     categories, each with its fields, its one-line purpose and a
 *     COPY button that hands over a ready-to-paste example step.
 *   EXPORTS & DOWNLOADS — the mirror, the recent export files and the
 *     quick EXPORT-THE-SELECTION door.
 *
 * Every new endpoint is FEATURE-DETECTED: /api/runbook/ops falls back
 * to the local catalogue copied from studio/runbook.py (the source of
 * truth), /api/export/recent hides its list, and /api/export/layout
 * says "this build's server predates the exports card" instead of an
 * error. Nothing here is required for the panel to work.
 * ===================================================================== */

  /* ------------------------------------------------------------------ *
   * THE LOCAL ACTION CATALOGUE — op names, fields and the `does` line
   * copied verbatim from studio/runbook.py's RUNBOOK_OPS (the registry
   * the server compiles plans with). It is the offline twin of
   * GET /api/runbook/ops: the panel renders the same six categories
   * whether the server answers or not. revisions + report are new read
   * ops of this build (contract 2026.12.21-5 §7); their lines follow
   * the registry's wording until the server ships them.
   * ------------------------------------------------------------------ */
  const RUNBOOK_CATEGORY_ORDER = ['BUILD', 'CHANGE', 'READ & CHECK',
    'EXPORT & DOWNLOAD', 'STAGE & FLOW', 'MAINTAIN'];

  const RUNBOOK_OPS_FALLBACK = [
    { name: 'BUILD', ops: [
      { op: 'create', fields: 'name, track, folder?, brief?',
        does: `make a new, empty asset of that track (model / prop / texture / structure / flora / sfx - a sound bank - vfx - a visual effects bank - or auto)` },
      { op: 'folder', fields: 'path',
        does: `make a folder (parents included) so later steps can file into it` },
      { op: 'compile', fields: 'asset, source, note?',
        does: `compile a full design document as the next revision of that asset` },
    ] },
    { name: 'CHANGE', ops: [
      { op: 'animate', fields: 'asset (or assets), clips',
        does: `merge animation clips (with events and fx) into the asset's current revision - geometry untouched. Several assets in one step: put @asset <name> lines between the clip groups` },
      { op: 'sequence', fields: 'assets (or asset), combos (or text: a strata.animcombo.v1 reply), replace?',
        does: `give rigs named animation SEQUENCES - the display presets that chain clips the rig already has (jump -> fall -> land). Each step names a clip, its own speed (any value 0.25-2, e.g. 0.55), an optional wait before it, a hold at its end, and the vfx/sfx that fire when it starts; loop=true repeats the whole chain. The rig is judged against its OWN clips - a sequence it cannot fully play is refused with the missing names. The presets show on the asset's SEQUENCES chip and in its SETUP card` },
      { op: 'slotmap', fields: 'assets + bind, or map',
        does: `bind colour slots to textures on one asset or many` },
      { op: 'texture_intent', fields: 'asset, target',
        does: `say what a texture is FOR (block / model / prop / any) - it changes how it must tile` },
      { op: 'resize', fields: 'assets, factor (e.g. 1.25) or targetHeight (voxels), note?',
        does: `scale every named asset's GEOMETRY by one factor (or fit each to a target height), filed as each asset's next revision - the batch resize. Colours, clips, timings and angles are untouched; the compiler judges the result` },
      { op: 'rename', fields: 'map',
        does: `rename assets: {"old name": "new name"}` },
      { op: 'move', fields: 'assets, folder',
        does: `file assets into a folder (make it first with a folder step)` },
      { op: 'move_folder', fields: 'from, to',
        does: `rename or move a folder - every asset under it moves with it, keeping its sub-path` },
      { op: 'copy', fields: 'assets, folder?, suffix?',
        does: `duplicate assets: every copy is a new asset with its own history, named <name>_2, <name>_3... unless 'suffix' is given` },
      { op: 'track', fields: 'asset, track',
        does: `change an asset's track, AUTO included` },
      { op: 'blockshape', fields: 'assets, on',
        does: `turn one-block-shape mode on or off per asset` },
      { op: 'customize', fields: 'target (folder or assets), customize (the sections), why?',
        does: `full customization batch in one step: the strata.customize.v1 JSON - animation requirements, art style + palette, texture bindings, blockshape, target size, export formats on a folder scope; the per-model animation requirement, track, folder, rename on the assets you name. Previewed section by section, refused parts named` },
      { op: 'scope', fields: 'level (global/project/folder), path?, key, value',
        does: `set a scoped default: slot_bindings, blockshape, target_size, style, anim_lock, export_formats (the per-track export mapping), model_geometry (boxes = the STRATA box-only rule, any = a non-STRATA scope where shaped primitives compile)` },
      { op: 'anim_lock', fields: 'level (global/project/folder), path?, clips',
        does: `set the required-animation lock for a scope: every clip name + its description, so models in that folder arrive with the whole set` },
      { op: 'style_lock', fields: 'level (global/project/folder), path?, text (or clear=true)',
        does: `set or clear the style lock for a scope: the locked colours and rules that ride every prompt under it. A folder lock beats the studio lock.` },
      { op: 'settings', fields: 'set (an object of studio settings)',
        does: `change studio settings: styleLock, targetSize, palette, lightCfg (sunPower, exposure, floor, gamma), and the UI defaults. Everything a human sets by hand.` },
      { op: 'scene', fields: 'name, items:[{asset,pos,rotY,scale,role}] (delete with delete=true or action=delete + id/name)',
        does: `save or delete a scene - a list of placements on the stage, with optional rotation, scale and a role name the timeline addresses. Saved through the same door as the UI, so the action ledger records it and Ctrl+Z brings it back.` },
      { op: 'world', fields: 'world, ops (world ops), size?, sun?, materials?',
        does: `build or edit a block world - the Minecraft-style scene canvas. The ops are place, fill, erase, paint, clear, asset, unasset (the world prompt teaches them). MEASURE FIRST: a world step that places library assets should ride a size step before it - size reads what each named asset measures, so the placements are flush and scaled right instead of guessed.` },
    ] },
    { name: 'READ & CHECK', ops: [
      { op: 'find', fields: 'assets (or name/folder filter), detail?',
        does: `look assets up without changing anything: is each named asset there, where does it live, what track is it. The FULL findings list rides the report.` },
      { op: 'query', fields: 'what (assets|tree|catalog|unfiled|textures), folder?, track?, search?, limit?, offset?, order?',
        does: `the paged library read behind /api/query: full rows in the report, with total/offset/next so nothing is ever 'and N more'. Read-only, runs identically in preview and apply` },
      { op: 'inspect', fields: 'assets (names or ids), source? (default false since 2026.12.15-4 - pass true to include the full DSL)',
        does: `read asset definitions: track, folder, colour slots, animation clips, bounds, compile status, and the ACTUAL error messages (never just a count - a FAIL says why). Source is opt-in so a wide inspect no longer dumps 7k characters of DSL per asset into the context. Read-only` },
      { op: 'validate', fields: 'assets? or folder? (blank = the whole studio), limit?',
        does: `automated diagnostics, no eyes needed: compile status, error counts, failing assets per folder, unbound colour slots, track mismatches. Returns issues[] in the report. Read-only` },
      { op: 'errors', fields: 'limit? (default 60)',
        does: `every failing head revision, counted per folder and per asset - what the red header badge counts. Write the repair plan straight from issues-free data: each row names the asset, its folder, its track and its error count. Read-only` },
      { op: 'lint', fields: 'json (a boxmodel JSON document)',
        does: `lint a boxmodel JSON (the game's bones/sockets/cuboids/animations shape): unknown bone/clip references, parent cycles, out-of-order key times, missing units declaration, overlapping scale sources - the silent-failure killers, each with a did-you-mean. Read-only` },
      { op: 'selfcheck', fields: 'asset (or assets, or folder, or source), eyes? (default true for a named asset), limit? (folder sweeps, default 24)',
        does: `THE AI EYES: the studio reviews what was built - compile verdict, the named tests with evidence (geometry policy, boxmodel lint R1-R10, size-vs-scope, colour slots bound, required clips, fx/sfx wiring, bank policy), the measured numbers (bounds in voxels AND metres, parts, slots, clips), and the SEEING report: a rendered 4-angle turnaround (pngUrl an AI with vision opens; render coverage, palette histogram and mirror symmetry as numbers for one without), the top-down ASCII footprint, bank telemetry. Runs identically in preview and apply; nothing changes. The repair round starts from its rows` },
      { op: 'coverage', fields: `assets?, or folder? (blank = the session's scope)`,
        does: `the required-animation checklist: which rigs have every clip their lock demands and which are missing what - the matrix a fill-up-the-animations round is written from. Read-only` },
      { op: 'audit', fields: 'folder, depth? (default 0 = the folder and its direct children)',
        does: `the scope audit's four fulfillment categories for one folder - slot bindings, required animations, vfx+sfx policy, style budget - exactly what the audit page shows, as data. Read-only` },
      { op: 'snapshot', fields: 'assets (1-4 names), angles? (default front/side/back/iso)',
        does: `ask the operator's viewport for a turnaround: the runner renders the 4-angle contact sheet as one image the operator pastes back with the JSON, plus geometry metrics in the report. Read-only` },
      { op: 'size', fields: 'assets (names or ids), metres? (default true)',
        does: `the SIZES read: what each named asset measures - width x height x depth in voxels AND in metres (16 vox = 1 m), its part counts, the shapes it is built from, its clips. This is step one of a two-phase plan: measure first, then compute the factor and resize/fit` },
      { op: 'context', fields: 'goal, stage? (entry|task|asset), folder? or project?, assets?, track?',
        does: `the studio builds its strata.context.v1 package from the LIVE library - build/protocol, the geometry policy, the classification table, the scope's matching assets/folders/textures, every resolved lock and setting with its provenance (stage 'asset' adds the exact sources, bounds, clips and slots). The whole package rides the report. Read-only` },
      { op: 'world.validate', fields: 'world',
        does: `READ-ONLY: audit a world's layout - world-space AABBs for every placed asset and block group, with overlaps, floating assets and out-of-bounds boxes listed. The AI self-verifies its World Mode layouts with it; nothing changes.` },
      { op: 'revisions', fields: 'asset',
        does: `read one asset's full revision history - every tag, its status, its errors, whether it is the head - so a plan can cite or target an old revision without re-running anything. Read-only` },
      { op: 'report', fields: 'round? (the latest when blank)',
        does: `re-fetch this session's own round report by number - the steps that ran and their outcomes, nothing re-executed. Read-only` },
    ] },
    { name: 'EXPORT & DOWNLOAD', ops: [
      { op: 'export', fields: 'assets (or folder), formats? (one or more of glb/obj/stl/ply/dae/usdz/dsl/report/zip - default zip), scope? (head|all), layout?, root?, manifest?, collision?',
        does: `export the named assets as a set to the export mirror (workspace exports/ when no mirror is set) - the same bytes the export menu writes, as a plan step. The report names the file and every skipped revision. PLY/DAE/USDZ are real since 2026.12.21-1: every geometry track (model/prop/structure/flora) exports them from the same triangle list the viewport renders; the texture track also takes tga/bmp. layout tokens build the folder tree: {track} {folder} {asset} {id} {rev} {ext} {kind} {date} {seed}` },
    ] },
    { name: 'STAGE & FLOW', ops: [
      { op: 'stage', fields: 'name, note?',
        does: `open a named page in the plan runner - a chapter break, not an action` },
      { op: 'note', fields: 'text',
        does: `show a line of context on the page - no action` },
      { op: 'open', fields: 'assets',
        does: `put asset(s) on the studio stage for the operator to look at` },
      { op: 'ask_human', fields: 'title, message, expect, checklist?, choices?, placeholder?',
        does: `STOP for the operator - RESERVED for destructive approvals and creative forks (delete, overwrite, a judgement call). Never a checklist the studio can answer itself` },
      { op: 'relay', fields: 'title, prompt, placeholder?',
        does: `the EXTERNAL AI turn: the runner shows the prompt to copy, the operator sends it to their AI and pastes the reply back; the reply rides the report to you` },
      { op: 'prompt', fields: 'asset (or assets, 1-6), instruction?, mode? (edit|new_take|fix)',
        does: `the studio builds its own engineered prompt for the named asset(s) - real folders, textures, style lock and all - and stops so the operator copies it to their AI. The single-asset round as a plan step` },
      { op: 'role', fields: 'role (artist|coder|texture|worldbuilder|automation), brief?',
        does: `the studio builds a role BRIEFING (the first message of a fresh chat for that reader) and stops so the operator copies it` },
      { op: 'restyle', fields: 'folder? or assets, styleLock?, direction?',
        does: `the studio builds ONE batch-restyle prompt for a folder or a selection under its style lock, and stops so the operator copies it` },
      { op: 'fixbatch', fields: 'folder? or assets, includeSource?',
        does: `the studio builds the consolidated BATCH REPAIR prompt for the broken assets (per-kind grammar, every error line with its fix hint, sources when includeSource) and stops so the operator copies it to their AI - the same round the BATCH FIX workshop builds, as a plan step` },
    ] },
    { name: 'MAINTAIN', ops: [
      { op: 'cleanup', fields: 'what (blank, emptyFolders, failed)',
        does: `tidy the library: remove assets that never compiled a mesh, failed-only assets, and folders that hold nothing. Everything is listed in the report before it goes.` },
      { op: 'delete', fields: 'assets, (or folders with what=folders)',
        does: `delete assets by name - the nuclear op. Reversible only from a backup; say exactly what went in the note.` },
    ] },
  ];

  /* The category of an op - the same map the totals' by-category chips
   * count with, so the two cards can never disagree. */
  const RUNBOOK_OP_CATEGORY = {};
  RUNBOOK_OPS_FALLBACK.forEach(c => c.ops.forEach(o => {
    RUNBOOK_OP_CATEGORY[o.op] = c.name;
  }));
  function opCategoryOf(op) { return RUNBOOK_OP_CATEGORY[op] || ''; }

  /* ------------------------------------------------------------------ *
   * THE EXAMPLE STEPS - one ready-to-paste line per op. Values are
   * <placeholders>; every example is the real shape the runner parses,
   * so a COPY lands in the plan already valid JSON. An op without a
   * curated example still gets one built generically from its fields.
   * ------------------------------------------------------------------ */
  const RUNBOOK_OP_EXAMPLES = {
    create: { op: 'create', name: '<new asset name>', track: '<model|prop|texture|structure|flora|sfx|vfx|auto>', folder: '<folder path>', brief: '<one line: what it is>' },
    folder: { op: 'folder', path: '<folder/path>' },
    compile: { op: 'compile', asset: '<asset name>', source: '<the full design document>', note: '<why this revision>' },
    animate: { op: 'animate', asset: '<asset name>', clips: '<clip definitions with events and fx>' },
    sequence: { op: 'sequence', asset: '<asset name>', combos: '<named sequences chaining the rig\'s own clips>' },
    slotmap: { op: 'slotmap', assets: ['<asset name>'], bind: { '<#hex>': '<texture name>' } },
    texture_intent: { op: 'texture_intent', asset: '<texture name>', target: '<block|model|prop|any>' },
    resize: { op: 'resize', assets: ['<asset name>'], factor: '<e.g. 1.25>', note: '<why>' },
    rename: { op: 'rename', map: { '<old name>': '<new name>' } },
    move: { op: 'move', assets: ['<asset name>'], folder: '<folder path>' },
    move_folder: { op: 'move_folder', from: '<folder path>', to: '<folder path>' },
    copy: { op: 'copy', assets: ['<asset name>'], folder: '<folder path>', suffix: '<_2>' },
    track: { op: 'track', asset: '<asset name>', track: '<new track>' },
    blockshape: { op: 'blockshape', assets: ['<asset name>'], on: '<true|false>' },
    customize: { op: 'customize', target: '<folder or asset names>', customize: '<the strata.customize.v1 JSON sections>', why: '<one line>' },
    scope: { op: 'scope', level: '<global|project|folder>', path: '<folder>', key: '<slot_bindings|blockshape|target_size|style|anim_lock|export_formats|model_geometry>', value: '<the value>' },
    anim_lock: { op: 'anim_lock', level: '<global|project|folder>', path: '<folder>', clips: '<clip name + description, one each>' },
    style_lock: { op: 'style_lock', level: '<global|project|folder>', path: '<folder>', text: '<the locked colours and rules>' },
    settings: { op: 'settings', set: { '<setting name>': '<value>' } },
    scene: { op: 'scene', name: '<scene name>', items: [{ asset: '<asset name>', pos: '<x,y,z>', rotY: '<degrees>', scale: '<factor>', role: '<role name>' }] },
    world: { op: 'world', world: '<world name>', ops: '<place, fill, erase, paint, clear, asset, unasset operations>', size: '<x,y,z>' },
    find: { op: 'find', assets: ['<asset name>'], detail: '<one line for the report>' },
    query: { op: 'query', what: '<assets|tree|catalog|unfiled|textures>', search: '<text>', limit: 50 },
    inspect: { op: 'inspect', assets: ['<asset name>'], source: false },
    validate: { op: 'validate', folder: '<folder path>', limit: 50 },
    errors: { op: 'errors', limit: 60 },
    lint: { op: 'lint', json: '<the boxmodel JSON document>' },
    selfcheck: { op: 'selfcheck', asset: '<asset name>', eyes: true },
    coverage: { op: 'coverage', folder: '<folder path>' },
    audit: { op: 'audit', folder: '<folder path>', depth: 0 },
    snapshot: { op: 'snapshot', assets: ['<asset name>'], angles: ['front', 'side', 'back', 'iso'] },
    size: { op: 'size', assets: ['<asset name>'], metres: true },
    context: { op: 'context', goal: '<the task in one line>', stage: '<entry|task|asset>', folder: '<folder path>' },
    'world.validate': { op: 'world.validate', world: '<world name>' },
    revisions: { op: 'revisions', asset: '<asset name>' },
    report: { op: 'report', round: '<round number, blank = latest>' },
    export: { op: 'export', assets: ['<asset name>'], formats: ['glb', 'json'], scope: 'head', layout: '{track}/{folder}/{asset}/{asset}_v{rev}.{ext}', root: 'exports/engine_handoff' },
    stage: { op: 'stage', name: '<page name>', note: '<one line for the operator>' },
    note: { op: 'note', text: '<a line of context on the page>' },
    open: { op: 'open', assets: ['<asset name>'] },
    ask_human: { op: 'ask_human', title: '<the question>', message: '<why you are stopping>', expect: '<what the answer looks like>' },
    relay: { op: 'relay', title: '<the turn>', prompt: '<the prompt to copy to your AI>' },
    prompt: { op: 'prompt', asset: '<asset name>', instruction: '<what to change>', mode: '<edit|new_take|fix>' },
    role: { op: 'role', role: '<artist|coder|texture|worldbuilder|automation>', brief: '<what this chat is for>' },
    restyle: { op: 'restyle', assets: ['<asset name>'], styleLock: '<the lock>', direction: '<the restyle direction>' },
    fixbatch: { op: 'fixbatch', folder: '<folder path>', includeSource: true },
    cleanup: { op: 'cleanup', what: '<emptyFolders|failed>' },
    delete: { op: 'delete', assets: ['<asset name>'], note: '<exactly what went>' },
  };

  function opExampleStep(op, fields) {
    const curated = RUNBOOK_OP_EXAMPLES[op];
    if (curated) return JSON.stringify(curated);
    // No curated example (a brand-new op the server grew): build one
    // from the op's own fields - op first, one placeholder per field.
    const step = { op: String(op || 'op') };
    String(fields || '').split(',').forEach(f => {
      const key = f.replace(/\(.*?\)/g, '').replace(/[?*]/g, '').trim()
        .split(/[\s:]+/)[0];
      if (key && !(key in step) && !['op', 'json'].includes(key)) step[key] = '<' + key + '>';
    });
    return JSON.stringify(step);
  }

  async function opCopyExample(op, fields) {
    try {
      await copyTextRobust(opExampleStep(op, fields));
      toast('STEP COPIED',
        `A {"op":"${op}"} example step - paste it in a plan's steps[], fill the <placeholders>.`, 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  /* Attribute-safe escaping: the studio's escapeHtml covers & < > but
   * leaves double quotes alone (they only matter inside double-quoted
   * attributes). Anything interpolated into title="..." or
   * data-*="..." goes through here too - the example steps carry
   * JSON, i.e. quotes, and a raw quote would close the attribute. */
  function escapeAttr(s) {
    return escapeHtml(s).replace(/"/g, '&quot;');
  }

  /* ------------------------------------------------------------------ *
   * THE CATALOGUE CARD. GET /api/runbook/ops is the live source; the
   * local registry above is the fallback when the endpoint predates
   * this build. Server categories are re-ordered into the canonical
   * six so both paths render the same shape; unknown extras follow.
   * ------------------------------------------------------------------ */
  let _opsCatalogueCache = null;
  const _opsKnownFields = {};           // op -> fields, from whichever
                                       // catalogue actually rendered

  function cleanOpRow(o) {
    if (typeof o === 'string') return { op: o, fields: '', does: '' };
    return { op: String((o && o.op) || ''), fields: String((o && o.fields) || ''),
             does: String((o && o.does) || '') };
  }

  function normalizeOpCategories(cats) {
    const known = {};
    const extra = [];
    (cats || []).forEach(c => {
      if (!c || !Array.isArray(c.ops) || !c.ops.length) return;
      if (RUNBOOK_CATEGORY_ORDER.indexOf(c.name) >= 0) {
        known[c.name] = (known[c.name] || []).concat(c.ops.map(cleanOpRow));
      } else extra.push({ name: String(c.name || '?'), ops: c.ops.map(cleanOpRow) });
    });
    return RUNBOOK_CATEGORY_ORDER.filter(n => known[n])
      .map(n => ({ name: n, ops: known[n] })).concat(extra);
  }

  async function fetchOpsCatalogue() {
    if (_opsCatalogueCache) return _opsCatalogueCache;
    try {
      const r = await apiCall('/api/runbook/ops', { method: 'GET' }, true);
      if (r && Array.isArray(r.categories) && r.categories.length) {
        _opsCatalogueCache = {
          categories: normalizeOpCategories(r.categories),
          budgetRevision: String(r.budgetRevision || ''),
          source: 'server',
        };
        return _opsCatalogueCache;
      }
    } catch { /* 404 or offline: the local registry below answers */ }
    _opsCatalogueCache = { categories: RUNBOOK_OPS_FALLBACK,
                           budgetRevision: '', source: 'local' };
    return _opsCatalogueCache;
  }

  function opRowHtml(o) {
    const ex = opExampleStep(o.op, o.fields);
    return `
      <div class="group flex items-start gap-1.5 px-2 py-1.5 rounded-lg bg-black/25 border border-white/[0.05] hover:border-white/[0.14] min-w-0">
        <span class="px-1.5 py-0.5 rounded font-mono text-[8.5px] font-bold text-amber-200 bg-amber-400/10 border border-amber-400/25 shrink-0">${escapeHtml(o.op)}</span>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[9px] text-zinc-300 leading-snug break-words">${escapeHtml(o.does || o.op)}</div>
          ${o.fields ? `<div class="font-mono text-[7.5px] text-zinc-600 leading-snug break-words">fields: ${escapeHtml(o.fields)}</div>` : ''}
        </div>
        <button data-ops-copy="${escapeHtml(o.op)}" title="Copy a ready-to-paste step example: ${escapeAttr(ex)}"
          class="px-1.5 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[7.5px] font-bold text-zinc-300 hover:text-white tactile-btn shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">COPY</button>
      </div>`;
  }

  async function renderAutomateOpsCatalogue() {
    const body = document.getElementById('automate-ops-body');
    const chip = document.getElementById('automate-ops-budget');
    if (!body) return;
    body.innerHTML = '<div class="font-mono text-[9px] text-zinc-500">reading the action catalogue…</div>';
    const cat = await fetchOpsCatalogue();
    if (chip) {
      chip.textContent = cat.budgetRevision
        ? `shape budget rev ${cat.budgetRevision}` : 'LOCAL CATALOGUE';
      chip.title = cat.budgetRevision
        ? `the shape budget this build\'s prompts and documents follow (revision ${cat.budgetRevision})`
        : 'the server build predates /api/runbook/ops - this is the local registry, same wording';
    }
    body.innerHTML = cat.categories.map((c, i) => `
      <details class="rounded-xl border ${i === 0 ? 'border-white/[0.12] bg-white/[0.03]' : 'border-white/[0.06] bg-white/[0.02]'} overflow-hidden" data-ops-cat="${escapeHtml(c.name)}" ${i === 0 ? 'open' : ''}>
        <summary class="flex items-center gap-1.5 px-2.5 py-1.5 cursor-pointer select-none hover:bg-white/[0.04]">
          <span class="material-symbols-outlined text-[13px] ${i === 0 ? 'text-amber-300' : 'text-zinc-500'} shrink-0">chevron_right</span>
          <span class="font-mono text-[9.5px] font-bold text-zinc-200 tracking-wide">${escapeHtml(c.name)}</span>
          <span class="flex-1"></span>
          <span class="font-mono text-[8px] px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.08] text-zinc-400 shrink-0">${c.ops.length} op(s)</span>
        </summary>
        <div class="px-1.5 pb-1.5 flex flex-col gap-0.5">
          ${c.ops.map(opRowHtml).join('')}
        </div>
      </details>`).join('')
      + `<div class="font-mono text-[8px] text-zinc-600 leading-snug px-1">hover a row - COPY hands you a ready-to-paste step for that op with &lt;placeholders&gt; to fill.</div>`;
    // The rendered catalogue is what a COPY example is built from -
    // the live server's fields when it answered, the local registry's
    // otherwise. Unknown ops still get a bare {"op":...} line.
    Object.keys(_opsKnownFields).forEach(k => delete _opsKnownFields[k]);
    cat.categories.forEach(c => c.ops.forEach(o => { _opsKnownFields[o.op] = o.fields; }));
  }

  /* ------------------------------------------------------------------ *
   * THE TOTALS STRIP - "the clear total and all the stuff that is
   * done by the automation": sessions (active vs completed), rounds,
   * steps ran, steps failed, ASSETS TOUCHED, and the by-category
   * chips. Two reads: the sessions list + the automation history.
   * Entries without steps[].changes[].name (older rounds) simply do
   * not count toward ASSETS TOUCHED - they are skipped, never fatal.
   * ------------------------------------------------------------------ */
  function automTotalsCell(value, label, sub, tone) {
    return `
      <div class="px-2 py-1.5 rounded-xl bg-black/25 border border-white/[0.06] min-w-0">
        <div class="font-mono text-[15px] font-bold ${tone || 'text-white'} leading-none tabular-nums">${escapeHtml(value)}</div>
        <div class="font-mono text-[7.5px] text-zinc-500 uppercase tracking-wider mt-1 leading-none">${escapeHtml(label)}</div>
        ${sub ? `<div class="font-mono text-[7.5px] text-zinc-600 mt-0.5 leading-none truncate">${escapeHtml(sub)}</div>` : ''}
      </div>`;
  }

  async function renderAutomateTotals() {
    const body = document.getElementById('automate-totals-body');
    if (!body) return;
    body.innerHTML = '<div class="font-mono text-[9px] text-zinc-500">reading the tally…</div>';
    const [sess, hist] = await Promise.all([
      apiCall('/api/sessions', { method: 'POST',
        body: JSON.stringify({ action: 'list' }) }, true).catch(() => null),
      apiCall('/api/automation/history', { method: 'POST',
        body: JSON.stringify({ action: 'list', limit: 120 }) }, true).catch(() => null),
    ]);
    const sessions = (sess && sess.sessions) || [];
    const entries = (hist && hist.entries) || [];
    if (!sessions.length && !entries.length) {
      body.innerHTML = '<div class="font-mono text-[9px] text-zinc-500">Nothing automated yet, and no sessions. RUN A PLAN starts both tallies.</div>';
      return;
    }
    let rounds = 0, active = 0, complete = 0;
    sessions.forEach(s => {
      rounds += Number(s.rounds) || 0;
      if (s.status === 'completed') complete += 1;
      else if (s.status !== 'archived') active += 1;
    });
    let stepsRan = 0, stepsFailed = 0, assetsTouched = 0;
    const byCat = {};
    entries.forEach(e => {
      (e.steps || []).forEach(s => {
        if (s.ok === true) stepsRan += 1;
        else if (s.ok === false) stepsFailed += 1;
        const cat = opCategoryOf(s.op);
        if (cat) byCat[cat] = (byCat[cat] || 0) + 1;
      });
      // ASSETS TOUCHED: the distinct names one round's steps changed,
      // summed over rounds. Rounds whose steps carry no changes[]
      // (older servers, read-only rounds) count zero - never an error.
      const names = new Set();
      (e.steps || []).forEach(s => (s.changes || []).forEach(c => {
        if (c && c.name) names.add(String(c.name));
      }));
      assetsTouched += names.size;
    });
    const catChips = RUNBOOK_CATEGORY_ORDER.map(n => {
      const cnt = byCat[n] || 0;
      const chipCls = cnt
        ? 'bg-white/[0.07] text-zinc-200 border-white/[0.12]'
        : 'bg-white/[0.02] text-zinc-600 border-white/[0.05]';
      return `<span class="${chipCls} px-1.5 py-0.5 rounded-full font-mono text-[7.5px] font-bold border whitespace-nowrap shrink-0"
        title="${cnt} step(s) of this category ran">${n.toLowerCase()} ${cnt}</span>`;
    }).join('');
    body.innerHTML = `
      <div class="grid grid-cols-5 gap-1.5">
        ${automTotalsCell(String(sessions.length), 'sessions',
          sessions.length ? `${active} active · ${complete} done` : 'none yet', 'text-emerald-300')}
        ${automTotalsCell(String(rounds), 'rounds',
          sessions.length ? `in ${sessions.length} session(s)` : '—', 'text-emerald-300')}
        ${automTotalsCell(String(stepsRan), 'steps ran',
          entries.length ? `${entries.length} automation(s)` : '—', 'text-white')}
        ${automTotalsCell(String(stepsFailed), 'failed',
          stepsFailed ? 'see the errors' : 'clean', stepsFailed ? 'text-red-300' : 'text-zinc-400')}
        ${automTotalsCell(String(assetsTouched), 'assets touched',
          'distinct names per round', 'text-amber-200')}
      </div>
      <div class="flex items-center gap-1 flex-wrap">
        <span class="font-mono text-[7.5px] text-zinc-600 uppercase tracking-wider shrink-0">by category</span>
        ${catChips}
      </div>`;
  }

  /* ------------------------------------------------------------------ *
   * THE EXPORTS & DOWNLOADS CARD. The mirror comes from the same door
   * the settings page reads (GET /api/paths); the recent files from
   * POST /api/export/recent (hidden when that endpoint 404s); the
   * quick launcher writes through POST /api/export/layout (contract
   * §5) and says "predates" instead of erroring when it is missing.
   * ------------------------------------------------------------------ */
  const AUTO_EXPORT_FORMATS_ALL = ['glb', 'obj', 'json', 'report'];
  let _autoExportFormats = ['glb', 'json'];
  let _exportsLayoutCapable = null;      // unknown until the first click
  let _lastExportRoot = '';

  function automateExportSelectionIds() {
    const projects = (typeof state !== 'undefined' && state.projects) || {};
    const sel = ((typeof state !== 'undefined' && state.selection) || [])
      .filter(id => projects[id]);
    if (sel.length) return sel.slice(0, 200);
    // Nothing selected: the open asset is the crosshair.
    const act = (typeof state !== 'undefined' && state.activeProjectId) || '';
    return act && projects[act] ? [act] : [];
  }

  function paintAutomateExportChips() {
    const host = document.getElementById('automate-export-chips');
    if (!host) return;
    host.innerHTML = AUTO_EXPORT_FORMATS_ALL.map(f => {
      const on = _autoExportFormats.includes(f);
      return `<button data-exports-fmt="${f}" class="px-2 py-0.5 rounded-full font-mono text-[8px] font-bold border tactile-btn shrink-0 ${
        on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-400 border-white/[0.1] hover:bg-white/[0.12]'}"
        title="${on ? 'ON - click to drop' : 'OFF - click to add'} ${f} ${on ? 'from' : 'to'} this export">${f}</button>`;
    }).join('');
  }

  function automateExportsMirrorHtml(m) {
    const on = m.dir && m.enabled !== false;
    const stateTxt = !m.dir ? 'not set'
      : (on ? (m.writable ? 'mirror ON - writable' : 'mirror ON - NOT writable')
            : (m.writable ? 'mirror off - writable' : 'mirror off - NOT writable'));
    const tone = !m.dir || !m.writable ? 'text-zinc-500' : 'text-emerald-300';
    return `
      <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
        <span class="material-symbols-outlined text-[13px] text-sky-300 shrink-0">fork_right</span>
        <span class="font-mono text-[9px] font-bold text-sky-200 uppercase tracking-wide shrink-0">The mirror</span>
        <span class="flex-1"></span>
        <span class="font-mono text-[8px] ${tone} shrink-0">${escapeHtml(stateTxt)}</span>
      </div>
      <div class="font-mono text-[8.5px] text-zinc-400 break-all leading-snug">${escapeHtml(m.dir || 'workspace exports/ - every export lands here too')}</div>`;
  }

  function automateExportsRecentHtml(files) {
    if (!files) return '';      // the endpoint 404s: this part stays hidden
    if (!files.length) {
      return `<div class="font-mono text-[8.5px] text-zinc-600">no export files yet - the first one lands here</div>`;
    }
    return `
      <div class="flex items-center gap-1.5">
        <span class="material-symbols-outlined text-[13px] text-amber-300 shrink-0">schedule</span>
        <span class="font-mono text-[9px] font-bold text-amber-200 uppercase tracking-wide">Recent exports</span>
        <span class="flex-1"></span>
        <span class="font-mono text-[8px] text-zinc-600 shrink-0">${files.length} file(s)</span>
      </div>
      <div class="flex flex-col gap-0.5 max-h-32 overflow-y-auto pr-0.5">
        ${files.map(f => `
          <div class="flex items-center gap-1.5 min-w-0 cursor-pointer hover:bg-white/[0.04] rounded-lg" data-exports-copy-path="${escapeAttr(f.path)}" title="click to copy the file path">
            <span class="font-mono text-[8px] text-zinc-600 shrink-0">${escapeHtml(String(f.at || '').slice(5, 16))}</span>
            <span class="font-mono text-[8.5px] text-zinc-300 truncate flex-1">${escapeHtml(f.path)}</span>
            <span class="font-mono text-[8px] text-zinc-500 shrink-0">${prettyBytes(f.bytes || 0)}</span>
          </div>`).join('')}
      </div>`;
  }

  function automateExportsLauncherHtml() {
    if (_exportsLayoutCapable === false) {
      return `<div class="font-mono text-[8.5px] text-zinc-600 leading-snug">this build's server predates the exports card - the quick export door (POST /api/export/layout) is not on it; the dock's EXPORT menu still writes every format.</div>`;
    }
    const n = automateExportSelectionIds().length;
    return `
      <div class="flex items-center gap-1.5 flex-wrap">
        <span class="font-mono text-[9px] font-bold text-amber-200 uppercase tracking-wide shrink-0">Export the selection</span>
        <span class="flex-1"></span>
        <span class="font-mono text-[8px] text-zinc-600 shrink-0">${n} asset(s) in the crosshair</span>
      </div>
      <div class="flex items-center gap-1.5 flex-wrap">
        <div id="automate-export-chips" class="flex items-center gap-1 flex-wrap min-w-0"></div>
        <button data-exports-run="1" class="px-2.5 py-1 rounded-full bg-amber-400/90 hover:bg-amber-300 font-mono text-[9px] font-bold text-zinc-950 tactile-btn shrink-0"
          title="Write the selected assets through the export layout door - real files, real bytes, the manifest with them">
          <span class="material-symbols-outlined text-[12px] align-middle">download</span> EXPORT</button>
      </div>`;
  }

  function automateExportsResultHtml(r) {
    const files = r.files || [];
    const rows = files.map(f => `
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="material-symbols-outlined text-[12px] text-emerald-300 shrink-0">task_alt</span>
        <span class="font-mono text-[8.5px] text-zinc-200 truncate flex-1" title="${escapeAttr(f.path)}">${escapeHtml(f.path)}</span>
        <span class="font-mono text-[8px] text-zinc-500 shrink-0">${prettyBytes(f.bytes || 0)}</span>
      </div>`).join('');
    const skipped = (r.skipped || []).map(s => `
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="material-symbols-outlined text-[12px] text-amber-300 shrink-0">warning</span>
        <span class="font-mono text-[8.5px] text-zinc-400 truncate flex-1">${escapeHtml(((s.asset || '') + ' ' + (s.rev || '') + ': ' + (s.msg || 'skipped')).trim())}</span>
      </div>`).join('');
    return `
      <div class="flex items-center gap-1.5 flex-wrap">
        <span class="font-mono text-[9px] font-bold text-emerald-200 uppercase tracking-wide">Wrote ${files.length} file(s)</span>
        <span class="flex-1"></span>
        <button data-exports-copy-root="1" class="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[8px] font-semibold text-zinc-300 tactile-btn shrink-0" title="Copy the export root path">COPY ROOT</button>
      </div>
      <div class="flex flex-col gap-0.5">${rows}${skipped}</div>
      <div class="font-mono text-[8px] text-zinc-600 break-all">${escapeHtml(r.root || '')}</div>`;
  }

  async function renderAutomateExportsCard() {
    const body = document.getElementById('automate-exports-body');
    if (!body) return;
    body.innerHTML = '<div class="font-mono text-[9px] text-zinc-500">reading the export doors…</div>';
    const [paths, recent] = await Promise.all([
      apiCall('/api/paths', { method: 'GET' }, true).catch(() => null),
      apiCall('/api/export/recent', { method: 'POST',
        body: JSON.stringify({ limit: 12 }) }, true)
        .then(r => (r && Array.isArray(r.files)) ? r.files : null)
        .catch(() => null),
    ]);
    if (!paths && !recent) {
      body.innerHTML = '<div class="font-mono text-[8.5px] text-zinc-600 leading-snug">the exports card needs the studio server - start studio_server.py and reopen AUTOMATE.</div>';
      return;
    }
    const m = (paths && paths.exportMirror) || {};
    body.innerHTML = `
      ${automateExportsMirrorHtml(m)}
      <div class="flex flex-col gap-1">${automateExportsRecentHtml(recent)}</div>
      <div id="automate-exports-launcher" class="flex flex-col gap-1.5 pt-1 border-t border-white/[0.06]">
        ${automateExportsLauncherHtml()}
      </div>
      <div id="automate-exports-result" class="flex flex-col gap-0.5"></div>`;
    paintAutomateExportChips();
  }

  async function automateRunExportSelection() {
    const out = document.getElementById('automate-exports-result');
    if (!out) return;
    const ids = automateExportSelectionIds();
    if (!ids.length) {
      toast('NOTHING TO EXPORT',
        'Select assets in the library first - or open one; the launcher exports the crosshair.', 'warn');
      return;
    }
    out.innerHTML = '<div class="font-mono text-[8.5px] text-zinc-500">writing the files…</div>';
    try {
      const r = await apiCall('/api/export/layout', { method: 'POST',
        body: JSON.stringify({ ids, formats: _autoExportFormats.slice(), scope: 'head' }) }, true);
      _exportsLayoutCapable = true;
      _lastExportRoot = r.root || '';
      out.innerHTML = automateExportsResultHtml(r);
      toast('EXPORT DONE',
        `${(r.files || []).length} file(s) at ${r.root || 'the export root'}`, 'ok');
    } catch (err) {
      const msg = String(err.message || err);
      if (/404|predates|not\s+found|no\s+such/i.test(msg)) {
        // A 404 is not a failure - it is an old server. One honest line
        // replaces the error; the note stays until the server upgrades.
        _exportsLayoutCapable = false;
        const launcher = document.getElementById('automate-exports-launcher');
        if (launcher) launcher.innerHTML = automateExportsLauncherHtml();
        out.innerHTML = '';
      } else {
        out.innerHTML = `<div class="font-mono text-[8.5px] text-red-300">${escapeHtml(msg)}</div>`;
        toast('EXPORT FAILED', msg, 'err');
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * VIEW STEPS - one history round, every step row, in a modal with a
   * COPY-ALL. POST /api/automation/history {"action":"get","id"} is
   * the full record (contract §4); when the server predates it (or the
   * round dropped out of the window) the cached list entry answers -
   * the same steps the panel already showed, never an error dialog.
   * ------------------------------------------------------------------ */
  const _automationEntryCache = new Map();

  function automationCacheEntry(e) {
    if (e && e.id !== undefined && e.id !== null) {
      _automationEntryCache.set(String(e.id), e);
      if (_automationEntryCache.size > 400) {
        _automationEntryCache.delete(_automationEntryCache.keys().next().value);
      }
    }
  }

  function automationStepsAsText(steps) {
    return (steps || []).map((s, i) => {
      const mark = s.ok === false ? 'FAIL' : s.ok === true ? 'OK  ' : '-   ';
      const bits = [String(i + 1).padStart(2, '0') + '. ' + mark + ' ' + (s.title || s.op || '')];
      if (s.ms !== undefined && s.ms !== null) bits.push(s.ms + 'ms');
      if (s.target) bits.push('-> ' + s.target);
      let line = bits.join(' ');
      if (s.detail) line += '\n      ' + s.detail;
      const chg = (s.changes || []).map(c => c && c.name).filter(Boolean);
      if (chg.length) line += '\n      changed: ' + chg.join(', ');
      return line;
    }).join('\n');
  }

  async function automationViewSteps(id) {
    const key = String(id);
    const num = Number(key);
    let entry = null;
    let source = 'the full round record';
    try {
      const r = await apiCall('/api/automation/history', { method: 'POST',
        body: JSON.stringify({ action: 'get', id: Number.isFinite(num) ? num : key }) }, true);
      if (r && r.entry && Array.isArray(r.entry.steps)) {
        entry = r.entry;
        automationCacheEntry(entry);
      } else if (r && Array.isArray(r.entries)) {
        // An old server answers the list, not the entry: keep today's
        // behavior - the steps the list payload already carries.
        entry = _automationEntryCache.get(key) || null;
        source = 'the steps the history list carries';
      }
    } catch { entry = _automationEntryCache.get(key) || null; source = 'the steps the history list carries'; }
    if (!entry) { entry = _automationEntryCache.get(key) || null; source = 'the steps the history list carries'; }
    if (!entry) {
      toast('NO STEPS ON FILE', 'That round is out of the history window - the full record needs this build\'s server.', 'warn');
      return;
    }
    const steps = entry.steps || [];
    const summary = entry.summary || entry.kind || 'automation round';
    const text = automationStepsAsText(steps);
    askInfo({
      icon: 'list_alt',
      title: `VIEW STEPS - ${summary.slice(0, 70)}`,
      body: `<pre class="recessed-well rounded-xl px-3 py-2 font-mono text-[9.5px] leading-relaxed text-zinc-300 max-h-[50vh] overflow-y-auto whitespace-pre-wrap">${escapeHtml(text || '(no step rows kept for this round)')}</pre>`
        + `<div class="font-mono text-[8.5px] text-zinc-500 mt-1">${steps.length} step(s) · from ${escapeHtml(source)}</div>`,
      ok: 'CLOSE',
      actions: [{ label: 'COPY ALL STEPS', icon: 'content_copy',
        title: 'Every step row as JSON - paste it to your AI',
        run: async () => {
          try {
            // (2026.12.23-9) the big-copy door, compactible - a whole
            // round's step rows over the cap ship as a digest.
            const res = await copyBigTextForAi('automation-steps',
              JSON.stringify(steps, null, 2), {
                what: 'the round\'s step rows',
                note: 'Paste it to your AI - over the cap it ships as a digest.',
                compactible: true,
              });
            if (!res.split) toast('STEPS COPIED', 'The whole round as step JSON - the report your AI reads back.', 'ok');
          } catch (err) { toast('COPY FAILED', err.message, 'err'); }
        } }],
    });
  }

  /* ------------------------------------------------------------------ *
   * Wiring. Every interactive row in the three cards is DELEGATED to
   * its card container, so the renderers can repaint innerHTML freely
   * and the hosts are wired exactly once. The containers are part of
   * 51-automate-panel.js's static markup - they exist before this
   * file parses (the panel builds itself at load time).
   * ------------------------------------------------------------------ */
  (function wireAutomateOverview() {
    const ops = document.getElementById('automate-ops-card');
    if (ops) ops.addEventListener('click', ev => {
      const btn = ev.target.closest('[data-ops-copy]');
      if (!btn) return;
      const op = btn.dataset.opsCopy;
      opCopyExample(op, _opsKnownFields[op] || '');
    });
    const ex = document.getElementById('automate-exports-card');
    if (ex) ex.addEventListener('click', ev => {
      const run = ev.target.closest('[data-exports-run]');
      if (run) { automateRunExportSelection(); return; }
      const fmt = ev.target.closest('[data-exports-fmt]');
      if (fmt) {
        const f = fmt.dataset.exportsFmt;
        const i = _autoExportFormats.indexOf(f);
        if (i >= 0) _autoExportFormats.splice(i, 1);
        else _autoExportFormats.push(f);
        paintAutomateExportChips();
        return;
      }
      const path = ev.target.closest('[data-exports-copy-path]');
      if (path) {
        copyTextRobust(path.dataset.exportsCopyPath)
          .then(() => toast('PATH COPIED', path.dataset.exportsCopyPath, 'ok'))
          .catch(err => toast('COPY FAILED', err.message, 'err'));
        return;
      }
      const root = ev.target.closest('[data-exports-copy-root]');
      if (root) {
        copyTextRobust(_lastExportRoot)
          .then(() => toast('ROOT COPIED', _lastExportRoot, 'ok'))
          .catch(err => toast('COPY FAILED', err.message, 'err'));
      }
    });
    // The WHAT HAS RUN rows: one click opens the round's full steps.
    const rows = document.getElementById('auto-hist-rows');
    if (rows) rows.addEventListener('click', ev => {
      const row = ev.target.closest('[data-autoview]');
      if (row) automationViewSteps(row.dataset.autoview);
    });
  })();
