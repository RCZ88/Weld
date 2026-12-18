/* =====================================================================
 * DesignBridge Studio - 107b-mapping-doors.js
 * THE MAPPING, AT THE DOORS + THE SETUP CARD THAT NAMES ITSELF
 *                                                (2026.12.18-2)
 *
 * "like all the prompts and features like the ones for like the
 *  mapping, for some reason its missing from the setup thing. why is
 *  it not like there on the setup now? wheres the mapping view and
 *  ability button ot configurate those?"
 *
 * The mapping (colour -> texture) existed, but nothing on SETUP said
 * the word: the Project defaults card called it "texture bindings"
 * behind a "BINDINGS..." link, and the per-asset view was titled
 * "MATERIAL SLOTS". Meanwhile the doors where prompts are born -
 * START NEW ASSET, CREATE - stated the SHAPE BUDGET that rides the
 * prompt but said nothing about the mapping that rides the very same
 * prompt. Three changes, one word:
 *
 * 1. THE SETUP CARD NAMES ITSELF. "MATERIAL SLOTS" is "MAPPING — THIS
 *    ASSET", and its header carries the doors the operator asked for:
 *    CONFIGURE DEFAULTS... (the bindings studio at the open asset's
 *    own folder scope), MAP A BATCH... (the batch mapping view) and
 *    COPY THE ASK (the mapping prompt for this asset). The per-colour
 *    rows below are unchanged - they were always the configure view.
 * 2. THE PROJECT DEFAULTS ROW says TEXTURE MAPPING / MAPPING... (was
 *    "texture bindings" / "BINDINGS..."). Same endpoint, same ladder -
 *    the operator's own vocabulary on it.
 * 3. BOTH CREATE DOORS carry a MAPPING row beside the SHAPE BUDGET:
 *    the resolved colour -> texture bindings for the folder chosen in
 *    the door (folder beats studio, the same ladder the prompt
 *    resolves), the sourcing line, and CONFIGURE... one click away -
 *    so the mapping is visible where the prompt is born, not after
 *    the wrong colours land.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* The tracks whose prompts carry a mapping. A texture IS the picture,
   * banks are recipes, flora is triangle meshes - no colour slots to
   * bind for any of them. */
  const MAPPING_TRACKS = ['auto', 'model', 'prop', 'structure'];

  /* ------------------------------------------------------------------
   * THE LADDER, CLIENT-SIDE - for a FOLDER the create doors picked,
   * not the open asset. Folder beats its ancestors beats the studio:
   * exactly the scopes_for_folder chain the server resolves for
   * prompts. Project-level defaults do not apply to a door that has
   * not chosen a project - the folder chain is the honest read.
   * ------------------------------------------------------------------ */
  function mappingScopeChain(folder) {
    const chain = [];
    const f = String(folder || '').replace(/\/+$/, '');
    if (f) {
      const segs = f.split('/');
      for (let i = segs.length; i >= 1; i--) {
        chain.push('dir:' + segs.slice(0, i).join('/'));
      }
    }
    chain.push('');                      // the studio-wide default
    return chain;                        // innermost first
  }

  async function mappingRowsFor(folder) {
    let rows = [];
    try {
      const r = await apiCall('/api/scopes', { method: 'POST', body: '{}' });
      if (r && r.ok) rows = r.settings || [];
    } catch { /* offline: the row paints its honest empty state */ }
    const byScope = {};
    rows.forEach(s => {
      if (!byScope[s.scope]) byScope[s.scope] = {};
      byScope[s.scope][s.key] = s.value;
    });
    const chain = mappingScopeChain(folder);
    let bindings = null, bindingScope = '', texScope = '';
    for (const sc of chain) {
      const here = byScope[sc] || {};
      if (bindings === null && here.slot_bindings && Object.keys(here.slot_bindings).length) {
        bindings = here.slot_bindings;
        bindingScope = sc;
      }
      if (!texScope && here.texture_scope) texScope = String(here.texture_scope);
      if (bindings !== null && texScope) break;
    }
    return { bindings: bindings || {}, bindingScope, texScope,
             set: Object.keys(bindings || {}).length > 0 };
  }

  /* ------------------------------------------------------------------
   * ONE PAINTER, BOTH DOORS - the same contract the shape budget uses
   * (106-quality-strip.js): `${prefix}-mapping` is the row/card, the
   * folder + track come from the door's own selects.
   * ------------------------------------------------------------------ */
  async function paintMappingDoor(prefix, folder, track, hideRow) {
    const row = document.getElementById(`${prefix}-mapping`);
    if (!row) return;
    const show = !hideRow && MAPPING_TRACKS.includes(String(track || 'auto').toLowerCase());
    row.classList.toggle('hidden', !show);
    row.classList.toggle('flex', show);
    if (!show) return;

    const chips = document.getElementById(`${prefix}-mapping-chips`);
    const sub = document.getElementById(`${prefix}-mapping-sub`);
    const cfg = document.getElementById(`${prefix}-mapping-cfg`);
    const { bindings, bindingScope, texScope, set } = await mappingRowsFor(folder);
    if (cfg) cfg.dataset.scope = bindingScope || '';

    if (chips) {
      const entries = Object.entries(bindings);
      chips.innerHTML = set
        ? entries.slice(0, 6).map(([hx, tex]) => `
          <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-white/[0.06] border border-white/[0.09] font-mono text-[9.5px] text-zinc-200">
            <span class="w-2.5 h-2.5 rounded-sm border border-white/25" style="background:${escapeHtml(/^#[0-9A-Fa-f]{6}$/.test(hx) ? hx : '#000')}"></span>
            ${escapeHtml(tex)}
          </span>`).join('') + (entries.length > 6
            ? `<span class="font-mono text-[9px] text-zinc-500 self-center">+${entries.length - 6} more</span>` : '')
        : `<span class="font-mono text-[9.5px] text-zinc-600">no mapping set — the new colours stay flat until one is bound</span>`;
    }
    if (sub) {
      const from = bindingScope
        ? (bindingScope.startsWith('dir:')
            ? bindingScope.slice(4) : 'the studio default')
        : 'nothing set';
      sub.textContent = set
        ? `${Object.keys(bindings).length} binding(s) · from ${from}`
        : 'nothing set — the folder and the studio both carry no default';
      sub.title = `Inner scopes override outer ones — the folder beats the studio. ${
        texScope ? `Textures are offered from ${texScope}.` : 'Textures are offered from the whole workspace.'}`;
    }
  }
  window.paintMappingDoor = paintMappingDoor;

  /* The CONFIGURE button every mapping surface shares: the bindings
   * studio (96-texbind.js) at the scope the row resolved (a folder the
   * door picked, or the open asset's own folder), then everything that
   * reads the ladder repaints. */
  function openMappingStudio(scope) {
    const use = (scope === undefined || scope === null)
      ? (getActiveProject() ? `dir:${getActiveProject().folder || ''}` : '')
      : scope;
    openTexBindModal({
      scope: use,
      onSaved: async () => {
        if (typeof loadScopedDefaults === 'function') { try { await loadScopedDefaults(); } catch {} }
        if (typeof loadAssetMeta === 'function') { try { loadAssetMeta(); } catch {} }
        if (typeof renderSlots === 'function') { try { renderSlots(); } catch {} }
        if (typeof rebuildStage === 'function') { try { rebuildStage(); } catch {} }
        refreshMappingDoors();
      },
    });
  }
  window.openMappingStudio = openMappingStudio;

  /* The door wiring: CONFIGURE opens the studio at the row's scope. */
  function wireMappingConfigure(prefix) {
    const cfg = document.getElementById(`${prefix}-mapping-cfg`);
    if (!cfg || cfg.dataset.wired === '1') return;
    cfg.dataset.wired = '1';
    cfg.addEventListener('click', () => openMappingStudio(cfg.dataset.scope));
  }

  /* ------------------------------------------------------------------
   * THE NEW ASSET MODAL - #new-mapping-card in index.html, right under
   * the SHAPE BUDGET card. Same repaint hooks the budget uses: the
   * modal's own open, its folder select, the new-folder input, the
   * track cards.
   * ------------------------------------------------------------------ */
  function newMappingFolder() {
    const sel = document.getElementById('new-design-folder-select');
    if (!sel) return '';
    if (sel.value === '__new__') {
      const nf = document.getElementById('new-design-folder');
      return (nf && nf.value || '').trim();
    }
    return (sel.value || '').trim();
  }

  function refreshNewMapping() {
    wireMappingConfigure('new');
    paintMappingDoor('new', newMappingFolder(), state.newDesignTrack || 'auto');
  }

  /* ------------------------------------------------------------------
   * THE CREATE DOOR - a compact row injected right after the budget
   * row, following #bulk-folder-select + #bulk-track. Hidden when
   * pasting finished output (no prompt is made there).
   * ------------------------------------------------------------------ */
  function bulkMappingDom() {
    let row = document.getElementById('bulk-mapping');
    if (row) return row;
    const anchor = document.getElementById('bulk-shape-budget');
    if (!anchor || !anchor.parentElement) return null;
    row = document.createElement('div');
    row.id = 'bulk-mapping';
    row.className = 'hidden items-center gap-2.5 flex-wrap px-3 py-2 rounded-xl bg-black/30 border border-white/[0.07]';
    row.setAttribute('data-desc',
      'The colour → texture mapping every prompt created in this door will carry: folder default beats the studio default. CONFIGURE… opens the bindings studio for this scope.');
    row.setAttribute('data-desc-key', 'bulk-mapping-row');
    row.innerHTML = `
      <span class="material-symbols-outlined text-[14px] text-zinc-400 shrink-0" title="The colour → texture mapping the prompts in this door will carry">grid_goldenratio</span>
      <span class="font-mono text-[9.5px] font-bold text-zinc-300 uppercase tracking-wide shrink-0">TEXTURE MAPPING</span>
      <div class="flex items-center gap-1 flex-wrap min-w-0" id="bulk-mapping-chips"></div>
      <span class="font-mono text-[9px] text-zinc-500 leading-snug flex-1 min-w-[150px]" id="bulk-mapping-sub"></span>
      <button class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9px] font-semibold text-zinc-100 tactile-btn shrink-0" id="bulk-mapping-cfg" title="Open the bindings studio: colour → texture rows and the sourcing folder for this scope">CONFIGURE…</button>`;
    anchor.parentElement.insertBefore(row, anchor.nextSibling);
    return row;
  }

  function bulkMappingFolder() {
    const sel = document.getElementById('bulk-folder-select');
    if (!sel) return '';
    if (sel.value === '__new__') {
      const nf = document.getElementById('bulk-folder');
      return (nf && nf.value || '').trim();
    }
    return (sel.value || '').trim();
  }

  function refreshBulkMapping() {
    bulkMappingDom();
    wireMappingConfigure('bulk');
    paintMappingDoor('bulk', bulkMappingFolder(),
      (document.getElementById('bulk-track') || {}).value || 'auto',
      createMode.have === true);      // pasting finished output: no prompt
  }

  function refreshMappingDoors() {
    refreshNewMapping();
    refreshBulkMapping();
    paintSetupMappingDoors();
  }
  window.refreshMappingDoors = refreshMappingDoors;

  /* ------------------------------------------------------------------
   * THE SETUP CARD'S DOORS - the three buttons in the MAPPING — THIS
   * ASSET card's header. renderSlots (39-textures-slots.js) owns the
   * card's visibility and its rows; these buttons live in the header
   * so they survive every row repaint.
   * ------------------------------------------------------------------ */
  function paintSetupMappingDoors() {
    const p = getActiveProject();
    const folder = (p && p.folder) || '';
    const scopeEl = document.getElementById('slots-defaults-scope');
    if (scopeEl) scopeEl.textContent = folder || 'the whole studio';
    const cfg = document.getElementById('slots-map-defaults');
    if (cfg && cfg.dataset.wired !== '1') {
      cfg.dataset.wired = '1';
      cfg.addEventListener('click', () => openMappingStudio(`dir:${(getActiveProject() || {}).folder || ''}`));
    }
    const batch = document.getElementById('slots-map-batch');
    if (batch && batch.dataset.wired !== '1') {
      batch.dataset.wired = '1';
      batch.addEventListener('click', () => {
        if (typeof openBatchMapping === 'function') openBatchMapping();
      });
    }
    const ask = document.getElementById('slots-map-ask');
    if (ask && ask.dataset.wired !== '1') {
      ask.dataset.wired = '1';
      ask.addEventListener('click', async () => {
        const p2 = getActiveProject();
        if (!p2) return;
        try {
          const txt = await slotmapPromptFor([p2.id]);
          await copyTextRobust(txt);
          toast('MAPPING ASK COPIED',
            'covers the open asset - paste it to your AI', 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      });
    }
  }

  /* ------------------------------------------------------------------
   * WIRING - the same observers the budget uses, so the mapping row
   * and the budget row can never disagree about which folder they
   * describe.
   * ------------------------------------------------------------------ */
  function wireMappingDoors() {
    const nd = document.getElementById('new-design-modal');
    if (nd) {
      new MutationObserver(() => { if (!nd.classList.contains('hidden')) refreshNewMapping(); })
        .observe(nd, { attributes: true, attributeFilter: ['class'] });
    }
    const ndSel = document.getElementById('new-design-folder-select');
    if (ndSel) ndSel.addEventListener('change', () => setTimeout(refreshNewMapping, 80));
    const ndNew = document.getElementById('new-design-folder');
    if (ndNew) ndNew.addEventListener('input', () => refreshNewMapping());
    document.querySelectorAll('.new-track-card').forEach(card =>
      card.addEventListener('click', () => setTimeout(refreshNewMapping, 40)));

    const bm = document.getElementById('bulk-modal');
    if (bm) {
      new MutationObserver(() => { if (!bm.classList.contains('hidden')) refreshBulkMapping(); })
        .observe(bm, { attributes: true, attributeFilter: ['class'] });
    }
    const bSel = document.getElementById('bulk-folder-select');
    if (bSel) bSel.addEventListener('change', () => setTimeout(refreshBulkMapping, 80));
    const bNew = document.getElementById('bulk-folder');
    if (bNew) bNew.addEventListener('input', () => refreshBulkMapping());
    const bTrack = document.getElementById('bulk-track');
    if (bTrack) bTrack.addEventListener('change', () => refreshBulkMapping());
    document.querySelectorAll('[data-create-have]').forEach(b =>
      b.addEventListener('click', () => setTimeout(refreshBulkMapping, 40)));

    // The SETUP card's doors paint with every render (the buttons are
    // static, the scope label is not) and once now for a late boot.
    paintSetupMappingDoors();
  }

  document.addEventListener('DOMContentLoaded', () => {
    wireMappingDoors();
    (function waitForState() {
      if (typeof state !== 'undefined' && state && state.projects) {
        refreshMappingDoors();
      } else {
        setTimeout(waitForState, 400);
      }
    })();
  });
