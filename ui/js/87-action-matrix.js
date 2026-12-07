/* =====================================================================
 * DesignBridge Studio - 87-action-matrix.js
 * THE ACTION MATRIX — every action surface on one screen.
 *
 * (2026.12.6-3) "where's the feature for the action matrix? and all
 * the stuff related to changing the assets and selecting the prompt,
 * making it clear what we're copying from the prompt. What settings
 * are we changing and stuff like that. There shouldn't be any guessing
 * games for the user to do."
 *
 * ACTION_MATRIX.md is the PLAN (written for AIs); this screen is the
 * OPERATOR'S face of it: what can be asked for, at which scope, through
 * which door, with WHICH prompt to copy — and which settings each door
 * actually moves. Four panels, one screen:
 *
 *   1. GENERATION — the seven authorable tracks × how wide you aim
 *      (one asset / the selection / a folder).
 *   2. CONFIGURATION — the ten settings × the five scopes, and the
 *      BATCH CUSTOMIZE section that writes each one from one JSON.
 *   3. THE PLAN OPS — what an automation plan can read, write, and
 *      flow, by name.
 *   4. THE DOORS — which prompt to copy for which round. Doors with a
 *      server prompt builder carry a real COPY button (the same text
 *      the door itself would build); UI-built rounds open their door.
 *
 * No guessing games: every row answers "what do I copy, where do I
 * paste it, what changes".
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * The data — mirrors ACTION_MATRIX.md, structured for the screen.
   * ------------------------------------------------------------------ */
  const AM_TRACKS = [
    { icon: 'view_in_ar', name: 'MODEL', one: 'BUILD tab', batch: 'Create dialog', folder: 'batch prompt' },
    { icon: 'precision_manufacturing', name: 'PROP', one: 'BUILD tab', batch: 'Create dialog', folder: 'batch prompt' },
    { icon: 'texture', name: 'TEXTURE', one: 'BUILD tab', batch: 'Create dialog', folder: 'batch prompt' },
    { icon: 'domain', name: 'STRUCTURE', one: 'BUILD tab', batch: 'Create dialog', folder: 'batch prompt' },
    { icon: 'park', name: 'FLORA', one: 'BUILD tab', batch: 'Create dialog', folder: 'batch prompt' },
    { icon: 'graphic_eq', name: 'SOUND BANK', one: 'BUILD tab', batch: 'Create dialog', folder: 'batch prompt' },
    { icon: 'blur_on', name: 'VFX BANK', one: 'BUILD tab', batch: 'Create dialog', folder: 'batch prompt' },
  ];

  /* The configuration matrix: what each setting touches, which scopes
   * it lives at, and the BATCH CUSTOMIZE section that writes it. */
  const AM_CONFIG = [
    { setting: 'Art-direction lock + palette', icon: 'lock',
      scopes: ['studio', 'folder', 'project'], section: 'style',
      note: 'per-asset is by design folder-level' },
    { setting: 'Shape budget (complexity, symmetry…)', icon: 'speed',
      scopes: ['studio', 'folder', 'project', 'asset', 'selection'], section: 'style' },
    { setting: 'Required animation clips + descriptions', icon: 'animation',
      scopes: ['studio', 'folder', 'project', 'asset', 'selection'], section: 'animation',
      note: 'the per-asset requirement is the innermost scope' },
    { setting: 'Colour → texture bindings', icon: 'texture',
      scopes: ['studio', 'folder', 'project', 'asset', 'selection'], section: 'textures' },
    { setting: 'Block-shape mode', icon: 'crop_square',
      scopes: ['studio', 'folder', 'project', 'asset', 'selection'], section: 'blockshape' },
    { setting: 'Model geometry (BOXES ONLY ⇄ any)', icon: 'grid_4x4',
      scopes: ['studio', 'folder', 'project'], section: 'modelGeometry',
      note: 'rule strata.geometry.v1: boxes is the STRATA default; any opens a genuinely non-STRATA scope' },
    { setting: 'Target voxel size', icon: 'straighten',
      scopes: ['studio', 'folder', 'project', 'asset', 'selection'], section: 'target_size' },
    { setting: 'Which file each track exports', icon: 'download',
      scopes: ['studio', 'folder', 'project', 'asset'], section: 'export_formats',
      note: 'the asset inherits' },
    { setting: 'The track itself', icon: 'swap_horiz',
      scopes: ['asset', 'selection'], section: 'track' },
    { setting: 'Which folder it lives in', icon: 'drive_file_move',
      scopes: ['asset', 'selection'], section: 'folder' },
    { setting: 'Its name', icon: 'edit',
      scopes: ['asset', 'selection'], section: 'rename' },
  ];

  const AM_OPS = {
    read: ['context (the live package)', 'find', 'query', 'inspect',
      'validate', 'errors', 'size', 'lint', 'snapshot', 'world.validate'],
    write: ['create', 'compile', 'animate', 'slotmap', 'scope', 'customize',
      'texture_intent', 'blockshape', 'track', 'rename', 'move', 'move_folder',
      'copy', 'delete', 'resize', 'folder'],
    flow: ['stage', 'open', 'note', 'ask_human (the STOP for you)',
      'relay (an outside AI turn)', 'prompt · role · restyle (studio-built)'],
  };

  /* ------------------------------------------------------------------ *
   * The screen.
   * ------------------------------------------------------------------ */
  function actionMatrixDom() {
    let root = document.getElementById('action-matrix-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'action-matrix-modal';
    root.className = 'hidden fixed inset-0 z-[290] items-center justify-center bg-black/70 backdrop-blur-md p-4 md:p-8';
    root.innerHTML = `
      <div class="w-full max-w-5xl h-[90vh] flex flex-col rounded-[26px] bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[16px] text-zinc-100">grid_on</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-sm font-bold text-white uppercase tracking-wide">THE ACTION MATRIX</div>
            <div class="font-mono text-[9.5px] text-zinc-400">every action, every scope, every door — which prompt to copy for what. No guessing games.</div>
          </div>
          <button class="px-3 h-8 rounded-full bg-white/[0.09] hover:bg-white/[0.2] border border-white/20 flex items-center justify-center gap-1.5 font-mono text-[10.5px] font-bold text-zinc-100 hover:text-white tactile-btn shrink-0" id="am-close" title="Close (Esc)">
            <span class="material-symbols-outlined text-[15px]">close</span><span>CLOSE</span>
          </button>
        </div>
        <div class="flex items-center gap-1.5 px-5 py-2.5 border-b border-white/[0.06] shrink-0 flex-wrap" id="am-tabs"></div>
        <div class="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4" id="am-body"></div>
        <div class="px-5 py-2.5 border-t border-white/[0.08] shrink-0 font-mono text-[9.5px] text-zinc-500 leading-snug">
          Scope ladder everywhere: <span class="text-zinc-300">asset → folder → project → studio</span> (innermost wins). The per-asset animation requirement beats the folder's.
          Every write is previewed before it touches anything; refusals are named, never silent.
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closeActionMatrix(); });
    root.querySelector('#am-close').addEventListener('click', closeActionMatrix);
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) closeActionMatrix();
    });
    return root;
  }

  let _amTab = 'config';
  function closeActionMatrix() {
    const root = document.getElementById('action-matrix-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  function openActionMatrix(tab) {
    const root = actionMatrixDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    _amTab = ['generate', 'config', 'ops', 'doors'].includes(tab) ? tab : 'config';
    paintActionMatrix();
  }

  function amCopyRun(kind) {
    // Real copy buttons for the doors with a server prompt builder; the
    // UI-built rounds open their own door instead of pretending.
    return async () => {
      try {
        if (kind === 'runbook') {
          busyOn('BUILDING THE PLAN PROMPT…');
          const w = (typeof activeWorkspace === 'function') ? activeWorkspace() : null;
          const r = await apiCall('/api/runbook/prompt', {
            method: 'POST', body: JSON.stringify({ workspaceId: (w || {}).id || '' }),
          }, true);
          busyOff();
          if (!r || !r.prompt) { toast('NOTHING TO COPY', 'The prompt came back empty.', 'warn'); return; }
          await copyTextRobust(r.prompt);
          toast('PLAN PROMPT COPIED', `${r.prompt.length.toLocaleString()} chars — every op, the real library, sectioned. Paste it to your AI.`, 'ok');
        } else if (kind === 'context') {
          // Move 1 of the AI LOOP: open the surface that builds the
          // context package (the goal + scope pickers live there).
          if (typeof openAiLoop === 'function') openAiLoop();
          else if (typeof setAutomateOpen === 'function') setAutomateOpen(true);
        } else if (kind === 'audit') {
          // The read-only audit plan, straight to the clipboard.
          try {
            busyOn('BUILDING THE AUDIT PLAN…');
            const r = await apiCall('/api/context', { method: 'POST',
              body: JSON.stringify({ audit: true }) });
            busyOff();
            const plan = r.auditPlan;
            if (!plan) { toast('NOTHING TO COPY', 'The audit plan came back empty.', 'warn'); return; }
            await copyTextRobust(
              'THE STRATA AUDIT PLAN - a read-only first plan.\n\n'
              + 'Run it in the Plan Studio (or send it to your AI as the opening\n'
              + 'task): it reads the live library and changes nothing.\n\n'
              + '```json\n' + JSON.stringify(plan, null, 2) + '\n```');
            toast('AUDIT PLAN COPIED', 'A read-only plan - its report is the data the next plan is written from.', 'ok');
          } catch (err) {
            busyOff();
            toast('COPY FAILED', err.message, 'err');
          }
        } else if (kind === 'settings') {
          if (typeof setAiCopyPrompt === 'function') { setAiCopyPrompt(undefined, 'full'); }
          else openSettingsPage();
        } else if (kind === 'customize') {
          if (typeof openBatchCustomize === 'function') openBatchCustomize();
          else toast('NOT AVAILABLE', 'The customize door is not loaded in this session.', 'warn');
        } else if (kind === 'animate') {
          const b = document.getElementById('open-animate-btn');
          if (b) b.click();
          else if (typeof bwOpen === 'function') bwOpen('anim');
        } else if (kind === 'mapping') {
          if (typeof openBatchMapping === 'function') openBatchMapping();
        } else if (kind === 'palette') {
          if (typeof openPromptPalette === 'function') openPromptPalette();
        }
      } catch (err) {
        busyOff();
        toast('COPY FAILED', err.message, 'err');
      }
    };
  }

  function paintActionMatrix() {
    const root = document.getElementById('action-matrix-modal');
    const tabs = root.querySelector('#am-tabs');
    const body = root.querySelector('#am-body');

    const tab = (id, label, icon, on) => `
      <button class="px-3 py-1 rounded-full font-mono text-[10px] font-bold border tactile-btn shrink-0 ${
        on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12] hover:text-white'
      }" data-am-tab="${id}">
        <span class="material-symbols-outlined text-[12px] align-middle mr-0.5">${icon}</span>${label}
      </button>`;
    tabs.innerHTML =
      tab('generate', 'GENERATION', 'auto_awesome', _amTab === 'generate')
      + tab('config', 'CONFIGURATION', 'tune', _amTab === 'config')
      + tab('ops', 'THE PLAN OPS', 'account_tree', _amTab === 'ops')
      + tab('doors', 'THE DOORS — WHICH PROMPT', 'content_copy', _amTab === 'doors');
    tabs.querySelectorAll('[data-am-tab]').forEach(b =>
      b.addEventListener('click', () => { _amTab = b.dataset.amTab; paintActionMatrix(); }));

    if (_amTab === 'generate') {
      body.innerHTML = `
        <div class="rounded-2xl border border-white/[0.07] bg-black/20 p-3.5">
          <div class="font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-2">Seven tracks, three widths, one grammar</div>
          <div class="font-mono text-[9.5px] text-zinc-500 leading-snug mb-3">Any authorable thing can be authored one-at-a-time, for the ticked selection, or for a whole folder — and every door sends the same grammar, so what the AI can build never depends on how the prompt was reached.</div>
          <div class="flex flex-col gap-1">
            <div class="flex items-center gap-2 px-2.5 text-[9px] font-mono text-zinc-600 uppercase tracking-wider">
              <span class="w-40 shrink-0">track</span>
              <span class="w-28 shrink-0">one asset</span>
              <span class="w-28 shrink-0">the selection</span>
              <span class="flex-1">a folder / batch</span>
            </div>
            ${AM_TRACKS.map(t => `
              <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-black/25">
                <div class="w-40 shrink-0 flex items-center gap-1.5 min-w-0">
                  <span class="material-symbols-outlined text-[13px] text-zinc-400">${t.icon}</span>
                  <span class="font-mono text-[10.5px] font-bold text-zinc-100 truncate">${t.name}</span>
                </div>
                <span class="w-28 shrink-0 font-mono text-[9px] text-zinc-300">${t.one}</span>
                <span class="w-28 shrink-0 font-mono text-[9px] text-zinc-300">${t.batch}</span>
                <span class="flex-1 font-mono text-[9px] text-zinc-300 truncate">${t.folder}</span>
              </div>`).join('')}
          </div>
          <div class="font-mono text-[9px] text-zinc-500 leading-snug mt-3">
            Fix broken documents: FIX on the asset · FIX THE ERRORS on the selection · "Fix all in this folder" on the folder's right-click.
            Resize: the size dialog · the resize plan op · batch resize from the selection's menu. Restyle: the style lock + any generation round.
          </div>
        </div>
        <div class="rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.03] p-3.5">
          <div class="font-mono text-[10px] font-bold text-emerald-200 uppercase tracking-wider mb-2">WHICH TRACK — what the brief's English means</div>
          <div class="font-mono text-[9.5px] text-zinc-500 leading-snug mb-2">A brief's label is not its representation. If the brief calls it a "prop" but the runtime thing is a rigged entity, it is a MODEL — the AI reports the mismatch instead of silently compiling the wrong type:</div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-1">
            ${[
              ['Mobs, elites, bosses, wildlife, NPCs', 'MODEL', 'view_in_ar'],
              ['Machines, weapons, armor, sub-rigs', 'MODEL', 'view_in_ar'],
              ['3D game / camp props', 'MODEL', 'view_in_ar'],
              ['An actual 2D block-face image', 'TEXTURE', 'texture'],
              ['Large worldgen / geological / anomaly stamps', 'STRUCTURE', 'domain'],
              ['Connected plant / tree geometry', 'FLORA', 'park'],
            ].map(([what, tr, ic]) => `
            <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-black/25">
              <span class="material-symbols-outlined text-[13px] text-zinc-400 shrink-0">${ic}</span>
              <span class="font-mono text-[9.5px] text-zinc-300 flex-1 min-w-0">${what}</span>
              <span class="font-mono text-[9.5px] font-bold text-emerald-200 shrink-0">${tr}</span>
            </div>`).join('')}
          </div>
          <div class="font-mono text-[9px] text-zinc-500 leading-snug mt-2">
            And the geometry rule that rides every model door: STRATA models are <span class="text-emerald-200">BOXES ONLY</span> (strata.geometry.v1) — cyl, sphere, dome and the other shaped primitives are refused; round masses are stepped box profiles.
            The MODEL GEOMETRY scope setting (CONFIGURATION tab) is the only opening, for a genuinely non-STRATA folder.
          </div>
        </div>`;
      return;
    }

    if (_amTab === 'config') {
      const mark = (on, title) => on
        ? `<span class="material-symbols-outlined text-[14px] text-emerald-300" title="${title} — yes">check</span>`
        : `<span class="material-symbols-outlined text-[14px] text-zinc-700" title="${title} — not at this scope">remove</span>`;
      body.innerHTML = `
        <div class="rounded-2xl border border-white/[0.07] bg-black/20 p-3.5">
          <div class="font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-2">What setting lives at which scope</div>
          <div class="font-mono text-[9.5px] text-zinc-500 leading-snug mb-3">Every cell below is reachable through ONE JSON (<span class="text-zinc-300">strata.customize.v1</span>, the BATCH CUSTOMIZE door), one plan op (<span class="text-zinc-300">customize</span>), and the settings page's own editors for the individual row.</div>
          <div class="flex flex-col gap-1">
            <div class="flex items-center gap-2 px-2.5 text-[9px] font-mono text-zinc-600 uppercase tracking-wider">
              <span class="flex-1">setting</span>
              <span class="w-14 text-center" title="Studio-wide">studio</span>
              <span class="w-14 text-center" title="A project">project</span>
              <span class="w-14 text-center" title="A folder and below">folder</span>
              <span class="w-14 text-center" title="The asset itself">asset</span>
              <span class="w-16 text-center" title="The ticked selection">select</span>
              <span class="w-24 text-center">the JSON section</span>
            </div>
            ${AM_CONFIG.map(row => `
              <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-black/25 hover:bg-black/40">
                <div class="flex-1 flex items-center gap-1.5 min-w-0" title="${row.note || ''}">
                  <span class="material-symbols-outlined text-[13px] text-zinc-400">${row.icon}</span>
                  <span class="font-mono text-[10px] font-semibold text-zinc-100 truncate">${row.setting}</span>
                  ${row.note ? '<span class="material-symbols-outlined text-[11px] text-zinc-600" title="' + row.note + '">info</span>' : ''}
                </div>
                ${mark(row.scopes.includes('studio'), 'studio-wide')}
                ${mark(row.scopes.includes('project'), 'per project')}
                ${mark(row.scopes.includes('folder'), 'per folder')}
                ${mark(row.scopes.includes('asset'), 'per asset')}
                ${mark(row.scopes.includes('selection'), 'per selection')}
                <span class="w-24 text-center font-mono text-[8.5px] px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/[0.08] text-emerald-200">${row.section}</span>
              </div>`).join('')}
          </div>
          <div class="font-mono text-[9px] text-zinc-500 leading-snug mt-3">
            Deliberately NOT available: a per-asset art-direction lock (art direction is shared on purpose — per-asset overrides go through the shape budget and the region palettes),
            and any silent write (every batch, plan and customize path previews first, and every refusal is named).
          </div>
        </div>`;
      return;
    }

    if (_amTab === 'ops') {
      const list = (title, icon, arr, tone) => `
        <div class="rounded-2xl border border-white/[0.07] bg-black/20 p-3.5 flex flex-col gap-2">
          <div class="font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[14px] ${tone}">${icon}</span>${title}
          </div>
          <div class="flex flex-wrap gap-1">
            ${arr.map(o => `<span class="font-mono text-[9.5px] px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.08] text-zinc-300">${o}</span>`).join('')}
          </div>
        </div>`;
      body.innerHTML =
        list('What a plan can READ', 'visibility', AM_OPS.read, 'text-sky-300')
        + list('What a plan can WRITE', 'edit', AM_OPS.write, 'text-emerald-300')
        + list('How a plan FLOWS', 'route', AM_OPS.flow, 'text-amber-300')
        + `<div class="rounded-2xl border border-white/[0.07] bg-black/20 p-3.5">
            <div class="font-mono text-[9.5px] text-zinc-500 leading-snug">
              Every write op has a preview row and runs through the same storage method the matching UI door uses — there is exactly one write path per surface.
              The combinations the matrix answers by construction: "set up a folder for a batch" → customize the folder, then the batch prompt.
              "These five models need this clip set" → customize on the selection, the animation section.
              "Reorganise the library" → a plan: find → folder → move / rename.
            </div>
          </div>`;
      return;
    }

    /* _amTab === 'doors' */
    const door = (icon, title, what, btnLabel, run, hint) => `
      <div class="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/25 hover:bg-black/40">
        <span class="material-symbols-outlined text-[16px] text-zinc-400 shrink-0">${icon}</span>
        <div class="flex-1 min-w-0 flex flex-col gap-0.5">
          <div class="font-mono text-[10.5px] font-bold text-zinc-100 truncate">${title}</div>
          <div class="font-mono text-[9px] text-zinc-500 leading-snug">${what}</div>
        </div>
        ${hint ? `<span class="font-mono text-[8.5px] text-zinc-600 shrink-0 max-w-[170px] truncate" title="${hint}">${hint}</span>` : ''}
        <button class="px-3 py-1.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[9.5px] font-bold tactile-btn shrink-0" data-am-door>${btnLabel}</button>
      </div>`;
    body.innerHTML = `
      <div class="rounded-2xl border border-white/[0.07] bg-black/20 p-3.5 flex flex-col gap-1.5">
        <div class="font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">Which prompt to copy for which round</div>
        ${door('all_inclusive', 'THE CONTEXT PACKAGE', 'the studio\u2019s own strata.context.v1 answer for the task: live build, geometry policy, the which-track table, this scope\u2019s assets, folders, textures, every resolved lock — built from the goal and the scope you pick', 'BUILD', amCopyRun('context'),
          'Move 1 of THE AI LOOP')}
        ${door('radar', 'THE AUDIT PLAN', 'the read-only first plan: query the tree, catalog, unfiled, textures, errors, validate — nothing changes; the report grounds the next plan in live data', 'COPY', amCopyRun('audit'),
          'Run it in the Plan Studio')}
        ${door('auto_awesome', 'THE PLAN PROMPT', 'every plan op, the real library, sectioned — the whole-automation ask', 'COPY', amCopyRun('runbook'),
          'Paste the plan JSON back into RUN A PLAN')}
        ${door('tune', 'THE SETTINGS PROMPT', 'db.settings.v1: one JSON that writes every scoped setting — palette, animation, defaults, export mapping', 'COPY', amCopyRun('settings'),
          'Paste the answer back on the amber APPLY button')}
        ${door('checklist', 'BATCH CUSTOMIZE', 'strata.customize.v1: one JSON for folder + selected assets — animation, style, textures, shapes, sizes, formats, names', 'OPEN', amCopyRun('customize'),
          'Copy the ask → paste the answer → preview → apply')}
        ${door('animation', 'THE ANIMATE ROUND', 'clips-only round trip for one rig or a whole folder, judged against the resolved animation lock', 'OPEN', amCopyRun('animate'),
          'Every clip with keys, events, fx and sfx')}
        ${door('texture', 'BATCH MAPPING', 'colour → texture bindings for a whole set in one JSON', 'OPEN', amCopyRun('mapping'),
          'Every named colour, every library texture')}
        ${door('forum', 'EVERY PROMPT, ONE SHELF', 'the prompt palette: every role, every door, copy any of them — or paste any reply where it belongs', 'OPEN', amCopyRun('palette'),
          'Ctrl+P')}
        <div class="font-mono text-[9px] text-zinc-500 leading-snug mt-1">
          The BUILD tab's own prompt (the single-asset grammar round) is built live on the BUILD tab — its COPY button there is the same text every batch door reads.
          Every door names what it changes in its own header; the CONFIGURATION tab above is the full map.
        </div>
      </div>`;
    body.querySelectorAll('[data-am-door]').forEach((b, i) => {
      // The rows are built in order; the run lives in data-order.
      const runs = [amCopyRun('context'), amCopyRun('audit'), amCopyRun('runbook'), amCopyRun('settings'), amCopyRun('customize'),
        amCopyRun('animate'), amCopyRun('mapping'), amCopyRun('palette')];
      b.addEventListener('click', runs[i] || (() => {}));
    });
  }

  window.openActionMatrix = openActionMatrix;
  window.closeActionMatrix = closeActionMatrix;
