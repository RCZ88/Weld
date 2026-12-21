/* =====================================================================
 * DesignBridge Studio - 40-texture-library.js
 * TEXTURE LIBRARY - imported PNGs, bindings by picture.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * TEXTURE LIBRARY
   * Every texture in the studio used to have to be authored in the texture
   * DSL, which is right when you want a block face that tiles and wrong
   * when the artist already has the PNG. An imported texture is stored as
   * bytes and listed beside the authored ones, so it reaches a model's
   * material slots and a building's `material` line through the binding
   * paths that already existed - the binding never lived in the document,
   * which is why no grammar had to change to let a model wear one.
   * =================================================================== */
  function texUrl(name) {
    const t = (state.textureList || []).find(x => x.name === name);
    if (!t) return '';
    return t.url || `/api/preview/${t.id}/${t.head || ''}`;
  }

  function texlibWarn(msg, tone) {
    const el = document.getElementById('texlib-warn');
    el.classList.toggle('hidden', !msg);
    el.textContent = msg || '';
    el.className = el.className.replace(/text-(amber|red|emerald)-300/, '')
      + ' text-' + (tone || 'amber') + '-300';
  }

  async function importTextureFiles(files) {
    const all = [...files];
    const pngs = all.filter(f => /\.png$/i.test(f.name) || f.type === 'image/png');
    if (!pngs.length) { texlibWarn('PNG only — export from your editor as PNG and drop it again.'); return; }
    // Say what was left out. Dropping a folder's worth of files and having
    // some vanish without a word is how you end up looking for a texture
    // that was never imported.
    const skipped = all.filter(f => !pngs.includes(f)).map(f => f.name);
    const target = document.getElementById('texlib-target').value || 'any';
    const notes = [];
    await withBusy(`IMPORTING ${pngs.length} TEXTURE${pngs.length > 1 ? 'S' : ''}`, async () => {
      for (const file of pngs) {
        const b64 = await new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result).split(',')[1] || '');
          fr.onerror = () => rej(new Error('could not read ' + file.name));
          fr.readAsDataURL(file);
        });
        // The file name is the binding name, so it is sanitised the same way
        // the server validates it rather than being rejected after upload.
        const name = file.name.replace(/\.png$/i, '').trim()
          .replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
        try {
          const r = await apiCall('/api/textures/import', {
            method: 'POST',
            body: JSON.stringify({ name, png: b64, target }),
          });
          if (!r.ok) notes.push(`${file.name}: ${r.error}`);
          else if (window.__meshCacheInvalidate) window.__meshCacheInvalidate(); // (2026.12.21-1) a new texture can ride the bindings
          else {
            if (r.warning) notes.push(`${r.name}: ${r.warning}`);
            if (r.replaced) notes.push(`${r.name}: replaced the bytes everywhere it is already bound.`);
          }
        } catch (err) { notes.push(`${file.name}: ${err.message}`); }
      }
    });
    await loadTextureList();
    renderSlots();
    await rebuildStage();
    if (skipped.length) {
      notes.unshift(`skipped (not PNG): ${skipped.slice(0, 4).join(', ')}`
        + (skipped.length > 4 ? ` +${skipped.length - 4} more` : ''));
    }
    texlibWarn(notes.join('  ·  '), notes.some(n => /error|not a PNG|skipped|already/i.test(n)) ? 'amber' : 'emerald');
    renderTexLib();
    toast('TEXTURES IMPORTED', `${pngs.length} file(s) in the library`, 'ok');
    // (2026.12.17-3) No post-import ask. Importing a texture is not a
    // configuration change - the update-the-unmapped popup fires only
    // from db:texconfig (a slot_bindings / texture_scope save), and the
    // batch mapping modal's row reports the unmapped state on demand.
  }

  async function deleteImportedTexture(id, name) {
    const yes = await askConfirm({
      title: 'DELETE IMPORTED TEXTURE',
      body: `${name} goes away. Anything bound to it will report the texture as missing `
          + `rather than quietly losing its surface, so you will see where it was used.`,
      ok: 'DELETE',
    });
    if (!yes) return;
    try {
      const r = await apiCall('/api/textures/imported/delete', {
        method: 'POST', body: JSON.stringify({ id }),
      });
      if (!r.ok) { toast('NOT DELETED', r.error, 'err'); return; }
      await loadTextureList(); renderSlots(); await rebuildStage(); renderTexLib();
      toast('TEXTURE DELETED', name, 'ok');
    } catch (err) { toast('NOT DELETED', err.message, 'err'); }
  }

  let texlibSlot = '';
  let texlibAsset = '';          // which asset the tiles paint
  let texlibTargets = [];        // every model and prop that has colours
  let texlibInfo = null;         // the chosen asset's slots and bindings

  async function loadTexlibTargets() {
    try {
      // (2026.12.18-4) listOnly: the picker needs the asset LIST, not a
      // whole mapping prompt - the old call built the full ask text on
      // every library open just to read sixty names out of it.
      const r = await apiCall('/api/slotmap/prompt', {
        method: 'POST', body: JSON.stringify({ batch: true, listOnly: true }),
      });
      texlibTargets = r.assets || [];
    } catch { texlibTargets = []; }
  }

  /** Slots for the asset chosen in the picker, which need not be the open one. */
  async function loadTexlibInfo() {
    const p = getActiveProject();
    if (!texlibAsset && p && ['model', 'prop'].includes(resolvedTrack(p))) texlibAsset = p.id;
    if (!texlibAsset) { texlibInfo = null; return; }
    if (p && texlibAsset === p.id && state.slotInfo) { texlibInfo = state.slotInfo; return; }
    try {
      texlibInfo = await apiCall('/api/slots', {
        method: 'POST', body: JSON.stringify({ projectId: texlibAsset }),
      });
    } catch { texlibInfo = null; }
  }

  function renderTexLib() {
    const body = document.getElementById('texlib-body');
    if (!body || document.getElementById('texlib-modal').classList.contains('hidden')) return;
    const all = state.textureList || [];
    // The painted asset comes from the picker, so a mapping no longer
    // requires opening the asset first.
    const info = texlibInfo;
    const kind = info && info.kind;
    const slots = (kind === 'model' || kind === 'prop') ? ((info && info.slots) || []) : [];
    const tgtName = (texlibTargets.find(t => t.id === texlibAsset) || {}).name || '';

    // ---- the two pickers ----
    const asel = document.getElementById('texlib-asset');
    if (asel) {
      asel.innerHTML = ['<option value="">— nothing selected —</option>']
        .concat(texlibTargets.map(t =>
          `<option value="${escapeHtml(t.id)}"${t.id === texlibAsset ? ' selected' : ''}>`
          + `${escapeHtml(t.name)} (${t.kind}, ${t.slots} colour${t.slots === 1 ? '' : 's'})</option>`))
        .join('');
      asel.title = texlibTargets.length
        ? 'Any model or prop in the project, open or not'
        : 'No models or props with colours yet';
    }
    const ssel = document.getElementById('texlib-scope');
    if (ssel) {
      // (2026.12.17-3) THE WHOLE TREE: every folder with a texture in it
      // or under it, ancestors included, root-first. The number is
      // textures AT OR UNDER the folder - what picking it offers.
      ssel.innerHTML = ['<option value="">everywhere in this workspace</option>']
        .concat((texScopes || []).filter(sc => sc.path).map(sc =>
          `<option value="${escapeHtml(sc.path)}"${sc.path === texScope ? ' selected' : ''} title="${escapeHtml(sc.path)} — ${sc.direct || 0} texture(s) directly here, ${sc.count} at or under it">`
          + `${escapeHtml(sc.path)} — ${sc.count} at-or-under</option>`))
        .join('');
      ssel.title = 'Every folder with a texture in it or under it is listed. The number is textures at or under the folder.';
      document.getElementById('texlib-scope-hint').textContent =
        texScope ? `and everything under ${texScope}` : 'every folder with a texture in it or under it';
    }
    const mine = all.filter(t => t.source === 'imported');
    const natural = all.filter(t => t.fits !== false).length;
    document.getElementById('texlib-sub').textContent =
      `${all.length} texture(s) · ${mine.length} yours · ${natural} drawn for this surface`
      + (slots.length ? ` · painting ${tgtName} (${slots.length} colour${slots.length === 1 ? '' : 's'})` : '');

    const sect = (title, inner, note) => `
      <div>
        <div class="font-mono text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">${title}</div>
        ${inner || '<div class="font-mono text-[10px] text-zinc-600">none</div>'}
        ${note ? `<div class="font-mono text-[9.5px] text-zinc-500 mt-1.5">${note}</div>` : ''}
      </div>`;

    // WHAT IT GOES ON — pick the colour first, then click the picture.
    let bindBlock = '';
    if (slots.length) {
      const rows = slots.map(sl => {
        const tex = (info.bindings || {})[sl.hex] || '';
        const on = texlibSlot === sl.hex;
        return `<div class="px-2.5 py-2 rounded-xl border flex items-center gap-2 min-w-0 cursor-pointer ${on ? 'border-white/50 bg-white/[0.1]' : (tex ? 'border-emerald-400/35 bg-emerald-400/[0.05]' : 'border-white/[0.08] bg-black/30')} hover:bg-white/[0.08]" data-texlib-slot="${escapeHtml(sl.hex)}">
          <span class="w-4 h-4 rounded border border-white/25 shrink-0" style="background:${escapeHtml(sl.hex)}"></span>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-[10.5px] text-zinc-200 truncate">${escapeHtml(sl.name || sl.hex)}</div>
            <div class="font-mono text-[9px] text-zinc-500 truncate">x${sl.count}${sl.where && sl.where.length ? ' · ' + escapeHtml(sl.where.slice(0, 2).join(', ')) : ''}</div>
          </div>
          ${tex ? `<img class="w-6 h-6 rounded border border-white/25 shrink-0" style="image-rendering:pixelated" src="${escapeHtml(API.BASE)}${escapeHtml(texUrl(tex))}" alt=""/>
                   <span class="font-mono text-[9.5px] text-emerald-300 truncate max-w-[110px] shrink-0">${escapeHtml(tex)}</span>
                   <button class="px-1.5 py-0.5 rounded-lg bg-white/[0.07] border border-white/[0.1] font-mono text-[9px] text-zinc-300 tactile-btn shrink-0" data-texlib-clear="${escapeHtml(sl.hex)}">CLEAR</button>`
                : `<span class="font-mono text-[9.5px] text-zinc-500 shrink-0">flat colour</span>`}
        </div>`;
      }).join('');
      bindBlock = sect(`WHAT IT GOES ON — ${escapeHtml(tgtName || 'this ' + kind)}\u2019s colours`,
        `<div class="grid grid-cols-2 gap-1.5">${rows}</div>`,
        texlibSlot
          ? `<span class="text-white">${escapeHtml(texlibSlot)} selected</span> — now click a texture below to paint it.`
          : 'Click a colour, then click a texture below. Every part using that colour is textured at once.');
    } else if (kind === 'structure') {
      bindBlock = sect('WHAT IT GOES ON',
        `<div class="font-mono text-[10px] text-zinc-400 px-0.5">A building binds textures in its own source, not here: <span class="text-zinc-200">material wall ${escapeHtml((mine[0] || { name: 'your_texture' }).name)} color=#8A8F98</span>. Imported textures can be named there exactly like authored ones.</div>`);
    } else {
      bindBlock = sect('WHAT IT GOES ON',
        `<div class="font-mono text-[10px] text-zinc-500 px-0.5">${texlibTargets.length
          ? 'Pick an asset in PAINT above and its colours appear here.'
          : 'No model or prop in this project has coloured parts yet.'}</div>`);
    }

    const tile = t => {
      const url = API.BASE + (t.url || `/api/preview/${t.id}/${t.head || ''}`);
      const yours = t.source === 'imported';
      const tgt = (t.intent && t.intent.target) || 'block';
      // Declared for another surface is a caution, not a wall. The default
      // target is "block", so hiding those meant a workspace where nobody
      // had set THIS TEXTURE IS FOR offered nothing at all for a model.
      const odd = slots.length > 0 && t.fits === false;
      return `<div class="p-2 rounded-xl border ${odd ? 'border-amber-400/25 bg-amber-400/[0.04]' : 'border-white/[0.08] bg-white/[0.04]'} flex flex-col gap-1.5 cursor-pointer hover:bg-white/[0.09]" data-texlib-tex="${escapeHtml(t.name)}"${odd ? ` title="Declared for ${escapeHtml(tgt)}. It will still be applied, but it was not drawn to tile on a ${escapeHtml(kind || 'surface')}."` : ''}>
        <img class="w-full aspect-square rounded-lg border border-white/15 bg-black/40" style="image-rendering:pixelated" src="${escapeHtml(url)}" alt="${escapeHtml(t.name)}"/>
        <div class="font-mono text-[10px] text-zinc-200 truncate" title="${escapeHtml(t.name)}">${escapeHtml(t.name)}</div>
        <div class="flex items-center gap-1 min-w-0">
          <span class="font-mono text-[7px] px-1 py-0.5 rounded-full ${yours ? 'bg-sky-400/15 text-sky-200 border-sky-400/25' : 'bg-white/[0.07] text-zinc-400 border-white/10'} border shrink-0">${yours ? 'YOURS' : 'AUTHORED'}</span>
          <span class="font-mono text-[7px] ${odd ? 'text-amber-300' : 'text-zinc-500'} truncate">${odd ? 'for ' + escapeHtml(tgt) : (t.w ? t.w + '\u00d7' + t.h : escapeHtml(tgt))}</span>
          ${yours ? `<button class="ml-auto p-0.5 rounded hover:bg-red-400/20 tactile-btn shrink-0" data-texlib-del="${escapeHtml(t.id)}" data-texlib-name="${escapeHtml(t.name)}" title="delete"><span class="material-symbols-outlined text-[11px] text-zinc-500">delete</span></button>` : ''}
        </div>
      </div>`;
    };
    const grid = list => `<div class="grid grid-cols-6 gap-2">${list.map(tile).join('')}</div>`;

    // THE GROUPS BAR: palette groups (saved, or seeded from a folder's
    // style lock), the filter chips, and assign mode (72-texgroups.js).
    const groupsBar = `<div class="flex flex-col gap-1.5" id="texlib-groups-bar">${texGroupsBarHtml()}</div>`;

    body.innerHTML = bindBlock
      + sect('GROUPS — the palette arrangement', groupsBar,
             'Groups hold related textures (a folder lock palette, a set you name). FROM LOCK seeds one from a style lock colours.')
      + (texGroupFilter
          ? sect(`TEXTURES — ${texGroupFilter === '__ungrouped' ? 'UNGROUPED' : escapeHtml(texGroupFilter)}`,
                 grid(texGroupFiltered(all)),
                 texGroupFilter === '__ungrouped' ? 'Everything no group holds.' : '')
          : sect('YOUR IMPORTED TEXTURES', mine.length ? grid(mine) : '',
                 mine.length ? '' : 'Drop a PNG above. Re-importing the same name replaces the image everywhere it is bound.')
            + sect('AUTHORED IN THE TEXTURE DSL', grid(all.filter(t => t.source !== 'imported')),
                   'These are generated, so they stay consistent and can be re-tinted from a palette.'));

    body.querySelectorAll('[data-texlib-slot]').forEach(el => el.addEventListener('click', ev => {
      if (ev.target.closest('[data-texlib-clear]')) return;
      texlibSlot = (texlibSlot === el.dataset.texlibSlot) ? '' : el.dataset.texlibSlot;
      renderTexLib();
    }));
    body.querySelectorAll('[data-texlib-clear]').forEach(el => el.addEventListener('click', async ev => {
      ev.stopPropagation();
      await bindSlot(el.dataset.texlibClear, '', texlibAsset);
      await loadTexlibInfo();
      renderTexLib();
    }));
    body.querySelectorAll('[data-texlib-del]').forEach(el => el.addEventListener('click', ev => {
      ev.stopPropagation();
      deleteImportedTexture(el.dataset.texlibDel, el.dataset.texlibName);
    }));
    const gbar = body.querySelector('#texlib-groups-bar');
    if (gbar) wireTexGroupsBar(gbar, renderTexLib);
    body.querySelectorAll('[data-texlib-tex]').forEach(el => el.addEventListener('click', async () => {
      // Assign mode first: clicking a texture while a group is being
      // built edits the group, not the model's colours.
      if (texGroupClickToggle(el.dataset.texlibTex)) { renderTexLib(); return; }
      if (!slots.length) {
        toast('NOTHING TO PAINT', 'Choose an asset in PAINT above first.', 'warn');
        return;
      }
      if (!texlibSlot) {
        toast('PICK A COLOUR FIRST', 'Choose which colour of the model this texture replaces.', 'warn');
        return;
      }
      await bindSlot(texlibSlot, el.dataset.texlibTex, texlibAsset);
      await loadTexlibInfo();
      renderTexLib();
    }));
  }

  async function openTexLib() {
    const modal = document.getElementById('texlib-modal');
    modal.classList.remove('hidden'); modal.classList.add('flex');
    texlibSlot = '';
    texlibWarn('');
    document.getElementById('texlib-body').innerHTML =
      '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">reading the library…</div>';
    // Read the open asset's colours here rather than trusting whatever the
    // right rail last rendered: if the sheet is opened while a load is still
    // in flight, a stale or empty bind section would say this model has
    // nothing to paint, which is a lie that looks like a missing feature.
    if (getActiveProject()) await loadSlots(); else await loadTextureList();
    await loadTexlibTargets();
    await loadTexlibInfo();
    await loadTextureList();
    await loadTexGroups();
    renderSlots();
    renderTexLib();
  }

  (function wireTexLib() {
    const modal = document.getElementById('texlib-modal');
    if (!modal) return;
    const close = () => { modal.classList.add('hidden'); modal.classList.remove('flex'); };
    document.getElementById('texlib-close').addEventListener('click', close);
    modal.addEventListener('click', ev => { if (ev.target === modal) close(); });
    const lib = document.getElementById('slots-library');
    if (lib) lib.addEventListener('click', openTexLib);
    // Copy the mapping prompt from here, where the colours and the textures
    // are both already on screen - that is the moment you want it.
    // (2026.12.18-4) THE ASK COVERS THE PICKED ASSET. This door used to
    // copy a prompt where "every model and prop rides along" - sixty
    // assets "for context" - so the AI mapped the whole library from a
    // single model's mapping sheet. The ask now names the asset picked
    // in THIS sheet (or the selection, or the open asset) and nothing
    // else. The whole library is the batch door's job, behind its own
    // explicit tick-all.
    const ask = document.getElementById('texlib-askai');
    ask.addEventListener('click', async () => {
      try {
        const ids = texlibAsset ? [texlibAsset] : undefined;
        const txt = await withBusy('BUILDING THE PROMPT…', () => slotmapPromptFor(ids));
        if (!txt) return;
        await copyTextRobust(txt);
        ask.classList.add('bg-emerald-400/20');
        setTimeout(() => ask.classList.remove('bg-emerald-400/20'), 700);
        const nm = (texlibTargets.find(t => t.id === texlibAsset) || {}).name
          || ((state.projects || {})[texlibAsset] || {}).name || 'the open asset';
        toast('MAPPING ASK COPIED',
          `covers ${nm} only - to map more, select the assets or use MAP A BATCH`, 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    document.getElementById('texlib-asset').addEventListener('change', async (ev) => {
      texlibAsset = ev.target.value;
      texlibSlot = '';
      await loadTexlibInfo();
      // fits is relative to the surface, so the list is re-read for it.
      await loadTextureList();
      renderTexLib();
    });
    document.getElementById('texlib-scope').addEventListener('change', async (ev) => {
      texScope = ev.target.value;
      await withBusy('READING THE SCOPE\u2026', () => loadTextureList());
      renderSlots();
      renderTexLib();
    });
    document.getElementById('texlib-paste').addEventListener('click', () => {
      close();
      openSlotMap();
    });
    const file = document.getElementById('texlib-file');
    document.getElementById('texlib-pick').addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      if (file.files && file.files.length) importTextureFiles(file.files);
      file.value = '';
    });
    // A file dropped from the desktop is a real HTML5 drop, which is a
    // different thing from the pointer drag that moves cards about inside
    // the app - so this listens where that one never looks.
    const zone = document.getElementById('texlib-drop');
    ['dragenter', 'dragover'].forEach(n => zone.addEventListener(n, ev => {
      ev.preventDefault(); ev.stopPropagation();
      ev.dataTransfer.dropEffect = 'copy';
      zone.classList.add('border-white/40', 'bg-white/[0.06]');
    }));
    ['dragleave', 'drop'].forEach(n => zone.addEventListener(n, ev => {
      ev.preventDefault(); ev.stopPropagation();
      zone.classList.remove('border-white/40', 'bg-white/[0.06]');
    }));
    zone.addEventListener('drop', ev => {
      const f = ev.dataTransfer && ev.dataTransfer.files;
      if (f && f.length) importTextureFiles(f);
    });
    window.addEventListener('paste', ev => {
      if (modal.classList.contains('hidden')) return;
      const items = [...((ev.clipboardData && ev.clipboardData.files) || [])];
      if (items.length) { ev.preventDefault(); importTextureFiles(items); }
    });
  })();

  async function bindSlot(hex, texture, projectId) {
    const p = getActiveProject();
    // An explicit asset wins, so the library can paint something that is not
    // the asset open in the viewport. Without this the bind silently landed
    // on whatever happened to be open, under a colour it does not even have.
    const pid = projectId || (p && p.id);
    if (!pid) return;
    try {
      const r = await apiCall('/api/slots/bind', {
        method: 'POST', body: JSON.stringify({ projectId: pid, hex, texture }),
      });
      if (p && pid === p.id) {
        if (window.__meshCacheInvalidate) window.__meshCacheInvalidate(); // (2026.12.21-1) the bind rewrote this commit's payload
        state.slotInfo = r;
        renderSlots();
        await refreshPromptPreview();
        await rebuildStage();
      }
      toast(texture ? 'TEXTURE BOUND' : 'BACK TO FLAT COLOUR',
        texture ? `${hex} → ${texture}` : hex, 'ok');
    } catch (err) { toast('BIND FAILED', err.message, 'err'); }
  }

