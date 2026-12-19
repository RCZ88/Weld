/* =====================================================================
 * DesignBridge Studio - 25-intake.js
 * INTAKE - many documents from one pasted AI answer.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * INTAKE — many documents from one answer
   * The prompt leaves in one copy; the answer can come back carrying six
   * assets, or three takes on one. Pasting them one at a time was the slowest
   * part of the loop, so this splits the blob, compiles every document for
   * real, and files each one either as a new asset or as the next version of
   * the asset whose name it carries.
   * ===================================================================== */
  const intakeModal = document.getElementById('intake-modal');
  const INTAKE_DECL = /^(model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx)\s+["\w]/;

  /** The same split the server performs, run locally so the count is live. */
  function intakeSplit(text) {
    text = String(text || '').replace(/\r\n/g, '\n');
    if (!text.trim()) return [];
    const fenced = [...text.matchAll(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g)].map(m => m[1]);
    const looks = d => d.split('\n').some(l => INTAKE_DECL.test(l.trim()));
    let docs = fenced.filter(looks).map(d => d.replace(/\n+$/, ''));
    if (docs.length) return docs;
    docs = [];
    let cur = [];
    for (const raw of text.split('\n')) {
      if (INTAKE_DECL.test(raw.trim()) && cur.some(l => l.trim())) { docs.push(cur.join('\n')); cur = [raw]; }
      else cur.push(raw);
    }
    if (cur.some(l => l.trim())) docs.push(cur.join('\n'));
    return docs.filter(looks).map(d => d.replace(/\n+$/, ''));
  }
  function intakeDocName(doc) {
    // (2026.12.19) Same rule as the server's document_name(): a BARE track
    // keyword line ("flora" alone - a fence tag that rode along) names
    // nothing; the real declaration follows it. Skip those, and read the
    // first real match in the first few non-comment lines, so a fenced
    // ```flora document is named by its `flora <name>` header, not
    // untitled_flora_*.
    const BARE = /^(model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx|fx)$/;
    let seen = 0;
    for (const raw of doc.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      if (++seen > 6) break;
      const words = line.split(/\s+/);
      if (words.length === 1 && BARE.test(words[0].toLowerCase())) continue;
      const m = /^(?:model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx)\s+"?([A-Za-z0-9_-]+)"?/.exec(line);
      if (m) return m[1];
    }
    return '';
  }

  /** Say what will happen before it happens — the whole point of a batch
   *  operation is seeing the plan while it is still editable. Every line
   *  names the PATH it will land on, and the replace count is said out
   *  loud, because 'known asset' hides what actually happens to it. */
  function renderIntakeDetect() {
    const docs = intakeSplit(document.getElementById('intake-input').value);
    const mode = document.getElementById('intake-mode').value;
    const fhost = document.getElementById('intake-filing');
    const fo = readFilingOptions(fhost);
    const folder = fo.folder || '';
    const el = document.getElementById('intake-detect');
    const explain = document.getElementById('intake-explain');
    const p = getActiveProject();
    if (!docs.length) {
      el.textContent = 'nothing detected yet';
      el.className = 'font-mono text-[10.5px] text-zinc-500';
    } else {
      const names = docs.map(intakeDocName);
      const known = names.filter(n => n && Object.values(state.projects).some(x => x.name === n || x.id === n));
      const at = folder ? ` into ${folder}/` : '';
      let line = `${docs.length} document${docs.length === 1 ? '' : 's'}${at}`;
      if (mode === 'auto') line += ` · ${known.length} match an existing asset · landing: ${(FO_PLACEMENTS[fo.placement] || {}).label || '—'}`;
      else if (mode === 'versions') line += ` · ${docs.length} new version${docs.length === 1 ? '' : 's'} of ${p ? p.name : '—'}`;
      else line += ` · all new assets${at}`;
      el.textContent = line + (docs.length > 24 ? ' — over the 24 limit' : '');
      el.className = `font-mono text-[10.5px] ${docs.length > 24 ? 'text-amber-300' : 'text-zinc-300'}`;
    }
    // The explain line IS the landing contract, in the module's own words
    // - the same words every other door uses, so filing never surprises.
    explain.innerHTML = mode === 'versions'
      ? `Every document becomes the next version of ${p ? p.name : 'the open asset'}, in the order pasted — that is how you compare three takes on one thing. A document that does not compile is still filed, with its diagnostics.`
      : mode === 'assets'
        ? `Every document becomes its own new asset${folder ? ` in <span class="text-zinc-300">${escapeHtml(folder)}/</span>` : ''}, even when its name matches something you already have. A document that does not compile is still filed, with its diagnostics.`
        : escapeHtml((FO_PLACEMENTS[fo.placement] || {}).desc
          || 'Names that already exist stop and ask. Everything else files as new.');
  }

  /** THE FILING OPTIONS BLOCK (the shared module). The Routing select
   *  picks the coarse shape; this always renders the COMPLETE landing:
   *  where it lands, the folder location, the track. AUTO remembers the
   *  last choice; the two locked modes stand down the fields that do not
   *  apply instead of hiding the block, so the contract is always on
   *  screen in the same place. */
  function renderIntakeFiling() {
    const host = document.getElementById('intake-filing');
    if (!host) return;
    const mode = document.getElementById('intake-mode').value;
    const p = getActiveProject();
    if (mode === 'versions') {
      renderFilingOptions(host, {
        id: 'intake', kind: 'paste', placements: ['version'], defaultPlacement: 'version',
        remember: false, showFolder: false, showTrack: false,
      });
    } else if (mode === 'assets') {
      renderFilingOptions(host, {
        id: 'intake', kind: 'paste', placements: ['new'], defaultPlacement: 'new',
        remember: false, folderLabel: 'Folder for the new assets', showTrack: true,
        onChange: renderIntakeDetect,
      });
    } else {
      renderFilingOptions(host, {
        id: 'intake', kind: 'paste',
        placements: ['ask', 'version', 'copy', 'replace'],
        defaultPlacement: 'ask',
        folderLabel: 'Folder for new assets & copies',
        showTrack: true,
        onChange: renderIntakeDetect,
      });
    }
  }

  /* =====================================================================
   * DUPLICATE NAMES - the decision dialog.
   *
   * A document whose model name matches an existing asset used to become
   * that asset's next version silently - replacing the head wherever the
   * asset was, without asking. Now the intake comes back carrying the
   * collisions and NOTHING is written until each one is decided:
   * REPLACE THE HEAD (overwrite it in place, same tag), ADD AS NEW
   * VERSION, CREATE A COPY, or SKIP, per name or all at once.
   *
   * Every row says WHAT is being replaced and WHERE it lives: the asset's
   * folder path, the head revision's tag/date/status - and, for a copy,
   * the folder the copy would land in. A batch decision made blind is a
   * batch decision regretted.
   * ===================================================================== */
  function askIntakeDuplicates(collisions, message, destination) {
    return new Promise(resolve => {
      let root = document.getElementById('dup-decide-modal');
      if (root) root.remove();
      root = document.createElement('div');
      root.id = 'dup-decide-modal';
      root.className = 'fixed inset-0 z-[130] hidden items-center justify-center bg-black/70 backdrop-blur-sm';
      const choice = {};          // name -> 'replace' | 'version' | 'copy' | 'skip'
      const dest = String(destination || '').trim();
      root.innerHTML = `
        <div class="w-[640px] max-w-[94vw] max-h-[88vh] flex flex-col rounded-3xl bg-[#0d0f14] border border-amber-400/25 shadow-2xl overflow-hidden" style="animation:modalIn .16s ease-out">
          <div class="px-5 pt-4 pb-3 border-b border-white/[0.08] flex items-center gap-2">
            <span class="material-symbols-outlined text-[16px] text-amber-300">warning</span>
            <div class="min-w-0">
              <div class="font-mono text-[11px] font-bold text-white">NAME${collisions.length === 1 ? '' : 'S'} ALREADY EXIST${collisions.length === 1 ? 'S' : ''} — WHAT REPLACES WHAT</div>
              <div class="font-mono text-[10px] text-zinc-400">nothing has been written yet</div>
            </div>
            <button class="ml-auto p-1 rounded-lg hover:bg-white/10 tactile-btn" id="dup-close">
              <span class="material-symbols-outlined text-[16px] text-zinc-400">close</span>
            </button>
          </div>
          <div class="px-5 py-3 border-b border-white/[0.06] font-mono text-[10px] text-zinc-400 leading-snug">
            ${escapeHtml(message || '')}
          </div>
          <div class="flex-1 overflow-y-auto px-5 py-3 flex flex-col gap-2">
            ${collisions.map(c => {
              const fp = String(c.folder || '').trim();
              const path = fp ? `${fp}/${c.name}` : `${c.name}  (unfiled)`;
              const headBit = c.headTag
                ? `head ${escapeHtml(c.headTag)} · ${escapeHtml(String(c.headStatus || 'PASS'))}${c.headErrors ? ` · ${c.headErrors} err` : ''}${c.headDate ? ` · ${escapeHtml(String(c.headDate))}` : ''}`
                : `${c.revisions || 0} revision(s) on file`;
              return `
              <div class="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] flex flex-col gap-1.5" data-dup-row="${escapeHtml(c.name)}">
                <div class="flex items-center gap-2 flex-wrap">
                  <div class="flex flex-col min-w-0 flex-1">
                    <span class="font-mono text-[10.5px] font-semibold text-zinc-100 truncate" title="${escapeHtml(path)}">${escapeHtml(c.name)}</span>
                    <span class="font-mono text-[9px] text-zinc-500 truncate">
                      <span class="material-symbols-outlined text-[9px] align-middle text-zinc-500">folder_open</span>
                      ${escapeHtml(path)} · ${headBit}
                    </span>
                  </div>
                  <div class="flex items-center gap-1 shrink-0 flex-wrap" data-dup-choice="${escapeHtml(c.name)}">
                    ${[['replace', 'REPLACE HEAD'], ['version', 'NEW VERSION'], ['copy', 'NEW COPY'], ['skip', 'SKIP']].map(([v, lab]) => `
                      <button class="px-2 py-1 rounded-lg font-mono text-[9.5px] font-bold border tactile-btn"
                              data-dup-pick="${escapeHtml(c.name)}" data-dup-val="${v}"
                              title="${v === 'replace'
                                ? 'The head revision\u2019s SOURCE is overwritten by this document - same revision, same tag, new date. The model on file becomes this document.'
                                : v === 'version'
                                  ? 'Compile this document as the asset\u2019s NEXT revision - the head moves to it, the old one stays in history'
                                  : v === 'copy'
                                    ? `File it as a NEW asset${dest ? ` in ${dest}/` : ''}; the original is untouched`
                                    : 'File nothing for this name'}">${lab}</button>`).join('')}
                  </div>
                </div>
                <div class="font-mono text-[8.5px] text-zinc-600 leading-snug" data-dup-effect="${escapeHtml(c.name)}">pick what happens to ${escapeHtml(path)}</div>
              </div>`;
            }).join('')}
          </div>
          <div class="px-5 py-3 border-t border-white/[0.08] flex items-center gap-2 flex-wrap">
            <span class="font-mono text-[9.5px] text-zinc-500 flex-1">apply one choice to all:</span>
            <button class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="dup-all-replace" title="Every collision's head revision is overwritten by its document, in place">ALL: REPLACE HEAD</button>
            <button class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="dup-all-version">ALL: NEW VERSION</button>
            <button class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="dup-all-copy">ALL: NEW COPY</button>
            <button class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="dup-all-skip">ALL: SKIP</button>
          </div>
          <div class="px-5 py-3 border-t border-white/[0.08] flex items-center gap-2">
            <span class="font-mono text-[9.5px] text-zinc-500" id="dup-note">pick for every name</span>
            <div class="flex-1"></div>
            <button class="px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn" id="dup-cancel">CANCEL</button>
            <button class="px-3.5 py-1.5 rounded-full bg-amber-400/90 hover:bg-amber-300 font-mono text-[10.5px] font-bold text-black tactile-btn" id="dup-file" disabled>FILE EVERYTHING</button>
          </div>
        </div>`;
      document.body.appendChild(root);
      root.classList.remove('hidden'); root.classList.add('flex');

      const EFFECT = {
        replace: n => `REPLACE HEAD: ${n}'s current head revision is overwritten by this document — same revision, same tag, new source & date. History count unchanged.`,
        version: n => `NEW VERSION: this document becomes ${n}'s next revision — the head moves to it, the previous one stays in history.`,
        copy: n => `NEW COPY: files a new asset (a free name is derived from ${n})${dest ? ` in ${dest}/` : ' in the chosen folder'} — the original is untouched.`,
        skip: n => `SKIP: nothing is filed for ${n} — the import simply passes it over.`,
      };
      const paint = () => {
        collisions.forEach(c => {
          const picked = choice[c.name];
          root.querySelectorAll(`[data-dup-pick="${CSS.escape(c.name)}"]`).forEach(b => {
            const on = b.dataset.dupVal === picked;
            b.className = 'px-2 py-1 rounded-lg font-mono text-[9.5px] font-bold border tactile-btn '
              + (on ? (picked === 'skip'
                  ? 'bg-zinc-500/30 border-zinc-400/50 text-zinc-200'
                  : picked === 'copy'
                    ? 'bg-sky-400/20 border-sky-400/50 text-sky-200'
                    : picked === 'version'
                      ? 'bg-emerald-400/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-amber-400/20 border-amber-400/50 text-amber-200')
                : 'bg-white/[0.04] border-white/10 text-zinc-400 hover:text-zinc-200');
          });
          const eff = root.querySelector(`[data-dup-effect="${CSS.escape(c.name)}"]`);
          if (eff) {
            eff.textContent = picked ? EFFECT[picked](c.name)
              : `pick what happens to ${String(c.folder ? c.folder + '/' : '')}${c.name}`;
            eff.className = 'font-mono text-[8.5px] leading-snug '
              + (picked === 'replace' ? 'text-amber-300/90' : picked ? 'text-zinc-500' : 'text-zinc-600');
          }
        });
        const done = collisions.every(c => choice[c.name]);
        const btn = root.querySelector('#dup-file');
        btn.disabled = !done;
        btn.classList.toggle('opacity-40', !done);
        const reps = collisions.filter(c => choice[c.name] === 'replace').length;
        root.querySelector('#dup-note').textContent = done
          ? `ready to file${reps ? ` — ${reps} head revision(s) will be REPLACED` : ''}`
          : `pick for every name (${collisions.length - Object.keys(choice).filter(k => choice[k]).length} left)`;
      };
      root.querySelectorAll('[data-dup-pick]').forEach(b =>
        b.addEventListener('click', () => {
          choice[b.dataset.dupPick] = b.dataset.dupVal;
          paint();
        }));
      [['#dup-all-replace', 'replace'], ['#dup-all-version', 'version'], ['#dup-all-copy', 'copy'], ['#dup-all-skip', 'skip']]
        .forEach(([sel, val]) => root.querySelector(sel).addEventListener('click', () => {
          collisions.forEach(c => { choice[c.name] = val; });
          paint();
        }));
      const finish = v => { root.remove(); resolve(v); };
      root.querySelector('#dup-close').addEventListener('click', () => finish(null));
      root.querySelector('#dup-cancel').addEventListener('click', () => finish(null));
      root.addEventListener('click', e => { if (e.target === root) finish(null); });
      root.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); finish(null); } });
      root.querySelector('#dup-file').addEventListener('click', () => {
        if (collisions.every(c => choice[c.name])) finish(choice);
      });
      paint();
    });
  }

  /** File an intake, asking about duplicate names on the way.
   *  Resolves to {boot} when filed, or null when cancelled.
   *  (2026.12.6-1) A REAL BATCH GOES THROUGH THE JOB ROUTE: a paste of
   *  three or more documents is one-by-one work, so it runs on the
   *  server with a progress heartbeat and the busy bar shows WHICH
   *  document is compiling and how many are left ("4 / 12 · tower_keep")
   *  instead of a bare "COMPILING…". One or two documents keep the
   *  direct one-request round - the job machinery would cost more than
   *  the compile it measures. */
  const INTAKE_JOB_MIN_DOCS = 3;

  /** The watched round: start the job, poll its status, resolve the boot
   *  payload (needsDecision included - the duplicate dialog works on the
   *  job route exactly as it does on the direct one). */
  function fileIntakeViaJob(payload) {
    return new Promise(async (resolve, reject) => {
      let jid = '';
      try {
        const start = await apiCall('/api/intake/job', {
          method: 'POST', body: JSON.stringify(payload) });
        jid = start.job;
      } catch (err) { reject(err); return; }
      busyOn('FILING THE BATCH…', 'starting…');
      let dead = 0;
      const timer = setInterval(async () => {
        let st;
        try {
          st = await apiCall(`/api/intake/job/status?job=${encodeURIComponent(jid)}`, { method: 'GET' }, true);
          dead = 0;
        } catch (err) {
          // A dead poll is not a dead job until it repeats: the server may
          // simply be busy compiling. Give it three honest tries.
          if (++dead < 3) return;
          clearInterval(timer); busyOff(); reject(err); return;
        }
        busyProgress(st.done_n, Math.max(st.total, 1),
          st.total ? `${st.done_n} / ${st.total} · ${st.current}` : 'reading the documents…');
        if (st.failed) { clearInterval(timer); busyOff(); reject(new Error(st.error || 'the intake failed')); return; }
        if (st.done && st.result != null) { clearInterval(timer); busyOff(); resolve(st.result); }
      }, 300);
    });
  }

  async function fileIntake(payload) {
    const docCount = intakeSplit(payload.text || '').length;
    const send = docCount >= INTAKE_JOB_MIN_DOCS
      ? fileIntakeViaJob
      : (p => apiCall('/api/intake', { method: 'POST', body: JSON.stringify(p) }));
    let boot = await send(payload);
    let guard = 0;
    while (boot && boot.needsDecision && guard++ < 4) {
      const decisions = await askIntakeDuplicates(
        boot.collisions || [], boot.message, boot.destination || payload.folder || '');
      if (!decisions) return null;
      boot = await send(Object.assign({}, payload, { decisions }));
    }
    return boot;
  }
  window.fileIntake = fileIntake;

  function openIntake() {
    intakeModal.classList.remove('hidden'); intakeModal.classList.add('flex');
    renderIntakeFiling();
    // The provenance fields remember the last AI + chat used, so a series
    // of rounds from one conversation never re-types them.
    intakePrefillProv();
    document.getElementById('intake-results').classList.add('hidden');
    renderIntakeDetect();
    document.getElementById('intake-input').focus();
  }
  function closeIntake() { intakeModal.classList.add('hidden'); intakeModal.classList.remove('flex'); }
  /* Intake can carry whatever is already pasted in the cassette, but it is
   * not a button there: it creates assets and versions across the workspace,
   * so it belongs with the other ways assets arrive, not inside one reply. */
  function openIntakeCarrying() {
    const raw = (document.getElementById('ai-cassette-input') || {}).value || '';
    openIntake();
    if (raw.trim()) {
      document.getElementById('intake-input').value = raw;
      renderIntakeDetect();
    }
  }
  document.getElementById('close-intake-btn').addEventListener('click', closeIntake);
  document.getElementById('cancel-intake-btn').addEventListener('click', closeIntake);
  // Esc closes the intake like every other door - a popup that ignores the
  // keyboard is a popup you have to mouse-hunt closed. (The ask dialogs stop
  // propagation on their own Escape handling, so a nested ask wins first.)
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !intakeModal.classList.contains('hidden')
        && !document.getElementById('dup-decide-modal')) {
      closeIntake();
    }
  });
  document.getElementById('intake-input').addEventListener('input', renderIntakeDetect);
  document.getElementById('intake-mode').addEventListener('change', () => {
    renderIntakeFiling();
    renderIntakeDetect();
  });
  intakeModal.addEventListener('click', e => { if (e.target === intakeModal) closeIntake(); });

  /* The provenance fields: remembered across rounds (the last AI + chat
   * used), required unless the paste is hand-made. Every asset this round
   * files carries the signature, so "which model came from which chat"
   * has an answer at the SOURCES view for every asset in the library. */
  function intakeProvReady() {
    const hand = document.getElementById('intake-handmade');
    if (hand && hand.checked) return true;
    const m = document.getElementById('intake-ai-model');
    return !!(m && (m.value || '').trim());
  }
  function intakePrefillProv() {
    const s = (state && state.settings) || {};
    const m = document.getElementById('intake-ai-model');
    const c = document.getElementById('intake-ai-chat');
    if (m && !m.value) m.value = s.provModel || '';
    if (c && !c.value) c.value = s.provChat || '';
  }
  document.getElementById('intake-handmade').addEventListener('change', e => {
    const wrap = e.target.closest('.p-2\.5');
    if (wrap) wrap.style.opacity = e.target.checked ? '0.55' : '1';
  });

  document.getElementById('confirm-intake-btn').addEventListener('click', async () => {
    if (!requireServer()) return;
    intakePrefillProv();
    if (!intakeProvReady()) {
      toast('WHICH AI MADE THIS?', 'Name the AI model (or tick hand-made, no AI) - every asset this round files carries the signature, so its source can be traced.', 'warn');
      document.getElementById('intake-ai-model').focus();
      return;
    }
    const text = document.getElementById('intake-input').value;
    if (!intakeSplit(text).length) {
      toast('NOTHING TO FILE', 'No design document found in that text.', 'warn');
      return;
    }
    const mode = document.getElementById('intake-mode').value;
    const p = getActiveProject();
    if (mode === 'versions' && !p) { toast('NO TARGET', 'Open the asset these are versions of first.', 'warn'); return; }
    const fo = readFilingOptions(document.getElementById('intake-filing'));
    const folder = fo.folder || '';
    const hand = document.getElementById('intake-handmade').checked;
    const aiModel = (document.getElementById('intake-ai-model').value || '').trim();
    const aiChat = (document.getElementById('intake-ai-chat').value || '').trim();
    const clean = document.getElementById('intake-clean').checked;
    if (aiModel && !hand) syncSettings({ provModel: aiModel, provChat: aiChat });
    const btn = document.getElementById('confirm-intake-btn');
    btn.disabled = true; btn.textContent = 'COMPILING…';
    try {
      const boot = await fileIntake({
        text, mode, folder, clean,
        // AUTO honours the landing picked in the filing block; the locked
        // modes carry their own semantics, so the decision field is not
        // sent at all.
        dup: mode === 'auto' ? (fo.placement || 'ask') : undefined,
        track: fo.track || 'auto',
        projectId: mode === 'versions' ? p.id : '',
        style: activeStyle(),
        signature: hand ? { by: 'operator', note: 'hand-made paste' }
          : { by: aiModel || 'unknown AI', chat: aiChat, note: 'pasted intake round' },
      });
      if (boot === null) { toast('INTAKE CANCELLED', 'Nothing was written.', 'warn'); return; }
      renderIntakeResults(boot.intake || [], boot.typeCounts || null);
      const rows = boot.intake || [];
      const pass = rows.filter(r => r.status === 'PASS').length;
      const failed = rows.filter(r => r.status !== 'PASS').length;
      const cleaned = boot.cleanedLines || 0;
      document.getElementById('intake-input').value = '';
      renderIntakeDetect();
      markFresh(rows.filter(r => r.projectId).map(r => r.projectId));
      await afterMutation(boot, 'INTAKE FILED',
        `${rows.length} document${rows.length === 1 ? '' : 's'} · ${pass} compiling${failed ? ` · ${failed} with errors` : ''}`
        + (cleaned ? ` · ${cleaned} chatter line${cleaned === 1 ? '' : 's'} ignored (KEEP ONLY THE DSL)` : ''),
        failed ? 'warn' : 'ok');
      // (2026.12.17-3) No post-intake ask. The update-the-unmapped popup
      // fires ONLY from a texture configuration change (db:texconfig);
      // pasting documents - the studio's most frequent action - must never
      // be the thing that interrupts the operator. The batch mapping
      // modal's row reports the unmapped state whenever it is opened.
    } catch (err) { toast('INTAKE FAILED', err.message, 'err'); }
    finally { btn.disabled = false; btn.textContent = 'FILE EVERYTHING'; }
  });

  /** The receipt: every document, where it went, and whether it compiled.
   *  A batch operation that reports only a total is not auditable.
   *
   *  (2026.12.16-7) THE HORIZONTAL TYPE-BREAKDOWN BAR rides the top of
   *  the receipt: a mixed batch ("3 models + 4 structures + 2 textures +
   *  1 vfxbank + 1 soundbank") used to render as one tall wall of cards
   *  that pushed everything off-screen. Two compact rows now - type
   *  counter pills (ALL · MODELS 3 · STRUCTURES 4 · ...) and the asset
   *  names grouped inline by type with PASS/FAIL dots, clickable to
   *  inspect - capped at 112px so a 20-document batch never grows the
   *  modal past the screen. The full per-document receipt stays below
   *  it, as auditable as ever. */
  function renderIntakeResults(rows, typeCounts) {
    const box = document.getElementById('intake-results');
    if (!rows.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden'); box.classList.add('flex');
    // --- the type-breakdown ribbon ---
    const tc = typeCounts || {};
    const order = ['texture', 'sfx', 'vfx', 'model', 'prop', 'structure', 'flora', 'slotmap'];
    const LABEL = { texture: 'TEXTURES', sfx: 'SFX', vfx: 'VFX', model: 'MODELS',
                    prop: 'PROPS', structure: 'STRUCTURES', flora: 'FLORA',
                    slotmap: 'SLOTMAPS' };
    const kinds = order.filter(k => tc[k]);
    const total = rows.length;
    const pill = (label, n, active, dot) => `
      <button data-ib-pill="${active ? '' : 'x'}" class="px-2 py-0.5 rounded-full font-mono text-[8.5px] font-bold tactile-btn border whitespace-nowrap ${
        active ? 'bg-white/15 text-white border-white/25' : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:text-zinc-200'}">
        ${label}${n != null ? ` ${n}` : ''}${dot || ''}</button>`;
    const chips = kinds.map(k => {
      const group = rows.filter(r => r.kind === k);
      return `<div class="flex items-center gap-1 min-w-0">
        <span class="font-mono text-[8px] text-zinc-600 uppercase shrink-0">${LABEL[k] || k}:</span>
        ${group.map(r => `
          <button data-ib-chip="${escapeHtml(r.projectId || '')}" title="${escapeHtml(r.name)} · ${escapeHtml(r.kind)} · ${escapeHtml(r.status)}${r.error ? ' · ' + escapeHtml(r.error) : ''} — click to inspect"
            class="px-1.5 py-px rounded-full font-mono text-[8.5px] border whitespace-nowrap tactile-btn ${
              r.status === 'PASS' ? 'bg-emerald-400/10 text-emerald-300/90 border-emerald-400/20'
                                  : 'bg-red-400/10 text-red-300/90 border-red-400/25'}">
            ${r.status === 'PASS' ? '●' : '✕'} ${escapeHtml(r.name)}</button>`).join('')}
      </div>`;
    }).join('');
    const ribbon = `
      <div class="flex flex-col gap-1.5 rounded-xl bg-white/[0.03] border border-white/[0.07] p-2 max-h-[112px] overflow-hidden">
        <div class="flex items-center gap-1 flex-wrap">
          ${pill('ALL', total, true)}
          ${kinds.map(k => pill(LABEL[k] || k.toUpperCase(), tc[k], false)).join('')}
        </div>
        <div class="flex items-center gap-2 flex-wrap overflow-x-auto db-scroll pb-0.5">${chips}</div>
      </div>`;
    // --- the full receipt ---
    box.innerHTML = ribbon + rows.map(r => {
      const ok = r.status === 'PASS';
      const routeLabel = r.route === 'replace' ? `REPLACED ${r.tag} of ${r.projectId}`
        : r.route === 'version' ? `${r.tag} of ${r.projectId}`
        : r.route === 'asset' ? `new asset · ${r.tag}` : 'skipped';
      return `
        <div class="px-2.5 py-1.5 rounded-xl bg-black/40 border ${ok ? 'border-white/[0.09]' : 'border-red-500/25'} flex items-center gap-2">
          <span class="font-mono text-[9.5px] text-zinc-600 w-3 shrink-0">${r.index}</span>
          <span class="material-symbols-outlined text-[12px] ${ok ? 'text-zinc-300' : 'text-red-300'} shrink-0">${escapeHtml(TRACK_ICONS[r.kind] || 'data_object')}</span>
          <div class="flex flex-col min-w-0 flex-1">
            <span class="font-mono text-[10.5px] font-semibold text-zinc-100 truncate">${escapeHtml(r.name)}</span>
            <span class="font-mono text-[9px] text-zinc-500 truncate">${escapeHtml(r.kind)} · ${escapeHtml(routeLabel)}${r.error ? ` · ${escapeHtml(r.error)}` : ''}${r.cleanedLines ? ` · ${r.cleanedLines} chatter line${r.cleanedLines === 1 ? '' : 's'} dropped` : ''}</span>
          </div>
          <span class="font-mono text-[9.5px] font-semibold shrink-0 ${ok ? 'text-emerald-300' : 'text-red-300'}">${ok ? 'PASS' : `${r.errors} ERR`}</span>
        </div>`;
    }).join('');
    // a chip is a door to the asset it filed
    box.querySelectorAll('[data-ib-chip]').forEach(b =>
      b.addEventListener('click', () => {
        const pid = b.dataset.ibChip;
        if (!pid) return;
        closeIntake();
        if (typeof openAsset === 'function') openAsset(pid);
      }));
    box.querySelectorAll('[data-ib-pill]').forEach(b =>
      b.addEventListener('click', () => {
        toast('THE RECEIPT BELOW', 'Every document, where it went, and whether it compiled - the pills summarise it.', 'ok');
      }));
  }


