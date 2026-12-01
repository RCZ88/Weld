/* =====================================================================
 * DesignBridge Studio - 64-dates-stats.js
 * DATES ON ASSETS, THE DATE FILTER, THE STATS SCREEN, THE CLEANUP DOOR.
 *
 * Every asset already carries created/updated stamps; they were only ever
 * used for the NEWEST sort. Now they are visible (a chip on every card,
 * toggleable), filterable (today / this week / since a date / on a date),
 * and counted (the STATS screen: blocks, colours, lines of source, the
 * per-day series - plus a COPY FOR THE AI that hands the same numbers to
 * a model). And the CLEANUP door: the blank assets and empty folders a
 * growing library accretes, listed, confirmed, gone - one ctrl+z away.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * Dates on the cards
   * ------------------------------------------------------------------ */
  function relDate(stamp) {
    if (!stamp) return '';
    const d = new Date(stamp);
    if (isNaN(d)) return '';
    const now = new Date();
    const ms = now - d;
    const min = Math.floor(ms / 60000);
    if (min < 1) return 'now';
    if (min < 60) return `${min}m`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h`;
    const day = Math.floor(hr / 24);
    if (day < 7) return `${day}d`;
    const ymd = `${String(d.getFullYear()).slice(2)}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return ymd;
  }

  function fullDate(stamp) {
    if (!stamp) return '';
    const d = new Date(stamp);
    if (isNaN(d)) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /** The chip: created age, and a dot that fades over a day. Empty when
   * the DATES toggle is off. */
  function dateChipFor(item) {
    if (!state.settings.showDates) return '';
    const upd = item.updatedAt || item.createdAt || '';
    const cr = item.createdAt || '';
    return `<span class="font-mono text-[8.5px] text-zinc-500 shrink-0" title="made ${fullDate(cr)} | last change ${fullDate(upd)}">${relDate(upd) || '—'}</span>`;
  }

  /* ------------------------------------------------------------------ *
   * The date filter - one predicate the tree build asks of every asset.
   * ------------------------------------------------------------------ */
  let dateFilter = { mode: 'all', a: '', b: '' };   // all|today|week|after|before|on

  function dateFilterLabel() {
    switch (dateFilter.mode) {
      case 'today': return 'TODAY';
      case 'week': return '7 DAYS';
      case 'after': return `SINCE ${dateFilter.a}`;
      case 'before': return `UNTIL ${dateFilter.b}`;
      case 'on': return `ON ${dateFilter.a}`;
      default: return '';
    }
  }

  function dateFilterOk(item) {
    if (dateFilter.mode === 'all') return true;
    const stamp = (dateFilter.mode === 'on' ? item.createdAt : (item.updatedAt || item.createdAt)) || '';
    if (!stamp) return false;
    const d = new Date(stamp);
    if (isNaN(d)) return false;
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    switch (dateFilter.mode) {
      case 'today': return day === today;
      case 'week': return (now - d) < 7 * 86400000;
      case 'after': return day >= dateFilter.a;
      case 'before': return day <= dateFilter.b;
      case 'on': return day === dateFilter.a;
      default: return true;
    }
  }

  /** The chip in the header that says the filter is on; click clears it. */
  (function wireDateFilterChip() {
    const chip = document.createElement('button');
    chip.id = 'date-filter-chip';
    chip.className = 'hidden items-center gap-1 h-6 px-2 rounded-full bg-amber-400/15 border border-amber-400/30 font-mono text-[9.5px] font-bold text-amber-200 tactile-btn';
    chip.title = 'A date filter is on — click to clear it';
    chip.innerHTML = '<span class="material-symbols-outlined text-[12px]">calendar_month</span><span id="date-filter-label"></span>';
    chip.addEventListener('click', () => {
      dateFilter = { mode: 'all', a: '', b: '' };
      renderAll();
    });
    const host = document.getElementById('project-count-pill');
    if (host && host.parentElement) host.parentElement.insertBefore(chip, host.nextSibling);
  })();

  function paintDateFilterChip() {
    const chip = document.getElementById('date-filter-chip');
    if (!chip) return;
    const on = dateFilter.mode !== 'all';
    chip.classList.toggle('hidden', !on);
    chip.classList.toggle('flex', on);
    const lab = document.getElementById('date-filter-label');
    if (lab) lab.textContent = dateFilterLabel();
  }

  /** The filter menu, opened from the sort button's menu (31-find.js) and
   * reachable from the command palette. */
  function openDateFilterMenu(x, y) {
    const opts = [
      ['all', 'ALL TIME', 'event'],
      ['today', 'MADE TODAY', 'today'],
      ['week', 'LAST 7 DAYS', 'date_range'],
      ['after', 'SINCE A DATE…', 'arrow_forward'],
      ['before', 'UNTIL A DATE…', 'arrow_back'],
      ['on', 'ON A DATE…', 'event_available'],
    ];
    openCtxMenu(x, y, opts.map(([mode, label, icon]) => ({
      label, icon: icon + (dateFilter.mode === mode ? '' : ''), hint: dateFilter.mode === mode ? 'current' : '',
      run: async () => {
        if (mode === 'after' || mode === 'before' || mode === 'on') {
          const v = await askText({
            title: mode === 'on' ? 'ASSETS MADE ON' : (mode === 'after' ? 'MADE SINCE' : 'MADE BEFORE'),
            label: 'date', help: 'YYYY-MM-DD', value: new Date().toISOString().slice(0, 10),
          });
          if (!v || !/^\d{4}-\d{2}-\d{2}/.test(v.trim())) {
            if (v !== null) toast('NOT A DATE', 'Use YYYY-MM-DD.', 'warn');
            return;
          }
          dateFilter = { mode, a: v.trim().slice(0, 10), b: v.trim().slice(0, 10) };
        } else {
          dateFilter = { mode, a: '', b: '' };
        }
        renderAll();
      },
    })), 'DATES');
  }

  /* ------------------------------------------------------------------ *
   * The STATS screen
   * ------------------------------------------------------------------ */
  async function openStatsScreen() {
    let root = document.getElementById('stats-modal');
    if (!root) {
      root = document.createElement('div');
      root.id = 'stats-modal';
      root.className = 'hidden';
      root.innerHTML = `
        <div id="stats-card">
          <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
            <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 text-zinc-100 flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined text-[15px]">query_stats</span>
            </div>
            <div class="min-w-0 flex-1">
              <div class="font-mono text-xs font-semibold text-white tracking-wide uppercase">Statistics</div>
              <div class="font-mono text-[9.5px] text-zinc-400">the whole studio, counted from the head revisions</div>
            </div>
            <button id="stats-copy" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/10 font-mono text-[10px] font-semibold text-zinc-200 tactile-btn" title="Copy the same numbers as JSON, for your AI">COPY FOR AI</button>
            <button id="stats-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
              <span class="material-symbols-outlined text-[14px]">close</span>
            </button>
          </div>
          <div id="stats-body" class="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4"></div>
        </div>`;
      document.body.appendChild(root);
      root.addEventListener('click', e => { if (e.target === root) root.classList.add('hidden'); });
      root.querySelector('#stats-close').addEventListener('click', () => root.classList.add('hidden'));
      root.querySelector('#stats-copy').addEventListener('click', async () => {
        try {
          const r = await apiCall('/api/stats');
          await navigator.clipboard.writeText(JSON.stringify(r.stats, null, 2));
          toast('STATS COPIED', 'The same numbers as one JSON block.', 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      });
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !root.classList.contains('hidden')) root.classList.add('hidden');
      });
    }
    root.classList.remove('hidden');
    const body = root.querySelector('#stats-body');
    body.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">counting…</div>';
    let s = null;
    try { s = (await apiCall('/api/stats')).stats; } catch (err) {
      body.innerHTML = `<div class="text-red-300 font-mono text-[11px]">${escapeHtml(err.message)}</div>`;
      return;
    }
    const num = v => (v === undefined || v === null) ? '—' : Number(v).toLocaleString();
    const grid = (rows) => `<div class="grid grid-cols-2 gap-2 stats-grid">${rows.map(([k, v, tone]) => `
      <div class="p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07] flex flex-col gap-0.5">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">${k}</span>
        <span class="font-mono text-[15px] font-bold ${tone || 'text-zinc-100'}">${v}</span>
      </div>`).join('')}</div>`;
    const trackRow = Object.entries(s.assets.byTrack || {}).map(([t, n]) => `${t} ${n}`).join(' · ') || '—';
    const forms = Object.entries(s.blocks.byForm || {}).sort((a, b) => b[1] - a[1])
      .map(([f, n]) => `<span class="px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.08] font-mono text-[9.5px] text-zinc-300">${f} ${num(n)}</span>`).join(' ');
    const days = (s.byDay || []).slice(0, 14).map(d => `
      <div class="flex items-center gap-2">
        <span class="font-mono text-[10px] text-zinc-400 w-[86px] shrink-0">${d.date}</span>
        <div class="flex-1 flex items-center gap-1">
          <span class="h-2 rounded-sm bg-emerald-400/70" style="width:${Math.min(100, d.revisions * 4)}px" title="${d.revisions} revision(s)"></span>
          <span class="font-mono text-[9.5px] text-zinc-500">${d.revisions} rev</span>
        </div>
        <span class="font-mono text-[9.5px] text-sky-300/80 w-[70px] text-right">${d.assetsCreated} new</span>
      </div>`).join('') || '<div class="font-mono text-[10px] text-zinc-500">nothing yet</div>';
    body.innerHTML = `
      ${grid([
        ['ASSETS', num(s.assets.total)],
        ['REVISIONS', num(s.revisions.total)],
        ['PASS RATE', (s.revisions.passRate ?? 100) + '%', (s.revisions.passRate ?? 100) >= 80 ? 'text-emerald-300' : 'text-amber-300'],
        ['LINES OF SOURCE', num(s.source.headLines)],
        ['BLOCKS IN BUILDINGS', num(s.blocks.cells), 'text-amber-200'],
        ['MODEL BOXES', num(s.blocks.modelBoxes)],
        ['DISTINCT COLOURS', num(s.colors.distinctHex), 'text-sky-300'],
        ['ALL-REVISION LINES', num(s.source.allRevisionLines)],
        ['WORLD BLOCKS', num(s.worlds.blocks), 'text-sky-200'],
        ['WORLD ASSETS PLACED', num(s.worlds.placedAssets)],
        ['AUTOMATION RUNS', num(s.automation.runs)],
        ['AI CHAT TURNS', num(s.automation.chatTurns)],
      ])}
      <div>
        <div class="font-mono text-[10px] font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">By track</div>
        <div class="font-mono text-[10.5px] text-zinc-400">${escapeHtml(trackRow)}</div>
      </div>
      ${forms ? `<div>
        <div class="font-mono text-[10px] font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">Forms in use (the Core 12)</div>
        <div class="flex flex-wrap gap-1.5">${forms}</div>
      </div>` : ''}
      <div>
        <div class="font-mono text-[10px] font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">The last two weeks</div>
        <div class="flex flex-col gap-1">${days}</div>
      </div>`;
  }

  /* ------------------------------------------------------------------ *
   * The CLEANUP door
   * ------------------------------------------------------------------ */
  async function openCleanup() {
    let root = document.getElementById('cleanup-modal');
    if (!root) {
      root = document.createElement('div');
      root.id = 'cleanup-modal';
      root.className = 'hidden';
      root.innerHTML = `
        <div id="cleanup-card">
          <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
            <div class="w-7 h-7 rounded-lg bg-amber-400/15 border border-amber-400/30 text-amber-200 flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined text-[15px]">cleaning_services</span>
            </div>
            <div class="min-w-0 flex-1">
              <div class="font-mono text-xs font-semibold text-white tracking-wide uppercase">Cleanup</div>
              <div class="font-mono text-[9.5px] text-zinc-400">the blank assets and empty folders a library grows — listed first, gone on your word</div>
            </div>
            <button id="cleanup-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
              <span class="material-symbols-outlined text-[14px]">close</span>
            </button>
          </div>
          <div id="cleanup-body" class="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4"></div>
          <div class="px-5 py-3 border-t border-white/[0.08] flex items-center gap-2 shrink-0">
            <span class="font-mono text-[9.5px] text-zinc-500 flex-1" id="cleanup-note"></span>
            <button id="cleanup-apply" class="px-4 py-1.5 rounded-full bg-amber-400/90 hover:bg-amber-300 text-zinc-950 font-mono text-[11px] font-bold tactile-btn">CLEAN</button>
          </div>
        </div>`;
      document.body.appendChild(root);
      root.addEventListener('click', e => { if (e.target === root) root.classList.add('hidden'); });
      root.querySelector('#cleanup-close').addEventListener('click', () => root.classList.add('hidden'));
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !root.classList.contains('hidden')) root.classList.add('hidden');
      });
    }
    root.classList.remove('hidden');
    const body = root.querySelector('#cleanup-body');
    body.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">scanning…</div>';
    let scan = null;
    try { scan = await apiCall('/api/cleanup', { method: 'POST', body: JSON.stringify({ action: 'scan' }) }); }
    catch (err) { body.innerHTML = `<div class="text-red-300 font-mono text-[11px]">${escapeHtml(err.message)}</div>`; return; }

    const blank = scan.blankAssets || [], failed = scan.failedAssets || [], folders = scan.emptyFolders || [];
    const total = blank.length + failed.length + folders.length;
    root.querySelector('#cleanup-note').textContent = total
      ? `${total} thing(s) to remove · one ctrl+z brings the assets back`
      : 'nothing to clean — every asset has a mesh and every folder holds something';
    const applyBtn = root.querySelector('#cleanup-apply');
    applyBtn.style.display = total ? '' : 'none';

    const row = (kind, name, why, color) => `
      <label class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.07] cursor-pointer">
        <input type="checkbox" checked class="cleanup-check rounded focus:ring-0 w-3.5 h-3.5" data-kind="${kind}"/>
        <span class="material-symbols-outlined text-[13px] ${color} shrink-0">${kind === 'folder' ? 'folder_open' : 'view_in_ar'}</span>
        <span class="font-mono text-[10.5px] text-zinc-200 truncate flex-1">${escapeHtml(name)}</span>
        <span class="font-mono text-[9px] text-zinc-500 truncate max-w-[45%]">${escapeHtml(why)}</span>
      </label>`;
    body.innerHTML = (blank.length ? `<div>
        <div class="font-mono text-[10px] font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">Blank assets (${blank.length}) — created, never compiled</div>
        <div class="flex flex-col gap-1">${blank.map(a => row('blank', a.name, a.why, 'text-zinc-400')).join('')}</div>
      </div>` : '')
      + (failed.length ? `<div>
        <div class="font-mono text-[10px] font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">Failed-only assets (${failed.length}) — tried, never passed</div>
        <div class="flex flex-col gap-1">${failed.map(a => row('failed', a.name, a.why, 'text-red-300')).join('')}</div>
      </div>` : '')
      + (folders.length ? `<div>
        <div class="font-mono text-[10px] font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">Empty folders (${folders.length}) — hold nothing</div>
        <div class="flex flex-col gap-1">${folders.map(f => row('folder', f.path + '/', 'no assets inside', 'text-amber-300')).join('')}</div>
      </div>` : '')
      || '<div class="font-mono text-[10px] text-zinc-500">Nothing found.</div>';

    applyBtn.onclick = async () => {
      const boxes = [...body.querySelectorAll('.cleanup-check')];
      const what = [];
      if (boxes.some(b => b.dataset.kind === 'blank' && b.checked)) what.push('blank');
      if (boxes.some(b => b.dataset.kind === 'failed' && b.checked)) what.push('failed');
      if (boxes.some(b => b.dataset.kind === 'folder' && b.checked)) what.push('emptyFolders');
      if (!what.length) { toast('NOTHING TICKED', 'Tick at least one row, or close.', 'warn'); return; }
      const go = await askConfirm({
        title: 'CLEAN THE LIBRARY?',
        body: `${what.join(', ')} — the assets are one ctrl+z away, the folders are only forgotten.`,
        confirmLabel: 'CLEAN',
      });
      if (!go) return;
      try {
        const r = await withBusy('CLEANING…', () => apiCall('/api/cleanup', {
          method: 'POST', body: JSON.stringify({ action: 'apply', what }) }));
        root.classList.add('hidden');
        applyBootstrapState(r.bootstrap || r, true);
        toast('CLEANED', `${r.removedAssets} asset(s), ${r.removedFolders} folder(s) removed.`, 'ok');
      } catch (err) { toast('CLEAN FAILED', err.message, 'err'); }
    };
  }

  /* The broom, in the cartridge header next to the sort button. */
  (function addCleanupButton() {
    const host = document.getElementById('left-sort-btn');
    if (!host || !host.parentElement) return;
    const btn = document.createElement('button');
    btn.id = 'left-cleanup-btn';
    btn.className = 'w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn';
    btn.title = 'Clean the library: blank assets, empty folders (⌘K → Cleanup)';
    btn.innerHTML = '<span class="material-symbols-outlined text-[14px]">cleaning_services</span>';
    btn.addEventListener('click', openCleanup);
    host.parentElement.insertBefore(btn, host);
  })();

  /* The date-filter chip repaints with the library, like the bulk bar. */
  const _origPaintDatesRenderAll = typeof renderAll === 'function' ? renderAll : null;
  if (_origPaintDatesRenderAll) {
    renderAll = function () {
      const r = _origPaintDatesRenderAll();
      paintDateFilterChip();
      return r;
    };
  }

  /* ------------------------------------------------------------------ *
   * The three BUILD steps fold, and remember it. The right slab is long;
   * mid-session you care about step 3, not step 1's brief field.
   * ------------------------------------------------------------------ */
  (function wireStepFolds() {
    const folds = (state.settings.stepFolds || {});
    const paint = () => {
      document.querySelectorAll('[data-step-fold]').forEach(h => {
        const n = h.dataset.stepFold;
        const sec = document.getElementById(`step${n}-section`);
        if (sec) sec.classList.toggle('step-folded', !!folds[n]);
      });
    };
    document.querySelectorAll('[data-step-fold]').forEach(h =>
      h.addEventListener('click', () => {
        const n = h.dataset.stepFold;
        folds[n] = !folds[n];
        paint();
        try { syncSettings({ stepFolds: { ...folds } }); } catch {}
      }));
    paint();
    window._applyStepFolds = (cfg) => {
      if (cfg && typeof cfg === 'object') {
        Object.keys(cfg).forEach(k => { folds[k] = !!cfg[k]; });
        paint();
      }
    };
  })();
