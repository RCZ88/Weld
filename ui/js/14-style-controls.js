/* =====================================================================
 * DesignBridge Studio - 14-style-controls.js
 * Style controls + scoped style locks (art direction).
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * SHAPE CONTROLS
   * A declared budget on how elaborate and how varied an asset may be.
   * The numbers go into the prompt as hard limits and the server
   * re-measures the compiled result against them, so these are binding
   * rather than decorative. Stored per asset.
   * ===================================================================== */
  const STYLE_DEFAULT = {
    complexity: 3, symmetry: 'none', proportions: 'mixed', detail: 'medium', enforce: true,
  };
  const CX_HINT = {
    model: {
      1: 'Up to 6 boxes total, 2 per bone — a bold, readable silhouette.',
      2: 'Up to 12 boxes, 3 per bone — simple shapes with a little articulation.',
      3: 'Up to 24 boxes, 5 per bone — the usual mob: clear forms, some detail.',
      4: 'Up to 40 boxes, 8 per bone — elaborate armour, greebles, layered plates.',
      5: 'Up to 80 boxes, 14 per bone — a boss. Expensive to render and to edit.',
    },
    prop: {
      1: 'A single solid.', 2: 'Two solids.', 3: 'Three solids, two extra profiles.',
      4: 'Five solids — handles, spouts, feet.', 5: 'Eight solids — an assembly.',
    },
    texture: {
      1: 'Up to 3 layers — flat colour and one pattern.',
      2: 'Up to 4 layers.', 3: 'Up to 6 layers — the usual block texture.',
      4: 'Up to 9 layers — rich surface.', 5: 'Up to 14 layers — very busy.',
    },
  };
  const PROP_HINT = {
    cubic: 'Every box stays chunky — at most 2:1 long-to-short. No plates or rods.',
    mixed: 'Boxes may be slab-like or elongated up to 4:1. The usual choice.',
    elongated: 'No limit on proportions — thin plates, long rods, wide slabs allowed.',
  };

  function activeStyle() {
    const p = getActiveProject();
    if (!p) return { ...STYLE_DEFAULT };
    state.styles = state.styles || {};
    if (!state.styles[p.id]) state.styles[p.id] = { ...STYLE_DEFAULT };
    return state.styles[p.id];
  }

  function renderStyleControls() {
    const p = getActiveProject();
    const card = document.getElementById('shape-card');
    if (!p) { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');
    const s = activeStyle();

    document.getElementById('style-complexity').value = String(s.complexity);
    document.getElementById('style-complexity-label').textContent = `${s.complexity} / 5`;
    document.getElementById('style-complexity-hint').textContent =
      (CX_HINT[p.track] || CX_HINT.model)[s.complexity] || '';
    document.getElementById('style-enforce').checked = !!s.enforce;

    const isShape = p.track !== 'texture';
    document.getElementById('style-prop-hint').textContent = isShape
      ? PROP_HINT[s.proportions]
      : 'Proportions and symmetry apply to models and props, not textures.';

    const mark = (sel, attr, val) => document.querySelectorAll(sel).forEach(b => {
      const on = b.dataset[attr] === val;
      b.className = b.className.replace(/\s*(bg-white\/20|text-white|font-bold|text-zinc-400|font-medium)/g, '');
      b.className += on ? ' bg-white/20 text-white font-bold' : ' text-zinc-400 font-medium';
      b.disabled = !isShape && (attr === 'prop' || attr === 'sym');
      b.style.opacity = b.disabled ? '0.35' : '';
    });
    mark('.style-prop', 'prop', s.proportions);
    mark('.style-sym', 'sym', s.symmetry);
    mark('.style-detail', 'detail', s.detail);

    const bits = [`complexity ${s.complexity}/5`];
    if (isShape) {
      bits.push(`${s.proportions} proportions`);
      if (s.symmetry !== 'none') bits.push(s.symmetry);
    }
    bits.push(`${s.detail} detail`);
    document.getElementById('style-summary').textContent =
      (s.enforce ? 'Enforced after every compile — ' : 'Not enforced (prompt guidance only) — ') + bits.join(' · ') + '.';
  }

  /* --- STYLE SPEC, RENDERED --------------------------------------------
   * The JSON reply is the source of truth; this turns it into a palette,
   * a row of budget pills, and readable prose instead of leaving it as a
   * wall of braces. When there is no parsed spec (older workspaces, or a
   * hand-written lock) the same fields are recovered from the lock text,
   * so the card is useful even before anyone applies JSON.
   * ------------------------------------------------------------------- */
  const SPEC_KNOWN_KEYS = new Set([
    'name', 'palette', 'complexity', 'symmetry', 'proportions', 'detail',
    'rules', 'notes', 'surface', 'silhouette', 'materials', 'forbid',
  ]);

  function specValue(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return v.map(specValue).join('; ');
    try { return JSON.stringify(v); } catch { return String(v); }
  }

  function parseSpecFromLock(text) {
    const spec = {};
    if (!text) return spec;

    const palLine = text.match(/^Palette:\s*(.+)$/im);
    if (palLine) {
      const palette = {};
      const re = /([A-Za-z0-9_\- ]+?)\s+(#[0-9a-fA-F]{3,8})/g;
      let m;
      while ((m = re.exec(palLine[1]))) {
        const role = m[1].trim().replace(/^[,;]\s*/, '');
        if (role) palette[role] = m[2];
      }
      if (Object.keys(palette).length) spec.palette = palette;
    }

    const grab = label => {
      const m = text.match(new RegExp('^' + label + ':\\s*(.+)$', 'im'));
      return m ? m[1].trim() : '';
    };
    const detail = grab('Detail');
    if (detail) spec.detail = { level: '', notes: detail };
    const surface = grab('Surface'); if (surface) spec.surface = surface;
    const silhouette = grab('Silhouette'); if (silhouette) spec.silhouette = silhouette;
    const materials = grab('Materials'); if (materials) spec.materials = materials;
    const notes = grab('Notes'); if (notes) spec.notes = notes;
    spec.forbid = [...text.matchAll(/^Never:\s*(.+)$/gim)].map(m => m[1].trim());

    // Top-level, unlabelled lines are the rule list. Indented lines belong to
    // "Additional direction" and are shown as extras instead.
    const labelled = /^(Palette|Detail|Surface|Silhouette|Materials|Never|Notes|Additional direction)\s*:/i;
    spec.rules = text.split('\n')
      .filter(l => l && !/^\s/.test(l))
      .map(l => l.trim())
      .filter(l => l && !labelled.test(l) && !/^Use these and no others\.?$/i.test(l));
    return spec;
  }

  function renderStyleSpec() {
    const card = document.getElementById('style-spec-card');
    if (!card) return;
    const stored = state.settings.styleSpec;
    const storedSpec = stored && typeof stored === 'object' && Object.keys(stored).length ? stored : null;
    const spec = storedSpec || parseSpecFromLock(state.settings.styleLock || '');
    const has = Object.keys(spec).length > 0;

    document.getElementById('style-spec-name').textContent =
      spec.name ? String(spec.name) : (has ? 'parsed from lock' : '—');
    const emptyEl = document.getElementById('style-spec-empty');
    const bodyEl = document.getElementById('style-spec-body');
    emptyEl.classList.toggle('hidden', has);
    emptyEl.classList.toggle('flex', !has);
    bodyEl.classList.toggle('hidden', !has);
    document.getElementById('style-spec-clear').classList.toggle('hidden', !storedSpec);
    if (!has) return;

    // Palette — one tactile swatch per role.
    const pal = spec.palette && typeof spec.palette === 'object' ? spec.palette : {};
    const roles = Object.keys(pal);
    document.getElementById('style-spec-palette-wrap').classList.toggle('hidden', !roles.length);
    document.getElementById('style-spec-palette').innerHTML = roles.map(role => {
      const val = String(pal[role] ?? '').trim();
      const valid = /^#[0-9a-fA-F]{3,8}$/.test(val);
      return `<div class="flex items-center gap-2 p-1.5 rounded-xl recessed-well min-w-0" title="${escapeHtml(role)} ${escapeHtml(val)}">
        <span class="w-7 h-7 rounded-lg border border-white/20 shrink-0" style="background:${valid ? escapeHtml(val) : 'rgba(255,255,255,0.05)'}; box-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 2px 6px rgba(0,0,0,0.45)"></span>
        <div class="flex flex-col min-w-0">
          <span class="font-mono text-[10px] text-zinc-200 truncate">${escapeHtml(role)}</span>
          <span class="font-mono text-[9.5px] ${valid ? 'text-zinc-500' : 'text-amber-300'}">${escapeHtml(val || '—')}</span>
        </div>
      </div>`;
    }).join('');

    // Settings — the same budgets the Shape Controls drive, shown as pills.
    const st = activeStyle();
    const cx = Number(spec.complexity) || st.complexity;
    const detRaw = spec.detail && typeof spec.detail === 'object' ? spec.detail.level : spec.detail;
    const det = String(detRaw || st.detail || '').toUpperCase();
    const sym = String(spec.symmetry || st.symmetry || '').toUpperCase();
    const prop = String(spec.proportions || st.proportions || '').toUpperCase();
    const pills = [
      ['speed', `COMPLEXITY ${cx}/5`],
      ['texture', `DETAIL ${det}`],
      ['flip', `SYMMETRY ${sym}`],
      ['aspect_ratio', `PROPORTIONS ${prop}`],
    ];
    const setEl = document.getElementById('style-spec-settings');
    setEl.innerHTML = pills.map(([icon, label]) =>
      `<span class="flex items-center gap-1 px-2 py-1 rounded-full recessed-well font-mono text-[9.5px] text-zinc-300">
        <span class="material-symbols-outlined text-[11px] text-zinc-500">${icon}</span>${escapeHtml(label)}
      </span>`).join('');
    setEl.classList.remove('hidden');

    // Prose — the half of a spec that is not a colour.
    const blocks = [];
    const prose = (label, text) => {
      const t = specValue(text).trim();
      if (!t) return;
      blocks.push(`<div class="flex flex-col gap-1 p-2 rounded-xl recessed-well">
        <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">${escapeHtml(label)}</span>
        <p class="font-mono text-[10.5px] text-zinc-300 leading-relaxed">${escapeHtml(t)}</p>
      </div>`);
    };
    prose('SURFACE', spec.surface);
    prose('SILHOUETTE', spec.silhouette);
    prose('MATERIALS', spec.materials);
    prose('DETAIL NOTES', spec.detail && typeof spec.detail === 'object' ? spec.detail.notes : '');
    prose('NOTES', spec.notes);
    document.getElementById('style-spec-prose').innerHTML = blocks.join('');

    // Rules and hard bans.
    const rules = Array.isArray(spec.rules) ? spec.rules : (spec.rules ? [spec.rules] : []);
    document.getElementById('style-spec-rules-wrap').classList.toggle('hidden', !rules.length);
    document.getElementById('style-spec-rules').innerHTML = rules.map(r =>
      `<div class="flex items-start gap-1.5">
        <span class="mt-[5px] w-1 h-1 rounded-full bg-amber-400 shrink-0"></span>
        <span class="font-mono text-[10px] text-zinc-300 leading-relaxed">${escapeHtml(specValue(r))}</span>
      </div>`).join('');

    const forbid = Array.isArray(spec.forbid) ? spec.forbid : (spec.forbid ? [spec.forbid] : []);
    document.getElementById('style-spec-forbid-wrap').classList.toggle('hidden', !forbid.length);
    document.getElementById('style-spec-forbid').innerHTML = forbid.map(f =>
      `<div class="flex items-start gap-1.5">
        <span class="mt-[5px] w-1 h-1 rounded-full bg-red-400 shrink-0"></span>
        <span class="font-mono text-[10px] text-red-200/80 leading-relaxed">${escapeHtml(specValue(f))}</span>
      </div>`).join('');

    // Anything the schema did not anticipate, kept visible rather than lost.
    const extras = Object.entries(spec).filter(([k]) => !SPEC_KNOWN_KEYS.has(k));
    document.getElementById('style-spec-extra-wrap').classList.toggle('hidden', !extras.length);
    document.getElementById('style-spec-extra').innerHTML = extras.map(([k, v]) =>
      `<div class="p-2 rounded-xl recessed-well font-mono text-[9.5px] leading-relaxed">
        <span class="text-zinc-500">${escapeHtml(k)}:</span>
        <span class="text-zinc-300">${escapeHtml(specValue(v))}</span>
      </div>`).join('');

    mountStyleSpecWells(spec);
  }

  /* ------------------------------------------------------------------ *
   * (2026.12.15-1) THE SECTION WELLS - each block of the spec display
   * carries its own AI round-trip, addressed to exactly that section.
   * The prompt teaches only the section's schema and carries its current
   * values; the pasted answer is MERGED into the spec the studio holds
   * and the lock is re-derived from the merged whole, so a palette round
   * can never clobber the rules and a rules round can never reset the
   * colours. This is the paste living IN the configuration UI, per
   * section - not one all-or-nothing door somewhere else.
   * ------------------------------------------------------------------ */
  function styleSpecCommit(r, mergedSpec) {
    if (r.lock) lockEl.value = r.lock;
    state.settings.styleSpec = mergedSpec && typeof mergedSpec === 'object'
      ? mergedSpec : state.settings.styleSpec;
    syncSettings({ styleSpec: state.settings.styleSpec }, true);
    pushLock(true);
    renderStyleSpec();
    if (r.style && Object.keys(r.style).length) return setStyle(r.style);
    return Promise.resolve();
  }

  function mountStyleSpecWells(spec) {
    if (typeof aiPasteWell !== 'function') return;
    // A section whose block is not in the spec yet must STILL have its
    // door - a fresh style has no palette block, and "no palette" is
    // exactly when the palette round is needed. Hidden blocks' wells
    // land in a card footer so the doors always exist.
    let footer = document.getElementById('style-spec-wells');
    if (!footer) {
      footer = document.createElement('div');
      footer.id = 'style-spec-wells';
      footer.className = 'flex flex-col gap-1.5 mt-1';
      const bodyEl = document.getElementById('style-spec-body');
      const card = document.getElementById('style-spec-card');
      (bodyEl && !bodyEl.classList.contains('hidden') ? bodyEl : card).appendChild(footer);
    }
    const mounts = [
      ['style-spec-palette-wrap', 'palette', 'colour palette',
        'what this style\u2019s colours should become - roles stay free-form'],
      ['style-spec-settings', 'budget', 'shape budget',
        'how complex, symmetrical, proportioned and detailed the assets should be'],
      ['style-spec-rules-wrap', 'prose', 'rules & art direction',
        'the words half - surface, silhouette, materials, rules, bans, notes'],
    ];
    // clear stale mounts: renderStyleSpec repaints the wraps each pass
    footer.innerHTML = '';
    mounts.forEach(([wrapId, section, label, hint]) => {
      const wrap = document.getElementById(wrapId);
      const visible = wrap && !wrap.classList.contains('hidden');
      let mount;
      if (visible) {
        mount = wrap.querySelector(':scope > .ai-paste-mount');
        if (!mount) {
          mount = document.createElement('div');
          mount.className = 'ai-paste-mount';
          wrap.appendChild(mount);
        }
      } else {
        mount = document.createElement('div');
        mount.className = 'ai-paste-mount';
        footer.appendChild(mount);
      }
      aiPasteWell({
        mount,
        kind: 'stylespec',
        section,
        label,
        hint,
        briefPlaceholder: `art direction for ${label} only (optional)`,
        getCurrent: () => aiSpecSectionFields(section, spec),
        commit: styleSpecCommit,
      });
    });
  }

  document.getElementById('style-spec-clear').addEventListener('click', () => {
    state.settings.styleSpec = {};
    syncSettings({ styleSpec: {} }, true);
    renderStyleSpec();
    toast('STYLE SPEC CLEARED', 'The lock text is kept — paste JSON again to rebuild it', 'warn');
  });

  /* --- STYLE LOCK ------------------------------------------------------
   * Standing art direction, shared by every asset and sent with every
   * prompt. Deliberately repeated each round rather than stated once: a
   * compiler error catches bad syntax, but nothing catches "wrong palette"
   * or "doesn't match the other forty mobs". Silent failures need
   * restating; loud ones don't. It also keeps each prompt self-contained,
   * so a round pasted into a fresh chat still comes back on-style.
   * ------------------------------------------------------------------- */
  const lockEl = document.getElementById('lock-text');
  const lockState = document.getElementById('lock-state');
  let lockTimer = null;

  /* The lock used to be one global string, so a workspace holding two art
   * directions could only have one of them. A lock now has a SCOPE - every
   * project, this project, or this folder and below - and the ones covering
   * an asset layer general to specific, the same inheritance the region
   * palettes use. */
  let lockScope = '';          // which scope the textarea is editing

  /* Which scopes exist. The lock card used to offer exactly three chips -
   * ALL, THIS PROJECT and "THIS FOLDER" - where THIS FOLDER was the
   * ACTIVE ASSET's folder and nothing said which one that was. Styling
   * "the folder" without being able to pick the folder is how the wrong
   * art direction ends up on the wrong set. Every folder in the tree is
   * selectable now, the chip carries its actual name, and a target line
   * under the row says exactly what is being edited. */
  function lockScopeChoices() {
    const out = [{ id: '', label: 'ALL', title: 'Applies to every project' }];
    const w = activeWorkspace();
    if (w) out.push({ id: `prj:${w.id}`, label: 'THIS PROJECT', title: `Only ${w.name}` });
    return out;
  }

  function lockScopeLabel(id) {
    if (!id) return 'every project (the studio-wide lock)';
    if (id.startsWith('prj:')) {
      const w = (state.workspaces || []).find(x => `prj:${x.id}` === id);
      return `the project ${w ? w.name : '?'}`;
    }
    if (id.startsWith('dir:')) return `the folder ${id.slice(4)}/ and everything below it`;
    return id;
  }

  function renderLockScope() {
    const row = document.getElementById('lock-scope-row');
    if (!row) return;
    const choices = lockScopeChoices();
    if (!choices.some(c => c.id === lockScope) && !lockScope.startsWith('dir:')) lockScope = '';
    const lockedScopes = new Set((state.locks || []).map(l => l.scope));
    const p = getActiveProject();
    const assetFolder = (p && p.folder) || '';

    // The chips: the studio, the project, and the open asset's own folder
    // (named, so "which folder" is never a mystery). Every other folder
    // is one dropdown away - a tree of hundreds cannot be chips.
    const chips = choices.map(c => {
      const on = c.id === lockScope;
      const has = lockedScopes.has(c.id);
      return `<button class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn ${
        on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1]'
      }" data-lockscope="${escapeHtml(c.id)}" title="${escapeHtml(c.title)}">${c.label}${has ? ' •' : ''}</button>`;
    });
    if (assetFolder) {
      const id = `dir:${assetFolder}`;
      chips.push(`<button class="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-semibold border tactile-btn max-w-[11rem] truncate ${
        id === lockScope ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1]'
      }" data-lockscope="${escapeHtml(id)}" title="${escapeHtml(assetFolder)}/ and everything below it">${
        escapeHtml(assetFolder.split('/').pop())}${lockedScopes.has(id) ? ' •' : ''}</button>`);
    }

    // The folder dropdown: every folder in the tree, deepest last, with
    // a • on the ones that carry a lock and the open asset's folder
    // marked with an arrow so it is findable in a long list.
    const folders = (typeof folderPaths === 'function' ? folderPaths() : [])
      .slice().sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
    const sel = folders.length ? `<select id="lock-scope-folder" class="px-1.5 py-0.5 rounded-full bg-black/50 border border-white/[0.12] font-mono text-[9.5px] text-zinc-200 focus:outline-none max-w-[13rem]" title="Style any folder in the tree">
      <option value="">folder…</option>
      ${folders.map(f => `<option value="${escapeHtml(f)}"${lockScope === 'dir:' + f ? ' selected' : ''}>${
        escapeHtml(f)}/${lockedScopes.has('dir:' + f) ? ' •' : ''}${f === assetFolder ? '  ← open asset' : ''}</option>`).join('')}
    </select>` : '';

    row.innerHTML = `<div class="flex items-center gap-1 flex-wrap min-w-0">${chips.join('')}${sel}</div>`;
    row.querySelectorAll('[data-lockscope]').forEach(b =>
      b.addEventListener('click', () => { lockScope = b.dataset.lockscope; loadLockForScope(); }));
    const dropdown = row.querySelector('#lock-scope-folder');
    if (dropdown) dropdown.addEventListener('change', () => {
      const f = dropdown.value;
      if (!f) return;                      // the placeholder stays a placeholder
      lockScope = 'dir:' + f;
      loadLockForScope();
    });

    const applied = (state.lockResolved && state.lockResolved.applied) || [];
    document.getElementById('lock-applied').innerHTML =
      `Editing the style lock for <span class="text-zinc-300">${escapeHtml(lockScopeLabel(lockScope))}</span>.`
      + (applied.length ? `<br/>Sent with the open asset: ${applied.map(a => escapeHtml(a.label)).join(' + ')}`
                       : '<br/>Nothing is locked for the open asset yet.');
  }

  function loadLockForScope() {
    const found = (state.locks || []).find(l => l.scope === lockScope);
    lockEl.value = found ? found.body : (lockScope === '' ? (state.settings.styleLock || '') : '');
    renderLockScope();
    renderLockState();
  }

  async function loadLocks() {
    if (!API.LIVE) return;
    const p = getActiveProject();
    try {
      const r = await apiCall('/api/locks', {
        method: 'POST',
        body: JSON.stringify({ projectId: p ? p.id : '', fallback: state.settings.styleLock || '' }),
      });
      state.locks = r.locks || [];
      state.lockResolved = r.resolved || null;
    } catch { state.locks = []; state.lockResolved = null; }
    renderLockScope();
    // Scoped defaults ride the same refresh: locks and defaults are the two
    // halves of "what applies where", and they are loaded together so the
    // panels can never disagree.
    if (typeof loadScopedDefaults === 'function') loadScopedDefaults();
  }

  async function saveLockForScope(body) {
    try {
      const r = await apiCall('/api/locks/set', {
        method: 'POST', body: JSON.stringify({ scope: lockScope, body }),
      });
      state.locks = r.locks || [];
      await loadLocks();
      await refreshPromptPreview();
    } catch (err) { toast('LOCK NOT SAVED', err.message, 'err'); }
  }

  function renderLockState() {
    const on = document.getElementById('lock-on').checked;
    const n = (state.settings.styleLock || '').trim().length;
    document.getElementById('lock-icon').textContent = (on && n) ? 'lock' : 'lock_open';
    lockState.textContent = !n ? 'empty — nothing is being enforced'
      : on ? `${n} chars sent with every prompt`
           : `${n} chars saved but switched off`;
    lockState.className = `text-[9.5px] ${(on && n) ? 'text-emerald-400' : 'text-zinc-500'}`;
    renderLockWarning();
    renderStyleSpec();
  }

  /* The warning lives in BUILD, next to the request box, because that is
     where the confusion happens: the lock is restated on every prompt but
     never mentioned in the round, so a model that keeps returning the same
     silhouette looks broken rather than obedient. It is deliberately ONE
     line - the title says it is on, the sub says how much is locked - and
     the preview, the explanation, EDIT and TURN OFF all fold out behind
     the chevron. DISMISS remembers a fingerprint of the lock body, so the
     note stays gone until the lock text actually changes. */
  function lockFingerprint(body) {
    let h = 0;
    for (let i = 0; i < body.length; i++) h = ((h << 5) - h + body.charCodeAt(i)) | 0;
    return String(h);
  }
  let lockWarnOpen = false;
  try { lockWarnOpen = localStorage.getItem('lockWarnOpen') === '1'; } catch {}

  function paintLockWarnChev() {
    const chev = document.getElementById('lock-warn-chev');
    const wrap = document.getElementById('lock-warn-body-wrap');
    if (!chev || !wrap) return;
    chev.textContent = lockWarnOpen ? 'expand_less' : 'expand_more';
    wrap.classList.toggle('hidden', !lockWarnOpen);
    wrap.classList.toggle('flex', lockWarnOpen);
  }

  function renderLockWarning(manifest) {
    const warn = document.getElementById('lock-warn');
    const offNote = document.getElementById('lock-off-note');
    const on = document.getElementById('lock-on').checked;
    const body = (state.settings.styleLock || '').trim();
    const dims = (manifest && manifest.lock && manifest.lock.dims) || activeStyleDims();
    if (!body) { warn.classList.add('hidden'); offNote.classList.add('hidden'); return; }
    if (!on) { warn.classList.add('hidden'); offNote.classList.remove('hidden'); return; }
    offNote.classList.add('hidden');
    let dismissedFor = '';
    try { dismissedFor = localStorage.getItem('lockWarnDismissed') || ''; } catch {}
    if (dismissedFor && dismissedFor === lockFingerprint(body)) {
      warn.classList.add('hidden');
      return;
    }
    warn.classList.remove('hidden');
    const rules = body.split('\n').map(l => l.trim()).filter(Boolean);
    document.getElementById('lock-warn-title').textContent =
      `STYLE LOCK ON · ${rules.length} rule${rules.length === 1 ? '' : 's'}`;
    document.getElementById('lock-warn-sub').textContent =
      `restated with every prompt · ${dims}`;
    const shown = rules.slice(0, 3).join(' · ');
    const more = rules.length > 3 ? ` · +${rules.length - 3} more` : '';
    document.getElementById('lock-warn-body').textContent = `${shown}${more}`;
    paintLockWarnChev();
  }

  (function wireLockWarnHead() {
    const head = document.getElementById('lock-warn-head');
    if (head) head.addEventListener('click', () => {
      lockWarnOpen = !lockWarnOpen;
      try { localStorage.setItem('lockWarnOpen', lockWarnOpen ? '1' : '0'); } catch {}
      paintLockWarnChev();
    });
    const dismiss = document.getElementById('lock-warn-dismiss');
    if (dismiss) dismiss.addEventListener('click', () => {
      try {
        localStorage.setItem('lockWarnDismissed',
          lockFingerprint((state.settings.styleLock || '').trim()));
      } catch {}
      document.getElementById('lock-warn').classList.add('hidden');
      toast('NOTE DISMISSED', 'It comes back if the lock text changes.', 'ok');
    });
  })();

  function activeStyleDims() {
    const t = activeStyle();
    return `complexity ${t.complexity} of 5, ${t.detail} detail, ${t.proportions} proportions, symmetry ${t.symmetry}`;
  }

  document.getElementById('lock-warn-edit').addEventListener('click', () => {
    switchRightTab('setup');
    document.getElementById('lock-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
    lockEl.focus();
  });
  document.getElementById('lock-warn-off').addEventListener('click', () => {
    const cb = document.getElementById('lock-on');
    cb.checked = false; cb.dispatchEvent(new Event('change'));
  });
  document.getElementById('lock-warn-on').addEventListener('click', () => {
    const cb = document.getElementById('lock-on');
    cb.checked = true; cb.dispatchEvent(new Event('change'));
  });

  function renderLockPresets() {
    const sel = document.getElementById('lock-preset');
    const presets = state.settings.styleLockPresets || {};
    const names = Object.keys(presets).sort();
    sel.innerHTML = `<option value="">${names.length ? '— presets —' : '— no presets yet —'}</option>`
      + names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  }

  function pushLock(immediate = false) {
    state.settings.styleLock = lockEl.value;
    renderLockState();
    if (lockTimer) clearTimeout(lockTimer);
    const flush = async () => {
      // The ALL scope is still the old global setting, so an existing
      // workspace keeps working; the others are stored per scope.
      if (lockScope === '') syncSettings({ styleLock: lockEl.value });
      await saveLockForScope(lockEl.value);
      renderLockState();
    };
    if (immediate) flush(); else lockTimer = setTimeout(flush, 500);
  }

  lockEl.addEventListener('input', () => { lockState.textContent = 'editing…'; pushLock(); });
  document.getElementById('lock-on').addEventListener('change', async e => {
    syncSettings({ styleLockOn: e.target.checked });
    renderLockState();
    await refreshPromptPreview();
    toast(e.target.checked ? 'STYLE LOCK ON' : 'STYLE LOCK OFF',
      e.target.checked ? 'Sent with every prompt from now on'
                       : 'Saved, but no longer sent — assets may drift apart',
      e.target.checked ? 'ok' : 'warn');
  });
  document.getElementById('lock-clear').addEventListener('click', () => {
    lockEl.value = '';
    state.settings.styleSpec = {};
    syncSettings({ styleSpec: {} }, true);
    pushLock(true);
    lockEl.focus();
  });
  document.getElementById('lock-preset').addEventListener('change', async e => {
    const n = e.target.value;
    if (!n) return;
    const presets = state.settings.styleLockPresets || {};
    if (presets[n] === undefined) return;
    const val = presets[n];
    const text = typeof val === 'string' ? val : (val.text || '');
    const spec = (val && typeof val === 'object' && val.spec) ? val.spec : null;
    lockEl.value = text;
    state.settings.styleSpec = spec || parseSpecFromLock(text);
    syncSettings({ styleSpec: state.settings.styleSpec }, true);
    pushLock(true);
    renderStyleSpec();
    toast('PRESET LOADED', n, 'ok');
  });
  document.getElementById('lock-save').addEventListener('click', async () => {
    const body = lockEl.value.trim();
    if (!body) { toast('NOTHING TO SAVE', 'Write some art direction first', 'warn'); lockEl.focus(); return; }
    const name = await askText({
      icon: 'bookmark_add', title: 'Save style preset',
      label: 'Preset name', value: document.getElementById('lock-preset').value || '',
      help: 'Recalling a preset replaces the lock text and the shape controls.',
      confirmLabel: 'SAVE',
    });
    if (!name || !name.trim()) return;
    state.settings.styleLockPresets = state.settings.styleLockPresets || {};
    state.settings.styleLockPresets[name.trim()] = {
      text: body,
      spec: state.settings.styleSpec || {},
    };
    syncSettings({ styleLockPresets: state.settings.styleLockPresets }, true);
    renderLockPresets();
    document.getElementById('lock-preset').value = name.trim();
    toast('PRESET SAVED', `"${name.trim()}" — switch between presets any time`, 'ok');
  });
  document.getElementById('lock-del').addEventListener('click', async () => {
    const sel = document.getElementById('lock-preset');
    const n = sel.value;
    if (!n) { toast('NO PRESET SELECTED', 'Pick one from the list first', 'warn'); return; }
    if (!await askConfirm({ title: 'Delete preset', body: n, danger: true })) return;
    delete (state.settings.styleLockPresets || {})[n];
    syncSettings({ styleLockPresets: state.settings.styleLockPresets || {} }, true);
    renderLockPresets();
    toast('PRESET DELETED', n, 'warn');
  });

  /* --- Draft the lock with an AI, ingest its JSON ----------------------
   * Known keys drive the Shape Controls. Anything the schema did not
   * anticipate — extra rules, notes, invented keys — is folded into the
   * lock text instead of being dropped, so detail the model thought worth
   * volunteering survives the round trip.
   * ------------------------------------------------------------------- */
  document.getElementById('lock-gen').addEventListener('click', async () => {
    if (!requireServer()) return;
    const brief = (lockEl.value.trim()
      || await askText({
        icon: 'palette', title: 'Describe the look',
        body: 'Loosely — the AI turns it into a spec.',
        label: 'Art direction', value: '',
        placeholder: 'soot-stained industrial brutalism, amber emissives',
        confirmLabel: 'BUILD SPEC',
      }) || '').trim();
    try {
      const r = await apiCall('/api/style-prompt?brief=' + encodeURIComponent(brief));
      await copyTextRobust(r.prompt);
      document.getElementById('lock-json-row').classList.remove('hidden');
      document.getElementById('lock-json-row').classList.add('flex');
      toast('STYLE PROMPT COPIED',
        `${r.length.toLocaleString()} chars — paste it into your AI, then drop the JSON reply in the box below`, 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  });

  function showJsonRow(on) {
    const row = document.getElementById('lock-json-row');
    row.classList.toggle('hidden', !on);
    row.classList.toggle('flex', on);
    if (on) document.getElementById('lock-json').focus();
  }
  document.getElementById('lock-apply').addEventListener('click', () => showJsonRow(true));
  document.getElementById('lock-json-cancel').addEventListener('click', () => {
    document.getElementById('lock-json').value = '';
    document.getElementById('lock-json-msg').classList.add('hidden');
    showJsonRow(false);
  });

  document.getElementById('lock-json-ok').addEventListener('click', async () => {
    if (!requireServer()) return;
    const raw = document.getElementById('lock-json').value;
    const msg = document.getElementById('lock-json-msg');
    if (!raw.trim()) { toast('NOTHING PASTED', 'Paste the AI reply first', 'warn'); return; }
    try {
      const r = await apiCall('/api/style-parse', { method: 'POST', body: JSON.stringify({ text: raw }) });
      lockEl.value = r.lock || '';
      state.settings.styleSpec = (r.spec && typeof r.spec === 'object') ? r.spec : {};
      syncSettings({ styleSpec: state.settings.styleSpec }, true);
      pushLock(true);
      renderStyleSpec();
      if (r.style && Object.keys(r.style).length) await setStyle(r.style);

      const parts = [];
      if (r.name) parts.push(`"${r.name}"`);
      if (Object.keys(r.style || {}).length) parts.push('Shape Controls set: ' + Object.entries(r.style).map(([k, v]) => `${k}=${v}`).join(', '));
      if ((r.extras || []).length) parts.push('kept extra keys: ' + r.extras.join(', '));
      msg.innerHTML = (r.warnings || []).length
        ? `<span class="text-amber-300">${(r.warnings || []).map(escapeHtml).join('<br/>')}</span>`
        : `<span class="text-emerald-400">Applied cleanly.</span>`;
      msg.classList.remove('hidden');
      document.getElementById('lock-json').value = '';
      toast('STYLE APPLIED', parts.join(' · ') || 'Lock updated', 'ok');
    } catch (err) {
      msg.innerHTML = `<span class="text-red-300">${escapeHtml(err.message)}</span>`;
      msg.classList.remove('hidden');
      toast('COULD NOT PARSE', err.message, 'err');
    }
  });

  /* --- WHAT NEXT -------------------------------------------------------
   * After a compile the request text is unchanged, so the next prompt is
   * identical to the last one and nothing happens until the operator goes
   * back and edits that textarea. That dead end is the "I always have to
   * edit the input for it to update" problem. This offers the next step
   * explicitly instead: start a new version, take another run at the same
   * brief, or repair what just failed.
   * ------------------------------------------------------------------- */
  function hideNext() {
    const c = document.getElementById('next-card');
    c.classList.add('hidden'); c.classList.remove('flex');
  }
  document.getElementById('next-dismiss').addEventListener('click', hideNext);

  function showNext(commit, proj) {
    const card = document.getElementById('next-card');
    const icon = document.getElementById('next-icon');
    const head = document.getElementById('next-head');
    const sub = document.getElementById('next-sub');
    const acts = document.getElementById('next-actions');
    const passed = commit.status === 'PASS';

    icon.textContent = passed ? 'check_circle' : 'error';
    icon.className = `material-symbols-outlined text-[15px] ${passed ? 'text-emerald-400' : 'text-red-300'}`;
    head.textContent = passed
      ? `${commit.tag} saved — ${commit.struct}`
      : `${commit.tag} failed — ${commit.errors} error${commit.errors === 1 ? '' : 's'}`;
    sub.textContent = passed
      ? 'What next? Each choice sets the mode and clears the way for the next round.'
      : 'Repair it before adding anything new — errors compound.';

    const btn = (label, hint, primary, fn) => {
      const b = document.createElement('button');
      b.className = primary
        ? 'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[11px] font-bold tactile-btn'
        : 'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/10 text-zinc-200 font-mono text-[11px] font-semibold tactile-btn';
      b.innerHTML = `<span>${escapeHtml(label)}</span><span class="font-normal opacity-60 text-[10px] text-right">${escapeHtml(hint)}</span>`;
      b.addEventListener('click', fn);
      return b;
    };

    acts.innerHTML = '';
    if (!passed) {
      acts.appendChild(btn('FIX THE ERRORS', 'attaches the report', true, async () => {
        await startFresh({ from: commit.tag, mode: 'fix', quiet: true });
        toast('FIX MODE', 'Diagnostics attached — add a hint, or just copy the prompt', 'ok');
      }));
      // (2026.12.6-6) COPY THE PROBLEMS RIGHT AWAY - sometimes the round
      // goes to a different chat or a bug report, not to a fix prompt.
      acts.appendChild(btn('COPY THE PROBLEMS', 'the report text, one click', false, async () => {
        const text = commit.report || '';
        if (!text) { toast('NOTHING TO COPY', 'This revision has no compiler report.', 'warn'); return; }
        try { await copyTextRobust(text); } catch {}
        toast('PROBLEMS COPIED', `${text.length.toLocaleString()} chars — every error line with its fix hint`, 'ok');
      }));
      acts.appendChild(btn('SEE THE REPORT', 'line numbers and fixes', false, () => switchRightTab('report')));
      card.classList.remove('hidden'); card.classList.add('flex');
      return;
    }

    acts.appendChild(btn('NEW VERSION', 'blank canvas, step 1', true, () =>
      startFresh({ from: commit.tag, mode: 'edit' })));
    acts.appendChild(btn('ANOTHER TAKE', 'same brief, fresh attempt', false, async () => {
      state.activeMode = 'new_take'; syncSettings({ activeMode: 'new_take' });
      hideNext(); renderAll(); await refreshPromptPreview();
      toast('NEW TAKE', 'Your request is kept; the old geometry is discarded', 'ok');
    }));
    acts.appendChild(btn('BRANCH FROM HERE', 'try it without losing this', false, () => {
      hideNext(); promptFork(commit.id);
    }));
    acts.appendChild(btn('EXPORT IT', 'glb, obj, bundle', false, () => { hideNext(); triggerExport('zip'); }));
    card.classList.remove('hidden'); card.classList.add('flex');
  }

  /* --- THE BUILD HEADER & FRESH CANVAS -------------------------------
   * Creating a new version has to feel like starting something, not like
   * editing the last thing. startFresh() empties every input the round
   * uses, announces which revision it is building on, and puts the cursor
   * in the request box — so step 1 is a blank page, deliberately.
   * ------------------------------------------------------------------ */
  let freshFrom = null;   // tag we are building a new version on top of

  function renderBuildHeader() {
    const p = getActiveProject(); const c = getActiveCommit();
    const empty = document.getElementById('build-empty');
    const scroll = document.getElementById('workbench-scroll');
    const live = !!(p && c);
    empty.classList.toggle('hidden', live);
    empty.classList.toggle('flex', !live);
    scroll.classList.toggle('hidden', !live);
    const head = document.getElementById('build-head');
    const sub = document.getElementById('build-sub');
    const icon = document.getElementById('build-icon');
    if (!p || !c) {
      head.textContent = 'No asset open';
      sub.textContent = 'Press NEW_ASSET to start one';
      icon.textContent = 'add_circle';
      icon.className = 'material-symbols-outlined text-[15px] text-zinc-500 shrink-0';
      return;
    }
    const written = (state.lastInstruction || '').trim().length > 0;
    const mode = state.activeMode;
    if (freshFrom && !written) {
      head.textContent = `New version on top of ${freshFrom}`;
      sub.textContent = 'Blank canvas — describe the change in step 1';
      icon.textContent = 'note_add';
      icon.className = 'material-symbols-outlined text-[15px] text-emerald-400 shrink-0';
      return;
    }
    icon.textContent = MODE_INFO[mode].icon;
    icon.className = 'material-symbols-outlined text-[15px] text-zinc-200 shrink-0';
    head.textContent = mode === 'new_take'
      ? `Fresh take on ${p.name}`
      : mode === 'fix' ? `Repairing ${c.tag}` : `Next version after ${c.tag}`;
    sub.textContent = written
      ? `${p.name} · ${c.branch} · request written`
      : `${p.name} · ${c.branch} · nothing written yet`;
  }

  async function startFresh(opts = {}) {
    const c = getActiveCommit();
    freshFrom = opts.from || (c ? c.tag : null);
    instEl.value = '';
    state.lastInstruction = '';
    saveInstruction();
    document.getElementById('ai-cassette-input').value = '';
    document.getElementById('commit-note-input').value = '';
    const jr = document.getElementById('lock-json'); if (jr) jr.value = '';
    selectPart(null);
    state.activeMode = opts.mode || 'edit';
    syncSettings({ activeMode: state.activeMode });
    hideNext();
    switchRightTab('workbench');
    renderAll();
    await refreshPromptPreview();
    const scroller = document.getElementById('workbench-scroll');
    if (scroller) scroller.scrollTop = 0;
    instEl.focus();
    renderBuildHeader();
    if (!opts.quiet) {
      toast('BLANK CANVAS', freshFrom
        ? `Building a new version on top of ${freshFrom} — describe the change`
        : 'Describe what you want', 'ok');
    }
  }
  document.getElementById('build-fresh').addEventListener('click', () => startFresh());
  document.getElementById('build-empty-new').addEventListener('click', () =>
    document.getElementById('new-design-btn').click());

  let styleTimer = null;
  async function setStyle(patch) {
    const p = getActiveProject(); if (!p) return;
    Object.assign(activeStyle(), patch);
    renderStyleControls();
    renderStyleSpec();
    if (styleTimer) clearTimeout(styleTimer);
    styleTimer = setTimeout(async () => {
      syncSettings({ styles: state.styles });
      await refreshPromptPreview();
    }, 250);
  }

  document.getElementById('style-complexity').addEventListener('input', e =>
    setStyle({ complexity: parseInt(e.target.value, 10) }));
  document.querySelectorAll('.style-prop').forEach(b =>
    b.addEventListener('click', () => setStyle({ proportions: b.dataset.prop })));
  document.querySelectorAll('.style-sym').forEach(b =>
    b.addEventListener('click', () => setStyle({ symmetry: b.dataset.sym })));
  document.querySelectorAll('.style-detail').forEach(b =>
    b.addEventListener('click', () => setStyle({ detail: b.dataset.detail })));
  document.getElementById('style-enforce').addEventListener('change', e =>
    setStyle({ enforce: e.target.checked }));
  document.getElementById('style-reset').addEventListener('click', () => {
    setStyle({ ...STYLE_DEFAULT });
    toast('SHAPE CONTROLS RESET', 'Back to complexity 3, mixed proportions, no symmetry');
  });

