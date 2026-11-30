/* =====================================================================
 * DesignBridge Studio - 24-hover-preview.js
 * HOVER PREVIEW - floating mini renderer with real geometry.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * HOVER PREVIEW
   * A list of names tells you nothing about what an asset looks like. The
   * pane renders the real compiled geometry of whatever is under the cursor,
   * in its own tiny renderer, so browsing a folder is a visual act.
   * ===================================================================== */
  const hoverPane = document.getElementById('hover-preview');
  const hoverMeshCache = {};
  let hoverR = null, hoverScene = null, hoverCam = null, hoverGroup = null;
  let hoverRaf = 0, hoverToken = 0, hoverPid = null;

  function hoverInit() {
    if (hoverR || typeof THREE === 'undefined') return !!hoverR;
    try {
      const cv = document.getElementById('hover-canvas');
      hoverR = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
      hoverR.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      hoverR.setSize(232, 168, false);
      hoverScene = new THREE.Scene();
      hoverCam = new THREE.PerspectiveCamera(38, 232 / 168, 0.1, 4000);
      // Lights are added separately: a build of three.js missing one of them
      // must not cost the pane its working renderer.
      try {
        hoverScene.add(new THREE.AmbientLight(0xffffff, 0.85));
        const key = new THREE.DirectionalLight(0xffffff, 1.4);
        key.position.set(60, 90, 70);
        hoverKey = key;
        hoverScene.add(key);
      } catch {}
    } catch { hoverR = null; }
    return !!hoverR;
  }

  /** Same JSON the main viewport reads, built standalone so the two panes
   *  never fight over one scene graph. */
  function hoverBuild(payload) {
    const grp = new THREE.Group();
    const pos = toViewerAxes(payload.positions, payload.up);
    const col = payload.colors || [];
    if (!pos || !pos.length) return { grp, radius: 20, centreY: 5 };
    let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      mnx = Math.min(mnx, pos[i]); mxx = Math.max(mxx, pos[i]);
      mny = Math.min(mny, pos[i + 1]); mxy = Math.max(mxy, pos[i + 1]);
      mnz = Math.min(mnz, pos[i + 2]); mxz = Math.max(mxz, pos[i + 2]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (col.length >= pos.length) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: !!geo.getAttribute('color'),
      color: geo.getAttribute('color') ? 0xffffff : 0xc8ccd4,
      roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide,
    }));
    mesh.position.set(-(mnx + mxx) / 2, -mny, -(mnz + mxz) / 2);
    grp.add(mesh);
    try {
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 18),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14 }));
      line.position.copy(mesh.position);
      grp.add(line);
    } catch {}
    const sy = mxy - mny;
    const out = { grp, radius: Math.max(mxx - mnx, sy, mxz - mnz) || 20, centreY: sy / 2, bones: {} };

    // ANIM mode: bones are grouped like the main stage builds them (a sub
    // per bone, origin at its pivot, parented up the chain) so the first
    // clip can be posed with the same Euler-about-pivot math the exporter
    // uses. Without this the pane could only ever show the rest pose.
    const groups = payload.groups || [];
    if (groups.some(g => g.kind === 'bone')) {
      grp.remove(mesh);
      const pivotOf = {}, parentOf = {};
      groups.forEach(g => {
        pivotOf[g.name] = (g.pivot && g.pivot.length === 3) ? g.pivot : [0, 0, 0];
        parentOf[g.name] = g.parent || null;
      });
      const offX = -(mnx + mxx) / 2, offY = -mny, offZ = -(mnz + mxz) / 2;
      // Pivots are used raw, exactly like the main stage: only a prop is
      // Z-up (axis-swapped by toViewerAxes) and props have no bones, so a
      // model's pivots and its geometry share one axis convention already.
      const fix = v => v;
      groups.forEach(g => {
        const a = g.start * 9, b = (g.start + g.count) * 9;
        const slice = pos.slice(a, b);
        if (!slice.length) return;
        const g2 = new THREE.BufferGeometry();
        g2.setAttribute('position', new THREE.Float32BufferAttribute(slice, 3));
        if (col.length >= b) g2.setAttribute('color', new THREE.Float32BufferAttribute(col.slice(a, b), 3));
        g2.computeVertexNormals();
        const m2 = new THREE.Mesh(g2, mesh.material);
        const sub = new THREE.Group();
        sub.add(m2);
        if (g.kind === 'bone') {
          const pv = fix(pivotOf[g.name]);
          g2.translate(-pv[0], -pv[1], -pv[2]);
          const par = parentOf[g.name];
          if (par && pivotOf[par]) {
            const pp = fix(pivotOf[par]);
            sub.position.set(pv[0] - pp[0], pv[1] - pp[1], pv[2] - pp[2]);
          } else {
            sub.position.set(offX + pv[0], offY + pv[1], offZ + pv[2]);
          }
          sub.userData.basePos = sub.position.clone();
          sub.userData.bone = g.name;
          out.bones[g.name] = sub;
        } else {
          sub.position.set(offX, offY, offZ);
          grp.add(sub);
        }
      });
      Object.keys(out.bones).forEach(name => {
        const par = parentOf[name];
        if (par && out.bones[par]) out.bones[par].add(out.bones[name]);
        else grp.add(out.bones[name]);
      });
    }
    return out;
  }

  /** Linear key sampling, same contract as the main stage's sampleBone. */
  function hoverSampleBone(keys, t) {
    const pick = field => {
      const ks = keys.filter(k => (k[field] || []).length === 3);
      if (!ks.length) return null;
      if (t <= ks[0].t) return ks[0][field].slice();
      if (t >= ks[ks.length - 1].t) return ks[ks.length - 1][field].slice();
      for (let i = 0; i < ks.length - 1; i++) {
        const a = ks[i], b = ks[i + 1];
        if (t >= a.t && t <= b.t) {
          const span = b.t - a.t;
          const f = span > 1e-6 ? (t - a.t) / span : 0;
          return [0, 1, 2].map(j => a[field][j] + (b[field][j] - a[field][j]) * f);
        }
      }
      return ks[ks.length - 1][field].slice();
    };
    return { rot: pick('rot'), pos: pick('pos') };
  }

  function hoverStop() {
    if (hoverRaf) cancelAnimationFrame(hoverRaf);
    hoverRaf = 0;
  }
  let hoverKey = null;

  /** Keep the pane's key light outside the model it is showing, exactly like
   *  the main stage rig: a fixed position swallowed small models in shadow
   *  and sat inside big ones. */
  function fitHoverRig(radius) {
    if (!hoverKey) return;
    const d = (radius || 20) * 2.4 + 8;
    hoverKey.position.set(0.55 * d, 0.9 * d, 0.65 * d);
  }

  /** Spin the model, and when ANIM is on and the asset carries clips, pose
   *  its bones through the first one. The clip loops with a short hold at
   *  the end so a once-only animation does not freeze mid-motion. */
  function hoverSpin(radius, centreY, bones, clip) {
    let t = 0;
    const dur = clip && clip.duration ? Math.max(0.01, clip.duration) : 0;
    const byBone = {};
    if (clip && clip.keys && bones && Object.keys(bones).length) {
      clip.keys.forEach(k => { (byBone[k.bone] = byBone[k.bone] || []).push(k); });
      Object.values(byBone).forEach(ks => ks.sort((a, b) => a.t - b.t));
    }
    const D2R = Math.PI / 180;
    const tick = () => {
      t += 0.012;
      const d = radius * 2.2 + 8;
      hoverCam.position.set(Math.sin(t) * d, centreY + radius * 0.85, Math.cos(t) * d);
      hoverCam.lookAt(0, centreY, 0);
      if (dur && Object.keys(byBone).length) {
        const cycle = dur + 0.5;
        const at = Math.min(t % cycle, dur);
        Object.keys(bones).forEach(n => {
          const sub = bones[n];
          sub.rotation.set(0, 0, 0);
          if (sub.userData.basePos) sub.position.copy(sub.userData.basePos);
        });
        Object.keys(byBone).forEach(bn => {
          const sub = bones[bn];
          if (!sub) return;
          const { rot, pos } = hoverSampleBone(byBone[bn], at);
          if (rot) sub.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R);
          if (pos && sub.userData.basePos) {
            sub.position.set(sub.userData.basePos.x + pos[0],
                             sub.userData.basePos.y + pos[1],
                             sub.userData.basePos.z + pos[2]);
          }
        });
      }
      hoverR.render(hoverScene, hoverCam);
      hoverRaf = requestAnimationFrame(tick);
    };
    hoverStop(); tick();
  }

  function hoverPlace(el) {
    const r = el.getBoundingClientRect();
    const w = 232, h = 248;
    let left = r.right + 10;
    if (left + w > innerWidth - 8) left = Math.max(8, r.left - w - 10);
    let top = r.top - 8;
    if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 8);
    hoverPane.style.left = `${left}px`;
    hoverPane.style.top = `${top}px`;
  }

  async function hoverShow(pid, el) {
    const p = state.projects[pid];
    if (!p) return;
    hoverPid = pid;
    const token = ++hoverToken;
    const c = headCommitOf(p);
    const kind = resolvedTrack(p);
    hoverPlace(el);
    hoverPane.classList.remove('hidden');
    const clipChip0 = document.getElementById('hover-clip');
    if (clipChip0) clipChip0.classList.add('hidden');
    document.getElementById('hover-name').textContent = p.name;
    document.getElementById('hover-icon').textContent = TRACK_ICONS[p.track] || 'view_in_ar';
    document.getElementById('hover-track').textContent = p.track === 'auto' ? `auto · ${kind}` : kind;
    document.getElementById('hover-head').textContent = c.tag ? `${c.tag} · ${c.struct || '—'}` : '—';
    const st = document.getElementById('hover-status');
    st.textContent = c.status || '—';
    st.className = `font-mono text-[9.5px] font-semibold ${c.status === 'PASS' ? 'text-emerald-300' : 'text-red-300'}`;
    const msg = document.getElementById('hover-msg');
    const img = document.getElementById('hover-img');
    const cv = document.getElementById('hover-canvas');
    img.classList.add('hidden'); cv.classList.remove('hidden');
    hoverStop();

    if (c.status !== 'PASS') {
      msg.textContent = 'DOES NOT COMPILE'; msg.classList.remove('hidden');
      cv.classList.add('hidden');
      return;
    }
    // A texture has no geometry — its preview is the generated PNG itself.
    if (kind === 'texture') {
      cv.classList.add('hidden');
      msg.classList.add('hidden');
      img.src = `${API.BASE}/api/preview/${encodeURIComponent(pid)}/${encodeURIComponent(c.id)}`;
      img.classList.remove('hidden');
      return;
    }
    if (!hoverInit()) { msg.textContent = 'NO WEBGL'; msg.classList.remove('hidden'); return; }
    msg.textContent = 'LOADING…'; msg.classList.remove('hidden');
    const key = `${pid}/${c.id}`;
    try {
      if (!hoverMeshCache[key]) {
        hoverMeshCache[key] = await apiCall(`/api/mesh/${encodeURIComponent(pid)}/${encodeURIComponent(c.id)}`);
      }
      if (token !== hoverToken) return;
      const payload = hoverMeshCache[key];
      if (!payload || !payload.positions || !payload.positions.length) {
        msg.textContent = 'NO GEOMETRY'; return;
      }
      if (hoverGroup) hoverScene.remove(hoverGroup);
      const built = hoverBuild(payload);
      hoverGroup = built.grp;
      hoverScene.add(hoverGroup);
      msg.classList.add('hidden');
      fitHoverRig(built.radius);
      // STILL is the honest default: the model as it is filed. ANIM plays
      // the first clip when there is one, so browsing a folder of mobs
      // shows what each of them DOES.
      const clipChip = document.getElementById('hover-clip');
      let clip = null;
      if (state.settings.libraryAnim) {
        const clips = (payload && payload.animations) || {};
        const name = Object.keys(clips)[0];
        if (name && clips[name] && (clips[name].keys || []).length) clip = clips[name];
        if (clipChip) {
          clipChip.textContent = clip ? ('\u25B6 ' + name) : '';
          clipChip.classList.toggle('hidden', !clip);
        }
      } else if (clipChip) {
        clipChip.classList.add('hidden');
      }
      hoverSpin(built.radius, built.centreY, built.bones, clip);
    } catch (err) {
      if (token === hoverToken) { msg.textContent = 'PREVIEW UNAVAILABLE'; msg.classList.remove('hidden'); }
    }
  }
  function hoverHide() {
    hoverToken++;
    hoverPid = null;
    hoverStop();
    hoverPane.classList.add('hidden');
  }


