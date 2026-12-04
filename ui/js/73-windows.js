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
   * THE WINDOW ENGINE
   * =================================================================== */
  const DB_WIN_GRID = 16;          // the invisible coordinate grid (px)
  const DB_WIN_STORE = 'designbridge.win.';
  function dbWinLoad(key) {
    try { return JSON.parse(localStorage.getItem(DB_WIN_STORE + key) || 'null'); }
    catch { return null; }
  }
  function dbWinSave(key, data) {
    try { localStorage.setItem(DB_WIN_STORE + key, JSON.stringify(data)); } catch {}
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
    el.style.maxHeight = 'min(92vh, ' + Math.round(window.innerHeight - 24) + 'px)';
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
      if (e.target.closest('input, textarea, select')) return;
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
            if (opts.persist) dbWinSave(opts.persist, { x: fx, y: fy });
            if (typeof opts.onDragEnd === 'function') opts.onDragEnd();
          }
        };
        requestAnimationFrame(glide);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  /* ------------------------------------------------------------------
   * THE COLLAPSE. One fold button injected beside the popup's close
   * button; folded, the card keeps only its header row.
   * ------------------------------------------------------------------ */
  function dbWinFindCloseBtn(card) {
    const icons = [...card.querySelectorAll('span.material-symbols-outlined')]
      .filter(s => ['close', 'cancel'].includes(s.textContent.trim()));
    return icons.length ? icons[0].closest('button') : null;
  }

  /** The row to grab: the one holding the close button, else the first
   *  child that is tall enough to be a header (not the 1px gradient). */
  function dbWinFindHeader(card) {
    const close = dbWinFindCloseBtn(card);
    if (close && card.contains(close)) {
      let cur = close;
      while (cur.parentElement && cur.parentElement !== card) cur = cur.parentElement;
      return cur;
    }
    for (const el of card.children) {
      if (el.offsetHeight >= 24) return el;
    }
    return card.firstElementChild;
  }

  function applyFold(card, handle, folded, persist) {
    [...card.children].forEach(el => {
      if (el === handle) return;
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
    const icon = card.querySelector('.db-win-fold span');
    if (icon) icon.textContent = folded ? 'unfold_more' : 'remove';
    const b = card.querySelector('.db-win-fold');
    if (b) b.title = folded ? 'Unfold this popup' : 'Fold this popup away (the header stays)';
    if (persist) dbWinSave(persist + '::fold', { folded });
  }

  /** Make ONE popup card a window. opts: { modal, persist, header, noCollapse } */
  function dbWindowizeCard(card, opts = {}) {
    if (!card || card.dataset.winWired === '1') return;
    card.dataset.winWired = '1';
    if (opts.modal) card.dataset.winModal = opts.modal;
    const persist = opts.persist || (opts.modal || '') + '::' + (card.id || 'card');
    // The drag handle is a ROW, never the small close button itself: with
    // an explicit header selector, climb from it to the outermost row
    // under the card (the close button's header), so the whole title bar
    // is the grab area.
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

    if (handle) {
      dbWinDrag(card, handle, { persist });
      if (!opts.noCollapse) {
        const close = dbWinFindCloseBtn(card);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'db-win-fold w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0';
        btn.title = 'Fold this popup away (the header stays)';
        btn.innerHTML = '<span class="material-symbols-outlined text-[15px]">remove</span>';
        if (close && card.contains(close) && close.parentElement) {
          close.parentElement.insertBefore(btn, close);
        } else if (!handle.matches('button')) {
          handle.appendChild(btn);
        } else {
          btn.classList.add('hidden');   // a button-header folds itself; no key needed
        }
        if (!btn.classList.contains('hidden')) {
          btn.addEventListener('click', e => {
            e.stopPropagation();
            applyFold(card, handle, card.dataset.winFolded !== '1', persist);
          });
        }
        // A click on the folded header (anywhere but the button) unfolds.
        handle.addEventListener('click', e => {
          if (card.dataset.winFolded === '1' && !e.target.closest('.db-win-fold')) {
            applyFold(card, handle, false, persist);
          }
        });
      }
    }

    // Restore a remembered position / fold the moment the window shows.
    const savedPos = dbWinLoad(persist);
    const applySaved = () => {
      const hidden = card.classList.contains('hidden')
        || (opts.modal && document.getElementById(opts.modal)?.classList.contains('hidden'));
      if (hidden) return;
      if (savedPos && typeof savedPos.x === 'number') {
        dbWinToAbsolute(card, opts.modal ? document.getElementById(opts.modal) : null);
        const [x, y] = dbWinClamp(card, savedPos.x, savedPos.y);
        card.style.left = Math.round(x) + 'px';
        card.style.top = Math.round(y) + 'px';
      }
      if (card.dataset.winFolded === '1' && handle) applyFold(card, handle, true, null);
    };
    if (opts.modal) {
      const m = document.getElementById(opts.modal);
      if (m) {
        const mo = new MutationObserver(applySaved);
        mo.observe(m, { attributes: true, attributeFilter: ['class'] });
      }
    } else if (savedPos && typeof savedPos.x === 'number') {
      dbWinToAbsolute(card, null);
      const [x, y] = dbWinClamp(card, savedPos.x, savedPos.y);
      card.style.left = Math.round(x) + 'px';
      card.style.top = Math.round(y) + 'px';
    }
    const savedFold = persist ? dbWinLoad(persist + '::fold') : null;
    if (savedFold && savedFold.folded && handle) applyFold(card, handle, true, null);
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
  ];

  function dbWinWirePopups() {
    DB_POPUPS.forEach(([mid, cardSel, headerSel]) => {
      const modal = document.getElementById(mid);
      if (!modal) return;
      const card = cardSel ? modal.querySelector(cardSel) : modal.firstElementChild;
      if (card) dbWindowizeCard(card, { modal: mid, persist: mid, header: headerSel });
    });
    // Dynamic modals (created on demand by the batch workshop, the selection
    // batch menu, the errors panel, the identity card, the plan runner, the
    // automate history/sources pages): any fixed-inset backdrop that appears
    // later gets the same treatment, once.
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
              && (String(c.className).includes('rounded-') || c.id));
            if (card) dbWindowizeCard(card, { modal: bd.id || '', persist: bd.id || card.id || 'dyn' });
          });
        });
      });
    });
    mo.observe(document.body, { childList: true, subtree: false });
  }

  /* Wire at boot: the DOM is static by the time the script chain runs. */
  dbWinWireHud();
  dbWinWirePopups();
  window.dbWindowizeCard = dbWindowizeCard;   // for future modules
