/* =====================================================================
 * DesignBridge Studio - 110-descriptions.js
 * DESCRIPTIONS THAT SHUT UP (2026.12.18-4)
 *
 * "THE UI IS STARTING TO CLUTTER WITH SO MANY TEXT AND SHIT. CAN YOU
 *  make so that the description of a thing defaults to not show, and
 *  then when we hover on the panel, only then should it show the
 *  details of what it does. and like if we right click or do
 *  something, then it should lock the explanation panel."
 *
 * The contract, one system for every panel that explains itself:
 *
 *   - HIDDEN BY DEFAULT. An explanation is any inline block marked
 *     `.db-desc` (its own styling is kept for the pop) or any host
 *     carrying `data-desc="plain text"`. At rest neither is visible.
 *   - HOVER ON THE PANEL, IT SHOWS. Hovering the host (the card, the
 *     row, the modal body that carries data-desc) floats the
 *     explanation over the panel - absolutely positioned, so panels
 *     never jump or push content around while you read.
 *   - RIGHT-CLICK LOCKS IT OPEN. A right-click on the host pins the
 *     explanation (stays while you work, survives re-renders by key),
 *     a second right-click - or the pop's X, or Esc - unlocks. Pins
 *     persist across reloads, keyed per panel.
 *
 * No surface has to opt in twice: `data-desc` is one attribute, and a
 * `.db-desc` block inside any data-desc host is picked up as the pop's
 * content automatically. This file is behaviour only - it adds nothing
 * to the page until a host is hovered.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const DESC_POP_ID = 'db-desc-pop';
  const DESC_PIN_STORE = 'db.desc.pins.v1';

  /* A stable key per host so a pin survives the panel's every repaint:
   * authors may set data-desc-key; the fallback hashes the host's tag
   * plus the first of its description texts. */
  function descKeyOf(host) {
    if (host.dataset.descKey) return host.dataset.descKey;
    let text = '';
    const block = host.querySelector('.db-desc');
    text = block ? block.textContent : (host.dataset.desc || '');
    let h = 0;
    const s = host.tagName + '|' + String(text).trim().slice(0, 120);
    for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; }
    return 'h' + Math.abs(h).toString(36);
  }

  function pinsLoad() {
    try { return JSON.parse(localStorage.getItem(DESC_PIN_STORE) || '{}'); }
    catch { return {}; }
  }
  function pinsSave(pins) {
    try { localStorage.setItem(DESC_PIN_STORE, JSON.stringify(pins)); } catch {}
  }

  /* The one pop. Created lazily, reused for every host, repositioned on
   * each show; its content is cloned from the host's description so the
   * inline blocks stay the single source of truth. */
  let popEl = null;
  let popHost = null;
  let popPinned = false;
  let enterTimer = 0;
  let leaveTimer = 0;

  function descPop() {
    if (!popEl) {
      popEl = document.createElement('div');
      popEl.id = DESC_POP_ID;
      popEl.className = 'db-desc-pop';
      popEl.innerHTML = `
        <div class="db-desc-content"></div>
        <div class="db-desc-foot">
          <span class="db-desc-pinstate"></span>
          <span class="flex-1"></span>
          <span class="db-desc-hint">right-click to lock open</span>
          <button type="button" class="db-desc-x" title="Unlock / close" tabindex="-1">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>`;
      document.body.appendChild(popEl);
      popEl.addEventListener('mouseenter', () => { clearTimeout(leaveTimer); });
      popEl.addEventListener('mouseleave', () => { if (!popPinned) descHide(); });
      popEl.querySelector('.db-desc-x').addEventListener('click', () => descUnpin());
    }
    return popEl;
  }

  /* The content: the host's .db-desc block(s) keep their own styling in
   * the pop; a data-desc attribute is plain text, escaped. Interactive
   * elements are stripped from the clone - the pop explains, it never
   * duplicates the panel's controls. */
  function descContentFor(host) {
    const block = host.querySelector('.db-desc');
    if (block) {
      const clone = block.cloneNode(true);
      clone.querySelectorAll('button, input, select, textarea, a[href]').forEach(n => n.remove());
      return clone.innerHTML;
    }
    if (host.dataset.descHtml) return host.dataset.descHtml;
    return escapeHtml(host.dataset.desc || '');
  }

  function descPlace(host) {
    const pop = descPop();
    const r = host.getBoundingClientRect();
    const pw = Math.min(360, Math.max(220, r.width));
    const ph = pop.offsetHeight || 120;
    let x = r.left + 8;
    let y = r.bottom + 6;
    if (y + ph > window.innerHeight - 8) y = Math.max(8, r.top - ph - 6);
    if (x + pw > window.innerWidth - 8) x = Math.max(8, window.innerWidth - pw - 8);
    pop.style.left = Math.max(8, x) + 'px';
    pop.style.top = y + 'px';
    pop.style.width = pw + 'px';
  }

  function descShow(host) {
    clearTimeout(enterTimer); clearTimeout(leaveTimer);
    const key = descKeyOf(host);
    popPinned = !!pinsLoad()[key];
    if (popPinned) host.classList.add('db-desc-host-pinned');
    const pop = descPop();
    pop.querySelector('.db-desc-content').innerHTML = descContentFor(host);
    pop.querySelector('.db-desc-pinstate').textContent = popPinned ? 'LOCKED OPEN' : '';
    pop.querySelector('.db-desc-hint').textContent = popPinned
      ? 'right-click the panel to unlock' : 'right-click to lock open';
    pop.classList.add('open');
    pop.dataset.forKey = key;
    popHost = host;
    descPlace(host);
  }

  function descHide() {
    clearTimeout(enterTimer); clearTimeout(leaveTimer);
    if (popPinned) return;
    if (popEl) popEl.classList.remove('open');
    if (popHost) popHost.classList.remove('db-desc-host-pinned');
    popHost = null;
  }

  function descUnpin() {
    if (!popHost) { if (popEl) popEl.classList.remove('open'); return; }
    const key = descKeyOf(popHost);
    const pins = pinsLoad();
    delete pins[key];
    pinsSave(pins);
    popHost.classList.remove('db-desc-host-pinned');
    popPinned = false;
    if (popEl) popEl.classList.remove('open');
    popHost = null;
  }

  function descTogglePin() {
    if (!popHost) return;
    const key = descKeyOf(popHost);
    const pins = pinsLoad();
    if (pins[key]) {
      descUnpin();
    } else {
      pins[key] = 1;
      pinsSave(pins);
      popPinned = true;
      popHost.classList.add('db-desc-host-pinned');
      if (popEl) {
        popEl.querySelector('.db-desc-pinstate').textContent = 'LOCKED OPEN';
        popEl.querySelector('.db-desc-hint').textContent = 'right-click the panel to unlock';
      }
    }
  }

  /* The host walk: from the pointer target outward, the first panel that
   * explains itself wins - a data-desc / data-desc-html attribute, or a
   * hidden .db-desc block inside it. Innermost first, so a row inside a
   * card can carry its own note while the card carries the card's. */
  function descHostFrom(target) {
    let el = target && target.closest ? target : null;
    if (!el || el.nodeType !== 1) return null;
    while (el && el !== document.body) {
      if (el.hasAttribute('data-desc') || el.hasAttribute('data-desc-html')) return el;
      // A hidden block counts only when this element is its DIRECT
      // parent - otherwise a distant .db-desc somewhere deep inside a
      // rail would turn the whole rail into one giant host.
      if (el.querySelector(':scope > .db-desc')) return el;
      el = el.parentElement;
    }
    return null;
  }

  /* Delegated wiring: one mouseover/mouseout/contextmenu listener set on
   * document covers every panel that ever renders, re-renders or is
   * created later - no per-panel setup, no observers to keep alive. */
  document.addEventListener('mouseover', e => {
    if (e.target.closest && e.target.closest('.db-desc-pop')) return;
    const host = descHostFrom(e.target);
    if (!host || host === popHost) return;
    clearTimeout(leaveTimer);
    clearTimeout(enterTimer);
    enterTimer = setTimeout(() => descShow(host), 140);
  });
  document.addEventListener('mouseout', e => {
    if (e.target.closest && e.target.closest('.db-desc-pop')) return;
    const host = descHostFrom(e.target);
    if (!host || host !== popHost) return;
    const to = e.relatedTarget;
    if (to && (to.closest ? descHostFrom(to) === host : false)) return;
    if (to && to.closest && to.closest('.db-desc-pop')) return;
    clearTimeout(enterTimer);
    leaveTimer = setTimeout(() => descHide(), 120);
  });
  document.addEventListener('contextmenu', e => {
    if (e.target.closest && e.target.closest('.db-desc-pop')) return;
    const host = descHostFrom(e.target);
    if (!host) return;
    const t = e.target;
    if (t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault();
    if (popHost !== host) descShow(host);
    descTogglePin();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && popEl && popEl.classList.contains('open')) {
      if (popPinned) descUnpin(); else descHide();
    }
  });
  window.addEventListener('resize', () => { if (popHost && !popPinned) descHide(); });
  window.addEventListener('scroll', () => { if (popHost && !popPinned) descHide(); }, true);

  window.dbDescriptions = {
    /** Currently pinned keys (read-only copy). */
    pinned: () => Object.keys(pinsLoad()),
    /** Force-open a host's pop (for proofs and keyboard users). */
    showFor: sel => { const h = document.querySelector(sel); if (h) descShow(h); return !!h; },
    hide: () => descHide(),
    unpinAll: () => { pinsSave({}); if (popHost) popHost.classList.remove('db-desc-host-pinned'); popHost = null; popPinned = false; if (popEl) popEl.classList.remove('open'); },
  };
