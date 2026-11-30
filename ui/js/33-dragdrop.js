/* =====================================================================
 * DesignBridge Studio - 33-dragdrop.js
 * DRAG AND DROP in the tree - moves and reorders.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * DRAG AND DROP IN THE TREE
   * Assets into folders, folders into folders. The folder picker still
   * exists for precision, but dragging is the gesture everyone tries first
   * and it did not work at all.
   *
   * A drag carries JSON rather than a bare id, so a drop can tell an asset
   * from a folder from a revision and refuse the combinations that make no
   * sense - a folder into its own descendant, most of all.
   * ===================================================================== */
  let dragPayload = null;

  /** Dropping a folder inside itself would orphan the whole subtree. */
  function dropAllowed(d, destPath) {
    if (!d) return false;
    if (d.kind === 'assets') return true;
    if (d.kind === 'folder') {
      if (!d.path) return false;
      if (destPath === d.path) return false;
      if (destPath && (destPath + '/').startsWith(d.path + '/')) return false;
      const parent = d.path.split('/').slice(0, -1).join('/');
      if ((destPath || '') === parent) return false;        // already there
      const depth = (destPath ? destPath.split('/').length : 0)
        + (d.path.split('/').length - (parent ? parent.split('/').length : 0));
      return depth <= 5;
    }
    return false;
  }

  function dragLabel(d) {
    if (!d) return '';
    if (d.kind === 'assets') {
      return d.ids.length === 1
        ? ((state.projects[d.ids[0]] || {}).name || d.ids[0])
        : `${d.ids.length} assets`;
    }
    return d.path ? d.path.split('/').pop() : '';
  }

  async function dropOnto(d, destPath) {
    if (!dropAllowed(d, destPath)) return;
    if (d.kind === 'assets') {
      state.selection = d.ids.slice();
      await selectionAction('move', { folder: destPath || '' },
        destPath ? 'MOVED' : 'MOVED TO UNFILED');
      return;
    }
    // Moving a folder is renaming its path prefix, which is what carries the
    // assets and the sub-folders along with it.
    const leaf = d.path.split('/').pop();
    const to = destPath ? `${destPath}/${leaf}` : leaf;
    if (to === d.path) return;
    try {
      const boot = await apiCall('/api/projects/action', {
        method: 'POST', body: JSON.stringify({ action: 'refolder', from: d.path, to }),
      });
      await afterMutation(boot, 'FOLDER MOVED', `${d.path} → ${to}`);
    } catch (err) { toast('MOVE FAILED', err.message, 'err'); }
  }

  const DROP_ON = 'ring-1 ring-white/60 bg-white/[0.1]';

  /** Wire every row the tree just painted. Called from renderAll. */
  /* ---------------------------------------------------------------
   * POINTER DRAG
   * This was HTML5 drag-and-drop. The markup was right, dragstart fired
   * and dragover called preventDefault - and the drop event still never
   * arrived, because Chromium refuses a drop whose dropEffect and
   * effectAllowed disagree, and the native drag also swallows the pointer
   * stream it rides on. Pointer events have none of those rules, survive
   * a re-render because they are delegated from the document, and behave
   * the same under a finger as under a mouse.
   * --------------------------------------------------------------- */
  const DRAG_SLOP = 6;          // px before a click becomes a drag
  let pdrag = null;
  let clickDeadUntil = 0;
  const onCls = (el, on) => DROP_ON.split(' ').forEach(c => el.classList.toggle(c, on));

  function dragSourceAt(t) {
    const card = t.closest('.proj-card');
    if (card) {
      const pid = card.dataset.proj;
      const sel = state.selection || [];
      return { kind: 'assets', ids: sel.includes(pid) ? sel.slice() : [pid], el: card };
    }
    const row = t.closest('.tree-folder');
    if (row && row.dataset.path) return { kind: 'folder', path: row.dataset.path, el: row };
    const cm = t.closest('.commit-card');
    if (cm) {
      const p = getActiveProject(); if (!p) return null;
      const sel = state.verSelection || [];
      return { kind: 'versions', projectId: p.id,
               ids: sel.includes(cm.dataset.cid) ? sel.slice() : [cm.dataset.cid], el: cm };
    }
    return null;
  }

  /** What sits under the cursor. The ghost is pointer-transparent so it
   *  never hit-tests as its own drop target. */
  function dropTargetAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || !el.closest) return null;
    if (el.closest('#ver-drop')) return { type: 'versions', el: document.getElementById('ver-drop') };
    const row = el.closest('.tree-folder');
    if (row) return { type: 'folder', path: row.dataset.path, el: row };
    if (el.closest('#unfiled-drop')) return { type: 'folder', path: '', el: document.getElementById('unfiled-drop') };
    if (el.closest('#project-list-slot')) return { type: 'listdrop', el: document.getElementById('project-list-slot') };
    return null;
  }

  function ghostStart(e) {
    const g = document.createElement('div');
    g.id = 'drag-ghost';
    g.className = 'fixed z-[200] pointer-events-none px-2.5 py-1.5 rounded-lg '
      + 'bg-zinc-900/95 border border-white/25 shadow-xl font-mono text-[11px] '
      + 'font-semibold text-zinc-100 whitespace-nowrap';
    g.textContent = pdrag.kind === 'versions'
      ? (pdrag.ids.length > 1 ? pdrag.ids.length + ' REVISIONS' : 'REVISION')
      : dragLabel(dragPayload).toUpperCase();
    document.body.appendChild(g);
    pdrag.ghost = g;
    pdrag.el.classList.add('opacity-40');
    if (pdrag.kind === 'versions') {
      const d = document.getElementById('ver-drop');
      document.getElementById('ver-drop-label').textContent = pdrag.ids.length > 1
        ? 'DROP TO MAKE ' + pdrag.ids.length + ' REVISIONS THEIR OWN ASSETS'
        : 'DROP TO MAKE IT ITS OWN ASSET';
      d.classList.remove('hidden'); d.classList.add('flex');
    }
    ghostMove(e);
  }

  function ghostMove(e) {
    if (pdrag && pdrag.ghost) {
      pdrag.ghost.style.left = (e.clientX + 12) + 'px';
      pdrag.ghost.style.top = (e.clientY + 10) + 'px';
    }
  }

  function ghostEnd() {
    document.querySelectorAll('.tree-folder').forEach(r => onCls(r, false));
    const u = document.getElementById('unfiled-drop');
    if (u) { u.classList.add('opacity-0'); u.textContent = 'DROP TO UNFILE'; }
    const d = document.getElementById('ver-drop');
    if (d) { d.classList.add('hidden'); d.classList.remove('flex'); }
    const list = document.getElementById('project-list-slot');
    if (list) list.classList.remove('ring-1', 'ring-white/50');
    const g = document.getElementById('drag-ghost');
    if (g) g.remove();
    if (pdrag && pdrag.el) pdrag.el.classList.remove('opacity-40', 'opacity-50');
  }

  function ghostHighlight(e) {
    const hit = dropTargetAt(e.clientX, e.clientY);
    document.querySelectorAll('.tree-folder').forEach(r => onCls(r, false));
    const u = document.getElementById('unfiled-drop');
    const list = document.getElementById('project-list-slot');
    if (u) u.classList.add('opacity-0');
    if (list) list.classList.remove('ring-1', 'ring-white/50');
    let ok = false;
    if (hit && pdrag.kind === 'versions') {
      ok = true;
      if (list) list.classList.add('ring-1', 'ring-white/50');
    } else if (hit && hit.type === 'folder' && dropAllowed(dragPayload, hit.path)) {
      ok = true;
      if (hit.path) onCls(hit.el, true);
      else if (u) { u.classList.remove('opacity-0'); u.textContent = 'DROP TO UNFILE ' + dragLabel(dragPayload).toUpperCase(); }
    }
    if (pdrag.ghost) pdrag.ghost.classList.toggle('border-emerald-400/70', ok);
  }

  document.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.target.closest) return;
    // Anything you can press is not a drag handle.
    if (e.target.closest('.proj-act-btn, .sel-box, .tree-caret, button, input, textarea, select, a, .fork-inline-btn')) return;
    const src = dragSourceAt(e.target);
    if (!src) return;
    pdrag = Object.assign({ startX: e.clientX, startY: e.clientY, moved: false, ghost: null }, src);
  });

  document.addEventListener('pointermove', e => {
    if (!pdrag) return;
    if (!pdrag.moved) {
      if (Math.hypot(e.clientX - pdrag.startX, e.clientY - pdrag.startY) < DRAG_SLOP) return;
      pdrag.moved = true;
      dragPayload = pdrag.kind === 'folder'
        ? { kind: 'folder', path: pdrag.path }
        : { kind: pdrag.kind, ids: pdrag.ids.slice(), projectId: pdrag.projectId };
      hoverHide();
      ghostStart(e);
    }
    ghostMove(e);
    ghostHighlight(e);
    e.preventDefault();
  });

  document.addEventListener('pointerup', async e => {
    if (!pdrag) return;
    const d = pdrag, payload = dragPayload;
    const hit = d.moved ? dropTargetAt(e.clientX, e.clientY) : null;
    ghostEnd();
    pdrag = null; dragPayload = null;
    if (!d.moved) return;
    clickDeadUntil = Date.now() + 350;   // a drag must not also open the asset
    if (!hit || !payload) return;
    if (payload.kind === 'versions') {
      if (payload.projectId && payload.projectId !== (getActiveProject() || {}).id) return;
      await promoteVersions(payload.ids);
      return;
    }
    if (hit.type === 'folder') await dropOnto(payload, hit.path);
  });

  document.addEventListener('pointercancel', () => { ghostEnd(); pdrag = null; dragPayload = null; });

  // The click that follows a real drag has to be swallowed before it reaches
  // the card, or every drop would also open what you just dragged.
  document.addEventListener('click', e => {
    if (Date.now() < clickDeadUntil) { e.stopPropagation(); e.preventDefault(); }
  }, true);

