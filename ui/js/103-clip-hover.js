/* =====================================================================
 * DesignBridge Studio - 103-clip-hover.js
 * THE CLIP HOVER MINI-PREVIEW (2026.12.16-7)
 *
 * "Hovering animation clips hijacks the main model: onMouseEnter on a
 *  clip row mutates the primary viewport's activeClip state, interrupting
 *  posing, camera framing, or bone inspection."
 *
 * The clip picker's hover preview is a DETACHED floating card now: its
 * own 240x240 renderer, a cloned rig built from the SAME payload the
 * main stage reads (no refetch, no shared scene graph), looping the
 * hovered clip at 1x with the clip's events as timeline ticks. Muted by
 * default - the little speaker auditions the clip's event sfx on hover.
 * The main viewport is never touched: not the clip, not the pose, not
 * the camera.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const CLIPHOVER = { r: null, scene: null, cam: null, grp: null,
                      raf: 0, token: 0, muted: true, t: 0,
                      clip: null, bones: {}, key: '' };

  function chInit() {
    if (CLIPHOVER.r || typeof THREE === 'undefined') return !!CLIPHOVER.r;
    try {
      const cv = document.getElementById('clip-hover-canvas');
      CLIPHOVER.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
      CLIPHOVER.r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      CLIPHOVER.r.setSize(240, 240, false);
      CLIPHOVER.scene = new THREE.Scene();
      CLIPHOVER.cam = new THREE.PerspectiveCamera(38, 1, 0.1, 4000);
      try {
        CLIPHOVER.scene.add(new THREE.AmbientLight(0xffffff, 0.85));
        const key = new THREE.DirectionalLight(0xffffff, 1.4);
        key.position.set(60, 90, 70);
        CLIPHOVER.scene.add(key);
      } catch {}
    } catch { CLIPHOVER.r = null; }
    return !!CLIPHOVER.r;
  }

  function chStop() {
    if (CLIPHOVER.raf) cancelAnimationFrame(CLIPHOVER.raf);
    CLIPHOVER.raf = 0;
  }

  /** The card places itself beside the picker, never over the clip list
   *  and never off-screen. */
  function chPlace(anchor) {
    const pop = document.getElementById('clip-hover-pop');
    const r = anchor.getBoundingClientRect();
    const w = 256, h = 330;
    let left = r.right + 10;
    if (left + w > innerWidth - 8) left = Math.max(8, r.left - w - 10);
    let top = r.top - 8;
    if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 8);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  /** Show the preview for one clip. `anchor` is the picker popup (the
   *  card floats beside it, attached to it). */
  window.__clipHoverShow = function clipHoverShow(clipName, anchor) {
    const pop = document.getElementById('clip-hover-pop');
    if (!pop) return;
    const payload = state.mesh;
    if (!payload || !payload.positions || !payload.positions.length) return;
    const clip = (payload.animations || {})[clipName];
    if (!clip) { window.__clipHoverHide(); return; }
    if (anchor) chPlace(anchor);
    pop.classList.remove('hidden');
    const token = ++CLIPHOVER.token;
    document.getElementById('clip-hover-name').textContent = clipName;
    document.getElementById('clip-hover-dur').textContent =
      `${(clip.duration || 0).toFixed(2)}s`;
    if (!chInit()) return;

    // build the rig ONCE per asset (the payload is the same one the main
    // stage read - the two never share a scene graph)
    const key = `${state.activeProjectId}/${(getActiveCommit() || {}).id}`;
    if (CLIPHOVER.key !== key || !CLIPHOVER.grp) {
      if (CLIPHOVER.grp) CLIPHOVER.scene.remove(CLIPHOVER.grp);
      const built = hoverBuild(payload);          // 24-hover-preview.js
      CLIPHOVER.grp = built.grp;
      CLIPHOVER.bones = built.bones || {};
      CLIPHOVER.radius = built.radius || 20;
      CLIPHOVER.centreY = built.centreY || 6;
      CLIPHOVER.scene.add(CLIPHOVER.grp);
      CLIPHOVER.key = key;
    }
    CLIPHOVER.clip = clip;
    CLIPHOVER.t = 0;

    // the event markers on the mini timeline
    const marks = document.getElementById('clip-hover-marks');
    const dur = Math.max(0.01, clip.duration || 0.5);
    const COLORS = { hit: '#f87171', window: '#34d399', telegraph: '#fbbf24',
                     fx: '#a78bfa', sfx: '#38bdf8', camera: '#60a5fa',
                     footstep: '#a1a1aa', projectile: '#fb923c' };
    marks.innerHTML = (clip.events || []).map(e => `
      <div class="absolute top-0 h-full w-[3px] rounded-sm" style="left:${Math.max(0, Math.min(100, ((e.t || 0) / dur) * 100))}%; background:${COLORS[e.type] || '#a1a1aa'}"
        title="${(e.t || 0).toFixed(3)}s · ${e.type} ${e.name || ''}${e.params && e.params.fx ? ' · fx=' + e.params.fx : ''}${e.params && e.params.sfx ? ' · sfx=' + e.params.sfx : ''}"></div>`).join('');

    // mute toggle: muted by default, one click to audition the clip's
    // own event sfx while it loops
    const muteBtn = document.getElementById('clip-hover-mute');
    muteBtn.textContent = CLIPHOVER.muted ? '🔇' : '🔊';
    if (!muteBtn._wired) {
      muteBtn._wired = true;
      muteBtn.addEventListener('click', () => {
        CLIPHOVER.muted = !CLIPHOVER.muted;
        muteBtn.textContent = CLIPHOVER.muted ? '🔇' : '🔊';
      });
    }

    const byBone = {};
    (clip.keys || []).forEach(k => { (byBone[k.bone] = byBone[k.bone] || []).push(k); });
    Object.values(byBone).forEach(ks => ks.sort((a, b) => a.t - b.t));
    const D2R = Math.PI / 180;
    let lastEvent = -1;
    const tick = (ts) => {
      if (token !== CLIPHOVER.token) return;
      CLIPHOVER.t += 0.016;
      const d = CLIPHOVER.radius * 2.2 + 8;
      CLIPHOVER.cam.position.set(Math.sin(CLIPHOVER.t * 0.3) * d,
                                 CLIPHOVER.centreY + CLIPHOVER.radius * 0.85,
                                 Math.cos(CLIPHOVER.t * 0.3) * d);
      CLIPHOVER.cam.lookAt(0, CLIPHOVER.centreY, 0);
      const at = Math.min(CLIPHOVER.t % (dur + 0.45), dur);
      Object.keys(CLIPHOVER.bones).forEach(n => {
        const sub = CLIPHOVER.bones[n];
        sub.rotation.set(0, 0, 0);
        if (sub.userData && sub.userData.basePos) sub.position.copy(sub.userData.basePos);
      });
      Object.entries(byBone).forEach(([bn, ks]) => {
        const sub = CLIPHOVER.bones[bn];
        if (!sub) return;
        const { rot, pos } = hoverSampleBone(ks, at);
        if (rot) sub.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R);
        if (pos && sub.userData && sub.userData.basePos)
          sub.position.set(sub.userData.basePos.x + pos[0],
                           sub.userData.basePos.y + pos[1],
                           sub.userData.basePos.z + pos[2]);
      });
      // the fill follows the playhead
      const fill = document.getElementById('clip-hover-fill');
      if (fill) fill.style.width = `${Math.min(100, (at / dur) * 100).toFixed(1)}%`;
      // audition: the clip's own sfx events, when unmuted
      if (!CLIPHOVER.muted && window.VFX) {
        (clip.events || []).forEach(e => {
          if ((e.t || 0) > lastEvent && (e.t || 0) <= at) {
            const nm = (e.params && e.params.sfx) || (e.type === 'sfx' ? e.name : '');
            if (nm) { try { VFX.playSfx(nm, { speed: 1 }); } catch {} }
          }
        });
      }
      lastEvent = at;
      CLIPHOVER.r.render(CLIPHOVER.scene, CLIPHOVER.cam);
      CLIPHOVER.raf = requestAnimationFrame(tick);
    };
    chStop();
    CLIPHOVER.raf = requestAnimationFrame(tick);
  };

  window.__clipHoverHide = function clipHoverHide() {
    CLIPHOVER.token++;
    chStop();
    const pop = document.getElementById('clip-hover-pop');
    if (pop) pop.classList.add('hidden');
  };
