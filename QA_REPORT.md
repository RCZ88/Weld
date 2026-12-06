# QA REPORT — flora pipeline prototypes and geometry system

Date: 2026-12-4 · Everything below was produced by running the code in this
bundle; no claim is based on a compile alone.

## 0a. QA log — 2026.12.5-4 (the frozen stylesheet round)

| suite | command | result |
|---|---|---|
| this build's e2e | `python3 checks/e2e_test_2026.12.5-4.py 8770` | **17 passed, 0 failed** |
| full regression floor | `python3 checks/verify_all.py 8770` (live server) | **40 passed, 0 failed** |
| e2e 2026.12.5-2 (re-run) | `python3 checks/e2e_test_2026.12.5-2.py 8770` | **41 passed, 0 failed** |
| e2e 2026.12.5-3 (re-run) | `python3 checks/e2e_test_2026.12.5-3.py 8770` | **32 passed, 0 failed** |
| geometry regressions | `python3 checks/test_geometry.py` | **35 passed, 0 failed** |
| model primitives | `python3 checks/test_model_prims.py` | **ALL PASS** |
| prompt ops | `python3 checks/verify_prompt_ops.py` | **ALL OPS TESTS PASSED** |
| offline-sheet coverage | `python3 tools/patch_tailwind_fallback.py --check` | **exit 0** |
| js syntax sweep | `node --check` on every touched file | OK |
| py compile sweep | `py_compile` on every touched module | OK |

The bug this round was found by MEASUREMENT, not by eye: the header
overflowed by 82px because `min-w-[130px]`/`max-w-[480px]` had been
generated with the nonexistent CSS properties `min-w:`/`max-w:`, and the
`min-[1300px]:` responsive ladder was missing from the offline stylesheet
entirely — the studio always serves that frozen sheet (the CDN swap is
unconditional whenever the file exists), so every arbitrary utility
added after the sheet was compiled silently rendered unstyled. The patch
tool was rewritten (correct properties, full grammar, `!` variants,
stacked variants, media variants, true idempotence, `--check` gate) and
112 utilities regenerated. Browser-driven verification on the fixed
sheet: a clipping-aware overlap scan over every visible interactive
element — **85 elements, 0 overlaps at 1280/1366/1920/2560**; the search
bar 130/151/240/480px across those widths; the tabs bar re-homed INSIDE
the bottom dock (the old fixed corner sat on the export keys) with the
anim cluster degrading first and a scrollable chip row; the slab header
on one line with the full title fitting at a 452px slab; the ortho strip
header wrapping to two rows instead of jamming its chips; vision-model
reviews of the 1366px screenshot before and after, with every remaining
note from the "before" review fixed and re-measured. Feature surfaces
re-verified live on the fixed sheet: the 13-item batch menu, CUSTOM EDIT
(typed instruction riding the 8,388-char prompt), the WHAT-WILL-APPLY
card (lock ladder + 2 required animations + scoped defaults), the 6
per-section settings AI chips + the master prompt row, and the clip
picker (in-viewport, per-clip stats, hover previews).

## 0. QA log — 2026.12.4-10 (the Plan Studio / settings / export-mapping round)

| suite | command | result |
|---|---|---|
| this build's verifier | `python3 checks/verify_v30.py` | **27 passed, 0 failed** |
| full regression floor | `python3 checks/verify_all.py 8770` (live server) | **40 passed, 0 failed** |
| prompt ops | `python3 checks/verify_prompt_ops.py` | **ALL OPS TESTS PASSED** |
| model primitives | `python3 checks/test_model_prims.py` | **ALL PASS** |
| geometry regressions | `python3 checks/test_geometry.py` | **35 passed, 0 failed** |
| py compile sweep | `py_compile` on every touched module | OK |
| js syntax sweep | `node --check` on every touched file | OK |

Browser-driven against the running studio (agent-browser, zero page
errors): the top-bar AUTOMATE and SETTINGS buttons visible at 1720px; the
Plan Studio opens as ONE screen (no tab switch) with the prompt + COPY
PROMPT and the paste box + RUN IT on the same screen; with the prompt
deliberately emptied, GENERATE PLAN PROMPT — COPY built it on demand and
toasted "PLAN PROMPT COPIED — 17,502 chars" (the old "Pick the fields
first" refusal is gone); a pasted plan previewed live against the real
library ("1/2 found — missing: nope_missing"); the SETTINGS page opened
from the top bar with the engine & relay panel (RESET ALL WINDOWS intact),
the GLOBAL scope editor saved `model→json` + `texture→jpg` and the
resolved line confirmed it; the village folder right-click → "Style
palette for this folder…" → "Open this folder's settings" landed on the
settings page with the folder scope already selected; Escape closes both
pages. VLM-checked screenshots: no overlapping text; both columns scroll
inside their own bounds; the export mapping section fully visible when
scrolled. Two real bugs were found by this drive and fixed in the build:
the settings rail not painting when opened via the SETTINGS button
(listener captured the original `openSettings` at boot — replaced with a
MutationObserver on the modal's class list), and the plan-studio grid
growing past the card (missing `grid-template-rows: minmax(0,1fr)` cap,
which slid the last field rows under the footer).

## 1. Test results (all runnable)

| suite | command | result |
|---|---|---|
| geometry regressions (35) | `python3 checks/test_geometry.py` | **35 passed, 0 failed** |
| designbridge selftest | `python3 designbridge.py selftest` | **all good** (11 solids, 9 bad designs rejected, 200 outlines tessellated) |
| florabridge selftest | `python3 florabridge.py selftest` | **PASS** (2 860 tris, OOB branch correctly reported) |
| studio routing | compile_bridge flora/structure dispatch | flora → `kind=flora` with verdicts; structure unchanged |
| prototype checks | `florabridge.py check <src>` | both PASS syntax AND geometry (below) |

## 2. Prototype 1 — tree_sluice_cedar_m

**Compilation** PASS · **Structural correctness** PASS · **Visual** below.

```
FLORA tree_sluice_cedar_m  32x48x32px  = 2.00x3.00x2.00 m  seed=11
parts: 8 (trunk, 6 buttress roots, 4 branches, canopy, moss)  triangles: 4540
VERDICTS: syntax PASS · geometry PASS
OK: 1 connected component; every non-float part reaches the ground by real
    surface contact.
```

- wind-bent trunk: continuous swept tube, lean +X, radius 3.0 → 1.26, wobble + lobes;
- roots: 6 buttress roots, thickened toward the ground, embedded 1.6 px below y=0;
- canopy: 6 lobes centred ON the branch tips (checked numerically before authoring), asymmetric, darker with depth;
- moss rides the trunk flank at 30 % height — connected through trunk surface samples;
- views: front / rear / side / three-quarter / silhouette / diagnostic in
  `(moved) flora_prototypes/previews/` — the silhouette reads unmistakably as a tree;
  exports in `(moved) flora_prototypes/exports/` (STL/OBJ/strata JSON).

**Visual verdict:** accepts. The trunk reads dominant, the root flare is
visible from the front, negative space between lobes is deliberate, and the
lean gives the species its identity. Retained for the growth-stage family.

## 3. Prototype 2 — tree_abyssal_mangrove_m

**Compilation** PASS · **Structural correctness** PASS · **Visual** below.

```
FLORA tree_abyssal_mangrove_m  36x52x36px  = 2.25x3.25x2.25 m  seed=21
parts: 12 (trunk, 8 stilt roots, 4 branches, canopy, 3 frond sets, shelf,
        float spore_motes)  triangles: 5928
VERDICTS: syntax PASS · geometry PASS
```

- S-curved trunk through 5 control points, taper 0.45;
- 8 stilt roots arcing from 30 % up the trunk to embedded feet — the open
  stilt zone reads clearly in silhouette (the negative-space goal);
- hanging fronds at two heights + biolum frond veil + fungal shelf at the base;
- declared float `spore_motes` with its reason ("the rift draft lifts glowing
  spores…") — validation passes it AND warns nothing, because the reason is
  present;
- distinct silhouette from the Cedar (taller, thinner, arched base) — the
  system does not reproduce one shape.

**Visual verdict:** accepts with one note: the crown is slightly sparse from
direct front view; acceptable for a mangrove (light through gaps), revisit
when the family grows.

## 4. The three verdict layers, separated as required

| layer | where it lives | blocks READY? |
|---|---|---|
| **Compilation** (syntax) | `doc.errors` per compiler; `verdicts.syntax` | yes |
| **Structural correctness** (geometry) | `verdicts.geometry` — contact graph, ground path, bounds, junctions | **yes** (was: warnings sailed past) |
| **Visual quality** | the six rendered views + the §5 rubric; `verdicts.visual` stays `review` | human/AI review, never auto-pass |

## 5. Rubric scoring of the two prototypes

| criterion | sluice_cedar_m | abyssal_mangrove_m |
|---|---|---|
| Tree recognition | yes — thumbnail silhouette | yes |
| Trunk | continuous, dominant, tapered | continuous, S-curve, tapered |
| Roots | 6 buttress, embedded, connected | 8 stilts, arched, embedded, connected |
| Branches | junctions on the trunk axis, sub-forks | junctions on the trunk axis |
| Canopy | lobes at branch tips, asymmetric | lobes at branch tips, sparse by intent |
| Connectivity | 1 component | 1 component + 1 declared float |
| Negative space | gaps between sprays | open stilt zone + crown gaps |
| Materials | bark/needle/deep/moss | bark/frond/deep/biolum/fungus |
| Species identity | lean + buttress vs mangrove's stilts + S-curve | distinct |
| Growth progression | base language set for the family | ditto |

## 6. Units audit

16 px = 1 m everywhere: flora reports print both (`32x48x32px = 2.00x3.00x2.00
m`), exports carry `px_per_m`, the playbooks and the studio prompt state the
same number, and `checks/test_geometry.py` asserts 24 px = 1.5 m (not 3 m).

## 7. Known limits (honest)

- The runtime library's 24 existing tree documents were not in this bundle;
  regenerating them happens in the user's studio with the shipped prompts,
  playbook and self-checks. The two prototypes here demonstrate the pipeline
  end to end.
- Foliage is mesh-based (watertight lobes), not per-leaf cards: silhouettes
  are correct and cheap; extreme close-ups will want a texture-side pass.
- The diagnostic view colours one component per palette entry; a tree with
  more than six components cycles colours.
- structurebridge's contact sampling is 5×5 per face: contacts narrower than
  ~20 % of a face are treated as kisses (documented in the code; this is the
  required "no mere edge contact" rule, applied at a fixed resolution).

> NOTE (v14): the flora prototype trees were moved OUT of this bundle at the
> operator's request - they are AI-generated review artefacts, not studio
> content. They now live beside the bundle in `flora_prototypes/`.
