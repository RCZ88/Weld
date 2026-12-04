/* =====================================================================
 * DesignBridge Studio - 72-texgroups.js
 * TEXTURE GROUPS - the library, arranged by palette.
 *
 * Textures were one long wall of thumbnails. They now organise into
 * named groups, and the groups can come from where palettes already
 * live: the folder style locks. A lock that names its colours
 * (`moss #5A7A4A`, `slate #4A5058`...) IS a palette; a group seeded from
 * it holds every texture whose dominant colour lands on one of those
 * entries. Groups are saved server-side, so they survive the session,
 * and the world builder's texture brush uses the same sections.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  let texGroups = [];           // [{id, name, textures, source, at}]
  let texGroupAssign = null;    // {name, textures:Set} while editing one
  let texGroupFilter = '';      // '' = all; a group name; '__ungrouped'

  async function loadTexGroups() {
    if (!API.LIVE) { texGroups = []; return; }
    try {
      const r = await apiCall('/api/texgroups', { method: 'GET' }, true);
      texGroups = r.groups || [];
    } catch { texGroups = []; }
  }

  async function saveTexGroupNow(name, textures, source) {
    try {
      const r = await apiCall('/api/texgroups/save', {
        method: 'POST', body: JSON.stringify({ name, textures, source: source || 'manual' }) });
      texGroups = r.groups || [];
      return true;
    } catch (err) { toast('GROUP NOT SAVED', err.message, 'err'); return false; }
  }

  async function deleteTexGroupNow(name) {
    try {
      const r = await apiCall('/api/texgroups/delete', {
        method: 'POST', body: JSON.stringify({ name }) });
      texGroups = r.groups || [];
    } catch (err) { toast('GROUP NOT DELETED', err.message, 'err'); }
  }

  /** Which group a texture belongs to (first wins; the server already
   *  de-dupes by name). */
  function texGroupOf(name) {
    for (const g of texGroups) if (g.textures.includes(name)) return g;
    return null;
  }

  /** The average colour of a texture thumbnail, from the browser's own
   *  decode: draw it small, read it back. Used to seed a group from a
   *  lock's palette by nearest-colour matching. */
  function texDominantColor(url) {
    return new Promise(resolve => {
      try {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          try {
            const c = document.createElement('canvas');
            c.width = c.height = 8;
            const g = c.getContext('2d', { willReadFrequently: true });
            g.drawImage(img, 0, 0, 8, 8);
            const d = g.getImageData(0, 0, 8, 8).data;
            let r = 0, gr = 0, b = 0, n = 0;
            for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; n++; }
            resolve([r / n, gr / n, b / n]);
          } catch { resolve(null); }
        };
        img.onerror = () => resolve(null);
        img.src = url;
      } catch { resolve(null); }
    });
  }

  function _hexRgb(h) {
    h = String(h || '').replace('#', '');
    return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  }

  /* ------------------------------------------------------------------ *
   * FROM A FOLDER LOCK: the lock names its palette; the group holds every
   * texture whose dominant colour is nearest one of those entries.
   * ------------------------------------------------------------------ */
  async function seedTexGroupFromLock() {
    const folders = (state.folders || []).map(f => (typeof f === 'string' ? f : f.path) || '')
      .filter(Boolean).sort();
    if (!folders.length) { toast('NO FOLDERS', 'A lock lives on a folder; the library has none yet.', 'warn'); return; }
    const folder = await askText({ title: 'SEED A GROUP FROM A LOCK', label: 'folder path',
      help: 'The folder\'s style lock names its palette (moss #5A7A4A...). Every texture whose dominant colour lands on an entry joins the group.',
      value: folders[0] });
    if (!folder || !folder.trim()) return;
    let lockText = '';
    try {
      // The restyle door already resolves a folder's own lock ladder;
      // reusing it means the group and every prompt agree on the palette.
      const r = await apiCall('/api/prompt/restyle', {
        method: 'POST', body: JSON.stringify({ folder: folder.trim(), styleLock: ' ', includeSource: false }) });
      lockText = r.styleLock || '';
    } catch (err) { toast('NO LOCK', err.message, 'err'); return; }
    const pal = [];
    const re = /([A-Za-z][A-Za-z0-9_-]{1,31})[^A-Za-z0-9#]{0,12}(#[0-9a-fA-F]{6})/g;
    let m;
    while ((m = re.exec(lockText || ''))) pal.push([m[1].toLowerCase(), m[2].toUpperCase()]);
    if (!pal.length) { toast('NO PALETTE IN THE LOCK', 'That lock names no `name #hex` colours to group by.', 'warn'); return; }
    const lib = state.textureList || [];
    const members = [];
    await Promise.all(lib.map(async t => {
      const url = API.BASE + (t.url || `/api/preview/${t.id}/${t.head || ''}`);
      const avg = await texDominantColor(url);
      if (!avg) return;
      let best = null, bd = 1e9;
      pal.forEach(([, hx]) => {
        const c = _hexRgb(hx);
        const d = Math.hypot(avg[0] - c[0], avg[1] - c[1], avg[2] - c[2]);
        if (d < bd) { bd = d; best = hx; }
      });
      // Close enough to read as that palette entry: half the cube's
      // diagonal would swallow anything; 96 keeps it honest.
      if (best && bd < 96) members.push(t.name);
    }));
    const gname = (folder.trim().split('/').pop() || 'palette').toLowerCase() + '_palette';
    if (!members.length) {
      toast('NO MATCHES', `No texture's colour lands on that lock's palette.`, 'warn');
      return;
    }
    if (await saveTexGroupNow(gname, members, 'lock:' + folder.trim())) {
      toast('GROUP SEEDED', `${gname}: ${members.length} texture(s) from ${folder.trim()}'s lock.`, 'ok');
      if (typeof renderTexLib === 'function'
          && !document.getElementById('texlib-modal').classList.contains('hidden')) renderTexLib();
      if (typeof paintWorldPanel === 'function') paintWorldPanel();
    }
  }

  /* ------------------------------------------------------------------ *
   * The groups bar: the sections the library and the world grid share.
   * ------------------------------------------------------------------ */
  function texGroupsBarHtml() {
    return `
      <div class="flex items-center gap-1 flex-wrap">
        <button data-texgrp-filter="" class="px-2 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn ${
          texGroupFilter === '' ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/10 hover:bg-white/[0.12]'}">ALL</button>
        ${texGroups.map(g => `
          <span class="flex items-center gap-0.5">
            <button data-texgrp-filter="${escapeHtml(g.name)}" class="px-2 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn ${
              texGroupFilter === g.name ? 'bg-sky-400/30 text-sky-100 border-sky-400/50' : 'bg-white/[0.05] text-zinc-300 border-white/10 hover:bg-white/[0.12]'}"
              title="${escapeHtml(g.source)} · ${g.textures.length} texture(s)">${escapeHtml(g.name)} <span class="opacity-60">${g.textures.length}</span></button>
            <button data-texgrp-del="${escapeHtml(g.name)}" class="w-4 h-4 rounded hover:bg-red-500/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn" title="Delete this group">
              <span class="material-symbols-outlined text-[9px]">close</span></button>
          </span>`).join('')}
        <button data-texgrp-filter="__ungrouped" class="px-2 py-0.5 rounded-full font-mono text-[9px] font-semibold border tactile-btn ${
          texGroupFilter === '__ungrouped' ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/10 hover:bg-white/[0.12]'}">UNGROUPED</button>
        <span class="flex-1"></span>
        <button id="texgrp-new" class="px-2 py-0.5 rounded-full bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/35 font-mono text-[9px] font-bold text-emerald-200 tactile-btn">+ GROUP</button>
        <button id="texgrp-fromlock" class="px-2 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" title="Seed a group from a folder style lock's palette">FROM LOCK</button>
      </div>
      ${texGroupAssign ? `
        <div class="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-emerald-400/10 border border-emerald-400/30">
          <span class="material-symbols-outlined text-[13px] text-emerald-300">edit</span>
          <span class="font-mono text-[9.5px] text-emerald-200">ASSIGN MODE — clicking a texture moves it in/out of <b>${escapeHtml(texGroupAssign.name)}</b> (${texGroupAssign.textures.size} member(s))</span>
          <span class="flex-1"></span>
          <button id="texgrp-save" class="px-2.5 py-1 rounded-full bg-emerald-400 hover:bg-emerald-300 font-mono text-[9px] font-bold text-black tactile-btn">SAVE</button>
          <button id="texgrp-cancel" class="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.15] font-mono text-[9px] font-semibold text-zinc-300 tactile-btn">CANCEL</button>
        </div>` : ''}`;
  }

  function wireTexGroupsBar(host, onRerender) {
    host.querySelectorAll('[data-texgrp-filter]').forEach(b =>
      b.addEventListener('click', () => { texGroupFilter = b.dataset.texgrpFilter; onRerender(); }));
    host.querySelectorAll('[data-texgrp-del]').forEach(b =>
      b.addEventListener('click', async ev => {
        ev.stopPropagation();
        if (!await askConfirm({ title: 'DELETE THIS GROUP?',
          body: 'The textures stay; only the grouping goes.', confirmLabel: 'DELETE' })) return;
        await deleteTexGroupNow(b.dataset.texgrpDel);
        if (texGroupFilter === b.dataset.texgrpDel) texGroupFilter = '';
        onRerender();
      }));
    const nb = host.querySelector('#texgrp-new');
    if (nb) nb.addEventListener('click', async () => {
      const name = await askText({ title: 'NEW TEXTURE GROUP', label: 'group name',
        help: 'Click textures to move them in and out, then SAVE.', value: 'set_1' });
      if (!name || !name.trim()) return;
      texGroupAssign = { name: name.trim(), textures: new Set() };
      onRerender();
    });
    const fl = host.querySelector('#texgrp-fromlock');
    if (fl) fl.addEventListener('click', () => seedTexGroupFromLock());
    const sv = host.querySelector('#texgrp-save');
    if (sv) sv.addEventListener('click', async () => {
      if (!texGroupAssign) return;
      const ok = await saveTexGroupNow(texGroupAssign.name, [...texGroupAssign.textures], 'manual');
      if (ok) { texGroupAssign = null; texGroupFilter = ''; onRerender(); }
    });
    const cx = host.querySelector('#texgrp-cancel');
    if (cx) cx.addEventListener('click', () => { texGroupAssign = null; onRerender(); });
  }

  /** Assign-mode toggle on a texture click. Returns true if consumed. */
  function texGroupClickToggle(name) {
    if (!texGroupAssign) return false;
    if (texGroupAssign.textures.has(name)) texGroupAssign.textures.delete(name);
    else texGroupAssign.textures.add(name);
    return true;
  }

  /** The library filtered by the current group filter. */
  function texGroupFiltered(lib) {
    if (texGroupFilter === '__ungrouped') return lib.filter(t => !texGroupOf(t.name));
    if (texGroupFilter) {
      const g = texGroups.find(x => x.name === texGroupFilter);
      const want = new Set((g && g.textures) || []);
      return lib.filter(t => want.has(t.name));
    }
    return lib;
  }

  /* Load once at boot; the bar re-renders with whatever is current. */
  loadTexGroups();
