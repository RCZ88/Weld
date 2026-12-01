/* =====================================================================
 * DesignBridge Studio - 06-lit-mode.js
 * LIT mode - real game-light levels baked into the viewport.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * LIT MODE
   * Default is studio lighting: the asset shown as clearly as possible, its
   * own colours, no light physics. That is a display choice and it is right
   * for designing a shape.
   *
   * LIT mode answers a different question - will this build be lit in the
   * game - and that has a numeric answer the renderer alone cannot give.
   * So it does both: real GPU point lights at the emitters for the look,
   * and the compiler's propagated 0-15 grid applied to the geometry for the
   * truth. What you see is what the engine will compute.
   * =================================================================== */
  function lightData() {
    return (state.mesh && state.mesh.ok && state.mesh.light) || null;
  }

  function clearGameLights() {
    if (!gameLightRoot) return;
    while (gameLightRoot.children.length) {
      const c = gameLightRoot.children.pop();
      if (c.dispose) c.dispose();
    }
  }

  /** Per-cell level from the propagated grid, as a lookup. */
  function lightGrid(L) {
    const g = new Map();
    (L.cells || []).forEach(([x, y, z, lvl]) => g.set(`${x},${y},${z}`, lvl));
    return g;
  }

  /** The sun's channel: level 15 over open sky, seeping under eaves. */
  function skyGrid(L) {
    const g = new Map();
    (L.sky || []).forEach(([x, y, z, lvl]) => g.set(`${x},${y},${z}`, lvl));
    return g;
  }

  /** The level a cell reads at: the brighter of block light and daylight.
   * The BRIGHT panel's SUN POWER is the day's strength here - 1.0 is the
   * engine's full sky, 0.2 is a heavy overcast, 4 is a desert noon.
   *
   * A structure fills its own bounding box, so a sealed building has no
   * exterior air cells at all: the world outside the box IS the sky. Any
   * lookup outside the grid therefore reads full day, which is what puts
   * light on the outside of the walls. */
  function cellLightLevel(grids, x, y, z) {
    const sz = grids.size || null;
    if (sz && (x < 0 || y < 0 || z < 0 || x >= sz[0] || y >= sz[1] || z >= sz[2])) {
      const sun = (typeof LIGHT_CFG !== 'undefined' && LIGHT_CFG)
        ? Math.max(0.2, LIGHT_CFG.sunPower || 1) : 1;
      return Math.min(grids.max, Math.round(grids.max * sun));
    }
    const key = `${x},${y},${z}`;
    const block = grids.block.get(key) || 0;
    const sky = grids.sky.get(key) || 0;
    if (!sky) return block;
    const sun = (typeof LIGHT_CFG !== 'undefined' && LIGHT_CFG)
      ? Math.max(0.2, LIGHT_CFG.sunPower || 1) : 1;
    return Math.max(block, Math.min(grids.max, Math.round(sky * sun)));
  }

  function applyLitMode() {
    if (!HAS3D) return;
    const L = lightData();
    const on = litMode && !!L;
    // Unlit must actually look unlit. At 6% the studio lights still showed
    // every surface, so a cell at level 0 read as "dim grey" rather than as
    // "you cannot see this" - which is the one thing the mode exists to say.
    studioLights.forEach(([lt, base]) => { lt.intensity = on ? base * 0.015 : base; });
    clearGameLights();
    if (!on) {
      assetRoot.traverse(o => {
        if (o.material && o.material.emissive) {
          o.material.emissiveIntensity = 0;
          o.material.emissive.setHex(0x000000);
        }
        if (o.geometry && o.geometry.attributes && o.geometry.attributes.color
            && o.userData.flatColors) {
          // Copy element-wise rather than with .set: the attribute array is a
          // typed array in three.js but need not be, and a throw here would
          // leave the stage stuck in lit colours with the lights already off.
          const dst = o.geometry.attributes.color.array;
          const src = o.userData.flatColors;
          for (let i = 0; i < dst.length && i < src.length; i++) dst[i] = src[i];
          o.geometry.attributes.color.needsUpdate = true;
        }
      });
      renderStageHud();
      return;
    }

    // One real point light per emitter, brightest first. The cap is for the
    // forward renderer, not the model: the baked grid below still carries
    // every emitter's contribution, so a capped light only costs specular.
    // The emitter strength follows the BRIGHT panel's game-light gain, so
    // "the truth, but readable" is one slider away instead of a recompile.
    const gameGain = (typeof LIGHT_CFG !== 'undefined' && LIGHT_CFG) ? LIGHT_CFG.gameGain : 1;
    (L.emitters || []).slice(0, 28).forEach(e => {
      const col = new THREE.Color(e.color || '#FFD9A0');
      const pl = new THREE.PointLight(col, 1.5 * (e.level / L.max) * gameGain, e.level + 1.5, 1.4);
      pl.position.set(e.pos[0] + 0.5, e.pos[1] + 0.5, e.pos[2] + 0.5);
      gameLightRoot.add(pl);
    });

    // The sun IS the sky channel's display light. With the studio rig
    // dimmed to 1.5%, a correctly-bright exterior still rendered black:
    // the vertex colours said "level 15" and no light source was left to
    // shine on them. In LIT mode the sun comes on (and the SUN POWER
    // slider scales it), while the baked per-cell levels keep unlit
    // interiors dark - the colour and the light each carry their half.
    if (typeof sunOn !== 'undefined' && !sunOn) {
      sunOn = true;
      if (typeof markToggle === 'function') markToggle('sb-sun', true);
    }
    if (typeof applySun === 'function') applySun();

    // The build's own light model, written into vertex colours. A cell at
    // level 0 goes black however close a point light happens to be. The
    // sun has its own channel now: the exterior reads the brighter of the
    // two, so a bright day actually lights the outside of the building.
    const grids = { block: lightGrid(L), sky: skyGrid(L), max: L.max || 15,
                    size: L.size || null };
    const mn = state.mesh.min || [0, 0, 0];
    // The display gain from the BRIGHT panel: floor and curve. The honest
    // report was floor 0.015 / gamma 1.6, which painted whole rooms black
    // and answered "is this lit?" with "you cannot see anything at all".
    // Defaults keep it honest-but-readable, and the sliders go both ways.
    const floor = (typeof LIGHT_CFG !== 'undefined' && LIGHT_CFG) ? LIGHT_CFG.floor : 0.04;
    const gamma = (typeof LIGHT_CFG !== 'undefined' && LIGHT_CFG) ? LIGHT_CFG.gamma : 1.3;
    assetRoot.traverse(o => {
      const geo = o.geometry;
      if (!geo || !geo.attributes || !geo.attributes.color || !geo.attributes.position) return;
      const col = geo.attributes.color.array;
      const pos = geo.attributes.position.array;
      if (!o.userData.flatColors) {
        o.userData.flatColors = (col.slice ? col.slice(0) : Array.from(col));
      }
      const flat = o.userData.flatColors;
      for (let i = 0; i < col.length; i += 3) {
        const cx = Math.floor(pos[i] - mn[0]);
        const cy = Math.floor(pos[i + 1] - mn[1]);
        const cz = Math.floor(pos[i + 2] - mn[2]);
        let lvl = cellLightLevel(grids, cx, cy, cz);
        if (lvl <= 0) {
          // A face sits on the boundary between cells; take the brightest
          // neighbour so a lit room does not get black walls.
          for (let dx = -1; dx <= 0; dx++) {
            for (let dy = -1; dy <= 0; dy++) {
              for (let dz = -1; dz <= 0; dz++) {
                const v = cellLightLevel(grids, cx + dx, cy + dy, cz + dz);
                if (v > lvl) lvl = v;
              }
            }
          }
        }
        // Ambient floor from the BRIGHT panel: dark stays dark, but a
        // silhouette stays visible. Level 0 reads as dark, not missing.
        const f = floor + (1 - floor) * Math.pow(lvl / L.max, gamma);
        col[i] = flat[i] * f;
        col[i + 1] = flat[i + 1] * f;
        col[i + 2] = flat[i + 2] * f;
      }
      geo.attributes.color.needsUpdate = true;
    });

    // An emitter block should look like the source of light, not a lit
    // surface: it GLOWS with its own colour. The old code set the emissive
    // colour and then the intensity to 0.0, which cancelled out and left
    // every emitter reading as a dead black block in the one mode whose
    // point is showing where the light comes from. A material carries its
    // emission level in `light`, so glow tracks it.
    const maxL = L.max || 15;
    assetRoot.traverse(o => {
      if (!o.material || !o.material.emissive) return;
      const g = (state.mesh.groups || []).find(x => x.name === o.userData.part);
      if (!g || !(g.light > 0) || !g.color) return;
      o.material.emissive.set(g.color);
      o.material.emissiveIntensity = 0.55 + 0.65 * Math.min(1, g.light / maxL);
    });
    renderStageHud();
  }

  /** The numbers behind the picture, so LIT is not just a look. */
  function renderStageHud() {
    const host = document.getElementById('lit-hud');
    if (!host) return;
    const L = lightData();
    if (!litMode || !L) { host.classList.add('hidden'); return; }
    const s = L.survey || {};
    const dark = s.dark_standable || 0;
    const stand = s.standable || 0;
    const pct = stand ? Math.round(100 * dark / stand) : 0;
    const tone = dark === 0 ? 'text-emerald-300' : (pct > 40 ? 'text-red-300' : 'text-amber-300');
    const skyNote = s.sky_lit ? `<span class="font-mono text-[10.5px] text-sky-300">${s.sky_lit} in open sun</span>` : '';
    host.innerHTML = `<div class="flex items-center gap-2 flex-wrap">
      <span class="font-mono text-[10.5px] text-zinc-400">${L.emitterCount} emitter(s), brightest ${s.brightest || 0}/${L.max}</span>
      ${skyNote}
      <span class="font-mono text-[10.5px] ${tone}">${dark} of ${stand} standable cells at or below ${L.threshold} in block light AND daylight${dark ? ` (${pct}% dark, darkest ${s.darkest})` : ' — fully lit'}</span>
    </div>`;
    host.classList.remove('hidden');
  }

