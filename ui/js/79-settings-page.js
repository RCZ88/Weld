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

  /* the rail's special entries: the engine & relay panel and the
   * (2026.12.17-2) AI PROVIDERS & MCP panel (not scopes) */
  const SET_ENGINE = '__engine__';
  const SET_PROVIDERS = '__providers__';

  let _setSel = SET_ENGINE;          // the selected rail entry
  let _setData = { locks: [], scopes: [] };
  let _setShowAll = false;           // (2026.12.6-3) configured-only rail default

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
   * The export format mapping vocabulary - the same seven tracks and the
   * same per-track allowlist the server's _clean_export_formats uses,
   * so a mapping saved here can never be refused there (or vice versa).
   * ------------------------------------------------------------------ */
  const SETTING_EXPORT_DEFAULTS = {
    model: 'json', prop: 'glb', texture: 'png',
    structure: 'json', flora: 'json', sfx: 'wav', vfx: 'json',
  };
  const SETTING_EXPORT_TRACKS = [
    { k: 'model', label: 'MODEL' },
    { k: 'prop', label: 'PROP' },
    { k: 'texture', label: 'TEXTURE' },
    { k: 'structure', label: 'STRUCTURE' },
    { k: 'flora', label: 'FLORA' },
    { k: 'vfx', label: 'VFX BANK' },
    { k: 'sfx', label: 'SFX BANK' },
  ];
  const SETTING_EXPORT_FORMATS = {
    model: ['json', 'glb', 'obj', 'stl', 'ply', 'dae', 'usdz', 'png', 'jpg', 'dsl', 'zip', 'report'],
    prop: ['json', 'glb', 'obj', 'stl', 'ply', 'dae', 'usdz', 'png', 'jpg', 'dsl', 'zip', 'report'],
    texture: ['png', 'jpg', 'tga', 'bmp', 'dsl', 'zip', 'report'],
    structure: ['json', 'glb', 'obj', 'stl', 'ply', 'dae', 'usdz', 'png', 'dsl', 'zip', 'report'],
    flora: ['json', 'glb', 'obj', 'stl', 'ply', 'dae', 'usdz', 'png', 'dsl', 'zip', 'report'],
    vfx: ['json', 'zip', 'dsl', 'report'],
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

    /* (2026.12.6-3) ONLY THE CONFIGURED SCOPES, BY DEFAULT. The rail
     * used to list EVERY folder and project in the studio — a wall of
     * lock_open rows that buried the handful of scopes that carry
     * anything. "The default state should be that the folders that
     * don't have configuration are hidden. When we want to add a
     * settings configuration, we need to select which folder path or
     * project first." So: the rail shows GLOBAL + the scopes that
     * carry a setting; every other folder/project waits behind the
     * + ADD A SCOPE picker (a searchable select of every scope in the
     * studio). A "show all" toggle keeps the full list reachable for
     * the ones who want the old wall. */
    const allScopes = [''];
    (state.workspaces || []).forEach(w => allScopes.push('prj:' + w.id));
    (state.folders || []).forEach(f => {
      const p = (typeof f === 'string' ? f : f.path) || '';
      if (p) allScopes.push('dir:' + p);
    });
    _setData.scopes.forEach(s => { if (s.scope && !allScopes.includes(s.scope)) allScopes.push(s.scope); });
    _setData.locks.forEach(l => { if (l.scope && !allScopes.includes(l.scope)) allScopes.push(l.scope); });

    const configured = allScopes.filter(sc => sc === '' || setCarries(sc));
    const unconfigured = allScopes.filter(sc => sc !== '' && !setCarries(sc));
    const showAll = _setShowAll;
    const scopes = showAll ? allScopes : configured;
    // A scope the operator is editing stays listed even before it saves
    // (nothing "disappears" mid-edit).
    if (_setSel && _setSel !== SET_ENGINE && _setSel !== SET_PROVIDERS && !scopes.includes(_setSel)) scopes.push(_setSel);

    const dot = (sc) => setCarries(sc) ? 'text-emerald-300' : 'text-zinc-600';
    const icon = (sc) => setCarries(sc) ? 'lock' : 'lock_open';

    /* (2026.12.23-8) WHY-FIRST: the operator asked for "the settings too
     * with like all the mcp config and like all the other configuration"
     * — so before any picker, the rail opens with ONE honest line that
     * maps every configuration this page carries to where it lives. Only
     * what is really here is listed (the engine panel, the AI providers
     * panel, and the per-scope editors this rail switches between); the
     * configurations that are NOT reachable from here are a report for
     * the lead, not something to paper over on the rail. */
    rail.innerHTML = `
      <div class="px-2 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.08] font-mono text-[9px] text-zinc-500 leading-snug">
        ALL CONFIGURATION — Engine &amp; relay · API keys (vault) · MCP server · Copy size limit (split into .txt or one .zip) · Style &amp; animation locks per scope · Scoped defaults · Export mapping · Palette · Bank policies · Paths &amp; export mirror
      </div>
      <button class="w-full text-left px-2 py-2 rounded-xl flex items-center gap-1.5 tactile-btn ${_setSel === SET_ENGINE ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-set-sel="${SET_ENGINE}">
        <span class="material-symbols-outlined text-[14px] text-emerald-300">bolt</span>
        <span class="font-mono text-[9.5px] ${_setSel === SET_ENGINE ? 'text-white' : 'text-zinc-300'}">ENGINE &amp; LLM RELAY</span>
      </button>
      <button class="w-full text-left px-2 py-2 rounded-xl flex items-center gap-1.5 tactile-btn ${_setSel === SET_PROVIDERS ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-set-sel="${SET_PROVIDERS}" title="opencode, Ollama, custom endpoints — API keys in the encrypted vault — and the MCP server an agent plugs into">
        <span class="material-symbols-outlined text-[14px] text-violet-300">key</span>
        <span class="font-mono text-[9.5px] ${_setSel === SET_PROVIDERS ? 'text-white' : 'text-zinc-300'}">AI PROVIDERS &amp; MCP</span>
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
      <div class="p-2 rounded-xl bg-white/[0.03] border border-dashed border-white/[0.12] flex flex-col gap-1.5">
        <div class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">+ ADD A SCOPE${unconfigured.length ? ' — ' + unconfigured.length + ' unconfigured' : ''}</div>
        <select id="set-add-scope" class="bg-black/60 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[9.5px] text-zinc-200 w-full">
          <option value="">pick a folder or project to configure…</option>
          ${unconfigured.map(sc => `<option value="${escapeHtml(sc)}">${escapeHtml(setScopeLabel(sc))}</option>`).join('')}
        </select>
        <div class="font-mono text-[8.5px] text-zinc-600 leading-snug">Only scopes with a setting are listed above. Pick a folder or a project here to start configuring it.</div>
      </div>
      <button class="w-full text-left px-2 py-1 rounded-xl flex items-center gap-1.5 tactile-btn hover:bg-white/[0.05]" id="set-show-all">
        <span class="material-symbols-outlined text-[12px] text-zinc-500">${showAll ? 'visibility_off' : 'visibility'}</span>
        <span class="font-mono text-[8.5px] text-zinc-500">${showAll ? 'hide the unconfigured scopes' : 'show every scope (' + unconfigured.length + ' with nothing set)'}</span>
      </button>
      <div class="font-mono text-[8.5px] text-zinc-600 leading-snug pt-1">
        A more specific scope layers ON TOP of a broader one — folder
        beats project beats global. Editing a scope only sets ITS values;
        everything it does not set is inherited.</div>`;

    rail.querySelectorAll('[data-set-sel]').forEach(b =>
      b.addEventListener('click', () => selectSettingsScope(b.dataset.setSel)));
    rail.querySelector('#set-resolve-pick').addEventListener('change', e => setResolveFor(e.target.value));
    const addSel = rail.querySelector('#set-add-scope');
    if (addSel) addSel.addEventListener('change', e => {
      const sc = e.target.value;
      if (!sc) return;
      selectSettingsScope(sc);
      toast('CONFIGURING ' + setScopeLabel(sc).toUpperCase(),
        'Nothing is set here yet — set what you want, then SAVE.', 'ok');
    });
    const showBtn = rail.querySelector('#set-show-all');
    if (showBtn) showBtn.addEventListener('click', async () => {
      _setShowAll = !_setShowAll;
      await paintSettingsRail();
    });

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
    const pr = document.getElementById('settings-providers-panel');
    if (!eng || !sc) return;
    const show = (el, on) => {
      if (!el) return;
      el.classList.toggle('hidden', !on);
      el.classList.toggle('flex', on);
    };
    if (which === 'engine') {
      show(eng, true); show(sc, false); show(pr, false);
    } else if (which === 'providers') {
      show(pr, true); show(eng, false); show(sc, false);
      if (typeof paintProvidersPanel === 'function') paintProvidersPanel();
    } else {
      show(sc, true); show(eng, false); show(pr, false);
    }
  }

  function selectSettingsScope(scope) {
    _setSel = (scope === undefined || scope === null) ? SET_ENGINE : scope;
    setSettingsPanel(_setSel === SET_ENGINE ? 'engine'
      : _setSel === SET_PROVIDERS ? 'providers' : 'scope');
    paintSettingsRail();
    if (_setSel !== SET_ENGINE && _setSel !== SET_PROVIDERS) paintSettingsScope(_setSel);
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
  /* ------------------------------------------------------------------ *
   * (2026.12.20-9) THE TEXTURE MAPPING LADDER, client-side - the same
   * law the server resolves per asset (storage/scopes.py
   * resolved_slot_bindings: merge per colour, general -> specific,
   * innermost wins), minus the asset's own layer which has no vote at
   * the folder-settings level. The chain mirrors scopes_for_folder:
   * global, then the project whose root holds the folder, then every
   * ancestor folder down to the scope itself.
   * ------------------------------------------------------------------ */
  function spBindLadder(scope) {
    const chain = [''];
    const folder = (scope || '').startsWith('dir:')
      ? scope.slice(4).replace(/^\/+|\/+$/g, '') : '';
    ((typeof state !== 'undefined' && state.workspaces) || []).forEach(ws => {
      const root = String(ws.root || '').replace(/^\/+|\/+$/g, '');
      if (root && (folder === root || folder.startsWith(root + '/'))
          && !chain.includes('prj:' + ws.id)) chain.push('prj:' + ws.id);
    });
    if ((scope || '').startsWith('prj:') && !chain.includes(scope)) chain.push(scope);
    if (folder) {
      const acc = [];
      folder.split('/').filter(Boolean).forEach(seg => {
        acc.push(seg);
        chain.push('dir:' + acc.join('/'));
      });
    }
    return chain;
  }

  /** A binding value may be a plain texture name or a rich object - the
   *  NAME is what a human reads either way (the server's own vote table
   *  does the same, textures.py slot_binding_name). */
  function spBindTex(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    return String(v.name || v.texture || v.tex || v.id || '');
  }

  /** The EFFECTIVE map for a scope: every colour a child inherits, and
   *  WHICH scope each key resolves from - the thing the old card never
   *  showed ("it doesn't show the current parent that is still applied
   *  in this and not overridden"). */
  function spEffectiveBindings(scope) {
    const rows = _setRows();
    const merged = {};
    spBindLadder(scope).forEach(sc => {
      const v = (rows[sc] || {})['slot_bindings'];
      if (!v || typeof v !== 'object') return;
      Object.entries(v).forEach(([hx, tex]) => {
        merged[String(hx).toUpperCase()] = { tex: spBindTex(tex), from: sc };
      });
    });
    return merged;
  }

  async function paintSettingsScope(scope) {
    const host = document.getElementById('settings-scope-panel');
    if (!host) return;
    const styleLock = _setData.locks.find(l => l.scope === scope);
    const animRow = _setRow(scope, 'anim_lock');
    const anim = (animRow && animRow.value) || null;
    const bindRow = _setRow(scope, 'slot_bindings');
    const binds = bindRow ? Object.entries(bindRow.value || {}) : [];
    const blockRow = _setRow(scope, 'blockshape');
    const geoRow = _setRow(scope, 'model_geometry');
    const sizeRow = _setRow(scope, 'target_size');
    const styleRow = _setRow(scope, 'style');
    const styleVal = (styleRow && styleRow.value) || null;
    const expRow = _setRow(scope, 'export_formats');
    const expVal = (expRow && expRow.value) || {};
    // (2026.12.18-2) the bank policies join the scope panel
    const vfxRow = _setRow(scope, 'vfx_policy');
    const vfxVal = (vfxRow && vfxRow.value) || null;
    const sfxRow = _setRow(scope, 'sfx_policy');
    const sfxVal = (sfxRow && sfxRow.value) || null;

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
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="styleLock" title="Copy this section\u2019s prompt; paste the reply back here">AI</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="sp-style-save">SAVE</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-400 hover:text-red-300 tactile-btn" id="sp-style-clear" ${styleLock ? '' : 'disabled style="opacity:.4"'}>CLEAR</button>
        </div>
        <p class="font-mono text-[9px] text-amber-100/50 leading-snug">Standing palette and art direction, restated on every prompt for every asset in this scope. A more specific scope layers on top of this one.</p>
        <textarea id="sp-style-text" rows="4" spellcheck="false"
          class="w-full p-2.5 rounded-xl recessed-well font-mono text-[10.5px] leading-relaxed resize-y"
          placeholder="Palette: #2d323f base, #ef4444 accent only. All mobs 16 wide max, flat-topped shoulders.">${escapeHtml((styleLock && styleLock.body) || '')}</textarea>
        <!-- (2026.12.6-3) THE STYLE PREVIEW — the colours the lock text
             names, as swatches and as a small voxel slab drawn live in
             them. An art direction you can SEE, not just read. -->
        <div class="flex items-center gap-2 min-w-0">
          <canvas id="sp-style-canvas" width="132" height="44" class="rounded-lg border border-white/[0.08] bg-black/40 shrink-0"></canvas>
          <div class="flex flex-wrap gap-1 min-w-0" id="sp-style-swatches"></div>
        </div>
      </div>

      <!-- ANIMATION DEFAULTS ------------------------------------------- -->
      <div class="rounded-2xl border border-sky-400/20 bg-sky-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-sky-200 uppercase tracking-wide">Animation defaults</span>
          <span class="font-mono text-[9px] ${anim ? 'text-emerald-300' : 'text-zinc-600'}">${anim ? (anim.clips || []).length + ' required clip(s)' : 'nothing required'}</span>
          <div class="flex-1"></div>
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="animLock" title="Copy this section\u2019s prompt; paste the reply back here">AI</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="sp-anim-save">SAVE</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-400 hover:text-red-300 tactile-btn" id="sp-anim-clear" ${anim ? '' : 'disabled style="opacity:.4"'}>CLEAR</button>
        </div>
        <p class="font-mono text-[9px] text-sky-100/50 leading-snug">Every model in this scope must arrive with these clips. Each clip's description is part of the lock - the AI reads it as the spec for that clip.</p>
        <!-- (2026.12.6-3) THE CLIP LAB — a live dummy preview of each
             required clip's pattern on a three-bone figure (hover or PLAY
             a row). When the asset on stage carries the named clip, the
             preview plays THE REAL CLIP on the stage instead. -->
        <div class="flex items-center gap-2 min-w-0">
          <canvas id="sp-anim-canvas" width="132" height="56" class="rounded-lg border border-sky-400/20 bg-black/40 shrink-0"></canvas>
          <div class="flex flex-col gap-0.5 min-w-0" id="sp-anim-lab-note">
            <span class="font-mono text-[8.5px] text-sky-100/50 leading-snug">THE CLIP LAB — hover a clip row (or press PLAY) to see its pattern on a dummy figure.</span>
            <span class="font-mono text-[8.5px] text-zinc-600 leading-snug" id="sp-anim-lab-status">nothing playing</span>
          </div>
        </div>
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
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="slotBindings,blockshape,targetSize,style" title="Copy this card\u2019s prompt; paste the reply back here">AI</button>
        </div>
        <!-- (2026.12.20-9) TEXTURE MAPPING, MADE A FIRST-CLASS CARD. The
             operator's audit: it never showed the PARENT folder's bindings
             still in effect, it had no visuals like the other cards, the
             edit lived in a separate popup, and there was no button to
             apply the mapping to the child assets and folders. This block
             shows the EFFECTIVE map (per colour, with where each key
             resolves from), paints it (swatch → texture preview), edits
             it INLINE, and carries the manual UPDATE CHILDREN door. -->
        <div class="rounded-xl bg-black/25 border border-white/[0.07] p-2.5 flex flex-col gap-1.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider">texture mapping</span>
            <span class="font-mono text-[8.5px] ${bindRow ? 'text-emerald-300' : 'text-zinc-600'}" id="sp-bind-own-badge">${bindRow ? `${binds.length} set here` : 'nothing set here'}</span>
            <div class="flex-1"></div>
            <button type="button" class="font-mono text-[9px] text-zinc-300 hover:text-white underline tactile-btn" id="sp-bind-inline-toggle"
              title="Edit this scope's own bindings right here - colour rows and texture picks, no separate window">EDIT HERE</button>
            <button type="button" class="font-mono text-[9px] text-zinc-500 hover:text-white underline tactile-btn" id="sp-bind-edit"
              title="The folder picker for WHERE the offered textures come from (the sourcing scope)">SOURCING…</button>
            ${bindRow ? '<button type="button" class="font-mono text-[9px] text-zinc-600 hover:text-red-300 underline tactile-btn" id="sp-bind-clear">CLEAR</button>' : ''}
          </div>
          <div class="font-mono text-[9px] text-zinc-500 leading-snug">
            Every model and prop under ${escapeHtml(setScopeLabel(scope))} that carries a bound colour gets that texture.
            The map below is what a child ACTUALLY inherits - each colour tagged with where it resolves from; a parent's colour still applies unless this scope binds the same colour itself.
          </div>
          <div class="flex flex-col gap-1" id="sp-bind-effective"></div>
          <div class="hidden flex-col gap-1.5" id="sp-bind-inline"></div>
          <div class="flex items-center gap-2 flex-wrap border-t border-white/[0.06] pt-1.5">
            <button type="button" class="px-2.5 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn"
              id="sp-bind-apply" title="Bind the unmapped colours of every asset under this scope that the library already has an answer for - previewed before anything is written">
              UPDATE CHILD ASSETS &amp; FOLDERS NOW</button>
            <span class="font-mono text-[8.5px] text-zinc-600 leading-snug" id="sp-bind-apply-note">applies this folder's mapping to the children - preview first, then write</span>
          </div>
        </div>
        <div class="flex items-center gap-3 flex-wrap">
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider">block shape</span>
            ${[true, false].map(v => `<button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
              blockRow && !!blockRow.value.on === v ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
            }" data-sp-bs="${v}">${v ? 'ON' : 'OFF'}</button>`).join('')}
            ${blockRow ? '<button type="button" class="font-mono text-[9px] text-zinc-600 hover:text-red-300 underline tactile-btn" id="sp-bs-clear">INHERIT</button>' : '<span class="font-mono text-[9px] text-zinc-600">not set</span>'}
          </div>
          <!-- (2026.12.6-4) MODEL GEOMETRY - the strata.geometry.v1 policy
               as a scoped setting: BOXES (the STRATA default) or ANY (an
               explicitly non-STRATA scope where shaped primitives compile
               again). Same toggle pair as block shape, same scope ladder. -->
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider">model geometry</span>
            ${['boxes', 'any'].map(v => `<button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
              (geoRow ? String(geoRow.value) : 'boxes') === v ? (v === 'boxes' ? 'bg-emerald-400/90 text-zinc-950 border-emerald-400' : 'bg-amber-400/90 text-zinc-950 border-amber-400') : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
            }" data-sp-mg="${v}" title="${v === 'boxes' ? 'STRATA models in this scope are BOXES ONLY (rule strata.geometry.v1) - the default' : 'a non-STRATA scope: cyl/sphere/dome and the other shaped primitives compile again'}">${v === 'boxes' ? 'BOXES ONLY' : 'ANY PRIMITIVE'}</button>`).join('')}
            ${geoRow ? '<button type="button" class="font-mono text-[9px] text-zinc-600 hover:text-red-300 underline tactile-btn" id="sp-mg-clear">INHERIT</button>' : `<span class="font-mono text-[9px] ${geoRow ? 'text-emerald-300' : 'text-zinc-600'}">${geoRow ? '' : 'boxes (studio default)'}</span>`}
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
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="exportFormats" title="Copy this section\u2019s prompt; paste the reply back here">AI</button>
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

      <!-- (2026.12.18-2) VFX BANK POLICY — the folder's requirements for
           visual-effect banks: required trigger prefixes, the palette, the
           particle ceiling, the default showcase host. -->
      <div class="rounded-2xl border border-amber-400/20 bg-amber-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-amber-200 uppercase tracking-wide">VFX bank policy</span>
          <span class="font-mono text-[9px] ${vfxRow ? 'text-amber-300' : 'text-zinc-600'}">${vfxRow ? 'set — new banks must satisfy it' : 'nothing set — free'}</span>
          <div class="flex-1"></div>
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="vfxPolicy" title="Copy this section\u2019s prompt; paste the reply back here">AI</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-400 hover:text-red-300 tactile-btn" id="sp-vfxpolicy-clear" ${vfxRow ? '' : 'disabled style="opacity:.4"'}>CLEAR</button>
        </div>
        <p class="font-mono text-[9px] text-amber-100/50 leading-snug">
          What every new vfxbank in ${setScopeLabel(scope)} must satisfy: required trigger prefixes
          (impact_, step_), the palette effects may use, the particle ceiling, and the default
          showcase host it demonstrates on — optional, a bank without one plays standalone.
          Set it through the AI chip (db.settings.v1 · vfxPolicy).</p>
        ${vfxVal ? `<div class="font-mono text-[9px] text-zinc-300 bg-black/40 rounded-xl border border-white/[0.06] px-2.5 py-1.5 overflow-x-auto">${escapeHtml(JSON.stringify(vfxVal))}</div>` : ''}
      </div>

      <!-- (2026.12.18-2) SFX BANK POLICY — same contract for sound banks:
           required cue prefixes, gain headroom, impact duration, the
           default showcase host. -->
      <div class="rounded-2xl border border-sky-400/20 bg-sky-400/[0.03] p-3.5 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[10px] font-bold text-sky-200 uppercase tracking-wide">SFX bank policy</span>
          <span class="font-mono text-[9px] ${sfxRow ? 'text-sky-300' : 'text-zinc-600'}">${sfxRow ? 'set — new banks must satisfy it' : 'nothing set — free'}</span>
          <div class="flex-1"></div>
          <button type="button" class="flex items-center gap-1 px-2 py-1 rounded-full bg-amber-400/[0.12] hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[9px] font-semibold text-amber-200 tactile-btn shrink-0" data-set-ai="sfxPolicy" title="Copy this section\u2019s prompt; paste the reply back here">AI</button>
          <button class="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-400 hover:text-red-300 tactile-btn" id="sp-sfxpolicy-clear" ${sfxRow ? '' : 'disabled style="opacity:.4"'}>CLEAR</button>
        </div>
        <p class="font-mono text-[9px] text-sky-100/50 leading-snug">
          What every new soundbank in ${setScopeLabel(scope)} must satisfy: required cue prefixes
          (hit_, swing_), the gain headroom for regular cues with the boom ceiling, the impact
          duration ceiling, and the default showcase host it is heard against — optional, a bank
          without one plays standalone. Set it through the AI chip (db.settings.v1 · sfxPolicy).</p>
        ${sfxVal ? `<div class="font-mono text-[9px] text-zinc-300 bg-black/40 rounded-xl border border-white/[0.06] px-2.5 py-1.5 overflow-x-auto">${escapeHtml(JSON.stringify(sfxVal))}</div>` : ''}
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
    // (2026.12.6-3) THE STYLE PREVIEW paints with the section and on
    // every keystroke — the colours the lock names, as a slab + swatches.
    const styleText = host.querySelector('#sp-style-text');
    if (styleText) {
      const repaint = () => setAiStylePreview(styleText.value, host);
      styleText.addEventListener('input', repaint);
      repaint();
    }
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
        <div class="flex items-center gap-1.5 group/clip" data-sp-clip-row="${i}">
          <input class="w-32 shrink-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-100" value="${escapeHtml(c.name || '')}" placeholder="clip name" data-sp-clip-name="${i}"/>
          <input class="flex-1 min-w-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-300" value="${escapeHtml(c.desc || '')}" placeholder="what it must read like — the AI obeys this line" data-sp-clip-desc="${i}"/>
          <button class="w-5 h-5 shrink-0 rounded-md bg-sky-400/15 hover:bg-sky-400/35 text-sky-200 flex items-center justify-center tactile-btn" data-sp-clip-play="${i}" title="Play this clip's pattern in the clip lab">
            <span class="material-symbols-outlined text-[11px]">play_arrow</span>
          </button>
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
      // (2026.12.6-3) THE CLIP LAB'S TRIGGERS: hovering a clip row (or
      // pressing its PLAY) plays that clip's pattern in the dummy
      // preview — and when the asset on stage carries the named clip,
      // the STAGE plays the real one.
      rowsHost.querySelectorAll('[data-sp-clip-row]').forEach(row => {
        const i = +row.dataset.spClipRow;
        row.addEventListener('pointerenter', () => { if (clips[i] && (clips[i].name || '').trim()) setAiClipLab(clips[i]); });
      });
      rowsHost.querySelectorAll('[data-sp-clip-play]').forEach(b =>
        b.addEventListener('click', () => { const i = +b.dataset.spClipPlay; if (clips[i]) setAiClipLab(clips[i]); }));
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
    // (2026.12.20-9) THE TEXTURE MAPPING CARD IS SELF-SUFFICIENT NOW.
    // The operator's audit: the mapping had no visuals, never showed the
    // parent folder's bindings still in effect, the edit lived in a
    // separate popup, and there was no button to apply the mapping to
    // the children. The card now carries all four itself; the modal
    // stays openable for the SOURCING folder picker only.
    const _spBindRefreshAll = async () => {
      if (typeof loadScopedDefaults === 'function') await loadScopedDefaults();
      if (typeof loadAssetMeta === 'function') { try { await loadAssetMeta(); } catch {} }
      if (typeof renderSlots === 'function') { try { renderSlots(); } catch {} }
      if (typeof rebuildStage === 'function') { try { rebuildStage(); } catch {} }
      await paintSettingsRail(); await paintSettingsScope(scope);
      if (typeof refreshPromptPreview === 'function') { try { refreshPromptPreview(); } catch {} }
    };
    const mapBtn = host.querySelector('#sp-bind-edit');
    if (mapBtn) mapBtn.addEventListener('click', () => {
      openTexBindModal({ scope, onSaved: _spBindRefreshAll });
    });

    /* ---- THE EFFECTIVE MAP, painted: every colour a child inherits,
     *      where each key resolves from, WITH the texture previews. The
     *      other cards lead with a canvas (style lock swatches, the clip
     *      lab); the mapping leads with swatch → texture thumbnails. */
    (async function spBindPaintEffective() {
      const effHost = host.querySelector('#sp-bind-effective');
      if (!effHost) return;
      const merged = spEffectiveBindings(scope);
      const keys = Object.keys(merged).sort();
      if (!keys.length) {
        effHost.innerHTML = '<span class="font-mono text-[9px] text-zinc-600">no bindings anywhere on this ladder yet — a child binds its own colours until a scope sets some.</span>';
        return;
      }
      // The previews: every usable texture carries its render URL.
      let textures = [];
      try {
        const tscope = (typeof texScopeAt === 'function') ? texScopeAt(scope) : '';
        const r = await apiCall('/api/textures/usable', {
          method: 'POST', body: JSON.stringify({ scope: tscope }) }, true);
        textures = (r && r.textures) || [];
      } catch { textures = []; }
      const byName = new Map(textures.map(t => [String(t.name), t]));
      let nHere = 0;
      effHost.innerHTML = keys.map(hx => {
        const { tex, from } = merged[hx];
        const here = from === scope;
        if (here) nHere++;
        const t = byName.get(tex);
        const srcTag = here
          ? '<span class="text-emerald-300">set here</span>'
          : `<span class="text-zinc-500">← ${escapeHtml(setScopeLabel(from))}${scope === from ? '' : ' (still applies - not overridden)'}</span>`;
        return `
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="inline-block w-3.5 h-3.5 rounded-sm border border-white/25 shrink-0" style="background:${/^#[0-9A-Fa-f]{6}$/.test(hx) ? escapeHtml(hx) : '#888'}"></span>
          <span class="font-mono text-[9.5px] text-zinc-200 shrink-0">${escapeHtml(hx)}</span>
          <span class="material-symbols-outlined text-[12px] text-zinc-600 shrink-0">arrow_forward</span>
          ${t && t.url
            ? `<img src="${escapeHtml(t.url)}" alt="" class="w-6 h-6 rounded-md border border-white/[0.12] object-cover shrink-0" loading="lazy" title="${escapeHtml(tex)}"/>`
            : `<span class="w-6 h-6 rounded-md bg-white/[0.06] border border-dashed border-white/[0.12] shrink-0" title="no preview for this texture"></span>`}
          <span class="font-mono text-[9.5px] text-zinc-200 truncate min-w-0">${escapeHtml(tex || '(flat colour)')}</span>
          <span class="font-mono text-[8.5px] shrink-0 ml-auto pl-1">${srcTag}</span>
        </div>`;
      }).join('')
        + `<div class="font-mono text-[8.5px] text-zinc-600 pt-0.5">${keys.length} colour(s) a child inherits · ${nHere} set here · ${keys.length - nHere} inherited and still in effect</div>`;
    })();

    /* ---- THE INLINE EDITOR - the update ON the page, not in a
     *      separate popup. Same rows as the mapping studio (colour
     *      picker + hex + texture dropdown), same validated save door
     *      (/api/scopes/set slot_bindings), same post-save hooks. */
    const inlineToggle = host.querySelector('#sp-bind-inline-toggle');
    const inlineHost = host.querySelector('#sp-bind-inline');
    if (inlineToggle && inlineHost) inlineToggle.addEventListener('click', async () => {
      const open = !inlineHost.classList.contains('hidden');
      inlineHost.classList.toggle('hidden', open);
      inlineHost.classList.toggle('flex', !open);
      inlineToggle.textContent = open ? 'EDIT HERE' : 'CLOSE EDITOR';
      if (open) return;
      let rows = Object.entries(
        ((_setRow(scope, 'slot_bindings') || {}).value) || {});
      let textures = [];
      try {
        const tscope = (typeof texScopeAt === 'function') ? texScopeAt(scope) : '';
        const r = await apiCall('/api/textures/usable', {
          method: 'POST', body: JSON.stringify({ scope: tscope }) }, true);
        textures = ((r && r.textures) || []).slice()
          .sort((a, b) => String(a.name).localeCompare(String(b.name)));
      } catch { textures = []; }
      const paintRows = () => {
        inlineHost.innerHTML = `
          <div class="font-mono text-[9px] text-zinc-500">THIS SCOPE'S OWN MAP - innermost wins: a colour bound here overrides every parent's same colour.</div>
          <div class="flex flex-col gap-1" data-sp-bind-rows>
            ${rows.map((rt, i) => `
            <div class="flex items-center gap-1.5">
              <input type="color" class="w-7 h-7 rounded-lg bg-black/50 border border-white/[0.12] cursor-pointer p-0.5 shrink-0" value="${/^#[0-9A-Fa-f]{6}$/.test(rt[0]) ? escapeHtml(rt[0]) : '#888888'}" data-sp-bind-color="${i}" title="The colour"/>
              <input class="w-20 shrink-0 bg-black/50 border border-white/[0.1] rounded-lg px-1.5 py-1 font-mono text-[9.5px] text-zinc-100 uppercase" value="${escapeHtml(rt[0])}" data-sp-bind-hex="${i}" spellcheck="false"/>
              <span class="material-symbols-outlined text-[12px] text-zinc-600 shrink-0">arrow_forward</span>
              <select class="flex-1 min-w-0 bg-black/50 border border-white/[0.12] rounded-lg px-1.5 py-1 font-mono text-[9.5px] text-zinc-200" data-sp-bind-tex="${i}">
                <option value="">— flat colour, no texture —</option>
                ${textures.map(t => `<option value="${escapeHtml(t.name)}"${t.name === spBindTex(rt[1]) ? ' selected' : ''}>${escapeHtml(t.name)}${t.folder ? ' · ' + escapeHtml(t.folder) : ''}</option>`).join('')}
              </select>
              <button class="w-5 h-5 shrink-0 rounded-md bg-red-500/15 hover:bg-red-500/35 text-red-300 flex items-center justify-center tactile-btn" data-sp-bind-del="${i}" title="Remove"><span class="material-symbols-outlined text-[11px]">close</span></button>
            </div>`).join('') || '<span class="font-mono text-[9px] text-zinc-600">no own bindings yet - add one below</span>'}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button class="px-2.5 py-1 rounded-full bg-sky-400/10 hover:bg-sky-400/20 border border-sky-400/25 font-mono text-[9px] font-semibold text-sky-200 tactile-btn" data-sp-bind-add>+ ADD A BINDING</button>
            <div class="flex-1"></div>
            <button class="px-3 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" data-sp-bind-cancel>CANCEL</button>
            <button class="px-3 py-1 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[9px] font-bold tactile-btn" data-sp-bind-save>SAVE BINDINGS</button>
          </div>`;
        inlineHost.querySelectorAll('[data-sp-bind-color]').forEach(el =>
          el.addEventListener('input', () => {
            const i = +el.dataset.spBindColor; rows[i][0] = el.value.toUpperCase();
            const hx = inlineHost.querySelector(`[data-sp-bind-hex="${i}"]`);
            if (hx) hx.value = rows[i][0];
          }));
        inlineHost.querySelectorAll('[data-sp-bind-hex]').forEach(el =>
          el.addEventListener('input', () => {
            const i = +el.dataset.spBindHex;
            const v = el.value.trim().toUpperCase();
            if (/^#[0-9A-F]{6}$/.test(v)) {
              rows[i][0] = v;
              const c = inlineHost.querySelector(`[data-sp-bind-color="${i}"]`);
              if (c) c.value = v;
            }
          }));
        inlineHost.querySelectorAll('[data-sp-bind-tex]').forEach(el =>
          el.addEventListener('change', () => { rows[+el.dataset.spBindTex][1] = el.value; }));
        inlineHost.querySelectorAll('[data-sp-bind-del]').forEach(el =>
          el.addEventListener('click', () => { rows.splice(+el.dataset.spBindDel, 1); paintRows(); }));
        inlineHost.querySelector('[data-sp-bind-add]').addEventListener('click', () => {
          rows.push(['#8B5A2B', '']); paintRows();
          const last = inlineHost.querySelector(`[data-sp-bind-rows] > div:last-of-type input[type="color"]`);
          if (last) last.focus();
        });
        inlineHost.querySelector('[data-sp-bind-cancel]').addEventListener('click', () => {
          inlineHost.classList.add('hidden'); inlineHost.classList.remove('flex');
          inlineToggle.textContent = 'EDIT HERE';
        });
        inlineHost.querySelector('[data-sp-bind-save]').addEventListener('click', async () => {
          const value = {};
          rows.forEach(([hx, tex]) => {
            const h = String(hx).trim().toUpperCase();
            const tx = String(spBindTex(tex) || '').trim();
            if (/^#[0-9A-F]{6}$/.test(h) && tx) value[h] = tx;
          });
          try {
            await apiCall('/api/scopes/set', { method: 'POST',
              body: JSON.stringify({ scope, key: 'slot_bindings', value }) });
            toast('BINDINGS SAVED',
              `${Object.keys(value).length} binding(s) for ${setScopeLabel(scope)}`, 'ok');
            // (2026.12.17-3) A texture configuration just changed - the one
            // trigger the update-the-unmapped ask fires from.
            window.dispatchEvent(new CustomEvent('db:texconfig', { detail: {
              label: `the texture bindings for ${setScopeLabel(scope)}`,
            } }));
            await _spBindRefreshAll();
          } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
        });
      };
      paintRows();
    });

    /* ---- THE MANUAL APPLY: update the child assets and folders NOW.
     *      The folder-scoped /api/slotmap/automap - preview, confirm,
     *      write - the same validated machinery the batch mapping door
     *      uses, narrowed to this scope's folder and everything under
     *      it. A standing button, not a one-time popup. */
    const applyBtn = host.querySelector('#sp-bind-apply');
    const applyNote = host.querySelector('#sp-bind-apply-note');
    if (applyBtn) applyBtn.addEventListener('click', async () => {
      const w = (typeof activeWorkspace === 'function') ? activeWorkspace() : null;
      const folder = scope.startsWith('dir:') ? scope.slice(4) : '';
      const whereLabel = folder ? `${folder}/ and everything under it` : setScopeLabel(scope);
      try {
        applyBtn.disabled = true;
        applyNote.textContent = 'reading the children…';
        const prev = await withBusy('PLANNING THE UPDATE…', () => apiCall('/api/slotmap/automap', {
          method: 'POST',
          body: JSON.stringify({ workspaceId: (w || {}).id || '', folder, apply: false }),
        }));
        if (!prev || !prev.ok) {
          applyNote.textContent = 'nothing to update - every colour is bound or has no suggestion yet';
          toast('NOTHING TO UPDATE', (prev && prev.error)
            || 'Every colour under this scope is bound, or has no suggestion the library agrees on yet.', 'warn');
          return;
        }
        const changed = (prev.assets || []).filter(a =>
          (a.bound && Object.keys(a.bound).length) || (a.cleared || []).length);
        if (!changed.length) {
          applyNote.textContent = 'nothing to update - every colour is bound or has no suggestion yet';
          toast('NOTHING TO UPDATE', 'Every colour under this scope is bound, or has no suggestion the library agrees on yet.', 'warn');
          return;
        }
        const lines = changed.slice(0, 10).map(a => `
          <div class="flex items-start gap-1.5">
            <span class="material-symbols-outlined text-[11px] text-zinc-500 shrink-0 mt-0.5">texture</span>
            <span class="font-mono text-[9.5px] text-zinc-300 leading-snug min-w-0">
              <span class="text-zinc-100">${escapeHtml(a.name)}</span> —
              ${Object.entries(a.bound || {}).slice(0, 4).map(([hx, tx]) =>
                `<span class="text-emerald-300">${escapeHtml(hx)}</span>→${escapeHtml(tx)}`).join(' ')}
            </span>
          </div>`).join('');
        const okGo = await askConfirm({
          title: `UPDATE ${changed.length} CHILD ASSET(S) — PREVIEWED`,
          bodyHtml: `<div class="font-mono text-[9px] text-zinc-400 mb-1.5">in ${escapeHtml(whereLabel)} — following the mapping the library already agreed on:</div>
            <div class="flex flex-col gap-1 max-h-56 overflow-y-auto">${lines}</div>`,
          confirmLabel: 'APPLY THE UPDATE',
        });
        if (!okGo) { applyNote.textContent = 'preview refused - nothing written'; return; }
        const res = await withBusy('UPDATING THE CHILDREN…', () => apiCall('/api/slotmap/automap', {
          method: 'POST',
          body: JSON.stringify({ workspaceId: (w || {}).id || '', folder, apply: true }),
        }));
        if (!res || !res.ok) { toast('UPDATE REFUSED', (res && res.error) || 'See the preview.', 'err'); return; }
        await _spBindRefreshAll();
        if (typeof loadTextureList === 'function') { try { await loadTextureList(); } catch {} }
        applyNote.textContent = `last update: ${res.textured || 0} colour(s) textured across ${(res.assets || []).length} asset(s)`;
        toast('CHILDREN UPDATED',
          `${res.textured || 0} colour(s) textured under ${whereLabel}, following the established mapping.`, 'ok');
      } catch (err) {
        toast('UPDATE FAILED', err.message, 'err');
        applyNote.textContent = 'the update refused - see the toast';
      } finally {
        applyBtn.disabled = false;
      }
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
      // (2026.12.17-3) A texture configuration just changed - the one
      // trigger the update-the-unmapped ask fires from.
      window.dispatchEvent(new CustomEvent('db:texconfig', { detail: {
        label: `the texture bindings for ${setScopeLabel(scope)} (cleared)`,
      } }));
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
    // (2026.12.6-4) MODEL GEOMETRY - the strata.geometry.v1 policy per
    // scope. boxes = the strict default (stepped box profiles, prims
    // refused at every authoring door); any = the explicit opening for a
    // genuinely non-STRATA scope.
    host.querySelectorAll('[data-sp-mg]').forEach(b =>
      b.addEventListener('click', async () => {
        try {
          await apiCall('/api/scopes/set', { method: 'POST',
            body: JSON.stringify({ scope, key: 'model_geometry',
                                    value: b.dataset.spMg }) });
          await paintSettingsRail(); await paintSettingsScope(scope);
          toast(b.dataset.spMg === 'any' ? 'SCOPE OPENED' : 'POLICY SET',
                b.dataset.spMg === 'any'
                  ? `model geometry ANY for ${setScopeLabel(scope)} - shaped primitives compile again (a non-STRATA scope)`
                  : `model geometry BOXES ONLY for ${setScopeLabel(scope)} (rule strata.geometry.v1)`, 'ok');
        } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
      }));
    const mgClear = host.querySelector('#sp-mg-clear');
    if (mgClear) mgClear.addEventListener('click', async () => {
      await apiCall('/api/scopes/clear', { method: 'POST',
        body: JSON.stringify({ scope, key: 'model_geometry' }) });
      await paintSettingsRail(); await paintSettingsScope(scope);
      toast('DEFAULT CLEARED', `model geometry for ${setScopeLabel(scope)} inherits again`, 'ok');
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

    /* --- (2026.12.18-2) bank policy clear wiring --- */
    const vfxPClear = host.querySelector('#sp-vfxpolicy-clear');
    if (vfxPClear) vfxPClear.addEventListener('click', async () => {
      await apiCall('/api/scopes/clear', { method: 'POST',
        body: JSON.stringify({ scope, key: 'vfx_policy' }) });
      await paintSettingsRail(); await paintSettingsScope(scope);
      toast('VFX POLICY CLEARED', `${setScopeLabel(scope)} inherits the broader scopes again`, 'ok');
    });
    const sfxPClear = host.querySelector('#sp-sfxpolicy-clear');
    if (sfxPClear) sfxPClear.addEventListener('click', async () => {
      await apiCall('/api/scopes/clear', { method: 'POST',
        body: JSON.stringify({ scope, key: 'sfx_policy' }) });
      await paintSettingsRail(); await paintSettingsScope(scope);
      toast('SFX POLICY CLEARED', `${setScopeLabel(scope)} inherits the broader scopes again`, 'ok');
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

    /* (2026.12.15-1) THE INLINE AI ROUND-TRIPS - every section card gets
     * its paste well, INSIDE the card, addressed to exactly that card's
     * sections at THIS scope. No modal round trips, no cross-card
     * contamination: the preview runs the real applier dry, and apply
     * goes through the same /api/settings/ai/apply as the whole-page
     * door. The chip row (data-set-ai) remains the copy door; the well
     * is the paste half, living where the setting lives. */
    host.querySelectorAll('[data-set-ai]').forEach(chip => {
      const card = chip.closest('.rounded-2xl') || chip.closest('div');
      if (!card || card.querySelector('.ai-paste-mount')) return;
      const secs = (chip.dataset.setAi || '').split(',').map(s => s.trim()).filter(Boolean);
      if (!secs.length) return;
      const mount = document.createElement('div');
      mount.className = 'ai-paste-mount mt-0.5';
      card.appendChild(mount);
      aiPasteWell({
        mount,
        kind: 'settings',
        section: secs[0],
        sections: secs,
        scope: _setSel || 'global',
        hint: 'Copy this card\u2019s prompt, paste the AI\u2019s reply here - a bare value for this card works too - and preview the exact change before it lands.',
        onApplied: async () => {
          await paintSettingsRail();
          if (_setSel !== SET_ENGINE) await paintSettingsScope(_setSel);
          else if (typeof loadSettingsIntoForm === 'function') {
            try { await loadSettingsIntoForm(); } catch {}
          }
        },
      });
    });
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
      icon: 'auto_awesome', multiline: true, lang: 'json', wide: true,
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
        // (2026.12.17-3) A texture configuration just changed - the one
        // trigger the update-the-unmapped ask fires from. The settings
        // AI round can write slotBindings rows; when it did, the ask is
        // the natural "apply what just landed?".
        if (applied.some(a => String(a.section || '').toLowerCase().replace('_', '')
              === 'slotbindings')) {
          window.dispatchEvent(new CustomEvent('db:texconfig', { detail: {
            label: `the texture bindings (${applied.filter(a => String(a.section || '').toLowerCase().replace('_', '') === 'slotbindings').map(a => a.scope || 'global').join(', ')})`,
          } }));
        }
      } else {
        toast('NOTHING APPLIED', refused.length
          ? `every row refused: ${refused[0].error || 'unknown'}`
          : 'that document carried no settings rows', 'warn');
      }
    } catch (err) {
      toast('APPLY REJECTED', err.message, 'err');
      // (2026.12.16-4) The whole-document paste door reports WITH a way
      // back: the center's GO TO SOURCE lands on the scope the round was
      // aimed at, so the corrected response goes straight back in.
      if (window.errorCenter) window.errorCenter.report({
        title: 'SETTINGS APPLY REJECTED',
        detail: err.message + '\n\nNothing was written. Reopen SETTINGS (GO TO SOURCE), use the AI chip on the card you were aiming at, and paste the corrected response there - the per-card well previews before it writes.',
        source: 'settings · whole document' + (_setSel && _setSel !== SET_ENGINE ? ' · scope ' + setScopeLabel(_setSel) : ''),
        surfaceId: 'settings-modal',
        goto: () => { try { openSettingsPage(_setSel === SET_ENGINE ? undefined : _setSel); } catch {} },
      });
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

  /* ==================================================================
   * (2026.12.6-3) THE PREVIEW ENGINES for the settings page.
   *
   * "the display for the style config ... where we're able to have a
   *  dummy preview of the animations" — both halves live here:
   *
   *   THE STYLE PREVIEW — every colour the lock text names, as swatches
   *   and as a small voxel slab drawn in them (shaded faces, the way
   *   the stage lights a stack). An art direction you can SEE.
   *
   *   THE CLIP LAB — a dummy three-bone figure that plays the named
   *   pattern (idle sways, walk steps, attack lunges...). When the asset
   *   on stage actually carries a clip with that name, the lab plays
   *   THE REAL CLIP on the stage instead — the dummy is the sketch, the
   *   stage is the truth. This pairs with the AI round: the prompt
   *   teaches db.settings.v1, the apply writes the lock, the lab shows
   *   what was asked for.
   * ================================================================== */

  /* ---- THE STYLE PREVIEW: colours named in the lock, drawn. ------- */
  function setAiStylePreview(text, host) {
    const cv = (host || document).querySelector('#sp-style-canvas');
    const swHost = (host || document).querySelector('#sp-style-swatches');
    if (!cv) return;
    const hexes = [];
    String(text || '').replace(/#[0-9a-fA-F]{3}\b|#([0-9a-fA-F]{6})\b/g, (m, six) => {
      if (six) hexes.push('#' + six.toLowerCase());
      else {
        // Expand #abc to #aabbcc.
        hexes.push('#' + m.slice(1).split('').map(c => c + c).join('').toLowerCase());
      }
      return m;
    });
    const uniq = [...new Set(hexes)];
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (swHost) {
      swHost.innerHTML = uniq.length
        ? uniq.map(h => `<span class="flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.1] font-mono text-[8px] text-zinc-300" title="${h}">
            <span class="w-2.5 h-2.5 rounded-sm border border-white/20" style="background:${h}"></span>${h}</span>`).join('')
        : '<span class="font-mono text-[8.5px] text-zinc-600 leading-snug">name a colour in the lock (#2d323f base, #ef4444 accent) and it shows here</span>';
    }
    if (!uniq.length) {
      ctx.fillStyle = 'rgba(113,113,122,0.5)';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText('no colours named yet', 8, 24);
      return;
    }
    // A voxel slab: three cubes + a ground line, painted in the named
    // colours with simple face shading (the way the stage reads them).
    const shade = (hex, k) => {
      const n = parseInt(hex.slice(1), 16);
      const r = Math.min(255, Math.round(((n >> 16) & 255) * k));
      const g = Math.min(255, Math.round(((n >> 8) & 255) * k));
      const b = Math.min(255, Math.round((n & 255) * k));
      return `rgb(${r},${g},${b})`;
    };
    const cube = (x, y, s, col) => {
      const w = s, h = s * 0.58;
      ctx.fillStyle = shade(col, 1.18);                 // top
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y - h / 2); ctx.lineTo(x + w, y);
      ctx.lineTo(x + w / 2, y + h / 2); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(col, 0.72);                 // left
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + w / 2, y + h / 2);
      ctx.lineTo(x + w / 2, y + h / 2 + s * 0.62); ctx.lineTo(x, y + s * 0.62);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(col, 0.95);                 // right
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y + h / 2); ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + s * 0.62); ctx.lineTo(x + w / 2, y + h / 2 + s * 0.62);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.strokeRect(x + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
    };
    const cols = [uniq[0], uniq[1] || uniq[0], uniq[2] || uniq[1] || uniq[0]];
    cube(18, 24, 26, cols[0]);
    cube(42, 20, 26, cols[1]);
    cube(66, 26, 26, cols[2]);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(10, 44, 90, 1);
    ctx.fillStyle = 'rgba(228,228,231,0.8)';
    ctx.font = '8px ui-monospace, monospace';
    ctx.fillText(`${uniq.length} colour(s)`, 88, 40);
  }
  window.setAiStylePreview = setAiStylePreview;

  /* ---- THE CLIP LAB: a dummy figure playing the named pattern. ---- */
  const SP_LAB = { clip: null, t0: 0, raf: 0 };

  function spLabPattern(name) {
    const n = String(name || '').toLowerCase();
    if (/idle|breath|stand/.test(n)) return 'idle';
    if (/walk|run|move|patrol/.test(n)) return 'walk';
    if (/attack|slash|swing|hit_2|smash|stab|shoot/.test(n)) return 'attack';
    if (/cast|spell|summon|charge/.test(n)) return 'cast';
    if (/hit|react|hurt|flinch|stagger|block/.test(n)) return 'hurt';
    if (/death|die|despawn|collapse/.test(n)) return 'death';
    if (/spawn|emerge|intro/.test(n)) return 'spawn';
    if (/jump|leap|land/.test(n)) return 'jump';
    return 'idle';
  }

  function spLabDraw(ctx, t, pattern) {
    // A three-bone figure: hips (root), chest, head + two limbs. The
    // pattern moves the joints — this is a SKETCH of the ask, not the
    // real rig; the stage plays the real clip when it has one.
    const W = 132, H = 56;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, ground = H - 8;
    let lean = 0, crouch = 0, armR = 0, armL = 0, headBob = 0, lift = 0;
    const sw = Math.sin, p = t / 1000;
    switch (pattern) {
      case 'idle': lean = sw(p * 1.4) * 3; crouch = 1 + sw(p * 1.4) * 1.2; headBob = sw(p * 1.4) * 1; break;
      case 'walk': { const ph = p * 6; lean = 3; crouch = 1.5 + Math.abs(sw(ph)) * 2;
        armR = sw(ph) * 0.9; armL = -sw(ph) * 0.9; headBob = Math.abs(sw(ph)) * -1.2; break; }
      case 'attack': { const ph = (p % 1.1) / 1.1;
        const wind = ph < 0.35 ? -ph / 0.35 * 0.9 : ph < 0.6 ? (ph - 0.35) / 0.25 * 1.6 - 0.9 : 1.6 - (ph - 0.6) / 0.5 * 1.6;
        armR = wind; lean = wind * 6; lift = ph > 0.35 && ph < 0.6 ? 2 : 0; break; }
      case 'cast': { const ph = (p % 1.6) / 1.6; armR = -1.1 - sw(ph * Math.PI) * 0.5; armL = -1.1 - sw(ph * Math.PI) * 0.5; lean = -2; lift = Math.abs(sw(p * 2)) * 2; break; }
      case 'hurt': { const ph = (p % 0.8) / 0.8; lean = -6 * (1 - ph); crouch = 3 + (1 - ph) * 3; break; }
      case 'death': { const ph = (p % 2) / 2; const k = ph < 0.3 ? ph / 0.3 : 1;
        lean = -14 * k; crouch = 8 * k; armR = k * 0.8; armL = k * 0.6; break; }
      case 'spawn': { const ph = (p % 1.4) / 1.4; lift = (1 - ph) * -10; crouch = (1 - ph) * 6; break; }
      case 'jump': { const ph = (p % 1) / 1; lift = -Math.sin(ph * Math.PI) * 12; armR = -Math.sin(ph * Math.PI) * 1.2; armL = armR; break; }
    }
    const hipY = ground - 22 + crouch + headBob * 0 - lift;
    const chestY = hipY - 12 + headBob;
    const headY = chestY - 7;
    const skin = '#a3e635', bone = '#e4e4e7';
    ctx.strokeStyle = bone; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    // legs
    ctx.beginPath(); ctx.moveTo(cx + lean * 0.4, hipY); ctx.lineTo(cx - 4 + lean * 0.2, ground); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + lean * 0.4, hipY); ctx.lineTo(cx + 4 + lean * 0.2, ground); ctx.stroke();
    // spine
    ctx.beginPath(); ctx.moveTo(cx + lean * 0.4, hipY); ctx.lineTo(cx + lean, chestY); ctx.stroke();
    // arms
    ctx.beginPath(); ctx.moveTo(cx + lean, chestY + 2);
    ctx.lineTo(cx + lean + Math.sin(armR) * 9, chestY + 2 + Math.cos(armR) * 9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + lean, chestY + 2);
    ctx.lineTo(cx + lean + Math.sin(armL) * 9, chestY + 2 + Math.cos(armL) * 9); ctx.stroke();
    // head
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(cx + lean * 1.25, headY, 4.6, 0, Math.PI * 2); ctx.fill();
    // ground line
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(10, ground); ctx.lineTo(W - 10, ground); ctx.stroke();
  }

  function setAiClipLab(clip) {
    SP_LAB.clip = clip || null;
    SP_LAB.t0 = performance.now();
    if (!SP_LAB.raf) SP_LAB.raf = requestAnimationFrame(spLabTick);
    const name = (clip && clip.name || '').trim().toLowerCase();
    const status = document.getElementById('sp-anim-lab-status');
    // The stage is the truth: if the asset on stage carries this clip,
    // play the REAL one there and say so.
    const clips = (state.mesh && state.mesh.ok && state.mesh.animations) || {};
    if (name && clips[name]) {
      try {
        activeClip = name;
        animTime = 0;
        const c = clips[name];
        animDuration = Math.max(0.01, (c && c.duration) || 0);
        isPlaying = true;
        if (typeof updateScrubberUI === 'function') updateScrubberUI();
        if (typeof poseBones === 'function') poseBones();
        if (typeof updatePlayIcon === 'function') updatePlayIcon();
        if (status) status.textContent = `"${clip.name}" — playing the REAL clip on the stage`;
        return;
      } catch {}
    }
    if (status) {
      if (!clip || !name) status.textContent = 'nothing playing';
      else status.textContent = `"${clip.name}" — pattern sketch${clip.desc ? ' of: ' + clip.desc.slice(0, 60) : ''}`;
    }
  }

  function spLabTick(now) {
    const cv = document.getElementById('sp-anim-canvas');
    const modal = document.getElementById('settings-modal');
    const visible = cv && modal && !modal.classList.contains('hidden');
    if (visible && SP_LAB.clip) {
      const ctx = cv.getContext('2d');
      spLabDraw(ctx, now - SP_LAB.t0, spLabPattern(SP_LAB.clip.name));
    }
    SP_LAB.raf = requestAnimationFrame(spLabTick);
  }
  window.setAiClipLab = setAiClipLab;

  /* ==================================================================
   * (2026.12.23-7) GIVE YOUR AI THE KEYS — THE SETUP PROMPT CARD.
   *
   * The operator: "also make sure that the api and the MCP IS WORKING
   * PROPERLY and there's a prompt that I CAN USE TO TELL MY AI SET IT
   * UP. AND STUFF LIKE THAT."
   *
   * That prompt now exists as ONE text (studio/mcp.py's
   * build_setup_prompt, served at GET /api/setup_prompt, mirrored as
   * AI_SETUP_PROMPT.md in the bundle). This card puts its copy button
   * where the technical room already is: the AI PROVIDERS page.
   *
   * 109-settings-providers.js owns everything INSIDE
   * #settings-providers-panel and repaints the panel's innerHTML on
   * every refresh, so a card appended once would be wiped on the next
   * paint. The same hook this file already trusts for the settings
   * modal ("nothing can show the modal without touching its class
   * list") works here: watch the panel's children, and whenever the
   * card is missing, put it back at the bottom. Whatever paints the
   * panel, the card survives.
   * ================================================================== */
  const SP_SETUP_CARD_ID = 'sp-setup-prompt-card';

  function spSetupPromptCardHtml() {
    return `
      <div id="${SP_SETUP_CARD_ID}" class="p-3.5 rounded-2xl border border-violet-300/30 bg-violet-400/[0.05] flex flex-col gap-2.5">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[16px] text-violet-300">key_vertical</span>
          <div class="font-mono text-[11px] font-bold text-white uppercase">GIVE YOUR AI THE KEYS — the setup prompt</div>
          <div class="flex-1"></div>
          <span class="font-mono text-[8.5px] text-zinc-500">GET /api/setup_prompt · same text as AI_SETUP_PROMPT.md</span>
        </div>
        <div class="font-mono text-[9px] text-zinc-400 leading-snug">
          ONE text with everything a fresh AI needs to drive this studio: what the studio is,
          the exact MCP config block (command + args, no env vars), the HTTP doors if it can
          only curl, every tool the MCP server has, how to verify which build it is talking
          to, and the rule to never invent your library. Copy it, paste it into a brand-new
          AI chat, and that chat is set up — it will know to check
          <span class="text-zinc-200">/api/health</span> first and expect the right build stamp.
        </div>
        <div class="flex items-center gap-2">
          <button type="button" id="sp-setup-prompt-copy" class="px-3.5 py-1.5 rounded-full bg-violet-400/[0.12] hover:bg-violet-400/25 border border-violet-400/30 font-mono text-[10px] font-semibold text-violet-200 tactile-btn">COPY THE SETUP PROMPT</button>
          <span class="font-mono text-[8.5px] text-zinc-600">the studio server must be running — the prompt names this machine's real paths</span>
        </div>
      </div>`;
  }

  async function spCopySetupPrompt() {
    if (!requireServer()) return;
    busyOn('FETCHING THE SETUP PROMPT…', 'reading /api/setup_prompt');
    try {
      const r = await apiCall('/api/setup_prompt', {}, true);
      const prompt = r.prompt || '';
      if (!prompt) { toast('NOTHING TO COPY', 'The setup prompt came back empty.', 'warn'); return; }
      await copyTextRobust(prompt);
      copyResultToast('clipboard', 'SETUP PROMPT COPIED',
        `${(r.chars || prompt.length).toLocaleString()} chars (build ${r.build || '?'}) — paste it into a fresh AI chat; it starts by checking the studio's health and build.`);
    } catch (err) {
      toast('SETUP PROMPT FAILED',
        'could not read /api/setup_prompt — ' + err.message, 'err');
    } finally { busyOff(); }
  }

  /* ==================================================================
   * (2026.12.23-8) THE MCP CONFIG CARD + THE ALL-CONFIGURATION STRIP.
   *
   * The operator: "focusing on updating ... the settings too with like
   * all the mcp config and like all the other configuration."
   *
   * The AI PROVIDERS panel had 109's MCP section (the tool list, the
   * client snippets - with /ABSOLUTE/PATH placeholders) and, since
   * 2026.12.23-7, the setup-prompt card. What the operator still could
   * not do FROM SETTINGS was:
   *   - copy THE EXACT mcpServers JSON for THIS machine - the block
   *     whose args name this bundle's real absolute mcp_server.py;
   *   - read the honest status: how many tools (a live count, not a
   *     number someone typed into a template), stdio JSON-RPC, every
   *     call forwarded to THIS studio's HTTP API, studio running first.
   *
   * This card does both, and it never guesses the path: the config
   * block is parsed out of THE ONE SETUP PROMPT (GET /api/setup_prompt,
   * generated by studio/mcp.py's build_setup_prompt from this machine's
   * own files - so its "mcpServers" block IS the truth for this
   * machine). Fallbacks at every step: JSON that will not parse is
   * shown raw; no block at all shows the prompt's MCP section
   * verbatim; no prompt shows an honest failure line. The tool count
   * and the catalogue come from the live registry (GET /api/mcp/info)
   * - always the fetched list's length, never a hardcoded "26", so the
   * day the registry says 30 the card says 30.
   * ================================================================== */
  const SP_MCP_CARD_ID = 'sp-mcp-config-card';
  const SP_MCP = { open: false, tools: null };  // null = not fetched yet; false = the fetch failed

  /** The collapsed catalogue's toggle label. The count is ALWAYS the
   * fetched list's length - a hardcoded tool number would be a lie the
   * day the registry changes. */
  function spMcpToolsLabel() {
    const n = Array.isArray(SP_MCP.tools) ? SP_MCP.tools.length : 0;
    return SP_MCP.open ? 'HIDE THE TOOLS' : String(n) + ' TOOLS — view';
  }

  /** The card skeleton. Static HTML - the async fill (spMcpFillCard)
   * replaces every "reading…" placeholder with the fetched truth. The
   * link-row at the bottom only renders when the round-7 setup-prompt
   * card is actually in the DOM - never a pointer to something that is
   * not there. */
  function spMcpCardHtml() {
    const hasSetupCard = !!document.getElementById(SP_SETUP_CARD_ID);
    return `
      <div id="${SP_MCP_CARD_ID}" class="p-3.5 rounded-2xl border border-sky-400/20 bg-sky-400/[0.03] flex flex-col gap-2.5">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[16px] text-sky-300">hub</span>
          <div class="font-mono text-[11px] font-bold text-white uppercase">THE MCP SERVER — what an agent plugs into</div>
          <div class="flex-1"></div>
          <span class="font-mono text-[8.5px] text-zinc-500">GET /api/mcp/info · GET /api/setup_prompt</span>
        </div>
        <div class="font-mono text-[9px] text-zinc-400 leading-snug" id="sp-mcp-status">reading the live tool registry…</div>
        <div class="flex flex-col gap-1.5">
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[9px] text-zinc-400 uppercase tracking-wider">The config block — this machine\u2019s exact mcpServers JSON</span>
            <div class="flex-1"></div>
            <button type="button" class="px-1.5 py-0.5 rounded-full bg-sky-400/[0.12] hover:bg-sky-400/25 border border-sky-400/30 font-mono text-[8.5px] font-semibold text-sky-200 tactile-btn shrink-0" id="sp-mcp-config-copy" title="Copy exactly what the block shows - this one IS meant to be copied">COPY</button>
          </div>
          <pre id="sp-mcp-config-pre" class="font-mono text-[8.5px] text-zinc-300 bg-black/40 border border-white/[0.08] rounded-lg p-2 overflow-x-auto whitespace-pre leading-snug">reading the setup prompt…</pre>
          <div class="font-mono text-[8px] text-zinc-600 leading-snug" id="sp-mcp-config-note"></div>
        </div>
        <div class="flex flex-col gap-1">
          <button type="button" class="self-start px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" id="sp-mcp-tools-toggle">reading the tool count…</button>
          <div class="hidden flex-col gap-1 max-h-48 overflow-y-auto db-scroll pr-1" id="sp-mcp-tools"></div>
        </div>
        ${hasSetupCard ? `
        <div class="flex items-center gap-1 font-mono text-[8.5px] text-zinc-500 leading-snug">
          <span class="material-symbols-outlined text-[11px] text-zinc-500 shrink-0">arrow_upward</span>
          <span>The full setup prompt (MCP + HTTP + the honesty rules) is one copy away in the card above.</span>
        </div>` : ''}
      </div>`;
  }

  /** The one-liner the server's own setup prompt uses (studio/mcp.py
   * _tool_oneliners): the first sentence, period put back - a purpose
   * cut mid-word is a small lie, and none of these runs long. */
  function spMcpOneLiner(desc) {
    const f = String(desc || '').trim().split('. ')[0].trim();
    return f ? f.replace(/\.+$/, '') + '.' : '';
  }

  /** The setup prompt's MCP section, VERBATIM - the fallback when the
   * mcpServers block cannot be extracted. Runs from its header to the
   * next HOW TO CONNECT header, exactly as the prompt carries it, so
   * even the fallback is the machine's own words. '' when the header is
   * missing (a build that predates the setup prompt). */
  function spMcpMcpSectionVerbatim(txt) {
    const s = String(txt || '');
    const i = s.indexOf('HOW TO CONNECT - MCP');
    if (i < 0) return '';
    const j = s.indexOf('HOW TO CONNECT - HTTP', i);
    return s.slice(i, j < 0 ? s.length : j).trim();
  }

  /** THE CONFIG-BLOCK BUILDER: lift the "mcpServers" JSON object out of
   * the setup prompt text and return it as the exact block to show and
   * copy. Braces are matched with full string/escape awareness, so a
   * path containing braces or quotes cannot fool it. Every failure
   * degrades honestly: clean JSON -> the block re-serialised; JSON that
   * will not parse -> the raw block exactly as the prompt carries it;
   * no block at all -> the MCP section verbatim (or '' so the caller
   * can say it plainly). Nothing is ever invented here. */
  function spMcpExtractConfigBlock(promptText) {
    const txt = String(promptText || '');
    const at = txt.indexOf('"mcpServers"');
    if (at < 0) return { mode: 'section', text: spMcpMcpSectionVerbatim(txt) };
    let start = -1;
    for (let i = at - 1; i >= 0; i--) {
      const ch = txt[i];
      if (ch === '{') { start = i; break; }
      if (ch === '}') break;             // unbalanced above - do not guess
    }
    if (start < 0) return { mode: 'section', text: spMcpMcpSectionVerbatim(txt) };
    let depth = 0, end = -1, inStr = false, esc = false;
    for (let i = start; i < txt.length; i++) {
      const ch = txt[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end < 0) return { mode: 'section', text: spMcpMcpSectionVerbatim(txt) };
    const raw = txt.slice(start, end + 1);
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.mcpServers
          && typeof parsed.mcpServers === 'object') {
        return { mode: 'json', text: JSON.stringify(parsed, null, 2) };
      }
    } catch { /* fall through: show it raw instead of pretending */ }
    return { mode: 'raw', text: raw };
  }

  /** The card's wiring: the small COPY on the config block (copies what
   * the <pre> SHOWS, read at click time so a late fill can never copy a
   * placeholder) and the catalogue's collapsed/open toggle. */
  function spMcpWireCard() {
    const card = document.getElementById(SP_MCP_CARD_ID);
    if (!card) return;
    const copyBtn = card.querySelector('#sp-mcp-config-copy');
    if (copyBtn) copyBtn.addEventListener('click', async () => {
      const pre = document.getElementById('sp-mcp-config-pre');
      const txt = pre ? String(pre.textContent || '').trim() : '';
      if (!pre || pre.dataset.spMcpCopy !== '1' || !txt) {
        toast('NOTHING TO COPY YET', 'The config block has not arrived - give the studio a moment.', 'warn');
        return;
      }
      try {
        await copyTextRobust(txt);
        copyResultToast('clipboard', 'MCP CONFIG COPIED',
          'The exact mcpServers JSON for this machine - paste it into your MCP client and restart it.');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    const tgl = card.querySelector('#sp-mcp-tools-toggle');
    if (tgl) tgl.addEventListener('click', () => {
      SP_MCP.open = !SP_MCP.open;
      const list = document.getElementById('sp-mcp-tools');
      if (list) {
        list.classList.toggle('hidden', !SP_MCP.open);
        list.classList.toggle('flex', SP_MCP.open);
      }
      tgl.textContent = spMcpToolsLabel();
    });
  }

  /** The async fill: the honest status line + the tool catalogue from
   * the live registry, and the config block parsed out of the one
   * setup prompt. Every fetch is guarded (the settings page only
   * exists with the server up, but the card still says so plainly if
   * the registry will not answer), and every list is Array.isArray'd -
   * the 2026.12.23-6 law. If 109 repaints the panel mid-flight, the
   * orphaned fill aborts on its dead card instead of writing into a
   * stranger. */
  async function spMcpFillCard() {
    const card = document.getElementById(SP_MCP_CARD_ID);
    if (!card) return;
    const statusEl = card.querySelector('#sp-mcp-status');
    const pre = card.querySelector('#sp-mcp-config-pre');
    const note = card.querySelector('#sp-mcp-config-note');
    const tgl = card.querySelector('#sp-mcp-tools-toggle');
    const list = card.querySelector('#sp-mcp-tools');
    if (!statusEl || !pre || !note || !tgl || !list) return;

    /* ---- THE HONEST STATUS LINE + THE COLLAPSED TOOL CATALOGUE ---- */
    let tools = false;                       // false = the fetch failed
    try {
      const r = await apiCall('/api/mcp/info', { method: 'GET' }, true);
      tools = Array.isArray(r && r.tools) ? r.tools : [];
    } catch { tools = false; }
    if (!card.isConnected) return;           // wiped mid-fetch - a newer fill owns the card now
    SP_MCP.tools = tools;
    if (tools === false) {
      statusEl.textContent = 'The MCP registry could not be read — the studio did not answer — is the server up? The config block below still shows what the setup prompt last said.';
      tgl.textContent = 'TOOLS — unavailable';
      tgl.disabled = true;
      tgl.classList.add('opacity-40');
      list.innerHTML = '';
    } else {
      const n = tools.length;                // the live count, never a constant
      statusEl.innerHTML = `The studio\u2019s MCP server speaks <span class="text-zinc-100 font-bold">${n} tool${n === 1 ? '' : 's'}</span> (counted from the live registry — never a hardcoded number) over stdio, newline-delimited JSON-RPC 2.0. Every tool call is forwarded to this studio\u2019s HTTP API — <span class="text-zinc-200">the studio server must be running first.</span>`;
      tgl.textContent = spMcpToolsLabel();
      tgl.disabled = false;
      tgl.classList.remove('opacity-40');
      list.innerHTML = tools.map(t => `
        <div class="flex items-start gap-2 px-2 py-1.5 rounded-lg bg-black/30 border border-white/[0.06]">
          <span class="font-mono text-[9.5px] font-bold text-sky-200 shrink-0">${escapeHtml(t.name || '')}</span>
          <span class="font-mono text-[8.5px] text-zinc-500 leading-snug">${escapeHtml(spMcpOneLiner(t.description))}</span>
        </div>`).join('');
    }
    list.classList.toggle('hidden', !SP_MCP.open);
    list.classList.toggle('flex', SP_MCP.open);

    /* ---- THE CONFIG BLOCK, parsed out of THE ONE SETUP PROMPT. The
     *      prompt is generated from this machine's own files, so its
     *      mcpServers block is the exact truth for this machine - the
     *      card never derives a path from the URL or guesses one. */
    let block = null;
    try {
      const r = await apiCall('/api/setup_prompt', {}, true);
      block = spMcpExtractConfigBlock(r && r.prompt);
    } catch (err) {
      block = { mode: 'error', error: (err && err.message) || 'unknown error' };
    }
    if (!card.isConnected) return;
    if (block.mode === 'json') {
      pre.textContent = block.text;
      note.textContent = 'Parsed from the setup prompt\u2019s MCP block: command + args, with this bundle\u2019s real absolute mcp_server.py path - no env vars. Read-only; the COPY button is the door.';
      pre.dataset.spMcpCopy = '1';
    } else if (block.mode === 'raw') {
      pre.textContent = block.text;
      note.textContent = 'The mcpServers block did not parse as JSON - shown exactly as the setup prompt carries it.';
      pre.dataset.spMcpCopy = '1';
    } else if (block.mode === 'section' && block.text) {
      pre.textContent = block.text;
      note.textContent = 'The block could not be extracted - the setup prompt\u2019s MCP section, verbatim.';
      pre.dataset.spMcpCopy = '1';
    } else if (block.mode === 'section') {
      pre.textContent = '';
      note.textContent = 'The setup prompt carries no MCP section - nothing honest to show for this build.';
      delete pre.dataset.spMcpCopy;
    } else {
      pre.textContent = '';
      note.textContent = 'Could not read /api/setup_prompt (' + block.error + '). The config block names this machine\u2019s real paths - retry once the studio answers.';
      delete pre.dataset.spMcpCopy;
    }
  }

  (function wireSetupPromptCard() {
    const host = document.getElementById('settings-providers-panel');
    if (!host) return;
    const ensure = () => {
      if (!document.getElementById(SP_SETUP_CARD_ID)) {
        // (2026.12.23-8) if the MCP card somehow got here first, the
        // setup card still lands ABOVE it - the MCP card's link-row says
        // "the card above", and that must stay true.
        const mcpCard = document.getElementById(SP_MCP_CARD_ID);
        if (mcpCard) mcpCard.insertAdjacentHTML('beforebegin', spSetupPromptCardHtml());
        else host.insertAdjacentHTML('beforeend', spSetupPromptCardHtml());
        const btn = document.getElementById('sp-setup-prompt-copy');
        if (btn) btn.addEventListener('click', spCopySetupPrompt);
      }
      // (2026.12.23-8) THE MCP CONFIG CARD rides the SAME observer - one
      // hook, two cards, no second MutationObserver. Whatever repaints
      // the panel, both survive.
      if (!document.getElementById(SP_MCP_CARD_ID)) {
        host.insertAdjacentHTML('beforeend', spMcpCardHtml());
        spMcpWireCard();
        spMcpFillCard();
      }
    };
    new MutationObserver(ensure).observe(host, { childList: true });
    ensure();
  })();
