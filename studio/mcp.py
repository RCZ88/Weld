"""The MCP server: the studio as tools an AI agent can call directly.

Prompt ping-pong exists because most AI chats cannot reach a local tool.
Agents that CAN - Claude Desktop, Claude Code, Cursor, Windsurf, any MCP
client - get this instead: the studio's real operations as tools, spoken
over the Model Context Protocol on stdio, with every call forwarded to the
running studio server over plain HTTP. No logic lives here on purpose:
the HTTP API is the one implementation, and this file is only a protocol
adapter, so the two can never disagree about what an operation does.

Run it (the studio server must be running):

    python3 mcp_server.py                     # studio at 127.0.0.1:8765
    python3 mcp_server.py --studio http://127.0.0.1:9000

Protocol: MCP over stdio, newline-delimited JSON-RPC 2.0. Only the parts a
tool-using client needs are implemented: initialize, ping, tools/list,
tools/call.

(2026.12.23-7) build_setup_prompt(base_url) in this module is THE ONE
SETUP PROMPT - the text an operator pastes into a fresh AI chat. It is
served at GET /api/setup_prompt and saved (generated, never edited) as
AI_SETUP_PROMPT.md at the bundle root.
"""

import argparse
import json
import sys
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request

PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "designbridge-studio", "version": "2.1.0"}

STUDIO = "http://127.0.0.1:8765"


# ------------------------------------------------------------------ HTTP

def _call(method: str, path: str, body=None, raw: bool = False, timeout: int = 120):
    """One call into the studio's HTTP API."""
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(STUDIO + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            payload = r.read()
            if raw:
                return payload, r.headers.get("Content-Type", "application/octet-stream")
            return json.loads(payload or b"{}")
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read() or b"{}")
            raise RuntimeError(err.get("error") or f"HTTP {e.code}")
        except json.JSONDecodeError:
            raise RuntimeError(f"HTTP {e.code} from the studio server")
    except urllib.error.URLError as e:
        raise RuntimeError(
            f"Cannot reach the studio server at {STUDIO} ({e.reason}). "
            "Start it first:  python3 studio_server.py")


# ------------------------------------------------------------------ tools

def _head_of(pid: str) -> dict:
    boot = _call("GET", "/api/bootstrap")
    p = (boot.get("projects") or {}).get(pid)
    if not p:
        raise RuntimeError(f"No asset {pid!r}. Use list_assets to see the real names.")
    return p


TOOLS = [
    {
        "name": "health",
        "description": "Is the DesignBridge Studio server up, and which engine is behind it.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "list_assets",
        "description": "Assets in the library, one page at a time: name, track "
                       "(model/prop/texture/structure/auto), folder, revision count. "
                       "The reply says how many matched and the offset to ask for next - "
                       "page through a library of any size instead of fetching it all.",
        "inputSchema": {"type": "object", "properties": {
            "folder": {"type": "string", "description": "one folder and everything under it, e.g. mobs/guards"},
            "search": {"type": "string", "description": "only names containing this"},
            "track": {"type": "string", "description": "model, prop, texture, structure or auto"},
            "limit": {"type": "number", "description": "page size, 1..500 (default 100)"},
            "offset": {"type": "number", "description": "skip this many matches (default 0)"},
            "order": {"type": "string", "description": "newest or oldest, by created date"},
        }},
    },
    {
        "name": "catalog",
        "description": "The library at a glance: total assets, counts by track, counts by "
                       "folder - the compact summary that says what exists before you page "
                       "through names with list_assets.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "get_asset",
        "description": "One asset in full: head source document, compiler report, colour slots, "
                       "texture bindings, branches and revision history.",
        "inputSchema": {"type": "object", "properties": {
            "asset": {"type": "string", "description": "asset name or id, exactly as list_assets shows"},
        }, "required": ["asset"]},
    },
    {
        "name": "read_asset_source",
        "description": "The design document (DSL) of one revision - the thing a compile step rewrites.",
        "inputSchema": {"type": "object", "properties": {
            "asset": {"type": "string"},
            "revision": {"type": "string", "description": "commit id; omit for the head"},
        }, "required": ["asset"]},
    },
    {
        "name": "plan_prompt",
        "description": "The plan prompt with the live library baked in. Full by default; pass sections "
                       "(ids from plan_manifest) and/or folder/task for a slim prompt that fits any "
                       "context window - only the asked-for parts are built.",
        "inputSchema": {"type": "object", "properties": {
            "sections": {"type": "array", "items": {"type": "string"},
                          "description": "section ids to include (omit = all): head, flow_ops, lookup_op, "
                                          "library_ops, ops_detail, rules, folders, assets, projects, colors, textures"},
            "folder": {"type": "string", "description": "scope the state pages to one folder and everything under it"},
            "task": {"type": "string", "description": "one line on what this round is for; rides at the top of the prompt"},
            "nameLimit": {"type": "integer", "description": "how many names the library page carries (1-200, default 40)"},
        }},
    },
    {
        "name": "plan_manifest",
        "description": "The plan prompt's sections with their sizes and what each carries - the menu "
                       "plan_prompt assembles from. Ask it when a round only needs part of the studio.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "validate_plan",
        "description": "Dry-run a plan: every step checked against the real library, nothing written. "
                       "ALWAYS call this before apply_plan.",
        "inputSchema": {"type": "object", "properties": {
            "plan": {"type": "string", "description": 'the JSON plan, or a whole reply containing it'},
        }, "required": ["plan"]},
    },
    {
        "name": "apply_plan",
        "description": "Execute a plan (strata.plan.v2). Machine steps run in order; ask_human steps "
                       "are NOT executed - they are returned as instructions to hand to the human. "
                       "Optionally run a slice with from/to (1-based, to exclusive).",
        "inputSchema": {"type": "object", "properties": {
            "plan": {"type": "string"},
            "from": {"type": "integer", "description": "first step to run (1-based)"},
            "to": {"type": "integer", "description": "stop before this step"},
        }, "required": ["plan"]},
    },
    {
        "name": "slotmap",
        "description": "Bind colour slots to textures. Per asset by default; a scope ('dir:<path>', "
                       "'prj:<id>' or 'global') writes a default every asset under it inherits.",
        "inputSchema": {"type": "object", "properties": {
            "mapping": {"type": "string", "description": 'the slotmap JSON, e.g. {"format":"strata.slotmap.v2","assets":[{"asset":"name","bind":{"#RRGGBB":"texture"}}]}'},
            "scope": {"type": "string", "description": "optional scope id for a default"},
        }, "required": ["mapping"]},
    },
    {
        "name": "scopes",
        "description": "What resolves onto an asset and from where: scoped texture bindings, "
                       "block-shape default, target size - with provenance.",
        "inputSchema": {"type": "object", "properties": {
            "asset": {"type": "string"},
        }, "required": ["asset"]},
    },
    {
        "name": "list_textures",
        "description": "Every texture that can be bound, with what it is for (block/model/prop) and its size.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "export_asset",
        "description": "Export a revision as glb/obj/stl/zip/dsl/report. Returns the file path it wrote.",
        "inputSchema": {"type": "object", "properties": {
            "asset": {"type": "string"},
            "format": {"type": "string", "enum": ["glb", "obj", "stl", "zip", "dsl", "report"]},
            "revision": {"type": "string"},
            "to": {"type": "string", "description": "where to write it (default: a temp path)"},
        }, "required": ["asset", "format"]},
    },
    {
        "name": "import_texture",
        "description": "Register a PNG into the texture library without a manual file drop - "
                       "the AI image generator's own door. Optional material/emissive PNGs ride "
                       "along; when the material map is omitted it is AUTO-DERIVED from the "
                       "image's luminance (height normals + roughness), so every imported PNG "
                       "ships a PBR pair.",
        "inputSchema": {"type": "object", "properties": {
            "name": {"type": "string", "description": "the name bindings reference (letters, digits, _ or -)"},
            "image_base64": {"type": "string", "description": "the PNG, base64 (a data: URL prefix is tolerated)"},
            "folder": {"type": "string", "description": "the library folder it belongs to"},
            "target": {"type": "string", "enum": ["model", "block", "prop", "any"]},
            "material_map_base64": {"type": "string", "description": "optional _material.png (RG=normal, B=metallic, A=roughness)"},
            "emissive_map_base64": {"type": "string", "description": "optional _emissive.png"},
        }, "required": ["name", "image_base64"]},
    },
    {
        "name": "query_assets",
        "description": "The library read with the temporal operators: folder + depth, kind lists, "
                       "search, and date filters (modified_within_days, created_within_days, "
                       "date_from, date_to, sort_by=updated_at_desc). 'Everything I built in the "
                       "past 3 days' is one call.",
        "inputSchema": {"type": "object", "properties": {
            "folder": {"type": "string"},
            "depth": {"type": "number", "description": "levels under the folder (0 = the folder itself)"},
            "kind": {"type": "string", "description": "comma-separated tracks"},
            "search": {"type": "string"},
            "modified_within_days": {"type": "number"},
            "created_within_days": {"type": "number"},
            "date_from": {"type": "string", "description": "YYYY-MM-DD"},
            "date_to": {"type": "string", "description": "YYYY-MM-DD"},
            "sort_by": {"type": "string", "enum": ["updated_at_desc", "created_asc"]},
            "limit": {"type": "number"},
            "offset": {"type": "number"},
        }},
    },
    {
        "name": "action_history",
        "description": "THE ACTION LEDGER - every mutation the studio performed, documented: "
                       "bindings, scope settings, worlds, scenes, settings, folders, palettes, "
                       "texture imports, revisions, intakes, plans. Each row says what changed "
                       "(from -> to in meta) and whether it is reversible. Filter by kind, "
                       "date, project, free text.",
        "inputSchema": {"type": "object", "properties": {
            "kind": {"type": "string", "description": "e.g. binding, scope, world, scene, setting, intake"},
            "search": {"type": "string"},
            "date_from": {"type": "string", "description": "YYYY-MM-DD"},
            "date_to": {"type": "string", "description": "YYYY-MM-DD"},
            "limit": {"type": "number"},
        }},
    },
    {
        "name": "undo",
        "description": "Undo the most recent action (the same Ctrl+Z the studio has). "
                       "Every journaled action is reversible - bindings, scopes, worlds, "
                       "scenes, settings, revisions, intakes.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "redo",
        "description": "Redo the most recently undone action.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "set_binding",
        "description": "Bind one colour slot to a texture - on one asset (projectId) or as a "
                       "scoped default (scope='dir:<folder>' / '' for the studio). The value "
                       "may be a texture name or the rich object "
                       "{tex, projection, scale, metallic, roughness, emissive}. Reversible.",
        "inputSchema": {"type": "object", "properties": {
            "hex": {"type": "string", "description": "#RRGGBB"},
            "texture": {"type": "string", "description": "texture name, or empty to clear"},
            "projectId": {"type": "string"},
            "scope": {"type": "string", "description": "dir:<folder> for a scoped default"},
        }, "required": ["hex"]},
    },
    {
        "name": "selfcheck",
        "description": "THE AI EYES: the studio reviews what was built, with tests and "
                       "measurements instead of a feeling. One asset (or a folder, a list of "
                       "assets, or a raw source document not saved anywhere yet) answers with "
                       "a verdict per target, named tests with evidence (compiles, geometry "
                       "policy, boxmodel lint, size-vs-scope, colour slots bound, required "
                       "clips, fx/sfx wiring, bank policy), the measures (bounds in voxels "
                       "AND metres, parts, slots, clips), and the SEEING report - render "
                       "coverage, palette histogram, mirror symmetry, a top-down ASCII "
                       "footprint, and bank telemetry (peak particles, dBFS) for fx/sfx. "
                       "Nothing changes; read-only. Run it after every authoring phase.",
        "inputSchema": {"type": "object", "properties": {
            "asset": {"type": "string", "description": "one asset name or id"},
            "assets": {"type": "array", "items": {"type": "string"}},
            "folder": {"type": "string", "description": "every asset under this folder (limit applies)"},
            "source": {"type": "string", "description": "a raw design document to dry-run - nothing is saved"},
            "eyes": {"type": "boolean", "description": "include the SEEING report (default true)"},
            "limit": {"type": "number", "description": "folder sweep cap, default 24"},
        }},
    },
    {
        "name": "eyes",
        "description": "The rendered 4-angle turnaround PNG of one asset's head revision - the "
                       "actual pixels, so a vision-capable agent can LOOK at what it built. "
                       "Comes back as an image content block plus a text summary of the render "
                       "metrics (coverage, palette, mirror symmetry). Models, props, flora and "
                       "structures get the multi-angle sheet; textures get their own PNG; banks "
                       "answer with a note (their eyes are the selfcheck's telemetry).",
        "inputSchema": {"type": "object", "properties": {
            "asset": {"type": "string"},
        }, "required": ["asset"]},
    },
    {
        "name": "coverage",
        "description": "The required-animation checklist: which rigs have every clip their lock "
                       "demands and which are missing what - the matrix a fill-up-the-animations "
                       "round is written from.",
        "inputSchema": {"type": "object", "properties": {
            "assets": {"type": "array", "items": {"type": "string"}},
            "folder": {"type": "string", "description": "every rig under this folder; blank = the whole library"},
        }},
    },
    {
        "name": "studio_do",
        "description": "THE GENERIC DOOR: run any single plan op against the studio - create, "
                       "compile, animate, customize, delete, copy, move, move_folder, rename, "
                       "resize, restyle, role, scope, settings, slotmap, style_lock, anim_lock, "
                       "blockshape, texture_intent, track, folder, world, cleanup, query... "
                       "The step JSON is one step of the runbook plan format "
                       '(e.g. {"op":"move","assets":["tower"],"folder":"village"}). '
                       "Pass apply=false for a dry-run preview. This is the same executor the "
                       "plan runner uses - full validation, previews and the action ledger.",
        "inputSchema": {"type": "object", "properties": {
            "step": {"type": "object", "description": "one plan step: {op: ..., ...params}"},
            "apply": {"type": "boolean", "description": "false = preview (default true)"},
        }, "required": ["step"]},
    },
    {
        "name": "scene_save",
        "description": "Save a scene - a list of placements ({asset, commit?, pos:[x,y,z], rotY?, scale?, role?}). "
                       "Reversible through the action ledger.",
        "inputSchema": {"type": "object", "properties": {
            "name": {"type": "string"},
            "items": {"type": "array", "items": {"type": "object"}},
        }, "required": ["name", "items"]},
    },
    {
        "name": "animate_prompt",
        "description": "The animation prompt for a model asset's current revision: its real bones, "
                       "pivots, existing clips/fx, and the full motion syntax (rot/pos/scale keys, "
                       "eases, combat events, fx kinds). Read it before writing clips.",
        "inputSchema": {"type": "object", "properties": {
            "asset": {"type": "string"},
            "clips": {"type": "string", "description": "comma-separated clip names wanted; omit for the defaults"},
        }, "required": ["asset"]},
    },
    {
        "name": "animate_apply",
        "description": "Merge animation clips (plus events and fx lines) into a model asset's "
                       "current revision - the geometry is untouched. Returns the compile "
                       "result and the new head revision id.",
        "inputSchema": {"type": "object", "properties": {
            "asset": {"type": "string"},
            "text": {"type": "string", "description": 'animation "name" ... blocks, optionally with fx lines and event lines'},
        }, "required": ["asset", "text"]},
    },
]


def _tool_health(args):
    # (2026.12.23-7) WHY-FIRST: the operator demanded "make sure that the
    # api and the MCP IS WORKING PROPERLY" - and the one thing a health
    # answer could not say was WHICH build answered. /api/health has
    # carried the build stamp all along; the tool dropped it, so an
    # agent could never prove it was talking to the build it was told
    # to expect. It rides the reply now.
    r = _call("GET", "/api/health")
    return (f"Studio is up. Build {r.get('build')}. "
            f"Engine: {r.get('engine')}. Database: {r.get('dbPath')}")


def _tool_list_assets(args):
    # A library with thousands of assets cannot be one tool reply; the
    # query side pages, so the tool pages too. Same parameters, same
    # reply shape, so what a prompt teaches and what a tool returns
    # never disagree.
    import urllib.parse as _u
    q = {k: v for k, v in {
        "what": "assets",
        "folder": args.get("folder") or "",
        "search": args.get("search") or "",
        "track": args.get("track") or "",
        "limit": args.get("limit") or 100,
        "offset": args.get("offset") or 0,
        "order": args.get("order") or "",
    }.items() if v not in ("", None)}
    r = _call("GET", "/api/query?" + _u.urlencode(q))
    rows = []
    for a in (r.get("assets") or []):
        # (2026.12.23-7) WHY-FIRST: the operator demanded the MCP "WORKING
        # PROPERLY" - and this column always printed "updated " with
        # nothing after it, because the /api/query asset rows carry
        # "updated" from a key the bootstrap never fills (their real
        # fresh-stamp key is "updatedAt"; "created" IS carried). Say the
        # stamp that exists, labelled for what it is - a date that is a
        # lie is worse than a shorter line.
        upd = str(a.get("updated") or "")[:10]
        cre = str(a.get("created") or "")[:10]
        when = f"  updated {upd}" if upd else (f"  created {cre}" if cre else "")
        rows.append(f'{a.get("name")}  [{a.get("track")}]'
                    + (f'  in {a.get("folder")}/' if a.get("folder") else "")
                    + when)
    head = f'{r.get("total", 0)} match(es), showing {r.get("returned", "")}.'
    if r.get("next"):
        head += f'  More: offset={r.get("offset", 0) + r.get("count", 0)}.'
    return head + "\n" + ("\n".join(rows) or "(nothing on this page)")


def _tool_catalog(args):
    r = _call("GET", "/api/query?what=catalog")
    tracks = "  ".join(f"{v} {k}" for k, v in sorted((r.get("tracks") or {}).items()))
    folders = "  ".join(f"{f.get('path')}/ {f.get('count')}"
                        for f in (r.get("folders") or [])[:20])
    return (f"{r.get('total', 0)} asset(s).\nBy type: {tracks}\n"
            f"By folder: {folders or '(no folders)'}\n"
            "Page names with list_assets (folder, search, track, limit, offset).")


def _pid_of(name: str) -> str:
    boot = _call("GET", "/api/bootstrap")
    projects = boot.get("projects") or {}
    if name in projects:
        return name
    for pid, p in projects.items():
        if (p.get("name") or "").lower() == str(name).lower():
            return pid
    raise RuntimeError(f"No asset {name!r}. Use list_assets to see the real names.")


def _tool_get_asset(args):
    pid = _pid_of(args["asset"])
    r = _call("GET", f"/api/asset/{urllib.parse.quote(pid)}")
    p = r.get("project") or {}
    head = (p.get("commits") or [{}])[-1]
    out = [f"{p.get('name')}  [{p.get('track') or 'auto'}]"
           + (f"  in {p.get('folder')}/" if p.get("folder") else ""),
           f"head revision {head.get('tag')}: {head.get('status')}"]
    if head.get("report"):
        out += ["", "REPORT (head)", head["report"][:4000]]
    slots = _call("POST", "/api/slots", {"projectId": pid})
    if slots.get("slots"):
        out += ["", "COLOUR SLOTS"]
        out += [f'  {s.get("hex")} x{s.get("count", 0)}'
                + (f'  (bound to {slots["bindings"].get(s.get("hex"))})'
                   if slots.get("bindings", {}).get(s.get("hex")) else "")
                for s in slots["slots"]]
    out += ["", f"{len(p.get('branches') or {})} branch(es), "
           f"{len(p.get('commits') or [])} revision(s)"]
    return "\n".join(out)


def _tool_read_source(args):
    pid = _pid_of(args["asset"])
    r = _call("GET", f"/api/asset/{urllib.parse.quote(pid)}")
    p = r.get("project") or {}
    commits = p.get("commits") or []
    rev = args.get("revision")
    cm = next((c for c in commits if c.get("id") == rev), None) if rev else None
    if cm is None:
        cm = commits[-1] if commits else {}
    return cm.get("dsl") or "(no source)"


def _tool_plan_prompt(args):
    # The slim door: a round that only touches one corner of the studio
    # does not need the whole lecture. Sections left out are never built,
    # so a slim prompt is small AND fast to assemble.
    body = {}
    if isinstance(args.get("sections"), list) and args["sections"]:
        body["sections"] = args["sections"]
    for key in ("folder", "task", "nameLimit"):
        if args.get(key) is not None:
            body[key] = args[key]
    r = _call("POST", "/api/runbook/prompt", body)
    return r.get("prompt") or ""


def _tool_plan_manifest(args):
    r = _call("POST", "/api/runbook/prompt", {"manifest": True})
    lines = [f"The plan prompt's sections (full prompt: {r.get('fullChars', 0)} chars,",
             f"{r.get('totalAssets', 0)} assets in the library):", ""]
    for s in r.get("sections") or []:
        lines.append(f"  {s['id']:<12} {s['chars']:>6} chars  {s['label']} - {s['what']}")
    lines += ["", "Ask plan_prompt with sections=[...] (and folder=..., task=...) to get only those parts.",
              "head is always included - it is the contract of the reply."]
    return "\n".join(lines)


def _tool_validate_plan(args):
    r = _call("POST", "/api/runbook/preview", {"text": args["plan"]})
    return json.dumps(r, indent=2)[:12000]


def _tool_apply_plan(args):
    body = {"text": args["plan"]}
    if args.get("from") is not None:
        body["from"] = args["from"]
    if args.get("to") is not None:
        body["to"] = args["to"]
    r = _call("POST", "/api/runbook/apply", body)
    stops = [s for s in (r.get("steps") or []) if s.get("needsHuman")]
    out = []
    out.append(f'{(r.get("counts") or {}).get("done", 0)} step(s) done'
               + (f', {(r.get("counts") or {}).get("failed", 0)} failed' if (r.get("counts") or {}).get("failed") else ''))
    for s in (r.get("steps") or []):
        mark = "STOP FOR THE HUMAN" if s.get("needsHuman") else ("ok" if s.get("ok") else "FAILED")
        out.append(f'  [{mark}] {s.get("title")}: {s.get("detail", "")[:200]}')
    if stops:
        out += ["", "The plan stopped for the operator. Hand them these instructions:",
                *[f'  - {s.get("title")}: {s.get("message")}' for s in stops]]
    return "\n".join(out)


def _tool_slotmap(args):
    body = {"text": args["mapping"]}
    if args.get("scope"):
        body["scope"] = args["scope"]
    r = _call("POST", "/api/slotmap/apply", body)
    return json.dumps(r, indent=2)[:8000]


def _tool_scopes(args):
    r = _call("POST", "/api/scopes", {"projectId": _pid_of(args["asset"])})
    return json.dumps(r, indent=2)[:8000]


def _tool_list_textures(args):
    # (2026.12.23-7) WHY-FIRST: the operator demanded the MCP "WORKING
    # PROPERLY" - and this tool could never name a single texture: it
    # read boot["textures"], a key /api/bootstrap has never carried, so
    # every answer was the empty-library line even with a full texture
    # shelf. The real read door is the query side's what=textures
    # (storage.usable_textures: authored texture assets + imported PNGs,
    # with the target each is for) - the same list the slotmap prompt
    # teaches from, so tool and prompt can never disagree.
    r = _call("GET", "/api/query?what=textures")
    rows = []
    for t in (r.get("textures") or []):
        line = str(t.get("name") or "")
        target = str(t.get("target") or "").strip()
        if target and target not in ("any", ""):
            line += f"  (for {target}s)"
        if t.get("folder"):
            line += f"  in {t.get('folder')}/"
        rows.append(line)
    if not rows:
        return "(no textures yet - a texture is itself an asset of the texture track)"
    return "\n".join(rows)


def _tool_export(args):
    import tempfile, os
    pid = _pid_of(args["asset"])
    r = _call("GET", f"/api/asset/{urllib.parse.quote(pid)}")
    p = r.get("project") or {}
    head = (p.get("commits") or [{}])[-1]
    cid = args.get("revision") or head.get("id")
    fmt = args["format"]
    data, ctype = _call("GET",
                        f"/api/export/{urllib.parse.quote(pid)}/{urllib.parse.quote(cid or '')}/{fmt}",
                        raw=True)
    path = args.get("to") or os.path.join(tempfile.gettempdir(),
                                          f"{pid}_{cid}.{fmt}")
    with open(path, "wb") as f:
        f.write(data)
    return f"Wrote {len(data)} bytes to {path}"


def _tool_import_texture(args):
    r = _call("POST", "/api/textures/import", {
        "name": args["name"],
        "png": args["image_base64"],
        "folder": args.get("folder") or "",
        "target": args.get("target") or "any",
        "material": args.get("material_map_base64") or "",
        "emissive": args.get("emissive_map_base64") or "",
    })
    return json.dumps(r, indent=2)[:4000]


def _tool_query_assets(args):
    import urllib.parse as _u
    q = {k: v for k, v in args.items() if v not in (None, "")}
    r = _call("GET", "/api/query?" + _u.urlencode(q))
    rows = r.get("assets") or []
    head = (f"{r.get('count', len(rows))} of {r.get('total', '?')} asset(s)"
            + (f" filters={r.get('filters')}" if r.get("filters") else ""))

    def _row(a):
        # (2026.12.23-7) WHY-FIRST: same honest-stamp fix as list_assets -
        # "updated" is empty in the query rows, "created" is real, and
        # the MCP answer must never print a date column that is a blank
        # lie ("make sure ... the MCP IS WORKING PROPERLY").
        upd = str(a.get("updated") or "")[:10]
        stamp = f"updated {upd}" if upd else f"created {str(a.get('created') or '')[:10]}"
        return (f"{a.get('name')} [{a.get('track')}] {a.get('folder') or '(unfiled)'} "
                f"{stamp}")
    return head + "\n" + "\n".join(_row(a) for a in rows)


def _tool_action_history(args):
    r = _call("POST", "/api/actions", {k: v for k, v in args.items() if v})
    rows = r.get("actions") or []
    head = (f"{r.get('count', len(rows))} of {r.get('total', '?')} action(s)"
            + (f" · kinds: {json.dumps(r.get('kinds') or {})}" if not args.get("kind") else ""))
    lines = [head]
    for a in rows:
        lines.append(f"[{a.get('at', '')[:16]}] {a.get('kind')} · {a.get('label')}"
                     + (" · REVERSIBLE" if a.get("reversible") else "")
                     + (" · (undone)" if a.get("undone") else ""))
    return "\n".join(lines)


def _tool_undo(args):
    r = _call("POST", "/api/undo")
    return (f"Undone: {r.get('label')}. {r.get('note', '')}"
            if r.get("ok") else f"Nothing to undo: {r.get('error')}")


def _tool_redo(args):
    r = _call("POST", "/api/redo")
    return (f"Redone: {r.get('label')}. {r.get('note', '')}"
            if r.get("ok") else f"Nothing to redo: {r.get('error')}")


def _tool_set_binding(args):
    if args.get("scope") is not None and not args.get("projectId"):
        r = _call("POST", "/api/scopes/set", {
            "scope": args["scope"], "key": "slot_bindings",
            "value": {args["hex"]: args.get("texture") or ""}})
        return json.dumps(r, indent=2)[:4000]
    pid = args.get("projectId") or _pid_of(args.get("asset") or "")
    r = _call("POST", "/api/slots/bind", {
        "projectId": pid, "hex": args["hex"],
        "texture": args.get("texture") or ""})
    out = {"ok": r.get("ok"), "asset": pid, "hex": args.get("hex"),
           "texture": args.get("texture")}
    return json.dumps(out, indent=2)[:4000]


def _tool_studio_do(args):
    step = args.get("step") or {}
    apply = args.get("apply", True)
    plan = {"format": "db.runbook.v1", "steps": [step]}
    r = _call("POST", "/api/runbook/preview" if not apply else "/api/runbook/apply",
              {"text": json.dumps(plan)})
    return json.dumps(r, indent=2)[:12000]


def _tool_scene_save(args):
    r = _call("POST", "/api/scenes/save", {
        "name": args.get("name") or "", "items": args.get("items") or []})
    return json.dumps({k: r.get(k) for k in ("ok", "id")},
                      indent=2)[:2000] + " (reversible through the action ledger)"


def _tool_animate_prompt(args):
    r = _call("POST", "/api/animate/prompt", {
        "projectId": _pid_of(args["asset"]),
        "clips": args.get("clips") or "",
    })
    fx = r.get("existingFx") or []
    return (r.get("prompt") or "") + (
        "\n\n(existing fx on this asset: " + ", ".join(fx) + ")" if fx else "")


def _tool_animate_apply(args):
    pid = _pid_of(args["asset"])
    r = _call("POST", "/api/animate/apply", {"projectId": pid, "text": args["text"]})
    # The apply endpoint returns a refreshed bootstrap scoped to the asset.
    p = (r.get("projects") or {}).get(pid) or {}
    head = (p.get("commits") or [{}])[-1]
    return json.dumps({
        "ok": r.get("ok"),
        "asset": p.get("name") or args["asset"],
        "status": head.get("status"),
        "headRevision": head.get("id"),
        "note": head.get("note"),
        "anim": head.get("anim"),
    }, indent=2)


def _tool_selfcheck(args):
    body = {}
    for k in ("asset", "assets", "folder", "source", "eyes", "limit"):
        if args.get(k) is not None:
            body[k] = args[k]
    r = _call("POST", "/api/selfcheck/run", body)
    import json as _j
    return _j.dumps(r, indent=2)[:20000]


def _tool_eyes(args):
    pid = _pid_of(args["asset"])
    r = _call("GET", f"/api/asset/{urllib.parse.quote(pid)}")
    p = r.get("project") or {}
    head = (p.get("commits") or [{}])[0]
    cid = head.get("id") or ""
    if not cid:
        return f"{args['asset']} has no revision to render yet."
    png = _call("GET", f"/api/eyes/{urllib.parse.quote(pid)}/{urllib.parse.quote(cid)}",
                raw=True)
    data, ctype = png
    if not data:
        return (f"{args['asset']} ({head.get('track') or 'model'}) has no renderable "
                "geometry in its head revision - its eyes are the selfcheck tool's "
                "telemetry and footprint.")
    import base64
    return {"__content": [
        {"type": "text",
         "text": f"{args['asset']} @ {head.get('tag') or cid} - the 4-angle turnaround "
                 f"({len(data)} bytes PNG). The same revision's measured metrics are in "
                 "the selfcheck tool."},
        {"type": "image", "data": base64.b64encode(data).decode("ascii"),
         "mimeType": "image/png"},
    ]}


def _tool_coverage(args):
    body = {}
    if args.get("assets"):
        boot = _call("GET", "/api/bootstrap")
        ids = []
        for nm in args["assets"][:200]:
            for k, pr in (boot.get("projects") or {}).items():
                if k == nm or (pr.get("name") or "") == nm:
                    ids.append(k)
                    break
        body["assets"] = ids
    if args.get("folder"):
        body["folder"] = args["folder"]
    r = _call("POST", "/api/animate/coverage", body)
    import json as _j
    return _j.dumps(r, indent=2)[:12000]


HANDLERS = {
    "health": _tool_health,
    "list_assets": _tool_list_assets,
        "catalog": _tool_catalog,
    "get_asset": _tool_get_asset,
    "read_asset_source": _tool_read_source,
    "plan_prompt": _tool_plan_prompt,
    "plan_manifest": _tool_plan_manifest,
    "validate_plan": _tool_validate_plan,
    "apply_plan": _tool_apply_plan,
    "slotmap": _tool_slotmap,
    "scopes": _tool_scopes,
    "list_textures": _tool_list_textures,
    "import_texture": _tool_import_texture,
    "query_assets": _tool_query_assets,
    "action_history": _tool_action_history,
    "undo": _tool_undo,
    "redo": _tool_redo,
    "set_binding": _tool_set_binding,
    "studio_do": _tool_studio_do,
    "scene_save": _tool_scene_save,
    "export_asset": _tool_export,
    "animate_prompt": _tool_animate_prompt,
    "animate_apply": _tool_animate_apply,
    "selfcheck": _tool_selfcheck,
    "eyes": _tool_eyes,
    "coverage": _tool_coverage,
}


# --------------------------------------------------- the one setup prompt
# (2026.12.23-7) WHY-FIRST: the operator asked for "a prompt that I CAN
# USE TO TELL MY AI SET IT UP. AND STUFF LIKE THAT." The setup story used
# to live in pieces - MCP_SETUP.md for the MCP half, the tools brief for
# the JSON half, nothing that said how to VERIFY the connection - so
# every fresh chat had to be hand-taught. This is ONE text, generated
# from the live registry and the real routes, served at
# GET /api/setup_prompt and saved as AI_SETUP_PROMPT.md. It is built,
# never hand-written: the tool list is read from TOOLS above, the build
# stamp from studio/http_api.py, and the paths from this file's own
# location - so it cannot name a tool that does not exist.

def _bundle_root() -> str:
    """The folder that holds studio_server.py and mcp_server.py."""
    return str(Path(__file__).resolve().parent.parent)


def _setup_build_id() -> str:
    """The one build stamp /api/health reports (studio/http_api.py)."""
    from studio.http_api import BUILD_ID
    return BUILD_ID


def _tool_oneliners() -> list:
    """Name + one-line purpose per tool, straight off the live TOOLS
    registry - the same list tools/list answers with, so the prompt can
    never advertise a tool the server does not have. The full first
    sentence rides along (no mid-word cuts): a truncated purpose is a
    small lie, and none of these exceeds a line and a half."""
    out = []
    for t in TOOLS:
        first = (t.get("description") or "").strip().split(". ")[0].strip()
        if first:
            first = first.rstrip(".") + "."     # "query.." -> "query."
        out.append(f"  {t.get('name')} - {first}")
    return out


def build_setup_prompt(base_url: str) -> str:
    """The full text an operator pastes into a FRESH AI chat to set the
    studio up. base_url is the studio server's URL (http://127.0.0.1:8765).
    Sections, in order: what this is; MCP connect; HTTP connect; the tool
    catalogue; verify the connection; honesty rules. Every route, tool
    name, path and stamp below comes from the live code."""
    root = _bundle_root()
    build = _setup_build_id()
    mcp_path = root + "/mcp_server.py"
    base = (base_url or "http://127.0.0.1:8765").rstrip("/")

    parts = []
    parts.append(f"""SET UP DESIGNBRIDGE STUDIO - READ THIS FIRST

WHAT THIS IS
DesignBridge Studio is a local-first asset pipeline: a server on this
machine ({base}) with a browser UI, that turns short text design
documents into game-ready 3D models, props, buildings, textures, VFX and
sound banks (glTF 2.0 / obj / stl exports), validated by a real compiler
whose text report an AI can read. Everything runs on 127.0.0.1 - no
cloud, no API key needed to drive it.""")

    parts.append(f"""HOW TO CONNECT - MCP (the proper way)
The studio server must be running FIRST. Start it in the bundle folder:

    python3 studio_server.py
    (default port 8765; check it is up: {base}/api/health)

Then register this bundle's MCP server with any MCP-capable client
(Claude Desktop, Claude Code, Cursor, Windsurf, Zed, ...). The exact
JSON config block (server name + command + args - no env vars needed):

{{
  "mcpServers": {{
    "designbridge-studio": {{
      "command": "python3",
      "args": ["{mcp_path}"]
    }}
  }}
}}

Transport: stdio, newline-delimited JSON-RPC 2.0. Every tool call is
forwarded over HTTP to the studio server above; if the studio runs on
another port, add the argument
    "--studio", "{base}"
to the args list.""")

    parts.append(f"""HOW TO CONNECT - HTTP INSTEAD (if you can curl but not spawn processes)
Base URL: {base}
The most useful doors (a GET is a question, a POST is an action):

  GET  {base}/api/health
       Is the studio up, which engine, which build.
  GET  {base}/api/bootstrap
       The whole studio state in one payload: every asset, folder,
       setting, workspace.
  GET  {base}/api/query?what=assets&limit=100&offset=0
       Page the library (folder=, search=, track=, order=newest narrow
       it; what=catalog is the counts-by-track-and-folder summary).
  GET  {base}/api/runbook/ops
       Every plan op with its fields, grouped by category.
  GET  {base}/api/asset/<id>
       One asset in full: source, compiler report, colour slots,
       branches, revision history.
  POST {base}/api/runbook/prompt
       The PLAN PROMPT: the strata.plan.v2 format with the live library
       baked in. Body {{"task": "...", "sections": [...]}} slims it;
       {{"manifest": true}} lists the sections and their sizes.
  POST {base}/api/runbook/preview
       Dry-run a plan: every step checked against the real library,
       nothing written.
  POST {base}/api/runbook/apply
       Execute a plan. ask_human steps are NOT executed - they come
       back as instructions for the operator.

The one mutation you will actually send (POST {base}/api/runbook/apply,
Content-Type: application/json) - a plan that files a folder, creates a
model asset in it, and asks the operator to look:

{{
  "text": "{{\\"format\\": \\"strata.plan.v2\\", \\"steps\\": [{{\\"op\\": \\"folder\\", \\"path\\": \\"mobs\\"}}, {{\\"op\\": \\"create\\", \\"name\\": \\"my_mob\\", \\"track\\": \\"model\\", \\"folder\\": \\"mobs\\"}}, {{\\"op\\": \\"ask_human\\", \\"title\\": \\"Look at the stage\\", \\"message\\": \\"my_mob was created - check it looks right\\", \\"expect\\": \\"confirm\\"}}]}}"
}}""")

    tools_list = "\n".join(_tool_oneliners())
    parts.append(f"""THE TOOL CATALOGUE (what you get over MCP)
{len(TOOLS)} tools, straight from the live registry:
{tools_list}

Where the full grammar lives:
  - POST {base}/api/runbook/prompt (or the plan_prompt tool): the
    strata.plan.v2 plan format with the live library baked in - the one
    format that drives the whole studio.
  - GET {base}/api/toolsprompt: EVERY JSON the studio accepts, and where
    each lands.
  - GET {base}/api/manuals lists the reference manuals (the prompt
    packer's registry); POST {base}/api/manuals/build packs the ticked
    ones into one prompt.""")

    parts.append(f"""VERIFY THE CONNECTION (do this before anything else)
Call the health tool (MCP), or:
    GET {base}/api/health
A GOOD ANSWER looks like:
    {{"ok": true, "engine": "DESIGNBRIDGE_CORE", "build": "{build}", ...}}
ok must be true, and build must be exactly "{build}" - if the build is
older, say so and stop: the studio was not restarted after the upgrade.
If nothing answers, the studio server is not running - say so and stop.
Then call list_assets (or GET {base}/api/query?what=assets) to see the
REAL library before you plan anything.""")

    parts.append(f"""HONESTY RULES (binding)
1. If the studio is not reachable, SAY SO and stop. Never invent
   library contents, asset names, folders, textures or reports.
2. Real asset names only - take them from list_assets /
   GET {base}/api/query?what=assets. If you do not have the library
   page, ask for it (or call for it) instead of guessing.
3. Always validate_plan (or POST {base}/api/runbook/preview) before
   apply_plan. Show what failed instead of editing silently.
4. ask_human steps are for the operator. Hand them over verbatim;
   never answer one yourself.
5. Everything stays on this machine - do not send studio data anywhere
   else.""")

    return "\n\n\n".join(parts) + "\n"


# ------------------------------------------------------------------ the protocol

def _result(req_id, result):
    return json.dumps({"jsonrpc": "2.0", "id": req_id, "result": result})


def _error(req_id, code, message):
    return json.dumps({"jsonrpc": "2.0", "id": req_id,
                       "error": {"code": code, "message": message}})


def handle(message) -> str:
    """One JSON-RPC message in, one line out (or '' for notifications)."""
    if not isinstance(message, dict):
        return _error(None, -32600, "not an object")
    method = message.get("method")
    req_id = message.get("id")

    if method == "initialize":
        return _result(req_id, {
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": {"tools": {}},
            "serverInfo": SERVER_INFO,
        })
    if method in ("notifications/initialized", "notifications/cancelled"):
        return ""
    if method == "ping":
        return _result(req_id, {})
    if method == "tools/list":
        return _result(req_id, {"tools": TOOLS})
    if method == "tools/call":
        params = message.get("params") or {}
        name = params.get("name")
        args = params.get("arguments") or {}
        fn = HANDLERS.get(name)
        if not fn:
            return _result(req_id, {"content": [{"type": "text",
                                                 "text": f"Unknown tool {name!r}. "
                                                         f"Available: {', '.join(sorted(HANDLERS))}"}],
                                   "isError": True})
        try:
            text = fn(args)
            if isinstance(text, dict) and "__content" in text:
                return _result(req_id, {"content": text["__content"]})
            return _result(req_id, {"content": [{"type": "text", "text": str(text)}]})
        except Exception as exc:
            return _result(req_id, {"content": [{"type": "text",
                                                 "text": f"{type(exc).__name__}: {exc}"}],
                                   "isError": True})
    if req_id is None:
        return ""            # some other notification
    return _error(req_id, -32601, f"method not found: {method}")


def serve(studio_url: str):
    global STUDIO
    STUDIO = studio_url.rstrip("/")
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            out = _error(None, -32700, "parse error")
        else:
            out = handle(message)
        if out:
            sys.stdout.write(out + "\n")
            sys.stdout.flush()


def main():
    parser = argparse.ArgumentParser(
        description="DesignBridge Studio as MCP tools (stdio). "
                    "The studio server (studio_server.py) must be running.")
    parser.add_argument("--studio", default="http://127.0.0.1:8765",
                        help="URL of the running studio server")
    args = parser.parse_args()
    serve(args.studio)


if __name__ == "__main__":
    main()
