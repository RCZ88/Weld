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
 *
 * (2026.12.21-3) THE ERRORS ARE COPYABLE AND THEY RIDE THE REPORT.
 * The panel header carries a COPY ERRORS button (strata.fixpack.v1:
 * every row, its source line, its FIX hint, plus the fix JSON - the
 * operator pastes it straight to the AI), and the same rows paint the
 * REPORT tab as a LIVE DRAFT block while the draft differs from the
 * committed head, so "what is wrong" is one tab away, not buried in
 * a chip. The last lint result rides window.DB_LINT_LAST.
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

  /* The last live verdict - the REPORT tab reads it (paintCompilerReport,
   * 15-render.js) so the draft's errors are shown there too, and the fix
   * package builder reads the editor's source for the real lines. */
  window.DB_LINT_LAST = null;

  function dbLintPackageName() {
    const p = (typeof getActiveProject === 'function') ? getActiveProject() : null;
    return (p && p.name) || 'the draft in the SOURCE editor';
  }

  function dbLintFixPackage() {
    const last = window.DB_LINT_LAST;
    const editor = document.getElementById('direct-dsl-editor');
    return {
      name: dbLintPackageName(),
      kind: (last && last.kind) || '',
      status: 'FAIL',
      errors: (last && last.errors) || [],
      warnings: (last && last.warnings) || [],
      source: editor ? editor.value : '',
    };
  }

  function dbLintRender(data) {
    const panel = document.getElementById('live-lint-panel');
    dbLintKindText(data);
    const errs = (data && data.errors) || [];
    const warns = (data && data.warnings) || [];
    const editor = document.getElementById('direct-dsl-editor');
    const dirty = !!(editor && editor.value.trim()
      && data && (data.errors || []).length);
    window.DB_LINT_LAST = dirty
      ? { errors: errs, warnings: warns, kind: (data && data.kind) || '', ts: Date.now() }
      : null;
    if (typeof paintCompilerReport === 'function') { try { paintCompilerReport(); } catch {} }
    if (!panel) return;
    if (!errs.length && !warns.length) {
      panel.classList.add('hidden');
      panel.innerHTML = '';
      return;
    }
    panel.classList.remove('hidden');
    const rows = [];
    if (errs.length) {
      rows.push(`<div class="db-lint-head flex items-center gap-2">
        <span class="flex-1 min-w-0">${errs.length} error${errs.length > 1 ? 's' : ''} — click a row to jump to its line</span>
        <button id="db-lint-copy" class="px-2 py-0.5 rounded-full bg-red-400/15 hover:bg-red-400/30 border border-red-400/35 font-mono text-[9px] font-bold text-red-100 tactile-btn shrink-0" title="Copy every error as a strata.fixpack.v1 - the rows, the source lines, the FIX hints and the fix JSON - to paste to your AI">COPY ERRORS</button>
      </div>`);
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

    // Clicking a diagnostic row jumps to its line in the editor; the
    // COPY ERRORS button in the header copies the fix package instead.
    const panel = document.getElementById('live-lint-panel');
    if (panel && editor) {
      panel.addEventListener('click', e => {
        if (e.target.closest('#db-lint-copy')) {
          e.stopPropagation();
          copyFixPackage('the live draft', dbLintFixPackage());
          return;
        }
        const row = e.target.closest('.db-lint-item');
        if (!row) return;
        dbLintJump(editor, parseInt(row.dataset.line || '0', 10) || 0);
      });
    }
  })();
  window.dbLintFixPackage = dbLintFixPackage;
