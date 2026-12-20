# byte-compat — no shipped structure's exported bytes may change

**Standing order. Operator directive, 2026-12-19, "STRATA — BLOCK-FORM TREE
CORRECTION", gate DB-T6.** Recorded 2026.12.19-2. Verbatim quote below.

> No shipped structure's exported bytes may change; any re-export that
> changes bytes must list every affected document and get a ruling first.

In practice:

1. A shipped structure's `.structure.json` / `.boxmodel.json` bytes are
   frozen. Re-exporting the same source through the compiler must yield the
   same bytes (the standing corpus probe is
   `strata/tools/byte_compat_probe/byte_compat_probe.py`, SHIPPED mode,
   which reports MATCH / ADDITIVE_ONLY / DISAGREE / MISSING per document).
2. Any change that WOULD move exported bytes must first list EVERY affected
   document and get a ruling. Until the ruling, the change does not ship.
3. This is the same law the 2026.12.18-3 round executed for the H9 ruling
   ("Do not change exported bytes for 1.0") — DB-T6 restates it as a
   standing gate rather than a one-round ruling.

Source: operator directive 2026-12-19, "STRATA — BLOCK-FORM TREE CORRECTION",
gate DB-T6 (recorded in `ledger/messages/2026-12-19_blockform_correction.md`).
