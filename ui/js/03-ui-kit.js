/* =====================================================================
 * DesignBridge Studio - 03-ui-kit.js
 * C. Toasts, busy bar, downloads, tiny formatting helpers.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * C. TOASTS
   * ===================================================================== */
  function escapeHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  /* ------------------------------------------------------------------
   * BUSY + DOWNLOADS
   * A download used to be an <a download> click, which tells you nothing:
   * the browser goes quiet while the server zips, and a big structure
   * looked like a dead button. Fetching it as a blob gives a real start
   * and a real finish to show, and lets the server name the file.
   * ------------------------------------------------------------------ */
  let busyDepth = 0;
  function busyOn(label, sub = '') {
    busyDepth++;
    const bar = document.getElementById('busy-bar');
    if (!bar) return;
    document.getElementById('busy-label').textContent = label || 'WORKING…';
    document.getElementById('busy-sub').textContent = sub;
    busyProgress(0, 0);                  // a new action starts uncounted
    bar.classList.remove('hidden');
  }
  function busyOff() {
    busyDepth = Math.max(0, busyDepth - 1);
    const bar = document.getElementById('busy-bar');
    if (bar && !busyDepth) bar.classList.add('hidden');
  }
  /* THE COUNT (2026.12.5-2): multi-item actions (an intake filing six
   * documents, a batch resize, a selection delete) call
   * busyProgress(done, total) as each item lands, so the busy bar shows
   * "4 / 12" and a filling track - the same honesty the export HUD has,
   * everywhere. total<=0 hides the count again (single-item work). */
  function busyProgress(done, total, sub = null) {
    const cnt = document.getElementById('busy-count');
    const wrap = document.getElementById('busy-track-wrap');
    const track = document.getElementById('busy-track');
    if (!cnt || !wrap || !track) return;
    if (!total || total <= 0 || done < 0) {
      cnt.classList.add('hidden'); wrap.classList.add('hidden');
      return;
    }
    const pct = Math.max(0, Math.min(100, Math.round(100 * done / total)));
    cnt.textContent = `${done} / ${total}`;
    track.style.width = pct + '%';
    cnt.classList.remove('hidden'); wrap.classList.remove('hidden');
    if (sub !== null && sub !== undefined) {
      const el = document.getElementById('busy-sub');
      if (el) el.textContent = sub;
    }
  }
  async function withBusy(label, fn, sub = '') {
    busyOn(label, sub);
    try { return await fn(); } finally { busyOff(); }
  }

  /** Download through fetch so the wait is visible and the server's
   *  Content-Disposition name is the name on disk. */
  async function downloadFrom(url, label, sub = '') {
    return withBusy(label, async () => {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const cd = r.headers.get('Content-Disposition') || '';
      const m = /filename\*?=(?:UTF-8\'\')?"?([^";]+)"?/i.exec(cd);
      const blob = await r.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = m ? decodeURIComponent(m[1]) : 'designbridge_export.zip';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 8000);
      return { name: a.download, bytes: blob.size };
    }, sub);
  }

  function prettyBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  /* ------------------------------------------------------------------
   * COPY, ROBUSTLY
   * navigator.clipboard.writeText has three quiet failure modes: it is
   * undefined on insecure origins, it rejects when the document lost
   * focus (a click that opened a tab), and on some browsers a string in
   * the hundreds of kilobytes silently never lands. A prompt that took
   * a minute to build must never be lost to any of them, so every copy
   * in the studio goes through here:
   *   1. the async clipboard API, when present and permitted;
   *   2. the legacy selected-textarea + execCommand path;
   *   3. a .txt download - the round is handed over as a file instead
   *      of dying.
   * Returns 'clipboard' | 'execCommand' | 'download' so callers can say
   * which one happened; THROWS only when all three failed.
   * ------------------------------------------------------------------ */
  async function copyTextRobust(text) {
    const s = String(text ?? '');
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(s); return 'clipboard'; } catch {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = s;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
      document.body.appendChild(ta);
      ta.focus();
      const sel = document.getSelection();
      const range = document.createRange();
      range.selectNodeContents(ta);
      sel.removeAllRanges(); sel.addRange(range);
      ta.setSelectionRange(0, s.length);
      const ok = document.execCommand('copy');
      sel.removeAllRanges();
      ta.remove();
      if (ok) return 'execCommand';
    } catch {}
    try {
      const blob = new Blob([s], { type: 'text/plain;charset=utf-8' });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = 'designbridge-prompt-' + new Date().toISOString()
        .replace(/[:T]/g, '-').slice(0, 19) + '.txt';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 8000);
      return 'download';
    } catch {}
    throw new Error('No copy method worked - select the text by hand.');
  }

  /** The one-line report every copy site shares. */
  function copyResultToast(how, what = 'PROMPT COPIED', detail = '') {
    if (how === 'download') {
      toast('TOO BIG FOR THE CLIPBOARD',
        (detail ? detail + ' — ' : '') + 'saved as a .txt download instead. '
        + 'The file has everything; open it and paste from there.', 'warn');
      return;
    }
    toast(what, detail, 'ok');
  }

  /* =====================================================================
   * (2026.12.16-1) BIG COPIES, SPLIT INTO FILES.
   *
   * The automation loop's copy-back (the session context: the full
   * report + the earlier rounds + the contracts) and the world prompt's
   * COMPLETE view both grow with the work, and one giant paste is its
   * own failure mode - chat UIs truncate, clipboard writes die quietly,
   * and the AI loses the tail. The operator asked for it in so many
   * words: the response should come back as MULTIPLE .txt FILES, each
   * under a maximum of X words or characters, with X customizable in
   * the settings.
   *
   * splitTextParts() is the shared cutter: it never breaks a word, and
   * prefers to break at a line - the natural seam of these documents.
   * copyBigTextForAi() is the door every big copy goes through: under
   * the maximum it is the ordinary clipboard copy; over it, the text
   * lands as numbered .txt files with a part header, so the relay can
   * paste them in order.
   * =================================================================== */

  /** The split settings, with the defaults the studio ships. */
  function splitCopySettings() {
    const s = (typeof state !== 'undefined' && state.settings) || {};
    return {
      on: s.splitCopyOn !== false,
      unit: s.splitCopyUnit === 'words' ? 'words' : 'chars',
      max: Math.max(500, parseInt(s.splitCopyMax, 10) || 20000),
    };
  }

  function _measureText(text, unit) {
    if (unit === 'words') return String(text).trim() ? String(text).trim().split(/\s+/).length : 0;
    return String(text).length;
  }

  /** Cut text into parts, each at most `max` units (words or characters).
   *  Never cuts a word in half; prefers a line boundary, then a space.
   *  The settings clamp their own maximum (splitCopySettings) - this
   *  cutter honours whatever it is given, so tests can cut small. */
  function splitTextParts(text, unit, max) {
    const s = String(text ?? '');
    const limit = Math.max(1, max | 0);
    if (unit !== 'words' && s.length <= limit) return [s];
    if (unit === 'words' && _measureText(s, 'words') <= limit) return [s];
    const parts = [];
    if (unit === 'words') {
      // Word mode: never a half word, so the cut is always at a space.
      const words = s.split(/(\s+)/);          // keep the separators
      let buf = [], count = 0;
      for (const w of words) {
        if (/^\s+$/.test(w) || w === '') { buf.push(w); continue; }
        if (count >= limit && buf.length) {
          parts.push(buf.join(''));
          buf = []; count = 0;
        }
        buf.push(w); count += 1;
      }
      if (buf.length) parts.push(buf.join(''));
      return parts;
    }
    // Char mode: prefer a newline near the cut, then a space, so the
    // seams land where a human (or an AI) would break the document.
    let i = 0;
    while (i < s.length) {
      if (s.length - i <= limit) { parts.push(s.slice(i)); break; }
      let cut = i + limit;
      const nl = s.lastIndexOf('\n', cut);
      const sp = s.lastIndexOf(' ', cut);
      if (nl > i + limit * 0.5) cut = nl;
      else if (sp > i + limit * 0.5) cut = sp;
      parts.push(s.slice(i, cut));
      i = cut;
      while (s[i] === '\n' || s[i] === ' ') i += 1;   // seam whitespace rides the cut
    }
    return parts.filter(p => p.length);
  }

  function _downloadTextFile(name, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 8000);
  }

  /** The door for every copy that can be big. Under the setting's
   *  maximum, or with the setting off, it is the ordinary clipboard copy
   *  (callers keep their own toasts). Over it: the text is cut into
   *  numbered .txt files (each with a PART k OF n header) and downloaded,
   *  and part 1 is ALSO placed on the clipboard so the round can start
   *  immediately. opts: { what, note } name the copy in the split toast. */
  async function copyBigTextForAi(label, text, opts) {
    const o = opts || {};
    const s = String(text ?? '');
    const cfg = splitCopySettings();
    const size = _measureText(s, cfg.unit);
    if (!cfg.on || size <= cfg.max) {
      const how = await copyTextRobust(s);
      return { split: false, how, size };
    }
    const parts = splitTextParts(s, cfg.unit, cfg.max);
    const slug = String(label || 'designbridge-copy')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
      || 'designbridge-copy';
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    const n = parts.length;
    parts.forEach((p, k) => {
      const header = [
        `PART ${k + 1} OF ${n} — ${o.what || 'the studio copy'}`,
        `Paste this to your AI${n > 1 ? ' first' : ''}, in order (part ${k + 1} of ${n}).`,
        '',
        '',
      ].join('\n');
      _downloadTextFile(`${slug}_part${String(k + 1).padStart(2, '0')}of${String(n).padStart(2, '0')}_${stamp}.txt`,
        header + p);
    });
    // Part 1 also goes to the clipboard so the relay can start pasting at
    // once; the files carry the whole round in order.
    let how = 'download';
    try { how = await copyTextRobust(parts[0]); } catch {}
    toast('SPLIT INTO ' + n + ' FILE' + (n === 1 ? '' : 'S'),
      `${size.toLocaleString()} ${cfg.unit} is over the ${cfg.max.toLocaleString()} ${cfg.unit} maximum`
      + ` - ${n} .txt file(s) downloaded, part 1 on the clipboard.`
      + (o.note ? ' ' + o.note : ''), 'ok');
    return { split: true, how, size, parts: n };
  }
  window.copyBigTextForAi = copyBigTextForAi;
  window.splitTextParts = splitTextParts;

  function toast(title, detail = '', tone = 'neutral') {
    const stack = document.getElementById('toast-stack');
    const tones = {
      neutral: 'border-white/20 text-zinc-100',
      ok: 'border-emerald-400/40 text-emerald-300',
      warn: 'border-amber-400/40 text-amber-300',
      err: 'border-red-400/45 text-red-300',
    };
    const el = document.createElement('div');
    el.className = `pointer-events-auto glass-pod-panel px-3.5 py-2.5 rounded-2xl border ${tones[tone] || tones.neutral} font-mono text-[11px] flex flex-col gap-0.5 max-w-xs animate-modal-in`;
    el.innerHTML = `<span class="font-bold tracking-wide">${escapeHtml(title)}</span>${detail ? `<span class="text-zinc-400 text-[10.5px] leading-snug">${escapeHtml(detail)}</span>` : ''}`;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'all 0.22s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(() => el.remove(), 240);
    }, 3200);
  }

  function markToggle(id, on) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('bg-white/20', on);
    el.classList.toggle('text-white', on);
    // (2026.12.15-3) The console's DISPLAY toggles are grid tiles, not
    // pills: the same call also flips their dedicated on-state class so
    // .db-pop-toggle styling can light the tile without depending on the
    // pill classes above.
    el.classList.toggle('is-on', !!on);
  }

