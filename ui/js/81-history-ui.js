/* =====================================================================
 * DesignBridge Studio - 81-history-ui.js
 * THE HEADER'S UNDO / REDO / HISTORY - the journal, visible.
 *
 * "the history system i think should be like for most of the actions,
 *  and maybe add like an undo button somewhere on the ui where theres
 *  still some space." (2026.12.5-2)
 *
 * The journal already rode Ctrl+Z - but a shortcut you cannot SEE is a
 * shortcut you do not know exists. The header's middle strip now carries
 * UNDO and REDO buttons (labelled with the action each would act on, so
 * pressing one is never a guess) and a HISTORY popover that lists the
 * journal itself: everything the studio did that can be walked back -
 * creates, deletes, renames, moves, takes, replaces, resizes, whole
 * pasted rounds - applied and undone rows marked apart.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const HIST = { timer: null };

  /* The three buttons. (2026.12.5-3) They live in the RIGHT cluster of
   * the header - the edit-actions toolbar, #hist-cluster - as one
   * joined segmented pill. They used to sit in the LEFT identity
   * cluster, which was already carrying versions + project + build
   * chips and was crushing the search bar; the right cluster is
   * where an edit action belongs, beside SETTINGS and NEW_ASSET. */
  function histButtonsDom() {
    if (document.getElementById('hist-undo-btn')) return;
    const anchor = document.getElementById('hist-cluster');
    if (!anchor) return;
    anchor.innerHTML = `
      <button class="w-7 h-7 rounded-full hover:bg-white/[0.12] text-zinc-400 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-default flex items-center justify-center tactile-btn"
        id="hist-undo-btn" title="Nothing to undo yet — Ctrl+Z does the same">
        <span class="material-symbols-outlined text-[15px]">undo</span>
      </button>
      <button class="w-7 h-7 rounded-full hover:bg-white/[0.12] text-zinc-400 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-default flex items-center justify-center tactile-btn"
        id="hist-redo-btn" title="Nothing to redo — Ctrl+Y does the same">
        <span class="material-symbols-outlined text-[15px]">redo</span>
      </button>
      <button class="w-7 h-7 rounded-full hover:bg-white/[0.12] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn"
        id="hist-log-btn" title="HISTORY — everything this studio did that can be undone, newest first">
        <span class="material-symbols-outlined text-[15px]">history</span>
      </button>`;
    anchor.querySelector('#hist-undo-btn').addEventListener('click', async () => {
      if (!requireServer()) return;
      await window.CLIPBOARD.undo();
      histRefresh();
    });
    anchor.querySelector('#hist-redo-btn').addEventListener('click', async () => {
      if (!requireServer()) return;
      await window.CLIPBOARD.redo();
      histRefresh();
    });
    anchor.querySelector('#hist-log-btn').addEventListener('click', openHistoryLog);
  }

  /** Read the journal state and paint the buttons. Cheap (one tiny GET),
   *  safe when the server is down. */
  async function histRefresh() {
    histButtonsDom();
    const ub = document.getElementById('hist-undo-btn');
    const rb = document.getElementById('hist-redo-btn');
    if (!ub || !rb || !API.LIVE) return;
    try {
      const r = await apiCall('/api/undo/state', { method: 'GET' }, true);
      const u = r.undo || r || {};
      ub.disabled = !u.canUndo;
      rb.disabled = !u.canRedo;
      ub.title = u.canUndo ? `UNDO: ${u.undoLabel}` : 'Nothing to undo — Ctrl+Z does the same';
      rb.title = u.canRedo ? `REDO: ${u.redoLabel}` : 'Nothing to redo — Ctrl+Y does the same';
      ub.classList.toggle('text-emerald-300', !!u.canUndo);
      rb.classList.toggle('text-sky-300', !!u.canRedo);
    } catch { /* the buttons just stay idle */ }
  }
  window.histRefresh = histRefresh;

  /* ------------------------------------------------------------------ *
   * The popover: the journal, newest first.
   * ------------------------------------------------------------------ */
  /* (2026.12.16-4) One tone per kind - the icon AND the row's left rail
   * take the same hue, so a block of history reads by colour before it is
   * read at all. intake's icon was 'paste', which the loaded Material
   * Symbols set does not ligate - it rendered as the literal text "paste";
   * 'content_paste' is the real glyph name and it renders. */
  const HIST_KIND_META = {
    delete:  { icon: 'delete',  tone: 'text-red-300',     border: 'border-l-red-400/50',     label: 'DELETE' },
    rename:  { icon: 'drive_file_rename_outline', tone: 'text-zinc-300', border: 'border-l-zinc-400/50', label: 'RENAME' },
    move:    { icon: 'drive_file_move', tone: 'text-sky-300', border: 'border-l-sky-400/50', label: 'MOVE' },
    move_folder: { icon: 'folder_move', tone: 'text-sky-300', border: 'border-l-sky-400/50', label: 'MOVE FOLDER' },
    copy:    { icon: 'content_copy', tone: 'text-teal-300', border: 'border-l-teal-400/50', label: 'COPY' },
    create:  { icon: 'add_circle', tone: 'text-emerald-300', border: 'border-l-emerald-400/50', label: 'CREATE' },
    take:    { icon: 'layers', tone: 'text-violet-300', border: 'border-l-violet-400/50', label: 'AI TAKE' },
    replace: { icon: 'find_replace', tone: 'text-amber-300', border: 'border-l-amber-400/50', label: 'REPLACE' },
    resize:  { icon: 'open_in_full', tone: 'text-sky-300', border: 'border-l-sky-400/50', label: 'RESIZE' },
    intake:  { icon: 'content_paste', tone: 'text-fuchsia-300', border: 'border-l-fuchsia-400/50', label: 'INTAKE' },
  };

  /* (2026.12.16-4) THE FILTERS. Kind chips (multi), applied/undone, and a
   * text filter; the choice lives for the session, so opening the log
   * again keeps the view the operator narrowed it to. */
  const HIST_FILTER = { q: '', kinds: null, state: 'all' };

  function histLogDom() {
    let root = document.getElementById('hist-log-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'hist-log-modal';
    root.className = 'hidden fixed inset-0 z-[133] items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="glass-pod-panel w-full max-w-lg max-h-[84vh] rounded-[24px] p-5 flex flex-col gap-3 animate-modal-in relative">
        <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent"></div>
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center text-zinc-100 shrink-0">
              <span class="material-symbols-outlined text-[15px]">history</span>
            </div>
            <div class="min-w-0">
              <h2 class="font-mono text-xs font-bold text-white">HISTORY — WHAT CAN BE UNDONE</h2>
              <p class="font-mono text-[10.5px] text-zinc-400" id="hist-log-sub"></p>
            </div>
          </div>
          <button class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-400 hover:text-white flex items-center justify-center tactile-btn shrink-0" id="hist-log-close">
            <span class="material-symbols-outlined text-[15px]">close</span>
          </button>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap shrink-0" id="hist-filter-row">
          <input id="hist-filter-q" placeholder="filter by name…" spellcheck="false"
            class="w-32 bg-black/50 border border-white/[0.1] rounded-full px-2.5 py-1 font-mono text-[9.5px] text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-white/25"/>
          <div class="flex items-center gap-1 flex-wrap" id="hist-kind-chips"></div>
          <select id="hist-state-pick" class="bg-black/60 border border-white/[0.1] rounded-full px-2 py-1 font-mono text-[9px] text-zinc-200">
            <option value="all">all states</option>
            <option value="applied">applied</option>
            <option value="undone">undone</option>
          </select>
          <span class="font-mono text-[8.5px] text-zinc-600" id="hist-filter-count"></span>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-1" id="hist-log-list"></div>
        <div class="flex items-center gap-2 pt-1.5 border-t border-white/[0.08]">
          <button class="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10px] font-bold text-zinc-100 tactile-btn disabled:opacity-35" id="hist-log-undo">
            <span class="material-symbols-outlined text-[13px]">undo</span><span>UNDO</span>
          </button>
          <button class="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10px] font-bold text-zinc-100 tactile-btn disabled:opacity-35" id="hist-log-redo">
            <span class="material-symbols-outlined text-[13px]">redo</span><span>REDO</span>
          </button>
          <!-- (2026.12.17-4) THE TIMELINE DOOR. "where is the history?
               The timeline, the UI visualization for the timeline, is it
               there?" It is - the TIME tab: the activity calendar, the
               action ledger, this journal's bigger brother. One door
               from the journal to it, so finding one finds the other. -->
          <button class="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/35 font-mono text-[10px] font-bold text-sky-200 tactile-btn" id="hist-log-timeline" title="The TIME tab: the activity calendar (what happened when), the action ledger (every mutation), and the prompt log">
            <span class="material-symbols-outlined text-[13px]">calendar_month</span><span>OPEN THE TIMELINE</span>
          </button>
        </div>
        <div class="font-mono text-[9px] text-zinc-500 leading-snug">
          Every row is one action the studio can walk back - whole pasted rounds included (one Ctrl+Z each). The journal lives as a plain file, workspace/undo.json.</div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) histLogClose(); });
    root.querySelector('#hist-log-close').addEventListener('click', histLogClose);
    // (2026.12.16-4) the filter row: text, kinds (chips), state.
    root.querySelector('#hist-filter-q').addEventListener('input', e => {
      HIST_FILTER.q = e.target.value || '';
      histPaintList();
    });
    root.querySelector('#hist-state-pick').addEventListener('change', e => {
      HIST_FILTER.state = e.target.value || 'all';
      histPaintList();
    });
    root.querySelector('#hist-log-undo').addEventListener('click', async () => {
      if (!requireServer()) return;
      await window.CLIPBOARD.undo();
      histRefresh(); openHistoryLog(true);
    });
    root.querySelector('#hist-log-redo').addEventListener('click', async () => {
      if (!requireServer()) return;
      await window.CLIPBOARD.redo();
      histRefresh(); openHistoryLog(true);
    });
    root.querySelector('#hist-log-timeline').addEventListener('click', () => {
      histLogClose();
      try { switchRightTab('history'); } catch {}
      const cal = document.getElementById('history-calendar');
      if (cal) cal.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) histLogClose();
    });
    return root;
  }

  function histLogClose() {
    const root = document.getElementById('hist-log-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  async function openHistoryLog(keepOpen) {
    if (!keepOpen && !requireServer()) return;
    const root = histLogDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    const list = root.querySelector('#hist-log-list');
    list.innerHTML = '<div class="font-mono text-[10px] text-zinc-500 py-2">reading the journal…</div>';
    let r;
    try {
      r = await apiCall('/api/undo/history', { method: 'GET' }, true);
    } catch (err) {
      list.innerHTML = `<div class="font-mono text-[10px] text-red-300 py-2">could not read the journal: ${escapeHtml(err.message)}</div>`;
      return;
    }
    HIST_ROWS = r.entries || [];
    root.querySelector('#hist-log-sub').textContent =
      `${r.depth || 0} applied · journal keeps the last 50 · ${r.file || 'undo.json'}`;
    root.querySelector('#hist-log-undo').disabled = !r.canUndo;
    root.querySelector('#hist-log-redo').disabled = !r.canRedo;
    histPaintKindChips();
    histPaintList();
  }
  window.openHistoryLog = openHistoryLog;

  /* (2026.12.16-4) THE TIDY JOURNAL. Rows are GROUPED BY DAY (today /
   * yesterday / the date), every row colour-coded by its kind, and the
   * filter row narrows by text, kind and applied/undone. */
  let HIST_ROWS = [];

  function histDayLabel(iso) {
    const day = String(iso || '').slice(0, 10);
    if (!day) return 'earlier';
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const yest = new Date(now.getTime() - 86400000);
    const yDay = `${yest.getFullYear()}-${pad(yest.getMonth() + 1)}-${pad(yest.getDate())}`;
    if (day === today) return 'TODAY';
    if (day === yDay) return 'YESTERDAY';
    return day;
  }

  function histFiltered() {
    const f = HIST_FILTER.q.trim().toLowerCase();
    return HIST_ROWS.filter(e => {
      if (HIST_FILTER.state !== 'all'
          && (e.state || 'applied') !== HIST_FILTER.state) return false;
      if (HIST_FILTER.kinds && !HIST_FILTER.kinds.has(e.kind)) return false;
      if (f && !String(e.label || e.kind || '').toLowerCase().includes(f)) return false;
      return true;
    });
  }

  function histPaintKindChips() {
    const host = document.getElementById('hist-kind-chips');
    if (!host) return;
    const present = [...new Set(HIST_ROWS.map(e => e.kind).filter(Boolean))];
    host.innerHTML = present.map(k => {
      const meta = HIST_KIND_META[k] || { label: k.toUpperCase(), tone: 'text-zinc-300' };
      const on = !HIST_FILTER.kinds || HIST_FILTER.kinds.has(k);
      return `<button data-hist-kind="${escapeHtml(k)}" class="px-2 py-0.5 rounded-full font-mono text-[8.5px] font-bold border tactile-btn ${on ? 'bg-white/[0.12] text-white border-white/25' : 'bg-transparent text-zinc-600 border-white/10'}">${escapeHtml(meta.label || k)}</button>`;
    }).join('');
    host.querySelectorAll('[data-hist-kind]').forEach(b =>
      b.addEventListener('click', () => {
        const k = b.dataset.histKind;
        if (!HIST_FILTER.kinds) {
          // first chip click narrows to everything EXCEPT that kind off -
          // start from all-on so the chips read as toggles
          HIST_FILTER.kinds = new Set([...new Set(HIST_ROWS.map(e => e.kind).filter(Boolean))]);
        }
        if (HIST_FILTER.kinds.has(k)) HIST_FILTER.kinds.delete(k);
        else HIST_FILTER.kinds.add(k);
        if (!HIST_FILTER.kinds.size) HIST_FILTER.kinds = null;
        histPaintKindChips();
        histPaintList();
      }));
  }

  function histPaintList() {
    const root = document.getElementById('hist-log-modal');
    if (!root) return;
    const list = root.querySelector('#hist-log-list');
    const rows = histFiltered();
    const count = root.querySelector('#hist-filter-count');
    if (count) count.textContent = `${rows.length} of ${HIST_ROWS.length}`;
    if (!HIST_ROWS.length) {
      list.innerHTML = `
        <div class="py-6 text-center">
          <span class="material-symbols-outlined text-[22px] text-zinc-600">task_alt</span>
          <div class="font-mono text-[10.5px] text-zinc-400 mt-2">Nothing journaled yet.</div>
          <div class="font-mono text-[9.5px] text-zinc-600 mt-1 leading-snug">Creates, deletes, renames, moves, copies, AI takes, replaces, resizes and whole pasted rounds land here as they happen.</div>
        </div>`;
      return;
    }
    if (!rows.length) {
      list.innerHTML = '<div class="font-mono text-[10px] text-zinc-500 py-6 text-center">nothing matches those filters</div>';
      return;
    }
    // group by day, preserving the journal's order inside each day
    let lastDay = null;
    list.innerHTML = rows.map(e => {
      const meta = HIST_KIND_META[e.kind] || { icon: 'circle', tone: 'text-zinc-400', border: 'border-l-white/20' };
      const day = histDayLabel(e.at);
      const head = day !== lastDay
        ? `<div class="flex items-center gap-2 pt-2 pb-0.5 first:pt-0">
             <span class="font-mono text-[9px] font-bold text-zinc-400 tracking-wider">${escapeHtml(day)}</span>
             <span class="flex-1 h-px bg-white/[0.07]"></span>
           </div>`
        : '';
      lastDay = day;
      return head + `
        <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-white/[0.07] border-l-2 ${meta.border || ''} ${
          e.state === 'applied'
            ? 'bg-white/[0.04]'
            : 'bg-transparent opacity-50'}" ${
          e.isNext ? 'style="box-shadow: inset 0 0 0 1px rgba(52,211,153,.35)"' : ''}>
          <span class="material-symbols-outlined text-[13px] ${meta.tone} shrink-0">${meta.icon}</span>
          <span class="font-mono text-[8px] px-1.5 py-0.5 rounded-full shrink-0 bg-white/[0.05] text-zinc-500 border border-white/10" title="the action's kind">${escapeHtml((meta.label || e.kind || '').slice(0, 12))}</span>
          <span class="font-mono text-[10px] text-zinc-200 truncate flex-1">${escapeHtml(e.label || e.kind)}</span>
          <span class="font-mono text-[8.5px] text-zinc-500 shrink-0">${escapeHtml((e.at || '').slice(11, 16))}</span>
          <span class="font-mono text-[8px] px-1.5 py-0.5 rounded-full shrink-0 ${
            e.state === 'applied'
              ? 'bg-emerald-400/10 text-emerald-300 border border-emerald-400/25'
              : 'bg-white/[0.05] text-zinc-500 border border-white/10'}">${e.state === 'applied' ? 'APPLIED' : 'UNDONE'}</span>
        </div>`;
    }).join('');
  }

  /* Refresh the buttons after every mutation (afterMutation calls this),
   * every time the page regains focus, and on a slow idle timer. */
  (function wireHistoryUi() {
    if (typeof afterMutation === 'function') {
      const _am = afterMutation;
      window.afterMutation = async function (boot, title, detail, tone) {
        try { histRefresh(); } catch {}
        return _am(boot, title, detail, tone);
      };
    } else {
      const t = setInterval(() => {
        if (typeof afterMutation === 'function') {
          clearInterval(t);
          const _am = afterMutation;
          window.afterMutation = async function (boot, title, detail, tone) {
            try { histRefresh(); } catch {}
            return _am(boot, title, detail, tone);
          };
        }
      }, 800);
    }
    document.addEventListener('DOMContentLoaded', histRefresh);
    // Once boot() has painted (and afterMutation is patched), read the real
    // journal state so the buttons never sit on a stale idle label.
    setTimeout(histRefresh, 2600);
    window.addEventListener('focus', histRefresh);
    setInterval(histRefresh, 20000);
  })();
