# FLORA PLAYBOOK — designing plants that read as plants

This playbook teaches the flora workflow: how to DESIGN a plant before
writing its source, and how to judge the result. It exists because the old
pipeline compiled trees as buildings (structure track) or box props (model
track) and nobody noticed until the name was hidden.

## 0. THE RULE THAT GATES EVERYTHING

**Every tree gets a design plan before source generation.** The plan is the
author's thinking made checkable — ten points, written out (as `note` lines
in the source header or in the chat reply), before the first `flora`
statement. A source without a plan is returned for a plan, not compiled.

## 1. THE TEN-POINT DESIGN PLAN

1. **Species identity** — what plant is this, and what one silhouette
   feature makes it recognizable at thumbnail size? (wind-bent conifer,
   stilt-rooted mangrove, mushroom cluster, kelp column…)
2. **Root configuration** — buttress, stilt, flare or taproot; how many
   roots; how deep they embed into the terrain (`embed=`).
3. **Main trunk path** — the control points of the path, the lean/curve
   story, and how the radius changes (`radius`, `taper`).
4. **Major branch junctions** — where each branch leaves the trunk (`at=`),
   in which direction, and how long.
5. **Canopy clusters** — where every lobe sits and why: **lobes live at the
   branch tips** (foliage grows where the branches carry it), with sizes
   and densities that make the crown asymmetric.
6. **Secondary vegetation** — moss, vines, fungal shelves, needle tufts,
   hanging fronds, biolum accents — and which host part each rides on.
7. **Negative space** — the deliberate openings: light gaps between crown
   lobes, the open water under a mangrove's stilts, the passage through a
   banyan's aerial roots.
8. **Material distribution** — which aliases cover bark, inner wood, foliage
   deep and light, moss, glow.
9. **Intentional floats** — anything disconnected MUST be declared with a
   reason (`float ... reason="..."`), or it is an error.
10. **Gameplay-related visual features** — the glow that marks a safe camp,
    the lean that points to water, the climbable branch.

## 2. THINK IN BIOLOGY, NOT CONSTRUCTION

- A trunk is not a column: it swells at the base, leans where wind pushed
  it, and its radius falls along its length. Use `wobble` and `lobes`.
- Branches do not intersect a trunk — they GROW OUT of it: `on=<trunk>
  at=<fraction>` puts the junction ON the trunk's axis; the tube is
  continuous, no gap, no visible seam.
- Canopy is not a platform stack: 3–6 overlapping lobes of different radii
  and densities, centres at the branch tips, deeper lobes darker.
- Roots are not a skirt: `style buttress` widens toward the ground;
  `style stilt` arches out and down from high on the trunk; `embed` sinks
  them into the terrain so the tree never stands on invisible feet.
- Avoid architectural vocabulary in briefs for flora (floor, slab, girder,
  tower) unless the design is deliberately artificial.

## 3. WORKFLOW (per asset)

1. **Plan** — the ten points, in the reply before any source.
2. **Write the source** — `flora` header with a generous size (a tree that
   clips its own crown is an out-of-bounds error, by design: raise `size=`
   or pull the part in).
3. **Dry-run before costing a round**: `python3 checks/self_check_source.py
   <reply>` — it compiles, prints the verdicts and an ASCII side footprint.
4. **Fix every geometry error** (floating, junction misses, gaps) — they
   block READY; warnings are review items.
5. **Render all six views**: `python3 florabridge.py preview <file> -o dir/`
6. **Judge against the rubric below.** Only then file the asset.

## 4. THE FLORA QUALITY RUBRIC

| Criterion | Acceptance requirement |
|---|---|
| Tree recognition | Clearly reads as a tree in a small thumbnail |
| Trunk | Continuous and visually dominant where appropriate |
| Roots | Visibly connect to the trunk and ground |
| Branches | Emerge naturally from trunk or major branches |
| Canopy | Three-dimensional, organic and species-appropriate |
| Connectivity | No unintended disconnected geometry |
| Negative space | Deliberate openings rather than accidental gaps |
| Materials | Reinforce the tree's form and biological identity |
| Species identity | Distinguishable from the other tree families |
| Growth progression | S, M, L and XL stages share recognizable design language |

Hard rejections, name hidden or not: it reads as a building, gazebo, tower,
scaffold, or a pile of disconnected blocks; the silhouette is a rectangle;
the crown floats; the roots are a skirt of cubes.

## 5. GROWTH STAGES

Keep one design language per species across sizes: same lean direction,
same root style, same crown asymmetry, same material set; scale radius and
lobes, not the character. Name stages `tree_<species>_s/m/l/xl`.

## 6. THE PROMPT TEMPLATE (paste into the AI round)

```
ROLE: you are a botanical technical artist for the flora track.
READ: FLORA_SYNTAX_REFERENCE.md (grammar, params, connectivity rules) and
      FLORA_PLAYBOOK.md (this file).
TASK: design <asset name> (<species>, stage <s|m|l|xl>).
STEP 1 - write the ten-point design plan (species, roots, trunk path,
         junctions, canopy clusters, secondary vegetation, negative space,
         materials, floats, gameplay features).
STEP 2 - write the full flora source document in one fenced block.
STEP 3 - run: python3 checks/self_check_source.py <your reply>
         and fix every syntax/geometry error before answering.
CONTRACT: one fenced flora document; notes carry the plan; every float is
          declared with reason="..."; no compile without PASS on syntax AND
          geometry; sizes follow 16 px = 1 m.
```

## 7. WORKED EXAMPLES (all verified PASS/PASS by the real compiler)

- **FLORA_SYNTAX_REFERENCE.md** carries a complete worked example
  (`tree_manual_example`) covering every part type: trunk, root, branch,
  canopy (with `at2=`), moss, shelf, needles, frond, vine, a declared
  float, and material placement. It was compiled before it was pasted.
- **The four XL titans** (2026.12.19, the nature R&D round) demonstrated
  the playbook at monument scale — 24-31 m trees, 22-35 parts each, all
  syntax PASS + geometry PASS:
  `tree_sluice_cedar_xl` (S1: wind-bent pyramid cedar, buttress + knee
  ring, spray sets), `tree_abyssal_mangrove_xl` (S2: S-curved trunk on
  stilt arches over open water, biolum frond veils, declared spore
  motes), `tree_conduit_strangler_xl` (S3: a RING of fig stems around a
  hollow court with a snapped deadwood core, a glowing sap column grown
  up the bark, rust brackets, a declared conduit shard), and
  `tree_rift_helix_banyan_xl` (S4: rift-torsioned helical trunk, a
  spiral skirt of staggered aerial-root rings, ember-gold dome, drifting
  aether lamps and ember motes — both declared floats).
  **RETIRED AS ASSETS (2026.12.19-2):** the block-form tree correction
  re-authored all four as STRUCTURE-track documents (the canon routes
  every `_m/_l/_xl` tree to block cells — see
  `docs/TREE_TRACK_ROUTING.md` and the RETIREMENT_NOTICE in their
  folder). They remain the FLORA track's XL engineering references; do
  not paste them under the landmark names.
- What they teach that the M prototypes could not: at XL scale the tube
  gap rule and the 4-angle surface sampling bite — see THE GAP RULE and
  the growth-canopy pattern in FLORA_SYNTAX_REFERENCE.md. The ten-point
  plan rides each titan's `note` lines; read one before designing your
  own XL. **The block-form successors** (2026.12.19-2,
  `download/round_2026_12_19_2_titans_blockform/`) carry the same force
  identities as countable cell offsets — read THOSE before designing any
  landmark tree.

> NOTE (v14): the flora prototype trees were moved OUT of this bundle at
> the operator's request - they are AI-generated review artefacts, not studio
> content. They now live beside the bundle in `flora_prototypes/`.
