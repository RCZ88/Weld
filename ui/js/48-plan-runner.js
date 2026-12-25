/* =====================================================================
 * DesignBridge Studio - 48-plan-runner.js
 * THE PLAN RUNNER - a pasted plan walked page by page. (2026.12.23-6)
 *
 * A runbook applied in one lump answered "what happened" with a wall of
 * toasts. A PLAN has flow ops now - stages, notes, opens and, above all,
 * ask_human stops - and walking it needs a stage: machine pages run on
 * their own, human pages stop for the operator, and at the end the whole
 * story goes back to the AI as one JSON block.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const PLAN_STORE_KEY = 'dbstudio.plan.v2';

  let planState = null;       // {text, pages, cursor, results, answers}
  let planPreviewCache = null;

  /* (2026.12.23-6, FIX 2) THE DOUBLE-APPLY LOCK. withBusy's bar is a
   * promise, not a gate: a second click re-entered the run while the
   * first apply was still in flight and the same page went to the
   * server twice. planRunning is the real lock. Every run ENTRY claims
   * it (48b's planRunRange, the sync fallback below, and the until-ask
   * walk), clears it in finally, and every other entry early-returns
   * with a toast while it is set. The plan-run veil below makes the
   * whole window refuse clicks while a run is in flight. */
  let planRunning = false;

  function planRunRefuseToast() {
    toast('ALREADY RUNNING',
      'A plan is still working - it finishes before another starts.', 'warn');
  }

  /** (2026.12.23-6, FIX 1 helper) Array-shaped guard for server / round /
   *  plan data: over-budget trims can deliver {} where a list was
   *  promised, and `(x || [])` only guards the null/undefined case -
   * `{}.find` still crashes. Shared by this file, 48b and 91. */
  function planArr(v) { return Array.isArray(v) ? v : []; }

  /* (2026.12.23-6) THE ROUND-6 STYLE BLOCK. The runner does not own the
   * studio's css files, so the furniture this round adds - the run veil,
   * the run-button lockout, the session-choice dialog, the error-center
   * toast chip - styles itself from ONE injected <style>, id
   * round6-plan-css. Idempotent: one element, no matter who calls first. */
  function round6EnsureCss() {
    if (document.getElementById('round6-plan-css')) return;
    const st = document.createElement('style');
    st.id = 'round6-plan-css';
    st.textContent = `
/* FIX 2 - the run veil: above the runner (z-280) and the busy bar
   (z-300), below the ask dialog (z-420). Transparent, but it eats every
   click with a busy cursor while a plan is in flight. */
#plan-run-veil{position:fixed;inset:0;z-index:330;background:transparent;pointer-events:auto;cursor:progress}
#plan-run-veil .plan-veil-note{position:absolute;right:28px;bottom:112px;pointer-events:none;display:inline-flex;align-items:center;gap:7px;padding:7px 13px;border-radius:9999px;background:rgba(9,9,11,.87);border:1px solid rgba(255,255,255,.16);color:#e4e4e7;font:700 10px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;text-transform:uppercase}
#plan-run-veil .plan-veil-note .material-symbols-outlined{font-size:13px;color:#6ee7b7;animation:plan-veil-spin 1.1s linear infinite}
@keyframes plan-veil-spin{to{transform:rotate(360deg)}}
/* FIX 2 - every run door is visibly out of reach while a run is in flight */
body.plan-running #plan-run-page,
body.plan-running #plan-run-one,
body.plan-running #plan-run-all,
body.plan-running #plan-retry-err,
body.plan-running #plan-steps-run,
body.plan-running [data-ps-run],
body.plan-running #sess-run-next,
body.plan-running #automate-run-plan,
body.plan-running #automate-resume{opacity:.35;pointer-events:none}
/* FIX 6 - the session-choice dialog: dark, in the studio's language */
#sess-choice-veil{position:fixed;inset:0;z-index:400;background:rgba(0,0,0,.72);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:24px}
#sess-choice-card{width:100%;max-width:500px;border-radius:26px;background:rgba(14,15,19,.98);border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 64px rgba(0,0,0,.55)}
#sess-choice-veil .sc-pick{transition:background .15s ease,border-color .15s ease}
/* (2026.12.25-10) THE OPEN-FLOW CHOICE - same glass, one step above the
   session choice so the two can never share a screen undetected */
#plan-open-veil{position:fixed;inset:0;z-index:410;background:rgba(0,0,0,.72);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:24px}
#plan-open-card{width:100%;max-width:520px;border-radius:26px;background:rgba(14,15,19,.98);border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 64px rgba(0,0,0,.55)}
#plan-open-veil .poc-pick{transition:background .15s ease,border-color .15s ease}
/* FIX 8 - the error toast's VIEW chip (the drawer opens on click) */
.ec-toast-click{cursor:pointer}
.ec-toast-click:hover{border-color:rgba(248,113,113,.65)}
.ec-toast-view{align-self:flex-end;margin-top:3px;display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:9999px;background:rgba(248,113,113,.14);border:1px solid rgba(248,113,113,.35);color:#fca5a5;font:700 8.5px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.09em}
.ec-toast-click[data-tone="warn"]{cursor:pointer}
.ec-toast-click[data-tone="warn"]:hover{border-color:rgba(251,191,36,.65)}
.ec-toast-click[data-tone="warn"] .ec-toast-view{background:rgba(251,191,36,.12);border-color:rgba(251,191,36,.35);color:#fcd34d}`;
    (document.head || document.documentElement).appendChild(st);
  }
  round6EnsureCss();

  /* (2026.12.23-6, FIX 2) The veil itself: a full-screen transparent
   * div shown while planRunning - pointer-events eat every click, the
   * cursor says busy, and one quiet note (bottom-right, above the toast
   * stack) says why. Created and removed from JS; the style lives in the
   * round6 style block. */
  function planRunVeilSync() {
    try {
      let veil = document.getElementById('plan-run-veil');
      if (planRunning) {
        document.body.classList.add('plan-running');
        if (!veil) {
          veil = document.createElement('div');
          veil.id = 'plan-run-veil';
          veil.innerHTML = `<div class="plan-veil-note">`
            + `<span class="material-symbols-outlined">progress_activity</span>`
            + `<span>the plan is running \u2014 extra clicks are ignored</span></div>`;
          document.body.appendChild(veil);
        }
      } else {
        document.body.classList.remove('plan-running');
        if (veil) veil.remove();
      }
    } catch { /* the veil is a nicety - never break a run for it */ }
  }

  /* ================================================================== *
   * (2026.12.25-10) THE OPEN-FLOW GUARDS.
   *
   * The operator's words, verbatim: "there's the problem with like A NEW
   * AUTOMATION DISTURBING THE EXISTING AUTOMATION THAT IS RUNNING. when
   * the new automation with the AI planning is created, it SHOULD BE A
   * SEPARATE AUTOMATION. if it detects the same name or id, it should
   * warn the user that it's going to continue on the same thing."
   *
   * The runner is one window walking one planState - opening plan B on
   * top of a live plan A used to clobber planState mid-flight and
   * silence A forever. Three gates now stand between a pasted plan and
   * that clobber, in priority order:
   *
   *   1. MID-RUN: nothing replaces a plan while it executes. The new
   *      plan either waits in THE QUEUE (a chip in the plan rail, opened
   *      from there the moment the run stops) or the running one is
   *      brought to front. There is no "replace anyway" - the in-flight
   *      walk holds references into planState; stepping on it is the
   *      exact disturbance being fixed, consent or not.
   *   2. SAME NAME OR ID: a plan whose taskGroupId (or taskTitle)
   *      matches an existing session SAYS SO before it opens - the
   *      operator picks CONTINUE the same automation (round N+1 of
   *      that session) or START A SEPARATE AUTOMATION (the plan text is
   *      rewritten with a freshly minted taskGroupId, so it lands as
   *      its own session, round 1). Never a silent join again.
   *   3. A DIFFERENT, UNFINISHED PLAN IS OPEN: focus it, queue the new
   *      one, or swap - and a swap KEEPS the current plan in RECENT
   *      PLANS at its live cursor, so nothing is lost, only parked.
   *
   * The composer's own continuation (RUN NEXT ROUND with opts.sessionId)
   * and a plain reopen of the same text pass every gate untouched.
   * ================================================================== */
  const planQueue = [];
  let planOpeningFromQueue = false;

  /** The choice veil itself: one card, up to three picks, Esc and
   *  outside-click answer null. Reuses the round-6 choice glass so the
   *  two dialogs are one design language. */
  function planOpenChoice(cfg) {
    return new Promise(resolve => {
      let done = false;
      const finish = v => {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey, true);
        const veil = document.getElementById('plan-open-veil');
        if (veil) veil.remove();
        resolve(v);
      };
      const onKey = e => {
        if (e.key === 'Escape') { try { e.stopPropagation(); } catch {} finish(null); }
      };
      document.addEventListener('keydown', onKey, true);
      try { round6EnsureCss(); } catch {}
      const toneMap = {
        emerald: 'bg-emerald-400/[0.13] hover:bg-emerald-400/25 border border-emerald-400/40 text-emerald-200',
        amber:   'bg-amber-400/[0.13] hover:bg-amber-400/25 border border-amber-400/40 text-amber-200',
        sky:     'bg-sky-400/[0.13] hover:bg-sky-400/25 border border-sky-400/40 text-sky-200',
        red:     'bg-red-400/[0.10] hover:bg-red-400/20 border border-red-400/35 text-red-200',
        zinc:    'bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] text-zinc-200',
      };
      const veil = document.createElement('div');
      veil.id = 'plan-open-veil';
      veil.addEventListener('click', ev => { if (ev.target === veil) finish(null); });
      veil.innerHTML = `
        <div id="plan-open-card" role="dialog" aria-modal="true">
          <div class="px-5 pt-5 pb-1 flex items-start gap-3">
            <span class="material-symbols-outlined text-[22px] text-amber-300 shrink-0">${escapeHtml(cfg.icon || 'alt_route')}</span>
            <div class="min-w-0 flex-1">
              <div class="font-mono text-[13px] font-bold text-white uppercase tracking-wide">${escapeHtml(cfg.title || '')}</div>
              <div class="font-mono text-[9.5px] text-zinc-400 leading-snug mt-1">${escapeHtml(cfg.body || '')}</div>
            </div>
          </div>
          <div class="px-5 pb-5 pt-2 flex flex-col gap-2">
            ${(cfg.picks || []).map(p => `
              <button type="button" class="poc-pick w-full text-left px-3.5 py-2.5 rounded-2xl flex items-center gap-2.5 tactile-btn ${toneMap[p.tone] || toneMap.zinc}" data-poc="${escapeHtml(p.value)}">
                <span class="material-symbols-outlined text-[17px] shrink-0">${escapeHtml(p.icon || 'chevron_right')}</span>
                <span class="min-w-0 flex-1">
                  <span class="block font-mono text-[11px] font-bold">${escapeHtml(p.label || p.value)}${p.def ? ' <span class="ml-1 px-1.5 py-0.5 rounded-full bg-white/10 border border-white/20 font-mono text-[7.5px] text-zinc-300 align-middle">DEFAULT</span>' : ''}</span>
                  <span class="block font-mono text-[9px] text-zinc-400 leading-snug">${escapeHtml(p.sub || '')}</span>
                </span>
              </button>`).join('')}
          </div>
        </div>`;
      document.body.appendChild(veil);
      veil.querySelectorAll('[data-poc]').forEach(b =>
        b.addEventListener('click', () => finish(b.dataset.poc)));
    });
  }

  /** A best-effort fresh session list for the same-id detector. Falls
   *  back to the sessions module's own rows when the server is busy -
   *  a stale list only changes the WORDING of a warning, never a gate. */
  async function planSessionsSnapshot() {
    try {
      const r = await apiCall('/api/sessions', {
        method: 'POST', body: JSON.stringify({ action: 'list' }),
      });
      if (r && Array.isArray(r.sessions)) return r.sessions;
    } catch { /* offline: the fallback below is still honest */ }
    try {
      if (typeof sessionsList !== 'undefined' && Array.isArray(sessionsList))
        return sessionsList;
    } catch {}
    return [];
  }

  /** Mint a session-grade taskGroupId locally when the sessions module
   *  is somehow not loaded - same shape as its own minter. */
  function planMintGroupId(title) {
    if (typeof sessMintGroupId === 'function') return sessMintGroupId(title);
    const d = new Date(); const p = n => String(n).padStart(2, '0');
    const slug = String(title || 'task').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'task';
    return `plan-${slug}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-`
      + `${p(d.getHours())}${p(d.getMinutes())}`;
  }

  /** Rewrite the plan's taskGroupId so it lands as a SEPARATE
   *  automation. Surgical: only the id's own quoted value changes, so
   *  the rest of the pasted plan is untouched. Answers {ok, id, text}
   *  or {ok:false} when the text carries no rewritable id. */
  function planSeparateGroupId(text, oldId, title) {
    if (!oldId) return { ok: false };
    const esc = oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('("taskGroupId"\\s*:\\s*")' + esc + '(")');
    if (!re.test(text)) return { ok: false };
    const nid = planMintGroupId(title);
    return { ok: true, id: nid, text: text.replace(re, '$1' + nid + '$2') };
  }

  /** THE QUEUE. Parked plans paint as one chip in the plan rail - it
   *  opens the next one when no run is in flight, and says so when one
   *  is. Deduped by text, capped at six: a queue is a courtesy, not a
   *  warehouse. */
  function planQueuePush(text, opts) {
    if (planQueue.some(q => q.text === text)) return;
    planQueue.push({ text, opts: opts || {} });
    if (planQueue.length > 6) planQueue.shift();
    planQueuePaint();
  }

  function planQueuePaint() {
    const chip = document.getElementById('plan-queue-chip');
    if (!chip) return;
    const n = planQueue.length;
    chip.classList.toggle('hidden', !n);
    if (!n) return;
    const cnt = chip.querySelector('#plan-queue-count');
    if (cnt) cnt.textContent = String(n);
    chip.title = `${n} plan(s) waiting - click to open the next one once nothing is running`;
  }

  async function planQueueOpenNext() {
    if (!planQueue.length) return;
    if (planRunning) { planRunRefuseToast(); return; }
    const next = planQueue.shift();
    planQueuePaint();
    // the queue's own pick skips the unfinished-plan gate once - the
    // operator already chose this moment.
    planOpeningFromQueue = true;
    try { await openPlanRunner(next.text, next.opts); }
    finally { planOpeningFromQueue = false; }
  }

  /** The gate itself. Returns {ok:false} (handled: queued / focused /
   *  dismissed) or {ok:true, text} with a possibly rewritten text. */
  async function planOpenGate(raw, opts) {
    const sameReopen = !!(planState && planState.text === raw);

    /* --- GATE 1: a run is in flight -------------------------------- */
    if (planRunning && !sameReopen) {
      const rt = (planState && planState.taskTitle)
        || (planArr(planState && planState.pages)[0] || {}).title || 'the running plan';
      const pick = await planOpenChoice({
        icon: 'progress_activity',
        title: 'AN AUTOMATION IS RUNNING',
        body: `"${rt}" is mid-step. Nothing may step on a running plan - this is exactly the disturbance the guards exist to stop.`,
        picks: [
          { value: 'queue', label: 'THIS ONE WAITS IN THE QUEUE',
            sub: 'it opens from the plan rail the moment the run stops',
            icon: 'queue', tone: 'amber', def: true },
          { value: 'front', label: 'BRING THE RUNNING ONE IN FRONT',
            sub: 'its window is already open - nothing else changes',
            icon: 'visibility', tone: 'emerald' },
          { value: 'cancel', label: 'NEVER MIND', sub: 'nothing opens, nothing is parked',
            icon: 'close', tone: 'zinc' },
        ],
      });
      if (pick === 'queue') {
        planQueuePush(raw, opts);
        const qt = ((typeof sessParsePlanMeta === 'function' ? sessParsePlanMeta(raw) : {}) || {}).title
          || 'the new plan';
        toast('QUEUED - THE RUN IS UNTOUCHED',
          `"${qt}" waits in the plan rail (bottom of The plan) and opens the moment "${rt}" stops.`, 'ok');
      } else if (pick === 'front') {
        const r = planRunnerDom();
        r.classList.remove('hidden'); r.classList.add('flex');
      }
      return { ok: false };
    }

    /* --- GATE 2: same name or id as an existing session ------------- */
    let meta = { id: '', title: '' };
    try { if (typeof sessParsePlanMeta === 'function') meta = sessParsePlanMeta(raw) || meta; } catch {}
    const ownContinuation = !!(opts.sessionId && meta.id && opts.sessionId === meta.id);
    if (!ownContinuation && !sameReopen && (meta.id || meta.title)
        && typeof sessParsePlanMeta === 'function') {
      const list = await planSessionsSnapshot();
      const idHit = meta.id ? list.find(s => s && s.id === meta.id) : null;
      const titleHit = !idHit && meta.title
        ? list.find(s => s && String(s.title || '').toLowerCase() === meta.title.toLowerCase()) : null;
      const hit = idHit || titleHit;
      if (hit) {
        const rounds = Array.isArray(hit.rounds) ? hit.rounds.length : 0;
        const byId = !!idHit;
        const pick = await planOpenChoice({
          icon: 'alt_route',
          title: 'SAME AUTOMATION DETECTED',
          body: `This plan carries the ${byId ? 'same taskGroupId' : 'same task name'} as "${hit.title || 'an existing session'}" - continuing it appends its round ${rounds + 1} to THAT automation.`,
          picks: [
            { value: 'continue', label: `CONTINUE "${(hit.title || 'the session').slice(0, 40)}"`,
              sub: `round ${rounds + 1} joins the same session - its history, reports and contracts ride along`,
              icon: 'all_inclusive', tone: 'emerald', def: byId },
            { value: 'separate', label: 'START A SEPARATE AUTOMATION',
              sub: 'the plan is rewritten with a fresh taskGroupId - a new session, round 1',
              icon: 'call_split', tone: 'sky', def: !byId },
            { value: 'cancel', label: 'NEVER MIND', sub: 'nothing opens',
              icon: 'close', tone: 'zinc' },
          ],
        });
        if (!pick) return { ok: false };
        if (pick === 'separate') {
          const sep = planSeparateGroupId(raw, meta.id,
            meta.title || (planArr(planState && planState.pages)[0] || {}).title || 'plan');
          if (sep.ok) {
            raw = sep.text;
            toast('SEPARATE AUTOMATION',
              `taskGroupId rewritten to ${sep.id} - this plan opens as its OWN session, round 1.`, 'ok');
          } else {
            toast('COULD NOT SPLIT IT',
              'the pasted text carries no rewritable taskGroupId - the plan continues the same session after all.', 'warn');
          }
        }
      }
    }

    /* --- GATE 3: a different, unfinished plan is already open ------- */
    const cur = planState;
    const continuation = !!(opts.sessionId && cur && cur.sessionId === opts.sessionId);
    if (cur && cur.text !== raw && !continuation && !sameReopen
        && !planOpeningFromQueue) {
      const finished = cur.cursor >= planArr(cur.pages).length - 1;
      if (!finished) {
        const ct = cur.taskTitle
          || (planArr(cur.pages)[0] || {}).title || 'the open plan';
        const pick = await planOpenChoice({
          icon: 'layers',
          title: 'ANOTHER PLAN IS ALREADY OPEN',
          body: `"${ct}" is unfinished (page ${(cur.cursor || 0) + 1} of ${planArr(cur.pages).length}). Opening this one on top of it would disturb it - pick what happens:`,
          picks: [
            { value: 'front', label: 'BRING THE OPEN ONE IN FRONT',
              sub: 'you forgot it was there - it shows, nothing changes',
              icon: 'visibility', tone: 'emerald', def: true },
            { value: 'queue', label: 'THIS ONE WAITS IN THE QUEUE',
              sub: 'it opens from the plan rail when the current one stops',
              icon: 'queue', tone: 'amber' },
            { value: 'swap', label: 'SWAP - OPEN THE NEW ONE',
              sub: `"${ct}" stays in RECENT PLANS at its live page - one click resumes it`,
              icon: 'swap_horiz', tone: 'sky' },
            { value: 'cancel', label: 'NEVER MIND', sub: 'nothing opens',
              icon: 'close', tone: 'zinc' },
          ],
        });
        if (!pick) return { ok: false };
        if (pick === 'front') {
          const r = planRunnerDom();
          r.classList.remove('hidden'); r.classList.add('flex');
          return { ok: false };
        }
        if (pick === 'queue') {
          planQueuePush(raw, opts);
          toast('QUEUED BESIDE THE OPEN PLAN',
            'The plan rail carries it now - it opens when the current one is not mid-run.', 'ok');
          return { ok: false };
        }
        if (pick !== 'swap') return { ok: false };
        // SWAP: the current plan keeps its live cursor in RECENT PLANS
        // before the new text takes the runner - reopen, not restart.
        try { planHistoryPush(cur.text, cur.pages, cur.results, cur.cursor); } catch {}
        toast('PLANS SWAPPED',
          `"${ct}" is in RECENT PLANS at page ${(cur.cursor || 0) + 1} - reopen it there any time.`, 'ok');
      }
    }
    return { ok: true, text: raw };
  }

  /* ------------------------------------------------------------------ *
   * Geometry of a plan: split the validated steps into pages.
   *  - a `stage` step opens a new page and names it
   *  - an `ask_human` step is its own page (a stop)
   *  - everything else joins the current page
   * The from/to indexes are 1-based step numbers, matching what the
   * server's /api/runbook/apply expects.
   * ------------------------------------------------------------------ */
  function planPages(rows) {
    const pages = [];
    let cur = null;
    // relay-like ops: ask_human, relay, and the three prompt-round ops the
    // studio builds itself (prompt / role / restyle). Each is its own page -
    // a stop where the operator copies a prompt and pastes a reply.
    const stopOps = new Set(['ask_human', 'relay', 'prompt', 'role', 'restyle', 'fixbatch']);
    rows.forEach((r, idx) => {
      const n = idx + 1;                      // 1-based step number
      if (stopOps.has(r.op)) {
        if (cur) pages.push(cur);
        pages.push({ kind: 'ask', from: n, to: n + 1, title: r.title ||
          (r.op === 'relay' ? 'ASK YOUR AI'
            : r.op === 'prompt' ? 'COPY THE ENGINEERED PROMPT'
            : r.op === 'role' ? 'COPY THE ROLE BRIEFING'
            : r.op === 'restyle' ? 'COPY THE RESTYLE ROUND'
            : r.op === 'fixbatch' ? 'COPY THE BATCH REPAIR ROUND'
            : 'YOUR MOVE'), row: r });
        cur = null;
        return;
      }
      if (r.op === 'stage' || !cur) {
        if (cur) pages.push(cur);
        cur = { kind: 'auto', from: n, to: n + 1,
                title: r.op === 'stage' ? (r.stage || 'Untitled stage') : 'Run',
                stageNote: r.op === 'stage' ? (r.note || '') : '' };
        return;
      }
      cur.to = n + 1;
    });
    if (cur) pages.push(cur);
    return pages;
  }

  const PLAN_READ_OPS = new Set(['find', 'query', 'inspect', 'validate', 'snapshot', 'context', 'errors', 'size', 'lint', 'world.validate', 'selfcheck', 'coverage', 'audit',
    // (2026.12.21-5) contract §7: the two new plan reads join the set -
    // their rows report as READ (cyan) in the rail ledger and the status.
    'revisions', 'report']);

  function planHasFlowOps(rows) {
    return rows.some(r => ['ask_human', 'relay', 'prompt', 'role', 'restyle', 'stage', 'note', 'open'].includes(r.op));
  }

  /* ------------------------------------------------------------------ *
   * Persistence: a plan survives a reload at the page it stopped on.
   * ------------------------------------------------------------------ */
  function planSave() {
    if (!planState) return;
    try {
      // (2026.12.23-6, FIX 6) _inheritedGroup is GONE from the payload: the
      // old inherit behavior wrote it, and the one-time cleanup in
      // sessionsPlanOpened is what removes it. It is never persisted (or
      // re-fired) again.
      const { text, pages, cursor, results, answers, taskGroupId, taskTitle,
              sessionId, roundNumber, sessionDirective, sessionDirectiveSummary,
              _roundRecorded, _sessionViewOnly, _taskGroupAdopted,
              scopeFolder } = planState;
      const rows = planArr(results);
      let payload = JSON.stringify({ text, pages, cursor, results: rows, answers: planArr(answers), taskGroupId, taskTitle,
              sessionId, roundNumber, sessionDirective, sessionDirectiveSummary,
              _roundRecorded, _sessionViewOnly, _taskGroupAdopted,
              scopeFolder });
      // Read ops can carry big data (inspected sources, query pages); a
      // plan too big for localStorage would save NOTHING, so the data is
      // the first thing to go - re-running a read page brings it back.
      if (payload.length > 1200000) {
        payload = JSON.stringify({ text, pages, cursor, answers: planArr(answers),
          sessionId, roundNumber, sessionDirective, sessionDirectiveSummary,
          _roundRecorded, _sessionViewOnly,
          results: rows.map(r => ({ ...r, data: undefined })) });
      }
      localStorage.setItem(PLAN_STORE_KEY, payload);
    } catch {}
  }

  /* (2026.12.19-4) THE SCOPE CHIP: what the automation session was
   * limited to, straight off the report's stamp. Cosmetic by design -
   * never break a run for it.
   */
  function planScopeNote(r) {
    try {
      const host = document.getElementById('plan-scope-chip');
      if (!host) return;
      const sc = r.scope || {};
      if (!sc.folder) { host.classList.add('hidden'); return; }
      host.classList.remove('hidden');
      host.textContent = 'SCOPE ' + sc.folder + ' · ' +
        (sc.visibleAssets ?? '?') + '/' + (sc.totalAssets ?? '?') +
        ' assets · writes outside are REFUSED';
      host.title = 'This automation session is limited to the folder ' + sc.folder +
        '. Reads report only what is inside it; writes outside are refused.';
    } catch { /* the chip is cosmetic; never break a run for it */ }
  }

  function planLoadSaved() {
    try {
      const raw = localStorage.getItem(PLAN_STORE_KEY);
      if (!raw) return null;
      const got = JSON.parse(raw);
      if (got && got.text && Array.isArray(got.pages) && got.pages.length) return got;
    } catch {}
    return null;
  }

  function planClearSaved() {
    try { localStorage.removeItem(PLAN_STORE_KEY); } catch {}
  }

  /* ------------------------------------------------------------------ *
   * PLAN HISTORY: every plan that was OPENED lands here, newest first,
 * capped at 20. The single in-progress slot above survives a reload;
 * this list is the archive - the previous automations are reopenable
 * from the AUTOMATE panel even after they were finished, closed or
 * replaced. An entry carries where it stopped and how much ran, so the
 * card can say what each one is before anything is clicked.
   * ------------------------------------------------------------------ */
  const PLAN_HISTORY_KEY = 'dbstudio.plan.history';
  function planHistoryAll() {
    try {
      const got = JSON.parse(localStorage.getItem(PLAN_HISTORY_KEY) || '[]');
      return Array.isArray(got) ? got : [];
    } catch { return []; }
  }
  function planHistoryPush(text, pages, results, cursor) {
    try {
      const rows = planArr(results);
      const done = rows.filter(r => r.ok === true).length;
      const failed = rows.filter(r => r.ok === false).length;
      const entry = {
        ts: Date.now(),
        text: String(text || ''),
        pages: (pages || []).length,
        cursor: cursor || 0,
        done, failed,
        title: ((pages || [])[(cursor || 0)] || {}).title
          || ((pages || [])[0] || {}).title || 'plan',
      };
      const list = planHistoryAll().filter(x => x.text !== entry.text);
      list.unshift(entry);
      // A plan text can be huge; keep the archive honest but bounded.
      let kept = [];
      let bytes = 0;
      for (const e of list.slice(0, 20)) {
        bytes += (e.text || '').length;
        if (bytes > 2400000) break;
        kept.push(e);
      }
      localStorage.setItem(PLAN_HISTORY_KEY, JSON.stringify(kept));
    } catch {}
  }
  function planHistoryRemove(ts) {
    try {
      localStorage.setItem(PLAN_HISTORY_KEY,
        JSON.stringify(planHistoryAll().filter(x => x.ts !== ts)));
    } catch {}
  }

  /* ------------------------------------------------------------------ *
   * The overlay. One DOM tree, created once, shown and refilled.
   * ------------------------------------------------------------------ */
  function planRunnerDom() {
    let root = document.getElementById('plan-runner');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'plan-runner';
    root.className = 'hidden fixed inset-0 z-[280] items-center justify-center p-6';
    // (2026.12.23-8) The COPY STATUS tooltip answers the operator's
    // question in place ("does it copy like the overall ALL THE STATUS
    // that includes everything of like the things retrieved or what?
    // is it the overall progress of things?") - and the click no longer
    // copies blindly: copyPlanStatus opens the cps- choice modal (the
    // FULL REPORT with everything retrieved, or the SUMMARY).
    root.innerHTML = `
      <div class="absolute inset-0 bg-black/70 backdrop-blur-sm"></div>
      <div class="relative w-full max-w-5xl h-[86vh] flex rounded-[26px] glass-pod-panel overflow-hidden">
        <div class="w-56 shrink-0 border-r border-white/[0.08] flex flex-col">
          <div class="px-4 pt-4 pb-2 flex items-center gap-2">
            <span class="material-symbols-outlined text-[16px] text-emerald-300">route</span>
            <span class="font-mono text-[11px] font-bold text-white uppercase tracking-wider">The plan</span>
          </div>
          <div class="font-mono text-[9px] text-zinc-500 px-4 pb-2" id="plan-title">—</div>
          <div class="font-mono text-[9px] px-4 pb-2 hidden text-sky-300 bg-sky-950/40 rounded mx-3 mb-1 py-1 px-2 border border-sky-900" id="plan-scope-chip"></div>
          <div class="flex-1 overflow-y-auto px-2 pb-2 flex flex-col gap-1" id="plan-rail"></div>
          <div class="p-2 border-t border-white/[0.08] flex flex-col gap-1">
            <button id="plan-queue-chip" class="hidden w-full px-3 py-1.5 rounded-xl bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/30 font-mono text-[9.5px] font-bold text-amber-200 tactile-btn flex items-center justify-center gap-1.5" title="Plans that wait because a run was in flight - click to open the next one">
              <span class="material-symbols-outlined text-[12px]">queue</span>
              <span id="plan-queue-count">0</span> PLAN(S) WAITING - OPEN THE NEXT
            </button>
            <button id="plan-copy-status" class="w-full px-3 py-1.5 rounded-xl bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[10px] font-bold text-emerald-200 tactile-btn" title="Hands your AI the FULL round report: every step's result, everything the read steps retrieved, the stages, your answers, and where the plan stopped.">COPY STATUS FOR THE AI</button>
            <button id="plan-copy-link" class="w-full px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-300 tactile-btn">COPY AS A LINK</button>
            <button id="plan-close" class="w-full px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-300 tactile-btn">CLOSE</button>
          </div>
        </div>
        <div class="flex-1 min-w-0 flex flex-col">
          <div class="px-6 pt-5 pb-3 border-b border-white/[0.08] flex items-center gap-3">
            <span class="material-symbols-outlined text-[20px] text-zinc-300" id="plan-page-icon">bolt</span>
            <div class="flex flex-col min-w-0">
              <div class="font-mono text-[13px] font-bold text-white truncate" id="plan-page-title">—</div>
              <div class="font-mono text-[9.5px] text-zinc-500" id="plan-page-sub">—</div>
            </div>
            <div class="flex-1"></div>
            <div class="font-mono text-[10px] text-zinc-400" id="plan-progress">—</div>
          </div>
          <div class="flex-1 overflow-y-auto px-6 py-4" id="plan-page-body"></div>
          <div class="px-6 py-3 border-t border-white/[0.08] flex items-center gap-2" id="plan-footer"></div>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.querySelector('#plan-close').addEventListener('click', closePlanRunner);
    root.querySelector('#plan-copy-status').addEventListener('click', copyPlanStatus);
    root.querySelector('#plan-copy-link').addEventListener('click', copyPlanAsLink);
    // (2026.12.25-10) the queue chip: parked plans live in the rail until
    // no run is in flight - one click opens the next one.
    const pq = root.querySelector('#plan-queue-chip');
    if (pq) pq.addEventListener('click', () => { planQueueOpenNext(); });
    return root;
  }

  function closePlanRunner() {
    const root = document.getElementById('plan-runner');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  /* ------------------------------------------------------------------ *
   * Opening: validate the whole plan once, then walk it.
   * ------------------------------------------------------------------ */
  async function openPlanRunner(text, opts = {}) {
    let raw = String(text || '').trim();
    if (!raw) return;
    // (2026.12.25-10) THE OPEN-FLOW GATES run BEFORE anything is touched:
    // mid-run plans are never clobbered, same-name/same-id plans warn,
    // unfinished plans are never silently replaced.
    const gate = await planOpenGate(raw, opts);
    if (!gate.ok) return;
    raw = gate.text;
    const root = planRunnerDom();
    // The window system reads this: a minimized plan tab carries its text
    // in the tab record, so restoring it after a reload re-runs the whole
    // plan instead of restoring a hollow shell.
    root.__planText = raw;
    root.classList.remove('hidden'); root.classList.add('flex');
    document.getElementById('plan-page-body').innerHTML =
      '<div class="font-mono text-[11px] text-zinc-500">checking the plan against the real studio…</div>';
    // (2026.12.23-6, FIX 3) WAIT FOR THE SERVER BEFORE JUDGING THE PLAN.
    // The old loop tested `window.API` - API is a top-level const in
    // 01-api.js, never a window property, so the wait never waited:
    // offline, apiCall answered null after zero seconds and `if (!r.ok)`
    // threw, leaving the overlay stuck on "checking the plan…". The
    // BARE binding is the test (the 91 sessionsBoot pattern), and a
    // null answer bails honestly instead of crashing.
    for (let i = 0; i < 40 && !(typeof API !== 'undefined' && API && API.LIVE); i++) {
      await new Promise(res => setTimeout(res, 150));
    }
    if (typeof API === 'undefined' || !API || !API.LIVE) {
      toast('STUDIO OFFLINE',
        'The studio server is not answering - the plan was not checked. Open it again once the server is back.', 'err');
      closePlanRunner();
      return;
    }
    let r;
    try {
      r = await withBusy('CHECKING THE PLAN…', () => apiCall('/api/runbook/preview', {
        method: 'POST', body: JSON.stringify({ text: raw, scopeFolder: opts.scopeFolder || '' }),
      }));
    } catch (err) {
      document.getElementById('plan-page-body').innerHTML =
        `<div class="font-mono text-[11px] text-red-300">${escapeHtml(err.message)}</div>`;
      return;
    }
    // (2026.12.23-6, FIX 3) apiCall answers null while the backend is not
    // live - bail honestly, never dereference it blind.
    if (!r) {
      toast('STUDIO OFFLINE',
        'The studio server is not answering - the plan was not checked. Open it again once the server is back.', 'err');
      closePlanRunner();
      return;
    }
    if (!r.ok) {
      document.getElementById('plan-page-body').innerHTML =
        `<div class="font-mono text-[11px] text-red-300 leading-relaxed">${escapeHtml(r.error || 'Could not read that plan.')}</div>`;
      return;
    }
    const pages = planPages(planArr(r.steps));
    if (!pages.length) {
      document.getElementById('plan-page-body').innerHTML =
        '<div class="font-mono text-[11px] text-zinc-500">That plan has no steps.</div>';
      return;
    }
    // ---- THE TASK GROUP (2026.12.4-9) --------------------------------
    // A relay loop is many plans: Plan 1 runs, the report goes back to
    // the AI, Plan 2 runs what it learned. Every round of ONE goal lands
    // under one collapsible group in the automation history. Priority:
    // the plan's own taskGroupId > the operator's pick in the Plan
    // Studio > the previous plan's group (the relay continuation).
    const inGroup = { id: '', title: '' };
    try {
      const gm = raw.match(/\{[\s\S]*\}/);
      const j = gm ? JSON.parse(gm[0]) : null;
      if (j && typeof j === 'object') {
        inGroup.id = String(j.taskGroupId || '').trim();
        inGroup.title = String(j.taskTitle || '').trim();
      }
    } catch { /* prose around the json - the defaults below still work */ }
    if (!inGroup.id && opts.taskGroupId) {
      inGroup.id = String(opts.taskGroupId).trim();
      inGroup.title = String(opts.taskTitle || '').trim();
    }
    // (2026.12.23-6, FIX 6) NO SILENT INHERIT ANY MORE. A new id-less plan
    // used to adopt the running plan's taskGroupId here ("the relay
    // loop's next round") - and different plans merged into ONE session,
    // which is exactly what the operator said must never happen. The
    // decision now lives ONLY in sessionsPlanOpened (91-sessions.js):
    // an id-less plan asks where it lands (START A NEW SESSION /
    // APPEND TO THE OPEN ONE / RUN WITHOUT SESSION), and only an
    // explicit choice (or the plan's own taskGroupId) names a session.
    if (inGroup.id && !inGroup.title) inGroup.title = 'automation task';
    // (2026.12.19-4) THE FOLDER SCOPE: the plan may declare scopeFolder;
    // the operator's pick (opts.scopeFolder) overrides it, and a relay
    // continuation inherits the previous round's fence like the task group.
    let inScope = '';
    try {
      const gm2 = raw.match(/\{[\s\S]*\}/);
      const j2 = gm2 ? JSON.parse(gm2[0]) : null;
      if (j2 && typeof j2 === 'object') inScope = String(j2.scopeFolder || '').trim();
    } catch { /* prose around the json */ }
    if (opts.scopeFolder) inScope = String(opts.scopeFolder).trim();
    if (!inScope && planState && planState.scopeFolder && planState.text !== raw) {
      inScope = planState.scopeFolder;      // the relay loop keeps its fence
    }
    planState = {
      text: raw, pages, cursor: 0, scopeFolder: inScope,
      taskGroupId: inGroup.id, taskTitle: inGroup.title,
      // THE FULL ROW, data and all. A read op's answer (findings, query
      // pages, inspected sources, validation issues) rides the report
      // verbatim - a count with the names dropped was the bug this
      // rewrite exists to kill.
      results: planArr(r.steps).map(s => ({
        op: s.op, title: s.title, ok: null, detail: s.detail,
        data: s.data || s.findings || s.issues || null,
        assets: s.assets, angles: s.angles, snapshot: s.snapshot,
        message: s.message, expect: s.expect, relay: s.relay,
        placeholder: s.placeholder, checklist: s.checklist, choices: s.choices,
        needsHuman: s.needsHuman,
        // (2026.12.21-3) the per-step timestamp, the change list (what
        // assets the step wrote, with head/clips/sequences), and the
        // ask's "show" names - the server stamps all three.
        ts: s.ts, changes: s.changes, show: s.show,
        // (2026.12.21-5) the live run's per-step fields (contract §1):
        // elapsed ms, the stamped state, the target asset/folder. They
        // ride the preview rows empty and are filled by the run.
        ms: s.ms, state: s.state, target: s.target,
      })),
      answers: [],
      // (2026.12.21-5) the round's own clock - the rail ledger's ROUND
      // header shows the live wall time from here until the session
      // layer records the round's own wallMs.
      _roundStart: Date.now(),
    };
    if (typeof planLedgerReset === 'function') planLedgerReset();
    document.getElementById('plan-title').textContent =
      `${pages.length} page(s) · ${(r.counts || {}).willDo || 0} machine step(s)`
      + ` · ${pages.filter(p => p.kind === 'ask').length} stop(s) for you`;
    if (opts.resumeFrom !== undefined) planState.cursor = opts.resumeFrom;
    planSave();
    planHistoryPush(raw, pages, planState.results, planState.cursor);
    renderPlanRunner();
    // (2026.12.15-1) THE SESSION LAYER: the plan was opened - resolve it
    // against the sessions (same taskGroupId joins, absent inherits,
    // different never silently switches), start its round, and keep the
    // session's live status honest. The runner itself is unchanged: it
    // still walks pages exactly as before.
    if (typeof sessionsPlanOpened === 'function') sessionsPlanOpened(planState, opts);
  }


  /* ------------------------------------------------------------------ *
   * (2026.12.21-3) THE STAGE-AND-STEP RECORD, drawn. The operator's
   * ask: "im able to switch and see between steps and stages... it
   * should be able to show the TITLE of that stage and the DATE and
   * the DETAILS... the utmost clearest for the user to understand
   * what's going on WHILE THE AI IS WORKING", and "when the AI tells
   * us to check things, it should SHOW IT DIRECTLY."
   *
   * The server stamps every executed step with ts + changes (the
   * assets it wrote, with head/clips/sequences) and every ask with
   * its show names. These painters draw all of it:
   *   planStampTime   an ISO stamp as "Dec 21, 14:32";
   *   planChangeCards the showcase - a card per written asset, real
   *                   thumbnail, head+status, clips/sequences, OPEN;
   *   planShowCards   the ask's own "show" names, resolved against the
   *                   live library (a folder lists everything in it);
   *   planTouchedSoFar / planCollectChanges - what the whole plan
   *                   wrote so far, for the ask stops and the final
   *                   change report.
   * ------------------------------------------------------------------ */
  function planStampTime(iso) {
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      const date = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
      const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `${date}, ${time}`;
    } catch { return ''; }
  }

  function planThumbUrl(id) {
    const p = (state.projects || {})[id];
    if (!p || !p.headCommitId) return '';
    return `${API.BASE}/api/thumb/${encodeURIComponent(id)}/${encodeURIComponent(p.headCommitId)}`;
  }

  function planChangeCardHtml(ch) {
    const url = planThumbUrl(ch.id);
    const clips = (ch.clips || []).length;
    const seqs = (ch.sequences || []).length;
    return `<button class="plan-cc rounded-xl border border-violet-400/25 bg-violet-400/[0.05] overflow-hidden flex flex-col text-left tactile-btn hover:border-violet-300/60 transition-colors" data-plan-change="${escapeHtml(ch.id || '')}" title="${escapeHtml(ch.name || '')} · ${escapeHtml(ch.track || '')} · head ${escapeHtml(ch.head || '-')} ${escapeHtml(ch.status || '')} — click to open the asset">
      <span class="aspect-square bg-[#0a0c11] flex items-center justify-center overflow-hidden shrink-0">
        ${url ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(ch.name || '')}" class="w-full h-full object-contain" onerror="this.style.display='none'"/>` : `<span class="material-symbols-outlined text-[18px] text-zinc-700">view_in_ar</span>`}
      </span>
      <span class="px-2 py-1.5 flex flex-col gap-0.5 min-w-0 flex-1">
        <span class="font-mono text-[9.5px] text-zinc-100 font-bold truncate">${escapeHtml(ch.name || ch.id || '?')}</span>
        <span class="font-mono text-[8px] text-zinc-500 truncate">${escapeHtml(ch.track || '')}${ch.folder ? ' · ' + escapeHtml(ch.folder) : ''}</span>
        <span class="font-mono text-[8px] ${ch.status === 'PASS' ? 'text-emerald-300/80' : 'text-red-300/80'} truncate">${escapeHtml(ch.head || '-')} ${escapeHtml(ch.status || '')}</span>
        ${clips || seqs ? `<span class="font-mono text-[8px] text-zinc-500 truncate">${clips ? clips + ' clip(s)' : ''}${seqs ? (clips ? ' · ' : '') + seqs + ' seq(s)' : ''}</span>` : ''}
      </span>
      <span class="px-2 pb-1.5"><span class="font-mono text-[8px] font-bold text-violet-200 bg-violet-400/15 border border-violet-400/25 rounded-full px-2 py-0.5">OPEN</span></span>
    </button>`;
  }

  function planChangeCards(list, opts = {}) {
    const items = (list || []).filter(Boolean);
    if (!items.length) return '';
    const head = opts.title === null ? '' : `
      <div class="flex items-center gap-1.5 flex-wrap">
        <span class="material-symbols-outlined text-[13px] text-violet-300">theater_comedy</span>
        <span class="font-mono text-[9.5px] font-bold text-violet-200 uppercase tracking-wide">${escapeHtml(opts.title || 'WHAT THIS BUILT')}</span>
        ${opts.note ? `<span class="font-mono text-[9px] text-zinc-500">${escapeHtml(opts.note)}</span>` : ''}
      </div>`;
    return `<div class="${opts.compact ? 'mt-1 ' : 'mb-3 '}px-3 py-2.5 rounded-2xl bg-black/30 border border-violet-400/20 flex flex-col gap-2">
      ${head}
      <div class="grid gap-2" style="grid-template-columns: repeat(auto-fill, minmax(${opts.compact ? 84 : 108}px, 1fr));">${items.slice(0, opts.compact ? 8 : 12).map(planChangeCardHtml).join('')}</div>
    </div>`;
  }

  function planWireChangeCards(scope) {
    (scope || document).querySelectorAll('[data-plan-change]').forEach(b => {
      if (b.dataset.planChangeWired) return;
      b.dataset.planChangeWired = '1';
      b.addEventListener('click', e => {
        e.stopPropagation();
        const pid = b.dataset.planChange;
        if (pid && typeof openAsset === 'function') openAsset(pid);
      });
    });
  }

  /** The ask's "show" - names or folders, resolved against the live
   *  library so the cards carry real thumbnails and heads. */
  function planShowCards(names) {
    const want = (names || []).map(x => String(x || '').trim()).filter(Boolean);
    if (!want.length) return '';
    const projects = Object.values((state && state.projects) || {});
    const picked = [];
    const seen = new Set();
    const push = p => {
      if (!p || seen.has(p.id)) return;
      seen.add(p.id);
      const head = (p.commits || []).find(c => c.id === p.headCommitId) || {};
      picked.push({ id: p.id, name: p.name, track: resolvedTrack(p),
                    folder: p.folder || '', head: head.tag || '', status: head.status || '',
                    clips: [], sequences: [] });
    };
    want.forEach(w => {
      const norm = w.replace(/^\/+|\/+$/g, '').toLowerCase();
      const hit = projects.find(p => p && (p.name || '').toLowerCase() === norm);
      if (hit) { push(hit); return; }
      projects.forEach(p => {
        const f = (p && (p.folder || '')).toLowerCase();
        if (p && (f === norm || (f && f.startsWith(norm + '/')))) push(p);
      });
    });
    if (!picked.length) {
      return `<div class="mb-3 px-3.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.08] font-mono text-[9.5px] text-zinc-500">the plan asked to show: ${escapeHtml(want.join(', '))} — nothing of that name is in the library</div>`;
    }
    return planChangeCards(picked, {
      title: 'LOOK AT THIS — the AI put it on the table',
      note: 'click a card to open the asset',
    });
  }

  /** Everything any RAN page wrote - the ask stops and the final
   *  report show the work, not just the words. */
  function planTouchedSoFar() {
    const seen = new Map();
    planArr(planState && planState.pages).forEach(pg => {
      if (!pg.ranAt) return;
      planArr(pg.touched).forEach(ch => { if (ch && ch.id && !seen.has(ch.id)) seen.set(ch.id, ch); });
    });
    return [...seen.values()];
  }

  /** (2026.12.21-5) A change card's asset id, resolved from the library by
   *  NAME - the per-step change lists the live run stamps (contract §1)
   *  and the automation history's rows (§4) carry {name, track, head,
   *  status} and may leave the id out. */
  function planResolveAssetId(name) {
    const n = String(name || '').trim().toLowerCase();
    if (!n) return '';
    const p = Object.values((state && state.projects) || {})
      .find(x => String((x && x.name) || '').toLowerCase() === n);
    return (p && p.id) || '';
  }

  /** (2026.12.21-5) THE WHOLE ROUND'S TOUCHED ASSETS - the pages' own
   *  record UNION the per-step change lists the results carry. A page's
   *  touched[] is capped at 24 and only fills when the page is absorbed
   *  through the runner; a round's rows (a reloaded session report, a
   *  single-step run, a live-merged step) still name everything they
   *  wrote in results[].changes. The final change report's totals line
   *  and its card strip read THIS, so "assets touched" can never
   *  undercount what the round actually wrote. */
  function planAssetsTouchedAll() {
    const seen = new Map();
    const keyOf = ch => {
      const id = String((ch && ch.id) || '').trim()
        || String(planResolveAssetId(ch && ch.name) || '').trim();
      const name = String((ch && ch.name) || '').trim();
      return String(id || name).toLowerCase();
    };
    const add = ch => {
      if (!ch) return;
      const k = keyOf(ch);
      if (!k || seen.has(k)) return;
      // a name-only change card still wants its id, so the card opens
      const id = String(ch.id || '').trim() || planResolveAssetId(ch.name);
      seen.set(k, (id && !ch.id) ? Object.assign({}, ch, { id }) : ch);
    };
    planTouchedSoFar().forEach(add);
    planArr(planState && planState.results).forEach(r => planArr(r.changes).forEach(add));
    return [...seen.values()];
  }

  function planCollectChanges() { return planAssetsTouchedAll(); }

  /** (2026.12.21-5) VFX/SFX BANKS COMPILED - the steps that compiled an
   *  asset whose track is vfx or sfx (a change on that track, or a
   *  compile whose target resolves to one), so the sound-and-sparkle
   *  work is named in the change report next to the animations. */
  function planTrackOfName(name) {
    const n = String(name || '').trim().toLowerCase();
    if (!n) return '';
    const p = Object.values((state && state.projects) || {})
      .find(x => String((x && x.name) || '').toLowerCase() === n);
    if (!p) return '';
    return (typeof resolvedTrack === 'function') ? resolvedTrack(p) : (p.track || '');
  }

  function planIsVfxSfxTrack(t) {
    return ['vfx', 'sfx'].includes(String(t || '').trim().toLowerCase());
  }

  function planVfxSfxRows(ps) {
    return planArr(ps && ps.results).filter(r => {
      if (!r || r.ok !== true) return false;
      if (planArr(r.changes).some(ch => planIsVfxSfxTrack(ch && ch.track))) return true;
      if (r.op === 'compile') {
        const tgt = r.target || ((planArr(r.changes))[0] || {}).name || '';
        if (planIsVfxSfxTrack(planTrackOfName(tgt))) return true;
      }
      return false;
    });
  }

  /** THE FINAL CHANGE REPORT - every stage with its date, every asset
   *  with a face, the animations/sequences/folders the plan added.
   *  Empty (nothing ran) paints nothing, so the composer stays clean
   *  for a session opened view-only. */
  function planFinalReportHtml() {
    if (!planState) return '';
    const ps = planState;
    const ranPages = planArr(ps.pages).filter(pg => pg.ranAt);
    const changes = planCollectChanges();
    const animRows = planArr(ps.results).filter(r => r.ok && r.op === 'animate');
    const seqRows = planArr(ps.results).filter(r => r.ok && r.op === 'sequence');
    const folderRows = planArr(ps.results).filter(r => r.ok && r.op === 'folder');
    const vfxsfxRows = planVfxSfxRows(ps);
    if (!ranPages.length && !changes.length && !animRows.length && !seqRows.length) return '';
    // (2026.12.21-5) the header's totals line states the whole round in
    // one sentence - stages, steps done, failures, assets, answers.
    const doneSteps = planArr(ps.results).filter(r => r.ok === true).length;
    const bad = planArr(ps.results).filter(r => r.ok === false).length;
    const nAnswers = planArr(ps.answers).length;
    const bits = [];
    bits.push(`<div class="px-3.5 py-2.5 rounded-2xl bg-emerald-400/[0.07] border border-emerald-400/25 flex flex-col gap-1">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="material-symbols-outlined text-[15px] text-emerald-300">summarize</span>
        <span class="font-mono text-[11px] font-bold text-emerald-200 uppercase tracking-wide">The round's change report</span>
        <div class="flex-1"></div>
        <button id="plan-copy-changes" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[9px] font-semibold text-zinc-100 tactile-btn" title="The whole change list as text - every asset, animation, sequence and folder, with the stages and their dates">COPY THE CHANGE LIST</button>
      </div>
      <div class="font-mono text-[10px] text-zinc-300">${ranPages.length} stage(s) ran, ${doneSteps} step(s) done, ${bad} failed, ${changes.length} asset(s) touched, ${nAnswers} answer(s)</div>
    </div>`);
    const strip = planChangeCards(changes, { title: 'EVERYTHING THIS ROUND BUILT OR CHANGED',
      note: 'the plan\u2019s own change list — click a card to open it' });
    if (strip) bits.push(strip);
    const group = (label, rows, icon) => rows.length ? `
      <div class="px-3.5 py-2.5 rounded-2xl bg-black/30 border border-white/[0.07] flex flex-col gap-1">
        <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">${label}</div>
        ${rows.map(r => `<div class="font-mono text-[10px] text-zinc-300 leading-snug break-words"><span class="text-emerald-300">✓</span> ${escapeHtml(r.detail || r.title)}${r.ts ? ` <span class="text-zinc-600">· ${planStampTime(r.ts)}</span>` : ''}</div>`).join('')}
      </div>` : '';
    bits.push(group('ANIMATIONS ADDED', animRows));
    bits.push(group('SEQUENCES SET', seqRows));
    bits.push(group('VFX/SFX BANKS COMPILED', vfxsfxRows));
    bits.push(group('FOLDERS MADE', folderRows));
    if (ranPages.length) {
      bits.push(`<div class="px-3.5 py-2.5 rounded-2xl bg-black/30 border border-white/[0.07] flex flex-col gap-1">
        <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">THE STAGES, WITH THEIR DATES</div>
        ${ranPages.map(pg => `<div class="font-mono text-[10px] text-zinc-400 leading-snug"><span class="text-emerald-300">${planStampTime(pg.ranAt)}</span> — ${escapeHtml(pg.title)} <span class="text-zinc-600">(steps ${pg.from}\u2013${pg.to - 1}${(pg.touched || []).length ? `, ${(pg.touched || []).length} asset(s)` : ''})</span></div>`).join('')}
      </div>`);
    }
    return bits.filter(Boolean).join('');
  }

  /** The same report as text, for the clipboard. */
  function planFinalReportText() {
    if (!planState) return '';
    const ps = planState;
    const changes = planCollectChanges();
    const ranPages = planArr(ps.pages).filter(pg => pg.ranAt);
    const doneSteps = planArr(ps.results).filter(r => r.ok === true).length;
    const badSteps = planArr(ps.results).filter(r => r.ok === false).length;
    const lines = ['THE CHANGE REPORT OF THIS ROUND',
      `${ranPages.length} stage(s) ran, ${doneSteps} step(s) done, ${badSteps} failed, ${changes.length} asset(s) touched, ${planArr(ps.answers).length} answer(s)`];
    changes.forEach(ch => lines.push(`  - ${ch.name} [${ch.track}] ${ch.head || '-'} ${ch.status || ''}`
      + ((ch.clips || []).length ? ` · ${(ch.clips || []).length} clip(s)` : '')
      + ((ch.sequences || []).length ? ` · ${(ch.sequences || []).length} sequence(s)` : '')));
    planArr(ps.results).filter(r => r.ok && (r.op === 'animate' || r.op === 'sequence' || r.op === 'folder'))
      .forEach(r => lines.push(`  - [${r.op}] ${r.detail || r.title}`));
    planVfxSfxRows(ps)
      .forEach(r => lines.push(`  - [${r.op}] ${r.detail || r.title} (vfx/sfx bank)`));
    ranPages
      .forEach(pg => lines.push(`  stage "${pg.title}" ran ${planStampTime(pg.ranAt)} (steps ${pg.from}-${pg.to - 1})`));
    return lines.join('\n');
  }

  window.planFinalReportHtml = planFinalReportHtml;
  window.planFinalReportText = planFinalReportText;

  /* ------------------------------------------------------------------ *
   * Rendering: the rail, then the current page.
   *
   * (2026.12.21-5) THE RAIL IS A LEDGER NOW (48b-plan-ledger.js): one
   * row per step - chip with the plan number + op, clipped detail,
   * ms at the right edge, state tones - stage pages as section
   * dividers with the date they ran, ask stops with the question and
   * the answer, a ROUND/PLAN header with the counts, and the earlier
   * session rounds as one-liners. The page buttons keep their
   * click-to-jump; a row that belongs to the current plan jumps too.
   * The legacy page-button paint survives as the fallback so the
   * runner never renders an empty rail, whatever loads.
   * ------------------------------------------------------------------ */
  function renderPlanRunner() {
    if (!planState) return;
    const { pages, cursor, results } = planState;

    const rail = document.getElementById('plan-rail');
    if (typeof planLedgerRender === 'function') {
      planLedgerRender();
    } else {
      rail.innerHTML = pages.map((p, i) => {
        const done = i < cursor;
        const active = i === cursor;
        const ran = planArr(results).slice(p.from - 1, p.to - 1).some(r => r.ok !== null);
        const isRelay = p.kind === 'ask' && (p.row || {}).relay;
        const icon = p.kind === 'ask'
          ? ((p.row || {}).op === 'prompt' ? 'auto_awesome'
            : (p.row || {}).op === 'role' ? 'badge'
            : (p.row || {}).op === 'restyle' ? 'palette'
            : isRelay ? 'forward_to_inbox' : 'front_hand') : 'bolt';
        const tone = p.kind === 'ask'
          ? (isRelay ? 'text-amber-300' : 'text-amber-300') : (ran ? 'text-emerald-300' : done ? 'text-emerald-300' : 'text-zinc-400');
        // Every page is clickable, including the ones ahead of the cursor:
        // the runner is a walker, not a prison. A page that has not run yet
        // just says so - being unable to look ahead kept operators stuck on
        // a failed page with no way to see what was coming.
        return `<button class="w-full text-left px-3 py-2.5 rounded-xl flex items-center gap-2.5 tactile-btn ${
          active ? 'bg-white/[0.12] ring-1 ring-white/25' : 'hover:bg-white/[0.06]'}" data-plan-page="${i}">
          <span class="w-[3px] self-stretch rounded-full ${
            active ? 'bg-amber-300/90' : ran ? 'bg-emerald-400/50' : done ? 'bg-emerald-400/25' : 'bg-white/[0.08]'}"></span>
          <span class="material-symbols-outlined text-[15px] ${tone} shrink-0">${ran || done ? 'check_circle' : icon}</span>
          <span class="flex flex-col min-w-0 flex-1 gap-0.5">
            <span class="font-mono text-[10.5px] font-semibold ${active ? 'text-white' : 'text-zinc-200'} truncate">${escapeHtml(p.title || 'Run')}</span>
            <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wide">${isRelay ? 'ask your AI' : p.kind === 'ask' ? 'you do' : ran ? 'ran' : i < cursor ? 'done' : 'not run yet'}${p.ranAt ? ' · ' + planStampTime(p.ranAt) : ''}</span>
          </span>
        </button>`;
      }).join('');
      rail.querySelectorAll('[data-plan-page]').forEach(b =>
        b.addEventListener('click', () => {
          const i = Number(b.dataset.planPage);
          planState.cursor = i; planSave(); renderPlanRunner();
        }));
    }
    // (2026.12.15-1) the session header rides above the pages, and the
    // session's live status follows the page kind (a stop is a stop).
    if (typeof sessionsRenderRail === 'function') sessionsRenderRail();
    if (typeof sessionsNotePage === 'function') {
      const p0 = pages[cursor];
      if (p0) sessionsNotePage(p0.kind === 'ask'
        ? ((p0.row || {}).relay || ['relay', 'prompt', 'role', 'restyle'].includes((p0.row || {}).op)
            ? 'relay' : 'ask') : 'auto');
    }

    const p = pages[cursor];
    if (!p) return renderPlanDone();
    const isRelay = p.kind === 'ask' && (p.row || {}).relay;
    const stopOp = (p.row || {}).op;
    const railIcon = p.kind === 'ask'
      ? (stopOp === 'prompt' ? 'auto_awesome'
        : stopOp === 'role' ? 'badge'
        : stopOp === 'restyle' ? 'palette'
        : isRelay ? 'forward_to_inbox' : 'front_hand')
      : 'bolt';
    document.getElementById('plan-page-icon').textContent = railIcon;
    document.getElementById('plan-page-title').textContent = p.title;
    document.getElementById('plan-page-sub').textContent =
      (stopOp === 'prompt' || stopOp === 'role' || stopOp === 'restyle')
      ? 'the studio BUILT this prompt for you - copy it, send it to your AI, paste the reply'
      : isRelay
      ? 'a turn for an AI OUTSIDE this loop - copy the prompt, send it, paste the reply'
      : p.kind === 'ask'
      ? 'the plan is stopped until you answer'
      : `steps ${p.from}–${p.to - 1} · applied for real when you run the page`;
    document.getElementById('plan-progress').textContent = `${cursor}/${pages.length} pages`;

    const body = document.getElementById('plan-page-body');
    const footer = document.getElementById('plan-footer');
    if (isRelay) renderRelayPage(p, body, footer);
    else if (p.kind === 'ask') renderAskPage(p, body, footer);
    else renderAutoPage(p, body, footer);
    // (2026.12.25-10) every render repaints the queue chip - a plan
    // parked mid-run reappears on every page this cheap way.
    planQueuePaint();
  }

  /* (2026.12.21-1) THE PARSE-PAGE RESTYLE - "the fonts and the
   * proportions and the styling of those parsings is kind of off". The
   * plan's step rows were the densest thing on screen while the
   * version-control log beside them breathed: tiny 9px chips jammed
   * inline with 10.5px text, no state edge, a rail that squeezed its
   * titles to 10px with 8.5px subs. One design language with the VCS
   * log now: a fixed-width state pill on a column of its own, the
   * sentence on flex-1 with room, roomier rows, a state TINT on the
   * row edge (emerald for ran, red for failed) like the log's HEAD
   * ring, and the rail at the log's own sizes. */
  function stepChip(r, n) {
    // (2026.12.21-5) READ rows got their own tone (cyan) so a read and a
    // write are distinguishable at a glance - the rail ledger's contract.
    const read = r.ok === true && PLAN_READ_OPS.has(r.op);
    const tone = r.ok === null ? 'bg-white/[0.06] text-zinc-300 border-white/[0.1]'
      : r.ok === false ? 'bg-red-400/10 text-red-300 border-red-400/25'
      : read ? 'bg-teal-400/10 text-teal-300 border-teal-400/25'
      : 'bg-emerald-400/10 text-emerald-300 border-emerald-400/25';
    const mark = r.ok === null ? '·' : r.ok ? '✓' : '✗';
    // (2026.12.21-3) the step's PLAN NUMBER rides the chip - steps and
    // stages are two levels now, and a step that cannot say which one
    // of the plan's steps it is cannot be talked about.
    const num = n != null ? `${n} · ` : '';
    return `<span class="font-mono text-[9.5px] leading-none px-2 py-[3px] rounded-full border shrink-0 ${tone}">${mark} ${num}${escapeHtml(r.op)}</span>`;
  }
  function stepRowTone(r) {
    if (r.ok === false) return 'border-red-400/30 bg-red-400/[0.05]';
    if (r.ok === true) return 'border-emerald-400/20 bg-emerald-400/[0.035]';
    return 'border-white/[0.06] bg-black/25';
  }

  /* One page's outcome as text, for the clipboard and for the AI that has
   * to fix whatever went wrong. An error you cannot copy is an error your
   * AI never sees.
   *
   * strata.report.v2: every step carries its STATE (done / failed / read /
   * not-run) and, for the read ops, its FULL DATA - the findings, the query
   * page, the inspected source, the validation issues. No truncated
   * library dump rides along any more: the AI that needs names asks with
   * a query op, it does not get a stale 60-name footer. */
  function planPageReport(p) {
    const rows = planArr(planState.results).slice(p.from - 1, p.to - 1);
    return JSON.stringify({
      format: 'strata.report.v2',
      page: p.title, steps: p.from + '-' + (p.to - 1),
      results: rows.map(r => ({
        op: r.op,
        state: r.ok === null ? 'not run'
          : r.ok ? (PLAN_READ_OPS.has(r.op) ? 'read' : 'done') : 'failed',
        detail: r.detail,
        ...(r.data ? { data: r.data } : {}),
      })),
      nextPage: (planState.pages[planState.cursor + 1] || {}).title || null,
    }, null, 2);
  }

  async function copyPageReport(p) {
    try {
      // (2026.12.16-1) page reports carry read-op data in full, so they
      // can outgrow one paste; the split door handles both sizes.
      // (2026.12.23-9) COMPACTIBLE: over the compact cap the page report
      // ships as a digest - the operator's "not 1000 lines" rule.
      const res = await copyBigTextForAi('page-report', planPageReport(p), {
        what: 'the page report',
        note: 'Paste the parts to your AI in order - part 1 is on the clipboard.',
        compactible: true,
      });
      if (!res.split) {
        toast('PAGE REPORT COPIED', 'Paste it to your AI; it sees exactly what ran and what failed.', 'ok');
      }
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  /* A failed apply is shown INSIDE the runner with a copy button, not
   * only as a toast that vanishes and cannot be quoted.
   * (2026.12.21-5, contract §6) PRE-FLIGHT REFUSALS render their issues
   * inline - which step would have failed, the exact fix - so the
   * operator (and the AI they paste it to) sees the repair, not just a
   * wall of "no". */
  function showPlanError(p, message, issues) {
    planState._lastError = { page: planState.cursor, message: String(message || '') };
    const il = (Array.isArray(issues) && issues.length) ? `
      <div class="flex flex-col gap-1">
        ${issues.map(x => `
        <div class="px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/[0.08] font-mono text-[10px] leading-snug">
          <span class="${x.blocking ? 'text-red-300' : 'text-amber-300'} font-bold">step ${escapeHtml(String((x && x.step) ?? '?'))} (${escapeHtml(String((x && x.op) || '?'))})${x.blocking ? ' — BLOCKING' : ' — warning'}</span>
          <div class="text-zinc-300 leading-relaxed">${escapeHtml(String((x && x.msg) || ''))}</div>
          ${(x && x.fix) ? `<div class="text-emerald-300/90">fix: ${escapeHtml(String(x.fix))}</div>` : ''}
        </div>`).join('')}
      </div>` : '';
    const body = document.getElementById('plan-page-body');
    body.insertAdjacentHTML('beforeend', `
      <div class="mt-3 p-3 rounded-xl bg-red-400/[0.08] border border-red-400/30 flex flex-col gap-2">
        <div class="font-mono text-[10px] font-bold text-red-300 uppercase tracking-wide">The page could not run</div>
        <div class="font-mono text-[10.5px] text-red-200 leading-relaxed break-words">${escapeHtml(String(message || ''))}</div>
        ${il}
        <div class="flex gap-1.5 flex-wrap">
          <button id="plan-copy-err" class="px-3 py-1.5 rounded-full bg-red-400/20 hover:bg-red-400/30 border border-red-400/35 font-mono text-[10px] font-bold text-red-100 tactile-btn">COPY THE ERROR FOR YOUR AI</button>
          <button id="plan-retry-err" class="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[10px] font-semibold text-zinc-100 tactile-btn">RETRY THE PAGE</button>
        </div>
      </div>`);
    body.querySelector('#plan-copy-err').addEventListener('click', async () => {
      try {
        // (2026.12.23-9) the error copy rides the big-copy door too - a
        // failed page's report plus the error can outgrow a paste, and
        // compactible keeps the whole thing digest-sized.
        const res = await copyBigTextForAi('page-error',
          planPageReport(p) + '\n\nERROR: ' + planState._lastError.message, {
            what: 'the page report with the error',
            note: 'Paste it to your AI so it can fix the plan.',
            compactible: true,
          });
        if (!res.split) toast('ERROR COPIED', 'Paste it to your AI so it can fix the plan.', 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    body.querySelector('#plan-retry-err').addEventListener('click', () => runPlanPage(p));
  }

  /* One read op's data, as a table the eye can scan - the names are the
   * whole point of the read, so they are shown, not just carried. */
  function planDataRow(i, r) {
    if (!r.data) return '';
    // THE CONTEXT PACKAGE: a summary of what the package carries, not a
    // table - the assets it matched, the policy in force, the scope. The
    // whole JSON rides the copied report either way.
    if (r.op === 'context') {
      const d = r.data || {};
      const lib = d.library || {};
      const pol = (d.rules && d.rules.geometryPolicy) || {};
      const scope = (d.task && d.task.scope) || {};
      const assets = (lib.matchingAssets || []).slice(0, 8);
      return `
      <div class="mt-1 px-3 py-2 rounded-xl bg-black/25 border border-white/[0.05] flex flex-col gap-1">
        <div class="font-mono text-[9.5px] text-emerald-300 leading-snug">CONTEXT PACKAGE ${escapeHtml(d.format || 'strata.context.v1')} · build ${escapeHtml((d.studio && d.studio.build) || '?')} · stage ${escapeHtml(d.stage || 'task')} · ${escapeHtml(scope.label || 'the whole studio')}</div>
        <div class="font-mono text-[9px] text-zinc-400 leading-snug">${escapeHtml(String(pol.statement || 'geometry policy')).slice(0, 120)}</div>
        <div class="font-mono text-[9px] text-zinc-500 leading-snug">matching assets: ${escapeHtml(String(lib.matchingTotal ?? 0))}${lib.truncated ? ' (first page shown — page the rest with a query op)' : ''} · ${escapeHtml(String((lib.textures || []).length))} texture(s) · ${escapeHtml(String((lib.folders || []).length))} folder(s)</div>
        ${assets.map(a => `<div class="font-mono text-[9px] text-zinc-300 leading-snug">${escapeHtml(a.name)} <span class="text-zinc-600">· ${escapeHtml(a.track)} · ${escapeHtml(a.folder || '(unfiled)')}</span></div>`).join('')}
        ${lib.matchingTotal > assets.length ? `<div class="font-mono text-[9px] text-emerald-300/80">… ${lib.matchingTotal - assets.length} more — all of them ride the copied report</div>` : ''}
        <button class="plan-copy-data self-start px-2 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" data-plan-di="${i}">COPY THIS DATA</button>
      </div>`;
    }
    let rows = [];
    if (Array.isArray(r.data)) rows = r.data;
    else if (Array.isArray(r.data.assets)) rows = r.data.assets;
    else if (Array.isArray(r.data.textures)) rows = r.data.textures;
    else if (Array.isArray(r.data.findings)) rows = r.data.findings;
    else if (Array.isArray(r.data.issues)) rows = r.data.issues;
    else if (r.data.tree) {
      rows = Object.entries(r.data.tree).flatMap(([f, list]) =>
        (Array.isArray(list) ? list : []).map(a => ({ folder: f, name: a.name, track: a.track })));
    } else if (Array.isArray(r.data.folders)) {
      rows = r.data.folders.map(f => ({ folder: f.path, count: f.count }));
    }
    if (!rows.length && !Array.isArray(r.data)) return `
      <div class="mt-1 px-3 py-2 rounded-xl bg-black/25 border border-white/[0.05] font-mono text-[9px] text-zinc-400 leading-snug">full data rides the copied report JSON (COPY REPORT below)</div>`;
    const shown = rows.slice(0, 8);
    const cells = x => ['name', 'asset', 'folder', 'track', 'head', 'status', 'found', 'count']
      .filter(k => x[k] !== undefined && x[k] !== '' && x[k] !== null)
      .map(k => `<span class="${k === 'name' || k === 'asset' ? 'text-zinc-200 font-semibold' : 'text-zinc-500'}">${escapeHtml(String(x[k]))}</span>`).join(' <span class="text-zinc-700">·</span> ');
    return `
      <div class="mt-1 px-3 py-2 rounded-xl bg-black/25 border border-white/[0.05] flex flex-col gap-1">
        ${shown.map(x => `<div class="font-mono text-[9.5px] leading-snug">${cells(x) || escapeHtml(JSON.stringify(x).slice(0, 90))}</div>`).join('')}
        ${rows.length > shown.length ? `<div class="font-mono text-[9px] text-emerald-300/80">… ${rows.length - shown.length} more — all ${rows.length} ride the copied report</div>` : ''}
        <button class="plan-copy-data self-start px-2 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" data-plan-di="${i}">COPY THIS DATA</button>
      </div>`;
  }

  /* The snapshot op's contact sheet: each asset's head render, its name,
   * head tag, bounds and clips - one image the operator can paste back to
   * the AI beside the JSON report. */
  async function planSnapshotSheet(r) {
    const metrics = Array.isArray(r.data) ? r.data : [];
    const ids = (metrics || []).map(m => m.asset).filter(Boolean);
    if (!ids.length) return '';
    const cards = await Promise.all(metrics.slice(0, 4).map(async m => {
      const p = Object.values((state && state.projects) || {})
        .find(x => x.name === m.asset);
      const head = (p && (p.commits || []).find(c => c.id === p.headCommitId)) || null;
      const thumb = head ? `${API.BASE}/api/thumb/${encodeURIComponent(p.id)}/${encodeURIComponent(head.id)}` : '';
      return `<div class="rounded-xl border border-white/10 bg-black/40 overflow-hidden flex flex-col">
        <div class="aspect-square bg-[#0a0c11] flex items-center justify-center">
          ${thumb ? `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(m.asset)}" class="w-full h-full object-contain" onerror="this.style.display='none'"/>` : ''}
        </div>
        <div class="px-2 py-1.5 font-mono text-[9px] leading-snug flex flex-col gap-0.5">
          <span class="text-zinc-100 font-bold truncate">${escapeHtml(m.asset || '?')}</span>
          <span class="text-zinc-500">${escapeHtml(m.head || 'no revision')} · ${escapeHtml(m.status || '?')}</span>
          ${m.bounds ? `<span class="text-zinc-500 truncate">bounds ${escapeHtml(String(m.bounds))}</span>` : ''}
          ${(m.clips || []).length ? `<span class="text-emerald-300/80 truncate">clips: ${escapeHtml(m.clips.join(', '))}</span>` : '<span class="text-zinc-600">no clips</span>'}
        </div>
      </div>`;
    }));
    return `
      <div class="mt-2 px-3 py-2.5 rounded-xl bg-black/30 border border-emerald-400/20 flex flex-col gap-2">
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[13px] text-emerald-300">photo_camera</span>
          <span class="font-mono text-[9.5px] font-bold text-emerald-200 uppercase tracking-wide">Turnaround sheet for your AI</span>
        </div>
        <div class="grid gap-2" style="grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));">${cards.join('')}</div>
        <div class="flex gap-1.5 flex-wrap">
          <button id="plan-snap-copy" class="px-3 py-1.5 rounded-full bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[9.5px] font-bold text-emerald-200 tactile-btn">COPY THE SHEET AS AN IMAGE</button>
          <span class="font-mono text-[9px] text-zinc-500 self-center">paste it to your AI beside the JSON report (the geometry metrics ride the report)</span>
        </div>
      </div>`;
  }

  async function copyPlanSnapshotSheet(body) {
    try {
      const host = body.querySelector('.grid');
      if (!host) throw new Error('no sheet');
      const imgs = [...host.querySelectorAll('img')];
      const W = 300, H = 300, GAP = 10;
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(imgs.length, 2) * W + GAP * 3;
      canvas.height = Math.ceil(imgs.length / 2) * (H + 34) + GAP * 2;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0a0c11';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await Promise.all(imgs.map((img, i) => new Promise(res => {
        const x = GAP + (i % 2) * (W + GAP);
        const y = GAP + Math.floor(i / 2) * (H + 34);
        const draw = () => {
          try { ctx.drawImage(img, x, y, W, H); } catch {}
          const label = (img.alt || '').slice(0, 40);
          ctx.fillStyle = '#a1a1aa';
          ctx.font = '13px monospace';
          ctx.fillText(label, x + 2, y + H + 18);
          res();
        };
        if (img.complete && img.naturalWidth) draw();
        else { img.onload = draw; img.onerror = draw; }
      })));
      const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('the sheet could not be rendered');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast('SHEET COPIED', 'The turnaround image is on the clipboard - paste it to your AI beside the JSON report.', 'ok');
    } catch (err) {
      toast('COPY FAILED', (err && err.message) || 'clipboard image copy is not available here - right-click a card and copy it instead.', 'warn');
    }
  }

  function renderAutoPage(p, body, footer) {
    const rows = planArr(planState.results).slice(p.from - 1, p.to - 1);
    const ran = rows.some(r => r.ok !== null);
    const bad = rows.filter(r => r.ok === false).length;
    const one = p.to - p.from === 1;
    // (2026.12.21-3) THE STAGE HEADER: title, DETAILS, and the DATE it
    // ran - "it should be able to show the title of that thing stage
    // and the date and the details... the upmost clearest for the user
    // to understand what's going on" while the AI works. A page of
    // anonymous rows was not trackable; a named, dated stage is.
    const stageHead = `
      <div class="px-3.5 py-2.5 mb-3 rounded-2xl bg-white/[0.03] border border-white/[0.09] flex flex-col gap-1">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="material-symbols-outlined text-[15px] text-amber-300/90">flag</span>
          <span class="font-mono text-[11.5px] font-bold text-white uppercase tracking-wide">STAGE — ${escapeHtml(p.title)}</span>
          <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-zinc-400">steps ${p.from}–${p.to - 1}</span>
          <div class="flex-1"></div>
          ${(p.touched || []).length ? `<span class="font-mono text-[9.5px] text-violet-300" title="Every asset this stage wrote - from the plan's own change list">${(p.touched || []).length} asset(s) touched</span>` : ''}
          <span class="font-mono text-[9.5px] ${p.ranAt ? 'text-emerald-300' : 'text-zinc-500'}">${p.ranAt ? 'RAN · ' + planStampTime(p.ranAt) : 'not run yet'}</span>
        </div>
        ${p.stageNote ? `<div class="font-mono text-[10.5px] text-zinc-400 leading-relaxed">${escapeHtml(p.stageNote)}</div>` : ''}
      </div>`;
    const stageShow = planChangeCards(p.touched, { title: 'THIS STAGE BUILT', note: 'click a card to open the asset' });
    body.innerHTML =
      stageHead
      + stageShow
      + `<div class="flex flex-col gap-1.5">`
      + rows.map((r, i) => {
        if (r.op === 'note') {
          return `<div class="px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07] font-mono text-[10.5px] text-zinc-300 leading-relaxed">${escapeHtml(r.detail)}</div>`;
        }
        const dataRows = (r.ok !== null && r.ok && PLAN_READ_OPS.has(r.op)) ? planDataRow(i, r) : '';
        // (2026.12.21-3) the step's own change cards, then its hidden
        // full report: click the row to read the whole detail + data.
        const n = p.from + i;
        const stepChanges = (r.changes && r.changes.length)
          ? planChangeCards(r.changes, { title: null, compact: true }) : '';
        return `<div class="px-3.5 rounded-xl border flex flex-col gap-1.5 ${stepRowTone(r)}">
          <div class="flex items-center gap-2.5 min-w-0 cursor-pointer py-2.5" data-plan-step-head="${i}" title="Click to open this step's full report and data">
            ${stepChip(r, n)}
            <span class="font-mono text-[10.5px] ${r.ok === false ? 'text-red-300' : r.ok === true ? 'text-zinc-100' : 'text-zinc-300'} min-w-0 flex-1 leading-relaxed break-words">${escapeHtml(r.detail || r.title)}</span>
            ${r.ts ? `<span class="font-mono text-[8.5px] text-zinc-500 shrink-0" title="when this step ran">${planStampTime(r.ts)}</span>` : ''}
            <span class="material-symbols-outlined text-[13px] text-zinc-600 shrink-0">expand_more</span>
          </div>
          ${stepChanges}
          <div class="hidden flex-col gap-1.5 pb-2.5 border-t border-white/[0.05] pt-2" data-plan-step-body="${i}">
            <div class="font-mono text-[10px] text-zinc-300 leading-relaxed break-words whitespace-pre-wrap">${escapeHtml(r.detail || '')}</div>
            ${r.data ? `<pre class="max-h-48 overflow-y-auto px-2.5 py-2 rounded-lg bg-black/40 border border-white/[0.06] font-mono text-[9px] text-zinc-400 whitespace-pre-wrap">${escapeHtml(JSON.stringify(r.data, null, 2).slice(0, 4000))}</pre>` : ''}
            <button class="plan-copy-data self-start px-2 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" data-plan-di="${i}">COPY THIS STEP'S ANSWER</button>
          </div>
          <div id="plan-data-${i}">${dataRows}</div>
        </div>`;
      }).join('') + `</div>`;
    // the step rows expand - "switch and see between steps and stages":
    // the rail switches the stages, the rows open the steps inside them.
    body.querySelectorAll('[data-plan-step-head]').forEach(h =>
      h.addEventListener('click', () => {
        const b = body.querySelector(`[data-plan-step-body="${h.dataset.planStepHead}"]`);
        if (!b) return;
        const open = b.classList.contains('hidden');
        body.querySelectorAll('[data-plan-body-open]').forEach(x => {
          x.classList.add('hidden'); x.classList.remove('flex');
          x.removeAttribute('data-plan-body-open');
        });
        if (open) {
          b.classList.remove('hidden'); b.classList.add('flex');
          b.setAttribute('data-plan-body-open', '1');
        }
      }));
    // snapshot steps paint their sheet after the html lands
    const snapRow = rows.findIndex(r => r.op === 'snapshot' && r.ok);
    if (snapRow >= 0) {
      planSnapshotSheet(rows[snapRow]).then(html => {
        const host = document.getElementById(`plan-data-${snapRow}`);
        if (host) {
          host.insertAdjacentHTML('beforeend', html);
          const btn = host.querySelector('#plan-snap-copy');
          if (btn) btn.addEventListener('click', () => copyPlanSnapshotSheet(host));
        }
      });
    }
    body.querySelectorAll('.plan-copy-data').forEach(b =>
      b.addEventListener('click', async () => {
        const i = Number(b.dataset.planDi);
        const r = planState.results[p.from - 1 + i];
        try {
          // (2026.12.23-9) read data rides the big-copy door, compactible
          // - a 500-row query page ships as a digest with the re-fetch
          // instruction instead of a 1000-line paste.
          const res = await copyBigTextForAi('step-data',
            JSON.stringify({ op: r.op, detail: r.detail, data: r.data,
              ...(r.changes ? { changed: r.changes.map(c => c.name) } : {}) }, null, 2), {
              what: `the ${r.op} read data`,
              note: 'Paste it to your AI - over the cap it ships as a digest.',
              compactible: true,
            });
          if (!res.split) toast('DATA COPIED', 'The full answer of that step, for your AI.', 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      }));
    planWireChangeCards(body);
    footer.innerHTML = `
      <button id="plan-prev-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor === 0 ? 'opacity-40' : ''}" ${planState.cursor === 0 ? 'disabled' : ''}>
        <span class="material-symbols-outlined text-[13px] align-middle">chevron_left</span> BACK
      </button>
      ${one ? '' : `<button id="plan-run-one" class="px-4 py-2 rounded-full bg-white/[0.1] hover:bg-white/[0.2] border border-white/[0.15] text-white font-mono text-xs font-bold tactile-btn ${ran ? 'opacity-50' : ''}" title="Run only the first step of this page, then stop for you">
        ${ran ? 'STEP DONE' : 'RUN 1 STEP'}
      </button>`}
      <button id="plan-run-page" class="px-5 py-2 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-xs font-bold shadow-glow-white tactile-btn ${ran ? 'opacity-50' : ''}">
        ${ran ? 'RAN' : `RUN ${p.to - p.from} STEP${p.to - p.from === 1 ? '' : 'S'}`}
      </button>
      <button id="plan-run-all" class="px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-xs font-semibold text-zinc-200 tactile-btn">RUN TO THE NEXT STOP</button>
      <button id="plan-next-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor >= planState.pages.length - 1 ? 'opacity-40' : ''}" ${planState.cursor >= planState.pages.length - 1 ? 'disabled' : ''}">
        NEXT <span class="material-symbols-outlined text-[13px] align-middle">chevron_right</span>
      </button>
      ${bad ? '<span class="font-mono text-[10px] text-red-300">' + bad + ' step(s) could not run — copy the report below for your AI</span>' : ''}
      <div class="flex-1"></div>
      <button id="plan-copy-report" class="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-300 tactile-btn" title="Copy this page's outcome as JSON, for the AI">COPY REPORT</button>
      <button id="plan-skip-page" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn">SKIP PAGE</button>`;
    const prev = footer.querySelector('#plan-prev-page');
    if (prev && planState.cursor > 0) prev.addEventListener('click', () => {
      planState.cursor -= 1; planSave(); renderPlanRunner();
    });
    const oneBtn = footer.querySelector('#plan-run-one');
    if (oneBtn && !ran) oneBtn.addEventListener('click', () =>
      runPlanRange(p.from, p.from + 1, p));
    const runBtn = footer.querySelector('#plan-run-page');
    if (!ran) runBtn.addEventListener('click', () => runPlanPage(p));
    footer.querySelector('#plan-run-all').addEventListener('click', () => runPlanPagesUntilAsk(p));
    const next = footer.querySelector('#plan-next-page');
    if (next && planState.cursor < planState.pages.length - 1) next.addEventListener('click', () => {
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
    footer.querySelector('#plan-copy-report').addEventListener('click', () => copyPageReport(p));
    footer.querySelector('#plan-skip-page').addEventListener('click', () => {
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
  }

  /* The RELAY page: the plan handed us a prompt for an AI OUTSIDE this
   * loop. The operator's whole job on this page is copy -> send -> paste -
   * the runner surfaces every piece of that, and the pasted reply rides
   * the report back to the planning AI so the NEXT plan can use it. */
  function renderRelayPage(p, body, footer) {
    const a = p.row || {};
    const prompt = a.message || a.detail || '';
    const prev = planArr(planState.answers).find(x => x.page === planState.cursor);
    // (2026.12.21-3) the same SHOW IT DIRECTLY door on the relay turn:
    // what the plan built so far sits above the prompt the operator is
    // about to carry to their AI.
    const relayBuilt = planChangeCards(planTouchedSoFar(),
      { title: 'BUILT SO FAR', note: 'every asset this plan has written' });
    body.innerHTML = `
      ${relayBuilt}
      <div class="max-w-3xl flex flex-col gap-3">
        <div class="px-3.5 py-2.5 rounded-xl bg-amber-400/[0.07] border border-amber-400/25 flex flex-col gap-2">
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[14px] text-amber-300">content_copy</span>
            <span class="font-mono text-[10px] font-bold text-amber-200 uppercase tracking-wide">1 · Copy this prompt</span>
            <span class="font-mono text-[9px] text-zinc-500">${prompt.length.toLocaleString()} chars</span>
            <div class="flex-1"></div>
            <button id="plan-relay-copy" class="px-3 py-1.5 rounded-full bg-amber-400/90 hover:bg-amber-300 text-zinc-950 font-mono text-[10px] font-bold tactile-btn">COPY THE PROMPT</button>
          </div>
          <pre class="px-3 py-2.5 rounded-xl recessed-well font-mono text-[10px] leading-relaxed text-zinc-200 max-h-64 overflow-y-auto whitespace-pre-wrap break-words">${escapeHtml(prompt)}</pre>
        </div>
        <div class="px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.1] flex flex-col gap-2">
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[14px] text-zinc-300">forward_to_inbox</span>
            <span class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">2 · Send it, then paste your AI's reply</span>
          </div>
          <textarea id="plan-relay-answer" rows="7" spellcheck="false" data-db-lang="json"
            class="w-full rounded-xl recessed-well px-3 py-2.5 font-mono text-[10.5px] text-white placeholder-zinc-600 resize-y"
            placeholder="${escapeHtml(a.placeholder || 'paste your AI\u2019s whole reply here - it rides the report back to the planning AI')}">${escapeHtml((prev && prev.answer) || '')}</textarea>
          <div class="font-mono text-[9px] text-zinc-500 leading-snug">The pasted reply is handed back to the AI that wrote this plan, with the status of every step. Its next plan can compile what your AI made.</div>
        </div>
      </div>`;
    planWireChangeCards(body);
    body.querySelector('#plan-relay-copy').addEventListener('click', async () => {
      try {
        const res = await copyBigTextForAi('relay-prompt', prompt, {
          what: 'the relay prompt',
          note: 'Paste the parts to your AI in order - part 1 is on the clipboard.',
        });
        if (!res.split) {
          toast('PROMPT COPIED', 'Send it to your AI, paste the reply below.', 'ok');
        }
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    footer.innerHTML = `
      <button id="plan-prev-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor === 0 ? 'opacity-40' : ''}" ${planState.cursor === 0 ? 'disabled' : ''}>
        <span class="material-symbols-outlined text-[13px] align-middle">chevron_left</span> BACK
      </button>
      <button id="plan-relay-continue" class="px-5 py-2 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-mono text-xs font-bold tactile-btn">REPLY PASTED — CONTINUE</button>
      <div class="flex-1"></div>
      <button id="plan-answer-skip" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn">SKIP THIS TURN</button>`;
    const askPrev = footer.querySelector('#plan-prev-page');
    if (askPrev && planState.cursor > 0) askPrev.addEventListener('click', () => {
      planState.cursor -= 1; planSave(); renderPlanRunner();
    });
    footer.querySelector('#plan-relay-continue').addEventListener('click', () => {
      const answer = (body.querySelector('#plan-relay-answer').value || '').trim();
      if (!answer) { toast('PASTE THE REPLY', 'Or SKIP if this turn is not needed.', 'warn'); return; }
      planState.answers = planArr(planState.answers).filter(x => x.page !== planState.cursor);
      planState.answers.push({ page: planState.cursor, title: a.title || 'relay', answer, relay: true });
      planState.cursor += 1; planSave(); renderPlanRunner();
      toast('RELAY DONE', 'The reply rides the report - COPY STATUS when you want it in your AI.', 'ok');
    });
    footer.querySelector('#plan-answer-skip').addEventListener('click', () => {
      planState.answers = planArr(planState.answers).filter(x => x.page !== planState.cursor);
      planState.answers.push({ page: planState.cursor, title: a.title || 'relay', answer: '(skipped)', relay: true });
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
  }

  function renderAskPage(p, body, footer) {
    const a = p.row;
    const expect = a.expect || 'confirm';
    const prev = planArr(planState.answers).find(x => x.page === planState.cursor);
    const checklist = planArr(a.checklist).map((c, i) => `
      <label class="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/[0.09] cursor-pointer hover:bg-black/45 tactile-btn">
        <input type="checkbox" class="plan-check mt-0.5 rounded focus:ring-0 w-3.5 h-3.5 accent-emerald-400" data-ci="${i}"/>
        <span class="font-mono text-[11px] text-zinc-200 leading-snug">${escapeHtml(c)}</span>
      </label>`).join('');
    const choices = planArr(a.choices).map((c, i) => `
      <button class="plan-choice px-4 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[11px] font-semibold text-zinc-100 tactile-btn text-left" data-ch="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('');
    const meta = (a.title && a.title !== a.message) ? `<div class="font-mono text-[10px] uppercase tracking-widest text-amber-300 mb-2">${escapeHtml(a.title)}</div>` : '';
    // (2026.12.21-3) "when the AI tells us to check things, it should
    // SHOW IT DIRECTLY": the ask's own "show" names, then everything
    // the plan has built so far - on the table, with faces, before the
    // operator answers a thing.
    const showCards = planShowCards(a.show);
    const builtSoFar = planChangeCards(planTouchedSoFar(),
      { title: 'BUILT SO FAR — look, then answer', note: 'every asset this plan has written' });
    planWireChangeCards(body);
    body.innerHTML = `
      ${builtSoFar}
      ${showCards}
      <div class="max-w-2xl">
        ${meta}
        <div class="font-mono text-[13px] text-zinc-100 leading-relaxed">${escapeHtml(a.message)}</div>
        ${expect === 'checklist' ? `<div class="mt-4 flex flex-col gap-1.5">${checklist}</div>` : ''}
        ${expect === 'choice' ? `<div class="mt-4 flex flex-col gap-1.5">${choices}</div>` : ''}
        ${expect === 'text' ? `<textarea id="plan-answer-text" rows="4" class="mt-4 w-full rounded-xl recessed-well px-3 py-2.5 font-mono text-[11px] text-white placeholder-zinc-500 resize-y" placeholder="${escapeHtml(a.placeholder || 'type your answer for the AI')}">${escapeHtml((prev && prev.answer) || '')}</textarea>` : ''}
        ${expect === 'confirm' ? '<div class="mt-4 font-mono text-[9.5px] text-zinc-500">read it, look at the stage if the plan opened something, then continue.</div>' : ''}
      </div>`;
    footer.innerHTML = `
      <button id="plan-prev-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor === 0 ? 'opacity-40' : ''}" ${planState.cursor === 0 ? 'disabled' : ''}>
        <span class="material-symbols-outlined text-[13px] align-middle">chevron_left</span> BACK
      </button>
      <button id="plan-answer-continue" class="px-5 py-2 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-mono text-xs font-bold tactile-btn">ANSWERED — CONTINUE</button>
      <button id="plan-next-page" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn ${planState.cursor >= planState.pages.length - 1 ? 'opacity-40' : ''}" ${planState.cursor >= planState.pages.length - 1 ? 'disabled' : ''}">
        NEXT <span class="material-symbols-outlined text-[13px] align-middle">chevron_right</span>
      </button>
      <div class="flex-1"></div>
      <button id="plan-answer-skip" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn">SKIP THIS QUESTION</button>`;
    const askPrev = footer.querySelector('#plan-prev-page');
    if (askPrev && planState.cursor > 0) askPrev.addEventListener('click', () => {
      planState.cursor -= 1; planSave(); renderPlanRunner();
    });
    const askNext = footer.querySelector('#plan-next-page');
    if (askNext && planState.cursor < planState.pages.length - 1) askNext.addEventListener('click', () => {
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
    planWireChangeCards(body);
    footer.querySelector('#plan-answer-continue').addEventListener('click', () => {
      let answer = true;
      if (expect === 'checklist') {
        const boxes = [...body.querySelectorAll('.plan-check')];
        answer = boxes.filter(b => b.checked).length + '/' + boxes.length + ' ticked';
      } else if (expect === 'choice') {
        const picked = planState._pickedChoice;
        if (!picked) { toast('PICK ONE', 'Choose an option to continue.', 'warn'); return; }
        answer = picked;
      } else if (expect === 'text') {
        answer = (body.querySelector('#plan-answer-text').value || '').trim() || '(no answer)';
      }
      planState.answers = planArr(planState.answers).filter(x => x.page !== planState.cursor);
      planState.answers.push({ page: planState.cursor, title: a.title || a.message || 'question', answer });
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
    footer.querySelector('#plan-answer-skip').addEventListener('click', () => {
      planState.answers = planArr(planState.answers).filter(x => x.page !== planState.cursor);
      planState.answers.push({ page: planState.cursor, title: a.title || 'question', answer: '(skipped)' });
      planState.cursor += 1; planSave(); renderPlanRunner();
    });
    body.querySelectorAll('.plan-choice').forEach(b =>
      b.addEventListener('click', () => {
        body.querySelectorAll('.plan-choice').forEach(x => x.classList.remove('ring-2', 'ring-amber-300/70', 'bg-white/[0.16]'));
        b.classList.add('ring-2', 'ring-amber-300/70', 'bg-white/[0.16]');
        planState._pickedChoice = b.dataset.ch;
      }));
  }

  function renderPlanDone() {
    // (2026.12.15-1) THE SESSION LAYER OWNS THIS SCREEN when the plan
    // belongs to a session: the round is recorded with its full report,
    // the session moves to waiting_for_ai, and the dead end becomes the
    // CONTINUATION COMPOSER (timeline + paste-the-next-plan + the
    // session-aware copy). A session-less plan keeps the classic screen.
    if (typeof sessionsRoundDone === 'function' && sessionsRoundDone()) return;
    document.getElementById('plan-page-icon').textContent = 'task_alt';
    document.getElementById('plan-page-title').textContent = 'Plan walked';
    document.getElementById('plan-page-sub').textContent = 'every page ran or was answered';
    document.getElementById('plan-progress').textContent = `${planState.pages.length}/${planState.pages.length}`;
    const okSteps = planArr(planState.results).filter(r => r.ok === true).length;
    const badSteps = planArr(planState.results).filter(r => r.ok === false).length;
    document.getElementById('plan-page-body').innerHTML = `
      ${planFinalReportHtml()}
      <div class="max-w-2xl flex flex-col gap-3">
        <div class="font-mono text-[13px] text-zinc-100">${okSteps} step(s) ran${badSteps ? `, ${badSteps} could not` : ''}, ${planArr(planState.answers).length} answer(s) given.</div>
        <div class="font-mono text-[10.5px] text-zinc-400 leading-relaxed">Copy the status back to the AI and it can write the next plan knowing exactly what happened - which steps ran, which failed and why, and every answer you gave at the stops.</div>
        <div class="font-mono text-[10.5px] text-zinc-400 leading-relaxed">Closing the runner keeps the plan; reopen it from the command palette to run it again.</div>
        ${(typeof sessionsAdoptPlanlessRun === 'function') ? `
        <div class="px-4 py-3 rounded-2xl bg-sky-400/[0.06] border border-sky-400/25 flex items-center gap-3">
          <span class="material-symbols-outlined text-[20px] text-sky-300 shrink-0">all_inclusive</span>
          <div class="flex-1 min-w-0">
            <div class="font-mono text-[11px] font-bold text-sky-200">THIS PLAN RAN WITHOUT A SESSION</div>
            <div class="font-mono text-[9.5px] text-zinc-400 leading-snug">Record it as round 1 of its own NEW session to continue it by rounds - the handoff prompt and ASK THE AI come with it.</div>
          </div>
          <button id="plan-record-session" class="px-3 py-1.5 rounded-full bg-sky-400/20 hover:bg-sky-400/30 border border-sky-400/35 font-mono text-[10px] font-bold text-sky-100 tactile-btn shrink-0">RECORD AS A SESSION</button>
        </div>` : ''}
      </div>`;
    planWireChangeCards(document.getElementById('plan-page-body'));
    const chCopy = document.getElementById('plan-copy-changes');
    if (chCopy) chCopy.addEventListener('click', async () => {
      try {
        await copyTextRobust(planFinalReportText());
        toast('CHANGE LIST COPIED',
          'Every asset, animation, sequence and folder this round touched, with the stages and their dates.', 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    const recSess = document.getElementById('plan-record-session');
    if (recSess) recSess.addEventListener('click', () => sessionsAdoptPlanlessRun(planState));
    // (2026.12.23-8) Same honest tooltip on the done-screen copy; the
    // click opens the cps- choice modal, exactly like the rail button.
    document.getElementById('plan-footer').innerHTML = `
      <button id="plan-copy-status-2" class="px-5 py-2 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-400/35 font-mono text-xs font-bold text-emerald-200 tactile-btn" title="Hands your AI the FULL round report: every step's result, everything the read steps retrieved, the stages, your answers, and where the plan stopped.">COPY STATUS FOR THE AI</button>
      <div class="flex-1"></div>
      <button id="plan-discard" class="px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-red-300 underline tactile-btn">DISCARD THE PLAN</button>`;
    document.getElementById('plan-footer').querySelector('#plan-copy-status-2')
      .addEventListener('click', copyPlanStatus);
    document.getElementById('plan-footer').querySelector('#plan-discard')
      .addEventListener('click', () => { planClearSaved(); planState = null; closePlanRunner(); });
  }

  /* ------------------------------------------------------------------ *
   * Execution: a page at a time, a STEP at a time, or to the next stop -
   * all through the same server parse, so what ran is what was checked.
   *
   * (2026.12.21-5) THE LIVE RUN (contract §1): every run goes through
   * 48b's planRunRange - live apply + poll when the server speaks the
   * new endpoints (the sidebar paints rows WHILE the server works),
   * the exact synchronous path below when it does not. The sync path is
   * kept verbatim as planRunSyncApply: withBusy + the one apiCall +
   * absorbPlanResult, now with the §6 pre-flight refusal rendered
   * inline (which step would have failed, the fix) instead of dying as
   * an unhandled rejection.
   * ------------------------------------------------------------------ */
  async function planRunSyncApply(from, to, page, opts = {}) {
    // (2026.12.23-6, FIX 2) THE SYNC PATH CLAIMS THE SAME LOCK the live
    // one holds: withBusy blocked nothing, so two clicks could stack
    // applies. opts.noClaim marks the callers that already hold it
    // (48b's planRunRange fallback, the until-ask walk).
    let claimed = false;
    if (!opts.noClaim) {
      if (planRunning) { planRunRefuseToast(); return; }
      planRunning = true; claimed = true; planRunVeilSync();
    }
    try {
      let r = null;
      try {
        r = await apiCall('/api/runbook/apply', {
          method: 'POST', body: JSON.stringify({ text: planState.text, from, to,
            taskGroupId: planState.taskGroupId || '', taskTitle: planState.taskTitle || '', scopeFolder: planState.scopeFolder || '' }),
        });
      } catch (err) {
        showPlanError(page, err.message);
        return;
      }
      // (2026.12.23-6, FIX 3) apiCall answers null while the backend is
      // not live - say so instead of throwing on r.ok.
      if (!r) {
        showPlanError(page, 'the studio server is not answering - the page did not run');
        return;
      }
      if (!r.ok) { showPlanError(page, r.error || 'the plan could not be run'); return; }
      absorbPlanResult(r, { range: [from, to], advanceTo: opts.advanceTo });
    } finally {
      if (claimed) { planRunning = false; planRunVeilSync(); }
    }
  }

  async function runPlanRange(from, to, page) {
    // (2026.12.23-6, FIX 2) refuse BEFORE the busy bar even spins - the
    // lock itself lives in planRunRange / planRunSyncApply.
    if (planRunning) { planRunRefuseToast(); return; }
    if (typeof planRunRange === 'function') {
      await withBusy(`RUNNING STEP ${from}…`, () => planRunRange(from, to, page));
      return;
    }
    await withBusy(`RUNNING STEP ${from}…`, () => planRunSyncApply(from, to, page));
  }

  async function runPlanPage(p) {
    if (planRunning) { planRunRefuseToast(); return; }
    if (typeof planRunRange === 'function') {
      await withBusy('RUNNING THE PAGE…', () => planRunRange(p.from, p.to, p));
      return;
    }
    await withBusy('RUNNING THE PAGE…', () => planRunSyncApply(p.from, p.to, p));
  }

  async function runPlanPagesUntilAsk(first) {
    // (2026.12.23-6, FIX 2 + FIX 4) The walk claims the lock for its WHOLE
    // length - the veil must not blink away between pages and invite a
    // second click - and its callers pass noClaim down.
    if (planRunning) { planRunRefuseToast(); return; }
    planRunning = true; planRunVeilSync();
    try {
      const pages = planArr(planState && planState.pages);
      let i = pages.indexOf(first);
      while (i >= 0 && i < pages.length && pages[i].kind !== 'ask') {
        const pg = pages[i];
        // (2026.12.23-6, FIX 4a) the `ran` guard RUN PAGE has: a page
        // that already ran is skipped, not re-applied - the current page
        // used to be applied twice when the walk was fired from it.
        const ran = planArr(planState && planState.results)
          .slice(pg.from - 1, pg.to - 1)
          .some(r => r && r.ok !== null && r.ok !== undefined);
        if (!ran) {
          const runOne = (typeof planRunRange === 'function')
            ? () => planRunRange(pg.from, pg.to, pg, { advanceTo: i + 1, noClaim: true })
            : () => planRunSyncApply(pg.from, pg.to, pg, { advanceTo: i + 1, noClaim: true });
          await withBusy(`RUNNING PAGE ${i + 1}…`, runOne);
          // (2026.12.23-6, FIX 4b) a FAILED STEP STOPS THE WALK: toast the
          // first error and keep the failed page's inline error on screen
          // - the next page is never fired over a failure.
          const rows = planArr(planState && planState.results)
            .slice(pg.from - 1, pg.to - 1);
          const badRow = rows.find(r => r && (r.ok === false
            || String(r.state || '').trim().toLowerCase().replace(/\s+/g, '') === 'failed'));
          if (badRow) {
            if (planState && planState.cursor !== i) {
              planState.cursor = i; planSave();
            }
            renderPlanRunner();
            toast('STOPPED \u2014 A STEP FAILED',
              String((badRow.detail || badRow.title) || 'a step on this page could not run').slice(0, 300)
                + ' \u2014 the error is on the page; fix it or RETRY before continuing.', 'err');
            return;
          }
        }
        if (pages[i + 1] && pages[i + 1].kind === 'ask') break;
        i += 1;
      }
      // (2026.12.25-10) the walk stopped (an ask page or the plan's
      // end) - if plans are parked in the queue, THIS is the moment
      // they become openable, and the operator hears it once.
      if (planQueue.length) {
        toast('ANOTHER AUTOMATION IS WAITING',
          `${planQueue.length} plan(s) sit in the plan rail (bottom of The plan) - open the next one whenever you are ready.`, 'warn');
      }
    } finally {
      planRunning = false; planRunVeilSync();
    }
  }

  async function absorbPlanResult(r, opts = {}) {
    // (2026.12.23-6, FIX 6) A PLAN WITH NO GROUP OF ITS OWN: /api/runbook/
    // apply mints a taskGroupId server-side (this round's backend
    // contract). Adopt it on the FIRST apply so the plan's later pages
    // carry the same group - otherwise every page would mint its own
    // and the automation history would confetti. No session is created
    // or joined by this; the session decision stays in
    // sessionsPlanOpened alone.
    try {
      if (r && typeof r.taskGroupId === 'string' && r.taskGroupId
          && planState && !planState.taskGroupId) {
        planState.taskGroupId = r.taskGroupId;
        // (integration) the minted id is RUN BOOKKEEPING ONLY - flagged
        // so a reopen never treats it as a session claim
        // (sessionsPlanOpened checks _taskGroupAdopted).
        planState._taskGroupAdopted = true;
        planSave();
      }
    } catch { /* the group id is bookkeeping - never break the run */ }
    // (2026.12.19-4) the scope stamp rides every result; the chip says
    // what the fence WAS, refused steps say REFUSED (scope) in their rows.
    if (r.scopeFolder !== undefined) {
      if (planState) planState.scopeFolder = r.scopeFolder || planState.scopeFolder || '';
      planScopeNote(r);
    }
    // write each row's FULL outcome back into the plan's step results -
    // the detail, and the DATA of every read op (findings, query pages,
    // inspected sources, validation issues), so the report carries it.
    (planArr(r.steps)).forEach(row => {
      const m = /^(\d+)\./.exec(row.title || '');
      if (m) {
        const idx = Number(m[1]) - 1;
        if (planState.results[idx]) {
          planState.results[idx].ok = row.ok;
          planState.results[idx].detail = row.detail;
          if (row.data !== undefined) planState.results[idx].data = row.data;
          else if (row.findings !== undefined) planState.results[idx].data = row.findings;
          else if (row.issues !== undefined) planState.results[idx].data = row.issues;
          // (2026.12.21-5) AN ARRAY, NOT A TUPLE-STRING: the old
          // `for (const k of ('assets', ..., 'ts'))` iterated the STRING
          // 'ts' (the comma expression's value) character by character,
          // so changes/ts/assets never actually rode into the results -
          // the 12.21-3 change cards only worked off the preview rows.
          // ms/state/target (§1) join the now-real list.
          for (const k of ['assets', 'angles', 'snapshot', 'changes', 'show', 'ts',
                           'ms', 'state', 'target'])
            if (row[k] !== undefined) planState.results[idx][k] = row[k];
        }
      }
    });
    // refreshed library state from the apply response
    // (2026.12.15-2) THE REFRESH IS UNCONDITIONAL NOW. A response that
    // carries no `projects` used to leave the tree silently stale - the
    // plan's new assets existed on the server, Ctrl+F found them, and
    // the folder view never showed them until reload. Missing payload =
    // fetch the fresh bootstrap, then paint.
    const beforeIds = Object.keys(state.projects);
    if (r.projects) {
      applyBootstrapState(r);
    } else {
      try {
        const boot = await apiCall('/api/bootstrap', { method: 'GET' });
        if (boot && boot.projects) applyBootstrapState(boot);
      } catch { /* offline: keep the state we have */ }
    }
    renderAll();
    loadPalettes(); loadAssetMeta();
    rebuildStage();
    // (2026.12.21-3) THE PAGE'S OWN RECORD: every page this run covered
    // is stamped with WHEN it ran (the server's own ts off the last
    // executed row, else now) and WHAT it touched (the per-step change
    // lists the apply response carries). The stage header, the ask
    // pages and the final change report all read these - "show exactly
    // with a visual on what are the changes made."
    try {
      const [f, t] = opts.range || [1, (planState.results.length + 1) || 2];
      const rowsNow = planArr(planState.results);
      (planState.pages || []).forEach(pg => {
        if (!(pg.from < t && pg.to > f)) return;
        const pageRows = rowsNow.slice(pg.from - 1, pg.to - 1);
        const lastTs = [...pageRows].reverse().find(x => x.ts);
        pg.ranAt = (lastTs && lastTs.ts) || new Date().toISOString();
        const seen = new Set((pg.touched || []).map(x => x.id));
        pageRows.forEach(x => planArr(x.changes).forEach(ch => {
          if (ch && ch.id && !seen.has(ch.id)) {
            seen.add(ch.id);
            (pg.touched = pg.touched || []).push(ch);
          }
        }));
        if ((pg.touched || []).length > 24) pg.touched = pg.touched.slice(0, 24);
      });
    } catch { /* the record is a display nicety - never break the run */ }
    // Direct the tree to the first asset this page created.
    if (typeof afterMutationReveal === 'function') { try { afterMutationReveal(beforeIds); } catch {} }
    // open steps put their assets on the stage for the operator to look at
    const openNames = planArr(r.steps).filter(s => s.op === 'open' && s.ok)
      .flatMap(s => planArr(s.assets));
    const target = openNames.length
      ? Object.values(state.projects).find(p => openNames.includes(p.name)) : null;
    if (target) openAsset(target.id);

    // A single-step run stays ON the page (so the next step is one click
    // away, and a failed one does not strand the rest); it only advances
    // when the page it belongs to has finished.
    if (opts.range) {
      const pg = page_of(planState, opts.range[0], opts.range[1]);
      const ranAll = planState.results.slice(pg.from - 1, pg.to - 1)
        .every(x => x.ok !== null);
      if (ranAll) planState.cursor += 1;
    } else if (opts.advanceTo !== undefined) planState.cursor = opts.advanceTo;
    else planState.cursor += 1;
    planSave();
    planHistoryPush(planState.text, planState.pages, planState.results, planState.cursor);
    renderPlanRunner();
    const c = r.counts || {};
    if (c.failed) toast('PAGE DONE', `${c.done} ran · ${c.failed} could not — see the page`, 'warn');
    else if (c.done) toast('REPORT READY', `${c.done} step(s) ran — COPY STATUS FOR THE AI hands it back to your AI.`, 'ok');
  }

  /* The page a step range belongs to - used by single-step runs to know
   * whether the whole page is finished. */
  function page_of(ps, from, to) {
    return (ps.pages || []).find(pg => pg.from <= from && to <= pg.to) || { from, to };
  }

  /* ------------------------------------------------------------------ *
   * The round trip back: one JSON block the AI can plan from.
   *
   * (2026.12.23-8) TWO HONEST SIZES OF "THE STATUS". The operator:
   * "make sure that the copy status thing is clear. as in does it copy
   * like the overall ALL THE STATUS that includes everything of like the
   * things retrieved or what? is it the overall progress of things?"
   * planStatusJson() stays the FULL report every existing caller gets
   * (byte for byte - 91-sessions' round record, the v55 checks, the
   * ledger): every step's detail, EVERYTHING the read steps retrieved
   * (steps[].data), the stages, the answers, the next page. The new
   * planStatusJson({ summary: true }) is the OTHER reading - the overall
   * progress: the SAME shape and the SAME format string, so it is still
   * a valid strata.report.v2, but each read step carries a one-line
   * digest (dataDigest) instead of its payload and steps[].data is
   * replaced by dataOmitted: true. The note field says which variant
   * the reader is holding, so an AI (or a check) can tell them apart.
   * ------------------------------------------------------------------ */

  /* (2026.12.23-8) The summary's detail: the FIRST line, capped, never a
   * wall. Guards every shape the same way planArr does. */
  function _planFirstLine(s, cap = 300) {
    const line = String(s ?? '').split(/\r?\n/)[0] || '';
    return line.length > cap ? line.slice(0, Math.max(0, cap - 3)) + '...' : line;
  }

  /* (2026.12.23-8) The summary's stand-in for a read step's full data:
   * WHAT it retrieved, counted - never the payload itself. */
  function _planDataDigest(d) {
    if (Array.isArray(d)) return planArr(d).length + ' item(s) retrieved';
    if (d && typeof d === 'object') return Object.keys(d).length + ' field(s) retrieved';
    return _planFirstLine(d, 160);
  }

  function planStatusJson(opts) {
    const summary = !!(opts && opts.summary);
    const { results, answers } = planState || {};
    const rows = planArr(results).map(r => ({
      step: r.title, op: r.op,
      state: r.ok === null ? 'not run'
        : r.ok ? (PLAN_READ_OPS.has(r.op) ? 'read' : 'done') : 'failed',
      detail: summary ? _planFirstLine(r.detail) : r.detail,
      ...(r.ts ? { ts: r.ts } : {}),
      // (2026.12.21-5) contract §1 per-step fields ride the recorded
      // report too, so a round re-opened view-only (its ledger drawn from
      // round.report.steps) keeps its ms and its target asset/folder.
      ...(r.ms !== undefined && r.ms !== null ? { ms: r.ms } : {}),
      ...(r.target ? { target: r.target } : {}),
      ...(r.changes && r.changes.length ? { changed: r.changes.map(c => ({
        asset: c.name, track: c.track, head: c.head, status: c.status,
        ...(c.clips ? { clips: c.clips } : {}),
        ...(c.sequences ? { sequences: c.sequences } : {}),
      })) } : {}),
      ...(r.data ? (summary
        ? { dataOmitted: true, dataDigest: _planDataDigest(r.data) }
        : { data: r.data }) : {}),
    }));
    return JSON.stringify({
      format: 'strata.report.v2',
      note: 'The report of the plan you wrote, as reported by the studio. steps[].state is done / failed / read / not-run; executed steps carry ts (when they ran), ms (how long the step took) and target (the asset or folder it worked on) when the run stamped them, and changed[] (every asset they wrote - asset/track/head/status/clips/sequences); read ops carry their full data in steps[].data. stages[] says which stage pages ran, when (ranAt), and what they touched. answers[] is what the operator said at your ask_human stops, relay[].answer is the reply their AI gave at your relay turns.'
        + (summary
          ? '\n\nSUMMARY VARIANT: the read steps carry only a one-line digest of what they retrieved (steps[].dataDigest) and no data (dataOmitted: true); details are trimmed to their first line. For the overall progress of the plan. The FULL REPORT variant carries EVERYTHING the read steps retrieved and is what a relay round needs.'
          : ''),
      steps: rows,
      stages: planArr(planState && planState.pages).map((pg, i) => ({
        stage: i + 1, title: pg.title,
        steps: `${pg.from}-${pg.to - 1}`,
        state: pg.ranAt ? 'ran' : 'not run',
        ...(pg.ranAt ? { ranAt: pg.ranAt } : {}),
        ...(pg.touched && pg.touched.length ? { touched: pg.touched.map(t => t.name) } : {}),
      })),
      answers: planArr(answers).map(a => ({ question: a.title, answer: a.answer, relay: !!a.relay })),
      nextPage: (planState.pages[planState.cursor] || {}).title || null,
    }, null, 2);
  }

  /* =====================================================================
   * (2026.12.23-8) THE COPY-STATUS CHOICE (ids prefix cps-).
   * A tooltip cannot carry an honest choice, so the click stops one
   * beat: a small modal - one element, created once - names both
   * variants, says each one's CURRENT size in characters (straight from
   * the two builders), and lets the operator pick. THE FULL REPORT is
   * the default row (what the relay needs); THE SUMMARY answers "is it
   * the overall progress of things?"; CANCEL copies nothing. Both copy
   * paths go through copyBigTextForAi, so the split / zip settings
   * apply to both identically, and the toasts say the variant and the
   * honest size.
   * =================================================================== */
  function cpsEnsureCss() {
    if (document.getElementById('round8-cps-css')) return;
    const st = document.createElement('style');
    st.id = 'round8-cps-css';
    st.textContent = `
/* The copy-status choice: above the runner (z-280) and the session
   composer (z-400), below the ctx-menu (z-480). */
#cps-root{position:fixed;inset:0;z-index:440;background:rgba(0,0,0,.72);backdrop-filter:blur(5px)}
#cps-root .cps-card{width:100%;max-width:600px;border-radius:26px;border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 64px rgba(0,0,0,.55)}
#cps-root .cps-row{transition:background .15s ease,border-color .15s ease}`;
    (document.head || document.documentElement).appendChild(st);
  }

  function cpsClose() {
    const root = document.getElementById('cps-root');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  /* One DOM tree, created once, shown and refilled - the studio's modal
   * pattern (the runner itself, the session-choice dialog). */
  function cpsModalDom() {
    let root = document.getElementById('cps-root');
    if (root) return root;
    cpsEnsureCss();
    root = document.createElement('div');
    root.id = 'cps-root';
    root.className = 'hidden fixed inset-0 items-center justify-center p-6';
    root.innerHTML = `
      <div class="cps-card relative w-full glass-pod-panel p-5 flex flex-col gap-3">
        <div class="flex items-start gap-2.5">
          <span class="material-symbols-outlined text-[19px] text-emerald-300 mt-0.5">content_paste</span>
          <div class="flex-1 min-w-0">
            <div class="font-mono text-[12.5px] font-bold text-white uppercase tracking-wide" id="cps-title">COPY THE STATUS FOR THE AI</div>
            <div class="font-mono text-[9.5px] text-zinc-500 leading-snug">Both are the round status, valid strata.report.v2. The FULL REPORT carries everything; the SUMMARY is the overall progress with no retrieved data.</div>
          </div>
        </div>
        <button id="cps-full" class="cps-row w-full text-left px-4 py-3 rounded-2xl bg-emerald-400/[0.1] hover:bg-emerald-400/20 border border-emerald-400/40 flex items-start gap-3 tactile-btn">
          <span class="material-symbols-outlined text-[17px] text-emerald-300 mt-0.5">inventory_2</span>
          <span class="flex-1 min-w-0">
            <span class="flex items-baseline gap-2">
              <span class="font-mono text-[11px] font-bold text-emerald-200 uppercase tracking-wide">The full report</span>
              <span class="font-mono text-[9px] text-emerald-300/80" id="cps-full-size">—</span>
            </span>
            <span class="block font-mono text-[9.5px] text-zinc-400 leading-snug">Every step's result AND everything the read steps retrieved (their full data), the stages, your answers, and where the plan stopped — this includes EVERYTHING retrieved by the read steps, so it is what a relay round needs.</span>
          </span>
        </button>
        <button id="cps-summary" class="cps-row w-full text-left px-4 py-3 rounded-2xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.12] flex items-start gap-3 tactile-btn">
          <span class="material-symbols-outlined text-[17px] text-sky-300 mt-0.5">summarize</span>
          <span class="flex-1 min-w-0">
            <span class="flex items-baseline gap-2">
              <span class="font-mono text-[11px] font-bold text-sky-200 uppercase tracking-wide">The summary</span>
              <span class="font-mono text-[9px] text-sky-300/80" id="cps-summary-size">—</span>
            </span>
            <span class="block font-mono text-[9.5px] text-zinc-400 leading-snug">The same steps and states — the overall progress of the plan — but no retrieved data: each read step carries a one-line digest of what it got, and details are trimmed to their first line. For a quick check, not for a relay.</span>
          </span>
        </button>
        <button id="cps-cancel" class="self-start px-3 py-1.5 rounded-full font-mono text-[10px] text-zinc-500 hover:text-white underline tactile-btn">CANCEL — copy nothing</button>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', (e) => { if (e.target === root) cpsClose(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) cpsClose();
    });
    root.querySelector('#cps-full').addEventListener('click', () => { cpsCopyVariant('full'); });
    root.querySelector('#cps-summary').addEventListener('click', () => { cpsCopyVariant('summary'); });
    root.querySelector('#cps-cancel').addEventListener('click', cpsClose);
    return root;
  }

  function cpsOpen() {
    const root = cpsModalDom();
    // The honest current sizes, read off the two builders themselves -
    // the same numbers the copy will hand over.
    let fullLen = 0, sumLen = 0;
    try { fullLen = planStatusJson().length; } catch {}
    try { sumLen = planStatusJson({ summary: true }).length; } catch {}
    root.querySelector('#cps-full-size').textContent = fullLen.toLocaleString() + ' chars';
    root.querySelector('#cps-summary-size').textContent = sumLen.toLocaleString() + ' chars';
    root.classList.remove('hidden'); root.classList.add('flex');
  }

  async function cpsCopyVariant(variant) {
    cpsClose();
    const summary = variant === 'summary';
    try {
      const text = planStatusJson(summary ? { summary: true } : undefined);
      const variantName = summary ? 'the round status summary' : 'the full round status';
      const res = await copyBigTextForAi('plan-report', text, {
        what: variantName,
        // The note rides the split toast too, so even the split path
        // says WHICH variant it just handed over.
        note: 'This is ' + variantName
          + ' - paste the parts to your AI in order; part 1 is on the clipboard.',
      });
      if (!res.split) {
        if (res.how === 'download') {
          // The browser refused the whole write: copyResultToast says WHO
          // refused and points at the split setting - honestly.
          copyResultToast('download', 'STATUS NOT PASTED',
            (summary ? 'The round status summary' : 'The full round status')
            + ' (' + text.length.toLocaleString() + ' chars)');
        } else {
          toast(summary ? 'SUMMARY COPIED' : 'FULL STATUS COPIED',
            (summary ? 'The round status summary' : 'The full round status')
            + ' — ' + text.length.toLocaleString() + ' chars — is on the clipboard. '
            + 'Paste it to your AI; it knows exactly where the plan stopped.', 'ok');
        }
      }
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  async function copyPlanStatus() {
    if (!planState) return;
    // (2026.12.23-8) No more blind copy: the button asks WHICH status,
    // with both sizes on the label, before anything lands anywhere.
    cpsOpen();
  }

  /* A saved plan from a previous session can be resumed where it stopped. */
  function offerSavedPlan() {
    const saved = planLoadSaved();
    if (!saved) return;
    // (2026.12.20-8) THE NUDGE IS ONCE PER PLAN+PAGE. The toast used to
    // fire on EVERY boot while a plan sat unfinished, which read as a
    // recurring system error ("PLAN IN PROGRESS - BOOT-VEIL", again and
    // again). The AUTOMATE panel's PLAN IN PROGRESS card remains the
    // standing surface and RESUME THE PLAN is always in the palette -
    // the boot toast is a one-time nudge per plan+cursor, not an alarm.
    try {
      const nudgeKey = 'planResumeNudge:'
        + (saved.taskGroupId || saved.sessionId
           || String(saved.text || '').slice(0, 96))
        + ':' + (saved.cursor || 0);
      if (localStorage.getItem(nudgeKey)) return;
      localStorage.setItem(nudgeKey, '1');
    } catch {}
    toast('PLAN IN PROGRESS', `A plan stopped at page ${(saved.cursor || 0) + 1} — ⌘K → RESUME THE PLAN`, 'warn');
  }

  /* =====================================================================
   * RUN LINKS - a plan as one clickable URL.
   *
   * An AI chat that renders links can carry the plan itself: the studio
   * encodes the JSON into the URL hash (compressed with the browser's own
   * CompressionStream, base64url after), and anyone - the operator on
   * another tab, a teammate, the same operator next week - clicks it and
   * the runner opens with the plan loaded. The hash never reaches the
   * server, so nothing about the plan leaves the machine it was made on.
   * ================================================================ */
  function _b64urlEncode(bytes) {
    let s = '';
    bytes.forEach(b => s += String.fromCharCode(b));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function _b64urlDecode(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    const bin = atob(str);
    return Uint8Array.from(bin, c => c.charCodeAt(0));
  }

  async function _stream(bytes, transform) {
    const stream = new Blob([bytes]).stream().pipeThrough(transform);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function planRunLink(text) {
    const raw = new TextEncoder().encode(String(text || ''));
    try {
      const z = await _stream(raw, new CompressionStream('deflate-raw'));
      return `${location.origin}${location.pathname}#run=z${_b64urlEncode(z)}`;
    } catch {
      return `${location.origin}${location.pathname}#run=r${_b64urlEncode(raw)}`;
    }
  }

  async function planFromLink(hash) {
    try {
      const payload = String(hash || '').replace(/^#run=/, '');
      const version = payload.slice(0, 1);
      const bytes = _b64urlDecode(payload.slice(1));
      if (version === 'z') {
        return new TextDecoder().decode(
          await _stream(bytes, new DecompressionStream('deflate-raw')));
      }
      return new TextDecoder().decode(bytes);
    } catch { return ''; }
  }

  async function copyPlanAsLink() {
    if (!planState) return;
    try {
      const url = await planRunLink(planState.text);
      await copyTextRobust(url);
      toast('LINK COPIED', 'Anyone (or any tab) that opens it gets this plan in the runner', 'ok');
    } catch (err) { toast('LINK FAILED', err.message, 'err'); }
  }

  /* Boot-time hook: a #run= link opens straight into the runner, before
   * anything else says a word. */
  (function planRunnerLinkWatcher() {
    const waitLive = async () => {
      // The runner previews against the real studio, so a link that fires
      // before the server is answering would open onto an error page. Wait
      // for it, briefly.
      // (2026.12.23-6, FIX 3) API is a top-level const, NOT a window
      // property - the old `window.API` test was always falsy-ish, so
      // this wait never happened. The BARE binding is the test.
      for (let i = 0; i < 40 && !(typeof API !== 'undefined' && API && API.LIVE); i++) {
        await new Promise(r => setTimeout(r, 150));
      }
    };
    const hook = async () => {
      const h = location.hash || '';
      if (!h.startsWith('#run=')) return;
      const text = await planFromLink(h);
      history.replaceState(null, '', location.pathname);
      await waitLive();
      if (text) openPlanRunner(text);
      else toast('BAD LINK', 'That run link could not be read.', 'err');
    };
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', () => setTimeout(hook, 400));
    } else { setTimeout(hook, 400); }
    window.addEventListener('hashchange', hook);
  })();
