/* =====================================================================
 * DesignBridge Studio - 12-prompt-engine.js
 * G. Prompt engine - asks the server to compile the prompt.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * G. PROMPT ENGINE — compiled by the server, not hand-rolled here
   * The previous build assembled a ~10 line header in JavaScript and never
   * called /api/prompt, so the model never received the grammar, the
   * reasoning ladder, the failure catalogue or the output contract. That
   * is why generated designs kept coming back in invented syntax. The
   * prompt now comes from designbridge.prompt_for() every time.
   * ===================================================================== */
  async function buildEngineeredPrompt() {
    const p = getActiveProject(); const c = getActiveCommit();
    if (!p || !c) return '';
    // A scoped edit names its target, so the model changes that component and
    // leaves the rest of the document alone.
    let instruction = state.lastInstruction || '';
    if (selectedPart && state.activeMode !== 'new_take') {
      const kindWord = (state.mesh && state.mesh.groups && state.mesh.groups[0]
        && state.mesh.groups[0].kind === 'bone') ? 'bone' : 'part';
      instruction = `Change only the ${kindWord} "${selectedPart}". Leave every other `
        + `${kindWord} exactly as it is.\n${instruction}`;
    }
    const payload = {
      kind: p.track,
      mode: state.activeMode,
      instruction,
      dsl: c.dsl || '',
      report: c.report || '',
      name: p.name, tag: c.tag, branch: c.branch,
      includeReport: document.getElementById('ctx-include-report').checked,
      fullDsl: document.getElementById('ctx-full-dsl').checked,
      context: document.getElementById('ctx-system').checked,
      style: activeStyle(),
      styleLock: (state.lockResolved && state.lockResolved.text) || state.settings.styleLock || '',
      styleLockOn: document.getElementById('lock-on').checked,
      variantLock: activeVariantLock(),
      textureIntent: state.texIntent || null,
      slots: (state.slotInfo && state.slotInfo.slots) || null,
      slotBindings: (state.slotInfo && state.slotInfo.bindings) || null,
      wantClips: document.getElementById('ctx-clips').checked,
      clips: clipsFromBrief(state.lastInstruction || ''),
      blocks: reuseActive() ? (state.blocks || []) : [],
      // (2026.12.15-3) THE TEXTURES THE AI MAY NAME follow the sourcing
      // scope: "the AI is not going to go blindly with all the textures
      // in different locations" - the folder that sets texture_scope
      // narrows the catalogue the prompt carries (96-texbind.js owns
      // the ladder; the filter is the folder and everything under it).
      textures: texturesInScope(state.textures || []),
      textureScope: textureScopeForActive(),
      blockPlan: state.blockPlan || null,
      blockShape: !!state.blockShape,
      botany: !!state.botanyAsk,
      // (2026.12.15-4) FEATURE CHIPS - the modules this prompt may carry.
      // Sent as a list on every build so the chips are authoritative; the
      // server treats an ABSENT key as "today's behaviour" (the plan ops
      // from the AI rely on that). The track grammar is never a chip.
      features: (() => {
        const f = [];
        const lut = document.getElementById('chip-lut');
        const scales = document.getElementById('chip-scales');
        const anim = document.getElementById('ctx-clips');
        if (!lut || lut.checked) f.push('lut_12_style_lock');
        if (!scales || scales.checked) f.push('voxel_scale_anchors');
        if (anim && anim.checked) f.push('anim_clips_events');
        return f;
      })(),
    };
    if (API.LIVE) {
      try {
        const r = await apiCall('/api/prompt', { method: 'POST', body: JSON.stringify(payload) });
        if (r && r.prompt) { state.promptInfo = r; return r.prompt; }
      } catch (err) {
        // Error is a state too: the verifier and the badge both read this,
        // so a failed round trip says so instead of showing a thin prompt
        // as though it were the real one.
        state.promptInfo = { offline: true, error: err.message, lock: null };
        console.warn('prompt compile failed, falling back:', err.message);
      }
    }
    // Minimal offline fallback. Deliberately labelled so it is never
    // mistaken for the real compiled prompt.
    return [
      `[OFFLINE FALLBACK PROMPT - studio_server.py is not reachable, so the`,
      ` full grammar, reasoning ladder and output contract are missing.`,
      ` Start the server and press GEN again for the real prompt.]`,
      ``,
      `TRACK: ${p.track.toUpperCase()}   MODE: ${state.activeMode.toUpperCase()}`,
      `BRIEF: ${state.lastInstruction || '(none given)'}`,
      ``,
      `CURRENT SOURCE`,
      c.dsl || '(empty)',
    ].join('\n');
  }

  function renderVerifier(info) {
    const head = document.getElementById('verify-head');
    const icon = document.getElementById('verify-icon');
    const list = document.getElementById('verify-list');
    if (!info) {
      head.textContent = 'prompt not built yet';
      head.className = 'font-mono text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500';
      icon.textContent = 'checklist';
      icon.className = 'material-symbols-outlined text-[12px] text-zinc-500';
      list.innerHTML = '';
      return;
    }
    if (info.offline) {
      head.textContent = 'cannot verify — server unreachable';
      head.className = 'font-mono text-[10.5px] font-semibold uppercase tracking-wider text-amber-300';
      icon.textContent = 'cloud_off';
      icon.className = 'material-symbols-outlined text-[12px] text-amber-300';
      list.innerHTML = `<div class="font-mono text-[10px] text-amber-100/70 leading-snug">`
        + `What is in the box is the offline fallback, not the real prompt — the grammar, `
        + `the reasoning ladder and the output contract are all missing. Start `
        + `<span class="text-zinc-200">studio_server.py</span> and press GEN again.`
        + (info.error ? `<br/><span class="text-zinc-500">(${escapeHtml(info.error)})</span>` : '')
        + `</div>`;
      return;
    }
    const complete = info.complete !== false;
    const n = (info.sections || []).length;
    head.textContent = complete
      ? `complete · ${n} sections · ${(info.length || 0).toLocaleString()} chars`
      : `INCOMPLETE — missing ${(info.missing || []).length}`;
    head.className = `font-mono text-[10.5px] font-semibold uppercase tracking-wider ${complete ? 'text-emerald-400' : 'text-red-300'}`;
    icon.textContent = complete ? 'verified' : 'error';
    icon.className = `material-symbols-outlined text-[12px] ${complete ? 'text-emerald-400' : 'text-red-300'}`;

    list.innerHTML = (info.sections || []).map(sec => `
      <div class="flex items-start justify-between gap-2 px-1 py-0.5 rounded hover:bg-white/[0.04]">
        <div class="flex items-start gap-1.5 min-w-0">
          <span class="material-symbols-outlined text-[11px] text-emerald-400 mt-px shrink-0">check</span>
          <div class="flex flex-col min-w-0">
            <span class="font-mono text-[10.5px] text-zinc-200 truncate">${escapeHtml(sec.name)}</span>
            <span class="font-mono text-[9px] text-zinc-500 leading-snug">${escapeHtml(sec.why)}</span>
          </div>
        </div>
        <span class="font-mono text-[9.5px] text-zinc-500 shrink-0">${sec.chars.toLocaleString()}</span>
      </div>`).join('')
      + (info.missing || []).map(m => `
      <div class="flex items-center gap-1.5 px-1 py-0.5">
        <span class="material-symbols-outlined text-[11px] text-red-400">close</span>
        <span class="font-mono text-[10.5px] text-red-300">${escapeHtml(m)} — missing</span>
      </div>`).join('')
      + ((info.switchedOff || []).length ? `
      <div class="pt-1 mt-1 border-t border-white/[0.06] flex items-start gap-1.5">
        <span class="material-symbols-outlined text-[11px] text-zinc-500 mt-px">toggle_off</span>
        <span class="font-mono text-[9px] text-zinc-500 leading-snug">Off or empty: ${(info.switchedOff).map(escapeHtml).join(', ')}</span>
      </div>` : '')
      + ((info.notApplicable || []).length ? `
      <div class="pt-1 mt-1 border-t border-white/[0.06] font-mono text-[9px] text-zinc-600 leading-snug">
        The ${escapeHtml(info.kind || '')} track has no: ${(info.notApplicable).map(escapeHtml).join(', ')}
      </div>` : '');
  }

  document.getElementById('verify-toggle').addEventListener('click', () => {
    const list = document.getElementById('verify-list');
    const open = list.classList.toggle('hidden');
    list.classList.toggle('flex', !open);
    document.getElementById('verify-chev').textContent = open ? 'expand_more' : 'expand_less';
  });

  async function refreshPromptPreview() {
    // A server round trip with a visible result needs all three states, or a
    // slow reply reads as a stale prompt and a failed one as a silent one.
    const badge = document.getElementById('prompt-token-badge');
    badge.textContent = 'BUILDING…';
    const text = await buildEngineeredPrompt();
    state.promptText = text;
    const well = document.getElementById('prompt-peek-well');
    well.textContent = text || '—';
    // (2026.12.6-6) Regenerating is the documented way out of manual edits,
    // so the edited twin is retired here: a fresh compile always wins back
    // the text, and the EDIT badge resets with it.
    exitPromptEditMode(true);
    const tok = Math.round(text.length / 4);
    const offline = state.promptInfo && state.promptInfo.offline;
    badge.textContent = !tok ? '— TOK'
      : offline ? `~${tok.toLocaleString()} TOK · OFFLINE`
                : `~${tok.toLocaleString()} TOK`;
    badge.className = badge.className.replace(/ text-(amber|zinc)-[0-9]{3}/g, '')
      + (offline ? ' text-amber-300' : ' text-zinc-300');
    // (2026.12.5-1) The header's CTX squares + token count are GONE - they
    // explained nothing at 2000px+ only. The honest size of the round is
    // the badge right here, next to the prompt it measures.
    renderVerifier(state.promptInfo);
    renderLockWarning(state.promptInfo);
    // The mismatch warning lives on the verifier's doorstep too: the prompt
    // is where a wrong grammar hurts, so the warning is where the prompt is.
    renderVerifierMismatch();
  }

  /* -------------------------------------------------------------------
   * (2026.12.6-6) THE MISMATCH LINE ON THE VERIFIER - the TRACK card in
   * SETUP carries the full warning with its buttons; this is the one-line
   * echo beside the prompt itself, because a wrong grammar is a prompt
   * problem before it is anything else. Clicking it jumps to the card.
   * ------------------------------------------------------------------- */
  function renderVerifierMismatch() {
    const host = document.getElementById('verify-mismatch');
    if (!host) return;
    const mm = trackMismatch(getActiveProject());
    if (!mm) { host.classList.add('hidden'); host.innerHTML = ''; return; }
    host.classList.remove('hidden');
    host.innerHTML = `
      <button class="w-full flex items-center gap-1.5 px-2 py-1 rounded-lg bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/30 text-left tactile-btn" id="verify-mm-jump">
        <span class="material-symbols-outlined text-[12px] text-amber-300 shrink-0">warning</span>
        <span class="font-mono text-[9.5px] text-amber-300 leading-snug">Prompt carries the <span class="text-zinc-100">${escapeHtml(TRACK_LABELS[mm.pinned] || mm.pinned)}</span> grammar, but the source declares <span class="text-zinc-100">${escapeHtml(TRACK_LABELS[mm.detected] || mm.detected)}</span> — nothing is blocked; click to switch.</span>
      </button>`;
    const jump = document.getElementById('verify-mm-jump');
    if (jump) jump.onclick = async () => {
      const p = getActiveProject();
      if (!p) return;
      try {
        await setTrackOf(p, mm.detected);
        await refreshPromptPreview();
        toast('TRACK SWITCHED', `${p.name} pinned to ${TRACK_LABELS[mm.detected]} — the prompt now matches the source.`, 'ok');
      } catch (err) { toast('TRACK FAILED', err.message, 'err'); }
    };
  }

  /* -------------------------------------------------------------------
   * (2026.12.6-6) PROMPT EDIT MODE - the prompt is not locked. EDIT swaps
   * the read-only <pre> for a textarea; the badge says MANUAL EDITS;
   * COPY FULL and RUN AI use the edited text; regenerating overwrites.
   * ------------------------------------------------------------------- */
  function promptEditMode() { return !!(state.promptEdited === true); }
  function enterPromptEditMode() {
    const pre = document.getElementById('prompt-peek-well');
    const ta = document.getElementById('prompt-edit-well');
    const note = document.getElementById('prompt-edit-note');
    if (!pre || !ta) return;
    if (!pre.classList.contains('hidden') || state.promptText) {
      // Seed the textarea with whatever the operator could see or copy.
      ta.value = state.promptText || pre.textContent || '';
    }
    pre.classList.add('hidden');
    ta.classList.remove('hidden');
    if (note) note.classList.remove('hidden');
    state.promptEdited = true;
    const badge = document.getElementById('prompt-token-badge');
    badge.textContent = 'MANUAL EDITS';
    badge.className = badge.className.replace(/ text-(amber|zinc|emerald)-[0-9]{3}/g, '') + ' text-amber-300';
    const lbl = document.getElementById('edit-prompt-label');
    const ico = document.getElementById('edit-prompt-icon');
    if (lbl) lbl.textContent = 'DONE';
    if (ico) ico.textContent = 'check';
    ta.focus();
  }
  function exitPromptEditMode(silent) {
    const pre = document.getElementById('prompt-peek-well');
    const ta = document.getElementById('prompt-edit-well');
    const note = document.getElementById('prompt-edit-note');
    if (ta) ta.classList.add('hidden');
    if (note) note.classList.add('hidden');
    if (pre && state.promptEdited) pre.classList.remove('hidden');
    const wasEdited = state.promptEdited;
    state.promptEdited = false;
    const lbl = document.getElementById('edit-prompt-label');
    const ico = document.getElementById('edit-prompt-icon');
    if (lbl) lbl.textContent = 'EDIT';
    if (ico) ico.textContent = 'edit';
    if (wasEdited && !silent) toast('PROMPT RESTORED', 'The compiled prompt is back — regenerate any time.', 'ok');
  }
  function currentPromptText() {
    const ta = document.getElementById('prompt-edit-well');
    if (state.promptEdited && ta && document.activeElement === ta) return ta.value;
    if (state.promptEdited && ta && ta.value) return ta.value;
    return state.promptText || '';
  }

