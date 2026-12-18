/* =====================================================================
 * DesignBridge Studio - 99-error-center.js
 * THE ERROR CENTER - every error lands somewhere you can USE it.
 *                                             (2026.12.16-4)
 *
 * "the error handling... it is ineffective in the sense that I am
 *  unable to use it... I'm unable to even select it with my mouse...
 *  there's no copy button... It just shows up for 5 seconds. It's just
 *  like a decoration. But in reality those errors are key to making
 *  sure that the AI on the next iteration is able to fix that...
 *  it needs its own dedicated panel... it doesn't go away until the
 *  user clicks a button to minimize it... and a button to copy it...
 *  applied to ALL error handling, so none should just be that
 *  notifications... I'm able to copy it and then I'm able to direct
 *  back to where the error is coming from and I'm able to put the
 *  response, the fixed response on there... a history of errors...
 *  where is it coming from and how am I able to fix it."
 *
 * THE CONTRACT:
 *   - ONE docked drawer, bottom-right. An error SLIDES IT OPEN and it
 *     STAYS OPEN until the operator minimizes it. No timer kills it.
 *   - Every entry: full detail TEXT (selectable), WHEN, WHERE (the
 *     surface it surfaced on), and three doors: COPY (the whole error,
 *     formatted for an AI), GO TO SOURCE (reopens the window it came
 *     from), PASTE A FIX (opens the paste door that round-trips it,
 *     when the surface has one). DISMISS is explicit, per entry.
 *   - HISTORY: dismissed entries are kept (last 100, localStorage) and
 *     are searchable; a history entry can still be copied or revisited.
 *   - COVERAGE IS TOTAL BY CONSTRUCTION: toast(..., 'err') is wrapped,
 *     so every existing error site in the studio feeds the center with
 *     zero per-caller work. window.onerror and unhandled promise
 *     rejections land here too. Key surfaces (the settings appliers,
 *     the AI paste wells) upgrade their reports with a real source
 *     label and a paste-fix door.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ===================================================================
   * THE STORE - live entries + history, persisted.
   * =================================================================== */
  const EC_STORE = 'designbridge.errcenter.v1';
  const EC_MAX_HISTORY = 100;
  const ecState = { entries: [], history: [], muted: false, view: 'live', seq: 0 };

  (function ecLoad() {
    try {
      const raw = JSON.parse(localStorage.getItem(EC_STORE) || '{}');
      if (raw && typeof raw === 'object') {
        ecState.entries = Array.isArray(raw.entries) ? raw.entries : [];
        ecState.history = Array.isArray(raw.history) ? raw.history.slice(0, EC_MAX_HISTORY) : [];
        ecState.muted = !!raw.muted;
        ecState.seq = raw.seq || 0;
      }
    } catch { /* a broken store is an empty store */ }
  })();

  function ecSave() {
    try {
      localStorage.setItem(EC_STORE, JSON.stringify({
        entries: ecState.entries.slice(-40),
        history: ecState.history.slice(0, EC_MAX_HISTORY),
        muted: ecState.muted,
        seq: ecState.seq,
      }));
    } catch { /* full quota - the drawer still works this session */ }
  }

  /* ===================================================================
   * SOURCE CAPTURE - "direct back to where the error is coming from".
   * When an error fires we record the topmost visible window and its
   * title, so GO TO SOURCE can reopen it. Callers that KNOW their
   * surface pass a better source + a goto function.
   * =================================================================== */
  function ecCurrentSurface() {
    const modals = [...document.querySelectorAll('.fixed.inset-0:not(.hidden)')]
      .filter(m => m.querySelector('h1, h2, h3, .font-bold, .font-mono'));
    if (!modals.length) return { id: '', label: '' };
    const top = modals[modals.length - 1];
    const head = top.querySelector('h1, h2, h3, [id$="-title"]');
    const label = (head ? head.textContent : '').trim().replace(/\s+/g, ' ').slice(0, 48);
    return { id: top.id || '', label: label || (top.id || 'window').toUpperCase() };
  }

  /* ===================================================================
   * THE DOCK - launcher pill + drawer.
   * =================================================================== */
  function ecDom() {
    let root = document.getElementById('error-center');
    if (root) return root;

    /* the launcher: always reachable, red when errors wait.
     * (2026.12.17-4) THE ONE ERRORS PILL. This used to be one of THREE
     * error indicators on the top bar. It is the only one now, and it
     * counts every scope: RUNTIME entries (this file) + LIBRARY failing
     * head revisions (ERRS, 71-errors-badge.js). The ASSET scope stays
     * with the asset - the status pill beside its name. */
    const pill = document.createElement('button');
    pill.id = 'error-center-btn';
    pill.className = 'hidden items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 font-mono text-[11px] font-bold text-red-200 tactile-btn shrink-0';
    pill.title = 'ERRORS — every scope, one drawer: runtime failures, failing head revisions (the library), and the open asset\'s compile problems. Copy any of them for your AI.';
    pill.innerHTML = '<span class="material-symbols-outlined text-[13px]">error</span>'
      + '<span id="error-center-count">0</span>'
      + '<span class="hidden min-[1600px]:inline text-[9.5px] font-semibold opacity-80">ERRORS</span>';
    pill.addEventListener('click', () => errorCenter.toggle());
    const host = document.getElementById('cmd-k-btn');
    if (host && host.parentElement) host.parentElement.insertBefore(pill, host);

    /* the drawer */
    root = document.createElement('div');
    root.id = 'error-center';
    root.className = 'ec-drawer';
    root.innerHTML = `
      <div class="ec-head">
        <span class="material-symbols-outlined text-[15px] text-red-300 shrink-0">bug_report</span>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[11px] font-bold text-white tracking-wide whitespace-nowrap truncate">ERROR CENTER</div>
          <div class="font-mono text-[9px] text-zinc-500 whitespace-nowrap truncate" id="ec-sub">errors stay here until you dismiss them</div>
        </div>
        <button id="ec-min" class="ec-mini-btn" title="Minimize - the errors stay, the drawer folds away"><span class="material-symbols-outlined text-[12px]">remove</span></button>
      </div>
      <div class="ec-tools">
        <input id="ec-search" placeholder="filter…" spellcheck="false"
          class="w-24 bg-black/50 border border-white/[0.1] rounded-full px-2.5 py-1 font-mono text-[9.5px] text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-white/25 min-w-0"/>
        <button id="ec-view" class="ec-mini-btn" title="Past errors - kept after dismissal">HISTORY</button>
        <button id="ec-copy-all" class="ec-mini-btn" title="Copy every visible error, formatted for an AI">COPY ALL</button>
        <button id="ec-mute" class="ec-mini-btn" title="Stop the drawer sliding open on its own - errors still land here">MUTE</button>
        <div class="flex-1"></div>
        <span class="font-mono text-[9px] font-bold text-red-300 shrink-0" id="ec-live-count"></span>
      </div>
      <div id="ec-body" class="ec-body"></div>
      <div class="ec-foot">
        <span>an error you cannot copy is an error you cannot fix</span>
        <button id="ec-clear" class="ec-mini-btn" title="Dismiss everything in this view">CLEAR VIEW</button>
      </div>`;
    document.body.appendChild(root);

    root.querySelector('#ec-min').addEventListener('click', () => errorCenter.minimize());
    root.querySelector('#ec-view').addEventListener('click', () => {
      ecState.view = ecState.view === 'live' ? 'history' : 'live';
      errorCenter.paint();
    });
    root.querySelector('#ec-mute').addEventListener('click', () => {
      ecState.muted = !ecState.muted; ecSave(); errorCenter.paint();
      toast(ecState.muted ? 'AUTO-OPEN OFF' : 'AUTO-OPEN ON',
        ecState.muted ? 'Errors still land in the center; the drawer waits for your click.'
                      : 'The drawer slides open when a new error lands.', 'ok');
    });
    root.querySelector('#ec-clear').addEventListener('click', () => {
      if (ecState.view === 'live') {
        ecState.entries.forEach(e => ecToHistory(e));
        ecState.entries = [];
      } else {
        ecState.history = [];
      }
      ecSave(); errorCenter.paint();
    });
    root.querySelector('#ec-copy-all').addEventListener('click', async () => {
      const rows = ecVisible();
      if (!rows.length) { toast('NOTHING TO COPY', 'No errors in this view.', 'warn'); return; }
      try {
        await copyTextRobust(rows.map(ecFormat).join('\n\n' + '-'.repeat(46) + '\n\n'));
        copyResultToast('clipboard', 'ERRORS COPIED', `${rows.length} error(s), full detail - paste it to your AI.`);
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    root.querySelector('#ec-search').addEventListener('input', () => errorCenter.paint());
    return root;
  }

  function ecVisible() {
    const q = (document.getElementById('ec-search') || {}).value || '';
    const f = q.trim().toLowerCase();
    const rows = ecState.view === 'live' ? ecState.entries : ecState.history;
    return f ? rows.filter(e =>
      (`${e.title} ${e.detail} ${e.source}`).toLowerCase().includes(f)) : rows;
  }

  function ecFormat(e) {
    return [
      'DESIGNBRIDGE ERROR — ' + (e.title || 'unnamed'),
      'when: ' + (e.at || '') + (e.source ? '    where: ' + e.source : ''),
      (e.detail || '').trim() || '(no detail)',
    ].join('\n');
  }

  /* ------------------------------------------------------------------ *
   * PAINT
   * ------------------------------------------------------------------ */
  function ecEntryHtml(e, idx) {
    const d = new Date(e.atTs || Date.now());
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    const hasGoto = typeof e.goto === 'function'
      || (e.surfaceId && DB_TAB_OPENERS && DB_TAB_OPENERS[e.surfaceId]);
    const warn = e.tone === 'warn';
    return `
      <div class="ec-entry ${warn ? 'ec-entry-warn' : ''}" data-ec-idx="${idx}">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="material-symbols-outlined text-[13px] ${warn ? 'text-amber-300' : 'text-red-300'} shrink-0">${warn ? 'warning' : 'report'}</span>
          <span class="font-mono text-[10.5px] font-bold ${warn ? 'text-amber-200' : 'text-red-200'} truncate flex-1">${escapeHtml(e.title || 'ERROR')}</span>
          <span class="font-mono text-[8.5px] text-zinc-600 shrink-0" title="${escapeHtml(e.at || '')}">${hhmm}</span>
        </div>
        ${e.source ? `<div class="font-mono text-[8.5px] text-violet-300/90 truncate" title="where this error surfaced">⌁ ${escapeHtml(e.source)}</div>` : ''}
        <div class="ec-detail" id="ec-detail-${idx}">${escapeHtml(e.detail || '')}</div>
        <div class="flex items-center gap-1 flex-wrap pt-0.5">
          <button class="ec-act ec-act-main" data-ec-copy="${idx}" title="Copy the whole error - title, time, source, detail - ready to paste to your AI">
            <span class="material-symbols-outlined text-[11px]">content_copy</span>COPY</button>
          ${hasGoto ? `<button class="ec-act" data-ec-goto="${idx}" title="Reopen the window this error came from">
            <span class="material-symbols-outlined text-[11px]">my_location</span>GO TO SOURCE</button>` : ''}
          ${typeof e.fixPaste === 'function' ? `<button class="ec-act" data-ec-fix="${idx}" title="Open the paste door for this round - put the corrected response here">
            <span class="material-symbols-outlined text-[11px]">content_paste</span>PASTE A FIX</button>` : ''}
          <div class="flex-1"></div>
          ${ecState.view === 'live'
            ? `<button class="ec-act" data-ec-dismiss="${idx}" title="Move to history - it stays searchable there">DISMISS</button>`
            : `<button class="ec-act" data-ec-del="${idx}" title="Delete from history">DELETE</button>`}
        </div>
      </div>`;
  }

  /* ===================================================================
   * (2026.12.17-4) THE SCOPED SECTIONS - LIBRARY and THIS ASSET.
   * The runtime journal below is one scope of three; these are the
   * other two, each with the doors its errors are fixed through. The
   * markup leans on the census (ERRS, 71-errors-badge.js) and the open
   * asset's own commit - nothing is re-fetched here.
   * =================================================================== */
  function ecActiveCommit() {
    try {
      const p = getActiveProject();
      if (!p) return null;
      return (p.commits || []).find(x => x.id === p.activeCommit) || null;
    } catch { return null; }
  }

  function ecScopedSectionsHtml() {
    let html = '';
    /* --- LIBRARY: failing head revisions, per folder, fixable ------- */
    const lib = (typeof ERRS !== 'undefined' && ERRS && ERRS.total > 0) ? ERRS : null;
    if (lib) {
      const folderRows = (lib.folders || []).slice(0, 8).map(f => `
        <div class="flex items-center gap-2 px-2 py-1 rounded-lg bg-black/30 border border-white/[0.05] min-w-0">
          <span class="material-symbols-outlined text-[11px] text-zinc-500 shrink-0">folder</span>
          <span class="font-mono text-[9px] text-zinc-300 truncate flex-1" title="${escapeHtml(f.folder)}">${escapeHtml(f.folder)}</span>
          <span class="font-mono text-[8px] text-zinc-600 shrink-0">${f.assets} asset(s)</span>
          <span class="font-mono text-[9px] font-bold text-red-300 shrink-0">${f.errors} err</span>
          <button data-ec-fixfolder="${escapeHtml(f.folder === '(unfiled)' ? '' : f.folder)}" class="ec-act" title="One repair prompt for every broken asset in this folder">FIX FOLDER</button>
        </div>`).join('');
      const assetRows = (lib.assets || []).slice(0, 10).map(a => `
        <div class="flex items-center gap-2 px-2 py-1 rounded-lg bg-black/20 border border-white/[0.04] min-w-0">
          <button data-ec-errs-open="${escapeHtml(a.id)}" class="font-mono text-[9px] text-zinc-200 hover:text-white truncate flex-1 text-left tactile-btn" title="Open this asset where its report lives">${escapeHtml(a.name)}</button>
          <span class="font-mono text-[8px] text-zinc-600 shrink-0">${escapeHtml(a.folder || 'unfiled')} · ${escapeHtml(a.track)}</span>
          <span class="font-mono text-[9px] font-bold ${a.errors > 2 ? 'text-red-300' : 'text-amber-300'} shrink-0">${a.errors} err</span>
        </div>`).join('');
      html += `
        <div class="ec-scope-sec">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="material-symbols-outlined text-[13px] text-red-300">domain_disabled</span>
            <span class="font-mono text-[10px] font-bold text-zinc-100">LIBRARY</span>
            <span class="font-mono text-[8.5px] text-zinc-500">${lib.total} failing head revision(s) · ${(lib.assets || []).length} asset(s) · the red dot on the project button is this</span>
            <div class="flex-1"></div>
            <button data-ec-copylist class="ec-act" title="Copy every broken asset with its count - the handover without a round">COPY THE LIST</button>
            <button data-ec-fixall class="ec-act ec-act-main" title="One repair prompt for every broken asset in the studio">FIX EVERYTHING</button>
          </div>
          ${folderRows ? `<div class="flex flex-col gap-0.5 mt-1">${folderRows}</div>` : ''}
          ${assetRows ? `<div class="flex flex-col gap-0.5 mt-0.5">${assetRows}</div>` : ''}
          ${(lib.assets || []).length > 10 ? `<div class="font-mono text-[8px] text-zinc-600 px-1 pt-0.5">…and ${(lib.assets || []).length - 10} more. FIX EVERYTHING compiles them all into rounds.</div>` : ''}
        </div>`;
    }
    /* --- THIS ASSET: the open asset's own compile problems ---------- */
    const c = ecActiveCommit();
    if (c && c.errors) {
      const lines = String(c.report || '').split('\n')
        .filter(l => /error/i.test(l)).slice(0, 5);
      const p = getActiveProject();
      html += `
        <div class="ec-scope-sec">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="material-symbols-outlined text-[13px] text-red-300">error</span>
            <span class="font-mono text-[10px] font-bold text-zinc-100">THIS ASSET</span>
            <span class="font-mono text-[8.5px] text-zinc-500 truncate">${escapeHtml(p ? p.name : '')} · ${c.errors} error(s) in the head revision · the red pill beside its name is this</span>
            <div class="flex-1"></div>
            <button data-ec-asset-copy class="ec-act" title="Copy this asset's error lines - the same lines the repair prompt is built from">COPY PROBLEMS</button>
            <button data-ec-asset-report class="ec-act" title="Open the REPORT tab - the full compiler output">GO TO REPORT</button>
          </div>
          ${lines.length ? `<div class="ec-detail mt-1">${escapeHtml(lines.join('\n'))}</div>` : ''}
        </div>`;
    }
    return html;
  }

  function ecWireScopedSections() {
    const body = document.getElementById('ec-body');
    if (!body) return;
    body.querySelectorAll('[data-ec-fixfolder]').forEach(b =>
      b.addEventListener('click', () => { errorCenter.minimize(); bwOpen('fix', b.dataset.ecFixfolder || ''); }));
    body.querySelectorAll('[data-ec-fixall]').forEach(b =>
      b.addEventListener('click', () => { errorCenter.minimize(); bwOpen('fix', ''); }));
    body.querySelectorAll('[data-ec-errs-open]').forEach(b =>
      b.addEventListener('click', async () => { errorCenter.minimize(); await openAsset(b.dataset.ecErrsOpen); }));
    const cl = body.querySelector('[data-ec-copylist]');
    if (cl) cl.addEventListener('click', async () => {
      try {
        const lib = (typeof ERRS !== 'undefined') ? ERRS : { assets: [], folders: [], total: 0 };
        const assets = (lib.assets || []).filter(b => b.errors > 0);
        const lines = assets.map(b =>
          `${b.name} (${(b.track || '?').toUpperCase()} · ${b.errors} error${b.errors === 1 ? '' : 's'}${b.folder ? ' · ' + b.folder + '/' : ''})`);
        await copyTextRobust([
          `DESIGNBRIDGE STUDIO - ${lib.total || assets.length} error(s) across ${assets.length} asset(s), ${(lib.folders || []).length} folder(s)`,
          ...lines,
        ].join('\n'));
        copyResultToast('clipboard', 'PROBLEMS LIST COPIED', `${assets.length} asset(s) with errors - paste it wherever it needs to go.`);
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    const ac = body.querySelector('[data-ec-asset-copy]');
    if (ac) ac.addEventListener('click', async () => {
      const c = ecActiveCommit();
      if (!c) return;
      const lines = String(c.report || '').split('\n').filter(l => /error/i.test(l));
      try {
        await copyTextRobust([
          `DESIGNBRIDGE STUDIO - the open asset's compile problems (${c.errors} error(s)):`,
          ...lines,
        ].join('\n'));
        copyResultToast('clipboard', 'PROBLEMS COPIED', `${lines.length} error line(s) - paste them to your AI.`);
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    const ar = body.querySelector('[data-ec-asset-report]');
    if (ar) ar.addEventListener('click', () => {
      errorCenter.minimize();
      try { switchRightTab('report'); } catch {}
    });
  }

  function ecPaint() {
    const root = document.getElementById('error-center');
    if (!root) return;
    const body = root.querySelector('#ec-body');
    const view = root.querySelector('#ec-view');
    const mute = root.querySelector('#ec-mute');
    const sub = root.querySelector('#ec-sub');
    if (view) view.textContent = ecState.view === 'live' ? 'HISTORY' : 'LIVE';
    if (mute) {
      mute.textContent = ecState.muted ? 'MUTED' : 'MUTE';
      mute.classList.toggle('ec-mini-on', ecState.muted);
    }
    if (sub) sub.textContent = ecState.view === 'live'
      ? `${ecState.entries.length} live · errors stay here until you dismiss them`
      : `${ecState.history.length} past error(s) · kept for reference`;
    const lc = root.querySelector('#ec-live-count');
    if (lc) lc.textContent = ecState.view === 'live'
      ? `${ecState.entries.length} LIVE` : `${ecState.history.length} KEPT`;
    const rows = ecVisible();
    // (2026.12.17-4) THE SCOPED SECTIONS, above the runtime journal -
    // "the project error needs to be put at the project stuff and so
    // on": LIBRARY (failing head revisions, per folder and per asset,
    // with the fix rounds) and THIS ASSET (the open asset's own compile
    // problems, with the copy door). Live view only - HISTORY is the
    // runtime journal's own past.
    const sections = ecState.view === 'live' ? (ecScopedSectionsHtml() || '') : '';
    body.innerHTML = sections + (rows.length
      ? rows.map((e, i) => ecEntryHtml(e, ecState.entries.indexOf(e) >= 0 && ecState.view === 'live'
          ? ecState.entries.indexOf(e) : i)).join('')
      : (sections ? '' : `<div class="ec-empty">
           <span class="material-symbols-outlined text-[20px] text-zinc-700">verified</span>
           <div class="font-mono text-[10px] text-zinc-500">${ecState.view === 'live' ? 'No live errors. Everything dismissed is in HISTORY.' : 'Nothing in the history yet.'}</div>
         </div>`));
    ecWireScopedSections();
    body.querySelectorAll('[data-ec-copy]').forEach(b => b.addEventListener('click', async () => {
      const e = ecState.view === 'live' ? ecState.entries[Number(b.dataset.ecCopy)]
                                        : ecState.history[Number(b.dataset.ecCopy)];
      if (!e) return;
      try {
        await copyTextRobust(ecFormat(e));
        copyResultToast('clipboard', 'ERROR COPIED', 'Title, time, source and detail - paste it to your AI.');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    }));
    body.querySelectorAll('[data-ec-goto]').forEach(b => b.addEventListener('click', () => {
      const e = ecState.view === 'live' ? ecState.entries[Number(b.dataset.ecGoto)]
                                        : ecState.history[Number(b.dataset.ecGoto)];
      if (!e) return;
      ecGoTo(e);
    }));
    body.querySelectorAll('[data-ec-fix]').forEach(b => b.addEventListener('click', () => {
      const e = ecState.view === 'live' ? ecState.entries[Number(b.dataset.ecFix)]
                                        : ecState.history[Number(b.dataset.ecFix)];
      if (e && typeof e.fixPaste === 'function') {
        try { e.fixPaste(); } catch (err) { toast('PASTE DOOR FAILED', err.message, 'err'); }
      }
    }));
    body.querySelectorAll('[data-ec-dismiss]').forEach(b => b.addEventListener('click', () => {
      const e = ecState.entries[Number(b.dataset.ecDismiss)];
      if (e) { ecToHistory(e); ecState.entries = ecState.entries.filter(x => x !== e); }
      ecSave(); errorCenter.paint();
    }));
    body.querySelectorAll('[data-ec-del]').forEach(b => b.addEventListener('click', () => {
      ecState.history.splice(Number(b.dataset.ecDel), 1);
      ecSave(); errorCenter.paint();
    }));
  }

  function ecGoTo(e) {
    if (typeof e.goto === 'function') {
      try { e.goto(); return; } catch (err) { toast('CANNOT REOPEN', err.message, 'err'); return; }
    }
    const opener = e.surfaceId && DB_TAB_OPENERS ? DB_TAB_OPENERS[e.surfaceId] : null;
    const fn = opener && window[opener];
    if (typeof fn === 'function') {
      try { fn(); return; } catch { /* fall through */ }
    }
    toast('NO DIRECT WAY BACK',
      `This error came from ${e.source || 'a surface the studio cannot reopen by itself'} - open it the usual way.`, 'warn');
  }

  function ecToHistory(e) {
    e.dismissedAt = new Date().toISOString();
    ecState.history.unshift(e);
    if (ecState.history.length > EC_MAX_HISTORY) ecState.history.length = EC_MAX_HISTORY;
  }

  function ecPaintBadge() {
    const pill = document.getElementById('error-center-btn');
    if (!pill) return;
    // (2026.12.17-4) ONE COUNT, EVERY SCOPE: runtime entries (live, this
    // file) + the library's failing head revisions (ERRS census). The
    // title breaks the number down so the pill never has to.
    const lib = (typeof ERRS !== 'undefined' && ERRS && ERRS.total > 0) ? ERRS.total : 0;
    const n = ecState.entries.length + lib;
    pill.classList.toggle('hidden', n === 0);
    pill.classList.toggle('flex', n > 0);
    const c = document.getElementById('error-center-count');
    if (c) c.textContent = String(n);
    pill.title = n === 0
      ? 'ERRORS — every scope, one drawer: runtime failures, failing head revisions (the library), and the open asset\'s compile problems.'
      : `${n} error(s) — ${ecState.entries.length} runtime · ${lib} library. Click: every scope, every fix door.`;
    pill.className = pill.className
      .replace(/bg-(red|white)\/\[?\.?[0-9]+\]?/, n > 0 ? 'bg-red-500/15' : 'bg-white/[0.06]')
      .replace(/text-(red|zinc)-[0-9]+/, n > 0 ? 'text-red-200' : 'text-zinc-300')
      .replace(/border-(red|white)\/[0-9]+/, n > 0 ? 'border-red-400/40' : 'border-white/15');
    if (n > 0) pill.classList.add('animate-modal-in');
    else pill.classList.remove('animate-modal-in');
  }

  /* ===================================================================
   * THE PUBLIC API
   * =================================================================== */
  const errorCenter = {
    report(opts) {
      const o = opts || {};
      const surface = ecCurrentSurface();
      const e = {
        id: 'ec' + (++ecState.seq),
        title: String(o.title || 'ERROR').slice(0, 120),
        detail: String(o.detail || '').slice(0, 8000),
        source: String(o.source || surface.label || 'studio').slice(0, 120),
        surfaceId: o.surfaceId || surface.id || '',
        goto: o.goto || null,
        fixPaste: o.fixPaste || null,
        tone: o.tone === 'warn' ? 'warn' : 'err',
        at: new Date().toISOString(),
        atTs: Date.now(),
      };
      // One entry per identical title+detail burst: a failing loop can
      // fire the same error twenty times a second - keep ONE and bump it.
      const twin = ecState.entries.find(x =>
        x.title === e.title && x.detail === e.detail && x.source === e.source);
      if (twin) { twin.atTs = e.atTs; twin.at = e.at; twin.count = (twin.count || 1) + 1; }
      else ecState.entries.push(e);
      if (ecState.entries.length > 40) {
        ecToHistory(ecState.entries.shift());
      }
      ecSave();
      errorCenter.paint();
      if (!ecState.muted) errorCenter.open();
      return e;
    },
    open() {
      const root = ecDom();
      root.classList.add('ec-open');
      // (2026.12.17-4) the LIBRARY section reads the census - force a
      // fresh one so the drawer never opens on a 12s-old number.
      if (typeof refreshErrorsBadge === 'function') { try { refreshErrorsBadge(true); } catch {} }
      errorCenter.paint();
    },
    minimize() {
      const root = document.getElementById('error-center');
      if (root) root.classList.remove('ec-open');
    },
    toggle() {
      const root = ecDom();
      const opening = !root.classList.contains('ec-open');
      root.classList.toggle('ec-open');
      if (opening && typeof refreshErrorsBadge === 'function') { try { refreshErrorsBadge(true); } catch {} }
      errorCenter.paint();
    },
    paint() { ecPaint(); ecPaintBadge(); },
    get entries() { return ecState.entries; },
    get history() { return ecState.history; },
  };
  window.errorCenter = errorCenter;

  /* ===================================================================
   * TOTAL COVERAGE.
   * 1) toast(..., 'err') - every error site, already written, feeds the
   *    center with no per-caller change. 'warn' notes are recorded in
   *    the history (they are advisories, not failures).
   * 2) window.onerror / unhandledrejection - the errors that used to
   *    die in the console.
   * =================================================================== */
  const _ecToast = toast;
  toast = function (title, detail = '', tone = 'neutral') {
    if (tone === 'err') {
      errorCenter.report({ title: title || 'ERROR', detail: detail || '' });
    } else if (tone === 'warn') {
      errorCenter.report({ title: title || 'NOTE', detail: detail || '', tone: 'warn' });
    }
    return _ecToast(title, detail, tone);
  };

  window.addEventListener('error', ev => {
    if (!ev || !ev.message) return;
    const where = ev.filename ? `${String(ev.filename).split('/').pop()}:${ev.lineno || '?'}` : '';
    errorCenter.report({
      title: 'SCRIPT ERROR',
      detail: `${ev.message}${where ? `\n(${where})` : ''}`,
      source: where || 'page',
    });
  });
  window.addEventListener('unhandledrejection', ev => {
    const r = (ev && ev.reason) || {};
    errorCenter.report({
      title: 'PROMISE REJECTED',
      detail: `${r.message || String(r)}${r.stack ? '\n' + String(r.stack).split('\n').slice(1, 4).join('\n') : ''}`,
      source: 'page',
    });
  });

  /* ===================================================================
   * THE COMMANDS - the palette carries the doors, so the center and
   * its history are reachable the way everything else is.
   * =================================================================== */
  if (typeof commands === 'function') {
    const _ecCommands = commands;
    commands = function () {
      const base = _ecCommands.apply(this, arguments);
      base.push(
        { label: 'ERROR CENTER — every error, kept until dismissed (copy / go to source / paste the fix)', kbd: '', icon: 'bug_report',
          run: () => errorCenter.open() },
        { label: 'CONTROLS — every key and gesture, searchable, scene keys remappable', kbd: '', icon: 'keyboard_command_key',
          run: () => { if (typeof openControls === 'function') openControls(); } },
      );
      return base;
    };
  }

  /* First paint (restored entries from a previous session show up).
   * (2026.12.17-4) ecDom() runs NOW, not on first open: the ONE errors
   * pill has to exist in the header before any error lands, because the
   * library census (71-errors-badge.js) paints it through paint() - a
   * lazily-created pill would leave a failing library invisible until
   * some runtime error happened to create it. The drawer itself stays
   * closed (it only opens with .ec-open). */
  ecDom();
  errorCenter.paint();
