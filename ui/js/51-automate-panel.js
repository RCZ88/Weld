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
      <div class="flex items-center gap-2.5 px-4 pt-4 pb-3 border-b border-white/[0.08] min-w-0 shrink-0">
        <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 text-zinc-100 flex items-center justify-center shadow-inner shrink-0">
          <span class="material-symbols-outlined text-[15px]">bolt</span>
        </div>
        <div class="min-w-0">
          <h2 class="font-mono text-xs font-semibold text-white tracking-wide uppercase">AI ROUND TRIP</h2>
          <p class="font-mono text-[9.5px] text-zinc-400 tracking-wider">ROLES · PROMPTS · PLANS</p>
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

  /* The PROJECT VERSIONS card lived here once; it belongs to the PROJECT
   * UI - it sits next to the build stamp in the top bar now, where the
   * version it manages is announced. Nothing project-level stays in the
   * automate panel. */
  function setAutomateOpen(open) {
    automateOpen = open;
    automateDom();
    renderAutomateLinks();
    if (open) {
      refreshAutomatePlanCard();
      if (typeof refreshVcsHeaderPill === 'function') refreshVcsHeaderPill();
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
   * The mode rail: BUILD | SCENE | WORLD | AUTOMATE.
   * (2026.12.5-3) THE RAIL MOVED HOME. It used to inject itself into the
   * header's right cluster - where it joined VERSIONS, undo/redo/history,
   * PROMPTS, a second AUTOMATE pill, the ortho toggle, SETTINGS and
   * NEW_ASSET, and the header crushed the search bar at every width the
   * pile was not designed for. A mode switcher belongs where the work
   * is: the BOTTOM DOCK, leading the camera cluster. The separate
   * AUTOMATE pill it also added to the header is now the rail's fourth
   * segment - one rail, four modes, zero header crowding.
   * ------------------------------------------------------------------ */
  (function buildModeRail() {
    const host = document.getElementById('mode-rail-home');
    if (!host) return;
    host.innerHTML = `
      <button id="rail-build" class="px-3 py-1 rounded-full font-mono text-[11px] font-semibold text-zinc-950 bg-white tactile-btn" title="One asset, the whole workbench (default)">BUILD</button>
      <button id="rail-scene" class="px-3 py-1 rounded-full font-mono text-[11px] font-semibold text-zinc-300 hover:text-white tactile-btn" title="Several assets placed on one stage">SCENE</button>
      <button id="rail-world" class="px-3 py-1 rounded-full font-mono text-[11px] font-semibold text-zinc-300 hover:text-white tactile-btn" title="The block canvas: place the twelve forms by hand, or with the AI's world JSON">WORLD</button>
      <button id="automate-btn" class="px-3 py-1 rounded-full font-mono text-[11px] font-semibold text-zinc-300 hover:text-white tactile-btn" title="The AI round trip: roles, prompts, plans (A)">AUTO</button>`;

    window._paintModeRail = () => {
      const build = host.querySelector('#rail-build');
      const scene = host.querySelector('#rail-scene');
      const wbtn = host.querySelector('#rail-world');
      const abtn = host.querySelector('#automate-btn');
      // The world flag lives on window because 63-world-builder.js loads
      // after this file: its `let` binding does not exist yet when this
      // IIFE first paints the rail.
      const worldOn = window.__worldModeOn === true;
      const set = (el, on) => {
        el.classList.toggle('bg-white', on);
        el.classList.toggle('text-zinc-950', on);
        el.classList.toggle('text-zinc-300', !on);
      };
      set(build, !sceneModeOn && !worldOn && !automateOpen);
      set(scene, sceneModeOn);
      set(wbtn, worldOn);
      set(abtn, automateOpen);
      // (2026.12.6-3) THE HEADER'S MODE CHIP says which surface is live —
      // the console readout on the middle bar's right end. It paints with
      // the same truth the rail paints, so the two can never disagree.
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
    window._paintModeRail();
    host.querySelector('#rail-build').addEventListener('click', () => { setSceneMode(false); if (window.__worldModeOn) setWorldMode(false); setAutomateOpen(false); });
    host.querySelector('#rail-scene').addEventListener('click', () => { setSceneMode(true); setAutomateOpen(false); });
    host.querySelector('#rail-world').addEventListener('click', () => { setWorldMode(!window.__worldModeOn); setAutomateOpen(false); });

    // (2026.12.6-3) THE HEADER'S MODE CHIP is a real switch, not a dead
    // readout: it opens the mode menu (the same four surfaces the dock's
    // rail carries). The FPS chip beside it opens THE PROFILER.
    const modeChip = document.getElementById('header-mode-chip');
    if (modeChip && !modeChip.dataset.wired) {
      modeChip.dataset.wired = '1';
      modeChip.addEventListener('click', e => {
        const r = modeChip.getBoundingClientRect();
        const go = {
          BUILD: () => { setSceneMode(false); if (window.__worldModeOn) setWorldMode(false); setAutomateOpen(false); },
          SCENE: () => { setSceneMode(true); setAutomateOpen(false); },
          WORLD: () => { setWorldMode(true); setAutomateOpen(false); },
          AI: () => setAutomateOpen(true),
        };
        const worldOn = window.__worldModeOn === true;
        openCtxMenu(r.left, r.bottom + 8, [
          { label: (automateOpen || sceneModeOn || worldOn ? '' : '● ') + 'BUILD — one asset, the workbench',
            icon: 'view_in_ar', run: go.BUILD },
          { label: (sceneModeOn ? '● ' : '') + 'SCENE — several assets on one stage',
            icon: 'theater_comedy', run: go.SCENE },
          { label: (worldOn ? '● ' : '') + 'WORLD — the block canvas',
            icon: 'deployed_code', run: go.WORLD },
          { label: (automateOpen ? '● ' : '') + 'AI — the round trip surface',
            icon: 'smart_toy', run: go.AI },
        ]);
        e.stopPropagation();
      });
    }
    const fpsChip = document.getElementById('header-fps-chip');
    if (fpsChip && !fpsChip.dataset.wired) {
      fpsChip.dataset.wired = '1';
      fpsChip.addEventListener('click', () => {
        if (window.PROF) PROF.open();
      });
    }
    host.querySelector('#automate-btn').addEventListener('click', () => setAutomateOpen(!automateOpen));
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
