/* =====================================================================
 * DesignBridge Studio - 77-sfx-track.js
 * THE SOUND BANK CARD - sfx as a first-class track, heard in the studio.
 *
 * "why is the sfx not something the ai can create custom? like it should
 *  be JUST LIKE ANY OF THE OTHER LIKE THE MODEL AND STRUCTURE AND
 *  EVERYTHING."
 *
 * A `soundbank <name>` document compiles like any other asset (the grammar
 * is the same sfx statement the model track knows), and when one is on
 * stage this card is its face: every cue listed with its voice and its
 * numbers, one PLAY button each (the same synth the WAV export renders
 * from), PLAY ALL to hear the bank in order, and the WAV export one click
 * away. No mesh, no viewport geometry - the card IS the display.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  window.__renderSfxCard = function renderSfxCard() {
    const m = state.mesh;
    const p = getActiveProject();
    // Show only for a compiling sfx asset: a broken bank has its REPORT
    // tab and its error badge, not a cue list with stale numbers.
    const on = !!(m && m.ok && m.kind === 'sfx' && Array.isArray(m.cues));
    let card = document.getElementById('sfx-bank-card');
    if (!on) { if (card) card.classList.add('hidden'); return; }
    const host = document.getElementById('comps-wrap')
      || document.getElementById('components-card');
    if (!host) return;
    if (!card) {
      card = document.createElement('div');
      card.id = 'sfx-bank-card';
      card.className = 'p-3 rounded-2xl bg-white/[0.04] border border-sky-400/25 flex flex-col gap-2';
      host.insertAdjacentElement('afterend', card);
    }
    card.classList.remove('hidden');
    const cues = m.cues || [];
    const total = cues.reduce((s, c) => s + (c.seconds || 0), 0);
    card.innerHTML = `
      <div class="flex items-center gap-2">
        <div class="w-7 h-7 rounded-lg bg-sky-400/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
          <span class="material-symbols-outlined text-[15px]">graphic_eq</span>
        </div>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[11px] font-bold text-white">SOUND BANK</div>
          <div class="font-mono text-[9.5px] text-zinc-500 truncate">
            ${escapeHtml(m.bank || (p && p.name) || '')} · ${cues.length} cue(s) · ${total.toFixed(2)} s total</div>
        </div>
        <button id="sfx-play-all" class="px-2.5 py-1 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 font-mono text-[9.5px] font-bold tactile-btn shrink-0" title="Play every cue in order - the whole bank as one listen">
          <span class="material-symbols-outlined text-[12px] align-middle">play_circle</span> PLAY ALL</button>
        <!-- (2026.12.5-1) THE WAV EXPORT, ON THE CARD. The one-click
             download for the thing a sound bank IS lived only in the
             right-click menu's format list - hear it here, then hunt a
             context menu for the files. Same route as fmt=sfx anywhere
             else; the file name and contents are byte-identical. -->
        <button id="sfx-wav-export" class="px-2.5 py-1 rounded-full bg-sky-400/90 hover:bg-sky-300 text-zinc-950 font-mono text-[9.5px] font-bold tactile-btn shrink-0" title="Download this bank as real .wav files - one file per cue, plus the sfx.json manifest">
          <span class="material-symbols-outlined text-[12px] align-middle">file_download</span> WAV</button>
      </div>
      ${(m.notes && m.notes.length) ? `<div class="font-mono text-[9.5px] text-zinc-400 leading-snug px-1">${escapeHtml(m.notes[0])}</div>` : ''}
      <div class="flex flex-col gap-1">
        ${cues.map((c, i) => `
          <div class="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-black/40 border border-white/[0.07]">
            <button data-sfx-play="${i}" class="w-6 h-6 rounded-full bg-sky-400/15 hover:bg-sky-400/30 border border-sky-400/30 text-sky-200 flex items-center justify-center tactile-btn shrink-0" title="Play this cue">
              <span class="material-symbols-outlined text-[13px]">volume_up</span></button>
            <span class="font-mono text-[10.5px] text-zinc-100 truncate flex-1" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
            <span class="font-mono text-[8.5px] text-sky-300/80 shrink-0">${escapeHtml(c.voice || '')}</span>
            <span class="font-mono text-[8.5px] text-zinc-500 shrink-0">${(c.seconds || 0).toFixed(2)}s</span>
          </div>`).join('') || '<div class="font-mono text-[9.5px] text-zinc-600 px-1">No cues - add sfx lines to the document.</div>'}
      </div>
      <div class="font-mono text-[8.5px] text-zinc-500 leading-snug">
        The same synth renders the WAV export (fmt <span class="text-zinc-300">sfx</span>) - what plays here is,
        sample for sample, what the engine downloads. Events in any model can fire a cue by name
        (<span class="text-zinc-300">sfx=${escapeHtml((cues[0] || {}).name || 'boom')}</span>), and world ops cue them the same way.</div>`;

    card.querySelectorAll('[data-sfx-play]').forEach(b =>
      b.addEventListener('click', () => {
        const c = cues[+b.dataset.sfxPlay];
        if (!c || !window.VFX) return;
        VFX.playSfxDef(c.def || {});
        toast('CUE PLAYED', `${c.name} · ${c.voice} · ${(c.seconds || 0).toFixed(2)}s`, 'ok');
      }));
    const all = card.querySelector('#sfx-play-all');
    if (all) all.addEventListener('click', () => {
      if (!window.VFX) return;
      let t = 0;
      cues.forEach(c => {
        setTimeout(() => { try { VFX.playSfxDef(c.def || {}); } catch {} },
          t * 1000);
        t += Math.max((c.seconds || 0.2) + 0.05, 0.25);
      });
      toast('BANK PLAYING', `${cues.length} cue(s), ${t.toFixed(1)}s`, 'ok');
    });
    // THE WAV EXPORT: the bank's whole point, one click from the card.
    const wavBtn = card.querySelector('#sfx-wav-export');
    if (wavBtn) wavBtn.addEventListener('click', () => {
      if (!requireServer()) return;
      const pid = state.activeProjectId;
      const commit = getActiveCommit();
      if (!pid || !commit) return;
      downloadFrom(`${API.BASE}/api/export/${pid}/${commit.id}/sfx`,
        'RENDERING THE WAVS…', `${(p && p.name) || 'sound bank'} · ${cues.length} cue(s)`)
        .then(res => toast('WAV BANK DOWNLOADED', `${res.name} · ${prettyBytes(res.bytes)}`, 'ok'))
        .catch(err => toast('WAV EXPORT FAILED', err.message, 'err'));
    });
  };
