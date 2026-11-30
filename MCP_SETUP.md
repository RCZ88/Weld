# MCP Setup — let an AI agent operate the studio directly

The studio ships an **MCP server** (`mcp_server.py`). Any MCP-capable agent —
Claude Desktop, Claude Code, Cursor, Windsurf, Zed, or your own MCP client —
can then call the studio's real operations as tools: list assets, read
sources, validate and run plans, bind textures, set folder defaults, export.
No copy-paste ping-pong.

## 1. Start the studio first

The MCP server is an adapter over the studio's HTTP API, so the studio
server must be running:

```
python3 studio_server.py            # http://127.0.0.1:8765
```

## 2. Register the MCP server with your client

The command is always `python3 mcp_server.py` inside this bundle folder.
`--studio` changes the studio URL if you run it on another port.

### Claude Desktop

`Claude → Settings → Developer → Edit Config` (claude_desktop_config.json):

```json
{
  "mcpServers": {
    "designbridge-studio": {
      "command": "python3",
      "args": [
        "/ABSOLUTE/PATH/TO/glmDesignBridgeBundle/mcp_server.py"
      ]
    }
  }
}
```

Restart Claude Desktop; a hammer/tools icon appears when it connects.

### Claude Code

```bash
claude mcp add designbridge-studio -- python3 /ABSOLUTE/PATH/TO/glmDesignBridgeBundle/mcp_server.py
```

### Cursor

`.cursor/mcp.json` in the project (or global):

```json
{
  "mcpServers": {
    "designbridge-studio": {
      "command": "python3",
      "args": ["/ABSOLUTE/PATH/TO/glmDesignBridgeBundle/mcp_server.py"]
    }
  }
}
```

### Any other MCP client

- **Command:** `python3 /ABSOLUTE/PATH/TO/glmDesignBridgeBundle/mcp_server.py`
- **Transport:** stdio, newline-delimited JSON-RPC 2.0
- Optional argument: `--studio http://127.0.0.1:8765`

## 3. The tools

| Tool | What it does |
| --- | --- |
| `health` | Is the studio up, which engine |
| `list_assets` | The whole library: name, track, folder, revisions, head status |
| `get_asset` | One asset in full: source, report, colour slots, bindings |
| `read_asset_source` | The design document of a revision |
| `plan_prompt` | The full plan prompt with the live library baked in |
| `validate_plan` | Dry-run a plan — every step checked, nothing written |
| `apply_plan` | Execute a plan (or a slice); `ask_human` steps come back as instructions for the human |
| `slotmap` | Bind colours to textures, per asset or as a folder/project default |
| `scopes` | What resolves onto an asset and from where |
| `list_textures` | Every bindable texture |
| `export_asset` | glb / obj / stl / zip / dsl / report, written to disk |
| `animate_prompt` | The animation prompt for a model's current revision: its real bones, existing clips and fx, and the full motion syntax (scale/ease keys, combat events, fx kinds) |
| `animate_apply` | Merge clips (plus events and fx lines) into the current revision — geometry untouched |

## 4. How an agent should work

1. `list_assets` (and `plan_prompt` once) to see the real library.
2. Write a **plan** (`strata.plan.v2`) — same format the paste door accepts.
3. `validate_plan` — always. The dry-run names every mistake.
4. `apply_plan` — machine steps run; `ask_human` steps are returned as
   instructions to hand to the human.
5. Read the step results, fix failing documents, apply again.

To animate a model: `animate_prompt` first (it names the rig's real bones and
teaches the combat layer), write the clips, then `animate_apply` — or put the
same text in a plan's `animate` op. Events (`hit`, `telegraph`, `sfx`,
`camera`, `fx`...) and `fx` definitions ride along and export with the asset,
including the `_cues.json` cue sheet inside the zip.

`ask_human` steps are never executed by the machine: they are how the agent
asks the operator to look at the stage, choose, or answer — the human stays
in the loop by design.

## Notes

- Everything stays on the machine: the MCP server talks to
  `127.0.0.1:8765` only, and no data leaves it.
- If a tool answers "Cannot reach the studio server", the studio server
  isn't running — start it with `python3 studio_server.py`.
- The paste doors and run links keep working exactly as before; MCP is an
  additional path, not a replacement.
