/* =====================================================================
 * DesignBridge Studio - 59-style-locks-page.js
 * THE LOCKS PAGE - every lock and scoped config, on its own page.
 *
 * Locks used to be scattered: the style lock lived in SETUP (scoped, but
 * you could only see the one that applied), the animation lock lived in
 * the ANIMATE dialog, and the scoped defaults (slot bindings, blockshape,
 * target size) lived behind the scoped-defaults popover. Managing "what
 * is locked where" meant visiting three places and remembering a fourth.
 *
 * This page is all of them, one screen: every style lock by scope, every
 * animation lock by scope with its clip descriptions, every scoped
 * default - editable in place, and a resolver that shows exactly which
 * locks land on a named asset and from where.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * The page shell - one DOM, built once, refilled on open.
   * ------------------------------------------------------------------ */
  function locksPageDom() {
    let root = document.getElementById('locks-page');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'locks-page';
    // z-[340]: the most forward layer in the app. This page was born with
    // z-[265] — a class the precompiled Tailwind snapshot never contained —
    // so it rendered with NO z-index and sat behind the pods it was meant
    // to cover, its close button unreachable. The ladder now lives in
    // studio.css and this page owns its top rung.
    root.className = 'hidden fixed inset-0 z-[340] items-center justify-center bg-black/70 backdrop-blur-md p-4 md:p-8';
    root.innerHTML = `
      <div class="w-full max-w-5xl h-[90vh] flex flex-col rounded-[26px] bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-8 h-8 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[16px] text-zinc-100">lock</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-sm font-bold text-white uppercase tracking-wide">LOCKS &amp; STYLE CONFIG</div>
            <div class="font-mono text-[9.5px] text-zinc-400" id="locks-page-sub">every style lock, animation lock and scoped default — one page, per scope</div>
          </div>
          <button class="px-3 h-8 rounded-full bg-white/[0.09] hover:bg-white/[0.2] border border-white/20 flex items-center justify-center gap-1.5 font-mono text-[10.5px] font-bold text-zinc-100 hover:text-white tactile-btn shrink-0" id="locks-page-close" title="Close the locks page (Esc)">
            <span class="material-symbols-outlined text-[15px]">close</span><span>CLOSE</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 flex">
          <!-- the rail: one entry per scope that carries anything, plus
               the resolver at the top -->
          <div class="w-56 shrink-0 border-r border-white/[0.08] overflow-y-auto p-3 flex flex-col gap-1.5" id="locks-page-rail"></div>
          <!-- the editor -->
          <div class="flex-1 min-w-0 overflow-y-auto p-4 flex flex-col gap-4" id="locks-page-body"></div>
        </div>
        <div class="flex items-center justify-between gap-3 px-5 py-3 border-t border-white/[0.08] shrink-0">
          <div class="font-mono text-[9.5px] text-zinc-500 leading-snug">
            A more specific scope layers ON TOP of a broader one — folder beats project beats studio.</div>
          <button class="px-4 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold tactile-btn shrink-0" id="locks-page-done">DONE</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closeLocksPage(); });
    root.querySelector('#locks-page-close').addEventListener('click', closeLocksPage);
    root.querySelector('#locks-page-done').addEventListener('click', closeLocksPage);
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) closeLocksPage();
    });
    return root;
  }

  function closeLocksPage() {
    const root = document.getElementById('locks-page');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  function openLocksPage(pickScope) {
    const root = locksPageDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    _locksPick = pickScope || null;
    paintLocksPage();
  }

  let _locksPick = null;      // a scope to select on open
  let _locksSel = '';         // the selected scope ('' = global)
  let _locksData = { locks: [], scopes: [], folders: [] };

  function scopeLabel(scope) {
    if (!scope) return 'STUDIO — every project';
    if (scope.startsWith('dir:')) return 'FOLDER ' + scope.slice(4) + '/';
    if (scope.startsWith('prj:')) {
      const w = (state.workspaces || []).find(x => 'prj:' + x.id === scope);
      return 'PROJECT ' + (w ? w.name : scope.slice(4));
    }
    return scope;
  }

  /* Every scope that could carry a lock: global, projects, folders. */
  function allLockScopes() {
    const out = [''];
    (state.workspaces || []).forEach(w => out.push('prj:' + w.id));
    (state.folders || []).forEach(f => {
      const p = (typeof f === 'string' ? f : f.path) || '';
      if (p) out.push('dir:' + p);
    });
    _locksData.scopes.forEach(s => {
      if (s.scope && !out.includes(s.scope)) out.push(s.scope);
    });
    _locksData.locks.forEach(l => {
      if (l.scope && !out.includes(l.scope)) out.push(l.scope);
    });
    return out;
  }

  async function paintLocksPage() {
    const body = document.getElementById('locks-page-body');
    const rail = document.getElementById('locks-page-rail');
    body.innerHTML = '<div class="font-mono text-[10.5px] text-zinc-500 py-8 text-center">reading the locks…</div>';
    let locks = [], scopes = [], folders = [];
    try {
      const r = await apiCall('/api/locks', { method: 'POST', body: JSON.stringify({}) });
      locks = r.locks || [];
      scopes = r.scopes || [];
    } catch {}
    folders = (state.folders || []).map(f => (typeof f === 'string' ? f : f.path) || '');
    _locksData = { locks, scopes, folders };

    if (_locksPick !== null) { _locksSel = _locksPick; _locksPick = null; }

    /* ---- the rail: scope list + the resolver ---- */
    const scopeList = allLockScopes();
    const carries = scope => {
      const hasLock = locks.some(l => l.scope === scope);
      const hasCfg = scopes.some(s => s.scope === scope);
      return hasLock || hasCfg;
    };
    rail.innerHTML = `
      <div class="p-2 rounded-xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-1.5">
        <div class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">WHAT APPLIES WHERE?</div>
        <select id="locks-resolve-pick" class="bg-black/60 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[9.5px] text-zinc-200 w-full">
          <option value="">pick an asset to resolve…</option>
          ${Object.values(state.projects || {}).sort((a, b) => a.name.localeCompare(b.name))
            .map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}
        </select>
        <div id="locks-resolve-out" class="font-mono text-[9px] text-zinc-400 leading-snug"></div>
      </div>
      <div class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider pt-1">SCOPES</div>
      ${scopeList.map(sc => `
        <button class="w-full text-left px-2 py-1.5 rounded-xl flex items-center gap-1.5 tactile-btn ${sc === _locksSel ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-locks-scope="${escapeHtml(sc)}">
          <span class="material-symbols-outlined text-[13px] ${carries(sc) ? 'text-emerald-300' : 'text-zinc-600'}">${carries(sc) ? 'lock' : 'lock_open'}</span>
          <span class="font-mono text-[9.5px] ${sc === _locksSel ? 'text-white' : 'text-zinc-300'} truncate">${escapeHtml(scopeLabel(sc))}</span>
        </button>`).join('')}`;
    rail.querySelectorAll('[data-locks-scope]').forEach(b =>
      b.addEventListener('click', () => { _locksSel = b.dataset.locksScope; paintLocksPage(); }));
    const resolvePick = rail.querySelector('#locks-resolve-pick');
    resolvePick.addEventListener('change', () => resolveLocksFor(resolvePick.value));

    document.getElementById('locks-page-sub').textContent =
      `${locks.length} style lock(s) · ${scopes.length} scoped config(s) across ${scopeList.length} scope(s)`;

    paintLocksScope(_locksSel, body);
  }

  /* Resolve: which locks land on this asset, and from where. */
  async function resolveLocksFor(pid) {
    const out = document.getElementById('locks-resolve-out');
    if (!pid) { out.innerHTML = ''; return; }
    out.innerHTML = '<span class="text-zinc-500">resolving…</span>';
    try {
      const r = await apiCall('/api/locks', { method: 'POST', body: JSON.stringify({ projectId: pid }) });
      const applied = (r.resolved && r.resolved.applied) || [];
      let anim = null;
      try {
        const a = await apiCall('/api/anim-lock', { method: 'POST', body: JSON.stringify({ projectId: pid }) });
        anim = a.lock;
      } catch {}
      out.innerHTML = `
        <div class="flex flex-col gap-0.5">
          ${applied.length ? applied.map(a => `
            <div class="flex items-center gap-1">
              <span class="material-symbols-outlined text-[10px] text-amber-300">lock</span>
              <span class="text-amber-200 truncate">${escapeHtml(a.label)}</span>
            </div>`).join('') : '<div class="text-zinc-600">no style lock covers it</div>'}
          ${anim && anim.clips && anim.clips.length ? `
            <div class="flex items-center gap-1">
              <span class="material-symbols-outlined text-[10px] text-sky-300">animation</span>
              <span class="text-sky-200 truncate">${anim.clips.length} required clip(s)</span>
            </div>` : '<div class="text-zinc-600">no animation lock</div>'}
        </div>`;
    } catch (err) {
      out.innerHTML = `<span class="text-red-300">${escapeHtml(err.message)}</span>`;
    }
  }

  /* ------------------------------------------------------------------ *
   * One scope's editor: style lock, animation lock, scoped defaults.
   * ------------------------------------------------------------------ */
  function paintLocksScope(scope, body) {
    const styleLock = _locksData.locks.find(l => l.scope === scope);
    const animRow = _locksData.scopes.find(s => s.scope === scope && s.key === 'anim_lock');
    const anim = (animRow && animRow.value) || null;
    const others = _locksData.scopes.filter(s => s.scope === scope && s.key !== 'anim_lock');

    body.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[16px] text-amber-300">${styleLock ? 'lock' : 'lock_open'}</span>
        <div class="font-mono text-[12px] font-bold text-white uppercase">${escapeHtml(scopeLabel(scope))}</div>
        <div class="flex-1"></div>
        <span class="font-mono text-[9px] text-zinc-600 uppercase tracking-wider">${scope ? scope : 'the empty scope = the whole studio'}</span>
      </div>

      <!-- STYLE LOCK ------------------------------------------------ -->
      <div class="rounded-2xl border border-amber-400/20 bg-amber-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-amber-200 uppercase tracking-wide">Style lock</span>
          <span class="font-mono text-[9px] ${styleLock ? 'text-emerald-300' : 'text-zinc-600'}">${styleLock ? 'set ' + (styleLock.at || '').slice(0, 10) : 'nothing set'}</span>
          <div class="flex-1"></div>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="lp-style-save">SAVE</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-400 hover:text-red-300 tactile-btn" id="lp-style-clear" ${styleLock ? '' : 'disabled style="opacity:.4"'}>CLEAR</button>
        </div>
        <p class="font-mono text-[9px] text-amber-100/50 leading-snug">Standing art direction, restated on every prompt for every asset in this scope. More specific scopes layer ON TOP of this one.</p>
        <textarea id="lp-style-text" rows="5" spellcheck="false"
          class="w-full p-2.5 rounded-xl recessed-well font-mono text-[10.5px] leading-relaxed resize-y"
          placeholder="Palette: #2d323f base, #ef4444 accent only. All mobs 16 wide max, flat-topped shoulders.">${escapeHtml((styleLock && styleLock.body) || '')}</textarea>
      </div>

      <!-- ANIMATION LOCK --------------------------------------------- -->
      <div class="rounded-2xl border border-sky-400/20 bg-sky-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-sky-200 uppercase tracking-wide">Animation lock</span>
          <span class="font-mono text-[9px] ${anim ? 'text-emerald-300' : 'text-zinc-600'}">${anim ? (anim.clips || []).length + ' required clip(s)' : 'nothing required'}</span>
          <div class="flex-1"></div>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="lp-anim-save">SAVE</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-400 hover:text-red-300 tactile-btn" id="lp-anim-clear" ${anim ? '' : 'disabled style="opacity:.4"'}>CLEAR</button>
        </div>
        <p class="font-mono text-[9px] text-sky-100/50 leading-snug">Every model in this scope must arrive with these clips. Each clip's description is part of the lock - the AI reads it as the spec for that clip.</p>
        <div class="flex flex-col gap-1" id="lp-anim-rows"></div>
        <button class="self-start px-2.5 py-1 rounded-full bg-sky-400/10 hover:bg-sky-400/20 border border-sky-400/25 font-mono text-[9.5px] font-semibold text-sky-200 tactile-btn" id="lp-anim-add">+ ADD A REQUIRED CLIP</button>
        <textarea id="lp-anim-notes" rows="2" spellcheck="false"
          class="w-full p-2.5 rounded-xl recessed-well font-mono text-[10px] leading-relaxed resize-y"
          placeholder="notes for the animator AI — timing rules, personality, what to avoid">${escapeHtml((anim && anim.notes) || '')}</textarea>
      </div>

      <!-- OTHER SCOPED DEFAULTS --------------------------------------- -->
      <div class="rounded-2xl border border-white/[0.1] bg-white/[0.03] p-3.5 flex flex-col gap-2">
        <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">Scoped defaults</div>
        <p class="font-mono text-[9px] text-zinc-500 leading-snug">slot bindings, blockshape mode, target size — the defaults everything in this scope inherits.</p>
        <div class="flex flex-col gap-1.5" id="lp-cfg-rows">
          ${others.length ? others.map(s => `
            <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-black/25 min-w-0">
              <span class="font-mono text-[9.5px] text-zinc-300 w-28 shrink-0">${escapeHtml(s.key)}</span>
              <span class="font-mono text-[9.5px] text-zinc-400 truncate flex-1" title="${escapeHtml(JSON.stringify(s.value))}">${escapeHtml(JSON.stringify(s.value).slice(0, 120))}</span>
              <button class="w-5 h-5 shrink-0 rounded-md hover:bg-red-500/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn" data-lp-cfg-clear="${escapeHtml(s.key)}" title="Remove">
                <span class="material-symbols-outlined text-[11px]">close</span></button>
            </div>`).join('') : '<div class="font-mono text-[9.5px] text-zinc-600">none set for this scope</div>'}
        </div>
      </div>`;

    /* --- style lock wiring --- */
    body.querySelector('#lp-style-save').addEventListener('click', async () => {
      const txt = body.querySelector('#lp-style-text').value;
      try {
        await apiCall('/api/locks/set', { method: 'POST',
          body: JSON.stringify({ scope, body: txt }) });
        toast('STYLE LOCK SAVED', scopeLabel(scope), 'ok');
        paintLocksPage();
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
    body.querySelector('#lp-style-clear').addEventListener('click', async () => {
      try {
        await apiCall('/api/locks/set', { method: 'POST',
          body: JSON.stringify({ scope, body: '' }) });
        toast('STYLE LOCK CLEARED', scopeLabel(scope), 'ok');
        paintLocksPage();
      } catch (err) { toast('CLEAR FAILED', err.message, 'err'); }
    });

    /* --- animation lock wiring --- */
    const animRows = () => (anim && anim.clips) ? anim.clips.map(c => ({ ...c })) : [];
    let clips = animRows();
    const paintAnimRows = () => {
      const host = body.querySelector('#lp-anim-rows');
      host.innerHTML = clips.map((c, i) => `
        <div class="flex items-center gap-1.5">
          <input class="w-32 shrink-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-100" value="${escapeHtml(c.name || '')}" placeholder="clip name" data-lp-clip-name="${i}"/>
          <input class="flex-1 min-w-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-300" value="${escapeHtml(c.desc || '')}" placeholder="what it must read like — the AI obeys this line" data-lp-clip-desc="${i}"/>
          <button class="w-5 h-5 shrink-0 rounded-md bg-red-500/15 hover:bg-red-500/35 text-red-300 flex items-center justify-center tactile-btn" data-lp-clip-del="${i}" title="Remove">
            <span class="material-symbols-outlined text-[11px]">close</span>
          </button>
        </div>`).join('') || '<div class="font-mono text-[9.5px] text-zinc-600">No required clips — add one below.</div>';
      host.querySelectorAll('[data-lp-clip-name]').forEach(el =>
        el.addEventListener('input', () => { clips[+el.dataset.lpClipName].name = el.value; }));
      host.querySelectorAll('[data-lp-clip-desc]').forEach(el =>
        el.addEventListener('input', () => { clips[+el.dataset.lpClipDesc].desc = el.value; }));
      host.querySelectorAll('[data-lp-clip-del]').forEach(el =>
        el.addEventListener('click', () => { clips.splice(+el.dataset.lpClipDel, 1); paintAnimRows(); }));
    };
    paintAnimRows();
    body.querySelector('#lp-anim-add').addEventListener('click', () => {
      clips.push({ name: '', desc: '' });
      paintAnimRows();
    });
    body.querySelector('#lp-anim-save').addEventListener('click', async () => {
      const named = clips.filter(c => (c.name || '').trim());
      if (!named.length) { toast('NOTHING TO LOCK', 'Name at least one required clip.', 'warn'); return; }
      try {
        await apiCall('/api/anim-lock/set', { method: 'POST',
          body: JSON.stringify({ scope, clips: named,
                                 notes: body.querySelector('#lp-anim-notes').value }) });
        toast('ANIMATION LOCK SAVED', `${named.length} clip(s) required in ${scopeLabel(scope)}`, 'ok');
        paintLocksPage();
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
    body.querySelector('#lp-anim-clear').addEventListener('click', async () => {
      try {
        await apiCall('/api/anim-lock/clear', { method: 'POST',
          body: JSON.stringify({ scope }) });
        clips = [];
        toast('ANIMATION LOCK CLEARED', scopeLabel(scope), 'ok');
        paintLocksPage();
      } catch (err) { toast('CLEAR FAILED', err.message, 'err'); }
    });

    /* --- scoped defaults wiring --- */
    body.querySelectorAll('[data-lp-cfg-clear]').forEach(b =>
      b.addEventListener('click', async () => {
        try {
          await apiCall('/api/scopes/clear', { method: 'POST',
            body: JSON.stringify({ scope, key: b.dataset.lpCfgClear }) });
          toast('DEFAULT CLEARED', `${b.dataset.lpCfgClear} in ${scopeLabel(scope)}`, 'ok');
          paintLocksPage();
        } catch (err) { toast('CLEAR FAILED', err.message, 'err'); }
      }));
  }

  /* ------------------------------------------------------------------ *
   * Entry points: a button in the style-lock card, one in the lock
   * warning's expanded body, and one in the project menu.
   * ------------------------------------------------------------------ */
  (function wireLocksPageEntries() {
    const mk = (id, where) => {
      const host = document.getElementById(where);
      if (!host || document.getElementById(id)) return;
      const b = document.createElement('button');
      b.id = id;
      b.className = 'px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn shrink-0';
      b.title = 'Every style lock, animation lock and scoped default, on one page';
      b.innerHTML = '<span class="material-symbols-outlined text-[11px] align-middle">tune</span> ALL LOCKS';
      b.addEventListener('click', () => openLocksPage());
      host.appendChild(b);
    };
    // Inside the SETUP style-lock card header row (static HTML).
    mk('locks-page-entry-setup', 'lock-card');
    // The ANIMATE modal is built lazily; watch for its lock card and put
    // the same door there the moment it exists.
    const obs = new MutationObserver(() => mk('locks-page-entry-anim', 'an-lock-card'));
    obs.observe(document.body, { childList: true, subtree: true });
  })();
