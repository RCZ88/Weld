/* =====================================================================
 * DesignBridge Studio - 30-selbar.js
 * ONE SELECTION BAR - bulk actions + editable revision labels.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * ONE SELECTION BAR, TWO TARGETS
   * Assets and revisions need nearly the same operations — count, presets,
   * export with a format and a version scope, rename, delete — so they are
   * one component rendered twice rather than two bars drifting apart. Each
   * instance owns its own format and scope controls, which is the point: the
   * revision bar used to borrow the asset bar's dropdowns, so there was no way
   * to export revisions without changing the asset export first.
   * ===================================================================== */
  const SEL_FORMATS = [['native', 'NATIVE'], ['obj', 'OBJ'], ['glb', 'GLB'], ['json', 'JSON'], ['png', 'PNG']];
  const SEL_SCOPES = {
    assets: [['head', 'LATEST'], ['all', 'ALL VERSIONS'], ['picked', 'PICKED VERSIONS']],
    versions: [['picked', 'SELECTED'], ['all', 'ALL VERSIONS'], ['head', 'LATEST ONLY']],
  };
  // Remembered per bar, so neither one silently changes the other's meaning.
  const selOpts = {
    assets: { fmt: 'native', scope: 'head' },
    versions: { fmt: 'native', scope: 'picked' },
  };

  const selBtn = (id, label, cls, title, grow) =>
    `<button id="${id}" title="${escapeHtml(title)}" class="${grow ? 'flex-1 ' : ''}px-2 py-0.5 rounded-lg font-mono text-[10px] font-semibold tactile-btn ${cls}">${escapeHtml(label)}</button>`;
  const selDrop = (id, pairs, chosen, title) =>
    `<select id="${id}" title="${escapeHtml(title)}" class="ds-select px-1.5 py-0.5 rounded-lg font-mono text-[10px] focus:outline-none">`
    + pairs.map(([v, l]) => `<option value="${v}"${v === chosen ? ' selected' : ''}>${escapeHtml(l)}</option>`).join('')
    + '</select>';

  /** kind: 'assets' | 'versions'. Both bars are built from this one template. */
  function renderSelBar(kind) {
    const isVer = kind === 'versions';
    const bar = document.getElementById(isVer ? 'ver-bar' : 'select-bar');
    if (!bar) return;
    const p = getActiveProject();
    const ids = isVer ? (state.verSelection || []) : state.selection;
    const nFolders = isVer ? 0 : (state.folderSelection || []).length;
    const n = ids.length + nFolders;
    const live = isVer ? n > 0 : (state.selectMode && n > 0);
    bar.classList.toggle('hidden', !live);
    bar.classList.toggle('flex', live);
    if (!live) { bar.innerHTML = ''; return; }

    const total = isVer ? (p ? commitCountOf(p) : 0) : Object.keys(state.projects).length;
    const pre = `sel-${kind}`;
    const o = selOpts[kind];
    const ghost = 'bg-white/[0.07] hover:bg-white/[0.18] text-zinc-200';
    const solid = 'bg-white hover:bg-zinc-100 text-zinc-950 font-bold';
    const danger = 'bg-red-500/15 hover:bg-red-500/35 text-red-300';

    bar.innerHTML = `
      <div class="flex items-center gap-1.5">
        <span class="material-symbols-outlined text-[12px] text-zinc-300">${isVer ? 'history' : 'checklist'}</span>
        <span class="font-mono text-[10.5px] font-semibold text-white">${isVer
          ? `${n} OF ${total} REVISIONS`
          : (nFolders && ids.length
              ? `${nFolders} folder${nFolders === 1 ? '' : 's'}, ${ids.length} asset${ids.length === 1 ? '' : 's'} selected`
              : nFolders ? `${nFolders} folder${nFolders === 1 ? '' : 's'} selected`
              : `${n} OF ${total} ASSETS`)}</span>
        <div class="flex-1"></div>
        ${selBtn(`${pre}-all`, 'ALL', ghost, isVer ? 'Select every revision shown' : 'Select every asset')}
        ${selBtn(`${pre}-latest`, isVer ? 'LATEST' : 'NONE', ghost, isVer ? 'Select only the head revision' : 'Clear the selection')}
        <button id="${pre}-clear" title="${isVer ? 'Clear' : 'Leave selection mode'}" class="w-5 h-5 rounded-md bg-white/[0.07] hover:bg-white/[0.18] text-zinc-300 flex items-center justify-center tactile-btn">
          <span class="material-symbols-outlined text-[11px]">close</span>
        </button>
      </div>
      ${!isVer ? `
      <div class="flex items-center gap-1">
        <button id="${pre}-edit" title="Every batch process, aimed at exactly what is ticked — fix, custom edit, restyle, palette, textures, animate, resize, rename, export" class="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg bg-sky-400/20 hover:bg-sky-400/30 border border-sky-400/40 font-mono text-[10.5px] font-bold text-sky-100 tactile-btn">
          <span class="material-symbols-outlined text-[13px]">edit_square</span>
          MULTI-EDIT ${n}
        </button>
      </div>` : ''}
      <div class="flex items-center gap-1">
        ${selDrop(`${pre}-fmt`, SEL_FORMATS, o.fmt, 'Export format for this selection')}
        ${selDrop(`${pre}-scope`, SEL_SCOPES[kind], o.scope, 'Which revisions of each asset to export')}
        ${selBtn(`${pre}-export`, 'EXPORT', solid, 'Export this selection', true)}
        <button id="${pre}-more" title="Everything else for this selection" class="w-6 h-6 rounded-lg bg-white/[0.07] hover:bg-white/[0.18] text-zinc-200 flex items-center justify-center tactile-btn shrink-0">
          <span class="material-symbols-outlined text-[13px]">more_horiz</span>
        </button>
      </div>`;

    const on = (id, ev, fn) => {
      const el = document.getElementById(`${pre}-${id}`);
      if (el) el.addEventListener(ev, fn);
    };
    on('fmt', 'change', e => { o.fmt = e.target.value; });
    on('scope', 'change', e => { o.scope = e.target.value; });

    on('more', 'click', e => {
      const r = e.currentTarget.getBoundingClientRect();
      openCtxMenu(r.left - 150, r.bottom + 4,
        isVer ? bulkVersionMenu(ids.slice()) : bulkAssetMenu(ids.slice()),
        `${n} selected`);
    });

    if (isVer) {
      on('all', 'click', () => { state.verSelection = visibleCommits().map(c => c.id); renderAll(); });
      on('latest', 'click', () => { state.verSelection = p ? [p.headCommitId] : []; renderAll(); });
      on('clear', 'click', () => { state.verSelection = []; verAnchor = null; renderAll(); });
      on('export', 'click', () => {
        if (!p) return;
        exportAssets([p.id], o.fmt, o.scope, ids.slice());
      });

    } else {
      // (2026.12.15-2) MULTI-EDIT, first-class: the whole batch menu on
      // the bar itself, aimed at the ticked set (folders expand to their
      // contents) - it used to hide behind the ⋯ menu.
      on('edit', 'click', () => {
        openSelBatch((nFolders ? selectionWithFolders() : ids.slice()).filter(id => state.projects[id]));
      });
      on('all', 'click', () => { state.selection = Object.keys(state.projects); state.folderSelection = []; renderAll(); });
      on('latest', 'click', () => { state.selection = []; state.folderSelection = []; renderAll(); });
      on('clear', 'click', () => setSelectMode(false));
      on('export', 'click', () => {
        // Batch export across folders (2026.12.4-9): every selected
        // folder expands to everything under it, then one export set.
        if ((state.folderSelection || []).length) {
          batchExportSelection(o.fmt, o.scope);
          return;
        }
        if (o.scope === 'picked' && !(state.verSelection || []).length) {
          toast('NO REVISIONS PICKED',
            'PICKED VERSIONS exports the revisions ticked in the rail below — tick a few, or choose LATEST or ALL VERSIONS.', 'warn');
          return;
        }
        exportAssets(ids.slice(), o.fmt, o.scope, state.verSelection || []);
      });

    }
  }

  /* The actions that used to sit in a third row of buttons. Behind one ⋯ they
   * stop competing with EXPORT for attention, and they are the same list the
   * right-click menu offers, so there is one place to change them. */
  function bulkAssetMenu(ids) {
    const n = ids.length;
    const nFolders = (state.folderSelection || []).length;
    const scopeIds = nFolders ? selectionWithFolders() : ids;
    return [
      // THE BATCH DOOR, on the selection itself: every batch process the
      // studio has, aimed at exactly what is ticked (70-selbatch.js).
      { label: `SELECT BATCH PROCESSES…`, icon: 'checklist', disabled: !n && !nFolders,
        hint: (n + nFolders) > 1 ? `${nFolders ? nFolders + ' folder(s) + ' : ''}${n} ticked` : '',
        run: () => openSelBatch(scopeIds.slice()) },
      // MULTI-FOLDER BATCH FIX (2026.12.4-9): the ticked folders become
      // the round's scope chips, all at once.
      { label: nFolders
          ? `BATCH FIX across ${nFolders} folder${nFolders === 1 ? '' : 's'}…`
          : 'BATCH FIX ACROSS FOLDERS…',
        icon: 'healing',
        hint: nFolders ? 'every error in every ticked folder, one round' : 'tick folders first, then this',
        disabled: !nFolders,
        run: () => bwOpen('fix', null, (state.folderSelection || []).slice()) },
      '-',
      { label: `Move ${scopeIds.length} to folder…`, icon: 'drive_file_move', disabled: !scopeIds.length,
        run: () => openFolderPicker('__selection__') },
      {
        label: 'Set track', icon: 'category', disabled: !scopeIds.length,
        children: ['auto', 'model', 'prop', 'texture', 'structure', 'sfx'].map(tk => ({
          label: TRACK_LABELS[tk], icon: TRACK_ICONS[tk],
          run: () => selectionAction('track', { track: tk }, 'TRACK CHANGED'),
        })),
      },
      { label: `Rename ${n} from JSON…`, icon: 'edit', disabled: !n, run: () => openRename('assets') },
      '-',
      // BATCH DELETE (2026.12.4-9): the selected folders + everything
      // under them + the selected assets, ONE confirmation, with a
      // restore point committed first - a folder of forty assets is
      // not a one-way door anymore.
      { label: nFolders
          ? `Delete ${nFolders} folder${nFolders === 1 ? '' : 's'} + ${scopeIds.length} asset${scopeIds.length === 1 ? '' : 's'}…`
          : `Delete ${n} asset${n === 1 ? '' : 's'}`,
        icon: 'delete', danger: true,
        disabled: !nFolders && !n,
        run: async () => {
          if (nFolders) { batchDeleteSelection(); return; }
          const names = ids.slice(0, 4).map(id => (state.projects[id] || {}).name || id);
          if (!await askConfirm({
            title: `Delete ${n} asset${n === 1 ? '' : 's'}`, danger: true,
            body: names.join(', ') + (n > 4 ? `, and ${n - 4} more` : '')
              + `\n\nEvery revision in ${n === 1 ? 'it' : 'them'} goes too. This cannot be undone.`,
          })) return;
          await selectionAction('delete', {}, 'ASSETS DELETED');
        } },
    ];
  }

  function bulkVersionMenu(ids) {
    const n = ids.length;
    const p = getActiveProject();
    return [
      { label: `Make ${n} their own asset${n === 1 ? '' : 's'}`, icon: 'move_up', disabled: !n,
        run: () => promoteVersions(ids) },
      { label: `Rename ${n} from JSON…`, icon: 'edit', disabled: !n, run: () => openRename('versions') },
      { label: 'Relabel one…', icon: 'label', disabled: n !== 1, run: () => editCommitNote(ids[0]) },
      '-',
      { label: `Delete ${n} revision${n === 1 ? '' : 's'}`, icon: 'delete', danger: true,
        disabled: !n || (p && commitCountOf(p) <= n), run: () => deleteVersions(ids) },
    ];
  }

  /* =====================================================================
   * REVISION LABELS, EDITABLE WHENEVER
   * The note used to be writable only in the moment a revision was created -
   * the one moment you know least about it. What a revision turned out to be
   * is usually clear later, so double-clicking a note edits it in place.
   * ===================================================================== */
  async function saveCommitNote(cid, note) {
    const p = getActiveProject();
    if (!p || !requireServer()) return;
    try {
      const boot = await apiCall('/api/commits/label', {
        method: 'POST', body: JSON.stringify({ projectId: p.id, commitId: cid, note }),
      });
      await afterMutation(boot, 'RELABELLED', note.trim() ? `“${note.trim().slice(0, 48)}”` : 'label cleared');
    } catch (err) { toast('RELABEL FAILED', err.message, 'err'); }
  }

  /** Turn the note into an input, in place. Enter saves, Escape puts it back. */
  function editCommitNote(cid) {
    const p = getActiveProject();
    if (!p) return;
    const cm = p.commits.find(c => c.id === cid);
    const host = document.querySelector(`.commit-note[data-cid="${CSS.escape(cid)}"]`);
    if (!cm || !host || host.dataset.editing === '1') return;
    host.dataset.editing = '1';
    const was = cm.note || '';
    host.innerHTML = `<input class="w-full bg-black/50 border border-white/25 rounded px-1.5 py-0.5 font-mono text-[11px] text-white focus:outline-none" value="${escapeHtml(was)}" maxlength="140" placeholder="what changed in this revision" />`;
    const input = host.querySelector('input');
    input.focus(); input.select();
    let done = false;
    const finish = async save => {
      if (done) return;
      done = true;
      const next = input.value;
      host.dataset.editing = '';
      if (save && next !== was) await saveCommitNote(cid, next);
      else renderAll();
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  }

  const renderSelectBar = () => renderSelBar('assets');
  const renderVerBar = () => renderSelBar('versions');

  document.getElementById('left-select-btn').addEventListener('click', () => setSelectMode(!state.selectMode));


