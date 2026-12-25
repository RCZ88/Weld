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
    mode: 'fix',          // 'fix' | 'restyle' | 'custom'
    folder: '',
    folders: [],          // 2026.12.4-9: the MULTI-folder scope (fix rounds)
    selIds: [],           // non-empty: the round is aimed at these ids
    unfiled: false,       // (2026.12.23-9) fix round scoped to UNFILED assets
    broken: [],           // scan rows: {id,name,kind,folder,tag,errors}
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
          <!-- THE SCOPE CHIPS (2026.12.4-9): a fix round can span several
               folders at once. Each folder is a removable chip; the
               native single-folder picker is still there for one-folder
               rounds, and + ADD FOLDER grows the scope. The header shows
               which assets belong where, so a multi-folder repair round
               is unambiguous. -->
          <div class="flex flex-col gap-1.5" id="bw-chips-wrap">
            <label class="font-mono text-[11px] text-zinc-400 uppercase">Fixing across <span id="bw-chips-count">1</span> folder(s)</label>
            <div class="flex flex-wrap items-center gap-1.5" id="bw-chips"></div>
            <div class="flex items-center gap-2">
              <select class="ds-select flex-1 px-2.5 py-1.5 rounded-xl font-mono text-[11px] focus:outline-none" id="bw-addfolder" data-combo-placeholder="+ add another folder to this round…"></select>
              <button class="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-100 tactile-btn shrink-0" id="bw-addfolder-btn">+ ADD FOLDER</button>
            </div>
          </div>
          <!-- the one-folder picker (kept: a single-folder round is the
               common case; setting it resets the scope to just that one) -->
          <div class="grid grid-cols-[1fr_auto] gap-2 items-end">
            <div>
              <label class="font-mono text-[11px] text-zinc-400 uppercase block mb-1">Set the scope to one folder</label>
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
          <!-- (2026.12.5-3) custom-edit only: THE INSTRUCTION. The edit is
               the operator's own words; everything else in the round
               (sources, doctrine, filing, paste) is the workshop's. -->
          <div class="hidden flex-col gap-1.5" id="bw-instruction-wrap">
            <label class="font-mono text-[11px] text-zinc-400 uppercase">The instruction every asset gets</label>
            <textarea id="bw-instruction" rows="3" spellcheck="false"
              class="w-full px-3 py-2 rounded-xl recessed-well font-mono text-[10.5px] leading-relaxed text-amber-100 placeholder-zinc-500 resize-y"
              placeholder="e.g. all eyes glowing amber, heads 2 voxels higher, same silhouettes"></textarea>
            <p class="font-mono text-[9px] text-zinc-600 leading-snug">Editing the instruction rebuilds the prompt - everything it does not name stays exactly as it is.</p>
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
            <button class="px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/15 font-mono text-[10.5px] font-bold text-zinc-100 tactile-btn" id="bw-relay" title="POST /api/llm/run - the studio sends this prompt to the configured provider and drops the reply in the paste box below. Nothing is filed until you press the button">SEND TO THE AI</button>
            <button class="px-3 py-1.5 rounded-xl bg-white text-black font-mono text-[10.5px] font-bold tactile-btn" id="bw-copy">COPY</button>
          </div>
          <pre class="h-52 overflow-auto rounded-xl bg-black/50 border border-white/[0.09] p-2.5 font-mono text-[10px] text-zinc-300 whitespace-pre-wrap" id="bw-prompt"></pre>
          <!-- the answer -->
          <div>
            <label class="font-mono text-[11px] text-zinc-400 uppercase block mb-1">Paste the whole answer</label>
            <textarea class="w-full h-36 px-3.5 py-2.5 rounded-xl recessed-well font-mono text-[11px] leading-relaxed placeholder-zinc-600 focus:outline-none resize-none" id="bw-answer" spellcheck="false" data-db-lang="json"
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
    root.querySelector('#bw-folder').addEventListener('change', () => {
      // A selection round ignores the folder UI entirely (2026.12.23-9:
      // the old handler reset the scope mid-selection, so the picker's
      // inert presence could silently wreck the round).
      if ((BW.selIds || []).length) return;
      // One-folder picker: setting it RESETS the scope to that folder.
      BW.folders = [];
      bwRescan();
    });
    // The chips: remove a folder from the scope; + ADD FOLDER grows it.
    root.querySelector('#bw-addfolder-btn').addEventListener('click', () => {
      if ((BW.selIds || []).length) {
        toast('A SELECTION ROUND', 'The scope is the ticked assets - clear the round and open a folder round to change it.', 'warn');
        return;
      }
      const sel = document.getElementById('bw-addfolder');
      const f = (sel.value || '').trim();
      if (!f) { toast('PICK A FOLDER', 'Choose the folder to add, then this.', 'warn'); return; }
      if (!BW.folders.includes(f) && BW.mode === 'fix') {
        BW.folders.push(f);
        bwPaintChips();
        bwRescan();
      }
      sel.value = '';
    });
    root.querySelector('#bw-chips').addEventListener('click', e => {
      const x = e.target.closest('[data-bw-unscope]');
      if (!x) return;
      BW.folders = BW.folders.filter(f => f !== x.dataset.bwUnscope);
      bwPaintChips();
      bwRescan();
    });
    root.querySelector('#bw-src').addEventListener('change', e => { BW.includeSource = e.target.checked; bwBuild(); });
    root.querySelector('#bw-doctrine').addEventListener('change', e => { BW.doctrine = e.target.checked; bwBuild(); });
    // (2026.12.5-3) The CUSTOM EDIT instruction: editing it rebuilds the
    // round's prompt (debounced - a keystroke is not a round).
    {
      let instrTimer = null;
      const instrEl = root.querySelector('#bw-instruction');
      if (instrEl) instrEl.addEventListener('input', () => {
        BW.instruction = instrEl.value;
        if (BW.mode !== 'custom') return;
        clearTimeout(instrTimer);
        instrTimer = setTimeout(() => {
          if (BW.mode === 'custom' && (BW.selIds || []).length) selBatchScan();
        }, 700);
      });
    }
    root.querySelector('#bw-copy').addEventListener('click', async () => {
      // (2026.12.23-9) THE DEAD END IS DEAD. The old "rescan-first" toast
      // was the one dead-end this modal had: it fired on a selection
      // round where "rescan" is nonsense, it never explained what was
      // wrong, and it landed in the error center as a fake SYSTEM fault.
      // The copy button now says the TRUE state and fixes it itself.
      if (BW.scanning) {
        toast('STILL SCANNING', 'The round is being compiled - the button unlocks the moment the prompt lands.', 'warn');
        return;
      }
      if (!BW.prompt) {
        if (BW.scanDone && !(BW.broken || []).length) {
          toast('NOTHING TO ASK', 'Every asset in this round compiles - there is no repair to prompt for.', 'ok');
        } else {
          toast('NO PROMPT YET', 'The scan has not produced a prompt - rescanning now.', 'warn');
          bwRescan();
        }
        return;
      }
      try {
        copyResultToast(await copyTextRobust(BW.prompt), 'PROMPT COPIED',
          (BW.selIds || []).length
            ? 'One prompt for the ticked assets. Paste the answer back here.'
            : 'One prompt for the whole round. Paste the answer back here.');
      } catch { toast('COPY FAILED', 'Select the text and copy it by hand.', 'warn'); }
    });
    // (2026.12.23-9) THE RELAY, IN THE WORKSHOP TOO: 124-fix-with-ai.js
    // had SEND TO THE AI; the batch workshop only had COPY, so a
    // provider-configured studio still forced the copy-paste detour.
    // Same door, same honesty: the reply lands in the paste box for the
    // operator to review - NOTHING is filed until they press the button.
    root.querySelector('#bw-relay').addEventListener('click', () => bwRelay());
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
    btn.textContent = foFileButtonLabel(
      BW.mode === 'restyle' ? 'restyle' : BW.mode === 'custom' ? 'edit' : 'fix', fo.placement);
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

  /** The scope chips: every folder in this round as a removable pill,
   *  plus the folder each broken asset came from - so a round across
   *  village/, mobs/ and props/ stays legible in both directions. */
  function bwPaintChips() {
    const host = document.getElementById('bw-chips');
    const count = document.getElementById('bw-chips-count');
    if (!host || !count) return;
    const list = (BW.mode === 'fix' && (BW.folders || []).length)
      ? BW.folders : (BW.folder ? [BW.folder] : []);
    count.textContent = list.length;
    host.innerHTML = list.length ? list.map(f => `
      <span class="flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/[0.12] border border-amber-400/30">
        <span class="material-symbols-outlined text-[12px] text-amber-200">folder</span>
        <span class="font-mono text-[10px] font-bold text-amber-100">${escapeHtml(f)}/</span>
        <button class="w-4 h-4 rounded-full hover:bg-red-400/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" data-bw-unscope="${escapeHtml(f)}" title="Take this folder out of the round">
          <span class="material-symbols-outlined text-[11px]">close</span></button>
      </span>`).join('')
      : '<span class="font-mono text-[9.5px] text-zinc-600">the scope below — or tick folders in the tree and open BATCH FIX on the selection</span>';
    // the + ADD FOLDER picker shows every folder not already in scope
    const sel = document.getElementById('bw-addfolder');
    if (sel) {
      const taken = new Set(list);
      sel.innerHTML = folderOptionsHtml().replace(/<option value="([^"]*)"/g,
        (m, v) => taken.has(v) ? '<option disabled value="' + v + '"' : m);
    }
  }

  function bwOpen(mode, folder, folders, opts) {
    const o = opts || {};
    // (2026.12.23-9) THE OFFLINE CRASH, FIXED: opening the workshop with
    // no server used to dereference a null scan answer and leave the
    // modal stuck on "scanning..." forever. The server door says it now.
    if (typeof requireServer === 'function' && !requireServer()) return;
    const root = bwDom();
    BW.mode = mode;
    BW.selIds = [];          // folder rounds; a selection round sets its own
    BW.unfiled = !!o.unfiled;
    BW.folders = (folders && folders.length) ? folders.slice() : [];
    root.classList.remove('hidden');
    root.classList.add('flex');
    const title = document.getElementById('bw-title');
    const sub = document.getElementById('bw-sub');
    const multi = BW.folders.length > 1;
    if (mode === 'fix') {
      title.textContent = multi
        ? `BATCH FIX — ${BW.folders.length} FOLDERS AT ONCE`
        : BW.unfiled
          ? 'BATCH FIX — THE UNFILED ASSETS'
          : 'BATCH FIX — A WHOLE FOLDER';
      sub.textContent = multi
        ? 'every error in every scoped folder, one prompt, one reply, all fixed at once'
        : BW.unfiled
          ? 'every error among the assets with no folder - and ONLY those, never the whole library'
          : 'every error in the folder, one prompt, one reply, all fixed at once';
    } else {
      title.textContent = 'BATCH RESTYLE — A WHOLE FOLDER';
      sub.textContent = 'one style lock applied to every asset, filed as their next revisions';
    }
    document.getElementById('bw-chips-wrap').classList.toggle('hidden', mode !== 'fix');
    document.getElementById('bw-lock-wrap').classList.toggle('hidden', mode !== 'restyle');
    document.getElementById('bw-lock-wrap').classList.toggle('flex', mode === 'restyle');
    // (2026.12.5-3) the CUSTOM EDIT round's instruction block shows only
    // for that mode.
    const iw = document.getElementById('bw-instruction-wrap');
    if (iw) {
      iw.classList.toggle('hidden', mode !== 'custom');
      iw.classList.toggle('flex', mode === 'custom');
    }
    const sel = document.getElementById('bw-folder');
    sel.innerHTML = folderOptionsHtml();
    sel.disabled = false;   // a selection round disables it again (70)
    const rb0 = document.getElementById('bw-rescan');
    if (rb0) rb0.textContent = 'RESCAN';
    if (folder && [...sel.options].some(o2 => o2.value === folder)) sel.value = folder;
    else if (BW.unfiled) sel.value = '';
    BW.folder = sel.value;
    if (mode === 'fix' && !BW.folders.length && BW.folder && !BW.unfiled) BW.folders = [BW.folder];
    document.getElementById('bw-answer').value = '';
    bwRenderFiling();
    bwPaintChips();
    bwRescan();
  }

  async function bwRescan() {
    // A selection round (opened from SELECT BATCH PROCESSES) scans the
    // ticked ids, not a folder.
    if ((BW.selIds || []).length) { await selBatchScan(); return; }
    const sel = document.getElementById('bw-folder');
    // The SCOPE: the chips' folders when there are several, else the
    // one-folder picker. The server answers with each broken asset's own
    // folder so the rows can be badged (2026.12.4-9).
    if (BW.mode === 'fix' && (BW.folders || []).length) {
      BW.folder = BW.folders[0] || '';
    } else {
      BW.folder = sel.value;
      if (BW.mode === 'fix' && BW.folder && !BW.unfiled) BW.folders = [BW.folder];
    }
    bwPaintChips();
    BW.broken = []; BW.prompt = ''; BW.waiting = [];
    BW.scanDone = false; BW.scanning = true;
    const scanHost = document.getElementById('bw-scan');
    const seq = ++BW.seq;
    scanHost.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">scanning…</div>';
    document.getElementById('bw-prompt').textContent = '';
    document.getElementById('bw-prompt-meta').textContent = '';

    // The scan and the prompt are one server round trip: the endpoint
    // walks the folder - or EVERY scoped folder at once - collects every
    // head revision that fails, and compiles the ONE repair/restyle
    // prompt for exactly those assets.
    const ep = BW.mode === 'fix' ? '/api/prompt/fixbatch' : '/api/prompt/restyle';
    const multi = BW.mode === 'fix' && (BW.folders || []).length;
    const body = BW.mode === 'fix'
      ? (multi
          ? { folders: BW.folders, includeSource: BW.includeSource, doctrine: BW.doctrine }
          : { folder: BW.folder, includeSource: BW.includeSource, doctrine: BW.doctrine,
              ...(BW.unfiled ? { unfiled: true } : {}) })
      : { folder: BW.folder, includeSource: BW.includeSource, doctrine: BW.doctrine,
          styleLock: (document.getElementById('bw-lock').value || '').trim() };
    let r = null;
    try {
      r = await withBusy('SCANNING THE FOLDER…', () => apiCall(ep, { method: 'POST', body: JSON.stringify(body) }));
    } catch (err) {
      BW.scanning = false;
      scanHost.innerHTML = `<div class="font-mono text-[10px] text-red-300">scan failed: ${escapeHtml(err.message)}
        <button class="ec-act ml-2" id="bw-scan-retry">RESCAN</button></div>`;
      const rb = scanHost.querySelector('#bw-scan-retry');
      if (rb) rb.addEventListener('click', () => bwRescan());
      return;
    }
    // (2026.12.23-9) THE OFFLINE NULL, CAUGHT: apiCall answers null (no
    // server, bounded retry) instead of throwing - the old code read
    // r.broken and died as an unhandled rejection with the modal stuck
    // on "scanning...".
    if (seq !== BW.seq) return;
    if (!r) {
      BW.scanning = false;
      scanHost.innerHTML = `<div class="font-mono text-[10px] text-red-300">the studio server is not answering - start studio_server.py, then RESCAN.
        <button class="ec-act ml-2" id="bw-scan-retry">RESCAN</button></div>`;
      const rb = scanHost.querySelector('#bw-scan-retry');
      if (rb) rb.addEventListener('click', () => bwRescan());
      return;
    }
    BW.scanning = false; BW.scanDone = true;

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
      // The scope label says the whole truth: one folder, or every
      // scoped folder at once.
      const scopeNames = (multi ? BW.folders : (BW.folder ? [BW.folder] : []))
        .map(f => `${escapeHtml(f)}/`);
      const scopeLabel = scopeNames.length > 3
        ? scopeNames.slice(0, 3).join(', ') + ` + ${scopeNames.length - 3} more`
        : (scopeNames.join(', ') || 'the library');
      if (!BW.broken.length) {
        scanHost.innerHTML = `
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-[14px] text-emerald-300">verified</span>
            <span class="font-mono text-[10.5px] text-emerald-200">Nothing is broken in ${scopeLabel} — every head revision compiles.</span>
          </div>`;
        // (2026.12.23-9) NO BLANK PANE ANY MORE: the old early-return left
        // the prompt pane empty here - exactly what "the prompt doesn't
        // load" looked like. The flow falls through to bwBuild, which
        // paints the honest "(nothing to ask)" line instead of silence.
      } else {
      scanHost.innerHTML = `
        <div class="flex items-center gap-2 flex-wrap">
          <span class="material-symbols-outlined text-[14px] text-amber-300">error</span>
          <span class="font-mono text-[10.5px] text-zinc-200">${BW.broken.length} broken asset(s) in <span class="text-zinc-100">${scopeLabel}</span></span>
          ${BW.waiting.length ? `<span class="font-mono text-[9.5px] text-zinc-500">+ ${BW.waiting.length} more in the next round</span>` : ''}
          <span class="flex-1"></span>
          <span class="font-mono text-[9px] text-zinc-500">${BW.broken.reduce((n, b) => n + (b.errors || 1), 0)} error(s) total</span>
        </div>
        <div class="flex flex-col gap-1 max-h-40 overflow-y-auto pr-0.5">${BW.broken.map(b => `
          <div class="flex items-center gap-2 px-2 py-1 rounded-lg bg-white/[0.03] border border-white/[0.07] min-w-0" title="${escapeHtml(b.folder || 'unfiled')}/">
            <span class="font-mono text-[10px] text-zinc-200 truncate flex-1">${escapeHtml(b.name)}</span>
            ${(b.folder || multi) ? `<span class="font-mono text-[8.5px] px-1.5 py-0.5 rounded-full bg-sky-400/10 text-sky-300 border border-sky-400/25 shrink-0 truncate max-w-[9rem]">${escapeHtml(b.folder || 'unfiled')}/</span>` : ''}
            <span class="font-mono text-[9px] text-zinc-500 shrink-0">${b.kind} · ${b.tag}</span>
            <span class="font-mono text-[9px] ${b.errors > 2 ? 'text-red-300' : 'text-amber-300'} shrink-0">${b.errors} err</span>
          </div>`).join('')}</div>`;
      }
    }
    bwBuild(r);
  }

  async function bwBuild(prefetched) {
    // (2026.12.23-9) ONE BUILDER, EVERY ROUND SHAPE. The old builder knew
    // folder rounds only: it bailed on the whole-library fix round (no
    // folder, no folders) and - worse - a SELECTION round rebuilt the
    // prompt from the most-common folder, silently widening the ticked
    // set to whoever else lived there. The round's own scope is the only
    // scope any rebuild uses now.
    const isSel = (BW.selIds || []).length;
    if (!isSel && !BW.unfiled && !BW.folder && !(BW.folders || []).length
        && BW.mode !== 'fix') return;
    let r = prefetched;
    if (!r) {
      const ep = isSel
        ? (BW.mode === 'custom' ? '/api/prompt/editbatch' : '/api/prompt/fixbatch')
        : (BW.mode === 'fix' ? '/api/prompt/fixbatch' : '/api/prompt/restyle');
      const multiB = !isSel && BW.mode === 'fix' && (BW.folders || []).length;
      const body = isSel
        ? { projectIds: BW.selIds, includeSource: BW.includeSource,
            doctrine: BW.doctrine,
            ...(BW.mode === 'custom' ? { instruction: BW.instruction || '' } : {}) }
        : (BW.mode === 'fix'
            ? (multiB
                ? { folders: BW.folders, includeSource: BW.includeSource, doctrine: BW.doctrine }
                : { folder: BW.folder, includeSource: BW.includeSource,
                    doctrine: BW.doctrine,
                    ...(BW.unfiled ? { unfiled: true } : {}) })
            : { folder: BW.folder, includeSource: BW.includeSource,
                doctrine: BW.doctrine,
                styleLock: (document.getElementById('bw-lock').value || '').trim() });
      try {
        r = await withBusy('BUILDING THE PROMPT…', () => apiCall(ep, { method: 'POST', body: JSON.stringify(body) }));
      } catch (err) {
        document.getElementById('bw-prompt').textContent = 'Could not build: ' + err.message;
        return;
      }
      // (2026.12.23-9) the offline null, caught here too - a stuck pane
      // that says nothing is worse than a pane that says the truth.
      if (!r) {
        document.getElementById('bw-prompt').textContent =
          'the studio server is not answering - start studio_server.py, then RESCAN.';
        return;
      }
    }
    BW.prompt = r.prompt || '';
    BW.scanDone = true;
    document.getElementById('bw-prompt').textContent =
      BW.prompt || '(nothing to ask - every asset in this round compiles)';
    document.getElementById('bw-prompt-meta').textContent = BW.prompt
      ? `${BW.prompt.length.toLocaleString()} chars` + (r.kinds ? ` · grammar ${r.kinds.length}x` : '')
      : '';
  }

  /* (2026.12.23-9) THE RELAY, IN THE WORKSHOP. The same /api/llm/run door
   * 124-fix-with-ai.js uses: the compiled prompt goes to the configured
   * provider, the reply lands in the paste box for review. NEVER
   * auto-filed - the FILE button stays the operator's move. */
  async function bwRelay() {
    const btn = document.getElementById('bw-relay');
    if (!BW.prompt) {
      toast('NOTHING TO SEND', 'The scan has not produced a prompt yet - RESCAN first.', 'warn');
      return;
    }
    const was = btn.textContent;
    btn.disabled = true; btn.textContent = 'ASKING…';
    try {
      const base = (typeof API !== 'undefined' && API && API.BASE) ? API.BASE : '';
      const res = await fetch(base + '/api/llm/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: BW.prompt }),
      });
      let data = {};
      try { data = await res.json(); } catch { /* the error path says it */ }
      if (data && data.ok === true && typeof data.rawAiResponse === 'string'
          && data.rawAiResponse.trim()) {
        document.getElementById('bw-answer').value = data.rawAiResponse;
        toast('AI REPLIED', 'The reply is in the paste box - review it, then FILE when it looks right. Nothing is written yet.', 'ok');
      } else {
        toast('AI NOT ASKED', String((data && data.error) || ('HTTP ' + res.status))
          + ' - configure a provider in Settings, or COPY and paste to your AI by hand.', 'err');
      }
    } catch (err) {
      toast('RELAY FAILED', String(err.message || err)
        + ' - the relay lives on the studio server; is it running?', 'err');
    } finally {
      btn.disabled = false; btn.textContent = was;
    }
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
        note: (BW.selIds || []).length
          ? (BW.mode === 'custom'
              ? 'batch edit round: ' + String(BW.instruction || '').slice(0, 80)
              : 'selection round')
          : BW.mode === 'fix' ? 'batch repair round' : 'batch restyle round',
      });
      if (boot === null) { toast('FILING CANCELLED', 'Nothing was written.', 'warn'); return; }
      const rows = boot.intake || [];
      const pass = rows.filter(r => r.status === 'PASS').length;
      document.getElementById('bw-answer').value = '';
      renderIntakeResults(rows);
      markFresh(rows.filter(r => r.projectId).map(r => r.projectId));
      await afterMutation(boot,
        BW.mode === 'custom' ? 'BATCH EDIT FILED'
          : BW.mode === 'fix' ? 'BATCH REPAIR FILED' : 'BATCH RESTYLE FILED',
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
