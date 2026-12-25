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
      cards: ['track-card', 'blockshape-card', 'texintent-card', 'slots-card', 'forms-card', 'botany-card', 'botany-card'] },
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
    // With every card in its group, give each one its own minimize toggle.
    buildCardMinimizes();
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
    // (2026.12.23-7) the sequences block below these groups states its
    // count too - see seqSetupHeaderPaint.
    seqSetupHeaderPaint();
  }

  /* =====================================================================
   * (2026.12.23-7) THE SEQUENCES COUNT IN THE SETUP CARD HEADER.
   * "MAKE SURE THAT THE SEQUENTIAL ANIMATION FEATURE ... WE CAN SEE IT
   * AND IT'S PART OF THE MODEL THING." The block itself (rows, PLAY,
   * the ask and the paste doors) lives in 111-anim-combos.js, but its
   * header only ever said the word ANIMATION COMBOS - never how many
   * the asset actually has. The header now carries an honest count
   * chip (SEQUENCES · n) beside the title, painted from the same
   * state.animCombos every row reads, refreshed by renderSetupGroups
   * and by paintComboCard (111 calls the window hook after every
   * save/paste/batch/delete). At zero the chip hides and the rows'
   * empty state speaks instead - "No sequences yet - ... COPY THE ASK
   * ..." - so the card never shows a number it cannot prove.
   * =================================================================== */
  function seqSetupHeaderPaint() {
    const card = document.getElementById('combo-card');
    if (!card) return;
    const head = card.firstElementChild;
    if (!head) return;
    let chip = document.getElementById('combo-card-seqcount');
    if (!chip) {
      // Created once, after the sub line, inside the card's header row -
      // the markup itself is index.html's, and it is not edited here.
      chip = document.createElement('span');
      chip.id = 'combo-card-seqcount';
      chip.className = 'px-1.5 py-0.5 rounded-full bg-violet-400/10 border border-violet-400/25 font-mono text-[9px] font-bold text-violet-200 shrink-0 whitespace-nowrap';
      head.appendChild(chip);
    }
    const n = Array.isArray(state.animCombos) ? state.animCombos.length : 0;
    if (n > 0) {
      chip.textContent = `SEQUENCES · ${n}`;
      chip.title = `${n} named chain${n === 1 ? '' : 's'} of this asset's clips - PLAY from the rows below, from the stage-bar SEQUENCES chip, or from the identity card.`;
      chip.classList.remove('hidden');
    } else {
      chip.classList.add('hidden');
    }
  }
  window.__seqSetupCountPaint = seqSetupHeaderPaint;

  /* =====================================================================
   * PER-CARD MINIMIZE
   * The groups fold as a whole, but the STYLE LOCK and STYLE SPEC cards
   * carry long bodies — the lock text itself, then the parsed palette and
   * rules under it — that are worth hiding on their own without folding
   * the whole ART DIRECTION group away. Every setup card gets a "–" in
   * its header; the folded state persists in settings like the group
   * state does, so the panel opens the way you left it.
   * =================================================================== */
  const CARD_MIN_KEYS = [
    'palette-card', 'lock-card', 'defaults-card', 'style-spec-card', 'shape-card',
    'track-card', 'blockshape-card', 'texintent-card', 'slots-card', 'forms-card', 'botany-card',
    'reuse-card',
  ];

  function setupCardsFolded() {
    const raw = state.settings.setupCards;
    if (raw && typeof raw === 'object') return raw;
    return {};
  }

  function buildCardMinimizes() {
    CARD_MIN_KEYS.forEach(cid => {
      const card = document.getElementById(cid);
      // Re-run safe: the wrapper and the button are added exactly once.
      if (!card || card.dataset.minWired === '1') return;
      const head = card.firstElementChild;
      if (!head || head.tagName !== 'DIV') return;
      // Everything after the header moves into one body div, so folding
      // the card is a single class toggle however many controls it holds.
      // Ids do not change, so every render function keeps finding its
      // elements — they are only re-parented, exactly like the group
      // collector re-parents the cards themselves.
      const body = document.createElement('div');
      body.className = 'flex flex-col gap-2.5';
      body.dataset.cardBody = cid;
      while (card.children.length > 1) body.appendChild(card.children[1]);
      card.appendChild(body);
      const btn = document.createElement('button');
      btn.className = 'w-5 h-5 shrink-0 rounded-md bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center text-zinc-500 hover:text-white tactile-btn';
      btn.dataset.cardMin = cid;
      btn.title = 'Minimize this card';
      btn.innerHTML = '<span class="material-symbols-outlined text-[13px]">remove</span>';
      btn.addEventListener('click', () => {
        const now = setupCardsFolded();
        now[cid] = !now[cid];
        state.settings.setupCards = now;
        syncSettings({ setupCards: now });
        renderCardMinimizes();
      });
      head.appendChild(btn);
      card.dataset.minWired = '1';
    });
    renderCardMinimizes();
  }

  function renderCardMinimizes() {
    const folded = setupCardsFolded();
    CARD_MIN_KEYS.forEach(cid => {
      const card = document.getElementById(cid);
      if (!card || card.dataset.minWired !== '1') return;
      const body = card.querySelector(`[data-card-body="${cid}"]`);
      const btn = card.querySelector(`[data-card-min="${cid}"]`);
      if (body) body.classList.toggle('hidden', !!folded[cid]);
      if (btn) {
        const ic = btn.querySelector('span');
        if (ic) ic.textContent = folded[cid] ? 'add' : 'remove';
        btn.title = folded[cid] ? 'Show this card\'s details' : 'Minimize this card';
      }
    });
  }

