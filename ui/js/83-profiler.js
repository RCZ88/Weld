/* =====================================================================
 * DesignBridge Studio - 83-profiler.js
 * THE PROFILER - where the RAM and the CPU actually go.
 *
 * "can we make so that we have the profiler for the website's RAM usage
 *  because it's really using so much RAM and so much CPU that it lags
 *  really badly... it keeps on freezing." (2026.12.6-1)
 *
 * The hardware buffer card answers "what are the numbers?". The profiler
 * answers the harder half of the question: what are the numbers DOING?
 *
 *   - HEAP HISTORY, drawn as a live sparkline (sampled every second for
 *     the last two minutes) - a leak reads as a ramp, a healthy session
 *     as sawteeth, and the number under it is the same
 *     performance.memory the browser reports.
 *   - LONG TASKS, from the PerformanceObserver: every time the main
 *     thread stalls over 50ms the freeze shows up here with its cost -
 *     "it keeps freezing" becomes a list of causes, not a feeling.
 *   - EVENT-LOOP LAG: the honest cheap CPU proxy. A 250ms timer drifts
 *     by however long the loop was busy; the median and worst say how
 *     the page FEELS without waiting for a freeze.
 *   - RENDER QUALITY: the pixel-ratio cap, because a 4K screen at
 *     devicePixelRatio 2 shades 4x the pixels for no visual gain on a
 *     voxel stage. One dial, applied immediately, remembered.
 *   - IDLE THROTTLE: the loop's own report - a still stage at ~10fps is
 *     DELIBERATE, and the badge says so in green.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const PROF = (() => {
    /* ---- heap history: one sample a second, two minutes of ramp ------- */
    const HEAP_SAMPLES = 120;
    let heapHist = [];
    let longTasks = [];          // [{ms, at}] newest last, capped at 12
    let lagSamples = [];         // event-loop drift, rolling 40
    let timer = null;
    let obs = null;
    let lagTimer = 0;
    let lagDue = 0;
    let open = false;

    function heapNow() {
      const m = performance.memory;
      return m ? { used: m.usedJSHeapSize, cap: m.jsHeapSizeLimit || 0 } : null;
    }

    function sample() {
      const h = heapNow();
      if (h) {
        heapHist.push(h.used);
        if (heapHist.length > HEAP_SAMPLES) heapHist.shift();
      }
      if (open) paintLive();
    }

    /* ---- long tasks: the freezes, measured --------------------------- */
    function watchLongTasks() {
      if (obs || typeof PerformanceObserver === 'undefined') return;
      try {
        obs = new PerformanceObserver(list => {
          list.getEntries().forEach(e => {
            longTasks.push({ ms: Math.round(e.duration), at: Date.now() });
            if (longTasks.length > 40) longTasks.shift();
            if (open) paintLive();
          });
        });
        obs.observe({ entryTypes: ['longtask'] });
      } catch { obs = null; }   // not every browser lets us watch
    }

    /* ---- event-loop lag: the poor man's CPU meter -------------------- */
    function watchLag() {
      lagDue = performance.now() + 250;
      if (lagTimer) clearInterval(lagTimer);
      lagTimer = setInterval(() => {
        const now = performance.now();
        const drift = now - lagDue;
        lagSamples.push(Math.max(0, Math.round(drift)));
        if (lagSamples.length > 40) lagSamples.shift();
        lagDue = now + 250;
      }, 250);
    }

    function fmtBytes(n) {
      if (!isFinite(n) || n <= 0) return '0 MB';
      if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
      if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
      return (n / 1024).toFixed(0) + ' KB';
    }

    function median(arr) {
      if (!arr.length) return 0;
      const s = arr.slice().sort((a, b) => a - b);
      return s[Math.floor(s.length / 2)];
    }

    /* ---- the sparkline: heap history as a filled area ----------------- */
    function sparkline(w, h) {
      if (heapHist.length < 2) return '';
      const max = Math.max(...heapHist, 1);
      const pts = heapHist.map((v, i) =>
        `${(i / (heapHist.length - 1)) * w},${h - (v / max) * (h - 4) - 2}`);
      const area = `M0,${h} L${pts.join(' L')} L${w},${h} Z`;
      return `<svg viewBox="0 0 ${w} ${h}" class="w-full h-[54px]" preserveAspectRatio="none">
        <defs><linearGradient id="prof-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#34d399" stop-opacity=".45"/>
          <stop offset="1" stop-color="#34d399" stop-opacity="0"/>
        </linearGradient></defs>
        <path d="${area}" fill="url(#prof-g)"/>
        <path d="M${pts.join(' L')}" fill="none" stroke="#34d399" stroke-width="1.5"/>
      </svg>`;
    }

    /* ---- DOM ---------------------------------------------------------- */
    function dom() {
      let root = document.getElementById('profiler-modal');
      if (root) return root;
      root = document.createElement('div');
      root.id = 'profiler-modal';
      root.className = 'fixed inset-0 z-[120] hidden items-center justify-center p-6';
      root.innerHTML = `
        <div class="absolute inset-0 bg-black/60" data-prof-close="1"></div>
        <div class="relative glass-pod-panel rounded-[24px] w-[460px] max-w-[94vw] max-h-[86vh] overflow-y-auto p-5 flex flex-col gap-3.5 shadow-2xl">
          <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/35 to-transparent"></div>
          <div class="flex items-center gap-2.5">
            <span class="w-8 h-8 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-zinc-100 shrink-0">
              <span class="material-symbols-outlined text-[17px]">monitoring</span>
            </span>
            <div class="min-w-0">
              <h2 class="font-mono text-xs font-bold text-white tracking-wide">THE PROFILER</h2>
              <p class="font-mono text-[9.5px] text-zinc-500 tracking-wider">RAM · CPU · FREEZES — MEASURED LIVE</p>
            </div>
            <div class="flex-1"></div>
            <button class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white tactile-btn shrink-0" data-prof-close="1" title="Close (Esc)">
              <span class="material-symbols-outlined text-[15px]">close</span>
            </button>
          </div>

          <div class="flex flex-col gap-1.5 p-3 rounded-2xl bg-black/50 border border-white/[0.08]">
            <div class="flex items-baseline gap-2">
              <span class="font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider">JS heap</span>
              <span class="font-mono text-[9px] text-zinc-600" id="prof-heap-note">sampled every second · 2 min window</span>
              <span class="flex-1"></span>
              <span class="font-mono text-[13px] font-bold text-emerald-300" id="prof-heap-now">—</span>
              <span class="font-mono text-[9.5px] text-zinc-500" id="prof-heap-cap">/ —</span>
            </div>
            <div id="prof-spark"></div>
            <div class="flex items-center justify-between font-mono text-[9px] text-zinc-600">
              <span id="prof-heap-low">— min</span>
              <span id="prof-heap-trend"></span>
              <span id="prof-heap-high">— max</span>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-1.5">
            <div class="p-2 rounded-xl bg-white/[0.04] border border-white/[0.07] flex flex-col gap-0.5">
              <span class="font-mono text-[8.5px] text-zinc-500 uppercase tracking-wider">Loop lag med</span>
              <span class="font-mono text-[12px] font-semibold text-zinc-100" id="prof-lag-med">— ms</span>
              <span class="font-mono text-[8px] text-zinc-600">250ms timer drift</span>
            </div>
            <div class="p-2 rounded-xl bg-white/[0.04] border border-white/[0.07] flex flex-col gap-0.5">
              <span class="font-mono text-[8.5px] text-zinc-500 uppercase tracking-wider">Loop lag worst</span>
              <span class="font-mono text-[12px] font-semibold text-zinc-100" id="prof-lag-worst">— ms</span>
              <span class="font-mono text-[8px] text-zinc-600">how the page feels</span>
            </div>
            <div class="p-2 rounded-xl bg-white/[0.04] border border-white/[0.07] flex flex-col gap-0.5">
              <span class="font-mono text-[8.5px] text-zinc-500 uppercase tracking-wider">Freezes &gt;50ms</span>
              <span class="font-mono text-[12px] font-semibold text-zinc-100" id="prof-lt-count">0</span>
              <span class="font-mono text-[8px] text-zinc-600" id="prof-lt-worst">worst —</span>
            </div>
          </div>

          <div class="p-3 rounded-2xl bg-black/50 border border-white/[0.08] flex flex-col gap-2">
            <div class="font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider">Render quality</div>
            <div class="flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[13px] text-zinc-500 shrink-0">density_small</span>
              <span class="font-mono text-[9.5px] text-zinc-400 flex-1">Pixel ratio cap — lower is cheaper; a voxel stage looks the same at 1.25</span>
              <span class="font-mono text-[10px] text-zinc-300" id="prof-scale-now">—</span>
            </div>
            <div class="grid grid-cols-4 gap-1" id="prof-scale-row">
              <button data-prof-scale="1" class="px-1 py-1 rounded-lg font-mono text-[10px] font-semibold border tactile-btn">1×</button>
              <button data-prof-scale="1.25" class="px-1 py-1 rounded-lg font-mono text-[10px] font-semibold border tactile-btn">1.25×</button>
              <button data-prof-scale="1.5" class="px-1 py-1 rounded-lg font-mono text-[10px] font-semibold border tactile-btn">1.5×</button>
              <button data-prof-scale="2" class="px-1 py-1 rounded-lg font-mono text-[10px] font-semibold border tactile-btn">FULL</button>
            </div>
            <div class="flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[13px] text-zinc-500 shrink-0">bolt</span>
              <span class="font-mono text-[9.5px] text-zinc-400 flex-1">Idle throttle — a still stage renders at ~10fps on purpose</span>
              <span class="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full border" id="prof-idle-badge">—</span>
            </div>
          </div>

          <div class="p-3 rounded-2xl bg-black/50 border border-white/[0.08] flex flex-col gap-1.5">
            <div class="flex items-center justify-between">
              <span class="font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider">Freeze log</span>
              <span class="font-mono text-[8.5px] text-zinc-600">every main-thread stall over 50ms, this session</span>
            </div>
            <div class="flex flex-col gap-0.5 max-h-[110px] overflow-y-auto font-mono text-[9.5px]" id="prof-lt-log">
              <div class="text-zinc-600 px-1 py-1.5">No long task has fired yet — the loop is clean.</div>
            </div>
          </div>

          <div class="font-mono text-[8.5px] text-zinc-600 leading-relaxed">
            The heap meter is Chrome-family only (performance.memory); the loop lag and
            freeze log work everywhere. A heap that only ever climbs, over minutes, is a
            leak worth reporting; sawteeth are the garbage collector doing its job.
          </div>
        </div>`;
      document.body.appendChild(root);
      root.querySelectorAll('[data-prof-close]').forEach(el =>
        el.addEventListener('click', () => close()));
      root.querySelectorAll('[data-prof-scale]').forEach(b =>
        b.addEventListener('click', () => {
          const v = +b.dataset.profScale;
          if (window.__setRenderScale) window.__setRenderScale(v);
          try { syncSettings({ renderScale: v }); } catch {}
          paintQuality();
          toast('RENDER QUALITY SET', `Pixel ratio capped at ${v}× — the viewport re-rendered at the new quality.`, 'ok');
        }));
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && open) close();
      });
      return root;
    }

    function paintQuality() {
      const now = document.getElementById('prof-scale-now');
      if (now && window.__renderScaleCap) now.textContent = window.__renderScaleCap() + '×';
      document.querySelectorAll('[data-prof-scale]').forEach(b => {
        const on = window.__renderScaleCap && +b.dataset.profScale === +window.__renderScaleCap();
        b.className = 'px-1 py-1 rounded-lg font-mono text-[10px] font-semibold border tactile-btn '
          + (on ? 'bg-white text-zinc-950 border-white'
                : 'bg-white/[0.05] text-zinc-300 border-white/10 hover:bg-white/[0.12]');
      });
      const badge = document.getElementById('prof-idle-badge');
      if (badge) {
        const idle = !!window.__stageIdle;
        badge.textContent = idle ? 'IDLE · 10fps' : 'FULL RATE';
        badge.className = 'font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full border '
          + (idle ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/30'
                  : 'bg-white/[0.06] text-zinc-300 border-white/10');
      }
    }

    function paintLive() {
      const root = document.getElementById('profiler-modal');
      if (!root || !open) return;
      const h = heapNow();
      if (h) {
        document.getElementById('prof-heap-now').textContent = fmtBytes(h.used);
        document.getElementById('prof-heap-cap').textContent = '/ ' + fmtBytes(h.cap);
        const spark = document.getElementById('prof-spark');
        if (spark) spark.innerHTML = sparkline(240, 54);
        if (heapHist.length) {
          document.getElementById('prof-heap-low').textContent = fmtBytes(Math.min(...heapHist)) + ' min';
          document.getElementById('prof-heap-high').textContent = fmtBytes(Math.max(...heapHist)) + ' max';
          // The trend over the window: climbing, falling or flat.
          const first = heapHist.slice(0, Math.max(1, Math.floor(heapHist.length / 4)))
            .reduce((a, b) => a + b, 0);
          const last = heapHist.slice(-Math.max(1, Math.floor(heapHist.length / 4)))
            .reduce((a, b) => a + b, 0);
          const d = (last - first) / Math.max(1, first);
          const t = document.getElementById('prof-heap-trend');
          t.textContent = (Math.abs(d) < 0.02 ? 'flat' : (d > 0 ? '▲ +' : '▼ ') )
            + (Math.abs(d) < 0.02 ? '' : (d * 100).toFixed(0) + '% over the window');
          t.className = 'font-mono text-[9px] ' + (d > 0.08 ? 'text-amber-300' : 'text-zinc-600');
        }
      } else {
        document.getElementById('prof-heap-now').textContent = 'n/a in this browser';
      }
      document.getElementById('prof-lag-med').textContent = median(lagSamples) + ' ms';
      document.getElementById('prof-lag-worst').textContent = (lagSamples.length ? Math.max(...lagSamples) : 0) + ' ms';
      document.getElementById('prof-lt-count').textContent = String(longTasks.length);
      document.getElementById('prof-lt-worst').textContent = longTasks.length
        ? 'worst ' + Math.max(...longTasks.map(t => t.ms)) + 'ms' : 'worst —';
      const log = document.getElementById('prof-lt-log');
      if (log) {
        const rows = longTasks.slice(-10).reverse();
        log.innerHTML = rows.length
          ? rows.map(t => `<div class="flex items-center gap-2 px-1 py-0.5 rounded bg-white/[0.03]">
              <span class="w-1 h-1 rounded-full ${t.ms > 200 ? 'bg-red-400' : 'bg-amber-300'} shrink-0"></span>
              <span class="text-zinc-300 w-14 shrink-0">${t.ms} ms</span>
              <span class="text-zinc-600">${new Date(t.at).toLocaleTimeString()}</span>
            </div>`).join('')
          : '<div class="text-zinc-600 px-1 py-1.5">No long task has fired yet — the loop is clean.</div>';
      }
      paintQuality();
    }

    function openProfiler() {
      const root = dom();
      root.classList.remove('hidden');
      root.classList.add('flex');
      open = true;
      // While the operator is watching, the loop runs full rate and the
      // samples stay fresh - a profiler that throttles itself lies.
      window.__profFullRate = true;
      if (!timer) timer = setInterval(sample, 1000);
      watchLongTasks();
      watchLag();
      sample();
      paintLive();
    }

    function close() {
      const root = document.getElementById('profiler-modal');
      if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
      open = false;
      window.__profFullRate = false;
    }

    return { open: openProfiler, close, paintLive };
  })();

  window.PROF = { open: () => PROF.open(), close: () => PROF.close() };

  /* The hardware card's PROFILER key + the command palette entry. */
  (function wireProfiler() {
    const btn = document.getElementById('hw-profiler-btn');
    if (btn) btn.addEventListener('click', () => PROF.open());
  })();

  /* ------------------------------------------------------------------
   * (2026.12.6-1) THE DETACHABLE HARDWARE BUFFER.
   * "can we make sure that we can adjust the size of the hardware
   *  buffer and everything like that so it's not taking too much space"
   * The card folds to its title bar, but folded still sat at the bottom
   * of the left pod, eating its vertical space. DETACH pops it out as a
   * floating window - draggable anywhere on the stage with the same
   * grip + snap + memory every HUD panel has (73-windows.js) - and the
   * left pod gets the room back. DOCK BACK returns it to its home slot
   * before the sentinel, and the choice survives a reload.
   * ------------------------------------------------------------------ */
  const HW_FLOAT_KEY = 'designbridge.hw.float';
  function hwCard() { return document.getElementById('hw-buffer-card'); }

  function hwDetach() {
    const card = hwCard();
    if (!card || card.parentElement === document.body) return;
    document.body.appendChild(card);
    // The corner CSS (body > #hw-buffer-card) gives it a sane first home;
    // the HUD machinery then takes over drag + saved position.
    if (typeof dbWinAddGrip === 'function') dbWinAddGrip(card, 'hud::hwbuf');
    if (typeof dbWinRestoreHud === 'function') dbWinRestoreHud(card, 'hud::hwbuf');
    const detachBtn = document.getElementById('hw-detach-btn');
    const backBtn = document.getElementById('hw-dock-back-btn');
    if (detachBtn) detachBtn.classList.add('hidden');
    if (backBtn) backBtn.classList.remove('hidden');
    try { localStorage.setItem(HW_FLOAT_KEY, '1'); } catch {}
  }

  function hwDockBack() {
    const card = hwCard();
    const home = document.querySelector('[data-hw-home]');
    if (!card || !home || card.parentElement !== document.body) return;
    // Give up the window chrome first: inline absolute positioning and
    // the drag grip are floating-mode furniture.
    card.style.position = '';
    card.style.left = ''; card.style.top = '';
    card.style.right = ''; card.style.bottom = '';
    card.style.margin = ''; card.style.transform = '';
    card.style.maxHeight = '';
    card.dataset.winAbsolute = '';
    const grip = card.querySelector('.db-win-grip');
    if (grip) grip.remove();
    home.parentNode.insertBefore(card, home.nextSibling);
    const detachBtn = document.getElementById('hw-detach-btn');
    const backBtn = document.getElementById('hw-dock-back-btn');
    if (detachBtn) detachBtn.classList.remove('hidden');
    if (backBtn) backBtn.classList.add('hidden');
    try { localStorage.setItem(HW_FLOAT_KEY, '0'); } catch {}
  }

  (function wireHwDetach() {
    const detachBtn = document.getElementById('hw-detach-btn');
    const backBtn = document.getElementById('hw-dock-back-btn');
    if (detachBtn) detachBtn.addEventListener('click', hwDetach);
    if (backBtn) backBtn.addEventListener('click', hwDockBack);
    // The choice survives a reload, like every other window decision.
    try {
      if (localStorage.getItem(HW_FLOAT_KEY) === '1') hwDetach();
    } catch {}
  })();
