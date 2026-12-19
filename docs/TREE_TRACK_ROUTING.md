# TREE TRACK ROUTING — THE LAW (DB-T1, round 2026.12.19-2)

Published per the operator directive "STRATA — BLOCK-FORM TREE CORRECTION".
The canon's own words: `_s` = boxmodel, `_m/_l/_xl` = STRUCTURES. Anything
with a trunk that is not `_s` is a STRUCTURE. No exceptions.

| Class | Track | Form | Runtime consumer |
|---|---|---|---|
| tree `_s` | model | boxes only, 6-14 boxes | boxmodel renderer (`.boxmodel.json` / GLB) |
| tree `_m` / `_l` / `_xl` | STRUCTURE | block cells | studio `/api/mesh` recompile + game worldgen stamp (`.structure.json`) |
| ground `_2` / `_3` | model | boxes | boxmodel renderer |
| the 4 engine FLORA_MESH species (variants 44..47) | flora ONLY | swept mesh | engine mesh-flora system, HARD cap 400 triangles / 15,600 floats per instance |
| declared float content (motes, shards, lamps) | model | small box props | world-layer placement |

How the studio actually routes (verified, cited in the gate report): the
track is read from the document's first line at compile time
(`studio/dsl.py:445-451` declaration, `:592-643` signature fallback) — never
from the asset name, never from the `track` column, never from a suffix.
The stage recompiles the head commit's source via `/api/mesh`
(`studio/storage/exports.py:815-896`); `.structure.json` and the flora
export are deliverables, not load paths.

Consequences for authors:

1. Never author a landmark tree as a flora document — florabridge emits
   swept tubes and blob lobes only (`florabridge.py:153-286`); it cannot
   emit a block cell, and the landmark tier is block cells.
2. The batch-repair door files by NAME (`studio/storage/intake.py:607-677`,
   default `dup=version`): pasting a document whose name matches an existing
   asset lands as that asset's next head version. Two assets must never
   share one name across tracks.
3. The botany door already emits structure documents for every S/M/L/XL
   family variant (`studio/botany.py:694-716`) — consistent with this law.
4. The four XL titans are structures as of 2026.12.19-2
   (`download/round_2026_12_19_2_titans_blockform/`); the flora XL versions
   of 2026.12.19-1 are RETIRED research artifacts.
