/* =====================================================================
 * DesignBridge Studio - 78-scene-timeline.js
 * THE SCENE TIMELINE - several assets acting as one vignette.
 *
 * "an example for the effect and the new feature which is using like two
 *  asset to make like an animation is like someone shooting which means a
 *  bullet needs to be there and for example a dummy or a target should be
 *  there. that should be a feature we can have for the model animation."
 *
 * A scene places assets on one stage; the timeline makes them ACT
 * TOGETHER. Each placed asset is an ACTOR (addressed by role), and one
 * document of timed steps - spawn, hide, move, rotY, scale, clip, fx, sfx,
 * camera - plays them as one vignette: the shooter aims, the bullet
 * appears and flies, the target reacts, the camera shakes.
 *
 * Both sides can author it:
 *   - the OPERATOR: PLAY / STOP / LOOP right in the scene panel;
 *   - the AI: the prompt door (/api/scene/prompt) teaches
 *     db.scene.timeline.v1 with the scene's REAL actors and their REAL
 *     clips, and the paste door validates + saves the reply onto the
 *     scene (/api/scene/timeline).
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * Roles: how a timeline step addresses a placed asset. Auto-named from
   * the asset's own name (deduped), so a saved scene and an AI reply mean
   * the same actor by the same word.
   * ------------------------------------------------------------------ */
  function sceneRoleAt(idx) {
    const it = sceneItems[idx];
    if (!it) return '';
    if (it.role) return it.role;
    let base = String(it.name || 'actor').toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    let role = base, n = 2;
    for (let i = 0; i < idx; i++) {
      const other = sceneItems[i] && (sceneItems[i].role
        || String(sceneItems[i].name || '').toLowerCase().replace(/[^a-z0-9_]+/g, '_'));
      if (other === role) { role = base + '_' + (n++); i = -1; }
    }
    return role;
  }
  window.sceneRoleAt = sceneRoleAt;

  /* The payload gains the roles (a wrap of scene's own payload builder,
   * so the save door carries them without 50-scene-mode knowing). */
  const _origSceneItemsPayload = window.sceneItemsPayload;
  window.sceneItemsPayload = function () {
    const items = _origSceneItemsPayload();
    return items.map((it, i) => Object.assign({}, it, { role: sceneRoleAt(i) }));
  };

  /* SAVING a scene now carries the timeline (the whole point: a vignette
   * is a placement AND a performance). */
  const _origSaveScene = window.saveCurrentScene;
  window.saveCurrentScene = async function () {
    if (!sceneItems.length) { toast('NOTHING TO SAVE', 'Place at least one asset.', 'warn'); return; }
    const name = await askText({
      title: 'SAVE THE SCENE', label: 'scene name',
      help: 'Which assets stand where, and the timeline that makes them act together - the vignette, not just the placement.',
      value: (window._lastSceneName || ''),
    });
    if (!name || !name.trim()) return;
    window._lastSceneName = name.trim();
    try {
      const r = await apiCall('/api/scenes/save', {
        method: 'POST',
        body: JSON.stringify({
          id: window._lastSceneId || '', name: name.trim(),
          items: sceneItemsPayload(),
          timeline: sceneTimeline.steps || [],
        }),
      });
      window._lastSceneId = r.id;
      sceneTimeline.steps = r.timeline || sceneTimeline.steps || [];
      toast('SCENE SAVED', `${name.trim()} · ${sceneItems.length} item(s) · ${(sceneTimeline.steps || []).length} timeline step(s)`, 'ok');
      if (typeof renderSceneList === 'function') renderSceneList();
      renderSceneTimelineCard();
    } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
  };

  /* ------------------------------------------------------------------ *
   * The player state.
   * ------------------------------------------------------------------ */
  const sceneTimeline = {
    steps: [],          // the db.scene.timeline steps, sorted by t
    duration: 0,
    loop: false,
    playing: false,
    t0: 0,
    stepIdx: 0,
    actors: null,       // Map(role -> actor state) while playing
    raf: 0,
    lastYield: 0,
  };

  /* The fx bank a name addresses - the same defaults the model track's
   * fx statements resolve from, so a timeline fx and an event fx with the
   * same name look the same. */
  const SCENE_FX_BANK = {
    spark:  { color: '#ffd34d', color2: '#ff7a1a', size: 1.6, count: 14, life: 0.30, speed: 60, spread: 25, gravity: 60 },
    burst:  { color: '#fb923c', color2: '#fde68a', size: 2.4, count: 22, life: 0.45, speed: 46, gravity: 30 },
    ring:   { color: '#7dd3fc', color2: '#e0f2fe', size: 2.0, count: 26, life: 0.55, speed: 34 },
    flash:  { color: '#ffffff', size: 5.0, count: 1, life: 0.14 },
    smoke:  { color: '#9ca3af', size: 3.0, count: 8, life: 0.90, up: 9 },
    trail:  { color: '#e2e8f0', color2: '#ffffff', size: 1.4, count: 3, life: 0.22 },
    muzzle: { color: '#fde68a', color2: '#ff922b', size: 1.8, count: 10, life: 0.16, speed: 80, spread: 12 },
    beam:   { color: '#a5f3fc', size: 1.2, count: 1, life: 0.25 },
    aura:   { color: '#a78bfa', size: 1.6, count: 12, life: 0.80, speed: 8 },
    debris: { color: '#a8a29e', size: 2.2, count: 9, life: 0.80, speed: 40, gravity: 140 },
  };

  const SCENE_EASE = {
    snap: () => 1,
    linear: f => f,
    smooth: f => f * f * (3 - 2 * f),
    in: f => f * f,
    out: f => 1 - (1 - f) ** 2,
    in_out: f => f < .5 ? 2 * f * f : 1 - 2 * (1 - f) ** 2,
  };

  /* ------------------------------------------------------------------ *
   * PLAY. Each frame: instant steps fire in t order, tweens interpolate
   * from the actor's base, clips loop through the actor's own rig.
   * ------------------------------------------------------------------ */
  async function sceneTimelinePlay() {
    if (!sceneItems.length) { toast('NOTHING PLACED', 'Place assets first - the timeline animates the scene.', 'warn'); return; }
    if (!(sceneTimeline.steps || []).length) {
      toast('NO TIMELINE', 'This scene has no steps yet - paste one with the AI door below.', 'warn');
      return;
    }
    // Every placed item already carries its rig data (boneSubs, clips, sfx
    // defs) from the moment it was placed - no fetch round needed.
    const actors = new Map();
    sceneItems.forEach((it, i) => {
      actors.set(sceneRoleAt(i), {
        item: it,
        base: { pos: it.grp.position.clone(), rotY: it.grp.rotation.y, scale: it.grp.scale.x },
        spawned: true, tweens: [], clip: null, clipT: 0,
        boneSubs: it.boneSubs || null, clips: it.clips || null,
        sfxDefs: it.sfxDefs || {},
      });
    });
    sceneTimeline.actors = actors;
    sceneTimeline.playing = true;
    sceneTimeline.stepIdx = 0;
    sceneTimeline.t0 = performance.now();
    sceneTimeline.duration = Math.max(0.5,
      ...sceneTimeline.steps.map(s => s.t + (s.dur || 0)));
    renderSceneTimelineCard();
    sceneTLFrame(performance.now());
  }

  function sceneTLStop(reset) {
    sceneTimeline.playing = false;
    cancelAnimationFrame(sceneTimeline.raf);
    if (reset !== false) {
      (sceneTimeline.actors || new Map()).forEach(a => {
        if (!a.item || !a.item.grp) return;
        a.item.grp.visible = true;
        a.item.grp.position.copy(a.base.pos);
        a.item.grp.rotation.y = a.base.rotY;
        a.item.grp.scale.setScalar(a.base.scale);
        resetBoneSubs(a);
      });
    }
    renderSceneTimelineCard();
  }

  function resetBoneSubs(a) {
    if (!a || !a.boneSubs) return;
    Object.values(a.boneSubs).forEach(sub => {
      sub.rotation.set(0, 0, 0);
      sub.scale.set(1, 1, 1);
      if (sub.userData.basePos) sub.position.copy(sub.userData.basePos);
    });
  }

  function sceneTLFrame(now) {
    if (!sceneTimeline.playing) return;
    let t = (now - sceneTimeline.t0) / 1000;
    const dur = sceneTimeline.duration || 2;
    if (t >= dur) {
      if (sceneTimeline.loop) {
        sceneTimeline.t0 = now;
        sceneTimeline.stepIdx = 0;
        (sceneTimeline.actors || new Map()).forEach(a => { a.tweens = []; a.clip = null; });
        t = 0;
      } else {
        sceneTLStop(false);
        return;
      }
    }
    // Fire every step whose time has come, in order.
    const steps = sceneTimeline.steps;
    while (sceneTimeline.stepIdx < steps.length && steps[sceneTimeline.stepIdx].t <= t) {
      sceneTLApply(steps[sceneTimeline.stepIdx]);
      sceneTimeline.stepIdx++;
    }
    // Tweens: base, then each tween's interpolated contribution.
    sceneTimeline.actors.forEach(a => {
      if (!a.item || !a.item.grp) return;
      const g = a.item.grp;
      g.position.copy(a.base.pos);
      g.rotation.y = a.base.rotY;
      g.scale.setScalar(a.base.scale);
      a.tweens.forEach(tw => {
        const f = tw.dur <= 0 ? 1
          : Math.min(1, Math.max(0, (t - tw.start) / tw.dur));
        const e = (SCENE_EASE[tw.ease] || SCENE_EASE.smooth)(f);
        if (tw.kind === 'move') {
          g.position.set(tw.from.x + (tw.to[0] - tw.from.x) * e,
                         tw.from.y + (tw.to[1] - tw.from.y) * e,
                         tw.from.z + (tw.to[2] - tw.from.z) * e);
        } else if (tw.kind === 'rotY') {
          g.rotation.y = tw.from + (tw.to - tw.from) * e;
        } else if (tw.kind === 'scale') {
          g.scale.setScalar(tw.from + (tw.to - tw.from) * e);
        }
      });
      // The actor's own clip, if one was fired at it.
      if (a.clip && a.clips && a.boneSubs) sceneTLClip(a, 1 / 60);
    });
    paintSceneTLTime(t);
    sceneTimeline.raf = requestAnimationFrame(sceneTLFrame);
  }

  function sceneTLApply(step) {
    const a = step.actor && sceneTimeline.actors.get(step.actor);
    switch (step.do) {
      case 'spawn':
        if (a) { a.item.grp.visible = true; a.spawned = true; }
        break;
      case 'hide':
        if (a) { a.item.grp.visible = false; a.spawned = false; }
        break;
      case 'move':
        if (a) a.tweens.push({ kind: 'move', start: step.t, dur: step.dur || 0,
                               ease: step.ease || 'smooth',
                               from: a.item.grp.position.clone(), to: step.to });
        break;
      case 'rotY':
        if (a) a.tweens.push({ kind: 'rotY', start: step.t, dur: step.dur || 0,
                               ease: step.ease || 'smooth',
                               from: a.item.grp.rotation.y, to: step.to });
        break;
      case 'scale':
        if (a) a.tweens.push({ kind: 'scale', start: step.t, dur: step.dur || 0,
                               ease: step.ease || 'smooth',
                               from: a.item.grp.scale.x, to: step.to });
        break;
      case 'clip':
        if (a && a.clips && a.clips[step.clip]) {
          a.clip = a.clips[step.clip];
          a.clipT = 0;
        }
        break;
      case 'fx': {
        const def = typeof step.fx === 'string'
          ? Object.assign({}, SCENE_FX_BANK[step.fx] || SCENE_FX_BANK.flash, { kind: step.fx })
          : step.fx;
        const pos = sceneTLAt(step.at, a);
        if (window.VFX) VFX.spawnFx(def, pos, [0, 1, 0]);
        break;
      }
      case 'sfx': {
        const defs = (a && a.sfxDefs) || {};
        if (window.VFX) VFX.playSfx(step.name, { defs });
        break;
      }
      case 'camera':
        if (window.VFX) VFX.shake(step.strength || 0.3);
        break;
    }
  }

  function sceneTLAt(at, actor) {
    if (Array.isArray(at)) return new THREE.Vector3(at[0], at[1], at[2]);
    const other = typeof at === 'string' ? sceneTimeline.actors.get(at) : null;
    const g = (other || actor || {}).item && (other || actor).item.grp;
    return g ? g.position.clone().add(new THREE.Vector3(0, 1, 0))
             : new THREE.Vector3(0, 2, 0);
  }

  /* The actor's own clip, evaluated against its rig exactly like the
   * world's placed assets evaluate theirs. */
  function sceneTLClip(a, dt) {
    const clip = a.clip;
    const dur = Math.max(0.01, clip.duration || 0.5);
    a.clipT = (a.clipT + dt) % dur;
    let t = a.clipT;
    if (clip.fps) t = Math.floor(t * clip.fps + 1e-6) / clip.fps;
    const byBone = {};
    (clip.keys || []).forEach(k => { (byBone[k.bone] = byBone[k.bone] || []).push(k); });
    Object.entries(a.boneSubs).forEach(([name, sub]) => {
      sub.rotation.set(0, 0, 0);
      sub.scale.set(1, 1, 1);
      if (sub.userData.basePos) sub.position.copy(sub.userData.basePos);
      const keys = (byBone[name] || []).slice().sort((p, q) => p.t - q.t);
      if (!keys.length) return;
      const { rot, pos, scale } = sampleBone(keys, t);
      if (rot) sub.rotation.set(rot[0] * Math.PI / 180, rot[1] * Math.PI / 180, rot[2] * Math.PI / 180);
      if (pos && sub.userData.basePos) {
        sub.position.set(sub.userData.basePos.x + pos[0],
                         sub.userData.basePos.y + pos[1],
                         sub.userData.basePos.z + pos[2]);
      }
      if (scale) sub.scale.set(scale[0], scale[1], scale[2]);
    });
  }

  /* ------------------------------------------------------------------ *
   * The card in the scene panel: transport, steps, and the AI doors.
   * ------------------------------------------------------------------ */
  function sceneTimelineCardEl() {
    let card = document.getElementById('scene-timeline-card');
    if (card) return card;
    const host = document.getElementById('scene-items');
    if (!host) return null;
    card = document.createElement('div');
    card.id = 'scene-timeline-card';
    card.className = 'p-3 rounded-2xl bg-white/[0.04] border border-violet-400/25 flex flex-col gap-2 mb-2';
    host.insertAdjacentElement('beforebegin', card);
    return card;
  }

  function renderSceneTimelineCard() {
    const card = sceneTimelineCardEl();
    if (!card) return;
    const steps = sceneTimeline.steps || [];
    card.innerHTML = `
      <div class="flex items-center gap-2">
        <div class="w-7 h-7 rounded-lg bg-violet-400/15 border border-violet-400/30 flex items-center justify-center text-violet-300 shrink-0">
          <span class="material-symbols-outlined text-[15px]">movie</span></div>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[11px] font-bold text-white">SCENE TIMELINE</div>
          <div class="font-mono text-[9.5px] text-zinc-500 truncate">
            ${steps.length} step(s) · ${(sceneTimeline.duration || 0).toFixed(1)}s · ${sceneItems.length} actor(s)</div>
        </div>
        <span class="font-mono text-[9.5px] px-2 py-0.5 rounded-full bg-black/40 border border-white/10 text-zinc-300" id="scene-tl-time">0.00s</span>
      </div>
      <div class="flex items-center gap-1.5">
        <button id="scene-tl-play" class="flex-1 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10px] font-bold tactile-btn" title="Play the vignette - every actor, every step, in time order">
          <span class="material-symbols-outlined text-[13px] align-middle">play_circle</span>
          ${sceneTimeline.playing ? 'PLAYING…' : 'PLAY'}</button>
        <button id="scene-tl-stop" class="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/10 font-mono text-[10px] font-semibold text-zinc-200 tactile-btn" title="Stop and put every actor back where it started">STOP</button>
        <button id="scene-tl-loop" class="px-3 py-1.5 rounded-full font-mono text-[10px] font-semibold border tactile-btn ${sceneTimeline.loop
          ? 'bg-violet-400/90 text-zinc-950 border-violet-400' : 'bg-white/[0.08] text-zinc-300 border-white/10 hover:bg-white/[0.16]'}" title="Loop the vignette until STOP">LOOP</button>
      </div>
      <div class="flex flex-col gap-0.5 max-h-40 overflow-y-auto pr-0.5" id="scene-tl-steps">
        ${steps.length ? steps.map(s => `
          <div class="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/40 border border-white/[0.06] font-mono text-[9px]">
            <span class="text-violet-300 w-10 shrink-0">${Number(s.t).toFixed(2)}s</span>
            <span class="text-zinc-300 w-20 truncate shrink-0">${escapeHtml(s.actor || '—')}</span>
            <span class="text-zinc-100 font-semibold">${escapeHtml(s.do)}</span>
            <span class="text-zinc-500 truncate flex-1">${escapeHtml(sceneTLStepDetail(s))}</span>
          </div>`).join('')
        : '<div class="font-mono text-[9.5px] text-zinc-600 px-1">No steps yet. Ask the AI door below, or paste one.</div>'}
      </div>
      <div class="grid grid-cols-2 gap-1.5">
        <button id="scene-tl-prompt" class="px-2 py-1.5 rounded-xl bg-violet-400/15 hover:bg-violet-400/25 border border-violet-400/30 font-mono text-[9px] font-bold text-violet-200 tactile-btn" title="Builds the timeline prompt - the scene's real actors, their real clips, and the db.scene.timeline.v1 grammar - onto the clipboard. Send it to your AI; its reply pastes back with PASTE THE TIMELINE.">COPY THE TIMELINE PROMPT</button>
        <button id="scene-tl-paste" class="px-2 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" title="Paste the AI's db.scene.timeline.v1 reply. It is validated - every actor must exist, every clip must be one that asset really has - and saved onto this scene.">PASTE THE TIMELINE</button>
      </div>
      <div class="font-mono text-[8.5px] text-zinc-500 leading-snug">
        The shooter-and-bullet vignette: place the shooter, a small projectile asset and a target,
        hide the projectile at t=0, spawn it at the muzzle, move it to the target, fx + sfx at the
        impact, react clip on the target. Two assets (or six) become one animation.</div>`;
    card.querySelector('#scene-tl-play').addEventListener('click', () => {
      if (sceneTimeline.playing) return;
      sceneTimelinePlay();
    });
    card.querySelector('#scene-tl-stop').addEventListener('click', () => sceneTLStop(true));
    card.querySelector('#scene-tl-loop').addEventListener('click', () => {
      sceneTimeline.loop = !sceneTimeline.loop;
      renderSceneTimelineCard();
    });
    card.querySelector('#scene-tl-prompt').addEventListener('click', async () => {
      try {
        const r = await apiCall('/api/scene/prompt', {
          method: 'POST',
          body: JSON.stringify({
            scene: {
              name: window._lastSceneName || '',
              items: sceneItemsPayload(),
              timeline: sceneTimeline.steps || [],
            },
          }),
        });
        await copyTextRobust(r.prompt || '');
        toast('TIMELINE PROMPT COPIED',
          'Send it to your AI; its reply is a db.scene.timeline.v1 JSON you paste back here.', 'ok');
      } catch (err) { toast('PROMPT FAILED', err.message, 'err'); }
    });
    card.querySelector('#scene-tl-paste').addEventListener('click', async () => {
      const txt = await askText({
        title: 'PASTE THE TIMELINE',
        label: 'the db.scene.timeline.v1 reply',
        help: 'Every actor must be one of this scene\'s, every clip must be one that asset really has - the studio refuses the rest. Ctrl+Enter to apply.',
        icon: 'movie', multiline: true, wide: true, confirmLabel: 'APPLY THE TIMELINE',
        placeholder: '{\n  "format": "db.scene.timeline.v1",\n  "scene": "…",\n  "steps": [\n    {"t": 0.0, "actor": "shooter", "do": "spawn"}\n  ]\n}',
      });
      if (txt === null) return;
      try {
        const r = await apiCall('/api/scene/timeline', {
          method: 'POST',
          body: JSON.stringify({
            id: window._lastSceneId || '',
            json: txt,
            items: sceneItemsPayload(),
          }),
        });
        window._lastSceneId = r.id;
        sceneTimeline.steps = r.timeline || [];
        sceneTimeline.duration = Math.max(0.5,
          ...sceneTimeline.steps.map(s => s.t + (s.dur || 0)));
        renderSceneTimelineCard();
        toast('TIMELINE APPLIED', `${sceneTimeline.steps.length} step(s) on ${(r.id || '').slice(0, 8)} - PLAY it.`, 'ok');
      } catch (err) { toast('TIMELINE REJECTED', err.message, 'err'); }
    });
  }
  window.__renderSceneTimelineCard = renderSceneTimelineCard;

  function sceneTLStepDetail(s) {
    switch (s.do) {
      /* (2026.12.16-4) `to` used to be printed with JSON.stringify, so a
       * step aimed at a single number read as: to {"value":16} over 2s —
       * raw JSON leaking into the operator's face. Now it reads like a
       * sentence: "to 16", "to 4, 0, 9", whatever the step actually says. */
      case 'move': case 'rotY': case 'scale': {
        const t = s.to;
        const val = (t && typeof t === 'object')
          ? (t.value !== undefined ? String(t.value)
            : ['x', 'y', 'z'].map(a => t[a]).filter(v => v !== undefined).join(', ')
              || JSON.stringify(t))
          : String(t);
        return `to ${val} over ${s.dur || 0}s ${s.ease || 'smooth'}`;
      }
      case 'clip': return `clip "${s.clip}"`;
      case 'fx': return Array.isArray(s.at) ? `at ${s.at.join(',')}` : `at ${s.at}`;
      case 'sfx': return `"${s.name}"`;
      case 'camera': return `shake ${s.strength}`;
      case 'note': return s.text || '';
      default: return '';
    }
  }

  function paintSceneTLTime(t) {
    const el = document.getElementById('scene-tl-time');
    if (el) el.textContent = t.toFixed(2) + 's';
  }

  /* (2026.12.6-3) THE CARD PAINTS WITH THE SCENE PANEL — WITHOUT THE
   * INFINITE LOOP. The old observer watched #scene-items' PARENT with
   * subtree:true, and renderSceneTimelineCard() both INSERTS the card
   * into that same parent and rewrites its innerHTML — so the card's own
   * paint re-fired the observer, which repainted the card, which re-fired
   * the observer: an endless microtask loop that wedged the whole tab the
   * moment scene mode turned on ("switching to the scene mode just makes
   * the website freeze").
   *
   * The fix is three rules, all structural:
   *   1. watch ONLY #scene-items (childList, no subtree) — the card is a
   *      SIBLING of the host, so the card's own DOM work is invisible to
   *      the observer by construction;
   *   2. a re-entrancy guard — even if a future edit makes the card paint
   *      into the watched host again, the repaint it triggers is skipped
   *      instead of looped;
   *   3. one repaint per frame at most (rAF debounce) — a drag that
   *      rebuilds the items every pointermove can never stack repaints. */
  (function watchScenePanel() {
    let tlPainting = false;
    let tlQueued = false;
    const mo = new MutationObserver(() => {
      if (!sceneModeOn || tlPainting) return;
      if (tlQueued) return;
      tlQueued = true;
      requestAnimationFrame(() => {
        tlQueued = false;
        if (!sceneModeOn || tlPainting) return;
        tlPainting = true;
        try { renderSceneTimelineCard(); }
        finally { tlPainting = false; }
      });
    });
    const host = document.getElementById('scene-items');
    if (host) mo.observe(host, { childList: true });
    if (sceneModeOn) renderSceneTimelineCard();
  })();

  /* Loading a scene brings its timeline with it. */
  const _origLoadScene = window.loadSceneById;
  window.loadSceneById = async function (sid) {
    await _origLoadScene(sid);
    try {
      const scenes = (await apiCall('/api/scenes', { method: 'POST', body: '{}' })).scenes || [];
      const sc = scenes.find(s => s.id === sid);
      sceneTimeline.steps = (sc && sc.timeline) || [];
      sceneTimeline.duration = Math.max(0.5,
        ...sceneTimeline.steps.map(s => s.t + (s.dur || 0)));
      renderSceneTimelineCard();
    } catch { /* the scene still loads without its timeline */ }
  };
