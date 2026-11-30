#!/usr/bin/env python3
"""DesignBridge Studio - MCP server entry point.

Lets MCP-capable AI agents (Claude Desktop, Claude Code, Cursor, Windsurf,
...) operate the studio directly: list assets, read sources, validate and
run plans, bind textures, set scoped defaults, export. Everything is
forwarded to the running studio server over HTTP - start that first:

    python3 studio_server.py

then point an MCP client at this file. See MCP_SETUP.md for the config.
"""

from studio.mcp import main

if __name__ == "__main__":
    main()
