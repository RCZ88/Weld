/* =====================================================================
 * DesignBridge Studio - 08-build-inspector.js
 * BUILD INSPECTOR - cut planes, heat map, zone views.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * BUILD INSPECTOR
   * A structure declares its own textures - `material wall soot_iron_plate`
   * - and the payload used to drop the texture name, so a building with
   * every texture declared still rendered as flat paint and nothing said
   * so. That is the difference this panel exists to show: a material is
   * TEXTURED, or it names a texture that does not exist, or it was only
   * ever a colour.
   *
   * Cutting the build open is done by dropping triangles above a level
   * rather than by a clip plane, so the interior reads as solid geometry
   * from any angle instead of as a hollow shell.
   * =================================================================== */
  let buildCut = null;        // null = whole building, else max Y kept
  let buildHeat = false;      // paint light level instead of material colour
  let buildHudOpen = true;

  function isStructure() {
    const p = getActiveProject();
    return !!p && resolvedTrack(p) === 'structure' && !!(state.mesh && state.mesh.ok);
  }

  function buildLevels() {
    const mn = (state.mesh && state.mesh.min) || [0, 0, 0];
    const mx = (state.mesh && state.mesh.max) || [0, 0, 0];
    return [Math.floor(mn[1]), Math.ceil(mx[1])];
  }

  function renderBuildHud() {
    const hud = document.getElementById('build-hud');
    if (!hud) return;
    // The ortho strip shares the band above the dock with this inspector;
    // when it is out, the inspector steps aside rather than sit under it.
    const orthoOn = !document.getElementById('ortho-blueprint-content').classList.contains('hidden');
    if (!isStructure() || orthoOn) { hud.classList.add('hidden'); return; }
    hud.classList.remove('hidden');
    const m = state.mesh;
    const groups = m.groups || [];
    const forms = m.formCounts || {};
    const L = m.light || null;

    const textured = groups.filter(g => g.texState === 'ok').length;
    const missing = groups.filter(g => g.texState === 'missing').length;
    const painted = groups.filter(g => g.texState === 'none').length;
    document.getElementById('build-hud-sum').textContent =
      `${m.cellCount || 0} cells · ${groups.length} materials · ${textured}/${groups.length} textured`;

    document.getElementById('build-hud-body').classList.toggle('hidden', !buildHudOpen);
    document.getElementById('build-hud-caret').style.transform =
      buildHudOpen ? 'rotate(180deg)' : 'none';

    // blocks actually used
    document.getElementById('build-forms').innerHTML = Object.keys(forms).length
      ? Object.entries(forms).sort((a, b) => b[1] - a[1]).map(([f, n]) =>
          `<span class="px-1.5 py-0.5 rounded-md bg-white/[0.07] border border-white/[0.08] font-mono text-[9.5px] text-zinc-200">${escapeHtml(f)} <span class="text-zinc-500">${n}</span></span>`).join('')
      : '<span class="font-mono text-[9.5px] text-zinc-500">none</span>';

    // materials, and the truth about each one's texture
    document.getElementById('build-mats').innerHTML = groups.map(g => {
      const st = g.texState || 'none';
      const tone = st === 'ok' ? 'text-emerald-300' : st === 'missing' ? 'text-red-300' : 'text-amber-300';
      const label = st === 'ok' ? `textured · ${g.texture}`
        : st === 'missing' ? `MISSING: ${g.texture}`
        : 'colour only — no texture named';
      const lit = (g.light || 0) > 0 ? `<span class="font-mono text-[9px] text-amber-200">light ${g.light}</span>` : '';
      return `<div class="px-2 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.07] flex items-center gap-1.5 min-w-0">
        <span class="w-3.5 h-3.5 rounded border border-white/25 shrink-0" style="background:${escapeHtml(g.color || '#888')}"></span>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[10px] text-zinc-200 truncate">${escapeHtml(g.name)} <span class="text-zinc-500">${g.cells || 0}</span></div>
          <div class="font-mono text-[9px] ${tone} truncate">${escapeHtml(label)}</div>
        </div>${lit}
      </div>`;
    }).join('') || '<span class="font-mono text-[9.5px] text-zinc-500">none</span>';

    if (missing || painted) {
      document.getElementById('build-mats').insertAdjacentHTML('beforeend',
        `<div class="font-mono text-[9px] text-zinc-500 px-1 pt-0.5">${
          missing ? `${missing} material(s) name a texture that is not in this workspace. ` : ''
        }${painted ? `${painted} never named one.` : ''}</div>`);
    }

    renderStageBar();
  }

  /** Drop every triangle that sits above the cut, so you see inside. */
  function applyBuildCut() {
    if (!HAS3D || !assetRoot) return;
    assetRoot.traverse(o => {
      const geo = o.geometry;
      if (!geo || !geo.attributes || !geo.attributes.position || !o.userData.part) return;
      if (!o.userData.cutBase) {
        const p = geo.attributes.position.array, c = geo.attributes.color;
        o.userData.cutBase = {
          pos: p.slice ? p.slice(0) : Array.from(p),
          col: c ? (c.array.slice ? c.array.slice(0) : Array.from(c.array)) : null,
        };
      }
      const B = o.userData.cutBase;
      if (buildCut === null) {
        geo.attributes.position.array = B.pos.slice ? B.pos.slice(0) : Array.from(B.pos);
        if (B.col && geo.attributes.color) {
          geo.attributes.color.array = B.col.slice ? B.col.slice(0) : Array.from(B.col);
        }
        if (geo.setDrawRange) geo.setDrawRange(0, B.pos.length / 3);
        geo.attributes.position.needsUpdate = true;
        if (geo.attributes.color) geo.attributes.color.needsUpdate = true;
        return;
      }
      const P = [], C = [];
      for (let i = 0; i < B.pos.length; i += 9) {
        const topY = Math.max(B.pos[i + 1], B.pos[i + 4], B.pos[i + 7]);
        if (topY > buildCut + 0.001) continue;
        for (let k = 0; k < 9; k++) {
          P.push(B.pos[i + k]);
          if (B.col) C.push(B.col[i + k]);
        }
      }
      geo.attributes.position.array = new Float32Array(P);
      if (B.col && geo.attributes.color) geo.attributes.color.array = new Float32Array(C);
      if (geo.setDrawRange) geo.setDrawRange(0, P.length / 3);
      geo.attributes.position.needsUpdate = true;
      if (geo.attributes.color) geo.attributes.color.needsUpdate = true;
    });
  }

  /** Paint the propagated light level instead of the material colour. */
  function applyBuildHeat() {
    if (!HAS3D || !assetRoot) return;
    const L = (state.mesh && state.mesh.light) || null;
    // Same reading as LIT mode: block light or daylight, whichever is
    // brighter, so the LEVELS view stops painting the outdoors blue.
    const grids = L ? { block: lightGrid(L), sky: skyGrid(L), max: L.max || 15,
                        size: L.size || null } : null;
    const mn = (state.mesh && state.mesh.min) || [0, 0, 0];
    assetRoot.traverse(o => {
      const geo = o.geometry;
      if (!geo || !geo.attributes || !geo.attributes.color || !o.userData.part) return;
      const col = geo.attributes.color.array, pos = geo.attributes.position.array;
      if (!buildHeat || !grids) return;
      for (let i = 0; i < col.length; i += 3) {
        const cx = Math.floor(pos[i] - mn[0]);
        const cy = Math.floor(pos[i + 1] - mn[1]);
        const cz = Math.floor(pos[i + 2] - mn[2]);
        let lvl = cellLightLevel(grids, cx, cy, cz);
        if (lvl <= 0) {
          for (let dx = -1; dx <= 0; dx++) for (let dy = -1; dy <= 0; dy++) for (let dz = -1; dz <= 0; dz++) {
            const v = cellLightLevel(grids, cx + dx, cy + dy, cz + dz);
            if (v > lvl) lvl = v;
          }
        }
        // dark blue at 0 through to pale yellow at 15
        const f = lvl / grids.max;
        col[i] = 0.08 + 0.92 * Math.pow(f, 0.8);
        col[i + 1] = 0.10 + 0.80 * Math.pow(f, 1.1);
        col[i + 2] = 0.35 + 0.25 * (1 - f);
      }
      geo.attributes.color.needsUpdate = true;
    });
  }

  /** A structure's textures come from its own document, not from slots. */
  function applyStructureTextures() {
    if (!HAS3D || !assetRoot) return;
    // Only a structure binds textures this way. Without this guard the pass
    // ran over a model too, found no matching group for its part, and took
    // the "no texture here" branch - nulling the map that the material
    // slots had just set. Binding appeared to work and then silently undid
    // itself on the next refresh, which is the mirror of the structure
    // guard inside applySlotTextures.
    if (!state.mesh || state.mesh.kind !== 'structure') return;
    const groups = (state.mesh && state.mesh.groups) || [];
    assetRoot.traverse(o => {
      if (!o.material || !o.geometry || !o.userData.part) return;
      // A mesh can carry a material ARRAY (slot buckets), where `map` is
      // Array.prototype.map - a function, always truthy. Set/clear the map
      // on every material in the array, never on the array itself.
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const g = groups.find(x => x.name === o.userData.part);
      if (!g || g.texState !== 'ok' || !g.texUrl) {
        mats.forEach(m => { if (m && m.map) { m.map = null; m.needsUpdate = true; } });
        return;
      }
      generatePlanarUVsOn(o.geometry, 1.0);     // one tile per cell
      const tex = loadSlotTexture(g.texUrl, () => {
        mats.forEach(m => { if (m) m.needsUpdate = true; });
      });
      mats.forEach(m => { if (m) { m.map = tex; m.needsUpdate = true; } });
    });
  }

  function generatePlanarUVsOn(geo, tile) {
    const pos = geo.attributes && geo.attributes.position;
    if (!pos) return;
    const uv = new Float32Array((pos.array.length / 3) * 2);
    generatePlanarUVsInto(pos.array, uv, tile);
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  }

  function refreshBuildView() {
    applyBuildCut();
    if (activeZone) applyZone();
    applySun();
    applyStructureTextures();
    if (buildHeat) applyBuildHeat(); else applyLitMode();
    applyEdges();          // last: the passes above change the triangles
    renderBuildHud();
  }

