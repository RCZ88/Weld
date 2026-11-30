/* =====================================================================
 * DesignBridge Studio - 34-jsonpick.js
 * PICK BY JSON - select assets from a pasted JSON list.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * PICK BY JSON
   * The AI usually knows which assets belong together before you do - it
   * just named them. Retyping that as fourteen ticked boxes is the slow
   * part, so a pasted list becomes the selection, and optionally the zip.
   * ===================================================================== */
  const JSONPICK_FORMATS = ['glb', 'obj', 'json', 'png', 'repo'];

  /* The prompt text lives on the server with every other prompt, so there is
   * exactly one copy of it and the UI holds none. The wildcard/folder/track
   * matching below is selection logic, not prompt text, and stays here. */
  async function jsonPickPrompt() {
    const r = await apiCall('/api/jsonpick/prompt', { method: 'POST', body: '{}' });
    return r.prompt || '';
  }

  /** One entry of "select" -> the asset ids it matches. */
  function jsonPickMatch(term, rows) {
    const t = String(term || '').trim();
    if (!t) return [];
    const low = t.toLowerCase();
    if (low.startsWith('folder:')) {
      const want = normFolderTerm(t.slice(7));
      return rows.filter(p => {
        const f = (p.folder || '');
        return want === '' ? !f : (f === want || f.startsWith(want + '/'));
      }).map(p => p.id);
    }
    if (low.startsWith('track:')) {
      const want = low.slice(6).trim();
      return rows.filter(p => resolvedTrack(p) === want).map(p => p.id);
    }
    if (t.includes('*')) {
      const rx = new RegExp('^' + t.split('*').map(x =>
        x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
      return rows.filter(p => rx.test(p.name || '') || rx.test(p.id)).map(p => p.id);
    }
    return rows.filter(p => (p.name || '').toLowerCase() === low
      || p.id.toLowerCase() === low).map(p => p.id);
  }

  function normFolderTerm(raw) {
    return String(raw || '').trim().replace(/^\/+|\/+$/g, '');
  }

  /** Parse tolerantly: a fenced block, stray prose around it, or bare json. */
  function jsonPickParse(raw) {
    let txt = String(raw || '').trim();
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(txt);
    if (fence) txt = fence[1].trim();
    if (!txt.startsWith('{') && !txt.startsWith('[')) {
      const i = txt.indexOf('{'), j = txt.lastIndexOf('}');
      if (i >= 0 && j > i) txt = txt.slice(i, j + 1);
    }
    let d = JSON.parse(txt);
    if (Array.isArray(d)) d = { select: d };
    const list = d.select || d.assets || d.ids || d.names || d.match;
    if (!Array.isArray(list) || !list.length) {
      throw new Error('No "select" array found — it must list the asset names.');
    }
    const fmt = String(d.format || d.fmt || 'glb').toLowerCase();
    if (!JSONPICK_FORMATS.includes(fmt)) {
      throw new Error(`format "${fmt}" is not one of ${JSONPICK_FORMATS.join(', ')}`);
    }
    const scope = String(d.versions || d.scope || 'head').toLowerCase() === 'all' ? 'all' : 'head';
    return {
      action: String(d.action || 'select').toLowerCase() === 'download' ? 'download' : 'select',
      format: fmt,
      versions: scope,
      name: String(d.name || d.zipName || '').trim(),
      terms: list.map(String),
    };
  }

  function jsonPickResolve(spec) {
    const rows = Object.values(state.projects || {});
    const hit = [], miss = [];
    spec.terms.forEach(t => {
      const ids = jsonPickMatch(t, rows);
      if (!ids.length) miss.push(t);
      ids.forEach(id => { if (!hit.includes(id)) hit.push(id); });
    });
    return { ids: hit, missing: miss };
  }

  (function wireJsonPick() {
    const modal = document.getElementById('jsonpick-modal');
    const input = document.getElementById('jsonpick-input');
    const report = document.getElementById('jsonpick-report');
    if (!modal) return;

    const show = html => {
      report.innerHTML = html;
      report.classList.remove('hidden');
    };
    const close = () => { modal.classList.add('hidden'); modal.classList.remove('flex'); };

    function read() {
      const spec = jsonPickParse(input.value);
      const res = jsonPickResolve(spec);
      return { spec, res };
    }

    function describe(spec, res) {
      const names = res.ids.map(id => (state.projects[id] || {}).name || id);
      let h = `<div class="text-zinc-200 font-semibold mb-1">${res.ids.length} asset(s) matched</div>`;
      h += `<div class="text-zinc-400 mb-2">${names.map(escapeHtml).join(', ') || '—'}</div>`;
      h += `<div class="text-zinc-500">action ${escapeHtml(spec.action)} · format ${escapeHtml(spec.format.toUpperCase())} · versions ${escapeHtml(spec.versions)}`;
      if (spec.name) h += ` · zip “${escapeHtml(spec.name)}”`;
      h += '</div>';
      if (res.missing.length) {
        h += `<div class="text-amber-300 mt-2">no match for: ${res.missing.map(escapeHtml).join(', ')}</div>`;
      }
      return h;
    }

    document.getElementById('open-jsonpick-btn').addEventListener('click', () => {
      report.classList.add('hidden');
      modal.classList.remove('hidden'); modal.classList.add('flex');
      setTimeout(() => input.focus(), 40);
    });
    document.getElementById('jsonpick-close').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });

    document.getElementById('jsonpick-check').addEventListener('click', () => {
      try { const { spec, res } = read(); show(describe(spec, res)); }
      catch (err) { show(`<div class="text-red-300">${escapeHtml(err.message)}</div>`); }
    });

    const apply = async download => {
      let spec, res;
      try { ({ spec, res } = read()); }
      catch (err) { show(`<div class="text-red-300">${escapeHtml(err.message)}</div>`); return; }
      if (!res.ids.length) { show(describe(spec, res)); return; }
      state.selection = res.ids.slice();
      state.selectMode = true;
      document.getElementById('left-select-btn').classList.add('bg-white/20');
      renderAll();
      if (res.missing.length) {
        toast('PARTIAL MATCH', `${res.ids.length} picked · no match for ${res.missing.length}`, 'warn');
      } else {
        toast('PICKED', `${res.ids.length} asset(s) selected`, 'ok');
      }
      if (download || spec.action === 'download') {
        exportAssets(res.ids, spec.format, spec.versions, null, spec.name);
      }
      close();
    };
    document.getElementById('jsonpick-select').addEventListener('click', () => apply(false));
    document.getElementById('jsonpick-go').addEventListener('click', () => apply(true));

    document.getElementById('copy-jsonpick-btn').addEventListener('click', async e => {
      try {
        const btn = e.currentTarget;
        await navigator.clipboard.writeText(await jsonPickPrompt());
        btn.classList.add('bg-emerald-400/20');
        setTimeout(() => btn.classList.remove('bg-emerald-400/20'), 700);
        toast('JSON-PICK PROMPT COPIED',
          'It lists your real asset names, so the AI cannot invent one', 'ok');
      } catch {
        toast('COPY FAILED', 'Clipboard was refused — select the text manually', 'err');
      }
    });
  })();

