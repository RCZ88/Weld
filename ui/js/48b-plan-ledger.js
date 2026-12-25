/* =====================================================================
 * DesignBridge Studio - 48b-plan-ledger.js
 * THE RUNNER'S LEFT LEDGER + THE LIVE RUN. (2026.12.23-6)
 *
 * THE BUG this file exists to kill: "automation sidebar renders nothing.
 * The left panel of the automation popup is empty across every round,
 * while the runner clearly executed... Steps run, state exists, nothing
 * is drawn" - and "the list of steps in the stage is not showing on the
 * side and its only shown when we're done with something."
 *
 * WHAT LANDS HERE (the painters + the live plumbing; 48 keeps walking):
 *   - THE RAIL LEDGER: one row per STEP - plan number + op as the chip
 *     (stepChip, reused), a one-line clipped detail (target first), the
 *     step's ms at the right edge, and a state tone (done=green ✓,
 *     failed=red ✗, read=teal ✓ - the studio's cyan-family accent, the
 *     one the history log already uses for READ/COPY rows - and
 *     not-run=grey ·). Stage pages render as section dividers - title,
 *     the DATE it ran, its step range - with the steps nested under
 *     them; ask/relay stops are their own small section with the
 *     question and, once answered, the answer inline.
 *   - FAILED rows expand on click to the exact error string, with a
 *     COPY button (copyTextRobust) so it can be pasted to the AI.
 *   - READ rows expand to a summary line computed from row.data (the
 *     same spirit as planDataRow) plus a VIEW FULL DATA button that
 *     opens the whole JSON in a modal with a COPY.
 *   - A PER-ROUND HEADER: "ROUND N" (or "PLAN" without a session) with
 *     pages / steps ran / steps failed / wall time.
 *   - THE LIVE RUN (contract §1): apply with live:true, then poll
 *     /api/runbook/live every ~800ms and paint each finished step row
 *     as it arrives; the final result is absorbed through the existing
 *     absorbPlanResult. FEATURE-DETECTED: any surprise shape falls back
 *     to 48's exact synchronous path, so nothing regresses before the
 *     server work lands.
 *   - SESSION ROUNDS (contract §2): a session opened view-only renders
 *     the LATEST round's ledger from round.report.steps, older rounds
 *     as collapsed one-liners that expand on click; a round whose
 *     report was lost is re-fetched with {action:'round_report'} and
 *     marked with a RECOVERED chip.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* -- ledger state ------------------------------------------------- */
  let planLedgerExpanded = new Set();     // expansion keys currently open
  let planLedgerRoundOpen = null;        // an old session round opened in the rail
  let planLedgerLive = null;             // { job, ran, total, startedAt } while polling
  let planLedgerRowReg = new Map();      // expansion key -> the row object (COPY/VIEW)
  const planLedgerRecovered = new Map(); // 'sid#n' -> {report,partial,source,recovered} | null(pending) | {missing:true}

  const PLAN_LEDGER_STOP_OPS = new Set(['ask_human', 'relay', 'prompt', 'role', 'restyle', 'fixbatch']);

  function planLedgerReset() {
    planLedgerExpanded = new Set();
    planLedgerRoundOpen = null;
    planLedgerLive = null;
    planLedgerRowReg = new Map();
  }

  /* -- row geometry ------------------------------------------------- */

  /** The step's plan number, off the server's own "N. op" title. */
  function planLedgerStepNum(r) {
    const m = /^(\d+)\./.exec(String((r && (r.title || r.step)) || ''));
    return m ? Number(m[1]) : null;
  }

  /** done | failed | read | notrun - from ok, or from a report's state
   *  string when ok never rode along ('not run' normalised). */
  function planLedgerState(r) {
    if (r && r.ok === undefined && typeof r.state === 'string' && r.state) {
      const st = r.state.trim().toLowerCase().replace(/\s+/g, '');
      if (st === 'failed') return 'failed';
      if (st === 'read') return 'read';
      if (st === 'done' || st === 'ask' || st === 'note') return 'done';
      return 'notrun';
    }
    if (!r || r.ok === null || r.ok === undefined) return 'notrun';
    if (r.ok === false) return 'failed';
    return (typeof PLAN_READ_OPS === 'object' && PLAN_READ_OPS.has(r.op)) ? 'read' : 'done';
  }

  /** Report rows speak {state, changed, step}; plan rows speak {ok,
   *  changes, title}. Normalise so the one row painter can serve both. */
  function planLedgerNormRow(raw) {
    const r = Object.assign({}, raw || {});
    if (!r.title && r.step) r.title = r.step;      // strata.report.v2 steps
    if (r.ok === undefined && typeof r.state === 'string' && r.state) {
      const st = r.state.trim().toLowerCase().replace(/\s+/g, '');
      if (st === 'failed') r.ok = false;
      else if (st === 'done' || st === 'read' || st === 'ask' || st === 'note') r.ok = true;
      else r.ok = null;
    }
    if (!r.changes && r.changed) r.changes = r.changed;
    return r;
  }

  /* -- the read rows' one-line summary, from row.data (the planDataRow
   *    spirit: counts with the names on the button one click away) -- */
  function planLedgerReadSummary(r) {
    const d = r && r.data;
    if (d === null || d === undefined) return '';
    try {
      if (r.op === 'find' && Array.isArray(d)) {
        const hits = d.filter(x => x && x.found).length;
        return `${hits}/${d.length} found`;
      }
      if (r.op === 'errors' && d && typeof d === 'object' && !Array.isArray(d)) {
        const errs = (d.total !== undefined) ? d.total : planArr(d.assets).length;
        return `${errs} error(s), ${planArr(d.assets).length} asset(s)`
          + (planArr(d.folders).length ? `, ${planArr(d.folders).length} folder(s)` : '');
      }
      if (r.op === 'context' && d.library) {
        return `${d.library.matchingTotal ?? 0} matching asset(s)`
          + `, ${planArr(d.library.textures).length} texture(s)`
          + `, ${planArr(d.library.folders).length} folder(s)`;
      }
      if (Array.isArray(d)) {
        const total = d.length;
        const bad = d.filter(x => x && (x.status === 'FAIL' || x.ok === false)).length;
        return `${total} row(s)` + (bad ? `, ${bad} failing` : '');
      }
      if (Array.isArray(d.targets)) {
        const up = s => String((s && s.status) || '').toUpperCase();
        const pass = d.targets.filter(t => up(t) === 'PASS').length;
        const warn = d.targets.filter(t => up(t) === 'WARN').length;
        const fail = d.targets.filter(t => up(t) === 'FAIL').length;
        return `${d.targets.length} target(s): ${pass} pass ${warn} warn ${fail} fail`;
      }
      if (Array.isArray(d.assets)) return `${d.count ?? d.assets.length} of ${d.total ?? d.assets.length} asset(s)`;
      if (Array.isArray(d.textures)) return `${d.count ?? d.textures.length} of ${d.total ?? d.textures.length} texture(s)`;
      if (Array.isArray(d.rows)) return `${d.rows.length} row(s)`;
      if (d.tree && typeof d.tree === 'object')
        return `${Object.keys(d.tree).length} folder(s), `
          + `${Object.values(d.tree).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0)} asset(s)`;
      if (Array.isArray(d.folders)) return `${d.folders.length} folder(s)`;
      if (Array.isArray(d.issues)) return `${d.issues.length} issue(s)`;
      if (Array.isArray(d.findings)) {
        const hits = d.findings.filter(x => x && x.found).length;
        return `${hits}/${d.findings.length} found`;
      }
      if (d.total !== undefined) return `${d.total} total`;
    } catch { /* the summary line is a nicety - never a breaker */ }
    return '';
  }

  /* -- one row ------------------------------------------------------- */

  function planLedgerFmtMs(ms) {
    const n = Number(ms);
    if (!isFinite(n) || n < 0) return '';
    if (n < 1000) return Math.round(n) + 'ms';
    const s = n / 1000;
    if (s < 60) return s.toFixed(1) + 's';
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'm ' + String(Math.round(s % 60)).padStart(2, '0') + 's';
    return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  }

  function planLedgerMsHtml(r) {
    const ms = r && r.ms;
    if (ms === null || ms === undefined || ms === '') return '';
    const txt = planLedgerFmtMs(ms) || String(ms);
    return `<span class="font-mono text-[8px] text-zinc-600 shrink-0" title="this step took ${escapeHtml(txt)}">${escapeHtml(txt)}</span>`;
  }

  /** The clipped one-liner: the TARGET first when the detail does not
   *  already name it, then the step's own sentence. */
  function planLedgerDetailLine(r) {
    let d = String((r && (r.detail || r.title)) || '');
    const tgt = String((r && r.target) || '').trim();
    if (tgt && d.toLowerCase().indexOf(tgt.toLowerCase()) < 0) d = tgt + ' — ' + d;
    return d;
  }

  /** The expandable body of a row: the exact error + COPY for a failed
   *  step, the summary + VIEW FULL DATA for a read, the long detail for
   *  the rest. Empty string = the row does not expand. */
  function planLedgerRowBodyHtml(r, st, key) {
    const det = String((r && r.detail) || '');
    const btn = (label, attr, tone) =>
      `<button class="self-start px-1.5 py-0.5 rounded-full border font-mono text-[8px] font-bold tactile-btn ${tone}" ${attr}>${label}</button>`;
    if (st === 'failed') {
      return `<div class="font-mono text-[8.5px] text-red-200 leading-snug break-words whitespace-pre-wrap">${escapeHtml(det || '(no error text rode the report)')}</div>`
        + btn('COPY THE ERROR', `data-pl-copy="${escapeHtml(key)}"`,
              'bg-red-400/15 hover:bg-red-400/25 border-red-400/30 text-red-100');
    }
    if (st === 'read') {
      const sum = planLedgerReadSummary(r);
      const data = (r && r.data) !== undefined && (r && r.data) !== null;
      return (sum ? `<div class="font-mono text-[8.5px] text-teal-300/80 leading-snug">SUMMARY · ${escapeHtml(sum)}</div>` : '')
        + (data ? btn('VIEW FULL DATA', `data-pl-view="${escapeHtml(key)}"`,
              'bg-teal-400/15 hover:bg-teal-400/25 border-teal-400/30 text-zinc-100')
        + btn('COPY THE DATA', `data-pl-copydata="${escapeHtml(key)}"`,
              'bg-white/[0.06] hover:bg-white/[0.15] border-white/10 text-zinc-300')
              : '');
    }
    if (det && det.length > 46) {
      return `<div class="font-mono text-[8.5px] text-zinc-400 leading-snug break-words whitespace-pre-wrap">${escapeHtml(det)}</div>`;
    }
    return '';
  }

  /** One LEDGER row. opts: { key (expansion key), jump (page index of
   *  the row's page in the CURRENT plan, when it belongs to it) }. */
  function planLedgerRowHtml(r0, n, opts = {}) {
    const r = planLedgerNormRow(r0);
    const key = opts.key != null ? String(opts.key) : 'p' + (n != null ? n : planLedgerStepNum(r) || '');
    const st = planLedgerState(r);
    const body = planLedgerRowBodyHtml(r, st, key);
    const open = planLedgerExpanded.has(key);
    const toneCls = st === 'failed' ? 'border-red-400/30 bg-red-400/[0.05]'
      : st === 'done' ? 'border-emerald-400/20 bg-emerald-400/[0.03]'
      : st === 'read' ? 'border-teal-400/20 bg-teal-400/[0.03]'
      : 'border-white/[0.06] bg-black/25';
    const chip = (typeof stepChip === 'function') ? stepChip(r, n != null ? n : null) : '';
    planLedgerRowReg.set(key, r);
    const line = planLedgerDetailLine(r);
    return `
      <div class="rounded-lg border ${toneCls} overflow-hidden" data-pl-step="${escapeHtml(key)}">
        <button class="w-full px-1.5 py-1 flex items-center gap-1.5 text-left tactile-btn hover:bg-white/[0.04]"
          data-pl-row="${escapeHtml(key)}"${opts.jump != null ? ` data-pl-jump="${opts.jump}"` : ''}
          title="${escapeHtml(line.slice(0, 300))}${body ? ' — click for the details' : ''}">
          ${chip}
          <span class="font-mono text-[9px] ${st === 'failed' ? 'text-red-300' : st === 'read' ? 'text-teal-300/90' : 'text-zinc-300'} truncate flex-1 min-w-0">${escapeHtml(line)}</span>
          ${planLedgerMsHtml(r)}
          ${body ? `<span class="material-symbols-outlined text-[11px] text-zinc-600 shrink-0">${open ? 'expand_less' : 'expand_more'}</span>` : ''}
        </button>
        ${body ? `<div class="${open ? 'flex' : 'hidden'} px-1.5 pb-1.5 pt-0.5 flex-col gap-1 border-t border-white/[0.05]" data-pl-body="${escapeHtml(key)}">${body}</div>` : ''}
      </div>`;
  }

  /* -- the sections -------------------------------------------------- */

  /** A stage page as a section divider: title, the DATE it ran, the
   *  step range - the page button keeps its click-to-jump - with the
   *  steps nested under it. */
  function planLedgerStageHtml(p, i, rows, opts = {}) {
    const active = planState && planState.cursor === i && !planState._sessionViewOnly;
    const pageRows = planArr(rows).slice(p.from - 1, p.to - 1);
    const nested = [];
    pageRows.forEach((r, k) => {
      if (k === 0 && r.op === 'stage') return;            // the divider is this row
      if (PLAN_LEDGER_STOP_OPS.has(r.op)) return;         // stops own their own pages
      nested.push({ r, n: p.from + k });
    });
    const ran = pageRows.some(r => r.ok !== null && r.ok !== undefined);
    const ranN = nested.filter(x => x.r.ok !== null && x.r.ok !== undefined).length;
    const badN = nested.filter(x => x.r.ok === false).length;
    const liveHere = planLedgerLive && planLedgerLive.page === i;
    const sub = `steps ${p.from}–${p.to - 1}`
      + (p.ranAt ? ` · ${planStampTime(p.ranAt)}` : ' · not run yet')
      + ((p.touched || []).length ? ` · ${(p.touched || []).length} asset(s)` : '')
      + (ranN ? ` · ${ranN} ran` : '') + (badN ? ` · ${badN} failed` : '');
    return `
      <div class="flex flex-col" data-pl-page="${i}">
        <button class="w-full text-left px-2.5 py-2 rounded-xl flex items-center gap-2.5 tactile-btn ${active ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-plan-page="${i}" title="jump the runner to this stage">
          <span class="w-[3px] self-stretch rounded-full ${active ? 'bg-amber-300/90' : ran ? 'bg-emerald-400/50' : 'bg-white/[0.08]'}"></span>
          <span class="material-symbols-outlined text-[14px] ${ran ? 'text-emerald-300' : 'text-zinc-400'} shrink-0">${ran ? 'check_circle' : 'bolt'}</span>
          <span class="flex flex-col min-w-0 flex-1 gap-0.5">
            <span class="font-mono text-[10px] font-semibold ${active ? 'text-white' : 'text-zinc-200'} truncate">${escapeHtml(p.title || 'Run')}</span>
            <span class="font-mono text-[8px] text-zinc-500 uppercase truncate">${escapeHtml(sub)}</span>
          </span>
          ${liveHere ? '<span class="material-symbols-outlined text-[13px] text-emerald-300 sess-pulse shrink-0" title="running now - the rows land as the server finishes them">sync</span>' : ''}
        </button>
        <div class="ml-3.5 pl-1.5 border-l border-white/[0.08] flex flex-col gap-0.5 py-0.5">
          ${nested.map(x => planLedgerRowHtml(x.r, x.n, { key: 'p' + x.n, jump: i })).join('')}
        </div>
      </div>`;
  }

  /** An ask/relay stop as its own small section: icon, title, the
   *  question, and - once answered - the operator's answer inline. */
  function planLedgerAskHtml(p, i) {
    const a = p.row || {};
    const isRelay = !!(a.relay) || PLAN_LEDGER_STOP_OPS.has(a.op);
    const icon = a.op === 'prompt' ? 'auto_awesome' : a.op === 'role' ? 'badge'
      : a.op === 'restyle' ? 'palette' : a.op === 'fixbatch' ? 'build'
      : isRelay ? 'forward_to_inbox' : 'front_hand';
    // (2026.12.23-6, FIX 1) Array.isArray, not || []: the answers can
    // arrive as {} after an over-budget trim, and {}.find crashes.
    const answered = planArr(planState && planState.answers).find(x => x.page === i);
    const q = String(a.message || a.detail || '').trim();
    const active = planState && planState.cursor === i && !planState._sessionViewOnly;
    return `
      <button class="w-full text-left px-2.5 py-2 rounded-xl flex items-start gap-2.5 tactile-btn ${active ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-plan-page="${i}" title="${escapeHtml(q.slice(0, 300))}">
        <span class="w-[3px] self-stretch rounded-full ${active ? 'bg-amber-300/90' : answered ? 'bg-emerald-400/50' : 'bg-amber-300/40'}"></span>
        <span class="material-symbols-outlined text-[14px] shrink-0 ${answered ? 'text-emerald-300' : 'text-amber-300'}">${answered ? 'check_circle' : icon}</span>
        <span class="flex flex-col min-w-0 flex-1 gap-0.5">
          <span class="font-mono text-[10px] font-semibold ${active ? 'text-white' : 'text-zinc-200'} truncate">${escapeHtml(p.title || 'YOUR MOVE')}</span>
          ${q ? `<span class="font-mono text-[8px] text-zinc-500 truncate">${escapeHtml(q)}</span>` : ''}
          ${answered
            ? `<span class="font-mono text-[8px] text-emerald-300/90 truncate">→ ${escapeHtml(String(answered.answer || ''))}</span>`
            : `<span class="font-mono text-[8px] text-amber-200/70 uppercase">${isRelay ? 'ask your AI' : 'you do'}</span>`}
        </span>
      </button>`;
  }

  /** The per-round header: ROUND N (or PLAN without a session), pages,
   *  steps ran, steps failed, wall time. */
  function planLedgerHeadHtml() {
    const ps = planState || {};
    // (2026.12.23-6, FIX 1) planArr: results can be a trimmed {} - never
    // trust `|| []` on server-shaped data.
    const rows = planArr(ps.results);
    const ran = rows.filter(r => r && r.ok !== null && r.ok !== undefined).length;
    const bad = rows.filter(r => r && r.ok === false).length;
    const sess = !!ps.sessionId;
    let wall = '';
    try {
      let rec = null;
      if (sess && typeof activeSession !== 'undefined' && activeSession
          && Array.isArray(activeSession.rounds)) {
        rec = activeSession.rounds.find(r => r.number === (ps.roundNumber || 0)
          && r.status !== 'running') || null;
      }
      if (planLedgerLive) {
        wall = 'wall ' + planLedgerFmtMs(Date.now() - (ps._roundStart || planLedgerLive.startedAt || Date.now()));
      } else if (rec && typeof rec.wallMs === 'number') {
        wall = 'wall ' + planLedgerFmtMs(rec.wallMs);
      }
    } catch { /* the wall line is a nicety - never a breaker */ }
    const touched = (typeof planTouchedSoFar === 'function') ? planTouchedSoFar().length : 0;
    const sub = [wall, touched ? touched + ' asset(s) touched' : ''].filter(Boolean).join(' · ');
    return `
      <div class="mx-1 mb-1 px-2.5 py-2 rounded-xl bg-white/[0.04] border border-white/[0.09] flex flex-col gap-0.5" data-pl-head="1">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="material-symbols-outlined text-[12px] ${sess ? 'text-emerald-300' : 'text-zinc-300'}">${sess ? 'all_inclusive' : 'route'}</span>
          <span class="font-mono text-[9px] font-bold text-white uppercase tracking-wide shrink-0">${sess ? 'ROUND ' + (ps.roundNumber || 1) : 'PLAN'}</span>
          <span class="font-mono text-[8px] text-zinc-500 shrink-0">${planArr(ps.pages).length} page(s)</span>
          <div class="flex-1"></div>
          <span class="font-mono text-[8.5px] ${ran ? 'text-emerald-300' : 'text-zinc-500'} shrink-0">${ran} ran</span>
          ${bad ? `<span class="font-mono text-[8.5px] text-red-300 shrink-0">${bad} failed</span>` : ''}
        </div>
        ${sub ? `<div class="font-mono text-[8px] text-zinc-600 truncate">${escapeHtml(sub)}</div>` : ''}
      </div>`;
  }

  /* -- session rounds (the report-ledger painters) -------------------- */

  /** The report of a round: from the round itself, else the contract §2
   *  recovery door ({action:'round_report'}), else honestly missing.
   *  Fires the recovery once per round and re-renders when it lands. */
  function planLedgerReportInfo(r) {
    const sid = (planState && planState.sessionId)
      || (typeof activeSession !== 'undefined' && activeSession && activeSession.id)
      || '';
    const key = String(sid) + '#' + (r && r.number);
    if (planLedgerRecovered.has(key)) {
      const got = planLedgerRecovered.get(key);
      if (got === null) return { pending: true };
      if (got && got.missing) return { missing: true };
      if (got) return got;
    }
    if (r && r.report && Array.isArray(r.report.steps) && r.report.steps.length) {
      return { report: r.report, partial: !!r.report.partial, source: 'db', recovered: false };
    }
    if (!sid || typeof sessionsApi !== 'function') return { missing: true };
    planLedgerRecovered.set(key, null);            // pending - exactly one attempt
    sessionsApi('round_report', { sessionId: sid, number: r.number })
      .then(res => {
        if (res && res.ok && res.round && res.round.report
            && Array.isArray(res.round.report.steps) && res.round.report.steps.length) {
          planLedgerRecovered.set(key, {
            report: res.round.report,
            partial: !!(res.round.partial || res.round.report.partial),
            source: res.round.reportSource || '',
            recovered: true,
          });
        } else {
          planLedgerRecovered.set(key, { missing: true });
        }
        planLedgerRender();
      })
      .catch(() => {
        planLedgerRecovered.set(key, { missing: true });
        planLedgerRender();
      });
    return { pending: true };
  }

  function planLedgerRecoveredChipHtml(info) {
    if (!info || (!info.recovered && !info.partial)) return '';
    const why = info.source === 'ledger'
      ? 'reconstructed from the per-page automation ledger - some detail may be missing'
      : info.source === 'file'
      ? 'recovered from the report sidecar file - nothing was lost'
      : 're-fetched by round number';
    return `<span class="px-1.5 py-0.5 rounded-full bg-amber-400/10 border border-amber-400/30 font-mono text-[7.5px] font-bold text-amber-200 shrink-0" title="This round's report was re-fetched: ${escapeHtml(why)}">RECOVERED${info.partial ? ' · PARTIAL' : ''}</span>`;
  }

  function planLedgerRoundHeadHtml(r, info, opts = {}) {
    const c = r.counts || {};
    const steps = (info && info.report && Array.isArray(info.report.steps)) ? info.report.steps : [];
    const ran = (c.done !== undefined) ? c.done
      : steps.filter(s => s && s.state && !/^(not\s*run|notrun)$/i.test(String(s.state))).length;
    const bad = (c.failed !== undefined) ? c.failed
      : steps.filter(s => s && s.state === 'failed').length;
    const wall = (typeof r.wallMs === 'number') ? 'wall ' + planLedgerFmtMs(r.wallMs) : '';
    const tone = r.status === 'failed' ? 'text-red-300' : r.status === 'complete' ? 'text-emerald-300' : 'text-amber-300';
    /* (2026.12.23-7) THE ONE HOOK this hardened file carries for the
     * WHAT CHANGED round (T6): "make sure that the new changes is shown
     * from the automation" - every round header in the rail grows one
     * guarded CHANGES chip, painted by 51-automate-panel.js's exported
     * window.wcRailChangesChip (additive; absent 51, absent button -
     * this renderer changes nothing else). */
    const wcChip = (typeof window !== 'undefined'
      && typeof window.wcRailChangesChip === 'function')
      ? window.wcRailChangesChip(r) : '';
    return `
      <div class="px-2.5 py-1.5 rounded-xl bg-black/30 border border-white/[0.07] flex items-center gap-1.5 min-w-0">
        <span class="material-symbols-outlined text-[12px] ${tone} shrink-0">${r.status === 'failed' ? 'error' : r.status === 'complete' ? 'check_circle' : 'pending'}</span>
        <span class="font-mono text-[9px] font-bold text-zinc-200 shrink-0">ROUND ${r.number}</span>
        <span class="font-mono text-[8px] ${ran ? 'text-emerald-300/80' : 'text-zinc-500'} shrink-0">${ran} ran</span>
        ${bad ? `<span class="font-mono text-[8px] text-red-300 shrink-0">${bad} failed</span>` : ''}
        ${wall ? `<span class="font-mono text-[8px] text-zinc-600 shrink-0">${escapeHtml(wall)}</span>` : ''}
        ${planLedgerRecoveredChipHtml(info)}
        ${wcChip}
        <div class="flex-1"></div>
        ${opts.collapse ? `<button class="material-symbols-outlined text-[13px] text-zinc-500 hover:text-white tactile-btn shrink-0" data-pl-round-close="${r.number}" title="collapse this round back to one line">expand_less</button>` : ''}
      </div>`;
  }

  /** A round's report steps as ledger sections - stage rows become the
   *  dividers, stops become their own small sections, everything else
   *  nests. Report rows never jump (their plan is not the live one). */
  function planLedgerReportStepsHtml(report, answers, ctx) {
    const steps = (report && Array.isArray(report.steps)) ? report.steps : [];
    let html = '';
    let bucket = null;
    const flush = () => { if (bucket) { html += planLedgerReportSectionHtml(bucket, ctx); bucket = null; } };
    steps.forEach((raw, i) => {
      const r = planLedgerNormRow(raw);
      const n = planLedgerStepNum(r) || (i + 1);
      const op = String(r.op || '');
      if (op === 'stage') {
        flush();
        bucket = { title: r.detail || r.stage || 'Stage', ts: r.ts, from: n, rows: [] };
        return;
      }
      if (PLAN_LEDGER_STOP_OPS.has(op)) {
        flush();
        html += planLedgerReportAskHtml(r, n, answers, ctx);
        return;
      }
      if (!bucket) bucket = { title: 'Steps', ts: null, from: n, rows: [] };
      bucket.rows.push({ r, n });
    });
    flush();
    return html;
  }

  function planLedgerReportSectionHtml(bucket, ctx) {
    if (!bucket || (!bucket.rows.length && !bucket.title)) return '';
    const range = bucket.rows.length
      ? `${bucket.rows[0].n}–${bucket.rows[bucket.rows.length - 1].n}` : String(bucket.from || '');
    const date = bucket.ts ? planStampTime(bucket.ts) : '';
    return `
      <div class="px-2 py-1 flex items-center gap-1.5 min-w-0">
        <span class="material-symbols-outlined text-[11px] text-amber-300/80 shrink-0">flag</span>
        <span class="font-mono text-[9px] font-bold text-zinc-200 truncate">${escapeHtml(bucket.title || 'Steps')}</span>
        <span class="font-mono text-[7.5px] text-zinc-600 shrink-0">${escapeHtml(range)}${date ? ' · ' + escapeHtml(date) : ''}</span>
      </div>
      <div class="flex flex-col gap-0.5">${bucket.rows.map(x => planLedgerRowHtml(x.r, x.n, { key: ctx.key + x.n })).join('')}</div>`;
  }

  function planLedgerReportAskHtml(r, n, answers, ctx) {
    // (2026.12.23-6, FIX 1) THE REPORTED CRASH lived here: a server round
    // row can carry answers as {} (over-budget trim) and `(answers || [])`
    // does not guard a truthy non-array - {}.find threw "TypeError:
    // (intermediate value).find is not a function". planArr is the guard.
    const ans = planArr(answers).find(a => a && a.question
      && (a.question === r.title || a.question === (r.detail || '').slice(0, 60)
        || (r.title || '').startsWith(a.question)));
    const q = String(r.message || r.detail || '').trim();
    const isRelay = r.op === 'relay' || r.op === 'prompt' || r.op === 'role' || r.op === 'restyle' || r.op === 'fixbatch';
    const icon = r.op === 'ask_human' ? 'front_hand' : 'forward_to_inbox';
    return `
      <div class="px-2 py-1.5 rounded-xl bg-amber-400/[0.04] border border-amber-400/20 flex items-start gap-2">
        <span class="material-symbols-outlined text-[13px] ${ans ? 'text-emerald-300' : 'text-amber-300'} shrink-0">${ans ? 'check_circle' : icon}</span>
        <span class="flex flex-col min-w-0 flex-1 gap-0.5">
          <span class="font-mono text-[9px] font-semibold text-zinc-200 truncate">${escapeHtml(r.title || (isRelay ? 'ASK YOUR AI' : 'YOU DO'))}</span>
          ${q ? `<span class="font-mono text-[8px] text-zinc-500 truncate">${escapeHtml(q)}</span>` : ''}
          <span class="font-mono text-[8px] ${ans ? 'text-emerald-300/90' : 'text-amber-200/60'} truncate">${ans ? '→ ' + escapeHtml(String(ans.answer || '')) : (isRelay ? 'no reply recorded for this turn' : 'not answered')}</span>
        </span>
      </div>`;
  }

  /** One collapsed older round - a single line that expands on click. */
  function planLedgerRoundOneHtml(r) {
    const c = r.counts || {};
    const tone = r.status === 'failed' ? 'text-red-300' : r.status === 'complete' ? 'text-emerald-300' : 'text-amber-300';
    const ago = (typeof sessTimeAgo === 'function') ? sessTimeAgo(r.completedAt || r.startedAt) : '';
    const sum = r.planSummary
      || ((c.done || 0) + ' step(s) ran' + (c.failed ? ', ' + c.failed + ' failed' : ''));
    return `
      <button class="w-full text-left px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/[0.06] hover:border-white/[0.14] flex items-center gap-1.5 tactile-btn" data-pl-round="${r.number}" title="open this round's ledger">
        <span class="material-symbols-outlined text-[12px] ${tone} shrink-0">${r.status === 'failed' ? 'error' : r.status === 'complete' ? 'check_circle' : 'pending'}</span>
        <span class="font-mono text-[9px] font-bold text-zinc-400 shrink-0">ROUND ${r.number}</span>
        <span class="font-mono text-[8px] text-zinc-600 truncate flex-1">${escapeHtml(String(sum))}</span>
        ${ago ? `<span class="font-mono text-[7.5px] text-zinc-700 shrink-0">${escapeHtml(ago)}</span>` : ''}
        <span class="material-symbols-outlined text-[12px] text-zinc-600 shrink-0">expand_more</span>
      </button>`;
  }

  /** One round, expanded: its head (counts, wall, RECOVERED) and its
   *  ledger, or the honest pending/missing line while §2 works. */
  function planLedgerRoundBoxHtml(r, opts = {}) {
    const info = planLedgerReportInfo(r);
    let bodyHtml = '';
    if (info.pending) {
      bodyHtml = `<div class="px-2 py-1.5 font-mono text-[8.5px] text-amber-200/70 leading-snug">recovering this round's report from the server…</div>`;
    } else if (info.missing) {
      const c = r.counts || {};
      bodyHtml = `<div class="px-2 py-1.5 font-mono text-[8.5px] text-zinc-500 leading-snug">the report of this round is missing and could not be recovered - the session remembers ${(c.done || 0)} step(s) ran${c.failed ? ', ' + c.failed + ' failed' : ''}, but not their rows.</div>`;
    } else {
      // (2026.12.23-6, FIX 1) same guard on the call site: r.answers can be
      // a trimmed {} - pass a REAL array into the painter.
      bodyHtml = planLedgerReportStepsHtml(info.report, planArr(r.answers),
        { key: 'r' + r.number + ':' });
    }
    return `
      <div class="flex flex-col gap-1" data-pl-roundbox="${r.number}">
        ${planLedgerRoundHeadHtml(r, info, { collapse: !!opts.collapse })}
        <div class="ml-2 pl-1.5 border-l border-white/[0.08] flex flex-col gap-1">${bodyHtml}</div>
      </div>`;
  }

  /** Older rounds of the active session, as one-liners (the open one
   *  expands in place). currentN/running rounds are excluded. */
  function planLedgerOldRoundsHtml(currentN) {
    const s = (typeof activeSession !== 'undefined') ? activeSession : null;
    const rounds = (s && Array.isArray(s.rounds)) ? s.rounds : [];
    const old = rounds.filter(r => r.number !== currentN && r.status !== 'running').reverse();
    if (!old.length) return '';
    const label = `
      <div class="mx-1 mt-1.5 flex items-center gap-1.5 px-1">
        <span class="material-symbols-outlined text-[11px] text-zinc-500">history</span>
        <span class="font-mono text-[8px] font-bold text-zinc-500 uppercase tracking-wide">Earlier rounds</span>
        <span class="font-mono text-[7.5px] text-zinc-700">${old.length}</span>
      </div>`;
    return label + old.map(r => (planLedgerRoundOpen === r.number)
      ? planLedgerRoundBoxHtml(r, { collapse: true })
      : planLedgerRoundOneHtml(r)).join('');
  }

  /** The whole rail for a session opened view-only: the latest round's
   *  ledger open, the older ones as one-liners. */
  function planLedgerSessionHtml() {
    const s = (typeof activeSession !== 'undefined') ? activeSession : null;
    const rounds = (s && Array.isArray(s.rounds)) ? s.rounds : [];
    if (!rounds.length) {
      return `<div class="mx-1 px-2.5 py-2 rounded-xl bg-black/25 border border-white/[0.06] font-mono text-[9px] text-zinc-500 leading-snug">This session has no rounds yet - paste its first plan in the composer on the right.</div>`;
    }
    const latest = rounds[rounds.length - 1];
    const openN = planLedgerRoundOpen || latest.number;
    const open = rounds.find(r => r.number === openN) || latest;
    const others = rounds.filter(r => r.number !== openN).reverse();
    return planLedgerRoundBoxHtml(open, { collapse: openN !== latest.number })
      + others.map(r => planLedgerRoundOneHtml(r)).join('');
  }

  /* -- THE RENDER ----------------------------------------------------- */

  /** (2026.12.21-5) The session identity chip rides ABOVE the ledger's
   *  own header. The 91 sessions layer paints it (sessionsRailHeader),
   *  but the ledger owns the rail's innerHTML now - and planLedgerRender
   *  is called AFTER sessionsRenderRail in two places (the session
   *  resolving once the plan is open, the round being recorded), which
   *  used to WIPE the chip exactly when the round got interesting. So
   *  every ledger render re-places the chip at the very top itself:
   *  get-or-create the #plan-session-head node, refill it, prepend it.
   *  Prepending an existing first child is a no-op in the real DOM, so
   *  this is idempotent; without a session the chip paints empty and
   *  renders nothing. */
  function planLedgerSessionHead(rail) {
    try {
      let head = document.getElementById('plan-session-head');
      if (!head) {
        head = document.createElement('div');
        head.id = 'plan-session-head';
      }
      head.innerHTML = (typeof sessionsRailHeader === 'function')
        ? sessionsRailHeader() : '';
      rail.prepend(head);
    } catch { /* the chip is cosmetic - never break the ledger for it */ }
  }

  function planLedgerRender() {
    const rail = document.getElementById('plan-rail');
    if (!rail || !planState) return;
    planLedgerRowReg = new Map();
    let html = '';
    if (planState._sessionViewOnly) {
      html = planLedgerSessionHtml();
    } else {
      // (2026.12.23-6, FIX 1) planArr on both the pages and the results:
      // a trimmed {} in either used to kill the whole rail render.
      html = planLedgerHeadHtml()
        + planArr(planState.pages).map((p, i) =>
            (p.kind === 'ask') ? planLedgerAskHtml(p, i)
                               : planLedgerStageHtml(p, i, planArr(planState.results))).join('')
        + planLedgerOldRoundsHtml(planState.roundNumber || 0);
    }
    rail.innerHTML = html;
    planLedgerWire(rail);
    planLedgerSessionHead(rail);
  }

  /* -- the wiring ------------------------------------------------------ */

  function planLedgerViewData(r) {
    const json = JSON.stringify((r && r.data) !== undefined ? r.data : r, null, 2);
    const num = planLedgerStepNum(r) || '';
    try {
      askInfo({
        title: `Step ${num} · ${(r && r.op) || 'read'} — the full data`,
        icon: 'dataset',
        body: `<pre class="recessed-well rounded-xl px-3 py-2 font-mono text-[9.5px] leading-relaxed text-zinc-300 max-h-[50vh] overflow-y-auto whitespace-pre-wrap">${escapeHtml(json)}</pre>
          <div class="flex items-center gap-1.5 mt-2">
            <button id="plan-ledger-copy" class="px-3 py-1.5 rounded-full bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[10px] font-bold text-emerald-200 tactile-btn">COPY THE JSON</button>
            <span class="font-mono text-[9px] text-zinc-500">paste it to your AI</span>
          </div>`,
        ok: 'CLOSE',
      });
    } catch { /* modal furniture offline: the pre below is still on screen */ }
    const btn = document.getElementById('plan-ledger-copy');
    if (btn) btn.addEventListener('click', async () => {
      try {
        // (2026.12.23-9) the big-copy door, compactible - read data over
        // the cap ships as a digest with the re-fetch instruction.
        const res = await copyBigTextForAi('ledger-data', json, {
          what: 'the step data',
          note: 'Paste it to your AI - over the cap it ships as a digest.',
          compactible: true,
        });
        if (!res.split) toast('DATA COPIED', 'The full answer of that step, for your AI.', 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
  }

  function planLedgerWire(rail) {
    (rail.querySelectorAll('[data-plan-page]') || []).forEach(b => {
      b.addEventListener('click', ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (!planState || planState._sessionViewOnly) return;
        const i = Number(b.dataset.planPage);
        if (planArr(planState.pages)[i]) {
          planState.cursor = i; planSave(); renderPlanRunner();
        }
      });
    });
    (rail.querySelectorAll('[data-pl-row]') || []).forEach(b => {
      b.addEventListener('click', ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const key = String(b.dataset.plRow);
        if (planLedgerExpanded.has(key)) planLedgerExpanded.delete(key);
        else planLedgerExpanded.add(key);
        const jump = b.dataset.plJump;
        if (jump !== undefined && jump !== '' && planState && !planState._sessionViewOnly) {
          const i = Number(jump);
          if (planArr(planState.pages)[i]) planState.cursor = i;
          planSave();
          renderPlanRunner();
        } else {
          planLedgerRender();
        }
      });
    });
    (rail.querySelectorAll('[data-pl-copy]') || []).forEach(b => {
      b.addEventListener('click', async ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const r = planLedgerRowReg.get(String(b.dataset.plCopy));
        if (!r) return;
        try {
          await copyTextRobust(String(r.detail || ''));
          toast('ERROR COPIED', 'Paste it to your AI so it can fix the plan.', 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      });
    });
    (rail.querySelectorAll('[data-pl-copydata]') || []).forEach(b => {
      b.addEventListener('click', async ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const r = planLedgerRowReg.get(String(b.dataset.plCopydata));
        if (!r) return;
        try {
          // (2026.12.23-9) compactible: a big read page ships as a digest
          // with the re-fetch instruction, not as a 1000-line paste.
          const res = await copyBigTextForAi('ledger-data',
            JSON.stringify({ op: r.op, detail: r.detail, data: r.data }, null, 2), {
              what: `the ${r.op} read data`,
              note: 'Paste it to your AI - over the cap it ships as a digest.',
              compactible: true,
            });
          if (!res.split) toast('DATA COPIED', 'The full answer of that step, for your AI.', 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      });
    });
    (rail.querySelectorAll('[data-pl-view]') || []).forEach(b => {
      b.addEventListener('click', ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const r = planLedgerRowReg.get(String(b.dataset.plView));
        if (!r) return;
        planLedgerViewData(r);
      });
    });
    (rail.querySelectorAll('[data-pl-round]') || []).forEach(b => {
      b.addEventListener('click', ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        planLedgerRoundOpen = Number(b.dataset.plRound);
        planLedgerRender();
      });
    });
    (rail.querySelectorAll('[data-pl-round-close]') || []).forEach(b => {
      b.addEventListener('click', ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        planLedgerRoundOpen = null;
        planLedgerRender();
      });
    });
  }

  /* =================================================================== *
   * THE LIVE RUN (contract §1).
   *
   * apply with live:true returns {ok, job, total} immediately; the poll
   * (/api/runbook/live) answers {running, rows[], ran, failedCount,
   * result} - each row carries op/title/ok/detail/ts/ms/state/target.
   * Rows are merged into planState.results as they arrive and the rail
   * repaints, so the sidebar paints WHILE the server works; the final
   * result is absorbed through absorbPlanResult exactly like today.
   *
   * Every surprise falls back to 48's exact synchronous path: an apply
   * that answers ok:false / 404 / a shape without a job, a poll that
   * stops answering. Nothing regresses before the server work lands.
   * =================================================================== */

  function planLedgerSleep(ms) { return new Promise(res => setTimeout(res, ms)); }

  async function planLiveFetch(path, body) {
    const base = (typeof API !== 'undefined' && API && API.BASE) || '';
    try {
      const res = await fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
      return { status: res.status, ok: !!res.ok, data };
    } catch (err) {
      return { status: 0, ok: false, data: null, netError: err };
    }
  }

  /** The live apply, feature-detected:
   *    { mode:'live', job }        - the server took the job
   *    { mode:'legacy', payload }  - a pre-§1 server IGNORED live:true and
   *                                  answered the whole synchronous result
   *                                  (absorbed directly - no second run)
   *    { mode:'fallback' }         - anything unexpected: the caller runs
   *                                  the exact synchronous path. */
  async function planLiveApply(from, to) {
    if (typeof fetch !== 'function' || !planState) return { mode: 'fallback' };
    const body = {
      text: planState.text, from, to,
      taskGroupId: planState.taskGroupId || '',
      taskTitle: planState.taskTitle || '',
      scopeFolder: planState.scopeFolder || '',
      live: true,
    };
    const r = await planLiveFetch('/api/runbook/apply', body);
    if (r.netError) return { mode: 'fallback' };
    const d = r.data;
    if (!r.ok || !d || d.ok === false) return { mode: 'fallback' };
    if (typeof d.job === 'string' && d.job) {
      // (2026.12.23-6, FIX 6) the server MINTS a taskGroupId for a plan
      // that carried none - adopt it NOW (not only at absorb) so every
      // later page of this run, sync retries included, carries the same
      // group and the automation history stays one thread per plan.
      try {
        if (d.taskGroupId && planState && !planState.taskGroupId) {
          planState.taskGroupId = String(d.taskGroupId);
          // (integration) RUN BOOKKEEPING ONLY, same as absorbPlanResult:
          // flagged so a reopen never treats it as a session claim.
          planState._taskGroupAdopted = true;
        }
      } catch { /* bookkeeping - never break the run for it */ }
      return { mode: 'live', job: d.job, total: d.total, from: d.from, to: d.to };
    }
    if (Array.isArray(d.steps)) return { mode: 'legacy', payload: d };
    return { mode: 'fallback' };
  }

  /** Merge the rows a poll already delivered into planState.results -
   *  the same match absorbPlanResult uses ("N. op" titles), extended
   *  with the §1 fields ms/state/target. */
  function planLedgerMergeRows(rows) {
    if (!planState || !Array.isArray(rows)) return;
    rows.forEach(row => {
      if (!row) return;
      const m = /^(\d+)\./.exec(String(row.title || ''));
      if (!m) return;
      const idx = Number(m[1]) - 1;
      const dst = planState.results && planState.results[idx];
      if (!dst) return;
      if (row.ok !== undefined) dst.ok = row.ok;
      if (row.detail !== undefined) dst.detail = row.detail;
      if (row.data !== undefined) dst.data = row.data;
      else if (row.findings !== undefined) dst.data = row.findings;
      else if (row.issues !== undefined) dst.data = row.issues;
      // (2026.12.21-5) the §1 fields - an ARRAY, not a tuple-string: a
      // comma expression would iterate the last string's CHARACTERS.
      for (const k of ['assets', 'angles', 'snapshot', 'changes', 'show', 'ts',
                       'ms', 'state', 'target'])
        if (row[k] !== undefined) dst[k] = row[k];
    });
  }

  /** Poll until the job is done. Returns { result } on success, or
   *  { lost:true, error? } when the live status went away - in which
   *  case the caller NEVER re-runs the range blind (the server may
   *  still be working); it says so and offers the retry door.
   *  (2026.12.23-6, FIX 10) THE GENERATION TOKEN: opts.gen is the runGen
   *  stamped on planState when THIS apply started. The poll ABORTS -
   *  cleanup, no merge - the moment planState is gone or its token
   *  changed, so rows from an old run can never merge into a newly
   *  opened plan or be persisted by planSave. */
  async function planLivePoll(job, opts = {}) {
    const interval = opts.intervalMs || 800;
    const cap = Math.max(30, opts.maxPolls || 900);      // ~12 min ceiling
    const startedAt = opts.startedAt || Date.now();
    const gen = opts.gen;
    let pageIdx = opts.page;
    if (pageIdx === undefined && planState && Array.isArray(planState.pages)) {
      pageIdx = planState.pages.findIndex(p => opts.from >= p.from && opts.to <= p.to);
    }
    const genStale = () => (!planState
      || (gen !== undefined && planState.runGen !== gen));
    for (let i = 0; i < cap; i++) {
      await planLedgerSleep(interval);
      const r = await planLiveFetch('/api/runbook/live', { job });
      // (2026.12.23-6, FIX 10) the plan this poll serves was replaced or
      // re-run: drop everything, answer { aborted }, never merge.
      if (genStale()) {
        planLedgerLive = null;
        try { busyProgress(0, 0); } catch {}
        return { aborted: true };
      }
      if (r.netError) {
        if (i < 2) continue;              // one dropped poll is noise
        planLedgerLive = null;
        return { lost: true };
      }
      const d = r.data;
      if (!r.ok || !d || d.ok === false) { planLedgerLive = null; return { lost: true }; }
      if (Array.isArray(d.rows) && d.rows.length) planLedgerMergeRows(d.rows);
      planLedgerLive = {
        job, page: pageIdx,
        ran: Number(d.ran) || 0, total: Number(d.total) || 0,
        startedAt,
      };
      try { busyProgress(planLedgerLive.ran, planLedgerLive.total,
        `step ${Math.min(planLedgerLive.ran, planLedgerLive.total)} of ${planLedgerLive.total}`); } catch {}
      planLedgerRender();                 // the sidebar paints while it runs
      if (d.running === false) {
        planLedgerLive = null;
        try { busyProgress(0, 0); } catch {}
        if (d.error) return { lost: true, error: d.error };
        if (d.result) return { result: d.result };
        return { lost: true };
      }
    }
    planLedgerLive = null;
    return { lost: true };
  }

  /* (2026.12.23-6, FIX 10) the module counter behind planState.runGen -
   * one increment per apply, so a stale poll can tell it lost its plan. */
  let PLAN_RUN_GEN = 0;

  /** The one door 48's run functions go through: live when the server
   *  speaks §1, the exact synchronous path when it does not.
   *  (2026.12.23-6, FIX 2) planRunRange is also a LOCKED door: it claims
   *  planRunning (48) for the whole live run - the veil refuses clicks -
   *  and early-returns any second entry while one is in flight.
   *  opts.noClaim marks callers that already hold the lock (the until-ask
   *  walk). The veil and the flag clear in the finally below, which every
   * lost / error / finished path falls through. */
  async function planRunRange(from, to, page, opts = {}) {
    let claimed = false;
    if (!opts.noClaim) {
      if (planRunning) {
        planRunRefuseToast();
        return;
      }
      planRunning = true; claimed = true; planRunVeilSync();
    }
    try {
      const startedAt = Date.now();
      const gen = ++PLAN_RUN_GEN;
      if (planState) planState.runGen = gen;      // FIX 10: stamp the run
      const live = await planLiveApply(from, to);
      if (live.mode === 'live') {
        const fin = await planLivePoll(live.job, { from, to, startedAt, gen });
        if (fin.aborted) return;                 // a newer run took the plan
        if (fin.result) {
          absorbPlanResult(fin.result, { range: [from, to], advanceTo: opts.advanceTo });
          return;
        }
        if (fin.error) {
          showPlanError(page, fin.error
            + ' — the live run refused the plan; RETRY runs the page synchronously.');
          return;
        }
        // lost: the server may still be working - never re-run blind. The
        // rows that landed are on the left; the retry door is on the page.
        toast('LIVE STATUS LOST',
          'The live status of this run stopped answering - the finished rows are on the left. '
          + 'If the page did not land, RETRY runs it synchronously.', 'warn');
        showPlanError(page, 'the live status of this run was lost (the poll stopped answering) - '
          + 'the steps may still have run on the server');
        return;
      }
      if (live.mode === 'legacy') {
        // a pre-§1 server ignored live:true and already RAN the range:
        // absorb the answer it gave, never ask twice.
        absorbPlanResult(live.payload, { range: [from, to], advanceTo: opts.advanceTo });
        return;
      }
      // (2026.12.23-6, FIX 2) this entry already holds the lock - the sync
      // fallback must not try to claim it (it would refuse itself).
      await planRunSyncApply(from, to, page, Object.assign({}, opts, { noClaim: true }));
    } finally {
      if (claimed) { planRunning = false; planRunVeilSync(); }
    }
  }

  window.planLedgerRender = planLedgerRender;
  window.planLedgerReset = planLedgerReset;
  window.planRunRange = planRunRange;
