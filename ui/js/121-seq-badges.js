/* =====================================================================
 * DesignBridge Studio - 121-seq-badges.js
 * SEQUENCE BADGES - the model's presets, on the model-facing surfaces.
 *                                               (2026.12.23-7)
 *
 * "MAKE SURE THAT THE SEQUENTIAL ANIMATION FEATURE where the AI can
 *  CREATE THE FORMAT TO DO THE SEQUENTIAL THING AND IT'S SAVED PROPERLY
 *  AND WE CAN SEE IT AND IT'S PART OF THE MODEL THING."
 *
 * The feature is real and it is saved (111-anim-combos.js, the
 * strata.animcombo.v1 presets riding asset_meta) - but it was visible
 * ONLY inside the SETUP card. A model "has" sequences the way it has
 * clips, so the library rows and the grid cards must say so the same
 * way their audiovisual badges already count bones, clips, fx and sfx:
 * one small chip, no fetch, read straight off the payload the row
 * already holds.
 *
 * THE COUNT CONTRACT (backend round 2026.12.23-7): every project in the
 * bootstrap state carries `metaCounts` = {key: count} in BOTH slim and
 * full forms, so `p.metaCounts.anim_combos` is the per-asset sequence
 * count without opening anything. An OLDER server (or a cached payload)
 * ships no metaCounts: the helper then answers '' and every chip simply
 * hides - never a crash, never a NaN, never the word "undefined".
 *
 * This file is deliberately tiny and synchronous: one pure helper that
 * turns a project object into a chip (or nothing), plus the count
 * reader behind it. The async side (the identity card's names + PLAY
 * row) goes through the existing /api/animcombo/get door in
 * 66-identity-card.js, so there is no second fetcher to fall out of
 * step with the editor.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------
   * seqCountOf(project) - the honest number, 0 when unknown.
   * Numbers only: 0, undefined, missing, non-number, non-integer or
   * negative values all answer 0, because a chip that guesses is worse
   * than a chip that is absent. The full-form `meta` fallback only
   * counts when it finds a real ARRAY - a corrupt or foreign value
   * hides the chip instead of painting a lie.
   * ------------------------------------------------------------------ */
  function seqCountOf(project) {
    const mc = (project && project.metaCounts) || null;
    const raw = mc ? mc.anim_combos : undefined;
    if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) return raw;
    // Full-form payloads carry `meta` = {key: value} as well; an older
    // or count-less entry can still be counted from the real array.
    const meta = (project && project.meta) || null;
    const list = meta ? meta.anim_combos : null;
    if (Array.isArray(list) && list.length > 0) return list.length;
    return 0;
  }

  /* ------------------------------------------------------------------
   * seqBadgeFor(project) - the chip as an HTML string, '' when the
   * asset has nothing to say. Phrased like the sibling audiovisual
   * badges ("3 CLIPS", "2 FX", "1 SFX" - the count first, the word
   * spelled out), so "2 SEQUENCES" reads as one more line of the same
   * footprint. Violet is the sequences' colour everywhere in this
   * studio - the SETUP card's queue icons, the PLAY pills, the stage
   * chip's idle border - so the library chip and the feature it points
   * at are the same colour on purpose. 15-render.js places it inside
   * the row's existing badge line, so no row ever changes height.
   * ------------------------------------------------------------------ */
  function seqBadgeFor(project) {
    const n = seqCountOf(project);
    if (!n) return '';
    const count = escapeHtml(String(n));
    return `<span class="inline-flex items-center px-1.5 py-px rounded-full bg-violet-400/10 border border-violet-400/30 font-mono text-[8px] font-semibold text-violet-200 whitespace-nowrap shrink-0" title="${count} animation sequence${n === 1 ? '' : 's'} — named chains of this asset's own clips, each step with its own speed, effect and sound. PLAY them from SETUP → ANIMATION COMBOS or the stage-bar SEQUENCES chip; the identity card lists them too.">${count} SEQUENCE${n === 1 ? '' : 'S'}</span>`;
  }

  window.seqCountOf = seqCountOf;
  window.seqBadgeFor = seqBadgeFor;
