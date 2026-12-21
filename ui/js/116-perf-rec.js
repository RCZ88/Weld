/* =====================================================================
 * DesignBridge Studio - 116-perf-rec.js
 * (2026.12.21-1) THE PERFORMANCE RECORDER, as a door.
 *
 * "recording the speed of the render and stuff, like processing,
 * exporting, copying and stuff, we should measure that... toggle a
 * record performance mode where it will capture like an amount of
 * time or so, or like leave it on to test it behind the scenes
 * without time limit... so we can see the speed and the difference
 * between machines maybe."
 *
 * The server already measures ITSELF (every /api/ response: op, ms,
 * bytes, mean/p50/p95 per op - studio/perf.py, POST /api/perf). This
 * file is the browser's half plus the door:
 *
 *   - while a recording is on, this file times every apiCall (the
 *     processing/exporting/copying doors), every stage rebuild (the
 *     render) and samples the viewport fps with its own rAF counter;
 *   - the capture is stamped with the MACHINE it ran on (UA, cores,
 *     deviceMemory, GPU string), so two machines' sessions compare
 *     honestly - that is the whole point of the fingerprint;
 *   - on stop it POSTs the browser half to /api/perf/client, which
 *     joins it to the server's own samples and persists the session
 *     under workspace/perf/;
 *   - the panel lists the kept sessions with their numbers, opens any
 *     one of them as a report (per-op table), and copies a summary for
 *     an AI. FIXED WINDOW (30s / 60s / 5 min) or UNLIMITED background -
 *     both buttons are right here.
 * ===================================================================== */
'use strict';

  const PERF = {
    recording: false,
    startedAt: 0,
    timer: null,
    fpsTimer: null,
    api: [],          // [{op, ms, ok, bytes?}]
    stage: [],        // [{op: 'rebuildStage', ms, asset}]
    fps: [],          // one sample/s
    _rafPrev: 0,
    _frames: 0,
    _accMs: 0,
  };

  function perfFingerprint() {
    const fp = {
      ua: (navigator.userAgent || '').slice(0, 160),
      cores: navigator.hardwareConcurrency || null,
      deviceMemoryGB: navigator.deviceMemory || null,
      platform: navigator.platform || '',
      dpr: window.devicePixelRatio || 1,
    };
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        fp.gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '(masked)';
      }
    } catch { fp.gpu = '(unavailable)'; }
    return fp;
  }

  /* ---- the timing wraps. Installed once; active only while recording,
   * so a recording that is OFF costs one boolean check per call. ---- */
  let _apiWrapped = false;
  function perfWrapApi() {
    if (_apiWrapped) return;
    _apiWrapped = true;
    const orig = window.apiCall;
    window.apiCall = async function (path, options, force) {
      if (!PERF.recording) return orig.call(this, path, options, force);
      const t0 = performance.now();
      try {
        const r = await orig.call(this, path, options, force);
        perfPush(PERF.api, { op: String(path).split('?')[0], ms: +(performance.now() - t0).toFixed(1), ok: true });
        return r;
      } catch (err) {
        perfPush(PERF.api, { op: String(path).split('?')[0], ms: +(performance.now() - t0).toFixed(1), ok: false });
        throw err;
      }
    };
  }

  function perfPush(arr, row) {
    if (arr.length < 8000) arr.push(row);
  }

  let _stageWrapped = false;
  function perfWrapStage() {
    if (_stageWrapped) return;
    _stageWrapped = true;
    const orig = window.rebuildStage;
    if (typeof orig !== 'function') return;
    window.rebuildStage = async function () {
      if (!PERF.recording) return orig.apply(this, arguments);
      const p = getActiveProject ? getActiveProject() : null;
      const t0 = performance.now();
      try { return await orig.apply(this, arguments); }
      finally {
        perfPush(PERF.stage, { op: 'rebuildStage', ms: +(performance.now() - t0).toFixed(1),
                               asset: (p && p.name) || '' });
      }
    };
  }

  function perfFpsSampler(on) {
    if (PERF.fpsTimer) { clearInterval(PERF.fpsTimer); PERF.fpsTimer = null; }
    if (!on) return;
    PERF._frames = 0; PERF._accMs = 0;
    let prev = performance.now();
    const step = (now) => {
      const dt = now - prev; prev = now;
      if (dt > 0 && dt < 500) { PERF._frames++; PERF._accMs += dt; }
      if (PERF.recording) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    PERF.fpsTimer = setInterval(() => {
      if (PERF._accMs > 0) {
        perfPush(PERF.fps, Math.round(PERF._frames * 1000 / PERF._accMs));
        PERF._frames = 0; PERF._accMs = 0;
      }
    }, 1000);
  }

  /* ---- the controls ---- */
  async function perfStart(seconds, label) {
    if (!API.LIVE) { toast('NO SERVER', 'The recorder writes its sessions through the studio server.', 'err'); return; }
    try {
      const r = await apiCall('/api/perf', { method: 'POST', body: JSON.stringify({ action: 'start', seconds: seconds || null, label: label || `browser ${new Date().toLocaleTimeString()}` }) });
      if (!r.ok) { toast('RECORDER', r.error || 'could not start', 'warn'); return; }
    } catch (err) { toast('RECORDER', err.message, 'err'); return; }
    PERF.recording = true;
    PERF.startedAt = Date.now();
    PERF.api = []; PERF.stage = []; PERF.fps = [];
    perfWrapApi(); perfWrapStage(); perfFpsSampler(true);
    if (seconds) {
      const ms = seconds * 1000;
      PERF.timer = setTimeout(() => { perfStop(); toast('RECORDING DONE', `${seconds}s window captured - the report is in the PERFORMANCE panel.`, 'ok'); }, ms);
    }
    toast('RECORDING', seconds ? `${seconds}s window - use the studio normally.` : 'UNLIMITED background capture - stop it from the PERFORMANCE panel.', 'ok');
    perfPaintPanel();
  }

  async function perfStop() {
    if (!PERF.recording) return;
    PERF.recording = false;
    if (PERF.timer) { clearTimeout(PERF.timer); PERF.timer = null; }
    perfFpsSampler(false);
    const wall = +((Date.now() - PERF.startedAt) / 1000).toFixed(1);
    try {
      await apiCall('/api/perf/client', { method: 'POST', body: JSON.stringify({
        label: `browser ${new Date().toLocaleTimeString()}`,
        fingerprint: perfFingerprint(),
        stage: PERF.stage.slice(0, 4000),
        api: PERF.api.slice(0, 4000),
        fps: PERF.fps.slice(0, 4000),
        wallSeconds: wall,
      }) });
    } catch { /* the client half is best-effort; the server half stands alone */ }
    try {
      await apiCall('/api/perf', { method: 'POST', body: JSON.stringify({ action: 'stop' }) });
    } catch { /* the window may have elapsed already */ }
    perfPaintPanel();
  }

  async function perfToggleRec() { PERF.recording ? perfStop() : perfStart(null, 'unlimited'); }

  /* ---- the panel ---- */
  let _perfModal = null;
  function perfClosePanel() { if (_perfModal) { _perfModal.remove(); _perfModal = null; } }

  async function perfOpenPanel() {
    perfClosePanel();
    const veil = document.createElement('div');
    veil.id = 'perf-rec-modal';
    veil.style.cssText = 'position:fixed;inset:0;z-index:405;background:rgba(8,9,12,.72);display:flex;align-items:center;justify-content:center;padding:28px;';
    const card = document.createElement('div');
    card.style.cssText = 'width:min(760px,94vw);max-height:86vh;overflow-y:auto;';
    card.className = 'rounded-3xl bg-[rgba(18,20,26,.97)] border border-white/[0.14] shadow-glass-well backdrop-blur-xl p-5 flex flex-col gap-3';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <div>
          <div class="font-mono text-sm font-bold text-zinc-100">PERFORMANCE RECORDER</div>
          <div class="text-[11px] text-zinc-500">server timings per API op + browser stage/api/fps, machine-fingerprinted</div>
        </div>
        <button id="prf-close" class="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-zinc-400 hover:text-white tactile-btn flex items-center justify-center" title="Close (Esc)">
          <span class="material-symbols-outlined text-[15px]">close</span>
        </button>
      </div>
      <div class="rounded-2xl bg-black/40 border border-white/[0.08] p-3 flex flex-col gap-2.5" id="prf-controls"></div>
      <div class="flex flex-col gap-2" id="prf-sessions"></div>`;
    veil.appendChild(card);
    veil.addEventListener('mousedown', e => { if (e.target === veil) perfClosePanel(); });
    document.body.appendChild(veil);
    _perfModal = veil;
    veil.querySelector('#prf-close').addEventListener('click', perfClosePanel);
    await perfPaintPanel();
  }

  async function perfPaintPanel() {
    if (!_perfModal) return;
    const controls = _perfModal.querySelector('#prf-controls');
    const sess = _perfModal.querySelector('#prf-sessions');
    let status = null;
    try { status = (await apiCall('/api/perf', { method: 'GET' }, true)); } catch {}
    const st = (status && status.status) || { active: false };
    controls.innerHTML = `
      <div class="flex items-center gap-2 flex-wrap">
        <span class="w-2 h-2 rounded-full ${st.active ? 'bg-red-400 animate-tech-pulse' : 'bg-zinc-600'}"></span>
        <span class="font-mono text-[11px] font-semibold text-zinc-200">${st.active ? `RECORDING - ${st.mode || ''} - ${st.samples || 0} server sample(s)${st.expiresInSeconds != null ? ` - ${st.expiresInSeconds}s left` : ' - no limit'}` : 'NOT RECORDING'}</span>
        <span class="flex-1"></span>
        <button data-prf="30" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn">30s</button>
        <button data-prf="60" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn">60s</button>
        <button data-prf="300" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn">5 MIN</button>
        <button data-prf="unl" class="px-2.5 py-1 rounded-full ${st.active ? 'bg-red-400/15 border border-red-400/40 text-red-200 hover:bg-red-400/25' : 'bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-zinc-200'} font-mono text-[10.5px] font-semibold tactile-btn">${st.active ? 'STOP' : 'UNLIMITED'}</button>
        <button data-prf="refresh" class="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-zinc-400 hover:text-white tactile-btn flex items-center justify-center" title="Refresh">
          <span class="material-symbols-outlined text-[14px]">refresh</span>
        </button>
      </div>
      <div class="font-mono text-[10px] text-zinc-500 leading-relaxed">
        Every /api/ response is timed server-side (op, ms, bytes -> mean/p50/p95 per op). While a
        recording is on, this browser also times its apiCalls, its stage rebuilds and samples fps,
        then joins its half to the session on stop. Sessions persist in workspace/perf/ with both
        machine fingerprints, so two machines can be compared number for number.
      </div>`;
    controls.querySelectorAll('[data-prf]').forEach(b => b.addEventListener('click', () => {
      const v = b.dataset.prf;
      if (v === 'refresh') { perfPaintPanel(); return; }
      if (v === 'unl') { perfToggleRec(); return; }
      perfStart(parseInt(v, 10) || 30, `${v}s window`);
    }));
    const rows = (status && status.sessions) || [];
    sess.innerHTML = rows.length
      ? rows.map(s => `
        <div class="rounded-2xl bg-black/40 border border-white/[0.08] p-3 flex items-center gap-3 flex-wrap" data-file="${s.file}">
          <div class="min-w-0 flex-1">
            <div class="font-mono text-[11px] text-zinc-200 font-semibold truncate">${s.label || '(unlabelled)'} <span class="text-zinc-500 font-normal">· ${s.mode || ''} · ${s.startedAt || ''}</span></div>
            <div class="font-mono text-[10px] text-zinc-500">${(s.wallSeconds || 0)}s · ${(s.requests != null ? s.requests + ' req' : '')} ${s.requests != null ? `· ${(s.totalMs != null ? s.totalMs + ' ms total' : '')}` : ''}</div>
          </div>
          <button data-open="${s.file}" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn">REPORT</button>
        </div>`).join('')
      : `<div class="font-mono text-[11px] text-zinc-500">No sessions yet - record one.</div>`;
    sess.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => perfOpenReport(b.dataset.open)));
  }

  async function perfOpenReport(fname) {
    let r = null;
    try { r = await apiCall(`/api/perf?file=${encodeURIComponent(fname)}`, { method: 'GET' }, true); } catch {}
    const s = r && r.session;
    if (!s) { toast('REPORT', 'that session could not be read', 'warn'); return; }
    const sum = s.summary || {};
    const fp = (s.client && s.client.fingerprint) || {};
    const win = window.open('', '_blank');
    if (!win) { toast('POPUP BLOCKED', 'Allow the popup to see the perf report.', 'warn'); return; }
    const ops = (sum.ops || []).map(o => `<tr>
        <td class="px-2 py-1 font-mono text-[11px] text-zinc-200">${o.op}</td>
        <td class="px-2 py-1 text-right font-mono text-[11px] text-zinc-400">${o.calls}</td>
        <td class="px-2 py-1 text-right font-mono text-[11px] text-zinc-400">${o.totalMs}</td>
        <td class="px-2 py-1 text-right font-mono text-[11px] text-zinc-300">${o.p50Ms}</td>
        <td class="px-2 py-1 text-right font-mono text-[11px] text-amber-300">${o.p95Ms}</td>
        <td class="px-2 py-1 text-right font-mono text-[11px] text-red-300">${o.maxMs}</td>
        <td class="px-2 py-1 text-right font-mono text-[11px] text-zinc-500">${o.bytes ? Math.round(o.bytes / 1024) + ' KB' : ''}</td>
      </tr>`).join('');
    win.document.write(`<!doctype html><html><head><title>perf ${s.startedAt || ''}</title>
      <style>body{background:#12141a;color:#e4e4e7;font-family:ui-monospace,monospace;padding:24px}
      h1{font-size:15px}h2{font-size:12px;color:#a1a1aa;margin:18px 0 6px}
      table{border-collapse:collapse}td{border-bottom:1px solid #27272a}
      .fp{color:#71717a;font-size:11px;line-height:1.7}</style></head><body>
      <h1>PERFORMANCE SESSION - ${s.label || ''} - ${s.startedAt || ''}</h1>
      <div class="fp">SERVER: ${JSON.stringify(s.machine || {})}<br>
      BROWSER: ua=${fp.ua || '?'} · cores=${fp.cores || '?'} · mem=${fp.deviceMemoryGB || '?'} GB · gpu=${fp.gpu || '?'} · dpr=${fp.dpr || '?'}</div>
      <h2>per-op timings (server, ms)</h2>
      <table><tr><td align="left">op</td><td>calls</td><td>total</td><td>p50</td><td>p95</td><td>max</td><td>bytes</td></tr>${ops}</table>
      ${sum.client ? `<h2>browser: ${(sum.client.stageOpens || 0)} stage open(s) mean ${sum.client.stageMeanMs ?? '?'} ms · ${(sum.client.apiCalls || 0)} api call(s) mean ${sum.client.apiMeanMs ?? '?'} ms · fps mean ${sum.client.fpsMean ?? '?'} min ${sum.client.fpsMin ?? '?'}</h2>` : ''}
      <h2>slowest single calls</h2>
      ${(sum.slowest || []).map(x => `<div>${x.ms} ms - ${x.op}</div>`).join('')}
      </body></html>`);
    win.document.close();
  }

  window.PERFREC = { open: perfOpenPanel, start: perfStart, stop: perfStop, toggle: perfToggleRec, status: () => ({ ...PERF }) };

  const _prfKey = e => {
    if (e.key === 'Escape' && _perfModal) { perfClosePanel(); return true; }
    return false;
  };
  window.addEventListener('keydown', _prfKey);

  function wirePerfButton() {
    const b = document.getElementById('hw-perf-btn');
    if (b && !b.dataset.wired) {
      b.dataset.wired = '1';
      b.addEventListener('click', perfOpenPanel);
    }
  }
  window.__wirePerfButton = wirePerfButton;
  wirePerfButton();   // static HTML buttons exist - wire at load
