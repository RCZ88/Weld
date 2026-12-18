<div align="center">

<img src="docs/logo.svg" alt="The DesignBridge mark: three voxel cubes bridging two piers" width="72">

# DesignBridge

**Give any text-only AI a real asset pipeline.**

ChatGPT, Gemini, Claude, or a local 7B model writes a short declarative design. DesignBridge compiles it into game-ready textures, animated 3D models, particle effects, sound banks and printable props — with a text report the model can read and a real PNG you can see.

No tool calling. No API key. No third-party packages. No GPU needed to compile.

[![Python 3.8+](https://img.shields.io/badge/Python-3.8%2B-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![Dependencies: zero](https://img.shields.io/badge/dependencies-zero-2ea44f?style=flat-square&logo=python&logoColor=white)](#zero-dependencies)
[![glTF 2.0](https://img.shields.io/badge/glTF-2.0-F5A623?style=flat-square&logo=gltf&logoColor=white)](https://www.khronos.org/gltf/)
[![SQLite](https://img.shields.io/badge/SQLite-WAL-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://sqlite.org/)
[![LLM agnostic](https://img.shields.io/badge/LLM-agnostic-8A2BE2?style=flat-square)](https://en.wikipedia.org/wiki/Large_language_model)
[![MCP](https://img.shields.io/badge/MCP-23%20tools-6E56CF?style=flat-square)](#the-mcp-server-an-agent-that-operates-the-studio)

[The studio tour](#the-studio-feature-by-feature) · [The batch system](#the-batch-system) · [The JSON system](#the-json-system) · [Mapping detail](#mapping-detail) · [Quick start](#quick-start) · [What's new](#whats-new)

<img src="docs/studio-overview.jpg" alt="DesignBridge Studio: the library pod on the left, the 3D stage in the middle, the workbench on the right, the console dock at the bottom" width="100%">

*The studio — asset library on the left, the kind-routed 3D stage in the middle, the AI round-trip workbench on the right, the console and camera dock at the bottom.*

</div>

---

## The studio, feature by feature

Every screenshot below is the real studio, captured from a running build. The workspace shown throughout is one five-document paste (a texture, a VFX bank, a sound bank, a model, a slotmap) — the same example the [batch system](#the-batch-system) section walks through.

### The stage routes by what the asset IS

Put a model on stage and you get the mesh viewport. Put a **VFX bank** on stage and the stage becomes a dark particle theatre with a transport bar. Put a **sound bank** on and you get its waveform totem. The renderer is chosen by the asset's own kind — never a fallback wireframe box.

<img src="docs/stage-model.jpg" alt="The gate_keeper_sentinel voxel model on the studio stage, with the library pod and the workbench" width="100%">

*A model on stage — bones, animation clips, and the audiovisual footprint (4 FX, 3 SFX cues it can fire) riding the same payload the engine gets.*

<img src="docs/stage-vfx.jpg" alt="A VFX bank on stage: dark backdrop, particle emitters, transport bar with play, loop and slow-motion" width="100%">

*A VFX bank on stage — the dark `#111418` backdrop additive particles read against, a calibrated ground grid (16 vox = 1 m), and the TRANSPORT BAR: play / pause / loop, **0.25× slow motion** for impact timing, the SHOWCASE HOST PICKER (which model, which socket or bone, which clip), TRIGGER ON ANIM EVENT, and the ACTIVE STAGE STACK that fires pinned cues together on one beat.*

The bank's own `showcase` directive wires the stage to a real rig:

```text
vfxbank arc_overlord_fx
  showcase gate_keeper_sentinel socket=ram_tip anim=ram_thrust loop=true
  fx zap_ram bolt color=#1CE8FF segments=7 jitter=2.4 branch=2 flicker=40
  group impact_arc_overload
    layer flash color=#FFFFFF size=7.0 life=0.10 delay=0.00
    layer bolt  color=#1CE8FF segments=7 jitter=2.4 count=4 life=0.18 delay=0.01
    layer spark color=#FFE28A size=1.2 count=14 life=0.5 delay=0.02 drag=1.4
```

The transport poses the host rig through the clip and fires the bank's cues at the event frames — the same engines the game events use. A model's animation may fire cues that live in a bank by name (`event hit t=0.22 fx=impact_arc_overload sfx=hit_heavy at=ram_tip`), and the compound group lands with its millisecond layer choreography intact.

### The BANK inspector

Banks left the BUILD tab's last 120 pixels entirely. The BANK tab is a full-height, internally scrollable inspector — a fixed header (PLAY ALL SEQ, PLAY STACKED, the JSON/WAV export, prefix filter pills) and one expandable card per cue.

<img src="docs/bank-tab.jpg" alt="The BANK tab: four cue cards including a compound group, with play, loop and stage-pin buttons and inline parameter sliders" width="100%">

*Every cue is a card: play, loop, **+ STAGE** pinning, inline parameter sliders, and the fx mini previews riding the shared render loop. Compound groups render as their own cards with their layers and their `delay=` offsets visible. The tab auto-selects whenever a bank is open.*

One audio engine serves everything: a shared `AudioContext` resumed on the session's first gesture (so the first PLAY is heard, not sacrificed to the autoplay policy), cues pre-decoded at compile time, and the animation scrubber fires the events it crosses — drag to the hit frame and the hit lands.

### The AI round trip

The workbench is the loop: copy the engineered prompt, paste the reply, read the report. Every surface that talks to an AI — build, animate, restyle, settings, world, scene, banks — has its own prompt with a paste door on the same card.

<img src="docs/round-trip-workbench.jpg" alt="The CAD prompt engine: modes, the ask row, the current design and the copy/paste doors" width="100%">

*The prompt workbench — EDIT / NEW TAKE / FIX ERR modes, AUTO-FORK, and the two-step round trip on one screen. The prompt always states the real folder tree, the style lock, the shape budget and the bank vocabulary in force, so replies land filed somewhere that exists, in scope, in budget.*

A prompt that comes back **too big for a chat paste** is split into numbered `.txt` files automatically — the SESSION CONTEXT, the REPORT and the world prompt all respect the operator-set maximum (counted in characters or words), so no chat ever truncates the tail.

### THE BATCH SYSTEM

One paste can carry a whole content drop — models, structures, textures, VFX banks, sound banks, and a slotmap — in any order, in any mix:

````text
```texture plate_rust
fill #5a5f66
noise 0.18 scale=3
veins #6b4a2a width=0.6 density=0.4
```

```vfxbank arc_overlord_fx
  showcase gate_keeper_sentinel socket=ram_tip anim=ram_thrust loop=true
  fx trail_arc_slash trail color=#1CE8FF color2=#FFFFFF size=2.2 count=10 life=0.24
```

```soundbank plate_impacts_sfx
  sfx hit_zap laser dur=0.12 gain=0.5
  group hit_heavy
    layer thump wave=triangle freq=140 freq2=28 dur=0.18 gain=0.75 delay=0.00
```

```model gate_keeper_sentinel
  bone hips
    box from=(-5,10,-4) to=(5,18,4) color=#3f4652
  bone arm_r parent=torso
    box from=(7,20,-2) to=(10,34,2) color=#3f4652
  socket ram_tip bone=arm_r offset=(0,12,0)
  animation ram_thrust
    key arm_r t=0 rot=(0,0,0)
    key arm_r t=0.22 rot=(-72,0,0)
    event hit t=0.22 fx=impact_arc_overload sfx=hit_heavy at=ram_tip
```

```json
{ "format": "strata.slotmap.v2",
  "assets": [ { "asset": "gate_keeper_sentinel",
    "bind": { "#5A5F66": { "tex": "plate_rust", "projection": "triplanar",
                            "metallic": 0.8, "roughness": 0.45 } } } ] }
```
````

What the compiler does with it:

- **Split by fences, named or bare.** A fence that NAMES its document (```` ```vfxbank arc_overlord_fx ````), a JSON fence carrying a slotmap, and bare declarations all split correctly — the old splitter stopped at the first space and mangled five-fence batches.
- **Compile in dependency order.** Textures first, then banks, then geometry (models / props / structures), then the slotmap binds onto the models that just compiled. Four passes, one paste.
- **Report as a ribbon, not a wall.** A compact horizontal summary — `ALL (5) · TEXTURE 1 · VFX 1 · SFX 1 · MODEL 1` pills plus grouped PASS/FAIL name chips, click-to-inspect, capped at 112 px — above the per-document list.
- **Failures are filed, not dropped.** A document that fails is still recorded with its diagnostics; a failed revision is information the AI can fix.

Duplicate names never overwrite silently: the intake asks per name — ADD AS NEW VERSION, CREATE A COPY, REPLACE, or SKIP — or applies one choice to the whole batch. Every paste lands in the import ledger and the action ledger, and one undo rolls the whole paste back.

### SCOPE & BATCH — folder-wide work, one door

Folder-wide work used to mean clicking through every asset. The SCOPE view is a dedicated surface: pick the folder, pick the recursion depth (`THIS FOLDER / +1 / +2 / ALL SUBFOLDERS`, with a live matched count), and four isolated audits open.

<img src="docs/scope-batch-view.jpg" alt="The SCOPE and BATCH view: folder picker, recursion depth, and the four audit sub-tabs" width="100%">

*The four sub-modules: **TEXTURE SLOTMAPS** (the batch bind, previewed per asset), **ANIMATIONS** (the required-clips matrix, with SELECT ALL INCOMPLETE and one ANIMATE-A-REVISION batch round for everything missing), **VFX & SFX POLICY** (required triggers, palette, particle caps, gain headroom, showcase links, broken event references), and **STYLE & BUDGET** (complexity and part ceilings, with a one-click snap of off-palette colours to the nearest LUT entry) — plus COMPILE SCOPE, which re-verifies the whole subtree in dependency order with the audit verdicts attached.*

Folders are scopes. Every folder can carry a `.designbridge.scope.json` — style, shape budget (`default_complexity`, `max_parts`, `require_watertight`, `voxel_scale`), required animations, `vfx_policy`, `sfx_policy`, default slotmap, export formats — and scopes deep-merge up the ancestor ladder, closest wins. The audit judges against the same ladder the prompts state, so the prompt and the verdict can never disagree.

### Time, history, and THE ACTION LEDGER

Every asset revision carries `created_at` / `updated_at` (ISO-8601, in the asset meta and the project index), and every query door accepts temporal predicates: `modified_within_days`, `created_within_days`, `date_from`, `date_to`, `folder` + `depth`, `kind` lists, `sort_by=updated_at_desc`. "Everything I built in the past 3 days" is one call — for you or for an AI.

<img src="docs/hist-calendar-ledger.jpg" alt="The TIME tab: the activity calendar with kind-coloured dots and counts, and the action ledger with kind chips and BACK TO HERE rows" width="100%">

*The slab's **TIME** tab opens with the **ACTIVITY CALENDAR** — a 7-column month grid with kind-coloured activity dots and counts, TODAY / 24H / 3D / 7D quick pills, click-and-drag day ranges, and SELECT RANGE / EXPORT ZIP / SEND TO SCOPE on whatever the range matches. The undo journal's modal carries an **OPEN THE TIMELINE** door straight to it.*

For the AI's side of time, the **VERSIONS** window has **LATEST-STATE PROMPT**: one copy that hands the next round the build, the moment, the last project commit, and every asset's newest head revision with its stamps — plus the contract sentence that binds the round to exactly those heads, and the SINCE / UNTIL / ON date predicates for any other moment.

Below the calendar, **THE ACTION LEDGER** — one memory for every mutation the studio performs. Slot bindings, scoped settings, style locks, world saves and ops, scenes, studio settings, folders, palettes, texture imports (the previous PNG's bytes ride the undo op), block shapes, checkouts, commit labels, revisions, intakes — every one lands as a row: kind, label, when, the projects it touched, a from→to record, and whether it is reversible. Kind chips filter, search finds, and **BACK TO HERE** on any reversible row walks the stack back to that moment. `undo()` / `redo()` mark the rows, so "what did I undo" is a query, not a guess. The same ledger answers over HTTP (`/api/actions`) and MCP (`action_history`, `undo`, `redo`).

### THE PROMPTS SYSTEM — the manual packer

Every round the studio runs is a prompt with a paste door. When you want the opposite — pure instruction OUT to an AI chat that already has context, nothing coming back — the MANUAL PACKER assembles it: tick the manuals (model grammar, texture recipes, animations, styles, world ops, moving items, banks, MCP), add an optional note, and copy one combined prompt.

<img src="docs/manual-packer-selected.jpg" alt="The manual packer: a searchable, grouped list of manuals with three ticked, showing the violet selected state and the IN THE PROMPT chips" width="100%">

*Grouped, searchable (search "move" and "moving" finds the moving-items manual), and honest about size — the footer counts manuals, characters and an estimated token count before you copy. Ticked rows are unmistakable: violet fill, ring, check and the IN THE PROMPT chip. The selection survives a reload; nothing is ever expected back.*

### THE ERROR CENTER — one pill, every scope

Errors are key material for the next AI round, not decorations that vanish after five seconds — and not three separate pills fighting for the top bar. The header carries exactly **ONE errors pill**, counting every scope: RUNTIME failures plus the LIBRARY's failing head revisions, with the breakdown in the tooltip. The project button wears the library's health as a small red dot; the open asset's own compile state stays in the pill beside its name.

<img src="docs/error-center-dragged.jpg" alt="The error center drawer, dragged to the middle of the screen, showing a compile error with COPY, GO TO SOURCE and PASTE A FIX buttons and the drag handle" width="100%">

*Inside the drawer, two scoped sections sit above the runtime journal. **LIBRARY**: the census of failing head revisions per folder and per asset, each row a door — FIX FOLDER, FIX EVERYTHING, COPY THE LIST. **THIS ASSET**: the open asset's own error lines, COPY PROBLEMS, GO TO REPORT. Then the journal itself — every RUNTIME entry: the full detail text (selectable), WHEN, WHERE it surfaced, and three doors — **COPY** (the whole error, formatted for an AI), **GO TO SOURCE** (reopens the window it came from), **PASTE A FIX** (opens the paste door that round-trips it, when the surface has one). History keeps the last 100 dismissed entries, searchable. The drawer is **draggable** — grab its header and put it anywhere; double-click the grip and it re-docks. MUTE stops the auto-open, never the capture.*

### Panels, anchored popovers, and CLEAN UI

Popovers belong to their anchors: the bottom console's pop UP from their buttons, the top bar's hang DOWN beneath them — never free-floating chrome. Every floating surface is listed in the PANELS popover, and one button re-arranges the whole studio.

<img src="docs/panels-clean-ui.jpg" alt="The PANELS popover hanging down from the header caret, listing the error center, the dock popovers and the clip hover preview with dock and open doors" width="100%">

*The PANELS popover — one row per managed surface: where it lives, whether it floats where you left it, and DOCK / OPEN doors. **CLEAN UI** (the broom button in the header, or the command palette) re-docks every dragged panel, closes the transient surfaces — context menus, popovers, the palettes, hover cards — and springs the side pods back to their default widths. One beat, the whole studio tidy. Panel positions persist per panel, per session.*

### AI PROVIDERS & MCP — keys in a real vault

The technical half of the studio has its own configuration room: provider cards for **opencode**, **Ollama**, and any OpenAI-compatible endpoint, plus the MCP server an agent plugs into.

<img src="docs/ai-providers-mcp.jpg" alt="The AI PROVIDERS and MCP settings panel: the vault status card, three provider cards, and the MCP section with tool list and client config snippets" width="100%">

*THE KEY VAULT: an API key typed into a card is saved **encrypted at rest** — PBKDF2-HMAC-SHA256 key derivation, an HMAC counter-mode keystream, encrypt-then-MAC integrity, file permissions 0600 — and everything after that shows only the mask (`s...EF56`). Keys never sit in the SQLite settings table, in `settings.json`, in an export, or in a screenshot of the page. The old plaintext `llmApiKey` setting is migrated into the vault and scrubbed on first contact.*

Each card: endpoint, model, enabled, the key (write-only, with a SHOW peek at what you just typed), **CLEAR KEY**, and **TEST CONNECTION** — which actually talks to the provider (Ollama's own `/api/tags` health door with the model list back; a one-token chat ping for the OpenAI-compatible ones) and reports the latency and whether the model name is real. The ACTIVE card is the one the studio's direct relay dials, and switching it re-syncs the ENGINE & RELAY panel — one truth, two doors.

#### The MCP server — an agent that operates the studio

Prompt ping-pong exists because most AI chats cannot reach a local tool. Agents that can — Claude Desktop, Claude Code, Cursor, Windsurf, Zed, any MCP client — get the studio's real operations as 23 tools: `list_assets`, `get_asset`, `read_asset_source`, `plan_prompt`, `validate_plan`, `apply_plan`, `studio_do` (any plan op through the same executor), `slotmap`, `set_binding`, `scopes`, `list_textures`, `import_texture`, `query_assets`, `action_history`, `undo`, `redo`, `scene_save`, `animate_prompt`, `animate_apply`, `export_asset`, `catalog`, `health` and more. No logic lives in the adapter on purpose — the HTTP API is the one implementation, so the two can never disagree.

```json
{
  "mcpServers": {
    "designbridge-studio": {
      "command": "python3",
      "args": ["/ABSOLUTE/PATH/TO/mcp_server.py"]
    }
  }
}
```

Start the studio first (`python3 studio_server.py`), point an MCP client at `mcp_server.py`, and the hammer icon appears. The settings page carries the exact snippets for Claude Desktop, Claude Code and Cursor with one-click copies. Full setup: [MCP_SETUP.md](MCP_SETUP.md).

---

## The JSON system

The studio's second language. Every interchange with an AI that can produce JSON — queries, plans, settings, slotmaps, world ops, tool contracts — is a versioned `db.*` document with one parser, one validator and one applier each. Explicit fields over implicit chains, every scope named, nothing silently dropped. The full catalogue lives in [JSON_FORMATS.md](JSON_FORMATS.md).

| Format | What it carries | Doors |
|---|---|---|
| `db.settings.v1` | The whole settings tree — palette, animation defaults, scoped defaults, export mapping, engine — one section per scope | `/api/settings/ai`, `/api/settings/ai/apply`, the AI chip on every settings card |
| `strata.slotmap.v2` | Texture bindings per asset; each slot may be a rich object — `{"tex", "projection": "triplanar" / "box" / "uv", "scale", "metallic", "roughness", "emissive"}` | `/api/slotmap/apply`, the bind modal, scoped defaults, MCP `slotmap`, `set_binding` |
| `db.plan.v1` | The runbook: ordered ops — create, compile, restyle, resize, animate, customize, move, rename, scope, settings, slotmap, world, cleanup, query, scene | `/api/runbook/preview`, `/api/runbook/apply`, PLAN STUDIO, MCP `apply_plan`, `studio_do` |
| `db.world.ops.v1` | Block-world operations with an expression language (compile-checked, with diagnostics) | `/api/world/apply`, the WORLD surface |
| `db.query.v1` | The read side: `what`, `folder` + `depth`, `kind` lists, `search`, temporal predicates, `order` | `/api/query` (GET and POST), the plan `query` op, MCP `query_assets` |
| `db.providers.v1` | AI provider profiles (endpoints, models, enabled) — keys live in the vault, never in the document | `/api/settings/providers` |
| `db.vault.v1` | The encrypted key store itself | `studio/vault.py` (no HTTP door reads keys back) |

A temporal query, exactly as an AI would send it:

```json
{ "op": "query", "what": "assets", "folder": "STRATA/MOBS/S0", "depth": 2,
  "kind": ["model", "vfxbank"], "modified_within_days": 3,
  "sort_by": "updated_at_desc" }
```

And the reply it gets is the same asset list the UI's activity calendar groups — one query language for humans, AIs and agents.

### Mapping detail

Textures bind to geometry by **colour slot**, and the mapping tells the truth all the way down:

- **A slot is a colour.** Every `box`'s `#RRGGBB` is a material slot. `strata.slotmap.v2` binds slots to texture assets — per asset, per folder scope, or project-wide — and every surface that shows a colour says what it is bound to, or that it is unmapped (the UNMAPPED UPDATER turns the unmapped list into one mapping round — it offers its update only when a texture configuration actually changes, never on its own). The batch mapping modal opens with the batch-edit selection already ticked, its COPY THE ASK covers exactly the ticked assets (a live note in the ask row says so), and every texture-source picker lists every folder with a texture in it or under it, ancestors included, with at-or-under counts.
- **A binding can be a rich object.** `{"tex": "plate_rust", "projection": "triplanar", "scale": 1.0, "metallic": 0.8, "roughness": 0.45, "emissive": 0.0}` — the projection and PBR overrides ride the mesh payload and the materials sidecar to the engine. Projections: `triplanar`, `box`, `uv`.
- **Imported images become PBR sets.** `import_texture` (HTTP and MCP) takes a PNG plus optional material/emissive maps; when the material map is omitted it is **auto-derived from the image's own luminance** — height normals from the luma gradient, roughness from the luma — so every imported PNG ships a PBR pair. An explicit pair always wins.
- **DSL textures still compile.** A `texture` document paints a real tile and derives its own tangent-space material map (R,G = normal, B = metallic, A = roughness) — the layout a procedural-atlas engine expects.
- **The mapping is visible everywhere it matters.** The slots card shows per-slot sources; the bind modal offers chips of real texture names and real colours; the AUDIT flags bindings whose texture vanished; the SCOPE view previews the batch bind per asset before anything is written.

---

## The small features (the ones that make it feel engineered)

| | Feature | What it does |
|---|---|---|
| 🎚️ | **The shape budget at the create doors** | The CX 1-5 ladder (default 5 — the full 96-part budget) and the WT watertight toggle live where the prompt is born: the NEW ASSET modal and the CREATE door, synced to the folder they will file into; the card names WHICH scope governs the numbers. SETUP and SCOPE & BATCH keep the full versions — one ladder, four doors |
| 🎬 | **Detached clip hover** | Hovering a clip previews in its own floating 240×240 renderer — cloned rig, event ticks on a timeline, muted-by-default audition — the main viewport is never hijacked |
| 🔊 | **Name-keyed sfx voices** | `sfx_slam_heavy` is a low drop with a noise thump, `sfx_swing_heavy` a filtered sweep — ten voices keyed off the cue's name, zero audio files |
| 📊 | **Compile telemetry** | Bank reports measure what effects DO: particle peaks, reach in stage units, peak luma, 5-frame ASCII filmstrips, dBFS / clipping / amplitude envelopes — an AI that cannot see the stage can still tune it |
| ✂️ | **Big-copy splitting** | Copies that go back to an AI (session context, reports, the world prompt) split into numbered `.txt` files over the operator-set maximum, so no chat truncates the tail |
| ⌨️ | **THE CONTROLS window** | Every key and gesture, searchable, with the scene keys remappable |
| 🗝️ | **Tab persistence** | The right dock's tabs and the workspaces survive a reload; a dormant tab comes back populated |
| 🎨 | **Palettes with a brain** | Save, activate, and audit palettes; the style audit snaps off-palette colours to the nearest LUT entry in one click |
| 🔍 | **Find in source** | The finder searches asset sources with match counts and per-file jumps |
| 🖥️ | **THE PROFILER** | FPS, draw stats and machine readout behind the header's FPS chip |
| 🧭 | **Global popovers** | Popovers live in one fixed layer above every container, anchored to their buttons, clamped to the viewport, one at a time |
| 📜 | **Changelog browser** | `/api/changelog` and the build stamp's window render the versioned changelog, one section per build |
| 🗂️ | **Workspaces** | Named UI arrangements (which tabs, which widths, which panels) saved, loaded and switched |
| 🔁 | **Undo everywhere** | Ctrl+Z walks the action ledger — assets, folders, bindings, settings, worlds, scenes, palettes, imports |
| 🌗 | **One frozen stylesheet** | The Tailwind build is frozen and complete — the UI runs offline after first load, and every utility the markup uses is verified present by a check that fails the build if one is missing |

---

## The problem

Text models can't draw.

Not because they lack taste — because they have no eyes, no geometry kernel, and no way to check their own work. Ask for a mesh and you get invented vertices, broken syntax, and a result nobody can debug. Tool calling helps, but most people using free-tier ChatGPT or Gemini don't have it, and many local models don't either.

The bottleneck isn't the model's imagination. It's the missing compiler between the model and the asset.

## The bridge

DesignBridge puts one there.

The AI never emits pixels or vertices. It writes a short declarative description in a tiny domain-specific language. DesignBridge parses it, builds real geometry, measures it, renders it, and sends back a plain-text report the model can act on. You get a real PNG preview and files that open in Blender, a browser, Godot, Unity, or your own engine.

```text
brief ─▶ prompt ─▶ [ any AI ] ─▶ source text ─▶ compile ─▶ check ─▶ feedback
                        ▲                                              │
                        └────── palette / bone tree / ASCII views ◀────┘
                                   + a real PNG preview for you
                                                                       ▼
                     PNG · material map · glTF/GLB · engine JSON · STL · OBJ · SVG · WAV
```

The whole engine is one file. Pure Python 3.8+, standard library only — so it pastes straight into an AI's code sandbox and runs on a bare machine with nothing installed.

## The loop

```mermaid
flowchart LR
    A["Brief<br/>natural language"] --> B["Prompt compiler<br/>teaches the model how to think"]
    B --> C["Any text model<br/>writes intent, not vertices"]
    C --> D["Tolerant parser<br/>repairs chat noise"]
    D --> E["Geometry kernel<br/>2D profiles to 3D solids"]
    E --> F{"Linter and verifier"}
    F -->|"errors or warnings"| G["Text report<br/>line + fix + measurements<br/>+ ASCII ray-cast views"]
    G --> C
    F -->|"PASS"| H["Exports<br/>PNG · glTF/GLB · OBJ · STL · SVG · WAV · JSON"]
    H --> I["Human preview<br/>and asset in your engine"]
```

Three ideas make the loop work:

1. **The model writes intent, not geometry.** A texture is a stack of named layers. A mob is coloured boxes grouped into bones. A prop is 2D profiles swept into 3D. The compiler owns the math.
2. **The compiler answers in the model's language.** Errors carry a line number and a concrete fix. Measurements expose wrong units. ASCII orthographic views expose wrong shapes. The model can debug without eyes.
3. **Failure is cheap.** Compile, read, repair, repeat. Nothing is hidden in a binary. The source is text, the report is text, and the history is saved.

---

## Features

| | Capability | Why it matters |
|---|---|---|
| 🧠 | **Prompt compiler** | Every prompt carries a role, a reasoning ladder, the complete grammar, real-world dimension anchors, a failure catalogue, a worked example, an output contract, and a self-check. Weak models produce valid assets instead of guesses. |
| 🧩 | **Five asset tracks** | One language for 2D tiles, blocky animated 3D, smooth parametric CAD, VFX banks and sound banks. The first keyword routes the source automatically. |
| 🛡️ | **Tolerant parser** | Extracts `<<<DESIGN>>>` from chatter, strips markdown fences, repairs smart quotes, accepts `key: value` where the grammar allows it, and suggests the nearest token, key, layer, or bone when the model misspells one. |
| 🔁 | **Blind-readable feedback** | Diagnostics carry a line, a message, and a fix. Measurements, palettes, bone trees, and ASCII views tell the model what it actually built. |
| 👁️ | **Human-readable preview** | A pure-Python software renderer writes a real shaded PNG — no GPU, no browser, no image library. |
| 🌿 | **Git-style studio** | Projects, branches, commits, prompts, and chat history in SQLite with a filesystem mirror. Fork, merge, checkout, diff, restore. |
| 🔌 | **Direct LLM relay + MCP** | Optional server-side bridge for OpenAI-compatible, Gemini, or Ollama endpoints — with keys in the encrypted vault. Or 23 MCP tools for agents that can call them. |
| 📦 | **Real formats** | GLB, OBJ, STL, SVG, PNG, material maps, recipe JSON, engine-native box-model JSON, WAV for sound banks, `.vfx.json` / `.sfx.json` for banks. |
| 🪶 | **Zero dependencies** | The core and the studio server are pure Python standard library. Runs in an AI sandbox, a bare Fedora box, or a locked-down machine. |
| 🎛️ | **Kind-routed stage** | The viewport renders by what the asset IS — with `showcase` rigs, slow-mo and a pinned STAGE stack. |
| 🗂️ | **Scoped folders** | Every folder is a scope: shape budget, required animations, vfx/sfx policies — deep-merged, audited and compile-ordered. |
| 📜 | **Action ledger** | Every mutation captured, documented and reversible, with UNDO BACK TO HERE and full MCP access. |
| ⏱️ | **Temporal queries** | `modified_within_days`, `date_from/to`, `depth`, `kind` lists on every query door, plus the HIST activity calendar. |
| 🖼️ | **Image-as-texture** | `import_texture` registers AI-generated PNGs with auto-derived PBR maps; per-slot projection/PBR overrides on every binding. |
| ✅ | **Verified kernel** | 11 reference solids, 9 deliberate failures, 200 random outlines, PNG validation, and GLB accessor checks all run in `selftest`. |

<a id="zero-dependencies"></a>
### Zero dependencies

`designbridge.py` imports only `sys`, `os`, `math`, `json`, `re`, `struct`, `argparse`, `hashlib`, `base64`, and `zlib`. No NumPy. No Pillow. No trimesh. No FastAPI. The geometry kernel, PNG encoder, glTF writer, software rasterizer, and HTTP server in the core — plus Studio v2's SQLite storage — are all built from the standard library.

That is not purity for its own sake. It means the same file can run inside a chat AI's code interpreter, on a machine with no package manager, or inside a build pipeline that refuses new dependencies.

> The Studio v2 browser UI loads Tailwind and three.js from a CDN on first load. The compiler itself remains fully offline.

---

## Three tracks, one language

The first real statement in a source file picks the track. Each track has a tolerant parser: all three extract the sentinel block and strip markdown fences, texture and prop sources repair smart quotes, and the prop parser also accepts `key: value` and evaluates arithmetic.

| Track | First word | Best for | Exports |
|---|---|---|---|
| **2D texture** | `texture` | Pixel-art tiles, block faces, material sets | Albedo PNG, `@16x` PNG, material map, recipe JSON |
| **Blocky 3D model** | `model` | Mobs, bosses, props with bones and keyframes | GLB, OBJ, box-model JSON, preview PNG |
| **Smooth 3D prop** | `design` / `profile` | Printable parts, pipes, machines, vases | GLB, STL, OBJ, profile SVG, preview PNG |
| **VFX bank** | `vfxbank` | Particle effects: sparks, bolts, ribbons, compound impacts | `.vfx.json`, per-effect telemetry |
| **Sound bank** | `soundbank` | Named cues: thump, whoosh, chime, laser, roar, blip | WAV (sample-for-sample what plays), `.sfx.json` |

<img src="docs/examples.png" alt="A blocky stalker model, a rusted iron texture, and a coffee mug prop, each compiled from text" width="100%">

*Three real outputs, each compiled from a short text source: the stalker mob (model track), the rusted iron tile (texture track), and the coffee mug (prop track, revolved from a 2D profile).*

### `texture` — 2D procedural tiles

A texture is a stack of layers painted in order: `fill`, `noise`, `brick`, `planks`, `scatter`, `veins`, `bevel`, `outline`, and more. The compiler paints a real tile, derives a tangent-space material map, and reports the palette back to the model.

```text
texture "mossy_cobble" size=16 roughness=0.9
fill color=#6b6b6b
noise dark=#55555570 light=#88888870 scale=3 amount=0.6
brick color=#6b6b6b mortar=#3f3f3f w=8 h=5 line=1 jitter=0.18
scatter color=#4a7a3a amount=0.22 seed=3
bevel light=#9a9a9a50 dark=#40404060
```

### `model` — blocky 3D with animation

A model is coloured boxes grouped into named bones with pivots, plus keyframe animation, sockets for tip points, and events that fire fx/sfx by name.

```text
model "husk_king"
bone body pivot=(0,0,0)
  box from=(-7,0,-4) to=(7,16,4) color=#4a6a3a
bone arm_r parent=body pivot=(-7,15,0)
  box from=(-11,3,-3) to=(-7,16,3) color=#45603a
animation "attack" loop=false
  key arm_r t=0 rot=(0,0,0)
  key arm_r t=0.25 rot=(-120,0,0)
  key arm_r t=0.5 rot=(0,0,0)
```

### `design` / `prop` — smooth parametric 3D

Props are 2D profiles swept into 3D with `extrude`, `revolve`, or `loft`. Hollow objects put the void in the 2D profile, so parts are watertight by construction.

```text
design "Twisted Vase" units=mm
profile shell
  ngon n=6 r=45
  hole ngon n=6 r=45-$wall.thin/0.866
solid body from=shell extrude h=180 twist=240 steps=90
```

### The banks — effects and sound as first-class assets

A `vfxbank` is named effects — 14 motion families (`spark`, `burst`, `ring`, `flash`, `smoke`, `trail`, `muzzle`, `beam`, `projectile`, `aura`, `debris`, `bolt`, `ribbon`, …) with over-lifetime curves (`ramp=`, `size_curve=`, `drag=`, `hitstop_freeze=`) and compound groups whose layers carry `delay=` offsets. A `soundbank` is named cues across eight voices with the same group choreography. Both take the `showcase` directive, both compile to JSON + WAV, and both report telemetry an AI can tune against.

---

## The prompt is the product

A naive request — *"write an OBJ of a mug"* — fails because the model has to invent coordinates it cannot verify. DesignBridge replaces that with a structured prompt that teaches the model how to answer before it writes a single line.

| Layer | What it does |
|---|---|
| **Role** | Tells the model it cannot see, must not emit mesh data, and will receive a report it can use. |
| **Reasoning ladder** | Function → generating view → construction strategy → dimension anchors → tolerance and wall → verify. |
| **Complete grammar** | Every shape, operation, token, and placement rule. Nothing is left implicit. |
| **Dimension anchors** | Real-world sizes: mug, hand, phone, M3 screw, USB-C, chair, desk, print bed. |
| **Failure catalogue** | The six failures that actually happen, with their causes and repairs. |
| **Worked example** | A mug built the right way, with the wall derived from a token. |
| **Output contract** | Source goes between `<<<DESIGN` and `>>>`, alone. Whole source every round, never a patch. |
| **Self-check + repair protocol** | Silent questions before sending; fix errors first, judge warnings, one change per round. |
| **The real workspace** | The prompt states the real folder tree, the style lock, the shape budget, the bank vocabulary and the folder's vfx/sfx policy in force — so replies land in scope, in budget, filed somewhere that exists. |

### The parser meets the model halfway

Chat models wrap answers in prose, use curly quotes, add markdown fences, and sometimes write `key: value` when the grammar says `key=value`. The parsers meet them halfway and log every repair: sentinel extraction, fence stripping, smart-quote and dash repair, tab conversion, `key: value` acceptance, arithmetic and `$token` evaluation, nearest-token suggestions, and track routing by first statement.

## The feedback is the product

A compiler that only says *"invalid"* is useless to a blind model. DesignBridge reports like a patient reviewer — line-numbered diagnostics with a concrete fix and a stable code, measurements, per-part volumes, and three orthographic ASCII views where **each character is a ray fired through the solid, shaded by how much material it crossed**. A hollow part reads as a bright rim around a dim middle: that is how a model without eyes tells a vessel from a plug.

```text
==================================================================
DESIGNBRIDGE 0.1.0   design 'bad'   units mm
STATUS: FAIL   1 error(s), 0 warning(s)
==================================================================

ERRORS -- 1 blocking problem(s). Affected solids were not built.
  [ERROR] line 2: wall between hole 1 and the outside of 'p' is 0.50mm - too thin to print
          FIX: keep at least ${wall.thin} = 1.2mm; shrink the hole or grow the outer shape
```

---

## What you get

| Kind | Universal formats | Engine-native |
|---|---|---|
| `texture` | `.png` albedo + `@16x.png` + `_material.png` | `.recipe.json` (repaint in your atlas) |
| `model` | `.glb` (glTF 2.0) + `.obj` | `.boxmodel.json` (bones + cubes + pivots + animation + audiovisual manifest) |
| `prop` | `.glb` + `.stl` + `.obj` + `_profiles.svg` | — |
| `vfxbank` | `.vfx.json` (every cue resolved, showcase linked) | per-effect telemetry in the report |
| `soundbank` | `.wav` (the exact samples the studio plays) | `.sfx.json` |

---

## Architecture

```mermaid
graph TB
    subgraph Humans["Humans"]
        U["Designer or player<br/>browser"]
        DEV["Developer<br/>CLI or CI"]
    end

    subgraph AI["Any text-only model"]
        M["ChatGPT · Gemini · Claude · local 7B<br/>no tool calling required"]
    end

    subgraph Agents["MCP agents"]
        AG["Claude Desktop · Claude Code · Cursor<br/>23 tools over stdio"]
    end

    subgraph Studio["Studio v2"]
        UI["ui/ — the browser IDE<br/>kind-routed viewport · BANK tab · SCOPE view<br/>activity calendar · action ledger · panel manager"]
        SRV["studio_server.py + studio/<br/>stdlib HTTP · SQLite WAL · the vault"]
        HIST["Projects · branches · commits<br/>action ledger · thumbnails · timestamps"]
    end

    subgraph Core["designbridge.py — single file, stdlib only"]
        P["Prompt compiler"]
        X["Tolerant parser"]
        G["Geometry kernel"]
        L["Linter and verifier"]
        V["Text reporter + telemetry"]
        E["Exporters<br/>GLB · OBJ · STL · SVG · PNG · WAV · JSON"]
        R["Software renderer"]
    end

    U --> UI
    UI <--> SRV
    SRV <--> HIST
    AG <-->|"MCP over stdio"| SRV
    SRV --> P
    DEV --> P
    P -->|"engineered prompt"| M
    M -->|"DESIGN source"| X
    U -->|"paste response"| UI
    UI --> X
    X --> G
    G --> L
    L --> V
    V -->|"feedback the model can read"| M
    G --> R
    G --> E
    E --> U
    V --> UI
    R --> UI
```

| Component | Responsibility |
|---|---|
| `designbridge.py` | The whole engine: prompt compiler, parser, geometry kernel, linter, reporters, renderers, exporters, CLI, and built-in Studio v1. |
| `studio_server.py` + `studio/` | Studio v2 server: thin entry plus focused modules — storage mixins (one per concern), prompt builders, runbook executor, the vault, HTTP API. See `studio/README_STUDIO.md` for the module map. |
| `ui/` | The Studio browser UI: `index.html`, frozen `css/`, and the ordered `js/` chain (01-api … 109-settings-providers, 45-boot last). |
| `mcp_server.py` + `studio/mcp.py` | The MCP adapter: 23 tools, stdio JSON-RPC, every call forwarded to the HTTP API. |
| `examples/` | Ready-to-check sources for every track. |
| `checks/` | The verify suites — one per round, all runnable, all green. |

---

## Quick start

**Prerequisite:** Python 3.8 or newer for the core. Studio v2 needs Python 3.10 or newer. Nothing to `pip install`.

```bash
# Verify the engine, linter, tessellator, PNG writer, and GLB exporter.
python3 designbridge.py selftest
# all good: 11 solids built and measured, 9 bad designs correctly rejected,
# 200 random outlines tessellated exactly

# Compile and print the report + three ASCII views.
python3 designbridge.py check examples/husk_king.model.db

# Export GLB + OBJ + engine JSON + a real preview PNG.
python3 designbridge.py build examples/husk_king.model.db -o out/
```

Start the studio:

```bash
python3 studio_server.py --workspace ./workspace
# open http://127.0.0.1:8765
```

Start the MCP server for an agent (studio first):

```bash
python3 mcp_server.py
```

## Use it with a free-tier chat AI

This is the workflow the project was built for. It needs no API key, no plugin, no function calling, and no vision. The model only needs a text box.

```bash
# 1. Generate the engineered prompt for the asset you want.
python3 designbridge.py prompt --kind model \
  --brief "a 2.4-block-tall moss golem boss with a telegraphed slam" > prompt.txt

# 2. Paste prompt.txt into ChatGPT, Gemini, Claude, or a local model.
#    Copy the source between <<<DESIGN and >>> into golem.model.db.

# 3. Compile it. You get errors, measurements, and three ASCII views.
python3 designbridge.py check golem.model.db

# 4. Paste that report back to the model and ask it to fix the design.
#    Repeat until the report says STATUS: PASS.

# 5. Export real files.
python3 designbridge.py build golem.model.db -o out/
```

Or do the same loop visually in the studio — copy the prompt from any surface's card, paste the reply into its paste door, read the report with the AI's help, export. The same loop works for whole batches ([the batch system](#the-batch-system)), whole folders ([SCOPE & BATCH](#scope--batch--folder-wide-work-one-door)), and agents ([MCP](#the-mcp-server-an-agent-that-operates-the-studio)).

For models with a shell — a local agent, a code interpreter, a CI bot — pass `--runnable`: the prompt then tells the AI to write the source, run `check`, read the report, fix, and repeat until `STATUS: PASS`. A complete self-correcting asset agent with one tool: a shell.

---

## API reference

Studio v2 exposes a JSON API (the same doors the UI and MCP use). Highlights; the full list lives in the source and `JSON_FORMATS.md`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Engine mode, database path, build stamp. |
| `GET` | `/api/bootstrap` | Full workspace: settings, projects, branches, commits, chat history. |
| `GET/PUT` | `/api/settings` | Read / patch and persist settings. |
| `GET/POST` | `/api/settings/providers` | AI provider profiles (keys masked to hints; the vault's health). |
| `POST` | `/api/settings/providers/save` | Save one card (endpoint/model/enabled/apiKey) or switch the active provider. |
| `POST` | `/api/settings/providers/test` | Actually dial the provider; latency, model list, honest failure. |
| `GET/POST` | `/api/mcp/info` | The MCP tools and client config snippets. |
| `POST` | `/api/intake` | File a pasted batch — mixed kinds, dependency order, type ribbon. |
| `POST` | `/api/compile` | Extract DSL from an AI response, compile, save a commit. |
| `POST` | `/api/query` | The read side: `what`, `folder`+`depth`, `kind`, `search`, temporal predicates, `order`. |
| `GET` | `/api/actions` | The action ledger: kind, search, date range, project, undone filters. |
| `POST` | `/api/actions/undo-to` | Walk the stack back to a chosen row; refuses loudly at non-reversible rows. |
| `POST` | `/api/undo` / `/api/redo` | One step each, ledger-aware. |
| `POST` | `/api/llm/run` | Relay a prompt to the ACTIVE provider (key from the vault). |
| `POST` | `/api/world/apply` | Apply a `db.world.ops.v1` document (preview with `apply:false`). |
| `POST` | `/api/scope/audit` / `/api/scope/compile` | The SCOPE view's audit and COMPILE SCOPE. |
| `POST` | `/api/textures/import` | `import_texture`: PNG + optional maps, PBR auto-derived. |
| `GET` | `/api/export/{project}/{commit}/{fmt}` | Download `glb`, `obj`, `stl`, `json`, `zip`, `wav`... |
| `GET` | `/api/export/{project}/repo.zip` | The full repository archive. |

For scripts and agents, the CLI also speaks JSON: `python3 designbridge.py check design.db --json`.

---

## Project structure

```text
.
├── designbridge.py          # compiler, CLI, linter, renderers, exporters, Studio v1
├── studio_server.py         # thin entry: python3 studio_server.py
├── mcp_server.py            # the MCP adapter (studio/mcp.py holds the tools)
├── studio/                  # the server: storage mixins, prompts, runbook,
│                            # vault, settings, HTTP API (see README_STUDIO.md)
├── ui/                      # the Studio UI: index.html + css/ + js/ chain
├── checks/                  # per-round verify suites (all runnable, all green)
├── examples/                # ready-to-check sources for every track
├── docs/                    # the screenshots this README shows (all real)
├── JSON_FORMATS.md          # the db.* document catalogue
├── MCP_SETUP.md             # MCP client configuration
├── GEOMETRY_GUIDE.md        # how-to-think for the parametric prop track
├── CHANGELOG.md             # every round, versioned YYYY.MM.DD-N
├── COMMIT_LOG.md            # one commit message per build round, by day
└── README.md
```

Generated at runtime: `out/` for CLI exports, `workspace/` for Studio v2 (with `.dbvault.json` beside `studio.db`), and `~/designbridge_studio/` for the built-in Studio.

---

## Tech stack

| Component | Technology |
|---|---|
| **Language** | Python 3.8+ for the core, Python 3.10+ for Studio v2 (standard library only) |
| **Geometry** | Custom ear-clipping triangulation with holes, manifold checks, volume and area measurement |
| **3D output** | Custom glTF 2.0 binary writer, OBJ, STL |
| **2D / audio output** | Custom PNG encoder via `zlib`, material-map packer, SVG writer, WAV synthesizer |
| **Rendering** | Software z-buffer rasterizer; volumetric ray casting for ASCII views |
| **Studio v2** | `ThreadingHTTPServer`, SQLite WAL, filesystem artifact mirror |
| **Studio UI** | Static HTML, frozen Tailwind build, three.js — no build step, no framework |
| **Key storage** | `db.vault.v1`: PBKDF2-HMAC-SHA256 + HMAC counter-mode keystream + encrypt-then-MAC, 0600 |
| **AI integration** | Prompt compiler, tolerant parser, line-numbered diagnostics, repair protocol |
| **Agent integration** | MCP over stdio: 23 tools, one HTTP implementation behind them |
| **Verification** | `selftest` (kernel) + the per-round `checks/` suites |

---

## Computer science under the hood

| Concept | Where it is used |
|---|---|
| **Computational geometry** | Polygon area, winding, point-in-polygon, segment intersection, gap measurement |
| **Ear-clipping triangulation** | Converts arbitrary simple polygons with holes into triangles |
| **Hole bridging** | Connects holes to the outer ring so one triangulation handles the whole profile |
| **Mesh topology** | Open-edge and inconsistent-edge checks decide whether a part is watertight |
| **Solid of revolution / extrusion / lofting** | Sweeps profiles into 3D with taper, twist and blending |
| **Procedural noise** | Value noise and fractional Brownian motion for texture grain |
| **Software rasterization** | Projection, z-buffer, Lambert shading, and PNG output without a GPU |
| **Volumetric ray casting** | Each ASCII character accumulates material crossed along a ray |
| **glTF binary serialization** | Chunked GLB, accessors, buffer views, animations, node hierarchy |
| **Quaternion / Euler transforms** | Bone animation channels and part placement |
| **Tolerant parsing** | Sentinel extraction, fence stripping, smart-quote repair, `key: value`, nearest-token suggestion |
| **Version DAG** | Branches, commits, parents, merge parents, checkout, fork, merge |
| **SQLite WAL** | Durable local storage with concurrent reads |
| **Key derivation & authenticated encryption** | The vault: PBKDF2, PRF counter-mode keystream, encrypt-then-MAC from pure stdlib |
| **Topological sort** | The batch compiler's dependency order: textures → banks → geometry → slotmaps |
| **Deep-merge with precedence** | The scope ladder: closest scope wins, ancestors fill gaps |
| **Prompt engineering** | Reasoning ladder, anchors, output contract, self-check, repair loop |

---

## Verified

```bash
$ python3 designbridge.py selftest
all good: 11 solids built and measured, 9 bad designs correctly rejected,
200 random outlines tessellated exactly
```

`selftest` checks 11 reference solids against known volumes, 9 malformed designs against the correct diagnostic, 200 random outlines for exact area conservation, a texture for a valid PNG and material map, and a model for a valid GLB with in-bounds accessors and its animation present.

The studio adds the per-round suites in `checks/` — grammar, payloads, scope ladders, temporal queries, the vault, the frozen stylesheet's completeness (every utility class the UI uses must exist, or the check fails) — all runnable against a live server, all green before a round ships.

---

## Design principles

- **2D in, 3D out.** Models reason about flat outlines and boxes far better than volumes. The compiler does the geometry.
- **No 3D booleans.** Hollow props put the hole in the 2D profile, so parts are watertight by construction, not by luck.
- **The feedback is the product.** Errors carry a line number and a concrete fix. The ASCII views are ray casts through material, so a blind model can see inside a part.
- **Teach the model how to think.** The prompt supplies a reasoning ladder, anchors, examples, and a contract — not just a grammar.
- **Text is the source of truth.** DSL in, report out, history on disk. No opaque binary between the model and the result.
- **One implementation per operation.** The HTTP API is the truth; the UI, the MCP tools and the plan runner are all doors onto it, so they can never disagree.
- **Keys are secrets, not settings.** An API key lives in the encrypted vault or nowhere at all.
- **Zero dependencies is a feature.** The same file runs in an AI sandbox, a bare server, and a locked-down build machine.

---

## Honest limits

- **No 3D booleans.** Assembled prop parts are placed, not fused; overlaps are reported. No 3D fillets. Nothing organic — the blocky, prismatic, axisymmetric world.
- **Texture generators are pattern-based.** No freehand pixel editing; you compose layers.
- **The preview is flat-shaded.** Fine for judging form and colour, not a beauty render — open the GLB in Blender for that.
- **No skeletal weights yet.** Box models animate through bone transforms; smooth skinning is on the roadmap.
- **The Studio UI needs a network on first load** for Tailwind and three.js. The compiler does not.

---

## FAQ

**Do I need an OpenAI or Gemini API key?**
No. The default workflow is copy/paste between DesignBridge and any chat UI. The direct relay is optional — and when you do use it, the key lives in the encrypted vault, never in a settings file.

**Does the AI need tool calling or function calling?**
No. It only needs to write text. If it has an MCP client, the studio becomes 23 tools; if it has a shell, `--runnable` lets it compile and repair itself.

**Which models work?**
Any model that can follow a structured prompt: GPT, Gemini, Claude, Llama, Mistral, Qwen, opencode and local Ollama models. Weaker models benefit most from the reasoning ladder and the feedback loop.

**Does it work offline?**
The compiler, CLI, built-in Studio, and Studio v2 server are offline. The Studio v2 browser UI fetches Tailwind and three.js from a CDN on first load.

**Is this a Blender replacement?**
No. It is a generator and a feedback loop. Blender is where you refine, texture, rig, and render the result.

**Why not just ask the model for an OBJ?**
Because coordinate soup is the one thing text models are worst at, and a broken OBJ gives the model nothing to debug. A small DSL plus a compiler plus a text report gives it a chance to be correct.

---

## Contributing

Contributions that keep the project small and sharp are welcome: add an example, add a `MUSTFAIL` case whenever you add a diagnostic, keep the core and studio server standard-library only, preserve the rule that every error carries a line number and a fix, and run `python3 designbridge.py selftest` (and the `checks/` suites) before opening a pull request.

## License

No `LICENSE` file is present in this repository yet. That means the code is currently "all rights reserved" by default. If you intend to share it, accept contributions, or ship it in a product, add a license first — MIT and Apache-2.0 are common choices.

## Acknowledgments

- The **Khronos Group** for the glTF 2.0 specification.
- **three.js** and **Tailwind CSS** for the Studio v2 interface.
- The ear-clipping approach popularized by **Mapbox earcut**, which inspired the triangulation strategy.
- Python's `zlib`, `struct`, `sqlite3`, `hashlib`, `hmac` and `http.server` for making a zero-dependency stack possible.
- Every text model that tried to draw a mesh, failed, and made the case for a compiler.

---

## What's new

The full versioned history — every round, what it was about, what was verified — lives in [CHANGELOG.md](CHANGELOG.md), with one commit message per build round in [COMMIT_LOG.md](COMMIT_LOG.md).

**Latest — `2026.12.17-4`, the console round:** the top bar re-cut to ONE errors pill (runtime + library counted together, scoped sections — LIBRARY / THIS ASSET — inside the drawer, the project's health as a red dot on the project button); the track pill, the mode switch, the engine chip and the CX strip left the header — the shape budget now lives at the doors where prompts are made (NEW ASSET and CREATE), the surface switch has one home (the slab's CAD/AUTO/SCENE/WORLD toggle); the right cluster's separate buttons joined into one segmented pill; the bottom dock slimmed to `w-fit` and folds its playback rack into a STATIC chip when the asset has no clips; the slab's history tab is TIME, the journal links to the timeline, and the VERSIONS window gained LATEST-STATE PROMPT — the handover that binds the next AI round to every asset's newest head; the batch mapping modal proves its preselection with a FROM YOUR SELECTION banner; and the build stamp is derived from `DB_BUILD` at boot so it can never disagree with `/api/health` again. Before it, `2026.12.17-3` (texture trust: the update ask fires on configuration changes only, batch preselection, the ask follows the ticks, whole-tree folder lists) and `2026.12.17-2` (the polish round: the frozen stylesheet completed, the draggable error center, PANELS + CLEAN UI, the AI PROVIDERS & MCP vault).

<div align="center">

**Text in. Assets out.**

[The studio tour](#the-studio-feature-by-feature) · [The batch system](#the-batch-system) · [JSON formats](JSON_FORMATS.md) · [MCP setup](MCP_SETUP.md) · [Geometry guide](GEOMETRY_GUIDE.md) · [Changelog](CHANGELOG.md)

</div>
