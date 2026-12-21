/* =====================================================================
 * DesignBridge Studio - 22-bulk-create.js
 * BATCH NEW ASSETS - the three-step bulk create flow.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * BATCH NEW ASSETS
   * Describing twelve props one modal at a time is the slowest part of
   * starting a set, so a pasted list creates them all in one round trip.
   * ===================================================================== */
  const bulkModal = document.getElementById('bulk-modal');
  /* ------------------------------------------------------------------
   * CREATE — one door, two questions
   * This was three modals: START NEW ASSET (one, brief-first), BATCH
   * (many) and INTAKE (paste output). "I already have the output" was
   * only reachable from an existing asset's response box, so making five
   * assets from five finished documents meant creating a throwaway asset
   * first. The two questions are now toggles, and INTAKE keeps only its
   * distinct job: adding versions to the asset already open.
   * ------------------------------------------------------------------ */
  const createMode = { have: false, batch: true };

  function renderCreateMode() {
    document.querySelectorAll('[data-create-have]').forEach(b => {
      const on = (b.dataset.createHave === '1') === createMode.have;
      b.classList.toggle('bg-white', on);
      b.classList.toggle('text-zinc-950', on);
      b.classList.toggle('border-white', on);
      b.classList.toggle('bg-white/[0.05]', !on);
      b.classList.toggle('text-zinc-300', !on);
      b.classList.toggle('border-white/[0.1]', !on);
    });
    document.querySelectorAll('[data-create-batch]').forEach(b => {
      const on = (b.dataset.createBatch === '1') === createMode.batch;
      b.classList.toggle('bg-white', on);
      b.classList.toggle('text-zinc-950', on);
      b.classList.toggle('border-white', on);
      b.classList.toggle('bg-white/[0.05]', !on);
      b.classList.toggle('text-zinc-300', !on);
      b.classList.toggle('border-white/[0.1]', !on);
    });
    const lab = document.getElementById('bulk-input-label');
    const help = document.getElementById('bulk-help');
    const sub = document.getElementById('create-sub');
    const box = document.getElementById('bulk-input');
    const { have, batch } = createMode;
    const grow = document.getElementById('bulk-group-row');
    if (grow) {
      grow.classList.toggle('hidden', !batch);
      grow.classList.toggle('flex', batch);
      const stamp = new Date().toISOString().slice(0, 10);
      document.getElementById('bulk-group-hint').textContent =
        document.getElementById('bulk-group').checked ? `→ batch_${stamp}_HHMM` : '';
    }
    if (have) {
      lab.textContent = batch ? 'Paste every document' : 'Paste the document';
      box.placeholder = batch
        ? 'Paste the whole answer — as many design documents as you like, fenced or bare.\nEach one becomes its own asset, compiled on arrival.'
        : 'Paste one design document. It becomes an asset with its first revision already compiled.';
      help.innerHTML = 'No prompt needed and no asset to create first. Each document is compiled '
        + 'on arrival; one that fails is still filed with its diagnostics. A document whose name '
        + 'matches an asset you already have becomes a <span class="text-zinc-300">new version</span> of it.';
      sub.textContent = batch ? 'Finished output, several assets at once'
                              : 'Finished output, one asset';
    } else {
      lab.textContent = batch ? 'One description per line' : 'Describe the asset';
      box.placeholder = batch
        ? 'rusty_barrel: a dented steel barrel with three ribbed bands\nwall_tile: tileable soot-stained concrete, heavy wear\na squat four-legged sentry drone with one amber eye'
        : 'moss_stalker: low predatory quadruped, piston legs, recessed cyan optic slit';
      help.innerHTML = '<span class="text-zinc-300">name: description</span> names the asset; a bare line '
        + 'is just a brief. You get an asset per line with a prompt ready to copy — paste the AI\'s answer '
        + 'back when you have it. Bullets and dashes are stripped.';
      sub.textContent = batch ? 'Descriptions now, prompts to copy' : 'A description, and a prompt to copy';
    }
    // The staged path is for describing things. "I already have the output"
    // is one step by nature: paste, compile, done.
    const staged = !have;
    if (!staged) bulkStage = 1;
    const strip = document.getElementById('bulk-steps');
    strip.classList.toggle('hidden', !staged);
    strip.classList.toggle('flex', staged);
    [1, 2, 3].forEach(n => {
      const panel = document.getElementById('bulk-stage-' + n);
      const on = staged ? (bulkStage === n) : (n === 1);
      panel.classList.toggle('hidden', !on);
      panel.classList.toggle('flex', on);
      const tab = document.querySelector(`[data-bulk-step="${n}"]`);
      if (tab) {
        const done = staged && n < bulkStage;
        tab.className = 'flex-1 px-2 py-1.5 rounded-xl border font-mono text-[10px] font-semibold '
          + 'tactile-btn text-left ' + (bulkStage === n
            ? 'bg-white text-zinc-950 border-white'
            : done ? 'bg-emerald-400/[0.12] text-emerald-200 border-emerald-400/30'
                   : 'bg-white/[0.04] text-zinc-400 border-white/[0.08]');
      }
    });
    const back = document.getElementById('bulk-back-btn');
    const showBack = staged && bulkStage > 1;
    back.classList.toggle('hidden', !showBack);
    renderBulkTally();
  }

  /* =====================================================================
   * A BATCH, IN THREE STEPS
   *
   * Describing six mobs used to create six empty assets on the spot, each
   * of which then had to be opened to find its prompt. That is backwards:
   * an asset with no document is not worth filing, and the prompt is the
   * only thing you actually want at that moment. So the items live here,
   * in the browser, until step 3 brings back documents that compile - and
   * the prompt for all of them is on screen in step 2 without anything
   * having been created.
   *
   * It is per-item because the track changes the prompt completely: a
   * texture is asked for in layers, a structure in cells, a model in
   * boxes and bones. One track for a mixed batch would make most of the
   * prompts wrong.
   * =================================================================== */
  let bulkStage = 1;
  let bulkItems = [];

  const TRACK_GUESS = [
    [/\btileable|\btexture\b|\bpx\b|\bpattern\b|\bsurface\b|\bmaterial sheet\b/i, 'texture'],
    [/\bbuilding\b|\bhall\b|\btower\b|\broom\b|\bfloors?\b|\bstorey|\bstructure\b|\bhouse\b|\bbunker\b|\bshrine\b/i, 'structure'],
    [/\bpipe\b|\bvalve\b|\bbarrel\b|\bflange\b|\bbolt\b|\brevolved\b|\blathe\b|\bcylind/i, 'prop'],
    [/\btree\b|\bmangrove\b|\bcanopy\b|\btrunk\b|\bfoliage\b|\bkelp\b|\bcoral\b|\bvine\b|\bflora\b|\bbush\b|\bshrub\b/i, 'flora'],
    /* (2026.12.20-9) THE BANKS ARE GUESSABLE TOO. "im doing the visual
     * effect" used to fall through to the model grammar because the
     * guesser had no bank words at all - and with the per-item dropdown
     * also bank-less, the batch taught the wrong language every time.
     * Specific words only; the operator's hand-pick always wins. */
    [/\bvfx\b|\bvfxbank\b|visual effects?|particle (effects?|systems?)|effect bank|muzzle flash|\bsmoke plume\b|\bfx bank\b/i, 'vfx'],
    [/\bsfx\b|\bsound ?bank\b|sound effects?|audio cues?|\bwhoosh(es)?\b|\bchime(s)?\b|sound design/i, 'sfx'],
  ];
  function guessTrack(text) {
    for (const [re, k] of TRACK_GUESS) if (re.test(text)) return k;
    return 'model';
  }

  /** Parse the box into items, keeping any track already chosen by hand. */
  function parseBulkItems() {
    const dflt = document.getElementById('bulk-track').value || 'auto';
    const prev = new Map(bulkItems.map(it => [it.line, it]));
    bulkItems = bulkLines().slice(0, 40).map(line => {
      const was = prev.get(line);
      const m = line.match(/^([A-Za-z0-9 _\-]{1,40}?)\s*[:\u2013\u2014]\s*(.+)$/);
      const name = m ? m[1].trim().replace(/\s+/g, '_') : '';
      const brief = m ? m[2].trim() : line;
      return {
        line, name, brief,
        // A hand-picked track survives a re-parse; otherwise read it off
        // the words, and let an explicit batch track win over the guess.
        track: (was && was.touched) ? was.track
             : (dflt !== 'auto' ? dflt : guessTrack(line)),
        touched: !!(was && was.touched),
      };
    });
    return bulkItems;
  }

  function renderBulkItems() {
    const host = document.getElementById('bulk-items');
    if (!host) return;
    document.getElementById('bulk-items-count').textContent =
      `${bulkItems.length} item${bulkItems.length === 1 ? '' : 's'}`;
    const opt = (v, cur) =>
      `<option value="${v}"${v === cur ? ' selected' : ''}>${v}</option>`;
    host.innerHTML = bulkItems.map((it, i) => `
      <div class="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.07] min-w-0">
        <span class="font-mono text-[9.5px] text-zinc-600 w-5 shrink-0">${i + 1}</span>
        <input class="w-28 shrink-0 bg-black/40 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10.5px] text-zinc-100"
               value="${escapeHtml(it.name)}" placeholder="auto-named" data-bulk-name="${i}"/>
        <span class="font-mono text-[10px] text-zinc-400 truncate flex-1 min-w-0" title="${escapeHtml(it.brief)}">${escapeHtml(it.brief)}</span>
        <select class="shrink-0 bg-black/50 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200" data-bulk-track="${i}" title="The language this brief is asked in - pick it and the prompt carries THAT type's vocabulary">
          ${['model', 'prop', 'texture', 'structure', 'flora', 'vfx', 'sfx'].map(k => opt(k, it.track)).join('')}
        </select>
      </div>`).join('')
      || '<div class="font-mono text-[10px] text-zinc-600 px-1">Nothing described yet.</div>';
    host.querySelectorAll('[data-bulk-name]').forEach(el =>
      el.addEventListener('input', () => {
        bulkItems[+el.dataset.bulkName].name = el.value.trim().replace(/\s+/g, '_');
      }));
    host.querySelectorAll('[data-bulk-track]').forEach(el =>
      el.addEventListener('change', async () => {
        const it = bulkItems[+el.dataset.bulkTrack];
        it.track = el.value; it.touched = true;
        await buildBulkPrompt();
      }));
  }

  /* =====================================================================
   * ART DIRECTION, IN THE BATCH ITSELF
   *
   * The style budget, the palette and the style lock lived only on the
   * right sidebar - i.e. on the ACTIVE asset - while the batch popup is
   * where a new set usually starts. Worse, the lock the batch prompt
   * carried was the active asset's, which is the wrong art direction
   * whenever the batch files into another folder. The panel states the
   * direction FOR THE DESTINATION FOLDER (the same ladder the server
   * resolves), shows the palette that will ride it, and lets the operator
   * bend any of it for this one batch without touching the saved setup.
   * =================================================================== */
  const bulkArt = {
    open: false,
    style: null,          // null = follow the DESTINATION FOLDER's own budget
    lockOverride: null,   // null = use the destination folder's own lock
    folderLock: '',       // what the destination folder resolves to (display)
    lockChain: [],        // the ladder: [{scope,label,set}] innermost last
    folderStyle: null,    // the folder's scoped shape budget (or null)
    folderStyleLabel: '', // which level set it
  };

  const ART_DETAIL = ['low', 'medium', 'high'];
  const ART_SYMM = ['none', 'x', 'y', 'xy'];
  const ART_PROP = ['stubby', 'even', 'mixed', 'lanky'];

  /* The include switches, mirroring the sidebar's leave-out row. A batch
   * is a round trip of its own, so it owns the same toggles: untick what
   * the chat already carries. ANIM is off by default (clips are asked for
   * when the folder's animation lock demands them, or when ticked). */
  const bulkCtx = { brief: true, spec: true, anim: false, doctrine: true, lock: true };

  function bulkArtStyle() {
    // Following means following the FOLDER: its scoped budget over the
    // studio default - never the open asset's budget, which was the
    // wrong-style bug (the lock was folder-resolved, the budget was not).
    if (bulkArt.style) return bulkArt.style;
    return { ...STYLE_DEFAULT, ...(bulkArt.folderStyle || {}), enforce: true };
  }

  function bulkDestinationFolder() {
    const fsel = document.getElementById('bulk-folder-select');
    if (!fsel) return '';
    return fsel.value === '__new__'
      ? document.getElementById('bulk-folder').value.trim() : fsel.value.trim();
  }

  async function loadBulkFolderLock() {
    const folder = bulkDestinationFolder();
    bulkArt.folderLock = '';
    bulkArt.lockChain = [];
    bulkArt.folderStyle = null;
    bulkArt.folderStyleLabel = '';
    bulkArt.animLock = null;
    if (!API.LIVE) { renderBulkArt(); renderBulkStyleBanner(); return; }
    try {
      // The identity card's lock ladder IS the answer: everything that
      // covers the destination folder, innermost last. The same call
      // carries the scoped-defaults ladder, which now includes the style
      // BUDGET - so the banner can confirm BOTH halves of the art
      // direction, not just the lock text.
      const r = await apiCall('/api/identity?folder=' + encodeURIComponent(folder), { method: 'GET' }, true);
      if (r && r.ok && r.locks) {
        bulkArt.folderLock = r.locks.text || '';
        bulkArt.lockChain = (r.locks.chain || []).map(c => ({
          scope: c.scope, label: c.label, set: !!c.set }));
      }
      const styleChain = (r && r.defaults && r.defaults.style) || null;
      if (styleChain && styleChain.value) {
        bulkArt.folderStyle = styleChain.value;
        bulkArt.folderStyleLabel = styleChain.winnerLabel || 'the folder';
      }
    } catch { /* offline: the row just says it cannot see it */ }
    // (2026.12.5-3) the folder's animation lock, for the Clips row.
    try {
      const a = await apiCall('/api/anim-lock', {
        method: 'POST', body: JSON.stringify({ folder }),
      }, true);
      if (a && a.lock) bulkArt.animLock = a.lock;
    } catch { /* the Clips row just says "no lock" */ }
    renderBulkArt();
    renderBulkStyleBanner();
  }

  function artChip(label, on, attrs, title = '') {
    return `<button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
      on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
    }" ${attrs} title="${escapeHtml(title)}">${label}</button>`;
  }

  /** THE STYLE CONFIRMATION. The folder is selected, so the style that
   * will ride this batch is already decided - the lock ladder (inner over
   * outer) and the folder's scoped budget. Painted in BOTH stages so it
   * is in view when the folder is picked and again when the prompt is
   * copied. This is the answer to "the batch applied the wrong style even
   * though the folder has its config": the exact ladder, on screen,
   * before anything is asked of the AI. */
  function renderBulkStyleBanner() {
    const folder = bulkDestinationFolder();
    const lab = document.getElementById('bulk-style-folder-label');
    if (lab) lab.textContent = folder ? folder + '/' : 'no folder — the studio lock';

    // The lock ladder: one chip per level that covers this folder, the
    // ones that actually SET a lock highlighted, the innermost winner
    // marked. Inner overrides outer, and now that is visible.
    const lockHost = document.getElementById('bulk-style-lock');
    if (lockHost) {
      const chain = bulkArt.lockChain.length ? bulkArt.lockChain
        : [{ scope: '', label: 'studio', set: !!(bulkArt.folderLock || '').trim() }];
      const setOnes = chain.filter(c => c.set);
      lockHost.innerHTML = chain.length
        ? `<div class="flex items-center gap-1 flex-wrap">${chain.map(c => {
            const winner = c.set && c === setOnes[setOnes.length - 1];
            return `<span class="px-1.5 py-0.5 rounded-full font-mono text-[9px] font-semibold border ${
              winner ? 'bg-amber-400/20 text-amber-200 border-amber-400/40'
                     : c.set ? 'bg-white/[0.08] text-zinc-200 border-white/[0.18]'
                             : 'bg-white/[0.02] text-zinc-600 border-white/[0.06]'}" ${
              winner ? 'title="this is the level that wins"' : c.set ? 'title="layers on top of the outer ones"' : 'title="sets nothing here"'
            }>${escapeHtml(c.label)}${c.set ? ' •' : ''}</span>`;
          }).join('<span class="material-symbols-outlined text-[11px] text-zinc-600">chevron_right</span>')}</div>`
          + (setOnes.length
              ? `<div class="font-mono text-[9px] text-zinc-400 leading-snug pt-0.5 truncate" title="${escapeHtml(bulkArt.folderLock)}">${
                  escapeHtml(bulkArt.folderLock.split('\n')[0].slice(0, 110))}${
                  bulkArt.folderLock.split('\n')[0].length > 110 ? '…' : ''}</div>`
              : '<div class="font-mono text-[9px] text-zinc-600 leading-snug">nothing is locked for this folder — style is free unless bent in step 2</div>')
        : '<div class="font-mono text-[9px] text-zinc-500">reading the folder…</div>';
    }

    const st = bulkArtStyle();
    const budget = document.getElementById('bulk-style-budget');
    if (budget) {
      budget.innerHTML = bulkArt.style
        ? `cx ${st.complexity}/5 · ${st.detail} detail · ${st.symmetry} symmetry · ${st.proportions} <span class="text-amber-300">(bent for this batch)</span>`
        : `cx ${st.complexity}/5 · ${st.detail} detail · ${st.symmetry} symmetry · ${st.proportions}`
          + (bulkArt.folderStyle
              ? ` <span class="text-zinc-500">— from ${escapeHtml(bulkArt.folderStyleLabel)}</span>`
              : ' <span class="text-zinc-500">— the studio default (this folder sets no budget)</span>');
    }

    // (2026.12.5-3) THE FOLDER'S ANIMATION LOCK, VISIBLE IN THE BANNER.
    // "have you handled the prompt so that each of the generated models
    // follows the template animations even when it's from random generation
    // and the user selects that folder?" The lock already rides the prompt
    // (animLock on /api/prompt/batch); now the banner SAYS SO - every
    // required clip by name, so "the models will follow the folder's
    // template" is visible before the prompt is copied.
    const animHost = document.getElementById('bulk-style-anim');
    if (animHost) {
      const clips = (bulkArt.animLock && bulkArt.animLock.clips) || [];
      animHost.innerHTML = clips.length
        ? `<div class="flex items-center gap-1.5 flex-wrap">
             <span class="material-symbols-outlined text-[11px] text-sky-300 shrink-0">animation</span>
             <span class="font-mono text-[9px] text-sky-200 font-semibold">REQUIRED CLIPS</span>
             ${clips.map(c => `<span class="px-1.5 py-0.5 rounded-full bg-sky-400/10 border border-sky-400/25 font-mono text-[8.5px] text-sky-200" title="${escapeHtml(c.desc || '')}">${escapeHtml(c.name)}</span>`).join('')}
             <span class="font-mono text-[8.5px] text-zinc-500">every model in this batch carries them — the prompt says so</span>
           </div>`
        : '<div class="font-mono text-[8.5px] text-zinc-600">no animation lock on this folder — models arrive with the default clip set (tick ANIM to ask for clips anyway)</div>';
    }

    const palHost = document.getElementById('bulk-style-palette');
    if (palHost) {
      const pal = (state.palettes || []).find(p => p.active);
      palHost.innerHTML = pal && pal.colours && pal.colours.length
        ? pal.colours.slice(0, 12).map(c => {
            const hx = typeof c === 'string' ? c : (c.hex || c.colour || '');
            return /^#[0-9A-Fa-f]{6}$/.test(hx)
              ? `<span class="inline-block w-4 h-4 rounded-md border border-white/25" style="background:${escapeHtml(hx)}" title="${escapeHtml(hx)}"></span>` : '';
          }).join('') + `<span class="font-mono text-[9px] text-zinc-500 ml-1">${escapeHtml(pal.name || '')}</span>`
        : '<span class="font-mono text-[9.5px] text-zinc-600">none active — colours are free</span>';
    }

    // The step-2 one-liner: what the prompt is ABOUT to carry.
    const applying = document.getElementById('bulk-style-applying');
    const applyingSub = document.getElementById('bulk-style-applying-sub');
    if (applying) {
      const lockBits = bulkCtx.lock
        ? ((bulkArt.lockOverride !== null ? 'lock (overridden)' : 'folder lock') + (bulkArt.folderLock ? '' : ' — none set'))
        : 'no lock';
      applying.textContent = `${folder || 'no folder'} · ${lockBits} · cx ${st.complexity}/5 ${st.detail}`
        + (bulkCtx.doctrine ? ' · doctrine' : '') + (bulkCtx.spec ? ' · grammar' : '');
      if (applyingSub) applyingSub.textContent = bulkArt.style ? 'bent for this batch' : 'from the folder';
    }
  }

  function renderBulkArt() {
    const host = document.getElementById('bulk-art-body');
    if (!host) return;
    const st = bulkArtStyle();
    const chev = document.getElementById('bulk-art-chev');
    const summary = document.getElementById('bulk-art-summary');
    host.classList.toggle('hidden', !bulkArt.open);
    host.classList.toggle('flex', !!bulkArt.open);
    if (chev) chev.textContent = bulkArt.open ? 'expand_less' : 'expand_more';
    const overridden = bulkArt.style !== null;
    if (summary) summary.textContent = (overridden ? 'custom for this batch · '
      : (bulkArt.folderStyle ? `following ${bulkArt.folderStyleLabel} · ` : 'following the folder default · '))
      + `cx ${st.complexity}/5 · ${st.detail} detail`
      + (bulkArt.lockOverride !== null ? ' · lock overridden' : '');

    // The palette that rides the prompt, as swatches - the operator sees
    // the colours the answers are being held to.
    const pal = (state.palettes || []).find(p => p.active);
    const swatches = pal && pal.colours && pal.colours.length
      ? pal.colours.slice(0, 12).map(c => {
          const hx = typeof c === 'string' ? c : (c.hex || c.colour || '');
          return /^#[0-9A-Fa-f]{6}$/.test(hx)
            ? `<span class="inline-block w-4 h-4 rounded-md border border-white/25" style="background:${escapeHtml(hx)}" title="${escapeHtml(hx)}"></span>` : '';
        }).join('') : '';

    const lockText = bulkArt.lockOverride !== null ? bulkArt.lockOverride : bulkArt.folderLock;
    const lockFrom = bulkArt.lockOverride !== null ? 'this batch (override)'
      : (bulkDestinationFolder() || 'the whole studio');

    host.innerHTML = `
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider w-16 shrink-0">Budget</span>
        <div class="flex items-center gap-1">${[1,2,3,4,5].map(n =>
          artChip(String(n), +st.complexity === n, `data-art-cx="${n}"`, 'How elaborate each asset may be')).join('')}</div>
        <span class="font-mono text-[9px] text-zinc-600">complexity</span>
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider w-16 shrink-0">Detail</span>
        <div class="flex items-center gap-1">${ART_DETAIL.map(d =>
          artChip(d.toUpperCase(), st.detail === d, `data-art-detail="${d}"`)).join('')}</div>
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider w-16 shrink-0">Symmetry</span>
        <div class="flex items-center gap-1">${ART_SYMM.map(s =>
          artChip(s.toUpperCase(), st.symmetry === s, `data-art-symm="${s}"`)).join('')}</div>
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider w-14 shrink-0 ml-2">Shape</span>
        <div class="flex items-center gap-1">${ART_PROP.map(p =>
          artChip(p.toUpperCase(), st.proportions === p, `data-art-prop="${p}"`)).join('')}</div>
      </div>
      <div class="flex items-center gap-2 min-w-0 pt-1 border-t border-white/[0.06]">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider w-16 shrink-0">Palette</span>
        ${swatches || '<span class="font-mono text-[9.5px] text-zinc-600">none active — colours are free</span>'}
        ${pal ? `<span class="font-mono text-[9px] text-zinc-500 truncate">${escapeHtml(pal.name || '')}</span>` : ''}
      </div>
      <div class="flex flex-col gap-1 pt-1 border-t border-white/[0.06]">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider w-16 shrink-0">Lock</span>
          <span class="font-mono text-[9.5px] ${lockText ? 'text-zinc-300' : 'text-zinc-600'} truncate flex-1" title="${escapeHtml(lockText)}">${
            lockText ? escapeHtml(lockText.split('\n')[0].slice(0, 90)) : 'nothing set for ' + escapeHtml(lockFrom)}</span>
          <button type="button" class="font-mono text-[9px] text-zinc-500 hover:text-white underline tactile-btn shrink-0" id="bulk-art-lock-edit">${bulkArt.lockOverride !== null ? 'CLEAR' : 'OVERRIDE…'}</button>
        </div>
        <div class="font-mono text-[8.5px] text-zinc-600 pl-[4.4rem]">applies from ${escapeHtml(lockFrom)}</div>
      </div>
      ${overridden || bulkArt.lockOverride !== null ? `
      <div class="flex items-center gap-2 pt-1">
        <button type="button" class="font-mono text-[9px] text-zinc-500 hover:text-white underline tactile-btn" id="bulk-art-reset">BACK TO THE SAVED SETUP</button>
      </div>` : ''}`;

    const bend = fn => { fn(); renderBulkArt(); renderBulkStyleBanner(); buildBulkPrompt(); };
    host.querySelectorAll('[data-art-cx]').forEach(b => b.addEventListener('click', () =>
      bend(() => { bulkArt.style = { ...bulkArtStyle(), complexity: +b.dataset.artCx }; })));
    host.querySelectorAll('[data-art-detail]').forEach(b => b.addEventListener('click', () =>
      bend(() => { bulkArt.style = { ...bulkArtStyle(), detail: b.dataset.artDetail }; })));
    host.querySelectorAll('[data-art-symm]').forEach(b => b.addEventListener('click', () =>
      bend(() => { bulkArt.style = { ...bulkArtStyle(), symmetry: b.dataset.artSymm }; })));
    host.querySelectorAll('[data-art-prop]').forEach(b => b.addEventListener('click', () =>
      bend(() => { bulkArt.style = { ...bulkArtStyle(), proportions: b.dataset.artProp }; })));
    const edit = host.querySelector('#bulk-art-lock-edit');
    if (edit) edit.addEventListener('click', async () => {
      if (bulkArt.lockOverride !== null) {
        bulkArt.lockOverride = null;
        renderBulkArt(); renderBulkStyleBanner(); buildBulkPrompt();
        return;
      }
      const text = await askText({
        title: 'STYLE LOCK FOR THIS BATCH',
        label: 'One rule per line. It overrides the folder lock for this round only.',
        value: bulkArt.folderLock || '', multiline: true, confirmLabel: 'USE IT',
      });
      if (text === null) return;
      bulkArt.lockOverride = text.trim();
      renderBulkArt(); renderBulkStyleBanner(); buildBulkPrompt();
    });
    const reset = host.querySelector('#bulk-art-reset');
    if (reset) reset.addEventListener('click', () => {
      bulkArt.style = null; bulkArt.lockOverride = null;
      renderBulkArt(); renderBulkStyleBanner(); buildBulkPrompt();
    });
  }

  (function wireBulkArt() {
    const head = document.getElementById('bulk-art-head');
    if (head) head.addEventListener('click', () => {
      bulkArt.open = !bulkArt.open;
      renderBulkArt();
    });
    const fsel = document.getElementById('bulk-folder-select');
    if (fsel) fsel.addEventListener('change', async () => {
      // A different destination folder means a different lock ladder AND
      // a different folder line in the prompt: refresh the display, then
      // rebuild the prompt against the new folder.
      await loadBulkFolderLock();
      buildBulkPrompt();
    });
    // A typed new-folder name changes the banner too (the ladder of the
    // folder being typed, live).
    const fnew = document.getElementById('bulk-folder');
    if (fnew) fnew.addEventListener('input', () => renderBulkStyleBanner());
    // The include switches: every change repaints the confirmation line
    // and rebuilds the prompt, so what it says is always what it carries.
    [['bulk-ctx-brief', 'brief'], ['bulk-ctx-spec', 'spec'], ['bulk-ctx-anim', 'anim'],
     ['bulk-ctx-doctrine', 'doctrine'], ['bulk-ctx-lock', 'lock']].forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => {
        bulkCtx[key] = el.checked;
        renderBulkStyleBanner();
        buildBulkPrompt();
      });
    });
  })();

  /** The prompt for every item - ONE prompt, the grammar taught once.
   *
   * The old version asked for a full prompt per item and pasted them end
   * to end: N copies of the system briefing, the grammar and the style
   * lock, and an answer that read N output contracts. The batch builder
   * states each distinct track's grammar once, the style lock once, lists
   * the briefs, and asks for one fenced block per asset.
   *
   * The style and the lock come from the ART DIRECTION panel when it has
   * been bent; otherwise BOTH resolve from the DESTINATION folder - the
   * lock via the folder's ladder, the budget from the folder's scoped
   * style (styleFromFolder asks the server to do the resolving, so the
   * prompt and the banner can never disagree). */
  async function buildBulkPrompt() {
    const body = document.getElementById('bulk-prompt-body');
    if (!bulkItems.length) { body.textContent = ''; return; }
    body.textContent = 'building…';
    try {
      const folder = bulkDestinationFolder();
      const r = await withBusy('BUILDING ONE BATCH PROMPT…', () => apiCall('/api/prompt/batch', {
        method: 'POST',
        body: JSON.stringify({
          items: bulkItems.map(it => ({
            name: it.name || '', kind: it.track, instruction: it.brief,
          })),
          folder,
          style: bulkArtStyle(),
          // Not bent? The folder owns the budget: the server resolves it
          // from the folder's scoped style and tells us which level set it.
          styleFromFolder: bulkArt.style === null,
          // An empty lock means "the server resolves the destination
          // folder's own ladder" - which is the honest default. Only an
          // explicit override in the panel rides as text.
          styleLock: bulkArt.lockOverride || '',
          styleLockOn: bulkCtx.lock,
          // The include switches, the same leave-out row the sidebar owns.
          context: bulkCtx.brief,
          fullDsl: bulkCtx.spec,
          wantClips: bulkCtx.anim,
          doctrine: bulkCtx.doctrine,
        }),
      }));
      const all = r.prompt || '';
      body.textContent = all;
      const meta = document.getElementById('bulk-prompt-meta');
      meta.textContent = `ONE prompt · ${bulkItems.length} item(s) · ${all.length.toLocaleString()} chars`
        + ` · grammar stated ${r.kinds ? r.kinds.length : 1}x`
        + (bulkCtx.spec ? '' : ' · grammar skipped (already in chat)');
    } catch (err) {
      body.textContent = 'Could not build the prompt: ' + err.message;
    }
  }

  /** Match what came back against what was asked for. */
  function renderBulkMatch() {
    const host = document.getElementById('bulk-match');
    const note = document.getElementById('bulk-match-note');
    if (!host) return;
    const docs = intakeSplit(document.getElementById('bulk-results').value);
    const names = docs.map(d => (intakeDocName(d) || '').toLowerCase());
    const rows = bulkItems.map(it => {
      const want = (it.name || '').toLowerCase();
      const hit = want ? names.includes(want) : false;
      return { name: it.name || '(unnamed)', track: it.track, hit };
    });
    const extra = docs.length - rows.filter(r => r.hit).length;
    host.innerHTML = rows.map(r => `
      <div class="flex items-center gap-2 px-2 py-1 rounded-lg ${r.hit ? 'bg-emerald-400/[0.07] border-emerald-400/25' : 'bg-white/[0.03] border-white/[0.07]'} border min-w-0">
        <span class="material-symbols-outlined text-[12px] ${r.hit ? 'text-emerald-300' : 'text-zinc-600'}">${r.hit ? 'check_circle' : 'radio_button_unchecked'}</span>
        <span class="font-mono text-[10px] text-zinc-200 truncate flex-1">${escapeHtml(r.name)}</span>
        <span class="font-mono text-[9.5px] text-zinc-500 shrink-0">${r.track}</span>
      </div>`).join('');
    if (!docs.length) {
      note.textContent = bulkItems.length
        ? 'Nothing pasted yet. Documents are matched to items by name; anything extra is filed too.'
        : '';
      note.className = 'font-mono text-[10px] text-zinc-500 leading-snug';
    } else {
      const got = rows.filter(r => r.hit).length;
      note.textContent = `${docs.length} document(s) found · ${got} of ${rows.length} items matched by name`
        + (extra > 0 ? ` · ${extra} more will be filed on their own` : '');
      note.className = `font-mono text-[10px] leading-snug ${got === rows.length ? 'text-emerald-300' : 'text-amber-300'}`;
    }
  }

  function setBulkStage(n) {
    bulkStage = n;
    if (n >= 2) { parseBulkItems(); renderBulkItems(); }
    renderCreateMode();
    if (n === 2) { loadBulkFolderLock(); buildBulkPrompt(); renderBulkStyleBanner(); }
    if (n === 3) { renderBulkMatch(); document.getElementById('bulk-results').focus(); }
  }

  function bulkLines() {
    return document.getElementById('bulk-input').value
      .split('\n').map(l => l.trim().replace(/^[-*•]\s*/, '').trim()).filter(Boolean);
  }
  /** Descriptions or documents — the box takes either.
   *
   *  Pasting finished source into a box that wanted one-line briefs produced
   *  forty assets named after forty lines of code. Rather than scold, the
   *  modal reads what is actually there: if the text holds design documents
   *  they are compiled and filed, and if it holds plain lines they are briefs.
   */
  function bulkDocs() {
    return intakeSplit(document.getElementById('bulk-input').value);
  }
  function renderBulkTally() {
    const docs = bulkDocs();
    const t = document.getElementById('bulk-tally');
    const btn = document.getElementById('confirm-bulk-btn');
    const hint = document.getElementById('bulk-mode-hint');
    // Pasting source while DESCRIBE is selected used to create one asset per
    // line of code. Read what is actually there and switch, rather than scold.
    if (docs.length && !createMode.have) {
      createMode.have = true;
      if (docs.length > 1) createMode.batch = true;
      renderCreateMode();
      if (hint) hint.textContent = 'That is finished source, so I switched to THE OUTPUT ALREADY.';
      return;
    }
    if (docs.length) {
      const names = docs.map(intakeDocName);
      const known = names.filter(nm => nm && Object.values(state.projects).some(p => p.name === nm || p.id === nm));
      t.textContent = `${docs.length} design document${docs.length === 1 ? '' : 's'}`
        + ` · ${known.length} known · ${docs.length - known.length} new`;
      t.className = 'font-mono text-[10.5px] text-emerald-300';
      if (btn) btn.textContent = `COMPILE & FILE ${docs.length}`;
      return;
    }
    if (createMode.have) {
      t.textContent = 'nothing pasted yet';
      t.className = 'font-mono text-[10.5px] text-zinc-500';
      if (btn) btn.textContent = 'COMPILE & FILE';
      if (hint) hint.textContent = '';
      return;
    }
    const n = bulkLines().length;
    if (bulkStage === 2) {
      t.textContent = `${bulkItems.length} item(s) — nothing created yet`;
      t.className = 'font-mono text-[10.5px] text-zinc-500';
      if (btn) btn.textContent = 'I HAVE THE ANSWER';
      if (hint) hint.textContent = '';
      return;
    }
    if (bulkStage === 3) {
      const docs = intakeSplit(document.getElementById('bulk-results').value);
      t.textContent = docs.length
        ? `${docs.length} document(s) ready to compile`
        : `waiting for the answer to ${bulkItems.length} item(s)`;
      t.className = `font-mono text-[10.5px] ${docs.length ? 'text-emerald-300' : 'text-zinc-500'}`;
      if (btn) btn.textContent = docs.length ? `COMPILE & CREATE ${docs.length}` : 'COMPILE & CREATE';
      if (hint) hint.textContent = '';
      return;
    }
    t.textContent = n === 0 ? '0 assets' : `${n} brief${n === 1 ? '' : 's'}${n > 40 ? ' — over the 40 limit' : ''}`;
    t.className = `font-mono text-[10.5px] ${n > 40 ? 'text-amber-300' : 'text-zinc-500'}`;
    if (btn) btn.textContent = n ? `NEXT — PROMPTS FOR ${n}` : 'NEXT';
    if (hint) hint.textContent = '';
  }
  function openBulk(opts) {
    bulkModal.classList.remove('hidden'); bulkModal.classList.add('flex');
    const sel = document.getElementById('bulk-folder-select');
    sel.innerHTML = folderOptionsHtml();
    toggleBulkFolder();
    renderBulkFiling();
    if (opts && typeof opts.have === 'boolean') createMode.have = opts.have;
    if (opts && typeof opts.batch === 'boolean') createMode.batch = opts.batch;
    // A reopened modal starts at the beginning unless it is being resumed.
    if (!opts || !opts.keepStage) { bulkStage = 1; bulkItems = []; }
    // Each batch starts from the saved setup: no leftover bends from the
    // last round, same as the style card on the sidebar.
    bulkArt.style = null; bulkArt.lockOverride = null; bulkArt.folderLock = '';
    bulkArt.lockChain = []; bulkArt.folderStyle = null; bulkArt.folderStyleLabel = '';
    renderCreateMode();
    renderBulkStyleBanner();
    // The banner states the style for the folder that is SELECTED the
    // moment the popup opens - not only after a change. That is the whole
    // point of a confirmation: it is there before you look for it.
    loadBulkFolderLock();
    document.getElementById('bulk-input').focus();
  }
  function closeBulk() { bulkModal.classList.add('hidden'); bulkModal.classList.remove('flex'); }

  /** THE FILING OPTIONS BLOCK - the same module INTAKE and the batch
   *  workshop use, so CREATE answers the same question in the same words:
   *  when a pasted document names an asset that already exists, what
   *  happens? DECIDE PER NAME is the default here (CREATE is about new
   *  things; a collision is unexpected and worth a look), and the full
   *  toggle set is one click away. */
  function renderBulkFiling() {
    const host = document.getElementById('bulk-filing');
    if (!host) return;
    renderFilingOptions(host, {
      id: 'bulk', kind: 'paste',
      placements: ['ask', 'version', 'copy', 'replace'],
      defaultPlacement: 'ask',
      folderLabel: 'Folder (own field above is used for new assets)',
      showFolder: false,
      showTrack: false,
    });
  }
  /** The landing the CREATE round files under: the block's placement. */
  function bulkDupPlacement() {
    const fo = readFilingOptions(document.getElementById('bulk-filing'));
    return fo.placement || 'ask';
  }

  document.querySelectorAll('[data-create-have]').forEach(b =>
    b.addEventListener('click', () => {
      createMode.have = b.dataset.createHave === '1';
      document.getElementById('bulk-mode-hint').textContent = '';
      renderCreateMode();
      document.getElementById('bulk-input').focus();
    }));
  document.querySelectorAll('[data-create-batch]').forEach(b =>
    b.addEventListener('click', () => {
      createMode.batch = b.dataset.createBatch === '1';
      renderCreateMode();
      document.getElementById('bulk-input').focus();
    }));
  document.getElementById('bulk-group').addEventListener('change', () => renderCreateMode());
  document.getElementById('open-guided-btn').addEventListener('click', () => {
    closeBulk();
    openNewDesign();
  });
  function toggleBulkFolder() {
    const sel = document.getElementById('bulk-folder-select');
    const isNew = sel.value === '__new__';
    document.getElementById('bulk-folder-new-wrap').classList.toggle('hidden', !isNew);
    if (!isNew) document.getElementById('bulk-folder').value = '';
  }
  document.getElementById('close-bulk-btn').addEventListener('click', closeBulk);
  document.getElementById('cancel-bulk-btn').addEventListener('click', closeBulk);
  document.getElementById('bulk-folder-select').addEventListener('change', toggleBulkFolder);
  document.getElementById('bulk-input').addEventListener('input', renderBulkTally);
  bulkModal.addEventListener('click', e => { if (e.target === bulkModal) closeBulk(); });
  document.getElementById('confirm-bulk-btn').addEventListener('click', async () => {
    if (!requireServer()) return;
    const sel = document.getElementById('bulk-folder-select');
    const folder = sel.value === '__new__' ? document.getElementById('bulk-folder').value.trim() : sel.value.trim();
    const track = document.getElementById('bulk-track').value;
    const btn = document.getElementById('confirm-bulk-btn');

    // Source was pasted: compile and file it rather than naming assets after
    // lines of code.
    const docs = bulkDocs();
    if (createMode.have && !docs.length) {
      toast('NOTHING PASTED', 'Paste the design document, or switch to A DESCRIPTION.', 'warn');
      return;
    }
    if (docs.length) {
      const raw = document.getElementById('bulk-input').value;
      btn.disabled = true; btn.textContent = 'COMPILING…';
      busyOn(`COMPILING ${docs.length} DOCUMENT${docs.length === 1 ? '' : 'S'}…`);
      try {
        const boot = await fileIntake({
          text: raw, mode: 'auto', folder, track, style: activeStyle(),
          dup: bulkDupPlacement(),
          groupBatch: createMode.batch && document.getElementById('bulk-group').checked,
          batchLabel: '' });
        if (boot === null) { toast('INTAKE CANCELLED', 'Nothing was written.', 'warn'); return; }
        const rows = boot.intake || [];
        const pass = rows.filter(r => r.status === 'PASS').length;
        document.getElementById('bulk-input').value = '';
        renderBulkTally();
        closeBulk();
        renderIntakeResults(rows);
        markFresh(rows.filter(r => r.projectId).map(r => r.projectId));
        await afterMutation(boot, 'DOCUMENTS FILED',
          `${rows.length} document${rows.length === 1 ? '' : 's'} · ${pass} compiling`
          + (rows.length - pass ? ` · ${rows.length - pass} with errors` : ''),
          rows.length - pass ? 'warn' : 'ok');
      } catch (err) { toast('INTAKE FAILED', err.message, 'err'); }
      finally { busyOff(); btn.disabled = false; renderBulkTally(); }
      return;
    }

    // ---- the staged describe path -------------------------------------
    if (bulkStage === 1) {
      const items = parseBulkItems();
      if (!items.length) {
        toast('NOTHING TO DESCRIBE', 'One description per line, or paste finished documents.', 'warn');
        return;
      }
      if (!createMode.batch && items.length > 1) {
        // Several lines is a batch whatever the switch says; say so and
        // switch, rather than refusing and losing the typing.
        createMode.batch = true;
        document.getElementById('bulk-mode-hint').textContent =
          `${items.length} lines, so I switched to SEVERAL.`;
      }
      setBulkStage(2);
      return;
    }
    if (bulkStage === 2) { setBulkStage(3); return; }

    // Step 3: compile what came back. Nothing has been created until now,
    // so a reply that compiles produces finished assets in one go.
    const out = document.getElementById('bulk-results').value;
    const back = intakeSplit(out);
    if (!back.length) {
      toast('NOTHING PASTED', 'Paste the AI\u2019s answer, or use FILE AS BRIEFS to keep the list.', 'warn');
      return;
    }
    btn.disabled = true; btn.textContent = 'COMPILING\u2026';
    busyOn(`COMPILING ${back.length} DOCUMENT${back.length === 1 ? '' : 'S'}\u2026`);
    try {
      const briefs = {};
      bulkItems.forEach(it => { if (it.name) briefs[it.name] = it.brief; });
      const boot = await fileIntake({
        text: out, mode: 'auto', folder, track, style: activeStyle(),
        briefs,
        dup: bulkDupPlacement(),
        groupBatch: createMode.batch && document.getElementById('bulk-group').checked,
        batchLabel: '',
      });
      if (boot === null) { toast('INTAKE CANCELLED', 'Nothing was written.', 'warn'); return; }
      const rows = boot.intake || [];
      const pass = rows.filter(r => r.status === 'PASS').length;
      document.getElementById('bulk-input').value = '';
      document.getElementById('bulk-results').value = '';
      bulkItems = [];
      bulkStage = 1;
      renderCreateMode();
      closeBulk();
      renderIntakeResults(rows);
      markFresh(rows.filter(r => r.projectId).map(r => r.projectId));
      await afterMutation(boot, 'BATCH FILED',
        `${rows.length} asset${rows.length === 1 ? '' : 's'} \u00b7 ${pass} compiling`
        + (rows.length - pass ? ` \u00b7 ${rows.length - pass} with errors` : ''),
        rows.length - pass ? 'warn' : 'ok');
    } catch (err) { toast('INTAKE FAILED', err.message, 'err'); }
    finally { busyOff(); btn.disabled = false; renderBulkTally(); }
  });

  document.getElementById('bulk-back-btn').addEventListener('click', () => {
    if (bulkStage > 1) setBulkStage(bulkStage - 1);
  });
  document.querySelectorAll('[data-bulk-step]').forEach(b =>
    b.addEventListener('click', () => {
      const n = +b.dataset.bulkStep;
      // Forward only once there is something to carry forward.
      if (n > 1 && !parseBulkItems().length) {
        toast('DESCRIBE THEM FIRST', 'Step 1 needs at least one line.', 'warn');
        return;
      }
      setBulkStage(n);
    }));
  document.getElementById('bulk-prompt-copy').addEventListener('click', async () => {
    const txt = document.getElementById('bulk-prompt-body').textContent || '';
    if (!txt.trim()) return;
    try {
      copyResultToast(await copyTextRobust(txt), 'PROMPTS COPIED',
        `${bulkItems.length} item(s) in one copy`);
      setBulkStage(3);
    } catch { toast('COPY FAILED', 'Select the text and copy it by hand.', 'warn'); }
  });
  document.getElementById('bulk-results').addEventListener('input', () => {
    renderBulkMatch(); renderBulkTally();
  });
  document.getElementById('bulk-briefs-btn').addEventListener('click', () => fileBulkAsBriefs());

  /** The old behaviour, kept on purpose: file the briefs with no documents.
   *  Useful for reserving names before the answers exist - just not the
   *  thing that should happen by default. */
  async function fileBulkAsBriefs() {
    if (!requireServer()) return;
    const items = parseBulkItems();
    if (!items.length) { toast('NOTHING TO FILE', 'Describe them in step 1 first.', 'warn'); return; }
    const sel = document.getElementById('bulk-folder-select');
    const folder = sel.value === '__new__' ? document.getElementById('bulk-folder').value.trim() : sel.value.trim();
    busyOn(`FILING ${items.length} BRIEF${items.length === 1 ? '' : 'S'}\u2026`);
    try {
      const boot = await apiCall('/api/projects/bulk', {
        method: 'POST',
        body: JSON.stringify({
          items: items.map(it => (it.name ? `${it.name}: ${it.brief}` : it.brief)),
          track: document.getElementById('bulk-track').value, folder,
          groupBatch: createMode.batch && document.getElementById('bulk-group').checked,
          batchLabel: '' }),
      });
      const made = boot.created || [];
      bulkItems = []; bulkStage = 1;
      document.getElementById('bulk-input').value = '';
      renderCreateMode(); closeBulk();
      await afterMutation(boot, 'BRIEFS FILED',
        `${made.length} asset${made.length === 1 ? '' : 's'} with no document yet`, 'ok');
    } catch (err) { toast('FILE FAILED', err.message, 'err'); }
    finally { busyOff(); }
  }

