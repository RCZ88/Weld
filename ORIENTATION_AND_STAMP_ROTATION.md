ORIENTATION AND STAMP ROTATION — THE H9 RULING, EXECUTED
========================================================

Version 2026.12.18-3. This document closes H9 per the campaign ruling:
"verify D, then ship A. Do not change exported bytes for 1.0."

THE VERDICT
-----------

Option D was verified mechanically (scripts/a2_h9_ruling.py, 17 assertions,
all pass, on the frozen compiler) and the answer is NO:

  D1  Doc-level facing=/axis=/flip= on the `structure` line are NOT stamp
      rotations. The export bytes with them and without them are IDENTICAL,
      and the export schema carries no rotation field at all (no rotation,
      no yaw, no facing, no axis, no flip, no stamp key in the JSON).
  D2  The semantic keys are PER-PIECE only (place/fill/stairs). On girder
      and column, axis=x is REJECTED LOUDLY - a compile error, "cannot be
      oriented that way within its 3 locked orientation(s)" - never a
      silent clamp. The rejected piece still compiles at ori 0.
  D3  Under the same strict clear-elongation probe Task C used, ONLY
      trim_edge expresses along-X in-range (numeric ori 0-4). girder,
      column and natural_column never express it at any in-range ori.
      slope_corner accepts the semantic axis=x request (nori=24 covers
      the composed matrix) but renders with no clear principal axis - a
      matrix lookup is not an elongation class.
  D4  facing= alone re-compasses in-plane only: a girder with facing=east
      still renders upright. A yaw cannot lay a beam down.
  D5  The frozen tables are unchanged: girder nori=3, column nori=3,
      trim_edge nori=12; ORI_SHORT['girder'][0..2] = upright/upright/
      along_z. R12 holds.

Per the ruling, this means H9 was a CHARACTERIZATION, not a bug - and
option A ships for 1.0. Zero exported bytes changed: the three compilers
(structurebridge, designbridge, florabridge) are untouched this round,
and the widened byte-compat corpus (Task E, 34 documents) still agrees
byte-for-byte with the last shipped compiler.

WHAT OPTION A MEANS FOR AUTHORS
--------------------------------

East-west (along-X) at form level, in priority order:

  1. trim_edge with a NUMERIC ori 0-4 - the only in-range along-X family.
     The semantic axis=x request is REJECTED for trim_edge too (the
     composed matrix, ROT[17], is not in trim_edge's table - its along-X
     family is ROT[0..4]); use the number.
  2. Restate the run on another axis: north-south spans use girder
     ori=2 (along-Z, in-range, support class SPAN - the sanctioned span
     form, limit 4 cells of reach).
  3. Whole-structure east-west is NOT the compiler's job. The structure
     export carries no rotation, and the game side places the stamp; if
     a structure must appear rotated, the placement layer rotates it.
     Nothing in the .structure.json bytes encodes or implies rotation.

Mounting rules the forms' real geometry dictates (face_grids occupancy):

  cube       contacts on every face;
  column     ONLY vertically (a 9/25 centre patch on +-Y) - never sideways;
  girder ori2ONLY through its +-Z ends (1/25) - a chain along Z that must
             terminate on a +-Z-occupying cell (a cube), span <= 4;
  trim_edge0 the rail hugs the cell's +Z side at the bottom - mounts back
             against a wall to its +Z (a south face) or sits on a cube
             below; ori 4 is the mirror (a north face);
  slope_45   full bottom + full +Z back - sits on anything, leans on a
             +Z wall.

H9 IS CLOSED. Re-litigating the girder/column ori range, the ROT table
or its order, or validate()'s range checks re-opens R12 and is rejected.

OPTION B — FILED FOR 1.1, NOT SHIPPED
-------------------------------------

Remap girder/column ori=1 'upright' -> 'along_x', so in-range {0,1,2}
reads Y/X/Z and every form family gains its third class. This CHANGES
GEOMETRY for every structure whose girder/column cells carry ori 1 or 2
today, so it cannot ride a byte-frozen 1.0. The re-export list, scanned
across the widened corpus and this round's authored assets
(scripts/a2_optionB_reexport_list.py):

  tree_conduit_strangler_xl   girder ori=2   x8   (authored 2026.12.18-3)
  mach_rotary_drill           girder ori=2  x16   (authored 2026.12.18-3)
  mach_assembler              girder ori=2  x16   (authored 2026.12.18-3)
  mach_aether_reactor         girder ori=2  x36   (authored 2026.12.18-3)
  tree_abyssal_mangrove_m     girder ori=2   x4, ori=1 x2 (corpus fixture)

Caveat, stated plainly: the 32 shipped structures and the 5 armor
re-exports have NO source documents in this bundle (the Task-D finding),
so their girder/column ori usage CANNOT be scanned here. Their re-export
list must be produced game-side from their sources before 1.1 ships -
the handoff kit (tools/byte_compat_probe/) exists for exactly that.

TWO CAVEATS FOUND THIS ROUND, FILED FOR 1.1 (zero byte impact)
---------------------------------------------------------------

1. Unknown doc-level keys (facing=/axis=/flip= on the `structure` line)
   are currently SILENT no-ops - parsed, never applied, never diagnosed
   (D1's third assertion proves the silence). A 1.1 diagnostic would
   change no exported byte for any valid document.
2. A malformed note line (an unclosed quote) reaches a latent crash:
   Doc.err() is called with five arguments and raises TypeError instead
   of reporting the diagnostic. Reachable only through malformed input;
   not fixed under the zero-change ruling; filed with option B.

THE ASSET BACKLOG (TASK 3), EXECUTED IN THIS REPOSITORY
-------------------------------------------------------

  MISSING  tree_conduit_strangler_xl            authored, 0 validation
                                                 errors
  EXPORT   npc_okafor (14,30,12) - dispatched size honoured exactly;
           npc_sol_remnant (24,40,24) - dispatched size honoured exactly;
           bathysphere_warden; mach_rotary_drill; mach_fluid_pump_refinery;
           mach_assembler; mach_optical_relay_solar; mach_aether_reactor;
           mach_protocol_stash - all authored, all 0 validation errors,
           all exported with preview + contact sheet to
           round_2026_12_18_3_assets/ with ASSET_MANIFEST.json.
  RE-EXPORT 5 armor pieces - the sources do not exist in this bundle
           (Task D, unchanged). Reported, not fabricated.
  RENAME   untitled_7d59 -> 'Deepstrata Panel' - a game-side block-registry
           rename (ID 144); no such key exists in this repository.
  DEFER    wpn_vacuum_forge_mk4b_vortex, anomaly_inverted_memory_spire,
           tree_rift_helix_banyan - already gated post-1.0; untouched.

The mach_* block IDs from the dispatch (Law 2: <=255, 209-254 protected)
are noted in ASSET_MANIFEST.json for the game side's registry. The
structure export carries no block IDs by contract - binding is the
consumer's job.
