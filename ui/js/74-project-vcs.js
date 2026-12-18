/* =====================================================================
 * DesignBridge Studio - 74-project-vcs.js
 * PROJECT VERSIONS - the studio's own git, for the whole library.
 *
 * The studio versions ASSETS (revisions, branches) but the operator
 * works at the scale of the LIBRARY: "what changed since yesterday?",
 * "commit this milestone", "roll the whole project back to before the
 * mob pass". This is that layer, over /api/vcs:
 *
 *   status   - the working changes vs the last commit: added / changed /
 *              removed assets, each named, with what moved or recompiled;
 *   commit   - freeze the current state (message + the author from the
 *              provenance signature: which AI, which chat);
 *   log      - every commit: time, author, message, what it changed;
 *   restore  - put the library back to a commit's snapshot, through the
 *              studio's own doors (recreate, refile, recompile) so the
 *              per-asset history keeps telling the truth.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * The modal.
   * ------------------------------------------------------------------ */
  function vcsDom() {
    let root = document.getElementById('vcs-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'vcs-modal';
    root.className = 'hidden';
    root.innerHTML = `
      <div id="vcs-card">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-8 h-8 rounded-lg bg-emerald-400/15 border border-emerald-400/30 text-emerald-200 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[16px]">commit</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-sm font-bold text-white uppercase tracking-wide">Project versions</div>
            <div class="font-mono text-[9.5px] text-zinc-400">the whole library as one git — status · commit · log · restore</div>
          </div>
          <!-- (2026.12.5-3) THE BRANCH MAP DOOR: the BRANCHES pill moved
               out of the header (the bar was carrying 15+ controls and
               the search bar was being crushed) - the map is this
               window's domain, so it lives here now, plus the B key. -->
          <!-- (2026.12.17-4) THE LATEST-STATE HANDOVER. "There's no
               prompt for me to make sure that the AI is able to access
               the latest latest stuff." One copy: the build, the now,
               the last project commit, and EVERY asset's latest head
               revision with its stamps - plus the instruction that
               makes 'the latest' a contract, not a hope. -->
          <button class="px-3 h-8 rounded-full bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/35 flex items-center justify-center gap-1.5 font-mono text-[10.5px] font-semibold text-sky-200 hover:text-white tactile-btn shrink-0" id="vcs-copy-latest-btn" title="Copy the latest-state handover: every asset's newest head revision with its stamps, and the instruction that binds the next AI round to them">
            <span class="material-symbols-outlined text-[15px]">bolt</span><span>LATEST-STATE PROMPT</span>
          </button>
          <button class="px-3 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.16] border border-white/15 flex items-center justify-center gap-1.5 font-mono text-[10.5px] font-semibold text-zinc-200 hover:text-white tactile-btn shrink-0" id="open-branch-graph-btn" title="Visual commit & branch map (B)">
            <span class="material-symbols-outlined text-[15px]">hub</span><span>BRANCH MAP</span>
          </button>
          <button class="px-3 h-8 rounded-full bg-white/[0.09] hover:bg-white/[0.2] border border-white/20 flex items-center justify-center gap-1.5 font-mono text-[10.5px] font-bold text-zinc-100 hover:text-white tactile-btn shrink-0" id="vcs-close" title="Close (Esc)">
            <span class="material-symbols-outlined text-[15px]">close</span><span>CLOSE</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 px-5 py-4 overflow-y-auto flex flex-col gap-4" id="vcs-body">
          <div class="font-mono text-[10px] text-zinc-500">reading the versions…</div>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closeVcs(); });
    root.querySelector('#vcs-close').addEventListener('click', closeVcs);
    // (2026.12.17-4) THE LATEST-STATE HANDOVER - see the header button.
    root.querySelector('#vcs-copy-latest-btn').addEventListener('click', async () => {
      try {
        const now = new Date().toISOString();
        const log = await apiCall('/api/vcs/log', { method: 'GET' }, true);
        const last = (log && log.commits && log.commits[0]) || null;
        const ps = Object.values(state.projects || {});
        const lines = ps.map(p => {
          const head = (p.commits || [])[0] || {};
          return `- ${p.name} [${(p.track === 'auto' ? resolvedTrack(p) : p.track).toUpperCase()}]`
            + `${p.folder ? ` in ${p.folder}/` : ''}`
            + ` · head ${head.tag || '?'} of ${p.activeBranch || 'main'}`
            + ` · updated ${(p.updatedAt || p.createdAt || '?').replace('T', ' ').slice(0, 16)}`;
        });
        const text = [
          'DESIGNBRIDGE STUDIO - THE LATEST-STATE HANDOVER',
          `build ${window.DB_BUILD || '?'} · copied ${now.replace('T', ' ').slice(0, 19)}`,
          last ? `last project version: ${last.id} at ${String(last.at || '').replace('T', ' ').slice(0, 16)} - "${last.message || ''}"` : 'no project versions committed yet',
          '',
          `THE CONTRACT: work from these LATEST head revisions and no older ones.`,
          `When the operator says "the latest" or "newest", they mean exactly the`,
          `heads listed below as of ${now.slice(0, 10)}. If a round needs a specific`,
          `moment, use the library's date predicates - SINCE YYYY-MM-DD,`,
          `UNTIL YYYY-MM-DD, ON YYYY-MM-DD - the same ones the studio's own`,
          `filter uses. Every asset also answers to its updated-stamp below.`,
          '',
          `THE LIBRARY - ${ps.length} asset(s), each at its newest head:`,
          ...lines,
          '',
          'Ask for exactly these by name when you need their sources;',
          'COPY THE CONTENTS (batch door) or each asset\'s prompt carries them.',
        ].join('\n');
        await copyTextRobust(text);
        copyResultToast('clipboard', 'LATEST-STATE PROMPT COPIED',
          `${ps.length} asset(s) at their newest heads - paste it to your AI so the round starts from the latest.`);
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) closeVcs();
    });
    return root;
  }

  function openProjectVersions(scrollTo) {
    if (!requireServer()) return;
    const root = vcsDom();
    root.classList.remove('hidden');
    paintVcs(scrollTo === 'commit' ? 'commit' : null);
  }

  function closeVcs() {
    const root = document.getElementById('vcs-modal');
    if (root) root.classList.add('hidden');
  }

  /* ------------------------------------------------------------------ *
   * The body: status (working changes), commit, log.
   * ------------------------------------------------------------------ */
  async function paintVcs(focus) {
    const body = document.getElementById('vcs-body');
    if (!body || !API.LIVE) return;
    body.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">reading the versions…</div>';
    let st = null, log = null;
    try {
      st = await apiCall('/api/vcs/status', { method: 'GET' }, true);
      log = await apiCall('/api/vcs/log', { method: 'GET' }, true);
    } catch (err) {
      body.innerHTML = `<div class="font-mono text-[10.5px] text-red-300">${escapeHtml(err.message)}</div>`;
      return;
    }
    const c = st.counts || {};
    const sum = (c.added || 0) + (c.changed || 0) + (c.removed || 0);

    /* --- the working changes -------------------------------------- */
    const changeRow = (r, kind) => {
      const tone = kind === 'added' ? 'text-emerald-300' : kind === 'removed' ? 'text-red-300' : 'text-amber-300';
      const mark = kind === 'added' ? '+' : kind === 'removed' ? '−' : '~';
      const bits = [r.folder ? r.folder + '/' : '(unfiled)', r.track,
                    r.head, r.status]
        .filter(x => x).map(escapeHtml).join(' · ');
      const kinds = (r.kinds || []).join(', ');
      return `<div class="flex items-start gap-2 px-3 py-1.5 rounded-xl bg-black/25 border border-white/[0.05]">
        <span class="font-mono text-[10px] font-bold ${tone} shrink-0 w-3">${mark}</span>
        <span class="font-mono text-[10px] text-zinc-200 font-semibold min-w-0 truncate">${escapeHtml(r.name)}</span>
        <span class="font-mono text-[9px] text-zinc-500 min-w-0 truncate flex-1">${bits}${kinds ? ' — ' + escapeHtml(kinds) : ''}</span>
      </div>`;
    };
    const changesHtml = st.clean
      ? `<div class="px-3 py-2.5 rounded-xl bg-emerald-400/[0.06] border border-emerald-400/25 font-mono text-[10px] text-emerald-200">Nothing changed since the last commit — the working library and the committed state match exactly.</div>`
      : [
          (st.added || []).map(r => changeRow(r, 'added')).join(''),
          (st.changed || []).map(r => changeRow(r, 'changed')).join(''),
          (st.removed || []).map(r => changeRow(r, 'removed')).join(''),
        ].join('');

    /* --- the commit box ------------------------------------------- */
    const prov = (state && state.settings) || {};
    const sigModel = prov.provModel || '';
    const sigChat = prov.provChat || '';

    /* --- the log --------------------------------------------------- */
    const logHtml = !((log.commits || []).length)
      ? '<div class="font-mono text-[10px] text-zinc-500 px-1">no commits yet — the first one freezes the library as it stands now</div>'
      : (log.commits || []).map(cm => `
        <div class="px-3 py-2.5 rounded-xl bg-black/25 border border-white/[0.06] flex flex-col gap-1 ${cm.id === log.head ? 'ring-1 ring-emerald-400/30' : ''}">
          <div class="flex items-center gap-2 min-w-0">
            <span class="font-mono text-[9px] text-zinc-500 shrink-0">${escapeHtml(String(cm.at || '').replace('T', ' ').slice(0, 16))}</span>
            <span class="font-mono text-[10px] font-semibold text-zinc-100 min-w-0 truncate">${escapeHtml(cm.message || '')}</span>
            ${cm.id === log.head ? '<span class="font-mono text-[8px] px-1.5 py-0.5 rounded-full bg-emerald-400/15 text-emerald-300 border border-emerald-400/30 shrink-0">HEAD</span>' : ''}
            <div class="flex-1"></div>
            <span class="font-mono text-[8.5px] text-zinc-500 shrink-0 truncate" title="${escapeHtml(cm.chat || '')}">${escapeHtml(cm.author || 'operator')}</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="font-mono text-[9px] text-zinc-500">${cm.assets || 0} asset(s)
              · <span class="text-emerald-300/80">+${(cm.counts || {}).added || 0}</span>
              · <span class="text-amber-300/80">~${(cm.counts || {}).changed || 0}</span>
              · <span class="text-red-300/80">−${(cm.counts || {}).removed || 0}</span></span>
            <div class="flex-1"></div>
            <button class="vcs-diff px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" data-vcs-id="${escapeHtml(cm.id)}">WHAT CHANGED</button>
            <button class="vcs-restore px-2 py-0.5 rounded-full bg-amber-400/10 hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-bold text-amber-200 tactile-btn" data-vcs-id="${escapeHtml(cm.id)}" data-vcs-msg="${escapeHtml(cm.message || '')}">RESTORE THIS</button>
          </div>
        </div>`).join('');

    body.innerHTML = `
      <div class="flex flex-col gap-2 min-h-0">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[14px] ${st.clean ? 'text-emerald-300' : 'text-amber-300'}">${st.clean ? 'check_circle' : 'change_circle'}</span>
          <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">Working changes</div>
          <div class="flex-1"></div>
          <span class="font-mono text-[9px] text-zinc-500">vs <span class="text-zinc-300">${escapeHtml(st.headMessage || '(no commits yet)')}</span>${st.headAt ? ' · ' + escapeHtml(String(st.headAt).replace('T', ' ').slice(0, 16)) : ''}</span>
        </div>
        <div class="flex flex-col gap-1 max-h-56 overflow-y-auto pr-0.5">${changesHtml}</div>
      </div>
      <div class="flex flex-col gap-2">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[14px] text-emerald-300">save_as</span>
          <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">Commit a version</div>
        </div>
        <input id="vcs-message" spellcheck="false" value="${escapeHtml(st.clean ? 'checkpoint' : `${sum} change(s): ${(c.added || 0)} added, ${(c.changed || 0)} changed, ${(c.removed || 0)} removed`)}"
          class="w-full rounded-xl recessed-well px-3 py-2.5 font-mono text-[11px] text-white placeholder-zinc-600"
          placeholder="what milestone is this? e.g. village pass 1 — the whole set compiles"/>
        <div class="flex items-center gap-1.5 flex-wrap">
          <input id="vcs-author" spellcheck="false" value="${escapeHtml(sigModel)}"
            class="w-40 rounded-xl recessed-well px-3 py-2 font-mono text-[10px] text-white placeholder-zinc-600"
            placeholder="who made it (AI model or you)"/>
          <input id="vcs-chat" spellcheck="false" value="${escapeHtml(sigChat)}"
            class="flex-1 min-w-40 rounded-xl recessed-well px-3 py-2 font-mono text-[10px] text-white placeholder-zinc-600"
            placeholder="chat link (optional) - so the commit traces back to the conversation"/>
        </div>
        <div class="font-mono text-[9px] text-zinc-500 leading-snug">A commit freezes every asset's current head revision, its folder, its track and its source — the whole project, one id. Restores re-file and re-compile through the studio's own doors, so per-asset history stays honest.</div>
        <button id="vcs-commit" ${st.clean ? 'class="px-5 py-2 self-start rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-300 tactile-btn"' : 'class="px-5 py-2 self-start rounded-full bg-emerald-400/90 hover:bg-emerald-300 font-mono text-[10.5px] font-bold text-zinc-950 tactile-btn"'}>
          COMMIT ${sum} CHANGE(S)
        </button>
      </div>
      <div class="flex flex-col gap-2 min-h-0">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[14px] text-zinc-300">history</span>
          <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">The log</div>
        </div>
        <div class="flex flex-col gap-1 max-h-72 overflow-y-auto pr-0.5">${logHtml}</div>
      </div>
      <div id="vcs-detail"></div>`;

    body.querySelector('#vcs-commit').addEventListener('click', async () => {
      const message = (body.querySelector('#vcs-message').value || '').trim();
      if (!message) { toast('A MESSAGE, FIRST', 'One line on what this milestone is.', 'warn'); return; }
      const by = (body.querySelector('#vcs-author').value || '').trim();
      const chat = (body.querySelector('#vcs-chat').value || '').trim();
      try {
        const r = await withBusy('COMMITTING…', () => apiCall('/api/vcs/commit', {
          method: 'POST', body: JSON.stringify({ message, signature: { by: by || 'operator', chat } }),
        }));
        if (!r.ok) throw new Error(r.error || 'the commit did not go through');
        // remember the signature for the next one + for intake provenance
        syncSettings({ provModel: by, provChat: chat });
        toast('VERSION COMMITTED', `${r.assets} asset(s) frozen as ${r.id}.`, 'ok');
        paintVcs();
        if (typeof refreshVcsCard === 'function') refreshVcsCard();
      } catch (err) { toast('COMMIT FAILED', err.message, 'err'); }
    });
    body.querySelectorAll('.vcs-diff').forEach(b => b.addEventListener('click', () => vcsShowDiff(b.dataset.vcsId)));
    body.querySelectorAll('.vcs-restore').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.vcsId;
      askConfirm({
        title: 'RESTORE THIS VERSION?',
        body: `The library goes back to the state committed as "${b.dataset.vcsMsg}". Assets added since then are recreated from the commit, moved assets go back to their folder, and each asset's restored source is recompiled as a NEW revision - the per-asset history is never rewritten. The current state is NOT committed first; commit it first if you want it kept.`,
        yes: 'RESTORE IT', no: 'CANCEL',
      }).then(async yes => {
        if (!yes) return;
        try {
          const r = await withBusy('RESTORING…', () => apiCall('/api/vcs/restore', {
            method: 'POST', body: JSON.stringify({ id }) }));
          if (!r.ok) throw new Error(r.error || 'the restore did not go through');
          toast('VERSION RESTORED', `${(r.restored || {}).recreated || 0} recreated · ${(r.restored || {}).refiled || 0} refiled · ${(r.restored || {}).recompiled || 0} recompiled.`, 'ok');
          paintVcs();
          if (typeof refreshVcsCard === 'function') refreshVcsCard();
        } catch (err) { toast('RESTORE FAILED', err.message, 'err'); }
      });
    }));
    if (focus === 'commit') {
      const input = body.querySelector('#vcs-message');
      if (input) { input.focus(); input.select(); }
    }
  }

  async function vcsShowDiff(id) {
    const host = document.getElementById('vcs-detail');
    if (!host) return;
    host.innerHTML = '<div class="font-mono text-[10px] text-zinc-500">reading the diff…</div>';
    host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const r = await apiCall('/api/vcs/diff', {
        method: 'POST', body: JSON.stringify({ id }) }, true);
      if (!r.ok) throw new Error(r.error || 'no diff');
      const line = (mark, tone, name, bits) =>
        `<div class="flex items-center gap-2 px-3 py-1 rounded-xl bg-black/25 border border-white/[0.05]">
           <span class="font-mono text-[10px] font-bold ${tone} w-3 shrink-0">${mark}</span>
           <span class="font-mono text-[10px] text-zinc-200 font-semibold truncate">${escapeHtml(name)}</span>
           <span class="font-mono text-[9px] text-zinc-500 truncate flex-1">${escapeHtml(bits)}</span>
         </div>`;
      const bitsOf = a => [a.folder ? a.folder + '/' : '(unfiled)', a.track, a.head, a.status]
        .filter(x => x).join(' · ');
      /* (2026.12.6-3) THE LINE-LEVEL VIEW. Every changed asset row now
       * opens into a git-style line diff of its source: red minus rows,
       * green plus rows, monospace, capped at 60 lines per asset — the
       * commit reads like a code review of the whole project, because
       * that is what it is. */
      const diffBlock = (a, kind) => {
        const d = a.diff || {};
        if (!(d.plus || []).length && !(d.minus || []).length) return '';
        const shown = 60;
        const rows = [
          ...(d.minus || []).slice(0, shown).map(l =>
            `<div class="diff-row diff-minus"><span class="diff-mark">−</span><span>${escapeHtml(String(l).slice(0, 160))}</span></div>`),
          ...(d.plus || []).slice(0, shown).map(l =>
            `<div class="diff-row diff-plus"><span class="diff-mark">+</span><span>${escapeHtml(String(l).slice(0, 160))}</span></div>`),
        ].join('');
        const hidden = Math.max(0, (d.plusCount || 0) - shown) + Math.max(0, (d.minusCount || 0) - shown);
        const more = hidden > 0
          ? `<div class="font-mono text-[8.5px] text-zinc-600 px-3 py-1">… ${hidden} more changed line(s) not shown</div>` : '';
        return `<div class="ml-4 mt-1 mb-1 rounded-xl bg-black/50 border border-white/[0.06] overflow-hidden">
          <div class="px-2.5 py-1 font-mono text-[8.5px] text-zinc-500 border-b border-white/[0.05] flex items-center gap-2">
            <span class="text-emerald-300 font-semibold">+${d.plusCount || 0}</span>
            <span class="text-red-300 font-semibold">−${d.minusCount || 0}</span>
            <span>line(s) of ${escapeHtml(a.name)}'s source — ${kind === 'new' ? 'the whole document is new' : 'the revision that changed'}</span>
          </div>
          ${rows}${more}
        </div>`;
      };
      host.innerHTML = `
        <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2">
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[14px] text-zinc-300">difference</span>
            <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">What changed in ${escapeHtml(String(r.at || '').replace('T', ' ').slice(0, 16))} — “${escapeHtml(r.message || '')}”</div>
            <div class="flex-1"></div>
            <button id="vcs-detail-close" class="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-400 tactile-btn">CLOSE</button>
          </div>
          ${(r.added || []).map(a => line('+', 'text-emerald-300', a.name, bitsOf(a)) + diffBlock(a, 'new')).join('')}
          ${(r.changed || []).map(a => line('~', 'text-amber-300', a.name,
              [`${(a.was || {}).head || '?'} → ${(a.now || {}).head || '?'}`,
               ((a.was || {}).folder !== (a.now || {}).folder)
                 ? `${(a.was || {}).folder || '(root)'} → ${(a.now || {}).folder || '(root)'}` : '']
              .filter(Boolean).join(' · ')) + diffBlock(a, 'revised')).join('')}
          ${(r.removed || []).map(a => line('−', 'text-red-300', a.name, bitsOf(a))).join('')}
          ${!((r.added || []).length + (r.changed || []).length + (r.removed || []).length)
            ? '<div class="font-mono text-[10px] text-zinc-500">nothing changed in this commit - it was a checkpoint of an unchanged library.</div>' : ''}
        </div>`;
      host.querySelector('#vcs-detail-close').addEventListener('click', () => { host.innerHTML = ''; });
    } catch (err) {
      host.innerHTML = `<div class="font-mono text-[10px] text-red-300">${escapeHtml(err.message)}</div>`;
    }
  }

  /* ------------------------------------------------------------------ *
   * THE HEADER DOOR: the project VCS lives in the PROJECT UI - the top
   * bar, next to the build stamp that announces the version - not in the
   * automate panel. The button opens the versions; the pill beside it
   * says how many working changes are uncommitted, refreshed on boot and
   * after every mutation the studio counts.
   * ------------------------------------------------------------------ */
  (function wireVcsHeader() {
    const btn = document.getElementById('vcs-header-btn');
    if (btn) btn.addEventListener('click', () => openProjectVersions());
  })();

  async function refreshVcsHeaderPill() {
    const pill = document.getElementById('vcs-header-pill');
    if (!pill || !API.LIVE) return;
    try {
      const r = await apiCall('/api/vcs/status', { method: 'GET' }, true);
      const c = r.counts || {};
      const sum = (c.added || 0) + (c.changed || 0) + (c.removed || 0);
      if (r.clean) {
        pill.textContent = 'CLEAN';
        pill.classList.remove('dirty');
        pill.title = 'Everything matches ' + (r.headMessage || 'the last commit');
      } else {
        pill.textContent = `${sum} UNCOMMITTED`;
        pill.classList.add('dirty');
        pill.title = `${c.added || 0} new · ${c.changed || 0} changed · ${c.removed || 0} gone — click to commit or review`;
      }
    } catch {
      pill.textContent = '';
    }
  }
  if (typeof afterMutation === 'function') {
    const _origAfterMutationVcs = afterMutation;
    afterMutation = function (...args) {
      const r = _origAfterMutationVcs(...args);
      try { refreshVcsHeaderPill(); } catch {}
      return r;
    };
  } else {
    setTimeout(() => { try { refreshVcsHeaderPill(); } catch {} }, 2500);
  }
