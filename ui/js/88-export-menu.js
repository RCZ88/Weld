/* =====================================================================
 * DesignBridge Studio - 88-export-menu.js
 * THE EXPORT MENU — one key, every door.
 *
 * (2026.12.6-3) "can we make sure that the export buttons are just
 * grouped into one button that opens the export menu? create the custom
 * export menu for those." Six keys used to line the dock's right end —
 * GLB · OBJ · JSON · CUES · ZIP · repo — most of them wrong for
 * whatever was on stage at the time. The dock now carries ONE EXPORT
 * key, and this is the menu it opens:
 *
 *   - THE MAPPING FIRST: "per export settings" — the format the
 *     SETTINGS page says this asset's track becomes, resolved through
 *     the scope ladder. The one that needs no thinking.
 *   - EVERY FORMAT THIS TRACK EXPORTS: each row says what the file IS
 *     in plain words, not an acronym.
 *   - THE BUNDLES: the full revision bundle and the whole repository.
 *
 * The menu is a designed panel, not the generic context menu: a format
 * card grid above the dock button, closed by pick, Esc, outside click,
 * or any route change. The export itself is the same triggerExport the
 * old keys called — one write path per surface (the studio's law).
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* Every format, what it is in plain words, and which tracks it is
   * real for. The menu shows the relevant ones first (the open asset's
   * track), the rest under a divider — nothing is hidden. */
  const EXPORT_MENU_FORMATS = [
    { fmt: 'glb',  icon: 'view_in_ar', name: 'Binary glTF',
      what: 'the .glb the game loads directly',
      tracks: ['model', 'prop', 'structure', 'flora'] },
    { fmt: 'obj',  icon: 'domain', name: 'Wavefront OBJ',
      what: 'a plain mesh — every 3D tool opens it',
      tracks: ['model', 'prop', 'structure', 'flora'] },
    // (2026.12.21-1) THE NEW COMMON FORMATS: real files for every geometry
    // track, generic writers on the same triangle list the viewport
    // renders - plus the missing STL row the scope list always promised.
    { fmt: 'stl',  icon: 'view_in_ar', name: 'STereoLithography',
      what: 'the 3D-print / CAD classic, solid by definition',
      tracks: ['model', 'prop', 'structure', 'flora'] },
    { fmt: 'ply',  icon: 'grain', name: 'Stanford PLY',
      what: 'vertex-coloured mesh — MeshLab, Blender, assimp',
      tracks: ['model', 'prop', 'structure', 'flora'] },
    { fmt: 'dae',  icon: 'account_tree', name: 'Collada DAE',
      what: 'the classic interchange XML, colours as materials',
      tracks: ['model', 'prop', 'structure', 'flora'] },
    { fmt: 'usdz', icon: 'ar_position', name: 'USDZ',
      what: 'Apple/AR & USD pipelines — Quick Look opens it',
      tracks: ['model', 'prop', 'structure', 'flora'] },
    { fmt: 'json', icon: 'data_object', name: 'Engine JSON',
      what: 'the engine-native document',
      tracks: ['model', 'structure', 'flora', 'texture'] },
    { fmt: 'png',  icon: 'texture', name: 'Texture PNG',
      what: 'the texture atlas as an image',
      tracks: ['texture'] },
    { fmt: 'tga',  icon: 'texture', name: 'Targa TGA',
      what: 'the game-art classic, alpha kept',
      tracks: ['texture'] },
    { fmt: 'bmp',  icon: 'texture', name: 'Windows BMP',
      what: 'the every-tool bitmap',
      tracks: ['texture'] },
    { fmt: 'cues', icon: 'schedule', name: 'Cue sheet',
      what: 'every event with its time — for audio + gameplay',
      tracks: ['model'] },
    { fmt: 'sfx',  icon: 'graphic_eq', name: 'Sound bank',
      what: 'real .wav files + the sfx.json manifest',
      tracks: ['sfx'] },
    { fmt: 'vfx',  icon: 'blur_on', name: 'VFX bank',
      what: 'one JSON per effect + the vfx.json manifest',
      tracks: ['vfx'] },
  ];

  function exportMenuDom() {
    let root = document.getElementById('export-menu-panel');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'export-menu-panel';
    root.className = 'hidden';
    document.body.appendChild(root);
    // Outside click and Esc close; the panel re-renders on every open.
    document.addEventListener('click', e => {
      if (!root.classList.contains('hidden')
        && !e.target.closest('#export-menu-panel')
        && !e.target.closest('#dock-export-btn')) closeExportMenu();
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) closeExportMenu();
    });
    return root;
  }

  function closeExportMenu() {
    const root = document.getElementById('export-menu-panel');
    if (root) root.classList.add('hidden');
  }

  function openExportMenu() {
    const root = exportMenuDom();
    const btn = document.getElementById('dock-export-btn');
    const p = (typeof getActiveProject === 'function') ? getActiveProject() : null;
    const c = (typeof getActiveCommit === 'function') ? getActiveCommit() : null;
    const track = p ? ((typeof resolvedTrack === 'function') ? resolvedTrack(p) : p.track) : '';
    const headOk = !!(c && c.status === 'PASS');
    const r = btn ? btn.getBoundingClientRect() : { right: innerWidth / 2, bottom: innerHeight / 2, width: 0 };

    const F = EXPORT_MENU_FORMATS;
    const mine = F.filter(f => track && f.tracks.includes(track));
    const rest = F.filter(f => !(track && f.tracks.includes(track)));

    const row = (f, dim) => `
      <button class="export-menu-row ${dim ? 'is-dim' : ''}" data-xfmt="${f.fmt}" title="${f.fmt}">
        <span class="material-symbols-outlined">${f.icon}</span>
        <span class="min-w-0 flex flex-col gap-0.5 flex-1">
          <span class="font-mono text-[10.5px] font-bold text-zinc-100">${f.name}</span>
          <span class="font-mono text-[8.5px] text-zinc-500 truncate">${f.what}</span>
        </span>
        <span class="material-symbols-outlined text-[13px] text-zinc-500">download</span>
      </button>`;

    root.innerHTML = `
      <div class="export-menu-card">
        <div class="flex items-center gap-2 px-3.5 pt-3 pb-2 shrink-0">
          <span class="material-symbols-outlined text-[15px] text-emerald-300">download</span>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-[10.5px] font-bold text-white uppercase tracking-wide">Export ${p ? p.name : ''}</div>
            <div class="font-mono text-[8.5px] text-zinc-500 truncate">${p ? `${track} · ${c ? c.tag : '—'}` : 'no asset open'}</div>
          </div>
          <button id="export-menu-close" class="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white tactile-btn shrink-0" title="Close (Esc)">
            <span class="material-symbols-outlined text-[13px]">close</span>
          </button>
        </div>
        <div class="px-3 pb-2 shrink-0">
          <button class="export-menu-row is-map" data-xfmt="mapped" title="the SETTINGS page decides — model→json, texture→jpg, through the folder/project/global ladder">
            <span class="material-symbols-outlined">tune</span>
            <span class="min-w-0 flex flex-col gap-0.5 flex-1">
              <span class="font-mono text-[10.5px] font-bold text-emerald-200">Per export settings</span>
              <span class="font-mono text-[8.5px] text-zinc-500">the mapping the SETTINGS page resolves for this track</span>
            </span>
            <span class="font-mono text-[8px] px-1.5 py-0.5 rounded-full bg-emerald-400/10 border border-emerald-400/25 text-emerald-300 shrink-0">DEFAULT</span>
          </button>
        </div>
        <div class="flex flex-col gap-1 px-3 pb-2 max-h-[46vh] overflow-y-auto">
          ${mine.map(f => row(f, false)).join('')}
          ${rest.length ? '<div class="h-[1px] bg-white/[0.08] my-1"></div>'
            + rest.map(f => row(f, true)).join('') : ''}
        </div>
        <div class="px-3 pb-3 pt-1 shrink-0 flex flex-col gap-1">
          <button class="export-menu-row" data-xfmt="zip" title="every format of this revision in one zip">
            <span class="material-symbols-outlined">archive</span>
            <span class="min-w-0 flex flex-col gap-0.5 flex-1">
              <span class="font-mono text-[10.5px] font-bold text-zinc-100">The revision bundle</span>
              <span class="font-mono text-[8.5px] text-zinc-500">every format of ${c ? c.tag : 'this revision'} in one .zip</span>
            </span>
            <span class="material-symbols-outlined text-[13px] text-zinc-500">download</span>
          </button>
          <button class="export-menu-row" data-xfmt="repo" title="every revision of this asset">
            <span class="material-symbols-outlined">folder_zip</span>
            <span class="min-w-0 flex flex-col gap-0.5 flex-1">
              <span class="font-mono text-[10.5px] font-bold text-zinc-100">The whole repository</span>
              <span class="font-mono text-[8.5px] text-zinc-500">every revision of ${p ? p.name : 'this asset'} in one .zip</span>
            </span>
            <span class="material-symbols-outlined text-[13px] text-zinc-500">download</span>
          </button>
        </div>
        ${!headOk ? `<div class="px-3.5 pb-3 font-mono text-[8.5px] text-amber-200/70 leading-snug">The head revision does not compile — the single-format rows will refuse until it does. The repository zip still works (it carries the sources, not the renders).</div>` : ''}
      </div>`;

    root.querySelectorAll('[data-xfmt]').forEach(b =>
      b.addEventListener('click', () => {
        closeExportMenu();
        triggerExport(b.dataset.xfmt);
      }));
    root.querySelector('#export-menu-close').addEventListener('click', closeExportMenu);

    // The panel: anchored to the EXPORT key's top-right corner, flipped
    // on screen if there is not room, never under the dock.
    root.classList.remove('hidden');
    const pr = root.getBoundingClientRect();
    let x = Math.min(r.right - pr.width, innerWidth - pr.width - 10);
    let y = r.top - pr.height - 10;
    if (y < 66) y = Math.min(r.bottom + 10, innerHeight - pr.height - 10);
    root.style.left = Math.max(10, x) + 'px';
    root.style.top = Math.max(66, y) + 'px';
  }
  window.openExportMenu = openExportMenu;
  window.closeExportMenu = closeExportMenu;

  (function wireExportKey() {
    const btn = document.getElementById('dock-export-btn');
    if (btn) btn.addEventListener('click', e => {
      e.stopPropagation();
      const root = document.getElementById('export-menu-panel');
      if (root && !root.classList.contains('hidden')) closeExportMenu();
      else openExportMenu();
    });
  })();
