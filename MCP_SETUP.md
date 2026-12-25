# MCP Setup — let an AI agent operate the studio directly

The studio ships an **MCP server** (`mcp_server.py`). Any MCP-capable agent —
Claude Desktop, Claude Code, Cursor, Windsurf, Zed, or your own MCP client —
can then call the studio's real operations as tools: list assets, read
sources, validate and run plans, bind textures, set folder defaults, export.
No copy-paste ping-pong.

## 0. The one-prompt shortcut

(2026.12.23-9 — "there's a prompt that I CAN USE TO TELL MY AI SET IT UP")
Before configuring anything by hand, copy **the setup prompt**: one text
that tells a fresh AI chat what the studio is, the exact MCP config below,
the HTTP doors, every tool, and how to verify the build it is talking to.

- In the Studio: **SETTINGS → AI PROVIDERS & MCP → COPY THE SETUP PROMPT**
  (the card at the bottom of the page).
- Over HTTP: `GET /api/setup_prompt` → `{ok, build, prompt, chars}`.
- From the bundle: **`AI_SETUP_PROMPT.md`** (the same text, generated from
  `studio/mcp.py`'s `build_setup_prompt()` — do not edit it by hand).

Paste it into a brand-new chat and that chat is set up.

## 1. Start the studio first

The MCP server is an adapter over the studio's HTTP API, so the studio
server must be running:

```
python3 studio_server.py            # http://127.0.0.1:8765
```

Check it answered: `curl http://127.0.0.1:8765/api/health` →
`{"ok": true, ..., "build": "2026.12.23-9"}`.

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
        "/ABSOLUTE/PATH/TO/glmDesignBridgeBundle/glmDesignBridgeBundle/mcp_server.py"
      ]
    }
  }
}
```

The path is the ABSOLUTE path to `mcp_server.py` inside this bundle folder —
on the machine this bundle was delivered to that is
`/home/z/my-project/glmDesignBridgeBundle/glmDesignBridgeBundle/mcp_server.py`.

Restart Claude Desktop; a hammer/tools icon appears when it connects.

### Claude Code

```bash
claude mcp add designbridge-studio -- python3 /ABSOLUTE/PATH/TO/glmDesignBridgeBundle/glmDesignBridgeBundle/mcp_server.py
```

### Cursor

`.cursor/mcp.json` in the project (or global):

```json
{
  "mcpServers": {
    "designbridge-studio": {
      "command": "python3",
      "args": ["/ABSOLUTE/PATH/TO/glmDesignBridgeBundle/glmDesignBridgeBundle/mcp_server.py"]
    }
  }
}
```

### Any other MCP client

- **Command:** `python3 <this bundle folder>/mcp_server.py`
- **Transport:** stdio, newline-delimited JSON-RPC 2.0
- No environment variables needed. Optional argument:
  `--studio http://127.0.0.1:8765` (the default).

## 3. The tools

(2026.12.23-9 — the table below mirrors `TOOLS` in `studio/mcp.py`; the
same list is served live at `GET /api/mcp/info` and rides the setup
prompt, so all three can be checked against each other. If you add a
tool to the registry, add its row here.)

| Tool | What it does |
| --- | --- |
| `health` | Is the studio up, which engine — and which build (must say `Build 2026.12.23-9`) |
| `list_assets` | The library one page at a time: name, track, folder, stamp, with total/offset to page on |
| `catalog` | The library at a glance: totals by track and folder |
| `get_asset` | One asset in full: source, report, colour slots, bindings, branches, history |
| `read_asset_source` | The design document of a revision |
| `plan_prompt` | The plan prompt with the live library baked in (sections/folder/task slim it) |
| `plan_manifest` | The plan prompt's sections, sizes and costs — the menu it assembles from |
| `validate_plan` | Dry-run a plan — every step checked, nothing written |
| `apply_plan` | Execute a plan (or a slice); `ask_human` steps come back as instructions for the human |
| `slotmap` | Bind colours to textures, per asset or as a folder/project default |
| `scopes` | What resolves onto an asset and from where |
| `list_textures` | Every bindable texture, with what it is for |
| `export_asset` | glb / obj / stl / zip / dsl / report, written to disk |
| `import_texture` | Register a base64 PNG into the texture library (material/emissive optional) |
| `query_assets` | The library read with temporal filters (past N days, dates, kinds, sort) |
| `action_history` | THE ACTION LEDGER — every mutation, documented, filterable |
| `undo` | Undo the most recent action (the same Ctrl+Z the studio has) |
| `redo` | Redo the most recently undone action |
| `set_binding` | Bind one colour slot to a texture, per asset or scoped |
| `selfcheck` | THE AI EYES — tests and measurements on what was built, plus the SEEING report |
| `eyes` | The rendered 4-angle turnaround PNG of the head revision |
| `coverage` | The required-animation checklist per folder or selection |
| `studio_do` | THE GENERIC DOOR — run any single plan op, with `apply=false` for a preview |
| `scene_save` | Save a scene (a list of placements), reversible through the ledger |
| `animate_prompt` | The animation prompt for a model's current revision: real bones, existing clips/fx, the motion syntax |
| `animate_apply` | Merge clips (plus events and fx lines) into the current revision — geometry untouched |

## 4. How an agent should work

1. `health` first — a good answer names the live build. Then
   `list_assets` (and `plan_prompt` once) to see the real library.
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
- The end-to-end test lives at `checks/mcp_test.py` — run it against a live
  studio on `127.0.0.1:8765`; it exercises the handshake, the core tools,
  a full plan round-trip and the honest-refusal paths.
