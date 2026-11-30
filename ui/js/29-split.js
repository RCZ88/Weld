/* =====================================================================
 * DesignBridge Studio - 29-split.js
 * THE ASSET / REVISION SPLIT - draggable tree height.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * THE ASSET / REVISION SPLIT
   * The asset list used to be pinned at 190px whatever the screen or the
   * number of assets, which is wrong in both directions: twelve assets had to
   * be scrolled through four at a time, and someone working inside one asset
   * wanted the space for its revisions instead. So the seam is draggable, and
   * where it sits is remembered.
   * ===================================================================== */
  const SPLIT_DEFAULT = 250, SPLIT_MIN = 84, SPLIT_KEEP = 290;
  let splitDragging = false;

  function splitMax() {
    const pod = document.getElementById('left-pod-content');
    // Whatever is left after the revision rail keeps a usable minimum.
    return Math.max(SPLIT_MIN, (pod ? pod.clientHeight : 700) - SPLIT_KEEP);
  }
  function applySplit(px) {
    const slot = document.getElementById('project-list-slot');
    if (!slot) return;
    const h = Math.round(Math.max(SPLIT_MIN, Math.min(splitMax(), px || SPLIT_DEFAULT)));
    slot.style.height = `${h}px`;
    return h;
  }
  function currentSplit() {
    const v = Number(state.settings.assetPaneH);
    return Number.isFinite(v) && v > 0 ? v : SPLIT_DEFAULT;
  }

  (function wireSplit() {
    const handle = document.getElementById('left-split');
    if (!handle) return;
    let startY = 0, startH = SPLIT_DEFAULT;
    handle.addEventListener('pointerdown', e => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('dragging');
      splitDragging = true;
      startY = e.clientY;
      startH = document.getElementById('project-list-slot').getBoundingClientRect().height;
    });
    handle.addEventListener('pointermove', e => {
      if (!splitDragging) return;
      applySplit(startH + (e.clientY - startY));
    });
    const end = () => {
      if (!splitDragging) return;
      splitDragging = false;
      handle.classList.remove('dragging');
      const h = Math.round(document.getElementById('project-list-slot').getBoundingClientRect().height);
      state.settings.assetPaneH = h;
      syncSettings({ assetPaneH: h });
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    handle.addEventListener('dblclick', () => {
      applySplit(SPLIT_DEFAULT);
      state.settings.assetPaneH = SPLIT_DEFAULT;
      syncSettings({ assetPaneH: SPLIT_DEFAULT });
      toast('SPLIT RESET', 'Asset list back to the studio default');
    });
    window.addEventListener('resize', () => { if (!splitDragging) applySplit(currentSplit()); });
  })();


