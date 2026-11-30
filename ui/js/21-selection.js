/* =====================================================================
 * DesignBridge Studio - 21-selection.js
 * SELECTION & BULK EXPORT - checklist mode on the tree.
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
    if (!on) state.selection = [];
    document.getElementById('left-select-btn').classList.toggle('bg-white/20', on);
    renderAll();
  }
  /** Visible asset ids, in the order the tree painted them - which is what a
   *  shift-range has to follow to mean anything. */
  function visibleAssets() {
    return [...document.querySelectorAll('#project-list-slot .proj-card')].map(c => c.dataset.proj);
  }
  let assetAnchor = null;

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

  function toggleSel(pid) {
    assetAnchor = pid;
    const i = state.selection.indexOf(pid);
    if (i < 0) state.selection.push(pid); else state.selection.splice(i, 1);
    renderSelectBar();
    document.querySelectorAll(`.sel-box[data-pid="${pid}"]`).forEach(b => { b.checked = state.selection.includes(pid); });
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

