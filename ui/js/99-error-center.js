/* =====================================================================
 * DesignBridge Studio - 99-error-center.js
 * THE ERROR CENTER - every error lands somewhere you can USE it.
 *                                             (2026.12.23-6)
 *
 * (2026.12.23-6, FIX 8) THE DRAWER NEVER OPENS ITSELF ANY MORE. The
 * user's word was final: "I don't want the error list to open... only
 * when I ask for it." An error now surfaces as the bottom-right TOAST
 * (clickable - a VIEW chip opens this drawer), the top-bar pill keeps
 * counting both feeds, and the drawer opens only on a click: the toast,
 * the pill, or the palette. ecState.muted keeps its meaning as "no
 * per-error toasts" - the errors still land here and the pill still
 * counts them.
 * "the error handling... it is ineffective in the sense that I am
 *  unable to use it... I'm unable to even select it with my mouse...
 *  there's no copy button... It just shows up for 5 seconds. It's just
 *  like a decoration. But in reality those errors are key to making
 *  sure that the AI on the next iteration is able to fix that...
 *  it needs its own dedicated panel... it doesn't go away until the
 *  user clicks a button to minimize it... and a button to copy it...
 *  applied to ALL error handling, so none should just be that
 *  notifications... I'm able to copy it and then I'm able to direct
 *  back to where the error is coming from and I'm able to put the
 *  response, the fixed response on there... a history of errors...
 *  where is it coming from and how am I able to fix it."
 *
 * THE CONTRACT (2026.12.23-9, the severity split):
 *   - ONE docked drawer, bottom-right. It NEVER OPENS ITSELF - only a
 *     click opens it (the toast's VIEW chip, the pill, the palette).
 *   - AN ERROR IS AN ERROR; A NOTE IS A NOTE. tone 'err' lands in the
 *     ERROR feeds (MODEL / SYSTEM) and counts in the pill. tone 'warn'
 *     is an ADVISORY ("PAGE DONE", "PLAN IN PROGRESS", over-budget
 *     warnings) - it toasts, it lands in the NOTES feed, and it NEVER
 *     inflates the error pill or gets copied as DESIGNBRIDGE ERROR.
 *   - REPEATS COLLAPSE, TOASTS NEVER PILE UP: the same error firing
 *     twenty times is ONE entry with an xN count, and one toast that
 *     bumps its own counter instead of spawning twenty.
 *   - The errors stay until the operator dismisses them
 *   - Every entry: full detail TEXT (selectable), WHEN, WHERE (the
 *     surface it surfaced on), and three doors: COPY (the whole error,
 *     formatted for an AI), GO TO SOURCE (reopens the window it came
 *     from), PASTE A FIX (opens the paste door that round-trips it,
 *     when the surface has one). DISMISS is explicit, per entry.
 *   - HISTORY: dismissed entries are kept (last 100, localStorage) and
 *     are searchable; a history entry can still be copied or revisited.
 *   - COVERAGE IS TOTAL BY CONSTRUCTION: toast(..., 'err') is wrapped,
 *     so every existing error site in the studio feeds the center with
 *     zero per-caller work. window.onerror and unhandled promise
 *     rejections land here too. Key surfaces (the settings appliers,
 *     the AI paste wells) upgrade their reports with a real source
 *     label and a paste-fix door.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ===================================================================
   * THE STORE - live entries + history, persisted.
   * =================================================================== */
  const EC_STORE = 'designbridge.errcenter.v1';
  const EC_MAX_HISTORY = 100;
  /* (2026.12.18-6) TWO FEEDS, NOT ONE. "the model errors from the project
   * should not be combined with the system errors of parsing or any
   * external errors that is not related to the model - they're two
   * different things, it shouldn't be on the same popup." The live view
   * is split: MODEL (the project's own content - compile errors, replies
   * that name clips the rig does not have, texture binds that miss every
   * colour, failing head revisions) and SYSTEM (the studio's plumbing -
   * a network call that failed, a paste whose JSON never parsed, a
   * script error). Both feeds run NEWEST ON TOP. */
  const ecState = { entries: [], history: [], muted: false, view: 'system', seq: 0 };

  /* Classification for callers that do not say: content words make it a
   * MODEL problem, plumbing words make it SYSTEM - and plumbing wins a
   * tie, because "network error while saving the asset" is still the
   * network's fault. Known sites pass kind explicitly. */
  const EC_SYSTEM_RE = /network|fetch|timeout|econn|refused|unreachable|offline|no server|http 5\d\d|\b50[0-4]\b|\b404\b|parse|json|syntax|unexpected (token|end)|quota|localstorage|clipboard|api |upload|download|script error|promise rejected/i;
  const EC_MODEL_RE = /compile|revision|asset|clip|socket|bone|slot|mapping|combo|anim|texture|wears|bindings|missing|unknown (clip|socket|bone|texture|effect|cue|voice)|not one of|does not (exist|have|compile)|rejected|did not apply/i;
  function ecClassify(title, detail) {
    const s = `${title || ''}\n${detail || ''}`;
    if (EC_SYSTEM_RE.test(s)) return 'system';
    if (EC_MODEL_RE.test(s)) return 'model';
    return 'system';
  }

  (function ecLoad() {
    try {
      const raw = JSON.parse(localStorage.getItem(EC_STORE) || '{}');
      if (raw && typeof raw === 'object') {
        ecState.entries = Array.isArray(raw.entries) ? raw.entries : [];
        ecState.history = Array.isArray(raw.history) ? raw.history.slice(0, EC_MAX_HISTORY) : [];
        ecState.muted = !!raw.muted;
        ecState.seq = raw.seq || 0;
        /* the old store predates the split: its 'live' view becomes SYSTEM
         * and every stored entry is classified once, on load. */
        ecState.view = (raw.view === 'model' || raw.view === 'history') ? raw.view : 'system';
        [...ecState.entries, ...ecState.history].forEach(e => {
          if (e.kind !== 'model' && e.kind !== 'system') e.kind = ecClassify(e.title, e.detail);
        });
      }
    } catch { /* a broken store is an empty store */ }
  })();

  function ecSave() {
    try {
      localStorage.setItem(EC_STORE, JSON.stringify({
        entries: ecState.entries.slice(-40),
        history: ecState.history.slice(0, EC_MAX_HISTORY),
        muted: ecState.muted,
        seq: ecState.seq,
        // (2026.12.23-9) the view rides the store now - it was read on
        // load but never written, so a restored session always reopened
        // on SYSTEM whatever the operator left open.
        view: ecState.view,
      }));
    } catch { /* full quota - the drawer still works this session */ }
  }

  /* ===================================================================
   * SOURCE CAPTURE - "direct back to where the error is coming from".
   * When an error fires we record the topmost visible window and its
   * title, so GO TO SOURCE can reopen it. Callers that KNOW their
   * surface pass a better source + a goto function.
   * =================================================================== */
  function ecCurrentSurface() {
    const modals = [...document.querySelectorAll('.fixed.inset-0:not(.hidden)')]
      .filter(m => m.querySelector('h1, h2, h3, .font-bold, .font-mono'));
    if (!modals.length) return { id: '', label: '' };
    const top = modals[modals.length - 1];
    const head = top.querySelector('h1, h2, h3, [id$="-title"]');
    const label = (head ? head.textContent : '').trim().replace(/\s+/g, ' ').slice(0, 48);
    return { id: top.id || '', label: label || (top.id || 'window').toUpperCase() };
  }

  /* ===================================================================
   * THE DOCK - launcher pill + drawer.
   * =================================================================== */
  function ecDom() {
    let root = document.getElementById('error-center');
    if (root) return root;

    /* the launcher: always reachable, red when errors wait.
     * (2026.12.17-4) THE ONE ERRORS PILL. This used to be one of THREE
     * error indicators on the top bar. It is the only one now, and it
     * counts every scope: RUNTIME entries (this file) + LIBRARY failing
     * head revisions (ERRS, 71-errors-badge.js). The ASSET scope stays
     * with the asset - the status pill beside its name. */
    const pill = document.createElement('button');
    pill.id = 'error-center-btn';
    pill.className = 'hidden items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 font-mono text-[11px] font-bold text-red-200 tactile-btn shrink-0';
    pill.title = 'ERRORS — every scope, one drawer: runtime failures, failing head revisions (the library), and the open asset\'s compile problems. Copy any of them for your AI.';
    pill.innerHTML = '<span class="material-symbols-outlined text-[13px]">error</span>'
      + '<span id="error-center-count">0</span>'
      + '<span class="hidden min-[1600px]:inline text-[9.5px] font-semibold opacity-80">ERRORS</span>';
    pill.addEventListener('click', () => errorCenter.toggle());
    const host = document.getElementById('cmd-k-btn');
    if (host && host.parentElement) host.parentElement.insertBefore(pill, host);

    /* the drawer */
    root = document.createElement('div');
    root.id = 'error-center';
    root.className = 'ec-drawer';
    root.innerHTML = `
      <div class="ec-head">
        <span class="material-symbols-outlined text-[15px] text-red-300 shrink-0">bug_report</span>
        <div class="min-w-0 flex-1">
          <div class="font-mono text-[11px] font-bold text-white tracking-wide whitespace-nowrap truncate">ERROR CENTER</div>
          <div class="font-mono text-[9px] text-zinc-500 whitespace-nowrap truncate" id="ec-sub">errors stay here until you dismiss them</div>
        </div>
        <button id="ec-min" class="ec-mini-btn" title="Minimize - the errors stay, the drawer folds away"><span class="material-symbols-outlined text-[12px]">remove</span></button>
      </div>
      <div class="ec-tools">
        <div class="flex items-center rounded-full bg-black/40 border border-white/10 overflow-hidden shrink-0" title="Three different things: MODEL = the project's own content (compile, validation, mapping). SYSTEM = the studio's plumbing (network, JSON, scripts). NOTES = advisories (round summaries, head-room warnings) - real information, never failures. Newest on top in all three.">
          <button id="ec-kind-model" class="ec-kind-btn" title="The project's own troubles - compile errors, replies that fail validation, failing head revisions">MODEL <span id="ec-kind-model-n">0</span></button>
          <button id="ec-kind-system" class="ec-kind-btn" title="External and system errors - network, wrong JSON, script faults. Newest on top">SYSTEM <span id="ec-kind-system-n">0</span></button>
          <button id="ec-kind-notes" class="ec-kind-btn" title="Advisories - PAGE DONE, PLAN IN PROGRESS, over-budget warnings. They toast, they are kept here, but they are NOT errors and never count in the pill">NOTES <span id="ec-kind-notes-n">0</span></button>
        </div>
        <input id="ec-search" placeholder="filter…" spellcheck="false"
          class="w-24 bg-black/50 border border-white/[0.1] rounded-full px-2.5 py-1 font-mono text-[9.5px] text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-white/25 min-w-0"/>
        <button id="ec-view" class="ec-mini-btn" title="Past errors - kept after dismissal">HISTORY</button>
        <button id="ec-copy-all" class="ec-mini-btn" title="Copy the digest of this view, formatted for an AI - capped at 25 rows, details trimmed, the tail named">COPY ALL</button>
        <button id="ec-mute" class="ec-mini-btn" title="Stop the error AND note toasts - they still land in the center and the pill still counts the errors">MUTE</button>
        <div class="flex-1"></div>
        <span class="font-mono text-[9px] font-bold text-red-300 shrink-0" id="ec-live-count"></span>
      </div>
      <div id="ec-body" class="ec-body"></div>
      <div class="ec-foot">
        <span>an error you cannot copy is an error you cannot fix</span>
        <button id="ec-clear" class="ec-mini-btn" title="Dismiss everything in this view">CLEAR VIEW</button>
      </div>`;
    document.body.appendChild(root);

    root.querySelector('#ec-min').addEventListener('click', () => errorCenter.minimize());
    root.querySelector('#ec-view').addEventListener('click', () => {
      ecState.view = ecState.view === 'history' ? 'system' : 'history';
      errorCenter.paint();
    });
    root.querySelector('#ec-kind-model').addEventListener('click', () => {
      ecState.view = 'model'; errorCenter.paint();
    });
    root.querySelector('#ec-kind-system').addEventListener('click', () => {
      ecState.view = 'system'; errorCenter.paint();
    });
    root.querySelector('#ec-kind-notes').addEventListener('click', () => {
      ecState.view = 'notes'; errorCenter.paint();
    });
    root.querySelector('#ec-mute').addEventListener('click', () => {
      ecState.muted = !ecState.muted; ecSave(); errorCenter.paint();
      toast(ecState.muted ? 'ERROR TOASTS OFF' : 'ERROR TOASTS ON',
        ecState.muted ? 'Errors and notes still land in the center and the pill still counts - the toasts stay quiet.'
                      : 'Every error and note toasts again, with the VIEW chip that opens this drawer.', 'ok');
    });
    root.querySelector('#ec-clear').addEventListener('click', () => {
      if (ecState.view === 'history') {
        ecState.history = [];
      } else if (ecState.view === 'notes') {
        ecState.entries
          .filter(e => e.tone === 'warn')
          .forEach(e => ecToHistory(e));
        ecState.entries = ecState.entries.filter(e => e.tone !== 'warn');
      } else {
        ecState.entries
          .filter(e => e.kind === ecState.view && e.tone !== 'warn')
          .forEach(e => ecToHistory(e));
        ecState.entries = ecState.entries.filter(e => !(e.kind === ecState.view && e.tone !== 'warn'));
      }
      ecSave(); errorCenter.paint();
    });
    root.querySelector('#ec-copy-all').addEventListener('click', async () => {
      const rows = ecVisible();
      if (!rows.length) { toast('NOTHING TO COPY', 'No rows in this view.', 'warn'); return; }
      try {
        // (2026.12.23-9) THE DIGEST, NOT THE MONSTER. The operator's word:
        // "not all responses from the system copied should be like 1000
        // lines." 25 rows, each detail trimmed to its head, the tail
        // named - and the big-copy door applies the split/zip settings
        // when even the digest overflows a paste.
        const CAP = 25;
        const shown = rows.slice(0, CAP);
        const text = shown.map(e => ecFormat(e, { detailCap: 1200 })).join('\n\n' + '-'.repeat(46) + '\n\n')
          + (rows.length > CAP
             ? `\n\n…and ${rows.length - CAP} more row(s) in the ${ecState.view} feed - open the ERROR CENTER for the rest.`
             : '');
        const res = await copyBigTextForAi('error-digest', text, {
          what: 'the error digest',
          note: 'Paste it to your AI - it names every row, its surface and the fix hints.',
        });
        if (!res.split) {
          copyResultToast('clipboard', 'ERRORS COPIED',
            `${Math.min(rows.length, CAP)} of ${rows.length} row(s), digest-sized - paste it to your AI.`);
        }
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    root.querySelector('#ec-search').addEventListener('input', () => errorCenter.paint());
    return root;
  }

  /* (2026.12.19-2) The arrival counter inside an entry id ("ec42" → 42) -
   * the tiebreak that keeps same-millisecond landings in true arrival
   * order when the feeds sort by time. */
  function ecArrival(e) {
    return Number(String((e && e.id) || '').replace(/^ec/, '')) || 0;
  }

  function ecVisible() {
    const q = (document.getElementById('ec-search') || {}).value || '';
    const f = q.trim().toLowerCase();
    let rows;
    if (ecState.view === 'history') {
      rows = ecState.history;
    } else if (ecState.view === 'notes') {
      // (2026.12.23-9) THE NOTES FEED: advisories only. A warn is real
      // information (a round finished, a bank is over budget) - it is kept
      // and copyable, but it is not an error and never mixes into the
      // MODEL / SYSTEM error feeds.
      rows = ecState.entries.filter(e => e.tone === 'warn');
    } else {
      rows = ecState.entries.filter(e => e.kind === ecState.view && e.tone !== 'warn');
    }
    // (2026.12.19-2) NEWEST ON TOP, as the pills and the sub-line promise:
    // both live feeds render by when the error LAST fired (a re-fired
    // twin refreshes its stamp, so it is fresh again), ties broken by
    // arrival. History is untouched - it unshifts, so it is already
    // newest-first. The sort runs on the filtered copy; the store itself
    // keeps arrival order for eviction and persistence.
    if (ecState.view !== 'history') {
      rows.sort((a, b) => (b.atTs || 0) - (a.atTs || 0) || ecArrival(b) - ecArrival(a));
    }
    return f ? rows.filter(e =>
      (`${e.title} ${e.detail} ${e.source}`).toLowerCase().includes(f)) : rows;
  }

  function ecFormat(e, opts) {
    const o = opts || {};
    const cap = Number(o.detailCap) || 0;
    let det = (e.detail || '').trim() || '(no detail)';
    if (cap && det.length > cap) {
      det = det.slice(0, cap).replace(/\n+$/, '')
        + `\n…(detail trimmed at ${cap} chars - the full text is one VIEW away in the ERROR CENTER)`;
    }
    // (2026.12.23-9) A NOTE IS NOT AN ERROR. The copy label says what the
    // row is, so "PAGE DONE" advisories stop reaching the AI wearing the
    // DESIGNBRIDGE ERROR header that made them look like faults.
    const label = e.tone === 'warn' ? 'DESIGNBRIDGE NOTE' : 'DESIGNBRIDGE ERROR';
    return [
      label + ' — ' + (e.title || 'unnamed'),
      'kind: ' + (e.tone === 'warn'
        ? 'ADVISORY (information, not a failure)'
        : e.kind === 'model' ? 'MODEL (the project\'s content)' : 'SYSTEM (external / studio plumbing)'),
      'when: ' + (e.at || '') + (e.source ? '    where: ' + e.source : '')
        + ((e.count || 1) > 1 ? `    seen ${e.count} times` : ''),
      det,
    ].join('\n');
  }

  /* ------------------------------------------------------------------ *
   * PAINT
   * ------------------------------------------------------------------ */
  function ecEntryHtml(e, idx) {
    const d = new Date(e.atTs || Date.now());
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    const hasGoto = typeof e.goto === 'function'
      || (e.surfaceId && DB_TAB_OPENERS && DB_TAB_OPENERS[e.surfaceId]);
    const warn = e.tone === 'warn';
    const isModel = e.kind === 'model';
    // (2026.12.23-9) THE COLLAPSED REPEAT, VISIBLE AT LAST: a twin that
    // fired N times shows xN - the count was bumped but never shown,
    // so a runaway loop looked like one quiet error.
    const nSeen = Number(e.count || 1);
    const countChip = nSeen > 1
      ? `<span class="font-mono text-[8px] font-bold px-1.5 py-0.5 rounded-full bg-red-400/15 border border-red-400/30 text-red-200 shrink-0" title="the same error fired ${nSeen} times">\u00d7${nSeen}</span>`
      : '';
    return `
      <div class="ec-entry ${warn ? 'ec-entry-warn' : ''}" data-ec-idx="${idx}">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="material-symbols-outlined text-[13px] ${warn ? 'text-amber-300' : 'text-red-300'} shrink-0">${warn ? 'warning' : 'report'}</span>
          <span class="ec-kind-chip ${isModel ? 'ec-kind-model' : 'ec-kind-system'}" title="${isModel ? "MODEL - the project's own content" : 'SYSTEM - external / studio plumbing'}">${isModel ? 'MODEL' : 'SYSTEM'}</span>
          <span class="font-mono text-[10.5px] font-bold ${warn ? 'text-amber-200' : 'text-red-200'} truncate flex-1">${escapeHtml(e.title || 'ERROR')}</span>
          ${countChip}
          <span class="font-mono text-[8.5px] text-zinc-600 shrink-0" title="${escapeHtml(e.at || '')}">${hhmm}</span>
        </div>
        ${e.source ? `<div class="font-mono text-[8.5px] text-violet-300/90 truncate" title="where this error surfaced">⌁ ${escapeHtml(e.source)}</div>` : ''}
        <div class="ec-detail" id="ec-detail-${idx}">${escapeHtml(e.detail || '')}</div>
        <div class="flex items-center gap-1 flex-wrap pt-0.5">
          <button class="ec-act ec-act-main" data-ec-copy="${idx}" title="Copy the whole row - kind, title, time, source, detail - ready to paste to your AI">
            <span class="material-symbols-outlined text-[11px]">content_copy</span>COPY</button>
          ${hasGoto ? `<button class="ec-act" data-ec-goto="${idx}" title="Reopen the window this error came from">
            <span class="material-symbols-outlined text-[11px]">my_location</span>GO TO SOURCE</button>` : ''}
          ${typeof e.fixPaste === 'function' ? `<button class="ec-act" data-ec-fix="${idx}" title="Open the paste door for this round - put the corrected response here">
            <span class="material-symbols-outlined text-[11px]">content_paste</span>PASTE A FIX</button>` : ''}
          <div class="flex-1"></div>
          ${ecState.view === 'history'
            ? `<button class="ec-act" data-ec-del="${idx}" title="Delete from history">DELETE</button>`
            : `<button class="ec-act" data-ec-dismiss="${idx}" title="Move to history - it stays searchable there">DISMISS</button>`}
        </div>
      </div>`;
  }

  /* ===================================================================
   * (2026.12.17-4) THE SCOPED SECTIONS - LIBRARY and THIS ASSET.
   * The runtime journal below is one scope of three; these are the
   * other two, each with the doors its errors are fixed through. The
   * markup leans on the census (ERRS, 71-errors-badge.js) and the open
   * asset's own commit - nothing is re-fetched here.
   * =================================================================== */
  function ecActiveCommit() {
    try {
      const p = getActiveProject();
      if (!p) return null;
      return (p.commits || []).find(x => x.id === p.activeCommit) || null;
    } catch { return null; }
  }

  /** (2026.12.19-2) When a census asset's head revision landed - joined
   *  from the client's own project objects, because the /api/errors
   *  census carries no timestamps. 0 when the asset is unknown to the
   *  client or its commit is unstamped (an old store). */
  function ecHeadAt(assetId) {
    try {
      const p = (state.projects || {})[assetId];
      const cs = (p && p.commits) || [];
      const c = cs.find(x => x.id === p.headCommitId) || cs[0];
      const t = c && (c.createdAt || c.at);
      return t ? (Date.parse(t) || 0) : 0;
    } catch { return 0; }
  }

  /** (2026.12.20-7) The STRUCTURED diagnostic rows off the head commit:
   * `c.params.diagnostics` - {system: [{line, code, message, fix}],
   * syntax: [...]} - persisted at compile time. Rendered as exact
   * `line N: [CODE] message` rows, channel-tagged, with the fix indented
   * under each. Falls back to the old /error/i report scrape only for
   * commits that predate the structured rows. A FAILING revision can
   * no longer show "the count with no explanation". */
  function ecCommitDiagLines(c) {
    const rows = [];
    try {
      const diag = (c && c.params && c.params.diagnostics) || {};
      for (const d of (diag.syntax || []))
        rows.push(`line ${d.line || 0}: [${d.code || 'SYNTAX'}] ${d.message || ''}` + (d.fix ? `\n           fix: ${d.fix}` : ''));
      for (const d of (diag.system || []))
        rows.push(`line ${d.line || 0}: [${d.code || 'SYSTEM'}] ${d.message || ''}` + (d.fix ? `\n           fix: ${d.fix}` : ''));
    } catch { /* no params at all - the scrape below is the fallback */ }
    if (rows.length) return rows.slice(0, 12);
    return String((c && c.report) || '').split('\n')
      .filter(l => /error/i.test(l)).slice(0, 5);
  }

  function ecScopedSectionsHtml() {
    let html = '';
    /* --- LIBRARY: failing head revisions, per folder, fixable ------- */
    const lib = (typeof ERRS !== 'undefined' && ERRS && ERRS.total > 0) ? ERRS : null;
    if (lib) {
      /* (2026.12.19-2) NEWEST FIRST HERE TOO: a failing head revision is
       * a commit, and commits are stamped - the freshest break leads its
       * section. The stamp is joined per asset (ecHeadAt); an unstamped
       * row keeps census order, after the stamped ones. Folder rows
       * inherit the newest stamp among their member assets. */
      const assets = (lib.assets || []).map((a, i) => ({ a, i, t: ecHeadAt(a.id) }))
        .sort((x, y) => (y.t - x.t) || (x.i - y.i));
      const fAt = {};
      assets.forEach(r => {
        const k = r.a.folder || '(unfiled)';
        fAt[k] = Math.max(fAt[k] || 0, r.t);
      });
      const folders = (lib.folders || []).map((f, i) => ({ f, i, t: fAt[f.folder] || 0 }))
        .sort((x, y) => (y.t - x.t) || (x.i - y.i));
      const folderRows = folders.slice(0, 8).map(({ f }) => `
        <div class="flex items-center gap-2 px-2 py-1 rounded-lg bg-black/30 border border-white/[0.05] min-w-0">
          <span class="material-symbols-outlined text-[11px] text-zinc-500 shrink-0">folder</span>
          <span class="font-mono text-[9px] text-zinc-300 truncate flex-1" title="${escapeHtml(f.folder)}">${escapeHtml(f.folder)}</span>
          <span class="font-mono text-[8px] text-zinc-600 shrink-0">${f.assets} asset(s)</span>
          <span class="font-mono text-[9px] font-bold text-red-300 shrink-0">${f.errors} err</span>
          <button data-ec-fixfolder="${escapeHtml(f.folder === '(unfiled)' ? '' : f.folder)}"${f.folder === '(unfiled)' ? ' data-ec-unfiled="1"' : ''} class="ec-act" title="${f.folder === '(unfiled)' ? 'One repair prompt for the UNFILED assets only' : 'One repair prompt for every broken asset in this folder'}">FIX FOLDER</button>
        </div>`).join('');
      const assetRows = assets.slice(0, 10).map(({ a }) => `
        <div class="flex items-center gap-2 px-2 py-1 rounded-lg bg-black/20 border border-white/[0.04] min-w-0">
          <button data-ec-errs-open="${escapeHtml(a.id)}" class="font-mono text-[9px] text-zinc-200 hover:text-white truncate flex-1 text-left tactile-btn" title="Open this asset where its report lives">${escapeHtml(a.name)}</button>
          <span class="font-mono text-[8px] text-zinc-600 shrink-0">${escapeHtml(a.folder || 'unfiled')} · ${escapeHtml(a.track)}</span>
          <span class="font-mono text-[9px] font-bold ${a.errors > 2 ? 'text-red-300' : 'text-amber-300'} shrink-0">${a.errors} err</span>
        </div>`).join('');
      html += `
        <div class="ec-scope-sec">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="material-symbols-outlined text-[13px] text-red-300">domain_disabled</span>
            <span class="font-mono text-[10px] font-bold text-zinc-100">LIBRARY</span>
            <span class="font-mono text-[8.5px] text-zinc-500">${lib.total} failing head revision(s) · ${(lib.assets || []).length} asset(s) · the red dot on the project button is this</span>
            <div class="flex-1"></div>
            <button data-ec-copylist class="ec-act" title="Copy the list, grouped by scene when scenes hold the broken assets - the handover without a round">COPY THE LIST</button>
            <button data-ec-fixthese class="ec-act" title="(2026.12.23-9) Open BATCH FIX aimed at EXACTLY these broken assets - the selection round, pre-ticked">FIX THESE</button>
            <button data-ec-fixall class="ec-act ec-act-main" title="One repair prompt for every broken asset in the studio">FIX EVERYTHING</button>
          </div>
          ${folderRows ? `<div class="flex flex-col gap-0.5 mt-1">${folderRows}</div>` : ''}
          ${assetRows ? `<div class="flex flex-col gap-0.5 mt-0.5">${assetRows}</div>` : ''}
          ${(lib.assets || []).length > 10 ? `<div class="font-mono text-[8px] text-zinc-600 px-1 pt-0.5">…and ${(lib.assets || []).length - 10} more. FIX THESE compiles all of them into one selection round.</div>` : ''}
        </div>`;
    }
    /* --- THIS ASSET: the open asset's own compile problems ---------- */
    const c = ecActiveCommit();
    if (c && c.errors) {
      const lines = ecCommitDiagLines(c);
      const p = getActiveProject();
      html += `
        <div class="ec-scope-sec">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="material-symbols-outlined text-[13px] text-red-300">error</span>
            <span class="font-mono text-[10px] font-bold text-zinc-100">THIS ASSET</span>
            <span class="font-mono text-[8.5px] text-zinc-500 truncate">${escapeHtml(p ? p.name : '')} · ${c.errors} error(s) in the head revision · the red pill beside its name is this</span>
            <div class="flex-1"></div>
            <button data-ec-asset-copy class="ec-act" title="Copy this asset's error lines - the same lines the repair prompt is built from">COPY PROBLEMS</button>
            <button data-ec-asset-report class="ec-act" title="Open the REPORT tab - the full compiler output">GO TO REPORT</button>
          </div>
          ${lines.length ? `<div class="ec-detail mt-1">${escapeHtml(lines.join('\n'))}</div>` : ''}
        </div>`;
    }
    return html;
  }

  function ecWireScopedSections() {
    const body = document.getElementById('ec-body');
    if (!body) return;
    body.querySelectorAll('[data-ec-fixfolder]').forEach(b =>
      b.addEventListener('click', () => {
        errorCenter.minimize();
        // (2026.12.23-9) THE UNFILED LIE, FIXED: this button used to pass
        // folder="" for the (unfiled) pseudo-folder, which the scan reads
        // as THE WHOLE LIBRARY - a round labeled "unfiled" silently
        // repaired everything. The unfiled flag makes the round honest.
        bwOpen('fix', b.dataset.ecFixfolder || '', [],
               { unfiled: b.dataset.ecUnfiled === '1' });
      }));
    body.querySelectorAll('[data-ec-fixall]').forEach(b =>
      b.addEventListener('click', () => { errorCenter.minimize(); bwOpen('fix', ''); }));
    // (2026.12.23-9) FIX THESE: the selection round aimed at EXACTLY the
    // broken assets - "it doesnt select" is over: one click, pre-ticked.
    body.querySelectorAll('[data-ec-fixthese]').forEach(b =>
      b.addEventListener('click', () => {
        const lib = (typeof ERRS !== 'undefined') ? ERRS : { assets: [] };
        const ids = (lib.assets || []).map(a => a.id).filter(Boolean);
        if (!ids.length) { toast('NOTHING TO FIX', 'No failing assets in the census right now.', 'warn'); return; }
        errorCenter.minimize();
        if (typeof selBatchFix === 'function') selBatchFix(ids, ids);
        else bwOpen('fix', '');
      }));
    body.querySelectorAll('[data-ec-errs-open]').forEach(b =>
      b.addEventListener('click', async () => { errorCenter.minimize(); await openAsset(b.dataset.ecErrsOpen); }));
    const cl = body.querySelector('[data-ec-copylist]');
    if (cl) cl.addEventListener('click', async () => {
      try {
        const lib = (typeof ERRS !== 'undefined') ? ERRS : { assets: [], folders: [], total: 0, scenes: [] };
        const assets = (lib.assets || []).filter(b => b.errors > 0);
        const lines = [];
        lines.push(`DESIGNBRIDGE STUDIO - ${lib.total || assets.length} error(s) across ${assets.length} asset(s), ${(lib.folders || []).length} folder(s)`);
        // (2026.12.23-9) GROUPED BY SCENE FIRST: "see the groupings of the
        // errors from which scene" - when scenes hold the broken assets,
        // the digest folds by scene, then lists the rest by folder.
        const scenes = lib.scenes || [];
        const sceneNames = new Set();
        if (scenes.length) {
          lines.push('BY SCENE:');
          scenes.forEach(s => {
            lines.push(`  SCENE "${s.scene}" - ${s.assets} asset(s), ${s.errors} error(s): ${(s.names || []).join(', ')}`);
            (s.names || []).forEach(n => sceneNames.add(String(n).toLowerCase()));
          });
        }
        const stray = assets.filter(b => !sceneNames.has(String(b.name || '').toLowerCase()));
        if (scenes.length && stray.length) lines.push('NOT IN ANY SCENE:');
        stray.forEach(b => {
          lines.push(`  ${b.name} (${(b.track || '?').toUpperCase()} · ${b.errors} error${b.errors === 1 ? '' : 's'}${b.folder ? ' · ' + b.folder + '/' : ' · unfiled'})`);
        });
        if (!scenes.length) {
          assets.forEach(b => {
            lines.push(`  ${b.name} (${(b.track || '?').toUpperCase()} · ${b.errors} error${b.errors === 1 ? '' : 's'}${b.folder ? ' · ' + b.folder + '/' : ' · unfiled'})`);
          });
        }
        await copyTextRobust(lines.join('\n'));
        copyResultToast('clipboard', 'PROBLEMS LIST COPIED',
          `${assets.length} asset(s) with errors${scenes.length ? `, grouped across ${scenes.length} scene group(s)` : ''} - paste it wherever it needs to go.`);
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    const ac = body.querySelector('[data-ec-asset-copy]');
    if (ac) ac.addEventListener('click', async () => {
      const c = ecActiveCommit();
      if (!c) return;
      const lines = ecCommitDiagLines(c);
      try {
        await copyTextRobust([
          `DESIGNBRIDGE STUDIO - the open asset's compile problems (${c.errors} error(s)):`,
          ...lines,
        ].join('\n'));
        copyResultToast('clipboard', 'PROBLEMS COPIED', `${lines.length} error line(s) - paste them to your AI.`);
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    const ar = body.querySelector('[data-ec-asset-report]');
    if (ar) ar.addEventListener('click', () => {
      errorCenter.minimize();
      try { switchRightTab('report'); } catch {}
    });
  }

  function ecPaint() {
    const root = document.getElementById('error-center');
    if (!root) return;
    const body = root.querySelector('#ec-body');
    const view = root.querySelector('#ec-view');
    const mute = root.querySelector('#ec-mute');
    const sub = root.querySelector('#ec-sub');
    const nModel = ecState.entries.filter(e => e.kind === 'model' && e.tone !== 'warn').length;
    const nSystem = ecState.entries.filter(e => e.kind === 'system' && e.tone !== 'warn').length;
    const nNotes = ecState.entries.filter(e => e.tone === 'warn').length;
    if (view) view.textContent = ecState.view === 'history' ? 'LIVE' : 'HISTORY';
    if (mute) {
      mute.textContent = ecState.muted ? 'MUTED' : 'MUTE';
      mute.classList.toggle('ec-mini-on', ecState.muted);
    }
    // the kind pills carry their own counts and light up for the feed
    // that is on. (2026.12.23-9) NOTES counts the advisories - and warns
    // are excluded from the MODEL / SYSTEM counts so a busy round that
    // finishes three pages never reads as "3 errors".
    [['model', nModel], ['system', nSystem], ['notes', nNotes]].forEach(([k, n]) => {
      const btn = root.querySelector('#ec-kind-' + k);
      if (!btn) return;
      const on = ecState.view === k;
      btn.classList.toggle('ec-kind-on', on);
      const c = root.querySelector('#ec-kind-' + k + '-n');
      if (c) c.textContent = String(n);
    });
    if (sub) sub.textContent = ecState.view === 'history'
      ? `${ecState.history.length} past row(s) · kept for reference`
      : ecState.view === 'notes'
        ? `${nNotes} advisory note(s) · round summaries & warnings · NOT errors`
        : ecState.view === 'model'
          ? `${nModel} model error(s) · the project's own content · newest on top`
          : `${nSystem} system error(s) · external & studio plumbing · newest on top`;
    const lc = root.querySelector('#ec-live-count');
    if (lc) {
      lc.textContent = ecState.view === 'history'
        ? `${ecState.history.length} KEPT`
        : ecState.view === 'notes'
          ? `${nNotes} NOTE${nNotes === 1 ? '' : 'S'}`
          : `${ecState.view === 'model' ? nModel : nSystem} LIVE`;
      lc.className = 'font-mono text-[9px] font-bold shrink-0 ' + (ecState.view === 'notes'
        ? 'text-amber-300' : 'text-red-300');
    }
    const rows = ecVisible();
    // (2026.12.17-4) THE SCOPED SECTIONS... (2026.12.18-6) they are
    // MODEL-feed furniture now: LIBRARY and THIS ASSET are the project's
    // own troubles, so they open with the MODEL pill and never share a
    // page with a network error again.
    const sections = ecState.view === 'model' ? (ecScopedSectionsHtml() || '') : '';
    // (2026.12.23-9) GROUPED BY WHERE IT SURFACED - the operator's word:
    // "see the groupings of the errors from which scene". Runtime rows
    // arrive flat; each carries the surface it fired on, so the feed
    // folds by that label with a count header, newest group first -
    // three pages of plan errors read as three headers, not one soup.
    let rowsHtml = '';
    if (rows.length && ecState.view !== 'history') {
      let lastSrc = null;
      const groups = [];
      rows.forEach(e => {
        const src = e.source || '(no surface)';
        if (src !== lastSrc) { groups.push({ src, rows: [] }); lastSrc = src; }
        groups[groups.length - 1].rows.push(e);
      });
      groups.forEach(g => {
        rowsHtml += `<div class="font-mono text-[8px] text-violet-300/80 px-1 pt-1.5 pb-0.5 truncate" title="${escapeHtml(g.src)}">⌁ ${escapeHtml(g.src)} · ${g.rows.length} row(s)</div>`;
        rowsHtml += g.rows.map(e => ecEntryHtml(e, ecState.entries.indexOf(e))).join('');
      });
    } else if (rows.length) {
      rowsHtml = rows.map(e => ecEntryHtml(e, ecState.history.indexOf(e))).join('');
    }
    body.innerHTML = sections + (rowsHtml
      ? rowsHtml
      : (sections ? '' : `<div class="ec-empty">
           <span class="material-symbols-outlined text-[20px] text-zinc-700">${ecState.view === 'notes' ? 'sticky_note_2' : 'verified'}</span>
           <div class="font-mono text-[10px] text-zinc-500">${ecState.view === 'history' ? 'Nothing in the history yet.' : ecState.view === 'notes' ? 'No advisory notes - round summaries and warnings land here, never in the error feeds.' : ecState.view === 'model' ? 'No model errors - the project compiles, its replies validate. System errors live on the SYSTEM pill.' : 'No system errors. The project\'s own troubles live on the MODEL pill.'}</div>
         </div>`));
    ecWireScopedSections();
    body.querySelectorAll('[data-ec-copy]').forEach(b => b.addEventListener('click', async () => {
      const e = ecState.view === 'history' ? ecState.history[Number(b.dataset.ecCopy)]
                                        : ecState.entries[Number(b.dataset.ecCopy)];
      if (!e) return;
      try {
        await copyTextRobust(ecFormat(e));
        copyResultToast('clipboard', 'ERROR COPIED', 'Kind, title, time, source and detail - paste it to your AI.');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    }));
    body.querySelectorAll('[data-ec-goto]').forEach(b => b.addEventListener('click', () => {
      const e = ecState.view === 'history' ? ecState.history[Number(b.dataset.ecGoto)]
                                        : ecState.entries[Number(b.dataset.ecGoto)];
      if (!e) return;
      ecGoTo(e);
    }));
    body.querySelectorAll('[data-ec-fix]').forEach(b => b.addEventListener('click', () => {
      const e = ecState.view === 'history' ? ecState.history[Number(b.dataset.ecFix)]
                                        : ecState.entries[Number(b.dataset.ecFix)];
      if (e && typeof e.fixPaste === 'function') {
        try { e.fixPaste(); } catch (err) { toast('PASTE DOOR FAILED', err.message, 'err'); }
      }
    }));
    body.querySelectorAll('[data-ec-dismiss]').forEach(b => b.addEventListener('click', () => {
      const e = ecState.entries[Number(b.dataset.ecDismiss)];
      if (e) { ecToHistory(e); ecState.entries = ecState.entries.filter(x => x !== e); }
      ecSave(); errorCenter.paint();
    }));
    body.querySelectorAll('[data-ec-del]').forEach(b => b.addEventListener('click', () => {
      ecState.history.splice(Number(b.dataset.ecDel), 1);
      ecSave(); errorCenter.paint();
    }));
  }

  function ecGoTo(e) {
    if (typeof e.goto === 'function') {
      try { e.goto(); return; } catch (err) { toast('CANNOT REOPEN', err.message, 'err'); return; }
    }
    const opener = e.surfaceId && DB_TAB_OPENERS ? DB_TAB_OPENERS[e.surfaceId] : null;
    const fn = opener && window[opener];
    if (typeof fn === 'function') {
      try { fn(); return; } catch { /* fall through */ }
    }
    toast('NO DIRECT WAY BACK',
      `This error came from ${e.source || 'a surface the studio cannot reopen by itself'} - open it the usual way.`, 'warn');
  }

  function ecToHistory(e) {
    e.dismissedAt = new Date().toISOString();
    ecState.history.unshift(e);
    if (ecState.history.length > EC_MAX_HISTORY) ecState.history.length = EC_MAX_HISTORY;
  }

  function ecPaintBadge() {
    const pill = document.getElementById('error-center-btn');
    if (!pill) return;
    // ONE COUNT, EVERY SCOPE: runtime ERROR entries (live, this file,
    // split MODEL / SYSTEM) + the library's failing head revisions (ERRS
    // census). (2026.12.23-9) ADVISORIES ARE NOT ERRORS: tone 'warn'
    // rows live in the NOTES feed and never reach this number - "PAGE
    // DONE" is a round finishing, not a fault. The title still breaks
    // the number down by feed, and the notes count rides it too.
    const lib = (typeof ERRS !== 'undefined' && ERRS && ERRS.total > 0) ? ERRS.total : 0;
    const nModel = ecState.entries.filter(e => e.kind === 'model' && e.tone !== 'warn').length;
    const nSystem = ecState.entries.filter(e => e.kind === 'system' && e.tone !== 'warn').length;
    const nNotes = ecState.entries.filter(e => e.tone === 'warn').length;
    const n = nModel + nSystem + lib;
    pill.classList.toggle('hidden', n === 0);
    pill.classList.toggle('flex', n > 0);
    const c = document.getElementById('error-center-count');
    if (c) c.textContent = String(n);
    pill.title = n === 0 && nNotes > 0
      ? `No errors - ${nNotes} advisory note(s) (round summaries, warnings) live on the NOTES feed. Click: the drawer.`
      : n === 0
      ? 'ERRORS — two feeds, one drawer: MODEL (the project\'s own content) and SYSTEM (network, JSON, script faults).'
      : `${n} error(s) — ${nModel} model · ${nSystem} system · ${lib} library`
        + (nNotes ? ` · ${nNotes} note(s) uncounted` : '') + '. Click: both feeds, every fix door.';
    pill.className = pill.className
      .replace(/bg-(red|white)\/\[?\.?[0-9]+\]?/, n > 0 ? 'bg-red-500/15' : 'bg-white/[0.06]')
      .replace(/text-(red|zinc)-[0-9]+/, n > 0 ? 'text-red-200' : 'text-zinc-300')
      .replace(/border-(red|white)\/[0-9]+/, n > 0 ? 'border-red-400/40' : 'border-white/15');
    if (n > 0) pill.classList.add('animate-modal-in');
    else pill.classList.remove('animate-modal-in');
  }

  /* ===================================================================
   * THE PUBLIC API
   * =================================================================== */
  const errorCenter = {
    report(opts) {
      const o = opts || {};
      const surface = ecCurrentSurface();
      const e = {
        id: 'ec' + (++ecState.seq),
        title: String(o.title || 'ERROR').slice(0, 120),
        detail: String(o.detail || '').slice(0, 8000),
        source: String(o.source || surface.label || 'studio').slice(0, 120),
        surfaceId: o.surfaceId || surface.id || '',
        goto: o.goto || null,
        fixPaste: o.fixPaste || null,
        tone: o.tone === 'warn' ? 'warn' : 'err',
        at: new Date().toISOString(),
        atTs: Date.now(),
        // (2026.12.21-2) CLASSIFY AT INSERT. The kind was only set on
        // LOAD (ecLoad) for rows restored from storage, so a fresh
        // in-session row had NO kind: the badge counted it ("5
        // ERRORS") but both drawer tabs showed "0" and the row was
        // invisible in each view - the center looked empty while it
        // held the answer. Every report now carries its kind, with the
        // explicit o.kind winning (the known sites) and the word
        // classifier deciding the rest.
        kind: (o.kind === 'model' || o.kind === 'system')
          ? o.kind
          : ecClassify(o.title, o.detail),
      };
      // One entry per identical title+detail burst: a failing loop can
      // fire the same error twenty times a second - keep ONE and bump it.
      const twin = ecState.entries.find(x =>
        x.title === e.title && x.detail === e.detail && x.source === e.source);
      if (twin) { twin.atTs = e.atTs; twin.at = e.at; twin.count = (twin.count || 1) + 1; }
      else ecState.entries.push(e);
      if (ecState.entries.length > 40) {
        ecToHistory(ecState.entries.shift());
      }
      ecSave();
      errorCenter.paint();
      // (2026.12.23-6, FIX 8) NO AUTO-OPEN. The error surfaces as the
      // toast (whose VIEW chip opens this drawer), the pill counts it,
      // and the drawer itself opens only when asked for.
      return e;
    },
    open() {
      const root = ecDom();
      root.classList.add('ec-open');
      // (2026.12.17-4) the LIBRARY section reads the census - force a
      // fresh one so the drawer never opens on a 12s-old number.
      if (typeof refreshErrorsBadge === 'function') { try { refreshErrorsBadge(true); } catch {} }
      errorCenter.paint();
    },
    minimize() {
      const root = document.getElementById('error-center');
      if (root) root.classList.remove('ec-open');
    },
    toggle() {
      const root = ecDom();
      const opening = !root.classList.contains('ec-open');
      root.classList.toggle('ec-open');
      if (opening && typeof refreshErrorsBadge === 'function') { try { refreshErrorsBadge(true); } catch {} }
      errorCenter.paint();
    },
    paint() { ecPaint(); ecPaintBadge(); },
    get entries() { return ecState.entries; },
    get history() { return ecState.history; },
  };
  window.errorCenter = errorCenter;

  /* ===================================================================
   * TOTAL COVERAGE.
   * 1) toast(..., 'err' | 'warn') - every error/note site, already
   *    written, feeds the center with no per-caller change. Errors land
   *    in the MODEL / SYSTEM feeds and count in the pill; warns land in
   *    the NOTES feed and never do.
   * 2) window error / unhandledrejection - the errors that used to
   *    die in the console.
   * (2026.12.23-6, FIX 8) THE TOAST IS THE DOOR: an err/warn toast is
   *    clickable and carries a right-edge VIEW chip that opens this
   *    drawer - the drawer itself never opens on its own.
   * (2026.12.23-9) THE PILE-UP IS DEAD: the operator's word was "wheres
   *    the feature of the error just showing as a notification and
   *    shouldn't pile up". The SAME error firing N times in a burst is
   *    ONE toast whose counter bumps (and one entry with xN) - not N
   *    toasts stacked on the corner. A fresh message still gets its own
   *    toast; MUTE silences err AND warn toasts.
   * =================================================================== */
  const _ecToast = toast;
  const EC_TOAST_WINDOW = 10000;      // a repeat inside 10s bumps, not spawns
  const ecToastSeen = new Map();      // key -> { el, count, until, bump }
  toast = function (title, detail = '', tone = 'neutral') {
    let entry = null;
    if (tone === 'err') {
      entry = errorCenter.report({ title: title || 'ERROR', detail: detail || '' });
    } else if (tone === 'warn') {
      entry = errorCenter.report({ title: title || 'NOTE', detail: detail || '', tone: 'warn' });
    }
    // MUTE = no per-error AND no per-note toasts. The entry is kept (the
    // drawer + the pill are the record); the toast stays quiet.
    if (entry && ecState.muted && (tone === 'err' || tone === 'warn')) return;
    // (2026.12.23-9) THE COLLAPSE: a repeat of a live toast bumps its
    // counter and restarts its clock instead of stacking a twin.
    if (entry) {
      const key = tone + '\u0001' + String(title || '') + '\u0001' + String(detail || '');
      const now = Date.now();
      const seen = ecToastSeen.get(key);
      if (seen && seen.el && seen.el.isConnected && now < seen.until) {
        seen.count = (seen.count || 1) + 1;
        seen.until = now + EC_TOAST_WINDOW;
        try {
          let chip = seen.el.querySelector('[data-ec-bump]');
          if (!chip) {
            chip = document.createElement('span');
            chip.dataset.ecBump = '1';
            chip.className = 'font-mono text-[8.5px] font-bold px-1.5 py-0.5 rounded-full bg-black/45 border border-white/20 shrink-0';
            seen.el.querySelector('.flex')?.appendChild(chip)
              || seen.el.appendChild(chip);
          }
          chip.textContent = '\u00d7' + seen.count;
          seen.el.title = `the same message fired ${seen.count} times`;
        } catch { /* the bump is a nicety - the entry still counts */ }
        return _ecToast;              // one toast, one counter - never a stack
      }
    }
    const out = _ecToast(title, detail, tone);
    if (entry) {
      // make THE TOAST the second door into the drawer: cursor pointer +
      // a right-edge VIEW chip, and a slot in the repeat registry.
      try {
        const stack = document.getElementById('toast-stack');
        const el = stack && stack.lastElementChild;
        if (el && !el.dataset.ecToast) {
          el.dataset.ecToast = '1';
          el.dataset.tone = tone;
          el.classList.add('ec-toast-click');
          el.insertAdjacentHTML('beforeend',
            '<div class="ec-toast-view">VIEW \u2192</div>');
          el.addEventListener('click', () => errorCenter.open());
        }
        if (el) {
          const key = tone + '\u0001' + String(title || '') + '\u0001' + String(detail || '');
          ecToastSeen.set(key, { el, count: 1,
                                 until: Date.now() + EC_TOAST_WINDOW });
          if (ecToastSeen.size > 40) {   // registry hygiene
            const oldest = ecToastSeen.keys().next().value;
            ecToastSeen.delete(oldest);
          }
        }
      } catch { /* the chip is a nicety - the toast still works */ }
    }
    return out;
  };

  /* (2026.12.20-8, hardened 2026.12.23-9) THIRD-PARTY SCRIPT ERRORS NEVER
   * REACH THE CENTER. The operator's live log carried "SCRIPT ERROR -
   * ReferenceError: chrome is not defined (<anonymous code>:4)" on
   * 2026-12-23: a BROWSER EXTENSION's injected script (anonymous context,
   * extension-only globals), not the studio's. The old filter missed it
   * because the anonymous "filename" was non-empty, so the message was
   * never checked. Now:
   *   - an error from an extension URL (chrome-extension:// etc) is
   *     ignored outright;
   *   - an error whose MESSAGE names an extension-only global (chrome /
   *   browser.runtime / GM_* ...) is ignored WHATEVER its filename -
   *     "<anonymous code>" and "about:blank" with that message are an
   *     injected script, not studio code;
   *   - everything else still reports exactly as before, and
   *     unhandledrejection gets the SAME filter so an extension's stray
   *     promise dies as quietly as its throw. */
  const _ecExtUrlRE = /^(chrome-extension|moz-extension|safari-web-extension|edge-extension):/i;
  const _ecAnonSrcRE = /<anonymous>|about:blank/i;
  const _ecExtGlobalRE = /\bchrome\s+is\s+not\s+defined\b|\bbrowser\s+is\s+not\s+defined\b|\bGM_(?:get|set|add|register|xmlhttpRequest)\b|\bchrome\.runtime\b|\bbrowser\.runtime\b/i;
  function _ecIsThirdPartyScript(ev) {
    const src = String((ev && ev.filename) || '');
    const msg = String((ev && ev.message) || '');
    if (src && (_ecExtUrlRE.test(src) || _ecAnonSrcRE.test(src))) return true;
    if (_ecExtGlobalRE.test(msg)) return true;
    return false;
  }
  window.addEventListener('error', ev => {
    if (!ev || !ev.message) return;
    if (_ecIsThirdPartyScript(ev)) {
      // never a studio fault, never the operator's problem - the console
      // still has it for anyone who wants the trail.
      try { console.info('third-party script error ignored:', ev.message); } catch {}
      return;
    }
    const where = ev.filename ? `${String(ev.filename).split('/').pop()}:${ev.lineno || '?'}` : '';
    errorCenter.report({
      title: 'SCRIPT ERROR',
      detail: `${ev.message}${where ? `\n(${where})` : ''}`,
      source: where || 'page',
    });
  });
  window.addEventListener('unhandledrejection', ev => {
    const r = (ev && ev.reason) || {};
    const msg = String((r && r.message) || r || '');
    const stack = String((r && r.stack) || '');
    if (_ecExtGlobalRE.test(msg) || _ecExtUrlRE.test(stack)) {
      try { console.info('third-party rejection ignored:', msg); } catch {}
      return;
    }
    errorCenter.report({
      title: 'PROMISE REJECTED',
      detail: `${msg}${stack ? '\n' + stack.split('\n').slice(1, 4).join('\n') : ''}`,
      source: 'page',
    });
  });

  /* ===================================================================
   * THE COMMANDS - the palette carries the doors, so the center and
   * its history are reachable the way everything else is.
   * =================================================================== */
  if (typeof commands === 'function') {
    const _ecCommands = commands;
    commands = function () {
      const base = _ecCommands.apply(this, arguments);
      base.push(
        { label: 'ERROR CENTER — every error, kept until dismissed (copy / go to source / paste the fix)', kbd: '', icon: 'bug_report',
          run: () => errorCenter.open() },
        { label: 'CONTROLS — every key and gesture, searchable, scene keys remappable', kbd: '', icon: 'keyboard_command_key',
          run: () => { if (typeof openControls === 'function') openControls(); } },
      );
      return base;
    };
  }

  /* First paint (restored entries from a previous session show up).
   * (2026.12.17-4) ecDom() runs NOW, not on first open: the ONE errors
   * pill has to exist in the header before any error lands, because the
   * library census (71-errors-badge.js) paints it through paint() - a
   * lazily-created pill would leave a failing library invisible until
   * some runtime error happened to create it. The drawer itself stays
   * closed (it only opens with .ec-open). */
  ecDom();
  errorCenter.paint();
