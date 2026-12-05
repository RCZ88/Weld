Checks for the v2.1 additions. With the studio server running:

  python3 checks/verify_all.py     # the whole API surface: plans, scopes, scenes, roles, transport
  python3 checks/mcp_test.py       # the MCP server end-to-end over stdio

v2.4 (2026.12.2-1) — the world builder, the sky channel, dates, stats,
cleanup, the new plan ops, the new prompts:

  python3 checks/verify_v24.py    # run against a scratch server, like verify_all

Everything it covers: time-first keyframes, the sky-light payload, the
world CRUD + ops (preview vs apply, custom materials, sun, placed
assets), stats, the date-filtered query, cleanup scan/apply, the five
new plan ops, and the feature/tools prompts.

THE SELF-CHECKS — the AI's own verifiers, runnable by the human relay.
Nothing is written; both dry-run against the real studio code:

  python3 checks/self_check_world.py reply.json    # a db.world.ops.v1 document
  python3 checks/self_check_source.py reply.txt    # design documents (any shape)

self_check_world expands and counts the control ops (let/for/while/if),
catches runaway loops before the studio does, lists unknown assets,
out-of-bounds cells and undeclared materials, and prints a top-down ASCII
footprint of the build.

self_check_source dry-runs every design document (a raw file, fenced
blocks, a {"sources":[...]} file, or a plan's compile steps) through the
REAL compiler: PASS/FAIL per document, the diagnostics, bounds and part
counts, the colour slots the next slotmap step can bind, and an ASCII
top-down footprint of the shape. Exit 0 only when everything compiles.

2026.12.4-10 — the Plan Studio single screen, the scoped SETTINGS page
and the export format mapping:

  python3 checks/verify_v30.py    # boots its own scratch server + workspace

It verifies the scoped export mapping end to end (global/folder save,
per-track layering, the cleaner refusing impossible pairs, mapped single
+ bulk exports with real JSON and JPEG bytes, the plan op, /api/scopes
merged map) plus the UI contract as static source checks (no tab switch,
copy-on-demand, the always-visible AUTOMATE and SETTINGS buttons, the
scope rail, the locks-page redirect, the export menu entry, the -10
stamps).
