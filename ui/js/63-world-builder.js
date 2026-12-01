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
  let worldTool = 'place';           // place | erase | paint | pick | fill
  let worldForm = 'cube';
  let worldMat = 'grass';
  let worldOri = 0;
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

  /** Emit every piece of one form, yawed by ori, into per-material arrays. */
  function worldEmitForm(out, form, ori, mat4cell, col) {
    const spec = WORLD_FORMS[form] || WORLD_FORMS.cube;
    (spec.boxes || []).forEach(b => worldBoxPieces(out, b, mat4cell, col));
    if (spec.wedge) worldWedgePieces(out, spec.wedge, mat4cell, col);
    if (spec.pyramid) worldPyramidPieces(out, spec.pyramid, mat4cell, col);
  }

  /* ------------------------------------------------------------------ *
   * Rebuild: one merged mesh per material.
   * ------------------------------------------------------------------ */
  function worldRebuildBlocks() {
    if (!worldBlocksGroup) return;
    while (worldBlocksGroup.children.length) {
      const c = worldBlocksGroup.children.pop();
      worldBlocksGroup.remove(c);
      if (c.geometry) c.geometry.dispose();
      if (c.material) c.material.dispose();
    }
    if (!world) return;
    const mats = world.materials || {};
    const byMat = {};
    world.blocks.forEach((cell, key) => {
      const m = cell.mat || 'stone';
      (byMat[m] = byMat[m] || { P: [], N: [], C: [] });
      const yaw = worldYawMatrix(cell.ori || 0);
      const [x, y, z] = key.split(',').map(Number);
      const col = new THREE.Color(mats[m] || '#8A8F98');
      worldEmitForm(byMat[m], cell.form, cell.ori || 0,
        (px, py, pz) => {
          const [rx, ry, rz] = yaw(px - .5, py - .5, pz - .5);
          return [x + rx + .5, y + ry, z + rz + .5];
        }, col);
    });
    Object.entries(byMat).forEach(([name, a]) => {
      if (!a.P.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(a.P, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(a.N, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(a.C, 3));
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
      mesh.userData.worldMat = name;
      worldBlocksGroup.add(mesh);
    });
    paintWorldPanel();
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
             size: size || [48, 24, 48],
             sun: { az: 45, el: 55, sky: 1.0, exposure: 1.15 },
             materials: {
               grass: '#5FA052', dirt: '#7A5A3A', stone: '#8A8F98', sand: '#D9C98A',
               wood: '#9A7248', planks: '#B08A56', brick: '#A0524A', metal: '#9AA6B2',
               glass: '#BFE3E8', snow: '#E8EEF2', water: '#4A7EC0', lamp: '#FFD9A0',
               slate: '#4A5058', moss: '#5A7A4A' },
             blocks: new Map(), assets: [] };
  }

  function setWorldMode(on) {
    if (on === worldModeOn) return;
    if (!HAS3D) { toast('3D STAGE OFF', 'The world builder needs the live viewport.', 'warn'); return; }
    worldModeOn = on;
    window.__worldModeOn = on;
    if (on) {
      if (sceneModeOn) setSceneMode(false);
      assetRoot.visible = false;
      worldRoot = worldRoot || new THREE.Group();
      worldBlocksGroup = worldBlocksGroup || new THREE.Group();
      worldAssetsGroup = worldAssetsGroup || new THREE.Group();
      worldRoot.add(worldBlocksGroup); worldRoot.add(worldAssetsGroup);
      scene.add(worldRoot);
      if (!world) world = blankWorld();
      buildGrid(world.size[0]);
      worldRebuildBlocks();
      applyWorldSun();
      frameWorld();
      document.getElementById('world-panel')?.classList.remove('hidden');
      document.getElementById('world-panel')?.classList.add('flex');
      document.getElementById('scene-panel')?.classList.add('hidden');
      document.getElementById('scene-panel')?.classList.remove('flex');
      toast('WORLD MODE', 'Click to place, right-click to erase, R to rotate. Fill a ground first.', 'ok');
    } else {
      document.getElementById('world-panel')?.classList.add('hidden');
      document.getElementById('world-panel')?.classList.remove('flex');
      hideWorldGhost();
      if (worldRoot) scene.remove(worldRoot);
      assetRoot.visible = true;
      buildGrid(50);
      modelRadius = 20;
      fitStudioRig();
      rebuildStage();
    }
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
    // Assets standing in the world are solid ground too.
    if (worldAssetsGroup && worldAssetsGroup.children.length) {
      const hits = rc.intersectObjects(worldAssetsGroup.children, true);
      if (hits.length) {
        const h = hits[0];
        const p = h.point, n = h.face ? h.face.normal : new THREE.Vector3(0, 1, 0);
        return { cell: [Math.floor(p.x), Math.floor(p.y - 0.01), Math.floor(p.z)],
                 placeAt: [Math.floor(p.x), Math.floor(p.y + 0.99), Math.floor(p.z)],
                 normal: [n.x, n.y, n.z] };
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

  function worldKey(x, y, z) { return `${x},${y},${z}`; }

  /* The ghost: where the next block lands, green when it fits, red out
   * of bounds. A placement you cannot see is a placement you cannot
   * correct. */
  function ensureWorldGhost() {
    if (worldGhost) return worldGhost;
    const geo = new THREE.BoxGeometry(1.02, 1.02, 1.02);
    const mat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.32 });
    worldGhost = new THREE.Mesh(geo, mat);
    worldGhost.visible = false;
    worldRoot.add(worldGhost);
    return worldGhost;
  }
  function hideWorldGhost() { if (worldGhost) worldGhost.visible = false; }

  function updateWorldGhost() {
    if (!worldModeOn || !worldTarget) { hideWorldGhost(); return; }
    const g = ensureWorldGhost();
    const at = worldTool === 'erase' ? worldTarget.cell : worldTarget.placeAt;
    const [x, y, z] = at;
    g.position.set(x + 0.5, y + 0.5, z + 0.5);
    const ok = worldTool === 'erase'
      ? world.blocks.has(worldKey(x, y, z))
      : worldInBounds(x, y, z);
    g.material.color.setHex(ok ? (worldTool === 'erase' ? 0xef4444 : 0x10b981) : 0xf59e0b);
    g.visible = true;
  }

  /* ------------------------------------------------------------------ *
   * Edits. Every edit pushes its inverse, so ctrl+Z walks back through
   * exactly what the hand (or a paste) did.
   * ------------------------------------------------------------------ */
  function worldSetBlock(x, y, z, form, mat, ori, quiet) {
    const key = worldKey(x, y, z);
    const prev = world.blocks.get(key) || null;
    world.blocks.set(key, { form, mat, ori });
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
    const [x, y, z] = at;
    if (worldTool === 'place') {
      if (!worldInBounds(x, y, z)) { toast('OUT OF BOUNDS', `The canvas is ${world.size.join(' x ')}; raise it in the panel.`, 'warn'); return; }
      worldSetBlock(x, y, z, worldForm, worldMat, worldOri);
      worldQueueRebuild();
    } else if (worldTool === 'erase') {
      worldEraseBlock(x, y, z);
      worldQueueRebuild();
    } else if (worldTool === 'paint') {
      const cell = world.blocks.get(worldKey(x, y, z));
      if (cell) { cell.mat = worldMat; worldDirty = true; worldQueueRebuild(); }
      else toast('NOTHING TO PAINT', 'PAINT recolours a block that is already there.', 'warn');
    } else if (worldTool === 'pick') {
      const cell = world.blocks.get(worldKey(x, y, z));
      if (cell) {
        worldForm = cell.form; worldMat = cell.mat; worldOri = cell.ori || 0;
        paintWorldPanel();
        toast('PICKED', `${cell.form} / ${cell.mat} / ori ${cell.ori || 0}`, 'ok');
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
        world.blocks.set(key, { form: worldForm, mat: worldMat, ori: worldOri });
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
   * ------------------------------------------------------------------ */
  (function wireWorldPointer() {
    if (!renderer) return;
    const el = renderer.domElement;
    el.addEventListener('pointermove', ev => {
      if (!worldModeOn) return;
      worldTarget = worldRaycast(ev);
      if (worldDragStart && worldTarget) updateFillPreview(worldDragStart, worldTarget);
      else updateWorldGhost();
    });
    el.addEventListener('pointerleave', () => { if (worldModeOn) { worldTarget = null; hideWorldGhost(); } });
    el.addEventListener('pointerdown', ev => {
      if (!worldModeOn || ev.button !== 0) return;
      if (!worldTarget) worldTarget = worldRaycast(ev);
      if (!worldTarget) return;
      if (worldTool === 'fill' || worldTool === 'erase' && ev.shiftKey) {
        worldDragStart = worldTool === 'fill' ? worldTarget.placeAt : worldTarget.cell;
        el.setPointerCapture(ev.pointerId);
      } else {
        worldApplyTool(ev);
      }
    });
    el.addEventListener('pointerup', ev => {
      if (!worldModeOn || !worldDragStart) return;
      const end = worldTarget || worldRaycast(ev);
      if (end) {
        const a = worldDragStart;
        const b = worldTool === 'fill' ? end.placeAt : end.cell;
        const n = worldTool === 'fill' ? worldFillRect(a, b) : worldEraseRect(a, b);
        if (n) toast(worldTool === 'fill' ? 'FILLED' : 'ERASED', `${n} block(s)`, 'ok');
      }
      worldDragStart = null;
      hideFillPreview();
    });
    el.addEventListener('contextmenu', ev => {
      if (!worldModeOn) return;
      ev.preventDefault();
      if (worldTarget) {
        const [x, y, z] = worldTarget.cell;
        worldEraseBlock(x, y, z);
        worldQueueRebuild();
      }
    });
    // The fill rectangle, drawn live while dragging.
    function updateFillPreview(a, t) {
      const b = worldTool === 'fill' ? t.placeAt : t.cell;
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

  /* Keys: R rotates, 1-5 pick tools, ctrl+Z undoes a block edit. */
  window.addEventListener('keydown', ev => {
    if (!worldModeOn) return;
    const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (typing) return;
    if (ev.key.toLowerCase() === 'r') {
      worldOri = (worldOri + 1) % (WORLD_FORM_ORIS[worldForm] || 4);
      paintWorldPanel();
    } else if (['1', '2', '3', '4', '5'].includes(ev.key)) {
      const tools = ['place', 'erase', 'paint', 'pick', 'fill'];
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
   * ------------------------------------------------------------------ */
  async function worldAddAsset(pid, at) {
    const p = state.projects[pid];
    if (!p) return;
    await ensureProjectLoaded(pid);
    const proj = state.projects[pid];
    const head = (proj.commits || []).find(c => c.id === proj.headCommitId)
      || (proj.commits || []).slice(-1)[0];
    if (!head) { toast('NO REVISION', `${proj.name} has nothing to place yet.`, 'warn'); return; }
    if (head.status !== 'PASS') { toast('DOES NOT COMPILE', `${proj.name}'s head revision failed - fix it first.`, 'warn'); return; }
    let payload = null;
    try {
      payload = await apiCall(`/api/mesh/${encodeURIComponent(pid)}/${encodeURIComponent(head.id)}`);
    } catch (err) { toast('MESH FAILED', err.message, 'err'); return; }
    if (!payload || !payload.ok || !payload.positions || !payload.positions.length) {
      toast('NOT PLACEABLE', `${proj.name} has no geometry to place.`, 'warn'); return;
    }
    const built = meshGroupFromPayload(payload, { wireframe: false, edges: false });
    const grp = new THREE.Group();
    grp.add(built.grp);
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
    const data = { asset: pid, name: proj.name, at: [pos[0], pos[1], pos[2]], rotY: 0, scale: 1 };
    worldPlacedMeshes.push({ pid, name: proj.name, grp, ring, radius: built.radius, data });
    world.assets.push(data);
    worldDirty = true;
    paintWorldPanel();
    toast('PLACED IN WORLD', `${proj.name} — drag it on the ground to move it.`, 'ok');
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
             sun: world.sun, materials: world.materials,
             blocks, assets: world.assets };
  }

  async function worldSave() {
    try {
      const r = await apiCall('/api/world', { method: 'POST',
        body: JSON.stringify({ action: 'save', id: world.id || '', name: world.name,
                               world: worldDocPayload() }) });
      world.id = r.id;
      worldDirty = false;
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
      world.materials = w.materials || world.materials;
      world.assets = (w.assets || []).slice();
      world.blocks = new Map(Object.entries(w.blocks || {}));
      while (worldPlacedMeshes.length) worldRemoveAsset(0);
      buildGrid(world.size[0]);
      worldRebuildBlocks();
      applyWorldSun();
      frameWorld();
      // Stand the assets back up (head revisions, live geometry).
      for (const a of world.assets) {
        if (state.projects[a.asset]) await worldAddAsset(a.asset, a.at);
      }
      worldDirty = false;
      paintWorldPanel();
      toast('WORLD LOADED', `${world.name} · ${world.blocks.size} block(s)`, 'ok');
    } catch (err) { toast('LOAD FAILED', err.message, 'err'); }
  }

  async function worldNew() {
    const name = await askText({ title: 'NEW WORLD', label: 'world name',
      help: 'A fresh canvas. 1 block = 1 metre.', value: 'my world' });
    if (!name || !name.trim()) return;
    const size = await askText({ title: 'CANVAS SIZE', label: 'x, y, z',
      help: 'Up to 192 x 96 x 192. Bigger costs memory, not money.',
      value: `${world.size[0]}, ${world.size[1]}, ${world.size[2]}` });
    if (size === null) return;
    const parts = String(size).split(',').map(v => parseInt(v, 10));
    const sz = parts.length === 3 && parts.every(v => v >= 8)
      ? [Math.min(192, parts[0]), Math.min(96, parts[1]), Math.min(192, parts[2])] : world.size;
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

  /** PASTE OPS: the AI's door. Preview, then apply - never blind. */
  async function worldPasteOps() {
    const txt = await askText({ title: 'PASTE WORLD JSON',
      label: 'a db.world.ops.v1 document',
      help: 'The world prompt teaches the shape. PREVIEW first, then APPLY.' });
    if (!txt || !txt.trim()) return;
    let doc = null;
    try {
      const m = txt.match(/\{[\s\S]*\}/);
      doc = JSON.parse(m ? m[0] : txt);
    } catch (err) { toast('NOT JSON', err.message, 'err'); return; }
    try {
      const prev = await withBusy('CHECKING THE OPS…', () => apiCall('/api/world/apply', {
        method: 'POST', body: JSON.stringify({ ...doc, apply: false }) }));
      const n = prev.changes || 0;
      const rep = (prev.report || []).slice(0, 6).join('\n');
      askConfirm({
        title: 'APPLY THE WORLD OPS?',
        body: `${n} change(s) to ${prev.name}.\n${rep}`,
        confirmLabel: 'APPLY',
      }).then(async go => {
        if (!go) return;
        const r = await withBusy('APPLYING…', () => apiCall('/api/world/apply', {
          method: 'POST', body: JSON.stringify({ ...doc, apply: true }) }));
        await worldLoad(r.name);
        toast('WORLD OPS APPLIED', `${r.changes} change(s)`, 'ok');
      });
    } catch (err) { toast('OPS REJECTED', err.message, 'err'); }
  }

  async function worldCopyJson() {
    try {
      const txt = JSON.stringify(worldDocPayload(), null, 2);
      await navigator.clipboard.writeText(txt);
      toast('WORLD JSON COPIED', `${txt.length.toLocaleString()} chars — paste it to your AI to edit and send back ops.`, 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  async function worldCopyPrompt() {
    try {
      const r = await apiCall('/api/world/prompt', { method: 'POST', body: '{}' });
      await navigator.clipboard.writeText(r.prompt || '');
      toast('WORLD PROMPT COPIED', 'It teaches the ops format with your real asset names.', 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  /* ------------------------------------------------------------------ *
   * The panel: tools, forms, materials, worlds, the JSON doors.
   * ------------------------------------------------------------------ */
  const WORLD_TOOLS = [
    ['place', 'add_box', 'PLACE', 'Click a face to put the current block against it (1)'],
    ['erase', 'delete', 'ERASE', 'Click a block to remove it; shift-drag erases a rectangle (2)'],
    ['paint', 'format_paint', 'PAINT', 'Recolour a block that is already there (3)'],
    ['pick', 'colorize', 'PICK', 'Take the form and material of a block (4)'],
    ['fill', 'gradient', 'FILL', 'Press-drag-release a rectangle on one layer (5)'],
  ];

  (function createWorldPanel() {
    if (document.getElementById('world-panel')) return;
    const panel = document.createElement('div');
    panel.id = 'world-panel';
    panel.className = 'hidden absolute left-6 top-24 z-20 flex-col gap-2 p-3.5 rounded-[22px] glass-pod-panel w-[268px] max-h-[calc(100vh-200px)] overflow-y-auto';
    panel.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[15px] text-sky-300">deployed_code</span>
        <span class="font-mono text-[11px] font-bold text-white uppercase tracking-wider">World</span>
        <span class="font-mono text-[9px] text-zinc-500 truncate flex-1" id="world-name-label"></span>
        <button id="world-exit" class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-300 tactile-btn">EXIT</button>
      </div>
      <div class="flex items-center gap-1" id="world-tools"></div>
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
      <div class="flex items-center gap-1.5">
        <button id="world-add-asset" class="flex-1 px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn">ADD ASSET</button>
        <button id="world-undo" class="px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn" title="Undo the last block edit (ctrl+Z)">UNDO</button>
      </div>
      <div class="flex flex-col gap-1 max-h-36 overflow-y-auto pr-0.5" id="world-placed"></div>
      <div class="pt-1.5 border-t border-white/[0.08] grid grid-cols-2 gap-1.5">
        <button id="world-new" class="px-2 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-200 tactile-btn">NEW</button>
        <button id="world-save" class="px-2 py-1.5 rounded-xl bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/30 font-mono text-[10px] font-bold text-sky-200 tactile-btn">SAVE</button>
      </div>
      <div class="flex flex-col gap-1 max-h-32 overflow-y-auto pr-0.5" id="world-list"></div>
      <div class="pt-1.5 border-t border-white/[0.08] grid grid-cols-3 gap-1">
        <button id="world-prompt" class="px-1.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" title="The prompt that teaches the world ops format">PROMPT</button>
        <button id="world-paste" class="px-1.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" title="Paste a db.world.ops.v1 document">PASTE</button>
        <button id="world-copy" class="px-1.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" title="Copy this world as one JSON document">COPY</button>
      </div>
      <div class="font-mono text-[9px] text-zinc-500 leading-snug" id="world-stats-line"></div>`;
    document.body.appendChild(panel);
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
  })();

  function paintWorldPanel() {
    const panel = document.getElementById('world-panel');
    if (!panel) return;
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
      b.textContent = b.dataset.worldForm.replace('_', '_');
      b.className = `px-1 py-0.5 rounded font-mono text-[8px] font-semibold border tactile-btn truncate ${
        on ? 'bg-sky-400/25 text-sky-100 border-sky-400/40' : 'bg-white/[0.05] text-zinc-400 border-white/10 hover:bg-white/[0.12]'}`;
    });
    const matsHost = panel.querySelector('#world-mats');
    if (matsHost) {
      matsHost.innerHTML = Object.entries(world.materials || {}).map(([name, hex]) =>
        `<button data-world-mat="${name}" title="${name} ${hex}" class="flex items-center gap-1 px-1.5 py-0.5 rounded-full border tactile-btn">
           <span class="w-2.5 h-2.5 rounded-full" style="background:${hex}"></span>
           <span class="font-mono text-[8px]">${name}</span></button>`).join('');
      matsHost.querySelectorAll('[data-world-mat]').forEach(b =>
        b.addEventListener('click', () => { worldMat = b.dataset.worldMat; paintWorldPanel(); }));
    }
    panel.querySelector('#world-ori-label').textContent =
      `ori ${worldOri} of ${WORLD_FORM_ORIS[worldForm] || 4} · R to turn`;
    panel.querySelector('#world-name-label').textContent =
      (world ? world.name : '') + (worldDirty ? ' •' : '');
    const placed = panel.querySelector('#world-placed');
    if (placed) {
      placed.innerHTML = worldPlacedMeshes.length
        ? worldPlacedMeshes.map((m, i) => `
          <div class="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-white/[0.04] mb-1">
            <button class="flex-1 text-left font-mono text-[10px] text-zinc-200 hover:text-white truncate tactile-btn" data-world-selasset="${i}">${escapeHtml(m.name)}</button>
            <button class="w-5 h-5 rounded-md hover:bg-red-500/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" data-world-rmasset="${i}" title="Remove">
              <span class="material-symbols-outlined text-[12px]">close</span></button>
          </div>`).join('')
        : '<div class="px-2 py-1 font-mono text-[9.5px] text-zinc-500">No assets placed. ADD ASSET stands one on the ground.</div>';
      placed.querySelectorAll('[data-world-rmasset]').forEach(b =>
        b.addEventListener('click', () => worldRemoveAsset(Number(b.dataset.worldRmasset))));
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
      line.textContent = `${world.blocks.size.toLocaleString()} block(s) · canvas ${world.size.join('×')} · ${world.assets.length} asset(s)`
        + (worldDirty ? ' · unsaved' : '');
    }
    refreshWorldList();
  }

  async function refreshWorldList() {
    const host = document.getElementById('world-list');
    if (!host) return;
    let worlds = [];
    try { worlds = (await apiCall('/api/world', { method: 'POST', body: '{"action":"list"}' })).worlds || []; }
    catch { return; }
    if (!worlds.length) {
      host.innerHTML = '<div class="px-1 font-mono text-[9px] text-zinc-600">No saved worlds yet.</div>';
      return;
    }
    host.innerHTML = worlds.map(w => `
      <div class="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-white/[0.04] mb-1">
        <button class="flex-1 text-left font-mono text-[10px] text-zinc-200 hover:text-white truncate tactile-btn" data-world-load="${w.id}">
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
          if (world && world.id === b.dataset.worldDel) { world.id = ''; worldDirty = true; }
          paintWorldPanel();
        } catch (err) { toast('DELETE FAILED', err.message, 'err'); }
      }));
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
