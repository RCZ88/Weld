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
