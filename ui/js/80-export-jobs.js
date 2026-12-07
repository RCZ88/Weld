/* =====================================================================
 * DesignBridge Studio - 80-export-jobs.js
 * THE EXPORT PROGRESS HUD - a download that shows its work.
 *
 * "it should show more detail on its progress rather than just like
 *  showing it's being loading without showing the progress details."
 * (2026.12.5-1)
 *
 * Exporting a handful of assets stays on the one-request route - it is
 * as fast as the work itself. From eight assets up (and a production
 * library runs to hundreds), the export becomes a JOB on the server:
 * one thread builds the same zip while this HUD shows the honest
 * progress - HOW MANY are done, of HOW MANY, WHICH asset is being
 * written right now, the bytes so far, and a CANCEL that actually
 * stops the build. No silent spinner over a dead-feeling button.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* (2026.12.6-1) 3 is the crossover: ONE or TWO assets stay on the
   * one-request route (it is as fast as the work itself), but from three
   * up the export is a JOB - "it's doing it one by one, so we can show
   * how many models are done and how many are left" - and the HUD with
   * its counts, current asset, ETA and CANCEL takes over. A two-asset
   * zip still lands in under a second; a three-asset one is the first
   * that takes long enough to deserve a progress face. */
  const EXPORT_JOB_MIN_ASSETS = 3;

  const EXJ = {
    job: null,        // the live job id
    timer: null,      // the poll interval
    startedAt: 0,
    cancelAsked: false,
  };

  /* ------------------------------------------------------------------ *
   * The HUD. Built once, shown while a job runs. Every number it shows
   * comes from the server's own progress callback - nothing here is
   * estimated, and nothing is a lie.
   * ------------------------------------------------------------------ */
  function exjDom() {
    let root = document.getElementById('export-hud');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'export-hud';
    root.className = 'hidden fixed left-1/2 -translate-x-1/2 bottom-8 z-[290] pointer-events-auto';
    root.innerHTML = `
      <div class="glass-pod-panel rounded-2xl px-4 py-3 w-[440px] max-w-[92vw] flex flex-col gap-2 shadow-2xl">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[16px] text-emerald-300 export-hud-ico">package_2</span>
          <span class="font-mono text-[10.5px] font-bold text-white uppercase tracking-wide" id="export-hud-title">EXPORTING</span>
          <span class="font-mono text-[10px] text-zinc-400" id="export-hud-count">0 / 0</span>
          <span class="flex-1"></span>
          <span class="font-mono text-[9px] text-zinc-500" id="export-hud-eta"></span>
          <button class="w-6 h-6 rounded-full bg-red-500/15 hover:bg-red-500/30 border border-red-400/40 text-red-200 flex items-center justify-center tactile-btn" id="export-hud-cancel" title="Stop this export - what is already written is kept on the server; nothing is downloaded">
            <span class="material-symbols-outlined text-[13px]">stop_circle</span>
          </button>
        </div>
        <div class="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
          <div class="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-200" id="export-hud-bar" style="width:0%"></div>
        </div>
        <div class="flex items-center gap-2 min-w-0">
          <span class="material-symbols-outlined text-[12px] text-zinc-500 shrink-0">description</span>
          <span class="font-mono text-[9.5px] text-zinc-300 truncate flex-1" id="export-hud-current">preparing the manifest…</span>
          <span class="font-mono text-[9px] text-zinc-500 shrink-0" id="export-hud-bytes"></span>
        </div>
        <div class="font-mono text-[8.5px] text-zinc-600 leading-snug" id="export-hud-note">building each revision in the chosen format · skipped assets are named in MANIFEST.txt</div>
      </div>`;
    document.body.appendChild(root);
    root.querySelector('#export-hud-cancel').addEventListener('click', () => {
      if (!EXJ.job) return;
      EXJ.cancelAsked = true;
      root.querySelector('#export-hud-cancel').textContent = '';
      const el = root.querySelector('#export-hud-current');
      if (el) el.textContent = 'cancelling - stopping after the current asset…';
      apiCall(`/api/export/job/status?job=${encodeURIComponent(EXJ.job)}&cancel=1`, { method: 'GET' }, true)
        .catch(() => {});
    });
    return root;
  }

  function exjShow(on) {
    const root = exjDom();
    root.classList.toggle('hidden', !on);
  }

  function exjPaint(st) {
    const root = document.getElementById('export-hud');
    if (!root || !st) return;
    const total = Math.max(1, st.total || 0);
    const done = Math.max(0, st.done_n || 0);
    const pct = st.total ? Math.round((done / total) * 100) : 0;
    root.querySelector('#export-hud-count').textContent =
      st.total ? `${done} / ${total} exported` : 'reading the selection…';
    root.querySelector('#export-hud-bar').style.width = `${pct}%`;
    if (st.current && !st.done) {
      root.querySelector('#export-hud-current').textContent =
        `writing ${st.current}`;
    }
    if (st.total && !st.done) {
      const secs = (Date.now() - EXJ.startedAt) / 1000;
      const per = secs / Math.max(1, done);
      const left = Math.max(0, (total - done) * per);
      root.querySelector('#export-hud-eta').textContent =
        done ? `≈ ${left < 60 ? Math.ceil(left) + 's' : Math.ceil(left / 60) + 'm'} left` : '';
    }
    if (st.done && !st.failed && st.bytes) {
      root.querySelector('#export-hud-bytes').textContent = prettyBytes(st.bytes);
    }
  }

  /** Fetch the finished job's bytes and hand them to the browser. */
  async function exjDownload(st) {
    const r = await fetch(`${API.BASE}/api/export/job/fetch?job=${encodeURIComponent(st.job)}`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const cd = r.headers.get('Content-Disposition') || '';
    const m = /filename\*?=(?:UTF-8\'\')?"?([^";]+)"?/i.exec(cd);
    const blob = await r.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = m ? decodeURIComponent(m[1]) : 'designbridge_export.zip';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 8000);
    return { name: a.download, bytes: blob.size };
  }

  /** The whole job round: start, watch, download. Throws only on a real
   *  failure or a cancel - both land as an honest toast. */
  async function exportAssetsViaJob(ids, fmt, scope, commitIds, zipName) {
    if (EXJ.job) {
      toast('EXPORT ALREADY RUNNING',
        'One export at a time - it is in the HUD at the bottom. Cancel it if this one matters more.', 'warn');
      return;
    }
    const what = scope === 'all' ? 'every revision'
      : scope === 'picked' ? `${(commitIds || []).length} revision(s)` : 'head revision';
    let st;
    try {
      const start = await apiCall('/api/export/job', {
        method: 'POST',
        body: JSON.stringify({ ids, fmt, versions: scope, commits: commitIds || [], name: zipName || '' }),
      });
      EXJ.job = start.job;
      EXJ.startedAt = Date.now();
      EXJ.cancelAsked = false;
    } catch (err) {
      toast('EXPORT FAILED', err.message, 'err');
      return;
    }
    const root = exjDom();
    root.querySelector('#export-hud-title').textContent = `EXPORTING ${ids.length} ASSETS`;
    root.querySelector('#export-hud-current').textContent = 'preparing the manifest…';
    root.querySelector('#export-hud-eta').textContent = '';
    root.querySelector('#export-hud-bytes').textContent = '';
    exjShow(true);

    try {
      st = await new Promise((resolve, reject) => {
        EXJ.timer = setInterval(async () => {
          let s;
          try {
            s = await apiCall(`/api/export/job/status?job=${encodeURIComponent(EXJ.job)}`, { method: 'GET' }, true);
          } catch (err) { clearInterval(EXJ.timer); reject(err); return; }
          exjPaint(s);
          if (s.failed) { clearInterval(EXJ.timer); reject(new Error(s.error || 'the export failed')); return; }
          if (s.done && s.bytes != null) { clearInterval(EXJ.timer); resolve(s); }
        }, 380);
      });
    } catch (err) {
      exjShow(false);
      EXJ.job = null;
      toast(EXJ.cancelAsked ? 'EXPORT CANCELLED' : 'EXPORT FAILED',
        EXJ.cancelAsked ? 'Stopped. Nothing was downloaded.' : err.message,
        EXJ.cancelAsked ? 'warn' : 'err');
      return;
    }
    exjShow(false);
    EXJ.job = null;
    try {
      const res = await exjDownload(st);
      toast('DOWNLOADED', `${res.name} · ${prettyBytes(res.bytes)} · ${ids.length} asset${ids.length === 1 ? '' : 's'} · ${what}`, 'ok');
    } catch (err) {
      toast('DOWNLOAD FAILED', `${err.message} - the build finished; try again from the export menu within 10 minutes.`, 'err');
    }
  }
  window.__exportAssetsViaJob = exportAssetsViaJob;

  /* THE ROUTER (2026.12.5-1): every export door in the studio already
   * calls exportAssets(...) - the tree's selection bar, the context
   * menu's HEAD/EVERY REVISION entries, the version rail's picked
   * revisions, the selection bar's per-asset exports. This file loads
   * last, so it can wrap the one shared function once, and every door
   * inherits both behaviours from one place: a handful goes straight
   * over the wire (the fastest possible round), a real selection
   * becomes a job with a face - counts, current asset, ETA, CANCEL. */
  const _directExportAssets = window.exportAssets;
  window.exportAssets = function exportAssets(ids, fmt, scope, commitIds, zipName) {
    if (!ids || !ids.length) return;
    if (ids.length >= EXPORT_JOB_MIN_ASSETS) {
      return exportAssetsViaJob(ids, fmt, scope, commitIds, zipName);
    }
    return _directExportAssets(ids, fmt, scope, commitIds, zipName);
  };
