/* =====================================================================
 * DesignBridge Studio - 67-plan-steps.js
 * THE PLAN STUDIO - one automation door, ONE screen. (2026.12.23-6)
 *
 * (2026.12.4-10) This used to be TWO TABS - "CONFIGURE & PROMPT AI" and
 * "PASTE & EXECUTE PLAN" - and the split was the problem:
 *
 *   - COPY refused to work until the prompt had finished building, with
 *     a message that blamed YOU ("Pick the fields first") when the
 *     fields were already picked and it was the builder that had not
 *     answered yet.
 *   - The prompt, the copy button and the paste box lived on two
 *     different screens, so every round trip was a tab dance.
 *
 * Now the modal is ONE screen, two columns:
 *
 *   LEFT  - the round itself: TASK / GOAL INSTRUCTION (+ one-click
 *          AUTONOMOUS PRESET MODES), AI PERMISSIONS & SCOPE, the FIELDS
 *          the AI gets, and the AI CAPABILITIES vocabulary;
 *   RIGHT - the two ends of the round trip, stacked: THE PROMPT with
 *          its own COPY button right on it, and PASTE & EXECUTE with
 *          the live per-step preview and RUN.
 *
 * Copy is never a two-step dance: if the prompt is not built yet it is
 * built on demand and copied the moment it lands. Only a server error
 * can stop a copy - never a missing click.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const PS = {
    manifest: null,        // sections + folders + projects + presets
    scopeKind: 'all',      // 'all' | 'folder' | 'project'
    scopePath: '',
    on: {},                // section id -> bool
    task: '',
    nameLimit: 40,
    prompt: '',
    chars: 0,
    seq: 0,
    timer: null,
    loading: null,         // the in-flight manifest promise (copy waits on it)
  };

  /* ------------------------------------------------------------------ *
   * THE AUTONOMOUS PRESET MODES - one click, the whole goal: the task
   * text, the sections the AI needs, and the scope, pre-populated. The
   * AI gets the end-to-end workflow in one prompt; the operator gets a
   * round that starts instead of a form to fill.
   * ------------------------------------------------------------------ */
  const PS_AUTONOMOUS_PRESETS = [
    { id: 'audit-fix', icon: 'healing', label: 'FULL LIBRARY AUDIT & FIX',
      goal: 'Audit the whole library and fix what fails: read every failing head revision (errors op), write ONE repair plan with batch repair prompts for the worst folders, have each repaired document compiled as the asset\'s next revision, then re-run the errors read and confirm every head compiles. Finish with a summary of what was broken and what you fixed.',
      sections: { head: true, ops: true, library: true, locks: true, reads: true, budget: true, relay: true },
      scope: 'all' },
    { id: 'export-ready', icon: 'verified', label: 'PRODUCTION EXPORT READINESS CHECK',
      goal: 'Check the library is ready for a production export: every head revision compiles, no asset has unbound colour slots, nothing is floating or empty, and the export set is complete. Report exactly what fails and what to fix, as a plan I can run; do not change anything before I confirm.',
      sections: { head: true, ops: true, library: true, locks: true, reads: true, budget: true },
      scope: 'all' },
    { id: 'auto-texture', icon: 'texture', label: 'AUTO-TEXTURE UNBOUND SLOTS',
      goal: 'Find every asset whose colour slots are unbound, list the library\'s real textures, and bind each slot to a fitting texture (slotmap ops) - flag the assets that need a NEW texture instead of a bind, rather than inventing a name.',
      sections: { head: true, ops: true, library: true, textures: true, locks: true, reads: true, budget: true },
      scope: 'all' },
    { id: 'scene-world', icon: 'public', label: 'SCENE & WORLD ASSEMBLY',
      goal: 'Assemble the scene in World Mode, in phases: (1) MEASURE FIRST - size the named library assets so placements are flush and scaled right, never guessed; (2) terrain - fills and loops for the ground; (3) placement - the named library assets, exact names only; (4) light the scene with light zones (size for lamps that must READ BIG) and save a lighting mode; (5) world.validate and fix every overlap, floating asset and out-of-bounds box it names. Iterate until the validation report is clean.',
      sections: { head: true, ops: true, library: true, locks: true, reads: true, world: true, budget: true, relay: true },
      scope: 'all' },
    { id: 'sfx-bank', icon: 'graphic_eq', label: 'AUTHOR A SOUND BANK',
      goal: 'Create an original SFX bank as a real asset: a soundbank document of named cues by synthesis (thump, whoosh, chime, laser, roar...), tuned by numbers - gain, duration, freq sweeps, noise layers - previewed in the studio and exported as real WAV files. Name every cue for its trigger (ui_*, hit_*, swing_*, loop_*, step_*), leave headroom, and keep impacts short and ambients long. Compile it as the asset\'s next revision so it can be heard and exported.',
      sections: { head: true, ops: true, library: true, reads: true, budget: true },
      scope: 'all' },
  ];

  /* ------------------------------------------------------------------ *
   * The card in the AUTOMATE panel: the door to the studio, plus the
   * one-click full prompt for whoever wants the whole thing anyway.
   * ------------------------------------------------------------------ */
  function renderPlanStepsCard() {
    const host = document.getElementById('automate-plan-slot');
    if (!host || host.dataset.planSteps) return;
    host.dataset.planSteps = '1';
    host.innerHTML = `
      <div class="flex items-center gap-1.5">
        <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">THE PLAN STUDIO</div>
      </div>
      <p class="font-mono text-[9.5px] text-zinc-500 leading-snug">
        One automation door, one screen: configure the AI's scope and
        fields, copy the prompt that is already on it, and paste the
        reply straight into the execute box below it.</p>
      <button class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-amber-400/90 hover:bg-amber-300 font-mono text-[10.5px] font-bold text-black tactile-btn" id="automate-plan-steps" title="Configure the AI's permissions & scope, then generate the plan prompt — or paste a plan straight away">
        <span class="material-symbols-outlined text-[13px]">auto_awesome</span>
        <span>PLAN STUDIO / AUTOMATION</span>
      </button>
      <button class="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-300 tactile-btn" id="automate-plan-full" title="The whole plan prompt in one click — every section, the library at a glance">
        <span class="material-symbols-outlined text-[12px]">content_copy</span>
        <span>OR COPY THE FULL PROMPT</span>
      </button>`;
    host.querySelector('#automate-plan-steps').addEventListener('click', () => openPlanStudio());
    host.querySelector('#automate-plan-full').addEventListener('click', async () => {
      if (!requireServer()) return;
      try {
        const r = await withBusy('BUILDING THE PROMPT…', () =>
          apiCall('/api/runbook/prompt', {
            method: 'POST',
            body: JSON.stringify({ workspaceId: (activeWorkspace() || {}).id || '' }),
          }));
        await copyTextRobust(r.prompt);
        toast('FULL PLAN PROMPT COPIED',
          `${(r.length || r.prompt.length).toLocaleString()} chars — every section. Paste it to your AI.`, 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
  }

  /* ------------------------------------------------------------------ *
   * The modal. ONE screen, two columns: the round on the left, the
   * prompt AND the paste box on the right - nothing behind a tab, no
   * switching, no "you cannot copy yet". The card keeps the same
   * centred, viewport-capped shape as every dialog in the app.
   * ------------------------------------------------------------------ */
  function planStepsDom() {
    let root = document.getElementById('plan-steps-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'plan-steps-modal';
    root.className = 'hidden';
    root.innerHTML = `
      <div id="plan-steps-card">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 pr-[84px] border-b border-white/[0.08] shrink-0">
          <div class="w-8 h-8 rounded-lg bg-amber-400/15 border border-amber-400/30 text-amber-200 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[16px]">auto_awesome</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-sm font-bold text-white uppercase tracking-wide">PLAN STUDIO / AUTOMATION</div>
            <div class="font-mono text-[9.5px] text-zinc-400">the round, the prompt and the paste box — one screen, nothing to switch</div>
          </div>
          <!-- The window system pins its own minimize/close pair at the top
               right of every card, so this row leaves it the corner. -->
          <button class="px-3 h-8 rounded-full bg-white/[0.09] hover:bg-white/[0.2] border border-white/20 flex items-center justify-center gap-1.5 font-mono text-[10.5px] font-bold text-zinc-100 hover:text-white tactile-btn shrink-0" id="plan-steps-close" title="Close (Esc)">
            <span class="material-symbols-outlined text-[15px]">close</span><span>CLOSE</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 px-5 py-4" id="plan-steps-body">
          <div class="font-mono text-[10px] text-zinc-500">reading the studio…</div>
        </div>
        <div class="flex items-center justify-between gap-3 px-5 py-3 border-t border-white/[0.08] shrink-0">
          <div class="font-mono text-[9.5px] text-zinc-400 leading-snug min-w-0" id="plan-steps-size">—</div>
          <div class="flex items-center gap-2 shrink-0">
            <button class="px-4 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-100 tactile-btn" id="plan-steps-run" title="Run the AI's reply pasted in the execute box">
              <span>RUN THE PASTED PLAN</span>
            </button>
            <button class="px-5 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold shadow-glow-white tactile-btn" id="plan-steps-copy" title="Copy the assembled prompt to the clipboard — built on demand if it is not ready yet">
              <span class="material-symbols-outlined text-[13px] align-middle mr-1">content_copy</span><span>GENERATE PLAN PROMPT — COPY</span>
            </button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closePlanSteps(); });
    root.querySelector('#plan-steps-close').addEventListener('click', closePlanSteps);
    root.querySelector('#plan-steps-run').addEventListener('click', () => psRunPlan());
    root.querySelector('#plan-steps-copy').addEventListener('click', () => psCopyPrompt());
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) { e.stopPropagation(); closePlanSteps(); }
    });
    // While the studio is open it IS the surface: the 'a' hotkey (the
    // AUTOMATE toggle) must not flip the panel behind the modal.
    document.addEventListener('keydown', e => {
      if (root.classList.contains('hidden')) return;
      if (e.key.toLowerCase() === 'a' && !e.metaKey && !e.ctrlKey && !e.altKey
          && document.activeElement && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        e.stopImmediatePropagation();
      }
    }, true);
    return root;
  }

  /* THE TOP-RAIL DOOR (2026.12.4-10): the studio used to be reachable
   * only from inside the AUTOMATE surface - open the surface, then find
   * the button. The header button opens it from anywhere, and the
   * command palette carries the same round. */
  function wireTopAutomateButton() {
    const btn = document.getElementById('top-automate-btn');
    if (btn && !btn.dataset.planWired) {
      btn.dataset.planWired = '1';
      btn.addEventListener('click', () => openPlanStudio());
    }
  }

  function openPlanSteps() { openPlanStudio(); }

  /**
   * Open the studio. `focus` is optional and only decides which column
   * gets the caret: 'execute' focuses the paste box (callers that mean
   * "run a plan" land there immediately), anything else leaves the
   * task box first. There is no tab to switch - everything is painted.
   */
  function openPlanStudio(focus) {
    if (!requireServer()) return;
    const root = planStepsDom();
    root.classList.remove('hidden');
    wireTopAutomateButton();
    // fresh round state, every open
    PS.scopeKind = 'all'; PS.scopePath = ''; PS.task = ''; PS.nameLimit = 40;
    PS.prompt = ''; PS.chars = 0;
    paintPlanStudio();
    const body = document.getElementById('plan-steps-body');
    body.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">reading the studio…</div>';
    document.getElementById('plan-steps-size').textContent = '—';
    const p = psLoadManifest().then(() => {
      paintPlanStudio();
      psScheduleRebuild();
      if (focus === 'execute') {
        const area = document.getElementById('plan-studio-paste');
        if (area) { area.focus({ preventScroll: true }); area.scrollIntoView({ block: 'nearest' }); }
      }
    });
    p.catch(err => {
      body.innerHTML = `<div class="font-mono text-[10px] text-red-300">${escapeHtml(err.message)}</div>`;
    });
  }

  /** The manifest fetch, shared by openPlanStudio and the copy button,
   * so a copy that lands mid-load waits for the same promise instead of
   * failing with "nothing built yet". */
  function psLoadManifest() {
    if (PS.manifest) return Promise.resolve(PS.manifest);
    if (PS.loading) return PS.loading;
    PS.loading = apiCall('/api/runbook/prompt', {
      method: 'POST',
      body: JSON.stringify({ manifest: true, workspaceId: (activeWorkspace() || {}).id || '' }),
    }).then(r => {
      if (!r || !r.sections) throw new Error('The manifest came back empty.');
      PS.manifest = r;
      // ESSENTIALS to start: the stepper exists because the full prompt
      // is usually too much. EVERYTHING is one chip away.
      const ess = new Set((r.presets && r.presets.essentials) || []);
      PS.on = {};
      (r.sections || []).forEach(s => { PS.on[s.id] = ess.has(s.id); });
      return r;
    }).finally(() => { PS.loading = null; });
    return PS.loading;
  }

  function closePlanSteps() {
    const root = document.getElementById('plan-steps-modal');
    if (root) root.classList.add('hidden');
    clearTimeout(PS.timer);
    PS.seq++;
  }

  /* The size line: the estimate is instant (the manifest already knows
   * each section's cost), the exact number lands when the build does. */
  function psEstimate() {
    if (!PS.manifest) return 0;
    let n = 0, live = 0;
    (PS.manifest.sections || []).forEach(s => {
      const on = s.id === 'head' ? true : !!PS.on[s.id];
      if (on && s.chars > 0) { n += s.chars; live++; }
    });
    return n + Math.max(0, live - 1);   // the blank line between sections
  }

  function psPaintSize(note) {
    const el = document.getElementById('plan-steps-size');
    if (!el || !PS.manifest) return;
    if (note) { el.innerHTML = `<span class="text-amber-200/80">${escapeHtml(note)}</span>`; return; }
    const full = PS.manifest.fullChars || 0;
    const pct = full ? Math.round(PS.chars / full * 100) : 0;
    el.innerHTML = `<span class="text-white font-bold">${PS.chars.toLocaleString()} chars</span>`
      + ` · ${pct}% of the full ${full.toLocaleString()}`
      + (pct <= 40 ? ' · <span class="text-emerald-300">small enough to always copy</span>' : '');
  }

  function psScopeLine() {
    if (PS.scopeKind === 'folder' && PS.scopePath)
      return `One folder: ${PS.scopePath}/ and everything under it. The library page lists only what lives there.`;
    if (PS.scopeKind === 'project' && PS.scopePath) {
      const p = (PS.manifest && PS.manifest.projects || []).find(x => x.id === PS.scopePath);
      const root = p && p.root ? ` (${p.root}/ and everything under it)` : '';
      return `One project: ${p ? p.name : PS.scopePath}${root}. The state pages point at its corner of the library.`;
    }
    return 'The whole studio: the library page is the first 40 names of everything, plus the doors to the rest.';
  }

  /* ------------------------------------------------------------------ *
   * THE SCREEN. Left column: the round (task, presets, scope, fields,
   * capabilities). Right column: the prompt with its own COPY button,
   * and the paste box with its preview and RUN. Both columns scroll on
   * their own, so nothing is hidden behind a toggle.
   * ------------------------------------------------------------------ */
  function paintPlanStudio() {
    const body = document.getElementById('plan-steps-body');
    if (!body) return;
    if (!PS.manifest) {
      body.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">reading the studio…</div>';
      return;
    }
    const m = PS.manifest;
    const folders = m.folders || [];
    const projects = m.projects || [];
    const scopeChips = [
      { id: 'all', label: 'WHOLE STUDIO' },
      { id: 'folder', label: 'ONE FOLDER' },
      { id: 'project', label: 'ONE PROJECT' },
    ].map(c => `
      <button type="button" class="px-2.5 py-1 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
        PS.scopeKind === c.id ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
      }" data-ps-scope="${c.id}">${c.label}</button>`).join('');
    const scopeSelect = PS.scopeKind === 'folder'
      ? `<select id="plan-steps-scopepath" data-combo-placeholder="— pick a folder —" class="shrink-0 bg-black/50 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200">
           ${folders.length ? folders.map(f => `<option value="${escapeHtml(f)}"${f === PS.scopePath ? ' selected' : ''}>${escapeHtml(f)}/</option>`).join('')
                            : '<option value="">(no folders yet)</option>'}
         </select>`
      : PS.scopeKind === 'project'
      ? `<select id="plan-steps-scopepath" class="shrink-0 bg-black/50 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200">
           ${projects.length ? projects.map(p => `<option value="${escapeHtml(p.id)}"${p.id === PS.scopePath ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('')
                             : '<option value="">(no projects yet)</option>'}
         </select>`
      : '';
    const ess = new Set((m.presets && m.presets.essentials) || []);
    const fieldRows = (m.sections || []).map(s => {
      const locked = s.id === 'head';
      const on = locked ? true : !!PS.on[s.id];
      return `
      <label class="flex items-start gap-2 px-2 py-1.5 rounded-xl border cursor-pointer ${on ? 'bg-white/[0.05] border-white/[0.12]' : 'bg-transparent border-transparent hover:bg-white/[0.03]'} ${locked ? 'cursor-default' : ''}"
        title="${escapeHtml(s.what)}">
        <input type="checkbox" class="rounded focus:ring-0 w-3 h-3 mt-0.5 shrink-0" data-ps-field="${escapeHtml(s.id)}" ${on ? 'checked' : ''} ${locked ? 'disabled' : ''}/>
        <span class="min-w-0 flex-1">
          <span class="font-mono text-[10px] font-bold ${on ? 'text-white' : 'text-zinc-500'}">${escapeHtml(s.label)}</span>
          ${locked ? '<span class="font-mono text-[8.5px] text-amber-200/60 ml-1.5">always in — it is the contract of the reply</span>' : ''}
          <span class="block font-mono text-[9px] text-zinc-500 leading-snug">${escapeHtml(s.what)}</span>
        </span>
        <span class="font-mono text-[9px] text-zinc-500 shrink-0 mt-0.5">${s.chars ? s.chars.toLocaleString() + ' ch' : '—'}</span>
      </label>`;
    }).join('');
    const limitChips = [20, 40, 80, 150].map(n => `
      <button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn ${
        PS.nameLimit === n ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-400 border-white/[0.1] hover:bg-white/[0.12]'
      }" data-ps-limit="${n}">${n}</button>`).join('');
    const presetChips = PS_AUTONOMOUS_PRESETS.map(p => `
      <button type="button" class="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-left tactile-btn bg-amber-400/[0.08] border-amber-400/25 hover:bg-amber-400/[0.16]" data-ps-preset-mode="${p.id}"
        title="${escapeHtml(p.goal.slice(0, 180))}…">
        <span class="material-symbols-outlined text-[13px] text-amber-200 shrink-0">${p.icon}</span>
        <span class="font-mono text-[9px] font-bold text-amber-100 leading-tight">${p.label}</span>
      </button>`).join('');

    // (2026.12.15-1) The CONTINUES chip prefers the SESSION (the live
    // thread) over the raw planState group - a pasted follow-up joins
    // the same session even when the runner is closed.
    const running = (typeof sessionsActiveSummary === 'function'
                     && sessionsActiveSummary())
      || (planState && planState.taskGroupId
        ? { id: planState.taskGroupId, title: planState.taskTitle || 'automation task' } : null);

    body.innerHTML = `
      <div class="ps-grid">
        <!-- ===================== LEFT: the round ===================== -->
        <div class="ps-col flex flex-col gap-3.5">
          <div class="flex flex-col gap-2">
            <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">THE TASK / GOAL — what this round is for</div>
            <textarea id="plan-steps-task" rows="3" spellcheck="false"
              class="w-full px-3 py-2 rounded-xl recessed-well font-mono text-[10.5px] leading-relaxed text-white placeholder-zinc-500 resize-none"
              placeholder="One line on the goal — e.g. retexture everything under village/ with weathered wood and cold stone. It rides at the top of the prompt, so the AI knows the end-to-end workflow without hand-holding.">${escapeHtml(PS.task)}</textarea>
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">AUTONOMOUS PRESETS</span>
              <span class="font-mono text-[9px] text-zinc-600">one click: the goal + the fields the AI needs</span>
            </div>
            <div class="flex items-center gap-1.5 flex-wrap">${presetChips}</div>
          </div>
          <div class="flex flex-col gap-2">
            <div class="flex items-center gap-1.5 flex-wrap">
              <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">AI PERMISSIONS &amp; SCOPE — how far this round reaches</div>
              <span class="flex-1"></span>
              <!-- (2026.12.5-1) THE SETUP DOOR, ON THE SCREEN THAT NEEDS IT.
                   The scoped defaults (slot bindings, target size, style
                   budget, palette) shape what the prompt PROMISES the AI,
                   and the round's scope ladder is decided on this screen
                   too - so the controls had to be reachable from HERE,
                   not two surfaces away: this chip closes the studio,
                   lands on the SETUP tab with the slab in CAD mode, and
                   the studio reopens from the AUTOMATE door whenever you
                   come back. -->
              <button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]" data-ps-setup title="Scoped defaults, palette and animation locks — they shape what this round's prompt promises. Opens the SETUP tab, then come back here through AUTOMATE.">
                <span class="material-symbols-outlined text-[11px] align-middle">tune</span> SETUP…
              </button>
            </div>
            <div class="flex items-center gap-1.5 flex-wrap">${scopeChips}${scopeSelect}</div>
            <div class="font-mono text-[9px] text-zinc-500 leading-snug" id="plan-steps-scopeline">${escapeHtml(psScopeLine())}</div>
          </div>
          <div class="flex flex-col gap-2">
            <div class="flex items-center gap-1.5 flex-wrap">
              <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">THE FIELDS THE AI GETS</div>
              <span class="flex-1"></span>
              <button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn bg-white/[0.05] text-zinc-400 border-white/[0.1] hover:bg-white/[0.12]" data-ps-preset="essentials" title="The round that needs a plan but not a lecture">ESSENTIALS</button>
              <button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn bg-white/[0.05] text-zinc-400 border-white/[0.1] hover:bg-white/[0.12]" data-ps-preset="everything" title="Every section — the full prompt">EVERYTHING</button>
            </div>
            <div class="flex flex-col gap-0.5">${fieldRows}</div>
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">NAMES PER PAGE</span>
              ${limitChips}
            </div>
          </div>
          <details class="rounded-xl border border-white/[0.08] bg-black/25">
            <summary class="px-3 py-2 font-mono text-[10px] font-bold text-zinc-300 cursor-pointer select-none uppercase tracking-wide">AI CAPABILITIES — every operation the AI can put in a plan</summary>
            <div class="px-3 pb-3 flex flex-col gap-1.5">
              <div class="font-mono text-[9.5px] text-zinc-500 leading-relaxed">Every feature of this studio is an op the AI can emit in its plan JSON. Ask for them by name; the prompt teaches them with your real library state.</div>
              ${RUNBOOK_OPS_CHEATSHEET.map(([, name, what]) =>
                `<div class="px-2.5 py-1.5 rounded-xl bg-black/30 border border-white/[0.07] flex flex-col">
                  <span class="font-mono text-[10px] font-bold text-emerald-300">${escapeHtml(name)}</span>
                  <span class="font-mono text-[9.5px] text-zinc-400 leading-snug">${escapeHtml(what)}</span></div>`).join('')}
            </div>
          </details>
        </div>

        <!-- ============ RIGHT: the prompt AND the paste box ============ -->
        <div class="ps-col flex flex-col gap-3.5">
          <div class="flex flex-col gap-1.5 min-h-0 ps-prompt-col">
            <div class="flex items-center gap-1.5 flex-wrap">
              <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">THE PROMPT</div>
              <span class="font-mono text-[9px] text-zinc-600" id="plan-steps-prompt-note">${PS.prompt ? 'live — rebuilt as you tick' : 'building…'}</span>
              <span class="flex-1"></span>
              <button type="button" class="px-3 py-1 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10px] font-bold shadow-glow-white tactile-btn shrink-0" data-ps-copy title="Copy this prompt — built on demand if it is not ready yet">
                <span class="material-symbols-outlined text-[12px] align-middle mr-0.5">content_copy</span>COPY PROMPT
              </button>
            </div>
            <pre id="plan-steps-preview" class="px-3 py-2 rounded-xl recessed-well font-mono text-[9.5px] leading-relaxed text-zinc-300">${PS.prompt ? escapeHtml(PS.prompt) : '(building…)'}</pre>
          </div>

          <div class="flex flex-col gap-1.5 min-h-0 ps-paste-col">
            <div class="flex items-center gap-1.5 flex-wrap">
              <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">PASTE &amp; EXECUTE — the AI's reply</div>
              ${running ? `<span class="px-2 py-0.5 rounded-full bg-amber-400/10 border border-amber-400/30 font-mono text-[9px] font-bold text-amber-200 shrink-0" title="Another session is open - an id-less plan asks where it lands when it runs; a plan carrying its own taskGroupId always wins">OPEN ELSEWHERE: ${escapeHtml(running.title)}</span>` : ''}
              <span class="flex-1"></span>
              <button type="button" class="px-3 py-1 rounded-full bg-amber-400/90 hover:bg-amber-300 text-black font-mono text-[10px] font-bold tactile-btn shrink-0" data-ps-run title="Check the pasted plan against the real studio, then walk it page by page">
                <span class="material-symbols-outlined text-[12px] align-middle mr-0.5">play_arrow</span>RUN IT
              </button>
            </div>
            <textarea id="plan-studio-paste" rows="5" spellcheck="false" data-db-lang="json"
              class="w-full px-3 py-2 rounded-xl recessed-well font-mono text-[10.5px] leading-relaxed text-white placeholder-zinc-500 resize-none"
              placeholder='{"format":"strata.plan.v2","steps":[ ... ]} — paste the AI&#39;s reply; every step is checked against the real studio while you type'></textarea>
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">TASK GROUP</span>
              <span class="font-mono text-[9px] text-zinc-500">${running ? 'an id-less plan ASKS where it lands (new session / append as a round / no session); a plan carrying its own taskGroupId always wins'
                : 'give this round a name and every follow-up plan lands under it in the history'}</span>
            </div>
            <input id="plan-studio-tasktitle" type="text" spellcheck="false" value="${running ? escapeHtml(running.title) : ''}"
              class="w-full px-3 py-1.5 rounded-xl recessed-well font-mono text-[10px] text-white placeholder-zinc-500"
              placeholder="task title - e.g. Retexture the village (optional: the plan JSON may carry its own taskGroupId)"/>
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">FOLDER SCOPE</span>
              <span class="font-mono text-[9px] text-zinc-500">limit this session to ONE folder: reads report only it, writes outside are refused</span>
            </div>
            <div class="flex gap-1.5 items-center">
              <select id="plan-studio-scope" class="flex-1 px-3 py-1.5 rounded-xl recessed-well font-mono text-[10px] text-white bg-black/40 border border-white/10">
                <option value="">no scope — the plan sees the whole workspace</option>
                ${(window.boot?.folders || []).map(f => `<option value="${escapeHtml(f)}">${escapeHtml(f)}/</option>`).join('')}
              </select>
              <span class="font-mono text-[9px] text-zinc-500" id="plan-studio-scope-note">the plan's own scopeFolder is honoured; this pick overrides it</span>
            </div>
            <div class="rounded-2xl border border-white/[0.09] bg-black/30 p-2.5 min-h-[90px] max-h-[220px] overflow-y-auto" id="plan-studio-preview">
              <div class="font-mono text-[10px] text-zinc-500">Paste the plan. Every step is checked against the real assets, folders, colours and textures before anything runs.</div>
            </div>
          </div>
        </div>
      </div>`;

    // wiring — checkboxes repaint nothing: the row restyles itself
    body.querySelectorAll('[data-ps-field]').forEach(cb => cb.addEventListener('change', () => {
      PS.on[cb.dataset.psField] = cb.checked;
      const row = cb.closest('label');
      row.classList.toggle('bg-white/[0.05]', cb.checked);
      row.classList.toggle('border-white/[0.12]', cb.checked);
      row.querySelector('span.font-bold').classList.toggle('text-white', cb.checked);
      row.querySelector('span.font-bold').classList.toggle('text-zinc-500', !cb.checked);
      psPaintSize(`≈ ${psEstimate().toLocaleString()} chars — building…`);
      psScheduleRebuild();
    }));
    body.querySelectorAll('[data-ps-scope]').forEach(b => b.addEventListener('click', () => {
      PS.scopeKind = b.dataset.psScope;
      PS.scopePath = '';
      paintPlanStudio();
      psScheduleRebuild();
    }));
    const sel = body.querySelector('#plan-steps-scopepath');
    if (sel) sel.addEventListener('change', () => {
      PS.scopePath = sel.value;
      const line = document.getElementById('plan-steps-scopeline');
      if (line) line.textContent = psScopeLine();
      psScheduleRebuild();
    });
    // THE SETUP DOOR: one chip, straight to the controls that shape this
    // round's promise (scoped defaults, palette, animation locks). Closes
    // the studio, switches the slab to CAD + the SETUP tab, and says how
    // to come back - leaving the operator on a screen they did not choose
    // without a word is how doors feel dead.
    body.querySelectorAll('[data-ps-setup]').forEach(b => b.addEventListener('click', () => {
      const modal = document.getElementById('plan-steps-modal');
      if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
      const cad = document.getElementById('slab-mode-cad');
      if (cad) cad.click();
      if (typeof switchRightTab === 'function') switchRightTab('setup');
      toast('SETUP IS OPEN',
        'Scoped defaults, palette and animation locks — the AUTOMATE door brings you back to this round.', 'ok');
    }));
    body.querySelectorAll('[data-ps-preset]').forEach(b => b.addEventListener('click', () => {
      const set = new Set((PS.manifest.presets || {})[b.dataset.psPreset] || []);
      (PS.manifest.sections || []).forEach(s => { PS.on[s.id] = set.has(s.id); });
      paintPlanStudio();
      psScheduleRebuild();
    }));
    body.querySelectorAll('[data-ps-preset-mode]').forEach(b => b.addEventListener('click', () => {
      const p = PS_AUTONOMOUS_PRESETS.find(x => x.id === b.dataset.psPresetMode);
      if (!p) return;
      PS.task = p.goal;
      PS.scopeKind = p.scope || 'all';
      PS.scopePath = '';
      (PS.manifest.sections || []).forEach(s => {
        PS.on[s.id] = p.sections[s.id] !== undefined ? !!p.sections[s.id] : PS.on[s.id];
      });
      paintPlanStudio();
      psScheduleRebuild();
      toast('PRESET LOADED', `${p.label} — the goal and the fields are set; copy the prompt.`,
            'ok');
    }));
    body.querySelectorAll('[data-ps-limit]').forEach(b => b.addEventListener('click', () => {
      PS.nameLimit = Number(b.dataset.psLimit) || 40;
      paintPlanStudio();
      psScheduleRebuild();
    }));
    const task = body.querySelector('#plan-steps-task');
    if (task) task.addEventListener('input', () => {
      PS.task = task.value;      // no repaint: the caret must survive
      psPaintSize(`≈ ${psEstimate().toLocaleString()} chars — building…`);
      psScheduleRebuild();
    });
    // the prompt's own copy button, the paste box's own run button
    body.querySelectorAll('[data-ps-copy]').forEach(b =>
      b.addEventListener('click', () => psCopyPrompt()));
    body.querySelectorAll('[data-ps-run]').forEach(b =>
      b.addEventListener('click', () => psRunPlan()));
    psWirePastePreview();
    if (PS.prompt) psPaintSize();
  }

  /* ------------------------------------------------------------------ *
   * The paste box's live preview: every step of the pasted plan checked
   * against the real studio while you type (debounced, shared with the
   * old execute tab's logic).
   * ------------------------------------------------------------------ */
  function psWirePastePreview() {
    const area = document.getElementById('plan-studio-paste');
    const prev = document.getElementById('plan-studio-preview');
    if (!area || !prev || area.dataset.wired) return;
    area.dataset.wired = '1';
    area.addEventListener('input', () => {
      const raw = area.value.trim();
      if (!raw) {
        prev.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">Paste the plan. Every step is checked against the real assets, folders, colours and textures before anything runs.</div>';
        return;
      }
      prev.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">checking the plan…</div>';
      clearTimeout(PS.execTimer);
      PS.execTimer = setTimeout(async () => {
        try {
          const r = await apiCall('/api/runbook/preview', {
            method: 'POST', body: JSON.stringify({ text: raw }),
          }, true);
          if (area.value.trim() !== raw) return;
          if (!r.ok) {
            prev.innerHTML = `<div class="font-mono text-[10px] text-red-300">${escapeHtml(r.error || 'Could not read that runbook.')}</div>`;
            return;
          }
          prev.innerHTML = renderRunbookPreview(r);
        } catch (err) {
          prev.innerHTML = `<div class="font-mono text-[10px] text-red-300">${escapeHtml(err.message)}</div>`;
        }
      }, 300);
    });
  }

  /* ------------------------------------------------------------------ *
   * COPY — never blocked. If the prompt is not built yet it is built
   * NOW (the shared manifest promise first, then the assembled
   * prompt) and copied the moment it lands. The old "Pick the fields
   * first" refusal was wrong twice over: the fields were already
   * picked, and copy is the one action that should always work.
   * ------------------------------------------------------------------ */
  async function psCopyPrompt() {
    if (!requireServer()) return;
    if (!PS.prompt) {
      // A COPY outranks any pending debounce: cancel the scheduled
      // rebuild and invalidate whatever it has in flight, so THIS
      // rebuild wins the seq race instead of being discarded by a
      // timer that fires milliseconds later (found by driving the
      // browser: open -> click copy within a second -> the opener's
      // 280 ms debounce invalidated the copy's own build).
      clearTimeout(PS.timer);
      PS.seq++;
      try {
        await withBusy('BUILDING THE PROMPT…', async () => {
          await psLoadManifest();
          await psRebuild();
          if (!PS.prompt) await psRebuild();   // belt and braces
        });
      } catch (err) {
        toast('PROMPT BUILD FAILED', err.message, 'err');
        return;
      }
    }
    if (!PS.prompt) {
      toast('PROMPT NOT READY YET',
        'The studio is still reading your library — one more click in a moment.', 'warn');
      return;
    }
    try {
      await copyTextRobust(PS.prompt);
      toast('PLAN PROMPT COPIED',
        `${PS.chars.toLocaleString()} chars — paste it to your AI, then paste its reply into the execute box.`, 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  /* ------------------------------------------------------------------ *
   * RUN — the pasted plan goes to the walker (a PLAN walks page by
   * page) or the classic one-lump apply, with the task group riding
   * along. An empty box focuses itself instead of scolding.
   * ------------------------------------------------------------------ */
  async function psRunPlan() {
    const body = document.getElementById('plan-steps-body');
    const area = document.getElementById('plan-studio-paste');
    if (!area) return;
    // (2026.12.23-6, FIX 2) the double-apply lock: never fire a run while
    // another plan is still in flight - the veil is up, and this door
    // must refuse too, not stack a second apply behind it.
    if (typeof planRunning !== 'undefined' && planRunning) {
      planRunRefuseToast();
      return;
    }
    const raw = area.value.trim();
    if (!raw) {
      area.focus();
      area.scrollIntoView({ block: 'nearest' });
      toast('NOTHING PASTED YET', 'Paste the AI\u2019s plan reply in the box — it is right below the prompt.', 'warn');
      return;
    }
    const title = (body.querySelector('#plan-studio-tasktitle') || {}).value || '';
    let gid = '', gtitle = title.trim();
    try {
      const gm = raw.match(/\{[\s\S]*\}/);
      const j = gm ? JSON.parse(gm[0]) : null;
      if (j && j.taskGroupId) gid = String(j.taskGroupId);
      if (j && j.taskTitle) gtitle = String(j.taskTitle);
    } catch { /* the preview already complained */ }
    const scopeSel = (document.getElementById('plan-studio-scope') || {}).value || '';
    closePlanSteps();
    // (2026.12.23-6, FIX 6) gid='' flows into the SAME decision as every
    // other door: openPlanRunner -> sessionsPlanOpened. An id-less plan
    // asks where it lands (new session / append to the open one / none)
    // instead of silently inheriting a group; the Plan Studio's task
    // title rides along as the new session's name when one is minted.
    if (typeof replyIsAPlan === 'function' && replyIsAPlan(raw)) {
      openPlanRunner(raw, { taskGroupId: gid, taskTitle: gtitle, scopeFolder: scopeSel });
      return;
    }
    try {
      const r = await withBusy('RUNNING THE PLAN…', () => apiCall('/api/runbook/apply', {
        method: 'POST', body: JSON.stringify({ text: raw,
          taskGroupId: gid, taskTitle: gtitle, scopeFolder: scopeSel }),
      }));
      // (2026.12.23-6, FIX 3) apiCall answers null while the server is not
      // live - bail honestly instead of dereferencing it.
      if (!r) throw new Error('the studio server is not answering - the plan did not run');
      if (!r.ok) throw new Error(r.error || 'The runbook could not be read.');
      await afterMutation(r, 'PLAN RUN',
        `${(r.counts || {}).done || 0} step(s) done`
        + ((r.counts || {}).failed ? `, ${(r.counts || {}).failed} skipped` : ''), 'ok');
      const lines = (r.steps || []).map(s =>
        `${s.ok ? '\u2713' : '\u2717'} ${s.title} :: ${s.detail}`).join('\n');
      await askConfirm({ title: 'RUNBOOK RESULTS', body: lines || 'Nothing ran.', confirmLabel: 'DONE' });
    } catch (err) {
      toast('RUNBOOK FAILED', err.message, 'err');
    }
  }

  /* The live assembly: only the picked sections are built server-side, so
   * this is one small request however big the library is. */
  function psScheduleRebuild() {
    clearTimeout(PS.timer);
    PS.timer = setTimeout(() =>
      psRebuild().catch(err => toast('PROMPT BUILD FAILED', err.message, 'err')), 280);
  }

  async function psRebuild() {
    if (!PS.manifest) return;
    const seq = ++PS.seq;
    const body = {
      workspaceId: (activeWorkspace() || {}).id || '',
      sections: PS.on,
      task: PS.task,
      nameLimit: PS.nameLimit,
    };
    if (PS.scopeKind === 'folder' && PS.scopePath) body.folder = PS.scopePath;
    if (PS.scopeKind === 'project' && PS.scopePath) body.project = PS.scopePath;
    const r = await apiCall('/api/runbook/prompt', {
      method: 'POST', body: JSON.stringify(body),
    });
    if (seq !== PS.seq) return;
    PS.prompt = r.prompt || '';
    PS.chars = r.length || PS.prompt.length;
    psPaintSize();
    const pre = document.getElementById('plan-steps-preview');
    if (pre) pre.textContent = PS.prompt;
    const note = document.getElementById('plan-steps-prompt-note');
    if (note) note.textContent = PS.prompt ? 'live — rebuilt as you tick' : 'building…';
  }

  /* ------------------------------------------------------------------ *
   * Boot: the card paints into the AUTOMATE panel's plan slot (51 builds
   * it before this file runs), the panel toggle re-paints it so the
   * door is always there, and the top-rail AUTOMATE button opens the
   * studio from anywhere without visiting the AUTOMATE surface first.
   * ------------------------------------------------------------------ */
  (function bootPlanSteps() {
    renderPlanStepsCard();
    wireTopAutomateButton();
    const _origSetAutomateOpen = setAutomateOpen;
    setAutomateOpen = function (open) {
      const r = _origSetAutomateOpen(open);
      renderPlanStepsCard();
      return r;
    };
  })();
