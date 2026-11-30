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
      textures: (state.textures || []),
      blockPlan: state.blockPlan || null,
      blockShape: !!state.blockShape,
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
    const tok = Math.round(text.length / 4);
    const offline = state.promptInfo && state.promptInfo.offline;
    badge.textContent = !tok ? '— TOK'
      : offline ? `~${tok.toLocaleString()} TOK · OFFLINE`
                : `~${tok.toLocaleString()} TOK`;
    badge.className = badge.className.replace(/ text-(amber|zinc)-[0-9]{3}/g, '')
      + (offline ? ' text-amber-300' : ' text-zinc-300');
    document.getElementById('header-token-count').textContent = tok
      ? (tok >= 1000 ? (tok / 1000).toFixed(2) + 'k' : String(tok)) : '—';
    renderVerifier(state.promptInfo);
    renderLockWarning(state.promptInfo);
    const bars = document.getElementById('token-bars').children;
    const lit = Math.max(1, Math.min(5, Math.ceil(tok / 500)));
    for (let i = 0; i < bars.length; i++) {
      bars[i].className = i < lit ? 'w-1.5 h-2.5 rounded-sm bg-zinc-200' : 'w-1.5 h-2.5 rounded-sm bg-white/15';
    }
  }

