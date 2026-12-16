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

  /* (2026.12.16-5) THE EXAMPLE ROW, shared by both bank cards (the vfx
   * card at 84 reads the same helper). `example=<model>` on a bank's
   * declaration says which existing model the bank plays against; this
   * row says WHICH model that resolved to - or says, in amber, that the
   * name matches no asset, so the fix (rename it, or make the model) is
   * obvious instead of silent. */
  window.__bankExampleRow = function bankExampleRow(m, verb) {
    if (!m || !m.example) return '';
    if (m.exampleProjectId) {
      return `<div class="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-sky-400/[0.07] border border-sky-400/20">
        <span class="material-symbols-outlined text-[13px] text-sky-300">view_in_ar</span>
        <span class="font-mono text-[9px] text-zinc-400">${verb === 'shown on' ? 'SHOWN ON' : 'HEARD AGAINST'}:</span>
        <span class="font-mono text-[9.5px] font-bold text-sky-200">${escapeHtml(m.example)}</span>
        <span class="font-mono text-[8.5px] text-zinc-500">the stage loads this model and the bank plays on it</span>
      </div>`;
    }
    return `<div class="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-amber-400/[0.07] border border-amber-400/25">
      <span class="material-symbols-outlined text-[13px] text-amber-300">warning</span>
      <span class="font-mono text-[9px] text-zinc-400">EXAMPLE:</span>
      <span class="font-mono text-[9.5px] font-bold text-amber-200">${escapeHtml(m.example)}</span>
      <span class="font-mono text-[8.5px] text-amber-300/80">no asset with this name exists - the stage shows the bank's own display instead</span>
    </div>`;
  };

  /* (2026.12.16-7) THE CARD IS RETIRED - the bank lives in its own
   * right-dock tab now (102-bank-tab.js): full-height, internally
   * scrollable, filterable. The shared example row helper above stays
   * (the BANK tab renders the same showcase line). */
  window.__renderSfxCard = function renderSfxCard() { return; };
