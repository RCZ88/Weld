Checks for the v2.1 additions. With the studio server running:

  python3 checks/verify_all.py     # the whole API surface: plans, scopes, scenes, roles, transport
  python3 checks/mcp_test.py       # the MCP server end-to-end over stdio
