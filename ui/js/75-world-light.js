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
 * One rig, two drivers:
 *   - the OPERATOR: the LIGHTING card in the world panel - add a zone at
 *     the camera's focus, tune its colour, reach, strength and animation,
 *     save the current sun+zones as a named MODE and switch modes in one
 *     click;
 *   - the AI: the world ops light.zone / light.scenario / light.set,
 *     validated and reported server-side, editing the SAME list.
 *
 * Every zone is a real THREE.PointLight in the world scene (plus a small
 * emissive bulb so the lamp itself is visible), and the animations -
 * pulse, flicker, breathe, spin - ride the same worldTick clock the
 * block groups use.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  let worldLightsGroup = null;        // holds every zone light + bulb
  const worldLightNodes = new Map(); // zone name -> {light, bulb, zone}
  let worldLightClock = 0;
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
    return world.lighting;
  }

  /* ------------------------------------------------------------------ *
   * The lights themselves: one THREE.PointLight + a visible bulb per
   * zone, rebuilt whenever the zone list changes. Pulse/flicker/breathe
   * modulate the intensity; spin orbits the light inside its own reach,
   * like a searchlight sweeping.
   * ------------------------------------------------------------------ */
  function worldRebuildLights() {
    if (!HAS3D || !worldRoot) return;
    if (!worldLightsGroup) {
      worldLightsGroup = new THREE.Group();
    }
    while (worldLightsGroup.children.length) {
      const c = worldLightsGroup.children.pop();
      worldLightsGroup.remove(c);
      if (c.geometry) c.geometry.dispose();
      if (c.material) c.material.dispose();
    }
    worldLightNodes.clear();
    const lit = worldLightingDoc();
    if (!lit) return;
    (lit.zones || []).forEach(z => {
      const color = new THREE.Color(z.color || '#FFD9A0');
      const light = new THREE.PointLight(color, z.intensity || 1.2,
        (z.radius || 8) * 2.2, 1.6);
      light.position.set(z.at[0], z.at[1] + 0.5, z.at[2]);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 10, 8),
        new THREE.MeshBasicMaterial({ color }));
      bulb.position.copy(light.position);
      worldLightsGroup.add(light);
      worldLightsGroup.add(bulb);
      worldLightNodes.set(z.name, { light, bulb, zone: z });
    });
    if (worldModeOn && !worldLightsGroup.parent) worldRoot.add(worldLightsGroup);
    worldLightsGroup.visible = !!worldModeOn;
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
      if (!worldModeOn || !worldLightNodes.size) return;
      worldLightClock += dt;
      worldLightNodes.forEach(node => {
        const z = node.zone || {};
        const speed = z.speed || 1;
        const ph = worldLightClock * speed;
        const baseI = z.intensity == null ? 1.2 : z.intensity;
        let i = baseI;
        switch (z.anim) {
          case 'pulse':
            i = baseI * (0.62 + 0.38 * Math.sin(ph * Math.PI * 2 * 0.8));
            break;
          case 'flicker': {
            // two sines + a hard drop: firelight, not a strobe.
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
        node.bulb.material.color.copy(node.light.color)
          .multiplyScalar(Math.min(1.6, 0.45 + i * 0.55));
        if (z.anim === 'spin') {
          const r = (z.radius || 8) * 0.35;
          node.light.position.set(
            (z.at[0] || 0) + Math.cos(ph * 1.1) * r,
            (z.at[1] || 0) + 0.5,
            (z.at[2] || 0) + Math.sin(ph * 1.1) * r);
        } else {
          node.light.position.set(z.at[0], (z.at[1] || 0) + 0.5, z.at[2]);
        }
        node.bulb.position.copy(node.light.position);
      });
    };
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
      <div class="flex flex-col gap-0.5 px-1.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07]">
        <div class="flex items-center gap-1">
          <input type="color" data-wl-color="${i}" value="${z.color || '#FFD9A0'}" class="w-5 h-4 bg-transparent border-0 cursor-pointer p-0 shrink-0" title="The light's colour"/>
          <span class="font-mono text-[9.5px] text-zinc-200 truncate flex-1">${escapeHtml(z.name)}</span>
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
      </div>`).join('')
      : '<div class="font-mono text-[9px] text-zinc-600 px-1">no light zones yet</div>';

    host.querySelectorAll('[data-wl-color]').forEach(el =>
      el.addEventListener('input', () => wlPatch(+el.dataset.wlColor, z => { z.color = el.value; })));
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
    host.querySelectorAll('[data-wl-anim]').forEach(el =>
      el.addEventListener('change', () => wlPatch(+el.dataset.wlAnim, z => { z.anim = el.value; })));
    host.querySelectorAll('[data-wl-del]').forEach(el =>
      el.addEventListener('click', () => {
        lit.zones.splice(+el.dataset.wlDel, 1);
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
        return `<span class="flex items-center gap-0.5">
          <button data-wl-mode="${escapeHtml(nm)}" title="Switch the whole lighting rig to this mode - sun and every zone"
            class="px-1.5 py-0.5 rounded-full font-mono text-[8.5px] font-semibold border tactile-btn ${on
              ? 'bg-amber-300/90 text-zinc-950 border-amber-300' : 'bg-white/[0.05] text-zinc-300 border-white/10 hover:bg-white/[0.12]'}">
            ${escapeHtml(nm)}${sc.zones ? ` ·${sc.zones.length}z` : ''}</button>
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

  function wlPatch(i, fn) {
    const lit = worldLightingDoc();
    const z = lit && lit.zones[i];
    if (!z) return;
    fn(z);
    wlCommit();
  }

  function wlCommit() {
    worldDirty = true;
    worldRebuildLights();
    renderWorldLighting();
  }

  function wlActivate(name) {
    const lit = worldLightingDoc();
    const sc = lit && (lit.scenarios || {})[name];
    if (!sc) return;
    world.sun = Object.assign({}, world.sun, sc.sun || {});
    lit.zones = (sc.zones || []).map(z => Object.assign({}, z));
    lit.active = name;
    if (typeof applyWorldSun === 'function') applyWorldSun();
    wlCommit();
    toast('LIGHTING MODE LIVE', `${name} - sun + ${lit.zones.length} zone(s)`, 'ok');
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
                       intensity: 1.4, anim: 'none', speed: 1 });
      wlCommit();
      toast('LIGHT ZONE ADDED', `${nm + i} at ${at.join(',')} - tune it in the list.`, 'ok');
      return;
    }
    const save = e.target.closest && e.target.closest('#world-light-save-mode');
    if (save) {
      const lit = worldLightingDoc();
      const nm = await askText({
        title: 'SAVE THE LIGHTING MODE', label: 'mode name',
        icon: 'light_mode',
        help: 'Snapshots the CURRENT sun + every zone under this name - dawn, storm, molten night. One click switches the whole rig back to it; the AI can switch it too (light.scenario).',
        placeholder: 'dusk_raid',
        confirmLabel: 'SAVE',
      });
      if (!nm || !nm.trim()) return;
      const key = nm.trim().toLowerCase().replace(/\s+/g, '_').slice(0, 32);
      lit.scenarios[key] = {
        sun: Object.assign({}, world.sun),
        zones: (lit.zones || []).map(z => Object.assign({}, z)),
      };
      lit.active = key;
      wlCommit();
      toast('LIGHTING MODE SAVED', `${key} - sun + ${lit.zones.length} zone(s)`, 'ok');
      return;
    }
    const none = e.target.closest && e.target.closest('#world-light-clear-mode');
    if (none) {
      const lit = worldLightingDoc();
      lit.active = '';
      wlCommit();
    }
  });
