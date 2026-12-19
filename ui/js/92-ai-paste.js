/* =====================================================================
 * DesignBridge Studio - 92-ai-paste.js
 * THE INLINE AI ROUND-TRIP - paste belongs IN the setting it serves.
 *                                             (2026.12.15-1)
 *
 * "the paste ai thing is very much separate from the main configuration
 *  ui for the settings... the paste shouldn't just be for all of it. it
 *  can be specific for certain parts of the style settings specifically...
 *  this applies to all generate ai prompt and response pasting."
 *
 * One component, two kinds, every settings surface:
 *
 *   kind 'settings'  - a db.settings.v1 section (the settings page's
 *                      cards: styleLock, animLock, slotBindings,
 *                      blockshape, targetSize, style, exportFormats,
 *                      engine, exportMirror). COPY PROMPT for THIS
 *                      section at THIS scope; paste the reply INLINE;
 *                      PREVIEW runs the real applier dry (current vs
 *                      incoming, refusals named); APPLY writes through
 *                      the ONE applier. A bare pasted value is wrapped
 *                      as this section@scope automatically.
 *
 *   kind 'stylespec' - the asset style spec's sections (palette /
 *                      budget / prose). The prompt teaches only that
 *                      section's schema and carries its current values;
 *                      the answer is MERGED into the spec the studio
 *                      already holds and the lock is re-derived from
 *                      the merged whole - so a palette round can never
 *                      clobber the rules, and a rules round can never
 *                      reset the colours.
 *
 * The modal paste doors stay for "everything at once" rounds; the wells
 * are the per-section home. Same protocol, same applier, same prompts -
 * nothing is a second implementation.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* ------------------------------------------------------------------ *
   * The well. Mounts into a div INSIDE the section card it serves, so
   * the round trip never leaves the setting.
   * opts = {
   *   mount:   el            (required - a div inside the card)
   *   kind:    'settings' | 'stylespec'
   *   section: 'animLock' | 'palette' | 'budget' | 'prose' | ...
   *   label:   'Animation defaults'     (chip text)
   *   scope:   '' | 'dir:mobs' | 'prj:id'  (settings kind: where rows land)
   *   hint:    one line under the chip row
   *   getCurrent: () => value          (stylespec: the section's current values)
   *   commit:     (r, mergedSpec) => Promise  (stylespec: apply the merged
   *                                    whole; the caller owns its state)
   *   onApplied:  () => Promise        (settings: the card's own refresh)
   * }
   * ------------------------------------------------------------------ */
  /* (2026.12.18-4) THE SECTION'S OWN NAME ON THE WELL. Every card used to
   * carry the same "AI round-trip" badge - the sameness the operator
   * called out: the main title should say what THIS card does. The well
   * now names its section (a known label where one exists, the key
   * prettified where not) so twelve cards read twelve different truths. */
  const AIW_SECTION_LABELS = {
    engine: 'RENDER ENGINE',
    styleLock: 'STYLE LOCK',
    style: 'ART DIRECTION',
    slotBindings: 'TEXTURE MAPPING',
    blockshape: 'BLOCK SHAPE',
    targetSize: 'TARGET SIZE',
    animLock: 'ANIMATION LOCK',
    sfxPolicy: 'SOUND RULES',
    vfxPolicy: 'EFFECT RULES',
    exportFormats: 'EXPORT FORMATS',
    exportMirror: 'EXPORT MIRROR',
  };
  function aiwSectionLabel(key) {
    return AIW_SECTION_LABELS[key]
      || String(key || '').replace(/[_-]+/g, ' ').toUpperCase();
  }

  function aiPasteWell(opts) {
    const mount = opts && opts.mount;
    if (!mount || (!opts.section && !(opts.sections || []).length)) return null;
    const kind = opts.kind === 'stylespec' ? 'stylespec' : 'settings';
    // A card may own SEVERAL sections (the scoped-defaults card is four);
    // the prompt and the applier both take the whole list, and a paste
    // is filtered to it.
    const secs = (opts.sections && opts.sections.length ? opts.sections
                  : [opts.section]).map(s => String(s).trim()).filter(Boolean);
    const secLabel = secs.map(aiwSectionLabel).join(' + ');
    const wid = 'aiw-' + kind + '-' + secs.join('-').replace(/[^a-z0-9]/gi, '')
      + '-' + Math.abs((opts.scope || '') + String(mount.id || '')).toString(36).slice(-4);

    mount.innerHTML = `
      <div class="rounded-xl border border-amber-400/20 bg-amber-400/[0.04] px-2.5 py-2 flex flex-col gap-1.5" id="${wid}"
           data-desc="Copies the prompt for ${escapeHtml(secLabel.toLowerCase())} at this scope; the pasted reply is previewed against the real card and only lands on APPLY - nothing else on the page is touched."
           data-desc-key="aiw-${wid}">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="material-symbols-outlined text-[13px] text-amber-300/80 shrink-0" title="this card round-trips through your AI">auto_awesome</span>
          <span class="font-mono text-[10.5px] font-bold text-white uppercase tracking-wide truncate">${escapeHtml(secLabel)}</span>
          <span class="px-1 py-px rounded bg-amber-400/10 border border-amber-400/20 font-mono text-[7.5px] font-bold text-amber-200/70 uppercase tracking-wider shrink-0" title="a prompt &amp; paste card: copy the ask, paste the reply - only this section is touched">P&amp;P</span>
          <div class="flex-1"></div>
          <button type="button" class="px-2.5 py-1 rounded-full bg-amber-400/[0.15] hover:bg-amber-400/[0.28] border border-amber-400/35 font-mono text-[9px] font-bold text-amber-100 tactile-btn" data-aiw="copy">COPY PROMPT</button>
          <button type="button" class="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[9px] font-semibold text-zinc-200 tactile-btn" data-aiw="toggle">PASTE THE REPLY</button>
        </div>
        ${kind === 'stylespec' ? `
        <input type="text" spellcheck="false" data-aiw="brief"
          class="w-full rounded-lg bg-black/45 border border-white/[0.09] px-2 py-1 font-mono text-[9.5px] text-zinc-200 placeholder-zinc-600"
          placeholder="${escapeHtml(opts.briefPlaceholder || 'the art direction for this section (optional)')}"/>` : ''}
        <div class="hidden flex-col gap-1.5" data-aiw="well">
          <textarea rows="5" spellcheck="false" data-aiw="text" data-db-lang="json"
            class="w-full rounded-lg recessed-well px-2.5 py-2 font-mono text-[10px] leading-relaxed text-white placeholder-zinc-600 resize-y"
            placeholder="${escapeHtml(opts.pastePlaceholder
              || (kind === 'settings'
                ? 'paste the AI\u2019s db.settings.v1 answer (a bare value for this section works too)'
                : 'paste the AI\u2019s json answer - only this section\u2019s fields are read'))}"></textarea>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" class="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.12] font-mono text-[9px] font-semibold text-zinc-100 tactile-btn" data-aiw="preview">PREVIEW WHAT CHANGES</button>
            <button type="button" class="px-3 py-1 rounded-full bg-emerald-400/90 hover:bg-emerald-300 text-zinc-950 font-mono text-[9px] font-bold tactile-btn" data-aiw="apply">APPLY</button>
            <div class="flex-1"></div>
            <button type="button" class="px-2 py-0.5 rounded-full font-mono text-[8.5px] text-zinc-500 hover:text-white underline tactile-btn" data-aiw="clip">PASTE FROM CLIPBOARD</button>
            <button type="button" class="px-2 py-0.5 rounded-full font-mono text-[8.5px] text-zinc-500 hover:text-white underline tactile-btn" data-aiw="cancel">CANCEL</button>
          </div>
        </div>
        <div class="font-mono text-[9px] leading-snug" data-aiw="msg"></div>
      </div>`;

    const root = mount.querySelector('#' + wid);
    const q = (name) => root.querySelector(`[data-aiw="${name}"]`);
    const msg = (html) => { const m = q('msg'); m.innerHTML = html; };
    /* (2026.12.16-4) THE PASTE-FIX DOOR. An error in a round-trip is
     * useless unless the fixed response can land where the broken one
     * was: the center's PASTE A FIX button reveals THIS well, scrolls
     * to it and focuses the field. If the card was rebuilt meanwhile
     * (the detached-root case), the door falls back to reopening the
     * settings page at this well's scope, which rebuilds the wells. */
    const revealWell = () => {
      if (!document.contains(root)) {
        if (kind === 'settings' && typeof openSettingsPage === 'function') {
          try { openSettingsPage(opts.scope); } catch {}
        }
        return;
      }
      root.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const w = q('well');
      w.classList.remove('hidden'); w.classList.add('flex');
      q('text').focus();
    };
    const ecReport = (title, detail, tone) => {
      if (!window.errorCenter) return;
      window.errorCenter.report({
        title, detail,
        tone: tone || 'err',
        source: (kind === 'settings' ? 'settings · ' + secs.join(', ')
                                     : 'style spec · ' + opts.section)
          + (opts.scope ? ' @ ' + opts.scope : ''),
        surfaceId: 'settings-modal',
        goto: kind === 'settings'
          ? () => { if (typeof openSettingsPage === 'function') openSettingsPage(opts.scope); }
          : null,
        fixPaste: revealWell,
      });
    };
    const msgText = (t, tone) => {
      const tones = { ok: 'text-emerald-300', warn: 'text-amber-300',
                      err: 'text-red-300', plain: 'text-zinc-400' };
      msg(`<span class="${tones[tone] || tones.plain}">${escapeHtml(t)}</span>`);
    };

    const well = q('well');
    q('toggle').addEventListener('click', () => {
      const on = well.classList.toggle('hidden');
      well.classList.toggle('flex', !on);
      if (!on) q('text').focus();
    });
    q('cancel').addEventListener('click', () => {
      q('text').value = '';
      well.classList.add('hidden'); well.classList.remove('flex');
      msg('');                // (2026.12.18-4) the hint lives in the hover
                              // pop now - cancel resets to a quiet line.
    });

    /* ---- the paste text -> rows (settings) or merged spec (stylespec) */
    function tryExtractJson(text) {
      const start = String(text || '').indexOf('{');
      if (start === -1) return null;          // plain text, not JSON
      const fenced = String(text || '').match(/```(?:json)?\s*([\s\S]*?)```/);
      const body = (fenced ? fenced[1] : String(text || '')).trim();
      let depth = 0, end = -1;
      for (let i = start; i < body.length; i++) {
        if (body[i] === '{') depth++;
        else if (body[i] === '}') { depth--; if (!depth) { end = i + 1; break; } }
      }
      if (end === -1) throw new Error('that JSON never closes');
      return JSON.parse(body.slice(start, end));
    }

    function extractJson(text) {
      const got = tryExtractJson(text);
      if (got === null) throw new Error('no JSON object in the paste');
      return got;
    }

    function settingsRows(text) {
      // The answer may be (a) a full db.settings.v1 doc, (b) a bare rows
      // list, (c) a bare JSON value for THIS section, or (d) PLAIN TEXT -
      // the text-kind sections (styleLock, targetSize) take prose as the
      // value, so a paste that is not JSON at all is addressed to the
      // section as typed. (c)/(d) are the point of the well: paste just
      // the value, the well addresses it.
      const got = tryExtractJson(text);
      if (got !== null) {
        if (Array.isArray(got)) return got;
        if (got && Array.isArray(got.sections)) return got.sections;
        if (got && got.section && got.value !== undefined) return [got];
        return [{ section: secs[0], scope: opts.scope || 'global', value: got }];
      }
      return [{ section: secs[0], scope: opts.scope || 'global',
                value: String(text || '').trim() }];
    }

    /* ---------------- kind 'settings': the db.settings.v1 round ------ */
    async function copyPrompt() {
      try {
        const r = await apiCall('/api/prompt/settings', {
          method: 'POST',
          body: JSON.stringify({ sections: secs,
                                 scope: opts.scope || undefined }),
        }, true);
        if (!r || !r.prompt) throw new Error('the prompt came back empty');
        await copyTextRobust(r.prompt);
        msgText(`${r.prompt.length.toLocaleString()} chars - the prompt for ${secs.join(', ')}${opts.scope ? ' @ ' + opts.scope : ''} is copied. Paste the reply below and preview before applying.`, 'ok');
      } catch (err) { msgText('PROMPT FAILED: ' + err.message, 'err'); }
    }

    async function runApply(dry) {
      let doc;
      try { doc = settingsRows(q('text').value); }
      catch (err) {
        msgText('COULD NOT READ THE PASTE: ' + err.message, 'err');
        ecReport('SETTINGS PASTE UNREADABLE',
          err.message + '\n\nThe JSON never parsed - fix the syntax in the paste box (PASTE A FIX reopens it) and preview again.\n\nThe raw paste is still in the box, untouched.');
        return;
      }
      try {
        const r = await apiCall('/api/settings/ai/apply', {
          method: 'POST',
          body: JSON.stringify({ doc, sections: secs,
                                 dry_run: !!dry }),
        }, true);
        if (!r || !r.ok) throw new Error((r && r.error) || 'the applier refused');
        const ref = r.refused || [];
        if (dry) {
          const rows = (r.preview || []).map(p => {
            const was = p.current === null || p.current === undefined
              ? '(unset)' : (typeof p.current === 'string'
                && p.current.length > 60 ? p.current.slice(0, 60) + '…'
                : JSON.stringify(p.current));
            const will = p.value === null ? '(cleared)'
              : (typeof p.value === 'string' && p.value.length > 60
                ? p.value.slice(0, 60) + '…' : JSON.stringify(p.value));
            return `<div class="px-2 py-1 rounded-lg ${p.wouldChange ? 'bg-emerald-400/[0.07] border border-emerald-400/25' : 'bg-black/25 border border-white/[0.05]'} font-mono text-[9px] leading-snug">
              <span class="${p.wouldChange ? 'text-emerald-300 font-bold' : 'text-zinc-500'}">${p.wouldChange ? 'CHANGES' : 'same'}</span>
              <span class="text-zinc-300">${escapeHtml(p.section)}@${escapeHtml(p.scope)}</span>
              <span class="text-zinc-500">${escapeHtml(was)} → ${escapeHtml(will)}</span></div>`;
          }).join('');
          msg((rows || '<span class="text-zinc-500">nothing valid to apply</span>')
            + (ref.length ? `<div class="text-red-300 mt-1">${ref.length} row(s) refused: ${escapeHtml((ref[0] || {}).error || '')}</div>` : ''));
          return;
        }
        const applied = r.applied || [];
        if (opts.onApplied) { try { await opts.onApplied(applied); } catch {} }
        msgText(`${applied.length} row(s) applied`
          + (ref.length ? ` · ${ref.length} refused: ${escapeHtml((ref[0] || {}).error || '')}` : '')
          + ' - the card above is the result.', ref.length ? 'warn' : 'ok');
        if (!ref.length) {
          q('text').value = '';
          well.classList.add('hidden'); well.classList.remove('flex');
        }
      } catch (err) {
        msgText('APPLY REJECTED: ' + err.message, 'err');
        ecReport('SETTINGS APPLY REJECTED',
          err.message + '\n\nNothing was written. The paste is still in the box - correct it there (PASTE A FIX reopens it), then PREVIEW before applying.');
      }
    }

    /* ---------------- kind 'stylespec': the merged-spec round --------
     * getCurrent()/commit() are provided by the spec's owner; the section
     * -> fields mapping is the shared aiSpecSectionFields above. */
    async function copySpecPrompt() {
      try {
        const cur = typeof opts.getCurrent === 'function' ? opts.getCurrent() : null;
        const r = await apiCall('/api/style-prompt', {
          method: 'POST',
          body: JSON.stringify({ section: opts.section,
                                 brief: (q('brief') || {}).value || '',
                                 current: cur }),
        }, true);
        if (!r || !r.prompt) throw new Error('the prompt came back empty');
        await copyTextRobust(r.prompt);
        msgText(`the ${opts.section} prompt (${r.prompt.length.toLocaleString()} chars) is copied`
          + ' - it teaches only this section and carries its current values.', 'ok');
      } catch (err) { msgText('PROMPT FAILED: ' + err.message, 'err'); }
    }

    async function runSpecApply(dry) {
      if (typeof opts.getCurrent !== 'function' || typeof opts.commit !== 'function') {
        msgText('this well is not wired to a spec owner', 'err');
        return;
      }
      let incoming;
      try { incoming = extractJson(q('text').value); }
      catch (err) {
        msgText('COULD NOT READ THE PASTE: ' + err.message, 'err');
        ecReport('STYLE SPEC PASTE UNREADABLE',
          err.message + '\n\nThe JSON never parsed - fix it in the paste box (PASTE A FIX reopens it).\n\nThe raw paste is still in the box, untouched.');
        return;
      }
      try {
        // MERGE, never replace: the answer carries only this section's
        // fields; everything else the studio already holds survives.
        const merged = Object.assign({}, opts.getCurrent() || {}, incoming);
        const r = await apiCall('/api/style-parse', {
          method: 'POST',
          body: JSON.stringify({ text: JSON.stringify(merged) }),
        }, true);
        if (!r || !r.ok) throw new Error((r && r.error) || 'could not parse the merged spec');
        if (dry) {
          const chg = (r.style && Object.keys(r.style).length)
            ? Object.entries(r.style).map(([k, v]) => `${k}=${v}`).join(', ') : '(none)';
          const warn = (r.warnings || []).length
            ? `<div class="text-amber-300 mt-1">${(r.warnings || []).map(escapeHtml).join('<br/>')}</div>` : '';
          const pal = (r.spec && r.spec.palette)
            ? Object.entries(r.spec.palette).map(([k, v]) =>
                `<span class="inline-flex items-center gap-1 font-mono text-[9px] text-zinc-300"><span class="inline-block w-2.5 h-2.5 rounded-sm border border-white/25" style="background:${escapeHtml(String(v))}"></span>${escapeHtml(k)}</span>`).join(' ')
            : '';
          msg(`<div class="font-mono text-[9px] text-zinc-300 leading-snug">the merged spec parses clean - shape controls would be: <span class="text-emerald-300">${escapeHtml(chg)}</span></div>`
            + (pal ? `<div class="flex flex-wrap gap-1.5 mt-1">${pal}</div>` : '')
            + warn);
          return;
        }
        await opts.commit(r, merged);
        msgText(`the ${opts.section} section is applied - lock re-derived from the merged whole.`, 'ok');
        q('text').value = '';
        well.classList.add('hidden'); well.classList.remove('flex');
      } catch (err) {
        msgText('APPLY REJECTED: ' + err.message, 'err');
        ecReport('STYLE SPEC APPLY REJECTED',
          err.message + '\n\nNothing was written. The paste is still in the box - correct it there (PASTE A FIX reopens it), then PREVIEW before applying.');
      }
    }

    /* ---- wiring ---------------------------------------------------- */
    q('copy').addEventListener('click', () =>
      kind === 'settings' ? copyPrompt() : copySpecPrompt());
    q('preview').addEventListener('click', () =>
      kind === 'settings' ? runApply(true) : runSpecApply(true));
    q('apply').addEventListener('click', () =>
      kind === 'settings' ? runApply(false) : runSpecApply(false));
    q('clip').addEventListener('click', async () => {
      try {
        q('text').value = await navigator.clipboard.readText();
        msgText('pasted from the clipboard - preview before you apply.', 'plain');
      } catch (err) {
        msgText('clipboard read blocked - paste with Ctrl+V into the box.', 'warn');
      }
    });
    q('text').addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        kind === 'settings' ? runApply(true) : runSpecApply(true);
      }
    });
    return root;
  }
  window.aiPasteWell = aiPasteWell;

  /* The section's fields out of a style spec - shared by the well and by
   * the spec card's mount code, so prompt-current and merge read from
   * the same definition of "what belongs to this section". */
  function aiSpecSectionFields(section, spec) {
    const s = spec || {};
    if (section === 'palette') return { palette: s.palette };
    if (section === 'budget') {
      const d = s.detail;
      return { complexity: s.complexity, symmetry: s.symmetry,
               proportions: s.proportions,
               detail: (typeof d === 'object' && d)
                 ? { level: d.level || d.value } : d };
    }
    return { name: s.name, surface: s.surface, silhouette: s.silhouette,
             materials: s.materials, forbid: s.forbid, rules: s.rules,
             notes: s.notes };
  }
  window.aiSpecSectionFields = aiSpecSectionFields;
