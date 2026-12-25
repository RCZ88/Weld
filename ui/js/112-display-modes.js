/* =====================================================================
 * DesignBridge Studio - 112-display-modes.js
 * THE DISPLAY MODE REGISTRY — one table, every door.
 *
 * (2026.12.19-4) "THE WINDOW AND EVERYTHING SHOULD ALSO BE TACKLED AND
 * LIKE THE PROPER MANAGEMENT OF THE DIFFERENT MODES OF HOW A COMPONENT
 * IS ABLE TO BE DISPLAYED."
 *
 * Before this module, every surface invented its own idea of how an
 * asset may be shown: the stage drew banks as a totem or an example
 * model (05-stage-core.js, its own rules), the card transport was
 * hard-wired in 84-vfx-bank-card.js, texture shapes lived in
 * 65-texture-shapes.js, and nothing told the WINDOW system (73) that a
 * component in a window can switch the mode it is displayed in. Same
 * component, five doors, five private opinions.
 *
 * The registry is DATA, not behaviour: one table of the modes each
 * track supports, which is default, where each mode lives (stage,
 * card, window), and a one-line blurb the doors can show. The doors
 * read the registry; nothing invents a private list any more. A mode
 * a track does not have is refused at the table, not discovered by a
 * blank rectangle.
 *                                            (2026.12.23-6)
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope. Load order is defined by ui/index.html and must not change.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------
   * THE TABLE. mode ids are stable vocabulary (they ride windows and
   * localStorage), so they are never renamed - only added.
   * ------------------------------------------------------------------ */
  const DISPLAY_MODES = {
    /* THE 3D TRACKS - geometry on the stage. */
    model: {
      modes: [
        { id: 'stage3d', label: 'STAGE 3D', where: ['stage', 'window'],
          default: true, blurb: 'the rig on the stage - the full asset, transport and all' },
        { id: 'silhouette', label: 'SILHOUETTE', where: ['window'],
          blurb: 'flat projection - the read test the compile already draws' },
        { id: 'skeleton', label: 'SKELETON', where: ['stage', 'window'],
          blurb: 'bones and pivots only - the rig without its mass' },
      ],
    },
    prop: {
      modes: [
        { id: 'stage3d', label: 'STAGE 3D', where: ['stage', 'window'], default: true,
          blurb: 'the solid on the stage' },
        { id: 'wireframe', label: 'WIREFRAME', where: ['window'],
          blurb: 'the triangles - the CAD read' },
      ],
    },
    texture: {
      modes: [
        { id: 'flat', label: 'FLAT TILE', where: ['card', 'window'], default: true,
          blurb: 'the atlas tile itself' },
        { id: 'shape', label: 'ON A SHAPE', where: ['card', 'window'],
          blurb: '65-texture-shapes.js - the tile on a mug, a crate, a wall' },
      ],
    },
    structure: {
      modes: [
        { id: 'stage3d', label: 'STAGE 3D', where: ['stage', 'window'], default: true,
          blurb: 'the built volume' },
        { id: 'sheet', label: 'CONTACT SHEET', where: ['window'],
          blurb: 'the compile already draws it - every form at once' },
        { id: 'blueprint', label: 'BLUEPRINT', where: ['window'],
          blurb: 'plan view - the architect read' },
      ],
    },
    flora: {
      modes: [
        { id: 'stage3d', label: 'STAGE 3D', where: ['stage', 'window'], default: true,
          blurb: 'the plant' },
        { id: 'sheet', label: 'SILHOUETTE SET', where: ['window'],
          blurb: 'the compile draws front/side/top - the species read' },
      ],
    },
    /* THE BANKS - no geometry on purpose. */
    sfx: {
      modes: [
        { id: 'totem', label: 'WAVEFORM TOTEM', where: ['stage'], default: true,
          blurb: 'the stand-in sculpture - bars that jump when a cue plays' },
        { id: 'onhost', label: 'ON THE HOST', where: ['stage'],
          blurb: 'showcase <model>: the host rig on the stage, the bank playing at it' },
        { id: 'transport', label: 'CARD TRANSPORT', where: ['card'], default: true,
          blurb: 'the bank card - every cue, its level, one click each' },
        { id: 'filmstrip', label: 'ENVELOPE STRIP', where: ['window'],
          blurb: 'the compile report already draws it - the cue as a shape' },
      ],
    },
    vfx: {
      modes: [
        { id: 'emitter', label: 'EMITTER RING', where: ['stage'], default: true,
          blurb: 'the stand-in sculpture - spins, flares when an effect fires' },
        { id: 'onhost', label: 'ON THE HOST', where: ['stage'],
          blurb: 'showcase <model> anim=<clip>: the host rig firing the bank' },
        { id: 'transport', label: 'CARD TRANSPORT', where: ['card'], default: true,
          blurb: 'the bank card - every effect live on a mini stage' },
        { id: 'filmstrip', label: 'FILMSTRIP', where: ['window'],
          blurb: 'the v2 compile draws one per effect - 5 frames, reach, luma' },
      ],
    },
  };

  /* ------------------------------------------------------------------
   * THE API the doors call. All questions answered by the table, never
   * by a door's private opinion.
   * ------------------------------------------------------------------ */
  window.displayModesFor = function (track) {
    const t = DISPLAY_MODES[String(track || '').toLowerCase()];
    return t ? t.modes.map(m => ({ ...m })) : [];
  };

  window.displayDefaultMode = function (track, surface) {
    const modes = window.displayModesFor(track);
    if (!modes.length) return '';
    const surf = String(surface || 'stage').toLowerCase();
    const inSurf = modes.filter(m => (m.where || []).includes(surf));
    const pool = inSurf.length ? inSurf : modes;
    return (pool.find(m => m.default) || pool[0] || {}).id || '';
  };

  window.displayModeLegal = function (track, modeId, surface) {
    const modes = window.displayModesFor(track);
    const m = modes.find(x => x.id === String(modeId || ''));
    if (!m) return false;
    if (!surface) return true;
    return (m.where || []).includes(String(surface || '').toLowerCase());
  };

  window.displayModeLabel = function (track, modeId) {
    const m = window.displayModesFor(track).find(x => x.id === String(modeId || ''));
    return m ? m.label : String(modeId || '');
  };

  /* ------------------------------------------------------------------
   * PER-ASSET MODE STATE. Remembered per (asset, surface) in the window
   * system's own store, so a reload puts every component back where the
   * operator left it. modeOf/cycleMode are what the surfaces call.
   * ------------------------------------------------------------------ */
  const MODE_STORE = 'designbridge.displaymode.';

  window.displayModeOf = function (assetId, track, surface) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(MODE_STORE + assetId) || 'null'); }
    catch { saved = null; }
    if (saved && saved[surface] && window.displayModeLegal(track, saved[surface], surface)) {
      return saved[surface];
    }
    return window.displayDefaultMode(track, surface);
  };

  window.setDisplayModeOf = function (assetId, track, surface, modeId) {
    if (!window.displayModeLegal(track, modeId, surface)) return false;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(MODE_STORE + assetId) || '{}') || {}; }
    catch { saved = {}; }
    saved[surface] = modeId;
    try { localStorage.setItem(MODE_STORE + assetId, JSON.stringify(saved)); } catch {}
    // (2026.12.23-6) THE SCALE REFERENCE SURVIVES MODE SWITCHES. The
    // stage-side mode doors rebuild scene content on their own paths;
    // if the 2.1 m reference is on, it is re-asserted here so a switch
    // can never leave it wiped or half-built. buildScaleRef() (05) is
    // idempotent (remove + rebuild), so the assert is a cheap no-op
    // when the group is intact.
    if (window.__scaleRefAssert) { try { window.__scaleRefAssert(); } catch {} }
    return true;
  };

  window.cycleDisplayMode = function (assetId, track, surface) {
    const modes = window.displayModesFor(track)
      .filter(m => (m.where || []).includes(String(surface || '').toLowerCase()));
    if (modes.length < 2) return window.displayModeOf(assetId, track, surface);
    const cur = window.displayModeOf(assetId, track, surface);
    const idx = Math.max(0, modes.findIndex(m => m.id === cur));
    const next = modes[(idx + 1) % modes.length];
    window.setDisplayModeOf(assetId, track, surface, next.id);
    return next.id;
  };

  /* ------------------------------------------------------------------
   * THE WINDOW SIDE. A component window's header gains a MODE pill that
   * cycles the legal modes for that track IN A WINDOW, and the window
   * manager (73) gets one registry-driven rule instead of per-window
   * special cases. The pill is mounted lazily: windows are created by
   * many doors, so the pill hooks any header that carries
   * data-db-component="<assetId>" data-db-track="<track>".
   * ------------------------------------------------------------------ */
  function mountModePill(host) {
    const assetId = host.getAttribute('data-db-component');
    const track = host.getAttribute('data-db-track');
    if (!assetId || !track) return;
    if (host.querySelector('.db-mode-pill')) return;
    const bar = host.querySelector('.db-win-header, .win-header, header') || host;
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'db-mode-pill font-mono text-[9px] px-2 py-0.5 rounded-full '
      + 'bg-sky-400/10 border border-sky-400/30 text-sky-200 hover:bg-sky-400/20 '
      + 'shrink-0 tactile-btn';
    const repaint = () => {
      const cur = window.displayModeOf(assetId, track, 'window');
      pill.textContent = 'MODE ' + window.displayModeLabel(track, cur);
      pill.title = 'Cycle how this component is displayed in this window.\n'
        + window.displayModesFor(track)
          .filter(m => (m.where || []).includes('window'))
          .map(m => `  ${m.id === cur ? '>' : ' '} ${m.label} - ${m.blurb || ''}`)
          .join('\n');
    };
    pill.addEventListener('click', () => {
      window.cycleDisplayMode(assetId, track, 'window');
      repaint();
      host.dispatchEvent(new CustomEvent('db-display-mode', {
        bubbles: true,
        detail: { assetId, track, surface: 'window',
                  mode: window.displayModeOf(assetId, track, 'window') },
      }));
    });
    bar.appendChild(pill);
    repaint();
  }

  // Windows come and go; the pill mounts on the observer so every door's
  // window gets it without each door knowing about it.
  const MODE_OBS = new MutationObserver(() => {
    document.querySelectorAll('[data-db-component]').forEach(mountModePill);
  });
  MODE_OBS.observe(document.body, { childList: true, subtree: true });
  document.querySelectorAll('[data-db-component]').forEach(mountModePill);

  /* The registry itself is dev-visible (the console can print it), and
   * the FEATURE MATRIX row comes from the table - not a private list. */
  window.DISPLAY_MODE_REGISTRY = DISPLAY_MODES;
