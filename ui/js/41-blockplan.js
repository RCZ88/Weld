/* =====================================================================
 * DesignBridge Studio - 41-blockplan.js
 * THE BLOCK PLAN - forms + materials allow-list round trip.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * THE BLOCK PLAN
   * The app used to pick the block list and simply hand it over, so the
   * model had no say in what it was given and no reason to think about
   * it - which is how a building ends up naming four textures that are
   * not in the workspace. Asked first, it commits to a palette; stored,
   * that palette becomes the form allow-list and is stated back in every
   * build prompt, so "use these blocks" is true rather than hopeful.
   * =================================================================== */
  async function loadBlockPlan() {
    const p = getActiveProject();
    if (!p || !API.LIVE || resolvedTrack(p) !== 'structure') { state.blockPlan = null; return; }
    try {
      const r = await apiCall('/api/blockplan', {
        method: 'POST', body: JSON.stringify({ projectId: p.id }),
      });
      const plan = r.plan || null;
      state.blockPlan = (plan && ((plan.forms || []).length || (plan.materials || []).length)) ? plan : null;
    } catch { state.blockPlan = null; }
  }

  function openBlockPlan() {
    const p = getActiveProject();
    if (!p) { toast('NO ASSET OPEN', 'Open the structure you are planning.', 'warn'); return; }
    if (resolvedTrack(p) !== 'structure') {
      toast('STRUCTURES ONLY', 'Only a build has blocks and materials to plan.', 'warn');
      return;
    }
    const modal = document.getElementById('blockplan-modal');
    document.getElementById('blockplan-report').classList.add('hidden');
    document.getElementById('blockplan-input').value = '';
    const plan = state.blockPlan;
    document.getElementById('blockplan-current').textContent = plan
      ? `${(plan.forms || []).length} form(s), ${(plan.materials || []).length} material(s) locked in`
      : 'no plan yet';
    modal.classList.remove('hidden'); modal.classList.add('flex');
    setTimeout(() => document.getElementById('blockplan-input').focus(), 40);
  }

  (function wireBlockPlan() {
    const modal = document.getElementById('blockplan-modal');
    if (!modal) return;
    const report = document.getElementById('blockplan-report');
    const close = () => { modal.classList.add('hidden'); modal.classList.remove('flex'); };
    const show = html => { report.innerHTML = html; report.classList.remove('hidden'); };

    document.getElementById('blockplan-close').addEventListener('click', close);
    document.getElementById('blockplan-cancel').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });

    document.getElementById('blockplan-copy').addEventListener('click', async e => {
      const p = getActiveProject(); if (!p) return;
      const btn = e.currentTarget;
      try {
        const r = await withBusy('BUILDING THE ASK…', () => apiCall('/api/blockplan/prompt', {
          method: 'POST',
          body: JSON.stringify({
            projectId: p.id,
            instruction: state.lastInstruction || '',
            styleLock: state.settings.styleLock || '',
            style: activeStyle(),
          }),
        }));
        await navigator.clipboard.writeText(r.prompt || '');
        btn.classList.add('bg-emerald-400/20');
        setTimeout(() => btn.classList.remove('bg-emerald-400/20'), 700);
        toast('ASK COPIED', 'It lists all twelve forms and the textures you actually have', 'ok');
      } catch (err) { show(`<div class="text-red-300">${escapeHtml(err.message)}</div>`); }
    });

    document.getElementById('blockplan-apply').addEventListener('click', async () => {
      const p = getActiveProject(); if (!p) return;
      const text = document.getElementById('blockplan-input').value;
      try {
        const r = await withBusy('LOCKING THE PLAN IN…', () => apiCall('/api/blockplan/apply', {
          method: 'POST', body: JSON.stringify({ projectId: p.id, text }),
        }));
        state.blockPlan = { forms: r.forms || [], materials: r.materials || [] };
        // The allow-list lives in the project style, so apply it there.
        if ((r.forms || []).length) {
          setStyle({ forms: CORE_12.filter(x => r.forms.includes(x)) });
          renderFormsCard();
        }
        let h = `<div class="text-emerald-300 font-semibold mb-1">Locked in.</div>`;
        h += `<div class="text-zinc-300">forms: ${(r.forms || []).map(escapeHtml).join(', ') || '—'}</div>`;
        h += `<div class="text-zinc-400 mt-1">${(r.materials || []).map(m =>
          `${escapeHtml(m.alias)} → ${escapeHtml(m.texture || 'colour only')}`).join('<br>')}</div>`;
        if ((r.rejectedForms || []).length) {
          h += `<div class="text-amber-300 mt-2">not one of the twelve, dropped: ${r.rejectedForms.map(escapeHtml).join(', ')}</div>`;
        }
        if ((r.missingTextures || []).length) {
          h += `<div class="text-amber-300 mt-2">these textures do not exist yet: ${r.missingTextures.map(escapeHtml).join(', ')}<br>`
            + `<span class="text-zinc-400">Make them as texture assets under exactly these names, or the build renders flat colour.</span></div>`;
        }
        show(h);
        document.getElementById('blockplan-current').textContent =
          `${(r.forms || []).length} form(s), ${(r.materials || []).length} material(s) locked in`;
        await refreshPromptPreview();
        toast('PLAN LOCKED IN',
          `${(r.forms || []).length} forms, ${(r.materials || []).length} materials`
          + ((r.missingTextures || []).length ? ` · ${r.missingTextures.length} texture(s) still to make` : ''),
          (r.missingTextures || []).length ? 'warn' : 'ok');
      } catch (err) {
        show(`<div class="text-red-300">${escapeHtml(err.message)}</div>`);
      }
    });
  })();

