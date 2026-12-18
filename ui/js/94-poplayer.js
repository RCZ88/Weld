/* =====================================================================
 * DesignBridge Studio - 94-poplayer.js
 * THE GLOBAL POPOVER LAYER - popovers that can never be clipped.
 *                                               (2026.12.15-3)
 *
 * "the dropdown just sinks behind the thing... it's on the container,
 *  but it can't get out. It's behind the container, so nothing shows
 *  up properly because the container is not big enough. The pop-up
 *  needs to be separate. It needs to be global, a free absolute
 *  position." - the operator, on the dock's VIEW dropdown.
 *
 * The dock pill (and several other console surfaces) is
 * overflow-hidden on purpose: its rounded corners must clip its own
 * chrome. Any popover MOUNTED INSIDE such a container is clipped with
 * it - the VIEW dropdown opened above the dock and half of it never
 * escaped the pill. The fix is architectural, not cosmetic:
 *
 *   THE LAYER. One fixed, full-viewport, pointer-transparent host at
 *   the very end of <body> (#db-pop-layer, z-index 460 - above every
 *   app modal and the window stack's 390 ceiling, below only toasts).
 *   Popover PANELS live in the layer permanently (declared in
 *   index.html so their ids resolve at boot and every existing wire
 *   keeps working); each panel is position:fixed and is placed against
 *   its anchor's real screen rectangle when it opens.
 *
 *   THE PLACER. dbPopOpen(panel, anchor) measures the anchor, prefers
 *   ABOVE it (a dock popover opens up, away from the screen edge its
 *   button lives on), flips below when there is no room, clamps to the
 *   viewport, and follows resize. Outside pointerdown and Esc close.
 *   Only ONE layer popover is open at a time - opening the next closes
 *   the last, the way a menu system behaves.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* The layer host is declared in index.html at the very end of <body>:
   *   <div id="db-pop-layer"> ...hidden panels... </div>
   * It exists before this file runs, so the panels' ids resolve at
   * boot exactly as they did when they lived in the dock. */
  const DB_POP_LAYER_Z = 460;
  let dbPopOpenPanel = null;       // the one popover currently showing
  let dbPopAnchor = null;          // its anchor element
  let dbPopHideFn = null;          // per-panel hide (class flip)

  /** Position a panel against an anchor's rectangle, viewport-clamped.
   *  THE DIRECTION IS THE ANCHOR'S, NOT A GUESS (2026.12.17-2): a
   *  popover from the bottom console pops UP, away from the edge its
   *  button lives on; a popover from the top bar hangs DOWN beneath
   *  its button - "it should be coming from the top bar, hanging down
   *  from it relative to the anchor". `prefer` is 'up' | 'down' |
   *  'auto'; auto reads the anchor's own place on the screen (top
   *  fifth -> down, bottom third -> up, otherwise up - the dock's
   *  rhythm). Flips when there is no room, clamps to the viewport,
   *  aligns the left edges unless that would push past the right edge,
   *  then aligns the right edges. The gap is 10px. */
  function dbPopPlace(panel, anchor, prefer) {
    const ar = anchor.getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    // Measure with the panel visible but position it before the next
    // paint: display:none boxes have no geometry to clamp against.
    let left = ar.left;
    if (left + pr.width > vw - 12) left = Math.max(12, ar.right - pr.width);
    let dir = prefer || 'auto';
    if (dir === 'auto') {
      const cy = ar.top + ar.height / 2;
      dir = cy < vh * 0.20 ? 'down' : (cy > vh * 0.66 ? 'up' : 'up');
    }
    let top;
    if (dir === 'down') {
      top = ar.bottom + 10;                       // hang below the anchor
      if (top + pr.height > vh - 10 && ar.top - pr.height - 10 >= 10) {
        top = ar.top - pr.height - 10;            // no room below: flip up
      }
    } else {
      top = ar.top - pr.height - 10;              // pop above the anchor
      if (top < 10 && ar.bottom + pr.height + 10 < vh - 10) {
        top = ar.bottom + 10;                     // no room above: flip below
      }
    }
    top = Math.max(10, Math.min(top, vh - pr.height - 10));
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(top) + 'px';
  }

  function dbPopClose() {
    if (!dbPopOpenPanel) return;
    const panel = dbPopOpenPanel;
    dbPopOpenPanel = null; dbPopAnchor = null;
    panel.classList.add('hidden');
    panel.classList.remove('db-pop-open');
    // A reopen re-places against whatever anchor is current, so the
    // remembered geometry must not pin the panel to a stale spot.
    panel.style.left = ''; panel.style.top = '';
  }

  /** Open (or toggle) a layer popover against an anchor. */
  function dbPopToggle(panelId, anchor, opts) {
    const panel = document.getElementById(panelId);
    if (!panel) return false;
    const o = opts || {};
    if (dbPopOpenPanel === panel) { dbPopClose(); return false; }
    dbPopClose();                               // one popover at a time
    dbPopOpenPanel = panel;
    dbPopAnchor = anchor || null;
    const prefer = o.prefer || panel.dataset.popPrefer || 'auto';
    panel.classList.remove('hidden');
    panel.classList.add('db-pop-open');
    dbPopPlace(panel, dbPopAnchor || panel, prefer);
    // The placement is repeated once the browser has applied the show,
    // because a panel that was hidden since boot measures its wrap
    // width from the first frame - a scrollbar or a wrapped row can
    // change the height between the two calls.
    requestAnimationFrame(() => {
      if (dbPopOpenPanel === panel) dbPopPlace(panel, dbPopAnchor || panel, prefer);
    });
    if (typeof o.onOpen === 'function') { try { o.onOpen(panel); } catch {} }
    return true;
  }

  /* The layer's own document-level close: outside pointerdown, Esc, a
   * resize that moves the anchor, and any modal opening over it (an
   * open modal covers the dock, so its popover must not outlive it). */
  document.addEventListener('pointerdown', e => {
    if (!dbPopOpenPanel) return;
    if (dbPopOpenPanel.contains(e.target)) return;
    if (dbPopAnchor && dbPopAnchor.contains(e.target)) return;
    dbPopClose();
  }, true);
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && dbPopOpenPanel) { dbPopClose(); e.stopPropagation(); }
  }, true);
  window.addEventListener('resize', () => {
    if (!dbPopOpenPanel) return;
    if (!dbPopAnchor || !document.body.contains(dbPopAnchor)) { dbPopClose(); return; }
    dbPopPlace(dbPopOpenPanel, dbPopAnchor);
  });
  /* A popup opening over the console closes the console's popover: the
   * window system shows modals by flipping a class on their backdrops,
   * and an orphaned z-460 popover above a fresh modal is exactly the
   * floating-chrome bug this round exists to end. */
  (function dbPopCloseUnderModals() {
    const seen = new WeakSet();
    const watch = (modal) => {
      if (!modal || seen.has(modal)) return;
      seen.add(modal);
      new MutationObserver(() => {
        if (!modal.classList.contains('hidden')) dbPopClose();
      }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    };
    const scan = () => document.querySelectorAll(
      '.fixed.inset-0[id$="-modal"], .fixed.inset-0[id$="-panel"]').forEach(watch);
    scan();
    // Modals are also built at runtime; pick up late arrivals once a
    // second while a layer popover is open (cheap: one query on close).
    new MutationObserver(scan).observe(document.body, { childList: true });
  })();

  window.dbPopToggle = dbPopToggle;
  window.dbPopClose = dbPopClose;

  /* ------------------------------------------------------------------
   * (2026.12.15-3) THE DOCK'S THREE CONSOLE POPOVERS.
   *
   * The old single VIEW popover mixed two different questions - "where
   * is the camera" (ISO/FRONT/SIDE/TOP) and "what does the surface
   * show" (structure mode, LIT, rotate, floor). The operator called it:
   * "there's the viewing, which is the angles, and then the other one
   * which turns on the structure mode... those are two separate
   * things." They are two buttons now, plus a third the lighting
   * round wanted all along: LIGHT is the sun and the display's own
   * illumination, GENERIC - it shows for every kind of asset including
   * textures, because the sun shines on a texture's display form
   * exactly as it shines on a model, and until now a texture on stage
   * had NO lighting control at all (the left pod swapped them out for
   * the shape picker).
   *
   * All three panels live in #db-pop-layer (index.html), carry the
   * SAME element ids the old in-dock markup carried, and the existing
   * wiring in 05/09/57 keeps working untouched.
   * ------------------------------------------------------------------ */
  (function wireDockPopovers() {
    const pairs = [
      // [button id, panel id, prefer] - the dock lives at the bottom,
      // so its popovers pop UP from their buttons; the top bar's hang
      // DOWN (the PANELS popover passes its own 'down' at the call).
      ['dock-view-btn',    'dock-view-pop',    'up'],
      ['dock-display-btn', 'dock-display-pop', 'up'],
      ['dock-light-btn',   'dock-light-pop',   'up'],
    ];
    pairs.forEach(([btnId, popId, prefer]) => {
      const btn = document.getElementById(btnId);
      if (!btn) return;
      btn.addEventListener('click', e => {
        e.stopPropagation();
        dbPopToggle(popId, btn, { prefer });
      });
    });
    // A preset click inside the VIEW popover keeps it open - operators
    // flip through angles; the DISPLAY toggles close on pick (a toggle
    // is a decision, and the popover should get out of the way), and
    // the LIGHT popover stays open (sliders are dragged repeatedly).
    const viewPop = document.getElementById('dock-view-pop');
    if (viewPop) viewPop.addEventListener('click', e => e.stopPropagation());
    const lightPop = document.getElementById('dock-light-pop');
    if (lightPop) lightPop.addEventListener('click', e => e.stopPropagation());
    const dispPop = document.getElementById('dock-display-pop');
    if (dispPop) dispPop.addEventListener('click', e => {
      e.stopPropagation();
      // A toggle pick closes the popover - but the camera RESET inside
      // the VIEW popover behaves the same way there.
      if (e.target.closest('button')) dbPopClose();
    });
    const viewClose = document.getElementById('dock-view-close');
    if (viewClose) viewClose.addEventListener('click', () => dbPopClose());
    const dispClose = document.getElementById('dock-display-close');
    if (dispClose) dispClose.addEventListener('click', () => dbPopClose());
    const lightClose = document.getElementById('dock-light-close');
    if (lightClose) lightClose.addEventListener('click', () => dbPopClose());
  })();
