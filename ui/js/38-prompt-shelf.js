/* =====================================================================
 * DesignBridge Studio - 38-prompt-shelf.js
 * THE PROMPT SHELF - every prompt in one ordered list.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * THE PROMPT SHELF
   * One list of every prompt, in the order you actually use them, saying
   * plainly which are set once and which are rebuilt for the asset in
   * front of you. The two that depend on what is open stay where they are
   * - a clips prompt has to know the rig - so they are listed here with a
   * button that takes you to them rather than copied blind.
   * =================================================================== */
  const PROMPT_SHELF = [
    { id: 'context', step: 1, kind: 'once', title: 'THE BRIEFING',
      what: 'What this pipeline is, why you write a document instead of geometry, the four tracks, and what files come out.',
      when: 'First thing in a new AI chat.',
      get: () => apiCall('/api/context').then(r => r.context) },
    { id: 'features', step: 2, kind: 'once', title: 'THE FEATURE BRIEFING',
      what: 'The whole studio, feature by feature: what every build type can do, which doors exist, what is bulk, what is JSON. The briefing for an AI that will drive the app, not just write one asset.',
      when: 'Right after the briefing, when the AI should know everything the studio can do — including the world builder, the plans and the read side.',
      get: () => apiCall('/api/featurebrief').then(r => r.prompt) },
    { id: 'tools', step: 3, kind: 'once', title: 'EVERY JSON YOU CAN SEND',
      what: 'The tool-call contract: the plan ops, the world ops, the slot map, the pick and rename JSONs, the GET read side, the settings and lock steps. If a human can click it, this is the JSON for it.',
      when: 'For a local model or an agent with tool calls — after the feature briefing.',
      get: () => apiCall('/api/toolsprompt').then(r => r.prompt) },
    { id: 'briefguide', step: 4, kind: 'once', title: 'HOW TO WRITE BRIEFS',
      what: 'How to describe an asset so it compiles: silhouette first, one scale number, palette names, the Animations: line, what to leave out.',
      when: 'Straight after the briefing. This is the one that makes its descriptions usable.',
      get: () => apiCall('/api/briefguide').then(r => r.prompt),
      backLabel: 'PASTE THE BRIEFS',
      back: () => openBulk({ have: false, batch: true }) },
    { id: 'lighting', step: 5, kind: 'once', title: 'LIGHTING & UNITS',
      what: 'The real measurements — 1 cell = 1 block = 1 m = 16 voxels — the 0-15 light scale, what blocks light, and how to pick a brightness from the distance you want covered.',
      when: 'Before asking for any structure that needs to be lit.',
      get: () => apiCall('/api/lightguide').then(r => r.prompt) },
    { id: 'selfcheck', step: 6, kind: 'once', title: 'SELF-CHECK SETUP',
      what: 'Hands the AI the compiler so it can check and fix its own work before answering.',
      when: 'Only for a model with a sandbox. Upload the files in selfcheck/ with it.',
      get: () => {
        const p = getActiveProject();
        return apiCall('/api/selfcheck/prompt', {
          method: 'POST',
          body: JSON.stringify({ projectId: p ? p.id : '', kind: p ? resolvedTrack(p) : 'model',
            style: activeStyle(), size: (state.settings.targetSize || '').trim() }),
        }).then(r => r.prompt);
      } },
    { id: 'blockplan', step: 7, kind: 'each', title: 'PLAN THE BLOCKS',
      what: 'Asks what it wants to build WITH before it builds: which of the twelve forms, and which materials bound to which textures. The answer becomes the allow-list and is stated back in every build prompt.',
      when: 'Before the first build of a structure, and whenever the palette should change.',
      goto: () => openBlockPlan(),
      backLabel: 'PASTE THE PLAN',
      back: () => openBlockPlan() },
    { id: 'zones', step: 8, kind: 'each', title: 'ADD INTERIOR ZONES',
      what: 'Names the parts of a building — ground floor, furnace room, outer shell — so the viewer can show one at a time and you can see inside. Annotations only; the geometry is untouched, so an older build can gain an interior without being rebuilt.',
      when: 'Once a structure compiles and you want to look inside it.',
      get: () => { const p = getActiveProject();
        return apiCall('/api/zones/prompt', { method: 'POST',
          body: JSON.stringify({ projectId: p ? p.id : '' }) }).then(r => r.prompt); },
      backLabel: 'PASTE THE ZONES',
      back: () => openZones() },
    { id: 'asset', step: 9, kind: 'each', title: 'THE ASSET PROMPT',
      what: 'The real one: grammar, palette table, shape budget, worked example, output contract, plus this asset\'s brief and last compiler report.',
      when: 'Every round, for the asset you have open.',
      goto: () => { switchRightTab('workbench'); toast('IN BUILD, STEP 2', 'The big COPY button is the asset prompt', 'ok'); },
      backLabel: 'PASTE THE DOCUMENT',
      back: () => {
        switchRightTab('workbench');
        const box = document.getElementById('ai-cassette-input');
        box.scrollIntoView({ block: 'center', behavior: 'smooth' });
        box.focus();
        box.classList.add('ring-2', 'ring-emerald-400/60');
        setTimeout(() => box.classList.remove('ring-2', 'ring-emerald-400/60'), 1400);
      } },
    { id: 'animate', step: 10, kind: 'each', title: 'ANIMATE THIS REVISION',
      what: 'Asks for animation clips only, naming the real bones and pivots. Teaches the combat layer too: scale and ease keys, hit/telegraph/sfx/camera events, and particle fx definitions. The approved geometry is never re-sent.',
      when: 'Once a mesh compiles and you want it to move — or to choreograph attacks.',
      goto: () => { switchRightTab('workbench'); document.getElementById('open-animate-btn').click(); },
      backLabel: 'PASTE THE CLIPS',
      back: () => { switchRightTab('workbench'); document.getElementById('open-animate-btn').click(); } },
    { id: 'jsonpick', step: 11, kind: 'once', title: 'PICK BY JSON',
      what: 'The JSON shape for selecting or downloading a set of assets by name, with your real asset names listed so it cannot invent one.',
      when: 'When you want the AI to choose which assets to export.',
      get: async () => jsonPickPrompt(),
      backLabel: 'PASTE THE JSON',
      back: () => document.getElementById('open-jsonpick-btn').click() },
    { id: 'slotmap', step: 12, kind: 'per-asset', title: 'MAP TEXTURES TO A MODEL',
      what: 'Colours and the textures that may go on them, answered as JSON. Covers exactly what you selected \u2014 or the open asset when nothing is selected \u2014 and never the whole library by itself. To map everything, use MAP A BATCH and tick all. A building needs none of this: it names its textures in its own source.',
      when: 'Once there are textures worth binding. Select several assets first to map a whole batch at once.',
      get: () => slotmapPromptFor(),
      backLabel: 'PASTE THE MAPPING',
      back: () => openSlotMap() },
    { id: 'blockshapes', step: 13, kind: 'once', title: 'WHICH ASSETS ARE BLOCK SHAPES',
      what: 'Every model in the project with its measured size, so the AI can say which ones are one-block shapes \u2014 stairs, slabs, rails \u2014 and which are objects that merely look small.',
      when: 'After a batch of models lands, instead of flipping the switch by hand.',
      get: () => apiCall('/api/blockshapes/prompt', {
        method: 'POST', body: JSON.stringify({ workspaceId: (activeWorkspace() || {}).id || '' }),
      }).then(r => r.prompt),
      backLabel: 'PASTE THE JSON',
      back: () => openBlockShapes() },
    { id: 'runbook', step: 14, kind: 'once', title: 'RUN A WHOLE PLAN (THE PLAN PROMPT)',
      what: 'The big one: one reply that is a whole plan - stages walked page by page, machine steps (folders, assets, compiles, bindings, scoped defaults, style locks, settings, worlds, cleanup) running on their own, and ask_human stops where the operator looks, chooses or answers. Plain runbooks still work.',
      when: 'Whenever more than one thing needs doing. One copy, one paste, no ping-pong.',
      get: () => runbookPromptFor(),
      backLabel: 'RUN THE PLAN',
      back: () => openRunbook() },
    { id: 'world', step: 15, kind: 'each', title: 'BUILD A WORLD (THE WORLD PROMPT)',
      what: 'The Minecraft-style canvas: fill terrain, raise walls, place stairs and slopes from the Core 12, stand library assets on top, set the sun - all as one db.world.ops.v1 JSON, previewed then applied. Your real asset names are in the prompt.',
      when: 'When one asset is not the point - a whole place is.',
      get: () => apiCall('/api/world/prompt', { method: 'POST', body: '{}' }).then(r => r.prompt),
      backLabel: 'PASTE THE OPS',
      back: () => { if (!worldModeOn) setWorldMode(true); worldPasteOps(); } },
    { id: 'rename', step: 16, kind: 'once', title: 'BULK RENAME JSON',
      what: 'The JSON shape for renaming many assets or revisions at once.',
      when: 'Before asking for a batch of new names.',
      get: () => apiCall('/api/rename/prompt', {
        method: 'POST', body: JSON.stringify({ scope: 'assets' }),
      }).then(r => r.prompt || r.brief),
      backLabel: 'PASTE THE JSON',
      back: () => openRename('assets') },
    // (2026.12.16-3) THE PACKER ROW - the door to the one-way side. Its
    // `what` names moving items (cut / copy / move by JSON) on purpose:
    // "move" and "moving" used to match nothing in this search, and the
    // clipboard feature they describe is real. This row is the way in.
    { id: 'packer', step: 17, kind: 'once', title: 'THE MANUAL PACKER (MANY MANUALS, ONE PROMPT)',
      what: 'Tick the manuals to combine - model, texture, animations, styles, world ops, moving items (cut / copy / move by JSON) - into ONE prompt for an AI that already has the context. One-way: nothing comes back, no paste door.',
      when: 'When the AI should know several syntaxes at once, or you are setting up your own chat and only want the reference out.',
      goto: () => openManualPacker() },
  ];

  /* The shelf grew past thirteen rows, and the one you want is never the
   * one at the top. A live filter over title/what/when keeps it one glance:
   * type "texture", "rename", "plan" - the matching rows stay. */
  let promptShelfQuery = '';

  /* =====================================================================
   * ROLES - the same shelf, read by very different assistants.
   * A chat artist, an automation planner, a materials specialist, a world
   * builder and a coding agent that has never seen this studio all need a
   * different briefing. The chips above the shelf pick the reader; the
   * shelf then shows that reader's prompts, plus the role briefing itself
   * as the first row.
   * ================================================================ */
  let promptShelfRole = 'artist';
  const SHELF_ROLES = [
    { id: 'artist',     label: 'CHAT ARTIST',   icon: 'brush' },
    { id: 'automation', label: 'PLANNER',       icon: 'route' },
    { id: 'texture',    label: 'MATERIALS',     icon: 'texture' },
    { id: 'worldbuilder', label: 'WORLD BUILDER', icon: 'domain' },
    { id: 'coder',      label: 'CODING AGENT',  icon: 'terminal' },
  ];
  const ROLE_SHELF = {
    artist: ['context', 'features', 'briefguide', 'asset', 'slotmap', 'animate', 'selfcheck'],
    automation: ['context', 'features', 'tools', 'runbook', 'world', 'slotmap', 'jsonpick', 'rename', 'packer'],
    texture: ['context', 'asset', 'slotmap', 'blockshapes'],
    worldbuilder: ['context', 'features', 'lighting', 'blockplan', 'zones', 'asset', 'world'],
    coder: ['context', 'features', 'tools', 'runbook', 'jsonpick', 'world', 'packer'],
  };

  function roleBriefingRow() {
    const role = SHELF_ROLES.find(r => r.id === promptShelfRole) || SHELF_ROLES[0];
    return { id: 'role-brief', step: 0, kind: 'once',
      title: role.label + ' BRIEFING',
      what: 'The whole briefing for this kind of assistant - who it is, what it may do, and (for a coding agent) the API and protocols it can drive. Paste this as the FIRST message of a fresh chat.',
      when: 'Once per chat, before any of the prompts below.',
      get: () => apiCall('/api/role/prompt', {
        method: 'POST', body: JSON.stringify({ id: promptShelfRole,
          workspaceId: (activeWorkspace() || {}).id || '' }),
      }).then(r => r.prompt) };
  }

  function shelfRowsForRole() {
    const ids = ROLE_SHELF[promptShelfRole] || null;
    const rows = ids ? PROMPT_SHELF.filter(p => ids.includes(p.id)) : PROMPT_SHELF;
    return [roleBriefingRow(), ...rows];
  }

  function renderShelfRoles() {
    const host = document.getElementById('prompt-shelf-roles');
    if (!host) return;
    // (2026.12.6-1) The PASTE ANY REPLY door (53-prompt-palette.js) lives at
    // the end of this row; it is not a role chip, so a repaint must not
    // eat it.
    const door = host.querySelector('#prompt-palette-door');
    if (door) door.remove();
    host.innerHTML = SHELF_ROLES.map(r => `
      <button class="px-2.5 py-1 rounded-full font-mono text-[9.5px] font-semibold border flex items-center gap-1 tactile-btn ${
        r.id === promptShelfRole
          ? 'bg-white text-zinc-950 border-white'
          : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12]'
      }" data-shelf-role="${r.id}">
        <span class="material-symbols-outlined text-[12px]">${r.icon}</span>${r.label}
      </button>`).join('');
    if (door) host.appendChild(door);
    host.querySelectorAll('[data-shelf-role]').forEach(b =>
      b.addEventListener('click', () => {
        promptShelfRole = b.dataset.shelfRole;
        renderShelfRoles();
        renderPromptShelf();
      }));
  }

  function promptShelfSearch(q) {
    promptShelfQuery = String(q || '').trim().toLowerCase();
    renderPromptShelf();
    const host = document.getElementById('prompt-shelf');
    if (host) host.scrollIntoView({ block: 'nearest' });
  }

  const SHELF_GROUPS = [
    { title: 'SET UP ONCE PER CHAT', match: p => ['context', 'briefguide', 'lighting', 'selfcheck', 'packer'].includes(p.id) },
    { title: 'PER ASSET, EVERY ROUND', match: p => ['blockplan', 'zones', 'asset', 'animate', 'slotmap'].includes(p.id) },
    { title: 'BATCHES & THE WHOLE LIBRARY', match: p => ['runbook', 'jsonpick', 'blockshapes', 'rename'].includes(p.id) },
  ];

  function renderPromptShelf() {
    const host = document.getElementById('prompt-shelf');
    if (!host) return;
    const q = promptShelfQuery;
    const base = promptShelfRole === 'artist' ? PROMPT_SHELF : shelfRowsForRole();
    const rows = base.filter(p => {
      if (!q) return true;
      return (p.title + ' ' + p.what + ' ' + p.when + ' ' + p.id).toLowerCase().includes(q);
    });
    // Groups only read as groups when nothing is filtered away; a search
    // or a role selection is a flat list or the sections look broken.
    const useGroups = !q && promptShelfRole === 'artist' && rows.length === PROMPT_SHELF.length;
    const renderRow = (p) => {
      const badge = p.kind === 'once'
        ? '<span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-400/15 text-emerald-300 border border-emerald-400/25">SET ONCE</span>'
        : '<span class="font-mono text-[9px] px-1.5 py-0.5 rounded-full bg-sky-400/15 text-sky-300 border border-sky-400/25">PER ASSET</span>';
      const action = p.goto
        ? `<button class="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[10px] font-semibold text-zinc-200 tactile-btn" data-prompt-goto="${p.id}">TAKE ME THERE</button>`
        : `<button class="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[10px] font-semibold text-zinc-200 tactile-btn" data-prompt-copy="${p.id}">COPY</button>`;
      const peek = p.get
        ? `<button class="px-2 py-1 rounded-full hover:bg-white/10 font-mono text-[10px] text-zinc-400 hover:text-zinc-200 tactile-btn" data-prompt-peek="${p.id}">READ</button>`
        : '';
      // A prompt you send out has an answer that comes back. Without this the
      // row dead-ended: you copied the JSON prompt and then had to go hunting
      // through SETUP for the box that accepts the reply.
      const back = p.back
        ? `<button class="px-2.5 py-1 rounded-full bg-emerald-400/15 hover:bg-emerald-400/25 border border-emerald-400/30 font-mono text-[10px] font-semibold text-emerald-200 tactile-btn" data-prompt-back="${p.id}">${escapeHtml(p.backLabel || 'PASTE RESULT')} →</button>`
        : '';
      /* (2026.12.18-4) THE CLUTTER FIX: the shelf's what/when paragraphs
       * are descriptions now - hidden at rest, floating over the row on
       * hover (110-descriptions.js), right-click locks one open. The row
       * leads with its title and buttons; the prose explains on demand. */
      const descHtml = `<p class="font-mono text-[10px] text-zinc-300 leading-snug">${escapeHtml(p.what)}</p>`
        + `<p class="font-mono text-[9.5px] text-zinc-400 leading-snug mt-1.5"><span class="text-zinc-300">When:</span> ${escapeHtml(p.when)}</p>`;
      // escapeHtml leaves quotes alone (text-context escaper), and this
      // string rides an ATTRIBUTE - the quotes must go too, or the
      // attribute truncates at the first class="".
      const descAttr = escapeHtml(descHtml).replace(/"/g, '&quot;');
      return `<div class="p-3 glass-card-item rounded-2xl flex flex-col gap-1.5"
        data-desc-html="${descAttr}" data-desc-key="shelf-${p.id}">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-4 h-4 rounded-full bg-white/15 border border-white/20 font-mono text-[9.5px] font-bold text-zinc-100 flex items-center justify-center shrink-0">${p.step}</span>
          <span class="font-mono text-[11px] font-semibold text-white uppercase tracking-wide truncate">${escapeHtml(p.title)}</span>
          ${badge}
        </div>
        <div class="flex items-center gap-1.5 pt-0.5 flex-wrap">
          ${action}${peek}${back}
          <div class="flex-1"></div>
          <span class="font-mono text-[9.5px] text-zinc-600" data-prompt-len="${p.id}"></span>
        </div>
        <pre class="hidden max-h-56 overflow-auto rounded-xl bg-black/50 border border-white/[0.09] p-2.5 font-mono text-[10px] text-zinc-300 whitespace-pre-wrap" data-prompt-body="${p.id}"></pre>
      </div>`;
    };
    let html = '';
    if (useGroups) {
      for (const g of SHELF_GROUPS) {
        const items = rows.filter(g.match);
        if (!items.length) continue;
        html += `<div class="pt-1 pb-0.5 font-mono text-[10px] font-semibold text-zinc-500 uppercase tracking-widest border-b border-white/[0.07] mb-1.5">${g.title}</div>`;
        html += items.map(renderRow).join('');
      }
    } else {
      html = rows.map(renderRow).join('')
        || `<div class="p-3 text-center font-mono text-[10.5px] text-zinc-500">No prompt matches \"${escapeHtml(q)}\"</div>`;
    }
    host.innerHTML = html;
    renderShelfRoles();

    host.querySelectorAll('[data-prompt-copy]').forEach(b =>
      b.addEventListener('click', () => copyShelfPrompt(b.dataset.promptCopy, b)));
    host.querySelectorAll('[data-prompt-goto]').forEach(b =>
      b.addEventListener('click', () => {
        const p = PROMPT_SHELF.find(x => x.id === b.dataset.promptGoto);
        if (p && p.goto) p.goto();
      }));
    host.querySelectorAll('[data-prompt-peek]').forEach(b =>
      b.addEventListener('click', () => peekShelfPrompt(b.dataset.promptPeek, b)));
    host.querySelectorAll('[data-prompt-back]').forEach(b =>
      b.addEventListener('click', () => {
        const p = PROMPT_SHELF.find(x => x.id === b.dataset.promptBack);
        if (p && p.back) p.back();
      }));
  }

  (function wireShelfSearch() {
    const el = document.getElementById('prompt-shelf-search');
    if (!el) return;
    let timer = null;
    el.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => promptShelfSearch(el.value), 120);
    });
  })();

  /* =====================================================================
   * SINGLE ⇄ BATCH — the prompts section has two views.
   * SINGLE is the traditional loop: one asset, one prompt at a time.
   * BATCH is every round trip that acts on many assets at once, each
   * with its own prompt shape and its own paste door. The toggle swaps
   * the views; nothing else on screen moves.
   * =================================================================== */
  let promptShelfMode = 'single';

  function setPromptShelfMode(mode) {
    promptShelfMode = mode;
    const single = document.getElementById('prompt-single-view');
    const batch = document.getElementById('prompt-batch-view');
    const bS = document.getElementById('prompt-mode-single');
    const bB = document.getElementById('prompt-mode-batch');
    const note = document.getElementById('prompt-mode-note');
    if (single) single.classList.toggle('hidden', mode !== 'single');
    if (batch) batch.classList.toggle('hidden', mode !== 'batch');
    if (bS && bB) {
      bS.classList.toggle('bg-white', mode === 'single');
      bS.classList.toggle('text-zinc-950', mode === 'single');
      bS.classList.toggle('text-zinc-400', mode !== 'single');
      bB.classList.toggle('bg-white', mode === 'batch');
      bB.classList.toggle('text-zinc-950', mode === 'batch');
      bB.classList.toggle('text-zinc-400', mode !== 'batch');
    }
    if (note) note.textContent = mode === 'single'
      ? 'one asset at a time' : 'many assets at once';
    try { localStorage.setItem('designbridge.promptmode', mode); } catch {}
  }

  (function wirePromptMode() {
    const bS = document.getElementById('prompt-mode-single');
    const bB = document.getElementById('prompt-mode-batch');
    if (bS) bS.addEventListener('click', () => setPromptShelfMode('single'));
    if (bB) bB.addEventListener('click', () => setPromptShelfMode('batch'));
    // The batch view's doors. Handlers run late, so functions defined in
    // later files (the doors themselves) are already there when clicked.
    const on = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };
    on('batch-copy-prompts-btn', async () => {
      const sel = (state.selection || []).filter(id => state.projects[id]);
      const ids = sel.length ? sel : Object.keys(state.projects || {});
      if (!ids.length) { toast('NO ASSETS', 'Create something first.', 'warn'); return; }
      await copyBatchPrompts(ids);
    });
    on('batch-briefs-btn', () => openBulk({ have: false, batch: true }));
    on('batch-map-build-btn', () => openBatchMapping());
    on('batch-map-prompt-btn', async () => {
      try {
        // (2026.12.18-4) EVERYTHING IS A CHOICE, NEVER A FALLBACK. The
        // batch door used to copy a whole-library ask whenever nothing
        // was selected - the operator mapping one model got sixty
        // assets. Now: the selection rides if there is one; with none,
        // the operator explicitly confirms the EVERYTHING round through
        // a gated dialog, and only then does the whole library ride.
        const sel = (state.selection || []).filter(id => {
          const q = state.projects[id];
          return q && ['model', 'prop'].includes(resolvedTrack(q));
        });
        let txt;
        if (sel.length) {
          txt = await withBusy('BUILDING THE PROMPT…', () => slotmapPromptFor(sel));
        } else {
          // The honest count: models and props that can actually carry a
          // mapping (have colour slots) - the same set the confirmed ask
          // will list. A project without colours would make the dialog
          // promise a number the ask cannot deliver.
          let nAll = 0, nm = [];
          try {
            const r = await apiCall('/api/slotmap/prompt', {
              method: 'POST', body: JSON.stringify({ batch: true, listOnly: true }),
            });
            nAll = (r.assets || []).length;
            nm = (r.assets || []).map(a => a.name);
          } catch { nAll = Object.values(state.projects || {})
            .filter(p => ['model', 'prop'].includes(resolvedTrack(p))).length; }
          const list = nm.length
            ? nm.slice(0, 6).join(', ') + (nm.length > 6 ? ` +${nm.length - 6} more` : '')
            : 'every model and prop with colours';
          const go = await askConfirm({
            title: 'COVER EVERYTHING?',
            icon: 'texture',
            bodyHtml: `<div class="font-mono text-[10.5px] text-zinc-300 leading-relaxed">
              Nothing is selected. This ask covers <b class="text-white">EVERY model and prop that has colours</b>
              (${nAll}): ${escapeHtml(list)}.<br><br>
              The AI will be told to bind all of them. To map only some, cancel and
              tick them in the library, or use <b class="text-white">BUILD A MAPPING</b>.</div>
              <label class="flex items-start gap-2 mt-3 cursor-pointer">
                <input type="checkbox" id="bm-whole-gate" class="accent-emerald-400 mt-0.5"/>
                <span class="font-mono text-[10px] text-zinc-300">I want all ${nAll} of them in this mapping round</span>
              </label>`,
            confirmLabel: 'COPY THE EVERYTHING ASK',
            gate: '#bm-whole-gate',
          });
          if (!go) return;
          txt = await withBusy('BUILDING THE PROMPT…',
            () => slotmapPromptFor(undefined, { whole: true }));
        }
        if (!txt) return;
        await copyTextRobust(txt);
        toast('PROMPT COPIED',
          sel.length
            ? `The ask covers your ${sel.length} selected asset(s) - each named, each with its own bind.`
            : 'The ask covers every model and prop, as you confirmed. Paste the reply back here.',
          'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    on('batch-runbook-btn', () => openRunbook());
    on('batch-blockshapes-btn', () => openBlockShapes());
    on('batch-rename-btn', () => openRename('assets'));
    on('batch-jsonpick-btn', () => {
      const b = document.getElementById('open-jsonpick-btn');
      if (b) b.click();
    });
    let saved = null;
    try { saved = localStorage.getItem('designbridge.promptmode'); } catch {}
    if (saved === 'batch') setPromptShelfMode('batch');
  })();

  function shelfRowById(id) {
    return PROMPT_SHELF.find(x => x.id === id)
      || (id === 'role-brief' ? roleBriefingRow() : null);
  }

  async function shelfText(id) {
    const p = shelfRowById(id);
    if (!p || !p.get) return '';
    if (!requireServer()) return '';
    return (await p.get()) || '';
  }

  async function copyShelfPrompt(id, btn) {
    try {
      const txt = await withBusy('BUILDING THE PROMPT…', () => shelfText(id));
      if (!txt) return;
      await copyTextRobust(txt);
      btn.classList.add('bg-emerald-400/20');
      setTimeout(() => btn.classList.remove('bg-emerald-400/20'), 700);
      const len = document.querySelector(`[data-prompt-len="${id}"]`);
      if (len) len.textContent = `${txt.length.toLocaleString()} chars copied`;
      toast('COPIED', (shelfRowById(id) || {}).title || 'Prompt', 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

  async function peekShelfPrompt(id, btn) {
    const pre = document.querySelector(`[data-prompt-body="${id}"]`);
    if (!pre) return;
    if (!pre.classList.contains('hidden')) { pre.classList.add('hidden'); btn.textContent = 'READ'; return; }
    try {
      const txt = await withBusy('BUILDING THE PROMPT…', () => shelfText(id));
      pre.textContent = txt || '(empty)';
      pre.classList.remove('hidden');
      btn.textContent = 'HIDE';
      const len = document.querySelector(`[data-prompt-len="${id}"]`);
      if (len) len.textContent = `${(txt || '').length.toLocaleString()} chars`;
    } catch (err) { toast('COULD NOT BUILD', err.message, 'err'); }
  }

