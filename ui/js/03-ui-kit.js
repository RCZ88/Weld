/* =====================================================================
 * DesignBridge Studio - 03-ui-kit.js
 * C. Toasts, busy bar, downloads, tiny formatting helpers.
 *                                            (2026.12.23-6)
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * C. TOASTS
   * ===================================================================== */
  /* (2026.12.23-6) AUDIT #6: the quote joins the escape set. The tree,
   * the panels and the world lists interpolate names into ATTRIBUTE
   * slots (title="...", data-path="..."), and an unescaped `"` there
   * closed the attribute and opened an injection door. Escaping it in
   * this ONE function makes every attribute interpolation in the
   * studio safe; in text nodes &quot; simply renders back as ", so no
   * caller needs a second variant (the few callers that chained an
   * extra .replace(/"/g,'&quot;') after it are now redundant, not
   * harmful - they find no raw quote left to double-escape). */
  function escapeHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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

  /** The one-line report every copy site shares.
   * (2026.12.23-8) THE DOWNLOAD FALLBACK SAYS WHO REFUSED. The operator:
   * "if it's off no matter how big it is it should be copied into the
   * clipboard" - and it is: with the split off, copyBigTextForAi hands
   * the WHOLE text to copyTextRobust, no studio-side cap anywhere. The
   * one gate left is the browser's own clipboard, and when it refuses a
   * write that big, copyTextRobust falls to a .txt download - a browser
   * limit, not a studio one. The old toast ("TOO BIG FOR THE
   * CLIPBOARD") read like the studio had quietly re-applied the maximum
   * the operator had just turned off, so the toast now names the browser
   * and points at the one setting that turns a refusal into pastable
   * parts: the split. */
  function copyResultToast(how, what = 'PROMPT COPIED', detail = '') {
    if (how === 'download') {
      const cfg = splitCopySettings();
      toast('THE BROWSER REFUSED THE CLIPBOARD WRITE',
        (detail ? detail + ' — ' : '')
        + (cfg.on
          ? 'The browser refused a clipboard write this big — saved as ONE .txt download instead. '
            + 'Lower the maximum per file in Settings so copies this big split into pastable parts.'
          : 'The browser refused a clipboard write this big — saved as ONE .txt download instead. '
            + 'Turn the split on in Settings to cut it into pastable parts.'),
        'warn');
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

  /** The split settings, with the defaults the studio ships.
   * (2026.12.23-8) The operator: "also i need you to make sure there's
   * the settings for the copy size limit or we can even turn it off. so
   * if it's off no matter how big it is it should be copied into the
   * clipboard. but we can turn it on to make it so we can adjust the size
   * of each file split size thing. so it's not always static at 19kb if
   * I'm not mistaken." The knobs were already here (splitCopyOn /
   * splitCopyUnit / splitCopyMax, default 20000 CHARS, floor 500) - this
   * round they gain a fourth, splitCopyZip: "also should be a setting
   * that allows us to default export those copy thing in a zip" - over
   * the maximum, ONE .zip instead of N .txt downloads. The lead wires the
   * checkbox; this read is the studio's side of the contract: `zip` is
   * true only when the setting was explicitly saved on. */
  function splitCopySettings() {
    const s = (typeof state !== 'undefined' && state.settings) || {};
    return {
      on: s.splitCopyOn !== false,
      unit: s.splitCopyUnit === 'words' ? 'words' : 'chars',
      max: Math.max(500, parseInt(s.splitCopyMax, 10) || 20000),
      zip: s.splitCopyZip === true,
      // (2026.12.23-9) THE COMPACT LAYER - a digest cap for the
      // report-shaped copies. Prompts are NEVER compacted; a caller opts
      // in with opts.compactible. ON by default: the operator's word was
      // "not all responses from the system copied should be like 1000
      // lines".
      compactOn: s.aiCompactOn !== false,
      compactMax: Math.max(2000, parseInt(s.aiCompactMax, 10) || 12000),
    };
  }

  /* (2026.12.23-9) THE DIGEST CUT - head + named elision + tail. Reports
   * are front-loaded (the summary first) and tail-loaded (the contracts
   * last); the middle is what a digest drops. The elision says what was
   * elided and how to get it back, so the AI never mistakes a digest for
   * the whole thing. */
  function compactAiText(label, text, maxChars) {
    const s = String(text ?? '');
    const cap = Math.max(2000, maxChars | 0);
    if (s.length <= cap) return { text: s, compacted: false, chars: s.length };
    const headLen = Math.floor(cap * 0.85);
    const tailLen = Math.max(200, cap - headLen);
    const head = s.slice(0, headLen).replace(/\n+$/, '');
    const tail = s.slice(s.length - tailLen).replace(/^\n+/, '');
    const elided = s.length - head.length - tail.length;
    const marker = [
      '',
      '\u2500'.repeat(46),
      `[DIGEST] ${label}: ${elided.toLocaleString()} chars (${(elided / s.length * 100).toFixed(0)}%) elided here - the studio is set to keep report-shaped copies under ${cap.toLocaleString()} chars.`,
      'The head and the tail are verbatim. Need the elided middle? Re-run the same read op (query/inspect/errors/report) - it pages, and its rows answer exactly. Do NOT ask the operator to paste more by hand.',
      '\u2500'.repeat(46),
      '',
    ].join('\n');
    return { text: head + marker + tail, compacted: true,
             chars: s.length, kept: headLen + tailLen };
  }
  window.compactAiText = compactAiText;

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

  /* =====================================================================
   * (2026.12.23-8) THE STORE-MODE ZIP WRITER - no dependencies.
   *
   * The operator: "also should be a setting that allows us to default
   * export those copy thing in a zip." When a big copy splits, N .txt
   * downloads scatter across the downloads folder; ONE .zip keeps the
   * whole round in one hand-off. STORE mode (compression method 0)
   * needs no compressor at all - the parts are plain text the relay
   * reads as-is - so this is the minimal layout every unzipper
   * understands:
   *   [local file header (30 bytes) + name][data]  ...per entry
   *   [central directory entry (46 bytes) + name]  ...per entry
   *   [end of central directory (22 bytes)]
   * Little-endian throughout, names UTF-8 (flag 0x0800), no extra
   * fields, no comments, sizes = byte lengths, one date/time stamp
   * taken from a Date in DOS format. Pure: no DOM, no state - the
   * acceptance harness evals these declarations straight out of this
   * file.
   * =================================================================== */

  /* CRC-32 (reflected 0xEDB88320), table built once per studio load.
   * _zipCrc32 folds raw bytes; the standard check value
   * '123456789' -> 0xCBF43926. */
  const _ZIP_CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function _zipCrc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      c = _ZIP_CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /* The zip format predates 64-bit epoch fields: the stamp is the DOS
   * pair (2-byte time, 2-byte date, years since 1980) of THIS zip. */
  function _zipDosDateTime(d) {
    const time = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF;
    const date = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
    return { time, date };
  }

  /** entries: [{ name, text }] -> the bytes of ONE .zip (store mode).
   *  Returns a Uint8Array; the caller wraps it in a Blob to download. */
  function makeStoreZip(entries) {
    const enc = new TextEncoder();
    const rows = (Array.isArray(entries) ? entries : [])
      .filter(e => e && typeof e.name === 'string' && e.name)
      .map(e => ({ name: enc.encode(e.name), data: enc.encode(String(e.text ?? '')) }));
    const { time, date } = _zipDosDateTime(new Date());
    const locals = [];
    const centrals = [];
    let offset = 0;
    rows.forEach(r => {
      const crc = _zipCrc32(r.data);
      const lh = new Uint8Array(30 + r.name.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);     // PK\x03\x04 - local file header
      lv.setUint16(4, 20, true);             // version needed to extract: 2.0
      lv.setUint16(6, 0x0800, true);         // general purpose: names are UTF-8
      lv.setUint16(8, 0, true);              // method 0 = store, no compression
      lv.setUint16(10, time, true);
      lv.setUint16(12, date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, r.data.length, true); // compressed size (store: same)
      lv.setUint32(22, r.data.length, true); // uncompressed size
      lv.setUint16(26, r.name.length, true);
      lv.setUint16(28, 0, true);             // extra field length: none
      lh.set(r.name, 30);
      locals.push(lh, r.data);
      const cd = new Uint8Array(46 + r.name.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);     // PK\x01\x02 - central directory
      cv.setUint16(4, 20, true);             // version made by
      cv.setUint16(6, 20, true);             // version needed
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);             // method 0
      cv.setUint16(12, time, true);
      cv.setUint16(14, date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, r.data.length, true);
      cv.setUint32(24, r.data.length, true);
      cv.setUint16(28, r.name.length, true);
      cv.setUint16(30, 0, true);             // extra: none
      cv.setUint16(32, 0, true);             // file comment: none
      cv.setUint16(34, 0, true);             // disk number start
      cv.setUint16(36, 0, true);             // internal file attrs
      cv.setUint32(38, 0, true);             // external file attrs
      cv.setUint32(42, offset, true);        // local header offset of this entry
      cd.set(r.name, 46);
      centrals.push(cd);
      offset += lh.length + r.data.length;
    });
    const cdSize = centrals.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(offset + cdSize + 22);
    let pos = 0;
    for (const chunk of locals) { out.set(chunk, pos); pos += chunk.length; }
    for (const chunk of centrals) { out.set(chunk, pos); pos += chunk.length; }
    const ev = new DataView(out.buffer, pos);
    ev.setUint32(0, 0x06054b50, true);      // PK\x05\x06 - end of central dir
    ev.setUint16(4, 0, true);                // this disk
    ev.setUint16(6, 0, true);                // disk with the central directory
    ev.setUint16(8, Math.min(rows.length, 0xFFFF), true);   // entries this disk
    ev.setUint16(10, Math.min(rows.length, 0xFFFF), true);  // entries total
    ev.setUint32(12, cdSize, true);          // central directory size
    ev.setUint32(16, offset, true);          // central directory offset
    ev.setUint16(20, 0, true);               // comment length: none
    return out;
  }

  /** The door for every copy that can be big. Under the setting's
   *  maximum, or with the setting off, it is the ordinary clipboard copy
   *  (callers keep their own toasts). Over it: the text is cut into
   *  numbered .txt files (each with a PART k OF n header) and downloaded,
   *  and part 1 is ALSO placed on the clipboard so the round can start
   *  immediately. opts: { what, note } name the copy in the split toast.
   *
   *  (2026.12.23-8) OFF IS REALLY OFF - verified against the operator's
   *  words: "so if it's off no matter how big it is it should be copied
   *  into the clipboard". With the split off, the WHOLE text goes to
   *  copyTextRobust with no studio-side cap anywhere; the only gate left
   *  is the browser's own clipboard, and when IT refuses, the fallback
   *  download + copyResultToast says the browser's name, never implies a
   *  studio limit. Over the maximum with splitCopyZip ON, the same
   *  numbered parts (plus a _WHAT_THIS_IS.txt that explains the folder)
   *  land as ONE .zip instead of N loose .txt downloads. */
  async function copyBigTextForAi(label, text, opts) {
    const o = opts || {};
    let s = String(text ?? '');
    const cfg = splitCopySettings();
    // (2026.12.23-9) THE COMPACT LAYER, only for the copies that declared
    // themselves compactible (report-shaped): the digest cut runs FIRST,
    // the split then sees the digest. Prompts ride untouched, verbatim,
    // exactly as before.
    let compacted = false;
    if (o.compactible && cfg.compactOn && s.length > cfg.compactMax) {
      const res = compactAiText(String(label || 'the report'), s, cfg.compactMax);
      s = res.text;
      compacted = true;
      const linesBefore = String(text ?? '').split('\n').length;
      toast('COMPACTED FOR THE AI',
        `${linesBefore.toLocaleString()} lines were about to ride this copy - it ships as a digest under the ${cfg.compactMax.toLocaleString()}-char cap instead (head + tail, the elision named). Re-run the read op for the middle.`, 'ok');
    }
    const size = _measureText(s, cfg.unit);
    if (!cfg.on || size <= cfg.max) {
      const how = await copyTextRobust(s);
      return { split: false, how, size, compacted };
    }
    const parts = splitTextParts(s, cfg.unit, cfg.max);
    const slug = String(label || 'designbridge-copy')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
      || 'designbridge-copy';
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    const n = parts.length;
    // Every part names itself so an unzipped folder (or one stray
    // download) still explains which paste it is.
    const partName = (k) =>
      `${slug}_part${String(k + 1).padStart(2, '0')}of${String(n).padStart(2, '0')}`;
    const headerFor = (k) => [
      `PART ${k + 1} OF ${n} — ${o.what || 'the studio copy'}`,
      `Paste this to your AI${n > 1 ? ' first' : ''}, in order (part ${k + 1} of ${n}).`,
      '',
      '',
    ].join('\n');
    // (2026.12.23-8) THE ZIP BRANCH: one hand-off instead of a download
    // bar full of .txts - same numbered parts, same headers, plus the
    // readme at the zip root so the unzipped folder explains itself.
    // Part 1 still goes to the clipboard, exactly like file mode.
    if (cfg.zip) {
      const entries = parts.map((p, k) => ({ name: partName(k) + '.txt', text: headerFor(k) + p }));
      entries.push({
        name: '_WHAT_THIS_IS.txt',
        text: [
          `WHAT THIS IS: ${o.what || 'the studio copy'}, split into ${n} part(s) by DesignBridge Studio.`,
          `WHEN: ${new Date().toISOString()}`,
          'HOW TO USE IT: paste the .txt part(s) to your AI in order, part 1 first'
            + ' — part 1 is on the clipboard too.',
          `WHY IT IS SPLIT: ${size.toLocaleString()} ${cfg.unit} is over the maximum set in Settings`
            + ` (${cfg.max.toLocaleString()} ${cfg.unit} per part).`,
          '',
        ].join('\n'),
      });
      const bytes = makeStoreZip(entries);
      const blob = new Blob([bytes], { type: 'application/zip' });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = `${slug}_${stamp}_split.zip`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 8000);
      let how = 'download';
      try { how = await copyTextRobust(parts[0]); } catch {}
      toast(`SPLIT INTO A ZIP — ${n} PART${n === 1 ? '' : 'S'} + THE README`,
        `${size.toLocaleString()} ${cfg.unit} is over the ${cfg.max.toLocaleString()} ${cfg.unit} maximum`
        + ` — one .zip (${prettyBytes(bytes.length)}) with the ${n} numbered part(s) and _WHAT_THIS_IS.txt inside,`
        + ' part 1 on the clipboard.'
        + (compacted ? ' (the text was compacted to a digest first)' : '')
        + (o.note ? ' ' + o.note : ''), 'ok');
      return { split: true, zip: true, how, size, parts: n, compacted };
    }
    parts.forEach((p, k) => {
      _downloadTextFile(partName(k) + '_' + stamp + '.txt', headerFor(k) + p);
    });
    // Part 1 also goes to the clipboard so the relay can start pasting at
    // once; the files carry the whole round in order.
    let how = 'download';
    try { how = await copyTextRobust(parts[0]); } catch {}
    toast('SPLIT INTO ' + n + ' FILE' + (n === 1 ? '' : 'S'),
      `${size.toLocaleString()} ${cfg.unit} is over the ${cfg.max.toLocaleString()} ${cfg.unit} maximum`
      + ` - ${n} .txt file(s) downloaded, part 1 on the clipboard.`
      + (compacted ? ' (the text was compacted to a digest first)' : '')
      + (o.note ? ' ' + o.note : ''), 'ok');
    return { split: true, how, size, parts: n, compacted };
  }
  window.copyBigTextForAi = copyBigTextForAi;
  window.splitTextParts = splitTextParts;
  window.makeStoreZip = makeStoreZip;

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
    // (2026.12.23-9) THE STACK CAP: "the error just showing as a
    // notification and shouldn't pile up". More than four live toasts
    // and the oldest fold away - a burst can never build a wall.
    while (stack.children.length > 4) stack.firstElementChild.remove();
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

