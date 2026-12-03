/* =====================================================================
 * DesignBridge Studio - 65-texture-shapes.js
 * TEXTURE DISPLAY SHAPES - what a texture is previewed ON.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * TEXTURE DISPLAY SHAPES
   *
   * A texture used to preview on exactly one thing: a 14-unit cube with
   * the tile repeated 3x. That answers "what does the tile look like"
   * and nothing else - the questions a texture actually has to answer
   * are "how does it read on a HALF SLAB / a STAIR / one EIGHTH of a
   * block", because that is where tiling and cut-offs go wrong.
   *
   * So the display shape is a CHOICE, from a catalogue:
   *
   *   - the BUILT-IN shapes below are the standard cuts of one block
   *     (cube, half slab, quarter plate, the 1/8 sub-cube, stair,
   *     column, flat panel), each a list of boxes on the 1/8 grid - the
   *     same grid the one-block-shape mode authors on;
   *   - every LIBRARY asset whose one-block-shape switch is on joins the
   *     list automatically (GET /api/blockshape/assets), so each new
   *     shape the library gains is a new display option with no code.
   *
   * The texture is laid on at a FIXED DENSITY, exactly as the block-shape
   * contract teaches: one tile per block face, and a box that is half a
   * block tall shows the matching half of the tile. The grain never
   * stretches.
   * =================================================================== */

  /* Each shape: { id, label, hint, boxes: [[x0,y0,z0, x1,y1,z1], ...] }
   * in EIGHTHS of one block (0..8), y up, origin at the block's corner. */
  const TEX_SHAPES = [
    { id: 'cube',    label: 'CUBE',    hint: 'The whole block, one tile per face',
      boxes: [[0,0,0, 8,8,8]] },
    { id: 'slab',    label: 'HALF SLAB', hint: 'The bottom half - shows the lower half of the tile',
      boxes: [[0,0,0, 8,4,8]] },
    { id: 'plate',   label: 'QUARTER PLATE', hint: 'A thin plate - a narrow strip of the tile',
      boxes: [[0,0,0, 8,2,8]] },
    { id: 'eighth',  label: '1/8 CUBE', hint: 'One eighth of the block - the sub-cube cut',
      boxes: [[0,0,0, 4,4,4]] },
    { id: 'stair',   label: 'STAIR',   hint: 'Two boxes - how the tile reads across a step',
      boxes: [[0,0,0, 8,4,8], [0,4,0, 4,8,8]] },
    { id: 'column',  label: 'COLUMN',  hint: 'A square pillar - the tile wrapped four around',
      boxes: [[3,0,3, 5,8,5]] },
    { id: 'panel',   label: 'PANEL',   hint: 'A flat vertical panel facing you',
      boxes: [[0,0,0, 8,8,1]] },
  ];

  const TEX_SHAPE_UNIT = 1.75;    // one eighth of the 14-unit display block
  const TEX_SHAPE_BLOCK = 14;     // the display block, same size the cube used

  let texShapeLib = [];           // library block shapes, for the picker
  let _lastTexturePayload = null; // so switching shapes costs no refetch

  function texShapeId() {
    const id = state.settings.texShape || 'cube';
    return id;
  }

  async function loadTextureShapeLib() {
    if (!API.LIVE) { texShapeLib = []; return; }
    try {
      const r = await apiCall('/api/blockshape/assets', { method: 'GET' }, true);
      texShapeLib = (r && r.shapes) || [];
    } catch { texShapeLib = []; }
  }

  /* ------------------------------------------------------------------ *
   * The builder. One material per FACE per box: a box that spans half
   * the block samples exactly the matching half of the tile, on every
   * face, which is what "fixed density" means. Faces whose region is
   * thinner than the whole tile still show their own strip, never a
   * squashed whole tile.
   * ------------------------------------------------------------------ */
  function _faceRegion(box, face) {
    const [x0, y0, z0, x1, y1, z1] = box;
    const e = 8;
    switch (face) {
      case 'px': case 'nx': return [z0 / e, y0 / e, (z1 - z0) / e, (y1 - y0) / e];
      case 'py': case 'ny': return [x0 / e, z0 / e, (x1 - x0) / e, (z1 - z0) / e];
      default:              return [x0 / e, y0 / e, (x1 - x0) / e, (y1 - y0) / e];  // pz/nz
    }
  }

  function buildTextureDisplay(url, shapeId) {
    const grp = new THREE.Group();
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    // One load per face, NOT clone(): a clone shares nothing with a
    // texture whose image is still in flight (clone() copies the
    // undefined image), so every cloned face renders blank. Same URL for
    // every face means one network request; each Texture owns its image.
    const faceTex = () => {
      const t = loader.load(url + '?t=' + Date.now(), () => {
        if (HAS3D && renderer) renderer.render(scene, camera);
      });
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    };

    const shape = TEX_SHAPES.find(s => s.id === shapeId) || TEX_SHAPES[0];
    let maxR = 0, cy = 0;
    shape.boxes.forEach(box => {
      const [x0, y0, z0, x1, y1, z1] = box;
      const w = (x1 - x0) * TEX_SHAPE_UNIT, h = (y1 - y0) * TEX_SHAPE_UNIT,
            d = (z1 - z0) * TEX_SHAPE_UNIT;
      const geo = new THREE.BoxGeometry(w, h, d);
      // BoxGeometry group order: +X, -X, +Y, -Y, +Z, -Z.
      const faces = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
      const mats = faces.map(f => {
        const [u0, v0, ru, rv] = _faceRegion(box, f);
        const tex = faceTex();
        tex.repeat.set(Math.max(ru, 0.02), Math.max(rv, 0.02));
        tex.offset.set(u0, v0);
        return new THREE.MeshStandardMaterial({
          map: tex, roughness: 0.65, metalness: 0.25, wireframe,
        });
      });
      const mesh = new THREE.Mesh(geo, mats);
      mesh.position.set((x0 * TEX_SHAPE_UNIT) + w / 2,
                        (y0 * TEX_SHAPE_UNIT) + h / 2,
                        (z0 * TEX_SHAPE_UNIT) + d / 2);
      mesh.userData.edges = null;
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo, 20),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 }));
      mesh.add(edges);
      mesh.userData.edges = edges;
      mesh.userData.edgeSig = -1;
      grp.add(mesh);
      maxR = Math.max(maxR, Math.hypot(w, h, d) / 2);
      cy = Math.max(cy, (y0 * TEX_SHAPE_UNIT) + h / 2);
    });
    if (showEdges) grp.traverse(o => { if (o.userData && o.userData.edges) o.userData.edges.visible = true; });
    modelRadius = Math.max(maxR * 2, TEX_SHAPE_BLOCK * 0.9);
    modelCentreY = cy;
    partMeshes = {};
    return grp;
  }

  /* A library block shape as the display form: its own geometry, the
   * texture on every face at the same fixed density. This is the
   * extensible half - new one-block shapes appear here on their own. */
  async function buildTextureOnLibraryShape(url, assetId) {
    const p = state.projects[assetId];
    if (!p) return buildTextureDisplay(url, 'cube');
    const head = p.headCommitId || '';
    const payload = await apiCall(`/api/mesh/${encodeURIComponent(p.id)}/${encodeURIComponent(head)}`);
    if (!payload || !payload.ok || !payload.positions || !payload.positions.length) {
      return buildTextureDisplay(url, 'cube');
    }
    const grp = await buildRealMesh(payload);
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const tex = loader.load(url + '?t=' + Date.now());
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    // The texture replaces every material: this is a display form, not
    // the shape's own colour scheme.
    grp.traverse(o => {
      if (o.isMesh) o.material = new THREE.MeshStandardMaterial({
        map: tex, roughness: 0.65, metalness: 0.25, wireframe,
      });
    });
    return grp;
  }

  /* ------------------------------------------------------------------ *
   * The picker row. Rendered into the VIEW pod, which used to hide
   * entirely for a texture: a texture has no sun and no interior, so
   * there was "nothing to show" - but there is one real question (what
   * shape is it on?) and now an answer.
   * ------------------------------------------------------------------ */
  function renderTextureShapeBar() {
    const row = document.getElementById('sb-shape-row');
    if (!row) return;
    const kind = (state.mesh && state.mesh.kind) || '';
    const isTex = kind === 'texture' && state.mesh && state.mesh.ok;
    row.classList.toggle('hidden', !isTex);
    row.classList.toggle('flex', !!isTex);
    if (!isTex) return;
    const cur = texShapeId();
    const chips = TEX_SHAPES.map(s => `
      <button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
        cur === s.id ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
      }" data-texshape="${s.id}" title="${escapeHtml(s.hint)}">${escapeHtml(s.label)}</button>`).join('');
    const libChips = (texShapeLib || []).slice(0, 12).map(s => `
      <button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn max-w-[9rem] truncate ${
        cur === 'lib:' + s.id ? 'bg-amber-300 text-zinc-950 border-amber-300' : 'bg-amber-400/[0.08] text-amber-200 border-amber-300/25 hover:bg-amber-400/20'
      }" data-texshape="lib:${escapeHtml(s.id)}" title="The library block shape ${escapeHtml(s.name)} - your own shape as the display form">
        <span class="material-symbols-outlined text-[10px] align-[-2px] mr-0.5">deployed_code</span>${escapeHtml(s.name)}</button>`).join('');
    row.innerHTML = `
      <div class="flex flex-wrap items-center gap-1">${chips}</div>
      ${libChips ? `<div class="flex flex-wrap items-center gap-1 pt-1 border-t border-white/[0.06]">${libChips}</div>` : ''}`;
    row.querySelectorAll('[data-texshape]').forEach(b =>
      b.addEventListener('click', () => {
        syncSettings({ texShape: b.dataset.texshape });
        rebuildTextureDisplay();
      }));
  }

  /** Re-show the texture on the newly chosen shape without a refetch -
   * the payload is already in hand; only the display form changes. */
  async function rebuildTextureDisplay() {
    const payload = _lastTexturePayload;
    if (!payload || !payload.ok || payload.kind !== 'texture') { renderTextureShapeBar(); return; }
    if (!HAS3D) { renderTextureShapeBar(); return; }
    try {
      while (assetRoot.children.length) assetRoot.remove(assetRoot.children[0]);
      const id = texShapeId();
      const url = API.BASE + payload.preview;
      const grp = id.startsWith('lib:')
        ? await buildTextureOnLibraryShape(url, id.slice(4))
        : buildTextureDisplay(url, id);
      assetRoot.add(grp);
      resetView(true);
    } catch (err) { console.warn('texture shape switch failed:', err.message); }
    renderTextureShapeBar();
  }

  /* Remember the payload each time a texture takes the stage, so the
   * picker can rebuild instantly. Patched in front of the stage's own
   * rebuild: 05-stage-core.js keeps the flow. */
  window._rememberTexturePayload = (payload) => {
    _lastTexturePayload = payload && payload.kind === 'texture' ? payload : null;
    if (payload && payload.kind === 'texture') loadTextureShapeLib().then(renderTextureShapeBar);
  };

