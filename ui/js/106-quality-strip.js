/* =====================================================================
 * DesignBridge Studio - 106-quality-strip.js
 * THE HEADER'S QUALITY & SHAPE STRIP (2026.12.16-7)
 *
 * "COMPLEXITY: [1][2][3][4][5] (defaulting to 5), DETAIL badge, and
 *  WATERTIGHT toggle, synced to the active folder's closest scope."
 *
 * The shape budget used to live at the bottom of SETUP's shape card with
 * COMPLEXITY defaulting to 3 - so every session paid SETUP clicks to
 * reach the controls that decide what the AI builds. The strip is in the
 * header now: CX 1-5 (the folder's resolved default_complexity, 5 unless
 * a scope clamps it), a WT toggle for the watertight requirement, and a
 * hover tooltip that says WHICH scope is governing the number. Clicking
 * a level writes the folder's own scope (dir:<folder>), the same scoped
 * setting the SETUP card and the batch popup read - one source of truth.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const QUALITY = { cx: 5, watertight: true, winner: 'studio default', folder: '' };

  function qualityFolder() {
    const p = getActiveProject();
    return (p && p.folder) || '';
  }

  async function refreshQualityStrip() {
    const host = document.getElementById('header-cx-buttons');
    if (!host) return;
    const folder = qualityFolder();
    if (folder !== QUALITY.folder) QUALITY.folder = folder;
    try {
      const res = await apiCall(`/api/shape/controls?folder=${encodeURIComponent(folder)}`);
      if (res && res.ok && res.shape) {
        QUALITY.cx = res.shape.default_complexity || 5;
        QUALITY.watertight = res.shape.require_watertight !== false;
        QUALITY.winner = res.winner || 'studio default';
        QUALITY.maxParts = res.shape.max_parts || 96;
      }
    } catch {}
    host.innerHTML = [1, 2, 3, 4, 5].map(n => `
      <button data-cx="${n}" class="w-4 h-4 rounded-[4px] font-mono text-[8.5px] font-bold tactile-btn flex items-center justify-center border ${
        n <= QUALITY.cx
          ? 'bg-emerald-400/85 text-zinc-950 border-emerald-300'
          : 'bg-white/[0.05] text-zinc-500 border-white/10 hover:text-zinc-200'}">${n}</button>`).join('');
    host.querySelectorAll('[data-cx]').forEach(b =>
      b.addEventListener('click', () => setCxBudget(parseInt(b.dataset.cx, 10))));
    const strip = document.getElementById('header-quality-strip');
    if (strip) strip.title =
      `The shape budget for ${folder || 'the whole workspace'} — ` +
      `CX ${QUALITY.cx} of 5 (up to ${QUALITY.maxParts || 96} parts), ` +
      `watertight ${QUALITY.watertight ? 'required' : 'off'}.\n` +
      `Governing scope: ${QUALITY.winner}. Click a level to set this folder's own budget.`;
    const wt = document.getElementById('header-watertight-btn');
    if (wt) {
      wt.textContent = QUALITY.watertight ? 'WT' : 'WT·OFF';
      wt.classList.toggle('text-emerald-300', QUALITY.watertight);
      wt.classList.toggle('border-emerald-400/30', QUALITY.watertight);
      wt.classList.toggle('bg-emerald-400/10', QUALITY.watertight);
      wt.onclick = () => setBudget({ require_watertight: !QUALITY.watertight },
        QUALITY.watertight ? 'WATERTIGHT OFF' : 'WATERTIGHT ON');
    }
  }

  function setCxBudget(level) {
    if (!(level >= 1 && level <= 5)) return;
    setBudget({ default_complexity: level, max_complexity: Math.max(level, QUALITY.cx) },
      `COMPLEXITY ${level} OF 5`, 'The folder scope now defaults new work to this budget.');
  }

  async function setBudget(patch, title, sub) {
    const folder = qualityFolder();
    const scope = folder ? `dir:${folder}` : '';
    try {
      await apiCall('/api/scopes/set', {
        method: 'POST',
        body: JSON.stringify({ scope, key: 'shape_controls', value: patch }),
      });
      toast(title || 'SHAPE BUDGET SET',
        sub || (folder ? `scoped to ${folder}` : 'scoped to the whole studio'), 'ok');
      refreshQualityStrip();
      // the SETUP shape card and the batch popup read the same ladder -
      // repaint them so every surface agrees.
      if (typeof renderScopedDefaults === 'function') { try { renderScopedDefaults(); } catch {} }
      if (typeof refreshPromptPreview === 'function') { try { refreshPromptPreview(); } catch {} }
    } catch (err) {
      toast('BUDGET NOT SET', err.message, 'err');
    }
  }

  // repaint whenever the active asset (and so the active folder) changes
  const _qOrigRenderAll = typeof renderAll === 'function' ? renderAll : null;
  window.__qualityHooked = true;
  document.addEventListener('DOMContentLoaded', () => setTimeout(refreshQualityStrip, 400));
  // the boot's first paint is async; poll lightly until state exists
  (function waitForState() {
    if (typeof state !== 'undefined' && state && state.projects) {
      refreshQualityStrip();
      setInterval(() => {
        const f = qualityFolder();
        if (f !== QUALITY.folder) refreshQualityStrip();
      }, 1200);
    } else {
      setTimeout(waitForState, 300);
    }
  })();
