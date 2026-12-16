/* =====================================================================
 * DesignBridge Studio - 97-livelint.js
 * THE LIVE COMPILER - errors while you type, from the real judge.
 *                                               (2026.12.15-4)
 *
 * "make a compiler maybe that can show the errors real time."
 *
 * ONE endpoint, ONE judge: POST /api/lint runs the REAL compiler on the
 * draft, in memory, and returns its diagnostics with line numbers. The
 * live view is therefore never a second opinion - what the chip says is
 * exactly what COMMIT EDIT will get. Nothing is saved; no revision is
 * created; the compile-and-save door is untouched.
 *
 * Surfaces:
 *   - The SOURCE tab's DIRECT EDITOR: a LIVE chip (PASS / N errors /
 *     compiling... / offline), a diagnostics panel (every error and its
 *     FIX line; click a row to jump to the line), and red rails on the
 *     bad lines inside the editor itself (dbCodeSetErrors, 95-syntax.js).
 *   - The BOTANY editor gets the same red rails (no chip of its own - it
 *     lives inside the NATURE tab, and errors tint the editor directly).
 *   - The HEAD preview toggle: the committed source folds away so the
 *     editor owns the tab's space.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const DB_LINT_DELAY_MS = 280;      // typing cadence; the compile itself is <10ms
  const dbLintTimers = new WeakMap();

  function dbLintChipEl() { return document.getElementById('live-lint-chip'); }

  function dbLintSetChip(mode, text) {
    const chip = dbLintChipEl();
    if (!chip) return;
    chip.className = 'px-2 py-0.5 rounded-full font-mono text-[10px] border whitespace-nowrap ' +
      (mode === 'ok' ? 'db-lint-chip-ok'
        : mode === 'bad' ? 'db-lint-chip-bad'
        : mode === 'wait' ? 'db-lint-chip-wait'
        : 'text-zinc-400 border-white/10 bg-white/[0.05]');
    chip.textContent = text;
  }

  function dbLintKindText(data) {
    const el = document.getElementById('live-lint-kind');
    if (!el) return;
    if (!data) { el.textContent = '—'; return; }
    const parts = [String(data.kind || '?')];
    if (data.bounds) parts.push(String(data.bounds));
    el.textContent = parts.join(' · ');
  }

  function dbLintRender(data) {
    const panel = document.getElementById('live-lint-panel');
    dbLintKindText(data);
    if (!panel) return;
    const errs = (data && data.errors) || [];
    const warns = (data && data.warnings) || [];
    if (!errs.length && !warns.length) {
      panel.classList.add('hidden');
      panel.innerHTML = '';
      return;
    }
    panel.classList.remove('hidden');
    const rows = [];
    if (errs.length) {
      rows.push(`<div class="db-lint-head">${errs.length} error${errs.length > 1 ? 's' : ''} — click a row to jump to its line</div>`);
    }
    const item = (d, isWarn) => `
      <div class="db-lint-item${isWarn ? ' db-lint-warn' : ''}" data-line="${d.line || 0}">
        <span class="db-lint-line">${isWarn ? 'W' : 'E'}${d.line || 0}</span>
        <span class="db-lint-msg">${escapeHtml(d.message || '')}${d.fix
          ? ` <span class="db-lint-fix">— FIX: ${escapeHtml(d.fix)}</span>` : ''}</span>
      </div>`;
    errs.forEach(d => rows.push(item(d, false)));
    warns.slice(0, 12).forEach(d => rows.push(item(d, true)));
    panel.innerHTML = rows.join('');
  }

  /** Select and scroll to a 1-based line, flashing it. */
  function dbLintJump(ta, line) {
    if (!ta || !(line > 0)) return;
    const lines = ta.value.split('\n');
    if (line > lines.length) return;
    let start = 0;
    for (let i = 0; i < line - 1; i++) start += lines[i].length + 1;
    const end = start + (lines[line - 1] || '').length;
    ta.focus();
    ta.setSelectionRange(start, end);
    const cs = getComputedStyle(ta);
    const lh = parseFloat(cs.lineHeight) || 21;
    ta.scrollTop = Math.max(0, (line - 3) * lh);
    if (ta._dbCode && ta._dbCode.sync) ta._dbCode.sync();
  }

  async function dbLintRun(ta, withChip) {
    const src = ta.value;
    if (!src.trim()) {
      if (withChip) dbLintSetChip('', 'LIVE · idle');
      dbLintRender(null);
      if (window.dbCodeSetErrors) dbCodeSetErrors(ta, []);
      return;
    }
    if (withChip) dbLintSetChip('wait', 'LIVE · compiling…');
    try {
      const data = await apiCall('/api/lint',
        { method: 'POST', body: JSON.stringify({ source: src }) }, true);
      if (ta.value !== src) return;            // a reply for an older draft
      const errs = (data && data.errors) || [];
      const warns = (data && data.warnings) || [];
      if (withChip) {
        if (data && data.status === 'PASS' && !errs.length) {
          dbLintSetChip('ok', `LIVE · PASS${data.bounds ? ' · ' + data.bounds : ''}`);
        } else {
          dbLintSetChip('bad',
            `LIVE · ${errs.length} error${errs.length > 1 ? 's' : ''}` +
            (warns.length ? ` · ${warns.length} warn` : ''));
        }
      }
      dbLintRender(data);
      if (window.dbCodeSetErrors) {
        dbCodeSetErrors(ta, errs.map(d => d.line).filter(l => l > 0));
      }
    } catch (err) {
      if (withChip) dbLintSetChip('', 'LIVE · offline');
    }
  }

  function dbLintAttach(ta, withChip) {
    if (!ta || ta.dataset.dbLint === '1') return;
    ta.dataset.dbLint = '1';
    ta.addEventListener('input', () => {
      clearTimeout(dbLintTimers.get(ta));
      dbLintTimers.set(ta, setTimeout(() => dbLintRun(ta, withChip), DB_LINT_DELAY_MS));
    });
  }
  window.dbLintAttach = dbLintAttach;

  /* ---- the SOURCE tab's own surfaces ---------------------------------- */
  (function dbLintBoot() {
    const editor = document.getElementById('direct-dsl-editor');
    if (editor) {
      dbLintAttach(editor, true);
      // First paint when the tab is opened, so a loaded draft is judged
      // immediately instead of waiting for the first keystroke.
      const tabBtn = document.querySelector('[data-tab="dsl"]')
        || document.querySelector('[data-panel="dsl"]');
      const once = () => {
        clearTimeout(dbLintTimers.get(editor));
        dbLintTimers.set(editor, setTimeout(() => dbLintRun(editor, true), 60));
      };
      if (tabBtn) tabBtn.addEventListener('click', once);
      editor.addEventListener('focus', once, { once: false });
    }
    const botany = document.getElementById('botany-spec');
    if (botany) dbLintAttach(botany, false);

    // The HEAD toggle: fold the committed source away so the editor owns
    // the tab's space. The button keeps its own label state.
    const toggle = document.getElementById('dsl-well-toggle');
    const wrap = document.getElementById('dsl-well-wrap');
    if (toggle && wrap) {
      let open = true;
      toggle.addEventListener('click', () => {
        open = !open;
        wrap.classList.toggle('hidden', !open);
        toggle.textContent = open ? 'HEAD ▾' : 'HEAD ▸';
      });
    }

    // Clicking a diagnostic row jumps to its line in the editor.
    const panel = document.getElementById('live-lint-panel');
    if (panel && editor) {
      panel.addEventListener('click', e => {
        const row = e.target.closest('.db-lint-item');
        if (!row) return;
        dbLintJump(editor, parseInt(row.dataset.line || '0', 10) || 0);
      });
    }
  })();
