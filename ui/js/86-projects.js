/* =====================================================================
 * DesignBridge Studio - 86-projects.js
 * PROJECTS — the top-level folder each treated as one repo.
 *
 * (2026.12.6-3) THE MISSING LAYER, FINALLY BUILT. The 2026.12.6-2 build
 * shipped call sites for a projects feature that was never implemented:
 * `activeWorkspaceRoot()` was called by renderAll (the whole library
 * render DIED at boot with a ReferenceError — the library painted
 * nothing), `activeWorkspace()` by eight prompt builders, `setActiveWork
 * space`, `renderProjectChip`, `projectMenu` and `openProjectHistory` by
 * the header chip, the STAGE console and the window registry. This file
 * is that layer, on the server API that was already there:
 *
 *   /api/workspaces          the list (id, name, root folder, note, assets)
 *   /api/workspaces/save     create / rename a project (a name + a top
 *                            folder — the folder exists even when empty)
 *   /api/workspaces/delete   forget the project (folders/assets stay)
 *   /api/workspaces/history  every revision under the project's root,
 *                            across every asset, newest first
 *
 * A project IS its root folder: entering one scopes the library to
 * everything under that folder (the way an IDE shows one project's
 * files), and ALL PROJECTS shows the whole workspace. The choice is
 * remembered with the other settings and re-read on every boot.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * The active project.
   * ------------------------------------------------------------------ */
  function activeWorkspace() {
    const id = (state.settings && state.settings.activeWorkspaceId) || '';
    if (!id) return null;
    return (state.workspaces || []).find(w => w && w.id === id) || null;
  }

  /** The root folder the library is scoped to ('' = every project). */
  function activeWorkspaceRoot() {
    const w = activeWorkspace();
    return w ? (w.root || '') : '';
  }

  /** The scope key the settings page and prompt builders use. */
  function activeWorkspaceScope() {
    const w = activeWorkspace();
    return w ? `prj:${w.id}` : '';
  }

  async function setActiveWorkspace(id, opts) {
    const w = (state.workspaces || []).find(x => x && x.id === id) || null;
    state.settings.activeWorkspaceId = w ? w.id : '';
    syncSettings({ activeWorkspaceId: state.settings.activeWorkspaceId });
    renderProjectChip();
    renderAll();
    if (!(opts && opts.silent)) {
      toast(w ? 'PROJECT: ' + w.name.toUpperCase()
              : 'ALL PROJECTS',
            w ? `The library is scoped to ${w.root || '(root)'}/ — the prompts, the settings rail and the exports follow.`
              : 'The whole workspace is in the library again.',
            'ok');
    }
    // The scope ladder (style locks, scoped defaults) reads the live
    // project, so every surface that shows "THIS PROJECT" repaints too.
    try { if (typeof paintSettingsRail === 'function') paintSettingsRail(); } catch {}
    return true;
  }

  /* ------------------------------------------------------------------ *
   * The header chip: WHERE you are, with the asset count.
   * ------------------------------------------------------------------ */
  function renderProjectChip() {
    const label = document.getElementById('top-project-label');
    const count = document.getElementById('top-project-count');
    const btn = document.getElementById('top-project-btn');
    const w = activeWorkspace();
    if (label) label.textContent = w ? (w.name || 'project') : 'All projects';
    if (count) {
      if (w) count.textContent = (w.assets || 0) ? `${w.assets}` : 'empty';
      else {
        const n = Object.keys(state.projects || {}).length;
        const folders = (state.folders || []).length;
        count.textContent = n ? `${n}` : (folders ? 'folders' : 'empty');
      }
    }
    if (btn) {
      btn.title = w
        ? `${w.name} — rooted at ${w.root || '(root)'}/${w.note ? ' · ' + w.note : ''}. Click to switch project, create one, or see its history.`
        : 'All projects — the whole workspace. Click to enter a project, create one, or see a project\'s history.';
    }
  }

  /* ------------------------------------------------------------------ *
   * THE PROJECTS MENU — the header chip's door.
   * ------------------------------------------------------------------ */
  function projectMenu(ev) {
    const btn = document.getElementById('top-project-btn');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const cur = activeWorkspace();
    const items = [];

    items.push({
      label: 'ALL PROJECTS — the whole workspace', icon: 'apps',
      hint: (Object.keys(state.projects || {}).length) + ' assets' + (cur ? '' : ' · current'),
      run: () => setActiveWorkspace(''),
    });

    (state.workspaces || []).slice().sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      .forEach(w => items.push({
        label: (cur && cur.id === w.id ? '● ' : '') + (w.name || '(unnamed)'), icon: 'folder_special',
        hint: `${w.root || '(root)'}/ · ${w.assets || 0} asset(s)`,
        run: () => setActiveWorkspace(w.id),
      }));

    items.push('-');
    items.push({
      label: 'NEW PROJECT…', icon: 'create_new_folder',
      hint: 'a name + a top-level folder',
      run: () => projectCreateDialog(),
    });
    items.push({
      label: 'MANAGE PROJECTS…', icon: 'tune',
      hint: 'rename, re-root, forget',
      run: () => openProjectsManager(),
    });
    items.push({
      label: cur ? `${cur.name.toUpperCase()} — HISTORY` : 'A PROJECT\'S HISTORY…', icon: 'history',
      hint: 'every revision under the project',
      run: () => openProjectHistory(cur ? cur.id : ''),
    });
    openCtxMenu(r.left, r.bottom + 8, items);
  }
  window.projectMenu = projectMenu;

  /* ------------------------------------------------------------------ *
   * Create / manage.
   * ------------------------------------------------------------------ */
  async function projectCreateDialog() {
    const name = await askText({
      title: 'NEW PROJECT', label: 'project name',
      help: 'A project is a top-level folder treated as one repo: the library scopes to it, the prompts carry it, the settings rail grows a THIS PROJECT scope.',
      icon: 'create_new_folder',
    });
    if (!name || !name.trim()) return;
    let root = await askText({
      title: 'THE ROOT FOLDER', label: 'top-level folder',
      value: name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || name.trim(),
      help: 'Everything under this folder belongs to the project. The folder is created if it does not exist yet — move assets into it by drag or right-click → MOVE TO FOLDER.',
      icon: 'folder_special',
    });
    if (root === null) return;
    root = (root || '').trim() || name.trim().toLowerCase().replace(/\s+/g, '_');
    try {
      const r = await apiCall('/api/workspaces/save', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), root }),
      });
      state.workspaces = r.workspaces || state.workspaces || [];
      renderProjectChip();
      await setActiveWorkspace(r.id);
      toast('PROJECT CREATED', `${name.trim()} — rooted at ${root}/. Drag assets into the folder to file them under it.`, 'ok');
    } catch (err) {
      toast('CREATE FAILED', err.message, 'err');
    }
  }

  function openProjectsManager() {
    let root = document.getElementById('projects-manage-modal');
    if (root) { paint(); root.classList.remove('hidden'); root.classList.add('flex'); return; }
    root = document.createElement('div');
    root.id = 'projects-manage-modal';
    root.className = 'hidden fixed inset-0 z-[120] items-center justify-center bg-black/70 backdrop-blur-sm p-4';
    root.innerHTML = `
      <div class="w-[520px] max-w-[94vw] max-h-[86vh] flex flex-col rounded-3xl bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <span class="material-symbols-outlined text-[17px] text-zinc-300">tune</span>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-[11px] font-bold text-white uppercase tracking-wide">PROJECTS</div>
            <div class="font-mono text-[9.5px] text-zinc-400">a top-level folder treated as one repo — rename, re-root, forget</div>
          </div>
          <button class="px-3 h-8 rounded-full bg-white/[0.09] hover:bg-white/[0.2] border border-white/20 flex items-center justify-center gap-1.5 font-mono text-[10.5px] font-bold text-zinc-100 hover:text-white tactile-btn shrink-0" id="pm-close" title="Close (Esc)">
            <span class="material-symbols-outlined text-[15px]">close</span><span>CLOSE</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-2" id="pm-body"></div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) { root.classList.add('hidden'); root.classList.remove('flex'); } });
    root.querySelector('#pm-close').addEventListener('click', () => { root.classList.add('hidden'); root.classList.remove('flex'); });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) { root.classList.add('hidden'); root.classList.remove('flex'); }
    });

    function paint() {
      const body = root.querySelector('#pm-body');
      const list = (state.workspaces || []).slice()
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      body.innerHTML = (list.length ? list.map(w => `
        <div class="px-3 py-2.5 rounded-2xl bg-black/25 border border-white/[0.07] flex flex-col gap-1.5">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[15px] text-zinc-400 shrink-0">folder_special</span>
            <span class="font-mono text-[11px] font-bold text-zinc-100 truncate">${escapeHtml(w.name || '')}</span>
            <span class="font-mono text-[9px] text-zinc-500 truncate flex-1">${escapeHtml(w.root || '(root)')}/ · ${w.assets || 0} asset(s)</span>
            <button class="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn shrink-0" data-pm-enter="${escapeHtml(w.id)}">ENTER</button>
            <button class="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn shrink-0" data-pm-hist="${escapeHtml(w.id)}">HISTORY</button>
            <button class="px-2 py-0.5 rounded-full bg-red-400/10 hover:bg-red-400/25 border border-red-400/25 font-mono text-[9px] font-bold text-red-200 tactile-btn shrink-0" data-pm-del="${escapeHtml(w.id)}" title="Forget the project — the folders and assets stay">FORGET</button>
          </div>
          <div class="flex items-center gap-1.5">
            <input class="flex-1 min-w-0 bg-black/50 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[9.5px] text-zinc-200 focus:outline-none focus:border-white/25" data-pm-name="${escapeHtml(w.id)}" value="${escapeHtml(w.name || '')}" placeholder="name"/>
            <input class="flex-1 min-w-0 bg-black/50 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[9.5px] text-zinc-200 focus:outline-none focus:border-white/25" data-pm-root="${escapeHtml(w.id)}" value="${escapeHtml(w.root || '')}" placeholder="root folder"/>
            <button class="px-2.5 py-1 rounded-full bg-white/[0.09] hover:bg-white/[0.2] border border-white/15 font-mono text-[9px] font-bold text-zinc-100 tactile-btn shrink-0" data-pm-save="${escapeHtml(w.id)}">SAVE</button>
          </div>
        </div>`).join('') : '<div class="font-mono text-[10px] text-zinc-500 px-1 py-6 text-center">no projects yet — a project is a name plus a top-level folder</div>')
        + `<button class="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold tactile-btn" id="pm-new">
             <span class="material-symbols-outlined text-[14px]">create_new_folder</span>NEW PROJECT…</button>`;
      body.querySelectorAll('[data-pm-enter]').forEach(b =>
        b.addEventListener('click', async () => {
          await setActiveWorkspace(b.dataset.pmEnter);
          root.classList.add('hidden'); root.classList.remove('flex');
        }));
      body.querySelectorAll('[data-pm-hist]').forEach(b =>
        b.addEventListener('click', () => {
          root.classList.add('hidden'); root.classList.remove('flex');
          openProjectHistory(b.dataset.pmHist);
        }));
      body.querySelectorAll('[data-pm-del]').forEach(b =>
        b.addEventListener('click', async () => {
          const w = (state.workspaces || []).find(x => x.id === b.dataset.pmDel);
          const yes = await askConfirm({
            title: 'FORGET THIS PROJECT?',
            body: `"${w ? w.name : 'this project'}" stops being a project. The folders and every asset under them are untouched — this only forgets the grouping.`,
            yes: 'FORGET IT', no: 'CANCEL',
          });
          if (!yes) return;
          try {
            const r = await apiCall('/api/workspaces/delete', {
              method: 'POST', body: JSON.stringify({ id: b.dataset.pmDel }),
            });
            state.workspaces = r.workspaces || [];
            if (activeWorkspace() === null) await setActiveWorkspace('', { silent: true });
            renderProjectChip();
            paint();
            renderAll();
          } catch (err) { toast('FAILED', err.message, 'err'); }
        }));
      body.querySelectorAll('[data-pm-save]').forEach(b =>
        b.addEventListener('click', async () => {
          const id = b.dataset.pmSave;
          const name = body.querySelector(`[data-pm-name="${CSS.escape(id)}"]`).value.trim();
          const rootF = body.querySelector(`[data-pm-root="${CSS.escape(id)}"]`).value.trim();
          if (!name || !rootF) { toast('NEED BOTH', 'A project is a name AND a top-level folder.', 'warn'); return; }
          try {
            const r = await apiCall('/api/workspaces/save', {
              method: 'POST', body: JSON.stringify({ id, name, root: rootF }),
            });
            state.workspaces = r.workspaces || state.workspaces || [];
            renderProjectChip(); renderAll(); paint();
            toast('PROJECT SAVED', `${name} — rooted at ${rootF}/`, 'ok');
          } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
        }));
      const nb = body.querySelector('#pm-new');
      if (nb) nb.addEventListener('click', async () => {
        root.classList.add('hidden'); root.classList.remove('flex');
        await projectCreateDialog();
        paint();
      });
    }
    paint();
    root.classList.remove('hidden');
    root.classList.add('flex');
    // The window system wires what exists; a rebuild re-wires itself.
    if (typeof dbWinWireLateModals === 'function') { try { dbWinWireLateModals(); } catch {} }
  }
  window.openProjectsManager = openProjectsManager;

  /* ------------------------------------------------------------------ *
   * THE PROJECT HISTORY — every revision under the root, as one feed.
   * ------------------------------------------------------------------ */
  async function openProjectHistory(id) {
    let wid = id || (activeWorkspace() || {}).id || '';
    if (!wid) {
      // No project picked: pick one first (the modal needs a root).
      const list = (state.workspaces || []);
      if (!list.length) { toast('NO PROJECTS YET', 'Create one first — the header chip → NEW PROJECT.', 'warn'); return; }
      await openProjectsManager();
      return;
    }
    const modal = document.getElementById('prjhist-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    const body = document.getElementById('prjhist-body');
    const title = document.getElementById('prjhist-title');
    const sub = document.getElementById('prjhist-sub');
    if (title) title.textContent = 'PROJECT HISTORY';
    if (sub) sub.textContent = 'every revision across the whole project';
    if (body) body.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">reading the project…</div>';
    try {
      const r = await apiCall('/api/workspaces/history', {
        method: 'POST', body: JSON.stringify({ id: wid, limit: 160 }),
      });
      const w = r.project || {};
      if (title) title.textContent = `${(w.name || 'PROJECT').toUpperCase()} — HISTORY`;
      if (sub) sub.textContent = `${w.root || '(root)'}/ · ${r.assets || 0} asset(s) · ${r.total || 0} revision(s)`;
      const tone = st => st === 'PASS' ? 'text-emerald-300' : 'text-red-300';
      const ev = (r.events || []).map(e => `
        <div class="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/25 border border-white/[0.05]">
          <span class="font-mono text-[9px] text-zinc-600 shrink-0">${escapeHtml(String(e.at || '').replace('T', ' ').slice(5, 16))}</span>
          <span class="font-mono text-[9px] px-1.5 py-0.5 rounded ${e.kind === 'added' ? 'bg-emerald-400/10 text-emerald-300' : 'bg-white/[0.06] text-zinc-400'} shrink-0">${e.kind === 'added' ? 'ADDED' : 'REVISED'}</span>
          <span class="font-mono text-[10px] font-semibold text-zinc-100 truncate cursor-pointer hover:text-white tactile-btn" data-ph-open="${escapeHtml(e.assetId)}" title="Open ${escapeHtml(e.asset)}">${escapeHtml(e.asset)}</span>
          <span class="font-mono text-[8.5px] text-zinc-600 truncate flex-1">${escapeHtml(e.folder ? e.folder + '/' : '')}${escapeHtml(e.track || '')}</span>
          <span class="font-mono text-[9px] ${tone(e.status)} shrink-0">${escapeHtml(e.tag || '')}</span>
          <span class="font-mono text-[9px] ${tone(e.status)} shrink-0">${escapeHtml(e.status || '')}</span>
          ${e.note ? `<span class="font-mono text-[8.5px] text-zinc-600 truncate w-40 shrink-0" title="${escapeHtml(e.note)}">${escapeHtml(e.note)}</span>` : ''}
        </div>`).join('');
      if (body) {
        body.innerHTML = (r.events || []).length
          ? ev
          : '<div class="font-mono text-[10px] text-zinc-500 py-6 text-center">no revisions under this project yet</div>';
        body.querySelectorAll('[data-ph-open]').forEach(el =>
          el.addEventListener('click', () => {
            modal.classList.add('hidden'); modal.classList.remove('flex');
            openAsset(el.dataset.phOpen);
          }));
      }
    } catch (err) {
      if (body) body.innerHTML = `<div class="font-mono text-[10.5px] text-red-300">${escapeHtml(err.message)}</div>`;
    }
  }
  window.openProjectHistory = openProjectHistory;

  /* Boot: the workspaces ride /api/health's neighbour — refresh them and
   * paint the chip whenever the library boots or the projects change. */
  async function refreshWorkspaces() {
    try {
      const r = await apiCall('/api/workspaces', { method: 'POST', body: '{}' }, true);
      state.workspaces = (r && r.workspaces) || [];
    } catch { /* the chip falls back to ALL PROJECTS */ }
    renderProjectChip();
  }
  window.refreshWorkspaces = refreshWorkspaces;

  (function wireProjectsBoot() {
    // The library repaints the chip too (renderProjectChip rides
    // renderAll), but the workspaces themselves must be re-read before
    // the first paint so the saved scope is not silently lost.
    const t = setInterval(refreshWorkspaces, 60000);
    window.addEventListener('beforeunload', () => clearInterval(t));
    refreshWorkspaces();
  })();
