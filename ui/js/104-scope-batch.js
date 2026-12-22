/* =====================================================================
 * DesignBridge Studio - 104-scope-batch.js
 * THE SCOPE & BATCH VIEW (2026.12.16-7)
 *
 * "Mixing folder-wide batch operations into the single-asset BUILD tab
 *  causes accidental overwrites and UI clutter. Isolating this into a
 *  dedicated top-level Studio view gives you deterministic control over
 *  recursion depth and per-category fulfillment."
 *
 * One modal (the header's SCOPE door): a pinned folder picker, a
 * recursion depth control (THIS FOLDER / +1 / +2 / ALL SUBFOLDERS) with
 * a live matched count, and four isolated sub-tabs -
 *
 *   SLOTMAPS      - the batch texture bind, previewed per asset
 *   ANIMATIONS    - the required-clips matrix vs the folder's scope
 *   VFX & SFX     - the policy audit (required triggers, palettes,
 *                   particle caps, gain headroom, showcase links)
 *   STYLE & BUDGET- complexity / part ceilings, off-palette colours
 *
 * - plus COMPILE SCOPE: every asset under the folder re-verified in
 * dependency order (textures, then banks, then geometry), in place.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const SB = { folder: '', depth: 0, tab: 'slotmaps', audit: null, open: false };

  function sbOpen() {
    const modal = document.getElementById('scope-batch-modal');
    if (!modal) return;
    SB.open = true;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    // default to the active asset's folder
    const p = getActiveProject();
    if (p && p.folder && SB.folder === '') SB.folder = p.folder;
    sbPopulateFolders();
    sbRenderDepth();
    sbAudit();
  }
  window.__scopeBatchOpen = sbOpen;   // the calendar's SEND TO SCOPE door

  function sbClose() {
    const modal = document.getElementById('scope-batch-modal');
    if (!modal) return;
    SB.open = false;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function sbPopulateFolders() {
    const sel = document.getElementById('scope-batch-folder');
    if (!sel) return;
    const folders = [''].concat((state.folders || []).filter(Boolean));
    sel.innerHTML = folders.map(f =>
      `<option value="${escapeHtml(f)}" ${f === SB.folder ? 'selected' : ''}>${escapeHtml(f || '(the whole workspace)')}</option>`).join('');
    if (!sel._wired) {
      sel._wired = true;
      sel.addEventListener('change', () => { SB.folder = sel.value; sbAudit(); });
    }
  }

  function sbRenderDepth() {
    const host = document.getElementById('scope-batch-depth');
    if (!host) return;
    const opts = [[0, 'THIS FOLDER'], [1, '+1 LEVEL'], [2, '+2 LEVELS'], [99, 'ALL SUBFOLDERS']];
    host.innerHTML = opts.map(([d, label]) => `
      <button data-sb-depth="${d}" class="px-2 py-0.5 rounded-full font-mono text-[8.5px] font-bold tactile-btn border ${
        SB.depth === d ? 'bg-sky-400/20 text-sky-200 border-sky-400/35'
                       : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:text-zinc-200'}">${label}</button>`).join('');
    host.querySelectorAll('[data-sb-depth]').forEach(b =>
      b.addEventListener('click', () => {
        SB.depth = parseInt(b.dataset.sbDepth, 10);
        sbRenderDepth();
        sbAudit();
      }));
    // the tab pills
    document.querySelectorAll('.scope-tab-btn').forEach(b => {
      const on = b.dataset.scopeTab === SB.tab;
      b.className = `scope-tab-btn px-3 py-1.5 rounded-full font-mono text-[10px] font-bold tactile-btn border ${
        on ? 'bg-white/15 text-white border-white/25' : 'text-zinc-400 border-transparent hover:text-zinc-200'}`;
      if (!b._wired) {
        b._wired = true;
        b.addEventListener('click', () => { SB.tab = b.dataset.scopeTab; sbRenderDepth(); sbRenderBody(); });
      }
    });
  }

  async function sbAudit() {
    const body = document.getElementById('scope-batch-body');
    const matched = document.getElementById('scope-batch-matched');
    if (!body) return;
    body.innerHTML = `<div class="font-mono text-[10px] text-zinc-500 animate-pulse">AUDITING ${escapeHtml(SB.folder || 'the workspace')}…</div>`;
    try {
      const res = await apiCall('/api/scope/audit', {
        method: 'POST',
        body: JSON.stringify({ folder: SB.folder, depth: SB.depth }),
      });
      SB.audit = res;
      if (matched) {
        matched.textContent = `${res.matchedFolders} folder(s) · ${res.matchedAssets} asset(s)`;
        matched.classList.remove('hidden');
      }
      sbRenderBody();
    } catch (err) {
      body.innerHTML = `<div class="font-mono text-[10px] text-red-300">AUDIT FAILED — ${escapeHtml(err.message)}</div>`;
    }
  }

  /* ---- the four sub-tabs ------------------------------------------------ */
  function sbRenderBody() {
    const body = document.getElementById('scope-batch-body');
    const a = SB.audit;
    if (!body) return;
    if (!a || !a.ok) {
      body.innerHTML = `<div class="font-mono text-[10px] text-zinc-500">Pick a folder and a depth, then AUDIT.</div>`;
      return;
    }
    sbRenderDepth();
    const head = (label, n, tone) => `
      <div class="flex items-center gap-2 mb-2">
        <span class="font-mono text-[10px] font-bold text-zinc-300">${label}</span>
        <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full border ${
          n ? (tone === 'warn' ? 'bg-amber-400/10 text-amber-300 border-amber-400/25'
                               : 'bg-red-400/10 text-red-300 border-red-400/25')
            : 'bg-emerald-400/10 text-emerald-300 border-emerald-400/25'}">${n} issue${n === 1 ? '' : 's'}</span>
      </div>`;
    const row = (title, sub, problems, pid) => `
      <div class="px-3 py-2 rounded-xl bg-black/40 border ${problems && problems.length ? 'border-amber-400/25' : 'border-white/[0.07]'} flex items-start gap-2">
        <span class="material-symbols-outlined text-[13px] ${problems && problems.length ? 'text-amber-300' : 'text-emerald-300'} mt-0.5 shrink-0">${problems && problems.length ? 'warning' : 'check_circle'}</span>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[10.5px] text-zinc-100 truncate">${escapeHtml(title)}</div>
          <div class="font-mono text-[9px] text-zinc-500 truncate">${escapeHtml(sub)}</div>
          ${(problems || []).map(p => `<div class="font-mono text-[9px] text-amber-300/80 mt-0.5">· ${escapeHtml(p)}</div>`).join('')}
        </div>
        ${pid ? `<button data-sb-open="${escapeHtml(pid)}" class="px-2 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/10 text-zinc-300 font-mono text-[8.5px] tactile-btn shrink-0">OPEN</button>` : ''}
      </div>`;

    if (SB.tab === 'slotmaps') {
      const s = a.slotmaps || {};
      body.innerHTML = `
        ${head('TEXTURE SLOTMAPS — the batch bind, per asset', 0, 'warn')}
        <div class="font-mono text-[9px] text-zinc-500 mb-2 leading-relaxed">
          ${s.unboundTotal || 0} unbound colour(s) across ${((s.rows || []).length)} model(s)/prop(s).
          The library holds ${(s.textures || []).length} texture(s): ${(s.textures || []).slice(0, 14).map(escapeHtml).join(', ')}${(s.textures || []).length > 14 ? ' …' : ''}.
          The batch mapping door (MAP TEXTURES on the selection, or the bulk modal) applies one strata.slotmap.v2 across every asset here - geometry untouched.</div>
        <div class="flex flex-col gap-1.5">
          ${(s.rows || []).map(r => row(
            `${r.name} (${((r.colours || []).length)} colours, ${r.unbound} unbound)`,
            `${r.folder || '(unfiled)'}`,
            [], r.id)).join('') || '<div class="font-mono text-[10px] text-zinc-600">No models or props in scope.</div>'}
        </div>`;
    } else if (SB.tab === 'animations') {
      const an = a.animations || {};
      body.innerHTML = `
        ${head('ANIMATION FULFILLMENT — required clips vs the folder scope', an.incomplete, 'warn')}
        <div class="flex flex-col gap-1.5">
          ${(an.rows || []).map(r => row(
            `${r.name} — ${r.status === 'complete' ? 'complete' : 'incomplete'}`,
            `${(r.clips || []).length} clip(s)${(r.missing || []).length ? ` · missing: ${(r.missing || []).map(m => m.name || m).join(', ')}` : ''}`,
            (r.missing || []).map(m => `missing required clip '${m.name || m}'`),
            r.id)).join('') || '<div class="font-mono text-[10px] text-zinc-600">No models in scope.</div>'}
        </div>
        <div class="font-mono text-[9px] text-zinc-500 mt-3 leading-relaxed">
          Missing clips are batch-generated through ANIMATE A REVISION - the door merges new clips onto approved geometry without touching existing boxes or pivars.</div>`;
    } else if (SB.tab === 'vfxsfx') {
      const v = a.vfxSfx || {};
      body.innerHTML = `
        ${head('VFX & SFX FULFILLMENT — policy audit', v.issues, 'warn')}
        <div class="font-mono text-[9px] text-zinc-500 mb-2 leading-relaxed">
          Workspace bank vocabulary: ${(v.bankCues && v.bankCues.fx || []).length} fx cue(s), ${(v.bankCues && v.bankCues.sfx || []).length} sfx cue(s).
          ${a.vfxPolicy && a.vfxPolicy.description ? `<br>VFX POLICY: ${escapeHtml(a.vfxPolicy.description)}` : ''}
          ${a.sfxPolicy && a.sfxPolicy.description ? `<br>SFX POLICY: ${escapeHtml(a.sfxPolicy.description)}` : ''}</div>
        <div class="flex flex-col gap-1.5">
          ${[].concat(v.vfx || [], v.sfx || []).map(r => row(
            `${r.name} (${r.kind || 'bank'})`,
            `${r.folder || '(unfiled)'}`,
            r.problems, r.id)).join('') || '<div class="font-mono text-[10px] text-zinc-600">No banks or event references in scope.</div>'}
        </div>`;
    } else if (SB.tab === 'style') {
      const st = a.styleBudget || {};
      const b = st.budget || {};
      body.innerHTML = `
        ${head('STYLE & BUDGET AUDIT — the shape ceiling', st.issues, 'warn')}
        <div class="font-mono text-[9px] text-zinc-500 mb-2 leading-relaxed">
          Resolved budget: CX ${b.default_complexity || 5} of 5 · up to ${b.max_parts || 96} parts ·
          watertight ${b.require_watertight === false ? 'off' : 'required'} · voxel scale ${b.voxel_scale || 16}.
          Set it per folder from the header's quality strip (CX / WT) - this audit judges against the same ladder.</div>
        <div class="flex flex-col gap-1.5">
          ${(st.rows || []).map(r => row(r.name, `${r.folder || '(unfiled)'} · ${r.kind}`, r.problems, r.id)).join('')
            || '<div class="font-mono text-[10px] text-emerald-300/80">Every model and prop in scope fits the budget.</div>'}
        </div>`;
    }
    body.querySelectorAll('[data-sb-open]').forEach(b =>
      b.addEventListener('click', () => {
        sbClose();
        if (typeof openAsset === 'function') openAsset(b.dataset.sbOpen);
      }));
  }

  /* ---- COMPILE SCOPE -----------------------------------------------------
   * (2026.12.21-3) a failed re-verify NAMES ITS ERRORS and they copy:
   * the row lists the first structured error straight off the report,
   * and COPY FAILURES puts every failing asset's fix package (rows,
   * FIX hints, the fix JSON) on the clipboard in one click. */
  async function sbCompile() {
    const btn = document.getElementById('scope-batch-compile');
    const body = document.getElementById('scope-batch-body');
    if (!btn || !body) return;
    btn.disabled = true;
    body.innerHTML = `<div class="font-mono text-[10px] text-zinc-500 animate-pulse">COMPILING ${escapeHtml(SB.folder || 'the workspace')} in dependency order — textures, then banks, then geometry…</div>`;
    try {
      const res = await apiCall('/api/scope/compile', {
        method: 'POST',
        body: JSON.stringify({ folder: SB.folder, depth: SB.depth }),
      });
      const fails = (res.results || []).filter(r => r.after === 'FAIL');
      const sbFailPkg = r => ({
        name: r.name, kind: r.kind, status: 'FAIL',
        errors: (r.errorRows && r.errorRows.length
          ? r.errorRows.filter(e => e.sev !== 'WARN').map(e => ({
              line: e.line || 0, message: e.message, ...(e.fix ? { fix: e.fix } : {}),
            }))
          : (r.error ? [{ line: 0, message: r.error }] : [])),
        warnings: [], source: '',
      });
      const rows = (res.results || []).map(r => {
        const errs = (r.errorRows || []).filter(e => e.sev !== 'WARN');
        const first = errs[0]
          ? `${errs[0].line ? 'line ' + errs[0].line + ': ' : ''}${errs[0].message}`
          : (r.error || '');
        return `
        <div class="px-3 py-1.5 rounded-xl bg-black/40 border ${r.after === 'FAIL' ? 'border-red-500/25' : r.changed ? 'border-amber-400/25' : 'border-white/[0.07]'} flex items-center gap-2">
          <span class="material-symbols-outlined text-[12px] ${r.after === 'FAIL' ? 'text-red-300' : 'text-emerald-300'} shrink-0">${r.after === 'FAIL' ? 'cancel' : 'check_circle'}</span>
          <span class="font-mono text-[10px] text-zinc-200 truncate flex-1" title="${escapeHtml(first)}">${escapeHtml(r.name)} <span class="text-zinc-600">· ${escapeHtml(r.kind)}</span>${r.after === 'FAIL' && first ? `<span class="text-red-300"> — ${escapeHtml(first.slice(0, 110))}</span>` : ''}</span>
          ${r.changed ? `<span class="font-mono text-[8.5px] text-amber-300 shrink-0">${escapeHtml(r.before || '—')} → ${escapeHtml(r.after)}</span>`
                      : `<span class="font-mono text-[8.5px] text-zinc-500 shrink-0">${escapeHtml(r.after)}</span>`}
        </div>`; }).join('');
      body.innerHTML = `
        <div class="flex items-center gap-2 mb-2">
          <div class="font-mono text-[10px] font-bold text-zinc-300 flex-1">COMPILE SCOPE — ${res.compiled} asset(s) re-verified, ${res.changed} changed, ${res.failed} failed</div>
          ${fails.length ? `<button id="sb-copy-failures" class="px-2.5 py-1 rounded-full bg-red-400/15 hover:bg-red-400/30 border border-red-400/35 font-mono text-[9px] font-bold text-red-100 tactile-btn shrink-0" title="Every failing asset's errors - rows, FIX hints, the fix JSON - one paste for your AI">COPY FAILURES (${fails.length})</button>` : ''}
        </div>
        <div class="flex flex-col gap-1">${rows || '<div class="font-mono text-[10px] text-zinc-600">Nothing in scope.</div>'}</div>`;
      const cpy = body.querySelector('#sb-copy-failures');
      if (cpy) cpy.addEventListener('click', async () => {
        const text = dbFixPackagesText(fails.map(sbFailPkg));
        try {
          await copyTextRobust(text);
          toast('FAILURES COPIED',
            `${fails.length} asset(s) - every error row, every FIX hint, the fix JSON. Paste it to your AI.`, 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      });
      toast('SCOPE COMPILED', `${res.compiled} asset(s) re-verified in dependency order · ${res.failed} failed`, res.failed ? 'warn' : 'ok');
      await afterMutation(res, 'SCOPE COMPILED', `${res.compiled} asset(s)`, res.failed ? 'warn' : 'ok');
    } catch (err) {
      body.innerHTML = `<div class="font-mono text-[10px] text-red-300">COMPILE FAILED — ${escapeHtml(err.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  }

  /* ---- the wires --------------------------------------------------------- */
  (function wireScopeBatch() {
    const openBtn = document.getElementById('open-scope-batch-btn');
    if (openBtn) openBtn.addEventListener('click', sbOpen);
    const close = document.getElementById('scope-batch-close');
    if (close) close.addEventListener('click', sbClose);
    const refresh = document.getElementById('scope-batch-refresh');
    if (refresh) refresh.addEventListener('click', sbAudit);
    const compile = document.getElementById('scope-batch-compile');
    if (compile) compile.addEventListener('click', sbCompile);
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && SB.open) sbClose();
    });
    const modal = document.getElementById('scope-batch-modal');
    if (modal) modal.addEventListener('pointerdown', e => {
      if (e.target === modal) sbClose();
    });
  })();
