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
        // (2026.12.21-1) THE REOPEN RITUAL: stamp this visit BEFORE the
        // shelf reads it, so 'changed since you left' means 'since the last
        // time this browser saw the studio', not 'since 3 seconds ago'.
        try { window.__stampLastVisit && window.__stampLastVisit(); } catch {}
        // (2026.12.21-1) THE PARALLEL BOOT. The boot used to run seven
        // serial awaits before the stage: the active asset's history, the
        // palettes, then SEVEN chained meta reads (locks, blockshape, its
        // check, texture intent, slots, blockplan, combos), then the mesh,
        // then the prompt preview. Every one of those is an independent
        // fetch - the server is threaded - so they ride together now:
        // the asset, the palettes and the meta pack in ONE wave, the
        // prompt preview in the next (it needs the same library state the
        // mesh compile reads, and it is not on the critical path to a
        // painted stage).
        const ap = getActiveProject();
        const wave1 = Promise.allSettled([
          ap ? ensureProjectLoaded(ap.id) : Promise.resolve(),
          loadPalettes(),
          loadAssetMeta(),
        ]);
        state.lastInstruction = loadInstruction();
        renderAll();
        await wave1;
        bootVeil('building the viewport…', 78);
        await rebuildStage();
        // fire-and-forget: the stage must not wait for the prompt preview
        refreshPromptPreview().catch(() => {});
        if (window.__recentsShelf) { try { window.__recentsShelf(); } catch {} }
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
          // (2026.12.20-7) THE MUTE, restored with every other toggle: the
          // master gain node is rebuilt lazily, so the flag is applied to
          // StudioAudio directly and the button paints from it.
          const muted = state.settings.audioMuted === true;
          VFX.setMuted(muted);
          try {
            const mb = document.getElementById('vfx-mute-btn');
            if (mb) {
              markToggle('vfx-mute-btn', !muted);
              const ic = mb.querySelector('.material-symbols-outlined');
              if (ic) ic.textContent = muted ? 'volume_off' : 'volume_up';
            }
          } catch {}
          markToggle('vfx-fx-btn', fxOn);
          markToggle('vfx-sfx-btn', sfxOn);
        }
        // (2026.12.20-8) THE STAGE SHOWCASE IS CONSENT-ONLY now: nothing
        // fires by itself. The ambient rotation runs at boot ONLY when
        // the operator explicitly started it before (fxShowcaseOn ===
        // true) AND a bank is open - a fresh boot, a model, a texture:
        // silent. 114-fx-showcase.js owns the law itself.
        if (window.__fxShowcase) {
          try { window.__fxShowcase[state.settings.fxShowcaseOn === true ? 'resume' : 'pause'](); } catch {}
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
  // (2026.12.17-4) THE STAMP CAN NEVER LIE AGAIN. The header's build
  // stamp used to be hand-typed HTML ("BUILD 12.17-2" shipped inside a
  // 12.17-3 bundle, which is exactly how "which build am I running?"
  // stopped having one answer). The text is derived from DB_BUILD at
  // boot - the same constant /api/health reports. updateEngineBadge
  // re-derives it (and adds the engine state to the title) once the
  // server answers.
  (function paintBuildStamp() {
    const stamp = document.getElementById('build-stamp');
    if (!stamp) return;
    const short = (window.DB_BUILD || '').split('.').slice(1).join('.');
    stamp.textContent = short ? `BUILD ${short}` : 'BUILD —';
    stamp.title = `UI build ${window.DB_BUILD || '?'} — click for the changelog.`;
  })();
  boot().then(() => {
    // A plan left unfinished last session can be resumed where it stopped.
    if (typeof offerSavedPlan === 'function') offerSavedPlan();
    // (2026.12.17-3) THE BOOT ASK IS GONE. "that popup should only show
    // after we update the settings style configuration of a folder and
    // not for every single time i open the system" - the update-the-
    // unmapped ask now fires from exactly ONE trigger: a texture
    // configuration actually changing (db:texconfig, 54-batch-mapping.js).
    // The batch mapping modal's own row still reports the unmapped state
    // quietly whenever it is opened.
  });
