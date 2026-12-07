/* =====================================================================
 * DesignBridge Studio - 89-anim-rack.js
 * THE ANIMATION RACK — the video-player layer over the dock's scrubber.
 *
 * (2026.12.6-3) "why doesn't the animation have the rack showing the
 * duration and the track in which the current second/millisecond is,
 * like the video-player thing we previously had?" The scrubber was a
 * bare progress bar: no key detail, no hover, no millisecond readout.
 * This module gives the dock's anim cluster the full rack treatment:
 *
 *   - THE KEY TICK ROW: one thin tick per bone key on the clip, in its
 *     own 5px row under the track, so the density of the animation is
 *     visible at a glance (a walk cycle reads as its footfall rows).
 *   - THE EVENT DIAMONDS stay where they were (05-stage-core paints
 *     them on the track itself) — hit red, window green, fx violet,
 *     sfx cyan — and every marker's tooltip carries the exact time.
 *   - THE HOVER READOUT: sweeping the track shows the exact second
 *     under the pointer (milliseconds) plus the nearest event within
 *     120ms — "what happens HERE" without clicking.
 *   - THE TIME READOUT is seconds with three decimals (0.000 s) and
 *     the total beside it, painted by updateScrubberUI itself.
 *   - HOVERING THE CLIP NAME previews the clip: the stage plays the
 *     current clip from its start while the pointer rests on the chip.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * The key tick row.
   * ------------------------------------------------------------------ */
  function rackClip() {
    const clips = (typeof clipsOf === 'function') ? clipsOf() : {};
    const name = (typeof activeClip !== 'undefined') ? activeClip : '';
    return name ? (clips[name] || null) : null;
  }

  function paintRackKeys() {
    const row = document.getElementById('rack-keys-row');
    if (!row) return;
    const clip = rackClip();
    const dur = (clip && clip.duration) || 0;
    const keys = (clip && clip.keys) || [];
    if (!dur || !keys.length) {
      row.innerHTML = keys.length ? '' :
        '<div class="absolute inset-0 flex items-center px-2 font-mono text-[7.5px] text-zinc-600 uppercase tracking-wider">no keys on this clip</div>';
      return;
    }
    // One tick per key; multiple keys on the same bone land as a row of
    // ticks, which is exactly the "track" the operator asked to see.
    const span = Math.max(2, Math.round(120 / Math.max(1, keys.length)) + 1);
    row.innerHTML = keys.map(k => {
      const t = Math.max(0, Math.min(1, (k.t || 0) / dur));
      const label = `${(k.t || 0).toFixed(3)}s${k.bone ? ' · ' + k.bone : ''}`;
      return `<div class="rack-key-tick" style="left:${(t * 100).toFixed(2)}%; width:${span}px" title="${label}"></div>`;
    }).join('');
  }
  window.__paintRackKeys = paintRackKeys;

  /* ------------------------------------------------------------------ *
   * The hover readout: the exact time under the pointer + the nearest
   * event, in a chip that follows the sweep.
   * ------------------------------------------------------------------ */
  (function wireRackHover() {
    const track = document.getElementById('timeline-scrubber');
    const wrap = document.getElementById('anim-rack-track');
    if (!track || !wrap) return;

    const tip = document.createElement('div');
    tip.className = 'rack-hover-tip';
    tip.style.display = 'none';
    wrap.appendChild(tip);

    const nearestEvent = (t, clip) => {
      const evs = (clip && clip.events) || [];
      let best = null, bd = Infinity;
      evs.forEach(e => {
        const d = Math.abs((e.t || 0) - t);
        if (d < bd) { bd = d; best = e; }
      });
      return (best && bd <= 0.12) ? best : null;
    };

    track.addEventListener('pointermove', ev => {
      const r = track.getBoundingClientRect();
      const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      const clip = rackClip();
      const dur = (clip && clip.duration) || 0;
      const t = f * dur;
      const near = nearestEvent(t, clip);
      tip.textContent = `${t.toFixed(3)}s`
        + (near ? ` · ${near.type}${near.name ? ' "' + near.name + '"' : ''} @${(near.t || 0).toFixed(3)}s` : '');
      tip.style.display = 'block';
      const wr = wrap.getBoundingClientRect();
      const x = Math.max(0, Math.min(wr.width - 4, ev.clientX - wr.left));
      tip.style.left = x + 'px';
    });
    track.addEventListener('pointerleave', () => { tip.style.display = 'none'; });
  })();

  /* ------------------------------------------------------------------ *
   * HOVERING THE CLIP NAME previews the clip: the stage plays the
   * current clip from its start while the pointer rests on the chip.
   * Leaving the chip puts the rack back where it was.
   * ------------------------------------------------------------------ */
  (function wireClipNameHover() {
    const chip = document.getElementById('anim-chip-btn');
    if (!chip) return;
    let saved = null;
    chip.addEventListener('pointerenter', () => {
      if (!rackClip()) return;   // nothing to preview
      if (saved) return;
      try {
        saved = {
          playing: (typeof isPlaying !== 'undefined') ? isPlaying : false,
          t: (typeof animTime !== 'undefined') ? animTime : 0,
        };
        animTime = 0;
        isPlaying = true;
        if (typeof updatePlayIcon === 'function') updatePlayIcon();
      } catch {}
    });
    chip.addEventListener('pointerleave', () => {
      if (!saved) return;
      try {
        isPlaying = saved.playing;
        if (!saved.playing) animTime = saved.t;
        if (typeof updatePlayIcon === 'function') updatePlayIcon();
      } catch {}
      saved = null;
    });
  })();

  /* The tick row repaints whenever the clip changes or the mesh lands
   * (renderEventMarkers is the existing hook for exactly that). */
  (function wrapEventMarkers() {
    if (typeof renderEventMarkers !== 'function') return;
    const orig = renderEventMarkers;
    renderEventMarkers = function (...args) {
      const r = orig.apply(this, args);
      paintRackKeys();
      return r;
    };
  })();
  paintRackKeys();
