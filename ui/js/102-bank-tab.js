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
 *   transport. (2026.12.21-4) THE BANK PLAYS ITSELF: PLAY runs the OPEN
 *   bank's own cues - standalone by default, a host model is an optional
 *   ANCHOR the cues land on, never a hijack of the button; the EFFECT
 *   picker switches between the many cues one bank can hold (pick one
 *   and PLAY plays exactly it - "the thing that is selected"); SYNC TO
 *   CLIP (opt-in, off by default, host + clip picked) is the model-side
 *   demonstration - the host's clip plays and the cues fire at its event
 *   frames - and it REFUSES a clip whose events wire none of the cues
 *   instead of silently playing a model animation. The host picker leads
 *   with the bank's own `showcase` directive host; "no host" rebuilds
 *   the stage to the standalone display. The ACTIVE STAGE STACK of
 *   pinned cues rides beside them.
 *
 * (2026.12.19-2) THE KIND-WIDE AGGREGATION. The cue list no longer shows
 *   only the open bank's cues: it unions EVERY bank of the same kind in
 *   the library. Each sibling's head payload is fetched client-side
 *   through the same /api/mesh door the stage already uses (no new
 *   server endpoint) and cached by COMMIT id - a re-compile moves the
 *   head to a new id and so refreshes itself, while switching views,
 *   pills and sub-pages never refetches. Every card carries a chip
 *   naming its bank; the filter pills are one-per-bank over the union;
 *   a bank that will not read is named in a one-line notice. The
 *   transport still plays the OPEN bank exactly as it always has.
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
    // (2026.12.21-4) THE EFFECT PICKER: one bank holds MANY named cues;
    // selected is the cueKey of the ONE cue PLAY plays ('' = the pass).
    selected: '',
    // (2026.12.21-4) SYNC TO CLIP is OPT-IN (the old triggerOnEvent
    // defaulted ON with an auto-seeded host, so PLAY silently became the
    // model's animation). OFF: PLAY plays the bank's own cues. ON: the
    // model-side demo - the host clip plays, cues fire at its events.
    syncToClip: false,
    hostPid: '',           // '' = standalone - the bank is its own display
    attach: '',            // socket or bone name, '' = the host's centre
    anim: '',              // clip name, '' = none (the SYNC source)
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
    // seconds, layers?, bank, bankPid, open}] - the transport, the filters
    // and the cards all read this single shape. (2026.12.19-2) This is the
    // OPEN bank only - the transport's source, exactly as before; the
    // tab's cue list reads unionBankCues() for the whole kind instead.
    const m = state.mesh;
    if (!bankActive()) return [];
    const out = bankCuesFromPayload(m, state.activeProjectId,
                                    bankLabelOf(m, getActiveProject()), true);
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  /* ---- (2026.12.19-2) THE KIND-WIDE AGGREGATION ----------------------
   * The cue list used to be the OPEN bank's alone. It now unions every
   * bank of the same kind in the library: each sibling's head payload is
   * fetched through the same /api/mesh door the stage uses
   * (05-stage-core.js:830 - no server endpoint was needed) and kept in a
   * module-level cache keyed by COMMIT id. A bank that will not read is
   * named in a one-line notice - no silent gaps, no dead spinners. The
   * transport keeps playing the OPEN bank exactly as it always has.
   * ------------------------------------------------------------------ */
  const BANK_KIND_MESHES = new Map();   // commit id -> {status, payload, error, name, pid}

  function bankLabelOf(m, p) {
    return (m && m.bank) || (p && p.name) || '';
  }

  function bankCuesFromPayload(m, pid, label, isOpen) {
    // The one extractor every list shares: cues + compound groups off a
    // compiled bank payload (the same shape /api/mesh hands the stage),
    // each cue tagged with the bank it came from.
    // (2026.12.19-6) V2 ROWS RIDE TOO: gen 'v2' rows carry the full spec
    // (FX2/FX2Cue render it), 'v1' rows keep the resolved def.
    const out = [];
    if (!m || !m.ok || !(m.kind === 'vfx' || m.kind === 'sfx')) return out;
    const isVfx = m.kind === 'vfx';
    for (const e of (isVfx ? m.effects : m.cues) || []) {
      const edits = BANK_STATE.sliderEdits[pid + '|' + e.name] || {};
      const def = Object.assign({}, e.def, edits);
      out.push({name: e.name, kind: isVfx ? 'fx' : 'sfx', def,
                spec: e.spec || null, gen: e.gen || (e.spec ? 'v2' : 'v1'),
                seconds: e.seconds || 0.2, shape: e.shape || e.voice || '',
                bank: label, bankPid: pid, open: !!isOpen});
    }
    for (const [gname, g] of Object.entries(m.groups || {})) {
      out.push({name: gname, kind: 'group', def: null,
                layers: g.layers || [], seconds: g.seconds || 0.3,
                shape: `group · ${(g.layers || []).length} layers`,
                bank: label, bankPid: pid, open: !!isOpen});
    }
    return out;
  }

  function bankSiblingEntries(sub) {
    // Every same-kind bank except the open one, in library order, with
    // its cache entry (or null when it has not been asked for yet).
    return bankProjectsOfKind(sub)
      .filter(b => b.id !== state.activeProjectId)
      .map(b => {
        const cid = (headCommitOf(b) || {}).id || '';
        const key = cid || (b.id + ':nohead');
        return {b, cid, ent: BANK_KIND_MESHES.get(key) || null};
      });
  }

  function unionBankCues() {
    // ONE list for the WHOLE kind: the open bank first (its mesh is
    // already the stage payload - no fetch), then every sibling whose
    // head payload is cached OK. Siblings still loading or failed are
    // left for the notice to name.
    const m = state.mesh;
    const out = bankCuesFromPayload(m, state.activeProjectId,
                                    bankLabelOf(m, getActiveProject()), true);
    const sub = (m && m.kind === 'vfx') ? 'visual' : 'sound';
    for (const {b, ent} of bankSiblingEntries(sub)) {
      if (ent && ent.status === 'ok') {
        out.push(...bankCuesFromPayload(ent.payload, b.id, ent.name, false));
      }
    }
    out.sort((a, b) => a.name.localeCompare(b.name)
      || (a.bank || '').localeCompare(b.bank || ''));
    return out;
  }

  function bankUnionSubtitle(sub, libCount) {
    // The tab's count line on the open shelf: the open bank plus its
    // same-kind siblings, sized by the union.
    const openLabel = bankLabelOf(state.mesh, getActiveProject());
    const sibs = Math.max(0, libCount - 1);
    const cues = unionBankCues();
    const tail = ` · ${cues.length} cue(s)`;
    return sibs
      ? `${openLabel} + ${sibs} more ${sub === 'sound' ? 'sound' : 'vfx'} bank(s)${tail}`
      : `${openLabel}${tail}`;
  }

  async function fetchBankKindMesh(b, cid) {
    // One sibling's head payload through the same door the stage uses.
    // Failures are cached too, with their reason: a bank that will not
    // compile is named in the notice, never silently skipped.
    const entry = {status: 'loading', payload: null, error: '',
                    name: b.name, pid: b.id};
    BANK_KIND_MESHES.set(cid, entry);
    try {
      const ex = await apiCall('/api/mesh/' + encodeURIComponent(b.id)
        + '/' + encodeURIComponent(cid));
      if (ex && ex.ok && (ex.kind === 'sfx' || ex.kind === 'vfx')) {
        entry.status = 'ok';
        entry.payload = ex;
      } else {
        entry.status = 'fail';
        entry.error = (ex && ex.error) || 'not a compiling bank payload';
      }
    } catch (err) {
      entry.status = 'fail';
      entry.error = (err && err.message) || 'request failed';
    }
    return entry;
  }

  function ensureBankKindMeshes(sub) {
    // Ask for every sibling not yet cached. A 'loading' entry is already
    // in flight - its own completion repaints the tab - so this is
    // idempotent: switching views, pills and sub-pages never refetches.
    for (const {b, cid, ent} of bankSiblingEntries(sub)) {
      if (!cid) {
        if (!ent) BANK_KIND_MESHES.set(b.id + ':nohead',
          {status: 'fail', payload: null, error: 'no head commit yet',
           name: b.name, pid: b.id});
        continue;
      }
      if (ent) continue;
      fetchBankKindMesh(b, cid).then(() => renderBankTab());
    }
  }

  function bankAggNotice(sub) {
    // The honest lines under the showcase row: which same-kind banks
    // could not be read (amber, with the reason) and which are still
    // being read (plain zinc - it resolves, it is not a spinner).
    const failed = [], pending = [];
    for (const {b, ent} of bankSiblingEntries(sub)) {
      if (!ent) { pending.push(b.name); continue; }
      if (ent.status === 'fail') failed.push({name: b.name, why: ent.error});
      else if (ent.status === 'loading') pending.push(b.name);
    }
    return {failed, pending};
  }

  function bankAggNoticeHtml(notice) {
    if (!notice.failed.length && !notice.pending.length) return '';
    const rows = [];
    if (notice.failed.length) {
      rows.push(`
      <div class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-black/40 border border-amber-400/20">
        <span class="material-symbols-outlined text-[12px] text-amber-300 shrink-0">warning</span>
        <span class="font-mono text-[8.5px] text-amber-300/80 leading-relaxed">Could not read ${notice.failed.length} bank(s) — ${notice.failed.map(f =>
          `${escapeHtml(f.name)} (${escapeHtml(f.why || 'unreadable')})`).join(', ')} — their cues are not in this list.</span>
      </div>`);
    }
    if (notice.pending.length) {
      rows.push(`
      <div class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-black/40 border border-white/[0.07]">
        <span class="material-symbols-outlined text-[12px] text-zinc-500 shrink-0">downloading</span>
        <span class="font-mono text-[8.5px] text-zinc-500">Reading ${notice.pending.length} more bank(s)…</span>
      </div>`);
    }
    return rows.join('');
  }

  function cueKey(c) {
    // The card wiring's unique handle: two banks can share a cue name, so
    // every data attribute and every slider edit is keyed by bank AND
    // name. The edits map uses the same key inside bankCuesFromPayload.
    return (c.bankPid || '') + '|' + (c.name || '');
  }

  function transportCues() {
    // (2026.12.19-2) THE TRANSPORT PLAYS THE OPEN BANK, exactly as it
    // always has. The pills now name banks, so the same rule that scopes
    // the list scopes the transport: ALL or the open bank's own pill
    // plays every open cue; a sibling's pill hides them with an honest
    // NOTHING TO PLAY - the transport is the open bank's instrument, the
    // cards audition the rest of the kind.
    const cues = bankCues();
    const f = BANK_STATE.filter;
    return f === 'ALL' ? cues : cues.filter(c => c.bank === f);
  }

  function fireCue(cue, at) {
    // One cue through the viewport's own engines - groups fire their
    // layers with their millisecond offsets, exactly like the export.
    // (2026.12.19-6) A V2 row fires its SPEC (FX2/FX2Cue) - the real
    // recipe, every statement rendered - before any v1 fallback.
    if (cue.kind === 'group') {
      (cue.layers || []).forEach(layer => {
        const delay = (parseFloat(layer.delay) || 0) / Math.max(0.25, BANK_STATE.speed);
        setTimeout(() => fireLayer(layer, at), delay * 1000);
      });
      return;
    }
    if (cue.spec && cue.kind === 'sfx' && window.FX2Cue) {
      try { FX2Cue.playCue(cue.spec, { speed: BANK_STATE.speed }); return; } catch {}
    }
    if (cue.spec && cue.kind === 'fx' && window.FX2) {
      let pos = at;
      if (!(pos instanceof THREE.Vector3)) pos = new THREE.Vector3(0, 8, 0);
      try { FX2.play(cue.spec, pos.clone(), { bank: _bankSpecMap() }); return; } catch {}
    }
    fireLayer(cue.def, at);
  }

  /** The open payload's v2 effect map (name -> spec) - what at/on fires
   *  resolve against when the transport plays a v2 effect. */
  function _bankSpecMap() {
    const m = state.mesh;
    if (!m || !m.ok) return null;
    const out = {};
    for (const e of (m.effects || [])) if (e.spec) out[e.name] = e.spec;
    return out;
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
    // WHERE a transport-fired cue lands: the picked socket/bone on an
    // ATTACHED host, else the host's own centre, else the camera's look
    // point. No host is not an error - the bank plays standalone around
    // the anchor pad (the stage default since 2026.12.21-4).
    const host = window.__bankHost;
    if (host && !BANK_STATE.attach) {
      // (2026.12.21-4) host attached, no socket/bone picked: land on the
      // rig's own centre (buildRealMesh set modelCentreY) so attaching a
      // model VISIBLY relocates the cues onto it.
      try { return new THREE.Vector3(0, Math.max(2, modelCentreY || 6), 0); } catch {}
    }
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
      // (2026.12.19-2) a freshly opened bank starts unfiltered: the pill
      // the previous view left behind must not scope its first look.
      BANK_STATE.filter = 'ALL';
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
          ? bankUnionSubtitle(sub, libCount)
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
    // (2026.12.19-2) THE LIST IS THE WHOLE KIND'S, not the open bank's
    // alone. The union renders immediately from what is cached (the open
    // bank first - its mesh is already here, no fetch), the not-yet-read
    // siblings are asked for once, and the tab repaints itself as each
    // payload lands. Failures are named, never silently skipped.
    ensureBankKindMeshes(sub);
    const cues = unionBankCues();
    renderFilterPills(cues);
    const visible = cues.filter(c => BANK_STATE.filter === 'ALL'
      || c.bank === BANK_STATE.filter);
    // every render rebuilds the preview registry (84's shared loop drops
    // the old canvases on its next tick)
    if (typeof _vpPreviews !== 'undefined') _vpPreviews.length = 0;
    // (2026.12.16-7) THE SHOWCASE ROW - the directive's own words: which
    // model, which socket/bone, which clip, loop or not - and the honest
    // amber line when part of it does not fit that model.
    const showcaseRow = bankShowcaseRow(m);
    const notice = bankAggNotice(sub);
    const cards = visible.map((c, i) => cueCard(c, i)).join('');
    list.innerHTML = (showcaseRow || '')
      + bankAggNoticeHtml(notice)
      + (cards || '<div class="font-mono text-[10px] text-zinc-600 px-2 py-4">No cues under this filter.</div>');
    wireCueCards(list, visible);
    // (2026.12.21-4) THE SHOWCASE ROW'S ATTACH BUTTON - the bank author's
    // designated host as ONE CLICK, without leaving the tab. Detach by
    // picking "(no host)" in the transport's host picker.
    list.querySelectorAll('[data-bk-attach]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const pid = btn.getAttribute('data-bk-attach');
        if (!pid) return;
        BANK_STATE.hostPid = pid;
        BANK_STATE.attach = ''; BANK_STATE.anim = '';
        BANK_STATE.syncToClip = false;
        await loadHostManually();
        populateHostPicker(); populateCuePicker();
        paintSyncChip(); paintPlayTitle();
        renderBankTab();
      });
    });
    syncCardSelection();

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
    // [loop=]. (2026.12.21-4) it is an OFFER, not a hijack: the bank plays
    // itself standalone, and this row carries the directive's host as an
    // ATTACH button - the one-click model-side partake. The warnings say
    // what did not fit, in amber, with the fix.
    if (!m) return '';
    const bits = [];
    if (m.example) bits.push(`<span class="font-mono text-[9.5px] font-bold text-sky-200">${escapeHtml(m.example)}</span>`);
    if (m.socket) bits.push(`socket <span class="text-zinc-300">${escapeHtml(m.socket)}</span>`);
    if (m.bone) bits.push(`bone <span class="text-zinc-300">${escapeHtml(m.bone)}</span>`);
    if (m.anim) bits.push(`clip <span class="text-zinc-300">${escapeHtml(m.anim)}</span>`);
    if (m.loop) bits.push(`loop`);
    if (!bits.length) return '';
    const attached = !!(window.__bankHost && m.exampleProjectId
                      && BANK_STATE.hostPid === m.exampleProjectId);
    const attachBtn = m.exampleProjectId
      ? `<button data-bk-attach="${escapeHtml(m.exampleProjectId)}" class="px-2 h-6 rounded-full ${attached ? 'bg-amber-400/85 text-zinc-950' : 'bg-amber-400/15 hover:bg-amber-400/30 border border-amber-400/30 text-amber-200'} font-mono text-[9px] font-bold tactile-btn shrink-0" title="Attach ${escapeHtml(m.example || 'the showcase host')} — the bank's cues land on it; detach from the transport's host picker">
           ${attached ? 'ATTACHED' : 'ATTACH'}</button>`
      : '';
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
          ${attachBtn}
          <span class="font-mono text-[8.5px] text-zinc-500">the bank plays itself${m.example ? ' — attach to land the cues on the rig' : ''}</span>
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
    const key = cueKey(c);
    const pinned = BANK_STATE.pinned.some(x => cueKey(x) === key);
    const accent = c.kind === 'sfx' ? 'sky' : (isGroup ? 'fuchsia' : 'amber');
    const edits = BANK_STATE.sliderEdits[key] || {};
    const sel = cueKey(c) === BANK_STATE.selected;
    return `
    <div class="rounded-xl border ${sel ? 'border-amber-400/60 bg-amber-400/[0.07]' : 'bg-black/40 border-white/[0.07]'} flex flex-col cursor-pointer" data-bank-cue="${escapeHtml(key)}" title="${sel ? 'SELECTED — PLAY plays exactly this cue. Click again to hand the pass back.' : 'Click to SELECT this cue — PLAY then plays exactly it.'}">
      <div class="flex items-center gap-2 px-2 py-1.5">
        ${c.kind === 'fx' ? `<canvas data-bk-prev="${escapeHtml(key)}" width="108" height="44" class="rounded-lg bg-black/50 border border-white/[0.06] cursor-pointer shrink-0" title="Click to fire '${escapeHtml(c.name)}' on the stage"></canvas>` : ''}
        <button data-bk-play="${escapeHtml(key)}" class="w-6 h-6 rounded-full bg-${accent}-400/15 hover:bg-${accent}-400/30 border border-${accent}-400/30 text-${accent}-200 flex items-center justify-center tactile-btn shrink-0" title="Play this cue">
          <span class="material-symbols-outlined text-[13px]">${c.kind === 'sfx' ? 'volume_up' : 'bolt'}</span></button>
        <div class="min-w-0 flex-1 flex flex-col gap-0.5">
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[10.5px] text-zinc-100 truncate" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
            <span class="px-1 py-px rounded bg-${accent}-400/10 border border-${accent}-400/20 font-mono text-[8px] text-${accent}-300/90 uppercase shrink-0">${escapeHtml(String(c.shape).split(' ')[0])}</span>
          </div>
          <span class="flex items-center gap-1 min-w-0">
            ${bankChipHtml(c)}
            <span class="font-mono text-[8.5px] text-zinc-500 truncate">${cueSummary(c)}</span>
          </span>
        </div>
        <span class="font-mono text-[8.5px] text-zinc-500 shrink-0">${(c.seconds || 0).toFixed(2)}s</span>
        <button data-bk-loop="${escapeHtml(key)}" class="w-6 h-6 rounded-full text-zinc-500 hover:text-white flex items-center justify-center tactile-btn shrink-0" title="Loop this cue until clicked again">
          <span class="material-symbols-outlined text-[13px]">replay</span></button>
        <button data-bk-stage="${escapeHtml(key)}" class="px-2 h-6 rounded-full ${pinned ? 'bg-amber-400/85 text-zinc-950' : 'bg-amber-400/15 hover:bg-amber-400/30 border border-amber-400/30 text-amber-200'} font-mono text-[9px] font-bold tactile-btn shrink-0" title="Pin to the STAGE stack - fires with every STACKED beat">
          ${pinned ? '✓' : '+'} STAGE</button>
        <button data-bk-edit="${escapeHtml(key)}" class="w-6 h-6 rounded-full text-zinc-500 hover:text-white flex items-center justify-center tactile-btn shrink-0" title="Live parameter sliders">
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
      <div class="hidden px-3 pb-2 pt-1 border-t border-white/[0.05] flex-col gap-1.5" data-bk-sliders="${escapeHtml(key)}">
        ${sliderRow(c, 'life', 0.02, 2, 0.01, edits.life)}
        ${sliderRow(c, 'size', 0.2, 20, 0.1, edits.size)}
        ${sliderRow(c, 'count', 1, 64, 1, edits.count)}
        ${c.kind === 'sfx' ? sliderRow(c, 'gain', 0, 1, 0.01, edits.gain)
                           : sliderRow(c, 'speed', 0, 200, 1, edits.speed)}
        ${c.kind === 'sfx' ? sliderRow(c, 'freq', 40, 4000, 10, edits.freq) : ''}
      </div>
    </div>`;
  }

  function bankChipHtml(c) {
    // (2026.12.19-2) THE PROVENANCE CHIP - which bank the cue came from.
    // Same fuchsia "from a bank" language the AV drawer's rows use; the
    // full name rides the title, the pill with the same name filters to it.
    const nm = String(c.bank || '');
    if (!nm) return '';
    const short = nm.length > 14 ? nm.slice(0, 13) + '…' : nm;
    return `<span class="px-1 py-px rounded bg-fuchsia-400/10 border border-fuchsia-400/20 font-mono text-[8px] text-fuchsia-300/90 shrink-0" title="from the bank '${escapeHtml(nm)}'${c.open ? ' (the open bank)' : ''}">${escapeHtml(short)}</span>`;
  }

  function sliderRow(c, key, lo, hi, step, val) {
    const def = (c.kind === 'group' ? (c.layers || [])[0] : c.def) || {};
    const cur = val != null ? val : (def[key] != null ? def[key] : '');
    if (cur === '') return '';
    return `
      <div class="flex items-center gap-2">
        <span class="font-mono text-[8.5px] text-zinc-500 w-11 shrink-0">${escapeHtml(key)}</span>
        <input type="range" min="${lo}" max="${hi}" step="${step}" value="${cur}"
          data-bk-slider="${escapeHtml(cueKey(c))}:${escapeHtml(key)}"
          class="flex-1 h-1 accent-amber-400 cursor-pointer">
        <span class="font-mono text-[8.5px] text-zinc-400 w-10 text-right shrink-0" data-bk-sval="${escapeHtml(cueKey(c))}:${escapeHtml(key)}">${(+cur).toFixed(2)}</span>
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
    // (2026.12.19-2) ONE PILL PER BANK, derived from the union. The old
    // name-prefix pills could only ever cover the open bank's cue names;
    // across a whole kind they collapse into shared prefixes ('sfx_'
    // everywhere) and cap out at 12. A bank pill isolates ONE bank's cues
    // and matches the provenance chip on every card, so the filter says
    // exactly what the list is already labelling. The open bank leads.
    const openLabel = bankActive() ? bankLabelOf(state.mesh, getActiveProject()) : '';
    const banks = [];
    if (openLabel && cues.some(c => c.bank === openLabel)) banks.push(openLabel);
    for (const c of cues) {
      if (c.bank && c.bank !== openLabel && !banks.includes(c.bank)) banks.push(c.bank);
    }
    // a filter whose pill is gone (a bank renamed away, a payload that
    // will not read) must never sit as a dead filter
    if (cues.length && BANK_STATE.filter !== 'ALL' && !banks.includes(BANK_STATE.filter)) {
      BANK_STATE.filter = 'ALL';
    }
    const all = ['ALL', ...banks];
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
    // (2026.12.19-2) the wiring is keyed by cueKey (bank AND name): two
    // banks can share a cue name, and a bare-name lookup would wire the
    // first bank's card to the second bank's cue. The same key drives the
    // slider edits map inside bankCuesFromPayload.
    const byKey = Object.fromEntries(cues.map(c => [cueKey(c), c]));
    // (2026.12.21-4) THE ROW IS THE PICKER. Click a cue card to SELECT
    // it - PLAY then plays exactly that cue ("the thing that is
    // selected"); click it again to hand the pass back. The buttons, the
    // sliders and the fx canvas keep their own clicks.
    list.querySelectorAll('[data-bank-cue]').forEach(el => {
      el.addEventListener('click', ev => {
        if (ev.target.closest('button, input, canvas, select')) return;
        const key = el.getAttribute('data-bank-cue');
        BANK_STATE.selected = BANK_STATE.selected === key ? '' : key;
        populateCuePicker(); paintPlayTitle(); syncCardSelection();
      });
    });
    list.querySelectorAll('[data-bk-play]').forEach(b =>
      b.addEventListener('click', () => {
        const c = byKey[b.dataset.bkPlay];
        if (c) { fireCue(c, cueAnchor()); toast('CUE PLAYED', `${c.name}${c.bank ? ' · ' + c.bank : ''} · ${c.shape}`, 'ok'); }
      }));
    list.querySelectorAll('[data-bk-loop]').forEach(b => {
      let timer = 0;
      b.addEventListener('click', () => {
        const c = byKey[b.dataset.bkLoop];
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
        const key = b.dataset.bkStage;
        const c = byKey[key];
        if (!c) return;
        const idx = BANK_STATE.pinned.findIndex(x => cueKey(x) === key);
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
      const cue = byKey[cv.dataset.bkPrev];
      if (!cue || typeof _vpPreviews === 'undefined' || typeof _vpEmit !== 'function') return;
      // (2026.12.19-6) a v2 row previews from its SPEC (translated to the
      // toy's def shape by 84) - a pure-v2 bank no longer previews as a
      // generic default burst.
      const def = cue.def
        || (typeof _vpDefFromSpec === 'function' ? _vpDefFromSpec(cue.spec) : null)
        || {};
      const sim = { canvas: cv, ctx: cv.getContext('2d'),
                    def, parts: [], t: 0 };
      try { _vpEmit(sim, sim.def, 0.016); } catch {}
      _vpPreviews.push(sim);
      cv.addEventListener('click', () => {
        // (2026.12.21-4) firing a card's canvas ALSO selects it - what
        // you just saw is what PLAY will play.
        BANK_STATE.selected = cueKey(cue);
        populateCuePicker(); paintPlayTitle(); syncCardSelection();
        fireCue(cue, cueAnchor());
      });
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
        const cues = transportCues();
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

  /* ---- (2026.12.21-4) THE EFFECT PICKER + THE HONEST PLAY TITLE -------- */
  function populateCuePicker() {
    // One bank holds MANY named cues; this is how the operator (and the
    // AI) SWITCH BETWEEN THEM - "the ability to switch between the
    // multiple vfx that is part of a group". "(all N)" = PLAY runs the
    // bank in order; picking one cue makes PLAY play exactly it.
    const sel = document.getElementById('bank-tp-cue');
    if (!sel) return;
    const cues = bankCues();
    const opts = [`<option value="">(all ${cues.length} cue${cues.length === 1 ? '' : 's'})</option>`]
      .concat(cues.map(c =>
        `<option value="${escapeHtml(cueKey(c))}"${cueKey(c) === BANK_STATE.selected ? ' selected' : ''}>${escapeHtml(c.name)}</option>`));
    sel.innerHTML = opts.join('');
    sel.classList.toggle('hidden', !cues.length);
    if (!sel._wired) {
      sel._wired = true;
      sel.addEventListener('change', () => {
        BANK_STATE.selected = sel.value;
        paintPlayTitle(); syncCardSelection();
      });
    }
  }

  function hostName() {
    const p = BANK_STATE.hostPid && state.projects && state.projects[BANK_STATE.hostPid];
    return (window.__bankHost && p) ? p.name : '';
  }

  function playIntentText() {
    // The PLAY button's title is the contract, written before the click.
    const cues = transportCues();
    const at = hostName() ? `landing on ${hostName()}` : 'standalone - no model';
    if (BANK_STATE.selected) {
      const c = bankCues().find(x => cueKey(x) === BANK_STATE.selected);
      if (c) return `Play the SELECTED cue '${c.name}' (${(c.seconds || 0).toFixed(2)}s) — ${at}. Click again on the card to hand the pass back.`;
    }
    if (BANK_STATE.syncToClip && hostName() && BANK_STATE.anim) {
      return `SYNC: play clip '${BANK_STATE.anim}' on ${hostName()} and fire this bank's cues at its event frames`;
    }
    return `Play THIS BANK — ${cues.length} cue(s) in order, ${at}. Pick one effect in the EFFECT picker to play just it.`;
  }

  /** (2026.12.21-4) PLAY tells the truth BEFORE the click: what will
   *  play, where it lands, or why nothing can. */
  function paintPlayTitle() {
    const playBtn = document.getElementById('bank-tp-play');
    if (!playBtn) return;
    const cues = transportCues();
    const emptyReason = !bankCues().length
      ? 'this bank has no cues/effects yet - compile one first'
      : !cues.length ? 'no cues match the filter pill - pick ALL or this bank' : '';
    playBtn.disabled = !!emptyReason;
    playBtn.title = emptyReason || playIntentText();
    playBtn.classList.toggle('opacity-40', !!emptyReason);
    playBtn.classList.toggle('pointer-events-none', !!emptyReason);
  }

  /** (2026.12.21-4) the SYNC TO CLIP chip: it only exists when a host AND
   *  a clip are picked, and its lit state is the toggle itself. */
  function paintSyncChip() {
    const trig = document.getElementById('bank-tp-trigger');
    if (!trig) return;
    const usable = !!(window.__bankHost && BANK_STATE.hostPid && BANK_STATE.anim);
    trig.classList.toggle('hidden', !usable);
    trig.classList.toggle('text-amber-300', usable && BANK_STATE.syncToClip);
    trig.classList.toggle('bg-amber-400/15', usable && BANK_STATE.syncToClip);
    trig.title = 'SYNC TO CLIP — the model-side demonstration: play the host clip and fire this bank\'s cues at its fx=/sfx= event frames. '
      + (BANK_STATE.syncToClip ? 'ON — PLAY runs the synced demo.' : 'OFF (default) — PLAY plays the bank itself.');
  }

  /** (2026.12.21-4) the cards wear the selection: the row you clicked is
   *  the cue PLAY will play, one look across tab + transport. */
  function syncCardSelection() {
    const list = document.getElementById('bank-list');
    if (!list) return;
    list.querySelectorAll('[data-bank-cue]').forEach(el => {
      const on = el.getAttribute('data-bank-cue') === BANK_STATE.selected;
      el.classList.toggle('border-amber-400/60', on);
      el.classList.toggle('bg-amber-400/[0.07]', on);
    });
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

    // (2026.12.21-4) THE TRANSPORT STARTS STANDALONE. The showcase
    // directive used to auto-seed host + socket + clip, so PLAY inherited
    // the host's animation with the cues silently gated to its event
    // frames - "why is playing just plays the animation of the model and
    // not the thing that is selected?" Nothing is seeded anymore: the
    // bank plays ITSELF, the directive's host only LEADS the picker
    // (badged "· showcase", one click to attach), and SYNC is opt-in.
    if (BANK_STATE._initedFor !== state.activeProjectId) {
      BANK_STATE._initedFor = state.activeProjectId;
      BANK_STATE.hostPid = '';
      BANK_STATE.attach = '';
      BANK_STATE.anim = '';
      BANK_STATE.syncToClip = false;
      BANK_STATE.selected = '';
      BANK_STATE.loop = false;
      window.__bankHost = null;
    }
    // a selected cue that left with a filter or asset switch must not
    // survive as a dead selection
    if (BANK_STATE.selected
        && !bankCues().some(c => cueKey(c) === BANK_STATE.selected)) {
      BANK_STATE.selected = '';
    }
    populateHostPicker();
    populateCuePicker();
    paintSyncChip();
    renderStageStack();
    applyBankStageLook(true);
    // (2026.12.20-8) THE PLAY BUTTON TELLS THE TRUTH BEFORE the click -
    // and since 2026.12.21-4 it says the exact INTENT: what plays, where
    // it lands, or why nothing can.
    paintPlayTitle();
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
        BANK_STATE.syncToClip = false;
        await loadHostManually();
        populateAttachPicker(); populateAnimPicker();
        paintSyncChip(); paintPlayTitle();
      });
    }
    populateAttachPicker();
    populateAnimPicker();
  }

  async function loadHostManually() {
    // A host picked by hand is an ANCHOR for the bank's cues, never the
    // thing that plays: the bank still plays its own cues, they just
    // land on the picked rig. (2026.12.21-4) "NO HOST" NOW UPDATES -
    // selecting it used to null the anchor and leave the previous model
    // standing on the stage; the stage now rebuilds to the bank's own
    // stand-in and the badge says so.
    const pid = BANK_STATE.hostPid;
    const p = pid && state.projects[pid];
    if (!p) {
      window.__bankHost = null;
      BANK_STATE.attach = ''; BANK_STATE.anim = ''; BANK_STATE.syncToClip = false;
      if (typeof window.__bankShowStandalone === 'function') {
        try { window.__bankShowStandalone(); } catch {}
      }
      return;
    }
    const c = headCommitOf(p);
    if (!c) {
      window.__bankHost = null;
      toast('NO HOST LOADED', `${p.name} has no compiled head — the bank stays standalone.`, 'warn');
      return;
    }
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
        // (2026.12.21-4) the badge follows the ATTACHED state - which
        // model is on the stage and why - the same chip the stage build
        // paints for its own displays.
        if (typeof window.__paintBankStageBadge === 'function') {
          try { window.__paintBankStageBadge(state.mesh, ex, p.name); } catch {}
        }
      } else {
        toast('HOST DID NOT LOAD', `${p.name} has no renderable mesh — the bank stays standalone.`, 'warn');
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
      sel.addEventListener('change', () => { BANK_STATE.attach = sel.value; paintPlayTitle(); });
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
      // (2026.12.21-4) picking a clip MEANS the synced demo: it is the
      // clip's event frames that fire the cues, so the choice itself
      // switches SYNC on (and "(no clip)" switches it back off).
      sel.addEventListener('change', () => {
        BANK_STATE.anim = sel.value;
        BANK_STATE.syncToClip = !!sel.value && !!window.__bankHost;
        paintSyncChip(); paintPlayTitle();
      });
    }
  }

  function renderStageStack() {
    const host = document.getElementById('bank-stage-stack');
    if (!host) return;
    host.innerHTML = BANK_STATE.pinned.map(c => `
      <span class="px-1.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 font-mono text-[8.5px] font-bold text-amber-200 whitespace-nowrap" title="from the bank '${escapeHtml(c.bank || '')}'">${escapeHtml(c.name)}</span>`).join('');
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
        if (!window.__bankHost || !BANK_STATE.hostPid || !BANK_STATE.anim) {
          toast('SYNC NEEDS A HOST + CLIP',
            'Pick a host model and a clip in the transport first — SYNC fires the cues at that clip\'s event frames.', 'warn');
          return;
        }
        BANK_STATE.syncToClip = !BANK_STATE.syncToClip;
        paintSyncChip(); paintPlayTitle();
      });
    }
  }

  /* ---- (2026.12.21-4) THE BANK PASS (was: the "modelless demo") ---------
   * PLAY's default. The OPEN bank's cues run on the transport's own clock
   * - each cue at its scheduled beat, LOOP repeats the schedule, the
   * speed slider paces it - through the same fireCue/cueAnchor door the
   * cards use. No model required, none auto-attached; a picked host is
   * just where the cues land. (2026.12.19-2) transportCues(): the OPEN
   * bank under the current pill - never the sibling banks' cues. */
  function startModellessDemo(only) {
    const cues = (only && only.length) ? only : transportCues();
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
      `${cues.length} cue(s) · ${total.toFixed(1)}s · ${hostName() ? 'landing on ' + hostName() : 'standalone - no model'}${BANK_STATE.loop ? ' · looping' : ''}`, 'ok');
  }

  function startDemo() {
    // (2026.12.21-4) PLAY PLAYS THE BANK - "it should play the thing that
    // is SELECTED". Three honest routes, in precedence order:
    //   1. a SELECTED cue (the EFFECT picker / a clicked card) plays
    //      exactly that cue - loop and speed honoured;
    //   2. SYNC TO CLIP (explicit, off by default, host + clip picked)
    //      runs the MODEL-side demonstration - the clip poses the host
    //      and the cues fire at its event frames;
    //   3. otherwise the BANK PLAYS ITSELF: every open-bank cue in order.
    // A host is an ANCHOR the cues land on, never a hijack of PLAY.
    const host = window.__bankHost;
    if (BANK_STATE.selected) {
      const c = bankCues().find(x => cueKey(x) === BANK_STATE.selected);
      if (c) { startModellessDemo([c]); return; }
      BANK_STATE.selected = '';        // it left with a filter/asset switch
      populateCuePicker(); syncCardSelection();
    }
    if (BANK_STATE.syncToClip && host && BANK_STATE.anim) {
      startSyncedDemo();
      return;
    }
    startModellessDemo();
  }

  /* ---- (2026.12.21-4) THE SYNCED DEMO -----------------------------------
   * The MODEL-side demonstration: the host's clip plays on the transport
   * clock and the bank's cues fire at the clip's fx=/sfx= event frames.
   * OPT-IN (SYNC TO CLIP) and HONEST: a clip whose events wire NONE of
   * this bank's cues is refused up front - it used to play the model's
   * animation to the end with nothing firing, the exact "it just plays
   * the animation of the model and not the thing that is selected". */
  function startSyncedDemo() {
    const host = window.__bankHost;
    const clip = (host.payload.animations || {})[BANK_STATE.anim];
    if (!clip) { startModellessDemo(); return; }
    const cues = bankCues();
    const cueByName = Object.fromEntries(cues.map(c => [c.name, c]));
    const wired = new Set();
    for (const ev of (clip.events || [])) {
      const fxName = (ev.params && ev.params.fx) || (ev.type === 'fx' ? ev.name : '');
      const sfxName = (ev.params && ev.params.sfx) || (ev.type === 'sfx' ? ev.name : '');
      if (fxName && cueByName[fxName]) wired.add(fxName);
      if (sfxName && cueByName[sfxName]) wired.add(sfxName);
    }
    if (!wired.size) {
      toast('SYNC HAS NOTHING TO FIRE',
        `clip '${BANK_STATE.anim}' has no fx=/sfx= event naming any of this bank's ${cues.length} cue(s) — pick a clip that fires them, or turn SYNC off and PLAY plays the cues.`, 'warn');
      return;
    }
    BANK_STATE.playing = true;
    BANK_STATE.demoT = 0;
    BANK_STATE.firedEvents = {};
    const btn = document.getElementById('bank-tp-play');
    if (btn) btn.querySelector('span').textContent = 'pause';
    const byBone = {};
    (clip.keys || []).forEach(k => { (byBone[k.bone] = byBone[k.bone] || []).push(k); });
    Object.values(byBone).forEach(ks => ks.sort((a, b) => a.t - b.t));
    const D2R = Math.PI / 180;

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
          fireDemoEvents(dur);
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
      // fire the events this bank owns as the clip crosses them - the
      // whole point of SYNC, no second toggle inside the mode
      fireDemoEvents(at);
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
    toast('SYNC PLAYING',
      `${BANK_STATE.anim} on the host rig · ${wired.size}/${cues.length} cue(s) wired to its events · ${BANK_STATE.speed}x${BANK_STATE.loop ? ' · looping' : ''}`, 'ok');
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
        // (2026.12.19-6) the v2 spec rides the same manifest rows
        const spec2 = (kind === 'fx' ? state.mesh.fx2 : state.mesh.sfx2) || {};
        const sp = spec2[name];
        if (!def && !sp) { toast('NOT ON THIS ASSET', `${name} is not in the current payload - refresh the stage.`, 'warn'); return; }
        if (kind === 'fx') {
          const at = cueAnchor();
          if (sp && window.FX2) { try { FX2.play(sp, at); } catch {} }
          else if (window.VFX) { try { VFX.spawnFx(Object.assign({}, def), at); } catch {} }
          toast('EFFECT FIRED', `${name} · ${sp ? 'v2 spec' : (def.kind || '')}`, 'ok');
        } else {
          if (sp && window.FX2Cue) { try { FX2Cue.playCue(sp); } catch {} }
          else if (window.VFX) { try { VFX.playSfxDef(def, 1); } catch {} }
          toast('CUE PLAYED', `${name} · ${sp ? 'v2 spec' : (def.voice || '')}`, 'ok');
        }
      }));
  };
