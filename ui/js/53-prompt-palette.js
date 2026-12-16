/* =====================================================================
 * DesignBridge Studio - 53-prompt-palette.js
 * THE PROMPT PALETTE — one popup, every prompt, and a door that
 * recognises any AI reply and takes you where it belongs.
 *
 * The shelf lives in the CAD engine's PROMPTS tab; AUTOMATE links to
 * it. But "where is that prompt?" is asked with something already in
 * hand — a clipboard, a reply, half a memory of a word — so there is
 * also this: Ctrl+P (or the PROMPTS key in the header) opens a popup
 * over everything, with every prompt from every role, a live filter,
 * and a paste box. Paste a reply there and it says what it is and
 * opens the section that owns it, prefilled.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------
   * THE POPUP
   * ------------------------------------------------------------------ */
  function paletteDom() {
    let root = document.getElementById('prompt-palette');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'prompt-palette';
    root.className = 'hidden';
    root.innerHTML = `
      <div id="prompt-palette-card" role="dialog" aria-label="All prompts">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 text-zinc-100 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[15px]">forum</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-xs font-semibold text-white tracking-wide uppercase">ALL PROMPTS</div>
            <div class="font-mono text-[9.5px] text-zinc-400">every role, every step · Ctrl+P</div>
          </div>
          <button id="prompt-palette-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
            <span class="material-symbols-outlined text-[14px]">close</span>
          </button>
        </div>
        <div class="px-5 py-2.5 border-b border-white/[0.08] shrink-0">
          <div class="relative">
            <span class="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[14px] text-zinc-500 pointer-events-none">search</span>
            <input id="prompt-palette-search" type="text" spellcheck="false"
                   placeholder="Filter — try: texture, plan, lighting, rename…"
                   class="ds-input w-full !pl-8 !py-2 font-mono !text-[11px] bg-black/40 border border-white/[0.1] rounded-xl !text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25" />
          </div>
        </div>
        <div id="prompt-palette-list" class="px-4 py-3 flex flex-col gap-1.5"></div>
        <div class="px-5 py-3 border-t border-white/[0.08] shrink-0 flex flex-col gap-2">
          <div class="font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider">PASTED AN AI REPLY? DROP IT HERE</div>
          <div class="flex gap-1.5 items-stretch">
            <textarea id="prompt-palette-paste" rows="2" spellcheck="false" data-db-lang="json"
              placeholder='{"assets":[{"asset":"…","bind":{"#RRGGBB":"texture"}}]} — or a plan, zones, a document… the junk around it is fine'
              class="ds-input flex-1 min-w-0 !p-2 font-mono !text-[10px] bg-black/40 border border-white/[0.1] rounded-xl !text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25 resize-none"></textarea>
            <button id="prompt-palette-detect" class="px-4 rounded-xl bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold tactile-btn shrink-0" title="Work out what this reply is and open the door it belongs to">RECOGNISE</button>
          </div>
          <div id="prompt-palette-verdict" class="hidden items-center gap-2 flex-wrap"></div>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closePromptPalette(); });
    root.querySelector('#prompt-palette-close').addEventListener('click', closePromptPalette);
    const search = root.querySelector('#prompt-palette-search');
    let t = null;
    search.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => renderPromptPalette(search.value), 120);
    });
    root.querySelector('#prompt-palette-detect').addEventListener('click', () => {
      routeDetectedReply(root.querySelector('#prompt-palette-paste').value);
    });
    return root;
  }

  /* Every entry: the whole shelf, plus one briefing row per role. The
   * roles change the reader, not the pipeline, so their briefings are
   * listed as first-class prompts rather than hidden behind chips. */
  function paletteEntries() {
    const out = [];
    for (const r of (typeof SHELF_ROLES !== 'undefined' ? SHELF_ROLES : [])) {
      out.push({
        id: `role:${r.id}`, kind: 'once', title: `${r.label} BRIEFING`,
        what: `The whole briefing for a ${r.label.toLowerCase()} — paste as the first message of a fresh chat.`,
        when: 'once per chat', role: r.label,
        get: () => apiCall('/api/role/prompt', {
          method: 'POST', body: JSON.stringify({ id: r.id,
            workspaceId: (activeWorkspace() || {}).id || '' }),
        }).then(x => x.prompt),
      });
    }
    for (const p of (typeof PROMPT_SHELF !== 'undefined' ? PROMPT_SHELF : [])) {
      out.push({ id: p.id, kind: p.kind, title: p.title, what: p.what,
                 when: p.when, get: p.get, goto: p.goto || null });
    }
    return out;
  }

  function renderPromptPalette(query) {
    const host = document.querySelector('#prompt-palette-list');
    if (!host) return;
    const q = String(query || '').trim().toLowerCase();
    const rows = paletteEntries().filter(p => !q
      || (p.title + ' ' + p.what + ' ' + p.when + ' ' + p.id).toLowerCase().includes(q));
    host.innerHTML = rows.map(p => `
      <div class="p-2.5 rounded-xl glass-card-item flex items-center gap-2.5 min-w-0">
        <span class="material-symbols-outlined text-[14px] text-zinc-400 shrink-0">${p.goto ? 'arrow_outward' : 'content_copy'}</span>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="font-mono text-[10.5px] font-semibold text-white truncate">${escapeHtml(p.title)}</span>
            ${p.role ? `<span class="font-mono text-[8.5px] px-1.5 py-0.5 rounded-full bg-sky-400/15 text-sky-300 border border-sky-400/25 shrink-0">${escapeHtml(p.role)}</span>` : ''}
          </div>
          <div class="font-mono text-[9.5px] text-zinc-500 truncate">${escapeHtml(p.what)}</div>
        </div>
        ${p.goto
          ? `<button class="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn shrink-0" data-pp-go="${escapeHtml(p.id)}">TAKE ME THERE</button>`
          : `<button class="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn shrink-0" data-pp-copy="${escapeHtml(p.id)}">COPY</button>`}
      </div>`).join('')
      || `<div class="py-6 text-center font-mono text-[10.5px] text-zinc-500">No prompt matches “${escapeHtml(q)}”</div>`;
    host.querySelectorAll('[data-pp-copy]').forEach(b => b.addEventListener('click', async () => {
      const p = paletteEntries().find(x => x.id === b.dataset.ppCopy);
      if (!p || !p.get) return;
      try {
        const txt = await withBusy('BUILDING THE PROMPT…', p.get);
        if (!txt) return;
        await copyTextRobust(txt);
        b.textContent = 'COPIED';
        setTimeout(() => { b.textContent = 'COPY'; }, 900);
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    }));
    host.querySelectorAll('[data-pp-go]').forEach(b => b.addEventListener('click', () => {
      const p = paletteEntries().find(x => x.id === b.dataset.ppGo);
      if (!p || !p.goto) return;
      closePromptPalette();
      p.goto();
    }));
  }

  function openPromptPalette(seed) {
    const root = paletteDom();
    root.classList.remove('hidden');
    const search = root.querySelector('#prompt-palette-search');
    if (seed) search.value = seed === 'role' ? 'briefing' : String(seed);
    renderPromptPalette(search.value);
    setTimeout(() => search.focus(), 30);
  }

  function closePromptPalette() {
    const root = document.getElementById('prompt-palette');
    if (root) root.classList.add('hidden');
  }

  /* ------------------------------------------------------------------
   * REPLY RECOGNITION — what did I just paste?
   * The order matters: a slotmap also has an "assets" array, so the
   * more specific shapes go first. Everything is checked against what
   * the studio actually sends and receives, not against a wishlist.
   * ------------------------------------------------------------------ */
  function detectReplyKind(text) {
    const t = String(text || '').trim();
    if (!t) return null;
    if (/"op"\s*:\s*"(stage|ask_human|note|open)"/.test(t)
        || /"steps"\s*:\s*\[/.test(t)) return 'plan';
    if (/strata\.slotmap/.test(t)
        || (/"bind"\s*:/.test(t) && /#[0-9a-fA-F]{3,8}/.test(t))
        || (/"assets"\s*:/.test(t) && /#[0-9a-fA-F]{6}/.test(t))) return 'slotmap';
    if (/^\s*zone\s+"[^"]+"\s*\(/m.test(t)) return 'zones';
    if (/"blockShape"|"block_shape"|"(blockshapes|block_shapes)"|"shapes"\s*:\s*\[/.test(t)) return 'blockshapes';
    if (/"rename"\s*:|"newName"\s*:|"new_name"\s*:|"renames"\s*:\s*\[/.test(t)) return 'rename';
    if (/"action"\s*:\s*"(copy|move|export|download)"/.test(t)
        || /"format"\s*:\s*"strata\.pick/.test(t)) return 'jsonpick';
    if (/^\s*(model|prop|texture|structure|flora|block)\s+"[^"]+"/m.test(t)) return 'dsl';
    if (/\{[\s\S]*\}/.test(t)) return 'json';
    return null;
  }

  const REPLY_KINDS = {
    plan:       { label: 'A PLAN / RUNBOOK', door: 'The plan runner', icon: 'route' },
    slotmap:    { label: 'A TEXTURE MAPPING', door: 'The mapping door', icon: 'texture' },
    zones:      { label: 'INTERIOR ZONES', door: 'The zones door', icon: 'meeting_room' },
    blockshapes:{ label: 'BLOCK SHAPES', door: 'The block-shape door', icon: 'deployed_code' },
    rename:     { label: 'A BULK RENAME', door: 'The rename door', icon: 'drive_file_rename_outline' },
    jsonpick:   { label: 'AN ASSET PICK LIST', door: 'The pick-by-JSON door', icon: 'data_object' },
    dsl:        { label: 'A DESIGN DOCUMENT', door: 'BUILD, step 2 — the reply cassette', icon: 'description' },
    json:       { label: 'SOME OTHER JSON', door: 'Not one of ours on its own', icon: 'help' },
  };

  function routeDetectedReply(text) {
    const verdict = document.getElementById('prompt-palette-verdict');
    const kind = detectReplyKind(text);
    if (!verdict) return;
    if (!kind) {
      verdict.classList.remove('hidden');
      verdict.classList.add('flex');
      verdict.innerHTML = '<span class="font-mono text-[10px] text-amber-300">Nothing recognised yet — paste the reply first.</span>';
      return;
    }
    const meta = REPLY_KINDS[kind] || REPLY_KINDS.json;
    verdict.classList.remove('hidden');
    verdict.classList.add('flex');
    verdict.innerHTML = `
      <span class="material-symbols-outlined text-[14px] text-emerald-300 shrink-0">${meta.icon}</span>
      <span class="font-mono text-[10px] font-semibold text-emerald-200">${meta.label}</span>
      <span class="font-mono text-[9.5px] text-zinc-500">→ ${meta.door}</span>
      <button id="prompt-palette-route" class="px-3 py-1 rounded-full bg-emerald-400/90 hover:bg-emerald-300 text-black font-mono text-[10px] font-bold tactile-btn shrink-0 ml-auto">TAKE IT THERE →</button>`;
    document.getElementById('prompt-palette-route').addEventListener('click', () => {
      closePromptPalette();
      routeReplyByKind(kind, String(text || ''));
    });
  }

  function routeReplyByKind(kind, text) {
    switch (kind) {
      case 'plan':
        openPlanRunner(text);
        return;
      case 'slotmap':
        openSlotMap(text);
        return;
      case 'zones':
        openZones(text);
        return;
      case 'blockshapes':
        openBlockShapes(text);
        return;
      case 'rename':
        openRename('assets');
        return;
      case 'jsonpick': {
        const btn = document.getElementById('open-jsonpick-btn');
        if (btn) btn.click();
        setTimeout(() => {
          const inp = document.getElementById('jsonpick-input');
          if (inp) { inp.value = text; inp.focus(); }
        }, 60);
        return;
      }
      case 'dsl': {
        switchRightTab('workbench');
        const box = document.getElementById('ai-cassette-input');
        if (box) {
          box.value = text;
          box.scrollIntoView({ block: 'center', behavior: 'smooth' });
          box.focus();
          box.classList.add('ring-2', 'ring-emerald-400/60');
          setTimeout(() => box.classList.remove('ring-2', 'ring-emerald-400/60'), 1600);
        }
        return;
      }
      default:
        toast('NOT RECOGNISED',
          'That JSON is not one the studio sent for. Paste it into the door that asked for it.', 'warn');
    }
  }

  /* ------------------------------------------------------------------
   * WIRING — Ctrl+P, Esc, and the slab PROMPTS tab door.
   * (2026.12.6-1) THE HEADER BUTTON IS GONE: the right slab's PROMPTS
   * tab is the prompts' one home, and a second button on the header
   * was duplication ("we're trying to avoid duplication of buttons").
   * The palette itself stays - the PASTE ANY REPLY recognizer is not in
   * the tab - so Ctrl+P opens it, and the tab's header carries a small
   * PASTE ANY REPLY chip that opens it for the mouse.
   * ------------------------------------------------------------------ */
  (function wirePromptPalette() {
    paletteDom();
    (function wireSlabDoor() {
      const host = document.getElementById('prompt-shelf-roles');
      if (host && !document.getElementById('prompt-palette-door')) {
        const door = document.createElement('button');
        door.id = 'prompt-palette-door';
        door.className = 'px-2.5 py-1 rounded-full font-mono text-[9.5px] font-semibold border flex items-center gap-1 tactile-btn '
          + 'bg-sky-400/[0.14] text-sky-200 border-sky-400/30 hover:bg-sky-400/25';
        door.title = 'Paste ANY AI reply here — it is recognised and you are taken to the door it belongs to (Ctrl+P)';
        door.innerHTML = '<span class="material-symbols-outlined text-[12px]">content_paste</span>PASTE ANY REPLY';
        host.appendChild(door);
        door.addEventListener('click', () => openPromptPalette());
      }
    })();

    window.addEventListener('keydown', e => {
      const typing = document.activeElement
        && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        const root = document.getElementById('prompt-palette');
        if (root && !root.classList.contains('hidden')) closePromptPalette();
        else openPromptPalette();
        return;
      }
      if (e.key === 'Escape' && !typing) {
        const root = document.getElementById('prompt-palette');
        if (root && !root.classList.contains('hidden')) closePromptPalette();
      }
    });
  })();
