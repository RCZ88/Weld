/* =====================================================================
 * DesignBridge Studio - 91-sessions.js
 * THE SESSION LAYER - the runner stops being a one-shot. (2026.12.23-6)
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
    // (2026.12.23-6, FIX 1) planArr everywhere server/plan lists are
    // read: a trimmed {} answers where an array was promised.
    const ok = planArr(ps.results).filter(r => r.ok === true).length;
    const bad = planArr(ps.results).filter(r => r.ok === false).length;
    const first = (planArr(ps.pages)[0] || {}).title || 'plan';
    return `${first} - ${planArr(ps.pages).length} page(s), ${ok} step(s) ran`
      + (bad ? `, ${bad} failed` : '');
  }

  /* (2026.12.23-6, FIX 5) THE round_start MEMO. Reopening the same plan
   * inside the same round used to fire round_start again and append a
   * GHOST round row per reopen. The memo is keyed by (sessionId, plan
   * text hash) -> the round number the server gave, so a reopen adopts
   * the number without a second start. Across reloads the server's own
   * "reused" answer covers the same ground (it resumes the session's
   * open round instead of appending). */
  const sessRoundStartMemo = new Map();

  function sessPlanHash(text) {
    let h = 5381;
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + ':' + s.length;
  }

  function sessMemoSet(key, num) {
    if (sessRoundStartMemo.size > 240) {
      try { sessRoundStartMemo.delete(sessRoundStartMemo.keys().next().value); } catch {}
    }
    sessRoundStartMemo.set(key, num);
  }

  /* ------------------------------------------------------------------ *
   * The active session summary, for every surface that wants to say
   * "a session is in flight" (the Plan Studio chip, the AI loop card).
   * ------------------------------------------------------------------ */
  function sessionsActiveSummary() {
    if (activeSessionId && activeSession) {
      return { id: activeSession.id, title: activeSession.title,
               rounds: planArr(activeSession.rounds).length,
               status: activeSession.status };
    }
    if (planState && planState.sessionId) {
      return { id: planState.sessionId, title: planState.taskTitle || 'automation task',
               rounds: planState.roundNumber || 1, status: 'running' };
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * (2026.12.23-6, FIX 6) THE MINTED GROUP + THE CHOICE DIALOG + THE
   * AUTO-CONTINUE. An id-less plan gets its own session id in the
   * contract's shape (plan-<slug>-<YYYYMMDD-HHMM>); when another
   * session is open, the operator CHOOSES - nothing auto-appends.
   * ------------------------------------------------------------------ */

  /** The title a minted session gets: the plan's own taskTitle, else the
   *  first step's target/detail, else the honest generic. */
  function sessPlanTitle(ps, meta, opts) {
    const first = planArr(ps && ps.results)[0] || {};
    const t = String((meta && meta.title)
      || (ps && ps.taskTitle) || (opts && opts.taskTitle)
      || first.target || first.detail || first.title || 'automation plan').trim();
    return t.slice(0, 80) || 'automation plan';
  }

  function sessSlugify(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '').slice(0, 32) || 'task';
  }

  /** `plan-<slug>-<YYYYMMDD-HHMM>` - the minted-group shape. */
  function sessMintGroupId(title) {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-`
      + `${p(d.getHours())}${p(d.getMinutes())}`;
    return 'plan-' + sessSlugify(title) + '-' + stamp;
  }

  /** create (both spellings of the title field ride along - the new
   *  contract says title, the current server reads taskTitle).
   *  Returns the effective session id, '' when refused/offline. */
  async function sessionsEnsure(id, title) {
    try {
      const r = await sessionsApi('create', { sessionId: id, title, taskTitle: title });
      if (!r || !r.ok) return '';
      return String(r.id || id);
    } catch { return ''; }
  }

  /* THE CHOICE. An id-less plan + an open session: where does this plan
   * land? Never a silent inherit again. Resolves 'new' | 'append' |
   * 'none' (dismiss / Esc also answer 'none' - nothing is recorded). */
  function sessionsAskWherePlanLands(ps, session, meta, opts) {
    return new Promise(resolve => {
      let done = false;
      const finish = v => {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey, true);
        const veil = document.getElementById('sess-choice-veil');
        if (veil) veil.remove();
        resolve(v);
      };
      const onKey = e => {
        if (e.key === 'Escape') { try { e.stopPropagation(); } catch {} finish('none'); }
      };
      document.addEventListener('keydown', onKey, true);
      try { if (typeof round6EnsureCss === 'function') round6EnsureCss(); } catch {}
      const veil = document.createElement('div');
      veil.id = 'sess-choice-veil';
      veil.addEventListener('click', ev => { if (ev.target === veil) finish('none'); });
      const sTitle = String((session && session.title) || 'the open session');
      const sRounds = planArr(session && session.rounds).length;
      veil.innerHTML = `
        <div id="sess-choice-card" role="dialog" aria-modal="true">
          <div class="px-5 pt-5 pb-1 flex items-start gap-3">
            <span class="material-symbols-outlined text-[22px] text-amber-300 shrink-0">alt_route</span>
            <div class="min-w-0 flex-1">
              <div class="font-mono text-[13px] font-bold text-white uppercase tracking-wide">This plan has no taskGroupId.</div>
              <div class="font-mono text-[9.5px] text-zinc-400 leading-snug mt-1">Different plans never share a session silently. Where should this one land?</div>
            </div>
          </div>
          <div class="px-5 pb-2 pt-2 flex flex-col gap-2">
            <button type="button" class="sc-pick w-full text-left px-3.5 py-2.5 rounded-2xl bg-emerald-400/[0.13] hover:bg-emerald-400/25 border border-emerald-400/40 ring-1 ring-emerald-300/40 flex items-center gap-2.5 tactile-btn" data-sess-pick="new" title="Mint a fresh taskGroupId for this plan - it becomes round 1 of its own session">
              <span class="material-symbols-outlined text-[17px] text-emerald-300 shrink-0">add_circle</span>
              <span class="min-w-0 flex-1">
                <span class="block font-mono text-[11px] font-bold text-emerald-200">START A NEW SESSION <span class="ml-1 px-1.5 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-400/30 font-mono text-[7.5px] text-emerald-200 align-middle">DEFAULT</span></span>
                <span class="block font-mono text-[9px] text-zinc-400 leading-snug">its own taskGroupId \u00b7 \u201c${escapeHtml(sessPlanTitle(ps, meta, opts))}\u201d becomes round 1</span>
              </span>
            </button>
            <button type="button" class="sc-pick w-full text-left px-3.5 py-2.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.12] flex items-center gap-2.5 tactile-btn" data-sess-pick="append" title="Run this plan as the next round of the session you already have open">
              <span class="material-symbols-outlined text-[17px] text-zinc-300 shrink-0">all_inclusive</span>
              <span class="min-w-0 flex-1">
                <span class="block font-mono text-[11px] font-bold text-zinc-100">APPEND TO \u201c${escapeHtml(sTitle)}\u201d AS ROUND ${sRounds + 1}</span>
                <span class="block font-mono text-[9px] text-zinc-500 leading-snug">the session you already have open keeps this plan as its next round</span>
              </span>
            </button>
            <button type="button" class="sc-pick w-full text-left px-3.5 py-2.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.08] flex items-center gap-2.5 tactile-btn" data-sess-pick="none" title="The plan runs, but nothing is recorded in the sessions layer">
              <span class="material-symbols-outlined text-[17px] text-zinc-500 shrink-0">block</span>
              <span class="min-w-0 flex-1">
                <span class="block font-mono text-[11px] font-bold text-zinc-300">RUN WITHOUT SESSION</span>
                <span class="block font-mono text-[9px] text-zinc-600 leading-snug">no session recording - the plan still runs and reports</span>
              </span>
            </button>
          </div>
        </div>`;
      document.body.appendChild(veil);
      veil.querySelectorAll('[data-sess-pick]').forEach(b =>
        b.addEventListener('click', () => finish(b.dataset.sessPick)));
      const def = veil.querySelector('[data-sess-pick="new"]');
      if (def) { try { def.focus(); } catch {} }
    });
  }

  /* ------------------------------------------------------------------ *
   * THE HOOKS the runner (48) calls. Everything is optional at call
   * time - the runner still works with this file absent.
   * ------------------------------------------------------------------ */

  /* A plan was opened: resolve it against the sessions, start its
   * round, and say which thread it belongs to. Called from
   * openPlanRunner AFTER planState is built.
   *
   * (2026.12.23-6, FIX 6) SESSION SEPARATION - the routing rules, new:
   *   1. a plan with the SAME taskGroupId joins that session;
   *   2. a plan with NO taskGroupId NEVER inherits the open session:
   *      with a session open it ASKS (START A NEW SESSION, the default /
   *      APPEND AS ROUND N+1 / RUN WITHOUT SESSION); with none open it
   *      mints its own. Nothing may auto-append without the modal -
   *      SESS_ACTIVE_KEY restores for DISPLAY only.
   *   3. a plan with a DIFFERENT taskGroupId never silently joins.
   * (2026.12.23-6, FIX 5) round_start is memoized by (sessionId, plan
   * text hash), and a "reused":true answer adopts the open round's
   * number without treating it as an increment. */
  async function sessionsPlanOpened(ps, opts = {}) {
    if (!ps) return;
    const meta = sessParsePlanMeta(ps.text);
    ps.sessionDirective = meta.directive;
    ps.sessionDirectiveSummary = meta.summary;

    // (2026.12.23-6, FIX 6) ONE-TIME CLEANUP of the old inherit: a
    // planState that inherited its group under the old behavior does
    // not keep auto-appending - the inherited session id is dropped on
    // the next open, and the flag is never written again.
    if (ps._inheritedGroup) {
      try { delete ps._inheritedGroup; } catch { ps._inheritedGroup = undefined; }
      ps.sessionId = '';
      try { if (typeof planSave === 'function') planSave(); } catch {}
    }

    let sid = String(opts.sessionId || '').trim();
    // rule 1: the plan's own taskGroupId.
    if (!sid && meta.id) sid = meta.id;
    // the explicit continuation the runner already resolved (the
    // composer's RUN NEXT ROUND passes its session through opts).
    // (2026.12.23-6, integration) A taskGroupId the SERVER MINTED
    // mid-run (bookkeeping so one plan's pages share one automation-log
    // thread - see absorbPlanResult/live adopt) is NOT a session claim:
    // reopening the plan must not silently join or create a session from
    // it. Only a group the PLAN itself carried, or an explicit opts
    // session, may claim the session.
    if (!sid && ps.taskGroupId && !ps._taskGroupAdopted) sid = String(ps.taskGroupId);

    // rule 2: an id-less plan never inherits silently.
    if (!sid) {
      if (activeSessionId && !activeSession) await sessionsLoadActive(activeSessionId);
      const open = !!(activeSessionId && activeSession
        && activeSession.status !== 'completed' && activeSession.status !== 'archived');
      if (!open) {
        // (2026.12.23-6, integration) NO OPEN SESSION: the plan runs
        // SESSIONLESS - the rail header stays "PLAN" and nothing is
        // recorded. Sessions are opt-in: the AUTOMATE panel's NEW
        // SESSION flow, a plan that carries its own taskGroupId, or the
        // done screen's RECORD AS A SESSION card. Auto-minting here made
        // every scratch plan a project (and re-broke the sessionless
        // ledger header the v55 battery guards).
        ps.sessionId = '';
        try { if (typeof planSave === 'function') planSave(); } catch {}
        return;
      } else {
        const pick = await sessionsAskWherePlanLands(ps, activeSession, meta, opts);
        if (pick === 'append') {
          sid = activeSessionId;
        } else if (pick === 'new') {
          const title = sessPlanTitle(ps, meta, opts);
          const minted = await sessionsEnsure(sessMintGroupId(title), title);
          if (!minted) { ps.sessionId = ''; return; }
          sid = minted;
        } else {
          // RUN WITHOUT SESSION (or dismissed): no session recording.
          ps.sessionId = '';
          try { if (typeof planSave === 'function') planSave(); } catch {}
          return;
        }
      }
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
    if (!ps.taskGroupId) ps.taskGroupId = sid;    // the apply body carries the group
    try { localStorage.setItem(SESS_ACTIVE_KEY, sid); } catch {}
    try { if (typeof planSave === 'function') planSave(); } catch {}

    const memoKey = sid + '#' + sessPlanHash(ps.text);
    const memoN = sessRoundStartMemo.get(memoKey);
    try {
      // make sure the session exists, then start (or resume) the round
      const made = await sessionsApi('create', {
        sessionId: sid,
        title: ps.taskTitle || meta.title || 'automation task',
        taskTitle: ps.taskTitle || meta.title || 'automation task',
      });
      if (!made || !made.ok) return;
      if (made.id && String(made.id) !== sid) {
        sid = String(made.id);
        ps.sessionId = sid;
        if (!meta.id) ps.taskGroupId = sid;
        try { localStorage.setItem(SESS_ACTIVE_KEY, sid); } catch {}
      }
      if (typeof memoN === 'number') {
        ps.roundNumber = memoN;         // this round was already started here
      } else {
        const started = await sessionsApi('round_start', {
          sessionId: sid, planText: ps.text,
          planSummary: sessPlanSummary(ps),
        });
        if (started && started.ok) {
          // (FIX 5) "reused" means the server resumed this session's
          // OPEN round - adopt the number, never treat it as an
          // increment, never create a new round anywhere else.
          const num = Number(started.number ?? started.round) || 1;
          ps.roundNumber = num;
          sessMemoSet(memoKey, num);
        }
      }
      await sessionsApi('status', { sessionId: sid, status: 'running' });
      sessStatusSent = 'running';
      await sessionsLoadActive(sid);
      sessionsRenderRail();
      // (2026.12.21-5) the session resolves AFTER the runner's first
      // paint, so the rail ledger's ROUND header re-renders with the
      // round number the moment round_start answers.
      if (typeof planLedgerRender === 'function') planLedgerRender();
      sessionsRefreshCard();
      try { if (typeof planSave === 'function') planSave(); } catch {}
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
    // (2026.12.23-6, FIX 9) round_finish is CHECKED now, not
    // fire-and-forget: a failed record toasts ROUND NOT RECORDED and
    // leaves a RETRY RECORD chip on the composer (sessionsRecordRoundOnce).
    if (!ps._roundRecorded) sessionsRecordRoundOnce(ps);
    // waiting_for_ai unless the AI signed completion - and even then
    // the operator confirms before the session completes.
    sessStatusSent = 'waiting_for_ai';
    sessionsApi('status', { sessionId: ps.sessionId, status: 'waiting_for_ai' })
      .catch(() => {});
    sessionsRenderRoundScreen();
    return true;
  }

  /* (2026.12.23-6, FIX 9) ONE round_finish flight at a time; the
   * _roundRecorded flag flips ONLY on the server's ok. On failure the
   * composer stays open with the exact server error and a RETRY chip. */
  function sessionsRecordRoundOnce(ps) {
    if (!ps || !ps.sessionId || ps._roundRecorded || ps._roundSending) return;
    ps._roundSending = true;
    ps._roundRecordFailed = '';
    let report = {};
    try { report = JSON.parse(planStatusJson()); } catch { report = {}; }
    const ok = planArr(ps.results).filter(r => r.ok === true).length;
    const bad = planArr(ps.results).filter(r => r.ok === false).length;
    const answers = planArr(ps.answers);
    sessionsApi('round_finish', {
      sessionId: ps.sessionId,
      number: ps.roundNumber || 1,
      report,
      counts: { done: ok, failed: bad, answers: answers.length },
      answers: answers.map(a => ({
        question: a.title, answer: String(a.answer), relay: !!a.relay })),
      planSummary: sessPlanSummary(ps),
      status: bad ? 'complete' : 'complete',
      directive: ps.sessionDirective || 'continue',
    }).then(r => {
        if (!r || !r.ok) throw new Error((r && r.error) || 'the server refused the record');
        ps._roundRecorded = true;
        ps._roundRecordFailed = '';
        return sessionsLoadActive(ps.sessionId);
      })
      .then(() => {
        sessionsRefreshCard();
        if (ps === planState) sessionsRenderRoundScreen();
        // (2026.12.21-5) the rail ledger re-renders with the recorded
        // round's wall time and the earlier rounds as one-liners.
        if (typeof planLedgerRender === 'function') planLedgerRender();
        if (typeof sessionsRenderRail === 'function') sessionsRenderRail();
      })
      .catch(err => {
        ps._roundRecordFailed = String((err && err.message) || err);
        toast('ROUND NOT RECORDED', ps._roundRecordFailed
          + ' \u2014 the composer stays open; RETRY RECORD below, or copy the report and finish without the record.', 'err');
        if (ps === planState) sessionsRenderRoundScreen();
      })
      .finally(() => { ps._roundSending = false; });
  }

  /* (2026.12.23-6, integration) THE DONE SCREEN'S "RECORD AS A SESSION"
   * card: a plan that ran sessionless can be adopted INTO a fresh
   * session after the fact - mint + create + round_start, then the
   * round screen takes over and sessionsRoundDone records the walked
   * round (report + answers) as round 1. Continuation (handoff prompt,
   * ASK THE AI, RUN NEXT ROUND) comes with it. */
  async function sessionsAdoptPlanlessRun(ps) {
    if (!ps || ps.sessionId) return false;
    const btn = document.getElementById('plan-record-session');
    if (btn) { btn.disabled = true; btn.textContent = 'RECORDING…'; }
    try {
      const meta = sessParsePlanMeta(ps.text);
      const title = ps.taskTitle || meta.title || 'automation task';
      const minted = await sessionsEnsure(sessMintGroupId(title), title);
      if (!minted) {
        toast('SESSION LAYER OFFLINE',
          'the session could not be created - the plan stays sessionless, nothing was lost.', 'err');
        if (btn) { btn.disabled = false; btn.textContent = 'RECORD AS A SESSION'; }
        return false;
      }
      ps.sessionId = minted;
      if (!ps.taskGroupId) ps.taskGroupId = minted;
      try { localStorage.setItem(SESS_ACTIVE_KEY, minted); } catch {}
      try { if (typeof planSave === 'function') planSave(); } catch {}
      const started = await sessionsApi('round_start', {
        sessionId: minted, planText: ps.text,
        planSummary: sessPlanSummary(ps),
      });
      if (started && started.ok) {
        ps.roundNumber = Number(started.number ?? started.round) || 1;
        sessMemoSet(minted + '#' + sessPlanHash(ps.text), ps.roundNumber);
      }
      ps._roundRecorded = false;   // sessionsRoundDone records the walked round
      await sessionsLoadActive(minted);
      sessionsRefreshCard();
      toast('RECORDED AS A SESSION',
        `"${title}" is now round ${ps.roundNumber || 1} of its own session - continue it by rounds from here.`, 'ok');
      if (typeof renderPlanDone === 'function') renderPlanDone();
      return true;
    } catch (err) {
      toast('RECORD FAILED', String((err && err.message) || err), 'err');
      if (typeof renderPlanDone === 'function') renderPlanDone();
      return false;
    }
  }

  /* ------------------------------------------------------------------ *
   * THE ROUND SCREEN - the old dead-end, rebuilt as the session's
   * home: summary, timeline, composer, explicit completion.
   * ------------------------------------------------------------------ */
  /* ================================================================== *
   * (2026.12.25-10) WHAT THE HANDOFF PROMPT CONTAINS.
   *
   * The operator's words, verbatim: "the prompt sections, THE PROMPT
   * SHOULD SHOW DIFFERENT SECTIONS THAT IS INCLUDED in the prompt, like
   * if there's any errors, or the reports, what are the contents of the
   * report, maybe something that has been made properly, or a texture
   * that is missing - it should show WHAT IS INCLUDED IN THE PROMPT
   * PROPERLY" and "IT NEEDS TO BE PLACED WITHIN RANGE OF THE PASTE BACK
   * TEXT BOX so that IT IS CLEAR WHICH BUTTON TO PRESS so that THE AI
   * CAN GENERATE THE NEXT ROUND."
   *
   * So the composer's copy action moves INTO the composer - a STEP 1
   * strip right above the paste box - and it stops being a mystery
   * blob: a WHAT THE PROMPT CONTAINS card lists every section the
   * server's builder (studio/sessionloop.py session_context_prompt)
   * puts in the handoff, with live counts from THIS round's real data
   * (steps ran/failed, reads, written assets, answers, earlier rounds),
   * and a LOAD THE REAL TEXT door that fetches the actual digest and
   * splits it into those sections with sizes and expandable excerpts.
   * The section list mirrors the server builder's structure; the peek
   * shows the real artifact - the panel never invents a fact the prompt
   * does not carry.
   * ================================================================== */
  let sessSectionsPeek = null;   // {key: '<sid>#<round>', sections: [...], text}

  const SESS_READ_OPS = (typeof PLAN_READ_OPS !== 'undefined' && PLAN_READ_OPS)
    ? PLAN_READ_OPS
    : new Set(['find', 'query', 'inspect', 'validate', 'snapshot', 'context',
               'errors', 'size', 'lint', 'selfcheck', 'coverage', 'audit',
               'revisions', 'report']);

  /** The live facts behind the panel's rows - computed from the same
   *  planState/activeSession the server serializes, so the counts and
   *  the prompt can never disagree about the round. */
  function sessSectionsFacts(s, ps, n) {
    const rows = planArr(ps && ps.results);
    const ran = rows.filter(r => r && r.ok === true).length;
    const failedRows = rows.filter(r => r && r.ok === false);
    const reads = rows.filter(r => r && r.ok === true && SESS_READ_OPS.has(r.op)).length;
    const wrote = [];
    rows.forEach(r => planArr(r && r.changes)
      .forEach(c => { if (c && (c.name || c.id)) wrote.push(c.name || c.id); }));
    const answers = planArr(ps && ps.answers).length;
    const earlier = Math.max(0, (n || 1) - 1);
    return { ran, failedRows, reads, wrote, answers, earlier, total: rows.length };
  }

  /** Split the REAL handoff text into the builder's sections. The
   *  markers are the exact headings session_context_prompt emits; a
   * heading change on the server surfaces here as a section that says
   * so, never a silent mislabel. */
  function sessParsePromptSections(text) {
    const lines = String(text || '').split('\n');
    const RE = /^(EARLIER ROUNDS|THE ROUND \d+ REPORT.*|OPERATOR ANSWERS.*|THE CONTINUATION CONTRACT|THE PHASED DELIVERY CONTRACT.*|THE COMPLETION MARKER|format reminder.*)$/;
    const out = [];
    let cur = null;
    let firstIdx = -1;
    lines.forEach((ln, i) => {
      if (RE.test(ln)) {
        if (firstIdx < 0) firstIdx = i;
        if (cur) out.push(cur);
        cur = { head: ln.trim(), lines: [ln] };
        return;
      }
      if (cur) cur.lines.push(ln);
    });
    if (cur) out.push(cur);
    const identity = firstIdx > 0 ? lines.slice(0, firstIdx).join('\n') : lines.slice(0, 6).join('\n');
    out.unshift({ head: 'WHO / WHERE - session identity', lines: identity.split('\n') });
    return out.map(sec => {
      const txt = sec.lines.join('\n');
      return { head: sec.head, text: txt, chars: txt.length };
    });
  }

  function sessCharsBadge(chars) {
    if (typeof chars !== 'number') return '';
    const label = chars >= 1000 ? (chars / 1000).toFixed(1) + 'k' : String(chars);
    return `<span class="px-1.5 py-px rounded-full bg-white/[0.07] border border-white/10 font-mono text-[8px] text-zinc-400 shrink-0 whitespace-nowrap">${label} ch</span>`;
  }

  /** One section row: icon + label + live facts (+ size once the real
   *  text is loaded) + an excerpt toggle the peek enables. */
  function sessSectionRow(icon, tone, label, facts, chars, excerpt, idx) {
    const ex = (typeof excerpt === 'string' && excerpt.length)
      ? `<pre class="hidden mt-1 px-2 py-1.5 rounded-lg bg-black/40 border border-white/[0.06] font-mono text-[8.5px] leading-relaxed text-zinc-300 whitespace-pre-wrap max-h-40 overflow-y-auto" data-sec-ex="${idx}">${escapeHtml(excerpt)}</pre>` : '';
    const view = (typeof excerpt === 'string' && excerpt.length)
      ? `<button type="button" class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/10 font-mono text-[8px] font-bold text-zinc-300 tactile-btn shrink-0" data-sec-view="${idx}">VIEW</button>` : '';
    return `
      <div class="px-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-col">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="material-symbols-outlined text-[12px] ${tone} shrink-0">${icon}</span>
          <span class="font-mono text-[9.5px] font-bold text-zinc-200 truncate">${escapeHtml(label)}</span>
          <span class="flex-1"></span>
          ${sessCharsBadge(chars)}
          ${view}
        </div>
        <div class="font-mono text-[8.5px] text-zinc-500 leading-snug mt-0.5 pl-[20px]">${facts}</div>
        ${ex}
      </div>`;
  }

  /** The whole WHAT THE PROMPT CONTAINS card, built from live facts
   *  and (when loaded) the real digest's split sections. */
  function sessSectionsCardHtml(s, ps, n) {
    const f = sessSectionsFacts(s, ps, n);
    const key = `${(s && s.id) || (ps && ps.sessionId) || ''}#${n || 1}`;
    const peek = (sessSectionsPeek && sessSectionsPeek.key === key) ? sessSectionsPeek : null;
    const secs = peek ? peek.sections : null;
    const charsOf = (needle) => {
      if (!secs) return null;
      const sec = secs.find(x => x.head.toUpperCase().startsWith(needle));
      return sec ? sec.chars : null;
    };
    const exOf = (needle) => {
      if (!secs) return '';
      const sec = secs.find(x => x.head.toUpperCase().startsWith(needle));
      if (!sec) return '';
      const t = sec.text.trim();
      return t.length > 600 ? t.slice(0, 600) + '\n… (copy the handoff for the whole section)' : t;
    };
    const wrote = f.wrote.slice(0, 4).map(escapeHtml).join(', ')
      + (f.wrote.length > 4 ? ` +${f.wrote.length - 4} more` : '');
    const fails = f.failedRows.slice(0, 2).map(r =>
      `${escapeHtml(r.op)} — ${escapeHtml(String(r.detail || r.message || r.title || '').slice(0, 90))}`)
      .join(' · ')
      + (f.failedRows.length > 2 ? ` · +${f.failedRows.length - 2} more` : '');
    const rows = [
      sessSectionRow('badge', 'text-sky-300', 'WHO / WHERE — session identity',
        `"${escapeHtml(s.title)}" · taskGroupId ${escapeHtml(s.id)} · this handoff asks for round ${(n || 1) + 1}`,
        charsOf('WHO / WHERE'), exOf('WHO / WHERE'), 0),
      sessSectionRow('history', 'text-zinc-300', 'EARLIER ROUNDS — one line each',
        `${f.earlier} earlier round${f.earlier === 1 ? '' : 's'} of this session${f.earlier ? ', each with its step counts' : ' (this is round 1)'}`,
        charsOf('EARLIER ROUNDS'), exOf('EARLIER ROUNDS'), 1),
      sessSectionRow('receipt_long', 'text-emerald-300', `THE ROUND ${n || 1} REPORT — the digest`,
        `${f.total} step(s): ${f.ran} ran${f.failedRows.length ? `, ${f.failedRows.length} failed` : ''}${f.reads ? `, ${f.reads} read(s) reported as counts` : ''}${wrote ? ` · made: ${wrote}` : ' · no asset was written this round'}`,
        charsOf('THE ROUND'), exOf('THE ROUND'), 2),
    ];
    if (f.failedRows.length) {
      rows.push(sessSectionRow('error', 'text-red-300', 'THE ERRORS THE AI WILL SEE',
        `${f.failedRows.length} failed step(s) ride the report verbatim: ${fails}`,
        null, '', -1));
    }
    rows.push(sessSectionRow('front_hand', 'text-amber-300', 'OPERATOR ANSWERS',
      f.answers ? `${f.answers} answer(s) you gave at the round's stops, quoted with their questions` : 'none this round - the stops asked nothing',
      charsOf('OPERATOR ANSWERS'), exOf('OPERATOR ANSWERS'), 3));
    rows.push(sessSectionRow('all_inclusive', 'text-emerald-300', 'THE CONTINUATION CONTRACT',
      'answer with ONE valid strata.plan.v2 JSON · keep the same taskGroupId · ask with read ops, never redo done work',
      charsOf('THE CONTINUATION'), exOf('THE CONTINUATION'), 4));
    rows.push(sessSectionRow('stairs', 'text-amber-300', 'THE PHASED DELIVERY CONTRACT',
      'one plan = one bounded phase of the task (~30 machine steps) - giant plans are a bug',
      charsOf('THE PHASED'), exOf('THE PHASED'), 5));
    rows.push(sessSectionRow('flag_circle', 'text-emerald-300', 'THE COMPLETION MARKER',
      'session.status=complete ONLY when the WHOLE task is finished - otherwise the session stays open',
      charsOf('THE COMPLETION'), exOf('THE COMPLETION'), 6));
    rows.push(sessSectionRow('data_object', 'text-zinc-300', 'FORMAT REMINDER',
      'the strata.plan.v2 skeleton with THIS session\'s id already in it',
      charsOf('FORMAT REMINDER'), exOf('FORMAT REMINDER'), 7));
    const hint = peek
      ? `the real digest: ${peek.text.length.toLocaleString()} chars, ${secs.length} section(s)`
      : 'inspect before you copy — LOAD THE REAL TEXT sizes every section';
    return `
      <details id="sess-prompt-sections" class="rounded-xl bg-black/30 border border-white/[0.07]">
        <summary class="px-3 py-2 font-mono text-[9.5px] font-bold text-zinc-300 cursor-pointer select-none uppercase tracking-wide flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[13px] text-sky-300">plagiarism</span>
          WHAT THE PROMPT CONTAINS
          <span class="flex-1"></span>
          <span class="font-mono text-[8.5px] text-zinc-500 normal-case tracking-normal" id="sess-sections-hint">${escapeHtml(hint)}</span>
        </summary>
        <div class="px-3 pb-3 pt-1 flex flex-col gap-1.5" id="sess-sections-body">
          ${rows.join('')}
          <button type="button" id="sess-sections-peek" class="mt-1 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9px] font-bold text-zinc-200 tactile-btn">${peek ? 'RELOAD THE REAL TEXT' : 'LOAD THE REAL TEXT (sections + sizes)'}</button>
        </div>
      </details>`;
  }

  /** Fetch the real digest once per (session, round), cache it, and
   *  repaint the card from the split sections. */
  async function sessSectionsLoadPeek(sessionId, key) {
    const btn = document.getElementById('sess-sections-peek');
    if (!btn) return;
    if (!(sessSectionsPeek && sessSectionsPeek.key === key)) {
      btn.disabled = true;
      btn.textContent = 'LOADING THE REAL TEXT…';
      try {
        const r = await sessionsApi('context_prompt', { sessionId, full: false });
        if (!r || !r.ok || !r.prompt) throw new Error((r && r.error) || 'no prompt came back');
        sessSectionsPeek = { key, text: String(r.prompt), sections: sessParsePromptSections(r.prompt) };
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'LOAD THE REAL TEXT (sections + sizes)';
        toast('PEEK FAILED', String((err && err.message) || err), 'err');
        return;
      }
    }
    // repaint the card with the peek present, then rewire its buttons
    const card = document.getElementById('sess-prompt-sections');
    const ps = planState;
    const s = activeSession || { id: ps.sessionId, title: ps.taskTitle || 'automation task', rounds: [] };
    const n = (ps && ps.roundNumber) || 1;
    if (card) {
      const range = document.createRange();
      range.selectNode(card);
      const frag = range.createContextualFragment(sessSectionsCardHtml(s, ps, n));
      card.replaceWith(frag);
      sessSectionsWire(document.getElementById('plan-page-body'), sessionId, key);
    }
  }

  /** Wire the card's own buttons (peek + per-section VIEW toggles). */
  function sessSectionsWire(root, sessionId, key) {
    if (!root) return;
    const btn = root.querySelector('#sess-sections-peek');
    if (btn && !btn.dataset.sessWired) {
      btn.dataset.sessWired = '1';
      btn.addEventListener('click', () => sessSectionsLoadPeek(sessionId, key));
    }
    root.querySelectorAll('[data-sec-view]').forEach(b => {
      if (b.dataset.sessWired) return;
      b.dataset.sessWired = '1';
      b.addEventListener('click', () => {
        const ex = root.querySelector(`[data-sec-ex="${b.dataset.secView}"]`);
        if (ex) {
          ex.classList.toggle('hidden');
          b.textContent = ex.classList.contains('hidden') ? 'VIEW' : 'HIDE';
        }
      });
    });
  }

  function sessionsRenderRoundScreen() {
    const body = document.getElementById('plan-page-body');
    const footer = document.getElementById('plan-footer');
    if (!body || !footer || !planState) return;
    const ps = planState;
    const s = activeSession || {
      id: ps.sessionId, title: ps.taskTitle || 'automation task',
      status: 'waiting_for_ai', rounds: [],
    };
    const ok = planArr(ps.results).filter(r => r.ok === true).length;
    const bad = planArr(ps.results).filter(r => r.ok === false).length;
    const n = ps.roundNumber || 1;
    const directiveComplete = ps.sessionDirective === 'complete';
    const completed = s.status === 'completed';
    // (2026.12.23-6, FIX 7) the composer is hidden when the SESSION is
    // completed OR when THIS plan's session block marked the round as
    // the last - the strip above it says which and why.
    const hideComposer = completed || directiveComplete;
    // a session opened from the navigator that has no rounds yet is
    // OPEN, not "round 1 walked" - the composer waits for its first plan
    const awaitingFirst = ps._sessionViewOnly && !(planArr(s.rounds).length);
    // (2026.12.23-6, FIX 7) THE CONTINUATION STATUS STRIP - it must be
    // clear the session CAN continue (or that the AI marked it done).
    const stripLine = awaitingFirst
      ? `SESSION OPEN \u2014 paste its first plan; it becomes round 1 of "${s.title}"`
      : directiveComplete
      ? 'SESSION COMPLETE \u2014 the AI marked this round as the last.'
      : `SESSION CAN CONTINUE \u2014 this is round ${n} of "${s.title}"`;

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
      : `${planArr(ps.pages).length}/${planArr(ps.pages).length}`;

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
            <div class="font-mono text-[9.5px] text-emerald-100/60">${planArr(s.rounds).length} round(s), all kept. Reopen it to add another round - history is never erased.</div>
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
            <span class="font-mono text-[9px] text-zinc-500">round ${n} of ${planArr(s.rounds).length || n}</span>
          </div>
          <div class="font-mono text-[10.5px] text-zinc-300">${ok} step(s) ran${bad ? `, ${bad} could not` : ''}, ${planArr(ps.answers).length} answer(s) given.</div>
          <div class="font-mono text-[10px] text-zinc-500 leading-snug">Copy the session context back to the AI - it carries this round's complete report, the earlier rounds' summaries, and the continuation + phased-delivery contract. The AI answers with the next plan; you paste it right below.</div>
        </div>
        ${roundsHtml}
        ${ps._roundRecordFailed ? `
        <div class="px-4 py-2.5 rounded-2xl bg-red-400/[0.07] border border-red-400/30 flex items-center gap-2.5 flex-wrap">
          <span class="material-symbols-outlined text-[16px] text-red-300 shrink-0">error</span>
          <span class="font-mono text-[10px] font-bold text-red-200 uppercase tracking-wide shrink-0">ROUND NOT RECORDED</span>
          <span class="font-mono text-[9.5px] text-zinc-400 leading-snug min-w-0 flex-1 truncate" title="${escapeHtml(ps._roundRecordFailed)}">${escapeHtml(ps._roundRecordFailed)}</span>
          <button id="sess-retry-record" class="px-3 py-1 rounded-full bg-red-400/20 hover:bg-red-400/30 border border-red-400/35 font-mono text-[9px] font-bold text-red-100 tactile-btn shrink-0" title="Send this round's report to the session again">RETRY RECORD</button>
        </div>` : ''}
        ${completed ? '' : `
        <div class="px-4 py-2.5 rounded-2xl ${directiveComplete ? 'bg-emerald-400/[0.08] border border-emerald-400/30' : 'bg-emerald-400/[0.06] border border-emerald-400/20'} flex items-center gap-2.5 flex-wrap" id="sess-continue-strip">
          <span class="material-symbols-outlined text-[16px] text-emerald-300 shrink-0">${directiveComplete ? 'flag_circle' : 'all_inclusive'}</span>
          <span class="font-mono text-[10px] font-bold text-emerald-200 uppercase tracking-wide">${escapeHtml(stripLine)}</span>
        </div>`}
        ${hideComposer ? '' : `
        <div class="px-4 py-3 rounded-2xl bg-amber-400/[0.05] border border-amber-400/25 flex flex-col gap-2.5 sess-composer">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="material-symbols-outlined text-[15px] text-amber-300">forward_to_inbox</span>
            <span class="font-mono text-[10.5px] font-bold text-amber-200 uppercase tracking-wide">Continue this session - paste the AI's next plan</span>
            <span class="font-mono text-[9px] text-zinc-500">it becomes round ${n + 1} of "${escapeHtml(s.title)}"</span>
          </div>
          <!-- (2026.12.25-10) THE STEP-1 HANDOFF STRIP - the copy action
               the AI needs sits WITHIN REACH of the paste box it feeds:
               copy (1) -> paste (2) -> RUN NEXT ROUND (3), one unbroken
               line of sight, no hunting through the footer. -->
          <div class="rounded-2xl bg-emerald-400/[0.07] border border-emerald-400/25 px-3.5 py-3 flex flex-col gap-2">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="px-1.5 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-400/30 font-mono text-[8px] font-bold text-emerald-200 shrink-0">STEP 1</span>
              <span class="font-mono text-[10px] font-bold text-emerald-200 uppercase tracking-wide">Give this round back to your AI</span>
              <span class="flex-1"></span>
              <button id="sess-copy-context2" class="px-4 py-2 rounded-full bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-mono text-[11px] font-bold tactile-btn" title="Copies the handoff your AI needs: this round's complete report (digest), the earlier rounds, and the continuation + phased-delivery contracts">
                <span class="material-symbols-outlined text-[13px] align-middle mr-1">content_copy</span>COPY THE HANDOFF FOR YOUR AI
              </button>
            </div>
            <div class="font-mono text-[9px] text-zinc-400 leading-snug">This is THE button that lets the AI write the next round. STEP 2: paste its plan in the box below. STEP 3: RUN NEXT ROUND.</div>
            ${sessSectionsCardHtml(s, ps, n)}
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
      ${hideComposer ? `
      <button id="sess-copy-context" class="px-5 py-2 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-400/35 font-mono text-xs font-bold text-emerald-200 tactile-btn" title="The recommended copy: session identity + earlier rounds + the latest report as a DIGEST (every step and detail, read data as counts) + the continuation and phased-delivery contracts">
        <span class="material-symbols-outlined text-[13px] align-middle mr-1">content_copy</span>COPY SESSION CONTEXT (DIGEST)
      </button>` : ''}
      <button id="sess-copy-context-full" class="px-3.5 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/15 font-mono text-[11px] font-bold text-zinc-200 tactile-btn" title="The same handoff with the COMPLETE verbatim round report - for the rare round that needs every read row in the paste">
        <span class="material-symbols-outlined text-[13px] align-middle mr-1">receipt_long</span>FULL REPORT VERSION
      </button>
      ${hideComposer ? '' : `
      <button id="sess-auto-next" class="px-4 py-2 rounded-full bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/35 font-mono text-[11px] font-bold text-amber-200 tactile-btn" title="The studio asks the AI for the next plan itself - the reply lands in the box above for your review; NOTHING runs without you">
        <span class="material-symbols-outlined text-[13px] align-middle mr-1">auto_awesome</span>ASK THE AI AUTOMATICALLY
      </button>`}
      <button id="sess-copy-report" class="px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn" title="The exact strata.report.v2 of this round, nothing else">COPY LATEST REPORT</button>
      <div class="flex-1"></div>
      ${completed ? '' : `
      <button id="sess-complete-btn" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-emerald-300 underline tactile-btn">COMPLETE SESSION</button>`}
      <button id="sess-archive-btn" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn">${(s.status === 'archived') ? 'UNARCHIVE' : 'ARCHIVE'}</button>
      <button id="plan-discard" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-red-300 underline tactile-btn">CLOSE</button>`;

    // --- wiring -------------------------------------------------
    const wire = (id, fn) => { const el = footer.querySelector('#' + id) || body.querySelector('#' + id); if (el) el.addEventListener('click', fn); };
    _roundReportWire();   // (2026.12.21-3) the change report's own buttons
    wire('sess-copy-context', () => sessionsCopyContext(false));
    // (2026.12.25-10) THE COMPOSER'S OWN COPY - the primary action now
    // lives beside the paste box (STEP 1); the footer keeps the digest
    // door only for the composer-less completed view.
    wire('sess-copy-context2', () => sessionsCopyContext(false));
    {
      const _ps = ps, _sid = String(ps.sessionId || s.id || '');
      const _key = `${String(s.id || _sid)}#${n || 1}`;
      sessSectionsWire(body, _sid, _key);
    }
    // (2026.12.23-9) THE FULL VARIANT, one click away - the digest is the
    // default; a round that truly needs the verbatim report gets it
    // without touching the settings.
    wire('sess-copy-context-full', () => sessionsCopyContext(true));
    wire('sess-auto-next', () => sessionsAutoContinue(document.getElementById('sess-auto-next')));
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
    // (2026.12.23-6, FIX 9) the RETRY RECORD chip when the round did not
    // land on the server
    const recBtn = body.querySelector('#sess-retry-record');
    if (recBtn) recBtn.addEventListener('click', () => sessionsRecordRoundOnce(ps));
    // focus the composer - the whole point of the screen
    if (area && !completed && !hideComposer) setTimeout(() => area.focus({ preventScroll: true }), 60);
  }

  /* ------------------------------------------------------------------ *
   * The timeline: one collapsible card per round, the current one
   * expanded. Plans and reports are VIEWABLE and COPYABLE, never lost.
   * ------------------------------------------------------------------ */
  function sessionsTimelineHtml(s, currentN) {
    // (2026.12.23-6, FIX 1) planArr: rounds/answers can arrive as trimmed
    // objects - {} is truthy, so `|| []` guards nothing.
    const rounds = planArr(s && s.rounds);
    if (!rounds.length) return '';
    const rows = rounds.map(r => {
      const open = (sessTimelineOpen === r.number) || (r.number === currentN && sessTimelineOpen === null);
      const tone = r.status === 'complete' ? 'text-emerald-300'
        : r.status === 'failed' ? 'text-red-300' : 'text-amber-300';
      const c = r.counts || {};
      const answers = planArr(r.answers);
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
            <span class="font-mono text-[9px] text-zinc-400">${(c.done || 0)} step(s) ran${c.failed ? ' · ' + c.failed + ' failed' : ''}${answers.length ? ' · ' + answers.length + ' answer(s)' : ''}</span>
            <div class="flex-1"></div>
            <button class="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-300 tactile-btn" data-sess-plan="${r.number}">VIEW PLAN</button>
            <button class="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-300 tactile-btn" data-sess-report="${r.number}">VIEW FULL REPORT</button>
          </div>
          ${answers.length ? `
          <div class="px-2 py-1.5 rounded-lg bg-black/25 border border-white/[0.05] flex flex-col gap-0.5">
            ${answers.slice(0, 4).map(a => `
              <div class="font-mono text-[8.5px] text-zinc-500 leading-snug">Q: ${escapeHtml(String(a.question || '').slice(0, 90))} <span class="text-zinc-300">-> ${escapeHtml(String(a.answer || '').slice(0, 90))}</span></div>`).join('')}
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
        const r = planArr((s || {}).rounds).find(x => x.number === Number(b.dataset.sessPlan));
        if (!r) return;
        askInfo({
          title: `Round ${r.number} - the plan`,
          body: `<pre class="recessed-well rounded-xl px-3 py-2 font-mono text-[9.5px] leading-relaxed text-zinc-300 max-h-[50vh] overflow-y-auto whitespace-pre-wrap">${escapeHtml(r.planText || '(plan text not kept for this round)')}</pre>`,
          ok: 'CLOSE',
        });
      }));
    (root.querySelectorAll('[data-sess-report]') || []).forEach(b =>
      b.addEventListener('click', () => {
        const r = planArr((s || {}).rounds).find(x => x.number === Number(b.dataset.sessReport));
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
      const steps = planArr(r.steps).length;
      const machine = planArr(r.steps).filter(s2 => !s2.needsHuman).length;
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
        routing = `<div class="font-mono text-[9px] text-zinc-500 leading-snug mt-0.5">no taskGroupId - RUN NEXT ROUND in this composer adds it to this session explicitly; opened anywhere else, it asks where it lands.</div>`;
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
    // (2026.12.23-6, FIX 2) never replace the live planState mid-run.
    if (typeof planRunning !== 'undefined' && planRunning) {
      planRunRefuseToast();
      return;
    }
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

  /* (2026.12.23-6, FIX 7) ASK THE AI AUTOMATICALLY. The studio calls
   * POST /api/sessions {"action":"auto_continue","sessionId":S} -
   * the server-side half of the loop - and the answer (the AI's next
   * plan) lands IN THE COMPOSER for review. NOTHING runs on its own:
   * the operator still presses RUN NEXT ROUND. An older server without
   * the action gets the honest toast and the COPY HANDOFF stays usable. */
  async function sessionsAutoContinue(btn) {
    const ps = planState;
    if (!ps || !ps.sessionId) {
      toast('NO SESSION', 'This plan is not part of a session - there is nothing to continue.', 'warn');
      return;
    }
    const area = document.getElementById('sess-next-plan');
    if (!area) {
      toast('SESSION COMPLETE',
        'The last round marked this session complete - KEEP IT OPEN (above) to continue it.', 'warn');
      return;
    }
    const setBusy = on => {
      if (!btn) return;
      try {
        if (on) {
          btn.dataset.wasHtml = btn.innerHTML;
          btn.disabled = true;
          btn.innerHTML = '<span class="material-symbols-outlined text-[13px] align-middle mr-1 sess-pulse">progress_activity</span>ASKING THE AI\u2026';
        } else {
          btn.disabled = false;
          if (btn.dataset.wasHtml) btn.innerHTML = btn.dataset.wasHtml;
        }
      } catch { /* the button is a nicety - the call matters more */ }
    };
    setBusy(true);
    try {
      const r = await sessionsApi('auto_continue', { sessionId: ps.sessionId });
      if (!r) {
        toast('STUDIO OFFLINE',
          'The studio server is not answering - copy the handoff prompt instead.', 'warn');
        return;
      }
      if (!r.ok || !r.text) throw new Error(String(r.error || 'no plan came back'));
      area.value = String(r.text);
      sessionsPreviewNext(true);          // validate it against the real studio
      const prov = r.provider ? ` (via ${r.provider})` : '';
      toast('AI REPLIED' + prov,
        `Round ${r.round || (ps.roundNumber || 1) + 1} - review the plan in the box, then RUN NEXT ROUND.`, 'ok');
      const comp = (area.closest && area.closest('.sess-composer')) || area;
      try { comp.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
      try { area.focus({ preventScroll: true }); } catch {}
      // NEVER auto-run: the operator reviews, then runs.
    } catch (err) {
      const msg = String((err && err.message) || err);
      const older = /auto_continue|unknown action|not a known action|no such action|unsupported|404|not found/i.test(msg);
      if (older) {
        toast('AUTO-CONTINUE NOT AVAILABLE',
          'server has no auto-continue yet \u2014 copy the handoff prompt (COPY SESSION CONTEXT), send it to your AI, and paste its reply here.', 'warn');
      } else {
        toast('AI NOT ASKED', msg, 'err');
      }
    } finally {
      setBusy(false);
    }
  }

  /* ------------------------------------------------------------------ *
   * The copies.
   * ------------------------------------------------------------------ */
  async function sessionsCopyContext(full) {
    if (!planState || !planState.sessionId) return;
    // (2026.12.23-9) DIGEST BY DEFAULT, FULL ON DEMAND. The operator's
    // word: "not all responses from the system copied should be like 1000
    // lines." The handoff now embeds every step's state and detail with
    // the read data as COUNTS; full=true restores the complete verbatim
    // report for the rounds that need it. The default is the operator's
    // click: the button menu offers both.
    const wantFull = full === true;
    try {
      const r = await withBusy(wantFull
        ? 'BUILDING THE SESSION CONTEXT (FULL REPORT)\u2026'
        : 'BUILDING THE SESSION CONTEXT (DIGEST)\u2026', () =>
        sessionsApi('context_prompt', { sessionId: planState.sessionId,
                                        full: wantFull }));
      if (!r || !r.ok) throw new Error((r && r.error) || 'no context came back');
      // (2026.12.16-1) The copy-back can outgrow any one paste: the full
      // report + the earlier rounds + the contracts grow with the work.
      // Over the split maximum it lands as numbered .txt files instead -
      // the relay pastes them in order and nothing truncates the tail.
      const res = await copyBigTextForAi(wantFull ? 'session-context-full' : 'session-context', r.prompt, {
        what: wantFull ? 'the session context (full report)' : 'the session context (digest)',
        note: 'Paste the parts to your AI in order - part 1 is on the clipboard.',
        compactible: !wantFull,
      });
      if (!res.split) {
        toast('SESSION CONTEXT COPIED',
          `Round ${r.round} - paste it to your AI. It carries ${wantFull
            ? 'the COMPLETE verbatim report'
            : 'every step and its detail, with the read data as counts (full rows: one {"op":"report"} away)'},`
          + ' the earlier rounds, and the phased-delivery contract.', 'ok');
      }
    } catch (err) {
      toast('COPY FAILED', String(err.message || err), 'err');
    }
  }

  /* ------------------------------------------------------------------ *
   * The explicit operator actions.
   * ------------------------------------------------------------------ */
  /* (2026.12.23-6, FIX 9) the explicit operator actions are guarded:
   * a network refusal or an ok:false from the server lands as a toast
   * with the server's own error string - not as silence. */
  async function sessionsCompleteFlow(sid, by) {
    const okGo = await askConfirm({
      title: 'Complete this session?',
      body: 'Every round and report is kept. Completing only closes the thread - it can be reopened at any time.',
      confirmLabel: 'COMPLETE SESSION',
    });
    if (!okGo) return;
    try {
      const r = await sessionsApi('complete', { sessionId: sid, by });
      if (!r) throw new Error('the studio server is not answering');
      if (!r.ok) throw new Error(r.error || 'the server refused');
      await sessionsLoadActive(sid);
      sessionsRenderRoundScreen();
      sessionsRefreshCard();
      toast('SESSION COMPLETED', 'The thread is closed and kept - REOPEN is right there when the task grows a new round.', 'ok');
    } catch (err) {
      toast('COMPLETE FAILED', String((err && err.message) || err), 'err');
    }
  }

  async function sessionsReopenFlow(sid) {
    try {
      const r = await sessionsApi('reopen', { sessionId: sid });
      if (!r) throw new Error('the studio server is not answering');
      if (!r.ok) throw new Error(r.error || 'the server refused');
      await sessionsLoadActive(sid);
      if (planState && planState.sessionId === sid) planState.sessionDirective = 'continue';
      sessionsRenderRoundScreen();
      sessionsRefreshCard();
      toast('SESSION REOPENED', 'The completion stays in the history; the thread accepts rounds again.', 'ok');
    } catch (err) {
      toast('REOPEN FAILED', String((err && err.message) || err), 'err');
    }
  }

  async function sessionsArchiveFlow(sid, archive) {
    try {
      const r = await sessionsApi(archive ? 'archive' : 'unarchive', { sessionId: sid });
      if (!r) throw new Error('the studio server is not answering');
      if (!r.ok) throw new Error(r.error || 'the server refused');
      await sessionsLoadActive(sid);
      sessionsRenderRoundScreen();
      sessionsRefreshCard();
      toast(archive ? 'SESSION ARCHIVED' : 'SESSION UNARCHIVED',
        archive ? 'Hidden from the active list, kept in history.'
                : 'Back in the active list.', 'ok');
    } catch (err) {
      toast('ARCHIVE FAILED', String((err && err.message) || err), 'err');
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
    const total = s ? planArr(s.rounds).length : n;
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

  /* (2026.12.23-6, FIX 9) A FAILED REFRESH KEEPS THE PREVIOUS LIST: the
   * card never empties to "No sessions yet" on a network hiccup - it
   * says it could not refresh and offers the RETRY. */
  let sessListFailed = '';

  async function sessionsRefreshList() {
    try {
      const r = await sessionsApi('list', {});
      if (!r) { sessListFailed = 'the studio server is not answering'; return; }
      if (Array.isArray(r.sessions)) sessionsList = r.sessions;
      else sessionsList = [];
      sessListFailed = '';
    } catch (err) {
      sessListFailed = String((err && err.message) || err);
    }
  }

  function sessionsCardHtml() {
    // (2026.12.23-6, FIX 7) the CONTINUE / ASK THE AI header buttons ride
    // the card when a live, non-completed session is active - the
    // continuation affordance lives where the sessions are listed too.
    const act = (activeSessionId && activeSession
      && activeSession.status !== 'completed' && activeSession.status !== 'archived')
      ? activeSession : null;
    const actNext = act ? (planArr(act.rounds).length + 1) : 0;
    const rows = sessionsList.map(s2 => {
      const mine = s2.id === activeSessionId || (planState && planState.sessionId === s2.id);
      // (2026.12.23-6, FIX 1) a trimmed server row must not crash the
      // card on a missing status.
      const st2 = String(s2.status || 'open');
      const tone = st2 === 'completed' ? 'text-emerald-300'
        : st2 === 'archived' ? 'text-zinc-500'
        : st2 === 'running' ? 'text-amber-300'
        : st2.startsWith('waiting') ? 'text-amber-200' : 'text-zinc-300';
      const icon = st2 === 'completed' ? 'verified'
        : st2 === 'archived' ? 'inventory_2'
        : st2 === 'running' ? 'play_circle'
        : st2.startsWith('waiting') ? 'hourglass_top' : 'all_inclusive';
      return `
      <div class="px-2.5 py-2 rounded-xl border flex flex-col gap-1 ${mine ? 'bg-emerald-400/[0.07] border-emerald-400/25' : 'bg-black/25 border-white/[0.06] hover:border-white/[0.14]'}" data-sess-id="${escapeHtml(s2.id)}">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[14px] ${tone}">${icon}</span>
          <span class="font-mono text-[10px] font-bold text-zinc-100 truncate flex-1">${escapeHtml(s2.title)}</span>
          ${mine ? '<span class="px-1.5 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-400/30 font-mono text-[7.5px] font-bold text-emerald-200 shrink-0">OPEN</span>' : ''}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="font-mono text-[8.5px] ${tone} uppercase">${escapeHtml(st2.replace(/_/g, ' '))}</span>
          <span class="font-mono text-[8.5px] text-zinc-500">${Number(s2.rounds) || 0} round(s)</span>
          <span class="font-mono text-[8.5px] text-zinc-600">${escapeHtml(sessTimeAgo(s2.updatedAt))}</span>
          <div class="flex-1"></div>
          <button class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-200 tactile-btn" data-sess-open="${escapeHtml(s2.id)}" title="Open this session in the runner - its timeline and paste-back composer">OPEN</button>
        </div>
        ${s2.lastSummary ? `<div class="font-mono text-[8.5px] text-zinc-500 truncate">last: ${escapeHtml(s2.lastSummary)}</div>` : ''}
        <div class="font-mono text-[8px] text-zinc-600 truncate" title="${escapeHtml(s2.id)}">TASK GROUP ${escapeHtml(String(s2.id || ''))}</div>
      </div>`;
    }).join('');
    // (2026.12.23-6, FIX 9) "couldn't refresh" replaces the empty lie
    // when the LIST ITSELF failed - the previous rows stay on screen.
    const empty = !sessionsList.length && !sessListFailed
      ? `<div class="font-mono text-[9px] text-zinc-500 leading-snug px-1">No sessions yet. A plan that carries a taskGroupId opens one automatically; the Plan Studio names the task, and every follow-up plan joins the same thread.</div>`
      : '';
    const failedLine = sessListFailed ? `
      <div class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-red-400/[0.06] border border-red-400/20">
        <span class="material-symbols-outlined text-[12px] text-red-300 shrink-0">sync_problem</span>
        <span class="font-mono text-[8.5px] text-red-200/90 leading-snug flex-1 min-w-0">couldn't refresh the sessions — ${escapeHtml(sessListFailed)}</span>
        <button id="sess-retry-list" class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-200 tactile-btn shrink-0">RETRY</button>
      </div>` : '';
    return `
      <div class="flex items-center gap-1.5">
        <span class="material-symbols-outlined text-[14px] text-emerald-300">all_inclusive</span>
        <div class="font-mono text-[10px] font-bold text-emerald-200 uppercase tracking-wide">Automation sessions</div>
        <div class="flex-1"></div>
        ${act ? `
        <button id="sess-card-continue" class="px-2 py-0.5 rounded-full bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[8.5px] font-bold text-emerald-200 tactile-btn shrink-0" title="Open the continuation composer - paste (or ask for) the AI's next plan as round ${actNext} of ${escapeHtml(act.title || act.id)}">CONTINUE \u2192 ROUND ${actNext}</button>
        <button id="sess-card-ask" class="px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-200 tactile-btn shrink-0" title="The studio asks the AI for the next plan itself - the reply lands in the composer for your review; nothing runs without you">ASK THE AI</button>` : ''}
        <span class="font-mono text-[8.5px] text-emerald-100/40">${sessionsList.length}</span>
      </div>
      <p class="font-mono text-[9px] text-zinc-500 leading-snug">Multi-round threads. A round ends at the paste-back composer, not a dead end; a session ends only when the AI marks it complete or you do.</p>
      <div class="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-0.5">${failedLine}${empty}${rows}</div>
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
    // (2026.12.23-6, FIX 9) the couldn't-refresh RETRY
    const rl = host.querySelector('#sess-retry-list');
    if (rl) rl.addEventListener('click', async () => {
      await sessionsRefreshList();
      sessionsRefreshCard();
    });
    // (2026.12.23-6, FIX 7) the header's continuation pair for the
    // active session: CONTINUE opens the composer screen, ASK THE AI
    // opens it and then runs the auto_continue call with a spinner.
    const cont = host.querySelector('#sess-card-continue');
    if (cont) cont.addEventListener('click', () => {
      if (activeSessionId) openSessionRunner(activeSessionId);
    });
    const askBtn = host.querySelector('#sess-card-ask');
    if (askBtn) askBtn.addEventListener('click', async () => {
      const sid = activeSessionId;
      if (!sid) return;
      const was = askBtn.innerHTML;
      askBtn.disabled = true;
      askBtn.innerHTML = 'ASKING\u2026';
      try {
        await openSessionRunner(sid);            // the composer screen first
        await sessionsAutoContinue(document.getElementById('sess-auto-next'));
      } finally {
        askBtn.disabled = false;
        askBtn.innerHTML = was;
      }
    });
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
    const rounds = planArr(activeSession && activeSession.rounds);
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
