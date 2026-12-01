/* =====================================================================
 * DesignBridge Studio - 60-bulk-bar.js
 * THE BULK BAR - the batch toggle INSIDE the prompt door.
 *
 * "Bulk" used to be a separate place: a batch-create dialog, a batch
 * prompt tab, a batch mapping modal. The operator's mental model is
 * simpler - it is the SAME prompt, aimed at more than one thing. So the
 * bulk control lives INSIDE the prompt's own card, as a row of chips:
 *
 *   ONE          this asset, the classic single prompt
 *   SELECTED     everything ticked in the library - the human picks
 *   AI PICKS     the plan prompt - the AI's JSON decides what it touches
 *   FOLDER       every asset under one folder - a scope from the tree
 *
 * COPY FULL then copies whatever the chip says: the single prompt, the
 * one-grammar-many-briefs batch prompt, or the whole-studio plan prompt.
 * The paste door never changes - intake already accepts multi-asset
 * replies, and the plan runner already walks plans.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * ===================================================================== */

'use strict';

  let bulkMode = 'one';           // 'one' | 'selected' | 'ai' | 'folder'
  let bulkFolder = '';

  const BULK_LABELS = {
    one: 'THIS ASSET', selected: 'SELECTED', ai: 'AI PICKS', folder: 'FOLDER',
  };
  const BULK_TITLES = {
    one: 'The classic single-asset prompt',
    selected: 'One batch prompt for everything ticked in the library — the human picks',
    ai: 'The plan prompt: the AI answers with JSON that names what it touches, and the plan runner walks it',
    folder: 'One batch prompt for every asset under one folder',
  };

  function bulkableAssets() {
    return Object.values(state.projects || {})
      .filter(p => !['texture'].includes(resolvedTrack(p)));
  }

  function selectedBulkIds() {
    return (state.selection || []).filter(id => state.projects[id]);
  }

  (function buildBulkBar() {
    // The bar is injected into the step-2 card, above the copy buttons -
    // the prompt's own surface, not a separate screen.
    const host = document.getElementById('copy-dsl-btn');
    if (!host || !host.parentElement) return;
    const bar = document.createElement('div');
    bar.id = 'bulk-bar';
    bar.className = 'flex items-center gap-1.5 flex-wrap px-2 py-1.5 rounded-xl bg-black/30 border border-white/[0.07]';
    bar.innerHTML = `
      <span class="font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider shrink-0 flex items-center gap-1">
        <span class="material-symbols-outlined text-[12px]">layers</span>BULK
      </span>
      <div class="flex items-center gap-1 flex-wrap" id="bulk-chips"></div>
      <select id="bulk-folder-pick" class="hidden bg-black/60 border border-white/[0.1] rounded-full px-2 py-0.5 font-mono text-[9.5px] text-zinc-200 max-w-[180px]"></select>
      <span class="font-mono text-[9px] text-zinc-500 truncate flex-1 min-w-[80px]" id="bulk-note"></span>`;
    host.parentElement.insertBefore(bar, host);
    bar.querySelector('#bulk-chips').innerHTML = ['one', 'selected', 'ai', 'folder']
      .map(m => `<button class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn" data-bulk-mode="${m}"></button>`)
      .join('');
    bar.querySelectorAll('[data-bulk-mode]').forEach(b =>
      b.addEventListener('click', () => { setBulkMode(b.dataset.bulkMode); }));
    bar.querySelector('#bulk-folder-pick').addEventListener('change', e => {
      bulkFolder = e.target.value;
      paintBulkBar();
    });
    setBulkMode('one');
  })();

  function setBulkMode(mode) {
    bulkMode = mode;
    if (mode === 'folder' && !bulkFolder) {
      const folders = (state.folders || []).map(f => (typeof f === 'string' ? f : f.path) || '')
        .filter(Boolean).sort();
      bulkFolder = folders[0] || '';
    }
    paintBulkBar();
  }

  function paintBulkBar() {
    const bar = document.getElementById('bulk-bar');
    if (!bar) return;
    const sel = selectedBulkIds();
    const folders = (state.folders || []).map(f => (typeof f === 'string' ? f : f.path) || '')
      .filter(Boolean).sort();
    bar.querySelectorAll('[data-bulk-mode]').forEach(b => {
      const m = b.dataset.bulkMode;
      const on = m === bulkMode;
      b.className = `px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
        on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/10 hover:bg-white/[0.12]'}`;
      b.title = BULK_TITLES[m];
      b.textContent = m === 'selected'
        ? (sel.length ? `SELECTED (${sel.length})` : 'SELECTED (none)')
        : BULK_LABELS[m];
      if (m === 'selected' && !sel.length) b.style.opacity = '.5';
      else b.style.opacity = '';
    });
    const pick = bar.querySelector('#bulk-folder-pick');
    pick.classList.toggle('hidden', bulkMode !== 'folder');
    if (bulkMode === 'folder') {
      pick.innerHTML = folders.length
        ? folders.map(f => `<option value="${escapeHtml(f)}" ${f === bulkFolder ? 'selected' : ''}>${escapeHtml(f)}/</option>`).join('')
        : '<option value="">no folders yet</option>';
    }
    const note = bar.querySelector('#bulk-note');
    const counts = {
      one: 'the open asset — the classic loop',
      selected: sel.length
        ? `${sel.length} asset(s): ${sel.slice(0, 3).map(id => state.projects[id].name).join(', ')}${sel.length > 3 ? '…' : ''}`
        : 'tick assets in the library first (ctrl-click)',
      ai: 'the AI names what it changes, in JSON',
      folder: bulkFolder
        ? `${bulkableAssets().filter(p => (p.folder || '') === bulkFolder
            || (p.folder || '').startsWith(bulkFolder + '/')).length} asset(s) under ${bulkFolder}/`
        : 'no folders yet',
    };
    note.textContent = counts[bulkMode] || '';
  }

  /* The bar repaints with the library: selections and folders change under
   * it, and a stale count is worse than none. */
  const _origPaintBulkRenderAll = typeof renderAll === 'function' ? renderAll : null;
  if (_origPaintBulkRenderAll) {
    renderAll = function () {
      const r = _origPaintBulkRenderAll();
      paintBulkBar();
      return r;
    };
  }

  /* ------------------------------------------------------------------ *
   * The prompt for the active mode. COPY FULL and RUN AI both route
   * through here, so the chip you picked is the prompt you get.
   * ------------------------------------------------------------------ */
  async function promptForBulkMode() {
    if (bulkMode === 'one') return null;          // the caller's own path
    if (bulkMode === 'ai') {
      const w = activeWorkspace();
      const r = await apiCall('/api/runbook/prompt', {
        method: 'POST', body: JSON.stringify({ workspaceId: (w || {}).id || '' }),
      });
      return r.prompt;
    }
    // SELECTED and FOLDER both build the one-grammar batch prompt.
    let ids = [];
    if (bulkMode === 'selected') ids = selectedBulkIds();
    if (bulkMode === 'folder') {
      ids = bulkableAssets()
        .filter(p => (p.folder || '') === bulkFolder
          || (p.folder || '').startsWith(bulkFolder + '/'))
        .map(p => p.id);
    }
    ids = ids.filter(id => state.projects[id]);
    if (!ids.length) throw new Error('Nothing in that scope — tick assets or pick a folder.');
    const p = getActiveProject();
    const r = await apiCall('/api/prompt/batch', {
      method: 'POST',
      body: JSON.stringify({
        items: ids.map(id => {
          const q = state.projects[id];
          return { name: q.name, kind: resolvedTrack(q),
                   instruction: q.brief || q.lastInstruction || '' };
        }),
        style: activeStyle(),
        styleLock: (state.lockResolved && state.lockResolved.text)
                   || state.settings.styleLock || '',
        styleLockOn: true,
        folder: bulkMode === 'folder' ? bulkFolder : (p && p.folder) || '',
      }),
    });
    return r.prompt;
  }

  /* Wrap COPY FULL: in a bulk mode it copies the bulk prompt. */
  (function wrapCopyFull() {
    const btn = document.getElementById('copy-dsl-btn');
    if (!btn) return;
    const clone = btn.cloneNode(true);
    btn.parentElement.replaceChild(clone, btn);
    clone.addEventListener('click', async () => {
      if (bulkMode === 'one') {
        // The original single-asset path, kept byte for byte: the cached
        // prompt text if it is current, else a rebuild.
        try {
          const text = state.promptText || await buildEngineeredPrompt();
          if (!text) return;
          await navigator.clipboard.writeText(text);
          toast('PROMPT COPIED', `${text.length.toLocaleString()} chars — paste into your AI, then drop the reply in Step 3`, 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
        return;
      }
      try {
        const txt = await withBusy(`BUILDING THE ${bulkMode === 'ai' ? 'PLAN' : 'BATCH'} PROMPT…`,
          () => promptForBulkMode());
        await navigator.clipboard.writeText(txt);
        toast(bulkMode === 'ai' ? 'PLAN PROMPT COPIED' : 'BATCH PROMPT COPIED',
          bulkMode === 'ai'
            ? 'The AI answers with a plan; paste it into RUN A PLAN.'
            : 'One prompt, many assets — the reply names each one. Paste it into the intake door.',
          'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
  })();
