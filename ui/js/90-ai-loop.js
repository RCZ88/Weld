/* =====================================================================
 * DesignBridge Studio - 90-ai-loop.js
 * THE AI LOOP — the relay, as four numbered moves.  (2026.12.23-6)
 *
 * "plan how ur going to have the ui for this ... THE PROPER
 * COMPLIMENTING UI ... so that its usable and its clear on what are
 * the things to do to be able to use it properly and use the feature
 * properly."
 *
 * The architecture gives the AI-relay loop four moves; this surface
 * gives each move a NUMBER, a NAME, a DOING BUTTON and one line of
 * what it produces - so nothing about the workflow is guesswork:
 *
 *   1. GET CONTEXT     build + copy the strata.context.v1 package for
 *                      the goal and the scope (the studio's own live
 *                      state: build, policy, classification, assets,
 *                      folders, textures, every resolved lock).
 *   2. COPY A DOOR     open THE ACTION MATRIX - every door with its
 *                      real COPY button (which prompt for which round).
 *   3. RUN THE PLAN    paste the AI's strata.plan.v2 in the Plan
 *                      Studio and walk it page by page.
 *   4. SEND THE REPORT copy the SESSION CONTEXT the round produced
 *                      (full report + earlier rounds + the contracts),
 *                      so the next plan starts from data instead of
 *                      questions - and lands in the same session.
 *
 * The card lives at the TOP of the AUTOMATE surface - the AI workflow's
 * home - and THE CONTEXT BUILDER is inside it, not behind a dialog: the
 * goal field, the scope picker and the stage picker build the package
 * the same /api/context door and {"op":"context"} plan step build.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * The scope + stage pickers are rebuilt whenever the panel paints, so
   * they always carry the live folders and the open asset.
   * ------------------------------------------------------------------ */
  function aiLoopScopeOptions() {
    const out = [];
    const proj = (typeof state !== 'undefined' && state.projects) || {};
    const active = (typeof state !== 'undefined' && state.activeProjectId)
      ? proj[state.activeProjectId] : null;
    const selIds = (typeof state !== 'undefined' && state.selection) || [];
    out.push({ v: 'studio', label: 'THE WHOLE STUDIO' });
    const folders = [...new Set(Object.values(proj)
      .map(p => p.folder || '').filter(Boolean))].sort();
    folders.forEach(f => out.push({ v: 'folder:' + f, label: 'FOLDER ' + f }));
    if (active) out.push({ v: 'asset:' + active.id,
                           label: 'THE OPEN ASSET — ' + (active.name || '') });
    if (selIds.length > 1) out.push({ v: 'selection',
      label: 'THE SELECTION — ' + selIds.length + ' assets' });
    return out;
  }

  /* (2026.12.23-9) THE REFERENCES STATE - what the operator picked for
   * THIS round, at the depth they chose. Window-held so a card rebuild
   * never silently drops the operator's picks; each chip is
   * {kind, name, depth} exactly as the context package expects. */
  function aiLoopRefs() {
    if (!Array.isArray(window.AI_LOOP_REFS)) window.AI_LOOP_REFS = [];
    return window.AI_LOOP_REFS;
  }

  function aiLoopPayload() {
    const card = document.getElementById('ai-loop-card');
    if (!card) return null;
    const goal = (card.querySelector('#ail-goal').value || '').trim();
    const scopeV = card.querySelector('#ail-scope').value || 'studio';
    const stage = card.querySelector('#ail-stage').value || 'task';
    const payload = { goal: goal || 'the current round of work', stage };
    if (scopeV.startsWith('folder:')) payload.folder = scopeV.slice(7);
    else if (scopeV.startsWith('asset:')) {
      payload.assets = [scopeV.slice(6)];
      payload.stage = 'asset';
    } else if (scopeV === 'selection') {
      payload.assets = ((typeof state !== 'undefined' && state.selection) || [])
        .map(id => (state.projects[id] || {}).name).filter(Boolean);
      payload.stage = 'asset';
    }
    const refs = aiLoopRefs();
    if (refs.length) payload.references = refs.slice();
    return payload;
  }

  /* The copy: a plain-language header the operator can paste as the
   * first message of a chat, then the JSON, then how to answer. Never a
   * bare dump - the header says what to DO with it. */
  async function aiLoopCopyContext(btn) {
    const payload = aiLoopPayload();
    if (!payload) return;
    const was = btn.textContent;
    btn.textContent = 'BUILDING…';
    try {
      const r = await apiCall('/api/context', { method: 'POST',
        body: JSON.stringify(payload) });
      const pkg = r.context || {};
      const lines = [];
      lines.push('STRATA CONTEXT PACKAGE (' + (pkg.format || 'strata.context.v1')
        + ') - build ' + ((pkg.studio && pkg.studio.build) || '?'));
      lines.push('');
      lines.push('This is the first message of the task "'
        + (payload.goal || '') + '" for ' + (window.DB_BUILD || '') + '.');
      lines.push('Everything below was assembled by the studio from its LIVE');
      lines.push('library just now - do not ask the operator for values it');
      lines.push('already carries. When you are ready to act, answer with a');
      lines.push('strata.plan.v2 JSON plan (the ops are listed in');
      lines.push('availableOperations). The operator pastes it into the');
      lines.push('Plan Studio and returns the report to you.');
      lines.push('');
      lines.push('```json');
      lines.push(JSON.stringify(pkg, null, 2));
      lines.push('```');
      // (2026.12.16-1) The context package grows with the scope (an ASSET
      // stage carries exact sources); over the split maximum it lands as
      // numbered .txt files the relay pastes in order.
      const res = await copyBigTextForAi('context-package', lines.join('\n'), {
        what: 'the context package',
        note: 'Paste the parts to your AI as the FIRST message(s) of the task, in order.',
        compactible: true,
      });
      if (!res.split) {
        const n = ((pkg.library && pkg.library.matchingTotal) || 0);
        const nref = (pkg.references && pkg.references.items || []).length;
        toast('CONTEXT COPIED', 'Paste it to your AI as the FIRST message of the'
          + ' task. ' + n + ' matching asset(s), build ' + ((pkg.studio && pkg.studio.build) || '?')
          + (nref ? `, ${nref} picked reference(s) riding their own section.` : '.'), 'ok');
      }
    } catch (err) {
      toast('COPY FAILED', err.message, 'err');
    } finally {
      btn.textContent = was;
    }
  }

  /* The read-only audit plan - the studio's own recommended FIRST plan.
   * One click, no configuration: query the tree, the catalog, the
   * textures, the errors, validate - nothing changes. */
  async function aiLoopCopyAuditPlan(btn) {
    const was = btn.textContent;
    btn.textContent = 'BUILDING…';
    try {
      const r = await apiCall('/api/context', { method: 'POST',
        body: JSON.stringify({ audit: true }) });
      const plan = r.auditPlan;
      if (!plan) throw new Error('no audit plan in the answer');
      const lines = [];
      lines.push('THE STRATA AUDIT PLAN - the read-only first plan');
      lines.push('');
      lines.push('Paste the JSON below into your AI chat as the task, or paste');
      lines.push('it straight into the Plan Studio yourself: it reads the live');
      lines.push('library (tree, catalog, unfiled, textures, errors, validate)');
      lines.push('and changes nothing. Its report is the data your NEXT plan');
      lines.push('should be written from.');
      lines.push('');
      lines.push('```json');
      lines.push(JSON.stringify(plan, null, 2));
      lines.push('```');
      await copyTextRobust(lines.join('\n'));
      toast('AUDIT PLAN COPIED', 'A read-only plan: run it in the Plan Studio,'
        + ' or send it to your AI as the opening task.', 'ok');
    } catch (err) {
      toast('COPY FAILED', err.message, 'err');
    } finally {
      btn.textContent = was;
    }
  }

  /* ------------------------------------------------------------------ *
   * The card. Injected at the TOP of the AUTOMATE surface's body.
   * ------------------------------------------------------------------ */
  function buildAiLoopCard() {
    const host = document.getElementById('automate-body');
    if (!host || document.getElementById('ai-loop-card')) return;
    const opts = aiLoopScopeOptions();
    const card = document.createElement('div');
    card.id = 'ai-loop-card';
    card.className =
      'p-3 rounded-2xl bg-emerald-400/[0.05] border border-emerald-400/25 flex flex-col gap-2';
    card.innerHTML = `
      <div class="flex items-center gap-1.5">
        <span class="material-symbols-outlined text-[14px] text-emerald-300">all_inclusive</span>
        <div class="font-mono text-[10px] font-bold text-emerald-200 uppercase tracking-wide">THE AI LOOP</div>
        <div class="flex-1"></div>
        <span class="font-mono text-[8.5px] text-emerald-100/40">4 moves, every round</span>
      </div>
      <p class="font-mono text-[9.5px] text-zinc-400 leading-snug">
        You are the relay between your AI and this studio. Four numbered
        moves, in order — each button does the move:</p>
      <div class="grid grid-cols-2 gap-1.5">
        <button type="button" id="ail-step1" class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[9.5px] font-bold text-emerald-200 tactile-btn text-left">
          <span class="w-4 h-4 rounded-full bg-emerald-400 text-zinc-950 text-[9px] font-bold flex items-center justify-center shrink-0">1</span>
          <span class="min-w-0">GET CONTEXT<span class="block text-[8px] font-semibold text-emerald-100/50 normal-case">build the task's live package</span></span>
        </button>
        <button type="button" id="ail-step2" class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[9.5px] font-bold text-zinc-200 tactile-btn text-left">
          <span class="w-4 h-4 rounded-full bg-white/90 text-zinc-950 text-[9px] font-bold flex items-center justify-center shrink-0">2</span>
          <span class="min-w-0">COPY A DOOR<span class="block text-[8px] font-semibold text-zinc-500 normal-case">which prompt, for this round</span></span>
        </button>
        <button type="button" id="ail-step3" class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[9.5px] font-bold text-zinc-200 tactile-btn text-left">
          <span class="w-4 h-4 rounded-full bg-white/90 text-zinc-950 text-[9px] font-bold flex items-center justify-center shrink-0">3</span>
          <span class="min-w-0">RUN THE PLAN<span class="block text-[8px] font-semibold text-zinc-500 normal-case">paste the AI's plan JSON</span></span>
        </button>
        <button type="button" id="ail-step4" class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[9.5px] font-bold text-zinc-200 tactile-btn text-left">
          <span class="w-4 h-4 rounded-full bg-white/90 text-zinc-950 text-[9px] font-bold flex items-center justify-center shrink-0">4</span>
          <span class="min-w-0">SEND THE REPORT<span class="block text-[8px] font-semibold text-zinc-500 normal-case">copy the handoff — or ASK THE AI writes the next round for you</span></span>
        </button>
      </div>
      <div class="rounded-xl bg-black/25 border border-white/[0.06] p-2.5 flex flex-col gap-1.5">
        <div class="flex items-center gap-1.5">
          <span class="font-mono text-[9px] font-bold text-emerald-200 uppercase tracking-wider shrink-0">STEP 1 · THE CONTEXT PACKAGE</span>
          <div class="flex-1"></div>
          <span class="font-mono text-[8px] text-zinc-600">strata.context.v1</span>
        </div>
        <input id="ail-goal" spellcheck="false"
          class="w-full rounded-lg bg-black/50 border border-white/[0.1] px-2 py-1.5 font-mono text-[10px] text-zinc-200 focus:ring-0"
          placeholder="the goal of this round — e.g. reorganise the mobs folder"/>
        <div class="flex items-center gap-1.5">
          <select id="ail-scope" class="flex-1 min-w-0 rounded-lg bg-black/50 border border-white/[0.1] px-1.5 py-1 font-mono text-[9.5px] text-zinc-200">
            ${opts.map(o => `<option value="${escapeHtml(o.v)}">${escapeHtml(o.label)}</option>`).join('')}
          </select>
          <select id="ail-stage" class="rounded-lg bg-black/50 border border-white/[0.1] px-1.5 py-1 font-mono text-[9.5px] text-zinc-200 shrink-0" title="How deep the package goes">
            <option value="task">TASK — the scope's live state</option>
            <option value="entry">ENTRY — identity only</option>
            <option value="asset">ASSET — exact sources too</option>
          </select>
        </div>
        <button type="button" id="ail-copy" class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-emerald-400 hover:bg-emerald-300 font-mono text-[10.5px] font-bold text-zinc-950 tactile-btn">
          <span class="material-symbols-outlined text-[13px]">content_copy</span>
          COPY THE CONTEXT PACKAGE FOR YOUR AI
        </button>
        <div class="font-mono text-[8.5px] text-zinc-500 leading-snug">
          Carries: live build · the geometry policy · the which-track table ·
          this scope's assets, folders, textures · every resolved lock with
          its provenance. The AI answers with a plan; nothing here changes
          the library.</div>
        <!-- (2026.12.23-9) REFERENCES - "the user can like select which model
             they refer to... the controls of how the AI can see or view
             stuff should be customizable" - each pick rides the package at
             the depth chosen HERE, and the AI is told these are the
             operator's picks, not a folder guess. -->
        <div class="flex items-center gap-1.5 flex-wrap pt-0.5">
          <span class="font-mono text-[9px] font-bold text-emerald-200 uppercase tracking-wider shrink-0">REFERENCES</span>
          <span class="font-mono text-[8px] text-zinc-500" id="ail-refs-count">0 picked</span>
          <div class="flex-1"></div>
          <button type="button" id="ail-refs-clear" class="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[8px] text-zinc-400 tactile-btn" title="Drop every picked reference">CLEAR</button>
        </div>
        <div class="flex items-center gap-1">
          <select id="ail-ref-kind" class="rounded-lg bg-black/50 border border-white/[0.1] px-1.5 py-1 font-mono text-[9px] text-zinc-200 shrink-0" title="What kind of thing you are pointing the AI at">
            <option value="asset">ASSET</option>
            <option value="folder">FOLDER</option>
            <option value="scene">SCENE</option>
            <option value="bank">BANK</option>
          </select>
          <input id="ail-ref-name" list="ail-ref-names" spellcheck="false"
            class="flex-1 min-w-0 rounded-lg bg-black/50 border border-white/[0.1] px-2 py-1 font-mono text-[9.5px] text-zinc-200 placeholder-zinc-600"
            placeholder="the exact name - the studio reports a typo, it never guesses">
          <datalist id="ail-ref-names"></datalist>
          <select id="ail-ref-depth" class="rounded-lg bg-black/50 border border-white/[0.1] px-1.5 py-1 font-mono text-[9px] text-zinc-200 shrink-0" title="How deep this one reference is shown to the AI">
            <option value="name">NAME — one line</option>
            <option value="card" selected>CARD — the facts</option>
            <option value="full">FULL — the source, paged</option>
          </select>
          <button type="button" id="ail-ref-add" class="px-2.5 py-1 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-400/40 font-mono text-[9px] font-bold text-emerald-200 tactile-btn shrink-0">+ ADD</button>
        </div>
        <div class="flex flex-wrap gap-1" id="ail-ref-chips"></div>
        <button type="button" id="ail-audit" class="self-start px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn">
          COPY THE AUDIT PLAN — the read-only first plan
        </button>
      </div>`;
    host.prepend(card);

    card.querySelector('#ail-step1').addEventListener('click', () => {
      card.querySelector('#ail-goal').focus();
    });
    card.querySelector('#ail-step2').addEventListener('click', () => {
      if (typeof openActionMatrix === 'function') openActionMatrix('doors');
      else if (typeof openFeatureMatrix === 'function') openFeatureMatrix('');
    });
    card.querySelector('#ail-step3').addEventListener('click', () => {
      if (typeof openPlanStudio === 'function') openPlanStudio('execute');
      else if (typeof openRunbook === 'function') openRunbook();
    });
    card.querySelector('#ail-step4').addEventListener('click', () => {
      if (typeof planState !== 'undefined' && planState) {
        if (planState.sessionId && typeof sessionsCopyContext === 'function') {
          sessionsCopyContext();
        } else if (typeof copyPlanStatus === 'function') {
          copyPlanStatus();
        }
      } else if (typeof activeSessionId !== 'undefined' && activeSessionId
                 && typeof openSessionRunner === 'function') {
        openSessionRunner(activeSessionId);
      } else {
        toast('NO REPORT YET', 'Run a plan first (move 3) - then the session context'
          + ' copies from here, and ASK THE AI can draft the next round automatically.', 'warn');
        if (typeof openPlanStudio === 'function') openPlanStudio('execute');
      }
    });
    card.querySelector('#ail-copy').addEventListener('click', (e) =>
      aiLoopCopyContext(e.currentTarget));
    card.querySelector('#ail-audit').addEventListener('click', (e) =>
      aiLoopCopyAuditPlan(e.currentTarget));

    /* (2026.12.23-9) THE REFERENCES PICKER: tick what THIS round is about,
     * at the depth the AI should see it. The datalist carries the live
     * asset + folder names so the exact-name rule is one click away; a
     * typed name the studio does not know is reported by the package
     * (missing[]), never silently dropped. */
    const refNames = card.querySelector('#ail-ref-names');
    const refillNames = () => {
      if (!refNames) return;
      const proj = (typeof state !== 'undefined' && state.projects) || {};
      const names = Object.values(proj).map(p => p.name || '').filter(Boolean)
        .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
      const folders = [...new Set(Object.values(proj)
        .map(p => p.folder || '').filter(Boolean))].sort();
      refNames.innerHTML = [...names, ...folders]
        .map(n => `<option value="${escapeHtml(n)}"></option>`).join('');
    };
    refillNames();
    card.querySelector('#ail-ref-kind').addEventListener('change', () => {
      const k = card.querySelector('#ail-ref-kind').value;
      card.querySelector('#ail-ref-name').placeholder =
        k === 'folder' ? 'the folder path, e.g. STRATA/weapons'
        : k === 'scene' ? 'the scene name, exactly'
        : k === 'bank' ? 'the bank name, e.g. player_vanguard_fx'
        : 'the exact asset name';
    });
    card.querySelector('#ail-ref-add').addEventListener('click', () => {
      const kind = card.querySelector('#ail-ref-kind').value;
      const name = (card.querySelector('#ail-ref-name').value || '').trim();
      const depth = card.querySelector('#ail-ref-depth').value;
      if (!name) {
        toast('NAME THE REFERENCE',
          'Type the exact name first - the package reports a typo instead of guessing.', 'warn');
        return;
      }
      const refs = aiLoopRefs();
      if (refs.some(r => r.kind === kind && r.name.toLowerCase() === name.toLowerCase())) {
        toast('ALREADY PICKED', 'That reference is already in the round - change its depth by removing and re-adding it.', 'warn');
        return;
      }
      if (refs.length >= 12) {
        toast('TWELVE IS THE ROOF', 'Keep the round focused - twelve references is already a big brief; widen with read ops instead.', 'warn');
        return;
      }
      refs.push({ kind, name, depth });
      card.querySelector('#ail-ref-name').value = '';
      aiLoopPaintRefs();
    });
    card.querySelector('#ail-ref-name').addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); card.querySelector('#ail-ref-add').click(); }
    });
    card.querySelector('#ail-refs-clear').addEventListener('click', () => {
      aiLoopRefs().length = 0;
      aiLoopPaintRefs();
    });
    card.querySelector('#ail-ref-chips').addEventListener('click', e => {
      const x = e.target.closest('[data-ail-unref]');
      if (!x) return;
      const i = Number(x.dataset.ailUnref);
      aiLoopRefs().splice(i, 1);
      aiLoopPaintRefs();
    });

    function aiLoopPaintRefs() {
      const host = card.querySelector('#ail-ref-chips');
      const count = card.querySelector('#ail-refs-count');
      const refs = aiLoopRefs();
      if (count) count.textContent = `${refs.length} picked`;
      if (!host) return;
      host.innerHTML = refs.map((r, i) => `
        <span class="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-400/10 border border-emerald-400/30" title="${escapeHtml(r.kind)} at depth ${escapeHtml(r.depth)}">
          <span class="font-mono text-[8px] text-emerald-300/70 uppercase">${escapeHtml(r.kind)}</span>
          <span class="font-mono text-[9px] font-bold text-emerald-100">${escapeHtml(r.name)}</span>
          <span class="font-mono text-[8px] text-emerald-200/60 uppercase">${escapeHtml(r.depth)}</span>
          <button class="w-4 h-4 rounded-full hover:bg-red-400/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" data-ail-unref="${i}" title="Take this reference out">
            <span class="material-symbols-outlined text-[10px]">close</span></button>
        </span>`).join('')
        || '<span class="font-mono text-[8px] text-zinc-600">none picked - the package carries the whole scope; pick the few things this round is ABOUT to point the AI at them by name</span>';
    }
    aiLoopPaintRefs();
    // Enter in the goal field copies the package directly - the fastest
    // path the surface has.
    card.querySelector('#ail-goal').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') aiLoopCopyContext(card.querySelector('#ail-copy'));
    });
  }

  /* The Ctrl+K door: open the AUTOMATE surface and flash the loop card. */
  function openAiLoop() {
    if (typeof setAutomateOpen === 'function') setAutomateOpen(true);
    buildAiLoopCard();
    const card = document.getElementById('ai-loop-card');
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      card.classList.add('ring-2', 'ring-emerald-300/60');
      setTimeout(() => card.classList.remove('ring-2', 'ring-emerald-300/60'), 1200);
      const goal = card.querySelector('#ail-goal');
      if (goal) goal.focus();
    }
  }
  window.openAiLoop = openAiLoop;

  /* The AUTOMATE surface is built before this file loads (51 runs
   * first), so the card can go up straight away. */
  (function initAiLoop() {
    if (document.getElementById('automate-body')) {
      buildAiLoopCard();
      return;
    }
    // Not built yet (boot order changed?): try once more when the DOM is
    // ready, and once more when the surface opens. No observers (rule 16).
    document.addEventListener('DOMContentLoaded', buildAiLoopCard, { once: true });
    window.addEventListener('load', buildAiLoopCard, { once: true });
    const autoBtn = document.getElementById('slab-mode-auto');
    if (autoBtn) autoBtn.addEventListener('click',
      () => setTimeout(buildAiLoopCard, 60), { once: true });
  })();
