/* =====================================================================
 * DesignBridge Studio - 52-vfx.js
 * THE FX ENGINE - particles, camera shake, cue blips, the event log.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * (2026.12.16-7) THE STUDIO AUDIO ENGINE - one shared AudioContext.
   *
   * "Web Audio AudioContext initializes in suspended state" - browsers
   * only let audio start after a user gesture, and the old code created
   * its context lazily at PLAY time, so the FIRST cue of a session (the
   * one that proved the bank worked) was routinely swallowed. The
   * context is a singleton now, RESUMED ON THE FIRST POINTERDOWN OR
   * KEYDOWN of the session, before any cue tries to use it - so the
   * first PLAY is heard, not lost. Everything below (blips, cues, the
   * bank transport) reads the same ctx.
   * ===================================================================== */
  window.StudioAudio = (() => {
    let ctx = null;
    // (2026.12.19-2) BLOCKED IS A FACT THE PLAY PATHS RAISE: a cue that
    // threw must not look like a cue that played. The flag turns the
    // stage-bar chip red, and clears itself the moment the context is
    // honestly running again.
    let blocked = false;
    // (2026.12.20-7) THE MASTER MUTE. The operator's demand: "i want to be
    // able to MUTE THE FUCKING AUDIO" - one switch, everything silent:
    // the v1 synth voices, the v2 cue buses, the blips, every future
    // engine. Every producer connects to StudioAudio.dest(), never to
    // actx.destination, so the single master gain node is the one tap
    // that silences the whole studio (and one place to add a volume
    // slider later).
    let masterGain = null;
    let muted = false;
    function dest() {
      const c = ensure();
      if (!c) return null;
      if (!masterGain) {
        masterGain = c.createGain();
        masterGain.gain.value = muted ? 0 : 1;
        masterGain.connect(c.destination);
      }
      return masterGain;
    }
    function setMuted(on) {
      muted = !!on;
      if (masterGain) masterGain.gain.value = muted ? 0 : 1;
    }
    function ensure() {
      try {
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ctx = new AC();
          // (2026.12.19-2) THE TRUTHFUL FEED: the chip follows the REAL
          // context state through onstatechange - including the browser
          // re-suspending it later (tab throttle, OS pause) - instead of
          // guessing from studio flags. A real transition TO running is
          // also one honest way the blocked flag clears itself.
          try {
            ctx.onstatechange = () => {
              if (ctx.state === 'running') blocked = false;
              paintAudioState();
            };
          } catch {}
        }
        if (ctx.state === 'suspended') ctx.resume();
      } catch { ctx = null; }
      return ctx;
    }
    // (2026.12.19-2) THE ONE-QUESTION API the chip reads: 'no-support'
    // (no AudioContext constructor at all), 'idle' (support, but nothing
    // has asked for audio yet), 'blocked' (sticky: the last play attempt
    // threw - cleared only by a real recovery, never by a read), or the
    // context's own state word ('running' / 'suspended' / 'closed').
    function state() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (blocked) return 'blocked';
      if (!ctx) return AC ? 'idle' : 'no-support';
      return ctx.state;
    }
    function markBlocked() { blocked = true; }
    function clearBlocked() { blocked = false; }
    // The chip's click door: attempt the resume, resolve with the state
    // the context actually landed in - the caller reports the result.
    function tryResume() {
      const c = ensure();
      if (!c) return Promise.resolve('no-support');
      return c.resume().then(() => {
        if (c.state === 'running') blocked = false;   // a real recovery
        return c.state;
      }).catch(() => c.state);
    }
    // The unlock: the first gesture anywhere in the studio warms the
    // context, so the first cue is never the sacrificed one.
    const unlock = () => { ensure();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return { ensure, state, markBlocked, clearBlocked, tryResume,
             dest, setMuted, get muted() { return muted; },
             get ctx() { return ctx; } };
  })();

  /* =====================================================================
   * (2026.12.19-2) THE HONEST AUDIO STATE, ON THE SURFACE.
   *
   * The SFX toggle (#vfx-sfx-btn) shows the studio's own flag - what the
   * OPERATOR asked for. It says nothing about what the BROWSER allows:
   * an AudioContext can sit suspended, a play attempt can throw, and the
   * old catch blocks ate it all silently ("audio blocked or
   * unavailable") - a silent studio looked exactly like a working one.
   *
   * The chip next to that toggle (#audio-state-chip, ui/index.html)
   * shows the REAL state - running (green) / suspended (amber, click to
   * unlock) / blocked (red, a play attempt failed) / unavailable (no
   * AudioContext at all) - repainted on every onstatechange and after
   * every play attempt. Clicking it attempts resume() and reports the
   * result. Failures ride the studio's existing global hook
   * (window.errorCenter.report, 99-error-center.js) instead of dying in
   * a silent catch.
   * ===================================================================== */
  const AUDIO_STATES = {
    running:      { label: 'audio: running',                    dot: '#34d399', text: '#a7f3d0',
                    title: 'The shared AudioContext is running - cue blips will be heard.' },
    suspended:    { label: 'audio: suspended — click to unlock', dot: '#fbbf24', text: '#fcd34d',
                    title: 'The AudioContext is suspended - browsers only start audio on a gesture. Click the chip to attempt resume.' },
    blocked:      { label: 'audio: blocked',                    dot: '#f87171', text: '#fca5a5',
                    title: 'The last play attempt threw. Click the chip to attempt resume - the error center holds the report.' },
    'no-support': { label: 'audio: unavailable',                dot: '#71717a', text: '#a1a1aa',
                    title: 'This browser exposes no AudioContext - synthesized cue blips cannot play here.' },
    idle:         { label: 'audio: idle',                       dot: '#52525b', text: '#a1a1aa',
                    title: 'The shared AudioContext is created on the first gesture or play - nothing has asked for audio yet.' },
  };
  function paintAudioState() {
    const chip = document.getElementById('audio-state-chip');
    if (!chip) return;
    const st = (window.StudioAudio && StudioAudio.state) ? StudioAudio.state() : 'no-support';
    const v = AUDIO_STATES[st]
      || { label: 'audio: ' + st, dot: '#71717a', text: '#a1a1aa',
           title: 'The AudioContext reports state "' + st + '".' };
    const dot = document.getElementById('audio-state-dot');
    if (dot) dot.style.background = v.dot;
    const label = document.getElementById('audio-state-label');
    if (label) { label.textContent = v.label; label.style.color = v.text; }
    chip.title = v.title;
  }

  /* (2026.12.19-2) A NEW PLAY ATTEMPT CLEARS THE LAST FAILURE: each play
   * path touches this at the top of its try block. If THIS attempt
   * throws, audioBlocked re-raises the flag below - so one failed cue
   * reads red on the chip, and the next working one heals it. */
  function audioPlayTouch() {
    if (window.StudioAudio && StudioAudio.clearBlocked) StudioAudio.clearBlocked();
    paintAudioState();
  }

  /* (2026.12.19-2) HONEST BLOCKED FEEDBACK - the play paths route their
   * failures here instead of eating them: chip goes red, the console
   * gets the reason, and ONE concise report rides the studio's existing
   * global hook (window.errorCenter.report). Throttled to one report
   * per 30s so a failing cue loop cannot flood the drawer - the center
   * also collapses identical bursts, this keeps the door polite. */
  let audioBlockedLastReport = 0;
  function audioBlocked(where, err) {
    if (window.StudioAudio && StudioAudio.markBlocked) StudioAudio.markBlocked();
    paintAudioState();
    console.warn('[studio audio] play attempt failed (' + where + '):',
      (err && err.message) || err);
    if (Date.now() - audioBlockedLastReport < 30000) return;
    audioBlockedLastReport = Date.now();
    if (window.errorCenter && typeof window.errorCenter.report === 'function') {
      window.errorCenter.report({
        title: 'AUDIO BLOCKED',
        detail: 'A synthesized cue tried to play and the AudioContext threw ('
          + where + '): ' + ((err && err.message) || String(err))
          + '\nContext state at the time: '
          + (StudioAudio.ctx ? StudioAudio.ctx.state : 'none')
          + '. The stage-bar chip shows the live state - click it to attempt resume().',
        source: '52-vfx.js',
        tone: 'err',
      });
    }
  }

  /* (2026.12.19-2) NO AUDIOCONTEXT AT ALL: the chip says unavailable on
   * its own; this says it ONCE per session where reports live. */
  let audioMissingReported = false;
  function audioMissing(where) {
    paintAudioState();
    if (audioMissingReported) return;
    audioMissingReported = true;
    console.warn('[studio audio] no AudioContext in this browser - cue ("'
      + where + '") skipped');
    if (window.errorCenter && typeof window.errorCenter.report === 'function') {
      window.errorCenter.report({
        title: 'AUDIO UNAVAILABLE',
        detail: 'This browser exposes no AudioContext (window.AudioContext / '
          + 'webkitAudioContext), so synthesized cue blips cannot play. Events, '
          + 'particles and every export are unaffected - only the timing preview '
          + 'is silent. The stage-bar chip shows "audio: unavailable".',
        source: '52-vfx.js',
        tone: 'warn',
      });
    }
  }

  /* =====================================================================
   * THE FX ENGINE
   *
   * The DSL describes effects by intent - "a ring of dust, sandy, half a
   * second" - and the compiler only validates and stores it. This module
   * is where that intent becomes motion on the stage: one pooled particle
   * system (a single draw call), a recipe per fx kind, a shake for camera
   * events, a synthesized blip for sfx cues, and a log chip per event so
   * the operator can see WHAT fired and WHEN without reading the source.
   *
   * Nothing here ships to the engine - the exports carry the events and
   * fx definitions, and the game builds its own version from the same
   * recipe. The viewport is the reference render.
   * ===================================================================== */
  const VFX = (() => {
    const MAX = 900;              // pool cap; events beyond it drop particles
    let inited = false;
    let points = null, geo = null, mat = null, tex = null;
    let fxOn = true, sfxOn = true;
    let shakeAmt = 0, camBase = null;
    const parts = [];             // live particles
    const emitters = [];          // continuous emitters (trails, auras)
    const shots = [];             // projectiles in flight
    let actx = null;              // lazy AudioContext for cue blips
    let logHost = null;

    /* ---- the soft dot every particle is drawn with ------------------- */
    function dotTexture() {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0.0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c);
      t.needsUpdate = true;
      return t;
    }

    /* ---- one pooled THREE.Points with a tiny shader ------------------
     * Per-particle size and alpha are the whole point of the custom
     * material: a fade-out IS a death, and a grow IS a smoke puff. */
    function init() {
      if (inited || typeof THREE === 'undefined' || !scene) return;
      inited = true;
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
      geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(MAX * 4), 4));
      geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX), 1));
      tex = dotTexture();
      mat = new THREE.ShaderMaterial({
        // Point size is a perspective projection of a world-space size:
        // devicePx = worldSize * (canvasHeight/2) / (tan(fov/2) * depth).
        // Missing the tan factor made every particle ~5x too small on
        // screen - technically present, visually nothing.
        uniforms: {
          uTex: { value: tex },
          uScale: { value: _scaleUniform() },
          uTan: { value: _tanUniform() },
        },
        vertexShader: `
          attribute float aSize;
          attribute vec4 aColor;
          varying vec4 vColor;
          uniform float uScale;
          uniform float uTan;
          void main() {
            vColor = aColor;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            // FX_SCALE: glows read bigger than the geometry they come
            // from - a hit spark nobody can see is a hit spark that
            // never happened.
            gl_PointSize = max(1.0, aSize * 2.0 * uScale / (uTan * max(1.0, -mv.z)));
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform sampler2D uTex;
          varying vec4 vColor;
          void main() {
            float a = texture2D(uTex, gl_PointCoord).a;
            if (a < 0.02) discard;
            gl_FragColor = vec4(vColor.rgb, vColor.a * a);
          }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.renderOrder = 5;
      points.visible = false;
      scene.add(points);
      window.addEventListener('resize', () => {
        if (!mat) return;
        mat.uniforms.uScale.value = _scaleUniform();
        mat.uniforms.uTan.value = _tanUniform();
      });
    }

    function _scaleUniform() {
      // Device pixels, not CSS pixels: the renderer runs at a pixel ratio
      // and gl_PointSize speaks device pixels.
      const dev = (typeof renderer !== 'undefined' && renderer && renderer.domElement)
        ? renderer.domElement.height : window.innerHeight;
      return Math.max(1, dev) * 0.5;
    }

    function _tanUniform() {
      const fov = (typeof camera !== 'undefined' && camera && camera.fov) ? camera.fov : 40;
      return Math.tan((fov * Math.PI / 180) * 0.5) || 0.364;
    }

    /* ---- colours ------------------------------------------------------ */
    function hexToRgb(h) {
      if (Array.isArray(h)) return [h[0] / 255, h[1] / 255, h[2] / 255];
      const m = /^#?([0-9a-f]{6})$/i.exec(String(h || ''));
      if (!m) return [1, 1, 1];
      const n = parseInt(m[1], 16);
      return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    }

    /* ---- particle primitives ------------------------------------------ */
    function add(p) {
      if (parts.length >= MAX) return;      // a crowded stage drops, not dies
      parts.push(p);
    }

    function randCone(base, spreadDeg) {
      // A direction within `spreadDeg` of `base` - the cone a spark or a
      // muzzle flash throws its streaks into.
      const sp = Math.max(0, Math.min(90, spreadDeg || 0)) * Math.PI / 180;
      const z = 1 - Math.random() * (1 - Math.cos(sp));
      const t = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      const d = new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), z);
      const up = new THREE.Vector3(0, 1, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), base.clone().normalize());
      return d.applyQuaternion(q);
    }

    function randSphere() {
      return new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1)
        .normalize();
    }

    function baseParticle(def, pos, colorMix) {
      const c1 = hexToRgb(def.color), c2 = hexToRgb(def.color2 || def.color);
      const m = colorMix == null ? Math.random() : colorMix;
      return {
        x: pos.x, y: pos.y, z: pos.z,
        vx: 0, vy: 0, vz: 0,
        r: c1[0] + (c2[0] - c1[0]) * m,
        g: c1[1] + (c2[1] - c1[1]) * m,
        b: c1[2] + (c2[2] - c1[2]) * m,
        a: 1, aBase: 1, size: (def.size || 2) * (0.6 + Math.random() * 0.8),
        grow: 0, grav: 0, drag: 0,
        life: (def.life || 0.35) * (0.75 + Math.random() * 0.5),
        age: 0, orbit: null,
      };
    }

    /* ---- one recipe per fx kind ---------------------------------------
     * The compiler validated the numbers; these turn them into motion.
     * Sizes are in stage units (~voxels), speeds in units/second. */
    function spawnFx(def, pos, dirOverride) {
      // (2026.12.16-5) the vfx emitter on stage flares when an effect
      // fires - stage clicks, PLAY ALL and events all pass here.
      if (window.__fxPulse) { try { window.__fxPulse(def); } catch {} }
      if (!fxOn) return;
      init();
      if (!inited) return;
      // (2026.12.17-2) A GROUP def is its layers with their millisecond
      // offsets: one cue, layered choreography. The model track's events
      // fire bank group names exactly like plain fx names.
      if (def.kind === 'group' && Array.isArray(def.layers)) {
        def.layers.forEach(l => {
          const wait = Math.max(0, (+l.delay || 0)) * 1000;
          if (wait <= 8) spawnFx(l, pos, dirOverride);
          else setTimeout(() => spawnFx(l, pos, dirOverride), wait);
        });
        return;
      }
      const dirRaw = dirOverride || def.dir || [0, 1, 0];
      const dir = new THREE.Vector3(dirRaw[0] || 0, dirRaw[1] || 0, dirRaw[2] || 0);
      if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
      const n = Math.max(1, Math.min(64, Math.round(def.count || 1)));
      const speed = def.speed || 0;
      switch (def.kind) {
        case 'spark': {
          for (let i = 0; i < n; i++) {
            const p = baseParticle(def, pos);
            const v = randCone(dir, def.spread || 20).multiplyScalar(speed * (0.5 + Math.random() * 0.9));
            p.vx = v.x; p.vy = v.y; p.vz = v.z;
            p.grav = def.gravity || 0; p.drag = 2.2;
            add(p);
          }
          break;
        }
        case 'burst': {
          for (let i = 0; i < n; i++) {
            const p = baseParticle(def, pos);
            const v = randSphere().multiplyScalar(speed * (0.35 + Math.random() * 0.95));
            p.vx = v.x; p.vy = v.y; p.vz = v.z;
            p.grav = def.gravity || 0; p.drag = 1.6;
            add(p);
          }
          const core = baseParticle(def, pos, 0);
          core.size = (def.size || 2) * 3.2; core.life = 0.12; core.grow = 6;
          add(core);
          break;
        }
        case 'ring': {
          // The shockwave: streaks thrown outward on the ground plane,
          // which is where a slam's ring actually reads.
          for (let i = 0; i < n; i++) {
            const p = baseParticle(def, pos);
            const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
            p.vx = Math.cos(a) * speed; p.vz = Math.sin(a) * speed;
            p.vy = (def.up || 1.5) * Math.random();
            p.drag = 1.1; p.grow = -0.55;
            add(p);
          }
          break;
        }
        case 'flash': {
          const p = baseParticle(def, pos, 0);
          p.size = (def.size || 4) * 2.6; p.life = def.life || 0.14;
          p.grow = 5.5; p.a = 1;
          add(p);
          break;
        }
        case 'smoke': {
          for (let i = 0; i < n; i++) {
            const p = baseParticle(def, pos);
            p.vx = (Math.random() - 0.5) * (speed || 6);
            p.vz = (Math.random() - 0.5) * (speed || 6);
            p.vy = (def.up || 9) * (0.7 + Math.random() * 0.6);
            p.a = 0.38; p.aBase = 0.38; p.grow = 1.8; p.drag = 0.8;
            add(p);
          }
          break;
        }
        case 'trail': {
          // Slash arcs: an emitter that follows the bone for the effect's
          // life, dropping bright motes along the path it takes.
          emitters.push({
            def, getPos: null, fixed: pos.clone(),
            rate: Math.max(8, (def.count || 3) * 9),
            ttl: def.life || 0.25, elapsed: 0, spread: def.spread || 0,
          });
          break;
        }
        case 'muzzle': {
          for (let i = 0; i < n; i++) {
            const p = baseParticle(def, pos);
            const v = randCone(dir, def.spread || 12).multiplyScalar(speed * (0.6 + Math.random() * 0.8));
            p.vx = v.x; p.vy = v.y; p.vz = v.z;
            p.grav = def.gravity || 0; p.drag = 3.5;
            add(p);
          }
          const core = baseParticle(def, pos, 0);
          core.size = (def.size || 1.6) * 2.8; core.life = 0.09; core.grow = 4;
          add(core);
          break;
        }
        case 'beam': {
          // A line of static motes along the direction - reads as a bolt
          // without building a mesh the engine would have to throw away.
          const len = Math.max(8, (def.size || 1.2) * 10);
          const steps = Math.max(6, Math.min(28, Math.round(len / 1.5)));
          for (let i = 0; i <= steps; i++) {
            const f = i / steps;
            const p = baseParticle(def, {
              x: pos.x + dir.x * len * f,
              y: pos.y + dir.y * len * f,
              z: pos.z + dir.z * len * f,
            }, f);
            p.size = (def.size || 1.2) * (1.4 - f * 0.6);
            p.life = (def.life || 0.25) * (1 - f * 0.55);
            p.a = 0.9 - f * 0.35; p.aBase = p.a;
            add(p);
          }
          break;
        }
        case 'projectile': {
          shots.push({
            def,
            x: pos.x, y: pos.y, z: pos.z,
            vx: dir.x * speed, vy: dir.y * speed, vz: dir.z * speed,
            ttl: def.life || 0.9, age: 0,
          });
          break;
        }
        case 'aura': {
          // Orbiting motes: spawn on a ring around the point and pull
          // toward the centre each frame, so they circle rather than fly.
          const r = Math.max(3, (def.size || 1.6) * 2.2);
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const p = baseParticle(def, {
              x: pos.x + Math.cos(a) * r,
              y: pos.y + (Math.random() - 0.3) * r,
              z: pos.z + Math.sin(a) * r,
            });
            const tan = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a))
              .multiplyScalar(speed || 8);
            p.vx = tan.x; p.vz = tan.z;
            p.orbit = { cx: pos.x, cz: pos.z, k: 6 };
            p.a = 0.75; p.aBase = 0.75; p.drag = 0.4;
            add(p);
          }
          break;
        }
        case 'debris': {
          for (let i = 0; i < n; i++) {
            const p = baseParticle(def, pos);
            const v = randSphere().multiplyScalar(speed * (0.5 + Math.random() * 0.8));
            v.y = Math.abs(v.y) * 0.8 + speed * 0.25;
            p.vx = v.x; p.vy = v.y; p.vz = v.z;
            p.grav = def.gravity || 140; p.drag = 0.25; p.a = 0.95; p.aBase = 0.95;
            add(p);
          }
          break;
        }
        default: {
          // Unknown kind (older payload): fall back to a modest burst so
          // the event still shows up instead of silently doing nothing.
          for (let i = 0; i < Math.min(n, 10); i++) {
            const p = baseParticle(def, pos);
            const v = randSphere().multiplyScalar(speed * 0.6 || 30);
            p.vx = v.x; p.vy = v.y; p.vz = v.z;
            add(p);
          }
        }
      }
    }

    /* ---- simulation ---------------------------------------------------- */
    function updateParticles(dt) {
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.age += dt;
        if (p.age >= p.life) { parts.splice(i, 1); continue; }
        p.vy -= p.grav * dt;
        if (p.drag) { const d = Math.max(0, 1 - p.drag * dt); p.vx *= d; p.vy *= d; p.vz *= d; }
        if (p.orbit) {
          p.vx += (p.orbit.cx - p.x) * p.orbit.k * dt;
          p.vz += (p.orbit.cz - p.z) * p.orbit.k * dt;
        }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const f = p.age / p.life;
        p.a = Math.pow(1 - f, 1.4) * (p.aBase == null ? 1 : p.aBase);
      }
    }

    function updateEmitters(dt) {
      for (let i = emitters.length - 1; i >= 0; i--) {
        const e = emitters[i];
        e.elapsed += dt;
        if (e.elapsed >= e.ttl) { emitters.splice(i, 1); continue; }
        e.acc = (e.acc || 0) + dt * e.rate;
        while (e.acc >= 1) {
          e.acc -= 1;
          const pos = e.getPos ? e.getPos() : e.fixed;
          if (!pos) break;
          const p = baseParticle(e.def, pos);
          p.vx = (Math.random() - 0.5) * 4;
          p.vy = (Math.random() - 0.5) * 4;
          p.vz = (Math.random() - 0.5) * 4;
          p.a = 0.85; p.aBase = 0.85; p.drag = 0.5;
          add(p);
        }
      }
    }

    function updateShots(dt) {
      for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i];
        s.age += dt;
        if (s.age >= s.ttl) { shots.splice(i, 1); continue; }
        s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
        // The bolt itself: a bright core that lives exactly one frame and
        // is re-added each tick, plus a fading wake behind it.
        const core = baseParticle(s.def, { x: s.x, y: s.y, z: s.z }, 0);
        core.size = (s.def.size || 2.2) * 1.6; core.life = 0.06; core.age = 0; core.a = 1;
        add(core);
        const wake = baseParticle(s.def, { x: s.x, y: s.y, z: s.z }, 0.8);
        wake.size *= 0.7; wake.life = 0.22; wake.a = 0.6; wake.aBase = 0.6;
        add(wake);
      }
    }

    function writeBuffers() {
      if (!inited) return;
      const pos = geo.attributes.position.array;
      const col = geo.attributes.aColor.array;
      const siz = geo.attributes.aSize.array;
      const n = Math.min(parts.length, MAX);
      for (let i = 0; i < n; i++) {
        const p = parts[i];
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
        col[i * 4] = p.r; col[i * 4 + 1] = p.g; col[i * 4 + 2] = p.b; col[i * 4 + 3] = p.a;
        siz[i] = p.size * (1 + p.grow * (p.age / Math.max(0.0001, p.life)));
      }
      geo.setDrawRange(0, n);
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aColor.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      points.visible = n > 0 && fxOn;
    }

    /* ---- camera shake ---------------------------------------------------
     * Applied by offsetting the camera after the orbit has had its say,
     * then restored right after the render so nothing accumulates. */
    function shake(strength) {
      if (!fxOn) return;
      shakeAmt = Math.min(1.4, shakeAmt + Math.max(0.05, Math.min(1, strength || 0.35)));
    }

    /* ---- synthesized cue blips ------------------------------------------
     * No audio files, no licensing, no loading: an oscillator per event
     * type so TIMING is audible. The real sound is wired in the engine
     * from the cue sheet; this just makes the moment checkable by ear. */
    const BLIP = {
      hit: [196, 'square', 0.11, 0.10], sfx: [740, 'sine', 0.06, 0.055],
      camera: [98, 'sawtooth', 0.12, 0.07], telegraph: [392, 'triangle', 0.10, 0.06],
      projectile: [932, 'sine', 0.14, 0.05], footstep: [147, 'triangle', 0.05, 0.05],
      window: [523, 'sine', 0.08, 0.05], fx: [622, 'triangle', 0.07, 0.045],
      message: [330, 'sine', 0.05, 0.04],
    };
    function blip(type) {
      if (!sfxOn) return;
      try {
        actx = window.StudioAudio ? StudioAudio.ensure() : actx;
        if (!actx) { audioMissing('blip ' + type); return; }
        if (actx.state === 'suspended') actx.resume();
        audioPlayTouch();   // (2026.12.19-2) fresh attempt clears the last failure; the chip reports the real state
        const cfg = BLIP[type] || [500, 'sine', 0.06, 0.045];
        const o = actx.createOscillator(), g = actx.createGain();
        const t0 = actx.currentTime;
        o.type = cfg[1];
        o.frequency.setValueAtTime(cfg[0], t0);
        if (type === 'projectile') {
          o.frequency.exponentialRampToValueAtTime(Math.max(60, cfg[0] * 0.45), t0 + cfg[2]);
        }
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(cfg[3], t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + cfg[2]);
        o.connect(g); g.connect(StudioAudio.dest() || actx.destination);
        o.start(t0); o.stop(t0 + cfg[2] + 0.03);
      } catch (err) { audioBlocked('blip ' + type, err); }   // (2026.12.19-2) honest: red chip + one report, no more silent catch
    }

    /* ---- named SFX synthesis --------------------------------------------
     * A cue named sfx_swing_heavy should not sound like sfx_footstep. The
     * name is a recipe hint: keywords pick a voice (thump, noise sweep,
     * rising charge, death fall), so a clip's sound reads like its motion
     * with zero audio assets. Still a timing preview - the engine wires the
     * real bank from the cue sheet - but now it is a preview with character. */
    function noiseBuffer() {
      const len = Math.floor(actx.sampleRate * 0.5);
      const buf = actx.createBuffer(1, len, actx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    }
    function playNoise(dur, freq, q, gain, sweepTo) {
      const src = actx.createBufferSource();
      src.buffer = noiseBuffer();
      const f = actx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(freq, actx.currentTime);
      if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, actx.currentTime + dur);
      f.Q.value = q || 1;
      const g = actx.createGain();
      g.gain.setValueAtTime(gain, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
      src.connect(f); f.connect(g); g.connect(StudioAudio.dest() || actx.destination);
      src.start(); src.stop(actx.currentTime + dur + 0.05);
    }
    function playTone(type, f0, f1, dur, gain) {
      const o = actx.createOscillator(), g = actx.createGain();
      const t0 = actx.currentTime;
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(StudioAudio.dest() || actx.destination);
      o.start(t0); o.stop(t0 + dur + 0.03);
    }
    const SFX_VOICES = [
      [/slam|boom|impact|thud|quake/, () => {
        playTone('sine', 130, 38, 0.30, 0.22); playNoise(0.18, 90, 0.8, 0.16);
      }],
      [/swing|whoosh|swoosh|whip/, () => {
        playNoise(0.22, 500, 1.6, 0.13, 2600);
      }],
      [/hit|strike|punch|clash|block/, () => {
        playTone('square', 210, 90, 0.09, 0.15); playNoise(0.10, 2200, 2, 0.10);
      }],
      [/step|foot|walk|scuff/, () => {
        playTone('sine', 120, 60, 0.06, 0.09);
      }],
      [/shoot|fire|gun|shot|cannon|blast/, () => {
        playNoise(0.14, 1400, 0.7, 0.17, 300); playTone('square', 660, 140, 0.10, 0.07);
      }],
      [/charge|wind|power|rev/, () => {
        playTone('triangle', 160, 640, 0.34, 0.10);
      }],
      [/death|die|break|shatter|destroy/, () => {
        playTone('sawtooth', 420, 60, 0.42, 0.12); playNoise(0.30, 500, 1, 0.08, 120);
      }],
      [/spawn|emerge|rise|summon/, () => {
        playTone('sine', 90, 380, 0.30, 0.10);
      }],
      [/land|jump|dash|dodge/, () => {
        playTone('sine', 150, 70, 0.10, 0.12);
      }],
      [/beep|click|ui|tick/, () => {
        playTone('square', 880, 880, 0.05, 0.06);
      }],
    ];
    function playCue(type, name, speed) {
      if (!sfxOn) return;
      try {
        actx = window.StudioAudio ? StudioAudio.ensure() : actx;
        if (!actx) { audioMissing('cue ' + name); return; }
        if (actx.state === 'suspended') actx.resume();
        audioPlayTouch();   // (2026.12.19-2) fresh attempt clears the last failure; the chip reports the real state
        const nm = String(name || '').toLowerCase();
        // A CUSTOM cue (authored with the sfx statement) beats the
        // pattern bank: it is the asset's own sound, with its own numbers.
        const defs = (typeof state !== 'undefined' && state.mesh && state.mesh.sfx)
                     || (typeof window !== 'undefined' && window.__worldSfxDefs) || {};
        if (defs && defs[name]) { playSfxDef(defs[name], speed); return; }
        const hit = SFX_VOICES.find(([re]) => re.test(nm));
        if (hit) {
          hit[1]();
        } else {
          blip(type);
        }
      } catch (err) { audioBlocked('cue ' + name, err); }   // (2026.12.19-2) honest: red chip + one report, no more silent catch
    }

    /* ---- CUSTOM SFX: the sfx statement, synthesised ----------------------
     * A cue authored in a model document (sfx slam boom dur=0.5 noise=0.6)
     * arrives here as its resolved def. WebAudio builds exactly that:
     * an oscillator sweeping freq -> freq2 over dur with an attack/decay
     * envelope, a tuned harmonic if tune=, and a noise layer if noise=.
     * No audio files, no loading, no licensing - numbers to sound. */
    function playSfxDef(def, speed) {
      if (!sfxOn || !def) return;
      // (2026.12.17-2) A GROUP cue is its layers with their millisecond
      // offsets - fire one cue and the choreography plays itself.
      if (def.kind === 'group' && Array.isArray(def.layers)) {
        def.layers.forEach(l => {
          const wait = Math.max(0, (+l.delay || 0)) * 1000 / Math.max(0.25, +speed || 1);
          if (wait <= 8) playSfxDef(l, speed);
          else setTimeout(() => playSfxDef(l, speed), wait);
        });
        return;
      }
      // (2026.12.16-5) the sfx totem on stage jumps when a cue plays -
      // the bank's own display reacts to its own sound.
      if (window.__bankPulse) { try { window.__bankPulse(def); } catch {} }
      try {
        actx = window.StudioAudio ? StudioAudio.ensure() : actx;
        if (!actx) { audioMissing('sfx def'); return; }
        audioPlayTouch();   // (2026.12.19-2) fresh attempt clears the last failure; the chip reports the real state
        const sp = Math.max(0.25, Math.min(4, +speed || 1));
        const d = def || {};
        const dur = Math.max(0.01, Math.min(4, (+d.dur || 0.2) / sp));
        const wave = ['sine', 'square', 'sawtooth', 'triangle'].includes(d.wave) ? d.wave : 'sine';
        const f0 = Math.max(20, Math.min(12000, +d.freq || 440));
        const f1 = Math.max(20, Math.min(12000, +d.freq2 || f0));
        const gain = Math.max(0, Math.min(1, +d.gain != null ? +d.gain : 0.5)) * 0.5;
        const atk = Math.max(0.001, Math.min(1, +d.attack || 0.004));
        const dec = Math.max(0.01, Math.min(2, +d.decay || dur * 0.8));
        const t0 = actx.currentTime;
        const env = actx.createGain();
        env.connect(StudioAudio.dest() || actx.destination);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), t0 + atk);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(dur, dec));
        if (d.wave !== 'noise') {
          const o = actx.createOscillator();
          o.type = wave;
          o.frequency.setValueAtTime(f0, t0);
          if (f1 !== f0) {
            if (d.sweep === 'lin') o.frequency.linearRampToValueAtTime(f1, t0 + dur);
            else o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
          }
          o.connect(env);
          o.start(t0); o.stop(t0 + Math.max(dur, dec) + 0.05);
          // tune=2 adds the octave (or any multiple): the shimmer in a
          // chime, the body in a roar.
          const tune = +d.tune || 0;
          if (tune > 0 && tune !== 1) {
            const o2 = actx.createOscillator();
            o2.type = wave;
            const g2 = actx.createGain();
            g2.gain.value = 0.4;
            o2.frequency.setValueAtTime(Math.min(12000, f0 * tune), t0);
            if (f1 !== f0) {
              if (d.sweep === 'lin') o2.frequency.linearRampToValueAtTime(Math.min(12000, f1 * tune), t0 + dur);
              else o2.frequency.exponentialRampToValueAtTime(Math.min(12000, f1 * tune), t0 + dur);
            }
            o2.connect(g2); g2.connect(env);
            o2.start(t0); o2.stop(t0 + Math.max(dur, dec) + 0.05);
          }
        }
        const noise = Math.max(0, Math.min(1, +d.noise || 0));
        if (noise > 0.01) {
          const len = Math.max(64, Math.floor(actx.sampleRate * Math.max(dur, dec)));
          const buf = actx.createBuffer(1, len, actx.sampleRate);
          const ch = buf.getChannelData(0);
          for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
          const src = actx.createBufferSource();
          src.buffer = buf;
          const f = actx.createBiquadFilter();
          f.type = 'bandpass';
          f.frequency.setValueAtTime(f0, t0);
          if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
          f.Q.value = 1.1;
          const ng = actx.createGain();
          ng.gain.value = noise * gain;
          src.connect(f); f.connect(ng); ng.connect(StudioAudio.dest() || actx.destination);
          src.start(t0); src.stop(t0 + Math.max(dur, dec) + 0.05);
        }
      } catch (err) { audioBlocked('sfx def', err); }   // (2026.12.19-2) honest: red chip + one report, no more silent catch
    }

    /** Play a named cue, custom first. Public: world events and any door
     *  can fire a sound without going through the clip machinery. */
    function playSfx(name, opts) {
      opts = opts || {};
      // (2026.12.20-7) THE SFX TOGGLE GATES EVERY PATH - the v2 branch used
      // to bypass sfxOn entirely, so a muted studio still played v2 cues.
      if (!sfxOn) return false;
      const defs = opts.defs
        || (typeof state !== 'undefined' && state.mesh && state.mesh.sfx) || {};
      const def = defs && defs[name];
      if (def) { playSfxDef(def, opts.speed); return true; }
      // (2026.12.19-6) A v2 soundbank cue by name - the spec rides the
      // payload as sfx2 and FX2Cue synthesises it (osc/env/filter/lfo).
      const s2 = (typeof state !== 'undefined' && state.mesh && state.mesh.sfx2) || null;
      if (s2 && s2[name] && window.FX2Cue) {
        try { FX2Cue.playCue(s2[name], { speed: opts.speed }); return true; } catch {}
      }
      playCue('sfx', name, opts.speed);
      return false;
    }

    /* ---- the event log ---------------------------------------------------
     * A chip per fired event, top centre of the viewport. The operator
     * should never have to wonder whether the hit frame actually fired. */
    const TYPE_COLOR = {
      hit: '#f87171', window: '#34d399', telegraph: '#fbbf24', fx: '#a78bfa',
      sfx: '#38bdf8', camera: '#60a5fa', footstep: '#a1a1aa',
      projectile: '#fb923c', message: '#a1a1aa',
    };
    function ensureLog() {
      if (logHost && document.body.contains(logHost)) return logHost;
      const vp = document.getElementById('three-viewport');
      if (!vp) return null;
      logHost = document.createElement('div');
      logHost.id = 'vfx-event-log';
      logHost.style.cssText = 'position:absolute;top:14px;left:50%;transform:translateX(-50%);'
        + 'display:flex;flex-direction:column;align-items:center;gap:4px;z-index:30;'
        + 'pointer-events:none;';
      vp.appendChild(logHost);
      return logHost;
    }
    function logEvent(ev) {
      const host = ensureLog();
      if (!host) return;
      const chip = document.createElement('div');
      const c = TYPE_COLOR[ev.type] || '#a1a1aa';
      chip.style.cssText = `display:flex;align-items:center;gap:6px;padding:3px 10px;`
        + `border-radius:9999px;background:rgba(8,9,12,0.82);border:1px solid ${c}55;`
        + `font-family:ui-monospace,monospace;font-size:10px;color:${c};`
        + `opacity:0;transition:opacity .12s;`;
      chip.innerHTML = `<span style="width:6px;height:6px;border-radius:9999px;background:${c}"></span>`
        + `<span>${ev.t != null ? 't=' + Number(ev.t).toFixed(2) + ' ' : ''}${String(ev.type).toUpperCase()}</span>`
        + `<span style="color:#d4d4d8">"${String(ev.name || '').replace(/</g, '&lt;')}"</span>`;
      host.appendChild(chip);
      while (host.children.length > 6) host.removeChild(host.firstChild);
      requestAnimationFrame(() => { chip.style.opacity = '1'; });
      setTimeout(() => {
        chip.style.opacity = '0';
        setTimeout(() => { if (chip.parentNode) chip.parentNode.removeChild(chip); }, 250);
      }, 2200);
    }

    /* ---- what a fired event does ---------------------------------------- */
    const followBeams = [];       // beams that ride their bone while alive
    function fireEvent(ev, ctx) {
      ctx = ctx || {};
      logEvent(ev);
      const params = ev.params || {};
      const fxDefs = (typeof state !== 'undefined' && state.mesh && state.mesh.fx) || {};
      // (2026.12.19-6) THE V2 DOOR. A model's events may fire an effect
      // that lives in a v2 bank (fx=maul_ground_impact): the spec rides
      // the mesh payload as fx2 and renders through FX2 - the REAL
      // recipe, not a v1 fallback. v2 wins first, v1 defs after.
      const fx2Defs = (typeof state !== 'undefined' && state.mesh && state.mesh.fx2) || null;
      const fx2Name = params.fx || (ev.type === 'fx' ? ev.name : '');
      const fx2Spec = (fx2Defs && fx2Name && fx2Defs[fx2Name]) || null;
      if (fx2Spec && window.FX2) {
        try {
          FX2.play(fx2Spec, (ctx.bonePos && ctx.bonePos.clone)
            ? ctx.bonePos.clone()
            : new THREE.Vector3(0, (ctx.radius || 20) * 0.35, 0),
            { dir: params.dir });
        } catch {}
      }
      // (2026.12.18-2) `event fx "pop"` (no params.fx) resolves by its own
      // name too - the manifest's rule; the old lookup only ever read
      // params.fx, so a bare fx event spawned nothing.
      const def = params.fx ? fxDefs[params.fx]
        : (ev.type === 'fx' && fxDefs[ev.name] ? fxDefs[ev.name] : null);
      const pos = (ctx.bonePos && ctx.bonePos.clone ? ctx.bonePos.clone()
        : new THREE.Vector3(0, (ctx.radius || 20) * 0.35, 0));
      // A live position callback means the effect can FOLLOW: trails and
      // beams redrawn from the bone each frame read as attached to the
      // limb instead of left behind wherever it fired.
      const getPos = ctx.getPos || null;
      // (2026.12.18-2) ANY EVENT CAN CARRY fx=. The spawn used to live
      // inside case 'fx' alone, so `event hit "impact" t=0.3 fx=pop` - a
      // shape the compiler itself teaches - crossed silently with zero
      // particles (the switch's default just broke). The def was already
      // resolved above; now whatever the event type, a resolved fx def
      // spawns (the audiovisual manifest has always counted it as one).
      const fxName = params.fx || (ev.type === 'fx' ? ev.name : '');
      const useDef = def || (fxName ? fxDefs[fxName] : null);
      if (useDef && ev.type !== 'fx' && ev.type !== 'projectile') {
        try {
          if (useDef.kind === 'trail' && getPos) {
            emitters.push({ def: useDef, getPos, fixed: pos.clone(),
              rate: Math.max(8, (useDef.count || 3) * 9),
              ttl: useDef.life || 0.25, elapsed: 0, spread: useDef.spread || 0 });
          } else if (useDef.kind === 'beam' && getPos) {
            followBeams.push({ def: useDef, getPos, dir: params.dir || useDef.dir || [0, 0, -1],
                               ttl: useDef.life || 0.25, elapsed: 0 });
          } else {
            spawnFx(useDef, pos, params.dir);
          }
        } catch {}
      }
      switch (ev.type) {
        case 'fx':
          if (def) {
            if (def.kind === 'trail' && getPos) {
              emitters.push({
                def, getPos, fixed: pos.clone(),
                rate: Math.max(8, (def.count || 3) * 9),
                ttl: def.life || 0.25, elapsed: 0, spread: def.spread || 0,
              });
            } else if (def.kind === 'beam' && getPos) {
              followBeams.push({ def, getPos, dir: params.dir || def.dir || [0, 0, -1],
                                 ttl: def.life || 0.25, elapsed: 0 });
            } else {
              spawnFx(def, pos, params.dir);
            }
          }
          break;
        case 'projectile': {
          const pdef = def || { kind: 'projectile', color: '#fca5a5', color2: '#fef08a',
                                size: 2.2, count: 1, life: 0.9, speed: 90 };
          spawnFx(Object.assign({}, pdef, {
            speed: params.speed != null ? params.speed : (pdef.speed || 90),
            life: params.life != null ? params.life : (pdef.life || 0.9),
          }), pos, params.dir);
          break;
        }
        case 'camera':
          shake(params.strength != null ? params.strength : 0.35);
          break;
        default:
          break;
      }
      // The sound: a named cue gets the voice its name asks for, everything
      // else keeps the per-type blip.
      if (ev.type === 'sfx' || (ev.type !== 'message' && params.sfx)) {
        playCue(ev.type, params.sfx || ev.name, ctx.speed);
      } else if (ev.type !== 'message' || def) {
        blip(ev.type);
      }
    }

    /* A following beam is redrawn from its bone every frame: motes along
     * the direction, fading with its remaining life. */
    function updateFollowBeams(dt) {
      for (let i = followBeams.length - 1; i >= 0; i--) {
        const b = followBeams[i];
        b.elapsed += dt;
        if (b.elapsed >= b.ttl) { followBeams.splice(i, 1); continue; }
        const pos = b.getPos ? b.getPos() : null;
        if (!pos) continue;
        const dir = new THREE.Vector3(b.dir[0] || 0, b.dir[1] || 0, b.dir[2] || 0);
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
        dir.normalize();
        const len = Math.max(8, (b.def.size || 1.2) * 10);
        const steps = 8;
        const fade = 1 - b.elapsed / b.ttl;
        for (let s = 0; s <= steps; s++) {
          const f = s / steps;
          const p = baseParticle(b.def, {
            x: pos.x + dir.x * len * f,
            y: pos.y + dir.y * len * f,
            z: pos.z + dir.z * len * f,
          }, f);
          p.size = (b.def.size || 1.2) * (1.4 - f * 0.6) * fade;
          p.life = 0.06; p.a = 0.9 * fade; p.aBase = p.a;
          add(p);
        }
      }
    }

    /* ---- frame lifecycle ------------------------------------------------ */
    function tick(dt) {
      if (!inited) return;
      updateParticles(dt);
      updateEmitters(dt);
      updateShots(dt);
      updateFollowBeams(dt);
      writeBuffers();
      if (shakeAmt > 0 && typeof camera !== 'undefined' && camera) {
        camBase = camera.position.clone();
        const s = shakeAmt * shakeAmt * 0.9;
        camera.position.x += (Math.random() * 2 - 1) * s;
        camera.position.y += (Math.random() * 2 - 1) * s * 0.6;
        camera.position.z += (Math.random() * 2 - 1) * s;
        shakeAmt = Math.max(0, shakeAmt - dt * 2.4);
      }
    }

    function endFrame() {
      if (camBase && typeof camera !== 'undefined' && camera) {
        camera.position.copy(camBase);
        camBase = null;
      }
    }

    function clear() {
      parts.length = 0; emitters.length = 0; shots.length = 0;
      followBeams.length = 0;
      shakeAmt = 0;
      if (inited) { geo.setDrawRange(0, 0); points.visible = false; }
      if (logHost) logHost.innerHTML = '';
    }

    function setFx(on) {
      fxOn = !!on; if (!on) clear(); if (points) points.visible = false;
      // (2026.12.19-6) ONE TOGGLE, BOTH ENGINES: the stage FX button gates
      // the v1 recipes AND the v2 spec renderer behind the same click.
      if (window.FX2) { try { FX2.setFx(!!on); } catch {} }
    }
    function setSfx(on) { sfxOn = !!on; }
    // (2026.12.20-7) THE GLOBAL MUTE - one switch for every producer:
    // v1 synth voices, v2 cue buses, blips. Volume 0 at the single
    // master gain node; the per-engine toggles keep their own meaning.
    function setMuted(on) {
      if (window.StudioAudio) StudioAudio.setMuted(!!on);
    }

    return {
      tick, endFrame, clear, fireEvent, spawnFx, shake, blip,
      playSfx, playSfxDef,
      setFx, setSfx, setMuted,
      get fxOn() { return fxOn; },
      get sfxOn() { return sfxOn; },
      get muted() { return !!(window.StudioAudio && StudioAudio.muted); },
      get liveParticles() { return parts.length; },
      /* (2026.12.6-1) For the render loop's idle throttle: TRUE when this
       * engine still has anything moving - particles, emitters, projectiles
       * or a shake in progress. A false here lets the loop stop redrawing
       * a still stage. */
      get active() { return !!(parts.length || emitters.length
        || shots.length || shakeAmt > 0 || followBeams.length); },
    };
  })();
  window.VFX = VFX;

  /* The dock toggles: FX on/off and cue blips on/off. Persisted through
   * the same settings channel as every other viewport toggle. */
  (function wireVfxToggles() {
    const fxBtn = document.getElementById('vfx-fx-btn');
    const sfxBtn = document.getElementById('vfx-sfx-btn');
    const muteBtn = document.getElementById('vfx-mute-btn');
    if (fxBtn) fxBtn.addEventListener('click', () => {
      VFX.setFx(!VFX.fxOn);
      markToggle('vfx-fx-btn', VFX.fxOn);
      syncSettings({ vfxOn: VFX.fxOn });
      toast(VFX.fxOn ? 'FX ON' : 'FX OFF',
            VFX.fxOn ? 'Particles, shake and event markers play' : 'Events still fire - only the visuals pause', 'ok');
    });
    if (sfxBtn) sfxBtn.addEventListener('click', () => {
      VFX.setSfx(!VFX.sfxOn);
      markToggle('vfx-sfx-btn', VFX.sfxOn);
      syncSettings({ vfxSfxOn: VFX.sfxOn });
      toast(VFX.sfxOn ? 'CUE BLIPS ON' : 'CUE BLIPS OFF',
            VFX.sfxOn ? 'Synthesized timing cues for every event' : 'Silent - events stay visible', 'ok');
    });
    // (2026.12.20-7) THE MUTE BUTTON: the one switch the operator asked
    // for. Mute beats the other two: master gain 0 silences v1 voices,
    // v2 cue buses and blips at once, and it SURVIVES reloads through the
    // settings channel like every other toggle.
    if (muteBtn) muteBtn.addEventListener('click', () => {
      const on = !VFX.muted;
      VFX.setMuted(on);
      markToggle('vfx-mute-btn', !on);          // lit when sound is ON
      syncSettings({ audioMuted: on });
      const icon = muteBtn.querySelector('.material-symbols-outlined');
      if (icon) icon.textContent = on ? 'volume_off' : 'volume_up';
      toast(on ? 'AUDIO MUTED' : 'AUDIO ON',
            on ? 'Master volume zero - every synthesized sound in the studio is silent'
               : 'Master volume restored', 'ok');
    });
  })();

  /* (2026.12.19-2) THE AUDIO CHIP'S OWN DOOR: clicking it attempts the
   * resume and reports the result - an honest chip must also be an
   * actionable one. The first paint runs right here, so the chip never
   * sits on its static placeholder. */
  (function wireAudioChip() {
    const chip = document.getElementById('audio-state-chip');
    if (!chip) return;
    chip.addEventListener('click', () => {
      if (!window.StudioAudio) return;
      if (StudioAudio.state() === 'no-support') {
        toast('AUDIO UNAVAILABLE',
          'This browser exposes no AudioContext - synthesized cue blips cannot play here.', 'warn');
        paintAudioState();
        return;
      }
      StudioAudio.tryResume().then(after => {
        paintAudioState();
        if (after === 'running') {
          toast('AUDIO RUNNING',
            'The shared AudioContext resumed - cue blips will be heard from the next event.', 'ok');
        } else {
          toast('AUDIO STILL ' + String(after).toUpperCase(),
            'The AudioContext refused the resume. Browsers unlock audio on a gesture inside the page - click the stage once, then try again.', 'warn');
        }
      });
    });
    paintAudioState();
  })();

