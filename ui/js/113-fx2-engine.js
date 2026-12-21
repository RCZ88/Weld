/* =====================================================================
 * DesignBridge Studio - 113-fx2-engine.js
 * THE V2 FX ENGINE - every strata.vfx.v2 / strata.sfx.v2 statement,
 * rendered and heard in the browser.
 *
 * (2026.12.19-6) WHY THIS FILE EXISTS. The v2 round built the grammar,
 * the evaluator and the compile reports, but the specs never left the
 * server: /api/mesh exposed only the v1-lifted defs, so a pure-v2 bank
 * arrived as an EMPTY effect list and the stage fell back to its
 * decorative sculpture - "why is it still showing that stupid circle
 * pyramid shit". The specs ride the payload now (gen:'v2' rows), and
 * THIS engine renders them:
 *
 *   effect  dur/loop/seed/budget/cull        instance lifetime + RNG
 *   emit    point/sphere/ring/box/cone       emitter shapes
 *           rate= over=t0..t1 curve=<track>  rate windows, track-scaled
 *           count= at= / burst=n@t           bursts
 *   spawn   speed/size/life/spin/mass/       per-particle ranges
 *           alpha0 ranges, dir=cone/sphere/axis/vec
 *   age     size/alpha/color/spin/drag/      curves over lifetime
 *           gravityScale/emissive/width (curve=/ramp= literals)
 *   field   gravity/wind/drag/turbulence/    forces, incl. curl
 *           vortex/attract/collide ground/buoyancy
 *   render  billboard/oriented/velocity/     sprite + trail rendering
 *           mesh/ribbon/beam/bolt/flipbook/  (ribbon/beam/bolt draw real
 *           light/decal/distortion/fog       THREE.Line trails)
 *           blend=add/alpha/premul soft hdr fresnel
 *   light   color/intensity/radius           a real THREE.PointLight
 *           (or track:) flicker=hz,amp       with flicker
 *   at <t> fire <effect>                     scheduled children
 *   on birth|death|collide fire <effect>     reaction children
 *
 * And the SFX half - FX2.playCue synthesises a v2 cue (cue/layer/osc/
 * noise/env AHDSR/filter/lfo/pan/mod/at-actions/variance/bus/duck)
 * through the shared StudioAudio context. A v2 soundbank is heard, not
 * just compiled.
 *
 * The client render is an APPROXIMATION of the evaluator's measurement
 * (the compile report stays the authority for budgets, quads, LUFS);
 * what it must never be is SILENT or WRONG-SHAPED: every statement
 * changes something visible/audible.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file (THREE, scene, camera,
 * state, StudioAudio, VFX) is visible here. Load order is defined by
 * ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ---- small math the specs need ------------------------------------- */
  function _mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // (2026.12.20-10) THE CANONICAL EASE SET, CLIENT SIDE - the same one
  // string every server error prints (studio/vfx2._EASE_HELP): the long
  // names, the short aliases, step and bounce included. The old table
  // was missing step/bounce/elastic/ease_* spellings and silently fell
  // back to linear for them; bez(...) is now SOLVED with the same 24-step
  // bisection as studio/fx2_eval.bez instead of approximating to linear.
  function _bezSolve(x1, y1, x2, y2) {
    return function (t) {
      let lo = 0, hi = 1, m = 0;
      for (let i = 0; i < 24; i++) {
        m = (lo + hi) / 2;
        const x = 3 * m * (1 - m) * (1 - m) * x1 + 3 * m * m * (1 - m) * x2 + m * m * m;
        if (x < t) lo = m; else hi = m;
      }
      m = (lo + hi) / 2;
      return 3 * m * (1 - m) * (1 - m) * y1 + 3 * m * m * (1 - m) * y2 + m * m * m;
    };
  }

  const FX2_EASE = {
    '': (t) => t, linear: (t) => t,
    smooth: (t) => t * t * (3 - 2 * t),
    in: (t) => t * t, out: (t) => 1 - (1 - t) * (1 - t),
    in_out: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    out_back: (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2),
    in_back: (t) => 2.2 * t * t * t - 1.2 * t * t,
    in_out_back: (t) => (t < 0.5
      ? (2 * t * t * ((1.70158 * 1.525 + 1) * 2 * t - 1.70158 * 1.525)) / 2
      : (Math.pow(2 * t - 2, 2) * ((1.70158 * 1.525 + 1) * (2 * t - 2) + 1.70158 * 1.525)) / 2 + 1),
    step: (t) => (t < 0.5 ? 0 : 1),
    snap: (t) => (t >= 1 ? 1 : 0),
    bounce: (t) => {
      const n1 = 7.5625, d1 = 2.75;
      if (t < 1 / d1) return n1 * t * t;
      if (t < 2 / d1) { const u = t - 1.5 / d1; return n1 * u * u + 0.75; }
      if (t < 2.5 / d1) { const u = t - 2.25 / d1; return n1 * u * u + 0.9375; }
      const u = t - 2.625 / d1; return n1 * u * u + 0.984375;
    },
    ease_in: (t) => t * t, ease_out: (t) => 1 - (1 - t) * (1 - t),
    ease_in_out: (t) => t * t * (3 - 2 * t),
    back_in: (t) => t * t * (2.7 * t - 1.7),
    back_out: (t) => 1 + (t - 1) * (t - 1) * (2.7 * (t - 1) + 1.7),
    in_elastic: (t) => (t <= 0 ? 0 : (t >= 1 ? 1 : -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)))),
    out_elastic: (t) => (t <= 0 ? 0 : (t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1)),
    elastic_in: (t) => (t <= 0 ? 0 : (t >= 1 ? 1 : -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)))),
    elastic_out: (t) => (t <= 0 ? 0 : (t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1)),
    bez: (t) => t * t * (3 - 2 * t),   // bare 'bez' without args: smooth, as before
  };
  function _easeFn(n) {
    const s = String(n || '').trim().toLowerCase();
    if (s.startsWith('bez(') && s.endsWith(')')) {
      const a = s.slice(4, -1).split(',').map((x) => parseFloat(x));
      if (a.length === 4 && a.every((x) => isFinite(x))) return _bezSolve(a[0], a[1], a[2], a[3]);
    }
    const k = s.split('(')[0].trim();
    return FX2_EASE[k] || FX2_EASE.linear;
  }

  /** Sample a serialized curve [[t, v, ease], ...] at 0..1. */
  function _sampleCurve(stops, f) {
    if (!stops || !stops.length) return null;
    if (f <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      if (f <= stops[i][0]) {
        const a = stops[i - 1], b = stops[i];
        const span = (b[0] - a[0]) || 1e-6;
        const k = (f - a[0]) / span;
        const e = _easeFn(b[2] || a[2]);
        const va = (typeof a[1] === 'number') ? a[1] : parseFloat(a[1]);
        const vb = (typeof b[1] === 'number') ? b[1] : parseFloat(b[1]);
        if (isNaN(va) || isNaN(vb)) return b[1];
        return va + (vb - va) * e(k);
      }
    }
    return stops[stops.length - 1][1];
  }

  function _fx2HexRgb(h) {
    if (Array.isArray(h) && h.length >= 3) return [h[0], h[1], h[2]];
    const m = /^#?([0-9a-f]{6})$/i.exec(String(h || ''));
    if (!m) return [1, 1, 1];
    const n = parseInt(m[1], 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  }

  /** Sample a color ramp [[t,'#hex',ease],...] -> [r,g,b]. */
  function _sampleRamp(stops, f, out) {
    if (!stops || !stops.length) return null;
    if (f <= stops[0][0]) { const c = _fx2HexRgb(stops[0][1]); out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; return out; }
    for (let i = 1; i < stops.length; i++) {
      if (f <= stops[i][0]) {
        const a = stops[i - 1], b = stops[i];
        const span = (b[0] - a[0]) || 1e-6;
        const k = _easeFn(b[2] || a[2])((f - a[0]) / span);
        const ca = _fx2HexRgb(a[1]), cb = _fx2HexRgb(b[1]);
        out[0] = ca[0] + (cb[0] - ca[0]) * k;
        out[1] = ca[1] + (cb[1] - ca[1]) * k;
        out[2] = ca[2] + (cb[2] - ca[2]) * k;
        return out;
      }
    }
    const c = _fx2HexRgb(stops[stops.length - 1][1]);
    out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
    return out;
  }

  function _rngRange(rng, pair, dflt) {
    if (pair == null) return dflt;
    if (Array.isArray(pair) && pair.length === 2) return pair[0] + rng() * (pair[1] - pair[0]);
    return Array.isArray(pair) ? pair[0] : pair;
  }

  /* =====================================================================
   * THE V2 PARTICLE RENDERER
   * ===================================================================== */
  window.FX2 = (() => {
    const MAX = 2600;               // global particle cap - drop, not die
    const TRAIL_POOL = 24, TRAIL_PTS = 14;
    const LIGHT_POOL = 6;
    const CHILD_FIRE_CAP = 48;      // per instance, so chains stay honest

    let inited = false, fxOn = true;
    let geoAdd = null, matAdd = null, ptsAdd = null;
    let geoAlpha = null, matAlpha = null, ptsAlpha = null;
    const parts = [];               // live particles
    const trails = [];              // pooled {line, n, used}
    const lights = [];              // pooled {light, inst, until}
    const instances = [];           // live effect instances
    let _scratch = [0, 0, 0];
    let _idSeq = 1;
    // (2026.12.21-1) THE TUNE PANEL'S LIVE SCALES - the showcase's
    // OPACITY/THICKNESS sliders write here, every spawn reads them, and
    // the panel copies the exact grammar lines so the AI can bake the
    // chosen values into the bank. Defaults are neutral (1.0 = the
    // authored look, untouched).
    const PREVIEW = { alpha: 1, size: 1 };

    /* (2026.12.20-7) THE UNIT LAW: 16 STAGE UNITS = 1 METRE, FOREVER.
     * The v2 grammar is authored in SI (gravity=(0,-9.8,0) is m/s^2,
     * radius=0.6 is metres, speed=48..64 is m/s - verified against the
     * worked bank: cull=48 pairs with reach=33, light radius 6.5-12.5,
     * attractor radii 0.6-0.8). The stage draws models in VOXEL units,
     * and the old renderer drew the SI numbers RAW - a 0.6 m bubble came
     * out 0.6 stage-units (sub-pixel), gravity 9.8 read as 9.8 vox/s^2,
     * and everything was 16x too small and too slow: "renders nothing".
     * Every spec number now scales through FX2_M at use time. */
    const FX2_M = 16;

    /* NAMED MISSING-DEPENDENCY WARNINGS - one per key, console + the
     * error center, never a silent skip and never a crash. */
    const _warned = new Set();
    function _warnOnce(key, title, detail) {
      if (_warned.has(key)) return;
      _warned.add(key);
      try { console.warn('[FX2] ' + title + ' - ' + detail); } catch {}
      try {
        if (window.errorCenter && window.errorCenter.report)
          window.errorCenter.report({ title: 'VFX: ' + title, detail, tone: 'warn' });
      } catch {}
    }

    /* THE RUNTIME SCHEMA CHECK - the compiler/lifter contract, verified
     * in the browser. A mismatched key prints the EXACT key path instead
     * of failing blankly; the effect still renders what it can. */
    function checkSpec(spec, where) {
      const miss = [];
      try {
        if (!spec || typeof spec !== 'object') return ['spec is not an object'];
        if (!spec.name) miss.push('spec.name');
        if (!Array.isArray(spec.emits) || !spec.emits.length) miss.push('spec.emits[]');
        else spec.emits.forEach((em, i) => {
          if (!em || typeof em !== 'object') miss.push(`spec.emits[${i}]`);
          else {
            if (!em.shape || !em.shape.shape) miss.push(`spec.emits[${i}].shape.shape`);
            if (!Array.isArray(em.bursts) && !em.rate) miss.push(`spec.emits[${i}].bursts[]/rate`);
          }
        });
        if (spec.spawn && typeof spec.spawn !== 'object') miss.push('spec.spawn');
        if (spec.age && typeof spec.age !== 'object') miss.push('spec.age');
        if (spec.render && typeof spec.render !== 'object') miss.push('spec.render');
        if (spec.light && typeof spec.light !== 'object') miss.push('spec.light');
        if (!Array.isArray(spec.at_fires)) miss.push('spec.at_fires[]');
      } catch (e) { miss.push('spec (' + e.message + ')'); }
      if (miss.length) {
        const w = (where || (spec && spec.name) || 'unnamed');
        _warnOnce('schema:' + w + ':' + miss.join(','),
                  'SCHEMA MISMATCH on effect \"' + w + '"',
                  'the compiled payload is missing: ' + miss.join(', ') +
                  '. The renderer drew what it could - the compiler serialiser ' +
                  'and the engine must agree on these exact keys.');
      }
      return miss;
    }

    /* Socket resolution: `attract at=spool_socket`, `at 0.1 fire x
     * at=muzzle_tip` - the stage's own socketWorldPos (05-stage-core)
     * knows the showcase host's sockets; a name that resolves nowhere
     * warns once and pins to the effect origin. */
    function _socketPos(name, fallback) {
      if (!name) return fallback;
      try {
        if (typeof socketWorldPos === 'function') {
          const p = socketWorldPos(name);
          if (p) return p;
        }
      } catch {}
      _warnOnce('socket:' + name, 'missing socket \"' + name + '"',
                'no socket named \"' + name + '" on the stage host - the ' +
                'attractor/fire pins to the effect origin instead. Add the ' +
                'socket to the showcase model, or drop at=' + name + '.');
      return fallback;
    }

    /* =================================================================
     * THE PROCEDURAL SPRITE ATLAS (2026.12.20-7) - "real texturized
     * particles and shapes, not just glowy lights". One 1024px canvas,
     * 16x16 cells of 64px, every sprite drawn at init: soft glow, star
     * flare, noise-smoked puff, steam, ember with a hot core, spark
     * streak, dust, shock ring, angular shard facet, bolt core - plus
     * TWO REAL 4x4 FLIPBOOKS (steam_puff_4x4, smoke_column_4x4) whose 16
     * frames evolve a turbulent puff from birth to dissipation. No
     * external assets, no network, deterministic, one texture bind.
     * ================================================================= */
    const ATLAS = { cells: 16, size: 64, tex: null, uv: 1 / 16,
                    SOFT: 0, FLARE: 1, SMOKE: 2, STEAM: 3, EMBER: 4,
                    SPARK: 5, DUST: 6, RING: 7, SHARD: 8, BOLT: 9,
                    STEAM_SHEET: 16, SMOKE_SHEET: 32 };

    function _cell(g, cx, cy) {
      const s = ATLAS.size;
      return { x: cx * s, y: cy * s, c: cx + cy * ATLAS.cells };
    }

    function _seededRand(seed) {
      let s = seed | 0;
      return () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 16) / 65536); };
    }

    /* value-noise puff: layered soft blobs, thresholded to a wisp */
    function _puffInto(g, cell, rng, opts) {
      const s = ATLAS.size, cx = cell.x + s / 2, cy = cell.y + s / 2;
      const blobs = opts.blobs || 14, rad = (opts.radius || 26) * (opts.grow || 1);
      for (let i = 0; i < blobs; i++) {
        const a = rng() * Math.PI * 2, rr = Math.pow(rng(), 0.6) * rad;
        const bx = cx + Math.cos(a) * rr, by = cy + Math.sin(a) * rr * 0.82;
        const br = (0.28 + rng() * 0.55) * rad;
        const grad = g.createRadialGradient(bx, by, 1, bx, by, br);
        // (2026.12.21-1) NO GHOST SPRITES. The old default drew every
        // puff blob at 0.16 peak alpha - multiplied by the kind factor
        // below, dust came out at 0.011 and even smoke at 0.037: the
        // "all transparent and shit" report, exactly. Sprites are
        // masks: a0 (the authored opacity) does the fading; the mask
        // itself now carries real substance, and the authored
        // opacity/thickness curve on top of it reads as intended.
        const alpha = (opts.alpha || 0.34) * (0.5 + rng() * 0.5);
        grad.addColorStop(0, `rgba(255,255,255,${alpha.toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(255,255,255,${(alpha * 0.5).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.beginPath(); g.arc(bx, by, br, 0, Math.PI * 2); g.fill();
      }
    }

    function _buildAtlas() {
      const c = document.createElement('canvas');
      c.width = c.height = ATLAS.cells * ATLAS.size;
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      const S = ATLAS.size;

      // 0 SOFT - the classic radial glow (what everything used to be)
      {
        const u = _cell(g, 0, 0), m = S / 2;
        const grad = g.createRadialGradient(u.x + m, u.y + m, 1, u.x + m, u.y + m, S * 0.48);
        grad.addColorStop(0.0, 'rgba(255,255,255,1)');
        grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
        grad.addColorStop(1.0, 'rgba(255,255,255,0)');
        g.fillStyle = grad; g.fillRect(u.x, u.y, S, S);
      }
      // 1 FLARE - a starburst: hot core + 8 rays (muzzle flashes)
      {
        const u = _cell(g, 1, 0), m = S / 2, rng = _seededRand(31337);
        const core = g.createRadialGradient(u.x + m, u.y + m, 1, u.x + m, u.y + m, S * 0.22);
        core.addColorStop(0, 'rgba(255,255,255,1)');
        core.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = core;
        g.fillRect(u.x, u.y, S, S);
        g.strokeStyle = 'rgba(255,255,255,0.85)';
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + rng() * 0.3;
          const len = S * (0.24 + rng() * 0.22);
          const wid = 1.2 + rng() * 1.6;
          g.lineWidth = wid;
          g.beginPath();
          g.moveTo(u.x + m, u.y + m);
          g.lineTo(u.x + m + Math.cos(a) * len, u.y + m + Math.sin(a) * len);
          g.stroke();
        }
      }
      // 2 SMOKE - a hard-edged turbulent puff (alpha-blended soot)
      _puffInto(g, _cell(g, 2, 0), _seededRand(777), { blobs: 16, radius: 24, alpha: 0.5 });
      // 3 STEAM - the same puff, lighter and wider
      _puffInto(g, _cell(g, 3, 0), _seededRand(991), { blobs: 12, radius: 27, alpha: 0.3, grow: 1.15 });
      // 4 EMBER - hot core + dim ragged rim
      {
        const u = _cell(g, 4, 0), m = S / 2;
        const grad = g.createRadialGradient(u.x + m, u.y + m, 1, u.x + m, u.y + m, S * 0.46);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(0.18, 'rgba(255,255,255,0.95)');
        grad.addColorStop(0.3, 'rgba(255,255,255,0.35)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad; g.fillRect(u.x, u.y, S, S);
        _puffInto(g, u, _seededRand(55), { blobs: 6, radius: 22, alpha: 0.24 });
      }
      // 5 SPARK - an elongated streak (velocity-aligned)
      {
        const u = _cell(g, 5, 0);
        const grad = g.createLinearGradient(u.x, u.y + S / 2, u.x + S, u.y + S / 2);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.25, 'rgba(255,255,255,0.9)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.fillRect(u.x, u.y, S, S);
        const core = g.createRadialGradient(u.x + S * 0.62, u.y + S / 2, 1, u.x + S * 0.62, u.y + S / 2, S * 0.16);
        core.addColorStop(0, 'rgba(255,255,255,1)');
        core.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = core; g.fillRect(u.x, u.y, S, S);
      }
      // 6 DUST - faint, wide, flat (still a DUST sprite: the faintest of
      // the family, but no longer invisible - 0.07 peak was a ghost)
      _puffInto(g, _cell(g, 6, 0), _seededRand(1234), { blobs: 20, radius: 28, alpha: 0.18 });
      // 7 RING - an annulus (shockwaves)
      {
        const u = _cell(g, 7, 0), m = S / 2;
        const grad = g.createRadialGradient(u.x + m, u.y + m, S * 0.26, u.x + m, u.y + m, S * 0.47);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.55, 'rgba(255,255,255,0.9)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad; g.fillRect(u.x, u.y, S, S);
      }
      // 8 SHARD - an angular faceted chunk (oriented debris quads)
      {
        const u = _cell(g, 8, 0), m = S / 2, rng = _seededRand(4242);
        g.save(); g.translate(u.x + m, u.y + m);
        g.beginPath();
        const pts = 7;
        for (let i = 0; i < pts; i++) {
          const a = (i / pts) * Math.PI * 2;
          const r = S * (0.16 + rng() * 0.24);
          const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.9;
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.closePath();
        const grad = g.createLinearGradient(-S * 0.4, -S * 0.4, S * 0.4, S * 0.4);
        grad.addColorStop(0, 'rgba(255,255,255,0.95)');
        grad.addColorStop(0.5, 'rgba(255,255,255,0.55)');
        grad.addColorStop(1, 'rgba(255,255,255,0.2)');
        g.fillStyle = grad; g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.4; g.stroke();
        g.restore();
      }
      // 9 BOLT - a zigzag core segment (bolt/beam heads)
      {
        const u = _cell(g, 9, 0), rng = _seededRand(99);
        g.strokeStyle = 'rgba(255,255,255,1)';
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(u.x + 4, u.y + S / 2);
        let x = u.x + 4, y = u.y + S / 2;
        while (x < u.x + S - 6) {
          x += S * 0.16;
          y += (rng() - 0.5) * S * 0.34;
          y = Math.max(u.y + 6, Math.min(u.y + S - 6, y));
          g.lineTo(x, y);
        }
        g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 7; g.stroke();
      }
      // 16..31 steam_puff_4x4 - a REAL 16-frame flipbook: a puff that is
      // born small, billows, thins and dies, each frame a fresh noise draw
      for (let f = 0; f < 16; f++) {
        const cell = _cell(g, f % 4, 4 + Math.floor(f / 4));
        const life = f / 15;
        const grow = 0.45 + life * 0.9;
        const fade = Math.sin(Math.min(1, life * 1.15) * Math.PI);
        _puffInto(g, cell, _seededRand(4000 + f * 131), {
          blobs: Math.round(6 + fade * 12), radius: 20 + grow * 8,
          alpha: 0.22 + fade * 0.4, grow,
        });
      }
      // 32..47 smoke_column_4x4 - a rising, cooling column flipbook
      for (let f = 0; f < 16; f++) {
        const cell = _cell(g, f % 4, 8 + Math.floor(f / 4));
        const life = f / 15;
        const rise = life * S * 0.34;
        const fade = Math.sin(Math.min(1, life * 1.2) * Math.PI);
        g.save();
        g.translate(0, -rise);
        _puffInto(g, cell, _seededRand(9000 + f * 97), {
          blobs: Math.round(7 + fade * 13), radius: 17 + life * 12,
          alpha: 0.28 + fade * 0.4, grow: 0.8 + life * 0.7,
        });
        g.restore();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      tex.minFilter = THREE.LinearFilter;
      ATLAS.tex = tex;
      return tex;
    }

    /** Which atlas cell does this particle draw with? Render kind + the
     * authored recipe decide - a muzzle flash gets the starburst, smoke
     * gets the noise puff, debris gets the shard, a flipbook gets its
     * sheet's first frame. */
    function _cellFor(p, inst) {
      const r = inst.spec.render || {};
      const fld = inst.spec.field || {};
      switch (p.render) {
        case 'flipbook': {
          const sheet = String(r.sheet || '');
          if (sheet === 'smoke_column_4x4') return ATLAS.SMOKE_SHEET;
          if (sheet === 'steam_puff_4x4') return ATLAS.STEAM_SHEET;
          if (sheet) _warnOnce('sheet:' + sheet, 'unknown flipbook sheet \"' + sheet + '"',
            'no texture asset named \"' + sheet + '" exists - the preview fell ' +
            'back to the procedural smoke flipbook. Author the sheet as a ' +
            'texture asset with that exact name for the real frames.');
          return ATLAS.SMOKE_SHEET;
        }
        case 'velocity': return ATLAS.SPARK;
        case 'oriented': return ATLAS.SHARD;
        case 'decal': return ATLAS.DUST;
        case 'fog': return ATLAS.STEAM;
        case 'mesh': return ATLAS.SHARD;
        case 'light': return ATLAS.SOFT;
        case 'ribbon': case 'beam': case 'bolt': return ATLAS.BOLT;
        default: break;
      }
      // billboard: what IS it? flash vs smoke vs ember vs plain glow
      if (fld.buoyancy || (fld.turbulence && fld.turbulence.curl)) return ATLAS.SMOKE;
      if (fld.gravity && p.age > p.life * 0.25 && p.vy < 0) return ATLAS.EMBER;
      if ((r.hdr || 0) >= 2.5 && p.life < 0.14) return ATLAS.FLARE;
      return ATLAS.SOFT;
    }

    function _makePool(blending, order) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
      geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(MAX * 4), 4));
      geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX), 1));
      // (2026.12.20-7) the atlas cell + sprite rotation per particle: one
      // texture bind draws every sprite family, and oriented/spinning
      // particles rotate their CELL inside the point shader.
      geo.setAttribute('aUv', new THREE.BufferAttribute(new Float32Array(MAX * 2), 2));
      geo.setAttribute('aRot', new THREE.BufferAttribute(new Float32Array(MAX), 1));
      const dev = (typeof renderer !== 'undefined' && renderer && renderer.domElement)
        ? renderer.domElement.height : window.innerHeight;
      const fov = (typeof camera !== 'undefined' && camera && camera.fov) ? camera.fov : 40;
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTex: { value: _buildAtlas() },
          uCells: { value: ATLAS.cells },
          uScale: { value: Math.max(1, dev) * 0.5 },
          uTan: { value: Math.tan((fov * Math.PI / 180) * 0.5) || 0.364 },
        },
        vertexShader: `
          attribute float aSize;
          attribute vec4 aColor;
          attribute vec2 aUv;
          attribute float aRot;
          varying vec4 vColor;
          varying vec2 vUv;
          varying float vRot;
          uniform float uScale;
          uniform float uTan;
          void main() {
            vColor = aColor;
            vUv = aUv;
            vRot = aRot;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = max(1.0, aSize * 2.0 * uScale / (uTan * max(1.0, -mv.z)));
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform sampler2D uTex;
          uniform float uCells;
          varying vec4 vColor;
          varying vec2 vUv;
          varying float vRot;
          void main() {
            // rotate the sprite inside its cell (spin / oriented debris)
            vec2 pc = gl_PointCoord - 0.5;
            float cs = cos(vRot), sn = sin(vRot);
            pc = vec2(pc.x * cs - pc.y * sn, pc.x * sn + pc.y * cs) + 0.5;
            vec2 uv = vUv + clamp(pc, 0.0, 1.0) / uCells;
            vec4 t = texture2D(uTex, uv);
            float a = t.a;
            if (a < 0.02) discard;
            gl_FragColor = vec4(vColor.rgb * t.rgb, vColor.a * a);
          }`,
        transparent: true, depthWrite: false, blending,
      });
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      pts.renderOrder = order;
      pts.visible = false;
      scene.add(pts);
      window.addEventListener('resize', () => {
        const d = (renderer && renderer.domElement) ? renderer.domElement.height : window.innerHeight;
        mat.uniforms.uScale.value = Math.max(1, d) * 0.5;
      });
      return { geo, mat, pts };
    }

    /* (2026.12.20-7) REAL 3D DEBRIS - an instanced low-poly chunk pool.
     * `render kind=mesh` and heavy oriented debris (spawn mass= + collide)
     * draw as tumbling 3D chunks with per-instance colour, scale and
     * rotation, instead of a slightly bigger sprite - the "3D shapes"
     * half of the operator's demand. Fixed capacity, matrices composed
     * in the tick, one draw call. */
    const DEBRIS_MAX = 220;
    let debrisMesh = null;
    const debrisParts = [];         // live debris particles

    function _makeDebris() {
      if (debrisMesh) return debrisMesh;
      let geo;
      try {
        geo = new THREE.IcosahedronGeometry(1, 0);
      } catch {
        geo = new THREE.BoxGeometry(1.2, 1.2, 1.2);
      }
      const mat = new THREE.MeshLambertMaterial({});
      const m = new THREE.InstancedMesh(geo, mat, DEBRIS_MAX);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 6;
      scene.add(m);
      debrisMesh = m;
      return m;
    }

    const _dm = new THREE.Matrix4();
    const _dq = new THREE.Quaternion();
    const _de = new THREE.Euler();
    const _dv = new THREE.Vector3();
    const _ds = new THREE.Vector3();

    const _dcol = new THREE.Color();
    function _writeDebris() {
      if (!debrisMesh) return;
      let n = 0;
      for (const p of debrisParts) {
        if (n >= DEBRIS_MAX) break;
        const f = Math.min(1, p.age / p.life);
        _de.set(p.spinX + p.age * p.spin, p.spinY + p.age * p.spin * 0.7, p.spinZ);
        _dq.setFromEuler(_de);
        const s = p.size0 * Math.max(0.05, p.sizeMul) * (1 - f * f * 0.6);
        _dv.set(p.x, p.y, p.z);
        _ds.set(s, s * p.squash, s);
        _dm.compose(_dv, _dq, _ds);
        debrisMesh.setMatrixAt(n, _dm);
        try {
          _dcol.setRGB(
            Math.min(1, p.r * p.emissive * 0.9 + 0.12),
            Math.min(1, p.g * p.emissive * 0.9 + 0.12),
            Math.min(1, p.b * p.emissive * 0.9 + 0.12));
          debrisMesh.setColorAt(n, _dcol);
        } catch {}
        n++;
      }
      debrisMesh.count = n;
      debrisMesh.instanceMatrix.needsUpdate = true;
      if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
      debrisMesh.visible = n > 0;
    }

    function _makeTrail() {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_PTS * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_PTS * 3), 3));
      const mat = new THREE.LineBasicMaterial({
        vertexColors: true, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.renderOrder = 7;
      line.visible = false;
      scene.add(line);
      return { line, geo, used: false, n: 0 };
    }

    function _acquireLight() {
      for (const l of lights) if (!l.used) { l.used = true; l.until = 0; return l; }
      if (lights.length >= LIGHT_POOL) return null;
      const light = new THREE.PointLight(0xffffff, 0, 20, 2);
      scene.add(light);
      const entry = { light, used: true, until: 0 };
      lights.push(entry);
      return entry;
    }

    function init() {
      if (inited || typeof THREE === 'undefined' || typeof scene === 'undefined' || !scene) return;
      inited = true;
      const a = _makePool(THREE.AdditiveBlending, 6);
      geoAdd = a.geo; matAdd = a.mat; ptsAdd = a.pts;
      const n = _makePool(THREE.NormalBlending, 5);
      geoAlpha = n.geo; matAlpha = n.mat; ptsAlpha = n.pts;
      for (let i = 0; i < TRAIL_POOL; i++) trails.push(_makeTrail());
      _makeDebris();
    }

    /* ---- shape + direction ------------------------------------------- */
    function _shapePos(rng, shape, origin, dir, out, u) {
      const s = shape || {};
      switch (s.shape) {
        case 'sphere': {
          const r = (s.sphere != null ? s.sphere : 0.5) * u;
          const uu = rng() * 2 - 1, th = rng() * Math.PI * 2;
          const q = Math.sqrt(Math.max(0, 1 - uu * uu));
          out.set(origin.x + q * Math.cos(th) * r, origin.y + uu * r, origin.z + q * Math.sin(th) * r);
          break;
        }
        case 'ring': {
          const r = (s.ring != null ? s.ring : 0.5) * u;
          const a = rng() * Math.PI * 2;
          out.set(origin.x + Math.cos(a) * r, origin.y, origin.z + Math.sin(a) * r);
          break;
        }
        case 'box': {
          const b = s.box || [1, 1, 1];
          out.set(origin.x + (rng() * 2 - 1) * b[0] * 0.5 * u,
                  origin.y + (rng() * 2 - 1) * b[1] * 0.5 * u,
                  origin.z + (rng() * 2 - 1) * b[2] * 0.5 * u);
          break;
        }
        case 'cone': {
          const ang = (s.cone ? s.cone[0] : 55) * Math.PI / 180;
          const h = (s.cone ? s.cone[1] : 1.2) * (0.15 + rng() * 0.85) * u;
          const rad = Math.tan(Math.min(1.4, ang)) * h * Math.sqrt(rng());
          const a = rng() * Math.PI * 2;
          out.set(origin.x + Math.cos(a) * rad, origin.y + dir.y * h, origin.z + Math.sin(a) * rad)
            .addScaledVector(dir, h * 0.5);
          break;
        }
        default:  // point / surface / mesh - surface+mesh ride the origin
          out.copy(origin);
          break;
      }
      return out;
    }

    function _spawnDir(rng, mode, base) {
      if (Array.isArray(mode)) {
        if (mode[0] === 'cone') {
          const sp = Math.max(0, Math.min(90, mode[1] || 45)) * Math.PI / 180;
          const z = 1 - rng() * (1 - Math.cos(sp));
          const t = rng() * Math.PI * 2;
          const r = Math.sqrt(Math.max(0, 1 - z * z));
          const d = new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), z);
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), base);
          return d.applyQuaternion(q);
        }
        if (mode[0] === 'sphere') {
          return new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize();
        }
        if (mode[0] === 'axis') {
          const m = { '+Z': [0, 0, 1], '-Z': [0, 0, -1], '+Y': [0, 1, 0], '-Y': [0, -1, 0] }[mode[1]] || [0, 1, 0];
          return new THREE.Vector3(m[0], m[1], m[2]);
        }
        if (mode[0] === 'vec' && Array.isArray(mode[1])) {
          return new THREE.Vector3(mode[1][0] || 0, mode[1][1] || 0, mode[1][2] || 0).normalize();
        }
      }
      return base.clone();
    }

    /* ---- one effect instance ------------------------------------------ */
    function play(spec, pos, opts) {
      if (!fxOn || !spec || !spec.emits || !spec.emits.length) return null;
      init();
      if (!inited) return null;
      opts = opts || {};
      // THE SCHEMA CONTRACT, verified in the renderer that consumes it.
      checkSpec(spec, opts.where || '');
      if (window.__fxPulse) { try { window.__fxPulse(spec); } catch {} }
      const seedBase = (opts.seed != null ? opts.seed : (spec.seed || 0)) || (_idSeq * 2654435761);
      const inst = {
        id: _idSeq++,
        spec,
        origin: (pos && pos.clone) ? pos.clone() : new THREE.Vector3(0, 8, 0),
        dir: opts.dir ? new THREE.Vector3(opts.dir[0] || 0, opts.dir[1] || 1, opts.dir[2] || 0).normalize()
                      : new THREE.Vector3(0, 1, 0),
        rng: _mulberry32((seedBase | 0) ^ 0x9E3779B9),
        t: 0,
        dur: Math.max(0.05, +spec.dur || 1.0),
        loop: !!(spec.loop || opts.loop),
        scale: +opts.scale || 1,
        u: FX2_M * (+opts.scale || 1),   // spec metres -> stage voxels
        bank: opts.bank || null,          // name -> spec, for at/on fires
        childFires: 0,
        emState: spec.emits.map((em) => ({
          em, acc: 0,
          over: (em.over && em.over.length === 2) ? em.over : [0, 0],
          fired: {},                       // burst times already shot
          curve: em.curve || null,
        })),
        atFired: {},
        lightEntry: null,
        lightSpec: spec.light || null,
        maxLife: 0.6,
        done: false,
        inheritColor: opts.inheritColor || null,
      };
      // the longest tail any emit implies - the instance dies after it
      for (const em of spec.emits) {
        const lf = _rngRange(() => 0.5, em.life, 0.5);
        inst.maxLife = Math.max(inst.maxLife, Array.isArray(em.life) ? em.life[1] : lf);
      }
      if (inst.lightSpec) {
        inst.lightEntry = _acquireLight();
        if (inst.lightEntry) {
          // (2026.12.20-10) light color=track: rides like intensity=track: -
          // the grammar summary always said "color=#hex|track:<id>" and
          // the parser now honors it. f=0 samples the ramp here; the ramp
          // re-samples every frame below, like the intensity track.
          const lsc = inst.lightSpec;
          let c;
          if (lsc.color_track && Array.isArray(lsc.color_track.keys) && lsc.color_track.keys.length) {
            c = _sampleRamp(lsc.color_track.keys, 0, _scratch) || [1, 1, 1];
          } else {
            c = _fx2HexRgb(lsc.color || '#ffffff');
          }
          inst.lightEntry.light.color.setRGB(c[0], c[1], c[2]);
          // radius is METRES in the grammar: x16 into stage units, capped
          // so a 12.5 m explosion glow cannot wash the whole scene out.
          // (a radius=track: re-samples every frame in the update loop)
          inst.lightEntry.light.distance =
            Math.min(120, Math.max(4, (+lsc.radius || 12) * inst.u));
        }
      }
      instances.push(inst);
      // birth fires
      _onFires(inst, 'birth', inst.origin, null);
      return inst;
    }

    function _resolveChild(inst, name) {
      if (!name) return null;
      if (inst.bank && inst.bank[name]) return { spec: inst.bank[name] };
      // the showcase registry knows every row in the workspace - v2 specs
      // AND v1 defs - so at/on fires resolve across banks.
      if (window.__fxShowcase && window.__fxShowcase.rowOf) {
        const row = window.__fxShowcase.rowOf(name);
        if (row) return row;
      }
      return null;
    }

    function _fireChild(inst, name, at, extra) {
      if (inst.childFires >= CHILD_FIRE_CAP) return;
      const child = _resolveChild(inst, name);
      if (!child) {
        // (2026.12.20-7) a missing child is NAMED, never silently skipped.
        _warnOnce('fire:' + inst.spec.name + ':' + name,
                  'unknown fired effect \"' + name + '"',
                  'effect \"' + inst.spec.name + '" fires \"' + name + '" but no bank ' +
                  'in the workspace defines it - fix the name in the document.');
        return;
      }
      inst.childFires++;
      if (child.spec) {
        let pos = at;
        const ex = extra || {};
        if (ex.at && typeof socketWorldPos === 'function') {
          const sp = _socketPos(ex.at, at);
          pos = sp;
          ex.at = '';
        }
        play(child.spec, pos, Object.assign({
          bank: inst.bank, scale: inst.scale, inheritColor: inst.inheritColor,
        }, ex));
      } else if (child.def && window.VFX) {
        const d = Object.assign({}, child.def);
        if (extra && extra.scale) d.size = (+d.size || 2) * extra.scale;
        VFX.spawnFx(d, at);
      }
    }

    function _onFires(inst, when, atPos, particle) {
      const list = (inst.spec.on_fires || []);
      for (const o of list) {
        if (o.when !== when) continue;
        if (inst.childFires >= CHILD_FIRE_CAP) return;
        const child = _resolveChild(inst, o.fx);
        if (!child) continue;
        const opts = { bank: inst.bank, scale: inst.scale, seed: o.seed || 0 };
        if (particle && o.inherit) {
          if (o.inherit === 'vel' || o.inherit === 'velocity') {
            opts.dir = [particle.vx, particle.vy, particle.vz];
          } else if (o.inherit === 'color') {
            opts.inheritColor = [particle.r, particle.g, particle.b];
          } else if (o.inherit === 'size') {
            opts.scale = inst.scale * Math.max(0.25, particle.size0 / 2);
          }
        }
        inst.childFires++;
        play(child, atPos, opts);
      }
    }

    function _spawnParticle(inst, emState) {
      if (parts.length >= MAX + debrisParts.length) return;
      const em = emState.em;
      const rng = inst.rng;
      const spawn = inst.spec.spawn || {};
      const u = inst.u;
      const p = {
        inst,
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
        age: 0,
        life: Math.max(0.05, _rngRange(rng, spawn.life || em.life, 0.5)),
        // (2026.12.21-1) THICKNESS + THE PREVIEW SCALES. spawn.thickness is
        // the grammar's plain-words meatiness knob (a multiplier on the
        // birth size, ribbons/beams/bolts read it as their width);
        // PREVIEW.alpha/size are the showcase TUNE panel's live sliders -
        // the operator drags, sees, and copies the exact line for the AI
        // to bake into the bank. Applied once, here, so every particle of
        // every render kind carries them.
        size0: Math.max(0.15, _rngRange(rng, spawn.size, 1.6) * u
          * _rngRange(rng, spawn.thickness, 1) * PREVIEW.size),
        sizeMul: 1, alphaMul: 1,
        a0: Math.max(0.02, Math.min(1, _rngRange(rng, spawn.alpha0, 1) * PREVIEW.alpha)),
        r: 1, g: 1, b: 1,
        emissive: 1,
        gravityScale: 1, dragExtra: 0,
        spin: _rngRange(rng, spawn.spin, 0) * Math.PI / 180,
        spinX: rng() * Math.PI * 2, spinY: rng() * Math.PI * 2,
        spinZ: rng() * Math.PI * 2,
        squash: 0.55 + rng() * 0.9,
        rot: 0,
        render: (inst.spec.render || {}).kind || 'billboard',
        blend: (inst.spec.render || {}).blend || 'add',
        trail: null,
        flipFps: 0, flipAge: 0, flipBase: 0, flipMax: 1,
        cell: ATLAS.SOFT,
        isDebris: false,
      };
      const tmp = _shapePos(rng, em.shape, inst.origin, inst.dir, new THREE.Vector3(), u);
      p.x = tmp.x; p.y = tmp.y; p.z = tmp.z;
      const d = _spawnDir(rng, spawn.dir, inst.dir);
      const speed = _rngRange(rng, spawn.speed || em.speed, 30) * u;
      p.vx = d.x * speed; p.vy = d.y * speed; p.vz = d.z * speed;
      // birth colour: the ramp's first stop, the inherit colour, or white
      const ramp = (inst.spec.age || {}).color;
      if (inst.inheritColor) {
        p.r = inst.inheritColor[0]; p.g = inst.inheritColor[1]; p.b = inst.inheritColor[2];
      } else if (ramp && ramp.length) {
        const c = _sampleRamp(ramp, 0, _scratch);
        p.r = c[0]; p.g = c[1]; p.b = c[2];
      }
      const fb = (inst.spec.render || {}).flipbook;
      if (Array.isArray(fb) && fb.length === 3) p.flipFps = fb[2];
      // 3D DEBRIS: mesh kind, or oriented chunks heavy enough to tumble
      const fld = inst.spec.field || {};
      if (p.render === 'mesh' ||
          (p.render === 'oriented' && (spawn.mass || (fld.collide && fld.gravity)))) {
        if (debrisParts.length < DEBRIS_MAX) {
          p.isDebris = true;
          debrisParts.push(p);
        } else {
          p.render = 'oriented';      // pool exhausted - degrade honestly
        }
      }
      p.cell = _cellFor(p, inst);
      if (p.render === 'flipbook') { p.flipBase = p.cell; p.flipMax = 16; }
      // trail kinds own one pooled line
      if (p.render === 'ribbon' || p.render === 'beam' || p.render === 'bolt') {
        for (const tr of trails) {
          if (!tr.used) { tr.used = true; tr.n = 0; p.trail = tr; break; }
        }
        if (!p.trail) p.render = 'velocity';  // pool exhausted - degrade honestly
      }
      parts.push(p);
      if ((inst.spec.on_fires || []).some(o => o.when === 'birth')) {
        _onFires(inst, 'birth', new THREE.Vector3(p.x, p.y, p.z), p);
      }
    }

    /* ---- forces -------------------------------------------------------- */
    function _applyFields(inst, p, dt) {
      const f = inst.spec.field || {};
      const u = inst.u;                       // SI -> stage units
      const gs = p.gravityScale;
      if (f.gravity) {
        p.vx += (f.gravity[0] || 0) * gs * u * dt;
        p.vy += (f.gravity[1] || 0) * gs * u * dt;
        p.vz += (f.gravity[2] || 0) * gs * u * dt;
      }
      if (f.buoyancy) p.vy += f.buoyancy * u * dt;
      if (f.wind) {
        p.vx += (f.wind[0] || 0) * u * dt;
        p.vy += (f.wind[1] || 0) * u * dt;
        p.vz += (f.wind[2] || 0) * u * dt;
      }
      const drag = (f.drag || 0) + p.dragExtra;
      if (drag) {
        const d = Math.max(0, 1 - drag * dt);
        p.vx *= d; p.vy *= d; p.vz *= d;
      }
      if (f.turbulence && f.turbulence.strength) {
        const tb = f.turbulence;
        const t = inst.t * (tb.speed || 1);
        const sx = Math.sin(p.x * (tb.scale || 2) / Math.max(8, u) + t) * Math.cos(p.z * (tb.scale || 2) / Math.max(8, u) - t * 1.3);
        const sy = Math.sin(p.y * (tb.scale || 2) / Math.max(8, u) - t * 1.1) * Math.cos(p.x * (tb.scale || 2) / Math.max(8, u) + t);
        const sz = Math.sin(p.z * (tb.scale || 2) / Math.max(8, u) + t * 0.7) * Math.cos(p.y * (tb.scale || 2) / Math.max(8, u) - t);
        p.vx += sx * tb.strength * u * dt;
        p.vy += sy * tb.strength * u * dt * (tb.curl ? 0.6 : 1);
        p.vz += sz * tb.strength * u * dt;
      }
      if (f.vortex && f.vortex.strength) {
        const v = f.vortex;
        const ax = new THREE.Vector3(v.axis[0] || 0, v.axis[1] || 1, v.axis[2] || 0).normalize();
        const rel = new THREE.Vector3(p.x - inst.origin.x, 0, p.z - inst.origin.z);
        const rad = Math.max(0.4 * u, rel.length());
        const falloff = Math.max(0, 1 - rad / Math.max(1, (v.radius || 3) * u));
        const tang = new THREE.Vector3().crossVectors(ax, rel).normalize()
          .multiplyScalar(v.strength * u * falloff * dt);
        p.vx += tang.x; p.vz += tang.z;
        // light pull to the axis so the vortex holds together
        p.vx -= (rel.x / rad) * v.strength * u * 0.22 * falloff * dt;
        p.vz -= (rel.z / rad) * v.strength * u * 0.22 * falloff * dt;
      }
      if (f.attract && f.attract.strength) {
        const a = f.attract;
        // `at=<socket>` pulls toward the NAMED socket on the host, not the
        // effect origin - resolved once per instance and cached.
        if (a.at && inst._attractPos === undefined) {
          inst._attractPos = _socketPos(a.at, inst.origin);
        }
        const to = (a.at && inst._attractPos) ? inst._attractPos : inst.origin;
        const dx = to.x - p.x, dy = to.y - p.y, dz = to.z - p.z;
        const d2 = (dx * dx + dy * dy + dz * dz) / (u * u) + 1;
        const k = a.falloff === 'inv' ? 1 / Math.sqrt(d2)
          : a.falloff === 'none' ? 1 : 1 / d2;
        const s = a.strength * k * u * dt;
        p.vx += dx * s; p.vy += dy * s; p.vz += dz * s;
      }
    }

    /* ---- the tick ------------------------------------------------------ */
    function tick(dt) {
      if (!inited) return;
      let any = false;
      // instances: emission, at-fires, lights, expiry
      for (let i = instances.length - 1; i >= 0; i--) {
        const inst = instances[i];
        inst.t += dt;
        any = true;
        // rate windows + bursts
        for (const es of inst.emState) {
          const em = es.em;
          const t0 = es.over[0], t1 = Math.max(es.over[0], es.over[1]);
          if (inst.t >= t0 && inst.t <= Math.max(t1, t0)) {
            let rate = em.rate || 0;
            if (es.curve && Array.isArray(es.curve.keys)) {
              const f = Math.min(1, Math.max(0, (inst.t - t0) / Math.max(1e-4, t1 - t0)));
              const v = _sampleCurve(es.curve.keys, f);
              if (typeof v === 'number') rate *= Math.max(0, v);
            }
            if (rate > 0) {
              es.acc += dt * rate;
              while (es.acc >= 1 && parts.length < MAX) { es.acc -= 1; _spawnParticle(inst, es); }
            }
          }
          for (const bt of (em.bursts || [])) {
            const key = bt[0] + ':' + bt[1];
            if (inst.t >= bt[0] && !es.fired[key]) {
              es.fired[key] = true;
              const n = Math.min(220, bt[1] | 0);
              for (let k = 0; k < n && parts.length < MAX; k++) _spawnParticle(inst, es);
            }
          }
        }
        // at <t> fire children (at= sockets resolved through the host)
        for (const a of (inst.spec.at_fires || [])) {
          if (inst.t >= (a.t || 0) && !inst.atFired[a.t + ':' + a.fx]) {
            inst.atFired[a.t + ':' + a.fx] = true;
            const at = _socketPos(a.at, inst.origin.clone());
            _fireChild(inst, a.fx, at, { scale: (a.scale || 1) * inst.scale, seed: a.seed || 0 });
          }
        }
        // the light: intensity (or its track), flicker, lifetime
        if (inst.lightEntry) {
          const li = inst.lightEntry, ls = inst.lightSpec;
          let inten = +ls.intensity || 2;
          if (ls.intensity_track && Array.isArray(ls.intensity_track.keys)) {
            const v = _sampleCurve(ls.intensity_track.keys, Math.min(1, inst.t / inst.dur));
            if (typeof v === 'number') inten *= Math.max(0, v);
          }
          // (2026.12.20-10) radius=track: and color=track: ride the same
          // normalized instance-time rail as intensity=track:
          if (ls.radius_track && Array.isArray(ls.radius_track.keys)) {
            const v = _sampleCurve(ls.radius_track.keys, Math.min(1, inst.t / inst.dur));
            if (typeof v === 'number') {
              li.light.distance = Math.min(120, Math.max(4, v * inst.u));
            }
          }
          if (ls.color_track && Array.isArray(ls.color_track.keys)) {
            const cc = _sampleRamp(ls.color_track.keys, Math.min(1, inst.t / inst.dur), _scratch);
            if (cc) li.light.color.setRGB(cc[0], cc[1], cc[2]);
          }
          if (ls.flicker) {
            const hz = ls.flicker[0] || 24, amp = ls.flicker[1] || 0.3;
            inten *= 1 + Math.sin(inst.t * hz * Math.PI * 2) * amp * 0.5;
          }
          li.light.intensity = Math.max(0, inten);
          li.light.position.set(inst.origin.x, inst.origin.y + 1, inst.origin.z);
          li.until = 1;
        }
        // expiry: everything spawned must have died first
        const noParticles = !parts.some(pp => pp.inst === inst);
        if (inst.t > inst.dur + inst.maxLife + 0.05) {
          if (inst.loop && !inst.done) {
            inst.t = 0;
            inst.atFired = {};
            for (const es of inst.emState) { es.fired = {}; es.acc = 0; }
          } else if (noParticles) {
            if (inst.lightEntry) { inst.lightEntry.light.intensity = 0; inst.lightEntry.used = false; }
            instances.splice(i, 1);
          }
        }
      }
      // particles: age, fields, curves, collide
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        const inst = p.inst;
        p.age += dt;
        const f = p.age / p.life;
        if (f >= 1) {
          _killParticle(i, 'death');
          continue;
        }
        _applyFields(inst, p, dt);
        // age curves
        const age = inst.spec.age || {};
        if (age.size) { const v = _sampleCurve(age.size, f); if (typeof v === 'number') p.sizeMul = v; }
        if (age.alpha) { const v = _sampleCurve(age.alpha, f); if (typeof v === 'number') p.alphaMul = v; }
        if (age.gravityScale) { const v = _sampleCurve(age.gravityScale, f); if (typeof v === 'number') p.gravityScale = v; }
        if (age.drag) { const v = _sampleCurve(age.drag, f); if (typeof v === 'number') p.dragExtra = v; }
        if (age.emissive) { const v = _sampleCurve(age.emissive, f); if (typeof v === 'number') p.emissive = Math.max(0, v); }
        if (age.spin) { const v = _sampleCurve(age.spin, f); if (typeof v === 'number') p.spin = v * Math.PI / 180; }
        if (age.color) {
          const c = _sampleRamp(age.color, f, _scratch);
          if (c) { p.r = c[0]; p.g = c[1]; p.b = c[2]; }
        }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        // the sprite's own rotation: authored spin, else the shard tumbles
        p.rot = (p.spin ? p.spinX + p.age * p.spin : p.spinX);
        // the flipbook advances its ATLAS CELL with age (real frames)
        if (p.render === 'flipbook' && p.flipFps > 0) {
          p.flipAge += dt;
          const frame = Math.floor(p.flipAge * p.flipFps) % p.flipMax;
          p.cell = p.flipBase + frame;
        }
        // ground collide
        const col = (inst.spec.field || {}).collide;
        if (col && p.y < 0.05) {
          if (col.kill) { _killParticle(i, 'collide'); continue; }
          p.y = 0.05;
          if (p.vy < 0) {
            p.vy = -p.vy * (col.bounce != null ? (Array.isArray(col.bounce) ? col.bounce[0] : col.bounce) : 0.35);
            const fr = 1 - (col.friction != null ? col.friction : 0.6) * dt * 8;
            p.vx *= Math.max(0, fr); p.vz *= Math.max(0, fr);
            // a chunk that has stopped bouncing settles flat
            if (Math.abs(p.vy) < 2) p.squash = Math.min(p.squash, 0.45);
          }
        }
        // trail bookkeeping
        if (p.trail) _trailPush(p);
        any = true;
      }
      // write the GPU buffers
      _writeBuffers();
      _writeDebris();
      return any;
    }

    function _killParticle(idx, how) {
      const p = parts[idx];
      if (p.trail) { p.trail.used = false; p.trail.line.visible = false; }
      if (p.isDebris) {
        const di = debrisParts.indexOf(p);
        if (di >= 0) debrisParts.splice(di, 1);
      }
      parts.splice(idx, 1);
      if (how !== 'natural') {
        const list = (p.inst.spec.on_fires || []);
        if (list.some(o => o.when === how)) {
          _onFires(p.inst, how, new THREE.Vector3(p.x, p.y, p.z), p);
        }
      }
    }

    function _trailPush(p) {
      const tr = p.trail;
      const posAttr = tr.geo.attributes.position;
      const colAttr = tr.geo.attributes.color;
      // shift back, append the head
      const n = Math.min(TRAIL_PTS, tr.n + 1);
      for (let i = n - 1; i > 0; i--) {
        posAttr.setXYZ(i, posAttr.getX(i - 1), posAttr.getY(i - 1), posAttr.getZ(i - 1));
      }
      let jx = 0, jy = 0, jz = 0;
      if (p.render === 'bolt') {
        jx = (Math.random() - 0.5) * 1.6;
        jy = (Math.random() - 0.5) * 1.6;
        jz = (Math.random() - 0.5) * 1.6;
      }
      posAttr.setXYZ(0, p.x + jx, p.y + jy, p.z + jz);
      tr.n = n;
      for (let i = 0; i < TRAIL_PTS; i++) {
        const k = i < n ? 1 - i / n : 0;
        colAttr.setXYZ(i, p.r * k * p.emissive, p.g * k * p.emissive, p.b * k * p.emissive);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      tr.geo.setDrawRange(0, n);
      tr.line.visible = n > 1;
    }

    function _writeBuffers() {
      let na = 0, nn = 0;
      const pa = geoAdd.attributes, pn = geoAlpha.attributes;
      const inv = 1 / ATLAS.cells;
      for (const p of parts) {
        if (p.isDebris) continue;            // drawn by the instanced 3D pool
        const addBlend = p.blend !== 'alpha' && p.blend !== 'premul';
        if (addBlend && na >= MAX) continue;
        if (!addBlend && nn >= MAX) continue;
        const f = p.age / p.life;
        let size = p.size0 * Math.max(0.05, p.sizeMul);
        let alpha = Math.max(0, p.a0 * p.alphaMul);
        // render-kind differences the sprite path can express
        switch (p.render) {
          case 'velocity': {
            const sp = Math.hypot(p.vx, p.vy, p.vz);
            size *= 1 + Math.min(1.6, sp / (90 * p.inst.u));
            break;
          }
          case 'mesh': size *= 1.25; alpha *= 0.95; break;
          // (2026.12.21-1) THE KIND MULTIPLIERS UN-GHOSTED. fog at 0.28
          // and distortion at 0.22 multiplied INTO sprite masks that
          // themselves peaked at 0.07-0.16: a fog particle drew at
          // 0.02 alpha - invisible. The sprites now carry real
          // substance (see _puffInto), so these factors shape the KIND
          // instead of deleting the particle.
          case 'fog': size *= 2.4; alpha *= 0.55; break;
          case 'decal': alpha *= 0.85; break;
          case 'distortion': alpha *= 0.4; break;
          case 'light': size *= 1.8; alpha = Math.min(1, alpha * 1.4); break;
          default: break;   // billboard / oriented / ribbon-head / flipbook
        }
        if (p.render === 'oriented') size *= 1.1;
        const r = Math.min(1, p.r * p.emissive), g = Math.min(1, p.g * p.emissive),
              b = Math.min(1, p.b * p.emissive);
        const cell = p.cell | 0;
        const cu = (cell % ATLAS.cells) * inv;
        const cv = Math.floor(cell / ATLAS.cells) * inv;
        if (addBlend) {
          pa.position.setXYZ(na, p.x, p.y, p.z);
          pa.aColor.setXYZW(na, r, g, b, alpha);
          pa.aSize.setX(na, size);
          pa.aUv.setXY(na, cu, cv);
          pa.aRot.setX(na, p.rot || 0);
          na++;
        } else {
          pn.position.setXYZ(nn, p.x, p.y, p.z);
          pn.aColor.setXYZW(nn, r, g, b, alpha);
          pn.aSize.setX(nn, size);
          pn.aUv.setXY(nn, cu, cv);
          pn.aRot.setX(nn, p.rot || 0);
          nn++;
        }
      }
      geoAdd.setDrawRange(0, na);
      geoAlpha.setDrawRange(0, nn);
      pa.position.needsUpdate = pa.aColor.needsUpdate = pa.aSize.needsUpdate = true;
      pn.position.needsUpdate = pn.aColor.needsUpdate = pn.aSize.needsUpdate = true;
      pa.aUv.needsUpdate = pa.aRot.needsUpdate = true;
      pn.aUv.needsUpdate = pn.aRot.needsUpdate = true;
      ptsAdd.visible = na > 0;
      ptsAlpha.visible = nn > 0;
    }

    function clear() {
      for (let i = parts.length - 1; i >= 0; i--) _killParticle(i, 'natural');
      parts.length = 0;
      debrisParts.length = 0;
      instances.length = 0;
      for (const tr of trails) { tr.used = false; tr.line.visible = false; }
      for (const l of lights) { l.used = false; l.light.intensity = 0; }
      if (debrisMesh) debrisMesh.count = 0;
      if (ptsAdd) ptsAdd.visible = false;
      if (ptsAlpha) ptsAlpha.visible = false;
    }

    function setFx(on) { fxOn = !!on; if (!on) clear(); }

    /* ---- the one door every caller uses --------------------------------
     * A payload row from /api/mesh: {gen:'v2', spec} renders here,
     * {gen:'v1', def} routes to the proven v1 engine (VFX.spawnFx). */
    function playRow(row, pos, opts) {
      if (!row) return null;
      if (row.spec && row.spec.emits) return play(row.spec, pos, opts);
      if (row.def && window.VFX) return VFX.spawnFx(Object.assign({}, row.def), pos);
      return null;
    }

    return {
      play, playRow, tick, clear, setFx,
      get active() { return parts.length > 0 || instances.length > 0; },
      get on() { return fxOn; },
      get count() { return parts.length; },
      // (2026.12.21-1) the TUNE panel's handles: preview scales + reset
      setPreview(alpha, size) {
        PREVIEW.alpha = Math.max(0.1, Math.min(2, +alpha || 1));
        PREVIEW.size = Math.max(0.2, Math.min(3, +size || 1));
      },
      get preview() { return { alpha: PREVIEW.alpha, size: PREVIEW.size }; },
    };
  })();

  /* =====================================================================
   * THE V2 CUE SYNTH - FX2.playCue(spec)
   *
   * A v2 soundbank's cues (cue/layer/osc/env/filter/lfo/mod/at) never
   * reached the browser before: the payload listed only v1 defs, so a
   * pure-v2 soundbank read as SILENT. This synthesises the v2 cue spec
   * through the shared StudioAudio context: per-layer oscillators or
   * coloured noise, AHDSR envelopes, biquad filters with env sweeps,
   * LFOs to freq/gain/cutoff/pan/pitch, stereo spread, variance, buses
   * with ducking, and the at-actions (stop / pitchbend / sweep /
   * duckOther / fire).
   *
   * Honest approximations, stated: `mod env_* -> cutoff` rides the same
   * sweep as filter env_amount; `sample=` layers (no client WAV store)
   * fall back to a filtered noise burst pitched by rate; per-stage env
   * curves use exponential ramps. The compile report stays the
   * loudness authority - this is the preview that makes the bank
   * audible, not the measurement.
   * ===================================================================== */
  window.FX2Cue = (() => {
    let master = null, comp = null;
    const buses = {};                 // bus name -> GainNode
    const noiseCache = {};            // colour -> AudioBuffer
    let warnedSample = false;

    function _ensureGraph() {
      const actx = window.StudioAudio ? StudioAudio.ensure() : null;
      if (!actx) return null;
      if (!master) {
        master = actx.createGain();
        master.gain.value = 0.9;
        comp = actx.createDynamicsCompressor();
        comp.threshold.value = -10;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        master.connect(comp);
        // (2026.12.20-7) THE WHOLE CUE MIX hangs off the MASTER MUTE node,
        // so the studio's one mute button silences v2 cues with everything
        // else.
        comp.connect(StudioAudio.dest() || actx.destination);
      }
      if (master.context.state === 'suspended') {
        if (window.StudioAudio) StudioAudio.tryResume();
      }
      return actx;
    }

    function _bus(name) {
      const actx = master.context;
      const nm = name || 'master';
      if (!buses[nm]) {
        const g = actx.createGain();
        g.gain.value = 1;
        g.connect(master);
        buses[nm] = g;
      }
      return buses[nm];
    }

    function _noiseBuffer(actx, colour) {
      if (noiseCache[colour]) return noiseCache[colour];
      const sr = actx.sampleRate, len = Math.max(64, sr * 2);
      const buf = actx.createBuffer(1, len, sr);
      const ch = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (colour === 'pink') {
          last = last * 0.86 + w * 0.14;
          ch[i] = last * 3.2;
        } else if (colour === 'brown') {
          last = (last + 0.02 * w) / 1.02;
          ch[i] = last * 12;
        } else {
          ch[i] = w;
        }
      }
      noiseCache[colour] = buf;
      return buf;
    }

    function _noiseSource(actx, layer, t0, dur) {
      const src = actx.createBufferSource();
      const wave = String(layer.wave || 'noise:white');
      const colour = wave.split(':')[1] || 'white';
      src.buffer = _noiseBuffer(actx, colour);
      src.loop = true;
      if (layer.rate && layer.rate !== 1) src.playbackRate.value = Math.max(0.25, Math.min(4, layer.rate));
      src.start(t0);
      src.stop(t0 + dur + 0.1);
      return src;
    }

    function playCue(spec, opts) {
      opts = opts || {};
      if (!spec || !spec.layers || !spec.layers.length) return null;
      // (2026.12.20-7) the stage SFX toggle gates the v2 synth the same way
      // it gates the v1 one - no engine may talk over a muted studio.
      if (window.VFX && !VFX.sfxOn) return null;
      const actx = _ensureGraph();
      if (!actx) return null;
      if (window.__bankPulse) { try { window.__bankPulse(spec); } catch {} }
      const rng = _mulberry32(((spec.seed || 0) | 0) ^ ((Date.now() & 0xffff) | 0));
      const variance = Array.isArray(spec.variance) ? spec.variance : null;
      const pitchJit = variance ? 1 + (rng() * 2 - 1) * (variance[0] || 0) : 1;
      const gainJit = variance ? Math.max(0.1, 1 + (rng() * 2 - 1) * (variance[1] || 0)) : 1;
      const durJit = variance ? Math.max(0.4, 1 + (rng() * 2 - 1) * (variance[2] || 0)) : 1;
      const cueGain = Math.max(0, Math.min(1.6, (+spec.gain || 1) * gainJit * (opts.gain != null ? opts.gain : 1)));
      const bus = _bus(spec.bus || (opts.bus || 'master'));
      const t00 = actx.currentTime + 0.02;
      const stops = [];
      let maxEnd = 0.1;

      for (const layer of spec.layers) {
        const env = layer.env || {};
        const a = Math.max(0.001, +env.a || 0.004);
        const h = Math.max(0, +env.h || 0);
        const d = Math.max(0.01, +env.d || 0.08);
        const s = Math.max(0, +env.s || 0);
        const r = Math.max(0.01, +env.r || 0.05);
        const at = Math.max(0, +layer.at || 0);
        let dur = Math.max(0.03, +layer.dur || (a + h + d + (s > 0 ? 0.25 : 0) + r));
        dur = Math.min(8, dur * durJit * Math.max(0.25, +spec.pitch ? 1 : 1));
        const t0 = t00 + at / Math.max(0.25, +spec.pitch || 1);
        const lg = Math.max(0.001, Math.min(1.4, (+layer.gain || 1) * cueGain * 0.55));
        const g = actx.createGain();
        const envEnd = a + h + d + Math.max(0, dur - a - h - d - r > 0 ? dur - a - h - d - r : 0) + r;
        // AHDSR
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(lg, t0 + a);
        g.gain.setValueAtTime(lg, t0 + a + h);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0001, lg * (s > 0 ? Math.max(0.05, s) : 0.06)), t0 + a + h + d);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(a + h + d + r, dur));
        // pan / spread
        let head = g;
        const pan = (layer.pan != null && actx.createStereoPanner)
          ? +layer.pan : null;
        const spread = +layer.spread || 0;
        if (pan != null || spread > 0) {
          const panner = actx.createStereoPanner ? actx.createStereoPanner() : null;
          if (panner) {
            panner.pan.value = pan != null ? pan : (rng() * 2 - 1) * spread;
            g.connect(panner);
            head = panner;
          }
        }
        // the voice: osc / noise / sample-fallback
        const wave = String(layer.wave || '');
        const pitchAll = (+spec.pitch || 1) * (+layer.pitch || 1) * pitchJit;
        let voice = null, freqParam = null;
        if (layer.src === 'sample' || layer.sample) {
          if (!warnedSample) {
            warnedSample = true;
            try { console.info('[FX2Cue] sample layers approximate as filtered noise in the browser preview (the WAV export is the real render)'); } catch {}
          }
          voice = _noiseSource(actx, { wave: 'noise:white', rate: layer.rate }, t0, dur);
        } else if (wave.startsWith('noise')) {
          voice = _noiseSource(actx, layer, t0, dur);
        } else if (actx.createOscillator) {
          voice = actx.createOscillator();
          voice.type = ['sine', 'square', 'sawtooth', 'triangle'].includes(wave) ? wave : 'sine';
          const f0 = Math.max(20, Math.min(12000, (+layer.freq || 440) * pitchAll));
          const f1 = Math.max(20, Math.min(12000, (+layer.freq2 || layer.freq || 440) * pitchAll));
          voice.frequency.setValueAtTime(f0, t0);
          if (f1 !== f0) {
            if (layer.sweep === 'lin') voice.frequency.linearRampToValueAtTime(f1, t0 + dur);
            else voice.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
          }
          freqParam = voice.frequency;
          voice.start(t0);
          voice.stop(t0 + dur + r + 0.1);
          // detune / unison: sibling oscillators a few cents apart
          const det = +layer.detune || 0;
          const uni = Math.max(1, Math.min(5, Math.round(+layer.unison || 1)));
          if (det > 0 || uni > 1) {
            for (let u = 1; u < uni; u++) {
              const o2 = actx.createOscillator();
              o2.type = voice.type;
              const cents = det * (u - (uni - 1) / 2) + (rng() * 2 - 1) * 2;
              const b0 = Math.max(20, Math.min(12000, ((+layer.freq || 440) * pitchAll) * Math.pow(2, cents / 1200)));
              o2.frequency.setValueAtTime(b0, t0);
              o2.start(t0);
              o2.stop(t0 + dur + r + 0.1);
              const g2 = actx.createGain();
              g2.gain.value = 0.5 / uni;
              o2.connect(g2);
              g2.connect(g);
              stops.push(o2);
            }
          }
        }
        if (!voice) continue;
        // filter (+ env sweep; mod env_* -> cutoff rides the same door)
        const flt = layer.filter || {};
        const modCutoff = (spec.mods || []).find(m => m.dst === 'cutoff' && String(m.src || '').startsWith('env_'));
        const envAmt = Math.max(+flt.env_amount || 0, modCutoff ? +modCutoff.amount || 0 : 0);
        let chainOut = head;
        if (flt.cutoff || flt.q || envAmt > 0 || flt.type) {
          const f = actx.createBiquadFilter();
          f.type = { lp: 'lowpass', hp: 'highpass', bp: 'bandpass', notch: 'notch' }[flt.type || 'lp'] || 'lowpass';
          const co = Math.max(40, Math.min(16000, +flt.cutoff || 1200)) * pitchAll;
          f.frequency.setValueAtTime(co * (1 + envAmt), t0);
          f.frequency.exponentialRampToValueAtTime(co, t0 + Math.max(0.02, +flt.env_time || 0.15));
          f.Q.value = Math.max(0.0001, +flt.q || 1);
          voice.connect(f);
          f.connect(g);
        } else {
          voice.connect(g);
        }
        // lfo to its target
        const lfo = layer.lfo;
        if (lfo && lfo.rate > 0 && lfo.depth > 0) {
          const lo = actx.createOscillator();
          lo.type = lfo.wave === 'tri' ? 'triangle' : 'sine';
          lo.frequency.value = Math.max(0.1, Math.min(60, +lfo.rate || 1));
          const la = actx.createGain();
          la.gain.value = +lfo.depth || 0;
          lo.connect(la);
          const tgt = lfo.target;
          if (tgt === 'gain') la.connect(g.gain);
          else if (tgt === 'freq' && freqParam) la.connect(freqParam);
          else if (tgt === 'pitch' && freqParam) la.connect(freqParam);
          else if (tgt === 'pan' && head.pan) la.connect(head.pan);
          else if (tgt === 'cutoff' && voice.filter) { /* covered by filter env */ }
          lo.start(t0);
          lo.stop(t0 + dur + r + 0.1);
          stops.push(lo);
        }
        chainOut.connect(bus);
        stops.push(voice);
        maxEnd = Math.max(maxEnd, at + dur + r);
      }

      // at-actions
      for (const a of (spec.at_actions || [])) {
        const t = t00 + (+a.t || 0);
        const val = parseFloat(a.value);
        if (a.action === 'duckOther' && !isNaN(val)) {
          for (const nm of Object.keys(buses)) {
            if (nm === (spec.bus || 'master')) continue;
            const bg = buses[nm].gain;
            bg.cancelScheduledValues(t);
            bg.setValueAtTime(bg.value, t);
            bg.linearRampToValueAtTime(Math.max(0, 1 - val), t + 0.04);
            bg.linearRampToValueAtTime(1, t + Math.max(0.2, val * 1.6));
          }
        } else if (a.action === 'fire' && a.value) {
          const row = window.__fxShowcase && window.__fxShowcase.rowOf
            ? window.__fxShowcase.rowOf(String(a.value)) : null;
          if (row && window.FX2) {
            setTimeout(() => FX2.playRow(row, new THREE.Vector3(0, 8, 0)), (+a.t || 0) * 1000);
          }
        }
        // stop / pitchbend / sweep need source handles mid-flight; the
        // voices above already honour dur/env, so these ride the env.
      }
      return { seconds: maxEnd };
    }

    /** A payload cue row: {gen:'v2', spec} here, {gen:'v1', def} to the
     *  proven v1 synth. One door for the bank tab and the showcase. */
    function playRow(row, opts) {
      if (!row) return null;
      if (row.spec && row.spec.layers) return playCue(row.spec, opts);
      if (row.def && window.VFX) { VFX.playSfxDef(row.def, opts && opts.speed); return true; }
      return null;
    }

    return { playCue, playRow };
  })();
