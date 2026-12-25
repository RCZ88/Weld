"""THE CONTEXT PACKAGE - strata.context.v1 (2026.12.6-4)

The architecture contract this module implements:

  "The biggest improvement is not adding more commands. It is making
   sure each task receives the correct, current context from the studio
   without requiring the operator to manually gather it."

The relay loop used to start with the operator hand-assembling studio
state for the AI ("here are my folders, here is the lock, there are 40
assets" - stale the moment it was pasted). The context package is the
studio's OWN answer: one JSON, built from the live library, that the
operator copies as the FIRST message of a task. Every value in it is read
from the real database at build time - nothing is baked, nothing is a
remembered count.

STAGED RETRIEVAL - do not return the whole studio for every task:

  stage "entry"  the identity layer: build, protocol, workspace counts,
                the geometry policy, the classification table, every
                plan op. The "what am I talking to" message.
  stage "task"   (the default) entry + the task's scope: the matching
                assets, the folders, the textures, every scoped setting
                resolved for that scope with its provenance.
  stage "asset"  task + the named assets' deep state: exact head source,
                measured bounds, clips, colour slots, compile status and
                diagnostics.

It is reachable as a plan op ({"op":"context","goal":"..."}), as an API
door (POST /api/context - the AI LOOP screen's COPY CONTEXT button) and
the entry stage rides the ROLE BRIEFING. Read-only in every form.
"""

from __future__ import annotations

from designbridge import (STRATA_GEOMETRY_RULE, STRATA_GEOMETRY_SINCE,
                          STRATA_MODEL_SHAPES)

# The canonical STRATA content classification. The studio's tracks are the
# truth; this table is what a brief's ENGLISH means in track terms. It is
# the "which track do I ask for" answer, and it rides the context package
# and the plan prompt so the AI reports a mismatch instead of silently
# compiling the wrong representation ("a mob is not a prop just because
# the brief called it one").
STRATA_CLASSIFICATION = [
    {"content": "Mobs, elites, bosses, wildlife, NPCs",
     "track": "model", "representation": "cuboid boxmodel rig"},
    {"content": "Machines, weapons, armor, weakpoint sub-rigs",
     "track": "model", "representation": "cuboid boxmodel rig"},
    {"content": "3D game props / camp props",
     "track": "model", "representation": "cuboid boxmodel rig"},
    {"content": "An actual 2D block-face image",
     "track": "texture", "representation": "PNG texture"},
    {"content": "Large worldgen trees / geological / anomaly stamps",
     "track": "structure", "representation": "multi-block worldgen stamp"},
    {"content": "Connected plant / tree geometry",
     "track": "flora", "representation": "flora compiler output"},
]

# The read-only first plan (the studio audit). One click in the AI LOOP
# screen copies this; the AI runs it before proposing any change, so its
# first answer is grounded in the live library instead of a remembered
# inventory.
AUDIT_PLAN_TASK_GROUP = "strata-context-and-library-audit"


def audit_plan() -> dict:
    """The read-only audit plan: verify live state before any change."""
    return {
        "format": "strata.plan.v2",
        "taskGroupId": AUDIT_PLAN_TASK_GROUP,
        "taskTitle": "Verify STRATA live state before workflow changes",
        "signature": {
            "by": "studio",
            "note": "Read-only audit; no library mutations.",
        },
        "steps": [
            {"op": "stage", "name": "Live studio baseline"},
            {"op": "query", "what": "tree"},
            {"op": "query", "what": "catalog"},
            {"op": "query", "what": "unfiled"},
            {"op": "query", "what": "textures"},
            {"op": "errors", "limit": 100},
            {"op": "validate"},
            {"op": "note",
             "text": "Return full read data and pagination markers. "
                     "Do not modify assets or folders."},
        ],
    }


def _scope_of(storage, payload: dict) -> dict:
    """The task's scope: a folder, a project, named assets, or the studio."""
    folder = str(payload.get("folder") or "").strip().strip("/")
    assets = payload.get("assets") or []
    if isinstance(assets, str):
        assets = [assets]
    assets = [str(a).strip() for a in assets if str(a).strip()]
    project = ""
    if payload.get("project"):
        for w in storage.list_workspaces() or []:
            name = str(w.get("name") or "")
            if str(payload["project"]).strip().lower() in (name.lower(),
                                                           str(w.get("id") or "").lower(),
                                                           str(w.get("root") or "").lower()):
                project = w.get("root") or name
                break
    # a named folder that is actually a project root counts as the project
    if not project and folder:
        for w in storage.list_workspaces() or []:
            if (w.get("root") or "") == folder:
                project = folder
                break
    scope = {"kind": "studio", "label": "the whole studio"}
    if project:
        scope = {"kind": "project", "label": f"project {project}",
                 "folder": project}
        if folder and folder != project and not project.startswith(folder):
            scope["folder"] = folder
    elif folder:
        scope = {"kind": "folder", "label": f"folder {folder}", "folder": folder}
    if assets:
        scope["assets"] = assets[:12]
    return scope


def _asset_rows(storage, scope: dict, track: str = "", limit: int = 40):
    """The matching-asset rows for the task's scope - full rows, capped
    with an explicit marker so a bigger library pages through `query`
    rather than being silently truncated."""
    boot = storage.get_bootstrap_state()
    projects = boot.get("projects") or {}
    rows, in_scope = [], 0
    folder = (scope.get("folder") or "").strip("/")
    want = [a.lower() for a in (scope.get("assets") or [])]
    for pid, p in sorted(projects.items(),
                         key=lambda kv: (kv[1].get("folder") or "",
                                         str(kv[1].get("name") or "").lower())):
        name = str(p.get("name") or pid)
        if want and name.lower() not in want:
            continue
        if folder and not (p.get("folder") or "").startswith(folder):
            continue
        if track and track not in ("any", "auto") \
                and (p.get("track") or "auto") != track:
            continue
        in_scope += 1
        if len(rows) < limit:
            rows.append({"id": pid, "name": name,
                         "folder": p.get("folder") or "",
                         "track": p.get("track") or "auto",
                         "head": p.get("headCommitId") or "",
                         "updated": p.get("updated") or ""})
    return rows, in_scope


def _deep_asset_state(storage, rows: list) -> list:
    """Per-asset deep state for the asset stage: exact head source,
    measured bounds, clips, colour slots, status and diagnostics."""
    from studio.compile_bridge import compile_source
    out = []
    for r in rows[:8]:
        entry = {"name": r["name"], "track": r["track"], "folder": r["folder"],
                 "id": r["id"]}
        try:
            commit = storage._commit_row(r["id"], r["head"])
            if commit:
                entry["revision"] = commit.get("tag") or ""
                entry["status"] = commit.get("status") or ""
                entry["errors"] = commit.get("errors") or 0
                dsl = commit.get("dsl") or ""
                entry["source"] = dsl[:20000]
                res = compile_source(dsl)
                if res.ok:
                    b = getattr(res, "bounds", "-")
                    entry["bounds"] = b
                    anims = getattr(res.doc, "anims", None) or {}
                    entry["clips"] = sorted(anims.keys())
                    entry["kind"] = res.kind
        except Exception as exc:                       # a read may fail; say so
            entry["readError"] = str(exc)[:200]
        out.append(entry)
    return out


# (2026.12.23-9) THE REFERENCE DEPTHS - one ladder, shared by the
# context package, the {"op":"references"} plan read and the AI LOOP's
# picker. The operator's words: "the user can like select which model do
# they refer to... like the controls of how the AI can see or view stuff
# should be customizable... the AI should be able to just see the name."
#   name  one line: who it is
#   card  the facts: track/folder/head/status/bounds/error count + clips
#   full  the document itself, paged like the inspect op (never a blob)
REFERENCE_DEPTHS = ("name", "card", "full")


def _normalize_refs(raw):
    """Whatever the caller sent -> [{kind, name, depth}], invalid rows
    named honestly so a typo never turns into a silent miss."""
    out, bad = [], []
    if not isinstance(raw, list):
        return out, bad
    for r in raw:
        if isinstance(r, str) and r.strip():
            out.append({"kind": "asset", "name": r.strip(), "depth": "card"})
            continue
        if not isinstance(r, dict):
            continue
        nm = str(r.get("name") or r.get("asset") or "").strip()
        if not nm:
            bad.append("(a reference with no name)")
            continue
        kind = str(r.get("kind") or "asset").strip().lower()
        if kind not in ("asset", "folder", "scene", "bank"):
            kind = "asset"
        depth = str(r.get("depth") or r.get("view") or "card").strip().lower()
        if depth not in REFERENCE_DEPTHS:
            depth = "card"
        out.append({"kind": kind, "name": nm, "depth": depth})
    return out, bad


def _ref_asset_card(storage, pid, p):
    """The one-asset fact card - the same truth the manifest row and the
    identity card carry, without the source."""
    name = str(p.get("name") or pid)
    card = {"name": name, "id": pid,
            "track": p.get("track") or "auto",
            "folder": (p.get("folder") or "").strip("/")}
    try:
        head = storage._commit_row(pid, p.get("headCommitId") or "") or {}
        card.update({"head": head.get("tag") or "",
                     "status": head.get("status") or "",
                     "errors": head.get("errors") or 0,
                     "bounds": str(head.get("bounds") or "").strip()})
        msgs = [ln.strip()[len("[ERROR]"):].strip()
                for ln in str(head.get("report") or "").splitlines()
                if ln.strip().startswith("[ERROR]")][:3]
        if msgs:
            card["errorMessages"] = msgs
        from studio.runbook import _clips_of
        clips = _clips_of(head.get("anim"))
        if clips:
            card["clips"] = clips[:12]
            card["clipCount"] = len(clips)
    except Exception as exc:
        card["readError"] = str(exc)[:160]
    return card


def render_references(storage, raw_refs):
    """The operator's picked references, rendered at their chosen depth.

    Shared by the context package (the AI LOOP's COPY CONTEXT, move 1)
    and the {"op":"references"} plan read, so what the operator ticked
    is exactly what the AI sees - names when names were asked, full
    paged documents when the work needs the source. Missing names are
    always reported, never silently dropped.
    """
    refs, bad = _normalize_refs(raw_refs)
    items, missing = [], list(bad)
    boot = {}
    try:
        boot = storage.get_bootstrap_state().get("projects") or {}
    except Exception:
        boot = {}
    by_name = {str(p.get("name") or pid).strip().lower(): (pid, p)
               for pid, p in boot.items()}
    for r in refs:
        kind, name, depth = r["kind"], r["name"], r["depth"]
        item = {"kind": kind, "name": name, "depth": depth}
        if kind == "asset":
            hit = boot.get(name) or by_name.get(name.lower())
            if not hit:
                missing.append(name)
                continue
            pid, p = (name, hit) if name in boot else hit
            if depth == "name":
                item.update({"id": pid, "track": p.get("track") or "auto"})
            elif depth == "card":
                item.update(_ref_asset_card(storage, pid, p))
            else:
                card = _ref_asset_card(storage, pid, p)
                try:
                    head = storage._commit_row(pid, p.get("headCommitId") or "") or {}
                    src = head.get("dsl") or ""
                    card["sourceChars"] = len(src)
                    card["source"] = src[:12000]
                    if len(src) > 12000:
                        card["sourceNext"] = ("the rest pages with an inspect "
                                               "step: {\"op\":\"inspect\","
                                               "\"assets\":[\"" + card["name"]
                                               + "\"],\"view\":\"full\"," 
                                               "\"source_offset\":12000}")
                except Exception as exc:
                    card["readError"] = str(exc)[:160]
                item.update(card)
        elif kind == "folder":
            folder = name.strip("/")
            rows = []
            for pid, p in sorted(boot.items(),
                                 key=lambda kv: str(kv[1].get("name") or "").lower()):
                f = (p.get("folder") or "").strip("/")
                if folder and not (f == folder or f.startswith(folder + "/")):
                    continue
                rows.append((pid, p))
            if not rows:
                missing.append(folder + "/ (folder)")
                continue
            item["assetCount"] = len(rows)
            if depth == "name":
                item["assets"] = [str(p.get("name") or pid) for pid, p in rows][:40]
            else:
                cards = [_ref_asset_card(storage, pid, p) for pid, p in rows[:12]]
                item["assets"] = cards
                if len(rows) > 12:
                    item["truncated"] = True
                    item["truncationNote"] = (f"{len(rows) - 12} more in the "
                                               "folder - page with a query op")
        elif kind == "scene":
            scenes = []
            try:
                scenes = storage.list_scenes() or []
            except Exception:
                scenes = []
            sc = next((s for s in scenes
                       if str(s.get("name") or "").lower() == name.lower()), None)
            if not sc:
                missing.append(name + " (scene)")
                continue
            item["scene"] = sc.get("name") or name
            its = sc.get("items") or []
            item["placements"] = len(its)
            if depth != "name":
                names_seen = []
                for it in its[:24]:
                    pid = str(it.get("asset") or "")
                    p = boot.get(pid)
                    nm = str(p.get("name") or pid) if p else pid
                    if p:
                        names_seen.append(nm)
                item["assets"] = names_seen[:24]
            if depth == "full":
                item["timeline"] = (sc.get("timeline") or [])[:40]
        else:                                   # bank
            defs = {}
            try:
                defs = storage.library_bank_defs() or {}
            except Exception:
                defs = {}
            found = None
            for cat in ("fx", "sfx"):
                bycat = defs.get(cat) or {}
                if name.lower() in {str(k).lower() for k in bycat}:
                    d = bycat.get(name) or next(
                        v for k, v in bycat.items()
                        if str(k).lower() == name.lower())
                    v2 = ((defs.get(cat + "2") or {})
                          .get(name)
                          or next((v for k, v in (defs.get(cat + "2") or {}).items()
                                   if str(k).lower() == name.lower()), None))
                    found = {"bank": name, "kind": cat,
                             "def": d, "spec": v2}
                    break
            if not found:
                missing.append(name + " (bank)")
                continue
            item.update({"bank": found["bank"], "bankKind": found["kind"]})
            d = found["def"] or {}
            v2 = found["spec"] or {}
            item["entries"] = len(v2) if isinstance(v2, dict) else len(d)
            if depth == "name":
                item["names"] = (sorted(v2.keys())[:24]
                                 if isinstance(v2, dict) else sorted(d.keys())[:24])
            elif depth == "full":
                if isinstance(v2, dict) and v2:
                    item["v2spec"] = v2
                else:
                    item["definition"] = d
        items.append(item)
    return {"ok": True, "items": items, "missing": missing,
            "note": ("picked by the operator for THIS task - prefer these "
                     "over guessing a folder; widen with query/inspect when "
                     "the plan needs more than a reference shows")}


def _manifest_rows(storage, cap=240):
    """(2026.12.15-4) The compact whole-library manifest, one line per asset:

        name | track | status | bounds | folder

    This is the blind-guessing killer: the relay AI's feedback asked for an
    upfront inventory by name ("the AI is forced to guess asset names and
    invent discovery commands"). Live-built on every request, capped with
    an explicit marker - never baked into a saved prompt (rule 5).
    Bounds ride exactly as the compilers report them (voxel-space for
    models/props/flora; the units line says 16 px = 1 m); a dash means no
    compiling head. """
    import re as _re
    from studio.dsl import detect_kind_from_source
    rows = []
    try:
        with storage._connect() as conn:
            q = ("SELECT p.name, p.track, p.folder, c.status, c.bounds, c.dsl"
                 " FROM projects p LEFT JOIN commits c ON c.id = p.head_commit_id")
            for r in conn.execute(q).fetchall():
                dsl = str(r["dsl"] or "")
                kind = detect_kind_from_source(dsl) if dsl.strip() else ""
                track = kind or (r["track"] or "auto")
                rows.append("|".join(str(x or "-") for x in (
                    r["name"], track,
                    (r["status"] or "-"),
                    (str(r["bounds"] or "").strip() or "-"),
                    (r["folder"] or "").strip("/") or "-")))
    except Exception:
        return [], 0
    rows.sort(key=str.lower)
    total = len(rows)
    shown = rows[:cap]
    lines = ["name|track|status|bounds|folder"] + shown
    if total > cap:
        lines.append(f"(truncated at {cap} of {total} - page the rest with a"
                     " query op per folder)")
    return lines, total


def _op_oneliner(txt: str, cap: int = 110) -> str:
    """The first sentence of an op's `does`, capped - the compact
    availableOperations line (the full contract still rides the plan
    prompt and the ops catalogue door)."""
    s = str(txt or "").replace("\n", " ").strip()
    if not s:
        return ""
    cut = s.find(". ")
    if 0 < cut < cap:
        return s[:cut + 1]
    if len(s) <= cap:
        return s
    return s[:cap].rstrip() + "\u2026"


def build_context_package(storage, payload: dict) -> dict:
    """Assemble one strata.context.v1 package from the LIVE library."""
    from studio.http_api import BUILD_ID
    from studio.runbook import RUNBOOK_FORMAT, RUNBOOK_OPS

    payload = payload or {}
    stage = str(payload.get("stage") or "task").strip().lower()
    if stage not in ("entry", "task", "asset"):
        stage = "task"
    goal = str(payload.get("goal") or payload.get("task") or "").strip()
    track = str(payload.get("track") or "").strip().lower()
    scope = _scope_of(storage, payload)
    # (2026.12.23-9) COMPACT BY DEFAULT - the operator's word: "not all
    # responses from the system copied should be like 1000 lines... ask
    # the ai to be efficient on what it retrieves." The package still
    # carries every NAME (nothing is dropped); the verbose per-op field
    # contracts collapse to one line each, because the plan prompt and
    # the ops door carry the full teaching anyway. compact=false restores
    # the old full listing for whoever wants it.
    compact = str(payload.get("compact", "true")).strip().lower() \
        not in ("false", "0", "no", "off")

    boot = storage.get_bootstrap_state()
    projects = boot.get("projects") or {}
    folders = [f.get("path") if isinstance(f, dict) else str(f)
               for f in (storage.list_folders() or [])]
    textures = storage.usable_textures() or []

    pkg = {
        "format": "strata.context.v1",
        "stage": stage,
        "studio": {
            "build": BUILD_ID,
            "engine": "DESIGNBRIDGE_CORE",
            "protocol": RUNBOOK_FORMAT,
            "compact": compact,
            "workspace": {
                "assets": len(projects),
                "folders": len(folders),
                "textures": len(textures),
            },
            "units": "16 px = 1 block = 1 metre; light is 0-15",
        },
        "task": {"goal": goal, "scope": scope},
    }

    # (2026.12.23-9) THE OPERATOR'S PICKED REFERENCES. The AI LOOP picker
    # sends exactly what the operator ticked - the asset(s)/folder(s)/
    # scene(s)/bank(s) this round is ABOUT, each at its chosen depth. They
    # ride the package as their own section so "which model do they refer
    # to" is answered by the operator, not guessed from a folder.
    if payload.get("references") or payload.get("refs"):
        try:
            pkg["references"] = render_references(
                storage, payload.get("references") or payload.get("refs"))
        except Exception as exc:
            pkg["references"] = {"ok": False, "items": [],
                                   "error": str(exc)[:200]}

    # ---- rules: what never changes between reads -----------------------
    pkg["rules"] = {
        "geometryPolicy": {
            "rule": STRATA_GEOMETRY_RULE,
            "since": STRATA_GEOMETRY_SINCE,
            "mode": "boxes",
            "statement": ("Every STRATA model is built exclusively from cuboid "
                          "box geometry. " + ", ".join(STRATA_MODEL_SHAPES)
                          + " are refused at the model door. Curves are "
                          "stepped box profiles."),
        },
        "classification": STRATA_CLASSIFICATION,
        "classificationNote": ("Determine an asset's real runtime "
                                "representation and use the matching track. "
                                "If a brief's label conflicts with its actual "
                                "representation, report the mismatch in the "
                                "plan - never silently compile the wrong type."),
        "safety": [
            "read before write: query/find/inspect/size/errors before any change",
            "move-only proposals first for reorganisation - no mixed "
            "classify+rename+delete+compile plans",
            "measure with size before any resize; state the factor's arithmetic",
            "small batches with a look between them",
            "keep taskGroupId + taskTitle across every plan of one effort",
        ],
    }

    # The scoped answer for THIS task's scope, with its provenance.
    folder = scope.get("folder") or ""
    pol = storage.model_geometry_for_folder(folder)
    pkg["rules"]["geometryPolicy"]["mode"] = pol["mode"]
    pkg["rules"]["geometryPolicy"]["from"] = pol["fromLabel"]
    if stage == "entry":
        # (2026.12.15-4) The manifest rides the ENTRY package too: the very
        # first message the AI receives should already know every asset ID,
        # so no discovery turn is spent guessing names.
        mlines, mtotal = _manifest_rows(storage)
        if mlines:
            pkg["manifest"] = {"columns": "name|track|status|bounds|folder",
                                "rows": mlines[1:], "total": mtotal}
        if compact:
            pkg["availableOperations"] = [
                {"op": op, "does": _op_oneliner(v.get("does", ""))}
                for op, v in sorted(RUNBOOK_OPS.items())
                if not v.get("flow")]
            pkg["availableOperationsNote"] = (
                "compact: one line per op - the FULL field contracts ride "
                "the plan prompt and the ops catalogue; retrieve only what "
                "you act on (query view:'names' first, inspect the few)")
        else:
            pkg["availableOperations"] = [
                {"op": op, "fields": v.get("fields", ""),
                 "does": v.get("does", "")}
                for op, v in sorted(RUNBOOK_OPS.items())
                if not v.get("flow")]
        pkg["howToUse"] = [
            "Paste this as your FIRST message to the AI session.",
            "Stage 'task' (default) carries this scope's assets, folders, "
            "textures and every resolved setting; ask stage 'asset' for the "
            "named assets' exact sources and measurements.",
            "Write plans in " + RUNBOOK_FORMAT + "; the studio executes them "
            "locally and the report is your next input.",
        ]
        return pkg

    # ---- task context: the scope's live state --------------------------
    rows, in_scope = _asset_rows(storage, scope, track)
    # (2026.12.15-4) The whole-library manifest: the task stage is where a
    # world-building AI lives, and it must know every placeable asset's
    # name, track, status and footprint BEFORE planning, not after three
    # failed find/size turns.
    mlines, mtotal = _manifest_rows(storage)
    if mlines:
        pkg["manifest"] = {"columns": "name|track|status|bounds|folder",
                            "rows": mlines[1:], "total": mtotal}
    pkg["library"] = {
        "matchingAssets": rows,
        "matchingTotal": in_scope,
        "truncated": in_scope > len(rows),
        "truncationNote": ("page through the rest with a "
                           '{"op":"query","what":"assets","folder":...} '
                           "plan step") if in_scope > len(rows) else "",
        "folders": folders[:200],
        "textures": [t.get("name") for t in textures
                     if t.get("name")][:120],
    }
    # The scope's resolved settings, provenance included - the same
    # ladder the doors resolve, so what the package says is what a
    # generation prompt under this scope would carry.
    style = storage.resolved_style_for_folder(folder) if folder else {}
    anim = storage.anim_lock_for_folder(folder) if hasattr(storage, "anim_lock_for_folder") else {}
    pkg["scope"] = {
        "styleLock": {"text": (style.get("text") or "").strip()[:4000],
                      "from": style.get("fromLabel") or ""},
        "animLock": {"clips": anim.get("clips") or [],
                     "from": anim.get("fromLabel") or ""},
        "modelGeometry": {"mode": pol["mode"], "from": pol["fromLabel"]},
        "exportFormats": storage.export_formats_for_folder(folder)
        if hasattr(storage, "export_formats_for_folder") else {},
    }

    if stage == "task":
        pkg["howToUse"] = [
            "Paste this as the FIRST message; then write the plan.",
            "Everything here is live as of this build - do not restate it "
            "back; extend it with read ops when you need more.",
            "Retrieve EFFICIENTLY: sweep with view:'names', then inspect "
            "only the assets you act on - do not ask for every source.",
            ("The references section is what the operator picked for THIS "
             "task at the depth they chose - start from it, widen with "
             "query/inspect only when it does not show what you need."
             if pkg.get("references") else
             "If you need the exact sources of specific assets, ask for "
             "stage 'asset' naming them."),
        ]
        return pkg

    # ---- asset context: deep state for the named assets ----------------
    if rows:
        pkg["assets"] = _deep_asset_state(storage, rows)
        slots = {}
        for r in rows[:8]:
            try:
                s = storage.asset_slots(r["id"])
                slots[r["name"]] = (s.get("slots") or [])[:40]
            except Exception:
                slots[r["name"]] = []
        pkg["colourSlots"] = slots
    pkg["howToUse"] = [
        "The exact source of each asset is in assets[].source; edit against "
        "it and compile whole documents, never patches.",
        "bounds are in the document's own units; 16 px = 1 metre.",
        "clips listed are what the head revision already carries; the "
        "animation lock's required set is in scope.animLock.",
    ]
    return pkg
