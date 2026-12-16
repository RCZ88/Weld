"""Role-based prompt packs.

One shelf of prompts serves a chat artist well, but three very different
readers were all getting the same page: a chat model that draws, a coding
agent that wants to drive the studio itself, and an automation planner that
only ever writes plans. A ROLE is a curated briefing for one of them: a
header saying who it is for, the prompts that reader actually needs, and -
for the coding agent - a full zero-context reference (what the studio is,
the protocols, the local HTTP API) so an agent that has never seen this
app can still operate it.

Roles are defined here; the prompt bodies stay in their existing builders
(prompts.py, prompts_batch.py, runbook.py) so a role can never drift from
what the doors actually accept.
"""

import json
import urllib.parse

from studio.guides import BRIEF_GUIDE, LIGHTING_GUIDE, SYSTEM_CONTEXT
from studio.prompts_batch import blockshapes_prompt, slotmap_prompt_batch
from studio.runbook import runbook_prompt

# ---------------------------------------------------------------- roles

ROLES = {
    "artist": {
        "title": "CHAT ARTIST",
        "icon": "brush",
        "who": "A chat model you talk to about one asset at a time. This is the default.",
        "shelf": ["context", "briefguide", "asset", "slotmap", "animate", "selfcheck"],
    },
    "automation": {
        "title": "AUTOMATION PLANNER",
        "icon": "route",
        "who": "A model that plans: give it the plan prompt once and it answers with whole "
               "plans - stages, machine steps and ask_human stops - instead of one asset "
               "at a time.",
        "shelf": ["context", "plan", "slotmap", "jsonpick", "rename"],
    },
    "texture": {
        "title": "MATERIALS SPECIALIST",
        "icon": "texture",
        "who": "A model that works the materials side: texture documents, colour-to-texture "
               "bindings, and folder-level defaults.",
        "shelf": ["context", "asset", "slotmap", "blockshapes"],
    },
    "worldbuilder": {
        "title": "WORLD BUILDER",
        "icon": "domain",
        "who": "A model that builds structures: block plans, zones, lighting and the "
               "structure grammar.",
        "shelf": ["context", "lighting", "blockplan", "zones", "asset"],
    },
    "coder": {
        "title": "CODING AGENT (ZERO CONTEXT)",
        "icon": "terminal",
        "who": "An agent that can run commands or write code and has never seen this "
               "studio. It gets the whole system in one briefing: what the studio is, "
               "the document grammars, the JSON protocols, the local HTTP API, and how "
               "to check its own work.",
        "shelf": ["coderbrief"],
    },
}


def roles_list() -> list:
    return [{"id": k, "title": v["title"], "icon": v["icon"], "who": v["who"]}
            for k, v in ROLES.items()]


# ---------------------------------------------------------------- the coding brief

_API_ROUTES = [
    ("GET",  "/api/bootstrap", "the whole library, slim: every asset's head revision, folders, projects"),
    ("GET",  "/api/asset/<id>", "one asset with its full revision and chat history"),
    ("POST", "/api/runbook/preview", "validate a plan without writing; body {text, from?, to?}"),
    ("POST", "/api/runbook/apply", "execute a plan (or a slice); body {text, from?, to?}"),
    ("POST", "/api/runbook/prompt", "the plan prompt with the real state baked in"),
    ("POST", "/api/slotmap/preview", "validate a colour->texture mapping; body {text, scope?}"),
    # (2026.12.15-4) THE LIVE COMPILER - the real judge on a draft, in memory.
    ("POST", "/api/lint", "compile a DRAFT without saving it; body {source}. Returns {status: PASS|FAIL, kind, bounds, errors: [{line, message, fix}], warnings}. This is what the SOURCE tab's LIVE chip runs as you type"),
    ("POST", "/api/slotmap/apply", "apply it; scope 'dir:<path>'/'prj:<id>'/'global' writes a default"),
    ("POST", "/api/compile", "compile a document as the next revision of an asset"),
    ("POST", "/api/scopes", "what resolves onto an asset and from where"),
    ("POST", "/api/scopes/set", "set a scoped default: slot_bindings, blockshape, target_size, style, anim_lock, export_formats"),
    ("GET",  "/api/mesh/<pid>/<cid>", "real triangles for a revision (positions, colours, groups)"),
    ("GET",  "/api/thumb/<pid>/<cid>", "a rendered PNG of a revision"),
    ("GET",  "/api/export/<pid>/<cid>/<fmt>", "export a revision: glb, obj, stl, zip, dsl, report, jpg, sfx (the sound bank as .wav), vfx (the visual effects bank as .json), mapped (the settings' per-track format)"),
    ("GET",  "/api/export/bulk.zip?ids=a,b&fmt=obj", "export a set (fmt=mapped uses the settings' per-track format per asset)"),
    ("POST", "/api/textures/import", "import a PNG texture (multipart)"),
    ("GET",  "/api/health", "is the server up"),
]


def _routes_block(base="http://127.0.0.1:8765"):
    L = ["", "THE LOCAL HTTP API (the studio server, already running)",
         f"  Base URL: {base}   - JSON in, JSON out; no auth, it is your own machine.",
         "  If you can run commands, curl it directly. If you cannot, write the",
         "  plan JSON and the operator pastes it - both are first-class."]
    for method, path, what in _API_ROUTES:
        L.append(f"  {method:<5} {path}")
        L.append(f"        {what}")
    return L


def coder_brief(storage, payload: dict) -> str:
    """The zero-context system briefing for a coding agent.

    It assumes nothing: what the studio is, what a document is, the four
    tracks, the plan protocol, the API, and how to verify its own work by
    compiling. Written to be pasted as the FIRST message of an agent
    session."""
    base = payload.get("base") or "http://127.0.0.1:8765"
    sim_projects = sorted(
        ((p.get("name") or pid, p.get("track") or "auto", p.get("folder") or "")
         for pid, p in (storage.get_bootstrap_state().get("projects") or {}).items()),
        key=lambda x: x[0].lower())[:60]

    L = [
        "You are operating DESIGNBRIDGE STUDIO, a local-first CAD tool for",
        "game-ready 3D assets, on the operator's machine. This briefing is the",
        "whole manual: read it once and you can drive everything.",
        "",
        "WHAT THE STUDIO IS",
        "  Assets are not meshes you sculpt - they are TEXT DOCUMENTS in small",
        "  domain grammars that the studio compiles into real geometry:",
        "    model      a voxel rig: bones and cuboid BOXES only, colours,",
        "               pivots, sockets, animation clips, fx and sfx",
        "    prop       swept solids: cylinders, boxes, lathes with a colour each",
        "    texture    a 16x16 pixel-art recipe (symbols, dithering, ramps)",
        "    structure  a building as voxel cells with materials and lighting",
        "    flora      organic trees and plants (trunk, canopy, moss, vines)",
        "    sfx        a sound bank: named cues by synthesis, previewed",
        "               in the studio, exported as real .wav files",
        "    vfx        a visual effects bank: named particle effects by",
        "               recipe (spark, burst, ring, smoke, aura...), previewed",
        "               live, exported as engine-readable JSON",
        "  (2026.12.6-4: STRATA models are BOXES ONLY - rule strata.geometry.v1.",
        "  Round masses are stepped box profiles; cyl/sphere/dome/cone/wedge/",
        "  hexagon/ngon/prism are refused at the door unless an operator opens",
        "  a non-STRATA scope with the model-geometry setting.)",
        "  Every compiled revision is kept (git-style branches and history),",
        "  exportable as glb/obj/stl/boxmodel.json, with a real compiler report.",
        "",
        "THE ASSETS THAT EXIST RIGHT NOW",
    ]
    if sim_projects:
        for name, track, folder in sim_projects:
            L.append(f"  {name}  [{track}]" + (f"  in {folder}/" if folder else ""))
    else:
        L.append("  (the library is empty)")
    L += [
        "",
        "HOW YOU DO WORK: THE PLAN PROTOCOL",
        "  You act by writing ONE JSON object - a plan - that the studio",
        "  executes. Never invent your own format; use exactly this:",
        '    {"format": "strata.plan.v2", "steps": [ {"op": "...", ...}, ... ]}',
        "  Ops: stage (a page), ask_human (STOP for the operator: expect",
        "  confirm|checklist|choice|text), note, open (put assets on the stage),",
        "  folder, create, compile (a full document), slotmap (colour->texture),",
        "  scope (folder/project defaults), texture_intent, animate, rename,",
        "  move, track, blockshape.",
        "  Ask the server for the plan prompt (POST /api/runbook/prompt) -",
        "  it teaches every op and lists the real assets, colours and textures.",
        "  It comes in sections: POST {\"manifest\": true} lists them with their",
        "  sizes, then ask with {\"sections\": [...], \"folder\": \"...\", \"task\":",
        "  \"...\"} for a prompt scoped to this round - only the asked-for parts",
        "  are built. MCP agents: plan_manifest, then plan_prompt.",
        "  After a run, the operator can paste back a strata.plan.status.v1",
        "  block: every step's outcome plus their answers at your stops. Plan",
        "  the next round from that.",
        "",
        "COLOUR-TO-TEXTURE BINDINGS",
        "  Geometry carries vertex colours; textures bind to those colours,",
        "  outside the document:",
        '    {"format":"strata.slotmap.v2","assets":[{"asset":"name",',
        '     "bind":{"#RRGGBB":"texture_name"}}]}',
        "  A binding can also be a folder/project default (the scope op or the",
        "  scope field on /api/slotmap/apply).",
    ]
    L += _routes_block(base)
    L += [
        "",
        "CHECK YOUR OWN WORK",
        "  POST /api/runbook/preview with your plan before you hand it over:",
        "  every step is validated against the real library (names, colours,",
        "  textures, grammar) and the answer says exactly what will run. A",
        "  compile step that fails is still filed with its report - read the",
        "  report, fix the document, compile again, all inside one plan.",
        "",
        "RULES",
        "  - Name assets exactly as they exist (case included).",
        "  - Documents must be complete and grammatical; a half document is a",
        "    failed compile, not a smaller asset.",
        "  - Never invent texture names or colours - the plan prompt lists them.",
        "  - Machine work belongs in steps; anything needing a human eye",
        "    belongs in an ask_human stop.",
        "  - The server is the operator's own machine. Nothing leaves it.",
    ]
    return "\n".join(L)


# ---------------------------------------------------------------- dispatch

def role_prompt(storage, role_id: str, payload: dict) -> str:
    """Build the briefing for one role. Returns '' for unknown roles."""
    payload = payload or {}
    if role_id == "coder":
        return coder_brief(storage, payload)
    if role_id == "automation":
        # The planner's core is the plan prompt itself; the role header just
        # frames who it is for.
        head = [
            "You are being used as an AUTOMATION PLANNER for DesignBridge Studio.",
            "Answer with whole plans, not single assets - the format is taught",
            "below. When the operator pastes back a strata.plan.status.v1 block,",
            "plan the next round from it.",
            "",
        ]
        return "\n".join(head) + runbook_prompt(storage, payload)
    if role_id == "texture":
        head = [
            "You are being used as a MATERIALS SPECIALIST for DesignBridge Studio:",
            "texture documents, colour-to-texture bindings, folder defaults.",
            "",
        ]
        targets = storage.slotmap_targets((payload.get("workspaceId") or ""), limit=60)
        textures = storage.usable_textures()
        if targets:
            body = slotmap_prompt_batch(
                targets, textures,
                "every asset listed below (the operator will say if it is fewer)")
        else:
            body = ("(No models or props with colour slots exist yet - a texture "
                    "the operator compiles first can be bound once a model follows.)")
        return "\n".join(head) + body
    if role_id == "worldbuilder":
        head = [
            "You are being used as a WORLD BUILDER for DesignBridge Studio:",
            "structures, block plans, zones and lighting.",
            "",
            LIGHTING_GUIDE,
            "",
        ]
        return "\n".join(head)
    # artist / default: the standing system context
    return SYSTEM_CONTEXT
