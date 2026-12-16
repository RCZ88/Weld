/* =====================================================================
 * DesignBridge Studio - 45-boot.js
 * O. BOOT - startup sequence and first paint.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* THE BOOT VEIL (2026.12.5-2): the first seconds say what is happening
   * instead of a black page that reads as a dead server. bootVeil() names
   * each stage; bootVeilHide() fades the veil once the real UI paints. */
  function bootVeil(step, pct) {
    const s = document.getElementById('boot-veil-step');
    const bar = document.getElementById('boot-veil-bar');
    if (s && step) s.textContent = step;
    if (bar && typeof pct === 'number') {
      bar.style.width = Math.max(8, Math.min(100, pct)) + '%';
    }
  }
  function bootVeilHide() {
    const v = document.getElementById('boot-veil');
    if (!v) return;
    try {
      v.style.transition = 'opacity .35s ease';
      v.style.opacity = '0';
      setTimeout(() => v.remove(), 420);
    } catch { v.remove(); }
  }
  // The veil must never trap the page: whatever happens below, it is gone
  // within half a minute.
  setTimeout(bootVeilHide, 30000);

  async function boot() {
    try {
      bootVeil('reading the library…', 42);
      const b = await apiCall('/api/bootstrap', { method: 'GET' }, true);
      if (b && b.ok && b.projects) {
        applyBootstrapState(b, true);
        const ap = getActiveProject();
        if (ap) await ensureProjectLoaded(ap.id);
        state.lastInstruction = loadInstruction();
        renderAll();
        await loadPalettes();
        await loadAssetMeta();
        bootVeil('building the viewport…', 78);
        await rebuildStage();
        await refreshPromptPreview();
        if (API.engine !== 'DESIGNBRIDGE_CORE') {
          toast('COMPILER MISSING', 'designbridge.py was not importable — put it next to studio_server.py and restart.', 'warn');
        }
        // Motion & vfx toggles follow the saved settings like every other
        // viewport toggle. 52-vfx.js loads after this file's siblings but
        // before boot() ever runs, so the guard is just politeness.
        if (window.VFX) {
          const fxOn = state.settings.vfxOn !== false;
          const sfxOn = state.settings.vfxSfxOn !== false;
          VFX.setFx(fxOn); VFX.setSfx(sfxOn);
          markToggle('vfx-fx-btn', fxOn);
          markToggle('vfx-sfx-btn', sfxOn);
        }
        bootVeilHide();
        return true;
      }
    } catch (err) {
      console.info('studio_server.py unreachable:', err.message);
    }
    // Only report the backend as missing if nothing was actually loaded.
    // A later failure (a 3D fault, say) must not masquerade as "no server".
    bootVeilHide();
    if (hasProjects()) {
      renderAll();
      toast('PARTIAL LOAD', 'Assets loaded but something went wrong after — see the console.', 'warn');
      return true;
    }
    API.LIVE = false;
    updateEngineBadge();
    renderAll();
    await rebuildStage();
    document.getElementById('project-list-slot').innerHTML =
      `<div class="p-3 rounded-xl recessed-well font-mono text-[11px] text-red-300/90 leading-relaxed">
         <div class="font-bold mb-1">NO SERVER</div>
         Start the backend, then reload:<br/>
         <span class="text-zinc-300">python3 studio_server.py</span>
       </div>`;
    toast('NO SERVER', 'Run: python3 studio_server.py — the Studio has no compiler without it.', 'err');
    return false;
  }

  window.addEventListener('resize', () => {}, { once: true });
  updateScrubberUI();
  updatePlayIcon();
  markTrackCards();
  setCameraPreset('iso', true);
  boot().then(() => {
    // A plan left unfinished last session can be resumed where it stopped.
    if (typeof offerSavedPlan === 'function') offerSavedPlan();
    // (2026.12.16-1) The once-per-boot unmapped check: assets that arrived
    // with colours nothing is bound to (a copy into a folder, an intake
    // round from another machine) get ONE ask - "update them now?" - and
    // only when the unmapped set changed since the last ask.
    if (typeof bmUnmappedCheck === 'function') {
      setTimeout(() => bmUnmappedCheck({ ask: true }), 4000);
    }
  });
