/* =====================================================================
 * DesignBridge Studio - 25-intake.js
 * INTAKE - many documents from one pasted AI answer.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * INTAKE — many documents from one answer
   * The prompt leaves in one copy; the answer can come back carrying six
   * assets, or three takes on one. Pasting them one at a time was the slowest
   * part of the loop, so this splits the blob, compiles every document for
   * real, and files each one either as a new asset or as the next version of
   * the asset whose name it carries.
   * ===================================================================== */
  const intakeModal = document.getElementById('intake-modal');
  const INTAKE_DECL = /^(model|texture|design|structure)\s+["\w]/;

  /** The same split the server performs, run locally so the count is live. */
  function intakeSplit(text) {
    text = String(text || '').replace(/\r\n/g, '\n');
    if (!text.trim()) return [];
    const fenced = [...text.matchAll(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g)].map(m => m[1]);
    const looks = d => d.split('\n').some(l => INTAKE_DECL.test(l.trim()));
    let docs = fenced.filter(looks).map(d => d.replace(/\n+$/, ''));
    if (docs.length) return docs;
    docs = [];
    let cur = [];
    for (const raw of text.split('\n')) {
      if (INTAKE_DECL.test(raw.trim()) && cur.some(l => l.trim())) { docs.push(cur.join('\n')); cur = [raw]; }
      else cur.push(raw);
    }
    if (cur.some(l => l.trim())) docs.push(cur.join('\n'));
    return docs.filter(looks).map(d => d.replace(/\n+$/, ''));
  }
  function intakeDocName(doc) {
    for (const raw of doc.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      const m = /^(?:model|texture|design|structure)\s+"?([A-Za-z0-9_-]+)"?/.exec(line);
      return m ? m[1] : '';
    }
    return '';
  }

  /** Say what will happen before it happens — the whole point of a batch
   *  operation is seeing the plan while it is still editable. */
  function renderIntakeDetect() {
    const docs = intakeSplit(document.getElementById('intake-input').value);
    const mode = document.getElementById('intake-mode').value;
    const el = document.getElementById('intake-detect');
    const explain = document.getElementById('intake-explain');
    const p = getActiveProject();
    if (!docs.length) {
      el.textContent = 'nothing detected yet';
      el.className = 'font-mono text-[10.5px] text-zinc-500';
    } else {
      const names = docs.map(intakeDocName);
      const known = names.filter(n => n && Object.values(state.projects).some(x => x.name === n || x.id === n));
      let line = `${docs.length} document${docs.length === 1 ? '' : 's'}`;
      if (mode === 'auto') line += ` · ${known.length} known asset${known.length === 1 ? '' : 's'} · ${docs.length - known.length} new`;
      else if (mode === 'versions') line += ` · ${docs.length} new version${docs.length === 1 ? '' : 's'} of ${p ? p.name : '—'}`;
      else line += ' · all new assets';
      el.textContent = line + (docs.length > 24 ? ' — over the 24 limit' : '');
      el.className = `font-mono text-[10.5px] ${docs.length > 24 ? 'text-amber-300' : 'text-zinc-300'}`;
    }
    explain.textContent = mode === 'versions'
      ? `Every document becomes the next version of ${p ? p.name : 'the open asset'}, in the order pasted — that is how you compare three takes on one thing. A document that does not compile is still filed, with its diagnostics.`
      : mode === 'assets'
        ? 'Every document becomes its own new asset, even when its name matches something you already have. A document that does not compile is still filed, with its diagnostics.'
        : 'AUTO files a document under the asset whose name it carries, and starts a new asset when it recognises none. A document that does not compile is still filed, with its diagnostics.';
  }

  function openIntake() {
    intakeModal.classList.remove('hidden'); intakeModal.classList.add('flex');
    const sel = document.getElementById('intake-folder-select');
    sel.innerHTML = folderOptionsHtml();
    toggleIntakeFolder();
    document.getElementById('intake-results').classList.add('hidden');
    renderIntakeDetect();
    document.getElementById('intake-input').focus();
  }
  function closeIntake() { intakeModal.classList.add('hidden'); intakeModal.classList.remove('flex'); }
  function toggleIntakeFolder() {
    const sel = document.getElementById('intake-folder-select');
    const isNew = sel.value === '__new__';
    document.getElementById('intake-folder-new-wrap').classList.toggle('hidden', !isNew);
    if (!isNew) document.getElementById('intake-folder').value = '';
  }
  /* Intake can carry whatever is already pasted in the cassette, but it is
   * not a button there: it creates assets and versions across the workspace,
   * so it belongs with the other ways assets arrive, not inside one reply. */
  function openIntakeCarrying() {
    const raw = (document.getElementById('ai-cassette-input') || {}).value || '';
    openIntake();
    if (raw.trim()) {
      document.getElementById('intake-input').value = raw;
      renderIntakeDetect();
    }
  }
  document.getElementById('close-intake-btn').addEventListener('click', closeIntake);
  document.getElementById('cancel-intake-btn').addEventListener('click', closeIntake);
  document.getElementById('intake-input').addEventListener('input', renderIntakeDetect);
  document.getElementById('intake-mode').addEventListener('change', renderIntakeDetect);
  document.getElementById('intake-folder-select').addEventListener('change', toggleIntakeFolder);
  intakeModal.addEventListener('click', e => { if (e.target === intakeModal) closeIntake(); });

  document.getElementById('confirm-intake-btn').addEventListener('click', async () => {
    if (!requireServer()) return;
    const text = document.getElementById('intake-input').value;
    if (!intakeSplit(text).length) {
      toast('NOTHING TO FILE', 'No design document found in that text.', 'warn');
      return;
    }
    const mode = document.getElementById('intake-mode').value;
    const p = getActiveProject();
    if (mode === 'versions' && !p) { toast('NO TARGET', 'Open the asset these are versions of first.', 'warn'); return; }
    const fsel = document.getElementById('intake-folder-select');
    const folder = fsel.value === '__new__' ? document.getElementById('intake-folder').value.trim() : fsel.value.trim();
    const btn = document.getElementById('confirm-intake-btn');
    btn.disabled = true; btn.textContent = 'COMPILING…';
    try {
      const boot = await apiCall('/api/intake', {
        method: 'POST',
        body: JSON.stringify({
          text, mode, folder,
          track: document.getElementById('intake-track').value,
          projectId: mode === 'versions' ? p.id : '',
          style: activeStyle(),
        }),
      });
      renderIntakeResults(boot.intake || []);
      const rows = boot.intake || [];
      const pass = rows.filter(r => r.status === 'PASS').length;
      const failed = rows.filter(r => r.status !== 'PASS').length;
      document.getElementById('intake-input').value = '';
      renderIntakeDetect();
      await afterMutation(boot, 'INTAKE FILED',
        `${rows.length} document${rows.length === 1 ? '' : 's'} · ${pass} compiling${failed ? ` · ${failed} with errors` : ''}`,
        failed ? 'warn' : 'ok');
    } catch (err) { toast('INTAKE FAILED', err.message, 'err'); }
    finally { btn.disabled = false; btn.textContent = 'FILE EVERYTHING'; }
  });

  /** The receipt: every document, where it went, and whether it compiled.
   *  A batch operation that reports only a total is not auditable. */
  function renderIntakeResults(rows) {
    const box = document.getElementById('intake-results');
    if (!rows.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden'); box.classList.add('flex');
    box.innerHTML = rows.map(r => {
      const ok = r.status === 'PASS';
      const routeLabel = r.route === 'version' ? `${r.tag} of ${r.projectId}`
        : r.route === 'asset' ? `new asset · ${r.tag}` : 'skipped';
      return `
        <div class="px-2.5 py-1.5 rounded-xl bg-black/40 border ${ok ? 'border-white/[0.09]' : 'border-red-500/25'} flex items-center gap-2">
          <span class="font-mono text-[9.5px] text-zinc-600 w-3 shrink-0">${r.index}</span>
          <span class="material-symbols-outlined text-[12px] ${ok ? 'text-zinc-300' : 'text-red-300'} shrink-0">${escapeHtml(TRACK_ICONS[r.kind] || 'data_object')}</span>
          <div class="flex flex-col min-w-0 flex-1">
            <span class="font-mono text-[10.5px] font-semibold text-zinc-100 truncate">${escapeHtml(r.name)}</span>
            <span class="font-mono text-[9px] text-zinc-500 truncate">${escapeHtml(r.kind)} · ${escapeHtml(routeLabel)}${r.error ? ` · ${escapeHtml(r.error)}` : ''}</span>
          </div>
          <span class="font-mono text-[9.5px] font-semibold shrink-0 ${ok ? 'text-emerald-300' : 'text-red-300'}">${ok ? 'PASS' : `${r.errors} ERR`}</span>
        </div>`;
    }).join('');
  }


