/* =====================================================================
 * DesignBridge Studio - 124-fix-with-ai.js
 * FIX THIS ROUND WITH AI - the round's whole error list, one button,
 * one co-created prompt.                        (2026.12.23-8)
 *
 * THE OPERATOR'S DEMAND, verbatim: "i need you to make sure that the
 * automation system, if there's a list of errors when running something
 * there should be a button that is able to compile them and like
 * co-create a prompt and utilize the ai to fix it properly."
 *
 * A round that failed used to leave its errors where they ran: red
 * rows in the ledger, a FAILED count on the WHAT CHANGED card, and an
 * operator forced to hand-copy errors into a chat one at a time. This
 * file is the button that demand asks for - ONE button for the WHOLE
 * round (never one per row: the errors are one story, what the round
 * tried and what broke), and it does the three things the demand names:
 *
 *   COMPILE - walk the round report's steps[]; every failed step
 *     contributes its plan number, its op, its target and its FULL
 *     detail - the exact error text, never summarized, never truncated
 *     (the fixpack law, 2026.12.21-3, rides here: compile failures
 *     carry their rows and their FIX hints in the detail, and the
 *     detail goes in verbatim).
 *   CO-CREATE - build a prompt for an AI that has NEVER seen this
 *     studio: what the studio is, the errors verbatim, the reply
 *     contract (ONE strata.plan.v2 plan, real names only), and where
 *     the live op catalogue lives.
 *   UTILIZE - two doors on the same prompt: COPY THE FIX PROMPT for
 *     any AI, or SEND TO THE AI (RELAY) through the studio's
 *     configured provider (POST /api/llm/run). The reply is shown and
 *     copyable - NEVER auto-applied; RUN A PLAN's preview checks every
 *     step first, and that is where the operator takes it.
 *
 * The WHAT CHANGED card in 51 owns the button's visibility (it knows
 * the round); this file owns everything the button does.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ===== (2026.12.23-8) TA PURE BLOCK START - scripts/ta_acceptance.js
   *      lifts this block out of the file verbatim and drives it with
   *      no DOM and no studio globals, so the honest-error rules are
   *      TESTED, not promised (the T6 pattern, 2026.12.23-7). Keep it
   *      DOM-free and dependency-free. The 2026.12.23-6 law applies
   *      inside: every field Array.isArray-guarded - a truthy non-array
   *      once crashed the ledger. ===== */
  (function () {
    function fxS(v) { return (v === null || v === undefined) ? '' : String(v); }

    /** done | failed | read | notrun - from the row's own state string,
     *  else from ok (planState-shaped rows carry ok, not state). The
     *  same normalization 51's card and 48b's ledger use, so all three
     *  surfaces count the same row the same way. */
    function fxStateOf(r) {
      if (!r || typeof r !== 'object') return 'notrun';
      if (typeof r.state === 'string' && r.state) {
        const st = r.state.trim().toLowerCase().replace(/[\s_]+/g, '');
        if (st === 'failed') return 'failed';
        if (st === 'read') return 'read';
        if (st === 'done' || st === 'ask' || st === 'note') return 'done';
        return 'notrun';
      }
      if (r.ok === false) return 'failed';
      if (r.ok === true) return 'done';
      return 'notrun';
    }

    /** The step's plan number: the report's own "N. op" step/title first,
     *  then a numeric step field, else its honest position in the list.
     *  Never null, never NaN - callers can print it as-is. */
    function fxStepNum(raw, idx) {
      if (typeof raw.step === 'number' && isFinite(raw.step)) return raw.step;
      const s = fxS(raw && (raw.step != null ? raw.step : raw.title)).trim();
      const m = /^(\d+)\b/.exec(s);
      if (m) return Number(m[1]);
      return idx + 1;
    }

    /** THE GATHER. Every failed step of a round report as one row:
     *  { n, op, target, detail, hasDetail }. The detail is the exact
     *  error text - never summarized, never truncated; a failed step
     *  whose report carried no error text says so via hasDetail=false
     *  (honest, never invented). Malformed rows are skipped, never
     *  fatal; steps that is not an array answers [] (the 2026.12.23-6
     *  law). */
    function fxFailedSteps(report) {
      if (!report || typeof report !== 'object' || Array.isArray(report)) return [];
      const steps = report.steps;
      if (!Array.isArray(steps)) return [];
      const out = [];
      steps.forEach((raw, idx) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
        if (fxStateOf(raw) !== 'failed') return;
        const op = fxS(raw.op).trim();
        let target = '';
        if (typeof raw.target === 'string') target = raw.target.trim();
        else if (typeof raw.target === 'number' && isFinite(raw.target)) target = String(raw.target);
        let detail = '';
        if (typeof raw.detail === 'string') detail = raw.detail;
        else if (typeof raw.detail === 'number' && isFinite(raw.detail)) detail = String(raw.detail);
        else if (raw.detail && typeof raw.detail === 'object') {
          // an object-shaped detail is stringified whole rather than
          // printed as "[object Object]" - its own words, not ours.
          try { detail = JSON.stringify(raw.detail, null, 2); } catch { detail = ''; }
        }
        out.push({
          n: fxStepNum(raw, idx),
          op, target, detail,
          hasDetail: detail.trim().length > 0,
        });
      });
      return out;
    }

    window.collectFailedSteps = fxFailedSteps;

    /** The honest count 51's card decides its button's visibility by. */
    window.countFailedSteps = function (report) {
      return fxFailedSteps(report).length;
    };

    /** THE CO-CREATED PROMPT. report -> prompt string; pure, no DOM, no
     *  studio globals. '' when the round has no failed steps - the
     *  caller answers that case with the honest line, never an empty
     *  prompt. meta { number, sessionId } is optional context; both
     *  spellings are guarded so no 'undefined' or 'NaN' can leak into
     *  an AI's instructions. */
    window.buildRoundFixPrompt = function (report, meta) {
      const errs = fxFailedSteps(report);
      if (!errs.length) return '';
      const m = (meta && typeof meta === 'object' && !Array.isArray(meta)) ? meta : {};
      const rawN = (m.number !== undefined && m.number !== null) ? m.number
        : ((report && report.round !== undefined && report.round !== null) ? report.round : null);
      const roundLbl = (rawN !== null && rawN !== undefined && String(rawN).trim() !== ''
        && isFinite(Number(rawN))) ? String(rawN) : '';
      const sid = fxS(m.sessionId).trim();
      const k = errs.length;
      const L = [];

      // -- (a) WHAT THIS IS: the AI reading this has never seen the studio.
      L.push('DESIGNBRIDGE STUDIO - FIX ' + (roundLbl ? 'ROUND ' + roundLbl : 'THIS ROUND')
        + ' - ' + k + ' FAILED STEP' + (k === 1 ? '' : 'S') + ' - a strata.plan.v2 request');
      L.push('');
      L.push('WHAT THIS IS');
      L.push('You are being asked to repair an automation round of DesignBridge');
      L.push('Studio, a game-asset CAD studio that runs AI-written plans.');
      if (roundLbl) {
        L.push('Round ' + roundLbl + (sid ? ' of session ' + sid : '')
          + ' ran, and ' + k + ' of its steps FAILED.');
      } else {
        L.push('An automation round ran, and ' + k + ' of its steps FAILED.');
      }
      L.push('The exact errors are below, verbatim: every failed step\'s plan');
      L.push('number, its op, its target and its full error text - never');
      L.push('summarized, never truncated. Read them, work out the repair, and');
      L.push('answer with ONE strata.plan.v2 plan that fixes them. Nothing runs');
      L.push('until the operator pastes your plan into the studio\'s RUN A PLAN');
      L.push('door, whose preview checks every step first.');

      // -- (b) THE ERRORS, VERBATIM: each failed step as its own block.
      //        The detail sits flush-left and unedited so multi-line
      //        compiler rows (the FIX hints included) ride exactly as
      //        the report wrote them - the fixpack law's one copyable
      //        format, not a summary of it.
      L.push('');
      L.push('THE ERRORS, VERBATIM (the round report\'s own words)');
      L.push('');
      errs.forEach(e => {
        const opTxt = e.op || '(op not recorded)';
        const tgtTxt = e.target ? '(target ' + e.target + ')' : '(no target)';
        L.push('STEP ' + e.n + ' - op ' + opTxt + ' ' + tgtTxt);
        L.push(e.hasDetail ? e.detail
          : '(the report recorded this step as failed but carried no error text)');
        L.push('');
      });

      // -- (c) THE CONTRACT: one plan, real names, no invented steps.
      L.push('THE CONTRACT - reply with ONE strata.plan.v2 JSON object');
      L.push('1. ONE JSON object, in a json fence, no prose outside it:');
      L.push('   {"format":"strata.plan.v2","steps":[ ... ]}');
      L.push('2. ONLY ops that address the failures above, in a sensible');
      L.push('   order - never redo a step that succeeded.');
      L.push('3. Real names only: every asset, folder or texture your plan');
      L.push('   names must be one the errors themselves name. The studio');
      L.push('   refuses invented ones before anything runs.');
      L.push('4. Typical repairs - examples only, your plan must fit the');
      L.push('   actual errors:');
      L.push('   fix the source, then recompile:  {"op":"compile","asset":"..."}');
      L.push('   rebind a slot that failed:       {"op":"slotmap","asset":"...", ...}');
      L.push('   make the folder before moving:   {"op":"folder","path":"..."}');
      L.push('5. If a fix needs a NEW asset source (document text the studio');
      L.push('   does not have), do NOT invent a plan step for it: say so in');
      L.push('   words - the operator writes it, a later plan uses it.');

      // -- (d) WHERE TO LEARN THE OPS: the live catalogue, not memory.
      L.push('');
      L.push('WHERE TO LEARN THE OPS');
      L.push('The live catalogue of every plan op, each with its exact fields, is');
      L.push('the studio\'s plan prompt. Ask for it - "the plan prompt" - or read');
      L.push('it from the studio server: POST /api/runbook/prompt (the');
      L.push('plan_prompt tool when you reach the studio through MCP). Plan your');
      L.push('ops from that catalogue, not from memory.');
      return L.join('\n');
    };
  })();
  /* ===== (2026.12.23-8) TA PURE BLOCK END ===== */

  /* ------------------------------------------------------------------ *
   * THE DOM SIDE. Everything below reads globals owned by files that
   * loaded EARLIER in the chain (03's copy/toast/escapeHtml, 01's API,
   * 91's sessionsApi, 51's shared report door) - always through typeof
   * guards or try/catch, the 2026.12.23-6 law. One modal element, id
   * prefix fixai-*, built on demand and REUSED: every open repaints its
   * panes so nothing from the last round survives.
   * ------------------------------------------------------------------ */

  let fixaiCurrent = null;   // {prompt, reply, roundLbl, sid} - what the modal's buttons act on

  function fixaiS(v) { return (v === null || v === undefined) ? '' : String(v); }

  function fixaiErrMsg(err) {
    const m = fixaiS((err && err.message) || err).trim();
    return m || 'unknown error';
  }

  /** 91's let bindings are TDZ until 91 loads; typeof cannot guard a TDZ
   *  binding, so the lookup itself must try (the pattern 51 uses). */
  function fixaiActiveRound(sid, num) {
    try {
      if (typeof activeSession !== 'undefined' && activeSession
          && String(activeSession.id) === String(sid)
          && Array.isArray(activeSession.rounds)) {
        return activeSession.rounds.find(x => x && x.number === num) || null;
      }
    } catch { /* 91 not up yet - the honest fallback below reads the server */ }
    return null;
  }

  /** THE REPORT DOORS, in 51's own order of honesty:
   *    1. opts.report - handed over by the WHAT CHANGED card (no fetch);
   *    2. the open session's in-memory round through 51's shared
   *       one-flight door (wcReportForRound), cache included;
   *    3. sessionsApi('round_report') - the same call 48b uses.
   *  Every failure answers with the honest words; nothing is invented. */
  async function fixaiResolveReport(o) {
    if (o.report && typeof o.report === 'object' && !Array.isArray(o.report)) {
      return { report: o.report };
    }
    const sid = fixaiS(o.sessionId).trim();
    const num = (o.number === undefined || o.number === null) ? null
      : (isFinite(Number(o.number)) ? Number(o.number) : null);
    if (!sid || num === null) {
      return { error: 'no round was named and no report was handed over - there is nothing honest to compile a fix prompt from.' };
    }
    if (typeof wcReportForRound === 'function') {
      const round = fixaiActiveRound(sid, num);
      if (round) {
        let got = null;
        try { got = wcReportForRound(sid, round); } catch { got = null; }
        if (got && got.report) return { report: got.report };
        if (got && got.pending) {
          return { error: 'the round\'s report is being recovered from the server right now - open FIX WITH AI again in a moment.' };
        }
        if (got && got.missing && got.error) {
          return { error: 'report unavailable: ' + got.error };
        }
        // missing without an error (or no round in memory): fall
        // through to the session layer's own door.
      }
    }
    if (typeof sessionsApi !== 'function') {
      return { error: 'the session layer is not loaded - the studio cannot read this round\'s report.' };
    }
    try {
      const res = await sessionsApi('round_report', { sessionId: sid, number: num });
      if (res && res.ok && res.round && res.round.report
          && typeof res.round.report === 'object' && !Array.isArray(res.round.report)) {
        return { report: res.round.report };
      }
      return { error: fixaiS(res && res.error)
        || ('the report of round ' + num + ' could not be read - the session remembers the round, but not its rows.') };
    } catch (err) {
      return { error: 'report unavailable: ' + fixaiErrMsg(err) };
    }
  }

  /* -- the modal ------------------------------------------------------- */

  function fixaiDom() {
    let root = document.getElementById('fixai-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'fixai-modal';
    root.className = 'hidden fixed inset-0 z-[440] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="glass-pod-panel w-full max-w-3xl max-h-[90vh] rounded-[24px] p-5 flex flex-col gap-3 animate-modal-in relative">
        <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent"></div>
        <div class="flex items-center justify-between gap-2 shrink-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-7 h-7 rounded-lg bg-red-400/15 border border-red-400/30 flex items-center justify-center text-red-300 shrink-0">
              <span class="material-symbols-outlined text-[15px]">auto_fix_high</span>
            </div>
            <div class="min-w-0">
              <h2 class="font-mono text-xs font-bold text-white uppercase tracking-wide truncate" id="fixai-title">FIX THIS ROUND WITH AI</h2>
              <p class="font-mono text-[10px] text-zinc-400 truncate" id="fixai-sub">\u2014</p>
            </div>
          </div>
          <button class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0" id="fixai-close" title="Close (Esc)">
            <span class="material-symbols-outlined text-[15px]">close</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-3" id="fixai-body"></div>
        <!-- (2026.12.23-8) THE REPLY PANE: shown only after the relay
             answers, and never applied - the operator carries it to RUN
             A PLAN, whose preview checks every step first. -->
        <div class="hidden flex-col gap-1.5 shrink-0" id="fixai-reply-wrap">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="material-symbols-outlined text-[13px] text-emerald-300 shrink-0">smart_toy</span>
            <span class="font-mono text-[8px] font-bold text-zinc-500 uppercase tracking-wider shrink-0">The AI's reply</span>
            <span class="font-mono text-[8px] text-zinc-600 truncate flex-1 min-w-0">shown as received - nothing runs until you paste it into RUN A PLAN</span>
            <button id="fixai-reply-copy" class="px-2.5 py-1 rounded-full bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[8.5px] font-bold text-emerald-200 tactile-btn shrink-0">COPY THE REPLY</button>
          </div>
          <div class="recessed-well rounded-xl px-2.5 py-2 max-h-48 overflow-y-auto">
            <pre class="font-mono text-[10px] text-emerald-100/90 leading-snug whitespace-pre-wrap break-words" id="fixai-reply-pre"></pre>
          </div>
          <div class="font-mono text-[9px] text-zinc-400 leading-snug">Paste it into RUN A PLAN \u2014 the preview will check every step first.</div>
        </div>
        <div class="hidden items-center gap-2 flex-wrap shrink-0" id="fixai-actions">
          <button id="fixai-copy" class="px-3 py-1.5 rounded-full bg-red-400/15 hover:bg-red-400/25 border border-red-400/30 font-mono text-[10px] font-bold text-red-100 tactile-btn" title="The compiled fix prompt - the errors verbatim, the plan contract, where the ops live. Over the split maximum it lands as numbered .txt files">COPY THE FIX PROMPT</button>
          <button id="fixai-send" class="px-3 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10px] font-bold shadow-glow-white tactile-btn" title="POST /api/llm/run - the studio sends the prompt to the configured provider and shows the reply here">SEND TO THE AI (RELAY)</button>
          <span class="font-mono text-[9px] text-zinc-500 leading-snug flex-1 min-w-[160px]" id="fixai-status"></span>
        </div>
      </div>`;
    document.body.appendChild(root);
    root.querySelector('#fixai-close').addEventListener('click', fixaiClose);
    root.addEventListener('click', e => { if (e.target === root) fixaiClose(); });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) fixaiClose();
    });
    // COPY THE FIX PROMPT: the split door already handles big texts and
    // toasts on its own when it splits - a plain copy gets the one-line
    // report every copy site shares.
    root.querySelector('#fixai-copy').addEventListener('click', async () => {
      if (!fixaiCurrent || !fixaiCurrent.prompt) return;
      try {
        const res = await copyBigTextForAi('fix-prompt-' + (fixaiCurrent.roundLbl || 'this-round'),
          fixaiCurrent.prompt, {
            what: 'the fix prompt',
            note: 'Paste the parts to your AI in order - the errors ride verbatim.',
          });
        if (!res.split) {
          if (typeof copyResultToast === 'function') {
            copyResultToast(res.how, 'FIX PROMPT COPIED',
              'Paste it to your AI - it answers with a strata.plan.v2 plan for RUN A PLAN.');
          } else {
            toast('FIX PROMPT COPIED', 'The round\'s fix prompt is on the clipboard.', 'ok');
          }
        }
      } catch (err) { toast('COPY FAILED', fixaiErrMsg(err), 'err'); }
    });
    root.querySelector('#fixai-send').addEventListener('click', fixaiSend);
    root.querySelector('#fixai-reply-copy').addEventListener('click', async () => {
      if (!fixaiCurrent || !fixaiCurrent.reply) return;
      try {
        const res = await copyBigTextForAi('ai-fix-reply-' + (fixaiCurrent.roundLbl || 'this-round'),
          fixaiCurrent.reply, {
            what: 'the AI\'s reply',
            note: 'Paste it into RUN A PLAN - the preview checks every step first.',
          });
        if (!res.split) {
          if (typeof copyResultToast === 'function') {
            copyResultToast(res.how, 'REPLY COPIED', 'Paste it into RUN A PLAN - the preview will check every step first.');
          } else {
            toast('REPLY COPIED', 'The AI\'s reply is on the clipboard.', 'ok');
          }
        }
      } catch (err) { toast('COPY FAILED', fixaiErrMsg(err), 'err'); }
    });
    return root;
  }

  function fixaiClose() {
    const root = document.getElementById('fixai-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  function fixaiSetTitle(title, sub) {
    const root = document.getElementById('fixai-modal');
    if (!root) return;
    const t = root.querySelector('#fixai-title');
    const s = root.querySelector('#fixai-sub');
    if (t) t.textContent = fixaiS(title);
    if (s) s.textContent = fixaiS(sub);
  }

  /** The honest one-line body: a fetch error verbatim (red), or the
   *  no-errors line (neutral). Never an empty prompt, never silence. */
  function fixaiPaintHonest(body, msg, isErr) {
    body.innerHTML = `
      <div class="px-2.5 py-2 rounded-xl ${isErr
        ? 'bg-red-400/[0.06] border border-red-400/20 text-red-200/90'
        : 'bg-black/25 border border-white/[0.06] text-zinc-500'} font-mono text-[10px] leading-snug break-words">
        ${escapeHtml(msg)}</div>`;
  }

  /** One failed step as an expandable row: op + target + the error's
   *  first line, the full text one click away. */
  function fixaiStepRowHtml(e, i) {
    const full = e.hasDetail ? e.detail : '(no error text rode the report for this step)';
    const first = e.hasDetail ? (e.detail.split('\n')[0] || '(empty first line)') : full;
    return `
      <div class="rounded-xl border border-red-400/25 bg-red-400/[0.05] overflow-hidden">
        <button class="w-full px-2 py-1.5 flex items-center gap-1.5 text-left tactile-btn hover:bg-white/[0.03]" data-fixai-step-toggle="${i}" title="the full error - click to expand">
          <span class="font-mono text-[8px] font-bold px-1.5 py-0.5 rounded-full bg-red-400/15 border border-red-400/30 text-red-200 shrink-0">STEP ${e.n}</span>
          <span class="font-mono text-[9.5px] text-zinc-200 shrink-0">op ${escapeHtml(e.op || '(not recorded)')}</span>
          ${e.target ? `<span class="font-mono text-[8.5px] text-zinc-400 truncate shrink-0 max-w-[110px]" title="${escapeHtml(e.target)}">(${escapeHtml(e.target)})</span>` : ''}
          <span class="font-mono text-[9px] text-red-200/70 truncate flex-1 min-w-0">${escapeHtml(first)}</span>
          <span class="material-symbols-outlined text-[11px] text-zinc-600 shrink-0">expand_more</span>
        </button>
        <div class="hidden px-2 pb-1.5 pt-1 font-mono text-[9px] text-red-200/90 leading-snug break-words whitespace-pre-wrap border-t border-red-400/15" data-fixai-step-full="${i}">${escapeHtml(full)}</div>
      </div>`;
  }

  function fixaiStatus(el, tone, msg, settingsBtn) {
    if (!el) return;
    const tones = { ok: 'text-emerald-200/90', warn: 'text-amber-200/90', err: 'text-red-200/90',
                    dim: 'text-zinc-500' };
    el.className = 'font-mono text-[9px] leading-snug flex-1 min-w-[160px] ' + (tones[tone] || tones.err);
    el.innerHTML = escapeHtml(msg)
      + ((settingsBtn && typeof openSettingsPage === 'function')
        ? ' <button id="fixai-open-settings" class="px-1.5 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[8.5px] font-bold text-zinc-100 tactile-btn">OPEN AI PROVIDER SETTINGS</button>'
        : '');
    const b = el.querySelector('#fixai-open-settings');
    if (b) b.addEventListener('click', () => {
      try { openSettingsPage('__providers__'); } catch { /* the settings page has its own honest errors */ }
    });
  }

  /** POST /api/llm/run - the studio's relay door. The envelope is read
   *  by hand (not apiCall, which throws on ok:false and would bury the
   *  {ok:false, skipped:true} spelling the door defines for "no
   *  provider configured"). Answers exactly one of:
   *    {ok:true, reply} | {skipped:true} | {error} */
  async function fixaiRelay(prompt) {
    if (typeof API !== 'undefined' && !API.LIVE) {
      return { error: 'the studio server is not running - start studio_server.py; the relay lives on the server' };
    }
    const base = (typeof API !== 'undefined' && API && API.BASE) ? API.BASE : '';
    let res;
    try {
      res = await fetch(base + '/api/llm/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
    } catch (err) {
      return { error: fixaiErrMsg(err) };
    }
    let data = {};
    try {
      const text = await res.text();
      data = text ? JSON.parse(text) : {};
    } catch {
      return { error: 'the relay answered, but not with JSON (HTTP ' + res.status + ')' };
    }
    if (data && data.ok === true && typeof data.rawAiResponse === 'string') {
      return { ok: true, reply: data.rawAiResponse };
    }
    if (data && data.skipped === true) {
      return { skipped: true, error: fixaiS(data.error) };
    }
    return { error: fixaiS(data && data.error) || ('HTTP ' + res.status) };
  }

  /** SEND TO THE AI (RELAY): busy state while it runs, then the honest
   *  answer for each of the three outcomes. The reply is SHOWN and
   *  copyable - never applied; RUN A PLAN's preview is the operator's
   *  next move, by design. */
  async function fixaiSend() {
    if (!fixaiCurrent || !fixaiCurrent.prompt) return;
    const root = document.getElementById('fixai-modal');
    if (!root) return;
    const send = root.querySelector('#fixai-send');
    const statusEl = root.querySelector('#fixai-status');
    const was = send.textContent;
    send.disabled = true;
    send.classList.add('opacity-50', 'pointer-events-none');
    send.textContent = 'ASKING THE AI\u2026';
    fixaiStatus(statusEl, 'warn',
      'the relay is asking the configured provider - this can take a moment\u2026');
    let out;
    try { out = await fixaiRelay(fixaiCurrent.prompt); }
    catch (err) { out = { error: fixaiErrMsg(err) }; }
    send.disabled = false;
    send.classList.remove('opacity-50', 'pointer-events-none');
    send.textContent = was;
    if (out && out.ok) {
      const reply = out.reply || '';
      if (!reply.trim()) {
        fixaiStatus(statusEl, 'err', 'the provider answered with an empty reply - try again, or copy the prompt instead.');
        return;
      }
      fixaiCurrent.reply = reply;
      const wrap = root.querySelector('#fixai-reply-wrap');
      if (wrap) {
        root.querySelector('#fixai-reply-pre').textContent = reply;
        wrap.classList.remove('hidden');
        wrap.classList.add('flex');
        if (wrap.scrollIntoView) wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      fixaiStatus(statusEl, 'ok', 'reply received - copy it, then paste it into RUN A PLAN.');
    } else if (out && out.skipped) {
      fixaiStatus(statusEl, 'warn',
        'no AI provider is configured - add one in Settings > AI Providers, or copy the prompt instead.', true);
    } else {
      const msg = fixaiS(out && out.error) || 'unknown relay error';
      // verbatim first, always; the guidance line is only added when the
      // error's own words say the provider is the missing piece.
      const uncfg = /not configured|no provider|no llm/i.test(msg);
      fixaiStatus(statusEl, 'err', 'relay error, verbatim: ' + msg
        + (uncfg
          ? ' - add one in Settings > AI Providers, or copy the prompt instead.'
          : ' - COPY THE FIX PROMPT works without the relay.'));
    }
  }

  /* ------------------------------------------------------------------ *
   * THE ONE BUTTON'S DOOR. opts: {sessionId?, number?, report?} - the
   * WHAT CHANGED card hands all three; anything else may hand fewer,
   * and the report doors above fill the gap. Zero failed steps and a
   * failed fetch both answer with the honest line, never an empty
   * prompt and never silence.
   * ------------------------------------------------------------------ */
  window.openRoundFixAI = async function (opts) {
    const o = (opts && typeof opts === 'object' && !Array.isArray(opts)) ? opts : {};
    let root;
    try { root = fixaiDom(); }
    catch (err) { toast('FIX DOOR OFFLINE', fixaiErrMsg(err), 'err'); return; }
    const body = root.querySelector('#fixai-body');
    const actions = root.querySelector('#fixai-actions');
    const statusEl = root.querySelector('#fixai-status');
    // the reuse law: one modal element, repainted - no pane of the last
    // round (and no reply of the last round) survives an open.
    root.classList.remove('hidden');
    root.classList.add('flex');
    actions.classList.add('hidden');
    actions.classList.remove('flex');
    const replyWrap = root.querySelector('#fixai-reply-wrap');
    replyWrap.classList.add('hidden');
    replyWrap.classList.remove('flex');
    root.querySelector('#fixai-reply-pre').textContent = '';
    fixaiCurrent = null;
    fixaiSetTitle('FIX THIS ROUND WITH AI', 'reading the round\u2026');
    body.innerHTML = '<div class="font-mono text-[10px] text-zinc-500 py-2">reading the round\u2019s errors\u2026</div>';
    try {
      // -- GATHER (the report first, the count from the report itself) --
      let report = null;
      if (o.report && typeof o.report === 'object' && !Array.isArray(o.report)) {
        report = o.report;
      } else {
        const got = await fixaiResolveReport(o);
        if (got && got.report) report = got.report;
        else {
          fixaiPaintHonest(body, 'report unavailable: '
            + ((got && got.error) || 'the round report could not be read.'), true);
          return;
        }
      }
      const failed = (typeof window.collectFailedSteps === 'function')
        ? window.collectFailedSteps(report) : null;
      if (!failed || typeof window.buildRoundFixPrompt !== 'function') {
        fixaiPaintHonest(body, 'the fix-prompt compiler is not loaded - reload the studio and try again.', true);
        return;
      }
      if (!failed.length) {
        // honest: never an empty prompt
        fixaiPaintHonest(body, 'This round has no errors to fix.', false);
        return;
      }
      // -- CO-CREATE --
      const prompt = window.buildRoundFixPrompt(report,
        { number: o.number, sessionId: o.sessionId });
      if (!prompt) {
        fixaiPaintHonest(body, 'This round has no errors to fix.', false);
        return;
      }
      const roundLbl = (o.number !== undefined && o.number !== null
        && isFinite(Number(o.number)) && String(o.number).trim() !== '') ? String(o.number) : '';
      const sid = fixaiS(o.sessionId).trim();
      fixaiCurrent = { prompt, reply: null, roundLbl, sid };
      fixaiSetTitle('FIX THIS ROUND WITH AI \u2014 ' + failed.length + ' failed step(s)',
        (roundLbl ? 'round ' + roundLbl + ' of ' + (sid || '(no session)') : 'this round')
        + ' \u00b7 the errors verbatim, one repair prompt');
      // -- THE MODAL BODY: the failed list, then the compiled prompt --
      body.innerHTML = `
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="font-mono text-[8px] font-bold text-zinc-500 uppercase tracking-wider shrink-0">The failed steps</span>
          <span class="font-mono text-[8px] px-1.5 rounded-full bg-red-400/10 border border-red-400/25 text-red-200 shrink-0">${failed.length}</span>
          <span class="font-mono text-[8px] text-zinc-600 truncate">the round report's own rows - click one for its full error</span>
        </div>
        <div class="flex flex-col gap-1">
          ${failed.map((e, i) => fixaiStepRowHtml(e, i)).join('')}
        </div>
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="font-mono text-[8px] font-bold text-zinc-500 uppercase tracking-wider shrink-0">The fix prompt</span>
          <span class="font-mono text-[8px] px-1.5 rounded-full bg-white/[0.07] border border-white/10 text-zinc-300 shrink-0">${prompt.length.toLocaleString()} chars</span>
          <span class="font-mono text-[8px] text-zinc-600 truncate">co-created for an AI that has never seen this studio - never truncated; the split door handles size</span>
        </div>
        <div class="recessed-well rounded-xl px-2.5 py-2 max-h-56 overflow-y-auto">
          <pre class="font-mono text-[10px] text-zinc-300 leading-snug whitespace-pre-wrap break-words">${escapeHtml(prompt)}</pre>
        </div>`;
      body.querySelectorAll('[data-fixai-step-toggle]').forEach(btn =>
        btn.addEventListener('click', () => {
          const i = btn.dataset.fixaiStepToggle;
          const fullEl = body.querySelector('[data-fixai-step-full="' + i + '"]');
          if (!fullEl) return;
          const open = !fullEl.classList.contains('hidden');
          fullEl.classList.toggle('hidden', open);
          const ic = btn.querySelector('.material-symbols-outlined');
          if (ic) ic.textContent = open ? 'expand_more' : 'expand_less';
        }));
      actions.classList.remove('hidden');
      actions.classList.add('flex');
      fixaiStatus(statusEl, 'dim',
        'the prompt is compiled - copy it for any AI, or send it through the studio\'s relay when a provider is configured');
    } catch (err) {
      fixaiPaintHonest(body, 'the fix door hit an error: ' + fixaiErrMsg(err), true);
    }
  };

  /* ------------------------------------------------------------------ *
   * Boot. 51 painted the WHAT CHANGED card before this file loaded, so
   * its FIX WITH AI button was decided without 124's counter in the
   * room (hidden, by design - a dead button is worse than none). One
   * guarded force-repaint re-decides the visibility with the counter
   * present; the card's change detection makes this cheap.
   * ------------------------------------------------------------------ */
  (function fixaiBoot() {
    try { if (typeof syncWhatChangedCard === 'function') syncWhatChangedCard(true); } catch { /* the card's own observers repaint it */ }
  })();
