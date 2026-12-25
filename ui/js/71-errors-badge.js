/* =====================================================================
 * DesignBridge Studio - 71-errors-badge.js
 * THE LIBRARY'S ERROR CENSUS - who is failing, counted at every scope.
 *                                            (re-homed 2026.12.17-4)
 *
 * THE ONE-PILL RULE (this round): the top bar used to carry THREE
 * separate error indicators - the open asset's status pill, the
 * studio-wide ERRORS badge (this file), and the error center's RUNTIME
 * pill. "we have three separate fucking errors on the top navigation
 * bar... it doesn't fit." The scopes are real, the pills were not:
 *
 *   RUNTIME  - UI/script errors      → the ONE errors pill + drawer
 *                                       (99-error-center.js), which
 *                                       counts them together;
 *   LIBRARY  - failing head          → same ONE pill and drawer (the
 *              revisions               LIBRARY section), PLUS a quiet
 *                                       red dot on the project button
 *                                       (this file) - "the project
 *                                       error needs to be put at the
 *                                       project stuff";
 *   ASSET    - the open asset's own  → the status pill standing with
 *              compile errors          the asset's name (15-render.js)
 *                                       and the drawer's THIS ASSET
 *                                       section.
 *
 * What survives here: the CENSUS. /api/errors is still read, throttled,
 * on every repaint; ERRS.total / ERRS.assets / ERRS.folders still feed
 * everything - the project dot, the one pill's count, the drawer's
 * LIBRARY section, and the fix rounds (FIX FOLDER / FIX EVERYTHING,
 * which are bwOpen('fix') doors exactly as before).
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const ERRS = { total: -1, assets: [], folders: [], scenes: [], at: 0 };

  /* The project button's red dot - the LIBRARY-scoped half of the error
   * picture, painted where "which project, and is it healthy" is asked.
   * Quiet: a pip on the folder icon, no count, no pill. The count and
   * the fix rounds are one click away in the errors pill's drawer. */
  function paintProjectDot() {
    const dot = document.getElementById('top-project-dot');
    if (!dot) return;
    const n = Math.max(0, ERRS.total);
    dot.classList.toggle('dot-on', n > 0);
    if (n > 0) {
      dot.title = `${n} failing head revision${n === 1 ? '' : 's'} in this library — the ERRORS pill beside the search has the per-folder counts and the fix rounds`;
    }
  }

  async function refreshErrorsBadge(force) {
    if (!API.LIVE) return;
    // Throttled: the census follows the library, it does not need to win
    // a race with it. 12s, or forced when the drawer opens.
    const now = Date.now();
    if (!force && now - ERRS.at < 12000) return;
    ERRS.at = now;
    try {
      const r = await apiCall('/api/errors', { method: 'GET' }, true);
      ERRS.total = r.total || 0;
      ERRS.assets = r.assets || [];
      ERRS.folders = r.folders || [];
      // (2026.12.23-9) THE SCENE ROLLUP rides the census: "the ai should
      // be able to see the groupings of the errors from which scene" - the
      // error center's COPY THE LIST folds by it, and the errors op
      // serves the same rows to the AI.
      ERRS.scenes = r.scenes || [];
    } catch { return; }
    paintProjectDot();
    // The ONE pill (99-error-center.js) counts runtime + library
    // together, and its drawer's LIBRARY section reads this census -
    // repaint both so the number the operator sees is the truth.
    if (window.errorCenter) { try { window.errorCenter.paint(); } catch {} }
  }
  window.refreshErrorsBadge = refreshErrorsBadge;

  /** The old standalone errors panel is GONE - its per-folder/per-asset
   *  census lives in the error center drawer's LIBRARY section now.
   *  Every door that used to open the panel (the window registry, the
   *  command palette) opens the ONE drawer instead. */
  function openErrorsPanel() {
    if (window.errorCenter) { window.errorCenter.open(); return; }
    refreshErrorsBadge(true);
  }
  window.openErrorsPanel = openErrorsPanel;

  /* The census follows the library: every full repaint re-checks it
   * (throttled), so a compile that breaks something turns the dot red
   * and the pill's count up without anyone asking. The same repaint
   * refreshes the provenance map the revision rail reads its 'Ⓐ by
   * <model>' chips from. */
  const PROV = { byAsset: {}, at: 0 };
  async function refreshProvenanceMap() {
    if (!API.LIVE) return;
    const now = Date.now();
    if (now - PROV.at < 45000) return;
    PROV.at = now;
    try {
      const r = await apiCall('/api/sources', { method: 'GET' }, true);
      const map = {};
      ((r.assets || []).forEach(a => { map[a.id] = a.sources || []; }));
      PROV.byAsset = map;
    } catch { /* the chips are optional decoration */ }
  }

  /** Which AI's stamp was active when a revision landed: the latest
   *  provenance entry at or before that moment (the one before it,
   *  when the moment precedes them all - a revision older than every
   *  stamp belongs to nobody). */
  function provenanceAt(pid, createdAt) {
    const rows = PROV.byAsset[pid];
    if (!rows || !rows.length || !createdAt) return null;
    const t = String(createdAt);
    let best = null;
    rows.forEach(r => { if (r.at && String(r.at) <= t) best = r; });
    return best;
  }
  window.provenanceAt = provenanceAt;

  const _errsRenderAll = renderAll;
  renderAll = function (...args) {
    const out = _errsRenderAll.apply(this, args);
    refreshErrorsBadge(false);
    refreshProvenanceMap();
    return out;
  };
