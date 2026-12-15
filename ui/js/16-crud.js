/* =====================================================================
 * DesignBridge Studio - 16-crud.js
 * J/K/L/M. CRUD, checkout, fork/merge, branch map, diff, compile.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * J. PROJECT CRUD, CHECKOUT, FORK & MERGE
   * ===================================================================== */
  function requireServer() {
    if (!API.LIVE) {
      toast('NO SERVER', 'Start studio_server.py — nothing can be saved or compiled without it.', 'err');
      return false;
    }
    return true;
  }
  async function afterMutation(boot, title, detail, tone = 'ok') {
    // (2026.12.15-2) THE CREATION DIFF - captured BEFORE the state is
    // applied, so the library navigator (93-library-nav.js) can direct
    // the tree to whatever this round created.
    const beforeIds = Object.keys(state.projects);
    applyBootstrapState(boot);
    // Mutations answer slim for everything except the touched asset; the
    // open asset's rail and chat must not go quiet because of that.
    const ap = getActiveProject();
    if (ap) await ensureProjectLoaded(ap.id);
    state.selectedDagCommitId = getActiveProject()?.headCommitId || null;
    renderAll(); await rebuildStage(); await refreshPromptPreview();
    toast(title, detail, tone);
    // The reveal happens after the paint, so the flash ring lands on a
    // tree that already carries the new asset.
    if (typeof afterMutationReveal === 'function') { try { afterMutationReveal(beforeIds); } catch {} }
    if (typeof afterMutationMeta === 'function') { try { afterMutationMeta(); } catch {} }
  }

  async function renameProject(pid) {
    const p = state.projects[pid]; if (!p || !requireServer()) return;
    const next = await askText({
      icon: 'edit', title: 'Rename asset',
      confirmLabel: 'RENAME',
      body: p.folder ? `in ${p.folder}` : 'unfiled',
      label: 'Asset name', value: p.name,
      help: 'Lower snake_case. This is what every export is called.',
    });
    if (!next || !next.trim() || next.trim() === p.name) return;
    try {
      const boot = await apiCall(`/api/projects/${encodeURIComponent(pid)}`, { method: 'PATCH', body: JSON.stringify({ name: next.trim() }) });
      await afterMutation(boot, 'ASSET RENAMED', `Now "${state.projects[pid]?.name || next.trim()}"`);
    } catch (err) { toast('RENAME FAILED', err.message, 'err'); }
  }

  function moveProject(pid) {
    const p = state.projects[pid]; if (!p || !requireServer()) return;
    openFolderPicker(pid);
  }

  async function duplicateProject(pid) {
    if (!state.projects[pid] || !requireServer()) return;
    try {
      const boot = await apiCall(`/api/projects/${encodeURIComponent(pid)}/duplicate`, { method: 'POST', body: JSON.stringify({}) });
      await afterMutation(boot, 'ASSET DUPLICATED', `Opened ${getActiveProject()?.name || ''}`);
    } catch (err) { toast('DUPLICATE FAILED', err.message, 'err'); }
  }

  async function deleteProject(pid) {
    const p = state.projects[pid]; if (!p || !requireServer()) return;
    if (Object.keys(state.projects).length <= 1) { toast('CANNOT DELETE', 'At least one asset must remain', 'warn'); return; }
    if (!await askConfirm({
      title: 'Delete asset', danger: true,
      body: `${p.name} and all ${commitCountOf(p)} of its revisions, from disk.\nThis cannot be undone.`,
    })) return;
    try {
      const boot = await apiCall(`/api/projects/${encodeURIComponent(pid)}`, { method: 'DELETE' });
      state.branchFilter = 'ALL';
      await afterMutation(boot, 'ASSET DELETED', p.name, 'warn');
    } catch (err) { toast('DELETE FAILED', err.message, 'err'); }
  }

  async function checkoutCommit(cid, quiet = false) {
    const p = getActiveProject(); if (!p || !requireServer()) return;
    const target = p.commits.find(x => x.id === cid); if (!target) return;
    try {
      const boot = await apiCall('/api/checkout', { method: 'POST', body: JSON.stringify({ projectId: p.id, commitId: cid }) });
      applyBootstrapState(boot);
      state.selectedDagCommitId = cid;
      selectedPart = null;
      renderAll(); await rebuildStage(); await refreshPromptPreview();
      if (!quiet) toast('CHECKED OUT', `${p.name} → ${target.tag} (${target.branch})`);
    } catch (err) { toast('CHECKOUT FAILED', err.message, 'err'); }
  }

  async function promptFork(sourceCid) {
    const p = getActiveProject(); if (!p || !requireServer()) return;
    const src = p.commits.find(x => x.id === sourceCid) || getActiveCommit();
    const suggested = `exp/${(p.name.split('_')[0] || 'alt')}-${Object.keys(p.branches).length + 1}`;
    const name = await askText({
      icon: 'call_split', title: 'Fork a branch',
      body: `from ${src.tag}`, label: 'Branch name', value: suggested,
      confirmLabel: 'FORK',
    });
    if (!name || !name.trim()) return;
    const clean = name.trim().replace(/\s+/g, '-').toLowerCase();
    if (p.branches[clean]) { toast('BRANCH EXISTS', clean, 'warn'); return; }
    try {
      const boot = await apiCall('/api/branches/fork', {
        method: 'POST',
        body: JSON.stringify({ projectId: p.id, sourceCommitId: src.id, branchName: clean }),
      });
      state.branchFilter = 'ALL';
      await afterMutation(boot, 'BRANCH FORKED', `Created "${clean}" at ${src.tag}`);
      renderBranchMap();
    } catch (err) { toast('FORK FAILED', err.message, 'err'); }
  }

  async function mergeIntoMain(src) {
    const p = getActiveProject(); if (!p || !requireServer()) return;
    if (src.branch === 'main') { toast('ALREADY ON MAIN', src.tag, 'warn'); return; }
    try {
      const boot = await apiCall('/api/branches/merge', {
        method: 'POST', body: JSON.stringify({ projectId: p.id, sourceCommitId: src.id }),
      });
      await afterMutation(boot, 'MERGED INTO MAIN', `${src.branch} (${src.tag}) → main`);
      renderBranchMap();
    } catch (err) { toast('MERGE FAILED', err.message, 'err'); }
  }

  /* =====================================================================
   * K. VISUAL BRANCH MAP
   * ===================================================================== */
  async function renderBranchMap() {
    const p = getActiveProject(); if (!p) return;
    // The map draws every commit; the slim bootstrap carries only the head,
    // so pull the full history on the first open.
    await ensureProjectLoaded(p.id);
    const svg = document.getElementById('dag-svg');
    document.getElementById('dag-project-badge').textContent = `${p.name} · ${Object.keys(p.branches).length} branch${Object.keys(p.branches).length === 1 ? '' : 'es'}`;

    const order = Object.keys(p.branches);
    const laneH = 128, colW = 148, x0 = 95, y0 = 85;
    const pos = {};
    p.commits.forEach((cm, i) => {
      const lane = Math.max(0, order.indexOf(cm.branch));
      pos[cm.id] = { x: x0 + i * colW, y: y0 + lane * laneH, lane };
    });
    const W = Math.max(680, x0 + p.commits.length * colW + 80);
    const H = Math.max(360, y0 + order.length * laneH + 60);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.minWidth = W + 'px';

    let out = '';
    order.forEach((bn, i) => {
      const col = p.branches[bn].color || '#d4d4d8';
      const y = y0 + i * laneH;
      out += `<line x1="24" y1="${y}" x2="${W - 24}" y2="${y}" stroke="${col}" stroke-opacity="0.14" stroke-dasharray="4,5" stroke-width="1.5"/>`;
      out += `<rect x="16" y="${y - 38}" rx="8" ry="8" width="${Math.max(66, bn.length * 7.2 + 20)}" height="20" fill="${col}1f" stroke="${col}55" stroke-width="1"/>`;
      out += `<text x="26" y="${y - 25}" fill="${col}" font-family="JetBrains Mono" font-size="10" font-weight="700">${escapeHtml(bn)}</text>`;
    });
    p.commits.forEach(cm => {
      const to = pos[cm.id];
      const col = (p.branches[cm.branch] && p.branches[cm.branch].color) || '#d4d4d8';
      const edge = (fromId, dashed) => {
        if (!fromId || !pos[fromId]) return;
        const fr = pos[fromId]; const mx = (fr.x + to.x) / 2;
        out += `<path d="M ${fr.x} ${fr.y} C ${mx} ${fr.y}, ${mx} ${to.y}, ${to.x} ${to.y}" fill="none" stroke="${col}" stroke-width="${dashed ? 2 : 2.8}" stroke-opacity="${dashed ? 0.55 : 0.8}" ${dashed ? 'stroke-dasharray="5,4"' : ''}/>`;
      };
      edge(cm.parentId, false);
      if (cm.mergeParentId) edge(cm.mergeParentId, true);
    });
    p.commits.forEach(cm => {
      const pt = pos[cm.id];
      const col = (p.branches[cm.branch] && p.branches[cm.branch].color) || '#d4d4d8';
      const isHead = cm.id === p.headCommitId;
      const isSel = cm.id === state.selectedDagCommitId;
      const ring = isSel ? '#ffffff' : (isHead ? '#f4f4f5' : col);
      out += `
        <g class="dag-node" data-dag-cid="${escapeHtml(cm.id)}">
          ${isHead ? `<circle cx="${pt.x}" cy="${pt.y}" r="22" fill="${col}" fill-opacity="0.12" stroke="#f4f4f5" stroke-width="1.4" stroke-dasharray="3,3"/>` : ''}
          <circle cx="${pt.x}" cy="${pt.y}" r="14" fill="#101218" stroke="${ring}" stroke-width="${isSel ? 3 : 2.2}"/>
          <circle cx="${pt.x}" cy="${pt.y}" r="5.5" fill="${cm.status === 'PASS' ? '#10b981' : '#f87171'}"/>
          <text x="${pt.x}" y="${pt.y + 30}" text-anchor="middle" fill="#ffffff" font-family="JetBrains Mono" font-size="11" font-weight="700">${escapeHtml(cm.tag)}${isHead ? ' ★' : ''}</text>
          <text x="${pt.x}" y="${pt.y + 44}" text-anchor="middle" fill="#a1a1aa" font-family="JetBrains Mono" font-size="9">${escapeHtml(cm.note.slice(0, 20))}${cm.note.length > 20 ? '…' : ''}</text>
        </g>`;
    });
    svg.innerHTML = out;
    svg.querySelectorAll('.dag-node').forEach(n => {
      n.addEventListener('click', () => { state.selectedDagCommitId = n.dataset.dagCid; renderBranchMap(); });
      n.addEventListener('dblclick', () => { checkoutCommit(n.dataset.dagCid); closeBranchMap(); });
    });

    const sel = p.commits.find(x => x.id === state.selectedDagCommitId) || getActiveCommit();
    if (!sel) return;
    state.selectedDagCommitId = sel.id;
    document.getElementById('dag-insp-id').textContent = sel.tag;
    document.getElementById('dag-insp-branch').textContent = sel.branch;
    document.getElementById('dag-insp-note').textContent = sel.note;
    const parentTag = sel.parentId ? (p.commits.find(x => x.id === sel.parentId)?.tag || 'none') : 'ROOT';
    document.getElementById('dag-insp-meta').textContent = `${sel.time} · parent ${parentTag} · ${sel.bounds} · ${sel.struct}`;
    document.getElementById('dag-insp-dsl').textContent = sel.dsl || '(empty)';
    const tw = document.getElementById('dag-insp-thumb-wrap');
    const ti = document.getElementById('dag-insp-thumb');
    if (sel.thumbnail) { ti.src = API.BASE + sel.thumbnail; tw.classList.remove('hidden'); }
    else tw.classList.add('hidden');
    const st = document.getElementById('dag-insp-status');
    st.textContent = sel.status;
    st.className = `font-mono text-[11px] font-bold px-2 py-0.5 rounded-full ${sel.status === 'PASS' ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/40' : 'bg-red-950/80 text-red-300 border border-red-500/40'}`;
    document.getElementById('dag-merge-btn').classList.toggle('hidden', sel.branch === 'main');
  }

  /* =====================================================================
   * L. DIFF
   * ===================================================================== */
  function populateDiffSelectors(forceBase = null, forceHead = null) {
    const p = getActiveProject(); if (!p) return;
    const base = document.getElementById('diff-base-select');
    const head = document.getElementById('diff-head-select');
    const opts = p.commits.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.tag)} (${escapeHtml(c.branch)})</option>`).join('');
    base.innerHTML = opts; head.innerHTML = opts;
    const h = forceHead || p.headCommitId;
    const hObj = p.commits.find(c => c.id === h);
    base.value = forceBase || (hObj && hObj.parentId) || p.commits[0].id;
    head.value = h;
    renderDiff();
  }

  function renderDiff() {
    const p = getActiveProject(); if (!p) return;
    const a = p.commits.find(c => c.id === document.getElementById('diff-base-select').value);
    const b = p.commits.find(c => c.id === document.getElementById('diff-head-select').value);
    const slot = document.getElementById('diff-output-slot');
    if (!a || !b) { slot.innerHTML = ''; return; }
    const la = (a.dsl || '').split('\n'), lb = (b.dsl || '').split('\n');
    let html = '', adds = 0, dels = 0;
    for (let i = 0; i < Math.max(la.length, lb.length); i++) {
      const x = la[i], y = lb[i];
      if (x === y) html += `<div class="px-2 py-0.5 text-zinc-500">&nbsp;&nbsp;${escapeHtml(x || '')}</div>`;
      else {
        if (x !== undefined) { html += `<div class="px-2 py-0.5 rounded bg-red-950/40 text-red-300">- ${escapeHtml(x)}</div>`; dels++; }
        if (y !== undefined) { html += `<div class="px-2 py-0.5 rounded bg-emerald-950/40 text-emerald-300">+ ${escapeHtml(y)}</div>`; adds++; }
      }
    }
    slot.innerHTML = `<div class="flex items-center gap-3 pb-2 mb-2 border-b border-white/10 font-mono text-[10.5px]">
        <span class="text-emerald-400">+${adds}</span><span class="text-red-400">-${dels}</span>
        <span class="text-zinc-500">${escapeHtml(a.tag)} → ${escapeHtml(b.tag)}</span></div>${html}`;
  }
  document.getElementById('diff-base-select').addEventListener('change', renderDiff);
  document.getElementById('diff-head-select').addEventListener('change', renderDiff);

  /* =====================================================================
   * M. COMPILE — the real compiler runs server-side
   * ===================================================================== */
  async function compileAndCommit(rawText, note = '') {
    const p = getActiveProject(); if (!p) return;
    if (!rawText || !rawText.trim()) {
      toast('EMPTY CASSETTE', 'Paste the model\'s reply into Step 2 first.', 'warn');
      return;
    }
    if (!requireServer()) return;

    const btn = document.getElementById('compile-btn');
    btn.disabled = true;
    const heavy = resolvedTrack(p) === 'structure';
    busyOn(heavy ? 'BUILDING STRUCTURE…' : 'COMPILING…',
           heavy ? 'blocks, meshing and preview' : p.name);
    try {
      const boot = await apiCall('/api/compile', {
        method: 'POST',
        body: JSON.stringify({
          projectId: p.id,
          rawAiResponse: rawText,
          userPrompt: state.lastInstruction || '',
          engineeredPrompt: state.promptText || '',
          mode: state.activeMode,
          note: note || state.lastInstruction.slice(0, 52) || 'Compiled revision',
          autoFork: document.getElementById('toggle-autofork').checked,
          style: activeStyle(),
          styleLock: state.settings.styleLock || '',
          thumbnail: captureThumbnail(),
        }),
      });
      applyBootstrapState(boot);
      const np = getActiveProject(); const hc = getActiveCommit();
      state.selectedDagCommitId = hc.id;
      document.getElementById('ai-cassette-input').value = '';
      document.getElementById('commit-note-input').value = '';
      renderAll(); await rebuildStage(); await refreshPromptPreview();
      showNext(hc, np);
      if (hc.status === 'PASS') {
        toast('COMPILED & SAVED', `${np.name} → ${hc.tag} on ${np.activeBranch} · ${hc.struct}`, 'ok');
      } else {
        toast('COMPILE FAILED', `${hc.errors} error(s) — see the panel below the compile button.`, 'err');
      }
      document.getElementById('next-card').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (err) {
      toast('COMPILE ERROR', err.message, 'err');
    } finally {
      busyOff();
      btn.disabled = false;
    }
  }

