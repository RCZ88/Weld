/* =====================================================================
 * DesignBridge Studio - 44-slotmap-doors.js
 * PROJECT PALETTE + the slotmap paste doors.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * PROJECT PALETTE
   * Blocks, block shapes and textures were each only visible from inside
   * whichever asset happened to be open, so there was no way to see what
   * a project is built out of. One sheet, off the project chip.
   * =================================================================== */
  /** Paste zones back onto a building that has none.
   * `prefill` (optional) arrives from the prompt palette: the reply was
   * pasted there first, recognised as zones, and is handed over ready. */
  async function openZones(prefill) {
    const p = getActiveProject();
    if (!p || resolvedTrack(p) !== 'structure') {
      toast('STRUCTURES ONLY', 'Zones name the parts of a building.', 'warn');
      return;
    }
    const text = await askText({
      title: 'PASTE THE ZONES', label: 'zone lines',
      help: 'Each line starts with zone "name" (x,y,z) (x,y,z). Ctrl+Enter to apply.',
      value: String(prefill || ''), multiline: true, confirmLabel: 'APPLY',
    });
    if (text === null || !String(text).trim()) return;
    try {
      const boot = await withBusy('MERGING ZONES…', () => apiCall('/api/zones/apply', {
        method: 'POST',
        body: JSON.stringify({ projectId: p.id, text, style: activeStyle(),
                               styleLock: state.settings.styleLock || '' }),
      }));
      applyBootstrapState(boot);
      renderAll(); await rebuildStage(); await refreshPromptPreview();
      const n = zonesOf().length;
      toast('ZONES MERGED', `${n} zone(s) — pick one in the bar at the bottom`, 'ok');
    } catch (err) { toast('ZONES FAILED', err.message, 'err'); }
  }

  /* The mapping door for a model. A building writes `material wall stone`
   * into its own source, so its mapping merges as text; a model's colour
   * bindings live outside the document, so the reply is JSON and lands in
   * meta instead. Same round trip either way. */
  /** The mapping prompt, scoped to whatever you are plainly working on.
   *
   *  (2026.12.18-4) THE ASK COVERS WHAT IS SELECTED - NOTHING MORE.
   *  Selected assets win, because selecting them is the clearest
   *  statement of intent. Otherwise the OPEN asset - the individual
   *  mapping door is about one model, and its ask must say so. The whole
   *  library is NEVER the silent fallback it used to be: an ask that
   *  covers everything is asked for explicitly (opts.whole, behind the
   *  batch door's own gated confirm), because "the prompt asks it to map
   *  all 60 textures when I'm mapping one model" is exactly what a
   *  silent workspace-wide fallback produces - the AI reads sixty assets
   *  "listed for context", binds all sixty, and one model's mapping round
   *  rewrites the whole library.
   *
   *  WHATEVER the scope, the prompt is the same multi-asset shape: the
   *  scope is stated as the ask, the open asset is marked, and the answer
   *  is one v2 object that names each asset it touches. One format taught
   *  once, one door to paste it back into.
   */
  function slotmapContext(overrideIds, opts) {
    // (2026.12.17-3) overrideIds: an EXPLICIT set of asset ids - the batch
    // mapping modal passes its own ticked set here, because its ticks and
    // the library's selection are two different things and the prompt
    // must follow the one the operator is looking at.
    const explicit = Array.isArray(overrideIds)
      ? overrideIds.filter(id => {
          const q = state.projects[id];
          return q && ['model', 'prop'].includes(resolvedTrack(q));
        })
      : null;
    const sel = explicit !== null ? explicit
      : (state.selection || []).filter(id => {
          const q = state.projects[id];
          return q && ['model', 'prop'].includes(resolvedTrack(q));
        });
    const p = getActiveProject();
    const openId = (p && ['model', 'prop'].includes(resolvedTrack(p))) ? p.id : '';
    if (sel.length) {
      const body = { projectIds: sel, batch: true };
      // One selected asset still has an unambiguous owner for a reply that
      // forgets to name itself, so keep that fallback explicit.
      if (sel.length === 1) body.projectId = sel[0];
      slotmapPromptTogglesInto(body);
      return { body, label: `${sel.length} selected asset${sel.length === 1 ? '' : 's'}` };
    }
    // (2026.12.18-4) THE EXPLICIT EVERYTHING. opts.whole is the only way
    // the workspace rides one ask, and the only door that passes it asks
    // first (a gated confirm, so "everything" is a choice, never a
    // default). The open asset is still marked inside it.
    if (opts && opts.whole) {
      const w = activeWorkspace();
      const body = { batch: true, wholeWorkspace: true,
                     workspaceId: (w || {}).id || '', projectId: openId };
      slotmapPromptTogglesInto(body);
      return { body, label: 'every model and prop' };
    }
    // No selection: the OPEN asset - the individual mapping case. Not the
    // whole workspace: an ask nobody chose must not touch assets nobody
    // is looking at.
    if (openId) {
      const body = { projectIds: [openId], batch: true, projectId: openId };
      slotmapPromptTogglesInto(body);
      return { body, label: p.name };
    }
    // Nothing selected, nothing open that can carry a mapping: say so
    // instead of guessing. The doors toast this honestly.
    return { body: null, label: 'nothing selected' };
  }

  /* (2026.12.16-1) THE OPERATOR'S TWO TOGGLES + THE SELECTED FOLDER.
   * The copy prompt for texture mapping rides whatever the operator
   * chose: the textures of the SELECTED folder (the texture library's
   * picker, or the open asset's sourcing scope when nothing was picked)
   * are listed by default, and the models' colour lists can be dropped
   * for a smaller round. Both toggles persist with the rest of the
   * settings, so every door - the shelf, the batch modal, the library's
   * ASK THE AI - asks the same way. */
  function slotmapPromptScope() {
    // The folder picked in the texture library wins; the resolved
    // sourcing scope of the open asset is the fallback; '' is the whole
    // workspace.
    const picked = (typeof texScope === 'string') ? texScope : '';
    if (picked) return picked;
    if (typeof textureScopeForActive === 'function') {
      const s = textureScopeForActive();
      if (s) return s;
    }
    return '';
  }

  function slotmapPromptTogglesInto(body) {
    const s = state.settings || {};
    body.scope = slotmapPromptScope();
    body.includeTextures = s.slotmapPromptTextures !== false;   // default ON
    body.includeColours = s.slotmapPromptColours !== false;     // default ON
    return body;
  }
  window.slotmapPromptScope = slotmapPromptScope;

  async function slotmapPromptFor(overrideIds, opts) {
    // (2026.12.17-3) overrideIds rides straight into the context: the
    // batch mapping modal's COPY THE ASK passes its ticked set, so the
    // prompt and the ticks can never disagree.
    // (2026.12.18-4) opts.whole is the EXPLICIT everything - the only
    // way the whole library rides one ask, and every door that can pass
    // it asks the operator first.
    const ctx = slotmapContext(overrideIds, opts);
    if (!ctx.body) {
      throw new Error('Nothing to map is selected. Open a model or prop, '
        + 'select the assets, or tick the batch - an ask never covers the '
        + 'whole library unless you choose that.');
    }
    const r = await apiCall('/api/slotmap/prompt', {
      method: 'POST', body: JSON.stringify(ctx.body),
    });
    return r.prompt;
  }

  /* (2026.12.18-4) THE PASTE DOOR'S OWN CONTEXT - deliberately not the
   * ask's scope. A reply names its own assets and the paste door accepts
   * one or many from anywhere, so it must not inherit a narrowed
   * projectIds from whatever was selected when it opened: the ask is
   * scoped, the paste is honest about what the reply says. */
  function slotmapPasteContext() {
    const p = getActiveProject();
    const openId = (p && ['model', 'prop'].includes(resolvedTrack(p))) ? p.id : '';
    const body = { batch: true, projectId: openId };
    slotmapPromptTogglesInto(body);
    return { body, label: 'the pasted reply\'s own assets' };
  }

  /* The paste door used to apply blind: the JSON was parsed on the server and
   * only the toast said what happened. Now the same parser runs as a dry run
   * while the operator types, so each asset, colour and texture is visible
   * before APPLY is pressed. */
  let slotmapPreviewTimer = null;
  let slotmapPreviewSeq = 0;

  function renderSlotmapPreview(r) {
    const swatch = hx => /^#[0-9A-F]{6}$/i.test(String(hx || ''))
      ? `<span class="inline-block w-2.5 h-2.5 rounded-sm border border-white/25 align-middle mr-1 shrink-0" style="background:${escapeHtml(hx)}"></span>`
      : '';
    const known = (r.assets || []).filter(a => !a.unknown).length;
    const head = `<div class="text-zinc-400 mb-1">${known} asset(s) · ${r.textured || 0} colour(s) textured`
      + ` · ${r.cleared || 0} back to flat`
      + ((r.skipped || 0) ? ` · <span class="text-red-300">${r.skipped} skipped</span>` : '')
      + ((r.warnings || 0) ? ` · <span class="text-amber-300">${r.warnings} warning(s)</span>` : '')
      + '</div>';
    const rows = (r.assets || []).map(a => {
      if (a.unknown) {
        return `<div class="mt-1.5 text-red-300">${escapeHtml(a.name)} — ${escapeHtml(a.reason || 'not applied')}</div>`;
      }
      const lines = (a.entries || []).map(en => {
        const state = en.state === 'bound'
          ? `<span class="text-emerald-300">${escapeHtml(en.texture)}</span>`
          : en.state === 'flat'
            ? '<span class="text-amber-300">flat colour</span>'
            : `<span class="text-red-300">skipped — ${escapeHtml(en.reason || 'not applied')}</span>`;
        return `<div class="flex items-center gap-1 min-w-0 pl-2">
          ${swatch(en.hex)}
          <span class="text-zinc-300 shrink-0">${escapeHtml(en.hex)}</span>
          <span class="text-zinc-500 truncate">${escapeHtml(en.name || '')}</span>
          <span class="text-zinc-600 shrink-0">→</span>
          <span class="truncate">${state}</span>
        </div>`;
      }).join('');
      return `<div class="mt-1.5">
        <div class="text-zinc-100 font-semibold">${escapeHtml(a.name)} <span class="text-zinc-500 font-normal">(${escapeHtml(a.kind || 'asset')})</span></div>
        ${lines || '<div class="pl-2 text-zinc-500">no changes</div>'}
      </div>`;
    }).join('');
    return head + rows;
  }

  /* Which scopes a mapping can land on. The assets themselves is what
   * the door always did; the folder and project scopes write a DEFAULT
   * that every model and prop under them inherits, so "this grey is rust
   * everywhere in village/" is said once instead of once per asset. */
  function slotmapScopeChoices() {
    const out = [{ id: '', label: 'THE ASSETS', title: 'Write the bindings on each named asset' }];
    const w = activeWorkspace();
    if (w) out.push({ id: `prj:${w.id}`, label: 'THIS PROJECT',
                      title: `Default for every model and prop in ${w.name}` });
    const p = getActiveProject();
    const folder = (p && p.folder) || (w && w.root) || '';
    if (folder) out.push({ id: `dir:${folder}`, label: 'THIS FOLDER',
                           title: `Default for everything under ${folder}/` });
    out.push({ id: 'global', label: 'EVERYWHERE', title: 'Studio-wide default' });
    return out;
  }

  function renderScopedSlotmapPreview(r) {
    const swatch = hx => /^#[0-9A-F]{6}$/i.test(String(hx || ''))
      ? `<span class="inline-block w-2.5 h-2.5 rounded-sm border border-white/25 align-middle mr-1 shrink-0" style="background:${escapeHtml(hx)}"></span>` : '';
    const problems = (r.problems || []).map(p =>
      `<div class="text-red-300">• ${escapeHtml(p)}</div>`).join('');
    const binds = Object.entries(r.bind || {}).map(([hx, tex]) =>
      `<div class="flex items-center gap-1 min-w-0 mt-0.5">${swatch(hx)}
        <span class="text-zinc-300">${escapeHtml(hx)}</span>
        <span class="text-zinc-600">→</span>
        <span class="text-emerald-300 truncate">${escapeHtml(tex)}</span></div>`).join('');
    const inherit = (r.assets || []).slice(0, 8).map(a => a.name).join(', ')
      + ((r.assets || []).length > 8 ? ` +${(r.assets || []).length - 8} more` : '');
    return `<div class="text-zinc-100 font-semibold">DEFAULT FOR ${escapeHtml((r.scopeLabel || 'this scope').toUpperCase())}</div>`
      + `<div class="text-zinc-500 mt-0.5">${(r.assets || []).length} asset(s) inherit: ${escapeHtml(inherit)}</div>`
      + (binds || '<div class="text-zinc-500 mt-1">nothing set</div>')
      + (problems ? `<div class="mt-1.5">${problems}</div>` : '');
  }

  async function previewSlotmap(text, ctx, scope) {
    const gen = askPreviewGeneration();
    const seq = ++slotmapPreviewSeq;
    clearTimeout(slotmapPreviewTimer);
    const raw = String(text || '').trim();
    if (!raw) {
      setAskPreview('<span class="text-zinc-500">Paste the JSON reply. It is checked against the real assets, colours and textures before anything is applied.</span>'
        + '<div class="mt-2 text-zinc-500">Multi-asset format — one bind per asset</div>'
        + '<pre class="mt-1 text-[9.5px] text-zinc-400 whitespace-pre-wrap">'
        + '{"format":"strata.slotmap.v2","assets":[\n'
        + '  {"asset":"asset_a","bind":{"#3A3F45":"rusted_iron"}},\n'
        + '  {"asset":"asset_b","bind":{"#22252A":null}}\n'
        + ']}</pre>');
      return;
    }
    setAskPreview('<span class="text-zinc-500">reading the mapping…</span>', 'WHAT WILL BE APPLIED');
    slotmapPreviewTimer = setTimeout(async () => {
      try {
        const body = { ...(ctx || {}).body, text: raw };
        if (scope) body.scope = scope;
        const r = await apiCall('/api/slotmap/preview', {
          method: 'POST', body: JSON.stringify(body),
        });
        if (seq !== slotmapPreviewSeq || gen !== askPreviewGeneration()) return;
        if (!r.ok) {
          setAskPreview(`<span class="text-red-300">${escapeHtml(r.error || 'Could not read that JSON.')}</span>`,
                        'WHAT WILL BE APPLIED');
          return;
        }
        setAskPreview(r.scope !== undefined ? renderScopedSlotmapPreview(r) : renderSlotmapPreview(r),
                      'WHAT WILL BE APPLIED');
      } catch (err) {
        if (seq !== slotmapPreviewSeq || gen !== askPreviewGeneration()) return;
        setAskPreview(`<span class="text-red-300">${escapeHtml(err.message)}</span>`,
                      'WHAT WILL BE APPLIED');
      }
    }, 220);
  }

  async function openSlotMap(prefill) {
    // No asset need be open: a batch mapping names its own assets, so the
    // door takes either shape and works from anywhere. `prefill` arrives
    // from the prompt palette with an already-recognised reply.
    // (2026.12.18-4) The paste context is scope-free on purpose: the ask
    // doors are narrowed to what is selected, but a pasted reply names
    // its own assets and the door takes it as it comes - the preview
    // shows exactly what will land before APPLY.
    const ctx = slotmapPasteContext();
    let scope = '';
    const text = await askText({
      title: 'PASTE THE MAPPING', label: 'the JSON reply',
      help: 'One asset or many. Each asset gets its own bind: '
          + '{"assets":[{"asset":"name_a","bind":{...}},{"asset":"name_b","bind":{...}}]}. '
          + 'The whole reply is fine; the JSON is found inside it. Ctrl+Enter to apply.',
      value: String(prefill || ''), multiline: true, lang: 'json', confirmLabel: 'APPLY',
      scopeLabel: 'APPLY TO',
      scopeChoices: slotmapScopeChoices(),
      onScopeChange: (s) => { scope = s; },
      previewLabel: 'WHAT WILL BE APPLIED',
      previewHint: '<span class="text-zinc-500">Paste the JSON reply. It is checked against the real assets, colours and textures before anything is applied.</span>',
      onInput: (txt) => { scope = askTextScope(); previewSlotmap(txt, ctx, scope); },
    });
    if (text === null || !String(text).trim()) return;
    scope = askTextScope() || scope;
    try {
      const body = { ...ctx.body, text };
      if (scope) body.scope = scope;
      const r = await withBusy(scope ? 'SETTING THE SCOPE DEFAULT…' : 'APPLYING THE MAPPING…',
        () => apiCall('/api/slotmap/apply', {
          method: 'POST', body: JSON.stringify(body),
        }));
      if (r.slots) state.slotInfo = r;
      if (window.__meshCacheInvalidate) window.__meshCacheInvalidate(); // (2026.12.21-1) same-commit payloads just changed
      await loadTextureList();
      renderSlots(); renderTexLib();
      await rebuildStage();
      // A scoped apply is a different sentence: N assets inherit a default.
      if (r.scope !== undefined) {
        toast('SCOPE DEFAULT SET',
          `${Object.keys(r.bind || {}).length} colour(s) default for ${r.scopeLabel}`
          + ` · ${(r.assets || []).length} asset(s) inherit`, 'ok');
        await loadScopedDefaults();
        // (2026.12.17-3) A folder's texture configuration just changed -
        // the ONE trigger the update-the-unmapped ask fires from.
        window.dispatchEvent(new CustomEvent('db:texconfig', { detail: {
          label: `the texture default for ${r.scopeLabel}`,
        } }));
        return;
      }
      const hit = (r.assets || []).filter(a =>
        Object.keys(a.bound || {}).length || (a.cleared || []).length);
      toast('MAPPING APPLIED',
        `${r.textured || 0} colour(s) textured across ${hit.length} asset(s)`
        + (r.cleared ? `, ${r.cleared} back to flat` : '')
        + ((r.skipped || 0) ? ` \u00b7 ${r.skipped} skipped` : '')
        + ((r.warnings || 0) ? ` \u00b7 ${r.warnings} warning(s)` : ''), 'ok');
      if ((r.notes || []).length) texlibWarn(r.notes.join('  \u00b7  '), 'amber');
      // A batch touches assets that are not on screen, so say what changed
      // rather than leaving it to be discovered one asset at a time.
      if ((r.assets || []).length > 1 || (r.notes || []).length) {
        const detail = (r.assets || []).map(a => {
          if (a.unknown) return `${a.name}: SKIPPED — ${a.reason || 'not applied'}`;
          const lines = (a.entries || []).map(en => {
            const state = en.state === 'bound'
              ? en.texture
              : en.state === 'flat' ? 'flat colour'
                : `skipped — ${en.reason || 'not applied'}`;
            return `  ${en.hex}${en.name ? ' ' + en.name : ''} → ${state}`;
          }).join('\n');
          return `${a.name}:\n${lines || '  no changes'}`;
        }).join('\n');
        await askConfirm({
          title: 'MAPPING APPLIED',
          body: detail || 'Nothing changed.',
          confirmLabel: 'DONE',
        });
      }
    } catch (err) { toast('MAPPING FAILED', err.message, 'err'); }
  }

  /* Block shape mode is a per-asset switch, and deciding which of thirty
   * models deserve it is exactly the judgement nobody wants to make by
   * hand. The sizes are measured, so the answer is checkable. */
  async function openBlockShapes(prefill) {
    const text = await askText({
      title: 'PASTE THE BLOCK SHAPE JSON', label: 'the JSON reply',
      help: 'The whole reply is fine. Anything too big for one block is refused with a reason.',
      value: String(prefill || ''), multiline: true, lang: 'json', confirmLabel: 'APPLY',
    });
    if (text === null || !String(text).trim()) return;
    try {
      const r = await withBusy('SETTING BLOCK SHAPES\u2026', () => apiCall('/api/blockshapes/apply', {
        method: 'POST', body: JSON.stringify({ text }),
      }));
      const on = (r.changed || []).filter(c => c.on).length;
      const off = (r.changed || []).filter(c => !c.on).length;
      await loadBlockShape();
      renderAll();
      toast('BLOCK SHAPES SET',
        `${on} turned on, ${off} turned off`
        + ((r.notes || []).length ? ` \u00b7 ${r.notes.length} refused` : ''),
        (r.notes || []).length ? 'warn' : 'ok');
      if ((r.changed || []).length || (r.notes || []).length) {
        await askConfirm({
          title: 'BLOCK SHAPES',
          body: [
            (r.changed || []).map(c => `${c.on ? 'ON ' : 'OFF'}  ${c.name}`
              + (c.reason ? ` \u2014 ${c.reason}` : '')).join('\n'),
            (r.notes || []).length ? '\nREFUSED\n' + r.notes.join('\n') : '',
          ].filter(Boolean).join('\n') || 'Nothing changed.',
          confirmLabel: 'DONE',
        });
      }
    } catch (err) { toast('BLOCK SHAPES FAILED', err.message, 'err'); }
  }

  async function openProjectPalette() {
    const modal = document.getElementById('palsheet-modal');
    const body = document.getElementById('palsheet-body');
    modal.classList.remove('hidden'); modal.classList.add('flex');
    body.innerHTML = '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">reading the project…</div>';
    const w = activeWorkspace();
    document.getElementById('palsheet-title').textContent =
      (w ? w.name + ' — ' : '') + 'PROJECT PALETTE';
    try {
      const r = await apiCall('/api/palette/project', {
        method: 'POST', body: JSON.stringify({ workspaceId: w ? w.id : '' }),
      });
      // The counts are buttons now: clicking one scrolls to its section and
      // flashes it, because "N block types" is a question when you cannot
      // see what they are.
      document.getElementById('palsheet-sub').outerHTML = `
        <div class="flex items-center gap-1.5 flex-wrap font-mono text-[10px]" id="palsheet-sub">
          <button class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] text-zinc-200 tactile-btn" data-pal-jump="pal-sec-forms">${r.forms.length} block type(s)</button>
          <button class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] text-zinc-200 tactile-btn" data-pal-jump="pal-sec-materials">${r.materials.length} material(s)</button>
          <button class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] text-zinc-200 tactile-btn" data-pal-jump="pal-sec-mappings">${(r.mappings || []).length} mapped model(s)</button>
          <button class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] text-zinc-200 tactile-btn" data-pal-jump="pal-sec-textures">${r.textures.length} texture(s)</button>
          <button class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] text-zinc-200 tactile-btn" data-pal-jump="pal-sec-shapes">${r.shapes.length} custom shape(s)</button>
          <span class="text-zinc-500">${r.root ? '· under ' + escapeHtml(r.root) : '· whole workspace'}</span>
        </div>`;
      const sect = (title, inner, note, id) => `
        <div id="${id || ''}">
          <div class="font-mono text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5 sticky top-0 bg-[#0d0f14] py-1 z-10">${title}</div>
          ${inner || `<div class="font-mono text-[10px] text-zinc-600">none</div>`}
          ${note ? `<div class="font-mono text-[9.5px] text-amber-300 mt-1.5">${note}</div>` : ''}
        </div>`;

      /* Block types: every chip is a question ("who uses this?") with the
       * answer built in - the assets, each clickable. Ctrl-click or
       * middle-click opens the asset straight away. */
      const forms = r.forms.map(f => `
        <div class="px-2 py-1.5 rounded-xl bg-white/[0.05] border border-white/[0.08] flex flex-col gap-1" data-pal-form="${escapeHtml(f.form)}">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[13px] text-zinc-400 shrink-0">deployed_code</span>
            <span class="font-mono text-[10.5px] font-semibold text-zinc-100 truncate">${escapeHtml(f.form)}</span>
            <span class="font-mono text-[9.5px] text-zinc-500 shrink-0">${f.cells} cell(s)</span>
            <span class="font-mono text-[9px] text-zinc-600 shrink-0">· ${f.assets.length} asset(s)</span>
          </div>
          <div class="flex flex-wrap gap-1">
            ${f.assets.slice(0, 8).map(nm => {
              const hit = Object.values(state.projects).find(p => p.name === nm);
              return `<button class="font-mono text-[9px] px-1.5 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.16] text-zinc-300 border border-white/[0.08] tactile-btn" data-pal-open="${escapeHtml(hit ? hit.id : '')}" data-pal-name="${escapeHtml(nm)}" title="open ${escapeHtml(nm)} — ctrl/middle-click too">${escapeHtml(nm)}</button>`;
            }).join('')}${f.assets.length > 8 ? `<span class="font-mono text-[9px] text-zinc-600 self-center">+${f.assets.length - 8} more</span>` : ''}
          </div>
        </div>`).join('');

      const mats = r.materials.map(m => {
        const texHit = Object.values(state.projects).find(p => p.name === m.texture);
        return `
        <div class="px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.07] flex items-center gap-2 min-w-0">
          <span class="w-3.5 h-3.5 rounded border border-white/25 shrink-0" style="background:${escapeHtml(m.color || '#888')}"></span>
          <span class="font-mono text-[10.5px] text-zinc-200 w-20 shrink-0 truncate">${escapeHtml(m.alias)}</span>
          ${m.texture
            ? `<button class="font-mono text-[10px] text-emerald-300 hover:text-emerald-200 underline decoration-dotted truncate flex-1 text-left tactile-btn" data-pal-open="${escapeHtml(texHit ? texHit.id : '')}" data-pal-name="${escapeHtml(m.texture)}" title="the ${escapeHtml(m.texture)} texture — click to open it">${escapeHtml(m.texture)}</button>`
            : '<span class="font-mono text-[10px] text-amber-300 truncate flex-1">colour only</span>'}
          ${m.light ? `<span class="font-mono text-[9px] text-amber-200 shrink-0">light ${m.light}</span>` : ''}
          <span class="font-mono text-[9px] text-zinc-600 shrink-0 truncate max-w-[140px]">${escapeHtml(m.assets.join(', '))}</span>
        </div>`;
      }).join('');

      /* The mapping sheet: every model and prop with its colour slots and
       * the texture each wears. Ctrl-click / middle-click a texture to
       * open it; click the model name to open the model. */
      const mappings = (r.mappings || []).map(mp => `
        <div class="px-2.5 py-2 rounded-xl bg-white/[0.04] border border-white/[0.07] flex flex-col gap-1 min-w-0">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-[13px] text-zinc-400 shrink-0">${mp.kind === 'prop' ? 'chair' : 'view_in_ar'}</span>
            <button class="font-mono text-[10.5px] font-semibold text-zinc-100 hover:text-white truncate text-left tactile-btn" data-pal-open="${escapeHtml(mp.id)}" title="open ${escapeHtml(mp.name)}">${escapeHtml(mp.name)}</button>
            <span class="font-mono text-[9px] text-zinc-600 shrink-0">${mp.folder ? escapeHtml(mp.folder) + '/' : ''}</span>
          </div>
          <div class="flex flex-col gap-0.5 pl-6">
            ${mp.slots.map(sl => {
              const texHit = sl.texture ? Object.values(state.projects).find(p => p.name === sl.texture) : null;
              return `<div class="flex items-center gap-1.5 min-w-0">
                <span class="inline-block w-3 h-3 rounded-sm border border-white/25 shrink-0" style="background:${escapeHtml(sl.hex)}"></span>
                <span class="font-mono text-[9.5px] text-zinc-300 w-[58px] shrink-0">${escapeHtml(sl.hex)}</span>
                <span class="font-mono text-[8.5px] text-zinc-600 w-8 shrink-0">×${sl.count}</span>
                <span class="font-mono text-[9px] text-zinc-500 truncate w-24 shrink-0">${escapeHtml(sl.name || '')}</span>
                <span class="font-mono text-[9px] text-zinc-600 shrink-0">→</span>
                ${sl.texture
                  ? `<button class="font-mono text-[9.5px] text-emerald-300 hover:text-emerald-200 underline decoration-dotted truncate tactile-btn" data-pal-open="${escapeHtml(texHit ? texHit.id : '')}" data-pal-name="${escapeHtml(sl.texture)}" title="open the ${escapeHtml(sl.texture)} texture — ctrl/middle-click works too">${escapeHtml(sl.texture)}</button>`
                  : '<span class="font-mono text-[9.5px] text-zinc-600">flat colour</span>'}
              </div>`;
            }).join('')}
          </div>
        </div>`).join('');

      const texs = r.textures.map(t => `
        <div class="px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.07] flex items-center gap-2 min-w-0 cursor-pointer hover:bg-white/[0.08]" data-pal-tex="${escapeHtml(t.id)}">
          <img class="w-8 h-8 rounded border border-white/20 shrink-0" style="image-rendering:pixelated"
               src="${escapeHtml(API.BASE)}${escapeHtml(t.url || ('/api/preview/' + t.id + '/' + (t.head || '')))}"
               alt="${escapeHtml(t.name)}" title="${escapeHtml(t.name)}"/>
          <span class="font-mono text-[10.5px] text-zinc-200 truncate flex-1">${escapeHtml(t.name)}</span>
          ${t.source === 'imported' ? '<span class="font-mono text-[7px] px-1 py-0.5 rounded-full bg-sky-400/15 text-sky-200 border border-sky-400/25 shrink-0">YOURS</span>' : ''}
          <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-white/[0.07] text-zinc-300 border border-white/10 shrink-0">${escapeHtml(t.target)}</span>
          <span class="font-mono text-[9px] ${t.usedBy.length ? 'text-zinc-500' : 'text-zinc-600'} shrink-0">${t.usedBy.length ? 'on ' + escapeHtml(t.usedBy.slice(0, 3).join(', ')) : 'unused'}</span>
        </div>`).join('');

      const shapes = r.shapes.map(sh => `
        <div class="px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.07] flex items-center gap-2 cursor-pointer hover:bg-white/[0.08]" data-pal-asset="${escapeHtml(sh.id)}">
          <span class="material-symbols-outlined text-[13px] ${sh.valid ? 'text-emerald-300' : 'text-red-300'}">deployed_code</span>
          <span class="font-mono text-[10.5px] text-zinc-200 truncate flex-1">${escapeHtml(sh.name)}</span>
          <span class="font-mono text-[9.5px] text-zinc-500">${sh.boxes} box(es)</span>
          ${sh.valid ? '' : `<span class="font-mono text-[9.5px] text-red-300">${sh.violations} problem(s)</span>`}
        </div>`).join('');

      body.innerHTML =
        sect('Block types in use', `<div class="flex flex-wrap gap-1">${forms}</div>`, '', 'pal-sec-forms')
        + sect('Materials', `<div class="flex flex-col gap-1">${mats}</div>`,
               r.missingTextures.length ? `These materials name a texture that does not exist: ${r.missingTextures.map(escapeHtml).join(', ')}` : '', 'pal-sec-materials')
        + sect('The mapping — which model wears which texture', `<div class="flex flex-col gap-1.5">${mappings || '<div class="font-mono text-[10px] text-zinc-600">no mapped models or props yet</div>'}</div>`,
               'click a model to open it · click a texture to open the texture asset', 'pal-sec-mappings')
        + sect('Textures', `<div class="flex flex-col gap-1">${texs}</div>`, '', 'pal-sec-textures')
        + sect('Custom block shapes', `<div class="flex flex-col gap-1">${shapes}</div>`, '', 'pal-sec-shapes');

      // The jump buttons: scroll to the section and flash it.
      body.querySelectorAll('[data-pal-jump]').forEach(b =>
        b.addEventListener('click', () => {
          const el = document.getElementById(b.dataset.palJump);
          if (!el) return;
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          el.classList.add('ring-2', 'ring-white/30', 'rounded-xl');
          setTimeout(() => el.classList.remove('ring-2', 'ring-white/30', 'rounded-xl'), 1200);
        }));

      // Navigation: click opens, ctrl-click and middle-click open without
      // closing the sheet (so a browse through the palette is not a
      // series of re-opens). Names that no longer resolve still try.
      body.querySelectorAll('[data-pal-open]').forEach(el => {
        const open = (keepOpen) => {
          const pid = el.dataset.palOpen;
          if (pid && state.projects[pid]) {
            if (!keepOpen) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
            openAsset(pid);
          } else if (el.dataset.palName) {
            toast('NOT IN THE LIBRARY', `${el.dataset.palName} is not an asset here (it may be an imported texture).`, 'warn');
          }
        };
        el.addEventListener('click', e => open(e.ctrlKey || e.metaKey || e.shiftKey));
        el.addEventListener('auxclick', e => { if (e.button === 1) { e.preventDefault(); open(true); } });
      });
      body.querySelectorAll('[data-pal-tex],[data-pal-asset]').forEach(el =>
        el.addEventListener('click', () => {
          modal.classList.add('hidden'); modal.classList.remove('flex');
          openAsset(el.dataset.palTex || el.dataset.palAsset);
        }));
    } catch (err) {
      body.innerHTML = `<div class="font-mono text-[10.5px] text-red-300 py-6 text-center">${escapeHtml(err.message)}</div>`;
    }
  }

