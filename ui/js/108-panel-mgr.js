/* =====================================================================
 * DesignBridge Studio - 108-panel-mgr.js
 * THE PANEL MANAGER - every floating surface has a place, and every
 * place is the operator's.                        (2026.12.17-2)
 *
 * "maybe make a clean hover system... like how the console buttons at
 *  the bottom center... they pop up FROM the anchor instead of just
 *  floating around... if it's coming from the top bar it should hang
 *  DOWN from it... the user should be able to control the position and
 *  state of every panel on every page/subpage and it should persist...
 *  also implement a 'CLEAN UI' function button/system that neatly
 *  rearranges (auto-places) the entire UI." - the operator.
 *
 * THE SYSTEM, IN FOUR PARTS:
 *
 *   1. THE POSITION STORE. One localStorage document
 *      (designbridge.panels.v1) keeps, per panel, the operator's chosen
 *      position and whether it is floating or docked. It survives
 *      reloads, it is per-panel, and CLEAR UI resets it.
 *
 *   2. DRAG. dbMakeDraggable(el, handle, id) turns any panel's grip
 *      area into a real drag handle: pointer-captured, viewport-clamped,
 *      saved on release. A double-click on the grip re-docks the panel
 *      to its home. While dragged, the panel carries .db-panel-dragged
 *      so its resting transitions (the error drawer's slide, popovers'
 *      fade) never fight the pointer.
 *
 *   3. THE ERROR CENTER IS A PANEL NOW (that was the whole request:
 *      "the error panel should be draggable, relocatable"). Its header
 *      is the grip; drag it anywhere; double-click the grip and it
 *      slides back to its bottom-right dock.
 *
 *   4. CLEAN UI + THE PANELS POPOVER. The header's CLEAN UI button
 *      re-arranges the whole studio in one beat: every dragged panel
 *      re-docks, the transient surfaces (context menus, popovers, the
 *      command and prompt palettes, hover cards, the finder) close, the
 *      side pods spring back to their default widths and stand open.
 *      The caret beside it opens THE PANELS popover: one row per
 *      managed surface - where it lives, whether it floats, DOCK /
 *      RESET / OPEN+CLOSE doors - the control the operator asked for,
 *      per panel, persisted.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ===================================================================
   * 1. THE POSITION STORE
   * =================================================================== */
  const DB_PANELS_KEY = 'designbridge.panels.v1';

  const dbPanelStore = {
    read() {
      try { return JSON.parse(localStorage.getItem(DB_PANELS_KEY) || '{}') || {}; }
      catch { return {}; }
    },
    write(doc) {
      try { localStorage.setItem(DB_PANELS_KEY, JSON.stringify(doc)); } catch {}
    },
    pos(id)  { return (this.read().positions || {})[id] || null; },
    setPos(id, x, y) {
      const d = this.read();
      d.positions = d.positions || {};
      d.positions[id] = { x: Math.round(x), y: Math.round(y) };
      this.write(d);
    },
    clearPos(id) {
      const d = this.read();
      if (d.positions) { delete d.positions[id]; this.write(d); }
    },
  };

  /* ===================================================================
   * 2. DRAG - one helper, every panel.
   * =================================================================== */
  function dbClampToViewport(el, x, y) {
    const w = el.offsetWidth || 200, h = el.offsetHeight || 120;
    return {
      x: Math.max(6, Math.min(x, (window.innerWidth || 1200) - w - 6)),
      y: Math.max(6, Math.min(y, (window.innerHeight || 800) - Math.min(h, 44) - 6)),
    };
  }

  /** Make `el` draggable by `handle`. Saves the resting position under
   *  `id`; double-click on the handle calls `reset()` (re-dock). */
  function dbMakeDraggable(el, handle, id, opts) {
    if (!el || !handle || handle.dataset.dbDrag === '1') return;
    handle.dataset.dbDrag = '1';
    const o = opts || {};
    handle.classList.add('db-drag-grip');

    let drag = null;
    handle.addEventListener('pointerdown', e => {
      // Buttons, inputs and text stay clickable: the grip is the space
      // AROUND them, which is what a panel header mostly is.
      if (e.target.closest('button, input, textarea, select, a, .material-symbols-outlined')) return;
      if (e.button !== 0) return;
      const r = el.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width };
      handle.setPointerCapture(e.pointerId);
      el.classList.add('db-panel-dragging');
      document.body.classList.add('db-grabbing');
      e.preventDefault();
    });
    handle.addEventListener('pointermove', e => {
      if (!drag) return;
      const p = dbClampToViewport(el, e.clientX - drag.dx, e.clientY - drag.dy);
      el.style.left = p.x + 'px';
      el.style.top = p.y + 'px';
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.classList.add('db-panel-dragged');
    });
    const end = e => {
      if (!drag) return;
      drag = null;
      el.classList.remove('db-panel-dragging');
      document.body.classList.remove('db-grabbing');
      const r = el.getBoundingClientRect();
      dbPanelStore.setPos(id, r.left, r.top);
      if (typeof o.onMoved === 'function') { try { o.onMoved(r); } catch {} }
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    handle.addEventListener('dblclick', () => {
      dbPanelStore.clearPos(id);
      if (typeof o.reset === 'function') { try { o.reset(); } catch {} }
      toast('PANEL RE-DOCKED', (o.label || id).toUpperCase() + ' is back in its home spot.');
    });
  }

  /** Apply a saved position (if any) to a panel that just opened. */
  function dbApplySavedPosition(el, id) {
    if (!el) return false;
    const p = dbPanelStore.pos(id);
    if (!p) return false;
    const c = dbClampToViewport(el, p.x, p.y);
    el.style.left = c.x + 'px';
    el.style.top = c.y + 'px';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.classList.add('db-panel-dragged');
    return true;
  }

  /* ===================================================================
   * 3. THE ERROR CENTER - draggable, relocatable, dockable.
   *    99-error-center.js keeps its own open/minimize behavior; this
   *    layer only adds position on top of it, so the two never tangle.
   * =================================================================== */
  (function wireErrorCenterDrag() {
    let wired = false;
    function attach() {
      const root = document.getElementById('error-center');
      if (!root || wired) return;
      wired = true;
      const grip = root.querySelector('.ec-head');
      if (!grip) return;
      // The grip says so: a modest drag affordance in the header's own
      // language, next to the title, not a fat bar that eats the card.
      const hint = document.createElement('span');
      hint.className = 'db-drag-hint';
      hint.title = 'Drag the error center anywhere · double-click to re-dock it';
      hint.innerHTML = '<span class="material-symbols-outlined">drag_indicator</span>';
      grip.insertBefore(hint, grip.children[1] || null);

      const reDock = () => {
        root.classList.remove('db-panel-dragged');
        root.style.left = root.style.top = '';
        root.style.right = root.style.bottom = '';
      };
      dbMakeDraggable(root, grip, 'error-center', {
        label: 'the error center',
        reset: reDock,
      });
    }
    // The drawer builds itself lazily on first error/open - watch for it.
    const mo = new MutationObserver(() => {
      if (document.getElementById('error-center')) { attach(); mo.disconnect(); }
    });
    mo.observe(document.body, { childList: true, subtree: false });
    attach();
    // Opening applies the saved position (a reload must not un-dock it).
    const _ecOpen = window.errorCenter && window.errorCenter.open;
    if (window.errorCenter && typeof _ecOpen === 'function') {
      window.errorCenter.open = function () {
        _ecOpen.apply(this, arguments);
        const root = document.getElementById('error-center');
        if (root && !dbPanelStore.pos('error-center')) {
          // docked home: make sure no stale inline position survives
          root.classList.remove('db-panel-dragged');
          root.style.left = root.style.top = '';
          root.style.right = root.style.bottom = '';
        } else {
          dbApplySavedPosition(root, 'error-center');
        }
      };
    }
  })();

  /* ===================================================================
   * 4a. THE REGISTRY - what the PANELS popover lists and CLEAN UI
   *     re-homes. Popovers from the bottom console pop UP from their
   *     anchor (94-poplayer), the top bar's menus hang DOWN - each
   *     entry says where it lives so the popover can say it too.
   * =================================================================== */
  const DB_PANELS = [
    { id: 'error-center',   label: 'ERROR CENTER',    kind: 'drawer',  home: 'bottom-right · drag its header, double-click to re-dock',
      open: () => { try { errorCenter.open(); } catch {} }, close: () => { try { errorCenter.minimize(); } catch {} } },
    // (2026.12.18-2) EVERY ROW OPENS. The anchored popovers used to carry
    // no buttons at all (the row template skipped them), so the PANELS
    // list read as a list of dead text - "in the panels list I'm unable
    // to open any of them except for the error center". Each anchored
    // popover now names its anchor button and OPEN toggles it exactly
    // like the dock's own button does (94-poplayer's dbPopToggle).
    { id: 'dock-view-pop',    label: 'VIEW POPOVER',    kind: 'popover', home: 'anchored above the bottom dock', anchored: true,
      anchorBtn: 'dock-view-btn' },
    { id: 'dock-display-pop', label: 'DISPLAY POPOVER', kind: 'popover', home: 'anchored above the bottom dock', anchored: true,
      anchorBtn: 'dock-display-btn' },
    { id: 'dock-light-pop',   label: 'LIGHT POPOVER',   kind: 'popover', home: 'anchored above the bottom dock', anchored: true,
      anchorBtn: 'dock-light-btn' },
    { id: 'clip-hover-pop',   label: 'CLIP HOVER PREVIEW', kind: 'card', home: 'beside the clip picker, never over it', transient: true,
      hoverOnly: true },
  ];

  function dbPanelIsOpen(p) {
    // (2026.12.18-2) an anchored popover is "open" when its layer div is
    // visible; the hover card never counts.
    if (p.hoverOnly) return false;
    const el = document.getElementById(p.id);
    if (!el) return false;
    if (p.id === 'error-center') return el.classList.contains('ec-open');
    return !el.classList.contains('hidden');
  }

  /* ===================================================================
   * 4b. CLEAN UI - one button, the whole studio re-arranged.
   * =================================================================== */
  function dbCleanUi() {
    const did = [];
    // 1. Re-dock every dragged panel.
    const root = document.getElementById('error-center');
    if (root && (dbPanelStore.pos('error-center') || root.classList.contains('db-panel-dragged'))) {
      dbPanelStore.clearPos('error-center');
      root.classList.remove('db-panel-dragged');
      root.style.left = root.style.top = root.style.right = root.style.bottom = '';
      did.push('the error center re-docked');
    }
    // 2. Close the transient surfaces - the ones that exist to be looked
    //    at for a moment, not the ones holding the operator's typing.
    try { if (typeof closeCtxMenu === 'function') closeCtxMenu(); } catch {}
    try { if (typeof dbPopClose === 'function') dbPopClose(); } catch {}
    try { if (typeof closeCmd === 'function') closeCmd(); } catch {}
    try { if (typeof closePromptPalette === 'function') closePromptPalette(); } catch {}
    try { if (typeof closeFind === 'function') closeFind(); } catch {}
    try { if (window.__clipHoverHide) window.__clipHoverHide(); } catch {}
    did.push('menus, popovers, palettes and hover cards closed');
    // 3. The side pods spring back to their defaults, standing open -
    //    the arrangement a fresh install boots into.
    try {
      if (typeof pods !== 'undefined' && pods && pods.panes) {
        for (const side of ['left', 'right']) {
          const p = pods.panes[side];
          if (p.collapsed) pods.setCollapsed(side, false, true);
          if (Math.round(p.target) !== p.defaultW) {
            p.target = p.lastOpen = p.defaultW;
            p.velocity = 260;
          }
        }
        pods._save(); pods._loop();
        did.push('side pods at their default widths');
      }
    } catch {}
    toast('CLEAN UI', did.join(' · ') + '.', 'ok');
  }
  window.dbCleanUi = dbCleanUi;

  /* ===================================================================
   * 4c. THE PANELS POPOVER - one row per managed surface.
   * =================================================================== */
  function dbPanelsPaint() {
    const host = document.getElementById('panels-pop-body');
    if (!host) return;
    host.innerHTML = DB_PANELS.map(p => {
      const open = dbPanelIsOpen(p);
      const floating = !!dbPanelStore.pos(p.id);
      return `
        <div class="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.08]">
          <span class="material-symbols-outlined text-[14px] ${open ? 'text-emerald-300' : 'text-zinc-500'} shrink-0">${p.kind === 'drawer' ? 'bug_report' : p.kind === 'card' ? 'animation' : 'open_in_new'}</span>
          <div class="flex flex-col gap-0.5 min-w-0 flex-1">
            <span class="font-mono text-[10px] font-bold ${open ? 'text-white' : 'text-zinc-300'} truncate">${p.label}</span>
            <span class="font-mono text-[8.5px] text-zinc-500 truncate">${p.home}${floating ? ' · floating where you left it' : ''}</span>
          </div>
          ${p.hoverOnly ? `<span class="font-mono text-[8.5px] text-zinc-600 shrink-0">hover a clip</span>` : ''}
          ${(p.anchored && p.anchorBtn) ? `
            <button class="db-panels-act" data-db-panel="${p.id}" data-db-panel-act="toggle" title="Toggle it from its own dock button">${open ? 'HIDE' : 'OPEN'}</button>` : ''}
          ${(!p.anchored && !p.transient) ? `
            <button class="db-panels-act" data-db-panel="${p.id}" data-db-panel-act="toggle" title="${open ? 'Close it' : 'Open it'}">${open ? 'HIDE' : 'OPEN'}</button>
            <button class="db-panels-act" data-db-panel="${p.id}" data-db-panel-act="dock" title="Forget the dragged position - back to its home">DOCK</button>` : ''}
        </div>`;
    }).join('') + `
      <div class="font-mono text-[8.5px] text-zinc-500 leading-snug px-1 pt-1">
        Anchored popovers follow their button (the console's pop up, the top bar's hang down).
        Drag a panel by its grip to float it; double-click the grip to dock it again.
      </div>`;
    host.querySelectorAll('[data-db-panel-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = DB_PANELS.find(x => x.id === btn.dataset.dbPanel);
        if (!p) return;
        if (btn.dataset.dbPanelAct === 'toggle') {
          if (p.anchored && p.anchorBtn) {
            // (2026.12.18-2) the anchored popovers open through their own
            // dock button's real toggle - the same door 94-poplayer wires.
            const anchor = document.getElementById(p.anchorBtn);
            if (anchor && typeof dbPopToggle === 'function') {
              try { dbPopToggle(p.id, anchor, { prefer: 'up' }); } catch {}
            } else {
              toast('NOT ON THIS PAGE', p.label + ' lives on the bottom dock.', 'warn');
            }
          } else if (dbPanelIsOpen(p)) { try { p.close(); } catch {} }
          else { try { p.open(); } catch {} }
        } else if (btn.dataset.dbPanelAct === 'dock') {
          dbPanelStore.clearPos(p.id);
          const el = document.getElementById(p.id);
          if (el && p.id === 'error-center') {
            el.classList.remove('db-panel-dragged');
            el.style.left = el.style.top = el.style.right = el.style.bottom = '';
          }
          toast('DOCKED', p.label + ' is back in its home spot.', 'ok');
        }
        dbPanelsPaint();
      });
    });
  }

  /* ===================================================================
   * 4d. THE HEADER BUTTONS - CLEAN UI, and the caret that opens the
   *     PANELS popover (hanging DOWN from the top bar, the way a
   *     top-bar popover should).
   * =================================================================== */
  (function wireHeaderButtons() {
    // (2026.12.17-4) THE JOINED UTILITY PILL: CLEAN UI and the PANELS
    // caret used to be two more free-floating glass pills beside SCOPE
    // and SETTINGS ("small buttons, very much separated"). They are
    // segments of #header-util-pill now - same doors, same titles, one
    // visual block with dividers, matching the pill's h-8 rhythm.
    const host = document.getElementById('header-tidy-slot')
      || document.getElementById('open-settings-btn');
    if (!host || !host.parentElement) return;

    const clean = document.createElement('button');
    clean.id = 'clean-ui-btn';
    clean.className = 'flex items-center gap-1.5 h-8 px-2.5 rounded-full text-zinc-300 hover:text-white hover:bg-white/[0.09] tactile-btn shrink-0';
    clean.title = 'CLEAN UI — re-dock every panel, close the transient surfaces, pods back to their default widths. One beat, the whole studio tidy.';
    clean.innerHTML = '<span class="material-symbols-outlined text-[15px] text-zinc-400">cleaning_services</span>'
      + '<span class="hidden min-[1500px]:inline font-mono text-[10px] font-semibold tracking-wide">CLEAN&nbsp;UI</span>';
    clean.addEventListener('click', () => dbCleanUi());

    const caret = document.createElement('button');
    caret.id = 'panels-pop-btn';
    caret.className = 'flex items-center justify-center w-8 h-8 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.09] tactile-btn shrink-0';
    caret.title = 'PANELS — where every floating surface lives, and doors to re-dock, open or hide each one';
    caret.innerHTML = '<span class="material-symbols-outlined text-[15px]">expand_more</span>';
    caret.addEventListener('click', e => {
      e.stopPropagation();
      if (typeof dbPopToggle !== 'function') return;
      const opened = dbPopToggle('panels-pop', caret, { prefer: 'down', onOpen: dbPanelsPaint });
      if (opened) dbPanelsPaint();
    });

    host.appendChild(clean);
    host.appendChild(caret);
  })();

  /* The PANELS popover panel lives in the pop layer (index.html) like
   * every anchored popover; it just prefers DOWN because its anchor is
   * in the top bar. */
  (function wirePanelsPopover() {
    const close = document.getElementById('panels-pop-close');
    if (close) close.addEventListener('click', () => { try { dbPopClose(); } catch {} });
    const clean = document.getElementById('panels-pop-clean');
    if (clean) clean.addEventListener('click', () => {
      try { dbPopClose(); } catch {}
      dbCleanUi();
    });
  })();

  /* ===================================================================
   * 4e. THE COMMANDS - both doors in the palette.
   * =================================================================== */
  if (typeof commands === 'function') {
    const _pmCommands = commands;
    commands = function () {
      const base = _pmCommands.apply(this, arguments);
      base.push(
        { label: 'CLEAN UI — re-dock every panel, close the transient surfaces, tidy the studio', kbd: '', icon: 'cleaning_services',
          run: () => dbCleanUi() },
        { label: 'PANELS — every floating surface: where it lives, dock / open / hide', kbd: '', icon: 'dashboard_customize',
          run: () => { const b = document.getElementById('panels-pop-btn'); if (b) b.click(); } },
      );
      return base;
    };
  }

  /* A reload must not un-dock anything: any panel that has a saved
   * position gets it applied the moment it shows. The error center is
   * covered above; the layer popovers are anchored by design (they
   * re-place on every open), so nothing else needs a boot pass. */
