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
      set('hw-fps-chip', `${fps} FPS`);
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

      // The heap meter, Chrome-family only, and honest about that.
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
        set('hw-heap', 'n/a in this browser');
        const segs = document.getElementById('hw-segments');
        if (segs) segs.innerHTML = '';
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

  /* The real readout replaces the old fake panel outright: any caller of
   * updateHardwarePanel now paints the truth. */
  function updateHardwarePanel() { try { HW.paint(performance.now()); } catch {} }
