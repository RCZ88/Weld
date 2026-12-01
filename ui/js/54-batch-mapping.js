/* =====================================================================
 * DesignBridge Studio - 54-batch-mapping.js
 * BATCH TEXTURE MAPPING — every asset with its OWN mapping, built in
 * the UI instead of asked for one at a time.
 *
 * The paste door (PASTE THE MAPPING) already accepts a reply where
 * asset A gets one bind and asset B gets another. This builder is the
 * other half: pick the assets, and for EACH ONE say which mapping it
 * gets — a config that already exists (the folder's default, the
 * project's default, the studio default) or a hand-picked texture per
 * colour slot. The result is the same v2 JSON, previewed against the
 * real assets before anything is written, then applied through the
 * same door.
 *
 * SINGLE ⇄ BATCH: one asset or many, same editor, same format — the
 * single version is the batch of one and the JSON says which it is.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  let bmOpen = false;
  let bmMode = 'batch';                 // 'single' | 'batch'
  let bmAssets = [];                    // [{id,name,kind,slots,config,custom}]
  let bmScopeConfigs = [];              // [{scope,label,bind}]
  let bmTextures = [];                  // [{name,target,...}]
  let bmSlotsCache = {};                // id -> /api/slots result

  /* ------------------------------------------------------------------
   * DOM
   * ------------------------------------------------------------------ */
  function bmDom() {
    let root = document.getElementById('batch-map-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'batch-map-modal';
    root.className = 'hidden';
    root.innerHTML = `
      <div id="batch-map-card" role="dialog" aria-label="Batch texture mapping">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 text-zinc-100 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[15px]">texture</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-xs font-semibold text-white tracking-wide uppercase" id="bm-title">BATCH TEXTURE MAPPING</div>
            <div class="font-mono text-[9.5px] text-zinc-400">each asset gets its own mapping · previewed before anything is written</div>
          </div>
          <button id="bm-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
            <span class="material-symbols-outlined text-[14px]">close</span>
          </button>
        </div>
        <div class="flex items-center gap-2 px-5 py-2.5 border-b border-white/[0.08] shrink-0 flex-wrap">
          <div class="flex items-center rounded-full recessed-well border border-white/10 overflow-hidden tactile-btn shrink-0" id="bm-mode-toggle">
            <button class="px-3 py-1 font-mono text-[10px] font-bold tactile-btn" id="bm-mode-single">SINGLE ASSET</button>
            <button class="px-3 py-1 font-mono text-[10px] font-bold tactile-btn" id="bm-mode-batch">BATCH</button>
          </div>
          <div class="flex-1 min-w-0"></div>
          <select id="bm-single-pick" class="hidden bg-black/60 border border-white/[0.1] rounded-full px-2.5 py-1 font-mono text-[10px] text-zinc-200 max-w-[220px]"></select>
          <button id="bm-copy-prompt" class="px-3 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn shrink-0" title="Copy the prompt that asks an AI for these mappings">COPY THE ASK</button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto px-5 py-3 flex flex-col gap-2" id="bm-body"></div>
        <div class="px-5 py-3 border-t border-white/[0.08] shrink-0 flex flex-col gap-2">
          <div class="flex gap-1.5 items-center flex-wrap">
            <button id="bm-build" class="px-4 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold tactile-btn" title="Assemble the v2 JSON from the rows above">BUILD JSON</button>
            <button id="bm-apply" class="px-4 py-1.5 rounded-full bg-emerald-400/90 hover:bg-emerald-300 text-black font-mono text-[10.5px] font-bold tactile-btn" title="Preview against the real assets, then write">PREVIEW &amp; APPLY</button>
            <span class="font-mono text-[9.5px] text-zinc-500" id="bm-count"></span>
          </div>
          <textarea id="bm-json" rows="5" spellcheck="false"
            class="ds-input w-full !p-2 font-mono !text-[10px] bg-black/40 border border-white/[0.1] rounded-xl !text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25 resize-none"
            placeholder='The assembled JSON lands here — {"format":"strata.slotmap.v2","assets":[…]} — and can be edited by hand before applying.'></textarea>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closeBatchMapping(); });
    root.querySelector('#bm-close').addEventListener('click', closeBatchMapping);
    root.querySelector('#bm-mode-single').addEventListener('click', () => setBmMode('single'));
    root.querySelector('#bm-mode-batch').addEventListener('click', () => setBmMode('batch'));
    root.querySelector('#bm-copy-prompt').addEventListener('click', async () => {
      try {
        const txt = await withBusy('BUILDING THE PROMPT…', () => slotmapPromptFor());
        if (!txt) return;
        await navigator.clipboard.writeText(txt);
        toast('PROMPT COPIED', 'Ask the AI, then paste its reply back here or in the mapping door.', 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    root.querySelector('#bm-build').addEventListener('click', () => bmBuildJson());
    root.querySelector('#bm-apply').addEventListener('click', () => bmApply());
    return root;
  }

  /* ------------------------------------------------------------------
   * DATA
   * ------------------------------------------------------------------ */
  function bmScopeConfigChoices() {
    const out = [];
    for (const c of bmScopeConfigs) out.push(c);
    return out;
  }

  function bmScopeLabel(scope) {
    if (!scope) return 'STUDIO DEFAULT';
    if (scope.startsWith('dir:')) return `FOLDER ${scope.slice(4)}/`;
    if (scope.startsWith('prj:')) {
      const w = (state.workspaces || []).find(x => `prj:${x.id}` === scope);
      return `PROJECT ${w ? w.name : scope.slice(4)}`;
    }
    return scope;
  }

  async function bmLoad() {
    // The assets that can carry a mapping: models and props. Textures
    // are the things being bound; structures bind in their own source.
    bmAssets = Object.values(state.projects || {})
      .filter(p => ['model', 'prop'].includes(resolvedTrack(p)))
      .map(p => ({ id: p.id, name: p.name, kind: resolvedTrack(p),
                   config: 'keep', custom: null, include: false }))
      .sort((a, b) => a.name.localeCompare(b.name));
    // Existing mapping configs: every scope that carries slot_bindings.
    try {
      const r = await apiCall('/api/scopes', {
        method: 'POST', body: JSON.stringify({ projectId: '' }),
      });
      bmScopeConfigs = (r.settings || [])
        .filter(s => s.key === 'slot_bindings' && s.value && Object.keys(s.value).length)
        .map(s => ({ scope: s.scope, label: bmScopeLabel(s.scope), bind: s.value }));
    } catch { bmScopeConfigs = []; }
    // Textures to offer, and each asset's current state, lazily.
    if (!state.textures || !state.textures.length) { try { await loadTextureList(); } catch {} }
    bmTextures = state.textures || [];
  }

  async function bmSlotsFor(id) {
    if (bmSlotsCache[id]) return bmSlotsCache[id];
    try {
      const r = await apiCall('/api/slots', {
        method: 'POST', body: JSON.stringify({ projectId: id }),
      });
      bmSlotsCache[id] = r;
    } catch { bmSlotsCache[id] = { ok: false, slots: [], bindings: {} }; }
    return bmSlotsCache[id];
  }

  /* ------------------------------------------------------------------
   * RENDER
   * ------------------------------------------------------------------ */
  function setBmMode(mode) {
    bmMode = mode;
    const s = document.getElementById('bm-mode-single');
    const b = document.getElementById('bm-mode-batch');
    const pick = document.getElementById('bm-single-pick');
    const title = document.getElementById('bm-title');
    if (s && b) {
      s.classList.toggle('bg-white', mode === 'single');
      s.classList.toggle('text-zinc-950', mode === 'single');
      s.classList.toggle('text-zinc-400', mode !== 'single');
      b.classList.toggle('bg-white', mode === 'batch');
      b.classList.toggle('text-zinc-950', mode === 'batch');
      b.classList.toggle('text-zinc-400', mode !== 'batch');
    }
    if (pick) pick.classList.toggle('hidden', mode !== 'batch');
    if (title) title.textContent = mode === 'single'
      ? 'TEXTURE MAPPING — ONE ASSET' : 'BATCH TEXTURE MAPPING';
    bmRender();
  }

  function bmRender() {
    const host = document.getElementById('bm-body');
    if (!host) return;
    const pick = document.getElementById('bm-single-pick');

    if (bmMode === 'single') {
      // One asset: the same editor the batch rows use, alone. The pick
      // lives in the body, so the toolbar stays clean.
      if (pick) pick.classList.add('hidden');
      const prev = document.getElementById('bm-single-select');
      const sel = (prev && prev.value) || (bmAssets[0] && bmAssets[0].id);
      const a = bmAssets.find(x => x.id === sel);
      host.innerHTML = a
        ? `<div class="font-mono text-[10px] text-zinc-500 mb-1">WHICH ASSET</div>`
          + `<select id="bm-single-select" class="bg-black/60 border border-white/[0.1] rounded-xl px-2.5 py-1.5 font-mono text-[10.5px] text-zinc-200 w-full mb-2">${
              bmAssets.map(x => `<option value="${escapeHtml(x.id)}" ${x.id === sel ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('')
            }</select>`
          + `<div class="flex flex-col gap-1.5" data-bm-row="${escapeHtml(a.id)}"></div>`
        : '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">No models or props in this workspace yet.</div>';
      const selEl = document.getElementById('bm-single-select');
      if (selEl) selEl.onchange = () => bmRender();
      if (a) bmRenderRow(a);
      bmUpdateCount();
      return;
    }

    // BATCH: one row per asset, each with its own mapping choice.
    host.innerHTML = `
      <div class="font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider">
        ${bmAssets.length} model(s) / prop(s) · pick a mapping per asset — they do not have to agree
      </div>
      <div class="flex flex-col gap-1.5">
        ${bmAssets.map(a => `
          <div class="p-2.5 rounded-xl glass-card-item flex flex-col gap-1.5 min-w-0" data-bm-card="${escapeHtml(a.id)}">
            <div class="flex items-center gap-2 min-w-0">
              <input type="checkbox" class="accent-emerald-400 shrink-0" data-bm-include="${escapeHtml(a.id)}" ${a.include ? 'checked' : ''}/>
              <span class="material-symbols-outlined text-[13px] text-zinc-400 shrink-0">${a.kind === 'prop' ? 'chair' : 'view_in_ar'}</span>
              <span class="font-mono text-[10.5px] font-semibold text-zinc-100 truncate flex-1">${escapeHtml(a.name)}</span>
              <select class="bg-black/60 border border-white/[0.1] rounded-full px-2 py-0.5 font-mono text-[9.5px] text-zinc-200 shrink-0 max-w-[240px]" data-bm-config="${escapeHtml(a.id)}">
                <option value="keep">no change</option>
                ${bmScopeConfigChoices().map(c =>
                  `<option value="${escapeHtml(c.scope)}" ${a.config === c.scope ? 'selected' : ''}>use ${escapeHtml(c.label)}</option>`).join('')}
                <option value="custom" ${a.config === 'custom' ? 'selected' : ''}>pick per colour…</option>
                <option value="clear" ${a.config === 'clear' ? 'selected' : ''}>back to flat colour</option>
              </select>
            </div>
            <div class="hidden pl-6 flex-col gap-1.5" data-bm-editor="${escapeHtml(a.id)}"></div>
          </div>`).join('') || '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">No models or props in this workspace yet.</div>'}
      </div>`;
    host.querySelectorAll('[data-bm-include]').forEach(el =>
      el.addEventListener('change', () => {
        const a = bmAssets.find(x => x.id === el.dataset.bmInclude);
        if (a) a.include = el.checked;
        bmUpdateCount();
      }));
    host.querySelectorAll('[data-bm-config]').forEach(el =>
      el.addEventListener('change', async () => {
        const a = bmAssets.find(x => x.id === el.dataset.bmConfig);
        if (!a) return;
        a.config = el.value;
        if (a.config === 'custom' || a.config === 'clear') {
          a.include = true;
          const cb = host.querySelector(`[data-bm-include="${a.id}"]`);
          if (cb) cb.checked = true;
        }
        if (a.config === 'custom') await bmRenderRow(a);
        else {
          const ed = host.querySelector(`[data-bm-editor="${a.id}"]`);
          if (ed) { ed.classList.add('hidden'); ed.classList.remove('flex'); ed.innerHTML = ''; }
        }
        bmUpdateCount();
      }));
    bmUpdateCount();
  }

  /* One asset's per-colour editor — the CUSTOM mapping. */
  async function bmRenderRow(a) {
    const host = document.querySelector(`[data-bm-editor="${a.id}"]`)
      || document.querySelector(`[data-bm-row="${a.id}"]`);
    if (!host) return;
    host.classList.remove('hidden');
    host.classList.add('flex');
    host.innerHTML = '<div class="font-mono text-[9.5px] text-zinc-500">reading the colour slots…</div>';
    const r = await bmSlotsFor(a.id);
    const slots = (r && r.slots) || [];
    if (!slots.length) {
      host.innerHTML = `<div class="font-mono text-[9.5px] text-amber-300">No colour slots on this revision${r && r.error ? ' — ' + escapeHtml(r.error) : ''}.</div>`;
      return;
    }
    const cur = (r.bindings || {});
    a.custom = { ...a.custom, ...{} };
    const opts = (sel) => '<option value="">— flat colour —</option>'
      + bmTextures.map(t => `<option value="${escapeHtml(t.name)}" ${sel === t.name ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('');
    host.innerHTML = slots.map(sl => `
      <div class="flex items-center gap-2 min-w-0">
        <span class="inline-block w-3 h-3 rounded-sm border border-white/25 shrink-0" style="background:${escapeHtml(sl.hex)}"></span>
        <span class="font-mono text-[10px] text-zinc-300 w-[62px] shrink-0">${escapeHtml(sl.hex)}</span>
        <span class="font-mono text-[9.5px] text-zinc-500 truncate w-20 shrink-0">${escapeHtml(sl.name || '')}</span>
        <span class="font-mono text-[8.5px] text-zinc-600 shrink-0">×${sl.count}</span>
        <select class="flex-1 min-w-0 bg-black/60 border border-white/[0.1] rounded-full px-2 py-0.5 font-mono text-[9.5px] text-zinc-200" data-bm-slot="${escapeHtml(sl.hex)}">
          ${opts(a.custom ? a.custom[sl.hex] : (cur[sl.hex] || ''))}
        </select>
      </div>`).join('');
    host.querySelectorAll('[data-bm-slot]').forEach(sel =>
      sel.addEventListener('change', () => {
        a.custom = a.custom || {};
        const v = sel.value;
        if (v) a.custom[sel.dataset.bmSlot] = v;
        else delete a.custom[sel.dataset.bmSlot];
      }));
  }

  function bmUpdateCount() {
    const el = document.getElementById('bm-count');
    if (!el) return;
    const n = bmMode === 'single' ? 1
      : bmAssets.filter(a => a.include && a.config !== 'keep').length;
    el.textContent = n ? `${n} asset(s) in the mapping` : 'nothing chosen yet';
  }

  /* ------------------------------------------------------------------
   * BUILD + APPLY — the same v2 JSON and the same door the paste path
   * uses, so everything is validated and previewed identically.
   * ------------------------------------------------------------------ */
  async function bmBuildJson() {
    const rows = [];
    const chosen = bmMode === 'single'
      ? bmAssets.filter(a => a.id === (document.getElementById('bm-single-select') || {}).value)
      : bmAssets.filter(a => a.include && a.config !== 'keep');
    for (const a of chosen) {
      if (a.config === 'custom' && a.custom && Object.keys(a.custom).length) {
        rows.push({ asset: a.name, bind: { ...a.custom } });
      } else if (a.config === 'clear') {
        const r = await bmSlotsFor(a.id);
        const bind = {};
        for (const sl of (r.slots || [])) bind[sl.hex] = null;
        if (Object.keys(bind).length) rows.push({ asset: a.name, bind });
      } else if (a.config && a.config !== 'keep' && a.config !== 'custom') {
        // A named config: bind ONLY the colours this asset actually has,
        // so a folder default lands as "this grey means rust HERE".
        const cfg = bmScopeConfigs.find(c => c.scope === a.config);
        if (cfg) {
          const r = await bmSlotsFor(a.id);
          const mine = new Set((r.slots || []).map(sl => String(sl.hex).toUpperCase()));
          const bind = {};
          for (const [hx, tex] of Object.entries(cfg.bind)) {
            const norm = String(hx).toUpperCase();
            if (mine.has(norm)) bind[norm.startsWith('#') ? norm : '#' + norm] = tex;
          }
          if (Object.keys(bind).length) rows.push({ asset: a.name, bind });
        }
      }
    }
    const txt = JSON.stringify(
      { format: 'strata.slotmap.v2', assets: rows }, null, 2);
    const box = document.getElementById('bm-json');
    if (box) box.value = txt;
    if (!rows.length) toast('NOTHING CHOSEN',
      'Tick some assets and pick a mapping for each — or pick per colour.', 'warn');
    return txt;
  }

  async function bmApply() {
    let text = (document.getElementById('bm-json') || {}).value || '';
    if (!String(text).trim()) text = await bmBuildJson();
    if (!String(text).trim()) return;
    try {
      const r = await withBusy('APPLYING THE MAPPING…', () => apiCall('/api/slotmap/apply', {
        method: 'POST', body: JSON.stringify({ batch: true, text }),
      }));
      if (!r.ok) { toast('MAPPING REFUSED', r.error || 'See the preview in the mapping door.', 'err'); return; }
      await loadTextureList();
      renderSlots(); renderTexLib();
      await rebuildStage();
      const hit = (r.assets || []).filter(a =>
        Object.keys(a.bound || {}).length || (a.cleared || []).length);
      toast('MAPPING APPLIED',
        `${r.textured || 0} colour(s) textured across ${hit.length} asset(s)`
        + ((r.skipped || 0) ? ` · ${r.skipped} skipped` : '')
        + ((r.warnings || 0) ? ` · ${r.warnings} warning(s)` : ''), 'ok');
      closeBatchMapping();
      if ((r.notes || []).length) texlibWarn(r.notes.join('  ·  '), 'amber');
    } catch (err) { toast('MAPPING FAILED', err.message, 'err'); }
  }

  /* ------------------------------------------------------------------
   * OPEN / CLOSE
   * ------------------------------------------------------------------ */
  async function openBatchMapping() {
    bmDom();
    bmOpen = true;
    const root = document.getElementById('batch-map-modal');
    root.classList.remove('hidden');
    const body = document.getElementById('bm-body');
    body.innerHTML = '<div class="font-mono text-[10.5px] text-zinc-500 py-8 text-center">reading the workspace…</div>';
    await bmLoad();
    bmSlotsCache = {};
    setBmMode('batch');
  }

  function closeBatchMapping() {
    const root = document.getElementById('batch-map-modal');
    if (root) root.classList.add('hidden');
    bmOpen = false;
  }

  (function wireBatchMappingKeys() {
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && document.getElementById('batch-map-modal')
          && !document.getElementById('batch-map-modal').classList.contains('hidden')) {
        closeBatchMapping();
      }
    });
  })();
