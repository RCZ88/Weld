"""StudioStorage: compile + commit pipeline

Split from the original single-file studio_server.py; the code is unchanged,
only reorganised. See studio/README_STUDIO.md for the module map.
"""

import argparse
import base64
import datetime
import io
import json
import os
import re
import shutil
import sqlite3
import struct
import sys
import urllib.error
import urllib.request
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from studio.compile_bridge import compile_source, db_core, export_artifacts, CompileResult
from studio.dsl import TRACK_KINDS, strip_sentinels
from studio.payload import mesh_payload
from studio.styles import check_style, check_unknown_keys, normalize_style, style_report_block
from studio.util import now_hhmm, now_iso, safe_slug


def _av_counts(result) -> dict:
    """(2026.12.16-7) {av: {bones, clips, fx, sfx}} off the compiled doc -
    the numbers the model cards badge. Non-model tracks get an empty dict
    and the cards simply show nothing."""
    try:
        doc = getattr(result, "doc", None)
        if getattr(result, "kind", "") not in ("model", "prop") or doc is None:
            return {}
        bones = getattr(doc, "bones", None) or {}
        anims = getattr(doc, "anims", None) or {}
        fx = getattr(doc, "fx", None) or {}
        sfx = getattr(doc, "sfx", None) or {}
        return {"av": {"bones": len(bones), "clips": len(anims),
                       "fx": len(fx), "sfx": len(sfx)}}
    except Exception:
        return {}


def _commit_diagnostics(result, status: str, error_count, report: str) -> dict:
    """(2026.12.20-7) THE STRUCTURED DIAGNOSTICS EVERY COMMIT CARRIES.

    `diagnostics: {system: [{line, code, message, fix}], syntax: [...]}`
    rides the commit's params so the repair round, the error center and
    every read op get the exact rows instead of scraping the report text.

    THE LAW THIS ENFORCES: a revision may NEVER be written FAIL with an
    EMPTY error list while `error_count > 0` - the count and the rows come
    from the same doc, and if the rows somehow came back empty the count
    is rewritten to zero and a stub row explains the discrepancy loudly
    (that is a studio bug, and it is reported as one).
    """
    diag = {"system": [], "syntax": []}
    for chan, rows in (("system", getattr(result, "system_errors", None) or []),
                       ("syntax", getattr(result, "syntax_errors", None) or [])):
        for d in rows:
            if isinstance(d, (list, tuple)) and len(d) >= 5:
                diag[chan].append({"line": int(d[1] or 0), "code": str(d[4]),
                                   "message": str(d[2]), "fix": str(d[3])})
    n_rows = len(diag["system"]) + len(diag["syntax"])
    if (status or "").upper().startswith("FAIL") and int(error_count or 0) > 0 \
            and n_rows == 0:
        first = next((l for l in (report or "").splitlines()
                      if "[ERROR]" in l or "[SYNTAX]" in l), "")
        diag["syntax"].append({"line": 0, "code": "DIAG-MISSING",
                              "message": (first.strip() or
                                          f"the revision is FAIL with {error_count} "
                                          "error(s) but the compiler returned no "
                                          "diagnostic rows - report it as a studio bug"),
                              "fix": "the report tab carries the full text"})
    return diag


class CompileMixin:
    """The compile + save doors."""
    """Compile + commit pipeline and artifacts."""

    def strata_geometry_gate(self, project_id: str, track: str, dsl: str,
                             payload: dict = None):
        """THE STRATA GEOMETRY PREFLIGHT (rule strata.geometry.v1).

        Every door that AUTHORS a model revision runs this before
        compiling: when the scope's policy is "boxes" (the studio
        default) and the document declares a non-box primitive, the
        write is REFUSED with the rule, the offending lines and the
        override. Re-filing doors (restore, resize, undo/redo replay,
        part edits, animation merges) pass "geometryGate": False in the
        payload: they re-file EXISTING geometry and are not authoring
        doors, so legacy revisions keep working - the compiler's own
        capability is untouched, exactly as the policy demands.
        """
        payload = payload or {}
        if payload.get("geometryGate") is False:
            return
        if str(track or "").lower() not in ("model", "auto", ""):
            return                      # only the model track is box-only
        try:
            from designbridge import strata_geometry_lint, strata_geometry_refusal
            from studio.dsl import detect_kind_from_source
        except ImportError:
            return
        try:
            kind = detect_kind_from_source(dsl)
        except Exception:
            kind = "model"
        if kind != "model":
            return                      # structures/props/textures pass
        pol = self.resolved_model_geometry(project_id)
        if pol.get("mode") == "any":
            return                      # an operator opened this scope
        violations = strata_geometry_lint(dsl)
        if violations:
            hint = ("set MODEL GEOMETRY to any on this scope (the settings "
                    "page, or a \"model_geometry\":\"any\" scope/customize "
                    "step)")
            raise ValueError(strata_geometry_refusal(violations, hint))




    # ------------------------------------------------------------------
    # DSL EXTRACTION, COMPILATION & ARTIFACT WRITER
    # ------------------------------------------------------------------
    @staticmethod
    def extract_dsl(raw_text: str) -> str:
        if not raw_text:
            return ""
        return strip_sentinels(raw_text).rstrip()



    def _compile_dsl(self, track: str, dsl: str, parent_commit: dict,
                     style: dict = None) -> CompileResult:
        """Compile a revision for real. No guessing, no fabricated PASS.

        The previous build only reached designbridge when the source did NOT
        carry the <<<DESIGN>>> sentinels - which is every revision the UI
        produces - so in practice the compiler never ran and every commit was
        stamped with a hardcoded "compiled cleanly" report. compile_source()
        strips the sentinels itself and always runs the real compiler, so a
        broken design now says so and carries the real diagnostics.
        (2026.12.16-5) The workspace's bank vocabulary rides along, so a
        model's events may reference fx/sfx that live in bank assets.
        """
        try:
            library = self._library_compile_map()
        except Exception:
            library = None
        return compile_source(dsl, style, library=library)



    def _save_thumbnail_file(self, project_id: str, commit_id: str, data_url: str) -> str:
        if not data_url or not data_url.startswith("data:image/png;base64,"):
            return ""
        try:
            b64 = data_url.split(",", 1)[1]
            raw = base64.b64decode(b64)
            cdir = self.projects_dir / project_id / "commits" / commit_id
            cdir.mkdir(parents=True, exist_ok=True)
            (cdir / "thumb.png").write_bytes(raw)
            return f"/api/thumb/{project_id}/{commit_id}"
        except Exception:
            return ""



    def _write_commit_artifacts(self, project_id: str, commit: dict):
        """Persist the revision's on-disk mirror: source, report, metadata.

        Everything heavier - the export set, the preview render, the mesh
        payload - used to be written here too, on EVERY revision, and none of
        it was ever read back: /api/mesh, /api/export and /api/preview all
        recompile from the stored source when asked. That eager pass cost
        ~400 ms and a full export set of disk churn per revision, which is
        why a runbook creating sixty assets took twenty seconds and the
        library folder grew without anyone exporting anything. The mirror
        stays; the derived files are made on demand and cached.
        """
        cdir = self.projects_dir / project_id / "commits" / commit["id"]
        cdir.mkdir(parents=True, exist_ok=True)
        (cdir / "source.dsl").write_text(commit.get("dsl", ""), encoding="utf-8")
        (cdir / "report.txt").write_text(commit.get("report", ""), encoding="utf-8")
        (cdir / "meta.json").write_text(json.dumps(commit, indent=2), encoding="utf-8")



    @staticmethod
    def _slug_for(project_id: str, commit: dict) -> str:
        return safe_slug(f"{project_id}_{commit.get('tag') or commit.get('id')}")



    def _write_project_manifest(self, project_id: str):
        # Full, not slim: this file is the on-disk mirror of one asset, so
        # it carries that asset's whole revision history by design.
        #
        # (2026.12.23-7) ...AND ITS META. The operator's words: the
        # sequential animations have to be "SAVED PROPERLY" and be "PART
        # OF THE MODEL THING" - and this file, the on-disk truth a lost
        # studio.db is rebuilt from, dropped them, because the bootstrap
        # it read never carried asset_meta. The full form now ships two
        # additive keys with every project: `meta` (the parsed values -
        # the anim_combos sequences, the block plan, every per-asset
        # key) and `metaCounts` (which keys exist and how much they
        # hold). Nothing else needed changing here: the full bootstrap is
        # the one thing this file writes, so the meta rides along and
        # sync_disk_projects (backup.py) imports it back absent-only.
        boot = self.get_bootstrap_state(full_ids=[project_id])
        proj = boot["projects"].get(project_id)
        if not proj:
            return
        pdir = self.projects_dir / project_id
        pdir.mkdir(parents=True, exist_ok=True)
        (pdir / "manifest.json").write_text(json.dumps(proj, indent=2), encoding="utf-8")



    # ------------------------------------------------------------------
    # PROJECT CRUD, BRANCH, COMMIT & CHAT HISTORY MUTATIONS
    # ------------------------------------------------------------------
    # ------------------------------------------------------------------
    # REUSE LIBRARY, TRACK SWITCHING, BULK CREATE & BULK EXPORT
    # ------------------------------------------------------------------
    # ------------------------------------------------------------------
    # BULK RENAME - a JSON mapping, and the prompt that produces one
    # ------------------------------------------------------------------
    def selfcheck_brief(self, payload: dict) -> dict:
        """The text that turns a blind model into one that checks its own work.

        Everything the reviews asked for already existed; it was simply on the
        wrong side of a copy-paste boundary. This hands the model the compiler
        and tells it how to run it, with the brief's own complexity, palette
        and target size filled in so the checks are the real ones.
        """
        style = normalize_style(payload.get("style"))
        lock = payload.get("palette") or []
        if isinstance(lock, str):
            lock = [c.strip() for c in lock.split(",") if c.strip()]
        size = (payload.get("size") or "").strip()
        pid = (payload.get("projectId") or "").strip()
        kind = (payload.get("kind") or payload.get("track") or "model").lower()
        if kind not in TRACK_KINDS:
            kind = "model"

        flags = [f"--complexity {style['complexity']}"]
        if lock:
            flags.append('--palette "' + ",".join(lock[:24]) + '"')
        if size:
            flags.append(f"--size {size}")
        flags.append("--sheet look.png")
        flag_line = " \\\n    ".join(flags)

        name = (pid or "doc")
        ext = ".sb" if kind == "structure" else ".db"
        files = ("three files: designbridge.py (the compiler), structurebridge.py "
                 "(the building compiler) and dbcheck.py (everything they do not\ncheck)"
                 if kind == "structure" else
                 "two files: designbridge.py (the compiler this project uses) and\n"
                 "dbcheck.py (everything the compiler does not check)")
        return {"ok": True, "prompt": f"""BEFORE YOU ANSWER: CHECK YOUR OWN WORK

You have {files}. Plain Python, standard
library only, nothing to install. Put them in your working folder.

Write your document to a file, compile it, read what comes back, fix it, and
repeat. Nobody sees the rounds you throw away - only the document that passes.

    # write the document
    cat > {name}{ext} <<'END'
    ...your design document...
    END

    # does it compile? what does it look like?
    python3 {"structurebridge.py check" if kind == "structure" else "designbridge.py check"} {name}{ext}

    # the things nobody can hold in their head
    python3 dbcheck.py {name}{ext} \\
    {flag_line}

The first command prints every error with a fix hint, the bone tree, the size,
and three ASCII silhouettes - a real projection of the geometry, so a part in
the wrong place shows up there.

The second checks what it cannot: boxes per bone against the cap, the total
against the budget, bones parented to nothing that will not move when the body
does, boxes below the ground or floating unattached, colours outside the locked
palette (and the nearest one that is allowed), the bounding box against the
brief, and two animation keys for one bone at one time.

look.png is four camera angles in one image. If you can see images, open it.
One view is not enough - a lens and the hood over it can point opposite ways
and look perfectly fine from the front.

Stop when dbcheck prints READY. Then send the document, and only the document,
in one fenced block.

The budget figures are not advice. The studio runs these same checks when your
document arrives, so a document that fails here fails there too.
"""}



    def _compile_raw(self, track: str, dsl: str, style=None) -> dict:
        """Compile one document and return its diagnostics, nothing saved.

        Shared by the normal revision round and by REPLACE-THE-HEAD: both
        want the same measured geometry and the same report blocks, they
        just file the result differently. The full CompileResult is
        stashed on `self._last_compile_result` so the caller can persist
        the structured diagnostics (2026.12.20-7).
        """
        try:
            result = self._compile_dsl(track, dsl, None, style)
            self._last_compile_result = result
            status, report = result.status, result.report
            errors, bounds, struct, anim = result.errors, result.bounds, result.struct, result.anim
            style = normalize_style(style)
            try:
                issues = check_style(result, style)
                ghosts = check_unknown_keys(dsl)
                report = report.rstrip() + "\n" + style_report_block(issues, style)
                if ghosts:
                    report += ("\nIGNORED ATTRIBUTES - the parser accepted these and "
                               "then discarded them:\n")
                    for sev, msg, fix in ghosts:
                        report += f"  [{sev}] {msg}\n         WHY: {fix}\n"
            except Exception as exc:
                report = report.rstrip() + f"\n\nSTUDIO STYLE CHECK\n  could not run: {exc}\n"
            return {"status": status, "report": report, "errors": errors,
                    "bounds": bounds, "struct": struct, "anim": anim}
        except Exception as exc:
            self._last_compile_result = None
            return {
                "status": "FAIL", "errors": 1, "bounds": "-", "struct": "-",
                "anim": "static",
                "report": (
                    "STATUS: FAIL   1 error(s)\n\nERRORS\n"
                    f"  [ERROR] input: {exc}\n"
                    "          FIX: check the document against the grammar in the Step 1 prompt\n"
                ),
            }

    def replace_head_commit(self, payload: dict) -> dict:
        """REPLACE the head revision's source with this document, in place.

        The other doors a pasted answer has (new version, new copy) ADD
        history; this one OVERWRITES the head revision the asset already
        has - same revision slot, same tag, new source, new report, new
        date. That is what "replace the existing model" means: the model
        on file IS the imported document now, and no extra revision row
        appears. The old source is kept in chat_history, so nothing is
        truly lost.
        """
        project_id = payload["projectId"]
        raw_response = payload.get("rawAiResponse", "")
        note = (payload.get("note") or "Replaced by intake").strip()
        # What is being overwritten, captured BEFORE the update - Ctrl+Z puts
        # this exact revision back (2026.12.5-2).
        prev_head_row = self._capture_head_row(project_id)
        from studio.dsl import parse_ai_signature, parse_asset_notes, document_name as _doc_name
        _ai_sig = parse_ai_signature(raw_response)
        _ai_notes = parse_asset_notes(raw_response)
        dsl = self.extract_dsl(raw_response)
        if not dsl:
            raise ValueError("No DSL content found in AI response")
        # The geometry preflight: replace is an authoring door when it
        # comes from intake (a pasted answer), a re-filing door when it
        # replays an old op (clipboard) - which says so in the payload.
        with self._connect() as _g:
            _row = _g.execute("SELECT track FROM projects WHERE id=?",
                              (project_id,)).fetchone()
        self.strata_geometry_gate(project_id, _row["track"] if _row else "",
                                  dsl, payload)
        try:
            _nm = (_doc_name(dsl) or "").lower()
        except Exception:
            _nm = ""
        _ai_note = _ai_notes.get(_nm, "") if _nm else ""
        if not _ai_note and len(_ai_notes) == 1:
            _ai_note = next(iter(_ai_notes.values()))
        if _ai_note:
            note = _ai_note
        ts = now_iso()
        with self._connect() as conn:
            proj = conn.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
            if not proj:
                raise ValueError("Project not found")
            head = conn.execute(
                "SELECT id, tag FROM commits WHERE project_id=? AND id=?",
                (project_id, proj["head_commit_id"])).fetchone()
            if not head:
                raise ValueError("The asset has no head revision to replace")
            res = self._compile_raw(proj["track"], dsl, payload.get("style"))
            params = _av_counts(getattr(self, "_last_compile_result", None))
            params["diagnostics"] = _commit_diagnostics(
                getattr(self, "_last_compile_result", None), res["status"],
                res["errors"], res["report"])
            conn.execute(
                """UPDATE commits SET time=?, status=?, note=?, bounds=?, struct=?,
                                       anim=?, errors=?, report=?, dsl=?, params_json=?, created_at=?
                   WHERE id=? AND project_id=?""",
                (now_hhmm(), res["status"], note, res["bounds"], res["struct"],
                 res["anim"], res["errors"], res["report"], dsl,
                 json.dumps(params), ts,
                 head["id"], project_id),
            )
            conn.execute("UPDATE projects SET updated_at=? WHERE id=?", (ts, project_id))
            conn.execute(
                """INSERT INTO chat_history (project_id, branch, commit_id, mode, user_prompt, engineered_prompt, raw_ai_response, extracted_dsl, created_at)
                   VALUES (?, ?, ?, 'replace', ?, '', ?, ?, ?)""",
                (project_id, proj["active_branch"], head["id"],
                 payload.get("userPrompt", ""), raw_response, dsl, ts),
            )
            self._write_commit_artifacts(project_id, {
                "id": head["id"], "tag": head["tag"], "branch": proj["active_branch"],
                "time": now_hhmm(), "status": res["status"], "note": note,
                "bounds": res["bounds"], "struct": res["struct"], "anim": res["anim"],
                "errors": res["errors"], "params": {}, "report": res["report"],
                "dsl": dsl, "thumbnail": "",
            })
        self._write_project_manifest(project_id)
        # ONE replace, ONE undo step (2026.12.5-2): the overwritten head's
        # row goes back whole; redo replaces it again from the stored answer.
        if not getattr(self, "_journal_suppress", False):
            try:
                self.journal(
                    "replace", f"replaced head of {proj['name']} ({head['tag']})",
                    {"op": "restore_heads",
                     "list": [{"projectId": project_id, "row": prev_head_row}]},
                    {"op": "replace_head_again", "payload": dict(payload)})
            except Exception:
                pass
        if _ai_sig:
            try:
                self.record_provenance([project_id], _ai_sig, note or "replaced head")
            except Exception:
                pass
        return {"projectId": project_id, "commitId": head["id"], "tag": head["tag"],
                "status": res["status"], "errors": res["errors"]}

    def compile_and_save(self, payload: dict) -> dict:
        project_id = payload["projectId"]
        raw_response = payload.get("rawAiResponse", "")
        user_prompt = payload.get("userPrompt", "")
        engineered_prompt = payload.get("engineeredPrompt", "")
        mode = payload.get("mode", "edit")
        style_lock_at_compile = (payload.get("styleLock") or "").strip()
        # The signature, when the answer carries one, becomes this
        # revision's provenance; the AI's own one-liner is resolved after
        # the DSL is extracted (it knows the document's name).
        from studio.dsl import parse_ai_signature, parse_asset_notes
        _ai_sig = parse_ai_signature(raw_response)
        _ai_notes = parse_asset_notes(raw_response)
        note = (payload.get("note") or user_prompt[:52]
                or "Compiled AI DSL revision").strip()
        auto_fork = bool(payload.get("autoFork", False))
        thumb_data_url = payload.get("thumbnail", "")

        dsl = self.extract_dsl(raw_response)
        if not dsl:
            raise ValueError("No DSL content found in AI response")
        # The geometry preflight runs on every AUTHORING door: the paste
        # door, the plan compile step, intake. Re-filing doors opt out in
        # their payload (see strata_geometry_gate).
        with self._connect() as _g:
            _row = _g.execute("SELECT track FROM projects WHERE id=?",
                              (project_id,)).fetchone()
        self.strata_geometry_gate(project_id, _row["track"] if _row else "",
                                  dsl, payload)
        # The model's own one-liner for THIS asset (under its '## name'
        # header) beats every generic label for the revision note.
        try:
            from studio.dsl import document_name as _doc_name
            _nm = (_doc_name(dsl) or "").lower()
        except Exception:
            _nm = ""
        _ai_note = _ai_notes.get(_nm, "") if _nm else ""
        if not _ai_note and len(_ai_notes) == 1:
            _ai_note = next(iter(_ai_notes.values()))
        if _ai_note:
            note = _ai_note

        ts = now_iso()
        with self._connect() as conn:
            proj = conn.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
            if not proj:
                raise ValueError("Project not found")
            seq = conn.execute("SELECT COALESCE(MAX(seq),0)+1 AS s FROM commits WHERE project_id=?", (project_id,)).fetchone()["s"]
            target_branch = proj["active_branch"]
            if auto_fork:
                palette = ["#10b981", "#38bdf8", "#f59e0b", "#e879f9", "#fb7185"]
                b_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM branches WHERE project_id=?", (project_id,)).fetchone()["cnt"]
                target_branch = f"iter/{seq}"
                conn.execute(
                    "INSERT INTO branches (project_id, name, color, head_commit_id, created_at) VALUES (?, ?, ?, ?, ?)",
                    (project_id, target_branch, palette[b_cnt % len(palette)], proj["head_commit_id"], ts),
                )

            # Real compile. Bounds, structure and status all come from the
            # compiled document, so the diagnostics panel reports measured
            # geometry instead of copying the parent commit's numbers forward.
            try:
                result = self._compile_dsl(proj["track"], dsl, None, payload.get("style"))
                status, report = result.status, result.report
                errors, bounds, struct, anim = result.errors, result.bounds, result.struct, result.anim
                # Re-measure against the declared shape budget and append the
                # findings to the report. Style issues never change PASS/FAIL -
                # they are the operator's own budget, not a compiler error.
                style = normalize_style(payload.get("style"))
                try:
                    issues = check_style(result, style)
                    # Attributes the compiler quietly dropped. Reported even
                    # when style enforcement is off, because this is not a
                    # budget preference - it is work that silently did nothing.
                    ghosts = check_unknown_keys(dsl)
                    report = report.rstrip() + "\n" + style_report_block(issues, style)
                    if ghosts:
                        report += ("\nIGNORED ATTRIBUTES - the parser accepted these and "
                                   "then discarded them:\n")
                        for sev, msg, fix in ghosts:
                            report += f"  [{sev}] {msg}\n         WHY: {fix}\n"
                except Exception as exc:
                    report = report.rstrip() + f"\n\nSTUDIO STYLE CHECK\n  could not run: {exc}\n"

                # The animation lock is only a lock if the report judges
                # against it: which required clips this revision carries and
                # which are still missing, straight off the compiled doc.
                try:
                    if result.ok and result.kind == "model":
                        lock = self.resolved_anim_lock(project_id)
                        if lock.get("clips"):
                            have = set((getattr(result.doc, "anims", None) or {}).keys())
                            want = [c["name"] for c in lock["clips"]]
                            missing = [c for c in want if c not in have]
                            lines = [f"\nSTUDIO ANIMATION LOCK ({lock.get('fromLabel') or 'folder'})",
                                     f"  required: {', '.join(want)}"]
                            for c in lock["clips"]:
                                mark = "have" if c["name"] in have else "MISSING"
                                if c.get("desc"):
                                    lines.append(f"  [{mark}] {c['name']} - {c['desc']}")
                                else:
                                    lines.append(f"  [{mark}] {c['name']}")
                            if lock.get("notes"):
                                lines.append("  NOTES: " + lock["notes"])
                            if missing:
                                lines.append(f"  {len(missing)} of {len(want)} required clip(s) still missing -"
                                             " ANIMATE the asset to finish it (the lock's"
                                             " descriptions are already in that prompt).")
                            else:
                                lines.append("  all required clips present.")
                            report = report.rstrip() + "\n" + "\n".join(lines) + "\n"
                except Exception:
                    pass
            except Exception as exc:
                status, errors = "FAIL", 1
                bounds, struct, anim = "-", "-", "static"
                # (2026.12.19) The compiler can RAISE instead of returning a
                # FAIL doc (a malformed tuple, an unpack error). `result`
                # must still exist or the commit row below dies on an
                # UnboundLocalError - which meant a document that crashed
                # the compiler was never filed at all, diagnostics and all.
                # _av_counts(None) is {} (its own guard), so the commit is
                # written as FAIL with the real error in the report.
                result = None
                report = (
                    "STATUS: FAIL   1 error(s)\n\nERRORS\n"
                    f"  [ERROR] input: {exc}\n"
                    "          FIX: check the document against the grammar in the Step 1 prompt\n"
                )

            br_commits = conn.execute(
                "SELECT COUNT(*) AS cnt FROM commits WHERE project_id=? AND branch=?", (project_id, target_branch)
            ).fetchone()["cnt"]
            tag = f"v{br_commits + 1}" if target_branch == "main" else f"{target_branch.split('/')[-1][:4]}-{br_commits + 1}"
            new_id = "c" + uuid.uuid4().hex[:6]
            thumb_url = self._save_thumbnail_file(project_id, new_id, thumb_data_url)

            commit_obj = {
                "id": new_id, "tag": tag, "branch": target_branch,
                "parentId": proj["head_commit_id"], "mergeParentId": None,
                "time": now_hhmm(), "status": status, "note": note,
                "bounds": bounds, "struct": struct,
                "anim": anim, "errors": errors,
                # (2026.12.16-7) THE AUDIOVISUAL COUNTS ride the commit's
                # params, so the library cards can badge BONES / CLIPS / FX /
                # SFX without fetching a mesh payload per row.
                # (2026.12.20-7) THE STRUCTURED DIAGNOSTICS ride too - the
                # exact {line, code, message, fix} rows for the repair
                # round and the error center, and the guarantee that a
                # FAIL revision NEVER carries an empty error list while
                # its error_count says otherwise.
                "params": {**(_av_counts(result)),
                           "diagnostics": _commit_diagnostics(
                               result, status, errors, report)},
                "report": report, "dsl": dsl, "thumbnail": thumb_url,
            }

            conn.execute(
                """INSERT INTO commits (id, project_id, seq, tag, branch, parent_id, merge_parent_id,
                                        time, status, note, bounds, struct, anim, errors, params_json, report, dsl, thumbnail, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    new_id, project_id, seq, tag, target_branch, proj["head_commit_id"],
                    commit_obj["time"], status, note, commit_obj["bounds"], commit_obj["struct"],
                    # (2026.12.16-7) the audiovisual counts ride every
                    # commit - this insert hardcoded "{}" like the first-
                    # commit one did.
                    commit_obj["anim"], errors,
                    json.dumps(commit_obj.get("params") or {}),
                    report, dsl, thumb_url, ts,
                ),
            )
            conn.execute(
                "UPDATE branches SET head_commit_id=? WHERE project_id=? AND name=?",
                (new_id, project_id, target_branch),
            )
            conn.execute(
                "UPDATE projects SET active_branch=?, head_commit_id=?, updated_at=? WHERE id=?",
                (target_branch, new_id, ts, project_id),
            )
            conn.execute(
                """INSERT INTO chat_history (project_id, branch, commit_id, mode, user_prompt, engineered_prompt, raw_ai_response, extracted_dsl, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (project_id, target_branch, new_id, mode, user_prompt, engineered_prompt, raw_response, dsl, ts),
            )
            self._write_commit_artifacts(project_id, commit_obj)

            # An asset created without a name adopts the one the AI wrote into
            # the document, so nobody has to invent a name before the thing
            # exists. Only ever applied while the name is still a placeholder.
            if status == "PASS" and str(proj["name"]).startswith("untitled_"):
                try:
                    doc_name = (getattr(result.doc, "name", "") or "").strip()
                except Exception:
                    doc_name = ""
                if doc_name:
                    nice = safe_slug(doc_name)
                    taken = {r["name"] for r in conn.execute(
                        "SELECT name FROM projects WHERE id != ?", (project_id,)).fetchall()}
                    if nice in taken:
                        nice = f"{nice}_{uuid.uuid4().hex[:3]}"
                    conn.execute("UPDATE projects SET name=?, updated_at=? WHERE id=?",
                                 (nice, ts, project_id))

        self._write_project_manifest(project_id)
        # ONE take, ONE undo step (2026.12.5-2): the revision just stacked
        # on top lifts off again with Ctrl+Z and re-applies with Ctrl+Y.
        # The redo restores the EXACT commit row (same id, same bytes) -
        # recompiling would mint a new id and leave the next undo aiming at
        # a revision that no longer exists. Suppressed callers (an intake
        # round, a redo replay) file their own composite entry instead.
        if not getattr(self, "_journal_suppress", False):
            try:
                with self._connect() as conn:
                    _row = conn.execute("SELECT * FROM commits WHERE id=? AND project_id=?",
                                        (new_id, project_id)).fetchone()
                _row = {k: _row[k] for k in _row.keys()} if _row else {}
                self.journal(
                    "take", f"new take on {proj['name']} ({tag})",
                    {"op": "drop_commits",
                     "list": [{"projectId": project_id, "commitId": new_id}]},
                    {"op": "restore_commit", "projectId": project_id, "row": _row})
            except Exception:
                pass
        # A signed single answer stamps the asset it revised, exactly like
        # a signed plan or a signed batch would.
        if _ai_sig:
            try:
                self.record_provenance([project_id], _ai_sig,
                                       note or user_prompt[:80] or "pasted revision")
            except Exception:
                pass
        boot = self.get_bootstrap_state(full_ids=[project_id])
        if _ai_sig:
            boot["signature"] = _ai_sig
        return boot
