/* =====================================================================
 * DesignBridge Studio - 95-syntax.js
 * THE CODE SURFACE - JSON and DSL, coloured like an IDE.
 *                                               (2026.12.15-3)
 *
 * "to add a proper syntaxing coloring... for example, the bone or like
 *  the model or like the box would have a different syntax and have a
 *  different color. You know those IDEs that have colors on their
 *  code... I would like that to be implemented on not only the JSON
 *  but also the syntax that we have over here on the design bridge."
 *
 * Two grammars, one palette (JetBrains Darcula's, the one the operator
 * named), one editor component:
 *
 *   dbHighlightJson(text)  - keys amber, strings green, numbers blue,
 *                            booleans/null orange, punctuation grey.
 *   dbHighlightDsl(text)   - the asset grammars (model/bone/box,
 *                            structure volumes, flora, texture layers)
 *                            with keyword/attribute/hex/number colours;
 *                            extends the well's original tokenizer with
 *                            the full track vocabulary.
 *
 *   dbCodeEditorMount(ta, lang) - upgrades a <textarea> IN PLACE into a
 *                            highlighted editor: a <pre> backdrop behind
 *                            transparent-text textarea, metrics copied
 *                            from the textarea's own computed style, so
 *                            it works inside any existing well without
 *                            touching a single caller's classes. The
 *                            caret, selection, undo and IME all stay
 *                            the textarea's native behaviour - the
 *                            colour is a view, not an input method.
 *
 *   dbCodeHtml(text, lang) - highlighted HTML for read-only <pre> use.
 *
 * Wiring is opt-in and declarative: a textarea that carries
 * data-db-lang="json" or "dsl" is mounted automatically (including
 * popups that build their textarea at runtime - a MutationObserver
 * picks up late arrivals), and askText({lang:'json'}) mounts the ASK
 * dialog's field the same way.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* The full track vocabulary, so bone/box read as keywords in a model,
   * room/wall/roof in a structure, trunk/canopy in flora, and the
   * texture layer verbs keep their hue. One set, lowercase-matched -
   * the grammars are case-insensitive by convention. */
  const DB_DSL_KEYWORDS = new Set([
    // documents + tracks
    'model', 'texture', 'design', 'structure', 'flora', 'soundbank',
    'vfxbank', 'vfx', 'sfx', 'auto', 'assembly', 'part',
    // model grammar
    'bone', 'box', 'animation', 'clip', 'key', 'event', 'signal',
    'hit', 'step', 'anchor', 'attach', 'pivot', 'parent', 'scale',
    // prop grammar
    'profile', 'solid', 'revolve', 'extrude', 'loft', 'path', 'slot',
    'hole', 'circle', 'ellipse', 'rect', 'ngon', 'poly', 'note',
    // structure grammar
    'room', 'colonnade', 'stairs', 'collapse', 'volume', 'zone',
    'interior', 'level', 'light', 'window', 'door', 'roof', 'wall',
    'floor', 'foundation', 'trim', 'material',
    // flora grammar
    'species', 'trunk', 'roots', 'root', 'branches', 'branch', 'whorls',
    'canopy', 'clusters', 'vine', 'vines', 'floats', 'environment',
    'seed', 'droop', 'flare', 'spread',
    // texture layers
    'fill', 'noise', 'gradient', 'brick', 'planks', 'checker',
    'stripes', 'scatter', 'veins', 'dither', 'bevel', 'outline',
    // (2026.12.15-4) the spatial layers + face sections
    'band', 'spot', 'rect', 'px', 'ramp', 'face', 'only',
    // world ops vocabulary (materials, loops)
    'for', 'repeat', 'let', 'at', 'step', 'times', 'in', 'sun', 'lamp',
  ]);

  /* ---------------- JSON -------------------------------------------- */
  function dbHighlightJson(src) {
    const text = String(src || '');
    let out = '';
    const re = /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],:])|(\r\n|\r|\n|[ \t]+)|([\s\S])/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m[1] !== undefined) {
        // A string followed by a colon is a KEY; a bare string is a
        // value. That one distinction is most of what makes JSON
        // readable, and it is why the keys get the amber.
        out += m[2] !== undefined
          ? `<span class="tok-attr">${escapeHtml(m[1])}</span>${escapeHtml(m[2])}`
          : `<span class="tok-str">${escapeHtml(m[1])}</span>`;
      } else if (m[3] !== undefined) {
        out += `<span class="tok-bool">${m[3]}</span>`;
      } else if (m[4] !== undefined) {
        out += `<span class="tok-num">${escapeHtml(m[4])}</span>`;
      } else if (m[5] !== undefined) {
        out += `<span class="tok-punc">${escapeHtml(m[5])}</span>`;
      } else if (m[6] !== undefined) {
        out += escapeHtml(m[6]);
      } else {
        out += `<span class="tok-err">${escapeHtml(m[7])}</span>`;
      }
    }
    return out;
  }

  /* ---------------- DSL (every track's grammar) ---------------------- */
  function dbHighlightDsl(src) {
    const lines = String(src || '').split('\n');
    return lines.map(raw => {
      const trimmed = raw.trim();
      if (!trimmed) return '<span> </span>';
      if (trimmed.startsWith('#') || trimmed.startsWith('//')
          || trimmed.startsWith(';')) {
        return `<span class="tok-com">${escapeHtml(raw)}</span>`;
      }
      let out = '';
      const re = /("[^"\n]*")|(#[0-9a-fA-F]{3,8})|([A-Za-z_][\w.$-]*)(?=\s*=)|(-?\d+\.?\d*)|([A-Za-z_][\w.$-]*)|(\s+)|([\s\S])/g;
      let m, first = true;
      while ((m = re.exec(raw)) !== null) {
        const [all, str, hex, attr, num, word, ws, other] = m;
        if (str) out += `<span class="tok-str">${escapeHtml(str)}</span>`;
        else if (hex) out += `<span class="tok-hex">${escapeHtml(hex)}</span>`;
        else if (attr) out += `<span class="tok-attr">${escapeHtml(attr)}</span>`;
        else if (num) out += `<span class="tok-num">${escapeHtml(num)}</span>`;
        else if (word) {
          const cls = DB_DSL_KEYWORDS.has(word.toLowerCase()) ? 'tok-key' : 'tok-name';
          out += `<span class="${cls}">${escapeHtml(word)}</span>`;
        } else if (ws) {
          // Spaces must survive HTML's collapsing - the well's lines
          // keep their indentation this way.
          out += ws.replace(/ /g, '&nbsp;');
        } else out += escapeHtml(other || '');
        if (!ws) first = false;
      }
      return out;
    }).join('\n');
  }

  function dbHighlight(text, lang) {
    return lang === 'dsl' ? dbHighlightDsl(text) : dbHighlightJson(text);
  }

  window.dbHighlightJson = dbHighlightJson;
  window.dbHighlightDsl = dbHighlightDsl;
  window.dbCodeHtml = (text, lang) => dbHighlight(text, lang);

  /* ------------------------------------------------------------------
   * THE EDITOR OVERLAY. A <pre> backdrop behind a transparent-text
   * textarea. Everything the user does stays native to the textarea
   * (caret, selection, undo, IME, resize); the backdrop only renders
   * colour and follows the scroll.
   * ------------------------------------------------------------------ */
  function dbCodeEditorMount(ta, lang) {
    if (!ta || ta.tagName !== 'TEXTAREA') return null;
    // Already mounted: a caller may re-open the surface with a
    // different grammar (the ASK dialog's one field serves every paste
    // door) - swap the language and repaint rather than no-op.
    if (ta.dataset.dbCode === '1') {
      if (lang && ta._dbCode && ta.dataset.dbLang !== lang) {
        ta.dataset.dbLang = lang;
        ta._dbCode.paint();
      }
      return ta._dbCode || null;
    }
    // A box with no geometry (it lives inside a modal that is closed)
    // cannot donate metrics - font, padding and size all read back
    // empty, and the overlay would be wrong forever. Park it as PENDING
    // instead; the first focus or pointer event inside it mounts for
    // real, when the geometry exists.
    if (!ta.getBoundingClientRect().width) {
      ta.dataset.dbCode = '0';
      if (lang) ta.dataset.dbLang = lang;
      return null;
    }
    ta.dataset.dbCode = '1';
    ta.dataset.dbLang = lang || ta.dataset.dbLang || 'json';

    const wrap = document.createElement('div');
    wrap.className = 'db-code';
    // (2026.12.16-4) A textarea that was the FLEXIBLE child of its column
    // (the SOURCE tab's editor) loses that role the moment this wrap
    // replaces it - the wrap is a plain block, so the editor stopped
    // growing with the rail and the column kept its space to itself.
    // Marking the wrap db-stretch restores the growth, without touching
    // the small fixed-size paste wells.
    if (ta.classList.contains('flex-1') || ta.classList.contains('h-full')) {
      wrap.classList.add('db-stretch');
    }
    ta.parentNode.insertBefore(wrap, ta);
    wrap.appendChild(ta);

    const back = document.createElement('pre');
    back.className = 'db-code-back';
    back.setAttribute('aria-hidden', 'true');
    const code = document.createElement('code');
    back.appendChild(code);
    wrap.appendChild(back);

    const paint = () => {
      // (2026.12.16-4) THE VISIBILITY GUARANTEE. The editor's own glyphs
      // are transparent (the colour lives in the backdrop); if the
      // highlighter ever threw, the backdrop stayed empty and the field
      // looked like a dimmed, empty box with invisible text. A grammar
      // failure now falls back to plain escaped text - the worst case is
      // monochrome code the operator can read, never code they cannot.
      let html;
      try { html = dbHighlight(ta.value, ta.dataset.dbLang); }
      catch { html = escapeHtml(String(ta.value || '')); }
      const errs = (ta._dbCode && ta._dbCode.errors) || null;
      if (!errs || !errs.size) {
        // The trailing space keeps the backdrop as tall as the textarea
        // when the text ends on a newline (a textarea renders that last
        // empty line; a pre would not).
        code.innerHTML = html + ' ';
        return;
      }
      // (2026.12.15-4) Live-compiler error tints: wrap each source line;
      // lines in the error set carry the red rail. Newlines only ever
      // appear OUTSIDE token spans in both grammars, so splitting the
      // highlighted HTML on \n is safe.
      const parts = html.split('\n');
      code.innerHTML = parts.map((l, i) =>
        (errs.has(i + 1) ? `<span class="db-code-errline">${l || ' '}</span>` : (l || ' '))
      ).join('\n') + ' ';
    };
    const sync = () => {
      back.scrollTop = ta.scrollTop;
      back.scrollLeft = ta.scrollLeft;
    };
    const metrics = () => {
      const cs = getComputedStyle(ta);
      ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
       'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'tabSize']
        .forEach(k => { back.style[k] = cs[k]; });
      back.style.boxSizing = 'border-box';
      // The backdrop must occupy the textarea's CONTENT box exactly: it
      // copies the border WIDTH too (transparent), so a well with a
      // 1px border does not shift the colour by a pixel.
      ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth',
       'borderLeftWidth'].forEach(k => { back.style[k] = cs[k]; });
      back.style.borderStyle = 'solid';
      back.style.borderColor = 'transparent';
      // The well's own look (recessed background, radius, shadow) moves
      // ONTO THE WRAP once; the textarea keeps its BORDER untouched (it
      // is geometry the backdrop already copies, and the visible rim
      // stays exactly where it was) and only drops its background, so
      // the colour behind the glyphs can show.
      if (!wrap.dataset.dbDressed) {
        wrap.style.background = cs.background;
        wrap.style.borderRadius = cs.borderRadius;
        wrap.style.boxShadow = cs.boxShadow;
        ta.style.background = 'transparent';
        wrap.style.padding = '0';
        wrap.style.border = '0 solid transparent';
        wrap.dataset.dbDressed = '1';
      }
      // (2026.12.15-4) Soft wrap ON: in narrow wells (the right rail) a
      // horizontal scroll is hostile - the backdrop wraps exactly where
      // the textarea wraps (studio.css .db-code-back), so both stay in
      // lockstep with no horizontal squeeze.
      try { ta.wrap = 'soft'; } catch {}
      paint();
      sync();
    };

    ta.addEventListener('input', paint);
    ta.addEventListener('scroll', sync);
    ta.addEventListener('keydown', e => {
      // Tab indents instead of escaping the field; Shift+Tab leaves.
      if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const s = ta.selectionStart, epos = ta.selectionEnd;
        ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(epos);
        ta.selectionStart = ta.selectionEnd = s + 2;
        paint();
      }
    });
    metrics();
    // A resize-y drag or a rows change moves the geometry: re-copy the
    // metrics so the backdrop keeps tracking the real box.
    if (window.ResizeObserver) new ResizeObserver(metrics).observe(ta);
    ta._dbCode = { paint, sync, metrics, errors: new Set() };
    return ta._dbCode;
  }
  window.dbCodeEditorMount = dbCodeEditorMount;

  /* (2026.12.15-4) THE LIVE ERROR RAIL. The live compiler (97-livelint.js)
   * reports the REAL compiler's error lines; this pushes them onto the
   * editor's backdrop as red rails. The editor itself is untouched - the
   * tints are a view, exactly like the tokens. */
  function dbCodeSetErrors(ta, lines) {
    if (!ta || !ta._dbCode) return;
    const set = new Set((Array.isArray(lines) ? lines : [lines])
      .map(Number).filter(n => n > 0));
    ta._dbCode.errors = set;
    ta._dbCode.paint();
  }
  window.dbCodeSetErrors = dbCodeSetErrors;

  /* A read-only well can carry the same tints: given a container that holds
   * .dsl-line rows (the right rail's HEAD preview), mark the bad rows. */
  window.dbWellMarkErrors = function dbWellMarkErrors(well, lines) {
    if (!well) return;
    const set = new Set((Array.isArray(lines) ? lines : [lines])
      .map(Number).filter(n => n > 0));
    well.querySelectorAll('.dsl-line').forEach((row, i) => {
      row.classList.toggle('db-errline', set.has(i + 1));
    });
  };

  /* ------------------------------------------------------------------
   * AUTO-WIRING. Textareas opt in declaratively with data-db-lang, so
   * static markup (index.html) and runtime-built popups (the AI wells,
   * the plan relay) get the same treatment with no per-caller code.
   * ------------------------------------------------------------------ */
  function dbSyntaxMountIn(root) {
    (root || document).querySelectorAll('textarea[data-db-lang]').forEach(ta => {
      dbCodeEditorMount(ta, ta.dataset.dbLang);
    });
  }
  window.dbSyntaxMountIn = dbSyntaxMountIn;

  // The static markup's own surfaces mount NOW (this file runs after the
  // DOM exists - every script sits at the end of <body>); the ones that
  // live inside closed modals park as PENDING and mount on their first
  // focus, when their geometry is real. Late arrivals - popups that
  // build their textareas at runtime (the AI wells, the plan relay) -
  // mount through the observer.
  dbSyntaxMountIn(document);
  new MutationObserver(() => dbSyntaxMountIn(document))
    .observe(document.body, { childList: true, subtree: true });
  // The pending mounts' trigger: the modal opened and the field took
  // focus (or was clicked) - mount it now, with real metrics.
  const dbCodeFocusMount = (e) => {
    const ta = e.target;
    if (ta && ta.tagName === 'TEXTAREA' && ta.dataset.dbLang
        && ta.dataset.dbCode !== '1') {
      dbCodeEditorMount(ta, ta.dataset.dbLang);
    }
  };
  document.addEventListener('focusin', dbCodeFocusMount, true);
  document.addEventListener('pointerdown', dbCodeFocusMount, true);

  /* (2026.12.15-3) THE READ-ONLY SOURCES UPGRADE. The right rail's DSL
   * well (13-dsl-well.js) already drew line numbers and coloured tokens;
   * its vocabulary stopped at the model grammar and its palette predates
   * this round. It keeps its gutter and structure - the highlighter it
   * calls now renders through the full-vocabulary, IDE-palette version
   * above, so every track's document reads like the editor it is typed
   * into. */
  (function upgradeDslWell() {
    if (typeof highlightDsl !== 'function') return;
    window.__dbOrigHighlightDsl = window.__dbOrigHighlightDsl || highlightDsl;
    // highlightDsl is a function declaration in 13-dsl-well.js, shared
    // through this scope: re-point it at the new grammar by wrapping the
    // LINE renderer it shares. The well calls highlightDsl(src) and
    // renders its own gutter, so the replacement keeps the gutter by
    // delegating line splitting to the original structure.
    highlightDsl = function dbHighlightDslWithGutter(src) {
      const lines = String(src || '').split('\n');
      return lines.map((raw, i) => {
        const n = String(i + 1).padStart(2, '0');
        const body = raw.trim()
          ? dbHighlightDsl(raw)
          : '<span>&nbsp;</span>';
        return `<div class="dsl-line"><span class="dsl-gutter">${n}</span><span>${body}</span></div>`;
      }).join('');
    };
  })();
