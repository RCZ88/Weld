/* =====================================================================
 * DesignBridge Studio - 75-world-light.js
 * WORLD LIGHTING ZONES + SCENARIOS - the sun is not the only lamp.
 *
 * "the lighting on the world feature is just WRONG ... it should be that
 *  the ai and the user should be able to control the light zone and to
 *  make different modes or like different scenarios with different
 *  combinations of lightings + animation combinations ... on the world
 *  mode."
 *
 * 2026.12.4-8: the zones used to render as a dot you could not find.
 * Each zone is now a COMPOSITE GIZMO - a glowing core orb, a billboard
 * bulb icon (readable from any distance), a translucent wireframe RANGE
 * SPHERE and a GROUND RING that show exactly what the light reaches -
 * with a markerSize of its own (0.5..10, default 1.75 blocks wide) that
 * is deliberately separate from intensity (brightness) and radius
 * (reach). Clicking a zone row - or its GO TO button - flies the camera
 * to the zone and selects it; clicking the gizmo in the viewport
 * selects it in the panel and shows the quick-edit row.
 *
 * One rig, two drivers:
 *   - the OPERATOR: the LIGHTING card in the world panel - add a zone at
 *     the camera's focus, tune its colour, reach, power, animation and
 *     marker size, save the current rig as a named MODE and switch
 *     modes in one click;
 *   - the AI: the world ops light.zone / light.scenario / light.set
 *     (markerSize rides light.zone), validated and reported server-side,
 *     editing the SAME list.
 *
 * Scenarios are FULL SNAPSHOTS (2026.12.4-8): a saved mode remembers
 * the sun, every zone, AND what everything was playing - the clip on
 * each placed asset, the motion on each block group - so switching a
 * mode moves the whole scene, not just the lamps.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  let worldLightsGroup = null;        // holds every zone light + gizmo
  const worldLightNodes = new Map(); // zone name -> {light, node, zone, gizmos}
  let worldLightClock = 0;
  let worldLightSelected = null;      // the zone name the panel/gizmo selected
  let worldGizmosOn = true;           // gizmo visibility toggle
  let worldCamTween = null;           // the click-to-focus camera flight
  const WORLD_ZONE_ANIMS = ['none', 'pulse', 'flicker', 'breathe', 'spin'];

  function worldLightingDoc() {
    if (!world) return null;
    if (!world.lighting || typeof world.lighting !== 'object') {
      world.lighting = { zones: [], scenarios: {}, active: '' };
    }
    if (!Array.isArray(world.lighting.zones)) world.lighting.zones = [];
    if (!world.lighting.scenarios || typeof world.lighting.scenarios !== 'object') {
      world.lighting.scenarios = {};
    }
    if (typeof world.lighting.active !== 'string') world.lighting.active = '';
    // markerSize arrives with the new documents; old zones default big
    // enough to see (that was the whole complaint). size (the PHYSICAL
    // lamp - bigger bulb, farther reach, softer falloff) defaults to 1:
    // a zone saved before it existed is a size-1 lamp, unchanged.
    (world.lighting.zones || []).forEach(z => {
      if (typeof z.markerSize !== 'number' || !(z.markerSize > 0)) z.markerSize = 1.75;
      if (typeof z.size !== 'number' || !(z.size > 0)) z.size = 1;
    });
    return world.lighting;
  }

  /* ------------------------------------------------------------------ *
   * The gizmo: one THREE.PointLight + a composite, sizeable marker.
   *   - a GLOWING CORE ORB (emissive, pulses with the zone's anim)
   *   - a BILLBOARD ICON (a camera-facing sprite square, readable at any
   *     distance - the tiny dot's replacement)
   *   - a wireframe RANGE SPHERE showing the reach (radius), translucent
   *   - a GROUND RING at the light's height, the coverage footprint
   * All of it scales with markerSize; the POINT LIGHT keeps intensity
   * (brightness) and distance (reach) of its own. One group per zone.
   * ------------------------------------------------------------------ */
  function _makeZoneGizmos(z, color) {
    const g = new THREE.Group();
    // The core orb - the lamp itself.
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.30, 12, 10),
      new THREE.MeshBasicMaterial({ color }));
    // The billboard: a camera-facing bright quad with a soft rim, so the
    // zone reads from across the canvas.
    const billboard = new THREE.Sprite(new THREE.SpriteMaterial({
      map: _zoneGlowTexture(), color, transparent: true, opacity: 0.9,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    billboard.scale.set(1.5, 1.5, 1);
    // The range sphere: the light's actual reach, translucent wire.
    const rangeSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 12),
      new THREE.MeshBasicMaterial({ color, wireframe: true,
                                    transparent: true, opacity: 0.10 }));
    // The ground ring: the footprint on the ground plane under the light.
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35,
                                    side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    // The selection halo: invisible until the zone is selected.
    const selRing = new THREE.Mesh(
      new THREE.RingGeometry(1.06, 1.24, 48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true,
                                    opacity: 0.75, side: THREE.DoubleSide,
                                    depthWrite: false }));
    selRing.rotation.x = -Math.PI / 2;
    g.add(core, billboard, rangeSphere, ring, selRing);
    return { group: g, core, billboard, rangeSphere, ring, selRing };
  }

  let _zoneGlowTex = null;
  function _zoneGlowTexture() {
    if (_zoneGlowTex) return _zoneGlowTex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const grd = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.5)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    _zoneGlowTex = new THREE.CanvasTexture(c);
    return _zoneGlowTex;
  }

  function worldRebuildLights() {
    if (!HAS3D || !worldRoot) return;
    if (!worldLightsGroup) {
      worldLightsGroup = new THREE.Group();
    }
    while (worldLightsGroup.children.length) {
      const c = worldLightsGroup.children.pop();
      worldLightsGroup.remove(c);
      c.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && o.material.dispose) o.material.dispose();
      });
    }
    worldLightNodes.clear();
    const lit = worldLightingDoc();
    if (!lit) return;
    (lit.zones || []).forEach(z => {
      const color = new THREE.Color(z.color || '#FFD9A0');
      // SIZE IS PHYSICAL (2026.12.5-1): a size-2 lamp is not just a
      // bigger marker - its light reaches farther and falls off softer.
      // distance scales with (0.55 + 0.45*size) so size 1 is exactly the
      // old lamp; intensity gets a gentle nudge because a bigger bulb
      // at the same power still covers more area; decay eases so the
      // falloff reads softer instead of just longer.
      const zs = Math.max(0.25, Math.min(8, z.size || 1));
      const baseI = z.intensity == null ? 1.2 : z.intensity;
      const light = new THREE.PointLight(color,
        baseI * (0.7 + 0.3 * zs),
        (z.radius || 8) * 2.2 * (0.55 + 0.45 * zs),
        Math.max(1.0, 1.7 - 0.1 * zs));
      light.position.set(z.at[0], z.at[1] + 0.5, z.at[2]);
      const gz = _makeZoneGizmos(z, color);
      gz.group.position.copy(light.position);
      worldLightsGroup.add(light);
      worldLightsGroup.add(gz.group);
      worldLightNodes.set(z.name, { light, node: gz, zone: z });
    });
    worldLightApplySizes();
    if (worldModeOn && !worldLightsGroup.parent) worldRoot.add(worldLightsGroup);
    worldLightsGroup.visible = !!worldModeOn && worldGizmosOn;
    worldLightPaintSelection();
  }

  /** markerSize drives the MARKER - the handle. size (2026.12.5-1)
   *  drives the LAMP ITSELF: the core orb and the billboard grow with
   *  it (a size-3 lamp is three times the bulb, visible across the
   *  canvas), while the point light's distance and decay were already
   *  scaled at build time. The range sphere keeps the radius: reach is
   *  reach, and it stays honest. */
  function worldLightApplySizes() {
    worldLightNodes.forEach((n, name) => {
      const z = n.zone || {};
      const m = Math.max(0.5, Math.min(10, z.markerSize || 1.75));
      const zs = Math.max(0.25, Math.min(8, z.size || 1));
      const r = Math.max(1, z.radius || 8);
      n.node.group.position.set(z.at[0], (z.at[1] || 0) + 0.5, z.at[2] || 0);
      n.node.core.scale.setScalar(m * zs);
      n.node.billboard.scale.set(1.5 * m * zs, 1.5 * m * zs, 1);
      n.node.billboard.position.set(0, 0, 0);
      n.node.rangeSphere.scale.setScalar(r);
      n.node.ring.scale.setScalar(r);
      n.node.ring.position.set(0, -((z.at[1] || 0) + 0.5) + 0.06, 0);
      n.node.selRing.scale.setScalar(r);
      n.node.selRing.position.copy(n.node.ring.position);
      n.node.group.visible = worldGizmosOn;
    });
  }

  /* Enter/leave keeps the group with the world root. */
  const _wlSetWorldMode = typeof setWorldMode === 'function' ? setWorldMode : null;
  if (_wlSetWorldMode) {
    const orig = setWorldMode;
    window.setWorldMode = function (on) {
      const was = worldModeOn;
      orig(on);
      if (worldModeOn !== was) {
        if (worldLightsGroup) {
          if (worldModeOn && worldRoot) worldRoot.add(worldLightsGroup);
          else if (worldLightsGroup.parent) worldLightsGroup.parent.remove(worldLightsGroup);
        }
        worldRebuildLights();
      }
    };
  }

  /* The animation clock rides the same worldTick everything else uses. */
  (function wrapWorldTick() {
    const base = window.__worldTick;
    window.__worldTick = function (dt) {
      if (typeof base === 'function') base(dt);
      // The focus flight: one eased hop per click, not a hard cut.
      if (worldCamTween) {
        const t = worldCamTween;
        t.k = Math.min(1, t.k + dt * 2.2);
        const e = 1 - Math.pow(1 - t.k, 3);      // ease-out cubic
        orb.target = {
          x: t.from.target.x + (t.to.target.x - t.from.target.x) * e,
          y: t.from.target.y + (t.to.target.y - t.from.target.y) * e,
          z: t.from.target.z + (t.to.target.z - t.from.target.z) * e,
        };
        orb.dist = t.from.dist + (t.to.dist - t.from.dist) * e;
        applyCamera();
        if (t.k >= 1) worldCamTween = null;
      }
      // The beacon beats on its own: it must animate even when the zones
      // list is empty (a scenario switch can clear it mid-ping).
      worldLightPingTick(dt);
      if (!worldModeOn || !worldLightNodes.size) return;
      worldLightClock += dt;
      worldLightNodes.forEach(node => {
        const z = node.zone || {};
        const speed = z.speed || 1;
        const ph = worldLightClock * speed;
        // The tick owns the intensity, so the SIZE scaling lives here too:
        // the constructor's scaled intensity would be overwritten on the
        // very first frame otherwise. Size scales reach at build time
        // (distance never changes per frame), brightness here.
        const zs = Math.max(0.25, Math.min(8, z.size || 1));
        const baseI = (z.intensity == null ? 1.2 : z.intensity) * (0.7 + 0.3 * zs);
        let i = baseI;
        switch (z.anim) {
          case 'pulse':
            i = baseI * (0.62 + 0.38 * Math.sin(ph * Math.PI * 2 * 0.8));
            break;
          case 'flicker': {
            const f = Math.sin(ph * 11.3) * Math.sin(ph * 5.1);
            i = baseI * (0.55 + 0.45 * Math.abs(f));
            if (Math.sin(ph * 23.7) > 0.94) i *= 0.5;
            break;
          }
          case 'breathe':
            i = baseI * (0.78 + 0.22 * Math.sin(ph * 1.4));
            break;
        }
        node.light.intensity = Math.max(0, i);
        const glow = Math.min(1.6, 0.45 + i * 0.55);
        node.node.core.material.color.copy(node.light.color)
          .multiplyScalar(glow);
        node.node.billboard.material.color.copy(node.light.color);
        node.node.billboard.material.opacity = 0.55 + 0.4 * Math.min(1, i);
        if (z.anim === 'spin') {
          const r = (z.radius || 8) * 0.35;
          node.light.position.set(
            (z.at[0] || 0) + Math.cos(ph * 1.1) * r,
            (z.at[1] || 0) + 0.5,
            (z.at[2] || 0) + Math.sin(ph * 1.1) * r);
        } else {
          node.light.position.set(z.at[0], (z.at[1] || 0) + 0.5, z.at[2]);
        }
        node.node.group.position.copy(node.light.position);
        // The selected halo breathes, so it is findable at a glance.
        if (z.name === worldLightSelected) {
          node.node.selRing.visible = worldGizmosOn;
          node.node.selRing.material.opacity = 0.5 + 0.3 * Math.sin(worldLightClock * 4);
        } else {
          node.node.selRing.visible = false;
        }
      });
    };
  })();

  /* ------------------------------------------------------------------ *
   * CLICK-TO-FOCUS: one smooth flight to the zone, framing its reach.
   * ------------------------------------------------------------------ */
  function worldLightFocus(name) {
    if (!HAS3D || !worldModeOn) return;
    const n = worldLightNodes.get(name);
    const lit = worldLightingDoc();
    const z = n ? n.zone
      : (lit.zones || []).find(q => q.name === name);
    if (!z) return;
    worldLightSelect(name);
    worldLightPing(z);
    const zs = Math.max(0.25, Math.min(8, z.size || 1));
    const r = Math.max(4, (z.radius || 8) * 2.4 * (0.55 + 0.45 * zs));
    worldCamTween = {
      k: 0,
      from: { target: { ...orb.target }, dist: orb.dist },
      to: { target: { x: z.at[0], y: (z.at[1] || 0) + (z.radius || 8) * 0.25, z: z.at[2] },
            dist: Math.max(14, r) },
    };
    toast('LIGHT IN FOCUS', `${z.name} at ${z.at.join(',')} · reach ${z.radius || 8} · size ${Number(zs).toFixed(2)}`, 'ok');
  }
  window.__worldLightFocus = worldLightFocus;

  /* ------------------------------------------------------------------ *
   * THE BEACON (2026.12.5-1) - "direct the user to the light to show
   * where it is". The camera flight lands you NEAR the zone, but a
   * flight is not a pointer: after it you still have to find the lamp
   * yourself. The ping is a 2.4-second vertical beam + expanding ground
   * rings at the zone, bright enough to read against the world even
   * with the gizmos toggled off - click a zone's name, GO TO, or a
   * gizmo in the viewport, and the lamp WAVE AT YOU.
   * ------------------------------------------------------------------ */
  let _wlPing = null;          // { group, t, dur }

  function worldLightPing(z) {
    if (!HAS3D || !worldRoot) return;
    if (_wlPing && _wlPing.group.parent) _wlPing.group.parent.remove(_wlPing.group);
    const color = new THREE.Color(z.color || '#FFD9A0');
    const group = new THREE.Group();
    // The beam: a tall, thin additive cylinder - a lighthouse sweep,
    // not a light source of its own.
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.55, 96, 10, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85,
                                    depthWrite: false,
                                    blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.position.y = 48;
    group.add(beam);
    // Two expanding ground rings, one chasing the other.
    const ringMat = () => new THREE.MeshBasicMaterial({ color, transparent: true,
      opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    const r1 = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 40), ringMat());
    const r2 = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 40), ringMat());
    [r1, r2].forEach(r => { r.rotation.x = -Math.PI / 2; r.position.y = 0.1; group.add(r); });
    group.position.set(z.at[0] || 0, (z.at[1] || 0) + 0.1, z.at[2] || 0);
    worldRoot.add(group);
    _wlPing = { group, t: 0, dur: 2.4, rings: [r1, r2], beam };
  }
  window.__worldLightPing = worldLightPing;

  function worldLightPingTick(dt) {
    const p = _wlPing;
    if (!p) return;
    p.t += dt;
    if (p.t >= p.dur) {
      if (p.group.parent) p.group.parent.remove(p.group);
      _wlPing = null;
      return;
    }
    const k = p.t / p.dur;                 // 0..1
    const fade = Math.max(0, 1 - k);
    p.beam.material.opacity = 0.85 * fade;
    p.rings.forEach((r, ri) => {
      // Ring 1 leads, ring 2 chases a half-beat behind: two beats of
      // sonar, not one lonely hoop.
      const kk = (p.t * 0.9 - ri * 0.45) % 1;
      const rr = 2 + kk * 26;
      r.scale.setScalar(rr);
      r.material.opacity = Math.max(0, 0.9 * (1 - kk) * fade);
    });
  }

  function worldLightSelect(name) {
    worldLightSelected = name || null;
    worldLightPaintSelection();
    renderWorldLighting();
  }

  function worldLightPaintSelection() {
    worldLightNodes.forEach((n, name) => {
      n.node.selRing.visible = (name === worldLightSelected) && worldGizmosOn;
    });
  }

  /* ------------------------------------------------------------------ *
   * Viewport picking: click a gizmo -> select it + quick-edit. Runs in
   * CAPTURE phase so the block tools never fire under the light.
   * ------------------------------------------------------------------ */
  (function wireLightPicking() {
    document.addEventListener('pointerdown', ev => {
      if (!worldModeOn || !worldLightsGroup || !renderer || !worldGizmosOn) return;
      if (ev.button !== 0) return;
      if (ev.target !== renderer.domElement) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (ev.clientX < rect.left || ev.clientX > rect.right
          || ev.clientY < rect.top || ev.clientY > rect.bottom) return;
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, camera);
      // Pick against core orbs and range spheres (the readable targets).
      const targets = [];
      worldLightNodes.forEach(n => {
        targets.push(n.node.core, n.node.rangeSphere);
      });
      const hits = rc.intersectObjects(targets, false);
      if (!hits.length) return;
      let g = hits[0].object;
      while (g && g.parent && g.parent !== worldLightsGroup) g = g.parent;
      const entry = [...worldLightNodes.entries()].find(([, n]) => n.node.group === g);
      if (!entry) return;
      // The click belongs to the light: select + focus the panel row.
      ev.stopImmediatePropagation();
      ev.preventDefault();
      worldLightSelect(entry[0]);
      const entryZone = entry[1] && entry[1].zone;
      if (entryZone) worldLightPing(entryZone);   // the beam, on click too
      const host = document.getElementById('world-light-zones');
      const row = host && host.querySelector(`[data-wl-row="${entry[0]}"]`);
      if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      toast('LIGHT ZONE SELECTED', `${entry[0]} - tune it in the LIGHTING list.`, 'ok');
    }, true);
  })();

  /* ------------------------------------------------------------------ *
   * The LIGHTING card: the zone rows and the scenario chips.
   * ------------------------------------------------------------------ */
  function renderWorldLighting() {
    const host = document.getElementById('world-light-zones');
    if (!host || !worldModeOn || !world) return;
    const lit = worldLightingDoc();
    const zones = lit.zones || [];
    host.innerHTML = zones.length ? zones.map((z, i) => `
      <div data-wl-row="${escapeHtml(z.name)}" class="flex flex-col gap-0.5 px-1.5 py-1 rounded-lg ${z.name === worldLightSelected ? 'bg-sky-400/[0.08] border border-sky-400/30' : 'bg-white/[0.03] border border-white/[0.07]'}">
        <div class="flex items-center gap-1">
          <input type="color" data-wl-color="${i}" value="${z.color || '#FFD9A0'}" class="w-5 h-4 bg-transparent border-0 cursor-pointer p-0 shrink-0" title="The light's colour"/>
          <span class="font-mono text-[9.5px] text-zinc-200 truncate flex-1 cursor-pointer" data-wl-focus="${i}" title="Click to fly the camera to this zone">${escapeHtml(z.name)}</span>
          <button data-wl-goto="${i}" class="w-4 h-4 rounded-md hover:bg-sky-400/25 text-zinc-500 hover:text-sky-300 flex items-center justify-center tactile-btn shrink-0" title="Go to this light - the camera flies to it">
            <span class="material-symbols-outlined text-[11px]">center_focus_strong</span></button>
          <button data-wl-del="${i}" class="w-4 h-4 rounded-md hover:bg-red-500/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" title="Remove this light zone">
            <span class="material-symbols-outlined text-[11px]">close</span></button>
        </div>
        <div class="grid grid-cols-5 gap-1 items-center">
          ${['x', 'y', 'z'].map((ax, k) => `
            <input type="number" step="0.5" data-wl-at="${i}:${k}" value="${z.at[k]}" title="${ax}"
              class="w-full bg-black/50 border border-white/10 rounded px-1 py-0.5 font-mono text-[8.5px] text-zinc-200 focus:outline-none"/>`).join('')}
          <label class="font-mono text-[8px] text-zinc-500 text-right" title="How far the light reaches">reach</label>
          <input type="number" step="1" min="1" max="64" data-wl-radius="${i}" value="${z.radius}"
            class="w-full bg-black/50 border border-white/10 rounded px-1 py-0.5 font-mono text-[8.5px] text-zinc-200 focus:outline-none"/>
        </div>
        <div class="grid grid-cols-5 gap-1 items-center">
          <label class="font-mono text-[8px] text-zinc-500 text-right" title="How strong the light is">power</label>
          <input type="number" step="0.1" min="0" max="4" data-wl-intensity="${i}" value="${z.intensity}"
            class="w-full bg-black/50 border border-white/10 rounded px-1 py-0.5 font-mono text-[8.5px] text-zinc-200 focus:outline-none"/>
          <select data-wl-anim="${i}" title="The light's animation"
            class="col-span-2 w-full bg-black/50 border border-white/10 rounded px-1 py-0.5 font-mono text-[8.5px] text-zinc-200 focus:outline-none">
            ${WORLD_ZONE_ANIMS.map(a => `<option value="${a}"${a === (z.anim || 'none') ? ' selected' : ''}>${a}</option>`).join('')}
          </select>
          <input type="number" step="0.1" min="0.1" max="8" data-wl-speed="${i}" value="${z.speed || 1}" title="animation speed"
            class="w-full bg-black/50 border border-white/10 rounded px-1 py-0.5 font-mono text-[8.5px] text-zinc-200 focus:outline-none"/>
        </div>
        <div class="flex items-center gap-1.5">
          <label class="font-mono text-[8px] text-zinc-500 shrink-0" title="How big the zone's 3D marker reads in the viewport - separate from brightness and reach">marker</label>
          <input type="range" min="0.5" max="10" step="0.25" data-wl-marker="${i}" value="${z.markerSize || 1.75}"
            class="flex-1 accent-amber-300 h-1" title="The gizmo's visual size - the handle on the light"/>
          <span class="font-mono text-[8.5px] text-amber-200 w-8 text-right shrink-0" data-wl-marker-label="${i}">${Number(z.markerSize || 1.75).toFixed(2)}</span>
        </div>
        <div class="flex items-center gap-1.5">
          <label class="font-mono text-[8px] text-zinc-500 shrink-0" title="The PHYSICAL size of the lamp - a size-2 lamp is twice the bulb AND its light reaches farther and falls off softer. This is the lamp itself; marker is only its handle">size</label>
          <input type="range" min="0.25" max="8" step="0.25" data-wl-size="${i}" value="${z.size || 1}"
            class="flex-1 accent-sky-300 h-1" title="The lamp's physical size - bigger is more visible and lights farther"/>
          <span class="font-mono text-[8.5px] text-sky-200 w-8 text-right shrink-0" data-wl-size-label="${i}">${Number(z.size || 1).toFixed(2)}</span>
        </div>
      </div>`).join('')
      : '<div class="font-mono text-[9px] text-zinc-600 px-1">no light zones yet</div>';

    host.querySelectorAll('[data-wl-color]').forEach(el =>
      el.addEventListener('input', () => wlPatch(+el.dataset.wlColor, z => { z.color = el.value; })));
    host.querySelectorAll('[data-wl-focus]').forEach(el =>
      el.addEventListener('click', () => {
        const z = zones[+el.dataset.wlFocus];
        if (z) worldLightFocus(z.name);
      }));
    host.querySelectorAll('[data-wl-goto]').forEach(el =>
      el.addEventListener('click', () => {
        const z = zones[+el.dataset.wlGoto];
        if (z) worldLightFocus(z.name);
      }));
    host.querySelectorAll('[data-wl-at]').forEach(el =>
      el.addEventListener('change', () => {
        const [i, k] = el.dataset.wlAt.split(':').map(Number);
        wlPatch(i, z => { z.at[k] = parseFloat(el.value) || 0; });
      }));
    ['radius', 'intensity', 'speed'].forEach(field => {
      host.querySelectorAll(`[data-wl-${field}]`).forEach(el =>
        el.addEventListener('change', () =>
          wlPatch(+el.dataset[('wl' + field.charAt(0).toUpperCase() + field.slice(1))],
                  z => { z[field] = Math.max(0.1, parseFloat(el.value) || z[field]); })));
    });
    // markerSize: instant visual feedback while dragging the slider.
    host.querySelectorAll('[data-wl-marker]').forEach(el =>
      el.addEventListener('input', () => {
        const i = +el.dataset.wlMarker;
        wlPatch(i, z => { z.markerSize = Math.max(0.5, Math.min(10, parseFloat(el.value) || 1.75)); }, false);
        const lbl = host.querySelector(`[data-wl-marker-label="${i}"]`);
        if (lbl) lbl.textContent = Number(el.value).toFixed(2);
      }));
    // size (2026.12.5-1): the lamp's PHYSICAL size - same instant
    // feedback, and a full light rebuild (distance and decay ride the
    // point light itself, so the change needs the rebuild, not just a
    // re-scale).
    host.querySelectorAll('[data-wl-size]').forEach(el =>
      el.addEventListener('input', () => {
        const i = +el.dataset.wlSize;
        wlPatch(i, z => { z.size = Math.max(0.25, Math.min(8, parseFloat(el.value) || 1)); }, false);
        const lbl = host.querySelector(`[data-wl-size-label="${i}"]`);
        if (lbl) lbl.textContent = Number(el.value).toFixed(2);
      }));
    host.querySelectorAll('[data-wl-size]').forEach(el =>
      el.addEventListener('change', () => {
        worldRebuildLights();
        renderWorldLighting();
      }));
    host.querySelectorAll('[data-wl-anim]').forEach(el =>
      el.addEventListener('change', () => wlPatch(+el.dataset.wlAnim, z => { z.anim = el.value; })));
    host.querySelectorAll('[data-wl-del]').forEach(el =>
      el.addEventListener('click', () => {
        lit.zones.splice(+el.dataset.wlDel, 1);
        if (worldLightSelected === lit.zones[+el.dataset.wlDel]?.name) worldLightSelected = null;
        if (lit.active) delete lit.scenarios[lit.active];  // saved modes keep their own copies
        wlCommit();
        toast('LIGHT ZONE REMOVED', 'The mode list keeps its own copies.', 'ok');
      }));

    // ---- the scenario chips --------------------------------------
    const chips = document.getElementById('world-light-scenarios');
    const activeLabel = document.getElementById('world-light-active');
    if (activeLabel) activeLabel.textContent = lit.active ? `live: ${lit.active}` : '';
    if (chips) {
      const names = Object.keys(lit.scenarios || {});
      chips.innerHTML = names.length ? names.map(nm => {
        const sc = lit.scenarios[nm] || {};
        const on = nm === lit.active;
        const extra = (sc.assetAnims ? Object.keys(sc.assetAnims).length : 0)
          + (sc.groupAnims ? Object.keys(sc.groupAnims).length : 0);
        return `<span class="flex items-center gap-0.5">
          <button data-wl-mode="${escapeHtml(nm)}" title="Switch the whole scene to this mode - sun, every zone and every remembered clip"
            class="px-1.5 py-0.5 rounded-full font-mono text-[8.5px] font-semibold border tactile-btn ${on
              ? 'bg-amber-300/90 text-zinc-950 border-amber-300' : 'bg-white/[0.05] text-zinc-300 border-white/10 hover:bg-white/[0.12]'}">
            ${escapeHtml(nm)}${sc.zones ? ` ·${sc.zones.length}z` : ''}${extra ? ` ·${extra}a` : ''}</button>
          <button data-wl-mode-del="${escapeHtml(nm)}" class="w-3.5 h-3.5 rounded-full hover:bg-red-500/25 text-zinc-600 hover:text-red-300 flex items-center justify-center tactile-btn" title="Delete this mode">
            <span class="material-symbols-outlined text-[10px]">close</span></button>
        </span>`;
      }).join('') : '<span class="font-mono text-[9px] text-zinc-600">no saved modes yet</span>';
      chips.querySelectorAll('[data-wl-mode]').forEach(b =>
        b.addEventListener('click', () => wlActivate(b.dataset.wlMode)));
      chips.querySelectorAll('[data-wl-mode-del]').forEach(b =>
        b.addEventListener('click', () => {
          delete lit.scenarios[b.dataset.wlModeDel];
          if (lit.active === b.dataset.wlModeDel) lit.active = '';
          wlCommit();
        }));
    }
  }
  window.__renderWorldLighting = renderWorldLighting;

  function wlPatch(i, fn, repaint = true) {
    const lit = worldLightingDoc();
    const z = lit && lit.zones[i];
    if (!z) return;
    fn(z);
    wlCommit(repaint);
  }

  function wlCommit(repaint = true) {
    worldDirty = true;
    worldRebuildLights();
    if (repaint) renderWorldLighting();
  }

  function wlActivate(name) {
    const lit = worldLightingDoc();
    const sc = lit && (lit.scenarios || {})[name];
    if (!sc) return;
    world.sun = Object.assign({}, world.sun, sc.sun || {});
    lit.zones = (sc.zones || []).map(z => Object.assign({}, z));
    lit.active = name;
    // FULL MODE SWITCH: the remembered motion comes back with the lights -
    // placed assets play their clips, groups get their anims.
    if (typeof applyWorldSun === 'function') applyWorldSun();
    const aa = sc.assetAnims || {};
    if (Object.keys(aa).length) {
      (world.assets || []).forEach(a => {
        const key = `${a.asset}@${a.at}`;
        const ent = aa[key];
        if (ent && ent.anim) {
          a.anim = ent.anim;
          if (ent.animSpeed) a.animSpeed = ent.animSpeed;
        }
      });
    }
    if (sc.groupAnims) world.anims = Object.assign({}, sc.groupAnims);
    wlCommit();
    if (typeof paintWorldPanel === 'function') paintWorldPanel();
    if (typeof worldQueueRebuild === 'function') worldQueueRebuild();
    toast('LIGHTING MODE LIVE', `${name} - sun + ${lit.zones.length} zone(s)`
      + (Object.keys(aa).length ? ` + ${Object.keys(aa).length} clip(s)` : ''), 'ok');
  }

  /** A full snapshot in the UI too: sun + zones + what everything was
   *  PLAYING (asset clips, group anims) - the same shape the server's
   *  light.scenario save=true writes. */
  function wlSnapshot() {
    const lit = worldLightingDoc();
    const assetAnims = {};
    (world.assets || []).forEach(a => {
      if (a.anim) {
        const ent = { anim: a.anim };
        if (a.animSpeed) ent.animSpeed = a.animSpeed;
        assetAnims[`${a.asset}@${a.at}`] = ent;
      }
    });
    return {
      sun: Object.assign({}, world.sun),
      zones: (lit.zones || []).map(z => Object.assign({}, z)),
      assetAnims,
      groupAnims: Object.assign({}, world.anims || {}),
    };
  }

  /* ------------------------------------------------------------------ *
   * The card's buttons. Delegated once - the panel rebuilds freely.
   * ------------------------------------------------------------------ */
  document.addEventListener('click', async e => {
    if (!worldModeOn || !world) return;
    const add = e.target.closest && e.target.closest('#world-light-add');
    if (add) {
      const lit = worldLightingDoc();
      // The screen centre is the natural place for a new lamp: a ray from
      // the camera through it, onto the ground, rounded to the grid.
      let at = [10, 6, 10];
      try {
        const rc = new THREE.Raycaster();
        rc.setFromCamera(new THREE.Vector2(0, 0), camera);
        const hit = new THREE.Vector3();
        if (rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) {
          at = [Math.round(hit.x), 6, Math.round(hit.z)];
        }
      } catch {}
      let i = 1;
      let nm = 'lamp';
      const taken = new Set((lit.zones || []).map(z => z.name));
      while (taken.has(nm + i)) i++;
      lit.zones.push({ name: nm + i, at, radius: 10, color: '#FFD9A0',
                       intensity: 1.4, anim: 'none', speed: 1, markerSize: 1.75 });
      worldLightSelect(nm + i);
      wlCommit();
      toast('LIGHT ZONE ADDED', `${nm + i} at ${at.join(',')} - visible as an orb + its reach sphere.`, 'ok');
      return;
    }
    const giz = e.target.closest && e.target.closest('#world-light-gizmos');
    if (giz) {
      worldGizmosOn = !worldGizmosOn;
      giz.classList.toggle('bg-white/20', worldGizmosOn);
      worldRebuildLights();
      toast(worldGizmosOn ? 'LIGHT GIZMOS ON' : 'LIGHT GIZMOS OFF',
            worldGizmosOn ? 'Orbs, reach spheres and ground rings are visible.'
                          : 'The lights still shine; only the markers are hidden.', 'ok');
      return;
    }
    const save = e.target.closest && e.target.closest('#world-light-save-mode');
    if (save) {
      const lit = worldLightingDoc();
      const nm = await askText({
        title: 'SAVE THE LIGHTING MODE', label: 'mode name',
        icon: 'light_mode',
        help: 'Snapshots the WHOLE scene - sun, every zone, and what everything was playing (asset clips, group anims). One click switches it all back; the AI can switch it too (light.scenario).',
        placeholder: 'dusk_raid',
        confirmLabel: 'SAVE',
      });
      if (!nm || !nm.trim()) return;
      const key = nm.trim().toLowerCase().replace(/\s+/g, '_').slice(0, 32);
      lit.scenarios[key] = wlSnapshot();
      lit.active = key;
      wlCommit();
      toast('LIGHTING MODE SAVED', `${key} - sun + ${lit.zones.length} zone(s)`
        + ` + ${Object.keys(lit.scenarios[key].assetAnims).length} clip(s)`, 'ok');
      return;
    }
    const none = e.target.closest && e.target.closest('#world-light-clear-mode');
    if (none) {
      const lit = worldLightingDoc();
      lit.active = '';
      wlCommit();
    }
  });
