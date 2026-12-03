/* =====================================================================
 * DesignBridge Studio - 57-light-controls.js
 * THE BRIGHT PANEL - the display's own illumination, adjustable.
 *
 * Two honest lighting modes met two unusable displays: the realistic LIGHT
 * mode reported unlit cells as near-black (true, and unreadable), and the
 * sun at "day" was far weaker than any day (also true for a light meter,
 * useless for judging a build). The fix is not to lie about the light
 * model - the HUD numbers never change - but to let the operator set how
 * much the DISPLAY lifts: exposure, sun power, and the LIT mode's floor
 * and curve. Everything persists with the other UI settings.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* Defaults: honest-but-readable. floor 0.04 keeps a silhouette in a
   * level-0 room; gamma 1.3 is one notch gentler than the old 1.6, which
   * crushed everything but the brightest cells into mud. */
  const LIGHT_CFG_DEFAULTS = {
    exposure: 1.15,      // renderer.toneMappingExposure
    sunPower: 1.0,       // multiplier on the sun + sky fill
    floor: 0.04,         // LIT mode ambient floor (was hard-coded 0.015)
    gamma: 1.3,          // LIT mode curve exponent (was hard-coded 1.6)
    gameGain: 1.0,       // LIT mode emitter point-light strength
    open: false,         // is the BRIGHT row expanded
  };
  let LIGHT_CFG = { ...LIGHT_CFG_DEFAULTS, ...(({})) };

  /* Apply everywhere the four values are read: the renderer's exposure,
   * the sun (re-aimed so intensity recomputes), and the LIT mode's baked
   * vertex colours, which need a rebuild because they are written into
   * the geometry, not the lights. */
  function applyLightCfg(opts) {
    Object.assign(LIGHT_CFG, opts || {});
    if (HAS3D && renderer) {
      renderer.toneMappingExposure = LIGHT_CFG.exposure;
      if (typeof applySun === 'function') applySun();
      if (litMode) applyLitMode();
    }
    // Persist with the rest of the UI settings, throttled: a slider drag
    // fires dozens of events and the settings write is a round trip.
    clearTimeout(applyLightCfg._t);
    applyLightCfg._t = setTimeout(() => {
      try { syncSettings({ lightCfg: { ...LIGHT_CFG } }); } catch {}
    }, 420);
    paintLightCfg();
  }

  function paintLightCfg() {
    const set = (id, val, label, fmt) => {
      const inp = document.getElementById(id);
      const lab = document.getElementById(label);
      if (inp) inp.value = String(val);
      if (lab) lab.textContent = fmt(val);
    };
    set('sb-exp', LIGHT_CFG.exposure, 'sb-exp-label', v => (+v).toFixed(2));
    set('sb-sunpow', LIGHT_CFG.sunPower, 'sb-sunpow-label', v => (+v).toFixed(1) + '×');
    set('sb-litfloor', LIGHT_CFG.floor, 'sb-litfloor-label', v => (+v).toFixed(2));
    set('sb-litgamma', LIGHT_CFG.gamma, 'sb-litgamma-label', v => (+v).toFixed(1));
    // Each slider shows only where it has something to configure:
    //   - exposure is the display itself, always;
    //   - sun power multiplies the SUN, which only the 3D kinds have;
    //   - the LIT lift and curve shape the LIT mode's baked colours,
    //     which only a structure with light data carries.
    // The row hides, not just the label: a control that does nothing
    // for the thing on stage is a control that should not be seen.
    const kind = (state.mesh && state.mesh.kind) || '';
    const hasLight = !!(state.mesh && state.mesh.ok && state.mesh.light);
    const is3D = kind === 'model' || kind === 'prop' || kind === 'structure';
    const sunpow = document.getElementById('sb-sunpow');
    [sunpow, document.getElementById('sb-litfloor'), document.getElementById('sb-litgamma')]
      .forEach(el => {
        if (!el || !el.parentElement) return;
        const visible = el === sunpow ? is3D : hasLight;
        el.parentElement.classList.toggle('hidden', !visible);
      });
    const row = document.getElementById('sb-bright-row');
    if (row) {
      row.classList.toggle('hidden', !LIGHT_CFG.open);
      row.classList.toggle('flex', !!LIGHT_CFG.open);
    }
    const btn = document.getElementById('sb-bright');
    if (btn) {
      btn.className = `px-2 py-1 rounded-full font-mono text-[10px] font-semibold border tactile-btn ${
        LIGHT_CFG.open ? 'bg-white text-zinc-950 border-white'
                       : 'bg-white/[0.05] text-zinc-300 border-white/[0.1]'}`;
    }
  }

  (function wireBrightPanel() {
    const btn = document.getElementById('sb-bright');
    if (btn) btn.addEventListener('click', () =>
      applyLightCfg({ open: !LIGHT_CFG.open }));
    const drag = (id, key, parse) => {
      const inp = document.getElementById(id);
      if (!inp) return;
      inp.addEventListener('input', () =>
        applyLightCfg({ [key]: parse(inp.value) }));
    };
    drag('sb-exp', 'exposure', parseFloat);
    drag('sb-sunpow', 'sunPower', parseFloat);
    drag('sb-litfloor', 'floor', parseFloat);
    drag('sb-litgamma', 'gamma', parseFloat);
    const reset = document.getElementById('sb-bright-reset');
    if (reset) reset.addEventListener('click', () => {
      applyLightCfg({ ...LIGHT_CFG_DEFAULTS, open: LIGHT_CFG.open });
      toast('LIGHTING RESET', 'Exposure, sun power and the LIT display gain are back to their defaults.', 'ok');
    });
    paintLightCfg();
  })();

  /* Settings arrive after this file runs; the boot pushes them here.
   * Loading must not write back, or every boot would count as a change. */
  window._applyLightSettings = (cfg) => {
    if (cfg && typeof cfg === 'object') {
      Object.assign(LIGHT_CFG, cfg);
      if (HAS3D && renderer) {
        renderer.toneMappingExposure = LIGHT_CFG.exposure;
        if (typeof applySun === 'function') applySun();
      }
      paintLightCfg();
    }
  };
