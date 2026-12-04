/* =====================================================================
 * DesignBridge Studio - 69-batch-fix.js
 * THE BATCH WORKSHOP - whole-folder round trips, all in one place.
 *
 * The studio had batch operations scattered across dialogs: batch
 * create here, batch mapping there, batch animate in a third place -
 * and the two the operator actually asked for did not exist:
 *
 *   BATCH FIX    every broken asset in a folder, compiled into ONE
 *                repair prompt (the compiler's own error lines, the
 *                grammar once per track), answered in ONE reply, filed
 *                as new revisions of the SAME assets - all at once.
 *   BATCH RESTYLE  apply one style lock to every asset in a folder:
 *                the same one-prompt round, filed the same way.
 *
 * Both share one modal (scan -> prompt -> paste) and one filing path
 * (intake with dup=version). The workshop card in the AUTOMATE panel
 * gathers every batch op - including the ones that already existed -
 * behind one folder picker.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const BW = {
    mode: 'fix',          // 'fix' | 'restyle'
    folder: '',
    selIds: [],           // non-empty: the round is aimed at these ids
    broken: [],           // scan rows: {id,name,kind,tag,errors}
    waiting: [],          // names beyond the 24-doc round cap
    prompt: '',
    includeSource: true,
    doctrine: true,
    lockText: '',         // restyle: the lock being applied
    seq: 0,
  };

  function bwDom() {
    let root = document.getElementById('batch-workshop-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'batch-workshop-modal';
    root.className = 'hidden fixed inset-0 z-[130] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="glass-pod-panel w-full max-w-3xl max-h-[92vh] rounded-[24px] p-5 flex flex-col gap-3 animate-modal-in relative">
        <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent"></div>
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center text-zinc-100 shrink-0">
              <span class="material-symbols-outlined text-[15px]">build_circle</span>
            </div>
            <div class="min-w-0">
              <h2 class="font-mono text-xs font-bold text-white" id="bw-title">BATCH FIX — A WHOLE FOLDER</h2>
              <p class="font-mono text-[10.5px] text-zinc-400 truncate" id="bw-sub">every error in the folder, one prompt, one reply, all fixed at once</p>
            </div>
          </div>
          <button class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0" id="bw-close">
            <span class="material-symbols-outlined text-[15px]">close</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-3" id="bw-scroll">
          <!-- the folder, and what the scan found -->
          <div class="grid grid-cols-[1fr_auto] gap-2 items-end">
            <div>
              <label class="font-mono text-[11px] text-zinc-400 uppercase block mb-1">Folder</label>
              <select class="ds-select w-full px-3.5 py-2 rounded-xl font-mono text-xs focus:outline-none" id="bw-folder"></select>
            </div>
            <button class="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-100 tactile-btn" id="bw-rescan">RESCAN</button>
          </div>
          <div class="rounded-2xl border border-white/[0.09] bg-black/30 p-3 flex flex-col gap-2" id="bw-scan">
            <div class="font-mono text-[10px] text-zinc-500">pick a folder and rescan.</div>
          </div>
          <!-- restyle only: the lock being applied -->
          <div class="hidden flex-col gap-1.5" id="bw-lock-wrap">
            <label class="font-mono text-[11px] text-zinc-400 uppercase">The style every asset is restyled under</label>
            <textarea id="bw-lock" rows="4" spellcheck="false"
              class="w-full px-3 py-2 rounded-xl recessed-well font-mono text-[10.5px] leading-relaxed text-white placeholder-zinc-500 resize-y"
              placeholder="Prefilled from the folder's own lock when you rescan. Edit it here for this round only."></textarea>
          </div>
          <!-- the round's switches -->
          <div class="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-black/30 border border-white/[0.06] flex-wrap">
            <span class="font-mono text-[10px] text-zinc-500 uppercase tracking-wider shrink-0">Include</span>
            <div class="flex items-center gap-2 flex-wrap font-mono text-[10.5px]">
              <label class="flex items-center gap-1 cursor-pointer text-zinc-400 hover:text-white" title="Each asset's current document rides the prompt. Untick when the chat already has them.">
                <input checked="" class="rounded focus:ring-0 w-3 h-3" id="bw-src" type="checkbox"/><span>SOURCES</span>
              </label>
              <label class="flex items-center gap-1 cursor-pointer text-zinc-400 hover:text-white" title="The design doctrine - the craft layer">
                <input checked="" class="rounded focus:ring-0 w-3 h-3" id="bw-doctrine" type="checkbox"/><span>DOCTRINE</span>
              </label>
            </div>
          </div>
          <!-- the prompt -->
          <div class="flex items-center gap-2">
            <span class="font-mono text-[11px] text-zinc-400 uppercase">The prompt</span>
            <span class="font-mono text-[10px] text-zinc-500" id="bw-prompt-meta"></span>
            <div class="flex-1"></div>
            <button class="px-3 py-1.5 rounded-xl bg-white text-black font-mono text-[10.5px] font-bold tactile-btn" id="bw-copy">COPY</button>
          </div>
          <pre class="h-52 overflow-auto rounded-xl bg-black/50 border border-white/[0.09] p-2.5 font-mono text-[10px] text-zinc-300 whitespace-pre-wrap" id="bw-prompt"></pre>
          <!-- the answer -->
          <div>
            <label class="font-mono text-[11px] text-zinc-400 uppercase block mb-1">Paste the whole answer</label>
            <textarea class="w-full h-36 px-3.5 py-2.5 rounded-xl recessed-well font-mono text-[11px] leading-relaxed placeholder-zinc-600 focus:outline-none resize-none" id="bw-answer" spellcheck="false"
              placeholder="One fenced block per asset, same names. Where each one lands is decided under WHERE THE ANSWER LANDS - new versions by default."></textarea>
          </div>
          <!-- WHERE THE ANSWER LANDS - the shared filing-options block.
               Batch repair's default is NEW VERSIONS: the fixed versions
               come back into the same assets, in the same folder. The
               toggle exists because the operator decides - copies when
               the reply should stand beside the originals, replace when
               history should not grow, decide-per-name when the answer
               names things you are not sure about. -->
          <div id="bw-filing"></div>
        </div>
        <div class="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
          <span class="font-mono text-[10px] text-zinc-500 leading-snug" id="bw-note">Nothing is written until the answer is filed.</span>
          <div class="flex items-center gap-2">
            <button class="px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] font-mono text-xs text-zinc-300 tactile-btn" id="bw-cancel">CLOSE</button>
            <button class="px-5 py-2 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-xs font-bold shadow-glow-white tactile-btn" id="bw-file">FILE AS NEW VERSIONS</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) bwClose(); });
    root.querySelector('#bw-close').addEventListener('click', bwClose);
    root.querySelector('#bw-cancel').addEventListener('click', bwClose);
    root.querySelector('#bw-rescan').addEventListener('click', () => bwRescan());
    root.querySelector('#bw-folder').addEventListener('change', () => bwRescan());
    root.querySelector('#bw-src').addEventListener('change', e => { BW.includeSource = e.target.checked; bwBuild(); });
    root.querySelector('#bw-doctrine').addEventListener('change', e => { BW.doctrine = e.target.checked; bwBuild(); });
    root.querySelector('#bw-copy').addEventListener('click', async () => {
      if (!BW.prompt) { toast('NOTHING TO COPY', 'Rescan the folder first.', 'warn'); return; }
      try {
        copyResultToast(await copyTextRobust(BW.prompt), 'PROMPT COPIED',
          'One prompt for the whole folder. Paste the answer back here.');
      } catch { toast('COPY FAILED', 'Select the text and copy it by hand.', 'warn'); }
    });
    root.querySelector('#bw-file').addEventListener('click', () => bwFile());
    return root;
  }

  function bwClose() {
    const root = document.getElementById('batch-workshop-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  /* The file button says the landing out loud, and follows the toggle:
   * NEW VERSIONS -> FILE AS THE FIXED VERSIONS, copies -> FILE AS NEW
   * COPIES, and so on. The button is the last thing read before the
   * click, so it is the one place the placement must be visible. */
  function bwPaintFileButton() {
    const btn = document.getElementById('bw-file');
    if (!btn) return;
    const fo = readFilingOptions(document.getElementById('bw-filing'));
    btn.textContent = foFileButtonLabel(BW.mode === 'restyle' ? 'restyle' : 'fix', fo.placement);
    const note = document.getElementById('bw-note');
    if (note) {
      const def = FO_PLACEMENTS[fo.placement] || {};
      note.textContent = def.short ? `Landing: ${def.short}. Nothing is written until you file.`
        : 'Nothing is written until the answer is filed.';
    }
  }

  /** The filing block for this round. Batch repair ALWAYS re-opens on
   *  NEW VERSIONS - that is the round's whole point (the fixed versions
   *  come back to the same assets) - and the toggle is right there when
   *  a different landing is wanted. `remember: false` makes that default
   *  stick: one round filed as copies does not silently make every
   *  future round file as copies too. */
  function bwRenderFiling() {
    const host = document.getElementById('bw-filing');
    if (!host) return;
    renderFilingOptions(host, {
      id: 'batchfix',
      kind: BW.mode === 'restyle' ? 'restyle' : 'fix',
      placements: ['version', 'replace', 'copy', 'ask'],
      defaultPlacement: 'version',
      remember: false,
      folder: BW.folder || '',
      folderLabel: (BW.selIds || []).length ? 'Folder for copies & new assets (the selection stays where it is)'
        : 'Folder for copies & new assets (versions stay where each asset lives)',
      showTrack: false,
      onChange: () => bwPaintFileButton(),
    });
    bwPaintFileButton();
  }

  function bwOpen(mode, folder) {
    const root = bwDom();
    BW.mode = mode;
    BW.selIds = [];          // folder rounds; a selection round sets its own
    root.classList.remove('hidden');
    root.classList.add('flex');
    const title = document.getElementById('bw-title');
    const sub = document.getElementById('bw-sub');
    if (mode === 'fix') {
      title.textContent = 'BATCH FIX — A WHOLE FOLDER';
      sub.textContent = 'every error in the folder, one prompt, one reply, all fixed at once';
    } else {
      title.textContent = 'BATCH RESTYLE — A WHOLE FOLDER';
      sub.textContent = 'one style lock applied to every asset, filed as their next revisions';
    }
    document.getElementById('bw-lock-wrap').classList.toggle('hidden', mode !== 'restyle');
    document.getElementById('bw-lock-wrap').classList.toggle('flex', mode === 'restyle');
    const sel = document.getElementById('bw-folder');
    sel.innerHTML = folderOptionsHtml();
    if (folder && [...sel.options].some(o => o.value === folder)) sel.value = folder;
    BW.folder = sel.value;
    document.getElementById('bw-answer').value = '';
    bwRenderFiling();
    bwRescan();
  }

  async function bwRescan() {
    // A selection round (opened from SELECT BATCH PROCESSES) scans the
    // ticked ids, not a folder.
    if ((BW.selIds || []).length) { await selBatchScan(); return; }
    const sel = document.getElementById('bw-folder');
    BW.folder = sel.value;
    BW.broken = []; BW.prompt = ''; BW.waiting = [];
    const scanHost = document.getElementById('bw-scan');
    const seq = ++BW.seq;
    scanHost.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">scanning…</div>';
    document.getElementById('bw-prompt').textContent = '';
    document.getElementById('bw-prompt-meta').textContent = '';

    // The scan and the prompt are one server round trip: the endpoint
    // walks the folder, collects every head revision that fails, and
    // compiles the ONE repair/restyle prompt for exactly those assets.
    const ep = BW.mode === 'fix' ? '/api/prompt/fixbatch' : '/api/prompt/restyle';
    const body = BW.mode === 'fix'
      ? { folder: BW.folder, includeSource: BW.includeSource, doctrine: BW.doctrine }
      : { folder: BW.folder, includeSource: BW.includeSource, doctrine: BW.doctrine,
          styleLock: (document.getElementById('bw-lock').value || '').trim() };
    let r = null;
    try {
      r = await withBusy('SCANNING THE FOLDER…', () => apiCall(ep, { method: 'POST', body: JSON.stringify(body) }));
    } catch (err) {
      scanHost.innerHTML = `<div class="font-mono text-[10px] text-red-300">scan failed: ${escapeHtml(err.message)}</div>`;
      return;
    }
    if (seq !== BW.seq) return;

    if (BW.mode === 'restyle') {
      // The restyle endpoint resolves the folder's own lock when the box
      // is empty; prefill the box with what it resolved so the operator
      // sees - and can edit - the exact contract.
      const lockEl = document.getElementById('bw-lock');
      if (!lockEl.value.trim() && r.styleLock) lockEl.value = r.styleLock;
      BW.lockText = lockEl.value;
      const items = r.items || [];
      scanHost.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[14px] text-emerald-300">check_circle</span>
          <span class="font-mono text-[10.5px] text-zinc-200">${items.length} asset(s) will be restyled in <span class="text-zinc-100">${escapeHtml(BW.folder || 'the library')}</span></span>
          ${r.waiting ? `<span class="font-mono text-[9.5px] text-zinc-500">+ ${r.waiting} more in the next round</span>` : ''}
        </div>
        <div class="flex flex-wrap gap-1">${items.map(it =>
          `<span class="px-1.5 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.09] font-mono text-[9px] text-zinc-300">${escapeHtml(it.name)} <span class="text-zinc-600">${it.kind}</span></span>`).join('')}</div>`;
    } else {
      BW.broken = r.broken || [];
      BW.waiting = r.waiting || [];
      if (!BW.broken.length) {
        scanHost.innerHTML = `
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-[14px] text-emerald-300">verified</span>
            <span class="font-mono text-[10.5px] text-emerald-200">Nothing is broken in ${escapeHtml(BW.folder || 'the library')} — every head revision compiles.</span>
          </div>`;
        return;
      }
      scanHost.innerHTML = `
        <div class="flex items-center gap-2 flex-wrap">
          <span class="material-symbols-outlined text-[14px] text-amber-300">error</span>
          <span class="font-mono text-[10.5px] text-zinc-200">${BW.broken.length} broken asset(s) in <span class="text-zinc-100">${escapeHtml(BW.folder || 'the library')}</span></span>
          ${BW.waiting.length ? `<span class="font-mono text-[9.5px] text-zinc-500">+ ${BW.waiting.length} more in the next round</span>` : ''}
          <span class="flex-1"></span>
          <span class="font-mono text-[9px] text-zinc-500">${BW.broken.reduce((n, b) => n + (b.errors || 1), 0)} error(s) total</span>
        </div>
        <div class="flex flex-col gap-1 max-h-40 overflow-y-auto pr-0.5">${BW.broken.map(b => `
          <div class="flex items-center gap-2 px-2 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] min-w-0">
            <span class="font-mono text-[10px] text-zinc-200 truncate flex-1">${escapeHtml(b.name)}</span>
            <span class="font-mono text-[9px] text-zinc-500 shrink-0">${b.kind} · ${b.tag}</span>
            <span class="font-mono text-[9px] ${b.errors > 2 ? 'text-red-300' : 'text-amber-300'} shrink-0">${b.errors} err</span>
          </div>`).join('')}</div>`;
    }
    bwBuild(r);
  }

  async function bwBuild(prefetched) {
    if (!BW.folder) return;
    let r = prefetched;
    if (!r) {
      const ep = BW.mode === 'fix' ? '/api/prompt/fixbatch' : '/api/prompt/restyle';
      const body = BW.mode === 'fix'
        ? { folder: BW.folder, includeSource: BW.includeSource, doctrine: BW.doctrine }
        : { folder: BW.folder, includeSource: BW.includeSource, doctrine: BW.doctrine,
            styleLock: (document.getElementById('bw-lock').value || '').trim() };
      try {
        r = await withBusy('BUILDING THE PROMPT…', () => apiCall(ep, { method: 'POST', body: JSON.stringify(body) }));
      } catch (err) {
        document.getElementById('bw-prompt').textContent = 'Could not build: ' + err.message;
        return;
      }
    }
    BW.prompt = r.prompt || '';
    document.getElementById('bw-prompt').textContent = BW.prompt || '(nothing to ask)';
    document.getElementById('bw-prompt-meta').textContent = BW.prompt
      ? `${BW.prompt.length.toLocaleString()} chars` + (r.kinds ? ` · grammar ${r.kinds.length}x` : '')
      : '';
  }

  async function bwFile() {
    if (!requireServer()) return;
    const text = document.getElementById('bw-answer').value;
    if (!intakeSplit(text).length) {
      toast('NOTHING PASTED', 'Paste the answer - one fenced block per asset.', 'warn');
      return;
    }
    const btn = document.getElementById('bw-file');
    btn.disabled = true; btn.textContent = 'FILING…';
    busyOn('COMPILING THE REPAIRED DOCUMENTS…');
    try {
      // The landing is the operator's call now, made where it can be seen:
      // the shared filing block. NEW VERSIONS (the default) is the whole
      // point of a batch repair - the same assets come back fixed, nothing
      // new is created, every repaired model arrives at once. REPLACE, COPY
      // and DECIDE PER NAME ride the same payload; the folder below feeds
      // the copies and any document naming nothing known.
      const fo = readFilingOptions(document.getElementById('bw-filing'));
      const boot = await fileIntake({
        text, mode: 'auto', dup: fo.placement || 'version',
        folder: fo.folder || BW.folder, track: 'auto',
        note: (BW.selIds || []).length ? 'selection round'
          : BW.mode === 'fix' ? 'batch repair round' : 'batch restyle round',
      });
      if (boot === null) { toast('FILING CANCELLED', 'Nothing was written.', 'warn'); return; }
      const rows = boot.intake || [];
      const pass = rows.filter(r => r.status === 'PASS').length;
      document.getElementById('bw-answer').value = '';
      renderIntakeResults(rows);
      markFresh(rows.filter(r => r.projectId).map(r => r.projectId));
      await afterMutation(boot, BW.mode === 'fix' ? 'BATCH REPAIR FILED' : 'BATCH RESTYLE FILED',
        `${rows.length} revision(s) · ${pass} compiling`
        + (rows.length - pass ? ` · ${rows.length - pass} still failing` : ''),
        rows.length - pass ? 'warn' : 'ok');
      if (rows.length - pass) bwRescan(); else bwClose();
    } catch (err) { toast('FILING FAILED', err.message, 'err'); }
    finally { busyOff(); btn.disabled = false; bwPaintFileButton(); }
  }

  /* ------------------------------------------------------------------ *
   * THE WORKSHOP CARD in the AUTOMATE panel: every batch operation
   * behind one folder picker - the two new rounds plus the ones that
   * already lived in their own dialogs.
   * ------------------------------------------------------------------ */
  function renderBatchWorkshopCard() {
    const host = document.getElementById('automate-body');
    if (!host || document.getElementById('batch-workshop-card')) return;
    const card = document.createElement('div');
    card.id = 'batch-workshop-card';
    card.className = 'p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2';
    card.innerHTML = `
      <div class="flex items-center gap-1.5">
        <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">THE BATCH WORKSHOP</div>
      </div>
      <p class="font-mono text-[9.5px] text-zinc-500 leading-snug">
        Whole-folder rounds: pick a folder once, then fix every error in it,
        restyle everything in it, map its textures, animate its rigs or
        rename it - each in one round trip.</p>
      <select id="bwk-folder" class="w-full bg-black/50 border border-white/[0.1] rounded-xl px-2.5 py-1.5 font-mono text-[10px] text-zinc-200 focus:outline-none"></select>
      <div class="grid grid-cols-2 gap-1.5">
        <button class="flex items-center justify-center gap-1.5 py-2 rounded-full bg-amber-400/90 hover:bg-amber-300 font-mono text-[10px] font-bold text-black tactile-btn" id="bwk-fix" title="Compile every error in the folder into one repair prompt; file the reply as new revisions">
          <span class="material-symbols-outlined text-[13px]">healing</span><span>FIX ALL ERRORS</span>
        </button>
        <button class="flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn" id="bwk-restyle" title="Apply one style lock to every asset in the folder">
          <span class="material-symbols-outlined text-[13px]">palette</span><span>RESTYLE FOLDER</span>
        </button>
        <button class="flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn" id="bwk-map" title="Map textures onto many assets at once">
          <span class="material-symbols-outlined text-[13px]">texture</span><span>MAP TEXTURES</span>
        </button>
        <button class="flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn" id="bwk-animate" title="Clips for one rig or a whole folder">
          <span class="material-symbols-outlined text-[13px]">animation</span><span>ANIMATE</span>
        </button>
        <button class="col-span-2 flex items-center justify-center gap-1.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[9.5px] font-semibold text-zinc-300 tactile-btn" id="bwk-rename" title="Rename many assets from a pasted list">
          <span class="material-symbols-outlined text-[12px]">drive_file_rename_outline</span><span>RENAME FROM A LIST</span>
        </button>
      </div>`;
    host.insertBefore(card, host.firstChild);
    const sel = card.querySelector('#bwk-folder');
    const refill = () => { sel.innerHTML = folderOptionsHtml(); };
    refill();
    sel.addEventListener('click', refill, { once: true });
    card.querySelector('#bwk-fix').addEventListener('click', () => bwOpen('fix', sel.value));
    card.querySelector('#bwk-restyle').addEventListener('click', () => bwOpen('restyle', sel.value));
    card.querySelector('#bwk-map').addEventListener('click', () => openBatchMapping());
    card.querySelector('#bwk-animate').addEventListener('click', () => {
      document.getElementById('open-animate-btn')?.click();
    });
    card.querySelector('#bwk-rename').addEventListener('click', () => openRename('assets'));
  }

  (function bootBatchWorkshop() {
    renderBatchWorkshopCard();
    // The card lives in the AUTOMATE body, which is built by 51; a late
    // paint (or a rebuild) brings it back if the body was wiped.
    const obs = new MutationObserver(() => renderBatchWorkshopCard());
    const body = document.getElementById('automate-body');
    if (body) obs.observe(body, { childList: true });
  })();

  /* The folder's right-click: the two new rounds, right where the folder
   * is. Fix shows the broken count as the hint, so a clean folder says
   * so before the dialog even opens. */
  function bwFolderMenuItems(path) {
    return [
      { label: 'Fix all errors in this folder…', icon: 'healing',
        run: () => bwOpen('fix', path) },
      { label: 'Restyle this folder…', icon: 'palette',
        run: () => bwOpen('restyle', path) },
    ];
  }
