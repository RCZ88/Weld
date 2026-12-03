/* =====================================================================
 * DesignBridge Studio - 67-plan-steps.js
 * THE PLAN PROMPT, IN STEPS
 *
 * The plan prompt is the biggest prompt in the studio: the whole plan
 * protocol plus a page of real state. A round that only retextures one
 * folder never needed all of it - and a prompt bigger than the round
 * takes longer to build, longer to paste and longer for the model to
 * read, until at the far end it outgrows a clipboard. This is the fix
 * the operator drives: a few steps on the SCOPE and the FIELDS the round
 * actually needs, BEFORE any AI is asked to plan anything. The server
 * assembles only the asked-for sections (the parts left out are never
 * built at all), and the prompt that comes out is as small as the round
 * itself.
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
  };

  /* ------------------------------------------------------------------ *
   * The card in the AUTOMATE panel: the door to the stepper, plus the
   * one-click full prompt for whoever wants the whole thing anyway.
   * ------------------------------------------------------------------ */
  function renderPlanStepsCard() {
    const host = document.getElementById('automate-plan-slot');
    if (!host || host.dataset.planSteps) return;
    host.dataset.planSteps = '1';
    host.innerHTML = `
      <div class="flex items-center gap-1.5">
        <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">THE PLAN PROMPT, IN STEPS</div>
      </div>
      <p class="font-mono text-[9.5px] text-zinc-500 leading-snug">
        A few steps on the scope and the fields this round needs — BEFORE
        any AI plans anything. The prompt that comes out is as small as the
        round itself: it always copies, and it builds fast, because the
        parts you leave out are never built at all.</p>
      <button class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-amber-400/90 hover:bg-amber-300 font-mono text-[10.5px] font-bold text-black tactile-btn" id="automate-plan-steps" title="Scope, fields, task — three steps, one small prompt">
        <span class="material-symbols-outlined text-[13px]">checklist</span>
        <span>BUILD THE PLAN PROMPT</span>
      </button>
      <button class="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-300 tactile-btn" id="automate-plan-full" title="The whole prompt in one click — every section, the library at a glance">
        <span class="material-symbols-outlined text-[12px]">content_copy</span>
        <span>OR COPY THE FULL PROMPT</span>
      </button>`;
    host.querySelector('#automate-plan-steps').addEventListener('click', openPlanSteps);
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
   * The modal. Same centred, viewport-capped shape as every dialog in
   * the app (see #plan-steps-card in studio.css): the card can never be
   * taller than the screen and its body scrolls on its own — the lesson
   * of the locks page, applied from birth.
   * ------------------------------------------------------------------ */
  function planStepsDom() {
    let root = document.getElementById('plan-steps-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'plan-steps-modal';
    root.className = 'hidden';
    root.innerHTML = `
      <div id="plan-steps-card">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-8 h-8 rounded-lg bg-amber-400/15 border border-amber-400/30 text-amber-200 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[16px]">checklist</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-sm font-bold text-white uppercase tracking-wide">THE PLAN PROMPT, IN STEPS</div>
            <div class="font-mono text-[9.5px] text-zinc-400">the scope, the fields, the round — a prompt as small as the round itself</div>
          </div>
          <button class="px-3 h-8 rounded-full bg-white/[0.09] hover:bg-white/[0.2] border border-white/20 flex items-center justify-center gap-1.5 font-mono text-[10.5px] font-bold text-zinc-100 hover:text-white tactile-btn shrink-0" id="plan-steps-close" title="Close (Esc)">
            <span class="material-symbols-outlined text-[15px]">close</span><span>CLOSE</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 px-5 py-4 flex flex-col gap-4" id="plan-steps-body">
          <div class="font-mono text-[10px] text-zinc-500">reading the studio…</div>
        </div>
        <div class="flex items-center justify-between gap-3 px-5 py-3 border-t border-white/[0.08] shrink-0">
          <div class="font-mono text-[9.5px] text-zinc-400 leading-snug min-w-0" id="plan-steps-size">—</div>
          <div class="flex items-center gap-2 shrink-0">
            <button class="px-4 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-100 tactile-btn" id="plan-steps-run" title="Close this and paste the AI's reply into RUN A PLAN">
              <span>PASTE ITS REPLY — RUN A PLAN</span>
            </button>
            <button class="px-5 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold shadow-glow-white tactile-btn" id="plan-steps-copy" title="Copy the assembled prompt to the clipboard">
              <span class="material-symbols-outlined text-[13px] align-middle mr-1">content_copy</span><span>COPY THE PROMPT</span>
            </button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closePlanSteps(); });
    root.querySelector('#plan-steps-close').addEventListener('click', closePlanSteps);
    root.querySelector('#plan-steps-run').addEventListener('click', () => {
      closePlanSteps();
      openRunbook();
    });
    root.querySelector('#plan-steps-copy').addEventListener('click', async () => {
      if (!PS.prompt) { toast('NOTHING BUILT YET', 'Pick the fields first.', 'warn'); return; }
      await copyTextRobust(PS.prompt);
      toast('PLAN PROMPT COPIED',
        `${PS.chars.toLocaleString()} chars — paste it to your AI, then RUN A PLAN with its reply.`, 'ok');
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) { e.stopPropagation(); closePlanSteps(); }
    });
    // While the stepper is open it IS the surface: the 'a' hotkey (the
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

  function openPlanSteps() {
    if (!requireServer()) return;
    const root = planStepsDom();
    root.classList.remove('hidden');
    // fresh round state, every open
    PS.scopeKind = 'all'; PS.scopePath = ''; PS.task = ''; PS.nameLimit = 40;
    PS.prompt = ''; PS.chars = 0;
    const body = document.getElementById('plan-steps-body');
    body.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">reading the studio…</div>';
    document.getElementById('plan-steps-size').textContent = '—';
    (async () => {
      try {
        const r = await apiCall('/api/runbook/prompt', {
          method: 'POST',
          body: JSON.stringify({ manifest: true, workspaceId: (activeWorkspace() || {}).id || '' }),
        });
        if (!r || !r.sections) throw new Error('The manifest came back empty.');
        PS.manifest = r;
        // ESSENTIALS to start: the stepper exists because the full prompt
        // is usually too much. EVERYTHING is one chip away.
        const ess = new Set((r.presets && r.presets.essentials) || []);
        PS.on = {};
        (r.sections || []).forEach(s => { PS.on[s.id] = ess.has(s.id); });
        paintPlanSteps();
        psScheduleRebuild();
      } catch (err) {
        body.innerHTML = `<div class="font-mono text-[10px] text-red-300">${escapeHtml(err.message)}</div>`;
      }
    })();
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

  function paintPlanSteps() {
    const body = document.getElementById('plan-steps-body');
    if (!body || !PS.manifest) return;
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
      ? `<select id="plan-steps-scopepath" class="shrink-0 bg-black/50 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200">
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
    const every = new Set((m.presets && m.presets.everything) || []);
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

    body.innerHTML = `
      <div class="flex flex-col gap-2">
        <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">STEP 1 — THE SCOPE</div>
        <div class="flex items-center gap-1.5 flex-wrap">${scopeChips}${scopeSelect}</div>
        <div class="font-mono text-[9px] text-zinc-500 leading-snug" id="plan-steps-scopeline">${escapeHtml(psScopeLine())}</div>
      </div>
      <div class="flex flex-col gap-2">
        <div class="flex items-center gap-1.5 flex-wrap">
          <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">STEP 2 — THE FIELDS THE AI GETS</div>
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
      <div class="flex flex-col gap-2">
        <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">STEP 3 — THE ROUND</div>
        <textarea id="plan-steps-task" rows="2" spellcheck="false"
          class="w-full px-3 py-2 rounded-xl recessed-well font-mono text-[10.5px] leading-relaxed text-white placeholder-zinc-500 resize-none"
          placeholder="One line on what this round is for — it rides at the top of the prompt, e.g. retexture everything under village/ with weathered wood and cold stone">${escapeHtml(PS.task)}</textarea>
      </div>
      <div class="flex flex-col gap-1.5 min-h-0">
        <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">THE PROMPT</div>
        <pre id="plan-steps-preview" class="px-3 py-2 rounded-xl recessed-well font-mono text-[9.5px] leading-relaxed text-zinc-300">${PS.prompt ? escapeHtml(PS.prompt) : '(building…)'}</pre>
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
      paintPlanSteps();
      psScheduleRebuild();
    }));
    const sel = body.querySelector('#plan-steps-scopepath');
    if (sel) sel.addEventListener('change', () => {
      PS.scopePath = sel.value;
      const line = document.getElementById('plan-steps-scopeline');
      if (line) line.textContent = psScopeLine();
      psScheduleRebuild();
    });
    body.querySelectorAll('[data-ps-preset]').forEach(b => b.addEventListener('click', () => {
      const set = new Set((PS.manifest.presets || {})[b.dataset.psPreset] || []);
      (PS.manifest.sections || []).forEach(s => { PS.on[s.id] = set.has(s.id); });
      paintPlanSteps();
      psScheduleRebuild();
    }));
    body.querySelectorAll('[data-ps-limit]').forEach(b => b.addEventListener('click', () => {
      PS.nameLimit = Number(b.dataset.psLimit) || 40;
      paintPlanSteps();
      psScheduleRebuild();
    }));
    const task = body.querySelector('#plan-steps-task');
    if (task) task.addEventListener('input', () => {
      PS.task = task.value;      // no repaint: the caret must survive
      psPaintSize(`≈ ${psEstimate().toLocaleString()} chars — building…`);
      psScheduleRebuild();
    });
    if (PS.prompt) psPaintSize();
  }

  /* The live assembly: only the picked sections are built server-side, so
   * this is one small request however big the library is. */
  function psScheduleRebuild() {
    clearTimeout(PS.timer);
    PS.timer = setTimeout(psRebuild, 280);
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
    try {
      const r = await apiCall('/api/runbook/prompt', {
        method: 'POST', body: JSON.stringify(body),
      });
      if (seq !== PS.seq) return;
      PS.prompt = r.prompt || '';
      PS.chars = r.length || PS.prompt.length;
      psPaintSize();
      const pre = document.getElementById('plan-steps-preview');
      if (pre) pre.textContent = PS.prompt;
    } catch (err) {
      if (seq !== PS.seq) return;
      toast('PROMPT BUILD FAILED', err.message, 'err');
    }
  }

  /* ------------------------------------------------------------------ *
   * Boot: the card paints into the AUTOMATE panel's plan slot (51 builds
   * it before this file runs), and the panel toggle re-paints it so the
   * door is always there.
   * ------------------------------------------------------------------ */
  (function bootPlanSteps() {
    renderPlanStepsCard();
    const _origSetAutomateOpen = setAutomateOpen;
    setAutomateOpen = function (open) {
      const r = _origSetAutomateOpen(open);
      renderPlanStepsCard();
      return r;
    };
  })();
