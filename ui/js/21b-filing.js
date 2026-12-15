/* =====================================================================
 * DesignBridge Studio - 21b-filing.js
 * THE FILING OPTIONS BLOCK - one module, every door.
 *
 * The studio files AI answers in three places (INTAKE, CREATE, the BATCH
 * WORKSHOP), and each used to describe the landing differently - one
 * said "file it as a new copy", one said "new versions", one said
 * nothing at all until after the fact. The operator could not see WHERE
 * a pasted answer would land, or choose the landing, the same way, in
 * the same words, everywhere.
 *
 * This module is that one place. EVERY door that parses AI output and
 * files it renders this block, and the block always carries the
 * COMPLETE set:
 *
 *   - WHERE IT LANDS (the placement):
 *       NEW VERSIONS    each document becomes the next revision of the
 *                       asset whose name it carries - same asset, same
 *                       folder, nothing new created (the batch-repair
 *                       default: the fixed versions come back);
 *       REPLACE HEADS   the head revision is overwritten in place
 *                       (same tag, new source, no history added);
 *       NEW COPIES      every document becomes a SEPARATE model
 *                       (name_copy) - the original is untouched;
 *       DECIDE PER NAME names that already exist stop and ask:
 *                       replace / version / copy / skip, per name.
 *
 *   - THE FOLDER LOCATION  where new assets and copies land (versions
 *     and replacements stay in each asset's own folder - the field says
 *     so and locks);
 *   - THE TRACK            auto / model / prop / texture / structure;
 *   - the one-line description of exactly what will happen, before it
 *     happens.
 *
 * Doors: renderFilingOptions(host, cfg) once per open, then
 * readFilingOptions(host) at file time. The batch workshop resets to
 * NEW VERSIONS on every open (that round's whole point is the fixed
 * versions); intake and create remember the last choice per door.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* The one vocabulary. Every door, the same words, the same meaning. */
  const FO_PLACEMENTS = {
    version: {
      label: 'NEW VERSIONS',
      short: 'next revision of each named asset - same folder, nothing new created',
      desc: 'Every document becomes the NEXT REVISION of the asset whose name it carries - same asset, same folder it already lives in, history kept. Only documents naming nothing known become new assets, in the folder below.',
      lockedFolder: 'versions stay in each asset\'s own folder',
    },
    replace: {
      label: 'REPLACE HEADS',
      short: 'the head revision is overwritten in place',
      desc: 'Each named asset\'s HEAD REVISION is overwritten by its document - same revision, same tag, new source and date. No history is added and nothing new is created. Unmatched documents become new assets in the folder below.',
      lockedFolder: 'replacements stay in each asset\'s own folder',
    },
    copy: {
      label: 'NEW COPIES',
      short: 'separate models - the originals untouched',
      desc: 'Every document becomes a SEPARATE model: a new asset named <name>_2 / _copy, filed in the folder below. The original asset is never touched.',
    },
    ask: {
      label: 'DECIDE PER NAME',
      short: 'names that already exist stop and ask',
      desc: 'Nothing is written for a name that already exists until you decide per name - REPLACE the head, NEW VERSION, NEW COPY, or SKIP - one dialog, per-name or all-at-once. Everything else files as new, in the folder below.',
    },
    new: {
      label: 'ALL NEW ASSETS',
      short: 'every document is its own new asset',
      desc: 'Every document becomes its own new asset in the folder below, even when its name matches something already on file.',
    },
  };
  const FO_ORDER = ['version', 'replace', 'copy', 'ask', 'new'];

  /* The button each door shows, per placement. `kind` is the round:
   * fix / restyle / paste. The batch-repair button says the thing out
   * loud: the FIXED versions are what come back. */
  function foFileButtonLabel(kind, placement) {
    if (placement === 'ask') return 'FILE — DECIDE PER NAME';
    if (placement === 'copy') return 'FILE AS NEW COPIES';
    if (placement === 'replace') return 'REPLACE THEIR HEADS';
    if (kind === 'fix') return 'FILE AS THE FIXED VERSIONS';
    if (kind === 'restyle') return 'FILE AS THE RESTYLED VERSIONS';
    // (2026.12.5-3) the custom-edit round says what it does too.
    if (kind === 'edit') return 'FILE AS THE EDITED VERSIONS';
    return 'FILE AS NEW VERSIONS';
  }

  const FO_STORE = 'designbridge.filing.';

  function foLoad(id) {
    try { return JSON.parse(localStorage.getItem(FO_STORE + id) || 'null') || {}; }
    catch { return {}; }
  }
  function foSave(id, data) {
    try { localStorage.setItem(FO_STORE + id, JSON.stringify(data)); } catch {}
  }

  /**
   * Render the block into `host`. cfg:
   *   id                persistence identity ('intake' | 'bulk' | 'batchfix' ...)
   *   kind              the round label for the file button ('fix'|'restyle'|'paste')
   *   placements        which placements to offer, in order (default: the full set minus 'new')
   *   defaultPlacement  what is picked when nothing is remembered
   *   remember          store the choice for next time (default true)
   *   folder            initial folder value ('' = unfiled)
   *   folderLabel       label over the folder field
   *   showFolder/showTrack  render those fields (default true)
   *   onChange          fired on any change (doors repaint their file button)
   * Returns the root element.
   */
  function renderFilingOptions(host, cfg = {}) {
    if (!host) return null;
    const id = cfg.id || 'generic';
    const placements = (cfg.placements && cfg.placements.length ? cfg.placements : FO_ORDER.filter(p => p !== 'new'));
    const saved = cfg.remember === false ? {} : foLoad(id);
    const placement = placements.includes(saved.placement) ? saved.placement
      : (placements.includes(cfg.defaultPlacement) ? cfg.defaultPlacement : placements[0]);
    const showFolder = cfg.showFolder !== false;
    const showTrack = cfg.showTrack !== false;
    const esc = s => escapeHtml(String(s == null ? '' : s));

    host.innerHTML = `
      <div class="rounded-2xl border border-white/[0.09] bg-black/30 p-3 flex flex-col gap-2" data-fo-root>
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="material-symbols-outlined text-[13px] text-zinc-400">move_down</span>
          <span class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">Where the answer lands</span>
          <span class="font-mono text-[9px] text-zinc-500">the same choice everywhere the studio files an answer</span>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap" data-fo-places>
          ${placements.map(p => `
            <button type="button" data-fo-place="${p}" title="${esc((FO_PLACEMENTS[p] || {}).short || '')}"
              class="px-2.5 py-1 rounded-full font-mono text-[10px] font-bold border tactile-btn">${esc((FO_PLACEMENTS[p] || {}).label || p)}</button>`).join('')}
        </div>
        <div class="font-mono text-[9.5px] leading-snug text-zinc-400" data-fo-desc></div>
        <div class="grid ${showFolder && showTrack ? 'grid-cols-2' : 'grid-cols-1'} gap-2" data-fo-fields>
          ${showFolder ? `
          <div data-fo-folder-wrap>
            <label class="font-mono text-[10px] text-zinc-400 uppercase block mb-1" data-fo-folder-label>${esc(cfg.folderLabel || 'Folder for new assets & copies')}</label>
            <select class="ds-select w-full px-3 py-1.5 rounded-xl font-mono text-[11px] focus:outline-none" data-fo-folder></select>
            <div class="hidden relative mt-1.5" data-fo-folder-new-wrap>
              <span class="material-symbols-outlined ds-field-icon text-[13px]">create_new_folder</span>
              <input class="w-full pl-8 pr-3.5 py-1.5 rounded-xl recessed-well font-mono text-[11px] placeholder-zinc-500" data-fo-folder-new placeholder="New folder" type="text"/>
            </div>
          </div>` : ''}
          ${showTrack ? `
          <div data-fo-track-wrap>
            <label class="font-mono text-[10px] text-zinc-400 uppercase block mb-1">Track for new assets</label>
            <select class="ds-select w-full px-3 py-1.5 rounded-xl font-mono text-[11px] focus:outline-none" data-fo-track>
              <option value="auto">AUTO — read it off each document</option>
              <option value="model">VOXEL MODEL</option>
              <option value="prop">CAD PROP</option>
              <option value="texture">TEXTURE</option>
              <option value="structure">STRUCTURE</option>
              <option value="flora">FLORA</option>
            </select>
          </div>` : ''}
        </div>
      </div>`;

    const root = host.querySelector('[data-fo-root]');
    root.dataset.foId = id;
    root.dataset.foKind = cfg.kind || '';
    root.dataset.foRemember = cfg.remember === false ? '0' : '1';
    root.dataset.foDefault = placement;

    /* The folder field: filled from the live folder list at render time,
     * so a door that opens after folders changed still shows them all. */
    const sel = root.querySelector('[data-fo-folder]');
    if (sel) {
      sel.innerHTML = typeof folderOptionsHtml === 'function'
        ? folderOptionsHtml()
        : `<option value="">— Unfiled —</option><option value="__new__">＋ New folder…</option>`;
      const want = saved.folder !== undefined && saved.folder !== null ? saved.folder
        : (cfg.folder !== undefined ? cfg.folder : '');
      if ([...sel.options].some(o => o.value === want)) sel.value = want;
      sel.addEventListener('change', () => {
        const isNew = sel.value === '__new__';
        root.querySelector('[data-fo-folder-new-wrap]').classList.toggle('hidden', !isNew);
        if (!isNew) root.querySelector('[data-fo-folder-new]').value = '';
        foChanged();
      });
      const isNew = sel.value === '__new__';
      root.querySelector('[data-fo-folder-new-wrap]').classList.toggle('hidden', !isNew);
      if (isNew && saved.newFolder) root.querySelector('[data-fo-folder-new]').value = saved.newFolder;
      root.querySelector('[data-fo-folder-new]').addEventListener('input', () => foChanged());
    }
    const track = root.querySelector('[data-fo-track]');
    if (track) {
      if (saved.track && [...track.options].some(o => o.value === saved.track)) track.value = saved.track;
      else if (cfg.track && [...track.options].some(o => o.value === cfg.track)) track.value = cfg.track;
      track.addEventListener('change', () => foChanged());
    }

    /* Placement buttons: one shared painter so the picked chip reads at a
     * glance (white = picked), and the description always matches it. */
    const paintPlaces = () => {
      const cur = root.dataset.foPlacement || placement;
      root.querySelectorAll('[data-fo-place]').forEach(b => {
        const on = b.dataset.foPlace === cur;
        b.className = 'px-2.5 py-1 rounded-full font-mono text-[10px] font-bold border tactile-btn '
          + (on ? 'bg-white text-zinc-950 border-white shadow-glow-white'
                : 'bg-white/[0.05] text-zinc-300 border-white/[0.12] hover:bg-white/[0.13]');
      });
      const d = root.querySelector('[data-fo-desc]');
      if (d) {
        const def = FO_PLACEMENTS[cur] || {};
        d.innerHTML = esc(def.desc || '');
        if (def.lockedFolder && root.dataset.foFolderLocked === '1') {
          d.innerHTML += ` <span class="text-emerald-300/80">${esc(def.lockedFolder)}.</span>`;
        }
      }
    };
    const foChanged = () => {
      if (cfg.onChange) cfg.onChange(readFilingOptions(host));
    };
    root.querySelectorAll('[data-fo-place]').forEach(b =>
      b.addEventListener('click', () => {
        root.dataset.foPlacement = b.dataset.foPlace;
        paintPlaces();
        foSyncFolderLock();
        foRememberNow();
        foChanged();
      }));

    /* The folder lock: versions and replacements never move an asset, so
     * the folder field stands down and says so. Copies, new assets and
     * per-name decisions (which can create copies or new assets) need it. */
    const foSyncFolderLock = () => {
      const wrap = root.querySelector('[data-fo-folder-wrap]');
      const cur = root.dataset.foPlacement || placement;
      const locked = wrap && (cur === 'version' || cur === 'replace');
      root.dataset.foFolderLocked = locked ? '1' : '0';
      if (wrap) {
        wrap.classList.toggle('opacity-45', locked);
        const s = wrap.querySelector('[data-fo-folder]');
        const n = wrap.querySelector('[data-fo-folder-new]');
        if (s) s.disabled = locked;
        if (n) n.disabled = locked;
      }
    };

    const foRememberNow = () => {
      if (root.dataset.foRemember !== '1') return;
      const cur = readFilingOptions(host);
      foSave(id, { placement: cur.placement, folder: sel ? (sel.value === '__new__' ? '__new__' : cur.folder) : undefined,
                   newFolder: root.querySelector('[data-fo-folder-new]')?.value || '',
                   track: track ? cur.track : undefined });
    };

    root.dataset.foPlacement = placement;
    paintPlaces();
    foSyncFolderLock();
    return root;
  }

  /** Read the block back. Returns
   *  { placement, folder, newFolder, track, folderLocked } — folder is
   *  resolved (a picked "new folder" returns its typed name). */
  function readFilingOptions(host) {
    const root = host && host.querySelector ? host.querySelector('[data-fo-root]') : null;
    if (!root) return { placement: '', folder: '', newFolder: '', track: 'auto', folderLocked: false };
    const sel = root.querySelector('[data-fo-folder]');
    const inp = root.querySelector('[data-fo-folder-new]');
    const trackEl = root.querySelector('[data-fo-track]');
    let folder = '';
    if (sel) folder = sel.value === '__new__' ? String(inp ? inp.value : '').trim() : sel.value.trim();
    return {
      placement: root.dataset.foPlacement || root.dataset.foDefault || '',
      folder,
      newFolder: sel && sel.value === '__new__' ? String(inp ? inp.value : '').trim() : '',
      track: trackEl ? trackEl.value : 'auto',
      folderLocked: root.dataset.foFolderLocked === '1',
    };
  }

  /** Point an already-rendered block at a folder (the context menu's
   *  "intake here"): pick it when it exists, type it as a new one when it
   *  does not. Safe on a block with no folder field. */
  function presetFilingOptions(host, path) {
    const root = host && host.querySelector ? host.querySelector('[data-fo-root]') : null;
    if (!root) return;
    const sel = root.querySelector('[data-fo-folder]');
    const inp = root.querySelector('[data-fo-folder-new]');
    if (!sel || !inp) return;
    const p = String(path || '').trim();
    const has = [...sel.options].some(o => o.value === p);
    if (has) { sel.value = p; }
    else { sel.value = '__new__'; inp.value = p; }
    root.querySelector('[data-fo-folder-new-wrap]').classList.toggle('hidden', sel.value !== '__new__');
    if (typeof readFilingOptions === 'function' && root.dataset.foRemember === '1') {
      const cur = readFilingOptions(host);
      foSave(root.dataset.foId, { placement: cur.placement, folder: sel.value === '__new__' ? '__new__' : cur.folder,
        newFolder: inp.value, track: cur.track });
    }
  }

  window.FilingOptions = {
    render: renderFilingOptions,
    read: readFilingOptions,
    preset: presetFilingOptions,
    placements: FO_PLACEMENTS,
    buttonLabel: foFileButtonLabel,
  };
