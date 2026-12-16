/* =====================================================================
 * DesignBridge Studio - 10-blueprints.js
 * F. 2D orthographic blueprints projected from real triangles.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * F. 2D ORTHOGRAPHIC BLUEPRINTS — projected from the real triangles
   * ===================================================================== */
  const ORTHO_VIEWS = [
    { label: 'FRONT // Z-AXIS', ax: 0, ay: 1, flipY: true, note: 'W' },
    { label: 'SIDE // X-PROFILE', ax: 2, ay: 1, flipY: true, note: 'D' },
    { label: 'TOP // NORMAL_Y', ax: 0, ay: 2, flipY: false, note: 'FOOTPRINT' },
  ];

  function projectPath(pos, ax, ay, flipY, min, max) {
    const sx = (max[ax] - min[ax]) || 1;
    const sy = (max[ay] - min[ay]) || 1;
    const scale = Math.min(76 / sx, 56 / sy);
    const ox = 50 - ((min[ax] + max[ax]) / 2) * scale;
    const oy = 40 + ((min[ay] + max[ay]) / 2) * scale * (flipY ? 1 : -1);
    const X = v => (ox + v * scale).toFixed(2);
    const Y = v => (oy - v * scale * (flipY ? 1 : -1)).toFixed(2);
    const seg = [];
    const step = 9; // one triangle = 9 floats
    const limit = Math.min(pos.length, 9 * 4000);
    for (let i = 0; i < limit; i += step) {
      const x1 = pos[i + ax], y1 = pos[i + ay];
      const x2 = pos[i + 3 + ax], y2 = pos[i + 3 + ay];
      const x3 = pos[i + 6 + ax], y3 = pos[i + 6 + ay];
      seg.push(`M${X(x1)} ${Y(y1)}L${X(x2)} ${Y(y2)}L${X(x3)} ${Y(y3)}Z`);
    }
    return seg.join('');
  }

  function renderOrthoBlueprints() {
    const strip = document.getElementById('ortho-svg-strip');
    const p = getActiveProject(); const c = getActiveCommit();
    const m = state.mesh;

    if (!p || !c) {
      strip.innerHTML = `<div class="w-44 h-32 rounded-xl recessed-well flex items-center justify-center font-mono text-[10.5px] text-zinc-500">NO ASSET</div>`;
      return;
    }

    if (m && m.ok && m.kind === 'texture') {
      strip.innerHTML = `
        <div class="w-44 h-32 rounded-xl bg-black/75 border border-white/10 p-2 relative flex flex-col justify-between overflow-hidden">
          <div class="flex items-center justify-between z-10">
            <span class="font-mono text-[9.5px] font-semibold text-zinc-400 tracking-wider bg-black/80 px-1.5 py-0.5 rounded border border-white/10">TILE // 1:1</span>
            <span class="font-mono text-[9.5px] text-emerald-400">${escapeHtml(String(m.size || ''))}px</span>
          </div>
          <img src="${API.BASE}/api/preview/${encodeURIComponent(p.id)}/${encodeURIComponent(c.id)}?t=${Date.now()}"
               class="absolute inset-0 w-full h-full object-contain p-5" style="image-rendering: pixelated;" alt="texture"/>
          <div class="flex items-center justify-between z-10">
            <span class="font-mono text-[7px] text-zinc-400">SEAMLESS</span>
            <span class="font-mono text-[7px] text-zinc-500">${escapeHtml(c.struct)}</span>
          </div>
        </div>
        <div class="w-44 h-32 rounded-xl bg-black/75 border border-white/10 p-2 relative cad-technical-workbench flex flex-col justify-between overflow-hidden">
          <div class="flex items-center justify-between z-10">
            <span class="font-mono text-[9.5px] font-semibold text-zinc-400 tracking-wider bg-black/80 px-1.5 py-0.5 rounded border border-white/10">TILED // 3×3</span>
            <span class="font-mono text-[9.5px] text-zinc-500">WRAP</span>
          </div>
          <div class="absolute inset-0 p-4" style="background-image:url('${API.BASE}/api/preview/${encodeURIComponent(p.id)}/${encodeURIComponent(c.id)}?t=${Date.now()}');background-size:33.33% 33.33%;image-rendering:pixelated;opacity:0.95"></div>
          <div class="flex items-center justify-between z-10">
            <span class="font-mono text-[7px] text-zinc-400">EDGE WRAP</span>
            <span class="font-mono text-[7px] text-emerald-400">${escapeHtml(c.status)}</span>
          </div>
        </div>`;
      return;
    }

    if (!m || !m.ok || !m.positions || !m.positions.length) {
      // (2026.12.16-5) A COMPILING bank has no geometry ON PURPOSE - the
      // amber "no displayable geometry" warning read as an error on a
      // perfectly good sound/effects asset. Its own display is the card
      // (cues / mini previews) and the stage (waveform totem / emitter
      // ring / the example model); the blueprint strip says so, calmly.
      if (m && m.ok && (m.kind === 'sfx' || m.kind === 'vfx')) {
        const isSfx = m.kind === 'sfx';
        strip.innerHTML = `
          <div class="w-[560px] h-20 rounded-xl recessed-well flex items-center justify-center gap-2 font-mono text-[11px] text-zinc-400 px-4 text-center">
            <span class="material-symbols-outlined text-[15px] ${isSfx ? 'text-sky-300' : 'text-amber-300'}">${isSfx ? 'graphic_eq' : 'flare'}</span>
            <span>${isSfx ? 'A SOUND BANK - heard on its card, not drawn. Play the cues below; the stage shows its waveform display' + (m.example ? ` on '${escapeHtml(m.example)}'` : '') + '.'
                          : 'A VFX BANK - seen on its card and the stage. Fire an effect below; ' + (m.example ? `the stage shows '${escapeHtml(m.example)}'` : 'the emitter ring fires them') + '.'}</span>
          </div>`;
        return;
      }
      strip.innerHTML = `
        <div class="w-[560px] h-20 rounded-xl recessed-well flex items-center justify-center gap-2 font-mono text-[11px] text-amber-300/90 px-4 text-center">
          <span class="material-symbols-outlined text-[15px]">report</span>
          <span>${escapeHtml((m && m.error) || 'This revision has no displayable geometry.')}</span>
        </div>`;
      return;
    }

    const { positions: pos, min, max } = m;
    const dims = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map(v => (Math.round(v * 100) / 100));
    strip.innerHTML = ORTHO_VIEWS.map(v => {
      const d = projectPath(pos, v.ax, v.ay, v.flipY, min, max);
      const axisDim = v.note === 'FOOTPRINT' ? `${dims[0]}×${dims[2]}` : (v.note === 'W' ? `W: ${dims[0]}` : `D: ${dims[2]}`);
      return `
        <div class="w-44 h-32 rounded-xl bg-black/75 border border-white/10 p-2 relative cad-technical-workbench flex flex-col justify-between overflow-hidden group">
          <div class="flex items-center justify-between z-10">
            <span class="font-mono text-[9.5px] font-semibold text-zinc-400 tracking-wider bg-black/80 px-1.5 py-0.5 rounded border border-white/10">${v.label}</span>
            <span class="font-mono text-[9.5px] text-emerald-400">H: ${dims[1]}</span>
          </div>
          <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
            <svg class="w-full h-full opacity-90" viewBox="0 0 100 80">
              <line stroke="rgba(255,255,255,0.15)" stroke-dasharray="2,2" x1="50" x2="50" y1="5" y2="75"></line>
              <line stroke="rgba(255,255,255,0.15)" stroke-dasharray="2,2" x1="10" x2="90" y1="40" y2="40"></line>
              <path d="${d}" fill="rgba(255,255,255,0.05)" stroke="#ffffff" stroke-width="0.35" stroke-opacity="0.75"/>
            </svg>
          </div>
          <div class="flex items-center justify-between z-10">
            <span class="font-mono text-[7px] text-zinc-400">${escapeHtml(axisDim)}</span>
            <span class="font-mono text-[7px] text-zinc-500">${m.triangles} TRI</span>
          </div>
        </div>`;
    }).join('');
  }

