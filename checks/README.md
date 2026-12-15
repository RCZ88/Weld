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

THE GEOMETRY POLICY (2026.12.6-4) - one rule, every door:

  python3 checks/test_geometry_policy.py   # 31 checks, no server needed

strata.geometry.v1: every STRATA model is BOXES ONLY. The suite proves the
lint (every forbidden primitive flagged, prose and fences do not hide it),
the door refusals (paste door, plan preview AND apply), the scope override
(model_geometry: any), the open re-filing doors for legacy revisions, every
prompt door teaching the rule, the self-check failing a prim document, and
the context package carrying the policy + the classification table.

THE WORLD-OPS EXPRESSION LANGUAGE (2026.12.6-5) - the silent-mis-evaluation
fix, one suite:

  python3 checks/test_world_expr.py   # 52 checks, no server needed

The operator's report: a coffee-mug world reply "generates a bunch of glass
... glitches [that] spawn like an infinite amount of things" - blocks that
were NOT from the JSON. Root cause: the expression tokenizer QUIETLY DROPPED
every character it did not know, so "10+round(cos($a)*5)" evaluated as
"10+$a*5" - a diagonal of glitch blocks marching across the canvas. The
suite proves the math functions (round floor ceil abs min max sqrt, sin/cos/
tan in DEGREES), the LOUD refusal of unknown text (Math.round, pow, ^, an
unmatched bracket, arity errors, division by zero), nearest-cell coordinate
rounding everywhere, text lets (a material by loop variable), undeclared
materials counted and warned in the compiled preview card, the mug ring
landing within radius of its centre with preview==apply counts, old
documents still parsing exactly as before, the loop guardrails (step 0 now
REALLY refuses - the or-chain swallowed it - repeat times 0 places nothing,
the stuck while, the expansion ceiling), validate_world naming a
light zone outside the canvas with the repair op, and the world prompt
teaching all of it.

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

THE BUILD E2E SUITES — one per round, each locks that round's contract:

  python3 checks/e2e_test_2026.12.5-2.py [port]  # 41 checks: the import ledger, undo/redo, the mark, the stacking grid, paths + mirror
  python3 checks/e2e_test_2026.12.5-3.py [port]  # 32 checks: editbatch, folder preview, db.settings.v1, settings prompt, missing-anim catch-up
  python3 checks/e2e_test_2026.12.5-4.py [port]  # 17 checks: THE FROZEN STYLESHEET — the served page uses the offline sheet, no CDN tag, the coverage gate (tools/patch_tailwind_fallback.py --check), no dead min-w:/max-w: declarations, every critical header utility with its correct declaration, balanced braces

The 2026.12.5-4 suite is the gate for every future UI change: it FAILS the
moment a class in ui/ has no rule in ui/css/studio.tailwind.css (the sheet
the server ALWAYS serves — the CDN swap is unconditional) or the moment a
dead pseudo-property sneaks back. Run the tool after touching any markup:

  python3 tools/patch_tailwind_fallback.py           # write the missing utilities
  python3 tools/patch_tailwind_fallback.py --check    # audit only, exit 1 when stale
