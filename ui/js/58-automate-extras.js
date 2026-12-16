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
        rows.innerHTML = (r.entries || []).slice(0, 5).map(e => {
          const tone = e.progress >= 100 ? 'bg-emerald-400/70'
            : e.progress > 0 ? 'bg-amber-300/80' : 'bg-red-400/70';
          return `<div class="flex items-center gap-1.5 min-w-0">
            <span class="font-mono text-[8.5px] text-zinc-600 shrink-0">${escapeHtml((e.at || '').slice(5, 16))}</span>
            <span class="h-1 flex-1 rounded-full bg-white/[0.07] overflow-hidden min-w-0">
              <span class="block h-full ${tone}" style="width:${Math.max(3, e.progress)}%"></span>
            </span>
            <span class="font-mono text-[8.5px] text-zinc-400 shrink-0">${e.stepDone}/${e.stepCount}</span>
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
        await copyTextRobust(JSON.stringify(r, null, 2));
        toast('HISTORY COPIED', 'Paste it to your AI; it sees every automation and its outcome.', 'ok');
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
