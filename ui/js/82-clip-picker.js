/* =====================================================================
 * DesignBridge Studio - 82-clip-picker.js
 * THE CLIP PICKER - a real popup for choosing an animation.
 *
 * "the popup selection of the animation has the display and details of
 *  those animations and the user is able to edit the animation so like
 *  selecting them. this means it requires a custom popup thing so that
 *  hovering on the selection should show the animation and stuff."
 * (2026.12.5-3)
 *
 * The old "popup" was a bare <select> of clip names - no details, no
 * preview, no way to edit. This is the shared component every clip
 * selection uses (the world's placed assets, the scene's placed items):
 *
 *   - every clip row shows its DETAILS: duration, key count, bones
 *     moved, loop, events
 *   - HOVERING a row PREVIEWS the clip live on the asset in the
 *     viewport (and stops when the pointer leaves)
 *   - clicking picks the clip (or STAND STILL)
 *   - the pencil on each row opens the clip's own DSL in an editor -
 *     SAVE compiles it into the asset's next revision (the compiler
 *     judges it, as always)
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * Clip details: duration, keys, bones, events, loop - computed once
   * from the clip object the compiled payload carries.
   * ------------------------------------------------------------------ */
  function clipStats(clip) {
    const c = clip || {};
    const keys = c.keys || c.frames || [];
    const bones = new Set(keys.map(k => k.bone).filter(Boolean));
    const evs = (c.events || []).length;
    let dur = c.duration || 0;
    if (!dur && keys.length) {
      const ts = keys.map(k => Number(k.t) || 0);
      dur = Math.max(...ts);
    }
    return {
      keys: keys.length,
      bones: bones.size,
      events: evs,
      loop: !!c.loop,
      dur: Math.round(dur * 100) / 100,
    };
  }

  /* ------------------------------------------------------------------ *
   * Extract one clip's DSL block from the asset's head source, so the
   * editor can open with exactly what the asset says today. A block is
   * the `animation "name"` line plus every indented line after it, up
   * to the next top-level statement.
   * ------------------------------------------------------------------ */
  function extractClipDsl(source, clipName) {
    const lines = String(source || '').split('\n');
    const out = [];
    let inBlock = false;
    for (const ln of lines) {
      const isTop = /^[A-Za-z_]/.test(ln);
      if (isTop) {
        const m = ln.match(/^animation\s+"([^"]+)"/);
        if (m && m[1] === clipName) {
          inBlock = true;
          out.push(ln);
          continue;
        }
        if (inBlock) break;         // the next statement ends the block
      }
      if (inBlock) out.push(ln);
    }
    return out.join('\n').trim();
  }

  /* ------------------------------------------------------------------ *
   * THE EDITOR - one clip's DSL, editable, saved as the asset's next
   * revision through the same /api/animate/apply the paste door uses.
   * ------------------------------------------------------------------ */
  async function openClipEditor(projectId, projectName, clipName) {
    if (!requireServer()) return;
    let src = '';
    try {
      const full = await apiCall(`/api/asset/${encodeURIComponent(projectId)}`, { method: 'GET' });
      const proj = (full && full.project) || {};
      const commits = proj.commits || [];
      const head = commits.find(c => c.id === proj.headCommitId)
        || commits[commits.length - 1] || {};
      src = head.dsl || '';
    } catch (err) {
      toast('SOURCE NOT FOUND', err.message, 'err');
      return;
    }
    const current = extractClipDsl(src, clipName)
      || `animation "${clipName}" loop=false\n  key body t=0 pos=(0,0,0)\n  key body t=0.5 pos=(0,2,0)`;
    const edited = await askText({
      title: `EDIT CLIP — ${clipName}`,
      label: `the clip's own lines on ${projectName} (a new revision)`,
      help: 'Edit the keys, timings, easing and events for THIS clip only. '
        + 'SAVE merges your edit into the asset as its next revision - the compiler judges it, '
        + 'and the previous state is one checkout away. The bones it may target are in the source.',
      icon: 'animation', multiline: true, wide: true,
      confirmLabel: 'SAVE THE CLIP',
      placeholder: 'animation "idle" loop=true\n  key arm_l t=0 rot=(0,0,0)\n  ...',
      value: current,
    });
    if (edited === null) return;
    if (!String(edited).trim()) {
      toast('NOTHING TO SAVE', 'The clip needs its lines to compile.', 'warn');
      return;
    }
    busyOn('SAVING THE CLIP…', `${projectName} · ${clipName}`);
    try {
      const boot = await apiCall('/api/animate/apply', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          text: edited,
          note: `Clip edited in the picker: ${clipName}`,
        }),
      });
      await afterMutation(boot, 'CLIP SAVED',
        `${clipName} on ${projectName} - filed as the next revision`, 'ok');
    } catch (err) {
      toast('CLIP REJECTED', err.message, 'err');
    } finally { busyOff(); }
  }

  /* ------------------------------------------------------------------ *
   * THE PICKER. One popup, anchored, closed by outside pointerdown /
   * Escape / scroll. Rows preview on hover, pick on click, edit on the
   * pencil. Returns a close() handle.
   * ------------------------------------------------------------------ */
  function openClipPicker(opts) {
    const {
      anchor, clips, current = '', projectName = '', projectId = '',
      onPick = () => {}, onHover = () => {},
    } = opts || {};
    clipPickerClose();
    const a = (anchor && anchor.getBoundingClientRect) ? anchor.getBoundingClientRect() : null;
    if (!a) return;
    const names = Object.keys(clips || {});
    const root = document.createElement('div');
    root.id = 'clip-picker-pop';
    root.className = 'fixed z-[140] w-72 max-h-[62vh] overflow-y-auto rounded-2xl glass-pod-panel p-2 flex flex-col gap-1 shadow-2xl';
    root.style.border = '1px solid rgba(255,255,255,0.14)';
    const row = (name, extraCls = '') => {
      if (!name) {
        return `<button data-cp-pick="" class="cp-row flex items-center gap-2 px-2 py-1.5 rounded-xl text-left tactile-btn ${current === '' ? 'bg-white/15' : 'hover:bg-white/[0.08]'} ${extraCls}">
          <span class="material-symbols-outlined text-[14px] text-zinc-500 shrink-0">pause_circle</span>
          <span class="font-mono text-[10px] ${current === '' ? 'text-white font-semibold' : 'text-zinc-300'}">stand still</span>
        </button>`;
      }
      const clip = clips[name] || {};
      const st = clipStats(clip);
      const on = current === name;
      return `<div class="group flex items-center gap-0.5 ${on ? 'bg-white/[0.10] rounded-xl' : ''}">
        <button data-cp-pick="${escapeHtml(name)}" data-cp-hover="${escapeHtml(name)}"
          class="cp-row flex-1 min-w-0 flex flex-col gap-0.5 px-2 py-1.5 rounded-xl text-left tactile-btn ${on ? '' : 'hover:bg-white/[0.08]'}">
          <span class="flex items-center gap-1.5 min-w-0">
            <span class="material-symbols-outlined text-[14px] shrink-0 ${on ? 'text-emerald-300' : 'text-zinc-400'}">animation</span>
            <span class="font-mono text-[10px] truncate ${on ? 'text-white font-semibold' : 'text-zinc-200'}">${escapeHtml(name)}</span>
            ${st.loop ? '<span class="material-symbols-outlined text-[11px] text-sky-300 shrink-0" title="loops">replay</span>' : ''}
            ${on ? '<span class="material-symbols-outlined text-[12px] text-emerald-300 shrink-0 ml-auto">graphic_eq</span>' : ''}
          </span>
          <span class="font-mono text-[8.5px] text-zinc-500 flex items-center gap-1.5 pl-[22px]">
            <span>${st.dur}s</span><span>·</span><span>${st.keys} keys</span><span>·</span>
            <span>${st.bones} bone${st.bones === 1 ? '' : 's'}</span>
            ${st.events ? `<span>·</span><span class="text-violet-300/80">${st.events} event${st.events === 1 ? '' : 's'}</span>` : ''}
          </span>
        </button>
        ${projectId ? `<button data-cp-edit="${escapeHtml(name)}" title="Edit this clip's lines - saved as a new revision"
          class="w-6 h-6 shrink-0 rounded-lg text-zinc-600 hover:text-white hover:bg-white/[0.12] flex items-center justify-center tactile-btn opacity-0 group-hover:opacity-100 transition-opacity">
          <span class="material-symbols-outlined text-[13px]">edit</span></button>` : ''}
      </div>`;
    };
    root.innerHTML = `
      <div class="flex items-center gap-1.5 px-1 pb-1 pt-0.5 shrink-0">
        <span class="material-symbols-outlined text-[13px] text-sky-300">animation</span>
        <span class="font-mono text-[9.5px] font-bold text-zinc-200 uppercase tracking-wide">Clips</span>
        <span class="font-mono text-[8.5px] text-zinc-500 truncate">${escapeHtml(projectName)}</span>
        <div class="flex-1"></div>
        <span class="font-mono text-[8px] text-zinc-600">hover previews</span>
      </div>
      ${names.length ? names.map(n => row(n)).join('') + row('') : `
        <div class="px-2 py-3 font-mono text-[9.5px] text-zinc-500 text-center leading-snug">
          This asset has no clips yet.<br>ANIMATE (in BUILD) writes them.</div>`}`;
    document.body.appendChild(root);
    const r = root.getBoundingClientRect();
    let left = a.left, top = a.bottom + 6;
    if (left + r.width > window.innerWidth - 8) left = window.innerWidth - r.width - 8;
    if (left < 8) left = 8;
    if (top + r.height > window.innerHeight - 8) {
      top = a.top - r.height - 6;    // drop up when the screen ends
      if (top < 8) top = 8;          // never off the top either
    }
    // The final clamp: whatever happened above, the popup fits the screen.
    top = Math.min(top, Math.max(8, window.innerHeight - r.height - 8));
    root.style.left = Math.round(left) + 'px';
    root.style.top = Math.round(top) + 'px';

    // (2026.12.16-2) THE POPUP TAKES THE POINTER'S SIDE, FULLY. The
    // operator's report: "unable to scroll the list of animations
    // because it's not focused on them - the scroll zooms in and out.
    // Make sure that when I open the popup it can interact with the
    // scroll properly and click properly." Two things were wrong and
    // both are fixed this round:
    //
    //   1. The list never kept the wheel. One wheel tick over the rows
    //      scrolled the list one notch, and a capture-phase 'scroll'
    //      listener on window (registered below) saw THAT scroll and
    //      closed the popup - so the very first tick killed the popup,
    //      every further tick fell on the 3D viewport behind it, and
    //      the camera zoomed. The scroll-close now ignores scrolls that
    //      happen INSIDE the popup (see clipPickerScroll below).
    //   2. The popup never had focus, so nothing was "focused on the
    //      animations". The root is the scroll container, so focusing
    //      it puts the wheel AND the keyboard (arrows, PgUp/PgDn,
    //      Home/End) on the list, where they belong. No focus ring:
    //      focus here means input ownership, not a visual state.
    root.tabIndex = -1;
    root.style.outline = 'none';
    try { root.focus({ preventScroll: true }); } catch {}

    const previewName = n => { try { onHover(n || null); } catch {} };
    root.querySelectorAll('[data-cp-hover]').forEach(b => {
      b.addEventListener('mouseenter', () => previewName(b.dataset.cpHover));
      b.addEventListener('mouseleave', () => previewName(null));
    });
    root.querySelectorAll('[data-cp-pick]').forEach(b =>
      b.addEventListener('click', () => {
        const v = b.dataset.cpPick || '';
        clipPickerClose();
        onPick(v);
      }));
    root.querySelectorAll('[data-cp-edit]').forEach(b =>
      b.addEventListener('click', async e => {
        e.stopPropagation();
        const nm = b.dataset.cpEdit;
        clipPickerClose();
        previewName(null);
        await openClipEditor(projectId, projectName, nm);
      }));
    // outside / escape close. A scroll OUTSIDE the popup still closes
    // it (the anchor's own panel scrolled away, a fixed popup would sit
    // disconnected from its chip) - but the popup's OWN list scrolling
    // is the operator using the wheel on the list, exactly what the
    // popup is for, and it must never close itself over it again.
    setTimeout(() => {
      document.addEventListener('pointerdown', clipPickerOutside, true);
      window.addEventListener('keydown', clipPickerEsc, true);
      window.addEventListener('scroll', clipPickerScroll, true);
    }, 0);
    function clipPickerOutside(e) {
      if (!root.contains(e.target)) clipPickerClose();
    }
    function clipPickerEsc(e) { if (e.key === 'Escape') clipPickerClose(); }
    // (2026.12.16-2) THE SELF-SCROLL GUARD. 'scroll' does not bubble,
    // but a capture listener on window sees scrolls from EVERY element -
    // including this popup's own overflow-y-auto root. Before this
    // guard, wheeling over the rows fired a scroll event right here and
    // the popup closed itself instantly (then the viewport ate the rest
    // of the wheel and zoomed). A scroll whose target is inside the
    // popup is the list working; everything else still closes it.
    function clipPickerScroll(e) {
      if (root.contains(e.target)) return;   // the list itself - keep it open
      clipPickerClose();                     // the page/panel under us moved
    }
    root._cpCleanup = () => {
      previewName(null);
      document.removeEventListener('pointerdown', clipPickerOutside, true);
      window.removeEventListener('keydown', clipPickerEsc, true);
      window.removeEventListener('scroll', clipPickerScroll, true);
    };
    return clipPickerClose;
  }

  function clipPickerClose() {
    const root = document.getElementById('clip-picker-pop');
    if (root) {
      if (root._cpCleanup) { try { root._cpCleanup(); } catch {} }
      root.remove();
    }
  }
  window.openClipPicker = openClipPicker;
  window.clipPickerClose = clipPickerClose;
  window.__extractClipDsl = extractClipDsl;

  /* ------------------------------------------------------------------
   * (2026.12.6-1) THE MAIN STAGE'S CLIP DOOR.
   * "the bottom bar that's supposed to show the animations, I can't
   *  find it anywhere." The dock's clip chip was a bare <select> - clip
   *  names in a browser dropdown, no details, no preview, no edit. It
   *  is a door now: clicking the chip opens this picker anchored to it.
   *  Hovering a row plays that clip on the stage; clicking picks it;
   *  STAND STILL pauses; the pencil edits the clip's own lines as a new
   *  revision. The <select> itself still works for the keyboard crowd.
   * ------------------------------------------------------------------ */
  (function wireStageClipChip() {
    const chip = document.getElementById('anim-chip-btn');
    if (!chip) return;
    chip.addEventListener('click', e => {
      // (2026.12.15-2) The native <select> is permanently hidden now, so
      // EVERY click on the chip is a door to the real picker - clicking
      // the middle of the chip used to fall on the select and open the
      // browser's default dropdown instead. The guard stays for safety.
      if (e.target.closest('#anim-clip-select')) return;
      const p = getActiveProject();
      const clips = clipsOf();
      const was = activeClip;
      openClipPicker({
        anchor: chip,
        clips,
        current: activeClip,
        projectName: (p && p.name) || '',
        projectId: (p && p.id) || '',
        onPick: v => {
          if (!v) {                       // STAND STILL
            isPlaying = false;
            updatePlayIcon();
            poseBones();
            return;
          }
          activeClip = v;
          animTime = 0;
          const c = clipsOf()[v];
          animDuration = Math.max(0.01, (c && c.duration) || 0);
          isPlaying = true;
          updatePlayIcon();
          updateScrubberUI();
          poseBones();
          renderEventMarkers();
          syncClipPicker();
        },
        onHover: v => {
          // (2026.12.16-7) THE HOVER IS DETACHED NOW. This used to set
          // activeClip on the MAIN stage - "hover a clip row and the
          // stage plays that clip" - which interrupted whatever pose,
          // camera framing or bone inspection was in progress: the
          // operator's report was that hovering HIJACKS the model. The
          // preview is its own floating card (103-clip-hover.js): a
          // cloned rig in a 240x240 renderer looping the hovered clip,
          // events ticked on its own timeline, muted by default. The
          // main viewport's clip, pose and camera are never touched.
          const root = document.getElementById('clip-picker-pop');
          if (v && clipsOf()[v] && window.__clipHoverShow) {
            window.__clipHoverShow(v, root);
          } else if (window.__clipHoverHide) {
            window.__clipHoverHide();
          }
        },
      });
    });
  })();
