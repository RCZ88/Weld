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

  /* The three buttons. They live in the header's LEFT cluster, next to
   * VERSIONS - a pinned group that never shrinks and never overflows,
   * which is exactly where a "walk history back" control belongs (the
   * middle strip is the flexible one: on a normal window it clips its
   * overflow by design, which would hide these). */
  function histButtonsDom() {
    if (document.getElementById('hist-undo-btn')) return;
    const anchor = document.getElementById('build-stamp');
    if (!anchor || !anchor.parentElement) return;
    const wrap = document.createElement('div');
    wrap.className = 'flex items-center gap-1 shrink-0 pl-1.5 ml-0.5 border-l border-white/10';
    wrap.innerHTML = `
      <button class="w-7 h-7 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-zinc-400 hover:text-white disabled:opacity-30 disabled:hover:bg-white/[0.05] disabled:cursor-default flex items-center justify-center tactile-btn"
        id="hist-undo-btn" title="Nothing to undo yet — Ctrl+Z does the same">
        <span class="material-symbols-outlined text-[15px]">undo</span>
      </button>
      <button class="w-7 h-7 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-zinc-400 hover:text-white disabled:opacity-30 disabled:hover:bg-white/[0.05] disabled:cursor-default flex items-center justify-center tactile-btn"
        id="hist-redo-btn" title="Nothing to redo — Ctrl+Y does the same">
        <span class="material-symbols-outlined text-[15px]">redo</span>
      </button>
      <button class="w-7 h-7 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center tactile-btn"
        id="hist-log-btn" title="HISTORY — everything this studio did that can be undone, newest first">
        <span class="material-symbols-outlined text-[15px]">history</span>
      </button>`;
    anchor.parentElement.insertBefore(wrap, anchor.nextSibling);
    wrap.querySelector('#hist-undo-btn').addEventListener('click', async () => {
      if (!requireServer()) return;
      await window.CLIPBOARD.undo();
      histRefresh();
    });
    wrap.querySelector('#hist-redo-btn').addEventListener('click', async () => {
      if (!requireServer()) return;
      await window.CLIPBOARD.redo();
      histRefresh();
    });
    wrap.querySelector('#hist-log-btn').addEventListener('click', openHistoryLog);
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
  const HIST_KIND_META = {
    delete:  { icon: 'delete',  tone: 'text-red-300' },
    rename:  { icon: 'drive_file_rename_outline', tone: 'text-zinc-300' },
    move:    { icon: 'drive_file_move', tone: 'text-zinc-300' },
    move_folder: { icon: 'folder_move', tone: 'text-zinc-300' },
    copy:    { icon: 'content_copy', tone: 'text-zinc-300' },
    create:  { icon: 'add_circle', tone: 'text-emerald-300' },
    take:    { icon: 'layers', tone: 'text-sky-300' },
    replace: { icon: 'find_replace', tone: 'text-amber-300' },
    resize:  { icon: 'open_in_full', tone: 'text-sky-300' },
    intake:  { icon: 'paste', tone: 'text-violet-300' },
  };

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
        <div class="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-1" id="hist-log-list"></div>
        <div class="flex items-center gap-2 pt-1.5 border-t border-white/[0.08]">
          <button class="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10px] font-bold text-zinc-100 tactile-btn disabled:opacity-35" id="hist-log-undo">
            <span class="material-symbols-outlined text-[13px]">undo</span><span>UNDO</span>
          </button>
          <button class="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[10px] font-bold text-zinc-100 tactile-btn disabled:opacity-35" id="hist-log-redo">
            <span class="material-symbols-outlined text-[13px]">redo</span><span>REDO</span>
          </button>
        </div>
        <div class="font-mono text-[9px] text-zinc-500 leading-snug">
          Every row is one action the studio can walk back - whole pasted rounds included (one Ctrl+Z each). The journal lives as a plain file, workspace/undo.json.</div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) histLogClose(); });
    root.querySelector('#hist-log-close').addEventListener('click', histLogClose);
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
    const rows = r.entries || [];
    root.querySelector('#hist-log-sub').textContent =
      `${r.depth || 0} applied · journal keeps the last 50 · ${r.file || 'undo.json'}`;
    root.querySelector('#hist-log-undo').disabled = !r.canUndo;
    root.querySelector('#hist-log-redo').disabled = !r.canRedo;
    if (!rows.length) {
      list.innerHTML = `
        <div class="py-6 text-center">
          <span class="material-symbols-outlined text-[22px] text-zinc-600">task_alt</span>
          <div class="font-mono text-[10.5px] text-zinc-400 mt-2">Nothing journaled yet.</div>
          <div class="font-mono text-[9.5px] text-zinc-600 mt-1 leading-snug">Creates, deletes, renames, moves, copies, AI takes, replaces, resizes and whole pasted rounds land here as they happen.</div>
        </div>`;
      return;
    }
    list.innerHTML = rows.map(e => {
      const meta = HIST_KIND_META[e.kind] || { icon: 'circle', tone: 'text-zinc-400' };
      return `
        <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border ${
          e.state === 'applied'
            ? 'bg-white/[0.04] border-white/[0.09]'
            : 'bg-transparent border-white/[0.05] opacity-50'}" ${
          e.isNext ? 'style="box-shadow: inset 0 0 0 1px rgba(52,211,153,.35)"' : ''}>
          <span class="material-symbols-outlined text-[13px] ${meta.tone} shrink-0">${meta.icon}</span>
          <span class="font-mono text-[10px] text-zinc-200 truncate flex-1">${escapeHtml(e.label || e.kind)}</span>
          <span class="font-mono text-[8.5px] text-zinc-500 shrink-0">${escapeHtml((e.at || '').slice(5, 16))}</span>
          <span class="font-mono text-[8px] px-1.5 py-0.5 rounded-full shrink-0 ${
            e.state === 'applied'
              ? 'bg-emerald-400/10 text-emerald-300 border border-emerald-400/25'
              : 'bg-white/[0.05] text-zinc-500 border border-white/10'}">${e.state === 'applied' ? 'APPLIED' : 'UNDONE'}</span>
        </div>`;
    }).join('');
  }
  window.openHistoryLog = openHistoryLog;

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
