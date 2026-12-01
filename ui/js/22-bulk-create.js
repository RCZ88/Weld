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
        <select class="shrink-0 bg-black/50 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200" data-bulk-track="${i}">
          ${['model', 'prop', 'texture', 'structure'].map(k => opt(k, it.track)).join('')}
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

  /** The prompt for every item - ONE prompt, the grammar taught once.
   *
   * The old version asked for a full prompt per item and pasted them end
   * to end: N copies of the system briefing, the grammar and the style
   * lock, and an answer that read N output contracts. The batch builder
   * states each distinct track's grammar once, the style lock once, lists
   * the briefs, and asks for one fenced block per asset. */
  async function buildBulkPrompt() {
    const body = document.getElementById('bulk-prompt-body');
    if (!bulkItems.length) { body.textContent = ''; return; }
    body.textContent = 'building…';
    try {
      const fsel = document.getElementById('bulk-folder-select');
      const folder = fsel.value === '__new__'
        ? document.getElementById('bulk-folder').value.trim() : fsel.value.trim();
      const r = await withBusy('BUILDING ONE BATCH PROMPT…', () => apiCall('/api/prompt/batch', {
        method: 'POST',
        body: JSON.stringify({
          items: bulkItems.map(it => ({
            name: it.name || '', kind: it.track, instruction: it.brief,
          })),
          folder,
          style: activeStyle(),
          styleLock: state.settings.styleLock || '',
          styleLockOn: true,
          wantClips: true,
        }),
      }));
      const all = r.prompt || '';
      body.textContent = all;
      const meta = document.getElementById('bulk-prompt-meta');
      meta.textContent = `ONE prompt · ${bulkItems.length} item(s) · ${all.length.toLocaleString()} chars`
        + ` · grammar stated ${r.kinds ? r.kinds.length : 1}x`; 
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
    if (n === 2) buildBulkPrompt();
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
    if (opts && typeof opts.have === 'boolean') createMode.have = opts.have;
    if (opts && typeof opts.batch === 'boolean') createMode.batch = opts.batch;
    // A reopened modal starts at the beginning unless it is being resumed.
    if (!opts || !opts.keepStage) { bulkStage = 1; bulkItems = []; }
    renderCreateMode();
    document.getElementById('bulk-input').focus();
  }
  function closeBulk() { bulkModal.classList.add('hidden'); bulkModal.classList.remove('flex'); }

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
      await navigator.clipboard.writeText(txt);
      toast('PROMPTS COPIED', `${bulkItems.length} item(s) in one copy`, 'ok');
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

