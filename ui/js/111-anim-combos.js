/* =====================================================================
 * DesignBridge Studio - 111-anim-combos.js
 * ANIMATION COMBOS - sequences as a per-asset preset (2026.12.18-5).
 *
 * "add the feature of having the AI be able to make multiple animations
 *  go in a sequence - jumping, falling, landing - the AI customizes
 *  which animation in which time and the speed and every single detail,
 *  the visual effects for each and sound effects... a sandbox for the
 *  animations... combining multiple animations as a preset, and each
 *  character should be able to have those... and a batch where we can
 *  select multiple of them."
 *
 * One combo = a NAMED, ORDERED LIST OF STEPS over the clips the asset
 * already has. Each step carries its own SPEED (0.25-2x), an optional
 * HOLD (a beat frozen at the step's end), and the VFX + SFX fired when
 * the step starts - the same door the clip events use, so the log
 * chips, the particles and the audio behave exactly alike. The stage
 * clock runs the whole chain (05-stage-core combo player, 09-stage-bar
 * tick); the preset rides asset_meta, so the compilers and the export
 * bytes are untouched.
 *
 * Doors: the SETUP card (PLAY / EDIT / DELETE per combo), NEW COMBO
 * (the editor), COPY THE ASK (the strata.animcombo.v1 prompt over the
 * asset's REAL clips), PASTE THE REPLY (previewed, then applied), and
 * BATCH APPLY (the same set to every ticked rig whose clips match -
 * each rig is judged against its OWN clip list first, and one that is
 * missing a step's clip is a reported FAIL row, never a silent skip).
 * The stage-bar COMBO chip plays any of them from the transport.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const COMBO_FORMAT = 'strata.animcombo.v1';
  const COMBO_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

  /* ------------------------------------------------------------------
   * STATE + LOADING - the open asset's combos ride state.animCombos.
   * ------------------------------------------------------------------ */
  async function loadCombos() {
    const p = getActiveProject();
    if (!p || !API.LIVE) { state.animCombos = []; comboPaintChip(); return; }
    try {
      const r = await apiCall('/api/animcombo/get', {
        method: 'POST', body: JSON.stringify({ projectId: p.id }),
      });
      state.animCombos = (r && r.ok) ? (r.combos || []) : [];
      state.comboClips = (r && r.clips) || [];
      state.comboFx = (r && r.fx) || [];
      state.comboSfx = (r && r.sfx) || [];
      // (2026.12.23-7) THE COUNT THE CHIPS READ. The library rows and
      // the grid cards now count this asset's sequences off
      // metaCounts.anim_combos (121-seq-badges.js, the backend's slim+
      // full contract). The server just told the truth for THIS asset,
      // so the mirror is kept in step here - only on an answered read,
      // never on a failure, and only while p is still the live entry.
      if (r && r.ok && state.projects[p.id] === p) {
        if (!p.metaCounts || typeof p.metaCounts !== 'object') p.metaCounts = {};
        p.metaCounts.anim_combos = (state.animCombos || []).length;
      }
    } catch {
      state.animCombos = [];
    }
    paintComboCard();
    comboPaintChip();
    // (2026.12.23-7) the SETUP card header's SEQUENCES · n chip
    // (36-setup-groups.js owns the node) rides every combo mutation.
    if (window.__seqSetupCountPaint) { try { window.__seqSetupCountPaint(); } catch {} }
    // (2026.12.21-3) the ANIMATE modal's sequences panel stays in
    // breath with every combo door: an editor save, a pasted reply, a
    // plan's sequence step - all of them land here.
    if (window.__seqRowsPaint) { try { window.__seqRowsPaint(); } catch {} }
  }

  /* ------------------------------------------------------------------
   * (2026.12.23-7) VISIBILITY ON APPLY - "MAKE SURE THAT THE
   * SEQUENTIAL ANIMATION FEATURE ... IT'S SAVED PROPERLY AND WE CAN
   * SEE IT AND IT'S PART OF THE MODEL THING." A paste landed, the
   * toast said so, and the library rows still looked like the model
   * had nothing: the counts the seq chips read (metaCounts, the
   * 121-seq-badges.js contract) were never refreshed. Every apply
   * path now funnels through seqAfterApply - the door's own rows
   * carry each touched asset's honest `total`, those land in
   * state.projects[..].metaCounts.anim_combos, the open asset's
   * count is re-read from the server by loadCombos(), and the
   * existing renderAll() repaints the rows so the chips appear the
   * moment the sequences do: single paste, editor save, batch apply
   * and delete alike. Absent or non-number totals are skipped, so
   * an older server simply keeps its silence.
   * ------------------------------------------------------------------ */
  function seqCountsFromRows(rows) {
    (rows || []).forEach(row => {
      if (!row || row.status !== 'OK') return;
      const p = row.projectId && state.projects[row.projectId];
      const total = row.total;
      if (!p || typeof total !== 'number' || !Number.isFinite(total) || total < 0) return;
      if (!p.metaCounts || typeof p.metaCounts !== 'object') p.metaCounts = {};
      p.metaCounts.anim_combos = total;
    });
  }

  async function seqAfterApply(r) {
    try { seqCountsFromRows(r && r.rows); } catch {}
    await loadCombos();       // truth for the open asset + its count sync
    if (typeof renderAll === 'function') { try { renderAll(); } catch {} }
  }

  /** The clip inventory the editor offers: the mesh payload when the
   *  stage has it, the server read otherwise. */
  function comboClipNames() {
    const fromMesh = Object.keys((state.mesh && state.mesh.animations) || {});
    if (fromMesh.length) return fromMesh.sort();
    return (state.comboClips || []).map(c => c.name).filter(Boolean).sort();
  }

  function comboFxNames() {
    const fromMesh = Object.keys((state.mesh && state.mesh.fx) || {});
    return [...new Set([...(state.comboFx || []), ...fromMesh])].sort();
  }

  function comboSfxNames() {
    const fromMesh = Object.keys((state.mesh && state.mesh.sfx) || {});
    return [...new Set([...(state.comboSfx || []), ...fromMesh])].sort();
  }

  /* ------------------------------------------------------------------
   * THE SETUP CARD - one row per combo, doors in the header.
   * ------------------------------------------------------------------ */
  function paintComboCard() {
    const card = document.getElementById('combo-card');
    if (!card) return;
    const p = getActiveProject();
    const track = p ? resolvedTrack(p) : '';
    const combos = state.animCombos || [];
    const riggish = ['auto', 'model', 'prop', 'structure'].includes(track);
    const clips = comboClipNames();
    const show = riggish && (combos.length || clips.length);
    card.classList.toggle('hidden', !show);
    card.classList.toggle('flex', show);
    if (!show) return;

    const sub = document.getElementById('combo-card-sub');
    if (sub) {
      sub.textContent = clips.length
        ? `${clips.length} clip(s) · ${combos.length} combo(s)`
        : 'animate the rig first - no clips yet';
    }

    const rows = document.getElementById('combo-card-rows');
    rows.innerHTML = combos.length ? combos.map(c => `
      <div class="px-2.5 py-2 rounded-xl border border-white/[0.08] bg-black/30 flex items-center gap-2 min-w-0">
        <span class="material-symbols-outlined text-[13px] text-violet-300/90 shrink-0">queue_play_next</span>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[10.5px] text-zinc-100 truncate">${escapeHtml(c.label || c.name)}</div>
          <div class="font-mono text-[9px] text-zinc-500 truncate"
               title="${escapeHtml((c.steps || []).map(s => s.clip).join(' → '))}">
            ${escapeHtml((c.steps || []).map(s => `${s.clip}${+s.speed !== 1 ? ` @${s.speed}x` : ''}`).join(' → '))}
            ${c.loop ? ' · ↻ loops' : ''}
          </div>
        </div>
        <button class="px-2 py-0.5 rounded-full bg-violet-400/15 hover:bg-violet-400/30 border border-violet-400/35 font-mono text-[9px] font-bold text-violet-200 tactile-btn shrink-0" data-combo-play="${escapeHtml(c.name)}">PLAY</button>
        <button class="w-6 h-6 rounded-md bg-white/[0.06] hover:bg-white/[0.15] border border-white/[0.1] flex items-center justify-center text-zinc-300 tactile-btn shrink-0" data-combo-edit="${escapeHtml(c.name)}" title="Edit this sequence"><span class="material-symbols-outlined text-[12px]">edit</span></button>
        <button class="w-6 h-6 rounded-md bg-red-500/10 hover:bg-red-500/30 border border-red-400/20 flex items-center justify-center text-red-300 tactile-btn shrink-0" data-combo-del="${escapeHtml(c.name)}" title="Delete this sequence"><span class="material-symbols-outlined text-[12px]">delete</span></button>
      </div>`).join('')
      : `<div class="px-2.5 py-2 rounded-xl border border-dashed border-white/[0.09] font-mono text-[9.5px] text-zinc-500">
           No sequences yet - NEW COMBO chains this asset's ${clips.length} clip(s), or COPY THE ASK and let the AI author whole sets.</div>`;

    rows.querySelectorAll('[data-combo-play]').forEach(b =>
      b.addEventListener('click', async () => {
        const nm = b.dataset.comboPlay;
        if (typeof comboStart === 'function' && comboStart(nm)) {
          toast('COMBO RUNNING', `${nm} - the stage plays the steps in order.`, 'ok');
        }
      }));
    rows.querySelectorAll('[data-combo-edit]').forEach(b =>
      b.addEventListener('click', () => openComboEditor(b.dataset.comboEdit)));
    rows.querySelectorAll('[data-combo-del]').forEach(b =>
      b.addEventListener('click', async () => {
        const nm = b.dataset.comboDel;
        const go = await askConfirm({
          title: 'DELETE THE COMBO?',
          body: `"${nm}" is removed from this asset's presets. Its clips are untouched.`,
          confirmLabel: 'DELETE', danger: true,
        });
        if (!go) return;
        const rest = (state.animCombos || []).filter(c => c.name !== nm);
        try {
          const r = await withBusy('SAVING…', () => apiCall('/api/animcombo/apply', {
            method: 'POST',
            body: JSON.stringify({ projectId: getActiveProject().id, combos: rest, replace: true }),
          }));
          await seqAfterApply(r);        // (2026.12.23-7) rows + count + repaint
          toast('COMBO DELETED', nm, 'ok');
        } catch (err) { toast('DELETE FAILED', err.message, 'err'); }
      }));

    const note = document.getElementById('combo-card-note');
    if (note) {
      note.textContent = combos.length
        ? `The stage-bar COMBO chip plays any of these from the transport.`
        : '';
    }
  }

  /* ------------------------------------------------------------------
   * THE EDITOR - one modal, one combo, its steps.
   * ------------------------------------------------------------------ */
  function comboEditorDom() {
    let root = document.getElementById('combo-editor-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'combo-editor-modal';
    root.className = 'hidden fixed inset-0 z-[430] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-[24px] bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden"
           data-desc="Compose a sequence: steps run in order, each on one of the asset's real clips, each at its own speed with an optional hold and the effect + sound it fires when it starts. PLAY previews it on the stage before you save."
           data-desc-key="combo-editor">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-7 h-7 rounded-lg bg-violet-400/10 border border-violet-400/25 flex items-center justify-center text-violet-300 shrink-0">
            <span class="material-symbols-outlined text-[15px]">queue_play_next</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-xs font-bold text-white uppercase tracking-wide">ANIMATION COMBO — <span id="ce-mode">NEW</span></div>
            <div class="font-mono text-[9.5px] text-zinc-400 mt-[3px]" id="ce-sub">steps run in order on the asset's own clips</div>
          </div>
          <button id="ce-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
            <span class="material-symbols-outlined text-[14px]">close</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-3" id="ce-body"></div>
        <div class="px-5 py-3 border-t border-white/[0.08] flex items-center gap-2 shrink-0">
          <button class="px-3 py-1.5 rounded-full bg-violet-400/15 hover:bg-violet-400/30 border border-violet-400/35 font-mono text-[10px] font-bold text-violet-200 tactile-btn" id="ce-play">PLAY ON THE STAGE</button>
          <span class="font-mono text-[10px] text-zinc-500" id="ce-tally"></span>
          <div class="flex-1"></div>
          <button class="px-4 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn" id="ce-cancel">CANCEL</button>
          <button class="px-4 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold shadow-glow-white tactile-btn" id="ce-save">SAVE COMBO</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) comboEditorClose(); });
    root.querySelector('#ce-close').addEventListener('click', () => comboEditorClose());
    root.querySelector('#ce-cancel').addEventListener('click', () => comboEditorClose());
    root.querySelector('#ce-play').addEventListener('click', () => comboEditorPreview());
    root.querySelector('#ce-save').addEventListener('click', () => comboEditorSave());
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) comboEditorClose();
    });
    return root;
  }

  let ceCombo = null;        // the draft combo
  let ceOriginal = null;     // the name it had (edit mode)

  function openComboEditor(existingName) {
    const root = comboEditorDom();
    const clips = comboClipNames();
    if (!clips.length) {
      toast('NO CLIPS YET',
        'This asset has no animation clips. Run the ANIMATE round first - a combo sequences clips that exist.', 'warn');
      return;
    }
    const src = existingName
      ? (state.animCombos || []).find(c => c.name === existingName) : null;
    ceOriginal = src ? src.name : null;
    ceCombo = src
      ? JSON.parse(JSON.stringify(src))
      : { name: '', label: '', loop: false, steps: [{ clip: clips[0], speed: 1, hold: 0, vfx: '', sfx: '' }] };
    root.classList.remove('hidden');
    root.classList.add('flex');
    root.querySelector('#ce-mode').textContent = src ? 'EDIT' : 'NEW';
    comboEditorRender();
  }

  function comboEditorClose() {
    const root = document.getElementById('combo-editor-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
    if (window.__studio && typeof window.__studio.comboStop === 'function') window.__studio.comboStop();
  }

  function comboEditorRender() {
    const root = document.getElementById('combo-editor-modal');
    const body = root.querySelector('#ce-body');
    const clips = comboClipNames();
    const fxList = comboFxNames();
    const sfxList = comboSfxNames();
    const opts = (list, sel, empty) => (empty ? '<option value="">— none —</option>' : '')
      + list.map(n => `<option value="${escapeHtml(n)}"${n === sel ? ' selected' : ''}>${escapeHtml(n)}</option>`).join('');
    const speedOpts = sel => COMBO_SPEEDS.map(v =>
      `<option value="${v}"${Math.abs(+sel - v) < 0.001 ? ' selected' : ''}>${v}x</option>`).join('');

    body.innerHTML = `
      <div class="flex items-center gap-2 flex-wrap">
        <div class="min-w-0">
          <label class="font-mono text-[9.5px] text-zinc-500 uppercase block mb-1">NAME (the preset's id)</label>
          <input id="ce-name" spellcheck="false" value="${escapeHtml(ceCombo.name || '')}" placeholder="jump_land"
            class="w-44 bg-black/60 border border-white/[0.1] rounded-xl px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 focus:outline-none focus:border-violet-400/50"/>
        </div>
        <div class="min-w-0 flex-1">
          <label class="font-mono text-[9.5px] text-zinc-500 uppercase block mb-1">LABEL (what it reads as)</label>
          <input id="ce-label" spellcheck="false" value="${escapeHtml(ceCombo.label || '')}" placeholder="Jump · Fall · Land"
            class="w-full bg-black/60 border border-white/[0.1] rounded-xl px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 focus:outline-none focus:border-violet-400/50"/>
        </div>
        <label class="flex items-center gap-1.5 cursor-pointer tactile-btn shrink-0 self-end mb-1"
               title="The whole sequence repeats until stopped">
          <input type="checkbox" id="ce-loop" class="accent-violet-400" ${ceCombo.loop ? 'checked' : ''}/>
          <span class="font-mono text-[10px] font-semibold text-zinc-300">LOOP</span>
        </label>
      </div>
      <div class="flex flex-col gap-1.5" id="ce-steps">
        ${ceCombo.steps.map((st, i) => `
        <div class="px-2.5 py-2 rounded-xl border border-white/[0.09] bg-black/30 flex items-center gap-2 flex-wrap min-w-0" data-ce-step="${i}">
          <span class="w-5 h-5 rounded-full bg-violet-400/15 border border-violet-400/30 font-mono text-[9.5px] font-bold text-violet-200 flex items-center justify-center shrink-0">${i + 1}</span>
          <select data-ce-clip="${i}" class="bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10.5px] text-zinc-200 max-w-[130px] shrink-0" title="The clip this step plays">
            ${opts(clips, st.clip)}
          </select>
          <select data-ce-speed="${i}" class="bg-black/60 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200 shrink-0" title="This step's own playback speed">
            ${speedOpts(st.speed)}
          </select>
          <label class="flex items-center gap-1 shrink-0" title="Seconds the pose freezes at this step's end (0 = none)">
            <span class="font-mono text-[8.5px] text-zinc-600">HOLD</span>
            <input type="number" min="0" max="3" step="0.05" value="${+st.hold || 0}" data-ce-hold="${i}"
              class="w-12 bg-black/60 border border-white/[0.1] rounded-lg px-1 py-1 font-mono text-[10px] text-zinc-200 focus:outline-none"/>
          </label>
          <select data-ce-vfx="${i}" class="bg-black/60 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200 shrink-0 max-w-[120px]" title="The effect fired when this step starts (this asset's effects, or a pattern-bank name)">
            ${opts(fxList, st.vfx, true)}
          </select>
          <select data-ce-sfx="${i}" class="bg-black/60 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200 shrink-0 max-w-[120px]" title="The sound cue fired when this step starts">
            ${opts(sfxList, st.sfx, true)}
          </select>
          <div class="flex-1"></div>
          <button class="w-6 h-6 rounded-md bg-white/[0.06] hover:bg-white/[0.15] border border-white/[0.1] flex items-center justify-center text-zinc-300 tactile-btn shrink-0" data-ce-up="${i}" title="Move up"><span class="material-symbols-outlined text-[13px]">arrow_upward</span></button>
          <button class="w-6 h-6 rounded-md bg-white/[0.06] hover:bg-white/[0.15] border border-white/[0.1] flex items-center justify-center text-zinc-300 tactile-btn shrink-0" data-ce-down="${i}" title="Move down"><span class="material-symbols-outlined text-[13px]">arrow_downward</span></button>
          <button class="w-6 h-6 rounded-md bg-red-500/10 hover:bg-red-500/30 border border-red-400/20 flex items-center justify-center text-red-300 tactile-btn shrink-0" data-ce-del="${i}" title="Remove this step"><span class="material-symbols-outlined text-[13px]">close</span></button>
        </div>`).join('')}
      </div>
      <button id="ce-add" class="self-start px-2 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn">+ ADD STEP</button>`;

    const readBack = () => {
      ceCombo.name = (root.querySelector('#ce-name') || {}).value || '';
      ceCombo.label = (root.querySelector('#ce-label') || {}).value || '';
      ceCombo.loop = !!(root.querySelector('#ce-loop') || {}).checked;
      ceCombo.steps.forEach((st, i) => {
        st.clip = (root.querySelector(`[data-ce-clip="${i}"]`) || {}).value || st.clip;
        st.speed = +(root.querySelector(`[data-ce-speed="${i}"]`) || {}).value || 1;
        st.hold = Math.max(0, Math.min(3, +((root.querySelector(`[data-ce-hold="${i}"]`) || {}).value || 0)));
        st.vfx = (root.querySelector(`[data-ce-vfx="${i}"]`) || {}).value || '';
        st.sfx = (root.querySelector(`[data-ce-sfx="${i}"]`) || {}).value || '';
      });
    };
    body.querySelectorAll('select, input').forEach(el =>
      el.addEventListener('change', () => { readBack(); comboEditorTally(); }));

    body.querySelector('#ce-add').addEventListener('click', () => {
      readBack();
      ceCombo.steps.push({ clip: comboClipNames()[0], speed: 1, hold: 0, vfx: '', sfx: '' });
      comboEditorRender();
    });
    body.querySelectorAll('[data-ce-up]').forEach(b => b.addEventListener('click', () => {
      readBack(); const i = +b.dataset.ceUp;
      if (i > 0) { [ceCombo.steps[i - 1], ceCombo.steps[i]] = [ceCombo.steps[i], ceCombo.steps[i - 1]]; comboEditorRender(); }
    }));
    body.querySelectorAll('[data-ce-down]').forEach(b => b.addEventListener('click', () => {
      readBack(); const i = +b.dataset.ceDown;
      if (i < ceCombo.steps.length - 1) { [ceCombo.steps[i + 1], ceCombo.steps[i]] = [ceCombo.steps[i], ceCombo.steps[i + 1]]; comboEditorRender(); }
    }));
    body.querySelectorAll('[data-ce-del]').forEach(b => b.addEventListener('click', () => {
      readBack();
      if (ceCombo.steps.length > 1) { ceCombo.steps.splice(+b.dataset.ceDel, 1); comboEditorRender(); }
    }));
    comboEditorTally();
  }

  function comboEditorTally() {
    const el = document.getElementById('ce-tally');
    if (!el || !ceCombo) return;
    const clipDurs = (state.mesh && state.mesh.animations) || {};
    let total = 0;
    ceCombo.steps.forEach(st => {
      const c = clipDurs[st.clip];
      total += ((c && c.duration) || 0.5) / Math.max(0.25, +st.speed || 1) + (+st.hold || 0);
    });
    el.textContent = `${ceCombo.steps.length} step(s) · ≈${total.toFixed(2)}s per run${ceCombo.loop ? ' · ↻' : ''}`;
  }

  function comboEditorPreview() {
    if (!ceCombo) return;
    const draft = JSON.parse(JSON.stringify(ceCombo));
    draft.name = draft.name || 'combo_preview';
    // Stage the draft so the player can reach it, then run it.
    state.animCombos = (state.animCombos || []).filter(c => c.name !== draft.name);
    state.animCombos.push(draft);
    if (typeof comboStart === 'function' && comboStart(draft.name)) {
      toast('PREVIEWING', `${draft.name} runs on the stage - nothing is saved yet.`, 'ok');
    }
  }

  async function comboEditorSave() {
    if (!ceCombo) return;
    const p = getActiveProject();
    if (!p) return;
    if (!String(ceCombo.name || '').trim()) {
      toast('NAME IT', 'The combo needs a name - it is the preset\'s id.', 'warn');
      return;
    }
    const rest = (state.animCombos || []).filter(c => c.name !== ceOriginal && c.name !== ceCombo.name);
    const body = { projectId: p.id, combos: [...rest, ceCombo] };
    try {
      const r = await withBusy('SAVING THE COMBO…', () => apiCall('/api/animcombo/apply', {
        method: 'POST', body: JSON.stringify(body),
      }));
      const row = (r.rows || [])[0] || {};
      if (row.status !== 'OK') {
        toast('REFUSED', row.error || 'The combo did not validate.', 'err');
        return;
      }
      if (row.warnings) {
        toast('SAVED, WITH NOTES', `${row.warnings} effect/cue name(s) are not on this asset - they fire via the pattern bank.`, 'warn');
      } else {
        toast('COMBO SAVED', `${ceCombo.name}: ${(ceCombo.steps || []).length} step(s).`, 'ok');
      }
      comboEditorClose();
      await seqAfterApply(r);            // (2026.12.23-7) rows + count + repaint
    } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
  }

  /* ------------------------------------------------------------------
   * THE ASK + THE PASTE DOOR - the AI round trip over real clips.
   * ------------------------------------------------------------------ */
  async function copyComboAsk(extraIds) {
    const p = getActiveProject();
    const ids = (extraIds && extraIds.length ? extraIds : (p ? [p.id] : []));
    if (!ids.length) { toast('NO RIG', 'Open a rig first.', 'warn'); return; }
    try {
      const r = await withBusy('BUILDING THE ASK…', () => apiCall('/api/animcombo/prompt', {
        method: 'POST', body: JSON.stringify({ projectIds: ids }),
      }));
      if (!r.ok) { toast('ASK REFUSED', r.error || '', 'err'); return; }
      await copyTextRobust(r.prompt);
      toast('COMBO ASK COPIED',
        ids.length === 1 ? 'covers the open asset\'s real clips - paste the reply here'
                         : `covers ${ids.length} rigs, one @asset block each`, 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  async function pasteComboReply() {
    const p = getActiveProject();
    if (!p) return;
    const text = await askText({
      title: 'PASTE THE COMBO REPLY',
      label: 'strata.animcombo.v1 reply',
      help: 'Paste the AI\'s JSON (fenced or bare). It is validated against this asset\'s REAL clips - a step naming a clip the rig does not have is refused and named.',
      multiline: true, confirmLabel: 'PREVIEW + APPLY',
      placeholder: '{ "format": "strata.animcombo.v1", "combos": [ ... ] }',
    });
    if (text === null || !String(text).trim()) return;
    try {
      const dry = await withBusy('VALIDATING…', () => apiCall('/api/animcombo/apply', {
        method: 'POST',
        body: JSON.stringify({ projectId: p.id, text, dryRun: true }),
      }));
      const row = (dry.rows || [])[0] || {};
      if (row.status !== 'OK') {
        toast('REFUSED', row.error || 'No valid combos in that reply.', 'err');
        return;
      }
      const skipNote = (row.skipped || []).length
        ? `<div class="font-mono text-[9.5px] text-amber-300 mt-1.5">skipped for this rig: ${escapeHtml((row.skipped || []).join(' · '))}</div>` : '';
      const go = await askConfirm({
        title: `APPLY ${(row.combos || []).length} COMBO(S)?`,
        bodyHtml: `<div class="font-mono text-[10.5px] text-zinc-300 leading-relaxed">${escapeHtml(row.combos.join(', '))} — ${(row.steps || 0)} steps validated against ${escapeHtml(p.name)}'s clips.`
          + (row.warnings ? ` ${row.warnings} effect/cue name(s) ride the pattern bank.` : '') + skipNote + '</div>',
        confirmLabel: 'APPLY',
      });
      if (!go) return;
      const done = await withBusy('APPLYING…', () => apiCall('/api/animcombo/apply', {
        method: 'POST', body: JSON.stringify({ projectId: p.id, text }),
      }));
      await seqAfterApply(done);        // (2026.12.23-7) rows + count + repaint
      toast('COMBOS APPLIED', `${row.combos.length} sequence(s) on ${p.name}.`, 'ok');
    } catch (err) { toast('PASTE FAILED', err.message, 'err'); }
  }

  /* ------------------------------------------------------------------
   * THE BATCH DOOR - the same sequences to many rigs, each judged
   * against its OWN clips first. One editor, one preview, one apply.
   * ------------------------------------------------------------------ */
  function comboBatchDom() {
    let root = document.getElementById('combo-batch-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'combo-batch-modal';
    root.className = 'hidden fixed inset-0 z-[430] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-[24px] bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden"
           data-desc="Give several rigs the same sequences: tick the rigs, SET FROM THIS ASSET copies the open asset's combos, PREVIEW judges every ticked rig against its own clips (a rig missing a step's clip is named, never silently skipped), then APPLY writes the passes."
           data-desc-key="combo-batch">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-7 h-7 rounded-lg bg-violet-400/10 border border-violet-400/25 flex items-center justify-center text-violet-300 shrink-0">
            <span class="material-symbols-outlined text-[15px]">groups</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-xs font-bold text-white uppercase tracking-wide">COMBO BATCH</div>
            <div class="font-mono text-[9.5px] text-zinc-400 mt-[3px]" id="cb-sub">the same sequences, every rig judged against its own clips</div>
          </div>
          <button id="cb-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
            <span class="material-symbols-outlined text-[14px]">close</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-3" id="cb-body">
          <div class="font-mono text-[10.5px] text-zinc-500 py-8 text-center">reading the workspace…</div>
        </div>
        <div class="px-5 py-3 border-t border-white/[0.08] flex items-center gap-2 shrink-0 flex-wrap">
          <button class="px-3 py-1.5 rounded-full bg-violet-400/15 hover:bg-violet-400/30 border border-violet-400/35 font-mono text-[10px] font-bold text-violet-200 tactile-btn" id="cb-from">SET FROM THIS ASSET</button>
          <button class="px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[10px] font-semibold text-zinc-200 tactile-btn" id="cb-preview">PREVIEW</button>
          <span class="font-mono text-[10px] text-zinc-500 min-w-0 flex-1 truncate" id="cb-count"></span>
          <button class="px-4 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold shadow-glow-white tactile-btn" id="cb-apply" disabled>APPLY</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) comboBatchClose(); });
    root.querySelector('#cb-close').addEventListener('click', () => comboBatchClose());
    root.querySelector('#cb-from').addEventListener('click', () => comboBatchFrom());
    root.querySelector('#cb-preview').addEventListener('click', () => comboBatchSend(true));
    root.querySelector('#cb-apply').addEventListener('click', () => comboBatchSend(false));
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) comboBatchClose();
    });
    return root;
  }

  let cbAssets = [];           // [{id,name,include}]
  let cbDraft = null;          // the combos the batch carries
  let cbPreviewRows = null;

  async function comboBatchOpen() {
    const root = comboBatchDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    cbDraft = JSON.parse(JSON.stringify(state.animCombos || []));
    cbPreviewRows = null;
    await comboBatchLoad();
  }

  function comboBatchClose() {
    const root = document.getElementById('combo-batch-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  async function comboBatchLoad() {
    const body = document.getElementById('cb-body');
    try {
      const r = await apiCall('/api/animcombo/prompt', {
        method: 'POST', body: JSON.stringify({ listOnly: true }),
      });
      const mine = getActiveProject() || {};
      cbAssets = (r.assets || []).map(a => ({
        id: a.id, name: a.name, clips: a.clips,
        include: a.id === mine.id,
      }));
    } catch { cbAssets = []; }
    comboBatchRender();
  }

  function comboBatchFrom() {
    if (!(state.animCombos || []).length) {
      toast('NOTHING TO SET', 'The open asset has no combos yet - compose some first.', 'warn');
      return;
    }
    cbDraft = JSON.parse(JSON.stringify(state.animCombos));
    cbPreviewRows = null;
    comboBatchRender();
    toast('SET FROM THIS ASSET',
      `${cbDraft.length} combo(s) ride the batch - PREVIEW judges each rig.`, 'ok');
  }

  function comboBatchRender() {
    const body = document.getElementById('cb-body');
    if (!body) return;
    const names = (cbDraft || []).map(c => c.label || c.name);
    const ticked = cbAssets.filter(a => a.include).length;
    const chips = names.length
      ? names.map(n => `<span class="inline-flex items-center px-1.5 py-0.5 rounded-lg bg-violet-400/10 border border-violet-400/25 font-mono text-[9.5px] text-violet-200">${escapeHtml(n)}</span>`).join(' ')
      : '<span class="font-mono text-[9.5px] text-zinc-600">no combos set - SET FROM THIS ASSET, or save one first</span>';
    const prev = cbPreviewRows ? `
      <div class="flex flex-col gap-1">
        ${cbPreviewRows.map(r => `
          <div class="px-2.5 py-1.5 rounded-xl border ${r.status === 'OK' ? 'border-emerald-400/30 bg-emerald-400/[0.05]' : 'border-red-400/30 bg-red-400/[0.06]'} flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[13px] shrink-0 ${r.status === 'OK' ? 'text-emerald-300' : 'text-red-300'}">${r.status === 'OK' ? 'task_alt' : 'error'}</span>
            <span class="font-mono text-[10px] text-zinc-100 shrink-0">${escapeHtml(r.name)}</span>
            <span class="font-mono text-[9px] ${r.status === 'OK' ? 'text-emerald-200/80' : 'text-red-200/90'} truncate">${escapeHtml(r.status === 'OK'
              ? `${(r.combos || []).length} combo(s) · ${r.steps || 0} steps${r.warnings ? ` · ${r.warnings} note(s)` : ''}${(r.skipped || []).length ? ` · ${(r.skipped || []).length} skipped for this rig` : ''}`
              : (r.error || 'refused'))}</span>
            ${(r.skipped || []).length ? `<span class="font-mono text-[8.5px] text-amber-300/90 truncate" title="${escapeHtml((r.skipped || []).join(' · '))}">${escapeHtml((r.skipped || []).map(s => s.split(':')[0]).join(', '))}</span>` : ''}
          </div>`).join('')}
      </div>` : '';
    body.innerHTML = `
      <div class="flex items-center gap-2 flex-wrap">
        <span class="font-mono text-[9.5px] font-bold text-zinc-300 uppercase shrink-0">THE SET</span>
        ${chips}
        <label class="flex items-center gap-1.5 cursor-pointer tactile-btn shrink-0 ml-auto" title="Replace each ticked rig's combos instead of merging">
          <input type="checkbox" id="cb-replace" class="accent-violet-400"/>
          <span class="font-mono text-[9.5px] text-zinc-400">REPLACE theirs</span>
        </label>
      </div>
      <div class="font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider">
        ${cbAssets.length} rig(s) with clips · <span class="${ticked ? 'text-emerald-300' : 'text-zinc-500'}">${ticked} ticked</span>
      </div>
      <div class="flex flex-col gap-1.5">
        ${cbAssets.map(a => `
          <div class="px-2.5 py-2 rounded-xl border border-white/[0.08] bg-black/30 flex items-center gap-2 min-w-0">
            <input type="checkbox" class="accent-violet-400 shrink-0" data-cb-include="${escapeHtml(a.id)}" ${a.include ? 'checked' : ''}/>
            <span class="font-mono text-[10.5px] text-zinc-100 truncate flex-1">${escapeHtml(a.name)}</span>
            <span class="font-mono text-[9px] text-zinc-500 shrink-0">${a.clips} clip(s)</span>
          </div>`).join('') || '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">No rigs with clips yet.</div>'}
      </div>
      ${prev}`;
    body.querySelectorAll('[data-cb-include]').forEach(el =>
      el.addEventListener('change', () => {
        const a = cbAssets.find(x => x.id === el.dataset.cbInclude);
        if (a) a.include = el.checked;
        comboBatchTally();
      }));
    comboBatchTally();
  }

  function comboBatchTally() {
    const el = document.getElementById('cb-count');
    const btn = document.getElementById('cb-apply');
    const n = cbAssets.filter(a => a.include).length;
    const has = (cbDraft || []).length;
    if (el) el.textContent = has ? `${n} ticked · ${cbDraft.length} combo(s) in the set` : 'no combos in the set';
    if (btn) btn.disabled = !(n && has);
  }

  async function comboBatchSend(dry) {
    const ids = cbAssets.filter(a => a.include).map(a => a.id);
    if (!ids.length || !(cbDraft || []).length) return;
    try {
      const r = await withBusy(dry ? 'JUDGING EVERY RIG…' : 'APPLYING…', () => apiCall('/api/animcombo/apply', {
        method: 'POST',
        body: JSON.stringify({
          assetIds: ids, combos: cbDraft,
          replace: !!(document.getElementById('cb-replace') || {}).checked,
          dryRun: dry,
        }),
      }));
      cbPreviewRows = r.rows || [];
      comboBatchRender();
      const fails = cbPreviewRows.filter(x => x.status !== 'OK');
      if (dry) {
        toast(fails.length ? 'PREVIEW: SOME REFUSED' : 'PREVIEW: ALL PASS',
          fails.length ? `${fails.length} rig(s) are missing clips - named below.` : `${cbPreviewRows.length} rig(s) can take the set.`, fails.length ? 'warn' : 'ok');
        return;
      }
      if (fails.length === cbPreviewRows.length && cbPreviewRows.length) {
        toast('NOTHING WRITTEN', 'Every rig was refused - see the rows.', 'err');
        return;
      }
      const ok = cbPreviewRows.filter(x => x.status === 'OK');
      const skipped = ok.reduce((n, x) => n + (x.skipped || []).length, 0);
      toast('BATCH APPLIED',
        `${ok.length} rig(s) now carry the set${skipped ? ` · ${skipped} combo(s) skipped where clips were missing (named per rig)` : ''}.`, skipped ? 'warn' : 'ok');
      comboBatchClose();
      await seqAfterApply(r);           // (2026.12.23-7) every rig's count + repaint
    } catch (err) { toast('BATCH FAILED', err.message, 'err'); }
  }

  /* ------------------------------------------------------------------
   * (2026.12.25-10) THE STAGE-BAR CHIP - THE SEQUENCE PICKER, the same
   * door as the animation chip's. The operator's demand, verbatim:
   *
   *   "another thing to fix is the sequence of move thing. we need to
   *    make sure that the sequence of move should be the same design ui
   *    wise as the animation. IT SHOULD POP UPWARDS NOT DOWNWARDS AND
   *    SHOULD WHEN HOVERED SHOW THE DISPLAY FIRST. EXACTLY THE SAME UI
   *    TYPE AS THE ANIMATION DESIGN."
   *
   * The SEQUENCES chip sits in the same bottom dock as the ANIMATION
   * chip, but its menu was a bare list that popped DOWNWARD from a chip
   * already at the screen's edge - no glass, no stats, no preview, no
   * edit door - while its sibling opens the real clip picker
   * (82-clip-picker.js): a glass pod, per-row stats, a detached hover
   * display, an edit pencil, smart placement. This is that exact UI
   * for sequences, the differences being only what a sequence IS:
   *
   *   - UP FIRST: the picker sits ABOVE the dock chip (the same
   *     geometry the clip picker holds from its anchor), falling under
   *     it only on an impossibly short screen.
   *   - THE DISPLAY FIRST: hovering a row paints the sequence display -
   *     the whole step chain, each step's speed / wait / hold / fx /
   *     sfx, a red "missing" where a step names a clip the rig no
   *     longer has - BEFORE any click; the only pointer-active thing on
   *     the display is its deliberate PLAY button.
   *   - rows carry honest stats (steps, loop/once, an estimate computed
   *     from the rig's REAL clips); the pencil opens the editor; a live
   *     sequence gets the red STOP row; the LIVE SPEED footer rides on
   *     top of every step's own authored speed, and is not painted at
   *     all when the stage's global-speed hooks are absent.
   * ------------------------------------------------------------------ */

  /** One chain's honest length, computed from the rig's REAL clips
   *  (clipsOf() is the stage's own inventory, so the estimate is what
   *  will actually play): every step contributes its clip's duration at
   *  the step's clamped speed plus its wait and hold. Every read is
   *  guarded, planArr-style - a corrupt combo never paints NaN - and a
   *  step whose clip is missing keeps its row but contributes no
   *  duration. */
  function seqPickComboEstimate(combo) {
    const clips = (typeof clipsOf === 'function') ? (clipsOf() || {}) : {};
    const steps = (combo && Array.isArray(combo.steps)) ? combo.steps : [];
    let total = 0;
    steps.forEach(st => {
      if (!st || typeof st !== 'object') return;
      const clip = st.clip != null ? clips[st.clip] : null;
      const dur = (clip && Number.isFinite(+clip.duration)) ? +clip.duration : 0;
      const spd = Math.max(0.25, Math.min(2, +st.speed || 1));
      if (dur > 0) total += dur / spd;
      total += Math.max(0, +st.wait || 0) + Math.max(0, +st.hold || 0);
    });
    return Math.round((total || 0) * 10) / 10;
  }

  /** One step's chip row on the hover display. `clips` is the rig's
   *  real inventory, so a step naming a clip the rig lost shows red and
   *  says "missing" - the honest display, read BEFORE anything runs. */
  function seqPickStepRow(st, i, clips) {
    st = (st && typeof st === 'object') ? st : {};
    const clipName = String(st.clip ?? '');
    const has = !!clipName
      && Object.prototype.hasOwnProperty.call(clips, clipName)
      && !!clips[clipName];
    const num = v => Math.round(v * 100) / 100;
    const spd = Math.max(0.25, Math.min(2, +st.speed || 1));
    const wait = Math.max(0, +st.wait || 0);
    const hold = Math.max(0, +st.hold || 0);
    const vfx = st.vfx ? String(st.vfx) : '';
    const sfx = st.sfx ? String(st.sfx) : '';
    return `
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="relative z-10 w-5 h-5 rounded-full bg-violet-400/15 border border-violet-400/30 font-mono text-[9.5px] font-bold text-violet-200 flex items-center justify-center shrink-0">${i + 1}</span>
        <span class="font-mono text-[9.5px] truncate ${has ? 'text-emerald-200' : 'text-red-300'}">${escapeHtml(clipName || 'unnamed clip')}</span>
        ${has ? '' : '<span class="px-1 rounded-md bg-red-400/10 border border-red-400/25 font-mono text-[8px] text-red-300 shrink-0">missing</span>'}
        ${Math.abs(spd - 1) > 0.001 ? `<span class="px-1 rounded-md bg-sky-400/10 border border-sky-400/25 font-mono text-[8px] text-sky-200 shrink-0" title="This step's own playback speed">×${num(spd)}</span>` : ''}
        ${wait > 0 ? `<span class="px-1 rounded-md bg-amber-400/10 border border-amber-400/25 font-mono text-[8px] text-amber-200 shrink-0" title="Waits this long before this step starts">wait ${num(wait)}s</span>` : ''}
        ${hold > 0 ? `<span class="px-1 rounded-md bg-white/[0.06] border border-white/[0.1] font-mono text-[8px] text-zinc-300 shrink-0" title="Freezes the pose this long at the step's end">hold ${num(hold)}s</span>` : ''}
        ${vfx ? `<span class="material-symbols-outlined text-[12px] text-violet-300 shrink-0" title="${escapeHtml('fx: ' + vfx)}">blur_on</span>` : ''}
        ${sfx ? `<span class="material-symbols-outlined text-[12px] text-sky-300 shrink-0" title="${escapeHtml('sfx: ' + sfx)}">graphic_eq</span>` : ''}
      </div>`;
  }

  let seqHoverGraceId = 0;   // the 150ms hide grace - reaching the display's PLAY button cancels it

  function seqPickHoverGraceStart() {
    if (seqHoverGraceId) clearTimeout(seqHoverGraceId);
    seqHoverGraceId = setTimeout(() => { seqHoverGraceId = 0; seqPickHoverHide(); }, 150);
  }

  function seqPickHoverHide() {
    if (seqHoverGraceId) { clearTimeout(seqHoverGraceId); seqHoverGraceId = 0; }
    const card = document.getElementById('seq-hover-pop');
    if (card) card.classList.add('hidden');
  }

  /** THE DISPLAY - created on demand, one detached card that mirrors
   *  the clip hover card's chrome (#clip-hover-pop) and floats one
   *  z-step above the picker. It is a ghost - pointer-events-none -
   *  except the single deliberate act it offers: the PLAY button. */
  function seqPickHoverCard() {
    let card = document.getElementById('seq-hover-pop');
    if (card) return card;
    card = document.createElement('div');
    card.id = 'seq-hover-pop';
    card.className = 'hidden fixed z-[150] w-[268px] rounded-2xl glass-pod-panel border border-white/15 shadow-2xl overflow-hidden pointer-events-none';
    card.innerHTML = `
      <div class="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-white/[0.08]">
        <span class="material-symbols-outlined text-[14px] text-violet-300">queue_play_next</span>
        <span class="font-mono text-[10px] font-bold text-white truncate" data-sh-name>sequence</span>
        <span class="font-mono text-[9px] text-zinc-500 ml-auto shrink-0" data-sh-total>≈0.0s</span>
      </div>
      <div class="relative flex flex-col gap-1 px-2.5 py-2 max-h-[52vh] overflow-y-auto" data-sh-steps></div>
      <div class="px-2.5 py-1.5 border-t border-white/[0.08]">
        <button class="w-full px-2 py-1 rounded-full bg-violet-400/15 hover:bg-violet-400/30 border border-violet-400/35 font-mono text-[9px] font-bold text-violet-200 tactile-btn pointer-events-auto" data-sh-play>PLAY THIS SEQUENCE</button>
        <div class="font-mono text-[8px] text-zinc-500 mt-1 leading-tight text-center">the main stage is not touched — click the row to play it</div>
      </div>`;
    document.body.appendChild(card);
    const play = card.querySelector('[data-sh-play]');
    // reaching the button keeps the display up; leaving it lets the
    // grace close it; clicking it plays and closes everything.
    play.addEventListener('pointerenter', () => {
      if (seqHoverGraceId) { clearTimeout(seqHoverGraceId); seqHoverGraceId = 0; }
    });
    play.addEventListener('pointerleave', () => seqPickHoverGraceStart());
    play.addEventListener('click', () => {
      const nm = card._ccName;
      seqPickClose();
      if (nm && typeof comboStart === 'function') { try { comboStart(nm); } catch {} }
    });
    return card;
  }

  /** Paint THE SEQUENCE DISPLAY for one combo and place it beside the
   *  picker: LEFT-BESIDE when there is room, RIGHT-BESIDE otherwise,
   *  tops aligned, clamped on screen - placed after the content paints,
   *  the same doctrine the picker itself holds. */
  function seqPickHoverShow(name, picker) {
    const combo = (state.animCombos || []).find(c => c && c.name === name);
    if (!combo || !picker) return;
    const card = seqPickHoverCard();
    card._ccName = combo.name;
    card.querySelector('[data-sh-name]').textContent = String(combo.label || combo.name || '');
    card.querySelector('[data-sh-total]').textContent = `≈${seqPickComboEstimate(combo).toFixed(1)}s`;
    const stepsBox = card.querySelector('[data-sh-steps]');
    const clips = (typeof clipsOf === 'function') ? (clipsOf() || {}) : {};
    const steps = Array.isArray(combo.steps) ? combo.steps : [];
    // the connector is the vertical ordering plus the left rail that
    // threads the step dots together
    stepsBox.innerHTML = steps.length
      ? '<div class="absolute left-[19.5px] top-[10px] bottom-[10px] w-px bg-violet-400/25"></div>'
        + steps.map((st, i) => seqPickStepRow(st, i, clips)).join('')
      : '<div class="font-mono text-[9px] text-zinc-500 py-1">no steps yet - the pencil edits this sequence</div>';
    card.classList.remove('hidden');
    const pr = picker.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    let left = pr.left - cr.width - 10;         // LEFT-BESIDE is preferred
    if (left < 8) left = pr.right + 10;         // no room: RIGHT-BESIDE
    if (left + cr.width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - cr.width - 8);
    let top = pr.top;                           // tops aligned with the picker
    if (top < 8) top = 8;
    if (top + cr.height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - cr.height - 8);
    card.style.left = Math.round(left) + 'px';
    card.style.top = Math.round(top) + 'px';
    if (seqHoverGraceId) { clearTimeout(seqHoverGraceId); seqHoverGraceId = 0; }
  }

  /** The one close path: cleanup, remove, display down. The clip
   *  picker keeps a module-level close for the same reason - anything
   *  (the display's PLAY button included) can end the door. */
  function seqPickClose() {
    const root = document.getElementById('combo-chip-menu');
    if (root) {
      if (root._ccCleanup) { try { root._ccCleanup(); } catch {} }
      root.remove();
    }
    seqPickHoverHide();
  }

  /** THE PICKER - openClipPicker's skeleton, over sequences. */
  function comboSeqPicker() {
    const chip = document.getElementById('combo-chip');
    if (!chip) return;
    if (document.getElementById('combo-chip-menu')) { seqPickClose(); return; }  // the toggle, as ever
    const combos = state.animCombos || [];
    const liveInfo = (window.__studio && window.__studio.combo) || null;
    const liveName = liveInfo ? String(liveInfo.name || '') : '';

    const root = document.createElement('div');
    root.id = 'combo-chip-menu';    // the id the old menu owned - the toggle and any test keep finding it
    root.className = 'fixed z-[140] w-72 max-h-[62vh] overflow-y-auto rounded-2xl glass-pod-panel p-2 flex flex-col gap-1 shadow-2xl';
    root.style.border = '1px solid rgba(255,255,255,0.14)';
    root.style.overscrollBehavior = 'contain';   // #clip-picker-pop's css rule, inline: this file owns no css

    const row = c => {
      const name = String((c && c.name) || '');
      const label = String((c && (c.label || c.name)) || '');
      const steps = (c && Array.isArray(c.steps)) ? c.steps : [];
      const loop = !!(c && c.loop);
      const on = !!liveName && name === liveName;
      const est = seqPickComboEstimate(c);
      return `<div class="group flex items-center gap-0.5 ${on ? 'bg-white/[0.10] rounded-xl' : ''}">
        <button data-cc-pick="${escapeHtml(name)}" data-cc-hover="${escapeHtml(name)}"
          class="cc-row flex-1 min-w-0 flex flex-col gap-0.5 px-2 py-1.5 rounded-xl text-left tactile-btn ${on ? '' : 'hover:bg-white/[0.08]'}">
          <span class="flex items-center gap-1.5 min-w-0">
            <span class="material-symbols-outlined text-[13px] shrink-0 ${on ? 'text-emerald-300' : 'text-violet-300/90'}">queue_play_next</span>
            <span class="font-mono text-[10px] truncate ${on ? 'text-white font-semibold' : 'text-zinc-200'}">${escapeHtml(label)}</span>
            ${loop ? '<span class="material-symbols-outlined text-[11px] text-sky-300 shrink-0" title="the whole chain repeats">replay</span>' : ''}
            ${on ? '<span class="material-symbols-outlined text-[12px] text-emerald-300 shrink-0 ml-auto" title="playing now">graphic_eq</span>' : ''}
          </span>
          <span class="font-mono text-[8.5px] text-zinc-500 flex items-center gap-1.5 pl-[22px]">
            <span>${steps.length} step${steps.length === 1 ? '' : 's'}</span><span>·</span>
            <span>${loop ? 'loop' : 'once'}</span><span>·</span>
            <span>≈${est.toFixed(1)}s</span>
          </span>
        </button>
        <button data-cc-edit="${escapeHtml(name)}" title="Edit this sequence - steps, speeds, effects"
          class="w-6 h-6 shrink-0 rounded-lg text-zinc-600 hover:text-white hover:bg-white/[0.12] flex items-center justify-center tactile-btn opacity-0 group-hover:opacity-100 transition-opacity">
          <span class="material-symbols-outlined text-[13px]">edit</span></button>
      </div>`;
    };

    // the live-speed footer only paints on a stage that owns the knobs
    const speedOk = typeof window.__comboGlobalSpeed === 'function'
      && typeof window.__comboSetGlobalSpeed === 'function';

    root.innerHTML = `
      <div class="flex items-center gap-1.5 px-1 pb-1 pt-0.5 shrink-0">
        <span class="material-symbols-outlined text-[13px] text-violet-300">queue_play_next</span>
        <span class="font-mono text-[9.5px] font-bold text-zinc-200 uppercase tracking-wide">Sequences</span>
        <span class="font-mono text-[8.5px] text-zinc-500 truncate">${combos.length} combo${combos.length === 1 ? '' : 's'}</span>
        <div class="flex-1"></div>
        <span class="font-mono text-[8px] text-zinc-600">hover previews</span>
      </div>
      ${combos.length ? combos.map(c => row(c || {})).join('') : `
        <div class="px-2 py-3 flex flex-col items-center gap-2 text-center">
          <div class="font-mono text-[10px] text-zinc-300">No sequences yet.</div>
          <div class="font-mono text-[9px] text-zinc-500 leading-relaxed">Sequences are named chains of this asset's clips - compose one here, in the SETUP card's ANIMATION COMBOS, or write them with a plan's {"op":"sequence"} step.</div>
          <button data-cc-compose class="mt-0.5 px-3.5 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10px] font-bold shadow-glow-white tactile-btn">COMPOSE ONE</button>
        </div>`}
      ${liveInfo ? `
        <button data-cc-stop class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl hover:bg-red-500/15 font-mono text-[10.5px] text-red-300 tactile-btn text-left shrink-0">
          <span class="material-symbols-outlined text-[13px]">stop_circle</span> STOP THE SEQUENCE</button>` : ''}
      ${speedOk ? `
        <div class="flex items-center gap-2 px-2 pt-1 mt-0.5 border-t border-white/[0.08] shrink-0" title="Rides on top of every step's own authored speed - the stage keeps running; nothing rewrites the preset.">
          <span class="font-mono text-[8.5px] font-bold text-zinc-400 uppercase tracking-wide shrink-0">Live speed</span>
          <input type="range" min="0.25" max="2" step="0.05" value="1" class="flex-1 min-w-0 accent-violet-400" data-cc-speed/>
          <span class="font-mono text-[9px] text-zinc-300 tabular-nums w-9 text-right shrink-0" data-cc-speedval>×1.00</span>
        </div>` : ''}`;
    document.body.appendChild(root);

    // PLACEMENT - UP FIRST. The chip lives in the bottom dock, so the
    // picker sits ABOVE it, exactly like the animation picker beside
    // it. Measure after the append; flip and clamp as one final truth.
    const chipRect = chip.getBoundingClientRect();
    const r = root.getBoundingClientRect();
    let left = chipRect.left;
    if (left + r.width > window.innerWidth - 8) left = window.innerWidth - r.width - 8;
    if (left < 8) left = 8;
    let top = chipRect.top - r.height - 8;     // POP UPWARDS, NOT DOWNWARDS
    if (top < 8) top = chipRect.bottom + 6;     // impossibly short screen: fall below
    top = Math.min(top, Math.max(8, window.innerHeight - r.height - 8));
    root.style.left = Math.round(left) + 'px';
    root.style.top = Math.round(top) + 'px';

    // (2026.12.16-2, mirrored from the clip picker) THE POINTER'S SIDE:
    // the root is the scroll container, so focusing it puts the wheel
    // and the keyboard on the list where they belong; no focus ring -
    // focus here means input ownership, not a visual state.
    root.tabIndex = -1;
    root.style.outline = 'none';
    try { root.focus({ preventScroll: true }); } catch {}

    // the rows: click plays, the pencil edits
    root.querySelectorAll('[data-cc-pick]').forEach(b =>
      b.addEventListener('click', () => {
        const nm = b.dataset.ccPick;
        seqPickClose();
        if (nm && typeof comboStart === 'function') { try { comboStart(nm); } catch {} }
      }));
    root.querySelectorAll('[data-cc-edit]').forEach(b =>
      b.addEventListener('click', e => {
        e.stopPropagation();
        seqPickClose();
        openComboEditor(b.dataset.ccEdit);
      }));
    const stopBtn = root.querySelector('[data-cc-stop]');
    if (stopBtn) stopBtn.addEventListener('click', () => {
      seqPickClose();
      if (window.__studio && typeof window.__studio.comboStop === 'function') window.__studio.comboStop();
    });
    const composeBtn = root.querySelector('[data-cc-compose]');
    if (composeBtn) composeBtn.addEventListener('click', () => {
      seqPickClose();
      openComboEditor(null);
    });

    // LIVE SPEED - the row is only painted when both hooks exist, and
    // the calls are guarded again, so an older stage never carries a
    // dead knob.
    const slider = root.querySelector('[data-cc-speed]');
    const readout = root.querySelector('[data-cc-speedval]');
    if (slider) {
      let cur = 1;
      try { cur = +window.__comboGlobalSpeed() || 1; } catch { cur = 1; }
      slider.value = String(Math.max(0.25, Math.min(2, cur)));
      if (readout) readout.textContent = `×${(+slider.value).toFixed(2)}`;
      slider.addEventListener('input', () => {
        const v = Math.max(0.25, Math.min(2, +slider.value || 1));
        if (readout) readout.textContent = `×${v.toFixed(2)}`;
        try { window.__comboSetGlobalSpeed(v); } catch {}
      });
    }

    // THE DISPLAY FIRST: a row's pointerenter paints the sequence
    // display before any click - what the chain IS, on the card.
    root.querySelectorAll('[data-cc-hover]').forEach(b =>
      b.addEventListener('pointerenter', () => seqPickHoverShow(b.dataset.ccHover, root)));
    // leaving the PICKER starts the 150ms grace; landing on the
    // display's PLAY button cancels it, so the display can be read.
    root.addEventListener('pointerleave', e => {
      const card = document.getElementById('seq-hover-pop');
      if (card && e.relatedTarget && card.contains(e.relatedTarget)) return;
      seqPickHoverGraceStart();
    });

    // the close contract, exactly the clip picker's: outside
    // pointerdown, Escape, and a scroll that is not the list's own.
    function ccOutside(e) {
      const card = document.getElementById('seq-hover-pop');
      if (root.contains(e.target)
          || (chip.contains && chip.contains(e.target))
          || (card && card.contains(e.target))) return;
      seqPickClose();
    }
    function ccEsc(e) {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      seqPickClose();
    }
    function ccScroll(e) {
      // a real scroll's target is the element that scrolled (a Node);
      // a synthetic scroll dispatched straight at window is not one,
      // and contains() would throw - killing the close contract with
      // it - so the Node test keeps every scroll honest.
      if (e.target instanceof Node && root.contains(e.target)) return;   // the list's own wheel - keep it open
      seqPickClose();                        // anything under us moved: the anchor is lost
    }
    setTimeout(() => {
      document.addEventListener('pointerdown', ccOutside, true);
      window.addEventListener('keydown', ccEsc, true);
      window.addEventListener('scroll', ccScroll, true);
    }, 0);
    root._ccCleanup = () => {
      seqPickHoverHide();
      document.removeEventListener('pointerdown', ccOutside, true);
      window.removeEventListener('keydown', ccEsc, true);
      window.removeEventListener('scroll', ccScroll, true);
    };
  }

  /** The old name stays as the door's alias - the DOMContentLoaded
   *  wiring below keeps working untouched. */
  function comboChipMenu() { return comboSeqPicker(); }

  /** The test hook: one honest read of the door - open, whether it
   *  sits ABOVE its chip (the demanded direction), how many sequence
   *  rows it carries, and whether the hover display is up right now. */
  window.__seqPickerInfo = () => {
    const root = document.getElementById('combo-chip-menu');
    const chip = document.getElementById('combo-chip');
    let up = false;
    if (root && chip) up = root.getBoundingClientRect().top < chip.getBoundingClientRect().top;
    const card = document.getElementById('seq-hover-pop');
    return {
      open: !!root,
      up,
      rows: root ? root.querySelectorAll('[data-cc-pick]').length : 0,
      hoverCard: !!card && !card.classList.contains('hidden'),
    };
  };

  /* ------------------------------------------------------------------
   * WIRING
   * ------------------------------------------------------------------ */
  document.addEventListener('DOMContentLoaded', () => {
    const chip = document.getElementById('combo-chip');
    if (chip) chip.addEventListener('click', comboChipMenu);
    const on = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };
    on('combo-new-btn', () => openComboEditor(null));
    on('combo-ask-btn', () => copyComboAsk());
    on('combo-paste-btn', () => pasteComboReply());
    on('combo-batch-btn', () => comboBatchOpen());
    (function waitForState() {
      if (typeof state !== 'undefined' && state && state.projects) {
        loadCombos();
      } else setTimeout(waitForState, 400);
    })();
  });

  window.loadCombos = loadCombos;
  window.paintComboCard = paintComboCard;
  window.openComboEditor = openComboEditor;
  window.comboBatchOpen = comboBatchOpen;
