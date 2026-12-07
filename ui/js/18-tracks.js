/* =====================================================================
 * DesignBridge Studio - 18-tracks.js
 * TRACK - AUTO, and switching an asset's track after the fact.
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
   * ===================================================================== */
  const TRACK_LABELS = { model: 'VOXEL MODEL', prop: 'CAD PROP', texture: 'TEXTURE', structure: 'STRUCTURE', sfx: 'SOUND BANK', vfx: 'VFX BANK', auto: 'AUTO' };
  const TRACK_ICONS = { model: 'view_in_ar', prop: 'precision_manufacturing', texture: 'texture', structure: 'domain', flora: 'park', sfx: 'graphic_eq', vfx: 'flare', auto: 'auto_awesome' };
  // The prop grammar opens with `design`, not `prop`, and the sfx track
  // declares itself `soundbank` while the vfx track declares itself
  // `vfxbank` - so the first keyword of a document maps to a track rather
  // than being one.
  const KIND_DECL = /^(model|prop|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx)\b/;
  const DECL_TO_KIND = { model: 'model', prop: 'prop', texture: 'texture', design: 'prop', structure: 'structure', flora: 'flora', soundbank: 'sfx', sfx: 'sfx', vfxbank: 'vfx', vfx: 'vfx' };

  function detectKindFromSource(dsl) {
    for (const raw of String(dsl || '').split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      const m = KIND_DECL.exec(line);
      return m ? (DECL_TO_KIND[m[1]] || '') : '';
    }
    return '';
  }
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

