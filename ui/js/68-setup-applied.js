/* =====================================================================
 * DesignBridge Studio - 68-setup-applied.js
 * THE SETUP TAB'S TWO NEW CARDS: WHAT APPLIES NOW, and the ANIMATION
 * LOCK.
 *
 * WHAT APPLIES NOW answers "which style lock is being applied to this
 * model?" with the resolved ladder instead of three separate editing
 * cards: every scope that covers the open asset, which of them set a
 * lock, which one wins (inner over outer), the folder's style budget,
 * and the animation lock the compile report judges against. It reads
 * the same /api/locks and /api/scopes data the prompt itself uses, so
 * the card and the prompt can never disagree.
 *
 * The ANIMATION LOCK card is the SETUP home for what used to live only
 * inside the ANIMATE dialog: the required clip set per scope (studio or
 * any folder), each clip with the description the AI must obey. Same
 * endpoints, same data - now discoverable from the page whose job is
 * "set these once".
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * WHAT APPLIES NOW
   * ------------------------------------------------------------------ */
  let _appliedSeq = 0;

  async function renderAppliedCard() {
    const host = document.getElementById('applied-body');
    if (!host) return;
    const p = getActiveProject();
    if (!p) {
      host.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">open an asset to see what it is held to.</div>';
      return;
    }
    const seq = ++_appliedSeq;
    host.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">reading the scopes…</div>';
    let locks = [], scopes = [], resolved = null, scopeRows = [];
    try {
      const r = await apiCall('/api/locks', {
        method: 'POST',
        body: JSON.stringify({ projectId: p.id, fallback: state.settings.styleLock || '' }),
      });
      locks = r.locks || []; scopes = r.scopes || []; resolved = r.resolved || null;
    } catch { /* offline: the card says so */ }
    try {
      const s = await apiCall('/api/scopes', {
        method: 'POST', body: JSON.stringify({ projectId: p.id }) });
      scopeRows = (s && s.settings) || [];
    } catch { scopeRows = state.scopeSettings || []; }
    if (seq !== _appliedSeq) return;   // a newer refresh superseded this one

    const lockByScope = {};
    locks.forEach(l => { lockByScope[l.scope] = l.body || ''; });
    const labelFor = sc => {
      if (!sc) return 'studio';
      if (sc.startsWith('dir:')) return sc.slice(4);
      if (sc.startsWith('prj:')) {
        const w = (state.workspaces || []).find(x => 'prj:' + x.id === sc);
        return w ? w.name : 'project';
      }
      return sc;
    };
    // The ladder, outer to inner. Which levels SET a lock is the story;
    // the innermost set level is the one the prompt carries.
    const chain = (scopes && scopes.length ? scopes : ['']).slice();
    const setOnes = chain.filter(sc => (lockByScope[sc] || '').trim());
    const winner = setOnes[setOnes.length - 1];

    const lockChips = chain.map((sc, i) => {
      const set = !!(lockByScope[sc] || '').trim();
      const isWinner = set && sc === winner;
      return `<span class="px-1.5 py-0.5 rounded-full font-mono text-[9px] font-semibold border ${
        isWinner ? 'bg-amber-400/20 text-amber-200 border-amber-400/40'
                 : set ? 'bg-white/[0.08] text-zinc-200 border-white/[0.18]'
                       : 'bg-white/[0.02] text-zinc-600 border-white/[0.06]'}"
        title="${isWinner ? 'the level that wins' : set ? 'layers on top of the outer levels' : 'covers this asset, sets nothing'}"
        >${escapeHtml(labelFor(sc))}${set ? ' •' : ''}</span>`
        + (i < chain.length - 1 ? '<span class="material-symbols-outlined text-[11px] text-zinc-600">chevron_right</span>' : '');
    }).join('');

    const lockText = (resolved && resolved.text) || '';
    const styleScope = (scopeRows || []).find(r => r.key === 'style' && r.scope === (
      [...chain].reverse().find(sc => (r.scope === sc)) || ''));

    // The animation lock that covers the open asset, as the compile
    // report would judge it.
    let anim = { clips: [] };
    try {
      anim = await apiCall('/api/anim-lock', {
        method: 'POST', body: JSON.stringify({ projectId: p.id }) });
    } catch { /* none */ }
    if (seq !== _appliedSeq) return;

    const folder = p.folder || '';
    host.innerHTML = `
      <div class="flex items-center gap-2 min-w-0 flex-wrap">
        <span class="material-symbols-outlined text-[13px] text-zinc-400 shrink-0">folder_open</span>
        <span class="font-mono text-[10px] text-zinc-300 truncate">${escapeHtml(p.name)}</span>
        <span class="font-mono text-[9px] text-zinc-500 truncate">${escapeHtml(folder ? folder + '/' : 'unfiled')}</span>
      </div>
      <div class="flex flex-col gap-1 min-w-0">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Style lock ladder</span>
        <div class="flex items-center gap-1 flex-wrap">${lockChips}</div>
        ${lockText
          ? `<div class="font-mono text-[9px] text-zinc-400 leading-snug pt-0.5" title="${escapeHtml(lockText)}">${
              escapeHtml(lockText.split('\n')[0].slice(0, 96))}${lockText.split('\n')[0].length > 96 ? '…' : ''}</div>`
          : '<div class="font-mono text-[9px] text-zinc-600">nothing locked — style is free</div>'}
      </div>
      <div class="flex flex-col gap-1 min-w-0">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Shape budget</span>
        <div class="font-mono text-[9.5px] text-zinc-300">${
          styleScope && styleScope.value
            ? `cx ${styleScope.value.complexity}/5 · ${styleScope.value.detail} · ${styleScope.value.proportions}`
              + ` <span class="text-zinc-500">— from ${escapeHtml(labelFor(styleScope.scope))}</span>`
            : `the asset's own (cx ${activeStyle().complexity}/5 · ${activeStyle().detail})`
              + ' <span class="text-zinc-500">— no scope sets one</span>'}</div>
      </div>
      <div class="flex flex-col gap-1 min-w-0">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Animation lock</span>
        <div class="font-mono text-[9.5px] ${anim && anim.clips && anim.clips.length ? 'text-zinc-300' : 'text-zinc-600'}">${
          anim && anim.clips && anim.clips.length
            ? `${anim.clips.length} clip(s) — ${anim.clips.map(c => c.name).join(', ')}`
              + ` <span class="text-zinc-500">— from ${escapeHtml(anim.fromLabel || 'scope')}</span>`
            : 'none — clips are the brief\'s business'}</div>
      </div>`;
  }

  /* ------------------------------------------------------------------ *
   * THE ANIMATION LOCK CARD (the SETUP home)
   * ------------------------------------------------------------------ */
  let _alScope = '';            // '' = studio, 'dir:PATH' = folder
  let _alClips = [];            // [{name, desc}]
  let _alFolders = [];

  function _alLabel(scope) {
    if (!scope) return 'STUDIO — every folder';
    if (scope.startsWith('dir:')) return 'FOLDER ' + scope.slice(4) + '/';
    return scope;
  }

  function _alPaint() {
    const sel = document.getElementById('setup-animlock-scope');
    const rows = document.getElementById('setup-animlock-rows');
    const sub = document.getElementById('setup-animlock-sub');
    if (!sel || !rows) return;
    const opts = [{ v: '', label: 'STUDIO (every folder)' }]
      .concat(_alFolders.map(f => ({ v: 'dir:' + f, label: 'FOLDER ' + f + '/' })));
    sel.innerHTML = opts.map(o =>
      `<option value="${escapeHtml(o.v)}"${o.v === _alScope ? ' selected' : ''}>${escapeHtml(o.label)}</option>`).join('');
    rows.innerHTML = _alClips.map((c, i) => `
      <div class="flex items-center gap-1.5">
        <input class="w-28 shrink-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-100" value="${escapeHtml(c.name || '')}" placeholder="clip name" data-al-name="${i}"/>
        <input class="flex-1 min-w-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-300" value="${escapeHtml(c.desc || '')}" placeholder="what it must read like — the AI obeys this line" data-al-desc="${i}"/>
        <button class="w-5 h-5 shrink-0 rounded-md bg-red-500/15 hover:bg-red-500/35 text-red-300 flex items-center justify-center tactile-btn" data-al-del="${i}" title="Remove">
          <span class="material-symbols-outlined text-[11px]">close</span>
        </button>
      </div>`).join('')
      || '<div class="font-mono text-[9.5px] text-zinc-600">No clips required yet — add one below.</div>';
    rows.querySelectorAll('[data-al-name]').forEach(el =>
      el.addEventListener('input', () => { _alClips[+el.dataset.alName].name = el.value.trim(); }));
    rows.querySelectorAll('[data-al-desc]').forEach(el =>
      el.addEventListener('input', () => { _alClips[+el.dataset.alDesc].desc = el.value.trim(); }));
    rows.querySelectorAll('[data-al-del]').forEach(el =>
      el.addEventListener('click', () => { _alClips.splice(+el.dataset.alDel, 1); _alPaint(); }));
    if (sub) sub.textContent = _alClips.length
      ? `${_alClips.length} clip(s) · ${_alLabel(_alScope)}`
      : 'the required clips, per scope';
  }

  async function _alLoad(scope) {
    _alScope = scope || '';
    try {
      const r = await apiCall('/api/anim-lock', {
        method: 'POST',
        body: JSON.stringify(_alScope ? { scope: _alScope } : {}),
      });
      _alFolders = r.folders || _alFolders;
      const lock = r.lock || {};
      _alClips = (lock.clips || []).map(c => ({ name: c.name || '', desc: c.desc || '' }));
      document.getElementById('setup-animlock-notes').value = lock.notes || '';
      document.getElementById('setup-animlock-note').textContent =
        lock.clips && lock.clips.length && lock.fromLabel ? 'set at ' + lock.fromLabel : '';
    } catch (err) {
      document.getElementById('setup-animlock-note').textContent = 'could not read: ' + err.message;
    }
    _alPaint();
  }

  function wireSetupAnimLock() {
    const sel = document.getElementById('setup-animlock-scope');
    if (sel) sel.addEventListener('change', () => _alLoad(sel.value));
    const add = document.getElementById('setup-animlock-add');
    if (add) add.addEventListener('click', () => { _alClips.push({ name: '', desc: '' }); _alPaint(); });
    const save = document.getElementById('setup-animlock-save');
    if (save) save.addEventListener('click', async () => {
      const named = _alClips.filter(c => c.name);
      if (!named.length) { toast('NOTHING TO LOCK', 'Add at least one clip with a name.', 'warn'); return; }
      try {
        await apiCall('/api/anim-lock/set', {
          method: 'POST',
          body: JSON.stringify({ scope: _alScope, clips: named,
                                 notes: document.getElementById('setup-animlock-notes').value || '' }),
        });
        toast('ANIMATION LOCK SAVED', `${named.length} clip(s) required in ${_alLabel(_alScope)}`, 'ok');
        _alLoad(_alScope);
        renderAppliedCard();
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
    const clear = document.getElementById('setup-animlock-clear');
    if (clear) clear.addEventListener('click', async () => {
      try {
        await apiCall('/api/anim-lock/clear', {
          method: 'POST', body: JSON.stringify({ scope: _alScope }) });
        toast('ANIMATION LOCK CLEARED', _alLabel(_alScope), 'ok');
        _alLoad(_alScope);
        renderAppliedCard();
      } catch (err) { toast('CLEAR FAILED', err.message, 'err'); }
    });
  }

  /* Boot the two cards when the SETUP tab first exists. The tab panel is
   * in the static HTML, so the wiring can run immediately; the applied
   * card refreshes whenever it is shown or the active asset changes. */
  (function bootSetupCards() {
    wireSetupAnimLock();
    _alLoad('').catch(() => {});
    const refresh = document.getElementById('applied-refresh');
    if (refresh) refresh.addEventListener('click', () => renderAppliedCard());
    // Repaint when the SETUP tab is chosen and when the lock data moves.
    const orig = window.switchRightTab;
    if (typeof orig === 'function') {
      window.switchRightTab = function (tab, silent) {
        const r = orig.call(this, tab, silent);
        if (tab === 'setup') {
          renderAppliedCard();
          // Reload rather than repaint: a fresh paint picks up folders and
          // clips that changed since the last visit, not just re-renders.
          _alLoad(_alScope).catch(() => {});
        }
        return r;
      };
    }
  })();

  /* The prompt engine refreshes the lock data on every compile; the card
   * follows the same bus by refreshing after loadLocks runs. */
  const _origLoadLocks = (typeof loadLocks === 'function') ? loadLocks : null;
  if (_origLoadLocks) {
    loadLocks = async function () {
      await _origLoadLocks.apply(this, arguments);
      renderAppliedCard();
    };
  }
