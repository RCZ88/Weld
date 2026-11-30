/* =====================================================================
 * DesignBridge Studio - 23-batch-prompts.js
 * BATCH PROMPTS - copy several asset prompts at once.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * BATCH PROMPTS
   * A batch of briefs leaves you with N assets each needing its own prompt,
   * and fetching them one at a time by clicking through the list was the
   * slow part of the whole flow. This builds all of them in one go, each
   * under a header saying which asset it belongs to.
   * ===================================================================== */
  async function offerBatchPrompts(ids) {
    const ok = await askConfirm({
      title: `${ids.length} PROMPTS READY`,
      body: `Copy all ${ids.length} prompts now? Each comes with a header naming its asset, `
          + `so you can paste the lot into one chat or split them up.`,
      confirmLabel: 'COPY ALL',
    });
    if (!ok) return;
    await copyBatchPrompts(ids);
  }

  async function copyBatchPrompts(ids) {
    try {
      const parts = await withBusy(`BUILDING ${ids.length} PROMPTS…`, async () => {
        const out = [];
        for (let i = 0; i < ids.length; i++) {
          const p = state.projects[ids[i]];
          if (!p) continue;
          const r = await apiCall('/api/prompt', {
            method: 'POST',
            body: JSON.stringify({
              projectId: p.id, kind: resolvedTrack(p),
              instruction: p.brief || p.lastInstruction || '',
              style: activeStyle(),
              styleLock: (state.lockResolved && state.lockResolved.text) || state.settings.styleLock || '',
              styleLockOn: true,
              textures: state.textures || [],
            }),
          });
          out.push(`${'='.repeat(70)}\n`
            + `ASSET ${i + 1} OF ${ids.length}:  ${p.name}   [${resolvedTrack(p)}]\n`
            + `${'='.repeat(70)}\n\n${r.prompt || ''}`);
        }
        return out;
      }, `${ids.length} assets`);
      if (!parts.length) { toast('NOTHING TO COPY', 'No prompts came back.', 'warn'); return; }
      const text = parts.join('\n\n\n');
      await navigator.clipboard.writeText(text);
      toast('ALL PROMPTS COPIED',
        `${parts.length} prompt(s) · ${text.length.toLocaleString()} chars`, 'ok');
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

