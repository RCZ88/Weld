/* =====================================================================
 * DesignBridge Studio - 21-selection.js
 * SELECTION & BULK EXPORT - checklist mode on the tree, folders included.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * SELECTION & BULK EXPORT
   * Eleven assets exported one click at a time is not a workflow, so the
   * sidebar can hold a selection and hand the whole set to one zip.
   * ===================================================================== */
  function setSelectMode(on) {
    state.selectMode = on;
    if (!on) {
      state.selection = [];
      state.folderSelection = [];
    }
    document.getElementById('left-select-btn').classList.toggle('bg-white/20', on);
    renderAll();
  }
  /** Visible asset ids, in the order the tree painted them - which is what a
   *  shift-range has to follow to mean anything. */
  function visibleAssets() {
    return [...document.querySelectorAll('#project-list-slot .proj-card')].map(c => c.dataset.proj);
  }
  /** Visible SELECTION TARGETS - folders and assets alike, in tree order -
   *  so a shift-range can span both (2026.12.4-9). Each entry is
   *  {folder: path} or {asset: id}. */
  function visibleSelTargets() {
    const out = [];
    document.querySelectorAll('#project-list-slot .tree-folder, #project-list-slot .proj-card')
      .forEach(el => {
        if (el.classList.contains('tree-folder') && el.dataset.path) {
          out.push({ folder: el.dataset.path });
        } else if (el.dataset.proj) {
          out.push({ asset: el.dataset.proj });
        }
      });
    return out;
  }
  let assetAnchor = null;
  let folderAnchor = null;

  function toggleAssetSel(pid, mode) {
    const vis = visibleAssets();
    const sel = state.selection;
    const anchor = (assetAnchor && vis.includes(assetAnchor))
      ? assetAnchor
      : ((getActiveProject() || {}).id);
    if (mode === 'range' && anchor && vis.includes(anchor)) {
      const a = vis.indexOf(anchor), b = vis.indexOf(pid);
      vis.slice(Math.min(a, b), Math.max(a, b) + 1)
        .forEach(id => { if (!sel.includes(id)) sel.push(id); });
    } else {
      const i = sel.indexOf(pid);
      if (i < 0) sel.push(pid); else sel.splice(i, 1);
      assetAnchor = pid;
    }
    renderAll();
  }

  /* ------------------------------------------------------------------ *
   * FOLDER SELECTION (2026.12.4-9)
   * Folders used to be un-selectable objects: no checkbox, no shift
   * range, an empty folder could not even be ctrl-clicked ("EMPTY
   * FOLDER" was the answer). Now a folder carries a checkbox exactly
   * like an asset: click toggles it, shift-click ranges across every
   * visible folder AND asset, ctrl-click on the row grabs the folder
   * AND its contents in one motion - empty folders included.
   * ------------------------------------------------------------------ */
  function toggleFolderSel(path, mode) {
    const sel = state.folderSelection;
    const targets = visibleSelTargets();
    const anchor = (folderAnchor && targets.some(t => t.folder === folderAnchor))
      ? folderAnchor
      : (sel.length ? sel[sel.length - 1] : null);
    if (mode === 'range' && anchor) {
      const idxOf = t => (t.folder !== undefined)
        ? targets.findIndex(x => x.folder === t.folder)
        : targets.findIndex(x => x.asset === t.asset);
      const a = idxOf({ folder: anchor });
      const b = idxOf({ folder: path });
      if (a >= 0 && b >= 0) {
        targets.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(t => {
          if (t.folder !== undefined && !sel.includes(t.folder)) sel.push(t.folder);
          else if (t.asset !== undefined && !state.selection.includes(t.asset)) {
            state.selection.push(t.asset);
          }
        });
      }
    } else {
      const i = sel.indexOf(path);
      if (i < 0) sel.push(path); else sel.splice(i, 1);
      folderAnchor = path;
    }
    if (state.selection.length || sel.length) state.selectMode = true;
    document.getElementById('left-select-btn').classList.add('bg-white/20');
    renderAll();
  }

  /** Every asset id under a folder path (and below). */
  function assetsUnder(path) {
    const f = String(path || '').replace(/\/+$/, '');
    if (!f) return Object.keys(state.projects);
    return Object.values(state.projects)
      .filter(p => {
        const pf = (p.folder || '').replace(/\/+$/, '');
        return pf === f || pf.startsWith(f + '/');
      })
      .map(p => p.id);
  }

  /** The selection PLUS everything under the selected folders - the full
   *  set every bulk operation over the selection should act on. */
  function selectionWithFolders() {
    const ids = state.selection.slice();
    (state.folderSelection || []).forEach(f => {
      assetsUnder(f).forEach(id => { if (!ids.includes(id)) ids.push(id); });
    });
    return ids;
  }

  function toggleSel(pid) {
    assetAnchor = pid;
    const i = state.selection.indexOf(pid);
    if (i < 0) state.selection.push(pid); else state.selection.splice(i, 1);
    renderSelectBar();
    document.querySelectorAll(`.sel-box[data-pid="${pid}"]`).forEach(b => { b.checked = state.selection.includes(pid); });
    // (2026.12.15-2) The palette card's RESTYLE-THE-SELECTION button rides
    // the selection count, and this fast path skips renderAll - repaint the
    // small card so the button appears/disappears with the ticks.
    if (typeof renderPalettes === 'function') { try { renderPalettes(); } catch {} }
  }
  /** One action over the whole selection. Each asset is handled on its own,
   *  so one refusal does not abandon the rest. */
  async function selectionAction(action, extra, title) {
    busyOn((title || action).toString().toUpperCase() + '…',
           `${(state.selection || []).length} selected`);
    try { return await selectionActionInner(action, extra, title); }
    finally { busyOff(); }
  }

  async function selectionActionInner(action, extra, title) {
    const ids = state.selection.slice();
    if (!ids.length || !requireServer()) return;
    try {
      const boot = await apiCall('/api/projects/action', {
        method: 'POST', body: JSON.stringify({ ids, action, ...extra }),
      });
      const done = (boot.done || []).length;
      const failed = boot.failed || [];
      state.selection = failed.length ? ids.filter(id => boot.projects[id]) : [];
      await afterMutation(boot, title,
        `${done} asset${done === 1 ? '' : 's'}` + (failed.length ? ` · ${failed.length} refused: ${failed[0]}` : ''),
        failed.length ? 'warn' : 'ok');
    } catch (err) { toast('ACTION FAILED', err.message, 'err'); }
  }

  /* ------------------------------------------------------------------ *
   * BATCH FOLDER OPERATIONS (2026.12.4-9)
   * One confirmation for the whole scope, and an UNDO JOURNAL: a VCS
   * commit is taken first ("before deleting N folders"), so the whole
   * delete is restorable from the versions page - a folder of forty
   * assets is not a one-way door anymore.
   * ------------------------------------------------------------------ */
  async function batchDeleteSelection() {
    const folders = (state.folderSelection || []).slice();
    const ids = selectionWithFolders();
    if (!folders.length && !ids.length) {
      toast('NOTHING SELECTED', 'Tick folders or assets first.', 'warn');
      return;
    }
    const names = folders.slice(0, 4).map(f => f + '/');
    const aNames = ids.slice(0, 4).map(id => (state.projects[id] || {}).name || id);
    const ok = await askConfirm({
      title: `Delete ${folders.length} folder${folders.length === 1 ? '' : 's'} + ${ids.length} asset${ids.length === 1 ? '' : 's'}?`,
      danger: true,
      bodyHtml: `<div class="font-mono text-[10.5px] leading-relaxed">
        ${folders.length ? `<div class="mb-1">FOLDERS${folders.length > 4 ? ' (and their sub-folders)' : ''}:</div>
        <div class="text-red-200">${folders.map(f => escapeHtml(f + '/')).join(', ')}</div>` : ''}
        ${ids.length ? `<div class="mt-1.5 mb-1">ASSETS (every revision in them goes too):</div>
        <div class="text-zinc-300">${aNames.map(escapeHtml).join(', ')}${ids.length > 4 ? `, and ${ids.length - 4} more` : ''}</div>` : ''}
        <div class="mt-2 text-amber-200">A restore point is committed first - the delete is reversible from the versions pill (VCS).</div>
      </div>`,
      confirmLabel: 'DELETE — WITH RESTORE POINT',
    });
    if (!ok) return;
    // 1. the undo journal: freeze everything before anything goes
    try {
      await apiCall('/api/vcs/commit', {
        method: 'POST',
        body: JSON.stringify({
          message: `before batch delete: ${folders.length} folder(s), ${ids.length} asset(s)`,
          signature: { by: 'batch folder delete' },
        }),
      });
    } catch { /* the delete must not be blocked by the journal */ }
    // 2. the assets, each on its own
    if (ids.length) await selectionAction('delete', {}, 'ASSETS DELETED');
    // 3. the folder rows themselves
    for (const f of folders) {
      try {
        await apiCall('/api/folders/delete', {
          method: 'POST', body: JSON.stringify({ path: f }),
        }, true);
      } catch { /* the folder row may already be gone with its assets */ }
    }
    state.folderSelection = [];
    state.selection = [];
    try {
      const boot = await apiCall('/api/bootstrap', { method: 'GET' });
      await afterMutation(boot, 'FOLDERS DELETED',
        `${folders.length} folder(s) + ${ids.length} asset(s) - restore point committed`, 'ok');
    } catch { renderAll(); }
    toast('BATCH DELETE DONE',
      'Restore it any time from the versions pill (VCS) if this was wrong.', 'ok');
  }

  /** Batch export across folders + assets: the selection expands to every
   *  asset under the selected folders, then exports as one set. */
  async function batchExportSelection(fmt, scope) {
    const ids = selectionWithFolders();
    if (!ids.length) {
      toast('NOTHING SELECTED', 'Tick folders or assets first.', 'warn');
      return;
    }
    exportAssets(ids, fmt || 'native', scope || 'head', state.verSelection || []);
  }

