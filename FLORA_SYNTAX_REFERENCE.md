# FLORA SYNTAX REFERENCE — the organic track (florabridge.py v0.1)

The flora track compiles **plants**: trunks, roots, branches, foliage,
vines, moss, fungal shelves, hanging fronds and declared floating growth.
It is text-only, stdlib-only, and ships real triangle meshes — not grid
cells, not scattered cubes.

```
python3 florabridge.py check   <file.flora>          # verdicts + diagnostics
python3 florabridge.py preview <file.flora> -o DIR/   # 6 PNG views
python3 florabridge.py build   <file.flora> -o DIR/   # STL + OBJ + strata JSON
python3 checks/test_geometry.py                       # regression suite
python3 checks/self_check_source.py <reply>           # dry-run before a round
```

## UNITS (authoritative)

**16 model pixels = 1 metre.** A `size=(24,32,24)` grid is
1.5 × 2.0 × 1.5 m. Every report header prints both. +Y is up, the ground is
y=0, the origin sits at the base centre of the declared volume.

## DOCUMENT SHAPE

```
flora <name> size=(W,H,D) seed=N
material <alias> <texture> color=#hex

trunk <id>
  path (x,y,z) (x,y,z) ...        # 2+ control points, in order
  radius R taper F                # end radius = R * F
  lobes N                         # cross-section lobes (organic silhouette)
  wobble F                        # centre drift, bark-like
  bend smooth|straight            # catmull-rom vs polyline
  steps N                         # samples per section
  segments N                      # ring vertices

root <id> count=N
  on=<part id> at=F               # fraction up the host's axis
  reach R drop D embed E          # spread, downward reach, terrain sink
  style buttress|stilt|flare
  radius R thickening F           # F>0 widens toward the ground

branch <id>
  on=<part id> at=F direction=(dx,dy,dz) length L
  radius R taper F curve C        # C lifts the tip upward
  sub N                           # N forks along this branch

canopy <id>
  on=<part id> at2=F offset=(dx,dy,dz)
  lobe r=(rx,ry,rz) at=(dx,dy,dz) density=F noise=F material=<alias>
  ...                             # one lobe line each; 3+ for an asymmetric crown

moss <id> / vine <id> / shelf <id> / needles <id> / frond <id>
  on=<part id> at=F
  ...                             # coverage/r, length/sway, r/stack, every/r, count/length
  material=<alias>

float <id> reason="why this separation is intentional"
  at=(x,y,z)
  lobe r=(...) at=(0,0,0) density=F

note "author intent - printed in the report"
```

Grammar rules:

- **params are `key=value`; bare `key value` also parses** (`radius 2.2` and
  `radius=2.2` are the same).
- **`path` lines** collect their tuples in order; **`lobe` lines** are their
  own dicts, so a lobe's `at=` can never collide with the part's anchor.
- **`on=` names the host part**, `at=` (or `at2=` for canopy) is the fraction
  along that part's axis. A branch or canopy on an unknown part is a syntax
  error that names the id.
- Comments start with `#` or `//`.

## HOW GEOMETRY IS BUILT

- **Tubes**: every trunk/root/branch/frond/vine is ONE swept surface —
  parallel-transported rings bridged quad by quad, so consecutive sections
  never leave a seam. `lobes` dents the cross-section; `wobble` drifts ring
  centres with 3D fbm noise; `thickening` widens toward the path end
  (buttress roots).
- **Foliage**: canopy lobes are noise-displaced ellipsoids — watertight
  blobs, shaded darker as they sit deeper in the crown. Negative space comes
  from WHERE lobes sit (open pockets between them), never from scattering
  cubes.
- **Materials**: declare aliases once; parts reference them with
  `material=<alias>`. Each part falls back to a per-kind default colour.

## CONNECTIVITY RULES (geometry-aware)

Two parts are connected when their sampled surface geometry comes within
**1.4 px** (`CONTACT_TOL`). Foliage lobes are sampled on their true surface
plus centre and mid-shell, so a branch tip buried in foliage is a genuine
volume overlap, and a branch that stops 4 px short of its crown is a real
gap. An edge or corner kiss does not sample and is not a connection.

The validator reports:

- **connected components** over all sampled surfaces;
- **unintended gaps** along one tube (station-to-station);
- **junction misses** — a branch whose start is not on its host
  (`junction does not touch` + the distance);
- **ground anchoring** — every component must reach y ≤ 0.6 or be declared;
- **out-of-bounds samples** — always an error naming the coordinate; roots
  may go below y=0 only through `embed=`;
- **floats** — accidental floating geometry is an error; a declared float
  needs a `reason="..."` (a declared float without a reason warns).

## VERDICTS (three separate judgements)

Every compile ends with:

```
VERDICTS
  syntax   PASS | FAIL      # the document parsed and every statement resolved
  geometry PASS | WARN | FAIL   # connectivity, gaps, ground, bounds
  visual   review           # never a compile verdict - the previews decide
```

A geometry FAIL blocks READY exactly like a syntax error. Do not merge the
three; a document that parses but floats is not "mostly fine".

## EXPORTS

- `build` writes `<name>.stl` (binary), `<name>.obj`, and
  `<name>.json` (`strata.flora.v1`: sizes in px and metres, materials, parts
  with their real params, float reasons, notes, verdicts).
- `preview` writes six views: front, rear, side, three-quarter, silhouette
  (flat dark on light), and a connectivity diagnostic (colour per component;
  accidental floats render red).

## DESIGNING FOR THE RUBRIC

See FLORA_PLAYBOOK.md for the botanical workflow — the ten-point design
plan, species silhouette rules and the acceptance rubric. In short: write
the plan as notes, put lobes where branches END, keep the trunk readable in
silhouette, embed the roots, declare every float, and never accept a
compile where a tree should be.
