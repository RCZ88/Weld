/* =====================================================================
 * DesignBridge Studio - 119-mode-purpose.js
 * THE MODE PURPOSE STRIP - what the live surface is FOR, said out loud.
 *                                            (2026.12.23-7)
 *
 * "the current state of the canvas mode is unclear. make SURE THAT IT
 *  HAS A PROPER FEATURE AND PROPER PURPOSE THERE. if there isn't then
 *  remove, if there is, then implement it there and like MAKE IT ALIVE
 *  AGAIN."
 *
 * Every mode of this slab HAS a real purpose - CAD authors one asset,
 * AUTO runs the AI round trip, SCENE arranges several assets on one
 * stage, WORLD is the block canvas - so nothing here is removed. The
 * job is making each purpose UNMISSABLE: one always-readable line under
 * the slab header that names WHAT THE LIVE SURFACE IS FOR and the FIRST
 * MOVE, repainted on every mode switch by the one painter every switch
 * already funnels through (paintSlabModeButtons in 50-scene-mode.js,
 * which setSceneMode / setWorldMode / setAutomateOpen all call - it
 * carries the window._paintModePurpose hook this file owns).
 *
 * This file also owns the HOW IT WORKS door both empty-state cards use
 * (the world card in 63, the scene card in 50): openManualPackerAt()
 * opens the manual packer (98-prompt-panel.js) NARROWED to one manual.
 * The packer's API cannot open a manual pre-ticked (PACKER.picked is
 * private and openManualPacker() takes no arguments), so the door
 * pre-fills the packer's own search box instead - the wanted manual is
 * the first visible row, one tick away. Honest, offline, no new deps.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* The four lines. One voice: the surface's NAME, what it is for in
   * one breath, then the first move. The door names are the REAL ones
   * on screen (NEW ASSET is the "N" door; the world's AI paste door is
   * PASTE THE AI'S JSON / NEW WORLD) - a strip that names a control
   * that does not exist would be a new lie, not a fix.
   *
   * Static constants authored here: nothing dynamic ever rides this
   * strip, so the innerHTML below needs no escaping. */
  const MODE_PURPOSE_TEXT = {
    cad: {
      lead: 'AUTHOR ONE ASSET',
      rest: 'write the brief, build, check the report.',
      move: 'pick an asset from the library or press N for a new one.',
    },
    auto: {
      lead: 'RUN THE AI ROUND TRIP',
      rest: 'paste a plan, watch the ledger, keep the rounds.',
      move: 'paste a plan or open a session.',
    },
    scene: {
      lead: 'SEVERAL ASSETS, ONE STAGE',
      rest: 'arrange models together, light them, save the arrangement.',
      move: 'add an asset from the panel.',
    },
    world: {
      lead: 'THE BLOCK CANVAS',
      rest: '1 block = 1 metre - paint the twelve forms by hand, paste the AI\'s world JSON, place models.',
      move: 'NEW WORLD or paste the AI\'s world JSON.',
    },
  };

  /* Which surface is live - the same precedence paintSlabModeButtons
   * uses for the header words (world wins, then scene, then auto, and
   * CAD is everything else). The world flag lives on window because the
   * earlier files read it that way; the other two are the shared
   * bindings 50 and 51 own, so the typeof guards are politeness, the
   * same politeness paintSlabModeButtons itself uses. */
  function slabModeNow() {
    if (window.__worldModeOn === true) return 'world';
    if (typeof sceneModeOn !== 'undefined' && sceneModeOn) return 'scene';
    if (typeof automateOpen !== 'undefined' && automateOpen) return 'auto';
    return 'cad';
  }

  /* THE STRIP PAINTER. Called on every mode switch (from inside
   * paintSlabModeButtons, 50-scene-mode.js) and once at load (below).
   * Cheap by design: one innerHTML swap of constant text, nothing
   * measured, nothing observed. */
  window._paintModePurpose = function paintModePurpose() {
    const strip = document.getElementById('mode-purpose-strip');
    if (!strip) return;
    const m = MODE_PURPOSE_TEXT[slabModeNow()] || MODE_PURPOSE_TEXT.cad;
    strip.innerHTML =
      `<b class="text-zinc-200 font-bold">${m.lead}</b>`
      + ` <span class="text-zinc-400">\u2014 ${m.rest}</span>`
      + ` <span class="text-zinc-300">First move: ${m.move}</span>`;
    strip.dataset.mode = slabModeNow();
    // The hover carries the whole sentence even on a narrow slab.
    strip.title = `${m.lead} \u2014 ${m.rest} First move: ${m.move}`;
  };

  /* ------------------------------------------------------------------
   * THE HOW IT WORKS DOOR (shared by both empty-state cards).
   *
   * (2026.12.23-7) "if there is, then implement it there" - a purpose
   * card without a way to LEARN the surface would be a poster, not a
   * door. This opens the manual packer narrowed to one manual. The
   * packer cannot be opened pre-ticked (its picked set is private and
   * openManualPacker() takes no arguments), so the door types into the
   * packer's own search box via its own input event - the manual the
   * card names is the first row on screen, one tick and one COPY away.
   * ------------------------------------------------------------------ */
  window.openManualPackerAt = function openManualPackerAt(needle, note) {
    if (typeof window.openManualPacker !== 'function') {
      toast('MANUAL PACKER NOT LOADED',
        'The prompt panel (98-prompt-panel.js) is missing - the HOW IT WORKS door needs it.', 'warn');
      return;
    }
    window.openManualPacker();
    const q = String(needle || '').trim();
    if (q) {
      const search = document.getElementById('manual-packer-search');
      if (search) {
        search.value = q;
        search.dispatchEvent(new Event('input'));   // the packer's own filter does the work
      }
    }
    if (note) toast('HOW IT WORKS', note, 'ok');
  };

  /* ------------------------------------------------------------------
   * THE STRIP ITSELF - built once, right after the chain has parsed.
   *
   * (2026.12.23-7) WHY THIS SPOT: the anchor named for this strip is
   * #slab-mode-toggle. Its own parent cluster is `shrink-0` - a
   * full-width line inside it would blow the header out at the 470px
   * slab default and be clipped mid-word by the pod's overflow-hidden,
   * which is the opposite of "always-readable". So the strip is
   * inserted directly after the HEADER ROW that owns the toggle:
   * still "after the toggle" in reading order (the very next band
   * under CAD / AUTO / SCENE / WORLD), spanning the full slab, and
   * visible in all four modes.
   *
   * studio.css is off-limits this round, and it fades EVERY direct
   * child of the slab that is not the live panel, the resizer or the
   * header when scene / world / automate opens - a new child would
   * vanish exactly when its words matter most. One tiny style element,
   * injected here with !important (the same weapon studio.css itself
   * uses when the frozen Tailwind order cannot be trusted), keeps the
   * strip readable through all three fades.
   * ------------------------------------------------------------------ */
  (function buildModePurposeStrip() {
    if (document.getElementById('mode-purpose-strip')) return;
    const toggle = document.getElementById('slab-mode-toggle');
    if (!toggle) return;
    const header = toggle.closest('#slab-header') || document.getElementById('slab-header');
    if (!header || !header.parentElement) return;

    const strip = document.createElement('div');
    strip.id = 'mode-purpose-strip';
    strip.className = 'w-full shrink-0 font-mono text-[10px] leading-snug text-zinc-400 '
      + 'px-1 py-1 border-b border-white/[0.06]';

    if (!document.getElementById('mode-purpose-strip-style')) {
      const styleEl = document.createElement('style');
      styleEl.id = 'mode-purpose-strip-style';
      styleEl.textContent = [
        '/* (2026.12.23-7) the mode purpose strip survives the slab\'s',
        ' * scene/world/automate fades - its whole job is to say what the',
        ' * LIVE surface is for. */',
        '#right-slab-content.scene-open > #mode-purpose-strip,',
        '#right-slab-content.world-open > #mode-purpose-strip,',
        '#right-slab-content.automate-open > #mode-purpose-strip {',
        '  opacity: 1 !important;',
        '  transform: none !important;',
        '  pointer-events: auto !important;',
        '}',
      ].join('\n');
      document.head.appendChild(styleEl);
    }

    header.parentElement.insertBefore(strip, header.nextSibling);
    window._paintModePurpose();     // the first paint - the chain starts in CAD
  })();
