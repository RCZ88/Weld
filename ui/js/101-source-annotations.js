/* =====================================================================
 * DesignBridge Studio - 101-source-annotations.js
 * THE EXPLAINED SOURCE - every line says what it is and what it does.
 *
 * "instead of just showing the source, we can make so that each of the
 *  source components show up... showing each of the different
 *  components. Like for example, this part of the code, this line is to
 *  shape the blocks of this part of the thing and so on and so forth...
 *  We're able to hover on top of it or default have it closed, but if we
 *  open it, we're able to see the different lines of code and what it
 *  translates to... like we're able to see the visual effects that is
 *  attached, for example."
 *
 * A toggle on the COMMITTED HEAD well flips between SOURCE (the code,
 * exactly as before) and EXPLAINED: each line keeps its colouring and
 * gains a small icon-dotted marker; hovering shows the one-line meaning,
 * clicking opens the full translation - parameters in plain numbers,
 * cross-references (which event fires which effect, which cue a clip
 * uses, which bank an effect came from), and warnings for definitions
 * nothing uses. Default state: CLOSED, exactly as asked. Decorative on
 * purpose - "just a decorative purpose to be able to understand the code
 * a bit more" - nothing here changes how anything compiles.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  (function SourceAnnotations() {
    /* ---- state ------------------------------------------------------- */
    let annotateOn = false;
    let lastSource = '';
    try { annotateOn = localStorage.getItem('db.source.explained') === '1'; } catch {}
    window.__srcAnnotateOn = () => annotateOn;

    /* ---- tiny line reader ---------------------------------------------
     * Split a statement into head word, bare words and key=value pairs -
     * the same shape every grammar in the studio reads. Tolerant: this is
     * a display layer, never a judge. */
    const KV_RE = /([A-Za-z_][\w]*)\s*=\s*("[^"]*"|'[^']*'|[^\s]+)/g;

    function readLine(raw) {
      const line = (raw || '').trim();
      if (!line) return null;
      if (line.startsWith('#') || line.startsWith('//')) return null;
      const m = /^([A-Za-z_][\w]*)\s*(.*)$/.exec(line);
      if (!m) return null;
      const head = m[1].toLowerCase();
      const rest = m[2] || '';
      const kw = {};
      let km;
      KV_RE.lastIndex = 0;
      while ((km = KV_RE.exec(rest)) !== null) {
        kw[km[1].toLowerCase()] = km[2].trim().replace(/^["']|["']$/g, '');
      }
      const words = rest.split(/\s+/)
        .map(w => w.replace(/^["']|["']$/g, ''))
        .filter(w => w && !w.includes('='));
      return { head, rest, kw, words, raw: line };
    }

    function nums(v) {
      return (String(v || '').match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    }
    function px(n) { return (Math.round(n * 10) / 10).toString().replace(/\.0$/, ''); }
    function esc(t) { return escapeHtml(String(t ?? '')); }

    /* ---- the per-statement dictionary ----------------------------------
     * Each rule: (ln, ctx) -> {icon, tint, title, detail, chips[]} | null.
     * ctx carries the reverse index built in pass one. */
    const TINT = {
      struct: 'text-zinc-300 bg-white/[0.06] border-white/10',
      geo: 'text-emerald-300 bg-emerald-400/[0.08] border-emerald-400/20',
      motion: 'text-violet-300 bg-violet-400/[0.08] border-violet-400/20',
      fx: 'text-amber-300 bg-amber-400/[0.08] border-amber-400/20',
      sfx: 'text-sky-300 bg-sky-400/[0.08] border-sky-400/20',
      meta: 'text-zinc-400 bg-white/[0.04] border-white/[0.07]',
    };

    function annIcon(icon, tint) {
      return `<span class="w-5 h-5 rounded-md border ${TINT[tint] || TINT.meta} flex items-center justify-center shrink-0"><span class="material-symbols-outlined text-[12px]">${icon}</span></span>`;
    }

    function chip(text, tint, icon) {
      return `<span class="inline-flex items-center gap-1 px-1.5 py-px rounded-md border ${TINT[tint] || TINT.meta} font-mono text-[8.5px] whitespace-nowrap">${icon ? `<span class="material-symbols-outlined text-[10px]">${icon}</span>` : ''}${esc(text)}</span>`;
    }

    const SHAPES = {
      cyl: 'cylinder', tube: 'tube', sphere: 'sphere', cone: 'cone',
      pyramid: 'pyramid', wedge: 'wedge', hexagon: 'hexagonal prism',
      prism: 'prism', ngon: 'polygon prism', dome: 'dome', socket: 'socket',
    };

    function translate(ln, ctx) {
      const h = ln.head, kw = ln.kw, w = ln.words;
      switch (h) {
        /* ---- the declarations -------------------------------------- */
        case 'model': return {
          icon: 'view_in_ar', tint: 'struct',
          title: `THE MODEL '${w[0] || ''}'`,
          detail: 'A blocky rig. Every bone below hangs from this document - one document is one asset. The boxes are the geometry; the bones are the joints it can pose.',
          chips: [chip('the asset itself', 'struct')] };
        case 'design': case 'prop': return {
          icon: 'precision_manufacturing', tint: 'struct',
          title: `THE PROP '${w[0] || ''}'`,
          detail: 'A smooth, machined shape (CAD style): a profile is drawn and swept, revolved or extruded into a solid.',
          chips: [chip('the asset itself', 'struct')] };
        case 'texture': return {
          icon: 'texture', tint: 'struct',
          title: `THE TEXTURE '${w[0] || ''}'`,
          detail: 'A tileable image built from paint layers. Each layer below is one coat of the recipe.',
          chips: [chip('the asset itself', 'struct')] };
        case 'structure': return {
          icon: 'domain', tint: 'struct',
          title: `THE STRUCTURE '${w[0] || ''}'`,
          detail: 'A building made of cells on a grid - walls, rooms and zones out of named materials.',
          chips: [chip('the asset itself', 'struct')] };
        case 'flora': return {
          icon: 'park', tint: 'struct',
          title: `THE PLANT '${w[0] || ''}'`,
          detail: 'A grown thing: trunks, roots, branches and canopy lobes compiled into a real mesh.',
          chips: [chip('the asset itself', 'struct')] };
        case 'soundbank': case 'vfxbank': {
          const isSfx = h === 'soundbank';
          const ex = kw.example || '';
          const out = {
            icon: isSfx ? 'graphic_eq' : 'flare', tint: isSfx ? 'sfx' : 'fx',
            title: `THE ${isSfx ? 'SOUND BANK' : 'VFX BANK'} '${w[0] || ''}'`,
            detail: isSfx
              ? 'The asset IS the sound. Every cue below is synthesised from numbers - no audio files - and the WAV export renders exactly what the preview plays.'
              : 'The asset IS the effect. Every line below is a particle recipe - the card previews it, the stage fires it, the JSON export ships the same numbers.',
            chips: [] };
          if (ex) out.chips.push(chip(`displayed on model '${ex}'`, 'geo', 'view_in_ar'));
          return out;
        }
        case 'vfx': case 'fx': {
          // declaration (`fx name`) or statement (`fx name kind ...`)
          const isDecl = w.length === 1;
          if (isDecl) return {
            icon: 'flare', tint: 'fx',
            title: `THE VFX BANK '${w[0] || ''}'`,
            detail: 'The asset IS the effect (the short spelling of vfxbank). Every line below is a particle recipe.',
            chips: [] };
          return fxStatement(ln, ctx);
        }
        case 'sfx': {
          const isDecl = w.length === 1;
          if (isDecl) return {
            icon: 'graphic_eq', tint: 'sfx',
            title: `THE SOUND BANK '${w[0] || ''}'`,
            detail: 'The asset IS the sound (the short spelling of soundbank). Every line below is a synthesised cue.',
            chips: [] };
          return sfxStatement(ln, ctx);
        }
        case 'example': return {
          icon: 'view_in_ar', tint: 'geo',
          title: `THE DISPLAY MODEL '${w[0] || ''}'`,
          detail: 'Which EXISTING model asset this bank is shown on - the stage loads that model and the bank plays against it.',
          chips: [chip('stage display', 'geo', 'view_in_ar')] };
        case 'note': return {
          icon: 'sticky_note_2', tint: 'meta',
          title: 'A NOTE',
          detail: `The author's own words about this asset: "${ln.rest.replace(/^["']|["']$/g, '')}". Notes ride the payload - they are data, not decoration.`,
          chips: [] };

        /* ---- model geometry ---------------------------------------- */
        case 'bone': {
          const chips = [];
          if (kw.parent) chips.push(chip(`hangs from '${kw.parent}'`, 'motion', 'account_tree'));
          if (kw.pivot) chips.push(chip(`pivot ${kw.pivot}`, 'motion'));
          return {
            icon: 'account_tree', tint: 'motion',
            title: `A JOINT - bone '${w[0] || ''}'`,
            detail: 'A named joint. The boxes and shapes under it attach here and move with it when an animation poses this bone.',
            chips };
        }
        case 'box': {
          const a = nums(kw.from), b = nums(kw.to);
          const size = a.length >= 3 && b.length >= 3
            ? [b[0] - a[0], b[1] - a[1], b[2] - a[2]] : null;
          const chips = [];
          if (size) chips.push(chip(`${px(Math.abs(size[0]))} × ${px(Math.abs(size[1]))} × ${px(Math.abs(size[2]))} px`, 'geo', 'straighten'));
          if (kw.color) chips.push(chip(kw.color, 'geo', 'palette'));
          return {
            icon: 'crop_square', tint: 'geo',
            title: 'A BLOCK - the actual geometry',
            detail: (size
              ? `A solid box spanning from (${a.join(', ')}) to (${b.join(', ')}). This line is literally what shapes this part of the model.`
              : 'A solid box - the geometry of this part.'),
            chips };
        }
        case 'light': return {
          icon: 'lightbulb', tint: 'fx',
          title: 'AN Emitter',
          detail: 'A light source riding the model - LIT mode shows its real propagated levels on the stage.',
          chips: kw.color ? [chip(kw.color, 'fx', 'palette')] : [] };
        default:
          if (SHAPES[h]) {
            const chips = [];
            if (kw.r) chips.push(chip(`radius ${kw.r}`, 'geo', 'straighten'));
            if (kw.h) chips.push(chip(`height ${kw.h}`, 'geo', 'straighten'));
            if (kw.color) chips.push(chip(kw.color, 'geo', 'palette'));
            return {
              icon: 'category', tint: 'geo',
              title: `A SHAPE - ${SHAPES[h]}`,
              detail: `A ${SHAPES[h]} attached to the current bone - real curved geometry, not voxels.`,
              chips };
          }
          if (h === 'animation') {
            const chips = [];
            if (kw.loop === 'true' || ln.rest.includes('loop=true')) chips.push(chip('loops', 'motion', 'repeat'));
            return {
              icon: 'movie', tint: 'motion',
              title: `A CLIP - animation '${(w[0] || '').replace(/["']/g, '')}'`,
              detail: 'A named animation. The keys below pose bones over time; the events below fire at their moments.',
              chips };
          }
          if (h === 'key' || h === 'keyframe') return keyStatement(ln);
          if (h === 'event') return eventStatement(ln, ctx);
          if (h === 'socket') return {
            icon: 'my_location', tint: 'motion',
            title: `AN ANCHOR POINT - socket '${w[0] || ''}'`,
            detail: `A named point on bone '${kw.bone || '?'}' (offset ${kw.offset || '(0,0,0)'}) - effects and hits land HERE, not on the bone's pivot.`,
            chips: [] };
          if (h === 'spin' || h === 'shake') return {
            icon: 'rotate_right', tint: 'motion',
            title: `PROCEDURAL MOTION - ${h}`,
            detail: h === 'spin'
              ? `Bone '${w[0] || ''}' turns continuously (${kw.rate || 360}°/s around ${kw.axis || 'y'}) - loop-safe, no keys needed.`
              : `Bone '${kw.bone || ''}' vibrates (amp ${kw.amp || 1}, ${kw.freq || 8} Hz) - the hit-feedback layer.`,
            chips: [] };
          /* ---- texture layers ------------------------------------- */
          if (['layer', 'noise', 'gradient', 'brick', 'planks', 'checker',
               'stripes', 'scatter', 'veins', 'dither', 'bevel', 'outline',
               'path', 'slot', 'hole', 'circle', 'ellipse', 'rect', 'poly',
               'fill'].includes(h)) return {
            icon: 'brush', tint: 'geo',
            title: `A PAINT LAYER - ${h}`,
            detail: 'One coat of the texture recipe - drawn over the layers above it.',
            chips: kw.color ? [chip(kw.color, 'geo', 'palette')] : [] };
          /* ---- structure vocabulary -------------------------------- */
          if (['zone', 'material', 'place', 'room', 'door', 'window',
               'colonnade', 'stairs', 'collapse', 'rubble', 'damage',
               'clear'].includes(h)) return {
            icon: 'foundation', tint: 'geo',
            title: `A BUILDING BLOCK - ${h}`,
            detail: h === 'material'
              ? `Names a building material${kw.color ? ` (${kw.color})` : ''} - the walls and rooms below use it by name.`
              : 'Part of the structure grid - walls, rooms, or the shape of the plan.',
            chips: [] };
          /* ---- flora vocabulary ------------------------------------ */
          if (['trunk', 'root', 'branch', 'canopy', 'moss', 'vine', 'float',
               'lobe'].includes(h)) return {
            icon: 'park', tint: 'geo',
            title: `A PLANT PART - ${h}`,
            detail: 'Grown geometry: the compiler turns this into real branch/canopy meshes.',
            chips: [] };
          /* ---- prop vocabulary ------------------------------------- */
          if (['profile', 'solid', 'assembly', 'part', 'revolve', 'extrude',
               'loft'].includes(h)) return {
            icon: 'precision_manufacturing', tint: 'geo',
            title: `A MACHINED SHAPE - ${h}`,
            detail: 'The CAD half of the grammar: a profile is drawn here and swept into a solid.',
            chips: [] };
          return null;
      }
    }

    function fxStatement(ln, ctx) {
      const name = ln.words[0] || '', kind = (ln.words[1] || '').toLowerCase();
      const chips = [chip(kind || 'effect', 'fx', 'flare')];
      if (ln.kw.color) chips.push(chip(`${ln.kw.color}${ln.kw.color2 ? '→' + ln.kw.color2 : ''}`, 'fx', 'palette'));
      const users = (ctx.fxUsers[name] || []);
      if (users.length) {
        for (const u of users.slice(0, 3)) chips.push(chip(`fired by '${u}'`, 'motion', 'bolt'));
      } else {
        const src = (ctx.fxSources || {})[name];
        if (src) chips.push(chip(`from bank '${src}'`, 'fx', 'inventory_2'));
        else if (ctx.hasEvents) chips.push(chip('never fired in this document', 'meta', 'report'));
      }
      return {
        icon: 'flare', tint: 'fx',
        title: `AN EFFECT - '${name}' (${kind})`,
        detail: `A particle recipe: ${kind}. The card loops a mini preview, the stage fires the real thing, and any event in any model can fire it by name (fx=${name}).`,
        chips };
    }

    function sfxStatement(ln, ctx) {
      const name = ln.words[0] || '', voice = (ln.words[1] || '').toLowerCase();
      const chips = [chip(voice || 'voice', 'sfx', 'graphic_eq')];
      if (ln.kw.dur) chips.push(chip(`${ln.kw.dur}s`, 'sfx', 'schedule'));
      const users = (ctx.sfxUsers[name] || []);
      if (users.length) {
        for (const u of users.slice(0, 3)) chips.push(chip(`cued by '${u}'`, 'motion', 'bolt'));
      } else {
        const src = (ctx.sfxSources || {})[name];
        if (src) chips.push(chip(`from bank '${src}'`, 'sfx', 'inventory_2'));
      }
      return {
        icon: 'graphic_eq', tint: 'sfx',
        title: `A SOUND CUE - '${name}' (${voice})`,
        detail: 'Synthesised from numbers - the preview plays it, the WAV export renders the same samples, and events cue it by name.',
        chips };
    }

    function keyStatement(ln) {
      const kw = ln.kw;
      const t = kw.t || kw.at || kw.time || (ln.words.find(wd => /^[\d.]+s?$/.test(wd)) || '?');
      const bits = [];
      if (kw.rot) {
        const r = nums(kw.rot);
        if (r.length >= 3) {
          const dirs = [];
          if (r[0]) dirs.push(`${px(Math.abs(r[0]))}° ${r[0] > 0 ? 'forward' : 'back'} (X)`);
          if (r[1]) dirs.push(`${px(Math.abs(r[1]))}° ${r[1] > 0 ? 'left' : 'right'} (Y)`);
          if (r[2]) dirs.push(`${px(Math.abs(r[2]))}° ${r[2] > 0 ? 'clockwise' : 'counter'} (Z)`);
          bits.push(`rotates ${dirs.join(', ') || 'back to rest'}`);
        }
      }
      if (kw.pos) bits.push(`moves to ${kw.pos}`);
      if (kw.scale) bits.push(`scales to ${kw.scale}`);
      const chips = [chip(`t=${t}s`, 'motion', 'schedule')];
      if (kw.ease) chips.push(chip(`ease ${kw.ease}`, 'motion'));
      return {
        icon: 'timeline', tint: 'motion',
        title: `A POSE AT t=${t}`,
        detail: `At ${t} seconds into the clip, the bone ${bits.join(' and ') || 'holds its pose'}. Between keys the engine interpolates${kw.ease ? ` (${kw.ease} curve)` : ''} - this is how movement is authored.`,
        chips };
    }

    function eventStatement(ln, ctx) {
      const kw = ln.kw;
      const w = ln.words;
      const t = kw.t || kw.at || (w.find(wd => /^[\d.]+s?$/.test(wd)) || '?');
      const type = w[0] || kw.type || 'event';
      const name = (w[1] || '').replace(/["']/g, '');
      const chips = [chip(`t=${t}s`, 'motion', 'schedule')];
      const does = [];
      if (kw.fx) {
        const local = ctx.fxLines[kw.fx] != null;
        const bank = (ctx.fxSources || {})[kw.fx];
        chips.push(chip(`fx: ${kw.fx}${bank ? ` · bank '${bank}'` : local ? '' : ' · ?'}`, 'fx', 'flare'));
        does.push(`fires the visual effect '${kw.fx}'${bank ? ` (from bank '${bank}')` : ''}`);
      }
      if (kw.sfx) {
        const bank = (ctx.sfxSources || {})[kw.sfx];
        chips.push(chip(`sfx: ${kw.sfx}${bank ? ` · bank '${bank}'` : ''}`, 'sfx', 'graphic_eq'));
        does.push(`plays the sound '${kw.sfx}'${bank ? ` (from bank '${bank}')` : ''}`);
      }
      if (type === 'hit' || kw.dmg) does.push(`a hit: ${kw.dmg || '?'} damage, knock ${kw.knock || 0}, hit-stop ${kw.hitstop || 0}`);
      if (type === 'camera' || kw.strength) does.push('shakes the camera');
      if (!does.length) does.push(`the '${type}' moment`);
      return {
        icon: 'bolt', tint: 'motion',
        title: `A TRIGGER - '${name || type}'`,
        detail: `At ${t}s this fires: ${does.join('; ')}. This is how the rig hooks its effects and sounds to its motion.`,
        chips };
    }

    /* ---- pass one: the reverse index ----------------------------------
     * Which events use which fx/sfx, which lines declare which names -
     * the "which links with which" the operator asked to SEE. */
    function buildCtx(src) {
      const ctx = { fxUsers: {}, sfxUsers: {}, fxLines: {}, sfxLines: {},
                    fxSources: {}, sfxSources: {}, hasEvents: false };
      const mesh = (typeof state !== 'undefined' && state.mesh) || {};
      ctx.fxSources = mesh.fxSources || {};
      ctx.sfxSources = mesh.sfxSources || {};
      let curClip = '';
      (src || '').split('\n').forEach((raw, i) => {
        const ln = readLine(raw);
        if (!ln) return;
        if (ln.head === 'animation') curClip = (ln.words[0] || '').replace(/["']/g, '');
        if (ln.head === 'fx' && ln.words.length >= 2 && !ctx.fxLines[ln.words[0]]) {
          ctx.fxLines[ln.words[0]] = i;
        }
        if (ln.head === 'sfx' && ln.words.length >= 2 && !ctx.sfxLines[ln.words[0]]) {
          ctx.sfxLines[ln.words[0]] = i;
        }
        if (ln.head === 'event') {
          ctx.hasEvents = true;
          const label = `${curClip || 'clip'}${(ln.words[1] || '').replace(/["']/g, '') ? ' · ' + (ln.words[1] || '').replace(/["']/g, '') : ''}`;
          if (ln.kw.fx) (ctx.fxUsers[ln.kw.fx] = ctx.fxUsers[ln.kw.fx] || []).push(label);
          if (ln.kw.sfx) (ctx.sfxUsers[ln.kw.sfx] = ctx.sfxUsers[ln.kw.sfx] || []).push(label);
        }
      });
      return ctx;
    }

    /* ---- the renderer --------------------------------------------------
     * Wraps highlightDsl's line output the same way 95-syntax.js does:
     * every call site (15-render.js's HEAD well) gets the annotated view
     * when the toggle is on, the plain view when it is off. */
    function renderAnnotated(src) {
      const ctx = buildCtx(src);
      const lines = String(src || '').split('\n');
      return lines.map((raw, i) => {
        const n = String(i + 1).padStart(2, '0');
        const ln = readLine(raw);
        let code, ann = null;
        if (!raw.trim()) {
          code = '<span>&nbsp;</span>';
        } else if (raw.trim().startsWith('#') || raw.trim().startsWith('//')) {
          code = `<span class="tok-com">${esc(raw)}</span>`;
        } else {
          code = (typeof dbHighlightDsl === 'function' ? dbHighlightDsl(raw) : esc(raw));
          if (ln) ann = translate(ln, ctx);
        }
        if (!ann) {
          return `<div class="dsl-line"><span class="dsl-gutter">${n}</span><span>${code}</span></div>`;
        }
        const chipRow = ann.chips.length
          ? `<div class="flex flex-wrap gap-1 mt-1">${ann.chips.join('')}</div>` : '';
        return `
<div class="db-ann-line" data-ann="${i}">
  <div class="dsl-line db-ann-code cursor-pointer" data-ann-toggle="${i}" title="${esc(ann.title)} — hover line ${i + 1}; click to open what it does">
    <span class="dsl-gutter">${n}</span><span class="flex-1">${code}</span>
    <span class="db-ann-mark shrink-0">${annIcon(ann.icon, ann.tint)}</span>
  </div>
  <div class="db-ann-row hidden" data-ann-row="${i}">
    <div class="flex items-start gap-2">
      ${annIcon(ann.icon, ann.tint)}
      <div class="min-w-0 flex-1 flex flex-col gap-1">
        <div class="font-mono text-[10px] font-bold text-zinc-100">${esc(ann.title)}</div>
        <div class="font-mono text-[9.5px] text-zinc-400 leading-relaxed">${esc(ann.detail)}</div>
        ${chipRow}
      </div>
    </div>
  </div>
</div>`;
      }).join('');
    }

    /* ---- the toggle UI ------------------------------------------------- */
    function ensureToggle() {
      const wrap = document.getElementById('dsl-well-wrap');
      if (!wrap) return;
      // defensive: exactly one toggle row, ever
      wrap.querySelectorAll('#src-annot-toggle').forEach((el, i, all) => {
        if (i < all.length - 1) el.remove();
      });
      if (document.getElementById('src-annot-toggle')) return;
      const label = wrap.querySelector('span');
      if (!label) return;
      const row = document.createElement('div');
      row.id = 'src-annot-toggle';      // the guard up top keys on this id
      row.className = 'flex items-center gap-1.5 shrink-0';
      row.innerHTML = `
        <span class="font-mono text-[9.5px] text-zinc-500 truncate flex-1">${label.textContent}</span>
        <button id="src-annot-all" class="px-2 py-0.5 rounded-full font-mono text-[9px] text-zinc-400 tactile-btn bg-white/[0.06] border border-white/10 hover:bg-white/[0.14] whitespace-nowrap" title="Expand or collapse every explanation at once">EXPAND ALL</button>
        <div class="flex rounded-full overflow-hidden border border-white/10">
          <button id="src-annot-src" class="px-2.5 py-0.5 font-mono text-[9px] tactile-btn ${!annotateOn ? 'bg-white/[0.18] text-white' : 'bg-transparent text-zinc-500 hover:text-zinc-300'}">SOURCE</button>
          <button id="src-annot-exp" class="px-2.5 py-0.5 font-mono text-[9px] tactile-btn ${annotateOn ? 'bg-white/[0.18] text-white' : 'bg-transparent text-zinc-500 hover:text-zinc-300'}">EXPLAINED</button>
        </div>`;
      label.remove();
      wrap.prepend(row);

      const paint = () => {
        document.getElementById('src-annot-src').className =
          `px-2.5 py-0.5 font-mono text-[9px] tactile-btn ${!annotateOn ? 'bg-white/[0.18] text-white' : 'bg-transparent text-zinc-500 hover:text-zinc-300'}`;
        document.getElementById('src-annot-exp').className =
          `px-2.5 py-0.5 font-mono text-[9px] tactile-btn ${annotateOn ? 'bg-white/[0.18] text-white' : 'bg-transparent text-zinc-500 hover:text-zinc-300'}`;
      };
      document.getElementById('src-annot-src').addEventListener('click', () => {
        annotateOn = false;
        try { localStorage.setItem('db.source.explained', '0'); } catch {}
        paint(); rerender();
      });
      document.getElementById('src-annot-exp').addEventListener('click', () => {
        annotateOn = true;
        try { localStorage.setItem('db.source.explained', '1'); } catch {}
        paint(); rerender();
      });
      document.getElementById('src-annot-all').addEventListener('click', () => {
        const well = document.getElementById('dsl-well');
        if (!well) return;
        const rows = well.querySelectorAll('.db-ann-row');
        if (!rows.length) return;
        const anyClosed = Array.from(rows).some(r => r.classList.contains('hidden'));
        rows.forEach(r => r.classList.toggle('hidden', !anyClosed));
        document.getElementById('src-annot-all').textContent = anyClosed ? 'COLLAPSE ALL' : 'EXPAND ALL';
      });

      // open/close one line (delegated - the DOM is rebuilt every render)
      const well = document.getElementById('dsl-well');
      if (well) well.addEventListener('click', e => {
        const t = e.target.closest('[data-ann-toggle]');
        if (!t) return;
        const row = well.querySelector(`[data-ann-row="${t.dataset.annToggle}"]`);
        if (row) row.classList.toggle('hidden');
      });
    }

    function rerender() {
      const well = document.getElementById('dsl-well');
      if (!well || !lastSource) return;
      well.innerHTML = annotateOn ? renderAnnotated(lastSource)
        : (window.__dbOrigHighlightDsl ? window.__dbOrigHighlightDsl(lastSource)
           : (typeof highlightDslBase !== 'undefined' ? highlightDslBase(lastSource) : ''));
      if (annotateOn) {
        const all = document.getElementById('src-annot-all');
        if (all) all.textContent = 'EXPAND ALL';
      }
    }

    /* ---- the mount ------------------------------------------------------
     * highlightDsl is the shared renderer the HEAD well calls; the
     * annotation view replaces it when the toggle is on. The ORIGINAL is
     * kept (95-syntax.js already keeps one) so the plain view stays the
     * full-vocabulary IDE colouring. */
    if (typeof highlightDsl === 'function') {
      const prev = highlightDsl;
      highlightDsl = function dbHighlightAnnotated(src) {
        lastSource = String(src || '');
        if (!annotateOn) return prev(src);
        return renderAnnotated(src);
      };
    }

    // boot: the toggle appears once the well exists
    const boot = () => { ensureToggle(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
    // the well's content is rendered by 15-render.js on every asset
    // switch; the toggle survives because it lives in dsl-well-wrap
    setInterval(() => { if (!document.getElementById('src-annot-toggle')) ensureToggle(); }, 2500);
    window.__srcAnnotateRefresh = () => { ensureToggle(); rerender(); };
  })();
