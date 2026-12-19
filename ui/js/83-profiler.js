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
 *   - SITE STORAGE, from navigator.storage.estimate(): usage and quota
 *     for the origin - the footprint EVERY modern browser reports,
 *     Firefox and Zen included, so the modal has no Chrome-only dead
 *     ends (2026.12.19-2). Where performance.memory is missing the heap
 *     card folds away and this one carries the footprint alone.
 *   - LONG TASKS, from the PerformanceObserver: every time the main
 *     thread stalls over 50ms the freeze shows up here with its cost -
 *     "it keeps freezing" becomes a list of causes, not a feeling. No
 *     PerformanceObserver longtask support (Firefox, Zen, Safari)? The
 *     lag/raf meter derives the freezes instead: a frame delta over
 *     max(250ms, 3x the rolling median) IS the stall (2026.12.19-2),
 *     plus a rolling freezes-per-60s counter.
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
    let longTasks = [];          // [{ms, at, src}] newest last, capped at 40
    let lagSamples = [];         // event-loop drift, rolling 40
    let timer = null;
    let obs = null;
    let lagTimer = 0;
    let lagDue = 0;
    let open = false;
    // (2026.12.19-2) THE FIREFOX/ZEN HALF OF THE INSTRUMENT: true once the
    // longtask observer actually attached (Chrome family). Gates the rAF
    // fallback so one stall is never counted twice on a Chromium browser.
    let ltActive = false;
    // (2026.12.19-2) the storage estimate state - see sampleStorage().
    let storeLast = null;        // {usage, quota, at} from the last estimate
    let storeBusy = false;       // one estimate in flight at a time
    let storeNextAt = 0;         // throttle: the quota manager is async, not free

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
      sampleStorage();           // (2026.12.19-2) the every-browser footprint
      if (open) paintLive();
    }

    /* ---- (2026.12.19-2) site storage: the footprint EVERY browser reports.
     * performance.memory is Chrome-family only, which used to leave
     * Firefox/Zen operators staring at a dead 'n/a in this browser' row.
     * navigator.storage.estimate() is the cross-family answer: usage and
     * quota for the origin, refreshed every few seconds - a footprint
     * that only climbs reads as a ramp, exactly like the heap sparkline
     * it stands in for. No persist()/persisted() games, just the truth. */
    function sampleStorage() {
      if (storeBusy || Date.now() < storeNextAt) return;
      if (!(navigator.storage && navigator.storage.estimate)) return;
      storeBusy = true;
      storeNextAt = Date.now() + 5000;
      navigator.storage.estimate().then(est => {
        storeBusy = false;
        if (est && (est.usage != null || est.quota != null)) {
          storeLast = {
            usage: Math.max(0, +est.usage || 0),
            quota: Math.max(0, +est.quota || 0),
            at: Date.now(),
          };
          if (open) paintLive();
        }
      }).catch(() => { storeBusy = false; });
    }

    function paintStorage() {
      const card = document.getElementById('prof-storage-card');
      if (!card) return;
      // No dead cards either: if even this API is missing, the card folds.
      const hasApi = !!(navigator.storage && navigator.storage.estimate);
      card.style.display = hasApi ? '' : 'none';
      if (!hasApi || !storeLast) return;
      const pct = storeLast.quota > 0
        ? Math.min(100, (storeLast.usage / storeLast.quota) * 100) : 0;
      document.getElementById('prof-storage-now').textContent =
        fmtBytes(storeLast.usage) + ' of ' + fmtBytes(storeLast.quota) + ' used';
      const bar = document.getElementById('prof-storage-bar');
      if (bar) bar.style.width = pct.toFixed(1) + '%';
      const q = document.getElementById('prof-storage-quota');
      if (q) q.textContent = 'quota ' + fmtBytes(storeLast.quota)
        + ' · sampled ' + new Date(storeLast.at).toLocaleTimeString();
      const p = document.getElementById('prof-storage-pct');
      if (p) p.textContent =
        (storeLast.usage > 0 && pct < 0.1 ? '<0.1' : pct.toFixed(1)) + '% used';
    }

    /* ---- long tasks: the freezes, measured --------------------------- */
    function watchLongTasks() {
      if (obs || typeof PerformanceObserver === 'undefined') return;
      try {
        obs = new PerformanceObserver(list => {
          list.getEntries().forEach(e => {
            longTasks.push({ ms: Math.round(e.duration), at: Date.now(), src: 'lt' });
            if (longTasks.length > 40) longTasks.shift();
            if (open) paintLive();
          });
        });
        obs.observe({ entryTypes: ['longtask'] });
        ltActive = true;   // (2026.12.19-2) attached without throwing: Chromium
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

    /* ---- (2026.12.19-2) lag-derived freezes: the Firefox/Zen path -------
     * PerformanceObserver 'longtask' does not exist outside the Chrome
     * family, so there the freeze log used to read clean no matter how
     * hard the loop stalled. The lag/raf meter already proves the loop's
     * health; now it COUNTS: a frame whose delta exceeds max(250ms, 3x
     * the rolling median dt) is a freeze - same log, same counters, plus
     * the rolling 60s figure the operator actually asked for. Runs only
     * where the longtask observer is unavailable, so a Chromium session
     * never counts one stall twice. */
    let rafOn = false;
    let rafLast = 0;
    const rafDts = [];           // rolling frame deltas, last 120 frames
    function rafFreezeWatch(ts) {
      if (!rafOn) return;
      if (rafLast) {
        const dt = ts - rafLast;
        // A hidden tab's multi-second gap is a gap, not a freeze - skip it
        // before it poisons the median window or the log.
        if (dt < 5000) {
          rafDts.push(dt);
          if (rafDts.length > 120) rafDts.shift();
          // dt > max(250, 3x median) - the median check only runs past the
          // 250ms floor, so a healthy frame costs one subtraction.
          if (dt > 250 && dt > median(rafDts) * 3) {
            longTasks.push({ ms: Math.round(dt), at: Date.now(), src: 'lag' });
            if (longTasks.length > 40) longTasks.shift();
            if (open) paintLive();
          }
        }
      }
      rafLast = ts;
      requestAnimationFrame(rafFreezeWatch);
    }
    function watchRafFreezes() {
      if (rafOn || ltActive) return;   // longtask already covers this browser
      rafOn = true;
      requestAnimationFrame(rafFreezeWatch);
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
              <p class="font-mono text-[9.5px] text-zinc-500 tracking-wider">RAM · STORAGE · CPU · FREEZES — MEASURED LIVE</p>
            </div>
            <div class="flex-1"></div>
            <button class="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white tactile-btn shrink-0" data-prof-close="1" title="Close (Esc)">
              <span class="material-symbols-outlined text-[15px]">close</span>
            </button>
          </div>

          <div class="flex flex-col gap-1.5 p-3 rounded-2xl bg-black/50 border border-white/[0.08]" id="prof-heap-card">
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

          <!-- (2026.12.19-2) SITE STORAGE - the every-browser footprint.
               Same card bones as the heap: the number, a bar, the bounds.
               On Firefox/Zen (no performance.memory) the heap card above
               folds away and this one carries the footprint alone. -->
          <div class="flex flex-col gap-1.5 p-3 rounded-2xl bg-black/50 border border-white/[0.08]" id="prof-storage-card">
            <div class="flex items-baseline gap-2">
              <span class="font-mono text-[9.5px] text-zinc-500 uppercase tracking-wider">Site storage</span>
              <span class="font-mono text-[9px] text-zinc-600" id="prof-storage-note">navigator.storage.estimate · Firefox &amp; Zen report it too</span>
              <span class="flex-1"></span>
              <span class="font-mono text-[13px] font-bold text-emerald-300" id="prof-storage-now">—</span>
            </div>
            <div class="h-[5px] rounded-full bg-black/60 border border-white/[0.08] overflow-hidden">
              <div id="prof-storage-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#6ee7b7,#34d399);transition:width .3s ease"></div>
            </div>
            <div class="flex items-center justify-between font-mono text-[9px] text-zinc-600">
              <span id="prof-storage-quota">quota —</span>
              <span id="prof-storage-pct">— %</span>
            </div>
          </div>

          <div class="grid grid-cols-4 gap-1.5">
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
              <span class="font-mono text-[8.5px] text-zinc-500 uppercase tracking-wider">Freezes</span>
              <span class="font-mono text-[12px] font-semibold text-zinc-100" id="prof-lt-count">0</span>
              <span class="font-mono text-[8px] text-zinc-600" id="prof-lt-worst">worst —</span>
            </div>
            <div class="p-2 rounded-xl bg-white/[0.04] border border-white/[0.07] flex flex-col gap-0.5">
              <span class="font-mono text-[8.5px] text-zinc-500 uppercase tracking-wider">Freezes / 60s</span>
              <span class="font-mono text-[12px] font-semibold text-zinc-100" id="prof-lt-60s">0</span>
              <span class="font-mono text-[8px] text-zinc-600">rolling window</span>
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
              <span class="font-mono text-[8.5px] text-zinc-600" id="prof-lt-src">every main-thread stall, this session</span>
            </div>
            <div class="flex flex-col gap-0.5 max-h-[110px] overflow-y-auto font-mono text-[9.5px]" id="prof-lt-log">
              <div class="text-zinc-600 px-1 py-1.5">No freeze has fired yet — the loop is clean.</div>
            </div>
          </div>

          <div class="font-mono text-[8.5px] text-zinc-600 leading-relaxed">
            The heap sparkline needs performance.memory (Chrome family); the site storage
            card and the freeze log work everywhere — Firefox and Zen included, where
            freezes are derived from frame deltas over max(250ms, 3× the rolling median)
            instead of the longtask observer. A heap or storage figure that only ever
            climbs, over minutes, is a leak worth reporting; sawteeth are the garbage
            collector doing its job.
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
      // (2026.12.19-2) NO DEAD 'n/a' ROWS: without performance.memory the
      // heap card folds away entirely and the site storage card below
      // carries the footprint - Firefox and Zen get real numbers, not an
      // apology. With performance.memory (Chrome family) both cards show.
      const heapCard = document.getElementById('prof-heap-card');
      if (heapCard) heapCard.style.display = h ? '' : 'none';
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
      }
      paintStorage();
      document.getElementById('prof-lag-med').textContent = median(lagSamples) + ' ms';
      document.getElementById('prof-lag-worst').textContent = (lagSamples.length ? Math.max(...lagSamples) : 0) + ' ms';
      document.getElementById('prof-lt-count').textContent = String(longTasks.length);
      document.getElementById('prof-lt-worst').textContent = longTasks.length
        ? 'worst ' + Math.max(...longTasks.map(t => t.ms)) + 'ms' : 'worst —';
      // (2026.12.19-2) the rolling figure: how many freezes landed in the
      // last 60 seconds - the number that says "it is happening NOW",
      // whether the entries came from longtask or from the rAF fallback.
      const nowMs = Date.now();
      const el60 = document.getElementById('prof-lt-60s');
      if (el60) el60.textContent =
        String(longTasks.filter(t => nowMs - t.at < 60000).length);
      // Say WHICH meter is feeding the log - an honest log names its
      // instrument: the observer on Chromium, frame deltas everywhere else.
      const src = document.getElementById('prof-lt-src');
      if (src) src.textContent = ltActive
        ? 'longtask observer · every stall over 50ms, this session'
        : 'frame deltas over max(250ms, 3× median) · no longtask support here';
      const log = document.getElementById('prof-lt-log');
      if (log) {
        const rows = longTasks.slice(-10).reverse();
        log.innerHTML = rows.length
          ? rows.map(t => `<div class="flex items-center gap-2 px-1 py-0.5 rounded bg-white/[0.03]">
              <span class="w-1 h-1 rounded-full ${t.ms > 200 ? 'bg-red-400' : 'bg-amber-300'} shrink-0"></span>
              <span class="text-zinc-300 w-14 shrink-0">${t.ms} ms</span>
              <span class="text-zinc-600 flex-1">${new Date(t.at).toLocaleTimeString()}</span>
              <span class="text-zinc-600 text-[8px] shrink-0">${t.src === 'lag' ? 'LAG' : 'TASK'}</span>
            </div>`).join('')
          : '<div class="text-zinc-600 px-1 py-1.5">No freeze has fired yet — the loop is clean.</div>';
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
      watchRafFreezes();      // (2026.12.19-2) the Firefox/Zen freeze path
      watchLag();
      storeNextAt = 0;        // force a fresh storage read while watched
      sample();
      paintLive();
    }

    function close() {
      const root = document.getElementById('profiler-modal');
      if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
      open = false;
      window.__profFullRate = false;
    }

    /* (2026.12.19-2) START THE FREEZE METERS AT LOAD, NOT AT FIRST OPEN:
     * the operator opens the profiler BECAUSE something stuttered - the
     * stutter that prompted the trip must already be in the log, and the
     * rolling 60s counter is only honest if it was counting all along.
     * The longtask observer covers the Chrome family; the rAF fallback
     * covers Firefox, Zen and everyone else. Both calls are idempotent,
     * so openProfiler() repeating them changes nothing. */
    watchLongTasks();
    watchRafFreezes();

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
