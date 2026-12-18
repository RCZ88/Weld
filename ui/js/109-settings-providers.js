/* =====================================================================
 * DesignBridge Studio - 109-settings-providers.js
 * THE AI PROVIDERS & MCP PANEL.                  (2026.12.17-2)
 *
 * "MCP and like local AI provider stuff should have like a proper
 *  settings configuration page for these technical things... external
 *  provider API key support... opencode and ollama are the main ones...
 *  you can insert the API key, save it, and it should be stored
 *  securely with proper encryption."
 *
 * The room the technical half never had:
 *   - PROVIDER CARDS - opencode, Ollama, and a custom OpenAI-compatible
 *     slot. Endpoint, model, enabled, and the API key. THE KEY IS
 *     WRITE-ONLY: typing it and saving puts it in the encrypted vault
 *     (studio/vault.py - PBKDF2 + HMAC keystream + encrypt-then-MAC,
 *     0600 file), and every read after that shows only the mask
 *     ("s...EF56"). The key is never in the database, never in
 *     settings.json, never in an export, never in this page's markup
 *     after the save.
 *   - THE ACTIVE PROVIDER - which card the studio's own relay
 *     (ENGINE & RELAY's direct LLM round) actually dials. Switching it
 *     re-syncs the legacy relay keys, so the two panels share one truth.
 *   - TEST - actually talks to the provider (Ollama's own /api/tags
 *     health door with the model list; a one-token chat ping for the
 *     OpenAI-compatible ones) and reports the latency.
 *   - THE MCP SECTION - the server card (command, transport, tool
 *     count), the full tool list, and the exact client config snippets
 *     (Claude Desktop, Claude Code, Cursor) with one-click copies.
 *
 * The panel is a rail entry on the SETTINGS page (79 paints the rail;
 * this file owns everything inside #settings-providers-panel).
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const PROVP = { view: null, mcp: null, busy: {}, showAllTools: false };

  /* ------------------------------------------------------------------
   * THE FETCH - both halves of the page in one paint.
   * ------------------------------------------------------------------ */
  async function provLoad() {
    if (!requireServer()) return;
    try {
      const v = await apiCall('/api/settings/providers', {
        method: 'POST', body: JSON.stringify({}) });
      PROVP.view = v;
    } catch (err) {
      toast('PROVIDERS UNAVAILABLE', err.message, 'err');
      return;
    }
    try {
      PROVP.mcp = await apiCall('/api/mcp/info', { method: 'POST', body: JSON.stringify({}) });
    } catch { PROVP.mcp = null; }
  }

  /* ------------------------------------------------------------------
   * THE PAINT.
   * ------------------------------------------------------------------ */
  async function paintProvidersPanel() {
    const host = document.getElementById('settings-providers-panel');
    if (!host) return;
    if (!PROVP.view) { host.innerHTML = provLoadingHtml(); await provLoad(); }
    if (!PROVP.view) return;
    const v = PROVP.view;
    const order = v.order || [];
    const active = v.active;

    host.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[16px] text-violet-300">key</span>
        <div class="font-mono text-[12px] font-bold text-white uppercase">AI PROVIDERS &amp; MCP</div>
        <span class="font-mono text-[9px] text-zinc-600">the technical room — endpoints, encrypted keys, the agent door</span>
      </div>

      ${provVaultCard(v)}

      <div class="flex items-center gap-2 pt-1">
        <div class="font-mono text-[10px] font-semibold text-zinc-300 uppercase tracking-wide">WHO THE RELAY DIALS</div>
        <div class="flex-1"></div>
        <span class="font-mono text-[8.5px] text-zinc-600">the ACTIVE card feeds ENGINE &amp; LLM RELAY's direct round</span>
      </div>
      <div class="grid grid-cols-3 gap-2">
        ${order.map(pid => {
          const p = v.providers[pid];
          const on = pid === active;
          return `
          <button type="button" class="prov-active-card ${on ? 'prov-active-on' : ''}" data-prov-active="${escapeHtml(pid)}">
            <span class="material-symbols-outlined text-[16px] ${on ? 'text-violet-200' : 'text-zinc-500'}">${on ? 'radio_button_checked' : 'radio_button_unchecked'}</span>
            <span class="flex flex-col gap-0.5 min-w-0 flex-1 text-left">
              <span class="font-mono text-[10.5px] font-bold ${on ? 'text-white' : 'text-zinc-300'} truncate">${escapeHtml(p.label)}</span>
              <span class="font-mono text-[8.5px] ${p.enabled ? 'text-emerald-300/90' : 'text-zinc-500'} truncate">${p.enabled ? 'enabled' : 'off'}${p.hasKey ? ' · key in vault' : ''}</span>
            </span>
            ${on ? '<span class="font-mono text-[8px] font-bold px-1.5 py-0.5 rounded-full bg-violet-400/90 text-black shrink-0">ACTIVE</span>' : ''}
          </button>`;
        }).join('')}
      </div>

      ${order.map(pid => provProviderCard(pid, v.providers[pid], pid === active)).join('')}

      ${provMcpSection()}
    `;

    provWire(host);
  }

  function provLoadingHtml() {
    return `<div class="flex items-center gap-2 p-6 justify-center">
      <span class="material-symbols-outlined animate-spin text-[16px] text-violet-300">progress_activity</span>
      <span class="font-mono text-[10px] text-zinc-400">reading the provider profiles and the vault…</span>
    </div>`;
  }

  function provVaultCard(v) {
    const vault = v.vault || {};
    const entries = vault.entries || [];
    return `
      <div class="p-3 rounded-2xl border ${vault.ok ? 'border-emerald-400/25 bg-emerald-400/[0.04]' : 'border-red-400/40 bg-red-500/[0.07]'} flex flex-col gap-1.5">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[15px] ${vault.ok ? 'text-emerald-300' : 'text-red-300'}">${vault.ok ? 'lock' : 'lock_open'}</span>
          <div class="font-mono text-[11px] font-bold text-white uppercase tracking-wide">The key vault</div>
          <span class="font-mono text-[8.5px] px-1.5 py-0.5 rounded-full ${vault.ok ? 'bg-emerald-400/15 text-emerald-200 border border-emerald-400/30' : 'bg-red-500/15 text-red-200 border border-red-400/40'}">${vault.ok ? 'ENCRYPTED · SEALED' : 'PROBLEM'}</span>
          <div class="flex-1"></div>
          <span class="font-mono text-[8.5px] text-zinc-500 truncate max-w-[45%]" title="${escapeHtml(vault.path || '')}">${escapeHtml((vault.path || '').split('/').pop() || '')}</span>
        </div>
        <div class="font-mono text-[9px] text-zinc-400 leading-snug">${escapeHtml(vault.how || '')}</div>
        ${entries.length ? `
          <div class="flex items-center gap-1.5 flex-wrap pt-0.5">
            ${entries.map(e => `<span class="font-mono text-[8.5px] px-1.5 py-0.5 rounded-full bg-black/40 border border-white/[0.1] text-zinc-300">${escapeHtml(e.id)} <span class="text-zinc-500">${escapeHtml(e.hint || '')}</span></span>`).join('')}
          </div>` : ''}
        ${!vault.ok ? `<div class="font-mono text-[9px] text-red-200">${escapeHtml(vault.error || 'the vault could not be opened')}</div>` : ''}
      </div>`;
  }

  function provProviderCard(pid, p, isActive) {
    const accent = pid === 'opencode' ? 'violet' : pid === 'ollama' ? 'emerald' : 'sky';
    return `
      <div class="p-3.5 rounded-2xl border ${isActive ? 'border-violet-300/60 bg-violet-400/[0.08]' : 'border-white/[0.1] bg-white/[0.02]'} flex flex-col gap-2.5" data-prov-card="${pid}">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[16px] text-${accent}-300">${pid === 'opencode' ? 'terminal' : pid === 'ollama' ? 'smart_toy' : 'extension'}</span>
          <div class="font-mono text-[11px] font-bold text-white uppercase">${escapeHtml(p.label)}</div>
          ${isActive ? '<span class="font-mono text-[8px] font-bold px-1.5 py-0.5 rounded-full bg-violet-400/90 text-black">THE RELAY DIALS THIS ONE</span>' : ''}
          <div class="flex-1"></div>
          <label class="flex items-center gap-1.5 cursor-pointer font-mono text-[9.5px] text-zinc-300" title="A disabled card is ignored by the active switch">
            <input type="checkbox" class="rounded bg-black/60 border-white/20 focus:ring-0 w-3.5 h-3.5" data-prov-enabled="${pid}" ${p.enabled ? 'checked' : ''}/><span>ENABLED</span>
          </label>
        </div>
        <div class="font-mono text-[9px] text-zinc-500 leading-snug">${escapeHtml(p.about || '')}</div>
        <div class="grid grid-cols-2 gap-2.5">
          <div>
            <label class="font-mono text-[10px] text-zinc-400 uppercase block mb-1">Endpoint URL</label>
            <input class="w-full px-3 py-2 rounded-xl recessed-well font-mono text-[11px] text-white placeholder-zinc-500 border border-white/10 focus:outline-none focus:border-white/30" data-prov-endpoint="${pid}" value="${escapeHtml(p.endpoint || '')}" spellcheck="false"/>
          </div>
          <div>
            <label class="font-mono text-[10px] text-zinc-400 uppercase block mb-1">Model</label>
            <input class="w-full px-3 py-2 rounded-xl recessed-well font-mono text-[11px] text-white placeholder-zinc-500 border border-white/10 focus:outline-none focus:border-white/30" data-prov-model="${pid}" value="${escapeHtml(p.model || '')}" spellcheck="false"/>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <div class="flex-1 relative">
            <input class="w-full px-3 py-2 pr-16 rounded-xl recessed-well font-mono text-[11px] text-white placeholder-zinc-500 border border-white/10 focus:outline-none focus:border-white/30" type="password"
              data-prov-key="${pid}" placeholder="${p.hasKey ? 'saved in the vault — ' + escapeHtml(p.keyHint || '') + ' (type to replace)' : 'no key needed for local runs — paste one if yours wants it'}" spellcheck="false" autocomplete="off"/>
            <button type="button" class="absolute right-1.5 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.1] font-mono text-[8.5px] font-semibold text-zinc-300 tactile-btn" data-prov-peek="${pid}" title="Show what you just typed (it is still only in this box)">SHOW</button>
          </div>
          ${p.hasKey ? `<button type="button" class="px-2.5 py-2 rounded-xl bg-red-500/[0.12] hover:bg-red-500/[0.24] border border-red-400/30 font-mono text-[9px] font-semibold text-red-200 tactile-btn shrink-0" data-prov-clearkey="${pid}" title="Delete this provider's key from the vault">CLEAR KEY</button>` : ''}
        </div>
        <div class="flex items-center gap-2">
          <button type="button" class="px-3.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-200 tactile-btn" data-prov-save="${pid}">SAVE CARD</button>
          <button type="button" class="px-3.5 py-1.5 rounded-full bg-${accent}-400/[0.12] hover:bg-${accent}-400/25 border border-${accent}-400/30 font-mono text-[10px] font-semibold text-${accent}-200 tactile-btn" data-prov-test="${pid}">TEST CONNECTION</button>
          <div class="flex-1"></div>
          <span class="font-mono text-[9px] text-zinc-500" data-prov-note="${pid}">${p.hasKey ? 'key: ' + escapeHtml(p.keyHint || '') + ' in the vault' : 'no key stored'}</span>
        </div>
      </div>`;
  }

  function provMcpSection() {
    const m = PROVP.mcp;
    if (!m || !m.ok) return `
      <div class="p-3 rounded-2xl border border-white/[0.1] bg-white/[0.02] font-mono text-[10px] text-zinc-400">
        MCP info unavailable — the studio server answered, but the MCP section could not be read. Restart and retry.
      </div>`;
    const server = m.server || {};
    const tools = m.tools || [];
    const shown = PROVP.showAllTools ? tools : tools.slice(0, 8);
    const snippets = m.snippets || {};
    return `
      <div class="flex items-center gap-2 pt-1">
        <span class="material-symbols-outlined text-[16px] text-sky-300">hub</span>
        <div class="font-mono text-[12px] font-bold text-white uppercase">The MCP server</div>
        <span class="font-mono text-[9px] text-zinc-600">let an AI agent operate the studio as tools — no copy-paste</span>
      </div>
      <div class="p-3.5 rounded-2xl border border-sky-400/20 bg-sky-400/[0.03] flex flex-col gap-2.5">
        <div class="grid grid-cols-2 gap-2.5">
          <div class="flex flex-col gap-1">
            <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Server</span>
            <span class="font-mono text-[10px] text-zinc-200">${escapeHtml(server.name || '')} v${escapeHtml(server.version || '?')} · <span class="text-emerald-300 font-bold">${tools.length} tools</span></span>
            <span class="font-mono text-[9px] text-zinc-400 leading-snug">${escapeHtml(server.transport || '')}</span>
          </div>
          <div class="flex flex-col gap-1">
            <span class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">Run it</span>
            <code class="font-mono text-[9.5px] text-sky-200 bg-black/40 border border-white/[0.08] rounded-lg px-2 py-1.5">${escapeHtml(server.command || '')}</code>
            <span class="font-mono text-[8.5px] text-zinc-500">studio_server.py must be running first — the adapter forwards every tool call to it</span>
          </div>
        </div>
        <div class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider pt-0.5">The tools an agent gets</div>
        <div class="flex flex-col gap-1 max-h-44 overflow-y-auto db-scroll pr-1">
          ${shown.map(t => `
            <div class="flex items-start gap-2 px-2 py-1.5 rounded-lg bg-black/30 border border-white/[0.06]">
              <span class="material-symbols-outlined text-[12px] text-sky-300/80 shrink-0 mt-0.5">handyman</span>
              <span class="font-mono text-[9.5px] font-bold text-zinc-200 shrink-0">${escapeHtml(t.name)}</span>
              <span class="font-mono text-[8.5px] text-zinc-500 leading-snug">${escapeHtml((t.description || '').split('. ')[0])}</span>
            </div>`).join('')}
          ${tools.length > 8 ? `
            <button type="button" class="self-start px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] font-mono text-[9px] font-semibold text-zinc-300 tactile-btn" data-prov-tools-toggle>
              ${PROVP.showAllTools ? 'SHOW FEWER' : 'SHOW ALL ' + tools.length + ' TOOLS'}
            </button>` : ''}
        </div>
        <div class="font-mono text-[9px] text-zinc-500 uppercase tracking-wider pt-0.5">Register it with your client</div>
        <div class="grid grid-cols-3 gap-2">
          ${Object.entries(snippetsSafe(snippets)).map(([k, s]) => `
            <div class="flex flex-col gap-1 min-w-0">
              <div class="flex items-center gap-1">
                <span class="font-mono text-[8.5px] font-bold text-zinc-300 truncate">${escapeHtml(s.label || k)}</span>
                <div class="flex-1"></div>
                <button type="button" class="px-1.5 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.1] font-mono text-[8px] font-semibold text-zinc-300 tactile-btn shrink-0" data-prov-copy-snippet="${k}" title="Copy this config">COPY</button>
              </div>
              <pre class="font-mono text-[8px] text-zinc-400 bg-black/40 border border-white/[0.08] rounded-lg p-2 overflow-x-auto whitespace-pre leading-snug">${escapeHtml(s.code || '')}</pre>
            </div>`).join('')}
        </div>
      </div>`;
  }

  function snippetsSafe(s) { return s && typeof s === 'object' ? s : {}; }

  /* ------------------------------------------------------------------
   * THE WIRE - every door in the cards above.
   * ------------------------------------------------------------------ */
  function provWire(host) {
    host.querySelectorAll('[data-prov-active]').forEach(btn =>
      btn.addEventListener('click', async () => {
        await provPost('/api/settings/providers/save', { active: btn.dataset.provActive },
          'THE RELAY NOW DIALS ' + btn.dataset.provActive.toUpperCase(),
          'Endpoint and model synced to ENGINE & LLM RELAY.');
      }));

    host.querySelectorAll('[data-prov-save]').forEach(btn =>
      btn.addEventListener('click', async () => {
        const pid = btn.dataset.provSave;
        const card = host.querySelector(`[data-prov-card="${pid}"]`);
        const key = (card.querySelector(`[data-prov-key="${pid}"]`) || {}).value || '';
        await provPost('/api/settings/providers/save', {
          provider: pid,
          endpoint: (card.querySelector(`[data-prov-endpoint="${pid}"]`) || {}).value || '',
          model: (card.querySelector(`[data-prov-model="${pid}"]`) || {}).value || '',
          enabled: !!(card.querySelector(`[data-prov-enabled="${pid}"]`) || {}).checked,
          apiKey: key,          // empty string = leave the vault alone
        }, 'CARD SAVED', key.trim()
          ? 'The key went into the encrypted vault - it is not in this box, the database, or any export anymore.'
          : 'Endpoint, model and enabled state saved.');
      }));

    host.querySelectorAll('[data-prov-clearkey]').forEach(btn =>
      btn.addEventListener('click', async () => {
        const pid = btn.dataset.provClearkey;
        await provPost('/api/settings/providers/save', { provider: pid, clearKey: true },
          'KEY DELETED', pid.toUpperCase() + "'s key left the vault.");
      }));

    host.querySelectorAll('[data-prov-peek]').forEach(btn =>
      btn.addEventListener('click', () => {
        const pid = btn.dataset.provPeek;
        const input = host.querySelector(`[data-prov-key="${pid}"]`);
        if (!input) return;
        input.type = input.type === 'password' ? 'text' : 'password';
        btn.textContent = input.type === 'password' ? 'SHOW' : 'HIDE';
      }));

    host.querySelectorAll('[data-prov-test]').forEach(btn =>
      btn.addEventListener('click', async () => {
        const pid = btn.dataset.provTest;
        const card = host.querySelector(`[data-prov-card="${pid}"]`);
        const note = host.querySelector(`[data-prov-note="${pid}"]`);
        if (note) note.textContent = 'testing…';
        btn.disabled = true;
        try {
          const r = await apiCall('/api/settings/providers/test', {
            method: 'POST', body: JSON.stringify({
              provider: pid,
              endpoint: (card.querySelector(`[data-prov-endpoint="${pid}"]`) || {}).value || '',
              model: (card.querySelector(`[data-prov-model="${pid}"]`) || {}).value || '',
            })});
          const txt = r.ok
            ? (r.note || `up in ${r.ms} ms`) + (r.warning ? '  ⚠ ' + r.warning : '')
            : (r.error || 'failed');
          if (note) {
            note.textContent = txt;
            note.className = 'font-mono text-[9px] ' + (r.ok ? 'text-emerald-300' : 'text-red-300');
          }
          toast(r.ok ? 'PROVIDER ANSWERED' : 'PROVIDER TEST FAILED', txt, r.ok ? 'ok' : 'err');
        } catch (err) {
          if (note) { note.textContent = err.message; note.className = 'font-mono text-[9px] text-red-300'; }
          toast('TEST FAILED', err.message, 'err');
        } finally { btn.disabled = false; }
      }));

    const toolsToggle = host.querySelector('[data-prov-tools-toggle]');
    if (toolsToggle) toolsToggle.addEventListener('click', () => {
      PROVP.showAllTools = !PROVP.showAllTools;
      paintProvidersPanel();
    });

    host.querySelectorAll('[data-prov-copy-snippet]').forEach(btn =>
      btn.addEventListener('click', async () => {
        const key = btn.dataset.provCopySnippet;
        const s = ((PROVP.mcp || {}).snippets || {})[key];
        if (!s) return;
        try {
          await copyTextRobust(s.code || '');
          copyResultToast('clipboard', 'CONFIG COPIED', s.label + ' - paste it into your client and restart it.');
        } catch (err) { toast('COPY FAILED', err.message, 'err'); }
      }));
  }

  async function provPost(url, body, okTitle, okDetail) {
    if (!requireServer()) return;
    try {
      const r = await withBusy('SAVING…', () =>
        apiCall(url, { method: 'POST', body: JSON.stringify(body) }));
      if (!r.ok) { toast('SAVE REFUSED', r.error || 'unknown error', 'err'); return; }
      await provLoad();          // repaint from the server's fresh view
      toast(okTitle, okDetail, 'ok');
      await paintProvidersPanel();
    } catch (err) {
      toast('SAVE FAILED', err.message, 'err');
    }
  }

  /* The engine panel's old API-key field now points here: the key's one
   * true home is the vault this page manages. */
  window.openProvidersPanel = function openProvidersPanel() {
    if (typeof openSettingsPage === 'function') {
      try { openSettingsPage('__providers__'); return; } catch {}
    }
    if (typeof openSettings === 'function') openSettings();
    const pr = document.getElementById('settings-providers-panel');
    if (pr) {
      const eng = document.getElementById('settings-engine-panel');
      const sc = document.getElementById('settings-scope-panel');
      [eng, sc].forEach(el => { if (el) { el.classList.add('hidden'); el.classList.remove('flex'); } });
      pr.classList.remove('hidden'); pr.classList.add('flex');
      paintProvidersPanel();
    }
  };
