"""StudioStorage: intake, rename, bulk actions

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

from studio.dsl import (TRACK_KINDS, detect_kind_from_source, document_name,
                        clean_dsl_text,
                        normalize_folder, parse_ai_signature, parse_asset_notes,
                        split_documents, split_documents_audited,
                        split_typed_blocks)
from studio.util import now_iso


class IntakeMixin:
    """Intake, rename rounds, bulk actions, batches."""




    def rename_brief(self, payload: dict) -> dict:
        """The prompt that teaches a text AI to emit the rename mapping.

        Naming forty assets by hand is the kind of work a language model is
        actually good at, but only if it is told the exact shape to answer in
        and given the real ids - a mapping keyed on invented ids renames
        nothing. So the prompt carries the current inventory and the contract,
        and nothing else.
        """
        scope = (payload.get("scope") or "assets").lower()
        ids = [str(x) for x in (payload.get("ids") or []) if str(x).strip()]
        target = (payload.get("projectId") or "").strip()
        hint = (payload.get("hint") or "").strip()

        with self._connect() as conn:
            if scope == "versions":
                pid = target or (ids[0] if ids else "")
                p = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
                if not p:
                    raise ValueError("Open the asset whose versions you want renamed first.")
                rows = conn.execute(
                    "SELECT id, tag, branch, status, note, struct FROM commits WHERE project_id=? ORDER BY seq",
                    (pid,)).fetchall()
                # A version selection narrows the inventory: asking a model to
                # name forty revisions when three are selected wastes the
                # answer and invites it to rename the wrong ones.
                picked = {str(x) for x in (payload.get("commitIds") or [])}
                if picked:
                    rows = [r for r in rows if r["id"] in picked] or rows
                inv = [f"  {r['tag']:<6} {r['branch']:<10} {r['status']:<5} {r['struct'] or '-':<14} {r['note'] or ''}"
                       for r in rows]
                head = (f"RENAME THE VERSIONS OF {p['name']}\n"
                        f"  {len(rows)} revision(s). A version's note is what the operator reads in the\n"
                        "  history and the branch map, so it must say what changed, not what the asset is.")
                contract = (
                    'ANSWER WITH JSON AND NOTHING ELSE, in one fenced block:\n'
                    '```json\n'
                    '{\n'
                    '  "versions": [\n'
                    '    { "tag": "v3", "note": "wider shoulders, gold visor" },\n'
                    '    { "tag": "v4", "note": "thinner legs", "newTag": "v4-slim" }\n'
                    '  ]\n'
                    '}\n'
                    '```\n'
                    "  tag      which revision to rename - copy it exactly from the list above\n"
                    "  note     the new note. One line, under 60 characters, plain words\n"
                    "  newTag   optional. Only when a label reads better than vN; must stay unique\n"
                    "  Leave out any revision you would not change. Never invent a tag."
                )
            else:
                if ids:
                    rows = conn.execute(
                        f"SELECT * FROM projects WHERE id IN ({','.join('?' * len(ids))})", ids).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM projects ORDER BY name").fetchall()
                if not rows:
                    raise ValueError("Nothing selected to rename.")
                inv = []
                for r in rows:
                    c = conn.execute(
                        "SELECT tag, struct FROM commits WHERE project_id=? ORDER BY seq DESC LIMIT 1",
                        (r["id"],)).fetchone()
                    folder = (r["folder"] if "folder" in r.keys() else "") or "-"
                    inv.append(f"  {r['id']:<22} name={r['name']:<22} track={r['track']:<8} "
                               f"folder={folder:<18} head={c['tag'] if c else '-'} {c['struct'] if c else ''}")
                head = (f"RENAME {len(rows)} ASSET(S)\n"
                        "  An asset's name is a filename: lower snake_case, no spaces, no punctuation\n"
                        "  beyond underscores. It is what every export is called, so it should read as\n"
                        "  what the thing is, not as a sentence about it.")
                contract = (
                    'ANSWER WITH JSON AND NOTHING ELSE, in one fenced block:\n'
                    '```json\n'
                    '{\n'
                    '  "assets": [\n'
                    '    { "id": "untitled_model_9f2a", "name": "slag_crane" },\n'
                    '    { "id": "wall_tile", "name": "soot_concrete_tile", "folder": "STRATA / foundry" }\n'
                    '  ]\n'
                    '}\n'
                    '```\n'
                    "  id      which asset to rename - copy it exactly from the list above\n"
                    "  name    the new name. lower snake_case, 2-4 words, no extension\n"
                    "  folder  optional. Include only when the asset belongs somewhere else\n"
                    "  Leave out any asset you would not change. Never invent an id."
                )

        parts = [
            "You are naming the contents of a game asset repository.",
            "",
            head,
            "",
            "THE INVENTORY - these are the real ids. Copy them exactly.",
            "\n".join(inv),
        ]
        if hint:
            parts += ["", "WHAT THE OPERATOR WANTS", "  " + hint]
        parts += [
            "",
            "HOW TO NAME",
            "  Say what the thing is, at the level someone browsing a folder needs.",
            "  Keep a family consistent: if two assets are parts of one machine, their",
            "  names should sort next to each other.",
            "  Do not number things that are not a sequence, and do not restate the",
            "  track - a model called `drone_model` is saying the same thing twice.",
            "",
            contract,
        ]
        return {"ok": True, "prompt": "\n".join(parts), "scope": scope}



    @staticmethod
    def _parse_rename_json(raw, scope: str) -> list:
        """Read the mapping out of whatever the model actually sent.

        Models wrap JSON in prose and fences, and they pick their own container
        key. Rather than reject that, pull the first JSON object or array out of
        the text and accept any of the shapes a reasonable model would choose,
        including a bare `{"old": "new"}` map.
        """
        text = (raw or "").strip()
        if not text:
            raise ValueError("Nothing pasted.")
        m = re.search(r"```[a-zA-Z0-9_\-]*\n(.*?)```", text, re.S)
        if m:
            text = m.group(1).strip()
        start = min((i for i in (text.find("{"), text.find("[")) if i >= 0), default=-1)
        if start < 0:
            raise ValueError("No JSON found in that text.")
        end = max(text.rfind("}"), text.rfind("]"))
        try:
            data = json.loads(text[start:end + 1])
        except Exception as exc:
            raise ValueError(f"That is not valid JSON: {exc}")

        items = None
        if isinstance(data, list):
            items = data
        elif isinstance(data, dict):
            for key in ("versions", "assets", "renames", "items", "mapping", "projects"):
                if isinstance(data.get(key), list):
                    items = data[key]
                    break
            if items is None:
                nested = data.get("versions") or data.get("assets") or data.get("mapping")
                if isinstance(nested, dict):
                    data = nested
                # A flat {"old": "new"} map.
                items = [{"id": k, "name": v} if scope != "versions" else {"tag": k, "note": v}
                         for k, v in data.items() if isinstance(v, str)]
        if not items:
            raise ValueError("The JSON held no rename entries.")

        out = []
        for it in items:
            if not isinstance(it, dict):
                continue
            if scope == "versions":
                tag = str(it.get("tag") or it.get("version") or it.get("id") or "").strip()
                if not tag:
                    continue
                out.append({
                    "tag": tag,
                    "note": (str(it["note"]).strip() if it.get("note") is not None else None),
                    "newTag": (str(it["newTag"]).strip() if it.get("newTag") else None),
                    "asset": str(it.get("asset") or it.get("projectId") or "").strip(),
                })
            else:
                pid = str(it.get("id") or it.get("projectId") or it.get("asset") or "").strip()
                if not pid:
                    continue
                out.append({
                    "id": pid,
                    "name": (str(it["name"]).strip() if it.get("name") else None),
                    "folder": (str(it["folder"]).strip() if it.get("folder") is not None else None),
                })
        if not out:
            raise ValueError("No usable entries - every one was missing its id or tag.")
        return out



    def rename_commit(self, project_id: str, tag: str, new_tag=None, new_note=None) -> None:
        """Retag or re-note one revision. Tags stay unique inside a project."""
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM commits WHERE project_id=? AND tag=?", (project_id, tag)).fetchone()
            if not row:
                raise ValueError(f"No revision tagged {tag!r}")
            if new_tag and new_tag != tag:
                clash = conn.execute(
                    "SELECT 1 FROM commits WHERE project_id=? AND tag=? AND id<>?",
                    (project_id, new_tag, row["id"])).fetchone()
                if clash:
                    raise ValueError(f"{new_tag!r} is already used in this asset")
                conn.execute("UPDATE commits SET tag=? WHERE id=?", (new_tag, row["id"]))
            if new_note is not None:
                conn.execute("UPDATE commits SET note=? WHERE id=?", (new_note, row["id"]))
            fresh = conn.execute("SELECT * FROM commits WHERE id=?", (row["id"],)).fetchone()
        # meta.json on disk carries the tag and note, so it follows the rename.
        try:
            cdir = self.projects_dir / project_id / "commits" / row["id"]
            if (cdir / "meta.json").is_file():
                meta = json.loads((cdir / "meta.json").read_text(encoding="utf-8"))
                meta["tag"] = fresh["tag"]
                meta["note"] = fresh["note"]
                (cdir / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
        except Exception:
            pass



    def set_commit_label(self, payload: dict) -> dict:
        """Relabel one revision, by id, at any time.

        A note used to be writable only in the moment a revision was created,
        which is the one moment you know least about it. What a revision turned
        out to be is usually clear later, so the label has to stay editable.
        """
        pid = (payload.get("projectId") or "").strip()
        cid = (payload.get("commitId") or "").strip()
        note = payload.get("note")
        tag = (payload.get("tag") or "").strip()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM commits WHERE project_id=? AND id=?", (pid, cid)).fetchone()
            if not row:
                raise ValueError("No such revision")
        # (2026.12.17-1) captured + reversible: the previous tag/note ride
        # the undo op through the generic commit-row restore.
        prev_row = {k: row[k] for k in row.keys()}
        self.rename_commit(pid, row["tag"],
                           tag or None,
                           None if note is None else str(note).strip())
        self.record_action(
            "asset.label", f"label on {row['tag']} of {pid}",
            undo={"op": "restore_commit", "projectId": pid, "row": prev_row},
            redo={"op": "restore_commit", "projectId": pid,
                  "row": {**prev_row, **({"tag": tag} if tag else {}),
                          **({"note": str(note).strip()} if note is not None else {})}},
            project_ids=[pid],
            meta={"commit": cid, "tag": tag, "note": note,
                  "before": {"tag": row["tag"], "note": row["note"]}})
        try:
            self._write_project_manifest(pid)
        except Exception:
            pass
        return self.get_bootstrap_state(full_ids=[pid])



    def apply_rename(self, payload: dict) -> dict:
        """Apply a parsed mapping. Every entry stands or fails on its own."""
        scope = (payload.get("scope") or "assets").lower()
        allowed = {str(x) for x in (payload.get("ids") or []) if str(x).strip()}
        target = (payload.get("projectId") or "").strip()
        ops = self._parse_rename_json(payload.get("json") or payload.get("text"), scope)

        results = []
        touched = set()
        for op in ops:
            try:
                if scope == "versions":
                    pid = op["asset"] or target
                    if not pid:
                        raise ValueError("no target asset")
                    self.rename_commit(pid, op["tag"], op["newTag"], op["note"])
                    touched.add(pid)
                    results.append({
                        "key": f"{pid} {op['tag']}",
                        "to": " · ".join(x for x in (op["newTag"], op["note"]) if x) or "(nothing to change)",
                        "ok": True, "error": "",
                    })
                else:
                    pid = op["id"]
                    if allowed and pid not in allowed:
                        raise ValueError("not in the selection")
                    self.rename_project(pid, op["name"] or "", folder=op["folder"])
                    touched.add(pid)
                    with self._connect() as conn:
                        r = conn.execute("SELECT name, folder FROM projects WHERE id=?", (pid,)).fetchone()
                    results.append({
                        "key": pid,
                        "to": (r["name"] if r else op["name"] or "")
                             + (f" · {op['folder'] or 'unfiled'}" if op["folder"] is not None else ""),
                        "ok": True, "error": "",
                    })
            except Exception as exc:
                results.append({
                    "key": op.get("id") or op.get("tag") or "?",
                    "to": "", "ok": False, "error": str(exc),
                })
        for pid in touched:
            try:
                self._write_project_manifest(pid)
            except Exception:
                pass
        boot = self.get_bootstrap_state(full_ids=list(touched))
        boot["renames"] = results
        return boot



    def bulk_project_action(self, payload: dict) -> dict:
        """Apply one action to a whole selection.

        A selection that can only be exported is half a feature: the reason to
        select eleven assets is usually to move, retrack or delete all eleven.
        Each asset is handled independently so one failure does not abandon the
        rest, and what failed is named.
        """
        ids = [str(x) for x in (payload.get("ids") or []) if str(x).strip()]
        action = (payload.get("action") or "").lower()

        # Renaming a folder is renaming a path prefix: every asset at that
        # path, and everything nested under it, moves together. Folders are
        # not rows in a table - they exist only as the paths assets carry -
        # so this is the one place that has to know about the separator.
        if action == "refolder":
            src = (payload.get("from") or "").strip().strip("/")
            dst = (payload.get("to") or "").strip().strip("/")
            if not src:
                raise ValueError("No folder to rename.")
            if not dst:
                raise ValueError("A folder needs a name. Move assets to Unfiled instead.")
            # One journaled move: the whole folder is one Ctrl+Z, not one per
            # asset inside it.
            out = self.move_folder(src, dst)
            boot = self.get_bootstrap_state()
            boot["done"] = [p for p, x in (boot.get("projects") or {}).items()
                            if (x.get("folder") or "") == dst
                            or (x.get("folder") or "").startswith(dst + "/")]
            boot["failed"] = []
            return boot

        if not ids:
            raise ValueError("Nothing selected.")
        done, failed = [], []
        if action == "delete":
            with self._connect() as conn:
                total = conn.execute("SELECT COUNT(*) AS n FROM projects").fetchone()["n"]
            if len(ids) >= total:
                raise ValueError(
                    f"That would delete every asset in the workspace ({total}). "
                    "Leave at least one behind."
                )
            # A selection delete is ONE undoable step, not one per asset.
            boot = self.delete_projects_journaled(ids)
            boot["done"] = ids
            boot["failed"] = []
            return boot
        for pid in ids:
            try:
                if action == "move":
                    self.rename_project(pid, "", folder=(payload.get("folder") or ""))
                elif action == "track":
                    self.set_project_track({"projectId": pid, "track": payload.get("track")})
                else:
                    raise ValueError(f"Unknown action {action!r}")
                done.append(pid)
            except Exception as exc:
                failed.append(f"{pid}: {exc}")
        boot = self.get_bootstrap_state(full_ids=list(done))
        boot["done"] = done
        boot["failed"] = failed
        return boot



    def batch_folder(self, base: str, label: str = "") -> tuple:
        """A dated subfolder for one import, so a batch stays together.

        Everything pasted in one go used to scatter into whatever folder was
        selected, mixed in with work from days ago. A batch now gets its own
        folder named for when it arrived, which is also the grouping the
        sidebar shows.
        """
        stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H%M")
        slug = "".join(ch if (ch.isalnum() or ch in "-_") else "-"
                       for ch in (label or "")).strip("-")
        name = f"batch_{stamp}" + (f"_{slug[:24]}" if slug else "")
        path = normalize_folder(f"{base}/{name}" if base else name)
        self._remember_folder(path)
        return path, f"bat_{uuid.uuid4().hex[:8]}"



    def stamp_batch(self, ids: list, batch_id: str, folder: str, label: str = "") -> None:
        info = {"id": batch_id, "folder": folder, "label": label, "at": now_iso(),
                "size": len(ids)}
        for pid in ids:
            self.set_meta(pid, "batch", info)



    def list_batches(self) -> list:
        """Every import group, newest first."""
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT project_id, value_json FROM asset_meta WHERE key='batch'").fetchall()
        groups = {}
        for r in rows:
            try:
                d = json.loads(r["value_json"])
            except Exception:
                continue
            g = groups.setdefault(d.get("id", "?"), {
                "id": d.get("id", "?"), "folder": d.get("folder", ""),
                "label": d.get("label", ""), "at": d.get("at", ""), "assets": []})
            g["assets"].append(r["project_id"])
        out = sorted(groups.values(), key=lambda g: g["at"], reverse=True)
        for g in out:
            g["size"] = len(g["assets"])
        return out



    def intake_documents(self, payload: dict, progress=None) -> dict:
        """Take a pasted blob of AI output and file every document in it.

        This is the other half of the round trip. The prompt goes out in one
        copy; the answer can come back carrying six assets or three takes on
        one, and until now each had to be pasted separately. Every document is
        compiled for real, and a document that fails is still filed with its
        diagnostics rather than dropped - a failed revision is information.

        `progress(done, total, label)` (2026.12.6-1) is optional: the intake
        JOB thread passes one so the UI can say WHICH document is compiling
        and how many are left - a batch import is one-by-one work and now
        shows it. Direct callers pass nothing and nothing changes.

        Routing, by `mode`:
          auto     - a document whose name matches an existing asset needs a
                     DECISION (below); anything else becomes a new asset.
          versions - every document becomes a successive version of one asset,
                     in the order pasted. Several takes on the same thing.
          assets   - every document becomes its own new asset.

        DUPLICATE NAMES, mode=auto. A name that matches an existing asset used
        to silently become its next version - replacing the head wherever the
        asset was, without asking. Not any more. `dup` says what to do:
          ask     - (the default) nothing is written; the response carries
                    needsDecision + the collisions, and the UI asks:
                    REPLACE (overwrite the head in place), new version
                    (add one on top), a new copy, or skip.
          replace - every collision's HEAD REVISION is overwritten by its
                    document, in place (same tag, new source).
          version - every collision becomes a new version of the asset.
          copy    - every collision becomes a NEW asset named <name>_2,
                    <name>_3 ... - the original is never touched.
          skip    - collisions are reported and not filed.
        `decisions` overrides per document:
        {"<name>": "replace"|"version"|"copy"|"skip"}.
        The same decision can be applied to the whole batch in one re-send.
        Each collision row carries the existing asset's folder, head tag,
        head date and head status, so the dialog can say exactly WHAT is
        being replaced and WHERE it lives.
        """
        text = payload.get("text") or ""
        mode = (payload.get("mode") or "auto").lower()
        if mode not in ("auto", "versions", "assets"):
            mode = "auto"
        dup = str(payload.get("dup") or "ask").strip().lower()
        if dup not in ("ask", "replace", "version", "copy", "skip"):
            dup = "ask"
        decisions = payload.get("decisions") or {}
        if not isinstance(decisions, dict):
            decisions = {}
        decisions = {str(k).lower(): str(v).lower() for k, v in decisions.items()
                     if str(v).lower() in ("replace", "version", "copy", "skip")}
        folder = normalize_folder(payload.get("folder"))
        # One import, one dated folder, so a batch stays together instead of
        # scattering into whatever folder happened to be selected.
        batch_id = ""
        if payload.get("groupBatch"):
            folder, batch_id = self.batch_folder(folder, payload.get("batchLabel") or "")
        track = (payload.get("track") or "auto").lower()
        if track not in TRACK_KINDS and track != "auto":
            track = "auto"
        target = (payload.get("projectId") or "").strip()
        note = (payload.get("note") or "").strip()

        # (2026.12.19-5) THE AUDITED, TYPED SPLIT. The splitter reports its
        # OWN failures beside the documents (systemDiagnostics, the studio's
        # channel), and every document now arrives carrying its own TYPE
        # and declared ID from its own first line - a vfxbank is filed as
        # a vfxbank, never "a model" because a generic reader guessed.
        blocks, system_diags = split_typed_blocks(text)
        docs = [b["body"] for b in blocks]
        block_types = {pos: (b.get("type") or "") for pos, b in enumerate(blocks)}
        # (2026.12.20-7) REJECTED HEADERS (`prop`/`props`): the block is
        # recovered for the receipt but NOTHING is filed - the row says
        # exactly why, in the error text, so the round can be re-pasted with
        # `model`/`design` headers. Never a silent skip. `heads` carries
        # the ORIGINAL header word (before the cleaner can strip it) so the
        # refusal names what the model actually wrote.
        block_rejects = {pos: (b.get("reject") or "") for pos, b in enumerate(blocks)}
        block_heads = {pos: (b.get("head") or "") for pos, b in enumerate(blocks)}
        if not docs:
            raise ValueError(
                "No design documents found in that text. A document starts with "
                "`model`, `design`, `texture`, `structure` or `flora` (a bank "
                "opens with `soundbank`/`vfxbank`), ideally inside a fenced "
                "block."
            )
        # KEEP ONLY THE DSL. A pasted .txt round carries the AI's chatter -
        # "Here are the 4 models", "1. tower - the keep", "Batch count: 4" -
        # and the compiler reads those as broken statements. The cleaner
        # keeps each document's real lines and drops everything whose first
        # word is not one of ours, and SAYS how much went (clean=false keeps
        # every line, for the rare paste where the prose was wanted).
        clean_mode = str(payload.get("clean", "true")).strip().lower() \
            not in ("false", "0", "no", "off")
        cleaned_lines = 0
        # (2026.12.19) PER-DOCUMENT dropped counts, so the receipt can say
        # WHICH document lost lines - one aggregate for the whole paste hid
        # a flora document stripped to its skeleton behind three chatter
        # lines dropped off a model. Keyed on the paste position; the sort
        # below carries the position along so the count follows its own
        # document into the result rows.
        dropped_by_pos = {}
        if clean_mode:
            cleaned_docs = []
            for pos, d in enumerate(docs):
                c, n = clean_dsl_text(d)
                cleaned_lines += n
                cleaned_docs.append(c if c.strip() else d)
                if c.strip():
                    dropped_by_pos[pos] = n
            docs = cleaned_docs
        # The AI's own commentary: the one-line summary under each
        # '## <asset>' header, the deviations, and - when it signs its
        # work - the signature object. These become the revision notes
        # (so the history says what the MODEL said, not 'Intake 3 of 4')
        # and the provenance stamp (so 'which AI made this' has an answer
        # for pasted answers, not only for plans).
        ai_notes = parse_asset_notes(text)
        ai_sig = parse_ai_signature(text)
        # The REQUIRED provenance the operator fills in the intake popup
        # (WHICH AI / WHICH CHAT) beats whatever the pasted text carried -
        # the field exists so a source can be traced even when the model
        # never signed its own reply.
        if isinstance(payload.get("signature"), dict) and payload["signature"]:
            ai_sig = ai_sig if isinstance(ai_sig, dict) else {}
            for k, v in payload["signature"].items():
                if v:
                    ai_sig[str(k)] = str(v)[:400]
            ai_sig["by"] = str(ai_sig.get("by") or payload["signature"].get("by")
                               or ai_sig.get("model") or "operator")[:80]
        if len(docs) > 24:
            raise ValueError(f"{len(docs)} documents is more than one intake should carry. Keep it under 24.")

        # (2026.12.16-7) MIXED BATCHES, IN DEPENDENCY ORDER. A paste may
        # carry "3 models + 4 structures + 2 textures + 1 vfxbank + 1
        # soundbank" - the compiler must not fail on the mix, and the
        # ORDER matters: textures first (banks and models reference them),
        # then the banks (a model's fx=/sfx= resolve against them), then
        # the geometry, and a strata.slotmap.v2 JSON LAST (it binds onto
        # the models that just compiled). Classes sort, names keep order.
        from studio.extract import _looks_like_slotmap as _is_slotmap
        from studio.dsl import detect_kind_from_source as _dk
        _CLASS_ORDER = {"texture": 0, "sfx": 1, "vfx": 1, "model": 2,
                        "prop": 2, "structure": 2, "flora": 2}
        slotmap_docs, dsl_docs = [], []
        for pos, d in enumerate(docs):
            t = d.strip()
            if t.startswith("{"):
                try:
                    import json as _json
                    got = _json.loads(t)
                except Exception:
                    got = None
                if isinstance(got, dict) and (
                        str(got.get("format") or "").startswith("strata.slotmap")
                        or _is_slotmap(got)):
                    slotmap_docs.append(d)
                    continue
            dsl_docs.append((pos, d))
        # Stable within a class: original paste position, not name, so
        # "versions" mode keeps its paste order semantics per asset.
        dsl_docs.sort(key=lambda pd: (_CLASS_ORDER.get(_dk(pd[1]) or "model", 2), pd[0]))
        docs = [d for _pos, d in dsl_docs]
        doc_cleaned = [dropped_by_pos.get(_pos, 0) for _pos, _d in dsl_docs]
        # the block's own declared type, following its document through the
        # dependency sort so the receipt row says what the reply really held
        doc_types = [block_types.get(_pos, "") or "" for _pos, _d in dsl_docs]
        doc_rejects = [block_rejects.get(_pos, "") or "" for _pos, _d in dsl_docs]
        doc_heads = [block_heads.get(_pos, "") or "" for _pos, _d in dsl_docs]

        with self._connect() as conn:
            rows = conn.execute("SELECT id, name FROM projects").fetchall()
        by_name = {}
        for r in rows:
            by_name[r["name"]] = r["id"]
            by_name[r["id"]] = r["id"]

        # ---- the ask gate: no decision, no write --------------------------
        # Collisions an explicit decision (or an explicit dup policy) does not
        # cover stop the whole intake. Better one more click than a replaced
        # asset nobody asked about. A REJECTED document never asks: it is not
        # going to be written, so it cannot collide.
        if mode == "auto" and dup == "ask":
            collisions = []
            for i, doc in enumerate(docs, 1):
                name = document_name(doc)
                if doc.strip().startswith("{"):
                    continue      # (2026.12.16-7) a slotmap JSON binds, it never collides
                if i - 1 < len(doc_rejects) and doc_rejects[i - 1]:
                    continue      # rejected headers never reach the write
                pid = by_name.get(name, "")
                if not pid:
                    continue
                if name.lower() in decisions:
                    continue
                with self._connect() as conn:
                    c = conn.execute(
                        "SELECT COUNT(*) AS n FROM commits WHERE project_id=?",
                        (pid,)).fetchone()
                    # What the decision is ABOUT: where the asset lives and
                    # which revision its head is, so the dialog can say
                    # 'replaces v4 (PASS, 12-03) of village/tower' instead
                    # of just a bare name.
                    prow = conn.execute(
                        "SELECT folder FROM projects WHERE id=?", (pid,)).fetchone()
                    hrow = conn.execute(
                        "SELECT tag, status, errors, created_at FROM commits "
                        "WHERE project_id=? ORDER BY seq DESC LIMIT 1",
                        (pid,)).fetchone()
                collisions.append({
                    "index": i, "name": name, "existingId": pid,
                    "revisions": c["n"] if c else 0,
                    "folder": (prow["folder"] if prow else "") or "",
                    "headTag": hrow["tag"] if hrow else "",
                    "headStatus": hrow["status"] if hrow else "",
                    "headDate": (hrow["created_at"] or "")[:10] if hrow else "",
                    "headErrors": hrow["errors"] if hrow else 0,
                })
            if collisions:
                boot = self.get_bootstrap_state()
                return {
                    # ok:true because the CALL succeeded - the UI's apiCall
                    # treats ok:false as a thrown error. needsDecision is a
                    # normal, successful outcome of this route.
                    "ok": True, "needsDecision": True,
                    "collisions": collisions,
                    "destination": folder,
                    "message": (
                        f"{len(collisions)} document(s) name an asset that already exists. "
                        "Nothing has been written. Choose per name - REPLACE (the head "
                        "revision's source is overwritten, in place), NEW VERSION (added "
                        "on top, the head moves), NEW COPY (a new asset, the original "
                        "untouched), or SKIP - or apply one choice to all, then file "
                        "again."),
                    "projects": boot.get("projects"), "folders": boot.get("folders"),
                }

        def _free_copy_name(name: str) -> str:
            taken = set(by_name.keys())
            base = f"{name}_copy"
            if base not in taken:
                return base
            n = 2
            while f"{name}_{n}" in taken:
                n += 1
            return f"{name}_{n}"

        results = []
        signed_pids = []
        # ONE action, ONE undo step: the per-document writes below each have
        # their own journal hooks (create / take / replace) - suppressed here,
        # because the composite entry at the end of this method undoes the
        # WHOLE round as one Ctrl+Z instead of document by document. The
        # per-document try inside the loop keeps every failure local, so the
        # flag is always cleared by the reset after the loop.
        self._journal_suppress = True
        for i, (doc, doc_dropped, doc_type, doc_reject, doc_head) in enumerate(
                zip(docs, doc_cleaned, doc_types, doc_rejects, doc_heads), 1):
            name = document_name(doc)
            # The job's heartbeat: which document, how far in. The UI shows
            # this as "3 / 12 · tower_keep" while the batch compiles.
            if progress:
                try:
                    progress(i - 1, len(docs), name or f"document {i}")
                except Exception:
                    pass
            kind = doc_type or detect_kind_from_source(doc) or "model"
            # (2026.12.20-7) A REJECTED HEADER never files: the row is the
            # explicit error the operator asked for, and the reply can be
            # fixed and re-pasted. This is the loud end of the strict
            # keyword law - the opposite of the silent drop it replaces.
            if doc_reject:
                _head = doc.strip().splitlines() or [""]
                head_word = doc_head or (_head[0].split()[0] if _head[0].split() else "")
                results.append({
                    "index": i, "name": name or head_word or f"document {i}",
                    "projectId": "", "kind": kind, "blockType": doc_type,
                    "route": "rejected", "tag": "", "status": "FAIL",
                    "errors": 1,
                    "error": f"rejected: the document opens with "
                             f"'{head_word}' - not a valid keyword. {doc_reject}",
                    "cleanedLines": doc_dropped,
                })
                continue
            # The model's own one-liner for THIS asset beats every generic
            # label: it is what the revision history should say. The key is
            # the document's own name (the contract's '## <asset name>');
            # a single-doc round with any header still catches its note.
            ai_note = ai_notes.get((name or "").lower(), "")
            if not ai_note and len(docs) == 1 and len(ai_notes) == 1:
                ai_note = next(iter(ai_notes.values()))
            # A brief typed in step 1 of a staged batch is the only record of
            # what was actually asked for. "Intake 3 of 4" is not that, so the
            # brief wins where there is one.
            want_brief = (payload.get("briefs") or {}).get(name) or ""
            try:
                if mode == "versions":
                    pid = target or by_name.get(name) or ""
                    if not pid:
                        raise ValueError("No target asset for a versions intake")
                    route = "version"
                elif mode == "assets":
                    pid, route = "", "asset"
                else:
                    pid = by_name.get(name, "")
                    route = "version" if pid else "asset"
                    if pid:
                        # The duplicate decision: explicit per-name wins, then
                        # the batch-wide policy. copy re-routes to a new asset
                        # under a fresh name; skip files nothing at all;
                        # replace overwrites the head revision in place.
                        how = decisions.get(name.lower(), dup)
                        if how == "copy":
                            pid, route = "", "asset"
                            name = _free_copy_name(name)
                        elif how == "skip":
                            results.append({
                                "index": i, "name": name, "projectId": "", "kind": kind,
                                "route": "skipped", "tag": "", "status": "SKIP",
                                "errors": 0, "error": "skipped by duplicate choice",
                                "errorRows": [],
                                "cleanedLines": doc_dropped,
                            })
                            continue
                        elif how == "replace":
                            # What is being overwritten, so Ctrl+Z can put
                            # the exact head revision back.
                            _prev = self._capture_head_row(pid)
                            rep = self.replace_head_commit({
                                "projectId": pid,
                                "rawAiResponse": doc,
                                "userPrompt": note or want_brief or f"Intake {i} of {len(docs)}",
                                "note": ai_note or note or want_brief
                                        or f"Intake {i} of {len(docs)}",
                                "style": payload.get("style"),
                            })
                            by_name.setdefault(name or pid, pid)
                            if ai_sig:
                                signed_pids.append(pid)
                            from studio.util import parse_report_errors as _pre2
                            results.append({
                                "index": i, "name": name or pid, "projectId": pid,
                                "kind": kind, "blockType": doc_type,
                                "route": "replace",
                                "tag": rep["tag"], "status": rep["status"],
                                "errors": rep["errors"], "error": "",
                                "errorRows": (_pre2(rep.get("report"))
                                              if rep["status"] != "PASS" else []),
                                "prevHead": _prev, "cleanedLines": doc_dropped,
                            })
                            continue
                        # how == "version" (or the ask gate already returned)

                if route == "asset":
                    pid = self._insert_project({
                        "name": name,
                        "track": track,
                        # A brief typed in step 1 of a batch is the only
                        # record of what was asked for, so it survives the
                        # round trip rather than being replaced by a stub.
                        "brief": want_brief
                        or f"Intake: pasted {kind} document" + (f" {name}" if name else ""),
                        "folder": folder,
                        "source": doc,
                        "note": ai_note or note or want_brief
                                 or f"Intake {i} of {len(docs)}",
                    })
                    by_name.setdefault(name or pid, pid)
                    if ai_sig:
                        signed_pids.append(pid)
                    with self._connect() as conn:
                        c = conn.execute(
                            "SELECT id, tag, status, errors, report FROM commits WHERE project_id=? ORDER BY seq DESC LIMIT 1",
                            (pid,)).fetchone()
                else:
                    self.compile_and_save({
                        "projectId": pid,
                        "rawAiResponse": doc,
                        "userPrompt": note or want_brief or f"Intake {i} of {len(docs)}",
                        "note": ai_note or note or want_brief
                                 or f"Intake {i} of {len(docs)}",
                        "mode": "new_take" if mode == "versions" else "edit",
                        "style": payload.get("style"),
                    })
                    with self._connect() as conn:
                        c = conn.execute(
                            "SELECT id, tag, status, errors, report FROM commits WHERE project_id=? ORDER BY seq DESC LIMIT 1",
                            (pid,)).fetchone()
                # (2026.12.21-3) THE ERRORS RIDE THE RECEIPT. A failed doc
                # used to show a truncated one-line "error" the operator
                # could not copy; the rows themselves (message, line, FIX)
                # come from the commit's own report so the receipt's COPY
                # ERRORS hands the AI the whole strata.fixpack.v1.
                from studio.util import parse_report_errors as _pre
                _erows = _pre(c["report"]) if (c and c["status"] != "PASS") else []
                results.append({
                    "index": i, "name": name or pid, "projectId": pid, "kind": kind,
                    "blockType": doc_type,
                    "route": route, "tag": c["tag"] if c else "",
                    "status": c["status"] if c else "FAIL",
                    "errors": c["errors"] if c else 1, "error": "",
                    "commitId": c["id"] if c else "",
                    "errorRows": _erows,
                    "cleanedLines": doc_dropped,
                })
            except Exception as exc:
                results.append({
                    "index": i, "name": name or f"document {i}", "projectId": "", "kind": kind,
                    "blockType": doc_type,
                    "route": "skipped", "tag": "", "status": "FAIL", "errors": 1, "error": str(exc),
                    "errorRows": [{"sev": "ERROR", "line": 0, "message": str(exc)}],
                    "cleanedLines": doc_dropped,
                })

        # ONE action, ONE undo step - the composite entry. The flag reset
        # comes FIRST: journal() must record this entry, and every later
        # mutation must journal again even if an unexpected path returns.
        self._journal_suppress = False
        if mode == "versions" and target:
            self.update_settings({"activeProjectId": target})
        if batch_id:
            made = [r["projectId"] for r in results if r.get("projectId")]
            if made:
                self.stamp_batch(made, batch_id, folder, payload.get("batchLabel") or "")
        # (2026.12.16-7) THE SLOTMAP TAIL: strata.slotmap.v2 JSON blocks
        # in the same paste bind AFTER the models they name exist. Each
        # block is applied through the batch-mapping door, so preview,
        # validation and the slots card all behave exactly as if it had
        # been pasted there.
        for sm in slotmap_docs:
            try:
                sm_res = self.apply_slotmap_batch(
                    {"apply": True, "note": "from a mixed batch intake"}, sm)
                results.append({
                    "index": len(results) + 1, "name": "slotmap.v2",
                    "projectId": "", "kind": "slotmap", "route": "slotmap",
                    "tag": "", "status": "PASS" if sm_res.get("ok") else "FAIL",
                    "errors": 0 if sm_res.get("ok") else 1,
                    "error": "" if sm_res.get("ok") else str(sm_res.get("error"))[:200],
                    "textured": sm_res.get("textured", 0),
                })
            except Exception as exc:
                results.append({
                    "index": len(results) + 1, "name": "slotmap.v2",
                    "projectId": "", "kind": "slotmap", "route": "slotmap",
                    "tag": "", "status": "FAIL", "errors": 1,
                    "error": str(exc)[:200],
                })
        # (2026.12.16-7) THE TYPE COUNTS, for the horizontal batch summary
        # bar: one number per kind, in dependency order, ALL included.
        _tc = {}
        for r in results:
            k = str(r.get("kind") or "model")
            _tc[k] = _tc.get(k, 0) + 1
        made = [r["projectId"] for r in results if r.get("projectId")]
        # A signed answer stamps every asset it filed - the same provenance
        # machinery plans use, so SOURCES answers 'which AI made this' for
        # pasted rounds too. History must never break an intake.
        if ai_sig and made:
            try:
                pids = list(dict.fromkeys(signed_pids + made))
                self.record_provenance(pids, ai_sig,
                                       note or "pasted intake round")
            except Exception:
                pass
        # THE LEDGER + THE ONE-CLICK UNDO (2026.12.5-2). A pasted round is
        # ONE action in the operator's hand, so it is ONE Ctrl+Z: the
        # composite journal entry removes the assets the round created,
        # drops the commits it added on top of existing assets, and puts
        # back the head revisions it replaced - redo re-files the same
        # paste (and rewrites its undo to the replay's fresh ids). The
        # import ledger (database row + import_history.jsonl file) records
        # where every model went.
        try:
            undo_ops = self.intake_undo_ops(results)
            redo_op = {"op": "reintake", "payload": dict(payload)}
            if undo_ops and not payload.get("redoReplay"):
                # A redo replay of this very entry must not file a SECOND
                # journal entry for the same paste.
                label = (f"intake {len(docs)} doc(s) -> {folder or '(root)'}")
                self.journal("intake", label, undo_ops, redo_op)
        except Exception:
            pass
        try:
            self.log_intake(results, folder=folder, mode=mode, dup=dup,
                            signature=ai_sig,
                            label=payload.get("batchLabel") or "",
                            cleaned_lines=cleaned_lines, batch_id=batch_id,
                            doc_count=len(docs))
        except Exception:
            pass
        boot = self.get_bootstrap_state(full_ids=made or (target and [target]) or [])
        boot["intake"] = results
        boot["typeCounts"] = _tc
        boot["batchFolder"] = folder if batch_id else ""
        boot["cleanedLines"] = cleaned_lines
        # (2026.12.19-4) The studio's own handling of this reply, in its own
        # channel: [channel, line, message, fix, code]. The UI badge shows
        # these separately from any compile errors, and the receipt names
        # them so "4 of 6 documents arrived" can never masquerade as "the
        # compile failed".
        if system_diags:
            boot["systemDiagnostics"] = system_diags
            boot["message"] = (boot.get("message") or "") + (
                f" [system: {len(system_diags)} handling note(s) - "
                + "; ".join(d[2][:90] for d in system_diags)
                + "]")
        if ai_sig:
            boot["signature"] = ai_sig
        if progress:
            try:
                progress(len(docs), len(docs), "done")
            except Exception:
                pass
        return boot



    def create_projects_bulk(self, payload: dict) -> dict:
        """Create many assets from one pasted list.

        Each line is one asset. `name: brief` names it; a bare line is a brief
        and the asset adopts its name from the document it compiles. Every
        asset lands in the same folder on the same track, which is the whole
        point - a batch is a set of siblings.
        """
        raw = payload.get("items")
        if isinstance(raw, str):
            raw = [raw]
        lines = []
        for chunk in (raw or []):
            for line in str(chunk).splitlines():
                line = line.strip().lstrip("-*\u2022 ").strip()
                if line:
                    lines.append(line)
        if not lines:
            raise ValueError("Nothing to create - the list was empty.")
        if len(lines) > 40:
            raise ValueError(f"{len(lines)} items is more than one batch should carry. Keep it under 40.")
        track = (payload.get("track") or "auto").lower()
        folder = normalize_folder(payload.get("folder"))
        batch_id = ""
        if payload.get("groupBatch"):
            folder, batch_id = self.batch_folder(folder, payload.get("batchLabel") or "")
        made = []
        for line in lines:
            name, brief = "", line
            m = re.match(r"^([A-Za-z0-9 _\-]{1,40}?)\s*[:\u2013\u2014]\s*(.+)$", line)
            if m:
                name, brief = m.group(1).strip(), m.group(2).strip()
            pid = self._insert_project({"name": name, "track": track, "brief": brief, "folder": folder})
            made.append(pid)
        if batch_id and made:
            self.stamp_batch(made, batch_id, folder, payload.get("batchLabel") or "")
        boot = self.get_bootstrap_state(full_ids=list(made))
        boot["created"] = made
        return boot



    def _remember_folder(self, folder: str) -> None:
        folder = normalize_folder(folder)
        if not folder:
            return
        try:
            self.create_folder({"path": folder})
        except Exception:
            pass
