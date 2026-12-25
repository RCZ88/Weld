/* =====================================================================
 * DesignBridge Studio - 70-selbatch.js
 * SELECT BATCH PROCESSES - the batch door ON the selection.
 *
 * The batch workshop rounds worked on folders. But the operator's mental
 * model is: "I ticked THESE twelve assets - now do something to them."
 * Selecting multiple assets now offers BATCH PROCESSES right in the
 * selection bar's menu, and the dialog that opens is a menu of every
 * batch operation the studio has, aimed at the ticked set - not at a
 * folder the assets may not even share.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* The registry of batch processes. Each entry says what it does to a
   * selection, whether it applies (some need models only), and how to
   * start it. The modal is just this list, rendered. */
  function selBatchOps(ids) {
    const n = ids.length;
    const models = ids.filter(id => !['texture'].includes(resolvedTrack(state.projects[id] || {})));
    // (2026.12.23-9) THE FIX OP IS NEVER DEAD-GATED AGAIN. "it doesnt
    // select" - the op was disabled when the CLIENT's stale project cache
    // said all was clean, while the server census (other tabs, MCP, the
    // plan runner) knew better. The badge still hints what the client
    // believes; the SERVER scan decides what the round really holds.
    const clientBroken = ids.filter(id => {
      const p = state.projects[id] || {};
      const head = (p.commits || []).find(c => c.id === p.headCommitId) || (p.commits || []).slice(-1)[0];
      return head && ((head.status || 'PASS') !== 'PASS' || head.errors);
    });
    const broken = clientBroken;
    const rigs = ids.filter(id => {
      const p = state.projects[id] || {};
      return resolvedTrack(p) === 'model';
    });
    const pal = (state.palettes || []).find(x => x.active) || null;
    return [
      { id: 'fix', icon: 'healing', label: 'FIX THE ERRORS',
        title: `One repair prompt for every broken asset in the selection, one reply, filed as their next revisions`,
        badge: clientBroken.length ? `${clientBroken.length} broken` : `no known errors - the scan decides`,
        run: () => selBatchFix(ids, ids) },
      // (2026.12.5-3) THE CUSTOM EDIT ROUND - "basically all of the
      // features of what you can do on a single model should have their
      // batch version... where the user can edit and give custom
      // instruction on those." One instruction, every selected asset,
      // one reply, filed as their next revisions.
      { id: 'custom', icon: 'edit_note', label: 'CUSTOM EDIT…',
        title: 'Write one instruction - it is applied to every selected asset, one reply, filed as their next revisions',
        badge: `${n} document(s)`,
        run: () => selBatchCustomEdit(ids) },
      { id: 'restyle', icon: 'palette', label: 'RESTYLE',
        title: 'Apply one style lock to every asset in the selection - the folder\'s own lock is the default contract',
        badge: `${models.length} asset(s)`,
        disabled: !models.length,
        run: () => selBatchRestyle(ids) },
      // (2026.12.15-2) THE ACTIVE PALETTE, ONE CLICK: the restyle round
      // with the region's own body as the style lock - "apply the
      // palette to these" without retyping a word of it.
      ...(pal ? [{ id: 'palrestyle', icon: 'format_color_fill', label: `RESTYLE WITH ${pal.name.toUpperCase()}`,
        title: `The active region's palette becomes the style lock for every selected asset - one prompt, one reply, filed as their next revisions`,
        badge: `${(pal.colors || []).length} colours · ${models.length} asset(s)`,
        disabled: !models.length,
        run: async () => {
          await selBatchRestyle(ids);
          const lock = document.getElementById('bw-lock');
          if (lock) {
            lock.value = `REGION / VARIANT: ${pal.name}\n${pal.body || ''}`;
            lock.dispatchEvent(new Event('input', { bubbles: true }));
          }
        } }] : []),
      { id: 'map', icon: 'texture', label: 'MAP TEXTURES',
        title: 'Bind library textures onto many assets at once, by picture',
        badge: `${models.length} model(s)/prop(s)`,
        disabled: !models.length,
        // (2026.12.17-3) The ticked set TRAVELS: the modal opens with
        // exactly these models pre-ticked. (It used to open on a clean
        // sheet - and setSelectMode(false) below wipes state.selection,
        // so the selection was gone before the modal could read it.)
        run: () => { setSelectMode(false); openBatchMapping(models); } },
      // (2026.12.6-2) FULL CUSTOMIZATION BATCH: one AI-authored JSON for
      // every configuration surface - the animation requirement each
      // SELECTED model must arrive with, plus texture bindings,
      // blockshape, target size, track, folder, rename - not just the
      // folder-scoped half (85-customize.js).
      { id: 'customize', icon: 'tune', label: 'CUSTOMIZE (JSON)…',
        title: 'One AI JSON for everything these models need: their own animation requirement, textures, blockshape, size, track, folder, rename',
        badge: `${n} asset(s)`,
        run: () => { setSelectMode(false); openBatchCustomize(ids); } },
      { id: 'animate', icon: 'animation', label: 'ANIMATE',
        title: 'Clips for the selection\'s rigs - one prompt, one reply',
        badge: `${rigs.length} rig(s)`,
        disabled: !rigs.length,
        run: () => { setSelectMode(false); document.getElementById('open-animate-btn')?.click(); } },
      // (2026.12.5-3) ADD MISSING ANIMATIONS: judged against each rig's
      // folder lock - only the rigs that MISS required clips ride the
      // round, and the prompt asks for exactly what each one lacks.
      { id: 'anims', icon: 'motion_photos_on', label: 'ADD MISSING ANIMATIONS',
        title: 'Check every selected rig against its folder\'s required clips, then one prompt for exactly the ones missing them',
        badge: `${rigs.length} rig(s)`,
        disabled: !rigs.length,
        run: () => selBatchMissingAnims(ids, rigs) },
      { id: 'contents', icon: 'content_copy', label: 'COPY THE CONTENTS',
        title: 'Every selected asset\'s current document, each under its name - for a chat that needs the sources',
        badge: `${n} document(s)`,
        run: () => selBatchCopyContents(ids) },
      // (2026.12.5-3) LINT THE SET: the boxmodel lint (R1-R10) across the
      // selection - what fix-the-errors reads, as a read-out first.
      { id: 'lint', icon: 'rule', label: 'LINT THE SET',
        title: 'Run the boxmodel lint (R1-R10) on every selected model - the report, before any round trip',
        badge: `${models.length} model(s)`,
        disabled: !models.length,
        run: () => selBatchLint(models) },
      { id: 'resize', icon: 'open_in_full', label: 'BATCH RESIZE',
        title: 'Scale every selected asset\'s geometry by one factor (or fit each to a height), filed as their next revisions',
        badge: `${n} asset(s)`,
        run: () => selBatchResize(ids) },
      { id: 'prompt', icon: 'quiz', label: 'ONE BATCH PROMPT',
        title: 'The batch-create prompt aimed at the selection\'s slots - new takes for each, one reply',
        badge: `${n} target(s)`,
        run: () => { setSelectMode(false); setBulkMode('selected'); } },
      { id: 'rename', icon: 'drive_file_rename_outline', label: 'RENAME FROM A LIST',
        title: 'Rename the selected assets from a pasted list',
        badge: `${n} name(s)`,
        run: () => { openRename('assets'); } },
      { id: 'export', icon: 'download', label: 'EXPORT',
        title: 'Zip the selection in the format the bar is set to',
        badge: `${n} file(s)`,
        run: () => { exportAssets(ids.slice(), selOpts.assets.fmt, selOpts.assets.scope, state.verSelection || []); } },
      { id: 'delete', icon: 'delete', label: 'DELETE', danger: true,
        title: `Delete ${n} asset(s) and every revision in ${n === 1 ? 'it' : 'them'}`,
        badge: 'cannot be undone',
        run: async () => {
          setSelectMode(false);
          const names = ids.slice(0, 4).map(id => (state.projects[id] || {}).name || id);
          if (!await askConfirm({
            title: `Delete ${n} asset${n === 1 ? '' : 's'}`, danger: true,
            body: names.join(', ') + (n > 4 ? `, and ${n - 4} more` : '')
              + `\n\nEvery revision in ${n === 1 ? 'it' : 'them'} goes too. This cannot be undone.`,
          })) return;
          await selectionAction('delete', {}, 'ASSETS DELETED');
        } },
    ];
  }

  /* ------------------------------------------------------------------ *
   * The modal: one card per process, the selection named at the top.
   * ------------------------------------------------------------------ */
  function selBatchDom() {
    let root = document.getElementById('selbatch-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'selbatch-modal';
    root.className = 'hidden fixed inset-0 z-[132] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="glass-pod-panel w-full max-w-2xl max-h-[90vh] rounded-[24px] p-5 flex flex-col gap-3 animate-modal-in relative">
        <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent"></div>
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center text-zinc-100 shrink-0">
              <span class="material-symbols-outlined text-[15px]">checklist</span>
            </div>
            <div class="min-w-0">
              <h2 class="font-mono text-xs font-bold text-white" id="selbatch-title">BATCH PROCESSES</h2>
              <p class="font-mono text-[10.5px] text-zinc-400 truncate" id="selbatch-sub"></p>
            </div>
          </div>
          <button class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0" id="selbatch-close">
            <span class="material-symbols-outlined text-[15px]">close</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-1.5" id="selbatch-list"></div>
        <div class="font-mono text-[9.5px] text-zinc-500 leading-snug pt-1.5 border-t border-white/[0.08]">
          Rounds that ask an AI compile ONE prompt for the whole selection; the answer is pasted back and filed as each asset's next revision. Nothing is written until you paste and file.</div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) selBatchClose(); });
    root.querySelector('#selbatch-close').addEventListener('click', selBatchClose);
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) selBatchClose();
    });
    return root;
  }

  function selBatchClose() {
    const root = document.getElementById('selbatch-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  function openSelBatch(ids) {
    const list = (ids || []).filter(id => state.projects[id]);
    if (!list.length) { toast('NOTHING SELECTED', 'Tick some assets first.', 'warn'); return; }
    const root = selBatchDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    const names = list.map(id => (state.projects[id] || {}).name || id);
    // (2026.12.15-2) THE TITLE SAYS WHAT IT IS: multi-select then edit/
    // fix/change is MULTI-EDIT - the operator's own words, not a menu
    // name nobody could find.
    document.getElementById('selbatch-title').textContent =
      `MULTI-EDIT — ${list.length} ASSET${list.length === 1 ? '' : 'S'}`;
    document.getElementById('selbatch-sub').textContent =
      names.slice(0, 6).join(', ') + (names.length > 6 ? `, +${names.length - 6} more` : '');
    const host = document.getElementById('selbatch-list');
    host.innerHTML = selBatchOps(list).map(op => `
      <button ${op.disabled ? 'disabled' : ''} data-selbatch="${op.id}" title="${escapeHtml(op.title || '')}"
        class="flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border text-left tactile-btn ${
          op.disabled ? 'opacity-40 cursor-not-allowed border-white/[0.05] bg-white/[0.02]'
          : op.danger ? 'border-red-400/25 bg-red-400/[0.06] hover:bg-red-400/[0.12]'
          : 'border-white/[0.09] bg-white/[0.04] hover:bg-white/[0.09]'}">
        <span class="material-symbols-outlined text-[16px] ${op.danger ? 'text-red-300' : 'text-sky-300'} shrink-0">${op.icon}</span>
        <span class="min-w-0 flex-1">
          <span class="block font-mono text-[11px] font-bold ${op.danger ? 'text-red-200' : 'text-zinc-100'}">${escapeHtml(op.label)}</span>
          <span class="block font-mono text-[9.5px] text-zinc-500 leading-snug">${escapeHtml(op.title || '')}</span>
        </span>
        ${op.badge ? `<span class="font-mono text-[8.5px] px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-zinc-400 shrink-0">${escapeHtml(op.badge)}</span>` : ''}
      </button>`).join('');
    host.querySelectorAll('[data-selbatch]').forEach(b =>
      b.addEventListener('click', () => {
        const op = selBatchOps(list).find(o => o.id === b.dataset.selbatch);
        if (!op || op.disabled) return;
        selBatchClose();
        op.run();
      }));
  }
  window.openSelBatch = openSelBatch;

  /* ------------------------------------------------------------------ *
   * COPY THE CONTENTS, IMPLEMENTED AT LAST. The menu has offered this
   * since the selection batch was born - and clicking it threw
   * ReferenceError, because the function was never written. "im unable
   * to copy the model sources when selecting multiple model" was the
   * whole bug. Every ticked asset's head document rides one copy, each
   * fenced and named, so a chat that needs the sources gets them in one
   * paste.
   * ------------------------------------------------------------------ */
  async function selBatchCopyContents(ids) {
    if (!requireServer()) return;
    busyOn('COLLECTING THE SOURCES…', `${ids.length} document(s)`);
    try {
      const rows = [];
      for (const id of ids.slice(0, 200)) {
        const p = state.projects[id];
        if (!p) continue;
        const head = (p.commits || []).find(c => c.id === p.headCommitId)
          || (p.commits || []).slice(-1)[0];
        if (!head) continue;
        let src = '';
        try {
          // The lazy full view: one asset's whole history, dsl included.
          const full = await apiCall(`/api/asset/${encodeURIComponent(id)}`, { method: 'GET' });
          const commits = (full && full.project && full.project.commits) || [];
          const h = commits.find(c => c.id === p.headCommitId)
            || commits[commits.length - 1] || {};
          src = h.dsl || '';
        } catch (err) {
          src = `/* could not read: ${err.message} */`;
        }
        rows.push({ name: p.name || id, track: resolvedTrack(p),
                    tag: head.tag || '', status: head.status || '', src });
      }
      if (!rows.length) { toast('NOTHING TO COPY', 'The ticked assets have no revisions.', 'warn'); return; }
      const text = rows.map(r =>
        `# ${r.name} — ${r.track} — ${r.tag} ${r.status}\n`
        + '```\n' + (r.src || '').trim() + '\n```').join('\n\n');
      await copyResultToast(await copyTextRobust(text), 'SOURCES COPIED',
        `${rows.length} document(s), ${(text.length / 1000).toFixed(1)}k chars - paste them into any chat.`);
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    finally { busyOff(); }
  }
  window.selBatchCopyContents = selBatchCopyContents;

  /* ------------------------------------------------------------------ *
   * RESTYLE, AIMED AT THE SELECTION - also a ReferenceError until now.
   * The batch workshop's restyle round with BW.selIds preset, so the
   * folder select steps aside exactly like the selection's FIX round.
   * ------------------------------------------------------------------ */
  async function selBatchRestyle(ids) {
    const root = bwDom();
    BW.mode = 'restyle';
    BW.selIds = ids.slice();
    root.classList.remove('hidden');
    root.classList.add('flex');
    document.getElementById('bw-title').textContent = 'BATCH RESTYLE — THE SELECTION';
    document.getElementById('bw-sub').textContent =
      `one style lock, ${ids.length} ticked asset(s), one prompt, one reply, filed as their next revisions`;
    document.getElementById('bw-lock-wrap').classList.remove('hidden');
    document.getElementById('bw-lock-wrap').classList.add('flex');
    const sel = document.getElementById('bw-folder');
    sel.innerHTML = folderOptionsHtml();
    const note = sel.parentElement.querySelector('label');
    if (note) note.textContent = 'Folder (a selection round ignores this)';
    document.getElementById('bw-lock').value = '';
    document.getElementById('bw-answer').value = '';
    const folders = {};
    (ids || []).forEach(id => {
      const f = String((state.projects[id] || {}).folder || '').trim();
      if (f) folders[f] = (folders[f] || 0) + 1;
    });
    BW.folder = Object.keys(folders).sort((a, b) => folders[b] - folders[a])[0] || '';
    bwRenderFiling();
    await selBatchScan();
  }
  window.selBatchRestyle = selBatchRestyle;

  /* ------------------------------------------------------------------ *
   * BATCH RESIZE - one factor across the ticked set (or a target height
   * each asset is fitted to), filed as each asset's next revision by
   * the same /api/assets/resize the plan runner uses.
   * ------------------------------------------------------------------ */
  async function selBatchResize(ids) {
    if (!ids || !ids.length) return;
    const names = ids.map(id => (state.projects[id] || {}).name || id);
    const how = await askText({
      title: `BATCH RESIZE — ${ids.length} ASSET${ids.length === 1 ? '' : 'S'}`,
      icon: 'open_in_full',
      label: 'The factor (e.g. 0.75 for 25% smaller), or height=<voxels> to fit each',
      help: 'Geometry only - colours, clips, timings and angles are untouched. '
        + 'Each result lands as that asset\'s NEXT REVISION, so the previous size is one checkout away. '
        + 'Measure first: the size read in a plan answers each asset\'s current voxels and metres.',
      placeholder: '0.75   (or: height=32)',
      confirmLabel: 'RESIZE',
      body: names.slice(0, 6).join(', ') + (names.length > 6 ? `, +${names.length - 6} more` : ''),
    });
    if (how === null) return;
    const v = String(how || '').trim().toLowerCase();
    if (!v) return;
    let body = { ids: ids.slice() };
    const m = v.match(/^height\s*=\s*([0-9.]+)$/);
    if (m) body.targetHeight = parseFloat(m[1]);
    else if (/^[0-9.]+$/.test(v)) body.factor = parseFloat(v);
    else { toast('NOT A FACTOR', 'Type a number like 0.75, or height=32 to fit each to a height.', 'warn'); return; }
    busyOn('RESIZING…', `${ids.length} asset(s)`);
    try {
      const boot = await apiCall('/api/assets/resize', { method: 'POST', body: JSON.stringify(body) });
      const rows = boot.resize || [];
      const ok = rows.filter(r => r.ok).length;
      const bad = rows.filter(r => !r.ok);
      await afterMutation(boot, 'BATCH RESIZE DONE',
        `${ok} of ${rows.length} scaled${bad.length ? ` · ${bad.length} refused: ${bad[0].error}` : ''}`,
        bad.length ? 'warn' : 'ok');
    } catch (err) { toast('RESIZE FAILED', err.message, 'err'); }
    finally { busyOff(); }
  }
  window.selBatchResize = selBatchResize;

  /* ------------------------------------------------------------------ *
   * FIX, aimed at the selection. The batch-fix modal, preset to the
   * selected ids: the endpoint already accepts an explicit list.
   * ------------------------------------------------------------------ */
  async function selBatchFix(ids, broken) {
    const root = bwDom();
    if (typeof requireServer === 'function' && !requireServer()) return;
    BW.mode = 'fix';
    BW.selIds = ids.slice();
    BW.unfiled = false;
    root.classList.remove('hidden');
    root.classList.add('flex');
    document.getElementById('bw-title').textContent = 'BATCH FIX — THE SELECTION';
    document.getElementById('bw-sub').textContent =
      `${ids.length} ticked asset(s) in the round; one prompt, one reply, all fixed at once`;
    document.getElementById('bw-lock-wrap').classList.add('hidden');
    document.getElementById('bw-lock-wrap').classList.remove('flex');
    // (2026.12.23-9) THE SCOPE UI TELLS THE TRUTH. The chips row and the
    // folder picker belonged to folder rounds; on a selection round they
    // were live controls that silently rescoped nothing - now they are
    // hidden, and the picker is inert, so a misclick cannot wreck the
    // ticked set. "FIX THESE" from the error center arrives here too.
    const chipsWrap = document.getElementById('bw-chips-wrap');
    if (chipsWrap) chipsWrap.classList.add('hidden');
    const sel = document.getElementById('bw-folder');
    sel.innerHTML = folderOptionsHtml();
    sel.disabled = true;
    // The folder select is inert for a selection round; the label says so.
    const note = sel.parentElement.querySelector('label');
    if (note) note.textContent = 'Folder (a selection round ignores this)';
    document.getElementById('bw-answer').value = '';
    // Versions go back to each ticked asset WHERE IT LIVES; the filing
    // block's folder field only matters for copies and unmatched names,
    // and the most common folder among the selection is the default.
    const folders = {};
    (ids || []).forEach(id => {
      const f = String((state.projects[id] || {}).folder || '').trim();
      if (f) folders[f] = (folders[f] || 0) + 1;
    });
    BW.folder = Object.keys(folders).sort((a, b) => folders[b] - folders[a])[0] || '';
    bwRenderFiling();
    // The RESCAN button names the round it rescans.
    const rb = document.getElementById('bw-rescan');
    if (rb) rb.textContent = 'RESCAN THE SELECTION';
    await selBatchScan();
  }

  async function selBatchScan() {
    // (2026.12.23-9) THE SAME PROTECTIONS THE FOLDER SCAN HAS: a seq guard
    // (two rapid RESCANs painted out of order before) and the offline
    // null answer (which crashed the scan with an unhandled rejection).
    const seq = ++BW.seq;
    BW.scanDone = false; BW.scanning = true;
    const scanHost = document.getElementById('bw-scan');
    scanHost.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">scanning the selection…</div>';
    document.getElementById('bw-prompt').textContent = '';
    let r;
    try {
      // (2026.12.5-3) A CUSTOM EDIT round carries the operator's own
      // instruction; everything else is the same one-prompt machinery.
      const ep = BW.mode === 'custom' ? '/api/prompt/editbatch' : '/api/prompt/fixbatch';
      const body = BW.mode === 'custom'
        ? { projectIds: BW.selIds || [], instruction: BW.instruction || '',
            includeSource: BW.includeSource, doctrine: BW.doctrine }
        : { projectIds: BW.selIds || [], includeSource: BW.includeSource,
            doctrine: BW.doctrine };
      r = await withBusy('SCANNING THE SELECTION…', () => apiCall(ep, {
        method: 'POST',
        body: JSON.stringify(body) }));
    } catch (err) {
      BW.scanning = false;
      scanHost.innerHTML = `<div class="font-mono text-[10px] text-red-300">scan failed: ${escapeHtml(err.message)}
        <button class="ec-act ml-2" id="bw-scan-retry">RESCAN THE SELECTION</button></div>`;
      const rb2 = scanHost.querySelector('#bw-scan-retry');
      if (rb2) rb2.addEventListener('click', () => selBatchScan());
      return;
    }
    if (seq !== BW.seq) return;
    if (!r) {
      BW.scanning = false;
      scanHost.innerHTML = `<div class="font-mono text-[10px] text-red-300">the studio server is not answering - start studio_server.py, then rescan.
        <button class="ec-act ml-2" id="bw-scan-retry">RESCAN THE SELECTION</button></div>`;
      const rb2 = scanHost.querySelector('#bw-scan-retry');
      if (rb2) rb2.addEventListener('click', () => selBatchScan());
      return;
    }
    BW.scanning = false; BW.scanDone = true;
    if (BW.mode === 'custom') {
      const items = r.items || [];
      const skipped = r.skipped || [];
      if (!items.length) {
        scanHost.innerHTML = `<div class="font-mono text-[10px] text-red-300">nothing to edit - ${escapeHtml((skipped[0] || 'no compiled documents in the selection'))}</div>`;
        document.getElementById('bw-prompt').textContent = '';
        document.getElementById('bw-prompt-meta').textContent = '';
        return;
      }
      scanHost.innerHTML = `
        <div class="flex items-center gap-2 flex-wrap">
          <span class="material-symbols-outlined text-[14px] text-amber-300">edit_note</span>
          <span class="font-mono text-[10.5px] text-zinc-200">${items.length} asset(s) get the instruction</span>
          ${r.waiting && r.waiting.length ? `<span class="font-mono text-[9.5px] text-zinc-500">+ ${r.waiting.length} in the next round</span>` : ''}
          ${skipped.length ? `<span class="font-mono text-[9.5px] text-zinc-500">· ${skipped.length} skipped (no compiled document)</span>` : ''}
        </div>
        <div class="flex flex-wrap gap-1">${items.map(it =>
          `<span class="px-1.5 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.09] font-mono text-[9px] text-zinc-300" title="${escapeHtml(it.folder || 'unfiled')}/">${escapeHtml(it.name)} <span class="text-zinc-600">${it.kind}</span></span>`).join('')}</div>`;
    } else {
      BW.broken = r.broken || [];
      BW.waiting = r.waiting || [];
      if (!BW.broken.length) {
        scanHost.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[14px] text-emerald-300">verified</span>
          <span class="font-mono text-[10.5px] text-emerald-200">Every ticked asset compiles — nothing to repair.</span>
        </div>`;
      } else {
        scanHost.innerHTML = `
        <div class="flex items-center gap-2 flex-wrap">
          <span class="material-symbols-outlined text-[14px] text-amber-300">error</span>
          <span class="font-mono text-[10.5px] text-zinc-200">${BW.broken.length} broken asset(s) in the selection</span>
          <span class="flex-1"></span>
          <span class="font-mono text-[9px] text-zinc-500">${BW.broken.reduce((s, b) => s + (b.errors || 1), 0)} error(s) total</span>
        </div>
        <div class="flex flex-wrap gap-1">${BW.broken.map(b =>
          `<span class="px-1.5 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.09] font-mono text-[9px] text-zinc-300">${escapeHtml(b.name)} <span class="text-red-300">${b.errors}e</span></span>`).join('')}</div>`;
      }
    }
    BW.prompt = r.prompt || '';
    document.getElementById('bw-prompt').textContent = BW.prompt || '(nothing to ask - every ticked asset compiles)';
    document.getElementById('bw-prompt-meta').textContent = BW.prompt
      ? `${BW.prompt.length.toLocaleString()} chars` : '';
  }

  /* The lint report's own modal - one read-out card, closable, that
   * never touches any other window. */
  function selBatchReportDom(title, html) {
    let root = document.getElementById('selbatch-report-modal');
    if (root) { root.remove(); }
    root = document.createElement('div');
    root.id = 'selbatch-report-modal';
    root.className = 'fixed inset-0 z-[132] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="glass-pod-panel w-full max-w-xl max-h-[86vh] rounded-[24px] p-5 flex flex-col gap-3 animate-modal-in relative">
        <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent"></div>
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center text-zinc-100 shrink-0">
              <span class="material-symbols-outlined text-[15px]">rule</span>
            </div>
            <h2 class="font-mono text-xs font-bold text-white">${escapeHtml(title)}</h2>
          </div>
          <button class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0" id="selbatch-report-close">
            <span class="material-symbols-outlined text-[15px]">close</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto pr-1 font-mono text-[10px] leading-relaxed" id="selbatch-report-body">${html}</div>
      </div>`;
    document.body.appendChild(root);
    root.classList.remove('hidden');
    root.classList.add('flex');
    root.addEventListener('click', e => { if (e.target === root) root.remove(); });
    root.querySelector('#selbatch-report-close').addEventListener('click', () => root.remove());
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') { root.remove(); }
    }, { once: true });
    return root;
  }

  /* ------------------------------------------------------------------ *
   * (2026.12.5-3) THE CUSTOM EDIT ROUND - one operator instruction,
   * every selected asset, one prompt, one reply, filed as each asset's
   * next revision. The BW modal in mode 'custom': the instruction is
   * the contract, everything else (sources, doctrine, filing, paste)
   * is the workshop's own machinery.
   * ------------------------------------------------------------------ */
  async function selBatchCustomEdit(ids) {
    const instruction = await askText({
      title: `CUSTOM EDIT — ${ids.length} ASSET${ids.length === 1 ? '' : 'S'}`,
      label: 'The instruction every selected asset gets',
      help: 'Write the edit once - the AI applies it to every asset in the selection, '
        + 'one reply, filed as each asset\'s NEXT REVISION. Everything the instruction '
        + 'does not name stays exactly as it is. Example: "give every mob glowing amber '
        + 'eyes and raise the head by 2 voxels".',
      icon: 'edit_note', multiline: true, wide: true,
      confirmLabel: 'BUILD THE EDIT PROMPT',
      placeholder: 'e.g. all eyes glowing amber, heads 2 voxels higher, same silhouettes',
      body: ids.slice(0, 6).map(id => (state.projects[id] || {}).name || id).join(', ')
        + (ids.length > 6 ? `, +${ids.length - 6} more` : ''),
    });
    if (instruction === null || !String(instruction).trim()) return;
    const root = bwDom();
    BW.mode = 'custom';
    BW.selIds = ids.slice();
    BW.instruction = String(instruction).trim();
    root.classList.remove('hidden');
    root.classList.add('flex');
    document.getElementById('bw-title').textContent = `BATCH EDIT — THE SELECTION`;
    document.getElementById('bw-sub').textContent =
      `one instruction, ${ids.length} ticked asset(s), one prompt, one reply, filed as their next revisions`;
    document.getElementById('bw-chips-wrap').classList.add('hidden');
    document.getElementById('bw-lock-wrap').classList.add('hidden');
    document.getElementById('bw-lock-wrap').classList.remove('flex');
    const instr = document.getElementById('bw-instruction-wrap');
    if (instr) {
      instr.classList.remove('hidden');
      instr.classList.add('flex');
      document.getElementById('bw-instruction').value = BW.instruction;
    }
    const sel = document.getElementById('bw-folder');
    sel.innerHTML = folderOptionsHtml();
    const note = sel.parentElement.querySelector('label');
    if (note) note.textContent = 'Folder (a selection round ignores this)';
    document.getElementById('bw-answer').value = '';
    const folders = {};
    (ids || []).forEach(id => {
      const f = String((state.projects[id] || {}).folder || '').trim();
      if (f) folders[f] = (folders[f] || 0) + 1;
    });
    BW.folder = Object.keys(folders).sort((a, b) => folders[b] - folders[a])[0] || '';
    bwRenderFiling();
    await selBatchScan();
  }
  window.selBatchCustomEdit = selBatchCustomEdit;

  /* ------------------------------------------------------------------ *
   * (2026.12.5-3) LINT THE SET - the boxmodel lint across the selection:
   * the same R1-R10 read-out FIX THE ERRORS acts on, as a report first.
   * ------------------------------------------------------------------ */
  async function selBatchLint(models) {
    if (!models.length || !requireServer()) return;
    const total = models.length;
    let done = 0;
    busyProgress(0, total);
    busyOn('LINTING THE SET…', `0 / ${total}`);
    const rows = [];
    try {
      for (const id of models.slice(0, 40)) {
        const p = state.projects[id] || {};
        const head = (p.commits || []).find(c => c.id === p.headCommitId)
          || (p.commits || []).slice(-1)[0];
        done++;
        busyProgress(done, total);
        busyOn('LINTING THE SET…', `${done} / ${total} · ${p.name || id}`);
        try {
          const src = head && head.dsl;
          if (!src) { rows.push({ name: p.name || id, issues: ['(no source to lint)'] }); continue; }
          const r = await apiCall('/api/boxmodel/lint', {
            method: 'POST', body: JSON.stringify({ json: src }),
          }, true);
          const issues = (r.issues || [])
            .filter(i => (i.level || '') !== 'info')
            .map(i => `${i.rule || '?'} ${i.level || ''} ${i.msg || i.message || ''}`.trim());
          rows.push({ name: p.name || id, issues });
        } catch (err) {
          rows.push({ name: p.name || id, issues: ['lint failed: ' + err.message] });
        }
      }
    } finally { busyOff(); }
    const clean = rows.filter(r => !r.issues.length).length;
    const html = `
      <div class="flex items-center gap-2 mb-2">
        <span class="material-symbols-outlined text-[16px] ${clean === rows.length ? 'text-emerald-300' : 'text-amber-300'}">
          ${clean === rows.length ? 'verified' : 'rule'}</span>
        <span class="font-mono text-xs font-bold text-white">BOXMODEL LINT — ${rows.length} MODEL(S)</span>
        <span class="font-mono text-[10px] ${clean === rows.length ? 'text-emerald-300' : 'text-amber-300'}">
          ${clean} clean · ${rows.length - clean} with findings</span>
      </div>
      <div class="flex flex-col gap-1.5">
        ${rows.map(r => `
          <div class="flex flex-col gap-0.5 px-3 py-2 rounded-xl ${r.issues.length ? 'bg-amber-400/[0.05] border border-amber-400/25' : 'bg-emerald-400/[0.05] border border-emerald-400/20'}">
            <div class="flex items-center gap-2">
              <span class="material-symbols-outlined text-[13px] ${r.issues.length ? 'text-amber-300' : 'text-emerald-300'}">${r.issues.length ? 'error' : 'check_circle'}</span>
              <span class="font-mono text-[10.5px] text-zinc-100 font-semibold">${escapeHtml(r.name)}</span>
            </div>
            ${r.issues.length ? `<div class="font-mono text-[9.5px] text-amber-200/80 leading-snug pl-[22px]">${r.issues.map(escapeHtml).join('<br>')}</div>` : ''}
          </div>`).join('')}
      </div>`;
    selBatchReportDom('BOXMODEL LINT — THE SELECTION', html);
    toast('LINT DONE', `${clean} of ${rows.length} clean - the report is open.`, clean === rows.length ? 'ok' : 'warn');
  }
  window.selBatchLint = selBatchLint;

  /* ------------------------------------------------------------------ *
   * (2026.12.5-3) ADD MISSING ANIMATIONS - the folder-lock catch-up
   * round: coverage first, then one prompt that asks for exactly the
   * clips each rig is missing, then the animate modal's paste door.
   * ------------------------------------------------------------------ */
  async function selBatchMissingAnims(ids, rigs) {
    if (!rigs.length || !requireServer()) return;
    let r = null;
    try {
      r = await withBusy('CHECKING THE LOCK…', () => apiCall('/api/animate/coverage', {
        method: 'POST', body: JSON.stringify({ assets: rigs }),
      }));
    } catch (err) { toast('COVERAGE FAILED', err.message, 'err'); return; }
    const rows = r.assets || [];
    const incomplete = rows.filter(a => a.missing && a.missing.length);
    const noLock = rows.filter(a => !a.required.length);
    if (noLock.length === rows.length) {
      toast('NO LOCK TO JUDGE BY',
        'None of these rigs has a folder with required clips. Set one first (ANIMATE → ANIMATION LOCK).', 'warn');
      return;
    }
    if (!incomplete.length) {
      toast('NOTHING MISSING',
        `Every rig carries its whole required set (${rows.length} checked).`, 'ok');
      return;
    }
    const go = await askConfirm({
      title: `ADD MISSING ANIMATIONS — ${incomplete.length} RIG(S)?`,
      bodyHtml: `<div class="font-mono text-[10.5px] leading-relaxed">
        ${incomplete.map(a => `<div class="flex items-center gap-2"><span class="text-zinc-200">${escapeHtml(a.name)}</span>
          <span class="text-amber-300">missing: ${escapeHtml(a.missing.join(', '))}</span></div>`).join('')}
        <div class="mt-2 text-zinc-500">One prompt asks for exactly these clips; the answer pastes back into the
        animate panel (MERGE INTO EVERY RIG) - each rig keeps the clips it already has.</div>
      </div>`,
      confirmLabel: 'COPY THE CATCH-UP PROMPT',
    });
    if (!go) return;
    const wantIds = incomplete.map(a => a.id);
    let pr = null;
    try {
      pr = await withBusy('BUILDING THE CATCH-UP PROMPT…', () => apiCall('/api/animate/prompt-batch', {
        method: 'POST',
        body: JSON.stringify({ assets: wantIds, missingOnly: true }),
      }));
    } catch (err) { toast('PROMPT FAILED', err.message, 'err'); return; }
    if (!pr.prompt) { toast('NOTHING TO ASK', 'The round came back empty.', 'warn'); return; }
    await copyTextRobust(pr.prompt);
    toast('CATCH-UP PROMPT COPIED',
      `${pr.count || wantIds.length} rig(s) - paste the answer back in ANIMATE → batch → MERGE INTO EVERY RIG.`, 'ok');
    // Open the animate modal in batch mode with exactly these rigs ticked.
    setSelectMode(false);
    const btn = document.getElementById('open-animate-btn');
    if (btn) btn.click();
    setTimeout(() => {
      const b = document.getElementById('animate-mode-batch');
      if (b) b.click();
      // The paste hint carries the round.
      const hint = document.getElementById('animate-paste-hint');
      if (hint) hint.textContent = 'Paste the catch-up answer here — every rig keeps the clips it already has.';
    }, 120);
  }
  window.selBatchMissingAnims = selBatchMissingAnims;
