/* =====================================================================
 * DesignBridge Studio - 39-textures-slots.js
 * TEXTURE TARGETS AND MATERIAL SLOTS - per asset.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * TEXTURE TARGETS AND MATERIAL SLOTS
   * Not every texture is a block. The target decides what a correct
   * texture is - a cube face has to tile both ways, a prop wrap only
   * around, a model panel not at all - so it is a constraint in the
   * prompt rather than a label.
   *
   * And a model has many boxes but few distinct colours, while a prop is
   * one solid. Binding a texture to a COLOUR rather than to a part is
   * what makes "which part of the model" answerable: the colour is
   * already the material slot, and the region palette already names it.
   * =================================================================== */
  const TEX_TARGETS = [
    ['block', 'A BLOCK FACE', 'tiles both ways'],
    ['prop', 'A PROP SURFACE', 'tiles one way'],
    ['model', 'A MODEL PANEL', 'never repeats'],
  ];

  /** Both of these follow the open asset, so they load together. */
  async function loadAssetMeta() {
    // (2026.12.21-1) SEVEN CHAINED ROUNDS BECAME ONE WAVE. These reads
    // are independent - locks, blockshape + its check, texture intent,
    // slots, blockplan, combos - and the server is threaded, so paying
    // seven serial round trips on every asset open was pure latency.
    // Each keeps its own error containment; renderTexIntent/renderSlots
    // run once, after the wave.
    await Promise.allSettled([
      loadLocks(),
      loadBlockShape(),
      checkBlockShape(),
      loadTextureIntent(),
      loadSlots(),
      loadBlockPlan(),
      (async () => {
        // (2026.12.18-5) the open asset's animation combos ride the same
        // load: the SETUP card and the stage-bar chip repaint from them.
        if (typeof loadCombos === 'function') { try { await loadCombos(); } catch {} }
      })(),
    ]);
    renderTexIntent();
    renderSlots();
  }

  async function loadTextureIntent() {
    const p = getActiveProject();
    if (!p || !API.LIVE || resolvedTrack(p) !== 'texture') { state.texIntent = null; return; }
    try {
      const r = await apiCall('/api/texture/intent', {
        method: 'POST', body: JSON.stringify({ projectId: p.id }),
      });
      state.texIntent = r.intent || null;
    } catch { state.texIntent = null; }
  }

  // The texture list is a property of the workspace, not of whatever is
  // open, so it loads on its own: the library has to be browsable with no
  // asset selected at all.
  // Where textures are searched for. '' is the whole workspace; a path is
  // that folder and everything under it.
  let texScope = '';
  let texScopes = [];
  /** @param target the surface being painted, so `fits` means something.
   *  Without it every texture comes back marked as fitting, which is how
   *  "declared for block" stopped being visible at all. */
  async function loadTextureList(target) {
    if (!API.LIVE) { state.textureList = []; return; }
    const p = getActiveProject();
    const want = target
      || (texlibAsset && (texlibTargets.find(t => t.id === texlibAsset) || {}).kind)
      || (p ? resolvedTrack(p) : '');
    try {
      const t = await apiCall('/api/textures/usable', {
        method: 'POST', body: JSON.stringify({ scope: texScope, target: want }),
      });
      state.textureList = t.textures || [];
      texScopes = t.scopes || [];
    } catch { state.textureList = []; }
  }

  async function loadSlots() {
    await loadTextureList();
    const p = getActiveProject();
    if (!p || !API.LIVE || !['model', 'prop', 'structure'].includes(resolvedTrack(p))) {
      state.slotInfo = null; return;
    }
    try {
      const r = await apiCall('/api/slots', {
        method: 'POST', body: JSON.stringify({ projectId: p.id }),
      });
      state.slotInfo = r;
    } catch { state.slotInfo = null; }
  }

  function renderTexIntent() {
    const card = document.getElementById('texintent-card');
    if (!card) return;
    const it = state.texIntent;
    if (!it) { card.classList.add('hidden'); card.classList.remove('flex'); return; }
    card.classList.remove('hidden'); card.classList.add('flex');
    const row = document.getElementById('texintent-row');
    row.innerHTML = TEX_TARGETS.map(([id, label, hint]) => {
      const on = it.target === id;
      return `<button class="flex-1 px-2 py-1.5 rounded-xl font-mono text-[10px] font-semibold tactile-btn border text-left ${
        on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1]'
      }" data-textarget="${id}"><div>${label}</div><div class="${on ? 'text-zinc-700' : 'text-zinc-500'} font-normal">${hint}</div></button>`;
    }).join('');
    row.querySelectorAll('[data-textarget]').forEach(b =>
      b.addEventListener('click', () => setTexIntent({ target: b.dataset.textarget })));
    const wrapRow = document.getElementById('texintent-wrap-row');
    wrapRow.classList.toggle('hidden', it.target !== 'prop');
    wrapRow.classList.toggle('flex', it.target === 'prop');
    wrapRow.querySelectorAll('[data-texwrap]').forEach(b => {
      const on = (it.wrap || 'around') === b.dataset.texwrap;
      b.className = `px-2 py-1 rounded-full font-mono text-[10px] font-semibold tactile-btn border ${
        on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1]'}`;
      b.onclick = () => setTexIntent({ target: 'prop', wrap: b.dataset.texwrap });
    });
  }

  async function setTexIntent(patch) {
    const p = getActiveProject(); if (!p) return;
    const next = { ...(state.texIntent || {}), ...patch };
    try {
      const r = await apiCall('/api/texture/intent', {
        method: 'POST',
        body: JSON.stringify({ projectId: p.id, target: next.target, wrap: next.wrap || 'around' }),
      });
      state.texIntent = r.intent;
      renderTexIntent();
      await refreshPromptPreview();
      const t = TEX_TARGETS.find(x => x[0] === r.intent.target);
      toast('TEXTURE TARGET', t ? `${t[1]} — ${t[2]}` : r.intent.target, 'ok');
    } catch (err) { toast('COULD NOT SET', err.message, 'err'); }
  }

  function renderSlots() {
    const card = document.getElementById('slots-card');
    if (!card) return;
    const info = state.slotInfo;
    const slots = (info && info.slots) || [];
    if (!info || (!slots.length && !info.error)) {
      card.classList.add('hidden'); card.classList.remove('flex'); return;
    }
    card.classList.remove('hidden'); card.classList.add('flex');
    // (2026.12.16-6) THE CARD READS THE EFFECTIVE BINDINGS - what is
    // actually applying (asset's own, else the folder ladder, else the
    // studio) - not just the asset's own. A folder default used to read
    // as "flat colour" here while the stage textured away under it, and
    // the operator could not see what maps to which.
    const effective = (info.effectiveBindings || {});
    const own = (info.bindings || {});
    const sources = (info.bindingSources || {});
    const bound = Object.keys(effective).length;
    document.getElementById('slots-count').textContent = info.error
      ? '' : `${slots.length} colour(s), ${bound} textured`;
    const list = document.getElementById('slots-list');
    if (info.error) {
      list.innerHTML = `<div class="px-2.5 py-2 rounded-xl bg-black/30 border border-dashed border-white/[0.09] font-mono text-[10px] text-amber-300/90">${escapeHtml(info.error)}</div>`;
      return;
    }
    // Only textures declared for this kind of surface are offered.
    const want = info.kind === 'structure' ? 'block' : info.kind;
    // Every texture is offered, with the ones not drawn for this surface
    // marked rather than hidden. The default target is "block", so filtering
    // on it meant a workspace where nobody had set THIS TEXTURE IS FOR
    // offered nothing at all for a model and looked broken.
    // (2026.12.15-3) The pool follows the SOURCING scope (96-texbind.js):
    // the folder that sets texture_scope decides which textures may be
    // bound at all - the same closed set the prompts and the bindings
    // studio offer, so the AI and the operator see one catalogue.
    const pool = (typeof texturesInScope === 'function')
      ? texturesInScope(state.textureList || [])
      : (state.textureList || []);
    const natural = t => !t.intent || t.intent.target === want || t.intent.target === 'any';
    const usable = pool.slice().sort((a, b) => (natural(b) ? 0 : 1) - (natural(a) ? 0 : 1));
    // (2026.12.16-6) Bindings at scope level whose colour the model does
    // NOT wear are still the truth about what maps to what - show them as
    // unmatched rows so the "why isn't it applying" question has a visible
    // answer right on the card.
    const slotHexes = new Set(slots.map(sl => String(sl.hex).toUpperCase()));
    const unmatched = Object.keys(effective)
      .map(h => String(h).toUpperCase())
      .filter(h => !slotHexes.has(h));
    const drops = (state.mesh && state.mesh.slotDrops) || [];
    list.innerHTML = slots.map(sl => {
      const hexU = String(sl.hex).toUpperCase();
      const tex = effective[sl.hex] || effective[hexU] || '';
      const src = sources[hexU] || (tex ? 'a scope' : '');
      const ownOverride = own[sl.hex] || own[hexU] || '';
      const opts = ['<option value="">— flat colour —</option>'].concat(
        usable.map(t => `<option value="${escapeHtml(t.name)}"${t.name === ownOverride ? ' selected' : ''}>`
          + `${escapeHtml(t.name)}${natural(t) ? '' : ' (for ' + escapeHtml((t.intent && t.intent.target) || 'block') + ')'}</option>`)).join('');
      const srcChip = tex
        ? `<span class="px-1.5 py-px rounded-md border font-mono text-[8px] whitespace-nowrap shrink-0 ${src === 'this asset' ? 'bg-emerald-400/10 border-emerald-400/25 text-emerald-300' : 'bg-sky-400/10 border-sky-400/25 text-sky-300'}" title="Where this binding comes from: ${escapeHtml(src)}">${src === 'this asset' ? 'OWN' : escapeHtml(src).toUpperCase()}</span>`
        : '';
      return `<div class="px-2.5 py-2 rounded-xl border ${tex ? 'border-emerald-400/40 bg-emerald-400/[0.05]' : 'border-white/[0.08] bg-black/30'} flex items-center gap-2 min-w-0">
        <span class="w-4 h-4 rounded border border-white/25 shrink-0" style="background:${escapeHtml(sl.hex)}" title="${escapeHtml(sl.hex)}"></span>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[10.5px] text-zinc-200 truncate">${escapeHtml(sl.name || sl.hex)}</div>
          <div class="font-mono text-[9px] text-zinc-500 truncate">x${sl.count}${sl.where && sl.where.length ? ' · ' + escapeHtml(sl.where.slice(0, 2).join(', ')) : ''}</div>
        </div>
        ${tex ? `<span class="font-mono text-[9px] text-emerald-200 truncate max-w-[90px] shrink-0" title="${escapeHtml(tex)}">${escapeHtml(tex)}</span>` : ''}
        ${srcChip}
        ${tex ? `<img class="w-5 h-5 rounded border border-white/25 shrink-0" style="image-rendering:pixelated" src="${escapeHtml(API.BASE)}${escapeHtml(texUrl(tex))}" alt="${escapeHtml(tex)}" title="${escapeHtml(tex)}"/>` : ''}
        <select class="bg-black/50 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200 max-w-[112px] shrink-0" data-slot-hex="${escapeHtml(sl.hex)}" title="Set THIS asset's own binding (empty = flat, inheriting the scope default above)">${opts}</select>
      </div>`;
    }).join('')
      + (unmatched.length ? `
        <div class="px-2.5 py-2 rounded-xl bg-amber-400/[0.05] border border-amber-400/25 flex flex-col gap-1">
          <div class="font-mono text-[9px] font-bold text-amber-300">${unmatched.length} BINDING(S) MATCH NO COLOUR ON THIS ASSET</div>
          ${unmatched.map(h => `<div class="font-mono text-[9px] text-amber-200/90 truncate">${escapeHtml(h)} → ${escapeHtml(effective[h] || effective[String(h).toUpperCase()] || '?')} <span class="text-zinc-500">(this model does not wear that colour)</span></div>`).join('')}
          <div class="font-mono text-[8.5px] text-zinc-500 leading-snug">These apply the moment a box carries the colour - or bind a colour from the rows above instead.</div>
        </div>` : '')
      + (drops.length ? `
        <div class="px-2.5 py-2 rounded-xl bg-red-400/[0.06] border border-red-400/25 flex flex-col gap-1">
          <div class="font-mono text-[9px] font-bold text-red-300">${drops.length} BINDING(S) POINT AT A MISSING TEXTURE</div>
          ${drops.map(d => `<div class="font-mono text-[9px] text-red-200/90 truncate">${escapeHtml(d.hex)} → '${escapeHtml(d.name)}' <span class="text-zinc-500">- ${escapeHtml(d.reason || 'no texture with this name')}</span></div>`).join('')}
        </div>` : '')
      + (usable.length ? '' : `<div class="font-mono text-[9.5px] text-zinc-500 px-1">No textures for ${escapeHtml(want)} yet — open LIBRARY to import your own PNG, or author one and set THIS TEXTURE IS FOR.</div>`);
    list.querySelectorAll('[data-slot-hex]').forEach(sel =>
      sel.addEventListener('change', () => bindSlot(sel.dataset.slotHex, sel.value)));
  }

