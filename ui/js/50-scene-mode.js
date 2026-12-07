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
   * ------------------------------------------------------------------ */
  async function addAssetToScene(pid) {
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
    toast('PLACED', `${proj.name} is on the stage — drag it, or use the panel for exact numbers.`, 'ok');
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
   * ------------------------------------------------------------------ */
  function selectSceneItem(i) {
    sceneSelIdx = i;
    sceneItems.forEach((it, idx) => {
      it.ring.material.opacity = idx === i ? 0.85 : 0.0;
      it.ring.material.color.setHex(idx === i ? 0x10b981 : 0x64748b);
    });
    renderScenePanel();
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
        sceneDrag = { idx: hit, off: null };
        el.setPointerCapture(ev.pointerId);
      }
    });
    el.addEventListener('pointermove', ev => {
      if (!sceneModeOn || !sceneDrag) return;
      const floor = sceneRaycastFloor(ev);
      if (!floor) return;
      const it = sceneItems[sceneDrag.idx];
      if (!it) { sceneDrag = null; return; }
      if (!sceneDrag.off) {
        sceneDrag.off = { x: floor.x - it.grp.position.x, z: floor.z - it.grp.position.z };
      }
      it.grp.position.x = Math.round((floor.x - sceneDrag.off.x) * 10) / 10;
      it.grp.position.z = Math.round((floor.z - sceneDrag.off.z) * 10) / 10;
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
      host.innerHTML = `<div class="px-2 py-3 text-center font-mono text-[10px] text-zinc-500 leading-relaxed">
        Nothing placed yet. Use ADD, or select assets in the library and press ADD SELECTED.</div>`;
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
          <input class="scene-rot bg-black/50 border border-white/[0.1] rounded-md px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-200 focus:ring-0" data-scene-rot="1" value="${Math.round(THREE.MathUtils.radToDeg(r) * 10) / 10}" placeholder="turn°"/>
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
      host.querySelectorAll('[data-scene-pos]').forEach(inp =>
        inp.addEventListener('change', () => {
          const v = parseFloat(inp.value);
          if (isNaN(v)) return;
          it.grp.position.setComponent(Number(inp.dataset.scenePos), v);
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
    for (const it of s.items) {
      await addAssetToScene(it.asset);
      const placed = sceneItems[sceneItems.length - 1];
      if (placed) {
        placed.grp.position.set(it.pos[0], it.pos[1], it.pos[2]);
        placed.grp.rotation.y = THREE.MathUtils.degToRad(it.rotY || 0);
        placed.grp.scale.setScalar(it.scale || 1);
      }
    }
    window._lastSceneId = sid;
    window._lastSceneName = s.name;
    frameScene();
    renderScenePanel();
    toast('SCENE LOADED', `${s.name} · ${s.items.length} item(s)`, 'ok');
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
      <div id="scene-saved" class="flex flex-col max-h-36 overflow-y-auto pr-0.5"></div>`;
    // The slab, not the body: same dock as AUTOMATE.
    (document.getElementById('right-slab-content') || document.body).appendChild(panel);
    panel.querySelector('#scene-exit').addEventListener('click', () => setSceneMode(false));
    panel.querySelector('#scene-save').addEventListener('click', saveCurrentScene);
    panel.querySelector('#scene-add').addEventListener('click', () => openSceneAssetPicker());
    panel.querySelector('#scene-add-sel').addEventListener('click', async () => {
      const sel = (state.selection || []).filter(id => state.projects[id]);
      if (!sel.length) { toast('NONE SELECTED', 'Tick assets in the library first (ctrl-click).', 'warn'); return; }
      for (const pid of sel) await addAssetToScene(pid);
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
            <input id="scene-pick-search" placeholder="filter by name or folder…" spellcheck="false"
              class="w-40 bg-black/50 border border-white/[0.1] rounded-full px-3 py-1 font-mono text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"/>
            <button id="scene-pick-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
              <span class="material-symbols-outlined text-[14px]">close</span>
            </button>
          </div>
          <div id="scene-pick-grid" class="flex-1 min-h-0 overflow-y-auto p-4 grid gap-2.5"
               style="grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));"></div>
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

    function wirePicks(grid) {
      grid.querySelectorAll('[data-scene-pick]').forEach(b =>
        b.addEventListener('click', () => {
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
    setTimeout(() => search.focus(), 50);
  }

  /* The mode rail (51-automate-panel.js) carries the SCENE entry; scene
   * mode is also reachable from the command palette and the panel's EXIT. */

  /* Fresh scene lists whenever the panel opens; leaving scene mode
   * disarms a world-pick that never happened. */
  const _origSetSceneMode = setSceneMode;
  setSceneMode = function (on) {
    _origSetSceneMode(on);
    if (on) { renderScenePanel(); renderSceneList(); }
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
