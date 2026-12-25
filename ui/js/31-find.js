/* =====================================================================
 * DesignBridge Studio - 31-find.js
 * FIND (ctrl/cmd+F) - search assets, folders, source lines.
 *                                            (2026.12.23-6)
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * FIND  (ctrl/cmd + F)
   * The browser's own find searches what happens to be painted, which in a
   * tree with collapsed folders and one asset's revisions loaded is almost
   * nothing. This searches the workspace instead: every model, every
   * revision's tag and label, every folder path, and the source of every
   * revision — with a filter, because "stalker" means different things when
   * you are looking for a model and when you are looking for the line that
   * mentions it.
   * ===================================================================== */
  const FIND_SCOPES = [
    ['all', 'ALL', 'Searching everything'],
    ['models', 'MODELS', 'Model names only'],
    ['versions', 'VERSIONS', 'Revision tags and labels'],
    ['folders', 'FOLDERS', 'Folder paths'],
    ['source', 'SOURCE', 'Inside the design documents'],
  ];
  const findModal = document.getElementById('find-modal');
  let findScope = 'all', findHits = [], findCursor = 0;

  const findIcon = { model: 'view_in_ar', version: 'history', folder: 'folder', source: 'code' };

  function findRun(q) {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const hits = [];
    const want = k => findScope === 'all' || findScope === k;
    const assets = Object.values(state.projects);

    if (want('folders')) {
      folderPaths().forEach(path => {
        if (path.toLowerCase().includes(needle)) {
          hits.push({ kind: 'folder', label: path, sub: `${assetsUnder(path).length} asset(s)`, path });
        }
      });
    }
    if (want('models')) {
      assets.forEach(p => {
        if (p.name.toLowerCase().includes(needle) || p.id.toLowerCase().includes(needle)) {
          hits.push({
            kind: 'model', label: p.name, pid: p.id,
            sub: `${p.folder || 'unfiled'} · ${resolvedTrack(p)} · ${commitCountOf(p)} revision(s)`,
          });
        }
      });
    }
    if (want('versions')) {
      assets.forEach(p => p.commits.forEach(cm => {
        const inTag = (cm.tag || '').toLowerCase().includes(needle);
        const inNote = (cm.note || '').toLowerCase().includes(needle);
        if (inTag || inNote) {
          hits.push({
            kind: 'version', label: `${p.name} · ${cm.tag}`, pid: p.id, cid: cm.id,
            sub: cm.note || '—', bad: cm.status !== 'PASS',
          });
        }
      }));
    }
    if (want('source')) {
      assets.forEach(p => p.commits.forEach(cm => {
        const lines = (cm.dsl || '').split('\n');
        // One hit per revision, at its first matching line: a document that
        // says "stalker" on forty lines is one result, not forty.
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(needle)) {
            hits.push({
              kind: 'source', label: `${p.name} · ${cm.tag}`, pid: p.id, cid: cm.id,
              sub: `line ${i + 1}: ${lines[i].trim().slice(0, 72)}`,
            });
            break;
          }
        }
      }));
    }
    // Exact prefix first, then alphabetical — the thing you typed the start of
    // is almost always the thing you meant.
    const rank = h => (h.label.toLowerCase().startsWith(needle) ? 0 : 1);
    return hits.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label)).slice(0, 60);
  }

  /* How many assets carry only their head revision right now. Version and
   * source searches cover loaded histories; the note says so instead of
   * quietly pretending the library has nothing. */
  function unloadedHistoryCount() {
    return Object.values(state.projects)
      .filter(p => !isProjectLoaded(p) && commitCountOf(p) > 1).length;
  }

  function renderFindScopes() {
    document.getElementById('find-scopes').innerHTML = FIND_SCOPES.map(([k, label]) => {
      const on = k === findScope;
      return `<button class="find-scope px-2 py-0.5 rounded-lg font-mono text-[10px] font-semibold tactile-btn ${
        on ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'}" data-scope="${k}">${label}</button>`;
    }).join('');
    document.querySelectorAll('.find-scope').forEach(b => b.addEventListener('click', () => {
      findScope = b.dataset.scope;
      renderFindScopes();
      renderFindList();
      document.getElementById('find-input').focus();
    }));
    const row = FIND_SCOPES.find(x => x[0] === findScope);
    document.getElementById('find-hint').textContent = row ? row[2] : '';
  }

  function renderFindList() {
    const q = document.getElementById('find-input').value;
    findHits = findRun(q);
    if (findCursor >= findHits.length) findCursor = 0;
    document.getElementById('find-count').textContent =
      q.trim() ? `${findHits.length} hit${findHits.length === 1 ? '' : 's'}` : '—';
    const list = document.getElementById('find-list');
    if (!q.trim()) {
      list.innerHTML = `<div class="px-3 py-6 text-center font-mono text-[10.5px] text-zinc-500">
        Type to search models, revisions, folders and source.</div>`;
      return;
    }
    if (!findHits.length) {
      list.innerHTML = `<div class="px-3 py-6 text-center font-mono text-[10.5px] text-zinc-500">
        Nothing matches “${escapeHtml(q.trim())}”${findScope === 'all' ? '' : ' in this filter'}.</div>`;
      return;
    }
    list.innerHTML = findHits.map((h, i) => `
      <div class="find-row flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl cursor-pointer ${
        i === findCursor ? 'bg-white/[0.12] ring-1 ring-white/30' : 'hover:bg-white/[0.06]'}" data-i="${i}">
        <span class="material-symbols-outlined text-[13px] ${h.bad ? 'text-red-300' : 'text-zinc-400'} shrink-0">${findIcon[h.kind]}</span>
        <div class="flex flex-col min-w-0 flex-1">
          <span class="font-mono text-[11px] font-semibold text-zinc-100 truncate">${escapeHtml(h.label)}</span>
          <span class="font-mono text-[9.5px] text-zinc-500 truncate">${escapeHtml(h.sub)}</span>
        </div>
        <span class="font-mono text-[9px] text-zinc-500 uppercase shrink-0">${h.kind}</span>
      </div>`).join('');
    // Histories load on demand now; say which assets are not searched deep
    // yet instead of letting a thin result imply they hold nothing.
    const unloaded = unloadedHistoryCount();
    if (unloaded && (findScope === 'all' || findScope === 'versions' || findScope === 'source')) {
      list.insertAdjacentHTML('beforeend', `<div class="px-3 pt-2 pb-1 font-mono text-[9px] text-zinc-600 leading-snug">
        ${unloaded} asset${unloaded === 1 ? '' : 's'} still loading history \u2014 open one to include its revisions in this search.</div>`);
    }
    list.querySelectorAll('.find-row').forEach(row => {
      row.addEventListener('click', () => { findCursor = Number(row.dataset.i); findGo(); });
      row.addEventListener('mouseenter', () => {
        findCursor = Number(row.dataset.i);
        list.querySelectorAll('.find-row').forEach((r, i) => {
          r.className = `find-row flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl cursor-pointer ${
            i === findCursor ? 'bg-white/[0.12] ring-1 ring-white/30' : 'hover:bg-white/[0.06]'}`;
        });
      });
    });
    const active = list.querySelector('.find-row.ring-1');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  /** Open whatever the hit points at, and leave the tree showing it. */
  function findGo() {
    const h = findHits[findCursor];
    if (!h) return;
    closeFind();
    if (h.kind === 'folder') {
      // Open every folder on the way down, so the match is actually
      // visible. (2026.12.23-6) A FOCUS could be hiding the match's
      // ancestors entirely - a search result must never land outside
      // the view, so the focus clears here too.
      state.folderFocus = '';
      const segs = h.path.split('/');
      const list = treeToggled();
      segs.forEach((_, i) => {
        const key = segs.slice(0, i + 1).join('/');
        const at = list.indexOf(key);
        if (at >= 0) list.splice(at, 1);
      });
      syncSettings({ treeToggled: list.slice() });
      renderAll();
      toast('FOLDER', `${h.path} · ${h.sub}`);
      return;
    }
    const sameAsset = h.pid === (getActiveProject() || {}).id;
    if (!sameAsset) openAsset(h.pid);
    // A search result always flashes, even if it was already the open asset:
    // the point of the search was to be shown where the thing is.
    revealAsset(h.pid, { flash: true });
    if (h.cid) {
      const jump = () => {
        checkoutCommit(h.cid);
        // Reveal it in the tree too, so the two views agree.
        const key = `asset:${h.pid}`;
        if (!treeOpen(key)) treeToggle(key);
      };
      sameAsset ? jump() : setTimeout(jump, 260);
    }
  }

  function openFind(preset) {
    findModal.classList.remove('hidden'); findModal.classList.add('flex');
    const input = document.getElementById('find-input');
    if (typeof preset === 'string') input.value = preset;
    findCursor = 0;
    renderFindScopes();
    renderFindList();
    input.focus(); input.select();
  }
  function closeFind() { findModal.classList.add('hidden'); findModal.classList.remove('flex'); }

  /* The self-check setup. Everything the model reviews asked for already
   * existed — it was on the wrong side of a copy-paste boundary. This hands
   * the compiler over, with this brief's own numbers filled in. */
  document.getElementById('copy-selfcheck-btn').addEventListener('click', async e => {
    if (!requireServer()) return;
    const btn = e.currentTarget;
    const p = getActiveProject();
    try {
      const r = await apiCall('/api/selfcheck/prompt', {
        method: 'POST',
        body: JSON.stringify({
          projectId: p ? p.id : '',
          kind: resolvedTrack(p),
          style: activeStyle(),
          palette: activeStyleDims && state.promptInfo && state.promptInfo.lock
            ? (state.settings.styleLock || '').match(/#[0-9a-fA-F]{6}/g) || []
            : (state.settings.styleLock || '').match(/#[0-9a-fA-F]{6}/g) || [],
          size: (state.settings.targetSize || '').trim(),
        }),
      });
      await copyTextRobust(r.prompt || '');
      btn.classList.add('bg-emerald-400/20');
      setTimeout(() => btn.classList.remove('bg-emerald-400/20'), 700);
      toast('SELF-CHECK SETUP COPIED',
        'Paste it with the files from selfcheck/ — the model compiles and fixes its own work before answering', 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  });

  document.getElementById('left-sort-btn').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    const cur = state.settings.assetSort || 'name';
    // (2026.12.23-6) the menu SAYS the folders follow: NEWEST/OLDEST/
    // VERSIONS sort the folder rows too (17-wiring.js folderSorter reads
    // each folder's recursive aggregates), so the rows no longer pretend
    // the sort is about files only.
    const SORT_ROW_LABELS = {
      newest: 'NEWEST — files and folders by latest change',
      created: 'OLDEST — files and folders by first created',
      versions: 'VERSIONS — files by count, folders by total revisions',
    };
    openCtxMenu(r.left - 120, r.bottom + 6, [
      ...Object.entries(ASSET_SORTS).map(([k, [label]]) => ({
        label: SORT_ROW_LABELS[k] || label, icon: k === cur ? 'check' : 'sort',
        hint: k === cur ? 'current' : '',
        run: () => { state.settings.assetSort = k; syncSettings({ assetSort: k }); renderAll(); },
      })),
      '-',
      {
        label: state.settings.showDates ? 'HIDE DATES ON CARDS' : 'SHOW DATES ON CARDS',
        icon: 'schedule',
        run: () => {
          state.settings.showDates = !state.settings.showDates;
          syncSettings({ showDates: state.settings.showDates });
          renderAll();
        },
      },
      {
        label: 'FILTER BY DATE…',
        icon: 'calendar_month',
        hint: (typeof dateFilter !== 'undefined' && dateFilter.mode !== 'all') ? 'on' : '',
        run: () => openDateFilterMenu(r.left - 120, r.bottom + 6),
      },
    ], 'SORT BY');
  });
  document.getElementById('left-find-btn').addEventListener('click', () => openFind());
  document.getElementById('find-close').addEventListener('click', closeFind);
  findModal.addEventListener('click', e => { if (e.target === findModal) closeFind(); });
  document.getElementById('find-input').addEventListener('input', () => { findCursor = 0; renderFindList(); });
  document.getElementById('find-input').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); findCursor = Math.min(findCursor + 1, findHits.length - 1); renderFindList(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); findCursor = Math.max(findCursor - 1, 0); renderFindList(); }
    else if (e.key === 'Enter') { e.preventDefault(); findGo(); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const i = FIND_SCOPES.findIndex(x => x[0] === findScope);
      findScope = FIND_SCOPES[(i + (e.shiftKey ? FIND_SCOPES.length - 1 : 1)) % FIND_SCOPES.length][0];
      findCursor = 0;
      renderFindScopes(); renderFindList();
    }
    else if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
  });

  /* ------------------------------------------------------------------
   * (2026.12.23-6) REVEAL MUST BEAT FOCUS. revealAsset (27-ctx-menu.js)
   * opens the folders above an asset and scrolls to its card - and with
   * a FOLDER FOCUS active the card may not be in the DOM at all (focus
   * paints only the focused subtree). The whole point of a reveal is
   * "show me this thing", so every reveal first clears the focus.
   *
   * 27-ctx-menu.js is not this round's file, so the hook is a WRAP, not
   * an edit: this file is the first one after it in the chain, so the
   * global it declares is re-bound here once, and every caller - openAsset
   * (27), findGo (here), revealNewAssets (93), the context menus - gets
   * the focus-clearing behaviour through the one door they all share.
   * The wrapper keeps the original return value; the one renderAll it
   * adds only happens when a focus was actually set (nothing pays the
   * repaint when focus is off).
   * ------------------------------------------------------------------ */
  const _revealAssetOrig = revealAsset;
  revealAsset = function (pid, opts) {
    if (state.folderFocus) {
      state.folderFocus = '';
      renderAll();
    }
    return _revealAssetOrig(pid, opts);
  };


