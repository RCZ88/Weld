/* =====================================================================
 * DesignBridge Studio - 73-windows.js
 * THE WINDOW SYSTEM — floating panels and popups that move properly.
 *
 * Two families of UI used to be stuck where they were drawn:
 *   - the FLOATING HUD panels over the stage (telemetry, ortho strip,
 *     build inspector, light capsule) - glass, no backdrop blur;
 *   - the POPUPS (every modal card in the studio).
 * Both are windows now, with one behaviour each:
 *   - DRAG by the header (a grip pill appears on header-less capsules);
 *   - FREE while dragging, but the release SNAPS to an invisible 16px
 *     grid, so free movement still lands on neat coordinates - free but
 *     closed-ended;
 *   - ACCELERATION / DECELERATION: the panel chases the pointer through
 *     a small smoothing spring while dragging, and the final snap glides
 *     with an ease-out curve instead of teleporting;
 *   - CLOSED-ENDED: clamped inside the viewport, position remembered;
 *   - COLLAPSE: every windowed popup gains a fold button beside its
 *     close button - folded, only the header bar remains, and one click
 *     on it unfolds. The fold state is remembered per popup.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ===================================================================
   * (2026.12.25-10) THE WORKBENCH ROUND — RESIZE, BLUR, Z-ORDER.
   *
   * The operator's demand, verbatim: "MAKE SURE EVERY POPUP, WE'RE
   * ABLE TO RESIZE THE HEIGHT AND WIDTH OF THAT UI POPUP, so like the
   * automation popup for example, we should be able to adjust the
   * height and the weight of it. and then i like be able to toggle the
   * blur so that we can turn the blur background on and off. and also
   * like we should be able to open multiple panels at the same time,
   * collapse it minimize and everything. so like everything is A
   * PROFESSIONAL SETUP."
   *
   * Popups already drag, fold, dock and remember their position. Three
   * behaviours were still missing before a popup behaves like a real
   * tool window, and all three land in this round:
   *   - RESIZE (dbWinMakeResizable): every popup card grows edge and
   *     corner handles; the size snaps onto the same invisible grid as
   *     the drag, is clamped to the viewport and a per-window floor,
   *     is remembered per window next to the position, and a
   *     double-click on any handle returns the popup to the size its
   *     classes designed for it. Class-baked caps (the plan runner's
   *     max-w-5xl / h-[86vh]) are lifted ON RECORD on the first resize,
   *     so the operator's inline override is honest and reversible.
   *   - BLUR TOGGLE (.db-win-blur in the fixed control cluster): the
   *     darkening + blur behind a popup can be switched off and back
   *     on, per popup, remembered. The dim layer keeps catching
   *     clicks - only the VISUAL hides, so close-on-outside is
   *     untouched.
   *   - Z-ORDER (dbWinRaise): a press anywhere in a window raises it
   *     above the others, so several panels stay open at once and the
   *     active one is simply the last touched. Blocking confirmations
   *     (the ask dialog, the session-choice veil) are re-lifted above
   *     every raised window, so a question can never sink under the
   *     panels it suspends.
   * ===================================================================== */

  /* ===================================================================
   * THE WINDOW ENGINE
   * =================================================================== */
  const DB_WIN_GRID = 16;          // the invisible coordinate grid (px)
  const DB_WIN_STORE = 'designbridge.win.';
  // The running UI build (injected by index.html). It drives the
  // build-stamp reset below - the guard against a browser that last ran
  // an older window system and still holds its remembered states.
  const DB_BUILD = window.DB_BUILD || '';

  /* ===================================================================
   * (2026.12.20-7) THE SERVER-SIDE LAYOUT DATABASE
   *
   * The operator's demand, verbatim: "the tabs must be saved into a
   * PERSISTENT DATABASE so that when I reload, or a new version changes,
   * it still opens the tabs - to the exact state of that tab when it was
   * minimized or saved." localStorage alone broke BOTH halves: a reload
   * only kept what the same build had stamped, and the build-stamp reset
   * deliberately WIPED every window key on a version change. The layout
   * now lives in the WORKSPACE (ui_state.json, through /api/ui/state),
   * which survives zips, restores and version swaps; localStorage is the
   * fast local mirror. Writes are debounced sections; the boot merge is
   * one GET that lands before the operator can click anything.
   * =================================================================== */
  const DB_UI_STATE = (() => {
    let merged = false;
    const dirty = {};
    let putTimer = null;

    function _put() {
      putTimer = null;
      const sections = Object.keys(dirty);
      if (!sections.length) return;
      const body = {};
      sections.forEach(s => { body[s] = dirty[s]; delete dirty[s]; });
      try {
        apiCall('/api/ui/state/save', {
          method: 'POST',
          body: JSON.stringify({ state: body }),
        }, true).catch(() => {});
      } catch {}
    }

    function queue(section, data) {
      dirty[section] = data;
      if (putTimer) clearTimeout(putTimer);
      putTimer = setTimeout(_put, 700);
    }

    function get() {
      try {
        return apiCall('/api/ui/state', { method: 'GET' }, true)
          .then(res => (res && res.ok && res.state) ? res.state : null)
          .catch(() => null);
      } catch { return Promise.resolve(null); }
    }

    /** Merge the server's layout into the local stores at boot. The
     * server is the database - its tabs/positions WIN when present, and
     * the first run on a fresh workspace pushes the local layout UP. */
    function mergeAtBoot() {
      return get().then(server => {
        merged = true;
        if (!server) return;
        try {
          if (server.tabs && Object.keys(server.tabs).length) {
            dbTabs = server.tabs;
            try { localStorage.setItem(DB_TABS_STORE, JSON.stringify(server.tabs)); } catch {}
            dbTabNormalizeBoot();
            dbTabRender();
          } else {
            dbTabSave();          // nothing up there yet - push what is here
          }
          if (server.positions && typeof server.positions === 'object') {
            Object.keys(server.positions).forEach(k => {
              if (k === 'tabs' || k === 'build' || k === 'restoreTabs') return;
              try { localStorage.setItem(DB_WIN_STORE + k,
                    JSON.stringify(server.positions[k])); } catch {}
            });
          }
        } catch {}
      });
    }
    return { queue, get, mergeAtBoot, get merged() { return merged; } };
  })();

  function dbWinLoad(key) {
    try { return JSON.parse(localStorage.getItem(DB_WIN_STORE + key) || 'null'); }
    catch { return null; }
  }
  function dbWinSave(key, data) {
    try { localStorage.setItem(DB_WIN_STORE + key, JSON.stringify(data)); } catch {}
    // the workspace copy rides along, debounced: a snapshot of every
    // position key is cheap (a handful of windows) and version-proof
    try {
      const snap = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(DB_WIN_STORE)) continue;
        if (k === DB_TABS_STORE || k.endsWith('.build') || k.endsWith('restoreTabs')) continue;
        const v = localStorage.getItem(k);
        if (v) snap[k.slice(DB_WIN_STORE.length)] = JSON.parse(v);
      }
      DB_UI_STATE.queue('positions', snap);
    } catch {}
  }

  /** Clamp a rectangle fully inside the viewport (with a margin), so a
   *  window can go anywhere on screen but never OFF it. HUD windows get
   * a FLOOR under the header: the frosted top bar (z-30) used to swallow
   * a dragged capsule, and its forever-pinging dot glowed through the
   * blur - "something behind the center top panel keeps glowing" - with
   * no way to see or grab the thing doing it. */
  const DB_HUD_FLOOR = 78;          // px - below the header, above the stage
  function dbWinClamp(el, x, y, minY = 8) {
    const m = 8;
    const r = el.getBoundingClientRect();
    const maxX = Math.max(m, window.innerWidth - r.width - m);
    const maxY = Math.max(minY, window.innerHeight - Math.min(r.height, 72) - m);
    return [
      Math.max(m, Math.min(maxX, x)),
      Math.max(minY, Math.min(maxY, y)),
    ];
  }

  /** Convert whatever anchoring a panel had (centred flex, left-1/2,
   *  margin auto) into plain left/top inline coordinates we can animate.
   *  Called once, at the first drag or first restore. */
  function dbWinToAbsolute(el, modal) {
    if (el.dataset.winAbsolute === '1') return;
    const r = el.getBoundingClientRect();
    el.style.position = 'absolute';
    el.style.left = Math.round(r.left) + 'px';
    el.style.top = Math.round(r.top) + 'px';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.margin = '0';
    el.style.transform = 'none';
    // (2026.12.25-10, FIX) A RESIZE-WIRED CARD NEVER GETS THE DRAG-ERA
    // CAP BACK. dbWinUncapSize is deliberately idempotent (it returns
    // the moment a winSizeRestore record exists), so a card that was
    // resized once would keep whatever max-height this line writes for
    // ever after: the boot-restore applied the operator's remembered
    // size, a later gesture converted the card to absolute again, this
    // line re-wrote min(92vh, ...) over the lifted cap, and the uncap
    // refused to run a second time - the card then fought its own cap
    // for the rest of the session (a resize DRAGGED THE HEIGHT DOWN in
    // the live audit: 832px pulled +28 landed at 828). For resizable
    // cards the resize system owns the caps: it lifts them on first
    // pull, clamps to the viewport itself, and a double-click restores
    // the design. Non-resizable cards keep the original guard.
    if (el.dataset.winRz !== '1') {
      el.style.maxHeight = 'min(92vh, ' + Math.round(window.innerHeight - 24) + 'px)';
    }
    if (modal) modal.style.alignItems = 'flex-start';
    el.dataset.winAbsolute = '1';
  }

  /** The invisible grid: round a coordinate onto it. */
  const dbWinSnap = v => Math.round(v / DB_WIN_GRID) * DB_WIN_GRID;

  /* ------------------------------------------------------------------
   * THE DRAG. A pointer chase with a smoothing spring (acceleration as
   * it catches up, deceleration as it settles) and an eased snap on
   * release. Pointer events, so touch behaves the same.
   * ------------------------------------------------------------------ */
  function dbWinDrag(el, handle, opts = {}) {
    if (!handle || handle.dataset.winDrag === '1') return;
    handle.dataset.winDrag = '1';
    handle.style.cursor = 'grab';
    let raf = 0, cx = 0, cy = 0, tx = 0, ty = 0, chasing = false;

    const step = () => {
      const dx = tx - cx, dy = ty - cy;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
        cx = tx; cy = ty;
        el.style.left = Math.round(cx) + 'px';
        el.style.top = Math.round(cy) + 'px';
        chasing = false;
        return;
      }
      // The spring: the window accelerates toward the pointer, then
      // decelerates as the gap closes - dragging feels weighted.
      cx += dx * 0.55; cy += dy * 0.55;
      el.style.left = Math.round(cx) + 'px';
      el.style.top = Math.round(cy) + 'px';
      raf = requestAnimationFrame(step);
    };
    const chase = () => { if (!chasing) { chasing = true; raf = requestAnimationFrame(step); } };

    handle.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      // Fields keep their own gesture: typing, selecting, option picking.
      // The fixed minimize/close pair is a control, never a drag handle.
      if (e.target.closest('input, textarea, select, .db-win-controls')) return;
      const startX = e.clientX, startY = e.clientY;
      let dragging = false;
      const offX = startX - el.getBoundingClientRect().left;
      const offY = startY - el.getBoundingClientRect().top;

      const onMove = ev => {
        if (!dragging) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
          dragging = true;
          dbWinToAbsolute(el, el.dataset.winModal
            ? document.getElementById(el.dataset.winModal) : null);
          el.classList.add('db-win-lifted');
          document.body.classList.add('db-win-dragging');
          handle.style.cursor = 'grabbing';
          const r2 = el.getBoundingClientRect();
          cx = tx = r2.left; cy = ty = r2.top;
        }
        const [nx, ny] = dbWinClamp(el, ev.clientX - offX, ev.clientY - offY,
                                    opts.hud ? DB_HUD_FLOOR : 8);
        tx = nx; ty = ny;
        chase();
        ev.preventDefault();
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        handle.style.cursor = 'grab';
        document.body.classList.remove('db-win-dragging');
        if (!dragging) return;               // a click, not a drag
        el.classList.remove('db-win-lifted');
        // A real drag eats the click that follows it, so a fold-header
        // drag does not also fold.
        const blocker = ev => { ev.stopPropagation(); ev.preventDefault(); };
        document.addEventListener('click', blocker, { capture: true, once: true });
        setTimeout(() => document.removeEventListener('click', blocker, { capture: true }), 120);
        // The release: onto the invisible grid, with an ease-out glide -
        // the deceleration tail of the same motion.
        tx = dbWinSnap(tx); ty = dbWinSnap(ty);
        const fromX = cx, fromY = cy;
        const t0 = performance.now(), dur = 240;
        const ease = t => 1 - Math.pow(1 - t, 3);   // easeOutCubic
        const glide = now => {
          const k = Math.min(1, (now - t0) / dur);
          const v = ease(k);
          el.style.left = Math.round(fromX + (tx - fromX) * v) + 'px';
          el.style.top = Math.round(fromY + (ty - fromY) * v) + 'px';
          if (k < 1) requestAnimationFrame(glide);
          else {
            const [fx, fy] = dbWinClamp(el, tx, ty);
            el.style.left = Math.round(fx) + 'px';
            el.style.top = Math.round(fy) + 'px';
            // (2026.12.25-10) The saved record now carries size and
            // blur next to position, so a drag MERGES its new position
            // into the record instead of replacing it - resizing a
            // popup and then dragging it must not forget the size.
            if (opts.persist) {
              const rec = dbWinLoad(opts.persist) || {};
              rec.x = fx; rec.y = fy;
              dbWinSave(opts.persist, rec);
            }
            if (typeof opts.onDragEnd === 'function') opts.onDragEnd();
          }
        };
        requestAnimationFrame(glide);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  /* ===================================================================
   * (2026.12.25-10) THE Z-ORDER — THE ACTIVE WINDOW.
   *
   * The operator, verbatim: "and also like we should be able to open
   * multiple panels at the same time, collapse it minimize and
   * everything. so like everything is A PROFESSIONAL SETUP."
   *
   * WHY: stacked overlays with class-baked z-indexes have no ACTIVE
   * window at all - the last-opened modal covers the first forever,
   * and which restored popup lands on top is a coin flip. A press
   * anywhere in a window now raises that window above every other
   * one, so many panels can stay open at once and the active one is
   * simply the last touched. Nothing auto-closes; the raise is pure
   * layering.
   *
   * THE COUNTER starts at 500: ABOVE EVERY DESIGNED LAYER IN THE APP.
   * The first cut started it at 281 ("just above the plan runner's
   * z-[280]") - but the studio's modals carry their own class z's up
   * here too (the settings overlay is z-[330], the ask dialog
   * z-[420], the plan-open choice veil z-[410]), and dbWinRaise's
   * already-top check silently SKIPPED any window whose class z was
   * already above the counter: settings opened, stayed at its class
   * 330, and a freshly raised popup (283) was born UNDER it. A raise
   * system only works if the counter outranks every static layer, so
   * it starts at 500 and the poplayer (z-140), the plan runner (280)
   * and every modal's own z all live beneath it. It only grows by
   * raises, and past 30000 it is renumbered (500.. in current order)
   * so the integer stays sane.
   *
   * THE TOPMOST EXEMPTS: the ask dialog and the session-choice veil
   * are BLOCKING confirmations. After every raise each VISIBLE one is
   * re-lifted - and never lowered: the guard takes Math.max with the
   * counter, so a confirmation keeps its designed class z when that is
   * already higher, yet always sits above a freshly raised window
   * once the counter passes it.
   * =================================================================== */
  let DB_WIN_Z = 500;
  const DB_WIN_TOPMOST = ['ask-modal', 'sess-choice-veil', 'plan-open-veil'];

  /** Keep the blocking confirmations above the window stack. Runs
   *  after every raise and on every popup show; each VISIBLE exempt
   *  is lifted to max(its own z, ++counter), so it can never sink
   *  under a raised window and never drops below its designed z. */
  function dbWinTopmostGuard() {
    DB_WIN_TOPMOST.forEach(id => {
      const el = document.getElementById(id);
      if (!el || el.classList.contains('hidden')) return;
      try {
        if (el.getBoundingClientRect().width <= 0) return;   // not really shown
      } catch { return; }
      let now = 0;
      try { now = parseInt(getComputedStyle(el).zIndex, 10) || 0; } catch {}
      el.style.zIndex = String(Math.max(now, ++DB_WIN_Z));
    });
  }

  /** The runaway-counter cap: past 30000 the raised set is renumbered
   *  lowest-first into 500.., so the integer stays small and the
   *  stacking order is exactly preserved. Only elements this system
   *  raised take part - static chrome keeps its designed z. */
  function dbWinRenumberZ() {
    const els = [...document.querySelectorAll('[data-win-z="1"]')];
    els.sort((a, b) => (parseInt(getComputedStyle(a).zIndex, 10) || 0)
                    - (parseInt(getComputedStyle(b).zIndex, 10) || 0));
    let z = 499;
    els.forEach(el => { el.style.zIndex = String(++z); });
    DB_WIN_Z = z;
    dbWinTopmostGuard();
  }

  /** Raise one window to the top of the window stack. The target is
   *  the BACKDROP when the card has one (the backdrop is the layer
   *  that actually stacks); an already-topmost target is left alone -
   *  the cheap check that keeps a click storm from burning numbers.
   *  Every raise re-lifts the blocking confirmations afterwards. */
  function dbWinRaise(card) {
    if (!card) return;
    const modal = dbWinModalEl(card);
    const target = (modal && modal !== card) ? modal : card;
    let z = 0;
    try { z = parseInt(getComputedStyle(target).zIndex, 10) || 0; }
    catch { return; }
    if (z >= DB_WIN_Z) return;                 // already the active window
    target.dataset.winZ = '1';                 // joins the renumber set
    target.style.zIndex = String(++DB_WIN_Z);
    if (DB_WIN_Z > 30000) dbWinRenumberZ();
    dbWinTopmostGuard();
  }

  /* ------------------------------------------------------------------
   * THE COLLAPSE. One fold button injected beside the popup's close
   * button; folded, the card keeps only its header row.
   *
   * THE TWO BUGS THIS REPLACEMENT KILLS:
   *   1. THE CASCADE. Every popup created on the fly used to share one
   *      persistence key ("dyn"), so folding ONE of them wrote
   *      folded:true where every other dynamic popup would read it back
   *      - one collapse, everything collapses. Every popup now carries
   *      its own identity and its own key, and a popup with no stable
   *      identity keeps its fold in memory only (which is still one
   *      state per element, never shared).
   *   2. THE WRONG HEADER. "Find the close button, climb to its row"
   *      happily matched a Cancel button at the BOTTOM of a form or a
   *      floating X, so the "header" was the footer: folding hid the
   *      real title and every control, and what remained was a
   *      coloured empty card with no way back. Header detection is now
   *      top-zone only, verified against real geometry the moment the
   *      popup is actually visible, and a fold is never restored unless
   *      a working unfold affordance exists on that same row. */
  function dbWinFindCloseBtn(card) {
    /* Only a close button that lives in the TOP band of the card may
     * drive header detection - a Cancel in a form footer is content,
     * not chrome. Geometry is checked at resolve time (see below), so
     * here we only collect candidates in DOM order.
     *
     * The fixed control cluster's own close is excluded: it is the ONE
     * close affordance the window system adds, never a candidate for
     * "find the popup's native X". */
    const icons = [...card.querySelectorAll('span.material-symbols-outlined')]
      .filter(s => ['close', 'cancel'].includes(s.textContent.trim()));
    return icons.map(s => s.closest('button'))
      .filter(b => b && !b.closest('.db-win-controls'));
  }

  /** The popup's own X, preferring one in the top two rows. Used only to
   *  drive the original close handler - the visible button is ours. */
  function dbWinPickClose(card) {
    const kids = [...card.children];
    const btns = dbWinFindCloseBtn(card);
    for (const btn of btns) {
      let cur = btn;
      while (cur.parentElement && cur.parentElement !== card) cur = cur.parentElement;
      const idx = kids.indexOf(cur);
      if (idx >= 0 && idx <= 2 && !dbWinIsStrip(cur)) return btn;
    }
    return btns[0] || null;
  }

  /** Rough "is this child a decorative strip" test that works even while
   *  the card is hidden (offsetHeight is 0 for everything then). */
  function dbWinIsStrip(el) {
    if (!el) return true;
    const cls = String(el.className || '');
    if (cls.includes('h-[1px]') || cls.includes('h-px')) return true;
    if (el.tagName === 'STYLE' || el.tagName === 'SCRIPT') return true;
    return false;
  }

  /** The row to grab. Static structure first (works while hidden), then
   *  real geometry (see dbWinVerifyHandle) the moment the popup shows. */
  /** A ROW, not a rail: wide and shallow. The plan runner's card is a
   *  [left rail | page] layout - its first child is a 224px-wide vertical
   *  COLUMN, which the old "first non-strip child" guess happily took as
   *  the header. A real header row is at least twice as wide as it is
   *  tall and spans at least half the card. */
  function dbWinIsHeaderRow(el, card) {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    if (r.height < 12 || r.height > 140) return false;
    if (r.width < (card.getBoundingClientRect().width || 1) * 0.5) return false;
    return r.width >= r.height * 2;
  }

  function dbWinFindHeader(card) {
    const kids = [...card.children];
    // A close button in the top two children wins: the title row of a
    // modal is always the first or second thing drawn (after at most a
    // gradient strip). A close button deeper than that is body content.
    for (const btn of dbWinFindCloseBtn(card)) {
      let cur = btn;
      while (cur.parentElement && cur.parentElement !== card) cur = cur.parentElement;
      const idx = kids.indexOf(cur);
      if (idx >= 0 && idx <= 2 && !dbWinIsStrip(cur)) return cur;
    }
    // First non-strip child that looks like a header (a row of controls).
    for (const el of kids) {
      if (dbWinIsStrip(el)) continue;
      return el;   // first real child - the classic title row
    }
    return card.firstElementChild;
  }

  /** Real-geometry sanity check, run when the popup is VISIBLE: the
   *  handle must be a visible HORIZONTAL row in the top zone of the card.
   *  If the static guess was wrong (a vertical rail like the plan
   *  runner's, a hidden-at-boot card, a floating X), the header is
   *  re-resolved on the spot - children first, then one level deeper,
   *  because rail layouts keep the real title row inside the second
   *  child. A drag handle can never again be a footer or a rail. */
  function dbWinVerifyHandle(card, handle) {
    const r = card.getBoundingClientRect();
    if (r.height < 40) return handle;                    // nothing to verify yet
    const top = r.top, zone = Math.max(120, r.height * 0.4);
    const inZone = el => {
      const b = el.getBoundingClientRect();
      return b.height >= 12 && b.top - top <= zone;
    };
    if (handle && inZone(handle) && dbWinIsHeaderRow(handle, card)) return handle;
    const kids = [...card.children].filter(el => !dbWinIsStrip(el));
    for (const el of kids) {
      if (dbWinIsHeaderRow(el, card) && inZone(el)) return el;
    }
    // One level deeper: the plan runner keeps its page header inside the
    // second child, next to the rail.
    for (const el of kids) {
      for (const g of el.children || []) {
        if (g instanceof HTMLElement && dbWinIsHeaderRow(g, card) && inZone(g)) return g;
      }
    }
    for (const el of kids) {
      if (inZone(el)) return el;
    }
    return kids[0] || handle;
  }

  /* Per-popup persistence key. An id (backdrop or card) is the identity;
   * otherwise a hash of the title text; otherwise NO persistence at all
   * - the fold lives in memory, one state per element, never shared. */
  function dbWinIdentity(card) {
    if (card.id) return card.id;
    const title = card.querySelector('h1, h2, h3, .font-bold, .font-mono');
    const t = (title ? title.textContent : (card.textContent || '')).trim()
      .replace(/\s+/g, ' ').slice(0, 48).toLowerCase();
    if (!t) return '';
    let h = 0;
    for (let i = 0; i < t.length; i++) { h = (h * 31 + t.charCodeAt(i)) | 0; }
    return 't' + (h >>> 0).toString(36);
  }

  /* Fold is now only a legacy-recovery state: minimize docks the window
   * into the tab bar instead of leaving a floating header over a dark
   * backdrop. applyFold survives so an old remembered fold can be undone
   * safely, and it always keeps the fixed control cluster visible. */
  function applyFold(card, handle, folded, persist) {
    [...card.children].forEach(el => {
      if (el === handle || el.classList.contains('db-win-controls')) return;
      if (folded) {
        el.dataset.winHiddenByFold = el.style.display || '';
        el.style.display = 'none';
      } else if (el.dataset.winHiddenByFold !== undefined) {
        el.style.display = el.dataset.winHiddenByFold;
        delete el.dataset.winHiddenByFold;
      }
    });
    card.classList.toggle('db-win-folded', folded);
    card.style.overflow = folded ? 'hidden' : '';
    card.dataset.winFolded = folded ? '1' : '0';
    // The fixed cluster lives in the card, not the header: update it
    // wherever it is, so there is never a stale second control.
    const icon = card.querySelector('.db-win-controls .db-win-min span');
    if (icon) icon.textContent = folded ? 'unfold_more' : 'remove';
    const b = card.querySelector('.db-win-controls .db-win-min');
    if (b) b.title = folded ? 'Restore this popup' : 'Minimize to the tab bar';
  }

  /* ------------------------------------------------------------------
   * THE FIXED CONTROL PAIR.
   * Every popup gets exactly ONE minimize and ONE close, in the same
   * place: a cluster PINNED to the card's top-right corner. The pair is
   * a single DOM node parented to the CARD itself - never to a header
   * row - so it cannot land in a footer, a left rail (the plan runner
   * put it at the bottom-left once), or anywhere else a guessed "header"
   * pointed. One placement rule, every popup, the same corner.
   *
   * The popup's own X (if it has one) is hidden and driven from our fixed
   * close, so close keeps the popup's real handler instead of bypassing
   * it. Popups without an X fall back to their CANCEL/CLOSE button, then
   * to simply hiding the backdrop.
   * ------------------------------------------------------------------ */
  /** The backdrop that owns this card: explicit id first, then the nearest
   *  fixed inset-0 ancestor, so a runtime popup with no id still docks and
   *  closes as one unit. */
  function dbWinModalEl(card) {
    const id = card.dataset.winModal;
    const byId = id ? document.getElementById(id) : null;
    return byId || card.closest('.fixed.inset-0') || null;
  }

  function dbWinCloseCard(card) {
    const native = dbWinPickClose(card);
    if (native) { native.click(); return; }
    const cancel = [...card.querySelectorAll('button')].find(b =>
      !b.closest('.db-win-controls')
      && /^(cancel|close|dismiss|back|done|no)$/i.test(b.textContent.trim()));
    if (cancel) { cancel.click(); return; }
    const modal = dbWinModalEl(card);
    if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
    else { card.classList.add('hidden'); }
  }

  function dbWinEnsureControls(card, handle, opts) {
    if (!card) return null;
    let bar = card.querySelector(':scope > .db-win-controls');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'db-win-controls';
      bar.innerHTML =
        '<button type="button" class="db-win-ctrl db-win-blur tactile-btn" title="Backdrop dim + blur: ON — click to hide the darkening behind this panel">'
        + '<span class="material-symbols-outlined">blur_on</span></button>'
        + '<button type="button" class="db-win-ctrl db-win-min tactile-btn" title="Minimize to the tab bar">'
        + '<span class="material-symbols-outlined">remove</span></button>'
        + '<button type="button" class="db-win-ctrl db-win-close tactile-btn" title="Close this popup">'
        + '<span class="material-symbols-outlined">close</span></button>';
      // (2026.12.25-10) THE BLUR TOGGLE, before the minimize: it hides
      // and restores this popup's own darkening. Kept display:none
      // whenever no dim layer exists (dbWinUpdateBlurButton) - never
      // a dead button.
      bar.querySelector('.db-win-blur').addEventListener('click', e => {
        e.stopPropagation();
        dbWinBlurToggle(card);
      });
      bar.querySelector('.db-win-min').addEventListener('click', e => {
        e.stopPropagation();
        dbTabMinimize(card);
      });
      bar.querySelector('.db-win-close').addEventListener('click', e => {
        e.stopPropagation();
        dbWinCloseCard(card);
      });
    }
    // ONE placement rule: pinned inside the CARD, at its top-right corner.
    // The card is the only stable rectangle a popup has - header rows get
    // rebuilt, can be footers, and can even be vertical rails (the plan
    // runner's left rail put the old pair at the bottom-left of the
    // popup). The pair never joins a row's flex layout again: it is
    // absolutely positioned chrome over whatever sits beneath it.
    const pos = getComputedStyle(card).position;
    if (pos === 'static' || !pos) card.style.position = 'relative';
    if (bar.parentElement !== card) card.appendChild(bar);
    // Retire the popup's own X visually; our fixed close drives it.
    const native = dbWinPickClose(card);
    if (native && !bar.contains(native)) native.classList.add('db-win-native-close');
    card.dataset.winControls = '1';
    // (2026.12.15-2) THE CORNER IS RESERVED, NOT JUST OCCUPIED. The pair
    // is chrome over the card - but chrome that SITS ON content is the
    // overlap bug the operator keeps reporting. Every header-like row in
    // the cluster's band now clears the same width, so nothing renders
    // and nothing is clickable under the buttons. The SOON variant
    // re-measures after the modal-in motion settles (geometry measured
    // mid-animation is the wrong geometry).
    dbWinReserveCorner(card);
    clearTimeout(card._dbWinReserveT);
    card._dbWinReserveT = setTimeout(() => dbWinReserveCorner(card), 240);
    // (2026.12.25-10) The cluster's fellow chrome re-seats here too:
    // the blur button's truth (hidden when this popup has no dim
    // layer) and the resize handles, when a rebuild wiped them - the
    // same self-healing the pair itself already gets on this path.
    dbWinUpdateBlurButton(card);
    dbWinEnsureResize(card);
    return bar;
  }

  /* ------------------------------------------------------------------
   * (2026.12.15-2) THE CORNER RESERVATION.
   * "the minimize and the close button is in a lot of the ui still
   *  overlapping the other stuff" - the fixed pair is pinned at the
   * card's top-right, and headers that do not know about it render
   * their right-side content straight under the buttons. This measures
   * the REAL cluster rectangle against the card's top rows (when the
   * popup is visible) and clears a matching band on every header-like
   * row that reaches into the corner. Idempotent: re-runs clear their
   * own marks first. Rows too tall to be headers are left alone - the
   * pair is 34px tall and only ever claims the top band.
   * ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------
   * (2026.12.25-10) RAISE ON SHOW. Clicking a window brings it to
   * front (dbWinRaise, below) - but a popup that OPENS while another
   * raised window is above it used to appear UNDERNEATH: nobody
   * clicked it yet, so nobody raised it. Every show (hidden -> flex)
   * now raises the card once, through the same stack the clicks use,
   * so "multiple panels at the same time" reads like a professional
   * workspace: the panel you just opened is the active one.
   * ------------------------------------------------------------------ */
  function dbWinRaiseOnShow(modal, card) {
    if (!modal || !card) return;
    const visible = !modal.classList.contains('hidden');
    if (visible && modal._dbWinWasHidden) {
      try { dbWinRaise(card); } catch {}
    }
    modal._dbWinWasHidden = !visible;
  }

  function dbWinReserveCorner(card) {
    if (!card) return;
    const bar = card.querySelector(':scope > .db-win-controls');
    if (!bar) return;
    const br = bar.getBoundingClientRect();
    if (!br.width || !br.height) return;            // hidden - nothing to reserve
    (card._dbWinPadded || []).forEach(el => el.classList.remove('db-win-clear'));
    card._dbWinPadded = [];
    const cr = card.getBoundingClientRect();
    if (!cr.width) return;
    [...card.children].forEach(el => {
      if (el === bar || typeof el.getBoundingClientRect !== 'function') return;
      // (2026.12.25-10) The resize handle container is chrome, not a
      // row - it spans the whole card, so the row test would happily
      // tag it and a short card's padding would creep in.
      if (el.classList.contains('db-win-rz')) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      if (r.height < 8) return;                      // a gradient strip, not a row
      if (r.top - cr.top > 96) return;               // starts below the band
      if (r.bottom - r.top > 130) return;            // a body, not a header row
      if (r.right < br.left - 12) return;            // never reaches the corner
      el.classList.add('db-win-clear');
      card._dbWinPadded.push(el);
    });
  }

  /** The settled re-run: a popup's SHOW is a class flip followed by the
   *  180ms modalIn animation, and geometry measured mid-flight is the
   *  wrong geometry (the animate modal's button group ended up under the
   *  pair because the reservation ran on a transformed card). Every
   *  show re-measures now, after the motion has settled. */
  function dbWinReserveCornerSoon(card) {
    if (!card) return;
    dbWinReserveCorner(card);
    clearTimeout(card._dbWinReserveT);
    card._dbWinReserveT = setTimeout(() => dbWinReserveCorner(card), 240);
  }

  /* ===================================================================
   * (2026.12.25-10) THE RESIZE — EDGE + CORNER HANDLES ON EVERY POPUP.
   *
   * The operator, verbatim: "MAKE SURE EVERY POPUP, WE'RE ABLE TO
   * RESIZE THE HEIGHT AND WIDTH OF THAT UI POPUP, so like the
   * automation popup for example, we should be able to adjust the
   * height and the weight of it."
   *
   * THE MAX-W DANCE, and why it exists: the big cards ship utility
   * caps - the plan runner's card is "w-full max-w-5xl h-[86vh]", so
   * an inline width is silently CLAMPED by the class max-width and
   * the first pull of the east handle would look dead past 1024px.
   * On the FIRST resize the computed caps are read; when one would
   * clamp the growth, an inline 'none' (written with priority, so
   * sheet-level !important caps like .ask-wide cannot win either)
   * takes over, and the PREVIOUS inline values plus the computed
   * caps that forced the override are recorded on the card
   * (dataset.winSizeRestore). The class caps are the DEFAULT DESIGN;
   * the inline 'none' is the OPERATOR'S OVERRIDE; the record is what
   * lets a double-click (and the RESET ALL escape hatch) put the
   * design back honestly instead of guessing.
   * =================================================================== */

  /** Resolve a size cap to pixels for the "would it clamp the growth?"
   *  test. Chromium's getComputedStyle hands back plain px, but that is
   *  not portable: the computed max-height can surface as the raw CSS
   *  this very file writes - 'min(92vh, 876px)', which Firefox keeps in
   *  its specified form - and a parseFloat on that is NaN, silently
   *  skipping the override and leaving the first pull of the south
   *  handle capped at 92vh forever. A min() is capped by its smallest
   *  resolvable argument, so every length inside the value is resolved
   *  against the current viewport and the smallest one wins; a bare
   *  number reads as px (percentages cannot be resolved from the card
   *  alone, and treating them small only ever LIFTS a cap - the override
   *  this file records and can undo, never adds one). 'none' and empty
   *  answer NaN: no cap, no override, no pointless record. */
  function dbWinCapPx(val) {
    const s = String(val || '').trim();
    if (!s || s === 'none') return NaN;
    if (/^-?\d+(\.\d+)?px?$/.test(s)) return parseFloat(s);
    const px = [];
    const re = /(-?\d+(?:\.\d+)?)(px|vh|vw|rem|em)?/g;
    let m;
    while ((m = re.exec(s))) {
      const n = parseFloat(m[1]);
      const u = m[2] || 'px';
      if (u === 'px') px.push(n);
      else if (u === 'vh') px.push(n * window.innerHeight / 100);
      else if (u === 'vw') px.push(n * window.innerWidth / 100);
      else if (u === 'rem') px.push(n * 16);
      // em is left out on purpose: resolving it needs the element's own
      // font box, and a wrong em would guess a cap that is not there.
    }
    return px.length ? Math.min(...px) : NaN;
  }

  /** Lift the class-driven size caps once, recording what they were:
   *  the resize can then actually grow the card, and a reset can
   *  actually put the design back. Idempotent - the second call is a
   *  no-op, so restores and gestures can both run it freely. */
  function dbWinUncapSize(card) {
    if (card.dataset.winSizeRestore) return;
    // The computed style object is LIVE - it re-reads after every write,
    // so the caps are snapshotted as strings BEFORE any override lands,
    // or the record would log the override instead of the design.
    const cs = getComputedStyle(card);
    const capWs = cs.maxWidth, capHs = cs.maxHeight;
    const restore = {
      maxWidth: card.style.maxWidth || '',
      maxHeight: card.style.maxHeight || '',
      width: card.style.width || '',
      height: card.style.height || '',
      capped: {},   // the computed class caps that forced the override
    };
    const vpW = window.innerWidth - 16, vpH = window.innerHeight - 16;
    let touched = false;
    const capW = dbWinCapPx(capWs);
    if (!Number.isNaN(capW) && capW < vpW) {
      card.style.setProperty('max-width', 'none', 'important');
      restore.capped.maxWidth = capWs;
      touched = true;
    }
    const capH = dbWinCapPx(capHs);
    if (!Number.isNaN(capH) && capH < vpH) {
      card.style.setProperty('max-height', 'none', 'important');
      restore.capped.maxHeight = capHs;
      touched = true;
    }
    if (touched) card.dataset.winSizeRestore = JSON.stringify(restore);
  }

  /** Apply a remembered size: lift the caps, clamp against the
   *  per-window floors and the viewport, snap onto the same invisible
   *  grid the drag uses, and write it inline. The floor never GROWS a
   *  card - a remembered size below the configured floor (saved from
   *  a card designed that small) restores exactly as it was. */
  function dbWinApplySize(card, w, h) {
    if (typeof w !== 'number' || typeof h !== 'number') return;
    dbWinUncapSize(card);
    const cfgW = parseInt(card.dataset.winRzMinW, 10) || 340;
    const cfgH = parseInt(card.dataset.winRzMinH, 10) || 240;
    const minW = Math.min(cfgW, w);
    const minH = Math.min(cfgH, h);
    const maxW = Math.max(minW, window.innerWidth - 16);
    const maxH = Math.max(minH, window.innerHeight - 16);
    card.style.width = Math.round(Math.max(minW, Math.min(maxW, dbWinSnap(w)))) + 'px';
    card.style.height = Math.round(Math.max(minH, Math.min(maxH, dbWinSnap(h)))) + 'px';
  }

  /** The per-window escape hatch: a double-click on any handle drops
   *  every inline size override, restores the recorded caps, forgets
   *  the size in the saved record, and the card springs back to the
   *  size its classes designed for it. */
  function dbWinResetSize(card) {
    if (!card) return;
    let rec = null;
    if (card.dataset.winSizeRestore) {
      try { rec = JSON.parse(card.dataset.winSizeRestore); } catch { rec = null; }
      delete card.dataset.winSizeRestore;
    }
    card.style.width = '';
    card.style.height = '';
    card.style.maxWidth = (rec && rec.maxWidth) || '';
    card.style.maxHeight = (rec && rec.maxHeight) || '';
    const persist = card.dataset.winPersist;
    if (persist) {
      const saved = dbWinLoad(persist) || {};
      delete saved.w;
      delete saved.h;
      dbWinSave(persist, saved);
    }
    dbWinReserveCornerSoon(card);   // the card's geometry just changed
  }

  /** ONE resize gesture on one handle. Pointer capture keeps the
   *  events on the handle; the move writes the raw size inline
   *  (floored per window, and ceilinged to the viewport minus 16 -
   *  narrowed by the card's own live LEFT/TOP, so a card parked at an
   *  edge grows exactly TO the edge, never under the screen); the
   *  release snaps onto the invisible grid and persists the WHOLE
   *  record, so the size never clobbers remembered position or blur.
   *  The floor never grows the card on grab: a popup designed smaller
   *  than the configured minimum keeps its own size as the floor. */
  function dbWinWireResizeZone(card, zone, dirX, dirY) {
    if (!card || !zone || zone.dataset.winRzZone === '1') return;
    zone.dataset.winRzZone = '1';
    zone.title = 'Drag to resize — it snaps to the invisible grid; double-click returns this popup to its designed size';
    zone.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      // Folded or hidden: the handles are chrome for a live card only.
      if (card.dataset.winFolded === '1') return;
      if (card.classList.contains('hidden')) return;
      // NOTE: NO preventDefault here - preventDefault on pointerdown
      // suppresses the compatibility mouse events, and the double-click
      // reset lives on the click family. Text selection is covered by
      // the .db-win-rz-active user-select rule instead.
      e.stopPropagation();
      // Anchor first: a centered flex card re-centers as it grows, so
      // the far edge would lag the pointer by half the growth. The
      // same absolute conversion a drag does pins the near edges, and
      // the edges then track the pointer 1:1. The CURRENT size is
      // captured BEFORE the conversion and written inline right after:
      // a class-driven w-full/h-full card would otherwise blow up to
      // the whole viewport the moment the absolute conversion (and
      // the uncap below) frees it from the flex centre and the caps.
      if (card.dataset.winAbsolute !== '1') {
        const pre = card.getBoundingClientRect();
        dbWinToAbsolute(card, dbWinModalEl(card));
        card.style.width = Math.round(pre.width) + 'px';
        card.style.height = Math.round(pre.height) + 'px';
      }
      // Then lift the class-driven caps (max-w-5xl and friends)
      // BEFORE the first measurement, or the first pull of an east
      // handle past the cap looks dead.
      dbWinUncapSize(card);
      const r0 = card.getBoundingClientRect();
      const startW = r0.width, startH = r0.height;
      const cfgW = parseInt(card.dataset.winRzMinW, 10) || 340;
      const cfgH = parseInt(card.dataset.winRzMinH, 10) || 240;
      const minW = Math.min(cfgW, Math.round(startW));
      const minH = Math.min(cfgH, Math.round(startH));
      const px = e.clientX, py = e.clientY;
      card.classList.add('db-win-rz-active');
      try { zone.setPointerCapture(e.pointerId); } catch {}
      const onMove = ev => {
        const vw = window.innerWidth, vh = window.innerHeight;
        const rr = card.getBoundingClientRect();
        const maxW = Math.max(minW, Math.min(vw - 16,
          vw - 16 - Math.max(0, Math.round(rr.left))));
        const maxH = Math.max(minH, Math.min(vh - 16,
          vh - 16 - Math.max(0, Math.round(rr.top))));
        if (dirX) {
          const w = Math.max(minW, Math.min(maxW, startW + (ev.clientX - px)));
          card.style.width = Math.round(w) + 'px';
        }
        if (dirY) {
          const h = Math.max(minH, Math.min(maxH, startH + (ev.clientY - py)));
          card.style.height = Math.round(h) + 'px';
        }
        ev.preventDefault();
      };
      const onUp = () => {
        zone.removeEventListener('pointermove', onMove);
        zone.removeEventListener('pointerup', onUp);
        zone.removeEventListener('pointercancel', onUp);
        card.classList.remove('db-win-rz-active');
        const rr = card.getBoundingClientRect();
        // The release: onto the invisible grid, like every other
        // window motion; then the WHOLE record persists (position and
        // blur merge in - the size never clobbers them).
        let fw = Math.round(rr.width), fh = Math.round(rr.height);
        if (dirX) {
          fw = Math.round(Math.max(minW,
            Math.min(window.innerWidth - 16, dbWinSnap(rr.width))));
          card.style.width = fw + 'px';
        }
        if (dirY) {
          fh = Math.round(Math.max(minH,
            Math.min(window.innerHeight - 16, dbWinSnap(rr.height))));
          card.style.height = fh + 'px';
        }
        const persist = card.dataset.winPersist;
        if (persist) {
          const rec = dbWinLoad(persist) || {};
          rec.w = fw; rec.h = fh;
          dbWinSave(persist, rec);
        }
      };
      zone.addEventListener('pointermove', onMove);
      zone.addEventListener('pointerup', onUp);
      zone.addEventListener('pointercancel', onUp);
    });
    // The per-window escape hatch: a double-click on any handle drops
    // the operator's overrides and the card springs back to its
    // designed size.
    zone.addEventListener('dblclick', e => {
      e.preventDefault();
      e.stopPropagation();
      dbWinResetSize(card);
    });
  }

  /** Turn ONE popup card resizable: the floors (minW/minH) are
   *  recorded on the card for every later gesture and restore to
   *  read, then the handle container is built. Linear transport
   *  strips never resize - a 1px divider has no size of its own to
   *  adjust. */
  function dbWinMakeResizable(card, opts = {}) {
    if (!card || card.dataset.winRz === '1') return;
    if (opts.noResize || dbWinIsStrip(card)) return;
    card.dataset.winRz = '1';
    card.dataset.winRzMinW = String(opts.minW || 340);
    card.dataset.winRzMinH = String(opts.minH || 240);
    dbWinBuildResizeBox(card);
  }

  /** (Re)build the handle container: ONE chrome node on the card
   *  holding the three hit zones. Pure append - the card's own
   *  children are never touched, so the flex + overflow layout keeps
   *  scrolling at whatever size the operator picks. */
  function dbWinBuildResizeBox(card) {
    if (!card || card.querySelector(':scope > .db-win-rz')) return null;
    const box = document.createElement('div');
    box.className = 'db-win-rz';
    box.innerHTML = '<div class="db-win-rz-e"></div>'
      + '<div class="db-win-rz-s"></div>'
      + '<div class="db-win-rz-se"></div>';
    card.appendChild(box);
    dbWinWireResizeZone(card, box.children[0], true, false);
    dbWinWireResizeZone(card, box.children[1], false, true);
    dbWinWireResizeZone(card, box.children[2], true, true);
    return box;
  }

  /** The self-healing half, the same contract the fixed pair has: a
   *  render function that rebuilds a card's innards takes the handles
   *  with it, so any path that re-seats the controls rebuilds the
   *  handles too - but only where resize was ever enabled. */
  function dbWinEnsureResize(card) {
    if (!card || card.dataset.winRz !== '1') return;
    if (card.querySelector(':scope > .db-win-rz')) return;
    dbWinBuildResizeBox(card);
  }

  /* ===================================================================
   * (2026.12.25-10) THE BLUR TOGGLE — THE BACKDROP, PER POPUP.
   *
   * The operator, verbatim: "and then i like be able to toggle the
   * blur so that we can turn the blur background on and off."
   *
   * Every popup's fixed control cluster grows a THIRD button, before
   * the minimize: it hides and restores THIS popup's own darkening
   * + blur veil, and the choice is remembered per window. The dim
   * layer keeps every pointer event (close-on-outside behaves
   * exactly as before) - only the VISUAL hides, via the
   * .db-win-novisual class in studio.css. Popups with no dim layer
   * at all hide the button outright: never a dead button.
   * =================================================================== */

  /** The dim layer behind a popup: the backdrop that darkens and
   *  blurs the studio while a modal sits on it. Two shapes exist -
   *  the backdrop that IS the dim (bg-black + backdrop-blur on the
   *  fixed inset-0 element itself, like the ask dialog), and the
   *  backdrop that carries a separate veil child (the plan runner's
   *  .absolute.inset-0.bg-black/70 veil). The card and anything
   *  inside it are content, never the veil. Null when this popup has
   *  no darkening at all. */
  function dbWinDimLayer(card) {
    if (!card) return null;
    const modal = dbWinModalEl(card);
    if (!modal) return null;
    if (modal !== card && /bg-black|backdrop-blur/.test(String(modal.className || ''))) {
      return modal;
    }
    for (const el of modal.children) {
      if (!(el instanceof HTMLElement)) continue;
      if (card === el || card.contains(el)) continue;   // content, not the veil
      if (/bg-black\/|backdrop-blur/.test(String(el.className || ''))) return el;
    }
    return null;
  }

  /** Paint one blur state onto the dim layer and the button: 'off'
   *  adds .db-win-novisual (the veil keeps catching clicks - the CSS
   *  only hides the visual), anything else - 'on', the default, an
   *  old record with no blur key - shows the darkening again. */
  function dbWinApplyBlur(card, state) {
    const dim = dbWinDimLayer(card);
    if (!dim) return;
    const off = state === 'off';
    dim.classList.toggle('db-win-novisual', off);
    const btn = card.querySelector(':scope > .db-win-controls .db-win-blur');
    if (btn) {
      const icon = btn.querySelector('.material-symbols-outlined');
      if (icon) icon.textContent = off ? 'blur_off' : 'blur_on';
      btn.title = off
        ? 'Backdrop dim + blur: OFF — click to bring the darkening back'
        : 'Backdrop dim + blur: ON — click to hide the darkening behind this panel';
    }
  }

  /** The button's truth, re-read from the record and the live DOM:
   *  hidden outright when no dim layer exists, otherwise icon, title
   *  and veil class synced to what was remembered. Idempotent, so
   *  windowize, every show and every rebuild can all call it. */
  function dbWinUpdateBlurButton(card) {
    if (!card) return;
    const btn = card.querySelector(':scope > .db-win-controls .db-win-blur');
    if (!btn) return;
    if (!dbWinDimLayer(card)) {
      btn.style.display = 'none';   // no veil here - never a dead button
      return;
    }
    btn.style.display = '';
    const saved = card.dataset.winPersist ? dbWinLoad(card.dataset.winPersist) : null;
    dbWinApplyBlur(card, saved && saved.blur === 'off' ? 'off' : 'on');
  }

  /** The click: flip the veil, remember the choice. The record is
   *  MERGED - remembered position and size ride along untouched. */
  function dbWinBlurToggle(card) {
    const dim = dbWinDimLayer(card);
    if (!dim) return;
    const off = !dim.classList.contains('db-win-novisual');
    dbWinApplyBlur(card, off ? 'off' : 'on');
    const persist = card.dataset.winPersist;
    if (persist) {
      const rec = dbWinLoad(persist) || {};
      rec.blur = off ? 'off' : 'on';
      dbWinSave(persist, rec);
    }
  }

  /** Make ONE popup card a window. opts: { modal, persist, header, noCollapse } */
  function dbWindowizeCard(card, opts = {}) {
    if (!card || card.dataset.winWired === '1') return;
    card.dataset.winWired = '1';
    if (opts.modal) card.dataset.winModal = opts.modal;
    // (2026.12.25-10) Z-ORDER, wired once, CAPTURE so it beats every
    // other press handler in the card: the first press anywhere in a
    // window raises it. This is what makes "multiple panels at the
    // same time" workable - clicking a window makes it the active
    // one without closing anything else.
    card.addEventListener('pointerdown', () => dbWinRaise(card), true);
    // IDENTITY FIRST. The old code fell back to the shared key "dyn" for
    // every popup built on the fly, which is exactly how one fold came to
    // collapse every dynamic popup. Identity is: explicit key > backdrop id
    // > card id > title hash > none. "None" persists nothing - the fold
    // state stays in memory, one independent state per element.
    const identity = opts.persist || opts.modal || card.id || dbWinIdentity(card);
    const persist = identity || '';
    card.dataset.winPersist = persist;
    // The drag handle is a ROW, never the small close button itself: with
    // an explicit header selector, climb from it to the outermost row
    // under the card (the close button's header), so the whole title bar
    // is the grab area. The guess made here (while the card may still be
    // hidden) is re-verified against real geometry on every show.
    let handle = null;
    if (opts.header) {
      const el = card.querySelector(opts.header);
      if (el) {
        handle = el;
        while (handle.parentElement && handle.parentElement !== card) {
          handle = handle.parentElement;
        }
      }
    } else {
      handle = dbWinFindHeader(card);
    }

    // THE FIXED CONTROL PAIR. Exactly one minimize + one close, always in
    // the same place. The cluster is MOVED when the header is re-resolved,
    // never rebuilt, so the old double-minimize bug cannot come back.
    const placeControls = () => {
      if (opts.noCollapse) return;
      dbWinEnsureControls(card, handle, opts);
    };

    // A card rebuilt by an older build may still carry an injected fold
    // button. It is not part of the new contract; drop it before wiring.
    card.querySelectorAll('.db-win-fold').forEach(b => b.remove());

    // TAB RECORD. Every popup is a tab: the store remembers whether it is
    // open and whether it is minimized into the tab bar. Position is still
    // remembered per-window in DB_WIN_STORE + persist.
    dbTabRegister(card, persist, opts.modal || '');

    if (handle) dbWinDrag(card, handle, { persist });
    placeControls();   // the fixed pair exists from the first paint

    // (2026.12.25-10) RESIZE, wired once, right beside the pair: every
    // popup grows edge + corner handles. The two big surfaces (the
    // plan runner - "the automation popup" - and the plan-steps
    // modal) get bigger floors: a 340px-wide automation panel is a
    // keyhole. The blur button picks its truth up now too (hidden
    // when this popup has no dim layer at all).
    const bigSurface = persist === 'plan-runner' || persist === 'plan-steps-modal';
    dbWinMakeResizable(card, bigSurface ? { minW: 560, minH: 400 } : {});
    dbWinUpdateBlurButton(card);

    // Restore a remembered position the moment the window shows.
    const savedPos = persist ? dbWinLoad(persist) : null;
    const applySaved = () => {
      // (2026.12.25-10) RAISE ON SHOW rides the same observer: every
      // callback tracks the modal's visibility, so the hidden -> flex
      // flip raises this window exactly once.
      dbWinRaiseOnShow(opts.modal ? document.getElementById(opts.modal) : null, card);
      const hidden = card.classList.contains('hidden')
        || (opts.modal && document.getElementById(opts.modal)?.classList.contains('hidden'));
      if (hidden) return;
      // Geometry is real now: re-verify the header guess once per show.
      if (handle) {
        const v = dbWinVerifyHandle(card, handle);
        if (v && v !== handle) {
          handle = v;
          dbWinDrag(card, handle, { persist });
          placeControls();   // move the one cluster onto the real header
        }
      }
      // (2026.12.25-10) THE RECORD IS RE-READ ON EVERY SHOW. It now
      // carries size and blur next to position, and the operator may
      // have resized or un-blurred this window since this closure was
      // built - the stale windowize-time copy would replay the old
      // state and undo their own changes on every minimize/restore.
      const saved = (persist && dbWinLoad(persist)) || savedPos;
      if (saved && typeof saved.x === 'number') {
        dbWinToAbsolute(card, opts.modal ? document.getElementById(opts.modal) : null);
        // Size lands AFTER the absolute conversion (whose inline
        // maxHeight is one of the caps the uncap dance lifts) and
        // BEFORE the clamp, which reads the rectangle to keep the
        // card on screen.
        if (typeof saved.w === 'number' && typeof saved.h === 'number') {
          dbWinApplySize(card, saved.w, saved.h);
        }
        const [x, y] = dbWinClamp(card, saved.x, saved.y);
        card.style.left = Math.round(x) + 'px';
        card.style.top = Math.round(y) + 'px';
      } else if (saved && typeof saved.w === 'number' && typeof saved.h === 'number') {
        // Resized, never dragged: the size is remembered on its own.
        dbWinApplySize(card, saved.w, saved.h);
      }
      // (2026.12.25-10) The blur preference rides with every show.
      dbWinUpdateBlurButton(card);
      // A popup is never re-folded on show. Minimize docks it into the tab
      // bar; only the tab bar (or a deliberate unfold) brings it back.
      if (card.dataset.winFolded === '1' && handle) applyFold(card, handle, false, null);
    };
    if (opts.modal) {
      const m = document.getElementById(opts.modal);
      if (m) {
        const mo = new MutationObserver(applySaved);
        mo.observe(m, { attributes: true, attributeFilter: ['class'] });
      }
    } else if (savedPos && typeof savedPos.x === 'number') {
      dbWinToAbsolute(card, null);
      if (typeof savedPos.w === 'number' && typeof savedPos.h === 'number') {
        dbWinApplySize(card, savedPos.w, savedPos.h);
      }
      const [x, y] = dbWinClamp(card, savedPos.x, savedPos.y);
      card.style.left = Math.round(x) + 'px';
      card.style.top = Math.round(y) + 'px';
    } else if (savedPos && typeof savedPos.w === 'number' && typeof savedPos.h === 'number') {
      dbWinApplySize(card, savedPos.w, savedPos.h);
    }
    dbTabWatch(card, opts.modal || '');
    // (2026.12.25-10) THE SAME-TASK SHOW. A popup built AND shown in one
    // synchronous block (the plan runner's DOM is appended and unhidden
    // before this file's body observer even runs) never fires the class
    // observer above - the flip happened before it existed, so the first
    // show after a reload silently skipped the remembered size, blur and
    // position. One deferred pass catches that show; it early-returns
    // while hidden, so a static popup pays one no-op timer at boot and
    // nothing else changes.
    setTimeout(applySaved, 0);
  }

  /* THE ESCAPE HATCH. One call forgets every saved window position and
   * fold state and unfolds everything on screen - the guarantee that no
   * combination of remembered states can ever leave the operator unable
   * to see their UI. Wired to a button in the settings modal, and
   * callable as window.dbWinResetAll() from the console. */
  function dbWinResetAll() {
    let n = 0;
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(DB_WIN_STORE)) keys.push(k);
      }
      keys.forEach(k => { localStorage.removeItem(k); n++; });
    } catch {}
    try { localStorage.removeItem(DB_TABS_STORE); } catch {}
    dbTabs = {};
    document.querySelectorAll('[data-win-folded="1"]').forEach(card => {
      const handle = dbWinFindHeader(card);
      if (handle) applyFold(card, handle, false, null);
    });
    // (2026.12.25-10) The remembered SIZE goes with the position: the
    // keys above are gone, so the cards drop the operator's inline
    // size overrides too - the recorded caps (dataset.winSizeRestore)
    // are restored honestly, and widths/heights go back to whatever
    // the card's classes design. Runs BEFORE the absolute pass below
    // so that pass's maxHeight sweep leaves the fully clean slate.
    document.querySelectorAll('[data-win-size-restore]').forEach(el => {
      let rec = null;
      try { rec = JSON.parse(el.dataset.winSizeRestore || '{}'); } catch {}
      el.style.width = '';
      el.style.height = '';
      el.style.maxWidth = (rec && rec.maxWidth) || '';
      el.style.maxHeight = (rec && rec.maxHeight) || '';
      delete el.dataset.winSizeRestore;
    });
    // The remembered BLUR goes too: every hidden dim layer comes back,
    // and every blur button is re-seated to its ON truth.
    document.querySelectorAll('.db-win-novisual')
      .forEach(el => el.classList.remove('db-win-novisual'));
    document.querySelectorAll('.db-win-controls .db-win-blur').forEach(btn => {
      const icon = btn.querySelector('.material-symbols-outlined');
      if (icon) icon.textContent = 'blur_on';
      btn.title = 'Backdrop dim + blur: ON — click to hide the darkening behind this panel';
      btn.style.display = '';
    });
    document.querySelectorAll('[data-win-absolute="1"]').forEach(el => {
      el.style.left = ''; el.style.top = ''; el.style.maxHeight = '';
      el.dataset.winAbsolute = '0';
    });
    dbTabRender();
    toast('WINDOWS RESET', `${n} saved state(s) cleared - every panel back to its normal size`);
  }

  /* ===================================================================
   * THE TAB STORE & TASK BAR.
   *
   * Every popup is a TAB. This is the single place that answers:
   *   - which tabs are OPEN (their backdrop is showing),
   *   - which tabs are MINIMIZED (docked in the bar, restorable),
   *   - where each one sits (per-window position key, unchanged).
   * The record is persisted so a minimized tab survives a reload; the
   * bar is the visible face of that store. Minimize puts the window here,
   * restore brings it back, the chip's X closes it properly.
   * =================================================================== */
  const DB_TABS_STORE = DB_WIN_STORE + 'tabs';
  let dbTabs = (() => {
    try {
      const raw = JSON.parse(localStorage.getItem(DB_TABS_STORE) || '{}');
      return raw && typeof raw === 'object' ? raw : {};
    } catch { return {}; }
  })();
  const dbTabCards = new Map();
  let dbTabSeq = 0;
  let dbWinZ = 200;   // focus stack for restored popups (below the bar)

  /* Safe re-openers for a tab restored from a previous session. A popup
   * whose content is built by its open function must go through that
   * function again, or a reload would restore an empty shell. Popups with
   * no safe zero-arg opener expire from the bar instead of showing stale
   * chrome. The plan runner is special: it carries its plan TEXT in the
   * tab record (DB_TAB_RESUME), so a minimized plan re-runs whole. */
  const DB_TAB_OPENERS = {
    'settings-modal':       'openSettingsTab',   // (2026.12.16-4) lands on the settings PAGE at its last scope, not the bare relay dialog
    'texlib-modal':         'openTexLib',
    'find-modal':           'openFind',
    'cmd-palette-modal':    'openCmd',
    'intake-modal':         'openIntake',
    'bulk-modal':           'openBulk',
    'branch-map-modal':     'openBranchMap',
    'batch-map-modal':      'openBatchMapping',
    'batch-customize-modal': 'openBatchCustomize',
    'prompt-palette':       'openPromptPalette',
    'locks-page':           'openLocksPage',
    'feature-matrix-modal': 'openFeatureMatrix',
    'plan-steps-modal':     'openPlanSteps',
    'stats-modal':          'openStatsScreen',
    'cleanup-modal':        'openCleanup',
    'palsheet-modal':       'openProjectPalette',
    'blockplan-modal':      'openBlockPlan',
    'scene-pick-modal':     'openSceneAssetPicker',
    'new-design-modal':     'openNewDesign',
    'rename-modal':         'openRename',
    'folder-picker-modal':  'openFolderPicker',
    'prjhist-modal':        'openProjectHistory',
    'changelog-modal':      'openChangelog',
    'autohist-modal':       'openAutomationHistory',
    'sources-modal':        'openSourcesView',
    'errors-modal':         'openErrorsPanel',
    'identity-modal':       'openIdentityCard',
    'selbatch-modal':       'openSelBatch',
    'plan-runner':          'openPlanRunner',   // special: carries its text
    // (2026.12.16-4) the windows that used to expire for no reason: a
    // restored chip ran its opener, found nothing, and told the operator
    // TAB UNAVAILABLE - exactly the "unable to open it again" complaint.
    'vcs-modal':            'openProjectVersions',
    'action-matrix-modal':  'openActionMatrix',
    'hist-log-modal':       'openHistoryLog',
    'imports-modal':        'openImportsLedger',
    'batch-workshop-modal': 'bwOpen',
    'controls-modal':       'openControls',
  };
  /* The settings tab's re-opener: openSettingsPage() keeps the last scope
   * (the one the operator was editing), so a restored SETTINGS tab comes
   * back to the same room instead of the bare relay dialog. */
  window.openSettingsTab = function () {
    if (typeof openSettingsPage === 'function') openSettingsPage();
    else if (typeof openSettings === 'function') openSettings();
  };
  /* NOT openable from nothing (correctly expire after a reload):
   * ask-modal (every dialog is a different question), jsonpick-modal
   * (picks one row of a specific reply), animate-modal (needs the open
   * asset), the batch workshop, zones/slotmap/blockshapes (they ride the
   * ask dialog with prefilled content). Their chips close with a clear
   * TAB EXPIRED note instead of restoring a hollow shell. */
  /* What a minimized tab must remember so a reload can bring it back
   * whole. Currently only the plan runner needs anything: its plan text.
   * Captured at MINIMIZE time, spent at RESTORE time. */
  function dbTabCaptureResume(card, modalId) {
    if (modalId === 'plan-runner') {
      const root = document.getElementById('plan-runner');
      const text = root && root.__planText;
      return text ? { kind: 'plan-runner', text } : null;
    }
    return null;
  }

  function dbTabSave() {
    try {
      const clean = {};
      Object.keys(dbTabs).forEach(k => {
        if (!k.startsWith('mem:')) {
          // (2026.12.20-7) THE STATE SNAPSHOT: for every live VISIBLE card,
          // capture the tab's own "exact state" - its scroll positions and
          // the resume payload (the plan runner's text) - so a restore
          // lands where the operator left it. A hidden card reads
          // scrollTop 0, so closing a window must not overwrite the good
          // snapshot the minimize captured.
          const card = dbTabCards.get(k);
          if (card && card.offsetParent !== null) {
            const t = dbTabs[k];
            t.state = dbTabCaptureState(card, t.modal || '');
            t.ts = Date.now();
          }
          clean[k] = dbTabs[k];
        }
      });
      localStorage.setItem(DB_TABS_STORE, JSON.stringify(clean));
      // THE DATABASE COPY: the workspace file is the store that survives
      // reloads AND version changes; localStorage is the fast mirror.
      DB_UI_STATE.queue('tabs', clean);
    } catch {}
  }

  /** (2026.12.20-7) What "the exact state of that tab" means, captured at
   * save/minimize: the scrollTop of every scrollable in the card (DOM
   * order is stable per modal), plus any module-registered resume data
   * (the plan runner's text). Restore applies them in the same order. */
  function dbTabCaptureState(card, modalId) {
    const st = { scroll: [] };
    try {
      card.querySelectorAll('.overflow-y-auto, .overflow-auto').forEach(el => {
        st.scroll.push(Math.round(el.scrollTop || 0));
      });
    } catch {}
    const resume = dbTabCaptureResume(card, modalId);
    if (resume) st.resume = resume;
    return st;
  }

  /** Apply a captured state back onto a freshly reopened card. */
  function dbTabRestoreState(key) {
    const t = dbTabs[key];
    const st = t && t.state;
    if (!st || !Array.isArray(st.scroll)) return;
    setTimeout(() => {
      const card = dbTabCards.get(key);
      if (!card) return;
      try {
        const els = card.querySelectorAll('.overflow-y-auto, .overflow-auto');
        els.forEach((el, i) => {
          if (i < st.scroll.length && st.scroll[i] > 0) el.scrollTop = st.scroll[i];
        });
      } catch {}
    }, 80);
  }
  function dbTabEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  /* A chip should name the popup, not the word POPUP. These are the names
   * the studio already uses for each surface; the DOM heading is only the
   * fallback, because several popups (the command palette, the texture
   * library) open straight into a search field with no visible title. */
  const DB_TAB_TITLES = {
    'cmd-palette-modal':    'COMMAND PALETTE',
    'settings-modal':       'SETTINGS',
    'texlib-modal':         'TEXTURE LIBRARY',
    'find-modal':           'FIND',
    'intake-modal':         'INTAKE',
    'bulk-modal':           'NEW ASSETS',
    'branch-map-modal':     'BRANCH MAP',
    'batch-map-modal':      'BATCH TEXTURES',
    'batch-customize-modal': 'BATCH CUSTOMIZE',
    'prompt-palette':       'PROMPT PALETTE',
    'locks-page':           'LOCKS',
    'feature-matrix-modal': 'FEATURES',
    'vcs-modal':            'VERSIONS',
    'action-matrix-modal':  'ACTION MATRIX',
    'plan-steps-modal':     'PLAN STEPS',
    'stats-modal':          'STATISTICS',
    'cleanup-modal':        'CLEANUP',
    'palsheet-modal':       'PALETTE SHEET',
    'blockplan-modal':      'BLOCK PLAN',
    'scene-pick-modal':     'SCENE PICKER',
    'new-design-modal':     'NEW DESIGN',
    'rename-modal':         'RENAME',
    'ask-modal':            'QUESTION',
    'jsonpick-modal':       'JSON PICK',
    'animate-modal':        'ANIMATION',
    'prjhist-modal':        'PROJECT HISTORY',
    'folder-picker-modal':  'MOVE TO FOLDER',
    'changelog-modal':       'CHANGELOG',
    'autohist-modal':        'AUTOMATION HISTORY',
    'sources-modal':        'SOURCES',
    'errors-modal':         'ERRORS',
    'identity-modal':        'IDENTITY CARD',
    'selbatch-modal':        'SELECTION BATCH',
    'batch-workshop-modal': 'BATCH WORKSHOP',
    'dup-decide-modal':     'DUPLICATES',
    // (2026.12.16-4) the runtime windows that used to fall through to the
    // text-guessing fallback and land as unlabelled "text tabs":
    'profiler-modal':        'PROFILER',
    'hist-log-modal':        'HISTORY',
    'imports-modal':         'IMPORT LEDGER',
    'controls-modal':        'CONTROLS',
  };
  function dbTabTitle(card) {
    const named = DB_TAB_TITLES[card.dataset.winModal || ''];
    if (named) return named;
    // (2026.12.16-4) The fallback used to take the FIRST bold-ish node in
    // DOM order, which on dense pages was a paragraph fragment - the
    // "text representative" chip the operator could not make sense of.
    // A real heading first, a *-title element second, and only then a
    // short, capped slice of the boldest text.
    const h = card.querySelector('h1, h2, h3');
    if (h && h.textContent.trim()) return h.textContent.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 30);
    const tid = card.querySelector('[id$="-title"]');
    if (tid && tid.textContent.trim()) return tid.textContent.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 30);
    const pick = card.querySelector('.font-bold');
    const t = (pick ? pick.textContent : (card.id || '')).trim().replace(/\s+/g, ' ');
    return (t || 'POPUP').toUpperCase().slice(0, 30);
  }
  function dbTabRegister(card, key, modalId) {
    if (!key) {
      key = 'mem:' + (++dbTabSeq);
      card.dataset.winTabVolatile = '1';
    }
    card.dataset.winTabKey = key;
    dbTabCards.set(key, card);
    const prev = dbTabs[key] || {};
    dbTabs[key] = {
      key,
      title: dbTabTitle(card),
      modal: modalId || '',
      open: !!prev.open,
      minimized: !!prev.minimized,
      dormant: !!prev.dormant,
      volatile: key.startsWith('mem:'),
      ts: prev.ts || Date.now(),
    };
    dbTabSave();
    dbTabRender();
    return key;
  }
  function dbTabFind(key) {
    let card = dbTabCards.get(key);
    if (card && document.body.contains(card)) return card;
    card = [...document.querySelectorAll('[data-win-tab-key]')]
      .find(el => el.dataset.winTabKey === key) || null;
    if (card) dbTabCards.set(key, card);
    return card;
  }
  function dbTabWatch(card, modalId) {
    const modal = modalId ? document.getElementById(modalId) : null;
    if (!modal || modal.dataset.winTabWatch === '1') return;
    modal.dataset.winTabWatch = '1';
    const sync = () => {
      // Resolve the CURRENT card each time: render functions rebuild card
      // innards wholesale, so the closure's card can be a detached husk.
      const t0 = dbTabs[card.dataset.winTabKey];
      if (!t0) return;
      const live = dbTabFind(t0.key);
      const t = dbTabs[t0.key];
      if (!t) return;
      if (!modal.classList.contains('hidden')) {
        // Reopened by the app's own button, or restored from a chip: the
        // tab is open and no longer minimized.
        t.open = true;
        t.minimized = false;
        t.dormant = false;
        t.title = dbTabTitle(live || card);
        // (2026.12.25-10) Any show re-lifts the blocking confirmations:
        // a popup opened programmatically (an ask dialog born by a
        // plan step) must never render under a window the operator
        // raised high in this session.
        dbWinTopmostGuard();
        dbTabSave(); dbTabRender();
      } else if (!t.minimized) {
        // A normal close removes the tab from the bar; a minimize keeps
        // it (minimized flag) so the chip survives the hidden backdrop.
        t.open = false;
        dbTabSave(); dbTabRender();
      }
    };
    new MutationObserver(sync).observe(modal, { attributes: true, attributeFilter: ['class'] });
    sync();
  }
  function dbTabMinimize(card) {
    const key = card.dataset.winTabKey;
    const t = key && dbTabs[key];
    if (!t) return;
    t.open = true;
    t.minimized = true;
    t.ts = Date.now();
    // What a reload needs to bring this exact window back: the plan
    // runner's text, and anything else a popup carries with it.
    const resume = dbTabCaptureResume(card, t.modal || card.dataset.winModal);
    if (resume) t.resume = resume;
    // (2026.12.20-7) THE FULL STATE SNAPSHOT, captured BEFORE the card is
    // hidden (a display:none card reads scrollTop 0): the scroll of every
    // panel in the window rides with the tab, and the restore lands the
    // operator exactly where they were.
    t.state = dbTabCaptureState(card, t.modal || '');
    dbTabSave();
    const modal = dbWinModalEl(card);
    if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
    else { card.classList.add('hidden'); }
    dbTabRender();
    toast('MINIMIZED', t.title + ' is in the tab bar');
  }
  function dbTabFocus(key) {
    const t = dbTabs[key];
    if (!t) return;
    // A DORMANT tab has no live card - that is what dormant means: its
    // content is built by its open function, which has not run in this
    // session yet. Re-run the opener FIRST (the plan runner even gets its
    // remembered plan text back), THEN resolve the card it created. The
    // card-first order used to send every dormant tab to TAB UNAVAILABLE
    // before its opener ever ran - a minimized plan runner could then
    // never come back after a reload.
    if (t.dormant) {
      const opener = DB_TAB_OPENERS[t.modal];
      const fn = opener && window[opener];
      t.dormant = false;
      if (typeof fn !== 'function') {
        if (t.volatile) delete dbTabs[key];
        else { t.open = false; t.minimized = false; }
        dbTabSave(); dbTabRender();
        toast('TAB CLOSED', 'Reopen ' + t.title + ' from its own button - it needs context from this session');
        return;
      }
      try {
        if (t.resume && t.resume.kind === 'plan-runner' && t.modal === 'plan-runner') fn(t.resume.text);
        else fn();
      } catch {}
    }
    const card = dbTabFind(key);
    if (!card) {
      if (t.volatile) delete dbTabs[key];
      else { t.open = false; t.minimized = false; }
      dbTabSave(); dbTabRender();
      toast('TAB UNAVAILABLE', 'That popup is no longer on screen');
      return;
    }
    t.minimized = false;
    t.open = true;
    t.ts = Date.now();
    const modal = dbWinModalEl(card);
    if (modal) {
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      // (2026.12.25-10) The old 390-capped focus z-line is retired: the
      // raise below goes through the ONE z-order stack, which keeps
      // the counter consistent and re-lifts the blocking
      // confirmations above the restored window.
    } else {
      card.classList.remove('hidden');
    }
    const handle = dbWinFindHeader(card);
    if (card.dataset.winFolded === '1' && handle) applyFold(card, handle, false, null);
    // (2026.12.25-10) A restored window becomes the ACTIVE one.
    if (typeof dbWinRaise === 'function') dbWinRaise(card);
    // (2026.12.20-7) land the captured state: the scroll positions the
    // tab had when it was minimized or last saved.
    dbTabRestoreState(key);
    dbTabSave();
    dbTabRender();
  }
  function dbTabClose(key) {
    const t = dbTabs[key];
    if (!t) return;
    const card = dbTabFind(key);
    if (card) dbWinCloseCard(card);
    if (t.volatile) delete dbTabs[key];
    else { t.open = false; t.minimized = false; t.ts = Date.now(); }
    dbTabSave();
    dbTabRender();
  }
  function dbTabPrune() {
    let changed = false;
    Object.keys(dbTabs).forEach(k => {
      const t = dbTabs[k];
      if (!t || t.volatile) return;
      // A tab with a SAFE OPENER (or a live modal) always survives: a
      // minimized plan runner is created on demand, so its #plan-runner
      // is NOT in the DOM at boot - pruning on "no element" deleted the
      // very tab the reload was supposed to restore as a dormant chip.
      const hasOpener = t.modal && DB_TAB_OPENERS[t.modal];
      const inDom = t.modal && document.getElementById(t.modal);
      if (t.modal && !hasOpener && !inDom) {
        delete dbTabs[k];
        changed = true;
      }
    });
    if (changed) dbTabSave();
    dbTabRender();
  }
  /* Boot: MINIMIZED tabs come back as dormant chips. And since
   * 2026.12.16-4, so do tabs that were simply OPEN when the page closed
   * ("I want to refresh it and those tabs stay open") - restored as
   * dormant chips in the bar, one click each, never auto-opened into a
   * wall of modals. Windows without a safe opener still expire: a chip
   * that cannot come back whole is worse than no chip. The preference
   * lives in designbridge.win.restoreTabs ('0' = only minimized return).
   * A tab restored this way carries wasOpen, so the SETTINGS-style openers
   * that remember scope know this is a resume, not a fresh visit. */
  function dbTabNormalizeBoot() {
    let restoreOpen = true;
    try { restoreOpen = localStorage.getItem(DB_WIN_STORE + 'restoreTabs') !== '0'; } catch {}
    Object.keys(dbTabs).forEach(k => {
      const t = dbTabs[k];
      if (!t) return;
      if (t.minimized) { t.open = true; t.dormant = true; }
      else if (t.open && restoreOpen && !t.volatile
               && t.modal && DB_TAB_OPENERS[t.modal]) {
        t.open = true; t.dormant = true; t.minimized = true; t.wasOpen = true;
      }
      else { t.open = false; t.dormant = false; }
    });
    dbTabSave();
  }
  /* ===================================================================
   * THE TABS BAR'S HOME (2026.12.6-3): THE DOCK'S TOP EDGE — a strip,
   * not a floating pill. The corner-window experiment read as "placed
   * randomly without design intention": a lone pill hovering under the
   * right slab, disconnected from anything. The bar now rides as a
   * full-width strip directly attached to the BOTTOM DOCK's top edge
   * (the dock's own container grows a column: the tabs strip, then the
   * dock pill), the way a browser's tab strip belongs to its window.
   * It is part of the console, never buried among its buttons, and the
   * chips still scroll with the plain mouse wheel.
   * =================================================================== */
  function dbTabPlace() {
    const bar = document.getElementById('db-taskbar');
    if (!bar) return;
    const dock = document.getElementById('bottom-dock-container');
    if (!dock) {
      if (bar.parentElement !== document.body) document.body.appendChild(bar);
      return;
    }
    // The strip is the container's FIRST child, so it sits directly above
    // the dock pill (or the collapsed pill) at every dock state.
    if (bar.parentElement !== dock || dock.firstElementChild !== bar) {
      dock.insertBefore(bar, dock.firstChild);
    }
  }
  window.dbTabPlace = dbTabPlace;
  function dbTabRender() {
    let bar = document.getElementById('db-taskbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'db-taskbar';
      bar.className = 'hidden';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Open windows');
      bar.addEventListener('click', e => {
        const close = e.target.closest('[data-tab-close]');
        if (close) {
          e.stopPropagation();
          dbTabClose(close.getAttribute('data-tab-close'));
          return;
        }
        const chip = e.target.closest('[data-tab-key]');
        if (chip) dbTabFocus(chip.getAttribute('data-tab-key'));
      });
      // The chip's restore and close are real buttons, so keyboard users
      // get Enter/Space for free through the delegated click handler.
      // (2026.12.6-1) THE PLAIN WHEEL SCROLLS THE ROW: a horizontal bar
      // that demands Shift+wheel is a bar nobody can use, so every wheel
      // tick over the chips becomes horizontal motion here. The row is
      // the only scroll target under the pointer (overscroll contained).
      bar.addEventListener('wheel', ev => {
        if (bar.scrollWidth <= bar.clientWidth) return;
        ev.preventDefault();
        bar.scrollLeft += (ev.deltaY || 0) + (ev.deltaX || 0);
      }, { passive: false });
      document.body.appendChild(bar);
    }
    dbTabPlace();
    const entries = Object.values(dbTabs)
      .filter(t => t && (t.open || t.minimized))
      .sort((a, b) => (a.ts || 0) - (b.ts || 0));
    // The strip lives in the dock container: when any tab is open the
    // container grows a COLUMN so the strip rides the dock's top edge
    // (see studio.css - #bottom-dock-container.has-tabs). No corner
    // switch anymore: one home, by design.
    const dockC = document.getElementById('bottom-dock-container');
    if (dockC) dockC.classList.toggle('has-tabs', entries.length > 0);
    document.body.classList.toggle('db-tabs-visible', entries.length > 0);
    const sig = entries.map(t => t.key + '|' + t.title + '|' + (t.minimized ? 1 : 0) + '|' + (t.ts || 0)).join('~');
    if (bar.dataset.tabSig === sig) return;
    bar.dataset.tabSig = sig;
    if (!entries.length) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }
    bar.classList.remove('hidden');
    bar.innerHTML =
      '<span class="db-taskbar-label"><span class="material-symbols-outlined">tab</span>'
      + '<span>TABS</span><b>' + entries.length + '</b></span>'
      + entries.map(t =>
          '<div class="db-task-chip' + (t.minimized ? ' is-min' : '') + '">'
          + '<button type="button" class="db-task-open"'
          + ' data-tab-key="' + dbTabEsc(t.key) + '"'
          + ' title="' + dbTabEsc(t.minimized ? 'Restore ' + t.title : 'Focus ' + t.title) + '"'
          + ' aria-label="' + dbTabEsc((t.minimized ? 'Restore ' : 'Focus ') + t.title) + '">'
          + '<span class="material-symbols-outlined">' + (t.minimized ? 'unfold_more' : 'web_asset') + '</span>'
          + '<span class="db-task-title">' + dbTabEsc(t.title) + '</span>'
          + '</button>'
          + '<button type="button" class="db-task-close" data-tab-close="' + dbTabEsc(t.key) + '"'
          + ' title="Close ' + dbTabEsc(t.title) + '" aria-label="Close ' + dbTabEsc(t.title) + '">&times;</button>'
          + '</div>').join('');
  }

  /* ===================================================================
   * THE REGISTRY.
   * =================================================================== */

  /* --- 1. THE FLOATING HUD PANELS ------------------------------------
   * Glass panels over the stage, no backdrop, no blur. Each gets a grip
   * pill (its drag affordance) and remembers where you put it. */
  function dbWinAddGrip(el, persist) {
    if (!el || el.querySelector('.db-win-grip')) return;
    const grip = document.createElement('button');
    grip.type = 'button';
    grip.className = 'db-win-grip absolute left-1 top-1/2 -translate-y-1/2 w-4 h-7 rounded-md bg-white/[0.08] hover:bg-white/[0.25] border border-white/[0.14] flex items-center justify-center text-zinc-300 transition-opacity';
    grip.style.opacity = '0.4';
    grip.title = 'Drag to move — it snaps to the invisible grid (and never under the top bar)';
    grip.innerHTML = '<span class="material-symbols-outlined text-[11px]">drag_indicator</span>';
    el.appendChild(grip);
    dbWinDrag(el, grip, { persist, hud: true });
  }

  function dbWinRestoreHud(el, key) {
    const saved = dbWinLoad(key);
    if (saved && typeof saved.x === 'number') {
      dbWinToAbsolute(el, null);
      // Restored positions re-clamp against the CURRENT header too: a
      // save from before the floor existed must not park a glow behind
      // the top bar forever.
      const [x, y] = dbWinClamp(el, saved.x, saved.y, DB_HUD_FLOOR);
      el.style.left = Math.round(x) + 'px';
      el.style.top = Math.round(y) + 'px';
    }
  }

  function dbWinWireHud() {
    const cap = document.getElementById('telemetry-capsule');
    if (cap && cap.dataset.winWired !== '1') {
      cap.dataset.winWired = '1';
      dbWinAddGrip(cap, 'hud::telemetry');
      dbWinRestoreHud(cap, 'hud::telemetry');
    }
    const lit = document.getElementById('lit-hud');
    if (lit && lit.dataset.winWired !== '1') {
      lit.dataset.winWired = '1';
      dbWinAddGrip(lit, 'hud::lithud');
      dbWinRestoreHud(lit, 'hud::lithud');
    }
    // The ortho strip: drag by its title row; the existing MINIMIZE button
    // keeps working (it hides the content, not the container).
    const ortho = document.getElementById('ortho-blueprint-content');
    if (ortho && ortho.dataset.winWired !== '1') {
      ortho.dataset.winWired = '1';
      const head = ortho.querySelector('.flex.items-center.justify-between');
      if (head) dbWinDrag(ortho, head, { persist: 'hud::ortho' });
      dbWinRestoreHud(ortho, 'hud::ortho');
    }
    // The BUILD inspector: its header already folds it; a press that moves
    // is a drag, a press that stays is the fold.
    const bhud = document.getElementById('build-hud');
    if (bhud && bhud.dataset.winWired !== '1') {
      bhud.dataset.winWired = '1';
      const head = document.getElementById('build-hud-toggle');
      if (head) dbWinDrag(bhud, head, { persist: 'hud::buildhud' });
      dbWinRestoreHud(bhud, 'hud::buildhud');
    }
  }

  /* --- 2. THE POPUPS ---------------------------------------------------
   * Every modal card in the studio: draggable by its header, foldable to
   * its header, position remembered. The registry lists the STATIC modals;
   * a MutationObserver catches the ones other modules create on the fly. */
  const DB_POPUPS = [
    // [modalId, cardSel, headerSel]
    ['intake-modal',         ':scope > div', '#close-intake-btn'],
    ['bulk-modal',           ':scope > div', '#close-bulk-btn'],
    ['ask-modal',            ':scope > div', null],
    ['find-modal',           ':scope > div', null],
    ['cmd-palette-modal',    ':scope > div', null],
    ['prompt-palette',       '#prompt-palette-card', null],
    ['batch-map-modal',      '#batch-map-card', null],
    ['batch-customize-modal', '#batch-customize-card', null],
    ['scene-pick-modal',     '#scene-pick-card', null],
    ['branch-map-modal',     ':scope > div', null],
    ['new-design-modal',     ':scope > div', null],
    ['settings-modal',       ':scope > div', null],
    ['texlib-modal',         ':scope > div', null],
    ['jsonpick-modal',       ':scope > div', null],
    ['rename-modal',         ':scope > div', null],
    ['stats-modal',          '#stats-card', null],
    ['cleanup-modal',        '#cleanup-card', null],
    ['plan-steps-modal',     ':scope > div', null],
    ['locks-page',           ':scope > div', null],
    ['feature-matrix-modal', ':scope > div', null],
    ['profiler-modal',       ':scope > .relative', null],
    // (2026.12.6-3) THE VERSIONS WINDOW + THE ACTION MATRIX, built at
    // runtime: they get the fixed minimize + close pair like every
    // other popup (the versions window had its own CLOSE but no
    // minimize, so it never docked into the tabs strip).
    ['vcs-modal',            '#vcs-card', null],
    ['action-matrix-modal',  ':scope > div:first-child', null],
  ];

  function dbWinWirePopups() {
    DB_POPUPS.forEach(([mid, cardSel, headerSel]) => {
      const modal = document.getElementById(mid);
      if (!modal) return;
      const wire = () => {
        // Re-resolved on EVERY mutation of the modal: render functions
        // rebuild card innards wholesale, which replaces the windowized
        // element with a fresh one carrying no dataset, no drag, no fold
        // button. The dataset guard makes this a no-op unless the card
        // really is new - that is the self-healing half of the system.
        const card = cardSel ? modal.querySelector(cardSel) : modal.firstElementChild;
        if (!card) return;
        if (card.dataset.winWired !== '1') {
          dbWindowizeCard(card, { modal: mid, persist: mid, header: headerSel });
        } else if (!card.querySelector('.db-win-controls')) {
          // The card survived but its innards were rebuilt: put the fixed
          // pair back rather than leaving the popup without a close.
          dbWinEnsureControls(card, dbWinFindHeader(card), {});
        } else {
          // (2026.12.15-2) Showing the popup (hidden -> flex) or rebuilding
          // its innards re-measures the corner reservation - the buttons
          // must never land on freshly painted content. The SOON variant
          // re-measures after the modalIn motion settles.
          dbWinReserveCornerSoon(card);
          // (2026.12.25-10) And the resize handles self-heal here too,
          // exactly like the pair: a rebuild that kept the controls
          // but dropped the handles gets them back.
          dbWinEnsureResize(card);
        }
        // (2026.12.25-10) RAISE ON SHOW: a hidden -> flex flip sends the
        // popup through the z-order stack once, so the panel that just
        // opened is the active one even before its first click.
        dbWinRaiseOnShow(modal, card);
      };
      wire();
      // class changes too: a popup's SHOW is a class flip on the modal,
      // and the corner has to be reserved the moment the card is visible.
      new MutationObserver(wire).observe(modal, { childList: true, subtree: false });
      new MutationObserver(wire).observe(modal, { attributes: true, attributeFilter: ['class'], childList: false, subtree: false });
    });
    // Dynamic modals (created on demand by the batch workshop, the selection
    // batch menu, the errors panel, the identity card, the plan runner, the
    // automate history/sources pages - and ID-styled overlays like the
    // cleanup and stats modals, which are built at runtime and carry NO
    // utility classes at all): any backdrop that appears later gets the
    // same treatment, once. Two catch paths, because two kinds of late
    // modal exist:
    //   a) a div.fixed.inset-0 backdrop with a card inside;
    //   b) a bare element whose id is in the registry (cleaned-up markup
    //      keeps the id but not the classes).
    const REG_IDS = new Set(DB_POPUPS.map(([mid]) => mid));
    const mo = new MutationObserver(muts => {
      muts.forEach(m => {
        [...m.addedNodes].forEach(n => {
          if (!(n instanceof HTMLElement)) return;
          const backdrops = n.matches('div.fixed.inset-0') ? [n]
            : [...n.querySelectorAll(':scope > div.fixed.inset-0')];
          backdrops.forEach(bd => {
            if (bd.dataset.winAuto === '1') return;
            bd.dataset.winAuto = '1';
            const card = [...bd.children].find(c => c instanceof HTMLElement
              && (String(c.className).includes('rounded-') || c.id))
              || bd.firstElementChild;
            if (card) {
              dbWindowizeCard(card, { modal: bd.id || '', persist: bd.id || card.id || '' });
              // (2026.12.25-10) the dynamic popup is BORN visible - raise
              // it through the same stack, and mark its visibility state
              // so a later hide -> show cycle raises it again exactly once.
              try { dbWinRaise(card); bd._dbWinWasHidden = false; } catch {}
            }
          });
          // Registry-named modals built at runtime: wire the card now AND
          // keep watching the modal for later rebuilds (self-healing).
          const root = n.matches('div.fixed.inset-0') ? null
            : (REG_IDS.has(n.id) ? n
               : [...n.querySelectorAll(':scope > [id]')].find(el => REG_IDS.has(el.id)));
          if (root && root.dataset.winWatched !== '1') {
            root.dataset.winWatched = '1';
            const [mid, cardSel, headerSel] = DB_POPUPS.find(([mid]) => mid === root.id);
            const wire = () => {
              const card = cardSel && cardSel !== ':scope > div'
                ? root.querySelector(cardSel)
                : (root.querySelector(':scope > [id]') || root.firstElementChild);
              if (!card) return;
              if (card.dataset.winWired !== '1') {
                dbWindowizeCard(card, { modal: mid, persist: mid, header: headerSel });
              } else if (!card.querySelector('.db-win-controls')) {
                dbWinEnsureControls(card, dbWinFindHeader(card), {});
              } else {
                dbWinReserveCornerSoon(card);
                dbWinEnsureResize(card);   // (2026.12.25-10) handles self-heal
              }
            };
            wire();
            new MutationObserver(wire).observe(root, { childList: true, subtree: false });
            new MutationObserver(wire).observe(root, { attributes: true, attributeFilter: ['class'], childList: false, subtree: false });
          }
        });
      });
    });
    mo.observe(document.body, { childList: true, subtree: false });
  }

  /* Every backdrop that already exists at boot is a popup, whether or not
   * it made it into the registry. This is what guarantees "each and every
   * single one" gets the fixed minimize + close pair - the older registry
   * silently skipped animate, texlib, palette sheet, project history,
   * block plan and the folder picker. */
  function dbWinAutoWireStatic() {
    document.querySelectorAll('div.fixed.inset-0').forEach(bd => {
      if (bd.dataset.winAuto === '1') return;
      bd.dataset.winAuto = '1';
      const reg = DB_POPUPS.find(([mid]) => mid === bd.id);
      const cardSel = reg ? reg[1] : null;
      const card = (cardSel && cardSel !== ':scope > div')
        ? bd.querySelector(cardSel)
        : bd.firstElementChild;
      if (card && card.dataset.winWired !== '1') {
        dbWindowizeCard(card, {
          modal: bd.id,
          persist: bd.id || card.id || '',
          header: reg ? reg[2] : null,
        });
      }
      // (2026.12.15-2) THE STATIC POPUPS GET THE SAME SHOW-WATCH the
      // registry popups have: a popup wired while HIDDEN (the animate
      // modal, the palette sheet, ...) never re-measured its corner
      // reservation when it opened, so its header content rendered under
      // the fixed pair. One class-flip observer per backdrop, forever.
      const watchShow = () => {
        if (bd.classList.contains('hidden')) return;
        const c = (cardSel && cardSel !== ':scope > div')
          ? bd.querySelector(cardSel) : bd.firstElementChild;
        if (c) dbWinReserveCornerSoon(c);
      };
      new MutationObserver(watchShow).observe(bd, { attributes: true, attributeFilter: ['class'], childList: false, subtree: false });
    });
  }

  /* Wire at boot: the DOM is static by the time the script chain runs. */
  /* BUILD-STAMP RESET (2026.12.20-7: NO LONGER A WIPE).
   *
   * The old reset dropped EVERY designbridge.win.* key when the build
   * stamp changed - which is exactly how a version change threw the
   * operator's tabs away. The stamp is still recorded (telemetry, and a
   * marker for the merge below), but the LAYOUT ITSELF now lives in the
   * workspace database and the local mirror: tabs and positions survive
   * a version change by design. Only the legacy malformed keys (the
   * 'dyn'/'::'/fold spellings of pre-per-popup-identity builds) are
   * still purged, by dbWinDropLegacyKeys below. */
  const DB_BUILD_KEY = DB_WIN_STORE + 'build';
  (function dbWinBuildStampReset() {
    let prev = null;
    try { prev = localStorage.getItem(DB_BUILD_KEY); } catch {}
    try { localStorage.setItem(DB_BUILD_KEY, DB_BUILD); } catch {}
    if (prev && prev !== DB_BUILD) {
      // A version change happened: pull the layout from the workspace DB
      // (it outranks the local mirror exactly when the mirror is stale).
      try { DB_UI_STATE.mergeAtBoot(); } catch {}
    }
  })();
  /* One-time legacy cleanup: builds before the per-popup identity shared
   * the key "dyn" across every dynamic popup, and older builds restored a
   * remembered fold - either can leave a popup closed with no way back.
   * Both are removed; any card already folded in the DOM is unfolded. */
  (function dbWinDropLegacyKeys() {
    try {
      const kill = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith(DB_WIN_STORE + 'dyn')
            || k.startsWith(DB_WIN_STORE + '::')
            || k.endsWith('::fold'))) kill.push(k);
      }
      kill.forEach(k => localStorage.removeItem(k));
    } catch {}
  })();
  dbTabNormalizeBoot();
  dbWinWireHud();
  dbWinWirePopups();
  dbWinAutoWireStatic();
  document.querySelectorAll('[data-win-folded="1"]').forEach(card => {
    const handle = dbWinFindHeader(card);
    if (handle) applyFold(card, handle, false, null);
  });
  dbTabPrune();
  // (2026.12.20-7) THE WORKSPACE MERGE: the server's ui_state.json wins
  // over the local mirror whenever it holds tabs, so a reload - and a
  // VERSION CHANGE - bring the operator's tabs back, exactly as they
  // were, from the persistent database.
  try { DB_UI_STATE.mergeAtBoot(); } catch {}
  window.dbWindowizeCard = dbWindowizeCard;   // for future modules
  window.dbWinResetAll = dbWinResetAll;       // console escape hatch
  window.dbTabs = dbTabs;                     // inspect the tab store
  // (2026.12.25-10) The workbench round's surface for the verification
  // harness and the console: the resize probe reads a card's live and
  // persisted geometry; the raise and the resize wiring are drivable
  // by hand the same way dbWindowizeCard is.
  window.dbWinResizeInfo = card => {
    const info = { wired: false, w: 0, h: 0, minW: 0, minH: 0, persisted: null };
    if (!card) return info;
    info.wired = card.dataset.winRz === '1';
    const r = card.getBoundingClientRect();
    info.w = Math.round(r.width);
    info.h = Math.round(r.height);
    info.minW = parseInt(card.dataset.winRzMinW, 10) || 0;
    info.minH = parseInt(card.dataset.winRzMinH, 10) || 0;
    const persist = card.dataset.winPersist;
    info.persisted = persist ? (dbWinLoad(persist) || null) : null;
    return info;
  };
  window.dbWinRaise = dbWinRaise;
  window.dbWinMakeResizable = dbWinMakeResizable;

  /* The settings modal gets a permanent "RESET WINDOWS" button: the
   * operator-facing way back from any bad remembered state - the answer
   * to "one collapse hid my UI and I cannot revert it". It belongs to
   * the window system itself, so it exists wherever the system does. */
  (function wireResetButton() {
    const modal = document.getElementById('settings-modal');
    if (!modal) return;
    const well = modal.querySelector('.recessed-well');
    const row = document.createElement('div');
    row.className = 'flex items-center justify-between gap-3 pt-1';
    row.innerHTML = `
      <span class="text-zinc-400">PANELS &amp; POPUPS</span>
      <span class="flex items-center gap-1.5">
        <button id="restore-tabs-btn" class="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] text-zinc-300 hover:text-white tactile-btn" title="After a reload, the tabs that were open come back as chips in the tab bar - one click restores each">RESTORE TABS: ON</button>
        <button id="reset-windows-btn" class="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] text-zinc-300 hover:text-white tactile-btn" title="Clears every remembered window position, SIZE and backdrop-BLUR state - every panel back to its designed place, size and dimming">RESET ALL WINDOWS</button>
      </span>`;
    well.appendChild(row);
    row.querySelector('#reset-windows-btn').addEventListener('click', () => {
      dbWinResetAll();
      modal.classList.add('hidden'); modal.classList.remove('flex');
    });
    // (2026.12.16-4) the reload-persistence preference, visible where the
    // operator decides it - the settings page's panels row.
    const rtBtn = row.querySelector('#restore-tabs-btn');
    const paintRt = () => {
      let on = true;
      try { on = localStorage.getItem(DB_WIN_STORE + 'restoreTabs') !== '0'; } catch {}
      rtBtn.textContent = 'RESTORE TABS: ' + (on ? 'ON' : 'OFF');
    };
    paintRt();
    rtBtn.addEventListener('click', () => {
      let on = true;
      try { on = localStorage.getItem(DB_WIN_STORE + 'restoreTabs') !== '0'; } catch {}
      try { localStorage.setItem(DB_WIN_STORE + 'restoreTabs', on ? '0' : '1'); } catch {}
      paintRt();
      toast('TABS ON RELOAD', on
        ? 'Open tabs will NOT come back after a reload any more - only minimized ones.'
        : 'Open tabs will come back as chips after a reload - one click restores each.', 'ok');
    });
  })();
