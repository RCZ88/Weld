/* =====================================================================
 * DesignBridge Studio - 26-rename.js
 * BULK RENAME - inventory prompt + parsed preview + apply.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * BULK RENAME
   * Naming forty assets by hand is exactly the work a language model is good
   * at — but only if it is handed the real ids and an exact output shape, so
   * the feature is two halves: a prompt that carries the inventory and the
   * JSON contract, and a reader tolerant enough to take back whatever the
   * model actually sends.
   * ===================================================================== */
  const renameModal = document.getElementById('rename-modal');
  let renameScope = 'assets';
  let renamePromptText = '';

  function renameTargets() {
    if (renameScope === 'versions') {
      const p = getActiveProject();
      return p ? [p.id] : [];
    }
    // A selection if there is one, otherwise the whole workspace — renaming
    // everything at once is a legitimate thing to want on a fresh import.
    return state.selection.length ? state.selection.slice() : Object.keys(state.projects);
  }

  function renderRenameScope() {
    document.querySelectorAll('.rename-scope-btn').forEach(b => {
      const on = b.dataset.scope === renameScope;
      b.className = `rename-scope-btn py-1.5 rounded-xl font-mono text-[10.5px] font-semibold tactile-btn ${
        on ? 'bg-white text-zinc-950 shadow-glow-white' : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'}`;
    });
    const p = getActiveProject();
    const sub = document.getElementById('rename-sub');
    if (renameScope === 'versions') {
      const picked = (state.verSelection || []).length;
      const n = picked || (p ? commitCountOf(p) : 0);
      sub.textContent = p
        ? `${n} revision${n === 1 ? '' : 's'} of ${p.name}${picked ? ' — the selected ones' : ''}`
        : 'no asset open';
    } else {
      const n = renameTargets().length;
      sub.textContent = state.selection.length
        ? `${n} selected asset${n === 1 ? '' : 's'}`
        : `${n} asset${n === 1 ? '' : 's'} — the whole workspace, nothing selected`;
    }
    document.getElementById('rename-input').placeholder = renameScope === 'versions'
      ? '{"versions":[{"tag":"v3","note":"wider shoulders, gold visor"}]}'
      : '{"assets":[{"id":"untitled_model_9f2a","name":"slag_crane"}]}';
    renamePromptText = '';
    document.getElementById('rename-prompt-size').textContent = '—';
    document.getElementById('rename-prompt-well').classList.add('hidden');
    document.getElementById('rename-peek').textContent = 'SEE IT';
  }

  async function buildRenamePrompt() {
    if (renamePromptText) return renamePromptText;
    if (!requireServer()) return '';
    const p = getActiveProject();
    const r = await apiCall('/api/rename/prompt', {
      method: 'POST',
      body: JSON.stringify({
        scope: renameScope,
        ids: renameTargets(),
        projectId: p ? p.id : '',
        commitIds: renameScope === 'versions' ? (state.verSelection || []) : [],
        hint: document.getElementById('rename-hint').value.trim(),
      }),
    });
    renamePromptText = r.prompt || '';
    document.getElementById('rename-prompt-size').textContent =
      `~${Math.round(renamePromptText.length / 4)} tok`;
    document.getElementById('rename-prompt-well').textContent = renamePromptText;
    return renamePromptText;
  }

  /** A local count, so the paste is visibly understood before it is applied. */
  function renderRenameParsed() {
    const raw = document.getElementById('rename-input').value.trim();
    const el = document.getElementById('rename-parsed');
    if (!raw) {
      el.textContent = 'nothing parsed yet';
      el.className = 'font-mono text-[10.5px] text-zinc-500';
      return;
    }
    let text = raw;
    const fence = /```[a-zA-Z0-9_-]*\n([\s\S]*?)```/.exec(text);
    if (fence) text = fence[1].trim();
    const a = text.indexOf('{'), b = text.indexOf('[');
    const start = (a < 0) ? b : (b < 0 ? a : Math.min(a, b));
    const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
    let n = 0, bad = '';
    try {
      if (start < 0 || end < start) throw new Error('no JSON in that text');
      const data = JSON.parse(text.slice(start, end + 1));
      const list = Array.isArray(data) ? data
        : (data.assets || data.versions || data.renames || data.items || data.mapping || data.projects);
      n = Array.isArray(list) ? list.length
        : Object.values(data).filter(v => typeof v === 'string').length;
      if (!n) throw new Error('no rename entries');
    } catch (err) { bad = err.message; }
    el.textContent = bad ? bad : `${n} rename${n === 1 ? '' : 's'} parsed`;
    el.className = `font-mono text-[10.5px] ${bad ? 'text-amber-300' : 'text-zinc-300'}`;
  }

  function openRename(scope) {
    renameScope = scope || (state.selection.length ? 'assets' : renameScope);
    renameModal.classList.remove('hidden'); renameModal.classList.add('flex');
    document.getElementById('rename-results').classList.add('hidden');
    renderRenameScope();
    renderRenameParsed();
  }
  function closeRename() { renameModal.classList.add('hidden'); renameModal.classList.remove('flex'); }

  document.getElementById('close-rename-btn').addEventListener('click', closeRename);
  document.getElementById('cancel-rename-btn').addEventListener('click', closeRename);
  renameModal.addEventListener('click', e => { if (e.target === renameModal) closeRename(); });
  document.getElementById('rename-input').addEventListener('input', renderRenameParsed);
  document.getElementById('rename-hint').addEventListener('input', () => { renamePromptText = ''; });
  document.querySelectorAll('.rename-scope-btn').forEach(b =>
    b.addEventListener('click', () => { renameScope = b.dataset.scope; renderRenameScope(); }));

  document.getElementById('rename-copy-prompt').addEventListener('click', async () => {
    const btn = document.getElementById('rename-copy-prompt');
    try {
      const text = await buildRenamePrompt();
      if (!text) return;
      await navigator.clipboard.writeText(text);
      btn.classList.add('bg-emerald-300');
      setTimeout(() => btn.classList.remove('bg-emerald-300'), 700);
      toast('PROMPT COPIED', `${renameScope === 'versions' ? 'Version' : 'Asset'} inventory and the JSON contract — paste it into any AI`, 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  });
  document.getElementById('rename-peek').addEventListener('click', async () => {
    const well = document.getElementById('rename-prompt-well');
    const btn = document.getElementById('rename-peek');
    if (!well.classList.contains('hidden')) {
      well.classList.add('hidden'); btn.textContent = 'SEE IT'; return;
    }
    try {
      const text = await buildRenamePrompt();
      if (!text) return;
      well.classList.remove('hidden'); btn.textContent = 'HIDE';
    } catch (err) { toast('PROMPT FAILED', err.message, 'err'); }
  });

  document.getElementById('confirm-rename-btn').addEventListener('click', async () => {
    if (!requireServer()) return;
    const raw = document.getElementById('rename-input').value.trim();
    if (!raw) { toast('NOTHING TO APPLY', 'Paste the JSON mapping first.', 'warn'); return; }
    const p = getActiveProject();
    if (renameScope === 'versions' && !p) { toast('NO ASSET OPEN', 'Open the asset whose versions you are renaming.', 'warn'); return; }
    const btn = document.getElementById('confirm-rename-btn');
    btn.disabled = true; btn.textContent = 'APPLYING…';
    try {
      const boot = await apiCall('/api/rename/apply', {
        method: 'POST',
        body: JSON.stringify({
          scope: renameScope,
          json: raw,
          ids: renameScope === 'versions' ? [] : renameTargets(),
          projectId: p ? p.id : '',
        }),
      });
      const rows = boot.renames || [];
      const ok = rows.filter(r => r.ok).length;
      const bad = rows.length - ok;
      renderRenameResults(rows);
      if (ok) document.getElementById('rename-input').value = '';
      renderRenameParsed();
      renamePromptText = '';
      await afterMutation(boot, 'RENAMED',
        `${ok} applied${bad ? ` · ${bad} refused` : ''}`, bad ? 'warn' : 'ok');
      renderRenameScope();
    } catch (err) { toast('RENAME FAILED', err.message, 'err'); }
    finally { btn.disabled = false; btn.textContent = 'APPLY RENAMES'; }
  });

  /** Per-entry receipt. A mapping of forty that reports one total is not
   *  something anyone can check. */
  function renderRenameResults(rows) {
    const box = document.getElementById('rename-results');
    if (!rows.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden'); box.classList.add('flex');
    box.innerHTML = rows.map(r => `
      <div class="px-2.5 py-1.5 rounded-xl bg-black/40 border ${r.ok ? 'border-white/[0.09]' : 'border-red-500/25'} flex items-center gap-2">
        <span class="material-symbols-outlined text-[12px] ${r.ok ? 'text-emerald-300' : 'text-red-300'} shrink-0">${r.ok ? 'check' : 'block'}</span>
        <span class="font-mono text-[10.5px] text-zinc-400 truncate shrink-0 max-w-[40%]">${escapeHtml(r.key)}</span>
        <span class="material-symbols-outlined text-[11px] text-zinc-600 shrink-0">arrow_forward</span>
        <span class="font-mono text-[10.5px] ${r.ok ? 'text-zinc-100' : 'text-red-300'} truncate flex-1">${escapeHtml(r.to || r.error)}</span>
      </div>`).join('');
  }


