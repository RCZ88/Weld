# Game-side byte-compat probe (the Task-2 handoff, option b)

The Task-E widening proved 34 documents agree byte-for-byte across the
shipped 2026.12.17-4 compiler and the current tree - but that corpus is
every source document findable IN THIS BUNDLE. It is NOT the game side's
276 rigs, and green here does not mean game assets are safe. Per the
ruling, byte-compat is NOT campaign-green until the game corpus has
actually been fingerprinted.

This kit is that fingerprint. It is self-contained: point it at any tree
that contains designbridge.py, structurebridge.py, florabridge.py and
studio/ (this bundle unzipped, the game repo's tools/designbridge, or a
git worktree of either), and it compiles a corpus of source documents
inside THAT tree and emits normalised fingerprints. Two trees that agree
produce identical fingerprints; one that changed shows exactly which
document and which layer.

## The two modes

FINGERPRINT mode - compile a corpus inside one tree:

    python3 byte_compat_probe.py fingerprint <tree_root> <corpus.json> <out.json>

SHIPPED mode - compile a corpus and byte-compare against the
.structure.json / .boxmodel.json exports that were actually shipped:

    python3 byte_compat_probe.py shipped <tree_root> <corpus.json> <shipped_dir>

<corpus.json> is [{"id": ..., "label": ..., "dsl": "..."}, ...] - the
same shape Task E used. <shipped_dir> is a directory of
<name>.structure.json / <name>.boxmodel.json files; for every corpus
document whose id (or doc name) matches a shipped file, the probe
compiles the source and compares the export BYTES. Any difference is
reported; the additive units header (units/cellsPerMetre/voxPerMetre,
added 2026.12.17-5 per R7) is the one sanctioned delta, reported as
"additive-only" rather than a disagreement.

## What to run for the 276 rigs

1. Collect the game's rig sources (the .db / .txt documents the rigs
   were compiled from) into a corpus.json. Label them
   "game-side: <name>" so the report can never mistake them for
   in-bundle documents.
2. Collect the shipped exports into shipped_dir.
3. Run shipped mode against the CURRENT compiler.
4. Run shipped mode against the LAST SHIPPED compiler (the game repo's
   tools/designbridge at the previous tag).
5. Report the two verdicts separately. Any document that is
   additive-only in both is R7-clean; any document that disagrees in
   either is a wire break and blocks the release.

Corpus size is printed with every verdict so a small N can never stand
in for the full corpus. Do not report byte-compat as green until every
one of the 276 is in the corpus.
