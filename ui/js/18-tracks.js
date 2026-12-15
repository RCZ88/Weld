/* =====================================================================
 * DesignBridge Studio - 18-tracks.js
 * TRACK - AUTO, switching an asset's track after the fact, and the
 * mismatch warning that never locks anything.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * TRACK — AUTO, and switching an asset's track after the fact
   * A project used to be welded to the track it was created on, which meant
   * a prop that turned out to need bones had to be rebuilt as a new asset.
   * AUTO reads the track off the document's own first line, so one project
   * can hold a model this round and a texture the next.
   *
   * (2026.12.6-6) TWO ADDITIONS, from the operator round:
   *   1. FLORA is selectable. The compiler has had the flora track all
   *      along (florabridge.py) but no button anywhere named it, so a
   *      track the system supported was one the operator could not pick.
   *   2. When no declaration line exists, a statement-signature scan
   *      decides - the same rules studio/dsl.py applies server-side, so
   *      the client preview and the server verdict never disagree.
   * ===================================================================== */
  const TRACK_LABELS = { model: 'VOXEL MODEL', prop: 'CAD PROP', texture: 'TEXTURE', structure: 'STRUCTURE', flora: 'FLORA', sfx: 'SOUND BANK', vfx: 'VFX BANK', auto: 'AUTO' };
  const TRACK_ICONS = { model: 'view_in_ar', prop: 'precision_manufacturing', texture: 'texture', structure: 'domain', flora: 'park', sfx: 'graphic_eq', vfx: 'flare', auto: 'auto_awesome' };
  // The prop grammar opens with `design`, not `prop`, and the sfx track
  // declares itself `soundbank` while the vfx track declares itself
  // `vfxbank` - so the first keyword of a document maps to a track rather
  // than being one.
  const KIND_DECL = /^(model|prop|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx)\b/;
  const DECL_TO_KIND = { model: 'model', prop: 'prop', texture: 'texture', design: 'prop', structure: 'structure', flora: 'flora', soundbank: 'sfx', sfx: 'sfx', vfxbank: 'vfx', vfx: 'vfx' };
  // The signature fallback, mirrored from studio/dsl.py _KIND_SIGNATURES.
  // Only line-initial statements count, so prose mentioning "a trunk" never
  // routes a model to flora. Order = specificity; ties prefer the earlier.
  const KIND_SIGNATURES = [
    ['structure', /^(?:fill|place|room|zone|structure|ground_extend)\b/],
    ['flora', /^(?:trunk|root|branch|canopy|moss|vine|shelf|needles|frond|float)\b/],
    ['model', /^(?:box|bone|pivot|clip|attach|group)\b/],
    ['prop', /^(?:solid|profile|extrude|revolve|loft|hole)\b/],
    ['texture', /^(?:layer|texture|tile)\b/],
    ['sfx', /^(?:sfx|cue)\b/],
    ['vfx', /^(?:vfx|effect)\b/],
  ];

  /** (kind, rule) — 'declaration' = the first real line named its track;
   *  'signature' = no declaration existed and the statements decided;
   *  '' = the document says nothing recognizable. */
  function explainKindDetection(dsl) {
    const lines = String(dsl || '').replace(/\r\n/g, '\n').split('\n');
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      const m = KIND_DECL.exec(line);
      return m ? { kind: DECL_TO_KIND[m[1]] || '', rule: 'declaration' } : { kind: '', rule: '' };
    }
    const scores = {};
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      for (const [kind, rx] of KIND_SIGNATURES) if (rx.test(line)) scores[kind] = (scores[kind] || 0) + 1;
    }
    const entries = Object.entries(scores);
    if (entries.length) {
      entries.sort((a, b) => (b[1] - a[1]) || (KIND_SIGNATURES.findIndex(s => s[0] === a[0]) - KIND_SIGNATURES.findIndex(s => s[0] === b[0])));
      return { kind: entries[0][0], rule: 'signature' };
    }
    return { kind: '', rule: '' };
  }
  function detectKindFromSource(dsl) { return explainKindDetection(dsl).kind; }
  function headCommitOf(p) {
    if (!p || !p.commits) return {};
    return p.commits.find(x => x.id === p.headCommitId) || p.commits[p.commits.length - 1] || {};
  }
  /** The track actually in force: an AUTO asset resolves through its source. */
  function resolvedTrack(p) {
    if (!p) return 'model';
    if (p.track !== 'auto') return p.track;
    return detectKindFromSource(headCommitOf(p).dsl || '') || 'model';
  }

  /* -------------------------------------------------------------------
   * THE MISMATCH WARNING (2026.12.6-6) - a warning, never a lock.
   * A pinned track that disagrees with what the head document declares is
   * the silent killer this round exposed: the structure compiled and
   * rendered, while every prompt kept carrying the model grammar. The
   * operator may be right and the system wrong, so nothing is blocked:
   * this returns the disagreement and every surface that shows it also
   * offers the one-click fix and the keep-anyway.
   * ------------------------------------------------------------------- */
  function trackMismatch(p) {
    if (!p || p.track === 'auto') return null;
    const det = explainKindDetection(headCommitOf(p).dsl || '');
    if (!det.kind || det.kind === p.track) return null;
    return { pinned: p.track, detected: det.kind, rule: det.rule };
  }
  async function setTrackOf(p, track, quiet) {
    const boot = await apiCall('/api/projects/track', {
      method: 'POST', body: JSON.stringify({ projectId: p.id, track }),
    });
    if (!quiet) {
      await afterMutation(boot, 'TRACK CHANGED',
        track === 'auto'
          ? `${p.name} now reads its track off the source — currently ${resolvedTrack(state.projects[p.id] || p)}`
          : `${p.name} pinned to ${TRACK_LABELS[track]}`);
    }
    return boot;
  }

