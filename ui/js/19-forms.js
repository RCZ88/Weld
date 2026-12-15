/* =====================================================================
 * DesignBridge Studio - 19-forms.js
 * BLOCKS ALLOWED - the CORE_12 forms catalogue cards.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * BLOCKS ALLOWED
   * A building may use a subset of the twelve forms - an era has not unlocked
   * arches yet, or a shack should not be made of girders. The list goes into
   * the prompt and the compiler rejects anything outside it, because a rule
   * that is only asked for is a rule that is sometimes ignored.
   * ===================================================================== */
  const CORE_12 = ['cube', 'slab_half', 'plate_quarter', 'stair', 'slope_45',
    'slope_corner', 'chamfer_edge', 'column', 'girder', 'corbel_arch',
    'channel_trough', 'trim_edge'];
  const FORM_BASIC = ['cube', 'slab_half', 'stair', 'column'];
  const FORM_GLYPH = { cube: '#', slab_half: '_', plate_quarter: '.', stair: 'S',
    slope_45: '/', slope_corner: 'v', chamfer_edge: 'c', column: 'I',
    girder: 'H', corbel_arch: 'A', channel_trough: 'U', trim_edge: '-' };

  function allowedForms() {
    const f = activeStyle().forms;
    return Array.isArray(f) && f.length ? f.filter(x => CORE_12.includes(x)) : CORE_12.slice();
  }

  function renderFormsCard() {
    const card = document.getElementById('forms-card');
    if (!card) return;
    const p = getActiveProject();
    const show = !!p && resolvedTrack(p) === 'structure';
    card.classList.toggle('hidden', !show);
    card.classList.toggle('flex', show);
    if (!show) return;
    const on = allowedForms();
    // What the building actually uses, beside what it is allowed to use.
    const used = (state.mesh && state.mesh.formCounts) || {};
    const cells = (state.mesh && state.mesh.cellCount) || 0;
    const usedNames = Object.keys(used);
    document.getElementById('forms-count').textContent =
      (on.length === CORE_12.length ? 'all 12' : `${on.length} of 12`)
      + (cells ? ` · using ${usedNames.length} across ${cells} cells` : '');
    document.getElementById('forms-chips').innerHTML = CORE_12.map(f => {
      const live = on.includes(f);
      const n = used[f] || 0;
      // A block in use but not allowed is the state that matters most: the
      // compiler is already failing the document, so the chip says so.
      const bad = n > 0 && !live;
      return `<button class="form-chip px-1.5 py-1 rounded-lg font-mono text-[9.5px] font-semibold tactile-btn ${
        bad ? 'bg-red-500/25 text-red-200 border border-red-400/40'
            : live ? (n ? 'bg-white text-zinc-950' : 'bg-white/35 text-zinc-800')
                   : 'bg-black/35 text-zinc-500 hover:text-zinc-200 border border-white/[0.07]'}"
        data-form="${f}" title="${escapeHtml(f)}${n ? ` — ${n} cell${n === 1 ? '' : 's'} in use` : ' — not used'}${bad ? ', but not allowed' : ''}">`
        + `<span class="opacity-60 mr-1">${FORM_GLYPH[f]}</span>${escapeHtml(f.replace(/_/g, ' '))}`
        + (n ? `<span class="ml-1 opacity-70">${n}</span>` : '')
        + `</button>`;
    }).join('');
    document.querySelectorAll('.form-chip').forEach(el => el.addEventListener('click', () => {
      const f = el.dataset.form;
      const next = allowedForms();
      const i = next.indexOf(f);
      if (i < 0) next.push(f);
      else if (next.length > 1) next.splice(i, 1);
      else { toast('AT LEAST ONE', 'A building has to be made of something.', 'warn'); return; }
      setStyle({ forms: CORE_12.filter(x => next.includes(x)) });
      renderFormsCard();
      refreshPromptPreview();
    }));
    document.getElementById('forms-all').onclick = () => {
      setStyle({ forms: CORE_12.slice() }); renderFormsCard(); refreshPromptPreview();
    };
    document.getElementById('forms-basic').onclick = () => {
      setStyle({ forms: FORM_BASIC.slice() }); renderFormsCard(); refreshPromptPreview();
    };
  }

  function renderTrackCard() {
    const p = getActiveProject();
    const card = document.getElementById('track-card');
    if (!card) return;
    const set = p ? p.track : 'model';
    const eff = resolvedTrack(p);
    const mm = trackMismatch(p);
    document.querySelectorAll('.track-btn').forEach(b => {
      const on = b.dataset.track === set;
      b.className = `track-btn py-1.5 rounded-xl font-mono text-[9.5px] font-semibold tactile-btn ${
        on ? 'bg-white text-zinc-950 shadow-glow-white' : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'}`;
    });
    document.getElementById('track-card-icon').textContent = TRACK_ICONS[set] || 'category';
    const tag = document.getElementById('track-resolved');
    tag.textContent = set === 'auto' ? `resolved: ${eff}` : (TRACK_LABELS[set] || set).toLowerCase();
    const note = document.getElementById('track-note');
    if (!p) { note.textContent = 'No asset selected.'; return; }
    note.innerHTML = set === 'auto'
      ? `The grammar sent with every prompt is the <span class="text-zinc-200">${escapeHtml(eff)}</span> grammar, because that is what
         <span class="text-zinc-200">${escapeHtml(headCommitOf(p).tag || 'the head revision')}</span> declares on its first line.
         Write a different kind of document and the next round follows it &mdash; nothing to switch.`
      : `Pinned to <span class="text-zinc-200">${escapeHtml(TRACK_LABELS[set] || set)}</span>. Every prompt carries this grammar
         whatever the source says. Switch to AUTO to let the document decide instead.`;
    // THE MISMATCH WARNING - a warning, never a lock. The operator may be
    // right and the detection wrong, so both moves stay one click away.
    const warn = document.getElementById('track-mismatch');
    if (!warn) return;
    if (!mm) { warn.classList.add('hidden'); warn.innerHTML = ''; return; }
    warn.classList.remove('hidden');
    warn.innerHTML = `
      <div class="flex items-start gap-1.5 px-2 py-1.5 rounded-xl bg-amber-400/10 border border-amber-400/30">
        <span class="material-symbols-outlined text-[13px] text-amber-300 shrink-0">warning</span>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[9.5px] font-semibold text-amber-300 uppercase tracking-wide">PINNED ${escapeHtml(TRACK_LABELS[mm.pinned] || mm.pinned)} &mdash; SOURCE DECLARES ${escapeHtml(TRACK_LABELS[mm.detected] || mm.detected)}</div>
          <div class="font-mono text-[9.5px] text-zinc-400 leading-snug">Prompts carry the <span class="text-zinc-200">${escapeHtml(TRACK_LABELS[mm.pinned] || mm.pinned)}</span> grammar while the document is a <span class="text-zinc-200">${escapeHtml(TRACK_LABELS[mm.detected] || mm.detected)}</span>. That may be intended &mdash; or the system guessed wrong. Nothing is blocked either way.</div>
          <div class="flex gap-1 mt-1.5">
            <button class="px-2 py-0.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 font-mono text-[9px] font-semibold text-amber-200 tactile-btn" id="mm-switch-btn">SWITCH TO ${escapeHtml(TRACK_LABELS[mm.detected] || mm.detected)}</button>
            <button class="px-2 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" id="mm-auto-btn">LET THE DOCUMENT DECIDE</button>
          </div>
        </div>
      </div>`;
    const sw = document.getElementById('mm-switch-btn');
    if (sw) sw.onclick = async () => {
      try {
        await setTrackOf(p, mm.detected);
        await refreshPromptPreview();
        toast('TRACK SWITCHED', `${p.name} pinned to ${TRACK_LABELS[mm.detected]} — the prompts now match the source.`, 'ok');
      } catch (err) { toast('TRACK FAILED', err.message, 'err'); }
    };
    const au = document.getElementById('mm-auto-btn');
    if (au) au.onclick = async () => {
      try {
        await setTrackOf(p, 'auto');
        await refreshPromptPreview();
        toast('TRACK AUTO', 'The document decides from now on.', 'ok');
      } catch (err) { toast('TRACK FAILED', err.message, 'err'); }
    };
  }

  document.querySelectorAll('.track-btn').forEach(btn => btn.addEventListener('click', async () => {
    const p = getActiveProject();
    if (!p || !requireServer()) return;
    const track = btn.dataset.track;
    if (track === p.track) return;
    try {
      await setTrackOf(p, track);
      await refreshPromptPreview();
    } catch (err) { toast('TRACK FAILED', err.message, 'err'); }
  }));

