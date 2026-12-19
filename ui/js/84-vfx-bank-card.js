/* =====================================================================
 * DesignBridge Studio - 84-vfx-bank-card.js
 * THE VFX BANK CARD - visual effects as a first-class track, SEEN.
 *
 * "i think i describe the wrong thing, it should be VFX for SFX. it
 *  should be visual not sound effect... just split the ui options into
 *  two so like select them. so like we the important part is the
 *  visuals. the sound can be addressed later."
 *
 * A `vfxbank <name>` document compiles like any other asset (the grammar
 * is the same fx statement the model track knows), and when one is on
 * stage this card is its face: every effect listed with a LIVE LOOPING
 * MINI PREVIEW - a tiny 2D particle sim mirroring the effect's own
 * recipe, so the card shows the motion without spinning up the 3D
 * stage - plus a STAGE button that fires the real effect at the point
 * the camera is looking, PLAY ALL to see the bank in order, and the
 * JSON export one click away.
 *
 * PERFORMANCE CONTRACT (RAM/CPU matter): one shared rAF loop drives
 * every mini preview; each sim is capped at 16 particles; the loop
 * pauses when the tab is hidden, stops when the card leaves the tree,
 * and every render rebuilds the registry instead of leaking canvases.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ---- the mini-preview engine --------------------------------------
   * A 2D particle toy per effect row. It mirrors the RECIPE (the same
   * def numbers the 3D stage and the JSON export carry), not the render:
   * a spark streaks and falls, a ring expands on the ground, smoke
   * rises, an aura orbits. Small enough to run a dozen of them on a
   * laptop's efficiency core. */
  const VFXPREV_W = 108, VFXPREV_H = 44, VFXPREV_MAX = 16;

  const _vpPreviews = [];        // { canvas, ctx, def, parts, spawnAt, t }
  let _vpRaf = 0;

  function _vpHex(h) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(h || ''));
    if (!m) return [255, 255, 255];
    const n = parseInt(m[1], 16);
    return [(n >> 16 & 255), (n >> 8 & 255), (n & 255)];
  }

  function _vpEmit(sim, def, dt) {
    // One recipe step: how this kind seeds particles in the toy.
    const W = VFXPREV_W, H = VFXPREV_H, cx = W * 0.5, cy = H * 0.58;
    const c1 = _vpHex(def.color), c2 = _vpHex(def.color2 || def.color);
    const speed = Math.min((def.speed || 40) / 8, 7);
    const count = Math.max(3, Math.min(10, Math.round((def.count || 8) / 3)));
    const life = Math.max(0.25, Math.min(2.2, def.life || 0.4));
    const mix = () => {
      const t = Math.random();
      return [c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t,
              c1[2] + (c2[2] - c1[2]) * t];
    };
    const push = (x, y, vx, vy, sz, lf, glow) => {
      if (sim.parts.length >= VFXPREV_MAX) return;
      const c = mix();
      sim.parts.push({ x, y, vx, vy, r: c[0], g: c[1], b: c[2],
                       size: sz, life: lf, age: 0, grav: 0, glow: !!glow });
    };
    switch (def.kind) {
      case 'spark': {
        const spread = Math.max(0.25, Math.min(1.5, (def.spread || 25) / 30));
        for (let i = 0; i < count; i++) {
          const a = -Math.PI / 2 + (Math.random() - 0.5) * spread * 2;
          push(cx, cy, Math.cos(a) * speed * (0.6 + Math.random() * 0.8),
               Math.sin(a) * speed * (0.6 + Math.random() * 0.8),
               1.6, life * (0.5 + Math.random() * 0.4));
          const p = sim.parts[sim.parts.length - 1];
          if (p) p.grav = 10;
        }
        break;
      }
      case 'burst': {
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          push(cx, cy, Math.cos(a) * speed * (0.4 + Math.random()),
               Math.sin(a) * speed * (0.4 + Math.random()),
               2.0, life * (0.5 + Math.random() * 0.5));
          const p = sim.parts[sim.parts.length - 1];
          if (p) p.grav = (def.gravity || 0) / 20;
        }
        push(cx, cy, 0, 0, 9, 0.14, true);            // the core flash
        break;
      }
      case 'ring': {
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          push(cx + Math.cos(a) * 3, cy + 2, Math.cos(a) * speed * 1.4,
               -Math.random() * 1.4, 1.8, life * 0.8);
        }
        break;
      }
      case 'flash': {
        push(cx, cy, 0, 0, 11, 0.16, true);
        break;
      }
      case 'smoke': {
        for (let i = 0; i < count; i++) {
          push(cx + (Math.random() - 0.5) * 8, cy + 2,
               (Math.random() - 0.5) * 1.6, -1.5 - Math.random() * 1.4,
               4.2, life * 1.6);
        }
        break;
      }
      case 'trail': {
        const t = sim.t % life;
        const a = Math.PI * (0.15 + (t / life) * 0.7);
        const rr = 15;
        push(cx + Math.cos(a) * rr, cy - Math.sin(a) * rr * 0.8,
             -Math.sin(a) * 1.2, -Math.cos(a) * 0.5, 1.6, life * 0.5);
        break;
      }
      case 'muzzle': {
        const spread = Math.max(0.15, Math.min(1, (def.spread || 12) / 24));
        for (let i = 0; i < count; i++) {
          const a = -Math.PI / 4 + (Math.random() - 0.5) * spread;
          push(cx - 6, cy, Math.cos(a) * speed, Math.sin(a) * speed * 0.5,
               1.5, life * 0.6);
        }
        push(cx - 6, cy, 0, 0, 6, 0.1, true);
        break;
      }
      case 'beam': {
        const len = Math.min(W - 12, (def.size || 1.2) * 22 + 26);
        for (let i = 0; i <= 5; i++) {
          const f = i / 5;
          push(cx - len / 2 + len * f, cy, 0, 0, 3.4 * (1.1 - f * 0.5),
               life * (1 - f * 0.55), f < 0.3);
        }
        break;
      }
      case 'projectile': {
        push(cx - len_(), cy, 2.6 + speed * 0.3, 0, 2.6, life, true);
        break;
      }
      case 'aura': {
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + sim.t * 2.4;
          const r = 13;
          push(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.55,
               0, 0, 1.7, life * 0.9);
          const q = sim.parts[sim.parts.length - 1];
          if (q) q.orbit = { a, r, s: 2.4 };
        }
        break;
      }
      case 'debris': {
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          push(cx, cy - 4, Math.cos(a) * speed * 0.5,
               -Math.abs(Math.sin(a)) * speed * 0.6 - 1.5,
               2.4, life * 1.4);
          const p = sim.parts[sim.parts.length - 1];
          if (p) p.grav = 22;
        }
        break;
      }
      default: {
        for (let i = 0; i < Math.min(count, 5); i++) {
          const a = Math.random() * Math.PI * 2;
          push(cx, cy, Math.cos(a) * 2.2, Math.sin(a) * 2.2, 1.8, life);
        }
      }
    }
  }

  function _vpLen() { return VFXPREV_W * 0.7; }
  function len_() { return _vpLen(); }

  function _vpStep(sim, dt) {
    sim.t += dt;
    const def = sim.def, life = Math.max(0.25, Math.min(2.2, def.life || 0.4));
    const cycle = life + 0.55;
    // re-emit every cycle: the preview loops the effect forever
    if (sim.t >= (sim.nextSpawn || 0)) {
      _vpEmit(sim, def, dt);
      sim.nextSpawn = sim.t + cycle;
    }
    for (let i = sim.parts.length - 1; i >= 0; i--) {
      const p = sim.parts[i];
      p.age += dt;
      if (p.age >= p.life) { sim.parts.splice(i, 1); continue; }
      if (p.orbit) {
        p.orbit.a += p.orbit.s * dt;
        p.x = VFXPREV_W / 2 + Math.cos(p.orbit.a) * p.orbit.r;
        p.y = VFXPREV_H * 0.58 + Math.sin(p.orbit.a) * p.orbit.r * 0.55;
      } else {
        p.vy += (p.grav || 0) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
  }

  function _vpDraw(sim) {
    const ctx = sim.ctx, W = VFXPREV_W, H = VFXPREV_H;
    ctx.clearRect(0, 0, W, H);
    // the ground line a shockwave or debris reads against
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(8, H * 0.58 + 6, W - 16, 1);
    for (const p of sim.parts) {
      const k = 1 - p.age / p.life;
      const a = p.glow ? 0.95 * k : 0.8 * k + 0.12;
      ctx.fillStyle = `rgba(${p.r | 0},${p.g | 0},${p.b | 0},${a.toFixed(3)})`;
      const s = Math.max(1, p.size * (p.glow ? 1 : k * 0.9 + 0.25));
      ctx.beginPath();
      ctx.arc(p.x, p.y, s * 0.9, 0, Math.PI * 2);
      ctx.fill();
      if (p.glow) {
        ctx.fillStyle = `rgba(255,255,255,${(a * 0.5).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, s * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function _vpTick(ts) {
    _vpRaf = 0;
    const dt = Math.min(0.05, ((ts - (_vpTick.last || ts)) / 1000) || 0.016);
    _vpTick.last = ts;
    let alive = 0;
    for (const sim of _vpPreviews) {
      if (!sim.canvas.isConnected) continue;
      alive++;
      _vpStep(sim, dt);
      _vpDraw(sim);
    }
    if (!alive) { _vpPreviews.length = 0; return; }   // nothing on screen
    if (!document.hidden) _vpRaf = requestAnimationFrame(_vpTick);
  }

  function _vpKick() {
    // resume the loop only when there is something to animate
    if (!_vpRaf && !document.hidden && _vpPreviews.some(s => s.canvas.isConnected))
      _vpRaf = requestAnimationFrame(_vpTick);
  }
  document.addEventListener('visibilitychange', _vpKick);

  /* ---- (2026.12.19-6) V2 SPECS IN THE MINI PREVIEW -------------------
   * A gen:'v2' row carries a spec, not a v1 def. The mini preview
   * mirrors the RECIPE, so the spec is translated to the same def shape
   * the toy reads: kind from the render kind (debris-ish for mesh,
   * ring for oriented rings, beam for beam/bolt, smoke for fog, spark
   * for billboard cones), colour from the age ramp's first stop,
   * speed/life/count from the first emit + spawn ranges. It stays a 2D
   * TOY - the 3D stage renders the real thing. */
  window._vpDefFromSpec = function _vpDefFromSpec(spec) {
    if (!spec || !spec.emits || !spec.emits.length) return null;
    const em = spec.emits[0];
    const sp = spec.spawn || {};
    const rnd = (a, b) => (a == null ? b : (Array.isArray(a) ? a[0] + Math.random() * (a[1] - a[0]) : a));
    const render = (spec.render || {}).kind || 'billboard';
    const ramp = (spec.age || {}).color;
    const c1 = (ramp && ramp.length) ? ramp[0][1] : '#FFD9A0';
    const c2 = (ramp && ramp.length > 1) ? ramp[Math.min(ramp.length - 1, 1)][1] : c1;
    const kindMap = {
      billboard: 'spark', oriented: 'ring', velocity: 'spark',
      mesh: 'debris', ribbon: 'trail', beam: 'beam', bolt: 'beam',
      flipbook: 'smoke', light: 'flash', decal: 'ring',
      distortion: 'ring', fog: 'smoke',
    };
    const def = {
      kind: kindMap[render] || 'spark',
      color: c1, color2: c2,
      count: Math.max(3, Math.min(24,
        (em.bursts && em.bursts.length ? em.bursts[0][1]
          : Math.round((em.rate || 40) * 0.25)))),
      speed: rnd(sp.speed || em.speed, 46),
      life: rnd(sp.life || em.life, 0.6),
      size: Math.max(0.8, rnd(sp.size, 1.6)),
      spread: 30, gravity: 0,
    };
    const fld = spec.field || {};
    if (fld.gravity) def.gravity = Math.abs(fld.gravity[1] || 0);
    if (fld.buoyancy) def.up = fld.buoyancy * 8;
    return def;
  };

  /* ---- the card ------------------------------------------------------ */
  /* (2026.12.16-7) THE CARD ITSELF IS RETIRED - the bank lives in its own
   * right-dock tab now (102-bank-tab.js), full-height and internally
   * scrollable, instead of squeezed under AIM AT ONE PART at the bottom
   * of BUILD where 9 of 10 effects were clipped off-screen. The mini
   * preview engine ABOVE stays: the BANK tab's fx cards register their
   * canvases into the same shared loop, so one rAF still drives every
   * preview. fireEffectOnStage stays for the same reason. */
  window.__renderVfxCard = function renderVfxCard() { return; };

  function _vpSummarize(def) {
    const d = def || {};
    const bits = [];
    if (d.count != null) bits.push(`count ${d.count}`);
    if (d.speed != null) bits.push(`speed ${Math.round(d.speed)}`);
    if (d.size != null) bits.push(`size ${(+d.size).toFixed(1)}`);
    if (d.spread != null) bits.push(`spread ${Math.round(d.spread)}°`);
    if (d.gravity != null) bits.push(`grav ${Math.round(d.gravity)}`);
    if (d.up != null) bits.push(`up ${Math.round(d.up)}`);
    if (d.color) bits.push(`${d.color}${d.color2 ? '→' + d.color2 : ''}`);
    return escapeHtml(bits.join(' · '));
  }

  /** Fire one effect on the 3D stage, at the camera's look point - the
   * same door events fire through, so preview and gameplay match.
   * (2026.12.19-6) A V2 row fires its SPEC through FX2 - the real
   * recipe, every statement rendered - before the v1 def fallback. */
  function fireEffectOnStage(e, fromCanvas) {
    if (!window.VFX && !window.FX2) return;
    if (!e || (!e.def && !e.spec)) return;
    // the camera's orbit target, when the stage is up; otherwise origin
    let x = 0, y = 8, z = 0;
    try {
      if (typeof orb !== 'undefined' && orb && orb.target) {
        x = orb.target.x; y = orb.target.y + 4; z = orb.target.z;
      }
    } catch {}
    const at = new THREE.Vector3(x, y, z);
    if (e.spec && window.FX2) {
      try { FX2.play(e.spec, at); } catch {}
    } else if (e.def && window.VFX) {
      VFX.spawnFx(Object.assign({}, e.def), at);
    }
    toast(fromCanvas ? 'EFFECT FIRED' : 'EFFECT ON STAGE',
      `${e.name} · ${e.spec ? 'v2 spec' : e.shape} · ${(e.seconds || 0).toFixed(2)}s`, 'ok');
  }
