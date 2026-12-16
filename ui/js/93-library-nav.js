/* =====================================================================
 * DesignBridge Studio - 93-library-nav.js
 * THE LIBRARY NAVIGATOR - search that directs, and the reveal on load.
 *
 * (2026.12.15-2) Two operator demands, one idea: THE FOLDER VIEW IS THE
 * MAP, AND SEARCH IS A FLASHLIGHT - never a bulldozer.
 *
 *   1. "the search bar feature of the side left thing ... should not
 *      just display the thing and remove all - it should keep it as it
 *      is and just show the items surrounding it. Only direct me to it
 *      without removing the others from the view."
 *      -> THE INLINE NAVIGATE BAR: typing highlights the matches IN the
 *         tree with rings, the current match is scrolled to and marked,
 *         everything else stays exactly where it was. Enter/arrow keys
 *         walk the matches, folders un-collapse and chunks expand only
 *         far enough to make the current match visible. Nothing is ever
 *         filtered out of the view. The deep FIND modal (Ctrl+F -
 *         versions, folders, source lines) keeps its own list, and its
 *         result click still reveals inside the tree.
 *
 *   2. "when the thing just loaded, it should direct the view of the
 *      folder to it - like Ctrl+F and everything."
 *      -> revealNewAssets(): every creation path (NEW, intake, plan
 *         runs, batch rounds) lands on afterMutation, which diffs the
 *         library before/after and navigates the tree to the FIRST new
 *         asset - un-collapsed folder, expanded chunk, date filter
 *         cleared if it was hiding the thing, flash ring - so a fresh
 *         asset is never filed into invisibility.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * THE INLINE NAVIGATE BAR
   * ===================================================================== */
  const libSearch = { open: false, q: '', hits: [], cursor: 0, clearedFilterAt: '' };

  function libSearchBuildBar() {
    if (document.getElementById('lib-search-row')) return;
    const bar = document.createElement('div');
    bar.id = 'lib-search-row';
    bar.className = 'hidden items-center gap-1 px-1.5 py-1 rounded-xl bg-black/40 border border-white/[0.12]';
    bar.innerHTML = `
      <span class="material-symbols-outlined text-[13px] text-zinc-500 shrink-0">search</span>
      <input id="lib-search-input" type="text" autocomplete="off" spellcheck="false"
        placeholder="Find in the library — nothing is hidden"
        class="flex-1 min-w-0 bg-transparent font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none" />
      <span id="lib-search-count" class="hidden font-mono text-[9.5px] font-semibold text-zinc-500 shrink-0 tabular-nums px-1"></span>
      <button id="lib-search-prev" title="Previous match (Shift+Enter)" class="w-5 h-5 rounded-md bg-white/[0.06] hover:bg-white/[0.16] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0">
        <span class="material-symbols-outlined text-[13px]">keyboard_arrow_up</span>
      </button>
      <button id="lib-search-next" title="Next match (Enter)" class="w-5 h-5 rounded-md bg-white/[0.06] hover:bg-white/[0.16] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0">
        <span class="material-symbols-outlined text-[13px]">keyboard_arrow_down</span>
      </button>
      <button id="lib-search-close" title="Close the search (Esc)" class="w-5 h-5 rounded-md bg-white/[0.06] hover:bg-white/[0.16] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0">
        <span class="material-symbols-outlined text-[13px]">close</span>
      </button>`;
    // The bar rides directly under the toolbar row of the left pod header,
    // above the selection bar, so it belongs to the tree it navigates.
    const host = document.getElementById('select-bar');
    if (host && host.parentElement) host.parentElement.insertBefore(bar, host);
    const input = bar.querySelector('#lib-search-input');
    input.addEventListener('input', () => { libSearch.q = input.value; libSearchRun(0); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); libSearchStep(e.shiftKey ? -1 : 1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); libSearchStep(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); libSearchStep(-1); }
      else if (e.key === 'Escape') { e.preventDefault(); libSearchClose(); }
    });
    bar.querySelector('#lib-search-prev').addEventListener('click', () => libSearchStep(-1));
    bar.querySelector('#lib-search-next').addEventListener('click', () => libSearchStep(1));
    bar.querySelector('#lib-search-close').addEventListener('click', () => libSearchClose());
  }

  function libSearchOpen() {
    libSearchBuildBar();
    const bar = document.getElementById('lib-search-row');
    bar.classList.remove('hidden');
    bar.classList.add('flex');
    libSearch.open = true;
    const input = document.getElementById('lib-search-input');
    input.focus();
    input.select();
    libSearchRun(0);
  }

  function libSearchClose() {
    const bar = document.getElementById('lib-search-row');
    if (bar) { bar.classList.add('hidden'); bar.classList.remove('flex'); }
    libSearch.open = false;
    libSearchPaintClear();
    document.getElementById('lib-search-input').blur();
  }

  function libSearchToggle() { libSearch.open ? libSearchClose() : libSearchOpen(); }

  /** The matches: assets by name first, then folder rows. The tree itself
   *  is NEVER filtered - these are just rings on a map that stays whole. */
  function libSearchCompute() {
    const needle = (libSearch.q || '').trim().toLowerCase();
    if (!needle) return [];
    const hits = [];
    Object.values(state.projects).forEach(p => {
      const name = (p.name || '').toLowerCase();
      if (name.includes(needle)) hits.push({ kind: 'asset', id: p.id, name: p.name, prefix: name.startsWith(needle) });
    });
    (state.folders || []).forEach(f => {
      const seg = String(f || '').split('/').filter(Boolean).pop() || '';
      if (seg.toLowerCase().includes(needle)) hits.push({ kind: 'folder', path: f, name: seg, prefix: seg.toLowerCase().startsWith(needle) });
    });
    // Prefix matches first, then plain alphabetical - the order a person
    // expects when the same word starts several names.
    hits.sort((a, b) => (b.prefix - a.prefix) || String(a.name).localeCompare(String(b.name)));
    return hits;
  }

  function libSearchRun(cursor) {
    libSearch.hits = libSearchCompute();
    libSearch.cursor = libSearch.hits.length ? Math.max(0, Math.min(cursor, libSearch.hits.length - 1)) : 0;
    const count = document.getElementById('lib-search-count');
    if (count) {
      count.textContent = libSearch.hits.length ? `${libSearch.cursor + 1}/${libSearch.hits.length}` : 'no match';
      count.classList.toggle('hidden', !libSearch.q.trim());
      count.classList.toggle('text-amber-300', !libSearch.hits.length && !!libSearch.q.trim());
      count.classList.toggle('text-zinc-500', !!libSearch.hits.length);
    }
    libSearchMakeVisible();
    libSearchPaint();
  }

  function libSearchStep(dir) {
    if (!libSearch.hits.length) return;
    libSearch.cursor = (libSearch.cursor + dir + libSearch.hits.length) % libSearch.hits.length;
    const count = document.getElementById('lib-search-count');
    if (count) count.textContent = `${libSearch.cursor + 1}/${libSearch.hits.length}`;
    libSearchMakeVisible();
    libSearchPaint();
  }

  /** Make the CURRENT match visible without touching anything else:
   *  un-collapse its folder path, expand its folder's chunk, and clear a
   *  date filter that would hide it (loudly, once per query). */
  function libSearchMakeVisible() {
    const hit = libSearch.hits[libSearch.cursor];
    if (!hit) return;
    let changed = false;
    if (hit.kind === 'asset') {
      const p = state.projects[hit.id];
      if (p) { changed = libEnsureAssetVisible(p) || changed; }
    } else if (hit.kind === 'folder') {
      const segs = String(hit.path || '').split('/').map(x => x.trim()).filter(Boolean);
      const list = treeToggled();
      segs.forEach((_, i) => {
        const key = segs.slice(0, i + 1).join('/');
        const at = list.indexOf(key);
        if (at >= 0) { list.splice(at, 1); changed = true; }
      });
      if (changed) syncSettings({ treeToggled: list.slice() });
    }
    if (changed) renderAll();
  }

  function libSearchPaintClear() {
    document.querySelectorAll('.lib-search-hit').forEach(el => el.classList.remove('lib-search-hit'));
    document.querySelectorAll('.lib-search-cur').forEach(el => el.classList.remove('lib-search-cur'));
  }

  function libSearchPaint() {
    libSearchPaintClear();
    if (!libSearch.open || !(libSearch.q || '').trim()) return;
    const cur = libSearch.hits[libSearch.cursor];
    libSearch.hits.forEach(h => {
      const el = h.kind === 'asset'
        ? document.querySelector(`.proj-card[data-proj="${CSS.escape(h.id)}"]`)
        : document.querySelector(`.tree-folder[data-path="${CSS.escape(h.path)}"]`);
      if (el) el.classList.add('lib-search-hit');
    });
    if (!cur) return;
    const el = cur.kind === 'asset'
      ? document.querySelector(`.proj-card[data-proj="${CSS.escape(cur.id)}"]`)
      : document.querySelector(`.tree-folder[data-path="${CSS.escape(cur.path)}"]`);
    if (el) {
      el.classList.add('lib-search-cur');
      libScrollIntoView(el);
    }
  }

  /** Called from renderAll's tail: the tree was rebuilt, so the rings and
   *  the cursor scroll have to be re-applied. Never re-runs the search -
   *  painting is idempotent over the live DOM. */
  function libSearchAfterRender() {
    if (!libSearch.open || !(libSearch.q || '').trim()) return;
    libSearchPaint();
  }

  /** Scroll an element into the tree's view only when it is offscreen -
   *  the same restraint revealAsset uses, so the view is DIRECTED, not
   *  yanked, and the items around the match stay visible (that is the
   *  entire point of the navigator). */
  function libScrollIntoView(el) {
    const slot = document.getElementById('project-list-slot');
    if (!slot || !el) return;
    const sr = slot.getBoundingClientRect(), er = el.getBoundingClientRect();
    const offscreen = er.top < sr.top + 8 || er.bottom > sr.bottom - 8;
    if (offscreen) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* The left pod's search button is the door to the navigator. The deep
   * FIND modal stays on Ctrl+F - it searches revisions and source lines
   * too, things a name-ring in the tree cannot show. */
  (function wireLeftFind() {
    const btn = document.getElementById('left-find-btn');
    if (!btn) return;
    btn.addEventListener('click', libSearchToggle);
    btn.title = 'Find in the library — the tree stays whole, matches are highlighted and walked (the deep find is Ctrl+F)';
  })();

  /* =====================================================================
   * THE REVEAL ON LOAD
   * A fresh asset is navigated to: folder path un-collapsed, chunk
   * expanded, a hiding date filter cleared with a toast, flash ring.
   * ===================================================================== */

  /** Un-collapse the path, expand the chunk, clear a hiding date filter.
   *  Returns true when the tree state changed and needs a re-render. */
  function libEnsureAssetVisible(p) {
    let changed = false;
    const segs = String(p.folder || '').split('/').map(x => x.trim()).filter(Boolean);
    const list = treeToggled();
    segs.forEach((_, i) => {
      const key = segs.slice(0, i + 1).join('/');
      const at = list.indexOf(key);
      if (at >= 0) { list.splice(at, 1); changed = true; }
    });
    if (changed) syncSettings({ treeToggled: list.slice() });
    // The chunk: if the current sort would place the asset past the
    // folder's shown count, show one more chunk so it is on screen.
    const folderPath = segs.join('/');
    const siblings = Object.values(state.projects)
      .filter(x => String(x.folder || '').trim() === folderPath)
      .sort(assetSorter());
    const idx = siblings.findIndex(x => x.id === p.id);
    if (idx >= 0 && idx >= libChunkOf(folderPath)) {
      libChunks.set(folderPath, (idx + LIB_CHUNK));
      changed = true;
    }
    // A date filter that would hide the fresh asset is cleared - loudly,
    // and only once per reveal: hiding a thing the operator just made is
    // exactly the "not showing in the folder system" bug.
    if (typeof dateFilterOk === 'function' && typeof dateFilter !== 'undefined'
        && dateFilter.mode !== 'all' && !dateFilterOk(p)) {
      dateFilter = { mode: 'all', a: '', b: '' };
      if (typeof paintDateFilterChip === 'function') paintDateFilterChip();
      toast('DATE FILTER CLEARED',
        `It was hiding the fresh asset "${p.name}" — the whole library is visible again.`, 'warn');
      changed = true;
    }
    return changed;
  }

  /** Navigate the tree to the first of the freshly created assets, flash
   *  it, and say how many landed. Called by afterMutation's diff and by
   *  the plan runner - every creation path funnels through one of them. */
  function revealNewAssets(newIds, label) {
    const ids = (newIds || []).filter(id => state.projects[id]);
    if (!ids.length) return;
    if (typeof markFresh === 'function') markFresh(ids);
    const first = state.projects[ids[0]];
    const changed = libEnsureAssetVisible(first);
    if (changed) renderAll();
    if (typeof revealAsset === 'function') revealAsset(ids[0], { flash: true });
    if (ids.length > 1) {
      toast(label || 'ASSETS FILED',
        `${ids.length} new — showing "${first.name}" first, the rest carry the NEW dot.`, 'ok');
    }
  }
  window.revealNewAssets = revealNewAssets;

  /* =====================================================================
   * THE MUTATION DIFF - afterMutation's tail (16-crud.js calls this).
   * Which assets did this round CREATE? The library before/after answers
   * it, and the tree is directed to the first one.
   * ===================================================================== */
  function afterMutationReveal(beforeIds) {
    const before = new Set(beforeIds || []);
    const fresh = Object.keys(state.projects).filter(id => !before.has(id));
    if (fresh.length) revealNewAssets(fresh);
  }
  window.afterMutationReveal = afterMutationReveal;

  /* Palettes and asset meta ride the library too; the mutation tail
   * keeps them fresh so a palette saved in a round is instantly usable. */
  function afterMutationMeta() {
    if (typeof loadPalettes === 'function') { try { loadPalettes(); } catch {} }
    if (typeof loadAssetMeta === 'function') { try { loadAssetMeta(); } catch {} }
  }
  window.afterMutationMeta = afterMutationMeta;

