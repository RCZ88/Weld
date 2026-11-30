/* =====================================================================
 * DesignBridge Studio - 20-reuse.js
 * REUSE LIBRARY - save a part, drop it into a prompt.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * REUSE LIBRARY
   * A part you already got right should not be designed twice. Saved blocks
   * ride along with the prompt as source the model may copy verbatim, which
   * is both cheaper than a redesign and the only way a set of assets stays
   * visually consistent across rounds.
   * ===================================================================== */
  function reuseActive() { return state.settings.reuseOn !== false; }

  /** Pull one named part out of a document by balancing its braces. */
  function extractPartSource(dsl, name) {
    if (!dsl || !name) return '';
    const lines = String(dsl).split('\n');
    const head = new RegExp(`(^|[\\s(])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\s{(]|$)`);
    for (let i = 0; i < lines.length; i++) {
      if (!head.test(lines[i])) continue;
      if (!lines[i].includes('{')) {
        // A single-statement part (one line, no block) is still a block.
        if (/^\s*(box|bone|cut|fill|layer|path|profile|revolve)\b/.test(lines[i])) return lines[i].trim();
        continue;
      }
      let depth = 0, out = [];
      for (let j = i; j < lines.length; j++) {
        out.push(lines[j]);
        for (const ch of lines[j]) { if (ch === '{') depth++; else if (ch === '}') depth--; }
        if (depth <= 0) break;
      }
      // Strip the common indent so the block pastes cleanly anywhere.
      const indent = Math.min(...out.filter(l => l.trim()).map(l => l.match(/^\s*/)[0].length));
      return out.map(l => l.slice(indent)).join('\n').trimEnd();
    }
    return '';
  }

  function renderReuse() {
    const list = document.getElementById('reuse-list');
    if (!list) return;
    const p = getActiveProject();
    const eff = resolvedTrack(p);
    const blocks = state.blocks || [];
    document.getElementById('reuse-on').checked = reuseActive();
    const live = blocks.filter(b => !b.kind || b.kind === eff);
    document.getElementById('reuse-count').textContent =
      blocks.length === 0 ? 'nothing saved yet'
        : `${live.length} in this prompt${blocks.length > live.length ? ` · ${blocks.length - live.length} other track` : ''}`;

    const btn = document.getElementById('reuse-save-part');
    const label = document.getElementById('reuse-save-label');
    const hasPart = !!selectedPart;
    btn.disabled = !hasPart;
    btn.classList.toggle('opacity-40', !hasPart);
    btn.classList.toggle('cursor-not-allowed', !hasPart);
    label.textContent = hasPart ? `SAVE "${selectedPart}"` : 'SELECT A PART FIRST';

    if (!blocks.length) {
      list.innerHTML = `
        <div class="px-2.5 py-3 rounded-xl bg-black/35 border border-dashed border-white/[0.09] flex flex-col items-center gap-1 text-center">
          <span class="material-symbols-outlined text-[16px] text-zinc-600">library_books</span>
          <span class="font-mono text-[10px] text-zinc-400">No blocks yet</span>
          <span class="font-mono text-[9.5px] text-zinc-600 leading-snug">Click a part in the viewport, then save it. It becomes a piece the AI can reuse.</span>
        </div>`;
      return;
    }
    list.innerHTML = blocks.map(b => {
      const mine = !b.kind || b.kind === eff;
      const lines = (b.source || '').split('\n').length;
      return `
        <div class="px-2.5 py-2 rounded-xl ${mine ? 'bg-black/40 border-white/[0.09]' : 'bg-black/20 border-white/[0.05]'} border flex items-center gap-2">
          <span class="material-symbols-outlined text-[12px] ${mine ? 'text-zinc-300' : 'text-zinc-600'} shrink-0">${escapeHtml(TRACK_ICONS[b.kind] || 'data_object')}</span>
          <div class="flex flex-col min-w-0 flex-1">
            <span class="font-mono text-[10.5px] font-semibold ${mine ? 'text-zinc-100' : 'text-zinc-500'} truncate">${escapeHtml(b.name)}</span>
            <span class="font-mono text-[9px] text-zinc-500 truncate">${escapeHtml(b.kind || 'any')} · ${lines} line${lines === 1 ? '' : 's'}${b.origin ? ` · from ${escapeHtml(b.origin)}` : ''}</span>
          </div>
          <button class="reuse-act w-5 h-5 rounded-md bg-white/[0.07] hover:bg-white/[0.18] text-zinc-300 flex items-center justify-center shrink-0" data-act="insert" data-id="${escapeHtml(b.id)}" title="Ask this round to reuse it"><span class="material-symbols-outlined text-[11px]">add</span></button>
          <button class="reuse-act w-5 h-5 rounded-md bg-white/[0.07] hover:bg-white/[0.18] text-zinc-300 flex items-center justify-center shrink-0" data-act="copy" data-id="${escapeHtml(b.id)}" title="Copy its source"><span class="material-symbols-outlined text-[11px]">content_copy</span></button>
          <button class="reuse-act w-5 h-5 rounded-md bg-red-500/15 hover:bg-red-500/35 text-red-300 flex items-center justify-center shrink-0" data-act="delete" data-id="${escapeHtml(b.id)}" title="Forget this block"><span class="material-symbols-outlined text-[11px]">delete</span></button>
        </div>`;
    }).join('');

    list.querySelectorAll('.reuse-act').forEach(el => el.addEventListener('click', async () => {
      const b = (state.blocks || []).find(x => x.id === el.dataset.id);
      if (!b) return;
      if (el.dataset.act === 'copy') {
        try { await navigator.clipboard.writeText(b.source); toast('BLOCK COPIED', b.name, 'ok'); }
        catch { toast('COPY BLOCKED', 'The browser refused clipboard access.', 'warn'); }
        return;
      }
      if (el.dataset.act === 'insert') {
        const line = `Reuse the saved block "${b.name}" exactly as written in REUSABLE BLOCKS, repositioned to fit.`;
        const el2 = document.getElementById('operator-instruction');
        el2.value = el2.value.trim() ? `${el2.value.trim()}\n${line}` : line;
        el2.dispatchEvent(new Event('input'));
        switchRightTab('workbench');
        el2.focus();
        toast('BLOCK REQUESTED', `${b.name} — its source goes with the prompt`, 'ok');
        return;
      }
      if (!requireServer()) return;
      try {
        const boot = await apiCall('/api/blocks/delete', { method: 'POST', body: JSON.stringify({ id: b.id }) });
        await afterMutation(boot, 'BLOCK FORGOTTEN', b.name);
        await refreshPromptPreview();
      } catch (err) { toast('DELETE FAILED', err.message, 'err'); }
    }));
  }

  async function saveBlock(source, name, note) {
    if (!requireServer()) return;
    const p = getActiveProject();
    if (!source.trim()) {
      toast('NOTHING TO SAVE', 'That part has no source lines in the current document.', 'warn');
      return;
    }
    try {
      const boot = await apiCall('/api/blocks', {
        method: 'POST',
        body: JSON.stringify({ name, source, note, origin: p ? p.name : '', kind: resolvedTrack(p) }),
      });
      await afterMutation(boot, 'BLOCK SAVED', `${name} — offered to every ${resolvedTrack(p)} prompt`);
      await refreshPromptPreview();
    } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
  }

  document.getElementById('reuse-save-part').addEventListener('click', () => {
    const c = getActiveCommit();
    if (!selectedPart || !c) return;
    saveBlock(extractPartSource(c.dsl || '', selectedPart), selectedPart, `part of ${c.tag || 'head'}`);
  });
  document.getElementById('reuse-save-all').addEventListener('click', () => {
    const p = getActiveProject(); const c = getActiveCommit();
    if (!p || !c) return;
    saveBlock(c.dsl || '', `${p.name}_whole`, `whole document at ${c.tag || 'head'}`);
  });
  document.getElementById('reuse-on').addEventListener('change', async e => {
    state.settings.reuseOn = e.target.checked;
    syncSettings({ reuseOn: e.target.checked });
    renderReuse();
    await refreshPromptPreview();
  });

