"""The runbook: a whole plan in one paste.

The round trip used to be: copy a prompt, paste the answer, copy the next
prompt, paste its answer, again and again, with the operator carrying every
piece between the chat and the Studio by hand. A runbook collapses that. The
AI answers ONE prompt with ONE JSON object - a numbered list of studio
operations - and the Studio executes the sequence in order, reporting each
step as it goes.

    {"format": "strata.runbook.v1",
     "steps": [
       {"op": "folder",  "path": "village/watch"},
       {"op": "create",  "name": "watchtower", "track": "structure",
        "folder": "village/watch"},
       {"op": "compile", "asset": "watchtower", "source": "structure ..."},
       {"op": "slotmap", "assets": ["watchtower"], "bind": {"#8A7A5A": "planks_worn"}}
     ]}

Everything a step can do already exists as a storage operation; the runbook
is a sequencer over them with the same dry-run discipline as the slotmap
paste door: preview validates every step against real state without writing,
apply runs the identical parse and then executes.
"""

import json
import re as _re      # (2026.12.18-1) module-level: _check_size's struct
                       # scan used _re while the import lived inside
                       # _parse_bounds_metres - a NameError killed the
                       # whole size op (v28 caught it).
import datetime as _dt   # (2026.12.21-3) the per-step timestamp on report rows
import time as _time       # (2026.12.21-5) the per-step elapsed (ms) for the live ledger

from pathlib import Path

from studio.compile_bridge import compile_source
from studio.dsl import TRACK_KINDS, normalize_folder, detect_kind_from_source
from studio.extract import extract_json_block
from studio.prompts import build_engineered_prompt, restyle_prompt, fixbatch_prompt
from studio.prompts_batch import apply_slotmap, _norm_hex
from studio.util import safe_slug
from studio.boxmodel_lint import lint_boxmodel, VOX_PER_METRE

RUNBOOK_FORMAT = "strata.plan.v2"
RUNBOOK_LEGACY_FORMAT = "strata.runbook.v1"

# The operations, in the order the prompt teaches them. Each entry carries
# the fields the op reads and one line of what it is for, so the prompt, the
# validator and this file cannot drift apart.
#
# v2 adds the FLOW ops - stage, ask_human, note, open - which turn a flat
# batch into a plan the operator walks page by page, with the steps only a
# machine can do (compiles, bindings) run automatically between the steps
# only a human can do (looking at the thing, choosing, confirming).
RUNBOOK_OPS = {
    "stage": {
        "fields": "name, note?",
        "does": "open a named page in the plan runner - a chapter break, not an action",
        "flow": True,
    },
    "ask_human": {
        "fields": "title, message, expect, checklist?, choices?, placeholder?",
        "does": "STOP for the operator - RESERVED for destructive approvals and creative forks (delete, overwrite, a judgement call). Never a checklist the studio can answer itself",
        "flow": True,
    },
    "relay": {
        "fields": "title, prompt, placeholder?",
        "does": "the EXTERNAL AI turn: the runner shows the prompt to copy, the operator sends it to their AI and pastes the reply back; the reply rides the report to you",
        "flow": True,
    },
    "prompt": {
        "fields": "asset (or assets, 1-6), instruction?, mode? (edit|new_take|fix)",
        "does": "the studio builds its own engineered prompt for the named asset(s) - real folders, textures, style lock and all - and stops so the operator copies it to their AI. The single-asset round as a plan step",
        "flow": True,
    },
    "role": {
        "fields": "role (artist|coder|texture|worldbuilder|automation), brief?",
        "does": "the studio builds a role BRIEFING (the first message of a fresh chat for that reader) and stops so the operator copies it",
        "flow": True,
    },
    "restyle": {
        "fields": "folder? or assets, styleLock?, direction?",
        "does": "the studio builds ONE batch-restyle prompt for a folder or a selection under its style lock, and stops so the operator copies it",
        "flow": True,
    },
    "fixbatch": {
        "fields": "folder? or assets, includeSource?",
        "does": "the studio builds the consolidated BATCH REPAIR prompt for the broken assets (per-kind grammar, every error line with its fix hint, sources when includeSource) and stops so the operator copies it to their AI - the same round the BATCH FIX workshop builds, as a plan step",
        "flow": True,
    },
    "note": {
        "fields": "text",
        "does": "show a line of context on the page - no action",
        "flow": True,
    },
    "open": {
        "fields": "assets",
        "does": "put asset(s) on the studio stage for the operator to look at",
        "flow": True,
    },
    "scope": {
        "fields": "level (global/project/folder), path?, key, value",
        "does": "set a scoped default: slot_bindings, blockshape, target_size, style, anim_lock, export_formats (the per-track export mapping), model_geometry (boxes = the STRATA box-only rule, any = a non-STRATA scope where shaped primitives compile)",
    },
    "customize": {
        "fields": "target (folder or assets), customize (the sections), why?",
        "does": "full customization batch in one step: the strata.customize.v1 JSON"
                 " - animation requirements, art style + palette, texture bindings,"
                 " blockshape, target size, export formats on a folder scope; the"
                 " per-model animation requirement, track, folder, rename on the"
                 " assets you name. Previewed section by section, refused parts named",
    },
    "folder": {
        "fields": "path",
        "does": "make a folder (parents included) so later steps can file into it",
    },
    "create": {
        "fields": "name, track, folder?, brief?",
        "does": "make a new, empty asset of that track (model / prop / texture / structure / flora / sfx - a sound bank - vfx - a visual effects bank - or auto)",
    },
    "compile": {
        "fields": "asset, source, note?",
        "does": "compile a full design document as the next revision of that asset",
    },
    "slotmap": {
        "fields": "assets + bind, or map",
        "does": "bind colour slots to textures on one asset or many",
    },
    "texture_intent": {
        "fields": "asset, target",
        "does": "say what a texture is FOR (block / model / prop / any) - it changes how it must tile",
    },
    "animate": {
        "fields": "asset (or assets), clips",
        "does": "merge animation clips (with events and fx) into the asset's current revision - geometry untouched. Several assets in one step: put @asset <name> lines between the clip groups",
    },
    "sequence": {
        "fields": "assets (or asset), combos (or text: a strata.animcombo.v1 reply), replace?",
        "does": "give rigs named animation SEQUENCES - the display presets that chain clips the rig already has (jump -> fall -> land). Each step names a clip, its own speed (any value 0.25-2, e.g. 0.55), an optional wait before it, a hold at its end, and the vfx/sfx that fire when it starts; loop=true repeats the whole chain. The rig is judged against its OWN clips - a sequence it cannot fully play is refused with the missing names. The presets show on the asset's SEQUENCES chip and in its SETUP card",
    },
    "move_folder": {
        "fields": "from, to",
        "does": "rename or move a folder - every asset under it moves with it, keeping its sub-path",
    },
    "anim_lock": {
        "fields": "level (global/project/folder), path?, clips",
        "does": "set the required-animation lock for a scope: every clip name + its description, so models in that folder arrive with the whole set",
    },
    "rename": {
        "fields": "map",
        "does": "rename assets: {\"old name\": \"new name\"}",
    },
    "move": {
        "fields": "assets, folder",
        "does": "file assets into a folder (make it first with a folder step)",
    },
    "copy": {
        "fields": "assets, folder?, suffix?",
        "does": "duplicate assets: every copy is a new asset with its own history, named <name>_2, <name>_3... unless 'suffix' is given",
    },
    "export": {
        "fields": "assets (or folder), formats? (one or more of glb/obj/stl/ply/dae/usdz/dsl/json/report/zip - default zip), scope? (head|all), layout? (path template - {track} {folder} {asset} {id} {rev} {ext} {kind} {date} {seed}), root? (where - workspace-relative, default exports/), manifest? (default manifest.json), collision? (suffix|overwrite|fail)",
        "does": "export the named assets to the export mirror (workspace exports/ when no mirror is set) - the same bytes the export menu writes, as a plan step. scope=head resolves THE HEAD POINTER (the same revision selfcheck reads), scope=all writes every revision, and a failing revision is skipped with ITS tag and ITS real errors, never a generic 'does not compile'. layout= writes the tree you choose ({track}/{folder}/{asset}/{asset}_v{rev}.{ext}) with a manifest.json per asset: name, id, revision, every file with its size, the compile verdict, bounds in voxels AND metres, and the colour->texture binding table - what an engine imports from. PLY/DAE/USDZ are real: every geometry track exports them from the same triangle list the viewport renders",
    },
    "track": {
        "fields": "asset, track",
        "does": "change an asset's track, AUTO included",
    },
    "blockshape": {
        "fields": "assets, on",
        "does": "turn one-block-shape mode on or off per asset",
    },
    "context": {
        "fields": "goal, stage? (entry|task|asset), folder? or project?, assets?, track?",
        "does": "the studio builds its strata.context.v1 package from the LIVE library - build/protocol, the geometry policy, the classification table, the scope's matching assets/folders/textures, every resolved lock and setting with its provenance (stage 'asset' adds the exact sources, bounds, clips and slots). The whole package rides the report. Read-only",
        "read": True,
    },
    "find": {
        "fields": "assets (or name/folder filter), detail?",
        "does": "look assets up without changing anything: is each named asset there, where does it live, what track is it. The FULL findings list rides the report.",
        "read": True,
    },
    "size": {
        "fields": "assets (names or ids), metres? (default true)",
        "does": "the SIZES read: what each named asset measures - width x height x depth in voxels AND in metres (16 vox = 1 m), its part counts, the shapes it is built from, its clips. This is step one of a two-phase plan: measure first, then compute the factor and resize/fit",
        "read": True,
    },
    "lint": {
        "fields": "json (a boxmodel JSON document)",
        "does": "lint a boxmodel JSON (the game's bones/sockets/cuboids/animations shape): unknown bone/clip references, parent cycles, out-of-order key times, missing units declaration, overlapping scale sources - the silent-failure killers, each with a did-you-mean. Read-only",
        "read": True,
    },
    "resize": {
        "fields": "assets, factor (e.g. 1.25) or targetHeight (voxels), note?",
        "does": "scale every named asset's GEOMETRY by one factor (or fit each to a target height), filed as each asset's next revision - the batch resize. Colours, clips, timings and angles are untouched; the compiler judges the result",
    },
    "query": {
        "fields": "what (assets|tree|catalog|unfiled|textures), folder?, track?, search?, view? ('names' = the cheapest page), limit?, offset?, order?",
        "does": "the paged library read behind /api/query: full rows in the report, with total/offset/next so nothing is ever 'and N more'. RETRIEVE EFFICIENTLY: a sweep that only needs to know who exists should send view:'names' - a bare name page - and inspect the few assets it actually acts on. Read-only, runs identically in preview and apply",
        "read": True,
    },
    "inspect": {
        "fields": "assets (names or ids), view? ('names'|'summary'|'meta'|'full', default meta), source? (true = include the DSL, same as view:'full'), source_offset?, source_limit? (default 12000 chars - a long document is read completely by paging), max_chars? (budget the whole read - whole rows ride until it is spent, the held-back count is reported)",
        "does": "read asset definitions: track, folder, colour slots, animation clips, bounds, compile status, and the ACTUAL error messages (never just a count - a FAIL says why). CHEAP FIRST: view:'names' to confirm who is there, 'summary' for the status facts, 'meta' (default) for slots/clips, 'full' only when the source itself is needed - and then it pages (source_offset/source_limit with sourceNext per row). Read-only",
        "read": True,
    },
    "revisions": {
        "fields": "asset",
        "does": "every revision of one asset with its compile verdict, error count and date - so an exporter stuck on a dead v1 is diagnosable in one read: the head is named, dead revisions are named, nothing is guessed. Read-only",
        "read": True,
    },
    "report": {
        "fields": "round? (empty = the latest round of the plan's own session)",
        "does": "re-fetch a round's strata.report.v2 by round number without re-running anything - the recovery door for a lost report: steps[] is reconstructed from the automation ledger with state and detail and carries partial:true when the stored payload was lost. Read-only",
        "read": True,
    },
    "validate_plan": {
        "fields": "plan (the strata.plan.v2 object) - or nothing, to validate the plan this step runs inside",
        "does": "PRE-FLIGHT (2026.12.21-5): shape errors knowable BEFORE execution - a compile without source, an export without assets, a move into a folder no step made, animate keys naming bones the target does not have, a slotmap naming a colour the asset lacks or a texture that does not exist, unknown ops and eases, ask_human without message/choices. Returns issues[] with the step index and the fix; every apply runs it implicitly and REFUSES the plan (naming the step) before any step executes. Read-only",
        "read": True,
    },
    "validate": {
        "fields": "assets? or folder? (blank = the whole studio), limit?",
        "does": "automated diagnostics, no eyes needed: compile status, error counts, failing assets per folder, unbound colour slots, track mismatches. Returns issues[] in the report. Read-only",
        "read": True,
    },
    "snapshot": {
        "fields": "assets (1-4 names), angles? (default front/side/back/iso)",
        "does": "ask the operator's viewport for a turnaround: the runner renders the 4-angle contact sheet as one image the operator pastes back with the JSON, plus geometry metrics in the report. Read-only",
        "read": True,
    },
    "errors": {
        "fields": "limit? (default 60)",
        "does": "every failing head revision, counted per FOLDER, per ASSET and per SCENE - what the red header badge counts. Write the repair plan straight from issues-free data: each row names the asset, its folder, its track and its error count, and the scenes rollup answers 'which scene is broken'. Read-only",
        "read": True,
    },
    "references": {
        "fields": "refs: [{kind: 'asset'|'folder'|'scene'|'bank', name, depth: 'name'|'card'|'full'}], or a bare list of asset names (depth 'card')",
        "does": "(2026.12.23-9) THE OPERATOR'S PICKED REFERENCES, re-readable mid-plan: the same block the context package carries when the operator ticked exactly what you should look at, rendered per item at its chosen depth - 'name' is one line, 'card' adds track/status/bounds/issues, 'full' pages the source. Use it instead of re-deriving the operator's intent from a folder guess. Read-only",
        "read": True,
    },
    "selfcheck": {
        "fields": "asset (or assets, or folder, or source), eyes? (default true for a named asset), limit? (folder sweeps, default 24)",
        "does": "THE AI EYES: the studio reviews what was built - compile verdict, the named tests with evidence (geometry policy, boxmodel lint R1-R10, size-vs-scope, colour slots bound, required clips, fx/sfx wiring, bank policy), the measured numbers (bounds in voxels AND metres, parts, slots, clips), and the SEEING report: a rendered 4-angle turnaround (pngUrl an AI with vision opens; render coverage, palette histogram and mirror symmetry as numbers for one without), the top-down ASCII footprint, bank telemetry. Runs identically in preview and apply; nothing changes. The repair round starts from its rows",
        "read": True,
    },
    "coverage": {
        "fields": "assets?, or folder? (blank = the session's scope)",
        "does": "the required-animation checklist: which rigs have every clip their lock demands and which are missing what - the matrix a fill-up-the-animations round is written from. Read-only",
        "read": True,
    },
    "audit": {
        "fields": "folder, depth? (default 0 = the folder and its direct children)",
        "does": "the scope audit's four fulfillment categories for one folder - slot bindings, required animations, vfx+sfx policy, style budget - exactly what the audit page shows, as data. Read-only",
        "read": True,
    },
    "style_lock": {
        "fields": "level (global/project/folder), path?, text (or clear=true)",
        "does": "set or clear the style lock for a scope: the locked colours and rules that ride every prompt under it. A folder lock beats the studio lock.",
    },
    "settings": {
        "fields": "set (an object of studio settings)",
        "does": "change studio settings: styleLock, targetSize, palette, lightCfg (sunPower, exposure, floor, gamma), and the UI defaults. Everything a human sets by hand.",
    },
    "scene": {
        "fields": "name, items:[{asset,pos,rotY,scale,role}] (delete with delete=true or action=delete + id/name)",
        "does": "save or delete a scene - a list of placements on the stage, with optional rotation, scale and a role name the timeline addresses. Saved through the same door as the UI, so the action ledger records it and Ctrl+Z brings it back.",
    },
    "world": {
        "fields": "world, ops (world ops), size?, sun?, materials?",
        "does": "build or edit a block world - the Minecraft-style scene canvas. The ops are place, fill, erase, paint, clear, asset, unasset (the world prompt teaches them). MEASURE FIRST: a world step that places library assets should ride a size step before it - size reads what each named asset measures, so the placements are flush and scaled right instead of guessed.",
    },
    "world.validate": {
        "fields": "world",
        "does": "READ-ONLY: audit a world's layout - world-space AABBs for every placed asset and block group, with overlaps, floating assets and out-of-bounds boxes listed. The AI self-verifies its World Mode layouts with it; nothing changes.",
        "read": True,
    },
    "cleanup": {
        "fields": "what (blank, emptyFolders, failed)",
        "does": "tidy the library: remove assets that never compiled a mesh, failed-only assets, and folders that hold nothing. Everything is listed in the report before it goes.",
    },
    "delete": {
        "fields": "assets, (or folders with what=folders)",
        "does": "delete assets by name - the nuclear op. Reversible only from a backup; say exactly what went in the note.",
    },
}


def _looks_like_runbook(got) -> bool:
    """Recognise a runbook that forgot its format tag."""
    if not isinstance(got, dict):
        return False
    steps = got.get("steps")
    if not isinstance(steps, list) or not steps:
        return False
    return all(isinstance(s, dict) and "op" in s for s in steps[:4])


def _asset_colors(doc, kind):
    """Distinct colour slots of a compiled document (mirrors asset_slots)."""
    counts = {}

    def bump(col, where):
        if not col:
            return
        hx = col if isinstance(col, str) else None
        if hx is None:
            try:
                hx = "#%02X%02X%02X" % tuple(int(c) for c in col[:3])
            except Exception:
                return
        hx = hx.upper()
        if not hx.startswith("#"):
            hx = "#" + hx
        e = counts.setdefault(hx, {"hex": hx, "count": 0, "where": []})
        e["count"] += 1
        if where and where not in e["where"]:
            e["where"].append(where)

    if kind == "model":
        for name, bone in (getattr(doc, "bones", None) or {}).items():
            for bx in (getattr(bone, "boxes", None) or []):
                bump(getattr(bx, "colorspec", None) or getattr(bx, "color", None), name)
    elif kind == "prop":
        solids = getattr(doc, "solids", None) or []
        if isinstance(solids, dict):
            solids = solids.values()
        for sol in solids:
            bump(getattr(sol, "colorspec", None) or getattr(sol, "color", None),
                 getattr(sol, "name", ""))
    return sorted(counts.values(), key=lambda e: -e["count"])


class _Sim:
    """Sequence state: what exists now plus what earlier steps will change.

    A runbook that creates an asset and then compiles it is one plan, so the
    compile step has to see the creation. The simulation carries names,
    folders, tracks and - for compile steps - the colours the new source will
    produce, so slotmap steps about an asset made in the same runbook can be
    validated for real instead of waved through.
    """

    def __init__(self, storage):
        self.storage = storage
        boot = storage.get_bootstrap_state()
        self.projects = {}          # lower name -> {id, name, kind, folder}
        for pid, p in (boot.get("projects") or {}).items():
            self.projects[(p.get("name") or pid).lower()] = {
                "id": pid, "name": p.get("name") or pid,
                "kind": (p.get("track") or "").lower(), "folder": p.get("folder") or "",
            }
        self.by_id = {v["id"]: v for v in self.projects.values()}
        self.folders = {f.get("path") if isinstance(f, dict) else str(f)
                        for f in (storage.list_folders() or [])}
        self.textures = {t["name"]: t for t in (storage.usable_textures() or [])}
        # slot lookup for existing assets, filled lazily
        self._slots = {}
        # every asset id an exec path writes to, so the apply response can
        # return those assets with their full histories
        self.touched = set()

    def resolve(self, name_or_id):
        nm = str(name_or_id or "").strip()
        if not nm:
            return None
        return self.projects.get(nm.lower()) or self.by_id.get(nm)

    def slots_for(self, entry):
        """Colour slots of an asset, from the DB or from a new compile."""
        if entry["id"] in self._slots:
            return self._slots[entry["id"]]
        try:
            info = self.storage.asset_slots(entry["id"])
            slots = info.get("slots") or []
        except Exception:
            slots = []
        self._slots[entry["id"]] = slots
        return slots

    def set_slots_from_source(self, pid, source):
        try:
            res = compile_source(source or "")
            if res.ok:
                self._slots[pid] = _asset_colors(res.doc, res.kind)
                return res
        except Exception:
            pass
        return None


def _mkrow(op, title, ok, detail="", **extra):
    """One step-report row, without the counting side effects."""
    r = {"op": op, "title": title, "ok": bool(ok), "detail": str(detail or "")}
    r.update(extra)
    return r


# (2026.12.21-5) THE LEDGER STAMPS - the runner's sidebar (BUG 2) draws
# one row per step straight from these, and the live apply door streams
# them as each step finishes.
_FLOW_NOTE_OPS = frozenset(("stage", "note", "open"))
_FLOW_ASK_OPS = frozenset(("ask_human", "relay", "prompt", "role",
                           "restyle", "fixbatch"))


def _row_state(r: dict) -> str:
    """done / failed / read / ask / note - the state chip of a step row."""
    op = str(r.get("op") or "")
    if op in _FLOW_ASK_OPS:
        return "ask"
    if op in _FLOW_NOTE_OPS:
        return "note"
    if r.get("ok") is False:
        return "failed"
    if r.get("ok") is True:
        return "read" if op in _SCOPE_READ_OPS else "done"
    return "notrun"


def _step_target(step, r: dict) -> str:
    """The step's target, for the ledger row: the asset(s) it names, or
    the folder it works on - so the sidebar says WHAT the op touched
    without reading the whole detail."""
    try:
        if not isinstance(step, dict):
            return ""
        for key in ("asset", "assets", "folder", "world", "from", "texture"):
            v = step.get(key)
            if v is None:
                continue
            if isinstance(v, list):
                v = [str(x) for x in v if x]
                if v:
                    return ", ".join(v[:3]) + (" …" if len(v) > 3 else "")
            elif isinstance(v, str) and v.strip():
                return v.strip()
        for key in ("target",):
            v = step.get(key)
            if isinstance(v, dict):
                f = v.get("folder") or v.get("assets")
                if isinstance(f, str) and f.strip():
                    return f.strip()
                if isinstance(f, list) and f:
                    return ", ".join(str(x) for x in f[:3])
        return ""
    except Exception:
        return ""


def _changes_of(storage, ids):
    """(2026.12.21-3) THE PER-STEP CHANGE LIST - "show exactly with a
    visual on what are the changes made." Every asset a step wrote to,
    with what the operator needs to SEE it: name, track, folder, the
    head revision's tag and status, the clips it carries and the
    sequences it owns. The plan runner turns these into cards with
    thumbnails and OPEN buttons under the step that made them, and the
    final report collects them into the showcase. Read-only, resilient
    by design: a change card that cannot be drawn is skipped, never a
    broken row."""
    out = []
    try:
        boot = storage.get_bootstrap_state()
    except Exception:
        return out
    for pid in sorted(set(ids)):
        try:
            if not pid or str(pid).startswith("(new)"):
                continue
            p = (boot.get("projects") or {}).get(pid)
            if not p:
                continue
            # (2026.12.21-5) THE HEAD POINTER, not commits[0]. The slim
            # bootstrap carries only the head row (so [0] worked by
            # accident); a FULL project payload carries every revision
            # oldest-first, where [0] is the FIRST revision - the exact
            # export bug (BUG 1) in a second costume. Resolve the pointer.
            head = ((p.get("commits") or [])
                    and next((c for c in p["commits"]
                              if c.get("id") == p.get("headCommitId")),
                             (p.get("commits") or [{}])[-1])) or {}
            ch = {"id": pid, "name": p.get("name") or pid,
                  "track": p.get("track") or "auto",
                  "folder": p.get("folder") or "",
                  "head": head.get("tag") or "", "status": head.get("status") or ""}
            try:
                inv = storage._combo_clips_of(pid, boot)
                if inv:
                    ch["clips"] = [c.get("name") for c in (inv.get("clips") or [])][:24]
            except Exception:
                pass
            try:
                seqs = storage.get_meta(pid, "anim_combos", []) or []
                if seqs:
                    ch["sequences"] = [s.get("name") for s in seqs
                                       if isinstance(s, dict) and s.get("name")][:12]
            except Exception:
                pass
            out.append(ch)
        except Exception:
            continue
    return out


# ----------------------------------------------------------------------
# (2026.12.19-4) THE FOLDER SCOPE - the automation session's fence.
#
# "a scope feature which allows us to make so that the automation system
#  of an AI is limited and should be only specific to a folder that is
#  selected. so like all the telemetry and stuff should only be from the
#  folder selected and not the entire project."
#
# A plan may now declare, at the TOP level (never per step):
#   {"format": "strata.plan.v2",
#    "scopeFolder": "STRATA/weapons",
#    "taskGroupId": ..., "taskTitle": ...,
#    "steps": [...]}
# The scope is enforced in BOTH directions and reported honestly:
#   WRITES   - a step that names an asset living outside the folder, or
#              that would create/move something outside it, is REFUSED
#              with a scope row. Refused in preview AND in apply, so the
#              AI's next round reads the refusal instead of a done row.
#   READS    - telemetry (find/query/size/validate/errors/snapshot) is
#              scoped to the folder: steps with no folder of their own
#              inherit the session's folder, so the report carries only
#              what the session is allowed to see. The whole-library
#              counts still ride the report header - one line saying
#              what was held back, never a silent shrink.
# ----------------------------------------------------------------------

_SCOPE_READ_OPS = ("find", "query", "validate", "errors", "snapshot", "size",
                   "context", "world.validate", "lint", "selfcheck", "coverage",
                   "audit", "revisions", "report", "validate_plan")
_SCOPE_WRITE_REF_KEYS = ("assets", "asset", "from", "to", "folder", "target",
                         "projectId", "into", "destination")


def _under_scope(folder: str, scope: str) -> bool:
    """Is this folder path inside the scope (or the scope itself)?"""
    f = str(folder or "").strip().strip("/").lower()
    s = str(scope or "").strip().strip("/").lower()
    if not s:
        return True
    if not f:
        return False
    return f == s or f.startswith(s + "/")


def _plan_scope(plan: dict, storage) -> str:
    """The session's folder, normalized; '' when the plan declares none."""
    raw = ""
    for key in ("scopeFolder", "scopePath", "folderScope"):
        if str(plan.get(key) or "").strip():
            raw = str(plan.get(key)).strip()
            break
    if not raw and isinstance(plan.get("scope"), dict):
        raw = str(plan["scope"].get("folder") or "").strip()
    if not raw:
        return ""
    try:
        from studio.dsl import normalize_folder
        return normalize_folder(raw)
    except Exception:
        return raw.strip("/")


def _scope_check_name(sim, name, op, scope, hits):
    """One reference against the fence; a hit appends a refusal row."""
    name = str(name or "").strip()
    if not name:
        return
    e = sim.resolve(name)
    if e is not None:
        if not _under_scope(e.get("folder") or "", scope):
            where = e.get("folder") or "(root)"
            hits.append("REFUSED (scope): " + str(op) + " names '"
                        + str(e.get("name")) + "' in '" + str(where)
                        + "', outside the session's folder scope '" + str(scope)
                        + "' - the automation session is limited to that folder")
    elif ("/" in name or name == scope):
        # a folder path, not an asset name
        if not _under_scope(name, scope):
            hits.append("REFUSED (scope): " + str(op) + " touches folder '"
                        + str(name) + "', outside the session's folder scope '"
                        + str(scope) + "'")


def _step_scope_refusal(step: dict, op: str, sim: "_Sim", scope: str) -> str:
    """Why this step may not run under the scope, or '' when it may.

    Asset references are resolved against the simulation (so a create
    earlier in the same plan is visible); folder references are checked
    as paths. Unknown names are NOT refusals - the op's own handler
    reports them honestly as unknown, which is a different failure.
    rename carries its names inside a map's KEYS, so the map is scanned
    with the same rule.
    """
    if not scope:
        return ""
    if op in ("stage", "note", "ask_human", "relay", "open", "prompt", "role"):
        return ""          # flow ops name nothing in the library
    if op in _SCOPE_READ_OPS:
        return ""          # reads inherit the scope, they are never refused
    hits = []
    if isinstance(step.get("map"), dict):
        for k in step["map"]:
            _scope_check_name(sim, str(k), op, scope, hits)
    for key in _SCOPE_WRITE_REF_KEYS:
        val = step.get(key)
        if val is None or val == "":
            continue
        vals = val if isinstance(val, list) else [val]
        for v in vals:
            _scope_check_name(sim, str(v), op, scope, hits)
    return hits[0] if hits else ""


def plan_runbook(storage, payload: dict, text: str, apply: bool = False,
                 from_step: int = None, to_step: int = None,
                 progress=None) -> dict:
    """Validate (and optionally execute) a plan or runbook, step by step.

    With apply=False nothing is written; the same walk returns one row per
    step saying what it will do or exactly why it cannot. With apply=True the
    identical parse is executed in order, one try/except per step, so a
    failing step is reported and the rest of the plan still runs.

    from_step / to_step (1-based, to_step exclusive) run a SLICE of the plan
    and leave the rest untouched. The plan runner drives the whole plan this
    way - one page at a time, pausing on ask_human steps - and the parse is
    identical either way, so a preview can never promise what an apply
    refuses to do.

    An ask_human step is never executed by the server: it is a stop for the
    OPERATOR, returned with needsHuman so the runner knows to open the
    instruction page and wait.
    """
    got = extract_json_block(text or "", "strata.runbook",
                             accept=_looks_like_runbook)
    if not got:
        return {"ok": False, "error":
                "No plan JSON in that text. Expected "
                '{"format": "strata.plan.v2", "steps": [{"op": "..."}, ...]}. '
                "Paste the model's whole reply; the JSON is found inside it."}
    steps = got.get("steps")
    if not isinstance(steps, list) or not steps:
        return {"ok": False, "error":
                'That JSON has no "steps" list. A plan is '
                '{"format": "strata.plan.v2", "steps": [ ... ]}.'}

    lo = 1 if from_step is None else max(1, int(from_step))
    hi = len(steps) + 1 if to_step is None else int(to_step)
    lo = min(lo, len(steps) + 1)
    hi = min(max(hi, lo), len(steps) + 1)

    sim = _Sim(storage)
    rows, notes = [], []
    done = failed = 0
    touched = set()          # asset ids this run wrote to (for the boot)
    # (2026.12.19-4) the session's folder fence. Enforced on every step
    # that names library things, inherited by every read that scans, and
    # stamped on the report so the telemetry's domain is never a guess.
    scope = _plan_scope(got, storage)
    # The operator's pick beats the plan's own declaration when they
    # differ: the fence belongs to the OPERATOR's session, not the AI's
    # plan - and the difference is SAID, never silently resolved.
    op_scope = ""
    try:
        op_scope = normalize_folder(payload.get("scopeFolder") or "")
    except Exception:
        op_scope = str(payload.get("scopeFolder") or "").strip("/")
    if op_scope and op_scope != scope:
        if scope:
            notes.append(f"SCOPE OVERRIDE: the plan declared '{scope}' but the "
                         f"operator's session is limited to '{op_scope}' - the "
                         f"operator's fence wins")
        scope = op_scope
        got["scopeFolder"] = scope
    if scope:
        visible = sum(1 for e in sim.projects.values()
                      if _under_scope(e.get("folder") or "", scope))
        total = len(sim.projects)
        notes.append(f"SCOPE: this session is limited to the folder '{scope}' "
                     f"- {visible} of {total} asset(s) are in scope; every "
                     f"read below reports only those, and every write outside "
                     f"the folder is REFUSED")

    # (2026.12.21-5) FEATURE 2 - THE PRE-FLIGHT. Every apply validates the
    # whole plan BEFORE a step runs; blocking issues refuse it, naming the
    # step that would have failed and the fix. A preview carries the same
    # issues as `preflight` so the runner can show them before the
    # operator ever clicks RUN. The walk is read-only and best-effort: a
    # pre-flight that cannot decide something says nothing, it never
    # blocks a plan over a guess.
    preflight = []
    try:
        preflight = validate_plan_issues(storage, sim, steps, payload)
    except Exception:
        preflight = []
    blockers = [x for x in preflight if x.get("blocking")]
    if blockers and apply:
        first = blockers[0]
        return {
            "ok": False,
            "error": ("the plan was refused before any step ran: "
                      f"step {first.get('step')} ({first.get('op')}) - "
                      + str(first.get("msg") or "")),
            "issues": preflight,
            "refused": True,
        }

    def row(op, title, ok, detail="", **extra):
        nonlocal done, failed
        if ok:
            done += 1
        else:
            failed += 1
        r = {"op": op, "title": title, "ok": bool(ok), "detail": str(detail or "")}
        # (2026.12.21-3) WHEN it ran - the stage pages, the per-step rows
        # and the final report all date from these stamps.
        r["ts"] = _dt.datetime.now().isoformat(timespec="seconds")
        r.update(extra)
        rows.append(r)
        return r

    for i, step in enumerate(steps, 1):
        if i < lo:
            continue
        if i >= hi:
            break
        # (2026.12.21-5) THE STEP TIMER + THE STAMPS: every row a
        # step adds - whatever path it takes, including the
        # read-op rows that bypass row() - leaves this block with
        # its state (done/failed/read/ask/note), its target and, on
        # a real run, its elapsed ms. `continue` inside a try still
        # runs the finally, so no path can skip the stamping.
        _t0 = _time.monotonic()
        _n0 = len(rows)
        try:
            if not isinstance(step, dict):
                row("?", f"step {i}", False, "not a JSON object")
                continue
            op = str(step.get("op") or "").strip().lower()
            title = f"{i}. {op}" if op else f"step {i}"

            if op not in RUNBOOK_OPS:
                known = ", ".join(sorted(RUNBOOK_OPS))
                row(op, title, False, f"unknown op - the valid ones are: {known}")
                continue

            # (2026.12.19-4) THE SCOPE FENCE, before any handler runs.
            if scope:
                refusal = _step_scope_refusal(step, op, sim, scope)
                if refusal:
                    row(op, title, False, refusal)
                    continue
                if op in _SCOPE_READ_OPS and not str(step.get("folder") or "").strip():
                    # telemetry inheritance: a read with no folder of its own
                    # sees the session's folder, not the whole workspace
                    step = dict(step)
                    step["folder"] = scope

            # The flow ops carry what the runner page needs and execute nothing.
            if op == "ask_human":
                r = _check_ask_human(step, title, sim)
                rows.append(r)          # never counted as done or failed
                continue
            if op == "relay":
                # The external AI turn: the operator copies the prompt, sends it
                # to their own AI, pastes the reply back. The reply rides the
                # report; the plan waits.
                r = _check_relay(step, title)
                rows.append(r)
                continue
            if op in ("prompt", "role", "restyle", "fixbatch"):
                # The studio's OWN prompt features as plan stops: the plan names
                # the feature, the studio builds the real prompt (locks, folders,
                # textures and all) and the runner shows it with a COPY button -
                # the operator copies, sends, pastes the reply back. Nothing is
                # executed, so preview and apply behave identically.
                try:
                    r = _check_prompt_round(storage, sim, step, op, title)
                except Exception as exc:
                    r = _mkrow(op, title, False, f"{type(exc).__name__}: {exc}")
                rows.append(r)          # a stop: never counted done or failed
                continue
            # The READ ops answer questions about the library (does this exist,
            # what is in that folder, what does its source say, what is broken)
            # in preview AND apply identically, because reading changes nothing.
            # Their FULL data rides the report rows - a count with the names
            # dropped is the bug this whole round exists to kill. (2026.12.23-9:
            # "retrieve efficiently" - the view/max_chars ladder rides the same
            # rows, so cheap reads are cheap without ever dropping names.)
            if op in ("find", "query", "inspect", "validate", "snapshot", "errors",
                      "size", "lint", "world.validate", "context",
                      "selfcheck", "coverage", "audit",
                      "revisions", "report", "validate_plan", "references"):
                try:
                    if op == "find":
                        chk = _check_find(storage, sim, step, title)
                    elif op == "query":
                        chk = _check_query(storage, sim, step, title)
                    elif op == "inspect":
                        chk = _check_inspect(storage, sim, step, title)
                    elif op == "size":
                        chk = _check_size(storage, sim, step, title)
                    elif op == "validate":
                        chk = _check_validate(storage, sim, step, title)
                    elif op == "errors":
                        chk = _check_errors(storage, sim, step, title)
                    elif op == "lint":
                        chk = _check_lint(step, title)
                    elif op == "world.validate":
                        chk = _check_world_validate(storage, step, title)
                    elif op == "context":
                        chk = _check_context(storage, sim, step, title)
                    elif op == "selfcheck":
                        chk = _check_selfcheck(storage, sim, step, title)
                    elif op == "coverage":
                        chk = _check_coverage(storage, sim, step, title)
                    elif op == "audit":
                        chk = _check_audit(storage, sim, step, title)
                    elif op == "revisions":
                        chk = _check_revisions(storage, sim, step, title)
                    elif op == "report":
                        chk = _check_report(storage, sim, step, title, payload)
                    elif op == "validate_plan":
                        chk = _check_validate_plan(storage, sim, step, title,
                                                   steps, payload, text)
                    elif op == "references":
                        chk = _check_references(storage, sim, step, title)
                    else:
                        chk = _check_snapshot(storage, sim, step, title)
                    rows.append(chk)
                    done += 1 if chk["ok"] else 0
                    failed += 0 if chk["ok"] else 1
                except Exception as exc:
                    row(op, title, False, f"{type(exc).__name__}: {exc}")
                continue
            if op in ("stage", "note", "open"):
                try:
                    chk = _check_step(storage, sim, step, op, title, notes)
                    rows.append(chk)
                    done += 1 if chk["ok"] else 0
                    failed += 0 if chk["ok"] else 1
                    if apply and chk.get("ok") and op == "open":
                        for nm in (chk.get("assets") or []):
                            e = sim.resolve(nm)
                            if e and not e["id"].startswith("(new)"):
                                touched.add(e["id"])
                except Exception as exc:
                    row(op, title, False, f"{type(exc).__name__}: {exc}")
                continue

            try:
                chk = _check_step(storage, sim, step, op, title, notes)
                if not apply:
                    rows.append(chk)
                    done += 1 if chk["ok"] else 0
                    failed += 0 if chk["ok"] else 1
                elif not chk.get("ok"):
                    # A step that cannot run is reported and skipped; the rest of
                    # the plan still executes.
                    rows.append(chk)
                    failed += 1
                else:
                    # (2026.12.21-3) THE CHANGE LIST: snapshot what had been
                    # written, run the step, and the delta rides the step's row
                    # as `changes` - the runner draws a card per changed asset
                    # right under the step that changed it.
                    _pre_touched = set(getattr(sim, "touched", set()))
                    _exec_step(storage, sim, step, op, row, title, notes)
                    _delta = set(getattr(sim, "touched", set())) - _pre_touched
                    if _delta and rows and isinstance(rows[-1], dict) and rows[-1].get("ok"):
                        _ch = _changes_of(storage, _delta)
                        if _ch:
                            rows[-1]["changes"] = _ch
                    # The exec paths stamp sim.touched with every asset they
                    # wrote to, so the apply response can carry those assets'
                    # full histories back to the runner.
            except Exception as exc:
                row(op, title, False, f"{type(exc).__name__}: {exc}")


        finally:
            _ms = int((_time.monotonic() - _t0) * 1000)
            for _r in rows[_n0:]:
                if not isinstance(_r, dict):
                    continue
                _r.setdefault("state", _row_state(_r))
                _r.setdefault("target", _step_target(step, _r))
                if apply:
                    _r.setdefault("ms", _ms)
                if progress:
                    try:
                        progress(_r)
                    except Exception:
                        pass
    out = {
        "ok": True, "dryRun": not apply, "steps": rows, "notes": notes,
        "range": {"from": lo, "to": hi, "total": len(steps)},
        "counts": {"steps": hi - lo, "willDo": done, "problems": failed},
        # (2026.12.19-4) the scope stamp: every consumer of this report -
        # the runner UI, the copy-for-AI package, the history entry - can
        # see WHICH folder the telemetry came from and which fence the
        # writes were held to. Empty when the plan declared no scope.
        "scopeFolder": scope or "",
        "scope": {"folder": scope or "",
                  "visibleAssets": sum(1 for e in sim.projects.values()
                                       if _under_scope(e.get("folder") or "", scope))
                                       if scope else len(sim.projects),
                  "totalAssets": len(sim.projects)},
    }
    if apply:
        out["counts"]["done"] = done
        out["counts"]["failed"] = failed
        touched.update(getattr(sim, "touched", set()))
        boot = storage.get_bootstrap_state(full_ids=sorted(touched))
        out.update({k: boot[k] for k in ("projects", "folders", "batches", "workspaces")
                    if k in boot})
        # --- the automation history + the AI's signature ---------------
        # A plan may sign itself: {"signature": {"by": "...", "chat": "..."
        # , "note": "..."}}. The signature rides the history entry (so
        # "which AI did this" has an answer) and is stamped onto every
        # asset the plan touched (so "where did THIS come from" does too).
        # TASK GROUPS (2026.12.4-9): the plan object may also carry
        # taskGroupId / taskTitle (or the caller passes them for a relay
        # continuation) - every round of ONE goal lands under one folder
        # in the history, instead of confetti.
        sig = got.get("signature") if isinstance(got.get("signature"), dict) else {}
        task_group_id = str(got.get("taskGroupId") or payload.get("taskGroupId")
                             or "").strip()[:64]
        task_title = str(got.get("taskTitle") or payload.get("taskTitle")
                         or "").strip()[:200]
        try:
            # (2026.12.21-5) BUG 3: the LEDGER carries the whole step row -
            # state, target, elapsed, and the changed asset NAMES (bounded)
            # - so a lost round report reconstructs to more than a bare
            # op list, and the history totals can count assets touched.
            # A failed write is no longer swallowed silently: the response
            # carries historyError so the round fails LOUDLY instead of
            # pretending a report exists.
            _ledger_rows = []
            for r in rows:
                if not isinstance(r, dict):
                    continue
                _lr = {k: r.get(k) for k in ("op", "title", "ok", "detail",
                                             "state", "target", "ms", "ts")}
                if r.get("changes"):
                    _lr["changes"] = [{"name": c.get("name"),
                                       "track": c.get("track"),
                                       "head": c.get("head"),
                                       "status": c.get("status")}
                                      for c in r["changes"][:24]
                                      if isinstance(c, dict)]
                _ledger_rows.append(_lr)
            _log = storage.log_automation(
                kind="plan" if any(s.get("op") in ("stage", "ask_human", "relay",
                                                   "prompt", "role", "restyle")
                                   for s in steps if isinstance(s, dict)) else "runbook",
                summary=(sig.get("note") or
                         f"{done} step(s) ran, {failed} could not"),
                steps=_ledger_rows,
                counts=out["counts"],
                signature=sig,
                ok=failed == 0,
                plan_text=text[:30000],
                task_group_id=task_group_id,
                task_title=task_title)
            if not (_log or {}).get("ok"):
                out["historyError"] = str((_log or {}).get("error")
                                          or "the automation ledger write failed")
        except Exception as exc:
            # history must never break an apply - but it may never vanish
            # either: the round SAYS the ledger write failed
            out["historyError"] = f"{type(exc).__name__}: {exc}"
        out["taskGroupId"] = task_group_id
        out["taskTitle"] = task_title
        if sig and touched:
            try:
                storage.record_provenance(sorted(touched), sig,
                                           f"plan steps {lo}-{hi - 1}")
            except Exception:
                pass
        if sig:
            out["signature"] = sig
    if preflight:
        # (2026.12.21-5) the pre-flight's issues ride both the preview and
        # the apply response - the runner shows them before the operator
        # ever has to hit a wall
        out["preflight"] = {"issues": preflight,
                            "blocking": len(blockers)}
    return out


# ------------------------------------------------------------------ checks

def _check_ask_human(step, title, sim=None):
    """Validate a human-in-the-loop stop. It executes nothing, ever.

    The four expects map to the four cards the runner can draw:
      confirm   - read this, then press continue
      checklist - tick every box, then continue
      choice    - pick one of the offered options
      text      - type an answer (it is sent back to the AI)

    (2026.12.21-3) "show" NAMES WHAT TO LOOK AT: when the AI asks the
    operator to check something, it can name the assets (or a whole
    folder, "folder/sub") to put on the table beside the question - the
    runner draws their cards (thumbnail, head, status, OPEN) so "go
    look at X" never means "go find X" again. Names that do not exist
    are a FAIL row the AI can fix, never a silently empty display.
    """
    msg = str(step.get("message") or step.get("text") or "").strip()
    if not msg:
        return _mkrow("ask_human", title, False,
                      'an ask_human step needs "message" - what should the person do?')
    expect = str(step.get("expect") or "confirm").strip().lower()
    if expect not in ("confirm", "checklist", "choice", "text"):
        expect = "confirm"
    out = _mkrow("ask_human", title, True, msg[:200], expect=expect,
                 message=msg, needsHuman=True)
    if step.get("show") is not None:
        raw = step.get("show")
        show = [str(x).strip() for x in raw] if isinstance(raw, list) \
            else [str(x).strip() for x in str(raw).split(",")]
        show = [s for s in show if s]
        if not show:
            return _mkrow("ask_human", title, False,
                          '"show" is empty - name the assets (or folders) to display, or drop the field')
        if sim is not None:
            missing = []
            for s in show:
                e = sim.resolve(s)
                if e:
                    continue
                # a folder show: anything under it satisfies the name
                s_norm = str(s).strip("/").lower()
                under = any(_under_scope(a.get("folder") or "",
                                         s_norm) for a in sim.projects.values())
                if under:
                    continue
                missing.append(s)
            if missing:
                return _mkrow("ask_human", title, False,
                              '"show" names nothing in the library: '
                              + ", ".join(repr(m) for m in missing))
        out["show"] = show[:12]
    for k in ("checklist", "choices", "placeholder", "title"):
        if step.get(k) is not None:
            out[k] = step[k]
    if expect == "checklist":
        items = step.get("checklist")
        out["checklist"] = [str(x) for x in items][:12] if isinstance(items, list) else []
        if not out["checklist"]:
            return _mkrow("ask_human", title, False,
                          'expect:"checklist" needs "checklist": ["...", "..."]')
    if expect == "choice":
        items = step.get("choices")
        out["choices"] = [str(x) for x in items][:8] if isinstance(items, list) else []
        if not out["choices"]:
            return _mkrow("ask_human", title, False,
                          'expect:"choice" needs "choices": ["option a", "option b"]')
    return out


def _check_relay(step, title):
    """The EXTERNAL AI turn - the plan hands the operator a prompt to copy.

    This is the op the relay loop is built on: a plan that needs something
    generated by the operator's own AI (a model, an opinion, an image)
    carries the PROMPT to send, the operator copies it, sends it from their
    own chat, and pastes the reply back into the runner. The reply rides
    the report back to the planning AI - which can then continue with the
    real answer instead of a guess. Nothing is executed by the server.
    """
    prompt = str(step.get("prompt") or step.get("text") or "").strip()
    if not prompt:
        return _mkrow("relay", title, False,
                     'a relay step needs "prompt" - the text the operator sends to their AI')
    out = _mkrow("relay", title, True, prompt[:160], expect="text",
                 message=prompt, needsHuman=True, relay=True,
                 placeholder=str(step.get("placeholder") or
                                  "paste your AI's reply here"))
    for k in ("placeholder", "title"):
        if step.get(k) is not None:
            out[k] = str(step.get(k))[:200]
    return out


def _prompt_payload_enrich(storage, sim, step, name):
    """One asset's engineered-prompt payload, enriched exactly the way the
    /api/prompt door enriches it: the real texture names, the real folder
    tree, where the asset lives, and its animation lock. A prompt built
    without these teaches an AI to invent names that bind nothing."""
    payload = {}
    for k in ("instruction", "brief", "mode", "note", "variantLock",
              "styleLock", "fullDsl", "runnable"):
        if step.get(k) is not None:
            payload[k] = step[k]
    if step.get("instruction") is None and step.get("brief") is not None:
        payload["instruction"] = step["brief"]
    payload.setdefault("mode", "new_take")
    e = sim.resolve(name) if name else None
    if e:
        payload["name"] = e["name"]
        payload["projectId"] = e["id"]
        if e.get("kind") and e["kind"] != "auto":
            payload["kind"] = e["kind"]
        payload["_openFolder"] = e.get("folder") or ""
    else:
        payload["name"] = str(name or "").strip() or "new_asset"
        if step.get("track"):
            payload["kind"] = str(step["track"]).lower()
        payload["_openFolder"] = str(step.get("folder") or "")
    if "textures" not in payload:
        payload["textures"] = storage.list_textures()
    payload["_folders"] = storage.list_folders()
    pid = payload.get("projectId")
    if pid:
        try:
            alock = storage.resolved_anim_lock(pid)
            if alock.get("clips"):
                payload["_animLock"] = alock
                payload["wantClips"] = True
                payload["clips"] = [c["name"] for c in alock["clips"]]
        except Exception:
            pass
    return payload


def _check_prompt_round(storage, sim, step, op, title):
    """The studio's own prompt features as plan stops.

    Three ops turn features the operator used to click for into steps an AI
    can plan for:

      prompt   - the engineered single-asset prompt (the PROMPTS tab's own
                 builder): real folders, real texture names, style lock,
                 animation lock, mode edit/new_take/fix. One per asset,
                 up to 6 assets, each its own copyable block.
      role     - a role briefing (artist / coder / texture / worldbuilder /
                 automation): the first message of a fresh chat for that
                 reader.
      restyle  - ONE batch-restyle prompt for a folder or an explicit
                 asset selection, under the folder's resolved style lock.

    All three execute nothing: the row carries the finished prompt in
    `message` with relay=True, so the runner draws the copy/paste page the
    same way it draws a relay turn - and the pasted reply rides the report
    back to the planning AI.
    """
    if op == "role":
        rid = str(step.get("role") or step.get("id") or "").strip().lower()
        # lazy import: roles.py imports this file for the automation brief
        from studio.roles import role_prompt, roles_list
        known = [r.get("id") for r in roles_list()]
        if not rid:
            return _mkrow("role", title, False,
                          'a role step needs "role": one of ' + ", ".join(known))
        if rid not in known:
            return _mkrow("role", title, False,
                          f"unknown role {rid!r} - the roles are: {', '.join(map(str, known))}")
        payload = {k: v for k, v in step.items()
                   if k not in ("op", "title")}
        payload["workspaceId"] = payload.get("workspaceId") or \
            (getattr(sim, "workspace_id", "") or "")
        try:
            txt = role_prompt(storage, rid, payload)
        except Exception as exc:
            return _mkrow("role", title, False,
                          f"the {rid} briefing could not be built: {exc}")
        if not txt:
            return _mkrow("role", title, False,
                          f"the {rid} briefing came back empty")
        return _mkrow("role", title, True,
                      f"{rid} briefing built - {len(txt)} chars, copy it to your AI",
                      message=txt, needsHuman=True, relay=True,
                      placeholder="paste your AI's reply here - it rides the report back to the planning AI")

    if op == "restyle":
        folder = normalize_folder(str(step.get("folder") or ""))
        names = step.get("assets")
        if isinstance(names, str):
            names = [x for x in (n.strip() for n in names.split(",")) if x]
        ids = None
        if isinstance(names, list) and names:
            ids, missing = [], []
            for nm in names[:60]:
                e = sim.resolve(nm)
                (ids.append(e["id"]) if e else missing.append(str(nm)))
            if missing:
                return _mkrow("restyle", title, False,
                              f"these assets do not exist: {', '.join(missing[:8])}")
            if not folder:
                first = sim.resolve(names[0])
                folder = (first or {}).get("folder") or ""
        lock = str(step.get("styleLock") or step.get("lock") or "").strip()
        if not lock and folder:
            try:
                lock = storage.lock_chain_for_folder(folder).get("text") or ""
            except Exception:
                lock = ""
        try:
            r = restyle_prompt(storage, folder=folder, style_lock=lock,
                               project_ids=ids,
                               include_source=bool(step.get("includeSource", False)))
        except Exception as exc:
            return _mkrow("restyle", title, False,
                          f"the restyle prompt could not be built: {exc}")
        if not r.get("ok"):
            return _mkrow("restyle", title, False,
                          r.get("error") or "the restyle prompt came back empty")
        txt = r.get("prompt") or ""
        return _mkrow("restyle", title, True,
                      f"restyle prompt for {r.get('count', '?')} asset(s)"
                      f"{f' in {folder}' if folder else ''} - {len(txt)} chars, copy it to your AI",
                      message=txt, needsHuman=True, relay=True,
                      placeholder="paste your AI's redesigned documents here - each fenced block becomes the asset's next revision")

    if op == "fixbatch":
        # THE BATCH REPAIR ROUND as a plan stop: the same consolidated
        # prompt the BATCH FIX workshop builds - per-kind grammar, every
        # error line with its fix hint - so a plan can hand the operator
        # one repair round instead of the AI guessing grammar per asset.
        folder = normalize_folder(str(step.get("folder") or ""))
        names = step.get("assets")
        if isinstance(names, str):
            names = [x for x in (n.strip() for n in names.split(",")) if x]
        ids, missing = [], []
        for nm in (names or [])[:60]:
            e = sim.resolve(nm)
            (ids.append(e["id"]) if e else missing.append(str(nm)))
        if missing:
            return _mkrow("fixbatch", title, False,
                          f"these assets do not exist: {', '.join(missing[:8])}")
        if not ids and not folder:
            # blank = every failing asset the studio knows
            ov = storage.error_overview()
            ids = [a.get("projectId") or a.get("id")
                   for a in (ov.get("assets") or [])][:60]
            if not ids:
                return _mkrow("fixbatch", title, True,
                              "0 failing assets - nothing to repair",
                              message="The library compiles clean; no repair round needed.")
        try:
            r = fixbatch_prompt(storage, folder=folder, project_ids=ids or None,
                                include_source=bool(step.get("includeSource", True)))
        except Exception as exc:
            return _mkrow("fixbatch", title, False,
                          f"the repair prompt could not be built: {exc}")
        if not r.get("ok"):
            return _mkrow("fixbatch", title, False,
                          r.get("error") or "the repair prompt came back empty")
        txt = r.get("prompt") or ""
        return _mkrow("fixbatch", title, True,
                      f"batch repair prompt for {r.get('count', '?')} asset(s)"
                      f"{f' in {folder}' if folder else ''} - {len(txt)} chars, copy it to your AI",
                      message=txt, needsHuman=True, relay=True,
                      placeholder="paste your AI's fixed documents here - each fenced block becomes the asset's next revision")

    # op == "prompt" - the engineered single-asset prompt(s)
    names = step.get("assets")
    if not names:
        names = [step.get("asset")] if step.get("asset") else []
    if isinstance(names, str):
        names = [x for x in (n.strip() for n in names.split(",")) if x]
    names = [str(n) for n in (names or []) if str(n).strip()][:6]
    if not names:
        return _mkrow("prompt", title, False,
                      'a prompt step needs "asset" (or "assets"): the asset(s) to build a round for')
    unknown = [n for n in names if not sim.resolve(n) and not str(step.get("brief") or step.get("instruction") or "").strip()]
    if unknown:
        return _mkrow("prompt", title, False,
                      f"these assets do not exist: {', '.join(unknown[:6])} - "
                      "create them first, or carry a brief/instruction so the prompt can describe a new asset")
    blocks, meta = [], []
    for nm in names:
        payload = _prompt_payload_enrich(storage, sim, step, nm)
        try:
            r = build_engineered_prompt(payload)
        except Exception as exc:
            meta.append({"asset": nm, "error": str(exc)})
            continue
        txt = r.get("prompt") or ""
        if not txt:
            meta.append({"asset": nm, "error": "empty prompt"})
            continue
        blocks.append("=" * 66 + "\n"
                      + f"ASSET: {nm}   [{payload.get('kind') or 'auto'}]\n"
                      + "=" * 66 + "\n\n" + txt)
        meta.append({"asset": nm, "chars": len(txt)})
    if not blocks:
        return _mkrow("prompt", title, False,
                      "no prompt could be built: "
                      + "; ".join(f"{m.get('asset')}: {m.get('error')}" for m in meta))
    txt = "\n\n\n".join(blocks)
    return _mkrow("prompt", title, True,
                  f"{len(blocks)} engineered prompt(s) built - {len(txt)} chars, copy them to your AI",
                  message=txt, needsHuman=True, relay=True,
                  placeholder="paste your AI's document(s) here - each fenced block files as that asset's next revision",
                  data=meta)


def _check_selfcheck(storage, sim, step, title):
    """THE AI EYES as a plan read: the studio runs its own review over
    what was built (or what a draft source WOULD build) and the whole
    strata.selfcheck.v1 answer rides the report - verdicts, named tests
    with evidence, measures, and the SEEING data. Identical in preview
    and apply; nothing is written."""
    from studio.selfcheck import run_selfcheck, selfcheck_report_text
    payload = {}
    names = step.get("assets")
    if isinstance(names, str):
        names = [names]
    if isinstance(names, list) and names:
        payload["assets"] = [str(n) for n in names]
    elif str(step.get("asset") or "").strip():
        payload["asset"] = str(step.get("asset")).strip()
    elif str(step.get("source") or "").strip():
        payload["source"] = str(step.get("source"))
        if str(step.get("asset") or "").strip():
            payload["name"] = str(step.get("asset"))
    else:
        payload["folder"] = str(step.get("folder") or "")
    if step.get("limit") is not None:
        payload["limit"] = step.get("limit")
    if step.get("eyes") is not None:
        payload["eyes"] = step.get("eyes")
    try:
        report = run_selfcheck(storage, payload)
    except Exception as exc:
        return _mkrow("selfcheck", title, False,
                      f"the self-check could not run: {type(exc).__name__}: {exc}")
    txt = selfcheck_report_text(report)
    det = (f"{report['checked']} target(s): {report['passed']} pass, "
           f"{report['warned']} warn, {report['failed']} fail - the full "
           "strata.selfcheck.v1 report rides the data")
    row = _mkrow("selfcheck", title, report.get("ok", False), det,
                 data=report)
    row["message"] = txt[:20000]
    return row


def _check_coverage(storage, sim, step, title):
    """The required-animation checklist: which rigs are missing which
    locked clips - the matrix the animate catch-up round is written from."""
    ids = []
    names = step.get("assets")
    if isinstance(names, str):
        names = [names]
    for nm in (names or [])[:80]:
        e = sim.resolve(str(nm))
        if e and not str(e["id"]).startswith("(new)"):
            ids.append(e["id"])
        else:
            return _mkrow("coverage", title, False,
                          f"no asset called {nm!r}")
    payload = {"assets": ids} if ids else {"folder": str(step.get("folder") or "")}
    if not ids and not payload["folder"]:
        # no scope at all: the whole library's rigs, bounded to the read
        payload["assets"] = [k for k, p in (storage.get_bootstrap_state()
                                            .get("projects") or {}).items()
                             if (p.get("track") or "") in ("model", "prop")][:200]
    if not ids and not payload.get("assets") and not payload["folder"]:
        return _mkrow("coverage", title, True,
                     "no rigs in the library - nothing to cover",
                     data={"ok": True, "assets": []})
    try:
        cov = storage.anim_coverage(payload)
    except Exception as exc:
        return _mkrow("coverage", title, False,
                      f"the coverage read failed: {exc}")
    rows = cov.get("assets") or []
    incomplete = [r for r in rows if r.get("missing")]
    det = (f"{len(rows)} rig(s) checked, {len(incomplete)} missing clip(s) sets"
           if rows else "no rigs matched")
    return _mkrow("coverage", title, True, det, data=cov)


def _check_audit(storage, sim, step, title):
    """The scope audit's four fulfillment categories, as plan data."""
    folder = normalize_folder(step.get("folder"))
    if not folder and step.get("assets"):
        names = step.get("assets")
        if isinstance(names, str):
            names = [names]
        e = sim.resolve(str(names[0])) if names else None
        if e:
            folder = e.get("folder") or ""
    try:
        depth = int(step.get("depth") or 0)
    except (TypeError, ValueError):
        depth = 0
    if not folder:
        # no scope at all: the studio-wide audit (every asset, depth 0)
        pass
    try:
        audit = storage.scope_batch_audit({"folder": folder, "depth": depth})
    except Exception as exc:
        return _mkrow("audit", title, False, f"the audit failed: {exc}")
    anim = (audit.get("animations") or {})
    banks = (audit.get("vfxSfx") or {})
    style = (audit.get("style") or {})
    det = (f"folder {folder!r}: {audit.get('matchedAssets', 0)} asset(s), "
           f"{anim.get('incomplete', 0)} rig(s) missing clips, "
           f"{banks.get('issues', 0)} bank policy issue(s), "
           f"{len(style.get('rows') or style.get('issues') or [])} style row(s)")
    return _mkrow("audit", title, True, det, data=audit)


def _check_revisions(storage, sim, step, title):
    """(2026.12.21-5) Every revision of one asset with its verdict - the
    one read that diagnoses an exporter stuck on a dead v1: the head is
    named, dead revisions are named, nothing is guessed."""
    who = str(step.get("asset") or "").strip()
    names = step.get("assets")
    if isinstance(names, str):
        names = [n.strip() for n in names.split(",") if n.strip()]
    who = who or (names[0] if names else "")
    if not who:
        return _mkrow("revisions", title, False,
                      'a revisions step needs "asset": which asset to list')
    e = sim.resolve(who)
    if not e or str(e["id"]).startswith("(new)"):
        return _mkrow("revisions", title, False, f"no asset called {who!r}")
    pid = e["id"]
    with storage._connect() as conn:
        rows = conn.execute(
            "SELECT tag, status, errors, note, created_at, id FROM commits"
            " WHERE project_id=? ORDER BY seq ASC", (pid,)).fetchall()
        head_id = conn.execute("SELECT head_commit_id FROM projects"
                               " WHERE id=?", (pid,)).fetchone()
    head_id = (head_id or {"head_commit_id": ""})["head_commit_id"]
    revs = [{"rev": r["tag"], "status": r["status"] or "",
             "errors": r["errors"] or 0, "note": (r["note"] or "")[:80],
             "createdAt": r["created_at"] or "", "head": r["id"] == head_id}
            for r in rows]
    heads = [r for r in revs if r["head"]]
    dead = [r for r in revs if (r["status"] or "") != "PASS"]
    det = (f"{len(revs)} revision(s): head "
           + (f"{heads[0]['rev']} {heads[0]['status']}" if heads else "NONE")
           + (f", {len(dead)} dead ({', '.join(r['rev'] for r in dead[:4])})"
              if dead else ""))
    return _mkrow("revisions", title, True, det, data={"asset": e["name"],
                                                       "revisions": revs})


def _check_report(storage, sim, step, title, payload):
    """(2026.12.21-5) Re-fetch a round's report by number - the recovery
    door for BUG 3. Reads the plan's own taskGroupId session (or the
    operator's session) so the AI can ask 'what actually landed in round
    9' without re-running anything."""
    sid = str(step.get("sessionId") or payload.get("taskGroupId")
              or payload.get("sessionId") or "").strip()
    if not sid:
        # the plan text may declare its own taskGroupId
        try:
            got = extract_json_block(payload.get("text") or "", "strata.plan")
            sid = str((got or {}).get("taskGroupId") or "").strip()
        except Exception:
            sid = ""
    if not sid:
        return _mkrow("report", title, False,
                      'a report step needs the session: pass "round" and run '
                      "it inside a plan that carries taskGroupId, or pass "
                      '"sessionId"')
    n = step.get("round")
    got = storage.session_round_report(sid, n)
    if not got.get("ok"):
        return _mkrow("report", title, False, str(got.get("error") or "?"))
    r = got["round"]
    rep = r.get("report") or {}
    steps = rep.get("steps") or []
    det = (f"round {r['number']} ({r.get('status') or '?'}): "
           f"{len(steps)} step(s) recovered"
           + (f", wall {(r.get('wallMs') or 0) / 1000:.1f}s"
              if r.get("wallMs") else "")
           + (" - PARTIAL: reconstructed from the ledger, the stored report "
              "was lost" if r.get("partial") else "")
           + f" - source: {r.get('reportSource') or 'db'}")
    return _mkrow("report", title, True, det, data=rep, round=r["number"])


# ------------------------------------------------------------------
# (2026.12.21-5) FEATURE 2 - PRE-FLIGHT VALIDATION
#
# "Round 12 step 3 failed with 'a compile step needs \"source\" with the
#  full document'. That is a shape error knowable before execution."
#
# validate_plan_issues walks the WHOLE plan once, in order, before any
# step runs: what the plan creates, what it compiles, which folders it
# makes, which sources introduce which bones and colours. Everything a
# step will need from an EARLIER step or from the live library is checked
# against that shadow - so the runner refuses the plan naming the step,
# instead of running half of it and dying on step 7.
# ------------------------------------------------------------------
def _bones_of_source(source: str) -> set:
    """Best-effort bone names of a model document, from the source text."""
    out = set()
    for m in _re.finditer(r"^\s*bone\s+([A-Za-z0-9_]+)", str(source or ""),
                          _re.MULTILINE):
        out.add(m.group(1))
    return out


def _key_bones_of_clips(clips_text: str) -> set:
    """The bone names an animate step's keys target, best effort."""
    out = set()
    for m in _re.finditer(r"^\s*key\s+(?:bone\s*=\s*)?([A-Za-z0-9_]+)",
                          str(clips_text or ""), _re.MULTILINE):
        out.add(m.group(1))
    # also `arm t=0.2 rot=...` - the bone as the statement head
    for ln in str(clips_text or "").splitlines():
        w = ln.strip().split()
        if len(w) >= 2 and w[0] not in ("key", "keyframe", "animation", "anim",
                                        "event", "fx", "sfx", "socket", "note",
                                        "mirror", "close", "") \
                and _re.match(r"^[A-Za-z0-9_]+$", w[0]) \
                and any(k in ln for k in ("t=", "rot=", "pos=", "scale=")):
            out.add(w[0])
    return out


def _eases_of_clips(clips_text: str) -> set:
    out = set()
    for m in _re.finditer(r"\bease\s*=\s*([A-Za-z0-9_]+)",
                          str(clips_text or "")):
        out.add(m.group(1))
    return out


def validate_plan_issues(storage, sim, steps, payload=None) -> list:
    """issues[] for a whole plan: {step, op, blocking, msg, fix}.

    blocking=True means the step WILL fail - apply refuses the plan and
    names it. blocking=False is a warning: the step runs, but the issue
    is said. Read-only; runs against a shadow of the plan's own future.
    """
    issues = []
    try:
        # sim may be None when a caller validates a plan object with no
        # live library in hand (the standalone door) - the shadow still
        # walks, only library lookups answer nothing
        _resolve = (lambda n: sim.resolve(n)) if sim is not None \
            else (lambda n: None)
        _folders = set(getattr(sim, "folders", ()) or ())
        _textures = set(getattr(sim, "textures", {}) or {})
        ease_names = set()
        try:
            from designbridge import EASES
            ease_names = set(EASES)
        except Exception:
            ease_names = set()
        made_folders = set(_folders)
        made_assets = {}          # lower name -> source of its last compile
        for i, st in enumerate(steps or [], 1):
            if not isinstance(st, dict):
                issues.append({"step": i, "op": "?", "blocking": True,
                               "msg": "not a JSON object",
                               "fix": "steps[] entries must be objects"})
                continue
            op = str(st.get("op") or "").strip().lower()
            if op not in RUNBOOK_OPS:
                issues.append({"step": i, "op": op or "?", "blocking": True,
                               "msg": f"unknown op {op!r}",
                               "fix": "the valid ops: "
                                      + ", ".join(sorted(RUNBOOK_OPS))})
                continue
            if op == "compile":
                who = str(st.get("asset") or "").strip()
                src = str(st.get("source") or "").strip()
                if not who:
                    issues.append({"step": i, "op": "compile", "blocking": True,
                                   "msg": 'a compile step needs "asset"',
                                   "fix": '"asset": "the_name"'})
                if not src:
                    issues.append({"step": i, "op": "compile", "blocking": True,
                                   "msg": 'a compile step needs "source" with '
                                          "the full document",
                                   "fix": "paste the whole design document "
                                          'into "source"'})
                elif who:
                    made_assets[who.lower()] = src
            elif op == "create":
                nm = str(st.get("name") or "").strip()
                if nm:
                    made_assets.setdefault(nm.lower(), "")
            elif op == "animate" or op == "sequence":
                who = st.get("asset") or (st.get("assets") or [""])[0]
                if isinstance(who, list):
                    who = who[0] if who else ""
                who = str(who or "").strip()
                clips = str(st.get("clips") or st.get("text") or "")
                if op == "animate" and not clips.strip():
                    issues.append({"step": i, "op": op, "blocking": True,
                                   "msg": 'an animate step needs "clips"',
                                   "fix": 'each block starts with animation "name"'})
                if who and clips:
                    src = made_assets.get(who.lower())
                    if src is None:
                        e = _resolve(who)
                        if e and not str(e["id"]).startswith("(new)"):
                            h = _head_revisions(storage, sim, [e]).get(e["id"]) or {}
                            src = h.get("dsl") or ""
                    if src:
                        have = _bones_of_source(src)
                        if have:
                            bad = _key_bones_of_clips(clips) - have
                            if bad:
                                issues.append({
                                    "step": i, "op": op, "blocking": False,
                                    "msg": f"keys target bone(s) "
                                           f"{', '.join(sorted(bad)[:6])} but "
                                           f"{who}'s source declares none of "
                                           "them",
                                    "fix": "fix the bone names, or compile "
                                           "new geometry first - bones: "
                                           + ", ".join(sorted(have)[:10])})
                    if ease_names:
                        for bad_e in sorted(_eases_of_clips(clips) - ease_names):
                            issues.append({"step": i, "op": op, "blocking": False,
                                           "msg": f"unknown ease {bad_e!r}",
                                           "fix": "the eases: "
                                                  + ", ".join(sorted(ease_names))})
            elif op == "export":
                if not (st.get("assets") or st.get("folder")):
                    issues.append({"step": i, "op": "export", "blocking": True,
                                   "msg": 'export needs "assets" or "folder"',
                                   "fix": 'name them: {"assets": ["name", ...]}'})
                layout = str(st.get("layout") or "").strip()
                if layout:
                    toks = set(_re.findall(r"\{([a-zA-Z_]+)\}", layout))
                    bad_toks = sorted(toks - set(storage._LAYOUT_TOKENS))
                    if bad_toks:
                        issues.append({"step": i, "op": "export", "blocking": True,
                                       "msg": "unknown layout token(s): "
                                              + ", ".join("{" + t + "}" for t in bad_toks),
                                       "fix": "the tokens are: "
                                              + ", ".join(storage._LAYOUT_TOKENS)})
            elif op == "move":
                who = st.get("assets") or [st.get("asset")]
                into = str(st.get("folder") or "").strip()
                if into and normalize_folder(into) not in made_folders:
                    issues.append({"step": i, "op": "move", "blocking": False,
                                   "msg": f"move files into {into!r}, which no "
                                          "earlier step made",
                                   "fix": 'add {"op":"folder","path":'
                                          + repr(into) + "} before this step"
                                          if into else ""})
            elif op == "slotmap":
                binds = st.get("bind") or {}
                if isinstance(st.get("map"), dict):
                    pass
                elif not isinstance(binds, dict):
                    issues.append({"step": i, "op": "slotmap", "blocking": False,
                                   "msg": 'slotmap needs "bind": {"#hex": "texture"}'
                                          ' (or "map" per asset)',
                                   "fix": 'bind colour hexes to texture names'})
                else:
                    tex_names = set(_textures)
                    for hx, tex in binds.items():
                        if str(tex) not in tex_names:
                            issues.append({"step": i, "op": "slotmap",
                                           "blocking": False,
                                           "msg": f"bind names texture {tex!r},"
                                                  " which does not exist",
                                           "fix": "the textures: "
                                                  + ", ".join(sorted(tex_names)[:8])})
                    whos = st.get("assets") or ([st.get("asset")] if st.get("asset") else [])
                    if isinstance(whos, str):
                        whos = [whos]
                    for w in (whos or [])[:40]:
                        e = _resolve(str(w))
                        if not e:
                            continue
                        src = made_assets.get(str(w).lower())
                        if src is None:
                            src = (_head_revisions(storage, sim, [e])
                                   .get(e["id"]) or {}).get("dsl") or ""
                        if not src:
                            continue
                        hexes = set(_re.findall(r"#([0-9A-Fa-f]{6})", src))
                        if not hexes:
                            continue
                        for hx in (binds or {}):
                            if _re.match(r"^#?[0-9A-Fa-f]{6}$", str(hx)) \
                                    and str(hx).lstrip("#").upper() not in \
                                    {h.upper() for h in hexes}:
                                issues.append({"step": i, "op": "slotmap",
                                               "blocking": False,
                                               "msg": f"bind names colour {hx} "
                                                      f"but {w}'s source does "
                                                      "not use it",
                                               "fix": "its colours: "
                                                      + ", ".join("#" + h.upper()
                                                                  for h in
                                                                  sorted(hexes)[:8])})
            elif op == "ask_human":
                msg = str(st.get("message") or st.get("text") or "").strip()
                if not msg:
                    issues.append({"step": i, "op": "ask_human", "blocking": True,
                                   "msg": 'an ask_human step needs "message"',
                                   "fix": 'message: "the question you want asked"'})
                exp = str(st.get("expect") or "confirm").lower()
                if exp == "choice" and not (st.get("choices") or []):
                    issues.append({"step": i, "op": "ask_human", "blocking": True,
                                   "msg": "expect=choice but no choices[]",
                                   "fix": 'choices: ["option a", "option b"]'})
            elif op == "compile" or op == "restyle":
                pass
            # a compile for an asset that does not exist and no step makes
            if op == "animate" or op == "sequence":
                whos = st.get("assets") or ([st.get("asset")] if st.get("asset") else [])
                if isinstance(whos, str):
                    whos = [whos]
                for w in (whos or []):
                    wl = str(w).lower()
                    if made_assets.get(wl) is None and not _resolve(str(w)):
                        issues.append({"step": i, "op": op, "blocking": True,
                                       "msg": f"{op} targets {str(w)!r} which "
                                              "does not exist and no earlier "
                                              "step creates it",
                                       "fix": 'add {"op":"create","name":'
                                              + repr(str(w)) + "} before it"})
            if op == "compile":
                who = str(st.get("asset") or "").strip()
                if who and made_assets.get(who.lower()) is None \
                        and not _resolve(who):
                    # the create-after-compile ordering bug: compiling an
                    # asset that is never created anywhere in this plan
                    later = any(isinstance(s2, dict)
                                and str(s2.get("op")) == "create"
                                and str(s2.get("name") or "").lower() == who.lower()
                                for s2 in (steps or [])[i:])
                    if not later:
                        issues.append({"step": i, "op": "compile", "blocking": True,
                                       "msg": f"compile targets {who!r}, which "
                                              "does not exist in the library "
                                              "and no step of this plan makes it",
                                       "fix": 'create it first: {"op":"create",'
                                              '"name":' + repr(who) + "}"})
        # fold in a fix for the move issue's empty-fix edge
        for iss in issues:
            if not iss.get("fix"):
                iss["fix"] = "see the message"
    except Exception as exc:
        issues.append({"step": 0, "op": "validate_plan", "blocking": False,
                       "msg": f"the pre-flight walk itself hit {exc} - "
                              "reported, not fatal",
                       "fix": "the per-step validation still runs"})
    return issues


def _check_validate_plan(storage, sim, step, title, steps, payload, text):
    """The standalone read-op door: validate a plan object (or the plan
    this step runs inside) without running anything."""
    target = step.get("plan") if isinstance(step.get("plan"), dict) else None
    if target is None:
        target_steps = steps
    else:
        target_steps = target.get("steps") or []
    issues = validate_plan_issues(storage, sim, target_steps, payload)
    blocking = [x for x in issues if x.get("blocking")]
    det = (f"{len(target_steps)} step(s) checked: {len(blocking)} blocking "
           f"issue(s), {len(issues) - len(blocking)} warning(s)")
    if issues:
        det += " - first: " + "; ".join(
            f"step {x.get('step')} ({x.get('op')}): {x.get('msg')}"
            for x in issues[:3])
    return _mkrow("validate_plan", title, not blocking, det,
                  issues=issues, data={"issues": issues,
                                       "blocking": len(blocking)})


def _check_errors(storage, sim, step, title):
    """The failing head revisions, exactly what the red badge counts.

    Read-only, identical in preview and apply. The report carries every
    broken asset row (name, folder, track, tag, error count), the
    per-folder rollup, and (2026.12.23-9) the per-SCENE rollup - the
    operator's word was "the ai should be able to see the groupings of
    the errors from which scene" - so a repair plan can be written from
    data instead of from an ask_human QA stop."""
    try:
        limit = int(step.get("limit") or 60)
    except (TypeError, ValueError):
        limit = 60
    ov = storage.error_overview()
    assets = ov.get("assets") or []
    folders = ov.get("folders") or []
    scenes = ov.get("scenes") or []
    total = ov.get("total") or 0
    if not assets:
        return _mkrow("errors", title, True,
                      "0 failing assets - the library compiles clean",
                      data={"total": 0, "assets": [], "folders": [],
                            "scenes": []})
    scene_bit = (f" - {len(scenes)} scene group(s), worst: "
                 + str((scenes[0] or {}).get("scene") or "?")
                 if scenes else " - none placed in any scene")
    detail = (f"{len(assets)} failing asset(s), {total} error(s) total - "
              f"every row rides the report, grouped by folder and by scene"
              + scene_bit)
    return _mkrow("errors", title, True, detail,
                  data={"total": total,
                        "assets": assets[:max(0, limit)],
                        "folders": folders[:max(0, limit)],
                        "scenes": scenes[:max(0, limit)]})


def _check_references(storage, sim, step, title):
    """(2026.12.23-9) The operator's picked references, re-readable
    mid-plan. The context package carries the same block on move 1 of the
    AI LOOP; this op lets a later round re-fetch exactly what the operator
    ticked (assets / folders / scenes / banks, each at its chosen depth)
    instead of re-deriving the intent from a folder guess. Read-only,
    identical in preview and apply; missing names are reported, never
    silently dropped."""
    from studio.context import render_references
    raw = step.get("refs")
    if raw is None:
        raw = step.get("references")
    if raw is None and isinstance(step.get("assets"), list) \
            and all(isinstance(x, str) for x in step.get("assets")):
        raw = step["assets"]           # the bare shorthand: names only
    if not raw:
        return _mkrow("references", title, False,
                      'references needs "refs": [{"kind": "asset|folder|'
                      'scene|bank", "name": "...", "depth": "name|card|'
                      'full"}, ...] (a bare list of names means asset cards)')
    try:
        res = render_references(storage, raw)
    except Exception as exc:
        return _mkrow("references", title, False,
                      f"the references read failed: {type(exc).__name__}: {exc}")
    items = res.get("items") or []
    missing = res.get("missing") or []
    detail = (f"{len(items)} reference(s) rendered at their chosen depth"
              + (f" - MISSING: {', '.join(str(m) for m in missing[:6])}"
                 if missing else " - all resolved"))
    return _mkrow("references", title, not missing, detail, data=res)


def _head_revisions(storage, sim, entries):
    """The head revision row (source included) for each resolved entry."""
    out = {}
    if not entries:
        return out
    ids = [e["id"] for e in entries if not str(e["id"]).startswith("(new)")]
    if not ids:
        return out
    q = ("SELECT p.id AS pid, p.name, p.track, p.folder, c.tag, c.status,"
         "       c.errors, c.report, c.bounds, c.anim, c.params_json, c.dsl,"
         "       c.created_at, c.struct"
         " FROM projects p LEFT JOIN commits c ON c.id = p.head_commit_id"
         " WHERE p.id IN (%s)" % ",".join("?" * len(ids)))
    with storage._connect() as conn:
        for r in conn.execute(q, ids).fetchall():
            row = dict(r)
            # "no mesh" is a head that compiled but drew nothing: the
            # struct column carries the cell count as text ("-" = none).
            row["no_geometry"] = bool(row.get("status")) and str(
                row.get("struct") or "-").strip(" ()") in ("-", "", "0", "none")
            out[row["pid"]] = row
    return out


def _clips_of(anim_json):
    """The clip names of a revision's anim payload, best effort."""
    import json as _json
    try:
        got = _json.loads(anim_json) if anim_json else None
    except Exception:
        got = None
    if isinstance(got, dict):
        clips = got.get("clips") or got.get("animations") or {}
        if isinstance(clips, dict):
            return sorted(clips.keys())
        if isinstance(clips, list):
            return [str(c.get("name") if isinstance(c, dict) else c)
                    for c in clips][:24]
    if isinstance(got, list):
        return [str(c.get("name") if isinstance(c, dict) else c) for c in got][:24]
    return []


def _check_inspect(storage, sim, step, title):
    """Read asset definitions - the source the AI never could see.

    Given names (or ids), returns per asset: the head revision's track,
    folder, head tag, compile status, THE ACTUAL ERROR MESSAGES (a FAIL
    says why, never just a count), colour slots, animation clips, bounds
    and dates. Read-only; identical in preview and apply.

    (2026.12.15-4) Source is OPT-IN ("source": true): the AI-relay
    feedback's top friction item was an inspect that dumped 7,000+
    characters of raw DSL per asset into the context while a FAIL never
    said what was wrong. Now: error messages always ride along; the DSL
    itself only on request.

    (2026.12.23-9) THE VIEW LADDER, WIRED (studio/readops.py landed
    2026.12.19-5 inert; the operator's word was "make sure we optimize
    the system so it asks the ai to be efficient on what it retrieves"):
    "view": "names" | "summary" | "meta" | "full" -
      names   bare name array, the cheapest page;
      summary track/folder/status/head/bounds/errors only;
      meta    + slots, clips, dates (the legacy default - old plans
              that never sent a view keep today's row exactly);
      full    + the raw DSL source (paged source_offset/source_limit,
              exactly like "source": true).
    "max_chars" (optional) budgets the whole read: rows ride whole,
    then the report says how many were HELD BACK - never a silent cut.
    """
    from studio.readops import ReadSpec, clamp_chars
    names = step.get("assets")
    if isinstance(names, str):
        names = [x for x in (n.strip() for n in names.split(",")) if x]
    names = names if isinstance(names, list) else []
    if not names:
        return _mkrow("inspect", title, False,
                      'inspect needs "assets": ["name", ...] - the assets to read')
    spec = ReadSpec.from_step(step, default_view="meta")
    view = spec.view
    want_source = bool(step.get("source", False)) or view == "full"
    # (2026.12.21-5) PAGED SOURCE. batch3_weapons_fx cut mid-line at 12,928
    # chars because the whole DSL rode one row - the operator had to paste
    # two overlapping uploads to read one document. Source now pages:
    # source_limit chars per read (default 12000), source_offset where to
    # start, sourceNext = the next offset (or null at the end) so a long
    # rig is read COMPLETELY through the plan itself.
    try:
        src_off = max(0, int(step.get("source_offset") or 0))
    except (TypeError, ValueError):
        src_off = 0
    try:
        src_lim = max(200, min(int(step.get("source_limit") or 12000), 60000))
    except (TypeError, ValueError):
        src_lim = 12000
    entries, missing = [], []
    for nm in names[:24]:
        e = sim.resolve(nm)
        if e:
            entries.append(e)
        else:
            missing.append(str(nm))
    heads = _head_revisions(storage, sim, entries)
    rows = []
    for e in entries:
        h = heads.get(e["id"]) or {}
        try:
            slots = [s.get("hex") for s in (sim.slots_for(e) or [])][:24]
        except Exception:
            slots = []
        row = {
            "asset": e["name"], "id": e["id"],
            "track": h.get("track") or e["kind"] or "auto",
            "folder": h.get("folder") if h.get("folder") is not None else e["folder"],
            "head": h.get("tag") or "", "status": h.get("status") or "",
            "errors": h.get("errors") or 0,
            "slots": slots, "clips": _clips_of(h.get("anim")),
            "bounds": h.get("bounds") or "", "noGeometry": bool(h.get("no_geometry")),
            "updated": h.get("created_at") or "",
        }
        # (2026.12.15-4) THE ERROR TEXT, not just a count. A FAIL that never
        # says why forces a second read of thousands of DSL lines to guess
        # at the bug - the single loudest relay complaint.
        msgs = []
        for ln in str(h.get("report") or "").splitlines():
            s = ln.strip()
            if s.startswith("[ERROR]"):
                msgs.append(s[len("[ERROR]"):].strip())
            if len(msgs) >= 8:
                break
        if msgs:
            row["errorMessages"] = msgs
        if want_source:
            full_src = h.get("dsl") or ""
            row["sourceChars"] = len(full_src)
            row["sourceOffset"] = src_off
            row["source"] = full_src[src_off:src_off + src_lim]
            row["sourceNext"] = (src_off + src_lim) \
                if src_off + src_lim < len(full_src) else None
        # (2026.12.23-9) THE VIEW LADDER - narrow the row to what was
        # asked. summary keeps the status/facts and drops the long lists;
        # full keeps everything built above. An unknown view fell back to
        # "meta" in ReadSpec.from_step, so the default path is the legacy
        # row, unchanged.
        if view == "summary":
            row = {k: row.get(k) for k in (
                "asset", "id", "track", "folder", "head", "status",
                "errors", "bounds", "noGeometry", "errorMessages")
                if k in row}
        rows.append(row)
    ok = not missing
    # names view: the cheapest page there is - a bare string array, with
    # the missing names said out loud so nothing is a silent miss.
    if view == "names":
        data = [r.get("asset") for r in rows]
    else:
        data = rows
    # (2026.12.23-9) THE max_chars BUDGET, only when the step sent one:
    # whole rows ride until the budget is spent, then the report names how
    # many were held back - never a mid-row cut, never a silent drop.
    held = 0
    if step.get("max_chars") and view != "names":
        budget = ReadSpec.from_step(step, default_view=view)
        data, _used, held = clamp_chars(
            data, budget,
            lambda r: len(json.dumps(r, default=str)))
    detail = (f"{len(rows)} definition(s) read"
              + (f" - missing: {', '.join(missing[:6])}" if missing else "")
              + (f" - view: {view}" if step.get("view") or view != "meta" else "")
              + (f" - {held} row(s) held back by max_chars"
                 f" ({budget.max_chars}); raise it or page with offset"
                 if held else ""))
    return _mkrow("inspect", title, ok, detail, data=data)


# (R7, 2026.12.17-5) THE METRES A BOUNDS STRING REALLY ARE, per track.
# Every track's compiled bounds carries its own unit suffix, and the
# conversion is the unit's, not one blanket divide: a structure's bounds
# are CELLS and one cell is one block is one metre - a 7-cell tree is
# 7 m, and dividing by voxPerMetre reported it as 0.438 m. The model and
# flora tracks are pixels at 16 px = 1 m (the one conversion), a prop is
# millimetres. Unitless bounds keep the legacy 16-to-the-metre read so
# old revisions do not change meaning.
_METRES_PER_UNIT = {"cells": 1.0, "px": 1.0 / VOX_PER_METRE,
                    "mm": 0.001, "m": 1.0}


def _parse_bounds_metres(bounds):
    """('7x12x7 cells') -> ([7,12,7], 'cells', {'w':7.0,...}) or None.

    Pure so the conversion can be proved without a workspace: the regex
    reads the numbers AND the unit suffix the compiler wrote, and the
    metres follow from the unit. Flora bounds embed the conversion
    already ('24x32x24px = 1.50x2.00x1.50 m'); the px is what is parsed,
    and 24/16 = 1.50 agrees with the compiler's own arithmetic.
    """
    import re as _re
    m = _re.match(r"\s*([0-9.]+)x([0-9.]+)x([0-9.]+)\s*(cells|px|mm|m)?",
                  str(bounds or ""))
    if not m:
        return None
    nums = [float(m.group(i)) for i in (1, 2, 3)]
    unit = (m.group(4) or "px").lower()
    f = _METRES_PER_UNIT.get(unit)
    metres = ({k: round(v * f, 3) for k, v in zip(("w", "h", "d"), nums)}
              if f is not None else None)
    return nums, unit, metres


def _check_size(storage, sim, step, title):
    """The SIZES read - step one of a two-phase resize round.

    The AI asked for "smaller stuff" could not compute a factor without a
    number to divide. This read answers, per named asset: the width x
    height x depth in the COMPILED BOUNDS' OWN UNIT (cells for a
    structure, px for a model or flora, mm for a prop) AND in METRES
    through that unit's own conversion - cells are metres (1 cell = 1
    block = 1 m), pixels are 16-to-the-metre, millimetres are 1000-to-
    the-metre - plus the part counts, the shapes the document is built
    from, and its clips. Read-only.
    """
    names = step.get("assets")
    if isinstance(names, str):
        names = [x for x in (n.strip() for n in names.split(",")) if x]
    names = names if isinstance(names, list) else []
    if not names:
        return _mkrow("size", title, False,
                      'size needs "assets": ["name", ...] - the assets to measure')
    want_metres = step.get("metres", True)
    entries, missing = [], []
    for nm in names[:24]:
        e = sim.resolve(nm)
        if e:
            entries.append(e)
        else:
            missing.append(str(nm))
    heads = _head_revisions(storage, sim, entries)
    rows = []
    for e in entries:
        h = heads.get(e["id"]) or {}
        b = str(h.get("bounds") or "")
        parsed = _parse_bounds_metres(b)
        row = {
            "asset": e["name"], "id": e["id"],
            "track": h.get("track") or e["kind"] or "auto",
            "bounds": b or "-",
            "status": h.get("status") or "",
            "clips": _clips_of(h.get("anim")),
        }
        if parsed:
            vox, unit, metres = parsed
            row["vox"] = {"w": vox[0], "h": vox[1], "d": vox[2]}
            # (R7) the unit is stated, and the scale key matches it: a
            # cells row declares cellsPerMetre (1 - it IS metres), a px
            # row keeps voxPerMetre (16). The old blanket voxPerMetre on
            # a cells row was the 0.438 m tree.
            row["units"] = unit
            if want_metres and metres is not None:
                row["metres"] = metres
            if unit == "cells":
                row["cellsPerMetre"] = 1
            elif unit == "px":
                row["voxPerMetre"] = VOX_PER_METRE
        # the shape census: what statements the document is built from
        shapes = {}
        for ln in str(h.get("dsl") or "").splitlines():
            w = ln.strip().split()
            if not w:
                continue
            head = w[0].lower()
            if head in ("box", "cyl", "tube", "dome", "sphere", "cone",
                        "pyramid", "wedge", "hexagon", "ngon", "prism",
                        "loft", "room", "wall", "colonnade", "stairs",
                        "fill", "zone", "arch", "beam", "structure", "material"):
                shapes[head] = shapes.get(head, 0) + 1
        if shapes:
            row["shapes"] = shapes
        st = str(h.get("struct") or "")
        m2 = _re.search(r"(\d+)B\s*/\s*(\d+)BX", st)
        if m2:
            row["parts"] = {"bones": int(m2.group(1)), "boxes": int(m2.group(2))}
        rows.append(row)
    ok = not missing and bool(rows)
    detail = (f"{len(rows)} asset(s) measured"
              + (f" - missing: {', '.join(missing[:6])}" if missing else ""))
    return _mkrow("size", title, ok, detail, data=rows)


def _check_lint(step, title):
    """Lint a boxmodel JSON - the silent-failure killer.

    R1 clip key -> unknown bone. R2 socket -> unknown bone. R3 cuboid ->
    unknown bone. R4 missing/self parent. R5 parent cycle. R6 t values
    out of order. R7 empty clip. R8 units not declared. R9 overlapping
    scale sources. R10 freeform clip names (info). Each error carries a
    did-you-mean when a near name exists.
    """
    text = str(step.get("json") or step.get("text") or "")
    if not text.strip():
        return _mkrow("lint", title, False,
                      'lint needs "json": the boxmodel JSON document to lint')
    r = lint_boxmodel(text)
    detail = (f"{r['errors']} error(s), {r['warnings']} warning(s)"
              + (f", {r['infos']} info" if r.get("infos") else ""))
    return _mkrow("lint", title, bool(r.get("ok")), detail, data=r)


def _check_resize(storage, sim, step, title):
    """Preview-check a batch resize: names resolve, factor is sane, and
    each target actually has a revision to scale."""
    names = step.get("assets") or step.get("ids") or []
    if isinstance(names, str):
        names = [x for x in (n.strip() for n in names.split(",")) if x]
    names = [str(n) for n in names if str(n).strip()][:200]
    if not names:
        return _mkrow("resize", title, False,
                      'resize needs "assets": ["name", ...] and "factor" '
                      '(e.g. 1.25) or "targetHeight" (voxels)')
    factor = step.get("factor")
    target = step.get("targetHeight") or step.get("target")
    if factor is None and target is None:
        return _mkrow("resize", title, False,
                      'resize needs "factor" (multiply, e.g. 0.75) or '
                      '"targetHeight" (fit each to this height in voxels)')
    try:
        f = float(factor) if factor is not None else None
    except (TypeError, ValueError):
        return _mkrow("resize", title, False, f"factor {factor!r} is not a number")
    if f is not None and not (0.05 <= f <= 20.0):
        return _mkrow("resize", title, False,
                      f"factor {f} is outside 0.05..20 - resize, not teleport")
    heads, missing = [], []
    for nm in names:
        e = sim.resolve(nm)
        if e:
            heads.append(e)
        else:
            missing.append(str(nm))
    revs = _head_revisions(storage, sim, heads)
    norev = [e["name"] for e in heads
             if not (revs.get(e["id"]) or {}).get("dsl")]
    ok = not missing and not norev
    detail = (f"{len(heads)} asset(s) scaled "
              + (f"x{f}" if f is not None else f"to h={target} vox")
              + (f" - missing: {', '.join(missing[:6])}" if missing else "")
              + (f" - no revision: {', '.join(norev[:6])}" if norev else ""))
    return _mkrow("resize", title, ok, detail,
                  assets=[e["name"] for e in heads])


def _check_world_validate(storage, step, title):
    """world.validate - the READ-ONLY World Mode layout audit.

    World-space AABBs for every placed asset and block group, then the
    machine-readable issue list: overlaps, floating assets, out-of-bounds
    boxes. An AI self-verifies its own World Mode layout with it - build
    with world steps, audit with world.validate, fix what it names.
    """
    name = str(step.get("world") or step.get("name") or "").strip()
    if not name:
        return _mkrow("world.validate", title, False,
                      "needs world=<the world name>")
    r = storage.validate_world({"world": name})
    issues = r.get("issues") or []
    counts = r.get("counts") or {}
    detail = r.get("summary") or ""
    return _mkrow("world.validate", title, True, detail,
                  world=name, counts=counts, issues=issues,
                  boxes=r.get("boxes") or [])


def _check_validate(storage, sim, step, title):
    """Automated diagnostics - the QA checklist a machine can run.

    Scope: named assets, one folder, or the whole studio (capped). Every
    issue is objective - a failing compile, a head with no geometry, an
    unbound colour slot, a track the compiler disagrees with - so the AI
    reads issues[] and writes the repair round itself; no operator eyes
    were ever needed for these.
    """
    names = step.get("assets")
    if isinstance(names, str):
        names = [x for x in (n.strip() for n in names.split(",")) if x]
    names = names if isinstance(names, list) else []
    folder = str(step.get("folder") or "").strip().rstrip("/")
    try:
        limit = max(1, min(300, int(step.get("limit") or 100)))
    except (TypeError, ValueError):
        limit = 100

    try:
        overview = storage.error_overview() or {}
    except Exception:
        overview = {}
    by_asset = {str(a.get("name")): a for a in (overview.get("assets") or [])}

    if names:
        scope = []
        for nm in names[:limit]:
            e = sim.resolve(nm)
            scope.append(e if e else {"name": str(nm), "id": "", "kind": "",
                                      "folder": "", "missing": True})
    elif folder:
        pre = folder + "/"
        scope = [e for e in sorted(sim.projects.values(), key=lambda x: x["name"].lower())
                 if e["folder"] == folder or e["folder"].startswith(pre)][:limit]
        scope = scope or [{"name": "(nothing in that folder)", "id": "",
                           "kind": "", "folder": folder, "empty": True}]
    else:
        scope = sorted(sim.projects.values(), key=lambda x: x["name"].lower())[:limit]

    issues, clean = [], 0
    for e in scope:
        if e.get("missing") or e.get("empty"):
            issues.append({"asset": e["name"], "folder": e.get("folder") or "",
                           "track": "", "status": "missing",
                           "problems": [{"code": "missing",
                                          "msg": "no such asset in this studio"}]})
            continue
        problems = []
        a = by_asset.get(e["name"]) or {}
        errs = a.get("errors") or 0
        if a or errs:
            problems.append({"code": "compile",
                              "msg": f"{errs} compile error(s) on the head revision"
                              + (f" - first: {str(a.get('first') or '')[:90]}"
                                 if a.get("first") else "")})
        heads = _head_revisions(storage, sim, [e])
        h = heads.get(e["id"]) or {}
        if h and not h.get("status"):
            problems.append({"code": "never-compiled",
                              "msg": "no revision has ever compiled"})
        elif h and h.get("no_geometry"):
            problems.append({"code": "no-geometry",
                              "msg": "the head revision compiled no mesh"})
        try:
            slots = sim.slots_for(e) or []
        except Exception:
            slots = []
        # (2026.12.21-5) BUG 4b - ONE SCOPE LADDER, BOTH TOOLS. validate
        # used to check `slot.texture`, a field asset_slots never sets, so
        # every asset read "N colour slot(s), none bound" while selfcheck
        # on the same folder said "all bound" - selfcheck resolved the
        # folder-scoped slot_bindings, validate did not. Both now answer
        # from resolved_slot_bindings, the same merged ladder, and the
        # message says how many are bound and which colours are not.
        bound_n = 0
        unbound_hexes = []
        try:
            effective = storage.resolved_slot_bindings(e["id"]) or {}
            for s in slots:
                hx = str(s.get("hex") or "").upper()
                if hx and effective.get(hx):
                    bound_n += 1
                elif hx:
                    unbound_hexes.append(hx)
        except Exception:
            effective, bound_n = {}, 0
            unbound_hexes = [str(s.get("hex") or "") for s in slots]
        if slots and bound_n < len(slots):
            problems.append({"code": "unbound-slots",
                             "msg": f"{bound_n} of {len(slots)} colour slot(s) "
                                   "bound to a texture"
                                   + (f" - unbound: " + ", ".join(unbound_hexes[:6])
                                      if unbound_hexes else "")
                                   + " (flat colours - fine, but a slotmap "
                                     "would dress them)"})
        if h and h.get("status") == "PASS" and not (h.get("anim") or "").strip():
            if (e["kind"] or "") in ("model", "prop"):
                problems.append({"code": "no-clips",
                                  "msg": "no animation clips on the head revision"
                                        " (an anim lock may require them)"})
        if problems:
            issues.append({"asset": e["name"], "folder": e["folder"],
                           "track": e["kind"] or "auto",
                           "status": h.get("status") or "",
                           "problems": problems})
        else:
            clean += 1
    detail = (f"{clean} clean, {len(issues)} with issues"
              + (f" (scope capped at {limit})" if len(scope) == limit else ""))
    return _mkrow("validate", title, True, detail,
                  issues=issues, data=issues, clean=clean)


def _check_query(storage, sim, step, title):
    """The paged library read - /api/query as a plan op.

    Returns FULL rows (never a count with the names dropped) plus
    total/count/offset and a ready-made `next` object, so a loop that
    needs all 1000 names pages through the plan itself. Read-only and
    identical in preview and apply.

    (2026.12.23-9) "view": "names" narrows a page to a bare name array
    for the cheap sweeps; every other view keeps the full rows.
    """
    what = str(step.get("what") or "assets").strip().lower()
    if what in ("list", "items"):
        what = "assets"
    if what in ("folders", "arrangement", "placement"):
        what = "tree"
    if what in ("summary",):
        what = "catalog"
    folder = str(step.get("folder") or "").strip().rstrip("/")
    track = str(step.get("track") or "").strip().lower()
    search = str(step.get("search") or step.get("name") or "").strip()
    order = str(step.get("order") or "").strip().lower()
    try:
        limit = max(1, min(500, int(step.get("limit") or 100)))
    except (TypeError, ValueError):
        limit = 100
    try:
        offset = max(0, int(step.get("offset") or 0))
    except (TypeError, ValueError):
        offset = 0

    def _row(pid, p):
        return {"id": pid, "name": p.get("name") or pid,
                "folder": p.get("folder") or "", "track": p.get("track") or "auto",
                "head": p.get("headCommitId") or "",
                "updated": p.get("updated") or "", "created": p.get("createdAt") or ""}

    out = {"what": what, "limit": limit, "offset": offset}
    if what == "tree":
        boot = storage.get_bootstrap_state()
        tree = {}
        for pid, p in (boot.get("projects") or {}).items():
            tree.setdefault(p.get("folder") or "", []).append(_row(pid, p))
        for f in (storage.list_folders() or []):
            path = f.get("path") if isinstance(f, dict) else str(f)
            tree.setdefault(path, [])
        out["folders"] = sorted(tree.keys())
        out["tree"] = {k: sorted(v, key=lambda r: r["name"].lower())
                       for k, v in sorted(tree.items())}
        detail = f"{len(out['folders'])} folder(s), {sum(len(v) for v in out['tree'].values())} asset(s)"
        return _mkrow("query", title, True, detail, data=out)

    if what == "catalog":
        boot = storage.get_bootstrap_state()
        by_track, by_folder = {}, {}
        for pid, p in (boot.get("projects") or {}).items():
            r = _row(pid, p)
            by_track[r["track"]] = by_track.get(r["track"], 0) + 1
            fp = r["folder"] or "(unfiled)"
            by_folder[fp] = by_folder.get(fp, 0) + 1
        out["total"] = len(boot.get("projects") or {})
        out["tracks"] = by_track
        out["folders"] = [{"path": k, "count": v}
                          for k, v in sorted(by_folder.items(),
                                             key=lambda kv: (-kv[1], kv[0]))]
        return _mkrow("query", title, True,
                      f"{out['total']} asset(s) in {len(out['folders'])} folder(s)", data=out)

    if what == "unfiled":
        rows = sorted((e for e in sim.projects.values() if not e["folder"]),
                      key=lambda x: x["name"].lower())
        page = rows[offset:offset + limit]
        out.update({"assets": [{"name": e["name"], "id": e["id"],
                               "track": e["kind"] or "auto", "folder": ""}
                              for e in page],
                    "total": len(rows), "count": len(page)})
        if offset + len(page) < len(rows):
            out["next"] = {"op": "query", "what": "unfiled",
                           "limit": limit, "offset": offset + len(page)}
        else:
            out["next"] = None
        return _mkrow("query", title, True,
                      f"{len(page)} of {len(rows)} unfiled asset(s)", data=out)

    if what == "textures":
        tex = sorted(sim.textures.values(),
                     key=lambda t: str(t.get("name") or ""))
        if search:
            s = search.lower()
            tex = [t for t in tex if s in str(t.get("name") or "").lower()]
        page = tex[offset:offset + limit]
        out.update({"textures": [{"name": t.get("name"),
                                  "w": t.get("w"), "h": t.get("h"),
                                  "intent": (t.get("intent") or {}).get("target", "block")}
                                 for t in page],
                    "total": len(tex), "count": len(page)})
        if offset + len(page) < len(tex):
            out["next"] = {"op": "query", "what": "textures",
                           "limit": limit, "offset": offset + len(page)}
        else:
            out["next"] = None
        return _mkrow("query", title, True,
                      f"{len(page)} of {len(tex)} texture(s)"
                      + (f" matching {search!r}" if search else ""), data=out)

    # what == assets (the default). (2026.12.16-7) THE TEMPORAL
    # OPERATORS: the plan's query op delegates to the SAME query_state the
    # /api/query route serves, so modified_within_days, created_within_days,
    # date_from, date_to, depth, kind lists and sort_by=updated_at_desc
    # work identically in a plan step, a curl and the UI - one
    # implementation, no drift. "Select and export everything I built in
    # the past 3 days" is now a deterministic plan step.
    try:
        from studio.http_api import query_state
        q = {k: v for k, v in {
            "what": "assets", "folder": folder, "track": track,
            "search": search, "order": order, "limit": limit,
            "offset": offset,
            "modified_within_days": step.get("modified_within_days",
                                             step.get("modifiedWithinDays")),
            "created_within_days": step.get("created_within_days",
                                            step.get("createdWithinDays")),
            "date_from": step.get("date_from", step.get("dateFrom")),
            "date_to": step.get("date_to", step.get("dateTo")),
            "depth": step.get("depth"),
            "kind": step.get("kind") or step.get("kinds"),
            "sort_by": step.get("sort_by", step.get("sortBy")),
        }.items() if v not in (None, "")}
        res = query_state(storage, q)
        page = res.get("assets") or []
        total = res.get("total") or len(page)
        # (2026.12.23-9) THE VIEW LADDER on the paged library read: the
        # operator asked the AI be efficient in what it retrieves, and
        # the cheapest page is names. "names" maps the page to a bare
        # string array (ids stay in out.total/out.next, and view rides
        # the next object so paging never silently widens); anything
        # else keeps the FULL rows exactly as before.
        view = str(step.get("view") or "").strip().lower()
        if view == "names":
            page = [r.get("name") for r in page if isinstance(r, dict)]
        out.update({"assets": page, "total": total, "count": len(page),
                    "filters": res.get("filters") or {}})
        if view:
            out["view"] = view
        if res.get("next"):
            out["next"] = {"op": "query", "what": "assets",
                           "limit": limit, "offset": offset + len(page)}
            if view:
                out["next"]["view"] = view
            if folder:
                out["next"]["folder"] = folder
            if search:
                out["next"]["search"] = search
        else:
            out["next"] = None
        detail = f"{len(page)} of {total} asset(s)"
        if view == "names":
            detail += " as bare names (the cheapest page - widen with view:summary, or inspect the ones you need)"
        if folder:
            detail += f" in {folder}/"
        if search:
            detail += f" matching {search!r}"
        mwd = step.get("modified_within_days") or step.get("modifiedWithinDays")
        if mwd:
            detail += f" modified within {mwd} day(s)"
        if out["next"]:
            detail += f" - next offset {offset + len(page)}"
        return _mkrow("query", title, True, detail, data=out)
    except Exception:
        pass    # fall through to the classic read below

    pre = folder + "/" if folder else ""
    rows = []
    for e in sorted(sim.projects.values(), key=lambda x: x["name"].lower()):
        if folder and not (e["folder"] == folder or e["folder"].startswith(pre)):
            continue
        if track and track not in ("any",) and (e["kind"] or "auto") != track:
            continue
        if search and search.lower() not in e["name"].lower():
            continue
        rows.append({"name": e["name"], "id": e["id"],
                     "track": e["kind"] or "auto", "folder": e["folder"]})
    if order in ("newest", "oldest"):
        boot = storage.get_bootstrap_state()
        stamp = {pid: (p.get("createdAt") or "")
                 for pid, p in (boot.get("projects") or {}).items()}
        rows.sort(key=lambda r: stamp.get(r["id"], ""), reverse=(order == "newest"))
    total = len(rows)
    page = rows[offset:offset + limit]
    out.update({"assets": page, "total": total, "count": len(page)})
    if offset + len(page) < total:
        out["next"] = {"op": "query", "what": "assets", "limit": limit,
                       "offset": offset + len(page)}
        if folder:
            out["next"]["folder"] = folder
        if search:
            out["next"]["search"] = search
        if track:
            out["next"]["track"] = track
    else:
        out["next"] = None
    detail = f"{len(page)} of {total} asset(s)"
    if folder:
        detail += f" in {folder}/"
    if search:
        detail += f" matching {search!r}"
    if out["next"]:
        detail += f" - next offset {offset + len(page)}"
    return _mkrow("query", title, True, detail, data=out)


def _check_snapshot(storage, sim, step, title):
    """A 4-angle turnaround, rendered by the operator's own viewport.

    The server validates the names and returns the request + geometry
    metrics; the plan runner renders the contact sheet (one image, four
    angles, a unit scale) the operator pastes back to the AI alongside
    the JSON report. Read-only.
    """
    names = step.get("assets")
    if isinstance(names, str):
        names = [names]
    names = [str(n).strip() for n in (names or []) if str(n).strip()]
    if not names:
        return _mkrow("snapshot", title, False,
                      'snapshot needs "assets": ["name"] (1 to 4 assets)')
    names = names[:4]
    angles = step.get("angles")
    if isinstance(angles, str):
        angles = [a.strip() for a in angles.split(",") if a.strip()]
    angles = angles if isinstance(angles, list) else ["front", "side", "back", "iso"]
    angles = [str(a).lower() for a in angles][:6] or ["front", "side", "back", "iso"]
    entries, missing, metrics = [], [], []
    for nm in names:
        e = sim.resolve(nm)
        if not e:
            missing.append(str(nm))
            continue
        entries.append(e)
    heads = _head_revisions(storage, sim, entries)
    for e in entries:
        h = heads.get(e["id"]) or {}
        metrics.append({"asset": e["name"], "track": e["kind"] or "auto",
                        "head": h.get("tag") or "", "status": h.get("status") or "",
                        "bounds": h.get("bounds") or "",
                        "clips": _clips_of(h.get("anim")),
                        "noGeometry": bool(h.get("no_geometry"))})
    ok = not missing
    detail = ("turnaround of " + ", ".join(e["name"] for e in entries)
              + (f" - missing: {', '.join(missing)}" if missing else ""))
    return _mkrow("snapshot", title, ok, detail,
                  assets=[e["name"] for e in entries], angles=angles,
                  data=metrics, snapshot=True)


def _check_context(storage, sim, step, title):
    """The context package as a plan op - the studio assembles its own
    strata.context.v1 answer for the task, from the live library. Read-only,
    identical in preview and apply, the whole package rides the report."""
    from studio.context import build_context_package
    payload = dict(step)
    payload.pop("op", None)
    # resolve asset names the plan already touched (create steps) so the
    # package can describe them too
    names = payload.get("assets") or []
    if isinstance(names, str):
        names = [names]
    resolved = []
    for nm in names:
        nm = str(nm).strip()
        if not nm:
            continue
        e = sim.resolve(nm)
        resolved.append(e["name"] if e else nm)
    if resolved:
        payload["assets"] = resolved
    pkg = build_context_package(storage, payload)
    scope = (pkg.get("task") or {}).get("scope") or {}
    bits = [f"stage {pkg.get('stage')}"]
    lib = pkg.get("library") or {}
    if lib:
        bits.append(f"{lib.get('matchingTotal', 0)} matching asset(s)")
    deep = pkg.get("assets") or []
    if deep:
        bits.append(f"{len(deep)} source(s) included")
    return _mkrow("context", title, True, "the live context package: "
                  + ", ".join(bits), data=pkg)


def _check_find(storage, sim, step, title):
    """The read-only lookup op: "is it there?" answered from real state.

    Two shapes:
      {"op":"find","assets":["mob_a","boss"]}   - existence test per name
      {"op":"find","folder":"mobs"}             - what lives in a folder
    Both accept "name" as a free-text filter and "detail":true for slot
    and lock info per asset. Nothing is written, in preview or in apply.
    """
    names = step.get("assets")
    if isinstance(names, str):
        names = [x for x in (n.strip() for n in names.split(",")) if x]
    names = names if isinstance(names, list) else []
    folder = str(step.get("folder") or "").strip().rstrip("/")
    name_filter = str(step.get("name") or step.get("like") or "").strip().lower()
    want_detail = bool(step.get("detail"))

    findings = []
    if names:
        for nm in names:
            e = sim.resolve(nm)
            if e:
                findings.append({
                    "query": str(nm), "found": True, "asset": e["name"],
                    "id": e["id"], "track": e["kind"], "folder": e["folder"],
                })
            else:
                findings.append({"query": str(nm), "found": False})
    else:
        # A folder query (or, with no folder, everything) plus an optional
        # name filter: the "what is inside" answer.
        pre = folder + "/" if folder else ""
        for e in sorted(sim.projects.values(), key=lambda x: x["name"].lower()):
            if folder and not (e["folder"] == folder or e["folder"].startswith(pre)):
                continue
            if name_filter and name_filter not in e["name"].lower():
                continue
            findings.append({
                "query": folder or "*", "found": True, "asset": e["name"],
                "id": e["id"], "track": e["kind"], "folder": e["folder"],
            })
        findings = findings[:200]

    if want_detail:
        for f in findings:
            if not f.get("found"):
                continue
            try:
                slots = sim.slots_for(sim.projects.get(f["asset"].lower()) or
                                      {"id": f["id"], "name": f["asset"],
                                       "kind": f["track"], "folder": f["folder"]})
                f["slots"] = [s.get("hex") for s in (slots or [])][:24]
            except Exception:
                pass

    found_n = sum(1 for f in findings if f.get("found"))
    if names:
        missing = [f["query"] for f in findings if not f.get("found")]
        detail = (f"{found_n}/{len(findings)} found"
                  + (f" — missing: {', '.join(missing[:8])}" if missing else ""))
        ok = True          # a lookup that says "not there" still SUCCEEDED
    elif folder:
        detail = f"{found_n} asset(s) in {folder}/"
        ok = True
    else:
        detail = f"{found_n} asset(s)"
        ok = True
    return _mkrow("find", title, ok, detail, findings=findings)


def _check_flow(storage, sim, step, op, title, notes):
    """stage / note / open - page furniture, validated but inert."""
    if op == "stage":
        name = str(step.get("name") or "").strip() or "Untitled stage"
        r = _mkrow(op, title, True, name, stage=name)
        if step.get("note"):
            r["note"] = str(step.get("note"))[:300]
        return r
    if op == "note":
        text = str(step.get("text") or step.get("message") or "").strip()
        if not text:
            return _mkrow(op, title, False, 'a note step needs "text"')
        return _mkrow(op, title, True, text[:300])
    if op == "open":
        names = step.get("assets") or []
        if isinstance(names, str):
            names = [names]
        if not names:
            return _mkrow(op, title, False, 'an open step needs "assets" (a list of names)')
        missing = [a for a in names if not sim.resolve(a)]
        r = _mkrow(op, title, not missing,
                   "put " + ", ".join(repr(str(a)) for a in names) + " on the stage"
                   if not missing else "no such asset(s): " + ", ".join(repr(m) for m in missing))
        r["assets"] = [str(a) for a in names]
        return r
    return _mkrow(op, title, False, f"unknown flow op {op!r}")


def _scope_of_step(storage, sim, step):
    """Resolve the scope a scope step writes to, or why it cannot."""
    level = str(step.get("level") or str(step.get("scope")) or "").strip().lower()
    if level in ("global", "all", "*"):
        return "", "every project"
    if level in ("project",):
        prj = str(step.get("project") or "").strip()
        w = next((x for x in storage.list_workspaces()
                  if x["id"] == prj or x["name"].lower() == prj.lower()), None)
        if not w:
            # fall back to the folder of the named asset, or any workspace root
            return None, f"no project called {prj!r} - name one that exists"
        return f"prj:{w['id']}", f"project {w['name']}"
    if level in ("folder", "dir"):
        path = str(step.get("path") or "").strip().strip("/")
        if not path:
            return None, 'a folder scope needs "path"'
        from studio.dsl import normalize_folder
        path = normalize_folder(path)
        return f"dir:{path}", f"folder {path}"
    return None, f'level {level!r} must be global, project or folder'


def _check_step(storage, sim, step, op, title, notes):
    if op in ("stage", "note", "open"):
        return _check_flow(storage, sim, step, op, title, notes)

    if op == "style_lock":
        level = str(step.get("level") or "global").lower()
        if level not in ("global", "studio", "project", "folder"):
            return _mkrow(op, title, False,
                          "level is global, project or folder")
        text = str(step.get("text") or "").strip()
        clear = bool(step.get("clear")) or str(step.get("clear", "")).lower() == "true"
        if level == "folder":
            path = normalize_folder(step.get("path"))
            if not path:
                return _mkrow(op, title, False,
                              'a folder-scoped lock needs "path"')
            label = f"folder {path}"
        elif level == "project":
            pid = str(step.get("project") or step.get("path") or "").strip()
            e = sim.resolve(pid) if pid else None
            if not e:
                return _mkrow(op, title, False,
                              'a project-scoped lock needs "project" (an asset name from it)')
            label = f"project of {e['name']}"
        else:
            label = "the whole studio"
        if not clear and not text:
            return _mkrow(op, title, False,
                          "a style lock needs text, or clear=true to remove it")
        return _mkrow(op, title, True,
                      ("clear the style lock for " if clear else
                       f"set the style lock for {label}") + ("" if clear else f": {text[:60]}{'…' if len(text) > 60 else ''}"),
                      level=level)

    if op == "settings":
        patch = step.get("set") if isinstance(step.get("set"), dict) else None
        if not patch:
            return _mkrow(op, title, False,
                          'settings needs "set": {"styleLock": "...", ...}')
        return _mkrow(op, title, True,
                      "set " + ", ".join(sorted(patch.keys())))

    if op == "export":
        names = step.get("assets")
        if isinstance(names, str):
            names = [n.strip() for n in names.split(",") if n.strip()]
        ids = []
        for nm in (names or [])[:200]:
            e = sim.resolve(str(nm))
            if e and not str(e["id"]).startswith("(new)"):
                ids.append(e["id"])
            else:
                return _mkrow(op, title, False, f"no asset called {nm!r}")
        folder = normalize_folder(step.get("folder"))
        if not ids and folder:
            for nm, e in list(sim.projects.items())[:500]:
                if _under_scope(e.get("folder") or "", folder):
                    ids.append(e["id"])
        if not ids:
            return _mkrow(op, title, False,
                          'export needs "assets" or "folder"')
        fmts = step.get("formats") or ["zip"]
        if isinstance(fmts, str):
            fmts = [f.strip() for f in fmts.split(",") if f.strip()]
        # (2026.12.21-1) the new common formats ride the same door: the
        # generic writers make them real for every geometry track.
        bad = [f for f in fmts if f not in
               ("glb", "obj", "stl", "ply", "dae", "usdz",
                "dsl", "report", "zip", "all", "boxmodel")]
        if bad:
            return _mkrow(op, title, False,
                          "unknown format(s): " + ", ".join(bad)
                          + " - glb, obj, stl, ply, dae, usdz, dsl, report, zip")
        scope = str(step.get("scope") or "head").lower()
        if scope not in ("head", "all", "picked"):
            scope = "head"
        # (2026.12.21-5) the preview names WHAT it will export: the head
        # revision per asset (BUG 1 made this say nothing while the apply
        # died on a dead v1), and the layout/collision policy is validated
        # here so a bad token refuses the step before anything runs.
        layout = str(step.get("layout") or "").strip()
        if layout:
            toks = set(_re.findall(r"\{([a-zA-Z_]+)\}", layout))
            bad_toks = sorted(toks - set(storage._LAYOUT_TOKENS))
            if bad_toks:
                return _mkrow(op, title, False,
                              "unknown layout token(s): "
                              + ", ".join("{" + t + "}" for t in bad_toks)
                              + " - the tokens are: "
                              + ", ".join("{" + t + "}"
                                          for t in storage._LAYOUT_TOKENS))
            if "{" in layout.replace("{" + "}", "") and "}" not in layout:
                return _mkrow(op, title, False,
                              f"the layout {layout!r} has an unclosed {{")
        collision = str(step.get("collision") or "suffix").strip().lower()
        if collision not in ("suffix", "overwrite", "fail"):
            return _mkrow(op, title, False,
                          'collision must be "suffix", "overwrite" or "fail"')
        heads = _head_revisions(storage, sim,
                                [e for nm in (names or [])
                                 if (e := sim.resolve(str(nm)))])
        will = []
        for pid, h in heads.items():
            if scope == "head":
                will.append(f"{h.get('name') or pid} {h.get('tag') or '?'}"
                            f" ({h.get('status') or '?'})")
        det = (f"export {len(ids)} asset(s) as {', '.join(fmts)} ({scope})"
               + (f" to {str(step.get('root') or 'exports')!r} as {layout!r}"
                  + (f", collision {collision}" if collision != "suffix" else "")
                  if layout else " to the export mirror")
               + (f" - head(s): {'; '.join(will[:5])}"
                  + (f" (+{len(will) - 5})" if len(will) > 5 else "")
                  if will else ""))
        return _mkrow(op, title, True, det)

    if op == "world":
        name = str(step.get("world") or step.get("name") or "").strip()
        if not name:
            return _mkrow(op, title, False,
                          'a world step needs "world": the world name')
        ops = step.get("ops")
        if not isinstance(ops, list) or not ops:
            return _mkrow(op, title, False,
                          'a world step needs "ops": [place/fill/erase/paint/asset/...]')
        # The real validation runs in apply_world_ops against a copy; here we
        # only prove the shape, so the preview stays fast on huge fills.
        doc = {"format": "db.world.ops.v1", "world": name}
        for k in ("size", "sun", "materials"):
            if step.get(k) is not None:
                doc[k] = step[k]
        doc["ops"] = [{"op": str(s.get("op") or "").strip().lower(),
                       "at": s.get("at"), "from": s.get("from"), "to": s.get("to"),
                       "block": s.get("block"), "mat": s.get("mat"),
                       "name": s.get("name"), "rotY": s.get("rotY"),
                       "scale": s.get("scale")} for s in ops if isinstance(s, dict)]
        try:
            chk = storage.apply_world_ops(doc, apply=False)
            return _mkrow(op, title, True,
                          f"{len(ops)} op(s) on world {name!r}: {chk.get('changes', 0)} change(s)"
                          + ("; " + "; ".join(chk.get("report") or []) if chk.get("report") else ""),
                          world=name)
        except Exception as exc:
            return _mkrow(op, title, False, f"{type(exc).__name__}: {exc}")

    if op == "cleanup":
        what = step.get("what") or ["blank", "emptyFolders"]
        if isinstance(what, str):
            what = [what]
        allowed = {"blank", "emptyFolders", "failed"}
        bad = [w for w in what if w not in allowed]
        if bad:
            return _mkrow(op, title, False,
                          f"what can be {sorted(allowed)} - not {bad}")
        scan = storage.scan_cleanup({"what": list(what)})
        return _mkrow(op, title, True,
                      f"remove {len(scan.get('blankAssets') or [])} blank asset(s), "
                      f"{len(scan.get('failedAssets') or [])} failed-only asset(s), "
                      f"{len(scan.get('emptyFolders') or [])} empty folder(s)",
                      what=list(what))

    if op == "delete":
        names = step.get("assets") or []
        if isinstance(names, str):
            names = [names]
        if not names:
            return _mkrow(op, title, False,
                          'delete needs "assets": [names] - there is no undo')
        missing, found = [], []
        for nm in names:
            e = sim.resolve(str(nm))
            if not e or e["id"].startswith("(new)"):
                missing.append(str(nm))
            else:
                found.append(e["name"])
        if missing:
            return _mkrow(op, title, False,
                          "no asset called " + ", ".join(missing))
        return _mkrow(op, title, True,
                      f"delete {len(found)} asset(s): " + ", ".join(found[:8])
                      + ("…" if len(found) > 8 else ""),
                      assets=found)

    if op == "scope":
        from studio.storage.scopes import SCOPE_KEYS
        key = str(step.get("key") or "").strip()
        if key not in SCOPE_KEYS:
            return _mkrow(op, title, False,
                          f"key {key!r} is not one of: " + ", ".join(sorted(SCOPE_KEYS)))
        scope, label = _scope_of_step(storage, sim, step)
        if scope is None:
            return _mkrow(op, title, False, label)
        value = step.get("value")
        if key == "slot_bindings" and not isinstance(value, dict):
            return _mkrow(op, title, False, 'slot_bindings needs "value": {"#RRGGBB": "texture"}')
        if key == "blockshape" and not isinstance(value, dict) and not isinstance(value, bool):
            return _mkrow(op, title, False, 'blockshape needs "value": {"on": true} or true/false')
        if key == "target_size":
            value = str(value or "").strip()
        return _mkrow(op, title, True,
                      f"set {key} as the default for {label}", scope=scope, key=key)

    if op == "customize":
        # The full-customization step: previewed by the same validator the
        # customize door uses, so a plan and a hand round can never
        # disagree about what a section does.
        from studio.customize import preview_customize
        obj = {"format": "strata.customize.v1",
               "target": step.get("target") or {},
               "customize": step.get("customize") or {},
               "why": str(step.get("why") or "")}
        try:
            pre = preview_customize(storage, obj)
        except ValueError as exc:
            return _mkrow(op, title, False, str(exc))
        n = len(pre["changes"])
        refused = pre["refusals"]
        if not n:
            return _mkrow(op, title, False,
                          "every section was refused: "
                          + "; ".join(f"{r['section']}: {r['why']}"
                                       for r in refused[:3]))
        detail = (f"{n} change(s): "
                  + "; ".join(c["what"] for c in pre["changes"][:4])
                  + ("…" if n > 4 else ""))
        if refused:
            detail += f" | REFUSED {len(refused)}: " + "; ".join(
                f"{r['section']}: {r['why']}" for r in refused[:3])
        return _mkrow(op, title, True, detail)

    if op == "folder":
        path = normalize_folder(step.get("path"))
        if not path:
            return _mkrow(op, title, False, 'a folder step needs "path"')
        depth = len(path.split("/"))
        if depth > storage.MAX_FOLDER_DEPTH:
            return _mkrow(op, title, False, f"{depth} levels is deeper than the {storage.MAX_FOLDER_DEPTH}-level limit")
        sim.folders.add(path)
        return _mkrow(op, title, True, f"make folder {path!r}" + (" (it already exists)" if path in sim.folders else ""),
            path=path)

    elif op == "create":
        name = str(step.get("name") or "").strip()
        track = str(step.get("track") or "auto").lower()
        folder = normalize_folder(step.get("folder"))
        if not name:
            return _mkrow(op, title, False, 'a create step needs "name"')
        slug = safe_slug(name)
        if not slug:
            return _mkrow(op, title, False, f"{name!r} has no usable characters for an asset name")
        if track not in TRACK_KINDS and track != "auto":
            return _mkrow(op, title, False, f"track {track!r} is not one of {', '.join(TRACK_KINDS)} or auto")
        if sim.resolve(slug) or sim.resolve(name):
            return _mkrow(op, title, False, f"an asset called {name!r} already exists - compile into it instead of creating another")
        if folder and folder not in sim.folders:
            return _mkrow(op, title, False, f"folder {folder!r} does not exist yet - add a folder step for it first")
        sim.projects[slug.lower()] = {"id": "(new)" + slug, "name": slug,
                                      "kind": "" if track == "auto" else track,
                                      "folder": folder}
        return _mkrow(op, title, True, f"create {track} asset {slug!r}"
            + (f" in {folder!r}" if folder else ""), name=slug, track=track, folder=folder)

    elif op == "compile":
        asset = str(step.get("asset") or "").strip()
        source = str(step.get("source") or step.get("text") or "").strip()
        note = str(step.get("note") or "").strip()
        entry = sim.resolve(asset)
        if not entry:
            return _mkrow(op, title, False, f"no asset called {asset!r} - create it in an earlier step (or by name in the tree)")
        if not source:
            return _mkrow(op, title, False, 'a compile step needs "source" with the full document')
        dsl = storage.extract_dsl(source)
        if not dsl:
            return _mkrow(op, title, False, "that source has no design document in it")
        # THE GEOMETRY PREFLIGHT, in the preview too - a preview may never
        # promise what an apply refuses (rule strata.geometry.v1). The
        # policy is resolved for the TARGET'S folder, so an asset a create
        # step filed into an opened scope compiles under that scope.
        try:
            from designbridge import (strata_geometry_lint,
                                      strata_geometry_refusal)
            from studio.dsl import detect_kind_from_source
            if detect_kind_from_source(dsl) == "model":
                pol = storage.model_geometry_for_folder(
                    entry.get("folder") or "")
                violations = strata_geometry_lint(dsl)
                if violations and pol.get("mode") != "any":
                    return _mkrow(op, title, False,
                                  strata_geometry_refusal(violations,
                                      "set model_geometry to any on that scope"
                                      " (a scope or customize step)"))
        except Exception:
            pass
        res = compile_source(dsl)
        # Key the colours on the id as resolved right now, so a slotmap step
        # later in this same runbook can validate against them whether the
        # asset came from the tree or from an earlier create step.
        sim.set_slots_from_source(entry["id"], dsl)
        entry["compiled"] = True
        if res.ok:
            return _mkrow(op, title, True, f"compile {res.kind} {getattr(res.doc, 'name', '') or asset!r} - PASS"
                + (f" [{note}]" if note else ""), status="PASS")
        err = next((l.strip() for l in (res.report or "").splitlines()
                    if "[ERROR]" in l), "does not compile")[:120]
        return _mkrow(op, title, True,
                f"compile as new revision of {entry['name']!r} - the compiler reports "
                f"{res.errors} error(s): {err}. It is still filed as a failing revision; fix it with another compile step.",
                status="FAIL")

    elif op == "slotmap":
        return _check_slotmap(storage, sim, step, title, notes)

    elif op == "texture_intent":
        asset, target = str(step.get("asset") or "").strip(), str(step.get("target") or "").strip().lower()
        entry = sim.resolve(asset)
        if not entry:
            return _mkrow(op, title, False, f"no asset called {asset!r}")
        if target not in storage.TEXTURE_TARGETS + ("any",):
            return _mkrow(op, title, False, f"target {target!r} must be one of: {', '.join(storage.TEXTURE_TARGETS)}, any")
        return _mkrow(op, title, True, f"{entry['name']!r} is for {target} surfaces")

    elif op == "sequence":
        # (2026.12.21-3) THE SEQUENCES STEP - the automation door for the
        # animation SEQUENCE presets. The validation IS the same dry-run
        # door the paste uses (storage.anim_combos_apply), so a preview
        # can never promise what an apply refuses: every named rig is
        # judged against its OWN clips, and a sequence it cannot fully
        # play is refused with the missing names.
        assets = step.get("assets") or ([step.get("asset")] if step.get("asset") else [])
        if isinstance(assets, str):
            assets = [assets]
        assets = [str(a).strip() for a in assets if str(a).strip()]
        if not assets:
            return _mkrow(op, title, False,
                          'a sequence step needs "asset"/"assets" - which rigs get the presets')
        if step.get("combos") is None and not str(step.get("text") or "").strip():
            return _mkrow(op, title, False,
                          'a sequence step needs "combos" (the list) or "text" (a strata.animcombo.v1 reply)')
        ids = []
        for a in assets:
            e = sim.resolve(a)
            if not e:
                return _mkrow(op, title, False, f"no asset called {a!r}")
            if e["id"].startswith("(new)") and not e.get("compiled"):
                return _mkrow(op, title, False,
                              f"{e['name']!r} has no revision yet - add a compile step for it "
                              "before the sequence step (a sequence chains clips that exist)")
            ids.append(e["id"])
        try:
            payload = {"assetIds": ids, "dryRun": True}
            if step.get("combos") is not None:
                payload["combos"] = step.get("combos")
            else:
                payload["text"] = str(step.get("text") or "")
            if step.get("replace"):
                payload["replace"] = True
            dry = storage.anim_combos_apply(payload)
        except Exception as exc:
            return _mkrow(op, title, False, f"the sequences did not validate: {exc}")
        good = [r for r in (dry.get("rows") or []) if r.get("status") == "OK"]
        bad = [r for r in (dry.get("rows") or []) if r.get("status") != "OK"]
        if bad or not good:
            why = "; ".join(f"{r.get('name')}: {r.get('error') or r.get('status')}"
                            for r in (bad or dry.get("rows") or [])[:4])
            return _mkrow(op, title, False, why or "no valid sequences in that step")
        names = sorted({n for r in good for n in (r.get("combos") or [])})
        steps_n = sum(r.get("steps") or 0 for r in good)
        det = (f"{len(good)} rig(s) get {len(names)} sequence(s), {steps_n} step(s): "
               + ", ".join(names[:8]) + (" …" if len(names) > 8 else ""))
        for r in good:
            for s in (r.get("skipped") or [])[:4]:
                det += f"; {r.get('name')}: {s}"
        return _mkrow(op, title, True, det, assets=[str(a) for a in assets])

    elif op == "animate":
        # One asset or many. Many means an @asset <name> line between each
        # rig's clips - the same separator the batch prompt asks for.
        assets = step.get("assets") or ([step.get("asset")] if step.get("asset") else [])
        if isinstance(assets, str):
            assets = [assets]
        assets = [str(a).strip() for a in assets if str(a).strip()]
        clips = str(step.get("clips") or step.get("text") or "").strip()
        if not assets:
            return _mkrow(op, title, False, 'an animate step needs "asset" or "assets"')
        entries = []
        for a in assets:
            e = sim.resolve(a)
            if not e:
                return _mkrow(op, title, False, f"no asset called {a!r}")
            if e["id"].startswith("(new)") and not e.get("compiled"):
                return _mkrow(op, title, False, f"{e['name']!r} has no revision yet - add a compile step for it before the animate step")
            entries.append(e)
        if not clips:
            return _mkrow(op, title, False, 'no animation blocks in "clips" - each starts with animation "name"')
        if len(assets) == 1:
            blocks = storage.extract_animation_blocks(clips)
            if not blocks:
                return _mkrow(op, title, False, 'no animation blocks in "clips" - each starts with animation "name"')
            names, fxnames = [], []
            for b in blocks:
                for ln in b.splitlines():
                    head = ln.strip().split()[0].lower() if ln.strip().split() else ""
                    if head == "animation":
                        nm = storage._anim_block_name(ln)
                        if nm:
                            names.append(nm)
                    elif head == "fx":
                        nm = storage._fx_line_name(ln)
                        if nm:
                            fxnames.append(nm)
            bits = [f"clips {', '.join(names)}"] if names else []
            if fxnames:
                bits.append(f"fx {', '.join(fxnames)}")
            return _mkrow(op, title, True,
                          f"merge {' + '.join(bits) if bits else 'clips'} into {entries[0]['name']!r}")
        # Multi-asset: split on @asset markers and name which rig gets what.
        parts = storage.split_animation_by_asset(clips)
        per = {}
        for name, chunk in parts:
            if name is None:
                continue
            hit = next((e for e in entries
                        if name.lower().replace(" ", "_") == e["name"].lower()), None)
            if not hit:
                return _mkrow(op, title, False,
                              f"clip group '@asset {name}' matches none of: "
                              + ", ".join(repr(e["name"]) for e in entries))
            per.setdefault(hit["name"], []).append(name)
        if not per:
            return _mkrow(op, title, False,
                          "multi-asset animate needs '@asset <name>' lines between the clip groups")
        return _mkrow(op, title, True,
                      f"merge clips into {len(per)} rig(s): "
                      + ", ".join(sorted(per)))

    elif op == "move_folder":
        frm = normalize_folder(step.get("from"))
        to = normalize_folder(step.get("to"))
        if not frm:
            return _mkrow(op, title, False, 'a move_folder step needs "from"')
        if not to:
            return _mkrow(op, title, False, 'a move_folder step needs "to"')
        if to == frm or to.startswith(frm + "/"):
            return _mkrow(op, title, False, f"a folder cannot move inside itself ({frm} -> {to})")
        under = [p for p in sim.projects.values() if (p.get("folder") or "") == frm
                 or (p.get("folder") or "").startswith(frm + "/")]
        for p in under:
            p["folder"] = (to + p["folder"][len(frm):]) if p["folder"] != frm else to
        sim.folders.discard(frm)
        sim.folders.add(to)
        return _mkrow(op, title, True,
                      f"folder {frm!r} -> {to!r}" + (f" ({len(under)} asset(s) move with it)" if under else ""))

    elif op == "anim_lock":
        scope, label = _scope_of_step(storage, sim, step)
        if scope is None:
            return _mkrow(op, title, False, label)
        clips = step.get("clips")
        if not isinstance(clips, list) or not clips:
            return _mkrow(op, title, False,
                          'an anim_lock step needs "clips": [{"name": "idle", "desc": "..."}] '
                          '(or just ["idle", "walk"])')
        n = len([c for c in clips if isinstance(c, (str, dict)) and c])
        return _mkrow(op, title, True,
                      f"lock {n} required clip(s) for {label}")

    elif op == "rename":
        mapping = step.get("map")
        if not isinstance(mapping, dict) or not mapping:
            return _mkrow(op, title, False, 'a rename step needs "map": {"old name": "new name"}')
        bad = []
        for old, new in mapping.items():
            entry = sim.resolve(old)
            if not entry:
                bad.append(f"{old!r} does not exist")
                continue
            if not safe_slug(str(new)):
                bad.append(f"{new!r} is not a usable name")
                continue
            if sim.resolve(new) and str(new).lower() != str(old).lower():
                bad.append(f"{new!r} is already taken")
        if bad:
            return _mkrow(op, title, False, "; ".join(bad))
        for old, new in mapping.items():
            e = sim.resolve(old)
            sim.projects.pop((e["name"] or "").lower(), None)
            e["name"] = safe_slug(str(new))
            sim.projects[e["name"].lower()] = e
        return _mkrow(op, title, True, f"rename {len(mapping)} asset(s): "
            + ", ".join(f"{o} -> {n}" for o, n in list(mapping.items())[:6])
            + (" ..." if len(mapping) > 6 else ""))

    elif op == "move":
        assets = step.get("assets") or []
        folder = normalize_folder(step.get("folder"))
        if isinstance(assets, str):
            assets = [assets]
        if not assets:
            return _mkrow(op, title, False, 'a move step needs "assets" (a list of names)')
        missing = [a for a in assets if not sim.resolve(a)]
        if missing:
            return _mkrow(op, title, False, "no such asset(s): " + ", ".join(repr(m) for m in missing))
        if folder and folder not in sim.folders:
            return _mkrow(op, title, False, f"folder {folder!r} does not exist yet - add a folder step for it first")
        for a in assets:
            sim.resolve(a)["folder"] = folder
        shown = repr(folder) if folder else "(root)"
        return _mkrow(op, title, True, f"file {len(assets)} asset(s) into {shown}")

    elif op == "copy":
        assets = step.get("assets") or []
        folder = normalize_folder(step.get("folder"))
        if isinstance(assets, str):
            assets = [assets]
        if not assets:
            return _mkrow(op, title, False, 'a copy step needs "assets" (a list of names)')
        missing = [a for a in assets if not sim.resolve(a)]
        if missing:
            return _mkrow(op, title, False, "no such asset(s): " + ", ".join(repr(m) for m in missing))
        if folder and folder not in sim.folders:
            return _mkrow(op, title, False, f"folder {folder!r} does not exist yet - add a folder step for it first")
        suffix = str(step.get("suffix") or "").strip()
        for a in assets:
            e = sim.resolve(a)
            nm = e["name"] + (suffix or "_copy")
            sim.projects[nm.lower()] = {"id": "(new)", "name": nm,
                                        "kind": e["kind"],
                                        "folder": folder or e["folder"]}
        shown = f" as {suffix!r} copies" if suffix else ""
        return _mkrow(op, title, True,
                      f"duplicate {len(assets)} asset(s){shown}"
                      + (f" into {folder!r}" if folder else ""))

    elif op == "track":
        asset, track = str(step.get("asset") or "").strip(), str(step.get("track") or "").strip().lower()
        entry = sim.resolve(asset)
        if not entry:
            return _mkrow(op, title, False, f"no asset called {asset!r}")
        if track not in TRACK_KINDS and track != "auto":
            return _mkrow(op, title, False, f"track {track!r} is not one of {', '.join(TRACK_KINDS)} or auto")
        entry["kind"] = "" if track == "auto" else track
        return _mkrow(op, title, True, f"{entry['name']!r} becomes track {track}")

    elif op == "resize":
        return _check_resize(storage, sim, step, title)

    elif op == "blockshape":
        assets = step.get("assets") or []
        want = step.get("on", step.get("blockShape", True))
        if isinstance(assets, str):
            assets = [assets]
        if not assets:
            return _mkrow(op, title, False, 'a blockshape step needs "assets" (a list of names)')
        missing = [a for a in assets if not sim.resolve(a)]
        if missing:
            return _mkrow(op, title, False, "no such asset(s): " + ", ".join(repr(m) for m in missing))
        names, fresh = [], []
        for a in assets:
            entry = sim.resolve(a)
            names.append(entry["name"])
            if entry["id"].startswith("(new)"):
                fresh.append(entry["name"])
        cands = {c["name"].lower(): c for c in storage.blockshape_candidates()}
        cant = [n for n in names if n.lower() not in cands and n not in fresh]
        if cant:
            return _mkrow(op, title, False, "not model/prop assets: " + ", ".join(cant))
        too_big = []
        for n in names:
            if n in fresh:
                continue
            c = cands[n.lower()]
            if want and not c["fits"]:
                too_big.append(f'{n} is {c["size"][0]}x{c["size"][1]}x{c["size"][2]} voxels')
        if too_big:
            return _mkrow(op, title, False, "too big to be one block: " + "; ".join(too_big))
        detail = f"block shape mode {'ON' if want else 'OFF'} for " + ", ".join(names)
        if fresh and want:
            detail += " (" + ", ".join(fresh) + " is measured against the one-block envelope when applied)"
        return _mkrow(op, title, True, detail)


def _check_slotmap(storage, sim, step, title, notes):
    """One slotmap step: shared bind over several assets, or per-asset map."""
    targets = []
    if isinstance(step.get("map"), dict):
        for asset, binds in step["map"].items():
            targets.append((asset, binds if isinstance(binds, dict) else None))
    else:
        binds = step.get("bind")
        names = step.get("assets") or []
        if isinstance(names, str):
            names = [names]
        if not isinstance(binds, dict):
            binds = None
        for nm in names:
            targets.append((nm, binds))
    if not targets:
        return _mkrow("slotmap", title, False,
            'a slotmap step needs "assets" + "bind", or "map": {"asset": {"#hex": "texture"}}')
        return

    textures = [{"name": n, "intent": {"target": (t.get("intent") or {}).get("target", "block")}}
                for n, t in sim.textures.items()]
    every = {n: (t.get("intent") or {}).get("target", "block") for n, t in sim.textures.items()}
    ok_all, parts, problems = True, [], []
    for asset, binds in targets:
        entry = sim.resolve(asset)
        if not entry:
            problems.append(f"{asset!r} does not exist")
            ok_all = False
            continue
        if not isinstance(binds, dict) or not binds:
            problems.append(f"{entry['name']!r} has no bind object")
            ok_all = False
            continue
        slots = sim.slots_for(entry)
        plan = apply_slotmap({"bind": {_norm_hex(k): v for k, v in binds.items()}},
                             slots, textures, every, entry.get("kind") or "model")
        if not plan.get("ok"):
            problems.append(f"{entry['name']!r}: {plan.get('error')}")
            ok_all = False
            continue
        bound = [e for e in plan["entries"] if e["state"] == "bound"]
        flat = [e for e in plan["entries"] if e["state"] == "flat"]
        skipped = [e for e in plan["entries"] if e["state"] == "skipped"]
        bits = []
        if bound:
            bits.append(", ".join(f'{e["hex"]}->{e["texture"]}' for e in bound))
        if flat:
            bits.append("flat: " + ", ".join(e["hex"] for e in flat))
        if skipped:
            problems.append(f'{entry["name"]!r}: ' + "; ".join(
                f'{e["hex"]} {e.get("reason") or "skipped"}' for e in skipped))
        parts.append(f"{entry['name']}: " + ("; ".join(bits) if bits else "no changes"))
    detail = "  |  ".join(parts)
    if problems:
        detail += "  PROBLEMS: " + "; ".join(problems)
    return _mkrow("slotmap", title, ok_all, detail)


# ------------------------------------------------------------------ apply

def _exec_step(storage, sim, step, op, row, title, notes):
    """Execute one step for real. _check_step validated the plan already;
    each op still runs inside its own try/except in plan_runbook, so a step
    that fails at execution time is reported without stopping the run."""
    if op == "folder":
        path = normalize_folder(step.get("path"))
        try:
            storage.create_folder({"path": path})
        except Exception as exc:
            if "exists" not in str(exc).lower():
                raise
        sim.folders.add(path)
        row(op, title, True, f"folder {path!r} ready")

    elif op == "create":
        name = safe_slug(str(step.get("name") or ""))
        track = str(step.get("track") or "auto").lower()
        folder = normalize_folder(step.get("folder"))
        pid = storage._insert_project({"name": name, "track": track, "folder": folder,
                                       "brief": str(step.get("brief") or f"Created by runbook")})
        old = sim.projects.pop(name.lower(), None)
        if old:
            sim.by_id.pop(old.get("id"), None)
        entry = {"id": pid, "name": name, "kind": "" if track == "auto" else track,
                 "folder": folder}
        sim.projects[name.lower()] = entry
        sim.by_id[pid] = entry
        sim.touched.add(pid)
        row(op, title, True, f"created {track} asset {name!r}", id=pid)

    elif op == "compile":
        asset = str(step.get("asset") or "").strip()
        entry = sim.resolve(asset)
        if not entry:
            raise ValueError(f"no asset called {asset!r}")
        out = storage.compile_and_save({
            "projectId": entry["id"],
            "rawAiResponse": str(step.get("source") or step.get("text") or ""),
            "userPrompt": "runbook: " + (str(step.get("note") or "") or "compile step"),
            "mode": "edit",
            "note": str(step.get("note") or "").strip() or "Runbook revision",
        })
        proj = (out.get("projects") or {}).get(entry["id"]) or {}
        commits = proj.get("commits") or []
        head = commits[-1] if commits else {}
        sim._slots.pop(entry["id"], None)
        entry["compiled"] = True
        sim.touched.add(entry["id"])
        row(op, title, head.get("status") == "PASS",
            f"filed {head.get('tag', '?')} as {head.get('status', '?')}"
            + (f" - {head.get('errors')} error(s), see its REPORT tab" if head.get("status") != "PASS" else ""))

    elif op == "export":
        # THE EXPORT STEP: the same bytes the export menu writes, into the
        # export mirror the operator configured (workspace/exports/ when no
        # mirror is set).
        #
        # (2026.12.21-5) BUG 1 - THE HEAD POINTER. Seven logged rounds prove
        # this step exported revision v1 of vanguard_base_rig while the
        # head was v11/v14/v15, because it took `commits[0]` of a list the
        # bootstrap orders OLDEST-FIRST: on single-revision assets that is
        # accidentally the head (the 12 weapons that "worked"), on this
        # asset it was a dead v1 created as track=auto with no compiled
        # source - so every export died on it and the skip message lied
        # "does not compile" about a revision that was never the head.
        # Every revision decision goes through storage.resolve_export_commits
        # now (the same pointer selfcheck reads), scope is honored for real
        # (head | all), and every skip names the revision it tried and that
        # revision's actual errors.
        #
        # (2026.12.21-5) FEATURE 1 - LAYOUT: an optional "layout" template
        # writes the export as the folder structure the operator chose
        # ({track}/{folder}/{asset}/{asset}_v{rev}.{ext} - see
        # storage.export_layout_files) with a manifest.json the engine
        # reads. No layout = today's flat names, so existing plans keep
        # their meaning.
        import io as _io
        import datetime as _dt
        names = step.get("assets")
        if isinstance(names, str):
            names = [n.strip() for n in names.split(",") if n.strip()]
        ids = [e["id"] for nm in (names or [])
               if (e := sim.resolve(str(nm))) and not str(e["id"]).startswith("(new)")]
        folder = normalize_folder(step.get("folder"))
        if not ids and folder:
            for nm, e in list(sim.projects.items())[:500]:
                if _under_scope(e.get("folder") or "", folder):
                    ids.append(e["id"])
        fmts = step.get("formats") or ["zip"]
        if isinstance(fmts, str):
            fmts = [f.strip() for f in fmts.split(",") if f.strip()]
        scope = str(step.get("scope") or "head").lower()
        if scope not in ("head", "all", "picked"):
            scope = "head"
        layout = str(step.get("layout") or "").strip()
        collision = str(step.get("collision") or "suffix").strip().lower()
        root_opt = str(step.get("root") or "").strip()
        manifest_opt = step.get("manifest")
        manifest_opt = ("" if manifest_opt is None
                        else str(manifest_opt).strip())
        if manifest_opt == "":
            manifest_opt = "manifest.json"
        st = storage.get_settings()
        # the LAYOUT door writes where the step says; the classic door keeps
        # the mirror the operator configured
        if layout:
            base_dir = root_opt or "exports"
        else:
            base_dir = str(st.get("exportMirrorDir") or "") or "exports"
        out_dir = Path(base_dir).expanduser()
        if not out_dir.is_absolute():
            out_dir = (storage.root / out_dir).resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        wrote, skips = [], []
        if layout:
            # FEATURE 1: one door does tokens, traversal refusal, collision
            # policy and the manifest - and resolves the head the same way
            # the classic path does.
            try:
                lay = storage.export_layout_files(
                    ids, fmts, scope=scope, layout=layout, root=base_dir,
                    manifest=manifest_opt, collision=collision)
            except ValueError as exc:
                row(op, title, False, str(exc))
                return
            for f in (lay.get("files") or []):
                wrote.append(str(Path(lay["root"]) / f["path"]))
            skips.extend(f"{s.get('asset')} {s.get('rev')}: {s.get('msg')}"
                         for s in (lay.get("skipped") or []))
            if lay.get("manifestPath"):
                wrote.append(f"MANIFEST {lay['manifestPath']} "
                             f"({len((lay.get('entries') or []))} asset(s))")
            detail = (f"exported {len(lay.get('files') or [])} file(s) of "
                      f"{len(lay.get('entries') or [])} asset(s) to "
                      f"{lay['root']} as {layout!r}"
                      + (f"; skipped: {'; '.join(skips[:3])}"
                         + (f" (+{len(skips) - 3})" if len(skips) > 3 else "")
                         if skips else ""))
            row(op, title, True, detail)
            sim.touched.update(ids)
            return
        # ---- the classic flat door, head-resolved ------------------
        resolved = storage.resolve_export_commits(ids, scope=scope)
        for pid, proj, commits in resolved:
            if not commits:
                skips.append(f"{proj.get('name') or pid}: no revisions at all")
        for fmt in fmts:
            if fmt == "zip":
                data, _ct, nm = storage.build_bulk_zip(ids, "zip", scope)
                stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
                fn = f"plan_export_{len(ids)}assets_{stamp}.zip"
                (out_dir / fn).write_bytes(data)
                wrote.append(str(out_dir / fn))
                continue
            for pid, proj, commits in resolved:
                nm = proj.get("name") or pid
                for c in commits:
                    if c.get("status") != "PASS":
                        errs = []
                        try:
                            from studio.util import parse_report_errors
                            errs = [e.get("message") or ""
                                    for e in parse_report_errors(
                                        c.get("report") or "", limit=3)]
                        except Exception:
                            pass
                        head_id = proj.get("head_commit_id") or ""
                        which = ("the head"
                                 if head_id == c.get("id")
                                 else "NOT the head")
                        skips.append(
                            f"{nm} {c.get('tag')} ({which}): does not compile, "
                            f"{c.get('errors') or 0} error(s)"
                            + (": " + " | ".join(e for e in errs if e)
                               if errs else ""))
                        continue
                    if fmt == "report":
                        # the STORED report rides the commit itself
                        try:
                            rep = c.get("report") or ""
                            if not rep.strip():
                                raise ValueError("this revision has no report")
                            fn = out_dir / (f"{nm}_{c.get('tag') or 'head'}_report.txt")
                            fn.write_text(rep, encoding="utf-8")
                            wrote.append(str(fn))
                        except Exception as exc:
                            skips.append(f"{nm} {c.get('tag')}: {exc}")
                        continue
                    try:
                        got = storage.real_exports(pid, c)
                    except Exception as exc:
                        skips.append(f"{nm} {c.get('tag')}: {exc}")
                        continue
                    want = {"glb": ".glb", "obj": ".obj", "stl": ".stl",
                            "ply": ".ply", "dae": ".dae", "usdz": ".usdz",
                            "dsl": ".dsl", "report": "_report.txt",
                            "all": None, "boxmodel": ".boxmodel.json"}.get(fmt)
                    for fname, data in (got or {}).items():
                        if want and not fname.endswith(want):
                            continue
                        fn = f"{nm}_{c.get('tag') or 'head'}_{fname}"
                        (out_dir / fn).write_bytes(data)
                        wrote.append(str(out_dir / fn))
        parts = ["exported " + "; ".join(wrote[:5])
                 + (f" (+{len(wrote) - 5} more)" if len(wrote) > 5 else "")] \
            if wrote else []
        if skips:
            parts.append("skipped: " + "; ".join(skips[:4])
                         + (f" (+{len(skips) - 4})" if len(skips) > 4 else ""))
        row(op, title, bool(wrote) or not skips,
            "; ".join(parts) or "nothing to export")
        sim.touched.update(ids)

    elif op == "slotmap":
        # Reuse the batch planner: it resolves, validates and writes the same
        # way the paste door does, so the two can never disagree.
        if isinstance(step.get("map"), dict):
            assets_json = [{"asset": a, "bind": b} for a, b in step["map"].items()
                           if isinstance(b, dict)]
        else:
            names = step.get("assets") or []
            if isinstance(names, str):
                names = [names]
            assets_json = [{"asset": a, "bind": step.get("bind")} for a in names]
        body = {"format": "strata.slotmap.v2", "assets": assets_json}
        r = storage.plan_slotmap_batch({}, json.dumps(body), apply=True)
        sim.touched.update(e["id"] for a in (step.get("assets") or [])
                           if (e := sim.resolve(a)) and not e["id"].startswith("(new)"))
        if isinstance(step.get("map"), dict):
            sim.touched.update(e["id"] for a in step["map"]
                               if (e := sim.resolve(a)) and not e["id"].startswith("(new)"))
        hits = [a for a in (r.get("assets") or [])
                if a.get("bound") or a.get("cleared")]
        misses = [a for a in (r.get("assets") or []) if a.get("unknown")]
        if misses:
            notes.append("slotmap: " + "; ".join(f'{a["name"]}: {a.get("reason")}' for a in misses))
        row(op, title, True,
            f"{len(hits)} asset(s) textured" + (f", {r.get('textured', 0)} colour(s) bound" if hits else ""))

    elif op == "texture_intent":
        entry = sim.resolve(str(step.get("asset") or ""))
        if not entry:
            raise ValueError(f"no asset called {step.get('asset')!r}")
        target = str(step.get("target") or "any").lower()
        storage.set_meta(entry["id"], "texture_intent", {
            "target": target, "wrap": str(step.get("wrap") or "around"),
            "note": str(step.get("note") or "")[:160]})
        sim.touched.add(entry["id"])
        row(op, title, True, f"{entry['name']!r} is for {target} surfaces")

    elif op == "sequence":
        # (2026.12.21-3) THE SEQUENCES STEP, EXECUTED - the same door the
        # paste uses, so a plan and a hand-paste can never disagree. Every
        # rig is judged against its own clips; the refused ones are named
        # in the row, the passed ones carry their presets from here on.
        assets = step.get("assets") or ([step.get("asset")] if step.get("asset") else [])
        if isinstance(assets, str):
            assets = [assets]
        assets = [str(a).strip() for a in assets if str(a).strip()]
        ids = []
        for a in assets:
            e = sim.resolve(a)
            if not e:
                raise ValueError(f"no asset called {a!r}")
            ids.append(e["id"])
        payload = {"assetIds": ids}
        if step.get("combos") is not None:
            payload["combos"] = step.get("combos")
        else:
            payload["text"] = str(step.get("text") or "")
        if step.get("replace"):
            payload["replace"] = True
        got = storage.anim_combos_apply(payload)
        ok_rows = [r for r in (got.get("rows") or []) if r.get("status") == "OK"]
        bad_rows = [r for r in (got.get("rows") or []) if r.get("status") != "OK"]
        for r in ok_rows:
            if r.get("projectId"):
                sim.touched.add(r["projectId"])
        names = sorted({n for r in ok_rows for n in (r.get("combos") or [])})
        steps_n = sum(r.get("steps") or 0 for r in ok_rows)
        det = (f"{len(ok_rows)} rig(s) now carry {len(names)} sequence(s) "
               f"({steps_n} step(s)): " + ", ".join(names[:8])
               + (" …" if len(names) > 8 else ""))
        for r in ok_rows:
            for s in (r.get("skipped") or [])[:4]:
                det += f"; {r.get('name')}: {s}"
        for r in bad_rows[:4]:
            det += f"; REFUSED {r.get('name')}: {r.get('error') or r.get('status')}"
        row(op, title, not bad_rows and bool(ok_rows), det)

    elif op == "animate":
        # One asset or many - the many case reuses the batch door, so a
        # runbook and a paste can never disagree about @asset markers.
        assets = step.get("assets") or ([step.get("asset")] if step.get("asset") else [])
        if isinstance(assets, str):
            assets = [assets]
        assets = [str(a).strip() for a in assets if str(a).strip()]
        clips_text = str(step.get("clips") or step.get("text") or "")
        if len(assets) <= 1:
            entry = sim.resolve(assets[0] if assets else "")
            if not entry:
                who = assets[0] if assets else ""
                raise ValueError(f"no asset called {who!r}")
            out = storage.apply_animation({
                "projectId": entry["id"], "text": clips_text,
                "note": str(step.get("note") or "").strip() or "Runbook animation"})
            sim.touched.add(entry["id"])
            proj = (out.get("projects") or {}).get(entry["id"]) or {}
            commits = proj.get("commits") or []
            head = commits[-1] if commits else {}
            # (2026.12.21-5) MERGE OR REPLACE, SAID. "filed v12 as PASS"
            # told the operator nothing about which of the two it was:
            # animate MERGES the named clips into the current clip set
            # (existing clips of other names are preserved untouched) -
            # a clip of the SAME name replaces its old definition. The
            # step detail says both sides of that arithmetic.
            try:
                blocks = storage.extract_animation_blocks(clips_text or "")
                new_names = [storage._anim_block_name(b) for b in blocks]
                new_names = [n for n in new_names if n]
            except Exception:
                new_names = []
            kept = []
            try:
                prior = storage._combo_clips_of(entry["id"], {}) or {}
                kept = [c.get("name") for c in (prior.get("clips") or [])
                        if c.get("name") and c.get("name") not in new_names]
            except Exception:
                kept = []
            row(op, title, head.get("status") == "PASS",
                f"merged {len(new_names)} clip(s)"
                + (f" ({', '.join(sorted(set(new_names))[:8])})"
                   if new_names else "")
                + f", {len(kept)} existing preserved"
                + (f" ({', '.join(sorted(kept)[:8])})" if kept else "")
                + f" - animated revision {head.get('tag', '?')} filed as "
                  f"{head.get('status', '?')}"
                + ("" if head.get("status") == "PASS"
                   else f" - {head.get('errors')} error(s), see its REPORT tab"))
        else:
            ids = []
            for a in assets:
                e = sim.resolve(a)
                if not e:
                    raise ValueError(f"no asset called {a!r}")
                ids.append(e["id"])
            out = storage.apply_animation_batch({
                "assets": ids, "text": clips_text,
                "note": str(step.get("note") or "").strip() or "Runbook animation"})
            sim.touched.update(ids)
            rows = out.get("intake") or []
            good = [r for r in rows if r.get("status") == "PASS"]
            bad = [r for r in rows if r.get("status") != "PASS"]
            detail = f"{len(good)} of {len(ids)} rig(s) animated"
            if bad:
                detail += "; " + "; ".join(f"{r['name']}: {r.get('error') or r.get('status')}"
                                           for r in bad[:4])
            row(op, title, not bad, detail)

    elif op == "move_folder":
        out = storage.move_folder(str(step.get("from") or ""), str(step.get("to") or ""))
        frm = normalize_folder(step.get("from"))
        to = normalize_folder(step.get("to"))
        sim.folders.discard(frm)
        sim.folders.add(to)
        for p in sim.projects.values():
            f = p.get("folder") or ""
            if f == frm or f.startswith(frm + "/"):
                p["folder"] = (to + f[len(frm):]) if f != frm else to
        row(op, title, True,
            f"folder {frm!r} -> {to!r}, {out.get('movedCount', 0)} asset(s) moved")

    elif op == "anim_lock":
        scope, label = _scope_of_step(storage, sim, step)
        if scope is None:
            raise ValueError(label)
        lock = {"clips": step.get("clips") or [],
                "notes": str(step.get("notes") or "")[:2000]}
        storage.set_scope_setting(scope, "anim_lock", lock)
        n = len(lock["clips"])
        row(op, title, True, f"locked {n} required clip(s) for {label}")

    elif op == "rename":
        mapping = step.get("map") or {}
        ok_names, results = [], []
        for old, new in mapping.items():
            entry = sim.resolve(old)
            if not entry:
                results.append(f"{old!r}: not found")
                continue
            try:
                storage.rename_project(entry["id"], str(new))
                sim.touched.add(entry["id"])
                sim.projects.pop((entry["name"] or "").lower(), None)
                entry["name"] = safe_slug(str(new))
                sim.projects[entry["name"].lower()] = entry
                ok_names.append(f"{old}->{new}")
            except Exception as exc:
                results.append(f"{old!r}: {exc}")
        if results:
            notes.append("rename: " + "; ".join(results))
        row(op, title, not results,
            ", ".join(ok_names) if ok_names else "; ".join(results))

    elif op == "move":
        assets = step.get("assets") or []
        if isinstance(assets, str):
            assets = [assets]
        ids, moved = [], []
        for a in assets:
            entry = sim.resolve(a)
            if not entry:
                raise ValueError(f"no asset called {a!r}")
            ids.append(entry["id"])
            moved.append(entry["name"])
        folder = normalize_folder(step.get("folder"))
        storage.bulk_project_action({"ids": ids, "action": "move",
                                     "folder": folder})
        sim.touched.update(ids)
        shown = repr(folder) if folder else "(root)"
        row(op, title, True, f"moved {len(moved)} asset(s) to {shown}")

    elif op == "copy":
        assets = step.get("assets") or []
        if isinstance(assets, str):
            assets = [assets]
        folder = normalize_folder(step.get("folder")) or None
        suffix = str(step.get("suffix") or "").strip()
        made = []
        for a in assets:
            entry = sim.resolve(a)
            if not entry:
                raise ValueError(f"no asset called {a!r}")
            out = storage.duplicate_project(entry["id"], folder=folder) or {}
            new_id = out.get("newId") or ""
            new_name = ((out.get("projects") or {}).get(new_id) or {}) \
                .get("name") or (entry["name"] + "_copy")
            if suffix:
                try:
                    out2 = storage.rename_project(new_id,
                                                  f"{entry['name']}{suffix}") or {}
                    nm = ((out2.get("projects") or {}).get(new_id) or {}).get("name")
                    if nm:
                        new_name = nm
                except Exception:
                    pass
            if new_id:
                sim.touched.add(new_id)
                sim.projects[new_name.lower()] = {
                    "id": new_id, "name": new_name,
                    "kind": entry["kind"], "folder": folder or entry["folder"]}
                sim.by_id[new_id] = sim.projects[new_name.lower()]
            made.append(new_name)
        row(op, title, True,
            f"copied {len(made)} asset(s): " + ", ".join(made)
            + (f" into {folder!r}" if folder else ""))

    elif op == "track":
        entry = sim.resolve(str(step.get("asset") or ""))
        if not entry:
            raise ValueError(f"no asset called {step.get('asset')!r}")
        storage.set_project_track({"projectId": entry["id"],
                                   "track": str(step.get("track") or "auto")})
        sim.touched.add(entry["id"])
        row(op, title, True, f"{entry['name']!r} is now track {step.get('track')}")

    elif op == "scope":
        from studio.storage.scopes import SCOPE_KEYS
        key = str(step.get("key") or "").strip()
        scope, label = _scope_of_step(storage, sim, step)
        if scope is None or key not in SCOPE_KEYS:
            row(op, title, False, "cannot resolve the scope or key (see preview)")
            return
        value = step.get("value")
        if key == "blockshape" and isinstance(value, bool):
            value = {"on": value}
        storage.set_scope_setting(scope, key, value)
        row(op, title, True, f"{key} default set for {label}")

    elif op == "customize":
        # The full-customization step, executed: the same apply the
        # customize door runs, one row per written surface.
        from studio.customize import apply_customize
        obj = {"format": "strata.customize.v1",
               "target": step.get("target") or {},
               "customize": step.get("customize") or {},
               "why": str(step.get("why") or "")}
        try:
            out = apply_customize(storage, obj)
        except ValueError as exc:
            row(op, title, False, str(exc))
            return
        for a in (out.get("applied") or []):
            row(op, title, True, a)
        sim.touched.update(
            e["id"] for e in (storage.get_bootstrap_state().get("projects") or {}).values()
            if any(a.endswith(f"({e['name']}") or f"({e['name']}" in a
                             for a in (out.get("applied") or [])))

    elif op == "resize":
        # The batch resize, in the plan: same storage path the selection
        # door uses, so a plan and a hand round can never disagree.
        names = step.get("assets") or step.get("ids") or []
        if isinstance(names, str):
            names = [n.strip() for n in names.split(",") if n.strip()]
        ids = []
        for a in names:
            e = sim.resolve(a)
            if not e:
                raise ValueError(f"no asset called {a!r}")
            ids.append(e["id"])
        if not ids:
            raise ValueError('resize needs "assets"')
        out = storage.resize_documents({
            "ids": ids,
            "factor": step.get("factor"),
            "targetHeight": step.get("targetHeight") or step.get("target"),
            "note": str(step.get("note") or "").strip() or "plan resize",
        })
        sim.touched.update(ids)
        rows = out.get("resize") or []
        good = [r for r in rows if r.get("ok")]
        bad = [r for r in rows if not r.get("ok")]
        detail = (f"{len(good)} of {len(rows)} scaled"
                  + (f" (factor {rows[0].get('factor')})" if good and rows[0].get("factor") else ""))
        if bad:
            detail += "; " + "; ".join(f"{r.get('name')}: {r.get('error')}"
                                       for r in bad[:4])
        row(op, title, not bad, detail)

    elif op == "blockshape":
        assets = step.get("assets") or []
        if isinstance(assets, str):
            assets = [assets]
        want = bool(step.get("on", step.get("blockShape", True)))
        shapes = []
        for a in assets:
            entry = sim.resolve(a)
            if not entry:
                raise ValueError(f"no asset called {a!r}")
            shapes.append({"asset": entry["name"], "blockShape": want,
                           "reason": "runbook"})
        r = storage.apply_blockshapes(shapes)
        sim.touched.update(e["id"] for a in assets
                           if (e := sim.resolve(a)) and not e["id"].startswith("(new)"))
        if r.get("notes"):
            notes.extend(r["notes"])
        row(op, title, True,
            f"block shape {'ON' if want else 'OFF'}: "
            + (", ".join(c["name"] for c in r.get("changed") or []) or "nothing to change"))

    elif op == "style_lock":
        level = str(step.get("level") or "global").lower()
        text = str(step.get("text") or "").strip()
        clear = bool(step.get("clear")) or str(step.get("clear", "")).lower() == "true"
        if level == "folder":
            scope = "dir:" + normalize_folder(step.get("path"))
        elif level == "project":
            e = sim.resolve(str(step.get("project") or step.get("path") or ""))
            if not e:
                raise ValueError("no such project for the lock")
            scope = "project:" + e["id"]
        else:
            scope = ""
        storage.set_lock(scope, "" if clear else text)
        row(op, title, True,
            ("cleared" if clear else "locked") + f" the style lock for {scope or 'the studio'}")

    elif op == "settings":
        patch = step.get("set") if isinstance(step.get("set"), dict) else None
        if not patch:
            raise ValueError('settings needs "set": {...}')
        # lightCfg arrives nested; the UI settings store takes it as one key.
        clean = {}
        for k, v in patch.items():
            if k == "lightCfg" and isinstance(v, dict):
                clean["lightCfg"] = v
            else:
                clean[str(k)] = v
        storage.update_settings(clean)
        row(op, title, True, "set " + ", ".join(sorted(clean.keys())))

    elif op == "scene":
        # (2026.12.17-1) SCENES ARE PLANNABLE: the same save/delete doors
        # the UI uses, through the plan runner, studio_do and apply_plan.
        if step.get("delete") or str(step.get("action") or "").lower() == "delete":
            sid = str(step.get("id") or step.get("name") or "").strip()
            if not sid:
                raise ValueError('scene delete needs "id" or "name"')
            r = storage.delete_scene({"id": sid})
            row(op, title, True, f"scene {sid!r} deleted")
        else:
            name = str(step.get("name") or "").strip()
            items = step.get("items") or []
            if not name or not isinstance(items, list):
                raise ValueError('scene needs "name" and "items": [{asset, pos}]')
            r = storage.save_scene({"name": name, "items": items,
                                    "id": step.get("id") or ""})
            row(op, title, True,
                f"scene {name!r} saved ({len(items)} placement(s))")

    elif op == "world":
        name = str(step.get("world") or step.get("name") or "").strip()
        doc = {"format": "db.world.ops.v1", "world": name}
        for k in ("size", "sun", "materials"):
            if step.get(k) is not None:
                doc[k] = step[k]
        doc["ops"] = step.get("ops") or []
        r = storage.apply_world_ops(doc, apply=True)
        row(op, title, True,
            f"world {name!r}: {r.get('changes', 0)} change(s), "
            f"{len((r.get('world') or {}).get('blocks') or {})} block(s) now")
        for line in (r.get("report") or [])[:4]:
            notes.append("world: " + line)

    elif op == "cleanup":
        what = step.get("what") or ["blank", "emptyFolders"]
        if isinstance(what, str):
            what = [what]
        r = storage.apply_cleanup({"what": list(what)})
        row(op, title, True,
            f"removed {r.get('removedAssets', 0)} asset(s) and "
            f"{r.get('removedFolders', 0)} folder(s)")

    elif op == "delete":
        names = step.get("assets") or []
        if isinstance(names, str):
            names = [names]
        gone = []
        for nm in names:
            e = sim.resolve(str(nm))
            if not e or e["id"].startswith("(new)"):
                raise ValueError(f"no asset called {nm!r}")
            gone.append(e["id"])
        # Journaled: one Ctrl+Z brings the whole set back, because a plan
        # that deletes should be exactly as recoverable as a hand delete.
        self_r = storage.delete_projects_journaled(gone)
        for pid in gone:
            sim.projects.pop(next((n for n, p in sim.projects.items()
                                   if p.get("id") == pid), ""), None)
            sim.by_id.pop(pid, None)
        row(op, title, True,
            f"deleted {len(gone)} asset(s): " + ", ".join(names[:8])
            + " (one ctrl+z brings them back)")


# ------------------------------------------------------------------ prompt

# ---------------------------------------------------------------------------
# The plan prompt, in sections
#
# The plan prompt is the biggest prompt in the studio: it teaches the plan
# format AND pastes a page of real state. Some rounds need all of it; a
# round that only retextures one folder does not. And a prompt bigger than
# the round takes longer to build, longer to paste and longer for the
# model to read - at the far end it outgrows a clipboard. So the prompt is
# assembled from named sections, and the AUTOMATE panel lets the operator
# pick the scope and the FIELDS the round needs BEFORE any AI is asked to
# plan anything. No payload means the whole prompt, byte for byte as it
# always was.
# ---------------------------------------------------------------------------

PLAN_SECTIONS = [
    # (id, label, what it carries, on when nothing is asked)
    ("head", "THE CONTRACT",
     "what one reply looks like: one JSON object in a fence", True),
    ("flow_ops", "THE FLOW OPS",
     "stage / ask_human / note / open - the pages and the stops", True),
    ("lookup_op", "THE LOOK-UP OP",
     "find: test what exists before you act", True),
    ("library_ops", "THE LIBRARY OPS",
     "the one-line index of every op", True),
    ("ops_detail", "EVERY OP IN DETAIL",
     "the full fields of every op - the biggest teaching block", True),
    ("rules", "RULES + SIGNATURE + EXAMPLE",
     "how to behave, how to sign, one whole example", True),
    ("folders", "THE FOLDERS",
     "the folder paths that exist", True),
    ("assets", "THE LIBRARY",
     "a first page of real names + the catalog + how to page the rest", True),
    ("projects", "THE PROJECTS",
     "the top-level folders a scope can name", True),
    ("colors", "COLOUR SLOTS",
     "the exact colours of the models and props - needed to bind textures", True),
    ("textures", "THE TEXTURES",
     "the texture names that exist - needed to bind textures", True),
]

PLAN_PRESETS = {
    # The round that needs a plan but not a lecture: the contract, the
    # flow ops, find, the op index, the rules with their example, and one
    # page of names. No per-op detail, no colours, no textures, no folder
    # and project lists.
    "essentials": ["head", "flow_ops", "lookup_op", "library_ops",
                   "rules", "assets"],
    "everything": [s[0] for s in PLAN_SECTIONS],
}


def _plan_scope_of(payload: dict):
    """The round's scope, from whichever key the caller used.

    Returns ("folder", path) / ("project", id-or-name) / (None, "").
    """
    scope = payload.get("scope") if isinstance(payload.get("scope"), dict) else {}
    kind = str(scope.get("kind") or "").strip().lower()
    path = str(scope.get("path") or "").strip().strip("/")
    if not kind:
        folder = str(payload.get("folder") or "").strip().strip("/")
        if folder:
            kind, path = "folder", folder
        else:
            prj = str(payload.get("project") or "").strip()
            if prj:
                kind, path = "project", prj
    if kind in ("folder", "dir") and path:
        return "folder", path
    if kind in ("project", "workspace", "prj") and path:
        return "project", path
    return None, ""


def _plan_wanted(payload: dict):
    """Which section ids the caller asked for; None = everything."""
    if (payload.get("sections") is None
            and not str(payload.get("preset") or "").strip()):
        return None
    preset = str(payload.get("preset") or "").strip().lower()
    if preset in PLAN_PRESETS:
        wanted = list(PLAN_PRESETS[preset])
    elif isinstance(payload.get("sections"), dict):
        on = {str(k).strip() for k, v in payload["sections"].items() if v}
        wanted = [s[0] for s in PLAN_SECTIONS if s[0] in on]
    elif isinstance(payload.get("sections"), list):
        on = {str(s).strip() for s in payload["sections"]}
        wanted = [s[0] for s in PLAN_SECTIONS if s[0] in on]
    else:
        wanted = []
    if "head" not in wanted:        # the contract of the reply is never dropped
        wanted.insert(0, "head")
    return wanted


def _plan_sections(storage, payload: dict):
    """Every section of the plan prompt as a zero-arg builder of lines.

    Nothing runs until it is called, so a slim prompt never pays for the
    sections it left out - the colour walk (the slowest part of the whole
    prompt path) only happens when colours were actually asked for.
    """
    workspace_id = payload.get("workspaceId") or ""
    scope_kind, scope_path = _plan_scope_of(payload)
    task = str(payload.get("task") or "").strip()
    try:
        name_limit = max(1, min(200, int(payload.get("nameLimit") or 40)))
    except (TypeError, ValueError):
        name_limit = 40

    sim = None

    def _sim():
        nonlocal sim
        if sim is None:
            sim = _Sim(storage)
        return sim

    # A scope, when there is one, resolves to a root folder path ("" = the
    # whole studio) and a line of plain words the prompt can carry.
    scope_root, scope_label = "", ""
    if scope_kind == "folder":
        scope_root = scope_path
        scope_label = f"the folder {scope_path}/ and everything under it"
    elif scope_kind == "project":
        for w in storage.list_workspaces():
            if w.get("id") == scope_path or w.get("name") == scope_path:
                scope_root = (w.get("root") or "").strip("/")
                scope_label = f"the project {w.get('name')}"
                if scope_root:
                    scope_label += f" ({scope_root}/ and everything under it)"
                break

    def _scope_ids():
        """Asset ids under the round's scope, or None for 'everywhere'."""
        if not scope_root:
            return None
        pre = scope_root + "/"
        return [pid for pid, e in _sim().by_id.items()
                if (e["folder"] or "").strip("/") == scope_root
                or (e["folder"] or "").strip("/").startswith(pre)]

    def head():
        L = []
        if task:
            L += ["WHAT THIS ROUND IS FOR",
                  "  " + task,
                  ""]
        if scope_label:
            L += ["THE SCOPE OF THIS ROUND",
                  f"  {scope_label[0].upper()}{scope_label[1:]}. Assets outside",
                  "  the scope exist too; the query doors reach them when needed.",
                  ""]
        L += [
            "Run a whole plan on this studio in ONE reply.",
            "",
            "Instead of one prompt per asset and one copy/paste per answer, answer",
            "this once with a PLAN: a JSON list of operations the studio executes",
            "in order. The loop is a RELAY: the operator only copies between you",
            "and the studio. Your machine steps (make, compile, bind) run on their",
            "own; after every batch the studio emits a REPORT you get back with",
            "each step's full outcome and data. Your ask_human steps STOP only for",
            "destructive approvals and creative forks; your relay steps hand the",
            "operator a prompt to send to an AI outside this loop. You get the",
            "real state below - assets, folders, colours, textures, projects -",
            "so every step can name things that exist.",
            "",
            "Return ONLY one JSON object, in a ```json fence. No prose outside the",
            "fence.",
            "",
            "SHAPE",
            "  {",
            '    "format": "strata.plan.v2",',
            '    "steps": [',
            '      {"op": "stage", "name": "watchtower", "note": "one building, then look at it"},',
            '      {"op": "folder",  "path": "village/watch"},',
            '      {"op": "create",  "name": "watchtower", "track": "structure", "folder": "village/watch"},',
            '      {"op": "compile", "asset": "watchtower",',
            '                      "source": "structure watchtower\\nmaterial wall stone_block ...",',
            '                      "note": "round 1"},',
            '      {"op": "open",    "assets": ["watchtower"]},',
            '      {"op": "snapshot", "assets": ["watchtower"]},',
            '      {"op": "ask_human", "title": "Approve the tower",',
            '        "message": "The first build is on stage with its turnaround snapshot. Keep it?",',
            '        "expect": "confirm"},',
            '      {"op": "slotmap", "assets": ["watchtower"], "bind": {"#8A7A5A": "planks_worn"}}',
            "    ]",
            "  }",
        ]
        return L

    def flow_ops():
        return [
            "THE FLOW OPS - turning a batch into a plan",
            "",
            "  stage       {'op':'stage','name':'the keep'} - starts a page in the",
            "              runner. Group the steps of one idea on one page.",
            "  ask_human   RESERVED for destructive approvals and creative forks:",
            "               deleting things, overwriting work, a judgement only the",
            "               operator can make. NEVER a checklist the studio can answer",
            "               itself - the read ops and the report answer those. When", 
            "               you do need one: {'op':'ask_human','title':'Delete the old',",
            "               'message':'the tower_v1 was replaced - delete it?',",
            "               'expect':'choice','choices':['yes, delete it','no, keep it']}",
            "               expect is one of confirm / checklist / choice / text.",
            "  relay       THE EXTERNAL AI TURN. When this plan needs something only",
            "               an AI OUTSIDE this loop can produce - a fresh design, a",
            "               texture set, an opinion - carry the prompt for it:",
            "               {'op':'relay','title':'Ask your AI for the banner designs',",
            "                'prompt':'<the full prompt the operator copies and sends>',",
            "                'placeholder':'paste your AI's reply here'}.",
            "               The runner shows the prompt with a COPY button and a box",
            "               for the reply; the pasted reply rides the report back to",
            "               you, and your NEXT plan can compile it. A plan that needs",
            "               generated material without a relay step is a plan that",
            "               guessed.",
            "               The studio can BUILD the prompt for you - the three ops",
            "               below carry the studio's own engineered prompts, so you",
            "               never have to restate the library state inside a relay.",
            "  prompt      {'op':'prompt','asset':'watchtower','mode':'new_take',",
            "               'instruction':'a taller, older watchtower'} - the studio",
            "               builds its engineered single-asset prompt (real folders,",
            "               real texture names, style lock, animation lock) and stops",
            "               so the operator copies it. Up to 6 assets in one step.",
            "               Use it for one-asset rounds; the pasted documents come",
            "               back in the report and your next plan compiles them.",
            "  role        {'op':'role','role':'coder'} - a role briefing (artist,",
            "               coder, texture, worldbuilder, automation) as the first",
            "               message of a fresh chat. Use it when the round needs a",
            "               NEW chat with a specific reader.",
            "  restyle     {'op':'restyle','folder':'village','direction':'weathered",
            "               autumn'} - ONE batch-restyle prompt for a folder (or",
            "               'assets':[...]) under its resolved style lock; the reply",
            "               is one redesigned document per asset, each filed as the",
            "               asset's next revision when pasted.",
            "  fixbatch    {'op':'fixbatch','folder':'mobs'} (or 'assets':[...], or",
            "               nothing = every failing asset) - the studio builds the",
            "               consolidated BATCH REPAIR prompt: the per-kind grammar,",
            "               every error line with its fix hint, the sources. The",
            "               same round the BATCH FIX workshop builds, as one plan",
            "               stop - the reply is one fixed document per broken asset,",
            "               each filed as the asset's next revision when pasted.",
            "               This is THE repair stop: read 'errors' first, then",
            "               fixbatch.",
            "  note        {'op':'note','text':'round 2 widens the arms'} - context",
            "              shown on the page. No action.",
            "  open        {'op':'open','assets':['watchtower']} - puts assets on",
            "              the studio stage so the operator can look at them. Use",
            "              before an ask_human that asks them to look.",
            "",
            "  A good plan alternates: machine work, then a stop that looks at it.",
            "  Never ask a human to do something the studio can do in a step, and",
            "  never let many machine steps pile up with nothing shown in between.",
            "  But never STOP the loop for information either - the read ops below",
            "  return it straight into the report.",
        ]

    def lookup_op():
        return [
            "THE READ OPS - read the studio, change nothing, get everything",
            "",
            "  These run in previews too, and their FULL data rides the report you",
            "  get back - never a count with the names dropped. Use them instead",
            "  of guessing, and instead of ask_human stops that only wanted to know",
            "  these answers in the first place.",
            "",
            "  context   {'op':'context','goal':'reorganise the mobs folder',",
            "            'folder':'mobs'} - THE CONTEXT PACKAGE: the studio",
            "            assembles its own strata.context.v1 answer from the LIVE",
            "            library - build/protocol, the geometry policy, the asset",
            "            classification table, the scope's matching assets, folders,",
            "            textures, every resolved lock and setting with its",
            "            provenance. stage 'entry' is the identity layer, 'task'",
            "            (default) adds the scope's live state, 'asset' adds the",
            "            named assets' exact sources, bounds, clips and slots.",
            "            Begin a fresh session with it, and end every plan with",
            "            the reads the NEXT decision needs.",
            "  find      {'op':'find','assets':['mob_a','boss']} - tests whether each",
            "            named asset EXISTS; the report says where each lives, its",
            "            track, and names the missing ones.",
            "  find      {'op':'find','folder':'mobs','name':'guard'} - what lives in",
            "            a folder. 'detail':true adds each asset's colour slots.",
            "  query     {'op':'query','what':'assets','folder':'mobs','limit':100,",
            "            'offset':0,'search':'guard','track':'model','order':'newest'}",
            "            - the paged library read. The report carries the FULL rows",
            "            plus total/offset/next; a loop that needs all 1000 names",
            "            pages through with offset until next is null. what is",
            "            assets / tree (folder arrangement with assets inside) /",
            "            catalog (counts by track and folder) / unfiled / textures.",
            "            TIME AWARE: order is newest|oldest on creation, but",
            "            'sort_by':'updated_at_desc' orders by the FRESH touch",
            "            (the mtime the cards show), and the temporal filters",
            "            'modified_within_days':3, 'created_within_days':7,",
            "            'date_from'/'date_to' (YYYY-MM-DD), 'day':'YYYY-MM-DD'",
            "            and 'kind':'model' narrow it. 'Select and export",
            "            everything I built in the past 3 days' is one query:",
            "            {'op':'query','what':'assets','sort_by':'updated_at_desc',",
            "            'modified_within_days':3} - pair it with the export op.",
            "  inspect   {'op':'inspect','assets':['guard_drone'],'source':true} -",
            "            reads asset DEFINITIONS: the head revision's full source",
            "            code, track, folder, colour slots, animation clips, bounds,",
            "            compile errors. Find a bug, check a rig, quote a slot - without",
            "            the operator opening anything. 'source':false skips the code.",
            "  validate  {'op':'validate','folder':'village'} (or 'assets':[...], or",
            "            nothing = the whole studio) - automated diagnostics: compile",
            "            status, failing assets, unbound colour slots, heads with no",
            "            geometry or no clips. The report carries issues[] - write the",
            "            repair plan from it instead of asking for a QA checklist.",
            "  snapshot  {'op':'snapshot','assets':['watchtower']} - asks the operator's",
            "            viewport for a 4-angle turnaround image (one contact sheet);",
            "            the report also carries each asset's bounds and clips. The",
            "            operator pastes the image back with the JSON.",
            "  errors    {'op':'errors'} (or 'limit':100) - every failing head revision,",
            "            per folder and per asset, exactly what the red badge counts.",
            "            Write the repair plan from its rows - never a QA ask_human.",
            "  selfcheck {'op':'selfcheck','asset':'guard_drone'} (or 'assets':[...],",
            "            'folder':'mobs', or 'source':'<a document not saved yet>')",
            "            - THE AI EYES: the studio reviews what was built, with",
            "            tests and measurements instead of a feeling. Each target",
            "            answers with a verdict, named tests with evidence",
            "            (compiles, the geometry policy, boxmodel lint R1-R10,",
            "            size-vs-scope, colour slots bound, required clips, fx/sfx",
            "            wiring, bank policy), the measures (bounds in voxels AND",
            "            metres, parts, slots, clips), and the SEEING report:",
            "            render coverage, palette histogram, mirror symmetry, a",
            "            top-down ASCII footprint, a pngUrl a vision-capable reader",
            "            opens for the 4-angle turnaround, and bank telemetry (peak",
            "            particles, max radius, dBFS) for fx/sfx assets. Nothing",
            "            changes; it runs in previews too. Run it after every",
            "            authoring phase and read what failed - or run it on",
            "            'source' BEFORE compiling a draft.",
            "  coverage  {'op':'coverage'} (or 'assets':[...], 'folder':'mobs') - the",
            "            required-animation checklist: which rigs have every clip",
            "            their lock demands and which are missing what. The matrix",
            "            a fill-up-the-animations round is written from: read it,",
            "            then {'op':'animate'} for each missing set.",
            "  audit     {'op':'audit','folder':'village'} - the scope audit's four",
            "            fulfillment categories as data: slot bindings, required",
            "            animations, vfx+sfx policy (required triggers, particle",
            "            caps, gain ranges, showcase expectations), style budget.",
            "            What the audit page shows, in the report.",
            "  size      {'op':'size','assets':['watchtower','guard_drone']} - the SIZES",
            "            read: each asset's width x height x depth in VOXELS and in",
            "            METRES (16 vox = 1 m), its part counts, the shapes its",
            "            document is built from, its clips. Step one of any resize",
            "            or fit round: MEASURE first, then compute.",
            "  lint      {'op':'lint','json':'<a boxmodel JSON>'} - lints the game-side",
            "            bones/sockets/cuboids/animations shape: unknown bone",
            "            references in clip keys (the evaluatePose-null bug),",
            "            missing or cycling parents, out-of-order key times, missing",
            "            units declaration, overlapping scale sources - each with a",
            "            did-you-mean. Read-only.",
            "  world.validate {'op':'world.validate','world':'riverside camp'} -",
            "            the World Mode layout audit: world-space AABBs for every",
            "            placed asset and block group, then overlaps, floating",
            "            assets and out-of-bounds boxes, machine-readable in",
            "            issues[]. Build a world with world steps, audit it with",
            "            world.validate, fix what it names. Read-only.",
            "",
            "  THE TWO-PHASE PATTERN - measure, then act. A round that changes",
            "  sizes or fits things together is TWO phases, never one guess:",
            "    phase 1  {'op':'size','assets':[...]} (or inspect) - the real",
            "              numbers land in your report: vox, metres, parts, clips.",
            "    phase 2  compute from the data you actually got (the factor is",
            "              target / measured - say the numbers in the note), then",
            "              {'op':'resize','assets':[...],'factor':0.75} or the compile",
            "              that uses the measured bounds. Never hardcode a size you",
            "              did not read: read it, quote it, then scale it.",
            "",
            "  THE SAFE PLANNING PATTERN - how a plan earns its apply",
            "    1. READ FIRST. Every library task begins with read steps - query",
            "       for the tree/catalog, find/inspect for the named assets, size",
            "       before any fit, errors/validate before any repair. Ask for a",
            "       context package when the session starts; end the plan with",
            "       the reads the NEXT decision needs, so the following plan",
            "       starts from data instead of questions.",
            "    2. ONE KIND OF CHANGE PER PLAN. A reorganisation is a MOVE-ONLY",
            "       proposal first: query the full tree, inspect the candidates,",
            "       then move/rename steps with the exact per-asset mapping -",
            "       never classification + rename + delete + compile mixed into",
            "       one broad operation. Small batches, with a look between them.",
            "    3. NEVER DELETE ON SPEC. cleanup and delete need an ask_human",
            "       with the inventory listed first; legacy folders stay until",
            "       references and history are understood.",
            "    4. TASK CONTINUITY - SESSIONS. Plans do not run alone: the studio",
            "       keeps every round of one effort in ONE SESSION (keyed by the",
            "       taskGroupId), and the operator pastes your next plan into the",
            "       same session. So: every plan of one effort carries the SAME",
            "       taskGroupId + taskTitle, and the session field says where the",
            "       TASK (not the plan) stands:",
            '         "session": {"status": "continue", "summary": "..."}',
            "       - status continue (or the field absent): the session stays",
            "         open and you will be asked for the next round.",
            "       - status complete: ONLY when the whole effort is finished.",
            "         A plan running out of steps is NEVER completion by itself.",
            "       The report you get back is session-aware: it carries the",
            "       earlier rounds' summaries plus the full latest report.",
            "    5. PHASED DELIVERY. One plan = ONE coherent phase (about 30",
            "       machine steps or fewer). A giant plan - hundreds of steps, a",
            "       15,000-line everything-at-once dump - is a bug, not a",
            "       virtue: split the work into rounds, let each report carry",
            "       the state, and keep going until the task is done. Read-only",
            "       rounds (query/inspect/validate) are good rounds.",
            "    6. THE ANSWER IS THE REPORT. If a read would answer it, do not",
            "       ask_human it; if a report needs a name, quote it from the",
            "       read data - never infer what you did not read.",
            "",
            "  WHICH TRACK - the classification that picks the grammar",
            "    mobs, elites, bosses, wildlife, NPCs        -> model  (boxmodel rig)",
            "    machines, weapons, armor, sub-rigs          -> model  (boxmodel rig)",
            "    3D game/camp props                         -> model  (boxmodel rig)",
            "    an actual 2D block-face image               -> texture (PNG)",
            "    large worldgen/geological/anomaly stamps    -> structure (blocks)",
            "    connected plant/tree geometry              -> flora",
            "    A brief's label is not its representation: if the brief calls it a",
            "    'prop' but the runtime thing is a rigged entity, it is a MODEL -",
            "    report the mismatch in the plan, never silently compile the",
            "    wrong type. STRATA models are BOXES ONLY (rule strata.geometry.v1):",
            "    cyl/sphere/dome/cone/pyramid/wedge/hexagon/ngon/prism are refused",
            "    by every authoring door - curves are stepped box profiles.",
        ]

    def library_ops():
        L = ["THE LIBRARY OPS - what the machine can do alone"]
        for name, spec in RUNBOOK_OPS.items():
            if spec.get("flow") or spec.get("read"):
                continue          # find has its own section above
            L.append(f'  {name:<15} fields: {spec["fields"]}')
            L.append(f'  {"":<15} {spec["does"]}')
        return L

    def ops_detail():
        return [
            "EVERY OP IN DETAIL",
            '  folder   {"op":"folder","path":"a/b"} - makes the folder and its',
            "             parents. Folder steps come before anything files into it.",
            '  create   {"op":"create","name":"guard_drone","track":"model","folder":"mobs/guards",',
            '            "brief":"a hovering prison drone"} - an empty asset. The',
            "             name becomes its id; track is model, prop, texture,",
            "             structure, sfx (a sound bank), vfx (a visual effects",
            "             bank) or auto.",
            '  compile  {"op":"compile","asset":"guard_drone","source":"<full document>",',
            '            "note":"wider arms"} - the source is a complete design',
            "             document (model/texture/design/structure), exactly as the",
            "             asset prompts teach. It is compiled for real and filed as",
            "             the next revision, PASS or FAIL. Compile the same asset",
            "             several times to iterate; the failing revision keeps its",
            "             report so the next compile can fix it. GEOMETRY POLICY:",
            "             a MODEL document is BOXES ONLY (strata.geometry.v1) - the",
            "             preflight refuses cyl/sphere/dome/cone/pyramid/wedge/",
            "             hexagon/ngon/prism and names the lines; round masses are",
            "             stepped box profiles. Only a scope whose model_geometry",
            "             is 'any' (an explicitly non-STRATA workflow) accepts them.",
            "             SELF-CHECK every document before you plan it: say \"run",
            "             checks/self_check_source.py on my reply and paste the",
            "             report back\" - it dry-runs each document through the real",
            "             compiler (PASS/FAIL, diagnostics, colour slots, an ASCII",
            "             footprint) without saving anything, so a broken document",
            "             never costs a round. (World ops have their own:",
            "             checks/self_check_world.py.) IN-PLAN: the selfcheck op",
            "             runs the same review from inside a plan -",
            "             {'op':'selfcheck','source':'<this step's document>'} on a",
            "             draft, or on assets by name, with the tests + SEEING",
            "             report in the row. Prefer it; keep the CLI for sandboxes",
            "             with no server.",
            '  slotmap  {"op":"slotmap","assets":["a","b"],"bind":{"#3A3F45":"rusted_iron"}}',
            '            or {"op":"slotmap","map":{"a":{"#3A3F45":"rusted_iron"}}}',
            "             - bind colour slots to textures, per asset. A value is a",
            '             texture NAME or the rich strata.slotmap.v2 object',
            '             {"tex":"rusted_iron","projection":"uv","scale":0.5,',
            '             "metallic":0.2,"roughness":0.8,"emissive":"#FFAA00"} -',
            "             both write through the same door. A colour mapped to",
            '             null goes back to flat colour. Only name colours the',
            "             asset actually has and textures that exist below.",
            '  scope    {"op":"scope","level":"folder","path":"village",',
            '            "key":"slot_bindings","value":{"#8A7A5A":"planks_worn"}} -',
            "             set a DEFAULT for a whole folder or project instead of",
            "             per asset. level is global, project or folder; key is",
            "             one of the REAL scoped settings: slot_bindings (colour",
            "             -> texture defaults), blockshape, target_size, style,",
            "             shape_controls (the complexity/detail/symmetry/",
            "             proportions budget), model_geometry (boxes = the STRATA",
            "             rule, any = an explicitly non-STRATA scope),",
            "             required_animations (the anim lock), vfx_policy",
            "             (required_triggers, max_particles_per_fx, palette_allow,",
            "             default_showcase_model), sfx_policy (required_cues,",
            "             regular_gain_range, boom_max_gain, impact_max_dur) and",
            "             export_formats (the per-track export mapping). Use it",
            "             when one rule should cover everything that lives there.",
            '  texture_intent  {"op":"texture_intent","asset":"rusted_iron","target":"model"}',
            "             - what a TEXTURE asset is for: block, model, prop or any.",
            "             Do this before slotmapping it onto models.",
            '  resize   {"op":"resize","assets":["watchtower","wall_lamp"],',
            "             'factor':0.75} or 'targetHeight':32 - the batch resize:",
            "             every named asset's GEOMETRY scaled by one factor (or",
            "             each fitted to a target height in voxels), filed as each",
            "             asset's next revision. Colours, clips, timings and angles",
            "             are untouched; the compiler judges the result and a bad",
            "             scale lands as a failing revision you can see. Measure",
            "             first with a size step - the two-phase pattern above.",
            '  animate  {"op":"animate","asset":"guard_drone",',
            '            "clips":"fx scan_glow aura color=#7dd3fc\\nanimation scan loop=true\\n  key body t=0 rot=(0,20,0)\\n  key body t=1 rot=(0,-20,0)\\n  event fx glow t=0 fx=scan_glow"}',
            "             - clips only, naming the asset's real bones; events",
            "             (hit/telegraph/fx/sfx/camera...) and fx lines may ride",
            "             along. Merged into the current revision; the geometry is",
            "             untouched. Use /api/animate/prompt (MCP: animate_prompt)",
            "             to get the rig's real bone list first.",
            '  rename   {"op":"rename","map":{"old_name":"new_name"}}',
            '  move     {"op":"move","assets":["a","b"],"folder":"mobs/guards"}',
            '  copy     {"op":"copy","assets":["watchtower"],"folder":"village/north",',
            '            "suffix":"_v2"} - duplicate assets with their whole history;',
            '            the copy is <name>_copy (or <name><suffix>) in that folder.',
            '  track    {"op":"track","asset":"a","track":"prop"}',
            '  blockshape {"op":"blockshape","assets":["a"],"on":true} - only for',
            "             models/props that fit one block.",
            '  export   {"op":"export","assets":["watchtower","wall_lamp"],',
            '            "formats":["glb","report"]} or {"op":"export","folder":"village"}',
            "             - write the real files (glb/obj/stl/ply/dae/usdz/",
            "             dsl/report, or one zip; head or all revisions) into",
            "             the operator's export mirror, the same bytes the",
            "             export menu produces. The",
            "             row reports the path and every skipped revision.",
            '  fixbatch {"op":"fixbatch","folder":"mobs"} - the consolidated repair',
            "             prompt as a FLOW STOP (see THE FLOW OPS). Read 'errors',",
            "             then fixbatch, then paste the reply the runner shows.",
        ]

    def rules():
        return [
            "SIGN YOUR WORK",
            "  The plan object may carry a signature. It is kept with the",
            "  automation history (so the operator can see which AI changed what)",
            "  and stamped onto every asset the plan touched (so a library built",
            "  from several sources can say where each thing came from):",
            '    "signature": {"by": "your model name",',
            '                  "chat": "link to this conversation, if it has one",',
            '                  "note": "one line on what this plan was for"}',
            "  Always include it when you can.",
            "",
            "NAME THE TASK (2026.12.4-9)",
            "  A relay loop is MANY plans - Plan 1, the report comes back,",
            "  Plan 2 runs what the report taught you. Tie them together so the",
            "  history reads as ONE thread instead of confetti:",
            '    "taskGroupId": "audit-fix-2026-12",   (same id on every round)',
            '    "taskTitle": "Audit and fix the whole library"',
            "  Reuse the SAME taskGroupId on every follow-up plan of the task;",
            "  the operator sees them grouped as one folder in AUTOMATION, and",
            "  the SESSION the runner keeps groups every round of the task.",
            "",
            "MARK THE SESSION (2026.12.15-1)",
            "  Rounds run inside a session, and the session outlives any one",
            "  plan. Say where the TASK stands - not the plan:",
            '    "session": {"status": "continue",',
            '                "summary": "inventory done; next round classifies"}',
            "  - continue (or absent): the session stays open; expect another",
            "    round request with the session-aware report.",
            "  - complete: the WHOLE task is finished. Use it exactly once,",
            "    at the end. A plan that merely ran all its steps is NOT a",
            "    completed task.",
            "",
            "THE RELAY LOOP - what happens to your plan",
            "  The operator pastes your plan into the studio and clicks RUN; that",
            "  is ALL they ever do. Machine pages run on their own; after every",
            "  page the studio emits a copyable REPORT (format strata.report.v2):",
            "  each step's state (done / failed / read / not-run), its detail, and",
            "  the FULL data of every read op (findings, query pages, inspected",
            "  sources, validation issues) - never a truncated asset list. The",
            "  operator pastes that report back to you and you write the next",
            "  plan knowing exactly what happened. Plan for this: end read-heavy",
            "  plans with the reads that tell you your next move.",
            "",
            "RETRIEVE EFFICIENTLY (2026.12.23-9)",
            "  The operator's word is law: \"not all responses from the system",
            "  copied should be like 1000 lines\" - a giant dump is a BUG, not",
            "  thoroughness. Read what you need; the studio pages the rest.",
            '  - Sweep with {"op":"query","what":"assets","view":"names"} -',
            "    the bare name page - then inspect only the assets you act on.",
            '  - inspect "view": "names" confirms who is there; "summary" is the',
            '    status facts; "meta" (the default) adds slots and clips; "full"',
            '    (or "source": true) is for when the document itself is the work.',
            '  - "max_chars" budgets a whole read: full rows ride until the',
            "    budget is spent and the report names how many were held back.",
            "  Big reads also waste YOUR round: the operator pastes every line",
            "  back to you, and the next plan drowns in its own report.",
            "",
            "THE OPERATOR'S REFERENCES (2026.12.23-9)",
            "  When the operator picked exactly what this round is about, the",
            "  context package carries a references section (each item at the",
            '  depth they chose: name / card / full). {"op":"references"} with',
            "  the same refs re-reads it mid-plan. Start from the references -",
            "  they are the task's brief, not a folder guess; widen with",
            "  query/inspect only when they do not show what you need.",
            "",
            "RULES",
            "  - Reference assets by their exact name, case included.",
            "  - Create before compiling; folder before filing into it. Steps run",
            "    top to bottom, and a later step may use what an earlier one made.",
            "  - Sources must be complete documents. Check them against the grammar",
            "    you were taught in the asset prompts; a failing compile is still",
            "    filed, but a passing one is the point.",
            "  - Never invent a texture name or a colour: use the lists below, or",
            "    query for the page you need.",
            "  - Never ask the operator for information a read op returns: find,",
            "    query, inspect and validate put it in the report by themselves.",
            "  - A step that cannot run is reported and skipped; the rest still",
            "    executes. Prefer many small steps over one clever one.",
            "  - If the plan needs assets that do not exist yet and you have no",
            "    sources for them, say so in a note - or carry a relay step with",
            "    the prompt that would produce them - instead of inventing sources.",
            "  - End with an ask_human (expect:text) only when the next move",
            "    depends on what the OPERATOR thinks; their answer comes back",
            "    to you with the status of every step.",
            "",
            "SCOPING A SESSION TO ONE FOLDER (2026.12.19-4)",
            "  A plan may declare a top-level \"scopeFolder\": the automation",
            "  session is then LIMITED to that folder. Every read below it",
            "  (find/query/validate/size/errors/snapshot) reports only assets",
            "  inside the folder, and every write outside it is REFUSED with a",
            "  scope row you can read in the report. Use it when the task is",
            "  about one corner of the studio, not the whole library:",
            '  {"format": "strata.plan.v2", "scopeFolder": "STRATA/weapons",',
            '   "taskGroupId": ..., "taskTitle": ..., "steps": [...]}',
            "  Without scopeFolder the plan sees the whole workspace, exactly",
            "  as before - existing plans never change meaning.",
            "",
            "A MINIMAL BUT COMPLETE EXAMPLE",
            '  {"format": "strata.plan.v2", "steps": [',
            '    {"op": "stage", "name": "the plaza floor"},',
            '    {"op": "query", "what": "assets", "folder": "village", "limit": 40},',
            '    {"op": "validate", "folder": "village"},',
            '    {"op": "folder", "path": "village/plaza"},',
            '    {"op": "create", "name": "plaza_bench", "track": "prop", "folder": "village/plaza"},',
            '    {"op": "compile", "asset": "plaza_bench", "source": "prop plaza_bench\\n..."},',
            '    {"op": "scope", "level": "folder", "path": "village/plaza",',
            '     "key": "slot_bindings", "value": {"#8A7A5A": "planks_worn"}},',
            '    {"op": "open", "assets": ["plaza_bench"]},',
            '    {"op": "snapshot", "assets": ["plaza_bench"]},',
            '    {"op": "ask_human", "title": "Bench on stage",',
            '     "message": "Oak planks on iron legs, snapshot attached. Good scale next to the tower?",',
            '     "expect": "choice", "choices": ["good, keep it", "too small", "too big"]}',
            "  ]}",
        ]

    def folders():
        paths = sorted(_sim().folders) or ["(none - the tree is empty)"]
        L = ["THE FOLDERS THAT EXIST"]
        for f in paths[:40]:
            L.append(f"  {f}")
        if len(paths) > 40:
            L.append(f"  ... and {len(paths) - 40} more - /api/query?what=tree lists them all.")
        return L

    def assets():
        # The catalog contract: one page of real names plus the counts plus
        # the doors to the rest - never a silent cap, never the whole
        # library. Scoped rounds point the page at their own corner.
        from studio.prompts import catalog_block, query_names_page
        if scope_root:
            page = query_names_page(storage, folder=scope_root, limit=name_limit)
            under = len(_scope_ids() or [])
            L = [f"THE LIBRARY - THIS ROUND'S SCOPE: {scope_root}/"]
            if page:
                for r in page:
                    bits = f'  {r["name"]}  [{r.get("track") or "auto"}]'
                    if r.get("folder"):
                        bits += f'  in {r["folder"]}/'
                    L.append(bits)
            else:
                L.append("  (nothing in this scope yet)")
            L.append(f"  {under} asset(s) under {scope_root}/ in total"
                     + (f"; the page above is the first {len(page)}."
                        if under > len(page) else "."))
            L.append("  The rest of the studio exists too - the doors below")
            L.append("  reach any of it.")
        else:
            page = query_names_page(storage, limit=name_limit)
            L = ["THE LIBRARY"]
            if page:
                for r in page:
                    bits = f'  {r["name"]}  [{r.get("track") or "auto"}]'
                    if r.get("folder"):
                        bits += f'  in {r["folder"]}/'
                    L.append(bits)
            else:
                L.append("  (none)")
        L.append("")
        L.append(catalog_block(storage, shown=len(page)))
        if scope_root:
            L.append("  (The counts above are the whole studio; this round is")
            L.append(f"   scoped to {scope_root}/.)")
        L.append("  Your find op answers the same question inside a plan: find")
        L.append('  {"op":"find","folder":"mobs","name":"guard"} tests names and')
        L.append("  folders without changing anything, in previews too.")
        return L

    def projects():
        workspaces = storage.list_workspaces()
        if not workspaces:
            return []
        L = ["THE PROJECTS (top-level folders a scope can name)"]
        for w in workspaces[:20]:
            L.append(f'  {w["name"]}  (everything under {w["root"] or "the root"})')
        return L

    def colors():
        # Bounded: the first 40 targets (name-sorted, so the page is
        # stable), and the find op + the query door teach the rest. This is
        # the slowest section to build, so it is built ONLY when a round
        # actually asked for colours.
        try:
            targets = storage.slotmap_targets(
                project_ids=_scope_ids(),
                workspace_id=workspace_id, limit=40)
        except Exception:
            return []
        if not targets:
            return []
        L = ["COLOUR SLOTS OF THE MODELS AND PROPS",
             "  (slotmap binds these exact colours)"]
        for t in targets[:40]:
            cols = ", ".join(sl.get("hex", "") for sl in (t.get("slots") or [])[:8])
            L.append(f'  {t["name"]}: {cols or "(no colours)"}')
        if len(targets) > 40:
            L.append(f"  ... and {len(targets) - 40} more - find with")
            L.append('  {"op":"find","folder":"...","detail":true} lists any')
            L.append("  asset's colour slots; /api/query?what=asset&name=X too.")
        return L

    def textures():
        s = _sim()
        L = ["THE TEXTURES THAT EXIST"]
        if not s.textures:
            L.append("  (none yet - a texture the plan compiles in an earlier step exists for later steps)")
        tex_names = sorted(s.textures.items())
        for name, t in tex_names[:40]:
            tgt = (t.get("intent") or {}).get("target", "block")
            dim = f'{t.get("w")}x{t.get("h")}' if t.get("w") else ""
            L.append(f'  {name}  (for {tgt}{", " + dim if dim else ""})')
        if len(tex_names) > 40:
            L.append(f"  ... and {len(tex_names) - 40} more - /api/query?what=textures")
            L.append("  lists them all; ask before binding a name you are unsure of.")
        return L

    return {
        "head": head, "flow_ops": flow_ops, "lookup_op": lookup_op,
        "library_ops": library_ops, "ops_detail": ops_detail, "rules": rules,
        "folders": folders, "assets": assets, "projects": projects,
        "colors": colors, "textures": textures,
    }


def plan_prompt_manifest(storage, payload: dict = None) -> dict:
    """The sections of the plan prompt, with their real sizes.

    What the AUTOMATE stepper opens with: every field that can go in the
    prompt, what it carries, and what it costs - so 'which fields does this
    round need' is answered BEFORE any AI is asked to plan anything, and
    the prompt that finally gets copied is as small as the round itself.
    """
    payload = dict(payload or {})
    payload.pop("manifest", None)
    payload.pop("sections", None)
    payload.pop("preset", None)
    builders = _plan_sections(storage, payload)
    rows, full = [], []
    for sid, label, what, default_on in PLAN_SECTIONS:
        text = "\n".join(builders[sid]())
        rows.append({"id": sid, "label": label, "what": what,
                     "chars": len(text), "on": bool(default_on)})
        full.append(text)
    folders = sorted({f.get("path") if isinstance(f, dict) else str(f)
                      for f in (storage.list_folders() or [])})
    projects = [{"id": w.get("id"), "name": w.get("name"),
                 "root": w.get("root") or ""} for w in storage.list_workspaces()]
    boot = storage.get_bootstrap_state()
    # The everything-assembly, measured the same way runbook_prompt joins.
    joined = []
    for i, text in enumerate(full):
        if i:
            joined.append("")
        joined.append(text)
    return {"ok": True, "sections": rows, "presets": PLAN_PRESETS,
            "folders": folders, "projects": projects,
            "totalAssets": len(boot.get("projects") or {}),
            "fullChars": len("\n".join(joined))}


def runbook_prompt(storage, payload: dict = None) -> str:
    """The one prompt that turns the AI loose on the whole studio.

    Lists the real assets, folders, colours, textures and projects, then
    teaches the plan format op by op. The reply is one JSON object; the
    operator pastes it once; the studio walks it page by page - the machine
    steps running on their own, the human steps stopping for the operator.

    The prompt is assembled from the named sections in PLAN_SECTIONS. With
    no payload it is the whole prompt, exactly as it always was. A payload
    may narrow it - `preset` ('essentials'), `sections` (a list of ids, or
    an id->bool map), `folder` / `project` (scope the state pages to one
    corner of the library), `task` (one line that rides at the top),
    `nameLimit` (how many names the library page carries). Only the
    asked-for sections are built, so a slim prompt is also FAST to build:
    the colour walk happens only when colours were asked for.
    """
    payload = payload or {}
    builders = _plan_sections(storage, payload)
    wanted = _plan_wanted(payload)
    L = []
    first = True
    for sid, _label, _what, _on in PLAN_SECTIONS:
        if wanted is not None and sid not in wanted:
            continue
        part = builders[sid]()
        if not part:
            continue
        if not first:
            L.append("")
        L += part
        first = False
    return "\n".join(L)
