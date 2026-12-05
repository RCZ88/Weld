/* =====================================================================
 * DesignBridge Studio - 59-style-locks-page.js
 * THE LOCKS PAGE BECAME THE SETTINGS PAGE (2026.12.4-10).
 *
 * This page used to be the only place that gathered the style lock, the
 * animation lock and the scoped defaults per scope - reached from the
 * SETUP card, the ANIMATE modal and a folder right-click, while the
 * SETTINGS button opened a small relay dialog. Two half-settings pages
 * and a hidden button: nobody could find the settings, and the ones
 * they found were not all of them.
 *
 * All of it now lives in THE SETTINGS PAGE (79-settings-page.js), one
 * room with the scope rail, the palette, the animation defaults, the
 * scoped defaults, the export format mapping and the engine & relay.
 * This file keeps the name openLocksPage alive as a redirect - the
 * SETUP and ANIMATE door buttons, old minimized tabs and the command
 * palette still say it - and it still plants those two door buttons.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* The redirect: every old "LOCKS page" door opens the settings page
   * now, with the scope it was going to pick still picked. */
  function openLocksPage(pickScope) {
    if (typeof openSettingsPage === 'function') {
      openSettingsPage(pickScope || undefined);
    }
  }

  /* ------------------------------------------------------------------ *
   * Entry points: a button in the SETUP style-lock card and one in the
   * ANIMATE modal's lock card - the same doors this page used to own,
   * now opening the settings page.
   * ------------------------------------------------------------------ */
  (function wireLocksPageEntries() {
    const mk = (id, where) => {
      const host = document.getElementById(where);
      if (!host || document.getElementById(id)) return;
      const b = document.createElement('button');
      b.id = id;
      b.className = 'px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn shrink-0';
      b.title = 'The settings page: every lock, scoped default and export mapping, per scope';
      b.innerHTML = '<span class="material-symbols-outlined text-[11px] align-middle">tune</span> ALL SETTINGS';
      b.addEventListener('click', () => openSettingsPage());
      host.appendChild(b);
    };
    // Inside the SETUP style-lock card header row (static HTML).
    mk('locks-page-entry-setup', 'lock-card');
    // The ANIMATE modal is built lazily; watch for its lock card and put
    // the same door there the moment it exists.
    const obs = new MutationObserver(() => mk('locks-page-entry-anim', 'an-lock-card'));
    obs.observe(document.body, { childList: true, subtree: true });
  })();
