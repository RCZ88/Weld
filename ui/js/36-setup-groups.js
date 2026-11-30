/* =====================================================================
 * DesignBridge Studio - 36-setup-groups.js
 * SETUP, IN GROUPS - the four collapsible setup sections.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * SETUP, IN GROUPS
   * This panel was eight unrelated cards in one flat scroll - the AI
   * briefing directly above the colour palette directly above the block
   * allow-list - so finding anything meant reading all of it. The cards
   * themselves were fine; what was missing was any statement of what each
   * one governs. They are collected here by exactly that, and collapse,
   * so the panel opens as four lines rather than a wall.
   *
   * Grouping happens by moving the existing cards at runtime rather than
   * by rewriting the markup, so every control keeps its id, its listeners
   * and its render function.
   * =================================================================== */
  /* The two AI-round-trip cards (agent-card, jsonpick-card) are NOT listed
   * here: they live in the AUTOMATE surface (51-automate-panel.js moves them
   * there at load). They were listed here once, and buildSetupGroups() -
   * which runs on the first renderAll(), after every script has loaded -
   * moved them straight back out of AUTOMATE and into a SETUP group, so the
   * move silently undid itself and AUTOMATE opened without them. */
  const SETUP_GROUPS = [
    { id: 'art', label: 'ART DIRECTION', icon: 'palette',
      hint: 'Applies to everything in this project.',
      cards: ['palette-card', 'lock-card', 'defaults-card', 'style-spec-card', 'shape-card'] },
    { id: 'asset', label: 'THIS ASSET', icon: 'category',
      hint: 'Switchable per asset.',
      cards: ['track-card', 'blockshape-card', 'texintent-card', 'slots-card', 'forms-card'] },
    { id: 'bulk', label: 'LIBRARY & BULK', icon: 'inventory_2',
      hint: 'Reusable parts, and picking a set by name.',
      cards: ['reuse-card'] },
  ];

  function setupGroupsOpen() {
    const raw = state.settings.setupGroups;
    if (raw && typeof raw === 'object') return raw;
    return { ai: false, art: true, asset: true, bulk: true };
  }

  function buildSetupGroups() {
    const host = document.getElementById('setup-scroll');
    if (!host || host.dataset.grouped === '1') return;
    const open = setupGroupsOpen();
    SETUP_GROUPS.forEach(g => {
      const wrap = document.createElement('div');
      wrap.className = 'rounded-2xl border border-white/[0.07] bg-black/20 overflow-hidden';
      wrap.id = `setup-group-${g.id}`;
      wrap.innerHTML = `
        <button class="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/[0.04] tactile-btn text-left" data-setup-toggle="${g.id}">
          <span class="material-symbols-outlined text-[14px] text-zinc-400">${g.icon}</span>
          <span class="font-mono text-[11px] font-bold text-white uppercase tracking-wider">${g.label}</span>
          <span class="font-mono text-[9.5px] text-zinc-500 truncate hidden sm:inline">${g.hint}</span>
          <div class="flex-1"></div>
          <span class="font-mono text-[9.5px] text-zinc-600" data-setup-count="${g.id}"></span>
          <span class="material-symbols-outlined text-[16px] text-zinc-500 transition-transform" data-setup-caret="${g.id}">expand_more</span>
        </button>
        <div class="px-2 pb-2 space-y-2" data-setup-body="${g.id}"></div>`;
      host.appendChild(wrap);
      const body = wrap.querySelector(`[data-setup-body="${g.id}"]`);
      g.cards.forEach(cid => {
        const el = document.getElementById(cid);
        if (el) body.appendChild(el);          // moves it, listeners intact
      });
    });
    host.dataset.grouped = '1';
    host.querySelectorAll('[data-setup-toggle]').forEach(btn =>
      btn.addEventListener('click', () => {
        const id = btn.dataset.setupToggle;
        const now = setupGroupsOpen();
        now[id] = !now[id];
        state.settings.setupGroups = now;
        syncSettings({ setupGroups: now });
        renderSetupGroups();
      }));
    renderSetupGroups();
  }

  /** Open/closed, and how many controls each group is currently hiding. */
  function renderSetupGroups() {
    const open = setupGroupsOpen();
    SETUP_GROUPS.forEach(g => {
      const body = document.querySelector(`[data-setup-body="${g.id}"]`);
      const caret = document.querySelector(`[data-setup-caret="${g.id}"]`);
      const count = document.querySelector(`[data-setup-count="${g.id}"]`);
      if (!body) return;
      const live = g.cards
        .map(c => document.getElementById(c))
        .filter(el => el && !el.classList.contains('hidden'));
      body.classList.toggle('hidden', !open[g.id]);
      if (caret) caret.style.transform = open[g.id] ? 'rotate(180deg)' : 'none';
      if (count) count.textContent = open[g.id] ? '' : `${live.length}`;
      // A group whose every card is hidden for this track is itself noise.
      const wrap = document.getElementById(`setup-group-${g.id}`);
      if (wrap) wrap.classList.toggle('hidden', live.length === 0);
    });
  }

