/* =====================================================================
 * DesignBridge Studio - 91-sessions.js
 * THE SESSION LAYER - the runner stops being a one-shot. (2026.12.15-1)
 *
 * "once you're done with one request, you're not able to group and
 * like continue to the other... it needs to be able to handle multiple
 * rounds... unless the AI specifies that it's done."
 *
 * A SESSION is the whole multi-round task (keyed by the plan's own
 * taskGroupId); a ROUND is one plan + the report it produced. The
 * runner used to end a plan at a dead-end screen; now the round ends
 * at a CONTINUATION COMPOSER - the same session view, the round
 * timeline above it, the paste box for the AI's next plan, and the
 * session-aware copy that teaches the AI the same protocol.
 *
 * The layer is server-authoritative: sessions, rounds and events live
 * in the studio's SQLite (studio/storage/sessions.py); this file only
 * orchestrates. Plans still execute through the ONE runner and the
 * ONE /api/runbook/apply - no second executor exists.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const SESS_ACTIVE_KEY = 'dbstudio.session.active';

  /* The phase budget, mirrored from studio/sessionloop.py (PHASE_STEP_
   * BUDGET / PHASE_STEP_WARN). The studio never REFUSES an oversized
   * plan - it tells the operator, and the copy tells the AI. */
  const SESS_PHASE_BUDGET = 30;
  const SESS_PHASE_WARN = 45;

  let sessionsList = [];          // the navigator rows
  let activeSession = null;       // full session payload (get)
  let activeSessionId = '';       // the thread the runner is in
  let sessStatusSent = '';        // debounce for status updates
  let sessTimelineOpen = null;    // which round card is expanded

  /* ------------------------------------------------------------------ *
   * The API door. One endpoint, action-based, exactly as the server
   * routes it.
   * ------------------------------------------------------------------ */
  async function sessionsApi(action, body = {}) {
    return apiCall('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(Object.assign({ action }, body)),
    });
  }

  function sessTimeAgo(iso) {
    try {
      const t = new Date(iso).getTime();
      if (!isFinite(t)) return '';
      const s = Math.max(0, (Date.now() - t) / 1000);
      if (s < 90) return 'just now';
      if (s < 3600) return Math.round(s / 60) + ' min ago';
      if (s < 86400) return Math.round(s / 3600) + ' h ago';
      return Math.round(s / 86400) + ' d ago';
    } catch { return ''; }
  }

  /* ------------------------------------------------------------------ *
   * Plan-side reads: the task group and the session directive, parsed
   * out of the pasted plan the same forgiving way the server does.
   * ------------------------------------------------------------------ */
  function sessParsePlanMeta(raw) {
    const out = { id: '', title: '', directive: 'continue', summary: '' };
    try {
      const m = String(raw || '').match(/\{[\s\S]*\}/);
      if (!m) return out;
      const j = JSON.parse(m[0]);
      if (j && typeof j === 'object') {
        out.id = String(j.taskGroupId || '').trim();
        out.title = String(j.taskTitle || '').trim();
        const sess = j.session;
        if (sess && typeof sess === 'object') {
          const st = String(sess.status || '').trim().toLowerCase();
          if (st === 'complete') out.directive = 'complete';
          if (st === 'continue') out.directive = 'continue';
          out.summary = String(sess.summary || '').slice(0, 200);
        }
      }
    } catch { /* prose around the json - the preview reports shape errors */ }
    return out;
  }

  function sessPlanSummary(ps) {
    if (!ps || !ps.pages) return '';
    const ok = (ps.results || []).filter(r => r.ok === true).length;
    const bad = (ps.results || []).filter(r => r.ok === false).length;
    const first = (ps.pages[0] || {}).title || 'plan';
    return `${first} - ${ps.pages.length} page(s), ${ok} step(s) ran`
      + (bad ? `, ${bad} failed` : '');
  }

  /* ------------------------------------------------------------------ *
   * The active session summary, for every surface that wants to say
   * "a session is in flight" (the Plan Studio chip, the AI loop card).
   * ------------------------------------------------------------------ */
  function sessionsActiveSummary() {
    if (activeSessionId && activeSession) {
      return { id: activeSession.id, title: activeSession.title,
               rounds: (activeSession.rounds || []).length,
               status: activeSession.status };
    }
    if (planState && planState.sessionId) {
      return { id: planState.sessionId, title: planState.taskTitle || 'automation task',
               rounds: planState.roundNumber || 1, status: 'running' };
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * THE HOOKS the runner (48) calls. Everything is optional at call
   * time - the runner still works with this file absent.
   * ------------------------------------------------------------------ */

  /* A plan was opened: resolve it against the sessions, start its
   * round, and say which thread it belongs to. Called from
   * openPlanRunner AFTER planState is built. */
  async function sessionsPlanOpened(ps, opts = {}) {
    if (!ps) return;
    const meta = sessParsePlanMeta(ps.text);
    ps.sessionDirective = meta.directive;
    ps.sessionDirectiveSummary = meta.summary;
    let sid = String(opts.sessionId || '').trim();

    // Routing rules (the spec's, verbatim):
    //  1. a plan with the SAME taskGroupId joins that session;
    //  2. a plan with NO taskGroupId inherits the open session;
    //  3. a plan with a DIFFERENT taskGroupId never silently joins.
    if (!sid && meta.id) sid = meta.id;
    if (!sid && !meta.id && activeSessionId) {
      sid = activeSessionId;
      ps.taskGroupId = sid;
      if (!ps.taskTitle) ps.taskTitle = (activeSession || {}).title || 'automation task';
      ps._inheritedGroup = true;
    }
    if (!sid) {
      // No session context at all: the plan runs as a classic one-shot
      // UNLESS the runner has a previous group to continue (the relay
      // continuation 48 already resolved into ps.taskGroupId).
      if (ps.taskGroupId) sid = ps.taskGroupId;
      else return;               // truly standalone: no session layer
    }
    if (activeSessionId && sid !== activeSessionId && meta.id) {
      // Different taskGroupId while another session is open: the runner
      // still runs the plan, but the session it lands in is named -
      // never a silent switch. The composer and the AUTOMATE list both
      // show the change.
      toast('ANOTHER TASK GROUP',
        `This plan carries taskGroupId "${sid}" - it opens as its own session,`
        + ' not a round of "' + ((activeSession || {}).title || activeSessionId) + '".', 'warn');
    }
    ps.sessionId = sid;
    try {
      localStorage.setItem(SESS_ACTIVE_KEY, sid);
    } catch {}
    // make sure the session exists, then start the round
    try {
      const made = await sessionsApi('create', {
        sessionId: sid, taskTitle: ps.taskTitle || meta.title || 'automation task',
      });
      if (!made || !made.ok) return;
      const started = await sessionsApi('round_start', {
        sessionId: sid, planText: ps.text,
        planSummary: sessPlanSummary(ps),
      });
      if (started && started.ok) ps.roundNumber = started.round;
      await sessionsApi('status', { sessionId: sid, status: 'running' });
      sessStatusSent = 'running';
      await sessionsLoadActive(sid);
      sessionsRenderRail();
      // (2026.12.21-5) the session resolves AFTER the runner's first
      // paint, so the rail ledger's ROUND header re-renders with the
      // round number the moment round_start answers.
      if (typeof planLedgerRender === 'function') planLedgerRender();
      sessionsRefreshCard();
    } catch (err) {
      toast('SESSION LAYER OFFLINE', String(err.message || err), 'warn');
    }
  }

  /* The runner rendered a page: keep the session's live status honest
   * (waiting_for_human / waiting_for_relay / running) without spamming
   * the API - one call per state CHANGE. */
  function sessionsNotePage(kind) {
    if (!planState || !planState.sessionId) return;
    const map = { ask: 'waiting_for_human', relay: 'waiting_for_relay', auto: 'running' };
    const want = map[kind] || 'running';
    if (want === sessStatusSent) return;
    sessStatusSent = want;
    sessionsApi('status', { sessionId: planState.sessionId, status: want })
      .catch(() => {});
  }

  /* The round finished (every page ran or was answered). Records the
   * round with its complete report, moves the session to
   * waiting_for_ai, and renders THE COMPOSER into the done screen.
   * Returns true when the session layer owns the screen. */
  function sessionsRoundDone() {
    if (!planState || !planState.sessionId) return false;
    const ps = planState;
    if (ps._sessionViewOnly) {
      // A session opened from the navigator (no live plan): the screen
      // is the composer, but there is no round to record.
      sessionsRenderRoundScreen();
      return true;
    }
    if (!ps._roundRecorded) {
      ps._roundRecorded = true;
      let report = {};
      try { report = JSON.parse(planStatusJson()); } catch { report = {}; }
      const ok = (ps.results || []).filter(r => r.ok === true).length;
      const bad = (ps.results || []).filter(r => r.ok === false).length;
      sessionsApi('round_finish', {
        sessionId: ps.sessionId,
        number: ps.roundNumber || 1,
        report,
        counts: { done: ok, failed: bad, answers: (ps.answers || []).length },
        answers: (ps.answers || []).map(a => ({
          question: a.title, answer: String(a.answer), relay: !!a.relay })),
        planSummary: sessPlanSummary(ps),
        status: bad ? 'complete' : 'complete',
        directive: ps.sessionDirective || 'continue',
      }).then(() => sessionsLoadActive(ps.sessionId))
        .then(() => {
          sessionsRefreshCard(); sessionsRenderRoundScreen();
          // (2026.12.21-5) the rail ledger re-renders with the recorded
          // round's wall time and the earlier rounds as one-liners.
          if (typeof planLedgerRender === 'function') planLedgerRender();
          if (typeof sessionsRenderRail === 'function') sessionsRenderRail();
        })
        .catch(() => {});
      // waiting_for_ai unless the AI signed completion - and even then
      // the operator confirms before the session completes.
      sessStatusSent = 'waiting_for_ai';
      sessionsApi('status', { sessionId: ps.sessionId, status: 'waiting_for_ai' })
        .catch(() => {});
    }
    sessionsRenderRoundScreen();
    return true;
  }

  /* ------------------------------------------------------------------ *
   * THE ROUND SCREEN - the old dead-end, rebuilt as the session's
   * home: summary, timeline, composer, explicit completion.
   * ------------------------------------------------------------------ */
  function sessionsRenderRoundScreen() {
    const body = document.getElementById('plan-page-body');
    const footer = document.getElementById('plan-footer');
    if (!body || !footer || !planState) return;
    const ps = planState;
    const s = activeSession || {
      id: ps.sessionId, title: ps.taskTitle || 'automation task',
      status: 'waiting_for_ai', rounds: [],
    };
    const ok = (ps.results || []).filter(r => r.ok === true).length;
    const bad = (ps.results || []).filter(r => r.ok === false).length;
    const n = ps.roundNumber || 1;
    const directiveComplete = ps.sessionDirective === 'complete';
    const completed = s.status === 'completed';
    // a session opened from the navigator that has no rounds yet is
    // OPEN, not "round 1 walked" - the composer waits for its first plan
    const awaitingFirst = ps._sessionViewOnly && !((s.rounds || []).length);

    document.getElementById('plan-page-icon').textContent =
      completed ? 'verified' : 'all_inclusive';
    document.getElementById('plan-page-title').textContent =
      completed ? 'Session complete'
      : awaitingFirst ? 'The session is open - paste its first plan'
      : `Round ${n} walked - the session continues`;
    document.getElementById('plan-page-sub').textContent =
      completed ? 'every round is kept; reopen it any time'
      : awaitingFirst ? 'this thread has no rounds yet - the paste box below starts round 1'
      : 'this is one round of the task, not the end of it';
    document.getElementById('plan-progress').textContent =
      awaitingFirst ? 'rounds: 0'
      : `${ps.pages.length}/${ps.pages.length}`;

    const statusChip = (st) => {
      const tones = {
        waiting_for_ai: 'bg-amber-400/10 border-amber-400/30 text-amber-200',
        waiting_for_human: 'bg-sky-400/10 border-sky-400/30 text-sky-200',
        waiting_for_relay: 'bg-sky-400/10 border-sky-400/30 text-sky-200',
        running: 'bg-emerald-400/10 border-emerald-400/30 text-emerald-200',
        completed: 'bg-emerald-400/15 border-emerald-400/40 text-emerald-200',
        archived: 'bg-white/[0.06] border-white/15 text-zinc-400',
        open: 'bg-white/[0.06] border-white/15 text-zinc-300',
        failed: 'bg-red-400/10 border-red-400/30 text-red-200',
      };
      return `<span class="px-2 py-0.5 rounded-full border font-mono text-[9px] font-bold uppercase tracking-wide ${tones[st] || tones.open} ${st === 'waiting_for_ai' ? 'sess-pulse' : ''}">${escapeHtml(st.replace(/_/g, ' '))}</span>`;
    };

    const roundsHtml = sessionsTimelineHtml(s, n);

    // (2026.12.21-3) THE ROUND'S CHANGE REPORT rides the composer too:
    // the session layer owns the done screen, so the final report -
    // stages with dates, every written asset with a face, the
    // animations/sequences/folders - paints above the composer instead
    // of only on the session-less dead end. View-only sessions (nothing
    // ran) paint nothing.
    const _roundReport = (!awaitingFirst && typeof planFinalReportHtml === 'function')
      ? planFinalReportHtml() : '';
    const _roundReportWire = () => {
      planWireChangeCards(body);
      const chCopy = body.querySelector('#plan-copy-changes');
      if (chCopy) chCopy.addEventListener('click', async () => {
        try {
          await copyTextRobust(planFinalReportText());
          toast('CHANGE LIST COPIED',
            'Every asset, animation, sequence and folder this round touched, with the stages and their dates.', 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      });
    };
    body.innerHTML = `
      <div class="max-w-3xl flex flex-col gap-3">
        ${_roundReport}
        ${completed ? `
        <div class="px-4 py-3 rounded-2xl bg-emerald-400/[0.08] border border-emerald-400/30 sess-complete flex items-center gap-3">
          <span class="material-symbols-outlined text-[22px] text-emerald-300">verified</span>
          <div class="flex-1 min-w-0">
            <div class="font-mono text-[12px] font-bold text-emerald-200">SESSION COMPLETE - "${escapeHtml(s.title)}"</div>
            <div class="font-mono text-[9.5px] text-emerald-100/60">${(s.rounds || []).length} round(s), all kept. Reopen it to add another round - history is never erased.</div>
          </div>
          <button id="sess-reopen" class="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[10px] font-semibold text-zinc-100 tactile-btn shrink-0">REOPEN SESSION</button>
        </div>` : directiveComplete ? `
        <div class="px-4 py-3 rounded-2xl bg-emerald-400/[0.08] border border-emerald-400/30 sess-complete flex items-center gap-3">
          <span class="material-symbols-outlined text-[22px] text-emerald-300">flag_circle</span>
          <div class="flex-1 min-w-0">
            <div class="font-mono text-[12px] font-bold text-emerald-200">THE AI MARKED THE TASK COMPLETE</div>
            <div class="font-mono text-[9.5px] text-emerald-100/60">${escapeHtml(ps.sessionDirectiveSummary || 'Its plan carried session.status=complete.')}</div>
          </div>
          <button id="sess-accept-complete" class="px-3 py-1.5 rounded-full bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-mono text-[10px] font-bold tactile-btn shrink-0">COMPLETE THE SESSION</button>
          <button id="sess-keep-open" class="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[10px] font-semibold text-zinc-100 tactile-btn shrink-0">KEEP IT OPEN</button>
        </div>` : ''}
        <div class="px-4 py-3 rounded-2xl bg-white/[0.04] border border-white/[0.09] flex flex-col gap-2">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="material-symbols-outlined text-[16px] text-emerald-300">all_inclusive</span>
            <span class="font-mono text-[12px] font-bold text-white truncate">${escapeHtml(s.title)}</span>
            ${statusChip(completed ? 'completed' : (s.status || 'waiting_for_ai'))}
            <span class="font-mono text-[9px] text-zinc-600 truncate">taskGroupId ${escapeHtml(s.id)}</span>
            <div class="flex-1"></div>
            <span class="font-mono text-[9px] text-zinc-500">round ${n} of ${(s.rounds || []).length || n}</span>
          </div>
          <div class="font-mono text-[10.5px] text-zinc-300">${ok} step(s) ran${bad ? `, ${bad} could not` : ''}, ${(ps.answers || []).length} answer(s) given.</div>
          <div class="font-mono text-[10px] text-zinc-500 leading-snug">Copy the session context back to the AI - it carries this round's complete report, the earlier rounds' summaries, and the continuation + phased-delivery contract. The AI answers with the next plan; you paste it right below.</div>
        </div>
        ${roundsHtml}
        ${completed ? '' : `
        <div class="px-4 py-3 rounded-2xl bg-amber-400/[0.05] border border-amber-400/25 flex flex-col gap-2.5 sess-composer">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="material-symbols-outlined text-[15px] text-amber-300">forward_to_inbox</span>
            <span class="font-mono text-[10.5px] font-bold text-amber-200 uppercase tracking-wide">Continue this session - paste the AI's next plan</span>
            <span class="font-mono text-[9px] text-zinc-500">it becomes round ${n + 1} of "${escapeHtml(s.title)}"</span>
          </div>
          <textarea id="sess-next-plan" rows="6" spellcheck="false" data-db-lang="json"
            class="w-full rounded-xl recessed-well px-3 py-2.5 font-mono text-[10.5px] leading-relaxed text-white placeholder-zinc-600 resize-y"
            placeholder='{"format":"strata.plan.v2","taskGroupId":"${escapeHtml(s.id)}","session":{"status":"continue"},"steps":[ ... ]} - paste the AI&#39;s whole reply; fenced JSON is fine'></textarea>
          <div class="rounded-xl bg-black/30 border border-white/[0.06] px-3 py-2 min-h-[52px]" id="sess-next-preview">
            <div class="font-mono text-[9.5px] text-zinc-500">Paste the next plan. It is checked against the real studio before anything runs - and the phase budget says if it is too big for one round.</div>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button id="sess-preview-next" class="px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-100 tactile-btn">PREVIEW NEXT PLAN</button>
            <button id="sess-run-next" class="px-4 py-2 rounded-full bg-amber-400/90 hover:bg-amber-300 text-zinc-950 font-mono text-[10.5px] font-bold tactile-btn">RUN NEXT ROUND</button>
            <div class="flex-1"></div>
            <button id="sess-paste-clip" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn" title="Paste from the clipboard">PASTE FROM CLIPBOARD</button>
          </div>
        </div>`}
      </div>`;

    footer.innerHTML = `
      <button id="sess-copy-context" class="px-5 py-2 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-400/35 font-mono text-xs font-bold text-emerald-200 tactile-btn" title="The recommended copy: session identity + earlier rounds + the complete latest report + the continuation and phased-delivery contracts">
        <span class="material-symbols-outlined text-[13px] align-middle mr-1">content_copy</span>COPY SESSION CONTEXT FOR THE AI
      </button>
      <button id="sess-copy-report" class="px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn" title="The exact strata.report.v2 of this round, nothing else">COPY LATEST REPORT</button>
      <div class="flex-1"></div>
      ${completed ? '' : `
      <button id="sess-complete-btn" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-emerald-300 underline tactile-btn">COMPLETE SESSION</button>`}
      <button id="sess-archive-btn" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn">${(s.status === 'archived') ? 'UNARCHIVE' : 'ARCHIVE'}</button>
      <button id="plan-discard" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-red-300 underline tactile-btn">CLOSE</button>`;

    // --- wiring -------------------------------------------------
    const wire = (id, fn) => { const el = footer.querySelector('#' + id) || body.querySelector('#' + id); if (el) el.addEventListener('click', fn); };
    _roundReportWire();   // (2026.12.21-3) the change report's own buttons
    wire('sess-copy-context', () => sessionsCopyContext());
    wire('sess-copy-report', () => copyPlanStatus());
    wire('sess-complete-btn', () => sessionsCompleteFlow(ps.sessionId, 'operator'));
    wire('sess-archive-btn', () => sessionsArchiveFlow(ps.sessionId, s.status !== 'archived'));
    const discard = footer.querySelector('#plan-discard');
    if (discard) discard.addEventListener('click', closePlanRunner);
    const reopen = body.querySelector('#sess-reopen');
    if (reopen) reopen.addEventListener('click', () => sessionsReopenFlow(ps.sessionId));
    const acc = body.querySelector('#sess-accept-complete');
    if (acc) acc.addEventListener('click', () => sessionsCompleteFlow(ps.sessionId, 'ai'));
    const keep = body.querySelector('#sess-keep-open');
    if (keep) keep.addEventListener('click', () => {
      ps.sessionDirective = 'continue';
      toast('SESSION KEPT OPEN', 'The AI\u2019s completion marker is noted; the session stays open for another round.', 'ok');
      sessionsRenderRoundScreen();
    });
    const area = body.querySelector('#sess-next-plan');
    const prevBtn = body.querySelector('#sess-preview-next');
    const runBtn = body.querySelector('#sess-run-next');
    const clipBtn = body.querySelector('#sess-paste-clip');
    if (area) {
      let timer = null;
      area.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => sessionsPreviewNext(), 350);
      });
    }
    if (prevBtn) prevBtn.addEventListener('click', () => sessionsPreviewNext(true));
    if (runBtn) runBtn.addEventListener('click', () => sessionsRunNext());
    if (clipBtn) clipBtn.addEventListener('click', async () => {
      try {
        const txt = await navigator.clipboard.readText();
        if (area) { area.value = txt; sessionsPreviewNext(); }
      } catch (err) { toast('CLIPBOARD BLOCKED', 'Paste with Ctrl+V into the box instead.', 'warn'); }
    });
    // round timeline cards
    sessionsWireTimeline(body, s);
    // focus the composer - the whole point of the screen
    if (area && !completed) setTimeout(() => area.focus({ preventScroll: true }), 60);
  }

  /* ------------------------------------------------------------------ *
   * The timeline: one collapsible card per round, the current one
   * expanded. Plans and reports are VIEWABLE and COPYABLE, never lost.
   * ------------------------------------------------------------------ */
  function sessionsTimelineHtml(s, currentN) {
    const rounds = (s && s.rounds) || [];
    if (!rounds.length) return '';
    const rows = rounds.map(r => {
      const open = (sessTimelineOpen === r.number) || (r.number === currentN && sessTimelineOpen === null);
      const tone = r.status === 'complete' ? 'text-emerald-300'
        : r.status === 'failed' ? 'text-red-300' : 'text-amber-300';
      const c = r.counts || {};
      return `
      <div class="rounded-xl border ${open ? 'border-white/[0.14] bg-black/30' : 'border-white/[0.07] bg-black/15'} overflow-hidden sess-round" data-sess-round="${r.number}">
        <button class="w-full px-3 py-2 flex items-center gap-2 text-left tactile-btn hover:bg-white/[0.03]" data-sess-toggle="${r.number}">
          <span class="material-symbols-outlined text-[14px] ${tone}">${r.status === 'complete' ? 'check_circle' : r.status === 'failed' ? 'error' : 'pending'}</span>
          <span class="font-mono text-[10px] font-bold text-zinc-200 shrink-0">ROUND ${r.number}</span>
          <span class="font-mono text-[9px] text-zinc-500 truncate flex-1">${escapeHtml(r.planSummary || r.summary || '')}</span>
          ${r.directive === 'complete' ? '<span class="px-1.5 py-0.5 rounded-full bg-emerald-400/10 border border-emerald-400/25 font-mono text-[8px] font-bold text-emerald-300 shrink-0">AI: COMPLETE</span>' : ''}
          <span class="font-mono text-[8.5px] text-zinc-600 shrink-0">${escapeHtml(sessTimeAgo(r.completedAt || r.startedAt))}</span>
          <span class="material-symbols-outlined text-[14px] text-zinc-600">${open ? 'expand_less' : 'expand_more'}</span>
        </button>
        ${open ? `
        <div class="px-3 pb-3 flex flex-col gap-1.5 border-t border-white/[0.06] pt-2">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-mono text-[9px] text-zinc-400">${(c.done || 0)} step(s) ran${c.failed ? ' · ' + c.failed + ' failed' : ''}${(r.answers || []).length ? ' · ' + r.answers.length + ' answer(s)' : ''}</span>
            <div class="flex-1"></div>
            <button class="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-300 tactile-btn" data-sess-plan="${r.number}">VIEW PLAN</button>
            <button class="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-300 tactile-btn" data-sess-report="${r.number}">VIEW FULL REPORT</button>
          </div>
          ${(r.answers || []).length ? `
          <div class="px-2 py-1.5 rounded-lg bg-black/25 border border-white/[0.05] flex flex-col gap-0.5">
            ${(r.answers || []).slice(0, 4).map(a => `
              <div class="font-mono text-[8.5px] text-zinc-500 leading-snug">Q: ${escapeHtml(String(a.question || '')).slice(0, 90)} <span class="text-zinc-300">-> ${escapeHtml(String(a.answer || '').slice(0, 90))}</span></div>`).join('')}
          </div>` : ''}
        </div>` : ''}
      </div>`;
    }).reverse().join('');
    return `
      <div class="flex flex-col gap-1.5">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[14px] text-zinc-400">history</span>
          <span class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">Session timeline</span>
          <span class="font-mono text-[9px] text-zinc-600">${rounds.length} round(s), newest first</span>
        </div>
        ${rows}
      </div>`;
  }

  function sessionsWireTimeline(root, s) {
    (root.querySelectorAll('[data-sess-toggle]') || []).forEach(b =>
      b.addEventListener('click', () => {
        sessTimelineOpen = sessTimelineOpen === Number(b.dataset.sessToggle)
          ? -1 : Number(b.dataset.sessToggle);
        sessionsRenderRoundScreen();
      }));
    (root.querySelectorAll('[data-sess-plan]') || []).forEach(b =>
      b.addEventListener('click', () => {
        const r = ((s || {}).rounds || []).find(x => x.number === Number(b.dataset.sessPlan));
        if (!r) return;
        askInfo({
          title: `Round ${r.number} - the plan`,
          body: `<pre class="recessed-well rounded-xl px-3 py-2 font-mono text-[9.5px] leading-relaxed text-zinc-300 max-h-[50vh] overflow-y-auto whitespace-pre-wrap">${escapeHtml(r.planText || '(plan text not kept for this round)')}</pre>`,
          ok: 'CLOSE',
        });
      }));
    (root.querySelectorAll('[data-sess-report]') || []).forEach(b =>
      b.addEventListener('click', () => {
        const r = ((s || {}).rounds || []).find(x => x.number === Number(b.dataset.sessReport));
        if (!r) return;
        askInfo({
          title: `Round ${r.number} - the full report`,
          body: `<pre class="recessed-well rounded-xl px-3 py-2 font-mono text-[9.5px] leading-relaxed text-zinc-300 max-h-[50vh] overflow-y-auto whitespace-pre-wrap">${escapeHtml(JSON.stringify(r.report || {}, null, 1))}</pre>`,
          ok: 'CLOSE',
        });
      }));
  }

  /* ------------------------------------------------------------------ *
   * THE COMPOSER'S ENGINE: preview the next plan (validated by the
   * real studio, priced by the phase budget), then run it as the next
   * round of THIS session.
   * ------------------------------------------------------------------ */
  let sessPreviewTimer = null;
  function sessionsPreviewNext(explicit) {
    const area = document.getElementById('sess-next-plan');
    const prev = document.getElementById('sess-next-preview');
    if (!area || !prev) return;
    const raw = area.value.trim();
    if (!raw) {
      prev.innerHTML = '<div class="font-mono text-[9.5px] text-zinc-500">Paste the next plan. It is checked against the real studio before anything runs.</div>';
      return;
    }
    if (!explicit) {
      clearTimeout(sessPreviewTimer);
      sessPreviewTimer = setTimeout(() => sessionsPreviewNext(true), 250);
      return;
    }
    const meta = sessParsePlanMeta(raw);
    prev.innerHTML = '<div class="font-mono text-[9.5px] text-zinc-500">checking the plan against the real studio\u2026</div>';
    apiCall('/api/runbook/preview', {
      method: 'POST', body: JSON.stringify({ text: raw }),
    }, true).then(r => {
      if (document.getElementById('sess-next-plan')?.value.trim() !== raw) return;
      if (!r || !r.ok) {
        prev.innerHTML = `<div class="font-mono text-[9.5px] text-red-300 leading-snug">${escapeHtml((r && r.error) || 'Could not read that plan.')}</div>`;
        return;
      }
      const steps = (r.steps || []).length;
      const machine = (r.steps || []).filter(s2 => !s2.needsHuman).length;
      const chars = raw.length;
      // THE PHASE BUDGET: the operator's "no 15,000-line dumps" rule,
      // measured. Over budget is a WARNING, never a lock.
      const over = machine > SESS_PHASE_WARN;
      const near = machine > SESS_PHASE_BUDGET && !over;
      const meta2 = sessParsePlanMeta(raw);
      let routing = '';
      if (meta2.id && planState && planState.sessionId && meta2.id !== planState.sessionId) {
        routing = `<div class="font-mono text-[9px] text-amber-300 leading-snug mt-0.5">heads-up: this plan carries taskGroupId "${escapeHtml(meta2.id)}" - it will open as its own session, not a round of this one.</div>`;
      } else if (!meta2.id && planState && planState.sessionId) {
        routing = `<div class="font-mono text-[9px] text-zinc-500 leading-snug mt-0.5">no taskGroupId - it inherits this session's (${escapeHtml(planState.sessionId)}), as the contract allows.</div>`;
      }
      prev.innerHTML = `
        <div class="flex flex-col gap-1">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="font-mono text-[9.5px] text-emerald-300 font-bold">VALID</span>
            <span class="font-mono text-[9.5px] text-zinc-300">${steps} step(s) · ${machine} machine step(s) · ${(chars / 1000).toFixed(1)}k chars</span>
            ${over ? `<span class="px-1.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/35 font-mono text-[8.5px] font-bold text-amber-200">OVER THE PHASE BUDGET (${SESS_PHASE_BUDGET}) - ASK THE AI TO PHASE IT</span>`
              : near ? `<span class="px-1.5 py-0.5 rounded-full bg-white/[0.07] border border-white/15 font-mono text-[8.5px] font-semibold text-zinc-300">near the phase budget (${SESS_PHASE_BUDGET})</span>`
              : `<span class="px-1.5 py-0.5 rounded-full bg-emerald-400/10 border border-emerald-400/25 font-mono text-[8.5px] font-semibold text-emerald-300">within the phase budget</span>`}
            ${meta2.directive === 'complete' ? '<span class="px-1.5 py-0.5 rounded-full bg-emerald-400/10 border border-emerald-400/25 font-mono text-[8.5px] font-bold text-emerald-300">AI MARKS THE TASK COMPLETE AFTER THIS ROUND</span>' : ''}
          </div>
          ${r.errorSummary || ''}
          ${routing}
        </div>`;
    }).catch(err => {
      prev.innerHTML = `<div class="font-mono text-[9.5px] text-red-300 leading-snug">${escapeHtml(err.message)}</div>`;
    });
  }

  async function sessionsRunNext() {
    const area = document.getElementById('sess-next-plan');
    if (!area) return;
    const raw = area.value.trim();
    if (!raw) {
      area.focus();
      toast('NOTHING PASTED', 'Paste the AI\u2019s next plan in the box above.', 'warn');
      return;
    }
    if (!planState || !planState.sessionId) return;
    const meta = sessParsePlanMeta(raw);
    let sid = planState.sessionId;
    // Different taskGroupId: never a silent switch (spec 5).
    if (meta.id && meta.id !== planState.sessionId) {
      const pick = await askConfirm({
        title: 'This plan belongs to another task',
        body: `It carries taskGroupId "${meta.id}", but this session is "${planState.sessionId}".`
          + ' Open the other session (or start it) and run the plan there, or run it here anyway as its own session.',
        confirmLabel: 'OPEN ITS SESSION',
      });
      if (pick) {
        // route: open the runner on that session, with the plan loaded
        await openSessionRunner(meta.id, raw);
        return;
      }
      const own = await askConfirm({
        title: 'Run it as its own session here?',
        body: 'The plan runs now, under its own taskGroupId - the current session stays untouched in AUTOMATE.',
        confirmLabel: 'RUN IT',
      });
      if (!own) return;
      sid = meta.id;
    }
    // The next round: same runner, same session, fresh plan state.
    openPlanRunner(raw, { sessionId: sid, taskGroupId: meta.id || sid,
                          taskTitle: meta.title || planState.taskTitle });
  }

  /* ------------------------------------------------------------------ *
   * The copies.
   * ------------------------------------------------------------------ */
  async function sessionsCopyContext() {
    if (!planState || !planState.sessionId) return;
    try {
      const r = await withBusy('BUILDING THE SESSION CONTEXT\u2026', () =>
        sessionsApi('context_prompt', { sessionId: planState.sessionId }));
      if (!r || !r.ok) throw new Error((r && r.error) || 'no context came back');
      // (2026.12.16-1) The copy-back can outgrow any one paste: the full
      // report + the earlier rounds + the contracts grow with the work.
      // Over the split maximum it lands as numbered .txt files instead -
      // the relay pastes them in order and nothing truncates the tail.
      const res = await copyBigTextForAi('session-context', r.prompt, {
        what: 'the session context',
        note: 'Paste the parts to your AI in order - part 1 is on the clipboard.',
      });
      if (!res.split) {
        toast('SESSION CONTEXT COPIED',
          `Round ${r.round} - paste it to your AI. It carries the full report,`
          + ' the earlier rounds, and the phased-delivery contract.', 'ok');
      }
    } catch (err) {
      toast('COPY FAILED', String(err.message || err), 'err');
    }
  }

  /* ------------------------------------------------------------------ *
   * The explicit operator actions.
   * ------------------------------------------------------------------ */
  async function sessionsCompleteFlow(sid, by) {
    const okGo = await askConfirm({
      title: 'Complete this session?',
      body: 'Every round and report is kept. Completing only closes the thread - it can be reopened at any time.',
      confirmLabel: 'COMPLETE SESSION',
    });
    if (!okGo) return;
    const r = await sessionsApi('complete', { sessionId: sid, by });
    if (r && r.ok) {
      await sessionsLoadActive(sid);
      sessionsRenderRoundScreen();
      sessionsRefreshCard();
      toast('SESSION COMPLETED', 'The thread is closed and kept - REOPEN is right there when the task grows a new round.', 'ok');
    }
  }

  async function sessionsReopenFlow(sid) {
    const r = await sessionsApi('reopen', { sessionId: sid });
    if (r && r.ok) {
      await sessionsLoadActive(sid);
      if (planState && planState.sessionId === sid) planState.sessionDirective = 'continue';
      sessionsRenderRoundScreen();
      sessionsRefreshCard();
      toast('SESSION REOPENED', 'The completion stays in the history; the thread accepts rounds again.', 'ok');
    }
  }

  async function sessionsArchiveFlow(sid, archive) {
    const r = await sessionsApi(archive ? 'archive' : 'unarchive', { sessionId: sid });
    if (r && r.ok) {
      await sessionsLoadActive(sid);
      sessionsRenderRoundScreen();
      sessionsRefreshCard();
      toast(archive ? 'SESSION ARCHIVED' : 'SESSION UNARCHIVED',
        archive ? 'Hidden from the active list, kept in history.'
                : 'Back in the active list.', 'ok');
    }
  }

  /* ------------------------------------------------------------------ *
   * The runner's left rail: the session header above the pages.
   * ------------------------------------------------------------------ */
  function sessionsRailHeader() {
    if (!planState || !planState.sessionId) return '';
    const s = activeSession;
    const title = (s && s.title) || planState.taskTitle || 'automation task';
    const n = planState.roundNumber || 1;
    const total = s && s.rounds ? s.rounds.length : n;
    return `
      <div class="mx-1 mb-2 px-2.5 py-2 rounded-xl bg-emerald-400/[0.06] border border-emerald-400/20 flex flex-col gap-1">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[13px] text-emerald-300">all_inclusive</span>
          <span class="font-mono text-[8.5px] font-bold text-emerald-200 uppercase tracking-wide truncate">Session - round ${n} of ${Math.max(total, n)}</span>
        </div>
        <div class="font-mono text-[9.5px] font-semibold text-zinc-200 leading-snug break-words">${escapeHtml(title)}</div>
        <div class="font-mono text-[8px] text-zinc-600 break-all">${escapeHtml(planState.sessionId)}</div>
      </div>`;
  }

  function sessionsRenderRail() {
    const rail = document.getElementById('plan-rail');
    if (!rail) return;
    let head = document.getElementById('plan-session-head');
    if (!head) {
      head = document.createElement('div');
      head.id = 'plan-session-head';
      rail.prepend(head);
    }
    head.innerHTML = sessionsRailHeader();
  }

  /* ------------------------------------------------------------------ *
   * THE SESSION NAVIGATOR - the AUTOMATE panel card: every session,
   * its state, its rounds, and the doors (open, rename, archive,
   * complete, reopen). Several tasks live side by side; switching
   * between them never crosses their task ids.
   * ------------------------------------------------------------------ */
  async function sessionsLoadActive(sid) {
    if (!sid) { activeSession = null; activeSessionId = ''; return; }
    try {
      const r = await sessionsApi('get', { sessionId: sid });
      if (r && r.ok) {
        activeSession = r.session;
        activeSessionId = sid;
        try { localStorage.setItem(SESS_ACTIVE_KEY, sid); } catch {}
      } else {
        activeSession = null;
        activeSessionId = '';
        try { localStorage.removeItem(SESS_ACTIVE_KEY); } catch {}
      }
    } catch { /* offline: the runner still works, sessionless */ }
  }

  async function sessionsRefreshList() {
    try {
      const r = await sessionsApi('list', {});
      sessionsList = (r && r.sessions) || [];
    } catch { sessionsList = []; }
  }

  function sessionsCardHtml() {
    const rows = sessionsList.map(s2 => {
      const mine = s2.id === activeSessionId || (planState && planState.sessionId === s2.id);
      const tone = s2.status === 'completed' ? 'text-emerald-300'
        : s2.status === 'archived' ? 'text-zinc-500'
        : s2.status === 'running' ? 'text-amber-300'
        : s2.status.startsWith('waiting') ? 'text-amber-200' : 'text-zinc-300';
      const icon = s2.status === 'completed' ? 'verified'
        : s2.status === 'archived' ? 'inventory_2'
        : s2.status === 'running' ? 'play_circle'
        : s2.status.startsWith('waiting') ? 'hourglass_top' : 'all_inclusive';
      return `
      <div class="px-2.5 py-2 rounded-xl border flex flex-col gap-1 ${mine ? 'bg-emerald-400/[0.07] border-emerald-400/25' : 'bg-black/25 border-white/[0.06] hover:border-white/[0.14]'}" data-sess-id="${escapeHtml(s2.id)}">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[14px] ${tone}">${icon}</span>
          <span class="font-mono text-[10px] font-bold text-zinc-100 truncate flex-1">${escapeHtml(s2.title)}</span>
          ${mine ? '<span class="px-1.5 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-400/30 font-mono text-[7.5px] font-bold text-emerald-200 shrink-0">OPEN</span>' : ''}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="font-mono text-[8.5px] ${tone} uppercase">${escapeHtml(s2.status.replace(/_/g, ' '))}</span>
          <span class="font-mono text-[8.5px] text-zinc-500">${s2.rounds} round(s)</span>
          <span class="font-mono text-[8.5px] text-zinc-600">${escapeHtml(sessTimeAgo(s2.updatedAt))}</span>
          <div class="flex-1"></div>
          <button class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-200 tactile-btn" data-sess-open="${escapeHtml(s2.id)}" title="Open this session in the runner - its timeline and paste-back composer">OPEN</button>
        </div>
        ${s2.lastSummary ? `<div class="font-mono text-[8.5px] text-zinc-500 truncate">last: ${escapeHtml(s2.lastSummary)}</div>` : ''}
      </div>`;
    }).join('');
    const empty = !sessionsList.length
      ? `<div class="font-mono text-[9px] text-zinc-500 leading-snug px-1">No sessions yet. A plan that carries a taskGroupId opens one automatically; the Plan Studio names the task, and every follow-up plan joins the same thread.</div>`
      : '';
    return `
      <div class="flex items-center gap-1.5">
        <span class="material-symbols-outlined text-[14px] text-emerald-300">all_inclusive</span>
        <div class="font-mono text-[10px] font-bold text-emerald-200 uppercase tracking-wide">Automation sessions</div>
        <div class="flex-1"></div>
        <span class="font-mono text-[8.5px] text-emerald-100/40">${sessionsList.length}</span>
      </div>
      <p class="font-mono text-[9px] text-zinc-500 leading-snug">Multi-round threads. A round ends at the paste-back composer, not a dead end; a session ends only when the AI marks it complete or you do.</p>
      <div class="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-0.5">${empty}${rows}</div>
      <div class="flex items-center gap-1.5">
        <button id="sess-new" class="flex-1 py-1.5 rounded-full bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[9px] font-bold text-emerald-200 tactile-btn">NEW SESSION</button>
        <button id="sess-refresh" class="px-2.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" title="Refresh the list">REFRESH</button>
      </div>`;
  }

  function sessionsRefreshCard() {
    const host = document.getElementById('sessions-card-body');
    if (!host) return;
    host.innerHTML = sessionsCardHtml();
    host.querySelectorAll('[data-sess-open]').forEach(b =>
      b.addEventListener('click', ev => {
        ev.stopPropagation();
        openSessionRunner(b.dataset.sessOpen);
      }));
    const rows = host.querySelectorAll('[data-sess-id]');
    rows.forEach(row => row.addEventListener('click', () => openSessionRunner(row.dataset.sessId)));
    const nn = host.querySelector('#sess-new');
    if (nn) nn.addEventListener('click', () => sessionsNewFlow());
    const rf = host.querySelector('#sess-refresh');
    if (rf) rf.addEventListener('click', () => sessionsBoot(true));
  }

  async function sessionsNewFlow() {
    const title = await askText({
      title: 'New automation session',
      body: 'Name the task - the studio derives a stable taskGroupId from it, and every plan that carries that id joins this thread.',
      label: 'TASK TITLE', placeholder: 'e.g. Build the abyssal mangrove family',
      confirmLabel: 'CREATE',
    });
    if (!title || !String(title).trim()) return;
    try {
      const r = await sessionsApi('create', { taskTitle: String(title).trim() });
      if (!r || !r.ok) throw new Error((r && r.error) || 'could not create');
      await sessionsBoot(true);
      await openSessionRunner(r.id);
      toast('SESSION CREATED', `"${String(title).trim()}" - paste its first plan in the composer, or copy a prompt from the Plan Studio.`, 'ok');
    } catch (err) {
      toast('CREATE FAILED', String(err.message || err), 'err');
    }
  }

  /* Open a session in the runner: the session view (timeline +
   * composer) without a live plan - the operator resumes where the
   * thread stopped. If `withPlan` is given, it loads straight into a
   * new round. */
  async function openSessionRunner(sid, withPlan) {
    if (!sid) return;
    await sessionsLoadActive(sid);
    if (!activeSession) {
      toast('NO SUCH SESSION', `Nothing is recorded under taskGroupId "${sid}".`, 'err');
      return;
    }
    const root = (typeof planRunnerDom === 'function') ? planRunnerDom() : null;
    if (!root) return;
    if (withPlan) {
      openPlanRunner(withPlan, { sessionId: sid });
      return;
    }
    root.classList.remove('hidden');
    root.classList.add('flex');
    // A session view without a live plan: reuse the round screen with a
    // synthetic planState shell pointing at the last round.
    const rounds = activeSession.rounds || [];
    const last = rounds[rounds.length - 1];
    const prev = planState;
    planState = {
      text: (last && last.planText) || '',
      pages: [], cursor: 0,
      results: [], answers: [],
      taskGroupId: activeSession.id,
      taskTitle: activeSession.title,
      sessionId: activeSession.id,
      roundNumber: (last && last.number) || 0,
      sessionDirective: (last && last.directive) || 'continue',
      _sessionViewOnly: true,
    };
    sessionsRenderRoundScreen();
    // (2026.12.21-5) THE RAIL IS A LEDGER HERE TOO - the bug was that a
    // session opened from the AUTOMATE panel stripped the rail to almost
    // nothing ("the left panel of the automation popup is empty across
    // every round"). Now the LATEST round's ledger renders from its
    // report (recovered via {action:'round_report'} when it was lost),
    // with the earlier rounds as collapsed one-liners that expand on
    // click; the session chip rides above it as always.
    if (typeof planLedgerReset === 'function') planLedgerReset();
    if (typeof planLedgerRender === 'function') planLedgerRender();
    sessionsRenderRail();
    void prev;
    sessionsRefreshCard();
  }
  window.openSessionRunner = openSessionRunner;

  /* ------------------------------------------------------------------ *
   * Boot: the card lives in the AUTOMATE surface, under the AI loop
   * card. The list is only worth fetching once the API is LIVE (apiCall
   * answers null before the boot's health check lands - the first card
   * render raced it and came up empty), so boot waits for live, and
   * every panel open re-refreshes the navigator.
   * ------------------------------------------------------------------ */
  async function sessionsBoot() {
    const host = document.getElementById('automate-body');
    if (!host) return;
    // the card shell goes up immediately; the rows follow the API
    let card = document.getElementById('sessions-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'sessions-card';
      card.className = 'p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2';
      // The AI LOOP card is prepended first; the sessions card goes
      // directly under it - the loop's move 3 and 4 ARE sessions now.
      const loop = document.getElementById('ai-loop-card');
      if (loop && loop.nextSibling) host.insertBefore(card, loop.nextSibling);
      else host.prepend(card);
      card.innerHTML = '<div id="sessions-card-body" class="flex flex-col gap-2"></div>';
      sessionsRefreshCard();
    }
    // wait for the backend to be live (the boot's health check). NOTE:
    // API is a top-level const in 01-api.js - shared global scope, but
    // NOT a window property, so the check reads the bare binding.
    for (let i = 0; i < 40 && !(typeof API !== 'undefined' && API.LIVE); i++) {
      await new Promise(r => setTimeout(r, 150));
    }
    try { activeSessionId = localStorage.getItem(SESS_ACTIVE_KEY) || ''; } catch {}
    if (activeSessionId) await sessionsLoadActive(activeSessionId);
    await sessionsRefreshList();
    sessionsRefreshCard();
  }

  (function initSessions() {
    // every panel open re-refreshes the navigator - sessions change
    // while the panel is closed, and the window system may restore the
    // panel before this file's first boot ran.
    if (typeof setAutomateOpen === 'function') {
      const _origSetAutomateOpen = setAutomateOpen;
      setAutomateOpen = function (open) {
        const r = _origSetAutomateOpen(open);
        if (open) sessionsBoot();
        return r;
      };
    }
    document.addEventListener('DOMContentLoaded', () => sessionsBoot(), { once: true });
    window.addEventListener('load', () => sessionsBoot(), { once: true });
  })();
