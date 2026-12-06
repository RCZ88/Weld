/* =====================================================================
 * DesignBridge Studio - 79-settings-page.js
 * THE SETTINGS PAGE - every setting, one page, with a scope picker.
 *
 * (2026.12.4-10) The settings were scattered and half of them were
 * trapped behind a folder right-click:
 *
 *   - the colour palette / style lock lived in a folder right-click
 *     dialog and on the LOCKS page;
 *   - the animation defaults lived on the LOCKS page and in ANIMATE;
 *   - the scoped defaults (slot bindings, blockshape, target size,
 *     style budget) lived in a SETUP popover;
 *   - the export format mapping did not exist at all;
 *   - the SETTINGS button opened a small relay dialog - and on any
 *     window narrower than 2000px the button was not even visible.
 *
 * Now the SETTINGS button opens ONE page with a SCOPE RAIL on the
 * left - ENGINE & RELAY, GLOBAL, every project, every folder - and
 * the selected scope's editors on the right: the palette, the
 * animation defaults, the scoped defaults and the export format
 * mapping. A folder's right-click "style palette" lands on this same
 * page with the folder already picked, so the old door still works -
 * it just opens the same room.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* the rail's special entry: the engine & relay panel (not a scope) */
  const SET_ENGINE = '__engine__';

  let _setSel = SET_ENGINE;          // the selected rail entry
  let _setData = { locks: [], scopes: [] };

  /* ------------------------------------------------------------------ *
   * Vocabulary shared with the locks page this page replaces.
   * ------------------------------------------------------------------ */
  function setScopeLabel(scope) {
    if (!scope) return 'GLOBAL — the whole studio';
    if (scope.startsWith('dir:')) return 'FOLDER ' + scope.slice(4) + '/';
    if (scope.startsWith('prj:')) {
      const w = (state.workspaces || []).find(x => 'prj:' + x.id === scope);
      return 'PROJECT ' + (w ? w.name : scope.slice(4));
    }
    return scope;
  }

  /** The scope ladder that covers a scope, general -> specific. */
  function setScopeChain(scope) {
    const chain = [''];
    if (scope && scope.startsWith('prj:')) chain.push(scope);
    if (scope && scope.startsWith('dir:')) {
      const acc = [];
      scope.slice(4).split('/').filter(Boolean).forEach(seg => {
        acc.push(seg);
        chain.push('dir:' + acc.join('/'));
      });
    }
    return chain;
  }

  /** {scope: {key: value}} from the last fetch. */
  function _setRows() {
    const rows = {};
    (_setData.scopes || []).forEach(s => {
      (rows[s.scope] = rows[s.scope] || {})[s.key] = s.value;
    });
    return rows;
  }

  function _setRow(scope, key) {
    return (_setData.scopes || []).find(s => s.scope === scope && s.key === key);
  }

  /* ------------------------------------------------------------------ *
   * The export format mapping vocabulary - the same six tracks and the
   * same per-track allowlist the server's _clean_export_formats uses,
   * so a mapping saved here can never be refused there (or vice versa).
   * ------------------------------------------------------------------ */
  const SETTING_EXPORT_DEFAULTS = {
    model: 'json', prop: 'glb', texture: 'png',
    structure: 'json', flora: 'json', sfx: 'wav',
  };
  const SETTING_EXPORT_TRACKS = [
    { k: 'model', label: 'MODEL' },
    { k: 'prop', label: 'PROP' },
    { k: 'texture', label: 'TEXTURE' },
    { k: 'structure', label: 'STRUCTURE' },
    { k: 'flora', label: 'FLORA' },
    { k: 'sfx', label: 'SFX BANK' },
  ];
  const SETTING_EXPORT_FORMATS = {
    model: ['json', 'glb', 'obj', 'stl', 'png', 'jpg', 'dsl', 'zip', 'report'],
    prop: ['json', 'glb', 'obj', 'stl', 'png', 'jpg', 'dsl', 'zip', 'report'],
    texture: ['png', 'jpg', 'dsl', 'zip', 'report'],
    structure: ['json', 'glb', 'obj', 'stl', 'png', 'dsl', 'zip', 'report'],
    flora: ['json', 'glb', 'obj', 'stl', 'png', 'dsl', 'zip', 'report'],
    sfx: ['wav', 'zip', 'dsl', 'report'],
  };

  /** What a track falls back to WITHOUT this scope's own setting - the
   * honest "inherit" line: the broader scopes' mapping, then the studio
   * default. Mirrors the server's per-track merge exactly. */
  function setInheritedExport(scope, track) {
    let val = SETTING_EXPORT_DEFAULTS[track];
    const rows = _setRows();
    setScopeChain(scope).forEach(sc => {
      if (sc === scope) return;         // this scope's row is the one being edited
      const v = (rows[sc] || {})['export_formats'];
      if (v && v[track]) val = v[track];
    });
    return val;
  }

  /* ------------------------------------------------------------------ *
   * The data: the style locks (/api/locks) + the scoped setting rows
   * (/api/scopes - the key/value rows this page edits), one fetch pair,
   * refreshed after every save so the rail's "carries something" dots
   * stay honest. The locks response's `scopes` is only a list of scope
   * NAMES; the rows with keys and values are the scopes call's.
   * ------------------------------------------------------------------ */
  async function setFetchData() {
    try {
      const r = await apiCall('/api/locks', { method: 'POST', body: JSON.stringify({}) }, true);
      _setData.locks = r.locks || [];
      state.locks = r.locks || [];        // keeps the SETUP card honest too
    } catch {
      _setData.locks = [];
    }
    try {
      const s = await apiCall('/api/scopes', { method: 'POST', body: JSON.stringify({}) }, true);
      _setData.scopes = s.settings || [];
    } catch {
      _setData.scopes = [];
    }
  }

  function setCarries(scope) {
    return _setData.locks.some(l => l.scope === scope && (l.body || '').trim())
      || _setData.scopes.some(s => s.scope === scope);
  }

  /* ------------------------------------------------------------------ *
   * THE RAIL: the engine panel first, then the resolver, then the
   * scope ranges - global, every project, every folder.
   * ------------------------------------------------------------------ */
  async function paintSettingsRail() {
    const rail = document.getElementById('settings-rail');
    if (!rail) return;
    await setFetchData();

    const scopes = [''];
    (state.workspaces || []).forEach(w => scopes.push('prj:' + w.id));
    (state.folders || []).forEach(f => {
      const p = (typeof f === 'string' ? f : f.path) || '';
      if (p) scopes.push('dir:' + p);
    });
    _setData.scopes.forEach(s => { if (s.scope && !scopes.includes(s.scope)) scopes.push(s.scope); });
    _setData.locks.forEach(l => { if (l.scope && !scopes.includes(l.scope)) scopes.push(l.scope); });

    const dot = (sc) => setCarries(sc) ? 'text-emerald-300' : 'text-zinc-600';
    const icon = (sc) => setCarries(sc) ? 'lock' : 'lock_open';

    rail.innerHTML = `
      <button class="w-full text-left px-2 py-2 rounded-xl flex items-center gap-1.5 tactile-btn ${_setSel === SET_ENGINE ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-set-sel="${SET_ENGINE}">
        <span class="material-symbols-outlined text-[14px] text-emerald-300">bolt</span>
        <span class="font-mono text-[9.5px] ${_setSel === SET_ENGINE ? 'text-white' : 'text-zinc-300'}">ENGINE &amp; LLM RELAY</span>
      </button>
      <div class="p-2 rounded-xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-1.5">
        <div class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">WHAT APPLIES WHERE?</div>
        <select id="set-resolve-pick" class="bg-black/60 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[9.5px] text-zinc-200 w-full">
          <option value="">pick an asset to resolve…</option>
          ${Object.values(state.projects || {}).sort((a, b) => a.name.localeCompare(b.name))
            .map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}
        </select>
        <div id="set-resolve-out" class="font-mono text-[9px] text-zinc-400 leading-snug"></div>
      </div>
      <div class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider pt-1">THE SCOPES — what the settings apply to</div>
      ${scopes.map(sc => `
        <button class="w-full text-left px-2 py-1.5 rounded-xl flex items-center gap-1.5 tactile-btn ${sc === _setSel ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-set-sel="${escapeHtml(sc)}">
          <span class="material-symbols-outlined text-[13px] ${dot(sc)}">${icon(sc)}</span>
          <span class="font-mono text-[9.5px] ${sc === _setSel ? 'text-white' : 'text-zinc-300'} truncate">${escapeHtml(setScopeLabel(sc))}</span>
        </button>`).join('')}
      <div class="font-mono text-[8.5px] text-zinc-600 leading-snug pt-1">
        A more specific scope layers ON TOP of a broader one — folder
        beats project beats global. Editing a scope only sets ITS values;
        everything it does not set is inherited.</div>`;

    rail.querySelectorAll('[data-set-sel]').forEach(b =>
      b.addEventListener('click', () => selectSettingsScope(b.dataset.setSel)));
    rail.querySelector('#set-resolve-pick').addEventListener('change', e => setResolveFor(e.target.value));

    const sub = document.getElementById('settings-page-sub');
    if (sub) sub.textContent =
      `${(_setData.locks || []).length} lock(s) · ${(_setData.scopes || []).length} scoped setting(s)`
      + ` · ${scopes.length} scope(s) — palette, animation defaults, scoped defaults, export mapping, engine & relay`;
  }

  /* The resolver: which settings land on one named asset, and from where. */
  async function setResolveFor(pid) {
    const out = document.getElementById('set-resolve-out');
    if (!pid) { out.innerHTML = ''; return; }
    out.innerHTML = '<span class="text-zinc-500">resolving…</span>';
    try {
      const r = await apiCall('/api/locks', { method: 'POST', body: JSON.stringify({ projectId: pid }) });
      const applied = (r.resolved && r.resolved.applied) || [];
      let anim = null, exports_ = null;
      try {
        const s = await apiCall('/api/scopes', { method: 'POST', body: JSON.stringify({ projectId: pid }) }, true);
        anim = (s.resolved && s.resolved.anim_lock && s.resolved.anim_lock.value) || null;
        exports_ = s.exportFormats || null;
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
          ${exports_ ? `
            <div class="flex items-start gap-1">
              <span class="material-symbols-outlined text-[10px] text-emerald-300">download</span>
              <span class="text-emerald-200 leading-snug">exports: ${
                Object.entries(exports_).map(([k, v]) => `${escapeHtml(k)}→.${escapeHtml(v)}`).join(' · ')}</span>
            </div>` : ''}
        </div>`;
    } catch (err) {
      out.innerHTML = `<span class="text-red-300">${escapeHtml(err.message)}</span>`;
    }
  }

  /* ------------------------------------------------------------------ *
   * Panel switching + the public door.
   * ------------------------------------------------------------------ */
  function setSettingsPanel(which) {
    const eng = document.getElementById('settings-engine-panel');
    const sc = document.getElementById('settings-scope-panel');
    if (!eng || !sc) return;
    if (which === 'engine') {
      eng.classList.remove('hidden'); eng.classList.add('flex');
      sc.classList.add('hidden'); sc.classList.remove('flex');
    } else {
      sc.classList.remove('hidden'); sc.classList.add('flex');
      eng.classList.add('hidden'); eng.classList.remove('flex');
    }
  }

  function selectSettingsScope(scope) {
    _setSel = (scope === undefined || scope === null) ? SET_ENGINE : scope;
    setSettingsPanel(_setSel === SET_ENGINE ? 'engine' : 'scope');
    paintSettingsRail();
    if (_setSel !== SET_ENGINE) paintSettingsScope(_setSel);
  }

  /** The one door: open the settings page, optionally landing on a scope.
   * The folder right-click, the command palette and the SETTINGS button
   * all end up here - one room, however you walked in. */
  function openSettingsPage(scope) {
    if (typeof openSettings === 'function') openSettings();
    if (scope !== undefined && scope !== null) {
      selectSettingsScope(scope);
    } else if (_setSel !== SET_ENGINE) {
      setSettingsPanel('scope');
      paintSettingsScope(_setSel);
    } else {
      setSettingsPanel('engine');
    }
    paintSettingsRail();
  }

  /* ------------------------------------------------------------------ *
   * ONE SCOPE'S EDITORS: palette, animation defaults, scoped defaults,
   * export format mapping. Same API endpoints the scattered editors
   * used - this page only gathers them, it invents nothing.
   * ------------------------------------------------------------------ */
  async function paintSettingsScope(scope) {
    const host = document.getElementById('settings-scope-panel');
    if (!host) return;
    const styleLock = _setData.locks.find(l => l.scope === scope);
    const animRow = _setRow(scope, 'anim_lock');
    const anim = (animRow && animRow.value) || null;
    const bindRow = _setRow(scope, 'slot_bindings');
    const binds = bindRow ? Object.entries(bindRow.value || {}) : [];
    const blockRow = _setRow(scope, 'blockshape');
    const sizeRow = _setRow(scope, 'target_size');
    const styleRow = _setRow(scope, 'style');
    const styleVal = (styleRow && styleRow.value) || null;
    const expRow = _setRow(scope, 'export_formats');
    const expVal = (expRow && expRow.value) || {};

    const bindChips = binds.map(([hx, tex]) => {
      const sw = /^#[0-9A-F]{6}$/i.test(hx)
        ? `<span class="inline-block w-2.5 h-2.5 rounded-sm border border-white/25" style="background:${escapeHtml(hx)}"></span>` : '';
      return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-white/[0.06] border border-white/[0.09] font-mono text-[9.5px] text-zinc-200">${sw}${escapeHtml(hx)}<span class="text-zinc-500">→</span>${escapeHtml(tex)}</span>`;
    }).join(' ');

    const exportRows = SETTING_EXPORT_TRACKS.map(t => {
      const inherited = setInheritedExport(scope, t.k);
      const current = (expVal[t.k] || '').trim();
      const opts = ['<option value="">'
        + (current ? `stop setting it — inherit ${inherited}` : `inherit — ${inherited}`)
        + '</option>']
        .concat((SETTING_EXPORT_FORMATS[t.k] || []).map(f =>
          `<option value="${f}"${f === current ? ' selected' : ''}>${f}</option>`));
      return `
      <label class="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-black/25 border border-white/[0.06]">
        <span class="font-mono text-[9.5px] font-bold ${current ? 'text-emerald-300' : 'text-zinc-400'} w-24 shrink-0">${t.label}</span>
        <span class="text-zinc-600">→</span>
        <select class="flex-1 min-w-0 bg-black/50 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[10px] text-zinc-200" data-set-exp="${t.k}">${opts.join('')}</select>
        <span class="font-mono text-[8.5px] text-zinc-600 w-20 shrink-0 text-right">${current ? '.' + current : '→ .' + inherited + ' (inherited)'}</span>
      </label>`;
    }).join('');

    host.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[16px] text-amber-300">${styleLock ? 'lock' : 'lock_open'}</span>
        <div class="font-mono text-xs font-bold text-white uppercase">${escapeHtml(setScopeLabel(scope))}</div>
        <div class="flex-1"></div>
        <span class="font-mono text-[9px] text-zinc-600 uppercase tracking-wider">${scope ? scope + ' — and everything under it' : 'the empty scope = the whole studio'}</span>
      </div>

      <!-- COLOUR PALETTE / STYLE LOCK -------------------------------- -->
      <div class="rounded-2xl border border-amber-400/20 bg-amber-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-amber-200 uppercase tracking-wide">Colour palette &amp; art direction</span>
          <span class="font-mono text-[9px] ${styleLock ? 'text-emerald-300' : 'text-zinc-600'}">${styleLock ? 'set ' + (styleLock.at || '').slice(0, 10) : 'nothing set'}</span>
          <div class="flex-1"></div>
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="styleLock" title="The AI round for this section: copy the prompt, paste the db.settings.v1 answer">AI</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="sp-style-save">SAVE</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-400 hover:text-red-300 tactile-btn" id="sp-style-clear" ${styleLock ? '' : 'disabled style="opacity:.4"'}>CLEAR</button>
        </div>
        <p class="font-mono text-[9px] text-amber-100/50 leading-snug">Standing palette and art direction, restated on every prompt for every asset in this scope. A more specific scope layers on top of this one.</p>
        <textarea id="sp-style-text" rows="4" spellcheck="false"
          class="w-full p-2.5 rounded-xl recessed-well font-mono text-[10.5px] leading-relaxed resize-y"
          placeholder="Palette: #2d323f base, #ef4444 accent only. All mobs 16 wide max, flat-topped shoulders.">${escapeHtml((styleLock && styleLock.body) || '')}</textarea>
      </div>

      <!-- ANIMATION DEFAULTS ------------------------------------------- -->
      <div class="rounded-2xl border border-sky-400/20 bg-sky-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-sky-200 uppercase tracking-wide">Animation defaults</span>
          <span class="font-mono text-[9px] ${anim ? 'text-emerald-300' : 'text-zinc-600'}">${anim ? (anim.clips || []).length + ' required clip(s)' : 'nothing required'}</span>
          <div class="flex-1"></div>
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="animLock" title="The AI round for this section: copy the prompt, paste the db.settings.v1 answer">AI</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="sp-anim-save">SAVE</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-400 hover:text-red-300 tactile-btn" id="sp-anim-clear" ${anim ? '' : 'disabled style="opacity:.4"'}>CLEAR</button>
        </div>
        <p class="font-mono text-[9px] text-sky-100/50 leading-snug">Every model in this scope must arrive with these clips. Each clip's description is part of the lock - the AI reads it as the spec for that clip.</p>
        <div class="flex flex-col gap-1" id="sp-anim-rows"></div>
        <button class="self-start px-2.5 py-1 rounded-full bg-sky-400/10 hover:bg-sky-400/20 border border-sky-400/25 font-mono text-[9.5px] font-semibold text-sky-200 tactile-btn" id="sp-anim-add">+ ADD A REQUIRED CLIP</button>
        <textarea id="sp-anim-notes" rows="2" spellcheck="false"
          class="w-full p-2.5 rounded-xl recessed-well font-mono text-[10px] leading-relaxed resize-y"
          placeholder="notes for the animator AI — timing rules, personality, what to avoid">${escapeHtml((anim && anim.notes) || '')}</textarea>
      </div>

      <!-- SCOPED DEFAULTS ---------------------------------------------- -->
      <div class="rounded-2xl border border-white/[0.1] bg-white/[0.03] p-3.5 flex flex-col gap-2.5">
        <div class="flex items-center gap-2">
          <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">Scoped defaults</div>
          <div class="flex-1"></div>
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="slotBindings,blockshape,targetSize,style" title="The AI round for this card: copy the prompt, paste the db.settings.v1 answer">AI</button>
        </div>
        <div>
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider">texture bindings</span>
            <button type="button" class="font-mono text-[9px] text-zinc-500 hover:text-white underline tactile-btn" id="sp-bind-edit">MAP…</button>
            ${bindRow ? '<button type="button" class="font-mono text-[9px] text-zinc-600 hover:text-red-300 underline tactile-btn" id="sp-bind-clear">CLEAR</button>' : ''}
          </div>
          <div class="flex flex-wrap gap-1 mt-1">${bindChips || '<span class="font-mono text-[9.5px] text-zinc-600">none set — assets bind their own</span>'}</div>
        </div>
        <div class="flex items-center gap-3 flex-wrap">
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider">block shape</span>
            ${[true, false].map(v => `<button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
              blockRow && !!blockRow.value.on === v ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
            }" data-sp-bs="${v}">${v ? 'ON' : 'OFF'}</button>`).join('')}
            ${blockRow ? '<button type="button" class="font-mono text-[9px] text-zinc-600 hover:text-red-300 underline tactile-btn" id="sp-bs-clear">INHERIT</button>' : '<span class="font-mono text-[9px] text-zinc-600">not set</span>'}
          </div>
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider">target size</span>
            <input id="sp-size-input" class="w-16 rounded-lg bg-black/50 border border-white/[0.1] px-2 py-1 font-mono text-[10px] text-zinc-200 focus:ring-0" placeholder="e.g. 24"
              value="${escapeHtml(sizeRow ? String(sizeRow.value) : '')}" spellcheck="false"/>
            <button type="button" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="sp-size-save">SET</button>
          </div>
        </div>
        <div>
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider">style budget</span>
            <span class="font-mono text-[8.5px] text-zinc-600">the shape budget every NEW asset in this scope follows</span>
            ${styleRow ? '<button type="button" class="font-mono text-[9px] text-zinc-600 hover:text-red-300 underline tactile-btn" id="sp-style-budget-clear">INHERIT</button>' : ''}
          </div>
          <div class="flex flex-wrap items-center gap-1.5 mt-1">
            <span class="font-mono text-[9px] text-zinc-500">cx</span>
            ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="px-1.5 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn ${
              (styleVal ? +styleVal.complexity : 3) === n ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
            }" data-sp-cx="${n}">${n}</button>`).join('')}
            <select id="sp-style-detail" class="rounded-full bg-black/50 border border-white/[0.12] font-mono text-[9px] text-zinc-200 focus:outline-none">
              ${['low', 'medium', 'high'].map(d => `<option value="${d}"${(styleVal ? styleVal.detail : 'medium') === d ? ' selected' : ''}>${d}</option>`).join('')}
            </select>
            <select id="sp-style-symm" class="rounded-full bg-black/50 border border-white/[0.12] font-mono text-[9px] text-zinc-200 focus:outline-none">
              ${['none', 'x', 'y', 'xy'].map(d => `<option value="${d}"${(styleVal ? styleVal.symmetry : 'none') === d ? ' selected' : ''}>sym ${d}</option>`).join('')}
            </select>
            <select id="sp-style-prop" class="rounded-full bg-black/50 border border-white/[0.12] font-mono text-[9px] text-zinc-200 focus:outline-none">
              ${['stubby', 'even', 'mixed', 'lanky'].map(d => `<option value="${d}"${(styleVal ? styleVal.proportions : 'mixed') === d ? ' selected' : ''}>${d}</option>`).join('')}
            </select>
            <button type="button" class="px-2.5 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9px] font-semibold text-zinc-100 tactile-btn" id="sp-style-budget-save">SET</button>
          </div>
        </div>
      </div>

      <!-- EXPORT FORMAT MAPPING ---------------------------------------- -->
      <div class="rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-emerald-200 uppercase tracking-wide">Export format mapping</span>
          <span class="font-mono text-[9px] ${expRow ? 'text-emerald-300' : 'text-zinc-600'}">${expRow ? Object.keys(expVal).length + ' track(s) set' : 'nothing set — the studio defaults'}</span>
          <div class="flex-1"></div>
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="exportFormats" title="The AI round for this section: copy the prompt, paste the db.settings.v1 answer">AI</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="sp-exp-save">SAVE MAPPING</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-400 hover:text-red-300 tactile-btn" id="sp-exp-clear" ${expRow ? '' : 'disabled style="opacity:.4"'}>CLEAR</button>
        </div>
        <p class="font-mono text-[9px] text-emerald-100/50 leading-snug">
          Which file each TYPE of asset becomes when it is exported — e.g. the model leaves as .json
          and the texture as .jpg. Applies to the "Per export settings" format: single-asset exports,
          the bulk export and whole-folder exports all resolve it through this scope's ladder.</p>
        <div class="flex flex-col gap-1">${exportRows}</div>
        <div class="font-mono text-[9px] text-zinc-500" id="sp-exp-resolved">resolving what the open asset exports…</div>
      </div>

      ${scope === '' ? `
      <!-- STORAGE & PATHS (2026.12.5-2) — "configure where the models are
           saved and where the data is saved and where's the default path
           for the system to export to." The map of where everything
           lives, plus the ONE folder the operator can re-point: the
           export mirror, which every finished export is also written to. -->
      <div class="rounded-2xl border border-violet-400/20 bg-violet-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-violet-200 uppercase tracking-wide">Storage &amp; paths</span>
          <span class="font-mono text-[9px] text-zinc-600" id="sp-paths-state">reading…</span>
          <div class="flex-1"></div>
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="exportMirror" title="The AI round for the mirror: copy the prompt, paste the db.settings.v1 answer">AI</button>
        </div>
        <div class="flex flex-col gap-0.5 font-mono text-[9.5px]" id="sp-paths-map">
          <div class="text-zinc-500">where everything lives…</div>
        </div>
        <div class="rounded-xl bg-black/25 border border-white/[0.06] p-2.5 flex flex-col gap-1.5">
          <div class="flex items-center gap-2">
            <span class="font-mono text-[9.5px] font-bold text-violet-200">EXPORT MIRROR</span>
            <label class="flex items-center gap-1 font-mono text-[9px] text-zinc-400 cursor-pointer">
              <input type="checkbox" id="sp-mirror-on" class="accent-violet-400"/>
              also write every export here
            </label>
            <div class="flex-1"></div>
            <span class="font-mono text-[8.5px] text-zinc-500" id="sp-mirror-state"></span>
            <button type="button" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="sp-mirror-save">SAVE &amp; TEST</button>
          </div>
          <input id="sp-mirror-dir" spellcheck="false"
            class="w-full rounded-lg bg-black/50 border border-white/[0.1] px-2 py-1.5 font-mono text-[10px] text-zinc-200 focus:ring-0"
            placeholder="an absolute folder, e.g. /home/you/game/assets — relative paths land inside the workspace"/>
          <div class="font-mono text-[8.5px] text-zinc-500 leading-snug">Every download - single assets, selections, whole folders, repo zips - is ALSO written to this folder, with the same name. The engine folder never changes: it imports straight from here.</div>
        </div>
      </div>` : ''}

      ${scope === '' ? `
      <!-- WORLD BUILDER (2026.12.5-1) — the world selection's own phase
           setting, gathered with the rest instead of living only inside
           the WORLD panel: how much of the library rides a world prompt. -->
      <div class="rounded-2xl border border-sky-400/20 bg-sky-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-sky-200 uppercase tracking-wide">World builder — asset list phase</span>
          <div class="flex-1"></div>
          <button type="button" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="sp-worldmode-save">SAVE</button>
        </div>
        <p class="font-mono text-[9px] text-sky-100/50 leading-snug">How much of the library the world-building prompt carries when the AI is asked to pick models: STAGED — the folder catalog plus one page of real names, and the AI asks for the folders it needs (small prompt at any library size); FULL — every placeable name, up to 2000, in one paste. A world round that places assets also has a size step to measure them first, so placements are flush instead of guessed.</p>
        <div class="flex items-center gap-1.5">
          ${['staged', 'full'].map(m => `<button type="button" class="px-3 py-1 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
            (state.settings.worldAssetMode === 'full') === (m === 'full') ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
          }" data-sp-wmode="${m}">${m === 'staged' ? 'STAGED — catalog + one page' : 'FULL — every name'}</button>`).join('')}
        </div>
      </div>` : ''}`;

    /* --- palette / style lock wiring --- */
    host.querySelector('#sp-style-save').addEventListener('click', async () => {
      try {
        await apiCall('/api/locks/set', { method: 'POST',
          body: JSON.stringify({ scope, body: host.querySelector('#sp-style-text').value }) });
        toast('STYLE LOCK SAVED', setScopeLabel(scope), 'ok');
        await paintSettingsRail(); await paintSettingsScope(scope);
        if (typeof refreshPromptPreview === 'function') refreshPromptPreview();
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
    host.querySelector('#sp-style-clear').addEventListener('click', async () => {
      try {
        await apiCall('/api/locks/set', { method: 'POST',
          body: JSON.stringify({ scope, body: '' }) });
        toast('STYLE LOCK CLEARED', setScopeLabel(scope), 'ok');
        await paintSettingsRail(); await paintSettingsScope(scope);
        if (typeof refreshPromptPreview === 'function') refreshPromptPreview();
      } catch (err) { toast('CLEAR FAILED', err.message, 'err'); }
    });

    /* --- animation defaults wiring --- */
    let clips = (anim && anim.clips) ? anim.clips.map(c => ({ ...c })) : [];
    const paintAnimRows = () => {
      const rowsHost = host.querySelector('#sp-anim-rows');
      rowsHost.innerHTML = clips.map((c, i) => `
        <div class="flex items-center gap-1.5">
          <input class="w-32 shrink-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-100" value="${escapeHtml(c.name || '')}" placeholder="clip name" data-sp-clip-name="${i}"/>
          <input class="flex-1 min-w-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-300" value="${escapeHtml(c.desc || '')}" placeholder="what it must read like — the AI obeys this line" data-sp-clip-desc="${i}"/>
          <button class="w-5 h-5 shrink-0 rounded-md bg-red-500/15 hover:bg-red-500/35 text-red-300 flex items-center justify-center tactile-btn" data-sp-clip-del="${i}" title="Remove">
            <span class="material-symbols-outlined text-[11px]">close</span>
          </button>
        </div>`).join('') || '<div class="font-mono text-[9.5px] text-zinc-600">No required clips — add one below.</div>';
      rowsHost.querySelectorAll('[data-sp-clip-name]').forEach(el =>
        el.addEventListener('input', () => { clips[+el.dataset.spClipName].name = el.value; }));
      rowsHost.querySelectorAll('[data-sp-clip-desc]').forEach(el =>
        el.addEventListener('input', () => { clips[+el.dataset.spClipDesc].desc = el.value; }));
      rowsHost.querySelectorAll('[data-sp-clip-del]').forEach(el =>
        el.addEventListener('click', () => { clips.splice(+el.dataset.spClipDel, 1); paintAnimRows(); }));
    };
    paintAnimRows();
    host.querySelector('#sp-anim-add').addEventListener('click', () => {
      clips.push({ name: '', desc: '' });
      paintAnimRows();
    });
    host.querySelector('#sp-anim-save').addEventListener('click', async () => {
      const named = clips.filter(c => (c.name || '').trim());
      if (!named.length) { toast('NOTHING TO LOCK', 'Name at least one required clip.', 'warn'); return; }
      try {
        await apiCall('/api/anim-lock/set', { method: 'POST',
          body: JSON.stringify({ scope, clips: named,
                                 notes: host.querySelector('#sp-anim-notes').value }) });
        toast('ANIMATION DEFAULTS SAVED', `${named.length} clip(s) required in ${setScopeLabel(scope)}`, 'ok');
        await paintSettingsRail(); await paintSettingsScope(scope);
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
    host.querySelector('#sp-anim-clear').addEventListener('click', async () => {
      try {
        await apiCall('/api/anim-lock/clear', { method: 'POST',
          body: JSON.stringify({ scope }) });
        clips = [];
        toast('ANIMATION DEFAULTS CLEARED', setScopeLabel(scope), 'ok');
        await paintSettingsRail(); await paintSettingsScope(scope);
      } catch (err) { toast('CLEAR FAILED', err.message, 'err'); }
    });

    /* --- scoped defaults wiring --- */
    const mapBtn = host.querySelector('#sp-bind-edit');
    if (mapBtn) mapBtn.addEventListener('click', async () => {
      const text = await askText({
        title: 'SCOPE BINDINGS', label: 'colour → texture, one per line',
        help: `Defaults for ${setScopeLabel(scope)}. Format: #RRGGBB texture_name — a colour no asset under this scope carries is refused.`,
        value: binds.map(([h, t]) => `${h} ${t}`).join('\n'), multiline: true, confirmLabel: 'SAVE',
      });
      if (text === null) return;
      const value = {};
      String(text).split('\n').forEach(line => {
        const m = line.trim().match(/^(#[0-9A-Fa-f]{6})\s+(\S+)$/);
        if (m) value[m[1].toUpperCase()] = m[2];
      });
      try {
        await apiCall('/api/scopes/set', { method: 'POST',
          body: JSON.stringify({ scope, key: 'slot_bindings', value }) });
        if (typeof loadScopedDefaults === 'function') await loadScopedDefaults();
        if (typeof loadAssetMeta === 'function') await loadAssetMeta();
        if (typeof renderSlots === 'function') renderSlots();
        if (typeof rebuildStage === 'function') rebuildStage();
        await paintSettingsRail(); await paintSettingsScope(scope);
        toast('DEFAULTS SAVED', `${Object.keys(value).length} binding(s) for ${setScopeLabel(scope)}`, 'ok');
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
    const clearBind = host.querySelector('#sp-bind-clear');
    if (clearBind) clearBind.addEventListener('click', async () => {
      await apiCall('/api/scopes/clear', { method: 'POST',
        body: JSON.stringify({ scope, key: 'slot_bindings' }) });
      if (typeof loadScopedDefaults === 'function') await loadScopedDefaults();
      if (typeof loadAssetMeta === 'function') await loadAssetMeta();
      if (typeof renderSlots === 'function') renderSlots();
      if (typeof rebuildStage === 'function') rebuildStage();
      await paintSettingsRail(); await paintSettingsScope(scope);
      toast('DEFAULTS CLEARED', `bindings for ${setScopeLabel(scope)} removed`, 'ok');
    });
    host.querySelectorAll('[data-sp-bs]').forEach(b =>
      b.addEventListener('click', async () => {
        await apiCall('/api/scopes/set', { method: 'POST',
          body: JSON.stringify({ scope, key: 'blockshape',
            value: { on: b.dataset.spBs === 'true' } }) });
        await paintSettingsRail(); await paintSettingsScope(scope);
        toast('DEFAULT SAVED', `block shape ${b.dataset.spBs === 'true' ? 'ON' : 'OFF'} for ${setScopeLabel(scope)}`, 'ok');
      }));
    const bsClear = host.querySelector('#sp-bs-clear');
    if (bsClear) bsClear.addEventListener('click', async () => {
      await apiCall('/api/scopes/clear', { method: 'POST',
        body: JSON.stringify({ scope, key: 'blockshape' }) });
      await paintSettingsRail(); await paintSettingsScope(scope);
      toast('DEFAULT CLEARED', `block shape for ${setScopeLabel(scope)} inherits again`, 'ok');
    });
    const saveSize = host.querySelector('#sp-size-save');
    if (saveSize) saveSize.addEventListener('click', async () => {
      const v = (host.querySelector('#sp-size-input').value || '').trim();
      try {
        await apiCall('/api/scopes/set', { method: 'POST',
          body: JSON.stringify({ scope, key: 'target_size', value: v }) });
        await paintSettingsRail(); await paintSettingsScope(scope);
        toast('DEFAULT SAVED', `target size ${v || '(cleared)'} for ${setScopeLabel(scope)}`, 'ok');
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
    host.querySelectorAll('[data-sp-cx]').forEach(b =>
      b.addEventListener('click', () => {
        const st = spBudgetDraft(host, styleVal, b.dataset.spCx);
        host.querySelectorAll('[data-sp-cx]').forEach(x =>
          x.classList.toggle('bg-white', x.dataset.spCx === String(st.complexity)));
      }));
    const saveBudget = host.querySelector('#sp-style-budget-save');
    if (saveBudget) saveBudget.addEventListener('click', async () => {
      const st = spBudgetDraft(host, styleVal, null);
      try {
        await apiCall('/api/scopes/set', { method: 'POST',
          body: JSON.stringify({ scope, key: 'style', value: st }) });
        await paintSettingsRail(); await paintSettingsScope(scope);
        toast('BUDGET SAVED', `cx ${st.complexity}/5 · ${st.detail} · sym ${st.symmetry} · ${st.proportions} for ${setScopeLabel(scope)}`, 'ok');
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
    const clearBudget = host.querySelector('#sp-style-budget-clear');
    if (clearBudget) clearBudget.addEventListener('click', async () => {
      await apiCall('/api/scopes/clear', { method: 'POST',
        body: JSON.stringify({ scope, key: 'style' }) });
      await paintSettingsRail(); await paintSettingsScope(scope);
      toast('BUDGET CLEARED', `style budget for ${setScopeLabel(scope)} inherits again`, 'ok');
    });

    /* --- export format mapping wiring --- */
    host.querySelector('#sp-exp-save').addEventListener('click', async () => {
      const value = {};
      host.querySelectorAll('[data-set-exp]').forEach(sel => {
        if (sel.value) value[sel.dataset.setExp] = sel.value;
      });
      try {
        await apiCall('/api/scopes/set', { method: 'POST',
          body: JSON.stringify({ scope, key: 'export_formats', value }) });
        await paintSettingsRail(); await paintSettingsScope(scope);
        toast('EXPORT MAPPING SAVED',
          `${Object.keys(value).length} track(s) for ${setScopeLabel(scope)}`, 'ok');
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
    const expClear = host.querySelector('#sp-exp-clear');
    if (expClear) expClear.addEventListener('click', async () => {
      await apiCall('/api/scopes/clear', { method: 'POST',
        body: JSON.stringify({ scope, key: 'export_formats' }) });
      await paintSettingsRail(); await paintSettingsScope(scope);
      toast('EXPORT MAPPING CLEARED', `${setScopeLabel(scope)} inherits the broader scopes again`, 'ok');
    });

    /* --- world builder asset-list phase wiring (2026.12.5-1) --- */
    /* --- STORAGE & PATHS wiring (2026.12.5-2) --- */
    if (scope === '') (async () => {
      let paths = null;
      try { paths = await apiCall('/api/paths', { method: 'GET' }, true); }
      catch { /* the map just stays honest about the failure */ }
      const mapEl = host.querySelector('#sp-paths-map');
      const stateEl = host.querySelector('#sp-paths-state');
      if (!paths || !paths.ok) {
        if (stateEl) stateEl.textContent = 'unavailable';
        if (mapEl) mapEl.innerHTML = '<div class="text-red-300/80">could not read the storage map - is the server running?</div>';
        return;
      }
      if (stateEl) stateEl.textContent = `${paths.backupCount} backup(s) on file`;
      if (mapEl) {
        const row = (k, v, hint) => `
          <div class="flex items-baseline gap-2 px-2 py-1 rounded-lg bg-black/20 border border-white/[0.05]">
            <span class="text-zinc-400 w-28 shrink-0">${k}</span>
            <span class="text-zinc-300 break-all flex-1">${escapeHtml(v)}</span>
            ${hint ? `<span class="text-zinc-600 shrink-0">${hint}</span>` : ''}
          </div>`;
        mapEl.innerHTML =
          row('workspace', paths.workspace, 'everything lives under here')
          + row('database', paths.db, 'studio.db (SQLite, WAL)')
          + row('model files', paths.projects, 'one folder per asset, revisions included')
          + row('backups', paths.backups, `${paths.backupCount} zip(s)`)
          + row('trash', paths.trash, 'deleted assets rest here')
          + row('undo journal', paths.undoJournal, 'Ctrl+Z history')
          + row('import history', paths.importHistory, 'the pasted-rounds ledger');
      }
      const dirIn = host.querySelector('#sp-mirror-dir');
      const onBox = host.querySelector('#sp-mirror-on');
      const stEl = host.querySelector('#sp-mirror-state');
      const m = paths.exportMirror || {};
      if (dirIn && m.dir) dirIn.value = m.dir;
      if (onBox) onBox.checked = !!m.enabled;
      const paintMirrorState = () => {
        if (!stEl) return;
        const p = paths.exportMirror || {};
        stEl.textContent = !p.dir ? 'not set'
          : p.writable ? 'writable ✓'
          : 'NOT writable';
        stEl.className = 'font-mono text-[8.5px] ' + (!p.dir ? 'text-zinc-500'
          : p.writable ? 'text-emerald-300' : 'text-red-300');
      };
      paintMirrorState();
      const save = host.querySelector('#sp-mirror-save');
      if (save) save.addEventListener('click', async () => {
        const dir = (dirIn ? dirIn.value : '').trim();
        const enabled = onBox ? !!onBox.checked : true;
        if (enabled && !dir) { toast('NO FOLDER', 'Type the mirror folder first, or switch the toggle off.', 'warn'); return; }
        try {
          const r = await apiCall('/api/paths/export-mirror', { method: 'POST',
            body: JSON.stringify({ dir, enabled }) });
          if (!r.ok) { toast('MIRROR REJECTED', r.error || 'that folder is not writable', 'err'); return; }
          paths = r.paths || paths;
          paintMirrorState();
          const m2 = (paths.exportMirror || {});
          if (dirIn && m2.dir) dirIn.value = m2.dir;
          toast(enabled ? 'EXPORT MIRROR SET' : 'EXPORT MIRROR OFF',
            enabled ? `every export also lands in ${m2.dir}` : 'downloads only go to the browser again', 'ok');
        } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
      });
    })();
    let worldMode = (state.settings.worldAssetMode === 'full') ? 'full' : 'staged';
    host.querySelectorAll('[data-sp-wmode]').forEach(b =>
      b.addEventListener('click', () => {
        worldMode = b.dataset.spWmode;
        host.querySelectorAll('[data-sp-wmode]').forEach(x => {
          const on = x.dataset.spWmode === worldMode;
          x.className = `px-3 py-1 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
            on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'}`;
        });
      }));
    const wmSave = host.querySelector('#sp-worldmode-save');
    if (wmSave) wmSave.addEventListener('click', () => {
      syncSettings({ worldAssetMode: worldMode });
      state.settings.worldAssetMode = worldMode;
      if (typeof paintWorldPanel === 'function') { try { paintWorldPanel(); } catch {} }
      toast('WORLD ASSET LIST SET',
        worldMode === 'full'
          ? 'FULL — every placeable name rides a world prompt (up to 2000).'
          : 'STAGED — the catalog plus one page; the AI asks for the folders it needs.',
        'ok');
    });
    setPaintExportResolved();
  }

  /** The draft budget the buttons/selects are holding right now. */
  function spBudgetDraft(host, styleVal, cxClicked) {
    const cur = styleVal || { complexity: 3, detail: 'medium', symmetry: 'none', proportions: 'mixed' };
    const cx = cxClicked ? Number(cxClicked)
      : Number((host.querySelector('[data-sp-cx].bg-white') || {}).dataset?.spCx || cur.complexity || 3);
    return {
      complexity: cx,
      detail: host.querySelector('#sp-style-detail').value || cur.detail || 'medium',
      symmetry: host.querySelector('#sp-style-symm').value || cur.symmetry || 'none',
      proportions: host.querySelector('#sp-style-prop').value || cur.proportions || 'mixed',
    };
  }

  /* The resolved line under the mapping: what the OPEN asset actually
   * exports right now, through the whole ladder. */
  async function setPaintExportResolved() {
    const el = document.getElementById('sp-exp-resolved');
    if (!el) return;
    const p = getActiveProject();
    if (!p) { el.textContent = 'open an asset to see what it would export'; return; }
    try {
      const r = await apiCall('/api/scopes', {
        method: 'POST', body: JSON.stringify({ projectId: p.id }),
      }, true);
      const map = r.exportFormats || {};
      el.innerHTML = `<span class="text-zinc-500">${escapeHtml(p.name)} exports:</span> `
        + Object.entries(map).map(([k, v]) =>
          `<span class="text-zinc-300">${escapeHtml(k)}<span class="text-zinc-600">→</span><span class="text-emerald-300">.${escapeHtml(v)}</span></span>`).join(' · ');
    } catch {
      el.textContent = 'could not read the resolved mapping';
    }
  }

  /* ------------------------------------------------------------------ *
   * Boot: give the header subtitle an id, patch openSettings so every
   * door (the SETTINGS button, the ',' hotkey, the engine pill, the
   * command palette) opens the full page with a fresh rail, and wire
   * the engine/scope panel switch.
   * ------------------------------------------------------------------ */
  (function bootSettingsPage() {
    const sub = document.querySelector('#settings-modal p.font-mono');
    if (sub && !sub.id) sub.id = 'settings-page-sub';
    // Every door that opens this page - the SETTINGS button, the ','
    // hotkey, the engine pill, the command palette, a restored window
    // tab - ends at one place: this modal losing its 'hidden' class.
    // A click listener could be patched around (17 wires the button to
    // the ORIGINAL openSettings at boot, so a later reassignment of the
    // name is invisible to it), but NOTHING can show the modal without
    // touching its class list. Watching that is the one hook that
    // catches every door.
    const modal = document.getElementById('settings-modal');
    if (!modal) return;
    new MutationObserver(() => {
      if (modal.classList.contains('hidden')) return;
      setSettingsPanel(_setSel === SET_ENGINE ? 'engine' : 'scope');
      paintSettingsRail();
      if (_setSel !== SET_ENGINE) paintSettingsScope(_setSel);
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
  })();

  /* ------------------------------------------------------------------ *
   * (2026.12.5-3) THE SETTINGS AI ROUND - db.settings.v1.
   * "why doesnt the setting have a full on connection with the json ai
   * input output setting for it? wheres the prompt for the ai to
   * configure those?... why is not every single section of the settings
   * have the copy prompt and paste the result? and like one prompt in
   * json output that can set everything? and the json should be able to
   * set which setting goes to which path and stuff like that."
   *
   * ONE document format (db.settings.v1), ONE prompt builder
   * (/api/prompt/settings), ONE applier (/api/settings/ai/apply). The
   * whole-settings row at the top of the page runs the round for
   * EVERYTHING; each section card's AI chip runs the same round
   * narrowed to that card. The JSON carries its own scope per row, so
   * one paste can set a folder's palette, another folder's clips and
   * the studio-wide relay in one document - and every refusal is
   * reported, never silent.
   * ------------------------------------------------------------------ */
  async function setAiCopyPrompt(sections, focus) {
    if (!requireServer()) return;
    busyOn('BUILDING THE SETTINGS PROMPT…', sections.length ? sections.join(', ') : 'every section');
    try {
      const r = await apiCall('/api/prompt/settings', {
        method: 'POST',
        body: JSON.stringify({ sections: sections.length ? sections : undefined, focus: focus || '' }),
      }, true);
      if (!r.prompt) { toast('NOTHING TO COPY', 'The prompt came back empty.', 'warn'); return; }
      await copyTextRobust(r.prompt);
      toast('SETTINGS PROMPT COPIED',
        `${(r.prompt || '').length.toLocaleString()} chars${sections.length ? ` - ${sections.join(', ')}` : ' - every section'}. Paste the AI's db.settings.v1 answer back on the amber button.`, 'ok');
    } catch (err) {
      toast('PROMPT FAILED', err.message, 'err');
    } finally { busyOff(); }
  }

  async function setAiPasteApply(sections) {
    if (!requireServer()) return;
    const txt = await askText({
      title: sections && sections.length ? `PASTE THE AI JSON — ${sections.join(', ').toUpperCase()}` : 'PASTE THE AI JSON — EVERY SECTION',
      label: 'the db.settings.v1 answer (one fenced ```json block, or the bare JSON)',
      help: 'Each row says which SECTION lands on WHICH SCOPE (global, dir:<folder>). '
        + 'A row with value null CLEARS that setting. Unknown sections and bad values are refused and reported - '
        + 'never applied silently.',
      icon: 'auto_awesome', multiline: true, wide: true,
      confirmLabel: 'APPLY THE SETTINGS',
      placeholder: '{\n  "format": "db.settings.v1",\n  "sections": [\n    { "section": "animLock", "scope": "dir:mobs",\n      "value": { "clips": [{"name": "idle", "desc": "..."}] } }\n  ]\n}',
    });
    if (txt === null || !String(txt).trim()) return;
    busyOn('APPLYING THE SETTINGS…', 'validating + applying');
    try {
      const r = await apiCall('/api/settings/ai/apply', {
        method: 'POST', body: JSON.stringify({ doc: txt, sections: sections.length ? sections : undefined }),
      }, true);
      const applied = r.applied || [];
      const refused = r.refused || [];
      if (applied.length) {
        toast('SETTINGS APPLIED',
          `${applied.length} section(s): ${applied.map(a => `${a.section}@${a.scope}`).slice(0, 4).join(', ')}${applied.length > 4 ? ` +${applied.length - 4}` : ''}`
          + (refused.length ? ` · ${refused.length} refused (see the toast log)` : ''), refused.length ? 'warn' : 'ok');
        // The page re-reads everything it paints - the rail, the current
        // scope's editors, and the engine panel fields.
        await paintSettingsRail();
        if (_setSel !== SET_ENGINE) await paintSettingsScope(_setSel);
        else if (typeof loadSettingsIntoForm === 'function') { try { await loadSettingsIntoForm(); } catch {} }
        if (typeof refreshPromptPreview === 'function') { try { refreshPromptPreview(); } catch {} }
      } else {
        toast('NOTHING APPLIED', refused.length
          ? `every row refused: ${refused[0].error || 'unknown'}`
          : 'that document carried no settings rows', 'warn');
      }
    } catch (err) {
      toast('APPLY REJECTED', err.message, 'err');
    } finally { busyOff(); }
  }

  /* The AI chip on each section card: the same round, narrowed. */
  (function wireSettingsAi() {
    document.addEventListener('click', e => {
      const chip = e.target.closest('[data-set-ai]');
      if (!chip) return;
      const sections = String(chip.dataset.setAi || '').split(',').map(s => s.trim()).filter(Boolean);
      const r = chip.getBoundingClientRect();
      openCtxMenu(r.left, r.bottom + 6, [
        { label: sections.length === 1 ? `Copy the AI prompt — ${sections[0]}` : `Copy the AI prompt — ${sections.length} sections`,
          icon: 'content_copy',
          hint: 'teaches db.settings.v1 + the current values',
          run: () => setAiCopyPrompt(sections) },
        { label: 'Paste the AI\'s JSON',
          icon: 'content_paste',
          hint: 'validated - refusals are reported',
          run: () => setAiPasteApply(sections) },
      ], sections.length ? sections.join(' · ') : 'the whole tree');
    });
    const wholeCopy = document.getElementById('sp-ai-copy-whole');
    const wholePaste = document.getElementById('sp-ai-paste-whole');
    if (wholeCopy) wholeCopy.addEventListener('click', () => setAiCopyPrompt([], ''));
    if (wholePaste) wholePaste.addEventListener('click', () => setAiPasteApply([]));
  })();
