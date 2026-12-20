# zip-always — every delivery is THE ZIP

**Standing order. Operator directive, 2026-12-19. Date of record: 2026-12-19.**

Every delivery outputs THE ZIP OF THE PROJECT, not any other archive format,
unless the operator explicitly asks otherwise.

> Verbatim (2026-12-19): "every delivery outputs THE ZIP OF THE PROJECT
> (strata_designbridge_<stamp>.zip in download/), not any other archive
> format, unless explicitly asked otherwise."

## Where the zip goes

`strata_designbridge_<stamp>.zip` in `/home/z/my-project/download/`, where
`<stamp>` is the round's `YYYY.MM.DD-N` stamp — the same stamp the
changelog, the UI build and `/api/health` carry.

## How it is enforced

`ledger/checker.py` check 4: every ledger round whose status is
`shipped-zipped` must have its `strata_designbridge_<stamp>.zip` in
`/home/z/my-project/download/`, or the shared ledger check fails. A round
that was claimed but never zipped is recorded as `claimed-never-shipped`
(see the 2026.12.18-6 entry) — the ledger's job is to say so, not to
pretend.
