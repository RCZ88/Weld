/* =====================================================================
 * DesignBridge Studio - 32-ask-dialogs.js
 * ASK - the app's own dialog used by every paste door.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * ASK — the app's own dialog, in place of the browser's
   * Native prompt() and confirm() are modal to the whole browser, unstyled,
   * untranslatable, and they cannot show a field with a fixed prefix - which
   * is exactly what renaming a folder needs: the parent path visible but not
   * editable, so an edit cannot silently move the folder somewhere else.
   * ===================================================================== */
  const askModal = document.getElementById('ask-modal');
  let askResolve = null;
  let askField = null;      // the input or the textarea, whichever is showing
  let askOnInput = null;    // live validation while a JSON reply is pasted
  let askGeneration = 0;    // discards a preview that answers after the dialog closed

  function setAskPreview(html, label) {
    const wrap = document.getElementById('ask-preview-wrap');
    if (!wrap) return;
    const body = document.getElementById('ask-preview');
    const cap = document.getElementById('ask-preview-label');
    if (label) cap.textContent = label;
    body.innerHTML = html || '';
    wrap.classList.toggle('hidden', !html);
  }

  function askPreviewGeneration() { return askGeneration; }

  function askClose(value) {
    askModal.classList.add('hidden');
    askModal.classList.remove('flex');
    askOnInput = null;
    askGeneration++;
    askScopePick = '';
    setAskPreview('', '');
    const act = document.getElementById('ask-action-row');
    if (act) { act.classList.add('hidden'); act.classList.remove('flex'); act.innerHTML = ''; }
    const fn = askResolve;
    askResolve = null;
    if (fn) fn(value);
  }

  /* An optional row of scope chips (ALL / THIS FOLDER / THIS PROJECT...).
   * The dialog resolves with the typed string exactly as before; the picked
   * scope is read with askTextScope() after the await, so no existing caller
   * changes shape. */
  let askScopePick = '';
  let askScopeChoices = [];

  function askTextScope() { return askScopePick; }

  function renderAskScope(o) {
    const row = document.getElementById('ask-scope-row');
    askScopeChoices = (o && o.scopeChoices) || [];
    askScopePick = (o && o.scopeValue) || (askScopeChoices[0] && askScopeChoices[0].id) || '';
    if (!askScopeChoices.length) { row.classList.add('hidden'); row.classList.remove('flex'); row.innerHTML = ''; return; }
    row.classList.remove('hidden'); row.classList.add('flex');
    const paint = () => {
      row.innerHTML = '<span class="font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider mr-0.5">'
        + escapeHtml((o && o.scopeLabel) || 'APPLY TO') + '</span>'
        + askScopeChoices.map(c => `<button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
          c.id === askScopePick ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
        }" data-askscope="${escapeHtml(c.id)}" title="${escapeHtml(c.title || c.label || '')}">${escapeHtml(c.label || c.id)}</button>`).join('');
      row.querySelectorAll('[data-askscope]').forEach(b => b.addEventListener('click', () => {
        askScopePick = b.dataset.askscope;
        if (typeof o.onScopeChange === 'function') o.onScopeChange(askScopePick);
        paint();
      }));
    };
    paint();
  }

  function renderAskActions(o) {
    /* The paste doors answer a prompt, and the prompt used to live in a
     * different tab - so half of every round trip was navigation. A dialog
     * can now carry its own action buttons ("COPY THE PROMPT…", "PASTE FROM
     * CLIPBOARD") right under the field, and the whole round trip happens
     * in the one place the reply is expected. */
    const row = document.getElementById('ask-action-row');
    const actions = (o && o.actions) || [];
    if (!actions.length) { row.classList.add('hidden'); row.classList.remove('flex'); row.innerHTML = ''; return; }
    row.classList.remove('hidden'); row.classList.add('flex');
    row.innerHTML = actions.map((a, i) => `
      <button type="button" class="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-200 hover:text-white tactile-btn"
        data-ask-action="${i}" title="${escapeHtml(a.title || a.label || '')}">
        ${a.icon ? `<span class="material-symbols-outlined text-[12px]">${escapeHtml(a.icon)}</span>` : ''}
        <span>${escapeHtml(a.label)}</span>
      </button>`).join('');
    row.querySelectorAll('[data-ask-action]').forEach(b =>
      b.addEventListener('click', async e => {
        e.preventDefault();
        e.stopPropagation();
        try { await actions[Number(b.dataset.askAction)].run(); }
        catch (err) { toast('ACTION FAILED', err.message, 'err'); }
      }));
  }

  /** Returns a Promise of the typed string, or null if cancelled. */
  function askText(opts) {
    const o = opts || {};
    renderAskScope(o);
    renderAskActions(o);
    document.getElementById('ask-icon').textContent = o.icon || 'edit';
    document.getElementById('ask-title').textContent = o.title || 'Enter a value';
    document.getElementById('ask-body').textContent = o.body || '';
    document.getElementById('ask-label').textContent = o.label || 'Name';
    document.getElementById('ask-help').textContent = o.help || '';
    /* (2026.12.18-4) THE HELP LINE IS HOVER-ONLY NOW: the dialog card is
     * a data-desc host and the help rides the hover pop (and a right-
     * click locks it). No help -> no host attribute -> no pop. */
    const _askCard = document.getElementById('ask-card');
    if (_askCard) {
      if (o.help) _askCard.setAttribute('data-desc', o.help);
      else _askCard.removeAttribute('data-desc');
    }
    const pre = document.getElementById('ask-prefix');
    pre.textContent = o.prefix || '';
    pre.classList.toggle('hidden', !o.prefix);
    pre.classList.toggle('flex', !!o.prefix);
    // o.wide: the paste doors (RUN A PLAN, PASTE WORLD JSON) get a card
    // three times wider and a textarea three times taller - a plan reply
    // is thousands of characters, and a 28rem box with 9 rows forced the
    // whole round trip through a keyhole.
    const card = askModal.querySelector(':scope > div');
    if (card) card.classList.toggle('ask-wide', !!o.wide);
    const area = document.getElementById('ask-area');
    const single = document.getElementById('ask-input').parentElement;
    const input = o.multiline ? area : document.getElementById('ask-input');
    area.classList.toggle('hidden', !o.multiline);
    single.classList.toggle('hidden', !!o.multiline);
    area.rows = o.multiline ? (o.wide ? 20 : 9) : 9;
    input.value = o.value || '';
    input.placeholder = o.placeholder || '';
    document.getElementById('ask-field').classList.remove('hidden');
    // The confirm button says what THIS dialog does. 'RENAME' leaked onto
    // every single-line door (a paste-AI-JSON box with a RENAME button)
    // because it was the default; the default is the neutral OK/SAVE now
    // and the three rename doors say RENAME explicitly.
    document.getElementById('ask-ok').textContent = o.confirmLabel || (o.multiline ? 'SAVE' : 'OK');
    document.getElementById('ask-ok').className = 'px-5 py-2 rounded-full bg-white hover:bg-zinc-100 '
      + 'text-zinc-950 font-mono text-xs font-bold shadow-glow-white tactile-btn';
    // A JSON reply can be checked as it is pasted: which asset each colour
    // belongs to, and whether the asset, colour or texture exists at all.
    askOnInput = typeof o.onInput === 'function' ? o.onInput : null;
    askGeneration++;
    const wrap = document.getElementById('ask-preview-wrap');
    wrap.classList.toggle('hidden', !askOnInput);
    if (askOnInput) {
      document.getElementById('ask-preview-label').textContent = o.previewLabel || 'PREVIEW';
      document.getElementById('ask-preview').innerHTML = o.previewHint || '';
      const gen = askGeneration;
      setTimeout(() => {
        if (gen === askGeneration && askOnInput) askOnInput(input.value);
      }, 0);
    } else {
      document.getElementById('ask-preview').innerHTML = '';
    }
    askModal.classList.remove('hidden');
    askModal.classList.add('flex');
    // (2026.12.15-3) THE FIELD IS AN EDITOR WHEN IT TAKES CODE. A paste
    // door that names its grammar ('json' for the settings/world/plan
    // replies, 'dsl' for document replies) gets the syntax-coloured
    // surface (95-syntax.js) - keys amber, strings green, keywords
    // violet, the JetBrains palette the operator asked for. Doors that
    // take prose are untouched. Mounted AFTER the modal shows: computed
    // metrics of a display:none box are empty, and the overlay must
    // copy the field's real geometry.
    if (o.multiline && o.lang && typeof dbCodeEditorMount === 'function') {
      dbCodeEditorMount(area, o.lang);
    }
    setTimeout(() => { input.focus(); if (!o.multiline) input.select(); }, 20);
    askField = input;
    return new Promise(res => { askResolve = res; });
  }

  /** Returns a Promise of true/false.
   *  opts.bodyHtml renders rich content (a preview card, a breakdown table)
   *  instead of plain text; opts.gate ('#id-of-a-checkbox') starts the OK
   *  button DISABLED and enables it only when that checkbox is ticked -
   *  the big-batch confirmation the world paste door needs, so a runaway
   *  12,000-block apply never runs on one accidental click. */
  function askConfirm(opts) {
    const o = opts || {};
    renderAskActions(o);
    const _askCardC = document.getElementById('ask-card');
    if (_askCardC) _askCardC.removeAttribute('data-desc');   // confirm bodies are the point
    document.getElementById('ask-icon').textContent = o.icon || (o.danger ? 'delete' : 'help');
    document.getElementById('ask-icon-wrap').className = 'w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border '
      + (o.danger ? 'bg-red-500/15 border-red-400/30 text-red-300' : 'bg-white/10 border-white/20 text-zinc-100');
    document.getElementById('ask-title').textContent = o.title || 'Are you sure?';
    const body = document.getElementById('ask-body');
    if (o.bodyHtml) {
      body.innerHTML = o.bodyHtml || '';
    } else {
      body.textContent = o.body || '';
    }
    document.getElementById('ask-field').classList.add('hidden');
    const _sr = document.getElementById('ask-scope-row');
    _sr.classList.add('hidden'); _sr.classList.remove('flex'); _sr.innerHTML = '';
    askScopeChoices = []; askScopePick = '';
    const ok = document.getElementById('ask-ok');
    ok.textContent = o.confirmLabel || (o.danger ? 'DELETE' : 'OK');
    ok.className = 'px-5 py-2 rounded-full font-mono text-xs font-bold tactile-btn '
      + (o.danger ? 'bg-red-500/90 hover:bg-red-500 text-white'
                  : 'bg-white hover:bg-zinc-100 text-zinc-950 shadow-glow-white');
    if (o.gate) {
      // THE GATE: OK stays locked until the named checkbox is ticked.
      ok.disabled = true;
      ok.style.opacity = '0.45';
      const sync = () => {
        const box = document.querySelector(o.gate);
        ok.disabled = !(box && box.checked);
        ok.style.opacity = (box && box.checked) ? '1' : '0.45';
      };
      setTimeout(() => {
        const box = document.querySelector(o.gate);
        if (box) box.addEventListener('change', sync);
      }, 0);
    }
    askModal.classList.remove('hidden');
    askModal.classList.add('flex');
    setTimeout(() => ok.focus(), 20);
    return new Promise(res => { askResolve = v => res(v !== null); });
  }

  /** An information dialog with HTML body (a manifest, a summary, a legend).
   *  The generic ask dialog is for questions; this one is for answers the
   *  operator asked to see - "WHAT'S IN THE PROMPT?" and friends. */
  function askInfo(opts) {
    const o = opts || {};
    renderAskActions(o);
    document.getElementById('ask-icon').textContent = o.icon || 'info';
    document.getElementById('ask-icon-wrap').className = 'w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border bg-sky-400/15 border-sky-400/30 text-sky-200';
    document.getElementById('ask-title').textContent = o.title || 'About this';
    const body = document.getElementById('ask-body');
    body.innerHTML = o.body || '';
    document.getElementById('ask-field').classList.add('hidden');
    const _sr = document.getElementById('ask-scope-row');
    _sr.classList.add('hidden'); _sr.classList.remove('flex'); _sr.innerHTML = '';
    askScopeChoices = []; askScopePick = '';
    const ok = document.getElementById('ask-ok');
    ok.textContent = o.ok || 'CLOSE';
    ok.className = 'px-5 py-2 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-xs font-bold shadow-glow-white tactile-btn';
    askModal.classList.remove('hidden');
    askModal.classList.add('flex');
    setTimeout(() => ok.focus(), 20);
    return new Promise(res => { askResolve = v => res(v !== null); });
  }

  document.getElementById('ask-cancel').addEventListener('click', () => askClose(null));
  document.getElementById('ask-ok').addEventListener('click', () => {
    const field = document.getElementById('ask-field');
    if (field.classList.contains('hidden')) return askClose(true);
    askClose((askField || document.getElementById('ask-input')).value);
  });
  // Enter inside a multi-line body is a newline, not a submit.
  document.getElementById('ask-area').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); askClose(null); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); askClose(e.target.value); }
  });
  // A live preview is optional and per-dialog; this only forwards the text
  // while one is open, so the generic dialog stays generic.
  ['ask-area', 'ask-input'].forEach(id => {
    document.getElementById(id).addEventListener('input', e => {
      if (askOnInput) askOnInput(e.target.value);
    });
  });
  askModal.addEventListener('click', e => { if (e.target === askModal) askClose(null); });
  document.getElementById('ask-input').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); askClose(e.target.value); }
    if (e.key === 'Escape') { e.preventDefault(); askClose(null); }
  });
  askModal.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); askClose(null); }
  });


