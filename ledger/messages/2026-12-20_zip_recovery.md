# 2026-12-20 — the recycled zip history, recorded instead of pretended

**Standing reconciliation, written in the 2026.12.20-8 round. Date of
record: 2026-12-20.**

The sandbox that hosts the working tree recycles deliverables between
sessions. By the time the 2026.12.20-8 round shipped, only the
`strata_designbridge_2026.12.20-7.zip` and the two newest evidence dirs
(`download/round_2026_12_20_7_pipeline`,
`download/round_2026_12_20_8_consent/evidence`) were still on disk.
The zips and evidence dirs of the 2026.12.18-3 through 2026.12.19-6
rounds — each delivered in its own session — were gone from
`download/`, and the shared-ledger checker failed on history it could
no longer see.

The ledger's job is to say so, not to pretend. From this round on:

- A shipped round whose zip the sandbox recycled carries a
  `zip_pruned` note in `ledger/ledger.json`. The checker WARNs for
  those rounds instead of failing — but the LATEST shipped round gets
  no escape hatch: its zip must be in `download/`, in hand, now.
- `ledger/evidence/evidence_index.json` marks recycled evidence dirs
  `exists: false` with a note. The index never copied files; it only
  said where they lived.
- `ledger/checker.py` and `checks/verify_v43_shared_ledger.py` resolve
  the ledger's DECLARED root (`"root"` in `ledger.json`,
  `/home/z/my-project`) when it carries a `download/`, and fall back
  to the tree's parent — so the checks run both in the sandbox and
  wherever the bundle is unzipped.

If an operator wants any old round's evidence restored, it lives in
that round's delivered zip on their side; the sandbox copy was never
the source of truth.
