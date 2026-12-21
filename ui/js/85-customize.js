/* =====================================================================
 * DesignBridge Studio - 85-customize.js
 * BATCH CUSTOMIZE - one AI-authored JSON for every configuration
 * surface, on a folder OR on the individually selected models.
 *
 * "the prompt for the ai to generate the json... not only is able to
 *  be applied to the folder and shit, and not exclusive to the animation
 *  but also like the art style color pallets and much more, but also to
 *  the model that they selected. so full customization batch on those."
 *
 * The flow is the same contract every batch door honours: COPY THE ASK
 * (a prompt built from the REAL library - assets, slots, textures,
 * folders, current settings), paste the AI's ONE JSON object back,
 * PREVIEW (every change, every refusal, per target - nothing is written
 * yet), then APPLY through the same doors the individual settings use.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  let bcTarget = { mode: 'selection', folder: '', assets: [] };

  function bcDom() {
    let root = document.getElementById('batch-customize-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'batch-customize-modal';
    root.className = 'hidden';
    root.innerHTML = `
      <div id="batch-customize-card" role="dialog" aria-label="Batch customize">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-7 h-7 rounded-lg bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[15px]">tune</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-xs font-semibold text-white tracking-wide uppercase">BATCH CUSTOMIZE</div>
            <div class="font-mono text-[9.5px] text-zinc-400">one JSON · animation requirements · art style &amp; palettes · texture bindings · blockshape · sizes · export formats · track · folder · rename</div>
          </div>
          <button id="bc-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
            <span class="material-symbols-outlined text-[14px]">close</span>
          </button>
        </div>
        <div class="flex items-center gap-2 px-5 py-2.5 border-b border-white/[0.08] shrink-0 flex-wrap">
          <div class="flex items-center rounded-full recessed-well border border-white/10 overflow-hidden tactile-btn shrink-0" id="bc-mode-toggle">
            <button class="px-3 py-1 font-mono text-[10px] font-bold tactile-btn" id="bc-mode-selection">SELECTED MODELS</button>
            <button class="px-3 py-1 font-mono text-[10px] font-bold tactile-btn" id="bc-mode-folder">FOLDER</button>
            <button class="px-3 py-1 font-mono text-[10px] font-bold tactile-btn" id="bc-mode-global">STUDIO</button>
          </div>
          <select id="bc-folder-pick" class="hidden bg-black/60 border border-white/[0.1] rounded-full px-2.5 py-1 font-mono text-[10px] text-zinc-200 max-w-[220px]"></select>
          <span class="font-mono text-[9.5px] text-zinc-500" id="bc-target-note"></span>
          <div class="flex-1 min-w-0"></div>
          <button id="bc-copy-prompt" class="px-3 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn shrink-0" title="Copy the prompt that asks an AI for this JSON - it carries the real assets, slots, textures and current settings">COPY THE ASK</button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto px-5 py-3 flex flex-col gap-2" id="bc-body"></div>
        <div class="px-5 py-3 border-t border-white/[0.08] shrink-0 flex flex-col gap-2">
          <div class="flex gap-1.5 items-center flex-wrap">
            <button id="bc-preview" class="px-4 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold tactile-btn" title="Validate against the real library and show every change - nothing is written yet">PREVIEW</button>
            <button id="bc-apply" class="px-4 py-1.5 rounded-full bg-emerald-400/90 hover:bg-emerald-300 text-black font-mono text-[10.5px] font-bold tactile-btn tactile-btn" title="Apply what the preview approved">APPLY</button>
            <span class="font-mono text-[9.5px] text-zinc-500" id="bc-count"></span>
          </div>
          <textarea id="bc-json" rows="5" spellcheck="false" data-db-lang="json"
            class="ds-input w-full !p-2 font-mono !text-[10px] bg-black/40 border border-white/[0.1] rounded-xl !text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25 resize-none"
            placeholder='Paste the AI’s answer here — {"format":"strata.customize.v1","target":{…},"customize":{…}} — one object, every section optional.'></textarea>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closeBatchCustomize(); });
    root.querySelector('#bc-close').addEventListener('click', closeBatchCustomize);
    root.querySelector('#bc-mode-selection').addEventListener('click', () => bcSetMode('selection'));
    root.querySelector('#bc-mode-folder').addEventListener('click', () => bcSetMode('folder'));
    root.querySelector('#bc-mode-global').addEventListener('click', () => bcSetMode('global'));
    root.querySelector('#bc-folder-pick').addEventListener('change', e => {
      bcTarget.folder = e.target.value;
      bcRenderTargetNote();
    });
    root.querySelector('#bc-copy-prompt').addEventListener('click', bcCopyPrompt);
    root.querySelector('#bc-preview').addEventListener('click', () => bcDo(false));
    root.querySelector('#bc-apply').addEventListener('click', () => bcDo(true));
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      const r = document.getElementById('batch-customize-modal');
      if (r && !r.classList.contains('hidden')) closeBatchCustomize();
    }, true);
    return root;
  }

  function closeBatchCustomize() {
    const r = document.getElementById('batch-customize-modal');
    if (r) r.classList.add('hidden');
  }

  function bcSetMode(mode) {
    bcTarget.mode = mode;
    const root = bcDom();
    ['selection', 'folder', 'global'].forEach(m => {
      const b = root.querySelector('#bc-mode-' + m);
      if (b) b.className = 'px-3 py-1 font-mono text-[10px] font-bold tactile-btn '
        + (m === mode ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-zinc-100');
    });
    root.querySelector('#bc-folder-pick').classList.toggle('hidden', mode !== 'folder');
    bcRenderTargetNote();
  }

  function bcRenderTargetNote() {
    const el = document.getElementById('bc-target-note');
    if (!el) return;
    if (bcTarget.mode === 'selection') {
      const names = bcTarget.assets.map(id => (state.projects[id] || {}).name || id);
      el.textContent = names.length
        ? `${names.length} selected: ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}`
        : 'nothing selected - tick assets first';
    } else if (bcTarget.mode === 'folder') {
      el.textContent = bcTarget.folder ? `${bcTarget.folder}/ + everything under it` : 'pick a folder';
    } else {
      el.textContent = 'the whole studio (the global scope)';
    }
  }

  function bcFillFolders() {
    const sel = document.getElementById('bc-folder-pick');
    if (!sel) return;
    const folders = (state.folders || []).slice().sort();
    const cur = bcTarget.folder || folders[0] || '';
    sel.innerHTML = folders.map(f =>
      `<option value="${escapeHtml(f)}" ${f === cur ? 'selected' : ''}>${escapeHtml(f)}/</option>`).join('');
    bcTarget.folder = cur;
  }

  /** Open the door. assets: the selection's ids (optional); folder: a
   *  folder to pre-target (optional). */
  function openBatchCustomize(assets, folder) {
    if (Array.isArray(assets) && assets.length) {
      bcTarget = { mode: 'selection', folder: '', assets: assets.slice() };
    } else if (folder) {
      bcTarget = { mode: 'folder', folder, assets: [] };
    } else if (!bcTarget.assets || !bcTarget.assets.length) {
      bcTarget = { mode: bcTarget.mode === 'global' ? 'global' : 'folder',
                   folder: bcTarget.folder, assets: [] };
    }
    const root = bcDom();
    root.classList.remove('hidden');
    bcFillFolders();
    bcSetMode(bcTarget.mode);
    bcBody(null);
  }

  function bcBody(preview) {
    const body = document.getElementById('bc-body');
    if (!body) return;
    if (!preview) {
      body.innerHTML = `
        <div class="font-mono text-[10px] text-zinc-400 leading-relaxed">
          ONE JSON, EVERY SURFACE. The AI answers with a single
          <span class="text-zinc-200">strata.customize.v1</span> object; the studio validates it against the real
          library and shows you every change before anything is written. Sections:
          <span class="text-amber-200">animation</span> (required clips + descriptions - a folder lock, or each
          selected model's own requirement),
          <span class="text-amber-200">style</span> (art-direction lock, palette, shape budget - folder scope),
          <span class="text-amber-200">textures</span> (colour → texture bindings),
          <span class="text-amber-200">blockshape</span>, <span class="text-amber-200">target_size</span>,
          <span class="text-amber-200">export_formats</span> (which file each kind becomes),
          <span class="text-amber-200">track</span> / <span class="text-amber-200">folder</span> / <span class="text-amber-200">rename</span> (the selected models).
          Copy the ask, paste the answer, preview, apply.
        </div>`;
      return;
    }
    const changes = preview.changes || [];
    const refusals = preview.refusals || [];
    body.innerHTML = `
      ${preview.why ? `<div class="font-mono text-[10px] text-emerald-300/90 px-1">${escapeHtml(preview.why)}</div>` : ''}
      <div class="font-mono text-[10px] font-bold text-white px-1">WHAT WILL CHANGE (${changes.length})</div>
      <div class="flex flex-col gap-1">
        ${changes.map(c => `
          <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-black/40 border border-white/[0.07]">
            <span class="material-symbols-outlined text-[13px] text-amber-300/90 shrink-0">check_circle</span>
            <span class="font-mono text-[9px] text-amber-300/80 uppercase w-[74px] shrink-0 truncate" title="${escapeHtml(c.section)}">${escapeHtml(c.section)}</span>
            <span class="font-mono text-[10px] text-zinc-200 flex-1 leading-snug">${escapeHtml(c.what)}</span>
            <span class="font-mono text-[9px] text-zinc-500 shrink-0 max-w-[150px] truncate" title="${escapeHtml(c.on)}">${escapeHtml(c.on)}</span>
          </div>`).join('')}
      </div>
      ${refusals.length ? `
        <div class="font-mono text-[10px] font-bold text-amber-300 px-1 mt-1">REFUSED (${refusals.length}) - not applied</div>
        <div class="flex flex-col gap-1">
          ${refusals.map(r => `
            <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-red-500/[0.07] border border-red-400/25">
              <span class="material-symbols-outlined text-[13px] text-red-300/90 shrink-0">block</span>
              <span class="font-mono text-[9px] text-red-300/80 uppercase w-[74px] shrink-0 truncate">${escapeHtml(r.section)}</span>
              <span class="font-mono text-[10px] text-zinc-300 flex-1 leading-snug">${escapeHtml(r.why)}</span>
            </div>`).join('')}
        </div>` : ''}
      <div class="font-mono text-[9px] text-zinc-500 leading-snug">
        Refused sections are skipped, never silently dropped; every applied value goes through the same
        doors the individual settings use, and the per-model animation requirement is enforced on every
        generation prompt from now on.</div>`;
  }

  function bcPayload() {
    const txt = (document.getElementById('bc-json') || {}).value || '';
    let i = txt.indexOf('{'), j = txt.lastIndexOf('}');
    if (i < 0 || j <= i) throw new Error('No JSON object in that text - it should start with {');
    let obj;
    try { obj = JSON.parse(txt.slice(i, j + 1)); }
    catch (err) { throw new Error('That is not valid JSON: ' + err.message); }
    return obj;
  }

  async function bcCopyPrompt() {
    try {
      if (!requireServer()) return;
      const payload = {};
      if (bcTarget.mode === 'selection') {
        if (!bcTarget.assets.length) { toast('NOTHING SELECTED', 'Tick assets first, or target a folder.', 'warn'); return; }
        payload.assets = bcTarget.assets.map(id => (state.projects[id] || {}).name || id);
      } else if (bcTarget.mode === 'folder') {
        payload.folder = bcTarget.folder;
      }
      const task = (document.getElementById('bc-task') || {}).value || '';
      if (task) payload.task = task;
      const r = await withBusy('BUILDING THE PROMPT…', () =>
        apiCall('/api/customize/prompt', { method: 'POST', body: JSON.stringify(payload) }));
      await copyTextRobust(r.prompt);
      toast('PROMPT COPIED',
        'Ask the AI, then paste its one JSON object back here and press PREVIEW.', 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  async function bcDo(apply) {
    let obj;
    try { obj = bcPayload(); } catch (err) { toast('BAD JSON', err.message, 'err'); return; }
    if (!requireServer()) return;
    // the modal's chosen target overrides the JSON's, so what you SEE is
    // what you get even if the AI aimed elsewhere
    if (bcTarget.mode === 'selection' && bcTarget.assets.length) {
      obj.target = { assets: bcTarget.assets.map(id => (state.projects[id] || {}).name || id) };
    } else if (bcTarget.mode === 'folder') {
      obj.target = { folder: bcTarget.folder };
    } else if (bcTarget.mode === 'global') {
      obj.target = { folder: "" };
    }
    try {
      if (!apply) {
        const pre = await withBusy('PREVIEWING…', () =>
          apiCall('/api/customize/preview', { method: 'POST', body: JSON.stringify(obj) }));
        bcBody(pre);
        document.getElementById('bc-count').textContent =
          `${(pre.changes || []).length} change(s)` + ((pre.refusals || []).length ? ` · ${pre.refusals.length} refused` : '');
        toast('PREVIEW READY',
          `${(pre.changes || []).length} change(s)` + ((pre.refusals || []).length ? `, ${pre.refusals.length} refused` : '') + '. Apply when happy.', 'ok');
      } else {
        const out = await withBusy('APPLYING…', () =>
          apiCall('/api/customize/apply', { method: 'POST', body: JSON.stringify(obj) }));
        closeBatchCustomize();
        if (window.__meshCacheInvalidate) window.__meshCacheInvalidate(); // (2026.12.21-1) bindings/scopes may have moved
        // the apply returns its own summary, not a boot payload - fetch
        // the world and route it through the same door every mutation
        // uses, so the whole UI re-reads the new settings
        const boot = await apiCall('/api/bootstrap', { method: 'GET' });
        await afterMutation(boot, 'CUSTOMIZED',
          `${(out.applied || []).length} written · ${(out.refusals || []).length} refused`);
      }
    } catch (err) {
      toast(apply ? 'APPLY FAILED' : 'PREVIEW FAILED', err.message, 'err');
    }
  }
