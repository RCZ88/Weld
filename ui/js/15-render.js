/* =====================================================================
 * DesignBridge Studio - 15-render.js
 * I. Main render - the asset tree, revision rail, right slab.
 *                                            (2026.12.23-6)
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * LIBRARY CHUNKING
   * A library of thousands rendered every card at once: the first paint
   * built thousands of DOM nodes inside one innerHTML, and every
   * mutation built them again. Folders now show in chunks of 120 with a
   * SHOW MORE button per folder, so the DOM stays proportional to what
   * is actually being looked at. The count is per folder path, resets
   * with the page, and never hides anything - the button says exactly
   * how many more are there.
   * ===================================================================== */
  const LIB_CHUNK = 120;
  const libChunks = new Map();          // 'path' -> cards shown
  function libChunkOf(path) {
    return libChunks.has(path) ? libChunks.get(path) : LIB_CHUNK;
  }
  function libMoreBtn(path, shown, total, view) {
    const left = total - shown;
    if (left <= 0) return '';
    return `<button type="button" class="lib-more w-full flex items-center justify-center gap-1.5 py-1.5 my-0.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-dashed border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-400 hover:text-white tactile-btn" data-more="${escapeHtml(path)}" data-more-view="${view}">
      <span class="material-symbols-outlined text-[13px]">unfold_more</span>
      SHOW ${Math.min(left, LIB_CHUNK)} MORE · ${left} LEFT
    </button>`;
  }

  /* =====================================================================
   * I. MAIN RENDER
   * ===================================================================== */
  /* =====================================================================
   * JUST-INSERTED HIGHLIGHT
   * A batch lands and fifteen new rows appear among two hundred old ones -
   * which fifteen were the batch? Every freshly created/animated asset is
   * marked for a while: a glow ring and a NEW dot on its card, fading out
   * on its own. Purely visual, driven by markFresh(ids).
   * ===================================================================== */
  const freshUntil = new Map();          // id -> expiry timestamp
  let freshTimer = null;
  function markFresh(ids, ms = 30000) {
    let added = 0;
    (ids || []).forEach(id => {
      if (!id) return;
      if (!freshUntil.has(id)) added++;
      freshUntil.set(id, Date.now() + ms);
    });
    const now = Date.now();
    [...freshUntil.keys()].forEach(k => { if (freshUntil.get(k) < now) freshUntil.delete(k); });
    if (added) renderAll();
    clearTimeout(freshTimer);
    freshTimer = setTimeout(() => {
      const before = freshUntil.size;
      const t = Date.now();
      [...freshUntil.keys()].forEach(k => { if (freshUntil.get(k) < t) freshUntil.delete(k); });
      if (freshUntil.size !== before) renderAll();
    }, ms + 100);
  }
  window.markFresh = markFresh;
  function isFresh(id) {
    const t = freshUntil.get(id);
    return t != null && t > Date.now();
  }

  /* =====================================================================
   * (2026.12.23-6) THE FOCUS BREADCRUMB BAR
   * Focused folders need a "which path am I at" display: a bar above the
   * library list (built once, lazily - same pattern as 93-library-nav's
   * inline search row), hidden unless a focus is active. ROOT > every
   * ancestor > the focused folder; every ANCESTOR segment focuses that
   * folder when clicked, the last segment marks where you are, and the
   * ✕ SHOW ALL chip (and Esc) clears the focus. Every segment goes
   * through escapeHtml - folder names are user text.
   * ===================================================================== */
  function ensureLibFocusBar() {
    if (document.getElementById('lib-focus-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'lib-focus-bar';
    bar.className = 'hidden items-center gap-0.5 px-1.5 py-1 rounded-xl bg-sky-400/[0.06] border border-sky-400/25 lib-focus-bar';
    // Above the inline search bar when it exists, otherwise above the
    // selection bar - the bar belongs to the tree it navigates.
    const anchor = document.getElementById('lib-search-row') || document.getElementById('select-bar');
    if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(bar, anchor);
  }

  function renderFolderBreadcrumb(focusPath) {
    ensureLibFocusBar();
    const bar = document.getElementById('lib-focus-bar');
    if (!bar) return;
    const segs = String(focusPath || '').split('/').map(x => x.trim()).filter(Boolean);
    if (!segs.length) {
      bar.classList.add('hidden');
      bar.classList.remove('flex');
      return;
    }
    bar.classList.remove('hidden');
    bar.classList.add('flex');
    const seg = (label, path, cur) => `
      <button type="button" class="lib-crumb tactile-btn ${cur ? 'lib-crumb-cur' : ''}"
              data-fcrumb="${escapeHtml(path)}"
              title="${cur ? 'You are here — double-click a folder to focus it, or click any earlier segment to jump there'
                           : 'Focus this folder — the tree shows only what is inside it'}">${escapeHtml(label)}</button>`;
    bar.innerHTML =
      `<span class="material-symbols-outlined text-[13px] text-sky-300 shrink-0">account_tree</span>`
      + seg('ROOT', '', false)
      + segs.map((s, i) =>
          `<span class="lib-crumb-sep material-symbols-outlined text-[13px] text-zinc-600 shrink-0">chevron_right</span>`
          + seg(s, segs.slice(0, i + 1).join('/'), i === segs.length - 1)).join('')
      + `<span class="flex-1 min-w-1"></span>`
      + `<button type="button" id="lib-crumb-clear" class="lib-crumb-clear tactile-btn" title="Show the whole library again (Esc)">✕ SHOW ALL</button>`;
    bar.querySelectorAll('[data-fcrumb]').forEach(b =>
      b.addEventListener('click', () => {
        state.folderFocus = b.dataset.fcrumb || '';
        renderAll();
      }));
    const clear = bar.querySelector('#lib-crumb-clear');
    if (clear) clear.addEventListener('click', () => {
      state.folderFocus = '';
      renderAll();
    });
  }

  /* Esc leaves the focus (the context menu's own Esc owns the first 250ms
   * and its own visibility; typing owns Esc wherever an input has it). */
  window.addEventListener('keydown', ev => {
    if ((ev.key || '') !== 'Escape') return;
    if (!state.folderFocus) return;
    if (typeof typing === 'function' && typing(ev.target)) return;
    const ctx = document.getElementById('ctx-menu');
    if (ctx && !ctx.classList.contains('hidden')) return;   // the menu eats this one
    state.folderFocus = '';
    renderAll();
  });

  function renderAll() {
    const p = getActiveProject();
    const c = getActiveCommit();

    // Before the early return: the BUILD panel has a no-asset state of its
    // own, and it is the branch that needs it most.
    renderBuildHeader();

    if (!p || !c) {
      document.getElementById('header-project-name').textContent = 'NO ASSET';
      document.getElementById('project-list-slot').innerHTML =
        `<div class="p-4 rounded-xl recessed-well font-mono text-[11px] text-zinc-500 text-center">No assets yet.<br/>Press NEW_ASSET to start one.</div>`;
      document.getElementById('commit-rail-slot').innerHTML = '';
      document.getElementById('branch-pills-slot').innerHTML = '';
      document.getElementById('dsl-well').innerHTML = '';
      renderFolderBreadcrumb(String(state.folderFocus || ''));
      return;
    }

    // --- Header
    // (2026.12.6-1) Skip the paint while the name is being edited in
    // place (17-wiring.js): renderAll rewrites this text node on every
    // state change, which would eat the operator's input mid-typing.
    const nameEl = document.getElementById('header-project-name');
    if (nameEl && !nameEl.querySelector('input')) nameEl.textContent = p.name;
    // (2026.12.17-4) THE TRACK PILL LEFT THE HEADER. "there's also the
    // auto flora thing, which I have no idea what that is" - that was
    // the header's track pill reading "AUTO → FLORA" for an auto-track
    // asset. The track now has ONE home: SETUP → THIS ASSET → TRACK
    // (the card that pill used to jump to). resolvedTrack() still runs
    // because the rest of the paint (chips, examples) depends on it.
    const eff = resolvedTrack(p);
    // (2026.12.5-3) top-branch-label / top-commit-label went with the
    // removed BRANCHES header pill - the branch map lives in the VERSIONS
    // window now. hud-head-tag still carries branch@tag in the corner HUD.
    document.getElementById('hud-head-tag').textContent = `${p.activeBranch}@${c.tag}`;
    document.getElementById('left-collapsed-label').textContent = `${p.name} · ${p.activeBranch}`;
    document.getElementById('project-count-pill').textContent =
      String(Object.keys(state.projects).indexOf(p.id) + 1).padStart(2, '0') + '/' +
      String(Object.keys(state.projects).length).padStart(2, '0');

    const pass = c.status === 'PASS';
    const sPill = document.getElementById('header-status-pill');
    const sText = document.getElementById('header-status-text');
    const dot = document.getElementById('header-led-dot');
    const ping = document.getElementById('header-led-ping');
    if (pass) {
      // (2026.12.6-1) DOT ONLY. "VERIFIED / WATERTIGHT" said what the green
      // LED beside the name already says, so a clean compile collapses the
      // pill to that dot - and only a failure speaks, red, with the count.
      sPill.className = 'font-mono rounded-full bg-emerald-950/70 border border-emerald-500/30 hidden items-center justify-center shadow-glow-emerald px-1.5 py-[3px]';
      sPill.title = 'Verified — this revision compiles clean (the green dot). ' + (p.track === 'prop' ? 'Watertight.' : '');
      sText.textContent = '';
      dot.className = 'relative inline-flex rounded-full h-2 w-2 bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.7)]';
      ping.className = ping.className.replace(/bg-(red|emerald)-400/, 'bg-emerald-400');
      flashLedRing(ping);
    } else {
      // (2026.12.17-4) The broken pill drops its min-width gate: it is the
      // ASSET's error state standing with the asset's name - it shows at
      // every window width now, not only >= 1500px.
      sPill.className = 'font-mono text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-red-950/80 text-red-300 border border-red-500/40 inline-flex items-center gap-1';
      sPill.title = 'This revision has compile errors — open the report';
      sText.textContent = `${c.errors} ERROR${c.errors === 1 ? '' : 'S'}`;
      dot.className = 'relative inline-flex rounded-full h-2 w-2 bg-red-400';
      ping.className = ping.className.replace(/bg-(red|emerald)-400/, 'bg-red-400');
      flashLedRing(ping);
    }
    // (2026.12.5-4) The pill shares a 452px slab header with the mode
    // toggle, so its text is the short form; the tooltip carries the
    // long one. Title space is worth more than the word "PIPELINE".
    const pill = document.getElementById('pipeline-pill');
    pill.textContent = pass ? 'READY' : 'BLOCKED';
    pill.title = pass ? 'Pipeline ready — the asset compiles clean'
      : 'Pipeline blocked — the asset has compile errors';
    // One 1.6s ring flash per compile result; the LED is otherwise still.
    function flashLedRing(el) {
      el.style.opacity = '0.6';
      clearTimeout(flashLedRing._t);
      flashLedRing._t = setTimeout(() => { el.style.opacity = '0'; }, 1600);
    }
    document.getElementById('pipeline-pill').className = pass
      ? 'font-mono text-[10.5px] text-emerald-300 font-semibold px-2 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-500/30'
      : 'font-mono text-[10.5px] text-red-300 font-semibold px-2 py-0.5 rounded-full bg-red-950/70 border border-red-500/35';

    // --- Scene cartridges
    const slot = document.getElementById('project-list-slot');
    const total = Object.keys(state.projects).length;
    // Group by folder so one project can hold many assets of mixed types.
    // ---------------------------------------------------------------
    // The asset tree: project / folder / sub-folder / model / version.
    // Folders are not rows in a table anywhere - they exist only as the
    // slash-separated path each asset carries - so the tree is derived from
    // those paths on every render and nothing can fall out of step with it.
    // ---------------------------------------------------------------
    const treeRoot = { kids: new Map(), items: [], path: '' };
    const reach = segs => {
      let node = treeRoot;
      segs.forEach(seg => {
        if (!node.kids.has(seg)) {
          node.kids.set(seg, { kids: new Map(), items: [], path: node.path ? `${node.path}/${seg}` : seg, name: seg });
        }
        node = node.kids.get(seg);
      });
      return node;
    };
    // Folders someone made deliberately come first, so an empty one is still
    // there to drop things into. Then the folders assets imply by their path.
    // Scoped to the project you are in, the way an IDE shows one project's
    // files: everything under its root and nothing else. "All projects" shows
    // the whole workspace, which is what this always used to do.
    const wsRoot = activeWorkspaceRoot();
    const inScope = path => {
      if (!wsRoot) return true;
      const f = String(path || '');
      return f === wsRoot || f.startsWith(wsRoot + '/');
    };
    (state.folders || []).filter(inScope)
      .forEach(p => reach(String(p).split('/').map(x => x.trim()).filter(Boolean)));
    Object.values(state.projects).forEach(it => {
      // (2026.12.15-2) AN UNFILED ASSET IS NEVER HIDDEN BY THE SCOPE.
      // A freshly created asset lands unfiled, and a scoped tree used to
      // drop it entirely - it existed (Ctrl+F found it) but never showed
      // in the folder view. Unfiled assets always render at the tree's
      // root, scoped or not, so a new thing is never invisible: file it
      // into the project by dragging it under a folder.
      if ((it.folder || '').trim() && !inScope(it.folder || '')) return;
      // The date filter (64-dates-stats.js) is asked here, once, so the
      // list view and the grid view can never disagree about what shows.
      if (typeof dateFilterOk === 'function' && !dateFilterOk(it)) return;
      reach((it.folder || '').split('/').map(x => x.trim()).filter(Boolean)).items.push(it);
    });
    const countUnder = node => node.items.length
      + [...node.kids.values()].reduce((a, k) => a + countUnder(k), 0);

    /* (2026.12.23-6) SORT MUST REACH THE FOLDERS + THE FOCUS MODE both
     * need per-node RECURSIVE AGGREGATES, derived here once per render:
     *   latest   = the newest updatedAt||createdAt of anything under it
     *   earliest = the oldest createdAt of anything under it
     *   revs     = the total revision count under it
     * folderSorter() (17-wiring.js) reads node.agg for the sort menu's
     * NEWEST/OLDEST/VERSIONS modes; the folder counts on the rows keep
     * using countUnder, which stays the honest "how much is in here". */
    const folderAggOf = node => {
      let latest = '', earliest = '', revs = 0;
      node.items.forEach(it => {
        const u = String(it.updatedAt || it.createdAt || '');
        const c = String(it.createdAt || '');
        if (u > latest) latest = u;
        if (c && (!earliest || c < earliest)) earliest = c;
        revs += commitCountOf(it);
      });
      [...node.kids.values()].forEach(kid => {
        const a = (kid.agg = folderAggOf(kid));
        if (a.latest > latest) latest = a.latest;
        if (a.earliest && (!earliest || a.earliest < earliest)) earliest = a.earliest;
        revs += a.revs;
      });
      return { latest, earliest, revs };
    };
    treeRoot.agg = folderAggOf(treeRoot);

    /* (2026.12.23-6) THE FOLDER FOCUS. Double-clicking a folder row
     * focuses it: the tree shows ONLY its subtree and a breadcrumb bar
     * names the path (ROOT > STRATA > Weapons > ...), because "I want
     * to only look at that folder's content" kept colliding with a tree
     * that always showed everything. Purely presentational - the
     * subtree is resolved against the SAME derived tree the walk just
     * built (mirroring how activeWorkspaceRoot filters above), and
     * state.folders is never touched. A focus whose folder no longer
     * resolves (deleted, renamed, out of the workspace scope) simply
     * clears itself instead of leaving the view stuck on nothing. */
    const focusPath = String(state.folderFocus || '').trim();
    let focusNode = null;
    if (focusPath) {
      let node = treeRoot;
      for (const seg of focusPath.split('/').map(x => x.trim()).filter(Boolean)) {
        node = node && node.kids.get(seg);
      }
      if (node && node !== treeRoot) focusNode = node;
      else state.folderFocus = '';   // gone: the view must not pretend it is still there
    }

    const cardFor = (item, depth) => {
      const active = item.id === p.id;
      const open = treeOpen(`asset:${item.id}`);
      const head = item.commits.find(x => x.id === item.headCommitId) || item.commits[item.commits.length - 1] || {};
      const eff = resolvedTrack(item);
      // The face of the asset: the thumbnail of its HEAD revision, passing
      // OR failing - (2026.12.21-2) the thumbnail is evidence, not a
      // reward: a failing revision still shows the geometry it did build
      // (one unresolved reference should not make a whole model
      // faceless), the status dot and the card's status word carry the
      // verdict. Any head can be asked for - the server renders and
      // caches the shot on first request, so assets made by a runbook
      // (no browser to draw one) still get a real face.
      const shot = head.id
        ? `${API.BASE}/api/thumb/${encodeURIComponent(item.id)}/${encodeURIComponent(head.id)}`
        : '';
      const face = shot
        ? `<img src="${shot}" alt="" class="w-full h-full object-cover" loading="lazy" onerror="this.remove()"/>`
        : `<span class="material-symbols-outlined text-[15px]">${escapeHtml(item.icon || 'view_in_ar')}</span>`;
      const trackLabel = item.track === 'auto' ? `auto · ${eff}` : item.track;
      const fresh = isFresh(item.id);
      // (2026.12.16-7) THE AUDIOVISUAL BADGES - the model's complete
      // footprint at a glance: bones, clips, fx, sfx (the commit's own
      // compiled counts, no extra fetch). A model with effects to fire
      // should not look identical to one without.
      const av = (head.params && head.params.av) || null;
      // (2026.12.23-7) THE SEQUENCE CHIP JOINS THE FOOTPRINT BADGES.
      // "MAKE SURE THAT THE SEQUENTIAL ANIMATION FEATURE ... IT'S SAVED
      // PROPERLY AND WE CAN SEE IT AND IT'S PART OF THE MODEL THING."
      // The sequences were real and saved, but visible only inside the
      // SETUP card - a model that has them looked identical to one that
      // does not, everywhere the model is listed. The badge line that
      // already counts bones/clips/fx/sfx now counts SEQUENCES too,
      // straight off the payload's metaCounts (no fetch): the chip is
      // hidden on an older server that ships no counts, never wrong.
      // seqBadgeFor lives in 121-seq-badges.js, which loads after this
      // file - the guard keeps every paint safe either way. It rides
      // the SAME single badge line, so no row changes height.
      const seqChip = (typeof seqBadgeFor === 'function') ? seqBadgeFor(item) : '';
      const avChips = av && (av.clips || av.fx || av.sfx)
        ? `${av.bones ? `<span class="font-mono text-[8px] px-1 py-px rounded bg-white/[0.06] text-zinc-400 border border-white/[0.07]" title="${av.bones} bones">${av.bones}B</span>` : ''}
            ${av.clips ? `<span class="font-mono text-[8px] px-1 py-px rounded bg-emerald-400/10 text-emerald-300/90 border border-emerald-400/20" title="${av.clips} animation clips">${av.clips} CLIP${av.clips === 1 ? '' : 'S'}</span>` : ''}
            ${av.fx ? `<span class="font-mono text-[8px] px-1 py-px rounded bg-amber-400/10 text-amber-300/90 border border-amber-400/20" title="${av.fx} fx definitions">${av.fx} FX</span>` : ''}
            ${av.sfx ? `<span class="font-mono text-[8px] px-1 py-px rounded bg-sky-400/10 text-sky-300/90 border border-sky-400/20" title="${av.sfx} sfx cues">${av.sfx} SFX</span>` : ''}`
        : '';
      const avBadges = (avChips || seqChip)
        ? `<span class="flex items-center gap-1 mt-0.5">${avChips}${seqChip}</span>`
        : '';
      return `
        <div class="proj-card group relative flex items-center justify-between gap-1 p-2.5 rounded-xl glass-card-item ${active ? 'glass-card-active' : ''} ${(depth || 0) > 0 ? 'nested-card' : ''} ${fresh ? 'just-in' : ''} cursor-pointer tactile-btn" data-proj="${escapeHtml(item.id)}" data-depth="${depth || 0}">
          ${fresh ? '<span class="just-in-dot">NEW</span>' : ''}
          <div class="flex items-center gap-2.5 min-w-0">
            <button class="tree-caret w-3.5 h-3.5 rounded flex items-center justify-center text-zinc-500 hover:text-white shrink-0" data-node="asset:${escapeHtml(item.id)}" title="${open ? 'Hide' : 'Show'} ${commitCountOf(item)} revision${commitCountOf(item) === 1 ? '' : 's'}">
              <span class="material-symbols-outlined text-[13px]">${open ? 'expand_more' : 'chevron_right'}</span>
            </button>
            ${state.selectMode
              ? `<input type="checkbox" class="sel-box rounded focus:ring-0 w-3.5 h-3.5 shrink-0" data-pid="${escapeHtml(item.id)}" ${state.selection.includes(item.id) ? 'checked' : ''}/>`
              : ''}
            <div class="w-8 h-8 rounded-lg overflow-hidden ${active ? 'bg-white/15 border-white/20 text-white' : 'bg-white/[0.05] border-white/[0.08] text-zinc-400 group-hover:text-zinc-200'} border flex items-center justify-center shadow-inner shrink-0">
              ${face}
            </div>
            <div class="flex flex-col min-w-0">
              <span class="font-mono text-xs font-semibold ${active ? 'text-white' : 'text-zinc-300'} truncate">${escapeHtml(item.name)}</span>
              <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wide truncate">${escapeHtml(trackLabel)} · ${escapeHtml(head.struct || '—')}</span>
              ${avBadges}
            </div>
            ${typeof dateChipFor === 'function' ? dateChipFor(item) : ''}
          </div>
          <div class="flex items-center gap-0.5 shrink-0">
            <div class="hidden group-hover:flex items-center gap-0.5">
              <button class="proj-act-btn w-5 h-5 rounded-md bg-white/[0.07] hover:bg-white/[0.18] text-zinc-300 flex items-center justify-center" data-act="rename" data-pid="${escapeHtml(item.id)}" title="Rename"><span class="material-symbols-outlined text-[11px]">edit</span></button>
              <button class="proj-act-btn w-5 h-5 rounded-md bg-white/[0.07] hover:bg-white/[0.18] text-zinc-300 flex items-center justify-center" data-act="folder" data-pid="${escapeHtml(item.id)}" title="Move to a folder"><span class="material-symbols-outlined text-[11px]">drive_file_move</span></button>
              <button class="proj-act-btn w-5 h-5 rounded-md bg-white/[0.07] hover:bg-white/[0.18] text-zinc-300 flex items-center justify-center" data-act="duplicate" data-pid="${escapeHtml(item.id)}" title="Duplicate"><span class="material-symbols-outlined text-[11px]">content_copy</span></button>
              ${total > 1 ? `<button class="proj-act-btn w-5 h-5 rounded-md bg-red-500/15 hover:bg-red-500/35 text-red-300 flex items-center justify-center" data-act="delete" data-pid="${escapeHtml(item.id)}" title="Delete"><span class="material-symbols-outlined text-[11px]">delete</span></button>` : ''}
            </div>
            ${active
              ? `<span class="group-hover:hidden font-mono text-[9.5px] font-semibold px-2 py-0.5 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 shadow-glow-emerald">ACTIVE</span>`
              : head.status === 'FAIL'
                ? `<span class="group-hover:hidden font-mono text-[9.5px] font-semibold px-2 py-0.5 rounded-full bg-red-950/80 text-red-300 border border-red-500/40" title="The head revision failed to compile - open it to see the reasons on the stage">${head.errors || 1} ERROR${(head.errors || 1) === 1 ? '' : 'S'}</span>`
                : `<span class="group-hover:hidden font-mono text-[10.5px] text-zinc-500">READY</span>`}
          </div>
        </div>`;
    };

    // Versions, shown inline under an opened asset. Clicking one checks it
    // out; right-clicking gets the same menu the rail gives, so this is a
    // second view of one feature rather than a parallel one.
    const versionRows = (item, depth) => {
      if (!treeOpen(`asset:${item.id}`)) return '';
      const mine = item.id === p.id;
      return [...item.commits].reverse().map(cm => {
        const isHead = cm.id === item.headCommitId;
        const picked = mine && (state.verSelection || []).includes(cm.id);
        const ok = cm.status === 'PASS';
        return `
          <div class="tree-ver group flex items-center gap-1.5 pl-2 pr-2 py-1 rounded-lg cursor-pointer ${picked ? 'bg-white/[0.1] ring-1 ring-white/35' : 'hover:bg-white/[0.06]'}" data-proj="${escapeHtml(item.id)}" data-cid="${escapeHtml(cm.id)}" style="margin-left:14px" title="${escapeHtml(cm.note || '')}">
            <span class="w-1.5 h-1.5 rounded-full shrink-0 ${ok ? (isHead ? 'bg-emerald-400' : 'bg-emerald-400/45') : 'bg-red-400/70'}"></span>
            <span class="font-mono text-[10.5px] font-semibold ${isHead ? 'text-white' : 'text-zinc-300'} shrink-0">${escapeHtml(cm.tag)}</span>
            <span class="font-mono text-[10px] text-zinc-500 truncate flex-1">${escapeHtml(cm.note || '—')}</span>
            ${isHead ? '<span class="font-mono text-[9px] text-zinc-400 shrink-0">HEAD</span>' : ''}
          </div>`;
      }).join('');
    };

    const folderRow = (node, depth) => {
      const open = treeOpen(node.path);
      const n = countUnder(node);
      // Folder checkboxes (2026.12.4-9): a folder is selectable exactly
      // like an asset - including an EMPTY one, which used to answer
      // "EMPTY FOLDER" when ctrl-clicked. Selecting a folder does not
      // select its contents (they are selectable on their own); the
      // batch operations act on folders + everything under them.
      const fsel = (state.folderSelection || []).includes(node.path);
      return `
        <div class="tree-folder group flex items-center gap-1.5 px-1 py-1 rounded-lg cursor-pointer ${fsel ? 'bg-sky-400/[0.10] ring-1 ring-sky-400/40' : 'hover:bg-white/[0.05]'}" data-path="${escapeHtml(node.path)}" data-depth="${depth}" title="Click to fold/unfold · Ctrl+click to select the folder AND its contents · Double-click to FOCUS it (only its subtree shows, breadcrumb at the top, Esc to leave) · shift+click the checkbox to range-select · right-click for the folder menu">
          <button class="tree-caret w-3.5 h-3.5 rounded flex items-center justify-center text-zinc-500 hover:text-white shrink-0" data-node="${escapeHtml(node.path)}">
            <span class="material-symbols-outlined text-[13px]">${open ? 'expand_more' : 'chevron_right'}</span>
          </button>
          ${state.selectMode
            ? `<input type="checkbox" class="sel-fbox rounded focus:ring-0 w-3.5 h-3.5 shrink-0 accent-sky-400" data-fpath="${escapeHtml(node.path)}" ${fsel ? 'checked' : ''} title="Select this folder (shift+click selects a range across folders and assets)"/>`
            : ''}
          <span class="material-symbols-outlined text-[12px] ${fsel ? 'text-sky-300' : depth === 0 ? 'text-zinc-300' : 'text-zinc-500'} shrink-0">${open ? 'folder_open' : 'folder'}</span>
          <span class="font-mono text-[10.5px] font-semibold ${fsel ? 'text-white' : depth === 0 ? 'text-zinc-200' : 'text-zinc-400'} uppercase tracking-wider truncate">${escapeHtml(node.name)}</span>
          <span class="font-mono text-[9.5px] ${fsel ? 'text-sky-300' : 'text-zinc-600'} shrink-0">${n}</span>
          <div class="flex-1 h-[1px] bg-white/[0.07]"></div>
        </div>`;
    };

    /* Nesting used to be `margin-left: depth * 10px` and nothing else, so an
     * asset in a folder looked exactly like one outside it. The children of a
     * folder now live inside a container with a guide rail down its left
     * edge, which is how a file tree says "these belong to that". */
    const renderNode = (node, depth) => {
      let out = '';
      [...node.kids.values()].sort(folderSorter()).forEach(kid => {
        out += folderRow(kid, depth);
        if (treeOpen(kid.path)) {
          const inner = renderNode(kid, depth + 1);
          if (inner) {
            out += `<div class="tree-branch" data-branch="${escapeHtml(kid.path)}">${inner}</div>`;
          }
        }
      });
      const sorted = node.items.slice().sort(assetSorter());
      const shown = sorted.slice(0, libChunkOf(node.path));
      shown.forEach(it => { out += cardFor(it, depth) + versionRows(it, depth); });
      out += libMoreBtn(node.path, shown.length, sorted.length, 'list');
      return out;
    };

    /* ------------------------------------------------------------------
     * GRID VIEW - the same library, as preview cards.
     *
     * A list of names answers "what exists"; a wall of previews answers
     * "what does it look like". Cards reuse the list's classes (proj-card,
     * proj-act-btn, sel-box) so every behaviour - click to open, hover
     * preview, ctrl/shift selection, context menu - works identically.
     *
     * One rule keeps it tidy: a folder is NEVER a grid inside a grid.
     * The old code wrapped each sub-folder's cards in another 2-column
     * grid, halving the card width for every level of nesting - every
     * card came out a different shape and nothing lined up with the
     * folder it belonged to. Now every folder, at any depth, gets one
     * full-width header row and its own single 2-column run of cards,
     * inside a section with a guide rail down its left edge: same card
     * size everywhere, one left edge per level, nesting that reads the
     * way it reads in the list view. Headers carry the tree-folder
     * behaviour too - click to fold, right-click for the folder menu,
     * drop an asset on one to file it there.
     * ------------------------------------------------------------------ */
    const gridCard = (item) => {
      const active = item.id === p.id;
      const head = item.commits.find(x => x.id === item.headCommitId) || item.commits[item.commits.length - 1] || {};
      const eff = resolvedTrack(item);
      // (2026.12.21-2) same evidence-not-reward door as the list: a FAIL
      // head still shows the geometry it built; the red dot + the ERROR
      // chip carry the verdict so a pretty thumbnail can never lie.
      const shot = head.id
        ? `${API.BASE}/api/thumb/${encodeURIComponent(item.id)}/${encodeURIComponent(head.id)}`
        : '';
      const face = shot
        ? `<img src="${shot}" alt="" class="w-full h-full object-cover" loading="lazy" onerror="this.remove()"/>`
        : `<span class="material-symbols-outlined text-[26px] ${active ? 'text-white' : 'text-zinc-500'}">${escapeHtml(item.icon || 'view_in_ar')}</span>`;
      const trackLabel = item.track === 'auto' ? `auto \u00b7 ${eff}` : item.track;
      const fresh = isFresh(item.id);
      // (2026.12.23-7) THE SEQUENCE CHIP, GRID FACE - same count, same
      // honesty as the list row's badge line: the track line the card
      // already reads gains the model's SEQUENCE count beside it, on
      // that one line, so no grid card ever changes height.
      const seqChip = (typeof seqBadgeFor === 'function') ? seqBadgeFor(item) : '';
      return `
        <div class="proj-card group relative flex flex-col gap-1.5 p-2 rounded-xl glass-card-item ${active ? 'glass-card-active' : ''} ${fresh ? 'just-in' : ''} cursor-pointer tactile-btn" data-proj="${escapeHtml(item.id)}" data-depth="0">
          ${fresh ? '<span class="just-in-dot">NEW</span>' : ''}
          <div class="relative aspect-square rounded-lg overflow-hidden bg-black/45 border ${active ? 'border-white/25' : 'border-white/[0.08]'} flex items-center justify-center">
            ${face}
            <span class="absolute top-1.5 left-1.5 w-2 h-2 rounded-full ${head.status === 'PASS' ? 'bg-emerald-400 shadow-glow-emerald' : 'bg-red-400/80'}"></span>
            <span class="absolute top-1 right-1 flex items-center gap-1">
              ${head.status === 'FAIL' ? `<span class="font-mono text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-950/85 text-red-200 border border-red-500/40" title="The head revision failed to compile - open it to see the reasons on the stage">${head.errors || 1} ERROR${(head.errors || 1) === 1 ? '' : 'S'}</span>` : ''}
              <span class="font-mono text-[9.5px] px-1.5 py-0.5 rounded-full bg-black/70 text-zinc-300 border border-white/10">v${commitCountOf(item)}</span>
            </span>
            ${state.selectMode
              ? `<input type="checkbox" class="sel-box rounded focus:ring-0 w-4 h-4 absolute bottom-1.5 left-1.5 bg-black/70" data-pid="${escapeHtml(item.id)}" ${state.selection.includes(item.id) ? 'checked' : ''}/>`
              : ''}
            <div class="hidden group-hover:flex items-center gap-0.5 absolute bottom-1.5 right-1.5">
              <button class="proj-act-btn w-5 h-5 rounded-md bg-black/70 hover:bg-white/25 text-zinc-200 flex items-center justify-center" data-act="rename" data-pid="${escapeHtml(item.id)}" title="Rename"><span class="material-symbols-outlined text-[11px]">edit</span></button>
              <button class="proj-act-btn w-5 h-5 rounded-md bg-black/70 hover:bg-white/25 text-zinc-200 flex items-center justify-center" data-act="folder" data-pid="${escapeHtml(item.id)}" title="Move to a folder"><span class="material-symbols-outlined text-[11px]">drive_file_move</span></button>
              ${total > 1 ? `<button class="proj-act-btn w-5 h-5 rounded-md bg-red-500/25 hover:bg-red-500/45 text-red-200 flex items-center justify-center" data-act="delete" data-pid="${escapeHtml(item.id)}" title="Delete"><span class="material-symbols-outlined text-[11px]">delete</span></button>` : ''}
            </div>
          </div>
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="material-symbols-outlined text-[13px] text-zinc-500 shrink-0">${TRACK_ICONS[item.track] || 'view_in_ar'}</span>
            <span class="font-mono text-[10.5px] font-semibold ${active ? 'text-white' : 'text-zinc-300'} truncate">${escapeHtml(item.name)}</span>
            ${typeof dateChipFor === 'function' ? dateChipFor(item) : ''}
          </div>
          <div class="flex items-center gap-1 min-w-0">
            <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wide truncate flex-1 min-w-0">${escapeHtml(trackLabel)} \u00b7 ${escapeHtml(head.struct || '\u2014')}</span>
            ${seqChip}
          </div>
        </div>`;
    };

    const gridHead = (node, depth) => {
      const open = treeOpen(node.path);
      const n = countUnder(node);
      // Depth indents the header with an elbow per level - the same signal
      // the list view's tree-branch rail gives - but the card grid below
      // always starts at the panel's left edge, so every card in every
      // folder comes out the same size.
      const gutters = Array.from({ length: Math.min(depth, 4) }, () => '<span class="depth-gutter"></span>').join('');
      return `
        <div class="grid-folder-head tree-folder group ${((state.folderSelection || []).includes(node.path)) ? 'ring-1 ring-sky-400/40' : ''}" data-path="${escapeHtml(node.path)}" data-depth="${depth}" title="${open ? 'Hide' : 'Show'} what is in ${escapeHtml(node.path)} — double-click to FOCUS it · right-click for the folder menu, drop an asset here to file it">
          ${gutters}
          ${state.selectMode ? `<input type="checkbox" class="sel-fbox rounded focus:ring-0 w-3.5 h-3.5 shrink-0 accent-sky-400" data-fpath="${escapeHtml(node.path)}" ${((state.folderSelection || []).includes(node.path)) ? 'checked' : ''} title="Select this folder (shift+click selects a range across folders and assets)"/>` : ''}
          <span class="material-symbols-outlined text-[13px] text-zinc-500 group-hover:text-white shrink-0">${open ? 'expand_more' : 'chevron_right'}</span>
          <span class="material-symbols-outlined text-[12px] ${depth === 0 ? 'text-zinc-300' : 'text-zinc-500'} shrink-0">${open ? 'folder_open' : 'folder'}</span>
          <span class="font-mono text-[10.5px] font-semibold ${depth === 0 ? 'text-zinc-200' : 'text-zinc-400'} uppercase tracking-wider truncate">${escapeHtml(node.name)}</span>
          <span class="font-mono text-[9.5px] text-zinc-600 shrink-0">${n}</span>
          <div class="flex-1 h-[1px] bg-white/[0.07]"></div>
        </div>`;
    };

    const renderGridFolder = (node, depth) => {
      let inner = '';
      if (treeOpen(node.path)) {
        if (node.items.length) {
          const sortedG = node.items.slice().sort(assetSorter());
          const shownG = sortedG.slice(0, libChunkOf(node.path));
          inner += `<div class="grid grid-cols-2 gap-2">${shownG.map(gridCard).join('')}</div>`;
          inner += libMoreBtn(node.path, shownG.length, sortedG.length, 'grid');
        } else if (!node.kids.size) {
          inner += `<div class="grid-empty-folder">empty folder — drop an asset on the header to file it here</div>`;
        }
        const kids = [...node.kids.values()].sort(folderSorter())
          .map(kid => renderGridFolder(kid, depth + 1)).join('');
        if (kids) inner += `<div class="grid-folder-section">${kids}</div>`;
      }
      return gridHead(node, depth) + inner;
    };

    const renderGrid = (root, directLabel = 'Unfiled') => {
      let out = '';
      [...root.kids.values()].sort(folderSorter()).forEach(kid => {
        out += renderGridFolder(kid, 0);
      });
      if (root.items.length) {
        if (root.kids.size) {
          out += `
          <div class="flex items-center gap-1.5 px-1 pt-2.5 pb-1">
            <span class="material-symbols-outlined text-[12px] text-zinc-400">${directLabel === 'Unfiled' ? 'folder_off' : 'folder'}</span>
            <span class="font-mono text-[10.5px] font-semibold text-zinc-400 uppercase tracking-wider truncate">${escapeHtml(directLabel)}</span>
            <span class="font-mono text-[9.5px] text-zinc-600 shrink-0">${root.items.length}</span>
            <div class="flex-1 h-[1px] bg-white/[0.07]"></div>
          </div>`;
        }
        const sortedR = root.items.slice().sort(assetSorter());
        const shownR = sortedR.slice(0, libChunkOf(''));
        out += `<div class="grid grid-cols-2 gap-2">${shownR.map(gridCard).join('')}</div>`;
        out += libMoreBtn('', shownR.length, sortedR.length, 'grid');
      }
      return out;
    };

    const gridMode = (state.settings.libraryView || 'list') === 'grid';
    const unfiled = treeRoot.items.length;
    // (2026.12.23-6) the FOCUS picks the tree the list shows: the
    // focused subtree only (list: its folders + assets; grid: the same
    // through renderGrid, with the focused folder's own name heading
    // its direct assets instead of "Unfiled"). Everything else stays
    // derived and intact - nothing is mutated, only not painted.
    const focusLabel = focusNode ? focusNode.name : 'Unfiled';
    slot.innerHTML = gridMode
      ? (renderGrid(focusNode || treeRoot, focusLabel)
      || `<div class="px-2.5 py-4 rounded-xl bg-black/30 border border-dashed border-white/[0.09] flex flex-col items-center gap-1 text-center">
            <span class="material-symbols-outlined text-[18px] text-zinc-600">${focusNode ? 'folder_open' : 'folder_off'}</span>
            <span class="font-mono text-[10.5px] text-zinc-400">${focusNode ? 'This folder is empty — drop an asset on the breadcrumb or SHOW ALL to see everything.' : 'No assets yet'}</span>
          </div>`)
      : (renderNode(focusNode || treeRoot, 0)
      || `<div class="px-2.5 py-4 rounded-xl bg-black/30 border border-dashed border-white/[0.09] flex flex-col items-center gap-1 text-center">
            <span class="material-symbols-outlined text-[18px] text-zinc-600">${focusNode ? 'folder_open' : 'folder_off'}</span>
            <span class="font-mono text-[10.5px] text-zinc-400">${focusNode ? 'This folder is empty — double-click another folder, or SHOW ALL to see everything.' : 'No assets yet'}</span>
          </div>`);
    // (2026.12.23-6) the breadcrumb bar rides above the list (and above
    // the inline search bar): ROOT > each ancestor > the focused folder,
    // every segment clickable, plus the SHOW ALL chip.
    renderFolderBreadcrumb(focusNode ? focusNode.path : '');
    // The grid already labels its unfiled section itself.
    if (!gridMode && !focusNode && unfiled && treeRoot.kids.size) {
      // Unfiled assets sort last under a quiet marker, so a workspace that is
      // half organised does not look broken.
      const first = slot.querySelector(`.proj-card[data-proj="${CSS.escape(treeRoot.items[0].id)}"]`);
      if (first) first.insertAdjacentHTML('beforebegin',
        `<div class="flex items-center gap-1.5 px-1 pt-1.5 pb-0.5">
           <span class="font-mono text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Unfiled</span>
           <span class="font-mono text-[9.5px] text-zinc-600">${unfiled}</span>
           <div class="flex-1 h-[1px] bg-white/[0.07]"></div>
         </div>`);
    }
    renderSelectBar();
    renderVerBar();
    renderTrackCard();
    renderBotanyCard();
    renderFormsCard();
    renderReuse();
    renderPalettes();
    renderProjectChip();
    renderLockScope();
    renderBlockShape();
    renderTexIntent();
    renderSlots();
    buildSetupGroups();
    renderSetupGroups();
    // The SFX track's own card - the cue list with PLAY buttons - paints
    // with everything else when a sound bank is on stage (77-sfx-track.js).
    if (window.__renderSfxCard) { try { window.__renderSfxCard(); } catch {} }
    // The VFX track's own card - the effect list with live mini previews
    // and STAGE buttons - paints the same way (84-vfx-bank-card.js).
    if (window.__renderVfxCard) { try { window.__renderVfxCard(); } catch {} }
    // (2026.12.16-7) THE AUDIOVISUAL DRAWER - the open model's complete
    // fx/sfx footprint with one-click auditions (106 module renders it).
    if (window.__renderAvDrawer) { try { window.__renderAvDrawer(); } catch {} }

    slot.querySelectorAll('[data-more]').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const path = b.dataset.more || '';
      libChunks.set(path, libChunkOf(path) + LIB_CHUNK);
      renderAll();
    }));
    slot.querySelectorAll('.tree-caret').forEach(c => c.addEventListener('click', async e => {
      e.stopPropagation();
      const node = c.dataset.node || '';
      if (node.startsWith('asset:')) {
        // Expanding an asset shows its revision rail, which needs the full
        // history - fetched once, then re-rendered with the rail in place.
        const pid = node.slice(6);
        const p = state.projects[pid];
        if (p && !isProjectLoaded(p)) {
          treeToggle(node);
          await ensureProjectLoaded(pid);
          renderAll();
          return;
        }
      }
      treeToggle(node);
    }));
    slot.querySelectorAll('.tree-folder').forEach(row => {
      // The paste target follows the folder you last touched, so Ctrl+V
      // lands somewhere deliberate instead of wherever the tree happened
      // to be. The caret still just folds.
      row.classList.toggle('folder-paste-target', row.dataset.path === (state.folderTarget || ''));
      // (2026.12.23-6) DOUBLE-CLICK FOCUSES the folder: the tree shows
      // only its subtree (see the focus block above). One click still
      // folds/unfolds, ctrl-click still selects the folder - the two
      // clicks a double-click is made of fold and unfold again, so the
      // fold state a dblclick starts from is the one it ends with.
      row.addEventListener('dblclick', e => {
        if (e.target.closest('.tree-caret') || e.target.closest('.sel-fbox')) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        state.folderFocus = row.dataset.path || '';
        renderAll();
      });
      row.addEventListener('click', e => {
        if (e.target.closest('.tree-caret')) return;
        // THE FOLDER IS AN OBJECT. Ctrl/Cmd+click grabs the whole folder
        // as one unit - every asset inside, sub-folders included - and
        // turns on the checklist, so bulk actions operate on the folder
        // exactly like they would on a multi-select of its contents.
        if (e.metaKey || e.ctrlKey) {
          e.preventDefault();
          const path = row.dataset.path || '';
          const ids = assetsUnder(path);
          state.selectMode = true;
          // Since 2026.12.4-9 the FOLDER ITSELF is selected too, and an
          // EMPTY folder is a legitimate selection - the shell can be
          // batch-deleted or exported without pretending it has contents.
          const fsel = (state.folderSelection || []).includes(path);
          if (fsel) {
            state.folderSelection = (state.folderSelection || []).filter(f => f !== path);
            state.selection = state.selection.filter(id => !ids.includes(id));
          } else {
            if (!(state.folderSelection || []).includes(path)) {
              state.folderSelection = [...(state.folderSelection || []), path];
            }
            ids.forEach(id => { if (!state.selection.includes(id)) state.selection.push(id); });
            document.getElementById('left-select-btn').classList.add('bg-white/20');
          }
          toast(fsel ? 'FOLDER DESELECTED' : 'FOLDER SELECTED',
            `${path} + ${ids.length} asset(s) ${fsel ? 'removed from' : 'added to'} the selection`, 'ok');
          renderAll();
          return;
        }
        state.folderTarget = row.dataset.path || '';
        slot.querySelectorAll('.tree-folder').forEach(r =>
          r.classList.toggle('folder-paste-target', r.dataset.path === state.folderTarget));
        treeToggle(row.dataset.path);
      });
      row.addEventListener('contextmenu', e => {
        e.preventDefault();
        openCtxMenu(e.clientX, e.clientY, folderMenuItems(row.dataset.path), row.dataset.path);
      });
    });
    slot.querySelectorAll('.tree-ver').forEach(row => {
      row.addEventListener('click', e => {
        e.stopPropagation();
        const pid = row.dataset.proj, cid = row.dataset.cid;
        if (pid !== (getActiveProject() || {}).id) { openAsset(pid); setTimeout(() => checkoutCommit(cid), 250); return; }
        if (e.metaKey || e.ctrlKey) { toggleVer(cid, 'toggle'); return; }
        if (e.shiftKey) { toggleVer(cid, 'range'); return; }
        checkoutCommit(cid);
      });
      row.addEventListener('dblclick', e => {
        e.preventDefault(); e.stopPropagation();
        const pid = row.dataset.proj;
        if (pid !== (getActiveProject() || {}).id) { openAsset(pid); return; }
        editCommitNote(row.dataset.cid);
      });
      row.addEventListener('contextmenu', e => {
        e.preventDefault();
        e.stopPropagation();
        const pid = row.dataset.proj;
        if (pid !== (getActiveProject() || {}).id) { openAsset(pid); return; }
        openCtxMenu(e.clientX, e.clientY, versionMenuItems(row.dataset.cid), 'revision');
      });
    });
    slot.querySelectorAll('.sel-box').forEach(box => box.addEventListener('click', e => {
      e.stopPropagation();
      toggleSel(box.dataset.pid);
    }));
    // Folder checkboxes (2026.12.4-9): click toggles the folder itself;
    // shift+click range-selects across every visible folder AND asset.
    slot.querySelectorAll('.sel-fbox').forEach(box => box.addEventListener('click', e => {
      e.stopPropagation();
      toggleFolderSel(box.dataset.fpath, e.shiftKey ? 'range' : 'toggle');
    }));
    slot.querySelectorAll('.proj-card').forEach(el => {
      // Hovering an asset shows what it is, not what it is called.
      let hoverTimer = null;
      el.addEventListener('mouseenter', () => {
        hoverTimer = setTimeout(() => hoverShow(el.dataset.proj, el), 180);
      });
      el.addEventListener('mouseleave', () => {
        if (hoverTimer) clearTimeout(hoverTimer);
        hoverHide();
      });
      el.addEventListener('contextmenu', e => {
        e.preventDefault();
        hoverHide();
        openCtxMenu(e.clientX, e.clientY, assetMenuItems(el.dataset.proj),
          (state.projects[el.dataset.proj] || {}).name || 'asset');
      });
      el.addEventListener('click', e => {
        if (e.target.closest('.proj-act-btn') || e.target.closest('.sel-box') || e.target.closest('.tree-caret')) return;
        // The same modifiers the revision rail takes. Selecting assets used to
        // require finding the checklist button first, so dragging several at
        // once was impossible until you knew about a mode you had not seen.
        if (e.metaKey || e.ctrlKey) {
          e.preventDefault();
          if (!state.selectMode) { state.selectMode = true; document.getElementById('left-select-btn').classList.add('bg-white/20'); }
          toggleAssetSel(el.dataset.proj, 'toggle');
          return;
        }
        if (e.shiftKey) {
          e.preventDefault();
          if (!state.selectMode) { state.selectMode = true; document.getElementById('left-select-btn').classList.add('bg-white/20'); }
          toggleAssetSel(el.dataset.proj, 'range');
          return;
        }
        if (state.selectMode) { toggleSel(el.dataset.proj); return; }
        // Clicking an asset is what a later shift-click ranges from. Without
        // this, "click one, shift-click another" had no anchor and selected
        // only the second card.
        assetAnchor = el.dataset.proj;
        hoverHide();
        // THE CLICK ADAPTS TO THE MODE THE STUDIO IS IN. A click that
        // always opened the editor was a trap: in WORLD mode you are
        // placing, in SCENE mode you are arranging - so a model click
        // THERE adds it to the canvas instead of stealing the surface.
        if (window.__worldModeOn) {
          if (typeof worldAddAsset === 'function') {
            worldAddAsset(el.dataset.proj);
            toast('ADDED TO THE WORLD', `${((state.projects[el.dataset.proj] || {}).name) || 'the asset'} is on the block canvas - place it with the ASSET tool.`, 'ok');
            return;
          }
        } else if (typeof sceneModeOn !== 'undefined' && sceneModeOn) {
          if (typeof addAssetToScene === 'function') {
            addAssetToScene(el.dataset.proj);
            return;
          }
        }
        state.activeProjectId = el.dataset.proj;
        state.branchFilter = 'ALL';
        selectedPart = null;
        hideNext();
        syncSettings({ activeProjectId: state.activeProjectId });
        state.lastInstruction = loadInstruction();
        renderAll(); rebuildStage(); refreshPromptPreview();
      });
    });
    slot.querySelectorAll('.proj-act-btn').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const { act, pid } = btn.dataset;
        if (act === 'rename') await renameProject(pid);
        else if (act === 'folder') await moveProject(pid);
        else if (act === 'duplicate') await duplicateProject(pid);
        else if (act === 'delete') await deleteProject(pid);
      });
    });

    // --- Branch pills
    const bSlot = document.getElementById('branch-pills-slot');
    const branchNames = Object.keys(p.branches);
    bSlot.innerHTML = `
      <button class="br-pill px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold whitespace-nowrap border tactile-btn ${state.branchFilter === 'ALL' ? 'bg-white/15 text-white border-white/25' : 'bg-white/[0.04] text-zinc-400 border-white/10'}" data-br="ALL">ALL (${commitCountOf(p)})</button>
      ${branchNames.map(bn => {
        const sel = state.branchFilter === bn;
        return `<button class="br-pill flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold whitespace-nowrap border tactile-btn ${sel ? 'bg-white/15 text-white border-white/30' : 'bg-white/[0.04] text-zinc-300 border-white/10'}" data-br="${escapeHtml(bn)}">
          <span class="w-1.5 h-1.5 rounded-full" style="background:${escapeHtml(p.branches[bn].color || '#d4d4d8')}"></span>${escapeHtml(bn)}
        </button>`;
      }).join('')}`;
    bSlot.querySelectorAll('.br-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        state.branchFilter = btn.dataset.br;
        if (btn.dataset.br !== 'ALL' && p.branches[btn.dataset.br]) checkoutCommit(p.branches[btn.dataset.br].head, true);
        else renderAll();
      });
    });

    // --- Revision rail
    const rail = document.getElementById('commit-rail-slot');
    const list = [...p.commits].reverse().filter(cm => state.branchFilter === 'ALL' || cm.branch === state.branchFilter);
    rail.innerHTML = list.map(cm => {
      const isHead = cm.id === p.headCommitId;
      const picked = (state.verSelection || []).includes(cm.id);
      const col = (p.branches[cm.branch] && p.branches[cm.branch].color) || '#d4d4d8';
      const ok = cm.status === 'PASS';
      return `
        <div class="commit-card p-3 rounded-2xl glass-card-item ${isHead ? 'glass-card-active' : ''} ${picked ? 'ring-1 ring-white/50 bg-white/[0.08]' : ''} cursor-pointer tactile-btn relative overflow-hidden pl-5" data-cid="${escapeHtml(cm.id)}">
          <div class="absolute left-2.5 top-0 bottom-0 w-[2px] opacity-30" style="background:${escapeHtml(col)}"></div>
          <div class="absolute left-[6.5px] top-4 w-2.5 h-2.5 rounded-full border-2 border-[#12141a]" style="background:${escapeHtml(col)}"></div>
          <div class="flex items-center justify-between mb-1.5 gap-1">
            <div class="flex items-center gap-2 min-w-0">
              ${picked ? '<span class="material-symbols-outlined text-[13px] text-white shrink-0">check_circle</span>' : ''}
              <span class="font-mono text-xs font-bold ${isHead ? 'text-white bg-white/10 border-white/20' : 'text-zinc-200 bg-white/[0.06] border-white/10'} px-2 py-0.5 rounded-md border">${escapeHtml(cm.tag)}</span>
              <span class="font-mono text-[10.5px] text-zinc-400" title="${escapeHtml((typeof fullDate === 'function' && cm.createdAt) ? fullDate(cm.createdAt) : '')}">${escapeHtml((typeof fullDate === 'function' && cm.createdAt) ? fullDate(cm.createdAt).slice(5) : cm.time)}</span>
              ${(function () {
                // The AI stamp active when this revision landed: which
                // model made it, from the provenance the rounds record.
                const prov = (typeof provenanceAt === 'function') ? provenanceAt(p.id, cm.createdAt) : null;
                return prov ? `<span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-sky-400/10 text-sky-200 border border-sky-400/25 shrink-0" title="${escapeHtml(prov.note || '')}${prov.chat ? ' — ' + escapeHtml(prov.chat) : ''}">Ⓐ ${escapeHtml(prov.by)}</span>` : '';
              })()}
              ${state.branchFilter === 'ALL' && branchNames.length > 1 ? `<span class="font-mono text-[9.5px] px-1.5 py-0.5 rounded-full border truncate" style="color:${escapeHtml(col)};border-color:${escapeHtml(col)}55;background:${escapeHtml(col)}18">${escapeHtml(cm.branch)}</span>` : ''}
            </div>
            ${ok
              ? `<span class="font-mono text-[9.5px] font-semibold px-2 py-0.5 rounded-full bg-emerald-950/90 text-emerald-300 border border-emerald-500/40 shadow-glow-emerald flex items-center gap-1 shrink-0"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400 ${isHead ? 'animate-tech-pulse text-emerald-400' : ''}"></span>${escapeHtml(p.track === 'prop' ? 'WATERTIGHT' : 'VERIFIED')}</span>`
              : `<span class="font-mono text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-red-950/70 text-red-400 border border-red-500/30 shrink-0">FLAGGED</span>`}
          </div>
          <div class="flex items-start gap-2 mb-1">
            ${cm.thumbnail ? `<img src="${API.BASE}${escapeHtml(cm.thumbnail)}" class="w-11 h-7 rounded-md object-cover border border-white/10 shrink-0 bg-black/60" alt=""/>` : ''}
            <div class="commit-note font-mono text-[11px] text-zinc-200 font-medium leading-snug min-w-0 flex-1 rounded px-1 -mx-1 hover:bg-white/[0.06]" data-cid="${escapeHtml(cm.id)}" title="Double-click to relabel">${escapeHtml(cm.note || '—')}</div>
          </div>
          <div class="flex items-center gap-2 font-mono text-[9.5px] text-zinc-400">
            <span>${escapeHtml(cm.struct || '—')}</span><span class="text-zinc-600">•</span>
            <span>${escapeHtml(cm.bounds || '—')}</span>
            ${ok ? `<span class="text-zinc-600">•</span><span class="text-emerald-400 font-semibold uppercase">${escapeHtml(cm.anim || '')}</span>` : `<span class="text-zinc-600">•</span><span class="text-red-400/80">${cm.errors} error${cm.errors === 1 ? '' : 's'}</span>`}
            <button class="fork-inline-btn ml-auto text-zinc-300 hover:text-white font-semibold" data-fork-cid="${escapeHtml(cm.id)}" title="Fork a branch from ${escapeHtml(cm.tag)}">+ FORK</button>
          </div>
        </div>`;
    }).join('');
    const drop = document.getElementById('ver-drop');
    rail.querySelectorAll('.commit-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('.fork-inline-btn')) return;
        // Ctrl/Cmd picks one, Shift takes the run between, a plain click still
        // just checks the revision out — the thing it has always done.
        if (e.metaKey || e.ctrlKey) { e.preventDefault(); toggleVer(card.dataset.cid, 'toggle'); return; }
        if (e.shiftKey) { e.preventDefault(); toggleVer(card.dataset.cid, 'range'); return; }
        if ((state.verSelection || []).length) { state.verSelection = []; verAnchor = null; }
        checkoutCommit(card.dataset.cid);
      });
      const note = card.querySelector('.commit-note');
      if (note) note.addEventListener('dblclick', e => {
        e.preventDefault(); e.stopPropagation();
        editCommitNote(note.dataset.cid);
      });
      card.addEventListener('contextmenu', e => {
        e.preventDefault();
        openCtxMenu(e.clientX, e.clientY, versionMenuItems(card.dataset.cid),
          (p.commits.find(c => c.id === card.dataset.cid) || {}).tag || 'revision');
      });
    });
    rail.querySelectorAll('.fork-inline-btn').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); promptFork(btn.dataset.forkCid); });
    });

    // --- Right slab
    document.getElementById('mode-target-commit').textContent = `${c.tag} (${p.activeBranch})`;
    document.querySelectorAll('.mode-switch-btn').forEach(btn => {
      const on = btn.dataset.mode === state.activeMode;
      btn.className = `mode-switch-btn flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl font-mono text-[11px] border tactile-btn ${on ? 'font-bold bg-white/20 text-white border-white/25 shadow-sm' : 'font-semibold text-zinc-400 hover:text-zinc-200 border-transparent'}`;
    });
    const helper = {
      edit: `Refining ${escapeHtml(c.tag)} on <span class="text-zinc-100">${escapeHtml(p.activeBranch)}</span> · keeps current source`,
      new_take: `Fresh draft inside <span class="text-zinc-100">${escapeHtml(p.name)}</span> · ignores old geometry`,
      fix: `Repairing <span class="text-red-300">${escapeHtml(c.tag)}</span> · injects compiler diagnostics`,
    };
    document.getElementById('mode-helper-text').innerHTML = helper[state.activeMode];
    const mi = MODE_INFO[state.activeMode];
    document.getElementById('mode-title').textContent = mi.title;
    document.getElementById('mode-icon').textContent = mi.icon;
    const keeps = document.getElementById('mode-keeps');
    keeps.textContent = mi.keeps;
    keeps.className = `font-mono text-[11px] font-semibold ${mi.keepsClass}`;
    document.getElementById('mode-gives').textContent = mi.gives;
    document.getElementById('mode-example').textContent = mi.example[p.track] || mi.example.model;
    renderStyleControls();
    renderStyleSpec();
    document.getElementById('step1-title').textContent =
      ({ edit: `EDIT PROMPT (${c.tag})`, new_take: 'NEW TAKE PROMPT', fix: `REPAIR PROMPT (${c.tag})` })[state.activeMode];

    // The request box is the user's own text — only overwrite it when the
    // value genuinely differs, so typing is never interrupted mid-keystroke.
    const instEl = document.getElementById('operator-instruction');
    if (document.activeElement !== instEl && instEl.value !== (state.lastInstruction || '')) {
      instEl.value = state.lastInstruction || '';
    }
    updateScopeRow();

    document.getElementById('dsl-well').innerHTML = highlightDsl(c.dsl);
    document.getElementById('well-kind-tag').textContent = `${p.track.toUpperCase()} // ${c.tag}`;

    document.getElementById('diag-bounds').textContent = c.bounds || '—';
    document.getElementById('diag-struct').textContent = c.struct || '—';
    document.getElementById('diag-track').textContent = p.track.toUpperCase();
    const ds = document.getElementById('diag-status');
    ds.textContent = c.errors ? `${c.errors} ERR` : '0 ERR';
    ds.className = `font-mono text-[11px] font-semibold ${c.errors ? 'text-red-400' : 'text-emerald-400'}`;
    if (!Object.keys(clipsOf()).length) {
      document.getElementById('anim-name-label').textContent = c.anim || 'static';
    }
    document.getElementById('dock-collapsed-status').textContent = pass ? 'VERIFIED' : 'FLAGGED';

    // --- Quick chips, per track and mode
    const chips = state.activeMode === 'fix'
      ? ['Fix every error', 'Give each box real thickness', 'Reconnect the pivots']
      : p.track === 'model'
        ? ['+ Longer arms', '+ Heavier torso', '+ Add a visor', '+ Idle animation']
        : p.track === 'prop'
          ? ['+ Thicker wall', '+ Taller body', '+ Rounder handle']
          : ['+ More pitting', '+ Stronger veins', '+ Rougher surface'];
    const row = document.getElementById('quick-chips-row');
    row.innerHTML = chips.map(ch =>
      `<button class="chip-btn px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 font-mono text-[10.5px] font-medium text-zinc-300 hover:text-white whitespace-nowrap shrink-0 tactile-btn">${escapeHtml(ch)}</button>`
    ).join('');
    // (2026.12.6-3) The plain wheel scrolls the chip row (the row never
    // wraps — a wrapped second line landed on the bulk bar below it).
    if (!row.dataset.wheelWired) {
      row.dataset.wheelWired = '1';
      row.addEventListener('wheel', ev => {
        if (row.scrollWidth <= row.clientWidth) return;
        ev.preventDefault();
        row.scrollLeft += (ev.deltaY || 0) + (ev.deltaX || 0);
      }, { passive: false });
    }
    row.querySelectorAll('.chip-btn').forEach(b => b.addEventListener('click', () => {
      const inp = document.getElementById('prompt-input');
      inp.value = b.textContent.replace(/^\+\s*/, '');
      inp.focus();
    }));

    // --- Source / report tabs
    document.getElementById('dsl-tab-header').textContent = `SOURCE // ${c.tag} · ${c.branch}`;
    document.getElementById('direct-dsl-editor').value = c.dsl || '';
    paintCompilerReport();

    populateDiffSelectors();
    renderChatHistory();
    updateHardwarePanel();
    // (2026.12.17-4) THE DOCK FOLDS ITS RACK WHEN THERE IS NOTHING TO
    // SCRUB. "the time bar on the bottom... it's too big. Why would you
    // use something that's that big of the width?" A static asset has
    // no playhead, no key ticks, no speed to change - so the rack
    // (time readouts · scrubber · speed · fx · sfx) folds into one
    // STATIC chip and the dock shrinks to what it means. The moment an
    // asset carries clips, the rack is back exactly as it was.
    paintDockAnimState();
    // (2026.12.15-2) THE LIBRARY SEARCH PAINTS AFTER EVERY RENDER. The
    // inline navigate-search (93-library-nav.js) never filters the tree,
    // so its highlight rings have to be re-applied every time the tree
    // is rebuilt - same pattern as the date chip hooks above.
    if (typeof libSearchAfterRender === 'function') { try { libSearchAfterRender(); } catch {} }
  }

  /** (2026.12.21-3) THE REPORT TAB'S ONE PAINTER. The operator's ask:
   * "the errors on the compile source section is not shown on the
   * report and im unable to copy those errors." Two blocks now:
   *
   *   1. THE LIVE DRAFT - the errors sitting in the SOURCE editor right
   *      now (97-livelint's verdict, window.DB_LINT_LAST), shown while
   *      the draft differs from the committed head so a failing draft
   *      is visible on the REPORT tab - with its own COPY button.
   *   2. THE COMMIT'S OWN REPORT - as before, plus a COPY AS A FIX
   *      PACKAGE button beside the tab's COPY PROBLEMS: the rows, the
   *      real source lines, the FIX hints and the fix JSON - the
   *      strata.fixpack.v1 every other error surface copies.
   * Called by renderAll AND by the live lint (dbLintRender), so the
   * tab never disagrees with the editor. */
  function paintCompilerReport() {
    const rep = document.getElementById('compiler-report-slot');
    if (!rep) return;
    const p = getActiveProject(); const c = getActiveCommit();
    if (!p || !c) {
      rep.innerHTML = `<pre class="whitespace-pre-wrap text-[11px] text-zinc-500">(no report - open an asset)</pre>`;
      return;
    }
    const editor = document.getElementById('direct-dsl-editor');
    const draft = (editor && editor.value.trim() && editor.value !== (c.dsl || ''))
      ? (window.DB_LINT_LAST || null) : null;
    let html = '';
    if (draft && (draft.errors || []).length) {
      const shown = (draft.errors || []).slice(0, 8);
      const rest = (draft.errors || []).length - shown.length;
      html += `<div class="mb-2 p-3 rounded-xl bg-red-400/[0.07] border border-red-400/30 flex flex-col gap-1.5">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[14px] text-red-300">error</span>
          <span class="font-mono text-[10px] font-bold text-red-200 uppercase tracking-wide">LIVE DRAFT — ${(draft.errors || []).length} error${(draft.errors || []).length > 1 ? 's' : ''} in the SOURCE editor</span>
          <span class="font-mono text-[9px] text-zinc-500">not committed yet — the panel under the editor lists the same rows</span>
          <div class="flex-1"></div>
          <button id="report-draft-copy" class="px-2.5 py-1 rounded-full bg-red-400/15 hover:bg-red-400/30 border border-red-400/35 font-mono text-[9.5px] font-bold text-red-100 tactile-btn shrink-0">COPY THE DRAFT ERRORS</button>
        </div>
        ${shown.map(d => `
          <div class="font-mono text-[10px] leading-snug break-words">
            <span class="text-red-300 font-bold">E${d.line || 0}</span>
            <span class="text-red-100">${escapeHtml(d.message || '')}</span>
            ${d.fix ? `<span class="text-zinc-400"> — FIX: ${escapeHtml(d.fix)}</span>` : ''}
          </div>`).join('')}
        ${rest > 0 ? `<div class="font-mono text-[9.5px] text-red-300/70">… ${rest} more error${rest > 1 ? 's' : ''} — all of them ride the copy</div>` : ''}
      </div>`;
    }
    html += `<div class="flex items-center gap-2 mb-1.5">
      <span class="font-mono text-[9.5px] uppercase tracking-widest ${c.errors ? 'text-red-300' : 'text-emerald-300'}">${c.tag} — ${c.status}${c.errors ? ` · ${c.errors} error${c.errors === 1 ? '' : 's'}` : ''}</span>
      <div class="flex-1"></div>
      ${c.errors ? `<button id="report-fixpack-copy" class="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/15 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn shrink-0" title="Copy the fix package - every error row, its real source line, its FIX hint, and the fix JSON">COPY AS A FIX PACKAGE</button>` : ''}
    </div>`;
    html += `<pre class="whitespace-pre-wrap text-[11px] ${c.errors ? 'text-red-200/90' : 'text-zinc-300'}">${escapeHtml(c.report || '(no report)')}</pre>`;
    rep.innerHTML = html;
    const dCopy = rep.querySelector('#report-draft-copy');
    if (dCopy) dCopy.addEventListener('click', () => {
      if (window.dbLintFixPackage) copyFixPackage('the live draft', dbLintFixPackage());
    });
    const fCopy = rep.querySelector('#report-fixpack-copy');
    if (fCopy) fCopy.addEventListener('click', () => {
      copyFixPackage(`${p.name} ${c.tag}`, {
        name: p.name, kind: resolvedTrack(p), status: c.status,
        errors: null, report: c.report, source: c.dsl || '',
      });
    });
  }
  window.paintCompilerReport = paintCompilerReport;

  /** (2026.12.17-4) One painter for the dock's anim awareness: clips on
   *  the open asset → the full playback rack; none → the STATIC chip.
   *  Driven by renderAll so a compile that adds the first clip (or a
   *  switch to a bank, which swaps the console for the transport
   *  anyway) repaints the dock with the same breath as everything else. */
  function paintDockAnimState() {
    const cluster = document.getElementById('dock-anim-cluster');
    if (!cluster) return;
    let hasClips = false;
    try { hasClips = Object.keys(clipsOf()).length > 0; } catch { hasClips = false; }
    cluster.dataset.anim = hasClips ? 'clips' : 'none';
    const chip = document.getElementById('dock-static-chip');
    if (chip) {
      chip.classList.toggle('hidden', hasClips);
      chip.classList.toggle('flex', !hasClips);
      const lab = document.getElementById('dock-static-label');
      if (lab && !hasClips) {
        // the compile's own anim line ("static", "2 clip(s)", ...) -
        // the same label the clip chip used to carry.
        const p2 = getActiveProject();
        const cc = p2 && (p2.commits || []).find(x => x.id === p2.activeCommit);
        lab.textContent = (cc && cc.anim) ? String(cc.anim).toUpperCase() : 'STATIC';
      }
    }
  }
  window.paintDockAnimState = paintDockAnimState;

  function renderChatHistory() {
    const p = getActiveProject();
    const slot = document.getElementById('chat-history-slot');
    if (!p || !slot) return;
    const hist = p.chatHistory || [];
    // (2026.12.17-4) the tab is TIME now - the header names both halves
    // (the timeline above, this log below) so the log is findable.
    document.getElementById('history-tab-header').textContent = `TIMELINE & PROMPT LOG // ${p.name}`;
    document.getElementById('history-count-pill').textContent = `${hist.length} ENTR${hist.length === 1 ? 'Y' : 'IES'}`;
    if (!hist.length) {
      slot.innerHTML = `<div class="p-4 rounded-2xl recessed-well font-mono text-[11px] text-zinc-500 text-center">No saved prompts yet for ${escapeHtml(p.name)}.<br/>Every compile is logged here with its prompt and the model's reply.</div>`;
      return;
    }
    slot.innerHTML = hist.map((h, i) => `
      <div class="p-2.5 rounded-2xl glass-card-item flex flex-col gap-1.5">
        <div class="flex items-center justify-between gap-2 font-mono text-[10px]">
          <div class="flex items-center gap-1.5">
            <span class="px-1.5 py-0.5 rounded bg-white/[0.08] text-zinc-200 border border-white/15 uppercase font-bold">${escapeHtml(h.mode || 'edit')}</span>
            <span class="text-zinc-400">${escapeHtml(h.branch || 'main')}</span>
          </div>
          <span class="text-zinc-500">${escapeHtml((h.createdAt || '').slice(0, 16).replace('T', ' '))}</span>
        </div>
        <div class="font-mono text-[11px] text-zinc-200 leading-snug">${escapeHtml(h.userPrompt || '(no instruction note)')}</div>
        <div class="flex items-center gap-1.5 pt-1">
          <button class="hist-use px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[10px] text-zinc-300 tactile-btn" data-idx="${i}">REUSE PROMPT</button>
          ${h.extractedDsl ? `<button class="hist-load px-2 py-0.5 rounded-full bg-white/[0.1] hover:bg-white/[0.2] border border-white/15 font-mono text-[10px] text-zinc-100 tactile-btn" data-idx="${i}">LOAD SOURCE</button>` : ''}
          ${h.engineeredPrompt ? `<button class="hist-peek px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[10px] text-zinc-300 tactile-btn" data-idx="${i}">VIEW PROMPT</button>` : ''}
        </div>
      </div>`).join('');

    slot.querySelectorAll('.hist-use').forEach(b => b.addEventListener('click', async () => {
      const it = hist[+b.dataset.idx]; if (!it) return;
      state.lastInstruction = it.userPrompt || '';
      document.getElementById('prompt-input').value = it.userPrompt || '';
      switchRightTab('workbench'); renderAll(); await refreshPromptPreview();
      toast('PROMPT RESTORED', 'Loaded into the Step 1 composer');
    }));
    slot.querySelectorAll('.hist-load').forEach(b => b.addEventListener('click', () => {
      const it = hist[+b.dataset.idx]; if (!it) return;
      document.getElementById('ai-cassette-input').value = it.rawAiResponse || it.extractedDsl || '';
      switchRightTab('workbench');
      toast('RESPONSE LOADED', 'Ready to compile in Step 2');
    }));
    slot.querySelectorAll('.hist-peek').forEach(b => b.addEventListener('click', () => {
      const it = hist[+b.dataset.idx]; if (!it) return;
      const well = document.getElementById('prompt-peek-well');
      well.textContent = it.engineeredPrompt;
      well.classList.remove('hidden');
      document.getElementById('dsl-toggle-label').textContent = 'HIDE PROMPT';
      switchRightTab('workbench');
      toast('ARCHIVED PROMPT', `${it.engineeredPrompt.length.toLocaleString()} chars as sent`);
    }));
  }

