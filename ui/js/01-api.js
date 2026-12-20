/* =====================================================================
 * DesignBridge Studio - 01-api.js
 * A. Live backend adapter - API state, apiCall, settings sync.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';


  /* =====================================================================
   * A. LIVE BACKEND ADAPTER
   * studio_server.py owns the truth: it runs the real designbridge
   * compiler, stores revisions in SQLite and writes real exports. The UI
   * holds no geometry of its own.
   * ===================================================================== */
  const API = {
    LIVE: false,
    BASE: window.location.protocol.startsWith('http') ? '' : 'http://127.0.0.1:8765',
    engine: 'OFFLINE',
    dbPath: '',
    workspaceDir: '',
  };

  /* (2026.12.20-8) NETWORK-LEVEL RETRY, BOUNDED. The operator's log
   * carried "COMPILE ERROR / CHECKOUT FAILED - NetworkError when
   * attempting to fetch resource" on an ordinary round: the studio
   * server was busy compiling a large batch for a moment and ONE failed
   * fetch surfaced as a scary error, when a single quiet retry would
   * have landed. A fetch that THREW never reached the handler (the
   * connection was refused, reset, or dropped before the answer), so a
   * bounded retry is safe; a request the server ANSWERED (a 400, a 500)
   * is a real answer and never retries. */
  const API_RETRY_DELAYS_MS = [220, 650];

  async function apiCall(path, options = {}, force = false) {
    if (!API.LIVE && !force) return null;
    const init = { headers: { 'Content-Type': 'application/json' }, ...options };
    let res = null;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(API.BASE + path, init);
        break;                       // the server answered
      } catch (err) {
        if (attempt >= API_RETRY_DELAYS_MS.length) {
          throw new Error(
            'the studio did not answer after ' + (API_RETRY_DELAYS_MS.length + 1)
            + ' tries (' + ((err && err.message) || 'network')
            + ') - it may be busy compiling a large batch; give it a moment and try again');
        }
        await new Promise(r => setTimeout(r, API_RETRY_DELAYS_MS[attempt]));
      }
    }
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
    if (!res.ok || data.ok === false) throw new Error(data.error || `API ${res.status}`);
    return data;
  }

  let settingsTimer = null;
  let pendingPatch = {};
  function syncSettings(patch, immediate = false) {
    Object.assign(state.settings, patch);
    if (!API.LIVE) return;
    Object.assign(pendingPatch, patch);
    if (settingsTimer) clearTimeout(settingsTimer);
    const flush = async () => {
      const payload = { ...pendingPatch };
      pendingPatch = {};
      if (!Object.keys(payload).length) return;
      try {
        const r = await apiCall('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
        if (r && r.settings) Object.assign(state.settings, r.settings);
      } catch (err) { console.warn('settings sync failed:', err.message); }
    };
    if (immediate) flush(); else settingsTimer = setTimeout(flush, 260);
  }

  function updateEngineBadge() {
    // (2026.12.17-4) THE ENGINE PILL LEFT THE HEADER (it was one of the
    // five chips crowding the search). Its truth now lives where it is
    // asked: the SETTINGS page's engine card (lbl/dbEl/wsEl below) and
    // the build stamp's TITLE, which carries the live state so the
    // stamp is not just a version but a health readout.
    const stamp = document.getElementById('build-stamp');
    const lbl = document.getElementById('settings-engine-label');
    const dbEl = document.getElementById('settings-db-path');
    const wsEl = document.getElementById('settings-workspace-dir');
    const buildShort = (window.DB_BUILD || '').split('.').slice(1).join('.');
    if (API.LIVE) {
      const core = API.engine === 'DESIGNBRIDGE_CORE';
      if (stamp) {
        stamp.textContent = buildShort ? `BUILD ${buildShort}` : 'BUILD —';
        stamp.title = `UI build ${window.DB_BUILD || '?'} · engine ${core ? 'DESIGNBRIDGE CORE · LIVE' : 'SQLITE · LIVE'}. Click for the changelog.`;
        stamp.classList.toggle('text-emerald-300', true);
        stamp.classList.toggle('text-red-300', false);
      }
      if (lbl) {
        lbl.textContent = core ? 'DESIGNBRIDGE CORE (CONNECTED)' : 'SQLITE ONLY — designbridge.py not found';
        lbl.className = core ? 'font-bold text-emerald-300' : 'font-bold text-amber-300';
      }
    } else {
      if (stamp) {
        stamp.textContent = buildShort ? `BUILD ${buildShort}` : 'BUILD —';
        stamp.title = `UI build ${window.DB_BUILD || '?'} · NO SERVER — start studio_server.py. Click for the changelog.`;
        stamp.classList.toggle('text-emerald-300', false);
        stamp.classList.toggle('text-red-300', true);
      }
      if (lbl) { lbl.textContent = 'NOT CONNECTED — start studio_server.py'; lbl.className = 'font-bold text-red-300'; }
    }
    if (dbEl) dbEl.textContent = API.dbPath || '—';
    if (wsEl) wsEl.textContent = API.workspaceDir || '—';
  }

