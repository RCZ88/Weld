/* =====================================================================
 * DesignBridge Studio - 03b-combo.js
 * THE UNIVERSAL SEARCHABLE DROPDOWN (dbComboSelect)
 *
 * "Native <select> dropdowns cannot be typed into to filter long lists,
 *  and look inconsistent across drop-down and drop-up positions."
 *
 * One lightweight component, progressively enhancing the studio's
 * dropdowns (folder paths, animation clips, plan/world action types,
 * tracks, sorting, materials):
 *
 *   - TYPE-TO-FILTER: typing narrows the list live (substring first,
 *     then a fuzzy subsequence match), with the matched characters
 *     highlighted so you can see WHY a row matched;
 *   - KEYBOARD: ArrowUp / ArrowDown move, Enter picks, Esc closes,
 *     Tab picks and moves on - the menu never traps you;
 *   - SMART VIEWPORT FLIP: the menu opens downward when there is room
 *     and upward when there is not, so it never clips off-screen;
 *   - CONSISTENT STYLE: the studio's frosted dark glass, on every
 *     modal and sidebar panel, from one place.
 *
 * Usage:
 *   dbComboSelect(selectEl, opts)      // enhance an existing <select>
 *   dbComboSelect.auto()               // re-scan the DOM for new selects
 *
 * The original <select> stays in the DOM (hidden) as the source of
 * truth: options are read live at open time (so re-rendered option
 * lists always show), and picking sets select.value + fires a real
 * 'change' event, so every existing listener keeps working untouched.
 * Selects can opt out with data-combo="off" (or multi/size selects are
 * never enhanced).
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const COMBO_MARKER = 'data-combo-live';

  /* ------------------------------------------------------------------ *
   * The filter: substring matches rank first, then fuzzy subsequences.
   * Both are case-insensitive; the highlight spans carry the matched
   * characters so the row says WHY it matched.
   * ------------------------------------------------------------------ */
  function comboFilter(haystack, needle) {
    const hay = String(haystack || '').toLowerCase();
    const nd = String(needle || '').toLowerCase().trim();
    if (!nd) return { score: 0, marks: [] };
    const idx = hay.indexOf(nd);
    if (idx >= 0) {
      const marks = [];
      for (let i = idx; i < idx + nd.length; i++) marks.push(i);
      return { score: -1000 - idx, marks };        // exact substring wins
    }
    // fuzzy: every needle char in order
    let hi = 0, marks = [], missed = 0;
    for (const ch of nd) {
      const at = hay.indexOf(ch, hi);
      if (at < 0) { missed++; continue; }
      marks.push(at);
      hi = at + 1;
    }
    if (missed) return null;                        // not all chars found
    return { score: -marks.length * 10 + missed, marks };
  }

  function comboEscape(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ------------------------------------------------------------------ *
   * The component.
   * ------------------------------------------------------------------ */
  function dbComboSelect(selectOrContainer, opts = {}) {
    const sel = (typeof selectOrContainer === 'string')
      ? document.querySelector(selectOrContainer)
      : selectOrContainer;
    if (!sel || sel.tagName !== 'SELECT') return null;
    if (sel.hasAttribute(COMBO_MARKER)) return sel.__dbCombo;
    if (sel.multiple || (sel.size && sel.size > 1)) return null;   // native is right there
    if (sel.dataset.combo === 'off') return null;

    const placeholder = opts.placeholder
      || sel.dataset.comboPlaceholder || '\u2014 select \u2014';

    /* The wrapper replaces the select's own footprint. The select stays,
     * hidden, directly beside it - one DOM move, zero logic duplicated. */
    const wrap = document.createElement('div');
    wrap.className = 'dbcombo';
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.classList.add('dbcombo-native');
    sel.setAttribute(COMBO_MARKER, '1');
    sel.tabIndex = -1;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dbcombo-btn';
    btn.innerHTML = `<span class="dbcombo-value"></span>
      <span class="material-symbols-outlined dbcombo-caret">expand_more</span>`;
    wrap.appendChild(btn);

    const menu = document.createElement('div');
    // Hidden by the stylesheet's own default (display:none), shown by
    // .open - NEVER by removing a utility class another stylesheet may
    // out-cascade (the 2026.12.4-10 always-open menu bug).
    menu.className = 'dbcombo-menu';
    menu.innerHTML = `
      <div class="dbcombo-search-wrap">
        <span class="material-symbols-outlined dbcombo-search-icon">search</span>
        <input class="dbcombo-search" type="text" spellcheck="false"
          autocomplete="off" placeholder="type to filter..."/>
      </div>
      <div class="dbcombo-list" role="listbox"></div>`;
    wrap.appendChild(menu);

    const valueEl = btn.querySelector('.dbcombo-value');
    const searchEl = menu.querySelector('.dbcombo-search');
    const listEl = menu.querySelector('.dbcombo-list');

    const state = { open: false, rows: [], active: -1, restoredScroll: 0 };

    function currentText() {
      const opt = sel.options[sel.selectedIndex];
      return opt ? opt.textContent : '';
    }

    function paintValue() {
      valueEl.textContent = currentText() || placeholder;
      valueEl.classList.toggle('dbcombo-placeholder', !currentText());
    }

    function closeMenu(focusBtn) {
      state.open = false;
      state.rows = [];
      state.active = -1;
      menu.classList.remove('open', 'drop-up', 'hidden');
      if (focusBtn) btn.focus();
    }

    /* The smart flip: measure where the button sits and open the menu
     * where it fits - downward by default, upward near the bottom. */
    function openMenu() {
      state.open = true;
      searchEl.value = '';
      buildRows('');
      menu.classList.add('open');
      menu.classList.remove('hidden');
      const r = btn.getBoundingClientRect();
      const downRoom = window.innerHeight - r.bottom;
      menu.classList.toggle('drop-up', downRoom < 240 && r.top > downRoom);
      // position: the wrapper is the anchor (may be inside a scrolling
      // modal), so the menu is absolutely placed under/over the button.
      const wrapR = wrap.getBoundingClientRect();
      menu.style.left = '0px';
      menu.style.width = Math.max(wrapR.width, 120) + 'px';
      if (menu.classList.contains('drop-up')) {
        menu.style.bottom = 'calc(100% + 4px)';
        menu.style.top = 'auto';
      } else {
        menu.style.top = 'calc(100% + 4px)';
        menu.style.bottom = 'auto';
      }
      searchEl.focus();
      searchEl.select();
    }

    function buildRows(filter) {
      const items = [];
      for (const opt of sel.options) {
        if (opt.disabled && !opt.value) continue;
        const m = comboFilter(opt.textContent, filter);
        if (m) items.push({ opt, ...m });
      }
      items.sort((a, b) => a.score - b.score);
      state.rows = items;
      state.active = items.length ? 0 : -1;
      if (!items.length) {
        listEl.innerHTML = `<div class="dbcombo-empty">nothing matches \u201C${comboEscape(filter)}\u201D</div>`;
        return;
      }
      listEl.innerHTML = items.map((it, i) => {
        const txt = String(it.opt.textContent || '');
        const marks = new Set(it.marks || []);
        const html = [...txt].map((ch, ci) =>
          marks.has(ci) ? `<b class="dbcombo-mark">${comboEscape(ch)}</b>`
                        : comboEscape(ch)).join('');
        return `<button type="button" class="dbcombo-option"
            role="option" data-i="${i}">
            <span class="dbcombo-opt-text">${html}</span></button>`;
      }).join('');
      listEl.querySelectorAll('.dbcombo-option').forEach(b =>
        b.addEventListener('mousedown', e => {
          // mousedown beats the input's blur; click would lose the race
          e.preventDefault();
          pick(+b.dataset.i);
        }));
      paintActive();
    }

    function paintActive() {
      listEl.querySelectorAll('.dbcombo-option').forEach((b, i) => {
        const on = i === state.active;
        b.classList.toggle('active', on);
        if (on) b.scrollIntoView({ block: 'nearest' });
      });
    }

    function pick(i) {
      const it = state.rows[i];
      if (!it) return;
      sel.value = it.opt.value;
      paintValue();
      closeMenu(true);
      // A REAL change event, so every listener already written for the
      // native select keeps working without knowing the combo exists.
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      if (typeof opts.onChange === 'function') opts.onChange(it.opt.value, it.opt);
    }

    function move(dir) {
      if (!state.rows.length) return;
      state.active = Math.max(0, Math.min(state.rows.length - 1, state.active + dir));
      paintActive();
    }

    btn.addEventListener('click', () => {
      if (state.open) closeMenu(true);
      else {
        // Re-read the options at every open: hosts that rebuild option
        // lists stay in sync without re-enhancing.
        openMenu();
      }
    });
    btn.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!state.open) openMenu();
      }
    });
    searchEl.addEventListener('input', () => buildRows(searchEl.value));
    searchEl.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (state.active >= 0) pick(state.active); }
      else if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
      else if (e.key === 'Tab') { if (state.active >= 0) pick(state.active); }
    });
    searchEl.addEventListener('blur', () => {
      // A mousedown on an option preventDefault()s, so a real blur here
      // means the user clicked away - close politely.
      setTimeout(() => { if (!state.open) return; closeMenu(false); }, 120);
    });
    document.addEventListener('pointerdown', e => {
      if (state.open && !wrap.contains(e.target)) closeMenu(false);
    });
    window.addEventListener('resize', () => { if (state.open) closeMenu(false); });
    sel.addEventListener('change', paintValue);      // programmatic sets
    paintValue();

    const api = { open: openMenu, close: () => closeMenu(true), refresh: paintValue, sel };
    sel.__dbCombo = api;
    return api;
  }

  /* ------------------------------------------------------------------ *
   * Progressive enhancement: the studio's dropdowns get the combo when
   * they appear. A MutationObserver picks up freshly rendered selects
   * (most hosts rebuild their DOM on every paint), and the explicit
   * classes below decide which ones are worth enhancing:
   *   .ds-select          the studio's standard styled dropdown
   *   [data-combo]        any select that asks for it explicitly
   * Never: multi/size selects, data-combo="off".
   * ------------------------------------------------------------------ */
  const COMBO_SELECTOR = 'select.ds-select, select[data-combo]';

  function dbComboAutoEnhance(root) {
    (root || document).querySelectorAll(COMBO_SELECTOR).forEach(s => {
      if (!s.parentNode || s.parentNode.classList.contains('dbcombo')) {
        if (s.hasAttribute(COMBO_MARKER)) return;    // already inside
      }
      try { dbComboSelect(s); } catch { /* enhancement is optional */ }
    });
  }

  (function bootComboObserver() {
    dbComboAutoEnhance(document);
    const obs = new MutationObserver(() => dbComboAutoEnhance(document));
    obs.observe(document.body, { childList: true, subtree: true });
  })();

  window.dbComboSelect = dbComboSelect;
