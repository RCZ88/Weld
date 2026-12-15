/* =====================================================================
 * DesignBridge Studio - 37-palettes.js
 * REGION PALETTES - per-project colour variants.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * REGION PALETTES
   * A project is not one palette. The briefs name regions - Overgrown
   * Shelf, Ashen Foundry Basin - each with its own colours off the same
   * locked art style. A variant is a named style text; the active one is
   * layered onto the project lock, so a region overrides without having
   * to restate the whole style. Named colours inside it reach the prompt
   * as an explicit name -> hex table.
   * =================================================================== */
  function activeVariantLock() {
    const v = (state.palettes || []).find(x => x.active);
    if (!v) return '';
    return `REGION / VARIANT: ${v.name}\n` + (v.body || '');
  }

  /** Regions are workspace-wide, like the Style Lock they branch off: STRATA
   *  has an Overgrown Shelf and an Ashen Foundry Basin, and assets belong to
   *  one. Scoping them per asset would mean re-entering the same palette for
   *  every mob in a region. */
  const PALETTE_SCOPE = '';

  async function loadPalettes() {
    if (!API.LIVE) { state.palettes = []; renderPalettes(); return; }
    try {
      const r = await apiCall('/api/palettes', {
        method: 'POST', body: JSON.stringify({ projectId: PALETTE_SCOPE }),
      });
      state.palettes = r.palettes || [];
    } catch { state.palettes = []; }
    renderPalettes();
  }

  function renderPalettes() {
    const list = document.getElementById('palette-list');
    const count = document.getElementById('palette-count');
    if (!list) return;
    const rows = state.palettes || [];
    const act = rows.find(r => r.active);
    // (2026.12.15-2) THE SELECTION BRIDGE: a palette row offers to restyle
    // whatever is ticked, right where the palette lives - "applying the
    // palette" used to look dead because it only rode FUTURE prompts.
    const nSel = ((state.selection || []).length + (state.folderSelection || []).length);
    if (count) {
      count.textContent = rows.length
        ? (act ? `${act.name} active` : `${rows.length}, none active`)
        : 'none yet';
    }
    if (!rows.length) {
      list.innerHTML = `<div class="px-2.5 py-2 rounded-xl bg-black/30 border border-dashed border-white/[0.09] font-mono text-[10px] text-zinc-500 text-center">
        No regions yet — the Style Lock applies on its own.</div>`;
      return;
    }
    list.innerHTML = rows.map(v => {
      const chips = (v.colors || []).slice(0, 10).map(c =>
        `<span class="w-3 h-3 rounded-[3px] border border-white/20" style="background:${escapeHtml(c.hex)}" title="${escapeHtml(c.name)} ${escapeHtml(c.hex)}"></span>`).join('');
      const more = (v.colors || []).length > 10 ? `<span class="font-mono text-[9.5px] text-zinc-500">+${v.colors.length - 10}</span>` : '';
      return `<div class="px-2.5 py-2 rounded-xl border ${v.active ? 'border-emerald-400/50 bg-emerald-400/[0.07]' : 'border-white/[0.08] bg-black/30'} flex flex-col gap-1.5">
        <div class="flex items-center gap-1.5 min-w-0">
          <button class="font-mono text-[11px] font-semibold ${v.active ? 'text-emerald-200' : 'text-zinc-200 hover:text-white'} truncate text-left flex-1" data-pal-activate="${escapeHtml(v.id)}" title="${v.active ? 'Active' : 'Make this the active region'}">${escapeHtml(v.name)}</button>
          <span class="font-mono text-[9.5px] text-zinc-500 shrink-0">${(v.colors || []).length} colours${v.inherit ? '' : ' · standalone'}</span>
          <button class="p-0.5 rounded hover:bg-white/10 tactile-btn shrink-0" data-pal-edit="${escapeHtml(v.id)}" title="Edit"><span class="material-symbols-outlined text-[13px] text-zinc-400">edit</span></button>
          <button class="p-0.5 rounded hover:bg-white/10 tactile-btn shrink-0" data-pal-del="${escapeHtml(v.id)}" title="Delete"><span class="material-symbols-outlined text-[13px] text-zinc-500">delete</span></button>
        </div>
        <div class="flex items-center gap-1 flex-wrap">${chips}${more}</div>
        ${nSel ? `<button class="flex items-center justify-center gap-1.5 w-full py-1 rounded-lg bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/30 font-mono text-[9.5px] font-bold text-sky-200 tactile-btn" data-pal-restyle="${escapeHtml(v.id)}" title="Open the batch restyle round for the ticked assets with this region's palette as the style lock">
          <span class="material-symbols-outlined text-[12px]">palette</span>
          RESTYLE THE ${nSel} SELECTED WITH THIS</button>` : ''}
      </div>`;
    }).join('');

    list.querySelectorAll('[data-pal-activate]').forEach(b =>
      b.addEventListener('click', () => activatePalette(b.dataset.palActivate)));
    list.querySelectorAll('[data-pal-edit]').forEach(b =>
      b.addEventListener('click', () => editPalette(b.dataset.palEdit)));
    list.querySelectorAll('[data-pal-del]').forEach(b =>
      b.addEventListener('click', () => removePalette(b.dataset.palDel)));
    list.querySelectorAll('[data-pal-restyle]').forEach(b =>
      b.addEventListener('click', () => paletteRestyleSelection(b.dataset.palRestyle)));
  }

  /** The palette's own door into the batch round: tick assets, click the
   *  row's button, and the batch restyle opens with this region's body as
   *  the style lock - the "apply the palette to these" the operator asked
   *  for, on top of the prompt-level activation. */
  async function paletteRestyleSelection(id) {
    const v = (state.palettes || []).find(x => x.id === id);
    const scopeIds = ((state.folderSelection || []).length ? selectionWithFolders() : (state.selection || []).slice())
      .filter(pid => state.projects[pid]);
    if (!v || !scopeIds.length) return;
    await selBatchRestyle(scopeIds);
    const lock = document.getElementById('bw-lock');
    if (lock) {
      lock.value = `REGION / VARIANT: ${v.name}\n${v.body || ''}`;
      lock.dispatchEvent(new Event('input', { bubbles: true }));
    }
    toast('PALETTE IN THE ROUND', `${v.name} is the style lock for the restyle - COPY PROMPT, paste the reply, file it.`, 'ok');
  }

  async function activatePalette(id) {
    try {
      const r = await apiCall('/api/palettes/activate', {
        method: 'POST', body: JSON.stringify({ projectId: PALETTE_SCOPE, id }),
      });
      state.palettes = r.palettes || [];
      renderPalettes();
      await refreshPromptPreview();
      const v = state.palettes.find(x => x.active);
      // (2026.12.15-2) LOUD AND TRUE: activating a region rides every
      // engineered prompt from now on - it does not recolor what already
      // exists. That difference is the whole "applying the palette not
      // working" report, so the toast SAYS it and names the door that
      // does recolor things (the restyle round).
      if (v) {
        toast('REGION ACTIVE',
          `${v.name} — ${(v.colors || []).length} named colours ride every prompt from now on. ` +
          'It does not recolor existing revisions: tick assets and RESTYLE them with it, or run a prompt round.', 'ok');
      } else {
        toast('REGION OFF', 'Prompts fall back to the project Style Lock alone.', 'ok');
      }
    } catch (err) { toast('COULD NOT SWITCH', err.message, 'err'); }
  }

  async function editPalette(id) {
    const v = (state.palettes || []).find(x => x.id === id);
    if (!v) return;
    const body = await askText({
      title: `REGION — ${v.name}`,
      label: 'Palette and rules for this region',
      help: 'Name each colour, e.g.  shadow #22252A  — the names reach the AI as a table.',
      value: v.body || '', multiline: true,
    });
    if (body === null) return;
    await savePalette({ id, projectId: PALETTE_SCOPE, name: v.name, body, inherit: v.inherit });
  }

  async function removePalette(id) {
    const v = (state.palettes || []).find(x => x.id === id);
    if (!v) return;
    if (!await askConfirm({ title: 'DELETE REGION', danger: true,
      body: `Delete “${v.name}”? The Style Lock it branches off is not touched.`,
      confirmLabel: 'DELETE' })) return;
    try {
      const r = await apiCall('/api/palettes/delete', {
        method: 'POST', body: JSON.stringify({ projectId: PALETTE_SCOPE, id }),
      });
      state.palettes = r.palettes || [];
      renderPalettes();
      await refreshPromptPreview();
    } catch (err) { toast('DELETE FAILED', err.message, 'err'); }
  }

  async function savePalette(spec) {
    try {
      const r = await apiCall('/api/palettes/save', {
        method: 'POST', body: JSON.stringify({ ...spec, activate: !!spec.activate }),
      });
      state.palettes = r.palettes || [];
      renderPalettes();
      await refreshPromptPreview();
      const n = (state.palettes.find(x => x.id === r.id) || {}).colors || [];
      toast('REGION SAVED', `${spec.name} — ${n.length} named colour(s) found`, 'ok');
    } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
  }

  async function newPalette() {
    const name = await askText({
      title: 'NEW REGION', label: 'Region name',
      help: 'e.g. Overgrown Shelf, or Ashen Foundry Basin', value: '',
    });
    if (!name || !name.trim()) return;
    const body = await askText({
      title: `REGION — ${name.trim()}`,
      label: 'Palette and rules for this region',
      help: 'Name each colour, e.g.  shadow #22252A  — the names reach the AI as a table.',
      value: '', multiline: true,
    });
    if (body === null) return;
    await savePalette({ projectId: PALETTE_SCOPE, name: name.trim(), body, inherit: true, activate: true });
  }

  // ANIM only means something on a rigged track.
  document.getElementById('ctx-clips').addEventListener('change', () => refreshPromptPreview());
  document.getElementById('palette-new-btn').addEventListener('click', newPalette);
  document.getElementById('palette-off-btn').addEventListener('click', () => activatePalette(''));

