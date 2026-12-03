/* =====================================================================
 * DesignBridge Studio - 46-runbook.js
 * RUN A WHOLE PLAN IN ONE PASTE
 *
 * The runbook is the answer to prompt ping-pong: instead of copying one
 * prompt per asset and pasting each answer back by hand, the AI answers
 * once with a numbered list of studio operations and this door executes
 * the sequence - folders, new assets, compiles, texture bindings,
 * animations, renames - validating every step before anything is written.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* Where the prompt comes from: always the server, which knows the real
   * assets, folders, colours and textures to list inside it. */
  async function runbookPromptFor() {
    const w = activeWorkspace();
    const r = await apiCall('/api/runbook/prompt', {
      method: 'POST', body: JSON.stringify({ workspaceId: (w || {}).id || '' }),
    });
    return r.prompt;
  }

  /* Same dry-run discipline as the slotmap door: every step is checked
   * against the real studio while the operator types, so a plan that
   * renames the wrong asset or binds a colour that does not exist is
   * visible before APPLY is pressed. */
  let runbookPreviewTimer = null;
  let runbookPreviewSeq = 0;

  /* Colour swatches inside the detail lines: #RRGGBB tokens become dots, so
   * a slotmap row reads as "rust on that grey" at a glance instead of as two
   * hex strings to compare by eye. */
  function detailWithSwatches(detail) {
    return escapeHtml(String(detail || '')).replace(
      /#[0-9A-Fa-f]{6}/g, hx =>
        `<span class="inline-block w-2.5 h-2.5 rounded-sm border border-white/25 align-middle mx-0.5" style="background:${hx}"></span>${hx}`);
  }

  function renderRunbookPreview(r) {
    const c = r.counts || {};
    const stops = (r.steps || []).filter(s => s.op === 'ask_human').length;
    const isPlan = (r.steps || []).some(s => ['stage', 'ask_human', 'note', 'open'].includes(s.op));
    const head = `<div class="text-zinc-400 mb-1">${c.steps || 0} step(s)`
      + ` · <span class="text-emerald-300">${c.willDo || 0} will run</span>`
      + (stops ? ` · <span class="text-amber-300">${stops} stop(s) for you</span>` : '')
      + ((c.problems || 0) ? ` · <span class="text-red-300">${c.problems} problem(s)</span>` : '')
      + (isPlan ? `<div class="mt-1 text-sky-300">This is a PLAN - it opens the plan runner and walks page by page.</div>` : '')
      + '</div>';
    const rows = (r.steps || []).map(s => {
      // Flow ops get their own faces: a stage is a chapter head, an
      // ask_human is a stop, a note is context, an open says what lands on
      // the stage.
      if (s.op === 'stage') {
        return `<div class="mt-2.5 mb-0.5 font-mono text-[10px] font-bold text-white uppercase tracking-widest border-b border-white/[0.12] pb-0.5">PAGE · ${escapeHtml(s.stage || s.detail || 'untitled')}</div>`;
      }
      if (s.op === 'ask_human') {
        return `<div class="flex items-start gap-1.5 min-w-0 mt-1 px-2 py-1.5 rounded-xl bg-amber-400/[0.08] border border-amber-400/25">
          <span class="font-mono text-[9.5px] px-1.5 py-0.5 rounded-full border shrink-0 bg-amber-400/15 text-amber-200 border-amber-400/30">STOP</span>
          <span class="text-amber-100 min-w-0 break-words leading-snug">${escapeHtml(s.message || s.detail || '')}${s.expect && s.expect !== 'confirm' ? ` <span class="text-amber-300/70">(${escapeHtml(s.expect)})</span>` : ''}</span>
        </div>`;
      }
      if (s.op === 'note') {
        return `<div class="mt-1 pl-2 border-l-2 border-white/15 text-zinc-400 italic leading-snug">${escapeHtml(s.detail || '')}</div>`;
      }
      const chip = `<span class="font-mono text-[9.5px] px-1.5 py-0.5 rounded-full border shrink-0 ${
        s.ok ? 'bg-emerald-400/10 text-emerald-300 border-emerald-400/25'
             : 'bg-red-400/10 text-red-300 border-red-400/25'}">${escapeHtml(s.op || '?')}</span>`;
      return `<div class="flex items-start gap-1.5 min-w-0 mt-1">
        ${chip}
        <span class="${s.ok ? 'text-zinc-300' : 'text-red-300'} min-w-0 break-words leading-snug">${detailWithSwatches(s.detail)}</span>
      </div>`;
    }).join('');
    const notes = (r.notes || []).length
      ? `<div class="mt-2 text-amber-300 leading-snug">${escapeHtml(r.notes.join('  ·  ')).slice(0, 400)}</div>` : '';
    return head + (rows || '<div class="text-zinc-500">no steps</div>') + notes;
  }

  async function previewRunbook(text) {
    const gen = askPreviewGeneration();
    const seq = ++runbookPreviewSeq;
    clearTimeout(runbookPreviewTimer);
    const raw = String(text || '').trim();
    if (!raw) {
      setAskPreview('<span class="text-zinc-500">Paste the AI\'s runbook reply. Every step is checked against the real assets, folders, colours and textures before anything runs.</span>'
        + '<div class="mt-2 text-zinc-500">One plan, many operations — each step runs in order</div>'
        + '<pre class="mt-1 text-[9.5px] text-zinc-400 whitespace-pre-wrap">'
        + '{"format":"strata.runbook.v1","steps":[\n'
        + '  {"op":"folder","path":"mobs/guards"},\n'
        + '  {"op":"create","name":"guard_drone","track":"model","folder":"mobs/guards"},\n'
        + '  {"op":"compile","asset":"guard_drone","source":"model guard_drone ..."},\n'
        + '  {"op":"slotmap","assets":["guard_drone"],"bind":{"#3A3F45":"rusted_iron"}}\n'
        + ']}</pre>', 'WHAT WILL RUN');
      return;
    }
    setAskPreview('<span class="text-zinc-500">checking the plan…</span>', 'WHAT WILL RUN');
    runbookPreviewTimer = setTimeout(async () => {
      try {
        const r = await apiCall('/api/runbook/preview', {
          method: 'POST', body: JSON.stringify({ text: raw }),
        });
        if (seq !== runbookPreviewSeq || gen !== askPreviewGeneration()) return;
        if (!r.ok) {
          setAskPreview(`<span class="text-red-300">${escapeHtml(r.error || 'Could not read that runbook.')}</span>`,
                        'WHAT WILL RUN');
          return;
        }
        setAskPreview(renderRunbookPreview(r), 'WHAT WILL RUN');
      } catch (err) {
        if (seq !== runbookPreviewSeq || gen !== askPreviewGeneration()) return;
        setAskPreview(`<span class="text-red-300">${escapeHtml(err.message)}</span>`, 'WHAT WILL RUN');
      }
    }, 260);
  }

  /* Does this reply carry flow ops (stages, ask_human, opens)? If so it is
   * a PLAN, and it goes to the plan runner - walked page by page with stops
   * for the operator - rather than the one-lump apply. Plain runbooks keep
   * the classic door. */
  function replyIsAPlan(txt) {
    return /"op"\s*:\s*"(stage|ask_human|note|open)"/.test(String(txt || ''));
  }

  async function openRunbook() {
    const text = await askText({
      title: 'RUN A WHOLE PLAN', label: 'the plan / runbook JSON reply',
      help: 'One JSON object with a "steps" array. Add stage and ask_human steps and it '
          + 'runs as a walked plan - machine pages run on their own, ask_human pages stop '
          + 'for you. The whole reply is fine; the JSON is found inside it. Ctrl+Enter to run.',
      value: '', multiline: true, confirmLabel: 'RUN IT',
      previewLabel: 'WHAT WILL RUN',
      previewHint: '<span class="text-zinc-500">Paste the plan. Every step is checked before anything runs.</span>',
      onInput: (txt) => previewRunbook(txt),
      // The prompt that writes the plan travels WITH the door: the round
      // trip used to start in another tab, which made "run a plan" a
      // two-place ritual for no reason. Copy it, or paste the reply
      // straight from the clipboard, without leaving this popup.
      actions: [
        { label: 'COPY THE PLAN PROMPT', icon: 'content_copy',
          title: 'Copy the prompt that asks an AI to write this plan (it lists your real assets, folders and locks)',
          run: async () => {
            try {
              const txt = await withBusy('BUILDING THE PROMPT…', () => runbookPromptFor());
              await copyTextRobust(txt);
              toast('PLAN PROMPT COPIED',
                'Paste it to your AI, then paste its reply here and press RUN IT.', 'ok');
            } catch (err) { toast('COPY FAILED', err.message, 'err'); }
          } },
        { label: 'BUILD IT IN STEPS', icon: 'checklist',
          title: 'Scope, fields, task — pick what this round needs BEFORE the AI plans anything. The prompt that comes out is as small as the round itself, so it always copies',
          run: async () => { askClose(null); openPlanSteps(); } },
        { label: 'PASTE FROM CLIPBOARD', icon: 'content_paste',
          title: 'Paste the clipboard into the field',
          run: async () => {
            try {
              const clip = await navigator.clipboard.readText();
              if (!clip) { toast('CLIPBOARD EMPTY', 'Copy the AI reply first.', 'warn'); return; }
              const area = document.getElementById('ask-area');
              area.value = clip;
              area.dispatchEvent(new Event('input', { bubbles: true }));
            } catch (err) { toast('PASTE FAILED', err.message, 'err'); }
          } },
      ],
    });
    if (text === null || !String(text).trim()) return;
    if (replyIsAPlan(text)) { openPlanRunner(text); return; }
    try {
      const r = await withBusy('RUNNING THE PLAN\u2026', () => apiCall('/api/runbook/apply', {
        method: 'POST', body: JSON.stringify({ text }),
      }));
      if (!r.ok) throw new Error(r.error || 'The runbook could not be read.');
      // The apply response carries the refreshed projects/folders/batches,
      // so the tree, revision rail and viewport all come back in one pass.
      await afterMutation(r, 'PLAN RUN',
        `${(r.counts || {}).done || 0} step(s) done`
        + ((r.counts || {}).failed ? `, ${(r.counts || {}).failed} skipped` : ''), 'ok');
      const lines = (r.steps || []).map(s =>
        `${s.ok ? '\u2713' : '\u2717'} ${s.title} :: ${s.detail}`).join('\n');
      await askConfirm({
        title: 'RUNBOOK RESULTS',
        body: lines || 'Nothing ran.',
        confirmLabel: 'DONE',
      });
    } catch (err) {
      toast('RUNBOOK FAILED', err.message, 'err');
    }
  }

  /* The prompts-panel callout buttons: copy the prompt without hunting for
   * the shelf row, and open the door directly. */
  (function wireRunbook() {
    const copyBtn = document.getElementById('runbook-copy-btn');
    const pasteBtn = document.getElementById('runbook-paste-btn');
    if (copyBtn) copyBtn.addEventListener('click', () => copyShelfPrompt('runbook', copyBtn));
    if (pasteBtn) pasteBtn.addEventListener('click', () => openRunbook());
  })();
