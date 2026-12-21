/* =====================================================================
 * DesignBridge Studio - 117-recents.js
 * (2026.12.21-1) THE CHANGED-SINCE-YOU-LEFT SHELF.
 *
 * "Where did I leave off?" had no answer at the library surface: the
 * only recents signals were a 30-second NEW dot and a manual sort. A
 * reload, an overnight automation round, a machine switch - and the
 * operator had to KNOW what to look for.
 *
 * One line, above the tree, from data the page already has: this
 * browser stamps its last visit (localStorage), and every asset whose
 * fresh touch (updatedAt) is newer than that stamp is listed here -
 * name, age, one click to open. The stamp moves the moment the shelf
 * is dismissed or the next boot runs, so the shelf only ever says
 * "since you were last HERE".
 * ===================================================================== */
'use strict';

  const LAST_VISIT_KEY = 'db.lastVisit.v1';

  function stampLastVisit() {
    try { localStorage.setItem(LAST_VISIT_KEY, String(Date.now())); } catch {}
  }
  window.__stampLastVisit = stampLastVisit;

  function readLastVisit() {
    try { return parseInt(localStorage.getItem(LAST_VISIT_KEY) || '0', 10) || 0; }
    catch { return 0; }
  }

  function ageLabel(ms) {
    const s = Math.max(1, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return `${s}s`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h}h`;
    return `${Math.round(h / 24)}d`;
  }

  function changedSinceLastVisit() {
    const stamp = readLastVisit();
    if (!stamp) return [];
    const rows = [];
    const seen = new Set();
    for (const pid of Object.keys(state.projects || {})) {
      const p = state.projects[pid];
      if (!p || seen.has(p.name)) continue;
      const upd = p.updatedAt ? Date.parse(p.updatedAt) : (p.updated || 0);
      if (!upd) continue;
      if (upd > stamp) {
        seen.add(p.name);
        rows.push({ id: pid, name: p.name, folder: p.folder || '', at: upd, track: p.track || '' });
      }
    }
    rows.sort((a, b) => b.at - a.at);
    return rows;
  }

  let _shelfDismissed = false;

  function paintRecentsShelf() {
    const host = document.getElementById('recents-shelf');
    if (!host) return;
    if (_shelfDismissed) { host.innerHTML = ''; host.hidden = true; return; }
    const rows = changedSinceLastVisit().slice(0, 12);
    if (!rows.length) { host.innerHTML = ''; host.hidden = true; return; }
    host.hidden = false;
    const n = changedSinceLastVisit().length;
    host.innerHTML = `
      <div class="px-2 py-2 rounded-xl bg-emerald-400/[0.06] border border-emerald-400/20 flex flex-col gap-1.5">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[13px] text-emerald-300">update</span>
          <span class="font-mono text-[10.5px] font-semibold text-emerald-200 uppercase tracking-wider truncate">
            ${n} changed since you left</span>
          <span class="flex-1"></span>
          <button id="recents-dismiss" class="w-5 h-5 rounded-full bg-white/[0.06] hover:bg-white/[0.16] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Dismiss for this visit">
            <span class="material-symbols-outlined text-[12px]">close</span>
          </button>
        </div>
        <div class="flex flex-wrap gap-1">
          ${rows.map(r => `<button data-open-rec="${r.id}" title="${r.folder ? r.folder + ' · ' : ''}touched ${ageLabel(r.at)} ago"
            class="px-1.5 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.16] border border-white/10 font-mono text-[10px] text-zinc-200 hover:text-white tactile-btn max-w-[9.5rem] truncate">
            ${r.name}<span class="text-zinc-500"> · ${ageLabel(r.at)}</span></button>`).join('')}
          ${n > rows.length ? `<span class="px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 self-center">+${n - rows.length} more</span>` : ''}
        </div>
      </div>`;
    host.querySelector('#recents-dismiss').addEventListener('click', () => {
      _shelfDismissed = true;
      stampLastVisit();          // dismissed = "seen"; the next visit starts fresh
      paintRecentsShelf();
    });
    host.querySelectorAll('[data-open-rec]').forEach(b => b.addEventListener('click', () => {
      const pid = b.dataset.openRec;
      if (typeof openAsset === 'function') openAsset(pid);
      else { state.activeProjectId = pid; renderAll(); rebuildStage(); refreshPromptPreview().catch(() => {}); }
    }));
  }
  window.__recentsShelf = paintRecentsShelf;

  /* repaint whenever the library refreshes (a mutation may touch assets,
   * and the shelf must not outlive its own truth): renderAll is the one
   * door every library change runs through, wrapped here the way the
   * perf recorder wraps rebuildStage. A light debounce keeps it cheap. */
  let _shelfTimer = null;
  let _renderWrapped = false;
  function _wrapRenderAll() {
    if (_renderWrapped || typeof window.renderAll !== 'function') return;
    _renderWrapped = true;
    const orig = window.renderAll;
    window.renderAll = function () {
      const r = orig.apply(this, arguments);
      if (!_shelfTimer) _shelfTimer = setTimeout(() => { _shelfTimer = null; paintRecentsShelf(); }, 60);
      return r;
    };
  }
  _wrapRenderAll();
  paintRecentsShelf();
