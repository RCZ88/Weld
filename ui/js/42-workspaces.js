/* =====================================================================
 * DesignBridge Studio - 42-workspaces.js
 * PROJECTS/WORKSPACES - top-level project switching.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * PROJECTS
   * A project is a top-level folder treated as a repository: every asset
   * under its root belongs to it. Until now the only "project" in the app
   * was a single asset, so there was nothing above a folder, no way to see
   * which project you were in, and history only ever existed inside one
   * asset. The selector lives in the top bar - where an IDE puts it - and
   * not in a sidebar card.
   * =================================================================== */
  function activeWorkspace() {
    const id = state.settings.activeWorkspaceId || '';
    return (state.workspaces || []).find(w => w.id === id) || null;
  }

  function activeWorkspaceRoot() {
    const w = activeWorkspace();
    return w ? w.root : '';
  }

  function renderProjectChip() {
    const label = document.getElementById('top-project-label');
    const count = document.getElementById('top-project-count');
    if (!label) return;
    const w = activeWorkspace();
    const all = (state.workspaces || []).length;
    label.textContent = w ? w.name : 'All projects';
    // (2026.12.5-1) "no projects yet" over a library holding 25 unfiled
    // assets was a lie about the user's own work: projects are top-level
    // FOLDERS, and an unfiled library is not an empty one. The chip now
    // counts what is actually there - folders, else assets, else honest
    // emptiness.
    const assets = Object.keys(state.projects || {}).length;
    count.textContent = w ? `${w.assets}`
      : all ? `${all} projects`
      : assets ? `${assets} assets`
      : 'empty';
  }

  async function setActiveWorkspace(id) {
    state.settings.activeWorkspaceId = id || '';
    await syncSettings({ activeWorkspaceId: id || '' });
    renderProjectChip();
    renderAll();
    const w = activeWorkspace();
    toast(w ? 'PROJECT' : 'ALL PROJECTS',
      w ? `${w.name} — ${w.assets} asset(s) under ${w.root}` : 'Showing every folder', 'ok');
  }

  function projectMenu(ev) {
    const items = [];
    const cur = state.settings.activeWorkspaceId || '';
    (state.workspaces || []).forEach(w => {
      items.push({
        label: `${w.name}   ${w.assets} asset(s)`,
        icon: w.id === cur ? 'radio_button_checked' : 'radio_button_unchecked',
        onPick: () => setActiveWorkspace(w.id),
      });
    });
    items.push({
      label: 'All projects', icon: cur ? 'radio_button_unchecked' : 'radio_button_checked',
      onPick: () => setActiveWorkspace(''),
    });
    items.push('-');
    items.push({ label: 'Project palette — blocks, materials, textures…', icon: 'grid_view',
                 onPick: openProjectPalette });
    items.push({ label: 'New project from a folder…', icon: 'create_new_folder', onPick: newWorkspace });
    if (cur) {
      items.push({ label: 'Project history…', icon: 'history', onPick: () => openProjectHistory(cur) });
      items.push({ label: 'Rename this project…', icon: 'edit', onPick: renameWorkspace });
      items.push({ label: 'Forget this project', icon: 'delete', danger: true, onPick: forgetWorkspace });
    }
    const r = ev.currentTarget.getBoundingClientRect();
    openCtxMenu(r.left, r.bottom + 6, items, 'PROJECT');
  }

  async function newWorkspace() {
    const name = await askText({ title: 'NEW PROJECT', label: 'Project name',
      help: 'e.g. STRATA — this is the repository everything under it belongs to', value: '' });
    if (!name || !name.trim()) return;
    const root = await askText({ title: `ROOT FOLDER FOR ${name.trim().toUpperCase()}`,
      label: 'Top-level folder', value: name.trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '-'),
      help: 'Every asset under this folder belongs to the project. It is created if it does not exist.' });
    if (!root || !root.trim()) return;
    try {
      const r = await apiCall('/api/workspaces/save', {
        method: 'POST', body: JSON.stringify({ name: name.trim(), root: root.trim() }),
      });
      state.workspaces = r.workspaces || [];
      // The root folder is created server-side, so reload the tree with it.
      const boot = await apiCall('/api/bootstrap', { method: 'GET' }, true);
      applyBootstrapState(boot);
      await setActiveWorkspace(r.id);
    } catch (err) { toast('COULD NOT CREATE', err.message, 'err'); }
  }

  async function renameWorkspace() {
    const w = activeWorkspace(); if (!w) return;
    const name = await askText({ title: 'RENAME PROJECT', label: 'Project name', value: w.name,
      confirmLabel: 'RENAME',
      help: 'The root folder is not changed.' });
    if (!name || !name.trim()) return;
    try {
      const r = await apiCall('/api/workspaces/save', {
        method: 'POST', body: JSON.stringify({ id: w.id, name: name.trim(), root: w.root }),
      });
      state.workspaces = r.workspaces || [];
      renderProjectChip();
    } catch (err) { toast('RENAME FAILED', err.message, 'err'); }
  }

  async function forgetWorkspace() {
    const w = activeWorkspace(); if (!w) return;
    if (!await askConfirm({ title: 'FORGET PROJECT', danger: true, confirmLabel: 'FORGET',
      body: `Forget “${w.name}”? The folder ${w.root} and everything in it stays exactly where it is — only the project grouping goes.` })) return;
    try {
      const r = await apiCall('/api/workspaces/delete', {
        method: 'POST', body: JSON.stringify({ id: w.id }),
      });
      state.workspaces = r.workspaces || [];
      await setActiveWorkspace('');
    } catch (err) { toast('COULD NOT FORGET', err.message, 'err'); }
  }

  async function openProjectHistory(id) {
    const modal = document.getElementById('prjhist-modal');
    const body = document.getElementById('prjhist-body');
    modal.classList.remove('hidden'); modal.classList.add('flex');
    body.innerHTML = '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">reading the project…</div>';
    try {
      const r = await apiCall('/api/workspaces/history', {
        method: 'POST', body: JSON.stringify({ id, limit: 200 }),
      });
      document.getElementById('prjhist-title').textContent = `${r.project.name} — PROJECT HISTORY`;
      document.getElementById('prjhist-sub').textContent =
        `${r.total} revision(s) across ${r.assets} asset(s) under ${r.project.root}`;
      if (!r.events.length) {
        body.innerHTML = '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">Nothing in this project yet.</div>';
        return;
      }
      // Grouped by day, which is how you actually ask "what changed".
      const byDay = new Map();
      r.events.forEach(e => {
        const d = (e.at || '').slice(0, 10);
        if (!byDay.has(d)) byDay.set(d, []);
        byDay.get(d).push(e);
      });
      body.innerHTML = [...byDay.entries()].map(([day, evs]) => `
        <div class="mb-3">
          <div class="font-mono text-[10px] text-zinc-500 uppercase tracking-wider mb-1 sticky top-0 bg-[#0d0f14] py-1">${escapeHtml(day)} · ${evs.length}</div>
          <div class="flex flex-col gap-1">
            ${evs.map(e => `
              <div class="px-2.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.07] flex items-center gap-2 min-w-0 cursor-pointer hover:bg-white/[0.08]" data-hist-asset="${escapeHtml(e.assetId)}">
                <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full shrink-0 ${
                  e.kind === 'added' ? 'bg-emerald-400/15 text-emerald-300 border border-emerald-400/25'
                                     : 'bg-white/[0.07] text-zinc-300 border border-white/10'}">${e.kind === 'added' ? 'ADDED' : 'REVISED'}</span>
                <span class="font-mono text-[10.5px] text-zinc-200 truncate">${escapeHtml(e.asset)}</span>
                <span class="font-mono text-[9.5px] text-zinc-500 shrink-0">${escapeHtml(e.tag)}</span>
                <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full shrink-0 ${
                  e.status === 'PASS' ? 'text-emerald-300' : 'text-red-300'}">${escapeHtml(e.status)}</span>
                <span class="font-mono text-[9.5px] text-zinc-500 truncate flex-1">${escapeHtml(e.note || '')}</span>
                <span class="font-mono text-[9px] text-zinc-600 shrink-0">${escapeHtml((e.folder || '').split('/').slice(-1)[0] || '')}</span>
              </div>`).join('')}
          </div>
        </div>`).join('');
      body.querySelectorAll('[data-hist-asset]').forEach(el =>
        el.addEventListener('click', () => {
          modal.classList.add('hidden'); modal.classList.remove('flex');
          openAsset(el.dataset.histAsset);
        }));
    } catch (err) {
      body.innerHTML = `<div class="font-mono text-[10.5px] text-red-300 py-6 text-center">${escapeHtml(err.message)}</div>`;
    }
  }

