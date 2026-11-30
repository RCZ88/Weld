/* =====================================================================
 * DesignBridge Studio - 28-versions.js
 * VERSION SELECTION - pick, promote or delete revisions.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * VERSION SELECTION
   * Making a version is two clicks and making an asset is a modal, so people
   * explore separate designs as versions of whatever was open. That is the
   * faster habit, and it only needed the operations an asset already had:
   * select several, rename them, export them, and promote the ones that turned
   * out to be their own thing.
   * ===================================================================== */
  let verAnchor = null;

  function visibleCommits() {
    const p = getActiveProject();
    if (!p) return [];
    return [...p.commits].reverse()
      .filter(cm => state.branchFilter === 'ALL' || cm.branch === state.branchFilter);
  }
  function verSel() { state.verSelection = state.verSelection || []; return state.verSelection; }

  function toggleVer(cid, mode) {
    const sel = verSel();
    const vis = visibleCommits().map(c => c.id);
    if (mode === 'range' && verAnchor && vis.includes(verAnchor)) {
      const a = vis.indexOf(verAnchor), b = vis.indexOf(cid);
      const run = vis.slice(Math.min(a, b), Math.max(a, b) + 1);
      run.forEach(id => { if (!sel.includes(id)) sel.push(id); });
    } else {
      const i = sel.indexOf(cid);
      if (i < 0) sel.push(cid); else sel.splice(i, 1);
      verAnchor = cid;
    }
    renderAll();
  }

  async function promoteVersions(cids) {
    const p = getActiveProject();
    if (!p || !cids.length || !requireServer()) return;
    try {
      const boot = await apiCall('/api/commits/promote', {
        method: 'POST',
        body: JSON.stringify({ projectId: p.id, commitIds: cids, folder: p.folder || '' }),
      });
      const rows = boot.promoted || [];
      const ok = rows.filter(r => r.ok);
      state.verSelection = [];
      await afterMutation(boot, 'PROMOTED',
        ok.length === 1
          ? `${ok[0].from} is now the asset "${ok[0].to}" — the original is untouched`
          : `${ok.length} revision${ok.length === 1 ? '' : 's'} became their own assets — the originals are untouched`,
        ok.length === rows.length ? 'ok' : 'warn');
    } catch (err) { toast('PROMOTE FAILED', err.message, 'err'); }
  }

  async function deleteVersions(cids) {
    const p = getActiveProject();
    if (!p || !cids.length || !requireServer()) return;
    const tags = cids.map(id => (p.commits.find(c => c.id === id) || {}).tag || id);
    if (!await askConfirm({
      title: `Delete ${cids.length} revision${cids.length === 1 ? '' : 's'}`, danger: true,
      body: `of ${p.name}: ` + tags.slice(0, 6).join(', ')
        + (tags.length > 6 ? `, and ${tags.length - 6} more` : '')
        + '\n\nRevisions after them stay, re-parented onto what came before.\nThis cannot be undone.',
    })) return;
    try {
      const boot = await apiCall('/api/commits/delete', {
        method: 'POST', body: JSON.stringify({ projectId: p.id, commitIds: cids }),
      });
      const rows = boot.deleted || [];
      const ok = rows.filter(r => r.ok).length;
      state.verSelection = [];
      await afterMutation(boot, 'REVISIONS DELETED', `${ok} of ${rows.length}`, ok === rows.length ? 'ok' : 'warn');
    } catch (err) { toast('DELETE FAILED', err.message, 'err'); }
  }

  function versionMenuItems(cid) {
    const p = getActiveProject();
    if (!p) return [];
    const cm = p.commits.find(c => c.id === cid) || {};
    const sel = verSel();
    const picked = sel.includes(cid) ? sel.slice() : [cid];
    const n = picked.length;
    const suffix = n > 1 ? ` (${n})` : '';
    return [
      { label: 'Check out', icon: 'history', hint: cm.id === p.headCommitId ? 'head' : '',
        disabled: n > 1, run: () => checkoutCommit(cid) },
      { label: 'New version from here', icon: 'add', disabled: n > 1,
        run: () => { checkoutCommit(cid); setTimeout(() => startFresh({ from: cm.tag, mode: 'edit' }), 300); } },
      { label: 'Fork a branch…', icon: 'call_split', disabled: n > 1, run: () => promptFork(cid) },
      '-',
      { label: `Make it its own asset${suffix}`, icon: 'move_up', run: () => promoteVersions(picked) },
      { label: 'Relabel…', icon: 'label', disabled: n > 1, hint: 'or double-click',
        run: () => editCommitNote(cid) },
      { label: `Rename${suffix} from JSON…`, icon: 'edit', run: () => { state.verSelection = picked; renderAll(); openRename('versions'); } },
      {
        label: `Export${suffix}`, icon: 'download', children: EXPORT_FORMATS.map(f => ({
          label: f.label, icon: 'download', run: () => exportAssets([p.id], f.fmt, 'picked', picked),
        })),
      },
      '-',
      { label: sel.includes(cid) ? 'Remove from selection' : 'Add to selection', icon: 'checklist',
        run: () => toggleVer(cid, 'toggle') },
      { label: 'Select every revision', icon: 'select_all', run: () => { state.verSelection = visibleCommits().map(c => c.id); renderAll(); } },
      { label: 'Select the latest only', icon: 'bolt', run: () => { state.verSelection = [p.headCommitId]; renderAll(); } },
      '-',
      { label: `Delete${suffix}`, icon: 'delete', danger: true,
        disabled: p.commits.length <= n, run: () => deleteVersions(picked) },
    ];
  }


  /* A revision dragged out of the rail becomes its own asset. The drop zone
   * appears only while dragging, and the asset list accepts the same drop,
   * because "drag it over to the models" is the gesture people try first. */


