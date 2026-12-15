/* =====================================================================
 * DesignBridge Studio - 61-feature-matrix.js
 * THE FEATURE MATRIX - what every build type can do, on one screen.
 *
 * Four build types share one studio, and what each of them CAN do has
 * only ever been written down inside the prompts that teach it - so the
 * answer to "can a prop have animation?" or "which types can I batch
 * texture?" lived in documents meant for an AI, not for the operator.
 *
 * This is that answer as a screen: every capability, grouped, with the
 * exact place in the UI that owns it, and a column per build type. A
 * track column is also a filter - click MODEL and the matrix becomes the
 * MODEL feature list, which is the same list a new-asset dialog should
 * have been able to show.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * The data. Every support mark is a fact about the compilers, not an
   * aspiration: 'yes' works today, 'part' works with the noted caveat,
   * 'no' is genuinely not that track's grammar.
   * ------------------------------------------------------------------ */
  const FEATURE_TRACKS = [
    { id: 'model',     label: 'VOXEL MODEL', icon: 'view_in_ar',
      blurb: 'coloured boxes grouped into bones, with keyframe animation' },
    { id: 'prop',      label: 'CAD PROP',    icon: 'precision_manufacturing',
      blurb: 'a watertight solid swept from a 2D profile' },
    { id: 'texture',   label: 'TEXTURE',     icon: 'texture',
      blurb: 'a stack of procedural layers plus a material map' },
    { id: 'structure', label: 'STRUCTURE',   icon: 'domain',
      blurb: 'buildings assembled from the twelve forms' },
    { id: 'flora',     label: 'FLORA',        icon: 'park',
      blurb: 'organic trees and plants: trunks, roots, branches, canopy meshes' },
  ];

  const FEATURE_MATRIX = [
    { cat: 'GEOMETRY & BUILD', items: [
      { icon: 'deployed_code', name: 'Live compile + the 3D stage',
        where: 'BUILD tab → COMPILE',
        desc: 'The document compiles the moment it is pasted; the stage renders the head revision.',
        sup: { model: 'yes', prop: 'yes', texture: 'part', structure: 'yes' , flora: 'yes' },
        note: { texture: 'compiles to a 2D atlas, shown as a plate' } },
      { icon: 'category', name: 'Blocks allowed (the 12 forms)',
        where: 'SETUP → THIS ASSET → BLOCKS ALLOWED',
        desc: 'Pin a building to a subset of the twelve forms; the compiler rejects anything outside it.',
        sup: { structure: 'yes' } },
      { icon: 'deployed_code', name: 'Block shape (2D silhouette → model)',
        where: 'SETUP → THIS ASSET → BLOCK SHAPE',
        desc: 'Draw a one-block silhouette and the model becomes that shape - one block, one texture.',
        sup: { model: 'yes' } },
      { icon: 'meeting_room', name: 'Interior zones',
        where: 'PROMPTS palette → INTERIOR ZONES door',
        desc: 'Name the rooms and levels inside a building; a prompt drafts them, a paste applies them.',
        sup: { structure: 'yes' } },
    ]},
    { cat: 'COLOUR & TEXTURE', items: [
      { icon: 'layers', name: 'Material slots (named colours → your PNGs)',
        where: 'SETUP → THIS ASSET → MATERIAL SLOTS',
        desc: 'Every named colour in the compile is a slot; bind each one to a texture from the library.',
        sup: { model: 'yes', prop: 'yes' , flora: 'part' },
        note: { structure: 'a building binds its textures in its own source',
                texture: 'a texture IS the material - there is nothing to bind' } },
      { icon: 'grid_goldenratio', name: 'Batch texture mapping (one JSON, many assets)',
        where: 'BUILD tab → BATCH MAPPING',
        desc: 'One prompt covers a whole set; one pasted JSON binds every asset\u2019s slots at once.',
        sup: { model: 'yes', prop: 'yes' } },
      { icon: 'texture', name: 'Texture intent (block face / prop surface / model panel)',
        where: 'SETUP → THIS ASSET → THIS TEXTURE IS FOR',
        desc: 'Tell the compiler what the tile is for: tiles both ways, tiles one way, or never repeats.',
        sup: { texture: 'yes' } },
      { icon: 'collections', name: 'Texture library (import your own PNGs)',
        where: 'BUILD tab → TEXTURE LIBRARY',
        desc: 'Your PNGs, named and swatched, ready to bind onto any slot.',
        sup: { model: 'yes', prop: 'yes', texture: 'part' },
        note: { texture: 'as reference material while drafting, not as a binding' } },
      { icon: 'format_paint', name: 'Region palettes (named colours on every prompt)',
        where: 'SETUP → ART DIRECTION → REGION PALETTES',
        desc: 'A named variant layered onto the lock - Overgrown Shelf, Ashen Foundry Basin - studio-wide.',
        sup: { model: 'yes', prop: 'yes', texture: 'yes', structure: 'yes' , flora: 'yes' } },
      { icon: 'lock', name: 'Style lock (studio / project / folder scopes)',
        where: 'SETUP → STYLE LOCK, or right-click a folder',
        desc: 'Standing art direction restated on every prompt. More specific scopes layer on top.',
        sup: { model: 'yes', prop: 'yes', texture: 'yes', structure: 'yes' , flora: 'yes' } },
      { icon: 'tune', name: 'Scoped defaults (slot bindings, blockshape, target size)',
        where: 'The LOCKS page → SCOPED DEFAULTS',
        desc: 'Defaults everything in a project or folder inherits, so per-asset setup is once per scope.',
        sup: { model: 'yes', prop: 'yes', texture: 'yes', structure: 'yes' } },
    ]},
    { cat: 'MOTION & FX', items: [
      { icon: 'animation', name: 'Animation clips (bones, keys, 12 eases, loop / mirror)',
        where: 'the document\u2019s animation blocks',
        desc: 'Keyframes per bone with named eases; loops close themselves and mirror halves expand.',
        sup: { model: 'yes' },
        note: { prop: 'a prop is a rigid solid - no bones to key',
                structure: 'a building does not move' } },
      { icon: 'bolt', name: 'Animation events (hit / window / telegraph / footstep / message)',
        where: 'event lines inside an animation',
        desc: 'Unity anim-notifies in text: gameplay windows and cues hung on exact frames.',
        sup: { model: 'yes' } },
      { icon: 'blur_on', name: 'VFX recipes (spark, burst, ring, trail…)',
        where: 'fx lines + the viewport FX engine',
        desc: 'Particles by intent - the compiler owns the recipe, the AI tunes the numbers, the stage renders it.',
        sup: { model: 'yes' } },
      { icon: 'volume_up', name: 'SFX cues + camera shake',
        where: 'sfx= and camera= event lines',
        desc: 'Named sound-bank cues and a shake strength, on the frame they belong to.',
        sup: { model: 'yes' } },
      { icon: 'directions_run', name: 'ANIMATE round trip (single, batch, folder coverage)',
        where: 'BUILD tab → ANIMATE',
        desc: 'Clips-only round trip for one rig or a whole folder, checked against the folder\u2019s animation lock.',
        sup: { model: 'yes' } },
      { icon: 'lock_clock', name: 'Animation lock (required clips + descriptions, per scope)',
        where: 'The LOCKS page → ANIMATION LOCK',
        desc: 'The clips every rig in a scope must arrive with; each clip\u2019s description is its spec.',
        sup: { model: 'yes' },
        note: { texture: 'nothing to animate', prop: 'nothing to animate', structure: 'nothing to animate' } },
    ]},
    { cat: 'STUDIO-WIDE', items: [
      { icon: 'deployed_code', name: 'World builder (blocks on a big canvas)',
        where: 'the mode rail → WORLD',
        desc: 'Minecraft-style construction: the twelve forms, any material, up to 192×96×192 — by hand or with the AI\u2019s world ops JSON. Assets stand on the blocks.',
        sup: { model: 'yes', prop: 'yes', structure: 'yes' },
        note: { texture: 'a texture is not placeable geometry' } },
      { icon: 'theater_comedy', name: 'Scene mode (place many assets together)',
        where: '⌘K → Scene mode',
        desc: 'A stage of placed assets with a thumbnail picker; the camera is the shot.',
        sup: { model: 'yes', prop: 'yes', structure: 'yes' , flora: 'yes' },
        note: { texture: 'a texture is not placeable geometry' } },
      { icon: 'query_stats', name: 'Statistics + dates on every asset',
        where: '⌘K → Statistics · the sort menu → dates',
        desc: 'Blocks, colours, lines of source, the per-day series — and the library filters by when things were made.',
        sup: { model: 'yes', prop: 'yes', texture: 'yes', structure: 'yes' , flora: 'yes' } },
      { icon: 'cleaning_services', name: 'Cleanup (blank assets, empty folders)',
        where: 'the broom beside sort · ⌘K → Cleanup',
        desc: 'Lists the furniture a library grows — default starters never pasted over, failed-only assets, empty folders — and removes what you tick. One ctrl+z.',
        sup: { model: 'yes', prop: 'yes', texture: 'yes', structure: 'yes' } },
      { icon: 'square_foot', name: '2D ortho blueprints (front / side / top)',
        where: 'the top bar → 2D_ORTHO_VIEWS',
        desc: 'Live orthographic projections of the head revision at CAD scale.',
        sup: { model: 'yes', prop: 'yes', texture: 'part', structure: 'yes' , flora: 'yes' },
        note: { texture: 'a flat plate projects to itself' } },
      { icon: 'light_mode', name: 'Lighting modes + the BRIGHT panel',
        where: 'VIEW pod → LIGHT / BRIGHT',
        desc: 'Flat or realistic lighting, with exposure, sun power and lit-lift the realistic mode answers to.',
        sup: { model: 'yes', prop: 'yes', texture: 'yes', structure: 'yes' , flora: 'yes' } },
      { icon: 'download', name: 'Export',
        where: 'right-click an asset → Export',
        desc: 'The formats each compiler actually writes, per revision or for the whole history.',
        sup: { model: 'yes', prop: 'yes', texture: 'yes', structure: 'yes' , flora: 'yes' },
        note: { model: '.glb · .obj · .boxmodel.json · _cues.json',
                prop: '.glb · .obj',
                texture: '.png · _material.png · .recipe.json',
                structure: '.obj · .json' } },
      { icon: 'account_tree', name: 'Versions, branches, fork & merge',
        where: 'the left pod → revisions · B for the branch map',
        desc: 'A git-style DAG per asset: every round is a commit, branches fork and merge.',
        sup: { model: 'yes', prop: 'yes', texture: 'yes', structure: 'yes' , flora: 'yes' } },
      { icon: 'checklist', name: 'Bulk everything (batch create, clipboard, JSON actions)',
        where: 'the BULK bar · right-click · Ctrl+Z/C/V/X',
        desc: 'Batch create, batch prompts, batch rename, move, export - per feature, from JSON or by hand.',
        sup: { model: 'yes', prop: 'yes', texture: 'yes', structure: 'yes' , flora: 'yes' } },
    ]},
  ];

  /* ------------------------------------------------------------------ *
   * The modal shell.
   * ------------------------------------------------------------------ */
  function featureMatrixDom() {
    let root = document.getElementById('feature-matrix-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'feature-matrix-modal';
    root.className = 'hidden fixed inset-0 z-[290] items-center justify-center bg-black/70 backdrop-blur-md p-4 md:p-8';
    root.innerHTML = `
      <div class="w-full max-w-5xl h-[90vh] flex flex-col rounded-[26px] bg-[#0d0f14] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div class="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-8 h-8 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[16px] text-zinc-100">fact_check</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-mono text-sm font-bold text-white uppercase tracking-wide">FEATURE MATRIX</div>
            <div class="font-mono text-[9.5px] text-zinc-400" id="fm-sub">what every build type can do — and where each thing lives</div>
          </div>
          <button class="px-3 h-8 rounded-full bg-white/[0.09] hover:bg-white/[0.2] border border-white/20 flex items-center justify-center gap-1.5 font-mono text-[10.5px] font-bold text-zinc-100 hover:text-white tactile-btn shrink-0" id="fm-close" title="Close (Esc)">
            <span class="material-symbols-outlined text-[15px]">close</span><span>CLOSE</span>
          </button>
        </div>
        <div class="flex items-center gap-1.5 px-5 py-2.5 border-b border-white/[0.06] shrink-0 flex-wrap" id="fm-tabs"></div>
        <div class="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4" id="fm-body"></div>
        <div class="px-5 py-2.5 border-t border-white/[0.08] shrink-0 font-mono text-[9.5px] text-zinc-500 leading-snug">
          AUTO is not a fifth type — it reads the track off the document\u2019s first line, so an AUTO asset can do whatever its current document declares.
        </div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closeFeatureMatrix(); });
    root.querySelector('#fm-close').addEventListener('click', closeFeatureMatrix);
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) closeFeatureMatrix();
    });
    return root;
  }

  let _fmTrack = '';      // '' = the whole matrix

  function closeFeatureMatrix() {
    const root = document.getElementById('feature-matrix-modal');
    if (root) { root.classList.add('hidden'); root.classList.remove('flex'); }
  }

  function openFeatureMatrix(track) {
    const root = featureMatrixDom();
    root.classList.remove('hidden');
    root.classList.add('flex');
    _fmTrack = FEATURE_TRACKS.some(t => t.id === track) ? track : '';
    paintFeatureMatrix();
  }

  const FM_MARK = {
    yes:  { glyph: 'check', cls: 'text-emerald-300', title: 'yes — works today' },
    part: { glyph: 'change_history', cls: 'text-amber-300', title: 'partly — see the note' },
    no:   { glyph: 'remove', cls: 'text-zinc-600', title: 'not this track\u2019s grammar' },
  };

  function fmMark(item, tid) {
    const v = (item.sup && item.sup[tid]) || 'no';
    const m = FM_MARK[v];
    const note = (item.note && item.note[tid]) || '';
    return `<span class="material-symbols-outlined text-[15px] ${m.cls}" title="${escapeHtml(m.title + (note ? ' — ' + note : ''))}">${m.glyph}</span>`;
  }

  function paintFeatureMatrix() {
    const root = document.getElementById('feature-matrix-modal');
    const tabs = root.querySelector('#fm-tabs');
    const body = root.querySelector('#fm-body');

    /* ---- the tab rail: ALL + one tab per build type ------------------ */
    const tab = (id, label, icon, on) => `
      <button class="px-3 py-1 rounded-full font-mono text-[10px] font-bold border tactile-btn shrink-0 ${
        on ? 'bg-white text-zinc-950 border-white' : 'bg-white/[0.05] text-zinc-300 border-white/[0.1] hover:bg-white/[0.12] hover:text-white'
      }" data-fm-tab="${escapeHtml(id)}">
        <span class="material-symbols-outlined text-[12px] align-middle mr-0.5">${escapeHtml(icon)}</span>${escapeHtml(label)}
      </button>`;
    tabs.innerHTML =
      tab('', 'ALL — THE MATRIX', 'fact_check', _fmTrack === '')
      + FEATURE_TRACKS.map(t => tab(t.id, t.label, t.icon, _fmTrack === t.id)).join('');
    tabs.querySelectorAll('[data-fm-tab]').forEach(b =>
      b.addEventListener('click', () => { _fmTrack = b.dataset.fmTab; paintFeatureMatrix(); }));

    /* ---- one track: its feature list, grouped ------------------------ */
    if (_fmTrack) {
      const t = FEATURE_TRACKS.find(x => x.id === _fmTrack);
      root.querySelector('#fm-sub').textContent = `${t.label} — ${t.blurb}`;
      body.innerHTML = FEATURE_MATRIX.map(g => {
        const rows = g.items.filter(it => (it.sup && it.sup[t.id]));
        if (!rows.length) return '';
        return `
          <div class="rounded-2xl border border-white/[0.07] bg-black/20 p-3.5 flex flex-col gap-2">
            <div class="font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wider">${escapeHtml(g.cat)}</div>
            ${rows.map(it => `
              <div class="flex items-start gap-2.5 px-2.5 py-2 rounded-xl bg-black/25">
                <span class="material-symbols-outlined text-[16px] text-zinc-400 mt-0.5">${escapeHtml(it.icon)}</span>
                <div class="flex-1 min-w-0 flex flex-col gap-0.5">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="font-mono text-[11px] font-bold text-white">${escapeHtml(it.name)}</span>
                    <span class="font-mono text-[9px] text-zinc-500 bg-white/[0.06] border border-white/[0.08] px-1.5 py-0.5 rounded">${escapeHtml(it.where)}</span>
                    <span class="shrink-0">${fmMark(it, t.id)}</span>
                  </div>
                  <div class="font-mono text-[9.5px] text-zinc-400 leading-snug">${escapeHtml(it.desc)}</div>
                  ${it.note && it.note[t.id] ? `<div class="font-mono text-[9px] text-amber-200/70 leading-snug">${escapeHtml(it.note[t.id])}</div>` : ''}
                </div>
              </div>`).join('')}
          </div>`;
      }).join('');
      return;
    }

    /* ---- ALL: the matrix grid ---------------------------------------- */
    root.querySelector('#fm-sub').textContent = 'what every build type can do — and where each thing lives';
    const head = FEATURE_TRACKS.map(t => `
      <button class="w-20 shrink-0 flex flex-col items-center gap-1 py-1 rounded-xl hover:bg-white/[0.06] tactile-btn" data-fm-head="${t.id}" title="Only ${t.label}">
        <span class="material-symbols-outlined text-[16px] text-zinc-200">${t.icon}</span>
        <span class="font-mono text-[8.5px] font-bold text-zinc-300 text-center leading-tight">${escapeHtml(t.label)}</span>
      </button>`).join('');
    body.innerHTML = FEATURE_MATRIX.map(g => `
      <div class="rounded-2xl border border-white/[0.07] bg-black/20 p-3.5">
        <div class="font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-2">${escapeHtml(g.cat)}</div>
        <div class="flex flex-col gap-1">
          <div class="flex items-center gap-2 px-2.5">
            <span class="flex-1 font-mono text-[9px] text-zinc-600 uppercase tracking-wider">feature · where it lives</span>
            <div class="flex items-center gap-1">${head}</div>
          </div>
          ${g.items.map(it => `
            <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-black/25 hover:bg-black/40">
              <div class="flex-1 min-w-0 flex flex-col">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="material-symbols-outlined text-[13px] text-zinc-400">${escapeHtml(it.icon)}</span>
                  <span class="font-mono text-[10.5px] font-bold text-zinc-100">${escapeHtml(it.name)}</span>
                  <span class="font-mono text-[8.5px] text-zinc-500 bg-white/[0.06] border border-white/[0.08] px-1.5 py-0.5 rounded">${escapeHtml(it.where)}</span>
                </div>
                <div class="font-mono text-[9px] text-zinc-500 leading-snug mt-0.5">${escapeHtml(it.desc)}</div>
              </div>
              <div class="flex items-center gap-1">
                ${FEATURE_TRACKS.map(t => `<div class="w-20 shrink-0 flex justify-center">${fmMark(it, t.id)}</div>`).join('')}
              </div>
            </div>`).join('')}
        </div>
      </div>`).join('');
    body.querySelectorAll('[data-fm-head]').forEach(b =>
      b.addEventListener('click', () => { _fmTrack = b.dataset.fmHead; paintFeatureMatrix(); }));
  }

  /* ------------------------------------------------------------------ *
   * Doors: the command palette, the SETUP track card, the new-asset
   * dialog and an asset's right-click all open the same screen.
   * ------------------------------------------------------------------ */
  (function wireFeatureMatrixEntries() {
    // The SETUP track card: one chip in its header row, opening the matrix
    // prefiltered to whatever the open asset resolves to.
    const trackCard = document.getElementById('track-card');
    if (trackCard && !document.getElementById('track-features-btn')) {
      const btn = document.createElement('button');
      btn.id = 'track-features-btn';
      btn.className = 'px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9.5px] font-semibold text-zinc-200 tactile-btn shrink-0';
      btn.title = 'Everything this build type can do, and where each thing lives';
      btn.innerHTML = '<span class="material-symbols-outlined text-[11px] align-middle">fact_check</span> FEATURES';
      btn.addEventListener('click', () => {
        const p = getActiveProject();
        openFeatureMatrix(p ? resolvedTrack(p) : '');
      });
      // The header row is the card's first child and is never re-rendered
      // as a whole (renderTrackCard only writes the note's innerHTML), so
      // the chip survives every render. buildCardMinimizes() may add a
      // "–" beside it later; the two coexist.
      const head = trackCard.firstElementChild;
      if (head && head.tagName === 'DIV') head.appendChild(btn);
      else trackCard.appendChild(btn);
    }

    // The new-asset dialog: a link under the track cards, wired lazily
    // because the dialog exists in the static HTML from the start.
    const mkNewLink = () => {
      const grid = document.querySelector('.new-track-card') && document.querySelector('.new-track-card').closest('.grid');
      if (!grid || document.getElementById('newdesign-features-link')) return;
      const row = document.createElement('button');
      row.id = 'newdesign-features-link';
      row.className = 'w-full flex items-center justify-center gap-1.5 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] font-mono text-[10px] font-semibold text-zinc-300 hover:text-white tactile-btn';
      row.innerHTML = '<span class="material-symbols-outlined text-[13px]">fact_check</span> WHAT CAN EACH BUILD TYPE DO? — THE FEATURE MATRIX';
      row.addEventListener('click', () => openFeatureMatrix(''));
      grid.insertAdjacentElement('afterend', row);
    };
    mkNewLink();
    // The dialog is static, but stay safe if it is ever rebuilt.
    new MutationObserver(mkNewLink).observe(document.body, { childList: true, subtree: true });
  })();
