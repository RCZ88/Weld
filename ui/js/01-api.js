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

  async function apiCall(path, options = {}, force = false) {
    if (!API.LIVE && !force) return null;
    const res = await fetch(API.BASE + path, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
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
    const pill = document.getElementById('engine-status-pill');
    const lbl = document.getElementById('settings-engine-label');
    const dbEl = document.getElementById('settings-db-path');
    const wsEl = document.getElementById('settings-workspace-dir');
    // The pill carries the header's width-tier classes (hidden below
    // 1600px). Rebuilding className wholesale used to strip them, so the
    // pill popped back onto a cramped top bar and pushed NEW_ASSET off
    // screen on narrow windows. They travel with every repaint instead.
    const TIER = 'hidden min-[1600px]:inline';
    if (API.LIVE) {
      const core = API.engine === 'DESIGNBRIDGE_CORE';
      pill.textContent = core ? 'CORE · LIVE' : 'SQLITE · LIVE';
      pill.className = `${TIER} font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-950/70 text-emerald-300 border border-emerald-500/35 cursor-pointer hover:text-white transition-colors`;
      if (lbl) {
        lbl.textContent = core ? 'DESIGNBRIDGE CORE (CONNECTED)' : 'SQLITE ONLY — designbridge.py not found';
        lbl.className = core ? 'font-bold text-emerald-300' : 'font-bold text-amber-300';
      }
    } else {
      pill.textContent = 'NO SERVER';
      pill.className = `${TIER} font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-950/60 text-red-300 border border-red-500/35 cursor-pointer hover:text-white transition-colors`;
      if (lbl) { lbl.textContent = 'NOT CONNECTED — start studio_server.py'; lbl.className = 'font-bold text-red-300'; }
    }
    if (dbEl) dbEl.textContent = API.dbPath || '—';
    if (wsEl) wsEl.textContent = API.workspaceDir || '—';
  }

