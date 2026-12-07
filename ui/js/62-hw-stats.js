/* =====================================================================
 * DesignBridge Studio - 62-hw-stats.js
 * THE REAL HARDWARE READOUT - measured, not decorated.
 *
 * The old panel invented a "128 MB VRAM" ceiling and a "MB/s BUS" number
 * derived from a made-up formula; the only real values in it were the
 * triangle count and the frame time. This module replaces it with numbers
 * the machine actually reports:
 *
 *   FPS / frame time / worst frame   measured in the render loop's clock
 *   draw calls, triangles, geometries,
 *   textures, shader programs        renderer.info, reset every frame
 *   GPU name                         WEBGL_debug_renderer_info extension
 *   JS heap                          performance.memory (where exposed)
 *   mesh buffer bytes                the payload the stage is holding
 *
 * Every section folds on its own, fold state persists, and the whole card
 * still folds to its title bar.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const HW = (() => {
    let fps = 0, frameMs = 0, worstMs = 0, frames = 0, accMs = 0;
    let lastPaint = 0;
    let gpuName = '';
    let heapCap = 0;
    const folded = { render: false, draw: false, gpu: false };

    /* The GPU string is behind a privacy-gated extension; when the browser
     * withholds it, say so rather than showing a generic "WebKit WebGL". */
    function detectGPU() {
      try {
        const gl = renderer ? renderer.getContext() : null;
        if (!gl) return '';
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        if (ext) {
          const name = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '';
          return String(name).trim();
        }
        return gl.getParameter(gl.RENDERER) || '';
      } catch { return ''; }
    }

    function fmtBytes(n) {
      if (!isFinite(n) || n <= 0) return '0 MB';
      if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
      if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
      return (n / 1024).toFixed(0) + ' KB';
    }

    /** Called from the render loop's animate(): every frame, cheap. */
    function tick(nowMs, dtMs) {
      frames++; accMs += dtMs;
      if (dtMs > worstMs) worstMs = dtMs;
      if (nowMs - lastPaint >= 500) { paint(nowMs); lastPaint = nowMs; }
    }

    function paint(nowMs) {
      if (frames > 0) {
        fps = Math.round(frames * 1000 / Math.max(1, accMs));
        frameMs = accMs / Math.max(1, frames);
        frames = 0; accMs = 0;
      }
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      set('hw-fps', String(fps));
      // When the loop throttles on purpose, SAY so: a green "12 FPS · idle"
      // is honest, a bare "12 FPS" reads as a machine about to die.
      set('hw-fps-chip', window.__stageIdle ? `${fps} FPS · idle` : `${fps} FPS`);
      // (2026.12.6-3) THE HEADER'S FPS CHIP: the middle console's right
      // end carries the measured frame rate — the console readout that
      // fills the bar's dead space with the machine's own truth.
      const hfc = document.getElementById('header-fps-value');
      if (hfc) hfc.textContent = window.__stageIdle ? `${fps} FPS · IDLE` : `${fps} FPS`;
      set('hw-latency', frameMs.toFixed(2) + ' ms');
      set('hw-worst', (worstMs > 0 ? worstMs : frameMs).toFixed(1) + ' ms');
      // The worst-frame peak decays, so one stall at boot does not read
      // forever as "the worst frame of the session".
      worstMs = Math.max(frameMs, worstMs * 0.82);

      if (HAS3D && renderer && renderer.info) {
        const info = renderer.info, r = info.render || {}, m = info.memory || {};
        set('hw-calls', String(r.calls || 0));
        const tris = r.triangles || 0;
        set('hw-tris', tris ? tris.toLocaleString() : '0');
        set('hw-programs', String((info.programs || []).length));
        set('hw-geoms', String(m.geometries || 0));
        set('hw-textures', String(m.textures || 0));
        const buf = (state.mesh && state.mesh.positions)
          ? state.mesh.positions.length * 4 * 2 : 0;   // positions + normals
        set('hw-vram', fmtBytes(buf));
      }

      if (!gpuName && HAS3D && renderer) {
        gpuName = detectGPU();
        set('hw-gpu-name', gpuName || 'not reported by this browser');
        const note = document.getElementById('hw-gpu-note');
        if (note) note.textContent = gpuName
          ? 'renderer string via WEBGL_debug_renderer_info'
          : 'this browser hides the GPU string (privacy setting); everything else here is measured';
      }

      // (2026.12.6-3) THE HEAP METER WORKS IN EVERY BROWSER NOW. The JS
      // heap is a Chrome-family extension (performance.memory); in
      // browsers that hide it, the old card said "n/a in this browser"
      // and drew nothing — a meter that gives up. The honest stand-in is
      // the STAGE'S OWN MEASURED MEMORY: the mesh buffer bytes the card
      // already reads, plus one segment lit per 12 MB of scene buffers —
      // real numbers everywhere, labelled for exactly what they are.
      if (performance.memory) {
        const mem = performance.memory;
        heapCap = mem.jsHeapSizeLimit || 0;
        set('hw-heap', `${fmtBytes(mem.usedJSHeapSize)} / ${fmtBytes(heapCap)}`);
        const segs = document.getElementById('hw-segments');
        if (segs) {
          const pct = heapCap ? mem.usedJSHeapSize / heapCap : 0;
          const lit = Math.round(pct * 12);
          segs.innerHTML = Array.from({ length: 12 }, (_, i) =>
            `<div class="h-2 rounded-sm ${i < lit ? 'bg-emerald-400 shadow-[0_0_6px_#10b981]' : 'bg-white/10'}"></div>`
          ).join('');
        }
      } else {
        // The measured scene buffers instead of a dead "n/a": the same
        // numbers the DRAW section reports, presented as the meter.
        let sceneBytes = 0;
        if (state.mesh && state.mesh.positions) {
          sceneBytes = state.mesh.positions.length * 4 * 2;   // positions + normals
          if (state.mesh.indices) sceneBytes += state.mesh.indices.length * 4;
        }
        set('hw-heap', sceneBytes ? `${fmtBytes(sceneBytes)} scene` : 'js heap not exposed');
        const note = document.getElementById('hw-heap-note');
        if (note) note.textContent = 'this browser hides the JS heap — the meter shows the measured scene buffers instead';
        const segs = document.getElementById('hw-segments');
        if (segs) {
          const lit = Math.min(12, Math.round(sceneBytes / (12 * 1024 * 1024)));
          segs.innerHTML = Array.from({ length: 12 }, (_, i) =>
            `<div class="h-2 rounded-sm ${i < lit ? 'bg-emerald-400 shadow-[0_0_6px_#10b981]' : 'bg-white/10'}"></div>`
          ).join('');
        }
      }

      const p = getActiveProject();
      set('hw-queue', p ? String(commitCountOf(p)) : '—');
    }

    /** Section folding, persisted with the other UI settings. */
    function paintFolds() {
      document.querySelectorAll('[data-hw-sec]').forEach(btn => {
        const key = btn.dataset.hwSec;
        const card = btn.closest('#hw-sec-render, #hw-sec-draw, #hw-sec-gpu')
          || document.getElementById('hw-sec-' + key);
        if (card) card.classList.toggle('hw-sec-folded', !!folded[key]);
      });
    }

    (function wireSections() {
      document.querySelectorAll('[data-hw-sec]').forEach(btn => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.hwSec;
          folded[key] = !folded[key];
          paintFolds();
          try { syncSettings({ hwSections: { ...folded } }); } catch {}
        });
      });
      paintFolds();
    })();

    /* Settings arrive after boot; loading must not write back. */
    window._applyHwSections = (cfg) => {
      if (cfg && typeof cfg === 'object') {
        Object.assign(folded, cfg);
        paintFolds();
      }
    };

    return { tick, paint, paintFolds };
  })();
  /* (2026.12.6-1) THE BUG THAT ZEROED THE WHOLE CARD: `const HW = ...` at a
   * script's top level does NOT become a window property, so the render
   * loop's `if (window.HW) HW.tick(...)` guard was never true - FPS stayed
   * at "—", draw calls at 0, the heap meter never drew, and the card read
   * as decoration. Exposed explicitly, the loop feeds it every frame. */
  window.HW = HW;

  /* The real readout replaces the old fake panel outright: any caller of
   * updateHardwarePanel now paints the truth. */
  function updateHardwarePanel() { try { HW.paint(performance.now()); } catch {} }

  /* THE STAGE'S OWN IDLE FLAG (2026.12.6-1): the render loop sets this true
   * when it is throttling (nothing is playing, rotating or ticking), so the
   * FPS chip can say WHY the number is low instead of reading as a fault.
   * Written by 09-stage-bar.js; read here. */
  window.__stageIdle = false;
