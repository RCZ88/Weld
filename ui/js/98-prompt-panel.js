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
   * picked set and the note survive a reload via localStorage, because
   * a packing session is not a per-asset thing - it is a standing
   * selection you adjust and re-copy. */
  const PACKER = {
    manuals: [],            // the registry, in server display order
    groups: [],
    picked: new Set(),
    query: '',
    built: null,            // last /api/manuals/build reply
    previewOpen: false,
    loaded: false,
  };

  const PACKER_LS_KEY = 'designbridge.manualpacker';

  function packerLoadSaved() {
    try {
      const s = JSON.parse(localStorage.getItem(PACKER_LS_KEY) || '{}');
      (s.ids || []).forEach(id => PACKER.picked.add(id));
      if (typeof s.note === 'string') {
        const ta = document.getElementById('manual-packer-note');
        if (ta) ta.value = s.note;
      }
    } catch {}
  }

  function packerSave() {
    try {
      const ta = document.getElementById('manual-packer-note');
      localStorage.setItem(PACKER_LS_KEY, JSON.stringify({
        ids: [...PACKER.picked],
        note: ta ? ta.value : '',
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
        method: 'POST', body: JSON.stringify({ ids, note }),
      });
      PACKER.built = r;
      if (count) {
        count.textContent = `${(r.sections || []).length} manual(s) · `
          + `${(r.chars || 0).toLocaleString()} chars · ~${(r.tokens || 0).toLocaleString()} tokens`;
      }
      const pre = document.getElementById('manual-packer-preview');
      if (pre && PACKER.previewOpen) pre.textContent = r.prompt || '';
    } catch (err) {
      if (count) count.textContent = 'build failed: ' + err.message;
    }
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
    else packerBuildNow();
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
      packerRenderList();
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
            method: 'POST', body: JSON.stringify({ ids, note: noteTxt }) }));
        PACKER.built = r;
        await copyTextRobust(r.prompt || '');
        btn.classList.add('bg-emerald-400/90');
        setTimeout(() => btn.classList.remove('bg-emerald-400/90'), 700);
        const count = document.getElementById('manual-packer-count');
        if (count) count.textContent = `${(r.sections || []).length} manual(s) · `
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
  })();

  /* Exposed for the doors: the PROMPTS tab card, the shelf row and the
   * command palette all open the same panel. */
  window.openManualPacker = openManualPacker;

