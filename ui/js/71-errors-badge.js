/* =====================================================================
 * DesignBridge Studio - 71-errors-badge.js
 * THE ERRORS BADGE - the count, at every scope, one click from a fix.
 *
 * 'The number of errors on the top' - the header now carries the studio's
 * failing head revisions as a red pill. Click it: the panel counts errors
 * per folder and per asset (the same counts the repair prompt is built
 * from), and every row is one click from the round that fixes it - one
 * asset, one folder, or the whole studio.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const ERRS = { total: -1, assets: [], folders: [], at: 0 };

  /* The pill in the header. Hidden when the library is clean; amber when
   * it is only warnings-grade (1 error); red as it grows. (2026.12.5-1) It
   * is inserted in the MIDDLE strip, right before the search door - it is
   * a status, it belongs with the status cluster. It used to be injected
   * at the end of the pinned left cluster, the widest never-shrinking pill
   * on the bar, which is how it ended up painted over the search bar on
   * full windows: the middle strip absorbs a cramped bar, and the element
   * next to it is the one that pays. */
  (function buildErrorsBadge() {
    const pill = document.createElement('button');
    pill.id = 'errors-badge';
    pill.className = 'hidden items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 font-mono text-[11px] font-bold text-red-200 tactile-btn shrink-0';
    pill.title = 'Failing head revisions, studio-wide. Click: per-folder and per-asset counts, and the rounds that fix them.';
    pill.innerHTML = '<span class="material-symbols-outlined text-[13px]">error</span>'
      + '<span id="errors-badge-count">0</span>'
      + '<span class="hidden min-[1600px]:inline text-[9.5px] font-semibold opacity-80">ERRORS</span>';
    pill.addEventListener('click', openErrorsPanel);
    const host = document.getElementById('cmd-k-btn');
    if (host && host.parentElement) host.parentElement.insertBefore(pill, host);
  })();

  async function refreshErrorsBadge(force) {
    if (!API.LIVE) return;
    // Throttled: the badge follows the library, it does not need to win a
    // race with it. 12s, or forced when the panel opens.
    const now = Date.now();
    if (!force && now - ERRS.at < 12000) return;
    ERRS.at = now;
    try {
      const r = await apiCall('/api/errors', { method: 'GET' }, true);
      ERRS.total = r.total || 0;
      ERRS.assets = r.assets || [];
      ERRS.folders = r.folders || [];
    } catch { return; }
    paintErrorsBadge();
    const panel = document.getElementById('errors-panel-body');
    if (panel && !document.getElementById('errors-modal').classList.contains('hidden')) {
      paintErrorsPanel();
    }
  }

  function paintErrorsBadge() {
    const pill = document.getElementById('errors-badge');
    if (!pill) return;
    const n = Math.max(0, ERRS.total);
    pill.classList.toggle('hidden', n === 0);
    pill.classList.toggle('flex', n > 0);
    const c = document.getElementById('errors-badge-count');
    if (c) c.textContent = String(n);
    pill.className = pill.className.replace(/bg-(red|amber)-500\/15/, n > 3 ? 'bg-red-500/15' : 'bg-amber-500/15')
      .replace(/border-(red|amber)-400\/40/, n > 3 ? 'border-red-400/40' : 'border-amber-400/40')
      .replace(/text-(red|amber)-200/, n > 3 ? 'text-red-200' : 'text-amber-200');
  }

  /* ------------------------------------------------------------------ *
   * The panel: the studio, the folders, the assets, and the doors.
   * ------------------------------------------------------------------ */
  function errorsDom() {
    let root = document.getElementById('errors-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'errors-modal';
    root.className = 'hidden fixed inset-0 z-[131] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="glass-pod-panel w-full max-w-2xl max-h-[88vh] rounded-[24px] p-5 flex flex-col gap-3 animate-modal-in relative">
        <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent"></div>
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-7 h-7 rounded-lg bg-red-500/15 border border-red-400/30 flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined text-[15px] text-red-300">error</span>
            </div>
            <div class="min-w-0">
              <h2 class="font-mono text-xs font-bold text-white" id="errors-title">ERRORS</h2>
              <p class="font-mono text-[10.5px] text-zinc-400 truncate" id="errors-sub">every failing head revision, counted at every scope</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button class="px-3 py-1.5 rounded-full bg-white/[0.12] hover:bg-white/[0.2] border border-white/20 font-mono text-[10px] font-bold text-zinc-100 tactile-btn" id="errors-copy-list" title="Copy every broken asset with its error lines - the same lines the fix prompt is built from">COPY THE LIST</button>
            <button class="px-3 py-1.5 rounded-full bg-amber-400/90 hover:bg-amber-300 font-mono text-[10px] font-bold text-black tactile-btn" id="errors-fix-all" title="One repair prompt for every broken asset in the studio">FIX EVERYTHING</button>
            <button class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn" id="errors-close">
              <span class="material-symbols-outlined text-[15px]">close</span>
            </button>
          </div>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-3" id="errors-panel-body"></div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) errorsClose(); });
    root.querySelector('#errors-close').addEventListener('click', errorsClose);
    // (2026.12.6-6) COPY THE LIST - the error handover without a round:
    // every broken asset with its [ERROR] lines, the same scan the batch
    // fix prompt is built from. The fix prompt door below stays as is.
    root.querySelector('#errors-copy-list').addEventListener('click', async () => {
      try {
        const ERRS2 = await (await fetch('/api/errors')).json();
        const assets = (ERRS2.assets || []).filter(b => b.errors > 0);
        const folders = ERRS2.folders || [];
        const lines = assets.map(b =>
          `${b.name} (${(b.track || '?').toUpperCase()} · ${b.errors} error${b.errors === 1 ? '' : 's'}${b.folder ? ' · ' + b.folder + '/' : ''})`);
        const text = [
          `DESIGNBRIDGE STUDIO - ${ERRS2.total || assets.length} error(s) across ${assets.length} asset(s), ${folders.length} folder(s)`,
          ...lines,
          '',
          'Per-asset error lines: open the asset, REPORT tab, COPY PROBLEMS.',
        ].join('\n');
        await copyTextRobust(text);
        copyResultToast('clipboard', 'PROBLEMS LIST COPIED', `${assets.length} asset(s) with errors - paste it wherever it needs to go.`);
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    root.querySelector('#errors-fix-all').addEventListener('click', () => {
      errorsClose();
      bwOpen('fix', '');
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) errorsClose();
    });
    return root;
  }

  function errorsClose() {
    const root = document.getElementById('errors-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  async function openErrorsPanel() {
    const root = errorsDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    await refreshErrorsBadge(true);
    paintErrorsPanel();
  }

  function paintErrorsPanel() {
    const body = document.getElementById('errors-panel-body');
    if (!body) return;
    const n = Math.max(0, ERRS.total);
    document.getElementById('errors-title').textContent =
      n ? `${n} ERROR${n === 1 ? '' : 'S'}` : 'NO ERRORS';
    if (!n) {
      body.innerHTML = `<div class="flex items-center gap-2 py-6 justify-center">
        <span class="material-symbols-outlined text-[16px] text-emerald-300">verified</span>
        <span class="font-mono text-[11px] text-emerald-200">Every head revision in the studio compiles.</span>
      </div>`;
      return;
    }
    const folderRows = (ERRS.folders || []).map(f => `
      <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
        <span class="material-symbols-outlined text-[12px] text-zinc-500 shrink-0">folder</span>
        <span class="font-mono text-[10px] text-zinc-200 truncate flex-1">${escapeHtml(f.folder)}</span>
        <span class="font-mono text-[9px] text-zinc-500 shrink-0">${f.assets} asset(s)</span>
        <span class="font-mono text-[9.5px] font-bold text-red-300 shrink-0">${f.errors} err</span>
        <button class="px-2 py-0.5 rounded-full bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/40 font-mono text-[8.5px] font-bold text-amber-200 tactile-btn shrink-0" data-errs-fixfolder="${escapeHtml(f.folder === '(unfiled)' ? '' : f.folder)}">FIX FOLDER</button>
      </div>`).join('');
    const assetRows = (ERRS.assets || []).slice(0, 60).map(a => `
      <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.02] border border-white/[0.05]">
        <button class="font-mono text-[10px] text-zinc-200 hover:text-white truncate flex-1 text-left tactile-btn" data-errs-open="${escapeHtml(a.id)}" title="Open this asset">${escapeHtml(a.name)}</button>
        <span class="font-mono text-[8.5px] text-zinc-600 shrink-0">${escapeHtml(a.folder || 'unfiled')} · ${escapeHtml(a.track)}${a.tag ? ' · ' + escapeHtml(a.tag) : ''}</span>
        <span class="font-mono text-[9.5px] font-bold ${a.errors > 2 ? 'text-red-300' : 'text-amber-300'} shrink-0">${a.errors} err</span>
      </div>`).join('');
    body.innerHTML = `
      <div>
        <div class="font-mono text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">BY FOLDER — the repair rounds run per folder</div>
        <div class="flex flex-col gap-1">${folderRows}</div>
      </div>
      <div>
        <div class="font-mono text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">BY ASSET — click one to open it where its report lives</div>
        <div class="flex flex-col gap-1">${assetRows}</div>
        ${(ERRS.assets || []).length > 60
          ? `<div class="font-mono text-[9px] text-zinc-600 pt-1">…and ${(ERRS.assets || []).length - 60} more. FIX EVERYTHING compiles them all into rounds.</div>` : ''}
      </div>`;
    body.querySelectorAll('[data-errs-fixfolder]').forEach(b =>
      b.addEventListener('click', () => { errorsClose(); bwOpen('fix', b.dataset.errsFixfolder || ''); }));
    body.querySelectorAll('[data-errs-open]').forEach(b =>
      b.addEventListener('click', async () => {
        errorsClose();
        await openAsset(b.dataset.errsOpen);
      }));
  }

  /* The badge follows the library: every full repaint re-checks it
   * (throttled), so a compile that breaks something turns the pill red
   * without anyone asking. The same repaint refreshes the provenance map
   * the revision rail reads its 'Ⓐ by <model>' chips from. */
  const PROV = { byAsset: {}, at: 0 };
  async function refreshProvenanceMap() {
    if (!API.LIVE) return;
    const now = Date.now();
    if (now - PROV.at < 45000) return;
    PROV.at = now;
    try {
      const r = await apiCall('/api/sources', { method: 'GET' }, true);
      const map = {};
      ((r.assets || []).forEach(a => { map[a.id] = a.sources || []; }));
      PROV.byAsset = map;
    } catch { /* the chips are optional decoration */ }
  }

  /** Which AI's stamp was active when a revision landed: the latest
   *  provenance entry at or before that moment (the one before it,
   *  when the moment precedes them all - a revision older than every
   *  stamp belongs to nobody). */
  function provenanceAt(pid, createdAt) {
    const rows = PROV.byAsset[pid];
    if (!rows || !rows.length || !createdAt) return null;
    const t = String(createdAt);
    let best = null;
    rows.forEach(r => { if (r.at && String(r.at) <= t) best = r; });
    return best;
  }
  window.provenanceAt = provenanceAt;

  const _errsRenderAll = renderAll;
  renderAll = function (...args) {
    const out = _errsRenderAll.apply(this, args);
    refreshErrorsBadge(false);
    refreshProvenanceMap();
    return out;
  };
