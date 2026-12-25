/* =====================================================================
 * DesignBridge Studio - 98-prompt-panel.js
 * THE MANUAL PACKER - many reference manuals, ONE prompt, one way.
 *
 * (2026.12.16-3) Every other prompt surface in this studio is a round
 * trip: copy a prompt, the AI answers, the answer goes back through a
 * paste door. This panel is the other kind the operator asked for: a
 * SEPARATE panel (not the left slab's edit loop, not the input
 * cassette) where manuals are TICKED - model grammar, texture recipes,
 * animations, styles, world ops, moving items - and combined into ONE
 * prompt to paste into an AI chat that already has the context. The
 * studio expects NOTHING back: there is no reply box, no door, no
 * paste target. Pure instruction out.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* The panel's whole state. Manuals and their sizes come from the
   * server (the registry lives there, with every other prompt); the
   * picked set, the note and the customization blocks survive a
   * reload via localStorage, because a packing session is not a
   * per-asset thing - it is a standing selection you adjust and
   * re-copy.
   *
   * (2026.12.21-3) THE NEUTRAL-CUSTOMIZABLE CONTRACT: refer (asset
   * names whose real heads ride a WHAT TO REFER TO block) and folder
   * (one folder whose asset list rides a FOLDER CONTEXT block) are
   * OPT-IN. Empty both + no note = the same context-free reference
   * prompt the packer always built. Saved selections (presets) keep
   * the whole customized state under a name. */
  const PACKER = {
    manuals: [],            // the registry, in server display order
    groups: [],
    picked: new Set(),
    query: '',
    built: null,            // last /api/manuals/build reply
    previewOpen: false,
    loaded: false,
    refer: [],              // asset names to refer to ("what to refer to")
    folder: '',             // the folder-scope context block
  };

  const PACKER_LS_KEY = 'designbridge.manualpacker';
  const PACKER_PRESETS_KEY = 'designbridge.manualpacker.presets';

  function packerPresetsAll() {
    try {
      const got = JSON.parse(localStorage.getItem(PACKER_PRESETS_KEY) || '[]');
      return Array.isArray(got) ? got.filter(x => x && x.name) : [];
    } catch { return []; }
  }

  function packerPresetsWrite(list) {
    try { localStorage.setItem(PACKER_PRESETS_KEY, JSON.stringify(list.slice(0, 24))); } catch {}
  }

  function packerLoadSaved() {
    try {
      const s = JSON.parse(localStorage.getItem(PACKER_LS_KEY) || '{}');
      (s.ids || []).forEach(id => PACKER.picked.add(id));
      if (typeof s.note === 'string') {
        const ta = document.getElementById('manual-packer-note');
        if (ta) ta.value = s.note;
      }
      PACKER.refer = Array.isArray(s.refer) ? s.refer.filter(x => typeof x === 'string') : [];
      PACKER.folder = typeof s.folder === 'string' ? s.folder : '';
    } catch {}
  }

  function packerSave() {
    try {
      const ta = document.getElementById('manual-packer-note');
      localStorage.setItem(PACKER_LS_KEY, JSON.stringify({
        ids: [...PACKER.picked],
        note: ta ? ta.value : '',
        refer: PACKER.refer,
        folder: PACKER.folder,
      }));
    } catch {}
  }

  /* ------------------------------------------------------------------
   * THE LIST - grouped, searchable, tickable.
   *
   * Search matches title + blurb + keywords + id, so "move" and
   * "moving" find the moving manual (the gap this round exists to
   * close: the cut/copy-by-JSON feature used to be unfindable by
   * those words anywhere in the prompt surfaces).
   * ------------------------------------------------------------------ */
  function packerMatches(m) {
    const q = PACKER.query;
    if (!q) return true;
    return (m.title + ' ' + m.blurb + ' ' + m.keywords + ' ' + m.id)
      .toLowerCase().includes(q);
  }

  function packerRenderList() {
    const host = document.getElementById('manual-packer-list');
    if (!host) return;
    const visible = PACKER.manuals.filter(packerMatches);
    let html = '';
    for (const g of PACKER.groups) {
      const rows = visible.filter(m => m.group === g);
      if (!rows.length) continue;
      const allOn = rows.every(m => PACKER.picked.has(m.id));
      const someOn = rows.some(m => PACKER.picked.has(m.id));
      html += `
        <div class="flex items-center gap-2 pt-1">
          <span class="font-mono text-[10px] font-semibold text-zinc-500 uppercase tracking-widest border-b border-white/[0.07] flex-1">${escapeHtml(g)}</span>
          <button class="px-2 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn ${
            allOn ? 'bg-white text-zinc-950 border-white'
                  : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'}"
            data-packer-group="${escapeHtml(g)}" data-packer-want="${allOn ? 'none' : 'all'}"
            title="Tick or untick every manual in this group">${allOn ? 'NONE' : 'ALL'}</button>
        </div>`;
      html += rows.map(m => {
        const on = PACKER.picked.has(m.id);
        return `
        <label class="p-3 rounded-2xl flex items-start gap-2.5 cursor-pointer border transition-colors ${
          on ? 'bg-violet-400/[0.16] border-violet-300/60 ring-1 ring-violet-300/30'
             : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]'}" data-packer-row="${m.id}">
          <span class="w-4 h-4 mt-0.5 rounded-md border flex items-center justify-center shrink-0 ${
            on ? 'bg-violet-400 border-violet-200 shadow-[0_0_8px_rgba(167,139,250,0.55)]' : 'border-white/25 bg-black/30'}">
            ${on ? '<span class="material-symbols-outlined text-[12px] text-black leading-none">check</span>' : ''}
          </span>
          <input type="checkbox" class="hidden" data-packer-check="${m.id}" ${on ? 'checked' : ''} />
          <span class="flex flex-col gap-0.5 min-w-0">
            <span class="flex items-center gap-2 min-w-0">
              <span class="font-mono text-[11px] font-semibold ${on ? 'text-violet-100' : 'text-zinc-100'} uppercase tracking-wide truncate">${escapeHtml(m.title)}</span>
              ${on ? '<span class="font-mono text-[8px] font-bold px-1.5 py-0.5 rounded-full bg-violet-400/90 text-black shrink-0">IN THE PROMPT</span>' : ''}
              <span class="font-mono text-[9px] text-zinc-500 shrink-0">${(m.chars || 0).toLocaleString()} chars</span>
            </span>
            <span class="font-mono text-[10px] ${on ? 'text-violet-200/80' : 'text-zinc-400'} leading-snug">${escapeHtml(m.blurb)}</span>
          </span>
        </label>`;
      }).join('');
    }
    host.innerHTML = html
      || `<div class="p-3 text-center font-mono text-[10.5px] text-zinc-500">No manual matches "${escapeHtml(PACKER.query)}" — try: move, texture, animation, styles, world</div>`;

    host.querySelectorAll('[data-packer-check]').forEach(cb =>
      cb.addEventListener('change', () => packerToggle(cb.dataset.packerCheck, cb.checked)));
    // The label IS the card; a click anywhere on it toggles. The hidden
    // checkbox above handles it natively, but the group buttons need
    // their own wiring.
    host.querySelectorAll('[data-packer-group]').forEach(btn =>
      btn.addEventListener('click', () => {
        const g = btn.dataset.packerGroup;
        const want = btn.dataset.packerWant === 'all';
        PACKER.manuals.filter(m => m.group === g).forEach(m =>
          want ? PACKER.picked.add(m.id) : PACKER.picked.delete(m.id));
        packerRenderPresetRow();
        packerRenderList();
        packerRebuild();
      }));
  }

  function packerToggle(id, on) {
    if (on) PACKER.picked.add(id);
    else PACKER.picked.delete(id);
    // Repaint just the affected row's classes instead of the whole list,
    // so ticking does not yank the scroll position out from under the
    // cursor (the lesson of the 12.16-2 clip-picker round).
    const row = document.querySelector(`[data-packer-row="${id}"]`);
    if (row) {
      const onNow = PACKER.picked.has(id);
      row.className = `p-3 rounded-2xl flex items-start gap-2.5 cursor-pointer border transition-colors ${
        onNow ? 'bg-violet-400/[0.16] border-violet-300/60 ring-1 ring-violet-300/30'
              : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]'}`;
      const box = row.querySelector('span.w-4');
      if (box) {
        box.className = `w-4 h-4 mt-0.5 rounded-md border flex items-center justify-center shrink-0 ${
          onNow ? 'bg-violet-400 border-violet-200 shadow-[0_0_8px_rgba(167,139,250,0.55)]' : 'border-white/25 bg-black/30'}`;
        box.innerHTML = onNow
          ? '<span class="material-symbols-outlined text-[12px] text-black leading-none">check</span>' : '';
      }
      // the IN THE PROMPT chip rides with the tick - repaint the title row
      const titleRow = row.querySelector('span.flex > span.flex');
      if (titleRow) {
        const title = titleRow.querySelector('span.font-semibold');
        const sizeChip = titleRow.querySelector('span.text-zinc-500');
        const hadChip = !!titleRow.querySelector('span.px-1\\.5');
        if (title) title.className = `font-mono text-[11px] font-semibold ${
          onNow ? 'text-violet-100' : 'text-zinc-100'} uppercase tracking-wide truncate`;
        if (onNow && !hadChip && sizeChip) {
          const chip = document.createElement('span');
          chip.className = 'font-mono text-[8px] font-bold px-1.5 py-0.5 rounded-full bg-violet-400/90 text-black shrink-0';
          chip.textContent = 'IN THE PROMPT';
          titleRow.insertBefore(chip, sizeChip);
        } else if (!onNow && hadChip) {
          titleRow.querySelector('span.px-1\\.5').remove();
        }
      }
      const blurb = row.querySelector('span.leading-snug');
      if (blurb) blurb.className = `font-mono text-[10px] ${
        onNow ? 'text-violet-200/80' : 'text-zinc-400'} leading-snug`;
      const cb = row.querySelector('[data-packer-check]');
      if (cb) cb.checked = onNow;
    }
    packerRenderPresetRow();
    packerSave();
    packerRebuild();
  }

  /* ------------------------------------------------------------------
   * THE BUILD - the server is the assembler (one copy of the grammar
   * lives there), the panel only asks and reports the honest size.
   * ------------------------------------------------------------------ */
  let packerBuildTimer = null;

  function packerRebuild() {
    packerSave();
    clearTimeout(packerBuildTimer);
    packerBuildTimer = setTimeout(packerBuildNow, 250);
  }

  async function packerBuildNow() {
    const count = document.getElementById('manual-packer-count');
    const ids = [...PACKER.picked];
    if (!ids.length) {
      PACKER.built = null;
      if (count) count.textContent = 'tick at least one manual';
      const pre = document.getElementById('manual-packer-preview');
      if (pre && PACKER.previewOpen) pre.textContent = '(nothing ticked yet)';
      return;
    }
    if (!requireServer()) return;
    const note = (document.getElementById('manual-packer-note') || {}).value || '';
    if (count) count.textContent = 'BUILDING…';
    try {
      const r = await apiCall('/api/manuals/build', {
        method: 'POST', body: JSON.stringify({ ids, note,
          refer: PACKER.refer, folder: PACKER.folder }),
      });
      PACKER.built = r;
      if (count) {
        count.textContent = `${(r.sections || []).length} section(s) · `
          + `${(r.chars || 0).toLocaleString()} chars · ~${(r.tokens || 0).toLocaleString()} tokens`;
      }
      const pre = document.getElementById('manual-packer-preview');
      if (pre && PACKER.previewOpen) pre.textContent = r.prompt || '';
    } catch (err) {
      if (count) count.textContent = 'build failed: ' + err.message;
    }
  }

  /* ------------------------------------------------------------------
   * (2026.12.21-3) THE CUSTOMIZE SURFACES - refer chips, the folder
   * select, the saved selections, and CLEAR ALL. All four touch
   * PACKER state, save, and rebuild the prompt.
   * ------------------------------------------------------------------ */
  function packerLibraryNames() {
    const projects = (state && state.projects) || {};
    return Object.values(projects).map(p => p && p.name).filter(Boolean)
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  }

  function packerFillScopeControls() {
    const list = document.getElementById('manual-packer-refer-list');
    if (list) {
      list.innerHTML = packerLibraryNames()
        .map(n => `<option value="${escapeHtml(n)}"></option>`).join('');
    }
    const sel = document.getElementById('manual-packer-folder');
    if (sel) {
      const folders = [...new Set(Object.values((state && state.projects) || {})
        .map(p => p && p.folder).filter(Boolean))].sort();
      const cur = PACKER.folder;
      sel.innerHTML = `<option value="">(none — neutral, no workspace context)</option>`
        + folders.map(f => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join('');
      sel.value = folders.includes(cur) ? cur : '';
      if (cur && !folders.includes(cur)) PACKER.folder = '';
    }
    packerRenderRefer();
    packerRenderPresets();
  }

  function packerRenderRefer() {
    const host = document.getElementById('manual-packer-refer-chips');
    if (!host) return;
    if (!PACKER.refer.length) {
      host.innerHTML = `<span class="font-mono text-[8.5px] text-zinc-600">nothing picked — the prompt stays neutral about your assets</span>`;
      return;
    }
    host.innerHTML = PACKER.refer.map(n => `
      <span class="flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-violet-400/15 border border-violet-400/30 font-mono text-[9.5px] text-violet-100 shrink-0">
        ${escapeHtml(n)}
        <button class="w-4 h-4 rounded-full hover:bg-violet-400/30 flex items-center justify-center text-violet-200/70 hover:text-white tactile-btn" data-packer-refer-x="${escapeHtml(n)}" title="Remove this referent">
          <span class="material-symbols-outlined text-[11px] leading-none">close</span>
        </button>
      </span>`).join('');
    host.querySelectorAll('[data-packer-refer-x]').forEach(b =>
      b.addEventListener('click', () => {
        PACKER.refer = PACKER.refer.filter(x => x !== b.dataset.packerReferX);
        packerRenderRefer(); packerSave(); packerRebuild();
      }));
  }

  function packerAddRefer() {
    const inp = document.getElementById('manual-packer-refer-in');
    if (!inp) return;
    const raw = (inp.value || '').trim();
    if (!raw) return;
    const known = packerLibraryNames();
    const hit = known.find(n => n.toLowerCase() === raw.toLowerCase())
      || known.find(n => n.toLowerCase().includes(raw.toLowerCase()));
    if (!hit) {
      toast('NO SUCH ASSET',
        `Nothing in the library matches "${raw}" - pick one from the list as you type.`, 'warn');
      return;
    }
    if (!PACKER.refer.includes(hit)) PACKER.refer.push(hit);
    inp.value = '';
    packerRenderRefer(); packerSave(); packerRebuild();
  }

  function packerPresetSnapshot() {
    const ta = document.getElementById('manual-packer-note');
    return { ids: [...PACKER.picked], note: ta ? ta.value : '',
             refer: [...PACKER.refer], folder: PACKER.folder };
  }

  function packerApplySnapshot(s) {
    const live = new Set(PACKER.manuals.map(m => m.id));
    PACKER.picked = new Set((s.ids || []).filter(id => live.has(id)));
    PACKER.refer = Array.isArray(s.refer) ? [...s.refer] : [];
    PACKER.folder = typeof s.folder === 'string' ? s.folder : '';
    const ta = document.getElementById('manual-packer-note');
    if (ta) ta.value = typeof s.note === 'string' ? s.note : '';
    packerFillScopeControls();
    packerRenderList();
    packerRenderPresetRow();
    packerSave();
    packerRebuild();
  }

  function packerRenderPresets() {
    const host = document.getElementById('manual-packer-presets');
    if (!host) return;
    const list = packerPresetsAll();
    if (!list.length) {
      host.innerHTML = `<span class="font-mono text-[8.5px] text-zinc-600">none yet — tick your manuals, customize, and SAVE CURRENT AS…</span>`;
      return;
    }
    host.innerHTML = list.map(p => `
      <span class="flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-violet-400/15 border border-violet-400/30 shrink-0" title="${escapeHtml(p.name)} — ${(p.ids || []).length} manual(s)${(p.refer || []).length ? ` · refers to ${(p.refer || []).length}` : ''}${p.folder ? ` · scope ${p.folder}` : ''}">
        <button class="font-mono text-[9.5px] font-semibold text-violet-100 tactile-btn" data-packer-preset="${escapeHtml(p.name)}">${escapeHtml(p.name)}</button>
        <button class="w-4 h-4 rounded-full hover:bg-violet-400/30 flex items-center justify-center text-violet-200/70 hover:text-white tactile-btn" data-packer-preset-x="${escapeHtml(p.name)}" title="Forget this selection">
          <span class="material-symbols-outlined text-[11px] leading-none">close</span>
        </button>
      </span>`).join('');
    host.querySelectorAll('[data-packer-preset]').forEach(b =>
      b.addEventListener('click', () => {
        const p = packerPresetsAll().find(x => x.name === b.dataset.packerPreset);
        if (p) {
          packerApplySnapshot(p);
          toast('SELECTION LOADED', `"${p.name}" — the ticks and every customization block.`, 'ok');
        }
      }));
    host.querySelectorAll('[data-packer-preset-x]').forEach(b =>
      b.addEventListener('click', () => {
        packerPresetsWrite(packerPresetsAll().filter(x => x.name !== b.dataset.packerPresetX));
        packerRenderPresets();
      }));
  }

  function packerSavePreset() {
    const inp = document.getElementById('manual-packer-preset-name');
    const name = (inp && inp.value || '').trim();
    if (!name) {
      toast('NAME IT FIRST', 'Type a name for this selection, then SAVE CURRENT AS….', 'warn');
      return;
    }
    const list = packerPresetsAll().filter(x => x.name !== name);
    list.unshift({ name, ...packerPresetSnapshot() });
    packerPresetsWrite(list);
    if (inp) inp.value = '';
    packerRenderPresets();
    toast('SELECTION SAVED',
      `"${name}" — the ticks, the note, the referents and the folder scope. One click loads it back.`, 'ok');
  }

  function packerClearAll() {
    PACKER.picked.clear();
    PACKER.refer = [];
    PACKER.folder = '';
    const ta = document.getElementById('manual-packer-note');
    if (ta) ta.value = '';
    packerFillScopeControls();
    packerRenderList();
    packerRenderPresetRow();
    packerSave();
    packerRebuild();
    toast('CLEARED — NEUTRAL',
      'No manuals ticked, every customization empty. The next copy is exactly what you tick.', 'ok');
  }

  /* ------------------------------------------------------------------
   * (2026.12.23-7) THE COMPLETE PROMPT - the one-click everything row.
   * The operator's words: "also make one prompt that gives a new AI all
   * the context about all of the syntaxes of like the general model and
   * like one where it's the most complete with all of the formats and
   * shit for not just the model types and shit but also like the common
   * actions too." -> one button ticks EVERY manual (every grammar +
   * every common action, the new SEQUENCES manual included), the
   * preview and the honest char/token count update through the same
   * /api/manuals/build door, and the same COPY flow ships it.
   *
   * THE NEUTRAL-SELECTION LAW (2026.12.21-3) rides here too: ticking
   * everything changes ONLY the manual ticks - the note, the referents
   * and the folder scope stay exactly as the operator left them.
   * CLEAR THE TICKS is the symmetric way out: it unticks every manual
   * and touches nothing else either. The row is injected from here
   * because index.html is not this round's file to touch; it sits at
   * the top of the packer, above SAVED SELECTIONS.
   * ------------------------------------------------------------------ */
  function packerEverythingRow() {
    let row = document.getElementById('manual-packer-everything');
    if (row) return row;
    const anchor = document.getElementById('manual-packer-presets');
    const strip = anchor && anchor.parentElement;   // SAVED SELECTIONS strip
    const host = strip && strip.parentElement;
    if (!host) return null;
    row = document.createElement('div');
    row.id = 'manual-packer-everything';
    row.className = 'flex items-center gap-2 flex-wrap p-2.5 rounded-xl bg-violet-400/[0.07] border border-violet-400/30';
    row.innerHTML = `
      <span class="material-symbols-outlined text-[15px] text-violet-300 shrink-0">all_inclusive</span>
      <button id="manual-packer-everything-btn" class="px-3.5 py-1.5 rounded-full bg-violet-400/90 hover:bg-violet-300 font-mono text-[10px] font-bold text-black tactile-btn shrink-0">THE COMPLETE PROMPT</button>
      <button id="manual-packer-clear-ticks" class="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-300 tactile-btn shrink-0" title="Untick every manual - the note, the referents and the folder scope are NOT touched (the CLEAR ALL button below empties those too)">CLEAR THE TICKS</button>
      <span class="font-mono text-[8.5px] text-zinc-500 leading-snug flex-1 min-w-[160px]">every grammar + every action in ONE prompt; ticking changes only the manual ticks, never the customize blocks</span>`;
    host.insertBefore(row, strip);
    row.querySelector('#manual-packer-everything-btn')
      .addEventListener('click', packerTickAll);
    row.querySelector('#manual-packer-clear-ticks')
      .addEventListener('click', packerClearTicks);
    return row;
  }

  function packerRenderPresetRow() {
    const btn = document.getElementById('manual-packer-everything-btn');
    if (!btn) return;
    const total = PACKER.manuals.length;
    const allOn = total > 0 && PACKER.manuals.every(m => PACKER.picked.has(m.id));
    // The button REFLECTS the live selection: when everything is
    // ticked it says so; when anything is missing its label says what
    // clicking it will do - tick every grammar + every action.
    btn.textContent = allOn
      ? `THE COMPLETE PROMPT — ALL ${total} SECTIONS TICKED`
      : `THE COMPLETE PROMPT — TICK EVERY GRAMMAR + EVERY ACTION (${total} SECTIONS)`;
    btn.className = `px-3.5 py-1.5 rounded-full font-mono text-[10px] font-bold text-black tactile-btn shrink-0 ${
      allOn ? 'bg-emerald-400/90 hover:bg-emerald-300' : 'bg-violet-400/90 hover:bg-violet-300'}`;
    btn.title = allOn
      ? `Every manual is ticked - the combined prompt below is the complete one. COPY THE COMBINED PROMPT ships it.`
      : `Tick every manual (${total} sections, the sequences one included) so one COPY carries the whole studio.`;
    const clr = document.getElementById('manual-packer-clear-ticks');
    if (clr) {
      const none = !PACKER.picked.size;
      clr.disabled = none;
      clr.className = `px-2.5 py-1 rounded-full border font-mono text-[9.5px] font-semibold text-zinc-300 tactile-btn shrink-0 ${
        none ? 'bg-white/[0.02] border-white/[0.06] text-zinc-600 opacity-50 cursor-not-allowed'
            : 'bg-white/[0.06] hover:bg-white/[0.14] border-white/10'}`;
    }
  }

  function packerTickAll() {
    if (!PACKER.manuals.length) return;      // registry not loaded yet
    const before = PACKER.picked.size;
    // NEUTRAL LAW: only the ticks move. The note textarea, PACKER.refer
    // and PACKER.folder are deliberately not read or written here.
    PACKER.manuals.forEach(m => PACKER.picked.add(m.id));
    packerRenderList();
    packerRenderPresetRow();
    packerSave();
    packerRebuild();
    if (PACKER.picked.size !== before) {
      toast('EVERYTHING TICKED',
        `${PACKER.picked.size} sections - every grammar and every action. Your note, referents and folder scope are untouched. COPY THE COMBINED PROMPT ships it.`, 'ok');
    }
  }

  function packerClearTicks() {
    if (!PACKER.picked.size) return;
    PACKER.picked.clear();                    // ticks only - nothing else
    packerRenderList();
    packerRenderPresetRow();
    packerSave();
    packerRebuild();
    toast('TICKS CLEARED',
      'Every manual unticked - your note, referents and folder scope are untouched.', 'ok');
  }

  /* ------------------------------------------------------------------
   * (2026.12.23-8) THE PROMPT LIBRARY DOOR - the one button on this
   * PROMPTS page the operator asked for, verbatim: "i should be able
   * to see all of the prompts. so like one button on the prompts page
   * allow me to see like just a library of prompts. not to be copied
   * just for me to check them." It rides right under the Manual
   * Packer's own door (the packer COMBINES manuals to copy out; the
   * library is the read-only catalogue of everything, copy-free), and
   * it opens the modal ui/js/123-prompt-library.js owns. Injected
   * from here because index.html is not this round's file to touch;
   * idempotent, and it simply does not appear if the page's card is
   * missing.
   * ------------------------------------------------------------------ */
  function promptLibraryDoor() {
    const existing = document.getElementById('prompt-library-door');
    if (existing) return existing;
    const door = document.getElementById('open-manual-packer-btn');
    const card = door && door.parentElement;   // the packer's violet card
    if (!card) return null;
    const btn = document.createElement('button');
    btn.id = 'prompt-library-door';
    btn.className = 'w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[11px] font-bold text-zinc-100 tactile-btn';
    btn.title = 'Open the read-only catalogue of every prompt the studio can produce - nothing is copied from it';
    btn.innerHTML = `
      <span class="material-symbols-outlined text-[13px]">menu_book</span>
      <span>PROMPT LIBRARY — see every prompt (read-only)</span>`;
    btn.addEventListener('click', () => {
      if (typeof window.openPromptLibrary === 'function') {
        window.openPromptLibrary();
      } else {
        toast('LIBRARY NOT LOADED',
          'The prompt library script (123-prompt-library.js) is not in the load chain yet - it arrives with this round\'s wiring.', 'warn');
      }
    });
    card.appendChild(btn);
    return btn;
  }

  /* ------------------------------------------------------------------
   * THE PANEL - open, close, copy. Opened from the PROMPTS tab door,
   * the prompt shelf's row, and the command palette; never from inside
   * the left slab's build loop, which is the separation the operator
   * asked for.
   * ------------------------------------------------------------------ */
  function openManualPacker() {
    const modal = document.getElementById('manual-packer-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    setTimeout(() => {
      const s = document.getElementById('manual-packer-search');
      if (s) s.focus();
    }, 40);
    if (!PACKER.loaded) packerLoad();
    else { packerFillScopeControls(); packerBuildNow(); }
  }

  function closeManualPacker() {
    const modal = document.getElementById('manual-packer-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  async function packerLoad() {
    if (!requireServer()) return;
    try {
      // GET: the registry is read-only (the assembler is the POST door).
      const r = await apiCall('/api/manuals');
      PACKER.manuals = r.manuals || [];
      PACKER.groups = r.groups || [];
      PACKER.loaded = true;
      // Drop saved picks that no longer exist (a manual renamed in a
      // later round must not sit invisibly ticked).
      const live = new Set(PACKER.manuals.map(m => m.id));
      [...PACKER.picked].forEach(id => { if (!live.has(id)) PACKER.picked.delete(id); });
      packerEverythingRow();
      packerRenderPresetRow();
      packerRenderList();
      packerFillScopeControls();
      packerBuildNow();
    } catch (err) {
      toast('MANUALS UNAVAILABLE', err.message, 'err');
    }
  }

  (function wireManualPacker() {
    const on = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };
    on('open-manual-packer-btn', openManualPacker);
    on('manual-packer-close', closeManualPacker);

    const modal = document.getElementById('manual-packer-modal');
    if (modal) {
      modal.addEventListener('click', e => { if (e.target === modal) closeManualPacker(); });
      // Esc closes - the panel is a reader's surface, not a terminal.
      window.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        const m = document.getElementById('manual-packer-modal');
        if (m && !m.classList.contains('hidden')) closeManualPacker();
      });
    }

    const search = document.getElementById('manual-packer-search');
    if (search) {
      let t = null;
      search.addEventListener('input', () => {
        clearTimeout(t);
        t = setTimeout(() => {
          PACKER.query = search.value.trim().toLowerCase();
          packerRenderList();
        }, 120);
      });
    }

    const note = document.getElementById('manual-packer-note');
    if (note) note.addEventListener('input', packerRebuild);

    // (2026.12.21-3) the customize surfaces
    const refAdd = document.getElementById('manual-packer-refer-add');
    if (refAdd) refAdd.addEventListener('click', packerAddRefer);
    const refIn = document.getElementById('manual-packer-refer-in');
    if (refIn) refIn.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); packerAddRefer(); }
    });
    const folderSel = document.getElementById('manual-packer-folder');
    if (folderSel) folderSel.addEventListener('change', () => {
      PACKER.folder = folderSel.value || '';
      packerSave(); packerRebuild();
    });
    const presetSave = document.getElementById('manual-packer-preset-save');
    if (presetSave) presetSave.addEventListener('click', packerSavePreset);
    const clearAll = document.getElementById('manual-packer-clear-all');
    if (clearAll) clearAll.addEventListener('click', packerClearAll);

    on('manual-packer-read', () => {
      const pre = document.getElementById('manual-packer-preview');
      const btn = document.getElementById('manual-packer-read');
      if (!pre) return;
      PACKER.previewOpen = !PACKER.previewOpen;
      if (PACKER.previewOpen) {
        pre.textContent = (PACKER.built && PACKER.built.prompt)
          || '(nothing built yet - tick a manual)';
        pre.classList.remove('hidden');
        if (btn) btn.textContent = 'HIDE THE PROMPT';
      } else {
        pre.classList.add('hidden');
        if (btn) btn.textContent = 'READ THE PROMPT';
      }
    });

    on('manual-packer-copy', async e => {
      if (!PACKER.picked.size) {
        toast('NOTHING TICKED', 'Tick at least one manual first.', 'warn');
        return;
      }
      try {
        const btn = e.currentTarget;
        // The build may be stale (a tick landed inside the debounce
        // window); ask fresh so the clipboard always matches the ticks.
        const ids = [...PACKER.picked];
        const noteTxt = (document.getElementById('manual-packer-note') || {}).value || '';
        const r = await withBusy('PACKING THE MANUALS…', () =>
          apiCall('/api/manuals/build', {
            method: 'POST', body: JSON.stringify({ ids, note: noteTxt,
              refer: PACKER.refer, folder: PACKER.folder }) }));
        PACKER.built = r;
        await copyTextRobust(r.prompt || '');
        btn.classList.add('bg-emerald-400/90');
        setTimeout(() => btn.classList.remove('bg-emerald-400/90'), 700);
        const count = document.getElementById('manual-packer-count');
        if (count) count.textContent = `${(r.sections || []).length} section(s) · `
          + `${(r.chars || 0).toLocaleString()} chars copied · ~${(r.tokens || 0).toLocaleString()} tokens`;
        toast('COMBINED PROMPT COPIED',
          `${(r.sections || []).length} manual(s), one prompt - paste it into your AI chat. Nothing comes back; this is one-way.`, 'ok');
        const pre = document.getElementById('manual-packer-preview');
        if (pre && PACKER.previewOpen) pre.textContent = r.prompt || '';
      } catch (err) {
        toast('COPY FAILED', err.message, 'err');
      }
    });

    packerLoadSaved();

    // (2026.12.23-7) the one-click EVERYTHING row rides at the top of
    // the modal, above SAVED SELECTIONS; its state is repainted on
    // every tick change (packerToggle, the group buttons, snapshots,
    // CLEAR ALL, and its own two buttons).
    packerEverythingRow();
    packerRenderPresetRow();

    // (2026.12.23-8) the PROMPT LIBRARY door rides on the PROMPTS page
    // itself, under the packer's OPEN button - one button, every
    // prompt, read-only.
    promptLibraryDoor();
  })();

  /* Exposed for the doors: the PROMPTS tab card, the shelf row and the
   * command palette all open the same panel. */
  window.openManualPacker = openManualPacker;

