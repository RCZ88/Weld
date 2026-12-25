/* =====================================================================
 * DesignBridge Studio - 51-automate-panel.js
 * AUTOMATE - the AI round trip shares the right sidebar with the CAD
 * engine, behind one toggle.
 *
 * DESIGN RULES (learned the hard way):
 *   1. The AUTOMATE surface is the SAME pod as the CAD engine: same
 *      width, same position, same aspect ratio, same resizer, same
 *      collapse. It never widens the pod, never floats over the stage
 *      and never covers anything. Switching CAD -> AUTOMATE swaps the
 *      content of the pod and nothing else moves.
 *   2. The toggle lives in TWO places that are always reachable: the
 *      CAD / AUTOMATE segmented control in the pod header, and the
 *      AUTOMATE key in the top rail. Pressing A works too.
 *   3. The traditional studio is untouched by any of this: PROMPTS is
 *      a normal tab of the CAD engine, so every prompt is reachable
 *      without ever opening AUTOMATE.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  let automateOpen = false;

  function automateDom() {
    let root = document.getElementById('automate-panel');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'automate-panel';
    // Absolute inside the slab's own content pod: the CSS in studio.css
    // turns it from an eased-out ghost into the live surface when the
    // slab carries .automate-open. No width or position of its own —
    // it IS the slab.
    root.innerHTML = `
      <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/35 to-transparent"></div>
      <div class="flex items-center gap-2.5 px-4 pt-4 pb-3 border-b border-white/[0.08] min-w-0 shrink-0"
           data-desc="Builds the prompt for the open asset or plan, you copy it to your AI, and the reply is pasted back here to run - scope, roles and multi-step plans included. Hover shows this note; right-click locks it open."
           data-desc-key="automate-panel">
        <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 text-zinc-100 flex items-center justify-center shadow-inner shrink-0">
          <span class="material-symbols-outlined text-[15px]">bolt</span>
        </div>
        <div class="min-w-0">
          <h2 class="font-mono text-xs font-semibold text-white tracking-wide uppercase">Prompts &amp; Plans</h2>
          <p class="font-mono text-[9.5px] text-zinc-400 tracking-wider">ASK · PASTE · RUN</p>
        </div>
      </div>
      <div class="flex items-center gap-1.5 px-4 py-2.5 border-b border-white/[0.08] shrink-0">
        <button id="automate-run-plan" class="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[10.5px] font-bold tactile-btn" title="The Plan Studio: configure the AI's scope and prompt, or paste its plan and execute it">
          <span class="material-symbols-outlined text-[14px]">auto_awesome</span>PLAN STUDIO / AUTOMATION
        </button>
        <button id="automate-resume" class="px-3 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10.5px] font-semibold text-zinc-100 tactile-btn shrink-0" title="Resume the plan in progress">
          <span class="material-symbols-outlined text-[14px] align-middle">resume</span>
        </button>
      </div>
      <div class="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col gap-3" id="automate-body">
        <!-- (2026.12.21-5) THE AUTOMATION OVERVIEW - three cards that make
             this surface the ONE screen that shows EVERYTHING automation:
             the clear total of all the stuff that is done, every plan
             action categorized, and the export + download doors. They sit
             above every other card; the renderers live in
             58-automate-extras.js and re-read on every panel open. -->
        <div class="flex flex-col gap-3" id="automate-overview-cards">
          <!-- THE SESSION TOTALS: "the clear total and all the stuff
               that is done by the automation" - sessions, rounds,
               steps ran, steps failed, assets touched, by category. -->
          <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2" id="automate-totals-card">
            <div class="flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[14px] text-emerald-300">functions</span>
              <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">All the stuff that is done</div>
              <div class="flex-1"></div>
              <span class="font-mono text-[8px] text-zinc-600 shrink-0">sessions + automation history</span>
            </div>
            <div id="automate-totals-body" class="flex flex-col gap-1.5">
              <div class="font-mono text-[9px] text-zinc-500">reading the tally…</div>
            </div>
            <!-- (2026.12.23-7) THE PER-ROUND LINE, in the totals area it
                 belongs to: "ROUND N · X assets changed · Y files written"
                 - the one-line answer to "what actually changed this
                 round", one click from the full card right below it.
                 Painted by wcSyncWhatChangedCard in this file; 58 fills
                 only automate-totals-body, so the line is never wiped. -->
            <div id="automate-round-line" class="hidden px-2 py-1 rounded-xl bg-emerald-400/[0.05] border border-emerald-400/20 font-mono text-[8.5px] text-emerald-200/90 leading-snug cursor-pointer hover:bg-emerald-400/10 tactile-btn" title="Scroll to the WHAT CHANGED card"></div>
          </div>
          <!-- (2026.12.23-7) WHAT CHANGED THIS ROUND - the operator's
               demand, verbatim: "make sure that the new changes is shown
               from the automation". When a round finishes, its ACTUAL
               changes land here next to the step chips: every asset it
               touched (and how), every file it wrote, the questions it
               asked - one scannable, copyable card, never a blank one.
               Rendered from FINISHED round data only (the runner's
               ledger keeps streaming the live run; this card keeps the
               previous round until the new one lands). -->
          <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2" id="automate-changes-card">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="material-symbols-outlined text-[14px] text-emerald-300">fact_check</span>
              <div class="font-mono text-[10px] font-bold text-zinc-200 uppercase tracking-wide">What changed this round</div>
              <div class="flex-1"></div>
              <span class="font-mono text-[8px] text-zinc-600 shrink-0 truncate max-w-[45%]" id="automate-changes-tag">—</span>
            </div>
            <div id="automate-changes-body" class="flex flex-col gap-1.5">
              <div class="font-mono text-[9px] text-zinc-500">reading the round…</div>
            </div>
            <div class="flex items-center gap-1.5 flex-wrap">
              <div id="automate-changes-rounds" class="flex items-center gap-1 flex-wrap flex-1 min-w-0"></div>
              <!-- (2026.12.23-8) FIX WITH AI - the operator's demand,
                   verbatim: "i need you to make sure that the automation
                   system, if there's a list of errors when running
                   something there should be a button that is able to
                   compile them and like co-create a prompt and utilize
                   the ai to fix it properly." ONE button for the round's
                   whole error list, never one per row: it compiles the
                   failed steps into a co-created fix prompt and hands
                   it to the AI. 124-fix-with-ai.js owns the compiling,
                   the modal and the relay; this card only decides WHEN
                   the button shows (wcPaintFixButton below) and hands
                   over the report it already holds (wcFix). -->
              <button id="automate-changes-fix" class="hidden px-2.5 py-1 rounded-full bg-red-400/10 hover:bg-red-400/20 border border-red-400/30 font-mono text-[8.5px] font-bold text-red-200 tactile-btn shrink-0" title="Compile this round's failed steps into one fix prompt - copy it to your AI, or send it through the studio's relay when a provider is configured">FIX WITH AI</button>
              <button id="automate-changes-copy" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[8.5px] font-bold text-zinc-100 tactile-btn shrink-0" title="A plain-text summary of this round's changes - every asset, file and answer, fenced and scannable, for your notes or your AI">COPY THE CHANGES</button>
            </div>
          </div>
          <!-- THE ACTION CATALOGUE: "every action, categorized" - every
               plan op in its six categories, each with its fields, its
               purpose and a copy-a-step-example button. Falls back to
               the local registry when /api/runbook/ops is not there. -->
          <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2" id="automate-ops-card">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="material-symbols-outlined text-[14px] text-amber-300">menu_book</span>
              <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide truncate">What a plan can do — every action, categorized</div>
              <div class="flex-1"></div>
              <span class="font-mono text-[8px] px-1.5 py-0.5 rounded-full bg-white/[0.07] text-zinc-400 border border-white/10 shrink-0" id="automate-ops-budget">—</span>
            </div>
            <div id="automate-ops-body" class="flex flex-col gap-1 max-h-64 overflow-y-auto pr-0.5">
              <div class="font-mono text-[9px] text-zinc-500">reading the action catalogue…</div>
            </div>
          </div>
          <!-- THE EXPORTS & DOWNLOADS card: the mirror, the newest
               export files, and the quick export-the-selection door.
               Every new endpoint is feature-detected; an old server
               shows one honest line, never an error. -->
          <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2" id="automate-exports-card">
            <div class="flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[14px] text-sky-300">download</span>
              <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">Exports &amp; downloads</div>
              <div class="flex-1"></div>
              <span class="font-mono text-[8px] text-zinc-600 shrink-0">the files the studio wrote</span>
            </div>
            <div id="automate-exports-body" class="flex flex-col gap-1.5">
              <div class="font-mono text-[9px] text-zinc-500">reading the export doors…</div>
            </div>
          </div>
        </div>
        <!-- THE PLAN IN PROGRESS + THE RECENT PLANS: a closed-but-unfinished
             plan is REOPENABLE from here, and every plan that ran before
             stays in the list below - the previous automations are one
             click away, not one memory away. -->
        <div class="p-3 rounded-2xl bg-amber-400/[0.06] border border-amber-400/25 flex flex-col gap-2 hidden" id="automate-plan-card">
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[14px] text-amber-300">resume</span>
            <div class="font-mono text-[10px] font-bold text-amber-200 uppercase tracking-wide">PLAN IN PROGRESS</div>
            <div class="flex-1"></div>
            <span class="font-mono text-[9px] text-zinc-400" id="automate-plan-at">—</span>
          </div>
          <div class="font-mono text-[9.5px] text-zinc-400 leading-snug" id="automate-plan-line">—</div>
          <div class="grid grid-cols-2 gap-1.5">
            <button class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-amber-400/90 hover:bg-amber-300 font-mono text-[10px] font-bold text-zinc-950 tactile-btn" id="automate-plan-resume">
              <span class="material-symbols-outlined text-[13px]">play_arrow</span><span>RESUME IT</span>
            </button>
            <button class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-200 tactile-btn" id="automate-plan-discard">
              <span class="material-symbols-outlined text-[13px]">delete</span><span>DISCARD</span>
            </button>
          </div>
        </div>
        <!-- RECENT PLANS: the archive. Every plan that was opened, newest
             first, with where it stopped and how much ran. RESUME reopens
             it at the page it stopped on; the arrow copies its JSON; the
             bin forgets it. -->
        <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2">
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[14px] text-zinc-300">layers</span>
            <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">RECENT PLANS</div>
            <div class="flex-1"></div>
            <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-white/[0.07] text-zinc-400 border border-white/10" id="automate-plan-hist-count">0</span>
          </div>
          <p class="font-mono text-[9.5px] text-zinc-500 leading-snug">
            Every automation you have opened. Click one to reopen it where it
            stopped — finished or not, it runs again from that page.</p>
          <div class="flex flex-col gap-1 max-h-56 overflow-y-auto pr-0.5" id="automate-plan-history"></div>
        </div>
        <!-- Prompt shortcuts: the shelf itself lives in the CAD engine's
             PROMPTS tab (the traditional place); these take you straight
             to the prompts that an automation round actually uses, with
             the right role already picked. -->
        <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2">
          <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">THE PROMPTS</div>
          <p class="font-mono text-[9.5px] text-zinc-500 leading-snug">
            Every prompt lives in the CAD engine's PROMPTS tab. These open it
            with the right row already in front of you.
          </p>
          <div class="grid grid-cols-2 gap-1.5" id="automate-prompt-links"></div>
        </div>
        <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2" id="automate-plan-slot"></div>
        <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2">
          <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">BATCH MAPPING</div>
          <p class="font-mono text-[9.5px] text-zinc-500 leading-snug">
            Map textures onto many assets at once — each asset with its own
            mapping, or a config from a folder or project.
          </p>
          <button class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-sky-400/90 hover:bg-sky-300 font-mono text-[10.5px] font-bold text-black tactile-btn" id="automate-batch-map">
            <span class="material-symbols-outlined text-[13px]">texture</span>
            <span>OPEN BATCH MAPPING</span>
          </button>
        </div>
        <!-- (2026.12.6-2) BATCH CUSTOMIZE: one AI-authored JSON for every
             configuration surface - animation requirements, art style,
             palettes, texture bindings, blockshape, sizes, export formats,
             track, folder, rename - on a folder or the selected models. -->
        <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2">
          <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">BATCH CUSTOMIZE</div>
          <p class="font-mono text-[9.5px] text-zinc-500 leading-snug">
            One AI JSON for every configuration surface — animation
            requirements, art style &amp; palettes, texture bindings,
            blockshape, sizes, export formats, track, folder, rename — on a
            folder or the models you selected. Previewed, then applied.
          </p>
          <button class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-amber-400/90 hover:bg-amber-300 font-mono text-[10.5px] font-bold text-black tactile-btn" id="automate-batch-customize">
            <span class="material-symbols-outlined text-[13px]">tune</span>
            <span>OPEN BATCH CUSTOMIZE</span>
          </button>
        </div>
        <!-- WHAT HAS BEEN DONE: the automation history. Every plan page
             that ran, newest first, with how much of it actually executed
             and who signed it. The question "what did the automation do
             while I was clicking?" finally has an answer in the UI. -->
        <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2">
          <div class="flex items-center gap-1.5">
            <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">WHAT HAS RUN</div>
            <span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-white/[0.07] text-zinc-400 border border-white/10" id="auto-hist-total">—</span>
          </div>
          <div id="auto-hist-summary" class="font-mono text-[9.5px] text-zinc-500 leading-snug">reading…</div>
          <div id="auto-hist-rows" class="flex flex-col gap-1 max-h-40 overflow-y-auto pr-0.5"></div>
          <div class="grid grid-cols-3 gap-1.5">
            <button class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-bold text-zinc-100 tactile-btn" id="automate-history">
              <span class="material-symbols-outlined text-[13px]">history</span><span>HISTORY</span>
            </button>
            <button class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-bold text-zinc-100 tactile-btn" id="automate-sources" title="Which asset came from which AI - the signatures plans left behind">
              <span class="material-symbols-outlined text-[13px]">fingerprint</span><span>SOURCES</span>
            </button>
            <button class="w-full flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-bold text-zinc-100 tactile-btn" id="automate-imports" title="THE IMPORT LEDGER - every pasted AI round: when, how many documents, which AI, and WHERE each model went">
              <span class="material-symbols-outlined text-[13px]">move_to_inbox</span><span>IMPORTS</span>
            </button>
          </div>
        </div>
        <!-- THE READ-ONLY QUERY: what an AI (or curl) can ask over GET
             without changing anything. Shown here so the door exists in
             the UI, not only in the API. -->
        <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-2">
          <div class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">ASK THE STUDIO (GET)</div>
          <p class="font-mono text-[9.5px] text-zinc-500 leading-snug">
            The read side of the API, for you or an agent: the asset list, the
            folder arrangement, one asset, the locks, the scenes — as plain GETs.
          </p>
          <div class="grid grid-cols-2 gap-1.5">
            <button class="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" data-get-example="/api/query?what=tree">FOLDER TREE</button>
            <button class="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" data-get-example="/api/query?what=assets">ALL ASSETS</button>
            <button class="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" data-get-example="/api/query?what=locks">THE LOCKS</button>
            <button class="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" data-get-example="/api/query?what=automation">AUTOMATION</button>
          </div>
        </div>
      </div>`;
    const slab = document.getElementById('right-slab-content');
    slab.appendChild(root);
    root.querySelector('#automate-run-plan').addEventListener('click', () => openRunbook());
    root.querySelector('#automate-resume').addEventListener('click', () => {
      const saved = planLoadSaved();
      if (!saved) { toast('NO PLAN SAVED', 'Paste one first — RUN A PLAN.', 'warn'); return; }
      openPlanRunner(saved.text, { resumeFrom: saved.cursor || 0 });
    });
    const planCard = root.querySelector('#automate-plan-card');
    if (planCard) {
      planCard.querySelector('#automate-plan-resume').addEventListener('click', () => {
        const saved = planLoadSaved();
        if (!saved) { refreshAutomatePlanCard(); return; }
        openPlanRunner(saved.text, { resumeFrom: saved.cursor || 0 });
      });
      planCard.querySelector('#automate-plan-discard').addEventListener('click', () => {
        planClearSaved();
        refreshAutomatePlanCard();
        toast('PLAN DISCARDED', 'The saved plan is gone. Nothing that ran is undone.', 'ok');
      });
    }
    // The recent-plans list: wired once, refreshed every time the surface
    // opens. Rows are clickable; the bin forgets one entry.
    root.querySelector('#automate-plan-history').addEventListener('click', ev => {
      const resume = ev.target.closest('[data-plan-hist-resume]');
      const del = ev.target.closest('[data-plan-hist-del]');
      if (resume) {
        const e = planHistoryAll().find(x => String(x.ts) === resume.dataset.planHistResume);
        if (e && e.text) openPlanRunner(e.text, { resumeFrom: e.cursor || 0 });
      } else if (del) {
        planHistoryRemove(Number(del.dataset.planHistDel));
        refreshAutomatePlanCard();
        toast('FORGOTTEN', 'That plan left the recent list.', 'ok');
      }
    });
    root.querySelector('#automate-batch-map').addEventListener('click', () => openBatchMapping());
    // (2026.12.23-7) THE WHAT CHANGED CARD's own two doors: the copy
    // button hands the fenced summary to the studio's copy helper, the
    // totals-area round line scrolls the card in front of you.
    root.querySelector('#automate-changes-copy').addEventListener('click', async () => {
      const s = wcShown && wcShown.summary;
      if (!s) { toast('NOTHING TO COPY', 'The card has no round on it yet - run a round, or open one from history.', 'warn'); return; }
      try {
        const how = await copyTextRobust(window.buildWhatChangedCopyText(s, wcShown.label));
        if (typeof copyResultToast === 'function') {
          copyResultToast(how, 'CHANGES COPIED', 'Assets, files, answers - the round in one scannable block.');
        } else { toast('CHANGES COPIED', 'The round\u2019s changes are on the clipboard.', 'ok'); }
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    root.querySelector('#automate-round-line').addEventListener('click', () => {
      const card = document.getElementById('automate-changes-card');
      if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    // (2026.12.23-8) THE FIX DOOR: one click hands the round's failed
    // steps - the report this card already painted - to 124's compiler
    // (window.openRoundFixAI). No second fetch, no per-row buttons: the
    // round's errors are one story, so the button is one per round.
    root.querySelector('#automate-changes-fix').addEventListener('click', () => {
      const f = wcFix;
      if (!f || typeof window.openRoundFixAI !== 'function') {
        toast('NOTHING TO FIX', 'The card has no round with failed steps on it - run a round, or pick one from the chips.', 'warn');
        return;
      }
      window.openRoundFixAI({ sessionId: f.sessionId, number: f.number, report: f.report });
    });
    root.querySelector('#automate-batch-customize').addEventListener('click', () => openBatchCustomize(
      (state.selection || []).length ? state.selection.slice() : null, null));
    root.querySelector('#automate-history').addEventListener('click', () => openAutomationHistory());
    root.querySelector('#automate-sources').addEventListener('click', () => openSourcesView());
    root.querySelector('#automate-imports').addEventListener('click', () => openImportsLedger());
    root.querySelectorAll('[data-get-example]').forEach(b =>
      b.addEventListener('click', async () => {
        const url = b.dataset.getExample;
        try {
          const r = await apiCall(url, { method: 'GET' }, true);
          await copyTextRobust(JSON.stringify(r, null, 2));
          toast('RESULT COPIED', url + ' — the JSON is on your clipboard.', 'ok');
        } catch (err) { toast('QUERY FAILED', err.message, 'err'); }
      }));
    return root;
  }

  /* The shortcut grid: each entry opens the CAD engine on its PROMPTS tab
   * with the matching role or search already applied, so "the prompt I
   * need" is one click from either surface. */
  const AUTOMATE_LINKS = [
    { id: 'role',      label: 'ROLE BRIEFINGS', icon: 'badge',
      go: () => openPromptPalette('role') },
    { id: 'runbook',   label: 'THE PLAN PROMPT', icon: 'route',
      go: () => { setAutomateOpen(false); switchRightTab('prompts');
                  promptShelfSearch('plan'); } },
    { id: 'slotmap',   label: 'MAP TEXTURES', icon: 'texture',
      go: () => { setAutomateOpen(false); switchRightTab('prompts');
                  promptShelfSearch('texture'); } },
    { id: 'jsonpick',  label: 'PICK BY JSON', icon: 'data_object',
      go: () => { setAutomateOpen(false); switchRightTab('prompts');
                  promptShelfSearch('json'); } },
  ];

  function renderAutomateLinks() {
    const host = document.getElementById('automate-prompt-links');
    if (!host) return;
    host.innerHTML = AUTOMATE_LINKS.map(l => `
      <button class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] font-mono text-[9.5px] font-semibold text-zinc-200 hover:text-white tactile-btn text-left min-w-0" data-auto-link="${l.id}">
        <span class="material-symbols-outlined text-[13px] shrink-0">${l.icon}</span>
        <span class="truncate">${l.label}</span>
      </button>`).join('');
    host.querySelectorAll('[data-auto-link]').forEach(b =>
      b.addEventListener('click', () =>
        (AUTOMATE_LINKS.find(x => x.id === b.dataset.autoLink) || {}).go()));
  }

  /* The PLAN IN PROGRESS card + THE RECENT PLANS list. The in-progress
   * plan says where it stopped; the history below lists every automation
   * that was opened (newest first), each one RESUMABLE at the page it
   * stopped on. A closed automation is therefore never lost - the exact
   * complaint this panel exists to answer. */
  function refreshAutomatePlanCard() {
    const card = document.getElementById('automate-plan-card');
    const saved = planLoadSaved();
    if (!card) return;
    if (!saved) { card.classList.add('hidden'); }
    else {
      card.classList.remove('hidden');
      const total = (saved.pages || []).length;
      const cursor = saved.cursor || 0;
      const ran = (saved.results || []).filter(r => r.ok === true).length;
      const bad = (saved.results || []).filter(r => r.ok === false).length;
      const title = ((saved.pages || [])[cursor] || {}).title || '—';
      document.getElementById('automate-plan-at').textContent =
        `page ${Math.min(cursor + 1, total)} of ${total}`;
      document.getElementById('automate-plan-line').innerHTML =
        `Stopped at <span class="text-amber-200">${escapeHtml(title)}</span> · ${ran} step(s) ran`
        + (bad ? `, <span class="text-red-300">${bad} failed</span>` : '')
        + ' · it survived the runner closing.';
    }
    // The archive rows.
    const host = document.getElementById('automate-plan-history');
    const countEl = document.getElementById('automate-plan-hist-count');
    if (!host) return;
    const list = (typeof planHistoryAll === 'function') ? planHistoryAll() : [];
    if (countEl) countEl.textContent = String(list.length);
    if (!list.length) {
      host.innerHTML = '<div class="font-mono text-[9.5px] text-zinc-600">No plans yet. RUN A PLAN starts one; it lands here automatically.</div>';
      return;
    }
    host.innerHTML = list.slice(0, 8).map(e => {
      const when = new Date(e.ts || Date.now());
      const stamp = `${String(when.getMonth() + 1).padStart(2, '0')}.${String(when.getDate()).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
      const done = e.done || 0, failed = e.failed || 0;
      const tone = failed ? 'text-red-300' : (e.cursor || 0) >= (e.pages || 1) ? 'text-emerald-300' : 'text-amber-300';
      const state = failed ? `${failed} failed`
        : (e.cursor || 0) >= (e.pages || 1) ? 'finished' : `at page ${(e.cursor || 0) + 1}/${e.pages || '?'}`;
      return `<div class="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.06]">
        <button class="flex-1 min-w-0 text-left flex flex-col" data-plan-hist-resume="${e.ts}" title="Reopen this plan where it stopped">
          <span class="font-mono text-[10px] text-zinc-200 hover:text-white truncate">${escapeHtml(e.title || 'plan')}</span>
          <span class="font-mono text-[8.5px] ${tone}">${stamp} · ${state} · ${done} step(s) ran</span>
        </button>
        <button class="px-2 py-1 rounded-full bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 font-mono text-[8.5px] font-bold text-amber-200 tactile-btn shrink-0" data-plan-hist-resume="${e.ts}">RESUME</button>
        <button class="w-5 h-5 rounded-md hover:bg-red-500/25 text-zinc-500 hover:text-red-300 flex items-center justify-center tactile-btn shrink-0" data-plan-hist-del="${e.ts}" title="Forget this plan">
          <span class="material-symbols-outlined text-[12px]">close</span></button>
      </div>`;
    }).join('');
  }

  /* ===================================================================== *
   * (2026.12.23-7) WHAT CHANGED THIS ROUND - the operator's demand,
   * verbatim: "make sure that the new changes is shown from the
   * automation". The step chips say WHAT RAN; this card says WHAT IS
   * DIFFERENT NOW: every asset the round touched (and how), every file
   * it wrote, the questions it asked - grouped, honest, copyable, in
   * the AUTOMATE surface where the automation lives.
   *
   * THE REPORT SHAPE this aggregates (read from the real doors, not
   * invented - studio/storage/sessions.py session_round_report, 48's
   * planStatusJson, 48b's recovery cache):
   *   steps[] { op, step|title, state(done|failed|read|not run),
   *             detail, ts?, ms?, target? }
   *   - write steps that succeeded carry their assets as changed[]
   *     { asset, track, head, status, clips?, sequences? } in the
   *     recorded report (48 maps changes[].name -> asset), or as
   *     changes[] { name, track, head, status } in a report reconstructed
   *     from the ledger - BOTH spellings are handled;
   *   - export steps name their written files only inside detail
   *     ("exported <path>; <path> (+K more)[; skipped: ...]" for the
   *     classic door, "exported N file(s) of M asset(s) to <root> as
   *     '<layout>'" for the layout door) - parsed as written, never
   *     invented;
   *   - answers ride report.answers[] { question, answer, relay } and
   *     the round record's own answers[] - the same shape;
   *   - the round record itself carries counts {done, failed, answers},
   *     status, wallMs, partial, reportSource.
   * ===================================================================== */

  /* ===== (2026.12.23-7) T6 PURE BLOCK START - scripts/t6_acceptance.js
   *      lifts this block out of the file verbatim and drives it with
   *      no DOM and no studio globals, so the honest-output rules are
   *      TESTED, not promised. Keep it DOM-free and dependency-free.
   *      (2026.12.23-6's law applies inside: every field Array.isArray-
   *      guarded - a truthy non-array crashed the ledger once.) ===== */
  (function () {
    const WC_READ_OPS = new Set(['find', 'query', 'inspect', 'validate',
      'snapshot', 'context', 'errors', 'size', 'lint', 'world.validate',
      'selfcheck', 'coverage', 'audit', 'revisions', 'report']);
    const WC_STOP_OPS = new Set(['ask_human', 'relay', 'prompt', 'role',
      'restyle', 'fixbatch', 'stage', 'note']);
    const WC_FILE_RE = /\.([a-z0-9]+)$/i;

    function wcA(v) { return Array.isArray(v) ? v : []; }
    function wcS(v) { return (v === null || v === undefined) ? '' : String(v); }

    /** done | failed | read | notrun - from the report row's own state
     *  string, else from ok (a planState-shaped row carries no state). */
    function wcStateOf(r) {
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

    /** The written files an export step's detail names - the one place
     *  the report states them. The classic door lists up to five paths
     *  then "( +K more)"; the layout door names the folder and count
     *  only. Parsed as written; nothing is invented. */
    function wcFilesFromExport(detail, fileMap) {
      const d = wcS(detail);
      const m = /^exported\s+(.+)$/.exec(d);
      if (!m) return 0;
      const rest = m[1];
      let more = 0;
      const lay = /^(\d+)\s+file\(s\)\s+of\s+(\d+)\s+asset\(s\)\s+to\s+(.+?)\s+as\s+['"]([^'"]+)['"]/.exec(rest);
      if (lay) {
        const k = 'layout:' + lay[3] + ':' + lay[4];
        if (!fileMap.has(k)) fileMap.set(k, {
          path: lay[3], fmt: 'layout ' + lay[4],
          note: lay[1] + ' file(s) written - the report names the folder, not each file',
        });
        return 0;
      }
      let stopped = false;
      rest.split(/;\s*/).forEach(partRaw => {
        if (stopped) return;
        let part = partRaw.trim();
        if (!part) return;
        if (/^skipped:/i.test(part)) { stopped = true; return; }
        const moreM = /\(\+\s*(\d+)\s*more\)$/i.exec(part);
        if (moreM) {
          part = part.slice(0, moreM.index).trim();
          more += Number(moreM[1]) || 0;
        }
        if (!part || !WC_FILE_RE.test(part)) return;
        if (!fileMap.has(part)) {
          const ext = (WC_FILE_RE.exec(part) || [])[1] || '';
          const fmt = /_report\.txt$/i.test(part) ? 'report'
            : /\.boxmodel\.json$/i.test(part) ? 'boxmodel'
            : ext.toLowerCase();
          fileMap.set(part, { path: part, fmt, note: '' });
        }
      });
      return more;
    }

    /** The honest one-pass aggregation of one round report. Always
     *  returns a summary object; never throws; a report that cannot be
     *  read honestly says so via .ok=false + .unavailable. */
    window.summarizeRoundChanges = function (report, ctx) {
      const c = (ctx && typeof ctx === 'object' && !Array.isArray(ctx)) ? ctx : {};
      const out = {
        ok: true, unavailable: '', partial: false, reads: 0,
        roundNumber: null, status: wcS(c.status) || '',
        stepsRan: 0, stepsFailed: 0, moreFiles: 0,
        assets: [], files: [], folders: [], answers: [],
        emptyReason: '',
      };
      if (!report || typeof report !== 'object' || Array.isArray(report)) {
        out.ok = false;
        out.unavailable = 'the round report is not a JSON object - nothing can be shown honestly';
        return out;
      }
      out.partial = !!report.partial;
      out.roundNumber = (c.number != null && c.number !== undefined) ? c.number
        : (typeof report.round === 'number' ? report.round : null);
      const steps = report.steps;
      if (!Array.isArray(steps)) {
        // (2026.12.23-6 law) a truthy non-array here must never crash
        // the card - it answers with the honest line instead.
        out.ok = false;
        out.unavailable = (steps === undefined || steps === null)
          ? 'no steps list rode this report'
          : 'this report\'s steps came back as ' + typeof steps + ', not a list';
        return out;
      }
      const assetMap = new Map();   // name-lower -> {name, track, ops:Map, failed}
      const fileMap = new Map();    // path -> {path, fmt, note}
      const folders = [];
      let ran = 0, failed = 0, reads = 0;

      const addAsset = (name, track, op, isFailed) => {
        const nm = wcS(name).trim();
        if (!nm) return;
        const k = nm.toLowerCase();
        let a = assetMap.get(k);
        if (!a) { a = { name: nm, track: wcS(track || '').trim(), ops: new Map(), failed: 0 }; assetMap.set(k, a); }
        if (!a.track && track) a.track = wcS(track || '').trim();
        if (op) a.ops.set(op, (a.ops.get(op) || 0) + 1);
        if (isFailed) a.failed += 1;
      };
      const namesFromTarget = t => wcS(t)
        .split(/[,;]\s*|\s*\u2026\s*/).map(s => s.trim()).filter(Boolean);

      steps.forEach(raw => {
        if (!raw || typeof raw !== 'object') return;   // a malformed row is skipped, never fatal
        const op = wcS(raw.op).trim().toLowerCase();
        let st = wcStateOf(raw);
        if (st === 'done' && WC_READ_OPS.has(op)) st = 'read';
        if (st === 'failed') failed += 1;
        else if (st === 'done' || st === 'read') { ran += 1; if (st === 'read') reads += 1; }
        if (st === 'done') {
          // the step's own change list - both spellings (changed/changes)
          const chs = Array.isArray(raw.changed) ? raw.changed
            : (Array.isArray(raw.changes) ? raw.changes : []);
          chs.forEach(ch => {
            if (!ch || typeof ch !== 'object') return;
            addAsset(ch.asset || ch.name, ch.track, op, false);
          });
          const det = wcS(raw.detail);
          if (op === 'export') out.moreFiles += wcFilesFromExport(det, fileMap);
          if (op === 'folder' && !chs.length) {
            const fm = /^folder\s+['"](.+?)['"]\s+ready/.exec(det);
            const pth = fm ? fm[1] : wcS(raw.target).trim();
            if (pth && !folders.includes(pth)) folders.push(pth);
          }
          if (op === 'move_folder' && !chs.length) {
            const fm = /^folder\s+['"](.+?)['"]\s*->\s*['"](.+?)['"]/.exec(det);
            if (fm) folders.push(fm[1] + ' -> ' + fm[2]);
          }
          if (op === 'delete' && !chs.length) {
            // deleted assets are gone from the library, so no change
            // list rides the row - their NAMES are the detail's own list
            const dm = /^deleted\s+\d+\s+asset\(s\):\s*(.+?)\s*\(one ctrl\+z/.exec(det);
            const names = dm ? dm[1].split(/,\s*/) : namesFromTarget(raw.target);
            names.forEach(nm => addAsset(nm, '', 'delete', false));
          }
        } else if (st === 'failed') {
          // a failed write still names its victims when the report says
          // who it was aimed at - red name + the failure count.
          if (raw.target && !WC_READ_OPS.has(op) && !WC_STOP_OPS.has(op)) {
            namesFromTarget(raw.target).forEach(nm => addAsset(nm, '', op, true));
          }
        }
      });

      out.assets = [...assetMap.values()].map(a => ({
        name: a.name, track: a.track, failed: a.failed,
        opsText: [...a.ops.entries()]
          .map(([o, n]) => o + (n > 1 ? ' \u00d7' + n : '')).join(', '),
      }));
      out.files = [...fileMap.values()];
      out.folders = folders;
      let ans = wcA(report.answers);
      if (!ans.length && Array.isArray(c.answers)) ans = wcA(c.answers);
      out.answers = ans.filter(a => a && typeof a === 'object').map(a => ({
        question: wcS(a.question || a.title), answer: wcS(a.answer), relay: !!a.relay,
      }));
      const cnt = (c.counts && typeof c.counts === 'object' && !Array.isArray(c.counts))
        ? c.counts : null;
      out.stepsRan = (cnt && typeof cnt.done === 'number') ? cnt.done : ran;
      out.stepsFailed = (cnt && typeof cnt.failed === 'number') ? cnt.failed : failed;
      out.reads = reads;
      if (!out.assets.length && !out.files.length && !out.folders.length) {
        out.emptyReason = (out.stepsRan || out.stepsFailed)
          ? 'This round changed no assets'
          : 'This round recorded no steps that changed anything';
      }
      return out;
    };

    /** The fenced plain-text summary for the clipboard - the operator's
     *  one copyable answer to "what changed". */
    window.buildWhatChangedCopyText = function (sum, label) {
      const s = (sum && typeof sum === 'object') ? sum : { ok: false, unavailable: 'no summary' };
      const head = wcS(label) || (s.roundNumber != null ? 'Round ' + s.roundNumber : 'This round');
      const L = [];
      L.push(head + ' \u2014 ran ' + (s.stepsRan || 0) + ' step(s)'
        + (s.stepsFailed ? ', ' + s.stepsFailed + ' failed' : '') + '.');
      if (!s.ok) {
        L.push('report unavailable: ' + (s.unavailable || 'the report could not be read'));
        return '```\n' + L.join('\n') + '\n```';
      }
      if (s.assets.length) {
        L.push('Assets (' + s.assets.length + '): '
          + s.assets.map(a => a.name + (a.track ? ' [' + a.track + ']' : '')
            + (a.opsText ? ' (' + a.opsText + (a.failed ? ', ' + a.failed + ' FAILED' : '') + ')' : '')).join(', '));
      }
      if (s.files.length) {
        L.push('Files (' + s.files.length + (s.moreFiles ? '+' + s.moreFiles + ' more' : '') + '): '
          + s.files.map(f => f.path + (f.fmt ? ' (' + f.fmt + ')' : '')).join(', '));
      }
      if (s.folders.length) L.push('Folders: ' + s.folders.join(', '));
      if (s.answers.length) {
        L.push('Answers (' + s.answers.length + '): '
          + s.answers.map(a => (a.relay ? '[relay] ' : '') + a.question + ' -> ' + a.answer).join(', '));
      }
      if (!s.assets.length && !s.files.length && !s.folders.length && !s.answers.length) {
        L.push(s.emptyReason || 'This round changed no assets.');
      }
      if (s.partial) {
        L.push('(this round\'s report was reconstructed - some detail may be missing)');
      }
      return '```\n' + L.join('\n') + '\n```';
    };
  })();
  /* ===== (2026.12.23-7) T6 PURE BLOCK END ===== */

  /* ------------------------------------------------------------------ *
   * (2026.12.23-7) THE CARD'S DOM SIDE. Everything below reads globals
   * owned by files that load LATER in the chain (48b's recovery cache,
   * 91's activeSession / sessionsApi) - always through typeof guards,
   * the 2026.12.23-6 law. The data doors, in order of honesty:
   *   1. activeSession.rounds[n].report - the session payload 91 keeps
   *      in memory (no second fetch; sessionsLoadActive refreshes it
   *      when the round is recorded and when a session is opened);
   *   2. 48b's planLedgerRecovered cache - the round_report door's
   *      result, shared read/write so the rail and this card fly ONE
   *      recovery, never two;
   *   3. sessionsApi('round_report', ...) - the same call 48b uses,
   *      fired only when 1 and 2 have nothing, and cached back into 2.
   * ------------------------------------------------------------------ */
  let wcShown = { key: '', summary: null, label: '' };  // last painted state (the copy button reads this)
  let wcFix = null;   // (2026.12.23-8) {sessionId, number, report} - the data the FIX WITH AI button hands to 124
  let wcPinned = null;                                  // a round number pinned by the card's own chips
  let wcPinnedSid = '';                                 // the session the pin belongs to
  let wcRailWatched = false;
  let wcSyncTimer = null;

  function wcErrMsg(err) {
    return String((err && err.message) || err || 'unknown error');
  }

  /** The session layer (91) loads AFTER this file: touching its `let`
   *  bindings before that throws a TDZ ReferenceError, and typeof cannot
   *  guard a TDZ binding - so the guard itself must try. Before the
   *  layer is up the card keeps its placeholder; the observers repaint
   *  it the moment 91's boot touches the DOM. */
  function wcGlobalsReady() {
    try { void activeSession; void planState; return true; } catch { return false; }
  }

  /** The one-flight round_report door, shared with 48b's cache. Reads
   *  the in-memory report first; only a round whose report was lost
   *  hits the API - exactly once, whichever surface asks first. */
  function wcReportForRound(sid, round) {
    const rep = round && round.report;
    if (rep && typeof rep === 'object' && !Array.isArray(rep)
        && Array.isArray(rep.steps) && rep.steps.length) {
      return { report: rep, partial: !!round.partial, source: 'db' };
    }
    try {
      if (typeof planLedgerRecovered !== 'undefined' && planLedgerRecovered
          && typeof planLedgerRecovered.has === 'function') {
        const key = String(sid) + '#' + (round && round.number);
        if (planLedgerRecovered.has(key)) {
          const got = planLedgerRecovered.get(key);
          if (got && got.report) {
            return { report: got.report, partial: !!got.partial, source: got.source || 'recovered', recovered: true };
          }
          if (got === null) return { pending: true };   // 48b's own fetch is already in flight
          if (got && got.missing) {
            return { missing: true, error: wcS(got.error) };
          }
        } else if (typeof sessionsApi === 'function') {
          // claim the pending slot 48b uses, so the rail and the card
          // share ONE recovery flight; the result is cached back for it.
          planLedgerRecovered.set(key, null);
          sessionsApi('round_report', { sessionId: sid, number: round && round.number })
            .then(res => {
              const good = res && res.ok && res.round && res.round.report
                && Array.isArray(res.round.report.steps) && res.round.report.steps.length;
              planLedgerRecovered.set(key, good ? {
                report: res.round.report,
                partial: !!(res.round.partial || res.round.report.partial),
                source: res.round.reportSource || '',
                recovered: true,
              } : { missing: true, error: (res && res.error) || '' });
              syncWhatChangedCard();
              if (typeof planLedgerRender === 'function') { try { planLedgerRender(); } catch {} }
            })
            .catch(err => {
              planLedgerRecovered.set(key, { missing: true, error: wcErrMsg(err) });
              syncWhatChangedCard();
            });
          return { pending: true };
        }
      }
    } catch { /* the cache is a nicety - the missing line below is honest */ }
    return { missing: true };
  }

  /** What the card should show RIGHT NOW. Finished data only: during a
   *  live run the session's current round sits at status 'running', so
   *  the "latest finished round" is naturally the PREVIOUS one - the
   *  card never fights the runner's streaming ledger. */
  function wcResolveContext() {
    const S = (typeof activeSession !== 'undefined') ? activeSession : null;
    const ps = (typeof planState !== 'undefined') ? planState : null;
    const sid = String((S && S.id) || (ps && ps.sessionId) || '');
    const rounds = (S && Array.isArray(S.rounds)) ? S.rounds : [];
    const finished = rounds.filter(r => r && r.status !== 'running');
    if (sid && finished.length) {
      if (wcPinnedSid !== sid) { wcPinned = null; wcPinnedSid = sid; }
      const pinnedRound = (wcPinned != null)
        ? finished.find(r => r.number === wcPinned) : null;
      const picked = pinnedRound || finished[finished.length - 1];
      return { kind: 'round', sid, round: picked, session: S, planState: ps };
    }
    if (sid) {
      return { kind: 'noroundyet', sid, session: S, planState: ps };
    }
    // a finished plan that ran WITHOUT a session still deserves its
    // changes - its rows are in memory (planState.results), already
    // shaped the same way the report is.
    if (ps && !ps._sessionViewOnly && !ps.sessionId
        && !(typeof planRunning !== 'undefined' && planRunning)
        && Array.isArray(ps.pages) && ps.pages.length
        && ps.pages.filter(p => p && p.kind !== 'ask').length
        && ps.pages.filter(p => p && p.kind !== 'ask').every(p => p.ranAt)
        && Array.isArray(ps.results) && ps.results.length) {
      return { kind: 'planless', planState: ps };
    }
    return { kind: 'nothing', planState: ps };
  }

  /* -- the painters --------------------------------------------------- */

  function wcAssetRowHtml(a) {
    const red = a.failed > 0;
    return `
      <div class="flex items-baseline gap-1.5 min-w-0"${red ? ` title="an op that aimed at this asset failed - the exact error is on its step row in the runner's ledger"` : ''}>
        <span class="font-mono text-[9.5px] font-semibold ${red ? 'text-red-300' : 'text-zinc-100'} truncate shrink-0 max-w-[120px]">${escapeHtml(a.name)}</span>
        ${a.track ? `<span class="font-mono text-[7.5px] text-zinc-600 shrink-0">${escapeHtml(a.track)}</span>` : ''}
        <span class="font-mono text-[9px] ${red ? 'text-red-200/70' : 'text-zinc-400'} truncate flex-1 min-w-0">${escapeHtml(a.opsText || '(op not recorded)')}</span>
        ${red ? `<span class="font-mono text-[8px] text-red-300 shrink-0">${a.failed} FAILED</span>` : ''}
      </div>`;
  }

  function wcGroupsHtml(sum) {
    // an unreadable report renders its HONEST line, never a pretend-empty
    if (!sum || !sum.ok) {
      return `
        <div class="px-2 py-1.5 rounded-xl bg-red-400/[0.06] border border-red-400/20 font-mono text-[9px] text-red-200/90 leading-snug break-words">
          report unavailable: ${escapeHtml(String((sum && sum.unavailable) || 'the round report could not be read'))}</div>`;
    }
    const parts = [];
    if (sum.assets.length) {
      parts.push(`
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="font-mono text-[8px] font-bold text-zinc-500 uppercase tracking-wider shrink-0">Assets</span>
          <span class="font-mono text-[8px] px-1.5 rounded-full bg-white/[0.07] border border-white/10 text-zinc-300 shrink-0">${sum.assets.length}</span>
          <span class="font-mono text-[8px] text-zinc-600 truncate">touched, with the ops that hit them</span>
        </div>
        <div class="recessed-well rounded-xl px-2 py-1.5 flex flex-col gap-0.5 max-h-44 overflow-y-auto">
          ${sum.assets.map(wcAssetRowHtml).join('')}
        </div>`);
    }
    if (sum.files.length) {
      parts.push(`
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="font-mono text-[8px] font-bold text-zinc-500 uppercase tracking-wider shrink-0">Files</span>
          <span class="font-mono text-[8px] px-1.5 rounded-full bg-white/[0.07] border border-white/10 text-zinc-300 shrink-0">${sum.files.length}${sum.moreFiles ? '+' : ''}</span>
          <span class="font-mono text-[8px] text-zinc-600 truncate">written by export step(s)${sum.moreFiles ? ' \u00b7 ' + sum.moreFiles + ' more in the step detail' : ''}</span>
        </div>
        <div class="recessed-well rounded-xl px-2 py-1.5 flex flex-col gap-0.5 max-h-32 overflow-y-auto">
          ${sum.files.map(f => `
            <div class="flex items-baseline gap-1.5 min-w-0" title="${escapeHtml(f.path)}">
              <span class="font-mono text-[9px] text-sky-200 truncate flex-1 min-w-0">${escapeHtml(f.path)}</span>
              ${f.fmt ? `<span class="font-mono text-[7.5px] px-1 rounded-full bg-sky-400/10 border border-sky-400/25 text-sky-300 shrink-0">${escapeHtml(f.fmt)}</span>` : ''}
              ${f.note ? `<span class="font-mono text-[7.5px] text-zinc-600 shrink-0">${escapeHtml(f.note)}</span>` : ''}
            </div>`).join('')}
        </div>`);
    }
    if (sum.folders.length) {
      parts.push(`
        <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
          <span class="font-mono text-[8px] font-bold text-zinc-500 uppercase tracking-wider shrink-0">Folders</span>
          ${sum.folders.map(f => `<span class="font-mono text-[8.5px] text-zinc-300 truncate">${escapeHtml(f)}</span>`).join('<span class="text-zinc-700">\u00b7</span>')}
        </div>`);
    }
    if (sum.answers.length) {
      parts.push(`
        <div class="flex flex-col gap-0.5 min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-[8px] font-bold text-zinc-500 uppercase tracking-wider shrink-0">Answers</span>
            <span class="font-mono text-[8px] px-1.5 rounded-full bg-white/[0.07] border border-white/10 text-zinc-300 shrink-0">${sum.answers.length}</span>
            <span class="font-mono text-[8px] text-zinc-600 truncate">ask_human question(s) answered this round</span>
          </div>
          ${sum.answers.slice(0, 2).map(a => `
            <div class="font-mono text-[8.5px] text-zinc-500 leading-snug truncate" title="${escapeHtml(a.question)}">
              ${a.relay ? '<span class="text-sky-300/80">[relay]</span> ' : ''}${escapeHtml(a.question.slice(0, 72))}
              <span class="text-zinc-300">-> ${escapeHtml(a.answer.slice(0, 72))}</span></div>`).join('')}
        </div>`);
    }
    if (!parts.length) {
      // a round that touched nothing SAYS SO - never a blank card.
      parts.push(`
        <div class="px-2 py-1.5 rounded-xl bg-black/25 border border-white/[0.06] font-mono text-[9px] text-zinc-500 leading-snug">
          ${escapeHtml(sum.emptyReason || 'This round changed no assets')}
          ${(sum.stepsRan || sum.stepsFailed) ? `\u00b7 ${sum.stepsRan} step(s) ran${sum.stepsFailed ? ', ' + sum.stepsFailed + ' failed' : ''}${sum.reads ? ' \u00b7 ' + sum.reads + ' read/report only' : ''}` : ''}
        </div>`);
    }
    return parts.join('');
  }

  function wcMetaLineHtml(sum, meta) {
    const bits = [];
    bits.push(`${sum.stepsRan} step(s) ran`);
    if (sum.stepsFailed) bits.push(`<span class="text-red-300">${sum.stepsFailed} failed</span>`);
    if (meta.wall) bits.push(escapeHtml(meta.wall));
    if (sum.partial || meta.recovered) {
      bits.push(`<span class="text-amber-200">report ${meta.source === 'ledger' ? 'reconstructed from the ledger' : meta.recovered ? 're-fetched' : 'partial'}</span>`);
    }
    return `<div class="font-mono text-[8.5px] text-zinc-500 leading-snug">${bits.join(' \u00b7 ')}</div>`;
  }

  function wcPaintRoundsRow(host, ctx, pickedN) {
    const roundsRow = document.getElementById('automate-changes-rounds');
    if (!roundsRow) return;
    const S = ctx.session;
    const finished = (S && Array.isArray(S.rounds)) ? S.rounds.filter(r => r && r.status !== 'running') : [];
    if (!finished.length) { roundsRow.innerHTML = ''; return; }
    const chips = finished.slice(-8).reverse().map(r => {
      const on = r.number === pickedN;
      return `<button data-wc-pin="${r.number}" class="px-1.5 py-0.5 rounded-full font-mono text-[8px] font-bold border tactile-btn shrink-0 ${on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-400 border-white/[0.1] hover:bg-white/[0.12]'}" title="Show this round's changes in the card">R${r.number}</button>`;
    }).join('');
    const latestOn = wcPinned == null;
    roundsRow.innerHTML = `
      <button data-wc-pin="latest" class="px-1.5 py-0.5 rounded-full font-mono text-[8px] font-bold border tactile-btn shrink-0 ${latestOn ? 'bg-emerald-400/15 text-emerald-200 border-emerald-400/30' : 'bg-white/[0.05] text-zinc-400 border-white/[0.1] hover:bg-white/[0.12]'}" title="Always show the newest finished round">LATEST</button>
      ${chips}`;
    (roundsRow.querySelectorAll('[data-wc-pin]') || []).forEach(b =>
      b.addEventListener('click', () => {
        wcPinned = b.dataset.wcPin === 'latest' ? null : Number(b.dataset.wcPin);
        syncWhatChangedCard(true);
      }));
    void host;
  }

  function wcPaintRoundLine(sum, label) {
    const line = document.getElementById('automate-round-line');
    if (!line) return;
    if (!sum) { line.classList.add('hidden'); return; }
    const n = (sum.roundNumber != null) ? 'ROUND ' + sum.roundNumber + ' \u00b7 ' : '';
    line.textContent = n + sum.assets.length + ' asset(s) changed \u00b7 '
      + sum.files.length + (sum.moreFiles ? '+' + sum.moreFiles : '') + ' file(s) written';
    line.title = label + ' - click to open the WHAT CHANGED card';
    line.classList.remove('hidden');
  }

  /** (2026.12.23-8) THE FIX WITH AI BUTTON's visibility - painted from
   *  the DATA, never from a hunch: the button shows when the shown
   *  round has a report whose own steps carry at least one real failed
   *  row, counted by 124's pure counter (window.countFailedSteps). No
   *  report (the honest "unavailable" card) means no button - without
   *  the error rows there is nothing honest to compile. 124 not in the
   *  room yet also means no button: a dead button is worse than none
   *  (124's own boot repaint re-decides this the moment it loads). */
  function wcPaintFixButton(fix) {
    wcFix = fix || null;
    const btn = document.getElementById('automate-changes-fix');
    if (!btn) return;
    let show = false;
    if (wcFix && typeof window.openRoundFixAI === 'function'
        && typeof window.countFailedSteps === 'function') {
      try { show = window.countFailedSteps(wcFix.report) > 0; } catch { show = false; }
    }
    btn.classList.toggle('hidden', !show);
  }

  function wcPaintUnavailable(host, msg) {
    host.innerHTML = `
      <div class="px-2 py-1.5 rounded-xl bg-red-400/[0.06] border border-red-400/20 font-mono text-[9px] text-red-200/90 leading-snug break-words">
        report unavailable: ${escapeHtml(String(msg || 'the round report could not be read'))}</div>`;
  }

  function wcPaintPending(host, why) {
    host.innerHTML = `
      <div class="px-2 py-1.5 rounded-xl bg-amber-400/[0.05] border border-amber-400/20 font-mono text-[9px] text-amber-200/80 leading-snug">
        ${escapeHtml(String(why || 'recovering this round\'s report from the server\u2026'))}</div>`;
  }

  /** THE SYNC. Change-detected: repaints only when the round/session it
   *  would show actually changed, so the cheap calls that arrive on
   *  every ledger paint cost nothing. force=true repaints anyway. */
  function syncWhatChangedCard(force) {
    const host = document.getElementById('automate-changes-body');
    if (!host) return;
    // the runner's rail repaints (48b's recovery landings included) -
    // watched lazily: the rail is born with the first runner open.
    if (!wcRailWatched && typeof MutationObserver === 'function') {
      const rail = document.getElementById('plan-rail');
      if (rail) {
        wcRailWatched = true;
        new MutationObserver(wcScheduleSync).observe(rail, { childList: true, subtree: true });
      }
    }
    let ctx;
    try { ctx = wcResolveContext(); }
    catch (err) {
      if (!wcGlobalsReady()) return;               // 91 not loaded yet: keep the placeholder
      const msg = 'the round data could not be read: ' + wcErrMsg(err);
      if (wcShown.key === 'err|' + msg) return;     // already said so - no repaint loop
      wcShown = { key: 'err|' + msg, summary: null, label: '' };
      wcPaintUnavailable(host, msg);
      wcPaintFixButton(null);
      return;
    }
    if (!ctx) return;
    try {
      if (ctx.kind === 'nothing') {
        host.innerHTML = `
          <div class="px-2 py-1.5 rounded-xl bg-black/25 border border-white/[0.06] font-mono text-[9px] text-zinc-500 leading-snug">
            No finished round to show yet. A round that finishes lands its changes here - assets, files, answers - and the runner's ledger keeps the live steps while it runs.</div>`;
        wcShown = { key: 'nothing', summary: null, label: '' };
        wcPaintRoundLine(null, '');
        wcPaintFixButton(null);
        const roundsRow = document.getElementById('automate-changes-rounds');
        if (roundsRow) roundsRow.innerHTML = '';
        const tag = document.getElementById('automate-changes-tag');
        if (tag) tag.textContent = '\u2014';
        return;
      }
      if (ctx.kind === 'noroundyet') {
        const runningN = (ctx.planState && ctx.planState.sessionId === ctx.sid
          && !ctx.planState._sessionViewOnly) ? (ctx.planState.roundNumber || 0) : 0;
        host.innerHTML = `
          <div class="px-2 py-1.5 rounded-xl bg-black/25 border border-white/[0.06] font-mono text-[9px] text-zinc-500 leading-snug">
            ${runningN ? 'Round ' + runningN + ' is running now - its changes appear here when it finishes.' : 'This session has no finished round yet.'}
            The runner's ledger on the left streams every step as it lands.</div>`;
        wcShown = { key: 'noroundyet:' + ctx.sid + ':' + runningN, summary: null, label: '' };
        wcPaintRoundLine(null, '');
        wcPaintFixButton(null);
        const roundsRow = document.getElementById('automate-changes-rounds');
        if (roundsRow) roundsRow.innerHTML = '';
        const tag = document.getElementById('automate-changes-tag');
        if (tag) tag.textContent = (ctx.session && ctx.session.title) ? String(ctx.session.title).slice(0, 40) : ctx.sid.slice(0, 40);
        return;
      }
      if (ctx.kind === 'planless') {
        const ps = ctx.planState;
        const key = 'planless:' + (ps.taskGroupId || '')
          + ':' + planArr(ps.results).length + ':' + planArr(ps.answers).length;
        if (!force && wcShown.key === key) return;
        const rep = { steps: planArr(ps.results), answers: planArr(ps.answers) };
        const sum = window.summarizeRoundChanges(rep, {});
        const label = 'This plan (no session)';
        wcShown = { key, summary: sum, label };
        host.innerHTML = wcGroupsHtml(sum);
        wcPaintRoundLine(sum, label);
        // (2026.12.23-8) a finished plan without a session can still
        // have failures - the fix door takes its rows the same way.
        wcPaintFixButton({ sessionId: '', number: null, report: rep });
        const tag = document.getElementById('automate-changes-tag');
        if (tag) tag.textContent = 'plan \u00b7 not recorded as a round';
        const roundsRow = document.getElementById('automate-changes-rounds');
        if (roundsRow) roundsRow.innerHTML = '';
        return;
      }
      // ctx.kind === 'round'
      const r = ctx.round;
      const got = wcReportForRound(ctx.sid, r);
      // the key carries the PAINT MODE too: a painted pending/missing/
      // error state must compare equal on the next sync, or every
      // observer tick would repaint it again forever.
      const mode = got.pending ? 'pending' : got.missing ? 'missing' : 'got';
      const key = ['round', ctx.sid, r.number, mode,
        mode === 'got' ? (((got.report && Array.isArray(got.report.steps)) ? got.report.steps.length : 0)
          + '|' + !!got.partial + '|' + (got.source || '')) : (got.error || ''),
        wcPinned].join('|');
      if (!force && wcShown.key === key) return;
      if (got.pending) {
        wcPaintPending(host);
        wcPaintRoundLine(null, '');
        wcPaintFixButton(null);
        wcShown = { key, summary: null, label: 'Round ' + r.number };
        return;
      }
      if (got.missing) {
        const c = r.counts || {};
        const why = got.error
          ? 'report unavailable: ' + got.error
          : `the report of round ${r.number} is missing and could not be recovered - the session remembers ${(c.done || 0)} step(s) ran${c.failed ? ', ' + c.failed + ' failed' : ''}, but not their rows.`;
        if (got.error) wcPaintUnavailable(host, got.error);
        else host.innerHTML = `
          <div class="px-2 py-1.5 rounded-xl bg-black/25 border border-white/[0.06] font-mono text-[9px] text-zinc-500 leading-snug">${escapeHtml(why)}</div>`;
        wcShown = { key, summary: null, label: 'Round ' + r.number };
        wcPaintRoundLine(null, '');
        // (2026.12.23-8) no report means no FIX WITH AI button even
        // when the counts remember failures: without the error rows
        // there is nothing honest to compile - the line above says why.
        wcPaintFixButton(null);
        wcPaintRoundsRow(host, ctx, r.number);
        const tag = document.getElementById('automate-changes-tag');
        if (tag) tag.textContent = (ctx.session && ctx.session.title) ? String(ctx.session.title).slice(0, 40) : ctx.sid.slice(0, 40);
        return;
      }
      const c = r.counts || {};
      const sum = window.summarizeRoundChanges(got.report, {
        number: r.number, status: r.status, counts: c, answers: r.answers,
      });
      const wall = (typeof r.wallMs === 'number' && typeof planLedgerFmtMs === 'function')
        ? 'wall ' + planLedgerFmtMs(r.wallMs) : '';
      const label = 'Round ' + r.number + ' of ' + ((ctx.session && ctx.session.title) || ctx.sid);
      wcShown = { key, summary: sum, label };
      host.innerHTML = wcMetaLineHtml(sum, { wall, recovered: !!got.recovered, source: got.source })
        + wcGroupsHtml(sum);
      wcPaintRoundLine(sum, label);
      // (2026.12.23-8) the card's round, report in hand - the FIX WITH
      // AI button's data is exactly what the card painted from.
      wcPaintFixButton({ sessionId: ctx.sid, number: r.number, report: got.report });
      wcPaintRoundsRow(host, ctx, r.number);
      const tag = document.getElementById('automate-changes-tag');
      if (tag) {
        const runningN = (ctx.planState && ctx.planState.sessionId === ctx.sid
          && !ctx.planState._sessionViewOnly) ? (ctx.planState.roundNumber || 0) : 0;
        tag.textContent = (runningN && runningN > r.number)
          ? 'round ' + runningN + ' is running \u00b7 showing round ' + r.number
          : ((ctx.session && ctx.session.title) ? String(ctx.session.title).slice(0, 40) : ctx.sid.slice(0, 40));
      }
    } catch (err) {
      if (!wcGlobalsReady()) return;               // 91 not loaded yet: keep the placeholder
      const msg = 'the card could not read the round data: ' + wcErrMsg(err);
      if (wcShown.key === 'err|' + msg) return;     // already said so - no repaint loop
      wcShown = { key: 'err|' + msg, summary: null, label: '' };
      wcPaintUnavailable(host, msg);
      wcPaintFixButton(null);
    }
  }

  function wcScheduleSync() {
    if (wcSyncTimer) return;
    wcSyncTimer = setTimeout(() => { wcSyncTimer = null; try { syncWhatChangedCard(); } catch {} }, 150);
  }

  /* -- VIEW CHANGES: the round's changes as a modal, from wherever the
   *    round is listed (the runner's rail chip now; the card's own
   *    chips above). Same painters, same doors. ----------------------- */

  function wcModalBodyHtml(sum, meta) {
    return `
      <div class="flex flex-col gap-1.5">
        ${wcMetaLineHtml(sum, meta)}
        ${wcGroupsHtml(sum)}
        <div class="flex items-center gap-1.5 mt-1">
          <button id="wc-modal-copy" class="px-3 py-1.5 rounded-full bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[10px] font-bold text-emerald-200 tactile-btn">COPY THE CHANGES</button>
          <span class="font-mono text-[9px] text-zinc-500">a fenced plain-text summary - every asset, file and answer</span>
        </div>
      </div>`;
  }

  function wcOpenRoundModal(sid, n) {
    const paint = (round, got) => {
      const sum = window.summarizeRoundChanges(got.report, {
        number: round.number, status: round.status, counts: round.counts, answers: round.answers,
      });
      const wall = (typeof round.wallMs === 'number' && typeof planLedgerFmtMs === 'function')
        ? 'wall ' + planLedgerFmtMs(round.wallMs) : '';
      const body = wcModalBodyHtml(sum, { wall, recovered: !!got.recovered, source: got.source });
      try {
        askInfo({
          title: `ROUND ${round.number} \u2014 what changed`,
          icon: 'fact_check', body, ok: 'CLOSE',
        });
      } catch { /* modal furniture offline - the card in the panel still shows it */ return; }
      const btn = document.getElementById('wc-modal-copy');
      if (btn) btn.addEventListener('click', async () => {
        try {
          const how = await copyTextRobust(window.buildWhatChangedCopyText(sum, 'Round ' + round.number));
          if (typeof copyResultToast === 'function') copyResultToast(how, 'CHANGES COPIED', 'Paste it to your AI or your notes - every asset, file and answer of the round.');
          else toast('CHANGES COPIED', 'The round\'s changes are on the clipboard.', 'ok');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      });
    };
    const missing = (why) => {
      try {
        askInfo({
          title: `ROUND ${n} \u2014 what changed`, icon: 'fact_check',
          body: `<div class="font-mono text-[10px] text-zinc-500 leading-snug">${escapeHtml(why)}</div>`, ok: 'CLOSE',
        });
      } catch {}
    };
    try {
      const S = (typeof activeSession !== 'undefined') ? activeSession : null;
      const fromOpen = S && S.id === sid && Array.isArray(S.rounds)
        ? S.rounds.find(x => x && x.number === n) : null;
      if (fromOpen) {
        const got = wcReportForRound(sid, fromOpen);
        if (got.pending) missing('recovering this round\'s report from the server - open it again in a moment.');
        else if (got.missing) missing('the report of this round is missing and could not be recovered.');
        else paint(fromOpen, got);
        return;
      }
      if (typeof sessionsApi !== 'function') { missing('the session layer is not loaded - the studio cannot read this round.'); return; }
      sessionsApi('get', { sessionId: sid }).then(res => {
        const round = res && res.ok && res.session && Array.isArray(res.session.rounds)
          ? res.session.rounds.find(x => x && x.number === n) : null;
        if (!round) { missing(`nothing is recorded under taskGroupId "${sid}" as round ${n}.`); return; }
        const got = wcReportForRound(sid, round);
        if (got.pending) missing('recovering this round\'s report from the server - open it again in a moment.');
        else if (got.missing) missing('the report of this round is missing and could not be recovered.');
        else paint(round, got);
      }).catch(err => missing('report unavailable: ' + wcErrMsg(err)));
    } catch (err) { missing('report unavailable: ' + wcErrMsg(err)); }
  }

  /* The rail chip 48b's guarded hook calls (ONE hook there, stamped):
   * a small CHANGES button on every session-round header in the runner's
   * left ledger - the affordance where the rounds are listed. */
  window.wcRailChangesChip = function (r) {
    try {
      const sid = String((typeof planState !== 'undefined' && planState && planState.sessionId)
        || (typeof activeSession !== 'undefined' && activeSession && activeSession.id) || '');
      if (!sid || !(r && r.number)) return '';
      return `<button data-wc-round="${Number(r.number)}" data-wc-sid="${escapeHtml(sid)}" class="px-1.5 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.16] border border-white/10 font-mono text-[7.5px] font-bold text-zinc-300 hover:text-white tactile-btn shrink-0" title="VIEW CHANGES - every asset, file and answer this round touched, one scannable card">CHANGES</button>`;
    } catch { return ''; }
  };

  /* The PROJECT VERSIONS card lived here once; it belongs to the PROJECT
   * UI - it sits next to the build stamp in the top bar now, where the
   * version it manages is announced. Nothing project-level stays in the
   * automate panel. */

  /* (2026.12.21-5) THE OVERVIEW ORDER. The AI-loop card (90) prepends
   * itself when its file parses and the sessions card (91) inserts
   * itself after it on DOMContentLoaded - both files load after this
   * one, so the overview stack would end up BELOW the cards that
   * arrive later. One guarded pass - at window load, when both inserts
   * have happened, and on every panel open - moves the overview
   * wrapper back to the top of the body. */
  function automateOverviewOrder() {
    const body = document.getElementById('automate-body');
    const wrap = document.getElementById('automate-overview-cards');
    if (!body || !wrap || wrap.parentNode !== body) return;
    if (body.firstChild === wrap) return;
    body.insertBefore(wrap, body.firstChild);
  }
  window.addEventListener('load', () => automateOverviewOrder());

  function setAutomateOpen(open) {
    automateOpen = open;
    automateDom();
    renderAutomateLinks();
    if (open) {
      refreshAutomatePlanCard();
      if (typeof refreshVcsHeaderPill === 'function') refreshVcsHeaderPill();
      // (2026.12.21-5) THE OVERVIEW CARDS: the totals strip, the action
      // catalogue and the exports doors re-read on every open, so the
      // numbers this surface is trusted for are never stale. Each is a
      // typeof-guarded call - the panel works with 58 absent too.
      if (typeof renderAutomateTotals === 'function') renderAutomateTotals();
      if (typeof renderAutomateOpsCatalogue === 'function') renderAutomateOpsCatalogue();
      if (typeof renderAutomateExportsCard === 'function') renderAutomateExportsCard();
      // (2026.12.23-7) THE WHAT CHANGED CARD refreshes on every open -
      // the operator's "make sure that the new changes is shown from the
      // automation" must never meet a stale card. The change-detected
      // sync costs nothing when nothing changed.
      syncWhatChangedCard();
      automateOverviewOrder();
    }
    // The slab now has four surfaces: CAD, AUTOMATE, SCENE, WORLD. Entering
    // AUTOMATE leaves the stage modes; the segmented control and the slab
    // title are repainted by the one painter that knows all four.
    if (open) {
      if (typeof sceneModeOn !== 'undefined' && sceneModeOn) setSceneMode(false);
      if (window.__worldModeOn) setWorldMode(false);
    }
    // The history summary refreshes every time the surface comes up, so
    // "what has run" is never a stale number.
    if (open && typeof renderAutoHistorySummary === 'function') renderAutoHistorySummary();
    const slab = document.getElementById('right-slab-content');
    slab.classList.toggle('automate-open', open);
    // The segmented control in the slab header and the top-rail key both
    // say which surface is live.
    const cad = document.getElementById('slab-mode-cad');
    const auto = document.getElementById('slab-mode-auto');
    if (cad && auto) {
      cad.classList.toggle('bg-white', !open);
      cad.classList.toggle('text-zinc-950', !open);
      cad.classList.toggle('text-zinc-400', open);
      auto.classList.toggle('bg-white', open);
      auto.classList.toggle('text-zinc-950', open);
      auto.classList.toggle('text-zinc-400', !open);
    }
    const btn = document.getElementById('automate-btn');
    if (btn) {
      btn.classList.toggle('bg-white', open);
      btn.classList.toggle('text-zinc-950', open);
      btn.classList.toggle('shadow-glow-white', open);
    }
    // The header stays put in both surfaces; only its words say which
    // one is live.
    // Last word: the four-surface painter, so the segmented control and
    // the header can never disagree with the stage modes. The rail and
    // the header's mode chip paint with it (2026.12.6-3) — toggling AUTO
    // left both one state behind, because nothing called the rail's own
    // painter from this path.
    if (window._paintSlabModeButtons) window._paintSlabModeButtons();
    if (window._paintModeRail) window._paintModeRail();
  }

  /* ------------------------------------------------------------------ *
   * Boot: build the surface, wire the toggles. The prompts shelf stays
   * a tab of the CAD engine (it is never moved), so the traditional
   * studio works with AUTOMATE closed, open or not yet discovered.
   * ------------------------------------------------------------------ */
  (function buildAutomatePanel() {
    automateDom();
    renderAutomateLinks();
    // (2026.12.23-7) THE FINISH HOOK, without a second poll loop: the
    // surfaces that change when a round lands (91's sessions card and
    // its activeSession reload, 58's totals, the runner's rail) all
    // repaint nodes under #automate-body / #plan-rail - one debounced
    // MutationObserver on each fires the change-detected sync, so the
    // card refreshes the moment a round is recorded and never fights
    // the ledger's live stream.
    if (typeof MutationObserver === 'function') {
      const wcBody = document.getElementById('automate-body');
      if (wcBody) new MutationObserver(wcScheduleSync)
        .observe(wcBody, { childList: true, subtree: true });
    }
    syncWhatChangedCard();
    // the rail chips (48b's one guarded hook) and any other surface
    // opening a round's changes: one delegated listener, no wiring in
    // the hardened files.
    document.addEventListener('click', ev => {
      const b = ev.target && ev.target.closest ? ev.target.closest('[data-wc-round]') : null;
      if (!b) return;
      try { if (ev.stopPropagation) ev.stopPropagation(); } catch {}
      wcOpenRoundModal(String(b.dataset.wcSid || ''), Number(b.dataset.wcRound) || 0);
    });
    const cad = document.getElementById('slab-mode-cad');
    const auto = document.getElementById('slab-mode-auto');
    // CAD leaves EVERY surface: automate, scene and world alike.
    if (cad) cad.addEventListener('click', () => {
      setAutomateOpen(false);
      if (typeof sceneModeOn !== 'undefined' && sceneModeOn) setSceneMode(false);
      if (window.__worldModeOn) setWorldMode(false);
    });
    if (auto) auto.addEventListener('click', () => setAutomateOpen(true));
  })();

  /* ------------------------------------------------------------------ *
   * The mode switcher: ONE home per feature (2026.12.15-2).
   * The dock's mode rail is GONE - it duplicated the header's mode chip,
   * the right slab's CAD/AUTO control and the A key, while the dock
   * needs its width for the playback rack. What survives here:
   *   - _paintModeRail: the one painter of "which surface is live" for
   *     the header chip and the slab segmented control;
   *   - the header mode chip's menu (the canonical switcher);
   *   - the A key.
   * ------------------------------------------------------------------ */
  (function buildModeRail() {
    window._paintModeRail = () => {
      // The world flag lives on window because 63-world-builder.js loads
      // after this file: its `let` binding does not exist yet when this
      // first paints.
      const worldOn = window.__worldModeOn === true;
      // (2026.12.6-3) THE HEADER'S MODE CHIP says which surface is live —
      // the console readout on the middle bar's right end. It paints with
      // the same truth the slab buttons paint, so the two can never
      // disagree.
      const chip = document.getElementById('header-mode-label');
      const chipIcon = document.querySelector('#header-mode-chip .material-symbols-outlined');
      if (chip) {
        if (worldOn) chip.textContent = 'WORLD';
        else if (sceneModeOn) chip.textContent = 'SCENE';
        else if (automateOpen) chip.textContent = 'AI';
        else chip.textContent = 'BUILD';
      }
      if (chipIcon) {
        chipIcon.textContent = worldOn ? 'deployed_code'
          : sceneModeOn ? 'theater_comedy'
          : automateOpen ? 'smart_toy' : 'view_in_ar';
      }
    };
    // (2026.12.6-3 → 2026.12.17-4) THE HEADER'S MODE CHIP IS GONE. The
    // operator's verdict on the bar's BUILD/SCENE/WORLD/AI switch was
    // plain: "what is this scenes toggle thing, world scene toggle on
    // the top bar? I've already told you that you shouldn't include
    // that." ONE home survives - the right slab's own CAD / AUTO /
    // SCENE / WORLD segmented toggle (wired below in this same file),
    // plus the A key and the command palette (Ctrl+K). _paintModeRail
    // still runs: the SLAB's segmented control and the caret labels
    // read it; nothing on the header does.
    window._paintModeRail();
    const fpsChip = document.getElementById('header-fps-chip');
    if (fpsChip && !fpsChip.dataset.wired) {
      fpsChip.dataset.wired = '1';
      fpsChip.addEventListener('click', () => {
        if (window.PROF) PROF.open();
      });
    }
    // The A key keeps the AI surface one keystroke away - the dock rail
    // is gone, the shortcut is not.
    window.addEventListener('keydown', e => {
      if (e.key.toLowerCase() === 'a' && !e.metaKey && !e.ctrlKey && !e.altKey
          && document.activeElement && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)
          && !document.querySelector('.find-modal:not(.hidden)')
          && !document.querySelector('#ask-modal:not(.hidden)')
          && !document.querySelector('#prompt-palette:not(.hidden)')) {
        setAutomateOpen(!automateOpen);
      }
    });
  })();

  /* Switching to any slab tab means you want the CAD surface, so the
   * toggle follows. The 'prompts' tab is a real tab now — it stays. */
  const _origSwitchRightTab = switchRightTab;
  switchRightTab = function (tab, silent) {
    // Any tab of the CAD engine means the CAD surface: leave AUTOMATE and
    // the two stage modes (whose panels dock in this same slab).
    if (automateOpen) setAutomateOpen(false);
    if (typeof sceneModeOn !== 'undefined' && sceneModeOn) setSceneMode(false);
    if (window.__worldModeOn) setWorldMode(false);
    return _origSwitchRightTab(tab, silent);
  };

  /* And the rail stays in step with scene mode however it is toggled. */
  const _origSceneForRail = setSceneMode;
  setSceneMode = function (on) {
    const r = _origSceneForRail(on);
    if (window._paintModeRail) window._paintModeRail();
    return r;
  };
