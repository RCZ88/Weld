/* =====================================================================
 * DesignBridge Studio - 49-scoped-defaults.js
 * PROJECT DEFAULTS - settings that apply by where an asset lives.
 *
 * A style lock could already say "this is the art direction for village/"
 * and every asset under it inherited it. This card gives the same layering
 * to the settings that used to exist only per asset: texture bindings,
 * block-shape mode and the target voxel budget. Say once, at the folder or
 * the project, what every model there inherits - and see, for the asset
 * actually open, where each effective value came from.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  let scopeDefaultsScope = '';      // which scope the card is editing
  let scopeDefaultsResolved = null; // what the open asset actually gets

  function scopeDefaultChoices() {
    const out = [{ id: '', label: 'ALL', title: 'The studio-wide default' }];
    const w = activeWorkspace();
    if (w) out.push({ id: `prj:${w.id}`, label: 'THIS PROJECT', title: w.name });
    const p = getActiveProject();
    const folder = (p && p.folder) || (w && w.root) || '';
    if (folder) out.push({ id: `dir:${folder}`, label: (folder.split('/').pop() || folder).toUpperCase(), title: `${folder} and below` });
    return out;
  }

  function scopeDefaultLabel(scope) {
    if (!scope) return 'every project';
    if (scope.startsWith('prj:')) {
      const w = (state.workspaces || []).find(x => `prj:${x.id}` === scope);
      return `project ${w ? w.name : '?'}`;
    }
    if (scope.startsWith('dir:')) return `folder ${scope.slice(4)}`;
    return scope;
  }

  async function loadScopedDefaults() {
    const p = getActiveProject();
    try {
      const r = await apiCall('/api/scopes', {
        method: 'POST',
        body: JSON.stringify({ projectId: p ? p.id : '' }),
      });
      if (r && r.ok) {
        state.scopeSettings = r.settings || [];
        scopeDefaultsResolved = r.resolved || null;
      }
    } catch { /* offline: the card simply shows nothing */ }
    renderScopedDefaults();
  }

  function _scopeRowFor(key) {
    return (state.scopeSettings || []).find(s => s.key === key && s.scope === scopeDefaultsScope);
  }

  function renderScopedDefaults() {
    const host = document.getElementById('defaults-body');
    if (!host) return;
    const choices = scopeDefaultChoices();
    const validIds = new Set(choices.map(c => c.id));
    // A dir: scope picked from the dropdown stays valid even though it is
    // not one of the chips - the dropdown is how a deep folder is reached.
    if (!validIds.has(scopeDefaultsScope) && !scopeDefaultsScope.startsWith('dir:')) scopeDefaultsScope = '';
    const editing = scopeDefaultLabel(scopeDefaultsScope);

    // The folder dropdown: every folder in the tree, so defaults can be
    // set on ANY folder, not just the one the open asset happens to live
    // in. Same list the lock card uses, same order.
    const folders = (typeof folderPaths === 'function' ? folderPaths() : [])
      .slice().sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
    const setScopes = new Set((state.scopeSettings || []).map(s => s.scope));
    const dropdown = folders.length
      ? `<select id="defaults-scope-folder" class="px-1.5 py-0.5 rounded-full bg-black/50 border border-white/[0.12] font-mono text-[9.5px] text-zinc-200 focus:outline-none max-w-[13rem]" title="Set defaults on any folder in the tree">
          <option value="">folder…</option>
          ${folders.map(f => `<option value="${escapeHtml(f)}"${scopeDefaultsScope === 'dir:' + f ? ' selected' : ''}>${
            escapeHtml(f)}/${setScopes.has('dir:' + f) ? ' •' : ''}</option>`).join('')}
        </select>`
      : '';

    const chips = choices.map(c => `<button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
      c.id === scopeDefaultsScope ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
    }" data-defaults-scope="${escapeHtml(c.id)}" title="${escapeHtml(c.title || '')}">${escapeHtml(c.label)}</button>`).join('');

    const bindRow = _scopeRowFor('slot_bindings');
    const binds = bindRow ? Object.entries(bindRow.value || {}) : [];
    const bindChips = binds.map(([hx, tex]) => {
      const sw = /^#[0-9A-F]{6}$/i.test(hx)
        ? `<span class="inline-block w-2.5 h-2.5 rounded-sm border border-white/25" style="background:${escapeHtml(hx)}"></span>` : '';
      return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-white/[0.06] border border-white/[0.09] font-mono text-[9.5px] text-zinc-200">${sw}${escapeHtml(hx)}<span class="text-zinc-500">→</span>${escapeHtml(tex)}</span>`;
    }).join(' ');
    const blockRow = _scopeRowFor('blockshape');
    const sizeRow = _scopeRowFor('target_size');
    const styleRow = _scopeRowFor('style');
    const styleVal = (styleRow && styleRow.value) || null;

    // What the open asset actually gets, and from where.
    const p = getActiveProject();
    let inherited = '';
    if (p && scopeDefaultsResolved) {
      const line = (label, key, fmt) => {
        const r = (scopeDefaultsResolved || {})[key] || {};
        if (r.value === null || r.value === '' || r.value === {}) return '';
        return `<div class="flex items-center gap-1.5 min-w-0">
          <span class="text-zinc-500 shrink-0">${label}</span>
          <span class="text-zinc-200 truncate">${fmt(r.value)}</span>
          <span class="font-mono text-[8.5px] text-zinc-600 shrink-0">from ${escapeHtml(r.fromLabel || '?')}</span>
        </div>`;
      };
      inherited = `<div class="mt-2 pt-2 border-t border-white/[0.07] flex flex-col gap-1">
        <div class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">${escapeHtml(p.name)} inherits</div>`
        + line('bindings', 'slot_bindings', v => Object.entries(v || {}).map(([h, t]) => `${h}→${t}`).join(', ') || '—')
        + line('textures from', 'texture_scope', v => v ? String(v) : 'the whole workspace')
        + line('block shape', 'blockshape', v => v && v.on ? 'ON' : 'OFF')
        + line('target size', 'target_size', v => `${v} voxels`)
        + line('style budget', 'style', v => `cx ${v.complexity}/5 · ${v.detail} · ${v.symmetry} · ${v.proportions}`)
        + '</div>';
    }

    host.innerHTML = `
      <div class="flex items-center gap-1.5 flex-wrap">${chips}${dropdown}</div>
      <div class="font-mono text-[9px] text-zinc-600 mt-1.5">editing defaults for ${escapeHtml(editing)}${
        scopeDefaultsScope.startsWith('dir:') ? ' - and everything below it' : ''}</div>
      <div class="mt-1.5 flex flex-col gap-2">
        <div>
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider">texture mapping</span>
            <span class="font-mono text-[8.5px] text-zinc-600">colour → texture, by scope</span>
            <button type="button" class="font-mono text-[9px] text-zinc-500 hover:text-white underline tactile-btn" id="defaults-bind-edit" title="Open the mapping studio: plain-words setup, colour → texture rows, the sourcing folder, and the AI round-trip">MAPPING…</button>
            ${bindRow ? `<button type="button" class="font-mono text-[9px] text-zinc-600 hover:text-red-300 underline tactile-btn" id="defaults-bind-clear">CLEAR</button>` : ''}
          </div>
          <div class="flex flex-wrap gap-1 mt-1">${bindChips || '<span class="font-mono text-[9.5px] text-zinc-600">none set — assets bind their own</span>'}</div>
          <!-- (2026.12.15-3) THE SOURCING SCOPE, one line: which folder's
               textures are offered at all. The picker and its explanation
               live in the bindings studio; the card shows the resolved
               line so the default is visible where it is set. -->
          <div class="font-mono text-[9px] text-zinc-600 mt-0.5">textures offered from: <span class="text-zinc-400" id="defaults-texscope-label">—</span></div>
        </div>
        <div>
          <div class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider mb-1">block-shape default</div>
          <div class="flex items-center gap-1">
            ${[true, false].map(v => `<button type="button" class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
              blockRow && !!blockRow.value.on === v ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
            }" data-defaults-bs="${v}">${v ? 'ON' : 'OFF'}</button>`).join('')}
            ${blockRow ? `<button type="button" class="font-mono text-[9px] text-zinc-600 hover:text-red-300 underline tactile-btn" id="defaults-bs-clear">INHERIT</button>` : '<span class="font-mono text-[9px] text-zinc-600">not set — each asset decides</span>'}
          </div>
        </div>
        <div>
          <div class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider mb-1">target size</div>
          <div class="flex items-center gap-1.5">
            <input id="defaults-size-input" class="flex-1 min-w-0 rounded-lg bg-black/50 border border-white/[0.1] px-2 py-1 font-mono text-[10px] text-zinc-200 focus:ring-0" placeholder="e.g. 24"
              value="${escapeHtml(sizeRow ? String(sizeRow.value) : '')}" spellcheck="false"/>
            <button type="button" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn" id="defaults-size-save">SET</button>
          </div>
        </div>
        <div>
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[9.5px] text-zinc-400 uppercase tracking-wider">style budget</span>
            <span class="font-mono text-[8.5px] text-zinc-600">the shape budget every NEW asset in this scope follows</span>
            ${styleRow ? '<button type="button" class="font-mono text-[9px] text-zinc-600 hover:text-red-300 underline tactile-btn" id="defaults-style-clear">INHERIT</button>' : ''}
          </div>
          <div class="flex flex-wrap items-center gap-1.5 mt-1">
            <span class="font-mono text-[9px] text-zinc-500">cx</span>
            ${[1,2,3,4,5].map(n => `<button type="button" class="px-1.5 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn ${
              (styleVal ? +styleVal.complexity : 3) === n ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
            }" data-defaults-cx="${n}">${n}</button>`).join('')}
            <select id="defaults-style-detail" class="rounded-full bg-black/50 border border-white/[0.12] font-mono text-[9px] text-zinc-200 focus:outline-none">
              ${['low','medium','high'].map(d => `<option value="${d}"${(styleVal ? styleVal.detail : 'medium') === d ? ' selected' : ''}>${d}</option>`).join('')}
            </select>
            <select id="defaults-style-prop" class="rounded-full bg-black/50 border border-white/[0.12] font-mono text-[9px] text-zinc-200 focus:outline-none">
              ${['stubby','even','mixed','lanky'].map(d => `<option value="${d}"${(styleVal ? styleVal.proportions : 'mixed') === d ? ' selected' : ''}>${d}</option>`).join('')}
            </select>
            <button type="button" class="px-2.5 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9px] font-semibold text-zinc-100 tactile-btn" id="defaults-style-save">SET</button>
          </div>
        </div>
      </div>
      ${inherited}`;

    // The sourcing line: the folder whose textures this scope offers
    // (96-texbind.js owns the ladder; the card only reads it).
    const srcLabel = host.querySelector('#defaults-texscope-label');
    if (srcLabel) {
      const v = (typeof texScopeAt === 'function')
        ? texScopeAt(scopeDefaultsScope) : '';
      srcLabel.textContent = v || 'the whole workspace';
    }

    host.querySelectorAll('[data-defaults-scope]').forEach(b =>
      b.addEventListener('click', () => { scopeDefaultsScope = b.dataset.defaultsScope; renderScopedDefaults(); }));
    const scopeDropdown = host.querySelector('#defaults-scope-folder');
    if (scopeDropdown) scopeDropdown.addEventListener('change', () => {
      const f = scopeDropdown.value;
      if (!f) return;
      scopeDefaultsScope = 'dir:' + f;
      renderScopedDefaults();
    });
    const mapBtn = host.querySelector('#defaults-bind-edit');
    if (mapBtn) mapBtn.addEventListener('click', () => {
      // (2026.12.15-3) THE DESIGNED STUDIO (96-texbind.js): plain-words
      // setup, colour + texture rows, the sourcing folder picker, the
      // inline AI round-trip. The old bare-askText door is gone.
      openTexBindModal({
        scope: scopeDefaultsScope,
        onSaved: async () => {
          await loadScopedDefaults(); loadAssetMeta(); renderSlots(); rebuildStage();
        },
      });
    });
    const clearBtn = host.querySelector('#defaults-bind-clear');
    if (clearBtn) clearBtn.addEventListener('click', async () => {
      await apiCall('/api/scopes/clear', {
        method: 'POST', body: JSON.stringify({ scope: scopeDefaultsScope, key: 'slot_bindings' }),
      });
      await loadScopedDefaults(); loadAssetMeta(); renderSlots(); rebuildStage();
      toast('DEFAULTS CLEARED', `bindings for ${editing} removed`, 'ok');
      // (2026.12.17-3) A texture configuration just changed - the one
      // trigger the update-the-unmapped ask fires from.
      window.dispatchEvent(new CustomEvent('db:texconfig', { detail: {
        label: `the texture bindings for ${editing} (cleared)`,
      } }));
    });
    host.querySelectorAll('[data-defaults-bs]').forEach(b =>
      b.addEventListener('click', async () => {
        await apiCall('/api/scopes/set', {
          method: 'POST', body: JSON.stringify({ scope: scopeDefaultsScope, key: 'blockshape',
            value: { on: b.dataset.defaultsBs === 'true' } }),
        });
        await loadScopedDefaults();
        toast('DEFAULT SAVED', `block shape ${b.dataset.defaultsBs === 'true' ? 'ON' : 'OFF'} for ${editing}`, 'ok');
      }));
    const bsClear = host.querySelector('#defaults-bs-clear');
    if (bsClear) bsClear.addEventListener('click', async () => {
      await apiCall('/api/scopes/clear', {
        method: 'POST', body: JSON.stringify({ scope: scopeDefaultsScope, key: 'blockshape' }),
      });
      await loadScopedDefaults();
      toast('DEFAULT CLEARED', `block shape for ${editing} inherits again`, 'ok');
    });
    const saveSize = host.querySelector('#defaults-size-save');
    if (saveSize) saveSize.addEventListener('click', async () => {
      const v = (host.querySelector('#defaults-size-input').value || '').trim();
      try {
        await apiCall('/api/scopes/set', {
          method: 'POST', body: JSON.stringify({ scope: scopeDefaultsScope, key: 'target_size', value: v }),
        });
        await loadScopedDefaults();
        toast('DEFAULT SAVED', `target size ${v || '(cleared)'} for ${editing}`, 'ok');
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });
  }

  /* The card itself is created here and dropped into the setup scroll, so
   * the big index.html stays untouched and the group collector (36) picks
   * it up by id like every other card. */
  (function createDefaultsCard() {
    const host = document.getElementById('setup-scroll');
    if (!host || document.getElementById('defaults-card')) return;
    const card = document.createElement('div');
    card.className = 'p-3 glass-card-item rounded-2xl flex flex-col gap-1.5';
    card.id = 'defaults-card';
    card.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[14px] text-zinc-400">grid_goldenratio</span>
        <span class="font-mono text-[11px] font-bold text-white uppercase tracking-wide">Project defaults</span>
        <span class="font-mono text-[9px] text-zinc-600">mapping &amp; more, by folder &amp; project</span>
      </div>
      <div id="defaults-body" class="flex flex-col gap-1.5"></div>`;
    host.appendChild(card);
  })();
