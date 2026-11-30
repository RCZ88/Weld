/* =====================================================================
 * DesignBridge Studio - 35-animate.js
 * ANIMATE AN EXISTING REVISION - clips-only round trip.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * ANIMATE AN EXISTING REVISION
   * Asking for geometry and clips in one answer makes the model re-emit
   * every box to add a wave - expensive, and it routinely damages a mesh
   * that was already approved. Here the clips come back on their own and
   * are merged into the revision you already have.
   *
   * The clip list is seeded from the brief: a description that ends
   * "Animations: idle, run, hit" already said what it wants, so there is
   * nothing to retype. The combat chips are the clip set a fighting game
   * actually reaches for; one tap each beats remembering the vocabulary.
   * ===================================================================== */
  function clipsFromBrief(text) {
    // The line sits wherever the model put it - usually at the end of a
    // paragraph, mid-sentence ("...in dark undergrowth. Animations: `idle`,
    // `run`.") - so this is deliberately not anchored to a line start.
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
    { clips: 'hit_react, block', label: 'REACT' },
    { clips: 'cast_spell', label: 'CAST' },
    { clips: 'shoot, reload', label: 'SHOOT' },
    { clips: 'death', label: 'DEATH' },
  ];

  (function wireAnimate() {
    const modal = document.getElementById('animate-modal');
    if (!modal) return;
    const input = document.getElementById('animate-input');
    const clipsEl = document.getElementById('animate-clips');
    const report = document.getElementById('animate-report');
    const tally = document.getElementById('animate-tally');

    const close = () => { modal.classList.add('hidden'); modal.classList.remove('flex'); };
    const show = html => { report.innerHTML = html; report.classList.remove('hidden'); };

    /** Count the clips, events and fx in the pasted text, the same way the
     *  server will, so the tally under the button never lies. */
    function pastedClips() {
      let body = input.value || '';
      const fence = /```[A-Za-z]*\s*([\s\S]*?)```/.exec(body);
      if (fence) body = fence[1];
      const out = [];
      body.split('\n').forEach(l => {
        const t = l.trim();
        if (/^animation\b/i.test(t)) {
          const q = /"([^"]+)"/.exec(t);
          out.push(q ? q[1] : (t.split(/\s+/)[1] || '?'));
        }
      });
      return out;
    }
    function pastedCount(kind) {
      let body = input.value || '';
      const fence = /```[A-Za-z]*\s*([\s\S]*?)```/.exec(body);
      if (fence) body = fence[1];
      let n = 0;
      body.split('\n').forEach(l => {
        const t = l.trim();
        if (kind === 'fx') { if (/^fx\b/i.test(t)) n++; }
        else if (kind === 'event') { if (/^event\b/i.test(t)) n++; }
      });
      return n;
    }

    function renderTally() {
      const c = pastedClips();
      const ev = pastedCount('event');
      const fx = pastedCount('fx');
      if (!c.length) {
        tally.textContent = 'no clips pasted';
        tally.className = 'font-mono text-[10.5px] text-zinc-500';
        return;
      }
      const extra = [
        ev ? `${ev} event${ev === 1 ? '' : 's'}` : '',
        fx ? `${fx} fx${fx === 1 ? '' : 's'}` : '',
      ].filter(Boolean).join(' + ');
      tally.textContent = `${c.length} clip(s): ${c.join(', ')}` + (extra ? ` · ${extra}` : '');
      tally.className = 'font-mono text-[10.5px] text-emerald-300';
    }
    input.addEventListener('input', renderTally);

    function renderChips() {
      const host = document.getElementById('animate-chips');
      if (!host) return;
      host.innerHTML = '';
      COMBAT_CHIPS.forEach(ch => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-300 hover:text-white tactile-btn';
        b.textContent = ch.label;
        b.title = `Add: ${ch.clips}`;
        b.addEventListener('click', () => {
          const cur = clipsEl.value.split(',').map(s => s.trim()).filter(Boolean);
          ch.clips.split(',').forEach(c => { if (!cur.includes(c)) cur.push(c); });
          clipsEl.value = cur.join(', ');
        });
        host.appendChild(b);
      });
    }
    renderChips();

    async function open() {
      const p = getActiveProject();
      if (!p) { toast('NO ASSET OPEN', 'Open the asset you want to animate first.', 'warn'); return; }
      if (!requireServer()) return;
      report.classList.add('hidden');
      input.value = '';
      renderTally();
      document.getElementById('animate-rig').textContent = `${p.name} · ${resolvedTrack(p)}`;
      const seeded = clipsFromBrief(state.lastInstruction || '')
        .concat(clipsFromBrief((getActiveCommit() || {}).note || ''));
      const uniq = [...new Set(seeded)];
      clipsEl.value = uniq.join(', ');
      document.getElementById('animate-clip-hint').textContent = uniq.length
        ? 'Taken from the brief — edit if you want different clips.'
        : 'Leave blank for idle, walk, attack, hit, death.';
      modal.classList.remove('hidden'); modal.classList.add('flex');
    }

    document.getElementById('open-animate-btn').addEventListener('click', open);
    document.getElementById('animate-close').addEventListener('click', close);
    document.getElementById('animate-cancel').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });

    document.getElementById('animate-copy').addEventListener('click', async e => {
      const p = getActiveProject(); if (!p) return;
      const btn = e.currentTarget;
      try {
        const r = await withBusy('BUILDING THE CLIP PROMPT…', () => apiCall('/api/animate/prompt', {
          method: 'POST',
          body: JSON.stringify({ projectId: p.id, clips: clipsEl.value }),
        }));
        await navigator.clipboard.writeText(r.prompt || '');
        btn.classList.add('bg-emerald-400/20');
        setTimeout(() => btn.classList.remove('bg-emerald-400/20'), 700);
        show(`<div class="text-zinc-200">Prompt copied — ${(r.bones || []).length} bone(s) named in it.</div>`
          + `<div class="text-zinc-500 mt-1">${(r.bones || []).map(escapeHtml).join(', ')}</div>`
          + ((r.existing || []).length ? `<div class="text-zinc-500 mt-1">already on this rig: ${(r.existing || []).map(escapeHtml).join(', ')}</div>` : '')
          + ((r.existingFx || []).length ? `<div class="text-zinc-500 mt-1">fx already defined: ${(r.existingFx || []).map(escapeHtml).join(', ')}</div>` : ''));
        toast('CLIPS PROMPT COPIED', 'It names the real bones and teaches the combat syntax', 'ok');
      } catch (err) {
        show(`<div class="text-red-300">${escapeHtml(err.message)}</div>`);
      }
    });

    document.getElementById('animate-apply').addEventListener('click', async () => {
      const p = getActiveProject(); if (!p) return;
      const got = pastedClips();
      const fxGot = pastedCount('fx');
      if (!got.length && !fxGot.length) {
        show('<div class="text-red-300">No animation blocks in that text — each clip starts with '
          + '<span class="text-zinc-300">animation "name"</span>.</div>');
        return;
      }
      try {
        const boot = await withBusy(`MERGING ${got.length} CLIP${got.length === 1 ? '' : 'S'}…`, () =>
          apiCall('/api/animate/apply', {
            method: 'POST',
            body: JSON.stringify({
              projectId: p.id, text: input.value,
              style: activeStyle(), styleLock: state.settings.styleLock || '',
            }),
          }));
        applyBootstrapState(boot);
        const hc = getActiveCommit();
        input.value = ''; renderTally(); close();
        renderAll(); await rebuildStage(); await refreshPromptPreview();
        if (hc && hc.status === 'PASS') {
          toast('CLIPS MERGED', `${got.join(', ')} — geometry untouched`, 'ok');
        } else {
          toast('MERGED WITH ERRORS', 'See the report panel — the geometry was still preserved.', 'warn');
        }
      } catch (err) {
        show(`<div class="text-red-300">${escapeHtml(err.message)}</div>`);
      }
    });
  })();

