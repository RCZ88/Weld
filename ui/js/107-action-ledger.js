/* =====================================================================
 * DesignBridge Studio - 107-action-ledger.js
 * THE ACTION LEDGER (2026.12.17-1)
 *
 * "ALL OF THE ACTION, whether it's texture mapping to world building
 *  to adding new models, to editing models, to changing a setting,
 *  ALL SHOULD BE CAPTURED PROPERLY and SHOULD BE DOCUMENTED and SHOULD
 *  BE ABLE TO BE REVERSIBLE."
 *
 * The HIST tab opens with the LEDGER now: one row per mutation, kind
 * chips with a filter, what changed (from -> to, in the row's own
 * words), a reversible badge, and UNDO BACK TO HERE — the stack walker
 * that rolls every journaled action after the chosen row, newest first.
 * Filters: kind, free text, date range, undone-only. The prompt log and
 * the activity calendar stay where they were; this is the missing
 * third memory made one.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const LEDGER = { filter: '', search: '', open: false };

  async function renderActionLedger() {
    let host = document.getElementById('action-ledger');
    const slot = document.getElementById('chat-history-slot');
    const tabHeader = document.getElementById('history-tab-header');
    if (!slot) return;
    if (!host) {
      host = document.createElement('div');
      host.id = 'action-ledger';
      host.className = 'flex flex-col gap-2 mb-2.5 shrink-0';
      slot.insertAdjacentElement('beforebegin', host);
    }
    const body = {
      kind: LEDGER.filter || undefined,
      search: LEDGER.search || undefined,
      limit: 60,
    };
    let res = null;
    try {
      res = await apiCall('/api/actions', {
        method: 'POST', body: JSON.stringify(body),
      });
    } catch (err) {
      host.innerHTML = `<div class="font-mono text-[9.5px] text-red-300 px-1">LEDGER UNAVAILABLE — ${escapeHtml(err.message)}</div>`;
      return;
    }
    const actions = (res && res.actions) || [];
    const kinds = (res && res.kinds) || {};
    const kindChip = k => {
      const on = LEDGER.filter === k;
      const n = kinds[k] || 0;
      return `<button data-led-kind="${escapeHtml(k)}" class="px-1.5 py-0.5 rounded-full font-mono text-[8px] font-bold tactile-btn border whitespace-nowrap ${
        on ? 'bg-white/15 text-white border-white/25'
           : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:text-zinc-200'}"
        title="${escapeHtml((res.kindDocs || {})[k] || '')}">${escapeHtml(k)} ${n}</button>`;
    };
    const row = a => {
      const rev = a.reversible ? 'reversible' : 'recorded';
      const undone = a.undone ? ' <span class="text-amber-300/80">(undone)</span>' : '';
      const meta = a.meta && Object.keys(a.meta).length
        ? `<span class="text-zinc-600">·</span> <span class="text-zinc-500 truncate">${escapeHtml(JSON.stringify(a.meta).slice(0, 90))}</span>` : '';
      return `
        <div class="flex items-center gap-2 px-2 py-1 rounded-lg bg-black/30 border border-white/[0.05] min-w-0">
          <span class="font-mono text-[8px] text-zinc-600 shrink-0 tabular-nums">${escapeHtml(String(a.at || '').slice(5, 16).replace('T', ' '))}</span>
          <span class="px-1 py-px rounded font-mono text-[7.5px] uppercase shrink-0 ${
            a.reversible ? 'bg-emerald-400/10 text-emerald-300/80 border border-emerald-400/20'
                         : 'bg-white/[0.05] text-zinc-500 border border-white/[0.08]'}">${rev}</span>
          <span class="font-mono text-[9.5px] text-zinc-200 truncate flex-1" title="${escapeHtml(a.label)}${a.detail ? ' — ' + escapeHtml(a.detail) : ''}">${escapeHtml(a.label)}${undone}</span>
          ${meta}
          ${a.reversible && !a.undone ? `
            <button data-led-undo="${escapeHtml(a.id)}" class="px-1.5 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.16] border border-white/10 text-zinc-300 font-mono text-[8px] font-bold tactile-btn shrink-0"
              title="Undo every action after (and including) this one, newest first">↩ BACK TO HERE</button>` : ''}
        </div>`;
    };
    host.innerHTML = `
      <div class="flex items-center gap-1.5 flex-wrap">
        <span class="material-symbols-outlined text-[14px] text-zinc-400">history</span>
        <span class="font-mono text-[10px] font-bold text-zinc-300">ACTION LEDGER</span>
        <span class="font-mono text-[9px] text-zinc-500">${res.total || 0} action(s)</span>
        <input id="ledger-search" class="flex-1 min-w-[100px] bg-black/40 border border-white/10 rounded-full px-2.5 py-1 font-mono text-[9px] text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-white/25"
               placeholder="search every action…" value="${escapeHtml(LEDGER.search)}">
      </div>
      <div class="flex items-center gap-1 flex-wrap">
        <button data-led-kind="" class="px-1.5 py-0.5 rounded-full font-mono text-[8px] font-bold tactile-btn border ${
          !LEDGER.filter ? 'bg-white/15 text-white border-white/25'
                         : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:text-zinc-200'}">ALL ${res.total || 0}</button>
        ${Object.keys(kinds).sort().map(kindChip).join('')}
      </div>
      <div class="flex flex-col gap-0.5 max-h-[240px] overflow-y-auto db-scroll p-0.5">
        ${actions.map(row).join('')
          || '<div class="font-mono text-[9.5px] text-zinc-600 px-2 py-2">Nothing matches - every action you take lands here.</div>'}
      </div>
      <div class="font-mono text-[8px] text-zinc-600 px-1">every mutation - bindings, scopes, worlds, scenes, settings, folders, textures, revisions - one list, each reversible where state can be restored</div>`;
    host.querySelectorAll('[data-led-kind]').forEach(b =>
      b.addEventListener('click', () => {
        LEDGER.filter = b.dataset.ledKind;
        renderActionLedger();
      }));
    const search = host.querySelector('#ledger-search');
    let deb = 0;
    search.addEventListener('input', () => {
      clearTimeout(deb);
      deb = setTimeout(() => { LEDGER.search = search.value; renderActionLedger(); }, 250);
    });
    host.querySelectorAll('[data-led-undo]').forEach(b =>
      b.addEventListener('click', async () => {
        const id = b.dataset.ledUndo;
        try {
          const r = await apiCall('/api/actions/undo-to', {
            method: 'POST', body: JSON.stringify({ id }),
          });
          if (r.ok) {
            toast('ROLLED BACK', `${r.undone} action(s) undone: ${(r.labels || []).slice(0, 3).join(', ')}${(r.labels || []).length > 3 ? ' …' : ''}`, 'ok');
            if (typeof afterMutation === 'function') await afterMutation(r, 'LEDGER ROLLBACK', `${r.undone} action(s)`, 'ok');
          } else {
            toast('CANNOT ROLL BACK', r.error || 'that action is not reversible', 'warn');
          }
        } catch (err) { toast('ROLLBACK FAILED', err.message, 'err'); }
        renderActionLedger();
      }));
  }
