/* =====================================================================
 * DesignBridge Studio - 04-pods.js
 * D. Spring-physics pod resizer for the left/right panels.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * D. SPRING-PHYSICS POD RESIZER
   * ===================================================================== */
  class PodResizer {
    constructor() {
      this.key = 'designbridge.pods.v3';
      this.panes = {
        left: {
          cssVar: '--left-pod-w', defaultW: 300, min: 252, max: 460,
          current: 300, target: 300, velocity: 0, collapsed: false, lastOpen: 300,
          contentEl: document.getElementById('left-pod-content'),
          collapsedEl: document.getElementById('left-pod-collapsed'),
        },
        right: {
          cssVar: '--right-pod-w', defaultW: 430, min: 350, max: 660,
          current: 430, target: 430, velocity: 0, collapsed: false, lastOpen: 430,
          contentEl: document.getElementById('right-slab-content'),
          collapsedEl: document.getElementById('right-slab-collapsed'),
        },
      };
      this.springs = { drag: { k: 420, c: 34 }, settle: { k: 260, c: 26 } };
      this.drag = null; this.raf = null; this.last = 0;
      this._restore(); this._fitViewport(); this._bind(); this._apply();
    }
    /* A window narrower than the defaults assumes the pods are allowed to
     * eat the stage. They are not: the studio must fit whatever aspect
     * ratio it lands in, so on first paint every pane is trimmed until
     * the two pods plus a usable middle coexist. Small windows get
     * proportionally smaller pods, never pods that push off screen. */
    _fitViewport() {
      const vw = window.innerWidth || 1440;
      let trimmed = false;
      for (const side of ['left', 'right']) {
        const p = this.panes[side];
        const budget = side === 'left' ? 0.21 : 0.30;   // of the viewport
        const cap = Math.max(p.min, Math.round(vw * budget));
        if (!p.collapsed && p.target > cap) {
          p.target = p.lastOpen = cap;
          trimmed = true;
        }
        p.target = Math.max(p.min, Math.min(this._max(side), p.target));
      }
      // The spring only moves when the loop runs; a trimmed target with
      // no loop paints the old width until the next drag.
      if (trimmed) { this.panes.left.current = this.panes.left.target;
                     this.panes.right.current = this.panes.right.target; }
    }
    _bind() {
      document.querySelectorAll('.pod-resizer').forEach(handle => {
        const side = handle.dataset.resize;
        handle.addEventListener('pointerdown', e => {
          e.preventDefault();
          handle.setPointerCapture(e.pointerId);
          handle.classList.add('dragging');
          this.drag = { side, startX: e.clientX, startW: this.panes[side].target, handle };
          this._loop();
        });
        handle.addEventListener('pointermove', e => {
          if (!this.drag || this.drag.side !== side) return;
          const p = this.panes[side];
          const dx = e.clientX - this.drag.startX;
          const raw = side === 'left' ? this.drag.startW + dx : this.drag.startW - dx;
          p.target = Math.max(p.min, Math.min(this._max(side), raw));
          p.lastOpen = p.target;
          this._loop();
        });
        const end = () => {
          if (!this.drag || this.drag.side !== side) return;
          this.drag.handle.classList.remove('dragging');
          this.drag = null; this._save();
        };
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
        handle.addEventListener('dblclick', () => {
          const p = this.panes[side];
          p.target = p.lastOpen = p.defaultW; p.velocity = 140;
          this._save(); this._loop();
          toast('POD RESET', `${side.toUpperCase()} panel back to studio default`);
        });
      });
      window.addEventListener('resize', () => {
        for (const side of ['left', 'right']) {
          const p = this.panes[side];
          if (!p.collapsed) p.target = Math.min(p.target, this._max(side));
        }
        this._loop();
      });
    }
    setCollapsed(side, collapse, silent = false) {
      const p = this.panes[side];
      p.collapsed = collapse;
      if (collapse) {
        p.contentEl.classList.add('hidden');
        p.collapsedEl.classList.remove('hidden');
        p.collapsedEl.classList.add('flex');
      } else {
        p.collapsedEl.classList.add('hidden');
        p.collapsedEl.classList.remove('flex');
        p.contentEl.classList.remove('hidden');
        p.current = Math.max(p.min - 40, 180);
        p.target = Math.max(p.min, Math.min(this._max(side), p.lastOpen));
        p.velocity = 520; this._loop();
      }
      if (!silent) this._save();
    }
    toggle(side) { this.setCollapsed(side, !this.panes[side].collapsed); }
    _max(side) {
      const other = side === 'left' ? 'right' : 'left';
      const ow = this.panes[other].collapsed ? 140 : this.panes[other].target;
      return Math.max(this.panes[side].min, Math.min(this.panes[side].max, window.innerWidth - ow - 340));
    }
    _loop() {
      if (this.raf) return;
      this.last = performance.now();
      const tick = now => {
        const dt = Math.min((now - this.last) / 1000, 0.032);
        this.last = now;
        let moving = false;
        for (const side of ['left', 'right']) {
          const p = this.panes[side];
          if (p.collapsed) continue;
          const dragging = this.drag && this.drag.side === side;
          const { k, c } = dragging ? this.springs.drag : this.springs.settle;
          const disp = p.current - p.target;
          p.velocity += (-k * disp - c * p.velocity) * dt;
          p.current += p.velocity * dt;
          if (Math.abs(disp) > 0.25 || Math.abs(p.velocity) > 0.5 || dragging) moving = true;
          else { p.current = p.target; p.velocity = 0; }
        }
        this._apply();
        this.raf = moving ? requestAnimationFrame(tick) : null;
      };
      this.raf = requestAnimationFrame(tick);
    }
    _apply() {
      for (const side of ['left', 'right']) {
        const p = this.panes[side];
        document.documentElement.style.setProperty(p.cssVar, `${p.current.toFixed(2)}px`);
      }
    }
    _save() {
      const leftWidth = Math.round(this.panes.left.lastOpen);
      const rightWidth = Math.round(this.panes.right.lastOpen);
      const leftCollapsed = !!this.panes.left.collapsed;
      const rightCollapsed = !!this.panes.right.collapsed;
      try {
        localStorage.setItem(this.key, JSON.stringify({
          left: { w: leftWidth, c: leftCollapsed }, right: { w: rightWidth, c: rightCollapsed },
        }));
      } catch {}
      syncSettings({ leftWidth, rightWidth, leftCollapsed, rightCollapsed });
    }
    _restore() {
      try {
        const s = JSON.parse(localStorage.getItem(this.key));
        if (!s) return;
        for (const side of ['left', 'right']) {
          if (!s[side]) continue;
          this.panes[side].lastOpen = s[side].w || this.panes[side].defaultW;
          this.panes[side].current = this.panes[side].target = this.panes[side].lastOpen;
          if (s[side].c) this.setCollapsed(side, true, true);
        }
      } catch {}
    }
  }
  const pods = new PodResizer();

