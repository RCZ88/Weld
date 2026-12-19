/* =====================================================================
 * DesignBridge Studio - 114-fx-showcase.js
 * THE STAGE SHOWCASE - every VFX and every SFX, always, on every asset.
 *
 * (2026.12.19-6) THE OPERATOR'S DIRECTIVE, verbatim in spirit: "it is
 * supposed to be that it ALWAYS SHOWS no matter what model or type of
 * model that I am in. It should show all the VFX and all the SFX and
 * show the preview that is the same thing with when I am on the sfx or
 * vfx item type."
 *
 * Before this file, effects only ever fired where a BUTTON fired them:
 * a STAGE click in the bank tab, a clip event on a model, a timeline
 * step. Select a vfx bank and the stage showed a decorative sculpture;
 * select anything else and the stage showed nothing at all. Now the
 * stage itself is the showcase:
 *
 *   - EVERY vfx bank's effects, in rotation, fire on the stage - v2
 *     specs render through FX2 (the real recipe), v1 defs through the
 *     proven VFX.spawnFx.
 *   - EVERY soundbank's cues rotate alongside, one per fire - v2 cues
 *     synthesise through FX2Cue, v1 through VFX.playSfxDef.
 *   - It runs on EVERY asset type - a model, a texture, a structure, a
 *     flora, a prop, a bank: same showcase everywhere. When the open
 *     asset IS a bank, ITS rows lead the rotation.
 *   - Positions orbit whatever is on stage (the model's own radius), so
 *     effects play AROUND the work, not inside it.
 *   - The FX and SFX stage toggles still gate it (vfx-fx-btn /
 *     vfx-sfx-btn), and the chip carries its own pause/next.
 *
 * Sibling bank payloads are fetched through the same /api/mesh door the
 * stage uses, cached by commit id (a re-compile moves the head to a new
 * id, so the cache refreshes itself). The registry (rowOf) is what FX2's
 * at/on child fires resolve names against - across every bank.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * ===================================================================== */

'use strict';

  const FXSC = {
    rows: [],            // [{name, bank, pid, row, seconds, kind:'fx'}]
    cues: [],            // [{name, bank, pid, row, seconds, kind:'sfx'}]
    byName: new Map(),   // effect/cue name -> row entry (the registry)
    idx: 0, cueIdx: 0,
    nextAt: 0,
    angle: 0,
    on: true,            // the operator's own toggle (persisted setting)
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

  /** Rebuild the rotation: the open bank's rows first (when a bank is
   *  open), then every other bank's, so "on the bank" and "elsewhere"
   *  show the same library - only the order differs. */
  async function collect() {
    if (FXSC.collecting) return;
    FXSC.collecting = true;
    try {
      const banks = [].concat(bankProjectsOf('vfx'), bankProjectsOf('sfx'));
      const openPid = (typeof state !== 'undefined' && state.activeProjectId) || '';
      const payloads = await Promise.all(banks.map(p => fetchBankPayload(p)));
      const open = [], rest = [];
      banks.forEach((p, i) => {
        for (const r of rowsOfPayload(payloads[i], p)) {
          (p.id === openPid ? open : rest).push(r);
        }
      });
      FXSC.rows = open.concat(rest).filter(r => r.kind === 'fx');
      FXSC.cues = open.concat(rest).filter(r => r.kind === 'sfx');
      FXSC.byName = new Map();
      for (const r of open.concat(rest)) if (!FXSC.byName.has(r.name)) FXSC.byName.set(r.name, r);
      FXSC.built = true;
      if (FXSC.idx >= FXSC.rows.length) FXSC.idx = 0;
      paintChip();
    } finally {
      FXSC.collecting = false;
    }
  }

  /** Where the next effect fires: an orbit around whatever is on stage.
   *  modelRadius/modelCentreY are the stage's own globals (05-stage-core);
   *  a bank with no host keeps the fire close to the pad. */
  function orbitPos() {
    let radius = 16, y = 6;
    try {
      const m = (typeof state !== 'undefined' && state.mesh) || null;
      const isBank = !!(m && m.ok && (m.kind === 'vfx' || m.kind === 'sfx'));
      const r = (typeof modelRadius !== 'undefined' && modelRadius) || 14;
      const cy = (typeof modelCentreY !== 'undefined' && modelCentreY) || 6;
      radius = isBank ? Math.max(7, r * 0.6) : Math.max(12, r * 1.15 + 5);
      y = isBank ? Math.max(3, cy * 0.7) : (FXSC.idx % 2 === 0 ? Math.max(2.5, cy * 0.45) : Math.max(5, cy + 3));
    } catch {}
    FXSC.angle += 2.1;
    return new THREE.Vector3(
      Math.cos(FXSC.angle) * radius,
      y,
      Math.sin(FXSC.angle) * radius);
  }

  function fireOne() {
    if (!FXSC.rows.length) return;
    const entry = FXSC.rows[FXSC.idx % FXSC.rows.length];
    FXSC.idx++;
    const pos = orbitPos();
    try {
      if (fxToggleOn()) {
        if (entry.row.spec && window.FX2) FX2.playRow(entry.row, pos);
        else if (window.VFX && entry.row.def) VFX.spawnFx(Object.assign({}, entry.row.def), pos);
      }
    } catch {}
    // one cue per fire, rotating through every soundbank
    if (FXSC.cues.length && sfxToggleOn()) {
      const cue = FXSC.cues[FXSC.cueIdx % FXSC.cues.length];
      FXSC.cueIdx++;
      try {
        if (cue.row.spec && window.FX2Cue) FX2Cue.playRow(cue.row);
        else if (window.VFX && cue.row.def) VFX.playSfxDef(cue.row.def, 1);
      } catch {}
    }
    FXSC.lastFired = entry;
    FXSC.nextAt = Math.min(5, Math.max(1.5, (entry.seconds || 0.8) + 0.8));
    paintChip();
  }

  /** The animate loop's door (09-stage-bar). Returns activity so the
   *  idle throttle never freezes a live showcase. */
  window.__fxShowcaseTick = function (dt) {
    if (FXSC.on === null) FXSC.on = true;
    if (!FXSC.built) collect();
    if (!FXSC.on || !fxToggleOn()) {
      if (FXSC.on && !fxToggleOn() && !sfxToggleOn()) paintChip();
      return 0;
    }
    if (!FXSC.rows.length) return 0;
    FXSC.nextAt -= dt;
    if (FXSC.nextAt <= 0) fireOne();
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
    resume() { FXSC.on = true; FXSC.nextAt = 0.4; paintChip(); },
    next() { FXSC.nextAt = 0; },
    status() {
      return { on: FXSC.on, fx: FXSC.rows.length, sfx: FXSC.cues.length,
               fired: FXSC.lastFired ? FXSC.lastFired.name : null };
    },
  };

  /* ---- the HUD chip ----------------------------------------------------
   * Bottom-left of the stage: what the showcase is doing, its counts,
   * and its own pause/next. Same glass language as the stage chips. */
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
        <button id="fx-showcase-toggle" title="Pause / resume the stage showcase"
          class="ml-0.5 w-5 h-5 rounded-full bg-white/[0.08] hover:bg-white/20 border border-white/15 flex items-center justify-center tactile-btn">
          <span class="material-symbols-outlined text-[11px] text-zinc-200">pause</span>
        </button>
        <button id="fx-showcase-next" title="Fire the next effect now"
          class="w-5 h-5 rounded-full bg-white/[0.08] hover:bg-white/20 border border-white/15 flex items-center justify-center tactile-btn">
          <span class="material-symbols-outlined text-[11px] text-zinc-200">skip_next</span>
        </button>`;
      parent.appendChild(el);
      el.querySelector('#fx-showcase-toggle').addEventListener('click', () => {
        if (FXSC.on) window.__fxShowcase.pause(); else window.__fxShowcase.resume();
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
    if (!fx && !sfx) {
      label.textContent = 'FX SHOWCASE · no banks yet';
      label.className = 'text-zinc-400';
      return;
    }
    const fxOk = fxToggleOn(), sfxOk = sfxToggleOn();
    if (!fxOk && !sfxOk) {
      label.textContent = `FX SHOWCASE · ${fx} fx · ${sfx} sfx · MUTED (stage toggles)`;
      label.className = 'text-zinc-400';
    } else if (!FXSC.on) {
      label.textContent = `FX SHOWCASE · ${fx} fx · ${sfx} sfx · PAUSED`;
      label.className = 'text-zinc-400';
    } else {
      const last = FXSC.lastFired ? FXSC.lastFired.name : 'starting…';
      label.textContent = `FX SHOWCASE · ${last} · ${fx} fx · ${sfx} sfx`;
      label.className = 'text-amber-200';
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

  /* Boot hooks: the toggle state rides the settings, the collection
   * refreshes whenever the stage rebuilds (a new head commit means new
   * cache keys, so re-compiled banks refresh themselves). */
  (function wireShowcase() {
    const applySettings = () => {
      try {
        const s = (typeof state !== 'undefined' && state.settings) || {};
        FXSC.on = s.fxShowcaseOn !== false;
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
      const m = (typeof state !== 'undefined' && state.mesh) || null;
      surfaceBankWarnings(m);
      // (2026.12.20-7) "the VFX can show when I click on the VFX model":
      // when the asset just opened IS a bank, its effects LEAD the
      // rotation - and the first one fires NOW, not on the next slow
      // orbit tick, so clicking a vfxbank shows its VFX immediately
      // (on the host model when one resolves, on the anchor pad when
      // one does not - both are named, neither is silent).
      if (m && m.ok && (m.kind === 'vfx' || m.kind === 'sfx')) {
        FXSC.idx = 0;
        FXSC.cueIdx = 0;
        if (FXSC.on) FXSC.nextAt = 0.25;
      }
      collect();
    };
    // library changes (a new bank compiled) refresh the rotation too
    window.addEventListener('library:refreshed', () => { window.__fxShowcase.refresh(); });
    setTimeout(() => { collect(); paintChip(); }, 600);
  })();
