/* =====================================================================
 * DesignBridge Studio - 100-controls.js
 * THE CONTROLS PANEL - every key and gesture, on one page, searchable,
 * with the scene keys remappable.                             (2026.12.16-4)
 *
 * "we need to make sure that the controls we have access to see what
 *  are the controls and how like for example, E does what... and we're
 *  able to change that. I feel like that's already implemented, but I
 *  just forgot where it is."
 *
 * Two halves:
 *   - THE REFERENCE: every shortcut and mouse gesture the studio has,
 *     grouped (GLOBAL / LIBRARY / SCENE MODE / VIEWPORT / TEXT), with a
 *     filter box. If it is written here, it is true; the page is the
 *     single place to look.
 *   - THE REMAPPER: the scene-mode keys (turn, scale, delete) carry a
 *     REBIND button - press a key, it is stored, everything that reads
 *     keys through dbKeyFor() honours it immediately. RESET puts the
 *     default back. Fixed chords (Ctrl+Z, Ctrl+K...) are listed but not
 *     remapped - they are contracts with the fingers.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------
   * THE KEY STORE. Overrides live in localStorage under
   * designbridge.keys.v1 as { actionId: keyLower }. dbKeyFor(action)
   * is the one reader - 50-scene-mode.js calls it per keydown, so a
   * rebind takes effect on the very next press.
   * ------------------------------------------------------------------ */
  const DB_KEYS_STORE = 'designbridge.keys.v1';
  const DB_KEYS_DEFAULTS = {
    'scene.rotateL':  { key: 'q',       label: 'Q',          what: 'Turn the selected item 15° counter-clockwise (Shift: 5°)' },
    'scene.rotateR':  { key: 'e',       label: 'E',          what: 'Turn the selected item 15° clockwise (Shift: 5°)' },
    'scene.scaleUp':  { key: '+',       label: '+ / =',      what: 'Grow the selected item 10%' },
    'scene.scaleDown':{ key: '-',       label: '-',          what: 'Shrink the selected item 10%' },
    'scene.delete':   { key: 'delete',  label: 'DEL',        what: 'Remove the selected item from the stage' },
    'scene.release':  { key: 'escape',  label: 'ESC',        what: 'Release the drag / drop the selection' },
  };

  function dbKeysLoad() {
    try {
      const raw = JSON.parse(localStorage.getItem(DB_KEYS_STORE) || '{}');
      return raw && typeof raw === 'object' ? raw : {};
    } catch { return {}; }
  }
  function dbKeysSave(map) {
    try { localStorage.setItem(DB_KEYS_STORE, JSON.stringify(map)); } catch {}
  }
  function dbKeyFor(action) {
    const o = dbKeysLoad()[action];
    if (o && typeof o === 'string') return o.toLowerCase();
    return (DB_KEYS_DEFAULTS[action] || {}).key || '';
  }
  window.dbKeyFor = dbKeyFor;

  /* ------------------------------------------------------------------
   * THE REFERENCE. Grouped rows: [key, label, note, remapId?].
   * The scene rows' key chips read the LIVE binding, so a rebind shows
   * here immediately.
   * ------------------------------------------------------------------ */
  function controlsRows() {
    const key = a => {
      const d = DB_KEYS_DEFAULTS[a] || {};
      return (dbKeyFor(a) || d.key || '?').toUpperCase();
    };
    return [
      { group: 'GLOBAL — work everywhere' },
      { k: 'CTRL K', n: 'The command palette - every door in the studio, type to filter' },
      { k: 'CTRL Z / Y', n: 'Undo / redo the last journal action (Shift+Ctrl+Z also redoes)' },
      { k: 'CTRL C / X / V', n: 'Copy / cut / paste the selected assets (cut pastes as a MOVE)' },
      { k: 'CTRL S', n: 'Save the working draft of the open asset' },
      { k: 'ESC', n: 'Close the topmost window; the ERROR CENTER drawer folds too' },
      { k: 'CTRL ,', n: 'Open the settings page (also: the SETTINGS button, the palette)' },

      { group: 'LIBRARY — the asset grid' },
      { k: 'CLICK', n: 'Open an asset; right-click for its menu (rename, move, export…)' },
      { k: 'CTRL CLICK', n: 'Tick assets into the selection (batch bars act on all of them)' },
      { k: 'RIGHT-CLICK FOLDER', n: 'Folder menu: customize (JSON), copy/cut the whole folder, export all' },

      { group: 'SCENE MODE — the stage (remappable)', remap: true },
      { k: key('scene.rotateL'), n: DB_KEYS_DEFAULTS['scene.rotateL'].what, id: 'scene.rotateL' },
      { k: key('scene.rotateR'), n: DB_KEYS_DEFAULTS['scene.rotateR'].what, id: 'scene.rotateR' },
      { k: key('scene.scaleUp'), n: DB_KEYS_DEFAULTS['scene.scaleUp'].what, id: 'scene.scaleUp' },
      { k: key('scene.scaleDown'), n: DB_KEYS_DEFAULTS['scene.scaleDown'].what, id: 'scene.scaleDown' },
      { k: key('scene.release'), n: DB_KEYS_DEFAULTS['scene.release'].what, id: 'scene.release' },
      { k: key('scene.delete'), n: DB_KEYS_DEFAULTS['scene.delete'].what, id: 'scene.delete' },
      { k: '← → ↑ ↓', n: 'Nudge the selected item 1 unit (Shift: 5) - always inside the arena' },
      { k: 'DRAG ITEM', n: 'Move it on the floor - starts after 6px, never flings, stays inside the ARENA' },
      { k: 'CLICK FLOOR', n: 'Release the selection (Esc does the same)' },
      { k: 'MULTI (picker)', n: 'Tick several assets, PLACE ALL drops them in one go' },

      { group: 'VIEWPORT — the 3D stage' },
      { k: 'DRAG / RIGHT-DRAG', n: 'Orbit the camera; the wheel zooms (see the dock VIEW chips)' },
      { k: 'F', n: 'Reset the 3D view' },
      { k: 'G', n: 'Toggle the floor grid' },
      { k: '[ / ]', n: 'Toggle the left / right pod' },
      { k: 'I', n: 'Jump to the instruction field' },
      { k: 'B', n: 'Open the branch map' },
      { k: 'P', n: 'Open the prompt palette' },
      { k: ',', n: 'Open the settings page' },

      { group: 'TEXT — the code surfaces' },
      { k: 'TAB', n: 'Inside a coloured editor: indent two spaces (Shift+Tab: leave)' },
      { k: 'CTRL ENTER', n: 'Inside a paste well: run the preview' },
      { k: 'ANY PASTE', n: 'JSON/DSL surfaces are syntax-coloured - keys amber, strings green' },
    ];
  }

  /* ------------------------------------------------------------------
   * THE PANEL - a plain fixed modal (it joins the window system through
   * the automatic backdrop wiring, so it gets the fixed minimize/close
   * pair and becomes a tab like everything else).
   * ------------------------------------------------------------------ */
  let _controlsFilter = '';

  function controlsDom() {
    let root = document.getElementById('controls-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'controls-modal';
    root.className = 'hidden fixed inset-0 z-[133] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="glass-pod-panel w-full max-w-2xl max-h-[86vh] rounded-[24px] p-5 flex flex-col gap-3 animate-modal-in relative">
        <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent"></div>
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center text-zinc-100 shrink-0">
              <span class="material-symbols-outlined text-[15px]">keyboard_command_key</span>
            </div>
            <div class="min-w-0">
              <h2 class="font-mono text-xs font-bold text-white">CONTROLS</h2>
              <p class="font-mono text-[10px] text-zinc-400" id="controls-sub">every key and gesture · scene keys are remappable</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <input id="controls-search" placeholder="filter…" spellcheck="false"
              class="w-32 bg-black/50 border border-white/[0.1] rounded-full px-3 py-1.5 font-mono text-[10px] text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-white/25"/>
            <button id="controls-close" class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn">
              <span class="material-symbols-outlined text-[15px]">close</span>
            </button>
          </div>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-2" id="controls-body"></div>
        <div class="font-mono text-[9px] text-zinc-500 leading-snug">
          REBIND: click it, press the new key, done - it is stored in this browser and the scene responds at once. RESET puts the default back. The fixed chords (Ctrl+Z, Ctrl+K…) are contracts, they never move.</div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) controlsClose(); });
    root.querySelector('#controls-close').addEventListener('click', controlsClose);
    root.querySelector('#controls-search').addEventListener('input', e => {
      _controlsFilter = (e.target.value || '').trim().toLowerCase();
      paintControls();
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')
          && !document.getElementById('controls-body').dataset.rebinding) controlsClose();
    });
    return root;
  }

  function controlsClose() {
    const root = document.getElementById('controls-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  function paintControls() {
    const body = document.getElementById('controls-body');
    if (!body) return;
    const f = _controlsFilter;
    let html = '';
    controlsRows().forEach(row => {
      if (row.group) {
        const on = !f || row.group.toLowerCase().includes(f);
        html += `<div data-ctl-group class="font-mono text-[9px] font-bold text-zinc-500 uppercase tracking-wider pt-2 ${on ? '' : 'hidden'}">${escapeHtml(row.group)}</div>`;
        return;
      }
      const on = !f || `${row.k} ${row.n}`.toLowerCase().includes(f);
      if (!on) return;
      html += `
        <div class="flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <kbd class="px-2 py-0.5 rounded-lg bg-black/50 border border-white/15 font-mono text-[9.5px] text-zinc-200 shrink-0 min-w-[52px] text-center">${escapeHtml(row.k)}</kbd>
          <span class="font-mono text-[10px] text-zinc-300 flex-1 leading-snug">${escapeHtml(row.n)}</span>
          ${row.id ? `<button data-rebind="${escapeHtml(row.id)}" class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[8.5px] font-bold text-zinc-200 tactile-btn shrink-0" title="Press a new key for this action">REBIND</button>
          <button data-resetkey="${escapeHtml(row.id)}" class="px-1.5 py-0.5 rounded-full bg-white/[0.04] hover:bg-white/[0.12] border border-white/[0.1] font-mono text-[8.5px] text-zinc-400 hover:text-white tactile-btn shrink-0" title="Back to the default key">RESET</button>` : ''}
        </div>`;
    });
    body.innerHTML = html || '<div class="font-mono text-[10.5px] text-zinc-500 py-6 text-center">no control matches that filter</div>';

    body.querySelectorAll('[data-resetkey]').forEach(b => b.addEventListener('click', () => {
      const map = dbKeysLoad();
      delete map[b.dataset.resetkey];
      dbKeysSave(map);
      paintControls();
      toast('KEY RESET', `${b.dataset.resetkey.split('.').pop()} is back on its default key.`, 'ok');
    }));
    body.querySelectorAll('[data-rebind]').forEach(b => b.addEventListener('click', () => {
      const btn = b;
      btn.textContent = 'PRESS A KEY…';
      btn.classList.add('bg-amber-400/25', 'text-amber-100', 'border-amber-400/40');
      body.dataset.rebinding = '1';
      const capture = (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        document.removeEventListener('keydown', capture, true);
        delete body.dataset.rebinding;
        const k = (ev.key || '').toLowerCase();
        if (['control', 'shift', 'alt', 'meta', 'capslock'].includes(k)) {
          btn.textContent = 'REBIND';
          toast('MODIFIER IGNORED', 'Rebinds take a real key - press Q, E, R, F, a digit…', 'warn');
          return;
        }
        const map = dbKeysLoad();
        map[btn.dataset.rebind] = k;
        dbKeysSave(map);
        toast('REBOUND', `${btn.dataset.rebind.split('.').pop()} now answers to ${k.toUpperCase()} - it works right now.`, 'ok');
        paintControls();
      };
      document.addEventListener('keydown', capture, true);
    }));
  }

  function openControls() {
    const root = controlsDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    paintControls();
  }
  window.openControls = openControls;
