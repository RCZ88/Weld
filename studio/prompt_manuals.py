"""The Manual Packer: many reference manuals, one combined prompt

(2026.12.16-3) The prompt shelf is a ROUND TRIP: every prompt it lists
expects an answer pasted back into a door. The operator asked for the
other kind - a ONE-WAY prompt: pick the manuals (the model grammar, the
texture recipes, the animation syntax, the style spec, the world ops,
and the moving/cut/copy JSON), tick them, copy ONE prompt that carries
every section, and paste it into an AI chat that already has the
context. Nothing is expected back; the studio holds no reply box for
it. This module is the registry and the assembler.

Every manual is CONTEXT-FREE by design - no library state, no asset
names, no first page - so a combined prompt is the same text no matter
which workspace is open. The texts come from the same single sources
the round-trip prompts use (guides.py, designbridge's prompt_for, the
world vocabulary, the plan op table), so there is exactly one copy of
each grammar in the codebase and the packer only re-uses it.

(2026.12.21-3) THE PACKER IS NEUTRAL, AND THE CUSTOMIZATION IS OPT-IN.
The operator's ask: "make sure the prompt selection is all NEUTRAL, but
there's the option to customize the prompt selection - the additional
instruction, what to refer to, and the context prompt of a selected
folder scope." The ticked manuals stay exactly the neutral reference
they were; three optional blocks can ride after them:

  note     the ADDITIONAL INSTRUCTIONS, verbatim, the operator's own
           words - never a studio opinion;
  refer    WHAT TO REFER TO - named assets from the library, each with
  (names)  its track, folder, head revision, status and one-line note,
           so the receiving AI knows which of the operator's things a
           brief is about;
  folder   THE FOLDER-SCOPE CONTEXT - every asset under one folder
           (name, track, head status), a library page for the scope the
           ask is about.

None of the three is filled by default: an untouched packer copies the
same neutral reference text it always did.

(2026.12.23-7) THE LAST GRAMMAR + THE ONE-CLICK EVERYTHING PRESET.
The operator's words, verbatim: "also make one prompt that gives a new
AI all the context about all of the syntaxes of like the general model
and like one where it's the most complete with all of the formats and
shit for not just the model types and shit but also like the common
actions too." Two closes:

  - the SEQUENCES (ANIMATION COMBOS) manual teaches strata.animcombo.v1
    - the one grammar the packer never carried. Every rule in it is
    DERIVED from the real validator in studio/storage/meta.py
    (_combo_norm, _combo_validate_for, anim_combos_apply), not
    invented here;
  - build_manual_prompt accepts the special id "*" (or "all"), which
    expands to every manual in registry order: one call, one prompt,
    everything the studio knows - every grammar and every common
    action. The panel's THE COMPLETE PROMPT button is the same thing
    for a human, and it rides the 2026.12.21-3 NEUTRAL contract: it
    changes ONLY the manual ticks - the note, the referents and the
    folder scope stay exactly as the operator left them.
"""

from studio.compile_bridge import HAS_DESIGNBRIDGE, db_core
from studio.guides import (ARCHITECTURE_DOCTRINE, BOTANY_GRAMMAR,
                           BRIEF_GUIDE, FLORA_GRAMMAR, LIGHTING_GUIDE,
                           STYLE_SPEC_PROMPT, STRUCTURE_GRAMMAR,
                           SYSTEM_CONTEXT)
from studio.storage.meta import MetaMixin

# The brief slot of designbridge's track prompts is filled with this when
# the text is riding a manual instead of asking for one asset: the AI
# reading a reference copy must not invent a deliverable from a placeholder.
_REF_BRIEF = ("(reference copy - no specific brief rides this section; the "
              "operator brings the actual request in the chat)")

# What a combined prompt says about itself, so the receiving AI knows the
# deal: sections are law, the ask comes later, nothing is owed back.
_HEAD_LINES = [
    "This is a ONE-WAY reference. It teaches the syntaxes below so the AI",
    "can answer in the exact grammar this studio compiles. The actual",
    "request comes from the operator in the chat, on top of this text;",
    "nothing here expects a reply to be pasted back into the studio.",
]

MOVING_MANUAL = """MOVING, CUT & COPY - how items move around this studio

Assets live in folders (paths like village/watch). Moving an item, a set
of items, or a whole folder of items is one of three things: the
keyboard (a human), the JSON endpoints (an agent with HTTP), or the plan
ops (an AI's answer, applied by the RUN A PLAN door). All three hit the
same storage, and every one of them is undoable.

THE KEYBOARD (what the operator's hands do)
  Ctrl+C   copy the selected asset(s) - or the open asset, if none are
           selected. Ctrl+V pastes a DUPLICATE into the folder you last
           clicked (the one with the green ring), or the active
           project's root.
  Ctrl+X   cut the same things. Ctrl+V then MOVES them into the
           last-clicked folder. Cut + paste = MOVE; copy + paste = COPY.
           That distinction is the whole feature: cut is how items are
           relocated without duplicating.
  Folders  a whole folder can be copied or cut from its context menu
           (right-click the folder). Pasting a cut folder asks for the
           destination path and moves everything under it there.
  Ctrl+Z   undoes any of it (the journal keeps 50 entries; a delete is
           undoable too - nothing is destroyed). Ctrl+Y or Ctrl+Shift+Z
           redoes.

THE JSON (for an agent that can reach the server)
  Move asset(s) into a folder - the paste of a cut:
    POST /api/assets/move
    {"ids": ["<asset id>", "..."], "folder": "village/watch"}
    -> {"ok": true, "movedCount": N}
    One Ctrl+Z puts the whole move back; every old folder is remembered.
  Copy (duplicate) asset(s) into a folder - the paste of a copy:
    POST /api/assets/copy
    {"ids": ["<asset id>", "..."], "folder": "village/watch"}
    -> {"ok": true, "pastedIds": [...], "projects": {...}}
    Every copy is a NEW asset with its own history, named <name>_2,
    <name>_3, ... The originals are never touched.
  Move or rename a whole folder - everything under it follows, keeping
  its sub-path:
    POST /api/folders/move
    {"from": "village/old", "to": "village/watch"}
    -> {"ok": true, "movedCount": N}
    A folder cannot move inside itself (village -> village/x is refused).

THE PLAN OPS (inside a strata.plan.v2 document - how an AI moves things
without HTTP access; the operator pastes the plan into RUN A PLAN and
every step is previewed before it applies)
  {"op": "folder", "path": "village/watch"}
       make the folder first (parents included) so later steps can file
       into it.
  {"op": "move", "assets": ["watchtower", "..."], "folder": "village/watch"}
       file assets into a folder. assets are real names or ids; the
       folder must already exist - put the folder step above it.
  {"op": "copy", "assets": ["watchtower"], "folder": "era2", "suffix": "_v2"}
       duplicate assets; suffix is optional (default _2, _3, ...).
  {"op": "move_folder", "from": "village/old", "to": "village/watch"}
       every asset under it moves with it, keeping its sub-path.
  {"op": "rename", "map": {"old name": "new name"}}
       bulk rename, same preview-then-apply rule.

WHEN AN AI IS ASKED TO MOVE THINGS
  Answer with the plan ops above, or with plain words naming REAL asset
  names and REAL folder paths - never invented names. If the names are
  not in front of you, ask for the library page
  (GET /api/query?what=assets&limit=100&offset=0) instead of guessing:
  a name that does not exist selects nothing.
"""

# (2026.12.23-7) THE SEQUENCES MANUAL. The operator: "also make one
# prompt that gives a new AI all the context about all of the syntaxes
# of like the general model and like one where it's the most complete
# with all of the formats and shit for not just the model types and
# shit but also like the common actions too." - strata.animcombo.v1
# was the one format the packer never taught. Every field name, limit
# and rule below is the truth of studio/storage/meta.py (COMBO_EXAMPLE,
# _combo_norm, _combo_validate_for, anim_combos_apply, and the combo
# player in ui/js/05-stage-core.js for delay/hold semantics); the
# example matches those rules exactly. If meta.py changes its limits,
# this text must follow - it is a mirror, not a second source of law.
COMBOS_MANUAL = """SEQUENCES (ANIMATION COMBOS) - chained clips as one named preset

A SEQUENCE (the studio also calls it a COMBO) is a NAMED, ORDERED LIST
OF STEPS over the clips an asset ALREADY has: jump -> fall -> land as
one playable preset, no new keys authored. Each step names a clip that
rig really has, plays it at its own speed, can wait a beat before it
starts, can freeze a beat at its end, and can fire a VFX and an SFX
when it starts - through the same door a clip's events use, so the
particles, the audio and the log chips behave exactly alike. A
sequence never edits the clips themselves. It rides the asset as
METADATA: the model document and the exported bytes are untouched, the
presets show in the ANIMATE panel's sequences list and on the asset's
SETUP card (PLAY / EDIT / DELETE per combo, plus the NEW COMBO
editor), play from the stage bar's sequences chip, and can be authored
by a plan step {"op": "sequence", "assets": [...], "combos": <list> or
"text": <a strata.animcombo.v1 reply>, "replace": <bool>}.

THE JSON - format strata.animcombo.v1. One object; give a rig as many
combos as it deserves (combat, movement, emotes), the operator plays
each by name:
  {
    "format": "strata.animcombo.v1",
    "combos": [
      {
        "name": "jump_land",
        "label": "Jump - Fall - Land",
        "loop": false,
        "steps": [
          { "clip": "jump", "speed": 1.0, "vfx": "dust_puff", "sfx": "jump" },
          { "clip": "fall", "speed": 0.8, "sfx": "wind" },
          { "clip": "land", "speed": 1.2, "delay": 0.15, "hold": 0.15,
            "vfx": "dust_puff", "sfx": "slam" }
        ]
      },
      {
        "name": "heavy_strike",
        "label": "Wind-up - Strike - Recover",
        "loop": false,
        "steps": [
          { "clip": "windup", "speed": 0.55, "sfx": "creak" },
          { "clip": "strike", "speed": 1.25, "hold": 0.1,
            "vfx": "hit_spark", "sfx": "slam" },
          { "clip": "recover", "speed": 0.9, "delay": 0.2 }
        ]
      }
    ]
  }

THE FIELDS (the apply validator enforces every one of these)
  format   must be exactly "strata.animcombo.v1".
  combos   the list. A combo needs 1-32 steps, no more, no fewer.
  name     required. Lowercased, anything outside [a-z0-9_-] becomes
           "_", edges are stripped - "Jump Land!" saves as jump_land.
           Two combos of the same name in one reply: the later wins.
  label    optional human name for cards and chips, kept to 80 chars.
  loop     true replays the whole chain from the first step when it
           ends.
  steps    the ordered list. Per step:
    clip   REQUIRED - a clip the rig really has (the judging rule
           below decides what happens when it does not).
    speed  playback multiplier, ANY value 0.25-2 (0.55 for a heavy
           wind-up, 1.25 for a fast jab; the editor's chips offer
           0.25/0.5/0.75/1/1.25/1.5/2). Missing or unreadable = 1;
           outside the range clamps to the nearest end. A
           whole-sequence speed slider (0.25x-2x) rides on top while
           it plays.
    delay  optional seconds the step WAITS before it starts, 0-3
           ("wait" is accepted as an alias). 0 = it starts the beat
           the previous step ends; while it waits, the pose holds
           where the previous step ended.
    hold   optional seconds frozen at the step's END, 0-3.
    vfx    optional effect name, fired when the step starts,
           anchored on the model the same way a clip event is. Not
           one of this asset's own effects? It still fires (via the
           pattern bank) and the apply reports a note.
    sfx    optional sound cue, fired when the step starts.

THE JUDGING RULE (one rig or a batch - never a silent skip)
  Every asset is judged against ITS OWN compiled clips:
  - a combo whose steps name a clip that rig does not have is SKIPPED
    for that rig and reported with the missing names (and the clips
    the rig does have); every combo the rig CAN play still applies.
    When none of the set survives, that asset is a FAIL row and
    nothing is written for it.
  - an asset with no compiling model revision is a FAIL row.
  - the batch apply sends the SAME set to every ticked rig; the batch
    ask covers up to 16 rigs and lists each rig's real clips - with
    durations, its effect names and its cue names - under its own
    "@asset <name>" line, so one reply can carry per-rig combos.
  - inside a plan, a {"op": "sequence"} step is judged the same way:
    a rig that cannot fully play a sequence is refused with the
    missing names, and the step fails.

REPLACE OR MERGE
  By default a reply MERGES by name: a combo with the same name as an
  existing one overwrites it, all others stay, and the stored set is
  kept sorted by name. "replace": true in the apply payload swaps the
  asset's whole combo set for the new list - and an empty list with
  replace is an explicit wipe. The paste doors preview first (dryRun):
  validated, reported, written only on the operator's click.

HOW AN AI ANSWERS A COPY-THE-ASK PROMPT
  The ask (COPY THE ASK - the ANIMATE panel's sequences section or the
  SETUP card) teaches this grammar over the rig's REAL clip list.
  Reply with ONE JSON object, format strata.animcombo.v1 - fenced or
  bare, the paste door takes the object between the first { and the
  last }. Use ONLY clip names the ask listed for that rig, and prefer
  its listed effect and cue names: an invented clip name gets that
  combo skipped and reported, never silently dropped. For a batch ask,
  write one combo block per rig, each under its own "@asset <name>"
  line, so the studio can file each rig's combos onto that rig alone.
"""

ANIM_MANUAL_HEAD = [
    "ANIMATION - the clip syntax, complete. This is the grammar the",
    "studio's ANIMATE door teaches; the per-rig prompt (ANIMATE THIS",
    "REVISION, in the prompt shelf) adds one thing this manual cannot:",
    "the real bone names of the rig in front of you. Bones are invented",
    "per model, so when you write clips for a specific asset, ask for",
    "that prompt - or read the rig's source, which lists every bone and",
    "its pivot.",
]

STYLES_MANUAL_HEAD = [
    "STYLES - how a look is specified, and what it then does. The JSON",
    "shape below is the style specification; once accepted by the studio",
    "it becomes a STYLE LOCK scoped to the studio, a project, or a",
    "folder, and its rules ride every build prompt under that scope, so",
    "one art direction holds across a whole set without being retyped.",
]


def _db_track_manual(kind: str, title: str) -> str:
    """A designbridge track grammar as standalone reference text.

    prompt_for() builds the round-trip prompt for one asset; the manual
    ride is the same text with the brief slot saying it is a reference
    copy, which is exactly the truth for a one-way paste.
    """
    if not (HAS_DESIGNBRIDGE and db_core is not None):
        return (f"[the {kind} grammar manual needs designbridge.py beside "
                "the studio - it is missing from this install]")
    try:
        return db_core.prompt_for(kind, _REF_BRIEF)
    except Exception as exc:  # pragma: no cover - defensive only
        return f"[the {kind} grammar could not be compiled: {exc}]"


def _structure_manual() -> str:
    return "\n\n".join([
        STRUCTURE_GRAMMAR,
        "NEW FORMS: ground_extend (a base flare for trunks and posts, "
        "ori=base) and diag_brace_45 (a 45 degree strut, ori names its "
        "facing). Semantic ori names work everywhere: slab_half ori=top, "
        "girder ori=along_z.",
        ARCHITECTURE_DOCTRINE,
    ])


def _flora_manual() -> str:
    return "\n\n".join([
        FLORA_GRAMMAR,
        BOTANY_GRAMMAR,
    ])


def _animation_manual() -> str:
    return "\n".join(ANIM_MANUAL_HEAD + [""] + list(MetaMixin.ANIM_SYNTAX)
                     + [""] + list(MetaMixin.ANIM_EXAMPLE))


def _styles_manual() -> str:
    return "\n".join(STYLES_MANUAL_HEAD + ["", STYLE_SPEC_PROMPT.format(
        brief=_REF_BRIEF)])


def _world_manual() -> str:
    from studio.prompts import world_vocab_block
    return "\n".join(world_vocab_block())


def _tools_manual() -> str:
    from studio.prompts import tools_prompt
    return tools_prompt(None)


def _features_manual() -> str:
    from studio.prompts import feature_brief
    return feature_brief(None)


# ----------------------------------------------------------------------
# The registry. Order is the panel's display order: foundations first,
# then the asset grammars (the "how to create" manuals), then the
# toggleable motion/look sections, then the library/world JSON
# contracts. keywords drive the panel's search box - "move"/"moving"
# must find the moving manual, which is the gap this round closes.
# ----------------------------------------------------------------------
MANUAL_GROUPS = [
    "FOUNDATIONS",
    "ASSET GRAMMARS",
    "MOTION & LOOK",
    "THE LIBRARY & WORLDS",
]

MANUALS = [
    {"id": "briefing", "group": "FOUNDATIONS", "title": "THE SYSTEM BRIEFING",
     "blurb": "What this pipeline is, why you write a document instead of geometry, the tracks, and what files come out.",
     "keywords": "context briefing system pipeline start overview tracks intro",
     "text": lambda: SYSTEM_CONTEXT},
    {"id": "briefs", "group": "FOUNDATIONS", "title": "WRITING ASSET BRIEFS",
     "blurb": "How to describe an asset so it compiles: silhouette first, one scale number, palette names, the Animations: line, what to leave out.",
     "keywords": "brief briefs describe description silhouette scale palette how to ask",
     "text": lambda: BRIEF_GUIDE},
    {"id": "lighting", "group": "FOUNDATIONS", "title": "LIGHTING & UNITS",
     "blurb": "The real measurements - 1 cell = 1 block = 1 m = 16 voxels - the 0-15 light scale, what blocks light, and how to pick a brightness.",
     "keywords": "light lighting light zones sun units metres meters voxels blocks brightness scale",
     "text": lambda: LIGHTING_GUIDE},
    {"id": "features", "group": "FOUNDATIONS", "title": "THE FEATURE BRIEFING",
     "blurb": "The whole studio, feature by feature: what every build type can do, which doors exist, what is bulk, what is JSON.",
     "keywords": "features feature matrix studio what it can do doors overview",
     "text": _features_manual},
    {"id": "model", "group": "ASSET GRAMMARS", "title": "MODELS (BLOCKY RIGS)",
     "blurb": "The model grammar: coloured boxes on named bones with pivots, attachments, sockets - the blocky-3D track, end to end.",
     "keywords": "model models rig rigs bones boxes blocky mesh create grammar syntax mob character",
     "text": lambda: _db_track_manual("model", "MODELS")},
    {"id": "prop", "group": "ASSET GRAMMARS", "title": "PROPS (SMOOTH CAD)",
     "blurb": "The prop grammar: 2D profiles swept by extrude / revolve / loft, holes for watertight parts - the smooth-3D track.",
     "keywords": "prop props cad smooth profile extrude revolve loft parametric create grammar syntax",
     "text": lambda: _db_track_manual("prop", "PROPS")},
    {"id": "texture", "group": "ASSET GRAMMARS", "title": "TEXTURES & RECIPES",
     "blurb": "The texture grammar: layers, noise, bricks, gradients, bevels on a 32x32/64x64 atlas; how a recipe document is written.",
     "keywords": "texture textures recipe recipes tile atlas layers palette material create grammar syntax",
     "text": lambda: _db_track_manual("texture", "TEXTURES")},
    {"id": "structure", "group": "ASSET GRAMMARS", "title": "STRUCTURES (BUILDINGS)",
     "blurb": "The structure grammar - write volumes, never cells - rooms, forms, materials, ruin generators, plus the architectural doctrine.",
     "keywords": "structure structures building buildings architecture house tower room rooms volume cells create grammar syntax",
     "text": _structure_manual},
    {"id": "flora", "group": "ASSET GRAMMARS", "title": "FLORA & BOTANY (PLANTS)",
     "blurb": "The flora grammar - organic vegetation, not grid cells - trunks, roots, branches, canopies, plus the botany species profile.",
     "keywords": "flora plant plants tree trees botany vegetation canopy trunk roots create grammar syntax",
     "text": _flora_manual},
    {"id": "sfx", "group": "ASSET GRAMMARS", "title": "SOUND BANKS",
     "blurb": "The sfx grammar: named cues by synthesis - voices, params, naming - the studio renders each to a real WAV.",
     "keywords": "sfx sound sounds audio bank cue cues synth voice create grammar syntax",
     "text": lambda: _db_track_manual("sfx", "SOUND BANKS")},
    {"id": "vfx", "group": "ASSET GRAMMARS", "title": "VFX DEFINITIONS",
     "blurb": "The vfx grammar: particle effect definitions - spark, burst, ring, flash, smoke, trail, muzzle, beam, aura, debris.",
     "keywords": "vfx fx particles effects spark burst ring flash smoke trail beam create grammar syntax",
     "text": lambda: _db_track_manual("vfx", "VFX")},
    {"id": "animation", "group": "MOTION & LOOK", "title": "ANIMATIONS & CLIPS",
     "blurb": "The full clip syntax: keys on bones, eases, events (hit/telegraph/window/sfx/camera), sockets, fx, timing doctrine, walk cycles.",
     "keywords": "animation animations animate clip clips key keyframe keys bone bones event events combat ease socket walk idle attack",
     "text": _animation_manual},
    # (2026.12.23-7) THE SEQUENCES MANUAL - the last grammar the packer
    # was missing. Sits right after the animation manual it chains on:
    # clips are the vocabulary, sequences are the sentences.
    {"id": "combos", "group": "MOTION & LOOK", "title": "SEQUENCES (ANIMATION COMBOS)",
     "blurb": "The strata.animcombo.v1 grammar: named, ordered steps over the clips a rig already has - per-step speed, wait, hold, vfx + sfx, loop - plus the per-rig judging rule and replace/merge.",
     "keywords": "sequence sequences combo combos animcombo chain preset presets step steps speed hold wait delay jump land movement emote display",
     "text": lambda: COMBOS_MANUAL},
    {"id": "styles", "group": "MOTION & LOOK", "title": "STYLES & LOCKS",
     "blurb": "How a look is specified as JSON - palette, complexity, symmetry, silhouette, forbid - and how the spec becomes a scoped style lock.",
     "keywords": "style styles lock locks look art direction palette lut theme spec",
     "text": _styles_manual},
    {"id": "moving", "group": "THE LIBRARY & WORLDS", "title": "MOVING, CUT & COPY",
     "blurb": "How items move: the keyboard (cut+paste moves, copy+paste duplicates), the move/copy/folders-move JSON endpoints, and the plan ops for it.",
     "keywords": "move moving moved relocate relocation reorganize reorganise transfer file filing refile cut copy paste clipboard duplicate folder folders json undo plan",
     "text": lambda: MOVING_MANUAL},
    {"id": "world", "group": "THE LIBRARY & WORLDS", "title": "WORLD OPS (SCENE JSON)",
     "blurb": "The db.world.ops.v1 vocabulary: place/fill/erase/paint, the Core 12 forms, assets on the canvas, sun, light zones, groups, control ops.",
     "keywords": "world worlds scene canvas terrain blocks place fill erase ops json builder level map",
     "text": _world_manual},
    {"id": "tools", "group": "THE LIBRARY & WORLDS", "title": "EVERY JSON YOU CAN SEND",
     "blurb": "The tool-call contract: the plan ops, the world ops, the slot map, the pick and rename JSONs, the GET read side, settings and lock steps.",
     "keywords": "tools json api endpoints plan ops contract agent tool calls http mcp",
     "text": _tools_manual},
]

_BY_ID = {m["id"]: m for m in MANUALS}

# (2026.12.23-7) THE EVERYTHING PRESET, script-friendly: the exact ids of
# every manual, in registry order - the same list the special id "*"
# expands to inside build_manual_prompt, exposed so a caller can tick,
# compare or count without re-deriving it. The operator's ask: "also
# make one prompt that gives a new AI all the context about all of the
# syntaxes of like the general model and like one where it's the most
# complete with all of the formats and shit for not just the model
# types and shit but also like the common actions too."
ALL_MANUAL_IDS = [m["id"] for m in MANUALS]

# Manual texts are deterministic, so they are built once per process.
_CACHE = {}


def _asset_rows(storage, where: str, args: tuple) -> list:
    """Project rows joined with their head commit, for the two
    workspace-dependent blocks (refer + folder scope)."""
    if storage is None:
        return []
    try:
        with storage._connect() as conn:
            return conn.execute(
                "SELECT p.name AS name, p.track AS track, p.folder AS folder,"
                "       p.updated_at AS updated_at, c.tag AS tag, c.status AS status,"
                "       c.note AS note"
                "  FROM projects p LEFT JOIN commits c ON c.id = p.head_commit_id"
                f" WHERE {where} ORDER BY p.name COLLATE NOCASE",
                args).fetchall()
    except Exception:
        return []


def _refer_block(storage, names, limit: int = 12) -> tuple:
    """(block_text, missing_names) - the WHAT TO REFER TO section.

    Names match case-insensitively; anything that matches nothing is
    named in the block so the operator hears about it, never a silent
    drop (the same law the plan's find op follows).
    """
    wanted = [str(n or "").strip() for n in (names or []) if str(n or "").strip()]
    if not wanted or storage is None:
        return None, []
    lowered = {w.lower() for w in wanted}
    rows = _asset_rows(storage, "LOWER(p.name) IN (" + ",".join("?" * len(lowered)) + ")",
                       tuple(lowered))
    found = {r["name"].lower() for r in rows}
    missing = [w for w in wanted if w.lower() not in found]
    lines = ["WHAT TO REFER TO - the operator's own assets this ask is about",
             "(read their briefs, match their names and their look; do not",
             " invent assets that are not listed here)"]
    for r in rows[:limit]:
        bits = [f"  - {r['name']}   [{r['track']}]"]
        if r["folder"]:
            bits.append(f" in {r['folder']}")
        bits.append(f"   head {r['tag'] or '-'} {r['status']}")
        note = (r["note"] or "").strip()
        if note:
            bits.append(f"   “{note[:120]}”")
        lines.append("".join(bits))
    if len(rows) > limit:
        lines.append(f"  (… {len(rows) - limit} more, truncated - ask with a")
        lines.append("   query if you need the rest)")
    if missing:
        lines.append("NOT FOUND (no asset of this name - the operator should")
        lines.append("  check the spelling): " + ", ".join(missing))
    return "\n".join(lines), missing


def _folder_block(storage, folder: str, limit: int = 120):
    """The FOLDER-SCOPE CONTEXT section: the library page for one
    folder - every asset under it with its track and head status, so
    the receiving AI knows what already exists in the scope."""
    folder = str(folder or "").strip().strip("/")
    if not folder or storage is None:
        return None
    rows = _asset_rows(
        storage, "(p.folder = ? OR p.folder LIKE ?)",
        (folder, folder + "/%"))
    lines = [f"FOLDER CONTEXT - the scope \"{folder}\": what already exists",
             "(the operator's ask is about this folder; these are its real",
             " assets - reuse them, do not duplicate them under new names)"]
    for r in rows[:limit]:
        status = r["status"] or "-"
        lines.append(f"  - {r['name']}   [{r['track']}]   {r['tag'] or '-'} {status}"
                     + (f"   ({r['folder']})" if r["folder"] != folder else ""))
    if len(rows) > limit:
        lines.append(f"  (… {len(rows) - limit} more in this folder)")
    if not rows:
        lines.append("  (the folder is empty or does not exist yet)")
    return "\n".join(lines)


def manual_text(manual_id: str) -> str:
    if manual_id not in _CACHE:
        _CACHE[manual_id] = str(_BY_ID[manual_id]["text"]())
    return _CACHE[manual_id]


def manuals_list() -> dict:
    """The registry for the panel: every manual with its metadata and the
    honest size of its text, in display order."""
    return {"ok": True, "groups": MANUAL_GROUPS,
            "manuals": [{"id": m["id"], "group": m["group"],
                         "title": m["title"], "blurb": m["blurb"],
                         "keywords": m["keywords"],
                         "chars": len(manual_text(m["id"]))}
                        for m in MANUALS]}


def build_manual_prompt(ids: list, note: str = "", refer=None,
                        folder: str = "", storage=None) -> dict:
    """Combine the ticked manuals into ONE prompt, in registry order.

    The NEUTRAL base is the manuals themselves - context-free
    reference text. The operator's customization rides AFTER them,
    in the order the ask reads: the folder scope, then the referents,
    then the note (the one part that is about THIS ask rather than
    standing law - it stays last, closest to the operator's hand).
    """
    wanted = []
    for mid in (ids or []):
        token = str(mid or "").strip()
        # (2026.12.23-7) THE EVERYTHING PRESET - "*" (or "all") expands
        # to every manual in registry order, deduplicated, so ONE call
        # builds the most complete prompt the studio can produce. For
        # any other id list the behavior is exactly what it always was.
        if token == "*" or token.lower() == "all":
            for m in MANUALS:
                if m not in wanted:
                    wanted.append(m)
            continue
        m = _BY_ID.get(token)
        if m and m not in wanted:
            wanted.append(m)
    if not wanted:
        raise ValueError("Tick at least one manual first.")
    n = len(wanted)
    head = ["DESIGNBRIDGE STUDIO - COMBINED REFERENCE MANUAL",
            f"{n} section(s): " + ", ".join(m["title"] for m in wanted) + ".",
            ""] + list(_HEAD_LINES)
    parts = ["\n".join(head)]
    sections = []
    for i, m in enumerate(wanted, 1):
        txt = manual_text(m["id"])
        bar = "=" * 64
        parts.append("\n".join([bar, f"SECTION {i} OF {n} - {m['title']}", bar]))
        parts.append(txt)
        sections.append({"id": m["id"], "title": m["title"], "chars": len(txt)})
    fb = _folder_block(storage, folder)
    if fb:
        parts.append(fb)
        sections.append({"id": "folder:" + folder, "title": "FOLDER CONTEXT "
                        + folder, "chars": len(fb)})
    rb, _missing = _refer_block(storage, refer)
    if rb:
        parts.append(rb)
        sections.append({"id": "refer", "title": "WHAT TO REFER TO",
                        "chars": len(rb)})
    note = str(note or "").strip()
    if note:
        parts.append("YOUR NOTE, FROM THE OPERATOR\n" + note)
        sections.append({"id": "note", "title": "THE OPERATOR'S NOTE",
                         "chars": len(note)})
    prompt = "\n\n".join(parts)
    return {"ok": True, "prompt": prompt, "sections": sections,
            "chars": len(prompt), "tokens": round(len(prompt) / 4)}
