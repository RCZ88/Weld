/* =====================================================================
 * DesignBridge Studio - 25-intake.js
 * INTAKE - many documents from one pasted AI answer.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * INTAKE — many documents from one answer
   * The prompt leaves in one copy; the answer can come back carrying six
   * assets, or three takes on one. Pasting them one at a time was the slowest
   * part of the loop, so this splits the blob, compiles every document for
   * real, and files each one either as a new asset or as the next version of
   * the asset whose name it carries.
   * ===================================================================== */
  const intakeModal = document.getElementById('intake-modal');

  /* =====================================================================
   * (2026.12.20-8) THE TYPED SPLIT, CLIENT SIDE - a faithful port of the
   * server's split_typed_blocks (studio/dsl.py), so the DETECT line counts
   * EXACTLY what the server will file. The old client splitter was the
   * fence-only regex from before the 2026.12.19-5 rework: one fence
   * holding SIX documents counted as ONE ("the compiler only detects one
   * asset"), and bare documents outside any fence were dropped the
   * moment a single fence matched. Same law as the server, same order:
   * fences / sentinels / markers are recovered by span, every span is cut
   * on top-level declarations (N documents in one fence = N), the bare
   * remainder is cut the same way, `prop`/`props` blocks come back marked
   * REJECTED so the detect can refuse them by name before anything is
   * written.
   * ===================================================================== */
  const INTAKE_REJECTED_FIX = {
    prop: 'weapons and models open with `model`; the props track opens with `design`',
    props: 'weapons and models open with `model`; the props track opens with `design`',
  };
  const INTAKE_DECL_TO_KIND = {
    model: 'model', prop: 'prop', texture: 'texture', design: 'prop',
    structure: 'structure', flora: 'flora', soundbank: 'sfx', sfx: 'sfx',
    vfxbank: 'vfx', vfx: 'vfx', fx: 'vfx',
  };
  // every statement head the five grammars allow (studio/dsl.py
  // BODY_KEYWORDS) - decides where a document stops and prose resumes
  const INTAKE_BODY_KEYWORDS = new Set(('model texture design bone box animation key event fx sfx note soundbank vfxbank vfx ' +
    'showcase group layer example ' +
    'cyl tube sphere cone pyramid wedge hexagon ngon prism dome socket spin shake ' +
    'profile solid assembly part fill noise gradient brick planks checker stripes scatter veins dither ' +
    'bevel outline path slot hole circle ellipse rect poly ' +
    'structure zone material place room door window colonnade stairs collapse rubble damage clear ' +
    'flora trunk root branch canopy moss vine float lobe shelf needles frond').split(' '));
  // the v2 bank vocabulary - only ever consulted INSIDE a bank block
  const INTAKE_BANK_BODY_KEYWORDS = new Set(('effect cue track key emit spawn age field render light at on burst hitstop ' +
    'size alpha color spin drag gravityscale emissive width gravity wind turbulence vortex attract ' +
    'collide buoyancy speed dir life mass rot0 alpha0 seedjitter intensity radius flicker shadows ' +
    'blend soft fresnel hdr uvscroll flipbook tess widthoverlength orient sheet mesh kind ' +
    'layer osc filter env lfo mod sample bus duck duckother reverb distance occlude doppler ' +
    'priority maxvoices variance gain pitch seed loop dur').split(' '));
  const INTAKE_CUT_ANY_DECL = /^(model|prop|props|texture|design|structure|flora|soundbank|vfxbank)\s+["\w]/i;
  const INTAKE_DOC_START_RE = /^(model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx|fx)\s+["\w]/;
  const INTAKE_DOC_NAME_RE = /^(?:model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx|fx)\s+"?([A-Za-z0-9_\-]+)"?/;
  const INTAKE_SENTINEL_RE = /<<<\s*DESIGN\b([\s\S]*?)(?:>>>|$)/gi;
  const INTAKE_MARKER_RE = /(?:^|\n)[ \t]*(?:BEGIN[_ ]DESIGN|DESIGN[_ ]START)[ \t]*\r?\n([\s\S]*?)(?:\n[ \t]*(?:END[_ ]DESIGN|DESIGN[_ ]END)|$)/gi;

  function intakeVocabOf(kind) {
    // the server's _cut_vocab: banks continue on BODY_KEYWORDS UNION the
    // bank vocabulary (note/showcase/group/layer/example live in the base
    // list - a bank's own trailer lines are statements, not prose)
    if (kind === 'vfx' || kind === 'sfx') {
      if (!INTAKE_BANK_UNION) {
        INTAKE_BANK_UNION = new Set([...INTAKE_BODY_KEYWORDS, ...INTAKE_BANK_BODY_KEYWORDS]);
      }
      return INTAKE_BANK_UNION;
    }
    return INTAKE_BODY_KEYWORDS;
  }
  let INTAKE_BANK_UNION = null;
  function intakeStmtHead(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    return s.split(' ')[0].toLowerCase().replace(/"/g, '').replace(/:$/, '').split('=')[0];
  }
  function intakeLooksSource(block) {
    const TOP = ['model', 'design', 'texture', 'structure', 'flora',
                 'soundbank', 'vfxbank', 'fx', 'sfx', 'vfx'];
    for (const raw of String(block || '').split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      return TOP.includes(line.split(' ')[0].toLowerCase().replace(/"/g, ''));
    }
    return false;
  }
  function intakeIsJsonBlock(block) {
    const t = String(block || '').trim();
    if (!t.startsWith('{') || !t.endsWith('}')) return false;
    try { return typeof JSON.parse(t) === 'object' && JSON.parse(t) !== null; }
    catch { return false; }
  }

  /** Every fence as {start, end, first, body, closed} - sequential ```
   *  pairing over ALL marker lines, the server's _fence_spans. */
  function intakeFenceSpans(raw) {
    const marks = [];
    const re = /```[ \t]*([^\n]*)\r?(?:\n|$)/g;
    let m;
    while ((m = re.exec(raw)) !== null) marks.push({ at: m.index, end0: m.index + m[0].length, first: (m[1] || '').trim() });
    const out = [];
    for (let i = 0; i < marks.length; i += 2) {
      const mk = marks[i];
      let end, closed;
      if (i + 1 < marks.length) { end = marks[i + 1].at; closed = true; }
      else { end = raw.length; closed = false; }
      let body = raw.slice(mk.end0, end);
      if (closed) body = body.replace(/\r?\n?[ \t]*$/, '');
      out.push({ start: mk.at, end, first: mk.first, body, closed });
    }
    return out;
  }

  /** One line stream -> typed blocks - the server's _cut_typed. A block
   *  opens on a top-level declaration (or a bare bank head when nothing
   *  is open), continues across indented children, blank lines and
   *  comments, and closes at the NEXT declaration or after two column-0
   *  prose lines. */
  function intakeCutTyped(lines, base, how) {
    const blocks = [];
    let cur = null;
    const close = () => {
      if (!cur) return;
      const buf = cur.lines;
      const vocab = intakeVocabOf(cur.kind);
      while (buf.length && buf[buf.length - 1].trim()
             && !vocab.has(intakeStmtHead(buf[buf.length - 1]))
             && !buf[buf.length - 1].trim().startsWith('#')
             && !buf[buf.length - 1].trim().startsWith('//')) buf.pop();
      while (buf.length && !buf[buf.length - 1].trim()) buf.pop();
      const body = buf.join('\n').replace(/^\n+/, '').replace(/\s+$/, '');
      if (body) {
        const head = body.split('\n')[0].split(' ')[0] || '';
        blocks.push({ type: cur.kind, id: cur.id, body, start: cur.start,
                     how, reject: cur.reject || '', head });
      }
      cur = null;
    };
    lines.forEach((raw, i) => {
      const line = raw.trim();
      if (!line) { if (cur) cur.lines.push(raw); return; }
      if (line.startsWith('```') || line.startsWith('#') || line.startsWith('//')) {
        if (cur) cur.lines.push(raw);
        return;
      }
      const first = (line.split(' ')[0] || '').toLowerCase().replace(/"/g, '').replace(/:$/, '');
      if (INTAKE_CUT_ANY_DECL.test(line)
          || (cur === null && INTAKE_DOC_START_RE.test(line))) {
        close();
        const kind = INTAKE_DECL_TO_KIND[first] || first;
        if (INTAKE_REJECTED_FIX[first]) {
          const mid = /^\w+\s+"?([A-Za-z0-9_\-]+)"?/.exec(line);
          cur = { kind, id: mid ? mid[1] : first, lines: [raw],
                  start: base + i, misses: 0, reject: INTAKE_REJECTED_FIX[first] };
        } else {
          const mid = INTAKE_DOC_NAME_RE.exec(line);
          cur = { kind, id: mid ? mid[1] : first, lines: [raw], start: base + i, misses: 0 };
        }
        return;
      }
      if (cur === null) return;                    // prose between blocks
      if (raw[0] === ' ' || raw[0] === '\t') { cur.lines.push(raw); cur.misses = 0; return; }   // a child
      if (intakeVocabOf(cur.kind).has(intakeStmtHead(raw))) { cur.lines.push(raw); cur.misses = 0; return; }
      // column-0 prose: one line of grace, two ends the block (the
      // server's misses counter, exactly)
      cur.lines.push(raw);
      cur.misses = (cur.misses || 0) + 1;
      if (cur.misses >= 2) close();
    });
    close();
    return blocks;
  }

  /** The typed split itself - (blocks, diags), the server's contract. */
  function intakeBlocksOf(text) {
    const raw = String(text || '').replace(/\r\n/g, '\n');
    if (!raw.trim()) return { blocks: [], diags: [] };
    const diags = [];
    INTAKE_SENTINEL_RE.lastIndex = 0;
    for (const m of raw.matchAll(INTAKE_SENTINEL_RE)) {
      diags.push({ line: raw.slice(0, m.index).split('\n').length,
                   message: '<<<DESIGN ... >>> delimiters are malformed - the document inside was recovered, but send each document in one fenced block instead',
                   code: 'SENTINEL-DEPRECATED' });
    }
    const cands = [];               // {start, end, body, how}
    for (const s of intakeFenceSpans(raw)) {
      const fw = s.first ? s.first.split(' ')[0].toLowerCase().replace(/"/g, '') : '';
      let block = /^\w+\s+\S/.test(s.first) && INTAKE_DECL_TO_KIND[fw]
        ? (s.first + '\n' + s.body) : s.body;
      INTAKE_SENTINEL_RE.lastIndex = 0;
      const inner = INTAKE_SENTINEL_RE.exec(block);
      if (inner) block = inner[1].replace(/^\n+/, '').replace(/\s+$/, '');
      if (!s.closed && block.trim()) {
        diags.push({ line: raw.slice(0, s.start).split('\n').length,
                     message: 'fence opened here was never closed - recovered to the end of the reply',
                     code: 'FENCE-OPEN' });
      }
      cands.push({ start: s.start, end: s.end, body: block.trim(), how: 'fence' });
    }
    INTAKE_SENTINEL_RE.lastIndex = 0;
    for (const m of raw.matchAll(INTAKE_SENTINEL_RE))
      cands.push({ start: m.index, end: m.index + m[0].length, body: m[1].trim(), how: 'sentinel' });
    INTAKE_MARKER_RE.lastIndex = 0;
    for (const m of raw.matchAll(INTAKE_MARKER_RE))
      cands.push({ start: m.index, end: m.index + m[0].length, body: m[1].trim(), how: 'marker' });
    cands.sort((a, b) => a.start - b.start || (b.end - a.start) - (a.end - b.start));
    const accepted = [];
    for (const c of cands) {
      if (!c.body) continue;
      if (accepted.some(a => c.start >= a.start && c.end <= a.end)) continue;   // dedupe
      if (intakeLooksSource(c.body) || intakeIsJsonBlock(c.body)) accepted.push(c);
    }
    const typed = [];
    for (const a of accepted) {
      if (intakeIsJsonBlock(a.body)) {
        typed.push({ type: 'slotmap', id: '', body: a.body,
                     start: raw.slice(0, a.start).split('\n').length, how: a.how, reject: '' });
        continue;
      }
      for (const b of intakeCutTyped(a.body.split('\n'), raw.slice(0, a.start).split('\n').length, a.how))
        typed.push(b);
    }
    // bare declarations in whatever the spans did not cover
    const masked = raw.split('');
    for (const a of accepted) for (let i = a.start; i < Math.min(a.end, masked.length); i++)
      if (masked[i] !== '\n') masked[i] = ' ';
    for (const b of intakeCutTyped(masked.join('').split('\n'), 1, 'bare'))
      if (b.body && !typed.some(t => t.body === b.body)) typed.push(b);
    // exact start lines, paste order, identical bodies deduped
    for (const b of typed) {
      if (b.type === 'slotmap') continue;
      const head = b.body.split('\n')[0].slice(0, 80);
      const p = raw.indexOf(head);
      if (p >= 0) b.start = raw.slice(0, p).split('\n').length;
    }
    typed.sort((a, b) => a.start - b.start);
    const seen = new Set();
    const uniq = [];
    for (const b of typed) { if (seen.has(b.body)) continue; seen.add(b.body); uniq.push(b); }
    return { blocks: uniq, diags };
  }

  /** The bodies the server will file - the intake's own count and gate. */
  function intakeSplit(text) {
    return intakeBlocksOf(text).blocks.map(b => b.body);
  }
  window.__intakeSplitTyped = intakeBlocksOf;

  function intakeDocName(doc) {
    // Same rule as the server's document_name(): a BARE track keyword
    // line ("flora" alone - a fence tag that rode along) names nothing.
    const BARE = /^(model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx|fx)$/;
    let seen = 0;
    for (const raw of String(doc).split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      if (++seen > 6) break;
      const words = line.split(/\s+/);
      if (words.length === 1 && BARE.test(words[0].toLowerCase())) continue;
      const m = /^(?:model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx)\s+"?([A-Za-z0-9_-]+)"?/.exec(line);
      if (m) return m[1];
    }
    return '';
  }

  /** A bank's appointed showcase target, read straight off its own
   *  `showcase <model> [socket=] [anim=]` line - what the operator asked
   *  to SEE in the batch input: what the effects are going to map to. */
  function intakeShowcaseOf(body) {
    for (const raw of String(body || '').split('\n')) {
      const m = /^\s*showcase\s+([\w-]+)(.*)$/.exec(raw.trim());
      if (!m) continue;
      const socket = /socket=([\w-]+)/.exec(m[2]);
      const anim = /anim=([\w-]+)/.exec(m[2]);
      return { model: m[1], socket: socket ? socket[1] : '', anim: anim ? anim[1] : '' };
    }
    return null;
  }

  /** Say what will happen before it happens — the whole point of a batch
   *  operation is seeing the plan while it is still editable. Every line
   *  names the PATH it will land on, and the replace count is said out
   *  loud, because 'known asset' hides what actually happens to it. */
  function renderIntakeDetect() {
    const { blocks, diags } = intakeBlocksOf(document.getElementById('intake-input').value);
    const docs = blocks.map(b => b.body);
    const mode = document.getElementById('intake-mode').value;
    const fhost = document.getElementById('intake-filing');
    const fo = readFilingOptions(fhost);
    const folder = fo.folder || '';
    const el = document.getElementById('intake-detect');
    const explain = document.getElementById('intake-explain');
    const p = getActiveProject();
    // (2026.12.20-8) THE TYPE BREAKDOWN, said out loud BEFORE anything is
    // filed: "4 MODELS · 1 VFX BANK · 1 SFX BANK" - the amount of each
    // different type the paste carries, plus the refused prop headers
    // counted as what they are.
    const byKind = {};
    for (const b of blocks) {
      const k = b.reject ? 'rejected' : (b.type || 'model');
      byKind[k] = (byKind[k] || 0) + 1;
    }
    const KIND_LABEL = { model: 'MODEL', prop: 'PROP', texture: 'TEXTURE',
                         structure: 'STRUCTURE', flora: 'FLORA',
                         sfx: 'SFX BANK', vfx: 'VFX BANK', slotmap: 'SLOTMAP',
                         rejected: 'REFUSED (prop)' };
    const KIND_ORDER = ['model', 'prop', 'texture', 'structure', 'flora',
                        'sfx', 'vfx', 'slotmap', 'rejected'];
    const breakdown = KIND_ORDER.filter(k => byKind[k])
      .map(k => `${byKind[k]} ${KIND_LABEL[k] || k.toUpperCase()}`).join(' · ');
    if (!docs.length) {
      el.textContent = 'nothing detected yet';
      el.className = 'font-mono text-[10.5px] text-zinc-500';
    } else {
      const known = blocks.filter(b => !b.reject && Object.values(state.projects)
        .some(x => x.name === b.id || x.id === b.id)).length;
      const at = folder ? ` into ${folder}/` : '';
      let line = `${docs.length} document${docs.length === 1 ? '' : 's'}${at}`
        + (breakdown ? ` · ${breakdown}` : '');
      if (mode === 'auto') line += ` · ${known} match an existing asset · landing: ${(FO_PLACEMENTS[fo.placement] || {}).label || '—'}`;
      else if (mode === 'versions') line += ` · ${docs.length} new version${docs.length === 1 ? '' : 's'} of ${p ? p.name : '—'}`;
      else line += ` · all new assets${at}`;
      el.textContent = line + (docs.length > 24 ? ' — over the 24 limit' : '');
      el.className = `font-mono text-[10.5px] ${docs.length > 24 ? 'text-amber-300' : 'text-zinc-300'}`;
    }
    // (2026.12.20-8) THE PER-DOCUMENT PLAN: one row per document - what
    // it is, its type, and WHAT IT MAPS TO (the destination the filing
    // will actually use), banks included: their appointed showcase model,
    // socket and animation, read off their own showcase= line. A
    // REJECTED prop row says why, in red, before anything is written.
    let plan = document.getElementById('intake-plan');
    if (!plan) {
      plan = document.createElement('div');
      plan.id = 'intake-plan';
      plan.className = 'flex flex-col gap-1 max-h-44 overflow-y-auto db-scroll hidden';
      const ta = document.getElementById('intake-input');
      if (ta && ta.parentElement) ta.parentElement.insertBefore(plan, ta.nextSibling);
    }
    if (!blocks.length) {
      plan.innerHTML = '';
      plan.classList.add('hidden');
    } else {
      plan.classList.remove('hidden');
      plan.innerHTML = blocks.map((b, i) => {
        const nm = b.id || intakeDocName(b.body) || `document ${i + 1}`;
        const kind = b.reject ? 'rejected' : (b.type || 'model');
        const icon = TRACK_ICONS[b.type] || 'data_object';
        const knownP = (b.reject || kind === 'slotmap') ? null
          : Object.values(state.projects).find(x => x.name === nm || x.name === b.id);
        let dest, tone, dot;
        if (b.reject) {
          dest = `REFUSED — opens with '${b.head || '?'}'; fix: ${b.reject}`;
          tone = 'text-red-300/90 border-red-400/25 bg-red-400/[0.06]';
          dot = '✕';
        } else if (kind === 'slotmap') {
          dest = 'the batch-mapping door binds it after the models land';
          tone = 'border-white/[0.07] bg-white/[0.03]';
          dot = '●';
        } else if (mode === 'assets') {
          dest = `→ new asset${folder ? ` in ${folder}/` : ''}`;
          tone = 'border-white/[0.07] bg-white/[0.03]';
          dot = '●';
        } else if (mode === 'versions') {
          dest = `→ next version of ${p ? p.name : 'the open asset'}`;
          tone = 'border-emerald-400/20 bg-emerald-400/[0.04]';
          dot = '●';
        } else if (knownP) {
          const pol = (FO_PLACEMENTS[fo.placement] || {}).label || 'ASK';
          dest = `→ matches ${knownP.name}${knownP.folder ? ` (${knownP.folder}/)` : ''} — landing: ${pol}`;
          tone = 'border-amber-400/20 bg-amber-400/[0.04]';
          dot = '●';
        } else {
          dest = `→ new asset${folder ? ` in ${folder}/` : ''}`;
          tone = 'border-white/[0.07] bg-white/[0.03]';
          dot = '●';
        }
        // a bank's own showcase line: what its effects map ONTO
        let sc = '';
        if (kind === 'sfx' || kind === 'vfx') {
          const s = intakeShowcaseOf(b.body);
          if (s) sc = `<span class="text-zinc-500"> · showcases on <span class="text-zinc-300">${escapeHtml(s.model)}</span>${s.socket ? ` @ ${escapeHtml(s.socket)}` : ''}${s.anim ? ` · anim <span class="text-zinc-300">${escapeHtml(s.anim)}</span>` : ''}</span>`;
        }
        return `
        <div class="px-2 py-1 rounded-lg border ${tone} flex items-center gap-1.5">
          <span class="material-symbols-outlined text-[11px] text-zinc-400 shrink-0">${escapeHtml(icon)}</span>
          <span class="font-mono text-[10px] font-semibold ${b.reject ? 'text-red-300' : 'text-zinc-100'} shrink-0">${escapeHtml(nm)}</span>
          <span class="font-mono text-[8.5px] text-zinc-500 shrink-0">${escapeHtml(KIND_LABEL[kind] || String(kind).toUpperCase())}</span>
          <span class="font-mono text-[8.5px] ${b.reject ? 'text-red-300/80' : 'text-zinc-500'} truncate">${dot} ${escapeHtml(dest)}${sc}</span>
        </div>`;
      }).join('') + (diags.length ? `
        <div class="px-2 py-1 rounded-lg border border-amber-400/20 bg-amber-400/[0.05] font-mono text-[8.5px] text-amber-200/80">
          ${diags.length} handling note(s): ${escapeHtml(diags.map(d => d.code).join(', '))} — the documents inside were recovered</div>` : '');
    }
    // The explain line IS the landing contract, in the module's own words
    // - the same words every other door uses, so filing never surprises.
    explain.innerHTML = mode === 'versions'
      ? `Every document becomes the next version of ${p ? p.name : 'the open asset'}, in the order pasted — that is how you compare three takes on one thing. A document that does not compile is still filed, with its diagnostics.`
      : mode === 'assets'
        ? `Every document becomes its own new asset${folder ? ` in <span class="text-zinc-300">${escapeHtml(folder)}/</span>` : ''}, even when its name matches something you already have. A document that does not compile is still filed, with its diagnostics.`
        : escapeHtml((FO_PLACEMENTS[fo.placement] || {}).desc
          || 'Names that already exist stop and ask. Everything else files as new.');
  }

  /** THE FILING OPTIONS BLOCK (the shared module). The Routing select
   *  picks the coarse shape; this always renders the COMPLETE landing:
   *  where it lands, the folder location, the track. AUTO remembers the
   *  last choice; the two locked modes stand down the fields that do not
   *  apply instead of hiding the block, so the contract is always on
   *  screen in the same place. */
  function renderIntakeFiling() {
    const host = document.getElementById('intake-filing');
    if (!host) return;
    const mode = document.getElementById('intake-mode').value;
    const p = getActiveProject();
    if (mode === 'versions') {
      renderFilingOptions(host, {
        id: 'intake', kind: 'paste', placements: ['version'], defaultPlacement: 'version',
        remember: false, showFolder: false, showTrack: false,
      });
    } else if (mode === 'assets') {
      renderFilingOptions(host, {
        id: 'intake', kind: 'paste', placements: ['new'], defaultPlacement: 'new',
        remember: false, folderLabel: 'Folder for the new assets', showTrack: true,
        onChange: renderIntakeDetect,
      });
    } else {
      renderFilingOptions(host, {
        id: 'intake', kind: 'paste',
        placements: ['ask', 'version', 'copy', 'replace'],
        defaultPlacement: 'ask',
        folderLabel: 'Folder for new assets & copies',
        showTrack: true,
        onChange: renderIntakeDetect,
      });
    }
  }

  /* =====================================================================
   * DUPLICATE NAMES - the decision dialog.
   *
   * A document whose model name matches an existing asset used to become
   * that asset's next version silently - replacing the head wherever the
   * asset was, without asking. Now the intake comes back carrying the
   * collisions and NOTHING is written until each one is decided:
   * REPLACE THE HEAD (overwrite it in place, same tag), ADD AS NEW
   * VERSION, CREATE A COPY, or SKIP, per name or all at once.
   *
   * Every row says WHAT is being replaced and WHERE it lives: the asset's
   * folder path, the head revision's tag/date/status - and, for a copy,
   * the folder the copy would land in. A batch decision made blind is a
   * batch decision regretted.
   * ===================================================================== */
  function askIntakeDuplicates(collisions, message, destination) {
    return new Promise(resolve => {
      let root = document.getElementById('dup-decide-modal');
      if (root) root.remove();
      root = document.createElement('div');
      root.id = 'dup-decide-modal';
      root.className = 'fixed inset-0 z-[130] hidden items-center justify-center bg-black/70 backdrop-blur-sm';
      const choice = {};          // name -> 'replace' | 'version' | 'copy' | 'skip'
      const dest = String(destination || '').trim();
      root.innerHTML = `
        <div class="w-[640px] max-w-[94vw] max-h-[88vh] flex flex-col rounded-3xl bg-[#0d0f14] border border-amber-400/25 shadow-2xl overflow-hidden" style="animation:modalIn .16s ease-out">
          <div class="px-5 pt-4 pb-3 border-b border-white/[0.08] flex items-center gap-2">
            <span class="material-symbols-outlined text-[16px] text-amber-300">warning</span>
            <div class="min-w-0">
              <div class="font-mono text-[11px] font-bold text-white">NAME${collisions.length === 1 ? '' : 'S'} ALREADY EXIST${collisions.length === 1 ? 'S' : ''} — WHAT REPLACES WHAT</div>
              <div class="font-mono text-[10px] text-zinc-400">nothing has been written yet</div>
            </div>
            <button class="ml-auto p-1 rounded-lg hover:bg-white/10 tactile-btn" id="dup-close">
              <span class="material-symbols-outlined text-[16px] text-zinc-400">close</span>
            </button>
          </div>
          <div class="px-5 py-3 border-b border-white/[0.06] font-mono text-[10px] text-zinc-400 leading-snug">
            ${escapeHtml(message || '')}
          </div>
          <div class="flex-1 overflow-y-auto px-5 py-3 flex flex-col gap-2">
            ${collisions.map(c => {
              const fp = String(c.folder || '').trim();
              const path = fp ? `${fp}/${c.name}` : `${c.name}  (unfiled)`;
              const headBit = c.headTag
                ? `head ${escapeHtml(c.headTag)} · ${escapeHtml(String(c.headStatus || 'PASS'))}${c.headErrors ? ` · ${c.headErrors} err` : ''}${c.headDate ? ` · ${escapeHtml(String(c.headDate))}` : ''}`
                : `${c.revisions || 0} revision(s) on file`;
              return `
              <div class="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] flex flex-col gap-1.5" data-dup-row="${escapeHtml(c.name)}">
                <div class="flex items-center gap-2 flex-wrap">
                  <div class="flex flex-col min-w-0 flex-1">
                    <span class="font-mono text-[10.5px] font-semibold text-zinc-100 truncate" title="${escapeHtml(path)}">${escapeHtml(c.name)}</span>
                    <span class="font-mono text-[9px] text-zinc-500 truncate">
                      <span class="material-symbols-outlined text-[9px] align-middle text-zinc-500">folder_open</span>
                      ${escapeHtml(path)} · ${headBit}
                    </span>
                  </div>
                  <div class="flex items-center gap-1 shrink-0 flex-wrap" data-dup-choice="${escapeHtml(c.name)}">
                    ${[['replace', 'REPLACE HEAD'], ['version', 'NEW VERSION'], ['copy', 'NEW COPY'], ['skip', 'SKIP']].map(([v, lab]) => `
                      <button class="px-2 py-1 rounded-lg font-mono text-[9.5px] font-bold border tactile-btn"
                              data-dup-pick="${escapeHtml(c.name)}" data-dup-val="${v}"
                              title="${v === 'replace'
                                ? 'The head revision\u2019s SOURCE is overwritten by this document - same revision, same tag, new date. The model on file becomes this document.'
                                : v === 'version'
                                  ? 'Compile this document as the asset\u2019s NEXT revision - the head moves to it, the old one stays in history'
                                  : v === 'copy'
                                    ? `File it as a NEW asset${dest ? ` in ${dest}/` : ''}; the original is untouched`
                                    : 'File nothing for this name'}">${lab}</button>`).join('')}
                  </div>
                </div>
                <div class="font-mono text-[8.5px] text-zinc-600 leading-snug" data-dup-effect="${escapeHtml(c.name)}">pick what happens to ${escapeHtml(path)}</div>
              </div>`;
            }).join('')}
          </div>
          <div class="px-5 py-3 border-t border-white/[0.08] flex items-center gap-2 flex-wrap">
            <span class="font-mono text-[9.5px] text-zinc-500 flex-1">apply one choice to all:</span>
            <button class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="dup-all-replace" title="Every collision's head revision is overwritten by its document, in place">ALL: REPLACE HEAD</button>
            <button class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="dup-all-version">ALL: NEW VERSION</button>
            <button class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="dup-all-copy">ALL: NEW COPY</button>
            <button class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn" id="dup-all-skip">ALL: SKIP</button>
          </div>
          <div class="px-5 py-3 border-t border-white/[0.08] flex items-center gap-2">
            <span class="font-mono text-[9.5px] text-zinc-500" id="dup-note">pick for every name</span>
            <div class="flex-1"></div>
            <button class="px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] font-mono text-[10.5px] font-semibold text-zinc-200 tactile-btn" id="dup-cancel">CANCEL</button>
            <button class="px-3.5 py-1.5 rounded-full bg-amber-400/90 hover:bg-amber-300 font-mono text-[10.5px] font-bold text-black tactile-btn" id="dup-file" disabled>FILE EVERYTHING</button>
          </div>
        </div>`;
      document.body.appendChild(root);
      root.classList.remove('hidden'); root.classList.add('flex');

      const EFFECT = {
        replace: n => `REPLACE HEAD: ${n}'s current head revision is overwritten by this document — same revision, same tag, new source & date. History count unchanged.`,
        version: n => `NEW VERSION: this document becomes ${n}'s next revision — the head moves to it, the previous one stays in history.`,
        copy: n => `NEW COPY: files a new asset (a free name is derived from ${n})${dest ? ` in ${dest}/` : ' in the chosen folder'} — the original is untouched.`,
        skip: n => `SKIP: nothing is filed for ${n} — the import simply passes it over.`,
      };
      const paint = () => {
        collisions.forEach(c => {
          const picked = choice[c.name];
          root.querySelectorAll(`[data-dup-pick="${CSS.escape(c.name)}"]`).forEach(b => {
            const on = b.dataset.dupVal === picked;
            b.className = 'px-2 py-1 rounded-lg font-mono text-[9.5px] font-bold border tactile-btn '
              + (on ? (picked === 'skip'
                  ? 'bg-zinc-500/30 border-zinc-400/50 text-zinc-200'
                  : picked === 'copy'
                    ? 'bg-sky-400/20 border-sky-400/50 text-sky-200'
                    : picked === 'version'
                      ? 'bg-emerald-400/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-amber-400/20 border-amber-400/50 text-amber-200')
                : 'bg-white/[0.04] border-white/10 text-zinc-400 hover:text-zinc-200');
          });
          const eff = root.querySelector(`[data-dup-effect="${CSS.escape(c.name)}"]`);
          if (eff) {
            eff.textContent = picked ? EFFECT[picked](c.name)
              : `pick what happens to ${String(c.folder ? c.folder + '/' : '')}${c.name}`;
            eff.className = 'font-mono text-[8.5px] leading-snug '
              + (picked === 'replace' ? 'text-amber-300/90' : picked ? 'text-zinc-500' : 'text-zinc-600');
          }
        });
        const done = collisions.every(c => choice[c.name]);
        const btn = root.querySelector('#dup-file');
        btn.disabled = !done;
        btn.classList.toggle('opacity-40', !done);
        const reps = collisions.filter(c => choice[c.name] === 'replace').length;
        root.querySelector('#dup-note').textContent = done
          ? `ready to file${reps ? ` — ${reps} head revision(s) will be REPLACED` : ''}`
          : `pick for every name (${collisions.length - Object.keys(choice).filter(k => choice[k]).length} left)`;
      };
      root.querySelectorAll('[data-dup-pick]').forEach(b =>
        b.addEventListener('click', () => {
          choice[b.dataset.dupPick] = b.dataset.dupVal;
          paint();
        }));
      [['#dup-all-replace', 'replace'], ['#dup-all-version', 'version'], ['#dup-all-copy', 'copy'], ['#dup-all-skip', 'skip']]
        .forEach(([sel, val]) => root.querySelector(sel).addEventListener('click', () => {
          collisions.forEach(c => { choice[c.name] = val; });
          paint();
        }));
      const finish = v => { root.remove(); resolve(v); };
      root.querySelector('#dup-close').addEventListener('click', () => finish(null));
      root.querySelector('#dup-cancel').addEventListener('click', () => finish(null));
      root.addEventListener('click', e => { if (e.target === root) finish(null); });
      root.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); finish(null); } });
      root.querySelector('#dup-file').addEventListener('click', () => {
        if (collisions.every(c => choice[c.name])) finish(choice);
      });
      paint();
    });
  }

  /** File an intake, asking about duplicate names on the way.
   *  Resolves to {boot} when filed, or null when cancelled.
   *  (2026.12.6-1) A REAL BATCH GOES THROUGH THE JOB ROUTE: a paste of
   *  three or more documents is one-by-one work, so it runs on the
   *  server with a progress heartbeat and the busy bar shows WHICH
   *  document is compiling and how many are left ("4 / 12 · tower_keep")
   *  instead of a bare "COMPILING…". One or two documents keep the
   *  direct one-request round - the job machinery would cost more than
   *  the compile it measures. */
  const INTAKE_JOB_MIN_DOCS = 3;

  /** The watched round: start the job, poll its status, resolve the boot
   *  payload (needsDecision included - the duplicate dialog works on the
   *  job route exactly as it does on the direct one). */
  function fileIntakeViaJob(payload) {
    return new Promise(async (resolve, reject) => {
      let jid = '';
      try {
        const start = await apiCall('/api/intake/job', {
          method: 'POST', body: JSON.stringify(payload) });
        jid = start.job;
      } catch (err) { reject(err); return; }
      busyOn('FILING THE BATCH…', 'starting…');
      let dead = 0;
      const timer = setInterval(async () => {
        let st;
        try {
          st = await apiCall(`/api/intake/job/status?job=${encodeURIComponent(jid)}`, { method: 'GET' }, true);
          dead = 0;
        } catch (err) {
          // A dead poll is not a dead job until it repeats: the server may
          // simply be busy compiling. Give it three honest tries.
          if (++dead < 3) return;
          clearInterval(timer); busyOff(); reject(err); return;
        }
        busyProgress(st.done_n, Math.max(st.total, 1),
          st.total ? `${st.done_n} / ${st.total} · ${st.current}` : 'reading the documents…');
        if (st.failed) { clearInterval(timer); busyOff(); reject(new Error(st.error || 'the intake failed')); return; }
        if (st.done && st.result != null) { clearInterval(timer); busyOff(); resolve(st.result); }
      }, 300);
    });
  }

  async function fileIntake(payload) {
    const docCount = intakeSplit(payload.text || '').length;
    const send = docCount >= INTAKE_JOB_MIN_DOCS
      ? fileIntakeViaJob
      : (p => apiCall('/api/intake', { method: 'POST', body: JSON.stringify(p) }));
    let boot = await send(payload);
    let guard = 0;
    while (boot && boot.needsDecision && guard++ < 4) {
      const decisions = await askIntakeDuplicates(
        boot.collisions || [], boot.message, boot.destination || payload.folder || '');
      if (!decisions) return null;
      boot = await send(Object.assign({}, payload, { decisions }));
    }
    return boot;
  }
  window.fileIntake = fileIntake;

  function openIntake() {
    intakeModal.classList.remove('hidden'); intakeModal.classList.add('flex');
    renderIntakeFiling();
    // The provenance fields remember the last AI + chat used, so a series
    // of rounds from one conversation never re-types them.
    intakePrefillProv();
    document.getElementById('intake-results').classList.add('hidden');
    renderIntakeDetect();
    document.getElementById('intake-input').focus();
  }
  function closeIntake() { intakeModal.classList.add('hidden'); intakeModal.classList.remove('flex'); }
  /* Intake can carry whatever is already pasted in the cassette, but it is
   * not a button there: it creates assets and versions across the workspace,
   * so it belongs with the other ways assets arrive, not inside one reply. */
  function openIntakeCarrying() {
    const raw = (document.getElementById('ai-cassette-input') || {}).value || '';
    openIntake();
    if (raw.trim()) {
      document.getElementById('intake-input').value = raw;
      renderIntakeDetect();
    }
  }
  document.getElementById('close-intake-btn').addEventListener('click', closeIntake);
  document.getElementById('cancel-intake-btn').addEventListener('click', closeIntake);
  // Esc closes the intake like every other door - a popup that ignores the
  // keyboard is a popup you have to mouse-hunt closed. (The ask dialogs stop
  // propagation on their own Escape handling, so a nested ask wins first.)
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !intakeModal.classList.contains('hidden')
        && !document.getElementById('dup-decide-modal')) {
      closeIntake();
    }
  });
  document.getElementById('intake-input').addEventListener('input', renderIntakeDetect);
  document.getElementById('intake-mode').addEventListener('change', () => {
    renderIntakeFiling();
    renderIntakeDetect();
  });
  intakeModal.addEventListener('click', e => { if (e.target === intakeModal) closeIntake(); });

  /* The provenance fields: remembered across rounds (the last AI + chat
   * used), required unless the paste is hand-made. Every asset this round
   * files carries the signature, so "which model came from which chat"
   * has an answer at the SOURCES view for every asset in the library. */
  function intakeProvReady() {
    const hand = document.getElementById('intake-handmade');
    if (hand && hand.checked) return true;
    const m = document.getElementById('intake-ai-model');
    return !!(m && (m.value || '').trim());
  }
  function intakePrefillProv() {
    const s = (state && state.settings) || {};
    const m = document.getElementById('intake-ai-model');
    const c = document.getElementById('intake-ai-chat');
    if (m && !m.value) m.value = s.provModel || '';
    if (c && !c.value) c.value = s.provChat || '';
  }
  document.getElementById('intake-handmade').addEventListener('change', e => {
    const wrap = e.target.closest('.p-2\.5');
    if (wrap) wrap.style.opacity = e.target.checked ? '0.55' : '1';
  });

  document.getElementById('confirm-intake-btn').addEventListener('click', async () => {
    if (!requireServer()) return;
    intakePrefillProv();
    if (!intakeProvReady()) {
      toast('WHICH AI MADE THIS?', 'Name the AI model (or tick hand-made, no AI) - every asset this round files carries the signature, so its source can be traced.', 'warn');
      document.getElementById('intake-ai-model').focus();
      return;
    }
    const text = document.getElementById('intake-input').value;
    if (!intakeSplit(text).length) {
      toast('NOTHING TO FILE', 'No design document found in that text.', 'warn');
      return;
    }
    const mode = document.getElementById('intake-mode').value;
    const p = getActiveProject();
    if (mode === 'versions' && !p) { toast('NO TARGET', 'Open the asset these are versions of first.', 'warn'); return; }
    const fo = readFilingOptions(document.getElementById('intake-filing'));
    const folder = fo.folder || '';
    const hand = document.getElementById('intake-handmade').checked;
    const aiModel = (document.getElementById('intake-ai-model').value || '').trim();
    const aiChat = (document.getElementById('intake-ai-chat').value || '').trim();
    const clean = document.getElementById('intake-clean').checked;
    if (aiModel && !hand) syncSettings({ provModel: aiModel, provChat: aiChat });
    const btn = document.getElementById('confirm-intake-btn');
    btn.disabled = true; btn.textContent = 'COMPILING…';
    try {
      const boot = await fileIntake({
        text, mode, folder, clean,
        // AUTO honours the landing picked in the filing block; the locked
        // modes carry their own semantics, so the decision field is not
        // sent at all.
        dup: mode === 'auto' ? (fo.placement || 'ask') : undefined,
        track: fo.track || 'auto',
        projectId: mode === 'versions' ? p.id : '',
        style: activeStyle(),
        signature: hand ? { by: 'operator', note: 'hand-made paste' }
          : { by: aiModel || 'unknown AI', chat: aiChat, note: 'pasted intake round' },
      });
      if (boot === null) { toast('INTAKE CANCELLED', 'Nothing was written.', 'warn'); return; }
      renderIntakeResults(boot.intake || [], boot.typeCounts || null);
      const rows = boot.intake || [];
      const pass = rows.filter(r => r.status === 'PASS').length;
      const failed = rows.filter(r => r.status !== 'PASS').length;
      const cleaned = boot.cleanedLines || 0;
      document.getElementById('intake-input').value = '';
      renderIntakeDetect();
      markFresh(rows.filter(r => r.projectId).map(r => r.projectId));
      await afterMutation(boot, 'INTAKE FILED',
        `${rows.length} document${rows.length === 1 ? '' : 's'} · ${pass} compiling${failed ? ` · ${failed} with errors` : ''}`
        + (cleaned ? ` · ${cleaned} chatter line${cleaned === 1 ? '' : 's'} ignored (KEEP ONLY THE DSL)` : ''),
        failed ? 'warn' : 'ok');
      // (2026.12.17-3) No post-intake ask. The update-the-unmapped popup
      // fires ONLY from a texture configuration change (db:texconfig);
      // pasting documents - the studio's most frequent action - must never
      // be the thing that interrupts the operator. The batch mapping
      // modal's row reports the unmapped state whenever it is opened.
    } catch (err) { toast('INTAKE FAILED', err.message, 'err'); }
    finally { btn.disabled = false; btn.textContent = 'FILE EVERYTHING'; }
  });

  /** The receipt: every document, where it went, and whether it compiled.
   *  A batch operation that reports only a total is not auditable.
   *
   *  (2026.12.16-7) THE HORIZONTAL TYPE-BREAKDOWN BAR rides the top of
   *  the receipt: a mixed batch ("3 models + 4 structures + 2 textures +
   *  1 vfxbank + 1 soundbank") used to render as one tall wall of cards
   *  that pushed everything off-screen. Two compact rows now - type
   *  counter pills (ALL · MODELS 3 · STRUCTURES 4 · ...) and the asset
   *  names grouped inline by type with PASS/FAIL dots, clickable to
   *  inspect - capped at 112px so a 20-document batch never grows the
   *  modal past the screen. The full per-document receipt stays below
   *  it, as auditable as ever.
   *
   *  (2026.12.21-3) A FAILED DOC SHOWS ITS ERRORS AND THEY COPY. The
   *  truncated one-line "error" is gone: a failed row lists its real
   *  rows (line · message · FIX, straight off the commit's report), a
   *  per-row COPY button hands the AI that one document's fix package,
   *  and COPY ALL FAILURES puts every failed document in the batch on
   *  the clipboard as one paste - "basically be able to copy all the
   *  errors" without opening a single asset. */
  function intakeFailedPkg(r) {
    const errs = (r.errorRows && r.errorRows.length)
      ? r.errorRows.filter(e => e.sev !== 'WARN').map(e => ({
          line: e.line || 0, message: e.message, ...(e.fix ? { fix: e.fix } : {}),
        }))
      : (r.error ? [{ line: 0, message: r.error }] : []);
    return { name: r.name, kind: r.kind, status: r.status || 'FAIL',
             errors: errs, warnings: [], source: '' };
  }

  function renderIntakeResults(rows, typeCounts) {
    const box = document.getElementById('intake-results');
    if (!rows.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden'); box.classList.add('flex');
    const failures = rows.filter(r => r.status !== 'PASS' && r.status !== 'SKIP');
    // --- the type-breakdown ribbon ---
    const tc = typeCounts || {};
    const order = ['texture', 'sfx', 'vfx', 'model', 'prop', 'structure', 'flora', 'slotmap'];
    const LABEL = { texture: 'TEXTURES', sfx: 'SFX', vfx: 'VFX', model: 'MODELS',
                    prop: 'PROPS', structure: 'STRUCTURES', flora: 'FLORA',
                    slotmap: 'SLOTMAPS' };
    const kinds = order.filter(k => tc[k]);
    const total = rows.length;
    const pill = (label, n, active, dot) => `
      <button data-ib-pill="${active ? '' : 'x'}" class="px-2 py-0.5 rounded-full font-mono text-[8.5px] font-bold tactile-btn border whitespace-nowrap ${
        active ? 'bg-white/15 text-white border-white/25' : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:text-zinc-200'}">
        ${label}${n != null ? ` ${n}` : ''}${dot || ''}</button>`;
    const chips = kinds.map(k => {
      const group = rows.filter(r => r.kind === k);
      return `<div class="flex items-center gap-1 min-w-0">
        <span class="font-mono text-[8px] text-zinc-600 uppercase shrink-0">${LABEL[k] || k}:</span>
        ${group.map(r => `
          <button data-ib-chip="${escapeHtml(r.projectId || '')}" title="${escapeHtml(r.name)} · ${escapeHtml(r.kind)} · ${escapeHtml(r.status)}${r.error ? ' · ' + escapeHtml(r.error) : ''} — click to inspect"
            class="px-1.5 py-px rounded-full font-mono text-[8.5px] border whitespace-nowrap tactile-btn ${
              r.status === 'PASS' ? 'bg-emerald-400/10 text-emerald-300/90 border-emerald-400/20'
                                  : 'bg-red-400/10 text-red-300/90 border-red-400/25'}">
            ${r.status === 'PASS' ? '●' : '✕'} ${escapeHtml(r.name)}</button>`).join('')}
      </div>`;
    }).join('');
    const ribbon = `
      <div class="flex flex-col gap-1.5 rounded-xl bg-white/[0.03] border border-white/[0.07] p-2 max-h-[112px] overflow-hidden">
        <div class="flex items-center gap-1 flex-wrap">
          ${pill('ALL', total, true)}
          ${kinds.map(k => pill(LABEL[k] || k.toUpperCase(), tc[k], false)).join('')}
          ${failures.length ? `<div class="flex-1"></div>
            <button id="intake-copy-failures" class="px-2.5 py-1 rounded-full bg-red-400/15 hover:bg-red-400/30 border border-red-400/35 font-mono text-[9px] font-bold text-red-100 tactile-btn shrink-0" title="Every failed document's errors - the rows, the FIX hints and the fix JSON - as one paste for your AI">COPY ALL FAILURES (${failures.length})</button>` : ''}
        </div>
        <div class="flex items-center gap-2 flex-wrap overflow-x-auto db-scroll pb-0.5">${chips}</div>
      </div>`;
    // --- the full receipt ---
    // (2026.12.21-3) a failed doc lists its real rows and they copy:
    // the per-doc COPY ERRORS and the batch COPY ALL FAILURES above.
    const errRowsHtml = r => {
      const list = (r.errorRows || []).filter(e => e.sev !== 'WARN').slice(0, 3);
      if (!list.length && !r.error) return '';
      const shown = list.length ? list : [{ line: 0, message: r.error }];
      return `<div class="flex flex-col gap-0.5 mt-1 border-t border-red-400/15 pt-1">
        ${shown.map(e => `<div class="font-mono text-[9px] leading-snug break-words">
          <span class="text-red-300 font-bold">${e.line ? 'E' + e.line : 'ERR'}</span>
          <span class="text-red-200">${escapeHtml(String(e.message || ''))}</span>
          ${e.fix ? `<span class="text-zinc-500"> — FIX: ${escapeHtml(String(e.fix))}</span>` : ''}
        </div>`).join('')}
        <button class="intake-copy-err self-start px-1.5 py-0.5 rounded-full bg-red-400/10 hover:bg-red-400/25 border border-red-400/25 font-mono text-[8.5px] font-bold text-red-200 tactile-btn" data-ice="${escapeHtml(r.name)}" title="Copy this document's errors as a fix package - the rows, the FIX hints, the fix JSON">COPY ERRORS</button>
      </div>`;
    };
    box.innerHTML = ribbon + rows.map(r => {
      const ok = r.status === 'PASS';
      const routeLabel = r.route === 'replace' ? `REPLACED ${r.tag} of ${r.projectId}`
        : r.route === 'version' ? `${r.tag} of ${r.projectId}`
        : r.route === 'asset' ? `new asset · ${r.tag}` : 'skipped';
      return `
        <div class="px-2.5 py-1.5 rounded-xl bg-black/40 border ${ok ? 'border-white/[0.09]' : 'border-red-500/25'} flex items-start gap-2">
          <span class="font-mono text-[9.5px] text-zinc-600 w-3 shrink-0 mt-0.5">${r.index}</span>
          <span class="material-symbols-outlined text-[12px] ${ok ? 'text-zinc-300' : 'text-red-300'} shrink-0 mt-0.5">${escapeHtml(TRACK_ICONS[r.kind] || 'data_object')}</span>
          <div class="flex flex-col min-w-0 flex-1">
            <span class="font-mono text-[10.5px] font-semibold text-zinc-100 truncate">${escapeHtml(r.name)}</span>
            <span class="font-mono text-[9px] text-zinc-500 truncate">${escapeHtml(r.kind)} · ${escapeHtml(routeLabel)}${r.cleanedLines ? ` · ${r.cleanedLines} chatter line${r.cleanedLines === 1 ? '' : 's'} dropped` : ''}</span>
            ${ok ? '' : errRowsHtml(r)}
          </div>
          <span class="font-mono text-[9.5px] font-semibold shrink-0 mt-0.5 ${ok ? 'text-emerald-300' : 'text-red-300'}">${ok ? 'PASS' : `${r.errors} ERR`}</span>
        </div>`;
    }).join('');
    // a chip is a door to the asset it filed
    box.querySelectorAll('[data-ib-chip]').forEach(b =>
      b.addEventListener('click', () => {
        const pid = b.dataset.ibChip;
        if (!pid) return;
        closeIntake();
        if (typeof openAsset === 'function') openAsset(pid);
      }));
    box.querySelectorAll('[data-ib-pill]').forEach(b =>
      b.addEventListener('click', () => {
        toast('THE RECEIPT BELOW', 'Every document, where it went, and whether it compiled - the pills summarise it.', 'ok');
      }));
    // (2026.12.21-3) the copy doors: one document's errors, or the whole
    // batch's failures as one fix package.
    box.querySelectorAll('.intake-copy-err').forEach(b =>
      b.addEventListener('click', e => {
        e.stopPropagation();
        const row = rows.find(x => x.name === b.dataset.ice);
        if (row) copyFixPackage(row.name, intakeFailedPkg(row));
      }));
    const copyAll = box.querySelector('#intake-copy-failures');
    if (copyAll) copyAll.addEventListener('click', async () => {
      const text = dbFixPackagesText(failures.map(intakeFailedPkg));
      try {
        await copyTextRobust(text);
        toast('ALL FAILURES COPIED',
          `${failures.length} document(s) - every error row, every FIX hint, the fix JSON. Paste it to your AI.`, 'ok');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
  }


