/* =====================================================================
 * DesignBridge Studio - 96-texbind.js
 * THE TEXTURE BINDINGS STUDIO - the scope bindings door, designed.
 *                                               (2026.12.15-3)
 *
 * "this scope bindings... I don't really understand anything because
 *  like there's defaults for format, okay, color asset. These scope
 *  binding things, I don't understand what that's supposed to do.
 *  Like it's just empty. Like there's some descriptions, but I don't
 *  really understand."
 *
 * The old door was a bare multiline ASK: a title that named the storage
 * key, one line of format instructions, and an empty box. This modal is
 * the same setting with its WORKINGS on the table:
 *
 *   - WHAT IT DOES, in plain words, with a worked example painted in
 *     the studio's own chips (a colour swatch, an arrow, a texture).
 *   - THE BINDINGS AS ROWS: a colour picker per row and a texture
 *     dropdown - no format syntax to remember, no refusal on a typo'd
 *     hex. Rows add and remove with buttons; the JSON is still the
 *     save format, it is just no longer the EDITING format.
 *   - WHERE THE TEXTURES COME FROM: the SOURCING scope picker - which
 *     folder's textures are offered at all (the new texture_scope
 *     scoped setting). "the AI is not going to go blindly with all the
 *  textures in different locations" - neither is the operator.
 *   - THE AI ROUND-TRIP, inline: the same per-section paste well the
 *     settings page carries (copy the prompt for slotBindings at THIS
 *     scope, paste the reply, preview the exact change, apply).
 *
 * One component, two doors: the settings page's card and the right
 * rail's PROJECT DEFAULTS card both open it with their own scope.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* The scope ladder for the sourcing setting, client-side: the most
   * specific of [the scope being edited, its parent folders, global]
   * that sets texture_scope. The server resolves per-asset; this modal
   * edits an arbitrary scope, so the ladder is walked here. */
  function texScopeLadder(scope) {
    const out = [];
    if (scope && scope.startsWith('dir:')) {
      const path = scope.slice(4);
      const segs = path.split('/');
      for (let i = segs.length; i >= 1; i--) {
        out.push('dir:' + segs.slice(0, i).join('/'));
      }
    }
    if (scope && scope.startsWith('prj:')) out.push(scope);
    out.push('');
    return out;
  }

  function texScopeAt(scope) {
    const rows = state.scopeSettings || [];
    for (const sc of texScopeLadder(scope)) {
      const hit = rows.find(r => r.key === 'texture_scope' && r.scope === sc);
      if (hit && hit.value !== null && hit.value !== '' && hit.value !== {}) {
        // (2026.12.16-6) The scope may be a LIST of folders - return it
        // as-is; callers that want one string use texScopeLabel().
        return Array.isArray(hit.value) ? hit.value : String(hit.value || '');
      }
    }
    return '';
  }
  window.texScopeAt = texScopeAt;

  /* The sourcing scope for the asset ON STAGE: the resolved ladder
   * (loadScopedDefaults keeps it fresh for the open project) with a
   * client-side walk of the project's own folder as the fallback. */
  function textureScopeForActive() {
    const res = (typeof scopeDefaultsResolved === 'object')
      ? scopeDefaultsResolved : null;
    const v = res && res.texture_scope && res.texture_scope.value;
    if (v !== null && v !== undefined && v !== '') return v;   // list OR string
    const p = (typeof getActiveProject === 'function') ? getActiveProject() : null;
    if (p && p.folder) {
      const walked = texScopeAt('dir:' + p.folder);
      if (walked) return walked;
    }
    return '';
  }

  /** The scope as a plain label, whatever shape it is. */
  function texScopeLabel(v) {
    if (Array.isArray(v)) return v.length ? v.join(' + ') : 'the whole workspace';
    return v ? String(v) : 'the whole workspace';
  }
  window.texScopeLabel = texScopeLabel;
  window.textureScopeForActive = textureScopeForActive;

  /* Filter a texture list to the sourcing scope: the folder and
   * everything under it. An entry with no folder is kept - the same
   * rule the server's usable_textures() applies to textures that
   * belong to the workspace rather than a folder. */
  function texturesInScope(list) {
    const scope = textureScopeForActive();
    if (!scope) return list || [];
    // (2026.12.16-6) A LIST of folders: a texture is in scope when its
    // folder sits under ANY of them - one catalogue for a batch that
    // spans several folders.
    const wants = (Array.isArray(scope) ? scope : [scope])
      .map(w => String(w || '').replace(/\/+$/, ''))
      .filter(Boolean);
    if (!wants.length) return list || [];
    return (list || []).filter(t => {
      const f = (t && t.folder) || '';
      return !f || wants.some(w => f === w || f.startsWith(w + '/'));
    });
  }
  window.texturesInScope = texturesInScope;

  /** The designed modal. opts: { scope, onSaved } */
  function openTexBindModal(opts) {
    const o = opts || {};
    const scope = o.scope || '';
    const scopeLabel = (typeof scopeDefaultLabel === 'function')
      ? scopeDefaultLabel(scope) : (scope || 'every project');

    // ---- gather -----------------------------------------------------
    const rows = state.scopeSettings || [];
    const bindRow = rows.find(r => r.key === 'slot_bindings' && r.scope === scope);
    let binds = bindRow ? Object.entries(bindRow.value || {}) : [];

    // The modal: built once, rebuilt on every open (same pattern as the
    // export menu and the batch workshop).
    let root = document.getElementById('texbind-modal');
    if (!root) {
      root = document.createElement('div');
      root.id = 'texbind-modal';
      root.className = 'hidden fixed inset-0 z-[410] items-center justify-center bg-black/70 backdrop-blur-md p-6';
      root.innerHTML = `
        <div class="w-full max-w-lg max-h-[90vh] flex flex-col rounded-[24px] bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden">
          <div class="px-5 pt-4 pb-3 border-b border-white/[0.08] flex items-center gap-2.5 shrink-0">
            <div class="w-7 h-7 rounded-lg bg-emerald-400/10 border border-emerald-400/25 flex items-center justify-center text-emerald-300 shrink-0">
              <span class="material-symbols-outlined text-[15px]">texture</span>
            </div>
            <div class="min-w-0 flex-1">
              <div class="font-mono text-xs font-bold text-white uppercase tracking-wide">Texture bindings</div>
              <div class="font-mono text-[9.5px] text-zinc-400 truncate" id="texbind-sub">—</div>
            </div>
            <button class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" id="texbind-close" title="Close (Esc)">
              <span class="material-symbols-outlined text-[14px]">close</span>
            </button>
          </div>
          <div class="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-3" id="texbind-body"
               data-desc-key="texbind-studio"></div>
          <div class="px-5 py-3 border-t border-white/[0.08] flex items-center gap-2 shrink-0">
            <span class="font-mono text-[10px] text-zinc-500" id="texbind-tally"></span>
            <div class="flex-1"></div>
            <button class="px-4 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn" id="texbind-cancel">CANCEL</button>
            <button class="px-4 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold shadow-glow-white tactile-btn" id="texbind-save">SAVE BINDINGS</button>
          </div>
        </div>`;
      document.body.appendChild(root);
      root.addEventListener('click', e => { if (e.target === root) closeTexBind(); });
      root.querySelector('#texbind-close').addEventListener('click', closeTexBind);
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !root.classList.contains('hidden')) closeTexBind();
      });
    }

    function closeTexBind() {
      root.classList.add('hidden');
      root.classList.remove('flex');
    }

    const body = root.querySelector('#texbind-body');
    root.querySelector('#texbind-sub').textContent =
      `defaults for ${scopeLabel}${scope.startsWith('dir:') ? ' - and everything below it' : ''}`;

    // ---- the sourcing picker + the rows + the AI well ---------------
    let textures = [];      // usable textures at the sourcing scope
    let texFolders = [];    // [{path, count}] from texture_scopes()

    async function loadTextures() {
      try {
        const r = await apiCall('/api/textures/usable', {
          method: 'POST', body: JSON.stringify({ scope: texScopeAt(scope) }),
        }, true);
        textures = (r.textures || []).slice().sort((a, b) =>
          String(a.name).localeCompare(String(b.name)));
        texFolders = r.scopes || [];
      } catch { textures = []; texFolders = []; }
      paint();
    }

    function texOptions(sel) {
      const opts = textures.map(t =>
        `<option value="${escapeHtml(t.name)}"${t.name === sel ? ' selected' : ''}>`
        + `${escapeHtml(t.name)}${t.folder ? ' · ' + escapeHtml(t.folder) : ''}</option>`).join('');
      return opts;
    }

    function paint() {
      const srcNow = texScopeAt(scope);
      const srcSel = Array.isArray(srcNow) ? srcNow : (srcNow ? [srcNow] : []);
      const srcLabel = texScopeLabel(srcNow);

      body.innerHTML = `
        <!-- WHAT THIS IS - (2026.12.18-4) hidden at rest: the block below
             is .db-desc, the hover pop (110-descriptions.js) floats it
             while the operator is on this panel, and a right-click locks
             it open. At rest the studio leads with its rows. -->
        <div class="db-desc rounded-xl border border-sky-400/25 bg-sky-400/[0.04] p-3 flex flex-col gap-1.5">
          <div class="font-mono text-[10px] font-bold text-sky-200 uppercase tracking-wide">What this does</div>
          <div class="font-mono text-[9.5px] text-zinc-300 leading-relaxed">
            Every model and prop in <span class="text-zinc-100">${escapeHtml(scopeLabel)}</span> that carries a colour below
            is automatically textured with the texture beside it — the asset's own binding wins per colour, this is the default it starts from.
          </div>
          <div class="flex items-center gap-1.5 flex-wrap mt-0.5">
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-white/[0.06] border border-white/[0.09] font-mono text-[9.5px] text-zinc-200">
              <span class="inline-block w-2.5 h-2.5 rounded-sm border border-white/25" style="background:#8b5a2b"></span>#8B5A2B</span>
            <span class="material-symbols-outlined text-[12px] text-zinc-500">arrow_forward</span>
            <span class="px-1.5 py-0.5 rounded-lg bg-emerald-400/10 border border-emerald-400/25 font-mono text-[9.5px] text-emerald-200">oak_planks</span>
            <span class="font-mono text-[9px] text-zinc-500">— a wooden crate brown that never asks again</span>
          </div>
        </div>

        <!-- WHERE THE TEXTURES COME FROM: the sourcing scope. (2026.12.16-6)
             MULTI-FOLDER: every folder is a toggleable chip - a batch that
             spans STRATA/Textures AND STRATA/Armor/S2/Textures sees both
             catalogues at once. No chips on = the whole workspace.
             (2026.12.17-3) THE LIST IS THE WHOLE TREE NOW: every folder
             with a texture in it OR UNDER IT, ancestors included, each
             with its at-or-under count - "some of the folders are shown
             and some not" is over. -->
        <div class="rounded-xl border border-white/[0.09] bg-white/[0.02] p-3 flex flex-col gap-1.5">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-[14px] text-zinc-400">folder_open</span>
            <span class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">Offer textures from</span>
            <span class="font-mono text-[9px] text-zinc-500">toggle folders - several at once is the point</span>
          </div>
          <div class="flex flex-wrap gap-1.5" id="texbind-src-chips">
            <button class="px-2.5 py-1 rounded-full border font-mono text-[9px] tactile-btn ${srcSel.length === 0 ? 'bg-white/[0.18] text-white border-white/30' : 'bg-black/40 text-zinc-400 border-white/[0.1] hover:bg-white/[0.1]'}" data-tb-src="">THE WHOLE WORKSPACE</button>
            ${texFolders.filter(f => f && f.path).map(f => `
              <button class="px-2.5 py-1 rounded-full border font-mono text-[9px] tactile-btn ${srcSel.includes(f.path) ? 'bg-sky-400/20 text-sky-200 border-sky-400/40' : 'bg-black/40 text-zinc-400 border-white/[0.1] hover:bg-white/[0.1]'}" data-tb-src="${escapeHtml(f.path)}" title="${escapeHtml(f.path)} — ${f.direct || 0} texture(s) directly here, ${f.count} at or under it. Every folder with a texture in it or under it is on this list.">
                ${escapeHtml(f.path)} <span class="opacity-60">${f.count}</span>
              </button>`).join('')}
          </div>
          <div class="flex items-center gap-2">
            <div class="flex-1 font-mono text-[9px] text-zinc-600 leading-snug">
              Every folder with a texture in it or under it is listed · the count is textures at or under the folder ·
              Currently: <span class="text-zinc-400">${escapeHtml(srcLabel)}</span> · ${textures.length} texture(s) offered ·
              the setting layers like everything else (folder beats project beats studio)
            </div>
            <button class="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-100 tactile-btn shrink-0" id="texbind-src-save">SAVE SCOPE</button>
          </div>
        </div>

        <!-- (2026.12.16-6) THE COLOURS ON THE OPEN ASSET, as one-click
             chips. The #1 reason a binding "never applies" is that the
             bound hex is not a colour the model actually wears - and the
             only way to know those colours used to be reading the DSL.
             They are offered HERE, so binding the right colour is a
             click, not a guess. -->
        <div class="rounded-xl border border-white/[0.09] bg-white/[0.02] p-3 flex flex-col gap-1.5">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-[14px] text-zinc-400">palette</span>
            <span class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">Colours on this asset</span>
            <span class="font-mono text-[9px] text-zinc-500">click one to bind it below - the model wears exactly these</span>
          </div>
          <div class="flex flex-wrap gap-1.5" id="texbind-wear"></div>
        </div>

        <!-- THE BINDINGS AS ROWS -->
        <div class="flex flex-col gap-1.5">
          <div class="flex items-center gap-2">
            <span class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">The bindings</span>
            <span class="font-mono text-[9px] text-zinc-600" id="texbind-row-count"></span>
            <div class="flex-1"></div>
            <button class="px-2.5 py-1 rounded-full bg-sky-400/10 hover:bg-sky-400/20 border border-sky-400/25 font-mono text-[9.5px] font-semibold text-sky-200 tactile-btn" id="texbind-add">+ ADD A BINDING</button>
          </div>
          <div class="flex flex-col gap-1.5" id="texbind-rows"></div>
          ${!binds.length ? `<div class="px-2.5 py-2.5 rounded-xl bg-black/30 border border-dashed border-white/[0.09] font-mono text-[9.5px] text-zinc-500 text-center leading-relaxed">
            Nothing set yet — assets under this scope bind their own textures.<br/>Add a binding to give them a starting point.</div>` : ''}
        </div>

        <!-- THE AI ROUND-TRIP, inline (92-ai-paste.js) -->
        <div class="ai-paste-mount flex flex-col gap-1.5"></div>`;

      const rowsHost = body.querySelector('#texbind-rows');
      const paintRows = () => {
        rowsHost.innerHTML = binds.map(([hx, tex], i) => `
          <div class="flex items-center gap-2" data-tb-row="${i}">
            <input type="color" class="w-8 h-8 rounded-lg bg-black/50 border border-white/[0.12] cursor-pointer shrink-0 p-0.5" value="${/^#[0-9A-Fa-f]{6}$/.test(hx) ? escapeHtml(hx) : '#888888'}" data-tb-color="${i}" title="The colour the model carries"/>
            <input class="w-24 shrink-0 bg-black/50 border border-white/[0.1] rounded-lg px-2 py-1.5 font-mono text-[10px] text-zinc-100 uppercase" value="${escapeHtml(hx)}" data-tb-hex="${i}" spellcheck="false" title="The colour, as #RRGGBB"/>
            <span class="material-symbols-outlined text-[13px] text-zinc-600 shrink-0">arrow_forward</span>
            <select class="flex-1 min-w-0 bg-black/50 border border-white/[0.12] rounded-lg px-2 py-1.5 font-mono text-[10px] text-zinc-200 focus:outline-none" data-tb-tex="${i}">
              <option value="">— flat colour, no texture —</option>
              ${texOptions(tex)}
            </select>
            <button class="w-6 h-6 shrink-0 rounded-md bg-red-500/15 hover:bg-red-500/35 text-red-300 flex items-center justify-center tactile-btn" data-tb-del="${i}" title="Remove this binding">
              <span class="material-symbols-outlined text-[13px]">close</span>
            </button>
          </div>`).join('');
        body.querySelector('#texbind-row-count').textContent =
          binds.length ? `${binds.length} binding(s)` : '';
        rowsHost.querySelectorAll('[data-tb-color]').forEach(el =>
          el.addEventListener('input', () => {
            const i = +el.dataset.tbColor;
            binds[i][0] = el.value.toUpperCase();
            const hex = rowsHost.querySelector(`[data-tb-hex="${i}"]`);
            if (hex) hex.value = binds[i][0];
          }));
        rowsHost.querySelectorAll('[data-tb-hex]').forEach(el =>
          el.addEventListener('input', () => {
            const i = +el.dataset.tbHex;
            const v = el.value.trim().toUpperCase();
            if (/^#[0-9A-F]{6}$/.test(v)) {
              binds[i][0] = v;
              const c = rowsHost.querySelector(`[data-tb-color="${i}"]`);
              if (c) c.value = v;
            }
          }));
        rowsHost.querySelectorAll('[data-tb-tex]').forEach(el =>
          el.addEventListener('change', () => { binds[+el.dataset.tbTex][1] = el.value; }));
        rowsHost.querySelectorAll('[data-tb-del]').forEach(el =>
          el.addEventListener('click', () => {
            binds.splice(+el.dataset.tbDel, 1);
            paintRows();
          }));
      };
      paintRows();

      body.querySelector('#texbind-add').addEventListener('click', () => {
        binds.push(['#8B5A2B', '']);
        paintRows();
        const last = rowsHost.querySelector(`[data-tb-row="${binds.length - 1}"] input[type="color"]`);
        if (last) last.focus();
      });

      // The worn-colour chips: the asset on stage's own colours, straight
      // from the slots payload (hex + palette name + box count).
      const wearHost = body.querySelector('#texbind-wear');
      if (wearHost) {
        const worn = ((typeof state !== 'undefined' && state.slotInfo
                       && state.slotInfo.slots) || []).slice(0, 12);
        wearHost.innerHTML = worn.length
          ? worn.map(sl => `
            <button class="flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/40 hover:bg-white/[0.12] border border-white/[0.1] font-mono text-[9.5px] text-zinc-200 tactile-btn" data-tb-wear="${escapeHtml(sl.hex)}" title="Bind ${escapeHtml(sl.hex)} - ${escapeHtml(sl.name || 'this colour')} (${sl.count} box/es on the asset)">
              <span class="w-3 h-3 rounded-sm border border-white/25" style="background:${escapeHtml(sl.hex)}"></span>
              ${escapeHtml(sl.hex)}<span class="text-zinc-500">×${sl.count}</span>
            </button>`).join('')
          : '<span class="font-mono text-[9px] text-zinc-600">no model on stage, or it has no colours yet - the chips appear when a modelled asset is open</span>';
        wearHost.querySelectorAll('[data-tb-wear]').forEach(ch =>
          ch.addEventListener('click', () => {
            const hx = ch.dataset.tbWear.toUpperCase();
            const hit = binds.findIndex(b => b[0].toUpperCase() === hx);
            if (hit >= 0) {
              toast('ALREADY BOUND', `${hx} is in the list below`, 'ok');
              const row = rowsHost.querySelector(`[data-tb-row="${hit}"]`);
              if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
              return;
            }
            binds.push([hx, '']);
            paintRows();
            const last = rowsHost.querySelector(`[data-tb-row="${binds.length - 1}"]`);
            if (last) last.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }));
      }

      // (2026.12.16-6) The sourcing scope is a MULTI-FOLDER LIST: chips
      // toggle folders in and out of the selection; SAVE writes the list.
      let srcPicked = srcSel.slice();
      body.querySelectorAll('[data-tb-src]').forEach(ch =>
        ch.addEventListener('click', () => {
          const v = ch.dataset.tbSrc || '';
          if (!v) srcPicked = [];                       // the whole workspace
          else {
            const i = srcPicked.indexOf(v);
            if (i >= 0) srcPicked.splice(i, 1);
            else srcPicked.push(v);
          }
          // repaint chip states in place (no full repaint: paint() would
          // rebuild the DOM out from under this handler's siblings)
          body.querySelectorAll('[data-tb-src]').forEach(c2 => {
            const on = c2.dataset.tbSrc
              ? srcPicked.includes(c2.dataset.tbSrc)
              : srcPicked.length === 0;
            c2.className = `px-2.5 py-1 rounded-full border font-mono text-[9px] tactile-btn ${
              on ? (c2.dataset.tbSrc ? 'bg-sky-400/20 text-sky-200 border-sky-400/40'
                                    : 'bg-white/[0.18] text-white border-white/30')
                 : 'bg-black/40 text-zinc-400 border-white/[0.1] hover:bg-white/[0.1]'}`;
          });
        }));
      body.querySelector('#texbind-src-save').addEventListener('click', async () => {
        try {
          await apiCall('/api/scopes/set', {
            method: 'POST',
            body: JSON.stringify({ scope, key: 'texture_scope', value: srcPicked }),
          });
          if (typeof loadScopedDefaults === 'function') await loadScopedDefaults();
          toast('TEXTURE SOURCING SET',
            srcPicked.length
              ? `${scopeLabel} now offers textures from ${srcPicked.join(' + ')} (and below).`
              : `${scopeLabel} now offers textures from the whole workspace.`, 'ok');
          await loadTextures();
          // (2026.12.17-3) A texture configuration just changed - the one
          // trigger the update-the-unmapped ask fires from.
          window.dispatchEvent(new CustomEvent('db:texconfig', { detail: {
            label: `the texture sourcing for ${scopeLabel}`,
          } }));
          if (typeof o.onSaved === 'function') { try { await o.onSaved(); } catch {} }
        } catch (err) { toast('COULD NOT SET THE SCOPE', err.message, 'err'); }
      });

      root.querySelector('#texbind-tally').textContent =
        `${binds.length} binding(s) for ${scopeLabel}`;

      // The inline AI round-trip for THIS section at THIS scope.
      if (typeof aiPasteWell === 'function') {
        aiPasteWell({
          mount: body.querySelector('.ai-paste-mount'),
          kind: 'settings',
          section: 'slotBindings',
          sections: ['slotBindings'],
          scope,
          hint: 'Copy the prompt for this card (it teaches db.settings.v1 slotBindings and carries the current bindings), paste the AI\u2019s reply, preview, apply.',
          onApplied: async () => {
            // Re-read what just landed and repaint the rows from it.
            try {
              const rows2 = state.scopeSettings || [];
              const br = rows2.find(r => r.key === 'slot_bindings' && r.scope === scope);
              binds = br ? Object.entries(br.value || {}) : [];
            } catch {}
            paintRows();
            root.querySelector('#texbind-tally').textContent =
              `${binds.length} binding(s) for ${scopeLabel}`;
            // (2026.12.17-3) The AI round wrote a texture configuration -
            // the one trigger the update-the-unmapped ask fires from.
            window.dispatchEvent(new CustomEvent('db:texconfig', { detail: {
              label: `the texture bindings for ${scopeLabel} (AI round)`,
            } }));
            if (typeof o.onSaved === 'function') { try { await o.onSaved(); } catch {} }
          },
        });
      }
    }

    root.querySelector('#texbind-save').addEventListener('click', async () => {
      const value = {};
      binds.forEach(([hx, tex]) => {
        const h = String(hx).trim().toUpperCase();
        if (/^#[0-9A-F]{6}$/.test(h) && String(tex || '').trim()) value[h] = String(tex).trim();
      });
      try {
        await apiCall('/api/scopes/set', {
          method: 'POST',
          body: JSON.stringify({ scope, key: 'slot_bindings', value }),
        });
        if (typeof loadScopedDefaults === 'function') await loadScopedDefaults();
        if (typeof loadAssetMeta === 'function') { try { await loadAssetMeta(); } catch {} }
        if (typeof renderSlots === 'function') { try { renderSlots(); } catch {} }
        if (typeof rebuildStage === 'function') { try { rebuildStage(); } catch {} }
        toast('BINDINGS SAVED',
          `${Object.keys(value).length} binding(s) for ${scopeLabel}`, 'ok');
        // (2026.12.17-3) A texture configuration just changed - the ONE
        // trigger the update-the-unmapped ask fires from. Dispatched
        // before the modal closes so the ask reads as the consequence of
        // THIS save.
        window.dispatchEvent(new CustomEvent('db:texconfig', { detail: {
          label: `the texture bindings for ${scopeLabel}`,
        } }));
        closeTexBind();
        if (typeof o.onSaved === 'function') { try { await o.onSaved(); } catch {} }
      } catch (err) { toast('SAVE FAILED', err.message, 'err'); }
    });

    root.querySelector('#texbind-cancel').addEventListener('click', closeTexBind);

    root.classList.remove('hidden');
    root.classList.add('flex');
    loadTextures();
  }
  window.openTexBindModal = openTexBindModal;
