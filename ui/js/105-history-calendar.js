/* =====================================================================
 * DesignBridge Studio - 105-history-calendar.js
 * THE ACTIVITY CALENDAR (2026.12.16-7)
 *
 * "Upgrade the RELAY REVISIONS / History panel from a purely vertical
 *  list into a compact, ergonomic Activity Calendar + Range Selector."
 *
 * The HIST tab gains a temporal navigator above the prompt log: a
 * 7-column month grid (capped at 168px) where every active day shows
 * colour-coded dots by asset kind (blue model, amber structure, cyan
 * vfx/sfx, emerald texture, violet prop, sky flora) and a count badge;
 * quick pills (TODAY / 24H / 3D / 7D) and click-or-drag day ranges; and
 * the matching assets as grouped chips with one-click SELECT RANGE,
 * EXPORT ZIP and SEND TO SCOPE. The prompt log below is untouched.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const CAL = { month: null, selFrom: null, selTo: null, dragging: false };

  const KIND_COLORS = {
    model: '#60a5fa', prop: '#e879f9', structure: '#fbbf24',
    texture: '#34d399', sfx: '#22d3ee', vfx: '#22d3ee', flora: '#a3e635',
  };

  /** One row per DAY of activity, built from every project's own stamps:
   *  the day an asset was CREATED and every day a commit landed on it. */
  function calActivity() {
    const days = {};   // 'YYYY-MM-DD' -> {count, kinds: {}}
    const touch = (stamp, kind) => {
      const d = String(stamp || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      const row = days[d] || (days[d] = {count: 0, kinds: {}});
      row.count++;
      row.kinds[kind] = (row.kinds[kind] || 0) + 1;
    };
    Object.values(state.projects || {}).forEach(p => {
      const kind = resolvedTrack(p);
      touch(p.createdAt, kind);
      (p.commits || []).forEach(c => touch(c.createdAt || c.time, kind));
    });
    return days;
  }

  function calAssetsInRange(from, to) {
    if (!from || !to) return [];
    const inRange = stamp => {
      const d = String(stamp || '').slice(0, 10);
      return d >= from && d <= to;
    };
    return Object.values(state.projects || {}).filter(p =>
      inRange(p.createdAt) || inRange(p.updatedAt)
      || (p.commits || []).some(c => inRange(c.createdAt))).slice(0, 400);
  }

  function calMonthShift(n) {
    const base = CAL.month || new Date();
    CAL.month = new Date(base.getFullYear(), base.getMonth() + n, 1);
    renderCalendar();
  }

  function calSetRange(from, to) {
    if (from > to) [from, to] = [to, from];
    CAL.selFrom = from; CAL.selTo = to;
    renderCalendar();
    renderCalChips();
  }

  function fmtDay(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function renderCalendar() {
    let wrap = document.getElementById('history-calendar');
    const slot = document.getElementById('chat-history-slot');
    if (!slot) return;
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'history-calendar';
      wrap.className = 'flex flex-col gap-2 mb-2.5 shrink-0';
      slot.insertAdjacentElement('beforebegin', wrap);
    }
    const days = calActivity();
    const today = new Date();
    const month = CAL.month || new Date(today.getFullYear(), today.getMonth(), 1);
    CAL.month = month;
    const y = month.getFullYear(), m = month.getMonth();
    const first = new Date(y, m, 1);
    const startPad = (first.getDay() + 6) % 7;      // Monday-first
    const nDays = new Date(y, m + 1, 0).getDate();
    const todayStr = fmtDay(today);

    let cells = '';
    for (let i = 0; i < startPad; i++) cells += '<div></div>';
    for (let d = 1; d <= nDays; d++) {
      const ds = fmtDay(new Date(y, m, d));
      const act = days[ds];
      const sel = CAL.selFrom && ds >= CAL.selFrom && ds <= CAL.selTo;
      const dots = act ? Object.entries(act.kinds).slice(0, 4).map(([k, n]) =>
        `<span class="w-[5px] h-[5px] rounded-full shrink-0" style="background:${KIND_COLORS[k] || '#a1a1aa'}" title="${k} x${n}"></span>`).join('') : '';
      cells += `
        <button data-cal-day="${ds}" class="relative h-[26px] rounded-md flex flex-col items-center justify-center gap-[2px] tactile-btn border text-[8.5px] font-mono ${
          sel ? 'bg-sky-400/25 border-sky-400/50 text-white'
              : act ? 'bg-white/[0.06] border-white/10 text-zinc-200 hover:bg-white/[0.12]'
                    : 'text-zinc-600 border-transparent hover:bg-white/[0.05]'}"
          title="${ds}${act ? ` · ${act.count} change${act.count === 1 ? '' : 's'}` : ' · no activity'}">
          <span class="${ds === todayStr ? 'text-emerald-300 font-bold' : ''}">${d}</span>
          <span class="flex items-center gap-[2px] h-[5px]">${dots}</span>
        </button>`;
    }
    const quick = [['TODAY', 0], ['PAST 24H', 1], ['PAST 3D', 3], ['PAST 7D', 7]];
    wrap.innerHTML = `
      <div class="flex items-center gap-1.5">
        <span class="material-symbols-outlined text-[14px] text-zinc-400">calendar_month</span>
        <span class="font-mono text-[10px] font-bold text-zinc-300">ACTIVITY</span>
        <button id="cal-prev" class="w-5 h-5 rounded-md bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300 flex items-center justify-center tactile-btn" title="Previous month"><span class="material-symbols-outlined text-[12px]">chevron_left</span></button>
        <span class="font-mono text-[9.5px] text-zinc-400 tabular-nums">${y} · ${String(m + 1).padStart(2, '0')}</span>
        <button id="cal-next" class="w-5 h-5 rounded-md bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300 flex items-center justify-center tactile-btn" title="Next month"><span class="material-symbols-outlined text-[12px]">chevron_right</span></button>
        <div class="flex-1"></div>
        ${quick.map(([label, n]) => `<button data-cal-quick="${n}" class="px-1.5 py-0.5 rounded-full font-mono text-[8px] font-bold bg-white/[0.05] text-zinc-400 border border-white/10 hover:text-zinc-200 tactile-btn">${label}</button>`).join('')}
        ${CAL.selFrom ? `<button id="cal-clear" class="px-1.5 py-0.5 rounded-full font-mono text-[8px] font-bold bg-white/[0.05] text-zinc-500 border border-white/10 hover:text-zinc-200 tactile-btn" title="Clear the range">CLEAR</button>` : ''}
      </div>
      <div class="grid grid-cols-7 gap-[3px] max-h-[168px] overflow-hidden p-1 rounded-xl bg-black/30 border border-white/[0.06]">${cells}</div>
      <div id="cal-chips" class="flex flex-col gap-1"></div>`;

    wrap.querySelector('#cal-prev').addEventListener('click', () => calMonthShift(-1));
    wrap.querySelector('#cal-next').addEventListener('click', () => calMonthShift(1));
    wrap.querySelectorAll('[data-cal-quick]').forEach(b =>
      b.addEventListener('click', () => {
        const n = parseInt(b.dataset.calQuick, 10);
        const to = fmtDay(new Date());
        const fromD = new Date();
        fromD.setDate(fromD.getDate() - (n === 0 ? 0 : n - 1));
        calSetRange(n === 0 ? to : fmtDay(fromD), to);
      }));
    const clr = wrap.querySelector('#cal-clear');
    if (clr) clr.addEventListener('click', () => { CAL.selFrom = CAL.selTo = null; renderCalendar(); renderCalChips(); });
    wrap.querySelectorAll('[data-cal-day]').forEach(cell => {
      const ds = cell.dataset.calDay;
      cell.addEventListener('pointerdown', () => { CAL.dragging = true; CAL.selFrom = CAL.selTo = ds; renderCalendar(); renderCalChips(); });
      cell.addEventListener('pointerenter', () => {
        if (!CAL.dragging) return;
        CAL.selTo = ds; renderCalendar(); renderCalChips();
      });
    });
    window.addEventListener('pointerup', () => { CAL.dragging = false; }, { once: false });
    renderCalChips();
  }

  function renderCalChips() {
    const host = document.getElementById('cal-chips');
    if (!host) return;
    const assets = calAssetsInRange(CAL.selFrom, CAL.selTo);
    if (!CAL.selFrom) { host.innerHTML = ''; return; }
    const byKind = {};
    assets.forEach(p => { const k = resolvedTrack(p); (byKind[k] = byKind[k] || []).push(p); });
    host.innerHTML = `
      <div class="flex items-center gap-1.5 flex-wrap font-mono text-[8.5px]">
        <span class="text-zinc-400">${escapeHtml(CAL.selFrom)}${CAL.selFrom !== CAL.selTo ? ' → ' + escapeHtml(CAL.selTo) : ''}</span>
        <span class="text-zinc-600">·</span>
        <span class="text-zinc-300">${assets.length} asset(s)</span>
        <div class="flex-1"></div>
        <button data-cal-act="select" class="px-2 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-zinc-200 font-bold tactile-btn">SELECT RANGE (${assets.length})</button>
        <button data-cal-act="export" class="px-2 py-0.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-bold tactile-btn">EXPORT ZIP</button>
        <button data-cal-act="scope" class="px-2 py-0.5 rounded-full bg-sky-400/15 hover:bg-sky-400/30 border border-sky-400/30 text-sky-200 font-bold tactile-btn">SEND TO SCOPE</button>
      </div>
      <div class="flex items-center gap-1 flex-wrap">
        ${Object.entries(byKind).map(([k, ps]) => `
          <span class="flex items-center gap-1">
            <span class="w-[5px] h-[5px] rounded-full" style="background:${KIND_COLORS[k] || '#a1a1aa'}"></span>
            <span class="font-mono text-[8px] text-zinc-500 uppercase">${k}:</span>
            ${ps.slice(0, 8).map(p => `<span class="font-mono text-[8.5px] text-zinc-300 px-1 rounded bg-white/[0.05] border border-white/[0.07]">${escapeHtml(p.name)}</span>`).join('')}
            ${ps.length > 8 ? `<span class="font-mono text-[8px] text-zinc-600">+${ps.length - 8}</span>` : ''}
          </span>`).join('')}
      </div>`;
    host.querySelectorAll('[data-cal-act]').forEach(b =>
      b.addEventListener('click', () => {
        const ids = assets.map(p => p.id);
        if (b.dataset.calAct === 'select') {
          state.selection = ids;
          if (typeof renderSelectBar === 'function') renderSelectBar();
          if (typeof renderAll === 'function') renderAll();
          toast('RANGE SELECTED', `${ids.length} asset(s) from ${CAL.selFrom} to ${CAL.selTo}`, 'ok');
        } else if (b.dataset.calAct === 'export') {
          if (!ids.length) { toast('NOTHING TO EXPORT', 'No assets in that range.', 'warn'); return; }
          if (typeof downloadFrom === 'function') {
            downloadFrom(`${API.BASE}/api/export/bulk.zip?ids=${encodeURIComponent(ids.join(','))}&fmt=zip&versions=head`,
              'BUILDING THE RANGE ZIP…', `${ids.length} asset(s) · ${CAL.selFrom} → ${CAL.selTo}`)
              .then(res => toast('RANGE EXPORTED', `${res.name} · ${prettyBytes(res.bytes)}`, 'ok'))
              .catch(err => toast('EXPORT FAILED', err.message, 'err'));
          }
        } else if (b.dataset.calAct === 'scope') {
          if (typeof window.__scopeBatchOpen === 'function') {
            window.__scopeBatchOpen();
          } else {
            const btn = document.getElementById('open-scope-batch-btn');
            if (btn) btn.click();
          }
        }
      }));
  }

  // the calendar paints with the HIST tab (renderChatHistory is called on
  // tab switch and every renderAll)
  const _origRenderChatHistory = typeof renderChatHistory === 'function' ? renderChatHistory : null;
  if (_origRenderChatHistory) {
    renderChatHistory = function () {
      _origRenderChatHistory();
      renderCalendar();
      // (2026.12.17-1) the ACTION LEDGER paints with the HIST tab too -
      // the one list of everything, above the prompt log.
      if (typeof renderActionLedger === 'function') {
        try { renderActionLedger(); } catch {}
      }
    };
  }
