/* =====================================================================
 * DesignBridge Studio - 106-quality-strip.js
 * THE SHAPE BUDGET, AT THE DOORS WHERE PROMPTS ARE MADE
 *                                            (re-homed 2026.12.17-4)
 *
 * "why is the complexity here, right? It is on the top bar. Why is it
 *  not on like some sort of edit control panel? ... the configuration
 *  should be when we make the prompt. So those complexity stuff and
 *  stuff related to the setup should be put on the part where it's
 *  actually going to matter, which is when we're generating the prompt
 *  or when we're pasting the prompt - for example, on the new asset,
 *  batch asset and so on."
 *
 * The 12.16-7 header strip (CX 1-5 + WT beside the search bar) is GONE
 * from the bar. The same controls, reading and writing the SAME scope
 * ladder (/api/shape/controls, /api/scopes/set on dir:<folder>), now
 * live where the budget is spent:
 *
 *   - the NEW ASSET modal's SHAPE BUDGET card (#new-shape-budget in
 *     index.html), synced to the folder picked in the modal - so a
 *     brand-new asset's prompt is born under the budget it will use;
 *   - the CREATE door's compact budget row (injected beside the two
 *     questions in #bulk-modal), synced to the batch's own folder
 *     select - batch prompts carry the budget too;
 *   - the SETUP shape card and the SCOPE & BATCH window keep their full
 *     versions (they were always there) - one source of truth, four
 *     doors, none of them the top bar.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const QUALITY = { cx: 5, watertight: true, winner: 'studio default', folder: '' };

  /** The tracks whose prompts spend a parts budget. Textures are
   *  pictures, banks are recipes - no CX for them. */
  const SHAPE_TRACKS = ['auto', 'model', 'prop', 'structure', 'flora'];

  function qualityFolder() {
    const p = getActiveProject();
    return (p && p.folder) || '';
  }

  /* ------------------------------------------------------------------
   * THE CARD PAINTER - one implementation, both doors.
   * ------------------------------------------------------------------ */
  async function paintShapeBudgetCard(prefix, folder, track) {
    const card = document.getElementById(`${prefix}-budget`);
    if (!card) return;
    const show = SHAPE_TRACKS.includes(String(track || 'auto').toLowerCase());
    card.classList.toggle('hidden', !show);
    card.classList.toggle('flex', show);
    if (!show) return;
    // read the ladder for THIS folder (not the active asset's - the
    // create doors pick their own destination)
    let shape = { default_complexity: 5, require_watertight: true };
    let winner = 'studio default';
    let maxParts = 96;
    try {
      const res = await apiCall(`/api/shape/controls?folder=${encodeURIComponent(folder || '')}`);
      if (res && res.ok && res.shape) {
        shape = res.shape;
        winner = res.winner || 'studio default';
        maxParts = res.shape.max_parts || 96;
        QUALITY.cx = shape.default_complexity || 5;
        QUALITY.watertight = shape.require_watertight !== false;
      }
    } catch { /* offline: the defaults stand, the ladder still paints */ }
    const cxHost = document.getElementById(`${prefix}-cx`);
    if (cxHost) {
      cxHost.innerHTML = [1, 2, 3, 4, 5].map(n => `
        <button data-cx="${n}" class="${n <= (shape.default_complexity || 5) ? 'cx-on' : ''}"
          title="Complexity ${n} of 5 — up to ${Math.round(maxParts * n / 5)} parts">${n}</button>`).join('');
      cxHost.querySelectorAll('[data-cx]').forEach(b =>
        b.addEventListener('click', () =>
          setBudget(folder, { default_complexity: parseInt(b.dataset.cx, 10),
            max_complexity: Math.max(parseInt(b.dataset.cx, 10), 5) },
          `COMPLEXITY ${b.dataset.cx} OF 5`,
          folder ? `${folder}/ now defaults new work to this budget` : 'the studio default is now this budget')
            .then(() => paintShapeBudgetCard(prefix, folder, track))));
    }
    const wt = document.getElementById(`${prefix}-wt`);
    if (wt) {
      wt.textContent = shape.require_watertight !== false ? 'WT' : 'WT·OFF';
      wt.classList.toggle('wt-on', shape.require_watertight !== false);
      wt.onclick = () => setBudget(folder, { require_watertight: shape.require_watertight === false },
        shape.require_watertight === false ? 'WATERTIGHT ON' : 'WATERTIGHT OFF',
        folder ? `scoped to ${folder}` : 'scoped to the whole studio')
          .then(() => paintShapeBudgetCard(prefix, folder, track));
    }
    const scopeEl = document.getElementById(`${prefix}-scope`);
    if (scopeEl) scopeEl.textContent = winner;
    const noteEl = document.getElementById(`${prefix}-note`);
    if (noteEl) noteEl.textContent =
      `CX ${shape.default_complexity || 5} of 5 — up to ${maxParts} parts · watertight ${shape.require_watertight !== false ? 'required' : 'off'} · governing scope: ${winner}`;
  }
  window.paintShapeBudgetCard = paintShapeBudgetCard;

  /* The write door - the same /api/scopes/set the SETUP card and the
   * scope window use, aimed at the create door's chosen folder. */
  async function setBudget(folder, patch, title, sub) {
    const scope = folder ? `dir:${folder}` : '';
    try {
      await apiCall('/api/scopes/set', {
        method: 'POST',
        body: JSON.stringify({ scope, key: 'shape_controls', value: patch }),
      });
      toast(title || 'SHAPE BUDGET SET',
        sub || (folder ? `scoped to ${folder}` : 'scoped to the whole studio'), 'ok');
      // every surface that reads the ladder repaints so they agree
      if (typeof renderScopedDefaults === 'function') { try { renderScopedDefaults(); } catch {} }
      if (typeof refreshPromptPreview === 'function') { try { refreshPromptPreview(); } catch {} }
      return true;
    } catch (err) {
      toast('BUDGET NOT SET', err.message, 'err');
      return false;
    }
  }

  /* ------------------------------------------------------------------
   * THE NEW ASSET MODAL's card follows the modal's own folder + track.
   * ------------------------------------------------------------------ */
  function newShapeFolder() {
    const sel = document.getElementById('new-design-folder-select');
    if (!sel) return '';
    if (sel.value === '__new__') {
      const nf = document.getElementById('new-design-folder');
      return (nf && nf.value || '').trim();
    }
    return (sel.value || '').trim();
  }

  function refreshNewShapeBudget() {
    paintShapeBudgetCard('new-shape', newShapeFolder(), state.newDesignTrack || 'auto');
  }

  /* ------------------------------------------------------------------
   * THE CREATE DOOR (bulk modal) - a compact budget row injected right
   * under the two questions, following #bulk-folder-select + #bulk-track.
   * ------------------------------------------------------------------ */
  function bulkShapeDom() {
    // NOTE: the row's id is `bulk-shape-budget` - the `-budget` suffix is
    // the contract paintShapeBudgetCard(prefix) looks for (`${prefix}-budget`),
    // the same shape as the NEW ASSET modal's #new-shape-budget card.
    let row = document.getElementById('bulk-shape-budget');
    if (row) return row;
    const anchor = document.getElementById('bulk-steps');
    if (!anchor || !anchor.parentElement) return null;
    row = document.createElement('div');
    row.id = 'bulk-shape-budget';
    row.className = 'hidden items-center gap-2.5 flex-wrap px-3 py-2 rounded-xl bg-black/30 border border-white/[0.07]';
    row.innerHTML = `
      <span class="material-symbols-outlined text-[14px] text-zinc-400 shrink-0" title="The shape budget the prompts in this door will carry">straighten</span>
      <span class="font-mono text-[9.5px] font-bold text-zinc-300 uppercase tracking-wide shrink-0">SHAPE BUDGET</span>
      <div class="shape-budget-cx" id="bulk-shape-cx"></div>
      <button class="shape-budget-wt" id="bulk-shape-wt" title="Watertight requirement for this folder's scope">WT</button>
      <span class="font-mono text-[9px] text-zinc-500 leading-snug flex-1 min-w-[170px]" id="bulk-shape-note"></span>
      <span class="font-mono text-[9px] text-zinc-500 shrink-0" id="bulk-shape-scope"></span>`;
    anchor.parentElement.insertBefore(row, anchor.nextSibling);
    return row;
  }

  function bulkShapeFolder() {
    const sel = document.getElementById('bulk-folder-select');
    if (!sel) return '';
    if (sel.value === '__new__') {
      const nf = document.getElementById('bulk-folder');
      return (nf && nf.value || '').trim();
    }
    return (sel.value || '').trim();
  }

  function refreshBulkShapeBudget() {
    bulkShapeDom();
    const trackSel = document.getElementById('bulk-track');
    const track = trackSel ? trackSel.value : 'auto';
    const row = document.getElementById('bulk-shape-budget');
    if (row) {
      // pasting finished output: no prompt is made here, so the budget
      // question is not asked. (The track half of the visibility rule
      // lives in paintShapeBudgetCard, which owns the `-budget` card.)
      const hideForPaste = createMode.have === true;
      if (hideForPaste) {
        row.classList.add('hidden');
        row.classList.remove('flex');
      }
      row.dataset.pasteMode = hideForPaste ? '1' : '';
    }
    paintShapeBudgetCard('bulk-shape', bulkShapeFolder(), track);
  }
  window.refreshBulkShapeBudget = refreshBulkShapeBudget;

  /* ------------------------------------------------------------------
   * WIRING - both doors repaint when they open and when their folder or
   * track moves. The modals are opened by 17-wiring (openNewDesign) and
   * 22-bulk-create (openBulk); the repaints hook the same events those
   * files already fire: the modal's own classList change, the folder
   * selects' change events, the track cards' clicks.
   * ------------------------------------------------------------------ */
  function wireShapeBudgetDoors() {
    // the NEW ASSET modal: paint when it opens (a MutationObserver on
    // its hidden class - one observer, no edits inside 17-wiring), and
    // whenever its folder or track moves
    const nd = document.getElementById('new-design-modal');
    if (nd) {
      new MutationObserver(() => { if (!nd.classList.contains('hidden')) refreshNewShapeBudget(); })
        .observe(nd, { attributes: true, attributeFilter: ['class'] });
    }
    const ndSel = document.getElementById('new-design-folder-select');
    if (ndSel) ndSel.addEventListener('change', () => setTimeout(refreshNewShapeBudget, 60));
    const ndNew = document.getElementById('new-design-folder');
    if (ndNew) ndNew.addEventListener('input', () => refreshNewShapeBudget());
    document.querySelectorAll('.new-track-card').forEach(card =>
      card.addEventListener('click', () => setTimeout(refreshNewShapeBudget, 30)));

    // the CREATE door: same treatment
    const bm = document.getElementById('bulk-modal');
    if (bm) {
      new MutationObserver(() => { if (!bm.classList.contains('hidden')) refreshBulkShapeBudget(); })
        .observe(bm, { attributes: true, attributeFilter: ['class'] });
    }
    const bSel = document.getElementById('bulk-folder-select');
    if (bSel) bSel.addEventListener('change', () => setTimeout(refreshBulkShapeBudget, 60));
    const bNew = document.getElementById('bulk-folder');
    if (bNew) bNew.addEventListener('input', () => refreshBulkShapeBudget());
    const bTrack = document.getElementById('bulk-track');
    if (bTrack) bTrack.addEventListener('change', () => refreshBulkShapeBudget());
    document.querySelectorAll('[data-create-have]').forEach(b =>
      b.addEventListener('click', () => setTimeout(refreshBulkShapeBudget, 30)));
  }

  document.addEventListener('DOMContentLoaded', () => {
    wireShapeBudgetDoors();
    // the CREATE door may already be open (a restored session paints
    // late) - poll lightly until state exists, then stop.
    (function waitForState() {
      if (typeof state !== 'undefined' && state && state.projects) {
        refreshBulkShapeBudget();
        // the active folder is not the create doors' business, but the
        // SETUP card repaint hook below keeps every reader in agreement
        // when a budget write lands from anywhere.
      } else {
        setTimeout(waitForState, 400);
      }
    })();
  });
