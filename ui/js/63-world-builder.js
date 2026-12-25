/* =====================================================================
 * DesignBridge Studio - 63-world-builder.js
 * THE WORLD BUILDER - Minecraft-style blocks on a big canvas.
 *
 * Scene mode places whole assets; this places BLOCKS. The twelve Core
 * forms, any of a palette of materials, on a canvas up to 192 x 96 x
 * 192: terrain, walls, stairs, roofs - a real place, not an arrangement.
 * Library assets stand on top of the blocks, so a world can be the
 * village green AND the watchtower on it.
 *
 * The AI's door is the same shape as every other door here: one JSON
 * document of operations (db.world.ops.v1) - fill a plateau, raise a
 * wall, place the tower - previewed, then applied. The world prompt
 * teaches it; the plan runner can drive it inside a plan.
 *                                            (2026.12.23-6)
 *
 * Interactions:
 *   click        place the current block against the face you clicked
 *   right-click  erase (or the ERASE tool)
 *   R            rotate the current form
 *   1-5          tools: place / erase / paint / pick / fill
 *   drag         (fill) the rectangle between press and release
 *   ctrl+Z       undo, one block edit at a time
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  let worldModeOn = false;
  window.__worldModeOn = false;   // the window mirror the earlier files read
  let worldRoot = null;              // blocks + placed assets, all of it
  let worldBlocksGroup = null;       // the merged block meshes
  let worldAssetsGroup = null;       // placed library assets
  let world = null;                  // the live document {name,size,sun,materials,blocks,assets}
  let worldDirty = false;
  let worldTool = 'place';           // place | erase | paint | pick | fill | group | nav
  let worldForm = 'cube';
  let worldMat = 'grass';
  let worldOri = 0;
  // The texture brush: what a NEWLY placed block wears. Changing it never
  // repaints the past - that was the whole complaint. A material-wide
  // repaint (the old click) is now shift-click, and PAINT applies the
  // brush to blocks that already exist.
  let worldTexBrush = '';
  // The canvas ceiling, per axis. It was 320 x 160 x 320, which a single
  // mini building (48 x 21) or a boss (90 tall) filled outright. Now it
  // carries 2000-block plains by default and a 2048 ceiling: the canvas
  // holds the world; the BLOCK ceiling (below) is what guards memory.
  const WORLD_MAX = [2048, 512, 2048];
  const WORLD_DEFAULT_SIZE = [2000, 128, 2000];  // the new-canvas default
  const WORLD_RENDER_SOFT = 24000;   // above this the merge shows a progress bar
  let worldBounds = null;              // the visible canvas border
  let worldAnimNodes = [];             // animated group meshes, per frame
  window.__worldSfxDefs = {};          // custom sfx defs placed assets carry
  let worldGhost = null;             // the placement preview
  let worldTarget = null;            // {cell:[x,y,z], placeAt:[x,y,z], normal}
  let worldDragStart = null;         // fill tool: the first corner
  let worldDragMesh = null;
  const worldUndoStack = [];         // inverse ops, newest last
  const worldPlacedMeshes = [];      // {pid, name, grp, ring, radius, data}

  /* ------------------------------------------------------------------ *
   * Form geometry - the Core 12 as pieces, matching structurebridge.
   * Boxes are exact; the three clipped forms (slope_45, slope_corner,
   * chamfer_edge) are built as wedges/pyramids with the same silhouette.
   * ------------------------------------------------------------------ */
  const WORLD_FORMS = {
    cube:          { boxes: [[0, 0, 0, 1, 1, 1]] },
    slab_half:     { boxes: [[0, 0, 0, 1, .5, 1]] },
    plate_quarter: { boxes: [[0, 0, 0, 1, .25, 1]] },
    stair:         { boxes: [[0, 0, 0, 1, .5, 1], [0, .5, .5, 1, 1, 1]] },
    slope_45:      { wedge: { base: [0, 0, 0, 1, 0, 1], top: [0, 1, 1], axis: 'z' } },
    slope_corner:  { pyramid: { base: [0, 0, 0, 1, 0, 1], apex: [1, 1, 1] } },
    chamfer_edge:  { boxes: [[0, 0, 0, 1, .75, 1]],
                     wedge: { base: [0, .75, 0, 1, .75, 1], top: [0, 1, 1], axis: 'z' } },
    column:        { boxes: [[.125, 0, .125, .875, 1, .875]] },
    girder:        { boxes: [[.3125, 0, .3125, .6875, 1, .6875]] },
    corbel_arch:   { boxes: [[0, .75, 0, 1, 1, 1], [0, 0, .75, 1, .75, 1], [0, .5, .5, 1, .75, .75]] },
    channel_trough:{ boxes: [[0, 0, 0, 1, .25, 1], [0, .25, 0, .25, 1, 1], [.75, .25, 0, 1, 1, 1]] },
    trim_edge:     { boxes: [[0, 0, .75, 1, .25, 1]] },
  };
  const WORLD_FORM_ORIS = {
    cube: 1, slab_half: 4, plate_quarter: 4, stair: 4, slope_45: 4,
    slope_corner: 4, chamfer_edge: 4, column: 1, girder: 1, corbel_arch: 4,
    channel_trough: 4, trim_edge: 4,
  };

  /** The 4 yaw rotations (the preview's honest subset of the engine's 24;
   * the world document keeps whatever ori it was given). */
  function worldYawMatrix(ori) {
    const n = ((ori % 4) + 4) % 4;
    switch (n) {
      case 1: return (x, y, z) => [z, y, -x];       // 90 deg
      case 2: return (x, y, z) => [-x, y, -z];      // 180
      case 3: return (x, y, z) => [-z, y, x];       // 270
      default: return (x, y, z) => [x, y, z];
    }
  }

  /* Per-face shading, the Minecraft read: top bright, sides two tones,
   * bottom dark. Baked into vertex colours so even an unlit render keeps
   * the blocky look; the sun still adds its own direction on top. */
  const FACE_SHADE = { top: 1.0, north: 0.8, south: 0.8, east: 0.68, west: 0.68, bottom: 0.5 };

  /** Emit one transformed triangle into the growing arrays. The normal is
   * computed from the triangle itself, so a rotated wedge is lit as truly
   * as a rotated box with no special cases. */
  function worldPushTri(P, N, C, a, b, c, shade, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    [a, b, c].forEach(v => { P.push(v[0], v[1], v[2]); N.push(nx, ny, nz); });
    const s = FACE_SHADE[shade] !== undefined ? FACE_SHADE[shade] : 0.8;
    for (let i = 0; i < 3; i++) C.push(col.r * s, col.g * s, col.b * s);
  }

  function worldBoxPieces(out, spec, mat4cell, col) {
    const [x0, y0, z0, x1, y1, z1] = spec;
    const v = (x, y, z) => mat4cell(x0 + x * (x1 - x0), y0 + y * (y1 - y0), z0 + z * (z1 - z0));
    const P = out.P, N = out.N, C = out.C;
    // The shade label rides the piece's local frame; after a yaw the
    // geometry rotates and the label follows it, which is exactly how the
    // engine shades a turned block.
    const faces = [
      { q: [v(0,1,0), v(0,1,1), v(1,1,1), v(1,1,0)], s: 'top' },
      { q: [v(0,0,0), v(1,0,0), v(1,0,1), v(0,0,1)], s: 'bottom' },
      { q: [v(0,0,1), v(1,0,1), v(1,1,1), v(0,1,1)], s: 'south' },
      { q: [v(0,0,0), v(0,1,0), v(1,1,0), v(1,0,0)], s: 'north' },
      { q: [v(1,0,0), v(1,1,0), v(1,1,1), v(1,0,1)], s: 'east' },
      { q: [v(0,0,0), v(0,0,1), v(0,1,1), v(0,1,0)], s: 'west' },
    ];
    faces.forEach(f => {
      worldPushTri(P, N, C, f.q[0], f.q[1], f.q[2], f.s, col);
      worldPushTri(P, N, C, f.q[0], f.q[2], f.q[3], f.s, col);
    });
  }

  function worldWedgePieces(out, w, mat4cell, col) {
    // A wedge rises along +z (or its rotated equivalent): full height at
    // the top edge, nothing at the base edge, like slope_45's clip plane.
    const [bx0, by0, bz0, bx1, bz1] = w.base;
    const [tx, ty, tz] = w.top;
    const v = (x, y, z) => mat4cell(x, y, z);
    // 6 corners: base rectangle at y0, top edge at (ty, tz) spanning x.
    const b00 = v(bx0, by0, bz0), b10 = v(bx1, by0, bz0), b11 = v(bx1, by0, bz1), b01 = v(bx0, by0, bz1);
    const t0 = v(tx, ty, tz), t1 = v(bx1, ty, tz);
    const P = out.P, N = out.N, C = out.C;
    worldPushTri(P, N, C, b00, b10, b11, 'bottom', col);
    worldPushTri(P, N, C, b00, b11, b01, 'bottom', col);
    worldPushTri(P, N, C, b00, b10, t1, 'south', col);
    worldPushTri(P, N, C, b00, t1, t0, 'south', col);
    worldPushTri(P, N, C, b01, b11, t1, 'north', col);
    worldPushTri(P, N, C, b01, t1, t0, 'north', col);
    worldPushTri(P, N, C, b00, t0, b01, 'west', col);
    worldPushTri(P, N, C, b10, b11, t1, 'east', col);
  }

  function worldPyramidPieces(out, py, mat4cell, col) {
    const [bx0, by0, bz0, bx1, bz1] = py.base;
    const [ax, ay, az] = py.apex;
    const v = (x, y, z) => mat4cell(x, y, z);
    const b00 = v(bx0, by0, bz0), b10 = v(bx1, by0, bz0), b11 = v(bx1, by0, bz1), b01 = v(bx0, by0, bz1);
    const apex = v(ax, ay, az);
    const P = out.P, N = out.N, C = out.C;
    worldPushTri(P, N, C, b00, b10, b11, 'bottom', col);
    worldPushTri(P, N, C, b00, b11, b01, 'bottom', col);
    worldPushTri(P, N, C, b01, b11, apex, 'north', col);
    worldPushTri(P, N, C, b00, b01, apex, 'west', col);
    worldPushTri(P, N, C, b10, b00, apex, 'south', col);
    worldPushTri(P, N, C, b11, b10, apex, 'east', col);
  }

  /** Planar UVs for a merged block mesh: each triangle is mapped by its
   *  dominant axis, anchored at the triangle's own minimum corner - so a
   *  1x1 block face spans the whole texture tile (0..1) whatever cell it
   *  is in. (Naive fract() would map an exact 1.0 corner back to 0 and
   *  collapse the face onto one texel.) */
  function worldPlanarUVs(P) {
    const uv = new Float32Array((P.length / 3) * 2);
    for (let i = 0; i < P.length; i += 9) {
      const ax = P[i+3]-P[i], ay = P[i+4]-P[i+1], az = P[i+5]-P[i+2];
      const bx = P[i+6]-P[i], by = P[i+7]-P[i+1], bz = P[i+8]-P[i+2];
      const nx = Math.abs(ay*bz-az*by), ny = Math.abs(az*bx-ax*bz), nz = Math.abs(ax*by-ay*bx);
      const pick = v => {
        const x = P[i+v*3], y = P[i+v*3+1], z = P[i+v*3+2];
        if (nx >= ny && nx >= nz) return [z, y];
        if (ny >= nx && ny >= nz) return [x, z];
        return [x, y];
      };
      const c0 = pick(0), c1 = pick(1), c2 = pick(2);
      const u0 = Math.floor(Math.min(c0[0], c1[0], c2[0]));
      const w0 = Math.floor(Math.min(c0[1], c1[1], c2[1]));
      [c0, c1, c2].forEach((c, v) => {
        const o = ((i / 9) * 3 + v) * 2;
        uv[o] = c[0] - u0; uv[o+1] = c[1] - w0;
      });
    }
    return uv;
  }

  /** Emit every piece of one form, yawed by ori, into per-material arrays. */
  function worldEmitForm(out, form, ori, mat4cell, col) {
    const spec = WORLD_FORMS[form] || WORLD_FORMS.cube;
    (spec.boxes || []).forEach(b => worldBoxPieces(out, b, mat4cell, col));
    if (spec.wedge) worldWedgePieces(out, spec.wedge, mat4cell, col);
    if (spec.pyramid) worldPyramidPieces(out, spec.pyramid, mat4cell, col);
  }

  /* ------------------------------------------------------------------ *
   * Rebuild: one merged mesh per material + texture + anim group.
   *
   * A block's texture is what it was PLACED with (cell.tex); a
   * material-wide bind (world.tex) fills the gap; flat colour otherwise.
   * A block inside an animated group merges with its group only, so the
   * group can move as one piece without touching its neighbours.
   * ------------------------------------------------------------------ */
  /** The innermost group whose box contains the cell - animated ones win,
   *  so a decorative box over a moving part does not steal its blocks. */
  function worldGroupOf(x, y, z) {
    const groups = (world && world.groups) || {};
    const anims = (world && world.anims) || {};
    let best = null;
    Object.entries(groups).forEach(([name, g]) => {
      const b = g.box || [];
      if (x >= b[0] && x <= b[3] && y >= b[1] && y <= b[4] && z >= b[2] && z <= b[5]) {
        if (!best || (anims[name] && !anims[best])) best = name;
      }
    });
    return best;
  }

  /* THE MERGE, IN SLICES. A 120,000-block world used to freeze the tab
   * with no word of what was happening - "keeps generating, generating
   * and I can't see what's going on". Now the merge runs in slices: the
   * UI stays alive, and while it works a progress pill says exactly where
   * it is (and how many blocks the world carries). */
  let worldRebuildJob = 0;
  let worldProgressEl = null;
  function worldProgressPill() {
    if (worldProgressEl) return worldProgressEl;
    worldProgressEl = document.createElement('div');
    worldProgressEl.id = 'world-progress';
    worldProgressEl.className = 'hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-[260] px-4 py-2 rounded-full glass-pod-panel border border-sky-400/30 flex items-center gap-2.5 pointer-events-none';
    worldProgressEl.innerHTML = `
      <span class="material-symbols-outlined text-[15px] text-sky-300 animate-spin">progress_activity</span>
      <span class="font-mono text-[10.5px] font-semibold text-zinc-100" id="world-progress-label">MERGING…</span>
      <span class="w-32 h-1.5 rounded-full bg-white/10 overflow-hidden">
        <span class="block h-full bg-sky-400/80" id="world-progress-bar" style="width:0%"></span>
      </span>`;
    document.body.appendChild(worldProgressEl);
    return worldProgressEl;
  }
  function worldProgressShow(done, total) {
    const el = worldProgressPill();
    el.classList.remove('hidden');
    const pct = total ? Math.round(done / total * 100) : 0;
    const label = el.querySelector('#world-progress-label');
    const bar = el.querySelector('#world-progress-bar');
    if (label) label.textContent = `MERGING ${done.toLocaleString()} / ${total.toLocaleString()} blocks…`;
    if (bar) bar.style.width = pct + '%';
  }
  function worldProgressHide() {
    if (worldProgressEl) worldProgressEl.classList.add('hidden');
  }

  function worldRebuildBlocks() {
    if (!worldBlocksGroup) return;
    const job = ++worldRebuildJob;
    while (worldBlocksGroup.children.length) {
      const c = worldBlocksGroup.children.pop();
      worldBlocksGroup.remove(c);
      if (c.geometry) c.geometry.dispose();
      if (c.material) c.material.dispose();
    }
    worldAnimNodes = [];
    if (!world) { worldProgressHide(); return; }
    const mats = world.materials || {};
    const byBucket = {};
    const entries = [];
    world.blocks.forEach((cell, key) => entries.push([key, cell]));
    const total = entries.length;
    // Small worlds merge in one pass exactly as before; big ones slice.
    const CHUNK = total > WORLD_RENDER_SOFT ? 3000 : total;
    let i = 0;
    const emitSlice = (from, to) => {
      for (let n = from; n < to; n++) {
        const [key, cell] = entries[n];
        const m = cell.mat || 'stone';
        // The texture a block wears: its own first, the material-wide bind
        // as the fallback. cell.tex is what the brush carried when it was
        // placed - changing the brush later changes nothing behind it.
        const t = cell.tex || (world.tex || {})[m] || '';
        const [x, y, z] = key.split(',').map(Number);
        const gname = worldGroupOf(x, y, z);
        const bk = m + '\u0001' + t + '\u0001' + (gname || '');
        (byBucket[bk] = byBucket[bk] || { P: [], N: [], C: [], mat: m, tex: t, group: gname });
        const yaw = worldYawMatrix(cell.ori || 0);
        const col = new THREE.Color(mats[m] || '#8A8F98');
        // THE HALF-CELL LIFT: a block with yoff rides its cell's own
        // fraction, so a cube with yoff=.5 sits flush on the slab below -
        // stacked without the gap. Old worlds carry no yoff: y+0, exactly
        // as before.
        const yoff = +cell.yoff || 0;
        worldEmitForm(byBucket[bk], cell.form, cell.ori || 0,
          (px, py, pz) => {
            const [rx, ry, rz] = yaw(px - .5, py - .5, pz - .5);
            return [x + rx + .5, y + yoff + ry, z + rz + .5];
          }, col);
      }
    };
    const finish = () => {
      Object.values(byBucket).forEach(a => {
        if (!a.P.length) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(a.P, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(a.N, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(a.C, 3));
        // A bucket with a texture is drawn WITH it: the same merged
        // geometry, plus planar UVs per block face (each 1x1 face maps the
        // whole tile, the Minecraft read), and a cached tile texture instead
        // of vertex colours.
        let mat = null;
        if (a.tex && typeof texUrl === 'function' && typeof loadSlotTexture === 'function') {
          const url = texUrl(a.tex);
          if (url) {
            geo.setAttribute('uv', new THREE.Float32BufferAttribute(worldPlanarUVs(a.P), 2));
            mat = new THREE.MeshLambertMaterial({ map: null });
            // loadSlotTexture returns the texture (cached or freshly loading)
            // and calls back when the image is ready - which only needs the
            // material flag flipped, never another rebuild (that would loop).
            mat.map = loadSlotTexture(url, () => { mat.needsUpdate = true; });
          }
        }
        if (!mat) mat = new THREE.MeshLambertMaterial({ vertexColors: true });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData.worldMat = a.mat;
        // An animated group rides a pivot at its base: the merged geometry
        // is offset onto the pivot so wind/bob/spin turn about the ground,
        // not about the world origin.
        const anim = a.group && (world.anims || {})[a.group];
        if (a.group && anim) {
          const box = (world.groups[a.group] || {}).box || [0,0,0,0,0,0];
          const cx = (box[0] + box[3] + 1) / 2, cz = (box[2] + box[5] + 1) / 2, by = box[1];
          const pivot = new THREE.Group();
          pivot.position.set(cx, by, cz);
          mesh.position.set(-cx, -by, -cz);
          pivot.add(mesh);
          pivot.userData.worldAnim = { name: a.group, anim, box };
          worldBlocksGroup.add(pivot);
          if (anim.kind === 'explode') worldApplyExplode(mesh, anim);
          else worldAnimNodes.push(pivot);
        } else {
          worldBlocksGroup.add(mesh);
        }
      });
      worldProgressHide();
      paintWorldPanel();
    };
    if (i >= total) { finish(); return; }
    const step = () => {
      if (job !== worldRebuildJob) return;    // a newer rebuild superseded this one
      const end = Math.min(total, i + CHUNK);
      emitSlice(i, end);
      i = end;
      if (i < total) {
        worldProgressShow(i, total);
        setTimeout(step, 0);
        return;
      }
      finish();
    };
    step();
  }

  /** EXPLODE is a static displacement, not a motion: every vertex drifts
   *  away from the group's centre by amp degrees of the exploded view.
   *  Done once at rebuild; amp=0 puts every block back exactly. */
  function worldApplyExplode(mesh, anim) {
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    const cx = (bb.min.x + bb.max.x) / 2, cy = (bb.min.y + bb.max.y) / 2, cz = (bb.min.z + bb.max.z) / 2;
    const k = Math.max(0, Math.min(2, +anim.amp || 1)) * 0.6;
    if (!mesh.userData.explodedBase) {
      mesh.userData.explodedBase = Float32Array.from(pos.array);
    }
    const base = mesh.userData.explodedBase;
    for (let i = 0; i < pos.count; i++) {
      const o = i * 3;
      pos.array[o]     = base[o]     + (base[o] - cx) * k;
      pos.array[o + 1] = base[o + 1] + (base[o + 1] - cy) * k;
      pos.array[o + 2] = base[o + 2] + (base[o + 2] - cz) * k;
    }
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

  let worldRebuildQueued = false;
  function worldQueueRebuild() {
    if (worldRebuildQueued) return;
    worldRebuildQueued = true;
    // rAF batches a burst of edits into one rebuild, but a throttled or
    // hidden tab can starve rAF entirely - the timeout is the floor that
    // guarantees the rebuild happens.
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      worldRebuildQueued = false;
      worldRebuildBlocks();
    };
    requestAnimationFrame(run);
    setTimeout(run, 200);
  }

  /* ------------------------------------------------------------------ *
   * Enter / leave. The world mode owns the stage: blocks first, assets
   * on top, one camera, one sun.
   * ------------------------------------------------------------------ */
  function blankWorld(name, size) {
    return { format: 'db.world.v1', name: name || 'untitled world',
             size: size || WORLD_DEFAULT_SIZE.slice(),
             sun: { az: 45, el: 55, sky: 1.0, exposure: 1.15 },
             materials: {
               grass: '#5FA052', dirt: '#7A5A3A', stone: '#8A8F98', sand: '#D9C98A',
               wood: '#9A7248', planks: '#B08A56', brick: '#A0524A', metal: '#9AA6B2',
               glass: '#BFE3E8', snow: '#E8EEF2', water: '#4A7EC0', lamp: '#FFD9A0',
               slate: '#4A5058', moss: '#5A7A4A' },
             blocks: new Map(), assets: [], tex: {} };
  }
  /* world.tex is {material name -> texture name}: the materials a texture
   * has been bound to. It rides the saved document, so a textured world
   * stays textured. */

  function setWorldMode(on) {
    if (on === worldModeOn) return;
    if (!HAS3D) { toast('3D STAGE OFF', 'The world builder needs the live viewport.', 'warn'); return; }
    worldModeOn = on;
    window.__worldModeOn = on;
    const slab = document.getElementById('right-slab-content');
    if (on) {
      if (sceneModeOn) setSceneMode(false);
      if (typeof automateOpen !== 'undefined' && automateOpen) setAutomateOpen(false);
      assetRoot.visible = false;
      // (2026.12.23-6) the single-asset stage's SCALE REFERENCE hides with
      // the stage itself (05-stage-core owns it; the rebuild on the way
      // out of world mode brings it back).
      if (window.setScaleRefVisible) window.setScaleRefVisible(false);
      worldRoot = worldRoot || new THREE.Group();
      worldBlocksGroup = worldBlocksGroup || new THREE.Group();
      worldAssetsGroup = worldAssetsGroup || new THREE.Group();
      worldRoot.add(worldBlocksGroup); worldRoot.add(worldAssetsGroup);
      scene.add(worldRoot);
      if (!world) world = blankWorld();
      world.groups = world.groups || {};
      world.anims = world.anims || {};
      buildGrid(world.size[0]);
      buildWorldBounds();
      worldRebuildBlocks();
      applyWorldSun();
      frameWorld();
      // The panel is a surface of the right slab now: .world-open swaps
      // the CAD tabs out and this surface in. It used to float over the
      // stage, immovable, covering whatever stood behind it.
      if (slab) slab.classList.add('world-open');
      // The texture grid needs the library list fresh: entering the world
      // surface reloads it for BLOCK surfaces, so every texture shows (and
      // the tex grid is never a stale or empty list).
      if (typeof loadTextureList === 'function') {
        loadTextureList('block').then(() => paintWorldPanel()).catch(() => {});
      }
      toast('WORLD MODE', 'Click to place, right-click to erase, R to rotate. Fill a ground first.', 'ok');
    } else {
      if (slab) slab.classList.remove('world-open');
      hideWorldGhost();
      if (worldRoot) scene.remove(worldRoot);
      assetRoot.visible = true;
      buildGrid(50);
      modelRadius = 20;
      fitStudioRig();
      rebuildStage();
    }
    if (window._paintSlabModeButtons) window._paintSlabModeButtons();
    if (window._paintModeRail) window._paintModeRail();
  }

  /** Apply the world's own sun to the studio rig, and remember it. */
  function applyWorldSun() {
    if (!world || !world.sun) return;
    const s = world.sun;
    sunAzi = Math.round(s.az || 45); sunEle = Math.round(s.el || 55);
    skyLevel = Math.round(Math.max(0, Math.min(100, (s.sky || 1) * 100)));
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
    set('sb-azi', sunAzi); set('sb-ele', sunEle); set('sb-sky', skyLevel);
    const lb = (id, v, f) => { const el = document.getElementById(id); if (el) el.textContent = f(v); };
    lb('sb-azi-label', sunAzi, v => v + '\u00B0'); lb('sb-ele-label', sunEle, v => v + '\u00B0');
    lb('sb-sky-label', skyLevel, v => (v / 100).toFixed(1) + '\u00D7');
    if (typeof LIGHT_CFG !== 'undefined' && LIGHT_CFG) {
      LIGHT_CFG.exposure = Math.max(0.2, Math.min(3, s.exposure || 1.15));
      if (renderer) renderer.toneMappingExposure = LIGHT_CFG.exposure;
    }
    sunOn = true;
    applySun();
    markToggle('sb-sun', true);
  }

  function frameWorld() {
    const sx = world.size[0], sz = world.size[2];
    const span = Math.max(sx, sz, 30);
    modelRadius = Math.max(20, span * 0.7);
    fitStudioRig();
    setCameraPreset('iso', true);
  }

  /* ------------------------------------------------------------------ *
   * Picking: blocks first, then the ground plane.
   * ------------------------------------------------------------------ */
  function worldRaycast(ev) {
    if (!renderer) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    // Blocks: the hit face decides where the next block goes.
    if (worldBlocksGroup && worldBlocksGroup.children.length) {
      const hits = rc.intersectObjects(worldBlocksGroup.children, false);
      if (hits.length) {
        const h = hits[0];
        const p = h.point, n = h.face ? h.face.normal : new THREE.Vector3(0, 1, 0);
        const cell = [Math.floor(p.x - n.x * 0.5), Math.floor(p.y - n.y * 0.5), Math.floor(p.z - n.z * 0.5)];
        const place = [Math.floor(p.x + n.x * 0.5), Math.floor(p.y + n.y * 0.5), Math.floor(p.z + n.z * 0.5)];
        return { cell, placeAt: place, normal: [n.x, n.y, n.z] };
      }
    }
    // Assets standing in the world are solid ground too. The exact hit
    // height rides along (hitY) so a block placed on top of an asset can
    // sit FLUSH on its real surface instead of floating a cell above.
    if (worldAssetsGroup && worldAssetsGroup.children.length) {
      const hits = rc.intersectObjects(worldAssetsGroup.children, true);
      if (hits.length) {
        const h = hits[0];
        const p = h.point, n = h.face ? h.face.normal : new THREE.Vector3(0, 1, 0);
        return { cell: [Math.floor(p.x), Math.floor(p.y - 0.01), Math.floor(p.z)],
                 placeAt: [Math.floor(p.x), Math.floor(p.y + 0.99), Math.floor(p.z)],
                 normal: [n.x, n.y, n.z], onAsset: true, hitY: p.y };
      }
    }
    // The empty ground: y=0.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    if (rc.ray.intersectPlane(plane, hit)) {
      return { cell: [Math.floor(hit.x), -1, Math.floor(hit.z)],
               placeAt: [Math.floor(hit.x), 0, Math.floor(hit.z)],
               normal: [0, 1, 0] };
    }
    return null;
  }

  function worldInBounds(x, y, z) {
    const [sx, sy, sz] = world.size;
    return x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz;
  }

  /* THE FLUSH SNAP - THE STACKING GRID. "have we made it so we can stack
   * stuff on top of the other without the gaps?" - and the operator's own
   * GCD idea: take every form's height in 1/8-block steps, take the
   * GREATEST COMMON DIVISOR of those, and snap every landing to that
   * grid. Every combination and permutation of forms then stacks flush -
   * cube on slab (yoff .5), slab on plate (.25), plate on plate on plate
   * (.25+.25=.5) - because every height is a multiple of the grid.
   *
   * Three flush lands this answers:
   *   TOP face    - the new block sits on the neighbour's real surface;
   *   SIDE face   - the new block INHERITS the neighbour's yoff, so a
   *                 row raised on slabs stays raised instead of dropping
   *                 one block to the floor with a gap below;
   *   ASSET top   - blocks land flush on a placed model's real top, from
   *                 the exact ray hit height, snapped to the same grid. */
  const WORLD_FORM_HEIGHT = {
    cube: 1, slab_half: .5, plate_quarter: .25, stair: 1, slope_45: 1,
    slope_corner: 1, chamfer_edge: 1, column: 1, girder: 1, corbel_arch: 1,
    channel_trough: 1, trim_edge: .25,
  };
  /* The stacking grid: GCD of all form heights, in eighths of a block.
   * For the twelve core forms that is 2 eighths - a quarter block. */
  const STACK_EIGHTHS = (() => {
    const gcd = (a, b) => b ? gcd(b, a % b) : a;
    let g = 0;
    Object.values(WORLD_FORM_HEIGHT).forEach(h => {
      const e = Math.round(h * 8);
      if (e > 0) g = gcd(g, e);
    });
    return g || 8;
  })();
  const snapEighths = y => Math.round(y * 8 / STACK_EIGHTHS) * STACK_EIGHTHS / 8;
  function worldFlushPlace(target) {
    const n = (target && target.normal) || [0, 0, 0];
    // ON TOP OF A PLACED ASSET: the ray's own hit height IS the surface.
    // Land flush on it, snapped to the stacking grid, instead of a whole
    // cell above the model's head.
    if (target && target.onAsset && n[1] > 0.5 && isFinite(target.hitY)) {
      const y = Math.floor(target.hitY + 1e-6);
      const frac = snapEighths(Math.min(.99, Math.max(0, target.hitY - y)));
      return { at: [target.placeAt[0], y, target.placeAt[2]], yoff: frac };
    }
    if (!(n[1] > 0.5)) {
      // A SIDE face: inherit the neighbour's lift, so raised rows stay
      // flush. The neighbour is the block INSIDE the clicked face.
      const cell = target && target.cell;
      if (cell) {
        const c = world.blocks.get(worldKey(cell[0], cell[1], cell[2]));
        const ny = c ? (+c.yoff || 0) : 0;
        if (ny) return { at: (target.placeAt || [0, 0, 0]).slice(), yoff: ny };
      }
      return { at: (target ? target.placeAt : [0, 0, 0]).slice(), yoff: 0 };
    }
    const cell = target.cell || [0, 0, 0];
    const c = world.blocks.get(worldKey(cell[0], cell[1], cell[2]));
    if (!c) return { at: target.placeAt.slice(), yoff: 0 };
    const top = (WORLD_FORM_HEIGHT[c.form] || 1) + (+c.yoff || 0);
    const frac = snapEighths(top % 1);
    if (!frac) return { at: target.placeAt.slice(), yoff: 0 };   // a full top: the integer grid
    return { at: [cell[0], cell[1] + Math.floor(top), cell[2]], yoff: frac };
  }

  function worldKey(x, y, z) { return `${x},${y},${z}`; }

  /* The ghost: the ACTUAL FORM the next block will take, green when it
   * fits, amber out of bounds, red for erase. A box preview for a stair
   * was a lie - you placed what you could not see. */
  const worldGhostGeoCache = {};
  function worldGhostGeometry(form, ori) {
    const key = form + '#' + (((ori % 4) + 4) % 4);
    if (worldGhostGeoCache[key]) return worldGhostGeoCache[key];
    const a = { P: [], N: [], C: [] };
    const yaw = worldYawMatrix(((ori % 4) + 4) % 4);
    worldEmitForm(a, form, 0,
      (px, py, pz) => {
        const [rx, ry, rz] = yaw(px - .5, py - .5, pz - .5);
        return [rx + .5, ry, rz + .5];
      }, { r: 1, g: 1, b: 1 });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(a.P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(a.N, 3));
    worldGhostGeoCache[key] = geo;
    return geo;
  }

  function ensureWorldGhost() {
    if (worldGhost) return worldGhost;
    const mat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.42, depthWrite: false });
    worldGhost = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.02, 1.02), mat);
    worldGhost.visible = false;
    worldRoot.add(worldGhost);
    return worldGhost;
  }
  function hideWorldGhost() { if (worldGhost) worldGhost.visible = false; }

  function updateWorldGhost() {
    if (!worldModeOn || !worldTarget) { hideWorldGhost(); return; }
    const g = ensureWorldGhost();
    const at = worldTool === 'erase' ? worldTarget.cell : worldTarget.placeAt;
    let [x, y, z] = at;
    let yoff = 0;
    // The ghost shows the FLUSH landing a place would take: on a slab's
    // top face it rides the half-cell, so what you see is the no-gap stack
    // you are about to get.
    if (worldTool === 'place') {
      const fl = worldFlushPlace(worldTarget);
      x = fl.at[0]; y = fl.at[1]; z = fl.at[2]; yoff = fl.yoff;
    }
    // The preview IS the form (erase keeps the honest box; PAINT/PICK
    // outline the block under the cursor the same way).
    if (worldTool === 'place' || worldTool === 'fill' || worldTool === 'group') {
      g.geometry = worldGhostGeometry(worldForm, worldOri);
    } else if (g.geometry.type !== 'BoxGeometry') {
      g.geometry = new THREE.BoxGeometry(1.02, 1.02, 1.02);
    }
    g.position.set(x + 0.5, y + yoff + 0.5, z + 0.5);
    const ok = worldTool === 'erase'
      ? world.blocks.has(worldKey(x, y, z))
      : worldInBounds(x, y, z);
    g.material.color.setHex(ok
      ? (worldTool === 'erase' ? 0xef4444 : (worldTool === 'group' ? 0x38bdf8 : 0x10b981))
      : 0xf59e0b);
    g.visible = true;
  }

  /* ------------------------------------------------------------------ *
   * Edits. Every edit pushes its inverse, so ctrl+Z walks back through
   * exactly what the hand (or a paste) did.
   * ------------------------------------------------------------------ */
  function worldSetBlock(x, y, z, form, mat, ori, quiet, yoff) {
    const key = worldKey(x, y, z);
    const prev = world.blocks.get(key) || null;
    // The brush's texture rides the block it places. Only PAINT and the
    // material-wide bind ever touch a block that is already there.
    const cell = { form, mat, ori };
    if (yoff) cell.yoff = yoff;         // the half-cell lift, flush stacking
    if (worldTexBrush) cell.tex = worldTexBrush;
    world.blocks.set(key, cell);
    if (!quiet) {
      worldUndoStack.push({ kind: 'set', key, prev });
      if (worldUndoStack.length > 200) worldUndoStack.shift();
      worldDirty = true;
    }
    return prev;
  }

  function worldEraseBlock(x, y, z, quiet) {
    const key = worldKey(x, y, z);
    const prev = world.blocks.get(key) || null;
    if (prev) {
      world.blocks.delete(key);
      if (!quiet) {
        worldUndoStack.push({ kind: 'erase', key, prev });
        worldDirty = true;
      }
    }
    return prev;
  }

  function worldUndo() {
    const u = worldUndoStack.pop();
    if (!u) { toast('NOTHING TO UNDO', 'The world is as it started.', 'warn'); return; }
    if (u.kind === 'set') {
      if (u.prev) world.blocks.set(u.key, u.prev); else world.blocks.delete(u.key);
    } else if (u.kind === 'erase') {
      world.blocks.set(u.key, u.prev);
    } else if (u.kind === 'bulk') {
      u.entries.forEach(([key, cell]) => {
        if (cell) world.blocks.set(key, cell); else world.blocks.delete(key);
      });
    }
    worldQueueRebuild();
  }

  function worldApplyTool(ev) {
    if (!worldTarget) return;
    const at = worldTool === 'erase' ? worldTarget.cell : worldTarget.placeAt;
    let [x, y, z] = at;
    if (worldTool === 'place') {
      // Flush stacking: a top-face place on a shorter block rides that
      // block's real surface (yoff), so nothing is stacked with gaps.
      const fl = worldFlushPlace(worldTarget);
      x = fl.at[0]; y = fl.at[1]; z = fl.at[2];
      if (!worldInBounds(x, y, z)) { toast('OUT OF BOUNDS', `The canvas is ${world.size.join(' x ')}; raise it in the panel.`, 'warn'); return; }
      worldSetBlock(x, y, z, worldForm, worldMat, worldOri, false, fl.yoff);
      worldQueueRebuild();
    } else if (worldTool === 'erase') {
      worldEraseBlock(x, y, z);
      worldQueueRebuild();
    } else if (worldTool === 'paint') {
      const cell = world.blocks.get(worldKey(x, y, z));
      if (cell) {
        // PAINT is the explicit retroactive change: the block becomes the
        // brush - material AND texture. No brush texture strips to colour.
        cell.mat = worldMat;
        if (worldTexBrush) cell.tex = worldTexBrush; else delete cell.tex;
        worldDirty = true; worldQueueRebuild();
      }
      else toast('NOTHING TO PAINT', 'PAINT repaints a block that is already there.', 'warn');
    } else if (worldTool === 'pick') {
      const cell = world.blocks.get(worldKey(x, y, z));
      if (cell) {
        worldForm = cell.form; worldMat = cell.mat; worldOri = cell.ori || 0;
        worldTexBrush = cell.tex || '';
        paintWorldPanel();
        toast('PICKED', `${cell.form} / ${cell.mat} / ori ${cell.ori || 0}`
          + (cell.tex ? ` / tex ${cell.tex}` : ''), 'ok');
      }
    }
  }

  /** FILL: press-drag-release over a layer, one undo for the rectangle. */
  function worldFillRect(a, b) {
    const y = a[1];
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
    const z0 = Math.min(a[2], b[2]), z1 = Math.max(a[2], b[2]);
    const entries = [];
    let n = 0;
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        if (!worldInBounds(x, y, z)) continue;
        const key = worldKey(x, y, z);
        entries.push([key, world.blocks.get(key) || null]);
        const c = { form: worldForm, mat: worldMat, ori: worldOri };
        if (worldTexBrush) c.tex = worldTexBrush;
        world.blocks.set(key, c);
        n++;
      }
    }
    if (n) {
      worldUndoStack.push({ kind: 'bulk', entries });
      if (worldUndoStack.length > 200) worldUndoStack.shift();
      worldDirty = true;
      worldQueueRebuild();
    }
    return n;
  }

  function worldEraseRect(a, b) {
    const y = a[1];
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
    const z0 = Math.min(a[2], b[2]), z1 = Math.max(a[2], b[2]);
    const entries = [];
    let n = 0;
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const key = worldKey(x, y, z);
        if (world.blocks.has(key)) {
          entries.push([key, world.blocks.get(key)]);
          world.blocks.delete(key);
          n++;
        }
      }
    }
    if (n) {
      worldUndoStack.push({ kind: 'bulk', entries });
      worldDirty = true;
      worldQueueRebuild();
    }
    return n;
  }

  /* ------------------------------------------------------------------ *
   * Pointer wiring on the canvas.
   *
   * THE NAVIGATION CONTRACT (the old build failed it):
   *   moving the view must NEVER place a block. So:
   *   - a tool press that STAYS still (< 6 px) is a click: it applies the
   *     tool on RELEASE, once;
   *   - a tool press that DRAGS turns into an orbit mid-gesture - the
   *     placement never happens, the camera moves instead;
   *   - right/middle-drag orbits, shift+drag pans, right-CLICK erases;
   *   - tool 7 (NAV) orbits on left-drag and never touches blocks.
   * Drag feel is configurable: OBJECT (the studio stage's grab-the-build
   * feel - the default, so the world and the stage never disagree) or
   * GROUND (the terrain follows your hand), plus an INVERT flip, both
   * persisted in settings.
   * ------------------------------------------------------------------ */
  let worldNav = null;      // the live navigation gesture
  function worldOrbitFeel() {
    /* NOT INVERTED, by default: the world view turns with the SAME hand
     * as the studio stage below it (grab-the-build). The old default
     * ("ground follows the hand") turned the WORLD the opposite way to
     * the stage in the same session - one hand, two directions - which
     * read as inverted controls. GROUND is still one click away for
     * anyone who prefers it; it is just no longer the default, and the
     * one-time migration below un-inverts it for everyone who never
     * chose it deliberately. */
    const grab = (state.settings && state.settings.worldOrbitGrab) || 'object';
    const invert = !!(state.settings && state.settings.worldOrbitInvert);
    return { grab, invert, k: invert ? -1 : 1 };
  }
  function worldNavOrbit(dx, dy) {
    const feel = worldOrbitFeel();
    if (feel.grab === 'ground') {
      // The terrain follows the hand: drag right, the ground slides right.
      orb.az += dx * 0.006 * feel.k;
      orb.el += dy * 0.006 * feel.k;
    } else {
      // The studio stage feel: the view turns as if grabbing the build.
      orb.az -= dx * 0.006 * feel.k;
      orb.el -= dy * 0.006 * feel.k;
    }
    applyCamera();
  }
  function worldNavPan(dx, dy) {
    const k = orb.dist * 0.0022;
    const sinA = Math.sin(orb.az), cosA = Math.cos(orb.az);
    orb.target.x -= (dx * cosA - dy * Math.cos(orb.el) * sinA) * k;
    orb.target.z -= (-dx * sinA - dy * Math.cos(orb.el) * cosA) * k;
    orb.target.y += dy * Math.sin(orb.el) * k;
    applyCamera();
  }

  (function wireWorldPointer() {
    if (!renderer) return;
    const el = renderer.domElement;
    el.addEventListener('pointermove', ev => {
      if (!worldModeOn) return;
      if (worldNav) {
        const dx = ev.clientX - worldNav.x, dy = ev.clientY - worldNav.y;
        worldNav.moved += Math.abs(dx) + Math.abs(dy);
        worldNav.x = ev.clientX; worldNav.y = ev.clientY;
        if (worldNav.mode === 'click' && worldNav.moved > 6) {
          // The hand wants to move, not place: the click becomes an orbit
          // and the block that would have landed here never does.
          worldNav.mode = 'orbit';
          hideWorldGhost();
          worldTarget = null;
          el.style.cursor = 'grabbing';
        }
        if (worldNav.mode === 'orbit') worldNavOrbit(dx, dy);
        else if (worldNav.mode === 'pan' || worldNav.mode === 'right') worldNavPan(dx, dy);
        return;
      }
      if (worldAssetDrag) return;
      worldTarget = worldRaycast(ev);
      if (worldDragStart && worldTarget) updateFillPreview(worldDragStart, worldTarget);
      else updateWorldGhost();
    });
    el.addEventListener('pointerleave', () => { if (worldModeOn && !worldNav) { worldTarget = null; hideWorldGhost(); } });
    el.addEventListener('pointerdown', ev => {
      if (!worldModeOn) return;
      // The asset-drag handler (capture) claims presses on placed assets;
      // when it did, this handler stays out of the way.
      if (worldAssetDrag) return;
      // The stage's own orbit handler must not double-handle: in world
      // mode THIS file owns every gesture on the canvas.
      ev.stopPropagation();
      if (ev.button === 2 || ev.button === 1 || (ev.button === 0 && ev.shiftKey)) {
        // Right/middle/shift = move the view (pan, exactly like the stage
        // below). A right-click that stays still still erases - that is
        // checked at release. The old 'right' mode moved NOTHING on drag;
        // now the hand always wins.
        worldNav = { mode: ev.button === 2 ? 'right' : 'pan',
                     x: ev.clientX, y: ev.clientY, moved: 0 };
        el.setPointerCapture?.(ev.pointerId);
        el.style.cursor = 'grabbing';
        hideWorldGhost();
        return;
      }
      if (ev.button !== 0) return;
      if (!worldTarget) worldTarget = worldRaycast(ev);
      if (worldTool === 'nav' || !worldTarget) {
        // NAV tool, or a press on the sky: orbit, never place.
        worldNav = { mode: 'orbit', x: ev.clientX, y: ev.clientY, moved: 0 };
        el.setPointerCapture?.(ev.pointerId);
        el.style.cursor = 'grabbing';
        hideWorldGhost();
        return;
      }
      if (worldTool === 'fill' || worldTool === 'group'
          // (2026.12.23-7) THE ERASE DRAG IS REAL NOW. The tool's own
          // help line promised "Drag a rectangle with the tool held to
          // erase many at once" - but erase never armed the drag, so a
          // held press became an orbit and the promise was dead. The
          // rect path (worldEraseRect -> bulk undo entry) already
          // existed; erase just never reached it. Arming it makes the
          // promise true, and a still press still erases ONE block:
          // the release computes the rect a->a.
          || worldTool === 'erase') {
        worldDragStart = worldTool === 'erase' ? worldTarget.cell : worldTarget.placeAt;
        el.setPointerCapture(ev.pointerId);
        return;
      }
      // The click tools (place / erase / paint / pick) WAIT for the
      // release: a press that turns into a drag navigates instead of
      // stamping blocks along the way.
      worldNav = { mode: 'click', x: ev.clientX, y: ev.clientY, moved: 0 };
      el.setPointerCapture?.(ev.pointerId);
    });
    el.addEventListener('pointerup', ev => {
      if (!worldModeOn) return;
      if (worldAssetDrag) return;
      if (worldNav) {
        const nav = worldNav;
        worldNav = null;
        el.style.cursor = '';
        if (nav.mode === 'click' && nav.moved <= 6) {
          worldTarget = worldRaycast(ev);
          if (worldTarget) worldApplyTool(ev);   // one block, one click
        } else if (nav.mode === 'right' && nav.moved <= 6 && worldTarget) {
          // A right-click that did not move: erase under the cursor.
          const [x, y, z] = worldTarget.cell;
          if (worldEraseBlock(x, y, z)) worldQueueRebuild();
        }
        return;
      }
      if (!worldDragStart) return;
      const end = worldTarget || worldRaycast(ev);
      if (end) {
        const a = worldDragStart;
        if (worldTool === 'group') {
          const b = end.placeAt;
          worldMakeGroupFromDrag(a, b);
        } else {
          const b = worldTool === 'fill' ? end.placeAt : end.cell;
          const n = worldTool === 'fill' ? worldFillRect(a, b) : worldEraseRect(a, b);
          if (n) toast(worldTool === 'fill' ? 'FILLED' : 'ERASED', `${n} block(s)`, 'ok');
        }
      }
      worldDragStart = null;
      hideFillPreview();
    });
    window.addEventListener('pointercancel', () => {
      worldNav = null; worldDragStart = null; hideFillPreview();
      if (renderer) renderer.domElement.style.cursor = '';
    });
    el.addEventListener('contextmenu', ev => {
      if (!worldModeOn) return;
      ev.preventDefault();   // erase happens on release if the click stayed still
    });
    // The fill rectangle, drawn live while dragging.
    function updateFillPreview(a, t) {
      const b = (worldTool === 'fill' || worldTool === 'group') ? t.placeAt : t.cell;
      const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]) + 1;
      const z0 = Math.min(a[2], b[2]), z1 = Math.max(a[2], b[2]) + 1;
      if (!worldDragMesh) {
        worldDragMesh = new THREE.Mesh(
          new THREE.BoxGeometry(1, 0.08, 1),
          new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.45 }));
        worldRoot.add(worldDragMesh);
      }
      worldDragMesh.scale.set(Math.max(1, x1 - x0), 1, Math.max(1, z1 - z0));
      worldDragMesh.position.set((x0 + x1) / 2, a[1] + 0.5, (z0 + z1) / 2);
      worldDragMesh.visible = true;
    }
    function hideFillPreview() { if (worldDragMesh) worldDragMesh.visible = false; }
    window._worldHideFillPreview = hideFillPreview;
  })();

  /* Keys: R rotates, 1-7 pick tools, ctrl+Z undoes a block edit. */
  window.addEventListener('keydown', ev => {
    if (!worldModeOn) return;
    const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (typing) return;
    if (ev.key.toLowerCase() === 'r') {
      worldOri = (worldOri + 1) % (WORLD_FORM_ORIS[worldForm] || 4);
      paintWorldPanel();
    } else if (['1', '2', '3', '4', '5', '6', '7'].includes(ev.key)) {
      const tools = ['place', 'erase', 'paint', 'pick', 'fill', 'group', 'nav'];
      worldTool = tools[Number(ev.key) - 1];
      paintWorldPanel();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
      ev.stopPropagation();
      ev.preventDefault();
      worldUndo();
    }
  }, true);

  /* ------------------------------------------------------------------ *
   * Assets standing in the world: same payload machinery as scene mode,
   * but they live in the world document, so a save carries them.
   *
   * (2026.12.23-6) QUIET PLACEMENT. opts.quiet exists for the LOAD path:
   * standing a saved world back up fired one 'PLACED IN WORLD' toast
   * per model (plus one per failure), which buried the operator in
   * spam. When quiet, NO per-model toast is made and no per-model panel
   * repaint happens - the caller aggregates the outcome objects
   * ({ok, name, error}) and reports once. Manual single placements
   * (a library click, the picker) call this with no opts and keep
   * their per-model toasts, exactly as before.
   * ------------------------------------------------------------------ */
  async function worldAddAsset(pid, at, opts = {}) {
    const quiet = !!(opts && opts.quiet);
    const fail = (error, title, detail, tone, name) => {
      if (!quiet) toast(title, detail, tone);
      return { ok: false, error, name: name || title };
    };
    const p = state.projects[pid];
    if (!p) {
      // Quiet callers (the load loop) want to aggregate even this; the
      // manual paths never see it because the picker only lists real ids.
      return quiet ? { ok: false, error: 'NOT IN THE LIBRARY', name: pid } : undefined;
    }
    await ensureProjectLoaded(pid);
    const proj = state.projects[pid];
    const head = (proj.commits || []).find(c => c.id === proj.headCommitId)
      || (proj.commits || []).slice(-1)[0];
    if (!head) return fail('NO REVISION', 'NO REVISION', `${proj.name} has nothing to place yet.`, 'warn', proj.name);
    if (head.status !== 'PASS') return fail('DOES NOT COMPILE', 'DOES NOT COMPILE', `${proj.name}'s head revision failed - fix it first.`, 'warn', proj.name);
    let payload = null;
    try {
      payload = await apiCall(`/api/mesh/${encodeURIComponent(pid)}/${encodeURIComponent(head.id)}`);
    } catch (err) { return fail('MESH FAILED', 'MESH FAILED', err.message, 'err', proj.name); }
    if (!payload || !payload.ok || !payload.positions || !payload.positions.length) {
      return fail('NOT PLACEABLE', 'NOT PLACEABLE', `${proj.name} has no geometry to place.`, 'warn', proj.name);
    }
    const built = meshGroupFromPayload(payload, { wireframe: false, edges: false });
    const grp = new THREE.Group();
    grp.add(built.grp);
    // Custom sfx the asset carries join the world's sound bank, so a
    // world cue (or a fired clip event) can name them.
    if (payload.sfx && typeof window.__worldSfxDefs === 'object') {
      Object.assign(window.__worldSfxDefs, payload.sfx);
    }
    const n = worldPlacedMeshes.length;
    const pos = at || [Math.round(Math.cos(n * 0.9) * (10 + (n % 4) * 6)),
                       0, Math.round(Math.sin(n * 0.9) * (10 + (n % 4) * 6))];
    grp.position.set(pos[0], pos[1], pos[2]);
    const ringGeo = new THREE.RingGeometry(built.radius * 0.5 + 1, built.radius * 0.5 + 1.8, 40);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.0, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    grp.add(ring);
    worldAssetsGroup.add(grp);
    const data = { asset: pid, name: proj.name, at: [pos[0], pos[1], pos[2]], rotY: 0, scale: 1,
                   anim: '', animSpeed: 1 };
    worldPlacedMeshes.push({ pid, name: proj.name, grp, ring, radius: built.radius, data,
                             built, boneSubs: built.boneSubs || {}, clips: payload.animations || {},
                             animT: 0 });
    world.assets.push(data);
    worldDirty = true;
    if (!quiet) {
      paintWorldPanel();
      toast('PLACED IN WORLD', `${proj.name} — drag it on the ground to move it.`, 'ok');
    }
    return { ok: true, name: proj.name };
  }

  let worldAssetDrag = null;
  (function wireWorldAssetDrag() {
    if (!renderer) return;
    const el = renderer.domElement;
    el.addEventListener('pointerdown', ev => {
      if (!worldModeOn || ev.button !== 0 || worldTool !== 'place') return;
      // Only when the pick hits a placed ASSET (not a block): dragging the
      // asset beats placing a block on its head.
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, camera);
      if (!worldAssetsGroup || !worldAssetsGroup.children.length) return;
      const hits = rc.intersectObjects(worldAssetsGroup.children, true);
      if (!hits.length) return;
      let o = hits[0].object;
      while (o && o.parent !== worldAssetsGroup) o = o.parent;
      const idx = worldPlacedMeshes.findIndex(m => m.grp === o);
      if (idx < 0) return;
      worldAssetDrag = { idx, off: null };
      worldPlacedMeshes.forEach((m, i) => {
        m.ring.material.opacity = i === idx ? 0.85 : 0.0;
        m.ring.material.color.setHex(i === idx ? 0x38bdf8 : 0x64748b);
      });
      ev.stopPropagation();
      el.setPointerCapture(ev.pointerId);
    }, true);
    el.addEventListener('pointermove', ev => {
      if (!worldModeOn || !worldAssetDrag) return;
      const m = worldPlacedMeshes[worldAssetDrag.idx];
      if (!m) { worldAssetDrag = null; return; }
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const hit = new THREE.Vector3();
      if (rc.ray.intersectPlane(plane, hit)) {
        if (!worldAssetDrag.off) {
          worldAssetDrag.off = { x: hit.x - m.grp.position.x, z: hit.z - m.grp.position.z };
        }
        m.grp.position.x = Math.round(hit.x - worldAssetDrag.off.x);
        m.grp.position.z = Math.round(hit.z - worldAssetDrag.off.z);
        m.data.at = [m.grp.position.x, m.grp.position.y, m.grp.position.z];
        worldDirty = true;
        paintWorldPanel();
      }
    });
    const drop = () => { worldAssetDrag = null; };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
  })();

  function worldRemoveAsset(i) {
    const m = worldPlacedMeshes[i];
    if (!m) return;
    worldAssetsGroup.remove(m.grp);
    disposeStageObject(m.grp);
    worldPlacedMeshes.splice(i, 1);
    world.assets.splice(i, 1);
    worldDirty = true;
    paintWorldPanel();
  }

  /* ------------------------------------------------------------------ *
   * Save / load / new / the JSON doors.
   * ------------------------------------------------------------------ */
  function worldDocPayload() {
    const blocks = {};
    world.blocks.forEach((cell, key) => { blocks[key] = cell; });
    return { format: 'db.world.v1', name: world.name, size: world.size,
             sun: world.sun, lighting: world.lighting || {},
             materials: world.materials, tex: world.tex || {},
             blocks, assets: world.assets,
             groups: world.groups || {}, anims: world.anims || {} };
  }

  async function worldSave() {
    try {
      const r = await apiCall('/api/world', { method: 'POST',
        body: JSON.stringify({ action: 'save', id: world.id || '', name: world.name,
                               world: worldDocPayload() }) });
      world.id = r.id;
      worldDirty = false;
      // (2026.12.23-6) audit #8: a save changed the saved list (its row's
      // block/asset counts) - the list refetch may not be skipped.
      _worldListDirty = true;
      toast('WORLD SAVED', `${world.name} · ${world.blocks.size} block(s), ${world.assets.length} asset(s)`, 'ok');
      paintWorldPanel();
    } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
  }

  async function worldLoad(idOrName) {
    try {
      const r = await apiCall('/api/world', { method: 'POST',
        body: JSON.stringify({ action: 'load', id: idOrName, name: idOrName }) });
      const w = r.world;
      world = blankWorld(w.name, w.size);
      world.id = r.id;
      world.sun = w.sun || world.sun;
      // The lighting rig (zones + named modes) rides the saved document;
      // without this a loaded world came back with no local lights.
      world.lighting = w.lighting || { zones: [], scenarios: {}, active: '' };
      world.materials = w.materials || world.materials;
      world.assets = (w.assets || []).slice();
      world.tex = w.tex || {};
      world.groups = w.groups || {};
      world.anims = w.anims || {};
      world.blocks = new Map(Object.entries(w.blocks || {}));
      while (worldPlacedMeshes.length) worldRemoveAsset(0);
      buildGrid(world.size[0]);
      worldRebuildBlocks();
      applyWorldSun();
      frameWorld();
      // (2026.12.23-6) Stand the assets back up (head revisions, live
      // geometry), each playing the clip it was placed with - QUIETLY:
      // one 'PLACED' toast per model was pure spam on a 20-asset world.
      // The busy bar carries the count instead ("7 / 20 · the model's
      // name"), the panel repaints once every ~5 models + at the end so
      // it follows the load without flickering, and ONE summary toast
      // lands when the loop is done - failures included, at most 3 named
      // plus "+n more".
      const toPlace = world.assets.slice();
      const total = toPlace.length;
      const failures = [];
      let placedCount = 0;
      await withBusy('LOADING WORLD', async () => {
        let i = 0;
        for (const a of toPlace) {
          i++;
          const nm = ((state.projects[a.asset] || {}).name) || a.name || a.asset;
          busyProgress(i, total, nm);
          if (i % 5 === 0) paintWorldPanel();      // follow the load, debounced by hand
          if (!state.projects[a.asset]) {
            failures.push({ name: nm, error: 'NOT IN THE LIBRARY' });
            continue;
          }
          const n0 = worldPlacedMeshes.length;
          const out = await worldAddAsset(a.asset, a.at, { quiet: true });
          if (out && out.ok) {
            placedCount++;
            const m = worldPlacedMeshes[n0];
            if (m) {
              m.data.rotY = a.rotY || 0;
              m.data.scale = a.scale || 1;
              m.data.anim = a.anim || '';
              m.data.animSpeed = a.animSpeed || 1;
              m.grp.rotation.y = (a.rotY || 0) * Math.PI / 180;
              m.grp.scale.setScalar(a.scale || 1);
            }
          } else if (out) {
            failures.push({ name: out.name || nm, error: out.error });
          }
        }
      });
      worldDirty = false;
      paintWorldPanel();          // the final paint, after the loop
      if (failures.length) {
        const shown = failures.slice(0, 3).map(f => `${f.name} — ${f.error}`).join(' · ');
        const more = failures.length > 3 ? ` · +${failures.length - 3} more` : '';
        toast(`WORLD LOADED — ${placedCount} placed, ${failures.length} failed`,
          `${world.name} · ${world.blocks.size} block(s) — ${shown}${more}`, 'warn');
      } else {
        toast(`WORLD LOADED — ${placedCount} model${placedCount === 1 ? '' : 's'} placed`,
          `${world.name} · ${world.blocks.size} block(s)`, 'ok');
      }
    } catch (err) { toast('LOAD FAILED', err.message, 'err'); }
  }

  async function worldNew() {
    const name = await askText({ title: 'NEW WORLD', label: 'world name',
      help: 'A fresh canvas. 1 block = 1 metre.', value: 'my world' });
    if (!name || !name.trim()) return;
    const size = await askText({ title: 'CANVAS SIZE', label: 'x, y, z',
      help: `Default ${WORLD_DEFAULT_SIZE.join(' x ')}, up to ${WORLD_MAX.join(' x ')}. The canvas is free; only placed blocks cost memory.`,
      value: `${world.size[0]}, ${world.size[1]}, ${world.size[2]}` });
    if (size === null) return;
    const parts = String(size).split(',').map(v => parseInt(v, 10));
    const sz = parts.length === 3 && parts.every(v => v >= 8)
      ? [Math.min(WORLD_MAX[0], parts[0]), Math.min(WORLD_MAX[1], parts[1]),
         Math.min(WORLD_MAX[2], parts[2])] : world.size;
    world = blankWorld(name.trim(), sz);
    world.id = '';
    worldUndoStack.length = 0;
    while (worldPlacedMeshes.length) worldRemoveAsset(0);
    buildGrid(sz[0]);
    worldRebuildBlocks();
    frameWorld();
    paintWorldPanel();
    toast('NEW WORLD', `${sz.join(' x ')} — fill a ground first (tool 5, drag a rectangle).`, 'ok');
  }

  /** The COMPILED PREVIEW CARD (2026.12.4-8/-9): what a pasted world
   *  document would really do - exact blocks added/removed/net, distinct
   *  varieties with per-type counts, placed assets, the affected bounding
   *  box - straight from the server's compileReport, the same numbers the
   *  apply will produce. When the batch exceeds the caution lines (10,000
   *  blocks / 250 assets), the card carries the warning banner and the
   *  explicit confirmation checkbox, and APPLY stays locked until it is
   *  ticked - a runaway AI loop cannot silently stall the viewport. */
  function worldCompileCardHTML(cr, confirmNeeded, confirmed) {
    if (!cr) return '';
    const warn = (cr.warnings || []);
    const overBlocks = (cr.blocksAdded || 0) > 10000;
    const overAssets = (cr.assetsPlaced || 0) > (cr.assetCap || 250);
    const rows = (cr.blockBreakdown || []).slice(0, 14);
    const maxN = Math.max(1, ...rows.map(r => r.count || 0));
    const bnd = cr.bounds;
    return `<div class="wcompile-card">
      <div class="flex items-center gap-1.5">
        <span class="material-symbols-outlined text-[12px] text-sky-300">analytics</span>
        <span class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">Compiled preview</span>
        <span class="font-mono text-[9px] text-zinc-500">${cr.rawOps || 0} written ${cr.expandedOps > cr.rawOps ? '→ ' + cr.expandedOps + ' expanded' : ''}</span>
      </div>
      <div class="wcompile-rows">
        <span class="wcompile-stat"><b>${(cr.blocksAdded || 0).toLocaleString()}</b> blocks added</span>
        <span class="wcompile-stat down"><b>${(cr.blocksRemoved || 0).toLocaleString()}</b> removed</span>
        <span class="wcompile-stat ${ (cr.netBlockDelta || 0) < 0 ? 'down' : 'up' }"><b>${(cr.netBlockDelta || 0) > 0 ? '+' : ''}${(cr.netBlockDelta || 0).toLocaleString()}</b> net</span>
        <span class="wcompile-stat"><b>${cr.uniqueBlockTypes || 0}</b> varieties</span>
        <span class="wcompile-stat"><b>${cr.assetsPlaced || 0}</b> assets placed</span>
        ${bnd ? `<span class="wcompile-stat"><b>${bnd.size ? bnd.size[0] + '×' + bnd.size[1] + '×' + bnd.size[2] : '—'}</b> bounds</span>` : ''}
      </div>
      ${rows.length ? `<div class="wcompile-breakdown">${rows.map(r => `
        <div class="wcompile-brow"><span class="n">${(r.count || 0).toLocaleString()}</span>
          <span class="f">${escapeHtml(r.form || '?')}</span>
          <span>${escapeHtml(r.block || '?')}</span>
          <span class="bar" style="width:${Math.max(4, Math.round((r.count || 0) / maxN * 120))}px"></span></div>`).join('')}
        ${(cr.blockBreakdown || []).length > 14 ? `<div class="wcompile-brow" style="color:#71717a">… ${(cr.blockBreakdown || []).length - 14} more variety(ies)</div>` : ''}
      </div>` : ''}
      ${(cr.undeclaredMaterials || []).length ? `
      <div class="wcompile-warn"><b>NOT FROM YOUR JSON:</b> ${(cr.undeclaredMaterials).map(m =>
        `${escapeHtml(m.mat)} ×${(m.count || 0).toLocaleString()} (renders default ${escapeHtml(m.color || '#8A8F98')})`).join(', ')} —
        these material(s) were never declared, so the studio cannot know their colours. Declare them in the document's "materials" (or pass "color" on the op) and re-paste, or these blocks will not look like your JSON meant them to.</div>` : ''}
      ${warn.map(w => `<div class="wcompile-warn">⚠ ${escapeHtml(w)}</div>`).join('')}
      ${confirmNeeded ? `
      <div class="wcompile-warn">
        <b>THIS BATCH IS BIG.</b> ${overBlocks ? `${(cr.blocksAdded || 0).toLocaleString()} blocks would be written (over the 10,000 caution line) — meshing a batch this big can stall the viewport for a moment. ` : ''}${overAssets ? `${cr.assetsPlaced} asset placements exceed the ${cr.assetCap || 250}-asset budget. ` : ''}Confirm deliberately.
      </div>
      <label class="wcompile-confirm"><input type="checkbox" id="wcompile-ok" ${confirmed ? 'checked' : ''}/>
        I know — place exactly this batch</label>` : ''}
    </div>`;
  }

  /** PASTE OPS: the AI's door. Preview, then apply - never blind.
   *  The box is a WIDE MULTILINE paste area - a world-ops reply is
   *  hundreds of lines, and it used to arrive in a one-line input with
   *  a RENAME button on it. A live PREVIEW parses the JSON as it is
   *  pasted (a debounced COMPILED dry-run under 50 KB), so "NOT JSON"
   *  happens while typing and the real block impact is on screen before
   *  OK is ever pressed. */
  let worldPasteAutoTimer = null;
  let worldPasteAutoSeq = 0;

  async function worldPasteOps() {
    const txt = await askText({
      title: 'PASTE WORLD JSON',
      label: 'a db.world.ops.v1 document',
      help: 'The world prompt teaches the shape. PREVIEW first, then APPLY. Ctrl+Enter to preview.',
      icon: 'data_object',
      multiline: true, lang: 'json', wide: true,
      confirmLabel: 'PREVIEW THE OPS',
      placeholder: '{\n  "format": "db.world.ops.v1",\n  "world": "riverside camp",\n  "ops": [\n    {"op": "place", "at": [10,1,10], "block": {"form": "cube", "mat": "planks"}}\n  ]\n}',
      previewLabel: 'WHAT THE STUDIO READS',
      previewHint: '<span class="text-zinc-500">Paste the ops. The JSON is parsed as you type; small payloads also get a live compiled dry-run.</span>',
      onInput: (val) => {
        const m = val.match(/\{[\s\S]*\}/);
        if (!m) { setWorldPastePreview(val.trim() ? '<span class="text-amber-300">no JSON object yet…</span>' : ''); return; }
        let doc = null;
        try { doc = JSON.parse(m[0]); } catch (err) {
          setWorldPastePreview(`<span class="text-amber-300">still parsing… ${escapeHtml(String(err.message).slice(0, 60))}</span>`);
          return;
        }
        const ops = Array.isArray(doc.ops) ? doc.ops : [];
        const count = {};
        ops.forEach(o => { const k = String((o && o.op) || '?'); count[k] = (count[k] || 0) + 1; });
        const light = ops.filter(o => String(o && o.op || '').startsWith('light.'));
        setWorldPastePreview(
          `<span class="text-emerald-300">${ops.length} op(s)</span>`
          + (Object.keys(count).length ? ` · ${Object.entries(count).slice(0, 10).map(([k, v]) => `${k}×${v}`).join(', ')}` : '')
          + (light.length ? ` · <span class="text-sky-300">${light.length} lighting op(s)</span>` : '')
          + (m[0].length < 50000
            ? ` <span class="text-zinc-600">· compiled check running…</span>`
            : ` <span class="text-zinc-600">· over 50 KB — the compiled check runs on PREVIEW</span>`));
        // The auto dry-run: payloads under 50 KB get the REAL compiled
        // numbers while typing - debounced, sequenced, cancellable.
        clearTimeout(worldPasteAutoTimer);
        if (m[0].length >= 50000) return;
        const seq = ++worldPasteAutoSeq;
        worldPasteAutoTimer = setTimeout(async () => {
          try {
            const prev = await apiCall('/api/world/apply', {
              method: 'POST', body: JSON.stringify({ ...doc, apply: false }) }, true);
            if (seq !== worldPasteAutoSeq) return;
            setWorldPastePreview(worldCompileCardHTML(prev.compileReport, false, false), 'THE COMPILED PREVIEW');
          } catch (err) {
            if (seq !== worldPasteAutoSeq) return;
            setWorldPastePreview(`<span class="text-red-300">${escapeHtml(String(err.message || err).slice(0, 220))}</span>`, 'THE COMPILED PREVIEW');
          }
        }, 900);
      },
      actions: [
        { label: 'PASTE FROM CLIPBOARD', icon: 'content_paste',
          title: 'Read the clipboard straight into the box',
          run: async () => {
            try {
              const t = await navigator.clipboard.readText();
              const area = document.getElementById('ask-area');
              if (area) { area.value = t; area.dispatchEvent(new Event('input', { bubbles: true })); }
            } catch { toast('CLIPBOARD BLOCKED', 'Paste with Ctrl+V instead.', 'warn'); }
          } },
      ],
    });
    if (!txt || !txt.trim()) return;
    let doc = null;
    try {
      const m = txt.match(/\{[\s\S]*\}/);
      doc = JSON.parse(m ? m[0] : txt);
    } catch (err) { toast('NOT JSON', err.message, 'err'); return; }
    let prev = null;
    try {
      prev = await withBusy('CHECKING THE OPS…', () => apiCall('/api/world/apply', {
        method: 'POST', body: JSON.stringify({ ...doc, apply: false }) }));
    } catch (err) { toast('OPS REJECTED', String(err.message || err), 'err'); return; }
    const cr = prev.compileReport || {};
    const needsConfirm = (cr.blocksAdded || 0) > 10000
      || (cr.assetsPlaced || 0) > (cr.assetCap || 250);
    // The compiled preview card IS the confirmation: exact numbers, the
    // warning banner, and - over the caution lines - a checkbox that
    // unlocks APPLY. Nothing big runs on one accidental click.
    const go = await askConfirm({
      title: needsConfirm ? 'APPLY THIS BIG BATCH?' : 'APPLY THE WORLD OPS?',
      icon: 'data_object',
      bodyHtml: `<div class="font-mono text-[10px] text-zinc-400 leading-snug mb-1.5">
          ${prev.changes || 0} change(s) on <b class="text-zinc-200">${escapeHtml(prev.name)}</b></div>`
        + (prev.report || []).slice(0, 4).map(r =>
          `<div class="font-mono text-[9.5px] text-zinc-500 mb-0.5">${escapeHtml(r)}</div>`).join('')
        + worldCompileCardHTML(cr, needsConfirm, false),
      confirmLabel: needsConfirm ? 'APPLY — LOCKED UNTIL CONFIRMED' : 'APPLY',
      gate: needsConfirm ? '#wcompile-ok' : null,
    });
    if (!go) return;
    try {
      const r = await withBusy('APPLYING…', () => apiCall('/api/world/apply', {
        method: 'POST', body: JSON.stringify({ ...doc, apply: true }) }));
      await worldLoad(r.name);
      const rc = r.compileReport || {};
      toast('WORLD OPS APPLIED',
        `${r.changes} change(s)`
        + (rc.blocksAdded ? ` · ${rc.blocksAdded.toLocaleString()} block(s) written` : '')
        + (rc.assetsPlaced ? ` · ${rc.assetsPlaced} asset(s)` : ''), 'ok');
      // The transient layer: sound cues, particles, projectiles, camera
      // shake - played once, never saved. A moment is not a block.
      worldPlayEvents(r.events || []);
    } catch (err) { toast('OPS REJECTED', String(err.message || err), 'err'); }
  }

  function setWorldPastePreview(html, label) {
    const host = document.getElementById('ask-preview');
    const wrap = document.getElementById('ask-preview-wrap');
    if (!host || !wrap) return;
    host.innerHTML = html || '';
    if (label) {
      const cap = document.getElementById('ask-preview-label');
      if (cap) cap.textContent = label;
    }
    wrap.classList.toggle('hidden', !html);
  }

  async function worldCopyJson() {
    try {
      const txt = JSON.stringify(worldDocPayload(), null, 2);
      await copyTextRobust(txt);
      toast('WORLD JSON COPIED', `${txt.length.toLocaleString()} chars — paste it to your AI to edit and send back ops.`, 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  /** THE AI'S TEXTURE DOOR: one dialog, both directions. The prompt that
   *  lists this world's materials + the library's textures is a copy
   *  button; the reply pastes into the same box, binds are previewed in
   *  the dialog's own preview row, and APPLY sets them on the world. */
  async function worldTexAiRound() {
    if (!world) return;
    const applyBind = async txt => {
      if (!txt || !txt.trim()) return 'nothing pasted';
      let doc = null;
      try {
        const m = txt.match(/\{[\s\S]*\}/);
        doc = JSON.parse(m ? m[0] : txt);
      } catch (err) { return 'not json: ' + err.message; }
      const bind = doc.bind || {};
      if (typeof bind !== 'object') return 'no "bind" object in that json';
      const known = new Set((state.textureList || []).map(t => t.name));
      const entries = Object.entries(bind);
      const bad = entries.filter(([, t]) => t && !known.has(t));
      world.tex = world.tex || {};
      entries.forEach(([m, t]) => {
        if (!t) delete world.tex[m];
        else if (known.has(t)) world.tex[m] = t;
      });
      worldDirty = true;
      worldQueueRebuild();
      return `ok: ${entries.filter(([, t]) => t).length} bind(s), ${bad.length} unknown name(s) left flat`;
    };
    const reply = await askText({
      title: 'WORLD TEXTURES — COPY PROMPT, PASTE THE BINDS',
      label: 'paste the db.world.tex.v1 reply here',
      help: 'COPY THE PROMPT sends it to your clipboard. Paste the AI\'s JSON answer here instead, and the binds land on this world.',
      multiline: true, confirmLabel: 'APPLY THE BINDS', placeholder: '{ "format": "db.world.tex.v1", "bind": { "grass": "moss_lawn" } }',
      actions: [
        { label: 'COPY THE PROMPT', icon: 'content_copy',
          title: 'Lists this world\'s materials and every texture in the library',
          run: async () => {
            const r = await apiCall('/api/world/texprompt', { method: 'POST',
              body: JSON.stringify({ world: worldDocPayload() }) });
            await copyTextRobust(r.prompt || '');
            toast('TEXTURE PROMPT COPIED', 'Paste it to your AI; paste the answer back here.', 'ok');
          } },
      ],
    });
    if (reply === null) return;
    const res = await applyBind(reply);
    if (res.startsWith('ok:')) toast('WORLD TEXTURES SET', res.slice(4), 'ok');
    else if (res !== 'nothing pasted') toast('BIND FAILED', res, 'err');
  }

  /** The prompt's view of the world. Two sizes, the operator's call:
   *  COMPACT (the default) - material counts only, the AI answers
   *    against the summary; cheap on any world.
   *  COMPLETE - the actual block map rides the prompt, layer by layer,
   *  run-length encoded (the server builds the text and caps it), so the
   *  AI EXTENDS the real place instead of inventing a parallel one. A
   *  big world makes a big prompt - the split-files copy (settings)
   *  keeps the paste sane when it does. */
  function worldViewMode() {
    return state.settings.worldViewMode === 'complete' ? 'complete' : 'compact';
  }

  function worldPromptDoc() {
    const doc = worldDocPayload();
    const counts = {};
    world.blocks.forEach(cell => {
      counts[cell.mat || 'stone'] = (counts[cell.mat || 'stone'] || 0) + 1;
    });
    doc.materialCounts = counts;
    if (worldViewMode() === 'complete' && world.blocks.size) {
      // The map itself rides the doc; the server turns it into the
      // layer-by-layer view and caps it. materialCounts stays too, so
      // the summary line reads the same in both modes.
      doc.view = 'complete';
    } else {
      doc.blocks = {};
    }
    return doc;
  }

  async function worldCopyPrompt() {
    try {
      // The prompt rides the CURRENT world: its canvas, materials, sun,
      // what stands where, what moves. An AI asked to extend a place it
      // cannot see invents a parallel one. The asset list size is the
      // operator's: STAGED (catalog + one name page, the AI asks for the
      // folder pages it needs) or FULL (every name, up to the cap). So is
      // the view: COMPACT (counts) or COMPLETE (the actual map).
      const mode = worldAssetMode();
      const view = worldViewMode();
      const r = await apiCall('/api/world/prompt', {
        method: 'POST', body: JSON.stringify({
          world: worldPromptDoc(),
          assetMode: mode,
          nameLimit: 60,
        }) });
      const prompt = r.prompt || '';
      await copyBigTextForAi('world-prompt', prompt, {
        what: 'the world prompt',
        note: view === 'complete'
          ? 'The COMPLETE view - the map itself, layer by layer.'
          : 'The compact view - material counts only.',
      });
      toast('WORLD PROMPT COPIED', (view === 'complete'
        ? 'The COMPLETE view rides it - the map itself, layer by layer.'
        : 'Counts only - flip WORLD VIEW to COMPLETE to send the map itself.')
        + (mode === 'staged' ? ' The AI asks for a folder\'s names; answer with COPY ONE FOLDER\'S ASSET NAMES.' : ''), 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  /* WHAT'S IN THE PROMPT - the manifest door. Every section of the world
   * prompt with its real size, measured at the CURRENT library, so the
   * operator knows what their AI will (and will not) see BEFORE copying -
   * and can flip the asset list size knowing what it costs. */
  async function worldPromptManifest() {
    let m;
    try {
      m = await withBusy('MEASURING THE PROMPT…', () => apiCall('/api/world/prompt', {
        method: 'POST', body: JSON.stringify({
          world: worldPromptDoc(), assetMode: worldAssetMode(), nameLimit: 60,
          manifest: true }) }));
    } catch (err) { toast('COULD NOT MEASURE', err.message, 'err'); return; }
    const rows = (m.sections || []).map(s => `
      <div class="flex items-start gap-2 px-3 py-2 rounded-xl bg-black/25 border border-white/[0.06]">
        <span class="material-symbols-outlined text-[13px] text-sky-300 shrink-0 mt-0.5">segment</span>
        <div class="min-w-0 flex-1 flex flex-col gap-0.5">
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[10px] font-bold text-zinc-100">${escapeHtml(s.label)}</span>
            <span class="picker-count-pill">${(s.chars || 0).toLocaleString()} ch</span>
          </div>
          <div class="font-mono text-[9px] text-zinc-500 leading-snug">${escapeHtml(s.what)}</div>
        </div>
      </div>`).join('');
    const mode = worldAssetMode() === 'staged' ? 'STAGED (catalog + one name page)' : 'FULL (every name, up to the cap)';
    const view = worldViewMode() === 'complete'
      ? 'COMPLETE (the actual block map, layer by layer)' : 'COMPACT (material counts only - no map)';
    askInfo({
      title: `WHAT'S IN THE WORLD PROMPT — ${(m.length || 0).toLocaleString()} chars`,
      body: `<div class="flex flex-col gap-1.5">${rows}
        <div class="font-mono text-[9px] text-zinc-500 leading-snug mt-1 px-1">The asset list is ${escapeHtml(mode)} - flip it under ASSET LIST in the panel. The view is ${escapeHtml(view)} - flip it under WORLD VIEW. Every section is always in: a smaller prompt is a different question to ask, not a hidden part of the contract.</div></div>`,
      ok: 'CLOSE',
    });
  }

  /** The asset-list mode of the world prompt, remembered like the rest
   *  of the studio's settings. */
  function worldAssetMode() {
    return (state.settings.worldAssetMode === 'full') ? 'full' : 'staged';
  }

  /* STAGE 2'S DOOR: the AI asked for "the names in <folder>/" - this
   * dialog answers it. Pick the folder (chips, the open one marked), the
   * page of real names is built from the library, one COPY puts it on the
   * clipboard, paginated so a huge folder still answers in one paste. */
  async function worldFolderPages() {
    const paths = folderPaths();
    const PLACEABLE = t => t !== 'texture';
    const rowsOf = path => Object.values(state.projects)
      .filter(p => {
        const f = (p.folder || '').replace(/^\/+|\/+$/g, '');
        return PLACEABLE(resolvedTrack(p)) && (f === path || f.startsWith(path + '/'));
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const total = Object.values(state.projects).filter(p => PLACEABLE(resolvedTrack(p))).length;
    if (!total) { toast('NO ASSETS', 'Nothing placeable in the library yet.', 'warn'); return; }
    const PAGE = 150;
    const buildPage = (path, offset) => {
      const rows = rowsOf(path);
      const slice = rows.slice(offset, offset + PAGE);
      const L = [
        `ASSET NAMES — ${path ? path + '/' : 'unfiled'} (page ${Math.floor(offset / PAGE) + 1} of ${Math.max(1, Math.ceil(rows.length / PAGE))})`,
        `${rows.length} placeable asset(s) in this folder, ${total} in the library.`,
        '',
      ];
      for (let i = 0; i < slice.length; i += 4) {
        L.push('  ' + slice.slice(i, i + 4)
          .map(p => `${p.name} [${resolvedTrack(p)}]`).join(', '));
      }
      if (rows.length > offset + PAGE) {
        L.push('', `... ${rows.length - offset - PAGE} more in this folder - ask for "${path || 'unfiled'} page ${Math.floor(offset / PAGE) + 2}".`);
      }
      L.push('', 'Place with {"op":"asset","name":"<one of these>","at":[x,y,z]}.');
      return L.join('\n');
    };
    const reply = await askText({
      title: 'FOLDER NAME PAGES — ANSWER STAGE 2',
      label: 'pick the folder the AI asked for, then COPY THE PAGE',
      help: 'The chips are every folder in the tree. The page carries real names, 150 per paste, with how many are left.',
      multiline: true, confirmLabel: 'COPY THE PAGE', placeholder: 'pick a folder above, the page shows here',
      value: buildPage('', 0),
      scopeLabel: 'FOLDER',
      scopeChoices: [
        { id: '', label: '(unfiled)' },
        ...paths.map(p => ({ id: p, label: p + '/', title: rowsOf(p).length + ' placeable' })),
      ],
      onScopeChange: f => {
        const ta = document.getElementById('ask-area');
        if (ta) ta.value = buildPage(f, 0);
      },
      actions: [],
    });
    if (reply === null) return;
    try {
      await copyTextRobust(reply);
      toast('NAME PAGE COPIED', 'Paste it into the AI\'s chat - its stage 2 is answered.', 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  function paintWorldAssetMode() {
    const panel = document.getElementById('world-panel');
    if (!panel) return;
    const mode = worldAssetMode();
    panel.querySelectorAll('[data-world-assetmode]').forEach(b => {
      const on = b.dataset.worldAssetmode === mode;
      b.classList.toggle('bg-white', on);
      b.classList.toggle('text-zinc-950', on);
      b.classList.toggle('border-white', on);
      b.classList.toggle('bg-white/[0.05]', !on);
      b.classList.toggle('text-zinc-300', !on);
      b.classList.toggle('border-white/[0.1]', !on);
    });
  }

  /* The view toggle paints the same way, and says what the COMPLETE view
   * would carry - the block count is the cost the operator is choosing. */
  function paintWorldViewMode() {
    const panel = document.getElementById('world-panel');
    if (!panel) return;
    const mode = worldViewMode();
    panel.querySelectorAll('[data-world-viewmode]').forEach(b => {
      const on = b.dataset.worldViewmode === mode;
      b.classList.toggle('bg-white', on);
      b.classList.toggle('text-zinc-950', on);
      b.classList.toggle('border-white', on);
      b.classList.toggle('bg-white/[0.05]', !on);
      b.classList.toggle('text-zinc-300', !on);
      b.classList.toggle('border-white/[0.1]', !on);
    });
    const cnt = panel.querySelector('#world-view-count');
    if (cnt) {
      const n = (world && world.blocks) ? world.blocks.size : 0;
      cnt.textContent = mode === 'complete'
        ? (n ? `${n.toLocaleString()} block(s) ride it` : 'nothing placed yet')
        : '';
    }
  }

  /* ------------------------------------------------------------------ *
   * THE CANVAS BORDER. 'Always out of bounds' was because the bounds were
   * invisible: nothing on screen said where the wall was until a placement
   * bounced off it. The border is a glass volume the size of the canvas -
   * bright edges, a faint shell, corner posts - rebuilt whenever the size
   * changes, and never raycast (the ground plane still catches the clicks).
   * ------------------------------------------------------------------ */
  function buildWorldBounds() {
    if (worldBounds) {
      worldRoot.remove(worldBounds);
      worldBounds.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && o.material.dispose) o.material.dispose();
      });
      worldBounds = null;
    }
    if (!world) return;
    const sx = world.size[0], sy = world.size[1], sz = world.size[2];
    worldBounds = new THREE.Group();
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(sx, sy, sz)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.5 }));
    // The glass outskirts: a faint shell seen from inside, so the volume
    // reads as a place with walls rather than a wireframe floating in the
    // void. depthWrite off keeps it from eating the blocks behind it.
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(sx, sy, sz),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.045,
                                    side: THREE.BackSide, depthWrite: false }));
    // Corner posts: the four verticals, thicker and brighter, so the
    // silhouette survives at a glance from any angle. Each post is pulled
    // INSIDE the volume so its outer faces sit flush with the box walls -
    // a post centred on the corner coordinate straddles it, and the
    // vertical edges read displaced from the actual box.
    const PW = 0.35;
    const postGeo = new THREE.BoxGeometry(PW, sy, PW);
    const postMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.65 });
    [[0, 0], [0, sz], [sx, 0], [sx, sz]].forEach(([px, pz]) => {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(
        px === 0 ? PW / 2 : sx - PW / 2,
        sy / 2,
        pz === 0 ? PW / 2 : sz - PW / 2);
      worldBounds.add(post);
    });
    worldBounds.add(shell);
    worldBounds.add(edges);
    worldBounds.position.set(sx / 2, sy / 2, sz / 2);
    worldBounds.userData.isWorldBounds = true;
    worldRoot.add(worldBounds);
  }

  /** Resize the canvas: blocks outside the new volume drop (counted, so
   *  nothing vanishes silently), the border and grid follow, the camera
   *  re-frames. The only way a shrink loses work is by saying so first. */
  function worldResize(nx, ny, nz) {
    const sz = [
      Math.max(8, Math.min(WORLD_MAX[0], Math.round(nx))),
      Math.max(8, Math.min(WORLD_MAX[1], Math.round(ny))),
      Math.max(8, Math.min(WORLD_MAX[2], Math.round(nz)))];
    if (sz[0] === world.size[0] && sz[1] === world.size[1] && sz[2] === world.size[2]) return;
    let dropped = 0;
    const doomed = [];
    world.blocks.forEach((cell, key) => {
      const [x, y, z] = key.split(',').map(Number);
      if (x >= sz[0] || y >= sz[1] || z >= sz[2]) doomed.push(key);
    });
    doomed.forEach(k => { world.blocks.delete(k); dropped++; });
    // Groups clamp into the new volume (a box outside the canvas is a
    // group that can never hold a block).
    const [osx, osy, osz] = world.size;
    world.groups = world.groups || {};
    Object.entries(world.groups).forEach(([name, g]) => {
      const b = g.box;
      g.box = [Math.min(b[0], sz[0] - 1), Math.min(b[1], sz[1] - 1), Math.min(b[2], sz[2] - 1),
               Math.min(b[3], sz[0] - 1), Math.min(b[4], sz[1] - 1), Math.min(b[5], sz[2] - 1)];
      if (g.box[3] < g.box[0] || g.box[4] < g.box[1] || g.box[5] < g.box[2]) delete world.groups[name];
    });
    world.size = sz;
    worldDirty = true;
    buildGrid(sz[0]);
    buildWorldBounds();
    worldRebuildBlocks();
    frameWorld();
    toast('CANVAS RESIZED',
      `${sz.join(' x ')}${dropped ? ` — ${dropped} block(s) outside were removed` : ''}`,
      dropped ? 'warn' : 'ok');
  }

  /* ------------------------------------------------------------------ *
   * BLOCK GROUPS: the animatable regions. Tool 6 drags a footprint on a
   * layer; the group grows upward to cover everything standing on that
   * footprint (drag over a tree, get the whole tree), then asks its name.
   * ------------------------------------------------------------------ */
  async function worldMakeGroupFromDrag(a, b) {
    const y = a[1];
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
    const z0 = Math.min(a[2], b[2]), z1 = Math.max(a[2], b[2]);
    if (x1 < x0 || z1 < z0) return;
    // The top of whatever stands on the footprint: the group wants the
    // whole object, not the one layer the drag crossed.
    let top = y;
    world.blocks.forEach((cell, key) => {
      const [bx, by, bz] = key.split(',').map(Number);
      if (bx >= x0 && bx <= x1 && bz >= z0 && bz <= z1 && by >= y) top = Math.max(top, by);
    });
    const defName = `group${Object.keys(world.groups || {}).length + 1}`;
    const name = await askText({ title: 'NAME THIS GROUP', label: 'group name',
      help: `A box ${x1 - x0 + 1} x ${top - y + 1} x ${z1 - z0 + 1}. Groups are what animates: wind, bob, spin, pulse, explode.`,
      value: defName });
    if (!name || !name.trim()) return;
    const nm = name.trim().toLowerCase().replace(/\s+/g, '_').slice(0, 32);
    world.groups = world.groups || {};
    world.groups[nm] = { box: [x0, y, z0, x1, top, z1] };
    worldDirty = true;
    worldRebuildBlocks();
    toast('GROUP MADE', `${nm} = [${x0},${y},${z0}]..[${x1},${top},${z1}] — give it motion below.`, 'ok');
  }

  /* ------------------------------------------------------------------ *
   * THE WORLD TICK: assets playing their clips, groups doing their motion.
   * Called from the stage's render loop (09) whenever world mode is on.
   * ------------------------------------------------------------------ */
  let worldAnimClock = 0;
  function worldPoseAsset(m, dt) {
    const clip = m.clips && m.clips[m.data.anim];
    if (!clip || !Object.keys(m.boneSubs).length) return;
    const speed = Math.max(0.1, Math.min(4, +m.data.animSpeed || 1));
    const dur = Math.max(0.01, clip.duration || 0.5);
    m.animT = (m.animT + dt * speed) % dur;
    let t = m.animT;
    if (clip.fps) t = Math.floor(t * clip.fps + 1e-6) / clip.fps;
    const byBone = {};
    (clip.keys || []).forEach(k => { (byBone[k.bone] = byBone[k.bone] || []).push(k); });
    // Rest first, so a bone the clip never mentions does not keep the last
    // clip's pose.
    Object.entries(m.boneSubs).forEach(([name, sub]) => {
      sub.rotation.set(0, 0, 0);
      sub.scale.set(1, 1, 1);
      if (sub.userData.basePos) sub.position.copy(sub.userData.basePos);
      const keys = (byBone[name] || []).slice().sort((p, q) => p.t - q.t);
      if (!keys.length) return;
      const { rot, pos, scale } = sampleBone(keys, t);
      if (rot) sub.rotation.set(rot[0] * Math.PI / 180, rot[1] * Math.PI / 180, rot[2] * Math.PI / 180);
      if (pos && sub.userData.basePos) {
        sub.position.set(sub.userData.basePos.x + pos[0],
                         sub.userData.basePos.y + pos[1],
                         sub.userData.basePos.z + pos[2]);
      }
      if (scale) sub.scale.set(scale[0], scale[1], scale[2]);
    });
    (clip.spin || []).forEach(sp => {
      const sub = m.boneSubs[sp.bone];
      if (!sub) return;
      const ang = ((sp.rate || 0) * t % 360) * Math.PI / 180;
      if (sp.axis === 'x') sub.rotation.x += ang;
      else if (sp.axis === 'z') sub.rotation.z += ang;
      else sub.rotation.y += ang;
    });
  }

  function worldTick(dt) {
    if (!worldModeOn || !world) return 0;
    // (2026.12.6-1) Returns whether anything actually moved this frame, so
    // the render loop's idle throttle knows a still world canvas from one
    // with wind, bobbing or spinning groups under the pointer.
    let moved = 0;
    worldAnimClock += dt;
    // Placed assets playing their clips.
    worldPlacedMeshes.forEach(m => {
      if (m.data && m.data.anim) { worldPoseAsset(m, dt); moved++; }
    });
    // Block groups: wind, bob, spin, pulse. Each node resets to its base
    // then takes this frame's pose, so switching kinds leaves no residue.
    worldAnimNodes.forEach(pivot => {
      const u = pivot.userData.worldAnim;
      if (!u) return;
      const a = u.anim;
      const ph = worldAnimClock * (a.speed || 1) + (a.phase || 0);
      pivot.rotation.set(0, 0, 0);
      pivot.position.y = u.box ? u.box[1] : 0;
      pivot.scale.set(1, 1, 1);
      if (a.kind === 'wind') {
        pivot.rotation.z = Math.sin(ph) * (a.amp || 0.12) * 0.5;
        pivot.rotation.x = Math.cos(ph * 0.77) * (a.amp || 0.12) * 0.25;
      } else if (a.kind === 'bob') {
        pivot.position.y = (u.box ? u.box[1] : 0) + Math.sin(ph) * (a.amp || 0.35);
      } else if (a.kind === 'spin') {
        pivot.rotation.y = ph * (a.amp || 1) * Math.PI * 2 * 0.25;
      } else if (a.kind === 'pulse') {
        const s = 1 + Math.sin(ph) * (a.amp || 0.08);
        pivot.scale.set(s, s, s);
      }
      // explode is static (applied at rebuild); wind/bob/spin/pulse animate.
      if (a.kind !== 'explode') moved++;
    });
    return moved;
  }
  window.__worldTick = worldTick;

  /* ------------------------------------------------------------------ *
   * THE TRANSIENT LAYER: sfx / vfx / projectile / camera cues the ops
   * carry back. Played once through the studio's FX engine; never saved.
   * ------------------------------------------------------------------ */
  function worldPlayEvents(events) {
    (events || []).forEach(ev => {
      try {
        const at = new THREE.Vector3((ev.at || [0, 0, 0])[0] + 0.5,
                                     (ev.at || [0, 0, 0])[1] + 0.5,
                                     (ev.at || [0, 0, 0])[2] + 0.5);
        if (ev.type === 'sfx' && window.VFX) {
          VFX.playSfx(ev.name, { defs: window.__worldSfxDefs || {} });
        } else if (ev.type === 'vfx' && window.VFX) {
          const kind = ev.name || 'flash';
          VFX.spawnFx({ kind, color: '#fde68a', color2: '#fb923c',
                        size: 2.4 * (ev.scale || 1), count: 22, life: 0.5, speed: 40 },
                      at, ev.dir || [0, 1, 0]);
        } else if (ev.type === 'projectile' && window.VFX) {
          const from = ev.from || ev.at || [0, 0, 0];
          const to = ev.to || [at.x, at.y, at.z];
          const dir = new THREE.Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
          if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
          dir.normalize();
          VFX.spawnFx({ kind: 'projectile', color: '#fca5a5', color2: '#fef08a',
                        size: 2.2, count: 1, life: 0.9,
                        speed: ev.speed != null ? ev.speed : 90 },
                      new THREE.Vector3(from[0] + 0.5, from[1] + 0.5, from[2] + 0.5),
                      [dir.x, dir.y, dir.z]);
        } else if (ev.type === 'camera' && window.VFX) {
          VFX.shake(ev.strength != null ? ev.strength : 0.35);
        }
      } catch (err) { /* a cue must never break an apply */ }
    });
  }

  /* ------------------------------------------------------------------ *
   * The panel: tools, forms, materials, worlds, the JSON doors.
   * ------------------------------------------------------------------ */
  const WORLD_TOOLS = [
    ['place', 'add_box', 'PLACE', 'CLICK a face to put the current block against it. Drag moves the view instead - a drag never places. (1)'],
    ['erase', 'delete', 'ERASE', 'CLICK a block to remove it. Drag a rectangle with the tool held to erase many at once. (2)'],
    ['paint', 'format_paint', 'PAINT', 'CLICK an existing block to give it the brush: material + texture. (3)'],
    ['pick', 'colorize', 'PICK', 'CLICK a block to take its form, material and texture as the brush. (4)'],
    ['fill', 'gradient', 'FILL', 'PRESS-DRAG-RELEASE a rectangle on one layer - every cell in it is filled. (5)'],
    ['group', 'select_group', 'GROUP', 'Drag a footprint to name an animatable region - the whole object on it. (6)'],
    ['nav', 'pan_tool', 'NAV', 'DRAG to orbit the canvas. This tool NEVER places a block - it only moves the view. (7)'],
  ];

  (function createWorldPanel() {
    if (document.getElementById('world-panel')) return;
    const panel = document.createElement('div');
    panel.id = 'world-panel';
    // Docked in the right slab: studio.css positions it under the slab
    // header and swaps it in when the slab carries .world-open. It used to
    // float over the stage (absolute left-6 top-24) - immovable, covering
    // the left pod and the build HUD.
    panel.className = 'flex-col gap-2';
    panel.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[15px] text-sky-300">deployed_code</span>
        <span class="font-mono text-[11px] font-bold text-white uppercase tracking-wider">World</span>
        <span class="font-mono text-[9px] text-zinc-500 truncate flex-1" id="world-name-label"></span>
        <button id="world-exit" class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-300 tactile-btn">EXIT</button>
      </div>
      <div class="flex items-center gap-1" id="world-tools"></div>
      <!-- THE CONTROLS, SAID OUT LOUD. The old build's worst sin: navigating
           the view placed blocks. The contract now: a click acts, a drag
           moves the view - and this line says so. -->
      <div class="px-2 py-1.5 rounded-xl bg-black/30 border border-white/[0.07] font-mono text-[8.5px] text-zinc-500 leading-relaxed">
        <span class="text-zinc-300 font-bold">CONTROLS</span> — CLICK = use the tool · DRAG = move the view (never places) · RIGHT-DRAG = orbit · RIGHT-CLICK = erase · SHIFT-DRAG = pan · WHEEL = zoom · R = rotate form · 1-7 = tools
      </div>
      <!-- THE CANVAS: its size, said out loud, adjustable. The border on
           stage is the glass volume; these numbers are the same border. -->
      <div class="flex flex-col gap-1 px-2 py-1.5 rounded-xl bg-black/30 border border-sky-400/20">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Canvas</span>
          <span class="font-mono text-[8.5px] text-sky-300/80" id="world-canvas-hint">default 2000 x 128 x 2000 · up to 2048 x 512 x 2048</span>
        </div>
        <div class="flex items-center gap-1">
          <label class="font-mono text-[9px] text-zinc-400 shrink-0">X</label>
          <input type="number" min="8" max="2048" id="world-size-x" class="w-14 px-1 py-0.5 rounded-lg bg-black/50 border border-white/10 font-mono text-[10px] text-zinc-200 focus:outline-none"/>
          <label class="font-mono text-[9px] text-zinc-400 shrink-0">Y</label>
          <input type="number" min="8" max="512" id="world-size-y" class="w-12 px-1 py-0.5 rounded-lg bg-black/50 border border-white/10 font-mono text-[10px] text-zinc-200 focus:outline-none"/>
          <label class="font-mono text-[9px] text-zinc-400 shrink-0">Z</label>
          <input type="number" min="8" max="2048" id="world-size-z" class="w-14 px-1 py-0.5 rounded-lg bg-black/50 border border-white/10 font-mono text-[10px] text-zinc-200 focus:outline-none"/>
          <button id="world-resize" class="flex-1 px-2 py-1 rounded-lg bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/30 font-mono text-[9px] font-bold text-sky-200 tactile-btn">RESIZE</button>
        </div>
        <div class="flex items-center gap-1">
          <span class="font-mono text-[8.5px] text-zinc-600 shrink-0">presets</span>
          <button data-world-preset="64,32,64" class="px-1.5 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] text-zinc-300 tactile-btn">64</button>
          <button data-world-preset="192,96,192" class="px-1.5 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] text-zinc-300 tactile-btn">192</button>
          <button data-world-preset="500,128,500" class="px-1.5 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] text-zinc-300 tactile-btn">500</button>
          <button data-world-preset="1000,128,1000" class="px-1.5 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] text-zinc-300 tactile-btn">1000</button>
          <button data-world-preset="2000,128,2000" class="px-1.5 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] text-zinc-300 tactile-btn">2000</button>
        </div>
        <div class="flex items-center gap-1 pt-0.5">
          <span class="font-mono text-[8.5px] text-zinc-600 shrink-0" title="How dragging moves the view. GROUND: the terrain follows your hand. OBJECT: the view turns as if grabbing the build (the stage feel).">drag feel</span>
          <button id="world-orbit-grab" class="px-1.5 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] font-bold text-sky-200 tactile-btn" title="Toggle the drag feel: GROUND (terrain follows your hand) or OBJECT (grab the build, the stage feel)">GROUND</button>
          <button id="world-orbit-invert" class="px-1.5 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-300 tactile-btn" title="Flip the drag direction if the controls feel inverted to you">INVERT: OFF</button>
        </div>
      </div>
      <div class="flex flex-col gap-1 px-2 py-1.5 rounded-xl bg-black/30 border border-white/[0.07]">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Form</span>
          <span class="font-mono text-[9px] text-sky-300" id="world-ori-label">ori 0 · R to turn</span>
        </div>
        <div class="grid grid-cols-4 gap-1" id="world-forms"></div>
        <div class="flex items-center justify-between mt-1">
          <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Material</span>
          <input type="color" id="world-new-color" value="#8A8F98" class="w-6 h-5 bg-transparent border-0 cursor-pointer" title="Add your own material"/>
        </div>
        <div class="flex flex-wrap gap-1" id="world-mats"></div>
      </div>
      <!-- BLOCK GROUPS + their motion: tool 6 makes them, this tunes them. -->
      <div class="flex flex-col gap-1 px-2 py-1.5 rounded-xl bg-black/30 border border-white/[0.07]">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Groups &amp; motion</span>
          <span class="font-mono text-[8.5px] text-zinc-600" id="world-groups-hint">tool 6 drags one</span>
        </div>
        <div class="flex flex-col gap-1 max-h-36 overflow-y-auto pr-0.5" id="world-groups"></div>
      </div>
      <!-- LIGHTING: the sun was the only lamp, and it lived in the stage
           bar - "the lighting is wrong, I can't control where the light
           is". Zones are LOCAL lights the operator places and tunes here;
           scenarios are named sun+zone combinations switched like a game
           mode. The AI drives the same list through light.zone /
           light.scenario ops, so both sides edit one rig. -->
      <div class="flex flex-col gap-1 px-2 py-1.5 rounded-xl bg-black/30 border border-amber-300/15">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[9px] text-amber-200/90 uppercase tracking-wider">Lighting</span>
          <span class="flex items-center gap-1">
            <button id="world-light-gizmos" class="px-1.5 py-0.5 rounded-full font-mono text-[8px] font-semibold border border-white/10 bg-white/20 text-zinc-100 tactile-btn" title="Show or hide the light markers in the viewport - the glowing orbs, reach spheres and ground rings. The lights keep shining either way.">GIZMOS</button>
            <span class="font-mono text-[8.5px] text-zinc-600" id="world-light-hint">zones + modes</span>
          </span>
        </div>
        <div class="flex flex-col gap-1 max-h-40 overflow-y-auto pr-0.5" id="world-light-zones">
          <div class="font-mono text-[9px] text-zinc-600 px-1">no light zones yet</div>
        </div>
        <button id="world-light-add" class="w-full px-2 py-1 rounded-lg bg-amber-300/10 hover:bg-amber-300/20 border border-amber-300/25 font-mono text-[9px] font-bold text-amber-200 tactile-btn" title="Adds a local light at the camera's focus - then tune its colour, reach, strength and animation right in the list">+ ADD A LIGHT ZONE</button>
        <div class="flex items-center justify-between pt-0.5">
          <span class="font-mono text-[8.5px] text-zinc-600" title="A named combination of sun + every zone, switched like a game mode - dawn, storm, molten night">modes</span>
          <span class="font-mono text-[8px] text-amber-200/80" id="world-light-active"></span>
        </div>
        <div class="flex flex-wrap gap-1" id="world-light-scenarios"></div>
        <div class="flex items-center gap-1">
          <button id="world-light-save-mode" class="flex-1 px-2 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-200 tactile-btn" title="Snapshots the CURRENT sun + every zone under a name - the lighting as it looks right now, one switch away">SAVE MODE AS…</button>
          <button id="world-light-clear-mode" class="px-2 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-400 tactile-btn" title="Deactivate the mode - the sun and zones stay exactly as they are">NONE</button>
        </div>
      </div>
      <div class="flex items-center gap-1.5">
        <button id="world-add-asset" class="flex-1 px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn">ADD ASSET</button>
        <button id="world-undo" class="px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn" title="Undo the last BLOCK edit - single blocks and bulk rect erases/fills ride this stack; placed models and groups do not (ctrl+Z)">UNDO</button>
      </div>
      <div class="flex flex-col gap-1 max-h-36 overflow-y-auto pr-0.5" id="world-placed"></div>
      <!-- THE TEXTURE LIBRARY, IN THE WORLD. Every texture the studio has,
           shown by default - none of this 'pick from an empty list'. Click
           one to bind it to the CURRENT material; click it again to take it
           off. The bind rides the saved world. -->
      <div class="flex flex-col gap-1 px-2 py-1.5 rounded-xl bg-black/30 border border-white/[0.07]">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Textures</span>
          <span class="font-mono text-[8.5px] text-zinc-600 truncate" id="world-tex-hint">click = brush for next blocks · shift-click = whole material</span>
        </div>
        <div class="flex flex-wrap gap-1" id="world-tex-groups"></div>
        <div class="flex flex-wrap gap-1 max-h-28 overflow-y-auto pr-0.5" id="world-tex-grid"></div>
      </div>
      <div class="pt-1.5 border-t border-white/[0.08] grid grid-cols-2 gap-1.5">
        <button id="world-new" class="px-2 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-200 tactile-btn">NEW</button>
        <button id="world-save" class="px-2 py-1.5 rounded-xl bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/30 font-mono text-[10px] font-bold text-sky-200 tactile-btn">SAVE</button>
      </div>
      <!-- SAVED WORLDS: its own named section, right under SAVE, with a
           search - never again buried as an anonymous list between other
           cards. Click a name to LOAD it; the bin deletes it. -->
      <div class="flex flex-col gap-1">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[13px] text-sky-300">public</span>
          <span class="font-mono text-[9px] font-bold text-zinc-300 uppercase tracking-wider">Saved worlds</span>
          <span class="font-mono text-[8.5px] px-1.5 py-0.5 rounded-full bg-white/[0.07] text-zinc-400 border border-white/10" id="world-list-count">0</span>
          <div class="flex-1"></div>
          <button id="world-list-refresh" class="px-1.5 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-300 tactile-btn" title="Re-read the saved worlds from disk">REFRESH</button>
        </div>
        <input id="world-list-search" type="text" spellcheck="false" autocomplete="off" placeholder="find a saved world by name…"
          class="w-full px-2 py-1 rounded-lg bg-black/50 border border-white/10 font-mono text-[10px] text-zinc-200 placeholder-zinc-600 focus:outline-none"/>
        <div class="flex flex-col gap-1 max-h-48 overflow-y-auto pr-0.5" id="world-list"></div>
      </div>
      <!-- THE AI SECTION: every door named for what it DOES, not what it is.
           'OPS PROMPT' / 'TEX AI' / 'COPY JSON' were three ways of saying
           'copy a prompt' with no hint of which prompt; each button now
           says what lands on the clipboard and what to do with it. -->
      <div class="pt-1.5 border-t border-white/[0.08] flex flex-col gap-1">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[13px] text-sky-300">smart_toy</span>
          <span class="font-mono text-[9px] font-bold text-zinc-300 uppercase tracking-wider">The AI doors</span>
          <div class="flex-1"></div>
          <button id="world-prompt-manifest-btn" class="px-2 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-300 tactile-btn" title="What's in the prompt - every section with its real size, before you copy it">WHAT'S IN IT?</button>
        </div>
        <button id="world-prompt" class="w-full px-2.5 py-1.5 rounded-xl bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/30 font-mono text-[10px] font-bold text-sky-200 tactile-btn" title="Builds the full world prompt (the ops vocabulary + this world as it stands + the asset list) and puts it on the clipboard. Send it to your AI; its reply is a world-ops JSON you paste with PASTE THE AI'S JSON.">COPY THE AI PROMPT — BUILD/EDIT THIS WORLD</button>
        <div class="grid grid-cols-2 gap-1">
          <button id="world-paste" class="px-1.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" title="Paste a db.world.ops.v1 document (your AI's reply). It is PREVIEWED - what each op changes - before anything is written, and applying IS saving.">PASTE THE AI'S JSON</button>
          <button id="world-copy" class="px-1.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" title="Copy this world's whole saved document - canvas, materials, blocks, placed assets, groups, motion - as one JSON you can keep, share, or feed to any tool.">COPY THE WORLD AS JSON</button>
          <button id="world-tex-prompt" class="px-1.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" title="A round for an AI that picks TEXTURES: the prompt lists this world's materials (with block counts) and every texture that exists; the reply is a small JSON binding each material to a texture.">AI PICKS THE TEXTURES</button>
          <button id="world-folder-pages" class="px-1.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" title="When your AI answers 'paste the names in <folder>/' - pick the folder here and copy its real asset names, 150 at a time with how many are left.">COPY ONE FOLDER'S ASSET NAMES</button>
        </div>
        <div class="font-mono text-[8.5px] text-zinc-600 leading-snug px-0.5">The prompt carries the current world + the asset list; the AI's JSON builds, edits and saves the world in one paste. Loops (for/while/if) are in the language it is taught.</div>
      </div>
      <!-- THE ASSET LIST, IN STAGES. A prompt that carries every name is
           huge; a prompt that carries a catalog + one name page stays
           small, and the AI states which folder it needs before it
           builds. STAGED is the default; FULL carries every name. -->
      <div class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-black/30 border border-white/[0.07]">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider shrink-0">Asset list</span>
        <div class="flex-1"></div>
        <button data-world-assetmode="staged" class="px-1.5 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn bg-white text-zinc-950 border-white" title="The prompt carries the folder catalog + ONE page of real names; the AI asks for the folders it needs - the prompt stays small at any library size">STAGED</button>
        <button data-world-assetmode="full" class="px-1.5 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn bg-white/[0.05] text-zinc-300 border-white/[0.1]" title="The prompt carries EVERY placeable name (up to 2000) - one paste, but long on a big library">FULL</button>
        <span class="font-mono text-[8.5px] text-zinc-600" id="world-names-count" title="How many names the STAGED page carries"></span>
      </div>
      <!-- (2026.12.16-1) THE WORLD VIEW. COMPACT = the AI sees material
           counts only. COMPLETE = the actual block map rides the prompt,
           layer by layer, run-length encoded - the AI extends the real
           place instead of inventing a parallel one. A big world makes a
           big prompt; the split-files copy keeps the paste sane. -->
      <div class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-black/30 border border-white/[0.07]">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider shrink-0">World view</span>
        <div class="flex-1"></div>
        <button data-world-viewmode="compact" class="px-1.5 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn bg-white text-zinc-950 border-white" title="The prompt carries material counts only - cheap on any world, but the AI answers against a summary">COMPACT</button>
        <button data-world-viewmode="complete" class="px-1.5 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn bg-white/[0.05] text-zinc-300 border-white/[0.1]" title="The prompt carries the world's ACTUAL map, layer by layer, run-length encoded - the AI sees the real place it is extending. A big world makes a big prompt; the split-files copy keeps the paste sane.">COMPLETE</button>
        <span class="font-mono text-[8.5px] text-zinc-600" id="world-view-count" title="How many blocks the COMPLETE view carries"></span>
      </div>
      <div class="font-mono text-[9px] text-zinc-500 leading-snug" id="world-stats-line"></div>`;
    // The slab, not the body: the same dock AUTOMATE and SCENE use.
    (document.getElementById('right-slab-content') || document.body).appendChild(panel);
    panel.querySelector('#world-exit').addEventListener('click', () => setWorldMode(false));
    panel.querySelector('#world-tools').innerHTML = WORLD_TOOLS.map(([id, icon, label, tip]) =>
      `<button data-world-tool="${id}" title="${tip}" class="flex-1 flex flex-col items-center gap-0.5 py-1 rounded-lg border tactile-btn">
         <span class="material-symbols-outlined text-[14px]">${icon}</span>
         <span class="font-mono text-[7.5px] font-bold">${label}</span></button>`).join('');
    panel.querySelectorAll('[data-world-tool]').forEach(b =>
      b.addEventListener('click', () => { worldTool = b.dataset.worldTool; paintWorldPanel(); }));
    panel.querySelector('#world-new').addEventListener('click', worldNew);
    panel.querySelector('#world-save').addEventListener('click', worldSave);
    panel.querySelector('#world-undo').addEventListener('click', worldUndo);
    panel.querySelector('#world-add-asset').addEventListener('click', () => openWorldAssetPicker());
    panel.querySelector('#world-prompt').addEventListener('click', worldCopyPrompt);
    panel.querySelector('#world-paste').addEventListener('click', worldPasteOps);
    panel.querySelector('#world-copy').addEventListener('click', worldCopyJson);
    panel.querySelector('#world-tex-prompt').addEventListener('click', worldTexAiRound);
    panel.querySelectorAll('[data-world-assetmode]').forEach(b =>
      b.addEventListener('click', () => {
        state.settings.worldAssetMode = b.dataset.worldAssetmode;
        syncSettings({ worldAssetMode: b.dataset.worldAssetmode });
        paintWorldAssetMode();
        toast('ASSET LIST: ' + b.dataset.worldAssetmode.toUpperCase(),
          b.dataset.worldAssetmode === 'staged'
            ? 'The ops prompt carries the folder catalog + one name page.'
            : 'The ops prompt carries every placeable name.', 'ok');
      }));
    // The view toggle: same pattern, same persistence.
    panel.querySelectorAll('[data-world-viewmode]').forEach(b =>
      b.addEventListener('click', () => {
        state.settings.worldViewMode = b.dataset.worldViewmode;
        syncSettings({ worldViewMode: b.dataset.worldViewmode });
        paintWorldViewMode();
        toast('WORLD VIEW: ' + b.dataset.worldViewmode.toUpperCase(),
          b.dataset.worldViewmode === 'complete'
            ? 'The prompt carries the actual map, layer by layer - the AI extends the real place.'
            : 'The prompt carries material counts only.', 'ok');
      }));
    paintWorldViewMode();
    panel.querySelector('#world-folder-pages').addEventListener('click', worldFolderPages);
    // The drag-feel toggles: GROUND vs OBJECT, and the INVERT flip, both
    // persisted - the controls answer to the hand that uses them.
    /* THE ONE-TIME UN-INVERT: the old default shipped as GROUND, which
     * turns the world the OPPOSITE way to the studio stage - one hand,
     * two directions. Nobody chose it; it chose itself. Any untouched
     * GROUND value is migrated to OBJECT once (flag worldOrbitV2), so the
     * world and the stage finally agree. A deliberate GROUND click after
     * the migration is respected and never migrated again. */
    (function worldOrbitMigrate() {
      const s = state.settings || (state.settings = {});
      if (s.worldOrbitGrab === 'ground' && !s.worldOrbitV2) {
        s.worldOrbitGrab = 'object';
        s.worldOrbitV2 = 1;
        syncSettings({ worldOrbitGrab: 'object', worldOrbitV2: 1 });
      } else if (!s.worldOrbitGrab) {
        s.worldOrbitV2 = 1;
      }
    })();
    const grabBtn = panel.querySelector('#world-orbit-grab');
    const invBtn = panel.querySelector('#world-orbit-invert');
    const paintOrbitBtns = () => {
      const grab = (state.settings && state.settings.worldOrbitGrab) || 'object';
      const inv = !!(state.settings && state.settings.worldOrbitInvert);
      if (grabBtn) {
        grabBtn.textContent = grab.toUpperCase();
        grabBtn.title = `Dragging orbits ${grab === 'ground' ? 'the GROUND (terrain follows your hand)' : 'the OBJECT (grab-the-build, the stage feel)'} - click to switch`;
      }
      if (invBtn) invBtn.textContent = 'INVERT: ' + (inv ? 'ON' : 'OFF');
    };
    paintOrbitBtns();
    if (grabBtn) grabBtn.addEventListener('click', () => {
      const cur = (state.settings && state.settings.worldOrbitGrab) || 'object';
      state.settings.worldOrbitGrab = cur === 'ground' ? 'object' : 'ground';
      state.settings.worldOrbitV2 = 1;   // a deliberate choice - never migrate it
      syncSettings({ worldOrbitGrab: state.settings.worldOrbitGrab, worldOrbitV2: 1 });
      paintOrbitBtns();
      toast('DRAG FEEL: ' + state.settings.worldOrbitGrab.toUpperCase(),
        state.settings.worldOrbitGrab === 'ground'
          ? 'The terrain follows your hand.'
          : 'The view turns as if grabbing the build.', 'ok');
    });
    if (invBtn) invBtn.addEventListener('click', () => {
      state.settings.worldOrbitInvert = !(state.settings && state.settings.worldOrbitInvert);
      syncSettings({ worldOrbitInvert: state.settings.worldOrbitInvert });
      paintOrbitBtns();
      toast('DRAG DIRECTION ' + (state.settings.worldOrbitInvert ? 'INVERTED' : 'NORMAL'),
        'Flipped if the controls felt backwards to you.', 'ok');
    });
    const listSearch = panel.querySelector('#world-list-search');
    if (listSearch) listSearch.addEventListener('input', () => refilterWorldList());
    const listRefresh = panel.querySelector('#world-list-refresh');
    if (listRefresh) listRefresh.addEventListener('click', () => refreshWorldList(true));
    const manifestBtn = panel.querySelector('#world-prompt-manifest-btn');
    if (manifestBtn) manifestBtn.addEventListener('click', worldPromptManifest);
    paintWorldAssetMode();
    paintWorldViewMode();
    // The slab header's WORLD segment enters the surface.
    const seg = document.getElementById('slab-mode-world');
    if (seg) seg.addEventListener('click', () => setWorldMode(!window.__worldModeOn));
    // Canvas resize: the numbers, or a preset, or the AI's size field.
    panel.querySelector('#world-resize').addEventListener('click', () => {
      const gx = document.getElementById('world-size-x');
      const gy = document.getElementById('world-size-y');
      const gz = document.getElementById('world-size-z');
      if (gx && gy && gz) worldResize(+gx.value, +gy.value, +gz.value);
    });
    // (2026.12.23-7) ENTER APPLIES. The resize inputs only took effect
    // on the button click - an operator who types a size and presses
    // Enter (the reflex every number field teaches) got NOTHING. Enter
    // now triggers the same handler the button does.
    ['world-size-x', 'world-size-y', 'world-size-z'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          document.getElementById('world-resize')?.click();
        }
      });
    });
    panel.querySelectorAll('[data-world-preset]').forEach(b =>
      b.addEventListener('click', () => {
        const [px, py, pz] = b.dataset.worldPreset.split(',').map(Number);
        worldResize(px, py, pz);
      }));
    panel.querySelector('#world-new-color').addEventListener('change', async e => {
      const hex = e.target.value;
      const nm = await askText({ title: 'NAME THIS MATERIAL', label: 'material name',
        help: 'Lowercase, one word - it lands in the world JSON.', value: 'custom' });
      if (!nm || !nm.trim()) return;
      world.materials[nm.trim().toLowerCase().replace(/\s+/g, '_')] = hex.toUpperCase();
      worldMat = nm.trim().toLowerCase().replace(/\s+/g, '_');
      worldDirty = true;
      paintWorldPanel();
    });

    /* (2026.12.23-7) WHY: "the current state of the canvas mode is
     * unclear. make SURE THAT IT HAS A PROPER FEATURE AND PROPER PURPOSE
     * THERE. if there isn't then remove, if there is, then implement it
     * there and like MAKE IT ALIVE AGAIN." A fresh world canvas is
     * 2000 x 128 x 2000 cells of NOTHING, and until now nothing on the
     * surface ever said what this place is FOR or where to start - the
     * tools said 'tools', the materials said 'materials', and the mode
     * read as dead chrome. This card sits at the TOP of the world panel
     * whenever the canvas is truly empty: the surface's NAME, its law
     * (1 block = 1 metre) and the three first moves. The buttons reuse
     * the panel's own doors - NEW WORLD is worldNew (#world-new's
     * handler), PASTE WORLD JSON is worldPasteOps (#world-paste's
     * handler), HOW IT WORKS opens the manual packer narrowed to the
     * WORLD OPS manual (119-mode-purpose.js's openManualPackerAt).
     *
     * Visibility: worldPaintEmptyCard() decides on every panel paint,
     * and every block edit / asset place / load / erase already
     * funnels through paintWorldPanel - so the card vanishes with the
     * FIRST block or asset and comes back only if the canvas is empty
     * again. It is a plain block element toggling .hidden (never .flex
     * + .hidden, which the frozen Tailwind order cannot hide), it
     * never opens itself, and it leaves the busy bar and the toasts
     * alone - those live outside the panel. */
    const emptyCard = document.createElement('div');
    emptyCard.id = 'world-empty-card';
    emptyCard.className = 'hidden px-2.5 py-2.5 rounded-2xl bg-sky-400/[0.06] border border-sky-400/30';
    emptyCard.innerHTML = `
      <div class="flex items-center gap-1.5">
        <span class="material-symbols-outlined text-[14px] text-sky-300">deployed_code</span>
        <span class="font-mono text-[11px] font-bold text-white uppercase tracking-wider">THE BLOCK CANVAS</span>
      </div>
      <div class="font-mono text-[9.5px] text-zinc-400 leading-relaxed mt-1">1 block = 1 metre. Paint the twelve Core forms by hand (FILL drags a whole ground in one stroke), paste the AI's world JSON and watch it build, or stand models from the library on top — SAVE keeps the whole place.</div>
      <div class="flex items-center gap-1.5 mt-1.5">
        <button id="world-empty-new" class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[9.5px] font-bold tactile-btn">NEW WORLD</button>
        <button id="world-empty-paste" class="px-2.5 py-1.5 rounded-xl bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/30 font-mono text-[9.5px] font-bold text-sky-200 tactile-btn">PASTE WORLD JSON</button>
        <button id="world-empty-how" class="px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn">HOW IT WORKS</button>
      </div>`;
    // The top of the panel: right under the World / EXIT header row,
    // above the tools - the first thing the empty surface says.
    panel.insertBefore(emptyCard, panel.firstElementChild ? panel.firstElementChild.nextSibling : null);
    emptyCard.querySelector('#world-empty-new').addEventListener('click', worldNew);
    emptyCard.querySelector('#world-empty-paste').addEventListener('click', worldPasteOps);
    emptyCard.querySelector('#world-empty-how').addEventListener('click', () => {
      if (window.openManualPackerAt) window.openManualPackerAt('world',
        'The manual packer, narrowed to the WORLD OPS manual - the block canvas vocabulary the AI answers in. Tick it, COPY THE PROMPT, paste it to your AI.');
      else if (window.openManualPacker) window.openManualPacker();
    });
  })();

  /* (2026.12.23-7) THE EMPTY-CANVAS CARD'S VISIBILITY. The card says
   * what the block canvas is FOR while there is nothing on it; the
   * first block or placed asset retires it. paintWorldPanel is the one
   * funnel every world edit already repaints through (rebuilds, ops,
   * loads, placements, erases, resizes), so ONE toggle line here keeps
   * the card honest through all of them - including a reload that
   * starts a genuinely fresh canvas. */
  function worldPaintEmptyCard() {
    const card = document.getElementById('world-empty-card');
    if (!card) return;
    const empty = worldModeOn && world && !world.blocks.size && !worldPlacedMeshes.length;
    card.classList.toggle('hidden', !empty);
  }

  function paintWorldPanel() {
    const panel = document.getElementById('world-panel');
    if (!panel) return;
    worldPaintEmptyCard();
    panel.querySelectorAll('[data-world-tool]').forEach(b => {
      const on = b.dataset.worldTool === worldTool;
      b.className = `flex-1 flex flex-col items-center gap-0.5 py-1 rounded-lg border tactile-btn ${
        on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/10 hover:bg-white/[0.12]'}`;
    });
    const formsHost = panel.querySelector('#world-forms');
    if (formsHost && formsHost.childElementCount !== Object.keys(WORLD_FORMS).length) {
      formsHost.innerHTML = Object.keys(WORLD_FORMS).map(f =>
        `<button data-world-form="${f}" title="${f}" class="px-1 py-0.5 rounded font-mono text-[8px] font-semibold border tactile-btn truncate"></button>`).join('');
      formsHost.querySelectorAll('[data-world-form]').forEach(b =>
        b.addEventListener('click', () => {
          worldForm = b.dataset.worldForm;
          worldOri = Math.min(worldOri, (WORLD_FORM_ORIS[worldForm] || 4) - 1);
          paintWorldPanel();
        }));
    }
    if (formsHost) formsHost.querySelectorAll('[data-world-form]').forEach(b => {
      const on = b.dataset.worldForm === worldForm;
      b.textContent = b.dataset.worldForm.replace(/_/g, ' ');
      b.className = `px-1 py-0.5 rounded font-mono text-[8px] font-semibold border tactile-btn truncate ${
        on ? 'bg-sky-400/25 text-sky-100 border-sky-400/40' : 'bg-white/[0.05] text-zinc-400 border-white/10 hover:bg-white/[0.12]'}`;
    });
    const matsHost = panel.querySelector('#world-mats');
    if (matsHost) {
      matsHost.innerHTML = Object.entries(world.materials || {}).map(([name, hex]) => {
        const bound = (world.tex || {})[name];
        return `<button data-world-mat="${name}" title="${name} ${hex}${bound ? ' · textured ' + bound : ''}" class="flex items-center gap-1 px-1.5 py-0.5 rounded-full border tactile-btn ${
          name === worldMat ? 'bg-sky-400/25 border-sky-400/40' : 'bg-white/[0.05] border-white/10 hover:bg-white/[0.12]'}">
           <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${hex}"></span>
           <span class="font-mono text-[8px]">${name}</span>
           ${bound ? '<span class="material-symbols-outlined text-[9px] text-amber-300" title="carries a texture">texture</span>' : ''}</button>`;
      }).join('');
      matsHost.querySelectorAll('[data-world-mat]').forEach(b =>
        b.addEventListener('click', () => { worldMat = b.dataset.worldMat; paintWorldPanel(); }));
    }
    // The groups chips (72-texgroups.js): pick the palette you are
    // working in; the grid below follows.
    const gHost = panel.querySelector('#world-tex-groups');
    if (gHost && typeof texGroupsBarHtml === 'function') {
      gHost.innerHTML = texGroupsBarHtml();
      if (typeof wireTexGroupsBar === 'function') wireTexGroupsBar(gHost, paintWorldPanel);
    }
    // THE TEXTURE GRID: every texture in the studio, thumbnails first.
    // All of them show - an empty grid here is why textures 'could not be
    // loaded' before: there was no list at all. Clicking arms the brush;
    // shift-clicking binds the whole material.
    const texHost = panel.querySelector('#world-tex-grid');
    if (texHost) {
      const lib = state.textureList || [];
      if (!lib.length) {
        texHost.innerHTML = '<div class="font-mono text-[9px] text-zinc-600 leading-snug">No textures in the library yet — import PNGs in the TEXTURE LIBRARY (left pod) or author one on the texture track. Everything you have will show here.</div>';
      } else {
        // A group filter (set here or in the TEXTURE LIBRARY) narrows the
        // grid to that palette; no filter shows every texture there is.
        const show = (texGroupFilter && typeof texGroupFiltered === 'function')
          ? texGroupFiltered(lib) : lib;
        texHost.innerHTML = show.map(t => {
          const isBrush = worldTexBrush === t.name;
          const bound = Object.entries(world.tex || {}).filter(([, n]) => n === t.name)
            .map(([m]) => m).join(', ');
          const url = (typeof texUrl === 'function') ? texUrl(t.name) : '';
          return `<button data-world-tex="${escapeHtml(t.name)}" title="${escapeHtml(t.name)} — click: brush for the next blocks · shift-click: bind the whole ${escapeHtml(worldMat)} material" class="relative w-8 h-8 rounded-lg border overflow-hidden tactile-btn ${
            isBrush ? 'border-emerald-400/80 ring-2 ring-emerald-400/50' : bound ? 'border-amber-400/70 ring-1 ring-amber-400/40' : 'border-white/[0.12] hover:border-white/40'}">
            ${url ? `<img src="${escapeHtml(API.BASE)}${escapeHtml(url)}" class="w-full h-full" style="image-rendering:pixelated" alt=""/>`
                  : '<span class="material-symbols-outlined text-[13px] text-zinc-600">texture</span>'}
            ${isBrush ? '<span class="absolute bottom-0 inset-x-0 bg-emerald-400/90 text-black font-mono text-[6.5px] font-bold leading-[9px] truncate px-0.5">BRUSH</span>'
                      : bound ? '<span class="absolute bottom-0 inset-x-0 bg-amber-400/85 text-black font-mono text-[6.5px] font-bold leading-[9px] truncate px-0.5">ON</span>' : ''}
          </button>`;
        }).join('');
        // Assign mode: clicking edits the group being built (72).
        texHost.querySelectorAll('[data-world-tex]').forEach(b =>
          b.addEventListener('click', ev => {
            const name = b.dataset.worldTex;
            if (typeof texGroupClickToggle === 'function' && texGroupClickToggle(name)) {
              paintWorldPanel(); return;
            }
            if (ev.shiftKey) {
              // The EXPLICIT material-wide repaint: every block of this
              // material, existing and future, wears the texture. This is
              // the only retroactive texture change there is.
              world.tex = world.tex || {};
              if (world.tex[worldMat] === name) {
                delete world.tex[worldMat];
                toast('MATERIAL BIND OFF', `${worldMat} blocks without their own texture are flat colour again.`, 'ok');
              } else {
                world.tex[worldMat] = name;
                toast('MATERIAL BOUND', `every ${worldMat} block wears ${name}.`, 'ok');
              }
              worldDirty = true;
              worldQueueRebuild();
              return;
            }
            // The brush: what the NEXT placed blocks (and PAINT) carry.
            // Nothing already placed changes - that was the rule the old
            // behaviour broke.
            if (worldTexBrush === name) {
              worldTexBrush = '';
              toast('BRUSH CLEARED', 'new blocks are flat colour again.', 'ok');
            } else {
              worldTexBrush = name;
              toast('TEXTURE BRUSH', `${name} — the next ${worldMat} blocks wear it. SHIFT-click to repaint the whole material.`, 'ok');
            }
            paintWorldPanel();
          }));
      }
    }
    panel.querySelector('#world-ori-label').textContent =
      `ori ${worldOri} of ${WORLD_FORM_ORIS[worldForm] || 4} · R to turn`;
    panel.querySelector('#world-name-label').textContent =
      (world ? world.name : '') + (worldDirty ? ' •' : '');
    // The canvas fields mirror the live size (and only when not focused,
    // so typing into one is not fought by the repaint).
    // (2026.12.23-7) THE HINT FOLLOWS THE RESIZE TOO - the old hint was a
    // static "default 2000 x 128 x 2000", so after any resize (or a load
    // of a smaller world) the panel said one size while the canvas was
    // another. The hint now states the LIVE canvas, always.
    const hintEl = document.getElementById('world-canvas-hint');
    if (hintEl) hintEl.textContent =
      `canvas ${world.size.join(' x ')} · up to ${WORLD_MAX.join(' x ')}`;
    const szIn = id => document.getElementById(id);
    ['world-size-x', 'world-size-y', 'world-size-z'].forEach((id, i) => {
      const el = szIn(id);
      if (el && document.activeElement !== el && !el.matches(':focus')) {
        el.value = String(world.size[i]);
        el.max = String(WORLD_MAX[i]);
      }
    });
    paintWorldGroups();
    // The lighting card (zones + scenario chips) paints with the panel -
    // 75-world-light.js owns its rows, this just triggers the repaint.
    if (window.__renderWorldLighting) { try { window.__renderWorldLighting(); } catch {} }
    const placed = panel.querySelector('#world-placed');
    if (placed) {
      placed.innerHTML = worldPlacedMeshes.length
        ? worldPlacedMeshes.map((m, i) => {
          const clips = Object.keys(m.clips || {});
          return `
          <div class="flex flex-col gap-0.5 px-2 py-1 rounded-xl bg-white/[0.04] mb-1">
            <div class="flex items-center gap-1.5 min-w-0">
              <button class="flex-1 text-left font-mono text-[10px] text-zinc-200 hover:text-white truncate tactile-btn" data-world-selasset="${i}">${escapeHtml(m.name)}</button>
              <button class="w-5 h-5 rounded-md hover:bg-red-500/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" data-world-rmasset="${i}" title="Remove">
                <span class="material-symbols-outlined text-[12px]">close</span></button>
            </div>
            ${clips.length ? `<div class="flex items-center gap-1 min-w-0">
              <span class="material-symbols-outlined text-[10px] text-zinc-500 shrink-0">animation</span>
              <!-- (2026.12.5-3) THE CLIP PICKER BUTTON. This used to be a bare
                   <select> of clip names - no details, no preview, no way to
                   edit. It opens 82-clip-picker.js now: every clip with its
                   duration, keys, bones and events; HOVER previews the clip
                   live on the placed asset; the pencil edits the clip's own
                   lines as the asset's next revision. -->
              <button data-world-asset-anim="${i}"
                class="flex-1 min-w-0 flex items-center gap-1 bg-black/50 hover:bg-black/70 border border-white/10 rounded px-1.5 py-0.5 font-mono text-[8.5px] text-zinc-200 tactile-btn justify-start"
                title="Pick the clip this asset plays - hover a clip to preview it live, the pencil edits the clip itself">
                <span class="truncate">${m.data.anim ? escapeHtml(m.data.anim) : 'stand still'}</span>
                ${(m.clips[m.data.anim] || {}).loop ? '<span class="material-symbols-outlined text-[10px] text-sky-300 shrink-0">replay</span>' : ''}
                <span class="material-symbols-outlined text-[11px] text-zinc-500 shrink-0 ml-auto">expand_more</span>
              </button>
              <input type="number" step="0.25" min="0.25" max="4" value="${m.data.animSpeed || 1}" data-world-asset-spd="${i}" title="playback speed" class="w-9 px-1 py-0.5 rounded bg-black/50 border border-white/10 font-mono text-[8.5px] text-zinc-200 focus:outline-none shrink-0"/>
            </div>` : ''}
          </div>`;
        }).join('')
        : '<div class="px-2 py-1 font-mono text-[9.5px] text-zinc-500">No assets placed. ADD ASSET stands one on the ground — models with clips get a clip picker here.</div>';
      placed.querySelectorAll('[data-world-rmasset]').forEach(b =>
        b.addEventListener('click', () => worldRemoveAsset(Number(b.dataset.worldRmasset))));
      // THE CLIP PICKER: hover previews the clip on the placed asset, click
      // sets it, stand still stops it, the pencil edits the clip.
      placed.querySelectorAll('[data-world-asset-anim]').forEach(btn =>
        btn.addEventListener('click', () => {
          const m = worldPlacedMeshes[Number(btn.dataset.worldAssetAnim)];
          if (!m) return;
          const was = m.data.anim || '';
          openClipPicker({
            anchor: btn,
            clips: m.clips || {},
            current: was,
            projectName: m.name,
            projectId: m.pid,
            onPick: v => {
              m.data.anim = v;
              m.animT = 0;
              const inDoc = (world.assets || []).find(a => a.asset === m.pid && String(a.at) === String(m.data.at));
              if (inDoc) inDoc.anim = v;
              worldDirty = true;
              paintWorldPanel();
            },
            onHover: v => {
              m.data.anim = (v === null || v === undefined) ? was : v;
              if (v === null || v === undefined) m.data.anim = was;
              m.animT = 0;
            },
          });
        }));
      placed.querySelectorAll('[data-world-asset-spd]').forEach(inp =>
        inp.addEventListener('change', () => {
          const m = worldPlacedMeshes[Number(inp.dataset.worldAssetSpd)];
          if (!m) return;
          m.data.animSpeed = Math.max(0.25, Math.min(4, +inp.value || 1));
          const inDoc = (world.assets || []).find(a => a.asset === m.pid && String(a.at) === String(m.data.at));
          if (inDoc) inDoc.animSpeed = m.data.animSpeed;
          worldDirty = true;
        }));
      placed.querySelectorAll('[data-world-selasset]').forEach(b =>
        b.addEventListener('click', () => {
          const i = Number(b.dataset.worldSelasset);
          const m = worldPlacedMeshes[i];
          if (!m) return;
          worldPlacedMeshes.forEach((mm, k) => {
            mm.ring.material.opacity = k === i ? 0.85 : 0.0;
            mm.ring.material.color.setHex(k === i ? 0x38bdf8 : 0x64748b);
          });
        }));
    }
    const line = panel.querySelector('#world-stats-line');
    if (line && world) {
      const ng = Object.keys(world.groups || {}).length;
      const na = Object.keys(world.anims || {}).length;
      line.textContent = `${world.blocks.size.toLocaleString()} block(s) · canvas ${world.size.join('×')} · ${world.assets.length} asset(s)`
        + (ng ? ` · ${ng} group(s)${na ? `, ${na} moving` : ''}` : '')
        + (worldTexBrush ? ` · brush ${worldTexBrush}` : '')
        + (worldDirty ? ' · unsaved' : '');
    }
    paintWorldViewMode();     // the block count on the view row stays live
    // (2026.12.23-6) audit #8: the saved-list refetch is DEBOUNCED now -
    // this panel repaints many times a second while a load loop or a drag
    // runs, and every repaint used to POST /api/world and race to paint
    // the answer. scheduleWorldListRefresh() collapses the burst into one
    // fetch (and refreshWorldList itself skips the POST when the list is
    // fresh and unmutated).
    scheduleWorldListRefresh();
  }

  /** The GROUPS section: each group with its motion. Kind, amp, speed,
   *  phase - the same numbers the anim op carries, editable in place. */
  const WORLD_ANIM_KINDS_UI = ['wind', 'bob', 'spin', 'pulse', 'explode'];
  function paintWorldGroups() {
    const host = document.getElementById('world-groups');
    if (!host || !world) return;
    const groups = world.groups || {};
    const anims = world.anims || {};
    const names = Object.keys(groups);
    if (!names.length) {
      host.innerHTML = '<div class="font-mono text-[9px] text-zinc-600 leading-snug">No groups yet. Tool 6 (GROUP), drag over a tree or a wall, name it — then give it wind, bob, spin, pulse or an exploded view here.</div>';
      return;
    }
    host.innerHTML = names.map(nm => {
      const g = groups[nm], a = anims[nm] || null;
      const box = g.box || [0,0,0,0,0,0];
      return `<div class="flex flex-col gap-1 px-1.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.06]" data-world-group="${escapeHtml(nm)}">
        <div class="flex items-center gap-1 min-w-0">
          <span class="material-symbols-outlined text-[11px] ${a ? 'text-emerald-300' : 'text-zinc-500'} shrink-0">${a ? 'animation' : 'grid_view'}</span>
          <span class="font-mono text-[9.5px] text-zinc-200 truncate flex-1">${escapeHtml(nm)}</span>
          <span class="font-mono text-[8px] text-zinc-600 shrink-0">${box[3]-box[0]+1}x${box[4]-box[1]+1}x${box[5]-box[2]+1}</span>
          <button class="w-4 h-4 rounded hover:bg-red-500/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" data-world-grp-del="${escapeHtml(nm)}" title="Delete the group">
            <span class="material-symbols-outlined text-[10px]">close</span></button>
        </div>
        <div class="flex items-center gap-1">
          <select data-world-grp-kind="${escapeHtml(nm)}" class="flex-1 min-w-0 bg-black/50 border border-white/10 rounded px-1 py-0.5 font-mono text-[8.5px] text-zinc-200 focus:outline-none">
            <option value="">still</option>
            ${WORLD_ANIM_KINDS_UI.map(k => `<option value="${k}"${a && a.kind === k ? ' selected' : ''}>${k}</option>`).join('')}
          </select>
          <label class="font-mono text-[8px] text-zinc-500 shrink-0">amp</label>
          <input type="number" step="0.05" min="0" max="2" value="${a ? a.amp : 0.12}" data-world-grp-amp="${escapeHtml(nm)}" class="w-10 px-1 py-0.5 rounded bg-black/50 border border-white/10 font-mono text-[8.5px] text-zinc-200 focus:outline-none"/>
          <label class="font-mono text-[8px] text-zinc-500 shrink-0">spd</label>
          <input type="number" step="0.1" min="0" max="4" value="${a ? a.speed : 1.2}" data-world-grp-spd="${escapeHtml(nm)}" class="w-10 px-1 py-0.5 rounded bg-black/50 border border-white/10 font-mono text-[8.5px] text-zinc-200 focus:outline-none"/>
        </div>
      </div>`;
    }).join('');
    host.querySelectorAll('[data-world-grp-del]').forEach(b =>
      b.addEventListener('click', () => {
        const nm = b.dataset.worldGrpDel;
        delete world.groups[nm];
        delete world.anims[nm];
        worldDirty = true;
        worldRebuildBlocks();
      }));
    host.querySelectorAll('[data-world-grp-kind]').forEach(sel =>
      sel.addEventListener('change', () => {
        const nm = sel.dataset.worldGrpKind;
        if (!sel.value) { delete world.anims[nm]; }
        else {
          const prev = world.anims[nm] || {};
          world.anims[nm] = { kind: sel.value,
            amp: prev.amp != null ? prev.amp : 0.12,
            speed: prev.speed != null ? prev.speed : 1.2,
            phase: prev.phase || 0 };
        }
        worldDirty = true;
        worldRebuildBlocks();
        paintWorldGroups();
      }));
    host.querySelectorAll('[data-world-grp-amp]').forEach(inp =>
      inp.addEventListener('change', () => {
        const nm = inp.dataset.worldGrpAmp;
        if (world.anims[nm]) {
          world.anims[nm].amp = Math.max(0, Math.min(2, +inp.value || 0));
          worldDirty = true; worldRebuildBlocks();
        }
      }));
    host.querySelectorAll('[data-world-grp-spd]').forEach(inp =>
      inp.addEventListener('change', () => {
        const nm = inp.dataset.worldGrpSpd;
        if (world.anims[nm]) {
          world.anims[nm].speed = Math.max(0, Math.min(4, +inp.value || 1));
          worldDirty = true;
        }
      }));
  }

  /* (2026.12.23-6) audit #8: THE SAVED-LIST DOOR IS DEBOUNCED AND
   * VERSIONED. refreshWorldList used to POST /api/world on EVERY panel
   * paint - a load loop with 20 assets fired 20+ fetches, and an answer
   * that came back late painted a list that was already stale. Now:
   *   - scheduleWorldListRefresh() collapses a burst of paints into one
   *     fetch 250ms after the last call (paintWorldPanel uses it);
   *   - the fetch carries a sequence number: only the newest response
   *     is allowed to paint, so overlapping answers cannot regress the
   *     list;
   *   - the list is CACHED, and a repaint within 2s of a fresh, unmutated
   *     fetch filters the cache instead of refetching. Save/delete set the
   *     dirty flag so their repaint can never be skipped.
   * The REFRESH button and the search box keep their own doors: the
   * button forces a real fetch, the search only refilters the cache. */
  let _worldListCache = null;        // the last fetched [world rows]
  let _worldListFetchedAt = 0;
  let _worldListDirty = true;        // set by save/delete; starts dirty
  let _worldListSeq = 0;             // request generation - latest wins
  let _worldListTimer = null;

  function scheduleWorldListRefresh(delay = 250) {
    clearTimeout(_worldListTimer);
    _worldListTimer = setTimeout(() => refreshWorldList(), delay);
  }

  /** Refilter without refetching: the search box narrows what is already
   *  known; a keystroke must never become a POST. */
  function refilterWorldList() {
    if (_worldListCache) paintWorldList(_worldListCache);
    else scheduleWorldListRefresh(0);
  }

  function paintWorldList(worlds) {
    const host = document.getElementById('world-list');
    if (!host) return;
    const countEl = document.getElementById('world-list-count');
    if (countEl) countEl.textContent = String(worlds.length);
    const q = (document.getElementById('world-list-search') || {}).value || '';
    const needle = q.trim().toLowerCase();
    const shown = needle ? worlds.filter(w => (w.name || '').toLowerCase().includes(needle)) : worlds;
    if (!worlds.length) {
      host.innerHTML = '<div class="px-1 font-mono text-[9px] text-zinc-600">No saved worlds yet. NEW makes one; SAVE keeps it; the AI doors build one from JSON.</div>';
      return;
    }
    if (!shown.length) {
      host.innerHTML = `<div class="px-1 font-mono text-[9px] text-zinc-600">No saved world matches \u201c${escapeHtml(q)}\u201d.</div>`;
      return;
    }
    host.innerHTML = shown.map(w => `
      <div class="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-white/[0.04] mb-1">
        <button class="flex-1 text-left font-mono text-[10px] text-zinc-200 hover:text-white truncate tactile-btn" data-world-load="${w.id}" title="Load this world onto the canvas">
          ${escapeHtml(w.name)} <span class="text-zinc-600">${w.blocks}b ${w.assets}a</span></button>
        <button class="w-5 h-5 rounded-md hover:bg-red-500/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" data-world-del="${w.id}" title="Delete">
          <span class="material-symbols-outlined text-[12px]">delete</span></button>
      </div>`).join('');
    host.querySelectorAll('[data-world-load]').forEach(b =>
      b.addEventListener('click', () => worldLoad(b.dataset.worldLoad)));
    host.querySelectorAll('[data-world-del]').forEach(b =>
      b.addEventListener('click', async () => {
        const go = await askConfirm({ title: 'DELETE THIS WORLD?',
          body: 'The blocks and placements go with it.', danger: true, confirmLabel: 'DELETE' });
        if (!go) return;
        try {
          await apiCall('/api/world', { method: 'POST',
            body: JSON.stringify({ action: 'delete', id: b.dataset.worldDel }) });
          // (2026.12.23-6) the row is gone on the server - the next list
          // paint must be a real fetch, never a filtered cache.
          _worldListDirty = true;
          _worldListCache = null;
          if (world && world.id === b.dataset.worldDel) { world.id = ''; worldDirty = true; }
          paintWorldPanel();          // stats line + the rest of the panel
          refreshWorldList(true);     // the list itself, right now
        } catch (err) { toast('DELETE FAILED', err.message, 'err'); }
      }));
  }

  /** The door itself. force: a real fetch even when the cache is fresh
   *  (the REFRESH button, and the paths that mutated the list). */
  async function refreshWorldList(force) {
    const host = document.getElementById('world-list');
    if (!host) return;
    const fresh = _worldListCache && !_worldListDirty
      && (Date.now() - _worldListFetchedAt) < 2000;
    if (fresh && !force) { paintWorldList(_worldListCache); return; }
    const mySeq = ++_worldListSeq;
    let worlds = [];
    try {
      worlds = (await apiCall('/api/world', { method: 'POST', body: '{"action":"list"}' })).worlds || [];
    } catch { return; }
    if (mySeq !== _worldListSeq) return;   // a newer request owns the paint
    _worldListCache = worlds;
    _worldListFetchedAt = Date.now();
    _worldListDirty = false;
    paintWorldList(worlds);
  }

  /** The asset picker: the scene picker's grid, aimed at the world. */
  async function openWorldAssetPicker() {
    // Reuse the scene picker's modal but place into the world.
    const all = Object.values(state.projects)
      .filter(p => !['texture'].includes(resolvedTrack(p)))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!all.length) { toast('NOTHING TO PLACE', 'No model, prop or structure assets yet.', 'warn'); return; }
    await openSceneAssetPicker();
    // Redirect its click handler for this opening: the picker calls
    // addAssetToScene; we want the world. One flag, checked there.
    window._worldPickerArmed = true;
  }
