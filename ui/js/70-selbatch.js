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
    const broken = ids.filter(id => {
      const p = state.projects[id] || {};
      const head = (p.commits || []).find(c => c.id === p.headCommitId) || (p.commits || []).slice(-1)[0];
      return head && ((head.status || 'PASS') !== 'PASS' || head.errors);
    });
    return [
      { id: 'fix', icon: 'healing', label: 'FIX THE ERRORS',
        title: `One repair prompt for every broken asset in the selection, one reply, filed as their next revisions`,
        badge: broken.length ? `${broken.length} broken` : 'all compile',
        disabled: !broken.length,
        run: () => selBatchFix(ids, broken) },
      { id: 'restyle', icon: 'palette', label: 'RESTYLE',
        title: 'Apply one style lock to every asset in the selection - the folder\'s own lock is the default contract',
        badge: `${models.length} asset(s)`,
        disabled: !models.length,
        run: () => selBatchRestyle(ids) },
      { id: 'map', icon: 'texture', label: 'MAP TEXTURES',
        title: 'Bind library textures onto many assets at once, by picture',
        badge: `${models.length} model(s)/prop(s)`,
        disabled: !models.length,
        run: () => { setSelectMode(false); openBatchMapping(); } },
      { id: 'animate', icon: 'animation', label: 'ANIMATE',
        title: 'Clips for the selection\'s rigs - one prompt, one reply',
        badge: `${models.length} rig(s)`,
        disabled: !models.length,
        run: () => { setSelectMode(false); document.getElementById('open-animate-btn')?.click(); } },
      { id: 'contents', icon: 'content_copy', label: 'COPY THE CONTENTS',
        title: 'Every selected asset\'s current document, each under its name - for a chat that needs the sources',
        badge: `${n} document(s)`,
        run: () => selBatchCopyContents(ids) },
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
    document.getElementById('selbatch-title').textContent =
      `BATCH PROCESSES — ${list.length} ASSET${list.length === 1 ? '' : 'S'}`;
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
   * FIX, aimed at the selection. The batch-fix modal, preset to the
   * selected ids: the endpoint already accepts an explicit list.
   * ------------------------------------------------------------------ */
  async function selBatchFix(ids, broken) {
    const root = bwDom();
    BW.mode = 'fix';
    BW.selIds = ids.slice();
    root.classList.remove('hidden');
    root.classList.add('flex');
    document.getElementById('bw-title').textContent = 'BATCH FIX — THE SELECTION';
    document.getElementById('bw-sub').textContent =
      `${broken.length} of ${ids.length} ticked asset(s) fail; one prompt, one reply, all fixed at once`;
    document.getElementById('bw-lock-wrap').classList.add('hidden');
    document.getElementById('bw-lock-wrap').classList.remove('flex');
    const sel = document.getElementById('bw-folder');
    sel.innerHTML = folderOptionsHtml();
    // The folder select is inert for a selection round; the label says so.
    const note = sel.parentElement.querySelector('label');
    if (note) note.textContent = 'Folder (a selection round ignores this)';
    document.getElementById('bw-answer').value = '';
    await selBatchScan();
  }

  async function selBatchScan() {
    const scanHost = document.getElementById('bw-scan');
    scanHost.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">scanning the selection…</div>';
    document.getElementById('bw-prompt').textContent = '';
    let r;
    try {
      r = await withBusy('SCANNING THE SELECTION…', () => apiCall('/api/prompt/fixbatch', {
        method: 'POST',
        body: JSON.stringify({ projectIds: BW.selIds || [], includeSource: BW.includeSource,
                               doctrine: BW.doctrine }) }));
    } catch (err) {
      scanHost.innerHTML = `<div class="font-mono text-[10px] text-red-300">scan failed: ${escapeHtml(err.message)}</div>`;
      return;
    }
    BW.broken = r.broken || [];
    BW.waiting = r.waiting || [];
    BW.prompt = r.prompt || '';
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
    document.getElementById('bw-prompt').textContent = BW.prompt || '(nothing to ask)';
    document.getElementById('bw-prompt-meta').textContent = BW.prompt
      ? `${BW.prompt.length.toLocaleString()} chars` : '';
  }
