/* =====================================================================
 * DesignBridge Studio - 27-ctx-menu.js
 * CONTEXT MENU - asset/folder/revision actions, folder CRUD.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * CONTEXT MENU
   * One component, four action sets. The per-card hover buttons were cramped
   * and had to be hunted for; a right-click is where everyone already looks,
   * and it leaves room for actions that never fit in a 20px square.
   * ===================================================================== */
  const ctxMenu = document.getElementById('ctx-menu');
  const ctxBody = document.getElementById('ctx-menu-body');

  function closeCtxMenu() { ctxMenu.classList.add('hidden'); }

  /** items: {label, icon, hint, danger, disabled, children, run} — a `children`
   *  entry opens in place with a back row, so nothing needs hover timing. */
  function openCtxMenu(x, y, items, title) {
    const paint = (list, crumb) => {
      ctxBody.innerHTML = '';
      if (crumb) {
        const back = document.createElement('button');
        back.className = 'w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-white/[0.08] font-mono text-[10.5px] text-zinc-400';
        back.innerHTML = `<span class="material-symbols-outlined text-[12px]">chevron_left</span><span>${escapeHtml(crumb)}</span>`;
        back.addEventListener('click', e => { e.stopPropagation(); paint(items, ''); });
        ctxBody.appendChild(back);
        ctxBody.appendChild(Object.assign(document.createElement('div'),
          { className: 'h-[1px] bg-white/[0.08] my-1' }));
      } else if (title) {
        const head = document.createElement('div');
        head.className = 'px-3 py-1.5 font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider truncate';
        head.textContent = title;
        ctxBody.appendChild(head);
        ctxBody.appendChild(Object.assign(document.createElement('div'),
          { className: 'h-[1px] bg-white/[0.08] mb-1' }));
      }
      list.forEach(it => {
        if (it === '-') {
          ctxBody.appendChild(Object.assign(document.createElement('div'),
            { className: 'h-[1px] bg-white/[0.08] my-1' }));
          return;
        }
        const row = document.createElement('button');
        row.disabled = !!it.disabled;
        row.className = 'w-full flex items-center gap-2 px-3 py-1.5 text-left font-mono text-[11px] '
          + (it.disabled ? 'text-zinc-600 cursor-not-allowed'
            : it.danger ? 'text-red-300 hover:bg-red-500/15' : 'text-zinc-200 hover:bg-white/[0.08]');
        row.innerHTML =
          `<span class="material-symbols-outlined text-[13px] ${it.disabled ? 'text-zinc-600' : it.danger ? 'text-red-300' : 'text-zinc-400'}">${escapeHtml(it.icon || 'chevron_right')}</span>`
          + `<span class="flex-1 truncate">${escapeHtml(it.label)}</span>`
          + (it.children ? '<span class="material-symbols-outlined text-[13px] text-zinc-500">chevron_right</span>'
            : it.hint ? `<span class="font-mono text-[9.5px] text-zinc-500 shrink-0">${escapeHtml(it.hint)}</span>` : '');
        row.addEventListener('click', e => {
          e.stopPropagation();
          if (it.disabled) return;
          if (it.children) { paint(it.children, it.label); return; }
          closeCtxMenu();
          // Two names for the same thing: the older callers named the
          // callback `onPick`, the newer ones `run`. Both must work — a
          // menu row that silently does nothing (or throws "run is not a
          // function") is indistinguishable from a broken feature.
          const fn = it.run || it.onPick;
          if (typeof fn !== 'function') return;
          try { fn(); } catch (err) { toast('ACTION FAILED', err.message, 'err'); }
        });
        ctxBody.appendChild(row);
      });
      // Placed after painting, because the height is only known now.
      ctxOpenedAt = performance.now();
      ctxMenu.classList.remove('hidden');
      const r = ctxMenu.getBoundingClientRect();
      ctxMenu.style.left = `${Math.min(x, innerWidth - r.width - 8)}px`;
      ctxMenu.style.top = `${Math.min(y, innerHeight - r.height - 8)}px`;
    };
    paint(items, '');
  }

  // The click that opens the menu must not also close it, and a scroll
  // anywhere in the app must not either: panels scroll themselves on focus,
  // which closed the menu the instant it appeared.
  let ctxOpenedAt = 0;
  document.addEventListener('click', e => {
    if (performance.now() - ctxOpenedAt < 250) return;
    // a synthetic or focus-driven click can carry document (or a text node)
    // as its target, which has no closest - close on those too.
    if (!(e.target && e.target.closest)) { closeCtxMenu(); return; }
    if (!e.target.closest('#ctx-menu')) closeCtxMenu();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeCtxMenu(); }, true);
  window.addEventListener('blur', closeCtxMenu);
  window.addEventListener('resize', closeCtxMenu);

  const EXPORT_FORMATS = [
    // THE SETTINGS-DRIVEN EXPORT (2026.12.4-10): the per-track mapping
    // from the SETTINGS page ("the model leaves as .json and the texture
    // as .jpg"), resolved through the scope ladder — global, project,
    // folder — for every asset in the round. First in the list because
    // it is the one that never needs thinking about: set it once, pick
    // it forever.
    { fmt: 'mapped', label: 'Per export settings (mapping)' },
    { fmt: 'glb', label: 'glTF binary (.glb)' },
    { fmt: 'obj', label: 'Wavefront (.obj)' },
    { fmt: 'json', label: 'Engine JSON' },
    { fmt: 'png', label: 'Texture PNG' },
    // SFX GENERATION: the authored sound cues rendered as real .wav files
    // (bank zip + sfx.json manifest). Assets without sfx statements get an
    // honest error from the server, same as any other missing export.
    { fmt: 'sfx', label: 'Sound bank (.wav zip)' },
    // VFX GENERATION (2026.12.6-2): the authored visual effects resolved
    // as engine-readable JSON (bank zip + vfx.json manifest, one file per
    // effect). Same shape as the sound bank door.
    { fmt: 'vfx', label: 'VFX bank (.json zip)' },
  ];

  function assetMenuItems(pid) {
    const p = state.projects[pid];
    if (!p) return [];
    const many = Object.keys(state.projects).length > 1;
    const inSel = state.selection.includes(pid);

    // Right-clicking one of several selected assets acts on all of them.
    // Acting on the one under the cursor while five sat selected was the
    // single most surprising thing in the app: you moved one and the other
    // four stayed put, with nothing to say why.
    const batch = inSel && state.selection.length > 1 ? state.selection.slice() : null;
    if (batch) {
      const n = batch.length;
      return [
        { label: `${n} assets selected`, icon: 'checklist', disabled: true },
        '-',
        { label: `Copy ${n}`, icon: 'content_copy', run: () => CLIPBOARD.copyAssets(batch) },
        { label: `Cut ${n}`, icon: 'content_cut', run: () => CLIPBOARD.cutAssets(batch) },
        { label: `Paste into this folder`, icon: 'content_paste',
          disabled: !CLIPBOARD.mode,
          hint: CLIPBOARD.mode ? '' : 'clipboard empty',
          run: () => CLIPBOARD.pasteInto(p.folder || '') },
        '-',
        { label: `Move ${n} to folder…`, icon: 'drive_file_move',
          run: () => openFolderPicker('__selection__') },
        {
          label: `Set track on ${n}`, icon: 'category',
          children: ['auto', 'model', 'prop', 'texture', 'structure', 'flora', 'sfx', 'vfx'].map(tk => ({
            label: TRACK_LABELS[tk], icon: TRACK_ICONS[tk],
            run: () => selectionAction('track', { track: tk }, 'TRACK CHANGED'),
          })),
        },
        { label: `Rename ${n} from JSON…`, icon: 'edit', run: () => openRename('assets') },
        {
          label: `Export ${n}`, icon: 'download', children: [
            { label: 'Latest revision of each', icon: 'bolt', children: EXPORT_FORMATS.map(f => ({
              label: f.label, icon: 'download', run: () => exportAssets(batch, f.fmt, 'head') })) },
            { label: 'Every revision of each', icon: 'history', children: EXPORT_FORMATS.map(f => ({
              label: f.label, icon: 'download', run: () => exportAssets(batch, f.fmt, 'all') })) },
          ],
        },
        '-',
        { label: 'Just this one instead', icon: 'filter_1',
          run: () => { state.selection = [pid]; renderAll(); } },
        { label: 'Clear selection', icon: 'close', run: () => setSelectMode(false) },
        '-',
        { label: `Delete ${n} assets`, icon: 'delete', danger: true,
          run: async () => {
            const names = batch.slice(0, 4).map(id => (state.projects[id] || {}).name || id);
            if (!await askConfirm({
              title: `Delete ${n} assets`, danger: true,
              body: names.join(', ') + (n > 4 ? `, and ${n - 4} more` : '')
                + '\n\nEvery revision in them goes too. This cannot be undone.',
            })) return;
            await selectionAction('delete', {}, 'ASSETS DELETED');
          } },
      ];
    }
    return [
      { label: 'Open', icon: 'open_in_new', run: () => openAsset(pid) },
      { label: 'Identity card', icon: 'badge',
        hint: 'who it is',
        run: () => openIdentityCard({ asset: p.name }) },
      { label: 'New version', icon: 'add', hint: 'blank', run: () => { openAsset(pid); setTimeout(() => startFresh({ from: '', mode: 'edit' }), 300); } },
      '-',
      { label: 'Copy', icon: 'content_copy', run: () => CLIPBOARD.copyAssets([pid]) },
      { label: 'Cut', icon: 'content_cut', run: () => CLIPBOARD.cutAssets([pid]) },
      { label: 'Paste into this folder', icon: 'content_paste',
        disabled: !CLIPBOARD.mode,
        hint: CLIPBOARD.mode ? '' : 'clipboard empty',
        run: () => CLIPBOARD.pasteInto(p.folder || '') },
      '-',
      { label: 'Rename…', icon: 'edit', run: () => renameProject(pid) },
      { label: 'Move to folder…', icon: 'drive_file_move', run: () => openFolderPicker(pid) },
      { label: 'Duplicate', icon: 'content_copy', run: () => duplicateProject(pid) },
      {
        label: 'Set track', icon: 'category', children: ['auto', 'model', 'prop', 'texture', 'structure', 'flora', 'sfx', 'vfx'].map(tk => ({
          label: TRACK_LABELS[tk], icon: TRACK_ICONS[tk], hint: p.track === tk ? 'current' : '',
          disabled: p.track === tk,
          run: async () => {
            const boot = await apiCall('/api/projects/track', { method: 'POST', body: JSON.stringify({ projectId: pid, track: tk }) });
            await afterMutation(boot, 'TRACK CHANGED', `${p.name} → ${TRACK_LABELS[tk]}`);
          },
        })),
      },
      { label: `What can a ${TRACK_LABELS[resolvedTrack(p)] || 'build'} do?`, icon: 'fact_check',
        hint: 'feature matrix',
        run: () => openFeatureMatrix(resolvedTrack(p)) },
      {
        label: 'Export', icon: 'download', children: [
          { label: 'Head revision', icon: 'bolt', children: EXPORT_FORMATS.map(f => ({ label: f.label, icon: 'download', run: () => exportAssets([pid], f.fmt, 'head') })) },
          { label: 'Every revision', icon: 'history', children: EXPORT_FORMATS.map(f => ({ label: f.label, icon: 'download', run: () => exportAssets([pid], f.fmt, 'all') })) },
          { label: 'Whole repository (.zip)', icon: 'folder_zip', run: () => { state.activeProjectId = pid; triggerExport('repo'); } },
        ],
      },
      '-',
      { label: inSel ? 'Remove from selection' : 'Add to selection', icon: 'checklist',
        run: () => { if (!state.selectMode) setSelectMode(true); toggleSel(pid); renderAll(); } },
      '-',
      { label: 'Delete asset', icon: 'delete', danger: true, disabled: !many, run: () => deleteProject(pid) },
    ];
  }

  /** Everything at a folder path or nested under it. */
  function assetsUnder(path) {
    const pre = path + '/';
    return Object.values(state.projects)
      .filter(p => {
        const f = (p.folder || '').trim();
        return f === path || f.startsWith(pre);
      })
      .map(p => p.id);
  }

  function folderMenuItems(path) {
    const ids = assetsUnder(path);
    const n = ids.length;
    const leaf = path.split('/').pop();
    // Does this folder carry its own art direction? The chip on the menu
    // row answers before it is opened, from the same list the SETUP card
    // reads, so the two can never disagree.
    const folderLock = ((state.locks || []).find(l => l.scope === 'dir:' + path) || {}).body || '';
    // Is THIS folder one of a multi-folder selection (2026.12.4-9)? Then
    // the fix rounds scope to every selected folder at once.
    const selFolders = (state.folderSelection || []).filter(f => f !== path);
    const fixFolders = selFolders.length ? [path, ...selFolders] : null;
    return [
      // FIX ALL IN THIS FOLDER, top-level and first. It used to hide two
      // menus deep (Batch rounds -> Fix all errors in this folder), which
      // reads as "not there" to anyone who is not already looking for it.
      // The hint shows the broken count before the dialog opens. When
      // other folders are ticked, the round scopes to ALL of them.
      { label: fixFolders && fixFolders.length > 1
          ? `Fix all across ${fixFolders.length} selected folders…`
          : 'Fix all in this folder…', icon: 'healing',
        hint: (() => {
          const scope = fixFolders
            ? ids.concat(...fixFolders.slice(1).map(f => assetsUnder(f))) : ids;
          const uniq = [...new Set(scope)];
          const broken = uniq.filter(id => {
            const p = state.projects[id] || {};
            const head = (p.commits || []).find(c => c.id === p.headCommitId)
              || (p.commits || []).slice(-1)[0];
            return head && (head.status || 'PASS') !== 'PASS';
          }).length;
          return broken ? `${broken} broken` : 'all compile';
        })(),
        run: () => bwOpen('fix', path, fixFolders || undefined) },
      // (2026.12.5-3) ADD MISSING ANIMATIONS - "the user adds a new
      // animation requirement to a folder... check if the animations are
      // there or not of all the members, and for the ones that still
      // don't have them generate the prompt". Right where the folder is.
      { label: 'Add missing animations…', icon: 'motion_photos_on',
        hint: 'catch the rigs up to the folder\'s required clips',
        disabled: !ids.length,
        run: () => selBatchMissingAnims(ids, ids) },
      // (2026.12.6-2) FULL CUSTOMIZATION BATCH for the folder: one
      // AI-authored JSON for every configuration surface - the folder's
      // animation requirement, art direction + palette, texture
      // bindings, blockshape, sizes, export formats - previewed, then
      // applied (85-customize.js).
      { label: 'Customize this folder (JSON)…', icon: 'tune',
        hint: 'one AI JSON · every setting · previewed',
        run: () => openBatchCustomize(null, path) },
      { label: `Select all ${n} inside`, icon: 'checklist', disabled: !n,
        run: () => { state.selectMode = true; state.selection = ids; renderAll(); } },
      { label: 'Folder card', icon: 'badge',
        hint: folderLock ? 'art direction set' : 'identity + overrides',
        run: () => openIdentityCard({ folder: path }) },
      {
        label: `Export all ${n}`, icon: 'download', disabled: !n, children: [
          { label: 'Latest revision of each', icon: 'bolt', children: EXPORT_FORMATS.map(f => ({
            label: f.label, icon: 'download', run: () => exportAssets(ids, f.fmt, 'head') })) },
          { label: 'Every revision of each', icon: 'history', children: EXPORT_FORMATS.map(f => ({
            label: f.label, icon: 'download', run: () => exportAssets(ids, f.fmt, 'all') })) },
        ],
      },
      '-',
      { label: `Copy folder (${n} inside)`, icon: 'content_copy', disabled: !n,
        run: () => CLIPBOARD.copyFolder(path) },
      { label: `Cut folder (${n} inside)`, icon: 'content_cut', disabled: !n,
        run: () => CLIPBOARD.cutFolder(path) },
      { label: 'Paste into', icon: 'content_paste',
        disabled: !CLIPBOARD.mode,
        hint: CLIPBOARD.mode ? '' : 'clipboard empty',
        run: () => CLIPBOARD.pasteInto(path) },
      { label: 'Undo', icon: 'undo', run: () => CLIPBOARD.undo() },
      { label: 'Redo', icon: 'redo', run: () => CLIPBOARD.redo() },
      '-',
      {
        /* The style palette of a folder is its dir:-scoped style lock —
         * now edited on THE SETTINGS PAGE (2026.12.4-10), reached from
         * the folder itself so "this folder looks wrong" never has to
         * become a hunt. The right-click opens the SAME page the
         * SETTINGS button opens, with this folder already picked. */
        label: 'Style palette for this folder…', icon: 'palette',
        hint: folderLock.trim() ? 'locked' : '',
        children: [
          { label: 'Open this folder’s settings', icon: 'tune', hint: 'settings page',
            run: () => openSettingsPage('dir:' + path) },
          { label: 'Clear this folder’s style lock', icon: 'lock_open', danger: true,
            disabled: !folderLock.trim(),
            hint: folderLock.trim() ? '' : 'nothing set',
            run: () => quickFolderStyleLock(path, true) },
        ],
      },
      {
        label: 'Batch rounds', icon: 'build_circle',
        children: bwFolderMenuItems(path),
      },
      { label: 'New sub-folder here…', icon: 'create_new_folder', run: () => newFolder(path) },
      { label: 'New asset here', icon: 'add', run: () => openNewDesign(path) },
      { label: 'New batch here', icon: 'playlist_add', run: () => { openBulk(); presetFolder('bulk-folder-select', 'bulk-folder', path); } },
      { label: 'Intake here', icon: 'move_to_inbox', run: () => { openIntake(); presetFilingOptions(document.getElementById('intake-filing'), path); } },
      '-',
      { label: 'Rename folder…', icon: 'drive_file_rename_outline', run: () => renameFolder(path, leaf) },
      { label: 'Remove folder', icon: 'folder_delete', danger: true, disabled: !!n,
        hint: n ? 'not empty' : '',
        run: () => removeFolder(path) },
      { label: 'Move contents to…', icon: 'drive_file_move', disabled: !n,
        run: () => { state.selectMode = true; state.selection = ids; renderAll(); openFolderPicker('__selection__'); } },
      '-',
      { label: treeOpen(path) ? 'Collapse' : 'Expand', icon: 'unfold_less', run: () => treeToggle(path) },
    ];
  }

  /** The folder's style lock, cleared from the right-click. Setting and
   *  editing the lock moved to THE SETTINGS PAGE (2026.12.4-10) — the
   *  same page the SETTINGS button opens, with this folder preselected —
   *  so the folder's palette is edited in the same room as the project
   *  and studio ones instead of a one-off dialog. */
  async function quickFolderStyleLock(path, clearing) {
    if (!requireServer()) return;
    const scope = 'dir:' + path;
    let current = '';
    try {
      const r = await apiCall('/api/locks', { method: 'POST', body: JSON.stringify({}) });
      current = ((r.locks || []).find(l => l.scope === scope) || {}).body || '';
      state.locks = r.locks || [];          // keeps the SETUP card honest too
    } catch {}
    if (!clearing) { openSettingsPage(scope); return; }
    if (!current.trim()) return;
    if (!await askConfirm({
      title: 'CLEAR THIS FOLDER’S STYLE LOCK', danger: true,
      body: `${path}/ goes back to whatever the project and studio locks say. Assets are not touched.`,
      confirmLabel: 'CLEAR',
    })) return;
    try {
      await apiCall('/api/locks/set', { method: 'POST',
        body: JSON.stringify({ scope, body: '' }) });
      try {
        const r = await apiCall('/api/locks', { method: 'POST', body: JSON.stringify({}) });
        state.locks = r.locks || [];
      } catch {}
      await refreshPromptPreview();
      toast('FOLDER LOCK CLEARED', `${path}/ follows the broader locks again`, 'ok');
    } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
  }

  function n_Assets(path) { return assetsUnder(path).length; }

  /** A new-thing modal opened from a folder should already be pointed at it. */
  function presetFolder(selectId, inputId, path) {
    setTimeout(() => {
      const sel = document.getElementById(selectId);
      if (!sel) return;
      const has = [...sel.options].some(o => o.value === path);
      if (has) { sel.value = path; }
      else {
        sel.value = '__new__';
        const inp = document.getElementById(inputId);
        if (inp) inp.value = path;
      }
      sel.dispatchEvent(new Event('change'));
    }, 60);
  }

  /** Folders are real now, so one can exist before anything is in it - which
   *  is what makes a sub-folder possible at all. Five levels deep is the cap. */
  async function newFolder(parent) {
    if (!requireServer()) return;
    const depth = parent ? parent.split('/').length : 0;
    if (depth >= 5) {
      toast('TOO DEEP', 'Five levels is the limit — past that a tree is harder to read than a flat list.', 'warn');
      return;
    }
    const name = await askText({
      icon: 'create_new_folder',
      title: parent ? 'New folder inside' : 'New folder',
      body: parent || '',
      label: 'Folder name',
      prefix: parent ? parent + '/' : '',
      value: '',
      placeholder: 'mobs',
      help: `Five levels deep is the limit. You are ${depth} deep here.`,
      confirmLabel: 'CREATE',
    });
    if (name === null) return;
    const leaf = String(name).trim().split('/').map(x => x.trim()).filter(Boolean).join('/');
    if (!leaf) return;
    const path = parent ? `${parent}/${leaf}` : leaf;
    try {
      const boot = await apiCall('/api/folders/create', {
        method: 'POST', body: JSON.stringify({ path }),
      });
      // Make sure the new folder is visible rather than hidden in a closed parent.
      const list = treeToggled();
      path.split('/').forEach((_, i) => {
        const key = path.split('/').slice(0, i + 1).join('/');
        const at = list.indexOf(key);
        if (at >= 0) list.splice(at, 1);
      });
      syncSettings({ treeToggled: list.slice() });
      await afterMutation(boot, 'FOLDER CREATED', path);
    } catch (err) { toast('FOLDER FAILED', err.message, 'err'); }
  }

  async function removeFolder(path) {
    if (!requireServer()) return;
    try {
      const boot = await apiCall('/api/folders/delete', {
        method: 'POST', body: JSON.stringify({ path }),
      });
      await afterMutation(boot, 'FOLDER REMOVED', path);
    } catch (err) { toast('REMOVE FAILED', err.message, 'err'); }
  }

  /** Renaming a folder rewrites a path prefix across every asset under it. */
  async function renameFolder(path, leaf) {
    if (!requireServer()) return;
    // Only the leaf is editable. Offering the whole path meant a rename
    // silently moved the folder out of its parent, which is a different
    // operation that happens to share a text box.
    const segs = path.split('/');
    const parent = segs.slice(0, -1).join('/');
    const n = assetsUnder(path).length;
    const typed = await askText({
      icon: 'drive_file_rename_outline',
      title: 'Rename folder',
      confirmLabel: 'RENAME',
      body: n ? `${n} asset${n === 1 ? '' : 's'} inside, and everything nested under it, keep their place.`
              : 'This folder is empty.',
      label: 'Folder name',
      prefix: parent ? parent + '/' : '',
      value: segs[segs.length - 1],
      help: parent
        ? 'The parent path is fixed — use Move contents to… to put it somewhere else.'
        : 'A top-level folder. Type a / to nest it under something.',
    });
    if (typed === null) return;
    const leafNext = String(typed).trim().split('/').map(x => x.trim()).filter(Boolean).join('/');
    if (!leafNext) return;
    const to = parent ? `${parent}/${leafNext}` : leafNext;
    if (to === path) return;
    try {
      const boot = await apiCall('/api/projects/action', {
        method: 'POST', body: JSON.stringify({ action: 'refolder', from: path, to }),
      });
      const done = (boot.done || []).length;
      const failed = boot.failed || [];
      await afterMutation(boot, 'FOLDER RENAMED',
        `${path} → ${to} · ${done} asset${done === 1 ? '' : 's'}`
        + (failed.length ? ` · ${failed.length} refused` : ''),
        failed.length ? 'warn' : 'ok');
    } catch (err) { toast('RENAME FAILED', err.message, 'err'); }
  }

  /** Put an asset on screen: open the folders above it, scroll to it, and
   *  say where it landed. Finding something and then having to hunt for it
   *  in the list is not finding it. */
  function revealAsset(pid, opts) {
    const p = state.projects[pid];
    if (!p) return;
    const folder = p.folder || '';
    if (folder) {
      const segs = folder.split('/');
      const list = treeToggled();
      let changed = false;
      segs.forEach((_, i) => {
        const key = segs.slice(0, i + 1).join('/');
        const at = list.indexOf(key);
        if (at >= 0) { list.splice(at, 1); changed = true; }
      });
      if (changed) {
        syncSettings({ treeToggled: list.slice() });
        renderAll();
      }
    }
    // After the render, so the card exists to scroll to.
    setTimeout(() => {
      const card = document.querySelector(`.proj-card[data-proj="${pid}"]`);
      if (!card) return;
      const host = document.getElementById('project-list-slot');
      const r = card.getBoundingClientRect();
      const hr = host ? host.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const offscreen = r.top < hr.top || r.bottom > hr.bottom;
      if (offscreen) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (offscreen || (opts && opts.flash)) {
        card.classList.remove('reveal-flash');
        void card.offsetWidth;                 // restart the animation
        card.classList.add('reveal-flash');
        setTimeout(() => card.classList.remove('reveal-flash'), 1600);
      }
    }, 60);
  }

  async function openAsset(pid) {
    if (!state.projects[pid]) return;
    state.activeProjectId = pid;
    state.branchFilter = 'ALL';
    state.verSelection = [];
    selectedPart = null;
    hideNext();
    syncSettings({ activeProjectId: pid });
    state.lastInstruction = loadInstruction();
    // The bootstrap carries only the head revision; the rail, the DAG and
    // the chat history need the whole story, fetched here once.
    await ensureProjectLoaded(pid);
    renderAll(); loadPalettes(); loadAssetMeta(); rebuildStage(); refreshPromptPreview();
    revealAsset(pid);
  }

  /** Shared by every export path, so the version scope means one thing.
   *  (2026.12.5-1) The direct route - for the small, everyday handful.
   *  8+ assets route through exportAssetsRouted into a JOB with a
   *  progress HUD (80-export-jobs.js): counts, current asset, ETA,
   *  CANCEL. The callers below all use the router, so every door in
   *  the studio gets both behaviours from one place. */
  function exportAssets(ids, fmt, scope, commitIds, zipName) {
    if (!ids.length || !requireServer()) return;
    const q = new URLSearchParams({ ids: ids.join(','), fmt, versions: scope || 'head' });
    if (commitIds && commitIds.length) q.set('commits', commitIds.join(','));
    if (zipName) q.set('name', zipName);
    const what = scope === 'all' ? 'every revision'
      : scope === 'picked' ? `${(commitIds || []).length} revision(s)` : 'head revision';
    downloadFrom(`${API.BASE}/api/export/bulk.zip?${q}`,
      `ZIPPING ${ids.length} ASSET${ids.length === 1 ? '' : 'S'}…`,
      `${what} · ${fmt.toUpperCase()}`)
      .then(res => toast('DOWNLOADED', `${res.name} · ${prettyBytes(res.bytes)}`, 'ok'))
      .catch(err => toast('EXPORT FAILED', err.message, 'err'));
  }
  window.exportAssets = exportAssets;

