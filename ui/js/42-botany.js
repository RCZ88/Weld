/* =====================================================================
 * DesignBridge Studio - 42-botany.js
 * THE BOTANICAL MODE - a species profile, compiled to a structure.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * BOTANICAL MODE (2026.12.6-6)
   * The operator round's P1, biggest geometry win for the nature
   * pipeline. Trees were authored as raw cell fills and every round
   * rediscovered that grid adjacency is not contact - the mangrove came
   * back as nineteen floating components. This card goes the other way:
   * a HIGH-LEVEL species profile (trunk, roots, branches, canopy,
   * environment) that the studio expands into a structure document whose
   * every cell is face-connected BY CONSTRUCTION, then compiles with the
   * real compiler and the real topology validator.
   *
   * The FAMILY button is the tree family generator: one profile, the
   * S/M/L/XL set, non-linear morphology (XL grows more roots, +1 branch
   * level, a different canopy architecture - never "M x 2"), every
   * variant compiled and judged in one table.
   * ===================================================================== */
  const BOTANY_SAMPLE = `species abyssal_mangrove seed=3302
palette bark abyssal_chitin color=#2B383E
palette leaf_a abyssal_kelp color=#1CE8FF light=6
palette leaf_b abyssal_kelp color=#1ED4B8 light=6
trunk height=7 base=1.2 top=0.5 lean=(0,0) flare=0.6
roots count=3 style=stilt spread=3 depth=1
branches whorls=2 levels=1 length=3 taper=0.5 lift=0.4
canopy clusters=5 radius=2 droop=1 density=0.7
environment current=(1,0) strength=0.6 water_depth=1 substrate=mud light=6
ground_extend=3`;

  function botanySpecText() {
    const ta = document.getElementById('botany-spec');
    return ta ? ta.value.trim() : '';
  }

  function renderBotanyCard() {
    const card = document.getElementById('botany-card');
    if (!card) return;
    const p = getActiveProject();
    const show = !!p && resolvedTrack(p) === 'structure';
    card.classList.toggle('hidden', !show);
    card.classList.toggle('flex', show);
    if (!show) return;
    const ta = document.getElementById('botany-spec');
    if (ta && !ta.value.trim()) ta.value = BOTANY_SAMPLE;
    document.getElementById('botany-variant').value =
      document.getElementById('botany-variant').value || 'M';
  }

  /** GENERATE - expand the spec and compile it into THIS asset, through
   *  the same door a pasted AI reply uses: the real compiler, the real
   *  commit, the real report. No shortcut, no fake PASS. */
  async function botanyGenerate() {
    const p = getActiveProject();
    const spec = botanySpecText();
    if (!p || !requireServer()) return;
    if (!spec) { toast('EMPTY SPEC', 'Write a species profile first - the sample is one edit away.', 'warn'); return; }
    const variant = document.getElementById('botany-variant').value || 'M';
    try {
      const r = await apiCall('/api/botany/preview', {
        method: 'POST', body: JSON.stringify({ spec, variant }),
      });
      if (!r.ok) { toast('SPEC REJECTED', r.error || 'The spec does not parse.', 'err'); return; }
      // The generated document goes through the standard cassette + compile
      // door, so the commit rail, the report tab and the errors badge all
      // behave exactly as they do for an AI-authored round.
      document.getElementById('ai-cassette-input').value = r.dsl;
      switchRightTab('workbench');
      await compileAndCommit(r.dsl, `Botanical mode - ${r.name} (${r.cells} cells)`);
    } catch (err) { toast('BOTANY FAILED', err.message, 'err'); }
  }

  /** FAMILY - the S/M/L/XL set as separate assets, each compiled for
   *  real, with the family verdict in one toast. Non-linear morphology:
   *  the generator grows XL differently, it does not scale M. */
  async function botanyFamily() {
    const spec = botanySpecText();
    if (!requireServer()) return;
    if (!spec) { toast('EMPTY SPEC', 'Write a species profile first.', 'warn'); return; }
    const p = getActiveProject();
    const folder = p ? (p.folder || '') : '';
    try {
      busyOn('GROWING THE FAMILY…', 'S / M / L / XL, each compiled for real');
      const r = await apiCall('/api/botany/family', {
        method: 'POST', body: JSON.stringify({ spec }),
      });
      if (!r.ok) { toast('SPEC REJECTED', r.error || 'The spec does not parse.', 'err'); busyOff(); return; }
      let made = 0, passed = 0;
      let i = 0;
      for (const v of r.family) {
        i++;
        busyProgress(i - 1, r.family.length, `filing ${v.name || v.variant}`);
        if (!v.dsl) continue;
        const boot = await apiCall('/api/projects', {
          method: 'POST', body: JSON.stringify({
            name: v.name, track: 'structure',
            brief: `Botanical family variant ${v.variant}`, folder,
          }),
        });
        const np = (boot.created && boot.created[0]) || v.name;
        await apiCall('/api/compile', {
          method: 'POST', body: JSON.stringify({
            projectId: np, rawAiResponse: v.dsl,
            note: `Family round - ${v.name} (${v.cells} cells)`,
            mode: 'new_take', geometryGate: false,
          }),
        });
        made++;
        if (v.status === 'PASS') passed++;
      }
      busyProgress(r.family.length, r.family.length);
      const boot = await apiCall('/api/bootstrap', { method: 'GET' });
      await applyBootstrapState(boot);
      renderAll(); await rebuildStage();
      const line = r.summary || `${passed}/${r.family.length} variants pass topology`;
      toast(r.allPass ? 'FAMILY COMPILED' : 'FAMILY FILED - SEE THE REPORTS',
        `${made} variant(s) filed in ${folder ? folder + '/' : 'the library'} - ${line}. ` +
        (r.allPass ? 'Every variant is connected by construction.'
                   : 'The failing variants carry the full diagnostics in their reports.'),
        r.allPass ? 'ok' : 'warn');
    } catch (err) { toast('FAMILY FAILED', err.message, 'err'); }
    finally { busyOff(); }
  }

  /** The AI door: ask a text model to WRITE or ADJUST a species profile.
   *  Sets the round up as a structure new-take with the botany grammar
   *  attached - the model authors the SPEC, not raw cell fills. */
  async function botanyPrompt() {
    const spec = botanySpecText();
    state.activeMode = 'new_take';
    syncSettings({ activeMode: 'new_take' });
    state.lastInstruction = (spec
      ? `Write an improved BOTANY SPEC for this species. Keep what works, change what the brief asks. Current spec:\n\n${spec}`
      : 'Write a BOTANY SPEC (a species profile) for the tree described in this brief.')
      + (state.lastInstruction ? `\n\nExtra direction: ${state.lastInstruction}` : '');
    state.botanyAsk = true;
    const instEl = document.getElementById('operator-instruction');
    if (instEl) instEl.value = state.lastInstruction;
    renderAll();
    await refreshPromptPreview();
    state.botanyAsk = false;
    document.getElementById('prompt-peek-well').classList.remove('hidden');
    document.getElementById('dsl-toggle-label').textContent = 'HIDE PROMPT';
    toast('BOTANY PROMPT READY', 'The spec grammar is attached - the model writes a species profile, not cell fills.', 'ok');
  }

  function wireBotanyCard() {
    const gen = document.getElementById('botany-generate-btn');
    const fam = document.getElementById('botany-family-btn');
    const ask = document.getElementById('botany-ask-btn');
    const sample = document.getElementById('botany-sample-btn');
    if (gen) gen.onclick = botanyGenerate;
    if (fam) fam.onclick = botanyFamily;
    if (ask) ask.onclick = botanyPrompt;
    if (sample) sample.onclick = () => {
      document.getElementById('botany-spec').value = BOTANY_SAMPLE;
      toast('SAMPLE LOADED', 'The abyssal mangrove profile - edit the numbers, or GENERATE as is.', 'ok');
    };
  }

  // The card's buttons exist in the static markup; buildSetupGroups MOVES
  // the card (listeners intact), so wiring once at load is enough.
  wireBotanyCard();
