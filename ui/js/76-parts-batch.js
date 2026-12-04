/* =====================================================================
 * DesignBridge Studio - 76-parts-batch.js
 * THE PARTS BATCH BAR - several parts selected, one command.
 *
 * "we should be able to select multiple parts to edit." Selecting parts
 * (ctrl/shift-click in the list or the viewport) only DIMMED them - there
 * was nothing to DO with the set. This bar appears under the components
 * card whenever more than one part is selected, and offers the edits a
 * set actually wants:
 *
 *   RECOLOR  every selected part's colour -> one hex
 *   MOVE     every selected part + (dx, dy, dz)
 *   SCALE    every selected part around its own centre x factor
 *   DELETE   the selected parts' sections
 *   COPY     their DSL lines (for a chat or a reuse block)
 *
 * Every write is a transform on the document's own text, filed as the
 * asset's NEXT REVISION by /api/parts/action - the compiler judges the
 * result, so a bad edit is a visible FAIL, never a silent drop.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  (function partsBatchBar() {
    let bar = null;

    function ensureBar() {
      if (bar) return bar;
      const host = document.getElementById('comps-wrap')
        || document.getElementById('components-card');
      if (!host) return null;
      bar = document.createElement('div');
      bar.id = 'parts-batch-bar';
      bar.className = 'hidden flex-col gap-1.5 px-2.5 py-2 rounded-xl bg-emerald-400/[0.07] border border-emerald-400/25';
      host.insertAdjacentElement('afterend', bar);
      return bar;
    }

    window.__renderPartsBatchBar = function renderPartsBatchBar() {
      const b = ensureBar();
      if (!b) return;
      const set = window.selectedParts || new Set();
      if (set.size < 2 || !state.mesh || !state.mesh.ok) {
        b.classList.add('hidden');
        b.classList.remove('flex');
        return;
      }
      const p = getActiveProject();
      if (!p) { b.classList.add('hidden'); b.classList.remove('flex'); return; }
      const names = [...set];
      b.classList.remove('hidden');
      b.classList.add('flex');
      b.innerHTML = `
        <div class="flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[13px] text-emerald-300">checklist</span>
          <span class="font-mono text-[9.5px] font-bold text-emerald-200 uppercase tracking-wider">
            ${names.length} parts selected</span>
          <span class="font-mono text-[8.5px] text-zinc-500 truncate">${escapeHtml(names.join(', '))}</span>
          <div class="flex-1"></div>
          <button id="pb-clear" class="px-1.5 py-0.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.15] border border-white/10 font-mono text-[8.5px] font-semibold text-zinc-300 tactile-btn">CLEAR</button>
        </div>
        <div class="grid grid-cols-5 gap-1">
          ${[
            ['recolor', 'format_color_fill', 'RECOLOR', 'One colour for every selected part'],
            ['move', 'open_with', 'MOVE', 'Offset every selected part by (dx, dy, dz)'],
            ['scale', 'open_in_full', 'SCALE', 'Scale every selected part around its own centre'],
            ['delete', 'delete', 'DELETE', 'Remove the selected parts from the document', true],
            ['copy', 'content_copy', 'COPY', 'Copy the selected parts DSL lines', false],
          ].map(([id, icon, label, title, danger]) => `
            <button id="pb-${id}" title="${escapeHtml(title)}"
              class="flex flex-col items-center gap-0.5 py-1.5 rounded-xl border font-mono text-[8.5px] font-bold tactile-btn ${
                danger ? 'bg-red-500/10 hover:bg-red-500/20 border-red-400/25 text-red-300'
                       : 'bg-white/[0.06] hover:bg-white/[0.15] border-white/10 text-zinc-100'}">
              <span class="material-symbols-outlined text-[14px]">${icon}</span>${label}
            </button>`).join('')}
        </div>
        <div class="font-mono text-[8.5px] text-zinc-500 leading-snug">
          Each edit files as this asset's next revision - the compiler judges it, and the previous
          state is one checkout away. Structures: the parts are materials; recolor works on them.</div>`;
      b.querySelector('#pb-clear').addEventListener('click', () => selectPart(null));
      b.querySelector('#pb-recolor').addEventListener('click', () => pbRecolor(p, names));
      b.querySelector('#pb-move').addEventListener('click', () => pbMove(p, names));
      b.querySelector('#pb-scale').addEventListener('click', () => pbScale(p, names));
      b.querySelector('#pb-delete').addEventListener('click', () => pbDelete(p, names));
      b.querySelector('#pb-copy').addEventListener('click', () => pbCopy(p, names));
    };

    async function pbRun(p, action, extra, doneLabel) {
      busyOn(doneLabel.toUpperCase() + '…', `${extra.parts.length} part(s)`);
      try {
        const boot = await apiCall('/api/parts/action', {
          method: 'POST',
          body: JSON.stringify({ projectId: p.id, action, ...extra }),
        });
        await afterMutation(boot, doneLabel,
          `${(extra.parts || []).length} part(s) edited - filed as a new revision`,
          'ok');
      } catch (err) { toast(doneLabel + ' FAILED', err.message, 'err'); }
      finally { busyOff(); }
    }

    async function pbRecolor(p, parts) {
      const color = await askText({
        title: `RECOLOR ${parts.length} PARTS`, icon: 'format_color_fill',
        label: 'One colour for every selected part', placeholder: '#C25B4A',
        help: 'Every color= in every selected part becomes this hex - the next revision.',
        confirmLabel: 'RECOLOR',
      });
      if (color === null) return;
      if (!/^#[0-9A-Fa-f]{6}$/.test(color.trim())) {
        toast('NOT A COLOUR', 'Type it as #RRGGBB.', 'warn'); return;
      }
      await pbRun(p, 'recolor', { parts, color: color.trim() }, 'PARTS RECOLORED');
    }

    async function pbMove(p, parts) {
      const d = await askText({
        title: `MOVE ${parts.length} PARTS`, icon: 'open_with',
        label: 'Offset (dx, dy, dz)', placeholder: '0, 2, 0',
        help: 'Every from/to/at/pivot/offset in the selected parts shifts by this much - one new revision.',
        confirmLabel: 'MOVE',
      });
      if (d === null) return;
      const nums = String(d).split(',').map(v => parseFloat(v.trim()));
      if (nums.length !== 3 || nums.some(isNaN)) {
        toast('NOT AN OFFSET', 'Type it as dx, dy, dz - e.g. 0, 2, 0.', 'warn'); return;
      }
      await pbRun(p, 'move', { parts, d: nums }, 'PARTS MOVED');
    }

    async function pbScale(p, parts) {
      const f = await askText({
        title: `SCALE ${parts.length} PARTS`, icon: 'open_in_full',
        label: 'The factor (each part scales around its own centre)', placeholder: '1.25',
        help: 'Positions and sizes of each selected part multiply by this, around that part\'s own centre - one new revision.',
        confirmLabel: 'SCALE',
      });
      if (f === null) return;
      const v = parseFloat(String(f).trim());
      if (isNaN(v) || v < 0.1 || v > 10) {
        toast('NOT A FACTOR', 'A number between 0.1 and 10.', 'warn'); return;
      }
      await pbRun(p, 'scale', { parts, factor: v }, 'PARTS SCALED');
    }

    async function pbDelete(p, parts) {
      if (!await askConfirm({
        title: `DELETE ${parts.length} PARTS?`, danger: true,
        body: parts.join(', ') + '\n\nThe parts\' sections leave the document. '
          + 'Filed as a new revision - the old one is one checkout away.',
        confirmLabel: 'DELETE',
      })) return;
      await pbRun(p, 'delete', { parts }, 'PARTS DELETED');
    }

    async function pbCopy(p, parts) {
      try {
        const r = await apiCall('/api/parts/action', {
          method: 'POST',
          body: JSON.stringify({ projectId: p.id, action: 'copy', parts }),
        });
        if (r && r.ok !== false && r.text) {
          await copyTextRobust(r.text);
          toast('PART DSL COPIED', `${parts.length} part section(s) - paste them anywhere.`, 'ok');
        } else {
          toast('NOTHING COPIED', (r && r.missing) ? 'missing: ' + r.missing.join(', ') : 'No such parts.', 'warn');
        }
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    }

    // Re-paint on every stage load + selection change: the bar follows the
    // asset on stage and the parts picked in it.
    const mo = new MutationObserver(() => window.__renderPartsBatchBar());
    const comps = document.getElementById('components-card');
    if (comps) mo.observe(comps, { childList: true, subtree: false });
    window.__renderPartsBatchBar();
  })();
