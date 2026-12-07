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

  /* ---- the card ------------------------------------------------------ */
  window.__renderVfxCard = function renderVfxCard() {
    const m = state.mesh;
    const p = getActiveProject();
    // Show only for a compiling vfx asset: a broken bank has its REPORT
    // tab and its error badge, not a preview grid with stale numbers.
    const on = !!(m && m.ok && m.kind === 'vfx' && Array.isArray(m.effects));
    let card = document.getElementById('vfx-bank-card');
    if (!on) {
      if (card) card.classList.add('hidden');
      // the old canvases left the DOM with the asset switch; the shared
      // loop notices on its next tick and stops itself feeding nothing
      return;
    }
    const host = document.getElementById('comps-wrap')
      || document.getElementById('components-card');
    if (!host) return;
    if (!card) {
      card = document.createElement('div');
      card.id = 'vfx-bank-card';
      card.className = 'p-3 rounded-2xl bg-white/[0.04] border border-amber-400/25 flex flex-col gap-2';
      host.insertAdjacentElement('afterend', card);
    }
    card.classList.remove('hidden');
    // every render rebuilds the preview registry - the old canvases are
    // gone with the old DOM, and the loop drops them on the next tick
    _vpPreviews.length = 0;
    const effects = m.effects || [];
    const total = effects.reduce((s, e) => s + (e.seconds || 0), 0);
    card.innerHTML = `
      <div class="flex items-center gap-2">
        <div class="w-7 h-7 rounded-lg bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
          <span class="material-symbols-outlined text-[15px]">flare</span>
        </div>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[11px] font-bold text-white">VFX BANK</div>
          <div class="font-mono text-[9.5px] text-zinc-500 truncate">
            ${escapeHtml(m.bank || (p && p.name) || '')} · ${effects.length} effect(s) · ${total.toFixed(2)} s total</div>
        </div>
        <button id="vfx-play-all" class="px-2.5 py-1 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[9.5px] font-bold tactile-btn shrink-0" title="Fire every effect in order on the stage - the whole bank as one show">
          <span class="material-symbols-outlined text-[12px] align-middle">play_circle</span> PLAY ALL</button>
        <!-- THE JSON EXPORT, ON THE CARD. The one-click download for the
             thing a VFX bank IS: every effect resolved, engine-readable,
             one file per effect plus the vfx.json manifest. Same route as
             fmt=vfx anywhere else; byte-identical. -->
        <button id="vfx-json-export" class="px-2.5 py-1 rounded-full bg-amber-400/90 hover:bg-amber-300 text-zinc-950 font-mono text-[9.5px] font-bold tactile-btn shrink-0" title="Download this bank as engine-readable JSON - one file per effect, plus the vfx.json manifest">
          <span class="material-symbols-outlined text-[12px] align-middle">file_download</span> JSON</button>
      </div>
      ${(m.notes && m.notes.length) ? `<div class="font-mono text-[9.5px] text-zinc-400 leading-snug px-1">${escapeHtml(m.notes[0])}</div>` : ''}
      <div class="flex flex-col gap-1">
        ${effects.map((e, i) => `
          <div class="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-black/40 border border-white/[0.07]">
            <canvas data-vfx-prev="${i}" width="${VFXPREV_W}" height="${VFXPREV_H}" class="rounded-lg bg-black/50 border border-white/[0.06] cursor-pointer shrink-0" title="Click to fire '${escapeHtml(e.name)}' on the stage"></canvas>
            <div class="min-w-0 flex-1 flex flex-col gap-0.5">
              <div class="flex items-center gap-1.5">
                <span class="font-mono text-[10.5px] text-zinc-100 truncate" title="${escapeHtml(e.name)}">${escapeHtml(e.name)}</span>
                <span class="px-1 py-px rounded bg-amber-400/10 border border-amber-400/20 font-mono text-[8px] text-amber-300/90 uppercase shrink-0">${escapeHtml(e.shape || '')}</span>
              </div>
              <span class="font-mono text-[8.5px] text-zinc-500 truncate">${_vpSummarize(e.def)}</span>
            </div>
            <span class="font-mono text-[8.5px] text-zinc-500 shrink-0">${(e.seconds || 0).toFixed(2)}s</span>
            <button data-vfx-stage="${i}" class="px-2 py-1 rounded-full bg-amber-400/15 hover:bg-amber-400/30 border border-amber-400/30 text-amber-200 font-mono text-[9px] font-bold tactile-btn shrink-0" title="Fire this effect on the stage, at the point the camera is looking">
              <span class="material-symbols-outlined text-[12px] align-middle">bolt</span> STAGE</button>
          </div>`).join('') || '<div class="font-mono text-[9.5px] text-zinc-600 px-1">No effects - add fx lines to the document.</div>'}
      </div>
      <div class="font-mono text-[8.5px] text-zinc-500 leading-snug">
        The mini previews loop the effect's own recipe; STAGE fires the real thing through the
        viewport FX engine (<span class="text-zinc-300">VFX.spawnFx</span>) - the same render events use, so what you see
        is what plays. The JSON export (fmt <span class="text-zinc-300">vfx</span>) carries the same numbers the engine reads.</div>`;

    // wire the mini previews into the shared loop
    card.querySelectorAll('[data-vfx-prev]').forEach(c => {
      const e = effects[+c.dataset.vfxPrev];
      if (!e) return;
      const sim = { canvas: c, ctx: c.getContext('2d'),
                    def: e.def || {}, parts: [], t: 0 };
      _vpEmit(sim, sim.def, 0.016);
      _vpPreviews.push(sim);
      c.addEventListener('click', () => fireEffectOnStage(e, true));
    });
    _vpKick();

    card.querySelectorAll('[data-vfx-stage]').forEach(b =>
      b.addEventListener('click', () => {
        const e = effects[+b.dataset.vfxStage];
        if (e) fireEffectOnStage(e, false);
      }));
    const all = card.querySelector('#vfx-play-all');
    if (all) all.addEventListener('click', () => {
      let t = 0;
      effects.forEach(e => {
        setTimeout(() => fireEffectOnStage(e, false), t * 1000);
        t += Math.max((e.seconds || 0.4) + 0.15, 0.55);
      });
      toast('BANK PLAYING ON STAGE', `${effects.length} effect(s), ${t.toFixed(1)}s`, 'ok');
    });
    const jsonBtn = card.querySelector('#vfx-json-export');
    if (jsonBtn) jsonBtn.addEventListener('click', () => {
      if (!requireServer()) return;
      const pid = state.activeProjectId;
      const commit = getActiveCommit();
      if (!pid || !commit) return;
      downloadFrom(`${API.BASE}/api/export/${pid}/${commit.id}/vfx`,
        'RENDERING THE JSON…', `${(p && p.name) || 'vfx bank'} · ${effects.length} effect(s)`)
        .then(res => toast('VFX BANK DOWNLOADED', `${res.name} · ${prettyBytes(res.bytes)}`, 'ok'))
        .catch(err => toast('VFX EXPORT FAILED', err.message, 'err'));
    });
  };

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
   * same door events fire through, so preview and gameplay match. */
  function fireEffectOnStage(e, fromCanvas) {
    if (!window.VFX) return;
    if (!e || !e.def) return;
    // the camera's orbit target, when the stage is up; otherwise origin
    let x = 0, y = 8, z = 0;
    try {
      if (typeof orb !== 'undefined' && orb && orb.target) {
        x = orb.target.x; y = orb.target.y + 4; z = orb.target.z;
      }
    } catch {}
    VFX.spawnFx(Object.assign({}, e.def),
      new THREE.Vector3(x, y, z));
    toast(fromCanvas ? 'EFFECT FIRED' : 'EFFECT ON STAGE',
      `${e.name} · ${e.shape} · ${(e.seconds || 0).toFixed(2)}s`, 'ok');
  }
