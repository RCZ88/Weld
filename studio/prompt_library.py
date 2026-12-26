"""THE PROMPT LIBRARY - every prompt the studio can produce, read-only.

(2026.12.23-8) WHY-FIRST, the operator's words, verbatim:

  "i should be able to see all of the prompts. so like one button on
   the prompts page allow me to see like just a library of prompts.
   not to be copied just for me to check them."

  "how is the prompts stored btw? in markdown files? it shouldn't be
   really on codes directly no? so it will be clear if it's on its
   own file right?"

This module is the REGISTRY of every prompt text the studio can build:
the 17 Manual Packer manuals, the derived COMPLETE PROMPT, the
per-track asset grammars, the per-rig animate and sequences asks, the
plan prompt with the live library baked in, the batch asks, the setup
prompt - one honest list with sizes, and one view door that serves the
full text. It is READ-ONLY by contract: the copy doors stay exactly
where they were (the prompt shelf, the packer, the workbench); this
library adds zero ways to copy and answers "what even exists?"

THE HONESTY LAWS this registry is written under:

  1. NEVER LIE ABOUT A SIZE. library_list() never builds a heavy or
     workspace-dependent text; those rows carry chars: -1 and say so.
     Static texts are measured once per process (the same cache the
     Manual Packer warms), so a size shown here is the real len().

  2. NEVER INVENT AN ID. Every entry below is produced by a real builder
     that exists in the code today. If a builder cannot run (no asset
     open, no rig to animate, designbridge.py missing), the VIEW says
     so with an honest {"ok": false, "error": ...} - never a 500, never
     a blank pane, never a made-up stand-in pretending to be the real
     text. Placeholders are allowed ONLY where they say they are
     placeholders, in the row note AND in the view's placeholder flag.

  3. ONE COPY OF EVERY GRAMMAR. The library owns no prompt text of its
     own; every entry builds through the module that owns the grammar
     (prompt_manuals, guides, designbridge's prompt_for, prompts.py,
     runbook.py, storage/meta.py, mcp.py, roles.py), so this list can
     never drift from what the doors actually serve.

The operator's second quote is answered by tools/export_prompt_files.py
(prompts/ - one .md per entry, generated, never hand-edited) and by the
storage-model note shipped in every view: round-trip prompts are
TEMPLATES baked with live library state at call time (code is their
source of truth because their text changes with the library); one-way
manuals and system texts are static, and the generated files are their
readable copies.
"""

from studio.compile_bridge import HAS_DESIGNBRIDGE, db_core

# The six display groups, in reading order: what the studio is, how to
# write each asset, how things move and look, the paste-back asks, the
# automation contracts, and the setup texts.
LIBRARY_GROUPS = [
    "FOUNDATIONS",
    "ASSET GRAMMARS",
    "MOTION & LOOK",
    "ROUND-TRIPS",
    "AUTOMATION & TOOLS",
    "SYSTEM & SETUP",
]

# The mandate's placeholder wording - shown in the row note, the view
# note, and the generated file header, so the read-only copy can never
# be mistaken for the live bake.
PLACEHOLDER_NOTE = ("(shown with a placeholder — open an asset and reopen "
                    "the library for the live-baked version)")

_STORAGE_MODEL_NOTE = ("Round-trip prompts are templates baked with your "
                       "live library at call time; reference manuals are "
                       "static.")

# The brief slot of a per-asset grammar prompt when nothing is open. It
# says what it is, so a reader can never mistake it for a real ask.
PLACEHOLDER_BRIEF = ("(placeholder brief — this slot bakes the open asset's "
                     "real brief at call time)")

# Texts built once per process (static prompts only; nothing that takes
# a workspace is ever cached here). Same pattern as prompt_manuals._CACHE.
_CACHE = {}

# Filled after the first successful view of the derived COMPLETE PROMPT
# so later list calls can show its real size instead of an estimate.
_COMPLETE_CHARS = {"n": -1}


def _cached(key: str, fn):
    if key not in _CACHE:
        _CACHE[key] = str(fn())
    return _CACHE[key]


# ---------------------------------------------------------------------
# the brief an open asset contributes to a per-asset grammar prompt
# ---------------------------------------------------------------------

def _resolve_project(project, storage=None):
    """project may already be an asset dict, or an id to resolve through
    the live bootstrap. Returns (project_id or "", asset dict or None)."""
    if isinstance(project, dict):
        pid = str(project.get("id") or "").strip()
        return (pid, project)
    pid = str(project or "").strip()
    if not pid:
        return ("", None)
    if storage is not None:
        try:
            boot = storage.get_bootstrap_state()
            proj = ((boot.get("projects") or {}).get(pid)) or None
            if proj is not None:
                return (pid, proj)
        except Exception:
            pass
    return (pid, None)


def _project_brief(storage, pid: str, proj: dict) -> str:
    """The operator's own words about the open asset - the head
    revision's note (the one-line ask that produced it), falling back
    to an honest 'no brief yet' line. Never invented content."""
    name = str((proj or {}).get("name") or pid or "this asset")
    note = ""
    try:
        head = str((proj or {}).get("headCommitId") or "")
        if storage is not None and head:
            row = storage._commit_row(pid, head) or {}
            note = str(row.get("note") or "").strip()
    except Exception:
        note = ""
    if note:
        return f"{name} — {note}"
    return (f"{name} — (no brief on the head revision yet; the workbench "
            "bakes the operator's live instruction here at call time)")


def _track_of(proj: dict) -> str:
    return str((proj or {}).get("track") or "").strip().lower()


# ---------------------------------------------------------------------
# the placeholder renders for the per-rig asks. These mirror the REAL
# builder's static shape (studio/storage/meta.py) with a clearly fake
# rig, because the real builder needs a compiling model document that
# only a live workspace has. Flagged placeholder everywhere they appear.
# ---------------------------------------------------------------------

_PLACEHOLDER_RIG = [
    "  root    pivot (0, 0, 0)     # placeholder rig - not a real asset",
    "  torso   pivot (0, 7, 0)    # placeholder rig - not a real asset",
    "  head    pivot (0, 13, 0)   # placeholder rig - not a real asset",
    "  arm_l   pivot (-5, 10, 0)  # placeholder rig - not a real asset",
    "  arm_r   pivot (5, 10, 0)   # placeholder rig - not a real asset",
    "  leg_l   pivot (-2, 6, 0)   # placeholder rig - not a real asset",
    "  leg_r   pivot (2, 6, 0)    # placeholder rig - not a real asset",
]


def _anim_ask_placeholder(batch: bool = False) -> str:
    """The ANIMATE THIS REVISION ask, placeholder form (single or batch).
    The real per-rig ask (storage.animation_brief /
    storage.animation_brief_batch) adds the rig's REAL bone names and
    the clips its folder's animation lock requires; those exist only
    in a live workspace, so the read-only copy teaches the same syntax
    over a rig that says it is a placeholder."""
    from studio.storage.meta import MetaMixin as M
    if batch:
        head = [
            "Write keyframe animation for 1 existing rig(s), in one answer.",
            "",
            "Return ONLY `animation` blocks (plus optional `fx` and `socket`",
            "lines), grouped per asset. Before each group, write a line",
            "exactly like",
            '    @asset <asset name>',
            "so the studio can file each group under the right rig. Do NOT",
            "repeat any model, bone or box - the geometry is approved and",
            "will be reused.",
            "",
        ]
    else:
        head = [
            'Write keyframe animation for an existing rig named '
            '"(placeholder rig)".',
            "",
            "Return ONLY `animation` blocks (plus optional `fx` and `socket` "
            "lines).",
            "Do NOT repeat the model, the bones or the boxes - the geometry "
            "is",
            "already approved and will be reused exactly as it is. Anything "
            "else",
            "you send for it will be ignored.",
            "",
        ]
    P = head + [
        "THE RIG YOU ARE ANIMATING - these bone names are the only legal "
        "targets:",
    ] + _PLACEHOLDER_RIG + [
        "",
        "A bone rotates about its own pivot and carries its children with it.",
    ]
    P += [""] + list(M.ANIM_SYNTAX)
    P += ["", "CLIPS WANTED: idle, walk, attack, hit, death", ""]
    if batch:
        P += ["HOW TO ANSWER",
              "  @asset <name>",
              '  animation "clip" ...',
              "  ...its keys and events...",
              "  Every clip of every rig, one answer, nothing else.", ""]
    P += list(M.ANIM_EXAMPLE)
    return "\n".join(P)


def _combo_ask_placeholder() -> str:
    """The sequences/combo ask (strata.animcombo.v1), placeholder form.
    The real ask (storage.anim_combos_prompt) lists the rig's REAL
    clips, effects and cue names; the read-only copy teaches the same
    grammar over a placeholder asset line."""
    from studio.storage.meta import MetaMixin as M
    P = [
        "ANIMATION COMBOS - sequence the clips these rigs ALREADY have.",
        "",
        "A combo is a NAMED, ORDERED LIST OF STEPS over a rig's existing clips:",
        "- each STEP names a clip that rig really has, its own speed (ANY value",
        "  0.25-2, e.g. 0.55 for a heavy wind-up or 1.25 for a fast jab), an",
        "  optional delay (seconds it WAITS before it starts - the beat between",
        "  steps), an optional hold (seconds to pause at the step's end), an",
        "  optional vfx and an optional sfx cue fired when the step starts.",
        "- combos play step after step: jump -> fall -> land, windup -> strike ->",
        "  recover, and so on. loop=true makes the whole sequence repeat.",
        "- give several combos per rig where they make sense (combat, movement,",
        "  emotes); the operator plays each by name.",
        "",
        "Reply with ONE JSON object, format strata.animcombo.v1, like:",
        M.COMBO_EXAMPLE,
        "",
        "@asset (placeholder rig - not a real asset)",
        "  clips: (the real ask lists this rig's own clips, effects and cue",
        "         names with their durations - a placeholder rig has none)",
    ]
    return "\n".join(P)


# ---------------------------------------------------------------------
# the bakers. Each returns (text, baked: bool, placeholder: bool, note).
# A baker may RAISE; library_view turns that into an honest error row.
# ---------------------------------------------------------------------

def _bake_manual(mid: str):
    from studio.prompt_manuals import manual_text
    txt = manual_text(mid)
    return (txt, False, False,
            "One-way reference manual - the same text the Manual Packer "
            "combines. " + _STORAGE_MODEL_NOTE)


def _bake_complete():
    from studio.prompt_manuals import build_manual_prompt
    res = build_manual_prompt(["*"], storage=None)
    txt = str(res.get("prompt") or "")
    _COMPLETE_CHARS["n"] = len(txt)
    return (txt, False, False,
            "Every manual in the registry, in registry order, joined by "
            "the packer - THE COMPLETE PROMPT (the packer's one-click "
            "everything preset is the same build). One-way; nothing "
            "comes back.")


def _bake_scale_anchors():
    from studio.styles import scale_anchors_text
    return (scale_anchors_text("model"), False, False,
            "The proportion module every geometry prompt carries - one "
            "canonical scale table, so the prompts and the scale lint "
            "cannot disagree about what a humanoid is.")


def _bake_style_spec():
    from studio.guides import STYLE_SPEC_PROMPT
    txt = STYLE_SPEC_PROMPT.format(
        brief="(the operator's art-direction words ride this slot at call "
              "time - the STYLE SPEC card's ask bakes them live)")
    return (txt, False, False,
            "The style-spec round trip (the STYLE SPEC card's ask): the "
            "brief slot bakes the operator's live words at call time; the "
            "reply is pasted back as a style lock.")


def _bake_track(track: str, project=None, storage=None):
    """The per-track asset grammar prompt. For the five designbridge
    tracks the text carries a brief slot (THE BRIEF): baked with the
    open asset's own brief when the track matches, a placeholder brief
    otherwise. structure / flora have no brief slot - their grammar is
    the guides text, static by construction."""
    pid, proj = _resolve_project(project, storage)
    if track in ("structure", "flora"):
        from studio.prompt_manuals import manual_text
        note = ("The {} track's per-asset grammar - the same guides text "
                "the workbench teaches; the workbench bake adds the role, "
                "the scale anchors and the output contract around it at "
                "call time.".format(track))
        return (manual_text(track), False, False, note)
    if not (HAS_DESIGNBRIDGE and db_core is not None):
        raise RuntimeError("the {} grammar prompt needs designbridge.py "
                           "beside the studio - it is missing from this "
                           "install".format(track))
    live = proj is not None and _track_of(proj) in ("", track, "auto")
    if live:
        brief = _project_brief(storage, pid, proj)
        baked, note = True, "Baked with the open asset's own brief."
    else:
        brief = PLACEHOLDER_BRIEF
        baked, note = False, PLACEHOLDER_NOTE
    txt = db_core.prompt_for(track, brief)
    return (txt, baked, not live, note)


def _bake_animate_ask(project=None, storage=None, batch=False):
    pid, proj = _resolve_project(project, storage)
    if proj is None or storage is None:
        return (_anim_ask_placeholder(batch), False, True, PLACEHOLDER_NOTE)
    if batch:
        res = storage.animation_brief_batch({"assets": [pid]})
    else:
        res = storage.animation_brief(pid)
    txt = str(res.get("prompt") or "")
    if not txt.strip():
        raise RuntimeError("the animate ask came back empty for this rig")
    return (txt, True, False,
            "Baked against the open rig's real bones and its folder's "
            "animation lock.")


def _bake_combo_ask(project=None, storage=None):
    pid, proj = _resolve_project(project, storage)
    if proj is None or storage is None:
        return (_combo_ask_placeholder(), False, True, PLACEHOLDER_NOTE)
    res = storage.anim_combos_prompt({"projectId": pid})
    txt = str(res.get("prompt") or "")
    if not txt.strip():
        raise RuntimeError("the sequences ask came back empty for this rig")
    return (txt, True, False,
            "Baked against the open rig's real clips, effects and cues.")


def _bake_plan(storage=None):
    if storage is None:
        raise RuntimeError("the plan prompt bakes the live library at call "
                           "time - this view needs the studio's storage "
                           "(open the studio and use the in-app library)")
    from studio.runbook import runbook_prompt
    return (runbook_prompt(storage, {}), True, False,
            "Baked over your live library right now - the same build the "
            "RUNBOOK door copies; the reply is pasted back as a plan.")


def _bake_jsonpick(storage=None):
    if storage is None:
        raise RuntimeError("the pick-by-JSON prompt needs the live library "
                           "- open the studio and use the in-app library")
    from studio.prompts import jsonpick_prompt
    return (jsonpick_prompt(storage), True, False,
            "Baked over your live library - the asset-picking ask; the "
            "reply is pasted back into PICK BY JSON.")


def _bake_blockplan(storage=None):
    from studio.prompts import blockplan_prompt
    instr = ("(placeholder instruction — the PLAN THE BLOCKS door bakes "
             "the operator's instruction here at call time)")
    textures, lock, forms = [], "", []
    if storage is not None:
        try:
            textures = storage.list_textures()
            lock = storage.effective_lock("", "")
        except Exception:
            textures, lock = [], ""
    txt = blockplan_prompt(instr, textures, lock, forms)
    return (txt, bool(storage), True,
            "The block-plan ask for a structure. " +
            ("Baked with your library's real textures and the studio's "
             "resolved style lock; " if storage is not None else "")
            + "the instruction slot is a placeholder - the PLAN THE BLOCKS "
            "door bakes the operator's instruction at call time.")


def _bake_zones(project=None, storage=None):
    from studio.prompts import zones_prompt
    pid, proj = _resolve_project(project, storage)
    if proj is not None and storage is not None:
        try:
            boot = storage.get_bootstrap_state()
            cm = storage._commit_row(pid, str(proj.get("headCommitId") or ""))
            from studio.compile_bridge import compile_source
            res = compile_source((cm["dsl"] if cm else "") or "")
            if res.ok and res.kind == "structure":
                d = res.doc
                ys = sorted({y for (_x, y, _z) in d.cells})
                txt = zones_prompt(d.name, d.size,
                                   [dict(z) for z in (getattr(d, "zones", None)
                                                      or [])], ys)
                return (txt, True, False,
                        "Baked against the open structure's real floors and "
                        "zones.")
        except Exception:
            pass
    txt = zones_prompt("(placeholder structure)", (2000, 128, 2000), [], [])
    return (txt, False, True, PLACEHOLDER_NOTE +
            " Zones are for structures that compile.")


def _bake_world(storage=None, tex=False):
    if storage is None:
        raise RuntimeError("the world prompt bakes the live canvas and the "
                           "placeable library at call time - this view "
                           "needs the studio's storage")
    from studio.prompts import world_prompt, world_tex_prompt
    if tex:
        return (world_tex_prompt(storage, None), True, False,
                "Baked over your live library and worlds - the world "
                "texture pass; the reply is pasted back in WORLD mode.")
    return (world_prompt(storage, None, "staged"), True, False,
            "Baked over your live library and worlds - the staged form "
            "(the catalog first, the folder's name page on request); the "
            "reply is pasted back in WORLD mode.")


def _bake_slotmap_batch(storage=None):
    if storage is None:
        raise RuntimeError("the batch mapping ask needs the live library "
                           "- open the studio and use the in-app library")
    from studio.prompts_batch import slotmap_prompt_batch
    tg = storage.slotmap_targets("", limit=60)
    tex = storage.usable_textures()
    txt = slotmap_prompt_batch(tg, tex, ask="",
                              scope="")
    note = ("Baked over your live models, colour slots and textures - the "
            "batch mapping ask; the reply is pasted back into BATCH "
            "MAPPING.")
    if not tg:
        note = ("No model or prop with colour slots exists in this "
                "workspace yet, so the ask lists none - it bakes the real "
                "set the moment one does. " + note)
    return (txt, True, False, note)


def _bake_blockshapes(storage=None):
    if storage is None:
        raise RuntimeError("the block-shapes ask needs the live library - "
                           "open the studio and use the in-app library")
    from studio.prompts_batch import blockshapes_prompt
    cands = storage.blockshape_candidates("")
    txt = blockshapes_prompt(cands)
    note = ("Baked over your live structures' block-shape candidates - the "
            "reply is pasted back into the block-shape door.")
    if not cands:
        note = ("No structure in this workspace carries block-shape "
                "candidates yet, so the ask lists none - it bakes the "
                "real set the moment one does. " + note)
    return (txt, True, False, note)


def _bake_fixbatch(storage=None):
    if storage is None:
        raise RuntimeError("the fix-batch ask scans the live library - "
                           "open the studio and use the in-app library")
    from studio.prompts import fixbatch_prompt
    res = fixbatch_prompt(storage)
    txt = str(res.get("prompt") or "")
    if not txt.strip():
        return ("Nothing in this workspace currently fails its compile, so "
                "the repair prompt has nothing to list. The FIX BATCH door "
                "scans your folders at call time and lists every broken "
                "asset with its error lines and its source - that is the "
                "text this row shows when something IS broken.",
                True, False,
                "Live scan: no asset currently fails, so the prompt is "
                "empty - the door bakes the real list the moment "
                "something breaks.")
    return (txt, True, False,
            "Baked over your live broken assets right now - the repair "
            "ask; the reply is pasted back into FIX BATCH.")


def _bake_editbatch(project=None, storage=None):
    pid, proj = _resolve_project(project, storage)
    if proj is None:
        raise RuntimeError("the edit-batch ask needs a selection - open an "
                           "asset and reopen the library for the "
                           "live-baked version")
    if storage is None:
        raise RuntimeError("the edit-batch ask needs the live library")
    from studio.prompts import editbatch_prompt
    res = editbatch_prompt(
        storage, [pid or proj.get("id")],
        instruction="(placeholder instruction — the operator's edit rides "
                    "this slot at call time)",
        include_source=False)
    txt = str(res.get("prompt") or "")
    if not txt.strip():
        raise RuntimeError("the edit-batch ask came back empty for this "
                           "selection")
    return (txt, True, True,
            "Baked against the open asset with a placeholder instruction "
            "(the operator's edit rides that slot at call time); each "
            "asset's current document is embedded by the EDIT BATCH door "
            "itself.")


def _bake_restyle(storage=None):
    if storage is None:
        raise RuntimeError("the restyle ask scans the live library - open "
                           "the studio and use the in-app library")
    from studio.prompts import restyle_prompt
    res = restyle_prompt(storage, folder="", include_source=False)
    txt = str(res.get("prompt") or "")
    if not txt.strip():
        raise RuntimeError("nothing in this workspace to restyle yet - "
                           "create an asset first")
    return (txt, True, False,
            "Baked over your live library and the resolved style lock - "
            "the restyle ask (sources not embedded in this read-only "
            "view; the RESTYLE door embeds them).")


def _bake_batch_prompts():
    from studio.prompts import build_batch_prompt
    res = build_batch_prompt({"items": [{
        "name": "(placeholder asset)",
        "kind": "model",
        "instruction": PLACEHOLDER_BRIEF}]})
    txt = str(res.get("prompt") or "")
    if not txt.strip():
        raise RuntimeError("the batch prompt builder came back empty")
    return (txt, False, True,
            PLACEHOLDER_NOTE + " The COPY ALL ASSET PROMPTS door bakes "
            "one grammar per distinct track with your real list of briefs.")


def _bake_setup(base_url=None):
    from studio.mcp import build_setup_prompt
    txt = build_setup_prompt(base_url or "http://127.0.0.1:8765")
    return (txt, False, False,
            "THE ONE SETUP PROMPT - the whole connect story (MCP config, "
            "HTTP doors, the tool catalogue, the honesty rules), built "
            "from the live tool registry. One-way.")


def _bake_coder_brief(storage=None):
    if storage is None:
        raise RuntimeError("the coder brief lists the live library's real "
                           "assets - open the studio and use the in-app "
                           "library")
    from studio.roles import coder_brief
    return (coder_brief(storage, {}), True, False,
            "Baked with your library's real asset names - the zero-context "
            "briefing for a coding agent, pasted as the FIRST message of "
            "an agent session.")


# ---------------------------------------------------------------------
# THE REGISTRY. Display order is the reading order: the six groups in
# LIBRARY_GROUPS, entries in their group's order. Manual ids are the
# Manual Packer's own ids (one id, one truth); everything else gets a
# prefixed id of its own.
#
# Per entry:
#   id          unique; manuals reuse the packer ids
#   title       the row's name
#   group       one of LIBRARY_GROUPS
#   kind        'manual' | 'round-trip' | 'per-asset' | 'system'
#   source      module.name that owns the text (mono, shown in the row)
#   needsAsset  'model' | 'any' | None - what makes the bake live
#   note        the honest one-liner shown in the row
#   cheap       True when library_list may build+cache the text to
#               measure it (static, no workspace); False -> chars: -1
#   heavy       derived giants - never measured at list time
# ---------------------------------------------------------------------

_NEEDS_PLACEHOLDER_LINE = ("(opens with a placeholder — open an asset "
                          "first for the live bake)")

_REGISTRY = [
    # ---------------- FOUNDATIONS ----------------
    {"id": "complete", "title": "THE COMPLETE PROMPT — EVERY MANUAL, ONE TEXT",
     "group": "FOUNDATIONS", "kind": "manual",
     "source": "studio.prompt_manuals build_manual_prompt(['*'])",
     "needsAsset": None, "heavy": True, "cheap": False,
     "note": "All 17 manuals in registry order, joined - the most complete "
             "reference the studio can produce. Expensive to build, so the "
             "row estimates the size and the view builds it for real."},
    {"id": "briefing", "title": "THE SYSTEM BRIEFING",
     "group": "FOUNDATIONS", "kind": "manual",
     "source": "studio.guides SYSTEM_CONTEXT",
     "needsAsset": None, "cheap": True,
     "note": "What this pipeline is, the tracks, the document-not-geometry "
             "contract - the first paste of a new chat."},
    {"id": "briefs", "title": "WRITING ASSET BRIEFS",
     "group": "FOUNDATIONS", "kind": "manual",
     "source": "studio.guides BRIEF_GUIDE",
     "needsAsset": None, "cheap": True,
     "note": "How to describe an asset so it compiles: silhouette first, one "
             "scale number, palette names."},
    {"id": "lighting", "title": "LIGHTING & UNITS",
     "group": "FOUNDATIONS", "kind": "manual",
     "source": "studio.guides LIGHTING_GUIDE",
     "needsAsset": None, "cheap": True,
     "note": "The real measurements - 1 cell = 1 block = 1 m = 16 voxels - "
             "and the 0-15 light scale."},
    {"id": "features", "title": "THE FEATURE BRIEFING",
     "group": "FOUNDATIONS", "kind": "manual",
     "source": "studio.prompts.feature_brief",
     "needsAsset": None, "cheap": True,
     "note": "The whole studio, feature by feature - the same text the "
             "FEATURE BRIEFING door copies."},
    {"id": "scale-anchors", "title": "STRATA SCALE ANCHORS (THE SCALE MODULE)",
     "group": "FOUNDATIONS", "kind": "manual",
     "source": "studio.styles.scale_anchors_text",
     "needsAsset": None, "cheap": True,
     "note": "The proportion module every geometry prompt carries - the "
             "canonical humanoid/block/door anchors and the kind envelopes "
             "the scale lint enforces."},

    # ---------------- ASSET GRAMMARS ----------------
    {"id": "model", "title": "MODELS (BLOCKY RIGS) — THE MANUAL",
     "group": "ASSET GRAMMARS", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['model']",
     "needsAsset": None, "cheap": True,
     "note": "The model grammar as one-way reference (the brief slot says "
             "it is a reference copy)."},
    {"id": "prop", "title": "PROPS (SMOOTH CAD) — THE MANUAL",
     "group": "ASSET GRAMMARS", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['prop']",
     "needsAsset": None, "cheap": True,
     "note": "The prop grammar as one-way reference."},
    {"id": "texture", "title": "TEXTURES & RECIPES — THE MANUAL",
     "group": "ASSET GRAMMARS", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['texture']",
     "needsAsset": None, "cheap": True,
     "note": "The texture grammar as one-way reference."},
    {"id": "structure", "title": "STRUCTURES (BUILDINGS) — THE MANUAL",
     "group": "ASSET GRAMMARS", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['structure']",
     "needsAsset": None, "cheap": True,
     "note": "The structure grammar + the architectural doctrine, as one-way "
             "reference."},
    {"id": "flora", "title": "FLORA & BOTANY (PLANTS) — THE MANUAL",
     "group": "ASSET GRAMMARS", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['flora']",
     "needsAsset": None, "cheap": True,
     "note": "The flora grammar + the botany species profile, as one-way "
             "reference."},
    {"id": "sfx", "title": "SOUND BANKS — THE MANUAL",
     "group": "ASSET GRAMMARS", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['sfx']",
     "needsAsset": None, "cheap": True,
     "note": "The sound-bank grammar as one-way reference."},
    {"id": "vfx", "title": "VFX DEFINITIONS — THE MANUAL",
     "group": "ASSET GRAMMARS", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['vfx']",
     "needsAsset": None, "cheap": True,
     "note": "The vfx grammar as one-way reference."},
    {"id": "track-model", "title": "THE MODEL ASK (PER-ASSET ROUND TRIP)",
     "group": "ASSET GRAMMARS", "kind": "per-asset",
     "source": "designbridge.prompt_for('model')",
     "needsAsset": "any", "cheap": True,
     "note": "The model grammar with the open asset's brief baked in - the "
             "reply is a whole document. " + _NEEDS_PLACEHOLDER_LINE},
    {"id": "track-prop", "title": "THE PROP ASK (PER-ASSET ROUND TRIP)",
     "group": "ASSET GRAMMARS", "kind": "per-asset",
     "source": "designbridge.prompt_for('prop')",
     "needsAsset": "any", "cheap": True,
     "note": "The CAD grammar with the open asset's brief baked in. "
             + _NEEDS_PLACEHOLDER_LINE},
    {"id": "track-texture", "title": "THE TEXTURE ASK (PER-ASSET ROUND TRIP)",
     "group": "ASSET GRAMMARS", "kind": "per-asset",
     "source": "designbridge.prompt_for('texture')",
     "needsAsset": "any", "cheap": True,
     "note": "The texture grammar with the open asset's brief baked in. "
             + _NEEDS_PLACEHOLDER_LINE},
    {"id": "track-structure", "title": "THE STRUCTURE ASK (PER-ASSET ROUND TRIP)",
     "group": "ASSET GRAMMARS", "kind": "per-asset",
     "source": "studio.guides STRUCTURE_GRAMMAR (via prompt_manuals)",
     "needsAsset": None, "cheap": True,
     "note": "The structure track's per-asset grammar - static by "
             "construction; the workbench bake wraps it with the role, "
             "the anchors and the output contract at call time."},
    {"id": "track-flora", "title": "THE FLORA ASK (PER-ASSET ROUND TRIP)",
     "group": "ASSET GRAMMARS", "kind": "per-asset",
     "source": "studio.guides FLORA_GRAMMAR (via prompt_manuals)",
     "needsAsset": None, "cheap": True,
     "note": "The flora track's per-asset grammar - static by construction; "
             "the workbench bake wraps it with the role and the contract "
             "at call time."},
    {"id": "track-sfx", "title": "THE SFX ASK (PER-ASSET ROUND TRIP)",
     "group": "ASSET GRAMMARS", "kind": "per-asset",
     "source": "designbridge.prompt_for('sfx')",
     "needsAsset": "any", "cheap": True,
     "note": "The sound-bank grammar with the open asset's brief baked in. "
             + _NEEDS_PLACEHOLDER_LINE},
    {"id": "track-vfx", "title": "THE VFX ASK (PER-ASSET ROUND TRIP)",
     "group": "ASSET GRAMMARS", "kind": "per-asset",
     "source": "designbridge.prompt_for('vfx')",
     "needsAsset": "any", "cheap": True,
     "note": "The vfx grammar with the open asset's brief baked in. "
             + _NEEDS_PLACEHOLDER_LINE},

    # ---------------- MOTION & LOOK ----------------
    {"id": "animation", "title": "ANIMATIONS & CLIPS — THE MANUAL",
     "group": "MOTION & LOOK", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['animation']",
     "needsAsset": None, "cheap": True,
     "note": "The full clip syntax as one-way reference (bones are per-rig, "
             "so the per-rig ask is the row below)."},
    {"id": "combos", "title": "SEQUENCES (ANIMATION COMBOS) — THE MANUAL",
     "group": "MOTION & LOOK", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['combos']",
     "needsAsset": None, "cheap": True,
     "note": "The strata.animcombo.v1 grammar as one-way reference."},
    {"id": "styles", "title": "STYLES & LOCKS — THE MANUAL",
     "group": "MOTION & LOOK", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['styles']",
     "needsAsset": None, "cheap": True,
     "note": "The style spec grammar + how a spec becomes a scoped lock, as "
             "one-way reference."},
    {"id": "style-spec", "title": "THE STYLE SPEC ASK (ROUND TRIP)",
     "group": "MOTION & LOOK", "kind": "round-trip",
     "source": "studio.guides STYLE_SPEC_PROMPT",
     "needsAsset": None, "cheap": True,
     "note": "The STYLE SPEC card's ask: the operator's art-direction words "
             "bake the brief slot at call time; the reply becomes a style "
             "lock."},
    {"id": "animate-ask", "title": "ANIMATE THIS REVISION (PER-RIG ASK)",
     "group": "MOTION & LOOK", "kind": "per-asset",
     "source": "studio.storage.meta animation_brief",
     "needsAsset": "model", "cheap": False,
     "note": "The clip ask over the open rig's REAL bone names and its "
             "folder's animation lock. " + _NEEDS_PLACEHOLDER_LINE},
    {"id": "animate-batch", "title": "BATCH ANIMATE (MANY RIGS, ONE ASK)",
     "group": "MOTION & LOOK", "kind": "per-asset",
     "source": "studio.storage.meta animation_brief_batch",
     "needsAsset": "model", "cheap": False,
     "note": "One ask for several rigs, @asset-separated, each with its real "
             "bones and clips. " + _NEEDS_PLACEHOLDER_LINE},
    {"id": "combo-ask", "title": "THE SEQUENCES ASK (PER-RIG COMBO ASK)",
     "group": "MOTION & LOOK", "kind": "per-asset",
     "source": "studio.storage.meta anim_combos_prompt",
     "needsAsset": "model", "cheap": False,
     "note": "The strata.animcombo.v1 ask over the open rig's REAL clips, "
             "effects and cues. " + _NEEDS_PLACEHOLDER_LINE},

    # ---------------- ROUND-TRIPS ----------------
    {"id": "jsonpick", "title": "PICK ASSETS BY JSON (THE PICK ASK)",
     "group": "ROUND-TRIPS", "kind": "round-trip",
     "source": "studio.prompts.jsonpick_prompt",
     "needsAsset": None, "cheap": False,
     "note": "The asset-picking ask over your live library; the reply is "
             "pasted back into PICK BY JSON. Size depends on your library."},
    {"id": "blockplan", "title": "PLAN THE BLOCKS (STRUCTURE BLOCK PLAN ASK)",
     "group": "ROUND-TRIPS", "kind": "round-trip",
     "source": "studio.prompts.blockplan_prompt",
     "needsAsset": None, "cheap": False,
     "note": "The block-plan ask for a structure, baked with your library's "
             "real textures and the resolved style lock; the instruction "
             "slot is a placeholder (the operator's words bake it at call "
             "time)."},
    {"id": "zones", "title": "INTERIOR ZONES (PER-STRUCTURE ASK)",
     "group": "ROUND-TRIPS", "kind": "per-asset",
     "source": "studio.prompts.zones_prompt",
     "needsAsset": "any", "cheap": False,
     "note": "The zones ask over a structure's real floors and zones. "
             + _NEEDS_PLACEHOLDER_LINE},
    {"id": "world", "title": "WORLD OPS (SCENE JSON) — THE VOCABULARY MANUAL",
     "group": "ROUND-TRIPS", "kind": "manual",
     "source": "studio.prompts.world_vocab_block (via prompt_manuals)",
     "needsAsset": None, "cheap": True,
     "note": "The db.world.ops.v1 vocabulary - the grammar half of the world "
             "round trip, as its own one-way reference (the packer ships the "
             "same lines)."},
    {"id": "world-build", "title": "THE WORLD BUILDER ASK (SCENE JSON)",
     "group": "ROUND-TRIPS", "kind": "round-trip",
     "source": "studio.prompts.world_prompt",
     "needsAsset": None, "cheap": False,
     "note": "db.world.ops.v1 taught over your live canvas, worlds and "
             "placeable assets; the reply is pasted back in WORLD mode. "
             "Size depends on your library."},
    {"id": "world-tex", "title": "THE WORLD TEXTURE PASS",
     "group": "ROUND-TRIPS", "kind": "round-trip",
     "source": "studio.prompts.world_tex_prompt",
     "needsAsset": None, "cheap": False,
     "note": "The world-wide texture pass over your live worlds. Size "
             "depends on your library."},
    {"id": "slotmap-batch", "title": "BATCH MAPPING (COLOUR -> TEXTURE ASK)",
     "group": "ROUND-TRIPS", "kind": "round-trip",
     "source": "studio.prompts_batch.slotmap_prompt_batch",
     "needsAsset": None, "cheap": False,
     "note": "The batch mapping ask over your live models, colour slots and "
             "textures; the reply is pasted back into BATCH MAPPING."},
    {"id": "blockshapes", "title": "BLOCK SHAPES (THE CANDIDATES ASK)",
     "group": "ROUND-TRIPS", "kind": "round-trip",
     "source": "studio.prompts_batch.blockshapes_prompt",
     "needsAsset": None, "cheap": False,
     "note": "The block-shape ask over your live structures' candidates; "
             "the reply is pasted back into the block-shape door."},
    {"id": "fix-batch", "title": "FIX BATCH (THE REPAIR ASK)",
     "group": "ROUND-TRIPS", "kind": "round-trip",
     "source": "studio.prompts.fixbatch_prompt",
     "needsAsset": None, "cheap": False,
     "note": "The repair ask over every asset whose head currently FAILS - "
             "a live scan, so the size changes with your library."},
    {"id": "edit-batch", "title": "EDIT BATCH (ONE INSTRUCTION, MANY ASSETS)",
     "group": "ROUND-TRIPS", "kind": "per-asset",
     "source": "studio.prompts.editbatch_prompt",
     "needsAsset": "any", "cheap": False,
     "note": "The custom-edit ask over a selection - open an asset first; "
             "the operator's edit bakes the instruction slot at call "
             "time. " + _NEEDS_PLACEHOLDER_LINE},
    {"id": "restyle-batch", "title": "RESTYLE (BATCH STYLE APPLY)",
     "group": "ROUND-TRIPS", "kind": "round-trip",
     "source": "studio.prompts.restyle_prompt",
     "needsAsset": None, "cheap": False,
     "note": "The restyle ask over your live library under the resolved "
             "style lock. Size depends on your library."},
    {"id": "batch-prompts", "title": "BATCH ASSET PROMPTS (ONE GRAMMAR, MANY BRIEFS)",
     "group": "ROUND-TRIPS", "kind": "round-trip",
     "source": "studio.prompts.build_batch_prompt",
     "needsAsset": None, "cheap": False,
     "note": "The batch-create ask: one grammar per distinct track, the "
             "briefs as a numbered list. " + _NEEDS_PLACEHOLDER_LINE},

    # ---------------- AUTOMATION & TOOLS ----------------
    {"id": "moving", "title": "MOVING, CUT & COPY — THE MANUAL",
     "group": "AUTOMATION & TOOLS", "kind": "manual",
     "source": "studio.prompt_manuals MANUALS['moving']",
     "needsAsset": None, "cheap": True,
     "note": "How items move: the keyboard, the move/copy JSON endpoints, "
             "and the plan ops for it."},
    {"id": "tools", "title": "EVERY JSON YOU CAN SEND — THE MANUAL",
     "group": "AUTOMATION & TOOLS", "kind": "manual",
     "source": "studio.prompts.tools_prompt",
     "needsAsset": None, "cheap": True,
     "note": "The tool-call contract - the same text the EVERY JSON door "
             "copies."},
    {"id": "plan", "title": "THE PLAN PROMPT (STRATA.PLAN.V2)",
     "group": "AUTOMATION & TOOLS", "kind": "round-trip",
     "source": "studio.runbook.runbook_prompt",
     "needsAsset": None, "cheap": False,
     "note": "The one prompt that turns an AI loose on the whole studio: "
             "your real assets, folders, colours and textures baked in, "
             "the plan ops taught op by op. Size depends on your library."},

    # ---------------- SYSTEM & SETUP ----------------
    {"id": "setup", "title": "THE ONE SETUP PROMPT (SET UP THIS STUDIO)",
     "group": "SYSTEM & SETUP", "kind": "system",
     "source": "studio.mcp.build_setup_prompt",
     "needsAsset": None, "cheap": True,
     "note": "The whole connect story for a fresh AI chat - MCP config, "
             "HTTP doors, the tool catalogue, the honesty rules - built "
             "from the live tool registry."},
    {"id": "coder-brief", "title": "THE CODING AGENT'S ZERO-CONTEXT BRIEFING",
     "group": "SYSTEM & SETUP", "kind": "round-trip",
     "source": "studio.roles.coder_brief",
     "needsAsset": None, "cheap": False,
     "note": "The CODING AGENT role's first message: what the studio is, "
             "the grammars, the JSON protocols, the local HTTP API, how "
             "to check its own work. Bakes your real asset names."},
]

_BY_ID = {e["id"]: e for e in _REGISTRY}
assert len(_BY_ID) == len(_REGISTRY), "prompt_library: duplicate id"


def _entry_note(e: dict) -> str:
    """The row's standing note (registry note is already honest; this
    adds the needsAsset line only if the registry didn't)."""
    note = str(e.get("note") or "")
    if e.get("needsAsset") and _NEEDS_PLACEHOLDER_LINE not in note:
        note = (note + " " + _NEEDS_PLACEHOLDER_LINE).strip()
    return note


_DB_TRACKS = ("model", "prop", "texture", "sfx", "vfx")


def _manual_ids():
    """The Manual Packer's id set - the packer owns that id space, so
    those rows are measured through its cache, never re-typed here."""
    try:
        from studio.prompt_manuals import MANUALS
        return {m["id"] for m in MANUALS}
    except Exception:
        return set()


def _cheap_chars(e: dict):
    """len() of the text, ONLY for cheap static entries - built once per
    process and cached. Everything else reports -1 (unknown until
    viewed), because the size either depends on the live workspace or
    the text is deliberately heavy. Never raises."""
    eid = e["id"]
    if eid == "complete":
        # heavy: never built at list time; once a real view has
        # measured it, later lists report the true size.
        return _COMPLETE_CHARS["n"] if _COMPLETE_CHARS["n"] > 0 else -1
    if not e.get("cheap"):
        return -1
    try:
        if eid.startswith("track-") and eid[6:] in _DB_TRACKS:
            if not (HAS_DESIGNBRIDGE and db_core is not None):
                return -1
            return len(_cached(
                eid, lambda: db_core.prompt_for(eid[6:], PLACEHOLDER_BRIEF)))
        if eid in ("track-structure", "track-flora"):
            # the structure/flora per-asset grammar IS the guides text -
            # measured through the packer's cache, one copy of truth.
            from studio.prompt_manuals import manual_text
            return len(manual_text(eid[6:]))
        if eid in _manual_ids():
            from studio.prompt_manuals import manual_text
            return len(manual_text(eid))
        if eid == "scale-anchors":
            return len(_cached(eid, _bake_scale_anchors))
        if eid == "style-spec":
            return len(_cached(eid, _bake_style_spec))
        if eid == "setup":
            return len(_cached(eid, lambda: _bake_setup(None)[0]))
        return -1
    except Exception:
        return -1


def library_list(storage=None) -> dict:
    """Every prompt the studio can produce, with honest sizes.

    NEVER builds a heavy text (the complete prompt) or any
    workspace-dependent text; those rows carry chars: -1 and say so in
    their note. Static texts are measured through the per-process
    cache - the same one the Manual Packer's registry warms - so the
    numbers are real len()s, never guesses."""
    prompts = []
    for e in _REGISTRY:
        row = {
            "id": e["id"],
            "title": e["title"],
            "group": e["group"],
            "kind": e["kind"],
            "source": e["source"],
            "chars": _cheap_chars(e),
            "preview": True,
            "needsAsset": e.get("needsAsset"),
            "note": _entry_note(e),
        }
        if e.get("heavy"):
            row["heavy"] = True
            row["estChars"] = _complete_estimate()
        prompts.append(row)
    return {"ok": True, "groups": list(LIBRARY_GROUPS),
            "count": len(prompts), "prompts": prompts}


def _complete_estimate() -> int:
    """The estimated size of THE COMPLETE PROMPT, derived from the
    packer's own registry data (the manuals' honest char counts plus
    the packer's section headers) - an ESTIMATE, labelled as one; the
    first real view replaces it with the measured size."""
    if _COMPLETE_CHARS["n"] > 0:
        return _COMPLETE_CHARS["n"]
    try:
        from studio.prompt_manuals import manuals_list
        total = sum(m["chars"] for m in manuals_list()["manuals"])
        return total + len(manuals_list()["manuals"]) * 160 + 480
    except Exception:
        return -1


def library_view(prompt_id: str, project=None, storage=None,
                 base_url=None) -> dict:
    """One prompt's FULL text, read-only.

    project: the open asset - a real asset dict (a bootstrap project
    row) or its id (resolved through the live storage). For per-asset
    prompts the text bakes against it; without it the placeholder
    render is served and flagged `"placeholder": true` with the
    mandate's note. Every builder call is wrapped: a builder that
    cannot run answers {"ok": false, "error": ...} honestly - never a
    500, never a silent lie."""
    eid = str(prompt_id or "").strip()
    e = _BY_ID.get(eid)
    if e is None:
        return {"ok": False,
                "error": f"No prompt of id '{eid}' exists in the library - "
                         "the row you clicked is not one the studio can "
                         "produce."}
    try:
        if eid == "complete":
            text, baked, placeholder, note = _bake_complete()
        elif eid == "scale-anchors":
            text, baked, placeholder, note = _bake_scale_anchors()
        elif eid == "style-spec":
            text, baked, placeholder, note = _bake_style_spec()
        elif eid.startswith("track-"):
            text, baked, placeholder, note = _bake_track(eid[6:], project,
                                                         storage)
        elif eid == "animate-ask":
            text, baked, placeholder, note = _bake_animate_ask(
                project, storage, batch=False)
        elif eid == "animate-batch":
            text, baked, placeholder, note = _bake_animate_ask(
                project, storage, batch=True)
        elif eid == "combo-ask":
            text, baked, placeholder, note = _bake_combo_ask(project, storage)
        elif eid == "plan":
            text, baked, placeholder, note = _bake_plan(storage)
        elif eid == "jsonpick":
            text, baked, placeholder, note = _bake_jsonpick(storage)
        elif eid == "blockplan":
            text, baked, placeholder, note = _bake_blockplan(storage)
        elif eid == "zones":
            text, baked, placeholder, note = _bake_zones(project, storage)
        elif eid == "world-build":
            text, baked, placeholder, note = _bake_world(storage, tex=False)
        elif eid == "world-tex":
            text, baked, placeholder, note = _bake_world(storage, tex=True)
        elif eid == "slotmap-batch":
            text, baked, placeholder, note = _bake_slotmap_batch(storage)
        elif eid == "blockshapes":
            text, baked, placeholder, note = _bake_blockshapes(storage)
        elif eid == "fix-batch":
            text, baked, placeholder, note = _bake_fixbatch(storage)
        elif eid == "edit-batch":
            text, baked, placeholder, note = _bake_editbatch(project, storage)
        elif eid == "restyle-batch":
            text, baked, placeholder, note = _bake_restyle(storage)
        elif eid == "batch-prompts":
            text, baked, placeholder, note = _bake_batch_prompts()
        elif eid == "setup":
            text, baked, placeholder, note = _bake_setup(base_url)
        elif eid == "coder-brief":
            text, baked, placeholder, note = _bake_coder_brief(storage)
        else:
            # a Manual Packer manual (the packer owns the id space)
            from studio.prompt_manuals import MANUALS
            if eid in {m["id"] for m in MANUALS}:
                text, baked, placeholder, note = _bake_manual(eid)
            else:
                return {"ok": False,
                        "error": f"Prompt '{eid}' is registered but has no "
                                 "baker - that is a bug in the library, "
                                 "not a missing prompt."}
        text = str(text or "")
        if not text.strip():
            return {"ok": False,
                    "error": f"The builder for '{eid}' produced an empty "
                             "text - nothing to show, and the library does "
                             "not invent stand-ins."}
        return {
            "ok": True,
            "id": eid,
            "title": e["title"],
            "text": text,
            "chars": len(text),
            "baked": bool(baked),
            "placeholder": bool(placeholder),
            "note": note,
            "storageModel": _STORAGE_MODEL_NOTE,
        }
    except Exception as exc:
        return {"ok": False, "id": eid, "title": e["title"],
                "error": f"The '{eid}' prompt could not be built: {exc}"}
