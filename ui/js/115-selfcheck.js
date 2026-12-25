/* =====================================================================
 * DesignBridge Studio - 115-selfcheck.js
 * (2026.12.21-1) CHECK MY WORK - the AI EYES, as a button.
 *
 * The studio could always TELL you a revision passed; it could never
 * show you WHAT WAS BUILT or answer "is my design actually any good?"
 * without pasting a prompt to an AI. The strata.selfcheck.v1 door
 * (studio/selfcheck.py) runs the review in-process now: named tests
 * with evidence, measured bounds in voxels AND metres, and a SEEING
 * report - the rendered turnaround, coverage, palette, mirror
 * symmetry, the ASCII footprint. This file is its face:
 *
 *   - the SELF-CHECK key beside EXPORT paints the open asset's card;
 *   - the plan op {"op":"selfcheck"} and the MCP tool selfcheck return
 *     the same JSON for an AI, and COPY REPORT FOR THE AI hands the
 *     operator the text form to paste back.
 * The same review, three doors - the operator's eyes, the plan's data,
 * the agent's tool. Nobody works blind.
 * ===================================================================== */
'use strict';

  const SELF_CHECK_VERSION = 'strata.selfcheck.v1';

  function selfCheckButton() { return document.getElementById('dock-selfcheck-btn'); }

  function selfCheckStateChip(state) {
    const tone = state === 'PASS' ? 'text-emerald-300 bg-emerald-400/10 border-emerald-400/30'
      : state === 'FAIL' ? 'text-red-300 bg-red-400/10 border-red-400/30'
      : state === 'SKIP' ? 'text-zinc-400 bg-white/[0.05] border-white/10'
      : 'text-amber-300 bg-amber-400/10 border-amber-400/30';
    return `<span class="px-1.5 py-0.5 rounded-md border font-mono text-[10px] font-semibold ${tone}">${state}</span>`;
  }

  function selfCheckRowHtml(t) {
    return `<div class="flex items-start gap-2 py-1 border-b border-white/[0.05] last:border-0">
      ${selfCheckStateChip(t.state)}
      <div class="min-w-0 flex-1">
        <div class="font-mono text-[11px] text-zinc-200 font-semibold">${t.name}</div>
        <div class="text-[11px] text-zinc-400 leading-snug break-words">${String(t.detail || '').replace(/</g, '&lt;')}</div>
      </div>
    </div>`;
  }

  function selfCheckTargetHtml(r) {
    const m = r.measures || {};
    const see = r.seeing || {};
    const render = see.render || {};
    const pal = (render.palette || []).slice(0, 6);
    const tele = (see.telemetry || []).slice(0, 4);
    const verdictTone = r.verdict === 'PASS' ? 'text-emerald-300' : r.verdict === 'FAIL' ? 'text-red-300' : 'text-amber-300';
    return `<div class="rounded-2xl bg-black/40 border ${r.verdict === 'PASS' ? 'border-emerald-400/25' : r.verdict === 'FAIL' ? 'border-red-400/30' : 'border-amber-400/25'} p-3 flex flex-col gap-2.5">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="font-mono text-xs font-bold ${verdictTone}">${r.verdict}</span>
        <span class="font-mono text-xs text-zinc-200 font-semibold">${r.target}</span>
        <span class="text-[10px] text-zinc-500 uppercase tracking-wider">${r.kind || '?'}</span>
        ${r.folder ? `<span class="text-[10px] text-zinc-500">${r.folder}</span>` : ''}
      </div>
      ${m.units ? `<div class="font-mono text-[11px] text-zinc-400">bounds ${m.units} · ${m.structure || '-'} · ${m.anim || 'static'}</div>` : ''}
      <div class="flex flex-col gap-0.5">${(r.tests || []).map(selfCheckRowHtml).join('')}</div>
      ${(r.diags || []).length ? `<div class="font-mono text-[10.5px] text-zinc-500 leading-relaxed border-t border-white/[0.06] pt-2">
        ${(r.diags || []).slice(0, 5).map(d => `${String(d.sev || '').toUpperCase()} ${String(d.msg || '').replace(/</g, '&lt;')}`).join('<br>')}
      </div>` : ''}
      ${render.pngUrl ? `<div class="border-t border-white/[0.06] pt-2 flex flex-col gap-1.5">
        <div class="font-mono text-[10px] text-zinc-500 uppercase tracking-wider">SEEING - the turnaround (iso · front · side · top)</div>
        <img src="${API.BASE}${render.pngUrl}" alt="the 4-angle turnaround of ${r.target}"
             class="rounded-xl border border-white/10 w-full" style="max-width:560px">
        <div class="flex items-center gap-3 flex-wrap font-mono text-[10.5px] text-zinc-400">
          ${render.coveragePct != null ? `<span>coverage ${render.coveragePct}%</span>` : ''}
          ${render.mirrorSymmetry != null ? `<span>mirror ${render.mirrorSymmetry}</span>` : ''}
          ${see.gridSymmetry != null ? `<span>grid symmetry ${see.gridSymmetry}</span>` : ''}
          ${pal.length ? `<span class="flex items-center gap-1">palette ${pal.map(p =>
            `<span title="${p.hex} ${(p.share * 100).toFixed(0)}%" class="inline-block w-2.5 h-2.5 rounded-sm border border-white/20" style="background:${p.hex}"></span>`).join('')}</span>` : ''}
        </div>
      </div>` : ''}
      ${tele.length ? `<div class="border-t border-white/[0.06] pt-2 flex flex-col gap-1">
        <div class="font-mono text-[10px] text-zinc-500 uppercase tracking-wider">TELEMETRY</div>
        ${tele.map(t => `<div class="font-mono text-[10.5px] text-zinc-400 whitespace-pre-wrap">${selfCheckTelemetryText(t)}</div>`).join('')}
      </div>` : ''}
      ${see.footprint ? `<details class="border-t border-white/[0.06] pt-2">
        <summary class="font-mono text-[10px] text-zinc-500 uppercase tracking-wider cursor-pointer hover:text-zinc-300">TOP-DOWN FOOTPRINT</summary>
        <pre class="font-mono text-[9px] leading-[1.25] text-zinc-400 mt-1.5 overflow-x-auto">${see.footprint.replace(/</g, '&lt;')}</pre>
      </details>` : ''}
    </div>`;
  }

  function selfCheckTelemetryText(t) {
    if (t.telemetry) return `${t.name} (${t.gen}): ${String(t.telemetry).replace(/</g, '&lt;')}`;
    const bits = [];
    for (const k of ('predictedPeak budget overBudget predictedQuads predictedLights peakDbfs clip').split(' ')) {
      if (t[k] != null) bits.push(`${k}=${t[k]}`);
    }
    return `${t.name} (${t.gen || 'v2'}): ${bits.join(' ') || '(analysis)'}`;
  }

  function selfCheckVerdictBanner(rep) {
    const tone = rep.verdict === 'PASS' ? 'text-emerald-300 border-emerald-400/30 bg-emerald-400/[0.07]'
      : rep.verdict === 'FAIL' ? 'text-red-300 border-red-400/30 bg-red-400/[0.07]'
      : 'text-amber-300 border-amber-400/30 bg-amber-400/[0.07]';
    return `<div class="flex items-center justify-between gap-3 rounded-xl border ${tone} px-3 py-2">
      <div class="font-mono text-xs font-bold tracking-wider">SELF-CHECK ${rep.verdict}</div>
      <div class="font-mono text-[11px] opacity-80">${rep.passed} pass · ${rep.warned} warn · ${rep.failed} fail</div>
    </div>`;
  }

  let _selfCheckModal = null;

  function closeSelfCheck() {
    if (_selfCheckModal) { _selfCheckModal.remove(); _selfCheckModal = null; }
  }

  async function runSelfCheckCard() {
    const p = getActiveProject();
    if (!p) { toast('NOTHING ON STAGE', 'Open an asset first - the self-check reviews what is built.', 'warn'); return; }
    if (!API.LIVE) { toast('NO SERVER', 'The self-check runs through the studio server - start it first.', 'err'); return; }
    const btn = selfCheckButton();
    if (btn) { btn.disabled = true; btn.classList.add('opacity-60'); }
    let rep = null;
    try {
      const r = await apiCall('/api/selfcheck/run', {
        method: 'POST', body: JSON.stringify({ asset: p.id, eyes: true }),
      });
      rep = r && r.ok !== false ? r : null;
      if (!rep) { toast('SELF-CHECK FAILED', (r && r.error) || 'the studio could not review this asset', 'err'); return; }
    } catch (err) {
      toast('SELF-CHECK FAILED', err.message, 'err');
      return;
    } finally {
      if (btn) { btn.disabled = false; btn.classList.remove('opacity-60'); }
    }
    paintSelfCheckCard(rep, `asset: ${p.name}`);
  }

  function paintSelfCheckCard(rep, subtitle) {
    closeSelfCheck();
    const veil = document.createElement('div');
    veil.id = 'selfcheck-modal';
    veil.style.cssText = 'position:fixed;inset:0;z-index:410;background:rgba(8,9,12,.72);display:flex;align-items:center;justify-content:center;padding:28px;';
    const card = document.createElement('div');
    card.style.cssText = 'width:min(880px,94vw);max-height:88vh;overflow-y:auto;position:relative;';
    card.className = 'rounded-3xl bg-[rgba(18,20,26,.97)] border border-white/[0.14] shadow-glass-well backdrop-blur-xl p-5 flex flex-col gap-3';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-3 sticky -top-5 -mx-5 px-5 py-2 bg-[rgba(18,20,26,.97)] border-b border-white/[0.08] z-10" style="top:-20px;border-radius:16px 16px 0 0;margin-top:-20px;padding-top:20px">
        <div class="min-w-0">
          <div class="font-mono text-sm font-bold text-zinc-100">CHECK MY WORK</div>
          <div class="text-[11px] text-zinc-500">${SELF_CHECK_VERSION} · ${subtitle || ''} · BUILD ${window.DB_BUILD || '?'}</div>
        </div>
        <div class="flex items-center gap-2">
          <button id="sc-copy-btn" class="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[11px] font-semibold text-zinc-200 tactile-btn">COPY REPORT FOR THE AI</button>
          <button id="sc-rerun-btn" class="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[11px] font-semibold text-zinc-200 tactile-btn">RE-CHECK</button>
          <button id="sc-close-btn" class="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-zinc-400 hover:text-white tactile-btn flex items-center justify-center" title="Close (Esc)">
            <span class="material-symbols-outlined text-[15px]">close</span>
          </button>
        </div>
      </div>
      ${selfCheckVerdictBanner(rep)}
      <div class="flex flex-col gap-3">${(rep.targets || []).map(selfCheckTargetHtml).join('')}</div>
      ${(rep.notes || []).length ? `<div class="font-mono text-[10.5px] text-zinc-500">${rep.notes.map(n => String(n).replace(/</g, '&lt;')).join(' · ')}</div>` : ''}
      <div class="font-mono text-[10px] text-zinc-600 leading-relaxed border-t border-white/[0.06] pt-2">
        The same review, three doors: this card, the plan op {"op":"selfcheck"} (a read - it rides the
        report rows), and the MCP tool selfcheck. An AI with vision opens seeing.render.pngUrl;
        an AI without it reads the metrics, the footprint and the telemetry.
      </div>`;
    veil.appendChild(card);
    veil.addEventListener('mousedown', e => { if (e.target === veil) closeSelfCheck(); });
    document.body.appendChild(veil);
    _selfCheckModal = veil;
    veil.querySelector('#sc-close-btn').addEventListener('click', closeSelfCheck);
    veil.querySelector('#sc-copy-btn').addEventListener('click', async () => {
      const txt = rep.reportText || JSON.stringify(rep, null, 2);
      // (2026.12.23-9) the big-copy door, compactible - a long self-check
      // report over the cap ships as a digest, never a wall of text.
      const res = await copyBigTextForAi('selfcheck-report', txt, {
        what: 'the self-check report',
        note: 'Paste it to your AI - over the cap it ships as a digest.',
        compactible: true,
      });
      if (!res.split) toast('COPIED', 'The self-check report is on the clipboard - paste it to your AI.', 'ok');
    });
    veil.querySelector('#sc-rerun-btn').addEventListener('click', async () => {
      closeSelfCheck();
      await runSelfCheckCard();
    });
  }

  window.__runSelfCheckCard = runSelfCheckCard;
  window.__paintSelfCheckCard = paintSelfCheckCard;

  const _scKey = e => {
    if (e.key === 'Escape' && _selfCheckModal) { closeSelfCheck(); return true; }
    return false;
  };
  window.addEventListener('keydown', _scKey);

  /* the SELF-CHECK key in the dock (wired in index.html); disabled paint
   * mirrors the export key's style. */
  function wireSelfCheckButton() {
    const b = selfCheckButton();
    if (b && !b.dataset.wired) {
      b.dataset.wired = '1';
      b.addEventListener('click', runSelfCheckCard);
    }
  }
  window.__wireSelfCheckButton = wireSelfCheckButton;
  wireSelfCheckButton();   // static HTML buttons exist - wire at load
