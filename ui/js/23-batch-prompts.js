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
   *
   * The round trip itself used to be N calls - one /api/prompt per asset,
   * pasted together in the browser. Twenty assets meant twenty round
   * trips and a glued string the clipboard regularly refused.
   * /api/prompt/many compiles the whole set in ONE request and returns
   * the joined text; the copy goes through copyTextRobust, which falls
   * back to a .txt download when a clipboard says no to a big string.
   * =================================================================== */
  async function offerBatchPrompts(ids) {
    const ok = await askConfirm({
      title: `${ids.length} PROMPTS READY`,
      body: `Copy all ${ids.length} prompts now? Each comes with a header naming its asset, `
          + `so you can paste the lot into one chat or split them up. `
          + `They compile in one server round trip.`,
      confirmLabel: 'COPY ALL',
    });
    if (!ok) return;
    await copyBatchPrompts(ids);
  }

  async function copyBatchPrompts(ids) {
    try {
      const r = await withBusy(`BUILDING ${ids.length} PROMPTS…`, () => apiCall('/api/prompt/many', {
        method: 'POST',
        body: JSON.stringify({ projectIds: ids }),
      }));
      if (!r || !r.prompt || !r.built) {
        toast('NOTHING TO COPY', 'No prompts came back.', 'warn');
        return;
      }
      const how = await copyTextRobust(r.prompt);
      copyResultToast(how, 'ALL PROMPTS COPIED',
        `${r.built} prompt(s) · ${r.length.toLocaleString()} chars · one round trip`);
    } catch (err) { toast('COPY FAILED', err.message, 'err'); }
  }

