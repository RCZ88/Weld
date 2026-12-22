/* =====================================================================
 * DesignBridge Studio - 118-fixpack.js
 * THE FIX PACKAGE - every compile-error surface copies the same thing.
 *                                        (2026.12.21-3)
 *
 * "the errors on the compile source section is not shown on the report
 *  and im unable to copy those errors - make sure im able to copy it
 *  and paste the fix json or something. basically be able to copy ALL
 *  THE ERRORS."
 *
 * An error the operator cannot copy is an error their AI never sees.
 * Every surface that shows compile errors - the live-lint panel under
 * the SOURCE editor, the REPORT tab, the intake receipt, the scope
 * compile - hands them through ONE format, strata.fixpack.v1:
 *
 *   - a readable half: one row per error, its line number, the REAL
 *     source line when the source is at hand, and the compiler's FIX
 *     hint verbatim;
 *   - a machine half: the same errors as one fenced JSON block, so the
 *     AI that receives the paste can parse the rows without scraping
 *     prose - and the operator can paste "the fix JSON" they asked for.
 *
 * Nothing is invented here: the message and the FIX line are the
 * compiler's own words, whatever door they arrived by.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  const FIXPACK_FORMAT = 'strata.fixpack.v1';

  /** The source line a 1-based line number points at, or ''. */
  function dbFixSourceLine(source, line) {
    const n = parseInt(line, 10);
    if (!(n > 0) || source == null) return '';
    const rows = String(source).replace(/\r\n/g, '\n').split('\n');
    if (n > rows.length) return '';
    return rows[n - 1].trim().slice(0, 160);
  }

  /** Parse a compiler REPORT's text back into structured rows - the
   *  format every compiler emits:
   *      [ERROR] line 3: box needs from= and to= corners
   *              FIX: box from=(-4,0,-2) to=(4,12,2) color=#8a5a3a
   *  Used where only the report text is at hand (the commit's report,
   *  the scope-compile rows), so the fix package never has to say
   *  "see the report" - it carries the rows themselves.
   *
   *  A report names the same problem twice on purpose (the ERRORS block
   *  and the SYNTAX ERRORS block repeat each other), so (sev, line,
   *  message) triples are DEDUPED - exactly like the server's parser
   *  (studio.util.parse_report_errors), so both doors count the same
   *  rows and a copied package never lists one problem as two. */
  function dbFixRowsFromReport(reportText, limit = 30) {
    const rows = [];
    const seen = new Set();
    const rowRe = /^\s*\[(ERROR|SYNTAX|WARN(?:ING)?|GEOMETRY)\]\s*(?:line\s+(\d+)\s*:\s*)?(.+)$/;
    const fixRe = /^\s{6,}(?:FIX|fix|WHY|why)\s*:\s*(.+)$/;
    let cur = null;
    const keep = () => {
      if (!cur) return;
      const key = cur.sev + '|' + (cur.line || 0) + '|' + cur.message;
      if (!seen.has(key)) { seen.add(key); rows.push(cur); }
    };
    for (const raw of String(reportText || '').split('\n')) {
      const m = rowRe.exec(raw);
      if (m) {
        keep();
        cur = { sev: m[1] === 'WARN' || m[1] === 'WARNING' ? 'WARN' : 'ERROR',
                line: m[2] ? parseInt(m[2], 10) : 0,
                message: m[3].trim() };
        continue;
      }
      const f = fixRe.exec(raw);
      if (f && cur && !cur.fix) { cur.fix = f[1].trim(); continue; }
      // a line that is neither a new row nor a fix hint closes the row
      if (cur && raw.trim() && !/^\s{6,}/.test(raw)) { keep(); cur = null; }
    }
    keep();
    return rows.slice(0, limit);
  }

  /** One package as text: the readable rows, then the JSON block.
   *  pkg = {name, kind, status?, errors:[{line,message,fix?}], warnings?,
   *         source?, report?} - errors win; a report is parsed as the
   *  fallback when no structured rows ride along. */
  function dbFixPackageText(pkg) {
    const p = pkg || {};
    const errs = (p.errors && p.errors.length ? p.errors : null)
      || (p.report ? dbFixRowsFromReport(p.report) : []);
    const warns = (p.warnings && p.warnings.length ? p.warnings : null) || [];
    const name = String(p.name || 'the asset');
    const kind = String(p.kind || '');
    const lines = [];
    lines.push('DESIGNBRIDGE FIX PACKAGE - ' + FIXPACK_FORMAT);
    lines.push('asset: ' + name + (kind ? '   kind: ' + kind : ''));
    lines.push('status: ' + (p.status || 'FAIL')
      + ' - ' + errs.length + ' error(s)' + (warns.length ? ', ' + warns.length + ' warning(s)' : ''));
    lines.push('');
    if (errs.length) {
      lines.push('ERRORS - fix every row, then resend the whole document');
      errs.forEach((e, i) => {
        const ln = e.line ? ' line ' + e.line : '';
        lines.push('[' + (e.line ? 'E' + e.line : '#' + (i + 1)) + '] '
          + String(e.message || e.msg || '').trim());
        const src = dbFixSourceLine(p.source, e.line);
        if (src) lines.push('        line ' + e.line + ': ' + src);
        if (e.fix) lines.push('        FIX: ' + String(e.fix).trim());
      });
    } else {
      lines.push('NO STRUCTURED ERRORS - the full compiler report follows:');
      lines.push(String(p.report || '(no report)').trim());
    }
    if (warns.length) {
      lines.push('');
      lines.push('WARNINGS - worth reading, never load-blockers');
      warns.slice(0, 20).forEach(w => {
        lines.push('[W' + (w.line || '') + '] ' + String(w.message || w.msg || '').trim()
          + (w.fix ? '\n        FIX: ' + String(w.fix).trim() : ''));
      });
    }
    lines.push('');
    lines.push('THE SAME ERRORS AS JSON - for the AI that fixes them');
    const slim = e => ({ ...(e.line ? { line: e.line } : {}),
                         message: String(e.message || e.msg || ''),
                         ...(e.fix ? { fix: String(e.fix) } : {}) });
    lines.push(JSON.stringify({
      format: FIXPACK_FORMAT, asset: name, ...(kind ? { kind } : {}),
      status: p.status || 'FAIL',
      errors: errs.map(slim),
      ...(warns.length ? { warnings: warns.slice(0, 20).map(slim) } : {}),
      note: 'Fix every errors[] row. Resend the whole corrected document - not a diff.',
    }, null, 2));
    return lines.join('\n');
  }

  /** Copy a package everywhere the same way - one toast voice. */
  async function copyFixPackage(what, pkg) {
    const text = dbFixPackageText(pkg);
    try {
      await copyTextRobust(text);
      const n = ((pkg && ((pkg.errors && pkg.errors.length)
        || (pkg.report && dbFixRowsFromReport(pkg.report).length))) || 0);
      toast('ERRORS COPIED',
        (what ? what + ' - ' : '') + n + ' error row(s), every FIX hint, plus the fix JSON. Paste it to your AI.', 'ok');
    } catch (err) {
      toast('COPY FAILED', err.message, 'err');
    }
  }

  /** Many assets' failures as ONE package - the batch surfaces (the
   *  intake receipt, the scope compile) copy all of it in one click. */
  function dbFixPackagesText(items) {
    const parts = [];
    (items || []).forEach((it, i) => {
      parts.push('==== ' + (i + 1) + ' of ' + (items || []).length + ' ====');
      parts.push(dbFixPackageText(it));
    });
    return parts.join('\n\n');
  }

  window.dbFixPackageText = dbFixPackageText;
  window.dbFixRowsFromReport = dbFixRowsFromReport;
  window.copyFixPackage = copyFixPackage;
  window.dbFixPackagesText = dbFixPackagesText;
  window.dbFixSourceLine = dbFixSourceLine;
