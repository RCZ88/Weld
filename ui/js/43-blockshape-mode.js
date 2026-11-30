/* =====================================================================
 * DesignBridge Studio - 43-blockshape-mode.js
 * BLOCK SHAPE MODE - the one-block envelope switch.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * BLOCK SHAPE MODE
   * Authoring a stair or a thin rail is not authoring a character, but it
   * is the same geometry: a model in a one-block envelope on the 1/8 m
   * grid. 16 voxels is a metre, so the envelope is 0..16 and the step is
   * 2. No new compiler - a different contract in the prompt, a validator,
   * and an exporter the engine's shape mesher reads.
   * =================================================================== */
  async function loadBlockShape() {
    const p = getActiveProject();
    if (!p || !API.LIVE || resolvedTrack(p) !== 'model') { state.blockShape = false; return; }
    try {
      const r = await apiCall('/api/blockshape/mode', {
        method: 'POST', body: JSON.stringify({ projectId: p.id }),
      });
      state.blockShape = !!r.on;
    } catch { state.blockShape = false; }
  }

  function renderBlockShape() {
    const card = document.getElementById('blockshape-card');
    if (!card) return;
    const p = getActiveProject();
    const show = !!p && resolvedTrack(p) === 'model';
    card.classList.toggle('hidden', !show);
    card.classList.toggle('flex', show);
    if (!show) return;
    document.getElementById('blockshape-on').checked = !!state.blockShape;
    document.getElementById('blockshape-state').textContent =
      state.blockShape ? 'on — one block, 1/8 m grid' : 'off — a normal model';
    const rep = document.getElementById('blockshape-report');
    const r = state.blockShapeReport;
    if (!state.blockShape || !r) { rep.classList.add('hidden'); return; }
    rep.classList.remove('hidden');
    if (r.ok) {
      rep.innerHTML = `<div class="text-emerald-300">Fits one block. ${r.boxes} box(es), ${r.bones} bone.</div>`;
    } else {
      rep.innerHTML = `<div class="text-red-300 mb-1">${r.violations.length} problem(s):</div>`
        + r.violations.map(v => `<div class="text-zinc-300">· ${escapeHtml(v)}</div>`).join('');
    }
  }

  async function checkBlockShape() {
    const p = getActiveProject();
    if (!p || !state.blockShape) { state.blockShapeReport = null; renderBlockShape(); return; }
    try {
      const r = await apiCall('/api/blockshape/check', {
        method: 'POST', body: JSON.stringify({ projectId: p.id }),
      });
      state.blockShapeReport = r.report || null;
    } catch { state.blockShapeReport = null; }
    renderBlockShape();
  }

