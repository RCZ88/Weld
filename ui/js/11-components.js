/* =====================================================================
 * DesignBridge Studio - 11-components.js
 * Component selection - click a part, see its scope row.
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
   * ===================================================================== */
  const raycaster = (typeof THREE !== 'undefined' && THREE.Raycaster) ? new THREE.Raycaster() : null;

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
        selectPart(nm === selectedPart ? null : nm);
      } else {
        selectPart(null);
      }
    } catch {}
  }

  function selectPart(name) {
    // The reuse card's primary action names the selected part, so it has to
    // follow the selection rather than wait for the next full render.
    setTimeout(() => { try { renderReuse(); } catch {} }, 0);
    selectedPart = name || null;
    // Dim everything that is not the selection; full strength when nothing is.
    Object.entries(partMeshes).forEach(([nm, mesh]) => {
      const on = !selectedPart || nm === selectedPart;
      if (mesh.material) {
        mesh.material.opacity = on ? 1 : 0.16;
        mesh.material.transparent = !on;
      }
      if (mesh.userData.edges) {
        mesh.userData.edges.material.opacity = on ? (selectedPart ? 0.55 : 0.15) : 0.04;
      }
    });
    renderComponents();
    updateScopeRow();
    refreshPromptPreview();
  }

  function updateScopeRow() {
    const row = document.getElementById('scope-row');
    const nm = document.getElementById('scope-name');
    const scope = document.getElementById('operator-scope');
    const c = getActiveCommit();
    if (selectedPart) {
      row.classList.remove('hidden');
      row.classList.add('flex');
      nm.textContent = selectedPart;
    } else {
      row.classList.add('hidden');
      row.classList.remove('flex');
    }
    if (scope && c) {
      scope.textContent = selectedPart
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
    if (sum) sum.textContent = selectedPart ? `scoped to ${selectedPart}` : `${groups.length} available`;
    card.classList.remove('hidden');
    const label = groups[0].kind === 'bone' ? 'bones' : 'parts';
    count.textContent = `${groups.length} ${label}`;
    list.innerHTML = groups.map(g => {
      const on = g.name === selectedPart;
      const bx = g.box;
      const dims = bx
        ? [0, 1, 2].map(i => Math.round((bx[1][i] - bx[0][i]) * 100) / 100).join('×')
        : '—';
      return `
        <button class="comp-row w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-left tactile-btn ${on ? 'bg-white/15 border-white/25' : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.08]'}" data-comp="${escapeHtml(g.name)}">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="material-symbols-outlined text-[12px] ${on ? 'text-white' : 'text-zinc-500'}">${g.kind === 'bone' ? 'skeleton' : 'deployed_code'}</span>
            <span class="font-mono text-[11px] ${on ? 'text-white font-semibold' : 'text-zinc-300'} truncate">${escapeHtml(g.name)}</span>
            ${g.parent ? `<span class="font-mono text-[9.5px] text-zinc-500 shrink-0">← ${escapeHtml(g.parent)}</span>` : ''}
          </div>
          <span class="font-mono text-[9.5px] text-zinc-500 shrink-0">${escapeHtml(dims)}</span>
        </button>`;
    }).join('');
    list.querySelectorAll('.comp-row').forEach(b => b.addEventListener('click', () => {
      const nm = b.dataset.comp;
      selectPart(nm === selectedPart ? null : nm);
    }));
  }

  document.getElementById('scope-clear').addEventListener('click', () => selectPart(null));

  function updateHardwarePanel() {
    const p = getActiveProject();
    const m = state.mesh;
    const tris = (m && m.triangles) || 0;
    const kb = Math.max(0, (m && m.positions ? m.positions.length * 4 * 2 / 1024 : 0));
    const mb = kb / 1024;
    const pct = Math.max(0, Math.min(1, mb / 128));
    const lit = Math.round(pct * 12);
    document.getElementById('hw-tris').textContent = tris ? tris.toLocaleString() : '—';
    document.getElementById('hw-queue').textContent = p ? String(commitCountOf(p)) : '—';
    document.getElementById('hw-vram').textContent = `${mb.toFixed(2)} / 128 MB`;
    document.getElementById('hw-bus').textContent = `${(kb / Math.max(1, frameMs) * 1.2).toFixed(1)} MB/s BUS`;
    const segs = document.getElementById('hw-segments');
    segs.innerHTML = Array.from({ length: 12 }, (_, i) =>
      i < Math.max(1, lit)
        ? `<div class="h-2 rounded-sm bg-emerald-400 shadow-[0_0_6px_#10b981]"></div>`
        : `<div class="h-2 rounded-sm bg-white/10"></div>`
    ).join('');
  }

