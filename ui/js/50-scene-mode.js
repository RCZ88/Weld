/* =====================================================================
 * DesignBridge Studio - 50-scene-mode.js
 * SCENE MODE - several assets on one stage.
 *
 * The stage showed one asset at a time, so "how do these look together"
 * could only be answered by imagination. Scene mode keeps the whole stage
 * pipeline - the same compiler, the same lighting rig, the same floor -
 * but holds any number of placed assets: pick them from the library, drag
 * them around the ground, turn and scale them by hand or by number, and
 * save the arrangement as a scene. Geometry always compiles from the live
 * source, so improving an asset improves every scene it is in.
 *                                            (2026.12.23-6)
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  let sceneModeOn = false;
  let sceneRoot = null;             // holds every placed item
  const sceneItems = [];            // {pid, name, commit, grp, sel ring}
  let sceneSelIdx = -1;
  let sceneDrag = null;             // active drag state
  let scenePanel = null;

  const SCENE_DARK = 0x0e1118;

  /* ------------------------------------------------------------------ *
   * Enter / leave
   * ------------------------------------------------------------------ */
  function setSceneMode(on) {
    if (on === sceneModeOn) return;
    if (!HAS3D) { toast('3D STAGE OFF', 'Scene mode needs the live viewport.', 'warn'); return; }
    sceneModeOn = on;
    const btn = document.getElementById('scene-mode-btn');
    if (btn) {
      btn.classList.toggle('bg-white', on);
      btn.classList.toggle('text-zinc-950', on);
      btn.classList.toggle('shadow-glow-white', on);
    }
    // The panel is a SURFACE of the right slab now, like AUTOMATE: the
    // slab carries .scene-open, the CSS swaps the content, and nothing
    // floats over the stage. It used to be an immovable overlay at
    // left-6/top-24 that covered the left pod.
    const slab = document.getElementById('right-slab-content');
    if (on) {
      if (window.__worldModeOn) setWorldMode(false);
      if (typeof automateOpen !== 'undefined' && automateOpen) setAutomateOpen(false);
      assetRoot.visible = false;
      // (2026.12.23-6) the single-asset stage's SCALE REFERENCE hides with
      // the stage itself (05-stage-core owns it; a rebuild brings it back).
      if (window.setScaleRefVisible) window.setScaleRefVisible(false);
      sceneRoot = sceneRoot || new THREE.Group();
      scene.add(sceneRoot);
      if (slab) slab.classList.add('scene-open');
      frameScene();
      toast('SCENE MODE', 'Add assets from the panel; drag them on the floor to place them.', 'ok');
    } else {
      if (slab) slab.classList.remove('scene-open');
      clearSceneItems();
      if (sceneRoot) { scene.remove(sceneRoot); }
      assetRoot.visible = true;
      rebuildStage();
    }
    paintSlabModeButtons();
    if (window._paintModeRail) window._paintModeRail();
  }

  /** The segmented control in the slab header: which surface is live. */
  function paintSlabModeButtons() {
    const ids = [['slab-mode-cad', !sceneModeOn && !window.__worldModeOn && !(typeof automateOpen !== 'undefined' && automateOpen)],
                 ['slab-mode-auto', (typeof automateOpen !== 'undefined') && automateOpen],
                 ['slab-mode-scene', sceneModeOn],
                 ['slab-mode-world', window.__worldModeOn === true]];
    ids.forEach(([id, on]) => {
      const b = document.getElementById(id);
      if (!b) return;
      b.classList.toggle('bg-white', on);
      b.classList.toggle('text-zinc-950', on);
      b.classList.toggle('text-zinc-400', !on);
    });
    const t = document.getElementById('slab-title');
    const s = document.getElementById('slab-sub');
    const auto = (typeof automateOpen !== 'undefined') && automateOpen;
    if (t) t.textContent = window.__worldModeOn ? 'WORLD BUILDER'
      : sceneModeOn ? 'SCENE STAGE'
      : auto ? 'AI ROUND TRIP' : 'CAD PROMPT ENGINE';
    if (s) s.textContent = window.__worldModeOn ? 'BLOCKS · MATERIALS · ASSETS'
      : sceneModeOn ? 'PLACE · ARRANGE · SAVE'
      : auto ? 'ROLES · PROMPTS · PLANS' : 'SYNTHETIC TOPOLOGY LOOP';
    // (2026.12.23-7) WHY: "the current state of the canvas mode is
    // unclear. make SURE THAT IT HAS A PROPER FEATURE AND PROPER PURPOSE
    // THERE." Every switch (CAD / AUTO / SCENE / WORLD) funnels through
    // this one painter, so the mode purpose strip (119-mode-purpose.js)
    // repaints with it: one line under the header naming what the live
    // surface is for and the first move. The guard is because 119 loads
    // after this file - the first paint before it exists is CAD's.
    if (window._paintModePurpose) window._paintModePurpose();
  }
  window._paintSlabModeButtons = paintSlabModeButtons;

  function clearSceneItems() {
    while (sceneItems.length) {
      const it = sceneItems.pop();
      sceneRoot.remove(it.grp);
      disposeStageObject(it.grp);
    }
    sceneSelIdx = -1;
    renderScenePanel();
  }

  /* ------------------------------------------------------------------ *
   * Adding assets
   *
   * (2026.12.23-6) QUIET PLACEMENT: loading a saved scene (or a MULTI
   * batch) used to fire one 'PLACED' toast per model. opts.quiet kills
   * the per-model toast and returns an outcome object {ok, name,
   * error} for the caller to aggregate into ONE summary. Manual single
   * placements (a picker click, a library card click) call this with no
   * opts and keep their toast, exactly as before.
   * ------------------------------------------------------------------ */
  async function addAssetToScene(pid, opts = {}) {
    const quiet = !!(opts && opts.quiet);
    const fail = (error, title, detail, tone, name) => {
      if (!quiet) toast(title, detail, tone);
      return { ok: false, error, name: name || title };
    };
    const p = state.projects[pid];
    if (!p) return quiet ? { ok: false, error: 'NOT IN THE LIBRARY', name: pid } : undefined;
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
    // Spread newcomers in an arc so ten drops do not stack invisibly.
    const n = sceneItems.length;
    const ang = n * 0.9, r = 26 + (n % 4) * 9;
    const grp = new THREE.Group();
    grp.add(built.grp);
    grp.position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
    // A soft ring under the item: reads as "this is placed here", and the
    // selected one brightens so the selection is visible from any angle.
    const ringGeo = new THREE.RingGeometry(built.radius * 0.5 + 2, built.radius * 0.5 + 3.2, 48);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0x10b981, transparent: true, opacity: 0.0, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    grp.add(ring);
    sceneRoot.add(grp);
    // The rig's bone subs ride the item (a timeline `clip` step poses
    // them, exactly like a placed world asset) - the timeline feature
    // (78-scene-timeline.js) reads them from here.
    sceneItems.push({ pid, name: proj.name, commit: head.id, grp, ring,
                       radius: built.radius, boneSubs: built.boneSubs || null,
                       clips: payload.animations || null,
                       sfxDefs: payload.sfx || {} });
    sceneSelIdx = sceneItems.length - 1;
    frameScene();
    renderScenePanel();
    if (!quiet) {
      toast('PLACED', `${proj.name} is on the stage — drag it, or use the panel for exact numbers.`, 'ok');
    }
    return { ok: true, name: proj.name };
  }

  function removeSceneItem(i) {
    const it = sceneItems[i];
    if (!it) return;
    sceneRoot.remove(it.grp);
    disposeStageObject(it.grp);
    sceneItems.splice(i, 1);
    sceneSelIdx = Math.min(sceneSelIdx, sceneItems.length - 1);
    renderScenePanel();
    frameScene();
  }

  /* ------------------------------------------------------------------ *
   * Selection + drag on the floor
   * ------------------------------------------------------------------ *
   * (2026.12.16-4) THE RELEASE CONTRACT. The old drag started the
   * instant an item was clicked and followed the pointer forever -
   * "when I click on something, it stays on my mouse pointer and I am
   * unable to release it", and one grazing-angle raycast swept it
   * hundreds of units away. Now:
   *   - a click SELECTS; the drag begins only after the pointer moves
   *     6px while held, so nothing teleports onto the cursor;
   *   - one pointer event can move the item at most SCENE_MAX_STEP
   *     units, so a bad raycast can never fling it;
   *   - the item is clamped to the ARENA (a settable radius with a
   *     visible boundary ring), so nothing can be dragged to infinity;
   *   - clicking EMPTY FLOOR releases the selection (Esc does too),
   *   - Esc also drops an in-flight drag where it is.
   * ------------------------------------------------------------------ */
  const SCENE_DRAG_THRESHOLD = 6;    // px the pointer must travel to start a drag
  const SCENE_MAX_STEP = 30;         // units one pointer event may move an item

  /* THE ARENA - "we can set a limit on how big the arena is for us to
   * place these models so that they don't go too far." A radius in
   * stage units, remembered per browser; a ring on the floor shows it. */
  let sceneArenaRing = null;
  function sceneArenaRadius() {
    try {
      return Math.max(20, parseFloat(localStorage.getItem('designbridge.scene.arena')) || 150);
    } catch { return 150; }
  }
  function setSceneArenaRadius(v) {
    const lim = Math.max(20, Math.min(2000, parseFloat(v) || 150));
    try { localStorage.setItem('designbridge.scene.arena', String(lim)); } catch {}
    rebuildSceneArenaRing();
    return lim;
  }
  function sceneClampToArena(obj) {
    if (!obj) return;
    const lim = sceneArenaRadius();
    obj.position.x = THREE.MathUtils.clamp(obj.position.x, -lim, lim);
    obj.position.z = THREE.MathUtils.clamp(obj.position.z, -lim, lim);
  }
  function rebuildSceneArenaRing() {
    if (!sceneRoot) return;
    if (sceneArenaRing) {
      sceneRoot.remove(sceneArenaRing);
      if (sceneArenaRing.geometry) sceneArenaRing.geometry.dispose();
      if (sceneArenaRing.material) sceneArenaRing.material.dispose();
      sceneArenaRing = null;
    }
    const lim = sceneArenaRadius();
    // A dashed-looking boundary: two thin rings, the outer amber, so it
    // reads as "the edge of the work area", not an asset's selection ring.
    const geo = new THREE.RingGeometry(lim - 0.7, lim, 160);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b, transparent: true, opacity: 0.4, side: THREE.DoubleSide });
    sceneArenaRing = new THREE.Mesh(geo, mat);
    sceneArenaRing.rotation.x = -Math.PI / 2;
    sceneArenaRing.position.y = 0.03;
    sceneRoot.add(sceneArenaRing);
  }

  function selectSceneItem(i) {
    sceneSelIdx = i;
    sceneItems.forEach((it, idx) => {
      it.ring.material.opacity = idx === i ? 0.85 : 0.0;
      it.ring.material.color.setHex(idx === i ? 0x10b981 : 0x64748b);
    });
    renderScenePanel();
  }

  function sceneReleaseSelection() {
    if (sceneDrag) sceneDrag = null;      // an in-flight drag drops here
    if (sceneSelIdx !== -1) selectSceneItem(-1);
  }

  /* THE SCENE KEYS - rotate, nudge, scale, delete, release. Remappable
   * through the CONTROLS panel (100-controls.js stores the overrides;
   * the defaults hold when it has not loaded). */
  function dbSceneKey(action) {
    try { return (window.dbKeyFor && window.dbKeyFor(action)) || ''; } catch { return ''; }
  }
  function wireSceneKeys() {
    window.addEventListener('keydown', ev => {
      if (!sceneModeOn || !sceneItems.length) return;
      if (typeof typing === 'function' && typing(ev.target)) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const it = sceneItems[sceneSelIdx];
      const key = (ev.key || '').toLowerCase();
      const step = ev.shiftKey ? 5 : 1;
      const rotateBy = (deg) => {
        if (!it) return;
        it.grp.rotation.y = THREE.MathUtils.degToRad(
          THREE.MathUtils.radToDeg(it.grp.rotation.y) + deg);
        sceneUpdateReadouts();
      };
      if (key === 'escape') {
        ev.preventDefault();
        sceneReleaseSelection();
        return;
      }
      if (!it) return;
      const kL = dbSceneKey('scene.rotateL') || 'q';
      const kR = dbSceneKey('scene.rotateR') || 'e';
      const kUp = dbSceneKey('scene.scaleUp') || '+';
      const kDn = dbSceneKey('scene.scaleDown') || '-';
      if (key === kL) { ev.preventDefault(); rotateBy(ev.shiftKey ? -5 : -15); }
      else if (key === kR) { ev.preventDefault(); rotateBy(ev.shiftKey ? 5 : 15); }
      else if (key === kUp || key === 'equal' || key === '=') {
        ev.preventDefault();
        it.grp.scale.multiplyScalar(1.1); sceneUpdateReadouts(); frameScene();
      }
      else if (key === kDn || key === '-') {
        ev.preventDefault();
        it.grp.scale.multiplyScalar(Math.max(0.05, 1 / 1.1)); sceneUpdateReadouts(); frameScene();
      }
      else if (key === 'delete' || key === 'backspace') {
        ev.preventDefault();
        removeSceneItem(sceneSelIdx);
      }
      else if (key.startsWith('arrow')) {
        ev.preventDefault();
        const d = {
          arrowleft: [-step, 0], arrowright: [step, 0],
          arrowup: [0, -step], arrowdown: [0, step],
        }[key];
        if (d) {
          it.grp.position.x += d[0]; it.grp.position.z += d[1];
          sceneClampToArena(it.grp);
          sceneUpdateReadouts();
        }
      }
    });
  }

  function sceneRaycastFloor(ev) {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    return rc.ray.intersectPlane(plane, hit) ? hit : null;
  }

  function scenePick(ev) {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    const hits = rc.intersectObjects(sceneRoot ? sceneRoot.children : [], true);
    for (const h of hits) {
      let o = h.object;
      while (o && o.parent !== sceneRoot) o = o.parent;
      const idx = sceneItems.findIndex(it => it.grp === o);
      if (idx >= 0) return idx;
    }
    return -1;
  }

  function wireSceneDrag() {
    const el = renderer.domElement;
    el.addEventListener('pointerdown', ev => {
      if (!sceneModeOn || ev.button !== 0) return;
      const hit = scenePick(ev);
      if (hit >= 0) {
        selectSceneItem(hit);
        sceneDrag = { idx: hit, off: null, sx: ev.clientX, sy: ev.clientY, moved: false };
        // (2026.12.16-4) A stale or synthetic pointer id throws
        // NotFoundError and would kill the whole handler - the drag
        // works without capture, so capture is best-effort.
        try { el.setPointerCapture(ev.pointerId); } catch {}
      } else if (sceneSelIdx !== -1) {
        // Clicking empty floor RELEASES the selection - the affordance
        // the stage never had (Esc releases too).
        sceneReleaseSelection();
      }
    });
    el.addEventListener('pointermove', ev => {
      if (!sceneModeOn || !sceneDrag) return;
      // A press that stays put is a selection, not a drag.
      if (!sceneDrag.moved) {
        if (Math.hypot(ev.clientX - sceneDrag.sx, ev.clientY - sceneDrag.sy)
            < SCENE_DRAG_THRESHOLD) return;
        sceneDrag.moved = true;
      }
      const floor = sceneRaycastFloor(ev);
      if (!floor) return;
      const it = sceneItems[sceneDrag.idx];
      if (!it) { sceneDrag = null; return; }
      if (!sceneDrag.off) {
        sceneDrag.off = { x: floor.x - it.grp.position.x, z: floor.z - it.grp.position.z };
      }
      let nx = floor.x - sceneDrag.off.x, nz = floor.z - sceneDrag.off.z;
      // One event, one bounded step: a grazing camera ray used to turn a
      // 2px twitch into a 300-unit sweep ("it keeps going far away").
      const prev = it.grp.position;
      nx = THREE.MathUtils.clamp(nx, prev.x - SCENE_MAX_STEP, prev.x + SCENE_MAX_STEP);
      nz = THREE.MathUtils.clamp(nz, prev.z - SCENE_MAX_STEP, prev.z + SCENE_MAX_STEP);
      it.grp.position.x = Math.round(nx * 10) / 10;
      it.grp.position.z = Math.round(nz * 10) / 10;
      sceneClampToArena(it.grp);
      // (2026.12.6-3) A DRAG NO LONGER REBUILDS THE WHOLE PANEL PER
      // POINTERMOVE. The old full renderScenePanel() per move rebuilt
      // every item card, every input and every listener 60+ times a
      // second — jank that read as "the site freezes while I drag".
      // The drag itself changed nothing but the dragged item's numbers,
      // so the drag updates exactly those inputs in place; the full
      // rebuild happens once, on pointerup.
      sceneUpdateReadouts();
    });
    const drop = () => {
      if (sceneDrag) renderScenePanel();   // one full paint when the drag ends
      sceneDrag = null;
    };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
  }

  /** The drag's in-place readout: the selected item's x/z inputs only. */
  function sceneUpdateReadouts() {
    const it = sceneItems[sceneSelIdx];
    if (!it || !sceneDrag || sceneDrag.idx !== sceneSelIdx) return;
    const host = document.getElementById('scene-items');
    if (!host) return;
    const ins = host.querySelectorAll('[data-scene-pos]');
    const p = it.grp.position;
    [p.x, p.y, p.z].forEach((v, k) => {
      const inp = host.querySelector(`[data-scene-pos="${k}"]`);
      if (inp && document.activeElement !== inp) inp.value = Math.round(v * 10) / 10;
    });
    void ins;
  }

  /* ------------------------------------------------------------------ *
   * Framing: the grid and the camera take the whole scene in.
   * ------------------------------------------------------------------ */
  function frameScene() {
    if (!sceneRoot || !sceneItems.length) return;
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    sceneItems.forEach(it => {
      const r = it.radius * (it.grp.scale.x || 1);
      mnx = Math.min(mnx, it.grp.position.x - r); mxx = Math.max(mxx, it.grp.position.x + r);
      mnz = Math.min(mnz, it.grp.position.z - r); mxz = Math.max(mxz, it.grp.position.z + r);
    });
    const span = Math.max(mxx - mnx, mxz - mnz, 30) * 1.35;
    buildGrid(Math.ceil(span));
    modelRadius = Math.max(20, span / 2);      // the studio rig lights the scene bounds
    fitStudioRig();
    setCameraPreset('iso', true);
  }

  /* ------------------------------------------------------------------ *
   * The panel: items, exact numbers, save / load.
   * ------------------------------------------------------------------ */
  function sceneItemsPayload() {
    return sceneItems.map(it => ({
      asset: it.pid, commit: it.commit,
      pos: [it.grp.position.x, it.grp.position.y, it.grp.position.z],
      rotY: Math.round(THREE.MathUtils.radToDeg(it.grp.rotation.y) * 10) / 10,
      scale: Math.round((it.grp.scale.x || 1) * 1000) / 1000,
    }));
  }

  function renderScenePanel() {
    const host = document.getElementById('scene-items');
    if (!host) return;
    if (!sceneItems.length) {
      // (2026.12.23-7) WHY: "the current state of the canvas mode is
      // unclear. make SURE THAT IT HAS A PROPER FEATURE AND PROPER
      // PURPOSE THERE... if there is, then implement it there and like
      // MAKE IT ALIVE AGAIN." An empty scene stage used to say only
      // "Nothing placed yet" - a dead end that named no purpose and no
      // move. The empty state now carries the surface's NAME, its
      // purpose in one sentence, and the two first moves: ADD AN ASSET
      // (the panel's own picker door, the same handler #scene-add uses)
      // and HOW IT WORKS (the manual packer, narrowed to THE FEATURE
      // BRIEFING). It vanishes with the first placed asset - this
      // branch is only painted while the stage is empty.
      host.innerHTML = `
        <div id="scene-empty-card" class="px-2.5 py-2.5 rounded-2xl bg-emerald-400/[0.05] border border-emerald-400/25 flex flex-col gap-1.5">
          <div class="font-mono text-[11px] font-bold text-emerald-200 uppercase tracking-wider">SEVERAL ASSETS, ONE STAGE</div>
          <div class="font-mono text-[9.5px] text-zinc-400 leading-relaxed">Arrange finished assets together on one lit floor — drag them on the ground, turn and scale them, light them, then save the whole arrangement as a scene you can load back.</div>
          <div class="flex items-center gap-1.5">
            <button id="scene-empty-add" class="flex-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10px] font-bold tactile-btn">ADD AN ASSET</button>
            <button id="scene-empty-how" class="px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn">HOW IT WORKS</button>
          </div>
        </div>`;
      const addBtn = host.querySelector('#scene-empty-add');
      if (addBtn) addBtn.addEventListener('click', () => openSceneAssetPicker());
      const howBtn = host.querySelector('#scene-empty-how');
      if (howBtn) howBtn.addEventListener('click', () => {
        if (window.openManualPackerAt) window.openManualPackerAt('features',
          'The manual packer, narrowed to THE FEATURE BRIEFING — the studio, feature by feature, the scene stage included. Tick it, COPY THE PROMPT, paste it to your AI.');
        else if (window.openManualPacker) window.openManualPacker();
      });
      return;
    }
    host.innerHTML = sceneItems.map((it, i) => {
      const sel = i === sceneSelIdx;
      const p = it.grp.position, r = it.grp.rotation.y, s = it.grp.scale.x || 1;
      return `<div class="px-2 py-1.5 rounded-xl ${sel ? 'bg-emerald-400/10 ring-1 ring-emerald-400/30' : 'bg-white/[0.04]'} mb-1 flex flex-col gap-1">
        <div class="flex items-center gap-1.5">
          <button class="font-mono text-[10px] font-bold ${sel ? 'text-emerald-200' : 'text-zinc-200'} text-left truncate flex-1 tactile-btn hover:text-white" data-scene-sel="${i}">${escapeHtml(it.name)}</button>
          <button class="w-5 h-5 rounded-md hover:bg-red-500/25 text-zinc-400 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" data-scene-del="${i}" title="Remove">
            <span class="material-symbols-outlined text-[12px]">close</span></button>
        </div>
        ${sel ? `<div class="grid grid-cols-3 gap-1">
          ${['x', 'y', 'z'].map((ax, k) => `<input class="scene-pos bg-black/50 border border-white/[0.1] rounded-md px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-200 focus:ring-0" data-scene-pos="${k}" value="${Math.round(p[ax === 'x' ? 'x' : ax === 'y' ? 'y' : 'z'] * 10) / 10}" placeholder="${ax}"/>`).join('')}
          <div class="flex gap-0.5">
            <button class="flex-1 px-0.5 rounded-md bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.1] font-mono text-[9px] text-zinc-200 tactile-btn" data-scene-rot-l="${i}" title="Turn 15° counter-clockwise (Q; Shift = 5°)">↺</button>
            <input class="scene-rot bg-black/50 border border-white/[0.1] rounded-md px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-200 focus:ring-0 w-10 min-w-0" data-scene-rot="1" value="${Math.round(THREE.MathUtils.radToDeg(r) * 10) / 10}" placeholder="turn°"/>
            <button class="flex-1 px-0.5 rounded-md bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.1] font-mono text-[9px] text-zinc-200 tactile-btn" data-scene-rot-r="${i}" title="Turn 15° clockwise (E; Shift = 5°)">↻</button>
          </div>
          <input class="scene-scale bg-black/50 border border-white/[0.1] rounded-md px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-200 focus:ring-0" data-scene-scale="1" value="${Math.round(s * 1000) / 1000}" placeholder="scale"/>
          <button class="px-1 rounded-md bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.1] font-mono text-[9px] text-zinc-200 tactile-btn" data-scene-dup="${i}" title="Duplicate">DUP</button>
        </div>
        ${it.clips && Object.keys(it.clips).length ? `
        <button class="w-full flex items-center gap-1 px-1.5 py-1 rounded-md bg-black/40 hover:bg-black/60 border border-white/[0.09] font-mono text-[9px] text-zinc-300 tactile-btn justify-start" data-scene-clip="${i}"
          title="Pick the clip this actor plays - hover a clip to preview it live, the pencil edits the clip itself">
          <span class="material-symbols-outlined text-[11px] text-sky-300 shrink-0">animation</span>
          <span class="truncate">${it.clip && it.clip.keys ? (Object.entries(it.clips).find(([n, o]) => o === it.clip)?.[0] || 'clip') : 'stand still'}</span>
          <span class="material-symbols-outlined text-[11px] text-zinc-500 shrink-0 ml-auto">expand_more</span>
        </button>` : ''}` : ''}
      </div>`;
    }).join('');
    host.querySelectorAll('[data-scene-sel]').forEach(b =>
      b.addEventListener('click', () => selectSceneItem(Number(b.dataset.sceneSel))));
    host.querySelectorAll('[data-scene-del]').forEach(b =>
      b.addEventListener('click', () => removeSceneItem(Number(b.dataset.sceneDel))));
    host.querySelectorAll('[data-scene-dup]').forEach(b =>
      b.addEventListener('click', async () => {
        const i = Number(b.dataset.sceneDup);
        const it = sceneItems[i];
        await addAssetToScene(it.pid);
        const nu = sceneItems[sceneItems.length - 1];
        if (nu && it) {
          nu.grp.position.set(it.grp.position.x + it.radius + 4, it.grp.position.y, it.grp.position.z);
          nu.grp.rotation.y = it.grp.rotation.y;
          nu.grp.scale.copy(it.grp.scale);
        }
        renderScenePanel();
      }));
    const it = sceneItems[sceneSelIdx];
    if (it) {
      host.querySelectorAll('[data-scene-rot-l]').forEach(b =>
        b.addEventListener('click', () => {
          it.grp.rotation.y = THREE.MathUtils.degToRad(
            THREE.MathUtils.radToDeg(it.grp.rotation.y) - (b.shiftKey ? 5 : 15));
          renderScenePanel();
        }));
      host.querySelectorAll('[data-scene-rot-r]').forEach(b =>
        b.addEventListener('click', () => {
          it.grp.rotation.y = THREE.MathUtils.degToRad(
            THREE.MathUtils.radToDeg(it.grp.rotation.y) + (b.shiftKey ? 5 : 15));
          renderScenePanel();
        }));
      host.querySelectorAll('[data-scene-pos]').forEach(inp =>
        inp.addEventListener('change', () => {
          const v = parseFloat(inp.value);
          if (isNaN(v)) return;
          it.grp.position.setComponent(Number(inp.dataset.scenePos),
            inp.dataset.scenePos === '0' || inp.dataset.scenePos === '2'
              ? THREE.MathUtils.clamp(v, -sceneArenaRadius(), sceneArenaRadius()) : v);
          sceneClampToArena(it.grp);
          frameScene();
        }));
      const rot = host.querySelector('[data-scene-rot]');
      if (rot) rot.addEventListener('change', () => {
        const v = parseFloat(rot.value);
        if (!isNaN(v)) it.grp.rotation.y = THREE.MathUtils.degToRad(v);
      });
      const sc = host.querySelector('[data-scene-scale]');
      if (sc) sc.addEventListener('change', () => {
        const v = parseFloat(sc.value);
        if (!isNaN(v) && v > 0) it.grp.scale.setScalar(v);
        frameScene();
      });
      // (2026.12.5-3) THE CLIP PICKER on a placed actor: the same custom
      // popup the world uses - details per clip, hover previews the clip
      // live on this actor, the pencil edits the clip as a new revision.
      const cp = host.querySelector('[data-scene-clip]');
      if (cp) cp.addEventListener('click', () => {
        const was = it.clip || null;
        const nameOf = c => Object.entries(it.clips || {})
          .find(([n, o]) => o === c || n === c)?.[0] || '';
        openClipPicker({
          anchor: cp,
          clips: it.clips || {},
          current: nameOf(was),
          projectName: it.name,
          projectId: it.pid,
          onPick: v => {
            // sceneTLClip evaluates the clip OBJECT, so the picker's name
            // resolves through the actor's own clips map.
            it.clip = v && it.clips[v] ? it.clips[v] : null;
            it.clipT = 0;
            renderScenePanel();
          },
          onHover: v => {
            it.clip = (v && it.clips[v]) ? it.clips[v] : was;
            it.clipT = 0;
          },
        });
      });
    }
  }

  async function saveCurrentScene() {
    if (!sceneItems.length) { toast('NOTHING TO SAVE', 'Place at least one asset.', 'warn'); return; }
    const name = await askText({
      title: 'SAVE THE SCENE', label: 'scene name',
      help: 'Which assets stand where. The geometry itself is not frozen - assets keep improving.',
      value: (window._lastSceneName || ''),
    });
    if (!name || !name.trim()) return;
    window._lastSceneName = name.trim();
    try {
      const r = await apiCall('/api/scenes/save', {
        method: 'POST',
        body: JSON.stringify({ id: window._lastSceneId || '', name: name.trim(),
                               items: sceneItemsPayload() }),
      });
      window._lastSceneId = r.id;
      toast('SCENE SAVED', `${name.trim()} · ${sceneItems.length} item(s)`, 'ok');
      renderSceneList();
    } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
  }

  async function renderSceneList() {
    const host = document.getElementById('scene-saved');
    if (!host) return;
    let scenes = [];
    try { scenes = (await apiCall('/api/scenes', { method: 'POST', body: '{}' })).scenes || []; }
    catch { return; }
    state.scenes = scenes;
    host.innerHTML = scenes.length
      ? scenes.map(s => `<div class="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-white/[0.04] mb-1">
          <button class="flex-1 text-left font-mono text-[10px] text-zinc-200 hover:text-white truncate tactile-btn" data-scene-load="${s.id}">${escapeHtml(s.name)} <span class="text-zinc-600">${s.items.length}</span></button>
          <button class="w-5 h-5 rounded-md hover:bg-red-500/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" data-scene-rm="${s.id}" title="Delete">
            <span class="material-symbols-outlined text-[12px]">delete</span></button>
        </div>`).join('')
      : '<div class="px-2 py-1.5 font-mono text-[9.5px] text-zinc-600">no saved scenes yet</div>';
    host.querySelectorAll('[data-scene-load]').forEach(b =>
      b.addEventListener('click', () => loadSceneById(b.dataset.sceneLoad)));
    host.querySelectorAll('[data-scene-rm]').forEach(b =>
      b.addEventListener('click', async () => {
        await apiCall('/api/scenes/delete', {
          method: 'POST', body: JSON.stringify({ id: b.dataset.sceneRm }) });
        renderSceneList();
      }));
  }

  async function loadSceneById(sid) {
    // Self-sufficient: fetch the list if it is not in state yet, so loading
    // works even before renderSceneList has had its turn.
    let s = (state.scenes || []).find(x => x.id === sid);
    if (!s) {
      try {
        const r = await apiCall('/api/scenes', { method: 'POST', body: '{}' });
        state.scenes = r.scenes || [];
        s = state.scenes.find(x => x.id === sid);
      } catch {}
    }
    if (!s) { toast('SCENE MISSING', 'That scene is not on the server any more.', 'warn'); return; }
    if (!sceneModeOn) setSceneMode(true);
    clearSceneItems();
    // (2026.12.23-6) the load loop is QUIET: the busy bar carries the
    // count ("4 / 12 · the model's name") instead of a toast per model,
    // and ONE summary lands at the end.
    const total = s.items.length;
    const failures = [];
    let placedCount = 0;
    await withBusy('LOADING SCENE', async () => {
      let i = 0;
      for (const it of s.items) {
        i++;
        busyProgress(i, total, ((state.projects[it.asset] || {}).name) || it.asset);
        const out = await addAssetToScene(it.asset, { quiet: true });
        if (out && out.ok) {
          placedCount++;
          const placed = sceneItems[sceneItems.length - 1];
          if (placed) {
            placed.grp.position.set(it.pos[0], it.pos[1], it.pos[2]);
            placed.grp.rotation.y = THREE.MathUtils.degToRad(it.rotY || 0);
            placed.grp.scale.setScalar(it.scale || 1);
          }
        } else if (out) {
          failures.push({ name: out.name || it.asset, error: out.error });
        }
      }
    });
    window._lastSceneId = sid;
    window._lastSceneName = s.name;
    frameScene();
    renderScenePanel();
    if (failures.length) {
      const shown = failures.slice(0, 3).map(f => `${f.name} — ${f.error}`).join(' · ');
      const more = failures.length > 3 ? ` · +${failures.length - 3} more` : '';
      toast(`SCENE LOADED — ${placedCount} placed, ${failures.length} failed`,
        `${shown}${more}`, 'warn');
    } else {
      toast('SCENE LOADED', `${s.name} · ${s.items.length} item(s)`, 'ok');
    }
  }

  /* ------------------------------------------------------------------ *
   * The panel DOM + wiring, created once.
   * ------------------------------------------------------------------ */
  (function createScenePanel() {
    if (document.getElementById('scene-panel')) return;
    const panel = document.createElement('div');
    panel.id = 'scene-panel';
    // Docked in the right slab: the CSS (studio.css) positions it under
    // the slab header and swaps it in when the slab carries .scene-open.
    panel.className = 'flex-col gap-2';
    panel.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[15px] text-emerald-300">theater_comedy</span>
        <span class="font-mono text-[11px] font-bold text-white uppercase tracking-wider">Scene</span>
        <div class="flex-1"></div>
        <button id="scene-exit" class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-300 tactile-btn">EXIT</button>
      </div>
      <div class="flex items-center gap-1.5">
        <button id="scene-add" class="flex-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10px] font-bold tactile-btn">ADD AN ASSET</button>
        <button id="scene-add-sel" class="px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn" title="Place every asset selected in the library">SELECTED</button>
      </div>
      <div id="scene-items" class="flex flex-col max-h-64 overflow-y-auto pr-0.5"></div>
      <div class="pt-1.5 border-t border-white/[0.08] flex items-center gap-1.5">
        <button id="scene-save" class="flex-1 px-2.5 py-1.5 rounded-xl bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[10px] font-bold text-emerald-200 tactile-btn">SAVE SCENE</button>
      </div>
      <div class="flex items-center gap-1.5">
        <span class="font-mono text-[8.5px] text-zinc-500 shrink-0" title="Nothing can be placed or dragged beyond this radius - the amber ring on the floor is the edge">ARENA RADIUS</span>
        <input id="scene-arena-input" type="number" min="20" max="2000" step="10"
          class="w-16 bg-black/50 border border-white/[0.1] rounded-md px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-200 focus:outline-none"/>
        <button id="scene-arena-set" class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.1] font-mono text-[8.5px] font-semibold text-zinc-200 tactile-btn">SET</button>
      </div>
      <div class="font-mono text-[8px] text-zinc-600 leading-snug">
        click = select · drag = move (within the arena) · Q/E turn · arrows nudge · +/- scale · Esc or click the floor = release · Del removes · <button id="scene-controls-link" class="underline hover:text-zinc-300">all controls</button>
      </div>
      <div id="scene-saved" class="flex flex-col max-h-36 overflow-y-auto pr-0.5"></div>`;
    // The slab, not the body: same dock as AUTOMATE.
    (document.getElementById('right-slab-content') || document.body).appendChild(panel);
    panel.querySelector('#scene-exit').addEventListener('click', () => setSceneMode(false));
    panel.querySelector('#scene-save').addEventListener('click', saveCurrentScene);
    // (2026.12.16-4) the ARENA: set the radius, clamp everything in.
    panel.querySelector('#scene-arena-set').addEventListener('click', () => {
      const v = setSceneArenaRadius(panel.querySelector('#scene-arena-input').value);
      sceneItems.forEach(it2 => sceneClampToArena(it2.grp));
      renderScenePanel();
      toast('ARENA SET', `Everything stays inside ±${v} units - the amber ring is the edge.`, 'ok');
    });
    // (2026.12.23-7) ENTER APPLIES here too: a typed radius needs the
    // SET button - the number-field reflex (Enter) got nothing.
    const arenaInput = panel.querySelector('#scene-arena-input');
    if (arenaInput) arenaInput.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        panel.querySelector('#scene-arena-set')?.click();
      }
    });
    panel.querySelector('#scene-controls-link').addEventListener('click', () => {
      if (typeof openControls === 'function') openControls();
    });
    panel.querySelector('#scene-add').addEventListener('click', () => openSceneAssetPicker());
    panel.querySelector('#scene-add-sel').addEventListener('click', async () => {
      const sel = (state.selection || []).filter(id => state.projects[id]);
      if (!sel.length) { toast('NONE SELECTED', 'Tick assets in the library first (ctrl-click).', 'warn'); return; }
      // (2026.12.23-6) a batch placement is QUIET + ONE summary - the
      // per-model toasts only belong to a single deliberate click.
      const failures = [];
      let placedCount = 0;
      await withBusy(`PLACING ${sel.length} ASSET${sel.length === 1 ? '' : 'S'}`, async () => {
        let i = 0;
        for (const pid of sel) {
          i++;
          busyProgress(i, sel.length, ((state.projects[pid] || {}).name) || pid);
          const out = await addAssetToScene(pid, { quiet: true });
          if (out && out.ok) placedCount++;
          else if (out) failures.push({ name: out.name || pid, error: out.error });
        }
      });
      if (failures.length) {
        const shown = failures.slice(0, 3).map(f => `${f.name} — ${f.error}`).join(' · ');
        const more = failures.length > 3 ? ` · +${failures.length - 3} more` : '';
        toast(`PLACED ${placedCount}`, `${failures.length} failed — ${shown}${more}`, 'warn');
      } else {
        toast(`PLACED ${placedCount}`, 'The selection is on the stage — drag each one to arrange it.', 'ok');
      }
    });
    wireSceneDrag();
    // The slab header's SCENE segment enters the surface; CAD leaves it.
    const seg = document.getElementById('slab-mode-scene');
    if (seg) seg.addEventListener('click', () => setSceneMode(!sceneModeOn));
  })();

  async function openSceneAssetPicker() {
    // A picker you can SEE: a thumbnail grid, not a list of names. Placing
    // the wrong "mob_a vs mob_a_v2" was easy when every row was text; the
    // rendered head revision tells you what you are placing at a glance.
    // The render is the same one the library cards use, so it is always
    // the current geometry.
    //
    // AT ANY LIBRARY SIZE: the grid renders in CHUNKS of 60 cards with a
    // SHOW MORE row and a live count - not 1000 <img> tags in one paint,
    // and never "80 cards + 'and 920 more'" with the rest unreachable.
    // The search box and the track chips narrow it before you scroll.
    const all = Object.values(state.projects)
      .filter(p => !['texture'].includes(resolvedTrack(p)))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!all.length) { toast('NOTHING TO PLACE', 'No model, prop or structure assets yet.', 'warn'); return; }

    let root = document.getElementById('scene-pick-modal');
    if (!root) {
      root = document.createElement('div');
      root.id = 'scene-pick-modal';
      root.className = 'hidden';
      root.innerHTML = `
        <div id="scene-pick-card">
          <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0 flex-wrap">
            <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 text-zinc-100 flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined text-[15px]">add_location_alt</span>
            </div>
            <div class="min-w-0 flex-1">
              <div class="font-mono text-xs font-semibold text-white tracking-wide uppercase" id="scene-pick-title">PLACE AN ASSET</div>
              <div class="font-mono text-[9.5px] text-zinc-400">click a card to put it on the stage · its current head revision</div>
            </div>
            <div class="flex items-center gap-1" id="scene-pick-tracks"></div>
            <button id="scene-pick-multi" class="px-2.5 py-1 rounded-full font-mono text-[9.5px] font-bold border tactile-btn bg-white/[0.05] text-zinc-300 border-white/[0.12] hover:bg-white/[0.12] shrink-0" title="Multi-place: tick several assets, then PLACE ALL at once">MULTI</button>
            <input id="scene-pick-search" placeholder="filter by name or folder…" spellcheck="false"
              class="w-40 bg-black/50 border border-white/[0.1] rounded-full px-3 py-1 font-mono text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"/>
            <button id="scene-pick-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
              <span class="material-symbols-outlined text-[14px]">close</span>
            </button>
          </div>
          <div id="scene-pick-grid" class="flex-1 min-h-0 overflow-y-auto p-4 grid gap-2.5"
               style="grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));"></div>
          <div id="scene-pick-multi-bar" class="hidden items-center gap-2 px-4 py-2.5 border-t border-white/[0.08] shrink-0 bg-black/40">
            <span class="material-symbols-outlined text-[13px] text-emerald-300 shrink-0">playlist_add_check</span>
            <span class="font-mono text-[10px] text-zinc-200" id="scene-pick-multi-count">0 ticked</span>
            <span class="flex-1"></span>
            <button id="scene-pick-multi-clear" class="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[9px] font-semibold text-zinc-300 tactile-btn">CLEAR</button>
            <button id="scene-pick-multi-place" class="px-3.5 py-1 rounded-full bg-emerald-400/90 hover:bg-emerald-300 text-zinc-950 font-mono text-[9.5px] font-bold tactile-btn disabled:opacity-40" disabled>PLACE ALL</button>
          </div>
        </div>`;
      document.body.appendChild(root);
      root.addEventListener('click', e => { if (e.target === root) root.classList.add('hidden'); });
      root.querySelector('#scene-pick-close').addEventListener('click', () => root.classList.add('hidden'));
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !root.classList.contains('hidden')) root.classList.add('hidden');
      });
      root.querySelector('#scene-pick-search').addEventListener('input', e =>
        paintScenePicker(e.target.value, null, true));
    }
    root.classList.remove('hidden');
    if (window._worldPickerArmed)
      document.getElementById('scene-pick-title').textContent = 'ADD AN ASSET TO THE WORLD';
    else
      document.getElementById('scene-pick-title').textContent = 'PLACE AN ASSET';

    const headOf = p => (p.commits || []).find(c => c.id === p.headCommitId)
      || (p.commits || []).slice(-1)[0];
    const cards = all.map(p => {
      const h = headOf(p);
      return {
        pid: p.id, name: p.name, kind: resolvedTrack(p),
        ok: !!(h && h.status === 'PASS' && !h.noGeometry),
        thumb: h ? `${API.BASE}/api/thumb/${encodeURIComponent(p.id)}/${encodeURIComponent(h.id)}` : '',
        commit: h ? h.id : '',
        folder: p.folder || '',
      };
    });
    const tracks = {};
    cards.forEach(c => { tracks[c.kind] = (tracks[c.kind] || 0) + 1; });

    const PICKER_PAGE = 60;
    let shown = PICKER_PAGE;
    let trackFilter = '';

    /* (2026.12.16-4) MULTI-PLACE: loading several models at once is a
     * picker mode, not a click-per-asset marathon. MULTI ticks cards
     * (they highlight), the bar counts them, PLACE ALL drops every
     * ticked asset onto the stage in one go. */
    const multiBar = root.querySelector('#scene-pick-multi-bar');
    const multiBtn = root.querySelector('#scene-pick-multi');
    const multiCount = root.querySelector('#scene-pick-multi-count');
    const multiPlace = root.querySelector('#scene-pick-multi-place');
    let multiOn = false;
    const multiPicked = new Set();
    function paintMultiBar() {
      multiBar.classList.toggle('hidden', !multiOn);
      multiBar.classList.toggle('flex', multiOn);
      multiBtn.classList.toggle('bg-emerald-400/20', multiOn);
      multiBtn.classList.toggle('text-emerald-200', multiOn);
      multiBtn.classList.toggle('border-emerald-400/40', multiOn);
      multiCount.textContent = `${multiPicked.size} ticked`;
      multiPlace.disabled = !multiPicked.size;
    }
    multiBtn.addEventListener('click', () => {
      multiOn = !multiOn;
      if (!multiOn) multiPicked.clear();
      paintMultiBar();
      paintScenePicker(null, false, false);
    });
    root.querySelector('#scene-pick-multi-clear').addEventListener('click', () => {
      multiPicked.clear();
      paintMultiBar();
      paintScenePicker(null, false, false);
    });
    multiPlace.addEventListener('click', async () => {
      const ids = [...multiPicked];
      root.classList.add('hidden');
      multiOn = false; multiPicked.clear(); paintMultiBar();
      // (2026.12.23-6) the MULTI batch is QUIET: the busy bar counts, the
      // summary below is the ONE toast the batch makes.
      const failures = [];
      let placedCount = 0;
      await withBusy(`PLACING ${ids.length} ASSET${ids.length === 1 ? '' : 'S'}`, async () => {
        let i = 0;
        for (const pid of ids) {
          i++;
          busyProgress(i, ids.length, ((state.projects[pid] || {}).name) || pid);
          const out = await addAssetToScene(pid, { quiet: true });
          if (out && out.ok) placedCount++;
          else if (out) failures.push({ name: out.name || pid, error: out.error });
        }
      });
      if (ids.length) {
        if (failures.length) {
          const shown = failures.slice(0, 3).map(f => `${f.name} — ${f.error}`).join(' · ');
          const more = failures.length > 3 ? ` · +${failures.length - 3} more` : '';
          toast(`PLACED ${placedCount}`,
            `${failures.length} failed — ${shown}${more} · Tick MULTI again to place another batch.`, 'warn');
        } else {
          toast('PLACED ' + placedCount, 'Tick MULTI again to place another batch.', 'ok');
        }
      }
    });

    function wirePicks(grid) {
      grid.querySelectorAll('[data-scene-pick]').forEach(b =>
        b.addEventListener('click', () => {
          if (multiOn) {
            const pid = b.dataset.scenePick;
            if (multiPicked.has(pid)) { multiPicked.delete(pid); b.classList.remove('scene-pick-picked'); }
            else { multiPicked.add(pid); b.classList.add('scene-pick-picked'); }
            paintMultiBar();
            return;
          }
          root.classList.add('hidden');
          // The world builder borrows this picker: when its flag is armed,
          // the choice lands in the world instead of the scene.
          if (window._worldPickerArmed) {
            window._worldPickerArmed = false;
            if (typeof worldAddAsset === 'function') worldAddAsset(b.dataset.scenePick);
            return;
          }
          addAssetToScene(b.dataset.scenePick);
        }));
    }

    function cardHtml(c) {
      return `
        <button class="scene-pick-card relative rounded-2xl border overflow-hidden text-left tactile-btn group ${
          c.ok ? 'border-white/[0.1] hover:border-white/35 bg-white/[0.03] hover:bg-white/[0.07]'
               : 'border-red-400/20 bg-red-400/[0.04] opacity-60 cursor-not-allowed'}"
          data-scene-pick="${escapeHtml(c.pid)}" ${c.ok ? '' : 'disabled'}>
          <div class="w-full aspect-[16/10] bg-[#0a0c11] flex items-center justify-center overflow-hidden">
            ${c.ok && c.thumb
              ? `<img src="${escapeHtml(c.thumb)}" alt="${escapeHtml(c.name)}" loading="lazy"
                   class="w-full h-full object-contain" style="image-rendering:auto"
                   onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'material-symbols-outlined text-[22px] text-zinc-600',textContent:'view_in_ar'}))"/>`
              : '<span class="material-symbols-outlined text-[22px] text-zinc-600">hide_image</span>'}
          </div>
          <div class="px-2.5 py-2 flex flex-col gap-0.5 min-w-0">
            <span class="font-mono text-[10.5px] font-semibold text-zinc-100 truncate">${escapeHtml(c.name)}</span>
            <span class="font-mono text-[8.5px] text-zinc-500 uppercase tracking-wide truncate">${escapeHtml(c.kind)}${c.folder ? ' · ' + escapeHtml(c.folder) + '/' : ''}</span>
          </div>
          ${c.ok ? '<span class="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/60 border border-white/15 hidden group-hover:flex items-center justify-center"><span class="material-symbols-outlined text-[12px] text-white">add</span></span>'
                 : '<span class="absolute top-1.5 right-1.5 font-mono text-[8px] px-1.5 py-0.5 rounded-full bg-red-400/15 text-red-200 border border-red-400/30">NO MESH</span>'}
        </button>`;
    }

    function paintScenePicker(filter, more, reset) {
      const f = String(filter !== null ? filter : (root.querySelector('#scene-pick-search') || {}).value || '').trim().toLowerCase();
      if (reset) { shown = PICKER_PAGE; trackFilter = ''; }
      if (more) shown += PICKER_PAGE;
      const grid = root.querySelector('#scene-pick-grid');
      let rows = cards;
      if (trackFilter) rows = rows.filter(c => c.kind === trackFilter);
      if (f) rows = rows.filter(c =>
        c.name.toLowerCase().includes(f) || c.folder.toLowerCase().includes(f));
      const page = rows.slice(0, shown);
      const host = document.getElementById('scene-pick-tracks');
      if (host) {
        host.innerHTML = ['', ...Object.keys(tracks).sort()].map(t =>
          `<button data-scene-track="${escapeHtml(t)}" class="px-2 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn ${
            trackFilter === t ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-400 border-white/[0.1] hover:bg-white/[0.12]'}">${t ? escapeHtml(t) : 'ALL'}${t ? ' ' + tracks[t] : ' ' + cards.length}</button>`).join('');
        host.querySelectorAll('[data-scene-track]').forEach(b =>
          b.addEventListener('click', () => {
            trackFilter = b.dataset.sceneTrack;
            shown = PICKER_PAGE;
            paintScenePicker(null, false, false);
          }));
      }
      grid.innerHTML = page.map(cardHtml).join('')
        + (rows.length > page.length
          ? `<div class="col-span-full flex items-center justify-center gap-2 py-3">
              <span class="picker-count-pill">${page.length} of ${rows.length} shown</span>
              <button id="scene-pick-more" class="px-4 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-bold text-zinc-100 tactile-btn">SHOW ${Math.min(PICKER_PAGE, rows.length - page.length)} MORE</button>
             </div>`
          : (rows.length ? `<div class="col-span-full text-center font-mono text-[9px] text-zinc-600 py-2">${rows.length} asset(s) · all shown</div>` : ''))
        || '<div class="col-span-full text-center font-mono text-[10.5px] text-zinc-500 py-8">nothing matches that filter</div>';
      wirePicks(grid);
      const moreBtn = grid.querySelector('#scene-pick-more');
      if (moreBtn) moreBtn.addEventListener('click', () => paintScenePicker(null, true, false));
    }
    paintScenePicker('', null, true);
    const search = root.querySelector('#scene-pick-search');
    search.value = '';
    multiOn = false; multiPicked.clear(); paintMultiBar();
    setTimeout(() => search.focus(), 50);
  }

  /* The mode rail (51-automate-panel.js) carries the SCENE entry; scene
   * mode is also reachable from the command palette and the panel's EXIT. */

  /* Fresh scene lists whenever the panel opens; leaving scene mode
   * disarms a world-pick that never happened. (2026.12.16-4) entering
   * scene mode also draws the ARENA boundary and wires the keyboard
   * controls (turn / nudge / scale / delete / release). */
  const _origSetSceneMode = setSceneMode;
  let _sceneKeysWired = false;
  setSceneMode = function (on) {
    _origSetSceneMode(on);
    if (on) {
      renderScenePanel(); renderSceneList();
      rebuildSceneArenaRing();
      const ai = document.getElementById('scene-arena-input');
      if (ai) ai.value = sceneArenaRadius();
      if (!_sceneKeysWired) { wireSceneKeys(); _sceneKeysWired = true; }
    }
    else { window._worldPickerArmed = false; }
  };

  /* ------------------------------------------------------------------ *
   * (2026.12.5-3) THE SCENE TICK - placed actors animate outside a
   * timeline too. The timeline's own loop (78) already ticks actors it
   * fired clips at; this tick covers the REST of the time - the clip
   * the CLIP PICKER set on a placed actor plays from the moment it is
   * picked, with no timeline running. sceneTLClip (78, global scope)
   * evaluates the pose against the actor's own rig, exactly as the
   * timeline does - one evaluator, no second math.
   * ------------------------------------------------------------------ */
  window.__sceneTick = function sceneTick(dt) {
    if (!sceneModeOn) return 0;
    // (2026.12.6-1) Returns whether any actor actually posed this frame,
    // so the render loop's idle throttle can tell a still stage from one
    // with actors mid-clip.
    let moved = 0;
    for (const it of sceneItems) {
      if (it.clip && it.clips && it.boneSubs) {
        sceneTLClip(it, dt);
        moved++;
      }
    }
    return moved;
  };
