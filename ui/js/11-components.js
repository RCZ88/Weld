/* =====================================================================
 * DesignBridge Studio - 11-components.js
 * COMPONENT SELECTION - click a part, see its scope row; click several,
 * edit them together.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * COMPONENT SELECTION
   * A design is edited part by part, so a part has to be nameable. Clicking
   * one in the viewport or the list dims the rest, shows its measurements,
   * and scopes the next request to it by name.
   *
   * MULTI-PART SELECTION ("we should be able to select multiple parts to
   * edit"): ctrl/shift-click (list or viewport) builds a SET of parts, the
   * scope row names them all, and the PARTS BATCH bar (76-parts-batch.js)
   * offers recolor / move / scale / delete / copy across the whole set in
   * one command. `selectedPart` stays the primary (last-clicked) part so
   * every existing scoping keeps working.
   * ===================================================================== */
  const raycaster = (typeof THREE !== 'undefined' && THREE.Raycaster) ? new THREE.Raycaster() : null;
  window.selectedParts = window.selectedParts || new Set();

  function pickAt(e) {
    if (!HAS3D || !raycaster || !e) return;
    const r = renderer.domElement.getBoundingClientRect();
    const ndc = {
      x: ((e.clientX - r.left) / r.width) * 2 - 1,
      y: -((e.clientY - r.top) / r.height) * 2 + 1,
    };
    try {
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(Object.values(partMeshes), true);
      if (hits.length) {
        const nm = hits[0].object.userData.part || hits[0].object.name;
        selectPart(nm, e.shiftKey || e.ctrlKey || e.metaKey, nm === selectedPart);
      } else {
        selectPart(null);
      }
    } catch {}
  }

  /** name: the part; additive: ctrl/shift - add/remove from the SET;
   *  wasPrimary: true when the primary part was clicked again (in
   *  additive mode that REMOVES it from the set, like every checklist). */
  function selectPart(name, additive, wasPrimary) {
    setTimeout(() => { try { renderReuse(); } catch {} }, 0);
    const set = window.selectedParts;
    if (name && additive) {
      if (set.has(name)) { set.delete(name); if (selectedPart === name) selectedPart = null; }
      else { set.add(name); selectedPart = name; }
    } else if (name) {
      set.clear();
      set.add(name);
      selectedPart = name;
    } else {
      set.clear();
      selectedPart = null;
    }
    // Dim everything that is not the selection; full strength when nothing is.
    Object.entries(partMeshes).forEach(([nm, mesh]) => {
      const on = !set.size || set.has(nm);
      if (mesh.material) {
        mesh.material.opacity = on ? 1 : 0.16;
        mesh.material.transparent = !on;
      }
      if (mesh.userData.edges) {
        mesh.userData.edges.material.opacity = on ? (set.size ? 0.55 : 0.15) : 0.04;
      }
    });
    renderComponents();
    updateScopeRow();
    refreshPromptPreview();
    if (window.__renderPartsBatchBar) { try { window.__renderPartsBatchBar(); } catch {} }
  }

  function updateScopeRow() {
    const row = document.getElementById('scope-row');
    const nm = document.getElementById('scope-name');
    const scope = document.getElementById('operator-scope');
    const c = getActiveCommit();
    const set = window.selectedParts;
    if (set.size && row) {
      row.classList.remove('hidden');
      row.classList.add('flex');
      nm.textContent = set.size === 1
        ? [...set][0]
        : `${set.size} PARTS: ${[...set].slice(0, 3).join(', ')}${set.size > 3 ? '…' : ''}`;
    } else if (selectedPart) {
      row.classList.remove('hidden');
      row.classList.add('flex');
      nm.textContent = selectedPart;
    } else if (row) {
      row.classList.add('hidden');
      row.classList.remove('flex');
    }
    if (scope && c) {
      scope.textContent = set.size > 1
        ? `${set.size} PARTS SCOPED`
        : selectedPart
          ? `${selectedPart.toUpperCase()}`
          : `${c.tag} · WHOLE ASSET`;
    }
  }

  function renderComponents() {
    const card = document.getElementById('components-card');
    const list = document.getElementById('components-list');
    const count = document.getElementById('components-count');
    const m = state.mesh;
    const groups = (m && m.ok && m.groups) || [];
    const wrap = document.getElementById('comps-wrap');
    const sum = document.getElementById('comps-summary');
    const empty = document.getElementById('components-empty');
    const listEl = document.getElementById('components-list');
    // Empty is a state, not an absence: the disclosure stays, and says why
    // there is nothing in it.
    if (!groups.length) {
      card.classList.remove('hidden');
      if (wrap) wrap.classList.remove('hidden');
      if (empty) { empty.classList.remove('hidden'); empty.classList.add('flex'); }
      if (listEl) listEl.classList.add('hidden');
      if (sum) sum.textContent = 'none yet';
      return;
    }
    if (empty) { empty.classList.add('hidden'); empty.classList.remove('flex'); }
    if (listEl) listEl.classList.remove('hidden');
    if (wrap) wrap.classList.remove('hidden');
    const set = window.selectedParts;
    if (sum) sum.textContent = set.size
      ? (set.size === 1 ? `scoped to ${[...set][0]}` : `${set.size} parts scoped`)
      : (selectedPart ? `scoped to ${selectedPart}` : `${groups.length} available`);
    card.classList.remove('hidden');
    const label = groups[0].kind === 'bone' ? 'bones' : 'parts';
    count.textContent = `${groups.length} ${label}`;
    list.innerHTML = groups.map(g => {
      const on = set.size ? set.has(g.name) : g.name === selectedPart;
      const bx = g.box;
      const dims = bx
        ? [0, 1, 2].map(i => Math.round((bx[1][i] - bx[0][i]) * 100) / 100).join('×')
        : '—';
      return `
        <div class="comp-row w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-left tactile-btn ${on ? 'bg-white/15 border-white/25' : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.08]'}" data-comp="${escapeHtml(g.name)}">
          <div class="flex items-center gap-1.5 min-w-0 pointer-events-none">
            <span class="w-3 h-3 rounded-[4px] border flex items-center justify-center shrink-0 ${on ? 'bg-emerald-400/90 border-emerald-300' : 'border-white/25'}" title="ctrl/shift-click to add this part to the multi-selection">
              ${on ? '<span class="material-symbols-outlined text-[10px] text-zinc-900">check</span>' : ''}
            </span>
            <span class="material-symbols-outlined text-[12px] ${on ? 'text-white' : 'text-zinc-500'}">${g.kind === 'bone' ? 'skeleton' : 'deployed_code'}</span>
            <span class="font-mono text-[11px] ${on ? 'text-white font-semibold' : 'text-zinc-300'} truncate">${escapeHtml(g.name)}</span>
            ${g.parent ? `<span class="font-mono text-[9.5px] text-zinc-500 shrink-0">← ${escapeHtml(g.parent)}</span>` : ''}
          </div>
          <span class="font-mono text-[9.5px] text-zinc-500 shrink-0 pointer-events-none">${escapeHtml(dims)}</span>
        </div>`;
    }).join('');
    list.querySelectorAll('.comp-row').forEach(b => b.addEventListener('click', e => {
      const nm = b.dataset.comp;
      // ctrl/shift-click = multi-select; a plain click = the single
      // selection, exactly as before.
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        selectPart(nm, true);
      } else {
        selectPart(nm === selectedPart && window.selectedParts.size <= 1 ? null : nm);
      }
    }));
  }

  document.getElementById('scope-clear').addEventListener('click', () => selectPart(null));

  /* The hardware panel's numbers are measured live by 62-hw-stats.js
   * (renderer.info, the render loop's own clock, the WebGL renderer
   * string); nothing is painted from here any more. updateHardwarePanel
   * still exists - defined by that module - for this file's callers. */
