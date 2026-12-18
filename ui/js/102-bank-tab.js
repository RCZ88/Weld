/* =====================================================================
 * DesignBridge Studio - 102-bank-tab.js
 * THE BANK INSPECTOR + THE BANK TRANSPORT BAR (2026.12.16-7)
 *
 * "The VFX BANK panel is mounted inside the bottom of the BUILD
 *  inspector tab below AIM AT ONE PART, leaving ~120px of height so 9
 *  of 10 effects are clipped off-screen."
 *
 * Two halves, one module:
 *
 *   THE BANK TAB - vfxbank and soundbank as full-height, internally
 *   scrollable lists in their own right-dock tab: a fixed header (PLAY
 *   ALL SEQ, PLAY STACKED, the export, prefix filter pills) and one
 *   expandable card per cue - play, loop, + STAGE pinning, inline
 *   parameter sliders. Compound groups render as their own cards with
 *   their layers and millisecond offsets. Auto-selects when a bank is
 *   the open asset.
 *
 *   THE TRANSPORT BAR - when a bank is on stage, the model console
 *   (VIEW / DISPLAY / LIGHT) yields the dock's left end to a playback
 *   transport: play / pause / loop, 0.25x slow motion, the SHOWCASE
 *   HOST picker (which model, which socket or bone, which clip - from
 *   the bank's own `showcase` directive, overridable live), trigger-on-
 *   anim-event, and the ACTIVE STAGE STACK of pinned cues. The showcase
 *   demo poses the host rig through the clip and fires the bank's cues
 *   at the event frames.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ---- the STAGE STACK + the transport's live state ------------------ */
  const BANK_STATE = {
    pinned: [],            // [{name, def|group}] - the STAGE stack
    filter: 'ALL',
    playing: false,
    loop: false,
    speed: 1,
    triggerOnEvent: true,
    hostPid: '',           // '' = the origin gizmo
    attach: '',            // socket or bone name, '' = centre
    anim: '',              // clip name, '' = none
    demoT: 0, demoRaf: 0, demoLastTs: 0, firedEvents: {},
    subpage: '',            // (2026.12.18-2) 'sound' | 'visual' - the tab's own sub-page
    lastBankPid: null,
    sliderEdits: {},       // cue name -> {param: value} (live edits, in-memory)
  };

  /* ---- helpers ------------------------------------------------------- */
  function bankActive() {
    const m = state.mesh;
    return !!(m && m.ok && (m.kind === 'vfx' || m.kind === 'sfx'));
  }

  function bankCues() {
    // One list for both kinds: [{name, kind: 'fx'|'sfx'|'group', def,
    // seconds, layers?}] - the transport, the filters and the cards all
    // read this single shape.
    const m = state.mesh;
    if (!bankActive()) return [];
    const out = [];
    const isVfx = m.kind === 'vfx';
    for (const e of (isVfx ? m.effects : m.cues) || []) {
      const edits = BANK_STATE.sliderEdits[e.name] || {};
      const def = Object.assign({}, e.def, edits);
      out.push({name: e.name, kind: isVfx ? 'fx' : 'sfx', def,
                seconds: e.seconds || 0.2, shape: e.shape || e.voice || ''});
    }
    for (const [gname, g] of Object.entries(m.groups || {})) {
      out.push({name: gname, kind: 'group', def: null,
                layers: g.layers || [], seconds: g.seconds || 0.3,
                shape: `group · ${(g.layers || []).length} layers`});
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  function fireCue(cue, at) {
    // One cue through the viewport's own engines - groups fire their
    // layers with their millisecond offsets, exactly like the export.
    if (cue.kind === 'group') {
      (cue.layers || []).forEach(layer => {
        const delay = (parseFloat(layer.delay) || 0) / Math.max(0.25, BANK_STATE.speed);
        setTimeout(() => fireLayer(layer, at), delay * 1000);
      });
      return;
    }
    fireLayer(cue.def, at);
  }

  function fireLayer(def, at) {
    if (!def) return;
    if (def.voice || def.wave) {              // an sfx layer
      if (window.VFX) { try { VFX.playSfxDef(def, BANK_STATE.speed); } catch {} }
      return;
    }
    if (!window.VFX) return;                  // an fx layer
    let pos = at;
    if (!(pos instanceof THREE.Vector3)) pos = new THREE.Vector3(0, 8, 0);
    try { VFX.spawnFx(Object.assign({}, def), pos.clone()); } catch {}
  }

  function cueAnchor() {
    // WHERE a transport-fired cue lands: the picked socket/bone on the
    // showcase host when one is loaded, else the camera's look point.
    const host = window.__bankHost;
    if (host && BANK_STATE.attach) {
      try {
        const sockets = (host.payload && host.payload.sockets) || {};
        const sk = sockets[BANK_STATE.attach];
        const sub = boneSubs && (boneSubs[sk ? sk.bone : BANK_STATE.attach]);
        if (sub) {
          const wp = new THREE.Vector3();
          sub.getWorldPosition(wp);
          if (sk && sk.offset) wp.add(new THREE.Vector3(sk.offset[0], sk.offset[1], sk.offset[2]));
          return wp;
        }
      } catch {}
    }
    try {
      if (typeof orb !== 'undefined' && orb && orb.target)
        return new THREE.Vector3(orb.target.x, orb.target.y + 4, orb.target.z);
    } catch {}
    return new THREE.Vector3(0, 8, 0);
  }

  /* ---- THE TAB ------------------------------------------------------- */
  window.__renderBankUI = function renderBankUI() {
    renderBankTab();
    renderBankTransport();
  };

  function renderBankTab() {
    const list = document.getElementById('bank-list');
    if (!list) return;
    const m = state.mesh;
    const p = getActiveProject();
    const on = bankActive();
    // (2026.12.18-2) THE SUB-PAGE. The bank tab is ONE room with TWO
    // shelves: SOUND and VISUAL. Opening a bank selects its own shelf;
    // the toggle walks to the other one, which lists every bank asset of
    // that kind in the library (grouped per bank - click a row to open
    // it). "Sound effect with the sound effect": a sound bank's cues
    // live under SOUND, a vfx bank's under VISUAL, and neither list ever
    // mixes the two.
    const openKind = on ? (m.kind === 'vfx' ? 'visual' : 'sound') : null;
    if (openKind && BANK_STATE._subFor !== state.activeProjectId) {
      BANK_STATE._subFor = state.activeProjectId;
      BANK_STATE.subpage = openKind;
    }
    const sub = BANK_STATE.subpage || 'sound';
    paintSubpageToggle(sub);
    // The old in-BUILD cards are retired with this round (84/77 redirect
    // here); the tab itself says so when nothing bank-ish is open.
    document.getElementById('bank-tab-title').textContent = on
      ? (m.kind === 'vfx' ? 'VFX BANK' : 'SOUND BANK') : 'BANK';
    const libCount = countBanksOfKind(sub);
    document.getElementById('bank-tab-sub').textContent = on
      ? (sub === openKind
          ? `${m.bank || (p && p.name) || ''} · ${bankCues().length} cue(s)`
          : `${libCount} ${sub === 'sound' ? 'sound' : 'visual'} bank(s) in the library`)
      : (libCount ? `${libCount} ${sub === 'sound' ? 'sound' : 'visual'} bank(s) in the library`
                  : 'open a vfxbank or soundbank asset');
    document.getElementById('bank-tab-icon').textContent =
      sub === 'sound' ? 'graphic_eq' : 'flare';
    document.getElementById('bank-export-fmt').textContent = on ? (m.kind === 'vfx' ? 'JSON' : 'WAV') : '—';
    if (!on || sub !== openKind) {
      renderBankLibraryList(sub, on && sub === openKind);
      renderFilterPills([]);
      return;
    }
    const cues = bankCues();
    renderFilterPills(cues);
    const visible = cues.filter(c => BANK_STATE.filter === 'ALL'
      || c.name.startsWith(BANK_STATE.filter));
    // every render rebuilds the preview registry (84's shared loop drops
    // the old canvases on its next tick)
    if (typeof _vpPreviews !== 'undefined') _vpPreviews.length = 0;
    // (2026.12.16-7) THE SHOWCASE ROW - the directive's own words: which
    // model, which socket/bone, which clip, loop or not - and the honest
    // amber line when part of it does not fit that model.
    const showcaseRow = bankShowcaseRow(m);
    list.innerHTML = (showcaseRow || '')
      + visible.map((c, i) => cueCard(c, i)).join('')
      || '<div class="font-mono text-[10px] text-zinc-600 px-2 py-4">No cues under this filter.</div>';
    wireCueCards(list, visible);

    // auto-select the tab when the OPEN ASSET becomes a bank - once per
    // asset switch, so a operator who moved away is not dragged back.
    const pid = state.activeProjectId;
    if (pid && pid !== BANK_STATE.lastBankPid) {
      BANK_STATE.lastBankPid = pid;
      if (typeof switchRightTab === 'function'
          && state.activeRightTab !== 'bank') {
        switchRightTab('bank');
      }
    }
  }

  /* ---- the sub-page toggle + the library list (2026.12.18-2) --------- */
  function paintSubpageToggle(sub) {
    const s = document.getElementById('bank-sub-sound');
    const v = document.getElementById('bank-sub-visual');
    if (!s || !v) return;
    const set = (btn, active) => {
      btn.className = active
        ? 'px-2.5 py-1 rounded-full bg-white text-zinc-950 font-mono text-[9px] font-bold tactile-btn shrink-0'
        : 'px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-zinc-200 font-mono text-[9px] font-bold tactile-btn shrink-0';
    };
    set(s, sub === 'sound');
    set(v, sub === 'visual');
  }

  function bankProjectsOfKind(sub) {
    const want = sub === 'sound' ? 'sfx' : 'vfx';
    return Object.values(state.projects || {})
      .filter(p => resolvedTrack(p) === want)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function countBanksOfKind(sub) { return bankProjectsOfKind(sub).length; }

  function renderBankLibraryList(sub) {
    const list = document.getElementById('bank-list');
    if (!list) return;
    const banks = bankProjectsOfKind(sub);
    if (!banks.length) {
      list.innerHTML = `<div class="font-mono text-[10px] text-zinc-500 px-2 py-6 text-center leading-relaxed">
        No ${sub === 'sound' ? 'sound bank' : 'vfx bank'} in the library yet.<br>
        Create one — <span class="text-zinc-300">${sub === 'sound' ? 'soundbank' : 'vfxbank'}</span> —
        and it plays right here, no host model needed.</div>`;
      return;
    }
    list.innerHTML = banks.map(b => `
      <button data-bk-open="${escapeHtml(b.id)}" class="w-full text-left rounded-xl bg-black/40 hover:bg-black/60 border border-white/[0.07] hover:border-white/20 px-2.5 py-2 flex items-center gap-2 tactile-btn">
        <span class="material-symbols-outlined text-[14px] ${sub === 'sound' ? 'text-sky-300' : 'text-amber-300'} shrink-0">${sub === 'sound' ? 'graphic_eq' : 'flare'}</span>
        <span class="min-w-0 flex-1 flex flex-col">
          <span class="font-mono text-[10.5px] text-zinc-100 truncate">${escapeHtml(b.name)}</span>
          <span class="font-mono text-[8.5px] text-zinc-500 truncate">${escapeHtml(resolvedTrack(b))} · ${escapeHtml(String(b.track))} track · click to open</span>
        </span>
        <span class="material-symbols-outlined text-[13px] text-zinc-500 shrink-0">chevron_right</span>
      </button>`).join('');
    list.querySelectorAll('[data-bk-open]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-bk-open');
        if (typeof openAsset === 'function') openAsset(pid);
      });
    });
  }

  /* ---- the showcase row ------------------------------------------------ */
  function bankShowcaseRow(m) {
    // The bank's own directive: showcase <model> [socket=] [bone=] [anim=]
    // [loop=]. Says WHICH rig the bank plays on; the transport bar drives
    // the demo, this row says what the DOCUMENT asked for - and what did
    // not fit, in amber, with the fix.
    if (!m) return '';
    const bits = [];
    if (m.example) bits.push(`<span class="font-mono text-[9.5px] font-bold text-sky-200">${escapeHtml(m.example)}</span>`);
    if (m.socket) bits.push(`socket <span class="text-zinc-300">${escapeHtml(m.socket)}</span>`);
    if (m.bone) bits.push(`bone <span class="text-zinc-300">${escapeHtml(m.bone)}</span>`);
    if (m.anim) bits.push(`clip <span class="text-zinc-300">${escapeHtml(m.anim)}</span>`);
    if (m.loop) bits.push(`loop`);
    if (!bits.length) return '';
    const warns = [];
    if (m.exampleMissing) warns.push(m.exampleHint || `no asset named '${m.example}' exists`);
    if (m.showcaseSocketMissing) warns.push(m.showcaseSocketHint || '');
    if (m.showcaseBoneMissing) warns.push(m.showcaseBoneHint || '');
    if (m.showcaseAnimMissing) warns.push(m.showcaseAnimHint || '');
    return `
      <div class="flex flex-col gap-1 px-2.5 py-2 rounded-xl bg-sky-400/[0.07] border border-sky-400/20">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="material-symbols-outlined text-[13px] text-sky-300">theater_comedy</span>
          <span class="font-mono text-[9px] text-zinc-400">SHOWCASE:</span>
          ${bits.join('<span class="text-zinc-600">·</span>')}
          <span class="font-mono text-[8.5px] text-zinc-500">the transport bar plays this rig</span>
        </div>
        ${warns.filter(Boolean).map(w => `
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[12px] text-amber-300">warning</span>
            <span class="font-mono text-[8.5px] text-amber-300/80">${escapeHtml(w)}</span>
          </div>`).join('')}
      </div>`;
  }

  function cueCard(c, i) {
    const isGroup = c.kind === 'group';
    const pinned = BANK_STATE.pinned.some(x => x.name === c.name);
    const accent = c.kind === 'sfx' ? 'sky' : (isGroup ? 'fuchsia' : 'amber');
    const edits = BANK_STATE.sliderEdits[c.name] || {};
    return `
    <div class="rounded-xl bg-black/40 border border-white/[0.07] flex flex-col" data-bank-cue="${escapeHtml(c.name)}">
      <div class="flex items-center gap-2 px-2 py-1.5">
        ${c.kind === 'fx' ? `<canvas data-bk-prev="${escapeHtml(c.name)}" width="108" height="44" class="rounded-lg bg-black/50 border border-white/[0.06] cursor-pointer shrink-0" title="Click to fire '${escapeHtml(c.name)}' on the stage"></canvas>` : ''}
        <button data-bk-play="${escapeHtml(c.name)}" class="w-6 h-6 rounded-full bg-${accent}-400/15 hover:bg-${accent}-400/30 border border-${accent}-400/30 text-${accent}-200 flex items-center justify-center tactile-btn shrink-0" title="Play this cue">
          <span class="material-symbols-outlined text-[13px]">${c.kind === 'sfx' ? 'volume_up' : 'bolt'}</span></button>
        <div class="min-w-0 flex-1 flex flex-col gap-0.5">
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[10.5px] text-zinc-100 truncate" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
            <span class="px-1 py-px rounded bg-${accent}-400/10 border border-${accent}-400/20 font-mono text-[8px] text-${accent}-300/90 uppercase shrink-0">${escapeHtml(String(c.shape).split(' ')[0])}</span>
          </div>
          <span class="font-mono text-[8.5px] text-zinc-500 truncate">${cueSummary(c)}</span>
        </div>
        <span class="font-mono text-[8.5px] text-zinc-500 shrink-0">${(c.seconds || 0).toFixed(2)}s</span>
        <button data-bk-loop="${escapeHtml(c.name)}" class="w-6 h-6 rounded-full text-zinc-500 hover:text-white flex items-center justify-center tactile-btn shrink-0" title="Loop this cue until clicked again">
          <span class="material-symbols-outlined text-[13px]">replay</span></button>
        <button data-bk-stage="${escapeHtml(c.name)}" class="px-2 h-6 rounded-full ${pinned ? 'bg-amber-400/85 text-zinc-950' : 'bg-amber-400/15 hover:bg-amber-400/30 border border-amber-400/30 text-amber-200'} font-mono text-[9px] font-bold tactile-btn shrink-0" title="Pin to the STAGE stack - fires with every STACKED beat">
          ${pinned ? '✓' : '+'} STAGE</button>
        <button data-bk-edit="${escapeHtml(c.name)}" class="w-6 h-6 rounded-full text-zinc-500 hover:text-white flex items-center justify-center tactile-btn shrink-0" title="Live parameter sliders">
          <span class="material-symbols-outlined text-[13px]">tune</span></button>
      </div>
      ${isGroup ? `
      <div class="px-3 pb-1.5 flex flex-col gap-0.5 border-t border-white/[0.05] pt-1">
        ${(c.layers || []).map(l => `
          <div class="flex items-center gap-2 font-mono text-[8.5px] text-zinc-500">
            <span class="text-fuchsia-300/80 w-9 shrink-0">+${(parseFloat(l.delay) || 0).toFixed(2)}s</span>
            <span class="text-zinc-300 truncate">${escapeHtml(l.voice || l.kind || '')}</span>
            <span class="truncate">${escapeHtml(cueSummary({def: l}))}</span>
          </div>`).join('')}
      </div>` : ''}
      <div class="hidden px-3 pb-2 pt-1 border-t border-white/[0.05] flex-col gap-1.5" data-bk-sliders="${escapeHtml(c.name)}">
        ${sliderRow(c, 'life', 0.02, 2, 0.01, edits.life)}
        ${sliderRow(c, 'size', 0.2, 20, 0.1, edits.size)}
        ${sliderRow(c, 'count', 1, 64, 1, edits.count)}
        ${c.kind === 'sfx' ? sliderRow(c, 'gain', 0, 1, 0.01, edits.gain)
                           : sliderRow(c, 'speed', 0, 200, 1, edits.speed)}
        ${c.kind === 'sfx' ? sliderRow(c, 'freq', 40, 4000, 10, edits.freq) : ''}
      </div>
    </div>`;
  }

  function sliderRow(c, key, lo, hi, step, val) {
    const def = (c.kind === 'group' ? (c.layers || [])[0] : c.def) || {};
    const cur = val != null ? val : (def[key] != null ? def[key] : '');
    if (cur === '') return '';
    return `
      <div class="flex items-center gap-2">
        <span class="font-mono text-[8.5px] text-zinc-500 w-11 shrink-0">${escapeHtml(key)}</span>
        <input type="range" min="${lo}" max="${hi}" step="${step}" value="${cur}"
          data-bk-slider="${escapeHtml(c.name)}:${escapeHtml(key)}"
          class="flex-1 h-1 accent-amber-400 cursor-pointer">
        <span class="font-mono text-[8.5px] text-zinc-400 w-10 text-right shrink-0" data-bk-sval="${escapeHtml(c.name)}:${escapeHtml(key)}">${(+cur).toFixed(2)}</span>
      </div>`;
  }

  function cueSummary(c) {
    const d = c.def || {};
    const bits = [];
    for (const k of ('count speed size life spread gravity'.split(' ')))
      if (d[k] != null) bits.push(`${k} ${Math.round(d[k])}`);
    for (const k of ('freq freq2 gain dur'.split(' ')))
      if (d[k] != null) bits.push(`${k} ${Math.round(d[k])}`);
    if (d.color) bits.push(`${d.color}${d.color2 ? '→' + d.color2 : ''}`);
    return escapeHtml(bits.join(' · '));
  }

  function renderFilterPills(cues) {
    const host = document.getElementById('bank-filter-pills');
    if (!host) return;
    const prefixes = [];
    for (const c of cues) {
      const pre = c.name.includes('_') ? c.name.split('_')[0] + '_' : '';
      if (pre && !prefixes.includes(pre)) prefixes.push(pre);
    }
    const all = ['ALL', ...prefixes.slice(0, 12)];
    host.innerHTML = all.map(p => `
      <button data-bk-filter="${escapeHtml(p)}" class="px-2 py-0.5 rounded-full font-mono text-[8.5px] font-bold tactile-btn border ${
        BANK_STATE.filter === p
          ? 'bg-white/15 text-white border-white/25'
          : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:text-zinc-200'}">${escapeHtml(p.replace(/^(.)/, ch => ch.toUpperCase()))}</button>`).join('');
    host.querySelectorAll('[data-bk-filter]').forEach(b =>
      b.addEventListener('click', () => {
        BANK_STATE.filter = b.dataset.bkFilter;
        renderBankTab();
      }));
  }

  function wireCueCards(list, cues) {
    const byName = Object.fromEntries(cues.map(c => [c.name, c]));
    list.querySelectorAll('[data-bk-play]').forEach(b =>
      b.addEventListener('click', () => {
        const c = byName[b.dataset.bkPlay];
        if (c) { fireCue(c, cueAnchor()); toast('CUE PLAYED', `${c.name} · ${c.shape}`, 'ok'); }
      }));
    list.querySelectorAll('[data-bk-loop]').forEach(b => {
      let timer = 0;
      b.addEventListener('click', () => {
        const c = byName[b.dataset.bkLoop];
        if (!c) return;
        if (timer) {
          clearInterval(timer); timer = 0;
          b.classList.remove('text-emerald-300');
          return;
        }
        b.classList.add('text-emerald-300');
        const beat = () => fireCue(c, cueAnchor());
        beat();
        timer = setInterval(beat, Math.max(250, (c.seconds + 0.15) * 1000 / Math.max(0.25, BANK_STATE.speed)));
        const clear = () => { clearInterval(timer); b.classList.remove('text-emerald-300'); };
        b._stopLoop = clear;
      });
    });
    list.querySelectorAll('[data-bk-stage]').forEach(b =>
      b.addEventListener('click', () => {
        const name = b.dataset.bkStage;
        const c = byName[name];
        if (!c) return;
        const idx = BANK_STATE.pinned.findIndex(x => x.name === name);
        if (idx >= 0) BANK_STATE.pinned.splice(idx, 1);
        else BANK_STATE.pinned.push(c);
        renderBankTab(); renderStageStack();
      }));
    list.querySelectorAll('[data-bk-edit]').forEach(b =>
      b.addEventListener('click', () => {
        const row = list.querySelector(`[data-bk-sliders="${CSS.escape(b.dataset.bkEdit)}"]`);
        if (row) {
          row.classList.toggle('hidden');
          row.classList.toggle('flex');
        }
      }));
    list.querySelectorAll('[data-bk-slider]').forEach(inp =>
      inp.addEventListener('input', () => {
        const [name, key] = inp.dataset.bkSlider.split(':');
        const v = parseFloat(inp.value);
        (BANK_STATE.sliderEdits[name] = BANK_STATE.sliderEdits[name] || {})[key] = v;
        const lab = list.querySelector(`[data-bk-sval="${CSS.escape(inp.dataset.bkSlider)}"]`);
        if (lab) lab.textContent = v.toFixed(2);
      }));
    // the fx mini previews ride 84's shared rAF loop - one loop, every
    // canvas, paused when the tab is hidden and emptied when it leaves
    // the DOM. Click fires the real cue.
    list.querySelectorAll('canvas[data-bk-prev]').forEach(cv => {
      const cue = byName[cv.dataset.bkPrev];
      if (!cue || typeof _vpPreviews === 'undefined' || typeof _vpEmit !== 'function') return;
      const sim = { canvas: cv, ctx: cv.getContext('2d'),
                    def: cue.def || {}, parts: [], t: 0 };
      try { _vpEmit(sim, sim.def, 0.016); } catch {}
      _vpPreviews.push(sim);
      cv.addEventListener('click', () => fireCue(cue, cueAnchor()));
    });
    if (typeof _vpKick === 'function') { try { _vpKick(); } catch {} }
  }

  /* ---- THE HEADER BUTTONS -------------------------------------------- */
  function wireBankHeader() {
    // (2026.12.18-2) the sub-page toggle: SOUND <-> VISUAL
    const subSound = document.getElementById('bank-sub-sound');
    const subVisual = document.getElementById('bank-sub-visual');
    [subSound, subVisual].forEach(btn => {
      if (btn && !btn._wired) {
        btn._wired = true;
        btn.addEventListener('click', () => {
          BANK_STATE.subpage = btn.id === 'bank-sub-sound' ? 'sound' : 'visual';
          renderBankTab();
        });
      }
    });
    const playAll = document.getElementById('bank-play-all');
    if (playAll && !playAll._wired) {
      playAll._wired = true;
      playAll.addEventListener('click', () => {
        const cues = bankCues().filter(c =>
          BANK_STATE.filter === 'ALL' || c.name.startsWith(BANK_STATE.filter));
        if (!cues.length) {
          // (2026.12.18-2) a silent no-op reads as "doesn't work at all"
          toast('NOTHING TO PLAY', 'No cues in this bank match the filter.', 'warn');
          return;
        }
        let t = 0;
        cues.forEach(c => {
          setTimeout(() => fireCue(c, cueAnchor()), t * 1000);
          t += Math.max((c.seconds || 0.2) + 0.12, 0.4);
        });
        toast('BANK PLAYING IN ORDER', `${cues.length} cue(s), ${t.toFixed(1)}s`, 'ok');
      });
    }
    const stacked = document.getElementById('bank-play-stacked');
    if (stacked && !stacked._wired) {
      stacked._wired = true;
      stacked.addEventListener('click', () => {
        if (!BANK_STATE.pinned.length) {
          toast('NOTHING PINNED', 'Pin cues with + STAGE first — STACKED fires them all at once.', 'warn');
          return;
        }
        BANK_STATE.pinned.forEach(c => fireCue(c, cueAnchor()));
        toast('STACK FIRED', `${BANK_STATE.pinned.length} cue(s) on one beat`, 'ok');
      });
    }
    const ex = document.getElementById('bank-export');
    if (ex && !ex._wired) {
      ex._wired = true;
      ex.addEventListener('click', () => {
        if (!bankActive() || !requireServer()) return;
        const pid = state.activeProjectId;
        const commit = getActiveCommit();
        const m = state.mesh;
        if (!pid || !commit) return;
        const fmt = m.kind === 'vfx' ? 'vfx' : 'sfx';
        const p = getActiveProject();
        downloadFrom(`${API.BASE}/api/export/${pid}/${commit.id}/${fmt}`,
          fmt === 'vfx' ? 'RENDERING THE JSON…' : 'RENDERING THE WAVS…',
          `${(p && p.name) || 'bank'}`)
          .then(res => toast('BANK DOWNLOADED', `${res.name} · ${prettyBytes(res.bytes)}`, 'ok'))
          .catch(err => toast('EXPORT FAILED', err.message, 'err'));
      });
    }
  }

  /* ---- THE TRANSPORT BAR ---------------------------------------------- */
  function renderBankTransport() {
    const cluster = document.getElementById('bank-transport-cluster');
    const consoleCluster = document.getElementById('dock-console-cluster');
    if (!cluster || !consoleCluster) return;
    const on = bankActive();
    cluster.classList.toggle('hidden', !on);
    cluster.classList.toggle('flex', on);
    consoleCluster.classList.toggle('hidden', on);
    wireBankHeader();
    if (!on) { stopDemo(); renderStageStack(); return; }

    // the showcase defaults come from the bank's own directive
    const m = state.mesh;
    if (BANK_STATE.hostPid === undefined || BANK_STATE._initedFor !== state.activeProjectId) {
      BANK_STATE._initedFor = state.activeProjectId;
      BANK_STATE.hostPid = m.exampleProjectId || '';
      BANK_STATE.attach = m.socket || m.bone || '';
      BANK_STATE.anim = m.anim || '';
      BANK_STATE.loop = !!m.loop;
    }
    populateHostPicker();
    renderStageStack();
    applyBankStageLook(true);
  }

  function populateHostPicker() {
    const hostSel = document.getElementById('bank-tp-host');
    if (!hostSel) return;
    const m = state.mesh || {};
    const models = Object.values(state.projects || {})
      .filter(p => resolvedTrack(p) === 'model' || resolvedTrack(p) === 'prop')
      .sort((a, b) => a.name.localeCompare(b.name));
    // (2026.12.18-2) THE HOST PICKER LEADS WITH THE SHOWCASE. The list used
    // to be an alphabetical dump of every model in the workspace ("the
    // selection of the model is given through the entire list of models
    // - it's just not a good design"). The bank's own showcase host now
    // leads, badged, and the first option says the truth: no host, the
    // bank still plays.
    const showId = m.exampleProjectId || '';
    const ranked = models.slice().sort((a, b) =>
      ((a.id === showId ? -1 : 0) - (b.id === showId ? -1 : 0))
      || a.name.localeCompare(b.name));
    hostSel.innerHTML = `<option value="">(no host — the bank plays standalone)</option>` + ranked.map(p =>
      `<option value="${escapeHtml(p.id)}" ${p.id === BANK_STATE.hostPid ? 'selected' : ''}>${escapeHtml(p.name)}${p.id === showId ? ' · showcase' : ''}</option>`).join('');
    if (!hostSel._wired) {
      hostSel._wired = true;
      hostSel.addEventListener('change', async () => {
        BANK_STATE.hostPid = hostSel.value;
        BANK_STATE.attach = ''; BANK_STATE.anim = '';
        await loadHostManually();
        populateAttachPicker(); populateAnimPicker();
      });
    }
    populateAttachPicker();
    populateAnimPicker();
  }

  async function loadHostManually() {
    // A host picked by hand (not the bank's own showcase) is loaded as the
    // stage display for this bank, exactly like the directive would.
    const pid = BANK_STATE.hostPid;
    const p = pid && state.projects[pid];
    if (!p) { window.__bankHost = null; return; }
    const c = headCommitOf(p);
    if (!c) { window.__bankHost = null; return; }
    try {
      busyOn('LOADING THE HOST…', p.name);
      const ex = await apiCall(`/api/mesh/${encodeURIComponent(pid)}/${encodeURIComponent(c.id)}`);
      if (ex && ex.ok && ex.positions && ex.positions.length) {
        window.__bankHost = {payload: ex, projectId: pid};
        if (typeof assetRoot !== 'undefined' && typeof buildRealMesh === 'function'
            && typeof clearStage === 'function') {
          // swap the stage display for the picked host
          try { clearStage(); } catch {}
          // the stand-ins' hooks die with the swap
          window.__bankDisplayTick = null; window.__bankPulse = null; window.__fxPulse = null;
          assetRoot.add(buildRealMesh(ex));
          if (ex.fx && !state.mesh.fx) state.mesh.fx = ex.fx;
          if (ex.sfx && !state.mesh.sfx) state.mesh.sfx = ex.sfx;
        }
      }
    } catch {} finally { busyOff(); }
  }

  function populateAttachPicker() {
    const sel = document.getElementById('bank-tp-attach');
    if (!sel) return;
    const host = window.__bankHost;
    const sockets = (host && host.payload && host.payload.sockets) || {};
    const bones = (host && host.payload && host.payload.groups || [])
      .filter(g => g.kind === 'bone').map(g => g.name);
    const opts = [`<option value="">(centre)</option>`];
    for (const n of Object.keys(sockets)) opts.push(`<option value="${escapeHtml(n)}" ${n === BANK_STATE.attach ? 'selected' : ''}>socket ${escapeHtml(n)}</option>`);
    for (const n of bones) opts.push(`<option value="${escapeHtml(n)}" ${n === BANK_STATE.attach ? 'selected' : ''}>bone ${escapeHtml(n)}</option>`);
    sel.innerHTML = opts.join('');
    sel.classList.toggle('hidden', !(host && (Object.keys(sockets).length || bones.length)));
    if (!sel._wired) {
      sel._wired = true;
      sel.addEventListener('change', () => { BANK_STATE.attach = sel.value; });
    }
  }

  function populateAnimPicker() {
    const sel = document.getElementById('bank-tp-anim');
    if (!sel) return;
    const host = window.__bankHost;
    const clips = Object.keys((host && host.payload && host.payload.animations) || {});
    sel.innerHTML = `<option value="">(no clip)</option>` + clips.map(n =>
      `<option value="${escapeHtml(n)}" ${n === BANK_STATE.anim ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('');
    sel.classList.toggle('hidden', !(host && clips.length));
    if (!sel._wired) {
      sel._wired = true;
      sel.addEventListener('change', () => { BANK_STATE.anim = sel.value; });
    }
  }

  function renderStageStack() {
    const host = document.getElementById('bank-stage-stack');
    if (!host) return;
    host.innerHTML = BANK_STATE.pinned.map(c => `
      <span class="px-1.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 font-mono text-[8.5px] font-bold text-amber-200 whitespace-nowrap">${escapeHtml(c.name)}</span>`).join('');
  }

  /* ---- the showcase demo ---------------------------------------------- */
  function stopDemo() {
    if (BANK_STATE.demoRaf) cancelAnimationFrame(BANK_STATE.demoRaf);
    BANK_STATE.demoRaf = 0;
    BANK_STATE.playing = false;
    const btn = document.getElementById('bank-tp-play');
    if (btn) btn.querySelector('span').textContent = 'play_arrow';
  }

  function wireTransportButtons() {
    const play = document.getElementById('bank-tp-play');
    if (play && !play._wired) {
      play._wired = true;
      play.addEventListener('click', () => {
        if (BANK_STATE.playing) { stopDemo(); return; }
        startDemo();
      });
    }
    const loop = document.getElementById('bank-tp-loop');
    if (loop && !loop._wired) {
      loop._wired = true;
      loop.addEventListener('click', () => {
        BANK_STATE.loop = !BANK_STATE.loop;
        loop.classList.toggle('text-emerald-300', BANK_STATE.loop);
        loop.classList.toggle('bg-emerald-400/15', BANK_STATE.loop);
      });
    }
    const speed = document.getElementById('bank-tp-speed');
    if (speed && !speed._wired) {
      speed._wired = true;
      speed.addEventListener('change', () => { BANK_STATE.speed = parseFloat(speed.value) || 1; });
    }
    const trig = document.getElementById('bank-tp-trigger');
    if (trig && !trig._wired) {
      trig._wired = true;
      trig.addEventListener('click', () => {
        BANK_STATE.triggerOnEvent = !BANK_STATE.triggerOnEvent;
        trig.classList.toggle('text-amber-300', BANK_STATE.triggerOnEvent);
        trig.classList.toggle('bg-amber-400/15', BANK_STATE.triggerOnEvent);
      });
      trig.classList.add('text-amber-300', 'bg-amber-400/15');
    }
  }

  /* ---- the modelless demo (2026.12.18-2) ------------------------------ */
  function startModellessDemo() {
    // PLAY without a host rig: the cue list runs on the transport's own
    // clock - each cue at its scheduled beat, LOOP repeats the schedule,
    // the speed slider paces it - through the same fireCue/cueAnchor
    // door the cards use. This is the SFX/VFX "runs individually" floor.
    const cues = bankCues().filter(c =>
      BANK_STATE.filter === 'ALL' || c.name.startsWith(BANK_STATE.filter));
    if (!cues.length) {
      toast('NOTHING TO PLAY', 'This bank has no cues yet.', 'warn');
      return;
    }
    BANK_STATE.playing = true;
    BANK_STATE.demoT = 0;
    BANK_STATE._mlFired = 0;
    const btn = document.getElementById('bank-tp-play');
    if (btn) btn.querySelector('span').textContent = 'pause';
    let t = 0;
    const sched = cues.map(c => {
      const at = t;
      t += Math.max((c.seconds || 0.2) + 0.12, 0.4) / Math.max(0.25, BANK_STATE.speed);
      return { at, c };
    });
    const total = t;
    BANK_STATE.demoLastTs = 0;
    const tick = (ts) => {
      if (!BANK_STATE.playing) return;
      const dt = Math.min(0.05, ((ts - (BANK_STATE.demoLastTs || ts)) / 1000) || 0.016);
      BANK_STATE.demoLastTs = ts;
      BANK_STATE.demoT += dt;
      if (BANK_STATE.demoT >= total) {
        if (BANK_STATE.loop) { BANK_STATE.demoT = 0; BANK_STATE._mlFired = 0; }
        else { stopDemo(); return; }
      }
      while (BANK_STATE._mlFired < sched.length
             && sched[BANK_STATE._mlFired].at <= BANK_STATE.demoT) {
        fireCue(sched[BANK_STATE._mlFired].c, cueAnchor());
        BANK_STATE._mlFired++;
      }
      BANK_STATE.demoRaf = requestAnimationFrame(tick);
    };
    BANK_STATE.demoRaf = requestAnimationFrame(tick);
    toast('BANK PLAYING',
      `${cues.length} cue(s) · ${total.toFixed(1)}s · no host needed${BANK_STATE.loop ? ' · looping' : ''}`, 'ok');
  }

  function startDemo() {
    const host = window.__bankHost;
    if (!host || !BANK_STATE.anim) {
      // (2026.12.18-2) A BANK RUNS BY ITSELF. This guard used to refuse
      // playback outright - "it requires a model to do the sound effect,
      // it is intolerable" - so an un-hosted bank could not be played
      // from the transport at all. The fallback plays the cue list on
      // the transport's own clock (loop and speed honoured), through the
      // same fireCue/cueAnchor path the cards use. A showcase host stays
      // the richer demo; it is no longer the entry fee.
      startModellessDemo();
      return;
    }
    const clip = (host.payload.animations || {})[BANK_STATE.anim];
    if (!clip) { startModellessDemo(); return; }
    BANK_STATE.playing = true;
    BANK_STATE.demoT = 0;
    BANK_STATE.firedEvents = {};
    const btn = document.getElementById('bank-tp-play');
    if (btn) btn.querySelector('span').textContent = 'pause';
    const byBone = {};
    (clip.keys || []).forEach(k => { (byBone[k.bone] = byBone[k.bone] || []).push(k); });
    Object.values(byBone).forEach(ks => ks.sort((a, b) => a.t - b.t));
    const D2R = Math.PI / 180;
    const cues = bankCues();
    const cueByName = Object.fromEntries(cues.map(c => [c.name, c]));

    const tick = (ts) => {
      if (!BANK_STATE.playing) return;
      const dt = Math.min(0.05, ((ts - (BANK_STATE.demoLastTs || ts)) / 1000) || 0.016);
      BANK_STATE.demoLastTs = ts;
      BANK_STATE.demoT += dt * BANK_STATE.speed;
      const dur = Math.max(0.01, clip.duration || 0.5);
      if (BANK_STATE.demoT >= dur) {
        if (BANK_STATE.loop) {
          // (2026.12.18-2) BOUNDARY EVENTS. The wrap reset demoT before
          // the crossing check below ran, so an event scheduled exactly
          // at the clip's duration never fired - the demo looped forever
          // eating its own finale. Fire what the pass is still owed,
          // THEN wrap.
          if (BANK_STATE.triggerOnEvent) fireDemoEvents(dur);
          BANK_STATE.demoT = 0; BANK_STATE.firedEvents = {};
        }
        else { stopDemo(); poseClip(); return; }
      }
      const at = BANK_STATE.demoT;
      // pose the host rig through the clip (the same Euler-about-pivot
      // math the main stage's own sampler uses)
      Object.keys(boneSubs || {}).forEach(n => {
        const sub = boneSubs[n];
        sub.rotation.set(0, 0, 0);
        if (sub.userData && sub.userData.basePos) sub.position.copy(sub.userData.basePos);
      });
      Object.entries(byBone).forEach(([bn, ks]) => {
        const sub = (boneSubs || {})[bn];
        if (!sub) return;
        const { rot, pos } = (typeof hoverSampleBone === 'function')
          ? hoverSampleBone(ks, at) : { rot: null, pos: null };
        if (rot) sub.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R);
        if (pos && sub.userData && sub.userData.basePos)
          sub.position.set(sub.userData.basePos.x + pos[0],
                           sub.userData.basePos.y + pos[1],
                           sub.userData.basePos.z + pos[2]);
      });
      // fire the events this bank owns as the clip crosses them
      if (BANK_STATE.triggerOnEvent) fireDemoEvents(at);
      BANK_STATE.demoRaf = requestAnimationFrame(tick);
    };
    // (2026.12.18-2) the crossing test, factored out so the loop wrap can
    // fire the pass's last boundary events before it resets the clock.
    const fireDemoEvents = (at) => {
      for (const ev of (clip.events || [])) {
        const et = parseFloat(ev.t) || 0;
        const key = et + ':' + (ev.name || '') + ':' + (ev.type || '');
        if (et <= at && !BANK_STATE.firedEvents[key]) {
          BANK_STATE.firedEvents[key] = true;
          const fxName = (ev.params && ev.params.fx) || (ev.type === 'fx' ? ev.name : '');
          const sfxName = (ev.params && ev.params.sfx) || (ev.type === 'sfx' ? ev.name : '');
          if (fxName && cueByName[fxName]) fireCue(cueByName[fxName], cueAnchor());
          else if (sfxName && cueByName[sfxName]) fireCue(cueByName[sfxName], cueAnchor());
        }
      }
    };
    const poseClip = () => {};    // rest pose restore is the next asset's job
    BANK_STATE.demoLastTs = 0;
    BANK_STATE.demoRaf = requestAnimationFrame(tick);
    toast('SHOWCASE PLAYING',
      `${BANK_STATE.anim} on the host rig · ${BANK_STATE.speed}x${BANK_STATE.loop ? ' · looping' : ''}`, 'ok');
  }

  /* ---- the dark stage look for VFX ------------------------------------ */
  let _stageLookSaved = null;
  function applyBankStageLook(on) {
    if (typeof scene === 'undefined' || !scene) return;
    if (on && !_stageLookSaved) {
      _stageLookSaved = {
        bg: scene.background, gridVisible: true,
      };
      try {
        scene.background = new THREE.Color('#111418');
      } catch {}
      window.__bankStageRestore = () => {
        try {
          if (_stageLookSaved && scene) scene.background = _stageLookSaved.bg;
        } catch {}
        _stageLookSaved = null;
        window.__bankStageRestore = null;
      };
    } else if (!on && window.__bankStageRestore) {
      window.__bankStageRestore();
    }
  }

  // the buttons wire once, at load
  wireTransportButtons();
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && BANK_STATE.playing) stopDemo();
  });

  /* =====================================================================
   * (2026.12.16-7) THE AUDIOVISUAL DRAWER - the open MODEL's complete
   * fx/sfx footprint, one-click auditions. "Every model displays its
   * complete audiovisual footprint: inline fx definitions and external
   * vfxbank references, with a PLAY button that previews the effect on
   * the model's bound socket; the sfx rows show which clip & timestamp
   * triggers each cue with a play button." Mounted under the slots card
   * in BUILD; reads the payload's audiovisual manifest (one list, the
   * same one the source annotations read).
   * ===================================================================== */
  window.__renderAvDrawer = function renderAvDrawer() {
    const m = state.mesh;
    const rows = m && m.audiovisual;
    let card = document.getElementById('av-drawer-card');
    if (!Array.isArray(rows) || !rows.length
        || !(m.kind === 'model' || m.kind === 'prop')) {
      if (card) card.classList.add('hidden');
      return;
    }
    const host = document.getElementById('slots-card')
      || document.getElementById('comps-wrap');
    if (!host) return;
    if (!card) {
      card = document.createElement('div');
      card.id = 'av-drawer-card';
      card.className = 'p-3 rounded-2xl bg-white/[0.04] border border-fuchsia-400/20 flex flex-col gap-2';
      host.insertAdjacentElement('afterend', card);
    }
    card.classList.remove('hidden');
    const fxRows = rows.filter(r => r.kind === 'fx');
    const sfxRows = rows.filter(r => r.kind === 'sfx');
    const row = r => `
      <div class="flex items-center gap-2 px-2 py-1 rounded-lg bg-black/40 border border-white/[0.06]">
        <button data-av-play="${escapeHtml(r.kind)}:${escapeHtml(r.name)}" class="w-5 h-5 rounded-full ${r.kind === 'fx' ? 'bg-amber-400/15 border-amber-400/30 text-amber-200' : 'bg-sky-400/15 border-sky-400/30 text-sky-200'} border flex items-center justify-center tactile-btn shrink-0" title="Audition ${escapeHtml(r.name)}">
          <span class="material-symbols-outlined text-[12px]">${r.kind === 'fx' ? 'bolt' : 'volume_up'}</span></button>
        <span class="font-mono text-[10px] text-zinc-200 truncate flex-1" title="${escapeHtml(r.name)}">${escapeHtml(r.name)}</span>
        <span class="font-mono text-[8px] px-1 rounded ${r.source === 'inline' ? 'bg-white/[0.06] text-zinc-400' : 'bg-fuchsia-400/10 text-fuchsia-300/90'} border border-white/[0.07] shrink-0">${r.source === 'bank' ? 'BANK' : r.source.toUpperCase()}</span>
        ${r.clip ? `<span class="font-mono text-[8.5px] text-zinc-500 shrink-0" title="${escapeHtml(r.clip)} @ ${r.t}s${r.socket ? ' · socket ' + escapeHtml(r.socket) : ''}">${escapeHtml(r.clip)} @ ${(r.t || 0).toFixed(2)}s${r.socket ? ' · ' + escapeHtml(r.socket) : ''}</span>` : ''}
      </div>`;
    card.innerHTML = `
      <div class="flex items-center gap-2">
        <div class="w-7 h-7 rounded-lg bg-fuchsia-400/15 border border-fuchsia-400/30 flex items-center justify-center text-fuchsia-300 shrink-0">
          <span class="material-symbols-outlined text-[15px]">movie_filter</span>
        </div>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[11px] font-bold text-white">FX &amp; SFX</div>
          <div class="font-mono text-[9.5px] text-zinc-500">${fxRows.length} effect(s) · ${sfxRows.length} cue(s) · inline and bank</div>
        </div>
      </div>
      <div class="flex flex-col gap-1 max-h-44 overflow-y-auto db-scroll">
        ${fxRows.map(row).join('')}
        ${sfxRows.map(row).join('')}
      </div>`;
    card.querySelectorAll('[data-av-play]').forEach(b =>
      b.addEventListener('click', () => {
        const [kind, name] = b.dataset.avPlay.split(':');
        const defs = (kind === 'fx' ? state.mesh.fx : state.mesh.sfx) || {};
        const def = defs[name];
        if (!def) { toast('NOT ON THIS ASSET', `${name} is not in the current payload - refresh the stage.`, 'warn'); return; }
        if (kind === 'fx') {
          const at = cueAnchor();
          if (window.VFX) { try { VFX.spawnFx(Object.assign({}, def), at); } catch {} }
          toast('EFFECT FIRED', `${name} · ${def.kind || ''}`, 'ok');
        } else {
          if (window.VFX) { try { VFX.playSfxDef(def, 1); } catch {} }
          toast('CUE PLAYED', `${name} · ${def.voice || ''}`, 'ok');
        }
      }));
  };
