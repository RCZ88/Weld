/* =====================================================================
 * DesignBridge Studio - 114-fx-showcase.js
 * THE STAGE SHOWCASE - the registry, and play ONLY by consent.
 *
 * (2026.12.20-8) THE CONSENT LAW. The operator's directive, verbatim in
 * spirit: "the VFX were CONSTANTLY on, switching through all of the vfx
 * without my consent on all the different models. It just doesn't stop.
 * The sfx must only play when it's on an animation of a specific model
 * that is appointed - the ones that actually show the animation, which
 * is the animation type itself."
 *
 * The (2026.12.19-6) build answered an older "it always shows" request
 * with a stage-wide rotisserie: every bank's every effect fired on every
 * asset type, forever, on a 1.5-5s timer, default ON. That is exactly
 * what the operator now refuses. This file is rebuilt around one law:
 *
 *   NOTHING fires on the stage by itself.
 *
 *   - Opening a VFX/SFX bank fires ITS OWN first effect ONCE - that is
 *     the click's own feedback ("clicking a VFX model shows the actual
 *     VFX"), anchored on the bank's appointed showcase socket/host when
 *     one resolves. Then it stops. No rotation, no siblings.
 *   - The chip's NEXT fires the open bank's next effect - one click,
 *     one effect.
 *   - The chip's PLAY starts an ambient rotation of THE OPEN BANK'S OWN
 *     rows only (never the other banks', never on a model), on its
 *     showcase host when one is loaded. It is OFF unless the operator
 *     starts it, it stops itself the moment the open asset stops being
 *     a bank, and it never plays SFX.
 *   - SFX never plays by itself anywhere: cues sound from the bank
 *     transport (102-bank-tab.js) and from the appointed model's
 *     animation events (05-stage-core.js advanceEvents -> VFX.fireEvent)
 *     - "the animation type itself".
 *   - A model/texture/structure/flora on stage shows NO ambient
 *     effects at all; its own fx= definitions fire on its animation
 *     events exactly as always.
 *
 * What STAYS from every earlier round: the REGISTRY. FX2's at/on child
 * fires resolve effect names against `__fxShowcase.rowOf` across every
 * bank, sibling bank payloads are fetched through the same /api/mesh
 * door (cached by commit id), and the (2026.12.20-7) named
 * missing-dependency warnings still ride the error center.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const FXSC = {
    rows: [],            // [{name, bank, pid, row, seconds, kind:'fx'}]
    cues: [],            // [{name, bank, pid, row, seconds, kind:'sfx'}]
    byName: new Map(),   // effect/cue name -> row entry (the registry)
    idx: 0,
    nextAt: 0,
    angle: 0,
    on: false,           // the ambient rotation, STARTED BY THE OPERATOR only
    built: false,
    collecting: false,
    cache: new Map(),    // pid|cid -> payload (bank head meshes)
    lastFired: null,
  };

  function fxToggleOn() {
    // VFX's public API exposes fxOn (not `on`) - the stage FX button gate.
    return !!(window.VFX && (VFX.fxOn !== false));
  }
  function sfxToggleOn() {
    // VFX.setSfx gates the v1 synth; FX2Cue reads the same door.
    return !!(window.VFX && (VFX.sfxOn !== false));
  }

  function bankProjectsOf(kind) {
    return Object.values((typeof state !== 'undefined' && state.projects) || {})
      .filter(p => (typeof resolvedTrack === 'function' ? resolvedTrack(p) : p.track) === kind)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  function _scHeadCommit(p) {
    try { return (p.commits || [])[0] || null; } catch { return null; }
  }

  async function fetchBankPayload(p) {
    const head = _scHeadCommit(p);
    if (!head || !head.id) return null;
    const key = p.id + '|' + head.id;
    if (FXSC.cache.has(key)) return FXSC.cache.get(key);
    FXSC.cache.set(key, null);          // in-flight marker
    try {
      const ex = await apiCall('/api/mesh/' + encodeURIComponent(p.id)
        + '/' + encodeURIComponent(head.id));
      const val = (ex && ex.ok && (ex.kind === 'vfx' || ex.kind === 'sfx')) ? ex : null;
      FXSC.cache.set(key, val);
      return val;
    } catch {
      FXSC.cache.set(key, null);
      return null;
    }
  }

  /** Rows off one payload, tagged with the bank they came from. */
  function rowsOfPayload(m, p) {
    const out = [];
    if (!m) return out;
    const label = m.bank || p.name || p.id;
    for (const e of (m.effects || [])) {
      out.push({ name: e.name, bank: label, pid: p.id, row: e,
                 seconds: e.seconds || 0.8, kind: 'fx' });
    }
    for (const c of (m.cues || [])) {
      out.push({ name: c.name, bank: label, pid: p.id, row: c,
                 seconds: c.seconds || 0.5, kind: 'sfx' });
    }
    return out;
  }

  /** Rebuild the REGISTRY (every bank's rows, for name resolution and
   *  the counts). Building the registry plays nothing - collection is
   *  not consent. */
  async function collect() {
    if (FXSC.collecting) return;
    FXSC.collecting = true;
    try {
      const banks = [].concat(bankProjectsOf('vfx'), bankProjectsOf('sfx'));
      const payloads = await Promise.all(banks.map(p => fetchBankPayload(p)));
      const all = [];
      banks.forEach((p, i) => {
        for (const r of rowsOfPayload(payloads[i], p)) all.push(r);
      });
      FXSC.rows = all.filter(r => r.kind === 'fx');
      FXSC.cues = all.filter(r => r.kind === 'sfx');
      FXSC.byName = new Map();
      for (const r of all) if (!FXSC.byName.has(r.name)) FXSC.byName.set(r.name, r);
      FXSC.built = true;
      if (FXSC.idx >= ownRows().length) FXSC.idx = 0;
      paintChip();
    } finally {
      FXSC.collecting = false;
    }
  }

  /** Is the OPEN asset a bank? The only thing that may ever fire. */
  function openBank() {
    const m = (typeof state !== 'undefined' && state.mesh) || null;
    return (m && m.ok && (m.kind === 'vfx' || m.kind === 'sfx')) ? m : null;
  }

  /** The open bank's OWN rows - the only rows the chip will ever fire.
   *  The registry is authoritative once built; on the FIRST open (the
   *  async collect still in flight) the open payload itself carries the
   *  bank's rows, so the preview never silently fires nothing. */
  function openBankEntries() {
    const m = openBank();
    if (!m) return [];
    const pid = (typeof state !== 'undefined' && state.activeProjectId) || '';
    const fromRegistry = FXSC.rows.filter(r => r.pid === pid);
    if (fromRegistry.length) return fromRegistry;
    const out = [];
    for (const e of (m.effects || [])) {
      out.push({ name: e.name, bank: m.bank || pid, pid, row: e,
                 seconds: e.seconds || 0.8, kind: 'fx' });
    }
    return out;
  }
  function ownRows() { return openBankEntries(); }

  /** WHERE an effect fires: the bank's appointed showcase socket on the
   *  loaded host rig, else the host's centre, else the orbit fallback.
   *  Same anchoring law as the bank transport (102-bank-tab.js). */
  function showcaseAnchor() {
    const m = openBank();
    const host = window.__bankHost;
    if (m && host && m.socket) {
      try {
        const sockets = (host.payload && host.payload.sockets) || {};
        const sk = sockets[m.socket];
        const sub = (typeof boneSubs !== 'undefined' && boneSubs)
          ? boneSubs[sk ? sk.bone : m.socket] : null;
        if (sub) {
          const wp = new THREE.Vector3();
          sub.getWorldPosition(wp);
          if (sk && sk.offset)
            wp.add(new THREE.Vector3(sk.offset[0], sk.offset[1], sk.offset[2]));
          return wp;
        }
      } catch {}
    }
    if (m && !host) return orbitPos();      // a bank with no host: the pad
    if (m) return orbitPos();
    return orbitPos();
  }

  /** The fallback orbit - kept for a bank with no host rig. A MODEL on
   *  stage never gets here: nothing fires without a bank open. */
  function orbitPos() {
    let radius = 16, y = 6;
    try {
      const m = openBank();
      const r = (typeof modelRadius !== 'undefined' && modelRadius) || 14;
      const cy = (typeof modelCentreY !== 'undefined' && modelCentreY) || 6;
      radius = m ? Math.max(7, r * 0.6) : Math.max(12, r * 1.15 + 5);
      y = m ? Math.max(3, cy * 0.7) : (FXSC.idx % 2 === 0 ? Math.max(2.5, cy * 0.45) : Math.max(5, cy + 3));
    } catch {}
    FXSC.angle += 2.1;
    return new THREE.Vector3(
      Math.cos(FXSC.angle) * radius,
      y,
      Math.sin(FXSC.angle) * radius);
  }

  /** Fire ONE effect of the OPEN BANK - the one-shot every consent path
   *  funnels through. Returns the fired entry (or null). */
  function fireOwn(idx) {
    const rows = ownRows();
    if (!rows.length) return null;
    const entry = rows[idx % rows.length];
    FXSC.idx = (idx % rows.length) + 1;
    if (!fxToggleOn()) { FXSC.lastFired = entry; paintChip(); return entry; }
    const pos = showcaseAnchor();
    try {
      if (entry.row.spec && window.FX2) FX2.playRow(entry.row, pos);
      else if (window.VFX && entry.row.def) VFX.spawnFx(Object.assign({}, entry.row.def), pos);
    } catch {}
    FXSC.lastFired = entry;
    paintChip();
    return entry;
  }

  /** The animate loop's door (09-stage-bar.js). The ONLY thing that runs
   *  on its own here is the operator-started rotation of the OPEN bank.
   *  Returns activity so the idle throttle never freezes it. */
  window.__fxShowcaseTick = function (dt) {
    if (!FXSC.built) collect();
    if (!FXSC.on) return 0;
    if (!openBank()) { FXSC.on = false; paintChip(); return 0; }
    if (!fxToggleOn()) { FXSC.on = false; paintChip(); return 0; }
    const rows = ownRows();
    if (!rows.length) return 0;
    FXSC.nextAt -= dt;
    if (FXSC.nextAt <= 0) {
      const entry = fireOwn(FXSC.idx);
      // the open bank's own pace - its effects' seconds, never a sibling's
      FXSC.nextAt = Math.min(5, Math.max(1.5, ((entry && entry.seconds) || 0.8) + 0.8));
    }
    return 1;
  };

  /** The registry FX2's at/on child fires resolve against. */
  window.__fxShowcase = {
    rowOf(name) { return FXSC.byName.get(String(name)) || null; },
    specOf(name) {
      const r = FXSC.byName.get(String(name));
      return (r && r.row && r.row.spec) || null;
    },
    fireRow(name, pos, opts) {
      const r = FXSC.byName.get(String(name));
      if (!r) return false;
      if (r.row.spec && window.FX2) { FX2.playRow(r.row, pos, opts); return true; }
      if (r.row.def && window.VFX) { VFX.spawnFx(Object.assign({}, r.row.def), pos); return true; }
      return false;
    },
    refresh() { FXSC.built = false; collect(); },
    counts() { return { fx: FXSC.rows.length, sfx: FXSC.cues.length }; },
    get running() { return FXSC.on; },
    pause() { FXSC.on = false; paintChip(); },
    /** Starting the rotation is explicit consent; it also demands a bank. */
    resume() {
      if (!openBank()) { paintChip(); return; }
      FXSC.on = true;
      FXSC.nextAt = 0.4;
      paintChip();
    },
    /** One click, one effect - the open bank's next row. */
    next() {
      if (!openBank()) { paintChip(); return null; }
      return fireOwn(FXSC.idx);
    },
    /** The bank-open one-shot: the FIRST effect of the bank the operator
     *  just clicked, once, at its appointed anchor. */
    preview() {
      if (!openBank()) return null;
      FXSC.idx = 0;
      return fireOwn(0);
    },
    status() {
      const own = ownRows().length;
      return { on: FXSC.on, fx: FXSC.rows.length, sfx: FXSC.cues.length,
               openBankFx: own, bankOpen: !!openBank(),
               fired: FXSC.lastFired ? FXSC.lastFired.name : null };
    },
  };

  /* ---- the HUD chip ----------------------------------------------------
   * Bottom-left of the stage: the library counts, what the open bank's
   * own rows are, and the two consent buttons (PLAY = start/stop the
   * open bank's rotation, NEXT = fire one now). Same glass language as
   * the stage chips. */
  function chipEl() {
    let el = document.getElementById('fx-showcase-chip');
    if (!el) {
      const host = document.getElementById('stage-loading');
      const parent = host && host.parentElement;
      if (!parent) return null;
      el = document.createElement('div');
      el.id = 'fx-showcase-chip';
      el.className = 'absolute bottom-8 left-3 z-10 flex items-center gap-1.5 px-2 py-1 rounded-full glass-pod-panel font-mono text-[9px] font-bold pointer-events-auto select-none';
      el.innerHTML = `
        <span class="material-symbols-outlined text-[12px] text-amber-300">flare</span>
        <span id="fx-showcase-label" class="text-amber-200">FX SHOWCASE</span>
        <button id="fx-showcase-toggle" title="Play / stop the OPEN bank's own rotation (nothing fires by itself)"
          class="ml-0.5 w-5 h-5 rounded-full bg-white/[0.08] hover:bg-white/20 border border-white/15 flex items-center justify-center tactile-btn">
          <span class="material-symbols-outlined text-[11px] text-zinc-200">play_arrow</span>
        </button>
        <button id="fx-showcase-next" title="Fire the open bank's next effect now (one click, one effect)"
          class="w-5 h-5 rounded-full bg-white/[0.08] hover:bg-white/20 border border-white/15 flex items-center justify-center tactile-btn">
          <span class="material-symbols-outlined text-[11px] text-zinc-200">skip_next</span>
        </button>`;
      parent.appendChild(el);
      el.querySelector('#fx-showcase-toggle').addEventListener('click', () => {
        if (FXSC.on) window.__fxShowcase.pause();
        else window.__fxShowcase.resume();
        // explicit operator choice - the ONLY writer of the setting
        try { syncSettings({ fxShowcaseOn: FXSC.on }); } catch {}
      });
      el.querySelector('#fx-showcase-next').addEventListener('click', () => {
        window.__fxShowcase.next();
      });
    }
    return el;
  }

  function paintChip() {
    const el = chipEl();
    if (!el) return;
    const label = el.querySelector('#fx-showcase-label');
    const icon = el.querySelector('#fx-showcase-toggle .material-symbols-outlined');
    if (!label) return;
    const { fx, sfx } = window.__fxShowcase.counts();
    const m = openBank();
    const own = ownRows().length;
    if (!fx && !sfx) {
      label.textContent = 'FX SHOWCASE · no banks yet';
      label.className = 'text-zinc-400';
      if (icon) icon.textContent = 'play_arrow';
      return;
    }
    const bankBit = m
      ? `${(m.bank || '').toUpperCase()} · ${own} fx of its own`
      : 'no bank open — effects fire on their bank, its transport, or its appointed model\u2019s animation';
    if (FXSC.on) {
      const last = FXSC.lastFired ? FXSC.lastFired.name : 'starting…';
      label.textContent = `FX SHOWCASE · ROTATING ${last} · ${bankBit}`;
      label.className = 'text-amber-200';
    } else {
      label.textContent = `FX SHOWCASE · idle · ${bankBit} · ${fx} fx · ${sfx} sfx in the library`;
      label.className = 'text-zinc-400';
    }
    if (icon) icon.textContent = FXSC.on ? 'pause' : 'play_arrow';
  }

  /* (2026.12.20-7) THE NAMED WARNINGS RIDE THE ERROR CENTER. The bank
   * payload now carries `missing` (the server named every showcase
   * model/socket/flipbook sheet the batch did not ship) and, for a
   * partially-compiled bank, `compileErrors`. Both are surfaced ONCE per
   * bank: the viewport still renders every safe fallback (origin pins,
   * procedural smoke), and the operator is told exactly WHAT is missing
   * and HOW to ship it - no more silent stand-ins. */
  const _bankWarned = new Set();
  function surfaceBankWarnings(m) {
    try {
      if (!m || !m.ok) return;
      const bank = m.bank || m.name || 'bank';
      for (const w of (m.missing || [])) {
        const key = bank + ':' + (w.kind || '') + ':' + (w.name || '');
        if (_bankWarned.has(key)) continue;
        _bankWarned.add(key);
        if (window.errorCenter && window.errorCenter.report) {
          window.errorCenter.report({
            title: 'VFX BANK "' + bank + '" - missing ' + (w.kind || 'dependency')
                   + ' "' + (w.name || '?') + '"',
            detail: (w.effect ? 'referenced by effect "' + w.effect + '".\n' : '')
                   + (w.fix || 'The preview uses a safe fallback.'),
            tone: 'warn',
          });
        }
      }
      const errs = m.compileErrors || [];
      if (errs.length) {
        const key = bank + ':compileErrors';
        if (!_bankWarned.has(key)) {
          _bankWarned.add(key);
          if (window.errorCenter && window.errorCenter.report) {
            window.errorCenter.report({
              title: 'VFX BANK "' + bank + '" renders PARTIALLY - '
                     + errs.length + '+ compile error(s)',
              detail: 'The effects that parsed are on the stage; these are the '
                      + 'lines that did not:\n'
                      + errs.map(e => `line ${e.line || 0}: [${e.code || ''}] ${e.message || ''}`
                                    + (e.fix ? '\n           fix: ' + e.fix : '')).join('\n'),
              tone: 'warn',
            });
          }
        }
      }
    } catch {}
  }

  /* Boot hooks: the registry refreshes whenever the stage rebuilds (a new
   * head commit means new cache keys, so re-compiled banks refresh
   * themselves). THE STAGE ITSELF still fires nothing on a rebuild
   * except the bank-open one-shot - the click that opened the bank. */
  (function wireShowcase() {
    const applySettings = () => {
      try {
        const s = (typeof state !== 'undefined' && state.settings) || {};
        // (2026.12.20-8) DEFAULT OFF, explicit on only: the ambient
        // rotation is the operator's choice, never a fresh boot's.
        FXSC.on = s.fxShowcaseOn === true && !!openBank();
        paintChip();
      } catch {}
    };
    if (typeof state !== 'undefined' && state.settings && Object.keys(state.settings).length) {
      applySettings();
    } else {
      setTimeout(applySettings, 900);
    }
    // the stage rebuild door: 05-stage-core calls this after every build
    window.__fxShowcaseStageRebuilt = function () {
      const m = openBank();
      surfaceBankWarnings(m);
      if (m) {
        // (2026.12.20-8) Opening a bank is consent for ONE look at ITS
        // OWN first effect - at its appointed showcase socket/host when
        // one resolves, on the anchor pad when one does not. It never
        // starts a rotation, and it never touches another bank.
        FXSC.idx = 0;
        window.__fxShowcase.preview();
      } else {
        // a model / texture / structure / flora on stage: the law stops
        // the ambient rotation outright - effects belong to their bank,
        // its transport, or the appointed model's animation events.
        FXSC.on = false;
      }
      collect();
      // an EXPLICIT rotation survives a stage rebuild the operator
      // caused (recompiling the bank, checking out a revision): the
      // setting is true AND a bank is open, so the rotation continues.
      try {
        const s = (typeof state !== 'undefined' && state.settings) || {};
        if (s.fxShowcaseOn === true && m) { FXSC.on = true; FXSC.nextAt = 2.0; paintChip(); }
      } catch {}
    };
    // library changes (a new bank compiled) refresh the registry too
    window.addEventListener('library:refreshed', () => { window.__fxShowcase.refresh(); });
    setTimeout(() => { collect(); paintChip(); }, 600);
  })();
