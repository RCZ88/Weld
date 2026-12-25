<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# THE FLORA ASK (PER-ASSET ROUND TRIP)

- **id**: `track-flora`  ·  **group**: ASSET GRAMMARS  ·  **kind**: per-asset
- **source**: `studio.guides FLORA_GRAMMAR (via prompt_manuals)`
- **size**: 5,376 chars · **state**: static reference
- The flora track's per-asset grammar - the same guides text the workbench teaches; the workbench bake adds the role, the scale anchors and the output contract around it at call time.

---

THE FLORA GRAMMAR - organic vegetation, not grid cells

  flora <name> size=(W,H,D) seed=<n>
      One per document, first line. Units are PIXELS: 16 px = 1 m.
      +Y is up, ground is y=0, origin at the base centre.

  material <alias> <texture_name> color="#RRGGBB"
      Declare every material before use; parts reference them by alias.
      QUOTE the hex - color="#3E7C4F", never color=#3E7C4F.

  trunk <id>
    path (x,y,z) (x,y,z) ...     2+ control points, in order
    radius R taper F             end radius = R * F
    lobes N                      cross-section lobes (organic silhouette)
    wobble F                     centre drift, bark-like
    bend smooth|straight         catmull vs first-to-last line (middle points
                                 are DISCARDED by straight)
    steps N segments N           station density (the gap-check lever), ring count
    material=<alias>

  root <id> count=N
    on=<part id> at=F            fraction up the host's axis
    reach R drop D embed E       spread, stilt dip, terrain sink
    style buttress|stilt|flare   flare paths are shorter than stilt paths
    radius R thickening F        F>0 widens along the path

  branch <id>
    on=<part id> at=F direction=(dx,dy,dz) length L
    radius R taper F curve C     C lifts the tip upward
    sub N                        N forks along this branch

  canopy <id>
    on=<part id> at2=F offset=(dx,dy,dz)
    lobe r=(rx,ry,rz) at=(dx,dy,dz) density=F noise=F
    ...                          one lobe line each; 3+ for an asymmetric crown

  THE ANCHOR SPELLING: canopy uses at2=, EVERY other part uses at=.
  The wrong spelling is ignored (and warns). A canopy's FIRST lobe should
  sit at=(0,0,0) so its centre is exactly on the host anchor - that is the
  guaranteed connection.

  moss <id>    on=<part> at=F coverage=0..1 r=<host bark radius there>
  vine <id>    on=<part> at=F length<=20 sway=<host surface radius> r=0.35
  shelf <id>   on=<part> at=F r=<host radius / 0.8> stack=N
  needles <id> on=<part> at=F every=N r=R
  frond <id>   on=<part> at=F count=N length<=12
      All five also take material=<alias> on their HEADER line only.

  float <id> reason="why this separation is intentional"
    at=(x,y,z)                   absolute position (or offset= from centre)
    lobe r=(...) at=(0,0,0) density=F

  note "author intent - printed in the report"

XL SCALE (the caps that actually bite): branch length <~ 20*radius*taper+13;
root reach shrinks with anchor height (anchor stilts low, or use flare);
vines only work on thin limbs (sway <= ~4); fronds <= 12; raise trunk steps
with path length. On a fat trunk (radius > ~5) moss/shelf/vine rings stop
connecting - grow bark features as a canopy whose first lobe is a small
toucher at=(0,0,0) followed by the feature lobes (the growth-canopy
pattern, guaranteed by a shared point).

CONNECTIVITY IS SAMPLED GEOMETRY: two parts connect when their surfaces
come within 1.4 px. A branch tip buried in foliage is a real overlap; a
4 px gap is a junction miss the report names with the distance. Every
component must reach y<=0.6 or be DECLARED as a float with a reason.

TREES ARE FLORA AT ANY SIZE. Never route a tree to the structure track
because it is big; and never write box/bone statements here - this is a
different grammar from the model track, and the two do not mix.


THE BOTANY SPEC - a species profile, compiled to a structure

  species <name> variant=S|M|L|XL seed=<n>
      One per document, first line. The variant picks the size class;
      scaling is NOT proportional - XL grows more roots, +1 branch level
      and a different canopy architecture than M, not M doubled.

  palette  <alias> <texture_name> color=#RRGGBB [light=0..15]
      Declared once per species; every variant inherits the palette.

  trunk    height=<cells> base=<cells> top=<cells> lean=(dx,dz) flare=<0..1>
      base/top are radii in cells; flare widens the foot (root flare).

  roots    count=<n> style=stilt|buttress|flare spread=<cells> depth=<cells>
      Stilts raise the tree (water depth); buttresses widen it.

  branches whorls=<n> levels=<n> length=<cells> taper=<0..1> lift=<0..1>
      whorls are rings around the trunk; levels are forks per branch.

  canopy   clusters=<n> radius=<cells> droop=<cells> density=<0..1>
      Volumetric hanging foliage masses, distinct per cluster - never one
      flat platform. density sets the shell thickness (slab/plate forms).

  environment current=(dx,dz) strength=<0..1> water_depth=<cells>
            substrate=rock|mud|sand light=0..15
      Deterministic GROWTH DEFORMATION, applied once at generation time -
      never runtime animation. current bends branches and drags the
      canopy; water_depth raises stilt roots; substrate picks the root
      style when the profile does not; light sets foliage emission.

  ground_extend=<n>
      The placement contract, passed through to the structure header.

WHAT THE COMPILER DOES WITH IT: the studio expands the spec into a
structure document (column trunks with taper, stilt/buttress root paths
of face-connected cells, branch arms of girders/slopes that TOUCH their
parent, distinct foliage shells of slab_half/plate_quarter) and compiles
it with the real structure compiler, so the tree is native block geometry
with a real connectivity report - never a silent change of representation.
