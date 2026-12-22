/* =====================================================================
 * DesignBridge Studio - 35-animate.js
 * ANIMATE - one rig or a whole folder, single ⇄ batch, with the
 * folder's ANIMATION LOCK (the required clip set + each clip's
 * description) and a coverage check that says who is missing what.
 *
 * SINGLE: the clips-only round trip for the asset that is open. The
 *   prompt names the real bones, teaches the combat grammar once, and
 *   carries the lock so the required set is asked for by name.
 *
 * BATCH: pick several rigs (or a whole folder), ONE prompt covering
 *   them all, and paste ONE answer back. The prompt asks for an
 *   `@asset <name>` line before each rig's clips; the paste is split
 *   on those markers and each group is merged into its own asset.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * Helpers shared by both modes.
   * ===================================================================== */

  /** The line sits wherever the model put it - usually at the end of a
   *  paragraph, mid-sentence - so this is deliberately not anchored. */
  function clipsFromBrief(text) {
    const m = /animations?\s*[:\-]\s*([^\n]+)/i.exec(String(text || ''));
    if (!m) return [];
    return m[1].split(/[,;]|\sand\s/)
      .map(x => x.replace(/[`'"*]/g, '').replace(/[.\s]+$/, '').trim())
      .filter(x => x && x.length < 32 && /^[A-Za-z0-9_][A-Za-z0-9_\- ]*$/.test(x))
      .map(x => x.replace(/\s+/g, '_').toLowerCase());
  }

  /* Clip sets a combat project reaches for, so the operator does not have
   * to remember the vocabulary to ask for a complete move set. */
  const COMBAT_CHIPS = [
    { clips: 'idle', label: 'IDLE' },
    { clips: 'walk', label: 'WALK' },
    { clips: 'attack, attack_2', label: 'ATTACKS' },
    { clips: 'boss_slam, telegraph_roar', label: 'BOSS' },
    { clips: 'hit_react, stagger, death', label: 'REACT SET' },
    { clips: 'cast_spell', label: 'CAST' },
    { clips: 'shoot, reload', label: 'SHOOT' },
    { clips: 'spawn, emerge', label: 'SPAWN' },
  ];

  /** Count the animation / fx lines in the pasted text, the same way the
   *  server will, so the tally under the button never lies. */
  function animPastedReader(text) {
    let body = String(text || '');
    const fence = /```[A-Za-z]*\s*([\s\S]*?)```/.exec(body);
    if (fence) body = fence[1];
    const clips = [], assets = [];
    let cur = null;
    body.split('\n').forEach(l => {
      const t = l.trim();
      const mk = /^@(?:asset)?\s+([A-Za-z0-9_\- ]+)$/i.exec(t)
        || /^asset\s*[:\-]\s*([A-Za-z0-9_\- ]+)$/i.exec(t);
      if (mk) { cur = mk[1].trim(); if (!assets.includes(cur)) assets.push(cur); return; }
      if (/^animation\b/i.test(t)) {
        const q = /"([^"]+)"/.exec(t);
        clips.push({ name: q ? q[1] : (t.split(/\s+/)[1] || '?'), asset: cur });
      }
    });
    return { clips, assets };
  }

  (function wireAnimate() {
    const modal = document.getElementById('animate-modal');
    if (!modal) return;

    let mode = 'single';               // 'single' | 'batch'
    let lock = { clips: [], notes: '', from: '', fromLabel: '' };
    let folders = [];
    let batchPick = { folder: '', ids: new Set() };
    let built = false;

    // The body is built NOW, not on first open: everything below wires ids
    // that live inside it (the paste box, the clips field, the lock editor).
    dom();

    function dom() {
      const body = document.getElementById('animate-body');
      if (!body) return null;
      if (built) return body;
      built = true;
      body.className = 'flex-1 overflow-y-auto px-5 py-4 space-y-3 min-h-0';
      body.innerHTML = `
        <p class="font-mono text-[10px] text-zinc-400 leading-snug">
          The clips arrive on their own and are merged into the geometry you already
          approved, so the model never re-sends the boxes. A clip name you send again
          replaces that clip; the ones you leave out are kept. Events (hit, telegraph,
          sfx, camera…), sockets and fx definitions ride along — they fire on the stage
          and export with the asset.
        </p>

        <!-- The lock: what every model in this scope must carry -->
        <div class="rounded-xl border border-white/[0.09] bg-white/[0.02] overflow-hidden" id="an-lock-card">
          <button type="button" class="w-full flex items-center gap-2 px-3 py-2 text-left" id="an-lock-head">
            <span class="material-symbols-outlined text-[14px] text-sky-300/80">lock</span>
            <span class="font-mono text-[10px] font-bold text-sky-200/90 uppercase tracking-wide shrink-0" id="an-lock-title">ANIMATION LOCK</span>
            <span class="font-mono text-[9.5px] text-zinc-500 truncate flex-1 min-w-0" id="an-lock-sub">no lock on this scope</span>
            <span class="material-symbols-outlined text-[15px] text-zinc-500 shrink-0" id="an-lock-chev">expand_more</span>
          </button>
          <div class="hidden px-3 pb-3 flex-col gap-2" id="an-lock-body">
            <p class="font-mono text-[9.5px] text-zinc-500 leading-snug">
              The required clips for every model in a scope, each with the description the
              AI is told to obey. Set it on a folder and every model that lands there —
              batch or single — is asked for the whole set by name, and the compile
              report judges against it.
            </p>
            <div class="flex items-center gap-2">
              <span class="font-mono text-[9.5px] text-zinc-400 shrink-0">SCOPE</span>
              <select class="flex-1 bg-black/60 border border-white/[0.1] rounded-full px-2.5 py-1 font-mono text-[10px] text-zinc-200" id="an-lock-scope"></select>
            </div>
            <div class="flex flex-col gap-1.5" id="an-lock-rows"></div>
            <button class="self-start px-2 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="an-lock-add">+ ADD CLIP</button>
            <textarea id="an-lock-notes" rows="2" spellcheck="false"
              class="w-full px-2.5 py-1.5 rounded-xl bg-black/50 border border-white/[0.1] font-mono text-[10px] text-zinc-100 resize-none focus:outline-none focus:border-white/30"
              placeholder="Standing notes for the animator AI: motion personality, timing rules, the telegraph colour code…"></textarea>
            <div class="flex items-center gap-1.5">
              <button class="px-2.5 py-1 rounded-full bg-sky-400/90 hover:bg-sky-300 text-black font-mono text-[9.5px] font-bold tactile-btn" id="an-lock-save">SAVE LOCK</button>
              <button class="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-300 tactile-btn" id="an-lock-clear">CLEAR</button>
              <span class="font-mono text-[9px] text-zinc-600" id="an-lock-note"></span>
            </div>
          </div>
        </div>

        <!-- Batch-only: which rigs are in the round -->
        <div class="hidden flex-col gap-2" id="an-batch-pick"></div>

        <!-- Clips wanted (single) -->
        <div id="an-single-clips">
          <label class="font-mono text-[11px] text-zinc-400 uppercase block mb-1">Clips wanted</label>
          <div class="flex flex-wrap gap-1.5 mb-1.5" id="animate-chips"></div>
          <input class="w-full px-3 py-2 rounded-xl recessed-well font-mono text-[10.5px] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-white/30" id="animate-clips" type="text" placeholder="idle, run, lunge_attack, hit, death"/>
          <p class="font-mono text-[9.5px] text-zinc-500 mt-1" id="animate-clip-hint"></p>
        </div>

        <button class="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[10.5px] font-semibold text-zinc-200 hover:text-white tactile-btn" id="animate-copy">
          <span class="material-symbols-outlined text-[12px]">content_copy</span>
          <span id="animate-copy-label">COPY THE CLIPS-ONLY PROMPT</span>
        </button>

        <div>
          <label class="font-mono text-[11px] text-zinc-400 uppercase block mb-1" id="animate-paste-label">Paste the clips back</label>
          <textarea id="animate-input" spellcheck="false" rows="9"
            class="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/[0.1] font-mono text-[11px] text-zinc-100 resize-y focus:outline-none focus:border-white/30"
            placeholder='fx hit_spark spark color=#ffd34d count=16&#10;animation "lunge_attack" loop=false&#10;  key arm_r t=0 rot=(0,0,0) ease=in_back&#10;  key arm_r t=0.25 rot=(150,0,0) ease=out_back&#10;  key arm_r t=0.36 rot=(30,0,0)&#10;  key arm_r t=0.9 rot=(0,0,0)&#10;  socket fist_r bone=arm_r offset=(0,-12,0)&#10;  event hit "impact" t=0.36 socket=fist_r dur=0.1 dmg=12 hitstop=0.06'></textarea>
          <p class="font-mono text-[9.5px] text-zinc-500 mt-1" id="animate-paste-hint"></p>
        </div>

        <!-- (2026.12.21-3) THE SEQUENCES PANEL — “WHERE'S THAT FEATURE?”
             The AI-authored named chains live HERE TOO, not only on the
             stage-bar chip and the SETUP card: this is the animation
             panel, so the sequences this rig owns are listed with their
             steps (clip · speed · wait · hold · fx · sfx), PLAY and
             EDIT per row, and the ask/paste doors that author more. -->
        <div class="rounded-xl border border-violet-400/25 bg-violet-400/[0.04] overflow-hidden">
          <div class="flex items-center gap-2 px-3 py-2 flex-wrap">
            <span class="material-symbols-outlined text-[14px] text-violet-300">queue_play_next</span>
            <span class="font-mono text-[10px] font-bold text-violet-200 uppercase tracking-wide">Animation sequences — the display presets</span>
            <span class="font-mono text-[9px] text-zinc-500 flex-1 truncate">named chains of this rig's clips — each step has its own speed, wait, hold, effect and sound</span>
            <button class="px-2 py-0.5 rounded-lg bg-violet-400/15 hover:bg-violet-400/30 border border-violet-400/30 font-mono text-[9.5px] font-bold text-violet-100 tactile-btn" id="an-seq-ask" title="Copy the strata.animcombo.v1 ask over this rig's REAL clips — your AI authors whole sequences with speeds, waits, holds, fx and sfx; paste its reply back">COPY THE ASK</button>
            <button class="px-2 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="an-seq-paste" title="Paste the AI's strata.animcombo.v1 reply — validated against this rig's real clips first, a missing clip is refused and named">PASTE THE REPLY</button>
          </div>
          <div class="px-3 pb-3 flex flex-col gap-1.5" id="an-seq-rows"></div>
        </div>

        <!-- Coverage: who is missing what, judged against the lock -->
        <div class="hidden rounded-xl border border-white/[0.09] bg-black/40 p-3 flex flex-col gap-2" id="an-coverage">
          <div class="flex items-center gap-2">
            <span class="font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wide">COVERAGE</span>
            <span class="font-mono text-[9.5px] text-zinc-500 flex-1 truncate" id="an-coverage-sub"></span>
            <button class="px-2 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="an-coverage-refresh">REFRESH</button>
          </div>
          <div class="flex flex-col gap-1" id="an-coverage-rows"></div>
        </div>

        <div id="animate-report" class="hidden rounded-xl border border-white/[0.09] bg-black/40 p-3 font-mono text-[10.5px] leading-relaxed"></div>`;

      /* wiring that survives a rebuild */
      body.querySelector('#an-lock-head').addEventListener('click', () => {
        const b = body.querySelector('#an-lock-body');
        const open = b.classList.contains('hidden');
        b.classList.toggle('hidden', !open);
        b.classList.toggle('flex', open);
        body.querySelector('#an-lock-chev').textContent = open ? 'expand_less' : 'expand_more';
      });
      body.querySelector('#an-lock-add').addEventListener('click', () => {
        lock.clips.push({ name: '', desc: '' });
        renderLockRows();
      });
      body.querySelector('#an-lock-save').addEventListener('click', saveLock);
      body.querySelector('#an-lock-clear').addEventListener('click', clearLock);
      body.querySelector('#an-coverage-refresh').addEventListener('click', refreshCoverage);

      /* (2026.12.21-3) THE SEQUENCES PANEL's rows + doors. The data and
       * the real players live in 111-anim-combos.js; this paints them
       * into the animation panel so the sequences are viewable from the
       * model panel itself. */
      window.__seqRowsPaint = function seqRowsPaint() {
        const host = body.querySelector('#an-seq-rows');
        if (!host) return;
        const p = getActiveProject();
        const combos = state.animCombos || [];
        const clipCount = comboClipNames().length;
        const sub = body.querySelector('#an-seq-sub');
        if (sub) sub.textContent = combos.length
          ? `${combos.length} sequence(s) · ${clipCount} clip(s) on ${p ? p.name : 'this rig'}`
          : clipCount
            ? `${clipCount} clip(s) to chain — none composed yet; COPY THE ASK and your AI authors whole sets`
            : 'animate the rig first — sequences chain clips it already has';
        if (!combos.length) {
          host.innerHTML = `<div class="px-2.5 py-2 rounded-xl border border-dashed border-violet-400/20 font-mono text-[9.5px] text-zinc-500 leading-relaxed">No sequences yet. Ask the AI: COPY THE ASK above teaches the strata.animcombo.v1 grammar over this rig's real clips — it authors named chains (jump → fall → land) with per-step speed (1x, 0.55x…), waits, holds, fx and sfx. They also play from the stage-bar SEQUENCES chip, edit from the SETUP card, and the plan op {"op":"sequence"} authors them inside an automation round.</div>`;
          return;
        }
        host.innerHTML = combos.map(c => `
          <div class="px-2.5 py-2 rounded-xl border border-white/[0.08] bg-black/30 flex items-start gap-2 min-w-0">
            <span class="material-symbols-outlined text-[13px] text-violet-300/90 shrink-0 mt-0.5">queue_play_next</span>
            <div class="flex flex-col gap-0.5 min-w-0 flex-1">
              <div class="font-mono text-[10.5px] text-zinc-100 font-semibold truncate">${escapeHtml(c.label || c.name)}${c.loop ? ' <span class="text-violet-300/80 text-[9px]">↻ loops</span>' : ''}</div>
              <div class="font-mono text-[9px] text-zinc-500 leading-snug">${escapeHtml((c.steps || []).map(s => `${s.clip}${+s.speed !== 1 ? ` @${s.speed}x` : ''}${s.wait ? ` wait${s.wait}s` : ''}${s.hold ? ` hold${s.hold}s` : ''}`).join(' → '))}</div>
              ${((c.steps || []).filter(s => s.vfx || s.sfx).length) ? `<div class="font-mono text-[8.5px] text-amber-300/70 truncate">fx/sfx on: ${escapeHtml((c.steps || []).filter(s => s.vfx || s.sfx).map(s => s.clip).join(', '))}</div>` : ''}
            </div>
            <button class="px-2 py-0.5 rounded-full bg-violet-400/15 hover:bg-violet-400/30 border border-violet-400/35 font-mono text-[9px] font-bold text-violet-200 tactile-btn shrink-0" data-seq-play="${escapeHtml(c.name)}">PLAY</button>
            <button class="w-6 h-6 rounded-md bg-white/[0.06] hover:bg-white/[0.15] border border-white/[0.1] flex items-center justify-center text-zinc-300 tactile-btn shrink-0" data-seq-edit="${escapeHtml(c.name)}" title="Edit this sequence — steps, speeds, waits, holds, fx, sfx"><span class="material-symbols-outlined text-[12px]">edit</span></button>
          </div>`).join('')
          + `<div class="font-mono text-[8.5px] text-zinc-600 leading-snug">They also play from the stage-bar SEQUENCES chip · edit from the SETUP card · author inside an automation round with {"op":"sequence"} · the live whole-sequence speed tunes from the chip menu.</div>`;
        host.querySelectorAll('[data-seq-play]').forEach(b =>
          b.addEventListener('click', () => {
            if (typeof comboStart === 'function' && comboStart(b.dataset.seqPlay)) {
              toast('SEQUENCE RUNNING', `${b.dataset.seqPlay} — the stage plays the steps in order.`, 'ok');
            }
          }));
        host.querySelectorAll('[data-seq-edit]').forEach(b =>
          b.addEventListener('click', () => {
            if (typeof openComboEditor === 'function') openComboEditor(b.dataset.seqEdit);
          }));
      };
      body.querySelector('#an-seq-ask').addEventListener('click', () => {
        if (typeof copyComboAsk === 'function') copyComboAsk();
      });
      body.querySelector('#an-seq-paste').addEventListener('click', () => {
        if (typeof pasteComboReply === 'function') pasteComboReply();
      });

      renderChips();
      return body;
    }

    const close = () => { modal.classList.add('hidden'); modal.classList.remove('flex'); };
    const show = html => {
      const r = document.getElementById('animate-report');
      r.innerHTML = html; r.classList.remove('hidden');
    };

    /* ------------------------------------------------------------------
     * The lock editor
     * ------------------------------------------------------------------ */
    function scopeChoices() {
      const out = [{ v: '', label: 'STUDIO (every folder)' }];
      folders.forEach(f => out.push({ v: `dir:${f}`, label: `FOLDER ${f}/` }));
      return out;
    }

    function renderLockCard() {
      const body = dom();
      const sub = body.querySelector('#an-lock-sub');
      const title = body.querySelector('#an-lock-title');
      if (lock.clips && lock.clips.length) {
        title.textContent = `ANIMATION LOCK · ${lock.clips.length} CLIP${lock.clips.length === 1 ? '' : 'S'}`;
        sub.textContent = `${lock.fromLabel || 'scope'} — ${lock.clips.map(c => c.name).join(', ')}`;
      } else {
        title.textContent = 'ANIMATION LOCK';
        sub.textContent = 'no lock on this scope';
      }
      const sel = body.querySelector('#an-lock-scope');
      const choices = scopeChoices();
      const p = getActiveProject();
      const folder = (p && p.folder) || '';
      const cur = `dir:${folder}`;
      sel.innerHTML = choices.map(c =>
        `<option value="${escapeHtml(c.v)}"${c.v === cur && folder ? ' selected' : ''}>${escapeHtml(c.label)}</option>`).join('');
      sel.onchange = () => loadLock(sel.value);
      body.querySelector('#an-lock-notes').value = lock.notes || '';
      renderLockRows();
    }

    function renderLockRows() {
      const host = dom().querySelector('#an-lock-rows');
      host.innerHTML = (lock.clips || []).map((c, i) => `
        <div class="flex items-center gap-1.5">
          <input class="w-32 shrink-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-100" value="${escapeHtml(c.name || '')}" placeholder="clip name" data-an-lock-name="${i}"/>
          <input class="flex-1 min-w-0 bg-black/60 border border-white/[0.1] rounded-lg px-2 py-1 font-mono text-[10px] text-zinc-300" value="${escapeHtml(c.desc || '')}" placeholder="what it must read like — the AI obeys this line" data-an-lock-desc="${i}"/>
          <button class="w-5 h-5 shrink-0 rounded-md bg-red-500/15 hover:bg-red-500/35 text-red-300 flex items-center justify-center tactile-btn" data-an-lock-del="${i}" title="Remove">
            <span class="material-symbols-outlined text-[11px]">close</span>
          </button>
        </div>`).join('') || '<div class="font-mono text-[9.5px] text-zinc-600">No clips required yet — add one, or paste the set into the first row.</div>';
      host.querySelectorAll('[data-an-lock-name]').forEach(el =>
        el.addEventListener('input', () => { lock.clips[+el.dataset.anLockName].name = el.value.trim(); }));
      host.querySelectorAll('[data-an-lock-desc]').forEach(el =>
        el.addEventListener('input', () => { lock.clips[+el.dataset.anLockDesc].desc = el.value.trim(); }));
      host.querySelectorAll('[data-an-lock-del]').forEach(el =>
        el.addEventListener('click', () => { lock.clips.splice(+el.dataset.anLockDel, 1); renderLockRows(); }));
    }

    async function loadLock(scope) {
      try {
        const body = { scope: scope || '' };
        const p = getActiveProject();
        if (!scope && p) body.projectId = p.id;
        const r = await apiCall('/api/anim-lock', { method: 'POST', body: JSON.stringify(body) });
        folders = r.folders || folders;
        lock = (r.lock && lock.clips) ? r.lock : { clips: [], notes: '', from: '', fromLabel: '' };
        if (scope && r.lock) lock = r.lock;
        renderLockCard();
      } catch (err) {
        toast('LOCK READ FAILED', err.message, 'err');
      }
    }

    async function saveLock() {
      const body = dom();
      const scope = body.querySelector('#an-lock-scope').value;
      const clips = (lock.clips || []).filter(c => c.name);
      if (!clips.length) { toast('NOTHING TO LOCK', 'Name at least one required clip.', 'warn'); return; }
      try {
        const r = await withBusy('SAVING THE LOCK…', () => apiCall('/api/anim-lock/set', {
          method: 'POST',
          body: JSON.stringify({ scope, clips, notes: body.querySelector('#an-lock-notes').value }),
        }));
        lock = r.lock && r.lock.clips ? r.lock : lock;
        body.querySelector('#an-lock-note').textContent = 'saved';
        setTimeout(() => { body.querySelector('#an-lock-note').textContent = ''; }, 1600);
        toast('ANIMATION LOCK SAVED',
          `${clips.length} required clip(s) — every model in scope is asked for the set.`, 'ok');
        renderLockCard();
      } catch (err) { toast('LOCK SAVE FAILED', err.message, 'err'); }
    }

    async function clearLock() {
      const body = dom();
      const scope = body.querySelector('#an-lock-scope').value;
      try {
        await apiCall('/api/anim-lock/clear', {
          method: 'POST', body: JSON.stringify({ scope }),
        });
        lock = { clips: [], notes: '', from: '', fromLabel: '' };
        body.querySelector('#an-lock-notes').value = '';
        renderLockRows();
        renderLockCard();
        toast('ANIMATION LOCK CLEARED', 'Nothing is required of new clips in that scope now.', 'ok');
      } catch (err) { toast('LOCK CLEAR FAILED', err.message, 'err'); }
    }

    /* ------------------------------------------------------------------
     * Batch rig picker
     * ------------------------------------------------------------------ */
    function animatableAssets() {
      return Object.values(state.projects || {})
        .filter(p => {
          if (!['model', 'auto'].includes(p.track) && resolvedTrack(p) !== 'model') return false;
          const head = p.commits.find(x => x.id === p.headCommitId) || p.commits[p.commits.length - 1] || {};
          return head.status === 'PASS';
        })
        .sort((a, b) => (a.folder || '').localeCompare(b.folder || '') || a.name.localeCompare(b.name));
    }

    function renderBatchPick() {
      const host = dom().querySelector('#an-batch-pick');
      const all = animatableAssets();
      const inFolder = batchPick.folder
        ? all.filter(p => (p.folder || '') === batchPick.folder
                        || (p.folder || '').startsWith(batchPick.folder + '/'))
        : all;
      if (!batchPick.ids.size && inFolder.length) {
        batchPick.ids = new Set(inFolder.map(p => p.id));
      }
      host.innerHTML = `
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-mono text-[9.5px] text-zinc-400 shrink-0">FOLDER</span>
          <select class="bg-black/60 border border-white/[0.1] rounded-full px-2.5 py-1 font-mono text-[10px] text-zinc-200" id="an-batch-folder">
            <option value="">every folder</option>
            ${folders.map(f => `<option value="${escapeHtml(f)}"${batchPick.folder === f ? ' selected' : ''}>${escapeHtml(f)}/</option>`).join('')}
          </select>
          <span class="font-mono text-[9.5px] text-zinc-500" id="an-batch-count"></span>
          <div class="flex-1"></div>
          <button class="px-2 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="an-batch-all">ALL</button>
          <button class="px-2 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="an-batch-none">NONE</button>
        </div>
        <div class="max-h-44 overflow-y-auto flex flex-col gap-1 pr-1">
          ${inFolder.map(p => `
            <label class="flex items-center gap-2 px-2 py-1 rounded-lg bg-white/[0.03] border border-white/[0.06] cursor-pointer min-w-0">
              <input type="checkbox" class="accent-emerald-400 shrink-0" data-an-pick="${escapeHtml(p.id)}" ${batchPick.ids.has(p.id) ? 'checked' : ''}/>
              <span class="material-symbols-outlined text-[12px] text-zinc-400 shrink-0">view_in_ar</span>
              <span class="font-mono text-[10.5px] text-zinc-200 truncate flex-1">${escapeHtml(p.name)}</span>
              <span class="font-mono text-[9px] text-zinc-600 shrink-0 truncate max-w-[140px]">${escapeHtml(p.folder || 'unfiled')}</span>
            </label>`).join('') || '<div class="font-mono text-[10px] text-zinc-500 py-3 text-center">No compiling models anywhere — make some first.</div>'}
        </div>`;
      host.querySelector('#an-batch-folder').onchange = e => {
        batchPick.folder = e.target.value;
        batchPick.ids = new Set();
        renderBatchPick();
        renderTally();
      };
      host.querySelector('#an-batch-all').addEventListener('click', () => {
        batchPick.ids = new Set(inFolder.map(p => p.id)); renderBatchPick(); renderTally();
      });
      host.querySelector('#an-batch-none').addEventListener('click', () => {
        batchPick.ids = new Set(); renderBatchPick(); renderTally();
      });
      host.querySelectorAll('[data-an-pick]').forEach(el =>
        el.addEventListener('change', () => {
          if (el.checked) batchPick.ids.add(el.dataset.anPick);
          else batchPick.ids.delete(el.dataset.anPick);
          renderTally();
        }));
      renderTally();
    }

    /* ------------------------------------------------------------------
     * Chips + tally
     * ------------------------------------------------------------------ */
    function renderChips() {
      const host = dom().querySelector('#animate-chips');
      if (!host) return;
      host.innerHTML = '';
      COMBAT_CHIPS.forEach(ch => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-300 hover:text-white tactile-btn';
        b.textContent = ch.label;
        b.title = `Add: ${ch.clips}`;
        b.addEventListener('click', () => {
          const clipsEl = dom().querySelector('#animate-clips');
          const cur = clipsEl.value.split(',').map(s => s.trim()).filter(Boolean);
          ch.clips.split(',').forEach(c => { if (!cur.includes(c)) cur.push(c); });
          clipsEl.value = cur.join(', ');
        });
        host.appendChild(b);
      });
    }

    function renderTally() {
      const read = animPastedReader(document.getElementById('animate-input').value);
      const tally = document.getElementById('animate-tally');
      const n = read.clips.length;
      if (!n) {
        tally.textContent = mode === 'batch' ? 'no clips pasted' : 'no clips pasted';
        tally.className = 'font-mono text-[10.5px] text-zinc-500';
        return;
      }
      const parts = [];
      if (mode === 'batch' && read.assets.length) parts.push(`${read.assets.length} @asset group(s)`);
      parts.push(`${n} clip(s): ${read.clips.slice(0, 6).map(c => c.name).join(', ')}${n > 6 ? '…' : ''}`);
      tally.textContent = parts.join(' · ');
      tally.className = 'font-mono text-[10.5px] text-emerald-300';
    }

    /* ------------------------------------------------------------------
     * Mode switching
     * ------------------------------------------------------------------ */
    function setMode(m) {
      mode = m;
      const s = document.getElementById('animate-mode-single');
      const b = document.getElementById('animate-mode-batch');
      s.classList.toggle('bg-white', m === 'single');
      s.classList.toggle('text-zinc-950', m === 'single');
      s.classList.toggle('text-zinc-400', m !== 'single');
      b.classList.toggle('bg-white', m === 'batch');
      b.classList.toggle('text-zinc-950', m === 'batch');
      b.classList.toggle('text-zinc-400', m !== 'batch');
      document.getElementById('animate-title').textContent =
        m === 'batch' ? 'ANIMATE A BATCH OF RIGS' : 'ANIMATE THIS REVISION';
      document.getElementById('animate-copy-label').textContent =
        m === 'batch' ? 'COPY THE ONE BATCH PROMPT' : 'COPY THE CLIPS-ONLY PROMPT';
      document.getElementById('animate-paste-label').textContent =
        m === 'batch' ? 'Paste the answer — @asset <name> before each rig' : 'Paste the clips back';
      document.getElementById('animate-paste-hint').textContent =
        m === 'batch' ? 'One answer, every rig. Each group starts with a line like  @asset moss_stalker' : '';
      dom().querySelector('#an-batch-pick').classList.toggle('hidden', m !== 'batch');
      dom().querySelector('#an-batch-pick').classList.toggle('flex', m === 'batch');
      dom().querySelector('#an-single-clips').classList.toggle('hidden', m === 'batch');
      document.getElementById('animate-apply').textContent =
        m === 'batch' ? 'MERGE INTO EVERY RIG' : 'MERGE & COMPILE';
      if (m === 'batch') renderBatchPick();
      dom().querySelector('#an-coverage').classList.toggle('hidden', false);
      renderTally();
    }

    /* ------------------------------------------------------------------
     * Coverage
     * ------------------------------------------------------------------ */
    async function refreshCoverage() {
      const ids = mode === 'batch'
        ? [...batchPick.ids]
        : [((getActiveProject() || {}).id)].filter(Boolean);
      if (!ids.length) return;
      try {
        const r = await apiCall('/api/animate/coverage', {
          method: 'POST', body: JSON.stringify({ assets: ids }),
        });
        const rows = r.assets || [];
        const host = dom().querySelector('#an-coverage-rows');
        dom().querySelector('#an-coverage').classList.remove('hidden');
        dom().querySelector('#an-coverage-sub').textContent =
          rows.every(a => a.complete) && rows.some(a => a.required.length)
            ? 'every rig carries its whole required set'
            : 'judged against the lock on each rig\u2019s folder';
        host.innerHTML = rows.map(a => `
          <div class="flex items-center gap-2 px-2 py-1 rounded-lg ${a.complete && a.required.length ? 'bg-emerald-400/[0.07] border-emerald-400/25' : 'bg-white/[0.03] border-white/[0.07]'} border min-w-0">
            <span class="material-symbols-outlined text-[12px] ${a.complete && a.required.length ? 'text-emerald-300' : 'text-amber-300'} shrink-0">${a.complete && a.required.length ? 'check_circle' : 'error'}</span>
            <span class="font-mono text-[10px] text-zinc-200 truncate w-28 shrink-0" title="${escapeHtml(a.name)}">${escapeHtml(a.name)}</span>
            <span class="font-mono text-[9px] text-zinc-500 truncate flex-1 min-w-0">
              ${a.required.length
                ? (a.missing.length
                    ? `missing: <span class="text-amber-300">${a.missing.map(escapeHtml).join(', ')}</span>`
                    : `${a.required.length} required, all present`)
                : 'no lock on its folder — set one above'}
            </span>
          </div>`).join('');
      } catch (err) {
        toast('COVERAGE FAILED', err.message, 'err');
      }
    }

    /* ------------------------------------------------------------------
     * Open / copy / apply
     * ------------------------------------------------------------------ */
    async function open() {
      const p = getActiveProject();
      dom();
      document.getElementById('animate-report').classList.add('hidden');
      document.getElementById('animate-input').value = '';
      renderTally();
      if (p) {
        document.getElementById('animate-rig').textContent = `${p.name} · ${resolvedTrack(p)}`;
        const seeded = clipsFromBrief(state.lastInstruction || '')
          .concat(clipsFromBrief((getActiveCommit() || {}).note || ''));
        const uniq = [...new Set(seeded)];
        document.getElementById('animate-clips').value = uniq.join(', ');
        document.getElementById('animate-clip-hint').textContent = uniq.length
          ? 'Taken from the brief — edit if you want different clips.'
          : 'Leave blank for idle, walk, attack, hit, death.';
      } else {
        document.getElementById('animate-rig').textContent = 'no asset open — batch mode still works';
        document.getElementById('animate-clips').value = '';
      }
      batchPick = { folder: (p && p.folder) || '', ids: new Set() };
      await loadLock(batchPick.folder ? `dir:${batchPick.folder}` : '');
      setMode(p ? 'single' : 'batch');
      modal.classList.remove('hidden'); modal.classList.add('flex');
      // (2026.12.21-3) the sequences panel reads the rig's live presets
      if (typeof loadCombos === 'function') {
        loadCombos().catch(() => {});
      } else if (window.__seqRowsPaint) { try { window.__seqRowsPaint(); } catch {} }
    }

    document.getElementById('open-animate-btn').addEventListener('click', open);
    document.getElementById('animate-close').addEventListener('click', close);
    document.getElementById('animate-cancel').addEventListener('click', close);
    document.getElementById('animate-mode-single').addEventListener('click', () => setMode('single'));
    document.getElementById('animate-mode-batch').addEventListener('click', () => setMode('batch'));
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    document.getElementById('animate-input').addEventListener('input', renderTally);

    document.getElementById('animate-copy').addEventListener('click', async e => {
      const btn = e.currentTarget;
      try {
        let prompt = '';
        if (mode === 'batch') {
          const ids = [...batchPick.ids];
          if (!ids.length) { toast('NOTHING PICKED', 'Tick the rigs to animate.', 'warn'); return; }
          const r = await withBusy('BUILDING ONE BATCH PROMPT…', () => apiCall('/api/animate/prompt-batch', {
            method: 'POST', body: JSON.stringify({ assets: ids }),
          }));
          prompt = r.prompt || '';
          await copyTextRobust(prompt);
          btn.classList.add('bg-emerald-400/20');
          setTimeout(() => btn.classList.remove('bg-emerald-400/20'), 700);
          show(`<div class="text-zinc-200">One prompt, ${ids.length} rig(s) — the grammar is stated once.</div>`
            + `<div class="text-zinc-500 mt-1">The answer needs a line <span class="text-zinc-300">@asset &lt;name&gt;</span> before each rig's clips; paste it back below.</div>`);
          toast('BATCH PROMPT COPIED', `${ids.length} rig(s) · one round trip`, 'ok');
        } else {
          const p = getActiveProject();
          if (!p) { toast('NO ASSET OPEN', 'Open one, or switch to BATCH.', 'warn'); return; }
          const r = await withBusy('BUILDING THE CLIP PROMPT…', () => apiCall('/api/animate/prompt', {
            method: 'POST',
            body: JSON.stringify({
              projectId: p.id,
              clips: document.getElementById('animate-clips').value,
            }),
          }));
          prompt = r.prompt || '';
          await copyTextRobust(prompt);
          btn.classList.add('bg-emerald-400/20');
          setTimeout(() => btn.classList.remove('bg-emerald-400/20'), 700);
          show(`<div class="text-zinc-200">Prompt copied — ${(r.bones || []).length} bone(s) named in it.</div>`
            + `<div class="text-zinc-500 mt-1">${(r.bones || []).map(escapeHtml).join(', ')}</div>`
            + ((r.existing || []).length ? `<div class="text-zinc-500 mt-1">already on this rig: ${(r.existing || []).map(escapeHtml).join(', ')}</div>` : '')
            + ((r.existingFx || []).length ? `<div class="text-zinc-500 mt-1">fx already defined: ${(r.existingFx || []).map(escapeHtml).join(', ')}</div>` : ''));
          toast('CLIPS PROMPT COPIED', 'It names the real bones and teaches the combat syntax', 'ok');
        }
      } catch (err) {
        show(`<div class="text-red-300">${escapeHtml(err.message)}</div>`);
      }
    });

    document.getElementById('animate-apply').addEventListener('click', async () => {
      const read = animPastedReader(document.getElementById('animate-input').value);
      if (!read.clips.length) {
        show('<div class="text-red-300">No animation blocks in that text — each clip starts with '
          + '<span class="text-zinc-300">animation "name"</span>.</div>');
        return;
      }
      try {
        if (mode === 'batch') {
          const ids = [...batchPick.ids];
          if (!ids.length) { toast('NOTHING PICKED', 'Tick the rigs to animate.', 'warn'); return; }
          const boot = await withBusy(`MERGING INTO ${ids.length} RIG${ids.length === 1 ? '' : 'S'}…`, () =>
            apiCall('/api/animate/apply-batch', {
              method: 'POST',
              body: JSON.stringify({ assets: ids, text: document.getElementById('animate-input').value }),
            }));
          applyBootstrapState(boot);
          const rows = boot.intake || [];
          const pass = rows.filter(r => r.status === 'PASS').length;
          const made = rows.filter(r => r.projectId).map(r => r.projectId);
          if (made.length) markFresh(made);
          document.getElementById('animate-input').value = '';
          renderTally(); close();
          renderAll(); await rebuildStage(); await refreshPromptPreview();
          await refreshCoverage();
          toast('BATCH ANIMATED',
            `${pass} of ${rows.length} rig(s) compiled — coverage panel is open`,
            pass === rows.length ? 'ok' : 'warn');
        } else {
          const p = getActiveProject();
          if (!p) { toast('NO ASSET OPEN', 'Open one, or switch to BATCH.', 'warn'); return; }
          const boot = await withBusy(`MERGING ${read.clips.length} CLIP${read.clips.length === 1 ? '' : 'S'}…`, () =>
            apiCall('/api/animate/apply', {
              method: 'POST',
              body: JSON.stringify({
                projectId: p.id, text: document.getElementById('animate-input').value,
                style: activeStyle(), styleLock: state.settings.styleLock || '',
              }),
            }));
          applyBootstrapState(boot);
          const hc = getActiveCommit();
          document.getElementById('animate-input').value = '';
          renderTally(); close();
          renderAll(); await rebuildStage(); await refreshPromptPreview();
          await refreshCoverage();
          if (hc && hc.status === 'PASS') {
            toast('CLIPS MERGED', `${read.clips.map(c => c.name).join(', ')} — geometry untouched`, 'ok');
          } else {
            toast('MERGED WITH ERRORS', 'See the report panel — the geometry was still preserved.', 'warn');
          }
        }
      } catch (err) {
        show(`<div class="text-red-300">${escapeHtml(err.message)}</div>`);
      }
    });
  })();

