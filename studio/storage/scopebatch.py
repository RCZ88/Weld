"""StudioStorage: the SCOPE & BATCH module (2026.12.16-7)

"Mixing folder-wide batch operations into the single-asset BUILD tab
causes accidental overwrites and UI clutter. Isolating this into a
dedicated top-level Studio view gives you deterministic control over
recursion depth and per-category fulfillment."

Two doors, both folder-rooted with an explicit recursion depth:

  scope_batch_audit   - the four fulfillment categories, AUDITED, nothing
                        written: Texture Slotmaps / Animation Fulfillment /
                        VFX & SFX Fulfillment / Style & Budget Audit.

  compile_folder_scope - COMPILE SCOPE: every asset under the folder (to
                        depth) re-verified in DEPENDENCY ORDER - textures
                        first, then sound/vfx banks, then models, props,
                        structures and flora - so a model's fx=/sfx=
                        references resolve against the freshly compiled
                        banks, exactly like a batch intake orders them.

The audit reuses the studio's own judges (anim_coverage, the compile
reports, the resolved scope ladder); it invents none of its own verdicts.
"""

from __future__ import annotations

import re

from studio.util import now_iso

# The dependency classes, in compile order. A batch that pastes a texture,
# a bank and a model must compile the texture before the bank (bank
# nothing) and both before the model (its events reference the bank), so
# the classes are ordered and each class sorts by name for determinism.
DEPENDENCY_CLASSES = [
    ("texture",),
    ("sfx", "vfx"),
    ("model", "prop", "structure", "flora"),
]


def _depth_ok(folder: str, target: str, depth: int) -> bool:
    """Is `target` inside `folder` within `depth` levels?"""
    if not folder:
        return True          # the root: everything is in scope
    if target == folder:
        return True
    if not target.startswith(folder + "/"):
        return False
    if depth >= 99:
        return True
    rest = target[len(folder) + 1:]
    return rest.count("/") + 1 <= depth


class ScopeBatchMixin:
    """Folder-rooted audits and the dependency-ordered scope compile."""

    def _scope_batch_assets(self, folder: str, depth: int) -> list:
        """The assets a SCOPE & BATCH run covers: head revision, kind and
        folder resolved per asset, in dependency order."""
        boot = self.get_bootstrap_state()
        from studio.dsl import detect_kind_from_source
        rows = []
        for pid, p in (boot.get("projects") or {}).items():
            f = (p.get("folder") or "")
            if not _depth_ok(folder, f, depth):
                continue
            try:
                head = (p.get("commits") or [{}])[-1]
            except Exception:
                head = {}
            dsl = head.get("dsl") or ""
            kind = detect_kind_from_source(dsl) or (p.get("track") or "model")
            if kind == "auto":
                kind = "model"
            rows.append({"id": pid, "name": p.get("name") or pid,
                         "folder": f, "kind": kind,
                         "head": head.get("id") or p.get("headCommitId") or "",
                         "status": head.get("status") or "",
                         "dsl": dsl})
        def rank(r):
            for i, classes in enumerate(DEPENDENCY_CLASSES):
                if r["kind"] in classes:
                    return (i, r["name"].lower())
            return (len(DEPENDENCY_CLASSES), r["name"].lower())
        rows.sort(key=rank)
        return rows

    def scope_batch_audit(self, payload: dict) -> dict:
        """The four fulfillment categories for one folder + depth, audited
        with nothing written."""
        folder = (payload.get("folder") or "").strip().strip("/")
        try:
            depth = int(payload.get("depth", 0))
        except (TypeError, ValueError):
            depth = 0
        assets = self._scope_batch_assets(folder, depth)
        folders = sorted({a["folder"] for a in assets})
        out = {
            "ok": True, "folder": folder, "depth": depth,
            "matchedFolders": len([f for f in folders if not folder or f == folder or f.startswith(folder + "/")]),
            "matchedAssets": len(assets),
            "assets": assets,
            "shape": self.shape_controls_for_folder(folder),
            "vfxPolicy": self.vfx_policy_for_folder(folder),
            "sfxPolicy": self.sfx_policy_for_folder(folder),
        }

        # ---- ANIMATIONS: the required-clips matrix -------------------
        # Reuses anim_coverage (the anim_lock checklist) against the
        # folder scope, so the audit and the ANIMATE fulfilment door
        # always agree about what is missing.
        model_ids = [a["id"] for a in assets if a["kind"] in ("model", "prop")]
        try:
            cov = self.anim_coverage({"assets": model_ids}) \
                if model_ids else {"rows": []}
        except Exception:
            cov = {"rows": []}
        rows = cov.get("rows") or cov.get("assets") or []
        anim = []
        for r in rows:
            anim.append({
                "id": r.get("id") or r.get("projectId"),
                "name": r.get("name"),
                "folder": r.get("folder") or "",
                "clips": r.get("clips") or [],
                "missing": r.get("missing") or [],
                "status": "complete" if not (r.get("missing") or [])
                          else "incomplete",
            })
        out["animations"] = {
            "rows": anim,
            "incomplete": sum(1 for r in anim if r["status"] == "incomplete"),
        }

        # ---- VFX & SFX: the policy audit ------------------------------
        vfx_pol, sfx_pol = out["vfxPolicy"], out["sfxPolicy"]
        vfx_rows, sfx_rows = [], []
        banks = self.library_bank_defs()
        all_fx_names = set(banks.get("fx") or {})
        all_sfx_names = set(banks.get("sfx") or {})
        for a in assets:
            if a["kind"] == "vfx":
                problems = []
                try:
                    from studio.vfxbank import parse_vfxbank
                    from designbridge import fx_resolved
                    doc = parse_vfxbank(a["dsl"])
                    names = list(doc.fx) + list(doc.groups)
                    for trig in (vfx_pol.get("required_triggers") or []):
                        if not any(n.startswith(trig.rstrip("*")) for n in names):
                            problems.append(f"no cue starts with '{trig}'")
                    cap = vfx_pol.get("max_particles_per_fx")
                    if cap:
                        for nm, d in doc.fx.items():
                            r = fx_resolved(d)
                            if int(r.get("count") or 0) > cap:
                                problems.append(
                                    f"{nm}: {int(r.get('count') or 0)} particles "
                                    f"exceeds the {cap} cap")
                            if vfx_pol.get("palette_allow"):
                                for ck in ("color", "color2"):
                                    c = str(r.get(ck) or "").upper()
                                    if c and c not in vfx_pol["palette_allow"]:
                                        problems.append(
                                            f"{nm}: {ck} {c} is off the scope palette")
                    sc = getattr(doc, "showcase", None) or {}
                    dsm = vfx_pol.get("default_showcase_model")
                    if not sc and dsm:
                        problems.append(f"no showcase (the folder expects {dsm})")
                except Exception as exc:
                    problems.append(f"does not compile: {exc}")
                vfx_rows.append({"id": a["id"], "name": a["name"],
                                 "folder": a["folder"], "cues": True,
                                 "problems": problems[:8],
                                 "status": "ok" if not problems else "issues"})
            if a["kind"] == "sfx":
                problems = []
                try:
                    from studio.soundbank import parse_soundbank
                    from designbridge import sfx_resolved
                    doc = parse_soundbank(a["dsl"])
                    names = list(doc.sfx) + list(doc.groups)
                    for cue in (sfx_pol.get("required_cues") or []):
                        if not any(n.startswith(cue.rstrip("*")) for n in names):
                            problems.append(f"no cue starts with '{cue}'")
                    rng = sfx_pol.get("regular_gain_range")
                    boom = sfx_pol.get("boom_max_gain")
                    dur_cap = sfx_pol.get("impact_max_dur")
                    for nm, d in doc.sfx.items():
                        r = sfx_resolved(d)
                        gain = float(r.get("gain") or 0)
                        if rng and nm.startswith("boom") and boom is None:
                            pass
                        if rng and not nm.startswith("boom") and not (rng[0] <= gain <= rng[1]):
                            problems.append(
                                f"{nm}: gain {gain:.2f} outside {rng[0]:.2f}-{rng[1]:.2f}")
                        if boom is not None and nm.startswith("boom") and gain > boom:
                            problems.append(
                                f"{nm}: boom gain {gain:.2f} over the {boom:.2f} ceiling")
                        if dur_cap and nm.startswith(("hit_", "impact_")) and \
                                float(r.get("dur") or 0) > dur_cap:
                            problems.append(
                                f"{nm}: dur {float(r.get('dur') or 0):.2f}s over "
                                f"the {dur_cap:.2f}s impact cap")
                except Exception as exc:
                    problems.append(f"does not compile: {exc}")
                sfx_rows.append({"id": a["id"], "name": a["name"],
                                 "folder": a["folder"],
                                 "problems": problems[:8],
                                 "status": "ok" if not problems else "issues"})
        # models whose events reference cues no bank defines
        for a in assets:
            if a["kind"] not in ("model", "prop"):
                continue
            refs = set(re.findall(r"\b(?:fx|sfx)=([A-Za-z0-9_\-]+)", a["dsl"]))
            missing = sorted(r for r in refs
                             if r not in all_fx_names and r not in all_sfx_names)
            if missing:
                target = vfx_rows if a["kind"] == "vfx" else None
                (sfx_rows if True else vfx_rows).append({
                    "id": a["id"], "name": a["name"], "folder": a["folder"],
                    "kind": a["kind"],
                    "problems": [f"event names {', '.join(missing[:5])} - "
                                 "no bank in the workspace defines them"],
                    "status": "issues"})
        out["vfxSfx"] = {
            "vfx": vfx_rows, "sfx": sfx_rows,
            "issues": sum(1 for r in vfx_rows + sfx_rows if r.get("status") != "ok"),
            "bankCues": {"fx": sorted(all_fx_names), "sfx": sorted(all_sfx_names)},
        }

        # ---- STYLE & BUDGET: the shape/palette audit -------------------
        budget = out["shape"]
        style_rows = []
        for a in assets:
            if a["kind"] not in ("model", "prop"):
                continue
            problems = []
            try:
                from studio.compile_bridge import compile_source
                result = compile_source(a["dsl"])
                doc = getattr(result, "doc", None)
                if doc is not None:
                    bones = getattr(doc, "bones", None) or {}
                    nbox = 0
                    for b in (bones.values() if isinstance(bones, dict) else bones):
                        nbox += len(getattr(b, "boxes", []) or [])
                    cap = budget.get("max_parts")
                    if cap and nbox > cap:
                        problems.append(f"{nbox} boxes over the {cap}-part budget")
            except Exception:
                problems.append("does not compile")
            if problems:
                style_rows.append({"id": a["id"], "name": a["name"],
                                   "folder": a["folder"], "kind": a["kind"],
                                   "problems": problems[:6], "status": "issues"})
        out["styleBudget"] = {
            "rows": style_rows,
            "issues": len(style_rows),
            "budget": budget,
        }

        # ---- SLOTMAPS: what a batch bind would touch -------------------
        slotmap_assets = []
        by_name = {t["name"]: t for t in self.list_textures()}
        for a in assets:
            if a["kind"] not in ("model", "prop"):
                continue
            try:
                slots = self.asset_slots(a["id"]).get("slots") or []
            except Exception:
                slots = []
            if slots:
                slotmap_assets.append({
                    "id": a["id"], "name": a["name"], "folder": a["folder"],
                    "colours": [{"hex": s.get("hex"), "count": s.get("count", 0),
                                 "bound": bool(s.get("texture"))} for s in slots],
                    "unbound": sum(1 for s in slots if not s.get("texture")),
                })
        out["slotmaps"] = {
            "rows": slotmap_assets,
            "textures": sorted(by_name),
            "unboundTotal": sum(r["unbound"] for r in slotmap_assets),
        }
        return out

    def compile_folder_scope(self, payload: dict) -> dict:
        """COMPILE SCOPE: every asset under folder (to depth) re-verified
        in dependency order - textures, then banks, then geometry. The
        head revision's verdict is refreshed IN PLACE (same revision, new
        status/report), so a scope compile does not bury the history under
        N identical revisions; the dependency order matters because the
        model re-verifies resolve fx=/sfx= against the banks that just
        re-verified."""
        folder = (payload.get("folder") or "").strip().strip("/")
        try:
            depth = int(payload.get("depth", 0))
        except (TypeError, ValueError):
            depth = 0
        assets = self._scope_batch_assets(folder, depth)
        from studio.compile_bridge import compile_source
        results = []
        with self._connect() as conn:
            for a in assets:
                if not a["dsl"].strip():
                    continue
                row = {"name": a["name"], "kind": a["kind"],
                       "folder": a["folder"], "before": a["status"]}
                try:
                    libs = self.library_bank_defs()
                    flat = {"fx": {n: v["def"] for n, v in (libs.get("fx") or {}).items()},
                            "sfx": {n: v["def"] for n, v in (libs.get("sfx") or {}).items()}}
                    result = compile_source(a["dsl"], library=flat)
                    row["after"] = result.status
                    row["errors"] = result.errors
                    row["warnings"] = result.warnings
                    # (2026.12.20-7) NO 20000-CHAR CAP. The slice cut big
                    # bank reports MID-LINE (a 34-effect v2 bank measures
                    # ~27 KB; the cut dropped every effect after #16 with
                    # no marker, and the operator read a complete report).
                    # The full report rides the row AND the commit now;
                    # the report itself is compact enough to transport.
                    row["report"] = result.report
                    # (2026.12.21-3) THE ROWS, NOT THE WALL: a failing row
                    # carries its structured errors (line / message /
                    # FIX) so the receipt can show the reason and COPY
                    # FAILURES can hand the AI a fix package per asset.
                    if result.status != "PASS":
                        from studio.util import parse_report_errors as _pre
                        row["errorRows"] = _pre(result.report)
                    if a["head"]:
                        conn.execute(
                            "UPDATE commits SET status=?, errors=?, report=?, "
                            "bounds=?, struct=?, anim=? WHERE id=?",
                            (result.status, result.errors, result.report,
                             result.bounds, result.struct, result.anim, a["head"]))
                except Exception as exc:
                    row["after"] = "FAIL"
                    row["errors"] = 1
                    row["error"] = str(exc)[:300]
                row["changed"] = row.get("after") != row["before"]
                results.append(row)
            conn.commit()
        # the policy tail: the audit's verdicts after the compile, so the
        # report answers "is the folder compliant NOW" in one read
        audit = None
        try:
            audit = self.scope_batch_audit({"folder": folder, "depth": depth})
        except Exception:
            pass
        return {"ok": True, "folder": folder, "depth": depth,
                "compiled": len(results),
                "changed": sum(1 for r in results if r.get("changed")),
                "failed": sum(1 for r in results if r.get("after") == "FAIL"),
                "results": results,
                "audit": audit,
                "finishedAt": now_iso()}
