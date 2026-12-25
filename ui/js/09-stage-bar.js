/* =====================================================================
 * DesignBridge Studio - 09-stage-bar.js
 * THE STAGE BAR - sun, gizmo, edges, zone + render loop.
 *                                            (2026.12.23-6)
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * THE STAGE BAR
   * Everything here used to live in the right rail, which was carrying the
   * asset list's settings, the art direction, the prompts AND the viewport
   * controls. What you are looking at and how it is lit are properties of
   * the view, so they belong on the view - along the bottom, where there
   * was empty space the whole time.
   *
   * The sun is a real directional light you can move: a build lit only by
   * its own lamps tells you nothing about how it reads at noon or at
   * night, and "is this dark" depends on both.
   * =================================================================== */
  let sunOn = false;
  let sunAzi = 45, sunEle = 55, skyLevel = 100;
  let sunLight = null, skyLight = null;
  let sunGizmo = true, sunMarker = null;
  let viewFolded = false;
  // Edges are built with every mesh and were always on at 15% opacity. On a
  // building that is one outline per cell, which reads as graph paper; on a
  // model it is the only thing separating two boxes of the same colour. So
  // it is a toggle rather than a constant.
  let showEdges = true;
  // Applied from renderStageBar as well as from the click, because the
  // saved settings arrive after the controls are wired: asserting the fold
  // only at wire time meant a collapsed pod came back expanded on reload.
  function setViewFold(fold) {
    viewFolded = fold;
    const body = document.getElementById('view-body');
    const chev = document.getElementById('view-chevron');
    const btn = document.getElementById('view-collapse');
    if (!body) return;
    body.classList.toggle('hidden', fold);
    body.classList.toggle('flex', !fold);
    if (chev) chev.textContent = fold ? 'expand_more' : 'expand_less';
    if (btn) btn.title = fold ? 'Expand' : 'Collapse';
  }
  let activeZone = '';          // '' = the whole building

  function zonesOf() {
    return (state.mesh && state.mesh.ok && state.mesh.zones) || [];
  }

  function renderStageBar() {
    const pod = document.getElementById('view-pod');
    if (!pod) return;
    // (2026.12.15-3) THE POD IS PER-KIND NOW. The GENERIC view controls
    // (camera angles, surface toggles, the sun and the display's
    // illumination) moved to the bottom dock's three console doors, in
    // #db-pop-layer - LIGHT is generic for every kind, textures
    // included, which ended the "the lighting is replaced by the
    // texture view settings" complaint. What still belongs BESIDE the
    // asset is per-kind by nature: a texture's display SHAPE (what form
    // the tile is judged on) and a structure's INTERIOR (zones, the
    // cut, light levels, heat). A model, prop or flora shows neither,
    // so the pod hides for them and the left column gets its space
    // back.
    const kind = (state.mesh && state.mesh.kind) || '';
    const isTex = kind === 'texture' && state.mesh && state.mesh.ok;
    const struct = kind === 'structure' && state.mesh && state.mesh.ok;
    const showPod = isTex || struct;
    pod.classList.toggle('hidden', !showPod);
    pod.classList.toggle('flex', showPod);
    document.getElementById('view-kind').textContent =
      isTex ? 'TEXTURE' : struct ? 'STRUCTURE' : kind;
    if (showPod) setViewFold(viewFolded);
    if (typeof renderTextureShapeBar === 'function') renderTextureShapeBar();
    // The BRIGHT panel's rows are per-kind too (57-light-controls.js);
    // repaint it so its sliders match what is on stage.
    if (typeof paintLightCfg === 'function') paintLightCfg();

    // --- THE DOCK'S GENERIC CONSOLE STATE (every kind, every render) --
    // The DISPLAY and LIGHT doors carry state that must paint no matter
    // what is on stage - a model hides the LIT tile, a texture keeps
    // the whole LIGHT panel alive.
    const litBtn = document.getElementById('cam-lit');
    if (litBtn) {
      const hasLight = !!(state.mesh && state.mesh.ok && state.mesh.light);
      litBtn.classList.toggle('hidden', !hasLight);
    }
    const mark = (id, on, tone) => {
      const b = document.getElementById(id);
      if (!b) return;
      b.className = `px-2 py-1 rounded-full font-mono text-[10px] font-semibold border tactile-btn ${
        on ? (tone || 'bg-white text-zinc-950 border-white')
           : 'bg-white/[0.05] text-zinc-300 border-white/[0.1]'}`;
    };
    // The SUN and SOURCE pills live in the dock's LIGHT panel now; the
    // mark() pill styling still fits them there.
    mark('sb-sun', sunOn, 'bg-sky-300 text-zinc-950 border-sky-300');
    mark('sb-gizmo', sunGizmo, 'bg-amber-200 text-zinc-950 border-amber-200');
    // BORDERS, MEASURE and SCALE REF are grid tiles in the DISPLAY
    // panel: the pill restyle would clobber the tile classes, so their
    // on-state rides the same is-on class markToggle uses.
    // (2026.12.23-6) sb-scaleref joins the tiles - the 2.1 m silhouette
    // toggle lives beside MEASURE, where the scale question is asked.
    ['sb-edges', 'sb-dims', 'sb-scaleref'].forEach(id => {
      const b = document.getElementById(id);
      if (!b) return;
      const on = id === 'sb-dims' ? showDims : id === 'sb-scaleref' ? showScaleRef : showEdges;
      b.classList.toggle('is-on', on);
    });
    const gz = document.getElementById('sb-gizmo');
    if (gz) {
      gz.disabled = !sunOn;
      gz.style.opacity = sunOn ? '1' : '.45';
      gz.title = sunOn ? 'Show a marker where the light is coming from'
                       : 'Turn the sun on first';
    }
    const row = document.getElementById('sb-sun-row');
    if (row) {
      row.classList.toggle('hidden', !sunOn);
      row.classList.toggle('flex', sunOn);
    }
    document.getElementById('sb-azi-label').textContent = `${sunAzi}\u00b0`;
    document.getElementById('sb-ele-label').textContent = `${sunEle}\u00b0`;
    document.getElementById('sb-sky-label').textContent =
      skyLevel >= 85 ? 'day' : skyLevel >= 45 ? 'dusk' : skyLevel >= 15 ? 'night' : 'pitch';
    // The LIGHT door's label names the live state, the way the VIEW
    // door names the live angle.
    const lightCur = document.getElementById('dock-light-current');
    if (lightCur) lightCur.textContent = sunOn ? 'SUN ON' : 'SUN OFF';

    if (!showPod) return;

    const inside = document.getElementById('view-interior');
    inside.classList.toggle('hidden', !struct);
    inside.classList.toggle('flex', struct);

    if (!struct) return;

    const zs = zonesOf();
    const sel = document.getElementById('sb-zone');
    const want = activeZone;
    sel.innerHTML = ['<option value="">the whole building</option>']
      .concat(zs.map(z => `<option value="${escapeHtml(z.name)}"${z.name === want ? ' selected' : ''}>`
        + `L${z.level} · ${escapeHtml(z.name)} (${escapeHtml(z.kind)})</option>`))
      .concat(zs.length ? [] : ['<option value="" disabled>— no zones declared —</option>'])
      .join('');
    sel.disabled = !zs.length;
    sel.style.opacity = zs.length ? '1' : '.5';
    sel.title = zs.length ? 'Show one named part and fade the rest'
      : 'This building declares no zones. Use ADD INTERIOR ZONES in PROMPTS.';

    const [lo, hi] = buildLevels();
    const cut = document.getElementById('sb-cut');
    cut.min = String(lo); cut.max = String(hi);
    if (buildCut === null) cut.value = String(hi);
    document.getElementById('sb-cut-label').textContent =
      buildCut === null ? 'all' : `y≤${buildCut}`;

    mark('sb-lit', litMode, 'bg-amber-300 text-zinc-950 border-amber-300');
    mark('sb-heat', buildHeat);
  }

  /** A sun you can move, so a build can be judged at noon and at night. */
  function applySun() {
    if (!HAS3D || !scene) return;
    if (!sunLight) {
      sunLight = new THREE.DirectionalLight(0xfff2d8, 0);
      scene.add(sunLight);
      skyLight = new THREE.AmbientLight(0x9fb6d0, 0);
      scene.add(skyLight);
    }
    const sky = skyLevel / 100;
    // The marker has to be updated on the way out too: returning here left
    // it hanging in the scene after the sun was switched off, pointing at a
    // light that was no longer on.
    if (!sunOn) {
      sunLight.intensity = 0; skyLight.intensity = 0;
      applySunMarker();
      return;
    }
    const a = sunAzi * Math.PI / 180, e = sunEle * Math.PI / 180;
    // The sun orbits at a radius relative to the model, not a fixed one: a
    // fixed 80 put the marker inside any large build and outside the frame
    // of any small one. Scaled, the same azimuth/elevation reads the same
    // on a 6-voxel gizmo and on a castle.
    const r = (modelRadius || 20) * 3.2 + 12;
    sunLight.position.set(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r,
                          Math.sin(a) * Math.cos(e) * r);
    // Below the horizon there is no sun, only whatever sky is left.
    // The BRIGHT panel's power multiplier scales both the sun and the sky
    // fill: "day" at 2.4 was honest for a light meter and hopeless as a
    // display, so the operator decides how strong a day is.
    const above = Math.max(0, Math.sin(e));
    const pow = (typeof LIGHT_CFG !== 'undefined' && LIGHT_CFG) ? LIGHT_CFG.sunPower : 1;
    sunLight.intensity = 2.4 * sky * above * pow;
    skyLight.intensity = 0.55 * sky * (0.25 + 0.75 * above) * (0.6 + 0.4 * pow);
    applySunMarker();
  }

  /* A light you cannot see the position of is a light you cannot aim. The
   * marker is a ball at the sun's position with a shaft pointing back at the
   * subject, so the direction reads at a glance; it dims below the horizon
   * because at that point the sun is not lighting anything. It is drawn
   * unlit and is excluded from the exported geometry - it is furniture for
   * the viewport, not part of the asset. */
  function applySunMarker() {
    if (!HAS3D || !scene) return;
    const want = sunOn && sunGizmo;
    if (!sunMarker) {
      if (!want) return;
      sunMarker = new THREE.Group();
      sunMarker.name = 'sun-marker';
      sunMarker.userData.helper = true;
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(2.6, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xffe9b0 }));
      ball.userData.helper = true;
      sunMarker.add(ball);
      // A short shaft from the ball toward the origin: which way the light
      // travels, not just where it sits.
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(4.4, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.18 }));
      halo.userData.helper = true;
      sunMarker.add(halo);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(
        new Float32Array([0, 0, 0, 0, 0, 0]), 3));
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({
        color: 0xffd27a, transparent: true, opacity: 0.5 }));
      line.userData.helper = true;
      sunMarker.userData.line = line;
      scene.add(line);
      scene.add(sunMarker);
    }
    sunMarker.visible = want;
    if (sunMarker.userData.line) sunMarker.userData.line.visible = want;
    if (!want) return;
    const p = sunLight.position;
    sunMarker.position.set(p.x, p.y, p.z);
    // The gizmo grows with the model so it stays readable at any scale.
    sunMarker.scale.setScalar(Math.max(0.5, Math.min(3.0, (modelRadius || 20) / 26)));
    // Dim it when the sun is under the floor, matching what it is doing.
    const under = p.y <= 0;
    sunMarker.children.forEach(c => {
      if (c.material) c.material.opacity = under ? 0.12 : (c.geometry && c.geometry.parameters
        && c.geometry.parameters.radius > 3 ? 0.18 : 1);
      if (c.material) c.material.transparent = under || c.material.opacity < 1;
    });
    const ln = sunMarker.userData.line;
    if (ln && ln.geometry && ln.geometry.attributes.position) {
      const a = ln.geometry.attributes.position.array;
      const L = Math.hypot(p.x, p.y, p.z) || 1;
      // Stop short of the subject so the shaft reads as a direction rather
      // than a line stabbing through the model.
      const k = 0.55;
      a[0] = p.x; a[1] = p.y; a[2] = p.z;
      a[3] = p.x * (1 - k); a[4] = p.y * (1 - k); a[5] = p.z * (1 - k);
      ln.geometry.attributes.position.needsUpdate = true;
    }
  }

  /** Outline every block, or none - against the geometry as it stands now.
   *
   * The cut and the zone passes rewrite the mesh positions to drop triangles,
   * but nothing rebuilt the outlines, so slicing a building left a ghost
   * wireframe of the whole thing hanging around the part you had kept. The
   * edges are therefore regenerated here, after those passes have run, and
   * this is the last thing refreshBuildView does. */
  function applyEdges() {
    if (!HAS3D || !assetRoot) return;
    assetRoot.traverse(o => {
      const ln = o.userData && o.userData.edges;
      if (!ln) return;
      ln.visible = showEdges;
      if (!showEdges || !o.geometry) return;
      const sig = (o.geometry.attributes && o.geometry.attributes.position)
        ? o.geometry.attributes.position.array.length : -1;
      // Only rebuild when the triangle count actually moved: EdgesGeometry
      // is not cheap and a re-render must not pay for it twice.
      if (o.userData.edgeSig === sig) return;
      try {
        const next = new THREE.EdgesGeometry(o.geometry, 18);
        if (ln.geometry && ln.geometry.dispose) ln.geometry.dispose();
        ln.geometry = next;
        o.userData.edgeSig = sig;
      } catch { /* a driver fault here must not stop the view */ }
    });
  }

  /** Show one named part of the building and fade the rest. */
  function applyZone() {
    if (!HAS3D || !assetRoot) return;
    const zs = zonesOf();
    const z = zs.find(x => x.name === activeZone);
    assetRoot.traverse(o => {
      if (!o.geometry || !o.userData.part) return;
      const geo = o.geometry;
      if (!o.userData.zoneBase) {
        const p = geo.attributes.position.array;
        o.userData.zoneBase = p.slice ? p.slice(0) : Array.from(p);
      }
      if (!z) return;                     // the cut/base pass owns this case
      const B = o.userData.zoneBase;
      const mn = (state.mesh && state.mesh.min) || [0, 0, 0];
      const P = [];
      for (let i = 0; i < B.length; i += 9) {
        let keep = false;
        for (let v = 0; v < 3 && !keep; v++) {
          const cx = Math.floor(B[i + v * 3] - mn[0]);
          const cy = Math.floor(B[i + v * 3 + 1] - mn[1]);
          const cz = Math.floor(B[i + v * 3 + 2] - mn[2]);
          keep = cx >= z.lo[0] - 1 && cx <= z.hi[0] && cy >= z.lo[1] - 1
              && cy <= z.hi[1] && cz >= z.lo[2] - 1 && cz <= z.hi[2];
        }
        if (keep) for (let k = 0; k < 9; k++) P.push(B[i + k]);
      }
      geo.attributes.position.array = new Float32Array(P);
      if (geo.setDrawRange) geo.setDrawRange(0, P.length / 3);
      geo.attributes.position.needsUpdate = true;
    });
  }

  /* (2026.12.6-1) THE IDLE THROTTLE. A static model - nothing playing,
   * nothing rotating, no particles, no world canvas animating - used to
   * be re-rendered 60+ times a second forever, which read as "the studio
   * eats my GPU/RAM and lags". The loop now watches what is actually
   * moving (a playing clip, autorotate, live particles, a posing actor,
   * an animated world group) and what the operator is doing (the last
   * pointer / wheel / key), and when both have been still for ~1.8s it
   * renders at ~10fps instead. The very first sign of life - a pointer
   * pixel, a play - snaps back to full rate on the very next frame.
   * window.__stageIdle tells the hardware card to mark the low rate as
   * deliberate ("FPS · idle"), and the PROFILER window can pin full rate
   * (window.__profFullRate) while it is watching. */
  let stageLastActivity = performance.now();
  let stageLastPointer = performance.now();
  let stageLastRenderAt = 0;
  ['pointermove', 'pointerdown', 'wheel', 'touchstart'].forEach(ev =>
    window.addEventListener(ev, () => { stageLastPointer = performance.now(); }, { passive: true }));
  window.addEventListener('keydown', () => { stageLastPointer = performance.now(); });
  window.__profFullRate = false;

  function animate(now) {
    requestAnimationFrame(animate);
    if (!HAS3D) return;
    const dt = Math.min((now - lastFrame) / 1000, 0.05);
    const frameMs = (now - lastFrame);
    lastFrame = now; frames++;
    const playing = isPlaying && !scrubbing && animDuration > 0 && Object.keys(clipsOf()).length;
    if (isPlaying && !scrubbing && animDuration > 0 && Object.keys(clipsOf()).length) {
      const clip = clipsOf()[activeClip];
      // Hit-stop: the clock freezes for the beat the hit asked for. Only
      // the POSE freezes - particles, shake and the log keep breathing, so
      // the impact lands while the attacker hangs on the frame.
      if (hitstopLeft > 0) {
        hitstopLeft = Math.max(0, hitstopLeft - dt);
        poseBones();
      } else if (comboHoldTick(dt)) {
        // (2026.12.18-5) A COMBO'S HOLD: the step asked for a beat at its
        // end - the pose freezes where the clip finished, particles and
        // the log keep breathing, and the frame is consumed here.
        updateScrubberUI();
      } else {
        const prevT = animTime;
        animTime += dt * animSpeed * comboSpeedMult();
        if (animTime > animDuration) {
          // (2026.12.18-5) A RUNNING COMBO OWNS THE WRAP: the step ended,
          // so the next step starts (or the sequence loops / parks). No
          // combo - the stock loop and one-shot park behave as before.
          if (!comboAtClipEnd()) {
            animTime = (clip && clip.loop === false) ? animDuration : 0;
            // (2026.12.18-2) A ONE-SHOT PARKS *STOPPED*. The clock clamped at
            // the duration but the play state never changed, so the button
            // still said PAUSE while nothing moved - and the operator's next
            // click only paused, never replayed. Parking sets the state to
            // stopped; the play button's own rewind (05-stage-core) then makes
            // the next press a true replay from 0.
            if (clip && clip.loop === false && !scrubbing) {
              isPlaying = false;
              try { updatePlayIcon(); } catch {}
            }
          }
        }
        updateScrubberUI();
        poseBones();
        // The combat layer: every event the playhead crossed fires once -
        // fx spawn, camera shake, a cue blip, a log chip. Loop wraps fire
        // the tail then the head, so a looping clip never eats an event.
        advanceEvents(prevT, animTime);
      }
    }
    let worldMoved = 0, sceneMoved = 0;
    if (window.__worldTick) { try { worldMoved = window.__worldTick(dt) || 0; } catch {} }
    // (2026.12.5-3) Placed scene actors play their own clip outside a
    // timeline too - the clip picker sets it, this tick animates it.
    if (window.__sceneTick) { try { sceneMoved = window.__sceneTick(dt) || 0; } catch {} }
    // (2026.12.16-5) the bank display (waveform totem / emitter ring)
    // animates through the same loop - its return counts as activity so
    // the idle throttle never freezes a pulsing bank.
    if (window.__bankDisplayTick) {
      try { if (window.__bankDisplayTick(dt)) stageLastActivity = now; } catch {}
    }
    const vfxActive = !!(window.VFX && VFX.active);
    if (window.VFX) { try { VFX.tick(dt); } catch {} }
    // (2026.12.19-6) THE V2 ENGINE + THE STAGE SHOWCASE tick on the same
    // loop: FX2 renders every strata.vfx.v2 statement, the showcase fires
    // ALL vfx + ALL sfx on every asset type. Both count as activity so
    // the idle throttle never freezes a live stage.
    let showcaseMoved = 0;
    if (window.FX2) { try { FX2.tick(dt); } catch {} }
    if (window.__fxShowcaseTick) {
      try { showcaseMoved = window.__fxShowcaseTick(dt) || 0; } catch {}
    }
    const fx2Active = !!(window.FX2 && FX2.active);
    if (autoRotate) { orb.az += dt * 0.45; applyCamera(); }
    // What is actually moving this frame decides whether the stage is idle.
    if (playing || autoRotate || vfxActive || fx2Active || showcaseMoved
        || worldMoved || sceneMoved
        || scrubbing || window.__profFullRate) stageLastActivity = now;
    window.__stageIdle = (now - Math.max(stageLastActivity, stageLastPointer)) > 1800;
    if (window.__stageIdle && (now - stageLastRenderAt) < 100) {
      // IDLE: skip the draw entirely this frame; the bookkeeping above
      // stays cheap and honest, and any interaction renders immediately.
      return;
    }
    // FPS is measured on frames the loop actually DRAWS, so the number
    // says what the operator is seeing, not what rAF is doing.
    if (window.HW) { try { HW.tick(now, frameMs); } catch {} }
    if (now - fpsLast >= 750) {
      const fps = Math.round((frames * 1000) / (now - fpsLast));
      const el = document.getElementById('hud-fps');
      if (el) el.textContent = fps.toFixed(1);
      frames = 0; fpsLast = now;
    }
    stageLastRenderAt = now;
    renderer.render(scene, camera);
    // Camera shake offsets are undone the instant the frame is drawn, so
    // the orbit never accumulates drift from the noise it just saw.
    if (window.VFX) { try { VFX.endFrame(); } catch {} }
  }
  requestAnimationFrame(animate);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    const w = Math.round(window.innerWidth / 2), h = Math.round(window.innerHeight / 2);
    document.getElementById('axis-xneg').textContent = `-X ${w}.0`;
    document.getElementById('axis-xpos').textContent = `+X ${w}.0`;
    document.getElementById('axis-ypos').textContent = `+Y ${h}.0`;
    document.getElementById('axis-yneg').textContent = `-Y ${h}.0`;
  });

  function captureThumbnail() {
    if (!HAS3D) return '';
    try {
      renderer.render(scene, camera);
      const cv = document.createElement('canvas');
      cv.width = 320; cv.height = 180;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#08090c';
      ctx.fillRect(0, 0, 320, 180);
      ctx.drawImage(renderer.domElement, 0, 0, 320, 180);
      return cv.toDataURL('image/png');
    } catch { return ''; }
  }

