/* =====================================================================
 * DesignBridge Studio - 17-wiring.js
 * N. UI wiring - tabs, buttons, keyboard, command palette.
 *                                            (2026.12.23-6)
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * N. UI WIRING
   * ===================================================================== */
  document.getElementById('min-left-pod').addEventListener('click', () => pods.toggle('left'));
  document.getElementById('left-pod-collapsed').addEventListener('click', () => pods.toggle('left'));
  document.getElementById('min-right-slab').addEventListener('click', () => pods.toggle('right'));
  document.getElementById('right-slab-collapsed').addEventListener('click', () => pods.toggle('right'));

  /* =====================================================================
   * (2026.12.6-1) THE NAME IN THE TOP CONSOLE, EDITED IN PLACE.
   * "can we make so that the name on the top console, when I double
   *  click it, I'm able to edit it directly from the top console" -
   * no opening the full rename JSON round for a one-word fix. The name
   * swaps to an input in place: Enter saves (the same PATCH the rename
   * dialog uses), Escape cancels, blur saves. An empty edit cancels.
   * ===================================================================== */
  (function wireHeaderInlineRename() {
    const nameEl = document.getElementById('header-project-name');
    if (!nameEl) return;
    let editing = false;
    async function saveRename(projectId, nextName, nameEl, prev) {
      const nm = String(nextName || '').trim();
      if (!nm) { nameEl.textContent = prev; return; }
      if (nm === prev) { nameEl.textContent = prev; return; }
      busyOn('RENAMING…', nm);
      try {
        const boot = await apiCall(`/api/projects/${encodeURIComponent(projectId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: nm }),
        });
        await afterMutation(boot, 'ASSET RENAMED', `${prev} → ${nm}`, 'ok');
      } catch (err) {
        nameEl.textContent = prev;
        toast('RENAME FAILED', err.message, 'err');
      } finally { busyOff(); }
    }
    function beginEdit() {
      if (editing) return;
      const p = getActiveProject();
      if (!p) return;
      editing = true;
      const prev = nameEl.textContent;
      const input = document.createElement('input');
      input.type = 'text';
      input.value = prev;
      input.spellcheck = false;
      input.className = 'bg-black/60 border border-emerald-400/40 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold text-white outline-none min-w-0 max-w-[240px] w-[180px]';
      input.title = 'Enter to save · Escape to cancel';
      nameEl.textContent = '';
      nameEl.appendChild(input);
      input.focus();
      input.select();
      let done = false;
      const finish = (commit) => {
        if (done) return;
        done = true;
        editing = false;
        const v = input.value;
        input.remove();
        if (commit) saveRename(p.id, v, nameEl, prev);
        else nameEl.textContent = prev;
      };
      input.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
    }
    nameEl.addEventListener('dblclick', beginEdit);
    // The whole pill is the target: the name truncates, the hit area
    // should not.
  })();

  /* HARDWARE BUFFER — folds to its title bar, and remembers folding.
     The numbers matter exactly when something feels wrong; the rest of
     the time they are three rows of furniture. */
  function setHwCollapsed(fold, silent = false) {
    const body = document.getElementById('hw-body');
    const chev = document.getElementById('hw-chevron');
    if (!body) return;
    body.classList.toggle('hidden', fold);
    // THE GLOW THAT BLINKED BEHIND THE PANELS: the activity sweep and the
    // pulse dot kept looping while the card was folded, glowing through
    // every gap around it. Folded now means VISUALLY STILL - the sweep
    // pauses and the dot stops pulsing until the card is open again.
    const card = document.getElementById('hw-buffer-card');
    if (card) card.classList.toggle('hw-folded', fold);
    if (chev) chev.textContent = fold ? 'expand_more' : 'expand_less';
    if (!silent) {
      try { localStorage.setItem('designbridge.hw.fold', fold ? '1' : '0'); } catch {}
      syncSettings({ hwCollapsed: fold });
    }
  }
  (function wireHwBuffer() {
    const t = document.getElementById('hw-toggle');
    if (!t) return;
    t.addEventListener('click', () => setHwCollapsed(
      !document.getElementById('hw-body').classList.contains('hidden')));
    let saved = null;
    try { saved = localStorage.getItem('designbridge.hw.fold'); } catch {}
    if (saved === '1') setHwCollapsed(true, true);
    // (2026.12.6-1) A SHORT WINDOW, NEVER FOLDED BEFORE: the left pod's
    // stack (cartridges + revisions + view + the card) outgrew the pod
    // and the card rendered clipped in half at the bottom - "the
    // hardware buffer is taking too much space". Until this user has
    // expressed a preference, a short window starts the card folded to
    // its title bar: one row, everything above it fits, and the fold,
    // PROFILER and DETACH keys are all still right there. The first
    // manual fold/unfold writes the preference and this never runs again.
    else if (saved === null && window.innerHeight < 980) setHwCollapsed(true, true);
  })();

  /* =====================================================================
   * BACKUPS — the SETUP card. List, take, restore. The server does the
   * work (boot snapshot + rotating timer); this is the operator's hand
   * on the same three verbs.
   * ===================================================================== */
  async function loadBackupList() {
    const host = document.getElementById('backup-list');
    if (!host) return;
    try {
      const r = await apiCall('/api/backups', { method: 'POST', body: '{}' });
      host.classList.remove('hidden');
      host.classList.add('flex');
      const rows = (r.backups || []);
      if (!rows.length) {
        host.innerHTML = '<div class="font-mono text-[9.5px] text-zinc-500 px-1">No backups yet — one is taken on every boot.</div>';
        return;
      }
      host.innerHTML = rows.map(b => {
        const when = b.when ? new Date(b.when * 1000) : null;
        const stamp = when ? when.toLocaleString() : '';
        return `<div class="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.07] min-w-0">
          <span class="material-symbols-outlined text-[12px] text-emerald-300 shrink-0">archive</span>
          <span class="font-mono text-[9.5px] text-zinc-300 truncate flex-1" title="${escapeHtml(b.name)}">${escapeHtml(b.name)}</span>
          <span class="font-mono text-[9px] text-zinc-500 shrink-0">${b.projects} asset(s) · ${Math.round((b.size || 0) / 1024)} KB</span>
          <button class="px-2 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] border border-white/10 font-mono text-[9px] font-semibold text-zinc-200 tactile-btn shrink-0" data-restore-bk="${escapeHtml(b.name)}" title="Put this snapshot back. A safety snapshot of the current state is taken first.">RESTORE</button>
        </div>`;
      }).join('');
      host.querySelectorAll('[data-restore-bk]').forEach(el =>
        el.addEventListener('click', async () => {
          const name = el.dataset.restoreBk;
          const sure = await askConfirm({
            title: 'RESTORE THIS BACKUP?',
            body: `${name}\nThe database and project files go back to this snapshot. A safety backup of the current state is written first.`,
            confirmLabel: 'RESTORE',
          });
          if (!sure) return;
          try {
            const r = await withBusy('RESTORING…', () => apiCall('/api/backups/restore', {
              method: 'POST', body: JSON.stringify({ name }),
            }));
            toast('BACKUP RESTORED',
              `${(r.files || 0)} file(s) back · ${r.reimported || 0} asset(s) reimported`, 'ok');
            const boot = await apiCall('/api/bootstrap', { method: 'GET' }, true);
            applyBootstrapState(boot);
            renderAll();
          } catch (err) { toast('RESTORE FAILED', err.message, 'err'); }
        }));
    } catch (err) {
      host.innerHTML = `<div class="font-mono text-[9.5px] text-red-300 px-1">${escapeHtml(err.message)}</div>`;
      host.classList.remove('hidden');
      host.classList.add('flex');
    }
  }

  (function wireBackups() {
    const now = document.getElementById('backup-now-btn');
    const list = document.getElementById('backup-refresh-btn');
    if (now) now.addEventListener('click', async () => {
      try {
        const r = await withBusy('WRITING THE BACKUP…', () => apiCall('/api/backups', {
          method: 'POST', body: JSON.stringify({ action: 'create' }),
        }));
        toast('BACKUP WRITTEN', `${r.name} · ${r.files || 0} file(s)`, 'ok');
        loadBackupList();
      } catch (err) { toast('BACKUP FAILED', err.message, 'err'); }
    });
    if (list) list.addEventListener('click', loadBackupList);
    // The card starts open with what exists, so "are my backups real?"
    // never needs a click to answer.
    setTimeout(loadBackupList, 1200);
  })();

  function setOrthoCollapsed(hidden, silent = false) {
    document.getElementById('ortho-blueprint-content').classList.toggle('hidden', hidden);
    const col = document.getElementById('ortho-blueprint-collapsed');
    col.classList.toggle('hidden', !hidden);
    col.classList.toggle('flex', hidden);
    // (2026.12.6-1) The status dot lived inside the header button, which
    // is gone - the strip's own visibility is its own status now, so the
    // dot update is guarded rather than trusted.
    const dot = document.getElementById('ortho-status-dot');
    if (dot) {
      dot.classList.toggle('bg-emerald-400', !hidden);
      dot.classList.toggle('bg-zinc-500', hidden);
    }
    if (!silent) syncSettings({ orthoCollapsed: hidden });
  }
  const toggleOrtho = () => {
    setOrthoCollapsed(!document.getElementById('ortho-blueprint-content').classList.contains('hidden'));
    // The BUILD inspector yields the band above the dock to the ortho
    // strip, so it has to be re-shown/hidden whenever the strip folds.
    if (typeof renderBuildHud === 'function') renderBuildHud();
  };
  document.getElementById('min-ortho-btn').addEventListener('click', toggleOrtho);
  document.getElementById('ortho-blueprint-collapsed').addEventListener('click', toggleOrtho);
  // (2026.12.6-1) The header's 2D_ORTHO button is gone (one home per
  // feature - the strip's own pill above the dock). The same round stays
  // on the keyboard (O) for anyone who looked for the button first.
  window.addEventListener('keydown', e => {
    if (e.key.toLowerCase() !== 'o' || e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = document.activeElement
      && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (typing) return;
    toggleOrtho();
  });

  function setDockCollapsed(hidden, silent = false) {
    document.getElementById('bottom-dock-content').classList.toggle('hidden', hidden);
    const col = document.getElementById('bottom-dock-collapsed');
    col.classList.toggle('hidden', !hidden);
    col.classList.toggle('flex', hidden);
    // (2026.12.6-1) The open dock owns the true bottom corners, so the
    // corner tabs bar rides ABOVE it; the collapsed dock frees them again.
    // The body class is the one truth both sides read (CSS placement +
    // 73-windows.js).
    document.body.classList.toggle('db-dock-open', !hidden);
    if (window.dbTabPlace) window.dbTabPlace();
    if (!silent) syncSettings({ dockCollapsed: hidden });
  }
  const toggleDock = () => setDockCollapsed(!document.getElementById('bottom-dock-content').classList.contains('hidden'));
  document.getElementById('min-bottom-dock').addEventListener('click', toggleDock);
  document.getElementById('bottom-dock-collapsed').addEventListener('click', toggleDock);

  function switchRightTab(tab, silent = false) {
    state.activeRightTab = tab;
    document.querySelectorAll('.right-tab-btn').forEach(b => {
      const on = b.dataset.tab === tab;
      b.className = `right-tab-btn flex-1 py-1 px-1.5 rounded-full font-mono text-[10.5px] tactile-btn ${on ? 'font-semibold bg-white/15 text-white border border-white/20' : 'font-medium text-zinc-400 hover:text-zinc-200'}`;
    });
    // (2026.12.18-6) the clock key at the rail's end is NOT a .right-tab-btn
    // (it must keep its icon shape), so it is painted by hand: lit when the
    // history panel it opens is the active one.
    const histBtn = document.getElementById('history-rail-btn');
    if (histBtn) {
      const on = tab === 'history';
      histBtn.className = 'w-7 h-7 rounded-full flex items-center justify-center tactile-btn shrink-0 '
        + (on ? 'bg-white/15 text-white border border-white/20'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.08]');
    }
    document.querySelectorAll('.right-tab-panel').forEach(p => {
      const on = p.dataset.panel === tab;
      p.classList.toggle('hidden', !on);
      p.classList.toggle('flex', on);
    });
    if (tab === 'diff') renderDiff();
    if (tab === 'history') renderChatHistory();
    // The shelf is generated, so restoring the saved tab without this left
    // it empty until the tab was clicked again.
    if (tab === 'prompts') renderPromptShelf();
    if (!silent) syncSettings({ activeRightTab: tab });
  }
  document.querySelectorAll('.right-tab-btn').forEach(b => b.addEventListener('click', () => {
    switchRightTab(b.dataset.tab);
    if (b.dataset.tab === 'prompts') renderPromptShelf();
  }));
  const historyRailBtn = document.getElementById('history-rail-btn');
  if (historyRailBtn) historyRailBtn.addEventListener('click', () => switchRightTab('history'));

  // The two that set the AI up for the whole chat, in order, as one paste.
  document.getElementById('copy-setup-pair-btn').addEventListener('click', async e => {
    const btn = e.currentTarget;
    try {
      const txt = await withBusy('BUILDING BOTH PROMPTS…', async () => {
        const a = await shelfText('context');
        const b2 = await shelfText('briefguide');
        return `${a}\n\n${'='.repeat(70)}\n\n${b2}`;
      });
      await copyTextRobust(txt);
      btn.classList.add('ring-2', 'ring-white/60');
      setTimeout(() => btn.classList.remove('ring-2', 'ring-white/60'), 700);
      toast('BOTH COPIED', `${txt.length.toLocaleString()} chars — paste at the top of a new AI chat`, 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  });

  document.querySelectorAll('.mode-switch-btn').forEach(b => b.addEventListener('click', async () => {
    state.activeMode = b.dataset.mode;
    syncSettings({ activeMode: state.activeMode });
    renderAll(); await refreshPromptPreview();
    toast('MODE SWITCHED', `Now in ${b.dataset.mode.replace('_', ' ').toUpperCase()} mode`);
  }));
  document.getElementById('toggle-autofork').addEventListener('change', e => syncSettings({ autoFork: e.target.checked }));
  document.getElementById('ctx-include-report').addEventListener('change', async e => { syncSettings({ includeReport: e.target.checked }); await refreshPromptPreview(); });
  document.getElementById('ctx-full-dsl').addEventListener('change', async e => { syncSettings({ fullDslSpec: e.target.checked }); await refreshPromptPreview(); });
  document.getElementById('ctx-system').addEventListener('change', async e => {
    syncSettings({ systemContext: e.target.checked });
    await refreshPromptPreview();
    toast(e.target.checked ? 'BRIEFING ON' : 'BRIEFING OFF',
      e.target.checked ? 'The AI is told what the system is and what files come out'
                       : 'Shorter prompt — only do this if the AI was already briefed',
      e.target.checked ? 'ok' : 'warn');
  });

  // Copy the briefing on its own, for pasting once into a long-running chat.
  document.getElementById('copy-context-btn').addEventListener('click', async () => {
    if (!requireServer()) return;
    try {
      const r = await apiCall('/api/context');
      await copyTextRobust(r.context);
      toast('BRIEFING COPIED',
        `${r.length.toLocaleString()} chars. This has NO grammar — paste it first, then send a full prompt (COPY FULL) for the AI to work from.`, 'warn');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  });

  document.getElementById('toggle-dsl-btn').addEventListener('click', () => {
    const well = document.getElementById('prompt-peek-well');
    const hidden = well.classList.toggle('hidden');
    document.getElementById('dsl-toggle-label').textContent = hidden ? 'PEEK PROMPT' : 'HIDE PROMPT';
  });
  // (2026.12.6-6) THE PROMPT IS NOT LOCKED: EDIT hands the compiled text
  // over for hand-tuning; DONE hands it back. The badge says MANUAL EDITS
  // the whole time, and COPY FULL / RUN AI use the edited text.
  document.getElementById('edit-prompt-btn').addEventListener('click', () => {
    if (state.promptEdited) exitPromptEditMode();
    else {
      // Peeking first so the swap is visible rather than two hidden boxes.
      const pre = document.getElementById('prompt-peek-well');
      if (pre.classList.contains('hidden')) pre.classList.remove('hidden');
      enterPromptEditMode();
      toast('PROMPT UNLOCKED', 'Hand-edit away — COPY FULL copies this text; regenerating overwrites it.', 'ok');
    }
  });
  document.getElementById('prompt-edit-well').addEventListener('input', () => {
    const ta = document.getElementById('prompt-edit-well');
    state.promptText = ta.value;      // edits are live: COPY FULL and RUN AI see them
  });
  document.getElementById('copy-dsl-btn').addEventListener('click', async () => {
    const text = currentPromptText() || await buildEngineeredPrompt();
    try { await copyTextRobust(text); } catch {}
    toast('PROMPT COPIED', `${text.length.toLocaleString()} chars — paste into your AI, then drop the reply in Step 2`, 'ok');
  });

  document.getElementById('run-llm-btn').addEventListener('click', async () => {
    if (!requireServer()) return;
    if (!state.settings.llmEnabled || !state.settings.llmEndpoint) {
      openSettings();
      toast('CONFIGURE RELAY', 'Enable the relay and set your Ollama / OpenAI / Gemini endpoint first', 'warn');
      return;
    }
    const btn = document.getElementById('run-llm-btn');
    const lbl = document.getElementById('run-llm-label');
    btn.disabled = true; lbl.textContent = 'RUNNING…';
    try {
      const prompt = state.promptText || await buildEngineeredPrompt();
      const r = await apiCall('/api/llm/run', { method: 'POST', body: JSON.stringify({ prompt }) });
      const raw = r.rawAiResponse || '';
      document.getElementById('ai-cassette-input').value = raw;
      toast('RESPONSE RECEIVED', `${raw.length.toLocaleString()} chars loaded into Step 2`, 'ok');
      if (state.settings.llmAutoCompile && raw.trim()) {
        await compileAndCommit(raw, document.getElementById('commit-note-input').value.trim());
      }
    } catch (err) { toast('RELAY ERROR', err.message, 'err'); }
    finally { btn.disabled = false; lbl.textContent = 'RUN AI'; }
  });

  /* --- The request box: editable at all times -------------------------
   * The old build captured the instruction once from the bottom bar, cleared
   * it, and then displayed it as read-only text — so the request could never
   * be revised. Now the textarea *is* the instruction: it is saved per asset
   * as you type and the prompt rebuilds behind it.
   * ------------------------------------------------------------------- */
  const instEl = document.getElementById('operator-instruction');
  const instState = document.getElementById('instruction-state');
  let instTimer = null;

  function instructionKey() {
    const p = getActiveProject();
    return p ? `designbridge.instruction.${p.id}` : null;
  }
  function saveInstruction() {
    const k = instructionKey();
    if (k) { try { localStorage.setItem(k, state.lastInstruction || ''); } catch {} }
  }
  function loadInstruction() {
    const k = instructionKey();
    if (!k) return '';
    try { return localStorage.getItem(k) || ''; } catch { return ''; }
  }

  instEl.addEventListener('input', () => {
    if (instEl.value.trim()) freshFrom = null;
    state.lastInstruction = instEl.value;
    renderBuildHeader();
    instState.textContent = 'editing…';
    if (instTimer) clearTimeout(instTimer);
    instTimer = setTimeout(async () => {
      saveInstruction();
      await refreshPromptPreview();
      instState.textContent = 'saved · prompt rebuilt';
      setTimeout(() => { if (instState.textContent.startsWith('saved')) instState.textContent = 'saved'; }, 1800);
    }, 450);
  });
  // Ctrl/Cmd+Enter rebuilds immediately
  instEl.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); applyInstruction(); }
  });

  async function applyInstruction() {
    state.lastInstruction = instEl.value;
    saveInstruction();
    renderAll();
    await refreshPromptPreview();
    const well = document.getElementById('prompt-peek-well');
    well.classList.remove('hidden');
    document.getElementById('dsl-toggle-label').textContent = 'HIDE PROMPT';
    instState.textContent = 'saved';
    toast('PROMPT REBUILT',
      API.LIVE ? `${(state.promptText || '').length.toLocaleString()} chars — ready to copy`
               : 'Offline fallback only — start the server for the real prompt',
      API.LIVE ? 'ok' : 'warn');
  }
  document.getElementById('instruction-apply').addEventListener('click', applyInstruction);
  document.getElementById('instruction-clear').addEventListener('click', async () => {
    instEl.value = ''; state.lastInstruction = '';
    saveInstruction(); await refreshPromptPreview();
    instState.textContent = 'cleared';
    instEl.focus();
  });
  document.getElementById('mode-example-use').addEventListener('click', async () => {
    const p = getActiveProject(); if (!p) return;
    const ex = MODE_INFO[state.activeMode].example[p.track] || MODE_INFO[state.activeMode].example.model;
    instEl.value = ex;
    await applyInstruction();
  });

  // The bottom bar now APPENDS to the request instead of replacing it.
  async function appendToRequest() {
    const inp = document.getElementById('prompt-input');
    const add = inp.value.trim();
    if (!add) { instEl.focus(); return; }
    const cur = instEl.value.trim();
    instEl.value = cur ? `${cur}\n${add}` : add;
    inp.value = '';
    await applyInstruction();
  }
  document.getElementById('build-prompt-btn').addEventListener('click', appendToRequest);
  document.getElementById('prompt-input').addEventListener('keydown', e => { if (e.key === 'Enter') appendToRequest(); });

  document.getElementById('paste-clipboard-btn').addEventListener('click', async () => {
    try {
      document.getElementById('ai-cassette-input').value = await navigator.clipboard.readText();
      toast('PASTED', 'Ready to compile');
    } catch { toast('CLIPBOARD BLOCKED', 'Use Ctrl+V inside the response box', 'warn'); }
  });
  document.getElementById('paste-sample-btn').addEventListener('click', () => {
    const p = getActiveProject(); if (!p) return;
    const samples = {
      model: `Here is the revision with a rounder chest, a hex-core and a dome visor:\n\`\`\`\nmodel "${p.name}"\nbone torso pivot=(0,0,0)\n  box from=(-6,10,-4) to=(6,24,4) color=#2d323f\n  cyl at=(0,26,0) r=4 h=2 r2=2.5 color=#3a4048\nbone head pivot=(0,28,0) parent=torso\n  dome at=(0,0,0) r=4 h=3 color=#1e222b\n  hexagon at=(0,2.5,0) r=1.5 h=1 spin=30 color=#ef4444\nbone left_arm pivot=(-6,23,0) parent=torso\n  box from=(-9,4,-2) to=(-6,23,2) color=#1e222b\n  sphere at=(-7.5,2,0) r=1.5 color=#2d323f\nbone right_arm pivot=(6,23,0) parent=torso\n  box from=(6,4,-2) to=(9,23,2) color=#1e222b\n  sphere at=(7.5,2,0) r=1.5 color=#2d323f\n\`\`\`\nShaped primitives (cyl, dome, sphere, hexagon, cone, wedge, prism) ride the same bones as boxes; array count= stamps copies. Legs untouched.`,
      prop: `Thicker wall and a taller body:\n\`\`\`\ndesign "${p.name}" units=mm\n\nprofile shell\n  path (0,0) (24,0) (24,60) (24-$wall.thick,60) (24-$wall.thick,$wall.thick) (0,$wall.thick)\n\nsolid body from=shell revolve segments=64\n\nassembly\n  part body at=(0,0,0)\n\`\`\``,
      texture: `More pitting and stronger veins:\n\`\`\`\ntexture "${p.name}" size=16 metallic=0.6 roughness=0.75\nfill color=#52525b\nnoise dark=#3f3f466a light=#71717a6a scale=3 amount=0.55\nscatter color=#9a3412 amount=0.28 seed=4\nveins color=#b45309 scale=4 amount=0.18 seed=7\nbevel light=0.12 dark=0.2\noutline color=#27272a\n\`\`\``,
    };
    document.getElementById('ai-cassette-input').value = samples[p.track] || samples.model;
    document.getElementById('commit-note-input').value = 'Sample revision';
    toast('SAMPLE LOADED', 'Valid grammar for this track — press COMPILE');
  });
  document.getElementById('compile-btn').addEventListener('click', () =>
    compileAndCommit(document.getElementById('ai-cassette-input').value, document.getElementById('commit-note-input').value.trim()));

  document.getElementById('copy-raw-dsl-btn').addEventListener('click', async () => {
    try { await copyTextRobust(document.getElementById('direct-dsl-editor').value); } catch {}
    toast('SOURCE COPIED', 'Active document copied');
  });
  document.getElementById('recompile-direct-dsl-btn').addEventListener('click', () => {
    compileAndCommit(document.getElementById('direct-dsl-editor').value, 'Manual source edit');
    switchRightTab('workbench');
  });
  document.getElementById('send-report-to-fix-btn').addEventListener('click', async () => {
    state.activeMode = 'fix';
    syncSettings({ activeMode: 'fix' });
    switchRightTab('workbench');
    renderAll(); await refreshPromptPreview();
    document.getElementById('prompt-peek-well').classList.remove('hidden');
    document.getElementById('dsl-toggle-label').textContent = 'HIDE PROMPT';
    toast('FIX PROMPT READY', 'The compiler diagnostics are attached to Step 1', 'ok');
  });
  // (2026.12.6-6) COPY THE PROBLEMS RIGHT AWAY — no fix round needed, no
  // mode switch, no detour: the report text itself, one button. The fix
  // prompt above stays exactly as it was.
  document.getElementById('copy-problems-btn').addEventListener('click', async () => {
    const c = getActiveCommit();
    const text = (c && c.report) || '';
    if (!text) { toast('NOTHING TO COPY', 'This revision has no compiler report yet.', 'warn'); return; }
    try { await copyTextRobust(text); } catch {}
    toast('PROBLEMS COPIED', `${text.length.toLocaleString()} chars of compiler report — every error line with its fix hint`, 'ok');
  });

  // Exports
  function triggerExport(fmt) {
    const p = getActiveProject(); const c = getActiveCommit();
    if (!p || !c || !requireServer()) return;
    if (fmt !== 'repo' && c.status !== 'PASS') {
      toast('NOTHING TO EXPORT', 'This revision does not compile. Fix the errors first — a broken design has no valid asset.', 'warn');
      return;
    }
    const url = fmt === 'repo'
      ? `${API.BASE}/api/export/${encodeURIComponent(p.id)}/repo.zip`
      : `${API.BASE}/api/export/${encodeURIComponent(p.id)}/${encodeURIComponent(c.id)}/${encodeURIComponent(fmt)}`;
    downloadFrom(url,
      fmt === 'repo' ? 'PACKING REPOSITORY…' : `EXPORTING ${fmt.toUpperCase()}…`,
      fmt === 'repo' ? `${p.name} — every revision` : `${p.name}@${c.tag}`)
      .then(res => toast('DOWNLOADED', `${res.name} · ${prettyBytes(res.bytes)}`, 'ok'))
      .catch(err => toast('EXPORT FAILED', err.message, 'err'));
  }
  document.querySelectorAll('.export-btn').forEach(b => b.addEventListener('click', () => triggerExport(b.dataset.format)));

  // Branch map modal
  const dagModal = document.getElementById('branch-map-modal');
  function openBranchMap() {
    if (!getActiveProject()) return;
    state.selectedDagCommitId = getActiveProject().headCommitId;
    dagModal.classList.remove('hidden'); dagModal.classList.add('flex');
    renderBranchMap();
  }
  function closeBranchMap() { dagModal.classList.add('hidden'); dagModal.classList.remove('flex'); }
  // (2026.12.5-3) the header BRANCHES pill is gone; the map opens from
  // the VERSIONS window, the left pod's MAP button, and the B key.
  window.openBranchMap = openBranchMap;
  /* LIST / GRID and STILL / ANIM: the library view and the hover preview
   * behaviour. Grid shows every asset as a preview card; ANIM makes the
   * hover pane play the asset's first clip instead of its still form. */
  (function wireLibraryView() {
    const listBtn = document.getElementById('lib-view-list');
    const gridBtn = document.getElementById('lib-view-grid');
    const animBtn = document.getElementById('lib-anim-btn');
    if (!listBtn || !gridBtn) return;
    const paint = () => {
      const grid = (state.settings.libraryView || 'list') === 'grid';
      listBtn.className = 'w-6 h-6 flex items-center justify-center tactile-btn ' + (grid ? 'text-zinc-500' : 'bg-white/20 text-white');
      gridBtn.className = 'w-6 h-6 flex items-center justify-center tactile-btn ' + (grid ? 'bg-white/20 text-white' : 'text-zinc-500');
      if (animBtn) {
        const on = !!state.settings.libraryAnim;
        animBtn.className = 'w-6 h-6 rounded-full border flex items-center justify-center tactile-btn '
          + (on ? 'bg-sky-400/25 text-sky-200 border-sky-400/40' : 'bg-white/[0.06] text-zinc-400 hover:text-white border-white/10');
        animBtn.title = on
          ? 'Hover previews PLAY the first animation clip (click for still)'
          : 'Hover previews show the still, spinning form (click to play animation)';
      }
    };
    listBtn.addEventListener('click', () => {
      if (state.settings.libraryView !== 'list') { state.settings.libraryView = 'list'; syncSettings({ libraryView: 'list' }); paint(); renderAll(); }
    });
    gridBtn.addEventListener('click', () => {
      if (state.settings.libraryView !== 'grid') {
        state.settings.libraryView = 'grid'; syncSettings({ libraryView: 'grid' });
        // Cards need more room than rows: if the pane is still at a
        // list-sized height, lift it rather than showing one card and a
        // half. An operator who chose their own height keeps it.
        if (currentSplit() <= 260) { state.settings.assetPaneH = 360; applySplit(360); syncSettings({ assetPaneH: 360 }); }
        paint(); renderAll();
      }
    });
    if (animBtn) animBtn.addEventListener('click', () => {
      state.settings.libraryAnim = !state.settings.libraryAnim;
      syncSettings({ libraryAnim: state.settings.libraryAnim });
      paint();
    });
    paint();
  })();

  (function wireStageBar() {
    const z = document.getElementById('sb-zone');
    if (!z) return;
    z.addEventListener('change', () => {
      activeZone = z.value;
      buildCut = null;                 // a zone and a cut fight each other
      refreshBuildView();
      const zz = zonesOf().find(x => x.name === activeZone);
      if (zz) toast('LOOKING AT', `${zz.name} — level ${zz.level}, ${zz.kind}`, 'ok');
    });
    document.getElementById('sb-cut').addEventListener('input', e => {
      const [lo, hi] = buildLevels();
      const v = parseInt(e.target.value, 10);
      buildCut = (v >= hi) ? null : v;
      activeZone = '';
      refreshBuildView();
    });
    document.getElementById('sb-lit').addEventListener('click', () => {
      document.getElementById('cam-lit').click();
      renderStageBar();
    });
    document.getElementById('sb-heat').addEventListener('click', () => {
      buildHeat = !buildHeat;
      if (buildHeat && litMode) { litMode = false; markToggle('cam-lit', false); }
      refreshBuildView();
    });
    document.getElementById('sb-sun').addEventListener('click', () => {
      sunOn = !sunOn;
      applySun();
      renderStageBar();
      syncSettings({ sunOn, sunAzi, sunEle, skyLevel });
    });
    const slide = (id, set) => document.getElementById(id).addEventListener('input', e => {
      set(parseInt(e.target.value, 10));
      applySun(); renderStageBar();
      syncSettings({ sunOn, sunAzi, sunEle, skyLevel });
    });
    slide('sb-azi', v => { sunAzi = v; });
    slide('sb-ele', v => { sunEle = v; });
    slide('sb-sky', v => { skyLevel = v; });
    // The left rail already holds the asset list and the revisions, so this
    // folds away: it is a control you set and then stop looking at.
    const vcol = document.getElementById('view-collapse');
    vcol.addEventListener('click', () => {
      setViewFold(!viewFolded);
      syncSettings({ viewFolded });
    });
    setViewFold(viewFolded);
    document.getElementById('sb-edges').addEventListener('click', () => {
      showEdges = !showEdges;
      applyEdges();
      renderStageBar();
      syncSettings({ showEdges });
    });
    // THE MEASURE MODE (2026.12.5-2): bounding box + W/H/L dimension lines.
    // 'M' does the same thing when the viewport has the focus and nothing
    // is being typed.
    document.getElementById('sb-dims').addEventListener('click', () => toggleDims());
    // (2026.12.23-6) THE SCALE REFERENCE: the 2.1 m wireframe human +
    // the 1 m / 2 m ground rings + the metre ladder - the visual answer
    // to "a giant and a pistol look identical because the camera fits
    // them both". Next to MEASURE in the DISPLAY panel, same wiring.
    document.getElementById('sb-scaleref').addEventListener('click', () => toggleScaleRef());
    window.addEventListener('keydown', e => {
      if ((e.key || '').toLowerCase() !== 'm' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing(e.target)) return;
      const pod = document.getElementById('sb-stage-buttons');
      if (!pod || pod.classList.contains('hidden')) return;   // no 3D asset on stage
      e.preventDefault();
      toggleDims();
    });
    document.getElementById('sb-gizmo').addEventListener('click', () => {
      if (!sunOn) return;
      sunGizmo = !sunGizmo;
      applySunMarker();
      renderStageBar();
      syncSettings({ sunOn, sunAzi, sunEle, skyLevel, sunGizmo });
    });
  })();

  document.getElementById('top-project-btn').addEventListener('click', e => projectMenu(e));
  document.getElementById('palsheet-close').addEventListener('click', () => {
    const m = document.getElementById('palsheet-modal');
    m.classList.add('hidden'); m.classList.remove('flex');
  });
  document.getElementById('palsheet-modal').addEventListener('click', e => {
    if (e.target.id === 'palsheet-modal') { e.target.classList.add('hidden'); e.target.classList.remove('flex'); }
  });
  document.getElementById('blockshape-on').addEventListener('change', async e => {
    const p = getActiveProject(); if (!p) return;
    try {
      const r = await apiCall('/api/blockshape/mode', {
        method: 'POST', body: JSON.stringify({ projectId: p.id, on: e.target.checked }),
      });
      state.blockShape = !!r.on;
      await checkBlockShape();
      await refreshPromptPreview();
      toast(state.blockShape ? 'BLOCK SHAPE MODE' : 'NORMAL MODEL',
        state.blockShape ? 'One block, 1/8 m grid, exports shape.json' : 'Full freedom again', 'ok');
    } catch (err) { toast('COULD NOT SWITCH', err.message, 'err'); }
  });
  document.getElementById('prjhist-close').addEventListener('click', () => {
    const m = document.getElementById('prjhist-modal');
    m.classList.add('hidden'); m.classList.remove('flex');
  });
  document.getElementById('prjhist-modal').addEventListener('click', e => {
    if (e.target.id === 'prjhist-modal') {
      e.target.classList.add('hidden'); e.target.classList.remove('flex');
    }
  });

  document.getElementById('left-open-map-btn').addEventListener('click', openBranchMap);
  document.getElementById('close-branch-map-btn').addEventListener('click', closeBranchMap);
  dagModal.addEventListener('click', e => { if (e.target === dagModal) closeBranchMap(); });
  document.getElementById('quick-fork-btn').addEventListener('click', () => { const c = getActiveCommit(); if (c) promptFork(c.id); });
  document.getElementById('dag-new-branch-btn').addEventListener('click', () => promptFork(state.selectedDagCommitId));
  document.getElementById('dag-checkout-btn').addEventListener('click', () => { checkoutCommit(state.selectedDagCommitId); closeBranchMap(); });
  document.getElementById('dag-edit-from-btn').addEventListener('click', async () => {
    await checkoutCommit(state.selectedDagCommitId, true);
    state.activeMode = 'edit'; syncSettings({ activeMode: 'edit' });
    switchRightTab('workbench'); renderAll(); await refreshPromptPreview();
    closeBranchMap();
  });
  document.getElementById('dag-diff-btn').addEventListener('click', () => {
    const head = getActiveProject().headCommitId;
    closeBranchMap(); switchRightTab('diff');
    populateDiffSelectors(state.selectedDagCommitId, head);
  });
  document.getElementById('dag-merge-btn').addEventListener('click', () => {
    const sel = getActiveProject().commits.find(c => c.id === state.selectedDagCommitId);
    if (sel) mergeIntoMain(sel);
  });

  // New asset modal
  const newModal = document.getElementById('new-design-modal');
  /* The tree's open/closed state. Folders default open so nothing a person
   * filed disappears on them; assets default closed because their revisions
   * are a detail you ask for. Only the exceptions are stored. */
  function treeToggled() {
    if (!Array.isArray(state.settings.treeToggled)) state.settings.treeToggled = [];
    return state.settings.treeToggled;
  }
  function treeOpen(key) {
    const flipped = treeToggled().includes(key);
    return key.startsWith('asset:') ? flipped : !flipped;
  }
  function treeToggle(key) {
    const list = treeToggled();
    const i = list.indexOf(key);
    if (i < 0) list.push(key); else list.splice(i, 1);
    syncSettings({ treeToggled: list.slice() });
    renderAll();
  }

  /* Sorting the tree. Alphabetical is the right default and the wrong only
   * option: when you are looking for the thing you made ten minutes ago, or
   * the one you have iterated on twenty times, the name is the least useful
   * key there is. */
  const ASSET_SORTS = {
    name:     ['NAME',     (a, b) => a.name.localeCompare(b.name)],
    track:    ['TYPE',     (a, b) => resolvedTrack(a).localeCompare(resolvedTrack(b)) || a.name.localeCompare(b.name)],
    created:  ['OLDEST',   (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.name.localeCompare(b.name)],
    newest:   ['NEWEST',   (a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')) || a.name.localeCompare(b.name)],
    versions: ['VERSIONS', (a, b) => commitCountOf(b) - commitCountOf(a) || a.name.localeCompare(b.name)],
  };
  function assetSorter() {
    const key = state.settings.assetSort || 'name';
    return (ASSET_SORTS[key] || ASSET_SORTS.name)[1];
  }

  /* (2026.12.23-6) SORT MUST REACH THE FOLDERS. "...an alphabetical
   * order, but if I then choose NEWEST sorting it is only applied to
   * the models and not the folders" - the folder rows were hardcoded
   * to localeCompare at every level while the assets honoured the sort
   * menu. folderSorter() honours the SAME setting against each node's
   * recursive aggregates (15-render.js derives them during the tree
   * walk: latest = newest updatedAt||createdAt anywhere under it,
   * earliest = oldest createdAt, revs = total revision count), so:
   *   name     -> the folder's own name (the old behaviour, still the
   *               default and the tiebreak of every other mode)
   *   newest   -> latest change anywhere under the folder, newest first
   *   created  -> the folder's earliest creation, oldest first
   *   versions -> total revisions under it, most first
   *   track    -> a folder has no one track, so it falls back to name
   * A folder that contains nothing sorts as if its dates were '' - it
   * cannot beat a folder with anything in it, which is the honest read. */
  function folderSorter() {
    const key = state.settings.assetSort || 'name';
    const nm = (a, b) => (a.name || '').localeCompare(b.name || '');
    const agg = (n, f) => String(((n && n.agg) || {})[f] || '');
    switch (key) {
      case 'newest':  return (a, b) => agg(b, 'latest').localeCompare(agg(a, 'latest')) || nm(a, b);
      case 'created': return (a, b) => agg(a, 'earliest').localeCompare(agg(b, 'earliest')) || nm(a, b);
      case 'versions': return (a, b) => (((b.agg || {}).revs || 0) - ((a.agg || {}).revs || 0)) || nm(a, b);
      case 'track':   return nm;   // no one track to compare - name is the stable key
      default:        return nm;   // 'name'
    }
  }

  function folderPaths() {
    const set = new Set();
    const add = str => {
      const segs = String(str || '').split('/').map(x => x.trim()).filter(Boolean);
      segs.forEach((_, i) => set.add(segs.slice(0, i + 1).join('/')));
    };
    // Declared folders as well as the ones assets imply, so an empty folder
    // can be picked as a destination rather than having to be retyped.
    (state.folders || []).forEach(add);
    Object.values(state.projects).forEach(p => add(p.folder));
    return [...set].sort((a, b) => a.localeCompare(b));
  }

  function folderOptionsHtml() {
    const esc = s => escapeHtml(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const folders = folderPaths();
    return [
      `<option value="">— Unfiled —</option>`,
      ...folders.map(f => `<option value="${esc(f)}">${escapeHtml(f)}</option>`),
      `<option value="__new__">＋ New folder…</option>`,
    ].join('');
  }
  function toggleNewFolderInput() {
    const sel = document.getElementById('new-design-folder-select');
    const wrap = document.getElementById('new-design-folder-new-wrap');
    const custom = document.getElementById('new-design-folder');
    if (!sel || !wrap || !custom) return;
    const isNew = sel.value === '__new__';
    wrap.classList.toggle('hidden', !isNew);
    if (!isNew) custom.value = '';
    renderNewFolderPreview();
  }

  /* ------------------------------------------------------------------ *
   * (2026.12.5-3) WHAT THIS FOLDER WILL APPLY. "whats going to be
   * modified because of the style and every config about that project
   * folder location when creating a model and selecting that folder as
   * the destination??? does it include everything in detail???" Yes:
   * one /api/folder/preview call renders EVERYTHING the destination
   * folder applies - the style lock (whole ladder + winner), the
   * required animation clips, every scoped default (slot bindings,
   * block shape, target size, style budget), and the export format
   * mapping - in the dialog, BEFORE anything is created.
   * ------------------------------------------------------------------ */
  let _newFolderPreviewSeq = 0;
  async function renderNewFolderPreview() {
    const host = document.getElementById('new-design-folder-preview');
    if (!host) return;
    const sel = document.getElementById('new-design-folder-select');
    const custom = document.getElementById('new-design-folder');
    const folder = sel && sel.value === '__new__'
      ? ((custom || {}).value || '').trim()
      : (sel ? sel.value : '').trim();
    const seq = ++_newFolderPreviewSeq;
    if (!folder) {
      host.classList.add('hidden');
      host.innerHTML = '';
      return;
    }
    host.classList.remove('hidden');
    host.innerHTML = '<div class="font-mono text-[9px] text-zinc-500">reading the folder\u2019s config…</div>';
    let r;
    try {
      r = await apiCall('/api/folder/preview', {
        method: 'POST', body: JSON.stringify({ folder }),
      }, true);
    } catch (err) {
      host.innerHTML = `<div class="font-mono text-[9px] text-amber-200/70">could not read the folder\u2019s config: ${escapeHtml(err.message)}</div>`;
      return;
    }
    if (seq !== _newFolderPreviewSeq) return;   // a newer pick already paints

    const row = (icon, label, valueHtml) => `
      <div class="flex items-start gap-2">
        <span class="material-symbols-outlined text-[12px] text-sky-300/80 shrink-0 mt-[1px]">${icon}</span>
        <div class="min-w-0 flex flex-col gap-0.5">
          <span class="font-mono text-[9px] font-bold text-zinc-300 uppercase tracking-wide">${label}</span>
          <div class="font-mono text-[9px] text-zinc-400 leading-snug">${valueHtml}</div>
        </div>
      </div>`;
    const ladder = (chain) => (chain || []).map(c =>
      `<span class="px-1.5 py-0.5 rounded-full font-mono text-[8.5px] border ${
        c.winner ? 'bg-amber-400/20 text-amber-200 border-amber-400/40'
        : c.set ? 'bg-white/[0.08] text-zinc-200 border-white/18'
        : 'bg-white/[0.02] text-zinc-600 border-white/[0.06]'}">${escapeHtml(c.label || c.scope)}${c.set ? ' •' : ''}</span>`)
      .join('<span class="material-symbols-outlined text-[9px] text-zinc-600">chevron_right</span>');

    const parts = [];
    // The style lock: the whole ladder, the winner first-line, and the
    // full text behind a details toggle (everything in detail).
    const locks = r.locks || {};
    const setLevels = (locks.chain || []).filter(c => c.set);
    parts.push(row('lock', setLevels.length ? 'Style lock (from ' + escapeHtml((setLevels[setLevels.length - 1] || {}).label || 'scope') + ')' : 'Style lock',
      setLevels.length
        ? `<div>${ladder(locks.chain)}</div>
           <div class="mt-0.5 text-zinc-300 whitespace-pre-wrap max-h-24 overflow-y-auto">${escapeHtml(locks.text || '')}</div>`
        : 'nothing locked — style is free'));
    // The animation lock: every required clip + its description.
    const anim = r.animLock || {};
    const clips = anim.clips || [];
    parts.push(row('animation', clips.length ? `Required animations (${clips.length})` : 'Required animations',
      clips.length
        ? clips.map(c => `<div class="text-zinc-300"><span class="text-sky-300">${escapeHtml(c.name)}</span>${c.desc ? ` — ${escapeHtml(c.desc)}` : ''}</div>`).join('')
          + (anim.notes ? `<div class="mt-0.5 text-zinc-500">notes: ${escapeHtml(anim.notes)}</div>` : '')
        : 'no animation requirements'));
    // The scoped defaults: slot bindings, block shape, target size, style
    // budget - each with ITS own ladder so the inner-override rule is
    // visible, exactly like the settings page.
    const defs = r.defaults || {};
    const dRow = (key, label) => {
      const d = defs[key];
      if (!d || !d.value) return null;
      return row('tune', label,
        `<div>${ladder(d.ladder)}</div>
         <div class="mt-0.5 text-zinc-300">${escapeHtml(typeof d.value === 'object' ? JSON.stringify(d.value) : String(d.value))}</div>`);
    };
    for (const [key, label] of [
      ['slot_bindings', 'Slot bindings'], ['blockshape', 'Block shape'],
      ['target_size', 'Target size'], ['style', 'Style budget'],
    ]) {
      const h = dRow(key, label);
      if (h) parts.push(h);
    }
    // The export format mapping.
    const fmts = r.exportFormats || {};
    const fmtKeys = Object.keys(fmts);
    if (fmtKeys.length && (fmtKeys.some(k => fmts[k] !== ({
      model: 'json', prop: 'glb', texture: 'png', structure: 'json',
      flora: 'json', sfx: 'wav' })[k]) || true)) {
      parts.push(row('download', 'Export formats',
        `<div class="flex flex-wrap gap-1">${fmtKeys.map(k =>
          `<span class="px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.09] text-zinc-300">${escapeHtml(k)} → <span class="text-emerald-300">.${escapeHtml(fmts[k])}</span></span>`).join('')}</div>`));
    }
    host.innerHTML = `
      <div class="flex items-center gap-1.5 pb-1 border-b border-sky-400/20">
        <span class="material-symbols-outlined text-[13px] text-sky-300">folder_special</span>
        <span class="font-mono text-[9.5px] font-bold text-sky-200 uppercase tracking-wide">What ${escapeHtml(folder)}/ will apply</span>
      </div>
      ${parts.join('')}`;
  }
  window.__renderNewFolderPreview = renderNewFolderPreview;
  function refreshFolderList() {
    const sel = document.getElementById('new-design-folder-select');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = folderOptionsHtml();
    sel.value = prev && [...sel.options].some(o => o.value === prev) ? prev : '';
    toggleNewFolderInput();
  }
  document.getElementById('new-design-folder-select').addEventListener('change', toggleNewFolderInput);
  // (2026.12.5-3) Typing a NEW folder name also re-reads the preview (a
  // not-yet-existing folder applies only the studio defaults, which is
  // worth saying out loud too).
  {
    const nf = document.getElementById('new-design-folder');
    if (nf) nf.addEventListener('input', () => renderNewFolderPreview());
  }

  function markTrackCards() {
    document.querySelectorAll('.new-track-card').forEach(c => {
      c.classList.toggle('glass-card-active', c.dataset.track === state.newDesignTrack);
    });
  }
  function openNewDesign(folder) {
    newModal.classList.remove('hidden'); newModal.classList.add('flex');
    markTrackCards();
    refreshFolderList();
    if (typeof folder === 'string' && folder) presetFolder('new-design-folder-select', 'new-design-folder', folder);
    document.getElementById('new-design-name').focus();
  }
  function closeNewDesign() { newModal.classList.add('hidden'); newModal.classList.remove('flex'); }
  document.getElementById('new-design-btn').addEventListener('click', () => openBulk());
  /* Everything that brings assets into the workspace lives behind one
   * labelled control. They belong together because they answer one question -
   * "add something" - and apart from the selection and panel controls, which
   * act on what is already there. */
  document.getElementById('left-new-menu-btn').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    openCtxMenu(r.left, r.bottom + 6, [
      { label: 'New asset…', icon: 'add', hint: 'N', run: () => openNewDesign() },
      { label: 'New batch from a list…', icon: 'playlist_add', run: () => openBulk() },
      { label: 'New folder…', icon: 'create_new_folder', run: () => newFolder('') },
      '-',
      { label: 'Intake pasted AI output…', icon: 'move_to_inbox',
        run: () => openIntakeCarrying() },
    ], 'ADD ASSETS');
  });
  /* The brief is not mandatory. Often the result already exists - another
   * window, another model, a file - and being made to write a description
   * first is pure ceremony. This jumps straight to the paste box with the
   * folder and track already carried across. */
  document.getElementById('new-paste-btn').addEventListener('click', () => {
    const sel = document.getElementById('new-design-folder-select');
    const folder = sel && sel.value === '__new__'
      ? (document.getElementById('new-design-folder') || {}).value || ''
      : (sel ? sel.value : '');
    const track = state.newDesignTrack || 'auto';
    closeNewDesign();
    openBulk();
    presetFolder('bulk-folder-select', 'bulk-folder', folder.trim());
    const t = document.getElementById('bulk-track');
    if (t) t.value = track;
    toast('PASTE IT IN', 'Drop the finished source here — it is compiled and filed, no brief needed.');
  });

  document.getElementById('close-new-design-btn').addEventListener('click', closeNewDesign);
  document.getElementById('cancel-new-design-btn').addEventListener('click', closeNewDesign);
  newModal.addEventListener('click', e => { if (e.target === newModal) closeNewDesign(); });
  document.querySelectorAll('.new-track-card').forEach(card =>
    card.addEventListener('click', () => { state.newDesignTrack = card.dataset.track; markTrackCards(); }));

  document.getElementById('confirm-new-design-btn').addEventListener('click', async () => {
    if (!requireServer()) return;
    const rawName = document.getElementById('new-design-name').value.trim();
    const folderSel = document.getElementById('new-design-folder-select');
    const folder = folderSel.value === '__new__'
      ? document.getElementById('new-design-folder').value.trim()
      : folderSel.value.trim();
    const brief = document.getElementById('new-design-prompt').value.trim()
      || `Create a clean ${state.newDesignTrack} asset`;
    try {
      // name may be empty on purpose: it is adopted from the compiled
      // document the first time this asset compiles.
      const boot = await apiCall('/api/projects', {
        method: 'POST', body: JSON.stringify({ name: rawName, track: state.newDesignTrack, brief, folder }),
      });
      state.activeMode = 'new_take';
      state.lastInstruction = brief;
      state.branchFilter = 'ALL';
      document.getElementById('new-design-name').value = '';
      document.getElementById('new-design-folder').value = '';
      document.getElementById('new-design-folder-select').value = '';
      toggleNewFolderInput();
      document.getElementById('new-design-prompt').value = '';
      closeNewDesign();
      switchRightTab('workbench');
      await afterMutation(boot, 'ASSET CREATED', `${getActiveProject().name} started on main — copy the Step 1 prompt`);
      document.getElementById('prompt-peek-well').classList.remove('hidden');
      document.getElementById('dsl-toggle-label').textContent = 'HIDE PROMPT';
    } catch (err) { toast('CREATE FAILED', err.message, 'err'); }
  });

  // Folder picker modal — a closed list for moving an existing asset.
  const folderPickerModal = document.getElementById('folder-picker-modal');
  let folderPickerPid = null;
  function toggleFolderPickerNew() {
    const sel = document.getElementById('folder-picker-select');
    const wrap = document.getElementById('folder-picker-new-wrap');
    const custom = document.getElementById('folder-picker-new');
    if (!sel || !wrap || !custom) return;
    const isNew = sel.value === '__new__';
    wrap.classList.toggle('hidden', !isNew);
    if (!isNew) custom.value = '';
  }
  function openFolderPicker(pid) {
    const many = pid === '__selection__';
    const p = many ? null : state.projects[pid];
    if (!many && !p) return;
    folderPickerPid = pid;
    document.getElementById('folder-picker-sub').textContent = many
      ? `${state.selection.length} selected asset${state.selection.length === 1 ? '' : 's'}`
      : p.name;
    const sel = document.getElementById('folder-picker-select');
    sel.innerHTML = folderOptionsHtml();
    sel.value = many ? '' : (p.folder || '');
    document.getElementById('folder-picker-new').value = '';
    toggleFolderPickerNew();
    folderPickerModal.classList.remove('hidden');
    folderPickerModal.classList.add('flex');
  }
  function closeFolderPicker() {
    folderPickerModal.classList.add('hidden');
    folderPickerModal.classList.remove('flex');
    folderPickerPid = null;
  }
  document.getElementById('folder-picker-select').addEventListener('change', toggleFolderPickerNew);
  document.getElementById('close-folder-picker-btn').addEventListener('click', closeFolderPicker);
  document.getElementById('cancel-folder-picker-btn').addEventListener('click', closeFolderPicker);
  folderPickerModal.addEventListener('click', e => { if (e.target === folderPickerModal) closeFolderPicker(); });
  document.getElementById('confirm-folder-picker-btn').addEventListener('click', async () => {
    const pid = folderPickerPid;
    if (!pid || !requireServer()) return;
    const sel = document.getElementById('folder-picker-select');
    const next = sel.value === '__new__'
      ? document.getElementById('folder-picker-new').value.trim()
      : sel.value.trim();
    // The same picker moves one asset or a whole selection.
    if (pid === '__selection__') {
      closeFolderPicker();
      await selectionAction('move', { folder: next }, 'ASSETS MOVED');
      return;
    }
    try {
      const boot = await apiCall(`/api/projects/${encodeURIComponent(pid)}`, {
        method: 'PATCH', body: JSON.stringify({ folder: next }),
      });
      closeFolderPicker();
      await afterMutation(boot, 'ASSET MOVED', next ? `Into "${next}"` : 'Unfiled');
    } catch (err) { toast('MOVE FAILED', err.message, 'err'); }
  });

  // Settings modal
  const setModal = document.getElementById('settings-modal');
  const PROVIDERS = {
    ollama: { endpoint: 'http://127.0.0.1:11434/v1/chat/completions', model: 'qwen2.5-coder:7b' },
    openai: { endpoint: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
    gemini: { endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent', model: 'gemini-2.5-flash' },
  };
  function fillSettings() {
    const s = state.settings;
    document.getElementById('set-llm-enabled').checked = !!s.llmEnabled;
    document.getElementById('set-llm-autocompile').checked = s.llmAutoCompile !== false;
    document.getElementById('set-llm-provider').value = s.llmProvider || 'ollama';
    document.getElementById('set-llm-model').value = s.llmModel || '';
    document.getElementById('set-llm-endpoint').value = s.llmEndpoint || '';
    // (2026.12.17-2) THE API KEY IS NO LONGER A PLAINTEXT FIELD HERE. It
    // lives in the encrypted vault; this line only says whether the
    // ACTIVE provider has one (asked politely, answered masked).
    provKeyStatus();
    // (2026.12.16-1) the big-copies split settings.
    // (2026.12.23-8) the ZIP option joins them: "should be a setting
    // that allows us to default export those copy thing in a zip" -
    // over the maximum, the split lands as ONE .zip instead of N .txt
    // files (read strictly, like the kit reads it).
    const spOn = document.getElementById('set-split-on');
    const spUnit = document.getElementById('set-split-unit');
    const spMax = document.getElementById('set-split-max');
    const spZip = document.getElementById('set-split-zip');
    if (spOn) spOn.checked = s.splitCopyOn !== false;
    if (spUnit) spUnit.value = s.splitCopyUnit === 'words' ? 'words' : 'chars';
    if (spMax) spMax.value = s.splitCopyMax || 20000;
    if (spZip) spZip.checked = s.splitCopyZip === true;
    // (2026.12.23-9) the compact layer rides the same card: report-shaped
    // copies over the cap ship as digests (prompts are never compacted).
    const cpOn = document.getElementById('set-ai-compact-on');
    const cpMax = document.getElementById('set-ai-compact-max');
    if (cpOn) cpOn.checked = s.aiCompactOn !== false;
    if (cpMax) cpMax.value = s.aiCompactMax || 12000;
    updateEngineBadge();
  }
  /* The masked key status under the relay form: the vault answers
   * hasKey + hint for the ACTIVE provider, never the key itself. */
  async function provKeyStatus() {
    const el = document.getElementById('set-llm-key-status');
    if (!el || !API.LIVE) return;
    try {
      const v = await apiCall('/api/settings/providers', { method: 'POST', body: '{}' });
      const p = (v.providers || {})[v.active];
      el.textContent = p && p.hasKey
        ? `${v.active} has a key in the vault (${p.keyHint}) — managed in AI PROVIDERS & MCP`
        : `no key stored for ${v.active || 'the active provider'} — local runs often need none`;
    } catch { el.textContent = 'stored encrypted in the key vault — never in the database or exports'; }
  }
  function openSettings() { fillSettings(); setModal.classList.remove('hidden'); setModal.classList.add('flex'); }
  function closeSettings() { setModal.classList.add('hidden'); setModal.classList.remove('flex'); }
  document.getElementById('open-settings-btn').addEventListener('click', openSettings);
  // (2026.12.17-4) the engine-status-pill's click door went with the pill
  // itself - the build stamp (which absorbed the engine readout into its
  // title) opens the changelog, and SETTINGS is one segment over.
  document.getElementById('close-settings-btn').addEventListener('click', closeSettings);
  document.getElementById('cancel-settings-btn').addEventListener('click', closeSettings);
  setModal.addEventListener('click', e => { if (e.target === setModal) closeSettings(); });
  document.getElementById('set-llm-provider').addEventListener('change', e => {
    const d = PROVIDERS[e.target.value];
    if (d) {
      document.getElementById('set-llm-endpoint').value = d.endpoint;
      document.getElementById('set-llm-model').value = d.model;
    }
  });
  document.getElementById('save-settings-btn').addEventListener('click', () => {
    // The split settings save with the rest of the relay card; the
    // maximum is clamped the same way copyBigTextForAi clamps it, so a
    // typo can never make every copy split into confetti.
    const spMax = Math.max(500, parseInt(document.getElementById('set-split-max').value, 10) || 20000);
    const cpMax = Math.max(2000, parseInt((document.getElementById('set-ai-compact-max') || {}).value, 10) || 12000);
    syncSettings({
      llmEnabled: document.getElementById('set-llm-enabled').checked,
      llmAutoCompile: document.getElementById('set-llm-autocompile').checked,
      llmProvider: document.getElementById('set-llm-provider').value,
      llmModel: document.getElementById('set-llm-model').value.trim(),
      llmEndpoint: document.getElementById('set-llm-endpoint').value.trim(),
      // (2026.12.17-2) no llmApiKey here: the key lives in the
      // encrypted vault and is managed on the AI PROVIDERS & MCP page.
      splitCopyOn: document.getElementById('set-split-on').checked,
      splitCopyUnit: document.getElementById('set-split-unit').value,
      splitCopyMax: spMax,
      // (2026.12.23-8) the zip default rides the same save.
      splitCopyZip: !!(document.getElementById('set-split-zip') || {}).checked,
      // (2026.12.23-9) the compact layer: digests for report-shaped
      // copies over the cap - prompts are never compacted.
      aiCompactOn: !!(document.getElementById('set-ai-compact-on') || {}).checked,
      aiCompactMax: cpMax,
    }, true);
    closeSettings();
    toast('SETTINGS SAVED', API.LIVE ? 'Written to the local SQLite store' : 'Session only — no server connected', API.LIVE ? 'ok' : 'warn');
  });
  // (2026.12.17-2) the vault door: the engine form's MANAGE KEYS button
  // opens the AI PROVIDERS & MCP panel (109 owns it).
  const provManage = document.getElementById('set-llm-key-manage');
  if (provManage) provManage.addEventListener('click', () => {
    if (typeof openProvidersPanel === 'function') openProvidersPanel();
  });
  document.getElementById('settings-refresh-btn').addEventListener('click', async () => {
    const ok = await boot();
    if (ok) { fillSettings(); toast('SYNCED', 'Reloaded assets and settings from the server', 'ok'); }
    else toast('OFFLINE', 'Could not reach studio_server.py', 'err');
  });

  // Command palette
  const cmdModal = document.getElementById('cmd-palette-modal');
  const cmdInput = document.getElementById('cmd-palette-input');
  const cmdList = document.getElementById('cmd-palette-list');
  function commands() {
    const p = getActiveProject();
    const base = [
      { label: 'New asset', kbd: 'N', icon: 'add_box', run: openNewDesign },
      { label: 'Create — one or a batch, describe or paste output', kbd: '', icon: 'playlist_add', run: () => openBulk() },
      { label: 'Intake — file a pasted AI answer, many assets at once', kbd: '', icon: 'move_to_inbox', run: () => openIntakeCarrying() },
      { label: 'SELECT BATCH PROCESSES — every batch op, on the ticked assets', kbd: '', icon: 'checklist',
        run: () => {
          const ids = (state.selection || []).filter(id => state.projects[id]);
          if (!ids.length) { toast('NOTHING TICKED', 'Tick assets in the library first — the batch door aims at exactly what is ticked.', 'warn'); return; }
          openSelBatch(ids.slice());
        } },
      { label: 'BATCH FIX — every error in a folder, one round', kbd: '', icon: 'healing', run: () => bwOpen('fix') },
      { label: 'RESTYLE FOLDER — one style lock, every asset in a folder', kbd: '', icon: 'palette', run: () => bwOpen('restyle') },
      { label: 'Map textures across many assets', kbd: '', icon: 'texture', run: openBatchMapping },
      { label: 'The errors panel — per folder, per asset, fixable from here', kbd: '', icon: 'error', run: openErrorsPanel },
      { label: 'CHECK MY WORK — tests, measures and the SEEING report on the open asset', kbd: '', icon: 'fact_check',
        run: () => { if (window.__runSelfCheckCard) window.__runSelfCheckCard(); } },
      { label: 'THE PERFORMANCE RECORDER — record the speed of every op, compare machines', kbd: '', icon: 'speed',
        run: () => { if (window.PERFREC) window.PERFREC.open(); } },
      { label: 'Controls — every keyboard shortcut, searchable and remappable', kbd: '?', icon: 'keyboard',
        run: () => { if (typeof openControls === 'function') openControls(); } },
      { label: 'What each build type can do — the feature matrix', kbd: '', icon: 'fact_check', run: () => openFeatureMatrix('') },
      { label: 'THE ACTION MATRIX — every action, scope & door: which prompt to copy for what', kbd: '', icon: 'grid_on', run: () => openActionMatrix('doors') },
      { label: 'THE ACTION MATRIX — which setting changes at which scope', kbd: '', icon: 'tune', run: () => openActionMatrix('config') },
      { label: 'Projects — switch, create, manage (a top folder as one repo)', kbd: '', icon: 'folder_special', run: () => projectMenu({ }) },
      { label: 'THE PROFILER — RAM history, freezes, loop lag, render quality', kbd: '', icon: 'monitoring', run: () => { if (window.PROF) PROF.open(); } },
      { label: 'The export menu — every format in one place, mapping first', kbd: '', icon: 'download', run: () => openExportMenu() },
      { label: 'BATCH CUSTOMIZE — one AI JSON for every configuration surface', kbd: '', icon: 'checklist', run: () => openBatchCustomize() },
      { label: 'The LOCKS page — every style, animation lock & scoped default', kbd: '', icon: 'lock', run: () => openLocksPage() },
      { label: 'Plan Studio — configure, paste & execute', kbd: '', icon: 'auto_awesome', run: () => openPlanStudio('execute') },
      { label: 'The plan prompt, in steps — scope, fields, task', kbd: '', icon: 'linear_scale', run: openPlanSteps },
      { label: 'Automation history — what ran, what failed', kbd: '', icon: 'history_toggle_off', run: openAutomationHistory },
      { label: 'Sources — which AI made what', kbd: '', icon: 'fingerprint', run: openSourcesView },
      { label: 'Scene mode — place several assets together', kbd: '', icon: 'theater_comedy', run: () => setSceneMode(true) },
      { label: 'World builder — place blocks on a big canvas', kbd: '', icon: 'deployed_code', run: () => setWorldMode(true) },
      ...(window.__worldModeOn ? [
        { label: 'World: copy the ops prompt (staged asset list)', kbd: '', icon: 'content_copy', run: worldCopyPrompt },
        { label: 'World: what\u2019s in the prompt — every section + its size', kbd: '', icon: 'segment', run: () => worldPromptManifest() },
        { label: 'World: FOLDER NAME PAGES — answer the AI\u2019s stage-2 ask', kbd: '', icon: 'folder_special', run: worldFolderPages },
        { label: 'World: copy this world as JSON', kbd: '', icon: 'data_object', run: worldCopyJson },
        { label: 'World: AI picks the textures', kbd: '', icon: 'texture', run: () => worldTexAiRound() },
      ] : []),
      { label: 'Project versions — the studio\u2019s own git (status · commit · log · restore)', kbd: '', icon: 'commit', run: () => openProjectVersions() },
      { label: 'Statistics — blocks, colours, lines, the day series', kbd: '', icon: 'query_stats', run: () => openStatsScreen() },
      { label: 'Cleanup — the blank assets and empty folders', kbd: '', icon: 'cleaning_services', run: () => openCleanup() },
      { label: 'THE AI LOOP — the relay, as four numbered moves (context · door · plan · report)', kbd: '', icon: 'all_inclusive',
        run: () => { openAiLoop(); } },
      { label: 'AUTOMATE panel — the batch workshop, history, sources', kbd: '', icon: 'smart_toy',
        run: () => { const b = document.getElementById('slab-mode-auto'); if (b) b.click(); } },
      { label: 'Back to build mode (one asset)', kbd: '', icon: 'view_in_ar', run: () => { setSceneMode(false); if (worldModeOn) setWorldMode(false); } },
      { label: 'Resume the plan in progress', kbd: '', icon: 'resume', run: () => {
          const saved = planLoadSaved();
          if (!saved) { toast('NO PLAN SAVED', 'Paste one first — RUN A PLAN.', 'warn'); return; }
          openPlanRunner(saved.text, { resumeFrom: saved.cursor || 0 });
        } },
      { label: 'Open branch map', kbd: 'B', icon: 'hub', run: openBranchMap },
      { label: 'Studio settings — palette, defaults, export mapping & relay', kbd: ',', icon: 'tune', run: openSettings },
      ...(p ? [{ label: 'Identity card — everything about the open asset', kbd: '', icon: 'badge',
        run: () => openIdentityCard(p.id) }] : []),
      { label: 'Compile the pasted response', kbd: '', icon: 'play_circle', run: () => document.getElementById('compile-btn').click() },
      { label: 'Copy the compiled prompt', kbd: '', icon: 'content_copy', run: () => document.getElementById('copy-dsl-btn').click() },
      { label: 'Export revision bundle (.zip)', kbd: '', icon: 'archive', run: () => triggerExport('zip') },
      { label: 'Export whole repository (.zip)', kbd: '', icon: 'folder_zip', run: () => triggerExport('repo') },
      { label: 'Mode → EDIT', kbd: '', icon: 'edit_note', run: () => document.querySelector('[data-mode="edit"]').click() },
      { label: 'Mode → NEW TAKE', kbd: '', icon: 'auto_awesome', run: () => document.querySelector('[data-mode="new_take"]').click() },
      { label: 'Mode → FIX ERRORS', kbd: '', icon: 'build', run: () => document.querySelector('[data-mode="fix"]').click() },
      { label: 'View compiler report', kbd: '', icon: 'assignment', run: () => switchRightTab('report') },
      { label: 'Compare revisions', kbd: '', icon: 'difference', run: () => switchRightTab('diff') },
      { label: 'View prompt history', kbd: '', icon: 'history', run: () => switchRightTab('history') },
      { label: 'Texture library — groups, palettes, import your own PNG', kbd: '', icon: 'texture', run: openTexLib },
      { label: 'All prompts — copy any, or paste a reply to its door', kbd: 'P', icon: 'forum', run: () => openPromptPalette() },
      { label: 'THE MANUAL PACKER — many manuals, one prompt (one-way: moving items, styles, animations, nothing comes back)', kbd: '', icon: 'library_books', run: () => openManualPacker() },
      // (2026.12.23-8) THE TWO NEW DOORS, in the palette where the
      // operator lives: "i should be able to see all of the prompts ... a
      // library of prompts, not to be copied just for me to check them",
      // and "if there's a list of errors when running something there
      // should be a button that is able to compile them and co-create a
      // prompt and utilize the ai to fix it properly". Both guarded:
      // an unloaded module tells the truth instead of throwing.
      ...(typeof window.openPromptLibrary === 'function' ? [{ label: 'PROMPT LIBRARY — every prompt the studio can produce, read-only', kbd: '', icon: 'auto_stories', run: () => window.openPromptLibrary() }] : []),
      ...(typeof window.openRoundFixAI === 'function' ? [{ label: 'FIX THE LAST ROUND WITH AI — the failed steps compiled into one fix prompt (copy or relay)', kbd: '', icon: 'healing', run: () => window.openRoundFixAI() }] : []),
      { label: 'Toggle 2D blueprints', kbd: '', icon: 'square_foot', run: toggleOrtho },
      { label: 'Reset the 3D view', kbd: 'F', icon: 'recenter', run: () => document.getElementById('cam-reset').click() },
      { label: 'Toggle the floor grid', kbd: 'G', icon: 'grid_on', run: () => document.getElementById('cam-floor').click() },
      { label: 'Edit your request', kbd: 'I', icon: 'edit', run: () => { switchRightTab('workbench'); document.getElementById('operator-instruction').focus(); } },
      { label: 'Clear the component scope', kbd: '', icon: 'center_focus_weak', run: () => selectPart(null) },
      { label: 'Toggle left pod', kbd: '[', icon: 'dock_to_right', run: () => pods.toggle('left') },
      { label: 'Toggle right pod', kbd: ']', icon: 'dock_to_left', run: () => pods.toggle('right') },
    ];
    /* (2026.12.19-2) THE OPEN ASSET'S ANIMATION COMBOS in the palette.
     * One entry per saved preset, and NO dead row when the asset has
     * none. The list is the same one the combo card reads
     * (state.animCombos, kept fresh by loadCombos() in 111-anim-combos.js
     * on every asset switch and mutation), and PLAYING goes through
     * comboStart(name) - the exact door the combo card's PLAY button and
     * the stage-bar COMBO chip use - so the steps, the holds and the
     * fired VFX/SFX behave identically. */
    if (p) (state.animCombos || []).forEach(cb => base.push({
      label: `Combo: ${cb.label || cb.name} — ${p.name}`, kbd: '', icon: 'queue_play_next',
      run: () => {
        if (typeof comboStart === 'function' && comboStart(cb.name)) {
          toast('COMBO RUNNING', `${cb.name} - the stage plays the steps in order.`, 'ok');
        }
      },
    }));
    Object.values(state.projects).forEach(x => base.push({
      label: `Open asset → ${x.name} (${x.track})`, kbd: '', icon: x.icon || 'view_in_ar',
      run: () => {
        state.activeProjectId = x.id; syncSettings({ activeProjectId: x.id });
        selectedPart = null;
        state.lastInstruction = loadInstruction();
        renderAll(); rebuildStage(); refreshPromptPreview();
      },
    }));
    if (p) Object.keys(p.branches).forEach(bn => base.push({
      label: `Checkout branch → ${bn}`, kbd: '', icon: 'account_tree',
      run: () => checkoutCommit(p.branches[bn].head),
    }));
    return base;
  }
  /* (2026.12.19-2) LENIENT PALETTE MATCHING. The old filter was a strict
   * substring test, so "texlib" found the texture library but "txlib" or
   * "opn ass" found nothing at all. Now the query and every label are
   * normalized (lowercase, runs of non-alphanumerics collapsed to one
   * space) and ranked in four tiers: exact match, then prefix, then the
   * query starting a word inside the label, then a character subsequence
   * whose consecutive runs beat scattered picks. An entry matching none
   * of the tiers drops out; an empty query keeps the full list in its
   * own order. */
  function cmdNorm(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function cmdScore(labelNorm, qNorm) {
    if (labelNorm === qNorm) return 1000;                      // (a) exact
    if (labelNorm.startsWith(qNorm)) return 500;               // (b) prefix
    if ((' ' + labelNorm).includes(' ' + qNorm)) return 300;   // (c) word start
    // (d) subsequence: every query char in order; adjacent hits stack a
    // bonus that never crosses the word-start band, so the tiers hold.
    let li = 0, prev = -2, streaks = 0;
    for (let qi = 0; qi < qNorm.length; qi++) {
      const at = labelNorm.indexOf(qNorm[qi], li);
      if (at < 0) return 0;                                    // a char is missing
      if (at === prev + 1) streaks += 1;
      prev = at; li = at + 1;
    }
    return 100 + Math.min(streaks * 8, 190);
  }
  /* (2026.12.21-1) THE RECENTS TIER: the last commands this browser
   * ran, above the full list when the query is empty. Keyboard fluency
   * needs muscle memory more than it needs matching - the 2-3 things you
   * always do are now always at the top. */
  const CMD_RECENTS_KEY = 'db.cmd.recents.v1';
  function cmdRecents() {
    try { return JSON.parse(localStorage.getItem(CMD_RECENTS_KEY) || '[]'); } catch { return []; }
  }
  function cmdRemember(label) {
    try {
      const rows = [label, ...cmdRecents().filter(x => x !== label)].slice(0, 6);
      localStorage.setItem(CMD_RECENTS_KEY, JSON.stringify(rows));
    } catch {}
  }

  /* (2026.12.21-1) KEYBOARD NAVIGATION. The palette was mouse-only: type
   * to filter, then a pointer grab to run. Arrows move, Enter runs, Home
   * and End jump, and the selection follows the filter - a command
   * palette you never leave the keyboard to use. */
  let cmdSel = -1;

  function runCmdItem(item, label) {
    cmdRemember(label);
    closeCmd();
    item.run();
  }

  function renderCmd() {
    const q = cmdNorm(cmdInput.value);
    const all = commands()
      .map((c, i) => ({ c, i, score: q ? cmdScore(cmdNorm(c.label), q) : 1 }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .map(x => x.c);
    let items = all;
    let recentsTier = [];
    if (!q) {
      const recents = cmdRecents()
        .map(lb => all.find(c => c.label === lb))
        .filter(Boolean);
      if (recents.length) {
        recentsTier = recents;
        items = all.filter(c => !recents.includes(c));
      }
    }
    const rowHtml = (c, i, tier) => `
      <button class="cmd-item w-full flex items-center justify-between px-3 py-2 rounded-xl ${cmdSel === i ? 'bg-white/[0.12] text-white' : 'hover:bg-white/[0.08]'} font-mono text-[11px] text-zinc-200 hover:text-white text-left transition-colors" data-idx="${i}" data-tier="${tier}">
        <span class="flex items-center gap-2.5"><span class="material-symbols-outlined text-[15px] text-zinc-400">${escapeHtml(c.icon)}</span>${escapeHtml(c.label)}</span>
        ${c.kbd ? `<kbd class="px-1.5 py-0.5 rounded bg-white/10 text-[10.5px] text-zinc-400">${escapeHtml(c.kbd)}</kbd>` : ''}
      </button>`;
    const total = recentsTier.length + items.length;
    if (cmdSel < -1) cmdSel = -1;
    if (cmdSel >= total) cmdSel = total - 1;
    cmdList.innerHTML =
      (recentsTier.length ? `<div class="px-3 pt-2 pb-1 font-mono text-[9px] text-zinc-500 uppercase tracking-wider">recent</div>` + recentsTier.map((c, i) => rowHtml(c, i, 'r')).join('') : '')
      + (items.length ? (recentsTier.length ? `<div class="px-3 pt-2 pb-1 font-mono text-[9px] text-zinc-500 uppercase tracking-wider">all</div>` : '')
          + items.map((c, i) => rowHtml(c, recentsTier.length + i, 'a')).join('')
          : (recentsTier.length ? '' : `<div class="px-3 py-4 font-mono text-[11px] text-zinc-500 text-center">No matching command</div>`));
    cmdList.querySelectorAll('.cmd-item').forEach((el) => {
      const idx = parseInt(el.dataset.idx, 10);
      const tier = el.dataset.tier;
      const item = tier === 'r' ? recentsTier[idx] : items[idx - recentsTier.length];
      el.addEventListener('click', () => { runCmdItem(item, item.label); });
      el.addEventListener('mousemove', () => { if (cmdSel !== idx) { cmdSel = idx; paintCmdSel(); } });
    });
    paintCmdSel(true);
  }
  function paintCmdSel(scroll) {
    const el = cmdList.querySelector(`.cmd-item[data-idx="${cmdSel}"]`);
    cmdList.querySelectorAll('.cmd-item').forEach(x => {
      x.classList.toggle('bg-white/[0.12]', parseInt(x.dataset.idx, 10) === cmdSel);
      x.classList.toggle('text-white', parseInt(x.dataset.idx, 10) === cmdSel);
    });
    if (el && scroll) el.scrollIntoView({ block: 'nearest' });
  }
  function openCmd() { cmdModal.classList.remove('hidden'); cmdModal.classList.add('flex'); cmdInput.value = ''; cmdSel = -1; renderCmd(); cmdInput.focus(); }
  function closeCmd() { cmdModal.classList.add('hidden'); cmdModal.classList.remove('flex'); }
  document.getElementById('cmd-k-btn').addEventListener('click', openCmd);
  cmdInput.addEventListener('input', () => { cmdSel = -1; renderCmd(); });
  cmdModal.addEventListener('click', e => { if (e.target === cmdModal) closeCmd(); });
  /* (2026.12.21-1) THE PALETTE SPEAKS KEYBOARD: up/down move, Enter runs,
   * Shift+Enter keeps the palette open, Home/End jump the ends. */
  cmdInput.addEventListener('keydown', e => {
    const rows = [...cmdList.querySelectorAll('.cmd-item')];
    if (!rows.length) return;
    const max = rows.length - 1;
    if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) {
      e.preventDefault();
      cmdSel = Math.min(max, (cmdSel < 0 ? -1 : cmdSel) + 1);
      if (cmdSel < 0) cmdSel = 0;
      paintCmdSel(true);
    } else if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) {
      e.preventDefault();
      cmdSel = cmdSel < 0 ? max : Math.max(0, cmdSel - 1);
      paintCmdSel(true);
    } else if (e.key === 'Home') {
      e.preventDefault(); cmdSel = 0; paintCmdSel(true);
    } else if (e.key === 'End') {
      e.preventDefault(); cmdSel = max; paintCmdSel(true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const el = cmdList.querySelector(`.cmd-item[data-idx="${cmdSel}"]`);
      if (!el) { rows[0].click(); return; }
      el.click();
      if (!e.shiftKey) closeCmd();
    }
  });

  document.getElementById('brand-home-btn').addEventListener('click', () => {
    toast('DESIGNBRIDGE STUDIO', API.LIVE
      ? `${API.engine === 'DESIGNBRIDGE_CORE' ? 'Real compiler active' : 'SQLite only — designbridge.py missing'} · ${Object.keys(state.projects).length} asset(s)`
      : 'No server connected');
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', e => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmd(); return; }
    // Ctrl/Cmd+F searches the workspace, not the painted page: the browser's
    // own find cannot see a collapsed folder or a revision it has not loaded.
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      const sel = (window.getSelection ? String(window.getSelection()) : '').trim();
      openFind(sel && sel.length < 60 ? sel : undefined);
      return;
    }
    if (e.key === 'Escape') { closeFind(); closeCmd(); closeBranchMap(); closeNewDesign(); closeSettings(); return; }
    // (2026.12.21-1) THE HONEST SHORTCUTS. The CONTROLS page promises
    // "if it is written here, it is true" - and listed CTRL+S and P
    // while index.html advertised H, none of which were wired. They are
    // now, and ? opens the page that says so.
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      // save the working draft: the SOURCE editor when it holds a draft,
      // otherwise the workbench cassette - exactly what COMMIT EDIT /
      // COMPILE press, from the keyboard.
      e.preventDefault();
      const ed = document.getElementById('direct-dsl-editor');
      if (ed && String(ed.value || '').trim()) {
        document.getElementById('recompile-direct-dsl-btn').click();
      } else {
        document.getElementById('compile-btn').click();
      }
      return;
    }
    if (typing) return;
    const k = e.key.toLowerCase();
    if (k === 'b') openBranchMap();
    else if (k === 'n') openNewDesign();
    else if (k === ',') openSettings();
    else if (k === '?') { if (typeof openControls === 'function') openControls(); }
    else if (k === 'h') {
      // fold the hardware buffer - the title the card always claimed
      const hwBody = document.getElementById('hw-body');
      if (hwBody) document.getElementById('hw-toggle').click();
    }
    else if (k === 'p') { openPromptPalette(); e.preventDefault(); }
    else if (k === '[') pods.toggle('left');
    else if (k === ']') pods.toggle('right');
    else if (k === 'w') document.getElementById('cam-wireframe').click();
    else if (k === 'l') document.getElementById('cam-lit').click();
    else if (k === 'r') document.getElementById('cam-autorotate').click();
    else if (k === 'g') document.getElementById('cam-floor').click();
    else if (k === 'f') document.getElementById('cam-reset').click();
    else if (k === 'i') { document.getElementById('operator-instruction').focus(); e.preventDefault(); }
    else if (k === ' ') { e.preventDefault(); isPlaying = !isPlaying; updatePlayIcon(); }
    else if (k === '1') { state.settings.cameraPreset = 'iso'; setCameraPreset('iso'); }
    else if (k === '2') { state.settings.cameraPreset = 'front'; setCameraPreset('front'); }
    else if (k === '3') { state.settings.cameraPreset = 'side'; setCameraPreset('side'); }
    else if (k === '4') { state.settings.cameraPreset = 'top'; setCameraPreset('top'); }
  });

  /* =====================================================================
   * O. BOOT
   * ===================================================================== */

