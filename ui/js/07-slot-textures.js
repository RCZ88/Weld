/* =====================================================================
 * DesignBridge Studio - 07-slot-textures.js
 * Slot textures in the viewport - planar UVs per bound colour.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * SLOT TEXTURES IN THE VIEWPORT
   * The geometry has no UVs - the exporter writes none - and the model and
   * prop grammars have no texture binding, so there is nothing to sample
   * with. UVs are generated here instead, from world position: for an
   * axis-aligned voxel face that is exact, and for a swept solid it is a
   * reasonable projection. One tile per block either way, which is 16
   * voxels on a model and one cell on a structure.
   * =================================================================== */
  const slotTexCache = new Map();

  function slotTextureFor(hex) {
    const st = (state.mesh && state.mesh.slotTextures) || null;
    if (!st || !hex) return null;
    return st[String(hex).toUpperCase()] || null;
  }

  /** Is this texture one of the shared, cached slot tiles? Such textures
   *  outlive any single mesh, so disposing one with its mesh would poison
   *  the cache for every later asset. clearStage asks this before freeing. */
  function slotTexCacheHas(tex) {
    if (!tex) return false;
    for (const v of slotTexCache.values()) if (v === tex) return true;
    return false;
  }

  function loadSlotTexture(url, onReady) {
    // Must RETURN the cached texture: falling out of here with no value
    // meant the second application set material.map to undefined, so any
    // re-render - a cut, a light toggle - silently stripped the textures.
    if (slotTexCache.has(url)) {
      const hit = slotTexCache.get(url);
      if (onReady) onReady(hit);
      return hit;
    }
    const loader = new THREE.TextureLoader();
    const tex = loader.load(API.BASE + url, () => { if (onReady) onReady(tex); });
    tex.magFilter = THREE.NearestFilter;      // these are 16px tiles
    tex.minFilter = THREE.NearestFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    slotTexCache.set(url, tex);
    return tex;
  }

  function generatePlanarUVs_unused(geo, tile) {
    const pos = geo.attributes.position;
    if (!pos) return;
    const p = pos.array;
    const uv = new Float32Array((p.length / 3) * 2);
    const t = tile || 16;
    for (let i = 0; i < p.length; i += 9) {
      // Face normal from the triangle's own two edges.
      const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      const nx = Math.abs(ay * bz - az * by);
      const ny = Math.abs(az * bx - ax * bz);
      const nz = Math.abs(ax * by - ay * bx);
      for (let v = 0; v < 3; v++) {
        const x = p[i + v * 3], y = p[i + v * 3 + 1], z = p[i + v * 3 + 2];
        let u, w;
        if (nx >= ny && nx >= nz) { u = z; w = y; }        // facing X
        else if (ny >= nx && ny >= nz) { u = x; w = z; }   // facing Y
        else { u = x; w = y; }                              // facing Z
        const o = ((i / 9) * 3 + v) * 2;
        uv[o] = u / t;
        uv[o + 1] = w / t;
      }
    }
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  }

  /** Put the bound texture on the triangles whose colour is that slot.
   *
   *  A bone is NOT a material slot: one bone can hold boxes of several
   *  colours, and the payload's bone groups carry no colour at all. The
   *  colour lives per vertex, so the triangles are bucketed by it and the
   *  mesh gets one geometry group per bucket with a material each. Models
   *  are small enough (a few hundred triangles) that rebuilding the
   *  geometry this way costs nothing.
   */
  function hexOfVertex(col, i) {
    const r = Math.round(col[i] * 255), g = Math.round(col[i + 1] * 255), b = Math.round(col[i + 2] * 255);
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  let slotTrace = [];
  /* (2026.12.16-6) THE APPLY REPORT. applySlotTextures used to work in
   * total silence: it filled a trace array nobody read, so when a binding
   * did not match any colour the model actually wears, the stage just
   * stayed flat and NOTHING said why - "it doesn't show any logs or show
   * any progress or show what maps to which". The report answers all
   * three: how many colours are bound, how many triangles got textured,
   * and - the case that matters - when bindings exist but NONE matched,
   * it says the model's real colours out loud so the fix is obvious. */
  function slotApplyReport() {
    const m = state.mesh || {};
    const st = m.slotTextures || {};
    const drops = m.slotDrops || [];
    const boundKeys = Object.keys(st);
    const parts = slotTrace.filter(t => t && t.part);
    const mappedParts = parts.filter(t => (t.mapped || 0) > 0);
    const totalMats = parts.reduce((n, t) => n + (t.mapped || 0), 0);
    // The colours the model actually wears, from the vertex colours the
    // trace's parts carried: read them off the payload's groups? The
    // payload has no colour list, but /api/slots does - the report hands
    // the caller enough to explain itself, and slotInfo carries the rest.
    return {
      hasBindings: boundKeys.length > 0,
      bindings: boundKeys,
      drops,
      parts: parts.length,
      mappedParts: mappedParts.length,
      texturedMaterials: totalMats,
      applied: totalMats > 0,
      trace: slotTrace.slice(),
    };
  }
  window.slotApplyReport = slotApplyReport;

  /** The report, SAID OUT LOUD. Called after every stage build so the
   *  operator sees what the mapping did - a quiet ok toast when textures
   *  applied, an error-center entry when bindings exist but matched
   *  nothing (the actual reason "it never applies": the bound hex is not
   *  a colour the model wears). */
  function reportSlotApply() {
    const r = slotApplyReport();
    if (!r.hasBindings) return r;                    // nothing bound - nothing to say
    if (r.applied) {
      const names = r.bindings.map(h => (state.mesh.slotTextures[h] || {}).name)
        .filter(Boolean);
      toast('TEXTURES ON',
        `${r.mappedParts} of ${r.parts} part(s) textured · ${names.slice(0, 4).join(', ')}`
        + (names.length > 4 ? ` +${names.length - 4}` : '')
        + (r.drops.length ? ` · ${r.drops.length} binding(s) dropped` : ''), 'ok');
      return r;
    }
    // Bindings exist, nothing applied. THE answer the operator was owed.
    const slots = (state.slotInfo && state.slotInfo.slots) || [];
    const wears = slots.slice(0, 6).map(sl => `${sl.hex} (${sl.count} box/es)`)
      .join(', ') || 'see the TEXTURE MAP card';
    const boundList = r.bindings.map(h => {
      const drop = r.drops.find(d => d.hex === h);
      return drop ? `${h} → '${drop.name}' (texture missing!)`
                  : `${h} → ${(state.mesh.slotTextures[h] || {}).name || '?'}`;
    }).join(' · ');
    const detail =
      `${r.bindings.length} texture binding(s) exist, but NONE of this model's colours match them - ` +
      `so nothing was textured.\n\n` +
      `THE MODEL WEARS: ${wears}\n` +
      `THE BINDINGS NAME: ${boundList}\n\n` +
      `THE FIX: bind one of the colours the model actually wears - open the TEXTURE BINDINGS ` +
      `modal (its COLOURS ON THIS ASSET row offers them as one-click chips), or set the model's ` +
      `box colours to the bound hexes.`;
    // Straight into the error center (which never opens itself - 2026.12.23-6,
    // FIX 8; the pill counts it, the toast's VIEW chip is the door): the
    // toast wrapper would push a SECOND, thinner entry - one entry with the
    // whole answer is the contract.
    if (window.errorCenter) {
      try {
        window.errorCenter.report({
          title: 'TEXTURES DID NOT APPLY',
          detail,
          source: 'texture bindings',
        });
      } catch {}
    }
    return r;
  }
  window.reportSlotApply = reportSlotApply;

  function applySlotTextures() {
    slotTrace = [];
    if (!HAS3D || !assetRoot) { slotTrace.push({ stop: 'no3d', HAS3D, root: !!assetRoot }); return; }
    // A structure's textures come from its own `material` lines, not from
    // slot bindings - this pass would strip them.
    if (state.mesh && state.mesh.kind === 'structure') { slotTrace.push({ stop: 'structure' }); return; }
    const st = (state.mesh && state.mesh.slotTextures) || null;
    assetRoot.traverse(o => {
      if (!o.geometry || !o.userData.part) return;
      const geo = o.geometry;
      const pos = geo.attributes && geo.attributes.position;
      const col = geo.attributes && geo.attributes.color;
      if (!pos || !col) return;

      // Restore the untouched geometry before deciding again, so unbinding
      // a slot really does put the flat mesh back.
      if (o.userData.baseGeo) {
        geo.attributes.position.array = o.userData.baseGeo.pos;
        geo.attributes.color.array = o.userData.baseGeo.col;
      } else {
        o.userData.baseGeo = {
          pos: pos.array.slice ? pos.array.slice(0) : Array.from(pos.array),
          col: col.array.slice ? col.array.slice(0) : Array.from(col.array),
        };
      }
      const P = o.userData.baseGeo.pos, C = o.userData.baseGeo.col;
      if (!st || !Object.keys(st).length) {
        if (geo.clearGroups) geo.clearGroups();
        if (Array.isArray(o.material)) o.material = o.userData.baseMaterial || o.material[0];
        if (o.material && o.material.map) { o.material.map = null; o.material.needsUpdate = true; }
        if (geo.attributes.uv) delete geo.attributes.uv;
        return;
      }

      // Bucket each triangle: '' means no texture on this colour.
      // (2026.12.15-4) A faces texture buckets per colour AND face class:
      // the SIGNED dominant normal says which class a triangle belongs to
      // (+Y up, -Y down, else side), and each class gets its own tile. A
      // face the document does not declare stays flat colour - it must
      // never silently borrow another face's tile or the strip preview.
      const buckets = new Map();
      for (let i = 0; i < P.length; i += 9) {
        const hx = hexOfVertex(C, i);
        let key = st[hx] ? hx : '';
        if (key && st[hx].faces) {
          const ax = P[i + 3] - P[i], ay = P[i + 4] - P[i + 1], az = P[i + 5] - P[i + 2];
          const bx = P[i + 6] - P[i], by = P[i + 7] - P[i + 1], bz = P[i + 8] - P[i + 2];
          const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
          const anx = Math.abs(nx), any = Math.abs(ny), anz = Math.abs(nz);
          const face = (any >= anx && any >= anz) ? (ny > 0 ? 'up' : 'down') : 'side';
          key = (st[hx].faces[face]) ? (hx + '|' + face) : '';
        }
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(i);
      }
      if (buckets.size === 1 && buckets.has('')) {
        slotTrace.push({ part: o.userData.part, stop: 'nothing bound here' });
        return;
      }

      const order = [...buckets.keys()].sort();            // '' first
      const nP = new Float32Array(P.length);
      const nC = new Float32Array(C.length);
      const nU = new Float32Array((P.length / 3) * 2);
      const mats = [];
      if (!o.userData.baseMaterial) o.userData.baseMaterial = o.material;
      let w = 0;
      if (geo.clearGroups) geo.clearGroups();
      order.forEach(key => {
        const start = w / 3;
        buckets.get(key).forEach(i => {
          for (let k = 0; k < 9; k++) { nP[w + k] = P[i + k]; nC[w + k] = C[i + k]; }
          w += 9;
        });
        const count = (w / 3) - start;
        if (geo.addGroup) geo.addGroup(start, count, mats.length);
        if (!key) {
          mats.push(o.userData.baseMaterial);
        } else {
          // (2026.12.15-4) composite keys 'hex|face' pick the face tile;
          // plain hex keeps the whole-mesh tile. A missing face URL falls
          // back to the base material rather than a broken texture.
          const [bhex, bface] = key.split('|');
          const info = st[bhex] || {};
          const url = bface ? (info.faces && info.faces[bface]) : info.url;
          const m = (url && o.userData.baseMaterial.clone)
            ? o.userData.baseMaterial.clone()
            : new THREE.MeshStandardMaterial({ vertexColors: true });
          if (url) {
            m.map = loadSlotTexture(url, () => { m.needsUpdate = true; });
            m.needsUpdate = true;
          } else {
            return mats.push(o.userData.baseMaterial);
          }
          mats.push(m);
        }
      });
      geo.attributes.position.array = nP;
      geo.attributes.color.array = nC;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      const firstKey = order.find(k => k);
      const tileInfo = firstKey ? (st[firstKey.split('|')[0]] || {}) : {};
      generatePlanarUVsInto(nP, nU, tileInfo.tile || 16);
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(nU, 2));
      o.material = mats.length > 1 ? mats : mats[0];
      slotTrace.push({ part: o.userData.part, keys: [...buckets.keys()],
                       mats: mats.length,
                       mapped: mats.filter(m => m && m.map).length });
    });
  }

  /** Planar UVs chosen per triangle by its dominant axis. */
  function generatePlanarUVsInto(p, uv, tile) {
    const t = tile || 16;
    for (let i = 0; i < p.length; i += 9) {
      const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      const nx = Math.abs(ay * bz - az * by);
      const ny = Math.abs(az * bx - ax * bz);
      const nz = Math.abs(ax * by - ay * bx);
      for (let v = 0; v < 3; v++) {
        const x = p[i + v * 3], y = p[i + v * 3 + 1], z = p[i + v * 3 + 2];
        let u, w2;
        if (nx >= ny && nx >= nz) { u = z; w2 = y; }
        else if (ny >= nx && ny >= nz) { u = x; w2 = z; }
        else { u = x; w2 = y; }
        const o = ((i / 9) * 3 + v) * 2;
        uv[o] = u / t;
        uv[o + 1] = w2 / t;
      }
    }
  }

