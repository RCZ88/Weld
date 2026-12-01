/* =====================================================================
 * DesignBridge Studio - 56-clipboard-keys.js
 * CTRL+Z / C / X / V FOR ASSETS AND FOLDERS.
 *
 * Copy: selection (or the open asset). Cut: the same, but paste MOVES
 * instead of duplicating. Paste lands in the folder you last clicked
 * (the one with the green ring) or the active project's root. Folders
 * can be copied and cut whole from their context menu.
 *
 * Undo/redo ride a server-side journal (workspace/undo.json - a FILE,
 * never a table in studio.db), so they survive reloads and never
 * restructure the database. Delete is undoable: the rows are captured
 * and the artifacts move to workspace/trash/ until they are restored.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const CLIP = {
    mode: '',            // '' | 'copy' | 'cut'
    assetIds: [],
    folder: null,        // a whole folder was copied/cut
  };

  function clipDescribe() {
    if (CLIP.folder) {
      const n = Object.values(state.projects || {})
        .filter(p => (p.folder || '') === CLIP.folder
                  || (p.folder || '').startsWith(CLIP.folder + '/')).length;
      return `folder ${CLIP.folder || '(root)'}/ (${n} inside)`;
    }
    const n = CLIP.assetIds.length;
    const first = (state.projects || {})[CLIP.assetIds[0]];
    return n === 1 ? `'${(first || {}).name || CLIP.assetIds[0]}'`
      : `${n} asset(s)`;
  }

  function clipSet(mode, assetIds, folder) {
    CLIP.mode = mode;
    CLIP.assetIds = (assetIds || []).filter(id => (state.projects || {})[id]);
    CLIP.folder = folder || null;
    if (!CLIP.assetIds.length && !CLIP.folder) {
      toast('NOTHING TO ' + (mode === 'copy' ? 'COPY' : 'CUT'),
        'Select asset(s) first, or right-click a folder.', 'warn');
      return;
    }
    toast((mode === 'copy' ? 'COPIED ' : 'CUT ') + clipDescribe().toUpperCase(),
      'Ctrl+V pastes into the folder with the green ring.', 'ok');
  }

  /** Where Ctrl+V lands: the last-clicked folder, else the active
   *  project's root, else the workspace root. */
  function pasteTargetFolder() {
    if (state.folderTarget != null && state.folderTarget !== '') return state.folderTarget;
    const ws = activeWorkspaceRoot ? activeWorkspaceRoot() : '';
    return ws || '';
  }

  async function clipPaste() {
    if (!CLIP.mode) { toast('CLIPBOARD EMPTY', 'Copy or cut something first (Ctrl+C / Ctrl+X).', 'warn'); return; }
    if (!requireServer()) return;
    const into = pasteTargetFolder();
    try {
      if (CLIP.folder) {
        // A folder pastes as a COPY of the folder (cut moves it).
        if (CLIP.mode === 'cut') {
          const to = CLIP.folder.split('/').slice(0, -1).join('/');
          const dst = prompt(`Move folder "${CLIP.folder}" to (a path, empty = root):`, to);
          if (dst === null) return;
          const boot = await withBusy('MOVING THE FOLDER…', () => apiCall('/api/folders/move', {
            method: 'POST', body: JSON.stringify({ from: CLIP.folder, to: dst.trim() }),
          }));
          CLIP.mode = ''; CLIP.folder = null;
          applyBootstrapState(boot);
          renderAll();
          toast('FOLDER MOVED', `${boot.movedCount || 0} asset(s) followed it. Ctrl+Z undoes.`, 'ok');
          return;
        }
        const ids = Object.values(state.projects || {})
          .filter(p => (p.folder || '') === CLIP.folder
                    || (p.folder || '').startsWith(CLIP.folder + '/'))
          .map(p => p.id);
        if (!ids.length) { toast('FOLDER IS EMPTY', 'Nothing in it to copy.', 'warn'); return; }
        const boot = await withBusy(`COPYING ${ids.length} ASSET(S)…`, () => apiCall('/api/assets/copy', {
          method: 'POST', body: JSON.stringify({ ids, folder: into }),
        }));
        applyBootstrapState(boot);
        markFresh(boot.pastedIds || []);
        renderAll();
        toast('FOLDER PASTED', `${(boot.pastedIds || []).length} cop${(boot.pastedIds || []).length === 1 ? 'y' : 'ies'} into ${into || '(root)'} — Ctrl+Z undoes.`, 'ok');
        return;
      }
      if (!CLIP.assetIds.length) { toast('CLIPBOARD EMPTY', 'The assets it held are gone.', 'warn'); return; }
      if (CLIP.mode === 'cut') {
        const boot = await withBusy(`MOVING ${CLIP.assetIds.length} ASSET(S)…`, () => apiCall('/api/assets/move', {
          method: 'POST', body: JSON.stringify({ ids: CLIP.assetIds, folder: into }),
        }));
        CLIP.mode = ''; CLIP.assetIds = [];
        applyBootstrapState(boot);
        renderAll();
        toast('PASTED (MOVED)',
          `${boot.movedCount || 0} asset(s) into ${into || '(root)'} — Ctrl+Z undoes.`, 'ok');
      } else {
        const boot = await withBusy(`COPYING ${CLIP.assetIds.length} ASSET(S)…`, () => apiCall('/api/assets/copy', {
          method: 'POST', body: JSON.stringify({ ids: CLIP.assetIds, folder: into }),
        }));
        applyBootstrapState(boot);
        markFresh(boot.pastedIds || []);
        renderAll();
        toast('PASTED (COPIED)',
          `${(boot.pastedIds || []).length} cop${(boot.pastedIds || []).length === 1 ? 'y' : 'ies'} into ${into || '(root)'} — Ctrl+Z undoes.`, 'ok');
      }
    } catch (err) { toast('PASTE FAILED', err.message, 'err'); }
  }

  async function clipUndo() {
    if (!requireServer()) return;
    try {
      const r = await apiCall('/api/undo', { method: 'POST', body: '{}' });
      if (!r.ok) { toast('NOTHING TO UNDO', r.error || 'The journal is empty.', 'warn'); return; }
      if (r.projects) applyBootstrapState(r);
      renderAll(); rebuildStage();
      toast('UNDO: ' + (r.label || ''), r.note || '', 'ok');
    } catch (err) { toast('UNDO FAILED', err.message, 'err'); }
  }

  async function clipRedo() {
    if (!requireServer()) return;
    try {
      const r = await apiCall('/api/redo', { method: 'POST', body: '{}' });
      if (!r.ok) { toast('NOTHING TO REDO', r.error || '', 'warn'); return; }
      if (r.projects) applyBootstrapState(r);
      renderAll(); rebuildStage();
      toast('REDO: ' + (r.label || ''), r.note || '', 'ok');
    } catch (err) { toast('REDO FAILED', err.message, 'err'); }
  }

  /* ------------------------------------------------------------------
   * The keys. They never fire while typing, and they leave the
   * terminal-style shortcuts of any open modal alone.
   * ------------------------------------------------------------------ */
  function typing(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      || el.isContentEditable === true;
  }

  (function wireClipboardKeys() {
    window.addEventListener('keydown', e => {
      if (!e.ctrlKey && !e.metaKey) return;
      const k = e.key.toLowerCase();
      const z = k === 'z', y = k === 'y', c = k === 'c', x = k === 'x', v = k === 'v';
      if (!(z || y || c || x || v)) return;
      if (typing(e.target)) return;                     // let text edits be text edits
      if (window.getSelection && String(window.getSelection())) return;  // selected text owns C/X
      if (z && e.shiftKey) { e.preventDefault(); clipRedo(); return; }
      if (z) { e.preventDefault(); clipUndo(); return; }
      if (y) { e.preventDefault(); clipRedo(); return; }
      if (c || x) {
        e.preventDefault();
        // What is "selected": the explicit selection if any, else the open
        // asset. A folder is copied from its context menu instead.
        const sel = (state.selection && state.selection.length)
          ? state.selection.slice() : [];
        const ids = sel.length ? sel
          : (getActiveProject() ? [getActiveProject().id] : []);
        clipSet(c ? 'copy' : 'cut', ids, null);
        return;
      }
      if (v) { e.preventDefault(); clipPaste(); }
    });
  })();

  /* Exposed for the context menus, which offer the same actions with the
   * mouse: Copy / Cut on assets and folders, Paste into a folder. */
  window.CLIPBOARD = {
    copyAssets: ids => clipSet('copy', ids, null),
    cutAssets: ids => clipSet('cut', ids, null),
    copyFolder: path => clipSet('copy', [], path),
    cutFolder: path => clipSet('cut', [], path),
    paste: clipPaste,
    pasteInto: folder => { state.folderTarget = folder || ''; renderAll(); clipPaste(); },
    undo: clipUndo,
    redo: clipRedo,
    describe: clipDescribe,
    get mode() { return CLIP.mode; },
  };

