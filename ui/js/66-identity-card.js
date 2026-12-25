/* =====================================================================
 * DesignBridge Studio - 66-identity-card.js
 * IDENTITY CARDS - one popup of truth about an asset or a folder.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * IDENTITY CARDS
   *
   * The library is organised around folders and projects, but every
   * detail view was about one MODEL: the right sidebar says what the
   * open asset inherits, and a folder had no view at all. The card is
   * the identity document for EITHER - an asset or a folder - and the
   * folder version carries the part the operator could never see:
   *
   *   THE OVERRIDE LADDER. Folders nest, and settings layer down the
   *   nest: the studio sets one thing, the project another, the outer
   *   folder a third - and the innermost one that sets a key wins for
   *   everything below it. The card shows each rung with what it set
   *   (or "not set") and marks the rung that wins, per key, so "how do
   *   inner folders override outer ones" is a screen you read rather
   *   than a rule you remember.
   *
   * Everything is assembled by /api/identity (studio/identity.py) from
   * real storage; this file only renders it and offers it to an AI.
   * =================================================================== */

  function identityDom() {
    let root = document.getElementById('identity-modal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'identity-modal';
    root.className = 'fixed inset-0 z-[280] hidden items-center justify-center bg-black/70 backdrop-blur-md p-6';
    root.innerHTML = `
      <div class="w-full max-w-xl max-h-[86vh] flex flex-col rounded-2xl glass-pod-panel border border-white/[0.14] shadow-2xl overflow-hidden">
        <div class="flex items-center gap-2.5 px-4 pt-4 pb-3 border-b border-white/[0.08] shrink-0">
          <div class="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[15px] text-zinc-100">badge</span>
          </div>
          <div class="min-w-0 flex-1">
            <h2 class="font-mono text-xs font-semibold text-white tracking-wide uppercase truncate" id="identity-title">IDENTITY</h2>
            <p class="font-mono text-[9.5px] text-zinc-400 truncate" id="identity-sub"></p>
          </div>
          <button id="identity-copy" class="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[10px] font-semibold text-zinc-100 tactile-btn shrink-0" title="The whole card as JSON, for an AI round">
            <span class="material-symbols-outlined text-[12px] align-middle">content_copy</span> COPY FOR AI
          </button>
          <button id="identity-close" class="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.16] border border-white/10 text-zinc-300 hover:text-white flex items-center justify-center tactile-btn shrink-0" title="Close (Esc)">
            <span class="material-symbols-outlined text-[14px]">close</span>
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col gap-3" id="identity-body"></div>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => { if (e.target === root) closeIdentityCard(); });
    root.querySelector('#identity-close').addEventListener('click', closeIdentityCard);
    root.querySelector('#identity-copy').addEventListener('click', async () => {
      const data = root.__data;
      if (!data) return;
      try {
        copyResultToast(await copyTextRobust(JSON.stringify(data, null, 2)),
          'CARD COPIED', 'The identity card as JSON - paste it into the AI round.');
      } catch (err) { toast('COPY FAILED', err.message, 'err'); }
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !root.classList.contains('hidden')) closeIdentityCard();
    });
    return root;
  }

  function closeIdentityCard() {
    const root = identityDom();
    root.classList.add('hidden');
    root.classList.remove('flex');
  }

  const _sec = (title, inner, icon = '') => `
    <div class="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3 flex flex-col gap-1.5">
      <div class="font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wide flex items-center gap-1.5">
        ${icon ? `<span class="material-symbols-outlined text-[13px] text-zinc-500">${icon}</span>` : ''}${title}
      </div>
      ${inner}
    </div>`;

  const _kv = (k, v) => `
    <div class="flex items-baseline gap-2 min-w-0">
      <span class="font-mono text-[9.5px] text-zinc-500 w-[6.5rem] shrink-0">${k}</span>
      <span class="font-mono text-[10px] text-zinc-200 min-w-0 flex-1">${v || '—'}</span>
    </div>`;

  /** One rung of the override ladder. The winner is marked; the rest say
   *  what they set or that they set nothing. */
  const _rung = (r, winner) => {
    const mine = r.scope === winner;
    return `
    <div class="flex items-baseline gap-2 min-w-0 ${mine ? '' : 'opacity-70'}">
      <span class="material-symbols-outlined text-[12px] shrink-0 ${mine ? 'text-emerald-300' : 'text-zinc-600'}">${mine ? 'verified' : r.set ? 'circle' : 'radio_button_unchecked'}</span>
      <span class="font-mono text-[9.5px] ${mine ? 'text-emerald-200 font-semibold' : 'text-zinc-400'} w-[9.5rem] shrink-0 truncate" title="${escapeHtml(r.label)}">${escapeHtml(r.label)}</span>
      <span class="font-mono text-[9.5px] ${r.set ? 'text-zinc-300' : 'text-zinc-600'} truncate flex-1">${
        r.set ? _fmtVal(r.value !== undefined ? r.value : r.body) : 'not set'}</span>
      ${mine ? '<span class="font-mono text-[8.5px] text-emerald-300/80 shrink-0">WINS</span>' : ''}
    </div>`;
  };

  function _fmtVal(v) {
    if (v === null || v === undefined) return '—';
    if (typeof v === 'object') {
      if (Array.isArray(v)) return v.length + ' item(s)';
      const e = Object.entries(v);
      if (!e.length) return '{}';
      return e.slice(0, 3).map(([k, x]) => `${k}: ${typeof x === 'object' ? '…' : String(x).slice(0, 24)}`).join(', ')
        + (e.length > 3 ? ` +${e.length - 3}` : '');
    }
    const s = String(v).replace(/\s+/g, ' ').trim();
    return escapeHtml(s.length > 64 ? s.slice(0, 64) + '…' : s);
  }

  const DEF_LABELS = {
    slot_bindings: 'texture bindings', blockshape: 'block-shape mode',
    target_size: 'target size', anim_lock: 'animation lock',
    style: 'style budget',
  };

  /* =====================================================================
   * (2026.12.23-7) THE SEQUENCES SECTION - "MAKE SURE THAT THE
   * SEQUENTIAL ANIMATION FEATURE ... IT'S SAVED PROPERLY AND WE CAN
   * SEE IT AND IT'S PART OF THE MODEL THING." The identity card is
   * the model's document, and authored sequences are part of what a
   * model IS - but they lived only inside the SETUP card, so a model
   * with chains of its own clips read exactly like one without. The
   * card now asks the SAME door the editor reads (/api/animcombo/get,
   * 111-anim-combos.js) and can never disagree with it: count +
   * names, and every name is a PLAY button.
   *
   * PLAY rides comboStart() - the exact player the SETUP card, the
   * ANIMATE panel and the stage-bar chip use - but only when the card
   * is ABOUT the open asset: the stage runs one rig, and a button that
   * quietly fired another asset's steps would be a lie. For any other
   * asset the names list as plain chips and the door is named. No
   * sequences: no section at all, never a fake zero.
   * =================================================================== */
  async function identitySeqPaint(root, data) {
    const token = (root.__seqToken = (root.__seqToken || 0) + 1);
    let r = null;
    try {
      r = await apiCall('/api/animcombo/get', {
        method: 'POST', body: JSON.stringify({ projectId: data.id }),
      });
    } catch { r = null; }                      // older server / offline: no section, no crash
    if (token !== root.__seqToken) return;      // a newer card replaced this one mid-flight
    const combos = (r && r.ok && Array.isArray(r.combos)) ? r.combos : [];
    if (!combos.length) return;
    const body = root.querySelector('#identity-body');
    if (!body || !data.id || root.__shownId !== data.id) return;
    const isOpen = !!(getActiveProject() && getActiveProject().id === data.id);
    const steps = combos.reduce((n, c) => n + ((c.steps || []).length), 0);
    const names = combos.map(c => escapeHtml(c.label || c.name)).join(', ');
    const chipCls = 'px-1.5 py-0.5 rounded-full bg-violet-400/10 border border-violet-400/25 font-mono text-[9.5px] text-violet-200';
    const inner =
      _kv('sequences', `${combos.length} sequence${combos.length === 1 ? '' : 's'} · ${steps} step${steps === 1 ? '' : 's'}`)
      + _kv('names', names)
      + (isOpen
          ? `<div class="flex flex-wrap gap-1 pt-1">${combos.map(c => `
              <button class="${chipCls} hover:bg-violet-400/30 font-bold tactile-btn" data-idseq-play="${escapeHtml(c.name)}"
                      title="Play ${escapeHtml(c.label || c.name)} on the stage - its steps run in order, each with its own speed, effect and sound">${escapeHtml(c.label || c.name)}</button>`).join('')}</div>`
          : `<div class="flex flex-wrap gap-1 pt-1">${combos.map(c => `
              <span class="${chipCls}" title="One of ${escapeHtml(data.name)}'s sequences">${escapeHtml(c.label || c.name)}</span>`).join('')}</div>
              <div class="font-mono text-[8.5px] text-zinc-600 pt-0.5">Open this asset to play them - the stage runs one rig at a time. SETUP → ANIMATION COMBOS edits the set.</div>`);
    const section = document.createElement('div');
    section.innerHTML = _sec('ANIMATION SEQUENCES', inner, 'queue_play_next');
    // After WHAT IT WEARS (the model's look), before the ladder (what it
    // inherits): what it DOES sits with what it is.
    body.insertBefore(section, body.children[2] || null);
    if (isOpen) section.querySelectorAll('[data-idseq-play]').forEach(b =>
      b.addEventListener('click', () => {
        const nm = b.dataset.idseqPlay;
        if (typeof comboStart === 'function' && comboStart(nm)) {
          toast('SEQUENCE RUNNING', `${nm} - the stage plays the steps in order.`, 'ok');
        } else {
          toast('STAGE NOT READY', 'The stage is not running this asset right now - open it and try again.', 'warn');
        }
      }));
    // The COPY FOR AI door carries them too: the card is the model's
    // JSON for an AI round, and the model's sequences are part of it.
    if (root.__data && root.__data.id === data.id) {
      root.__data.sequences = combos.map(c => ({
        name: c.name, label: c.label || c.name,
        loop: !!c.loop, steps: (c.steps || []).length,
      }));
    }
  }

  async function openIdentityCard(query) {
    const root = identityDom();
    const body = root.querySelector('#identity-body');
    const title = root.querySelector('#identity-title');
    const sub = root.querySelector('#identity-sub');
    root.classList.remove('hidden');
    root.classList.add('flex');
    title.textContent = 'READING…';
    sub.textContent = '';
    body.innerHTML = `<div class="font-mono text-[10px] text-zinc-500">asking the studio…</div>`;

    let data = null;
    try {
      const qs = query.asset ? ('asset=' + encodeURIComponent(query.asset))
                             : ('folder=' + encodeURIComponent(query.folder || ''));
      data = await apiCall('/api/identity?' + qs, { method: 'GET' }, true);
    } catch (err) {
      body.innerHTML = `<div class="font-mono text-[10px] text-red-300">Could not read the card: ${escapeHtml(err.message)}</div>`;
      return;
    }
    if (!data || !data.ok) {
      body.innerHTML = `<div class="font-mono text-[10px] text-amber-300">${escapeHtml((data && data.error) || 'Nothing came back.')}</div>`;
      return;
    }
    root.__data = data;
    // (2026.12.23-7) which asset this card is ABOUT right now - the
    // sequences fetch below checks it before it paints, so a slow
    // answer for a closed card can never land on a newer one.
    root.__shownId = data.id || null;

    if (data.kind === 'asset') {
      title.textContent = data.name;
      sub.textContent = `${data.track} · ${data.folder ? data.folder + '/' : 'unfiled'} · ${data.revisions} revision(s)`;
      const colours = (data.colours || []).map(hx =>
        /^#[0-9A-Fa-f]{6}$/.test(hx)
          ? `<span class="inline-block w-4 h-4 rounded-md border border-white/25" style="background:${escapeHtml(hx)}" title="${escapeHtml(hx)}"></span>` : ''
      ).join(' ');
      const bounds = Object.entries(data.boundTextures || {});
      const prov = (data.provenance || []).slice(-3);
      const lock = data.lock || {};
      body.innerHTML = `
        ${_sec('THE ASSET',
          _kv('track', escapeHtml(data.track))
          + _kv('lives in', data.folder ? escapeHtml(data.folder) + '/' : 'unfiled')
          + _kv('created', escapeHtml(String(data.created || '').replace('T', ' ')))
          + _kv('updated', escapeHtml(String(data.updated || '').replace('T', ' ')))
          + _kv('head', `${escapeHtml(data.head && data.head.status || '?')} · ${escapeHtml((data.head && data.head.tag) || 'untagged')}`)
          + _kv('revisions', `${data.revisions} on ${data.branches} branch(es)`)
          + _kv('source', `${data.sourceLines} lines` + (data.boxes != null ? ` · ${data.boxes} boxes · ${data.bones} bones` : '')), 'info')}
        ${_sec('WHAT IT WEARS',
          _kv('colours', colours || 'none')
          + _kv('textures', bounds.length ? bounds.map(([hx, t]) => `<span class="text-zinc-300">${escapeHtml(hx)}</span>→${escapeHtml(t)}`).join(' · ') : 'flat colours')
          + _kv('block shape', data.blockshape && data.blockshape.resolved
              ? `ON${data.blockshape.own === null ? ' (inherited)' : ''}` : 'off'), 'texture')}
        ${_sec('WHAT APPLIES TO IT — the ladder it inherits',
          ((lock.applied || []).length
            ? (lock.applied || []).map(a => `
              <div class="flex items-baseline gap-2">
                <span class="material-symbols-outlined text-[12px] text-emerald-300">lock</span>
                <span class="font-mono text-[9.5px] text-zinc-300">${escapeHtml(a.label)}</span>
              </div>`).join('')
            : '<div class="font-mono text-[9.5px] text-zinc-600">no style lock covers it</div>')
          + Object.entries(data.defaults || {}).filter(([, v]) => v && v.value !== null && v.value !== '' && !(typeof v.value === 'object' && !Object.keys(v.value).length))
            .map(([k, v]) => _kv(DEF_LABELS[k] || k, `${_fmtVal(v.value)} <span class="text-zinc-600">from ${escapeHtml(v.fromLabel || '?')}</span>`))
            .join('') || '<div class="font-mono text-[9.5px] text-zinc-600">no scoped defaults reach it</div>', 'layers')}
        ${prov.length ? _sec('WHO MADE IT',
          prov.map(s => `<div class="font-mono text-[9.5px] text-zinc-300">${escapeHtml(s.by || '?')}${s.chat ? ` · <span class="text-zinc-500">${escapeHtml(s.chat)}</span>` : ''}${s.note ? ` · ${escapeHtml(s.note)}` : ''}</div>`).join(''), 'fingerprint') : ''}
      `;
      // (2026.12.23-7) the model's sequences join its identity - see
      // identitySeqPaint above for the door, the honesty and the PLAY.
      identitySeqPaint(root, data);
    } else {
      // The folder card
      title.textContent = data.path;
      const tracks = Object.entries(data.byTrack || {}).map(([k, v]) => `${v} ${k}`).join(' · ') || 'empty';
      sub.textContent = `${data.total} asset(s) · ${data.direct} direct · ${data.revisions} revision(s)`;
      const locks = data.locks || {};
      const defs = data.defaults || {};
      const kids = (data.subFolders || []).map(k =>
        `<span class="px-1.5 py-0.5 rounded-lg bg-white/[0.06] border border-white/[0.09] font-mono text-[9.5px] text-zinc-200">${escapeHtml(k.name)}/ <span class="text-zinc-500">${k.count}</span></span>`).join(' ');
      body.innerHTML = `
        ${_sec('THE FOLDER',
          _kv('holds', escapeHtml(tracks))
          + _kv('direct / below', `${data.direct} direct · ${data.total} total`)
          + _kv('revisions', String(data.revisions))
          + _kv('oldest · newest', `${escapeHtml(String(data.oldest || '').slice(0, 10))} → ${escapeHtml(String(data.newest || '').slice(0, 10))}`)
          + (kids ? `<div class="flex flex-wrap gap-1 pt-1">${kids}</div>` : ''), 'folder')}
        ${_sec('STYLE LOCK — the override ladder',
          (locks.chain || []).map(r => _rung(r, locks.innermost)).join('')
          || '<div class="font-mono text-[9.5px] text-zinc-600">nothing covers this folder</div>'
          + (locks.text ? `<div class="font-mono text-[9px] text-zinc-500 pt-1 border-t border-white/[0.06]">Assets here receive every rung above, stacked outer to inner.</div>` : ''), 'lock')}
        ${_sec('SCOPED DEFAULTS — which level wins, per setting',
          Object.keys(DEF_LABELS).map(k => {
            const d = defs[k];
            if (!d || !(d.ladder || []).some(r => r.set)) {
              return `<div class="flex items-baseline gap-2"><span class="font-mono text-[9.5px] text-zinc-500 w-[6.5rem] shrink-0">${DEF_LABELS[k]}</span><span class="font-mono text-[9.5px] text-zinc-600">nothing set anywhere on the way down</span></div>`;
            }
            return `<div class="flex flex-col gap-0.5 pt-1">
              <div class="font-mono text-[9.5px] text-zinc-400">${DEF_LABELS[k]}</div>
              ${d.ladder.map(r => _rung(r, d.winner)).join('')}
            </div>`;
          }).join(''), 'layers')}
        ${(data.animLock && data.animLock.clips || []).length ? _sec('ANIMATION LOCK',
          data.animLock.clips.map(c => `<div class="font-mono text-[9.5px] text-zinc-300">${escapeHtml(c.name)}${c.desc ? ` <span class="text-zinc-600">— ${escapeHtml(c.desc)}</span>` : ''}</div>`).join('')
          + `<div class="font-mono text-[9px] text-zinc-600">from ${escapeHtml(data.animLock.fromLabel || '?')}</div>`, 'animation') : ''}
      `;
    }
  }

