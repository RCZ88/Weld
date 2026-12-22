# FLORA SYNTAX REFERENCE — the organic track (florabridge.py v0.1)

The flora track compiles **plants**: trunks, roots, branches, foliage,
vines, moss, fungal shelves, hanging fronds and declared floating growth.
It is text-only, stdlib-only, and ships real triangle meshes — not grid
cells, not scattered cubes.

```
python3 florabridge.py check   <file.flora>          # verdicts + diagnostics
python3 florabridge.py preview <file.flora> -o DIR/   # 6 PNG views
python3 florabridge.py build   <file.flora> -o DIR/   # STL + OBJ + strata JSON
python3 florabridge.py selftest                       # built-in regression
python3 checks/test_geometry.py                       # regression suite
python3 checks/self_check_source.py <reply>           # dry-run before a round
```

**Exit codes:** `check` exits 1 only for SYNTAX errors. A geometry FAIL
still exits 0 on the CLI — parse the VERDICTS block, not the exit code.
The STUDIO gate is stricter: READY needs 0 syntax errors AND 0 geometry
errors.

## UNITS (authoritative)

**16 model pixels = 1 metre.** A `size=(24,32,24)` grid is
1.5 × 2.0 × 1.5 m. Every report header prints both. +Y is up, the ground is
y=0, the origin sits at the base centre of the declared volume. There is no
hard size cap — a 496³ document is legal (validate time grows with part
count, not volume).

## DOCUMENT SHAPE

This block is a GRAMMAR SYNOPSIS, not a document - the placeholders
(`<name>`, W, H, D, N) do not compile. Copy the full example at the bottom
of this file instead and edit from there.

```
flora <name> size=(W,H,D) seed=N
material <alias> <texture> color="#hex"

trunk <id>
  path (x,y,z) (x,y,z) ...        # 2+ control points, in order
  radius R taper F                # end radius = R * F
  lobes N                         # cross-section lobes (organic silhouette)
  wobble F                        # centre drift, bark-like
  bend smooth|straight            # catmull-rom vs polyline
  steps N                         # samples per section (the gap-check lever)
  segments N                      # ring vertices

root <id> count=N
  on=<part id> at=F               # fraction up the host's axis
  reach R drop D embed E          # spread, stilt dip, terrain sink
  style buttress|stilt|flare
  radius R thickening F           # widens along the path

branch <id>
  on=<part id> at=F direction=(dx,dy,dz) length L
  radius R taper F curve C        # C lifts the tip upward
  sub N                           # N forks along this branch

canopy <id>
  on=<part id> at2=F offset=(dx,dy,dz)
  lobe r=(rx,ry,rz) at=(dx,dy,dz) density=F noise=F material=<alias>
  ...                             # one lobe line each; 3+ for an asymmetric crown

moss <id> / vine <id> / shelf <id> / needles <id> / frond <id>
  on=<part id> at=F               # at= (or from_at=) — never at2=
  ...                             # see the exact keys below
  material=<alias>

float <id> reason="why this separation is intentional"
  at=(x,y,z)                      # or offset=(dx,dy,dz) from the volume centre
  lobe r=(...) at=(0,0,0) density=F

note "author intent - printed in the report"
```

Grammar rules:

- **params are `key=value`; bare `key value` also parses** (`radius 2.2` and
  `radius=2.2` are the same) — but ONLY on indented lines inside a part;
  part HEADER lines parse `key=value` only.
- **`path` lines** collect their tuples in order; **`lobe` lines** are their
  own dicts, so a lobe's `at=` can never collide with the part's anchor.
- **CANOPY ANCHORS WITH `at2=`** (alias `frac=`). Every other part anchors
  with `at=`. The wrong spelling is silently ignored — since 2026.12.19 the
  compiler WARNS about the mismatch, but write it right: `at2=` on canopy,
  `at=` everywhere else.
- **COLOURS MUST BE QUOTED**: `color="#3A6B3A"`. An unquoted `color=#3A6B3A`
  was historically eaten by the `#` comment stripper and silently fell back
  to default brown; since 2026.12.19 `=#` opens a colour value instead of a
  comment, but the quoted form is the safe, canonical one.
- **`material=` is read from the part's HEADER line only.** On an indented
  param line or a `lobe` line it is parsed and ignored — put it on the
  `trunk ...` / `canopy ...` / `moss ...` line itself.
- Comments start with `#` or `//` (but never right after `=`, which is a
  colour).
- Hosts must be declared BEFORE the parts that attach to them.
- `bend straight` interpolates first→last control point only — interior
  points are DISCARDED. Use `bend smooth` for curved paths.

## SUB-PART PARAMETERS (exact, verified against the compiler)

| part | keys | defaults | notes |
|---|---|---|---|
| `moss` | `coverage`, `r` | 0.6, 1.2 | ring of blobs at radius `r` around the host axis — `r` must match the host's bark radius there (±1.4 px) or it floats |
| `vine` | `length`, `sway`, `r` | 5.0, 1.5, 0.35 | hangs down from the anchor; start displaced ~0.95·`sway` from the axis — `sway` must ≈ host surface radius. `length` ≳ 20 fails the gap check (thin hard-coded tip) |
| `shelf` | `r`, `stack` | 1.5, 1 | blobs sit 0.8·`r` from the host axis — `r` ≈ host_radius / 0.8 |
| `needles` | `every`, `r` | 2.0, 0.8 | a blob at every Nth host station — always connects |
| `frond` | `count`, `length` | 4, 4.0 | radiating tubes; `length` ≤ 12 (thin hard-coded tip) |
| all five | `on=`/`from=`, `at=`/`from_at=` | required, 0.4 | `at2=` is NOT read here |

**The fat-trunk reality (XL scale):** the host's surface is sampled at only
4 angles per station, so moss rings, shelf brackets and vines stop
connecting once the host radius passes ~5 px, no matter how you tune `r`/
`sway`. For growth on a fat trunk use the **growth-canopy pattern** — a
`canopy` part whose FIRST lobe is a small toucher at `at=(0,0,0)` (distance
0 to the host anchor, guaranteed contact) followed by the feature lobes:

```
canopy moss_collar                     # a moss collar that always connects
  on=main at2=0.05 material=moss
  lobe r=(3,2,3) at=(0,0,0) density=0.55      # the toucher
  lobe r=(6,2.2,6) at=(13,0,5) density=0.5    # the collar ring
  lobe r=(6,2.2,6) at=(-10,0,11) density=0.5
```

## THE GAP RULE (what actually fails XL documents)

A tube's consecutive stations must never be farther apart than the two
station radii plus 1.4 px. Station count is `steps`-driven for trunks but
HARD-CODED for roots (steps 4), branches (steps 5), vines and fronds — so
at XL scale the practical caps are:

- **branch length** ≲ `20·radius·taper + 13` (radius 5, taper 0.45 → ~58 px)
- **root reach** ≲ `8·(1.06·radius + 1.4) − 2`, and the anchor height adds
  to the path length — anchor stilts LOW on the trunk, or use `style flare`
  (flare paths are shorter than stilt paths)
- **vine length** ≲ 18–20 and only where `sway` ≤ ~4 (thin limbs); a fat
  sway stretches the path and gaps the tube
- **frond length** ≤ 12
- **trunk**: raise `steps` with path length — a 400 px trunk with radius 16
  needs `steps` 10–14

## HOW GEOMETRY IS BUILT

- **Tubes**: every trunk/root/branch/frond/vine is ONE swept surface —
  parallel-transported rings bridged quad by quad, so consecutive sections
  never leave a seam. `lobes` dents the cross-section; `wobble` drifts ring
  centres with 3D fbm noise; `thickening` widens along the path.
- **Foliage**: canopy lobes are noise-displaced ellipsoids — watertight
  blobs, shaded darker as they sit deeper in the crown. Negative space comes
  from WHERE lobes sit (open pockets between them), never from scattering
  cubes.
- **Materials**: declare aliases once; parts reference them with
  `material=<alias>` on the header line. An alias that was never declared is
  silently ignored (per-kind default colour). Sub-parts without a material
  all render moss-green — always declare `material=` on sub-parts.
- **Floats**: `float` positions via `at=(x,y,z)` (absolute) or
  `offset=(dx,dy,dz)` from the volume's default centre. `reason="..."` on
  the float header line is required (a float without a reason warns).

## CONNECTIVITY RULES (geometry-aware)

Two parts are connected when their sampled geometry comes within **1.4 px**
(`CONTACT_TOL`). Foliage lobes are sampled on their true surface plus centre
and mid-shell, so a branch tip buried in foliage is a genuine volume
overlap, and a branch that stops 4 px short of its crown is a real gap.
Connectivity sampling is STRIDED on large point clouds — the guaranteed
connection is a shared point: a canopy's first lobe centred on its host
anchor (`at=(0,0,0)`), needles on host stations, fronds and branches
starting on host stations.

The validator reports:

- **connected components** over all sampled surfaces;
- **unintended gaps** along one tube (station-to-station);
- **ground anchoring** — every component must reach y ≤ 0.6 or be declared;
- **out-of-bounds samples** — always an error naming the coordinate; roots
  declare `embed=` to sink below y=0 (other geometry below y=0 is currently
  tolerated, not enforced);
- **floats** — accidental floating geometry is an error; a declared float
  needs a `reason="..."`.

## VERDICTS (three separate judgements)

Every compile ends with:

```
VERDICTS
  syntax   PASS | FAIL      # the document parsed and every statement resolved
  geometry PASS | WARN | FAIL   # connectivity, gaps, ground, bounds
  visual   review           # never a compile verdict - the previews decide
```

A geometry FAIL blocks READY exactly like a syntax error (studio gate).
Error lines carry the `[ERROR]` tag and a `FIX:` hint — the same shape as
the model and structure tracks, so the batch repair reads them.

## WORKED EXAMPLE (verified: syntax PASS + geometry PASS)

One file, every part type, compiled by `florabridge.py check` before it was
pasted here — 12 parts, 5392 triangles, 2 components (the tree + the
declared float):

```
flora tree_manual_example size=(36,48,36) seed=7
material bark pine_bark color="#6B4A2A"
material leaf pine_needles color="#3E7C4F"
material leafdeep shade_needles color="#2C5C3A"
material mossval forest_moss color="#4E6B4A"
material fungus bracket_fungus color="#9AA39B"
material glow spore_lamp color="#9DE8FF"

trunk main
  path (18,0,18) (18,12,18) (17,24,18) (18,36,18)
  radius 3.4 taper 0.4 lobes 4 wobble 0.8
  steps 10 segments 10 bend smooth
  material=bark
root flare_roots
  on=main at=0.04 count=5 reach 7 drop 2 embed 1.4
  style buttress radius 1.1 thickening 2.0
  material=bark
branch b1
  on=main at=0.5 direction=(0.7,0.3,0.5) length 9
  radius 1.2 taper 0.5 curve 4 sub 2
  material=bark
branch b2
  on=main at=0.72 direction=(-0.5,0.4,-0.6) length 8
  radius 1.0 taper 0.5 curve 4 sub 2
  material=bark
canopy crown
  on=main at2=0.88 material=leaf
  lobe r=(8,5,8) at=(0,0,0) density=0.85 noise=1.5
  lobe r=(5,4,5) at=(-4,-1,2) density=0.7 noise=1.5
canopy c_b1
  on=b1 at2=0.8 material=leafdeep
  lobe r=(5,3.5,5) at=(0,0,0) density=0.8 noise=1.4
moss trunk_moss
  on=main at=0.25 coverage=0.5 r=3.1 material=mossval
shelf fungus_shelf
  on=main at=0.4 r=3.8 stack=2 material=fungus
needles twig_sprays
  on=b2 at=0.55 every=2 r=1.2 material=leaf
frond hanging_frn
  on=b1 at=0.6 count=4 length=8 material=leafdeep
vine hanging_vine
  on=b1 at=0.4 length 12 sway 1.1 r=0.35 material=mossval
float spore_motes material=glow reason="the draft lifts the glowing spores free of the crown - intentional"
  at=(18,44,18)
  lobe r=(1.5,1.5,1.5) at=(-3,1,2) density=0.5
  lobe r=(1.2,1.2,1.2) at=(3,0,-2) density=0.5
note "the manual's worked example - every part type, one file, verified PASS/PASS"
```

Note what it does NOT do: no `at=` on a canopy, no unquoted hex, no
`material=` on a lobe line, no vine on a fat trunk, no long sparse paths.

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
compile where a tree should be. For XL scale, read THE GAP RULE above
before you size anything.
