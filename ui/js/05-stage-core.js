/* =====================================================================
 * DesignBridge Studio - 05-stage-core.js
 * E. three.js stage: renderer, real mesh build, orbit camera.
 *                                            (2026.12.23-6)
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * E. THREE.JS STAGE — renders the REAL compiled asset
   * The old build drew a hardcoded humanoid robot from regex-scraped
   * numbers, so the viewport never showed your actual design. Now the
   * server compiles the revision with designbridge and hands back the
   * real triangles; this just draws them.
   * ===================================================================== */
  const vp = document.getElementById('three-viewport');
  if (vp && !document.getElementById('stage-loading')) {
    // A big structure takes a visible moment to fetch and mesh, and an empty
    // stage reads as a broken asset rather than a slow one.
    vp.insertAdjacentHTML('afterbegin',
      '<div class="hidden absolute inset-0 z-20 items-center justify-center pointer-events-none" id="stage-loading">'
      + '<div class="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl glass-pod-panel border border-white/[0.12]">'
      + '<span class="material-symbols-outlined text-[15px] text-zinc-300 animate-spin">progress_activity</span>'
      + '<span class="font-mono text-[11px] font-semibold text-zinc-200" id="stage-loading-label">LOADING…</span>'
      + '</div></div>');
    if (getComputedStyle(vp).position === 'static') vp.style.position = 'relative';
  }

  // The 3D stage is optional. If three.js could not load (offline, blocked
  // CDN, no WebGL) the rest of the Studio must still work: the prompt engine,
  // the compiler, the report, the blueprints and the exports do not need it.
  // The old build died completely here, taking the whole tool with it.
  const HAS3D = (typeof THREE !== 'undefined') && (() => {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch { return false; }
  })();

  let scene = null, camera = null, renderer = null, assetRoot = null;
  let keyLight = null, rimLight = null, bounce = null;
  let studioLights = [];      // [light, baseIntensity] - dimmed by LIT mode
  let gameLightRoot = null;   // the build's own emitters live here
  let litMode = false;

  if (HAS3D) {
    scene = new THREE.Scene();
    // far 12000: the world canvas is 2048 blocks across now - a diagonal
    // view of it is ~2900 units, and the camera may sit outside the canvas,
    // so the old 4000 far plane clipped the corners of big worlds.
    camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 12000);
    renderer = new THREE.WebGLRenderer({
      // (2026.12.6-1) preserveDrawingBuffer is OFF: it made the browser
      // keep a full copy of every frame's backbuffer, a standing RAM/CPU
      // tax paid 60 times a second for a feature nothing needed - the
      // thumbnail path already renders once, right before it reads pixels.
      antialias: true, alpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    /* (2026.12.6-1) RENDER QUALITY - the honest lever for "it lags".
     * A 4K screen at devicePixelRatio 2 shades four times the pixels of a
     * 1080p one; a cap of 1.25 or 1 looks identical on a voxel stage and
     * costs a fraction of the GPU. The PROFILER window turns this dial;
     * the choice is applied here at boot and remembered in settings. */
    (function applySavedRenderScale() {
      try {
        const saved = JSON.parse(localStorage.getItem('designbridge.hw.scale') || 'null');
        if (saved && saved > 0) renderer.setPixelRatio(Math.min(window.devicePixelRatio, saved));
      } catch {}
    })();
    window.__setRenderScale = function (cap) {
      if (!renderer) return;
      const v = Math.max(0.5, Math.min(2, +cap || 2));
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, v));
      try { localStorage.setItem('designbridge.hw.scale', String(v)); } catch {}
      renderer.render(scene, camera);
    };
    window.__renderScaleCap = function () {
      try {
        const saved = JSON.parse(localStorage.getItem('designbridge.hw.scale') || 'null');
        if (saved && saved > 0) return saved;
      } catch {}
      return Math.min(window.devicePixelRatio, 2);
    };
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    vp.appendChild(renderer.domElement);

    // Studio lighting - how an asset is displayed, not how the game lights
    // it. LIT mode dims these to near nothing and lets the build's own
    // emitters do the work, so the two are never confused. The three
    // directional lights are file-scoped (not consts in this init block) so
    // fitStudioRig() can re-anchor them around each model's own size.
    const amb = new THREE.AmbientLight(0xffffff, 1.05);
    scene.add(amb);
    keyLight = new THREE.DirectionalLight(0xffffff, 1.8);
    keyLight.position.set(24, 45, 26); scene.add(keyLight);
    rimLight = new THREE.DirectionalLight(0x94a3b8, 1.2);
    rimLight.position.set(-25, 20, -25); scene.add(rimLight);
    bounce = new THREE.DirectionalLight(0x475569, 0.6);
    bounce.position.set(0, -20, 10); scene.add(bounce);
    studioLights = [[amb, 1.05], [keyLight, 1.8], [rimLight, 1.2], [bounce, 0.6]];
    gameLightRoot = new THREE.Group();
    scene.add(gameLightRoot);

    assetRoot = new THREE.Group();
    scene.add(assetRoot);
  } else {
    vp.innerHTML = `
      <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div class="glass-pod-panel rounded-2xl px-6 py-5 max-w-md text-center flex flex-col gap-2">
          <span class="material-symbols-outlined text-[22px] text-amber-300 mx-auto">deployed_code_history</span>
          <div class="font-mono text-[11px] font-bold text-amber-200">3D STAGE UNAVAILABLE</div>
          <div class="font-mono text-[11px] text-zinc-300 leading-relaxed">
            three.js did not load, so the live viewport is off. Everything else still
            works — the compiler, the report, the 2D blueprints and the exports.
          </div>
          <div class="font-mono text-[10.5px] text-zinc-500 leading-relaxed mt-1">
            To run fully offline, put <span class="text-zinc-300">three.min.js</span> and
            <span class="text-zinc-300">tailwind.js</span> in a <span class="text-zinc-300">vendor/</span>
            folder next to index.html.
          </div>
        </div>
      </div>`;
  }

  let wireframe = false, autoRotate = false, isPlaying = true, showFloor = true;
  let animTime = 0, animDuration = 0.5;
  let modelRadius = 20, modelCentreY = 5;
  let partMeshes = {};        // component name -> THREE.Mesh
  let boneSubs = {};          // bone name -> THREE.Group, parented as the rig is
  let activeClip = '';        // which animation is on the scrubber
  let selectedPart = null;    // the component an edit is currently scoped to

  let gridMajor = null, gridSub = null;
  function buildGrid(span) {
    [gridMajor, gridSub].forEach(g => {
      if (!g) return;
      scene.remove(g);
      g.geometry.dispose();
      g.material.dispose();
    });
    // A 2000-block canvas cannot draw one line per block (4000 lines of
    // noise); past 400 the grid falls back to 8- and 16-block spacing so
    // the floor stays readable and the line count stays sane.
    const coarse = span > 400;
    const majorDiv = coarse ? Math.max(4, Math.round(span / 16)) : Math.max(4, Math.round(span / 4));
    const subDiv = coarse ? Math.max(8, Math.round(span / 8)) : Math.max(10, Math.round(span));
    gridMajor = new THREE.GridHelper(span, majorDiv, 0x475569, 0x1e222d);
    gridSub = new THREE.GridHelper(span, subDiv, 0x27272a, 0x14161f);
    gridMajor.position.y = -0.02;
    gridSub.position.y = -0.04;
    gridMajor.visible = showFloor;
    gridSub.visible = showFloor;
    scene.add(gridMajor); scene.add(gridSub);
  }
  if (HAS3D) buildGrid(50);


  function clearStage() {
    if (!HAS3D) return;
    if (window.VFX) { try { VFX.clear(); } catch {} }
    // (2026.12.19-6) the v2 engine clears with the same door - a stage
    // rebuild must not leave orphan particles floating over the new asset.
    if (window.FX2) { try { FX2.clear(); } catch {} }
    while (assetRoot.children.length) {
      const c = assetRoot.children[0];
      assetRoot.remove(c);
      disposeStageObject(c);
    }
  }

  /** Free GPU memory without tripping over the shapes this stage produces.
   *
   *  A slot-mapped mesh carries a MATERIAL ARRAY - one material per colour
   *  bucket (07-slot-textures.js) - and on an array `material.map` is
   *  Array.prototype.map, a function with no .dispose. The old traverse
   *  crashed on exactly that, which killed rebuildStage, which killed
   *  openAsset and renderAll: the whole studio locked up the moment a
   *  textured asset was swapped for another. Textures themselves come from
   *  the shared slotTexCache and outlive any one mesh, so they are left
   *  alone; only geometry and the mesh's own materials are freed. */
  function disposeStageObject(root) {
    root.traverse?.(o => {
      if (o.geometry && typeof o.geometry.dispose === 'function') o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      mats.forEach(m => {
        if (!m) return;
        const shared = (typeof slotTexCacheHas === 'function') && slotTexCacheHas(m.map);
        if (m.map && m.map.isTexture && !shared) {
          try { m.map.dispose(); } catch {}
        }
        if (typeof m.dispose === 'function') {
          try { m.dispose(); } catch {}
        }
      });
    });
  }

  /** Convert the document's own axes into viewer axes (+Y up).
   *  designbridge revolves props about Z, so a prop document is Z-up while a
   *  voxel model is Y-up. Treating everything as Y-up laid props on their
   *  side and left the floor grid slicing straight through them. */
  function toViewerAxes(positions, up) {
    if (up !== 'z') return positions.slice();
    const out = new Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      out[i]     = positions[i];        // x stays
      out[i + 1] = positions[i + 2];    // z becomes up
      out[i + 2] = -positions[i + 1];   // y becomes depth
    }
    return out;
  }

  /** Build the asset from the server's real triangles, one mesh per
   *  component so a part can be highlighted and picked. */
  function buildRealMesh(payload) {
    const built = meshGroupFromPayload(payload, { wireframe, edges: true });
    partMeshes = built.partMeshes;
    boneSubs = built.boneSubs;
    poseBones();
    modelRadius = built.radius;
    modelCentreY = built.centreY;
    modelDims = built.dims || null;
    // The measure's conversion follows the payload's own declared unit.
    modelUnit = (payload && payload.units) || 'px';
    return built.grp;
  }

  /* =====================================================================
   * THE MEASURE MODE (2026.12.5-2) - "show the dimensions of the model by
   * showing the xyz height width length of the model with lines on the
   * edges of the model."
   *
   * When on, the asset wears its bounding box (the edge lines) plus three
   * dimension lines with tick ends - WIDTH along X, HEIGHT along Y, DEPTH
   * along Z - each labelled in the payload's OWN unit (cells for a
   * structure, vox for a model/flora, mm for a prop) AND in metres
   * through that unit's own conversion (2026.12.18-1: cells are metres,
   * not 16-to-the-metre), placed just outside the box so they never
   * cover the model. Everything here is a helper (userData.helper), so
   * exports and thumbnails are untouched.
   * ===================================================================== */
  let modelDims = null;        // {sx, sy, sz} in the payload's own unit, viewer axes
  let showDims = false;        // the toggle (persisted with the view settings)
  let dimsGroup = null;
  // (2026.12.18-1) THE SECOND /16. The stage divided every track's
  // extents by 16, but only model/flora pixels are 16-to-the-metre: a
  // structure's extents are CELLS and a cell IS a metre, a prop's are its
  // own doc units (mm). The mesh payload declares its unit (the structure
  // branch started declaring "cells" this round; models/flora say "px",
  // a prop says its doc units), and this ONE table is the whole JS-side
  // conversion - the same per-unit logic as the runbook's SIZES read -
  // so the 16 exists exactly once in the JS chain.
  const DIMS_PER_METRE = { cells: 1, m: 1, px: 16, vox: 16, mm: 1000 };
  const DIMS_UNIT_LABEL = { cells: 'cells', m: 'm', px: 'vox', vox: 'vox', mm: 'mm' };
  let modelUnit = 'px';        // the unit of the asset on stage (payload.units)
  function dimsUnitLabel() { return DIMS_UNIT_LABEL[modelUnit] || modelUnit || 'vox'; }
  function dimsMetres(n) {
    if (!(modelUnit in DIMS_PER_METRE)) {
      // Loud, never a silent approximation (rule 19): an exotic unit
      // must not inherit px's conversion by mistake.
      console.warn('MEASURE: unknown unit', modelUnit, '- metres not converted');
      return null;
    }
    return n / DIMS_PER_METRE[modelUnit];
  }

  function dimsLabelSprite(text, color) {
    // (2026.12.6-3) THE CANVAS IS THE PILL, SO THE SPRITE CAN'T DISTORT.
    // The old version drew the pill centered on a fixed 512x64 canvas but
    // then scaled the sprite to a FIXED 9:2.25 box — so whenever the text
    // ran longer or shorter than that ratio the pill came out visibly
    // squeezed ("the label that shows the dimensions is distorted"). The
    // canvas is now sized to the measured text and the sprite's scale
    // follows the canvas's own aspect, so every label is pill-shaped at
    // any length.
    const cv = document.createElement('canvas');
    const probe = cv.getContext('2d');
    const FONT = '600 26px "JetBrains Mono", monospace';
    probe.font = FONT;
    const tw = Math.ceil(probe.measureText(text).width);
    const W = Math.min(512, Math.max(120, tw + 28));
    const H = 48;
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.font = FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(9,10,13,0.82)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(1, 1, W - 2, H - 2, 12);
    else ctx.rect(1, 1, W - 2, H - 2);
    ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#e4e4e7';
    ctx.fillText(text, W / 2, H / 2 + 1);
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = THREE.LinearFilter;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    spr.userData.helper = true;
    // The sprite's world size follows the canvas aspect: height is the
    // unit, width is height * (canvasWidth / canvasHeight). Callers may
    // still set .scale — they set BOTH axes, so the aspect is kept by
    // the caller reading spr.userData.aspect (see buildDimensions).
    spr.userData.aspect = W / H;
    return spr;
  }

  function dimsLine(a, b, color) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(
      [a[0], a[1], a[2], b[0], b[1], b[2]], 3));
    const ln = new THREE.Line(g, new THREE.LineBasicMaterial({
      color, transparent: true, opacity: 0.9, depthTest: false }));
    ln.userData.helper = true;
    return ln;
  }

  function buildDimensions() {
    if (dimsGroup) {
      scene.remove(dimsGroup);
      dimsGroup.traverse(o => {
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
        if (o.material && o.material.dispose) o.material.dispose();
        if (o.material && o.material.map && o.material.map.dispose) o.material.map.dispose();
      });
      dimsGroup = null;
    }
    if (!HAS3D || !showDims || !modelDims || !scene) return;
    const { sx, sy, sz } = modelDims;
    if (!(sx > 0 && sy > 0 && sz > 0)) return;
    dimsGroup = new THREE.Group();
    dimsGroup.name = 'dims-overlay';
    dimsGroup.userData.helper = true;
    const C = 0x38bdf8, m = (modelRadius || 20);
    const out = Math.max(1.4, m * 0.09);          // how far outside the box
    const drop = Math.max(1.2, sy * 0.12);        // below-floor offset
    // The bounding box itself - "lines on the edges of the model".
    const box = new THREE.Box3(
      new THREE.Vector3(-sx / 2, 0, -sz / 2),
      new THREE.Vector3(sx / 2, sy, sz / 2));
    const helper = new THREE.Box3Helper(box, C);
    helper.material.transparent = true;
    helper.material.opacity = 0.55;
    helper.userData.helper = true;
    dimsGroup.add(helper);

    const vox = n => `${Math.round(n)} ${dimsUnitLabel()}`;
    const met = n => {
      const m = dimsMetres(n);
      return m === null ? '? m' : `${m.toFixed(2)} m`;
    };
    const tick = (p, along) => dimsLine(
      [p[0] - along[0] * out * 0.5, p[1] - along[1] * out * 0.5, p[2] - along[2] * out * 0.5],
      [p[0] + along[0] * out * 0.5, p[1] + along[1] * out * 0.5, p[2] + along[2] * out * 0.5], C);

    // WIDTH (X): a floor line in front of the model.
    const yW = -drop, zW = sz / 2 + out;
    dimsGroup.add(dimsLine([-sx / 2, yW, zW], [sx / 2, yW, zW], C));
    dimsGroup.add(tick([-sx / 2, yW, zW], [0, 0, 1]));
    dimsGroup.add(tick([sx / 2, yW, zW], [0, 0, 1]));
    const lw = dimsLabelSprite(`W  ${vox(sx)}  \u00b7  ${met(sx)}`, '#38bdf8');
    lw.position.set(0, yW + out * 0.9, zW + out * 0.6);
    dimsGroup.add(lw);

    // DEPTH (Z): a floor line to the model's left.
    const xD = -sx / 2 - out;
    dimsGroup.add(dimsLine([xD, -drop, -sz / 2], [xD, -drop, sz / 2], C));
    dimsGroup.add(tick([xD, -drop, -sz / 2], [1, 0, 0]));
    dimsGroup.add(tick([xD, -drop, sz / 2], [1, 0, 0]));
    const ld = dimsLabelSprite(`L  ${vox(sz)}  \u00b7  ${met(sz)}`, '#38bdf8');
    ld.position.set(xD - out * 0.9, -drop, 0);
    dimsGroup.add(ld);

    // HEIGHT (Y): a vertical line at the model's far-left corner.
    const xH = -sx / 2 - out, zH = -sz / 2 - out;
    dimsGroup.add(dimsLine([xH, 0, zH], [xH, sy, zH], C));
    dimsGroup.add(tick([xH, 0, zH], [0, 1, 0]));
    dimsGroup.add(tick([xH, sy, zH], [0, 1, 0]));
    const lh = dimsLabelSprite(`H  ${vox(sy)}  \u00b7  ${met(sy)}`, '#38bdf8');
    lh.position.set(xH - out * 0.6, sy + out * 0.9, zH - out * 0.6);
    dimsGroup.add(lh);

    // Labels stay readable at any zoom — AND keep their own aspect: the
    // sprite's width is its height times the pill's real aspect, so the
    // label can never read as squeezed.
    const s = Math.max(0.6, Math.min(3.2, m / 26));
    dimsGroup.children.forEach(c => {
      if (!c.isSprite) return;
      const hgt = 2.25 * s;
      c.scale.set(hgt * (c.userData.aspect || 4), hgt, 1);
    });
    scene.add(dimsGroup);
  }

  function toggleDims(force) {
    showDims = (force === undefined) ? !showDims : !!force;
    buildDimensions();
    renderStageBar();
    syncSettings({ showDims });
    if (showDims && modelDims) {
      const { sx, sy, sz } = modelDims;
      const mt = n => {
        const m = dimsMetres(n);
        return m === null ? '?' : m.toFixed(2);
      };
      toast('MEASURE ON', `W ${Math.round(sx)} \u00d7 H ${Math.round(sy)} \u00d7 L ${Math.round(sz)} ${dimsUnitLabel()}`
        + `  \u00b7  ${mt(sx)} \u00d7 ${mt(sy)} \u00d7 ${mt(sz)} m`, 'ok');
    }
  }
  window.toggleDims = toggleDims;

  /* =====================================================================
   * (2026.12.23-6) THE SCALE REFERENCE - "solve the scale problem
   * visually". The stage auto-fits its camera and grid, so a giant and
   * a pistol looked exactly the same size; the only honest answer is a
   * KNOWN OBJECT standing next to the unknown one.
   *
   * A wireframe humanoid at the canonical 16 x 34 x 12 voxels (16
   * px/vox = 1 m, so it stands ~2.1 m), plus ground rings at 1 m and
   * 2 m and a vertical ladder ticked every metre up to 4 m. Everything
   * is built in METRES and scaled by the CURRENT payload's units
   * (DIMS_PER_METRE above), so the silhouette is ALWAYS 2.1 m tall in
   * the model's own stage space - a px model (u=16) gets a 34-unit
   * human, a cells structure (u=1) gets a 2.125-block one, a mm prop
   * (u=1000) gets a 2125-unit one.
   *
   * Cyan wireframe, opacity ~0.35, raycast neutered on every child (it
   * can never eat a click meant for the model), userData.helper like
   * every piece of stage furniture, anchored like buildDimensions: at
   * the model's origin ground plane (the mesh builder seats models at
   * y=0, centred on X/Z), so the silhouette stands ON the same floor
   * the model stands on. Mode switches never wipe it (it is scene-
   * level, not assetRoot), and the display-mode registry (112) re-
   * asserts it through window.__scaleRefAssert after every switch.
   * ===================================================================== */
  let showScaleRef = false;     // the toggle (persisted with the view settings)
  let scaleRefGroup = null;
  let scaleRefVisible = true;   // world/scene mode hide it; a stage rebuild restores it
  let _scalePrefAdopted = false;  // the boot-time syncSettings read happens once

  /** Scene/world modes swap the whole canvas: the single-asset stage's
   *  reference must go with the stage it belongs to. rebuildStage()
   *  resets this to true - every stage rebuild is the CAD stage live. */
  function setScaleRefVisible(v) {
    scaleRefVisible = !!v;
    if (scaleRefGroup) scaleRefGroup.visible = scaleRefVisible;
  }
  window.setScaleRefVisible = setScaleRefVisible;

  function buildScaleRef() {
    if (scaleRefGroup) {
      scene.remove(scaleRefGroup);
      scaleRefGroup.traverse(o => {
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
        mats.forEach(m => { if (m && m.dispose) m.dispose(); });
      });
      scaleRefGroup = null;
    }
    if (!HAS3D || !showScaleRef || !scene) return;
    const perMetre = (modelUnit in DIMS_PER_METRE) ? DIMS_PER_METRE[modelUnit]
      : (console.warn('SCALE REF: unknown unit', modelUnit, '- drawing at the px default'), 16);
    const MAT = () => new THREE.MeshBasicMaterial({
      color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.35,
      depthTest: false, depthWrite: false, fog: false,
    });
    const group = new THREE.Group();
    group.name = 'scale-ref';
    group.userData.helper = true;
    // All geometry is METRES; the group scale carries the payload's units.
    const box = (x, y, z, w, h, d) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), MAT());
      m.position.set(x, y, z);
      m.userData.helper = true;
      group.add(m);
      return m;
    };
    // (a) THE HUMANOID SILHOUETTE - head 8 vox cubed at the top, torso
    // 12 x 16 x 6, legs a 4 x 10 x 4 pair, thin 2-vox arms so the
    // footprint reads 16 wide. 34 vox = 2.125 m ~ 2.1 m.
    box(0, 1.625, 0, 0.5, 0.5, 0.5);                       // head  8x8x8
    box(0, 1.125, 0, 0.75, 1.0, 0.375);                    // torso 12x16x6
    box(-0.125, 0.3125, 0, 0.25, 0.625, 0.25);             // leg   4x10x4
    box(0.125, 0.3125, 0, 0.25, 0.625, 0.25);              // leg   4x10x4
    box(-0.4375, 1.0, 0, 0.125, 0.75, 0.25);               // arm   2x12x4
    box(0.4375, 1.0, 0, 0.125, 0.75, 0.25);                // arm   2x12x4
    // (b) GROUND CIRCLES at 1 m and 2 m radius - solid thin rings (a
    // wireframe ring would read as spokes), flat on the ground plane.
    [1, 2].forEach(r => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r - 0.012 * r, r, 72),
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee, transparent: true, opacity: 0.4,
          depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02;
      ring.userData.helper = true;
      group.add(ring);
    });
    // (c) THE 1 m TICK LADDER - a vertical line just outside the 2 m
    // ring, ticked at 1, 2, 3 and 4 m.
    const line = (a, b) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(
        [a[0], a[1], a[2], b[0], b[1], b[2]], 3));
      const ln = new THREE.Line(g, new THREE.LineBasicMaterial({
        color: 0x22d3ee, transparent: true, opacity: 0.55,
        depthTest: false, depthWrite: false, fog: false }));
      ln.userData.helper = true;
      group.add(ln);
      return ln;
    };
    line([2.3, 0, 0], [2.3, 4, 0]);                        // the ladder's spine
    [1, 2, 3, 4].forEach(m => {
      line([2.18, m, 0], [2.42, m, 0]);                    // one tick per metre
    });
    // Non-raycastable, always readable, and sitting at the model's own
    // origin/ground plane: y=0 at the model's feet, X/Z centred like
    // buildDimensions' box. The scale carries the current payload units.
    group.traverse(o => { o.raycast = function () {}; o.renderOrder = 6; });
    group.scale.setScalar(perMetre);
    group.visible = scaleRefVisible;
    scaleRefGroup = group;
    scene.add(group);
  }

  function toggleScaleRef(force) {
    showScaleRef = (force === undefined) ? !showScaleRef : !!force;
    buildScaleRef();
    renderStageBar();
    syncSettings({ showScaleRef });
    if (showScaleRef) {
      toast('SCALE REF ON — the silhouette is 2.1 m (34 vox) tall',
        'The rings are 1 m and 2 m, the ladder ticks every metre - and the whole'
        + ' reference follows the model\u2019s own units, so scale reads at a glance.', 'ok');
    } else {
      toast('SCALE REF OFF', 'The 2.1 m silhouette and the metre rings are gone.', 'neutral');
    }
  }
  window.toggleScaleRef = toggleScaleRef;
  /** The display-mode registry's insurance: after any mode switch, if
   *  the ref is on, it is re-asserted (a no-op rebuild when intact). */
  window.__scaleRefAssert = function () { if (showScaleRef) buildScaleRef(); };

  /** The mesh builder as a pure function: same triangles, same part naming,
   *  same bone parenting - but no globals touched. The stage uses it for the
   *  one asset it is showing; SCENE mode builds one per placed asset, and
   *  both get identical meshes because there is only this one builder. */
  function meshGroupFromPayload(payload, opts = {}) {
    const pos = toViewerAxes(payload.positions, payload.up);
    const col = payload.colors || [];
    const grp = new THREE.Group();
    const partMeshes = {};
    const boneSubs = {};
    const wire = !!opts.wireframe;

    // Work out the whole-asset extents in viewer axes.
    let mnx = Infinity, mny = Infinity, mnz = Infinity;
    let mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      mnx = Math.min(mnx, pos[i]);     mxx = Math.max(mxx, pos[i]);
      mny = Math.min(mny, pos[i + 1]); mxy = Math.max(mxy, pos[i + 1]);
      mnz = Math.min(mnz, pos[i + 2]); mxz = Math.max(mxz, pos[i + 2]);
    }
    let radius = 20, centreY = 5;
    if (!isFinite(mnx)) { return { grp, partMeshes, boneSubs, radius, centreY, dims: null }; }

    // Centre on X/Z and seat the asset on the floor so the grid reads as
    // ground rather than a plane cutting through the middle of it.
    const offX = -(mnx + mxx) / 2, offY = -mny, offZ = -(mnz + mxz) / 2;

    const groups = (payload.groups && payload.groups.length)
      ? payload.groups
      : [{ name: 'asset', kind: 'all', start: 0, count: pos.length / 9 }];

    const pivotOf = {}, parentOf = {};
    groups.forEach(g => {
      pivotOf[g.name] = (g.pivot && g.pivot.length === 3) ? g.pivot : [0, 0, 0];
      parentOf[g.name] = g.parent || null;
    });
    groups.forEach(g => {
      const a = g.start * 9, b = (g.start + g.count) * 9;
      const slice = pos.slice(a, b);
      if (!slice.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(slice, 3));
      if (col.length >= b) {
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col.slice(a, b), 3));
      }
      geo.computeVertexNormals();
      geo.computeBoundingBox();

      const mat = new THREE.MeshStandardMaterial({
        vertexColors: !!geo.getAttribute('color'),
        color: geo.getAttribute('color') ? 0xffffff : 0xc8ccd4,
        roughness: 0.42, metalness: 0.28,
        wireframe: wire, side: THREE.DoubleSide,
        transparent: true, opacity: 1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = g.name;
      mesh.userData.part = g.name;

      const sub = new THREE.Group();
      sub.add(mesh);
      if (opts.edges !== false) {
        try {
          const edges = new THREE.EdgesGeometry(geo, 18);
          const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({
            color: 0xffffff, transparent: true, opacity: 0.15,
          }));
          sub.add(line);
          mesh.userData.edges = line;
        } catch {}
      }
      // A bone has to rotate about its own pivot, and a child has to ride its
      // parent. So the geometry is moved so the pivot sits at the bone's
      // origin, and the bone is then placed at its pivot relative to its
      // parent's. This is the same transform the GLB exporter needs, and
      // without it a nested rig animates from the wrong point entirely.
      const isBone = g.kind === 'bone';
      if (isBone) {
        const pv = pivotOf[g.name];
        geo.translate(-pv[0], -pv[1], -pv[2]);
        if (mesh.userData.edges) mesh.userData.edges.geometry.translate(-pv[0], -pv[1], -pv[2]);
        const par = parentOf[g.name];
        if (par && pivotOf[par]) {
          const pp = pivotOf[par];
          sub.position.set(pv[0] - pp[0], pv[1] - pp[1], pv[2] - pp[2]);
        } else {
          sub.position.set(offX + pv[0], offY + pv[1], offZ + pv[2]);
        }
        sub.userData.basePos = sub.position.clone();
        sub.userData.bone = g.name;
        boneSubs[g.name] = sub;
      } else {
        sub.position.set(offX, offY, offZ);
      }
      sub.userData.part = g.name;
      partMeshes[g.name] = mesh;
      if (!isBone) grp.add(sub);
    });

    // Parent the bones once every group exists, so declaration order cannot
    // leave a child orphaned.
    Object.keys(boneSubs).forEach(name => {
      const par = parentOf[name];
      if (par && boneSubs[par]) boneSubs[par].add(boneSubs[name]);
      else grp.add(boneSubs[name]);
    });
    const sx = mxx - mnx, sy = mxy - mny, sz = mxz - mnz;
    radius = Math.max(sx, sy, sz) || 20;
    centreY = sy / 2;
    // The MEASURE mode reads these: the asset's real extents in viewer
    // axes, voxels (16 vox = 1 m).
    return { grp, partMeshes, boneSubs, radius, centreY,
             dims: { sx, sy, sz } };
  }

  /** Textures are flat art, so show the real generated PNG on a tile grid. */
  function buildTexturePlane(url, px) {
    // The texture's display form is a CHOICE now (65-texture-shapes.js):
    // the standard cuts of one block - cube, half slab, quarter plate,
    // the 1/8 sub-cube, stair, column, panel - plus every one-block
    // shape asset in the library. The tile is laid on at fixed density:
    // a box that spans half the block shows the matching half of the
    // tile, never a squashed whole one. Falls back to the plain cube
    // when the shape module has not loaded (it never has not, but a
    // driver fault in one file must not blank the stage).
    if (typeof buildTextureDisplay === 'function') {
      const id = (state.settings && state.settings.texShape) || 'cube';
      try {
        if (id.startsWith('lib:')) {
          // Asynchronous library shape: the stage shows the cube now and
          // the true shape replaces it the moment it arrives.
          buildTextureOnLibraryShape(url, id.slice(4)).then(grp => {
            if (state.mesh && state.mesh.kind === 'texture') {
              while (assetRoot.children.length) assetRoot.remove(assetRoot.children[0]);
              assetRoot.add(grp);
              resetView(true);
            }
          }).catch(() => {});
        }
        return buildTextureDisplay(url, id.startsWith('lib:') ? 'cube' : id);
      } catch { /* fall through to the plain cube below */ }
    }
    const grp = new THREE.Group();
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const tex = loader.load(url + '?t=' + Date.now(), () => renderer.render(scene, camera));
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65, metalness: 0.25, wireframe });
    const cube = new THREE.Mesh(new THREE.BoxGeometry(14, 14, 14), mat);
    cube.position.y = 7;
    grp.add(cube);
    const edges = new THREE.EdgesGeometry(cube.geometry);
    const lines = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 }));
    lines.position.y = 7;
    grp.add(lines);
    modelRadius = 14;
    modelCentreY = 7;
    partMeshes = {};
    if (px) tex.repeat.set(1, 1);
    return grp;
  }

  /** Shown when the revision does not compile — honest, not a fake model. */
  function buildFailureMarker() {
    const grp = new THREE.Group();
    const g = new THREE.BoxGeometry(10, 10, 10);
    const m = new THREE.MeshStandardMaterial({
      color: 0x2a1518, roughness: 0.8, metalness: 0.1, transparent: true, opacity: 0.35, wireframe: true,
    });
    const box = new THREE.Mesh(g, m);
    box.position.y = 5;
    grp.add(box);
    modelRadius = 14;
    modelCentreY = 5;
    partMeshes = {};
    return grp;
  }

  /* --- (2026.12.16-5) THE BANK DISPLAYS --------------------------------
   *
   * "it's supposed to show that it IS a sound effect and it shouldn't
   * show the 3D thing" - a compiling sound bank used to fall through to
   * buildFailureMarker, so a PERFECT bank read as a broken asset: a dark
   * wireframe box where its geometry should be. A bank has no geometry
   * on purpose. (2026.12.21-4) THE BANK IS ITS OWN DISPLAY:
   *
   *   THE STAND-IN is the DEFAULT for every bank now - "IT SHOULD ONLY
   *   SHOW THE VFX WITHOUT ANY MODEL": a waveform totem for sound (bars
   *   that idle-bob and JUMP when a cue plays), an anchor pad for
   *   effects (spins, flares when an effect fires). Decorative on
   *   purpose - "just a decorative purpose to be able to understand the
   *   asset a bit more".
   *
   *   THE SHOWCASE HOST is no longer auto-loaded onto the stage. The
   *   bank's `showcase <model>` directive rides the payload; the
   *   transport's host picker leads with it (badged · showcase) and the
   *   tab's showcase row carries an ATTACH button - one click puts the
   *   model on stage as the ANCHOR the cues land on, and "no host"
   *   rebuilds the stand-alone display (102-bank-tab.js).
   * ------------------------------------------------------------------- */
  window.__bankDisplayTick = null;    // the animate loop calls this when set
  window.__bankPulse = null;          // 52-vfx.js playSfxDef bumps it
  window.__fxPulse = null;            // 52-vfx.js spawnFx bumps it

  function buildSfxTotem(payload) {
    const grp = new THREE.Group();
    const n = 9, bars = [];
    const mat = () => new THREE.MeshStandardMaterial({
      color: 0x38bdf8, roughness: 0.35, metalness: 0.25,
      emissive: 0x0c4a6e, emissiveIntensity: 0.55,
    });
    for (let i = 0; i < n; i++) {
      const h = 4 + Math.sin(i * 1.1) * 2.5 + 3;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.5, h, 1.5), mat());
      bar.position.set((i - (n - 1) / 2) * 2.2, h / 2, 0);
      bar.userData.baseH = h;
      bar.userData.i = i;
      grp.add(bar); bars.push(bar);
    }
    const slab = new THREE.Mesh(new THREE.BoxGeometry(n * 2.2 + 2, 0.7, 4),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 }));
    slab.position.y = -0.35;
    grp.add(slab);
    // the label glyph floats over the bars - the icon IS the statement
    const label = document.createElement('div');
    label.className = 'fixed pointer-events-none font-mono';
    label.style.cssText = 'right:auto;bottom:auto;';
    let energy = 0, t = 0;
    window.__bankDisplayTick = (dt) => {
      t += dt;
      energy = Math.max(0, energy - dt * 2.2);
      for (const b of bars) {
        const idle = Math.sin(t * 1.6 + b.userData.i * 0.7) * 0.5 + 1;
        const k = idle + energy * (1.5 + Math.sin(b.userData.i * 2.3) * 0.9);
        b.scale.y = Math.max(0.15, k);
        b.position.y = (b.userData.baseH * k) / 2;
        b.material.emissiveIntensity = 0.4 + energy * 1.6;
      }
      return energy > 0.01;
    };
    window.__bankPulse = () => { energy = Math.min(2.2, energy + 1); };
    modelRadius = 13;
    modelCentreY = 4;
    partMeshes = {};
    return grp;
  }

  function buildVfxEmitter(payload) {
    /* (2026.12.19-6) THE SCULPTURE IS RETIRED - "why is it still showing
     * that stupid circle pyramid". A vfx bank gets a small honest ANCHOR
     * PAD - a flat disc with a ring that flares when an effect actually
     * fires (__fxPulse) - and the effects themselves are the display.
     * (2026.12.21-4) this pad is the DEFAULT stage display for every
     * bank: effects land on it when the transport's PLAY, a cue card or
     * the one-shot open preview fires them. */
    const grp = new THREE.Group();
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 4.8, 0.5, 28),
      new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.7,
        metalness: 0.2 }));
    pad.position.y = 0.25;
    grp.add(pad);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.4, 0.16, 8, 40),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3,
        metalness: 0.4, emissive: 0x92400e, emissiveIntensity: 0.45 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.62;
    grp.add(ring);
    const mark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.7, 0),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25,
        emissive: 0xb45309, emissiveIntensity: 0.8, flatShading: true }));
    mark.position.y = 1.6;
    grp.add(mark);
    let flare = 0, t = 0;
    window.__bankDisplayTick = (dt) => {
      t += dt;
      flare = Math.max(0, flare - dt * 2.4);
      ring.scale.setScalar(1 + flare * 0.4);
      ring.material.emissiveIntensity = 0.35 + flare * 2.2;
      mark.rotation.y = t * 1.1;
      mark.position.y = 1.6 + Math.sin(t * 2.0) * 0.22 + flare * 0.9;
      return flare > 0.01 || true;      // the pad idles alive - effects land on it
    };
    window.__fxPulse = () => { flare = Math.min(2.4, flare + 1.2); };
    modelRadius = 7;
    modelCentreY = 2;
    partMeshes = {};
    return grp;
  }

  /** The bank's stage display. (2026.12.21-4) THE BANK IS THE DISPLAY: the
   * stand-in (totem / anchor pad) is what every bank opens to, STANDALONE.
   * The showcase host used to take the stage the moment the directive
   * resolved - so the asset the operator opened was never the thing on
   * screen, and PLAY inherited a model's clip. The directive's host is
   * carried in the payload for the transport's host picker (it leads,
   * badged · showcase) and the tab's ATTACH button; attaching swaps the
   * stage to the model and the fired cues land on it (102-bank-tab.js). */
  async function buildBankDisplay(payload) {
    window.__bankHost = null;
    paintBankStageBadge(payload, null);
    // (2026.12.20-7) THE NAMED MISSING-HOST WARNING stays honest: an
    // authored showcase host that is not in the workspace is named - the
    // bank PLAYS STANDALONE until the model exists or another host is
    // attached; a stated state, never a silent substitute.
    if (payload.example && window.errorCenter && window.errorCenter.report) {
      try {
        window.errorCenter.report({
          title: 'VFX BANK "' + (payload.bank || 'bank') + '" - showcase model "'
                 + payload.example + '" is not in the workspace',
          detail: 'The bank was authored to fire on "' + payload.example + '" '
                  + '(showcase socket ' + (payload.socket || '(none)') + ', anim '
                  + (payload.anim || '(none)') + '), but no asset by that name '
                  + 'compiles. The bank plays standalone - file the showcase '
                  + 'model, or drop the showcase= line.',
          tone: 'warn',
        });
      } catch {}
    }
    assetRoot.add(payload.kind === 'sfx'
      ? buildSfxTotem(payload) : buildVfxEmitter(payload));
  }

  /** (2026.12.21-4) "NO HOST" AND EVERY DETACH REBUILD THE STANDALONE
   * display - selecting no host used to null the anchor and leave the
   * last model standing on the stage. Called by the transport's host
   * picker (102-bank-tab.js) with the OPEN bank still in state.mesh; the
   * badge repaints to say the bank plays standalone. */
  window.__bankShowStandalone = function () {
    const payload = state.mesh;
    if (!payload || !(payload.kind === 'sfx' || payload.kind === 'vfx')) return;
    try { clearStage(); } catch {}
    window.__bankDisplayTick = null;
    window.__bankPulse = null;
    window.__fxPulse = null;
    window.__bankHost = null;
    assetRoot.add(payload.kind === 'sfx'
      ? buildSfxTotem(payload) : buildVfxEmitter(payload));
    paintBankStageBadge(payload, null);
  };

  /** (2026.12.18-2) The stage chip for a bank display: names the bank and,
   * when a host is ATTACHED, WHY a model is on the stage (and which). Lives
   * at the stage's top edge, dies with the next stage build. Exported as
   * __paintBankStageBadge for the transport (102-bank-tab.js), which
   * attaches/detaches hosts outside a stage rebuild. */
  function paintBankStageBadge(payload, host, hostNameOverride) {
    const old = document.getElementById('bank-stage-badge');
    if (old) old.remove();
    const wrap = document.getElementById('stage-loading');
    const hostEl = wrap && wrap.parentElement;
    if (!hostEl) return;
    const chip = document.createElement('div');
    chip.id = 'bank-stage-badge';
    chip.className = 'absolute top-2 left-1/2 -translate-x-1/2 z-10 px-2.5 py-1 rounded-full glass-pod-panel font-mono text-[9px] font-bold text-amber-200 pointer-events-none flex items-center gap-1.5';
    const nm = (payload.bank || 'bank') + '';
    chip.innerHTML = `<span class="material-symbols-outlined text-[11px]">${payload.kind === 'sfx' ? 'graphic_eq' : 'flare'}</span>`
      + `${escapeHtml(nm.toUpperCase())} · ${payload.kind === 'sfx' ? 'SOUND' : 'VFX'} BANK`
      + (host
          ? ` · on <span class="text-zinc-300">${escapeHtml(hostNameOverride || payload.example || 'the host')}</span> — cues land on it`
          : ` · plays standalone — the bank IS the display`);
    hostEl.appendChild(chip);
  }
  window.__paintBankStageBadge = paintBankStageBadge;

  function fitGrid() {
    if (!HAS3D) return;
    buildGrid(Math.max(24, Math.ceil(modelRadius * 2.2 / 10) * 10));
  }

  /** The studio rig is relative to whatever is on stage.
   *
   *  The key, rim and bounce keep their directions but re-anchor around the
   *  model's own size, so a 6-voxel gizmo and a 120-voxel keep are BOTH lit
   *  from outside themselves. With fixed positions the rig was tuned for
   *  small models and sat buried inside anything larger, which read as a
   *  murky self-lit blob instead of an object under studio light.
   */
  function fitStudioRig() {
    if (!HAS3D || typeof keyLight === 'undefined' || !keyLight) return;
    const r = modelRadius || 20;
    const place = (light, dx, dy, dz, k, floor) => {
      const m = Math.hypot(dx, dy, dz) || 1;
      const d = Math.max(r * k + floor, 12);
      light.position.set(dx / m * d, dy / m * d, dz / m * d);
    };
    place(keyLight, 24, 45, 26, 2.6, 8);    // key: high front-right
    place(rimLight, -25, 20, -25, 3.0, 10); // rim: behind, colder
    place(bounce, 0, -20, 10, 2.0, 6);      // bounce: below, faint
  }

  /** Pull the real mesh for the active revision and put it on the stage. */
  function stageBusy(on, label) {
    const el = document.getElementById('stage-loading');
    if (!el) return;
    el.classList.toggle('hidden', !on);
    el.classList.toggle('flex', !!on);
    if (on) document.getElementById('stage-loading-label').textContent = label || 'LOADING…';
  }

  let _stageRebuildGen = 0;

  /* (2026.12.21-1) THE STAGE MESH CACHE, ETag-revalidated. The mesh
   * payload of (asset, commit) is immutable EXCEPT for the slot bindings
   * and bank merges baked into it - a mapping or a bank edit changes the
   * bytes for the SAME url. The server already answers every mesh with
   * an ETag (the hash of the exact bytes) and honours If-None-Match
   * with a 304; its own compile is cached on its library generation, so
   * a revalidation costs a dict lookup + a hash, not a recompile. So the
   * client cache stores {payload, etag}: a hit asks ONCE, conditionally -
   * 304 means reuse the parsed payload (no recompile, no JSON.parse of
   * 100 KB), a 200 means the bindings really changed and the fresh
   * payload is parsed and stored. Always correct, never stale, and the
   * second open of the same asset is a localhost round trip. */
  const _meshPayloadCache = new Map();
  const MESH_CACHE_MAX = 24;

  async function fetchMeshPayload(pid, cid) {
    const key = pid + '/' + cid;
    const path = `/api/mesh/${encodeURIComponent(pid)}/${encodeURIComponent(cid)}`;
    const hit = _meshPayloadCache.get(key);
    if (hit) {
      try {
        const res = await fetch(API.BASE + path,
                                { headers: hit.etag ? { 'If-None-Match': hit.etag } : {} });
        if (res.status === 304) return hit.payload;      // unchanged
        if (res.ok) {
          const etag = res.headers.get('ETag') || '';
          const payload = await res.json();
          if (_meshPayloadCache.size >= MESH_CACHE_MAX) _meshPayloadCache.delete(_meshPayloadCache.keys().next().value);
          _meshPayloadCache.set(key, { payload, etag });
          return payload;
        }
      } catch { /* fall through to the plain fetch below */ }
    }
    try {
      const res = await fetch(API.BASE + path);
      const text = await res.text();
      let payload = {};
      try { payload = text ? JSON.parse(text) : {}; } catch { payload = { error: text }; }
      const etag = res.headers.get('ETag') || '';
      if (_meshPayloadCache.size >= MESH_CACHE_MAX) _meshPayloadCache.delete(_meshPayloadCache.keys().next().value);
      _meshPayloadCache.set(key, { payload, etag });
      return payload;
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  function meshCacheForget(pid, cid) {
    if (cid) _meshPayloadCache.delete(pid + '/' + cid);
    else for (const k of [..._meshPayloadCache.keys()]) if (k.startsWith(pid + '/')) _meshPayloadCache.delete(k);
  }
  /* hard invalidation for the doors that write bindings for the same
   * commit (slotmap pastes, binds, customize) - they know they changed
   * the library and skip the revalidation round trip entirely. */
  window.__meshCacheInvalidate = () => _meshPayloadCache.clear();
  window.__meshCacheForget = meshCacheForget;
  window.__meshCacheInfo = () => ({ entries: _meshPayloadCache.size });

  /* (2026.12.21-2) THE STAGE NEVER GOES SILENT. The operator's words:
   * "a lot of models compile without error but don't load... it just
   * has the error box lines as usual... show error if something isn't
   * right and not just display empty thing without showing anything."
   * The old stage painted the bare wireframe box for EVERY failing
   * asset and the reason lived only in a report tab nobody was told to
   * open. This one function is the single honesty door for geometry
   * loads - stage + banks + hover + scene all fetch through
   * fetchMeshPayload, so they all inherit it:
   *    partial:true  -> "PARTIAL RENDER - N error(s)" + the first row
   *    ok:false       -> "NOT RENDERED" + the payload's real reason
   *    ok, no tris    -> "RENDERED NOTHING" - named as the studio bug
   *                     it would be (a clean compile always has geometry)
   * Every case lands a chip ON the stage and one row in the error
   * center, deduped per asset+reason so re-opening never spams. */
  let _stageLoadWarned = null;
  function surfaceStageLoad(payload, proj) {
    const prev = document.getElementById('stage-fail-note');
    if (prev) prev.remove();
    if (!payload) return;
    const kind = payload.kind || '';
    if (kind === 'texture') return;               // flat art: no triangles by design
    if (kind === 'sfx' || kind === 'vfx') return; // banks: 114-fx-showcase owns their honesty
    const name = (proj && proj.name) || 'asset';
    let title = '', detail = '';
    if (payload.partial) {
      const rows = payload.compileErrors || [];
      title = `PARTIAL RENDER - ${payload.errorCount || rows.length} ERROR${(payload.errorCount || rows.length) === 1 ? '' : 'S'}`;
      const first = rows[0];
      detail = first
        ? `${first.message || ''}${first.line ? ` (line ${first.line})` : ''}`
        : '';
    } else if (!payload.ok) {
      title = 'NOT RENDERED';
      detail = String(payload.error || 'the mesh request failed');
    } else if (!payload.positions || !payload.positions.length) {
      title = 'RENDERED NOTHING';
      detail = 'this revision compiled clean but built zero triangles - that is a studio bug; report this asset';
    } else {
      return;                                     // a clean, full render says nothing
    }
    const wrap = document.getElementById('stage-loading');
    const hostEl = wrap && wrap.parentElement;
    if (hostEl) {
      const chip = document.createElement('div');
      chip.id = 'stage-fail-note';
      chip.className = 'absolute top-2 left-1/2 -translate-x-1/2 z-10 max-w-[86%] px-2.5 py-1 rounded-full glass-pod-panel font-mono text-[9px] font-bold text-red-200 pointer-events-none flex items-center gap-1.5';
      chip.innerHTML = `<span class="material-symbols-outlined text-[11px] shrink-0">error</span>`
        + `<span class="truncate">${escapeHtml(title)} · ${escapeHtml(name)}`
        + (detail ? ` — <span class="text-red-300/90 font-normal">${escapeHtml(detail)}</span>` : '')
        + `</span>`;
      hostEl.appendChild(chip);
    }
    const key = name + '|' + title + '|' + (detail || '').slice(0, 80);
    if (_stageLoadWarned !== key && window.errorCenter && window.errorCenter.report) {
      _stageLoadWarned = key;
      const centerDetail = payload.partial
        ? (payload.compileErrors || []).slice(0, 4)
            .map(r => `${r.message || ''}${r.line ? ` (line ${r.line})` : ''}`
                      + (r.fix ? `\n  fix: ${r.fix}` : ''))
            .join('\n')
        : detail;
      try {
        window.errorCenter.report({
          title: `ASSET "${name}" - ${title}`,
          detail: centerDetail,
          kind: 'model',   // the project's own content - never plumbing
          tone: 'err',
        });
      } catch {}
    }
  }

  async function rebuildStage() {
    // (2026.12.16-5) RE-ENTRANCY GUARD. The bank display awaits a second
    // mesh fetch (the example model), so two overlapping rebuilds - an
    // asset switch during a refresh, say - could interleave: the stale
    // rebuild's example landed on the NEW asset's stage after the new one
    // had already cleared it, and a stand-in built for a payload the
    // operator had already left. Every rebuild owns a generation number;
    // an await that resolves after a newer rebuild started simply stops.
    const myGen = ++_stageRebuildGen;
    const stale = () => myGen !== _stageRebuildGen;
    const p = getActiveProject(); const c = getActiveCommit();
    // (2026.12.23-6) The stage is live again after a world/scene surface
    // had it hidden, and the persisted SCALE REF preference arrives with
    // the bootstrap settings - this is the first moment it can be read
    // (02-state.js owns its showDims twin; this file adopts its own).
    scaleRefVisible = true;
    if (!_scalePrefAdopted) {
      _scalePrefAdopted = true;
      if (state.settings && state.settings.showScaleRef !== undefined) {
        showScaleRef = !!state.settings.showScaleRef;
      }
    }
    clearStage();
    state.mesh = null;
    // (2026.12.16-5) the bank display's animation hook dies with the asset
    window.__bankDisplayTick = null;
    window.__bankPulse = null;
    window.__fxPulse = null;
    window.__bankHost = null;      // (2026.12.16-7) the showcase host rig
    if (window.__bankStageRestore) { try { window.__bankStageRestore(); } catch {} }
    modelDims = null;          // the old asset's extents must not measure the new one
    modelUnit = 'px';          // nor its unit outlive it
    { const b = document.getElementById('bank-stage-badge'); if (b) b.remove(); }
    if (!p || !c) { stageBusy(false); renderOrthoBlueprints(); buildDimensions(); buildScaleRef(); return; }
    stageBusy(true, resolvedTrack(p) === 'structure'
      ? `BUILDING ${p.name.toUpperCase()}…` : `LOADING ${p.name.toUpperCase()}…`);

    if (!API.LIVE) {
      stageBusy(false);
      if (HAS3D) assetRoot.add(buildFailureMarker());
      renderOrthoBlueprints();
      return;
    }

    // The mesh is fetched whether or not the 3D stage exists — the 2D
    // blueprints and the telemetry panel are driven from the same payload.
    // (2026.12.21-1) through the stage cache: a revisited revision is a
    // dict lookup and a JSON.parse the browser already paid for.
    const payload = await fetchMeshPayload(p.id, c.id);
    if (stale()) { stageBusy(false); return; }   // a newer rebuild owns the stage
    state.mesh = payload;
    // (2026.12.21-2) THE STAGE SAYS WHY - the one door every load goes
    // through, whatever shape the payload came in: a PARTIAL render, a
    // refusal with the real reasons, or the should-be-impossible
    // clean-but-empty case. Banks and textures are excluded - banks have
    // their own display + their own warnings door (114-fx-showcase.js),
    // a texture is flat art with no triangles by design.
    surfaceStageLoad(payload, p);
    // The texture display remembers the payload so the shape picker can
    // re-render instantly, with no refetch (65-texture-shapes.js).
    if (window._rememberTexturePayload) window._rememberTexturePayload(payload);
    // The SFX track's cue card paints when the mesh lands - a sound bank
    // has no geometry, so the card IS its display (77-sfx-track.js).
    if (window.__renderSfxCard) { try { window.__renderSfxCard(); } catch {} }
    // (2026.12.16-7) The BANK tab and its transport bar follow the asset
    // too (102-bank-tab.js) - the tab auto-selects for a bank, and the
    // dock swaps its model console for the bank transport.
    if (window.__renderBankUI) { try { window.__renderBankUI(); } catch {} }
    // The parts batch bar follows the asset on stage (76-parts-batch.js).
    if (window.__renderPartsBatchBar) { try { window.__renderPartsBatchBar(); } catch {} }
    // The clip list and the duration are DOM, so they are populated here
    // rather than inside the 3D builder - a machine with no working WebGL
    // should still be able to see which clips a revision carries.
    syncClipPicker();
    // (2026.12.18-2) THE DOCK FOLDS WITH THE MESH, NOT WITH THE RENDER.
    // paintDockAnimState (15-render.js) runs inside renderAll - and the
    // renderAll that opened this asset ran BEFORE the mesh landed, with
    // state.mesh still null, so it folded the dock to the STATIC chip.
    // Whether a LATER renderAll happened to repaint it was a race: on a
    // fresh compile nothing did, and a clip-carrying model sat on stage
    // AUTO-PLAYING (isPlaying starts true) with no play button, no
    // scrubber and a STATIC chip - "the sound plays but there is no
    // transport". The dock's anim awareness now repaints with the mesh
    // itself, the one moment its input (state.mesh.animations) actually
    // changes.
    if (window.paintDockAnimState) { try { window.paintDockAnimState(); } catch {} }

    if (HAS3D) {
      // A driver or WebGL fault here must not take the Studio down with it:
      // the report, the blueprints and the exports do not depend on it.
      try {
        if (payload && payload.ok && payload.kind === 'texture') {
          assetRoot.add(buildTexturePlane(API.BASE + payload.preview, payload.size));
        } else if (payload && payload.ok && (payload.kind === 'sfx' || payload.kind === 'vfx')) {
          // (2026.12.16-5) a compiling bank is NOT a failure: it gets the
          // example model or its own stand-in display.
          await buildBankDisplay(payload);
          if (stale()) { stageBusy(false); return; }
          // (2026.12.21-4) The transport re-renders once the bank display
          // is up, so the EFFECT picker, the badge and the PLAY intent
          // settle with the stage instead of racing it.
          if (window.__renderBankUI) { try { window.__renderBankUI(); } catch {} }
        } else if (payload && payload.ok && payload.positions && payload.positions.length) {
          assetRoot.add(buildRealMesh(payload));
          // These walk assetRoot, so they run once the mesh is in it.
          applySlotTextures();
          // (2026.12.16-6) The mapping says what it did - textures on, or
          // the reason none applied - after every stage build. Delayed a
          // tick so it never races the first paint.
          setTimeout(() => { try { reportSlotApply(); } catch {} }, 0);
          buildCut = null;
          refreshBuildView();
        } else {
          assetRoot.add(buildFailureMarker());
        }
        // Every path, so the VIEW pod matches the asset actually on screen -
        // a texture has no sun to move and must not inherit the last one's.
        renderStageBar();
        fitGrid();
        fitStudioRig();
        // The sun's orbit radius is relative to the model, so it has to be
        // re-anchored every time the asset on stage changes - otherwise a
        // huge build kept the gizmo from the small one before it.
        if (typeof applySun === 'function') applySun();
        resetView(true);
        // The MEASURE overlay follows the asset: rebuilt for the new
        // extents, dropped when nothing (or a failure marker) is on stage.
        buildDimensions();
        // (2026.12.23-6) the SCALE REFERENCE follows the payload too -
        // its units do: a px model and a mm prop get the same 2.1 m
        // human at their own scale.
        buildScaleRef();
      } catch (err) {
        console.warn('3D stage failed for this revision:', err.message);
      }
    }
    stageBusy(false);
    renderFormsCard();
    renderOrthoBlueprints();
    renderComponents();
    updateScopeRow();
    updateHardwarePanel();
    // (2026.12.19-6) THE STAGE SHOWCASE FOLLOWS EVERY REBUILD: banks may
    // have recompiled (new head commit = new cache key) and the on-stage
    // radius changed, so the orbit re-anchors. The showcase itself runs
    // on EVERY asset type - this is just the refresh door.
    if (window.__fxShowcaseStageRebuilt) { try { window.__fxShowcaseStageRebuilt(); } catch {} }
  }

  /* --- ORBIT CAMERA ----------------------------------------------------
   * The old build rotated the asset itself on two axes at once, which rolls
   * the horizon and tilts everything diagonally — there was no way to get
   * back to level. This is a standard turntable instead: the asset never
   * moves, the camera orbits it. Azimuth wraps freely, pitch is clamped just
   * short of the poles so the view can never flip, and up is always +Y.
   * Left-drag orbits, right/middle-drag pans, wheel zooms at the target.
   * ------------------------------------------------------------------- */
  const orb = {
    az: Math.PI * 0.25,   // horizontal angle
    el: Math.PI * 0.30,   // polar angle from +Y, clamped below
    dist: 60,
    target: { x: 0, y: 0, z: 0 },
  };
  const EL_MIN = 0.08, EL_MAX = Math.PI - 0.08;

  function applyCamera() {
    if (!HAS3D) return;
    try { _applyCamera(); } catch (err) { console.warn('camera update failed:', err.message); }
  }
  function _applyCamera() {
    orb.el = Math.max(EL_MIN, Math.min(EL_MAX, orb.el));
    orb.dist = Math.max(modelRadius * 0.25, Math.min(modelRadius * 20, orb.dist));
    const se = Math.sin(orb.el), ce = Math.cos(orb.el);
    camera.position.set(
      orb.target.x + orb.dist * se * Math.sin(orb.az),
      orb.target.y + orb.dist * ce,
      orb.target.z + orb.dist * se * Math.cos(orb.az),
    );
    camera.up.set(0, 1, 0);           // horizon stays level, always
    camera.lookAt(orb.target.x, orb.target.y, orb.target.z);
    const yaw = ((orb.az * 180 / Math.PI) % 360 + 360) % 360;
    const pitch = 90 - orb.el * 180 / Math.PI;
    const rx = document.getElementById('hud-rot-x');
    const ry = document.getElementById('hud-rot-y');
    if (rx) rx.textContent = pitch.toFixed(1) + '°';
    if (ry) ry.textContent = yaw.toFixed(1) + '°';
  }

  let drag = null;
  vp.addEventListener('contextmenu', e => e.preventDefault());
  vp.addEventListener('pointerdown', e => {
    if (!HAS3D) return;
    // (2026.12.16-4) capture is best-effort: a stale pointer id throws
    // NotFoundError - the orbit must never die in its own down handler.
    try { vp.setPointerCapture?.(e.pointerId); } catch {}
    const pan = e.button === 1 || e.button === 2 || e.shiftKey;
    drag = { x: e.clientX, y: e.clientY, pan, moved: 0 };
    vp.style.cursor = pan ? 'move' : 'grabbing';
  });
  function endDrag(e) {
    if (!drag) return;
    // A click that barely moved is a selection, not an orbit.
    if (drag.moved < 5 && !drag.pan) pickAt(e);
    drag = null;
    vp.style.cursor = '';
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', () => { drag = null; vp.style.cursor = ''; });
  window.addEventListener('pointermove', e => {
    if (!drag || !HAS3D) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (drag.pan) {
      // Pan across the camera's own screen plane, scaled to the zoom level.
      const k = orb.dist * 0.0022;
      const sinA = Math.sin(orb.az), cosA = Math.cos(orb.az);
      orb.target.x -= (dx * cosA - dy * Math.cos(orb.el) * sinA) * k;
      orb.target.z -= (-dx * sinA - dy * Math.cos(orb.el) * cosA) * k;
      orb.target.y += dy * Math.sin(orb.el) * k;
    } else {
      orb.az -= dx * 0.006;
      orb.el -= dy * 0.006;
    }
    drag.x = e.clientX; drag.y = e.clientY;
    applyCamera();
  });
  vp.addEventListener('wheel', e => {
    if (!HAS3D) return;
    // (2026.12.16-2) ONLY THE STAGE'S OWN SURFACE ZOOMS. A wheel event
    // that started on an overlay living inside the viewport (a popup, a
    // HUD sheet, anything mounted here later) belongs to that overlay -
    // it should scroll the overlay's list, never move the camera too.
    // The bare viewport and the canvas it hosts are the only surfaces
    // that own the zoom. The clip picker lives outside the viewport, so
    // this guard is not what fixes it (the self-scroll close in
    // 82-clip-picker.js is) - it is the promise that no future overlay
    // inside the stage ever gets its wheel stolen back.
    const t = e.target;
    if (t !== vp && !(t && t.tagName === 'CANVAS' && vp.contains(t))) return;
    e.preventDefault();
    orb.dist *= e.deltaY > 0 ? 1.1 : 0.9;
    applyCamera();
  }, { passive: false });

  // Exact angles, so a named view is always the same view.
  const CAM_VIEWS = {
    iso:   { az: Math.PI * 0.25, el: Math.PI * 0.30 },
    front: { az: 0,              el: Math.PI * 0.5 },
    side:  { az: Math.PI * 0.5,  el: Math.PI * 0.5 },
    top:   { az: 0,              el: EL_MIN },
  };
  function setCameraPreset(key, silent = false) {
    if (!silent) syncSettings({ cameraPreset: key });
    document.querySelectorAll('.cam-btn').forEach(b => {
      const on = b.dataset.cam === key;
      b.className = on
        ? 'cam-btn px-3 py-1 rounded-full font-mono text-[11px] font-semibold bg-white/20 text-white border border-white/25 shadow-sm tactile-btn'
        : 'cam-btn px-3 py-1 rounded-full font-mono text-[11px] font-medium text-zinc-400 hover:text-zinc-200 tactile-btn';
    });
    // (2026.12.15-2) The dock's VIEW button names the live preset, so the
    // collapsed cluster still says where the camera is.
    const cur = document.getElementById('dock-view-current');
    if (cur) cur.textContent = String(key || '').toUpperCase();
    if (!HAS3D) return;
    const v = CAM_VIEWS[key] || CAM_VIEWS.iso;
    orb.az = v.az; orb.el = v.el;
    applyCamera();
  }
  document.querySelectorAll('.cam-btn').forEach(b =>
    b.addEventListener('click', () => { state.settings.cameraPreset = b.dataset.cam; setCameraPreset(b.dataset.cam); }));

  /* (2026.12.15-3) THE VIEW POPOVER moved to 94-poplayer.js. The panel
   * is no longer a child of the overflow-hidden dock pill - it lives in
   * #db-pop-layer at the end of <body>, placed by dbPopOpen against the
   * button's real screen rectangle, so it can never be clipped again
   * (the sinking-dropdown bug) and it sits above every modal (z 460).
   * The DISPLAY and LIGHT doors are wired there too. */

  /** Frame the whole asset: centre the target on it and back off to fit. */
  function resetView(keepAngle = true) {
    if (!HAS3D) return;
    orb.target = { x: 0, y: modelCentreY, z: 0 };
    orb.dist = modelRadius * 2.4;
    if (!keepAngle) { orb.az = CAM_VIEWS.iso.az; orb.el = CAM_VIEWS.iso.el; }
    applyCamera();
  }
  document.getElementById('cam-reset').addEventListener('click', () => {
    resetView(false);
    toast('VIEW RESET', 'Back to the framed isometric view');
  });

  /* --- Scrubber & playback -------------------------------------------- */
  const scrubber = document.getElementById('timeline-scrubber');
  let scrubbing = false;
  function scrubFrom(e) {
    const r = scrubber.getBoundingClientRect();
    const prev = animTime;
    animTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * animDuration;
    poseBones();
    updateScrubberUI();
    // (2026.12.16-7) SCRUBBING FIRES WHAT IT CROSSES. "event sfx ... t=<sec>
    // triggers accurately on forward playback and timeline scrubbing" -
    // the scrubber used to slide silently past every marker, so dragging
    // to the hit frame showed the pose but never the hit. Forward scrubs
    // fire the events they cross (a backward drag does not re-fire them,
    // exactly like a video player).
    if (animTime > prev) { try { advanceEvents(prev, animTime); } catch {} }
  }
  function updateScrubberUI() {
    const pct = animDuration ? (animTime / animDuration) * 100 : 0;
    document.getElementById('scrubber-fill').style.width = `${pct.toFixed(1)}%`;
    // (2026.12.6-3) THE RACK READOUT: seconds with milliseconds — the
    // video-player detail the operator asked back ("the track in which
    // the current second/millisecond"). Three decimals, always.
    document.getElementById('scrubber-time').textContent = `${animTime.toFixed(3)}s`;
    document.getElementById('scrubber-total').textContent = `${animDuration.toFixed(3)}s`;
    // The key-tick row under the track repaints with the clip.
    if (window.__paintRackKeys) { try { window.__paintRackKeys(); } catch {} }
  }
  scrubber.addEventListener('pointerdown', e => { scrubbing = true; isPlaying = false; updatePlayIcon(); scrubFrom(e); });
  window.addEventListener('pointermove', e => { if (scrubbing) scrubFrom(e); });
  window.addEventListener('pointerup', () => { scrubbing = false; });
  // (2026.12.15-2) THE TIMELINE IS A REAL SLIDER: focus it (Tab) and the
  // arrow keys nudge the playhead - the YouTube scrubber behaviour, not
  // mouse-only. Shift widens the step for a long clip.
  scrubber.addEventListener('keydown', e => {
    const step = (e.shiftKey ? 0.25 : 0.05) * (animDuration || 0.5);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      animTime = Math.max(0, Math.min(animDuration, animTime + step));
      isPlaying = false; updatePlayIcon(); poseBones(); updateScrubberUI();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      animTime = Math.max(0, Math.min(animDuration, animTime - step));
      isPlaying = false; updatePlayIcon(); poseBones(); updateScrubberUI();
    } else if (e.key === 'Home') {
      e.preventDefault(); animTime = 0; poseBones(); updateScrubberUI();
    } else if (e.key === 'End') {
      e.preventDefault(); animTime = animDuration; poseBones(); updateScrubberUI();
    }
  });
  function updatePlayIcon() {
    document.querySelector('#play-pause-btn .material-symbols-outlined').textContent = isPlaying ? 'pause' : 'play_arrow';
  }
  document.getElementById('play-pause-btn').addEventListener('click', () => {
    // (2026.12.18-2) A ONE-SHOT CLIP REPLAYS. The clock clamps at the
    // duration for loop=false clips, and this button was only a clock
    // toggle - so after the first pass the play icon came back but the
    // time stayed parked at the end and nothing ever moved again ("it
    // just plays the animation but doesn't play the visual effects" -
    // the events had all already crossed). Pressing play while parked at
    // the end now rewinds to 0 first; looping clips are unaffected.
    if (!isPlaying && animDuration > 0 && animTime >= animDuration - 1e-4) {
      animTime = 0;
      firedLog.length = 0;           // let the pass fire its events again
      try { poseBones(); updateScrubberUI(); } catch {}
    }
    isPlaying = !isPlaying;
    updatePlayIcon();
  });


  document.getElementById('cam-lit').addEventListener('click', () => {
    const L = lightData();
    if (!L) {
      toast('NOTHING TO LIGHT', 'LIT mode needs a structure — only builds carry light levels.', 'warn');
      return;
    }
    litMode = !litMode;
    markToggle('cam-lit', litMode);
    if (litMode) buildHeat = false;
    applyLitMode();
    renderBuildHud();
    syncSettings({ litMode });
    if (litMode && !L.emitterCount) {
      toast('NO EMITTERS', 'Nothing in this build emits light — add material … light=14', 'warn');
    }
  });

  document.getElementById('cam-wireframe').addEventListener('click', () => {
    wireframe = !wireframe;
    markToggle('cam-wireframe', wireframe);
    assetRoot.traverse(o => { if (o.material && 'wireframe' in o.material) o.material.wireframe = wireframe; });
    syncSettings({ wireframe });
  });
  document.getElementById('cam-autorotate').addEventListener('click', () => {
    autoRotate = !autoRotate;
    markToggle('cam-autorotate', autoRotate);
    syncSettings({ autoRotate });
  });
  document.getElementById('cam-floor').addEventListener('click', () => {
    showFloor = !showFloor;
    markToggle('cam-floor', showFloor);
    if (gridMajor) gridMajor.visible = showFloor;
    if (gridSub) gridSub.visible = showFloor;
    syncSettings({ showFloor });
  });

  /* --- Render loop ----------------------------------------------------- */
  let lastFrame = performance.now(), frames = 0, fpsLast = performance.now(), frameMs = 0;
  /* ------------------------------------------------------------------
   * ANIMATION PLAYBACK
   * The compiler has always produced real keyframe animation and exported
   * it as proper glTF channels - but the viewport never received the keys,
   * so animDuration sat at a hardcoded 0.5 and the scrubber drove nothing.
   * Rotation is XYZ Euler degrees about the bone's pivot, which is exactly
   * what the GLB exporter writes, so what you scrub is what you ship.
   * ------------------------------------------------------------------ */
  function clipsOf() {
    return (state.mesh && state.mesh.ok && state.mesh.animations) || {};
  }

  function syncClipPicker() {
    const clips = clipsOf();
    const names = Object.keys(clips);
    const sel = document.getElementById('anim-clip-select');
    const lab = document.getElementById('anim-name-label');
    const dot = document.getElementById('anim-dot');
    if (!sel || !lab) return;
    // (2026.12.15-2) THE SELECT IS NEVER SHOWN. Un-hiding the native
    // <select> put a browser dropdown across the middle of the chip, so
    // clicking the chip "row" opened the DEFAULT dropdown instead of the
    // real clip picker - "when you don't click on the icon it still opens
    // the default popup". The label always names the live clip now; the
    // select stays in the DOM (hidden) for programmatic compatibility,
    // and the whole chip is the door to the custom picker.
    sel.classList.add('hidden');
    if (!names.length) {
      activeClip = '';
      animDuration = 0;
      lab.classList.remove('hidden');
      lab.textContent = 'static';
      if (dot) dot.className = 'w-1.5 h-1.5 rounded-full bg-zinc-600';
      updateScrubberUI();
      return;
    }
    if (!names.includes(activeClip)) activeClip = names[0];
    sel.innerHTML = names.map(n =>
      `<option value="${escapeHtml(n)}"${n === activeClip ? ' selected' : ''}>${escapeHtml(n)}${clips[n].loop ? ' ↻' : ''}</option>`).join('');
    lab.classList.remove('hidden');
    lab.textContent = activeClip + (clips[activeClip].loop ? ' ↻' : '');
    if (dot) dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-400';
    animDuration = Math.max(0.01, clips[activeClip].duration || 0);
    if (animTime > animDuration) animTime = 0;
    updateScrubberUI();
    renderEventMarkers();
  }

  /** The same ease curves the GLB exporter bakes. ease= on a key shapes
   *  the segment it starts, so what the viewport plays is what ships.
   *  The four newcomers match the compiler: in_out_back (tell AND
   *  overshoot), out_elastic (springy settle), in_elastic, step (hold then
   *  snap - animating on twos). */
  const EASE = {
    linear: f => f,
    smooth: f => f * f * (3 - 2 * f),
    in: f => f * f,
    out: f => 1 - (1 - f) ** 2,
    in_out: f => (f < 0.5) ? 2 * f * f : 1 - 2 * (1 - f) ** 2,
    in_back: f => 2.70158 * f ** 3 - 1.70158 * f * f,
    out_back: f => 1 + 2.70158 * (f - 1) ** 3 + 1.70158 * (f - 1) ** 2,
    in_out_back: f => {
      const c = 1.70158 * 1.525, g = f * 2;
      return g < 1
        ? (g * g * ((c + 1) * g - c)) / 2
        : ((g - 2) * (g - 2) * ((c + 1) * (g - 2) + c)) / 2 + 1;
    },
    out_elastic: f => {
      if (f <= 0) return 0;
      if (f >= 1) return 1;
      const c = (2 * Math.PI) / 3;
      return 2 ** (-10 * f) * Math.sin((f * 10 - 0.75) * c) + 1;
    },
    in_elastic: f => {
      if (f <= 0) return 0;
      if (f >= 1) return 1;
      const c = (2 * Math.PI) / 3;
      return -(2 ** (10 * f - 10)) * Math.sin((f * 10 - 0.75) * c);
    },
    step: f => (f < 1 ? 0 : 1),
    bounce: f => {
      const n1 = 7.5625, d1 = 2.75;
      if (f < 1 / d1) return n1 * f * f;
      if (f < 2 / d1) { f -= 1.5 / d1; return n1 * f * f + 0.75; }
      if (f < 2.5 / d1) { f -= 2.25 / d1; return n1 * f * f + 0.9375; }
      f -= 2.625 / d1; return n1 * f * f + 0.984375;
    },
  };

  /** Eased interpolation between the two keys straddling t, per bone.
   *  Channels are independent: rot, pos and scale each straddle on their
   *  own key subset, each with the ease of the key that starts the span. */
  function sampleBone(keys, t) {
    const pick = field => {
      const ks = keys.filter(k => (k[field] || []).length === 3);
      if (!ks.length) return null;
      if (t <= ks[0].t) return ks[0][field].slice();
      if (t >= ks[ks.length - 1].t) return ks[ks.length - 1][field].slice();
      for (let i = 0; i < ks.length - 1; i++) {
        const a = ks[i], b = ks[i + 1];
        if (t >= a.t && t <= b.t) {
          const span = b.t - a.t;
          let f = span > 1e-6 ? (t - a.t) / span : 0;
          f = (EASE[a.ease] || EASE.linear)(f);
          return [0, 1, 2].map(j => a[field][j] + (b[field][j] - a[field][j]) * f);
        }
      }
      return ks[ks.length - 1][field].slice();
    };
    return { rot: pick('rot'), pos: pick('pos'), scale: pick('scale') };
  }

  function poseBones() {
    if (!HAS3D) return;
    const names = Object.keys(boneSubs);
    if (!names.length) return;
    // Back to rest first, so a bone the clip never mentions does not keep a
    // pose left over from the clip before it. Rest also means: visible, and
    // no tint left over from the last colour flash.
    names.forEach(n => {
      const sub = boneSubs[n];
      sub.rotation.set(0, 0, 0);
      sub.scale.set(1, 1, 1);
      if (sub.userData.basePos) sub.position.copy(sub.userData.basePos);
      sub.visible = true;
      sub.traverse(o => {
        if (o.material && o.material.color) o.material.color.set(0xffffff);
      });
    });
    const clip = clipsOf()[activeClip];
    if (!clip || !clip.keys || !clip.keys.length) return;
    // Stepped playback (fps=12): the POSE snaps on frames - animating on
    // twos - while the clock, the scrubber and the events stay smooth.
    let t = animTime;
    if (clip.fps) t = Math.floor(t * clip.fps + 1e-6) / clip.fps;
    const byBone = {};
    clip.keys.forEach(k => { (byBone[k.bone] = byBone[k.bone] || []).push(k); });
    Object.keys(byBone).forEach(bn => {
      const sub = boneSubs[bn];
      if (!sub) return;
      const keys = byBone[bn].slice().sort((a, b) => a.t - b.t);
      const { rot, pos, scale } = sampleBone(keys, t);
      if (rot) {
        sub.rotation.set(rot[0] * Math.PI / 180, rot[1] * Math.PI / 180, rot[2] * Math.PI / 180);
      }
      if (pos && sub.userData.basePos) {
        sub.position.set(sub.userData.basePos.x + pos[0],
                         sub.userData.basePos.y + pos[1],
                         sub.userData.basePos.z + pos[2]);
      }
      // Scale is a multiplier about the bone's pivot (the group's origin),
      // so squash and stretch bends children with it.
      if (scale) sub.scale.set(scale[0], scale[1], scale[2]);
      // Visual tracks step to the last key at or before t: a colour flash
      // holds until a later key changes it, the same way an engine reads it.
      let color = null, visible = null;
      keys.forEach(k => {
        if (k.t <= t + 1e-6) {
          if (k.color) color = k.color;
          if (k.visible != null) visible = k.visible;
        }
      });
      if (color) sub.traverse(o => {
        if (o.material && o.material.color) o.material.color.set(color);
      });
      if (visible != null) sub.visible = visible;
    });
    // Procedural tracks on top of the keys: tremor without keys (shake)
    // and constant rotation that can never fail to close its loop (spin).
    (clip.shake || []).forEach(sh => {
      const sub = boneSubs[sh.bone];
      if (!sub) return;
      const ph = t * (sh.freq || 8) * Math.PI * 2 + sh.bone.length * 1.7;
      sub.rotation.x += Math.sin(ph) * (sh.amp || 1) * Math.PI / 180;
      sub.rotation.z += Math.cos(ph * 0.63) * (sh.amp || 1) * 0.6 * Math.PI / 180;
    });
    (clip.spin || []).forEach(sp => {
      const sub = boneSubs[sp.bone];
      if (!sub) return;
      const a = ((sp.rate || 0) * t % 360) * Math.PI / 180;
      if (sp.axis === 'x') sub.rotation.x += a;
      else if (sp.axis === 'z') sub.rotation.z += a;
      else sub.rotation.y += a;
    });
  }

  /* --- Animation events: the combat layer -----------------------------
   * A marker on the clip's timeline that fires when the playhead crosses
   * it - Unity's animation events / Unreal's notifies. The viewport spawns
   * fx, shakes the camera and blips a cue; the engine gets the same moments
   * through the GLB extras and the _cues.json export. */
  const firedLog = [];
  /* Playback speed, 0.25x to 2x. The clock, the events and the fx all
   * scale with it, so an attack-speed upgrade is a slider, not a re-author. */
  let animSpeed = 1;
  let hitstopLeft = 0;            // seconds of frozen-clock left (hit-stop)
  function eventsOfClip(name) {
    const c = clipsOf()[name || activeClip];
    return (c && c.events) || [];
  }
  function boneWorldPos(name) {
    const sub = boneSubs[name];
    if (!sub) return null;
    try {
      const v = new THREE.Vector3();
      sub.getWorldPosition(v);
      return v;
    } catch { return null; }
  }
  function socketsOf() {
    return (state.mesh && state.mesh.sockets) || {};
  }
  /** A socket is bone + local offset, so it rides the limb: the fist
   *  socket stays at the fist through the whole swing. */
  function socketWorldPos(name) {
    const s = socketsOf()[name];
    if (!s) return null;
    const sub = boneSubs[s.bone];
    if (!sub) return null;
    try {
      const q = new THREE.Quaternion();
      sub.getWorldQuaternion(q);
      const off = new THREE.Vector3(s.offset[0] || 0, s.offset[1] || 0,
                                    s.offset[2] || 0).applyQuaternion(q);
      const v = new THREE.Vector3();
      sub.getWorldPosition(v);
      return v.add(off);
    } catch { return null; }
  }
  /** WHERE an event lands: the socket it names, else its bone, nudged by
   *  the event's own offset= when it has one. */
  function eventWorldPos(ev) {
    if (ev.socket) {
      const p = socketWorldPos(ev.socket);
      if (p) return p;
    }
    const base = ev.bone ? boneWorldPos(ev.bone) : null;
    const off = ev.params && ev.params.offset;
    if (base && off && off.length === 3) {
      const sub = boneSubs[ev.bone];
      try {
        const q = new THREE.Quaternion();
        sub.getWorldQuaternion(q);
        const o = new THREE.Vector3(off[0] || 0, off[1] || 0, off[2] || 0)
          .applyQuaternion(q);
        return base.clone().add(o);
      } catch { return base; }
    }
    return base;
  }
  function fireStudioEvent(ev) {
    firedLog.push(Object.assign({}, ev, { clip: activeClip, at: animTime }));
    if (firedLog.length > 200) firedLog.shift();
    // Hit-stop: freeze the animation clock for a beat at the moment of
    // contact. The single biggest feel upgrade, and it costs one number.
    const p = ev.params || {};
    if (ev.type === 'hit' && p.hitstop) {
      hitstopLeft = Math.max(hitstopLeft, Math.max(0.02, Math.min(0.25, +p.hitstop)));
    }
    if (window.VFX) {
      try {
        VFX.fireEvent(ev, {
          bonePos: eventWorldPos(ev),
          getPos: () => eventWorldPos(ev),
          radius: modelRadius || 20,
          speed: animSpeed,
          sfxName: String(p.sfx || ev.name || ''),
        });
      } catch {}
    }
  }
  /** Fire every event the playhead crossed, loop wraps included. */
  function advanceEvents(prev, now) {
    const evs = eventsOfClip();
    if (!evs.length) return;
    const crossed = e => (now >= prev)
      ? (e.t > prev && e.t <= now)
      : (e.t > prev || e.t <= now);
    evs.forEach(e => { if (crossed(e)) fireStudioEvent(e); });
  }

  const EVENT_COLORS = {
    hit: '#f87171', window: '#34d399', telegraph: '#fbbf24', fx: '#a78bfa',
    sfx: '#38bdf8', camera: '#60a5fa', footstep: '#a1a1aa',
    projectile: '#fb923c', message: '#a1a1aa',
  };
  function renderEventMarkers() {
    const host = document.getElementById('timeline-scrubber');
    if (!host) return;
    host.querySelectorAll('.vfx-marker').forEach(m => m.remove());
    const evs = eventsOfClip();
    if (!evs.length || !animDuration) return;
    evs.forEach(e => {
      const m = document.createElement('div');
      m.className = 'vfx-marker';
      m.style.left = `${Math.max(0, Math.min(100, (e.t / animDuration) * 100))}%`;
      m.style.background = EVENT_COLORS[e.type] || '#a1a1aa';
      m.title = `${e.type} "${e.name}" @ ${e.t.toFixed(2)}s${e.bone ? ' · ' + e.bone : ''}`;
      m.addEventListener('pointerdown', ev => {
        ev.stopPropagation();
        animTime = e.t; poseBones(); updateScrubberUI();
      });
      host.appendChild(m);
    });
  }

  document.getElementById('anim-clip-select').addEventListener('change', e => {
    activeClip = e.target.value;
    animTime = 0;
    const c = clipsOf()[activeClip];
    animDuration = Math.max(0.01, (c && c.duration) || 0);
    updateScrubberUI();
    poseBones();
    renderEventMarkers();
  });

  /* Playback speed: the whole clip scales, events included, so what a
   * round-trip at 1.5x feels like is what the engine gets at 1.5x. */
  (function wireSpeedSelect() {
    const sel = document.getElementById('anim-speed-select');
    if (!sel) return;
    try {
      const saved = localStorage.getItem('animSpeed');
      if (saved && [+0.25, +0.5, +1, +1.5, +2].includes(+saved)) {
        animSpeed = +saved;
        sel.value = String(saved);
      }
    } catch {}
    sel.addEventListener('change', () => {
      animSpeed = Math.max(0.25, Math.min(2, +sel.value || 1));
      try { localStorage.setItem('animSpeed', String(animSpeed)); } catch {}
      toast(`PLAYBACK ${animSpeed}x`, 'Events, fx and hit-stop scale with the clock.', 'ok');
    });
  })();

  /* A small read-only window onto the running viewport. Handy for inspecting
   * a rig from the browser console, and it gives the browser tests something
   * to assert on other than pixels. */
  /* =====================================================================
   * (2026.12.18-5) THE COMBO PLAYER - sequences of the asset's own
   * clips as one named preset: step after step, each step with its own
   * speed, an optional hold at its end, and the VFX + SFX it fires when
   * it starts. jump -> fall -> land is one combo; the stage clock runs
   * the whole chain, not just one clip.
   *
   * The tick lives in 09-stage-bar.js: it multiplies the clock by
   * comboSpeedMult() while a combo plays, hands the frame to
   * __comboHoldTick(dt) while a hold freezes the pose, and calls
   * __comboAtClipEnd() when the playhead crosses the clip's end - the
   * combo decides whether the next step starts or the sequence ends.
   * Nothing about single-clip playback changes when no combo runs.
   * ===================================================================== */
  let comboPlay = null;          // {name, label, combo, step, holdLeft}
  let comboStepSpeed = 1;        // the live step's own speed multiplier
  let comboGlobalSpeed = 1;      // (2026.12.21-3) the live WHOLE-SEQUENCE speed
                                // - the chip menu's slider, 0.25x..2x, rides
                                // on top of every step's own speed

  /** The one setter for "put this clip on the clock now" - the combo
   *  player and the picker both land here, so the scrubber, the label,
   *  the event markers and the pose can never disagree. */
  function stagePlayClip(name) {
    const clips = clipsOf();
    if (!name || !clips[name]) return false;
    activeClip = name;
    animTime = 0;
    animDuration = Math.max(0.01, clips[name].duration || 0);
    isPlaying = true;
    try { updatePlayIcon(); } catch {}
    syncClipPicker();
    updateScrubberUI();
    poseBones();
    renderEventMarkers();
    return true;
  }

  /** A step's VFX + SFX fire the same door the clip events use, so the
   *  log chips, the particles and the audio behave exactly alike.
   *  (2026.12.21-4) THE STEP'S FX LAND ON THE MODEL. A sequence step's
   *  effect used to spawn at the bare stage-centre fallback, so "the vfx
   *  for the animation of the model" never touched the model; the step
   *  now carries the rig's own centre as its anchor, exactly like a clip
   *  event does through eventWorldPos. */
  function comboFireStepEffects(step) {
    if (!step || !window.VFX) return;
    const anchor = HAS3D
      ? new THREE.Vector3(0, Math.max(1, modelCentreY || 0), 0) : null;
    const ctx = { radius: modelRadius || 20, speed: animSpeed * comboStepSpeed,
                  bonePos: anchor, getPos: () => anchor };
    if (step.vfx) {
      try { VFX.fireEvent({ type: 'fx', name: String(step.vfx), params: {} }, ctx); } catch {}
    }
    if (step.sfx) {
      try { VFX.fireEvent({ type: 'sfx', name: String(step.sfx), params: {} }, ctx); } catch {}
    }
  }

  function comboStartStep(i) {
    const cp = comboPlay;
    if (!cp) return;
    const step = cp.combo.steps[i];
    if (!step) { comboStop(); return; }
    cp.step = i;
    cp.holdLeft = 0;
    cp.waitLeft = 0;
    cp.waitNext = null;
    comboStepSpeed = Math.max(0.25, Math.min(2, +step.speed || 1));
    if (!stagePlayClip(step.clip)) {
      // The clip vanished under us (asset switch mid-combo): stop honestly.
      comboStop();
      return;
    }
    comboFireStepEffects(step);
    comboPaintChip();
  }

  /** The next step, the loop wrap, or the stop - the one place that
   *  decides what follows a finished step. (2026.12.21-3) A step's
   *  WAIT (delay) is honored BEFORE it starts: the pose holds where the
   *  previous step ended, the rack freezes, and the beat counts down -
   *  the "WHEN" knob of the sequence, authored per step. */
  function comboAdvance() {
    const cp = comboPlay;
    if (!cp) return false;
    const step = cp.combo.steps[cp.step] || {};
    const hold = Math.max(0, Math.min(3, +step.hold || 0));
    if (hold > 0 && !cp.held) {          // freeze the pose for the beat
      cp.holdLeft = hold;
      cp.held = true;
      return true;
    }
    cp.held = false;
    cp.holdLeft = 0;
    const next = cp.step + 1;
    if (next < cp.combo.steps.length) {
      const wait = Math.max(0, Math.min(3, +(cp.combo.steps[next].delay
                                            || cp.combo.steps[next].wait || 0)));
      if (wait > 0 && cp.waitNext !== next) {
        cp.waitLeft = wait;               // hold the beat BEFORE the step
        cp.waitNext = next;
        comboPaintChip();
        return true;
      }
      comboStartStep(next);
      return true;
    }
    if (cp.combo.loop) { comboStartStep(0); return true; }
    comboStop();
    return true;
  }

  /** Start a combo by name from state.animCombos. */
  function comboStart(name) {
    const c = (state.animCombos || []).find(x => x.name === name);
    if (!c || !(c.steps || []).length) return false;
    comboPlay = { name: c.name, label: c.label || c.name, combo: c, step: 0,
                  holdLeft: 0, held: false, waitLeft: 0, waitNext: null };
    comboStartStep(0);
    return true;
  }

  function comboStop() {
    if (!comboPlay) return;
    comboPlay = null;
    comboStepSpeed = 1;
    comboPaintChip();
  }

  /** True while a hold is freezing the clock (the tick skips advancing).
   *  The pose stays where the clip ended; particles keep breathing.
   *  (2026.12.21-3) The WAIT counts down the same way - it is the beat
   *  BEFORE the next step starts, so the WHEN knob reads as a frozen
   *  pose, exactly like the hold after a step. */
  function comboHoldTick(dt) {
    const cp = comboPlay;
    if (cp && cp.waitLeft > 0) {
      cp.waitLeft = Math.max(0, cp.waitLeft - dt);
      if (cp.waitLeft <= 0) {
        const go = cp.waitNext;
        cp.waitNext = null;
        if (go !== null && go !== undefined) comboStartStep(go);
      }
      return true;
    }
    if (!cp || !(cp.holdLeft > 0)) return false;
    cp.holdLeft = Math.max(0, cp.holdLeft - dt);
    if (cp.holdLeft <= 0) { cp.held = false; comboAdvance(); }
    return true;
  }

  /** The clip-end hook: when a combo runs, the playhead crossing the
   *  clip's end means the STEP ended - advance, loop or park. True says
   *  the combo handled this frame's wrap; false lets the stock behaviour
   *  (loop, one-shot park) run. */
  function comboAtClipEnd() {
    if (!comboPlay) return false;
    comboAdvance();
    return true;          // the wrap was ours even if the combo stopped
  }

  function comboSpeedMult() {
    return comboPlay ? (comboStepSpeed * comboGlobalSpeed) : 1;
  }

  /** (2026.12.21-3) THE LIVE WHOLE-SEQUENCE SPEED - the chip menu's
   *  slider (0.25x..2x) rides on top of every step's own authored
   *  speed, so "1x / 0.55x and stuff" is a playback knob too, not
   *  only an authoring one. The stage keeps running; nothing rewrites
   *  the preset. */
  function comboSetGlobalSpeed(x) {
    comboGlobalSpeed = Math.max(0.25, Math.min(2, +x || 1));
    comboPaintChip();
    return comboGlobalSpeed;
  }
  window.__comboGlobalSpeed = () => comboGlobalSpeed;
  window.__comboSetGlobalSpeed = comboSetGlobalSpeed;

  /** The stage-bar chip: which combo plays, which step is live.
   *  (2026.12.21-3) "WHERE'S THAT FEATURE?" - the chip is the door now:
   *  it says SEQUENCES, it is on the transport whenever the asset has
   *  clips (even with no presets yet it reads NEW and opens the picker
   *  that composes one), and it names the live step and wait while a
   *  sequence runs. */
  function comboPaintChip() {
    const chip = document.getElementById('combo-chip');
    if (!chip) return;
    const names = (state.animCombos || []);
    const live = !!comboPlay;
    const hasClips = Object.keys(clipsOf() || {}).length > 0;
    // Visible whenever there is something to sequence (clips),
    // something sequenced (combos), or one running - the door never
    // hides just because the presets are empty.
    chip.classList.toggle('hidden', !names.length && !live && !hasClips);
    const lab = document.getElementById('combo-chip-label');
    if (lab) {
      lab.textContent = live
        ? `${comboPlay.name} · ${comboPlay.step + 1}/${comboPlay.combo.steps.length}`
          + (comboPlay.waitLeft > 0 ? ' · wait' : '')
        : (names.length
            ? `sequences (${names.length})`
            : 'sequences · new');
      lab.title = live
        ? 'A sequence is playing - click to pick another, tune its live speed, or stop it'
        : 'ANIMATION SEQUENCES - named chains of this asset\'s clips (jump -> fall -> land), each step with its own speed, wait, hold, effect and sound. Click to play or compose one';
    }
    chip.classList.toggle('border-emerald-400/50', live);
    chip.classList.toggle('text-emerald-200', live);
    chip.classList.toggle('border-violet-400/40', !live && !names.length && hasClips);
  }
  window.comboPaintChip = comboPaintChip;

  window.__studio = {
    get clips() { return clipsOf(); },
    get clip() { return activeClip; },
    get time() { return animTime; },
    get duration() { return animDuration; },
    get meshOk() { return !!(state.mesh && state.mesh.ok); },
    get project() { return (getActiveProject() || {}).id || ''; },
    /* Motion & vfx surfaces, so browser tests can assert on the combat
     * layer without reading pixels: the events on the playing clip, the
     * fx definitions in the payload, and everything fired so far. */
    get events() { return eventsOfClip(); },
    /* (2026.12.18-5) the combo player, for tests and console drivers. */
    get combo() {
      return comboPlay ? { name: comboPlay.name, label: comboPlay.label,
        step: comboPlay.step, steps: comboPlay.combo.steps.length,
        clip: comboPlay.combo.steps[comboPlay.step]
          && comboPlay.combo.steps[comboPlay.step].clip,
        holding: comboPlay.holdLeft > 0 } : null;
    },
    get combos() { return state.animCombos || []; },
    comboStart(n) { return comboStart(n); },
    comboStop() { comboStop(); return true; },
    playClip(n) { return stagePlayClip(n); },
    get fx() { return (state.mesh && state.mesh.fx) || {}; },
    get fired() { return firedLog.slice(); },
    clearFx() { firedLog.length = 0; if (window.VFX) VFX.clear(); },
    fireEvent(ev) { fireStudioEvent(ev); return true; },
    bones() {
      const out = {};
      Object.keys(boneSubs).forEach(n => {
        const sb = boneSubs[n];
        out[n] = {
          pos: [sb.position.x, sb.position.y, sb.position.z],
          rotDeg: [sb.rotation.x, sb.rotation.y, sb.rotation.z].map(r => r * 180 / Math.PI),
          children: sb.children.filter(c => c.userData && c.userData.bone).map(c => c.userData.bone),
        };
      });
      return out;
    },
    seek(t) { animTime = t; poseBones(); updateScrubberUI(); return this.bones(); },
    get lit() { return { on: litMode, lights: gameLightRoot ? gameLightRoot.children.length : 0,
                         data: lightData() }; },
    clipsFromBrief(t) { return clipsFromBrief(t); },
    reveal(pid) { revealAsset(pid, { flash: true }); },
    texlib: {
      open: () => openTexLib(),
      list: () => (state.textureList || []).map(t => ({
        name: t.name, source: t.source, target: t.intent && t.intent.target,
        w: t.w, h: t.h, url: t.url })),
      mine: () => (state.textureList || []).filter(t => t.source === 'imported').map(t => t.name),
      slot: () => texlibSlot,
      pick: (hex) => { texlibSlot = hex; renderTexLib(); return texlibSlot; },
      paint: (name) => {
        const el = document.querySelector(`[data-texlib-tex="${name}"]`);
        if (!el) return 'not offered: ' + name;
        el.click(); return 'clicked ' + name;
      },
      tiles: () => [...document.querySelectorAll('[data-texlib-tex]')].length,
      shown: () => [...document.querySelectorAll('#texlib-body img')].map(i => ({
        src: i.getAttribute('src'), w: i.naturalWidth })),
    },
    probeSlots() {
      const st = (state.mesh && state.mesh.slotTextures) || null;
      const out = { st, meshes: [] };
      if (!assetRoot) return { error: 'no assetRoot' };
      assetRoot.traverse(o => {
        if (!o.geometry) return;
        const a = o.geometry.attributes || {};
        const row = { part: o.userData && o.userData.part, hasPos: !!a.position, hasCol: !!a.color };
        if (a.color && a.position) {
          const C = a.color.array;
          const seen = new Set();
          for (let i = 0; i < C.length; i += 9) seen.add(hexOfVertex(C, i));
          row.hexes = [...seen];
        }
        out.meshes.push(row);
      });
      return out;
    },
    get verts() {
      let n = 0;
      if (assetRoot) {
        assetRoot.traverse(x => {
          if (x.geometry && x.geometry.attributes && x.geometry.attributes.position
              && x.userData && x.userData.part) {
            n += x.geometry.attributes.position.array.length;
          }
        });
      }
      return n;
    },
    get rig() {
      // Model-relative lighting, exposed so the scaling can be tested: the
      // rig distances are multiples of the model's own radius.
      const d = l => l ? +Math.hypot(l.position.x, l.position.y, l.position.z).toFixed(1) : null;
      return { modelRadius, centreY: modelCentreY,
               key: d(keyLight), rim: d(rimLight), bounce: d(bounce),
               sun: d(sunLight) };
    },
    get build() { return { cut: buildCut, heat: buildHeat, levels: buildLevels(),
                           zone: activeZone, zones: zonesOf(),
                           sun: { on: sunOn, azi: sunAzi, ele: sunEle, sky: skyLevel,
                                  intensity: sunLight ? sunLight.intensity : 0 } }; },
    get plan() { return state.blockPlan; },
    get shape() { return { on: state.blockShape, report: state.blockShapeReport }; },
    palette() { return openProjectPalette(); },
    get projects() { return { all: state.workspaces, active: state.settings.activeWorkspaceId || '' }; },
    setProject(id) { return setActiveWorkspace(id); },
    projectHistory(id) { return openProjectHistory(id); },
    get forms() { return activeStyle().forms; },
    get view() {
      const pod = document.getElementById('view-pod');
      const inside = document.getElementById('view-interior');
      const vis = el => !!el && !el.classList.contains('hidden');
      return {
        kind: (state.mesh && state.mesh.kind) || '',
        pod: vis(pod), interior: vis(inside), sunRow: vis(document.getElementById('sb-sun-row')),
        inLeftRail: !!(pod && pod.closest('#left-pod-content')),
        sunOn, sunGizmo, azi: sunAzi, ele: sunEle, sky: skyLevel,
        marker: sunMarker ? {
          visible: sunMarker.visible,
          at: [Math.round(sunMarker.position.x), Math.round(sunMarker.position.y),
               Math.round(sunMarker.position.z)],
          parts: sunMarker.children.length,
          line: !!(sunMarker.userData.line && sunMarker.userData.line.visible),
        } : null,
        showEdges,
        showDims,
        edgeLines: (() => {
          let n = 0, vis = 0;
          if (assetRoot) assetRoot.traverse(o => {
            const ln = o.userData && o.userData.edges;
            if (ln) { n++; if (ln.visible) vis++; }
          });
          return { total: n, visible: vis };
        })(),
        controls: ['sb-sun', 'sb-gizmo', 'sb-edges', 'sb-azi', 'sb-ele', 'sb-sky',
                   'sb-zone', 'sb-cut', 'sb-lit', 'sb-heat']
          .filter(i => document.getElementById(i)).length,
      };
    },
    maps: {
      prompt: () => shelfText('slotmap'),
      // Mirrors the real door, refresh included: an apply that does not
      // re-render proves nothing about whether the texture arrives.
      apply: async (t) => {
        const p = getActiveProject();
        const r = await apiCall('/api/slotmap/apply', {
          method: 'POST', body: JSON.stringify({ projectId: (p || {}).id || '', text: t }),
        });
        state.slotInfo = r;
        await loadTextureList();
        renderSlots();
        await rebuildStage();
        return r;
      },
      shapesPrompt: () => shelfText('blockshapes'),
      shapesApply: (t) => apiCall('/api/blockshapes/apply', {
        method: 'POST', body: JSON.stringify({ text: t }),
      }),
      askVisible: () => !document.getElementById('texlib-askai').classList.contains('hidden'),
      pasteVisible: () => !!document.getElementById('texlib-paste'),
      // (2026.12.18-4) mirrors the real door: the ask covers the asset
      // picked in the library sheet (or the selection / open asset) -
      // never the whole library by itself.
      batchPrompt: () => slotmapPromptFor(texlibAsset ? [texlibAsset] : undefined),
      batchApply: (t) => apiCall('/api/slotmap/apply', {
        method: 'POST', body: JSON.stringify({ text: t }),
      }),
      scope: (v) => {
        const el = document.getElementById('texlib-scope');
        if (v !== undefined) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
        return { scope: texScope, options: [...el.options].map(o => o.value) };
      },
      paintAsset: (id) => {
        const el = document.getElementById('texlib-asset');
        if (id !== undefined) { el.value = id; el.dispatchEvent(new Event('change', { bubbles: true })); }
        return { asset: texlibAsset, options: [...el.options].length };
      },
      offered: () => (state.textureList || []).map(t => ({ name: t.name, fits: t.fits })),
      bound: () => ((texlibInfo || {}).bindings) || {},
      select: (names) => {
        state.selection = Object.values(state.projects)
          .filter(p => names.includes(p.name)).map(p => p.id);
        return state.selection.length;
      },
      steps: () => PROMPT_SHELF.map(p => p.id),
    },
    batch: {
      stage: () => bulkStage,
      items: () => bulkItems.map(i => ({ name: i.name, track: i.track, brief: i.brief })),
      go: (n) => { setBulkStage(n); return bulkStage; },
      type: (txt) => {
        const el = document.getElementById('bulk-input');
        el.value = txt; el.dispatchEvent(new Event('input', { bubbles: true }));
        return bulkLines().length;
      },
      paste: (txt) => {
        const el = document.getElementById('bulk-results');
        el.value = txt; el.dispatchEvent(new Event('input', { bubbles: true }));
        return (document.getElementById('bulk-match-note').textContent || '');
      },
      prompt: () => document.getElementById('bulk-prompt-body').textContent || '',
      label: () => document.getElementById('confirm-bulk-btn').textContent,
      visible: () => [1, 2, 3].filter(n =>
        !document.getElementById('bulk-stage-' + n).classList.contains('hidden')),
      next: () => document.getElementById('confirm-bulk-btn').click(),
      open: (o) => { openBulk(o || { have: false, batch: true }); return bulkStage; },
      count: () => Object.keys(state.projects).length,
      made: (names) => Object.values(state.projects)
        .filter(p => names.includes(p.name))
        .map(p => ({ name: p.name, track: resolvedTrack(p),
                     brief: (p.brief || '').slice(0, 40) })),
    },
    get slotTrace() { return slotTrace; },
    get textured() {
      const out = [];
      if (assetRoot) {
        assetRoot.traverse(o => {
          if (o.geometry && o.geometry.attributes && o.geometry.attributes.uv) {
            const ms = Array.isArray(o.material) ? o.material : [o.material];
            out.push({ part: o.userData.part,
                       uvs: o.geometry.attributes.uv.array.length,
                       pos: o.geometry.attributes.position.array.length,
                       groups: (o.geometry.groups || []).length,
                       mats: ms.length,
                       maps: ms.filter(m => m && m.map).length,
                       mapUrls: ms.map(m => (m && m.map && (m.map.url || m.map.src)) || '').filter(Boolean),
                       hasMap: ms.some(m => m && m.map) });
          }
        });
      }
      return { slots: (state.mesh && state.mesh.slotTextures) || null, meshes: out };
    },
  };

